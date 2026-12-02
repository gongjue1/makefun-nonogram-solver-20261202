# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/gongjue1/makefun-nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/gongjue1/makefun-nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A deterministic nonogram (paint-by-numbers) solver written from scratch
for the make.fun bounty “Build the best nonogram solver, 2 December 2026”
(`nonogram-solver-01-run-20261202`, $150 prize pool, 50 paid places).
It answers a whole set of 10 puzzles in one run, inside the 60 s wall.

## How it works

- **Exact line solving** by dynamic programming: for every row and
  column it computes, from the clue, exactly which cells are forced
  filled or empty in every consistent placement.
- **Propagation** to a fixed point over the whole grid, driven by a
  queue of changed lines.
- **Single-cell probing**: trial both values of an unknown cell with
  propagation; a value that contradicts forces the other.
- **Depth-first search** branching on the line with the fewest
  consistent placements (counted by a DP, enumerated only for the
  chosen line), so each branch settles a whole line.
- **Work-budgeted, never clock-budgeted**: each puzzle gets a budget
  of counted line solves by size, so two runs write identical bytes
  and a hard puzzle cannot starve the rest of the set.

## Practice-set result

| | |
| --- | --- |
| Score (kit scorer) | **500,000 / 1,000,000** (5 of 10 solved) |
| House baseline (line-guess 1.0.0) | 200,000 |
| Whole-set wall time | ~16 s of the 60 s budget |
| Determinism | two runs byte-identical |

## Run it

```sh
node main.ts  # reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt
```

`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` override the paths, as
the kit's starter does. Only Node's built-ins are used; `main.ts` is
the whole entry, under the MIT license.
