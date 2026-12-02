import { describe, it, expect } from 'vitest';
import { Screen } from '../src/screen.js';
import { Keyboard } from '../src/keyboard.js';
import { Oia } from '../src/oia.js';
import { parseRecord } from '../src/stream/parse.js';
import { execute } from '../src/stream/execute.js';
import { buildReadBuffer, buildReadModified } from '../src/inbound.js';
import { resolve } from '../src/render.js';
import { geToUnicode } from '../src/apl.js';
import { bracket } from '../src/codepage.js';
import { SnaCmd, Order, FA, AID, XA_3270 } from '../src/constants.js';

/**
 * GE cells (plan Task 10b, spec Amendment item 9). x3270 keeps a Graphic Escape character as its
 * byte plus the CS_GE bit of the cell's `cs`; we keep it as the byte plus `Cell.ge`. Each test
 * names the x3270 line it mirrors. Every expected value is hand-worked: the bytes from the 3270
 * data stream, the text from x3270's `apl2uc` (Common/unicode.c:297-330).
 */

/** Parse and execute one record against a screen. */
function run(s: Screen, ...bytes: number[]): void {
  execute(s, parseRecord(Uint8Array.from(bytes)));
}

/** A 12-bit buffer address for SBA/RA/EUA, valid below 4096. */
function addr(a: number): [number, number] {
  return [0xc0 | (a >> 6), 0xc0 | (a & 0x3f)];
}

/** Unprotected field at 0 (data 1-9), protected field at 10. */
function twoFields(): Screen {
  const s = new Screen();
  s.setFieldAttribute(0, 0x00);
  s.setFieldAttribute(10, FA.PROTECT);
  s.cursor = 1;
  return s;
}

const kb = (s: Screen) => new Keyboard(s, new Oia());

describe('the host marks GE cells', () => {
  it('the GE order marks its own cell and no other (ctlr.c:1738)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, 0xc1);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });

  it('RA with a GE fill marks every cell it fills (ctlr.c:1661-1662)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), Order.GE, 0xa2);
    for (let a = 0; a < 5; a++) expect(s.cellAt(a), `cell ${a}`).toEqual({ kind: 'char', ebcdic: 0xa2, ge: true });
    expect(s.cellAt(5)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('RA without GE clears the marks it overwrites (ctlr.c:1666)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), Order.GE, 0xa2);
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), 0x5c);
    for (let a = 0; a < 5; a++) expect(s.cellAt(a), `cell ${a}`).toEqual({ kind: 'char', ebcdic: 0x5c });
  });

  it('plain data over a GE cell clears its mark (ctlr.c:2140, default_cs 0)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), 0xc1);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });
});

describe('every path that replaces or erases the character clears the mark', () => {
  it('SF over a GE cell (START_FIELD, ctlr.c:1391-1394)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), Order.SF, 0x00);
    expect(s.isFieldAttribute(0)).toBe(true);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('SFE over a GE cell (ctlr.c:1883-1886)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), Order.SFE, 1, XA_3270, 0x00);
    expect(s.isFieldAttribute(0)).toBe(true);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('Erase/Write (ctlr_clear zeroes the whole struct ea, ctlr.c:2705)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.EW, 0x00);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the Erase All Unprotected command (ctlr.c:1334)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    run(s, SnaCmd.EAU);
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the EUA order (ctlr.c:1714)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(1), Order.EUA, ...addr(10));
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('a nulling PT (ctlr.c:1555-1556)', () => {
    const s = twoFields();
    s.setChar(3, 0xb0, true);
    // Data at 1, so the PT that follows nulls the rest of the field, 3 included.
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(1), 0xc1, Order.PT);
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('typing over a GE cell (key_Character, kybd.c:1376-1377, with_ge false)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).type('A');
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });

  it('Dup over a GE cell (a typed character, kybd.c:1376-1377)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).dup();
    expect(s.cellAt(1).ge).toBeUndefined();
    expect(s.cellAt(1).ebcdic).toBe(0x1c);
  });

  it('Erase Input (kybd.c:3097)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).eraseInput();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the null a delete leaves at the end of the field (kybd.c:2241)', () => {
    const s = twoFields();
    s.setChar(9, 0xb0, true);   // the field's last data cell
    s.cursor = 9;
    kb(s).deleteChar();
    expect(s.cellAt(9)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });
});

describe('paths that move or keep a character keep its mark', () => {
  it('an insert shifts the mark with its character (ins_prep, kybd.c:1134)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    const k = kb(s);
    k.setInsertMode(true);
    k.type('B');
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc2 });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0xc1 });
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
  });

  it('a delete shifts the mark with its character (do_delete, kybd.c:2230)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    s.setChar(3, 0xc3);
    kb(s).deleteChar();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0xc3 });
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('a delete on an unformatted screen shifts the mark too', () => {
    const s = new Screen();
    s.setChar(0, 0xc1);
    s.setChar(1, 0xb0, true);
    kb(s).deleteChar();
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('Erase EOF nulls the character and KEEPS the mark (kybd.c:3031, ctlr_mutable_cs false)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    kb(s).eraseEOF();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0x00, ge: true });
  });
});

describe('the snapshot carries the mark', () => {
  it('on the GE cell only, frozen, and through a structured clone', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, 0xb0);
    const snap = s.snapshot();
    expect(snap.cells[0]).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect('ge' in snap.cells[1]!).toBe(false);
    expect(Object.isFrozen(snap.cells[0])).toBe(true);
    // The GUI's renderer and the gateway never receive a snapshot today, but `ScreenSnapshot`
    // documents that one crosses IPC; a boolean survives the clone.
    expect(structuredClone(snap).cells[0]).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
  });
});

describe('a GE cell is APL text', () => {
  it('geToUnicode follows apl2uc, with the underscored letters folded to plain ones', () => {
    expect(geToUnicode(0xb0)).toBe('⍺');   // alpha
    expect(geToUnicode(0xb3)).toBe('⍴');   // rho
    expect(geToUnicode(0xc5)).toBe('┌');   // upper-left corner
    expect(geToUnicode(0xa2)).toBe('─');   // horizontal bar
    expect(geToUnicode(0x85)).toBe('│');   // vertical bar
    expect(geToUnicode(0x41)).toBe('A');        // underscored A, apl_to_unicode's undera fold
    expect(geToUnicode(0x69)).toBe('Z');        // the fold's last letter
    expect(geToUnicode(0x40)).toBe(' ');
    expect(geToUnicode(0x4a)).toBe(' ');        // no translation: a space, as s3270's Ascii()
    expect(geToUnicode(0x00)).toBe(' ');
    // 114 apl2uc entries plus the 26 folded letters, less 0x40, whose translation IS a space.
    const translated = Array.from({ length: 256 }, (_, b) => geToUnicode(b)).filter((t) => t !== ' ');
    expect(translated).toHaveLength(139);
  });

  it('rowText decodes a GE cell as APL and a plain cell with the same byte as the code page', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, Order.GE, 0xb3, 0xb0);
    expect(s.rowText(1).slice(0, 3)).toBe('⍺⍴^');
  });

  it('resolve() gives the same text, which is what the TUI draws and copy copies', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, Order.GE, 0xb3, 0xb0);
    expect(resolve(s.snapshot()).slice(0, 3).map((c) => c.text)).toEqual(['⍺', '⍴', '^']);
  });

  it('ignores the session code page for a GE cell', () => {
    const s = new Screen({ codePage: bracket });
    s.setChar(0, 0xb0, true);
    expect(s.rowText(1)[0]).toBe('⍺');
    expect(resolve(s.snapshot())[0]!.text).toBe('⍺');
  });
});

describe('reads send a GE cell back behind a GE order', () => {
  it('Read Buffer (ctlr.c:1067-1072)', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb0);
    s.cursor = 0;
    const out = Array.from(buildReadBuffer(s, AID.ENTER));
    // AID, cursor 0, then GE b0, plain b0, and the first of the nulls.
    expect(out.slice(0, 7)).toEqual([0x7d, 0x40, 0x40, 0x08, 0xb0, 0xb0, 0x00]);
    expect(out).toHaveLength(3 + 1920 + 1);
  });

  it('Read Buffer sends a GE null as GE 00: x3270 tests the mark, not the byte', () => {
    const s = new Screen();
    s.setChar(0, 0x00, true);
    s.cursor = 0;
    const out = Array.from(buildReadBuffer(s, AID.ENTER));
    expect(out.slice(0, 6)).toEqual([0x7d, 0x40, 0x40, 0x08, 0x00, 0x00]);
    expect(out).toHaveLength(3 + 1920 + 1);
  });

  it('Read Modified, formatted (ctlr.c:844-849): a GE null is suppressed with the other nulls', () => {
    const s = new Screen();
    s.setFieldAttribute(0, 0x00);
    s.setChar(1, 0xb0, true);
    s.setChar(2, 0xc1);
    s.setChar(3, 0x00, true);
    s.setMDT(0);
    s.cursor = 4;
    // AID, cursor 4 (40 c4), SBA 1 (11 40 c1), GE b0, c1.
    expect(Array.from(buildReadModified(s, AID.ENTER, false)))
      .toEqual([0x7d, 0x40, 0xc4, 0x11, 0x40, 0xc1, 0x08, 0xb0, 0xc1]);
  });

  it('Read Modified, unformatted (ctlr.c:921-924)', () => {
    const s = new Screen();
    s.setChar(5, 0xb0, true);
    s.setChar(6, 0xc1);
    s.cursor = 0;
    expect(Array.from(buildReadModified(s, AID.ENTER, false)))
      .toEqual([0x7d, 0x40, 0x40, 0x08, 0xb0, 0xc1]);
  });
});
