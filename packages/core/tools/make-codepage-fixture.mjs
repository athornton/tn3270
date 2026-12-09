/**
 * Generates the synthetic code-page-bytes fixture. Run once, from packages/core, after `npm run build`:
 *   node tools/make-codepage-fixture.mjs > ../fixtures/traces/synthetic-code-page-bytes.trace
 *
 * Exists for the same reason as make-synthetic-fixture.mjs and make-apl-fixture.mjs: a protected
 * screen of every byte 0x41-0xFE, for Task 8's GUI replay to screenshot in every code page and
 * every font (`TN3270_GUI_REPLAY=<this trace> -codepage X -efont Y`). Unlike those fixtures, the
 * DATA bytes here are never passed through a code page's encoder: they ARE the thing under test,
 * written as the literal EBCDIC code point 0x41..0xFE, and each run's `-codepage` decides what
 * each one draws as.
 *
 * ## THE LABELS: WHY cp037-ENCODED TEXT, AND WHICH CHARACTERS
 *
 * The title and the per-row high-nibble labels ARE passed through `cp037.encode`, because they
 * need to be the same bytes regardless of which code page a given screenshot run selects, and
 * `cp037.encode` only ever produces bytes in a range every page agrees on.
 *
 * The plan for this task assumed "digits and A-Z are not invariant in all 32 pages" and asked for
 * either an explicit cp037-only caveat or invariant characters if that was simple. MEASURED
 * against the registered tables (`packages/core/src/codepages/*.ts`, all 32 pages, read through
 * the built `PAGES` list): EBCDIC 0xC1-0xC9, 0xD1-0xD9, 0xE2-0xE9 (upper-case A-Z), 0xF0-0xF9
 * (digits 0-9), 0x40 (space) and 0x60 (hyphen) decode to the same Unicode code point in every one
 * of the 32 registered pages, including the Hebrew pages (424, 803) and the Thai page (1160) --
 * those replace only their LOWER-case Latin ranges (0x81-0x89, 0x91-0x99, 0xA2-0xA9) and leave the
 * upper-case block alone. The plan's premise does not hold for this repo's tables; it may be true
 * of lower case, which is why the row labels below use upper case rather than lower.
 *
 * So both the title ("CODE PAGE BYTES 41-FE": letters, digits, space, hyphen) and the row labels
 * are built entirely from that invariant set, and will render identically under every `-codepage`
 * this trace is ever replayed with -- not merely under the Latin ones. The row label is the hex
 * digit followed by upper-case `X` (`4X`, `5X`, ... `FX`), not lower-case `x` as an at-a-glance
 * reading of the task might suggest: lower-case `x` is EBCDIC 0xA7, which cp803 (Hebrew, old)
 * remaps, so a lower-case label would have been the one piece of text on this fixture that was
 * NOT invariant.
 *
 * ## THE GRID
 *
 * Row 0 (buffer row 0, address 0): the title, in an intensified protected field.
 * Row 1 (address 80): the start of a second protected field covering the rest of the screen; nothing
 * is written into the row itself, so it stays blank -- a one-row gap between the title and the grid.
 * Rows 2-13 (addresses 160-1119): one row per EBCDIC high nibble 0x4_ through 0xF_. Each row's
 * label occupies columns 0-1 (column 2 is left blank, i.e. the attribute-default space, which is
 * the simplest way to leave a one-column gap without writing one). The row's data starts at column
 * 4 and runs for 16 columns (4-19), one per low nibble -- except the 0x4_ row, which starts the
 * range at 0x41 and so leaves column 4 (0x40) unwritten, and the 0xF_ row, which stops at 0xFE and
 * leaves column 19 (0xFF) unwritten. Every other byte 0x41-0xFE lands at column 4 + (byte & 0x0f).
 */
import { ADDRESS_CODE_TABLE, Order, FA, SnaCmd } from '../dist/index.js';
import { cp037 } from '../dist/codepage.js';

const sba = (a) => [Order.SBA, ADDRESS_CODE_TABLE[(a >> 6) & 0x3f], ADDRESS_CODE_TABLE[a & 0x3f]];
const eb = (s) => Array.from(cp037.encode(s));

const TITLE = 'CODE PAGE BYTES 41-FE';

const record = [
  SnaCmd.EW, 0xc3,                                            // Erase/Write, reset + kbd restore + reset MDT
  ...sba(0), Order.SF, FA.PROTECT | FA.INT_HIGH_SEL, ...eb(TITLE),
  ...sba(80), Order.SF, FA.PROTECT,                           // the rest of the screen: protected, normal
];

for (let i = 0; i < 12; i++) {
  const hi = 0x40 + i * 0x10;                                 // 0x40, 0x50, ..., 0xf0
  const rowAddr = (2 + i) * 80;
  const hexDigit = hi.toString(16).toUpperCase()[0];
  record.push(...sba(rowAddr), ...eb(`${hexDigit}X`));

  const loStart = i === 0 ? 1 : 0;                            // row 0x4_ skips 0x40
  const loEnd = i === 11 ? 14 : 15;                            // row 0xf_ skips 0xff
  const bytes = [];
  for (let lo = loStart; lo <= loEnd; lo++) bytes.push(hi + lo);
  record.push(...sba(rowAddr + 4 + loStart), ...bytes);
}

if (record.includes(0xff)) throw new Error('an 0xff in the record would need IAC doubling');

const out = [
  '# Synthetic panel: a protected screen painting every EBCDIC byte 0x41-0xFE, 16 to a row by high',
  '# nibble, for Task 8\'s GUI replay to screenshot under every -codepage and every -efont. The data',
  '# bytes are the literal byte values under test -- NOT passed through any code page\'s encoder --',
  '# so what each one draws as is exactly what the replay\'s -codepage says it decodes to.',
  '#',
  '# The title and row labels ARE cp037-encoded, but built only from EBCDIC 0xC1-0xC9/0xD1-0xD9/',
  '# 0xE2-0xE9 (upper-case A-Z), 0xF0-0xF9 (digits), 0x40 (space) and 0x60 (hyphen): MEASURED against',
  '# every registered code page (packages/core/src/codepages/*.ts), those decode identically in all',
  '# 32 pages, so the labels read correctly under every -codepage this trace is replayed with, not',
  '# only the Latin ones. Row labels use upper-case X rather than lower-case x because lower-case x',
  '# (EBCDIC 0xA7) is NOT invariant -- cp803 (old Hebrew) remaps it. See the header of',
  '# tools/make-codepage-fixture.mjs for the full measurement.',
  '#',
  '# Not a real host capture: hand-built, no credentials, nothing typed by anyone. EBCDIC cp037 for',
  '# the title and labels, 12-bit addresses. GENERATED by tools/make-codepage-fixture.mjs.',
  '#',
  '# The negotiation lines are NOT decoration: without BINARY and EOR agreed both ways TelnetLayer',
  '# discards the record and the screen replays blank.',
  '0.000 < ff fd 19 ff fb 19',                                  // IAC DO EOR / IAC WILL EOR
  '0.000 < ff fd 00 ff fb 00',                                  // IAC DO BINARY / IAC WILL BINARY
];
const bytes = [...record, 0xff, 0xef];                         // IAC EOR
for (let i = 0; i < bytes.length; i += 16) {
  out.push('0.000 < ' + bytes.slice(i, i + 16).map((b) => b.toString(16).padStart(2, '0')).join(' '));
}
process.stdout.write(out.join('\n') + '\n');
