# 15b C: connecting from a running window — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **The source beats this text.** Every code block below is a draft written against the tree at
> `1005202`; re-read the lines you change and follow the repo where they disagree.

**Goal:** File → Connect…, File → Recent and File → Disconnect in a running GUI window, with
Disconnect able to cancel a connect in flight. Spec:
`docs/superpowers/specs/2026-11-30-connect-from-running-window-design.md`.

**Architecture:** Core's `Session` gains an abort per connect attempt, passed to the socket factory
as an optional `AbortSignal`; frontend's `tcpConnect` honours it. The GUI keeps one session; a
reusable Connect dialog (one set of IPC handlers, a startup owner and a running owner) drives the
existing `makeConnector`. Recent hosts are a pure module plus a JSON file in userData.

**Tech Stack:** TypeScript, Node `net`/`tls`, Electron 44, vitest, the Xvfb harness
(`packages/gui/scripts/xvfb.mjs`, keys seam `menu:ID`).

**Gate commands** (from the repo root): `npm run build`, `npm run typecheck`, `npx vitest run`
(memory: vitest does not typecheck — run the build too).

---

### Task 1: core — cancel an attempt in flight

**Files:** Modify `packages/core/src/session.ts` (SessionOptions.connect ~:48, `connectNow` ~:891,
`disconnect` ~:991), `packages/core/src/index.ts` (export). Test: `packages/core/test/session.test.ts`.

- [ ] **Step 1: failing tests** — add a `describe('cancelling a connect in flight')` near the
  reconnect tests, using the file's `FakeConnection`:

```ts
describe('cancelling a connect in flight (15b C)', () => {
  /** A factory that hangs until released, recording the signal it was given. */
  const hanging = () => {
    const seen: { signal: AbortSignal | undefined; conn: FakeConnection | undefined } = { signal: undefined, conn: undefined };
    let release: (() => void) | undefined;
    const session = new Session({
      connect: async (_h, _p, signal) => {
        seen.signal = signal;
        const conn = new FakeConnection();
        seen.conn = conn;
        await new Promise<void>((r) => { release = r; });
        return conn;
      },
    });
    return { session, seen, release: () => release!() };
  };

  it('disconnect() aborts the signal, and the attempt rejects as cancelled', async () => {
    const { session, seen, release } = hanging();
    const settled = vi.fn();
    session.on('connectSettled', settled);
    const attempt = session.connect('vm.example', 3270);
    expect(session.isConnecting()).toBe(true);
    session.disconnect();
    expect(seen.signal?.aborted).toBe(true);
    release();   // a factory that ignored the signal still resolves
    await expect(attempt).rejects.toBeInstanceOf(ConnectCancelledError);
    expect(seen.conn!.closed, 'the late connection was not closed').toBe(true);
    expect(session.isConnected()).toBe(false);
    expect(session.isConnecting()).toBe(false);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('keeps the target, so reconnect() dials it again', async () => {
    const dialled: string[] = [];
    let hang = true;
    const session = new Session({
      connect: async (h, p, signal) => {
        dialled.push(`${h}:${p}`);
        if (hang) {
          await new Promise<void>((_r, reject) => {
            signal?.addEventListener('abort', () => { reject(new ConnectCancelledError()); });
          });
        }
        return new FakeConnection();
      },
    });
    const attempt = session.connect('vm.example', 3270);
    session.disconnect();
    await expect(attempt).rejects.toBeInstanceOf(ConnectCancelledError);
    hang = false;
    await session.reconnect();
    expect(dialled).toEqual(['vm.example:3270', 'vm.example:3270']);
    expect(session.isConnected()).toBe(true);
  });

  it('a reconnect() in flight is cancelled the same way', async () => {
    let calls = 0;
    const session = new Session({
      connect: async (_h, _p, signal) => {
        calls += 1;
        if (calls === 2) {
          await new Promise<void>((_r, reject) => {
            signal?.addEventListener('abort', () => { reject(new ConnectCancelledError()); });
          });
        }
        return new FakeConnection();
      },
    });
    await session.connect('vm.example', 3270);
    session.disconnect();
    const again = session.reconnect();
    session.disconnect();
    await expect(again).rejects.toBeInstanceOf(ConnectCancelledError);
    expect(session.isConnecting()).toBe(false);
  });

  it('a disconnect() with no attempt aborts nothing later', async () => {
    const { session, seen, release } = hanging();
    session.disconnect();   // nothing in flight
    const attempt = session.connect('vm.example', 3270);
    expect(seen.signal?.aborted).toBe(false);
    release();
    await attempt;
    expect(session.isConnected()).toBe(true);
  });
});
```

  Import `ConnectCancelledError` from `../src/session.js`.

- [ ] **Step 2:** `npx vitest run packages/core/test/session.test.ts` — FAIL (no export).
- [ ] **Step 3: implement.**

```ts
// near the other exported types in session.ts
/** A connect attempt ended by `disconnect()` before its socket was up (15b C). */
export class ConnectCancelledError extends Error {
  readonly code = 'CONNECT_CANCELLED';
  constructor() { super('connection attempt cancelled'); this.name = 'ConnectCancelledError'; }
}
```

  `SessionOptions.connect: (host: string, port: number, signal?: AbortSignal) => Connection | Promise<Connection>;`
  with a doc line: the signal fires when `disconnect()` cancels the attempt; a factory may ignore it.

  Field: `private attemptAbort: AbortController | undefined;`

  In `connectNow`, replace `const conn = await this.opts.connect(host, port);` with:

```ts
    const abort = new AbortController();
    this.attemptAbort = abort;
    let conn: Connection;
    try {
      conn = await this.opts.connect(host, port, abort.signal);
    } catch (err) {
      if (abort.signal.aborted) throw new ConnectCancelledError();
      throw err;
    } finally {
      if (this.attemptAbort === abort) this.attemptAbort = undefined;
    }
    // A factory that ignored the signal: the connection it made is not wanted.
    if (abort.signal.aborted) { conn.close(); throw new ConnectCancelledError(); }
```

  Check that `conn.close()` on the late connection cannot reach `handleClose` for a live one: its
  `onClose` is not wired yet (wired below this point), so it cannot. `disconnect()`:

```ts
  disconnect(): void {
    this.attemptAbort?.abort();
    this.conn?.close();
    this.handleClose();
  }
```

  Export `ConnectCancelledError` from `packages/core/src/index.ts` beside `Session`.
- [ ] **Step 4:** the test file passes; then all of core.
- [ ] **Step 5:** commit `core: disconnect() cancels a connect attempt in flight`.

### Task 2: frontend — the socket factory honours the signal

**Files:** Modify `packages/frontend/src/tls.ts` (`tcpConnect` ~:285),
`packages/frontend/src/session.ts:85`. Test: the existing tls test file
(`packages/frontend/test/tls*.test.ts` — find the one exercising `tcpConnect` with a local server).

- [ ] **Step 1: failing tests** (use a `net.createServer` that accepts nothing useful; for the
  TCP-stage abort use a server with `pauseOnConnect` is NOT enough — the TCP connect completes. Use
  the TLS path against a plaintext server that never answers the ClientHello for the handshake
  stage, and `AbortSignal.abort()` for already-aborted):

```ts
it('an already-aborted signal rejects without dialling', async () => {
  const server = net.createServer(); let connections = 0;
  server.on('connection', (s) => { connections += 1; s.destroy(); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as net.AddressInfo).port;
  await expect(tcpConnect('127.0.0.1', port, { kind: 'plaintext' }, undefined, undefined, AbortSignal.abort()))
    .rejects.toBeInstanceOf(ConnectCancelledError);
  await new Promise((r) => setTimeout(r, 50));
  expect(connections).toBe(0);
  server.close();
});

it('an abort during the TLS handshake destroys the socket and rejects at once', async () => {
  const server = net.createServer((s) => { s.on('close', () => { closed = true; }); });  // never speaks TLS
  let closed = false;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as net.AddressInfo).port;
  const ac = new AbortController();
  const started = Date.now();
  const p = tcpConnect('127.0.0.1', port, { kind: 'tls', verify: false }, 5_000, 5_000, ac.signal);
  setTimeout(() => { ac.abort(); }, 100);
  await expect(p).rejects.toBeInstanceOf(ConnectCancelledError);
  expect(Date.now() - started).toBeLessThan(1_000);
  await vi.waitFor(() => { expect(closed).toBe(true); });
  server.close();
});

it('an abort after a plaintext connect has resolved does nothing', async () => {
  // the session owns the socket by then; aborting must not destroy it
  ...server that keeps the socket...; const ac = new AbortController();
  const conn = await tcpConnect('127.0.0.1', port, { kind: 'plaintext' }, undefined, undefined, ac.signal);
  ac.abort();
  // write succeeds and the server receives it
});
```

  (For the plaintext *connect-stage* abort, add a test only if the file already has an
  unroutable-address pattern; otherwise the TLS-handshake test covers the listener code shared by
  both paths. Write the third test out fully following the file's existing server helpers.)

- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3: implement.** Add `signal?: AbortSignal` as the sixth parameter. At the top:
  `if (signal?.aborted === true) return Promise.reject(new ConnectCancelledError());`. In each
  Promise: an `onAbort` that (if not yet settled) clears the deadline(s), sets settled, destroys the
  socket and rejects with `new ConnectCancelledError()`; `signal?.addEventListener('abort', onAbort,
  { once: true })`; remove the listener when the promise settles any other way (connect/secureConnect,
  error, deadline). The plaintext path needs its own `settled` flag for this. Do NOT call
  `conn.onError` for a cancel: the session asked for it.
  `frontend/src/session.ts:85`: `connect: (h, p, signal) => tcpConnect(h, p, typeof tls === 'function' ? tls() : tls, undefined, undefined, signal),`
  — check `undefined` reaches the defaults (default parameters apply to `undefined`).
- [ ] **Step 4:** frontend tests, then `npm run build && npm run typecheck`.
- [ ] **Step 5:** commit `frontend: tcpConnect gives up on an aborted signal`.

### Task 3: gui — `recentHosts.ts`

**Files:** Create `packages/gui/src/recentHosts.ts`, `packages/gui/test/recentHosts.test.ts`.

- [ ] **Step 1: tests** for:
  - `parseRecent('')`, `parseRecent('{')`, `parseRecent('{"version":2,"recent":[]}')`, and a list
    with one malformed entry → malformed file → `[]`; a bad entry inside a good file is dropped.
  - `mergeRecent(existing, entry)`: new entry first; the same host string replaced (newest `time`
    wins, even if the existing one is newer — take max); sorted newest first; trimmed to `max` (5).
    Hosts compared exactly (`VM:3270` ≠ `vm:3270`, as x3270's `strcmp`).
  - `recordRecent(path, entry, fs)`: reads the file fresh, merges, writes `path + '.tmp'` then
    renames; returns the merged list; a throwing fs → returns the merge of what it could read and
    reports via the returned `error` string (never throws).
  - `recentLabel({host:'vm:3270', tls:false})` → `vm:3270 (no TLS)`; tls true → `vm:3270`.

- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3: implement.**

```ts
import type { PrefsFs } from '@tn3270/frontend';

/** One recently used host (spec 15b C, "The behaviour" 6). */
export interface RecentHost { readonly host: string; readonly tls: boolean; readonly time: number }

export const MAX_RECENT = 5;   // x3270's maxRecent default (Common/glue.c:461)
export const RECENT_FILE = 'recent-hosts.json';

function isEntry(e: unknown): e is RecentHost {
  if (typeof e !== 'object' || e === null) return false;
  const r = e as Record<string, unknown>;
  return typeof r['host'] === 'string' && r['host'] !== '' && typeof r['tls'] === 'boolean'
    && typeof r['time'] === 'number' && Number.isFinite(r['time']);
}

export function parseRecent(text: string | undefined): RecentHost[] {
  if (text === undefined) return [];
  let v: unknown;
  try { v = JSON.parse(text); } catch { return []; }
  if (typeof v !== 'object' || v === null) return [];
  const o = v as Record<string, unknown>;
  if (o['version'] !== 1 || !Array.isArray(o['recent'])) return [];
  return o['recent'].filter(isEntry).map((e) => ({ host: e.host, tls: e.tls, time: e.time }));
}

export function mergeRecent(existing: readonly RecentHost[], entry: RecentHost, max = MAX_RECENT): RecentHost[] {
  const byHost = new Map<string, RecentHost>();
  for (const e of [entry, ...existing]) {
    const had = byHost.get(e.host);
    if (had === undefined || e.time > had.time) byHost.set(e.host, e);
  }
  return [...byHost.values()].sort((a, b) => b.time - a.time).slice(0, max);
}

export function readRecent(path: string, fs: PrefsFs): RecentHost[] {
  try { return parseRecent(fs.readFile(path)); } catch { return []; }
}

export function recordRecent(path: string, entry: RecentHost, fs: PrefsFs):
  { readonly recent: RecentHost[]; readonly error?: string } {
  const recent = mergeRecent(readRecent(path, fs), entry);
  try {
    fs.mkdir(dirname(path));
    const tmp = `${path}.tmp`;
    fs.writeFile(tmp, `${JSON.stringify({ version: 1, recent }, null, 2)}\n`);
    fs.rename(tmp, path);
    return { recent };
  } catch (err) {
    return { recent, error: err instanceof Error ? err.message : String(err) };
  }
}

export function recentLabel(e: Pick<RecentHost, 'host' | 'tls'>): string {
  return e.tls ? e.host : `${e.host} (no TLS)`;
}
```

  Check `PrefsFs` is exported from `@tn3270/frontend`'s index and what `savePrefs` uses for the
  temp name and mkdir (follow it). Note on the tie: a merge with an *equal* time keeps the new
  entry because it is first and `>` is strict.
- [ ] **Step 4:** pass. **Step 5:** commit `gui: recentHosts -- the recent-host list and its file`.

### Task 4: gui — the host as typed, and a command line without it

**Files:** Modify `packages/gui/src/args.ts` (~:266-270), `packages/gui/src/connectDialog.ts`.
Tests: `packages/gui/test/args.test.ts`, `packages/gui/test/connectDialog.test.ts`.

- [ ] **Step 1: tests:** `parseGuiArgs(['-model','3279-2-E','L:vm:3270']).hostSpec` is `'L:vm:3270'`;
  `withoutHost(['-model','3279-2-E','vm:3270','-mono'], 'vm:3270')` → `['-model','3279-2-E','-mono']`;
  `withoutHost(argv, undefined)` → `argv`; only the LAST matching token is removed. And
  `submitConnect(form, withoutHost(argv, spec))` parses (no "more than one host given") for a
  command line that had a host.
- [ ] **Step 2:** FAIL. **Step 3:** add `hostSpec?: string` to `GuiArgs` (doc: the positional
  argument as typed, for the recent list) set from `raw`; add to connectDialog.ts:

```ts
/** The command line minus its positional host, so a mid-run Connect does not give two hosts. */
export function withoutHost(argv: readonly string[], hostSpec: string | undefined): string[] {
  const out = [...argv];
  if (hostSpec === undefined) return out;
  const i = out.lastIndexOf(hostSpec);
  if (i >= 0) out.splice(i, 1);
  return out;
}
```

  Also extend `connectModels`' reply in a new function, leaving `connectModels` as it is:

```ts
export interface DialogInit {
  readonly models: readonly string[]; readonly default: string;
  readonly mode: 'startup' | 'running'; readonly tls: boolean; readonly recent: readonly string[];
}
```

- [ ] **Step 4:** pass. **Step 5:** commit `gui: the host spec as typed, and withoutHost`.

### Task 5: gui — the File menu

**Files:** Modify `packages/gui/src/menu.ts`. Test: `packages/gui/test/menu.test.ts`.

- [ ] **Step 1: tests:**
  - `fileMenuStates({connected:false, connecting:false})` → connect enabled, recent enabled,
    disconnect disabled; connecting → connect/recent disabled, disconnect enabled; connected →
    connect/recent disabled, disconnect enabled. Ids `file-connect`, `file-recent`, `file-disconnect`.
  - With `handlers.onConnect` given, every platform's template has a File menu whose first three
    entries are Connect… (`file-connect`), Recent (`file-recent`, submenu), Disconnect
    (`file-disconnect`), then a separator; Linux/Windows keep Save Changed Options and Quit after
    it; macOS gets a File menu after the app menu (Quit stays in the app menu).
  - Recent with `[{host:'vm:3270',tls:false,time:1}]` has one item labelled `vm:3270 (no TLS)`,
    id `file-recent:0`, whose click calls `onRecent(entry)`; an empty list has one disabled
    `(none)` item.
  - The Model menu no longer contains `model-disconnect` or a leading separator (update the
    existing Model-menu tests that expected it; they are expected changes, not regressions —
    list them in the commit message).
  - A `--terminal-type` session (no geometry) still has File → Disconnect.
- [ ] **Step 2:** FAIL. **Step 3: implement.**
  - `MenuHandlers`: replace `onDisconnect`'s doc (now File → Disconnect, every mode); add
    `onConnect?: () => void` and `onRecent?: (e: RecentHost) => void`.
  - `export interface FileMenu { readonly connected: boolean; readonly connecting: boolean; readonly recent: readonly RecentHost[] }`
  - `export function fileMenuStates(f: Pick<FileMenu,'connected'|'connecting'>): ChoiceState[]`:
    `const busy = f.connected || f.connecting;` → `[{id:'file-connect',enabled:!busy},{id:'file-recent',enabled:!busy},{id:'file-disconnect',enabled:busy}]`.
    `file-recent` disables the submenu's parent item; also give each `file-recent:N` the same
    state so `applyChoiceStates` covers macOS, where a disabled parent can still open.
  - `buildMenuTemplate(platform, handlers?, geometry?, options?, viewMenu?, fileMenu?: FileMenu)`.
    The connection items exist only with `fileMenu` (old callers unchanged).
  - Delete `DISCONNECT_ID` from `modelMenuStates` and `modelMenu` (and its export, after grepping
    for users: main.ts and tests), and the `connecting` field's Disconnect-only doc in
    `GeometryMenu` (remove the field if nothing else reads it).
- [ ] **Step 4:** pass; `npm run build -w @tn3270/gui` compiles main.ts (fix its
  `modelMenu`/`DISCONNECT_ID` users minimally — Task 7 wires the new items).
- [ ] **Step 5:** commit `gui: File menu -- Connect..., Recent, Disconnect; Model menu loses Disconnect`.

### Task 6: gui — the dialog page in two modes

**Files:** Modify `packages/gui/connect.html`, `packages/gui/src/connectBoot.ts`,
`packages/gui/src/connectPreload.cts`. Test: the existing connectBoot/preload tests if any
(`packages/gui/test/connect*.test.ts`) — grep for `connect.html` and `tn3270connect` in tests.

- [ ] **Step 1:** in connect.html add `list="recent"` to `#host` and `<datalist id="recent"></datalist>`
  after it; keep `#quit` (its label is set by the boot file). Update the comment.
- [ ] **Step 2:** preload: `models()` returns `DialogInit` (Task 4's shape, restated as a local
  type); add `cancel(): void` → `ipcRenderer.send('connect:cancel')`; keep `quit`.
- [ ] **Step 3:** boot: from the init reply, fill models and the default as now; `tls.checked =
  init.tls`; one `<option value=…>` per recent host in `#recent`; if `init.mode === 'running'`,
  `quit.textContent = 'Cancel'` and both the button and Escape call `bridge.cancel()` instead of
  `bridge.quit()`.
- [ ] **Step 4:** build; any existing page-contract test passes (update its expected bridge shape).
- [ ] **Step 5:** commit `gui: the Connect page -- Cancel when running, recent hosts as suggestions`.

### Task 7: gui — main.ts wiring

**Files:** Modify `packages/gui/src/main.ts`. Read `openConnectDialog` (~:577-728),
`driveConnectDialog` (~:731-812), the menu build (~:1655-1845) and the end of `startSession`
(~:2225-2260) first.

- [ ] **Step 1: one set of dialog handlers.** Register `connect:models`, `connect:submit`,
  `connect:cancel`, `connect:quit` ONCE (at app ready, before either dialog can open), dispatching
  to `let dialogOwner: DialogOwner | undefined`:

```ts
interface DialogOwner {
  readonly mode: 'startup' | 'running';
  init(): DialogInit;
  submit(form: unknown): Promise<{ ok?: true; error?: string; modelLocked?: boolean }>;
  /** Cancel or Escape in running mode: cancel an attempt in flight, then close. */
  cancel(): void;
}
```

  `connect:submit` with no owner answers `{ error: 'no Connect dialog is open' }`;
  `connect:quit` quits only when `dialogOwner?.mode === 'startup'`; `connect:cancel` calls
  `dialogOwner?.cancel()`.
- [ ] **Step 2: `connectWindow(win, owner, onClosed)`** — today's BrowserWindow construction,
  console/fail-load logging, `setMenu(null)`, `loadFile('connect.html')`; sets `dialogOwner =
  owner` and clears it on `closed`, then calls `onClosed`. Returns the window. The startup path
  (`openConnectDialog`) keeps its logic but uses this and supplies a startup owner whose `closed`
  quits unless handed over (unchanged behaviour).
- [ ] **Step 3: `startSession` always returns the connector.** Build `connector` before the
  mode branch; return `{ connector, afterConnect, connectFromMenu }` in both modes (the
  command-line path awaits its connect and `afterConnect()` first, as now, then returns the hooks
  instead of `undefined`; update the return type and the startup caller, which only needs
  `connector`/`afterConnect`). The running dialog's owner:
  - `init()`: models from `connectModels(currentModelName)` where the current model is the
    session's `geometrySetting?.model` resolved the way `startupModel` does; `tls:
    tlsChoice.current.kind !== 'plaintext'`; `recent: recentList.map((e) => e.host)`.
  - `submit(form)`: `submitConnect(form, withoutHost(startupArgv, args.hostSpec))`, then
    `connector.attempt(r.args)`; on success remember `pendingHost = { host: form.host.trim(), tls:
    form.tls }` BEFORE the attempt (Step 5 records it on 'connect'), close the dialog with
    `setImmediate` after replying, as the startup owner does.
  - `cancel()`: `if (session.isConnecting()) session.disconnect();` then close the dialog.
  - Opened by `onConnect`: `ifLive(() => { if (connectWin && !connectWin.isDestroyed()) { connectWin.focus(); return; } connectWin = connectWindow(win, runningOwner, …) })`.
  - `onRecent(entry)`: the same `submitConnect` + `connector.attempt` with form `{ host:
    entry.host, tls: entry.tls, model: <current model> }`; a failure goes to `fail(result.error)`;
    a cancelled attempt (`ConnectCancelledError` message) is reported as `connection attempt
    cancelled` like any failure — no special case.
  - `onDisconnect: ifLive(() => { session.disconnect(); })` — unchanged, now on File.
- [ ] **Step 4: the menu rebuilt on a recent change.** Turn the handlers object into `const
  menuHandlers: MenuHandlers = {...}` and `const buildAppMenu = () =>
  Menu.buildFromTemplate([...buildMenuTemplate(process.platform, menuHandlers, geometryMenu(),
  optionsMenu(), viewMenu(), fileMenu())])`; `let appMenu = buildAppMenu();`. A `refreshFileMenu`
  like `refreshOptionsMenu` (`fileMenuStates`) on the same four events. `const installMenu = ()
  => { appMenu = buildAppMenu(); Menu.setApplicationMenu(appMenu); refreshModelMenu();
  refreshOptionsMenu(); refreshViewMenu(); refreshFileMenu(); }` — used by `goLive` and after
  each recent write when `live`.
- [ ] **Step 5: recording.** `let recentList = readRecent(recentPath(), nodePrefsFs)` at session
  start (`recentPath = () => join(app.getPath('userData'), RECENT_FILE)`). `let lastHost:
  {host,tls} | undefined` — initially `args.hostSpec` with `tlsChoice`'s kind for a command-line
  launch; each dialog/Recent attempt sets `pendingHost` just before `connector.attempt`.
  `session.on('connect', () => { const h = pendingHost ?? lastHost; pendingHost = undefined; if (h
  === undefined) return; lastHost = h; const r = recordRecent(recentPath(), { ...h, time:
  Date.now() }, nodePrefsFs); recentList = r.recent; if (r.error) process.stderr.write(`recent
  hosts: could not save ${recentPath()}: ${r.error}\n`); if (SEAM_ACTIVE)
  process.stdout.write(`recent: ${h.host}\n`); if (live) installMenu(); })`. Clear `pendingHost`
  on a failed attempt too. The startup dialog's attempts set `pendingHost` the same way.
  **Ordering check:** 'connect' is emitted inside `connectNow` before `attempt` resolves, and in
  'dialog' mode before `goLive` — `installMenu` must not install the menu while `!live` (it
  doesn't: guarded).
- [ ] **Step 6: the connect seam drives a running dialog too.** `driveConnectDialog(cw, forms)` is
  reused: a new seam variable is NOT needed if the keys seam's `menu:file-connect` step opens the
  dialog and `TN3270_GUI_CONNECT` forms not consumed at startup are typed into the next dialog.
  Simplest correct rule: in a command-line launch (no startup dialog), the running dialog's first
  open drives `SEAM.connect`'s forms; add one form field `"cancel": true` meaning "press Cancel
  this long after submitting" only if Task 8's witness needs it (it does, for the Cancel-during-
  attempt witness: `{"host":"10.255.255.1:3270","model":"3279-2-E","tls":false,"cancelAfterMs":500}`
  — extend `isConnectForm`/`parseConnectSeam` to accept and keep the optional number).
- [ ] **Step 7:** `npm run build && npm run typecheck && npx vitest run`; commit
  `gui: File -> Connect..., Recent and Disconnect in a running window`.

### Task 8: Xvfb witness

Use `packages/gui/scripts/xvfb.mjs` and the recipe in `docs/live-testing.md` (the toolchain: LSST
stack + `~/micromamba/envs/gui`, `LD_LIBRARY_PATH=$G/lib:$CONDA_PREFIX/lib`; memory: rsp
environment resets). A local stand-in host: a tiny Node server that answers telnet negotiation is
NOT needed — a plain TCP listener is enough for "connected" (`connect()` resolves on the TCP
connect), and `--user-data-dir` a temp dir so the real recent list is untouched.

- [ ] Launch with a host (`-insecure 127.0.0.1:<port>`), keys seam
  `menu:file-disconnect, menu:file-connect` + connect seam form for a second listener → stdout shows
  `recent: 127.0.0.1:<port1>` then `recent: 127.0.0.1:<port2>`; `recent-hosts.json` holds both,
  newest first.
- [ ] Cancel during an attempt: form to `10.255.255.1:3270` (unroutable) with `cancelAfterMs` →
  the dialog closes within ~1 s, stdout has no 30 s timeout, `session` not connecting
  (the keys seam can then `menu:file-connect` again — enabled).
- [ ] File → Disconnect during the command-line launch's own attempt to the unroutable address
  cancels it (keys seam `menu:file-disconnect` immediately) → window shows `connection attempt
  cancelled`.
- [ ] Relaunch with the same `--user-data-dir`: `menu:file-recent:0` connects to the newest host.
- [ ] `--terminal-type IBM-3278-2` launch: `menu:file-disconnect` works.
- [ ] Record each in `docs/live-testing.md` (dated section), and the host gate as OWED
  (VM/370 and TK5 when Hercules is up).

### Task 9: mutation, docs, parity

- [ ] Mutations (each must fail a test; revert after): no `abort()` in `disconnect`; no
  `conn.close()` on the late connection; `>` → `>=` in `mergeRecent`; `slice(0, max)` removed;
  `fileMenuStates` `busy` → `connected` only; `withoutHost` removes the first match; `tcpConnect`
  abort listener not added on the TLS path; `recordRecent` skips the re-read (merge with `[]`).
  Memory: concurrent agents corrupt mutation evidence — run them serially, alone in the checkout.
- [ ] `docs/parity/checklist.yaml`: `connect-host` → ours (evidence: code, tests, the Xvfb
  witness; live pending), `disconnect` → ours, `recent-hosts` → partial (gap: no
  `maxRecent`/`connectFileName`; recorded on success, not at start); then
  `node scripts/parity.mjs render` (memory: parity.md is rendered — never hand-edit) and `gate`
  (expect 97).
- [ ] README: *Using the GUI* (File menu), *What is not implemented* (remove the connect gap),
  *Staging* 15b C done; changelog fragment in `changelog.d/` (scriv); `docs/HANDOFF.md` START HERE
  entry; memory state file.
- [ ] Final gate: `npm run build && npm run typecheck && npx vitest run`, test count recorded.
