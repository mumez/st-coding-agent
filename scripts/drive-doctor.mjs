#!/usr/bin/env node
// Isolated smoke test: run `st --st-doctor` with a temporary HOME, Pi agent dir, and
// workspace, then check the JSON report. Never reads or writes the real ~/.pi or ~/.st.
//
// Usage: node scripts/drive-doctor.mjs [--keep] [--cli <path-to-st-cli.js>]
//   Default cli is this repo's dist/cli.js (run `npm run build` first). Pass --cli to
//   check an installed package, e.g. <prefix>/lib/node_modules/@mumez/st/dist/cli.js.
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliIndex = process.argv.indexOf('--cli');
const cli =
  cliIndex > 0 ? resolve(process.argv[cliIndex + 1] ?? '') : join(repoRoot, 'dist/cli.js');
const keep = process.argv.includes('--keep');
const TIMEOUT_MS = 60_000;
const IMAGE = 'Pharo64-smoke';

function fail(message) {
  console.error(`drive-doctor: ${message}`);
  process.exit(1);
}

if (!existsSync(cli)) fail(`missing ${cli}. Run npm run build first.`);

const realHome = homedir();
const realPiDir = join(realHome, '.pi');

/** Map of path → mtimeMs for everything under dir (empty when dir is absent). */
function snapshot(dir) {
  const out = new Map();
  if (!existsSync(dir)) return out;
  const walk = (path) => {
    let stat;
    try {
      stat = statSync(path);
    } catch {
      return;
    }
    out.set(path, stat.mtimeMs);
    if (stat.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
  };
  walk(dir);
  return out;
}

function sameSnapshot(a, b) {
  if (a.size !== b.size) return false;
  for (const [path, mtime] of a) if (b.get(path) !== mtime) return false;
  return true;
}

const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'st-smoke-')));
const home = join(sandbox, 'home');
const agentDir = join(home, '.pi', 'agent');
const sessionDir = join(agentDir, 'sessions');
const workspace = join(sandbox, 'workspace');
const nested = join(workspace, 'src', 'pkg');
const smalltalkCiHome = join(home, '.st', 'smalltalkCI');

if (agentDir.startsWith(realPiDir + sep))
  fail(`agent dir ${agentDir} is inside the real ${realPiDir}`);

mkdirSync(sessionDir, { recursive: true });
mkdirSync(join(smalltalkCiHome, 'bin'), { recursive: true });
writeFileSync(join(smalltalkCiHome, 'bin', 'smalltalkci'), '#!/bin/sh\n');
writeFileSync(
  join(home, '.st', 'settings.json'),
  `${JSON.stringify({ smalltalkCiImage: IMAGE })}\n`,
);
mkdirSync(join(workspace, '.git'), { recursive: true });
mkdirSync(nested, { recursive: true });
writeFileSync(join(workspace, '.smalltalk.ston'), 'SmalltalkCISpec {}\n');
writeFileSync(join(workspace, 'pds.json'), '{}\n');
writeFileSync(join(workspace, 'pds-context.json'), '{"slot": "slot1", "sisPort": 8087}\n');

const env = { ...process.env };
for (const name of [
  'PDS_HOME',
  'SMALLTALK_CI_HOME',
  'ST_SMALLTALK_CI_IMAGE',
  'PI_CODING_AGENT_DIR',
  'PI_CODING_AGENT_SESSION_DIR',
]) {
  delete env[name];
}
Object.assign(env, {
  HOME: home,
  USERPROFILE: home,
  PI_CODING_AGENT_DIR: agentDir,
  PI_CODING_AGENT_SESSION_DIR: sessionDir,
  PI_OFFLINE: '1',
  PI_SKIP_VERSION_CHECK: '1',
});

const expected = {
  skills: readdirSync(join(repoRoot, 'skills'), { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && existsSync(join(repoRoot, 'skills', entry.name, 'SKILL.md')),
    )
    .map((entry) => entry.name)
    .sort(),
  mcpServers: ['smalltalk-interop', 'smalltalk-validator'],
  tools: ['pds', 'smalltalkci'],
  homes: {
    pds: { home: null },
    smalltalkCI: { home: smalltalkCiHome, source: 'default' },
  },
  markers: {
    searchRoot: workspace,
    stonPaths: [join(workspace, '.smalltalk.ston')],
    pdsJson: join(workspace, 'pds.json'),
    pdsContext: join(workspace, 'pds-context.json'),
  },
  smalltalkCiImage: IMAGE,
};

function check(report) {
  const errors = [];
  const eq = (label, actual, want) => {
    if (JSON.stringify(actual) !== JSON.stringify(want)) {
      errors.push(`${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(want)}`);
    }
  };
  if (typeof report.version !== 'string' || report.version.length === 0)
    errors.push('version is missing');
  eq('skills', report.skills, expected.skills);
  if (!report.skills?.includes('st-buddy')) errors.push('skills lack st-buddy');
  eq('mcpServers', report.mcpServers, expected.mcpServers);
  eq('tools', report.tools, expected.tools);
  eq('homes.pds.home', report.homes?.pds?.home, null);
  if (!String(report.homes?.pds?.problem ?? '').includes('/install-pds'))
    errors.push('homes.pds.problem does not suggest /install-pds');
  eq('homes.smalltalkCI', report.homes?.smalltalkCI, expected.homes.smalltalkCI);
  eq('markers', report.markers, expected.markers);
  eq('smalltalkCiImage', report.smalltalkCiImage, expected.smalltalkCiImage);
  return errors;
}

const before = snapshot(realPiDir);
const args = [cli, '--st-doctor', '--no-session', '--offline', '--approve'];
const child = spawn(process.execPath, args, {
  cwd: nested,
  env,
  detached: process.platform !== 'win32',
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
let settled = false;
child.stdout.on('data', (chunk) => {
  stdout += chunk;
  if (stdout.includes('\n')) finish('json');
});
child.stderr.on('data', (chunk) => {
  stderr += chunk;
});
child.on('exit', () => setImmediate(() => finish('exit')));
const timer = setTimeout(() => finish('timeout'), TIMEOUT_MS);

function stopGroup() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

function finish(reason) {
  if (settled) return;
  settled = true;
  clearTimeout(timer);
  // A piped doctor may print JSON and then linger on MCP children holding the pipe.
  stopGroup();

  const errors = [];
  if (reason === 'timeout') errors.push(`no JSON line within ${TIMEOUT_MS} ms`);
  let report = null;
  const line = stdout.split('\n').find((text) => text.trim().length > 0) ?? '';
  try {
    report = JSON.parse(line);
  } catch {
    errors.push(`stdout is not one JSON object: ${JSON.stringify(stdout.slice(0, 500))}`);
  }
  if (report) errors.push(...check(report));
  if (!sameSnapshot(before, snapshot(realPiDir)))
    errors.push(`the real ${realPiDir} changed during the run`);

  if (!keep) rmSync(sandbox, { recursive: true, force: true });
  if (errors.length > 0) {
    for (const error of errors) console.error(`drive-doctor: ${error}`);
    if (stderr.trim()) console.error(`--- st stderr ---\n${stderr.slice(-2000)}`);
    if (keep) console.error(`sandbox kept at ${sandbox}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, sandbox: keep ? sandbox : null, report }));
  process.exit(0);
}
