import { describe, it, expect } from 'vitest';
import { Session, type Connection, type SessionOptions } from '../src/session.js';
import { TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, SnaCmd, Order, AID } from '../src/constants.js';
import type { ScreenSnapshot } from '../src/screen.js';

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
}

function newSession(opts: Partial<SessionOptions> = {}) {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn, ...opts });
  return { session, conn };
}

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
