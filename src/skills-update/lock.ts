import { basename, join } from 'node:path';

export type SkillsLockReader = {
  readText: (path: string) => string;
  /** Directory names under `skillsDir` that contain `SKILL.md`, in any order. */
  listSkillDirs: (skillsDir: string) => string[];
};

export type SkillLockEntry = {
  name: string;
  path: string;
  'github-repo': string;
  'github-pinned': string | null;
  'github-ref': string | null;
  'github-tree-sha': string | null;
  'github-path': string | null;
};

export type SkillsLock = {
  generatedBy: string;
  sources: Array<{ repository: string; pin: string; skills: string[] }>;
  skills: SkillLockEntry[];
};

export type SkillSource = {
  repo: string;
  /** Named skill to install. `null` installs every skill in the repository. */
  skill: string | null;
  pinEnv: string;
};

const GENERATED_BY = 'scripts/sync-skills.sh';
export const PLUGIN_REPO = 'mumez/smalltalk-dev-plugin';
export const PDS_REPO = 'mumez/pharo-dev-spaces';
export const METEOR_REPO = 'mumez/MeteorScope';

/** Bundled skill sources, in `skills.lock` order. */
export const SKILL_SOURCES: readonly SkillSource[] = [
  { repo: PLUGIN_REPO, skill: null, pinEnv: 'SMALLTALK_DEV_PLUGIN_PIN' },
  { repo: PDS_REPO, skill: 'pharo-dev-spaces', pinEnv: 'PDS_SKILL_PIN' },
  { repo: METEOR_REPO, skill: 'meteor-scope', pinEnv: 'METEOR_SCOPE_SKILL_PIN' },
];

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;
const META_KEYS = new Set([
  'name',
  'github-repo',
  'github-pinned',
  'github-ref',
  'github-tree-sha',
  'github-path',
]);

function parseMeta(text: string): Record<string, string> {
  const match = FRONTMATTER.exec(text.replaceAll('\r\n', '\n'));
  if (!match?.[1]) return {};
  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    if (!META_KEYS.has(key)) continue;
    meta[key] = line.slice(colon + 1).trim();
  }
  return meta;
}

function namesFor(skills: SkillLockEntry[], repo: string): string[] {
  return skills
    .filter((skill) => skill['github-repo'].includes(repo))
    .map((skill) => skill.name)
    .sort();
}

export function skillSource(repo: string): SkillSource {
  const source = SKILL_SOURCES.find((entry) => entry.repo === repo);
  if (!source) throw new Error(`Unknown skill source: ${repo}`);
  return source;
}

/** Build the `skills.lock` document `scripts/sync-skills.sh` would write for these pins. */
export function buildSkillsLock(input: {
  skillsDir: string;
  sources: Array<{ repo: string; pin: string }>;
  read: SkillsLockReader;
}): SkillsLock {
  const pathPrefix = basename(input.skillsDir);
  const skills = [...input.read.listSkillDirs(input.skillsDir)].sort().map((dir) => {
    const meta = parseMeta(input.read.readText(join(input.skillsDir, dir, 'SKILL.md')));
    return {
      name: meta.name || dir,
      path: `${pathPrefix}/${dir}`,
      'github-repo': meta['github-repo'] ?? '',
      'github-pinned': meta['github-pinned'] ?? null,
      'github-ref': meta['github-ref'] ?? null,
      'github-tree-sha': meta['github-tree-sha'] ?? null,
      'github-path': meta['github-path'] ?? null,
    };
  });
  return {
    generatedBy: GENERATED_BY,
    sources: input.sources.map((source) => ({
      repository: source.repo,
      pin: source.pin,
      skills: namesFor(skills, source.repo),
    })),
    skills,
  };
}

export function formatSkillsLock(lock: SkillsLock): string {
  return `${JSON.stringify(lock, null, 2)}\n`;
}
