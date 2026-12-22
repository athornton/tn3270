import type { ResolvedCell } from '@tn3270/core';
import { charClassOf, DEFAULT_CHAR_CLASS, type CharClasses } from './charClass.js';

/** An inclusive rectangle of cells, the shape `extractText` and the renderer use. */
export interface CellRect { top: number; left: number; bottom: number; right: number }

/**
 * x3270's `select_word_x` (x3270/select.c:332-421) without its URL pass (selectUrl, piece C):
 * from (row, col), left and right while the class is unchanged, never past the row's ends (x3270
 * crosses a row only on GR_WRAP, which is NVT-only).
 *
 * A HIDDEN CELL READS AS A SPACE, as x3270's FA_IS_ZERO branch does. `ResolvedCell.text` is the
 * real character there, so this line is what keeps a double-click from showing where a password
 * ends. The field attribute cell is already a space in `text` (class 32, like x3270's `ec` 0).
 */
export function wordAt(
  cells: readonly Pick<ResolvedCell, 'text' | 'hidden'>[], cols: number, row: number, col: number,
  classes: CharClasses = DEFAULT_CHAR_CLASS,
): CellRect {
  const classAt = (c: number): number => {
    const cell = cells[row * cols + c];
    const ch = cell === undefined || cell.hidden ? ' ' : cell.text;
    return charClassOf(ch.codePointAt(0) ?? 0x20, classes);
  };
  const want = classAt(col);
  let left = col;
  while (left > 0 && classAt(left - 1) === want) left--;
  let right = col;
  while (right < cols - 1 && classAt(right + 1) === want) right++;
  return { top: row, left, bottom: row, right };
}

/** x3270's `select_line` (select.c:434-441): the whole row. */
export function lineAt(cols: number, row: number): CellRect {
  return { top: row, left: 0, bottom: row, right: cols - 1 };
}
