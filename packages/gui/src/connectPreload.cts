import { contextBridge, ipcRenderer } from 'electron';

/**
 * The startup Connect dialog's bridge. A `.cts` FILE ON PURPOSE, like every preload here: an ESM
 * preload fails with "Cannot use import statement outside a module" and the bridge then silently
 * never appears -- a dialog whose Connect does nothing. See `transferPreload.cts`.
 *
 * `tn3270connect` AND NOT AN ADDITION TO `tn3270`: `exposeInMainWorld` defines a NON-WRITABLE
 * property, and two bridges sharing a name is a measured failure recorded in `main.ts`.
 *
 * FOUR FUNCTIONS, all of them main's: the page's start (so it imports nothing from core), the
 * submit (whose answer is the parser's own words, or the connect failure's), quit, and cancel.
 */
type SubmitAnswer = { ok?: true; error?: string; modelLocked?: boolean };
/** `DialogInit` in connectDialog.ts, restated: a preload imports no ESM. */
type DialogInit = {
  models: readonly string[]; default: string; mode: 'startup' | 'running'; tls: boolean;
  recent: readonly { host: string; tls: boolean }[];
  hosts: readonly { name: string; hostSpec: string; tls: boolean; primary: boolean }[];
  noOther: boolean; notice?: string;
};

contextBridge.exposeInMainWorld('tn3270connect', {
  /**
   * What the page starts from: the dropdown's models and default (`KNOWN_MODELS` in main), the
   * mode, the TLS box's start, the recent hosts with the TLS each used (15b C, host-list item 12),
   * the ibm_hosts entries and `-noother` the page builds its suggestions, hint and select from
   * (items 13-14), and at a launch with no host the hosts file's message (item 16).
   */
  models: (): Promise<DialogInit> => ipcRenderer.invoke('connect:models') as Promise<DialogInit>,
  /**
   * `invoke`, not `send`: a refusal or a failed connect is the ANSWER, shown in the dialog, which
   * stays open. It resolves only once main's connect attempt has: up to the 10-second handshake
   * deadline for TLS, the 30-second connect deadline for plaintext (both in frontend's tls.ts).
   * On `{ ok: true }` the session is connected and main closes this window.
   * `modelLocked`: `--terminal-type` on the command line fixed the model, so the page disables it.
   */
  submit: (form: { host: string; model: string; tls: boolean }): Promise<SubmitAnswer> =>
    ipcRenderer.invoke('connect:submit', form) as Promise<SubmitAnswer>,
  /** Quit the application: there is nothing to show without a host. */
  quit: (): void => { ipcRenderer.send('connect:quit'); },
  /** 'running' mode's Cancel and Escape: cancel an attempt in flight and close; never quits. */
  cancel: (): void => { ipcRenderer.send('connect:cancel'); },
});
