# @mumez/st

Battery-included Smalltalk (Pharo / Squeak) coding agent built on [Pi](https://github.com/earendil-works/pi-mono).

Product spec: [SPEC.md](./SPEC.md).

## Status

v0.1 scaffold in progress. See [tasks/todo.md](./tasks/todo.md).

## Development

```bash
npm install
npm test
npm run typecheck
node dist/cli.js --version
```

### Skills

Bundled skills under `skills/` are pinned copies from upstream tags (`skills.lock`). Refresh with:

```bash
npm run sync-skills   # requires `gh` with `gh skill`
```

Current pins: `mumez/smalltalk-dev-plugin@v2.4.1`, `mumez/pharo-dev-spaces@v1.3.1` (`pharo-dev-spaces` skill). Users may install newer skills into their own agent skill directories without waiting for an `@mumez/st` release.

## Private install (GitHub Packages)

```bash
# copy .npmrc.example → ~/.npmrc (or project .npmrc) and set NODE_AUTH_TOKEN
npm install -g @mumez/st
st
```

## ACP clients (Zed, pharo-agentic-browser)

`st-acp` is an [ACP](https://agentclientprotocol.com) server. It runs [pi-acp](https://github.com/svkozak/pi-acp) with `PI_ACP_PI_COMMAND` set to this package's `st`, so every session loads the st extension, bundled skills, MCP servers, and the `pds` / `smalltalkci` tools. A `PI_ACP_PI_COMMAND` already in the environment is overridden.

Zed (`settings.json`):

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

Other ACP clients such as pharo-agentic-browser: register `st-acp` (no arguments) as the agent command. If the client does not inherit your shell `PATH`, use the absolute path from `which st-acp`.

The model is Pi's default from your Pi settings (`~/.pi/agent/settings.json`); pi-acp does not pass `--model`.

### Slash commands over ACP

- The client's command list shows only pi-acp built-ins, file-based prompts, and `skill:*` commands. pi-acp does not list extension commands, so `/pds`, `/smalltalkci`, `/install-pds`, and `/install-smalltalkci` do not appear there.
- You can still type them. Over ACP (Pi RPC mode), st adds the command result to the session and starts a model turn, which reads the result and replies; without that turn the ACP prompt would never finish. Each such command therefore costs one model call. In the terminal `st`, they run without the model.
- Asking in natural language ("which pds slots are running?", "run smalltalkCI") uses the `pds` / `smalltalkci` tools and works the same way in both.
- The progress line, `[slotN]` footer, and welcome header are terminal-only.
