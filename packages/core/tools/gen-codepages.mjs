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

/**
 * Known slips in x3270's uni[] table, corrected here after x3270's rows are in the table (not
 * before: `applyCorrections` needs to see x3270's own value first, to check it is still there).
 *
 * cp1158 byte 0xE1: x3270's unicode.c has U+0088 (a C1 control, the euro sign's byte in
 * Windows-1251) -- evidently a slip. IBM's real CCSID 1158 has the euro there:
 *   $ printf '\xe1' | iconv -f IBM1158 -t UTF-8 | od -An -tx1
 *   e2 82 ac                                        (U+20AC)
 * cp1123 is CCSID 1123, cp1158 without the euro and otherwise identical; the same byte there is
 * the section sign, the one byte where the two pages differ:
 *   $ printf '\xe1' | iconv -f IBM1123 -t UTF-8 | od -An -tx1
 *   c2 a7                                            (U+00A7)
 */
export const CORRECTIONS = [
  {
    page: 'cp1158', byte: 0xe1, x3270: 0x0088, ours: 0x20ac,
    reason: "unicode.c has U+0088 (a control) at cp1158's euro byte; IBM CCSID 1158 has U+20AC "
      + "there (iconv -f IBM1158 gives e2 82 ac; -f IBM1123, the non-euro twin, gives c2 a7 at "
      + 'the same byte, the only byte where the two pages differ).',
  },
];

/** `table`, with every `CORRECTIONS` entry for `name` applied. Throws if x3270 no longer agrees. */
function applyCorrections(name, table) {
  const t = table.slice();
  for (const c of CORRECTIONS) {
    if (c.page !== name) continue;
    if (t[c.byte] !== c.x3270) {
      throw new Error(
        `CORRECTIONS: ${name} byte ${hex(c.byte)} is ${hex(t[c.byte])} in unicode.c now, not the `
        + `${hex(c.x3270)} this correction was written against -- check whether x3270 fixed it `
        + `(recorded reason: ${c.reason}), and drop the correction here if so.`,
      );
    }
    t[c.byte] = c.ours;
  }
  return t;
}

function renderTable(page, table, corrections) {
  const rows = [];
  for (let r = 0; r < 256; r += 8) rows.push(`  ${table.slice(r, r + 8).map(hex).join(', ')},`);
  const correctionLines = corrections.length === 0 ? [] : [
    ' *',
    ' * CORRECTED (see CORRECTIONS in tools/gen-codepages.mjs):',
    ...corrections.map((c) => ` * - byte 0x${c.byte.toString(16)}: x3270 has ${hex(c.x3270)}, here it is ${hex(c.ours)}.`),
  ];
  return [
    '/**',
    ` * x3270's '${page.name}' to Unicode: host code page ${page.hostCodePage}, CGCSGID ${page.cgcsgid}.`,
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs',
    ' * Bytes 0x41-0xFE are x3270\'s (tools/x3270/unicode.c), an undefined entry as a space; the',
    ' * controls and 0x40 are cp037.ts\'s.',
    ...correctionLines,
    ' */',
    '',
    '/** EBCDIC byte -> Unicode code point. */',
    `export const ${constName(page.name)}: readonly number[] = [`,
    ...rows,
    '];',
    '',
  ].join('\n');
}

/**
 * Thrown by `generate` when a page the rest of it assumes exists (`cp037`, `bracket`) is not in
 * x3270's parsed tables. Without this, a missing page would surface several lines further down
 * as a TypeError from reading a property of `undefined` -- true, but useless as a diagnosis.
 */
export class MissingPageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MissingPageError';
  }
}

/** Returns file name -> text, for every file under src/codepages/ except cp037.ts. */
export function generate(unicodeC, fbX3270, cp037) {
  const { pages, aliases } = parseUnicodeC(unicodeC);
  const sbcs = pages.filter((p) => !p.dbcs);
  const x037 = sbcs.find((p) => p.name === 'cp037');
  if (x037 === undefined) throw new MissingPageError("unicode.c: no single-byte 'cp037' entry in uni[]");
  const bad = x037.codes.findIndex((c, i) => (c === 0 ? 0x20 : c) !== cp037[0x41 + i]);
  if (bad >= 0) {
    throw new Error(`cp037.ts disagrees with x3270's cp037 at byte 0x${(0x41 + bad).toString(16)}`);
  }
  const names = new Set(sbcs.map((p) => p.name));
  const bracket = sbcs.find((p) => p.name === 'bracket');
  if (bracket === undefined) throw new MissingPageError("unicode.c: no single-byte 'bracket' entry in uni[]");
  const ordered = [bracket, ...sbcs.filter((p) => p.name !== 'bracket')];
  const kept = aliases.filter((a) => names.has(a.canon));
  const canon = (n) => (names.has(n) ? n : kept.find((a) => a.alias === n)?.canon);
  const menu = parseCharsetList(fbX3270).map((m) => {
    const c = canon(m.name);
    if (c === undefined) throw new Error(`fb-x3270: charsetList names unknown page ${m.name}`);
    return { label: m.label, name: c };
  });
  const files = new Map();
  for (const p of ordered) {
    if (p.name === 'cp037') continue;
    const corrections = CORRECTIONS.filter((c) => c.page === p.name);
    const table = applyCorrections(p.name, fullTable(p.codes, cp037));
    files.set(`${p.name}.ts`, renderTable(p, table, corrections));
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
