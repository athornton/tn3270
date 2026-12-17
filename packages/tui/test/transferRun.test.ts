import { describe, it, expect, vi } from 'vitest';
import {
  AckAid, AID, CODE_PAGES, cp037, encodeAddress, FrameType, I_FT2ASC,
  O_CC_FRAME_SEQ, O_CC_STATUS_CODE, O_FRAME_TYPE,
  O_SF, Order, resolve, Session, SnaCmd, StatusCode, to6,
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, Qcode,
  type CodePage, type Connection, type SessionOptions,
} from '@tn3270/core';
import {
  newTransferForm, startTransfer, type TransferFiles, type TransferRequest,
} from '@tn3270/frontend';
import { transferLines } from '../src/transferOverlay.js';

/**
 * Transfer-engine tests over a REAL `Session` with a fake socket.
 *
 * Per `app.test.ts`'s `makeSession`: a fresh unconnected `Session` has a real `Screen`,
 * `Keyboard`, `oia` and real `on`/`off`/`listenerCount`, so these exercise the real objects
 * rather than proving `startTransfer` calls the method the test told it to expect. That is
 * also what makes the listener-leak test meaningful.
 *
 * ## TWO THINGS THE PLAN GOT WRONG ABOUT THE FIXTURES, BOTH MEASURED
 *
 * 1. `new Session({ alternateRows: 43 })` gives a **24x80** screen, not a 43-row one: a
 *    model's `-model` flag sets only the ALTERNATE size and EW/EWA switch to it, so the
 *    DEFAULT stays 24x80. The geometry-refusal test would have passed for entirely the
 *    wrong reason -- the screen really being 1920 cells. `rows`/`cols` are what size the
 *    buffer, and the test asserts `screen.size` before asserting the refusal.
 * 2. `is3270Mode()` is **false** on any unconnected session (`session.ts:295` reads through
 *    `this.telnet?`, which is undefined), so the 3270-mode refusal fires before every other
 *    check. Every test that needs to get past it must mock it true; the plan mocks it only
 *    in the test that wants it false.
 */
function makeSession(rows = 24, cols = 80): Session {
  const conn: Connection = {
    write: () => {}, close: () => {},
    onData: undefined, onClose: undefined, onError: undefined,
  };
  return new Session({ connect: () => conn, rows, cols });
}

/** A session that reports 3270 mode, which is what every non-refusal test needs. */
function in3270(session: Session): Session {
  vi.spyOn(session, 'is3270Mode').mockReturnValue(true);
  return session;
}

/**
 * Record the AIDs a session is asked to send.
 *
 * A SPY, not a fake session: `startTransfer` must drive the real Screen and Keyboard, and
 * the only thing worth intercepting is the wire. `sendAID` rather than `conn.write` because
 * this asserts WHICH AID we asked for -- reading it back out of a framed record would be
 * asserting the telnet layer, which has its own tests.
 */
function withSpy(session: Session): { session: Session; aids: number[] } {
  const aids: number[] = [];
  vi.spyOn(session, 'sendAID').mockImplementation((aid: number) => { aids.push(aid); });
  return { session, aids };
}

/** An in-memory TransferFiles, which is what the injected interface exists for. */
function fakeFiles(
  initial: Record<string, Uint8Array> = {},
): TransferFiles & { files: Map<string, Uint8Array> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    exists: (p) => files.has(p),
    read: (p) => {
      const got = files.get(p);
      if (got === undefined) throw new Error(`ENOENT: ${p}`);
      return got;
    },
    write: (p, bytes) => { files.set(p, bytes); },
    append: (p, bytes) => {
      const old = files.get(p) ?? new Uint8Array(0);
      const out = new Uint8Array(old.length + bytes.length);
      out.set(old); out.set(bytes, old.length);
      files.set(p, out);
    },
  };
}

const aReceive = (localFile = '/tmp/a.bin'): TransferRequest => ({
  direction: 'receive', localFile, hostFile: 'A.BIN',
  host: 'tso', mode: 'binary', cr: 'auto', remap: false, exist: 'keep',
});

const aSend = (localFile = '/tmp/a.bin'): TransferRequest => ({
  ...aReceive(localFile), direction: 'send',
});

/** The whole screen as text, for checking the command was typed into it. */
function screenText(session: Session): string {
  return resolve(session.screen.snapshot(), {}).map((c) => c.text).join('');
}

/**
 * A screen with one big unprotected field, which is what a host command prompt looks like.
 *
 * `primeAndType`'s port refuses an UNFORMATTED screen -- IND$FILE is typed at a prompt and
 * every host that offers one paints it as a field -- so a bare `new Session()` cannot get
 * past it. Measured, not assumed: without this the "primes the command" test fails with
 * "no input field (screen is unformatted)".
 */
function withField(session: Session): Session {
  session.screen.setFieldAttribute(0, 0x00);   // unprotected, so it accepts typing
  return session;
}

/** The options every test shares, so a test body names only what it varies. */
const base = {
  onProgress: () => {}, onDone: () => {},
};

describe('startTransfer', () => {
  it('refuses when not in 3270 mode', () => {
    // No `in3270` here: an unconnected session already reports false, which is the state a
    // TUI is in before it connects.
    const { session } = withSpy(makeSession(24, 80));
    expect(session.is3270Mode()).toBe(false);
    const r = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not in 3270 mode/);
  });

  it('refuses a receive onto an existing file with Exist=keep, BEFORE telling the host', () => {
    // A local error must fail before the host command is typed, or the host is left in
    // transfer mode waiting for a client that has already given up.
    const { session, aids } = withSpy(withField(in3270(makeSession(24, 80))));
    const files = fakeFiles({ '/tmp/a.bin': new Uint8Array([1]) });
    const r = startTransfer({ ...base, session, files, request: aReceive('/tmp/a.bin'), command: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/file exists/);
    expect(aids).toEqual([]);                    // nothing reached the host
    expect(screenText(session)).not.toContain('x');  // and nothing was typed either
  });

  it('refuses a send whose source cannot be read, BEFORE telling the host', () => {
    const { session, aids } = withSpy(withField(in3270(makeSession(24, 80))));
    const r = startTransfer({
      ...base, session, files: fakeFiles(), request: aSend('/tmp/missing'), command: 'x',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/cannot read local file/);
    expect(aids).toEqual([]);
  });

  it('REFUSES AN UNFORMATTED SCREEN rather than typing into a logon banner', () => {
    // The CLI's reasoning, ported: x3270 guesses at a run of nulls from the cursor
    // (kybd.c:4389-4403); we refuse, because an unformatted screen here means the operator
    // is somewhere they did not think they were -- a VM/370 logon banner, say. Failing is
    // recoverable; typing a transfer command into a logon screen is not.
    const { session, aids } = withSpy(in3270(makeSession(24, 80)));   // no withField
    const r = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/unformatted/);
    expect(aids).toEqual([]);
  });

  it('primes the command and sends Enter when every local check passes', () => {
    const { session, aids } = withSpy(withField(in3270(makeSession(24, 80))));
    const r = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });
    expect(r.ok).toBe(true);
    expect(screenText(session)).toContain('IND$FILE GET A.BIN');
    expect(aids).toEqual([AID.ENTER]);
  });

  it('names the engines we OFFERED, because the deadline only ever says CUT', async () => {
    // 2026-10-27, after a live TSO stall. `armFrameTimer`'s text is "no CUT frame", and BOTH
    // engines re-arm that timer -- so on a DDM-advertised session the message named a protocol
    // the host may never have been asked to speak, and the operator reasonably read it as "it
    // is not doing DFT at all". It cannot say which engine the host CHOSE (`committed` is still
    // undefined at the timeout, by construction), so it states what we offered instead.
    //
    // BOTH POLARITIES, because one of them is the whole point: a `ddm: false` session really is
    // CUT-only and must not be told otherwise. `ddm` ABSENT means ON -- the default flipped
    // 2026-09-29 and `frontend/src/session.ts` carried a comment saying OFF for a month, which
    // cost real diagnosis time on that same stall.
    vi.useFakeTimers();
    try {
      for (const [ddm, expected] of [[undefined, /offered CUT or DFT/], [false, /offered CUT only/]] as const) {
        const conn: Connection = {
          write: () => {}, close: () => {},
          onData: undefined, onClose: undefined, onError: undefined,
        };
        const raw = new Session({ connect: () => conn, rows: 24, cols: 80, ...(ddm === false ? { ddm: false } : {}) });
        const { session } = withSpy(withField(in3270(raw)));
        let done: { ok: boolean; error?: string } | undefined;
        startTransfer({
          session, files: fakeFiles(), request: aReceive(), command: 'x',
          onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
        });
        await vi.advanceTimersByTimeAsync(1200);
        expect(done?.error, `ddm=${String(ddm)}`).toMatch(expected);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out rather than hanging when no frame arrives', async () => {
    vi.useFakeTimers();
    try {
      const { session } = withSpy(withField(in3270(makeSession(24, 80))));
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.ok).toBe(false);
      // NOTHING STARTED, so the host is NOT in transfer mode and must not be said to be
      // (owner's decision 2026-11-12). `sendAID` is a spy here, so the keyboard never locked:
      // there is nothing to interrupt and no Attn/Clear advice. The locked case is below.
      expect(done?.error).toMatch(/^transfer did not start within 1s/);
      expect(done?.error).not.toMatch(/may still|transfer mode|Attn or Clear/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('THE TIMEOUT SURVIVES THE NARROW STATUS LINE with its recovery intact', async () => {
    // THIS IS WHY THIS TEST FILE LIVES IN `tui/test` AND NOT BESIDE ITS SUBJECT: it asserts
    // on the RENDERED line, through `tui`'s own `transferLines`, and `frontend` cannot import
    // `tui`. It replaces the geometry-refusal version of this test, which this task deleted
    // along with the message it guarded -- the LESSON is not about geometry, it is that a
    // narrow line (54 columns then, 60 since 2026-12-17) truncates, so the ACTION must come first. Task 6 adds clauses to this
    // very message, which is exactly when the assertion is needed.
    //
    // Measured history, per transferOverlay.ts: the CLI's word order put "(press Attn or
    // Clear)" at character 113 of a 54-column line, so the one actionable phrase -- on the
    // one failure where the host may still be mid-transfer -- was the part cut off. Every
    // other test here reads `done.error` directly, which is precisely why none of them saw it.
    //
    // 2026-11-12: the advice now appears only where it is true -- a keyboard still locked since
    // Enter -- so this drives a REAL session, whose `sendAID` locks it, and a host that says nothing.
    vi.useFakeTimers();
    try {
      const { session } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(session.oia.isInhibited()).toBe(true);

      const lines = transferLines({ ...newTransferForm(), error: done?.error }, 'idle', undefined);
      const status = lines[lines.length - 1] ?? '';
      expect(status.trimEnd().endsWith('>')).toBe(true);   // it IS truncated; that is fine
      expect(status).toMatch(/Attn or Clear/);             // but the RECOVERY is still there
    } finally {
      vi.useRealTimers();
    }
  });

  it('CANCELS by aborting, so the host leaves transfer mode', () => {
    const { session, aids } = withSpy(withField(in3270(makeSession(24, 80))));
    const run = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(run.ok).toBe(true);
    run.cancel!();
    // PF2: an abort WE initiate. Abandoning instead would leave the host program waiting.
    expect(aids).toEqual([AID.ENTER, AckAid.ABORT]);
  });

  it('a SECOND cancel sends nothing, so a closing form cannot double-abort', () => {
    // `CutTransfer.cancel` is idempotent (core), and this pins that the engine does not
    // defeat that by building a second transfer or calling through after the end.
    const { session, aids } = withSpy(withField(in3270(makeSession(24, 80))));
    const run = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    run.cancel!();
    run.cancel!();
    expect(aids).toEqual([AID.ENTER, AckAid.ABORT]);
  });

  it('REPORTS the cancellation through onDone, so the form does not sit on "transferring"', () => {
    const { session } = withSpy(withField(in3270(makeSession(24, 80))));
    let done: { ok: boolean; error?: string } | undefined;
    const run = startTransfer({
      session, files: fakeFiles(), request: aReceive(), command: 'x',
      onProgress: () => {}, onDone: (d) => { done = d; },
    });
    run.cancel!();
    expect(done?.ok).toBe(false);
    expect(done?.error).toMatch(/canceled by user/);
  });

  it('REMOVES its screen listener when the transfer ends', () => {
    // A leaked listener per transfer is invisible except as wasted CPU, which is why
    // Session.listenerCount exists at all.
    const { session } = withSpy(withField(in3270(makeSession(24, 80))));
    const before = session.listenerCount('screen');
    const run = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(session.listenerCount('screen')).toBe(before + 1);   // it really registered one
    run.cancel!();
    expect(session.listenerCount('screen')).toBe(before);
  });

  it('REMOVES the listener on a TIMEOUT too, not only on cancel', async () => {
    // The other exit path, and the one a long-running TUI hits without anybody watching.
    vi.useFakeTimers();
    try {
      const { session } = withSpy(withField(in3270(makeSession(24, 80))));
      const before = session.listenerCount('screen');
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: () => {}, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(session.listenerCount('screen')).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('CLEARS ITS TIMERS on cancel, so a canceled run cannot report a timeout later', async () => {
    // A timer surviving the cancel would call onDone a SECOND time, overwriting "canceled"
    // with "timed out" on a form the operator has already closed.
    //
    // TWO GUARDS COVER THIS AND EITHER ALONE IS SUFFICIENT, measured by mutation: removing
    // `clearTimers()` leaves the `ended` flag refusing the late call, and removing `ended`
    // leaves the cleared timers never firing. So each mutation alone keeps this green and
    // only removing BOTH reddens it -- with both gone, onDone fires THREE times (cancel,
    // frame deadline, total deadline) and the last one overwrites "canceled" with "timed
    // out". Defense in depth, like the pfAID/sendAID pair in frontend: recorded here so a
    // future reader does not delete one as redundant on the evidence of a green suite.
    vi.useFakeTimers();
    try {
      const { session } = withSpy(withField(in3270(makeSession(24, 80))));
      const results: { ok: boolean; error?: string }[] = [];
      const run = startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { results.push(d); }, frameMs: 1000, totalMs: 5000,
      });
      run.cancel!();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(results).toHaveLength(1);
      expect(results[0]?.error).toMatch(/canceled by user/);
    } finally {
      vi.useRealTimers();
    }
  });
  it('EVERY local refusal happens before the host is told, not just the unformatted one', () => {
    // The module's central rule, asserted over all four local checks at once rather than
    // trusting each test's own `aids` assertion. MEASURED WHY THIS IS NEEDED: moving
    // primeAndType after sendAID reddens only the unformatted-screen test, because that is
    // the only refusal primeAndType itself raises -- the file checks sit above it either way.
    // This pins the whole ordering so a future reshuffle cannot pass by moving one check.
    const mk = (
      build: () => { session: Session; aids: number[] },
      files: TransferFiles,
      request: TransferRequest,
    ) => {
      const { session, aids } = build();
      const run = startTransfer({ ...base, session, files, request, command: 'IND$FILE GET A' });
      return { run, aids };
    };

    // GEOMETRY IS NO LONGER ON THIS LIST, and removing it was not a deletion of one line.
    // The case that used to be here was `in3270(makeSession(43, 80))` with no `withField`,
    // which STILL refuses and STILL sends nothing -- on the UNFORMATTED screen, one check
    // further down. So it would have gone on passing while testing something else entirely,
    // the vacuous pass this branch keeps finding. Deleted rather than left green.

    // 1. not in 3270 mode
    let got = mk(() => withSpy(makeSession(24, 80)), fakeFiles(), aReceive());
    expect(got.run.ok).toBe(false);
    expect(got.aids).toEqual([]);
    // 2. destination exists
    got = mk(() => withSpy(withField(in3270(makeSession(24, 80)))),
      fakeFiles({ '/tmp/a.bin': new Uint8Array([1]) }), aReceive('/tmp/a.bin'));
    expect(got.run.ok).toBe(false);
    expect(got.aids).toEqual([]);
    // 3. source unreadable
    got = mk(() => withSpy(withField(in3270(makeSession(24, 80)))), fakeFiles(), aSend('/tmp/x'));
    expect(got.run.ok).toBe(false);
    expect(got.aids).toEqual([]);
    // 4. unformatted screen -- the one primeAndType itself raises
    got = mk(() => withSpy(in3270(makeSession(24, 80))), fakeFiles(), aReceive());
    expect(got.run.ok).toBe(false);
    expect(got.aids).toEqual([]);
  });
});

/**
 * `session.transferring` (keyboard-semantics Task 10, spec section A's `KL_FT`): set where
 * `startTransfer` registers the DFT engine, cleared inside `finish` -- the one place success,
 * failure, a timeout and `cancel` all end through (see `finish`'s own comment) -- and, for a
 * disconnect, by `Session.handleClose`'s backstop instead, since nothing here listens for
 * `disconnect` and `finish` is therefore never reached on that path.
 */
describe('startTransfer: session.transferring', () => {
  it('is true once registered and false once canceled', () => {
    const { session } = withSpy(withField(in3270(makeSession(24, 80))));
    expect(session.transferring).toBe(false);
    const run = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(run.ok).toBe(true);
    expect(session.transferring).toBe(true);

    run.cancel!();
    expect(session.transferring).toBe(false);
  });

  it('is false again after a timeout', async () => {
    vi.useFakeTimers();
    try {
      const { session } = withSpy(withField(in3270(makeSession(24, 80))));
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: () => {}, frameMs: 1000, totalMs: 5000,
      });
      expect(session.transferring).toBe(true);
      await vi.advanceTimersByTimeAsync(1200);
      expect(session.transferring).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is false again once a DFT transfer completes successfully through transferEnd', async () => {
    const { session, conn } = await connected();
    let done: { ok: boolean } | undefined;
    const run = startTransfer({
      session, files: fakeFiles(), request: aReceive('/tmp/got.bin'),
      command: 'IND$FILE GET A.BIN', onProgress: () => {}, onDone: (d) => { done = d; },
    });
    expect(run.ok).toBe(true);
    expect(session.transferring).toBe(true);

    for (const record of wholeDftDownload()) conn.host(...record);

    expect(done?.ok).toBe(true);
    expect(session.transferring).toBe(false);
  });

  /**
   * THE ONE END PATH `finish` NEVER SEES: a disconnect fires `Session.handleClose` directly
   * (`disconnect()` -> `conn.close()`/`handleClose()`), which clears the flag on its own --
   * nothing in this module listens for `disconnect`, so without that backstop the flag would
   * stay stuck on until a deadline this test does not even arm.
   */
  it('is cleared by the handleClose backstop on a disconnect mid-transfer', async () => {
    const { session, conn } = await connected();
    const run = startTransfer({ ...base, session, files: fakeFiles(), request: aReceive(), command: 'x' });
    expect(run.ok).toBe(true);
    expect(session.transferring).toBe(true);

    session.disconnect();

    expect(session.transferring).toBe(false);
    void conn;
  });
});

/**
 * THE ONE DELETION THIS DESIGN MAKES, and the tests that pin what replaced it.
 *
 * Under host-chooses-the-protocol the client cannot know CUT was chosen until the host has
 * answered -- x3270's `ft_running` merely REPORTS which protocol arrived (`ft.c:556`) and
 * has no selection logic at all -- so a 24x80 demand made before the host is asked is a
 * demand made on no evidence. The accepted cost, raised and measured: a CUT-only host at
 * 43x80 is now primed before we find out.
 */
describe('protocol selection: the geometry gate is gone', () => {
  it('does not refuse a 43x80 session before the host is asked', () => {
    const { session } = withSpy(withField(in3270(makeSession(43, 80))));
    // ASSERTED FIRST, for the reason the module comment gives: `alternateRows: 43` would
    // give a 1920-cell screen and this test would then pass without ever being at 43x80.
    expect(session.screen.size).toBe(3440);
    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });
    expect(run.ok).toBe(true);
    run.cancel!();      // do not leave a listener and two timers behind
  });

  it('still refuses when not in 3270 mode, AT 43x80 TOO', () => {
    // The other local checks are unchanged and must stay reachable. The geometry gate used
    // to shadow this one at 43x80 -- there was a test asserting exactly that order -- so
    // this is the case whose ANSWER CHANGED, not merely one that still passes.
    const { session, aids } = withSpy(withField(makeSession(43, 80)));
    expect(session.is3270Mode()).toBe(false);
    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'x',
    });
    expect(run.ok).toBe(false);
    expect(run.error).toMatch(/not in 3270 mode/);
    expect(run.error).not.toMatch(/24x80/);     // the old message must not still be first
    expect(aids).toEqual([]);
  });

  it('registers the DFT transfer BEFORE the host is primed, not merely by the time we return', () => {
    // A fast host's first 0xd0 arrives from inside `handleRecord`, before any driver code
    // runs again, and `handleTransferData` needs a registered transfer AT THAT MOMENT.
    //
    // SO THE ASSERTION IS MADE FROM INSIDE `sendAID`, not after `startTransfer` returns.
    // Checking afterwards cannot tell "registered before priming" from "registered after",
    // which is the entire claim -- and the second one loses the first frame of a fast
    // transfer to a race. Measured: with `startDftTransfer` moved below `sendAID(ENTER)`
    // the after-the-fact check stays green and this one reddens.
    const session = withField(in3270(makeSession(24, 80)));
    let registeredWhenPrimed: boolean | undefined;
    vi.spyOn(session, 'sendAID').mockImplementation(() => {
      registeredWhenPrimed ??= session.dftTransfer !== undefined;
    });

    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });

    expect(run.ok).toBe(true);
    expect(registeredWhenPrimed).toBe(true);
    run.cancel!();
  });

  it('CANCELING AT 43x80 REPORTS rather than throwing CutFrameError at the operator', () => {
    // A DEFECT THIS TASK INTRODUCED, found by running the deletion and not predicted by the
    // plan: the geometry gate was load-bearing for `cancel` as well as for stepping. With it
    // gone, `CutTransfer.cancel` is reachable at 43x80, and it writes the response area
    // through `writeResponse` -> `requireCutGeometry`, which THROWS (`frames.ts:314`). The
    // throw escaped uncaught into the TUI's form-close path -- `Esc` on the form -- which is
    // the one place an operator cannot avoid.
    //
    // The observable is deliberately the ABSENCE of a throw plus a reported outcome, because
    // "it did not crash" alone would pass on a cancel that silently did nothing.
    const { session, aids } = withSpy(withField(in3270(makeSession(43, 80))));
    const results: { ok: boolean; error?: string }[] = [];
    const run = startTransfer({
      session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
      onProgress: () => {}, onDone: (d) => { results.push(d); },
    });
    expect(run.ok).toBe(true);

    expect(() => { run.cancel!(); }).not.toThrow();

    expect(results).toHaveLength(1);
    expect(results[0]?.error).toMatch(/canceled by user/);
    // NO PF2. There is no CUT frame layout to write into at this geometry and the host never
    // said it was running CUT, so synthesising an abort would put bytes on the wire that no
    // captured session contains -- the rule this module already states for timeouts.
    expect(aids).toEqual([AID.ENTER]);
  });

  it('a canceled run RELEASES the DFT registration, so no retained frame is replayed', () => {
    // The registration happens before priming, so every exit path owns releasing it.
    // `answerRead` replays a DFT engine's retained frame, which at a host that has moved on
    // is unsolicited traffic. `handleClose` clears `dft` too, but a form closed on a LIVE
    // session never reaches it -- so this path must do it itself.
    const { session } = withSpy(withField(in3270(makeSession(24, 80))));
    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });
    expect(session.dftTransfer).toBeDefined();
    run.cancel!();
    expect(session.dftTransfer).toBeUndefined();
  });

  it('builds the DFT engine for the SAME direction, over the same source bytes', () => {
    // Both engines are built over one source buffer, which is what makes this one object
    // rather than a second copy. A send is the direction that can get this wrong: a
    // `DftTransfer` built as `receive` would THROW on the data it was handed
    // (`dft.ts:163-168`), and a `send` built with no data throws too.
    const session = withField(in3270(makeSession(24, 80)));
    vi.spyOn(session, 'sendAID').mockImplementation(() => {});
    const files = fakeFiles({ '/tmp/a.bin': new Uint8Array([1, 2, 3]) });
    const run = startTransfer({
      ...base, session, files, request: aSend('/tmp/a.bin'), command: 'IND$FILE PUT A.BIN',
    });
    expect(run.ok).toBe(true);
    expect(session.dftTransfer?.direction).toBe('send');
    run.cancel!();
  });
});

/**
 * A REAL connection, because deciding is about what arrives from a host.
 *
 * Every test above runs on an UNCONNECTED session with `is3270Mode` mocked, which is enough
 * to test refusals but cannot deliver a frame. These tests need the host to actually write:
 * a DFT transfer arrives as `WriteStructuredField` records through `handleRecord`, and the
 * whole claim under test is about WHEN that happens relative to the driver's own code.
 *
 * Lifted from `core/test/dftSession.test.ts` rather than reinvented, so the wire bytes agree
 * with the tests that pinned the plumbing.
 */
class FakeConnection implements Connection {
  sent: number[] = [];
  onData: ((b: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((e: Error) => void) | undefined;

  write(b: Uint8Array): void { this.sent.push(...b); }
  close(): void { this.onClose?.(); }

  /** Pretend the host sent these bytes. */
  host(...bytes: number[]): void { this.onData?.(Uint8Array.from(bytes)); }

  negotiate(): void {
    this.host(T.IAC, T.DO, O.TERMINAL_TYPE);
    this.host(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE);
    this.host(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
    this.host(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
    this.sent = [];
  }
}

/**
 * A connected, negotiated session sitting at a host-painted prompt, at any geometry.
 *
 * THE HOST HAS TO PAINT THE PROMPT ITSELF, and finding that out cost real time: a freshly
 * connected session is in `X Wait` until the host writes, so `startTransfer` refuses with
 * "keyboard locked" before reaching anything this file is testing. Every test above misses
 * this because an UNCONNECTED session has never been locked -- so `withField`, which just
 * pokes a field attribute in, is not enough here.
 *
 * The unlock is the WCC's keyboard-restore bit (0xc3), not the field: measured, `EraseWrite`
 * with that WCC takes the OIA from "X Wait" to "4 A". Which is exactly the sequence a real
 * host sends to put an operator at a command prompt, so the fixture is not a contrivance.
 */
async function connected(
  rows = 24, cols = 80, extra: Partial<SessionOptions> = {},
): Promise<{ session: Session; conn: FakeConnection }> {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn, rows, cols, ...extra });
  await session.connect('localhost', 3270);
  conn.negotiate();
  expect(session.is3270Mode()).toBe(true);     // REAL, not mocked: the host negotiated it

  // EraseWrite, WCC 0xc3 (restore keyboard + reset MDT), then one unprotected field at 0 --
  // a command prompt. `resize` is not called, so a 43-row session stays at its DEFAULT 24x80
  // unless EWA switches it; `rows`/`cols` above are what size the buffer, per this file's
  // module comment.
  const [hi, lo] = encodeAddress(0, session.screen.size);
  conn.host(SnaCmd.EW, 0xc3, Order.SBA, hi!, lo!, Order.SF, 0x00, T.IAC, T.EOR);
  expect(session.oia.isInhibited()).toBe(false);   // the prompt really did unlock it
  expect(session.screen.isFormatted()).toBe(true);
  return { session, conn };
}

/** `WriteStructuredField` carrying one DFT frame: `L L SFID payload`, then IAC EOR. */
function wsfBytes(payload: number[]): number[] {
  const len = payload.length + 3;
  return [0xf3, (len >> 8) & 0xff, len & 0xff, 0xd0, ...payload, 0xff, 0xef];
}

/** A DFT `Open` payload. The name sits at payload offset 25 (`dftFrames.ts`). */
function openPayload(name = 'FT:DATA'): number[] {
  const p = new Array<number>(0x23 - 3).fill(0x00);
  p[0] = 0x00;
  p[1] = 0x12;
  const padded = name.padEnd(7, ' ');
  for (let i = 0; i < 7; i++) p[25 + i] = padded.charCodeAt(i);
  return p;
}

/** A DFT `Data Insert` carrying these bytes. */
function dataInsert(bytes: number[]): number[] {
  return [
    0x47, 0x04, 0xc0, 0x80, 0x61,
    ((bytes.length + 5) >> 8) & 0xff, (bytes.length + 5) & 0xff, ...bytes,
  ];
}

/**
 * Every record of a complete DFT download, in order: Open, data, Close, then the
 * `FT:MSG` transfer carrying `TRANS03` that reports success.
 *
 * Returned as a list of records rather than run directly, so a caller can choose WHEN to
 * deliver them -- which is the difference between two of the tests below.
 */
function wholeDftDownload(payload = [0x41, 0x42, 0x43]): number[][] {
  return [
    wsfBytes(openPayload()),
    wsfBytes(dataInsert(payload)),
    wsfBytes([0x41, 0x12]),                    // Close
    wsfBytes(openPayload('FT:MSG')),
    wsfBytes(dataInsert([...'TRANS03'].map((c) => c.charCodeAt(0)))),
  ];
}

/**
 * 0x7c is what a real TK5 host plants at `O_SF`: protected (0x20) and numeric (0x10), i.e.
 * `FA_IS_SKIP`. Taken from `core/test/ft/detect.test.ts` rather than composed from
 * `FA.PROTECT | FA.NUMERIC`, so this file agrees with the fixture and with the
 * masks-never-equality reasoning in `isCutFrame`.
 */
const CUT_FRAME_ATTR = 0x7c;

/**
 * Make the HOST paint, over real wire bytes, because that is the only honest way to fire a
 * `screen` event.
 *
 * `Session.emit` is private and there is no test seam, which is correct -- a test-only
 * emitter would let these tests pass against a driver that never sees a real host write.
 * A `Write` with an SBA is the smallest thing that reaches `emit('screen')`.
 *
 * `atSF` plants the auto-skip attribute at `O_SF` and so paints a CUT FRAME; without it the
 * host has painted something that is not one, which is the other case the timeout
 * distinguishes.
 */
function hostPaints(conn: FakeConnection, session: Session, atSF = false): void {
  const addr = atSF ? O_SF : 0;
  const [hi, lo] = encodeAddress(addr, session.screen.size);
  const body = atSF
    ? [Order.SBA, hi!, lo!, Order.SF, CUT_FRAME_ATTR]
    : [Order.SBA, hi!, lo!, 0xc8];       // one character: a host painting anything at all
  conn.host(SnaCmd.W, 0x00, ...body, T.IAC, T.EOR);
}

describe('protocol selection: deciding', () => {
  it('a CUT frame commits to CUT and releases the DFT registration', async () => {
    const { session, conn } = await connected();
    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });
    expect(run.ok).toBe(true);
    expect(session.dftTransfer).toBeDefined();

    // The host paints a CUT frame: an auto-skip attribute at O_SF, which is what
    // `looksLikeCutFrame` tests for. Over real wire bytes, so the screen event is the real
    // one rather than a test-only emitter.
    hostPaints(conn, session, true);

    // RELEASED, or `answerRead` would replay the DFT engine's retained frame at a host now
    // running a CUT transfer.
    expect(session.dftTransfer).toBeUndefined();
    run.cancel!();
  });

  it('a DFT host completes THROUGH transferEnd, with no CUT frame ever painted', async () => {
    // THE TEST THAT CATCHES THE SPIN-TO-TIMEOUT BUG, and the plan was WRONG about the
    // mechanism in a way worth recording, because the wrong version would have failed here
    // and looked like a product bug.
    //
    // The plan says "a DFT transfer produces ZERO screen events, so assert the count is
    // zero". IT IS NOT ZERO: `emit('screen')` fires once per RECORD handled, and a DFT frame
    // arrives as a WriteStructuredField record (`session.ts:897` -- unconditional, after the
    // `transferData` dispatch at `:880`). Measured: five records, five screen events, and the
    // screen BUFFER byte-identical throughout.
    //
    // Which makes the conclusion STRONGER, not weaker. Those events are indistinguishable to
    // `onScreen` from a host painting a menu -- `looksLikeCutFrame` is false for all of them,
    // since nothing was written at O_SF -- so a driver that treated `screen` as its DFT
    // progress signal would see five non-frames and spin to its deadline on a healthy
    // transfer. So what has to be asserted is that completion came through `transferEnd` and
    // that CUT never committed, which is what the `dftTransfer`/`committed` observables below
    // say. The screen COUNT is asserted as non-zero to pin the corrected mechanism.
    const { session, conn } = await connected();
    let screens = 0;
    session.on('screen', () => { screens++; });
    let settle!: (r: { ok: boolean; error?: string; bytes?: number }) => void;
    const done = new Promise<{ ok: boolean; error?: string; bytes?: number }>((r) => {
      settle = r;
    });
    const run = startTransfer({
      session, files: fakeFiles(), request: aReceive('/tmp/got.bin'),
      command: 'IND$FILE GET A.BIN', onProgress: () => {}, onDone: settle,
    });
    expect(run.ok).toBe(true);

    // SNAPSHOT AFTER PRIMING, not before: `startTransfer` types the command and moves the
    // cursor, which is a local change and not the host painting. Taking it earlier compared
    // the typing against the transfer and reported a cursor move as host output.
    const primed = JSON.stringify(session.screen.snapshot());
    const screensAfterPriming = screens;

    for (const record of wholeDftDownload()) conn.host(...record);

    await expect(done).resolves.toMatchObject({ ok: true, bytes: 3 });
    // THE SCREEN EVENTS HAPPENED and painted NOTHING: the corrected mechanism, both halves.
    expect(screens).toBeGreaterThan(screensAfterPriming);
    expect(JSON.stringify(session.screen.snapshot())).toBe(primed);
  });

  it('WRITES THE RECEIVED FILE, reading the bytes off the RESULT', async () => {
    // `DftTransfer` HAS NO `data` ACCESSOR -- the plan's snippet reads `dft.data`, which does
    // not exist (`dft.ts:175-183` is the whole surface). A received payload comes back on
    // `result.data`, the success arm of the `TransferResult` union. Without this test the
    // difference is invisible: `undefined` coalesces to an empty array and the transfer
    // still reports ok, so the operator gets a SUCCESS and a ZERO-BYTE FILE.
    const { session, conn } = await connected();
    const files = fakeFiles();
    let settle!: (r: { ok: boolean; error?: string; bytes?: number }) => void;
    const done = new Promise<{ ok: boolean }>((r) => { settle = r as typeof settle; });

    startTransfer({
      session, files, request: aReceive('/tmp/got.bin'),
      command: 'IND$FILE GET A.BIN', onProgress: () => {}, onDone: settle,
    });
    for (const record of wholeDftDownload([0x41, 0x42, 0x43])) conn.host(...record);

    await expect(done).resolves.toMatchObject({ ok: true });
    expect([...(files.files.get('/tmp/got.bin') ?? [])]).toEqual([0x41, 0x42, 0x43]);
  });

  it('a DFT data frame RE-ARMS the frame deadline, so a long transfer is not killed', async () => {
    /**
     * THE BUG THIS PINS SHIPPED, AND IT TOOK A 200 KB LIVE RUN TO FIND.
     *
     * `armFrameTimer` was called from the CUT path only, so nothing re-armed the per-frame deadline
     * during a DFT transfer -- and the deadline fired. Measured 2026-10-02 against MVS/TSO: a
     * 249-byte file finished well inside the 30-second window and a 200 KB one died with
     * `stalled: no CUT frame from the host within 30s, 0 bytes` while the host was transferring
     * perfectly well. **The message was doubly wrong: nothing was stalled, and nothing was speaking
     * CUT.**
     *
     * Every existing DFT test here completes inside one tick, so none of them could see it -- which
     * is the whole reason the fixture below spends LONGER THAN `frameMs` between frames.
     */
    const { session, conn } = await connected();
    const files = fakeFiles();
    let done: { ok: boolean; error?: string } | undefined;

    vi.useFakeTimers();
    try {
      startTransfer({
        session, files, request: aReceive('/tmp/got.bin'), command: 'IND$FILE GET A.BIN',
        onProgress: () => {}, onDone: (d) => { done = d; },
        // Short, so the test does not take 30 seconds; the RATIO is what matters.
        frameMs: 1000, totalMs: 60_000,
      });

      const records = wholeDftDownload();
      // The Open, then a gap LONGER than the whole deadline, then the rest. Before the fix the
      // timer fired in this gap and the transfer was declared stalled.
      // THE OPEN FRAME FIRST, and the gap after it is the one that matters most: a host that
      // announces a transfer and then thinks for a while is the commonest real pause, and before
      // the fix NOTHING re-armed the deadline there -- `handleTransferData` emits per accepted
      // frame, Open included, which is why re-arming on the event and not on "bytes moved" is the
      // correct hook. Asserting on Open specifically is what proves that.
      // EACH GAP IS SHORTER THAN `frameMs` BUT THE TOTAL IS MUCH LONGER, which is exactly what a
      // real long transfer looks like and exactly what the broken code could not survive: the
      // deadline measures the GAP between frames, so a re-armed timer tolerates any number of
      // them. Before the fix the FIRST gap already exceeded the one-and-only timer, because
      // nothing re-armed it after `startTransfer` set it.
      //
      // A gap LONGER than `frameMs` is a stall BY DEFINITION and must still fail -- that is the
      // timer's job, and the test below this one pins it.
      conn.host(...records[0]!);
      for (const record of records.slice(1)) {
        await vi.advanceTimersByTimeAsync(800);
        expect(done, 'the deadline must not fire while frames keep arriving').toBeUndefined();
        conn.host(...record);
      }
      await vi.advanceTimersByTimeAsync(50);

      expect(done).toMatchObject({ ok: true });
      expect([...(files.files.get('/tmp/got.bin') ?? [])]).toEqual([0x41, 0x42, 0x43]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('A STALLED DFT TRANSFER REPORTS THE BYTES IT MOVED, not CUT\'s zero', async () => {
    /**
     * THE TIMEOUT PATH READ THE WRONG COUNTER, and it cost a whole diagnosis.
     *
     * `finish` picks per engine (`committed === 'dft' ? dft.transferred : cut.bytesTransferred`)
     * but `timeout` interpolated `cut.bytesTransferred` unconditionally -- and on a DFT transfer
     * that counter is ZERO BY CONSTRUCTION, because the CUT engine never ran. So every stalled
     * DFT transfer reported `0 bytes` however much it had moved.
     *
     * **This is not cosmetic: it is why the TSO/DFT 200 KB failure was recorded as "no DFT frames
     * are arriving, so this is not the timer".** That conclusion was drawn from the `0 bytes` in
     * the message, and the message could not have said anything else. The same
     * one-path-reads-it-right-and-another-does-not shape this file's own history already carries.
     *
     * Asserted with frames that DID arrive and then a gap that genuinely stalls, because that is
     * the only state in which the two counters disagree -- and it is exactly the live state.
     */
    const { session, conn } = await connected();
    const files = fakeFiles();
    let done: { ok: boolean; error?: string } | undefined;

    vi.useFakeTimers();
    try {
      startTransfer({
        session, files, request: aReceive('/tmp/got.bin'), command: 'IND$FILE GET A.BIN',
        onProgress: () => {}, onDone: (d) => { done = d; },
        frameMs: 1000, totalMs: 60_000,
      });

      // Open, then a data frame carrying three bytes -- so the DFT engine HAS moved bytes --
      // and then nothing at all, which is a real stall rather than a slow host.
      const records = wholeDftDownload();
      conn.host(...records[0]!);
      conn.host(...records[1]!);
      await vi.advanceTimersByTimeAsync(1200);

      expect(done?.ok).toBe(false);
      expect(done?.error, 'the stall message must report what DFT moved').toMatch(/3 bytes/);
      expect(done?.error, 'and must NOT claim zero, which is CUT\'s counter').not.toMatch(/0 bytes/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports DFT progress, which it used to do only for CUT', async () => {
    // The same silence as the bug above, seen from the operator's side: a DFT transfer reported
    // nothing between its start and its end, and that was written down as correct-by-design. A
    // progress line that never moves is also indistinguishable from a hang, which is the thing the
    // runbook says this window would hide best.
    const { session, conn } = await connected();
    const files = fakeFiles();
    const progress: string[] = [];

    startTransfer({
      session, files, request: aReceive('/tmp/got.bin'), command: 'IND$FILE GET A.BIN',
      onProgress: (t) => { progress.push(t); }, onDone: () => {},
    });
    for (const record of wholeDftDownload()) conn.host(...record);

    expect(progress.length, 'a DFT transfer must report progress at least once').toBeGreaterThan(0);
    expect(progress.some((p) => /\d+ bytes/.test(p))).toBe(true);
  });

  it('notices a DFT transfer that finished BEFORE the first wait', async () => {
    // CHECK STATE FIRST, THEN WAIT. A whole DFT transfer can begin and finish inside record
    // handling -- here, inside `sendAID`'s own call stack -- and a driver that only
    // subscribes afterwards has already missed it. The symptom is a hang indistinguishable
    // from the spin-to-timeout bug above.
    //
    // DRIVEN FROM INSIDE `sendAID`, which is what makes it that case and not a re-run of the
    // test above: the entire transfer is delivered before `startTransfer` has returned, so
    // no listener registered after the send could have seen any of it.
    const { session, conn } = await connected();
    const files = fakeFiles();
    const results: { ok: boolean; error?: string }[] = [];

    const realSendAID = session.sendAID.bind(session);
    vi.spyOn(session, 'sendAID').mockImplementation((aid: number) => {
      realSendAID(aid);
      for (const record of wholeDftDownload()) conn.host(...record);
    });

    const run = startTransfer({
      session, files, request: aReceive('/tmp/got.bin'), command: 'IND$FILE GET A.BIN',
      onProgress: () => {}, onDone: (d) => { results.push(d); },
    });

    // SYNCHRONOUS, deliberately: no `await` between the send and this assertion, so a driver
    // that needed a turn of the event loop to notice would fail here.
    expect(results).toEqual([{ ok: true, bytes: 3 }]);
    expect(run.ok).toBe(true);
    expect([...(files.files.get('/tmp/got.bin') ?? [])]).toEqual([0x41, 0x42, 0x43]);
  });

  it('SUBSCRIBES TO transferEnd BEFORE priming, which is what the dead `dft.complete` replaced', () => {
    // THE PLAN ASKED FOR `if (dft.complete) { onTransferEnd(); return }` AFTER `sendAID`, as a
    // "check state before waiting" guard. It was DELETED as dead code, and this test is what
    // stands in its place -- so read the two together.
    //
    // Why it was dead: nothing between `startDftTransfer` and the listener registration can
    // reach the socket (the intervening lines are closure definitions and `let`s), so
    // `dft.complete` is unfalsifiably false where the plan put it. Its own mutation check could
    // not be made to fail -- removing the block left every test green -- and the spec's rule is
    // explicit: "If nothing does, the call is decoration and should be deleted rather than
    // kept."
    //
    // The REAL invariant is the ORDER, which this asserts directly: `transferEnd` must be
    // subscribed before `sendAID` can deliver anything, because a whole DFT transfer can finish
    // inside that call. The test above drives that case end to end; this one pins the mechanism
    // that makes it work, so a future reshuffle cannot pass by reversing two lines.
    const conn = new FakeConnection();
    const session = new Session({ connect: () => conn, rows: 24, cols: 80 });
    const order: string[] = [];
    const realOn = session.on.bind(session);
    vi.spyOn(session, 'on').mockImplementation((ev, fn) => {
      order.push(`on:${ev}`);
      realOn(ev, fn);
    });
    vi.spyOn(session, 'sendAID').mockImplementation(() => { order.push('sendAID'); });
    vi.spyOn(session, 'is3270Mode').mockReturnValue(true);
    session.screen.setFieldAttribute(0, 0x00);

    startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });

    expect(order.indexOf('on:transferEnd')).toBeGreaterThanOrEqual(0);   // it really subscribed
    expect(order.indexOf('on:transferEnd')).toBeLessThan(order.indexOf('sendAID'));
  });

  it('REMOVES BOTH listeners when a DFT transfer ends', async () => {
    // Two listeners now, not one. The `transferEnd` one is the new leak, and it is invisible
    // except as wasted CPU -- which is why `Session.listenerCount` exists at all.
    const { session, conn } = await connected();
    const screensBefore = session.listenerCount('screen');
    const endsBefore = session.listenerCount('transferEnd');

    startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive('/tmp/got.bin'),
      command: 'IND$FILE GET A.BIN',
    });
    expect(session.listenerCount('transferEnd')).toBe(endsBefore + 1);

    for (const record of wholeDftDownload()) conn.host(...record);

    expect(session.listenerCount('screen')).toBe(screensBefore);
    expect(session.listenerCount('transferEnd')).toBe(endsBefore);
  });

  it('CANCELING A DFT TRANSFER MID-FLIGHT ABORTS IT, keeping the registration alive', async () => {
    // ABORT, NOT ABANDON -- the rule this module states for CUT, applied to DFT, and the two
    // need OPPOSITE handling of the registration. `DftTransfer.cancel` DEFERS: it sets a flag
    // checked on the next inbound frame (`dft.ts:205-208`, matching x3270's `ft_dft.c:225`,
    // `:576`), so the engine must STILL BE REGISTERED for that frame to reach it. Calling
    // `session.cancelDftTransfer()` here -- correct for a host that never spoke -- would
    // discard the engine and leave the host's program waiting for a frame that never comes.
    //
    // MEASURED AS NECESSARY: with this branch removed the whole suite stayed green, which is
    // why the test exists rather than the reasoning alone. The observable is the host's own
    // next frame drawing a USER_CANCEL reply, i.e. the abort really reaching the wire.
    const { session, conn } = await connected();
    const results: { ok: boolean; error?: string }[] = [];
    const run = startTransfer({
      session, files: fakeFiles(), request: aReceive('/tmp/got.bin'),
      command: 'IND$FILE GET A.BIN', onProgress: () => {}, onDone: (d) => { results.push(d); },
    });
    expect(run.ok).toBe(true);

    // The transfer is genuinely under way: Open, then one data frame.
    conn.host(...wsfBytes(openPayload()));
    conn.host(...wsfBytes(dataInsert([0x41, 0x42])));
    expect(session.dftTransfer?.transferred).toBe(2);

    run.cancel!();

    // STILL REGISTERED, which is the whole point -- the abort has been REQUESTED, not sent.
    expect(session.dftTransfer).toBeDefined();
    expect(results).toHaveLength(1);
    expect(results[0]?.error).toMatch(/canceled by user/);

    // And the next inbound frame is what carries it: the engine refuses the data and replies,
    // which is the host being TOLD rather than left waiting.
    conn.sent = [];
    conn.host(...wsfBytes(dataInsert([0x43])));
    expect(conn.sent.length).toBeGreaterThan(0);
    expect(session.dftTransfer).toBeUndefined();     // and the transfer is over
  });

  it('a DFT transfer at 43x80 works, which is the whole point of the branch', async () => {
    // THE PAYOFF. Before this design a 43x80 session could not transfer a file at all: the
    // geometry gate refused before a byte reached the host. DFT has no 24x80 requirement --
    // it is structured fields, not screen scraping -- so this is the case the deletion
    // BOUGHT, and it would be silently lost if a future change reinstated the gate.
    const { session, conn } = await connected(43, 80);
    expect(session.screen.size).toBe(3440);
    const files = fakeFiles();
    let settle!: (r: { ok: boolean }) => void;
    const done = new Promise<{ ok: boolean }>((r) => { settle = r; });

    startTransfer({
      session, files, request: aReceive('/tmp/got.bin'), command: 'IND$FILE GET A.BIN',
      onProgress: () => {}, onDone: settle as never,
    });
    for (const record of wholeDftDownload()) conn.host(...record);

    await expect(done).resolves.toMatchObject({ ok: true });
    expect([...(files.files.get('/tmp/got.bin') ?? [])]).toEqual([0x41, 0x42, 0x43]);
  });
});

describe('BufferSize reaches the engine AND the advertisement', () => {
  /** The LIMIN/LIMOUT pair out of a real Query reply. */
  function advertised(sent: readonly number[]): number | undefined {
    const at = sent.findIndex((b, i) => sent[i - 1] === 0x81 && b === Qcode.DDM);
    if (at < 0) return undefined;
    return (sent[at + 3]! << 8) | sent[at + 4]!;
  }

  it('THE DRIVER CLOSES THE ADVERTISE/CHUNK DIVERGENCE, end to end', async () => {
    // THE TEST FOR THE ORIGINAL BUG, at the level where it actually shipped. Measured before
    // this change: a session built with `dftBufferSize: 4096` advertised 4096 while the
    // engine the driver built chunked by the 16384 default -- because the driver passed no
    // `bufferSize` at all. Both halves are asserted, because either alone would have passed
    // over the bug: the ENGINE must take the keyword's size, and the ADVERTISEMENT must then
    // quote that same number rather than the session default.
    const { session, conn } = await connected(24, 80, { ddm: true, dftBufferSize: 4096 });
    const run = startTransfer({
      ...base, session, files: fakeFiles(),
      request: { ...aReceive(), bufferSize: 512 },
      command: 'IND$FILE GET A.BIN',
    });
    expect(run.ok).toBe(true);

    // 1. The engine chunks by the keyword's size.
    expect(session.dftTransfer?.bufferSize).toBe(512);

    // 2. And the host is told the SAME number, not the session's 4096.
    conn.sent = [];
    conn.host(0xf3, 0x00, 0x05, 0x01, T.IAC, T.IAC, 0x02, T.IAC, T.EOR);
    expect(advertised(conn.sent)).toBe(512);

    run.cancel!();
  });

  it('falls back to the session default when the keyword is absent', async () => {
    // The other arm, and it is what stops the wiring from forcing a size on every transfer:
    // no `BufferSize=` means the engine takes its own default and the advertisement keeps
    // using the session's. Asserting BOTH numbers, because they differ here (16384 vs 4096)
    // and a single-value check could not tell which was being read.
    const { session, conn } = await connected(24, 80, { ddm: true, dftBufferSize: 4096 });
    const run = startTransfer({
      ...base, session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
    });
    expect(run.ok).toBe(true);
    expect(session.dftTransfer?.bufferSize).toBe(16384);   // the engine's own default
    conn.sent = [];
    conn.host(0xf3, 0x00, 0x05, 0x01, T.IAC, T.IAC, 0x02, T.IAC, T.EOR);
    // THE ENGINE'S size wins once a transfer is registered, per x3270's do_qr_ddm -- so this
    // is 16384, NOT the session's 4096. Pinned because it is the surprising half: registering
    // a transfer changes what a subsequent Query answers.
    expect(advertised(conn.sent)).toBe(16384);
    run.cancel!();
  });
});

describe('the timeout message reports what was OBSERVED', () => {
  it('names -ddm on when nothing arrived and DDM was never advertised', async () => {
    // EARNS ITS PLACE: forgetting `-ddm on` will be the commonest failure once DFT works,
    // because a host that speaks only DFT cannot CHOOSE DFT unless we advertised QCODE 0x95.
    // Without this the operator sees a bare timeout and no reason to suspect a flag.
    vi.useFakeTimers();
    try {
      // `ddm: false` EXPLICITLY, since the 2026-09-29 flip made the default ON -- a bare
      // `connected()` now advertises, so this row would never fire. The row itself is still
      // worth keeping: `-ddm off` is how the CUT measurements reproduce, and an operator who
      // set it and then wonders why DFT never happens is exactly who needs telling.
      const { session } = await connected(24, 80, { ddm: false });
      expect(session.ddmAdvertised).toBe(false);
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).toMatch(/-ddm on/);
      expect(done?.error).toMatch(/Attn or Clear/);   // the recovery still leads
    } finally {
      vi.useRealTimers();
    }
  });

  it('does NOT name -ddm on when DDM WAS advertised', async () => {
    // The other half, and the one that stops the clause becoming noise printed on every
    // timeout. Without it the message would advise a flag the operator already set.
    vi.useFakeTimers();
    try {
      const { session } = await connected(24, 80, { ddm: true });
      expect(session.ddmAdvertised).toBe(true);
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).not.toMatch(/-ddm on/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the GEOMETRY when screens arrived and none was a CUT frame', async () => {
    // THE FALLBACK ROW, and it is a fallback on purpose. Measured on VM/370: MECAFF answers
    // `IND$FILE requires a MECAFF connected 3270 terminal` and CMS recovers in about a
    // second, so the HOST'S OWN TEXT usually arrives and is better than ours. This row is
    // for a CUT-only host at 43x80 that goes quiet instead.
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected(43, 80);
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      // The host paints SOMETHING -- a refusal, a menu -- but never a CUT frame.
      hostPaints(conn, session);
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).toMatch(/43x80/);
      expect(done?.error).not.toMatch(/-ddm on/);   // screens DID arrive, so not that row
    } finally {
      vi.useRealTimers();
    }
  });

  it('says neither thing when screens arrived at 24x80, because both would mislead', async () => {
    // A 24x80 host painting non-frames is a host that ignored the command -- wrong panel,
    // IND$FILE not installed. Blaming the geometry would be false and blaming -ddm would be
    // irrelevant, so the message stays bare rather than guessing.
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected(24, 80);
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'x',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      hostPaints(conn, session);
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).not.toMatch(/-ddm on/);
      expect(done?.error).not.toMatch(/24x80/);
      expect(done?.error).toMatch(/Attn or Clear/);
    } finally {
      vi.useRealTimers();
    }
  });
});


/**
 * The host writes these 1-based rows of text, over real wire bytes. WCC 0xc3 restores the
 * keyboard, which is what a host returning to its prompt does; 0x00 leaves it locked.
 */
function hostWritesRows(
  conn: FakeConnection, session: Session, rowsText: Record<number, string>, wcc = 0xc3,
): void {
  const body: number[] = [];
  for (const [row, text] of Object.entries(rowsText)) {
    const [hi, lo] = encodeAddress(session.screen.fromRowCol(Number(row), 1), session.screen.size);
    body.push(Order.SBA, hi!, lo!, ...[...text].map((c) => cp037.fromUnicode(c)));
  }
  conn.host(SnaCmd.W, wcc, ...body, T.IAC, T.EOR);
}

describe('a transfer that NEVER STARTED says so, in x3270\'s words and the host\'s', () => {
  // Owner's decision 2026-11-12 (option A). Before it, every one of these said "press Attn or
  // Clear: host may still be transferring" -- false when no frame of either protocol ever came.

  it("quotes MECAFF's refusal and does not claim the host is transferring", async () => {
    // PROVENANCE: docs/live-testing.md:757-759, VM/370 CMS 2026-09-25 -- MECAFF answered
    // "Error: IND$FILE requires a MECAFF connected 3270 terminal", "... aborting", then
    // "Ready(00032)", with zero CUT and zero 0xd0 frames. The row positions are ours.
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE PUT FORM TEST A',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      hostWritesRows(conn, session, {
        2: 'Error: IND$FILE requires a MECAFF connected 3270 terminal',
        3: '... aborting',
        4: 'Ready(00032)',
      });
      expect(session.oia.isInhibited()).toBe(false);   // back at its prompt
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.ok).toBe(false);
      expect(done?.error).toBe(
        'transfer did not start within 1s (we offered CUT or DFT); the host wrote: '
          + '"Error: IND$FILE requires a MECAFF connected 3270 terminal" / "... aborting" / "Ready(00032)"',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('a host that answered only READY is quoted, and no Attn/Clear advice is given', async () => {
    // TSO's prompt (live-testing.md:4228). The typed command on row 1 is in the BEFORE snapshot,
    // so it is not mistaken for host output.
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: "IND$FILE GET 'HERC01.A.BIN'",
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      hostWritesRows(conn, session, { 2: 'READY' });
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).toBe('transfer did not start within 1s (we offered CUT or DFT); the host wrote: "READY"');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a silent host still times out, says it wrote nothing, and keeps Attn/Clear (keyboard locked)', async () => {
    vi.useFakeTimers();
    try {
      const { session } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(900);
      expect(done, 'not before the deadline').toBeUndefined();
      await vi.advanceTimersByTimeAsync(300);
      expect(session.oia.isInhibited()).toBe(true);
      expect(done?.error).toBe(
        'press Attn or Clear: transfer did not start within 1s (we offered CUT or DFT); the host wrote nothing',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('a DFT transfer that OPENED and then stalled keeps the may-still-be-transferring wording', async () => {
    // It DID start: the host is in transfer mode, so the old message is the true one.
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      conn.host(...wholeDftDownload()[0]!);   // the Open, and then nothing
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).toMatch(/^press Attn or Clear: host may still be transferring\. stalled/);
      expect(done?.error).not.toMatch(/did not start/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a CUT transfer that committed and then stalled keeps the may-still-be-transferring wording', async () => {
    vi.useFakeTimers();
    try {
      const { session, conn } = await connected();
      let done: { ok: boolean; error?: string } | undefined;
      startTransfer({
        session, files: fakeFiles(), request: aReceive(), command: 'IND$FILE GET A.BIN',
        onProgress: () => {}, onDone: (d) => { done = d; }, frameMs: 1000, totalMs: 5000,
      });
      // FT_CONTROL_CODE / HOST_ACK, the host's "ready" frame, built the way the CLI's
      // `controlCode` helper builds it: a real CUT frame that starts a transfer and ends nothing.
      const [shi, slo] = encodeAddress(O_SF, 1920);
      const cell = (addr: number, v: number): number[] => [Order.SBA, ...encodeAddress(addr, 1920), v];
      conn.host(
        SnaCmd.EW, 0x02,
        ...cell(O_FRAME_TYPE, FrameType.CONTROL_CODE), ...cell(O_CC_FRAME_SEQ, to6(0)),
        ...cell(O_CC_STATUS_CODE, (StatusCode.HOST_ACK >> 8) & 0xff),
        ...cell(O_CC_STATUS_CODE + 1, StatusCode.HOST_ACK & 0xff),
        Order.SBA, shi!, slo!, Order.SF, CUT_FRAME_ATTR, T.IAC, T.EOR,
      );
      expect(done, 'HOST_ACK starts the transfer and ends nothing').toBeUndefined();
      await vi.advanceTimersByTimeAsync(1200);
      expect(done?.error).toMatch(/^press Attn or Clear: host may still be transferring\. stalled/);
      expect(done?.error).not.toMatch(/did not start/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ascii line ends, end to end through startTransfer (x3270 cr_flag)', () => {
  const ascii = (r: TransferRequest, cr: TransferRequest['cr'] = 'auto'): TransferRequest => ({ ...r, mode: 'ascii', cr });

  async function receive(request: TransferRequest, payload: number[]): Promise<number[]> {
    const { session, conn } = await connected();
    const files = fakeFiles();
    let settle!: (r: { ok: boolean }) => void;
    const done = new Promise<{ ok: boolean }>((r) => { settle = r; });
    startTransfer({ session, files, request, command: 'IND$FILE GET A.TXT', onProgress: () => {}, onDone: settle });
    for (const record of wholeDftDownload(payload)) conn.host(...record);
    await expect(done).resolves.toMatchObject({ ok: true });
    return [...(files.files.get(request.localFile) ?? [])];
  }

  const CRLF_TEXT = [0x41, 0x0d, 0x0a, 0x42, 0x0d, 0x0a, 0x1a];

  it('a DFT ascii receive strips CR and ^Z, for Cr=auto, remove and add alike', async () => {
    for (const cr of ['auto', 'remove', 'add'] as const) {
      expect(await receive(ascii(aReceive('/tmp/t.txt'), cr), CRLF_TEXT), cr).toEqual([0x41, 0x0a, 0x42, 0x0a]);
    }
  });

  it('Cr=keep and binary mode write the bytes untouched', async () => {
    expect(await receive(ascii(aReceive('/tmp/k.txt'), 'keep'), CRLF_TEXT)).toEqual(CRLF_TEXT);
    expect(await receive(aReceive('/tmp/b.bin'), CRLF_TEXT)).toEqual(CRLF_TEXT);
  });

  it('a DFT ascii send puts a CR before each bare LF on the wire', async () => {
    const { session, conn } = await connected();
    const files = fakeFiles({ '/tmp/up.txt': Uint8Array.of(0x41, 0x0a, 0x42, 0x0a) });
    startTransfer({ session, files, request: ascii(aSend('/tmp/up.txt')), command: 'IND$FILE PUT A.TXT', onProgress: () => {}, onDone: () => {} });
    conn.host(...wsfBytes(openPayload()));
    conn.sent = [];
    conn.host(...wsfBytes([0x46, 0x11]));                 // DftRequest.GET (core/src/ft/dftFrames.ts)
    const hex = conn.sent.map((x) => x.toString(16).padStart(2, '0')).join(' ');
    expect(hex).toContain('41 0d 0a 42 0d 0a');
    // And the local file itself is untouched: the conversion is on the way out, not a rewrite.
    expect([...files.files.get('/tmp/up.txt')!]).toEqual([0x41, 0x0a, 0x42, 0x0a]);
  });
});

/**
 * The ascii transfer remap, end to end through `startTransfer` (x3270's `remap_flag`).
 *
 * Modelled on "ascii line ends, end to end through startTransfer" above, reusing its helpers
 * (`connected`, `fakeFiles`, `wholeDftDownload`, `wsfBytes`, `openPayload`, `aReceive`, `aSend`).
 * The page is set with `session.setCodePage` AFTER `connected()` returns, because `connected`
 * negotiates and unlocks the keyboard against whatever page the session already has.
 */
describe('ascii transfer remap, end to end through startTransfer (x3270 remap_flag)', () => {
  const utf8 = (s: string): number[] => [...new TextEncoder().encode(s)];
  const toHex = (n: number): string => n.toString(16).padStart(2, '0');
  const cp273 = (): CodePage => CODE_PAGES.get('cp273')!;

  /** The host's own table-mapped bytes for ÄÖÜß[]{}, measured against our tables (Task 1). */
  const CP273_PAYLOAD = [0x4a, 0xe0, 0x5a, 0xa1, 0x63, 0xfc, 0x43, 0xdc].map((e) => I_FT2ASC[e]!);

  async function receiveUnder(
    request: TransferRequest, payload: number[], setPageAfterStart?: CodePage,
  ): Promise<number[]> {
    const { session, conn } = await connected();
    session.setCodePage(cp273());
    const files = fakeFiles();
    let settle!: (r: { ok: boolean }) => void;
    const done = new Promise<{ ok: boolean }>((r) => { settle = r; });
    startTransfer({ session, files, request, command: 'IND$FILE GET A.TXT', onProgress: () => {}, onDone: settle });
    // TEST 5'S HOOK: a page change made AFTER the transfer has started and BEFORE the data frame
    // arrives must not be seen -- the page is read once, at the top of `startTransfer`.
    if (setPageAfterStart !== undefined) session.setCodePage(setPageAfterStart);
    for (const record of wholeDftDownload(payload)) conn.host(...record);
    await expect(done).resolves.toMatchObject({ ok: true });
    return [...(files.files.get(request.localFile) ?? [])];
  }

  const ascii = (r: TransferRequest, remap: boolean): TransferRequest => ({ ...r, mode: 'ascii', remap });

  it('1. a DFT ascii receive under cp273 remaps the host bytes to UTF-8', async () => {
    const bytes = await receiveUnder(
      ascii(aReceive('/tmp/remap1.txt'), true), [...CP273_PAYLOAD, 0x0d, 0x0a, 0x1a]);
    expect(bytes).toEqual(utf8('ÄÖÜß[]{}\n'));
  });

  it('2. the same receive with remap: false writes the host bytes with CR and SUB stripped '
    + '(today\'s behavior, unaffected by the page)', async () => {
    const bytes = await receiveUnder(
      ascii(aReceive('/tmp/remap2.txt'), false), [...CP273_PAYLOAD, 0x0d, 0x0a, 0x1a]);
    // `fromHost` (lineEnds.ts) strips CR and SUB only -- the LF stays, as it does for every
    // other line-ends test in this file.
    expect(bytes).toEqual([...CP273_PAYLOAD, 0x0a]);
  });

  it('3. a DFT ascii send of utf8(\'Ä\\n\') under cp273 puts a CR before the remapped LF', async () => {
    const { session, conn } = await connected();
    session.setCodePage(cp273());
    const files = fakeFiles({ '/tmp/up273.txt': Uint8Array.from(utf8('Ä\n')) });
    startTransfer({
      session, files, request: ascii(aSend('/tmp/up273.txt'), true),
      command: 'IND$FILE PUT A.TXT', onProgress: () => {}, onDone: () => {},
    });
    conn.host(...wsfBytes(openPayload()));
    conn.sent = [];
    conn.host(...wsfBytes([0x46, 0x11]));                 // DftRequest.GET
    const sentHex = conn.sent.map(toHex).join(' ');
    expect(sentHex).toContain(`${toHex(I_FT2ASC[0x4a]!)} 0d 0a`);
  });

  it('4. a DFT ascii send of utf8(\'\\u008e\') puts a BARE 0x0a on the wire, with no 0x0d before '
    + 'it -- the layer-order case (remap OUTSIDE withLineEnds)', async () => {
    const { session, conn } = await connected();
    session.setCodePage(cp273());
    const files = fakeFiles({ '/tmp/up8e.txt': Uint8Array.from(utf8('\u008e')) });
    startTransfer({
      session, files, request: ascii(aSend('/tmp/up8e.txt'), true),
      command: 'IND$FILE PUT A.TXT', onProgress: () => {}, onDone: () => {},
    });
    conn.host(...wsfBytes(openPayload()));
    conn.sent = [];
    conn.host(...wsfBytes([0x46, 0x11]));                 // DftRequest.GET
    // The WHOLE GET-reply frame, byte for byte -- not `toContain`, which would also pass on
    // `0d 0a`. Built from `onGet` (core/src/ft/dft.ts) and the constants it cites
    // (core/src/ft/dftFrames.ts): AID.SF(0x88), the SF length, Sfid.TRANSFER_DATA(0xd0),
    // DftReply.GET(0x4605), DftHeader.RECNUM(0x6306) + record #1 (reset to 1 by the Open
    // above), DftHeader.NOT_COMPRESSED(0xc080), DftHeader.BEGIN_DATA(0x61), the 1-byte data
    // length (6 = 1 data byte + LENGTH_OVERHEAD), the ONE data byte, then telnet's IAC EOR.
    expect(conn.sent).toEqual([
      0x88, 0x00, 0x11, 0xd0, 0x46, 0x05, 0x63, 0x06, 0x00, 0x00, 0x00, 0x01,
      0xc0, 0x80, 0x61, 0x00, 0x06, 0x0a,
      0xff, 0xef,
    ]);
  });

  it('5. the page is read once, when the transfer starts: a later setCodePage before the data '
    + 'frame arrives does not change the decode', async () => {
    const bytes = await receiveUnder(
      ascii(aReceive('/tmp/remap5.txt'), true), [...CP273_PAYLOAD, 0x0d, 0x0a, 0x1a], cp037);
    expect(bytes).toEqual(utf8('ÄÖÜß[]{}\n'));
  });
});
