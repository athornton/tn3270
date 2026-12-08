import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnicodeC, parseCharsetList } from '../tools/x3270-tables.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'x3270');
const unicodeC = readFileSync(join(dir, 'unicode.c'), 'utf8');
const fbX3270 = readFileSync(join(dir, 'fb-x3270'), 'utf8');

describe('parseUnicodeC (the vendored unicode.c)', () => {
  const { pages, aliases } = parseUnicodeC(unicodeC);

  it('finds all 41 uni[] entries, 32 of them single-byte', () => {
    expect(pages).toHaveLength(41);
    expect(pages.filter((p) => !p.dbcs).map((p) => p.name)).toEqual([
      'cp037', 'cp273', 'cp275', 'cp277', 'cp278', 'cp280', 'cp284', 'cp285', 'cp297', 'cp424',
      'cp500', 'cp803', 'cp870', 'cp871', 'cp875', 'cp880', 'cp1026', 'cp1047', 'cp1123',
      'cp1140', 'cp1141', 'cp1142', 'cp1143', 'cp1144', 'cp1145', 'cp1146', 'cp1147', 'cp1148',
      'cp1149', 'cp1158', 'cp1160', 'bracket',
    ]);
  });

  it('reads each entry\'s metadata, comments inside it ignored', () => {
    const by = (n: string) => pages.find((p) => p.name === n)!;
    expect(by('cp037')).toMatchObject({ hostCodePage: '37', cgcsgid: '37', dbcs: false, kybdtype: 'USB' });
    expect(by('cp1140')).toMatchObject({ hostCodePage: '1140', cgcsgid: '0x02b70474', kybdtype: 'USB' });
    // `"0x04940122" /* 1172, 0290 */` in the source: the comment must not leak into the value.
    expect(by('cp930')).toMatchObject({ cgcsgid: '0x04940122', dbcs: true, kybdtype: 'KAB' });
    expect(by('bracket')).toMatchObject({ hostCodePage: '37', cgcsgid: '37', kybdtype: 'USB' });
  });

  it('reads 190 codes per entry, 0x41 first (unicode.c:103 cp037 starts 0x00a0, 0x00e2)', () => {
    for (const p of pages) expect(p.codes).toHaveLength(190);
    const cp037 = pages.find((p) => p.name === 'cp037')!;
    expect(cp037.codes.slice(0, 2)).toEqual([0x00a0, 0x00e2]);
    expect(cp037.codes[0xc1 - 0x41]).toBe(0x41); // 'A'
  });

  it('keeps undefined entries as 0 (cp275 has 95)', () => {
    expect(pages.find((p) => p.name === 'cp275')!.codes.filter((c) => c === 0)).toHaveLength(95);
  });

  it('reads all 46 aliases', () => {
    expect(aliases).toHaveLength(46);
    expect(aliases[0]).toEqual({ alias: 'belgian', canon: 'cp500' });
    expect(aliases).toContainEqual({ alias: 'oldibm', canon: 'bracket' });
    expect(aliases.at(-1)).toEqual({ alias: 'us-intl', canon: 'cp037' });
  });

  it('rejects an entry it cannot read, rather than skipping it', () => {
    const broken = unicodeC.replace('"cp273", {', '"cp273", { 0xzz,');
    expect(() => parseUnicodeC(broken)).toThrow(/cp273/);
  });

  // Found 2026-12-08: groups() only looks for matching braces, so an entry's `{ "name", {...} }`
  // inside a disabled `#if 0` ... `#endif` span would still parse as a live page. Neither block
  // has one today, so these inject a directive to prove the guard, rather than wait for one.
  it('rejects a preprocessor line inside uni[]', () => {
    const broken = unicodeC.replace('static uni_t uni[] = {\n', 'static uni_t uni[] = {\n#if 0\n');
    expect(() => parseUnicodeC(broken)).toThrow(/uni\[\].*#if 0|#if 0.*uni\[\]/);
  });

  it('rejects a preprocessor line inside cpaliases[]', () => {
    const broken = unicodeC.replace('cpalias_t cpaliases[] = {\n', 'cpalias_t cpaliases[] = {\n#if 0\n');
    expect(() => parseUnicodeC(broken)).toThrow(/cpaliases\[\].*#if 0|#if 0.*cpaliases\[\]/);
  });
});

describe('parseCharsetList (the vendored fb-x3270)', () => {
  const list = parseCharsetList(fbX3270);

  it('reads the 32 single-byte menu lines in order, the #ifdef X3270_DBCS ones dropped', () => {
    expect(list).toHaveLength(32);
    expect(list[0]).toEqual({ label: 'U.S. English (CP 037)', name: 'us-intl' });
    expect(list[1]).toEqual({ label: 'Bracket (CP 037, modified)', name: 'bracket' });
    expect(list[2]).toEqual({ label: 'Euro>U.S. English (CP 1140)', name: 'us-euro' });
    expect(list.at(-1)).toEqual({ label: 'United Kingdom (CP 285)', name: 'uk' });
    expect(list.map((l) => l.name)).not.toContain('japanese-kana');
  });

  it('rejects a malformed line', () => {
    expect(() => parseCharsetList(fbX3270.replace('German (CP 273): german', 'German (CP 273) german')))
      .toThrow(/German/);
  });

  // Only `#ifdef X3270_DBCS` and `#endif` are understood; today's file has no others inside the
  // list, so these inject one each to prove a future `#else` (etc.) is refused, not silently
  // mishandled (an `#else` while `dbcs` is already true would otherwise just vanish unparsed).
  it('rejects a bare #else inside the list', () => {
    const broken = fbX3270.replace('#ifdef X3270_DBCS\n', '#ifdef X3270_DBCS\n#else\n');
    expect(() => parseCharsetList(broken)).toThrow(/#else/);
  });

  it('rejects a bare #elif inside the list', () => {
    const broken = fbX3270.replace('#ifdef X3270_DBCS\n', '#ifdef X3270_DBCS\n#elif FOO\n');
    expect(() => parseCharsetList(broken)).toThrow(/#elif/);
  });

  it('rejects an #ifdef other than X3270_DBCS inside the list', () => {
    const broken = fbX3270.replace('#ifdef X3270_DBCS', '#ifdef OTHER_FLAG');
    expect(() => parseCharsetList(broken)).toThrow(/OTHER_FLAG/);
  });

  it('rejects a bare #if inside the list', () => {
    const broken = fbX3270.replace('#ifdef X3270_DBCS\n', '#if 1\n');
    expect(() => parseCharsetList(broken)).toThrow(/#if 1/);
  });
});
