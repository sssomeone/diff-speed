// The driver the harness runs: `node main.ts` (node22). It reads every case
// from the input directory's cases.json, answers each one alone with run()
// from solve.js, and writes the answers, in the cases' order, to the output
// directory's answers.json. Outside a container MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// V8's incremental marking is switched off before solve.js is imported, so
// the whole diff runs under it; the rules allow an entry to tune the flags
// this way, and the house baseline runs with the same setting.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-incremental-marking');

const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8')) as {
  id: string;
  input: unknown;
}[];

const results: unknown[] = [];
for (const entry of cases) results.push(run(entry.input));

// The output directory is there in the sandbox; create it when it is not,
// so a local run against a fresh directory behaves the same way.
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'answers.json'), JSON.stringify(results));
