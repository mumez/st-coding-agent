# CLAUDE.md

`@mumez/st` is a Smalltalk coding agent built as a thin layer on Pi (`@earendil-works/pi-coding-agent`). It is not a fork: it integrates only through Pi's public extension and package APIs plus small CLI wrappers, so that it can keep up with upstream Pi. User-facing docs are in `README.md`, and released features are listed in `CHANGES.md`.

## Commands

```bash
npm install
npm run typecheck     # tsc --noEmit
npm run lint          # biome check (lint + format + import order); lint:fix / format to apply
npm test              # build to dist/, then node --test "dist/**/*.test.js"
npm run smoke         # build, then isolated `st --st-doctor` check (scripts/drive-doctor.mjs)
npm run sync-skills   # re-copy pinned skills with `gh skill` (scripts/sync-skills.sh)
node dist/cli.js      # run the local build as `st`
```

## Layout

```text
src/                     TypeScript sources, compiled to dist/. Unit tests sit next to sources as *.test.ts.
  cli.ts                 `st` bin (dist/cli.js): resolve Pi, prepend `-e <packageRoot>`, add `-e extensions/welcome.ts` for interactive TUI only
  acp.ts, acp-env.ts     `st-acp` bin (dist/acp.js): run pi-acp in-process with PI_ACP_PI_COMMAND = absolute dist/cli.js
  resolve-pi.ts          locate the Pi CLI and build its argv
  welcome-argv.ts        shouldLoadWelcome(argv), Pi subcommand and value-option lists
  pi-update.ts           detect `st update` runs that would update Pi itself, and the refusal text
  version.ts             --version / --st-version: argv detection, package.json version, output format
  welcome.ts             header line building (pure)
  mcp.ts                 load mcp/.mcp.json, expand ${VAR:-default}, st system-prompt paragraph
  pds/, smalltalkci/     one directory per feature: index.ts (register), tool.ts (runner), command.ts (slash parsing), home.ts (home spec)
  tool-command.ts        shared slash-command → tool runner (RPC triggerTurn handling, progress)
  install-tools.ts       shared git-clone installer and /install-* registration
  update-tools.ts        shared ~/.st fast-forward updater and /update-* registration
  homes.ts, settings.ts  env → ~/.st home resolution; ~/.st/settings.json and image precedence
  workspace.ts           pds.json / .smalltalk.ston discovery and prompt paragraph
  doctor.ts              --st-doctor report
  progress.ts            injectable progress ticker
  run-command.ts, output.ts, slash-commands.ts   child processes, truncation, argument splitting
extensions/
  smalltalk.ts           pi.extensions entry. Only composes: MCP registration, register* calls, doctor flag, prompt hooks
  welcome.ts             TUI header. Loaded by the `st` CLI only, so it is intentionally absent from pi.extensions
mcp/.mcp.json            bundled MCP server config
skills/                  pinned skill copies (vendored; do not hand-edit). Tags are set in skill-pins.env and recorded in skills.lock
assets/banner.txt        welcome banner
scripts/                 drive-doctor.mjs (isolated smoke), sync-skills.sh
```

Pi loads `extensions/*.ts` directly with its TS loader (jiti), and those files import `../src/*.js`. That is why the npm `files` list ships `src/` as well as `dist/`.

## Distribution paths

A single package serves three entry points. Changes must keep all three working:

1. `st` CLI: Pi is a devDependency and peerDependency, resolved at runtime.
2. `pi install npm:@mumez/st`: this path reads `pi.extensions` and `pi.skills` from `package.json`.
3. `st-acp`: pi-acp spawns `st --mode rpc`, so everything the extension registers must work without a TUI.

## Code conventions

- ESM TypeScript, `strict`. Imports use `.js` suffixes (NodeNext).
- Tool runners receive side effects (process runner, fs, clock, port probe) by injection, so they can be unit-tested with fakes. Keep parsing, home/image resolution, and marker discovery as pure functions.
- Each feature's `index.ts` registers its Pi tools and commands. `extensions/smalltalk.ts` only wires the features together.
- UI calls (`setStatus`, widgets, header) are gated on `ctx.mode === 'tui'` and must be no-ops in RPC, print, and ACP. In RPC mode, command output goes through `triggerTurn: true` so the ACP turn ends.
- Docs, code comments, CLI help, and shipped skill text are in English.

## Boundaries

- Never fork or patch Pi or pi-acp. Integrate through public APIs.
- Keep the safety guards: blocked pds arguments (`claude`, `cursor-agent`, `opencode`, `agy`, `--force`), the smalltalkCI `--headful` refusal, and the installer's rule that nothing already in a home is deleted (only moved to a backup after confirmation).
- Never point tests or smoke scripts at the real `~/.pi` or `~/.st`. Use a temporary `HOME` and Pi agent directory.
- Never load the welcome header outside the interactive TUI.
- Never commit secrets or machine-local paths into shipped config (`mcp/.mcp.json`, `package.json`).
- Ask before changing default clone URLs, the `~/.st` layout, or the default CI image (`Pharo64-14`), before bumping Pi or pi-acp across a major version, before making the package public, or before adding MCP servers or bundling heavy toolchains.
- Skill pins must stay explicit and reproducible: bump tags in `skill-pins.env`, update `skills.lock` through `npm run sync-skills`, and don't edit `skills/` by hand.

## Verification

Before claiming work is done, run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run smoke`. CI (`.github/workflows/ci.yml`) also runs the smoke against a packed tarball, so check the `files` list in `package.json` whenever you add runtime files.
