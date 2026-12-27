import { describe, it, expect } from 'vitest';
import { Screen, cp037, resolve } from '@tn3270/core';
import { wordAt, lineAt, wordText } from '../src/wordSelect.js';
import { parseCharClass } from '../src/charClass.js';

/** A 24x80 screen; `row0` is written from address 1 after a field attribute at 0. */
function screen(row0: string, attr = 0x00): { cells: ReturnType<typeof resolve>; cols: number } {
  const s = new Screen({ rows: 24, cols: 80 });
  s.setFieldAttribute(0, attr);
  [...cp037.encode(row0)].forEach((b, i) => { s.setChar(1 + i, b); });
  return { cells: resolve(s.snapshot(), {}), cols: 80 };
}

/**
 * A 24x80 screen with three fields on row 0, so the hidden field is bounded by visible text on
 * BOTH sides: unprotected LABEL (attribute 0x00 at col 0, text cols 1-5), hidden SECRET
 * (attribute 0x0c at col 7, text cols 8-13), and unprotected OPEN (attribute 0x00 at col 20, text
 * cols 21-24). The "reads a HIDDEN field as blanks" test below covers a field spanning the whole
 * buffer, which can't show whether the guard also holds with real neighbours on both sides.
 */
function labelSecretOpen(): { cells: ReturnType<typeof resolve>; cols: number } {
  const s = new Screen({ rows: 24, cols: 80 });
  s.setFieldAttribute(0, 0x00);
  [...cp037.encode('LABEL')].forEach((b, i) => { s.setChar(1 + i, b); });
  s.setFieldAttribute(7, 0x0c);
  [...cp037.encode('SECRET')].forEach((b, i) => { s.setChar(8 + i, b); });
  s.setFieldAttribute(20, 0x00);
  [...cp037.encode('OPEN')].forEach((b, i) => { s.setChar(21 + i, b); });
  return { cells: resolve(s.snapshot(), {}), cols: 80 };
}

describe('wordAt', () => {
  it('selects the run of same-class characters around the cell, on one row', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    // col 3 is inside OPTION (cols 1-6)
    expect(wordAt(cells, cols, 0, 3)).toEqual({ top: 0, left: 1, bottom: 0, right: 6 });
  });
  it('stops at a punctuation class change: === is one word, > is another', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    expect(wordAt(cells, cols, 0, 8)).toEqual({ top: 0, left: 8, bottom: 0, right: 10 });
    expect(wordAt(cells, cols, 0, 11)).toEqual({ top: 0, left: 11, bottom: 0, right: 11 });
  });
  it('selects a run of blanks when the click is on a blank, and stops at the row\'s end', () => {
    const { cells, cols } = screen('AB');
    expect(wordAt(cells, cols, 0, 40)).toEqual({ top: 0, left: 3, bottom: 0, right: 79 });
  });
  it('does not run onto the next row', () => {
    const { cells, cols } = screen('X'.repeat(79));
    expect(wordAt(cells, cols, 0, 5)).toEqual({ top: 0, left: 1, bottom: 0, right: 79 });
  });
  it('treats the field attribute cell as a blank (class 32), so a word stops at it', () => {
    const { cells, cols } = screen('WORD');
    expect(wordAt(cells, cols, 0, 2)).toEqual({ top: 0, left: 1, bottom: 0, right: 4 });
  });
  it('reads a HIDDEN field as blanks: a double-click there reveals neither text nor its end', () => {
    const { cells, cols } = screen('SECRET', 0x0c);
    expect(cells[1]!.hidden).toBe(true);
    // Every cell of the row is blank-class, so the word is the whole row.
    expect(wordAt(cells, cols, 0, 3)).toEqual({ top: 0, left: 0, bottom: 0, right: 79 });
  });
  it('a hidden field bounded by visible text on both sides leaks neither its start nor its length', () => {
    const { cells, cols } = labelSecretOpen();
    expect(cells[7]!.hidden).toBe(true); // SECRET's own field-attribute cell
    expect(cells[10]!.hidden).toBe(true); // inside SECRET's text
    // LABEL (cols 1-5, class 48) is bounded left by col 0 (LABEL's own field-attribute cell,
    // always ' ', class 32) and right by col 6 (an unwritten cell of LABEL's own field -- null,
    // so ' ', class 32, and NOT hidden: LABEL's field attribute is 0x00). Neither neighbour is
    // class 48, so the word is exactly cols 1-5.
    expect(wordAt(cells, cols, 0, 3)).toEqual({ top: 0, left: 1, bottom: 0, right: 5 });
    // From col 10 (inside SECRET), x3270's algorithm walks left and right while the class stays
    // 32 (blank): every cell from col 6 to col 20 is forced to a space, either by `hidden`
    // (SECRET's own text and its field-attribute cell), by being an unwritten null cell, or by
    // being a field-attribute cell (LABEL's and OPEN's own, which always read as ' '). The walk
    // stops only at col 5 ('L', class 48) and col 21 ('O', class 48). So nothing about where
    // SECRET starts or how long it is shows up in the rectangle's bounds.
    expect(wordAt(cells, cols, 0, 10)).toEqual({ top: 0, left: 6, bottom: 0, right: 20 });
  });
  it('applies a -cc table: with . in the word class, 3.4 is one word', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    // Columns: O=1 .. N=6, space 7, === 8-10, > 11, space 12, 3=13, .=14, 4=15.
    expect(wordAt(cells, cols, 0, 13)).toEqual({ top: 0, left: 13, bottom: 0, right: 13 });
    expect(wordAt(cells, cols, 0, 13, parseCharClass('46:48'))).toEqual({ top: 0, left: 13, bottom: 0, right: 15 });
  });
  it('clamps col below the row (col < 0) to column 0', () => {
    const { cells, cols } = screen('AB');
    // Column 0 is the field-attribute cell (class 32); its only neighbour, col 1 ('A'), is class
    // 48, so the clamped word is the single cell at column 0.
    expect(wordAt(cells, cols, 0, -1)).toEqual({ top: 0, left: 0, bottom: 0, right: 0 });
  });
  it('clamps col past the row (col >= cols) to the last column', () => {
    const { cells, cols } = screen('AB');
    // Column cols (80) clamps to column 79, a blank; the run of blanks reaches back to column 3
    // (column 2 is 'B', class 48) and forward to the row's own end.
    expect(wordAt(cells, cols, 0, cols)).toEqual({ top: 0, left: 3, bottom: 0, right: 79 });
  });
});

describe('lineAt', () => {
  it('is the whole row', () => {
    expect(lineAt(80, 5)).toEqual({ top: 5, left: 0, bottom: 5, right: 79 });
  });
});

describe('wordText', () => {
  it('reads a rect\'s row left to right', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    expect(wordText(cells, cols, { top: 0, left: 1, bottom: 0, right: 6 })).toBe('OPTION');
  });
  it('reads a HIDDEN cell as a space, the same rule wordAt\'s own walk uses', () => {
    const { cells, cols } = screen('SECRET', 0x0c);
    expect(cells[1]!.hidden).toBe(true);
    expect(wordText(cells, cols, { top: 0, left: 1, bottom: 0, right: 6 })).toBe(' '.repeat(6));
  });
});
