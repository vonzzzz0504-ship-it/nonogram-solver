[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/vonzzzz0504-ship-it/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/vonzzzz0504-ship-it/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

A nonogram solver written in TypeScript for Node 22, built for make.fun's
"Build the best nonogram solver, 2 December 2026" bounty, $150 in USDC.

It reads each puzzle from `/input/<id>/puzzle.txt` and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## How it works

- **Exact line solving** by forward/backward dynamic programming: every
  placement of a line's blocks consistent with the cells already known is
  weighed, and only the cells every placement agrees on are settled.
- **Single-cell probing at the root**: each unknown cell is tried filled
  and empty; a value that contradicts is ruled out, and cells both trials
  agree on are settled. On the practice set this almost finishes the
  40–50 tier (leaving about 26 unknown cells).
- **Depth-first search** branching on the first unknown cell of the most
  constrained line, filled first, after line solving at every node.
- **Work budgeting, never the clock**: work is counted in line solves,
  with a per-puzzle budget by size, so two runs agree byte for byte.
  Small puzzles get a small budget, medium puzzles the largest, and large
  puzzles a capped budget so the whole set stays well inside the 60 s wall.

## Practice result

On the kit's practice set it solves 6 of 10 puzzles (score 600,000),
in about 7 seconds locally: the two small, two medium-small and the two
40–50 puzzles, with the four 60–70 puzzles left unanswered (valid
partial grids are still written for them).

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

No dependencies, no network, only Node built-ins.
