# Tasks: st v0.1

Source: [SPEC.md](../SPEC.md) · Plan: [plan.md](./plan.md)

## Phase 1: Foundation

### Task 1: Package scaffold and `bin/st`

**Description:** Create TypeScript ESM package `@mumez/st` with `package.json` (private, GitHub Packages publishConfig, `pi` manifest, engines, bins), `tsconfig`, test runner, and `bin/st.js` that resolves Pi and spawns with `-e <packageRoot>` (port POC `bin/st.mjs`).

**Acceptance criteria:**
- [x] `package.json` name `@mumez/st`, `bin.st`, `keywords` includes `pi-package`, publishConfig suited to GitHub Packages
- [x] `st --help` / spawn reaches Pi (or clear error if Pi missing)
- [x] `tsc --noEmit` and empty/placeholder test suite run

**Verification:**
- [x] `npx tsc --noEmit`
- [x] `npm test`
- [x] Manual: `node bin/st.js --version` or equivalent Pi passthrough (`node dist/cli.js --version` → Pi 1.7.0)

**Dependencies:** None  
**Files likely touched:** `package.json`, `tsconfig.json`, `bin/st.js`, `extensions/smalltalk.ts` (stub), `.gitignore`, `.npmrc` example  
**Estimated scope:** M

### Task 2: MCP registration and st system prompt

**Description:** Port POC MCP load/`resolveEnv`/`registerMcpServer` and `before_agent_start` st identity paragraph into TypeScript. Ship MCP config (from smalltalk-dev-plugin `.mcp.json`).

**Acceptance criteria:**
- [x] Both `smalltalk-interop` and `smalltalk-validator` register with env placeholder expansion
- [x] System prompt appends st / st-buddy guidance
- [x] Unit tests for `resolveEnv` / placeholders

**Verification:**
- [x] Unit tests pass
- [x] Manual or doctor later lists MCP names (`st --st-doctor` lists them; Task 11)

**Dependencies:** Task 1  
**Files likely touched:** `src/mcp.ts`, `extensions/smalltalk.ts`, `mcp/.mcp.json`, `src/mcp.test.ts`  
**Estimated scope:** M

### Task 3: Pin skills with `gh skill` (tags)

**Description:** Add `scripts/sync-skills` and `skills.lock`. Copy skills from `mumez/smalltalk-dev-plugin` and pds skill from `mumez/pharo-dev-spaces` at chosen **tags**. Point `pi.skills` at `./skills`.

**Acceptance criteria:**
- [x] `skills/` populated; lock records repo + tag + provenance
- [x] Sync script is documented and idempotent with `--force`
- [x] `pi.skills` discovers bundled skills (doctor or Pi commands)

**Verification:**
- [x] Script dry-run/docs reviewed
- [x] At least one skill directory contains `SKILL.md` (15 skills)

**Dependencies:** Task 1  
**Files likely touched:** `scripts/sync-skills.sh`, `skills.lock`, `skills/**`, `package.json`, `src/skills.lock.test.ts`, `README.md`  
**Estimated scope:** M

### Checkpoint: Foundation

- [x] Package installs locally; extension stub loads
- [x] MCP + skills wired on paper / doctor stub
- [x] Review with human before tool ports if tags were missing and had to be created (tags existed: plugin `v2.4.1`, pds `v1.3.1`)

---

## Phase 2: Core tools

> Layout (refactor after Task 6): feature code lives in `src/pds/` and `src/smalltalkci/` (`tool.ts` runner, `command.ts` slash parsing, `index.ts` registers tool + command). `extensions/smalltalk.ts` only wires MCP, `register*`, and the system prompt.

### Task 4: `pds` tool and `/pds`

**Description:** Port `pds-tool` + slash parsing + `connectSlot` interop retarget from POC to TS with injected side effects and unit tests.

**Acceptance criteria:**
- [x] Same blocked args and `connectSlot` 1–5 behavior as POC
- [x] `/pds` runs tool without model and `sendMessage`s result
- [x] Tests cover validation and happy-path fakes

**Verification:**
- [x] `npm test` includes pds/slash tests (49 pass)
- [x] Manual optional if `PDS_HOME` available (`/pds list-slots` via `st --mode rpc` with real `PDS_HOME`; `--connect-slot` not exercised manually)

**Dependencies:** Task 2  
**Files likely touched:** `src/pds-tool.ts`, `src/slash-commands.ts`, `src/run-command.ts`, `src/tool-command.ts`, `src/mcp.ts`, `extensions/smalltalk.ts`, `src/*.test.ts`  
**Estimated scope:** M

### Task 5: Workspace marker discovery

**Description:** Implement upward walk collecting `.smalltalk.ston` paths and nearest `pds.json`; pure functions + tests. Wire prompt paragraph in extension (can land fully with Task 6/8).

**Acceptance criteria:**
- [x] Walk to git root or fs root per SPEC
- [x] Returns absolute paths; stable ordering (nearest-first for ston list)
- [x] Unit tests with temp dirs

**Verification:**
- [x] Unit tests for 0 / 1 / many ston and with/without `pds.json`

**Dependencies:** Task 1  
**Files likely touched:** `src/workspace.ts`, `src/workspace.test.ts`, `extensions/smalltalk.ts` (prompt paragraph wired)  
**Estimated scope:** S

### Task 6: `smalltalkci` tool, auto-`.ston`, image settings

**Description:** Port smalltalkci tool/command; add `~/.st/settings.json` + `ST_SMALLTALK_CI_IMAGE` resolution (default `Pharo64-14`); when path omitted and exactly one discovered `.ston`, use it.

**Acceptance criteria:**
- [x] Explicit `-s` and path win; else image precedence and auto-ston rules hold
- [x] 0 or many stons without path → clear error
- [x] Unit tests for image + path resolution

**Verification:**
- [x] `npm test` (86 pass)
- [x] Manual optional with `SMALLTALK_CI_HOME` (`/smalltalkci` via `st --mode rpc` with a fake `bin/smalltalkci`: auto-`.ston` from a subdir + image from `~/.st/settings.json`; real smalltalkCI not run)

**Dependencies:** Tasks 2, 5  
**Files likely touched:** `src/smalltalkci-tool.ts`, `src/settings.ts`, `src/slash-commands.ts`, `extensions/smalltalk.ts`, `src/*.test.ts`  
**Estimated scope:** M

### Task 7: Install commands and `~/.st` homes

**Description:** Home resolution (env → `~/.st/…`); `/install-pds` and `/install-smalltalkci` clone upstream into defaults; tools use resolved homes.

**Acceptance criteria:**
- [x] Missing home errors suggest the matching `/install-*`
- [x] Install refuses unsafe overwrite without confirmation
- [x] After install (fake git in tests), resolution succeeds

**Verification:**
- [x] Unit tests with temp HOME
- [x] Manual once: real clone optional (temp `HOME`, env unset via `st --mode rpc`: `/smalltalkci` → install hint; `/install-smalltalkci` + `/install-pds` cloned; repeat `/install-pds` is a no-op; `/pds list-slots` then ran from `~/.st/pharo-dev-spaces`)

**Dependencies:** Tasks 4, 6  
**Files likely touched:** `src/homes.ts`, `src/install-tools.ts`, `src/{pds,smalltalkci}/{home,index,tool}.ts`, `src/**/*.test.ts`  
**Estimated scope:** M

### Checkpoint: Core tools

- [x] All unit tests pass (103)
- [x] pds + smalltalkci + install + workspace covered
- [x] Human review before branding/ACP
  - Points of concern: While time-consuming processes such as `/pds build-snapshot` are running, I'd like to see some indication—such as animating dots “...”　to show that the process is active.

---

## Phase 3: UX, ACP, ship

### Task 8: Slot footer status

**Description:** On successful `connectSlot`, `ctx.ui.setStatus("st-slot", "[slotN]")`; clear when unbound/reset.

**Acceptance criteria:**
- [x] Status set/cleared in extension wiring around pds connect (tool and `/pds` both; cleared by a successful `slot N down` / `slot N reset` of the bound slot unless that run rebinds via `connectSlot`)
- [x] Key is stable `st-slot`

**Verification:**
- [x] Manual: connect slot, see footer (or unit-level spy on setStatus if injected) — unit tests in `src/pds/slot-status.test.ts` (108 pass); `st --mode rpc` with a fake `uv` + port listener: `/pds slot 1 up --connect-slot 1` → `setStatus st-slot [slot1]`, `/pds slot 2 down` → no change, `/pds slot 1 down` → cleared. TUI footer not eyeballed yet.

**Dependencies:** Task 4  
**Files likely touched:** `src/pds/slot-status.ts`, `src/pds/slot-status.test.ts`, `src/pds/index.ts`, `src/tool-command.ts` (command `execute` now receives `ctx`), `src/smalltalkci/index.ts`  
**Estimated scope:** S

### Task 13: Progress indicator for long-running commands

**Description:** From the Phase 2 human review: while long pds/smalltalkCI runs (`/pds build-snapshot`, `setup-plain`, `prepare-dev-base`, `slot N reset`, `/smalltalkci`, `/install-*` clones) are in progress, the TUI shows nothing, so it is unclear whether st is still working. Show an animated indicator (e.g. `pds build-snapshot...` with cycling dots and elapsed time) for the duration of the run, and remove it when the run ends (success, failure, timeout, or abort).

**Acceptance criteria:**
- [x] Slash commands (`/pds`, `/smalltalkci`, `/install-*`) show an animated status/widget while the child process runs, cleared on every exit path (one-line `st-progress` widget above the editor, from the first 500ms tick so quick runs do not flicker)
- [x] Model-invoked `pds` / `smalltalkci` tool calls show progress too (e.g. periodic `onUpdate` with elapsed time) so the tool row is not static
- [x] No-op without UI (`--mode rpc`, print, ACP); no timers left running after completion (gated on `ctx.mode === 'tui'`; interval cleared in `finally` and `unref`ed)
- [x] Ticker logic is injectable (clock/timer) and unit-tested

**Verification:**
- [x] Unit tests for start/stop/clear on success, error, and abort (117 pass; abort surfaces as the run resolving/rejecting, covered by the same `finally` path)
- [x] Manual: `/pds build-snapshot` (or a slow fake `uv`) in interactive `st` shows animated dots, then clears (tmux + 4s fake `uv`: `/pds build-snapshot..  1s` → `.   2s` → `... 3s`, gone after the result). Model-invoked tool row not eyeballed yet.

**Dependencies:** Tasks 4, 6, 7 (shares UI wiring with Task 8)  
**Files likely touched:** `src/progress.ts`, `src/progress.test.ts`, `src/tool-command.ts`, `src/tool-command.test.ts`, `src/install-tools.ts`, `src/{pds,smalltalkci}/index.ts`  
**Estimated scope:** S–M

### Task 9: CLI welcome branding

**Description:** ~~Depend on `@codesook/pi-welcome-screen`~~ (dropped 2026-12-05: it targets Oh-My-Pi, pulls in `@oh-my-pi/pi-coding-agent` ~64 MB as a peer, and has no API for st defaults). Ship st's own header extension `extensions/welcome.ts` (`ctx.ui.setHeader`) + `assets/banner.txt`; `bin/st` passes `-e` welcome only for interactive TUI (not rpc/doctor/print).

**Acceptance criteria:**
- [x] Interactive `st` shows st-branded welcome (banner, `st v0.1.0 · Smalltalk coding agent · Pi v1.7.0`, URL, slash-command hints; `~/.st/banner.txt` overrides the banner)
- [x] `st --mode rpc` / `--st-doctor` do not load welcome `-e`
- [x] Not registered on `pi install` extension-only path (not in `pi.extensions`)

**Verification:**
- [x] Unit/logic test for “shouldLoadWelcome(argv)” (`src/welcome-argv.test.ts`, `src/welcome.test.ts`, `buildPiArgv` test; 126 pass)
- [x] Manual: `st` once (tmux 100×120: header rendered above `[Skills]`, `welcome.ts` in `[Extensions]`; `--version` and `--mode rpc` `get_state` still work)

**Dependencies:** Task 1  
**Files likely touched:** `src/cli.ts`, `src/resolve-pi.ts`, `src/welcome-argv.ts`, `src/welcome.ts`, `extensions/welcome.ts`, `assets/banner.txt`, `SPEC.md`, `tasks/plan.md`  
**Estimated scope:** M

### Task 10: `st-acp` and ACP docs

**Description:** Add `bin/st-acp.js` wrapping `pi-acp` with `PI_ACP_PI_COMMAND` set to absolute `st`. Document Zed / pharo-agentic-browser and slash-command limitation.

**Acceptance criteria:**
- [x] `st-acp` on PATH after install (`bin.st-acp` → `dist/acp.js`; `pi-acp@^0.0.35` dependency, imported in-process)
- [x] Env forces st so RPC gets package `-e` (`PI_ACP_PI_COMMAND` = absolute `dist/cli.js`, overriding any existing value; build marks both bins executable)
- [x] README section for ACP clients
- [x] Added: typed `/pds` etc. hung the ACP turn (pi-acp waits for `agent_end`); in RPC mode command results (and parse problems, `/install-*` results) are sent with `triggerTurn: true` so the model replies and the turn ends

**Verification:**
- [x] Smoke: process starts (or `--help` / import); full Zed check manual once — ACP JSON-RPC driver: `initialize` → `session/new` OK with `skill:st-buddy` etc. in available commands; `/pds list-slots` → `end_turn` (was a hang). `st --mode rpc --model github-copilot/claude-haiku-5.5`: model summarized the `/pds` result without re-running it. **Zed not tried yet.** (Pi default model `gemini-4-argon` now 404s — local Pi settings, not st.)
- [x] Docs mention extension slash gap (README + SPEC "ACP limitations")

**Dependencies:** Tasks 1, 2  
**Files likely touched:** `src/acp.ts`, `src/acp-env.ts`, `src/acp-env.test.ts`, `src/tool-command.ts`, `src/install-tools.ts`, `package.json`, `README.md`, `SPEC.md`, `tasks/plan.md`  
**Estimated scope:** M

### Task 11: Doctor and isolated smoke

**Description:** Expand `--st-doctor` JSON: skills, MCP, tools, resolved homes, markers, CI image. Add isolated-dir smoke script (POC drive-doctor pattern).

**Acceptance criteria:**
- [x] Doctor JSON matches SPEC fields
- [x] Smoke never uses real `~/.pi`

**Verification:**
- [x] Smoke script exits 0 in CI/local (`npm run smoke` → `scripts/drive-doctor.mjs`)
- [x] `npm test`

**Dependencies:** Tasks 3–7  
**Files likely touched:** `src/doctor.ts`, `extensions/smalltalk.ts`, `scripts/drive-doctor.mjs`  
**Estimated scope:** M

### Task 12: README and GitHub Packages

**Description:** User-facing README: CLI, `pi install`, ACP, install commands, settings, private install from GitHub Packages. Align `publishConfig` / `.npmrc` examples.

**Acceptance criteria:**
- [x] Install auth steps for GitHub Packages
- [x] All three distribution modes documented
- [ ] SPEC success checklist items that are doc-only checked off in PR description later

**Verification:**
- [x] README reviewed against SPEC success criteria
- [x] No secrets in examples

**Dependencies:** Tasks 9–11  
**Files likely touched:** `README.md`, `.npmrc.example`, `package.json`, `.github/workflows/*.yml`

Also: `files` now ships `src/` (the extension imports `../src/*.js`; it was missing from the tarball), drops test files, removes `private: true` (blocks `npm publish`), and raises engines to `>=22.19`. CI runs typecheck, tests, and the doctor smoke on both the repo build and a packed install.  
**Estimated scope:** S

### Checkpoint: Complete

- [ ] SPEC success criteria checklist satisfied or explicitly deferred with reason
- [ ] Unit tests + doctor smoke green
- [ ] Ready for private publish dry-run

---

## Progress

| Task | Status |
|------|--------|
| 1 Scaffold + bin/st | done |
| 2 MCP + prompt | done |
| 3 Skill pins | done |
| 4 pds | done |
| 5 Workspace | done |
| 6 smalltalkci + settings | done |
| 7 Install + homes | done |
| 8 Slot footer | done |
| 13 Progress indicator | done |
| 9 Welcome CLI | done |
| 10 st-acp | done |
| 11 Doctor smoke | done |
| 12 README + GH Packages | done (PR checklist pending) |
