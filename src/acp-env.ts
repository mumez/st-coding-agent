import { dirname, join } from 'node:path';

export const PI_ACP_PACKAGE_NAME = 'pi-acp';

/** Absolute path of the st CLI that pi-acp spawns as `<st> --mode rpc --no-themes`. */
export function stCommandPath(packageRoot: string): string {
  return join(packageRoot, 'dist/cli.js');
}

/** The environment for pi-acp: identical, except that it always spawns st instead of pi. */
export function acpEnvironment(
  env: Record<string, string | undefined>,
  stCommand: string,
): Record<string, string | undefined> {
  return { ...env, PI_ACP_PI_COMMAND: stCommand };
}

/** pi-acp spawns the command without a shell, so it must be an executable file. */
export function stCommandProblem(
  stCommand: string,
  isExecutable: (path: string) => boolean,
): string | null {
  if (isExecutable(stCommand)) return null;
  return `st-acp: ${stCommand} is missing or not executable. Reinstall @mumez/st, or run npm run build in a checkout.`;
}

export type ResolvePiAcpDeps = {
  resolvePackageJson: () => string;
  readJson: (path: string) => unknown;
};

/** Resolve the pi-acp entry script from its package.json `bin`. */
export function resolvePiAcpEntry(deps: ResolvePiAcpDeps): string {
  const packageJsonPath = deps.resolvePackageJson();
  const pkg = deps.readJson(packageJsonPath) as { bin?: unknown } | null;
  const bin = pkg?.bin;
  const relative =
    typeof bin === 'string'
      ? bin
      : bin !== null && typeof bin === 'object'
        ? (bin as Record<string, unknown>)[PI_ACP_PACKAGE_NAME]
        : undefined;
  if (typeof relative !== 'string') {
    throw new Error(
      `${PI_ACP_PACKAGE_NAME} at ${packageJsonPath} has no ${PI_ACP_PACKAGE_NAME} bin.`,
    );
  }
  return join(dirname(packageJsonPath), relative);
}
