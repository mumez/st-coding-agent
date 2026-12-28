import { isAbsolute, join } from 'node:path';
import { stDir } from './settings.js';

/** Where an external tool checkout lives and how to install it. */
export type ToolHomeSpec = {
  label: string;
  envVar: string;
  /** Directory name under `~/.st`. */
  dirName: string;
  /** Relative path that must exist inside a valid checkout. */
  marker: string;
  repoUrl: string;
  /** Slash command (without `/`) that installs the tool. */
  installCommand: string;
  /** Slash command (without `/`) that fast-forwards the `~/.st` checkout. */
  updateCommand: string;
};

export type HomeResolution = { home: string; source: 'env' | 'default' } | { problem: string };

export function defaultToolHome(spec: ToolHomeSpec, userHome: string): string {
  return join(stDir(userHome), spec.dirName);
}

export function isToolHome(
  path: string,
  spec: ToolHomeSpec,
  exists: (path: string) => boolean,
): boolean {
  return path.length > 0 && isAbsolute(path) && exists(join(path, spec.marker));
}

/** `envVar` (valid) → `~/.st/<dirName>` (valid) → problem suggesting `/installCommand`. */
export function resolveToolHome(
  spec: ToolHomeSpec,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  userHome: string,
  exists: (path: string) => boolean,
): HomeResolution {
  const fromEnv = env[spec.envVar];
  if (fromEnv && isToolHome(fromEnv, spec, exists)) return { home: fromEnv, source: 'env' };
  const fallback = defaultToolHome(spec, userHome);
  if (isToolHome(fallback, spec, exists)) return { home: fallback, source: 'default' };
  const envPart = fromEnv
    ? `${spec.envVar}=${fromEnv} is not an absolute path to a checkout with ${spec.marker}`
    : `${spec.envVar} is not set`;
  return {
    problem: `${spec.label} was not found. ${envPart}, and ${fallback} has no ${spec.marker}. Run /${spec.installCommand} to clone it into ${fallback}, or set ${spec.envVar} to an existing checkout.`,
  };
}
