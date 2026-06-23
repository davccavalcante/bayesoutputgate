#!/usr/bin/env node
// The bayesoutputgate executable. A thin shell around run(): it wires the real process streams and
// argv, and maps the returned exit code onto the process. All logic lives in commands.ts so it can
// be tested without spawning a subprocess.

import { run } from "./commands.js";

const io = {
  write: (line: string): void => {
    process.stdout.write(`${line}\n`);
  },
  error: (line: string): void => {
    process.stderr.write(`${line}\n`);
  },
};

run(process.argv.slice(2), io)
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message ?? String(error)}\n`);
    process.exitCode = 2;
  });
