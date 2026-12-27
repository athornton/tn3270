/**
 * Rectangular selection geometry, pure and renderer-agnostic.
 *
 * ## WHY RECTANGULAR AND NOT LINEAR
 *
 * A 3270 panel is COLUMNAR -- datasets, LRECLs and option lists sit in columns, and the common
 * want is one column of a list without the labels either side of it. Linear selection on a fixed
 * grid also has a question with no good answer: whether to include the trailing spaces at the end
 * of each row. x3270 selects rectangularly by default on a 3270 screen.
 *
 * ## THIS FILE IS REACHED BY THE RENDERER, SO IT MUST STAY VALUE-IMPORT-FREE OF WORKSPACE PACKAGES
 *
 * `renderer.ts` imports `normalizeRect` and `movedPastThreshold`, and a browser cannot resolve a bare
 * specifier like `@tn3270/core` -- the window goes BLANK WITH NO ERROR, which
 * `renderer-imports.test.ts` exists to catch. The `ResolvedCell` import below is therefore an
 * `import type`, which erases at compile time; `extractText` itself runs in MAIN, never in the
 * renderer. Do not add a value import to this file.
 */

import type { ResolvedCell } from '@tn3270/core';

/** A cell address in screen coordinates. Row and column are 0-based. */
export interface CellAddr {
  readonly row: number;
  readonly col: number;
}

/** An inclusive rectangle of cells. */
export interface CellRect {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

/**
 * Two cell addresses into an inclusive rectangle.
 *
 * Normalizing is what makes all four drag directions behave identically: an up-left drag selects
 * exactly what the equivalent down-right drag does.
 */
export function normalizeRect(anchor: CellAddr, focus: CellAddr): CellRect {
  return {
    top: Math.min(anchor.row, focus.row),
    left: Math.min(anchor.col, focus.col),
    bottom: Math.max(anchor.row, focus.row),
    right: Math.max(anchor.col, focus.col),
  };
}

/**
 * How far, in CSS pixels on EITHER axis, the pointer must move from the press before a press is a
 * drag. Chromium's own drag threshold off macOS (`kDragThresholdX/Y` in Blink's
 * `mouse_event_manager.cc`: 4, and 3 on macOS), so a press here turns into a selection at about the
 * distance a press on ordinary page text starts one.
 */
export const DRAG_THRESHOLD_PX = 4;

/**
 * Has the pointer moved far enough from the press to make it a DRAG rather than a click?
 *
 * ## CLICK OR DRAG IS DECIDED BY MOVEMENT, NOT BY THE RECTANGLE'S SIZE
 *
 * The rule this replaced, `isEmptyRect` (2026-10-05 to 2026-11-03), called every 1x1 rectangle a
 * click, so that a stray click -- including the clicks that place the cursor -- would not arm a
 * one-character copy. It did that, and it ALSO made a single character impossible to select: the
 * minimum selection was two cells, found by the user in Firefox and Safari on 2026-11-03. Movement
 * keeps the first property and drops the second: a click with ordinary jitter stays under the
 * threshold and selects nothing, and a drag that starts and ends on one character selects it.
 *
 * PER AXIS AND `>=`, exactly as Blink's `DragThresholdExceeded` measures it, rather than a
 * Euclidean distance: the point is to agree with what the browser itself calls a drag.
 *
 * The two points must be in the SAME coordinate space; `renderer.ts` uses `clientX`/`clientY` for
 * both, and says why.
 */
export function movedPastThreshold(
  press: { readonly x: number; readonly y: number },
  now: { readonly x: number; readonly y: number },
): boolean {
  return Math.abs(now.x - press.x) >= DRAG_THRESHOLD_PX
    || Math.abs(now.y - press.y) >= DRAG_THRESHOLD_PX;
}

/** One axis of x3270's rectangular start-extend: the nearer end moves, the low end on a tie. */
function extendAxis(lo: number, hi: number, n: number): [number, number] {
  if (n <= lo) return [n, hi];
  if (n >= hi) return [lo, n];
  return n - lo > hi - n ? [lo, n] : [n, hi];
}

/**
 * x3270's start-extend when selecting by rectangles (x3270/select.c:542-583), each axis on its
 * own. With no selection the rectangle starts as the cursor's cell: x3270 extends whatever stale
 * range it last held, which we have no equivalent of (a deliberate departure).
 */
export function extendRect(rect: CellRect | null, cell: CellAddr, cursor: CellAddr): CellRect {
  const base = rect ?? { top: cursor.row, left: cursor.col, bottom: cursor.row, right: cursor.col };
  const [top, bottom] = extendAxis(base.top, base.bottom, cell.row);
  const [left, right] = extendAxis(base.left, base.right, cell.col);
  return { top, left, bottom, right };
}

/** A direction for `growRect`, matching x3270's `KybdSelect` action argument. */
export type GrowDirection = 'up' | 'down' | 'left' | 'right';

/**
 * x3270's KybdSelect (x3270/select.c:1109-1187): one cell in `dir`, starting from the cursor when
 * nothing is selected. At a screen edge nothing changes -- and with nothing selected, nothing is
 * selected, as x3270 returns before grabbing.
 *
 * x3270 works in LINEAR addresses, `x_start` <= `x_end`, and moves Up/Left on `x_start` and
 * Down/Right on `x_end`: `x_start -= COLS` (a row, same column), checked against `x_start`'s own
 * row/column being 0; `x_end += COLS`, checked against `x_end`'s row being `ROWS-1`; `x_start--`
 * / `x_end++`, checked against column 0 / `COLS-1`. Because start-extend always keeps its upper
 * left corner's linear address <= its lower right corner's, `x_start` IS the rectangle's top-left
 * corner and `x_end` IS its bottom-right corner, so this translates directly: Up/Down move
 * `top`/`bottom`, Left/Right move `left`/`right`, each guarded by that same corner's edge.
 */
export function growRect(
  rect: CellRect | null, dir: GrowDirection, cursor: CellAddr, rows: number, cols: number,
): CellRect | null {
  const base = rect ?? { top: cursor.row, left: cursor.col, bottom: cursor.row, right: cursor.col };
  const atEdge = (dir === 'up' && base.top === 0) || (dir === 'down' && base.bottom === rows - 1)
    || (dir === 'left' && base.left === 0) || (dir === 'right' && base.right === cols - 1);
  if (atEdge) return rect;
  switch (dir) {
    case 'up': return { ...base, top: base.top - 1 };
    case 'down': return { ...base, bottom: base.bottom + 1 };
    case 'left': return { ...base, left: base.left - 1 };
    case 'right': return { ...base, right: base.right + 1 };
  }
}

/** x3270's SelectAll (x3270/select.c:1201-1211): addresses 0 to ROWS*COLS-1. */
export function allRect(rows: number, cols: number): CellRect {
  return { top: 0, left: 0, bottom: rows - 1, right: cols - 1 };
}

/**
 * Clipboard text for a rectangle, from the RESOLVED cells.
 *
 * ## WHY THIS TAKES `ResolvedCell[]` AND NOT A `DrawList`
 *
 * A draw list has no characters. `DrawCell` is `{x, y, glyph, ...}` and `glyph` is a CG-order atlas
 * column (`drawlist.ts:111-121`), so text cannot be recovered from it -- reversing those indices
 * would be a second, drifting copy of `cg.ts`'s mapping. `ResolvedCell` is where `text` lives, and
 * `main.ts` already computes it every frame for the draw list.
 *
 * ## `hidden` IS HONORED HERE AND THAT IS NOT OPTIONAL
 *
 * `ResolvedCell.text` is still the real character when `hidden` is set -- core leaves redaction to
 * the consumer precisely because only the consumer knows what to substitute. A hidden cell yields a
 * SPACE, the same substitution `drawlist.ts:114` makes when drawing. Omitting this check puts a
 * password on the clipboard.
 *
 * Trailing whitespace is trimmed PER LINE, which is what makes a copied column paste usefully;
 * interior spaces are kept, because they carry a panel's alignment.
 */
export function extractText(
  cells: readonly ResolvedCell[], cols: number, rect: CellRect,
): string {
  const rows = Math.ceil(cells.length / cols);
  // CLAMPED, so a rectangle running off the grid yields short lines rather than reading
  // `undefined` out of the array and stringifying it.
  const top = Math.max(0, rect.top);
  const bottom = Math.min(rows - 1, rect.bottom);
  const left = Math.max(0, rect.left);
  const right = Math.min(cols - 1, rect.right);

  const lines: string[] = [];
  for (let row = top; row <= bottom; row++) {
    let line = '';
    for (let col = left; col <= right; col++) {
      const cell = cells[row * cols + col];
      if (cell === undefined) continue;
      line += cell.hidden ? ' ' : cell.text;
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}
