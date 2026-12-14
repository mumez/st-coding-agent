import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDoctorReport,
  type DoctorInputs,
  packageSkillNames,
  writeDoctorReport,
} from './doctor.js';

const root = '/opt/st';

function inputs(overrides: Partial<DoctorInputs> = {}): DoctorInputs {
  return {
    version: '0.1.0',
    packageRoot: root,
    commands: [
      {
        name: 'skill:st-buddy',
        source: 'skill',
        sourceInfo: { path: `${root}/skills/st-buddy/SKILL.md` },
      },
      {
        name: 'skill:pharo-dev-spaces',
        source: 'skill',
        sourceInfo: { path: `${root}/skills/pharo-dev-spaces/SKILL.md` },
      },
      {
        name: 'skill:other',
        source: 'skill',
        sourceInfo: { path: '/home/u/.pi/agent/skills/other/SKILL.md' },
      },
      {
        name: 'skill:lookalike',
        source: 'skill',
        sourceInfo: { path: `${root}/skills-extra/x/SKILL.md` },
      },
      { name: 'pds', source: 'extension', sourceInfo: { path: `${root}/extensions/smalltalk.ts` } },
    ],
    mcpServerNames: ['smalltalk-validator', 'smalltalk-interop'],
    toolNames: ['read', 'smalltalkci', 'bash', 'pds'],
    pdsHome: { home: '/home/u/.st/pharo-dev-spaces', source: 'default' },
    smalltalkCiHome: { problem: 'smalltalkCI was not found.' },
    markers: {
      searchRoot: '/w',
      stonPaths: ['/w/.smalltalk.ston'],
      pdsJson: null,
      pdsContext: null,
    },
    smalltalkCiImage: 'Pharo64-14',
    ...overrides,
  };
}

describe('packageSkillNames', () => {
  it('keeps only skills under <packageRoot>/skills/, sorted and unprefixed', () => {
    assert.deepEqual(packageSkillNames(inputs().commands, root), ['pharo-dev-spaces', 'st-buddy']);
  });
});

describe('buildDoctorReport', () => {
  it('reports every SPEC field', () => {
    assert.deepEqual(buildDoctorReport(inputs()), {
      version: '0.1.0',
      skills: ['pharo-dev-spaces', 'st-buddy'],
      mcpServers: ['smalltalk-interop', 'smalltalk-validator'],
      tools: ['pds', 'smalltalkci'],
      homes: {
        pds: { home: '/home/u/.st/pharo-dev-spaces', source: 'default' },
        smalltalkCI: { home: null, problem: 'smalltalkCI was not found.' },
      },
      markers: {
        searchRoot: '/w',
        stonPaths: ['/w/.smalltalk.ston'],
        pdsJson: null,
        pdsContext: null,
      },
      smalltalkCiImage: 'Pharo64-14',
    });
  });

  it('dedupes MCP and tool names', () => {
    const report = buildDoctorReport(
      inputs({ mcpServerNames: ['a', 'a'], toolNames: ['pds', 'pds'] }),
    );
    assert.deepEqual(report.mcpServers, ['a']);
    assert.deepEqual(report.tools, ['pds']);
  });
});

describe('writeDoctorReport', () => {
  it('writes one JSON line to fd 1', () => {
    const writes: [number, string][] = [];
    const report = buildDoctorReport(inputs());
    writeDoctorReport(report, (fd, text) => writes.push([fd, text]));
    assert.equal(writes.length, 1);
    assert.equal(writes[0]![0], 1);
    assert.ok(writes[0]![1].endsWith('}\n'));
    assert.deepEqual(JSON.parse(writes[0]![1]), report);
  });
});
