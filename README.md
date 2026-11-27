[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/didinska21/diff-faster/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/didinska21/diff-faster/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-faster — a faster drop-in for makefun-diff 1.0.0

`run(input)` returns exactly what make.fun's own makefun-diff 1.0.0 returns for
`{ old, new }`: the same Myers greedy edit script (common prefix, then common
suffix, deletion winning every tie, no edge pruning, full snakes) and the same
patch text, byte for byte. It is just faster.

## How it runs

`main.ts` reads every case from `/input/cases.json`, answers each one alone with
`run` from `solve.js`, and writes `/output/answers.json`. No network, no
dependencies, no state carried from one case to the next.

## How it is faster

- Lines are interned to small integers once per case (one fresh `Map` per
  `run()` call), so the whole search compares integers, never strings.
- The Myers search runs on `Int32Array`s, keeping every `V_d` snapshot (as
  `oldPos + 2`, zero meaning no path) so backtracking replays the forward
  choices exactly — no path objects, no linked lists, no per-step allocation.
- The id arrays carry a sentinel past their end, so the snake loop needs no
  bounds checks, and the two edge diagonals are handled outside the interior
  loop, so it does no array bounds checks either.
- Patch lines are emitted from the split parts, so only the lines a hunk
  covers ever become strings.
