import { describe, it, expect, vi } from 'vitest';
import { Session, type Connection, type SessionOptions } from '../src/session.js';
import {
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, SnaCmd, Order, AID,
  Tn3270eOp, Tn3270eFunc, Tn3270eDataType,
} from '../src/constants.js';
import type { ScreenSnapshot } from '../src/screen.js';
import type { GeometrySetting } from '../src/geometry.js';
import { BIND_RU, BIND_OFF } from '../src/bind.js';

/**
 * `Session.onScreenLost`: the session-level event over `Screen.onLoss` (see `screen.ts` and
 * `execute.test.ts` for the mechanism this wraps), and the Clear key's own trigger
 * (`Common/kybd.c:2894`).
 *
 * Copied from `cut.test.ts`'s `FakeConnection`/`newSession`, per the repo's convention of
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

  /** A TN3270E subnegotiation body, framed. From oversize-session.test.ts. */
  sb(...body: number[]): void { this.host(T.IAC, T.SB, O.TN3270E, ...body, T.IAC, T.SE); }

  /**
   * The TN3270E route: DO TN3270E, then the three-way DEVICE-TYPE/FUNCTIONS exchange,
   * granting `grant`. From oversize-session.test.ts's `negotiateE`.
   */
  negotiateE(grant: number[] = [Tn3270eFunc.RESPONSES, Tn3270eFunc.SYSREQ]): void {
    const reqStart = this.sent.length;
    this.host(T.IAC, T.DO, O.TN3270E);
    this.sb(Tn3270eOp.SEND, Tn3270eOp.DEVICE_TYPE);
    const reqIdx = this.sent.findIndex((b, i) =>
      i >= reqStart && b === Tn3270eOp.DEVICE_TYPE && this.sent[i + 1] === Tn3270eOp.REQUEST);
    const seStart = this.sent.indexOf(T.SE, reqIdx);
    const ttype = String.fromCharCode(...this.sent.slice(reqIdx + 2, seStart - 1));
    this.sb(Tn3270eOp.DEVICE_TYPE, Tn3270eOp.IS, ...Array.from(ttype, (c) => c.charCodeAt(0)),
      Tn3270eOp.CONNECT, ...Array.from('TESTLU01', (c) => c.charCodeAt(0)));
    this.sb(Tn3270eOp.FUNCTIONS, Tn3270eOp.IS, ...grant);
  }
}

function newSession(opts: Partial<SessionOptions> = {}) {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn, ...opts });
  return { session, conn };
}

/**
 * A session whose every connect hands out a fresh `FakeConnection`, for the geometry-change
 * tests below -- `setGeometry`/`reconnect()` need a NEW socket per attempt. From
 * oversize-session.test.ts's own `newSession(geometry, extra)`.
 */
function newGeoSession(geometry: GeometrySetting, extra: Partial<SessionOptions> = {}) {
  const conns: FakeConnection[] = [];
  const connect = vi.fn(() => { const c = new FakeConnection(); conns.push(c); return c; });
  const session = new Session({ connect, geometry, ...extra });
  const last = (): FakeConnection => conns[conns.length - 1]!;
  return { session, last };
}

/** A BIND-IMAGE TN3270E record carrying `body`. From oversize-session.test.ts's `bindRecord`. */
const bindRecord = (body: number[]): number[] =>
  [Tn3270eDataType.BIND_IMAGE, 0x00, 0x00, 0x00, 0x00, ...body, T.IAC, T.EOR];

/** An UNBIND TN3270E record. From oversize-session.test.ts's `unbindRecord`. */
const unbindRecord = (): number[] =>
  [Tn3270eDataType.UNBIND, 0x00, 0x00, 0x00, 0x00, T.IAC, T.EOR];

/**
 * A 28-byte BIND RU body with the given size code and dims, no PLU name. From
 * oversize-session.test.ts's `bindBody`.
 */
const bindBody = (ssize: number, rd = 0, cd = 0, ra = 0, ca = 0): number[] => {
  const b = new Uint8Array(28);
  b[0] = BIND_RU;
  b[BIND_OFF.RD] = rd; b[BIND_OFF.CD] = cd;
  b[BIND_OFF.RA] = ra; b[BIND_OFF.CA] = ca;
  b[BIND_OFF.SSIZE] = ssize;
  return [...b];
};

/** Granting BIND-IMAGE, so a BIND is owed and the gate opens once one arrives. */
const GRANT_BIND_IMAGE = [Tn3270eFunc.BIND_IMAGE, Tn3270eFunc.RESPONSES];

/** A TN3270E 3270-DATA header, so a plain write reaches the screen once bound. */
const DATA_HDR = [Tn3270eDataType.DATA_3270, 0x00, 0x00, 0x00, 0x00];

/** The WCC byte used throughout: RESET | KEYBOARD_RESTORE | RESET_MDT, same byte `cut.test.ts` uses. */
const WCC = 0xc3;
/** cp037 'A' and 'B', as `cut.test.ts` hard-codes them. */
const A = 0xc1;
const B = 0xc2;

async function connected() {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  const lost: ScreenSnapshot[] = [];
  const off = session.onScreenLost((snap) => { lost.push(snap); });
  return { session, conn, lost, off };
}

const firstBytes = (snap: ScreenSnapshot, n: number) => snap.cells.slice(0, n).map((c) => c.ebcdic);

describe('Session.onScreenLost', () => {
  it('hands each listener a snapshot of the screen BEFORE the change', async () => {
    const { conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, B, T.IAC, T.EOR);
    conn.host(SnaCmd.EW, WCC, B, T.IAC, T.EOR);
    expect(lost.map((s) => firstBytes(s, 2))).toEqual([[A, B]]);
  });

  it('the Clear key records a screen with data, and not an empty one', async () => {
    const { session, conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    session.sendAID(AID.CLEAR);
    // Proves which call the "not an empty one" claim is about: the FIRST clear already emptied
    // the screen, so by the second call there is nothing left to record -- `sendAID` itself has
    // no keyboard-lock check (only `run`'s typeahead gate does, and this test bypasses `run` by
    // calling `sendAID` directly, as a CUT transfer driver would), so the second call is not
    // refused; it simply has no data to snapshot.
    expect(session.screen.hasData()).toBe(false);
    session.sendAID(AID.CLEAR);
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A]]);
  });

  it('a disconnect records nothing', async () => {
    const { session, conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    session.disconnect();
    expect(lost).toEqual([]);
  });

  it('the returned function unsubscribes', async () => {
    const { conn, lost, off } = await connected();
    off();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    conn.host(SnaCmd.EW, WCC, B, T.IAC, T.EOR);
    expect(lost).toEqual([]);
  });

  it('typing over a field records nothing', async () => {
    const { session, conn, lost } = await connected();
    // `IC` BEFORE the data, not after: `applyToken`'s `'ic'` case sets `screen.cursor` to the
    // running address pointer and leaves it unmoved (execute.ts:522-524), so placing it here
    // parks the cursor on the cell about to hold `A` -- a NON-blank cell once typing lands on
    // it -- rather than on the untouched blank cell one past `B`. That is what makes this test
    // able to fail: typing over a blank cell cannot tell a correctly-unprimed keystroke from a
    // screen a bug left primed, because `checkLoss`'s `isBlank(oldChar)` guard reads true
    // either way.
    conn.host(SnaCmd.EW, WCC, Order.SF, 0x00, Order.IC, A, B, T.IAC, T.EOR);
    expect(session.keyboard.type('X')).toBe(true);
    expect(lost).toEqual([]);
  });

  it('a throwing listener does not stop another listener or the write', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    session.trace.setEnabled(true);
    const seen: ScreenSnapshot[] = [];
    // Registered BEFORE the one that records, so a throw here can only be proven harmless if
    // the second listener still runs.
    session.onScreenLost(() => { throw new Error('boom'); });
    session.onScreenLost((snap) => { seen.push(snap); });
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    conn.host(SnaCmd.EW, WCC, B, T.IAC, T.EOR);
    expect(seen.map((s) => firstBytes(s, 1))).toEqual([[A]]);
    // The second write landed -- the throw inside the first write's onLoss did not leave it
    // half-applied.
    expect(firstBytes(session.screen.snapshot(), 1)).toEqual([B]);
    // The throw itself is not silently swallowed -- it reaches the trace, the way other internal
    // problems do (`session.test.ts`'s reconnect-failure test reads the trace the same way).
    expect(session.trace.toText()).toContain('onScreenLost listener threw: boom');
  });

  it('an Erase/Write with data fires twice: once for its own clear, once for a self-overwrite', async () => {
    const { session, conn, lost } = await connected();
    // Seed the screen with data so the SECOND write's own Erase/Write has something to clear.
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    lost.length = 0;
    // `EW` with data `B`, `SBA(0)`, `A`: the clear fires once for the pre-existing `A` (screen
    // blanked, address pointer reset to 0); `B` then lands on that now-blank cell 0 (no event --
    // IsBlank(oc) reads true); `SBA` rewinds the pointer back to address 0; `A` then overwrites
    // the `B` this SAME write just placed there, which is non-blank, firing the overwrite rule --
    // the two triggers in `onScreenLost`'s doc are independent and both ran inside one write.
    conn.host(SnaCmd.EW, WCC, B, Order.SBA, 0x40, 0x40, A, T.IAC, T.EOR);
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A], [B]]);
  });
});

/**
 * BIND, UNBIND and a geometry change are x3270 screen-loss triggers too (review finding 1,
 * 2026-12-31): all three reach `ctlr_erase`, and `ctlr_erase` always runs `ctlr_clear(true)`
 * regardless of its own argument (`Common/ctlr.c:552`) -- BIND at `Common/telnet.c:2559`,
 * UNBIND at `:2762`, a geometry/model change at `Common/model.c:404`, matching x3270's connect
 * handler `Common/s3270.c:121-125`. `handleBind`/`handleUnbind`/`applyGeometry` in `session.ts`
 * used to call `screen.clear()` with no argument on these paths, which blanks the buffer
 * without ever calling `onLoss` -- so a BIND, UNBIND or geometry change that landed on a screen
 * with data lost it unrecorded. These tests drive each of the three triggers with data on the
 * screen, and again with a blank one, the same shape as this file's Clear-key test above.
 */
describe('Session.onScreenLost: BIND, UNBIND and a geometry change', () => {
  /**
   * A session bound once with NO dims (size code 0x55, outside `decodeDims`'s table, so
   * `bind.dims` is `undefined` and `handleBind`'s resize/clear branch does not run) -- just
   * enough to clear the pre-BIND gate so a plain write actually reaches the screen, without
   * touching the screen itself. Returns a second BIND-IMAGE record, WITH dims this time (size
   * code 0x00: default 24x80, alternate 24x80, same as this session's model -- so it reaches
   * `handleBind`'s clear/resize branch without `acceptBindDims` refusing it or the resize
   * itself changing anything visible beyond the erase).
   */
  async function boundSession() {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.negotiateE(GRANT_BIND_IMAGE);
    conn.host(...bindRecord(bindBody(0x55)));
    const lost: ScreenSnapshot[] = [];
    const off = session.onScreenLost((snap) => { lost.push(snap); });
    return { session, conn, lost, off };
  }

  it('BIND with data on screen emits once', async () => {
    const { conn, lost } = await boundSession();
    conn.host(...DATA_HDR, SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    conn.host(...bindRecord(bindBody(0x00)));
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A]]);
  });

  it('BIND with a blank screen emits nothing', async () => {
    const { conn, lost } = await boundSession();
    conn.host(...bindRecord(bindBody(0x00)));
    expect(lost).toEqual([]);
  });

  it('UNBIND with data on screen emits once', async () => {
    const { conn, lost } = await boundSession();
    conn.host(...DATA_HDR, SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    conn.host(...unbindRecord());
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A]]);
  });

  it('UNBIND with a blank screen emits nothing', async () => {
    const { conn, lost } = await boundSession();
    conn.host(...unbindRecord());
    expect(lost).toEqual([]);
  });

  /** Two geometries different enough that the second connect's `applyGeometry` resizes. */
  const GEO_A: GeometrySetting = { model: '3278-2-E', oversize: { kind: 'none' } };
  const GEO_B: GeometrySetting = { model: '3278-4-E', oversize: { kind: 'none' } };

  it('a geometry change with data on screen emits once', async () => {
    const { session, last } = newGeoSession(GEO_A);
    await session.connect('h', 23);
    last().negotiate();
    last().host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    const lost: ScreenSnapshot[] = [];
    session.onScreenLost((snap) => { lost.push(snap); });
    session.disconnect();
    session.setGeometry(GEO_B);
    await session.reconnect();
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A]]);
  });

  it('a geometry change with a blank screen emits nothing', async () => {
    const { session, last } = newGeoSession(GEO_A);
    await session.connect('h', 23);
    last().negotiate();
    const lost: ScreenSnapshot[] = [];
    session.onScreenLost((snap) => { lost.push(snap); });
    session.disconnect();
    session.setGeometry(GEO_B);
    await session.reconnect();
    expect(lost).toEqual([]);
  });
});
