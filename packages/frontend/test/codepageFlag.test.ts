import { describe, it, expect } from 'vitest';
import { cp037, bracket } from '@tn3270/core';
import { codePageLabel, codePageFlag, codePageListing, sbcsCgcsgidFlag, withSbcsCgcsgid } from '../src/codepageFlag.js';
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

  it('"help" alongside other arguments is a usage error, not an unknown page name', () => {
    expect(() => codePageFlag('-codepage', 'help', err))
      .toThrow('usage: -codepage help lists the code pages when given alone: run it with no other arguments');
    expect(() => codePageFlag('-codepage', 'HELP', err))
      .toThrow('usage: -codepage help lists the code pages when given alone: run it with no other arguments');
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
    expect(lines).toContain('cp1140  With Euro Sign (€) > U.S. English (CP 1140)');
    expect(lines.join('\n')).not.toContain('Euro>');
    expect(lines).toContain('cp803  (no menu entry)');
  });
});

describe('-sbcscgcsgid', () => {
  it('parses as x3270\'s set_cgcsgid does', () => {
    expect(sbcsCgcsgidFlag('-sbcscgcsgid', '1140', err)).toBe(0x02b90474);
    expect(sbcsCgcsgidFlag('-sbcscgcsgid', '0x02b70474', err)).toBe(0x02b70474);
  });

  it('refuses a missing or bad value, remedy first', () => {
    expect(() => sbcsCgcsgidFlag('-sbcscgcsgid', undefined, err))
      .toThrow('usage: -sbcscgcsgid needs a number, e.g. -sbcscgcsgid 1140 or 0x02b70474');
    expect(() => sbcsCgcsgidFlag('-sbcscgcsgid', '0', err))
      .toThrow("usage: -sbcscgcsgid takes a nonzero number up to 0xffffffff, e.g. 1140 or 0x02b70474 (got '0')");
  });

  it('withSbcsCgcsgid: the override applies to the chosen page, or to the default', () => {
    expect(withSbcsCgcsgid(undefined, undefined)).toBeUndefined();
    expect(withSbcsCgcsgid(cp037, undefined)).toBe(cp037);
    const v = withSbcsCgcsgid(cp037, 0x02b70474)!;
    expect([v.name, v.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    const d = withSbcsCgcsgid(undefined, 0x02b70474)!;
    expect([d.name, d.cgcsgid]).toEqual(['bracket', 0x02b70474]);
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

describe('codePageLabel (15c, user 2026-12-16)', () => {
  it("names x3270's Euro> group by what it means, the euro sign, not Europe", () => {
    expect(codePageLabel('Euro')).toBe('With Euro Sign (€)');
  });
  it('passes any other group name through unchanged', () => {
    expect(codePageLabel('Other')).toBe('Other');
  });
});
