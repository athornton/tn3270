import { describe, it, expect } from 'vitest';
import { Screen, cp037, resolve } from '@tn3270/core';
import { wordAt, lineAt } from '../src/wordSelect.js';
import { parseCharClass } from '../src/charClass.js';

/** A 24x80 screen; `row0` is written from address 1 after a field attribute at 0. */
function screen(row0: string, attr = 0x00): { cells: ReturnType<typeof resolve>; cols: number } {
  const s = new Screen({ rows: 24, cols: 80 });
  s.setFieldAttribute(0, attr);
  [...cp037.encode(row0)].forEach((b, i) => { s.setChar(1 + i, b); });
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
  it('applies a -cc table: with . in the word class, 3.4 is one word', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    // Columns: O=1 .. N=6, space 7, === 8-10, > 11, space 12, 3=13, .=14, 4=15.
    expect(wordAt(cells, cols, 0, 13)).toEqual({ top: 0, left: 13, bottom: 0, right: 13 });
    expect(wordAt(cells, cols, 0, 13, parseCharClass('46:48'))).toEqual({ top: 0, left: 13, bottom: 0, right: 15 });
  });
});

describe('lineAt', () => {
  it('is the whole row', () => {
    expect(lineAt(80, 5)).toEqual({ top: 5, left: 0, bottom: 5, right: 79 });
  });
});
