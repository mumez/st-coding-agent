/** What `st` prints instead of letting Pi update itself. */
export const PI_SELF_UPDATE_REFUSAL = [
  'st cannot update Pi with "st update": it would install a separate global Pi, not the one st uses.',
  'To update st and its Pi, run: npm install -g @mumez/st@latest',
  'To update installed Pi packages, run: st update --extensions',
].join('\n');

/** `pi update` flags that can accompany a Pi self-update without choosing another target. */
const SELF_UPDATE_FLAGS: ReadonlySet<string> = new Set([
  '--force',
  '--approve',
  '-a',
  '--no-approve',
  '-na',
  '--extensions',
]);

/**
 * Whether `st <argv>` is a `pi update` whose target includes Pi itself, which is also Pi's
 * default target. Help requests go to Pi, and so does any flag st does not know, unless
 * `--self` or `--all` is also given.
 */
export function updatesPiItself(argv: readonly string[]): boolean {
  if (argv[0] !== 'update') return false;
  const args = argv.slice(1);
  if (args.includes('--help') || args.includes('-h')) return false;
  if (args.includes('--self') || args.includes('--all')) return true;
  if (args.some((arg) => arg.startsWith('-') && !SELF_UPDATE_FLAGS.has(arg))) return false;

  const source = args.find((arg) => !arg.startsWith('-'));
  if (source !== undefined) return source === 'self' || source === 'pi';
  return !args.includes('--extensions');
}
