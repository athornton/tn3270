# 15b C: connecting from a running window — design

2026-11-30. README *Staging* 15b C. Parity rows `connect-host`, `disconnect`, `recent-hosts`
(`host-list` stays `missing`). GUI only. Decisions agreed with the user 2026-11-30: option A
(x3270's rule) and defaults 1-7 below.

## What x3270 does (4.5ga6, `~/src/suite3270-4.5`)

- The Connect menu is shown only when not PCONNECTED: hidden while connected *or* connecting
  (`x3270/menubar.c:668`). You disconnect first.
- File → Disconnect is sensitive whenever PCONNECTED, which includes resolving and pending
  (`menubar.c:650`), so it cancels an attempt.
- Recent hosts: `save_recent` (`Common/host.c:910`) is called from `host_connect` when an attempt
  *starts*, with the host string as typed. Default 5 (`maxRecent`), capped at 20. The file
  (`connectFileName`, `~/.x3270connect`) holds `<time_t> <host>` lines; it is re-read before each
  write so other instances' entries survive; entries are sorted newest first, de-duplicated by
  name, and trimmed to the maximum.

## The behaviour

1. **File → Connect…** (all platforms, every mode, `--terminal-type` included) opens the Connect
   dialog over the terminal window. **Enabled only when neither connected nor connecting**;
   disabled otherwise (x3270 hides the menu; Electron menus disable).
2. **File → Recent** is a submenu of up to 5 entries, newest first, labelled with the host as
   typed (plus ` (no TLS)` when the entry's TLS is off). Picking one connects at once, exactly as
   if the dialog had been submitted with that host and TLS and the current model. Same enabling
   rule as Connect…; an empty list shows one disabled `(none)` item.
3. **File → Disconnect** moves here from the Model menu (the Model menu loses it and its
   separator). Present in every mode. **Enabled while connected or connecting.** During an attempt
   it cancels it: the socket is destroyed at once, the attempt fails with `connection attempt
   cancelled`, and the window shows the disconnected state as after any failed connect.
4. **The dialog mid-run is the startup dialog with two differences:** its left button reads
   **Cancel** instead of Quit, and closing it (Cancel, Escape, the window's close box) just closes
   it — it never quits the app. Cancel or close **during an attempt cancels the attempt** (the
   dialog is modal, so the File menu's Disconnect is unreachable while it is up). A failure stays
   in the dialog's error line, as at startup; success closes it. The model dropdown starts on the
   session's current model, the TLS box on the current TLS choice, the host field empty.
5. **The host field suggests the recent hosts** (a `<datalist>`), in both the startup and the
   mid-run dialog. Choosing a suggestion fills the host only; TLS stays as the box shows.
6. **Recording:** a host is recorded when a connect **succeeds** (deliberately unlike x3270, so a
   typo never enters the list): the dialog's attempts, File → Recent, a command-line launch's
   host, and Enter/Clear reconnects (which re-record the same host, moving it to the top).
   An entry is `{ host, tls, time }`: `host` the spec as the user typed it (prefixes, LUs, port),
   `tls` whether TLS was on (`kind !== 'plaintext'`), `time` epoch ms.
7. **The file** is `recent-hosts.json` in userData, separate from `preferences.json` (which is
   written only by Save Changed Options). Format `{ "version": 1, "recent": [entry, ...] }`.
   Each write re-reads the file, merges the new entry with what is there (newest `time` wins per
   host string, compared exactly as x3270 does), sorts newest first, keeps 5, and writes
   atomically (temp file + rename, as `prefs.ts` does). An unreadable or malformed file reads as
   empty and is overwritten on the next success; a failed write goes to stderr and is otherwise
   ignored — a recent list is never worth failing a connect over. The menu is rebuilt from the
   merged result after each write, so another instance's hosts appear after our next connect.

Not in scope: `maxRecent` and `connectFileName` flags, the ibm_hosts host list and `-hostsfile`,
a quit confirmation while connected, the TUI, CLI and web front ends.

## Design

### Core: cancelling an attempt (`packages/core/src/session.ts`)

- `SessionOptions.connect` becomes `(host, port, signal?: AbortSignal) => Connection |
  Promise<Connection>`. Optional, so every existing factory and test fake still type-checks.
- `connectNow` makes an `AbortController` per attempt, kept in `this.attemptAbort`, passes its
  signal to `opts.connect`, and clears it in a `finally`.
- `disconnect()` aborts `this.attemptAbort` if set, then does what it does now.
- After the `await`, if the signal was aborted (a factory that ignored it), the new connection is
  closed and the attempt throws. Either way the attempt rejects with a `ConnectCancelledError`
  (exported, message `connection attempt cancelled`), so callers can tell it from a failure.
- `reconnect()` goes through `connectNow`, so a reconnect in flight is cancellable the same way.
- The remembered target stays, so Enter/Clear can retry after a cancel.

### Frontend: the socket factories (`packages/frontend/src/tls.ts`)

`tcpConnect` and the TLS connect take the optional signal: an already-aborted signal rejects at
once; abort during the TCP connect or the TLS handshake destroys the socket, clears both
deadlines, and rejects with `ConnectCancelledError`. The GUI's factory passes the signal through;
the TUI, CLI and web callers pass none and are unchanged.

### GUI

- **`recentHosts.ts`** (new, no electron import, so vitest loads it): `parseRecent(text)`,
  `mergeRecent(existing, entry, max = 5)`, `recentLabel(entry)`, and
  `recordRecent(path, entry, fs)` / `readRecent(path, fs)` with an injected fs.
- **`menu.ts`:** the File menu gains Connect… (`file-connect`), Recent (`file-recent`, a submenu
  rebuilt with the menu) and Disconnect (`file-disconnect`, replacing `DISCONNECT_ID`), then a
  separator, then the existing Save Changed Options and Quit. A pure `fileMenuStates({ connected,
  connecting })` gives the enabled states, refreshed on the same four session events as the other
  menus (`geometry`, `connect`, `connectSettled`, `disconnect`). On macOS the items go in the File
  menu too (not the app menu).
- **The dialog becomes reusable.** Today `openConnectDialog` owns the window, both `ipcMain`
  handlers and the startup bootstrap together, and its handlers can be registered only once. It is
  split into:
  - `connectWindow(win, owner)` — builds and loads the dialog window; `owner` supplies
    `mode: 'startup' | 'running'`, `models()`, `submit(form)`, `cancel()` and `closed()`.
  - The two `connect:` handlers (plus a new `connect:cancel` and `connect:recent`), registered
    **once** at app start, dispatching to the dialog currently open (at most one: Connect… while one
    is open focuses it).
  - The startup owner (today's logic: first submit starts the session, close quits until handed
    over) and the running owner (submit = `connector.attempt`, cancel = `session.disconnect()`,
    close never quits).
- **`startSession`** always builds the connector (today only in dialog mode) and returns it with
  a `connectFromMenu` hook used by Connect… and Recent. Recent entries go through the same
  `submitConnect` + `connector.attempt` path as the dialog (`dialogToArgv` with the startup
  command line), so the model, TLS-trap ordering and error wording are shared. A Recent pick
  that fails shows its error on the window's status line through `fail()`, as a command-line
  connect failure does.
- **Recording** hooks the session's `'connect'` event, with the host string known for that
  attempt (dialog/Recent: the form's host; command line: the positional host as typed; reconnect:
  the last recorded string).
- **`connect.html`/`connectBoot.ts`:** the left button's label and action come from the mode;
  a `<datalist id="recent">` is filled from `connect:recent`.

## Testing

- Core: an abort during a pending factory rejects with `ConnectCancelledError`, emits
  `connectSettled`, leaves `isConnecting()` false and the target remembered; a factory that
  ignores the signal has its connection closed; `reconnect()` cancels the same way; no abort, no
  change (the existing suite).
- Frontend: `tcpConnect` against a listening socket that never accepts (or a blackholed address
  stand-in) aborts promptly; already-aborted rejects without dialling; TLS handshake abort.
- GUI pure: `mergeRecent` (de-dup, ordering, trim to 5, merge with another instance's entries),
  `parseRecent` (malformed → empty, wrong version → empty), `recentLabel`, `fileMenuStates`,
  the template's File menu in every mode, the Model menu without Disconnect.
- Xvfb witness (the keys seam's `menu:ID` step): mid-run Connect… to a replay-free local stand-in,
  Disconnect, Recent, the dialog's Cancel during an attempt to an address that never answers, a
  relaunch showing the recorded host. Against VM/370 and TK5 when the user starts Hercules.
- Mutation pass over the cancel path, the merge, and the enabling rule.

## Parity

`connect-host` → `ours` (live witness pending); `disconnect` → `ours`; `recent-hosts` →
`partial` (no `maxRecent`/`connectFileName`; recorded on success, not at start). Gate 99 → 97.
