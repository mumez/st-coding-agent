# Implementation Plan: st v0.1

## Overview

Port `../st-coding-agent.poc` into this TypeScript repo as `@mumez/st` (private on GitHub Packages): a thin Pi wrapper with bundled MCP + pinned skills, pds/smalltalkCI tools and installers, workspace awareness, CLI-only welcome branding, and an ACP entrypoint (`st-acp`). Spec: [SPEC.md](../SPEC.md).

## Architecture Decisions

- **No Pi fork.** CLI resolves Pi and spawns with `-e`; same package is a `pi-package`.
- **Port POC contracts.** Keep pds/smalltalkci validation, blocked args, timeouts, and injected side effects; rewrite in TS without changing tool semantics except SPEC additions (homes, auto-`.ston`, default image).
- **Skills via `gh skill --pin <tag>`.** Committed copies + `skills.lock`; sync script for maintainers.
- **Welcome CLI-only.** `bin/st` adds `-e extensions/welcome.ts` (own `setHeader` banner, no dependency; replaced `@codesook/pi-welcome-screen` on 2026-12-05) only in interactive TUI; never for RPC/doctor/print.
- **ACP via wrapper.** `st-acp` runs `pi-acp` with `PI_ACP_PI_COMMAND=<absolute st>`; document extension slash-command limits.
- **Publish target.** GitHub Packages (`@mumez` scope); README covers auth/install.

## Dependency graph

```text
packaging
    └── mcp-skills (MCP + pinned skills + prompt identity)
            ├── pds-integration
            ├── smalltalkci-integration ← workspace marker helpers
            └── workspace-awareness (markers + slot status)
                    └── tool-installers (~/.st clone commands)
    ├── branding (welcome on interactive st)
    └── acp (st-acp)
            └── doctor polish (full report)
```

## Task list (index)

See [todo.md](./todo.md) for acceptance criteria and verification. Order:

1. Package scaffold + `bin/st` (Pi `-e`)
2. MCP registration + system prompt (TS port)
3. Skill sync script + first tag pins
4. `pds` tool + `/pds`
5. Workspace discovery helpers
6. `smalltalkci` tool + `/smalltalkci` (auto-`.ston`, image settings)
7. `/install-pds` + `/install-smalltalkci` + home resolution
8. Slot footer status
9. CLI welcome branding
10. `st-acp` + ACP docs
11. `--st-doctor` expansion + drive smoke
12. README + GitHub Packages publish notes

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Pi API drift vs POC version | High | Pin Pi minor; run doctor smoke after bumps |
| `gh skill` CLI / path quirks | Med | Script + lockfile; CI check that `skills/` matches lock |
| pi-acp ignores extension slash commands | Med | Document; prefer tools in ACP. Typed commands hung the turn (pi-acp waits for `agent_end`), so in RPC mode the result is sent with `triggerTurn` (decided 2026-12-05) |
| GitHub Packages auth friction | Med | Document `NODE_AUTH_TOKEN` / `.npmrc` early in README |
| Welcome double-load with user-installed copy | Low | Only `-e` welcome from `st` CLI; do not declare it in `pi.extensions` for package install path |
| smalltalk-dev-plugin / pds repos lack tags | Med | Create or choose existing tags at first sync; record in `skills.lock` |

## Parallelization

After Task 1–3 (scaffold + MCP + skills): Tasks 4 and 5 can proceed in parallel; Task 6 needs 5; Task 7 needs 4 and 6; 8–10 can parallelize after 7; 11–12 last.

## Verification commands (target)

```bash
npm test
npx tsc --noEmit
node bin/st.js --st-doctor    # isolated HOME / Pi dir in smoke script
```

Exact script names land in Task 1 `package.json`.
