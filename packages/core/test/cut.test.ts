import { describe, it, expect, vi } from 'vitest';
import {
  Session, TYPEAHEAD_DRAIN_MS, type Connection, type SessionOptions,
} from '../src/session.js';
import {
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, SnaCmd, Order, AID, FA,
} from '../src/constants.js';
import { KeyboardState } from '../src/oia.js';

/**
 * `Session.cut`: the core blanking half of x3270's Cut (x3270/select.c:1044-1104).
 *
 * Copied from `lightpen.test.ts`'s `FakeConnection`/`newSession`, per the repo's convention of
 * not exporting test helpers.
 */
class FakeConnection implements Connection {
  sent: number[] = [];
  closed = false;
  onData: ((b: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((e: Error) => void) | undefined;

  write(b: Uint8Array): void { this.sent.push(...b); }
  close(): void { this.closed = true; this.onClose?.(); }

  /** Test helper: pretend the host sent these bytes. */
  host(...bytes: number[]): void { this.onData?.(Uint8Array.from(bytes)); }

  /** Negotiate into 3270 mode the way a real host does. */
  negotiate(): void {
    this.host(T.IAC, T.DO, O.TERMINAL_TYPE);
    this.host(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE);
    this.host(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
    this.host(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
    this.sent = [];
  }
}

function newSession(opts: Partial<SessionOptions> = {}) {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn, ...opts });
  return { session, conn };
}

const PROT = FA.PROTECT;
const UNPROT = 0x00;

/**
 * Row 0 of a 24x80 screen: SF protected at 0, "NOW" at 1-3, SF unprotected at 4, "ABCDEF" at
 * 5-10, SF protected at 11. cp037 bytes, hard-coded: N=0xd5 O=0xd6 W=0xe6, A..F = 0xc1..0xc6.
 */
async function cutScreen() {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  conn.host(
    SnaCmd.EW, 0xc3,
    Order.SF, PROT, 0xd5, 0xd6, 0xe6,
    Order.SF, UNPROT, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6,
    Order.SF, PROT,
    T.IAC, T.EOR,
  );
  conn.sent = [];
  const alarms: number[] = [];
  session.on('alarm', () => { alarms.push(1); });
  return { session, conn, alarms };
}

describe('Session.cut', () => {
  it('blanks the unprotected cells in the rectangle and sets their MDT', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 1, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    for (let a = 5; a <= 10; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('leaves protected cells and field attributes alone', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 0, bottom: 0, right: 11 });
    expect([1, 2, 3].map((a) => session.screen.cellAt(a).ebcdic)).toEqual([0xd5, 0xd6, 0xe6]);
    expect(session.screen.isFieldAttribute(0)).toBe(true);
    expect(session.screen.isFieldAttribute(4)).toBe(true);
    expect(session.screen.isFieldAttribute(11)).toBe(true);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
  });

  it('sets MDT even when every cut cell was already blank, as x3270 does', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    session.screen.clearMDT(4);
    const r = session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('does not move the cursor', async () => {
    const { session } = await cutScreen();
    const cursor = session.screen.cursor;
    session.cut({ top: 0, left: 1, bottom: 0, right: 10 });
    expect(session.screen.cursor).toBe(cursor);
  });

  it('respects the left bound: unprotected cells on both sides of the rectangle survive', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 6, bottom: 0, right: 9 });
    expect(r).toEqual({ kind: 'cut', blanked: 4 });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1); // just left of the rectangle, untouched
    expect(session.screen.cellAt(10).ebcdic).toBe(0xc6); // just right of it, untouched
    for (let a = 6; a <= 9; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
  });

  it('blanks protected cells in NVT mode, as x3270 tests IN_NVT rather than the field', async () => {
    // NVT mode does not mean an unformatted screen: the fixture's protected "NOW" field is
    // still formatted and still there, the way a real host's leftover screen would be.
    const { session, conn } = await cutScreen();
    conn.host(T.IAC, T.WONT, O.BINARY, T.IAC, T.DONT, O.BINARY);
    conn.host(0x41, 0x42); // a data byte outside 3270 mode is what flips IN_NVT on
    expect(session.isNvtMode()).toBe(true);
    expect(session.is3270Mode()).toBe(false);
    expect(session.screen.isFormatted()).toBe(true);

    const r = session.cut({ top: 0, left: 1, bottom: 0, right: 3 });
    expect(r).toEqual({ kind: 'cut', blanked: 3 });
    for (let a = 1; a <= 3; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.fieldAt(1)!.modified).toBe(true);
  });

  it('clips a rectangle that runs off the bottom and right of the screen', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 5, bottom: 99, right: 999 });
    // Clipped to bottom:23, right:79. Only row 0's cols 5-10 are unprotected; everything else
    // the clipped rectangle reaches (row 0's cols 11-79, and all of rows 1-23) belongs to the
    // trailing protected field and must survive.
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    for (let a = 5; a <= 10; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.cellAt(1).ebcdic).toBe(0xd5);
    expect(session.screen.cellAt(12).ebcdic).toBe(0x00); // row 0, past the trailing protected SF
    expect(session.screen.cellAt(100).ebcdic).toBe(0x00); // row 1, inside the same protected field
  });

  it('clips a rectangle whose top and left run off the screen on the negative side', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: -3, left: -5, bottom: 0, right: 10 });
    // Clipped to top:0, left:0. Cols 0-3 and col 4 belong to the protected field and its own
    // attribute; only cols 5-10 are unprotected.
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    for (let a = 5; a <= 10; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.cellAt(1).ebcdic).toBe(0xd5);
  });

  it('refuses while the keyboard is inhibited, changes nothing and sounds the alarm', async () => {
    const { session, alarms } = await cutScreen();
    session.oia.inhibit(KeyboardState.SystemWait);
    expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
      .toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
    expect(alarms).toEqual([1]);
  });

  it('refuses during a file transfer', async () => {
    const { session, alarms } = await cutScreen();
    session.transferring = true;
    expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
      .toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
    expect(alarms).toEqual([1]);
  });

  it('refuses with pending type-ahead', async () => {
    vi.useFakeTimers();
    try {
      const { session, conn, alarms } = await cutScreen();
      session.keyboard.moveCursor(5);
      session.sendAID(AID.ENTER); // locks the keyboard
      expect(session.run({ kind: 'cursorSelect' })).toBe('queued'); // parks a typeahead entry
      conn.host(SnaCmd.W, 0x02, T.IAC, T.EOR); // WCC keyboard-restore
      expect(session.oia.isInhibited()).toBe(false); // unlocked, but the queue still waits to drain

      expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
        .toEqual({ kind: 'refused', reason: 'keyboard locked' });
      expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
      // Only cut's own alarm: the queued cursorSelect has not run yet, so it has sounded none.
      expect(alarms).toEqual([1]);
    } finally {
      vi.advanceTimersByTime(TYPEAHEAD_DRAIN_MS);
      vi.useRealTimers();
    }
  });

  it('refuses when not connected, without the alarm', () => {
    const { session } = newSession();
    const alarms: number[] = [];
    session.on('alarm', () => { alarms.push(1); });
    expect(session.cut({ top: 0, left: 0, bottom: 0, right: 0 }))
      .toEqual({ kind: 'refused', reason: 'not connected' });
    expect(alarms).toEqual([]);
  });

  it('blanks every selected cell of an unformatted screen', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(SnaCmd.EW, 0xc3, 0xc1, 0xc2, T.IAC, T.EOR);
    conn.sent = [];
    expect(session.screen.isFormatted()).toBe(false);
    const r = session.cut({ top: 0, left: 0, bottom: 0, right: 1 });
    expect(r).toEqual({ kind: 'cut', blanked: 2 });
    expect(session.screen.cellAt(0).ebcdic).toBe(0x40);
    expect(session.screen.cellAt(1).ebcdic).toBe(0x40);
  });

  it('bounds a 2-row rectangle by row and column, not as a flat address range', async () => {
    // One unprotected field spanning row 0 (cols 1-79) and the start of row 1 (cols 0-69),
    // filled uniformly with 0xc1, closed by a protected SF at row 1 col 70 (address 150). A
    // rectangle confined to rows 0-1, cols 30-40 sits entirely inside this one field, so only
    // the RECTANGLE'S SHAPE -- never the field's protection -- can be what spares the cells
    // around it, including the two addresses a flat sweep from (0,30) to (1,40) would wrongly
    // reach: row 0's col 79 (address 79) and row 1's col 0 (address 80), both well inside that
    // linear range yet outside the rectangle on both axes.
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(
      SnaCmd.EW, 0xc3,
      Order.SF, UNPROT,
      ...new Array(149).fill(0xc1),
      Order.SF, PROT,
      T.IAC, T.EOR,
    );
    conn.sent = [];

    const r = session.cut({ top: 0, left: 30, bottom: 1, right: 40 });
    expect(r).toEqual({ kind: 'cut', blanked: 22 });
    for (let col = 30; col <= 40; col++) {
      expect(session.screen.cellAt(col).ebcdic).toBe(0x40); // row 0
      expect(session.screen.cellAt(80 + col).ebcdic).toBe(0x40); // row 1
    }
    // Just outside the rectangle on each row, left and right -- still inside the field.
    expect(session.screen.cellAt(29).ebcdic).toBe(0xc1);
    expect(session.screen.cellAt(41).ebcdic).toBe(0xc1);
    expect(session.screen.cellAt(80 + 29).ebcdic).toBe(0xc1);
    expect(session.screen.cellAt(80 + 41).ebcdic).toBe(0xc1);
    // Between the rows' ends: row 0's tail past `right`, and row 1's head before `left`.
    expect(session.screen.cellAt(79).ebcdic).toBe(0xc1); // row 0, col 79
    expect(session.screen.cellAt(80).ebcdic).toBe(0xc1); // row 1, col 0
  });
});
