// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Strategy: exact line solving by forward/backward DP, single-cell probing
// at the root (which almost finishes the 40-50 tier), then depth-first
// search branching on the most constrained line. Work is budgeted by
// counting line solves, never by the clock, so two runs agree byte for
// byte. No network, no environment secrets, only node built-ins.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const parts = lines[0]!.trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]!));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]!));
  return { width, height, rows, cols };
}

function lineClueOf(cells: Int8Array): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verifyGrid(p: Puzzle, grid: Int8Array): boolean {
  for (let y = 0; y < p.height; y++) {
    const row = grid.subarray(y * p.width, (y + 1) * p.width);
    const c = lineClueOf(row);
    if (c.length !== p.rows[y]!.length) return false;
    for (let i = 0; i < c.length; i++) if (c[i] !== p.rows[y]![i]) return false;
  }
  for (let x = 0; x < p.width; x++) {
    const col = new Int8Array(p.height);
    for (let y = 0; y < p.height; y++) col[y] = grid[y * p.width + x]!;
    const c = lineClueOf(col);
    if (c.length !== p.cols[x]!.length) return false;
    for (let i = 0; i < c.length; i++) if (c[i] !== p.cols[x]![i]) return false;
  }
  return true;
}

// Scratch buffers reused by every line solve, sized for the largest line.
class LineSolver {
  fwd: Uint8Array;
  bwd: Uint8Array;
  prefF: Int32Array;
  prefE: Int32Array;
  canEmpty: Uint8Array;
  fillMark: Int32Array;
  constructor(maxLen: number, maxBlocks: number) {
    this.fwd = new Uint8Array((maxBlocks + 1) * (maxLen + 1));
    this.bwd = new Uint8Array((maxBlocks + 1) * (maxLen + 2));
    this.prefF = new Int32Array(maxLen + 1);
    this.prefE = new Int32Array(maxLen + 1);
    this.canEmpty = new Uint8Array(maxLen);
    this.fillMark = new Int32Array(maxLen + 1);
  }

  // Solve one line exactly. `line` is read, `out` is written with the cells
  // every placement consistent with the clue agrees on. Returns false on
  // contradiction.
  solve(line: Int8Array, clue: number[], out: Int8Array): boolean {
    const L = line.length;
    const k = clue.length;
    const prefF = this.prefF;
    const prefE = this.prefE;
    prefF[0] = 0; prefE[0] = 0;
    for (let i = 0; i < L; i++) {
      prefF[i + 1] = prefF[i]! + (line[i] === FILLED ? 1 : 0);
      prefE[i + 1] = prefE[i]! + (line[i] === EMPTY ? 1 : 0);
    }
    const noEmpty = (a: number, b: number): boolean => prefE[b]! - prefE[a]! === 0;
    const noFilled = (a: number, b: number): boolean => prefF[b]! - prefF[a]! === 0;
    const W1 = L + 1;
    const fwd = this.fwd;
    fwd.fill(0, 0, (k + 1) * W1);
    for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1]!;
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
        const s = i - len;
        if (!ok && s >= 0 && noEmpty(s, i)) {
          if (j === 1) ok = fwd[s] === 1;
          else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
        }
        fwd[base + i] = ok ? 1 : 0;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;
    const W2 = L + 2;
    const bwd = this.bwd;
    bwd.fill(0, 0, (k + 1) * W2);
    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j]!;
      for (let i = L - 1; i >= 0; i--) {
        let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
        const e = i + len;
        if (!ok && e <= L && noEmpty(i, e)) {
          if (j === k - 1) ok = bwd[k * W2 + e] === 1;
          else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
        }
        bwd[j * W2 + i] = ok ? 1 : 0;
      }
    }
    const canEmpty = this.canEmpty;
    canEmpty.fill(0, 0, L);
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) continue;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
      }
    }
    const fillMark = this.fillMark;
    fillMark.fill(0, 0, L + 1);
    for (let j = 0; j < k; j++) {
      const len = clue[j]!;
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
        if (!left) continue;
        const e = s + len;
        const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
        if (!right) continue;
        fillMark[s]!++; fillMark[e]!--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c]!;
      const f = run > 0;
      const e = canEmpty[c] === 1;
      if (!f && !e) return false;
      out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
    }
    return true;
  }
}

type Work = { used: number; limit: number };
function workLeft(w: Work): number { return w.limit - w.used; }

class Solver {
  p: Puzzle;
  ls: LineSolver;
  rowBuf: Int8Array;
  rowOut: Int8Array;
  colBuf: Int8Array;
  colOut: Int8Array;
  constructor(p: Puzzle) {
    this.p = p;
    let maxBlocks = 0;
    for (const c of p.rows) maxBlocks = Math.max(maxBlocks, c.length);
    for (const c of p.cols) maxBlocks = Math.max(maxBlocks, c.length);
    this.ls = new LineSolver(Math.max(p.width, p.height), maxBlocks);
    this.rowBuf = new Int8Array(p.width);
    this.rowOut = new Int8Array(p.width);
    this.colBuf = new Int8Array(p.height);
    this.colOut = new Int8Array(p.height);
  }

  // Line solving to a fixed point. Returns 'solved' | 'stuck' | 'contradiction' | 'over'.
  lineSolve(grid: Int8Array, w: Work, dirtyRows?: Uint8Array, dirtyCols?: Uint8Array): string {
    const p = this.p;
    const W = p.width; const H = p.height;
    const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
    const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
    for (let more = true; more;) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) { this.rowBuf[x] = grid[y * W + x]!; if (this.rowBuf[x] === UNKNOWN) unknown++; }
        if (unknown === 0) continue;
        if (++w.used > w.limit) return 'over';
        if (!this.ls.solve(this.rowBuf, p.rows[y]!, this.rowOut)) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) { grid[y * W + x] = this.rowOut[x]!; colDirty[x] = 1; more = true; }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) { this.colBuf[y] = grid[y * W + x]!; if (this.colBuf[y] === UNKNOWN) unknown++; }
        if (unknown === 0) continue;
        if (++w.used > w.limit) return 'over';
        if (!this.ls.solve(this.colBuf, p.cols[x]!, this.colOut)) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) { grid[y * W + x] = this.colOut[y]!; rowDirty[y] = 1; more = true; }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return verifyGrid(p, grid) ? 'solved' : 'contradiction';
  }

  trial(grid: Int8Array, cell: number, value: number, w: Work): { grid: Int8Array; status: string } {
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(this.p.height);
    const dc = new Uint8Array(this.p.width);
    dr[Math.floor(cell / this.p.width)] = 1;
    dc[cell % this.p.width] = 1;
    const status = this.lineSolve(g, w, dr, dc);
    return { grid: g, status };
  }

  // Single-cell probing on `grid` in place. Returns 'solved' | 'stuck' |
  // 'contradiction' | 'over'. Stops early when a pass settles almost nothing
  // relative to the work spent (large puzzles), via the caller's budget.
  probe(grid: Int8Array, w: Work): string {
    let r = this.lineSolve(grid, w);
    if (r !== 'stuck') return r;
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (workLeft(w) <= 0) return 'over';
        const a = this.trial(grid, cell, FILLED, w);
        if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
        if (workLeft(w) <= 0) return 'over';
        const b = this.trial(grid, cell, EMPTY, w);
        if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return 'solved'; }
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        let changed = false;
        if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
        else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
        else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) { grid[i] = a.grid[i]!; changed = true; }
          }
          if (changed) {
            const rr = this.lineSolve(grid, w);
            if (rr !== 'stuck') return rr;
          }
        }
        if (changed) moved = true;
        if (workLeft(w) <= 0) return 'over';
      }
    }
    return 'stuck';
  }

  branchCell(grid: Int8Array): number {
    const p = this.p; const W = p.width; const H = p.height;
    let best = -1; let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0; let first = -1;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0; let first = -1;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  }

  dfs(grid: Int8Array, w: Work): Int8Array | null {
    if (workLeft(w) <= 0) return null;
    const g = grid.slice();
    const status = this.lineSolve(g, w);
    if (status === 'solved') return g;
    if (status !== 'stuck') return null;
    const cell = this.branchCell(g);
    if (cell < 0) return null;
    for (const v of [FILLED, EMPTY]) {
      const g2 = g.slice();
      g2[cell] = v;
      const sol = this.dfs(g2, w);
      if (sol) return sol;
      if (workLeft(w) <= 0) return null;
    }
    return null;
  }

  solve(w: Work): { grid: Int8Array; solved: boolean } {
    const grid = new Int8Array(this.p.width * this.p.height);
    const area = this.p.width * this.p.height;
    // Probe budget: generous for small/medium (it nearly finishes them),
    // small for large (it settles almost nothing there, so do not burn the
    // whole budget on it). The probe work shares the puzzle's work object.
    const probeLimit = area <= 2500 ? Math.min(workLeft(w), 90000) : Math.min(workLeft(w), 4000);
    const probeWork: Work = { used: 0, limit: w.used + probeLimit };
    const pr = this.probe(grid, probeWork);
    w.used = probeWork.used;
    if (pr === 'solved') return { grid, solved: true };
    if (pr === 'contradiction') return { grid, solved: false };
    const sol = this.dfs(grid, w);
    if (sol) return { grid: sol, solved: true };
    // Unsolved: return the best partial grid we have (line-solved).
    const g2 = grid.slice();
    this.lineSolve(g2, { used: 0, limit: 100000 });
    return { grid: g2, solved: verifyGrid(this.p, g2) };
  }
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
// Solve smallest first so the easy puzzles are banked before the hard ones
// spend the work budget.
const puzzles: { id: string; p: Puzzle }[] = ids.map((id) => ({
  id,
  p: parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')),
}));
puzzles.sort((a, b) => a.p.width * a.p.height - b.p.width * b.p.height);

for (const { id, p } of puzzles) {
  const area = p.width * p.height;
  // Large puzzles: line probing settles almost nothing and DFS does not
  // finish them in any work budget that fits the 60 s wall, so cap their
  // spend and keep the total well inside the wall on a slower machine.
  const limit = area <= 1000 ? 30000 : area <= 2500 ? 140000 : 40000;
  const solver = new Solver(p);
  const { grid } = solver.solve({ used: 0, limit });
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
