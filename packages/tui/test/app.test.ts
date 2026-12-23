import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AckAid, AID, BIND_OFF, BIND_RU, resolve, Session, SnaCmd, TelnetCmd as T, TelnetOpt as O,
  TelnetSubopt as S, Tn3270eDataType, Tn3270eFunc, Tn3270eOp, WCC,
  type Connection, type GeometrySetting,
} from '@tn3270/core';
import {
  applicable, KEYPAD_KEYS, TERMINAL_BINDINGS, TRANSFER_FIELDS, type Action, type TransferFiles,
} from '@tn3270/frontend';
import { App, type HostProcess, type InputStream, type OutputStream } from '../src/app.js';
import { measureTerminal } from '../src/render.js';
import { OVERLAY_KEYS, overlayLines } from '../src/keypadOverlay.js';
import { MOUSE_OFF, MOUSE_ON } from '../src/mouse.js';

/**
 * A real `Session`, never a mock, with a fake socket.
 *
 * A fresh unconnected Session already accepts typing (measured: `typeString('A')`
 * returns true and lands in cell 0), so the input path can be asserted against
 * the REAL keyboard and screen. Mocking `Keyboard` here would only prove that
 * app.ts calls the method the test told it to expect.
 */
function makeSession(): Session {
  const conn: Connection = {
    write: () => {}, close: () => {},
    onData: undefined, onClose: undefined, onError: undefined,
  };
  return new Session({ connect: () => conn });
}

class FakeStdin implements InputStream {
  raw: boolean | undefined;
  rawCalls: boolean[] = [];
  resumed = 0;
  paused = 0;
  listener: ((chunk: Uint8Array) => void) | undefined;
  setRawMode(on: boolean): void { this.raw = on; this.rawCalls.push(on); }
  resume(): void { this.resumed++; }
  pause(): void { this.paused++; }
  on(_event: 'data', listener: (chunk: Uint8Array) => void): void { this.listener = listener; }
}

class FakeStdout implements OutputStream {
  written: string[] = [];
  // Mutable, because a terminal resize is exactly a change to these two numbers
  // and App must re-read them rather than caching them at start().
  constructor(public rows = 25, public columns = 80) {}
  write(text: string): void { this.written.push(text); }
  get all(): string { return this.written.join(''); }
  resize(rows: number, columns: number): void { this.rows = rows; this.columns = columns; }
}

class FakeHost implements HostProcess {
  handlers = new Map<string, ((arg?: unknown) => void)[]>();
  exits: number[] = [];
  errors: string[] = [];
  stderr = { write: (text: string) => { this.errors.push(text); } };
  on(event: string, listener: (arg?: unknown) => void): void {
    const list = this.handlers.get(event) ?? [];
    list.push(listener);
    this.handlers.set(event, list);
  }
  exit(code: number): void { this.exits.push(code); }
  fire(event: string, arg?: unknown): void {
    for (const fn of this.handlers.get(event) ?? []) fn(arg);
  }
}

interface Harness {
  app: App; session: Session; stdin: FakeStdin; stdout: FakeStdout; host: FakeHost;
}

function harness(rows = 25, cols = 80, hint?: string): Harness {
  const session = makeSession();
  const stdin = new FakeStdin();
  const stdout = new FakeStdout(rows, cols);
  const host = new FakeHost();
  const app = new App({ session, stdin, stdout, host, depth: 0, ...(hint !== undefined ? { hint } : {}) });
  return { app, session, stdin, stdout, host };
}

/**
 * Like `harness()`, but CONNECTED AND UNLOCKED -- the shape `alarmHarness` below already uses,
 * needed here for a different reason since keyboard-semantics Task 9.
 *
 * `App.onInput` eventually reaches `applyAction`, which now routes every `KeyAction` -- a typed
 * character included -- through `Session.run`. `run` drops the action outright while
 * `!isConnected()`, and before this task that distinction never mattered here: `applyAction`
 * called `Keyboard.typeString`/`Session.sendAID` directly, with no connection test of its own,
 * so a `harness()` that never connected typed and sent exactly as a connected one would. Most of
 * this file's dispatch-level tests need a connected, UNLOCKED session now, not merely a
 * connected one: `run` QUEUES rather than performs an action while the OIA is still
 * `AwaitingFirstWrite`, true immediately after `connect()` and before any host write restores
 * the keyboard.
 *
 * NO FIELD IS SENT, deliberately: an Erase/Write with WCC 0xc3 (keyboard-restore) and nothing
 * else leaves the screen exactly as unformatted and as blank as it already was under the old,
 * connectionless setup, so every typed-character assertion in this file sees the identical
 * starting state it always did -- only the lock state changed.
 *
 * `hostWrite` ON THE RETURNED HARNESS lets a test unlock the keyboard a SECOND time, after an
 * AID has locked it again (`sendAID`'s `SystemWait`) -- a real host's next write, simulated the
 * same way the initial unlock above is.
 */
async function unlockedHarness(
  rows = 25, cols = 80,
): Promise<Harness & { hostWrite(...bytes: number[]): void }> {
  const conn: Connection = {
    write: () => {}, close: () => {}, onData: undefined, onClose: undefined, onError: undefined,
  };
  const session = new Session({ connect: () => conn });
  const stdin = new FakeStdin();
  const stdout = new FakeStdout(rows, cols);
  const host = new FakeHost();
  const app = new App({ session, stdin, stdout, host, depth: 0 });
  await session.connect('h', 23);
  const hostWrite = (...bytes: number[]): void => { conn.onData?.(Uint8Array.from(bytes)); };
  hostWrite(T.IAC, T.DO, O.TERMINAL_TYPE);
  hostWrite(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE);
  hostWrite(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
  hostWrite(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
  hostWrite(SnaCmd.EW, 0xc3, T.IAC, T.EOR);
  return { app, session, stdin, stdout, host, hostWrite };
}

/** The resolved text of one cell, straight from the real screen. */
function cellText(session: Session, index: number): string {
  return resolve(session.screen.snapshot(), {})[index]!.text;
}

const ALT_ON = '\x1b[?1049h';
const ALT_OFF = '\x1b[?1049l';

describe('the minimum geometry, which now matches c3270', () => {
  it('RUNS in a terminal with no room for the OIA, rather than refusing', () => {
    // 80x24 is the commonest terminal size there is, and we used to refuse it. The
    // screen is mandatory, the OIA is not -- c3270/screen.c:895 drops the status
    // line the same way. This is the behavior change the relaxed tooSmall exists
    // for, asserted at the App level because that is where a user meets it.
    const h = harness(24, 80);
    expect(() => h.app.start()).not.toThrow();
    expect(h.stdin.raw).toBe(true);
    expect(h.stdout.all).toContain(ALT_ON);
  });

  it('draws no status line when there is no room for one', () => {
    const h = harness(24, 80);
    h.app.start();
    expect(h.stdout.all).not.toContain('\x1b[25;1H');
  });

  it('still refuses a terminal that cannot hold the screen itself', () => {
    expect(() => harness(23, 80).app.start()).toThrow(/needs at least 80x24/);
    expect(() => harness(24, 79).app.start()).toThrow(/needs at least 80x24/);
  });

  it('does NOT enter raw mode or the alternate buffer when it refuses', () => {
    // The refusal must not itself wreck the terminal: if raw mode were entered
    // before the geometry check, a user in too small a window would get an
    // exception AND a terminal with no echo, and the exception would be the less
    // serious half of that.
    const h = harness(23, 80);
    expect(() => h.app.start()).toThrow();
    expect(h.stdin.rawCalls).toEqual([]);
    expect(h.stdout.all).not.toContain(ALT_ON);
  });
});

describe('centering, border and cursor', () => {
  it('centers the screen in a roomy terminal instead of hugging the corner', () => {
    // A JupyterLab terminal is essentially never 80x24, so this is the common case.
    const h = harness(40, 100);
    h.app.start();
    // 24-row screen + OIA + both borders + the hint = 28 in 40 rows -> 6 spare above,
    // +1 for the hint and +1 for the top border, so the screen's first row is row 9.
    expect(h.stdout.all).toContain('\x1b[9;11H');
    expect(h.stdout.all).not.toContain('\x1b[1;1H\x1b[');
  });

  it('draws the key-binding hint above the screen when a row is spare', () => {
    const h = harness(40, 100, 'tn3270: Ctrl-] quits');
    h.app.start();
    expect(h.stdout.all).toContain('Ctrl-] quits');
  });

  it('draws no hint in a terminal with no spare row for one', () => {
    // 26 rows takes the OIA and the bottom border and has nothing left, so the hint
    // has to come from main.ts's printed line instead.
    const h = harness(26, 100, 'tn3270: Ctrl-] quits');
    h.app.start();
    expect(h.stdout.all).not.toContain('Ctrl-] quits');
  });

  it('draws a border when there is room', () => {
    const h = harness(40, 100);
    h.app.start();
    expect(h.stdout.all).toContain('\u250c');   // top-left corner
    expect(h.stdout.all).toContain('\u2518');   // bottom-right corner
  });

  it('draws no border in a terminal that only fits the screen', () => {
    const h = harness(24, 80);
    h.app.start();
    expect(h.stdout.all).not.toContain('\u2500');
    expect(h.stdout.all).not.toContain('\u2502');
  });

  it('makes the cursor visible, and restores it on exit', () => {
    // A block cursor in a color of its own; on the old dark-gray background the
    // cursor was effectively invisible. OSC 12 is best-effort -- a terminal that
    // does not implement it ignores the sequence -- so the shape is set too.
    const h = harness();
    h.app.start();
    expect(h.stdout.all).toContain('\x1b]12;');   // set cursor color
    expect(h.stdout.all).toMatch(/\x1b\[\d q/);   // DECSCUSR shape
    const before = h.stdout.all;
    h.app.restore();
    const added = h.stdout.all.slice(before.length);
    expect(added).toContain('\x1b]112');          // reset cursor color
    expect(added).toMatch(/\x1b\[0 q/);           // reset cursor shape
  });
});

describe('terminal resize (SIGWINCH)', () => {
  it('registers a SIGWINCH handler', () => {
    const h = harness();
    h.app.start();
    expect(h.host.handlers.get('SIGWINCH')?.length ?? 0).toBeGreaterThan(0);
  });

  it('repaints in full when the terminal grows', () => {
    // Every cursor address the diff remembers was computed for the old layout, so
    // a resize must invalidate rather than diff across it.
    const h = harness(24, 80);
    h.app.start();
    h.session.keyboard.typeString('AB');
    const before = h.stdout.written.length;
    h.stdout.resize(30, 80);
    h.host.fire('SIGWINCH');
    const emitted = h.stdout.written.slice(before).join('');
    expect(emitted).toContain('AB');            // full repaint, not an empty diff
    expect(emitted).toMatch(/\x1b\[\d+;\d+H\x1b\[0m/);   // and the OIA now has a home
  });

  it('stops painting and says why when the terminal shrinks below the screen', () => {
    const h = harness(30, 80);
    h.app.start();
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    expect(h.stdout.all.toLowerCase()).toContain('too small');
    const after = h.stdout.written.length;
    h.session.keyboard.typeString('XYZ');
    h.app.onInput(Uint8Array.from([0x41]));
    // Suspended: no 3270 cells may be painted into a terminal that cannot hold
    // them, because a clipped screen silently hides the host's data.
    expect(h.stdout.written.length).toBe(after);
  });

  it('resumes with a full repaint when the terminal grows back', () => {
    const h = harness(30, 80);
    h.app.start();
    h.session.keyboard.typeString('AB');
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    const before = h.stdout.written.length;
    h.stdout.resize(30, 80);
    h.host.fire('SIGWINCH');
    const emitted = h.stdout.written.slice(before).join('');
    expect(emitted).toContain('AB');
  });

  it('repaints on resume even when the 3270 screen did not change', () => {
    // Found by mutation: dropping `if (wasSuspended) invalidate()` left every test
    // green, because the earlier resume test happened to have a screen change to
    // emit. The requirement is independent of the 3270 screen -- the TERMINAL was
    // overwritten by the too-small message, so the remembered screen is a lie about
    // what the user can see, and only a full repaint fixes it.
    const h = harness(30, 80);
    h.app.start();
    h.session.keyboard.typeString('AB');
    h.app.onInput(Uint8Array.from([0x1b, 0x5b, 0x43]));   // right arrow, forces a draw
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    const before = h.stdout.written.length;
    h.stdout.resize(30, 80);                              // grow back, screen unchanged
    h.host.fire('SIGWINCH');
    expect(h.stdout.written.slice(before).join('')).toContain('AB');
  });

  it('does not repeat the too-small message on a spurious SIGWINCH', () => {
    // Also found by mutation: the no-change guard emits nothing either way while
    // RUNNING, so only the suspended case can pin it -- without the guard, every
    // spurious signal rewrites the message and clears the terminal again, which
    // flickers indefinitely on terminals that emit them freely.
    const h = harness(30, 80);
    h.app.start();
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    const after = h.stdout.written.length;
    h.host.fire('SIGWINCH');
    h.host.fire('SIGWINCH');
    expect(h.stdout.written.length).toBe(after);
  });

  it('ignores a SIGWINCH that did not actually change the size', () => {
    // Terminals emit these; a full repaint per spurious signal would flicker.
    const h = harness();
    h.app.start();
    const before = h.stdout.written.length;
    h.host.fire('SIGWINCH');
    expect(h.stdout.written.length).toBe(before);
  });
});

describe('start', () => {
  it('enters raw mode, switches to the alternate buffer and draws', () => {
    const h = harness();
    h.app.start();
    expect(h.stdin.raw).toBe(true);
    expect(h.stdin.resumed).toBe(1);
    expect(h.stdout.all).toContain(ALT_ON);
    expect(h.stdout.all.length).toBeGreaterThan(ALT_ON.length);   // something drawn
  });

  it('wires a stdin data listener', () => {
    const h = harness();
    h.app.start();
    expect(h.stdin.listener).toBeTypeOf('function');
  });
});

describe('raw mode is restored on EVERY exit path', () => {
  // This is the one requirement in this package whose failure mode is a wrecked
  // terminal, recoverable only by typing `stty sane` blind. Each path is pinned
  // separately, because registering five of six is the likely defect and it
  // cannot be seen by using the program normally.
  const paths = ['exit', 'uncaughtException', 'unhandledRejection', 'SIGINT', 'SIGTERM', 'SIGHUP'];

  it('registers a handler for all six', () => {
    const h = harness();
    h.app.start();
    for (const p of paths) {
      expect(h.host.handlers.get(p)?.length ?? 0, p).toBeGreaterThan(0);
    }
  });

  it.each(paths)('restores the terminal when %s fires', (path) => {
    const h = harness();
    h.app.start();
    h.host.fire(path, path === 'exit' ? undefined : new Error('boom'));
    expect(h.stdin.raw, path).toBe(false);
    expect(h.stdout.all, path).toContain(ALT_OFF);
  });

  it('exits 0 on a signal and 1 on an exception, reporting the error', () => {
    const h1 = harness();
    h1.app.start();
    h1.host.fire('SIGINT');
    expect(h1.host.exits).toEqual([0]);

    const h2 = harness();
    h2.app.start();
    h2.host.fire('uncaughtException', new Error('boom'));
    expect(h2.host.exits).toEqual([1]);
    expect(h2.host.errors.join('')).toContain('boom');
  });

  it('is idempotent: two restores leave the alternate buffer once', () => {
    const h = harness();
    h.app.start();
    h.app.restore();
    h.app.restore();
    const leaves = h.stdout.all.split(ALT_OFF).length - 1;
    expect(leaves).toBe(1);
    expect(h.stdin.paused).toBe(1);
    expect(h.stdin.rawCalls).toEqual([true, false]);
  });
});

describe('quitting', () => {
  it('Ctrl-Q restores the terminal and exits 0: the quit every keyboard layout can type', () => {
    // Ctrl-] needs AltGr on German and French layouts, and whether a terminal then sends 0x1d is
    // the terminal's business. 0x11 is a letter chord; raw mode turns IXON off, so it arrives.
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x11]));
    expect(h.stdin.raw).toBe(false);
    expect(h.stdout.all).toContain(ALT_OFF);
    expect(h.host.exits).toEqual([0]);
  });

  it("the Ctrl-K list's last line, Quit, restores the terminal and exits 0", () => {
    // Through the TUI's own quit path: `applyAction` THROWS on `quit`, so firing it the way the
    // other list lines fire would crash on the keystroke instead of quitting.
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x0b]));
    for (let i = 0; i < 80; i++) h.app.onInput(Uint8Array.from([0x1b, 0x5b, 0x42])); // Down, clamped at the end
    h.app.onInput(Uint8Array.from([0x0d]));
    expect(h.stdin.raw).toBe(false);
    expect(h.host.exits).toEqual([0]);
  });

  it('Ctrl-] restores the terminal and exits 0', () => {
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1d]));
    expect(h.stdin.raw).toBe(false);
    expect(h.stdout.all).toContain(ALT_OFF);
    expect(h.host.exits).toEqual([0]);
  });

  it('paints NOTHING after quitting, even if a screen event arrives', () => {
    // host.exit() does not stop the current turn, and in a test it stops nothing
    // at all, so an already-queued screen event can reach draw() after the
    // terminal has been handed back. Painting 3270 cells over the user's shell
    // prompt is the visible symptom. This is what the `quitting` flag is for.
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1d]));
    const after = h.stdout.written.length;
    h.session.keyboard.typeString('ZZZ');
    h.app.onInput(Uint8Array.from([0x41]));
    expect(h.stdout.written.length).toBe(after);
  });
});

/**
 * THE HOST'S ALARM (core's `'alarm'` event, Task 5 of the blink/intensify/bell plan): BEL, or
 * with `-visualbell` a reverse-screen flash (DECSCNM on, then off 100ms later) instead -- as
 * xterm's own visual bell does. See `app.ts`'s `session.on('alarm', ...)`.
 *
 * FIRED FOR REAL, not synthesized by calling a private method: `conn.host(...)` plays the WCC
 * sound-alarm bit (`WCC.SOUND_ALARM`, 0x04) through a connected, negotiated `Session` exactly as
 * `core/test/session.test.ts` does, so this proves the whole path from the wire to `stdout`, the
 * same standard every other `harness()` test in this file holds input and screen events to.
 */
describe('the host alarm', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  interface AlarmHarness extends Harness {
    /** Play the WCC sound-alarm bit through the (already connected, negotiated) session. */
    fireAlarm(): void;
  }

  /** Like `harness()`, but with a real `Connection` the test can write host bytes through. */
  async function alarmHarness(visualBell?: boolean): Promise<AlarmHarness> {
    const conn: Connection = {
      write: () => {}, close: () => {}, onData: undefined, onClose: undefined, onError: undefined,
    };
    const session = new Session({ connect: () => conn });
    const stdin = new FakeStdin();
    const stdout = new FakeStdout();
    const host = new FakeHost();
    const app = new App({
      session, stdin, stdout, host, depth: 0,
      ...(visualBell !== undefined ? { visualBell } : {}),
    });
    await session.connect('h', 23);
    // The minimal negotiation `core/test/session.test.ts`'s `FakeConnection.negotiate()` uses, so
    // `conn.onData` below is read as 3270 data (IAC EOR terminated) rather than NVT text.
    const send = (...bytes: number[]): void => { conn.onData?.(Uint8Array.from(bytes)); };
    send(T.IAC, T.DO, O.TERMINAL_TYPE);
    send(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE);
    send(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
    send(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
    const fireAlarm = (): void => { send(SnaCmd.W, WCC.SOUND_ALARM, T.IAC, T.EOR); };
    return { app, session, stdin, stdout, host, fireAlarm };
  }

  it('writes BEL', async () => {
    const h = await alarmHarness();
    h.app.start();
    h.stdout.written = [];                 // drop start()'s own writes
    h.fireAlarm();
    // The WCC write that carries the alarm bit is also an ordinary host write, so it redraws the
    // screen too (session 'screen' event) -- real and unrelated to the bell. The alarm listener
    // runs FIRST (core/session.ts emits 'alarm' before 'screen' from the same write), so its own
    // write is the earliest one, checked alone rather than against the whole, noisier stream.
    expect(h.stdout.written[0]).toBe('\x07');
  });

  it('with -visualbell, flashes instead: on now, off 100ms later, and never BEL', async () => {
    const h = await alarmHarness(true);
    h.app.start();
    h.stdout.written = [];
    h.fireAlarm();
    expect(h.stdout.written[0]).toBe('\x1b[?5h');
    vi.advanceTimersByTime(100);
    expect(h.stdout.written.at(-1)).toBe('\x1b[?5l');
    expect(h.stdout.all).not.toContain('\x07');
  });

  it('writes nothing after quitting, even if an alarm arrives', async () => {
    const h = await alarmHarness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1d]));          // Ctrl-]: quit
    const before = h.stdout.written.length;
    h.fireAlarm();
    expect(h.stdout.written.length).toBe(before);
  });

  it('quit during the flash leaves the terminal with reverse screen OFF, and nothing written after', async () => {
    const h = await alarmHarness(true);
    h.app.start();
    h.fireAlarm();
    expect(h.stdout.all).toContain('\x1b[?5h');
    expect(h.stdout.all).not.toContain('\x1b[?5l');
    h.app.onInput(Uint8Array.from([0x1d]));          // Ctrl-]: quit, mid-flash
    // The terminal ends with reverse screen OFF, written as part of quitting -- NOT left for the
    // original 100ms timer, which must never fire again (it would write after the TUI has handed
    // the terminal back, landing a stray DECSCNM "off" on the user's shell).
    expect(h.stdout.all).toContain('\x1b[?5l');
    // The "off" must land BEFORE leaving the alternate screen buffer: `restore()` writes
    // the flash's own cancel first, so the reverse video is gone before the real
    // terminal ever sees the alternate-buffer-off sequence, not after.
    const offIndex = h.stdout.all.indexOf('\x1b[?5l');
    const altOffIndex = h.stdout.all.indexOf('\x1b[?1049l');
    expect(offIndex).toBeGreaterThanOrEqual(0);
    expect(altOffIndex).toBeGreaterThan(offIndex);
    // And the flash's own 100ms timer was cleared, not merely raced -- quitting leaves
    // NO timer alive to keep the event loop running after the terminal is handed back.
    expect(vi.getTimerCount()).toBe(0);
    const before = h.stdout.written.length;
    vi.advanceTimersByTime(1000);
    expect(h.stdout.written.length).toBe(before);
  });

  it('a second alarm during a flash restarts the 100ms window, rather than racing it', async () => {
    // Found by inspection: the handler used to overwrite `flashTimer` with the new
    // setTimeout WITHOUT clearing the old one, so the first alarm's timer still fired
    // at 100ms and wrote the "off" sequence early -- cutting the second flash short --
    // and then the second alarm's own timer fired again at 100ms after ITS start (150ms
    // overall), writing "off" a second time and leaving no timer this test could catch,
    // because by then it had already fired. Two alarms 50ms apart must leave exactly
    // ONE flash window open, running from the SECOND alarm: "off" at 150ms, not 100ms.
    const h = await alarmHarness(true);
    h.app.start();
    h.stdout.written = [];
    h.fireAlarm();
    vi.advanceTimersByTime(50);
    h.fireAlarm();                        // 50ms into the first flash: restarts the window
    vi.advanceTimersByTime(50);            // 100ms overall: the FIRST timer must not fire here
    expect(h.stdout.all).not.toContain('\x1b[?5l');
    vi.advanceTimersByTime(50);            // 150ms overall: the SECOND timer fires now
    expect(h.stdout.all.endsWith('\x1b[?5l')).toBe(true);
    // Only one "off" was ever written -- not one from each alarm's timer.
    expect(h.stdout.all.split('\x1b[?5l')).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('still rings (or flashes) while the terminal is too small to show the screen', async () => {
    // "Suspended" means too small, not SIGTSTP -- see the comment on this listener in
    // app.ts. BEL and the DECSCNM flash invert the too-small notice in place rather than
    // overwriting it, so there is nothing for `suspended` to guard here, unlike `draw()`
    // and `showMessage()`. Pinned so a future guard added "for consistency" with those
    // two is caught: the host's alarm is worth hearing even when the screen cannot be
    // shown.
    const h = await alarmHarness();
    h.app.start();
    h.stdout.resize(10, 20);
    h.host.fire('SIGWINCH');
    expect(h.stdout.all.toLowerCase()).toContain('too small');
    h.stdout.written = [];
    h.fireAlarm();
    expect(h.stdout.written[0]).toBe('\x07');
  });

  it('flashes while suspended too, inverting the too-small notice rather than hiding it', async () => {
    const h = await alarmHarness(true);
    h.app.start();
    h.stdout.resize(10, 20);
    h.host.fire('SIGWINCH');
    h.stdout.written = [];
    h.fireAlarm();
    expect(h.stdout.written[0]).toBe('\x1b[?5h');
    vi.advanceTimersByTime(100);
    expect(h.stdout.written.at(-1)).toBe('\x1b[?5l');
  });
});

describe('input dispatch', () => {
  it('types printable text into the real screen', async () => {
    // UNLOCKED, NOT MERELY A BARE `harness()` (keyboard-semantics Task 9): `applyAction` now
    // routes a typed character through `Session.run`, which drops it on a disconnected session
    // and queues it (rather than typing it) on a connected-but-locked one -- both true of a
    // bare `harness()`. See `unlockedHarness`'s own note.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x41]));           // 'A'
    expect(cellText(h.session, 0)).toBe('A');
  });

  it('types a whole pasted run', async () => {
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(new TextEncoder().encode('HELLO'));
    expect([0, 1, 2, 3, 4].map((i) => cellText(h.session, i)).join('')).toBe('HELLO');
  });

  it('DOES NOT DROP a keystroke that shares a chunk with an escape sequence', async () => {
    // The regression this whole pump was rewritten for. One read can carry
    // several keystrokes, so `A\x1b[A` is ordinary input -- type fast, or press a
    // key while an arrow is in flight. Matching the WHOLE buffer makes that null
    // (not a sequence, not all printable), and discarding a byte at a time then
    // throws the `A` away. Silent, and likelier the faster the user types.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(new TextEncoder().encode('A\x1b[A'));
    expect(cellText(h.session, 0)).toBe('A');         // the keystroke survived
    expect(h.session.screen.cursor).not.toBe(1);      // and the arrow was acted on
  });

  it('acts on both encodings of an arrow key', async () => {
    for (const seq of ['\x1b[C', '\x1bOC']) {
      const h = await unlockedHarness();
      h.app.start();
      const before = h.session.screen.cursor;
      h.app.onInput(new TextEncoder().encode(seq));
      expect(h.session.screen.cursor, seq).toBe(before + 1);
    }
  });

  it('discards an impossible sequence WHOLE, without typing part of it', () => {
    // Leaving the `[` behind would type a literal bracket into the user's field.
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1b, 0x5b, 0xff]));
    expect(cellText(h.session, 0)).toBe(' ');
    expect(h.session.screen.cursor).toBe(0);
  });

  it('survives an action the session cannot perform', () => {
    // Enter with no connection: sendAID throws, and that is normal operation, not
    // a crash. The OIA already says "X Disconnected".
    const h = harness();
    h.app.start();
    expect(() => h.app.onInput(Uint8Array.from([0x0d]))).not.toThrow();
    expect(h.session.oia.toText()).toContain('Disconnected');
  });
});

describe('the ambiguous Escape', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does nothing at all until the timer fires', () => {
    const h = harness();
    h.app.start();
    const before = h.stdout.written.length;
    h.app.onInput(Uint8Array.from([0x1b]));
    expect(h.stdout.written.length).toBe(before);     // no action taken
    vi.advanceTimersByTime(100);
    expect(cellText(h.session, 0)).toBe(' ');         // and never typed literally
  });

  it('completes the sequence when the rest arrives in time', async () => {
    // UNLOCKED (keyboard-semantics Task 9): the resolved `right` is a `KeyAction`, dropped by
    // `Session.run` on a disconnected session.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1b]));
    h.app.onInput(new TextEncoder().encode('[C'));    // ESC then [C = right
    expect(h.session.screen.cursor).toBe(1);
  });

  it('clears an armed ESC timer on restore, so exit does not hang', () => {
    // A pending timer keeps the event loop alive, so the process would sit for
    // ESC_TIMEOUT_MS after the terminal was already restored.
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1b]));
    expect(vi.getTimerCount()).toBe(1);
    h.app.restore();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also clears an armed timer for a TRUNCATED sequence on restore', () => {
    // A SEPARATE setTimeout call site from the lone-ESC one above -- restore()
    // must clear whichever one happens to be pending, and this pins the other.
    const h = harness();
    h.app.start();
    h.app.onInput(new TextEncoder().encode('\x1b['));
    expect(vi.getTimerCount()).toBe(1);
    h.app.restore();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves Esc then 1 as PA1 however long the gap is', async () => {
    // THE REPORTED BUG, 2026-09-14 from a Mac: ESC_TIMEOUT_MS is 50 and a human takes
    // hundreds of ms, so the ESC was discarded and the digit then arrived as ordinary text
    // -- `Esc 1` typed "1". No existing test could catch it: every keymap test hands
    // lookup() a complete `\x1b1`, which is exactly the case that already worked.
    // UNLOCKED (keyboard-semantics Task 9): `pa` is a `KeyAction`, dropped by `Session.run`
    // on a disconnected session -- `sendAID` would never be reached at all.
    const h = await unlockedHarness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');

    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(5000);                     // a hundred timeouts' worth
    h.app.onInput(Uint8Array.from([0x31]));           // '1'

    expect(sent).toHaveBeenCalledWith(AID.PA1);
    expect(cellText(h.session, 0)).toBe(' ');         // and NOT typed into the field
  });

  it('does not let a PROMOTED ESC combine with a paste into an arrow -- THE HAZARD', async () => {
    // Found in review, 2026-09-15, one level up from the bug this file exists to fix.
    // GATED ON THE TIMEOUT HAVING FIRED: an earlier version of this fix held a lone
    // ESC with no timer at all, so it combined with WHATEVER arrived next regardless
    // of timing. That meant pasting text beginning `[A`/`[B`/`[C`/`[D`/`[H` right
    // after pressing Escape -- plausible on a Mac, where Option-as-Meta users reach
    // for both keys -- completed `\x1b[C` etc. as a genuine arrow match and silently
    // moved the cursor, landing the rest of the paste in the WRONG field. That is
    // SILENT CORRUPTION, and it is worse than the bug this file exists to fix.
    //
    // A paste arriving WITHIN the timeout is, correctly, a different story: see
    // 'completes the sequence when the rest arrives in time' above. This test is
    // about a paste arriving well after Escape, once the ESC has been promoted.
    //
    // UNLOCKED (keyboard-semantics Task 9): typed characters are `KeyAction`s too, dropped by
    // `Session.run` on a disconnected session.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(100);                      // past ESC_TIMEOUT_MS: now PROMOTED
    h.app.onInput(new TextEncoder().encode('[C'));    // NOT a right-arrow

    // Typed literally, NOT consumed as a right-arrow, which would move the cursor
    // and type nothing.
    expect(cellText(h.session, 0)).toBe('[');
    expect(cellText(h.session, 1)).toBe('C');
    expect(h.session.screen.cursor).toBe(2);
  });

  it('types the byte after a PROMOTED ESC literally when it is not a PA digit', async () => {
    // The improved cost, gated on the timeout having fired: once promoted, a bare
    // Escape with no PA follow-up is dropped and the buffer is reprocessed from the
    // start, so the very next keystroke is typed instead of lost. (Within the
    // timeout, an ESC followed by an unrelated byte is still discarded whole by the
    // ordinary impossible-sequence rule -- unchanged, and not what this pins.)
    //
    // UNLOCKED (keyboard-semantics Task 9): see the note on the test above.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(100);                      // past ESC_TIMEOUT_MS: now PROMOTED
    h.app.onInput(new TextEncoder().encode('a'));
    expect(cellText(h.session, 0)).toBe('a');
  });

  it('still discards a TRUNCATED sequence after the timeout', async () => {
    // The protection that must survive: `\x1b[` with nothing following is not a Meta prefix,
    // and leaving `[` behind would type a literal bracket into the field.
    //
    // UNLOCKED (keyboard-semantics Task 9): the final `A` is typed through `Session.run`.
    const h = await unlockedHarness();
    h.app.start();
    h.app.onInput(new TextEncoder().encode('\x1b['));
    expect(vi.getTimerCount()).toBe(1);               // this one DOES arm a timer
    vi.advanceTimersByTime(100);
    h.app.onInput(new TextEncoder().encode('A'));

    // 'A' is typed as text, NOT resolved as a right-arrow from the stale `\x1b[` prefix.
    expect(cellText(h.session, 0)).toBe('A');
    expect(h.session.screen.cursor).not.toBe(0);
  });

  it('types a digit normally when no ESC came first', async () => {
    // Duplicates coverage elsewhere in this file, deliberately: it is the paired
    // control for 'resolves Esc then 1 as PA1' above, proving the ESC-holding guard
    // above did not overreach into ordinary un-prefixed digits. Do not delete this as
    // redundant.
    //
    // UNLOCKED (keyboard-semantics Task 9): see the note on 'resolves Esc then 1 as PA1' above.
    const h = await unlockedHarness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    h.app.onInput(Uint8Array.from([0x31]));
    expect(sent).not.toHaveBeenCalled();
    expect(cellText(h.session, 0)).toBe('1');
  });
});

/**
 * Dispatch `toggleKeypad` as an Action, skipping the keymap.
 *
 * The interception was written BEFORE any byte produced this action, deliberately: `applyAction`
 * THROWS on it and `pump()` calls `apply()` unguarded, so binding the chord first would have killed
 * the process on a keystroke. That is why most tests below open the list by action rather than by
 * `0x0b`; every other key in them is a real byte, because arrows, Enter and Esc were already bound.
 *
 * Ctrl-K IS bound now, and 'OPENS on the Ctrl-K byte' below is the one test that goes through the
 * keymap. The rest keep using this on purpose: they are about the interception, and routing them
 * through the keymap as well would make each of them fail for two unrelated reasons.
 *
 * `apply` is private and reached by cast rather than widened for a test: `overlayOpen` below is the
 * one thing this feature adds to the public surface for testability, matching `onInput`.
 */
function dispatchToggle(app: App): void {
  (app as unknown as { apply(action: Action): void }).apply({ kind: 'toggleKeypad' });
}

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The selected line's text, exactly as the overlay renders it -- it begins with `>`. */
const marked = (selected: number): string => overlayLines(selected)[selected]!;

/**
 * Only the MOST RECENT write, so a growing `all` cannot satisfy an assertion about what the last
 * keystroke drew. One overlay keystroke is one `draw()`, so one write.
 */
const latest = (h: Harness): string => h.stdout.written[h.stdout.written.length - 1] ?? '';

describe('the overlay\'s chord column, driven through the real input decoder', () => {
  it('fires each key\'s own action when its shown chord is pressed', () => {
    // THE DRIFT TEST. The overlay is a promise -- "press this to send that" -- and this keeps it by
    // pressing. For every line with a chord, the chord's bytes go into `onInput` with the overlay
    // CLOSED, through `pump()` and `lookup`, exactly as a keystroke would; `apply` records instead
    // of acting so `quit` or an AID cannot end the run. A chord that names the wrong sequence, a
    // sequence `pump()` resolves differently (a longer match, a prefix wait), or a lookup that
    // matched on `kind` alone all redden here with the key named.
    const chordCol = 2 + Math.max(...KEYPAD_KEYS.map((k) => k.name.length)) + 2;
    let pressed = 0;
    overlayLines(-1).forEach((line, i) => {
      const chord = line.slice(chordCol).trim();
      if (chord === '') return;
      const key = OVERLAY_KEYS[i]!;
      const seqs = TERMINAL_BINDINGS.filter((b) => b.chord === chord).map((b) => b.sequence);
      expect(seqs.length, `${key.name}: no sequence is named ${chord}`).toBeGreaterThan(0);
      for (const seq of seqs) {
        const h = harness();
        h.app.start();
        const fired: Action[] = [];
        vi.spyOn(h.app as unknown as { apply(a: Action): void }, 'apply')
          .mockImplementation((a: Action) => { fired.push(a); });
        h.app.onInput(Uint8Array.from([...seq].map((c) => c.charCodeAt(0))));
        expect(fired, `${key.name} via ${chord} ${JSON.stringify(seq)}`).toEqual([key.action]);
        pressed += 1;
      }
    });
    // 45 keys have a chord, NOT 46 -- keyboard-semantics Task 9 dropped the keypad's `Ins` out of
    // this count (see `keypadOverlay.test.ts`'s matching test): `Ins` is now `{ kind: 'insert' }`,
    // which no terminal sequence decodes to, where it used to share `toggleInsert` with the
    // Insert key and show that chord. The four arrows and Home have two encodings each (CSI and
    // SS3), and every encoding is pressed; the Quit line adds one (Ctrl-]). Exact, so a sweep
    // that silently skipped lines cannot pass.
    expect(pressed).toBe(45 + 5 + 1);
  });
});

describe('the special-keys overlay', () => {
  // The overlay holds a lone ESC for the same 50ms window `pump()` does, so closing it is a timed
  // event; see 'does not mistake an arrow key split across two reads for Escape' below.
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** Longer than ESC_TIMEOUT_MS, so a held lone ESC has resolved. */
  const AFTER_ESC = 60;

  it('opens on the toggle action and closes on Esc, without sending anything to the host', () => {
    const h = harness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    dispatchToggle(h.app);
    expect(h.app.overlayOpen).toBe(true);
    expect(h.stdout.all).toContain(marked(0));            // and it is actually drawn

    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(AFTER_ESC);
    expect(h.app.overlayOpen).toBe(false);
    expect(sent).not.toHaveBeenCalled();                  // nothing reached the host
    expect(cellText(h.session, 0)).toBe(' ');             // and nothing reached the screen
  });

  it('marks the selection in reverse video, inside the screen region and not the terminal corner', () => {
    // 40x100: the screen's top-left is terminal row 9, column 11 -- the same address 'centers the
    // screen in a roomy terminal' pins. Drawing at 1;1 instead would put the list outside the
    // border, over whatever the terminal had there.
    const h = harness(40, 100);
    h.app.start();
    dispatchToggle(h.app);
    expect(h.stdout.all).toContain(`\x1b[9;11H\x1b[0;7m${marked(0)}`);
  });

  it('draws the list OVER the cells it covers, not under them', () => {
    // THE OTHER HALF OF AN OPAQUE LIST. `overlayLines` pads every line to one width so the host's
    // own text cannot show through the chord column -- but padding hides nothing unless it is
    // written AFTER the cells it covers. Opening invalidates the diff (the renderer cannot see
    // behind the list), so this one write carries every cell AND the list, in order: measured by
    // mutation, moving `overlayParts` ahead of the cell loop in `render.ts` leaves the rest of this
    // file green while `AB` is drawn on top of the first list line.
    const h = harness();
    h.app.start();
    h.session.keyboard.typeString('AB');                 // screen row 1, columns 1-2: under the list
    const before = h.stdout.written.length;
    dispatchToggle(h.app);
    const emitted = h.stdout.written.slice(before).join('');
    expect(emitted).toContain('AB');                     // the cells really are in this write
    expect(emitted.indexOf(marked(0))).toBeGreaterThan(emitted.indexOf('AB'));
  });

  it('fires the selected action on Enter and closes', async () => {
    // Enter must fire the SELECTED key, not the Enter AID: while the overlay is up it belongs to
    // the overlay. Closing afterwards is what stops a second Enter re-firing it.
    //
    // THE SESSION IS CONNECTED HERE, AND THAT IS NOT SCENERY. The second half of this test asserts
    // that Enter goes back to being the host's key once the overlay closes -- and on a DISCONNECTED
    // session Enter no longer submits at all: it reconnects to the last host instead
    // (`frontend/src/actions.ts`, `reconnectInstead`). Written against the unconnected harness --
    // which is how it shipped, and which passed only because a disconnected `sendAID` was a spied
    // no-op -- this now reads "Enter did nothing" as a pass for "Enter reached the host". A real
    // connection makes the assertion mean what its comment says.
    //
    // CONNECTED AND UNLOCKED, NOW (keyboard-semantics Task 9): `unlockedHarness` gives both;
    // a merely-connected session still QUEUES the PF13 press instead of sending it, since the
    // OIA is `AwaitingFirstWrite` until a host write restores the keyboard.
    for (const key of ['\r', '\n']) {
      const h = await unlockedHarness();
      h.app.start();
      const sent = vi.spyOn(h.session, 'sendAID');
      dispatchToggle(h.app);
      h.app.onInput(enc(key));

      expect(sent, key).toHaveBeenCalledWith(AID.PF13);     // KEYPAD_KEYS[0]
      expect(sent, key).not.toHaveBeenCalledWith(AID.ENTER);
      expect(h.app.overlayOpen, key).toBe(false);

      // THE HOST ANSWERS PF13's AID, keyboard-semantics Task 9: `sendAID` locked the keyboard
      // (`SystemWait`), and `Session.run` would otherwise QUEUE the second Enter rather than
      // send it -- correctly, since a real host lock is up, but not what this test is about.
      // A second write with a WCC keyboard-restore is the host's side of that exchange.
      h.hostWrite(SnaCmd.EW, 0xc3, T.IAC, T.EOR);

      // The second Enter is the host's again, and does NOT re-fire the key.
      h.app.onInput(enc(key));
      expect(sent, key).toHaveBeenCalledWith(AID.ENTER);
      expect(sent.mock.calls.filter((c) => c[0] === AID.PF13), key).toHaveLength(1);
    }
  });

  it('moves the selection with either encoding of the arrow keys', async () => {
    // ASSERTED AFTER EACH STEP, because the end state alone does not pin the DIRECTIONS: measured
    // by mutation, transposing the two handlers still lands 'down, down, up' on KEYPAD_KEYS[1] --
    // clamped twice at the top, then one step down -- so the obvious form of this test passed while
    // proving nothing. The first down is the assertion that cannot survive a swap.
    //
    // UNLOCKED (keyboard-semantics Task 9): the final Enter's PF14 is a `KeyAction`, queued
    // rather than sent on a disconnected or merely-connected session.
    for (const [down, up] of [['\x1b[B', '\x1b[A'], ['\x1bOB', '\x1bOA']]) {
      const h = await unlockedHarness();
      h.app.start();
      const sent = vi.spyOn(h.session, 'sendAID');
      dispatchToggle(h.app);
      h.app.onInput(enc(down!));
      expect(latest(h), down).toContain(marked(1));
      h.app.onInput(enc(down!));
      expect(latest(h), down).toContain(marked(2));
      h.app.onInput(enc(up!));
      expect(latest(h), down).toContain(marked(1));
      h.app.onInput(enc('\r'));
      expect(sent, down).toHaveBeenCalledWith(AID.PF14);
    }
  });

  it('moves the selection with the vi and wasd letters, in either case', () => {
    // ONE KEYSTROKE PER ASSERTION, from a freshly opened list, for the reason the arrow test above
    // records: a net position after several moves is satisfied by transposed handlers. Each letter
    // is checked against the LATEST write alone, and the up letters are checked from a selection
    // that is NOT already clamped at 0 -- a move up from the top is a no-op, and a no-op is exactly
    // what an unbound letter produces, so testing up from index 0 would pass with no handler at all.
    for (const down of ['j', 'J', 's', 'S']) {
      const h = harness();
      h.app.start();
      dispatchToggle(h.app);
      h.app.onInput(enc(down));
      expect(latest(h), down).toContain(marked(1));
    }
    for (const up of ['k', 'K', 'w', 'W']) {
      const h = harness();
      h.app.start();
      dispatchToggle(h.app);
      h.app.onInput(enc('\x1b[B\x1b[B'));                  // to index 2, by arrow, not by letter
      expect(latest(h), up).toContain(marked(2));
      h.app.onInput(enc(up));
      expect(latest(h), up).toContain(marked(1));
    }
  });

  it('fires the key a letter selected, and sends nothing to the host on the way', async () => {
    // The letters are navigation, not AIDs: the only thing that reaches the host is the key Enter
    // fires afterwards. `PF15` is KEYPAD_KEYS[2], so this also pins that two `j`s moved two lines.
    //
    // UNLOCKED (keyboard-semantics Task 9): PF15 is a `KeyAction`.
    const h = await unlockedHarness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    dispatchToggle(h.app);
    h.app.onInput(enc('jj'));                              // both letters from ONE read, as autorepeat
    expect(sent).not.toHaveBeenCalled();
    expect(cellText(h.session, 0)).toBe(' ');              // and neither letter was typed
    h.app.onInput(enc('\r'));
    expect(sent).toHaveBeenCalledWith(AID.PF15);
  });

  it('still swallows h, l, a and d: a one-column list has no left or right', async () => {
    // DELIBERATELY UNBOUND, not forgotten -- see OVERLAY_UP_LETTERS. Both halves matter: they must
    // not move the selection, AND they must not reach the field behind the list. Without the second
    // assertion the overlay would be a keylogger for whatever the operator was half-way through
    // typing, which is the whole point of the interception in `onInput`.
    //
    // UNLOCKED (keyboard-semantics Task 9): the closing Enter's PF14 is a `KeyAction`.
    for (const key of ['h', 'H', 'l', 'L', 'a', 'A', 'd', 'D']) {
      const h = await unlockedHarness();
      h.app.start();
      const sent = vi.spyOn(h.session, 'sendAID');
      dispatchToggle(h.app);
      h.app.onInput(enc('\x1b[B'));                        // off 0, so a stray move either way shows
      const before = latest(h);
      h.app.onInput(enc(key));
      expect(latest(h), key).toBe(before);                 // nothing repainted, so nothing moved
      expect(h.app.overlayOpen, key).toBe(true);           // nor did it close the list
      expect(cellText(h.session, 0), key).toBe(' ');       // and nothing reached the field
      expect(h.session.screen.cursor, key).toBe(0);
      expect(sent, key).not.toHaveBeenCalled();            // nor the host
      h.app.onInput(enc('\r'));
      expect(sent, key).toHaveBeenCalledWith(AID.PF14);    // KEYPAD_KEYS[1]: still where the arrow left it
    }
  });

  it('does NOT type into the screen while the overlay is up', async () => {
    // The overlay owns the keyboard while open. A letter reaching the field would be a silent
    // corruption of whatever the operator was in the middle of typing.
    //
    // UNLOCKED (keyboard-semantics Task 9): the control assertion below needs the SECOND `A` to
    // actually land, which `Session.run` would otherwise drop or queue.
    const h = await unlockedHarness();
    h.app.start();
    dispatchToggle(h.app);
    h.app.onInput(enc('A'));
    expect(cellText(h.session, 0)).toBe(' ');
    expect(h.session.screen.cursor).toBe(0);

    // The paired control: the keyboard comes BACK when the overlay closes, so the interception
    // cannot be a permanently swallowed keyboard.
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(AFTER_ESC);
    h.app.onInput(enc('A'));
    expect(cellText(h.session, 0)).toBe('A');
  });

  it('does not mistake an arrow key split across two reads for Escape', async () => {
    // THE REAL HAZARD IN THIS INTERCEPTION. `\x1b` and `[B` can arrive in separate reads -- that is
    // the delivery `pump()`'s escHeld comment records a regression for, so it is not hypothetical.
    // Closing on the first read would make the down arrow close the overlay on any terminal that
    // splits, which is a coin toss the user cannot see.
    //
    // UNLOCKED (keyboard-semantics Task 9): the closing Enter's PF14 is a `KeyAction`.
    const h = await unlockedHarness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    dispatchToggle(h.app);
    h.app.onInput(Uint8Array.from([0x1b]));
    expect(h.app.overlayOpen).toBe(true);               // held, not closed: it may be an arrow
    vi.advanceTimersByTime(10);                          // inside the window
    h.app.onInput(enc('[B'));
    expect(h.app.overlayOpen).toBe(true);
    h.app.onInput(enc('\r'));
    expect(sent).toHaveBeenCalledWith(AID.PF14);         // the split arrow moved the selection
  });

  it('closes on a lone ESC only once the window has passed, and never types it', () => {
    const h = harness();
    h.app.start();
    dispatchToggle(h.app);
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(10);
    expect(h.app.overlayOpen).toBe(true);
    vi.advanceTimersByTime(AFTER_ESC);
    expect(h.app.overlayOpen).toBe(false);
    expect(cellText(h.session, 0)).toBe(' ');
  });

  it('acts on two arrows delivered in ONE read', async () => {
    // A slow link or a busy event loop coalesces autorepeat, and a chunk-at-a-time matcher would
    // recognize neither -- the selection would silently stop moving while the key was held.
    //
    // UNLOCKED (keyboard-semantics Task 9): the closing Enter's PF15 is a `KeyAction`.
    const h = await unlockedHarness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    dispatchToggle(h.app);
    h.app.onInput(enc('\x1b[B\x1b[B'));
    h.app.onInput(enc('\r'));
    expect(sent).toHaveBeenCalledWith(AID.PF15);         // KEYPAD_KEYS[2], i.e. both arrows acted on
  });

  it('OPENS on the Ctrl-K byte, not just on the action, and sends nothing to the host', () => {
    // THE LOOP THE TASK ORDER OPENED, closed here. Every test above opens the list by dispatching
    // `toggleKeypad` directly, because when this interception was written no byte produced that
    // action -- `applyAction` throws on it and `pump()` calls `apply()` unguarded, so binding the
    // chord first would have killed the process on a keystroke. This is the only test that proves a
    // real keypress reaches the overlay: 0x0b gets there only because `keymap.ts` maps it, so
    // dropping that row reddens HERE and in `keymap.test.ts`, and nowhere else in this file.
    const h = harness();
    h.app.start();
    const sent = vi.spyOn(h.session, 'sendAID');
    h.app.onInput(Uint8Array.from([0x0b]));
    expect(h.app.overlayOpen).toBe(true);
    expect(h.stdout.all).toContain(marked(0));      // drawn, not merely flagged open
    expect(sent).not.toHaveBeenCalled();            // nothing reached the host
    expect(cellText(h.session, 0)).toBe(' ');       // and 0x0b was not typed into the field
  });

  it('closes on a second Ctrl-K', () => {
    // The chord is bound in `keymap.ts`, but this interception sits IN FRONT of the keymap, so it
    // has to handle the byte itself or it would swallow the very key that opened the list.
    const h = harness();
    h.app.start();
    dispatchToggle(h.app);
    h.app.onInput(Uint8Array.from([0x0b]));
    expect(h.app.overlayOpen).toBe(false);
  });

  it('hands back a keystroke that shared a read with the key that closed it', async () => {
    // The overlay owns the keyboard only while it is UP. Bytes behind the closing key belong to the
    // screen, and swallowing them would be the silent dropped keystroke `pump()`'s docstring is
    // about -- likelier the faster the user types, and invisible when it happens.
    //
    // UNLOCKED (keyboard-semantics Task 9): the handed-back `A` is typed through `Session.run`.
    const h = await unlockedHarness();
    h.app.start();
    dispatchToggle(h.app);
    h.app.onInput(enc('\x0bA'));
    expect(h.app.overlayOpen).toBe(false);
    expect(cellText(h.session, 0)).toBe('A');
  });

  it('does not open while the session is suspended in a too-small terminal', () => {
    // 20x80 is suspended -- it cannot hold the 3270 screen -- but it CLEARS OVERLAY_MIN, so the
    // fits check does not cover this. `draw()` paints nothing while suspended, so opening would
    // leave a list that is invisible and yet owns the keyboard, and that appeared from nowhere when
    // the terminal grew back.
    const h = harness(30, 80);
    h.app.start();
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    const after = h.stdout.written.length;
    dispatchToggle(h.app);
    expect(h.app.overlayOpen).toBe(false);
    expect(h.stdout.written.length).toBe(after);   // and nothing painted over 'Resize to continue'
  });

  it('scrolls to keep the selection visible instead of showing only the first screenful', () => {
    // 49 keys and a 24-row screen: a first-N window would make every key from the 25th down
    // UNREACHABLE, which is a real limitation and not one to ship silently.
    const h = harness();
    h.app.start();
    dispatchToggle(h.app);
    for (let i = 0; i < 29; i++) h.app.onInput(enc('\x1b[B'));
    const before = h.stdout.written.length;
    h.app.onInput(enc('\x1b[B'));                        // the 30th, selecting KEYPAD_KEYS[30]
    const emitted = h.stdout.written.slice(before).join('');
    expect(emitted).toContain(marked(30));
    expect(emitted).not.toContain(overlayLines(30)[0]!);  // the top of the list has scrolled off
  });

  it('repaints the screen underneath when it closes, leaving no litter', () => {
    // The renderer's diff cannot see behind the overlay: the cells it remembers are the ones the
    // list is drawn over, so without an invalidation the list stays on screen after it closes.
    const h = harness();
    h.app.start();
    h.session.keyboard.typeString('AB');
    dispatchToggle(h.app);
    const before = h.stdout.written.length;
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(AFTER_ESC);
    expect(h.stdout.written.slice(before).join('')).toContain('AB');
  });

  it('refuses to open in a terminal too small to hold it, and says so', () => {
    // THE ONLY WAY TO REACH THIS BRANCH. `overlayFits` cannot be false for a terminal a live
    // session is running in -- `tooSmall` already demands 24x80 and OVERLAY_MIN is 12x29 -- so this
    // shrinks the terminal WITHOUT delivering SIGWINCH, which is the genuine window between a
    // resize and its signal and the only geometry App re-reads live. OVERLAY_MIN is deliberately
    // NOT inflated to manufacture a refusal.
    const h = harness(30, 80);
    h.app.start();
    h.stdout.resize(10, 20);
    dispatchToggle(h.app);
    expect(h.app.overlayOpen).toBe(false);
    expect(h.stdout.all).not.toContain(marked(0));
    expect(h.stdout.all).toContain('too small');
    expect(h.stdout.all).toContain('special-keys');       // not the suspended-session message
  });

  it('leaves the ESC machinery untouched: no timer of its own outlives restore()', () => {
    // An armed timer keeps the event loop alive after the terminal is handed back, which is the
    // hang restore() already clears pump()'s two timers for. The overlay's hold is a third.
    const h = harness();
    h.app.start();
    dispatchToggle(h.app);
    h.app.onInput(Uint8Array.from([0x1b]));
    expect(vi.getTimerCount()).toBe(1);
    h.app.restore();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the transfer form', () => {
  // Same reason the special-keys block uses them: the form holds a lone ESC for ESC_TIMEOUT_MS,
  // so closing on Esc is a timed event.
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** Longer than ESC_TIMEOUT_MS, so a held lone ESC has resolved. */
  const AFTER_ESC = 60;

  /** Start an app and return a function that feeds it bytes, as a terminal would. */
  function started(rows = 25, cols = 80) {
    const h = harness(rows, cols);
    h.app.start();
    return { ...h, send: (...bytes: number[]) => h.stdin.listener!(Uint8Array.from(bytes)) };
  }

  /** An in-memory TransferFiles, so a submit can get past the filesystem check. */
  function fakeFiles(initial: Record<string, Uint8Array> = {}): TransferFiles {
    const files = new Map(Object.entries(initial));
    return {
      exists: (p) => files.has(p),
      read: (p) => {
        const got = files.get(p);
        if (got === undefined) throw new Error(`ENOENT: ${p}`);
        return got;
      },
      write: (p, bytes) => { files.set(p, bytes); },
      append: (p, bytes) => { files.set(p, bytes); },
    };
  }

  /** As `started`, but with a filesystem and a 3270-mode session: a submit can proceed. */
  function startedWithFiles(files: TransferFiles = fakeFiles()) {
    const session = makeSession();
    vi.spyOn(session, 'is3270Mode').mockReturnValue(true);
    const stdin = new FakeStdin();
    const stdout = new FakeStdout(25, 80);
    const host = new FakeHost();
    const app = new App({ session, stdin, stdout, host, depth: 0, files });
    app.start();
    return {
      app, session, stdin, stdout, host,
      send: (...bytes: number[]) => stdin.listener!(Uint8Array.from(bytes)),
    };
  }

  /** Type a string into the currently selected text field. */
  const type = (send: (...b: number[]) => void, text: string): void => {
    send(...Array.from(text, (c) => c.charCodeAt(0)));
  };

  const CTRL_T = 0x14;
  const CTRL_K = 0x0b;

  it('opens on Ctrl-T', () => {
    const h = started();
    h.send(CTRL_T);
    expect(h.app.transferOpen).toBe(true);
  });

  it('is actually DRAWN when it opens, not merely flagged open', () => {
    // `transferOpen` is a field; a form that never reaches draw() is invisible and yet owns the
    // keyboard. The overlay block pins its own opening the same way, with `marked(0)`.
    const h = started();
    h.send(CTRL_T);
    expect(h.stdout.all).toContain('File Transfer');
    expect(h.stdout.all).toContain('Direction');
  });

  it('is MUTUALLY EXCLUSIVE with the keypad list', () => {
    // Two overlays both owning the keyboard is a state the user cannot read: the one they
    // cannot see swallows everything they type.
    const h = started();
    h.send(CTRL_K);
    expect(h.app.overlayOpen).toBe(true);
    h.send(CTRL_T);
    expect(h.app.overlayOpen).toBe(false);
    expect(h.app.transferOpen).toBe(true);
    h.send(CTRL_K);
    expect(h.app.transferOpen).toBe(false);
    expect(h.app.overlayOpen).toBe(true);
  });

  it('OWNS the keyboard: a printable does NOT reach the screen', () => {
    // The whole reason the form can have a text field at all. Without the interception,
    // `a` is a character typed at the host -- and a fresh Session already accepts typing
    // (this file's makeSession comment records that `typeString('A')` lands in cell 0),
    // so this assertion is against the real keyboard rather than a mock.
    const h = started();
    const before = cellText(h.session, 0);
    h.send(CTRL_T);
    h.send(0x61, 0x62);                              // "ab"
    expect(cellText(h.session, 0)).toBe(before);     // nothing reached the host
  });

  it('OWNS the keyboard for AIDs too: Enter submits the form, it does not reach the host', () => {
    // The other half of the interception, and the one with a wire consequence: Enter is the
    // Enter AID with the form down. Submitting an empty form is refused by the validator
    // (Task 8), but either way the host must not see an AID the operator did not aim at it.
    //
    // SPIES ON `reconnect`, NOT ON `sendAID`, AND THAT IS THE WHOLE POINT. A first version watched
    // `sendAID` and PASSED with the interception replaced by a real `applyAction(enter)` -- the
    // harness session is unconnected, so `applyAction` takes `reconnectInstead` (actions.ts:196)
    // and never reaches `sendAID` at all. Measured by mutation, not reasoned about. `reconnect` is
    // what an Enter actually does to THIS session, so it is what must not happen. Enter also
    // REDIALS a disconnected session by deliberate design, so leaking it here would silently open
    // a connection from a keystroke aimed at a form.
    const h = started();
    const sent = vi.spyOn(h.session, 'sendAID');
    const redial = vi.spyOn(h.session, 'reconnect');
    h.send(CTRL_T);
    h.send(0x0d);
    expect(redial).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
  });

  it('types into a text field once one is selected', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x09);                                    // Tab: Direction -> Host
    h.send(0x09);                                    // Tab: Host -> Local file
    h.send(0x61, 0x2e, 0x62, 0x69, 0x6e);            // "a.bin"
    expect(h.app.transferValues.localFile).toBe('a.bin');
  });

  it('refuses a printable in a CYCLE field rather than inventing a value', () => {
    // The form collects strings but does not get to make them up: a typed value the
    // validator has never seen would fail at submit naming a keyword the user did type.
    const h = started();
    h.send(CTRL_T);
    h.send(0x78);                                    // "x" with Direction selected
    expect(h.app.transferValues.direction).toBe('send');   // the default, unchanged by "x"
  });

  it('Backspace deletes the last character', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x09, 0x09);
    h.send(0x61, 0x62);
    h.send(0x7f);                                    // DEL
    expect(h.app.transferValues.localFile).toBe('a');
  });

  it('accepts BOTH 0x08 and 0x7f as Backspace, because terminals disagree on which it sends', () => {
    // The keymap already binds both (`keymap.ts` takes 0x7f, and 0x08 is Ctrl-H); a form that
    // took only one would silently ignore the key on half the terminals out there.
    for (const bs of [0x08, 0x7f]) {
      const h = started();
      h.send(CTRL_T);
      h.send(0x09, 0x09);
      h.send(0x61, 0x62);
      h.send(bs);
      expect(h.app.transferValues.localFile).toBe('a');
    }
  });

  it('left and right cycle a cycle field', () => {
    const h = started();
    h.send(CTRL_T);
    // Starts at `send` (the form's default), so right WRAPS to `receive` and left comes back.
    h.send(0x1b, 0x5b, 0x43);                        // CSI C = right
    expect(h.app.transferValues.direction).toBe('receive');
    h.send(0x1b, 0x5b, 0x44);                        // CSI D = left
    expect(h.app.transferValues.direction).toBe('send');
  });

  it('accepts the SS3 form of the arrows too, since any layer can flip DECCKM', () => {
    // `bindings.ts`'s reason, and the overlay path already honors both: accepting only
    // `\x1b[C` would work in some terminals and not others.
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b, 0x4f, 0x43);                        // SS3 C = right
    expect(h.app.transferValues.direction).toBe('receive');   // one step from the send default
  });

  it('A SPLIT ARROW MUST NOT CLOSE THE FORM', () => {
    // `\x1b` and `[C` can arrive in SEPARATE reads -- the delivery this file's own escHeld
    // tests record a regression for, so it is not hypothetical. Closing on the first byte
    // would make the right arrow close the form on any terminal that splits, which the
    // user can neither predict nor see.
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b);
    expect(h.app.transferOpen).toBe(true);
    h.send(0x5b, 0x43);
    expect(h.app.transferOpen).toBe(true);
    // The arrow ARRIVED and moved the field: one right from the `send` default is `receive`.
    expect(h.app.transferValues.direction).toBe('receive');
  });

  it('a LONE Esc that outlives the window closes it', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b);
    expect(h.app.transferOpen).toBe(true);
    vi.advanceTimersByTime(AFTER_ESC);
    expect(h.app.transferOpen).toBe(false);
  });

  it('a TRUNCATED escape prefix is discarded with the form left OPEN', () => {
    // Mirrors the overlay's rule: an unfinished `\x1b[` is not a keypress, so it must not
    // close the form -- only a LONE ESC that outlived the window did.
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b, 0x5b);
    vi.advanceTimersByTime(AFTER_ESC);
    expect(h.app.transferOpen).toBe(true);
  });

  it('AUTOREPEAT COALESCED INTO ONE READ moves more than once', () => {
    // A slow link delivers `\x1b[C\x1b[C` as a single read, which no whole-chunk
    // comparison recognizes -- the field would appear to stop changing while the key was
    // held. Two rights from `send` wrap back to `send`, so assert THREE -- which lands on
    // `receive` and so cannot pass if only one or two of them were seen.
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b, 0x5b, 0x43, 0x1b, 0x5b, 0x43, 0x1b, 0x5b, 0x43);
    expect(h.app.transferValues.direction).toBe('receive');
  });

  it('BackTab moves the selection backwards', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x09, 0x09);                              // to Local file
    expect(h.app.transferSelected).toBe(2);
    h.send(0x1b, 0x5b, 0x5a);                        // CSI Z
    expect(h.app.transferSelected).toBe(1);
  });

  it('flips Remap characters with Left/Right and ignores typing and Backspace on it', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x09, 0x09, 0x09, 0x09);                  // to Mode
    h.send(0x1b, 0x5b, 0x43);                        // Right: binary -> ascii
    expect(h.app.transferValues.mode).toBe('ascii');
    h.send(0x09, 0x09, 0x09);                        // Exist, Cr, Remap characters
    expect(TRANSFER_FIELDS[h.app.transferSelected]!.id).toBe('remap');
    expect(h.app.transferValues.remap).toBe('');     // on
    h.send(0x6e, 0x6f, 0x7f);                        // "no" and Backspace: a toggle takes none
    expect(h.app.transferValues.remap).toBe('');
    h.send(0x1b, 0x5b, 0x43);                        // Right: off
    expect(h.app.transferValues.remap).toBe('no');
    h.send(0x1b, 0x5b, 0x44);                        // Left: on again
    expect(h.app.transferValues.remap).toBe('');
  });

  it('SKIPS an inapplicable field when moving, rather than selecting something unseen', () => {
    // On a receive, Recfm/Lrecl/Blksize and (in binary) Cr are not drawn. Tab must not land
    // on a row the operator cannot see; `moveField` skips them and this pins that it is wired.
    const h = started();
    h.send(CTRL_T);
    for (let i = 0; i < 20; i++) {                   // more Tabs than there are fields
      h.send(0x09);
      const id = TRANSFER_FIELDS[h.app.transferSelected]!.id;
      expect(applicable(id, h.app.transferValues)).toBe(true);
    }
  });

  it('BYTES SHARING A READ WITH THE CLOSING KEYSTROKE ARE NOT LOST', async () => {
    // The silent lost keystroke `pump()` exists to prevent, and the reason closeOverlay does
    // not empty its pending buffer. `Ctrl-T A` in one read closes the form and types the A at
    // the host -- so the A must reach the screen, not vanish.
    //
    // UNLOCKED, NOT `started()`'s bare `harness()` (keyboard-semantics Task 9): the handed-back
    // `A` is typed through `Session.run`, which drops it on a disconnected session -- see
    // `unlockedHarness`'s own note. Built inline rather than changing `started()` itself, since
    // every other test in this block passes against a disconnected session and does not need it.
    const h = await unlockedHarness();
    h.app.start();
    const send = (...bytes: number[]): void => { h.stdin.listener!(Uint8Array.from(bytes)); };
    send(CTRL_T);
    send(CTRL_T, 0x41);                              // close, then "A" for the host
    expect(h.app.transferOpen).toBe(false);
    expect(cellText(h.session, 0)).toBe('A');
  });

  it('REOPENS EMPTY, so one operator\'s path is not handed to the next transfer', () => {
    const h = started();
    h.send(CTRL_T);
    h.send(0x09, 0x09, 0x61, 0x62);                  // localFile = "ab"
    expect(h.app.transferValues.localFile).toBe('ab');
    h.send(CTRL_T);                                  // close
    h.send(CTRL_T);                                  // reopen
    expect(h.app.transferValues.localFile).toBe('');
    expect(h.app.transferSelected).toBe(0);
  });

  it('does NOT open while SUSPENDED, where it would be invisible and own the keyboard', () => {
    // toggleOverlay's rule, for the same reason: draw() paints nothing while suspended, so the
    // form would swallow every keystroke from behind a "terminal too small" message. A 20x80
    // terminal is suspended and still clears TRANSFER_MIN, so the fits check cannot cover this.
    const h = started();
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    h.send(CTRL_T);
    expect(h.app.transferOpen).toBe(false);
  });

  it('the ESC TIMER IS CLEARED ON RESTORE, so a held prefix cannot fire into a dead terminal', () => {
    // The same leak this file's last overlay test pins: a pending timeout after restore() would
    // reach closeTransfer and draw() -- which `quitting`/`restored` guard, but the timer itself
    // must not outlive the app or the process cannot exit.
    const h = started();
    h.send(CTRL_T);
    h.send(0x1b);
    expect(vi.getTimerCount()).toBe(1);
    h.app.restore();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the transfer form: submitting', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const CTRL_T = 0x14;
  const ENTER = 0x0d;

  /** An in-memory TransferFiles, so a submit can get past the filesystem check. */
  function fakeFiles(initial: Record<string, Uint8Array> = {}): TransferFiles {
    const files = new Map(Object.entries(initial));
    return {
      exists: (p) => files.has(p),
      read: (p) => {
        const got = files.get(p);
        if (got === undefined) throw new Error(`ENOENT: ${p}`);
        return got;
      },
      write: (p, bytes) => { files.set(p, bytes); },
      append: (p, bytes) => { files.set(p, bytes); },
    };
  }

  /** An app with a filesystem and a session that reports 3270 mode. */
  function app(opts: { files?: TransferFiles; formatted?: boolean } = {}) {
    const session = makeSession();
    vi.spyOn(session, 'is3270Mode').mockReturnValue(true);
    if (opts.formatted !== false) session.screen.setFieldAttribute(0, 0x00);
    const aids: number[] = [];
    vi.spyOn(session, 'sendAID').mockImplementation((aid: number) => { aids.push(aid); });
    const stdin = new FakeStdin();
    const stdout = new FakeStdout(25, 80);
    const host = new FakeHost();
    const a = new App({
      session, stdin, stdout, host, depth: 0,
      ...(opts.files !== undefined ? { files: opts.files } : {}),
    });
    a.start();
    const send = (...bytes: number[]): void => { stdin.listener!(Uint8Array.from(bytes)); };
    const type = (text: string): void => { send(...Array.from(text, (c) => c.charCodeAt(0))); };
    return { app: a, session, stdout, aids, send, type };
  }

  /**
   * Fill in the two required fields of a fresh form and submit.
   *
   * A FRESH FORM IS A **SEND** SINCE 2026-10-22, so callers must give `fakeFiles` a
   * `/tmp/a.bin` to READ -- see `SOURCE`. A send of a file that does not exist is refused by
   * `startTransfer` before any AID is sent, which is what made six tests here fail when the
   * default moved: the fixture, not the behavior.
   *
   * The tab count is unchanged. `Recfm` became applicable with the new default but it sorts
   * AFTER both file fields in `TRANSFER_FIELDS`, so Tab Tab still lands on `Local file`.
   */
  function fillAndSubmit(h: ReturnType<typeof app>): void {
    h.send(CTRL_T);
    h.send(0x09, 0x09);                    // Tab Tab: Local file
    h.type('/tmp/a.bin');
    h.send(0x09);                           // Tab: Host file
    h.type('A.BIN');
    h.send(ENTER);
  }

  /** The file a fresh (send) form reads, so `fillAndSubmit` can succeed. */
  const SOURCE = { '/tmp/a.bin': new Uint8Array([7, 7, 7]) };


  it('keeps the form OPEN and shows the validator message on a bad submit', () => {
    const h = app({ files: fakeFiles() });
    h.send(CTRL_T);
    h.send(ENTER);                          // Enter with both file fields empty
    expect(h.app.transferOpen).toBe(true);  // not closed
    expect(h.app.transferError).toMatch(/LocalFile/);
    expect(h.aids).toEqual([]);             // and nothing reached the host
  });

  it("shows the VALIDATOR'S OWN message, not a paraphrase", () => {
    // The validator is the single authority on what is legal; paraphrasing here is how the
    // TUI and the CLI would start to drift. MEASURED, not assumed: TransferOptionError's
    // constructor prepends `Transfer(): ` (transfer.ts:99) as x3270 does, so the form shows
    // the CLI's prefix too. Kept rather than stripped -- it is the validator's own text, and
    // the point of this test is that we do not edit it.
    const h = app({ files: fakeFiles() });
    h.send(CTRL_T);
    h.send(ENTER);
    expect(h.app.transferError).toBe("Transfer(): missing 'LocalFile' option");
  });

  it('refuses with a message when there is NO FILESYSTEM, rather than crashing', () => {
    // `files` is optional on AppOptions so every existing test constructs an App unchanged,
    // which means the absent case is reachable and must be handled on the form.
    const h = app();                        // no files
    fillAndSubmit(h);
    expect(h.app.transferOpen).toBe(true);
    expect(h.app.transferError).toMatch(/no file system/);
    expect(h.aids).toEqual([]);
  });

  it('RUNS a valid submit: the command is typed and Enter sent', () => {
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    expect(h.app.transferRunning).toBe(true);
    expect(h.app.transferError).toBeUndefined();
    expect(h.aids).toEqual([AID.ENTER]);
    // The IND$FILE command really reached the screen, which is the only thing the host sees.
    // `PUT`, NOT `GET`: a fresh form is a send since 2026-10-22, and this asserts the real
    // verb rather than being loosened to match either.
    const text = resolve(h.session.screen.snapshot(), {}).map((c) => c.text).join('');
    expect(text).toContain('IND$FILE PUT A.BIN');
  });

  it('shows the ENGINE\'S refusal on the form when a local check fails', () => {
    // THE PURPOSE IS UNCHANGED -- an engine refusal, not a validator one, must reach the form --
    // but the reachable case moved with the default. A SEND of a file that does not exist is
    // refused by `startTransfer` after the validator has passed, which is the same shape as the
    // receive-onto-an-existing-file case this used to use. `fakeFiles()` is deliberately EMPTY.
    const h = app({ files: fakeFiles() });
    fillAndSubmit(h);
    expect(h.app.transferRunning).toBe(false);
    expect(h.app.transferError).toMatch(/cannot read local file/);
    expect(h.aids).toEqual([]);
  });

  it('CLEARS a previous refusal when a later submit succeeds', () => {
    // A TRANSIENT refusal is the reachable case and needs NO edit to recover from, which is
    // what makes the bug reachable: `setFieldText`/`cycleField` both write `error: undefined`,
    // so any accepted edit clears the message by accident. Here the operator submits while the
    // session is briefly not in 3270 mode, the condition clears on its own, and they press
    // Enter again having touched nothing.
    //
    // WITHOUT THE CLEAR the stale error outranks everything for the WHOLE running transfer:
    // `statusLine` recomputes from the phase on every draw but returns `state.error` first
    // (`transferOverlay.ts`), so the form says 'not in 3270 mode' while a transfer the host IS
    // answering runs to completion, and then over the `done:` line after it. The GUI had the
    // same defect on its own success path and fixed it there; this is the TUI's half, so the
    // two front ends clear it at the same moment.
    const h = app({ files: fakeFiles(SOURCE) });
    const mode = vi.spyOn(h.session, 'is3270Mode').mockReturnValue(false);
    fillAndSubmit(h);
    expect(h.app.transferError, 'the transient refusal must show in the first place')
      .toMatch(/not in 3270 mode/);
    expect(h.aids).toEqual([]);

    mode.mockReturnValue(true);              // the condition clears on its own
    h.send(ENTER);                           // and nothing was typed in between

    expect(h.app.transferRunning).toBe(true);
    expect(h.app.transferError, 'a stale refusal would shadow the status line for the whole run')
      .toBeUndefined();
    expect(h.aids).toEqual([AID.ENTER]);
  });

  it('IGNORES a second Enter while a transfer is running', () => {
    // Starting a second transfer over the first would interleave two machines' frames on one
    // screen, and the host is answering the first one.
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    expect(h.aids).toEqual([AID.ENTER]);
    h.send(ENTER);
    expect(h.aids).toEqual([AID.ENTER]);    // no second prime, no second AID
  });

  it('CLOSING MID-TRANSFER ABORTS, so the host leaves transfer mode', () => {
    // Walking away leaves the host program waiting for a CUT frame that never comes, and the
    // operator's next keystroke goes into a host that is not listening for it.
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    h.send(CTRL_T);                         // close the form
    expect(h.app.transferOpen).toBe(false);
    expect(h.aids).toEqual([AID.ENTER, AckAid.ABORT]);   // PF2
  });

  it('closing an IDLE form sends nothing', () => {
    // The other side of the same guard: no run in flight means no abort, or every Esc out of
    // an untouched form would put a PF2 on the wire.
    const h = app({ files: fakeFiles() });
    h.send(CTRL_T);
    h.send(CTRL_T);
    expect(h.aids).toEqual([]);
  });

  it('does NOT abort twice when the form is closed after the run already ended', () => {
    // onDone clears transferRun, so a close afterwards must not call cancel on a finished
    // run -- the host has left transfer mode and would read a second PF2 as input into
    // whatever panel it painted next.
    //
    // THIS TEST CANNOT FAIL ALONE, and that is worth knowing rather than discovering later:
    // measured by mutation, deleting `this.transferRun = undefined` from onDone keeps the
    // whole TUI suite green, because `CutTransfer.cancel` is ITSELF idempotent and absorbs
    // the second call. Removing BOTH reddens core's own three cancel tests, not this one.
    // Defense in depth: this assertion pins the app's half of the contract so a reader does
    // not delete it as redundant, but the guarantee lives in core.
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    vi.advanceTimersByTime(700_000);        // past the overall deadline: the run ends
    expect(h.app.transferRunning).toBe(false);
    const after = [...h.aids];
    h.send(CTRL_T);
    expect(h.aids).toEqual(after);
  });

  it('a TIMED-OUT run leaves its message on the form, naming the recovery', () => {
    // ASSERTED ON WHAT IS DRAWN, and that is what caught a real defect: the status line is
    // narrow (54 columns then, 60 since Remap characters widened the labels) and truncates, so
    // the engine's original word order (reason, bytes, then the
    // recovery) put `(press Attn or Clear)` past the cut -- the operator saw only "transfer
    // did not complete within 600s after 0 bytes; " with nothing about what to do. The
    // recovery now leads the message. Same shape as the help string that did not fit, one
    // layer down.
    //
    // 2026-11-12: nothing started here (no frame of either kind), so the message is x3270's
    // "did not start", and the recovery leads only while the keyboard is still locked -- which
    // `sendAID` being a spy never does, so that half is forced through the OIA.
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    vi.spyOn(h.session.oia, 'isInhibited').mockReturnValue(true);
    vi.advanceTimersByTime(700_000);
    expect(h.stdout.all).toMatch(/Attn or Clear: transfer did not/);
  });

  it('a host back at its prompt gets no recovery advice, and the drawn line leads with the fact', () => {
    const h = app({ files: fakeFiles(SOURCE) });
    fillAndSubmit(h);
    vi.advanceTimersByTime(700_000);
    expect(h.stdout.all).toMatch(/transfer did not start within 30s/);
    expect(h.stdout.all).not.toMatch(/Attn or Clear|may still be/);
  });
});

describe('-oversize auto: a resize says when it applies', () => {
  // A geometry-mode session whose measure reads the FAKE terminal at call time, exactly as
  // main.ts's reads process.stdout -- so a connect here measures what the test resized to.
  interface GeometryHarness extends Harness {
    /** stdout AND stderr, in the order written, so "stderr after leaving the alternate screen" is checkable. */
    log: string[];
    /** Feed the session bytes as the host, on the current connection. */
    hostSends(...bytes: number[]): void;
    /** Negotiate TN3270E with BIND-IMAGE granted, so a BIND is accepted. */
    negotiateBindImage(): void;
  }
  function geometryHarness(setting: GeometrySetting, rows = 25, cols = 80): GeometryHarness {
    const sent: number[] = [];
    const conn: Connection = {
      write: (b) => { sent.push(...b); }, close: () => {},
      onData: undefined, onClose: undefined, onError: undefined,
    };
    const log: string[] = [];
    const stdout = new FakeStdout(rows, cols);
    const write = stdout.write.bind(stdout);
    stdout.write = (text: string): void => { log.push(text); write(text); };
    const session = new Session({
      connect: () => conn,
      geometry: setting,
      measure: () => measureTerminal({ rows: stdout.rows, cols: stdout.columns }),
    });
    const stdin = new FakeStdin();
    const host = new FakeHost();
    host.stderr = { write: (text: string) => { log.push(text); host.errors.push(text); } };
    const app = new App({ session, stdin, stdout, host, depth: 0 });
    const hostSends = (...bytes: number[]): void => { conn.onData?.(Uint8Array.from(bytes)); };
    const sb = (...body: number[]): void => { hostSends(T.IAC, T.SB, O.TN3270E, ...body, T.IAC, T.SE); };
    // The TN3270E exchange from core's oversize-session.test.ts, reading back the device type
    // the session requested rather than guessing it.
    const negotiateBindImage = (): void => {
      const reqStart = sent.length;
      hostSends(T.IAC, T.DO, O.TN3270E);
      sb(Tn3270eOp.SEND, Tn3270eOp.DEVICE_TYPE);
      const reqIdx = sent.findIndex((b, i) =>
        i >= reqStart && b === Tn3270eOp.DEVICE_TYPE && sent[i + 1] === Tn3270eOp.REQUEST);
      const seStart = sent.indexOf(T.SE, reqIdx);
      const ttype = Array.from(sent.slice(reqIdx + 2, seStart - 1), (c) => c);
      sb(Tn3270eOp.DEVICE_TYPE, Tn3270eOp.IS, ...ttype, Tn3270eOp.CONNECT,
        ...Array.from('TESTLU01', (c) => c.charCodeAt(0)));
      sb(Tn3270eOp.FUNCTIONS, Tn3270eOp.IS, Tn3270eFunc.BIND_IMAGE, Tn3270eFunc.RESPONSES);
    };
    return { app, session, stdin, stdout, host, log, hostSends, negotiateBindImage };
  }
  /** A BIND-IMAGE record with a 0x7f (explicit) screen size. From core's oversize-session.test.ts. */
  function bind7f(rd: number, cd: number, ra: number, ca: number): number[] {
    const b = new Uint8Array(28);
    b[0] = BIND_RU;
    b[BIND_OFF.RD] = rd; b[BIND_OFF.CD] = cd; b[BIND_OFF.RA] = ra; b[BIND_OFF.CA] = ca;
    b[BIND_OFF.SSIZE] = 0x7f;
    return [Tn3270eDataType.BIND_IMAGE, 0, 0, 0, 0, ...b, T.IAC, T.EOR];
  }
  /** Let a reconnect's promise chain settle. */
  const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
  const AUTO: GeometrySetting = { oversize: { kind: 'auto' } };
  const APPLIES = /applies at the next reconnect/g;
  function announcements(h: Harness | GeometryHarness): string[] {
    return h.stdout.all.match(APPLIES) ?? [];
  }
  function resize(h: Harness, rows: number, cols: number): void {
    h.stdout.resize(rows, cols);
    h.host.fire('SIGWINCH');
  }

  it('connected under auto: a resize to a new fit says so, naming the size', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    expect(h.session.screen.alternateSize).toEqual({ rows: 24, cols: 80 });
    h.app.start();
    resize(h, 51, 132);
    expect(h.stdout.all).toContain('window now fits 50 rows by 132 columns; applies at the next reconnect');
    expect(announcements(h)).toHaveLength(1);
    resize(h, 63, 160);
    expect(h.stdout.all).toContain('window now fits 62 rows by 160 columns');
    expect(announcements(h)).toHaveLength(2);
  });

  it('a spurious SIGWINCH does not say it again', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 51, 132);
    h.host.fire('SIGWINCH');
    h.host.fire('SIGWINCH');
    expect(announcements(h)).toHaveLength(1);
  });

  it('a different window that resolves to the SAME size is not announced twice', async () => {
    // The 14-bit clamp: 40x600 and 41x600 both resolve to 27 rows by 600 columns (16383 / 600),
    // so the second resize changes nothing a reconnect would do. The no-change guard in
    // onResize cannot catch this -- the terminal DID change size -- only the last-announced
    // check can.
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 41, 600);
    expect(h.stdout.all).toContain('window now fits 27 rows by 600 columns');
    resize(h, 42, 600);
    expect(announcements(h)).toHaveLength(1);
  });

  it('a resize back to what is in effect says nothing, and leaving it again is announced again', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 30, 90);          // fits 29x90: announced
    expect(announcements(h)).toHaveLength(1);
    resize(h, 25, 80);          // back to 24x80, the alternate in effect: nothing to apply
    expect(announcements(h)).toHaveLength(1);
    // The first message was painted over long ago, so leaving again is news again.
    resize(h, 30, 90);
    expect(announcements(h)).toHaveLength(2);
  });

  it('a window smaller than the model is announced as the model a reconnect falls back to', async () => {
    const h = geometryHarness({ model: '3278-2-E', oversize: { kind: 'auto' } }, 30, 100);
    await h.session.connect('h', 23);
    expect(h.session.screen.alternateSize).toEqual({ rows: 29, cols: 100 });
    h.app.start();
    // Fits 23x80: less than the model, so a reconnect gives the model's 24x80 -- a change from
    // 29x100, announced as what the reconnect will DO, not as the 23 rows that do not apply.
    resize(h, 24, 80);
    expect(announcements(h)).toHaveLength(1);
    expect(h.stdout.all).toContain(
      'window no longer fits an oversize; the model\'s 24 rows by 80 columns applies at the next reconnect');
    expect(h.stdout.all).not.toContain('23 rows');
  });

  it('never under none or a fixed size', async () => {
    for (const oversize of [{ kind: 'none' }, { kind: 'fixed', rows: 30, cols: 90 }] as const) {
      const h = geometryHarness({ oversize });
      await h.session.connect('h', 23);
      h.app.start();
      resize(h, 51, 132);
      expect(announcements(h), oversize.kind).toHaveLength(0);
    }
  });

  it('never in legacy mode', async () => {
    const h = harness();
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 51, 132);
    expect(announcements(h)).toHaveLength(0);
  });

  it('never while disconnected: the next connect measures anyway', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.session.disconnect();
    h.app.start();
    resize(h, 51, 132);
    expect(announcements(h)).toHaveLength(0);
  });

  it('never when the terminal became too small for the current screen: that message stands', async () => {
    const h = geometryHarness(AUTO, 51, 132);
    await h.session.connect('h', 23);
    h.session.screen.useAlternateSize();      // the host's Erase/Write Alternate: 50x132
    h.app.start();
    resize(h, 30, 100);                       // too small for 50x132, and a new fit
    expect(h.stdout.all).toContain('terminal too small');
    expect(announcements(h)).toHaveLength(0);
    expect(h.stdout.all.endsWith('Resize to continue.')).toBe(true);
  });

  it('a reconnect that applied the size forgets the announcement', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 51, 132);
    await h.session.connect('h', 23);         // applies 50x132
    expect(h.session.screen.alternateSize).toEqual({ rows: 50, cols: 132 });
    resize(h, 25, 80);                        // now 24x80 is the change
    expect(h.stdout.all).toContain('window now fits 24 rows by 80 columns');
    expect(announcements(h)).toHaveLength(2);
  });

  it('a reconnect forgets the announcement even when it applied a DIFFERENT size', async () => {
    // Resizes while disconnected announce nothing and record nothing, so the reconnect below
    // applies 29x90 with 50x132 still remembered as announced. Without the reset on 'geometry',
    // growing back to 51x132 would be taken for a repeat and the operator told nothing.
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 51, 132);                       // announces 50x132
    h.session.disconnect();
    resize(h, 30, 90);                        // disconnected: silent
    await h.session.connect('h', 23);         // applies 29x90
    expect(h.session.screen.alternateSize).toEqual({ rows: 29, cols: 90 });
    resize(h, 51, 132);
    expect(announcements(h)).toHaveLength(2);
  });

  it('a fit swallowed while suspended is announced once the screen is back', async () => {
    // The screen is 24x100. 24x99 cannot hold it (suspended) and resolves to the model's 24x80;
    // 24x100 holds it again and resolves to the same 24x80. The first was never SHOWN -- the
    // too-small message owns row 1 -- so it must not count as announced.
    const h = geometryHarness(AUTO, 25, 100);
    await h.session.connect('h', 23);
    h.session.screen.useAlternateSize();      // the host's Erase/Write Alternate: 24x100
    h.app.start();
    resize(h, 24, 99);
    expect(h.stdout.all).toContain('terminal too small');
    expect(announcements(h)).toHaveLength(0);
    resize(h, 24, 100);
    expect(announcements(h)).toHaveLength(1);
    expect(h.stdout.all).toContain("the model's 24 rows by 80 columns applies at the next reconnect");
  });

  it('a reconnect whose auto fell back writes the notice to stderr and flashes it once', async () => {
    const h = geometryHarness({ model: '3278-4-E', oversize: { kind: 'auto' } }, 51, 132);
    await h.session.connect('h', 23);
    expect(h.session.lastGeometryNotice).toBeUndefined();
    h.app.start();
    expect(h.host.errors).toEqual([]);        // the first connect's notice is main.ts's to print
    h.stdout.resize(30, 132);                 // fits 29x132: less than model 4's 43 rows
    await h.session.connect('h', 23);
    const notice = h.session.lastGeometryNotice!;
    expect(notice).toMatch(/less than model 3278-4-E's 43 rows by 80 columns; using the model/);
    expect(h.stdout.all.split(notice)).toHaveLength(2);          // flashed once, on screen
    // HELD until the terminal is handed back: stderr is the same tty, so written now it would
    // land on the alternate screen over the 3270 cells, and vanish with that buffer on quit.
    expect(h.host.errors).toEqual([]);
    h.app.restore();
    expect(h.host.errors).toEqual([`${notice}\n`]);
    // ONE ordered log of both streams: the stderr line must come AFTER leaving the alternate
    // buffer, or it lands on the 3270 screen and vanishes with it.
    expect(h.log.indexOf(`${notice}\n`)).toBeGreaterThan(h.log.lastIndexOf(ALT_OFF));
    h.app.restore();                                            // idempotent: not written twice
    expect(h.host.errors).toHaveLength(1);
  });

  it('a notice the screen cannot show (suspended) still reaches stderr on quitting', async () => {
    // A reconnect that changes the geometry resets the screen to the 24x80 default, so the only
    // way to be suspended when its notice arrives is a terminal shorter than 24 rows -- which is
    // also exactly a window that makes `auto` fall back.
    const h = geometryHarness({ model: '3278-2-E', oversize: { kind: 'auto' } }, 51, 132);
    await h.session.connect('h', 23);
    h.app.start();
    resize(h, 23, 80);                        // too small even for 24x80: suspended
    expect(h.stdout.all).toContain('terminal too small');
    await h.session.connect('h', 23);         // fits 22x80: falls back to the model
    const notice = h.session.lastGeometryNotice!;
    expect(notice).toMatch(/using the model/);
    expect(h.stdout.all).not.toContain(notice);
    expect(h.stdout.all.endsWith('Resize to continue.')).toBe(true);
    h.app.restore();
    expect(h.host.errors).toEqual([`${notice}\n`]);
  });

  it('a BIND that narrows the alternate does not fool it: compared with what the CONNECT resolved', async () => {
    // auto 62x160, then a BIND narrowing `screen.alternateSize` to 50x132. A reconnect resolves
    // from the window, not the BIND, so 63x160 changes nothing and 51x132 changes 62x160 -> 50x132.
    const h = geometryHarness(AUTO, 63, 160);
    await h.session.connect('h', 23);
    h.negotiateBindImage();
    h.hostSends(...bind7f(24, 80, 50, 132));
    expect(h.session.screen.alternateSize).toEqual({ rows: 50, cols: 132 });   // premise
    h.app.start();
    resize(h, 51, 132);
    expect(h.stdout.all).toContain('window now fits 50 rows by 132 columns; applies at the next reconnect');
    expect(announcements(h)).toHaveLength(1);
    resize(h, 63, 160);
    expect(announcements(h)).toHaveLength(1);
  });

  it('a change of terminal type alone is a change: IBM-DYNAMIC 24x80 to the plain model 24x80', async () => {
    const h = geometryHarness({ model: '3278-2-E', oversize: { kind: 'auto' } }, 25, 80);
    await h.session.connect('h', 23);
    expect(h.session.resolvedGeometry?.terminalType).toBe('IBM-DYNAMIC');   // premise: fits 24x80
    h.app.start();
    resize(h, 24, 80);                        // fits 23x80: the plain model, same 24x80
    expect(h.stdout.all).toContain(
      'window no longer fits an oversize; the model\'s 24 rows by 80 columns applies at the next reconnect');
  });

  it('the first connect\'s notice is flashed by start(), and not queued for stderr again', async () => {
    const h = geometryHarness({ model: '3278-4-E', oversize: { kind: 'auto' } }, 25, 80);
    await h.session.connect('h', 23);
    const notice = h.session.lastGeometryNotice!;
    expect(notice).toMatch(/using the model/);
    h.app.start();
    expect(h.stdout.all.split(notice)).toHaveLength(2);
    h.app.restore();
    expect(h.host.errors).toEqual([]);        // main.ts wrote it; writing again would double it
  });

  it('two reconnects with notices: both reach stderr, in order', async () => {
    const h = geometryHarness({ model: '3278-4-E', oversize: { kind: 'auto' } }, 51, 132);
    await h.session.connect('h', 23);
    h.app.start();
    h.stdout.resize(30, 132);
    await h.session.connect('h', 23);
    const first = h.session.lastGeometryNotice!;
    h.stdout.resize(25, 80);
    await h.session.connect('h', 23);
    const second = h.session.lastGeometryNotice!;
    expect(first).not.toBe(second);
    h.app.restore();
    expect(h.host.errors).toEqual([`${first}\n`, `${second}\n`]);
  });

  it('the reconnect keystroke\'s flash survives that keystroke\'s own repaint (25x80, screen on row 1)', async () => {
    // Enter on a disconnected session reconnects, and connect() resolves the geometry
    // SYNCHRONOUSLY inside the keystroke -- so a flash shown from the 'geometry' event was painted
    // over by the draw `apply()` does next.
    const h = geometryHarness({ model: '3278-4-E', oversize: { kind: 'auto' } }, 25, 80);
    await h.session.connect('h', 23);
    h.app.start();
    h.session.disconnect();
    const before = h.stdout.written.length;
    h.app.onInput(enc('\r'));
    await settle();
    expect(h.session.isConnected()).toBe(true);                 // premise: Enter reconnected
    const notice = h.session.lastGeometryNotice!;
    const after = h.stdout.written.slice(before).join('');
    const at = after.lastIndexOf(`\x1b[1;1H\x1b[0m\x1b[K${notice}`);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(after.indexOf('\x1b[1;', at + 1)).toBe(-1);         // nothing wrote row 1 after it
  });

  it('a notice that arrives after the terminal was handed back goes straight to stderr', async () => {
    const h = geometryHarness({ model: '3278-4-E', oversize: { kind: 'auto' } }, 51, 132);
    await h.session.connect('h', 23);
    h.app.start();
    h.app.restore();
    const written = h.stdout.written.length;
    h.stdout.resize(25, 80);
    await h.session.connect('h', 23);
    const notice = h.session.lastGeometryNotice!;
    expect(h.host.errors).toEqual([`${notice}\n`]);
    expect(h.stdout.written.length).toBe(written);              // nothing painted on the shell
  });

  it('a reconnect with no notice writes nothing to stderr', async () => {
    const h = geometryHarness(AUTO);
    await h.session.connect('h', 23);
    h.app.start();
    await h.session.connect('h', 23);
    expect(h.host.errors).toEqual([]);
  });
});

describe('highlightBold reaches resolve (B2 Part 2a)', () => {
  // An intensified field in 3279 mode: SGR 1 only with highlightBold.
  const paint = (highlightBold: boolean | undefined): string => {
    const session = makeSession();
    session.screen.setFieldAttribute(0, 0x08);   // FA intensity 10: intensified
    session.screen.setChar(1, 0xc1);
    const app = new App({
      session, stdin: new FakeStdin(), stdout: new FakeStdout(25, 80), host: new FakeHost(), depth: 256,
      ...(highlightBold !== undefined ? { highlightBold } : {}),
    });
    const out = (app as unknown as { stdout: FakeStdout }).stdout;
    app.start();
    return out.written.join('');
  };
  const bold = (s: string) => [...s.matchAll(/\x1b\[([0-9;]*)m/g)].some((m) => {
    const ps = m[1]!.split(';');
    for (let i = 0; i < ps.length; i++) {
      if ((ps[i] === '38' || ps[i] === '48') && ps[i + 1] === '5') { i += 2; continue; }
      if (ps[i] === '1') return true;
    }
    return false;
  });
  it('bold with it, not without', () => {
    expect(bold(paint(true))).toBe(true);
    expect(bold(paint(undefined))).toBe(false);
  });
});

/**
 * THE MOUSE (15d piece A, Task 10): c3270's BUTTON1_RELEASED, c3270/screen.c:1757 -- a button-1
 * release on a screen cell moves the cursor there, in 3270 mode (x3270's rule, which `resolveClick`
 * applies for every front end). Reports are xterm SGR (`ESC [ < b ; x ; y` then `M`/`m`), 1-based.
 */
describe('the mouse', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** Connected, unlocked, in 3270 mode, started: a click can move the cursor and a byte can type. */
  async function clicky(rows = 25, cols = 80) {
    const h = await unlockedHarness(rows, cols);
    vi.spyOn(h.session, 'is3270Mode').mockReturnValue(true);
    h.app.start();
    return h;
  }
  /** The first screen row's text, to show nothing of a report was typed. */
  const row0 = (s: Session): string => Array.from({ length: 80 }, (_, i) => cellText(s, i)).join('');
  const BLANK = ' '.repeat(80);

  it('start-up turns reporting on, after entering the alternate buffer', () => {
    const h = harness();
    h.app.start();
    const on = h.stdout.all.indexOf(MOUSE_ON);
    expect(on).toBeGreaterThan(h.stdout.all.indexOf(ALT_ON));
    expect(h.stdout.all.indexOf(ALT_ON)).toBeGreaterThanOrEqual(0);
  });

  it('with mouse: false (-nomouse) it is never turned on, and so never off', () => {
    const stdout = new FakeStdout(25, 80);
    const host = new FakeHost();
    const app = new App({ session: makeSession(), stdin: new FakeStdin(), stdout, host, depth: 0, mouse: false });
    app.start();
    app.restore();
    expect(stdout.all).not.toContain(MOUSE_ON);
    expect(stdout.all).not.toContain(MOUSE_OFF);
    expect(stdout.all).toContain(ALT_OFF);
  });

  it('quitting turns it off BEFORE leaving the alternate buffer', () => {
    const h = harness();
    h.app.start();
    h.app.onInput(Uint8Array.from([0x1d]));          // Ctrl-]
    const off = h.stdout.all.indexOf(MOUSE_OFF);
    expect(off).toBeGreaterThan(h.stdout.all.indexOf(MOUSE_ON));
    expect(off).toBeLessThan(h.stdout.all.indexOf(ALT_OFF));
    expect(h.host.exits).toEqual([0]);
  });

  it.each(['uncaughtException', 'SIGTERM'])('the bail path (%s) turns it off before leaving too', (path) => {
    const h = harness();
    h.app.start();
    h.host.fire(path, path === 'SIGTERM' ? undefined : new Error('boom'));
    const off = h.stdout.all.indexOf(MOUSE_OFF);
    expect(off, path).toBeGreaterThan(0);
    expect(off, path).toBeLessThan(h.stdout.all.indexOf(ALT_OFF));
  });

  it('a release at x=21, y=3 on a 24x80 screen in 25x80 moves the cursor to 2*80+20', async () => {
    const h = await clicky();
    const before = h.stdout.all.length;
    h.app.onInput(enc('\x1b[<0;21;3m'));
    expect(h.session.screen.cursor).toBe(180);
    expect(row0(h.session)).toBe(BLANK);
    // AND REPAINTED: the renderer's last write puts the terminal's cursor on the clicked cell
    // (1-based row 3, column 21), so the user sees the move rather than at the next keystroke.
    expect(h.stdout.all.slice(before).endsWith('\x1b[3;21H')).toBe(true);
  });

  it('while suspended (terminal shrunk below the screen) a click moves nothing', async () => {
    const h = await clicky();
    h.stdout.resize(20, 80);
    h.host.fire('SIGWINCH');
    expect(h.stdout.all).toContain('terminal too small');
    h.app.onInput(enc('\x1b[<0;21;3m'));
    expect(h.session.screen.cursor).toBe(0);
  });

  it('an X10 click (ESC [ M, a terminal without 1006) moves the cursor and types nothing', async () => {
    const h = await clicky();
    const x10 = (cb: number, x: number, y: number) => Uint8Array.from([0x1b, 0x5b, 0x4d, 32 + cb, 32 + x, 32 + y]);
    h.app.onInput(x10(0, 21, 3));                    // button 1 down
    h.app.onInput(x10(3, 21, 3));                    // a release, button unnamed
    expect(h.session.screen.cursor).toBe(180);
    h.app.onInput(x10(1, 5, 1));                     // button 2 down...
    h.app.onInput(x10(3, 5, 1));                     // ...and up: not button 1, nothing moves
    expect(h.session.screen.cursor).toBe(180);
    h.app.onInput(x10(3, 5, 1));                     // a release with no press before it
    expect(h.session.screen.cursor).toBe(180);
    h.app.onInput(x10(64, 5, 1));                    // the wheel, which xterm never releases...
    h.app.onInput(x10(3, 5, 1));                     // ...so a release after it is not button 1's
    expect(h.session.screen.cursor).toBe(180);
    // Split across reads, as a slow link might: held, not typed.
    h.app.onInput(Uint8Array.from([0x1b, 0x5b, 0x4d, 32]));
    h.app.onInput(Uint8Array.from([32 + 1, 32 + 1]));
    h.app.onInput(x10(3, 1, 1));
    expect(h.session.screen.cursor).toBe(0);
    expect(row0(h.session)).toBe(BLANK);
    expect(cellText(h.session, 180)).toBe(' ');
  });

  it('in 30x90 (rowOffset 3, colOffset 5) the click lands on the cell it was drawn at', async () => {
    const h = await clicky(30, 90);
    // Screen (2,20) is drawn at 1-based terminal row 2+1+3 and column 20+1+5.
    h.app.onInput(enc('\x1b[<0;26;6m'));
    expect(h.session.screen.cursor).toBe(180);
    h.app.onInput(enc('\x1b[<0;6;4m'));            // the screen's first cell
    expect(h.session.screen.cursor).toBe(0);
  });

  it('in 30x90 a click on the hint row, a border or the OIA moves nothing', async () => {
    const h = await clicky(30, 90);
    h.app.onInput(enc('\x1b[<0;26;6m'));
    expect(h.session.screen.cursor).toBe(180);
    // hint row 2, top border row 3, left border col 5, right border col 86, OIA row 28,
    // bottom border row 29.
    for (const r of ['\x1b[<0;26;2m', '\x1b[<0;26;3m', '\x1b[<0;5;6m', '\x1b[<0;86;6m',
      '\x1b[<0;26;28m', '\x1b[<0;26;29m']) {
      h.app.onInput(enc(r));
      expect(h.session.screen.cursor, JSON.stringify(r)).toBe(180);
    }
    expect(row0(h.session)).toBe(BLANK);
  });

  it('a press, the wheel, button 2 and a shift-release move and type nothing', async () => {
    const h = await clicky();
    for (const r of ['\x1b[<0;21;3M', '\x1b[<64;5;5M', '\x1b[<65;5;5M', '\x1b[<1;21;3m',
      '\x1b[<2;21;3m', '\x1b[<4;21;3m']) {
      h.app.onInput(enc(r));
      expect(h.session.screen.cursor, JSON.stringify(r)).toBe(0);
    }
    expect(row0(h.session)).toBe(BLANK);
  });

  it('a release on the OIA row (y=25 in 25x80) moves nothing', async () => {
    const h = await clicky();
    h.app.onInput(enc('\x1b[<0;21;25m'));
    expect(h.session.screen.cursor).toBe(0);
  });

  it('outside 3270 mode a click moves nothing (x3270\'s rule, not c3270\'s)', async () => {
    const h = await unlockedHarness();
    vi.spyOn(h.session, 'is3270Mode').mockReturnValue(false);
    h.app.start();
    h.app.onInput(enc('\x1b[<0;21;3m'));
    expect(h.session.screen.cursor).toBe(0);
  });

  it('with the keypad list open, a release is consumed: nothing moves and the list stays', async () => {
    const h = await clicky();
    dispatchToggle(h.app);
    h.app.onInput(enc('\x1b[<0;21;3m'));
    expect(h.app.overlayOpen).toBe(true);
    expect(h.session.screen.cursor).toBe(0);
    vi.advanceTimersByTime(100);
    expect(h.app.overlayOpen).toBe(true);
  });

  it('with the transfer form open, a report types nothing into its field', async () => {
    const h = await clicky();
    h.app.onInput(Uint8Array.from([0x14]));          // Ctrl-T
    h.app.onInput(Uint8Array.from([0x09, 0x09]));    // Tab, Tab: Direction -> Host -> Local file
    expect(h.app.transferOpen).toBe(true);
    const before = JSON.stringify(h.app.transferValues);
    h.app.onInput(enc('\x1b[<0;21;3m'));
    h.app.onInput(enc('a\x1b[<0;21;3mb'));           // the bytes around a report survive
    expect(h.app.transferOpen).toBe(true);
    expect(h.app.transferValues.localFile).toBe('ab');
    expect(before).not.toContain('ab');
    expect(h.session.screen.cursor).toBe(0);
  });

  it('with the transfer form open, a PARTIAL report is dropped with everything after it', async () => {
    const h = await clicky();
    h.app.onInput(Uint8Array.from([0x14]));          // Ctrl-T
    h.app.onInput(Uint8Array.from([0x09, 0x09]));    // Tab, Tab: Direction -> Host -> Local file
    h.app.onInput(enc('x\x1b[<0;2'));
    expect(h.app.transferValues.localFile).toBe('x');
    // Longer than 7 bytes too, so a scan that skipped by the STRING 'partial's length (7) rather
    // than stopping would leave `;3` behind to type.
    h.app.onInput(enc('y\x1b[<0;21;3'));
    expect(h.app.transferValues.localFile).toBe('xy');
  });

  it('a report split across two reads inside the timeout still moves the cursor', async () => {
    const h = await clicky();
    h.app.onInput(enc('\x1b[<0;2'));
    vi.advanceTimersByTime(10);
    h.app.onInput(enc('1;3m'));
    expect(h.session.screen.cursor).toBe(180);
    expect(row0(h.session)).toBe(BLANK);
  });

  it('a report split PAST the timeout is discarded: its head types nothing, no `[`', async () => {
    const h = await clicky();
    h.app.onInput(enc('\x1b[<0;2'));
    expect(vi.getTimerCount()).toBe(1);              // waiting, not discarded at once
    vi.advanceTimersByTime(100);
    h.app.onInput(enc('1;3m'));
    // The head went with the timer; the tail, arriving alone, is ordinary text -- the same
    // boundary ESC_TIMEOUT_MS documents for a split function key.
    expect(row0(h.session).trimEnd()).toBe('1;3m');
    expect(h.session.screen.cursor).not.toBe(180);
  });

  it('a report whose ESC was promoted is still a report, and types no `[`', async () => {
    const h = await clicky();
    h.app.onInput(Uint8Array.from([0x1b]));
    vi.advanceTimersByTime(100);                     // past ESC_TIMEOUT_MS: now PROMOTED
    h.app.onInput(enc('[<0;21;3m'));
    expect(h.session.screen.cursor).toBe(180);
    expect(row0(h.session)).toBe(BLANK);
  });

  it('a report sharing a read with typed text drops neither', async () => {
    const h = await clicky();
    h.app.onInput(enc('A\x1b[<0;21;3mB'));
    expect(cellText(h.session, 0)).toBe('A');
    expect(cellText(h.session, 180)).toBe('B');
  });
});
