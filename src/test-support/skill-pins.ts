import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type SkillPins = { pluginPin: string; pdsPin: string; meteorPin: string };

/**
 * Test-only: read the bundled skill pins from skill-pins.env (also sourced by
 * scripts/sync-skills.sh), so a pin bump never needs a test edit.
 */
export function readSkillPins(packageRoot: string): SkillPins {
  const file = join(packageRoot, 'skill-pins.env');
  const text = readFileSync(file, 'utf8');
  const value = (name: string): string => {
    const match = text.match(new RegExp(`^${name}=(?:"([^"]*)"|(\\S*))\\s*$`, 'm'));
    const found = match?.[1] ?? match?.[2];
    if (!found) throw new Error(`${name} is not set in ${file}`);
    return found;
  };
  return {
    pluginPin: value('SMALLTALK_DEV_PLUGIN_PIN'),
    pdsPin: value('PDS_SKILL_PIN'),
    meteorPin: value('METEOR_SCOPE_SKILL_PIN'),
  };
}
