import { dirname, join } from 'node:path';
import { PI_SUBCOMMANDS } from './welcome-argv.js';

export const PI_PACKAGE_NAME = '@earendil-works/pi-coding-agent';

export type ResolvePiCliDeps = {
  resolvePackageJson: () => string;
  resolvePaths: () => string[] | null;
  existsSync: (path: string) => boolean;
};

/**
 * Build argv for the Pi CLI, loading this package with `-e`,
 * plus the welcome header extension when one is given (interactive TUI only).
 * Pi recognizes a subcommand only as the first argument, so those are passed unchanged.
 */
export function buildPiArgv(
  packageRoot: string,
  userArgs: string[],
  welcomeExtension?: string,
): string[] {
  if (userArgs[0] !== undefined && PI_SUBCOMMANDS.has(userArgs[0])) return [...userArgs];
  const piArgs = ['-e', packageRoot];
  if (welcomeExtension !== undefined) piArgs.push('-e', welcomeExtension);
  if (
    userArgs.includes('--st-doctor') &&
    !userArgs.includes('--print') &&
    !userArgs.includes('-p')
  ) {
    piArgs.push('--print');
  }
  piArgs.push(...userArgs);
  return piArgs;
}

/** Resolve `dist/bundle/cli.js` inside the installed Pi package. */
export function resolvePiCliPath(deps: ResolvePiCliDeps): string {
  const packageJsonPath = resolvePiPackageJson(deps);
  return join(dirname(packageJsonPath), 'dist/bundle/cli.js');
}

/** Locate the installed Pi package's package.json, even when its exports hide it. */
export function resolvePiPackageJson(deps: ResolvePiCliDeps): string {
  try {
    return deps.resolvePackageJson();
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
  }

  for (const dir of deps.resolvePaths() ?? []) {
    const candidate = join(dir, PI_PACKAGE_NAME, 'package.json');
    if (deps.existsSync(candidate)) return candidate;
  }
  throw new Error(`Cannot resolve ${PI_PACKAGE_NAME}/package.json`);
}
