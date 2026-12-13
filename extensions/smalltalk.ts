import { existsSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { buildDoctorReport, DOCTOR_FLAG, writeDoctorReport } from '../src/doctor.js';
import { resolveToolHome } from '../src/homes.js';
import { appendStSystemPrompt, loadMcpServers, toMcpServerConfig } from '../src/mcp.js';
import { PDS_HOME_SPEC } from '../src/pds/home.js';
import { registerPds } from '../src/pds/index.js';
import { loadStSettings, resolveSmalltalkCiImage, stSettingsPath } from '../src/settings.js';
import { registerSkillsUpdate } from '../src/skills-update/index.js';
import { SMALLTALK_CI_HOME_SPEC } from '../src/smalltalkci/home.js';
import { registerSmalltalkCi } from '../src/smalltalkci/index.js';
import { readPackageVersion, ST_VERSION_FLAG } from '../src/version.js';
import { findWorkspaceMarkers, workspacePromptParagraph } from '../src/workspace.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const packageJsonPath = join(packageRoot, 'package.json');
const mcpPath = join(packageRoot, 'mcp/.mcp.json');

export default function (pi: ExtensionAPI): void {
  const mcpServers = loadMcpServers(mcpPath);
  for (const [name, entry] of Object.entries(mcpServers)) {
    pi.registerMcpServer(name, toMcpServerConfig(entry, process.env));
  }

  const pds = registerPds(pi, { mcpServers });
  registerSmalltalkCi(pi);
  registerSkillsUpdate(pi, { packageRoot });

  // The `st` CLI answers this flag itself. Registering it covers `pi -p --st-version` and --help.
  pi.registerFlag(ST_VERSION_FLAG, {
    description: 'Print the st version, then exit',
    type: 'boolean',
    default: false,
  });

  pi.registerFlag(DOCTOR_FLAG, {
    description:
      'Print a JSON report of st skills, MCP servers, tools, tool homes, workspace markers, and the smalltalkCI image, then exit',
    type: 'boolean',
    default: false,
  });

  pi.on('session_start', (_event, ctx) => {
    if (pi.getFlag(ST_VERSION_FLAG) === true) {
      // fd 1 directly: Pi redirects process.stdout to stderr outside interactive mode.
      writeSync(1, `${readPackageVersion(packageJsonPath)}\n`);
      process.exit(0);
    }
    if (pi.getFlag(DOCTOR_FLAG) !== true) {
      pds.startFromWorkspace(ctx, findWorkspaceMarkers(ctx.cwd).pdsContext);
      return;
    }
    const userHome = homedir();
    const report = buildDoctorReport({
      version: readPackageVersion(packageJsonPath),
      packageRoot,
      commands: pi.getCommands(),
      mcpServerNames: pi
        .getMcpServers()
        .map((server) => server.name)
        .filter((name) => name in mcpServers),
      toolNames: pi.getAllTools().map((tool) => tool.name),
      pdsHome: resolveToolHome(PDS_HOME_SPEC, process.env, userHome, existsSync),
      smalltalkCiHome: resolveToolHome(SMALLTALK_CI_HOME_SPEC, process.env, userHome, existsSync),
      markers: findWorkspaceMarkers(ctx.cwd),
      smalltalkCiImage: resolveSmalltalkCiImage(
        process.env,
        loadStSettings(stSettingsPath(userHome)),
      ),
    });
    writeDoctorReport(report);
    process.exit(0);
  });

  pi.on('before_agent_start', async (event, ctx) => {
    let systemPrompt = appendStSystemPrompt(event.systemPrompt);
    const workspace = workspacePromptParagraph(findWorkspaceMarkers(ctx.cwd));
    if (workspace !== null) systemPrompt = `${systemPrompt}\n\n${workspace}`;
    const slot = await pds.promptParagraph();
    if (slot !== null) systemPrompt = `${systemPrompt}\n\n${slot}`;
    return { systemPrompt };
  });
}
