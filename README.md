# Diff two texts faster

A fast drop-in for makefun-diff 1.0.0, written for make.fun's
`diff-speed-01-run-20261126` bounty. `solve.js` returns, for `{ old, new }`,
exactly the patch makefun-diff returns; `main.ts` is the driver that reads
`/input/cases.json` and writes `/output/answers.json`.

The speed comes from running the same Myers search over interned line ids
with a flat integer trace per depth, instead of a linked list of path
objects, and recovering the edit script by walking that trace backwards.
No dependency, no network, nothing cached from one case to the next.
