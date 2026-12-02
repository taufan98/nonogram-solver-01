# Nonogram solver

One program (`main.ts`, Node 22, no dependencies) that solves a set of 10
nonogram puzzles. It reads `/input/<id>/puzzle.txt` for each instance and
writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## How it works

1. **Exact line solving.** Each row and column is solved exactly with a
   forward/backward dynamic program over the block placements: every cell
   all consistent placements agree on is fixed, and a line with no
   consistent placement is a contradiction. Lines are propagated to a fixed
   point with dirty-line tracking.
2. **Probing.** On smaller puzzles, every unknown cell is tried both ways
   with line solving; a value that contradicts is ruled out, and cells both
   trials agree on are fixed. Probing repeats until a full pass moves
   nothing.
3. **Depth-first search.** When propagation and probing stall, the solver
   branches on the first unknown cell of the line with the fewest unknown
   cells, filled first, with line solving (and shallow probing) at every
   node.

All work is budgeted by counted line solves, never by the wall clock, so two
runs write byte-identical outputs. The whole set runs in a few seconds on
the practice set (6 of 10 practice instances solved exactly).

## Local run

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
