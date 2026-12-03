/**
 * The Connect dialog's page: real elements in, the preload's bridge out.
 *
 * DELIBERATELY THIN, the same split as `transferBoot.ts`: what a SUBMIT means is decided in main --
 * `submitConnect` in `connectDialog.ts`, which resolves the host against `ibm_hosts` and runs the
 * real `parseGuiArgs`. It imports NOTHING, so `connect.html` needs no import map and the bundle no
 * graph.
 *
 * WHAT THE PAGE DERIVES ITSELF, from `DialogInit` (15b host list, spec 2026-12-02-host-list-design
 * items 13-14), because it changes on every keystroke and an IPC round trip per keystroke for a few
 * lines of string matching is not worth it:
 * - the suggestions (`bootSuggestions`: primaries, then recents, case-insensitively once);
 * - whether the Host field is a `<select>` (`bootUseSelect`: noOther AND something to list);
 * - the hint line and the TLS box (`bootHostState`), which need to know whether the text names an
 *   entry. That one REPEATS frontend's `nameKey`, `isBareName` and `lookupHost` (`hostsFile.ts`) as
 *   `bootNameKey`, `bootIsBareName` and `bootMatch` (and `trimSpace` as `bootTrim`), and
 *   `test/connectBoot.test.ts` holds both
 *   copies to one table of literal answers. MAIN STILL DECIDES where a submit goes: it resolves the
 *   host again, so a drifted copy would mislabel the dialog, never connect somewhere else.
 *
 * The exports are pure and tested; the page boots only where there is a `document` (the last
 * line), so the test imports this file under vitest's node environment.
 */

/**
 * `DialogInit.hosts`' item (`DialogHost` in connectDialog.ts), restated: every entry a lookup can
 * reach (`dialogLists` leaves the rest out), primaries and aliases, in file order.
 */
export interface BootHost {
  readonly name: string;
  readonly hostSpec: string;
  readonly tls: boolean;
  readonly primary: boolean;
}
/** `DialogInit.recent`'s item: the host as typed or picked, and the TLS its connect used (item 12). */
export interface BootRecent { readonly host: string; readonly tls: boolean }
/**
 * `DialogInit`, restated; every field after `default` optional, so an older main still boots the
 * page. `noOther` is the `-noother` setting as main sends it; `bootUseSelect` applies item 14's
 * "and at least one primary or recent" itself, so the answer is the same whether main sends the
 * raw flag or the already-qualified condition.
 */
export interface BootInit {
  readonly models: readonly string[];
  readonly default: string;
  readonly mode?: 'startup' | 'running';
  readonly tls?: boolean;
  readonly recent?: readonly BootRecent[];
  readonly hosts?: readonly BootHost[];
  readonly noOther?: boolean;
  readonly notice?: string;
}

declare global {
  interface Window {
    tn3270connect?: {
      models(): Promise<BootInit>;
      submit(form: { host: string; model: string; tls: boolean }):
        Promise<{ ok?: true; error?: string; modelLocked?: boolean }>;
      quit(): void;
      cancel(): void;
    };
  }
}

/**
 * frontend's `nameKey`, repeated: ASCII `A-Z` folded, nothing else, as `strcasecmp` on UTF-8 bytes
 * (x3270 `hostfile_lookup`). NOT `toLowerCase()`, which also folds `É`, the Kelvin sign and more.
 */
export function bootNameKey(name: string): string {
  return name.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/**
 * frontend's `trimSpace`, repeated: C `isspace` (blank, TAB, LF, VT, FF, CR) off both ends, NOT
 * `String.trim()` -- which also strips U+00A0, U+FEFF and more that a name can hold.
 */
function bootTrim(typed: string): string {
  return typed.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, '');
}

/** frontend's `isBareName`, repeated (item 6): `bootTrim`med, non-empty, no `:` `@` `=` `[` `\`. */
export function bootIsBareName(typed: string): boolean {
  const t = bootTrim(typed);
  return t !== '' && !/[:@=[\\]/.test(t);
}

/** frontend's `lookupHost`, repeated: a bare name, `bootTrim`med, first `bootNameKey` match in file order. */
export function bootMatch(hosts: readonly BootHost[], typed: string): BootHost | undefined {
  if (!bootIsBareName(typed)) return undefined;
  const t = bootNameKey(bootTrim(typed));
  return hosts.find((h) => bootNameKey(h.name) === t);
}

/** Item 13: the primaries' names in file order, then the recents, dropping `bootNameKey` repeats. */
export function bootSuggestions(hosts: readonly BootHost[], recent: readonly BootRecent[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...hosts.filter((h) => h.primary).map((h) => h.name), ...recent.map((r) => r.host)]) {
    const key = bootNameKey(s);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** The hint under the Host field (item 13): `tso → L:tso.example.com:992 (TLS, from ibm_hosts)`. */
export function bootHint(h: BootHost): string {
  return `${h.name} → ${h.hostSpec} (${h.tls ? 'TLS' : 'no TLS'}, from ibm_hosts)`;
}

/** Item 14: the Host field is a `<select>` under noOther, when there is anything to list. */
export function bootUseSelect(init: BootInit): boolean {
  return init.noOther === true
    && ((init.hosts ?? []).some((h) => h.primary) || (init.recent ?? []).length > 0);
}

export interface HostState { readonly hint: string; readonly tls: boolean; readonly tlsDisabled: boolean }

/**
 * What the hint line and the TLS box show for the Host control's `value` (items 13, 14).
 * - An entry: the hint, and the entry's TLS, disabled -- the entry decides (decision 2).
 * - In the select, a recent that matches no entry: its stored TLS, disabled.
 * - Anything else: no hint, and the user's own last choice, enabled. That includes a recent in the
 *   text field, which "fills the host only and leaves the box alone, as today".
 */
export function bootHostState(init: BootInit, value: string, userTls: boolean, select: boolean): HostState {
  const entry = bootMatch(init.hosts ?? [], value);
  if (entry !== undefined) return { hint: bootHint(entry), tls: entry.tls, tlsDisabled: true };
  if (select) {
    const r = (init.recent ?? []).find((x) => x.host === value);
    if (r !== undefined) return { hint: '', tls: r.tls, tlsDisabled: true };
  }
  return { hint: '', tls: userTls, tlsDisabled: false };
}

function bootConnectPage(): void {
  const bridge = window.tn3270connect;
  const form = document.querySelector<HTMLFormElement>('#connect-form');
  const hostInput = document.querySelector<HTMLInputElement>('#host');
  const hint = document.querySelector<HTMLDivElement>('#host-hint');
  const model = document.querySelector<HTMLSelectElement>('#model');
  const tls = document.querySelector<HTMLInputElement>('#tls');
  const connect = document.querySelector<HTMLButtonElement>('#connect');
  const quit = document.querySelector<HTMLButtonElement>('#quit');
  const error = document.querySelector<HTMLDivElement>('#connect-error');
  const recent = document.querySelector<HTMLDataListElement>('#recent');
  if (form === null || hostInput === null || hint === null || model === null || tls === null
    || connect === null || quit === null || error === null || recent === null) {
    throw new Error('connect.html is missing one of its controls');
  }
  if (bridge === undefined) {
    throw new Error('connect window: the tn3270connect bridge is absent (preload failed to load?)');
  }

  /**
   * THE HOST CONTROL: the text field, or under item 14 the `<select>` that replaces it. Both have
   * id `host`, so the label, the harness driver and the submit's `host.value` see one control.
   */
  let host: HTMLInputElement | HTMLSelectElement = hostInput;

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

  /**
   * THE USER'S OWN TLS CHOICE, the value the box shows whenever the host names no entry (item 13).
   * Only a `change` on an ENABLED box writes it -- a click, or the harness driver's dispatched
   * event -- and `refresh` never does. So when a match disables the box to show the entry's TLS,
   * the user's value is still here when the text stops matching.
   */
  let userTls = tls.checked;
  /** Main's answer; until it arrives there is nothing to match against. */
  let init: BootInit | undefined;
  let select = false;
  const refresh = (): void => {
    if (init === undefined) return;
    const s = bootHostState(init, host.value, userTls, select);
    hint.textContent = s.hint;
    hint.hidden = s.hint === '';
    tls.checked = s.tls;
    tls.disabled = s.tlsDisabled;
  };
  tls.addEventListener('change', () => { if (!tls.disabled) userTls = tls.checked; });
  // `input` fires on every keystroke and on a datalist pick, so the hint never lags the text.
  hostInput.addEventListener('input', refresh);

  void bridge.models().then((answer) => {
    const { models, default: chosen, mode } = answer;
    if (mode === 'running') {
      quit.textContent = 'Cancel';
      leave = () => { bridge.cancel(); };
    }
    if (answer.tls !== undefined) {
      tls.checked = answer.tls;
      userTls = answer.tls;
    }
    const items = bootSuggestions(answer.hosts ?? [], answer.recent ?? []);
    select = bootUseSelect(answer);
    if (select) {
      // Item 14: nothing but the list can be connected to, so the field becomes the list.
      const sel = document.createElement('select');
      sel.id = 'host';
      for (const s of items) {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = s;
        sel.append(o);
      }
      sel.addEventListener('input', refresh);
      // A <select> does not submit its form on Enter in every Chromium (macOS opens the popup), so
      // Enter is made the form's own submit here -- the same listener a click reaches.
      sel.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          form.requestSubmit();
        }
      });
      hostInput.replaceWith(sel);
      host = sel;
    } else {
      for (const s of items) {
        const o = document.createElement('option');
        o.value = s;
        recent.append(o);
      }
    }
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m;
      o.textContent = m;
      if (m === chosen) o.selected = true;
      model.append(o);
    }
    // Item 16: the hosts file's message at a launch with no host. The first submit's
    // "Connecting to ..." replaces it.
    if (answer.notice !== undefined && answer.notice !== '') error.textContent = answer.notice;
    init = answer;
    refresh();
    setBusy(false);
    host.focus();
  }, (err: unknown) => {
    error.textContent = `could not list the models: ${String(err)}`;
  });

  /**
   * ENTER IS THE FORM'S OWN SUBMIT: Connect is the form's `type="submit"` button, so Enter in the
   * Host field submits through this listener exactly as a click does -- one path, not two. (The
   * `<select>` gets the same by `requestSubmit`, above.)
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
    // bootTrim, not .trim(): the host shown is the host dialogToArgv dials (ONE WHITESPACE RULE).
    const target = bootTrim(host.value);
    error.textContent = target === '' ? '' : `Connecting to ${target}...`;
    // `tls.checked` even when the box is disabled: it then shows the entry's or the recent's TLS.
    // Main resolves an entry again regardless (item 8).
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
      if (host instanceof HTMLInputElement) host.select();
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
}

if (typeof document !== 'undefined') bootConnectPage();
