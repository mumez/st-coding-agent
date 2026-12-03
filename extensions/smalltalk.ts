import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import {
  appendStSystemPrompt,
  loadMcpServers,
  toMcpServerConfig,
} from '../src/mcp.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const mcpPath = join(packageRoot, 'mcp/.mcp.json');

export default function (pi: ExtensionAPI): void {
  const mcpServers = loadMcpServers(mcpPath);

  for (const [name, entry] of Object.entries(mcpServers)) {
    pi.registerMcpServer(name, toMcpServerConfig(entry, process.env));
  }

  pi.on('before_agent_start', (event) => {
    return {
      systemPrompt: appendStSystemPrompt(event.systemPrompt),
    };
  });
}
