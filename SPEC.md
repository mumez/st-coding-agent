# Spec: st (Smalltalk coding agent)

Battery-included coding agent for Smalltalk (Pharo / Squeak), built as a thin layer on Pi (`@earendil-works/pi-coding-agent`), not a fork.

Primary reference for product scope. Ideation notes remain in `CLAUDE.local.md`. The working POC is `../st-coding-agent.poc` (plain JS); this repo is the TypeScript product.

## Assumptions

Correct these before implementation if wrong:

1. npm package name is `@mumez/st`; CLI binary is `st`. Initial publishes are **private on GitHub Packages**, not the public npm registry.
2. One package serves dual distribution: `st` CLI (wraps Pi with `-e`) and `pi install npm:@mumez/st` (pi-package).
3. `@earendil-works/pi-coding-agent` is a runtime dependency of the `st` CLI path and a peerDependency for the extension path.
4. Skills ship as **pinned file copies** inside the package, produced with `gh skill install … --pin <ref>` (or `@version`) from `smalltalk-dev-plugin` and the pharo-dev-spaces skill. Users may update or overlay skills themselves via `gh skill` / their agent skill dirs; the package does not auto-update skills at runtime.
5. MCP servers still start via `uvx` from GitHub (same as the plugin `.mcp.json`); `uv` is a runtime prerequisite when MCP tools are used, not bundled in npm.
6. `pds` and `smalltalkCI` are not vendored into npm. `/install-pds` and `/install-smalltalkci` clone into `~/.st/…`. `PDS_HOME` / `SMALLTALK_CI_HOME` override that default when set.
7. Tonel LSP is out of v0.1.
8. Documents and code comments are English; user-facing CLI help is English.
9. Node engines: `>=22` (aligned with current Pi / POC). Prefer current LTS in CI.
10. Source of truth for extension behavior is TypeScript; Pi loads extension TS via its loader (jiti). The `st` bin is a small JS shim that resolves Pi and passes `-e` at the package root (and, for interactive CLI, `extensions/welcome.ts`).
11. Active interop slot is shown with Pi `ctx.ui.setStatus` (footer), e.g. `[slot1]`.
12. Workspace markers: `pds.json` and `.smalltalk.ston`, discovered by walking from cwd upward to the git root (or filesystem root if not a git repo).
13. Interactive CLI branding is st's own header extension (`ctx.ui.setHeader` with an st banner), with no extra dependency. ACP / RPC sessions do not show it. (Changed 2026-12-05: `@codesook/pi-welcome-screen` targets Oh-My-Pi, pulls in `@oh-my-pi/pi-coding-agent` (~64 MB) as a peer, and has no API for st defaults.)
14. ACP support wraps [`pi-acp`](https://github.com/svkozak/pi-acp) so the spawned agent is `st` (which always injects `-e` for this package), not bare `pi`.

## Capability map

| Module id | Responsibility | Depends on |
|---|---|---|
| packaging | Private npm package, `bin/st`, pi-package manifest, dual install paths | — |
| mcp-skills | Register bundled MCP; ship pinned skill copies + lock metadata; system-prompt identity | packaging |
| pds-integration | `pds` tool, `/pds`, `connectSlot` → retarget `smalltalk-interop` | mcp-skills |
| smalltalkci-integration | `smalltalkci` tool, `/smalltalkci`; default image + discovered `.ston` | mcp-skills, workspace-awareness |
| tool-installers | `/install-pds`, `/install-smalltalkci`, home resolution under `~/.st` | pds-integration, smalltalkci-integration |
| workspace-awareness | Detect `pds.json` / `.smalltalk.ston`; prompt context; slot status in TUI | pds-integration |
| branding | st welcome header (`setHeader`) on interactive CLI only | packaging |
| acp | `st-acp` bin wrapping pi-acp with `PI_ACP_PI_COMMAND=st`; client docs (Zed, pharo-agentic-browser) | packaging, mcp-skills |
| doctor | `--st-doctor` JSON report of skills, MCP, tools, homes, markers, image default | packaging, mcp-skills |

Build order: `packaging` → `mcp-skills` → (`pds-integration` ∥ `smalltalkci-integration` + `workspace-awareness`) → `tool-installers` → `branding` → `acp` → `doctor` polish.

POC already covers most of `mcp-skills`, `pds-integration`, `smalltalkci-integration`, and a basic `doctor`. Gaps vs this spec: TypeScript product repo, dual distribution, pinned `gh skill` copies, tool-installers, workspace-awareness (including TUI slot badge and auto-`.ston`), default `~/.st` homes, configurable CI image, welcome branding, ACP wrapper.

## Objective

**Who:** Smalltalk developers who want an agent that understands Tonel, image interop, Pharo slots, and CI-style test runs without assembling MCP servers and plugins by hand — in the terminal, and from ACP clients (Zed, pharo-agentic-browser).

**What:** `st` starts (or extends) Pi with Smalltalk skills, MCP, and project-aware tools already wired. `st-acp` exposes the same agent over ACP.

**Why:** Forking Pi is costly to maintain. A library/extension wrapper tracks upstream Pi while specializing for Smalltalk.

**Success (v0.1):**

- Private install of `@mumez/st`, then `st` opens an interactive agent with an st-branded welcome, Smalltalk skills, and MCP registered (`st --st-doctor` lists them).
- `pi install npm:@mumez/st` loads the same extension + skills inside an existing Pi install (welcome may be CLI-only; see Branding).
- In a repo with `.smalltalk.ston`, `/smalltalkci` without a path uses that file; default image is `Pharo64-14` unless overridden by env or `~/.st/settings.json`.
- In a repo with `pds.json`, the session knows pds context; after a slot is connected, the footer shows `[slotN]`.
- If pds / smalltalkCI homes are missing, `/install-pds` and `/install-smalltalkci` clone them into `~/.st`.
- An ACP client can run `st-acp` (or documented `pi-acp` + `PI_ACP_PI_COMMAND`) and get the st extension, skills, MCP, and tools.

## Decisions (resolved)

| Topic | Decision |
|---|---|
| Skills bundling | Copy pinned versions with `gh skill` into the package; record pins (e.g. `skills.lock` or script + committed tree). Users may update overlays themselves. |
| `/smalltalkci` path | If no `.ston` path is given and exactly one `.smalltalk.ston` was discovered, use it. If none or several, require an explicit path (error message lists candidates when several). |
| Default CI image | `Pharo64-14`. Override: env `ST_SMALLTALK_CI_IMAGE`, then `~/.st/settings.json` key `smalltalkCiImage`, else default. Explicit `-s` on the command/tool always wins. |
| npm visibility | Private on **GitHub Packages** for the first releases. |
| Welcome / logo | Own `extensions/welcome.ts` header with `assets/banner.txt`, version, and project URL. **CLI interactive only** (not `pi install` path, not ACP/RPC). |
| ACP | Depend on `pi-acp`; ship `st-acp` that runs the adapter with `PI_ACP_PI_COMMAND` pointing at `st` so RPC gets `-e` this package. |
| Skill pins | Pin with **git tags** via `gh skill … --pin <tag>` (not floating HEAD / SHA-only). |

## Tech stack

| Piece | Choice |
|---|---|
| Language | TypeScript (ESM) |
| Agent host | `@earendil-works/pi-coding-agent` (pin a tested minor) |
| Package | `@mumez/st`, private, `keywords: ["pi-package"]`, `pi.extensions` + `pi.skills` |
| Skills source | Pinned copies via `gh skill install <repo> <skill>@<ref> --dir …` (smalltalk-dev-plugin + pds skill) |
| MCP | `uvx` + git URLs for `smalltalk-interop` and `smalltalk-validator` |
| Welcome | Pi `ctx.ui.setHeader` (no dependency) |
| ACP | `pi-acp` + `bin/st-acp` |
| External CLIs | `pharo-dev-spaces` via `uv run --project $PDS_HOME`; `smalltalkCI` via `bash $SMALLTALK_CI_HOME/bin/smalltalkci` |
| Tests | Node test runner or Vitest (POC-style fakes) |
| Lint / types | `tsc --noEmit` |

## Distribution

```text
                    ┌──────────────────────────────┐
                    │         @mumez/st (private)  │
                    │  extensions + pinned skills  │
                    │  bin/st, bin/st-acp          │
                    └───────────────┬──────────────┘
                                    │
          ┌─────────────────────────┼─────────────────────────┐
          ▼                         ▼                         ▼
   npm i -g @mumez/st        pi install npm:@mumez/st      st-acp (→ pi-acp)
          │                         │                         │
          ▼                         ▼                         ▼
     `st` CLI                  existing `pi`            ACP client
  Pi -e welcome -e st           (extension)         (Zed / pharo-agentic-browser)
```

- **CLI path:** resolve Pi CLI; for interactive sessions also `-e extensions/welcome.ts`; always `-e` package root; forward argv (POC `bin/st.mjs`).
- **Extension path:** standard pi-package; same extension entry for tools/commands/MCP/skills.
- **ACP path:** `st-acp` sets `PI_ACP_PI_COMMAND` to the installed `st` binary (absolute path preferred) and runs `pi-acp`. Because `st` prepends `-e <packageRoot>`, `pi-acp`’s `st --mode rpc --no-themes` loads Smalltalk resources. Document equivalent Zed `agent_servers` config.

### ACP limitations (upstream pi-acp)

Document clearly for users:

- Extension-registered slash commands (`/pds`, `/smalltalkci`, `/install-*`) are **not** listed by pi-acp (`includeExtensionCommands: false`). Typed anyway, Pi runs them, but pi-acp waits for `agent_end`, so in RPC mode st sends the result with `triggerTurn: true` (`commandMessageOptions`): the model reads it and replies, and the turn ends (one model call per command). Natural language → tools remains the recommended path.
- LLM tools (`pds`, `smalltalkci`), MCP, and skills still load through Pi RPC when `st` is the command.
- Welcome header is TUI-only; ACP sessions skip it.

## User flows

### Fresh Smalltalk session (CLI)

```bash
npm install -g @mumez/st   # private registry auth as needed
st
# optional: st --st-doctor
```

Shows the st welcome header above the chat, then the agent. Identity: st; default skill routing via `st-buddy` when no skill is named.

### Existing Pi user

```bash
pi install npm:@mumez/st
pi
```

### ACP (Zed example)

```json
"agent_servers": {
  "st": {
    "type": "custom",
    "command": "st-acp",
    "args": [],
    "env": {}
  }
}
```

Or `npx`-style once the private package is reachable. Alternative: `command: "pi-acp"` with `"env": { "PI_ACP_PI_COMMAND": "st" }` after `st` is on `PATH`.

### pds slot workflow

1. Ensure pds home (`PDS_HOME` or `~/.st/pharo-dev-spaces` after `/install-pds`).
2. `/pds list-slots` or natural language → `pds` tool.
3. `/pds slot 1 up --connect-slot 1` waits for SIS and re-registers `smalltalk-interop`.
4. Footer shows `[slot1]` while that binding is active.
5. Interop tools talk to that slot.

### smalltalkCI workflow

1. Ensure smalltalkCI home.
2. In a tree with one `.smalltalk.ston`, `/smalltalkci` (no path) runs with default image `Pharo64-14` (or configured override).
3. Explicit: `/smalltalkci -s Pharo64-14 /abs/path/.smalltalk.ston`.
4. In-image tests use interop `run_*_test`, not smalltalkci.

### Missing tools

```text
/install-pds
/install-smalltalkci
```

Clone into `~/.st/pharo-dev-spaces` and `~/.st/smalltalkCI`. Refuse unsafe overwrite without confirmation.

## Commands (product)

| Command / flag | Behavior |
|---|---|
| `st` | Start Pi TUI with welcome (interactive) + this package as `-e` |
| `st --st-doctor` | Print JSON (skills, mcpServers, tools, homes, markers, resolved CI image) and exit |
| `st-acp` | Run pi-acp with `PI_ACP_PI_COMMAND` → `st` |
| `/pds …` | Run pds without the model; optional `--connect-slot N` (TUI / extension command; not via ACP slash UI today) |
| `/smalltalkci …` | Run smalltalkCI; path and `-s` optional per rules above |
| `/install-pds` | Clone/install pharo-dev-spaces into default home |
| `/install-smalltalkci` | Clone/install smalltalkCI into default home |

LLM-facing tools: `pds`, `smalltalkci` (POC contracts: blocked args, timeouts, truncation, injected side effects).

## Settings and home resolution

### Tool homes

**pds:** `PDS_HOME` (valid) → else `~/.st/pharo-dev-spaces` → else error suggesting `/install-pds`.

**smalltalkCI:** `SMALLTALK_CI_HOME` (valid) → else `~/.st/smalltalkCI` → else error suggesting `/install-smalltalkci`.

### smalltalkCI image

Precedence when `-s` is omitted:

1. `process.env.ST_SMALLTALK_CI_IMAGE` if non-empty
2. `~/.st/settings.json` → `smalltalkCiImage` if string
3. `"Pharo64-14"`

Example `~/.st/settings.json`:

```json
{
  "smalltalkCiImage": "Pharo64-14"
}
```

(Project-level `.st/settings.json` may be added later; v0.1 requires user-level `~/.st/settings.json` only.)

## Workspace awareness

On `session_start` / `before_agent_start`:

- Detect nearest `pds.json` and all `.smalltalk.ston` finds walking upward (document whether search is “nearest only” vs “collect until root”; **v0.1: walk to root, collect `.smalltalk.ston` paths, prefer nearest `pds.json`**).
- Append a short system-prompt paragraph with absolute paths.
- Do not auto-start slots or auto-run CI.
- When `connectSlot` is set, `ctx.ui.setStatus("st-slot", "[slotN]")`; clear when unbound.

## Branding

- No dependency: `extensions/welcome.ts` replaces Pi's built-in header via `ctx.ui.setHeader` (only when `ctx.mode === "tui"`).
- Ship `assets/banner.txt` (st ASCII, ≤ ~80 cols). The header shows the banner, `st vX · Smalltalk coding agent · Pi vY`, the project URL, and st slash-command hints; lines are clipped to the terminal width.
- `bin/st` loads welcome with `-e` only when starting an interactive TUI (`shouldLoadWelcome`: stdin/stdout are TTYs; not `--mode rpc|json`, `-p/--print`, `--st-doctor`, `--help`, `--version`, `--export`, `--list-models`, or a Pi subcommand). It is not listed in `pi.extensions`, so `pi install` never loads it.
- Users can override the banner with `~/.st/banner.txt`.

## Skills vendor workflow

Maintainer (release / sync script):

```bash
# Example — exact repos/paths pinned in skills.lock
gh skill install mumez/smalltalk-dev-plugin --all --pin <tag-or-sha> --dir skills --force
gh skill install mumez/pharo-dev-spaces pharo-dev-spaces --pin <tag-or-sha> --dir skills --force
```

Commit the copied trees + lock file listing repo, ref, and tree SHA. README documents how end users can install newer skills into their own agent skill directories without waiting for an `@mumez/st` release.

## Project structure (target)

```text
st-coding-agent/
├── SPEC.md
├── CLAUDE.local.md
├── package.json            # private; bin.st, bin.st-acp; pi manifest
├── skills.lock             # pinned gh skill refs
├── bin/
│   ├── st.js
│   └── st-acp.js
├── assets/
│   └── banner.txt
├── extensions/
│   ├── smalltalk.ts        # thin entry: MCP, register*, system prompt
│   └── welcome.ts          # st header; loaded by the st CLI for interactive TUI only
├── src/                    # unit tests sit next to sources as *.test.ts
│   ├── mcp.ts
│   ├── pds/
│   │   ├── index.ts        # registerPds: pds tool + /pds + /install-pds
│   │   ├── home.ts         # PDS_HOME / ~/.st/pharo-dev-spaces spec
│   │   ├── tool.ts         # runPds (injected side effects)
│   │   └── command.ts      # /pds argument parsing
│   ├── smalltalkci/
│   │   ├── index.ts        # registerSmalltalkCi: smalltalkci tool + /smalltalkci + /install-smalltalkci
│   │   ├── home.ts         # SMALLTALK_CI_HOME / ~/.st/smalltalkCI spec
│   │   ├── tool.ts         # runSmalltalkCi (injected side effects)
│   │   └── command.ts      # /smalltalkci argument parsing
│   ├── slash-commands.ts   # shared command-line splitting
│   ├── tool-command.ts     # shared slash-command → tool runner
│   ├── run-command.ts      # child-process runner
│   ├── output.ts           # output truncation
│   ├── install-tools.ts    # shared git-clone installer + /install-* registration
│   ├── homes.ts            # env → ~/.st home resolution
│   ├── settings.ts         # ~/.st/settings.json + image resolution
│   ├── workspace.ts
│   └── doctor.ts
├── skills/                 # pinned copies
├── mcp/                    # shipped MCP config
└── scripts/
    └── sync-skills.sh      # gh skill pin + copy
```

## Code style

- ESM TypeScript; inject side effects into tool runners (POC pattern).
- Pure functions for parsing, home/image resolution, marker discovery.
- Each feature directory's `index.ts` registers its Pi tools and commands; the extension entry only composes them.

```typescript
export function resolveSmalltalkCiImage(
  env: NodeJS.ProcessEnv,
  settings: { smalltalkCiImage?: string },
): string {
  const fromEnv = env.ST_SMALLTALK_CI_IMAGE?.trim();
  if (fromEnv) return fromEnv;
  const fromSettings = settings.smalltalkCiImage?.trim();
  if (fromSettings) return fromSettings;
  return "Pharo64-14";
}
```

## Testing strategy

- Unit tests: env placeholders, slash parsing, homes, image resolution, `.ston` auto-select (0 / 1 / many), install guards, workspace walk, pds/smalltalkci validation.
- `st --st-doctor` smoke in an isolated temp Pi dir (POC `drive-doctor`); never use the real `~/.pi`.
- Manual: welcome banner on `st`; `[slotN]` footer; Zed/`st-acp` smoke once.
- No full TUI e2e requirement in v0.1.

## Boundaries

**Always**

- Keep Pi unforked; integrate via public extension / package APIs and thin CLI wrappers.
- Preserve POC safety: refuse dangerous pds args and smalltalkCI `--headful`.
- Run unit tests before claiming a module done.
- English docs and shipped skill text.
- Keep skill pins explicit and reproducible (`skills.lock`).

**Ask first**

- Changing default clone URLs, `~/.st` layout, or default CI image.
- Pinning / bumping major Pi or pi-acp.
- Making the npm package public.
- Adding new MCP servers or bundling heavy toolchains into npm.

**Never**

- Commit secrets or machine-local paths into shipped config.
- Auto-run destructive pds operations without explicit user request.
- Bundle Tonel LSP in v0.1.
- Point verification harnesses at the real `~/.pi`.
- Load the welcome header in ACP/RPC sessions.

## Out of scope (v0.1)

- Tonel language server.
- Docker interop as a first-class installer (docs may mention it).
- Non-Pi hosts (Claude Code plugin remains `smalltalk-dev-plugin`).
- Multi-slot simultaneous interop bindings (one active `connectSlot`).
- Teaching pi-acp to surface extension slash commands (upstream limitation; track only).
- Project-level `.st/settings.json` (user-level only in v0.1).

## Success criteria (checklist)

- [ ] TypeScript package typechecks; unit tests pass.
- [ ] `st` launches with st welcome + extension; `--st-doctor` JSON is correct.
- [ ] `pi install` path documented and manually verified once (private registry).
- [ ] Skills tree matches `skills.lock` pins from `gh skill`.
- [ ] `/install-pds` and `/install-smalltalkci` populate `~/.st` and unblock tools.
- [ ] Env overrides win over `~/.st` for homes; image precedence matches this spec.
- [ ] One discovered `.ston` is used when path omitted; 0 / many require explicit path.
- [ ] Workspace markers appear in doctor + system prompt when present.
- [ ] After `connectSlot`, footer shows `[slotN]`.
- [ ] `st-acp` documented for Zed / pharo-agentic-browser; smoke verified once.
- [ ] README covers CLI, pi-extension, ACP, install commands, and ACP slash-command limits.

## Open questions

None — resolved 2026-03-26: GitHub Packages; welcome CLI-only; skill pins by tag. First pins: `mumez/smalltalk-dev-plugin@v2.4.1`, `mumez/pharo-dev-spaces@v1.3.1` (see `skills.lock`).

## Spec status

**Approved** (2026-03-26). Implementation follows `tasks/plan.md`.
