import { readFileSync } from 'node:fs';

const placeholder = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export type McpServerEntry = {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
};

export type McpServerConfig = {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
};

export const ST_SYSTEM_PROMPT_PARAGRAPH = [
  'You are st, a coding agent for Smalltalk (Pharo and Squeak).',
  'The smalltalk-dev skills are already installed.',
  'When the user has not named a skill, follow st-buddy.',
].join(' ');

export function resolveEnvValue(
  value: unknown,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): unknown {
  if (typeof value !== 'string') return value;
  return value.replace(placeholder, (_match, name: string, fallback?: string) => {
    const current = env[name];
    if (current === undefined || current === '') return fallback ?? '';
    return current;
  });
}

export function resolveEnv(
  entryEnv: Record<string, string>,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [key, value] of Object.entries(entryEnv)) {
    resolved[key] = String(resolveEnvValue(value, env));
  }
  return resolved;
}

export function loadMcpServers(mcpPath: string): Record<string, McpServerEntry> {
  const file = JSON.parse(readFileSync(mcpPath, 'utf8')) as {
    mcpServers?: Record<string, McpServerEntry>;
  };
  return file.mcpServers ?? {};
}

/** Build the config object passed to `pi.registerMcpServer`. */
export function toMcpServerConfig(
  entry: McpServerEntry,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): McpServerConfig {
  const config: McpServerConfig = {
    command: entry.command,
  };
  if (entry.args) config.args = entry.args;
  if (entry.cwd) config.cwd = entry.cwd;
  if (entry.env) config.env = resolveEnv(entry.env, env);
  return config;
}

export function appendStSystemPrompt(systemPrompt: string): string {
  return `${systemPrompt}\n\n${ST_SYSTEM_PROMPT_PARAGRAPH}`;
}

/** Config for `smalltalk-interop` re-registered against a specific SIS port (pds `connectSlot`). */
export function toInteropConfigForPort(
  entry: McpServerEntry,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  sisPort: string,
): McpServerConfig {
  const config = toMcpServerConfig(entry, env);
  config.env = { ...(config.env ?? {}), SIS_PORT: sisPort };
  return config;
}
