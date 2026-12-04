import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  appendStSystemPrompt,
  loadMcpServers,
  resolveEnv,
  resolveEnvValue,
  ST_SYSTEM_PROMPT_PARAGRAPH,
  toInteropConfigForPort,
  toMcpServerConfig,
} from './mcp.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

describe('resolveEnvValue', () => {
  it('returns non-strings unchanged', () => {
    assert.equal(resolveEnvValue(42, {}), 42);
  });

  it('substitutes set env values', () => {
    assert.equal(
      resolveEnvValue('${SIS_PORT:-8086}', { SIS_PORT: '9090' }),
      '9090',
    );
  });

  it('uses fallback when env is missing or empty', () => {
    assert.equal(resolveEnvValue('${SIS_PORT:-8086}', {}), '8086');
    assert.equal(resolveEnvValue('${SIS_PORT:-8086}', { SIS_PORT: '' }), '8086');
  });

  it('uses empty string when there is no fallback and env is unset', () => {
    assert.equal(resolveEnvValue('${MISSING}', {}), '');
  });

  it('resolves multiple placeholders in one string', () => {
    assert.equal(
      resolveEnvValue('port=${A:-1};host=${B:-localhost}', { A: '7' }),
      'port=7;host=localhost',
    );
  });
});

describe('resolveEnv', () => {
  it('resolves every entry', () => {
    assert.deepEqual(
      resolveEnv(
        { SIS_PORT: '${SIS_PORT:-8086}', FLAG: 'x' },
        { SIS_PORT: '1' },
      ),
      { SIS_PORT: '1', FLAG: 'x' },
    );
  });
});

describe('loadMcpServers', () => {
  it('reads mcpServers from a JSON file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'st-mcp-'));
    const path = join(dir, '.mcp.json');
    writeFileSync(
      path,
      JSON.stringify({
        mcpServers: {
          'smalltalk-interop': {
            command: 'uvx',
            args: ['smalltalk-interop-mcp-server'],
            env: { SIS_PORT: '${SIS_PORT:-8086}' },
          },
        },
      }),
    );
    const servers = loadMcpServers(path);
    assert.deepEqual(Object.keys(servers), ['smalltalk-interop']);
    assert.equal(servers['smalltalk-interop']?.command, 'uvx');
  });
});

describe('toMcpServerConfig', () => {
  it('resolves env for registration', () => {
    const config = toMcpServerConfig(
      {
        command: 'uvx',
        args: ['a'],
        env: { SIS_PORT: '${SIS_PORT:-8086}' },
      },
      {},
    );
    assert.deepEqual(config, {
      command: 'uvx',
      args: ['a'],
      env: { SIS_PORT: '8086' },
    });
  });

  it('omits env when the entry has none', () => {
    assert.deepEqual(
      toMcpServerConfig({ command: 'uvx', args: ['a'] }, {}),
      { command: 'uvx', args: ['a'] },
    );
  });
});

describe('ST_SYSTEM_PROMPT_PARAGRAPH', () => {
  it('identifies st and routes to st-buddy', () => {
    assert.match(ST_SYSTEM_PROMPT_PARAGRAPH, /You are st/);
    assert.match(ST_SYSTEM_PROMPT_PARAGRAPH, /st-buddy/);
  });
});

describe('appendStSystemPrompt', () => {
  it('appends the st paragraph after the base prompt', () => {
    const result = appendStSystemPrompt('base');
    assert.equal(result, `base\n\n${ST_SYSTEM_PROMPT_PARAGRAPH}`);
  });
});

describe('shipped mcp/.mcp.json', () => {
  it('declares interop and validator servers', () => {
    const servers = loadMcpServers(join(packageRoot, 'mcp/.mcp.json'));
    assert.deepEqual(Object.keys(servers).sort(), [
      'smalltalk-interop',
      'smalltalk-validator',
    ]);
  });
});

describe('toInteropConfigForPort', () => {
  it('overrides SIS_PORT and keeps the rest of the entry', () => {
    const config = toInteropConfigForPort(
      { command: 'uvx', args: ['a'], env: { SIS_PORT: '${SIS_PORT:-8086}', X: '${X:-1}' } },
      { SIS_PORT: '9000' },
      '8087',
    );
    assert.deepEqual(config, { command: 'uvx', args: ['a'], env: { SIS_PORT: '8087', X: '1' } });
  });

  it('adds env when the entry had none', () => {
    assert.deepEqual(toInteropConfigForPort({ command: 'uvx' }, {}, '8090'), {
      command: 'uvx',
      env: { SIS_PORT: '8090' },
    });
  });
});
