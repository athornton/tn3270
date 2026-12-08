/**
 * Regenerates src/codepages/ from the vendored x3270 sources (tools/x3270/).
 * Run from the repo root: node packages/core/tools/gen-codepages.mjs
 *
 * cp037.ts is NOT written: it stays Python-generated (tools/gen-cp037.mjs) and is the source of
 * every table's control bytes, 0x00-0x40 and 0xFF, as bracket.ts's always were. x3270 maps those
 * programmatically (unicode.c:525-560) rather than from its tables. x3270's 0x41-0xFE rows for
 * cp037 must equal cp037.ts's, or this refuses to write anything.
 *
 * An x3270 entry of 0 (undefined) becomes U+0020: x3270 displays it as a blank
 * (EUO_BLANK_UNDEF, x3270/screen.c:2497), and fromUnicode(' ') still gives 0x40, the lowest byte.
 *
 * `generate` is pure so the freshness test (test/codepagesGenerated.test.ts) can run it in memory.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnicodeC, parseCharsetList } from './x3270-tables.mjs';

const hex = (n) => `0x${n.toString(16).padStart(4, '0')}`;

/** `cp273` -> `CP273_TO_UNICODE`. */
export const constName = (name) => `${name.toUpperCase().replace(/-/g, '_')}_TO_UNICODE`;

/** The 256 code points in cp037.ts's exported array. */
export function readCp037(text) {
  const at = text.indexOf('= [');
  if (at < 0) throw new Error('cp037.ts: no table');
  const t = [...text.slice(at).matchAll(/0x([0-9a-fA-F]+)/g)].map((m) => parseInt(m[1], 16));
  if (t.length !== 256) throw new Error(`cp037.ts: ${t.length} entries, expected 256`);
  return t;
}

function fullTable(codes, cp037) {
  const t = cp037.slice();
  for (let i = 0; i < 190; i++) t[0x41 + i] = codes[i] === 0 ? 0x0020 : codes[i];
  return t;
}

function renderTable(page, table) {
  const rows = [];
  for (let r = 0; r < 256; r += 8) rows.push(`  ${table.slice(r, r + 8).map(hex).join(', ')},`);
  return [
    '/**',
    ` * x3270's '${page.name}' to Unicode: host code page ${page.hostCodePage}, CGCSGID ${page.cgcsgid}.`,
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs',
    ' * Bytes 0x41-0xFE are x3270\'s (tools/x3270/unicode.c), an undefined entry as a space; the',
    ' * controls and 0x40 are cp037.ts\'s.',
    ' */',
    '',
    '/** EBCDIC byte -> Unicode code point. */',
    `export const ${constName(page.name)}: readonly number[] = [`,
    ...rows,
    '];',
    '',
  ].join('\n');
}

/** Returns file name -> text, for every file under src/codepages/ except cp037.ts. */
export function generate(unicodeC, fbX3270, cp037) {
  const { pages, aliases } = parseUnicodeC(unicodeC);
  const sbcs = pages.filter((p) => !p.dbcs);
  const x037 = sbcs.find((p) => p.name === 'cp037');
  const bad = x037.codes.findIndex((c, i) => (c === 0 ? 0x20 : c) !== cp037[0x41 + i]);
  if (bad >= 0) {
    throw new Error(`cp037.ts disagrees with x3270's cp037 at byte 0x${(0x41 + bad).toString(16)}`);
  }
  const names = new Set(sbcs.map((p) => p.name));
  const ordered = [sbcs.find((p) => p.name === 'bracket'), ...sbcs.filter((p) => p.name !== 'bracket')];
  const kept = aliases.filter((a) => names.has(a.canon));
  const canon = (n) => (names.has(n) ? n : kept.find((a) => a.alias === n)?.canon);
  const menu = parseCharsetList(fbX3270).map((m) => {
    const c = canon(m.name);
    if (c === undefined) throw new Error(`fb-x3270: charsetList names unknown page ${m.name}`);
    return { label: m.label, name: c };
  });
  const files = new Map();
  for (const p of ordered) {
    if (p.name !== 'cp037') files.set(`${p.name}.ts`, renderTable(p, fullTable(p.codes, cp037)));
  }
  files.set('index.ts', [
    '/**',
    ' * Every single-byte x3270 code page, with x3270\'s metadata, its aliases and its Options ->',
    ' * Code Page menu.',
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs',
    ' * Sources: tools/x3270/unicode.c (uni[], cpaliases[]) and tools/x3270/fb-x3270 (charsetList).',
    ' */',
    ...ordered.map((p) => `import { ${constName(p.name)} } from './${p.name}.js';`),
    '',
    'export interface PageData {',
    '  readonly name: string;',
    '  readonly table: readonly number[];',
    '  /** x3270\'s host code page number (uni_t.host_codepage): About shows it. */',
    '  readonly hostCodePage: string;',
    '  /** x3270\'s CGCSGID, unparsed: `37` or `0x02b70474` (`parseCgcsgid` in codepage.ts). */',
    '  readonly cgcsgid: string;',
    '  /** NEW-ENVIRON KBDTYPE (uni_t.kybdtype). */',
    '  readonly kybdtype: string;',
    '}',
    '',
    '/** bracket (the default) first, then x3270\'s table order. */',
    'export const PAGES: readonly PageData[] = [',
    ...ordered.map((p) => `  { name: '${p.name}', table: ${constName(p.name)}, hostCodePage: '${p.hostCodePage}', cgcsgid: '${p.cgcsgid}', kybdtype: '${p.kybdtype}' },`),
    '];',
    '',
    '/** x3270\'s aliases for the single-byte pages: alias -> canonical name. */',
    'export const ALIASES: ReadonlyMap<string, string> = new Map([',
    ...kept.map((a) => `  ['${a.alias}', '${a.canon}'],`),
    ']);',
    '',
    '/** x3270\'s charsetList, single-byte lines, in order. `Euro>` in a label is a submenu. */',
    'export const MENU: readonly { readonly label: string; readonly name: string }[] = [',
    ...menu.map((m) => `  { label: ${JSON.stringify(m.label)}, name: '${m.name}' },`),
    '];',
    '',
  ].join('\n'));
  return { files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const core = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p) => readFileSync(join(core, p), 'utf8');
  const { files } = generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'),
    readCp037(read('src/codepages/cp037.ts')));
  for (const [name, text] of files) writeFileSync(join(core, 'src/codepages', name), text);
  console.log(`gen-codepages: wrote ${files.size} files to packages/core/src/codepages/`);
}
