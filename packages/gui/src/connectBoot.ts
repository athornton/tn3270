/**
 * The startup Connect dialog's page: real elements in, the preload's bridge out.
 *
 * DELIBERATELY THIN, the same split as `transferBoot.ts`: there is no `document` under vitest, so
 * every decision about what the form MEANS lives in main -- `submitConnect` in `connectDialog.ts`,
 * which runs the real `parseGuiArgs`. This file only reads controls, shows the answer and moves
 * focus. It imports NOTHING, so `connect.html` needs no import map and the bundle no graph.
 */
declare global {
  interface Window {
    tn3270connect?: {
      models(): Promise<{
        models: readonly string[]; default: string; mode?: 'startup' | 'running'; tls?: boolean;
        recent?: readonly string[];
      }>;
      submit(form: { host: string; model: string; tls: boolean }):
        Promise<{ ok?: true; error?: string; modelLocked?: boolean }>;
      quit(): void;
      cancel(): void;
    };
  }
}

const bridge = window.tn3270connect;
const form = document.querySelector<HTMLFormElement>('#connect-form');
const host = document.querySelector<HTMLInputElement>('#host');
const model = document.querySelector<HTMLSelectElement>('#model');
const tls = document.querySelector<HTMLInputElement>('#tls');
const connect = document.querySelector<HTMLButtonElement>('#connect');
const quit = document.querySelector<HTMLButtonElement>('#quit');
const error = document.querySelector<HTMLDivElement>('#connect-error');
const recent = document.querySelector<HTMLDataListElement>('#recent');
if (form === null || host === null || model === null || tls === null || connect === null
  || quit === null || error === null || recent === null) {
  throw new Error('connect.html is missing one of its controls');
}
if (bridge === undefined) {
  throw new Error('connect window: the tn3270connect bridge is absent (preload failed to load?)');
}

/**
 * DISABLED UNTIL THE MODELS ARRIVE, and while a submit is in flight. An empty dropdown would submit
 * `model: ''`, and two submits in flight would race main's one-time session start and its one
 * connect attempt at a time.
 */
let busy = true;
const setBusy = (b: boolean): void => {
  busy = b;
  connect.disabled = b;
};
setBusy(true);

/**
 * 'running' (File -> Connect..., 15b C): the left button is Cancel, and it and Escape cancel an
 * attempt in flight and close the dialog. 'startup' (the default, so an older main still works):
 * Quit. Set from main's answer below; until it arrives, Escape and the button quit as before --
 * main ignores a quit from a running dialog anyway (`connect:quit`).
 */
let leave = (): void => { bridge.quit(); };

void bridge.models().then(({ models, default: chosen, mode, tls: tlsOn, recent: hosts }) => {
  if (mode === 'running') {
    quit.textContent = 'Cancel';
    leave = () => { bridge.cancel(); };
  }
  if (tlsOn !== undefined) tls.checked = tlsOn;
  for (const h of hosts ?? []) {
    const o = document.createElement('option');
    o.value = h;
    recent.append(o);
  }
  for (const m of models) {
    const o = document.createElement('option');
    o.value = m;
    o.textContent = m;
    if (m === chosen) o.selected = true;
    model.append(o);
  }
  setBusy(false);
}, (err: unknown) => {
  error.textContent = `could not list the models: ${String(err)}`;
});

/**
 * ENTER IS THE FORM'S OWN SUBMIT: Connect is the form's `type="submit"` button, so Enter in the
 * Host field submits through this listener exactly as a click does -- one path, not two.
 */
form.addEventListener('submit', (e) => {
  e.preventDefault();
  // ONE SUBMIT IN FLIGHT. Main refuses a second start too; this keeps the page from asking.
  if (busy) return;
  setBusy(true);
  // The submit now resolves only once main's connect attempt has -- up to the 30-second connect
  // deadline (`CONNECT_TIMEOUT_MS`), then with TLS the 10-second handshake deadline
  // (`HANDSHAKE_TIMEOUT_MS`) -- so say what is happening rather than sit silent (spec 2026-11-08-connect-dialog-retry-design, "The behaviour" 1). Not for an
  // empty host, which main refuses at once with the usage: there is nothing to connect to.
  const target = host.value.trim();
  error.textContent = target === '' ? '' : `Connecting to ${target}...`;
  bridge.submit({ host: host.value, model: model.value, tls: tls.checked }).then((r) => {
    if (r.ok === true) return;          // main closes this window once the connect has succeeded
    error.textContent = r.error ?? 'refused, with no reason given';
    // `--terminal-type` on the command line fixes the model for the session's life: a retry
    // would ignore this control, so it stops offering a choice.
    if (r.modelLocked === true) {
      model.disabled = true;
      model.title = 'fixed by --terminal-type on the command line';
    }
    setBusy(false);
    host.focus();
    host.select();
  }, (err: unknown) => {
    error.textContent = String(err);
    setBusy(false);
    host.focus();
  });
});

quit.addEventListener('click', () => { leave(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    leave();
  }
});

host.focus();

export {};
