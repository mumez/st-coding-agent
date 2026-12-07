import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { buildDoctorReport, DOCTOR_FLAG, writeDoctorReport } from '../src/doctor.js';
import { resolveToolHome } from '../src/homes.js';
import { appendStSystemPrompt, loadMcpServers, toMcpServerConfig } from '../src/mcp.js';
import { registerPds } from '../src/pds/index.js';
import { PDS_HOME_SPEC } from '../src/pds/home.js';
import { loadStSettings, resolveSmalltalkCiImage, stSettingsPath } from '../src/settings.js';
import { registerSmalltalkCi } from '../src/smalltalkci/index.js';
import { SMALLTALK_CI_HOME_SPEC } from '../src/smalltalkci/home.js';
import { findWorkspaceMarkers, workspacePromptParagraph } from '../src/workspace.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const mcpPath = join(packageRoot, 'mcp/.mcp.json');

function packageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '?';
  } catch {
    return '?';
  }
}

export default function (pi: ExtensionAPI): void {
  const mcpServers = loadMcpServers(mcpPath);
  for (const [name, entry] of Object.entries(mcpServers)) {
    pi.registerMcpServer(name, toMcpServerConfig(entry, process.env));
  }

  registerPds(pi, { mcpServers });
  registerSmalltalkCi(pi);

  pi.registerFlag(DOCTOR_FLAG, {
    description:
      'Print a JSON report of st skills, MCP servers, tools, tool homes, workspace markers, and the smalltalkCI image, then exit',
    type: 'boolean',
    default: false,
  });

  pi.on('session_start', (_event, ctx) => {
    if (pi.getFlag(DOCTOR_FLAG) !== true) return;
    const userHome = homedir();
    const report = buildDoctorReport({
      version: packageVersion(),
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
      smalltalkCiImage: resolveSmalltalkCiImage(process.env, loadStSettings(stSettingsPath(userHome))),
    });
    writeDoctorReport(report);
    process.exit(0);
  });

  pi.on('before_agent_start', (event, ctx) => {
    let systemPrompt = appendStSystemPrompt(event.systemPrompt);
    const workspace = workspacePromptParagraph(findWorkspaceMarkers(ctx.cwd));
    if (workspace !== null) systemPrompt = `${systemPrompt}\n\n${workspace}`;
    return { systemPrompt };
  });
}
