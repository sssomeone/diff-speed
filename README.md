# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/sssomeone/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/sssomeone/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0, written for make.fun's `diff-speed-01-run-20261126` bounty. `solve.js` returns, for `{ old, new }`, exactly the patch makefun-diff returns; `main.ts` is the driver that reads `/input/cases.json` and writes `/output/answers.json`.

The speed comes from running the same Myers search over interned line ids with a flat integer trace per depth, instead of a linked list of path objects, and recovering the edit script by walking that trace backwards. No dependency, no network, nothing cached from one case to the next. Locally about 5× faster than the house baseline.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=sssomeone&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
