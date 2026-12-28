# Changes

## Unreleased

### Features

- `/update-pds` and `/update-smalltalkci` fast-forward the matching `~/.st` checkout. They refuse local changes, detached HEAD, and histories that cannot fast-forward, and they never update a checkout selected only by `PDS_HOME` or `SMALLTALK_CI_HOME`. If a valid checkout is already installed, `/install-pds` and `/install-smalltalkci` now point to these commands.

## v0.2.3

### Bundled skills

- Ships the `meteor-scope` skill from `mumez/MeteorScope@v1.0.0`. `/update-st-skills` and `npm run sync-skills` install it with the other bundled skills.

## v0.2.2

### Distribution

- `@mumez/st` is now a public package on npmjs (`npm install -g @mumez/st`), with npm provenance. No GitHub token or `~/.npmrc` setup is needed. Earlier releases stay on GitHub Packages; remove `@mumez:registry=https://npm.pkg.github.com` from `~/.npmrc` to get new ones.
- Pushing a `v*` tag publishes to npmjs through npm trusted publishing (OIDC). The publish job also runs lint and typecheck.

### Bundled skills

- Skill pin bumped to `mumez/pharo-dev-spaces@v1.4.2`.

### Dependencies

- Development: `@earendil-works/pi-coding-agent` ^1.11.0.

## v0.2.1

### Features

- st writes `pds-context.json` (pds format, `"agent": "st"`) whenever it points `smalltalk-interop` at a pds slot: through the `pds` tool, `/pds`, or the startup flow. It updates the nearest file found at startup or creates one in the current directory, adds it to `.git/info/exclude`, and refuses a symlink that resolves outside the workdir. The written slot becomes the session's default slot. A write failure is only a warning.

## v0.2.0

### Features

- st recognizes `pds-context.json`, which `pds slot N <agent>` writes into the workdir. At startup st checks the slot with `pds slot N status`. It connects to a running slot. For a stopped slot, the TUI asks `up` / `gui` / `no`, and other modes only point `smalltalk-interop` at the slot's SIS port. If the port differs from what pds reports, st ignores the file. The slot becomes the session's default, so `/pds up`, `/pds gui`, `/pds down`, `/pds status`, and `/pds reset` work without `slot N`, and `up` / `gui` connect automatically. `st --st-doctor` reports the file under `markers.pdsContext`.
- `/update-st-skills [--force]` updates the bundled skills to the latest release tags of smalltalk-dev-plugin and pharo-dev-spaces, then rewrites `skills.lock`. A development checkout is refused; use `npm run sync-skills`. Restart the session or run `/reload` after an update.
- `st --version` / `-v` prints the st version and the Pi version it runs on (`0.1.0 - based on pi 1.7.0`) instead of only the Pi version.
- New `--st-version` flag prints only the st version. It also works as `pi -p --st-version` when st is installed with `pi install`.
- Pi subcommands (`install`, `remove`, `uninstall`, `update`, `list`, `config`, `auth`, `mcp`) now work through `st`. Before, they were sent to the model as a prompt.
- `st update` refuses to update Pi itself and points to `npm install -g @mumez/st@latest`. Updating packages (`--extensions`, `--extension <source>`, `<source>`) and model catalogs (`--models`) works as in Pi.

### Bundled skills

- Skill pins bumped to `mumez/smalltalk-dev-plugin@v2.4.3` and `mumez/pharo-dev-spaces@v1.4.0`.

### Dependencies

- `pi-acp` ^0.0.36.
- Development: `@earendil-works/pi-coding-agent` ^1.10.0, `typescript` ^5.9.0.

### Development

- Biome added for lint and format (`npm run lint`, `lint:fix`, `format`). CI runs `npm run lint` before typecheck.

## v0.1.0

First release of `@mumez/st`, a Smalltalk (Pharo / Squeak) coding agent built as a thin layer on Pi (`@earendil-works/pi-coding-agent`), not a fork. Published privately on GitHub Packages.

### Distribution

- **`st` CLI**: starts Pi with this package loaded through `-e`, and forwards all other arguments to Pi.
- **Pi extension**: `pi install npm:@mumez/st` loads the same tools, commands, MCP servers, and skills into an existing Pi install. The welcome header is not loaded on this path.
- **`st-acp`**: runs `pi-acp` with `PI_ACP_PI_COMMAND` set to the absolute path of the `st` CLI, so ACP clients (Zed, pharo-agentic-browser) get the full st agent. The README documents the matching Zed `agent_servers` config.

### Bundled MCP servers and skills

- Registers `smalltalk-interop` and `smalltalk-validator`. Both start through `uvx` from their GitHub repositories, and `${VAR:-default}` placeholders in `mcp/.mcp.json` are expanded.
- Ships skill copies pinned by git tag in `skills.lock`: `mumez/smalltalk-dev-plugin@v2.4.1` (14 skills) and `mumez/pharo-dev-spaces@v1.3.1` (`pharo-dev-spaces`). `npm run sync-skills` refreshes them with `gh skill`.
- Adds a system-prompt paragraph that identifies the agent as st and sends Smalltalk requests to `st-buddy` when no skill is named.

### pharo-dev-spaces (`pds`)

- `pds` LLM tool and `/pds` slash command run pharo-dev-spaces through `uv run --project $PDS_HOME`.
- Refuses `claude`, `cursor-agent`, `opencode`, `agy`, and `--force`, so the tool never launches another agent or deletes a base image.
- Uses a 2-minute timeout for most runs and 30 minutes for `setup-plain`, `prepare-dev-base`, `build-snapshot`, and `slot N reset`. Output is truncated.
- `connectSlot` / `--connect-slot N` (slots 1–5) waits for the slot's SIS port, then re-registers `smalltalk-interop` against that slot.
- While a slot is bound, the footer shows `[slotN]` (status key `st-slot`). A successful `slot N down` or `slot N reset` of the bound slot clears it.

### smalltalkCI

- `smalltalkci` LLM tool and `/smalltalkci` slash command run `bash $SMALLTALK_CI_HOME/bin/smalltalkci` with a 45-minute timeout.
- When no `.ston` path is given, a single discovered `.smalltalk.ston` is used. With none or several, an explicit path is required, and the error lists the candidates.
- When `-s` is omitted, the image comes from `ST_SMALLTALK_CI_IMAGE`, then `smalltalkCiImage` in `~/.st/settings.json`, then `Pharo64-14`.
- Refuses `--headful`, because it would leave the VM open.

### Tool homes and installers

- pds home: `PDS_HOME` (when valid), then `~/.st/pharo-dev-spaces`. smalltalkCI home: `SMALLTALK_CI_HOME` (when valid), then `~/.st/smalltalkCI`. When neither exists, the error suggests the installer.
- `/install-pds` and `/install-smalltalkci` clone into the default homes. If a valid checkout is already there, they report it and change nothing. A non-empty directory that is not a checkout is never deleted: with a UI, st asks before moving it to `<dir>.bak-<timestamp>`, and without a UI it refuses.

### Workspace awareness

- Walks up from cwd to the git root (or the filesystem root) and collects every `.smalltalk.ston` and the nearest `pds.json`.
- Adds the absolute marker paths to the system prompt. Slots are never started and CI is never run automatically.

### UX

- Interactive CLI shows an st welcome header: the banner, st and Pi versions, the project URL, and slash-command hints. `~/.st/banner.txt` overrides the banner. The header is TUI-only and is skipped for RPC, print, ACP, doctor, help, version, and Pi subcommands.
- Long `/pds`, `/smalltalkci`, and `/install-*` runs show an animated one-line progress widget with elapsed time. Model-invoked tool calls send periodic progress updates.
- In RPC/ACP mode, slash-command results are sent with `triggerTurn: true`, so the model replies and the turn ends. Without this, pi-acp waits forever for `agent_end`.

### Diagnostics and CI

- `st --st-doctor` prints a JSON report (skills, MCP servers, tools, tool homes, workspace markers, resolved smalltalkCI image) and exits.
- `npm run smoke` runs the doctor in an isolated temporary `HOME` and Pi agent directory, and fails if the real `~/.pi` changes.
- GitHub Actions runs typecheck, unit tests, and the doctor smoke against both the repo build and a packed install, on Node 22.19 and 24. Pushing a `v*` tag publishes to GitHub Packages.

### Known limitations

- pi-acp does not list extension slash commands (`/pds`, `/smalltalkci`, `/install-*`). They still run when typed, but natural language → tools is the recommended path in ACP clients.
- Only one interop slot can be bound at a time.
- Settings are user-level only (`~/.st/settings.json`). There is no project-level `.st/settings.json` yet.
- The Tonel language server is not bundled.
