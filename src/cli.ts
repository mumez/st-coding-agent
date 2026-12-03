#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPiArgv, PI_PACKAGE_NAME, resolvePiCliPath } from './resolve-pi.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(join(packageRoot, 'package.json'));

function resolvePiPackageJsonFromNode(): string {
  return require.resolve(`${PI_PACKAGE_NAME}/package.json`);
}

const cli = resolvePiCliPath({
  resolvePackageJson: resolvePiPackageJsonFromNode,
  resolvePaths: () => require.resolve.paths(PI_PACKAGE_NAME),
  existsSync,
});

const piArgs = buildPiArgv(packageRoot, process.argv.slice(2));
const child = spawnSync(process.execPath, [cli, ...piArgs], { stdio: 'inherit' });

if (child.error) {
  console.error(child.error);
  process.exit(1);
}

process.exit(child.status ?? 1);
