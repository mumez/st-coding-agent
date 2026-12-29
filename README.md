# @mumez/st

A ready-to-use coding agent for Smalltalk (Pharo / Squeak), built on [Pi](https://github.com/earendil-works/pi-mono).

![st welcome screen in the terminal](./docs/screenshots/st.png)

You can get the following smalltalk development features without having to add each component yourself.

- **Skills**: copies of the [smalltalk-dev-plugin](https://github.com/mumez/smalltalk-dev-plugin) skills (Tonel editing, import/export, lint, test, debugging, …), the [pharo-dev-spaces](https://github.com/mumez/pharo-dev-spaces) skill, and the [meteor-scope](https://github.com/mumez/MeteorScope) skill, each pinned to a release tag.
- **MCP servers**: [smalltalk-interop](https://github.com/mumez/smalltalk-interop-mcp-server) (talks to a running image) and [smalltalk-validator](https://github.com/mumez/smalltalk-validator-mcp-server) (Tonel syntax and lint).
- **Tools and commands**: `pds` for [pharo-dev-spaces](https://github.com/mumez/pharo-dev-spaces) slots and `smalltalkci` for [smalltalkCI](https://github.com/hpi-swa/smalltalkCI) runs. The model can call both as tools, and you can run them yourself as `/pds` and `/smalltalkci`.
- **Workspace awareness**: st detects `pds.json`, `pds-context.json`, and `.smalltalk.ston`, and shows the bound pds slot in the footer as `[slotN]`.

Release notes: [CHANGES.md](./CHANGES.md).

## Requirements

- `node`, `uv` and `git` on `PATH` 
  - [Node.js](https://nodejs.org/) **22.19 or later**
  - [uv](https://docs.astral.sh/uv/): st starts the MCP servers with `uvx` and runs `pds` with `uv run`.
  - [git](https://git-scm.com/): MCP servers fetched from GitHub, and `/install-pds`, `/install-smalltalkci`, `/update-pds`, and `/update-smalltalkci` use it.
- A running Pharo / Squeak image with **Smalltalk Interop Server** ( [PharoSIS](https://github.com/mumez/PharoSmalltalkInteropServer) / [SqueakSIS](https://github.com/mumez/SqueakSmalltalkInteropServer) ) for in-image tools.
- A Pi model provider (API key or `st auth login`; `pi auth login` if you install st as a Pi extension). st uses your normal Pi model settings.

Needed only for some features:

- [GitHub CLI (`gh`)](https://cli.github.com) **2.90.0 or later** (the first release with `gh skill`), logged in with `gh auth login` or `GH_TOKEN`, for `/update-st-skills`
- `bash`, `curl`, and `unzip` for `pds setup-plain` and `smalltalkci`, which download Pharo images and VMs

### Supported platforms

Linux, macOS, and Windows (WSL).

Native Windows is not fully supported, because these features do not work there:

- [pharo-dev-spaces](https://github.com/mumez/pharo-dev-spaces): the `pds` tool, `/pds`, and slots
- [AgenticBrowser](https://github.com/mumez/pharo-agentic-browser)

## Installation

There are two ways to install st. Both give you the same skills, MCP servers, tools, and slash commands.
If you are not sure, choose the standalone command.

### Standalone `st` command

```bash
npm install -g @mumez/st
```

This puts two commands on your `PATH`: `st` for the terminal and `st-acp` for editors and other ACP clients.

To update st and its Pi, run `npm install -g @mumez/st@latest`.

### Extension for an existing Pi

```bash
pi install npm:@mumez/st
```

This loads st into your `pi`. It does not provide the `st` and `st-acp` commands, but st-bundled skills, tools, commands, and MCP servers are available.

### Comparison

| | Standalone `st` command | Extension for an existing Pi |
|---|---|---|
| Install | `npm install -g @mumez/st` | `pi install npm:@mumez/st` |
| Pi | Installed along with st | The `pi` you already have |
| Run in the terminal | `st` | `pi` |
| Connect an editor (ACP) | `st-acp` | Separately installable as `pi-acp` |

### Migrating from GitHub Packages

Releases up to v0.2.1 were published privately on GitHub Packages. From v0.2.2, `@mumez/st` is a public package on npmjs and needs no token. If your `~/.npmrc` still has `@mumez:registry=https://npm.pkg.github.com`, remove that line (and the matching `//npm.pkg.github.com/:_authToken=...` line), then reinstall.

## Check the installation

```bash
st --version      # st and Pi versions, e.g. "0.1.0 - based on pi 1.7.0" (also -v)
st --st-version   # st version only, e.g. "0.1.0"
st --st-doctor
```

If you installed st with `pi install`, use `pi -p --st-version`. `pi --version` still prints only the Pi version.

`st --st-doctor` prints one JSON object and exits:

| Field | Meaning |
|---|---|
| `version` | `@mumez/st` version |
| `skills` | Bundled skills that Pi loaded |
| `mcpServers` | Registered MCP servers (`smalltalk-interop`, `smalltalk-validator`) |
| `tools` | st tools (`pds`, `smalltalkci`) |
| `homes.pds`, `homes.smalltalkCI` | Resolved checkout and its source (`env` or `default`), or `home: null` with a `problem` telling you how to install it |
| `markers` | Workspace search root, every `.smalltalk.ston` found (nearest first), the nearest `pds.json`, and the nearest `pds-context.json` |
| `smalltalkCiImage` | Image smalltalkCI uses when `-s` is omitted |

The doctor does not connect to the MCP servers or run the tools, so a missing `uv` or a stopped image does not show up here.

## Usage

### In the terminal

With the standalone command:

```bash
st                                # interactive session with the st welcome header
st -p "explain this package"      # run one prompt in print mode
```

With the extension, run `pi` as usual. The st welcome header is shown only by `st`.

`st` accepts every Pi flag and argument.

> **Note:** `st --help` and other command output come from Pi, so their examples and hints say `pi`. Read `pi` as `st`: for example, where they say `pi install <source>`, run `st install <source>`.

Pi's subcommands also work: `st install`, `remove` (`uninstall`), `update`, `list`, `config`, `auth`, and `mcp`.

- They run as plain Pi commands on your Pi configuration (`~/.pi/agent`, or `.pi/` in the project with `-l`), so changes also apply to `pi`.
- What st bundles is not part of that configuration, so `st list` and `st mcp list` do not show it. Use `st --st-doctor` instead.
- `st update` does not update Pi itself, because that would install a separate global Pi instead of updating the one st uses. [Update st with npm](#standalone-st-command) instead. `st update --extensions`, `--models`, and `st update <source>` work as in Pi.

### From an editor or another ACP client

`st-acp` is an [ACP](https://agentclientprotocol.com) server that comes with the [standalone installation](#standalone-st-command). It runs [pi-acp](https://github.com/svkozak/pi-acp) with `PI_ACP_PI_COMMAND` set to this package's `st`, so every session loads the st extension, bundled skills, MCP servers, and the `pds` / `smalltalkci` tools. st overrides any `PI_ACP_PI_COMMAND` already set in the environment.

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

Other ACP clients such as pharo-agentic-browser: register `st-acp` (no arguments) as the agent command. If the client does not inherit your shell `PATH`, use the absolute path printed by `which st-acp`.

If you installed st as a Pi extension, `st-acp` is not available. Install [pi-acp](https://github.com/svkozak/pi-acp) yourself (`npm install -g pi-acp`) and register `pi-acp` as the agent command. It runs your `pi`, which loads the st extension.

pi-acp does not pass `--model`, so the model comes from your Pi settings (`~/.pi/agent/settings.json`).

#### Slash commands over ACP

- The client's command list shows only pi-acp built-ins, file-based prompts, and `skill:*` commands. pi-acp does not list extension commands, so `/pds`, `/smalltalkci`, `/install-pds`, `/install-smalltalkci`, `/update-pds`, `/update-smalltalkci`, and `/update-st-skills` do not appear there.
- You can still type them. Over ACP (Pi RPC mode), st adds the command result to the session and starts a model turn that reads the result and replies; without that turn the ACP prompt would never finish. Each such command therefore costs one model call. In the terminal `st`, they run without the model.
- Natural-language requests ("which pds slots are running?", "run smalltalkCI") use the `pds` / `smalltalkci` tools and behave the same in both.
- The progress line, the `[slotN]` footer, and the welcome header appear only in the terminal.

## pharo-dev-spaces and smalltalkCI

Neither tool is bundled. st finds each checkout this way:

| Tool | Lookup order | Install command |
|---|---|---|
| pharo-dev-spaces | `PDS_HOME` → `~/.st/pharo-dev-spaces` | `/install-pds` |
| smalltalkCI | `SMALLTALK_CI_HOME` → `~/.st/smalltalkCI` | `/install-smalltalkci` |

The install commands shallow-clone the upstream repository into `~/.st/…`. If a valid checkout is already there, they leave it alone and tell you to run `/update-pds` or `/update-smalltalkci`. If something else is in the way, they ask before moving it aside to a `.bak-<timestamp>` directory, and nothing is deleted. An environment variable is used only if it is an absolute path to a valid checkout.

`/update-pds` and `/update-smalltalkci` fast-forward only the matching `~/.st` checkout. They fetch the current branch from `origin` and merge with `--ff-only`. A shallow clone stays shallow; a full clone stays full. They refuse a dirty tree, untracked files, detached HEAD, a missing `origin`, or a history that cannot fast-forward, and they never reset, force-update, or delete. If `PDS_HOME` or `SMALLTALK_CI_HOME` points at a different valid checkout, st keeps using that checkout and the update command still only touches `~/.st`. These are slash commands only, not model tools.

### Commands

| Command | Behavior |
|---|---|
| `/pds <args…> [--connect-slot N]` | Run `pds` without the model. With `--connect-slot N`, st waits for that slot's SIS port and points `smalltalk-interop` at it, and the footer shows `[slotN]`. With a [default slot](#default-slot-pds-contextjson), `/pds up`, `/pds gui`, `/pds down`, `/pds status`, and `/pds reset` act on that slot; `up` and `gui` also connect to it. |
| `/smalltalkci [-s <image>] [<path/.smalltalk.ston>]` | Run smalltalkCI. Without a path, st uses the workspace's `.smalltalk.ston` if exactly one was found. |
| `/install-pds`, `/install-smalltalkci` | Clone the tool into `~/.st`. |
| `/update-pds`, `/update-smalltalkci` | Fast-forward the matching `~/.st` checkout. |

Examples:

```text
/pds list-slots
/pds slot 1 up --connect-slot 1
/pds up            # with a default slot N: /pds slot N up --connect-slot N
/smalltalkci
/smalltalkci -s Pharo64-13 /abs/path/to/.smalltalk.ston
```

To run tests in the image smalltalk-interop is connected to, ask for them in plain language; st uses the interop test tools. smalltalkCI is for CI-style runs in a fresh image.

## Settings

### smalltalkCI image

When `-s` is omitted, the image is the first of:

1. `ST_SMALLTALK_CI_IMAGE` environment variable
2. `smalltalkCiImage` in `~/.st/settings.json`
3. `Pharo64-14`

```json
{
  "smalltalkCiImage": "Pharo64-14"
}
```

### Environment variables

| Variable | Purpose |
|---|---|
| `PDS_HOME` | pharo-dev-spaces checkout (overrides `~/.st/pharo-dev-spaces`) |
| `SMALLTALK_CI_HOME` | smalltalkCI checkout (overrides `~/.st/smalltalkCI`) |
| `ST_SMALLTALK_CI_IMAGE` | Default smalltalkCI image |
| `SIS_PORT` | Smalltalk Interop Server port for `smalltalk-interop` (default `8086`) |

### Workspace markers

At the start of each agent turn, st walks from the current directory up to the git root (or to the filesystem root outside a git repository). It collects every `.smalltalk.ston` and the nearest `pds.json`, and adds their absolute paths to the system prompt. st never starts slots or runs smalltalkCI on its own; the only exception is the startup question below, which you answer.

### Default slot (`pds-context.json`)

`pds slot N <agent>` writes `pds-context.json` into the agent's workdir, recording the slot and its SIS port. When st starts in a directory whose nearest `pds-context.json` (searched up to the git root) is valid, st runs `pds slot N status` and compares the port with the file's `sisPort`:

- **Ports differ, or the status check fails**: the file probably comes from another pds root. st ignores it, warns in the TUI, and notes it in the system prompt.
- **Slot running**: st connects `smalltalk-interop` to it without asking and shows `[slotN]`.
- **Slot stopped**: in the TUI, st asks `up`, `gui`, or `no`. `up` and `gui` start the slot and connect to it. `no` only points `smalltalk-interop` at the slot's SIS port. A slot without an image is not offered; create it with `/pds reset`.
- **pharo-dev-spaces not installed**: st points `smalltalk-interop` at the file's `sisPort` and suggests `/install-pds` in the TUI.

Outside the TUI (RPC, ACP, print), st never asks and never starts a slot. It connects to a running slot and otherwise points `smalltalk-interop` at the slot's SIS port. Unless the file was ignored, its slot becomes the session's default slot: the system prompt names it, and `/pds` accepts the shorthands above. The `pds` model tool still takes explicit slot numbers.

st also writes `pds-context.json` itself, in the same format as pds, with `"agent": "st"`. It does so every time it points `smalltalk-interop` at a slot: after a connection through the `pds` tool, `/pds … --connect-slot N`, `/pds up` / `gui`, or the startup flow, and when the startup flow only points at the slot's SIS port. st overwrites the nearest file found at startup (even one it ignored), or creates one in the current directory and keeps using it for the session. `pdsRoot` is the pds home st uses, or the file's previous value when pharo-dev-spaces is not installed. Inside a git repository, st adds `pds-context.json` to `.git/info/exclude`. st refuses a symlink that resolves outside the file's directory, and never deletes the file. The slot it writes becomes the session's default slot, so the `/pds` shorthands and the system prompt follow the latest connection. If the file cannot be written, the connection still succeeds: st warns in the TUI and adds a `Warning:` line to the `pds` result.

## Skills

The `skills/` directory holds copies of upstream skills, each pinned to a release tag recorded in [`skills.lock`](./skills.lock). 

- `mumez/smalltalk-dev-plugin`
- `mumez/pharo-dev-spaces` (`pharo-dev-spaces` skill)
- `mumez/MeteorScope` (`meteor-scope` skill)

`/update-st-skills [--force]` replaces those copies with the latest GitHub release tags. It installs every skill from `mumez/smalltalk-dev-plugin`, only the `pharo-dev-spaces` skill from `mumez/pharo-dev-spaces`, and only the `meteor-scope` skill from `mumez/MeteorScope`, then rewrites `skills.lock`. In the TUI it shows the current tag and the new tag and asks before replacing anything. Without a UI (RPC or ACP) it proceeds. `--force` re-fetches even when every pin already matches the latest tags. GitHub CLI is required, including `gh skill`; if `gh` is missing, the command tells you to install it from https://cli.github.com and changes nothing. A development checkout — a package directory that contains `.git` — is refused; update that tree with `npm run sync-skills`. This is a slash command only, not a model tool. After a successful update, restart the session or run `/reload` before the new skills take effect. Reinstalling st puts the package's original `skills/` back, so a runtime update does not survive a reinstall.

## Development

```bash
npm install
npm run typecheck
npm test              # build + unit tests
npm run smoke         # build + isolated `st --st-doctor` check
node dist/cli.js --version
```

`npm run smoke` (`scripts/drive-doctor.mjs`) runs `st --st-doctor` with a temporary `HOME`, Pi agent directory, and workspace, then checks every report field. It fails if the real `~/.pi` changes during the run. To check an installed package instead of the repo build, pass `--cli <prefix>/lib/node_modules/@mumez/st/dist/cli.js`. Add `--keep` to keep the sandbox for inspection.

Refresh the pinned skills (requires `gh` 2.90.0 or later and `python3`). The release tags are set in [`skill-pins.env`](./skill-pins.env) (`SMALLTALK_DEV_PLUGIN_PIN`, `PDS_SKILL_PIN`, `METEOR_SCOPE_SKILL_PIN`); bump a tag there, then run:

```bash
npm run sync-skills
```

### CI and releases

- [`ci.yml`](./.github/workflows/ci.yml) runs on pushes to `main` and on pull requests, on Node 22.19 and 24. It runs the typecheck, the unit tests, the doctor smoke against the repo build, and the doctor smoke against a packed tarball installed into a temporary prefix.
- [`publish.yml`](./.github/workflows/publish.yml) publishes to npmjs when a `v*` tag is pushed. The tag must match the `package.json` version, and a prerelease version (`0.3.0-rc.1`) is published under the `next` dist-tag. The job uses npm trusted publishing (OIDC) from the `npm` GitHub environment, so it needs no `NPM_TOKEN` secret, and npm attaches provenance to each release.

```bash
npm version patch     # bumps package.json and creates the v* tag
git push --follow-tags
```


## License

[MIT](./LICENSE)
