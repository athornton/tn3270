import { contextBridge, ipcRenderer } from 'electron';

/**
 * A `.cts` FILE ON PURPOSE. Electron preload scripts are CommonJS -- an ESM preload fails
 * with "Cannot use import statement outside a module" and the bridge silently never
 * appears, leaving a blank window and no error in the renderer. TypeScript compiles `.cts`
 * to `.cjs` with CommonJS semantics, so this stays typechecked instead of becoming a
 * hand-written JavaScript file.
 */

/**
 * The ONLY bridge between the protocol and the canvas: frames down, actions up.
 *
 * `contextIsolation` is on and `nodeIntegration` off, so the renderer cannot reach a socket
 * even if it tried. That is not ceremony -- the renderer parses nothing and owns no protocol
 * state, so a compromise there costs a repaint. Widening this surface is what would change
 * that, which is why it is two functions and not an object graph.
 */
contextBridge.exposeInMainWorld('tn3270', {
  /**
   * Receive a glyph atlas: geometry, coverage bytes and the blank-column set.
   *
   * NOT ONCE, since B3 (2026-12-01; the sender is B3 Task 9): main sends a new atlas on every
   * font switch (View -> Font, or Bigger/Smaller crossing into another font), followed by a fresh
   * frame. The listener is persistent for that reason, and the renderer's `onAtlas` drops its tint
   * cache each time.
   */
  onAtlas: (fn: (atlas: unknown) => void) => {
    ipcRenderer.on('atlas', (_e, atlas) => { fn(atlas); });
  },
  /**
   * Receive a finished draw list.
   *
   * The LIST, not the snapshot: `drawList` needs core's palette and code page, and a
   * browser cannot resolve a bare specifier like `@tn3270/core` without a bundler. Doing
   * the work in main means the renderer imports nothing but its own relative modules --
   * which is also less for it to know, and it already owns no protocol state.
   */
  onFrame: (fn: (frame: unknown) => void) => {
    ipcRenderer.on('frame', (_e, frame) => { fn(frame); });
  },
  /** Receive a message to show instead of a screen (connect and TLS failures). */
  onError: (fn: (message: string) => void) => {
    ipcRenderer.on('error-message', (_e, message: string) => { fn(message); });
  },
  /**
   * Receive a WARNING for the status line (a paste that stopped or came up short, a Cut that
   * copied and did not blank, a URL that would not open), on its own channel because it is not an
   * error: the renderer draws it over the OIA, keeps the screen and the selection, and keeps it
   * across frames until the operator's next key or press. `error-message` blacked the screen out
   * and the frame after it wiped the warning at once. See `notice` in `renderer.ts`.
   */
  onNotice: (fn: (message: string) => void) => {
    ipcRenderer.on('status-notice', (_e, message: string) => { fn(message); });
  },
  /**
   * The platform MAIN states for this window, for `claimsPasteChord` (`canvas/src/keys.ts`): Ctrl-
   * Shift-V is Edit -> Paste in the macOS GUI only. From main's `additionalArguments`
   * (`--tn3270-chord-platform=`), not this process's own `process.platform`, so one value gates
   * both ends and `paste.mjs` can state `darwin` on Linux (`TN3270_GUI_CHORD_PLATFORM`).
   */
  platform: process.argv.find((a) => a.startsWith('--tn3270-chord-platform='))?.slice('--tn3270-chord-platform='.length),
  /**
   * Ctrl-Shift-V, claimed by the renderer: main runs Edit -> Paste's `onPaste`, the menu's own
   * handler (`menu.ts` `pasteChordRoute`). A message, not an action: no `Action` kind exists for it,
   * so nothing reaches `applyAction` or the web gateway's decode.
   */
  pasteChord: () => { ipcRenderer.send('paste-chord'); },
  /** Send one named 3270 action up to the session. */
  sendAction: (action: unknown) => { ipcRenderer.send('action', action); },
  /** The host's alarm with `-visualbell`: flash the canvas instead of `shell.beep()`. See main.ts. */
  onFlash: (fn: () => void) => {
    ipcRenderer.on('flash', () => { fn(); });
  },
  /**
   * A double- or triple-click's word or line (15d piece A), main's answer to a `click` whose
   * `resolveClick` outcome was `selected`: main sends the frame first and this second, because the
   * renderer's `onFrame` clears the selection. `gen` is the click's own, and the renderer drops an
   * answer for any press but its latest. A message, never an `invoke` reply, for main.ts's reason.
   */
  onSelect: (fn: (rect: { top: number; left: number; bottom: number; right: number }, gen: number) => void) => {
    ipcRenderer.on('select', (_e, rect: { top: number; left: number; bottom: number; right: number }, gen: number) => {
      fn(rect, gen);
    });
  },
});
