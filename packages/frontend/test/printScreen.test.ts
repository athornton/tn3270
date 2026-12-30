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

  it('modi puts a modified field in italics, and only with modi', () => {
    // SF 0x41: PROTECT off (0x20 clear), intensity 0 (normal), MODIFY on (0x01) -- unprotected,
    // MDT already set. WCC 0xc2 has WCC.RESET_MDT (0x01) clear, so the field's own MDT bit
    // stands rather than being cleared by the write.
    const snap = snapOf([SnaCmd.EW, 0xc2 /* WCC without reset-MDT */, Order.SF, 0x41, 0xc1, 0xc2]);
    expect(screenToHtml(snap, { modifiedItalic: true })).toContain('font-style:italic');
    expect(screenToHtml(snap)).not.toContain('font-style:italic');
  });

  it('a caption is the title and a heading', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0xc1]), { caption: 'A<B' });
    expect(h).toContain('<title>A&lt;B</title>');
    expect(h).toContain('<p>A&lt;B</p>');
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
  // assertion above and only be caught here.
  it('mvs-tk5-tso-ispf.html has several distinct colors', () => {
    const html = readFileSync(join(printDir, 'mvs-tk5-tso-ispf.html'), 'utf8');
    const colors = new Set(Array.from(html.matchAll(/color:(#[0-9a-f]{6})/g), (m) => m[1]));
    expect(colors.size).toBeGreaterThanOrEqual(2);
  });
});
