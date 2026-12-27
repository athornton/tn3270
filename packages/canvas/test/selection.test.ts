import { describe, it, expect } from 'vitest';
import {
  normalizeRect, movedPastThreshold, DRAG_THRESHOLD_PX, extractText, extendRect, growRect,
  allRect, type CellRect,
} from '../src/selection.js';
import { Screen, cp037, resolve, type ResolvedCell } from '@tn3270/core';
import { wordAt } from '@tn3270/frontend';

describe('normalizeRect', () => {
  it('orders a top-left to bottom-right drag', () => {
    expect(normalizeRect({ row: 2, col: 5 }, { row: 7, col: 20 }))
      .toEqual({ top: 2, left: 5, bottom: 7, right: 20 });
  });

  it('ALL FOUR DRAG DIRECTIONS give the same rectangle', () => {
    // The whole point of normalizing: dragging up-left must select what dragging down-right does.
    const want: CellRect = { top: 2, left: 5, bottom: 7, right: 20 };
    expect(normalizeRect({ row: 7, col: 20 }, { row: 2, col: 5 })).toEqual(want);   // up-left
    expect(normalizeRect({ row: 2, col: 20 }, { row: 7, col: 5 })).toEqual(want);   // down-left
    expect(normalizeRect({ row: 7, col: 5 }, { row: 2, col: 20 })).toEqual(want);   // up-right
  });

  it('a single cell normalizes to a 1x1 rectangle', () => {
    expect(normalizeRect({ row: 3, col: 3 }, { row: 3, col: 3 }))
      .toEqual({ top: 3, left: 3, bottom: 3, right: 3 });
  });
});

describe('movedPastThreshold', () => {
  // A PRESS BECOMES A DRAG BY MOVING, NOT BY CROSSING A CELL. 2026-11-03: the rule it replaced
  // (`isEmptyRect`, "a 1x1 rectangle is a click") made a single character unselectable.
  const press = { x: 100, y: 200 };

  it('is 4 CSS px, Chromium\'s own drag threshold off macOS', () => {
    expect(DRAG_THRESHOLD_PX).toBe(4);
  });

  it('a pointer that has not moved is a CLICK, so a stray click selects nothing', () => {
    expect(movedPastThreshold(press, press)).toBe(false);
  });

  it('ordinary jitter under the threshold, on either axis and in either direction, is still a click', () => {
    expect(movedPastThreshold(press, { x: 103, y: 200 })).toBe(false);
    expect(movedPastThreshold(press, { x: 97, y: 200 })).toBe(false);
    expect(movedPastThreshold(press, { x: 100, y: 203 })).toBe(false);
    expect(movedPastThreshold(press, { x: 100, y: 197 })).toBe(false);
    // PER AXIS, as Chromium measures it: 3 and 3 is a Euclidean 4.24 and still a click.
    expect(movedPastThreshold(press, { x: 103, y: 203 })).toBe(false);
    expect(movedPastThreshold(press, { x: 103.9, y: 196.1 })).toBe(false);
  });

  it('a move OF the threshold on either axis, in either direction, is a drag', () => {
    expect(movedPastThreshold(press, { x: 104, y: 200 })).toBe(true);
    expect(movedPastThreshold(press, { x: 96, y: 200 })).toBe(true);
    expect(movedPastThreshold(press, { x: 100, y: 204 })).toBe(true);
    expect(movedPastThreshold(press, { x: 100, y: 196 })).toBe(true);
    expect(movedPastThreshold(press, { x: 140, y: 260 })).toBe(true);
  });
});

/** A grid of resolved cells from a string per row, padded with spaces. */
function grid(rows: readonly string[], cols = 10): ResolvedCell[] {
  const out: ResolvedCell[] = [];
  for (const row of rows) {
    for (let c = 0; c < cols; c++) {
      out.push({
        text: row[c] ?? ' ',
        fg: 1, bg: 0, blink: false, reverse: false,
        underscore: false, intensify: false, hidden: false,
      } as ResolvedCell);
    }
  }
  return out;
}

describe('extractText', () => {
  it('takes one line per row, clipped to the columns', () => {
    const cells = grid(['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ0123']);
    const text = extractText(cells, 10, { top: 0, left: 2, bottom: 1, right: 4 });
    expect(text).toBe('CDE\nMNO');
  });

  it('TRIMS TRAILING WHITESPACE PER LINE, not per block', () => {
    // Per-line trimming is what makes a copied COLUMN paste usefully. Trimming the block as a
    // whole would leave ragged leading spaces on every row but the longest.
    const cells = grid(['AB        ', 'CDEF      ']);
    expect(extractText(cells, 10, { top: 0, left: 0, bottom: 1, right: 9 })).toBe('AB\nCDEF');
  });

  it('does NOT add a trailing newline', () => {
    const cells = grid(['AB', 'CD']);
    expect(extractText(cells, 10, { top: 0, left: 0, bottom: 1, right: 1 })).toBe('AB\nCD');
  });

  it('keeps INTERIOR spaces, which carry a panel\'s column alignment', () => {
    const cells = grid(['A  B      ']);
    expect(extractText(cells, 10, { top: 0, left: 0, bottom: 0, right: 5 })).toBe('A  B');
  });

  it('A HIDDEN CELL CONTRIBUTES A SPACE, NOT ITS CHARACTER', () => {
    /**
     * THE RULE THAT MATTERS MOST IN THIS FILE. `hidden` marks a password field, and core calls it
     * "the ONLY thing standing between a password field and the screen" -- while `text` is STILL
     * THE REAL CHARACTER, deliberately not pre-redacted. So extraction that reads `text` without
     * checking `hidden` puts a password on the clipboard, and a copy feature is exactly how a
     * password escapes. This project has already shipped one diagnostic that printed a live
     * password on its first run.
     */
    const cells = grid(['USERPASSWD']);
    for (let c = 4; c < 10; c++) (cells[c] as { hidden: boolean }).hidden = true;
    expect(extractText(cells, 10, { top: 0, left: 0, bottom: 0, right: 9 })).toBe('USER');
  });

  it('clamps a rectangle that runs off the grid rather than reading undefined', () => {
    const cells = grid(['ABCDEFGHIJ']);
    expect(extractText(cells, 10, { top: 0, left: 8, bottom: 5, right: 40 })).toBe('IJ');
  });
});

describe('extractText via wordAt: the real double-click-to-copy path', () => {
  /**
   * The same row as `@tn3270/frontend`'s `wordSelect.test.ts`: unprotected LABEL (attribute 0x00
   * at col 0, text cols 1-5), hidden SECRET (attribute 0x0c at col 7, text cols 8-13), unprotected
   * OPEN (attribute 0x00 at col 20, text cols 21-24). Built with core's real `Screen`, not the
   * hand-built `grid()` fixture above, so the cells carry a genuine `Screen`-derived field and
   * `hidden` the way `resolve()` actually computes it.
   *
   * This pins `extractText`'s redaction over a real `wordAt` rectangle. It does NOT pin `wordAt`'s
   * own hidden check -- that one is pinned in `frontend/test/wordSelect.test.ts` -- since
   * `extractText` would hide this field without it.
   */
  function labelSecretOpen(): ResolvedCell[] {
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(0, 0x00);
    [...cp037.encode('LABEL')].forEach((b, i) => { s.setChar(1 + i, b); });
    s.setFieldAttribute(7, 0x0c);
    [...cp037.encode('SECRET')].forEach((b, i) => { s.setChar(8 + i, b); });
    s.setFieldAttribute(20, 0x00);
    [...cp037.encode('OPEN')].forEach((b, i) => { s.setChar(21 + i, b); });
    return resolve(s.snapshot(), {});
  }

  it('a double-click inside a hidden field copies nothing, end to end', () => {
    const cells = labelSecretOpen();
    expect(extractText(cells, 80, wordAt(cells, 80, 0, 10))).toBe('');
  });
});

describe('extendRect (x3270 start-extend, rectangular, x3270/select.c:542-583)', () => {
  const r = { top: 5, left: 10, bottom: 8, right: 20 };
  it('moves the top when the pointer is above it, and the bottom when below', () => {
    // col 10 is ON the left edge (<=), so the column axis is a no-op here: this isolates the
    // row behaviour. (The draft of this test used col 15, a column TIE -- see the next `it` --
    // which also moves `left`, and so was not actually isolating anything.)
    expect(extendRect(r, { row: 2, col: 10 }, { row: 0, col: 0 })).toEqual({ ...r, top: 2 });
    expect(extendRect(r, { row: 12, col: 10 }, { row: 0, col: 0 })).toEqual({ ...r, bottom: 12 });
  });
  it('moves the nearer edge for a pointer inside, the top or left on a tie', () => {
    expect(extendRect(r, { row: 7, col: 15 }, { row: 0, col: 0 })).toEqual({ ...r, bottom: 7, left: 15 });
    // row 6: 6-5=1 < 8-6=2, nearer the top; col 15: 15-10=5 = 20-15=5, a tie, so the left moves
    expect(extendRect(r, { row: 6, col: 15 }, { row: 0, col: 0 })).toEqual({ top: 6, left: 15, bottom: 8, right: 20 });
  });
  it('moves the right edge for a column strictly inside and nearer the right', () => {
    // col 18: 18-10=8 > 20-18=2, nearer the right. row 5 is ON the top edge (<=), a no-op.
    expect(extendRect(r, { row: 5, col: 18 }, { row: 0, col: 0 })).toEqual({ ...r, right: 18 });
  });
  it('a pointer on an edge moves that edge onto itself', () => {
    expect(extendRect(r, { row: 5, col: 20 }, { row: 0, col: 0 })).toEqual(r);
  });
  it('a pointer on a 1x1 rectangle moves nothing, on either axis', () => {
    const one = { top: 5, left: 10, bottom: 5, right: 10 };
    expect(extendRect(one, { row: 5, col: 10 }, { row: 0, col: 0 })).toEqual(one);
  });
  it('with no selection, starts from the cursor cell', () => {
    expect(extendRect(null, { row: 3, col: 4 }, { row: 10, col: 40 }))
      .toEqual({ top: 3, left: 4, bottom: 10, right: 40 });
  });
});

describe('growRect (x3270 KybdSelect, x3270/select.c:1109-1187)', () => {
  const r = { top: 5, left: 10, bottom: 8, right: 20 };
  it('grows one cell in each direction', () => {
    expect(growRect(r, 'up', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, top: 4 });
    expect(growRect(r, 'down', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, bottom: 9 });
    expect(growRect(r, 'left', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, left: 9 });
    expect(growRect(r, 'right', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, right: 21 });
  });
  it('changes nothing at a screen edge', () => {
    const edge = { top: 0, left: 0, bottom: 23, right: 79 };
    for (const d of ['up', 'down', 'left', 'right'] as const) {
      expect(growRect(edge, d, { row: 0, col: 0 }, 24, 80)).toEqual(edge);
    }
  });
  it('changes nothing on a 1-row screen, up and down both being at the edge', () => {
    const row0 = { top: 0, left: 5, bottom: 0, right: 5 };
    expect(growRect(row0, 'up', { row: 0, col: 5 }, 1, 80)).toEqual(row0);
    expect(growRect(row0, 'down', { row: 0, col: 5 }, 1, 80)).toEqual(row0);
  });
  it('with no selection, starts from the cursor', () => {
    expect(growRect(null, 'right', { row: 3, col: 4 }, 24, 80)).toEqual({ top: 3, left: 4, bottom: 3, right: 5 });
  });
  it('with no selection at the corresponding edge, selects nothing, as x3270 returns', () => {
    // All four directions: x3270's KybdSelect returns before grab_sel() when the edge it would
    // grow past is the screen edge, so a fresh, edge-sitting cursor selects nothing at all.
    expect(growRect(null, 'up', { row: 0, col: 4 }, 24, 80)).toBeNull();
    expect(growRect(null, 'down', { row: 23, col: 4 }, 24, 80)).toBeNull();
    expect(growRect(null, 'left', { row: 3, col: 0 }, 24, 80)).toBeNull();
    expect(growRect(null, 'right', { row: 3, col: 79 }, 24, 80)).toBeNull();
  });
});

describe('growRect and extendRect do not mutate their input', () => {
  /**
   * A reviewer's version of `growRect` once mutated `base` in place and returned it, and every
   * existing test still passed: "grows one cell in each direction" built one `const r` and wrote
   * its expectations as `{ ...r, top: 4 }`, which reads `r.top` at assertion time -- AFTER the
   * mutation -- so the spread silently picked up the already-mutated value instead of catching
   * it. `Object.freeze` turns an in-place write into a thrown `TypeError` under this file's
   * strict-mode ESM, which fails the test outright; the snapshot-and-compare below also catches
   * it even if that assumption about strictness is ever wrong, since a shallow copy taken BEFORE
   * the call can't have been touched by anything that happens during it.
   */
  const frozenRect = (rect: CellRect) => Object.freeze({ ...rect });

  it('growRect leaves its input rect unchanged, in all four directions', () => {
    for (const d of ['up', 'down', 'left', 'right'] as const) {
      const r = frozenRect({ top: 5, left: 10, bottom: 8, right: 20 });
      const before = { ...r };
      growRect(r, d, { row: 0, col: 0 }, 24, 80);
      expect(r).toEqual(before);
    }
  });

  it('extendRect leaves its input rect unchanged', () => {
    const r = frozenRect({ top: 5, left: 10, bottom: 8, right: 20 });
    const before = { ...r };
    extendRect(r, { row: 7, col: 15 }, { row: 0, col: 0 });
    expect(r).toEqual(before);
  });
});

describe('allRect', () => {
  it('is the whole screen', () => {
    expect(allRect(24, 80)).toEqual({ top: 0, left: 0, bottom: 23, right: 79 });
  });
});
