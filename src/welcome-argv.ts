/** Pi subcommands, recognized only as the first argument. */
export const PI_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'install',
  'remove',
  'uninstall',
  'update',
  'list',
  'config',
  'auth',
  'mcp',
]);

/** Flags after which Pi does not start the interactive TUI. */
const NON_INTERACTIVE_FLAGS: ReadonlySet<string> = new Set([
  '--print',
  '-p',
  '--st-doctor',
  '--help',
  '-h',
  '--version',
  '--st-version',
  '-v',
  '--export',
  '--list-models',
]);

/** Pi options that take a value, so the next token is not a subcommand. */
export const OPTIONS_WITH_VALUE: ReadonlySet<string> = new Set([
  '--provider',
  '--model',
  '--api-key',
  '--system-prompt',
  '--append-system-prompt',
  '--mode',
  '--session',
  '--session-id',
  '--fork',
  '--session-dir',
  '--agent-dir',
  '--name',
  '-n',
  '--models',
  '--export',
  '--tools',
  '-t',
  '--exclude-tools',
  '-xt',
  '--thinking',
  '--extension',
  '-e',
  '--skill',
  '--prompt-template',
  '--theme',
  '--use-theme',
  '--tui-mode',
]);

export type Terminal = { stdinIsTTY: boolean; stdoutIsTTY: boolean };

/** Whether `st <argv>` starts Pi's interactive TUI, so the st welcome header should be loaded. */
export function shouldLoadWelcome(argv: readonly string[], terminal: Terminal): boolean {
  if (!terminal.stdinIsTTY || !terminal.stdoutIsTTY) return false;
  let first = true;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') return true;
    if (NON_INTERACTIVE_FLAGS.has(arg)) return false;
    if (arg === '--mode') {
      if (argv[i + 1] !== 'text') return false;
    } else if (arg.startsWith('--mode=')) {
      if (arg !== '--mode=text') return false;
    }
    if (first && PI_SUBCOMMANDS.has(arg)) return false;
    first = false;
    if (OPTIONS_WITH_VALUE.has(arg)) i++;
  }
  return true;
}
