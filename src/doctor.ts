import { writeSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { HomeResolution } from './homes.js';
import type { WorkspaceMarkers } from './workspace.js';

export const DOCTOR_FLAG = 'st-doctor';

/** Tool names this package registers with Pi. */
export const ST_TOOL_NAMES = ['pds', 'smalltalkci'] as const;

type CommandLike = { name: string; source: string; sourceInfo?: { path?: string } };

export type DoctorHome =
  | { home: string; source: 'env' | 'default' }
  | { home: null; problem: string };

export type DoctorReport = {
  version: string;
  skills: string[];
  mcpServers: string[];
  tools: string[];
  homes: { pds: DoctorHome; smalltalkCI: DoctorHome };
  markers: {
    searchRoot: string;
    stonPaths: string[];
    pdsJson: string | null;
    pdsContext: string | null;
  };
  smalltalkCiImage: string;
};

export type DoctorInputs = {
  version: string;
  packageRoot: string;
  commands: CommandLike[];
  mcpServerNames: string[];
  toolNames: string[];
  pdsHome: HomeResolution;
  smalltalkCiHome: HomeResolution;
  markers: WorkspaceMarkers;
  smalltalkCiImage: string;
};

/** Skill commands loaded from this package's `skills/` directory, without the `skill:` prefix. */
export function packageSkillNames(commands: CommandLike[], packageRoot: string): string[] {
  const skillsDir = join(packageRoot, 'skills') + sep;
  return commands
    .filter(
      (command) =>
        command.source === 'skill' && (command.sourceInfo?.path ?? '').startsWith(skillsDir),
    )
    .map((command) => command.name.replace(/^skill:\s*/, ''))
    .sort();
}

function doctorHome(resolution: HomeResolution): DoctorHome {
  return 'home' in resolution ? resolution : { home: null, problem: resolution.problem };
}

export function buildDoctorReport(inputs: DoctorInputs): DoctorReport {
  const ownTools = new Set<string>(ST_TOOL_NAMES);
  return {
    version: inputs.version,
    skills: packageSkillNames(inputs.commands, inputs.packageRoot),
    mcpServers: [...new Set(inputs.mcpServerNames)].sort(),
    tools: [...new Set(inputs.toolNames.filter((name) => ownTools.has(name)))].sort(),
    homes: {
      pds: doctorHome(inputs.pdsHome),
      smalltalkCI: doctorHome(inputs.smalltalkCiHome),
    },
    markers: {
      searchRoot: inputs.markers.searchRoot,
      stonPaths: inputs.markers.stonPaths,
      pdsJson: inputs.markers.pdsJson,
      pdsContext: inputs.markers.pdsContext,
    },
    smalltalkCiImage: inputs.smalltalkCiImage,
  };
}

/**
 * Write the report as one JSON line to fd 1. Outside interactive mode Pi redirects
 * `process.stdout.write` to stderr, but fd 1 stays the real stdout.
 */
export function writeDoctorReport(
  report: DoctorReport,
  write: (fd: number, text: string) => void = writeSync,
): void {
  write(1, `${JSON.stringify(report)}\n`);
}
