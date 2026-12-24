import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  Session, TYPEAHEAD_DRAIN_MS, type Connection, type SessionOptions,
} from '../src/session.js';
import {
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, SnaCmd, Order, AID, FA,
} from '../src/constants.js';
import { encodeAddress } from '../src/address.js';
import { KeyboardState } from '../src/oia.js';

/**
 * `Session.lightpenSelect`: x3270's `MouseSelect` and `lightpen_select`.
 *
 * Copied from `typeahead.test.ts`'s `FakeConnection`/`newSession` rather than imported, per
 * the repo's convention of not exporting test helpers.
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

/** Protected, normal intensity, detectable. */
const SEL = FA.PROTECT | FA.INT_NORM_SEL;

/**
 * A connected session: SF(`attr`) at 0, `designator` at 1 (undefined leaves a null there), "AB"
 * at 2-3, an unprotected SF at 10. WCC 0xc3 (restore keyboard, reset MDT).
 */
async function withField(attr: number, designator?: number) {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  conn.host(
    SnaCmd.EW, 0xc3,
    Order.SF, attr,
    ...(designator === undefined ? [Order.SBA, ...encodeAddress(2, session.screen.size)] : [designator]),
    0xc1, 0xc2,
    Order.SBA, ...encodeAddress(10, session.screen.size), Order.SF, 0x00,
    T.IAC, T.EOR,
  );
  conn.sent = [];
  const alarms: number[] = [];
  session.on('alarm', () => { alarms.push(1); });
  return { session, conn, alarms };
}

/** The one record sent, without its IAC EOR. */
function record(conn: { sent: number[] }): number[] {
  expect(conn.sent.slice(-2)).toEqual([T.IAC, T.EOR]);
  return conn.sent.slice(0, -2);
}

const at = (session: Session, addr: number) => encodeAddress(addr, session.screen.size);

describe('lightpenSelect: designators', () => {
  it('? becomes > and sets MDT, sending nothing', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x6f);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
    expect(session.lightpenSelect(2)).toEqual({ kind: 'toggled', designator: '>' });
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6e);
    expect(session.screen.fieldAt(1)!.modified).toBe(true);
    expect(conn.sent).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('> becomes ? and clears MDT, sending nothing', async () => {
    // WCC reset-MDT runs before the write's orders, so an SF carrying MODIFY keeps it.
    const { session, conn, alarms } = await withField(SEL | FA.MODIFY, 0x6e);
    expect(session.screen.fieldAt(1)!.modified).toBe(true);
    expect(session.lightpenSelect(2)).toEqual({ kind: 'toggled', designator: '?' });
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6f);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
    expect(conn.sent).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('space sends Select: AID, cursor, the field address, no data', async () => {
    const { session, conn } = await withField(SEL, 0x40);
    const cursor = session.screen.cursor;
    expect(session.lightpenSelect(3)).toEqual({ kind: 'sent', aid: 'select' });
    expect(record(conn)).toEqual([AID.SELECT, ...at(session, cursor), Order.SBA, ...at(session, 1)]);
  });

  it('a null designator sends Select', async () => {
    const { session, conn } = await withField(SEL);
    expect(session.screen.cellAt(1).ebcdic).toBe(0x00);
    const cursor = session.screen.cursor;
    expect(session.lightpenSelect(2)).toEqual({ kind: 'sent', aid: 'select' });
    expect(record(conn)).toEqual([AID.SELECT, ...at(session, cursor), Order.SBA, ...at(session, 1)]);
  });

  it('& sends Enter with the field data', async () => {
    const { session, conn } = await withField(SEL, 0x50);
    const cursor = session.screen.cursor;
    expect(session.lightpenSelect(2)).toEqual({ kind: 'sent', aid: 'enter' });
    expect(record(conn)).toEqual([
      AID.ENTER, ...at(session, cursor), Order.SBA, ...at(session, 1), 0x50, 0xc1, 0xc2,
    ]);
  });

  it('any other designator rings the bell and changes nothing', async () => {
    const { session, conn, alarms } = await withField(SEL, 0xc1);
    expect(session.lightpenSelect(2)).toEqual({ kind: 'bell', reason: 'bad designator' });
    expect(alarms).toEqual([1]);
    expect(conn.sent).toEqual([]);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
    expect(session.screen.cellAt(1).ebcdic).toBe(0xc1);
  });
});

describe('lightpenSelect: selectability', () => {
  it('an intensified detectable field is selectable', async () => {
    const { session, conn } = await withField(FA.PROTECT | FA.INT_HIGH_SEL, 0x40);
    expect(session.lightpenSelect(2)).toEqual({ kind: 'sent', aid: 'select' });
    expect(record(conn)[0]).toBe(AID.SELECT);
  });

  it('a zero-length field sends Select and leaves the next attribute alone', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(SnaCmd.EW, 0xc3, Order.SF, SEL, Order.SF, 0x00, T.IAC, T.EOR);
    conn.sent = [];
    expect(session.screen.fieldAt(0)!.length).toBe(0);
    const cursor = session.screen.cursor;
    expect(session.lightpenSelect(0)).toEqual({ kind: 'sent', aid: 'select' });
    expect(record(conn)).toEqual([AID.SELECT, ...at(session, cursor), Order.SBA, ...at(session, 1)]);
    expect(session.screen.isFieldAttribute(1)).toBe(true);
    expect(session.screen.attributeAt(1)).toBe(0x00);
  });

  for (const [name, intensity] of [['normal non-detectable', FA.INT_NORM_NSEL], ['nondisplay', FA.INT_ZERO_NSEL]] as const) {
    it(`a ${name} field rings the bell`, async () => {
      const { session, conn, alarms } = await withField(FA.PROTECT | intensity, 0x40);
      expect(session.lightpenSelect(2)).toEqual({ kind: 'bell', reason: 'not selectable' });
      expect(alarms).toEqual([1]);
      expect(conn.sent).toEqual([]);
      expect(session.screen.cellAt(1).ebcdic).toBe(0x40);
      expect(session.screen.fieldAt(1)!.modified).toBe(false);
    });
  }

  it('an unformatted screen rings the bell', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(SnaCmd.EW, 0xc3, 0xc1, T.IAC, T.EOR);
    conn.sent = [];
    const alarms: number[] = [];
    session.on('alarm', () => { alarms.push(1); });
    expect(session.lightpenSelect(0)).toEqual({ kind: 'bell', reason: 'not selectable' });
    expect(alarms).toEqual([1]);
    expect(conn.sent).toEqual([]);
    expect(session.screen.cellAt(0).ebcdic).toBe(0xc1);
    expect(session.screen.isFormatted()).toBe(false);
  });
});

describe('lightpenSelect: the address picks the field', () => {
  it('an address inside a later non-selectable field rings the bell', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x40);
    expect(session.lightpenSelect(11)).toEqual({ kind: 'bell', reason: 'not selectable' });
    expect(alarms).toEqual([1]);
    expect(conn.sent).toEqual([]);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
  });

  it('an address inside a second selectable field selects that field', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(
      SnaCmd.EW, 0xc3,
      Order.SF, SEL, 0x40, 0xc1,
      Order.SBA, ...at(session, 10), Order.SF, 0x00,
      Order.SBA, ...at(session, 20), Order.SF, SEL, 0x40, 0xc2,
      Order.SBA, ...at(session, 30), Order.SF, 0x00,
      T.IAC, T.EOR,
    );
    conn.sent = [];
    const cursor = session.screen.cursor;
    expect(session.lightpenSelect(22)).toEqual({ kind: 'sent', aid: 'select' });
    expect(record(conn)).toEqual([AID.SELECT, ...at(session, cursor), Order.SBA, ...at(session, 21)]);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
  });

  it('the attribute byte itself belongs to its own field', async () => {
    const { session, conn } = await withField(SEL, 0x6f);
    expect(session.lightpenSelect(0)).toEqual({ kind: 'toggled', designator: '>' });
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6e);
    expect(session.screen.isFieldAttribute(0)).toBe(true);
    expect(conn.sent).toEqual([]);
  });
});

describe('lightpenSelect: refusals', () => {
  it('refuses while the keyboard is locked, silently', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x40);
    session.lightpenSelect(2);
    conn.sent = [];
    expect(session.lightpenSelect(2)).toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(conn.sent).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('refuses during a transfer even when the OIA reads unlocked', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x40);
    session.transferring = true;
    expect(session.oia.isInhibited()).toBe(false);
    expect(session.lightpenSelect(2)).toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(conn.sent).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('refuses while typeahead waits to drain, though the keyboard reads unlocked', async () => {
    // Our drain runs TYPEAHEAD_DRAIN_MS after the unlocking write; x3270's queue is empty
    // whenever its keyboard is unlocked. A press in that window must not send its AID ahead of
    // the key queued before it.
    vi.useFakeTimers();
    try {
      const { session, conn, alarms } = await withField(SEL, 0x40);
      session.keyboard.moveCursor(2);
      session.sendAID(AID.ENTER);
      expect(session.run({ kind: 'cursorSelect' })).toBe('queued');
      conn.host(SnaCmd.W, 0x02, T.IAC, T.EOR); // WCC keyboard-restore
      conn.sent = [];
      expect(session.oia.isInhibited()).toBe(false);

      expect(session.lightpenSelect(2)).toEqual({ kind: 'refused', reason: 'keyboard locked' });
      expect(conn.sent).toEqual([]);
      expect(alarms).toEqual([]);

      vi.advanceTimersByTime(TYPEAHEAD_DRAIN_MS);
      // The queued Cursor Select ran: Select at the cursor, the space designator's field.
      expect(record(conn)).toEqual([AID.SELECT, ...at(session, 2), Order.SBA, ...at(session, 1)]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses when not connected', () => {
    const { session } = newSession();
    expect(session.lightpenSelect(0)).toEqual({ kind: 'refused', reason: 'not connected' });
  });

  it('refuses short of 3270 mode', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    // No conn.negotiate(): x3270's TELNET_PENDING.
    expect(session.lightpenSelect(0)).toEqual({ kind: 'refused', reason: 'not in 3270 mode' });
    expect(conn.sent).toEqual([]);
  });
});

describe("run({ kind: 'cursorSelect' }): x3270's CursorSelect", () => {
  afterEach(() => { vi.useRealTimers(); });

  it('selects at the cursor', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x40);
    session.keyboard.moveCursor(2);
    expect(session.run({ kind: 'cursorSelect' })).toBe('done');
    // Read Modified for Select: the AID, the cursor, then an SBA per modified field, no data.
    expect(record(conn)).toEqual([AID.SELECT, ...at(session, 2), Order.SBA, ...at(session, 1)]);
    expect(alarms).toEqual([]);
  });

  it('rings the bell at a cursor in a non-selectable field, sending nothing', async () => {
    // The unprotected field at 10 is not detectable: the bell, and nothing sent. The field at 0
    // IS, so a select made at the wrong address would send Select instead.
    const { session, conn, alarms } = await withField(SEL, 0x40);
    session.keyboard.moveCursor(12);
    expect(session.run({ kind: 'cursorSelect' })).toBe('done');
    expect(alarms).toEqual([1]);
    expect(conn.sent).toEqual([]);
  });

  it('is queued while locked, and runs at the cursor the host leaves', async () => {
    vi.useFakeTimers();
    const { session, conn } = await withField(SEL, 0x6f);
    session.keyboard.moveCursor(1);
    session.sendAID(AID.ENTER);
    conn.sent = [];
    expect(session.run({ kind: 'cursorSelect' })).toBe('queued');
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6f);

    // The unlocking Write adds a second selectable field at 20, `?` at 21, and moves the cursor
    // to 22 with IC. x3270 queues the action's NAME and reads `cursor_addr` only when it runs, so
    // the select lands in the new field and the first is untouched.
    conn.host(
      SnaCmd.W, 0x02, // WCC keyboard-restore, MDT kept
      Order.SBA, ...at(session, 20), Order.SF, SEL, 0x6f, Order.IC,
      T.IAC, T.EOR,
    );
    expect(session.screen.cursor).toBe(22);
    vi.advanceTimersByTime(TYPEAHEAD_DRAIN_MS); // typeahead.test.ts says why the drain waits

    expect(session.oia.typeahead).toBe(false);
    expect(session.screen.cellAt(21).ebcdic).toBe(0x6e);
    expect(session.screen.fieldAt(21)!.modified).toBe(true);
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6f);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
    expect(conn.sent).toEqual([]);
  });

  it('is dropped with the bell under an operator error, as enq_xta', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x6f);
    session.keyboard.moveCursor(1);
    // Typing into the protected field raises X Protected.
    expect(session.run({ kind: 'type', text: 'A' })).toBe('refused');
    expect(session.oia.keyboard).toBe(KeyboardState.ProtectedField);
    alarms.length = 0;
    conn.sent = [];

    expect(session.run({ kind: 'cursorSelect' })).toBe('dropped');
    expect(alarms).toEqual([1]);
    expect(session.oia.keyboard).toBe(KeyboardState.ProtectedField);
    expect(session.screen.cellAt(1).ebcdic).toBe(0x6f);
    expect(session.oia.typeahead).toBe(false);
    expect(conn.sent).toEqual([]);
  });

  it('is dropped during a transfer, with the bell', async () => {
    const { session, conn, alarms } = await withField(SEL, 0x40);
    session.keyboard.moveCursor(2);
    session.transferring = true;
    expect(session.run({ kind: 'cursorSelect' })).toBe('dropped');
    expect(alarms).toEqual([1]);
    expect(conn.sent).toEqual([]);
  });

  it('outside 3270 mode it is dropped', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    // No conn.negotiate(): x3270's TELNET_PENDING, where enq_xta's first test drops it, and
    // SILENTLY -- that test rings no bell (kybd.c:275-278).
    const alarms: number[] = [];
    session.on('alarm', () => { alarms.push(1); });
    expect(session.run({ kind: 'cursorSelect' })).toBe('dropped');
    expect(alarms).toEqual([]);
    expect(conn.sent).toEqual([]);
  });
});
