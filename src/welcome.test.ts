import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseBanner, welcomeLines } from './welcome.js';

const style = {
  accent: (text: string) => `<a>${text}</a>`,
  muted: (text: string) => `<m>${text}</m>`,
  dim: (text: string) => `<d>${text}</d>`,
};

describe('parseBanner', () => {
  it('drops leading/trailing blank lines and CRs but keeps inner indentation', () => {
    assert.deepEqual(parseBanner('\n\r\n  _\r\n |_|\n\n'), ['  _', ' |_|']);
  });

  it('returns null for an empty banner', () => {
    assert.equal(parseBanner(' \n\n'), null);
  });
});

describe('welcomeLines', () => {
  it('renders the banner in accent, then identity, url, and command hints', () => {
    const lines = welcomeLines({
      banner: ['  _', ' |_|'],
      stVersion: '0.1.0',
      piVersion: '1.7.0',
      url: 'https://example.test/st',
      style,
    });
    assert.deepEqual(lines, [
      '',
      '<a>  _</a>',
      '<a> |_|</a>',
      '',
      '<m> st v0.1.0 · Smalltalk coding agent</m><d> · Pi v1.7.0</d>',
      '<d> https://example.test/st</d>',
      '<d> /pds · /smalltalkci · /install-pds · /install-smalltalkci · / for all commands</d>',
      '',
    ]);
  });
});
