import type { ResolvedCell } from '@tn3270/core';
import { charClassOf, DEFAULT_CHAR_CLASS, type CharClasses } from './charClass.js';

/**
 * An inclusive rectangle of cells, structurally the same shape as canvas's `CellRect` and what
 * its `extractText` consumes (`@tn3270/canvas/src/selection.ts`). NOT exported and NOT imported
 * from canvas: canvas depends on frontend (`keymap.ts:135`), so frontend importing canvas's type
 * would invert that edge and create a cycle. A caller across that boundary relies on the two
 * being duck-typed compatible, the way `keymap.ts`'s inline rect literal already does.
 */
interface WordRect { readonly top: number; readonly left: number; readonly bottom: number; readonly right: number }

/**
 * x3270's `select_word_x` (x3270/select.c:332-421) without its URL pass (selectUrl, piece C):
 * from (row, col), left and right while the class is unchanged, never past the row's ends (x3270
 * crosses a row only on GR_WRAP, which is NVT-only).
 *
 * A HIDDEN CELL READS AS A SPACE, as x3270's FA_IS_ZERO branch does. `ResolvedCell.text` is the
 * real character there, so the `cell.hidden` test in `classAt` below is what keeps a double-click
 * from showing where a password ends. The field attribute cell is already a space in `text`
 * (class 32, like x3270's `ec` 0).
 *
 * PRECONDITION: `0 <= row < rows`. The caller must bounds-check the row itself --
 * `resolveClick` (`frontend/src/click.ts`) checks the row against the current screen before
 * calling this. `col` has no such precondition -- a click or a drag can land past either edge of
 * a row -- so it is clamped into `[0, cols - 1]` below.
 */
export function wordAt(
  cells: readonly Pick<ResolvedCell, 'text' | 'hidden'>[], cols: number, row: number, col: number,
  classes: CharClasses = DEFAULT_CHAR_CLASS,
): WordRect {
  const c0 = Math.min(Math.max(col, 0), cols - 1);
  const classAt = (c: number): number => {
    const cell = cells[row * cols + c];
    const ch = cell === undefined || cell.hidden ? ' ' : cell.text;
    return charClassOf(ch.codePointAt(0) ?? 0x20, classes);
  };
  const want = classAt(c0);
  let left = c0;
  while (left > 0 && classAt(left - 1) === want) left--;
  let right = c0;
  while (right < cols - 1 && classAt(right + 1) === want) right++;
  return { top: row, left, bottom: row, right };
}

/** x3270's `select_line` (select.c:434-441): the whole row. */
export function lineAt(cols: number, row: number): WordRect {
  return { top: row, left: 0, bottom: row, right: cols - 1 };
}

/**
 * The text of a one-row rectangle (as `wordAt` always returns), left to right. A HIDDEN CELL
 * READS AS A SPACE, the same rule `wordAt`'s own `classAt` applies above -- grab_sel's URL check
 * (x3270/select.c:1828-1831) runs on the same `select_buf` its ordinary copy would build, so this
 * must not show a password-field character that `wordAt`'s class walk never saw either.
 */
export function wordText(cells: readonly Pick<ResolvedCell, 'text' | 'hidden'>[], cols: number, rect: WordRect): string {
  let out = '';
  for (let c = rect.left; c <= rect.right; c++) {
    const cell = cells[rect.top * cols + c];
    out += cell === undefined || cell.hidden ? ' ' : cell.text;
  }
  return out;
}
