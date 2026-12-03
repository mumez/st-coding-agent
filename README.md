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
