import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { truncateToWidth } from '@earendil-works/pi-tui';
import { parseBanner, ST_URL, welcomeLines } from '../src/welcome.js';

/**
 * st header for the interactive TUI. Loaded only by the `st` CLI (not via `pi install`).
 * `~/.st/banner.txt` overrides the bundled banner.
 */
const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function readBanner(): string[] {
  for (const path of [join(homedir(), '.st', 'banner.txt'), join(packageRoot, 'assets/banner.txt')]) {
    if (!existsSync(path)) continue;
    const banner = parseBanner(readFileSync(path, 'utf8'));
    if (banner) return banner;
  }
  return ['st'];
}

function stVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '?';
  } catch {
    return '?';
  }
}

export default function (pi: ExtensionAPI): void {
  pi.on('session_start', async (_event, ctx) => {
    if (ctx.mode !== 'tui') return;
    const banner = readBanner();
    const version = stVersion();
    ctx.ui.setHeader((_tui, theme) => ({
      render: (width: number) =>
        welcomeLines({
          banner,
          stVersion: version,
          piVersion: VERSION,
          url: ST_URL,
          style: {
            accent: (text) => theme.fg('accent', text),
            muted: (text) => theme.fg('muted', text),
            dim: (text) => theme.fg('dim', text),
          },
        }).map((line) => truncateToWidth(line, width)),
      invalidate() {},
    }));
  });
}
