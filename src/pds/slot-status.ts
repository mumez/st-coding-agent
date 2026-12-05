import type { PdsResult } from './tool.js';

/** Footer status key for the slot that smalltalk-interop is bound to. */
export const SLOT_STATUS_KEY = 'st-slot';

const UNBINDING_SLOT_ACTIONS: ReadonlySet<string> = new Set(['down', 'reset']);

export function slotStatusText(slot: number): string {
  return `[slot${slot}]`;
}

/**
 * The slot smalltalk-interop is bound to after a pds run: a new binding wins;
 * a successful `slot N down` or `slot N reset` of the bound slot clears it; anything else keeps it.
 */
export function nextBoundSlot(
  current: number | undefined,
  args: readonly string[],
  result: PdsResult,
): number | undefined {
  if (result.details.interop) return result.details.interop.slot;
  if (
    current !== undefined &&
    result.details.exitCode === 0 &&
    args[0] === 'slot' &&
    Number(args[1]) === current &&
    UNBINDING_SLOT_ACTIONS.has(args[2] ?? '')
  ) {
    return undefined;
  }
  return current;
}

export type StatusUI = { setStatus(key: string, text: string | undefined): void };

/** Track the bound slot and mirror it to the footer as `[slotN]`. */
export function createSlotStatus() {
  let bound: number | undefined;
  return {
    current: () => bound,
    apply(args: readonly string[], result: PdsResult, ui: StatusUI): void {
      const next = nextBoundSlot(bound, args, result);
      if (next === bound) return;
      bound = next;
      ui.setStatus(SLOT_STATUS_KEY, next === undefined ? undefined : slotStatusText(next));
    },
  };
}
