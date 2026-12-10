/** What `st` prints instead of letting Pi update itself. */
export const PI_SELF_UPDATE_REFUSAL = [
  'st cannot update Pi with "st update": it would install a separate global Pi, not the one st uses.',
  'To update st and its Pi, run: npm install -g @mumez/st@latest',
  'To update installed Pi packages, run: st update --extensions',
].join('\n');

/**
 * Whether `st <argv>` is a `pi update` whose target includes Pi itself, which is also Pi's
 * default target. Help requests and invalid arguments are left to Pi.
 */
export function updatesPiItself(argv: readonly string[]): boolean {
  if (argv[0] !== 'update') return false;
  const args = argv.slice(1);
  if (args.includes('--help') || args.includes('-h')) return false;
  if (args.includes('--self') || args.includes('--all')) return true;

  const source = args.find((arg, i) => !arg.startsWith('-') && args[i - 1] !== '--extension');
  if (source !== undefined) return source === 'self' || source === 'pi';
  return !['--extensions', '--models', '--extension'].some((flag) => args.includes(flag));
}
