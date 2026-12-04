import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { appendStSystemPrompt, loadMcpServers, toMcpServerConfig } from '../src/mcp.js';
import { registerPds } from '../src/pds/index.js';
import { registerSmalltalkCi } from '../src/smalltalkci/index.js';
import { findWorkspaceMarkers, workspacePromptParagraph } from '../src/workspace.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const mcpPath = join(packageRoot, 'mcp/.mcp.json');

export default function (pi: ExtensionAPI): void {
  const mcpServers = loadMcpServers(mcpPath);
  for (const [name, entry] of Object.entries(mcpServers)) {
    pi.registerMcpServer(name, toMcpServerConfig(entry, process.env));
  }

  registerPds(pi, { mcpServers });
  registerSmalltalkCi(pi);

  pi.on('before_agent_start', (event, ctx) => {
    let systemPrompt = appendStSystemPrompt(event.systemPrompt);
    const workspace = workspacePromptParagraph(findWorkspaceMarkers(ctx.cwd));
    if (workspace !== null) systemPrompt = `${systemPrompt}\n\n${workspace}`;
    return { systemPrompt };
  });
}
