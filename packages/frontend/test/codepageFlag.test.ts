import { describe, it, expect } from 'vitest';
import { cp037, bracket } from '@tn3270/core';
import { codePageFlag, codePageListing } from '../src/codepageFlag.js';
import { defaultSession } from '../src/session.js';

const err = (m: string): Error => new Error(`usage: ${m}`);

describe('codePageFlag', () => {
  it('resolves names and aliases', () => {
    expect(codePageFlag('-codepage', 'cp037', err)).toBe(cp037);
    expect(codePageFlag('-charset', 'oldibm', err)).toBe(bracket);
  });

  it('a missing value puts the remedy first', () => {
    expect(() => codePageFlag('-codepage', undefined, err))
      .toThrow('usage: -codepage needs a value; -codepage help lists them');
  });

  it('an unknown name puts the remedy first, through the caller\'s error type', () => {
    expect(() => codePageFlag('-charset', 'cp9999', err))
      .toThrow("usage: -charset: use -codepage help to list code pages (got 'cp9999')");
  });

  it('resolves the new pages and their aliases', () => {
    expect(codePageFlag('-codepage', 'german', err).name).toBe('cp273');
    expect(codePageFlag('-codepage', '1047', err).name).toBe('cp1047');
  });
});

describe('codePageListing', () => {
  const lines = codePageListing().split('\n');
  it('is one line per page, default first, with x3270\'s menu labels', () => {
    expect(lines).toHaveLength(32);
    expect(lines[0]).toBe('bracket  Bracket (CP 037, modified) (default)');
    expect(lines).toContain('cp037  U.S. English (CP 037)');
    expect(lines).toContain('cp870  Polish (CP 870); Slovenian (CP 870)');
    expect(lines).toContain('cp1140  Euro>U.S. English (CP 1140)');
    expect(lines).toContain('cp803  (no menu entry)');
  });
});

describe('defaultSession code page', () => {
  const u = undefined;
  it('passes a chosen page to the session', () => {
    const s = defaultSession(u, u, u, u, u, u, u, u, u, cp037);
    expect(s.screen.snapshot().codePage).toBe('cp037');
  });

  it('absent means the default, bracket', () => {
    expect(defaultSession().screen.snapshot().codePage).toBe('bracket');
  });
});
