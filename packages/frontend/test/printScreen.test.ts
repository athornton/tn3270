import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Screen, Session, execute, parseRecord, SnaCmd, Order, type ScreenSnapshot } from '@tn3270/core';
import { screenToText, screenToHtml } from '../src/printScreen.js';
import { resolveScheme, schemeRgb } from '../src/palette.js';

function snapOf(...records: number[][]): ScreenSnapshot {
  const screen = new Screen();
  for (const r of records) execute(screen, parseRecord(Uint8Array.from(r)));
  return screen.snapshot();
}
const WCC = 0xc3;
/** cp037: A-F C1-C6, '<' 4C, '&' 50, '>' 6E, space 40. */
const hex = (rgb: readonly number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

describe('screenToText', () => {
  it('one line per row, trailing blanks trimmed, every row kept', () => {
    const t = screenToText(snapOf([SnaCmd.EW, WCC, 0xc1, 0xc2, 0x40, 0x40]));
    const lines = t.split('\n');
    expect(lines.length).toBe(24 + 1); // 24 rows and the final newline
    expect(lines[0]).toBe('AB');
    expect(lines[23]).toBe('');
  });

  it('a hidden field prints as spaces; a field attribute as a space', () => {
    // SF 0x4C: PROTECT off, intensity 0x0C = INT_ZERO_NSEL (non-display), MDT off; then 'AB'.
    // SF 0x40: PROTECT off, intensity 0, MDT off (an ordinary unprotected field); then 'CD'.
    // Row 0, by address: 0=FA(field 1, blank), 1='A' (hidden->blank), 2='B' (hidden->blank),
    // 3=FA(field 2, blank), 4='C', 5='D' -- four leading blanks, not five.
    const t = screenToText(snapOf([SnaCmd.EW, WCC, Order.SF, 0x4c, 0xc1, 0xc2, Order.SF, 0x40, 0xc3, 0xc4]));
    expect(t.split('\n')[0]).toBe('    CD');
    expect(t).not.toContain('AB');
  });

  it('caption, then a blank line, then the screen; oia as the last line', () => {
    const t = screenToText(snapOf([SnaCmd.EW, WCC, 0xc1]), { caption: 'CAP', oia: '4A  OIA' });
    const lines = t.split('\n');
    expect(lines.slice(0, 3)).toEqual(['CAP', '', 'A']);
    expect(lines[lines.length - 2]).toBe('4A  OIA');
  });
});

describe('screenToHtml', () => {
  it('is a complete document with the text escaped', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0x4c, 0x50, 0x6e]));
    expect(h.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(h).toContain('&lt;&amp;&gt;');
    expect(h.trimEnd().endsWith('</html>')).toBe(true);
  });

  it('never contains a hidden field\u2019s characters', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SF, 0x4c, 0xc1, 0xc2]));
    expect(h).not.toMatch(/AB/);
  });

  it('colors a run with the scheme\u2019s RGB for its foreground', () => {
    // SFE (0x29), 1 pair: type 0x42 (FOREGROUND, constants.ts) = value 0xF2 red; then 'AB'.
    // SFE defines a field exactly as SF does, so address 0 becomes the field's own attribute
    // cell (rendered as a blank) and 'A','B' land at 1 and 2. That attribute cell shares its
    // field's foreground (execute.ts stores an SFE's pairs on the attribute cell itself, which
    // is also where `resolve`'s level-1 "cell's own color" reads from), so it merges into the
    // SAME colored run as a leading blank -- the span's content is " AB", not "AB".
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SFE, 0x01, 0x42, 0xf2, 0xc1, 0xc2]));
    const red = hex(schemeRgb(resolveScheme(), 0xf2));
    expect(h).toMatch(new RegExp(`<span style="[^"]*color:${red}[^"]*">\\s*AB`));
  });

  it('modi puts a modified field in italics, and only its own cells', () => {
    // Field 1 (modified): SF 0xc1 -- PROTECT off (0x20 clear), intensity 0 (normal), MODIFY on
    // (0x01) -- unprotected, MDT already set; then 'AB'. (0xc1 rather than 0x41: Field.attr's own
    // doc, screen.ts, notes the base architecture requires the top two bits on, so a real host's
    // plain "unprotected" byte arrives as 0xC0, not 0x00 -- 0xc1 is that byte with MDT added.)
    // Field 2 (not modified): SF 0x40 -- PROTECT off, intensity 0, MODIFY off; then 'CD'.
    // WCC 0xc2 has WCC.RESET_MDT (0x01) clear, so field 1's own MDT bit stands rather than being
    // cleared by the write.
    const snap = snapOf([
      SnaCmd.EW, 0xc2 /* WCC without reset-MDT */,
      Order.SF, 0xc1, 0xc1, 0xc2, // field 1, modified: 'AB'
      Order.SF, 0x40, 0xc3, 0xc4, // field 2, not modified: 'CD'
    ]);
    const h = screenToHtml(snap, { modifiedItalic: true });
    // The italic span's content is exactly "AB": field 1's own attribute cell (a blank) and
    // field 2's cells are not swept into it.
    expect(h).toMatch(/<span style="[^"]*font-style:italic[^"]*">AB<\/span>/);
    expect((h.match(/font-style:italic/g) ?? []).length).toBe(1);
    expect(screenToHtml(snap)).not.toContain('font-style:italic');
  });

  it('a caption is the title and a heading', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0xc1]), { caption: 'A<B' });
    expect(h).toContain('<title>A&lt;B</title>');
    expect(h).toContain('<p>A&lt;B</p>');
  });

  it('the oia line, not inside any span, is still visible: pre has a default color', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0xc1]), { oia: '4A  OIA' });
    const white = hex(schemeRgb(resolveScheme(), 0xf7));
    expect(h).toMatch(new RegExp(`pre\\{[^}]*color:${white}`));
    expect(h).toContain('4A  OIA\n</pre>');
  });

  // SFE's three remaining highlighting values (constants.ts XAH), each via `XA.HIGHLIGHTING`
  // (0x41): no color pair is sent, so fg/bg are the default map's green-on-black for an
  // unprotected normal field (core/render.ts DEFAULT_COLORS, Color.GREEN/NEUTRAL_BLACK) and each
  // test below pins the ONE styleOf clause it exercises -- deleting that clause drops the
  // asserted style text and fails the test.
  it('SFE reverse (XAH.REVERSE, 0xF2) swaps foreground and background', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SFE, 0x01, 0x41, 0xf2, 0xc1, 0xc2]));
    const black = hex(schemeRgb(resolveScheme(), 0xf0));
    const green = hex(schemeRgb(resolveScheme(), 0xf4));
    expect(h).toMatch(new RegExp(`<span style="color:${black};background:${green}[^"]*">\\s*AB`));
  });

  it('SFE underscore (XAH.UNDERSCORE, 0xF4) underlines', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SFE, 0x01, 0x41, 0xf4, 0xc1, 0xc2]));
    expect(h).toMatch(/<span style="[^"]*text-decoration:underline[^"]*">\s*AB/);
  });

  it('SFE intensify (XAH.INTENSIFY, 0xF8) is drawn bold', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SFE, 0x01, 0x41, 0xf8, 0xc1, 0xc2]));
    expect(h).toMatch(/<span style="[^"]*font-weight:bold[^"]*">\s*AB/);
  });
});

/**
 * Goldens: every fixture trace, replayed, rendered both ways. Regenerate with
 * `TN3270_UPDATE_PRINT_GOLDENS=1 npx vitest run packages/frontend/test/printScreen.test.ts`
 * and REVIEW THE DIFF: a golden written by the code under test proves only that it did not change.
 */
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'fixtures');
const traces = readdirSync(join(fixtures, 'traces')).filter((f) => f.endsWith('.trace'));
const printDir = join(fixtures, 'print');
describe('print goldens', () => {
  // `it.each([])` would silently generate zero tests -- an empty or misconfigured trace list
  // would pass the whole suite having checked nothing. Assert the golden set matches the trace
  // set exactly, so a missing trace, an orphaned golden, AND an empty traces directory all fail.
  it('has exactly one golden pair per trace fixture', () => {
    const expected = traces.map((f) => f.replace(/\.trace$/, '')).sort();
    expect(expected.length).toBeGreaterThan(0);
    const present = readdirSync(printDir);
    const txt = present.filter((f) => f.endsWith('.txt')).map((f) => f.replace(/\.txt$/, '')).sort();
    const html = present.filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, '')).sort();
    expect(txt).toEqual(expected);
    expect(html).toEqual(expected);
  });

  it.each(traces)('%s', (name) => {
    const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
    session.replay(readFileSync(join(fixtures, 'traces', name), 'utf8'));
    const snap = session.screen.snapshot();
    const base = name.replace(/\.trace$/, '');
    for (const [ext, body] of [['txt', screenToText(snap)], ['html', screenToHtml(snap)]] as const) {
      const file = join(printDir, `${base}.${ext}`);
      if (process.env['TN3270_UPDATE_PRINT_GOLDENS'] === '1') {
        mkdirSync(printDir, { recursive: true });
        writeFileSync(file, body);
      }
      expect(existsSync(file), `${file} missing; see the regenerate note`).toBe(true);
      expect(body).toBe(readFileSync(file, 'utf8'));
    }
  });

  // Not vacuous: an ISPF screen genuinely uses several colors, so a renderer that collapsed
  // everything to one color (e.g. a broken scheme lookup) would still pass every other
  // assertion above and only be caught here. Matched against `<span style="color:`
  // specifically -- NOT a bare `color:`, which would also match the stylesheet's `p{color:...}`
  // caption rule (always one single color) and could pass even if every span came out identical.
  it('mvs-tk5-tso-ispf.html has several distinct colors', () => {
    const html = readFileSync(join(printDir, 'mvs-tk5-tso-ispf.html'), 'utf8');
    const colors = new Set(Array.from(html.matchAll(/<span style="color:(#[0-9a-f]{6})/g), (m) => m[1]));
    expect(colors.size).toBeGreaterThanOrEqual(2);
  });
});
