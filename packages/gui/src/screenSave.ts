/**
 * File -> Print Screen and Save Screen Contents (15e piece A), everything but Electron: main.ts
 * supplies the dialogs, the file system and the print window. The format comes from the chosen
 * file's name, x3270's own suffix rule (Common/print_screen.c:414-419). Text otherwise.
 *
 * A continuous save is x3270's screen trace (`ScreenTraceWriter`): each screen just before the
 * host replaces it, and the screen showing at stop. The OS dialog has already confirmed a replace,
 * so the file is opened in `'truncate'` mode, where the CLI's ScreenTrace appends as s3270's does.
 */
import {
  screenToHtml, screenToText, ScreenTraceWriter,
  type PrintIo, type PrintOptions, type ScreenLostSource,
} from '@tn3270/frontend';

export type SaveFormat = 'text' | 'html';
export const formatOfPath = (path: string): SaveFormat => (/\.html?$/i.test(path) ? 'html' : 'text');
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ScreenSaveDeps {
  readonly source: ScreenLostSource;
  readonly io: Pick<PrintIo, 'openFile'>;
  /** The OS save dialog. Undefined when canceled. */
  readonly chooseFile: (title: string, defaultName: string) => Promise<string | undefined>;
  /** The window's scheme and highlightBold, read when used. */
  readonly printOptions: () => PrintOptions;
  /** A status-line notice (main's `notify`). */
  readonly notify: (message: string) => void;
  /** The continuous state changed, or a click must be undone: rebuild the menu. */
  readonly changed: () => void;
}

export class ScreenSaver {
  private trace: { writer: ScreenTraceWriter; path: string } | undefined;
  private choosing = false;

  constructor(private readonly deps: ScreenSaveDeps) {}

  /** The continuous save's file, while one runs. */
  get tracing(): string | undefined { return this.trace?.path; }

  /**
   * One shot. Silently declines a second call while a dialog (this one's or
   * `toggleContinuous`'s) is already open -- `Save Screen Contents` is not a checkbox, so
   * Electron never toggled anything that needs undoing, and nothing has failed: `changed()` and
   * `notify` would both be noise.
   */
  async saveOnce(): Promise<void> {
    if (this.choosing) return;
    // Taken NOW, before the dialog: the file holds the screen the user saw when they chose this
    // menu item, not whatever the host has put up by the time they finish picking a name.
    const snap = this.deps.source.screen.snapshot();
    this.choosing = true;
    let path: string | undefined;
    try {
      path = await this.deps.chooseFile('Save Screen Contents', 'screen.txt');
    } finally {
      this.choosing = false;
    }
    if (path === undefined) return;
    const o = this.deps.printOptions();
    const body = formatOfPath(path) === 'html' ? screenToHtml(snap, o) : screenToText(snap, o);
    try {
      const sink = this.deps.io.openFile(path, 'truncate');
      // A write failure is the one to report: the file is corrupt or truncated either way, and
      // the write's reason is the more useful one. `close()` is still awaited even after a write
      // failure -- the sink may hold a file descriptor that must be released -- but a SECOND
      // failure there is only reported when the write itself succeeded; letting a `close()`
      // rejection win unconditionally (the previous `try { write } finally { await close }` did
      // exactly that, since a throw from a `finally` block replaces one already in flight from its
      // `try`) would silently swap the real reason for an unrelated one.
      let err: unknown;
      try {
        sink.write(body);
      } catch (e) {
        err = e;
      }
      try {
        await sink.close();
      } catch (e) {
        if (err === undefined) err = e;
      }
      if (err !== undefined) throw err;
    } catch (e) {
      this.deps.notify(`screen save failed: ${reasonOf(e)}`);
    }
  }

  /**
   * The checkbox. Running, it stops. Otherwise it asks for a file and starts one -- unless a
   * dialog (this one's own previous click, or `saveOnce`'s) is already open, in which case it
   * only calls `changed()`: Electron already flipped the checkbox for this click, and nothing
   * will start to match that, so the menu must be rebuilt back to unchecked.
   */
  async toggleContinuous(): Promise<void> {
    if (this.trace !== undefined) { await this.stop(); return; }
    if (this.choosing) { this.deps.changed(); return; }
    this.choosing = true;
    let path: string | undefined;
    try {
      path = await this.deps.chooseFile('Save Screen Contents Continuously', 'screens.txt');
    } finally {
      this.choosing = false;
    }
    if (path === undefined) { this.deps.changed(); return; }
    let sink;
    try {
      sink = this.deps.io.openFile(path, 'truncate');
    } catch (e) {
      this.deps.notify(`screen save failed: ${reasonOf(e)}`);
      this.deps.changed();
      return;
    }
    let entry: { writer: ScreenTraceWriter; path: string } | undefined;
    const writer: ScreenTraceWriter = new ScreenTraceWriter(this.deps.source, {
      format: formatOfPath(path), sink, separator: 'rule', print: this.deps.printOptions(),
      onError: (reason) => {
        // Only for a failure mid-trace. A failure during THIS writer's own `stop()` (including
        // its final write) finds `this.trace` already cleared -- `stop()` clears it before
        // awaiting `writer.stop()` -- so it returns here and leaves `stop()`'s own notify and
        // `changed()` as the one notice and one rebuild.
        if (entry === undefined || this.trace !== entry) return;
        this.trace = undefined;
        // Never rejects: `ScreenTraceWriter.stop()` catches everything `sink.close()` can throw.
        void writer.stop();
        this.deps.notify(`screen save stopped: ${reason}`);
        this.deps.changed();
      },
    });
    if (writer.error !== undefined) {
      await writer.stop();
      this.deps.notify(`screen save failed: ${writer.error}`);
      this.deps.changed();
      return;
    }
    entry = { writer, path };
    this.trace = entry;
    this.deps.changed();
  }

  /** Stop a continuous save: the last screen, the HTML footer, close. Flushes synchronously. */
  async stop(): Promise<void> {
    const t = this.trace;
    if (t === undefined) return;
    this.trace = undefined;
    await t.writer.stop();
    if (t.writer.error !== undefined) this.deps.notify(`screen save stopped: ${t.writer.error}`);
    this.deps.changed();
  }
}

export interface PrintDeps {
  readonly source: ScreenLostSource;
  readonly printOptions: () => PrintOptions;
  /** Show the system print dialog for this document. Resolves on print or cancel. */
  readonly print: (html: string) => Promise<void>;
  readonly notify: (message: string) => void;
}

export async function printScreen(deps: PrintDeps): Promise<void> {
  try {
    await deps.print(screenToHtml(deps.source.screen.snapshot(), deps.printOptions()));
  } catch (e) {
    deps.notify(`print failed: ${reasonOf(e)}`);
  }
}
