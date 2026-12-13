import type { HomeResolution } from '../homes.js';
import type { RunFn } from '../run-command.js';
import type { Problem } from '../slash-commands.js';
import type { PdsCommandRequest } from './command.js';
import { MAX_SLOT, MIN_SLOT, pdsCommand, SHORT_TIMEOUT_MS } from './tool.js';

/**
 * The parts of `pds-context.json` st uses. pds writes the file into an agent's workdir on
 * `pds slot N <agent>`; it may be stale, so st checks the slot before trusting it.
 */
export type PdsContext = {
  path: string;
  slot: number;
  sisPort: number;
  agent?: string;
  pdsRoot?: string;
};

const SLOT_PATTERN = /^slot(\d+)$/;
const MAX_PORT = 65_535;

export function parsePdsContext(path: string, text: string): PdsContext | Problem {
  const invalid = (why: string): Problem => ({ problem: `${path} ${why}.` });
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return invalid('is not valid JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return invalid('is not a JSON object');
  }
  const fields = value as Record<string, unknown>;
  const match = typeof fields.slot === 'string' ? SLOT_PATTERN.exec(fields.slot) : null;
  const slot = match ? Number(match[1]) : Number.NaN;
  if (!(slot >= MIN_SLOT && slot <= MAX_SLOT)) {
    return invalid(`has no "slot" from "slot${MIN_SLOT}" through "slot${MAX_SLOT}"`);
  }
  const { sisPort } = fields;
  if (
    typeof sisPort !== 'number' ||
    !Number.isInteger(sisPort) ||
    sisPort < 1 ||
    sisPort > MAX_PORT
  ) {
    return invalid(`has no integer "sisPort" from 1 through ${MAX_PORT}`);
  }
  const context: PdsContext = { path, slot, sisPort };
  if (typeof fields.agent === 'string') context.agent = fields.agent;
  if (typeof fields.pdsRoot === 'string') context.pdsRoot = fields.pdsRoot;
  return context;
}

/** Read and parse `pds-context.json`; a read error becomes a problem. */
export function readPdsContext(
  path: string,
  readFile: (path: string) => string,
): PdsContext | Problem {
  let text: string;
  try {
    text = readFile(path);
  } catch (error) {
    return { problem: `${path} could not be read: ${(error as Error).message}.` };
  }
  return parsePdsContext(path, text);
}

/** `pds slot N <action>` actions that `/pds <action>` may use with the default slot. */
const SLOT_ACTIONS: ReadonlySet<string> = new Set(['up', 'gui', 'down', 'status', 'reset']);
const STARTING_ACTIONS: ReadonlySet<string> = new Set(['up', 'gui']);

/**
 * With a default slot, `/pds up` means `/pds slot N up --connect-slot N`, and `/pds status`
 * means `/pds slot N status`. Other commands are unchanged. A shorthand whose explicit
 * `--connect-slot` names another slot is refused: it would act on one slot and connect to another.
 */
export function expandDefaultSlot(
  request: PdsCommandRequest,
  defaultSlot: number | undefined,
): PdsCommandRequest | Problem {
  const [action] = request.args;
  if (defaultSlot === undefined || action === undefined || !SLOT_ACTIONS.has(action)) {
    return request;
  }
  if (request.connectSlot !== undefined && request.connectSlot !== defaultSlot) {
    const explicit = ['slot', String(request.connectSlot), ...request.args].join(' ');
    return {
      problem: `/pds ${request.args.join(' ')} acts on the default slot ${defaultSlot}, but --connect-slot ${request.connectSlot} names another slot. Name the slot explicitly, for example /pds ${explicit} --connect-slot ${request.connectSlot}.`,
    };
  }
  const connectSlot =
    request.connectSlot ?? (STARTING_ACTIONS.has(action) ? defaultSlot : undefined);
  return { args: ['slot', String(defaultSlot), ...request.args], connectSlot };
}

export type StartupDecision =
  | { kind: 'running'; context: PdsContext }
  | { kind: 'stopped'; context: PdsContext; hasImage: boolean }
  /** pds is not installed: only the file says where the slot listens. */
  | { kind: 'no-pds'; context: PdsContext }
  /** The file is broken, or names a slot that does not match the pds st uses. */
  | { kind: 'ignored'; path: string; reason: string };

type SlotStatus = { running: boolean; hasImage: boolean; port: number };

function readSlotStatus(stdout: string): SlotStatus | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const status = value as Record<string, unknown>;
  if (typeof status.port !== 'number' || !Number.isInteger(status.port)) return null;
  return {
    running: status.running === true,
    hasImage: status.hasImage === true,
    port: status.port,
  };
}

export type DecideStartupInput = {
  context: PdsContext;
  home: HomeResolution;
  run: RunFn;
  signal?: AbortSignal;
};

/** Check the slot named by `pds-context.json` against the pds st uses. */
export async function decideStartupSlot(input: DecideStartupInput): Promise<StartupDecision> {
  const { context } = input;
  if ('problem' in input.home) return { kind: 'no-pds', context };
  const label = `slot${context.slot}`;
  const ignored = (reason: string): StartupDecision => ({
    kind: 'ignored',
    path: context.path,
    reason,
  });
  const ran = await input.run(
    pdsCommand(input.home.home, ['slot', String(context.slot), 'status']),
    {
      timeoutMs: SHORT_TIMEOUT_MS,
      ...(input.signal ? { signal: input.signal } : {}),
    },
  );
  if (ran.exitCode !== 0) {
    return ignored(`pds slot ${context.slot} status exited ${ran.exitCode}: ${ran.stderr.trim()}`);
  }
  const status = readSlotStatus(ran.stdout);
  if (status === null) {
    return ignored(`pds slot ${context.slot} status did not print a JSON object with a port`);
  }
  if (status.port !== context.sisPort) {
    return ignored(
      `${context.path} says ${label} listens on SIS port ${context.sisPort}, but the pds st uses (${input.home.home}) reports ${status.port}, so the file probably comes from another pds root`,
    );
  }
  if (status.running) return { kind: 'running', context };
  return { kind: 'stopped', context, hasImage: status.hasImage };
}

/** The slot a decision makes the session default, if any. */
export function defaultSlotOf(decision: StartupDecision): number | undefined {
  return decision.kind === 'ignored' ? undefined : decision.context.slot;
}

/**
 * Where the `pds-context.json` startup flow is: the `pds slot N status` check is running,
 * the flow is acting on its decision (connecting, or asking whether to start the slot), or done.
 */
export type PdsContextState =
  | { phase: 'checking'; context: PdsContext }
  | { phase: 'acting' | 'settled'; decision: StartupDecision };

/** System-prompt paragraph for the current startup state; `boundSlot` is the slot interop is bound to. */
export function pdsContextPromptParagraph(
  state: PdsContextState,
  boundSlot: number | undefined,
): string {
  if (state.phase === 'checking') {
    const { slot, sisPort, path } = state.context;
    return `${path} names pds slot ${slot} (SIS port ${sisPort}); st is still checking it. Call pds with ["slot", "${slot}", "status"] before relying on that slot.`;
  }
  const { decision } = state;
  if (decision.kind === 'ignored') {
    return `${decision.path} was ignored: ${decision.reason}. st did not pick a slot from it.`;
  }
  const { slot, sisPort, path } = decision.context;
  const lines = [`From ${path}, this session's default pds slot is ${slot} (SIS port ${sisPort}).`];
  if (boundSlot === slot) {
    lines.push('It is running and smalltalk-interop is connected to it.');
  } else if (decision.kind === 'no-pds') {
    lines.push(
      `pharo-dev-spaces is not installed, so st could not check the slot; smalltalk-interop points at SIS port ${sisPort}. Suggest /install-pds if the user wants to manage slots.`,
    );
  } else if (decision.kind === 'running') {
    lines.push(
      state.phase === 'acting'
        ? 'It is running; st is connecting smalltalk-interop to it.'
        : `It is running; smalltalk-interop points at SIS port ${sisPort}. Call pds with ["slot", "${slot}", "status"] and connectSlot ${slot} if interop tools cannot reach it.`,
    );
  } else if (state.phase === 'acting') {
    lines.push('It is not running; st is asking the user whether to start it.');
  } else {
    lines.push(
      `It is not running; smalltalk-interop points at SIS port ${sisPort}. Call pds with ["slot", "${slot}", "up"] and connectSlot ${slot} only if the user asks.`,
    );
  }
  return lines.join(' ');
}
