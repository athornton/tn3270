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
}

/** The Node half, injected so `frontend` stays free of `node:fs` (`@tn3270/node-files` has it). */
export interface PrintIo {
  /** Create or truncate (`append` false) or append to a file. Throws if it cannot be opened. */
  openFile(path: string, append: boolean): TraceSink;
  /** `sh -c command` with the text on its stdin; `close()` rejects on a non-zero exit. */
  openCommand(command: string): TraceSink;
  exists(path: string): boolean;
  /** For x3270's default trace file name, `/tmp/x3scr.PID.txt`. */
  readonly tmpdir: string;
  readonly pid: number;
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

export class ScreenTraceWriter {
  private screens = 0;
  private failed: string | undefined;
  private stopped = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly source: ScreenLostSource, private readonly opts: ScreenTraceOptions) {
    this.unsubscribe = source.onScreenLost((snap) => { this.record(snap); });
    if (opts.format === 'html') this.write(htmlHead('Screen trace', opts.print?.scheme));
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
    this.opts.onError?.(reason);
  }

  private record(snap: ScreenSnapshot): void {
    if (this.stopped || this.failed !== undefined) return;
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
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    if (this.failed === undefined && this.source.screen.hasData()) this.record(this.source.screen.snapshot());
    this.stopped = true;
    this.unsubscribe();
    if (this.opts.format === 'html') this.write(HTML_FOOT);
    try {
      await this.opts.sink.close();
    } catch (e) {
      this.fail(reasonOf(e));
    }
  }
}
