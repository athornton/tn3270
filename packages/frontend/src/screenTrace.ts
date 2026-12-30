/**
 * Continuous screen saving: x3270's screen trace (Common/screentrace.c), over `Session.onScreenLost`.
 * Writes each screen as it is about to be lost, separated as x3270 separates them, and on `stop()`
 * records the screen then showing if it has data (screentrace.c:571-573), finishes an HTML
 * document, and closes the sink. A sink failure stops it and is reported once.
 */
import type { ScreenSnapshot } from '@tn3270/core';
import { htmlHead, htmlScreen, HTML_FOOT, screenToText, type PrintOptions } from './printScreen.js';

/** Where the screens go: a file or a command's stdin, supplied by the front end. */
export interface TraceSink {
  /** Throws if the bytes cannot be written. */
  write(text: string): void;
  /** Rejects if the file or the command failed (a command's non-zero exit). */
  close(): Promise<void>;
  /**
   * Force-stop NOW, without waiting for `close()` -- for a caller (the CLI's EPIPE handler) whose
   * own bound on `close()` has already run out and is about to exit anyway. A file sink has
   * nothing to kill and omits this; a command sink SIGTERMs its child (and, since `sh -c cmd` can
   * itself spawn a grandchild the signal would not otherwise reach, its whole process group).
   * Optional, not a no-op default: a sink with no process has nothing for `ScreenTraceWriter.kill()`
   * to call.
   */
  kill?(): void;
}

/** The Node half, injected so `frontend` stays free of `node:fs` (`@tn3270/node-files` has it). */
export interface PrintIo {
  /**
   * Open a file. `'truncate'` and `'append'` throw if it cannot be opened (a missing
   * directory, say). `'exclusive'` ALSO throws if the path already exists -- atomically, with
   * no separate existence check first -- for the caller doing x3270's own default-name search
   * (a `$UNIQUE` retry loop over `O_EXCL|O_CREAT`, Common/util.c:578-591): that throw's
   * `.code` is `'EEXIST'`, the same shape Node's own `fs` errors have.
   */
  openFile(path: string, mode: 'truncate' | 'append' | 'exclusive'): TraceSink;
  /** `sh -c command` with the text on its stdin; `close()` rejects on a non-zero exit. */
  openCommand(command: string): TraceSink;
  /** For x3270's default trace file name, `/tmp/x3scr.PID.txt`. */
  readonly tmpdir: string;
  readonly pid: number;
  /** For `~/`-expansion of an explicit ScreenTrace file name (`expandTilde`, cli/src/print.ts). */
  readonly homedir: string;
}

/** What the writer needs of a session. `Session` satisfies it. */
export interface ScreenLostSource {
  onScreenLost(fn: (snap: ScreenSnapshot) => void): () => void;
  readonly screen: { snapshot(): ScreenSnapshot; hasData(): boolean };
}

export interface ScreenTraceOptions {
  readonly format: 'text' | 'html';
  readonly sink: TraceSink;
  /** `rule`: a row of `=` (a file). `formfeed`: `\f` (a printer). Text only. */
  readonly separator: 'rule' | 'formfeed';
  /** Scheme and highlightBold for HTML; caption and oia are not used in a trace. */
  readonly print?: PrintOptions;
  readonly onError?: (reason: string) => void;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * `this.opts.print` with `caption`/`oia` dropped rather than set to `undefined` --
 * `exactOptionalPropertyTypes` (tsconfig.base.json) treats an explicit `caption: undefined` on a
 * `caption?: string` property as a type error (it is not the same as omitting the key), so
 * `{ ...this.opts.print, caption: undefined, oia: undefined }` does not compile here. Confirmed
 * with `npm run typecheck` against this exact file.
 */
function printForTrace(print: PrintOptions | undefined): PrintOptions {
  if (print === undefined) return {};
  const { caption: _caption, oia: _oia, ...rest } = print;
  return rest;
}

/**
 * x3270's screentrace over `Session.onScreenLost`.
 *
 * TWO RE-ENTRANCY CONTRACTS, both load-bearing for callers that run `onError` or inspect `.error`
 * synchronously (Tasks 7 and 9 both do):
 *
 * - **A failure during construction never calls `onError`.** `new ScreenTraceWriter(...)` has not
 *   returned yet, so a caller's `const w = new ScreenTraceWriter(...)` has not bound `w` -- an
 *   `onError` that touches `w` (directly, or by calling `w.stop()`) would hit `w`'s temporal dead
 *   zone and throw out of the constructor, which would also skip closing the sink. A construction
 *   failure is still recorded (`.error` is set before the constructor returns); callers that care
 *   check `.error` immediately after constructing, rather than relying on `onError`.
 * - **`onError` may call `stop()` re-entrantly** (reporting a failure is a natural place to shut
 *   the writer down). `stop()` marks itself stopped and unsubscribes BEFORE it writes the final
 *   screen, so a re-entrant call made from inside that very write sees itself as already stopped
 *   and returns immediately, without touching the sink's `close()` a second time.
 */
export class ScreenTraceWriter {
  private screens = 0;
  private failed: string | undefined;
  private stopped = false;
  private readonly unsubscribe: () => void;
  /** False until the constructor body has finished -- see the class doc's first contract. */
  private built = false;

  constructor(private readonly source: ScreenLostSource, private readonly opts: ScreenTraceOptions) {
    this.unsubscribe = source.onScreenLost((snap) => { this.record(snap); });
    if (opts.format === 'html') this.write(htmlHead('Screen trace', opts.print?.scheme));
    this.built = true;
  }

  /** Screens written so far. */
  get count(): number { return this.screens; }
  /** Why it stopped by itself, if it did. */
  get error(): string | undefined { return this.failed; }

  private write(text: string): void {
    if (this.failed !== undefined) return;
    try {
      this.opts.sink.write(text);
    } catch (e) {
      this.fail(reasonOf(e));
    }
  }

  private fail(reason: string): void {
    if (this.failed !== undefined) return;
    this.failed = reason;
    this.unsubscribe();
    // Not during construction -- see the class doc's first contract: `w` is still in its TDZ.
    if (this.built) this.opts.onError?.(reason);
  }

  /**
   * `final` is `stop()`'s own call recording the screen then showing: it must run even though
   * `stop()` has already marked this writer `stopped` (and unsubscribed) by the time it calls
   * this -- see the class doc's second contract. No other caller passes `true`.
   */
  private record(snap: ScreenSnapshot, final = false): void {
    if (this.failed !== undefined) return;
    if (!final && this.stopped) return;
    const print = printForTrace(this.opts.print);
    if (this.opts.format === 'html') {
      this.write(htmlScreen(snap, print));
    } else {
      if (this.screens > 0) this.write(this.opts.separator === 'formfeed' ? '\f' : `${'='.repeat(snap.cols)}\n`);
      this.write(screenToText(snap, print));
    }
    if (this.failed === undefined) this.screens++;
  }

  /**
   * Record the current screen if it has data, finish, close. Idempotent. Everything up to the
   * sink's `close()` runs synchronously, so a caller that cannot await (Electron's `before-quit`)
   * still gets the last screen written.
   *
   * MARKS ITSELF STOPPED BEFORE THE FINAL RECORD, not after: the final write can fail, `fail` can
   * call `onError`, and `onError` can call `stop()` right back -- if that re-entrant call still
   * saw `stopped === false` it would run its own `close()`, and then this call would run a SECOND
   * `close()` once the re-entrant one returned. Setting `stopped` first makes the re-entrant call
   * a no-op, so exactly one call reaches `close()`.
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.unsubscribe();
    if (this.failed === undefined && this.source.screen.hasData()) {
      this.record(this.source.screen.snapshot(), true);
    }
    if (this.opts.format === 'html') this.write(HTML_FOOT);
    try {
      await this.opts.sink.close();
    } catch (e) {
      this.fail(reasonOf(e));
    }
  }

  /**
   * Force-stop the sink NOW, for a caller already committed to giving up on `stop()` finishing in
   * time (the CLI's EPIPE handler, once its own bound on `close()` has run out). Does not mark
   * this writer stopped, write a final screen, or touch `.error` -- `stop()` (already in flight,
   * in that caller's case) owns all of that; this only reaches for the one thing `stop()` cannot
   * do on its own, cutting short a command sink's possibly-unbounded wait on its child's exit. A
   * no-op for a sink with no process (a file) or no `kill()` implementation at all.
   */
  kill(): void {
    this.opts.sink.kill?.();
  }
}
