import { describe, expect, it } from 'vitest';
import { Color, resolveCodePage, type ResolvedCell } from '@tn3270/core';
import { resolveScheme } from '@tn3270/frontend';
import {
  cellText, layout, measureTerminal, statusRowFor, TerminalRenderer, tooSmall, type Layout,
} from '../src/render.js';

/** A 2x3 grid of plain green cells, with `text` from a string. */
function grid(text: string, rows = 2, cols = 3): ResolvedCell[] {
  return [...text].map((ch) => ({
    text: ch, fg: Color.GREEN, bg: Color.NEUTRAL_BLACK,
    blink: false, reverse: false, underscore: false, intensify: false, bold: false, hidden: false,
  })).slice(0, rows * cols);
}

describe('tooSmall', () => {
  // ⚠️ THE 3270 SCREEN IS MANDATORY; THE OIA IS NOT. This deliberately matches
  // c3270, which errors only when the SCREEN will not fit ("Rows and/or cols too
  // small on default screen (minimum 24x80)", c3270/screen.c:412-419) and simply
  // drops the status line when there is no room for it (`set_status_row`,
  // screen.c:895: `if (screen_rows < emulator_rows + 1) { status_row = 0; }`).
  //
  // An earlier version of this required screen.rows + 1 and refused below it, which
  // made us STRICTER THAN THE REFERENCE and rejected an 80x24 terminal -- the
  // commonest size there is -- for no protocol reason. The OIA is our own chrome;
  // the 1920 cells are the host's data, and only the latter is worth refusing over.
  it('accepts a terminal that fits the screen exactly, with no room for the OIA', () => {
    expect(tooSmall({ rows: 24, cols: 80 }, { rows: 24, cols: 80 })).toBe(false);
  });

  it('rejects a terminal that cannot hold the screen itself', () => {
    expect(tooSmall({ rows: 23, cols: 80 }, { rows: 24, cols: 80 })).toBe(true);
    expect(tooSmall({ rows: 24, cols: 79 }, { rows: 24, cols: 80 })).toBe(true);
    expect(tooSmall({ rows: 26, cols: 131 }, { rows: 27, cols: 132 })).toBe(true);
  });

  it('accepts anything larger', () => {
    expect(tooSmall({ rows: 25, cols: 80 }, { rows: 24, cols: 80 })).toBe(false);
    expect(tooSmall({ rows: 30, cols: 132 }, { rows: 27, cols: 132 })).toBe(false);
  });
});

describe('statusRowFor', () => {
  it('gives the row below the screen when there is room', () => {
    expect(statusRowFor({ rows: 25, cols: 80 }, { rows: 24, cols: 80 })).toBe(25);
    expect(statusRowFor({ rows: 40, cols: 80 }, { rows: 24, cols: 80 })).toBe(25);
  });

  it('gives undefined when the OIA does not fit, rather than a row off the bottom', () => {
    // The whole point of the relaxed minimum: at exactly screen.rows the client
    // still runs, and the status line is DROPPED rather than drawn where the
    // terminal would scroll it -- which would push the 3270 screen up a line and
    // corrupt every subsequent cursor address.
    expect(statusRowFor({ rows: 24, cols: 80 }, { rows: 24, cols: 80 })).toBeUndefined();
  });

  it('pins itself against tooSmall, since they are one decision', () => {
    // Any terminal tooSmall accepts must either have a status row or knowingly
    // have none; neither may be a row the terminal does not contain.
    const screen = { rows: 24, cols: 80 };
    for (const rows of [24, 25, 26, 50]) {
      const term = { rows, cols: 80 };
      expect(tooSmall(term, screen), `rows ${rows}`).toBe(false);
      const sr = statusRowFor(term, screen);
      if (sr !== undefined) expect(sr, `rows ${rows}`).toBeLessThanOrEqual(rows);
    }
  });
});

describe('measureTerminal: what -oversize auto may ask for', () => {
  // The spec's "the terminal's rows less the status line, by its columns". NOT `tooSmall`'s
  // bound: that accepts a screen as tall as the terminal and drops the OIA, which is right for
  // a host-chosen size the terminal happens to be short for and wrong for a size WE ask for --
  // asking for every row would hand the operator a session with no status line on purpose.
  it('leaves one row for the status line and takes every column', () => {
    expect(measureTerminal({ rows: 51, cols: 132 })).toEqual({ rows: 50, cols: 132 });
    expect(measureTerminal({ rows: 25, cols: 80 })).toEqual({ rows: 24, cols: 80 });
  });

  it('measures nothing for a terminal that reports no size (not a TTY)', () => {
    expect(measureTerminal({ rows: 0, cols: 0 })).toBeUndefined();
    expect(measureTerminal({ rows: 1, cols: 80 })).toBeUndefined();   // no row left for a screen
    expect(measureTerminal({ rows: 25, cols: 0 })).toBeUndefined();
  });

  it('measures a screen that fits WITH its status line, by the renderer\'s own rules', () => {
    // Pinned against the pair that apportions a tight terminal, so the measure cannot drift
    // from what `layout` will actually draw.
    for (const term of [{ rows: 25, cols: 80 }, { rows: 51, cols: 132 }, { rows: 63, cols: 160 }]) {
      const fit = measureTerminal(term)!;
      expect(tooSmall(term, fit)).toBe(false);
      expect(statusRowFor(term, fit)).toBe(fit.rows + 1);
      expect(layout(term, fit).statusRow).toBe(term.rows);
    }
  });
});

describe('layout: centering, and which border sides fit', () => {
  const S = { rows: 24, cols: 80 };

  it('exactly fits: no border, no status, no offset', () => {
    expect(layout({ rows: 24, cols: 80 }, S)).toEqual({
      rowOffset: 0, colOffset: 0, statusRow: undefined,
      border: { top: false, bottom: false, left: false, right: false },
    });
  });

  it('one spare row goes to the STATUS LINE, not a border', () => {
    // The judgment call, stated so it can be flipped: the OIA is functional and
    // the border is decorative, so with a single spare row the OIA wins.
    const l = layout({ rows: 25, cols: 80 }, S);
    expect(l.statusRow).toBe(25);
    expect(l.border.bottom).toBe(false);
    expect(l.rowOffset).toBe(0);
  });

  it('two spare rows add the BOTTOM border before the top', () => {
    const l = layout({ rows: 26, cols: 80 }, S);
    expect(l.border).toEqual({ top: false, bottom: true, left: false, right: false });
  });

  it('three spare rows go to the HINT, not the top border', () => {
    // The same judgment call as the OIA over the bottom border, made again with the
    // user 2026-08-25: a line saying how to quit beats a decorative rule. So the
    // hint takes the row the top border used to get at +3.
    const l = layout({ rows: 27, cols: 80 }, S);
    expect(l.hintRow).toBe(1);            // no top border, so the hint is row 1
    expect(l.border.top).toBe(false);
    expect(l.border.bottom).toBe(true);
    expect(l.rowOffset).toBe(1);          // the screen sits below the hint
  });

  it('four spare rows add the top border, BELOW the hint', () => {
    const l = layout({ rows: 28, cols: 80 }, S);
    expect(l.border.top).toBe(true);
    expect(l.border.bottom).toBe(true);
    expect(l.hintRow).toBe(1);
    // The order down the screen is hint, top border, screen -- so the hint is one
    // row above the border, which itself is one above the screen.
    expect(l.hintRow).toBe(l.rowOffset - 1);
    expect(l.rowOffset).toBe(2);
  });

  it('has no hint row at all when there are fewer than three spare rows', () => {
    for (const rows of [24, 25, 26]) {
      expect(layout({ rows, cols: 80 }, S).hintRow, `${rows} rows`).toBeUndefined();
    }
  });

  it('one spare column goes to the LEFT border, not the right', () => {
    const l = layout({ rows: 24, cols: 81 }, S);
    expect(l.border).toEqual({ top: false, bottom: false, left: true, right: false });
    expect(l.colOffset).toBe(1);          // the screen sits right of the border
  });

  it('two spare columns add the right border', () => {
    const l = layout({ rows: 24, cols: 82 }, S);
    expect(l.border.left).toBe(true);
    expect(l.border.right).toBe(true);
    expect(l.colOffset).toBe(1);
  });

  it('draws the RULES WITHOUT SIDES at zero spare columns, and that is deliberate', () => {
    // The two axes are gated independently -- rules on vertical slack, sides on horizontal --
    // so a tall-but-exactly-wide terminal gets a lid and a floor and no walls. KEPT on the
    // user's call 2026-09-30: a rule still shows where the screen begins and ends, which is
    // what the frame is for, and there is nowhere for a wall to go at zero slack. Coupling
    // the gates would drop the frame entirely here, trading a partial delimiter for none.
    //
    // PINNED because a comment cannot stop a future tidy-up. This is the case a reader is
    // most likely to mistake for a bug, so the intent is asserted rather than described --
    // and it is REACHABLE ON A COMMON GEOMETRY: a model 5 is 132 columns wide and terminals
    // are routinely exactly 132, rarely 134.
    const l = layout({ rows: 32, cols: 80 }, S);
    expect(l.border.top).toBe(true);
    expect(l.border.bottom).toBe(true);
    expect(l.border.left).toBe(false);
    expect(l.border.right).toBe(false);
    // And on the geometry that actually prompted the question: a 27x132 model 5.
    const five = layout({ rows: 32, cols: 132 }, { rows: 27, cols: 132 });
    expect(five.border).toEqual({ top: true, bottom: true, left: false, right: false });
  });

  it('draws the LEFT side only at one spare column, rules included', () => {
    // The asymmetric middle case, and the same deliberate choice: prefer-left means the one
    // spare column becomes a left wall, so the frame is a lid, a floor and one wall. Pinned
    // for the same reason as the case above.
    const l = layout({ rows: 32, cols: 81 }, S);
    expect(l.border).toEqual({ top: true, bottom: true, left: true, right: false });
  });

  it('centers the whole block in a roomy terminal', () => {
    // 40 rows: block is hint+top+24+status+bottom = 28, so 12 spare -> 6 above.
    // 100 cols: block is 1+80+1 = 82, so 18 spare -> 9 left of the border.
    const l = layout({ rows: 40, cols: 100 }, S);
    expect(l.rowOffset).toBe(6 + 1 + 1);  // +1 for the top border, +1 for the hint
    expect(l.colOffset).toBe(9 + 1);      // +1 for the left border column
    expect(l.statusRow).toBe(l.rowOffset + S.rows + 1);
    expect(l.hintRow).toBe(l.rowOffset - 1);
    expect(l.border).toEqual({ top: true, bottom: true, left: true, right: true });
  });

  it('never places anything outside the terminal', () => {
    // The invariant that matters: a border row below the terminal, or a status row
    // past the last line, scrolls the window and corrupts every later address.
    for (let rows = 24; rows <= 45; rows++) {
      for (const cols of [80, 81, 82, 100, 132]) {
        const t = { rows, cols };
        const l = layout(t, S);
        const bottomMost = l.rowOffset + S.rows
          + (l.statusRow !== undefined ? 1 : 0) + (l.border.bottom ? 1 : 0);
        expect(bottomMost, `${cols}x${rows}`).toBeLessThanOrEqual(rows);
        // The hint is now the topmost thing when present, so it is what has to be
        // inside the terminal -- checking only the border would miss it.
        const topMost = l.rowOffset - (l.border.top ? 1 : 0) - (l.hintRow !== undefined ? 1 : 0);
        expect(topMost, `${cols}x${rows}`).toBeGreaterThanOrEqual(0);
        if (l.hintRow !== undefined) {
          expect(l.hintRow, `${cols}x${rows}`).toBeGreaterThanOrEqual(1);
          expect(l.hintRow, `${cols}x${rows}`).toBeLessThan(l.rowOffset + 1);
        }
        const rightMost = l.colOffset + S.cols + (l.border.right ? 1 : 0);
        expect(rightMost, `${cols}x${rows}`).toBeLessThanOrEqual(cols);
        expect(l.colOffset - (l.border.left ? 1 : 0), `${cols}x${rows}`).toBeGreaterThanOrEqual(0);
        if (l.statusRow !== undefined) expect(l.statusRow).toBeLessThanOrEqual(rows);
      }
    }
  });
});

describe('setScreenSize: the screen itself changed shape', () => {
  // Erase/Write Alternate can resize the 3270 screen mid-session. The renderer's
  // rows/cols bound the cell loop and give every row its start column, so a stale
  // pair would clip the new screen and address every row after the first wrongly.
  it('repaints at the new shape, clearing the old drawing', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    r.paint(grid('ABCDEF'), 0, 's');
    r.setScreenSize(3, 3);
    const out = r.paint(grid('ABCDEFGHI', 3, 3), 0, 's');
    expect(out).toContain('\x1b[2J');   // the old drawing is a different shape
    expect(out).toContain('GHI');        // the third row is now emitted at all
  });

  it('clips to the OLD size until it is told, which is why it must be told', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    expect(r.paint(grid('ABCDEFGHI', 3, 3), 0, 's')).not.toContain('GHI');
  });

  it('does nothing when the size is unchanged', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    r.paint(grid('ABCDEF'), 0, 's');
    r.setScreenSize(2, 3);
    // No invalidate, so an identical screen still diffs to nothing.
    expect(r.paint(grid('ABCDEF'), 0, 's')).toBe('');
  });
});

describe('the key-binding hint', () => {
  // The user's complaint that prompted this: the transient banner "goes by too
  // quickly to see". Drawn into the frame, it stays.
  const HINT = 'tn3270: Ctrl-] quits';
  const place = (over: Partial<Layout> = {}): Layout => ({
    rowOffset: 2, colOffset: 4, statusRow: 27, hintRow: 1,
    border: { top: true, bottom: true, left: true, right: true }, ...over,
  });

  it('draws the hint at hintRow, aligned to the screen not to column 1', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place(), hint: HINT });
    // colOffset 4 -> column 5, which is the screen's left edge, matching the OIA.
    expect(r.paint(grid('ABCDEF'), 0, 's')).toContain(`\x1b[1;5H`);
  });

  it('draws it DIM and leaves no SGR behind', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place(), hint: 'hi' });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    // Opens with a reset so it inherits nothing, closes with one so the border and
    // the first cell cannot come out dim.
    expect(out).toContain('\x1b[0;2mhi\x1b[0m');
  });

  it('truncates to the screen width rather than running over the right border', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place(), hint: HINT });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    expect(out).toContain(HINT.slice(0, 3));
    expect(out).not.toContain(HINT.slice(0, 4));
  });

  it('draws nothing when the terminal has no row for it', () => {
    const r = new TerminalRenderer({
      rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place({ hintRow: undefined }), hint: HINT,
    });
    expect(r.paint(grid('ABCDEF'), 0, 's')).not.toContain('tn3270');
  });

  it('draws nothing when there is no hint to draw', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place() });
    expect(r.paint(grid('ABCDEF'), 0, 's')).not.toContain('\x1b[0;2m');
  });

  it('is redrawn after a resize, since a full repaint clears the screen', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: place(), hint: 'hi' });
    r.paint(grid('ABCDEF'), 0, 's');
    const second = r.paint(grid('ABCDEF'), 0, 's');
    expect(second).not.toContain('hi');          // no full repaint, no redraw
    r.setLayout(place({ rowOffset: 3 }));
    expect(r.paint(grid('ABCDEF'), 0, 's')).toContain('hi');
  });
});

describe('TerminalRenderer', () => {
  it('emits the text of every cell on the first paint', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const out = r.paint(grid('ABCDEF'), 0, 'status');
    expect(out).toContain('ABC');
    expect(out).toContain('DEF');
  });

  it('emits nothing for an unchanged repaint', () => {
    // The whole point of diffing: a host that rewrites an identical screen must
    // not make the terminal flicker.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 'status');
    const second = r.paint(cells, 0, 'status');
    expect(second).toBe('');
  });

  it('emits only the changed cell on a small change', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    r.paint(grid('ABCDEF'), 0, 'status');
    const out = r.paint(grid('ABCDEX'), 0, 'status');
    expect(out).toContain('X');
    expect(out).not.toContain('ABC');
  });

  it('repaints when the cursor moves, even with identical cells', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 'status');
    expect(r.paint(cells, 4, 'status')).not.toBe('');
  });

  it('repaints when the status line changes', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 'X Wait');
    expect(r.paint(cells, 0, 'ok')).toContain('ok');
  });

  it('draws the status line on the row immediately below the screen', () => {
    // Found by mutation: moving the status to `rows + 2` left all eleven other
    // tests green, yet it is a visible bug. `tooSmall` reserves exactly ONE
    // extra row, so a status line one row lower is drawn off the bottom of a
    // terminal this renderer just declared big enough. The row number and
    // tooSmall's allowance are one decision and must be pinned together.
    for (const rows of [2, 24, 27]) {
      const r = new TerminalRenderer({ rows, cols: 3, depth: 0, scheme: resolveScheme() });
      const out = r.paint(grid('ABCDEF', rows), 0, 'MYSTATUS');
      expect(out).toContain(`\x1b[${rows + 1};1H`);
      expect(out).not.toContain(`\x1b[${rows + 2};1H`);
      // And the smallest terminal tooSmall accepts must actually contain it.
      expect(tooSmall({ rows: rows + 1, cols: 3 }, { rows, cols: 3 })).toBe(false);
    }
  });

  it('draws NO status line when told there is no room for one', () => {
    // The 80x24 case. The screen must still be drawn in full; only the OIA goes.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: { rowOffset: 0, colOffset: 0, statusRow: undefined, hintRow: undefined, border: { top: false, bottom: false, left: false, right: false } } });
    const out = r.paint(grid('ABCDEF'), 0, 'MYSTATUS');
    expect(out).toContain('ABC');
    expect(out).toContain('DEF');
    expect(out).not.toContain('MYSTATUS');
    expect(out).not.toContain('\x1b[3;1H');   // no write to the row below the screen
  });

  it('still emits nothing for an unchanged repaint with no status line', () => {
    // The status line is what forces a write when it changes; with none, an
    // unchanged screen must still produce zero bytes rather than falling back to a
    // full repaint every time.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: { rowOffset: 0, colOffset: 0, statusRow: undefined, hintRow: undefined, border: { top: false, bottom: false, left: false, right: false } } });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 'one');
    expect(r.paint(cells, 0, 'two')).toBe('');   // status changed, but there is nowhere to put it
  });

  it('starts and stops drawing the status line when told the room changed', () => {
    // What a terminal resize does. Growing must produce the OIA; shrinking must
    // stop producing it, and each transition repaints in full because every cursor
    // address the diff remembers was computed for the old layout.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: { rowOffset: 0, colOffset: 0, statusRow: undefined, hintRow: undefined, border: { top: false, bottom: false, left: false, right: false } } });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 'ok');
    r.setLayout({ rowOffset: 0, colOffset: 0, statusRow: 3, hintRow: undefined, border: { top: false, bottom: false, left: false, right: false } });
    const grown = r.paint(cells, 0, 'ok');
    // 'ok' not 'HELLO': the status is TRUNCATED to the screen width, so a 5-character
    // status cannot appear in full on a 3-column screen. Truncation is deliberate --
    // overrunning the width would overwrite the right-hand border.
    expect(grown).toContain('ok');
    expect(grown).toContain('ABC');             // full repaint, not just the status
    r.setLayout({ rowOffset: 0, colOffset: 0, statusRow: undefined, hintRow: undefined, border: { top: false, bottom: false, left: false, right: false } });
    const shrunk = r.paint(cells, 0, 'ok');
    expect(shrunk).not.toContain('ok');
    expect(shrunk).toContain('ABC');
  });

  it('emits no color escapes at all when monochrome', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    cells[0]!.fg = Color.RED;
    const out = r.paint(cells, 0, 'status');
    expect(out).not.toMatch(/\x1b\[3[0-9]/);
    expect(out).not.toMatch(/\x1b\[38;/);
  });

  // ⚠️ THE FOREGROUND PARAMETER IS NOT THE WHOLE SGR, so it is not followed by
  // `m`. A cell emits fg AND bg in ONE sequence -- `\x1b[38;5;46;48;5;59m` --
  // which is the point of `cellSgr`. The obvious `/\x1b\[38;5;\d+m/` therefore
  // matches NOTHING, and two tests below were originally written that way: one
  // failed honestly, and the other silently passed while counting zero. That
  // second one was verified vacuous by mutation -- an implementation emitting a
  // fresh SGR for every cell, the exact defect it names, still passed it. Match
  // the parameter WITHIN the list.
  const FG_256 = /\x1b\[[\d;]*38;5;\d+[\d;]*m/;
  const FG_256_ALL = /\x1b\[[\d;]*38;5;\d+[\d;]*m/g;

  it('emits a color escape when the color changes mid-row', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    cells[1]!.fg = Color.RED;
    const out = r.paint(cells, 0, 'status');
    expect(out).toMatch(FG_256);
    // Green, then red for the one changed cell, then green again: the run-length
    // logic must break and re-establish, so exactly three.
    expect(out.match(FG_256_ALL) ?? []).toHaveLength(3);
  });

  it('does not repeat an identical SGR for adjacent cells', () => {
    // Six cells of one color must not produce six escape sequences; that
    // triples the bytes written on every redraw over a slow link.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() });
    const out = r.paint(grid('ABCDEF'), 0, 'status');
    const escapes = out.match(FG_256_ALL) ?? [];
    // EXACTLY one, not "at most one per row": the cells are contiguous, so a
    // single SGR covers the whole uniform paint and the run survives the row
    // boundary. An upper bound of 2 would still pass the one-SGR-per-cell
    // mutant if the regex were ever loosened back; an exact count cannot.
    expect(escapes).toHaveLength(1);
  });

  it('renders a hidden cell as blank without emitting its text', () => {
    // A password field must not be readable from the terminal scrollback.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    cells[0]!.hidden = true;
    const out = r.paint(cells, 0, 'status');
    expect(out).not.toContain('A');
  });

  it('TURNS REVERSE OFF AGAIN once the highlighted run ends', () => {
    // THE MOTTLING BUG. SGR parameters ACCUMULATE: emitting `\x1b[38;5;46;48;5;59m`
    // sets colors but leaves SGR 7 in effect, because only 0 or 27 clears it. So a
    // reverse-video run -- ISPF's tutorial title bar sends SA highlighting=0xF2 for
    // exactly one -- left every following cell inverted, turning each subsequent
    // SPACE into a solid green block and giving the page a mottled look. VM never
    // sends reverse, which is why only TK5 showed it.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    cells[0]!.reverse = true;              // one highlighted cell, then plain ones
    const out = r.paint(cells, 0, 's');
    // The SGR that precedes 'B' is the one that must undo the reverse.
    const between = out.slice(out.indexOf('A') + 1, out.indexOf('B'));
    expect(between, `emitted ${JSON.stringify(between)}`).toMatch(/(^|[;[])(0|27)([;m])/);
  });

  it('clears highlighting between runs for every flag, at every depth', () => {
    // The general form, so the same class of bug cannot come back via a different
    // attribute. At depth 0 the `want || '0'` fallback already emitted a reset, which
    // is why the monochrome case hid this for so long -- test the color depths too.
    for (const depth of [0, 16, 256] as const) {
      for (const flag of ['reverse', 'blink', 'underscore', 'bold'] as const) {
        const r = new TerminalRenderer({ rows: 2, cols: 3, depth, scheme: resolveScheme() });
        const cells = grid('ABCDEF');
        cells[0]![flag] = true;
        const out = r.paint(cells, 0, 's');
        const between = out.slice(out.indexOf('A') + 1, out.indexOf('B'));
        expect(between, `${flag} at depth ${depth}: ${JSON.stringify(between)}`)
          .toMatch(/(^|[;[])(0|2[2457])([;m])/);
      }
    }
  });

  it("emits SGR 1 for resolve's bold, and not for the wire's intensify alone", () => {
    // SGR sequences only (`...m`): `ESC[1;1H` is a cursor position, not bold.
    // A real parameter walk: `38;5;N` and `48;5;N` carry an index that may itself be 1.
    const sgr1 = (out: string) => [...out.matchAll(/\x1b\[([0-9;]*)m/g)].some((m) => {
      const ps = m[1]!.split(';');
      for (let i = 0; i < ps.length; i++) {
        if ((ps[i] === '38' || ps[i] === '48') && ps[i + 1] === '5') { i += 2; continue; }
        if (ps[i] === '1') return true;
      }
      return false;
    });
    const on = grid('ABCDEF');
    on[0]!.bold = true;
    expect(sgr1(new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() })
      .paint(on, 0, 's'))).toBe(true);
    const wire = grid('ABCDEF');
    wire[0]!.intensify = true;
    expect(sgr1(new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() })
      .paint(wire, 0, 's'))).toBe(false);
  });

  it('repaints a cell whose only change is bold', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() });
    r.paint(grid('ABCDEF'), 0, 's');
    const next = grid('ABCDEF');
    next[0]!.bold = true;
    expect(r.paint(next, 0, 's')).toContain('A');
  });

  it('emits the highlighting attributes it supports', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 256, scheme: resolveScheme() });
    const cells = grid('ABCDEF');
    cells[0]!.underscore = true;
    cells[1]!.reverse = true;
    cells[2]!.blink = true;
    const out = r.paint(cells, 0, 'status');
    expect(out).toContain('4');   // SGR 4 underline
    expect(out).toContain('7');   // SGR 7 reverse
    expect(out).toContain('5');   // SGR 5 blink
  });
});

describe('TerminalRenderer placement: offsets and border', () => {
  const NONE = { top: false, bottom: false, left: false, right: false };
  const lay = (over: Partial<Layout> = {}): Layout => ({
    rowOffset: 0, colOffset: 0, statusRow: 3, hintRow: undefined, border: NONE, ...over,
  });

  it('offsets every cell write by the layout', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay({ rowOffset: 5, colOffset: 10 }) });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    expect(out).toContain('\x1b[6;11H');      // screen cell 0 -> terminal row 6, col 11
    expect(out).not.toContain('\x1b[1;1H');
  });

  it('offsets the second row correctly, not just the first', () => {
    // The bug a single-cell test would miss: an offset applied to the row but not
    // recomputed per row, or added to the address rather than to row/col.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay({ rowOffset: 5, colOffset: 10 }) });
    r.paint(grid('ABCDEF'), 0, 's');
    const out = r.paint(grid('ABCDEX'), 0, 's');   // only cell 5 changed: row 2, col 3
    expect(out).toContain('\x1b[7;13H');
  });

  it('starts EVERY screen row with its own position escape when offset', () => {
    // THE BUG THIS EXISTS FOR: cells are contiguous across a row boundary, so the
    // run-length logic emitted no escape there and relied on the TERMINAL wrapping
    // at the screen's right edge. That is only true when the screen exactly fills
    // the terminal width. Centerd in a 90-column window, an 80-column screen wrapped
    // at column 90 instead of 85, so every row after the first was misplaced --
    // caught by looking at a real 90x30 pty, where only rows 3 and 27 began at the
    // screen's left edge.
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay({ rowOffset: 5, colOffset: 10 }) });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    expect(out).toContain('\x1b[6;11H');   // row 1 of the screen
    expect(out).toContain('\x1b[7;11H');   // row 2 must be positioned too
  });

  it('offsets the cursor', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay({ rowOffset: 5, colOffset: 10 }) });
    const out = r.paint(grid('ABCDEF'), 4, 's');
    expect(out.endsWith('\x1b[7;12H')).toBe(true);   // cell 4 = row 2, col 2
  });

  it('aligns the status line with the screen, not with column 1', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay({ rowOffset: 5, colOffset: 10, statusRow: 9 }) });
    const out = r.paint(grid('ABCDEF'), 0, 'ok');
    expect(out).toContain('\x1b[9;11H\x1b[0mok');
  });

  it('pads the status line to the screen width instead of erasing to end of line', () => {
    // With a right-hand border, `\x1b[K` would erase it on the status row. Padding
    // to exactly the screen width clears the old text without touching the border.
    const r = new TerminalRenderer({ rows: 2, cols: 6, depth: 0, scheme: resolveScheme(), layout: lay({ statusRow: 3 }) });
    const out = r.paint(grid('ABCDEF', 1, 6), 0, 'ok');
    expect(out).toContain('ok    ');           // padded to 6
    expect(out).not.toContain('\x1b[K');
  });

  it('draws a full border on the first paint', () => {
    const r = new TerminalRenderer({
      rows: 2, cols: 3, depth: 0, scheme: resolveScheme(),
      layout: lay({ rowOffset: 2, colOffset: 2, statusRow: 4, border: { top: true, bottom: true, left: true, right: true } }),
    });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    expect(out).toContain('┌───┐');            // top: corners plus screen width
    expect(out).toContain('└───┘');
    expect(out).toContain('│');
  });

  it('draws only the sides the layout allows', () => {
    const r = new TerminalRenderer({
      rows: 2, cols: 3, depth: 0, scheme: resolveScheme(),
      layout: lay({ colOffset: 1, border: { top: false, bottom: true, left: true, right: false } }),
    });
    const out = r.paint(grid('ABCDEF'), 0, 's');
    expect(out).toContain('│');
    expect(out).toContain('─');
    expect(out).not.toContain('┌');            // no top border, so no top corners
    expect(out).not.toContain('┐');
    expect(out).not.toContain('┘');            // no right side, so no right corner
  });

  it('does NOT redraw the border on an incremental repaint', () => {
    // It would be a lot of bytes per keystroke, and the border never changes.
    const r = new TerminalRenderer({
      rows: 2, cols: 3, depth: 0, scheme: resolveScheme(),
      layout: lay({ rowOffset: 2, colOffset: 2, border: { top: true, bottom: true, left: true, right: true } }),
    });
    r.paint(grid('ABCDEF'), 0, 's');
    const out = r.paint(grid('ABCDEX'), 0, 's');
    expect(out).toContain('X');
    expect(out).not.toContain('─');
    expect(out).not.toContain('│');
  });

  it('redraws the border after setLayout, and clears the old position', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay() });
    r.paint(grid('ABCDEF'), 0, 's');
    const moved = r.paint.bind(r);
    r.setLayout(lay({ rowOffset: 4, colOffset: 4, border: { top: true, bottom: true, left: true, right: true } }));
    const out = moved(grid('ABCDEF'), 0, 's');
    expect(out).toContain('\x1b[2J');          // old drawing must not be left behind
    expect(out).toContain('┌───┐');
    expect(out).toContain('ABC');              // and a full repaint follows
  });

  it('does not clear or invalidate when setLayout is given the same layout', () => {
    const r = new TerminalRenderer({ rows: 2, cols: 3, depth: 0, scheme: resolveScheme(), layout: lay() });
    const cells = grid('ABCDEF');
    r.paint(cells, 0, 's');
    r.setLayout(lay());
    expect(r.paint(cells, 0, 's')).toBe('');
  });
});

describe('cellText', () => {
  // A terminal overlays a combining mark (Unicode category M) on the PREVIOUS cell rather than
  // giving it a column of its own, which would shift every later column in the row left by one.
  // Writing a space first gives the mark something to combine with that belongs to its own cell.
  it('prefixes a combining mark with a space', () => {
    expect(cellText('ั')).toBe(' ั');   // MAI HAN-AKAT, category Mn
  });

  it('leaves an ordinary character alone', () => {
    expect(cellText('ก')).toBe('ก');
    expect(cellText('A')).toBe('A');
  });

  it('leaves a non-mark Thai character alone', () => {
    expect(cellText('ำ')).toBe('ำ');   // SARA AM, category Lo, not a mark
  });
});

describe('TerminalRenderer: a combining mark takes one column, not zero', () => {
  // The bytes come from the thai page itself (cp1160), not typed by hand: the plan's own
  // reminder that a byte table is a fact to look up, not to assume.
  const thai = resolveCodePage('thai');
  function byteFor(ch: string): number {
    for (let b = 0; b <= 0xff; b++) {
      if (thai.toUnicode(b) === ch) return b;
    }
    throw new Error(`no byte for ${JSON.stringify(ch)} in the thai page`);
  }
  const KO_KAI = thai.toUnicode(byteFor('ก'));            // U+0E01, an ordinary consonant
  const MAI_HAN_AKAT = thai.toUnicode(byteFor('ั'));  // U+0E31, category Mn
  const MAI_EK = thai.toUnicode(byteFor('่'));        // U+0E48, category Mn

  it('writes a space before each combining mark, so the row keeps its column count', () => {
    // One screen row: ก, MAI HAN-AKAT, MAI EK, A -- four cells, two of them marks.
    const cells = grid(`${KO_KAI}${MAI_HAN_AKAT}${MAI_EK}A`, 1, 4);
    const r = new TerminalRenderer({ rows: 1, cols: 4, depth: 0, scheme: resolveScheme() });
    const out = r.paint(cells, 0, 's');
    expect(out).toContain(`${KO_KAI} ${MAI_HAN_AKAT} ${MAI_EK}A`);
  });

  it('still positions the next screen row at the right column', () => {
    // The point of writing the mark AFTER a space rather than, say, skipping a terminal column:
    // the renderer's own column bookkeeping (cells.length, row/col math) is untouched, so the
    // row-start escape for row 2 lands exactly where it would for a row with no marks at all.
    const cells = grid(`${KO_KAI}${MAI_HAN_AKAT}${MAI_EK}ABCDE`, 2, 4);
    const r = new TerminalRenderer({ rows: 2, cols: 4, depth: 0, scheme: resolveScheme() });
    const out = r.paint(cells, 0, 's');
    expect(out).toContain('\x1b[2;1H');   // row 2, column 1 -- not shifted by the extra bytes
  });
});
