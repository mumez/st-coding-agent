#!/usr/bin/env node
/**
 * st-acp: run pi-acp (an ACP adapter for Pi) so that it spawns st, which loads this package
 * with `-e`, instead of bare pi. stdout is the ACP channel, so diagnostics go to stderr only.
 */
import { accessSync, constants, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  acpEnvironment,
  PI_ACP_PACKAGE_NAME,
  resolvePiAcpEntry,
  stCommandPath,
  stCommandProblem,
} from './acp-env.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(join(packageRoot, 'package.json'));

const stCommand = stCommandPath(packageRoot);
const problem = stCommandProblem(stCommand, (path) => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
});
if (problem) {
  console.error(problem);
  process.exit(1);
}

let entry: string;
try {
  entry = resolvePiAcpEntry({
    resolvePackageJson: () => require.resolve(`${PI_ACP_PACKAGE_NAME}/package.json`),
    readJson: (path) => JSON.parse(readFileSync(path, 'utf8')),
  });
} catch (error) {
  console.error(
    `st-acp: cannot find ${PI_ACP_PACKAGE_NAME}: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}

process.env.PI_ACP_PI_COMMAND = acpEnvironment(process.env, stCommand).PI_ACP_PI_COMMAND;
// pi-acp starts serving ACP on stdin/stdout as soon as it is imported.
await import(pathToFileURL(entry).href);
