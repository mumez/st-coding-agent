import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const STON_FILE = '.smalltalk.ston';
export const PDS_JSON_FILE = 'pds.json';
export const PDS_CONTEXT_FILE = 'pds-context.json';

export type WorkspaceMarkers = {
  /** Last directory checked: the git root, or the filesystem root outside a git repo. */
  searchRoot: string;
  /** Every `.smalltalk.ston` from cwd upward, nearest first. */
  stonPaths: string[];
  /** Nearest `pds.json`, or null. */
  pdsJson: string | null;
  /** Nearest `pds-context.json` (written by `pds slot N <agent>`), or null. */
  pdsContext: string | null;
};

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Walk from cwd upward to the git root (a directory containing `.git`, file or directory)
 * or the filesystem root, collecting workspace markers.
 */
export function findWorkspaceMarkers(cwd: string): WorkspaceMarkers {
  const stonPaths: string[] = [];
  let pdsJson: string | null = null;
  let pdsContext: string | null = null;
  let dir = resolve(cwd);
  for (;;) {
    const ston = join(dir, STON_FILE);
    if (isFile(ston)) stonPaths.push(ston);
    const pds = join(dir, PDS_JSON_FILE);
    if (pdsJson === null && isFile(pds)) pdsJson = pds;
    const context = join(dir, PDS_CONTEXT_FILE);
    if (pdsContext === null && isFile(context)) pdsContext = context;
    const parent = dirname(dir);
    if (existsSync(join(dir, '.git')) || parent === dir) break;
    dir = parent;
  }
  return { searchRoot: dir, stonPaths, pdsJson, pdsContext };
}

/** System-prompt paragraph describing discovered markers, or null when there are none. */
export function workspacePromptParagraph(markers: WorkspaceMarkers): string | null {
  const lines: string[] = [];
  const [onlyStonPath] = markers.stonPaths;
  if (markers.stonPaths.length === 1) {
    lines.push(
      `This workspace has a smalltalkCI config at ${onlyStonPath}. The smalltalkci tool uses it when no .ston path is given.`,
    );
  } else if (markers.stonPaths.length > 1) {
    lines.push(
      `This workspace has several smalltalkCI configs (nearest first): ${markers.stonPaths.join(', ')}. Pass an explicit .ston path to the smalltalkci tool.`,
    );
  }
  if (markers.pdsJson !== null) {
    lines.push(
      `This workspace is a pharo-dev-spaces project (${markers.pdsJson}). Use the pds tool for slots and snapshots.`,
    );
  }
  if (lines.length === 0) return null;
  lines.push('Do not start slots or run smalltalkCI unless the user asks.');
  return lines.join(' ');
}
