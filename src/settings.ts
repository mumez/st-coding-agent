import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_SMALLTALK_CI_IMAGE = 'Pharo64-14';

export type StSettings = {
  smalltalkCiImage?: string;
};

export function stDir(home: string): string {
  return join(home, '.st');
}

export function stSettingsPath(home: string): string {
  return join(stDir(home), 'settings.json');
}

/** Read user-level `~/.st/settings.json`. A missing or malformed file yields `{}`. */
export function loadStSettings(path: string): StSettings {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const settings: StSettings = {};
  if (typeof raw.smalltalkCiImage === 'string') settings.smalltalkCiImage = raw.smalltalkCiImage;
  return settings;
}

/** Image used when `-s` is omitted: env → settings → `Pharo64-14`. */
export function resolveSmalltalkCiImage(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  settings: StSettings,
): string {
  const fromEnv = env.ST_SMALLTALK_CI_IMAGE?.trim();
  if (fromEnv) return fromEnv;
  const fromSettings = settings.smalltalkCiImage?.trim();
  if (fromSettings) return fromSettings;
  return DEFAULT_SMALLTALK_CI_IMAGE;
}
