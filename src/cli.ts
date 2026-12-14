#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PI_SELF_UPDATE_REFUSAL, updatesPiItself } from './pi-update.js';
import {
  buildPiArgv,
  PI_PACKAGE_NAME,
  type ResolvePiCliDeps,
  resolvePiCliPath,
  resolvePiPackageJson,
} from './resolve-pi.js';
import { formatVersion, readPackageVersion, requestedVersion } from './version.js';
import { shouldLoadWelcome } from './welcome-argv.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(join(packageRoot, 'package.json'));

function resolvePiPackageJsonFromNode(): string {
  return require.resolve(`${PI_PACKAGE_NAME}/package.json`);
}

const piDeps: ResolvePiCliDeps = {
  resolvePackageJson: resolvePiPackageJsonFromNode,
  resolvePaths: () => require.resolve.paths(PI_PACKAGE_NAME),
  existsSync,
};

const userArgs = process.argv.slice(2);
const version = requestedVersion(userArgs);
if (version !== null) {
  const stVersion = readPackageVersion(join(packageRoot, 'package.json'));
  // --st-version must work even when Pi cannot be resolved.
  console.log(
    version === 'st'
      ? stVersion
      : formatVersion(stVersion, readPackageVersion(resolvePiPackageJson(piDeps))),
  );
  process.exit(0);
}

if (updatesPiItself(userArgs)) {
  console.error(PI_SELF_UPDATE_REFUSAL);
  process.exit(1);
}

const cli = resolvePiCliPath(piDeps);
const welcome = shouldLoadWelcome(userArgs, {
  stdinIsTTY: process.stdin.isTTY === true,
  stdoutIsTTY: process.stdout.isTTY === true,
})
  ? join(packageRoot, 'extensions/welcome.ts')
  : undefined;
const piArgs = buildPiArgv(packageRoot, userArgs, welcome);
const child = spawnSync(process.execPath, [cli, ...piArgs], { stdio: 'inherit' });

if (child.error) {
  console.error(child.error);
  process.exit(1);
}

process.exit(child.status ?? 1);
