import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_SMALLTALK_CI_IMAGE,
  loadStSettings,
  resolveSmalltalkCiImage,
  stDir,
  stSettingsPath,
} from './settings.js';

describe('st paths', () => {
  it('lives under ~/.st', () => {
    assert.equal(stDir('/home/u'), '/home/u/.st');
    assert.equal(stSettingsPath('/home/u'), '/home/u/.st/settings.json');
  });
});

describe('loadStSettings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'st-settings-'));

  it('returns {} for a missing file', () => {
    assert.deepEqual(loadStSettings(join(dir, 'missing.json')), {});
  });

  it('returns {} for invalid JSON or a non-object', () => {
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{nope');
    assert.deepEqual(loadStSettings(bad), {});
    const arr = join(dir, 'arr.json');
    writeFileSync(arr, '[1]');
    assert.deepEqual(loadStSettings(arr), {});
  });

  it('keeps smalltalkCiImage only when it is a string', () => {
    const ok = join(dir, 'ok.json');
    writeFileSync(ok, JSON.stringify({ smalltalkCiImage: 'Pharo64-13', other: 1 }));
    assert.deepEqual(loadStSettings(ok), { smalltalkCiImage: 'Pharo64-13' });
    const wrong = join(dir, 'wrong.json');
    writeFileSync(wrong, JSON.stringify({ smalltalkCiImage: 13 }));
    assert.deepEqual(loadStSettings(wrong), {});
  });
});

describe('resolveSmalltalkCiImage', () => {
  it('defaults to Pharo64-14', () => {
    assert.equal(DEFAULT_SMALLTALK_CI_IMAGE, 'Pharo64-14');
    assert.equal(resolveSmalltalkCiImage({}, {}), 'Pharo64-14');
  });

  it('prefers settings over the default', () => {
    assert.equal(resolveSmalltalkCiImage({}, { smalltalkCiImage: 'Pharo64-13' }), 'Pharo64-13');
  });

  it('prefers ST_SMALLTALK_CI_IMAGE over settings', () => {
    assert.equal(
      resolveSmalltalkCiImage(
        { ST_SMALLTALK_CI_IMAGE: 'Squeak64-6.0' },
        { smalltalkCiImage: 'Pharo64-13' },
      ),
      'Squeak64-6.0',
    );
  });

  it('ignores blank env and settings values', () => {
    assert.equal(
      resolveSmalltalkCiImage({ ST_SMALLTALK_CI_IMAGE: '  ' }, { smalltalkCiImage: ' ' }),
      'Pharo64-14',
    );
    assert.equal(
      resolveSmalltalkCiImage({ ST_SMALLTALK_CI_IMAGE: ' Pharo64-12 ' }, {}),
      'Pharo64-12',
    );
  });
});
