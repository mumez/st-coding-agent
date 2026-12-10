import { readFileSync } from 'node:fs';
import { OPTIONS_WITH_VALUE, PI_SUBCOMMANDS } from './welcome-argv.js';

export const ST_VERSION_FLAG = 'st-version';

/** The `version` of a package.json, or `?` when it cannot be read. */
export function readPackageVersion(
  packageJsonPath: string,
  readText: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): string {
  try {
    const pkg = JSON.parse(readText(packageJsonPath)) as { version?: string };
    return pkg.version ?? '?';
  } catch {
    return '?';
  }
}

/** The line `st --version` prints. */
export function formatVersion(stVersion: string, piVersion: string): string {
  return `${stVersion} - based on pi ${piVersion}`;
}

/**
 * Which version `st <argv>` asks for: `st` for `--st-version` (which wins), `full` for
 * `--version` / `-v`, or null when argv should go to Pi. Pi subcommands, option values,
 * and everything after `--` belong to Pi.
 */
export function requestedVersion(argv: readonly string[]): 'st' | 'full' | null {
  if (argv[0] !== undefined && PI_SUBCOMMANDS.has(argv[0])) return null;
  let requested: 'full' | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') break;
    if (arg === `--${ST_VERSION_FLAG}`) return 'st';
    if (arg === '--version' || arg === '-v') requested = 'full';
    if (OPTIONS_WITH_VALUE.has(arg)) i++;
  }
  return requested;
}
