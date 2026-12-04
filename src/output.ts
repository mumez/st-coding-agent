export const OUTPUT_LIMIT = 100_000;
const TRUNCATION_MARKER = '\n[truncated]';

/** Cap tool stdout/stderr so a single result cannot flood the model context. */
export function truncateOutput(text: unknown): string {
  const value = typeof text === 'string' ? text : '';
  if (value.length <= OUTPUT_LIMIT) return value;
  return `${value.slice(0, OUTPUT_LIMIT)}${TRUNCATION_MARKER}`;
}
