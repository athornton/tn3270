# 15b: the host list (`ibm_hosts`) — design

2026-12-02. README *Staging* 15b, the last missing piece of "the rest of the GUI". Parity row
`host-list` (covers `option:-hostsfile`, `resource:noOther`, `resource:confDir`); it touches
`connect-host` and `recent-hosts` without changing their status. Decisions agreed with the user
2026-12-02, each as the recommended option:

1. **Front ends:** the GUI (menu, name resolution, `-hostsfile`, `-noother`) and the TUI (name
   resolution and `-hostsfile`, as c3270). Not the CLI (s3270 never reads the file) and not the
   web gateway (no x3270 counterpart).
2. **TLS is the entry's:** an `L:` prefix means TLS, none means plaintext, as in x3270. The
   dialog's TLS box and a recent's stored TLS do not override an entry.
3. **Menu:** the primaries go straight into File, above Connect…, `>` making submenus.
4. **Login actions are parsed and kept, not run;** a one-time notice says so.
5. **Location:** the app's own data directory plays x3270's `confDir`; `-hostsfile PATH`
   overrides it and is saved as a preference.
6. **`noOther`:** a GUI flag `-noother on|off`, saved; it hides Connect… and turns the launch
   dialog's host field into a drop-down.
7. **The dialog suggests the primaries' names** as well as the recents.

The spec was reviewed adversarially against both source trees on 2026-12-02 (30 findings
confirmed, all folded in below). **Amended 2026-12-03**, after the build, where the build departs from the text: items 1 (1.2 and 1.5), 6, 11 and 19, and *Design* (`hostsFile.ts` and *Resolution*).

## What x3270 does (4.5ga6, `~/src/suite3270-4.5`, read as text)

- **Format** (`Common/ibm_hosts.man.m4:38-80`; parser `read_hosts_file`, `Common/host.c:128-214`):
  `name type [prefix:]...[lu@]host[:port] [actions]`. Items are separated by blanks or TABs
  (`stoken`, `host.c:101-122`). Leading white space is skipped and a line that is then empty or
  starts with `#` is skipped (`:156-159`); a `#` later is data. Fewer than three items:
  "Bad hostsFile syntax, entry skipped", once per line (`:165-167`). The name may be
  hierarchical, `a>b>c` (`split_hier`, `Common/util.c:863-893`); an empty component drops the entry
  silently (`host.c:170-173`). The first `/` in the host field becomes `:` (`:180-182`). Type
  `primary` (exact, case-sensitive) is a menu entry; anything else is an alias (`:184-188`). The
  rest of the line after the host field's trailing blanks is the login string (`:189-193`). Lines
  are read with `fgets(buf, 1024)`, so a longer line is split (`:131`, `:148`). Only `\n` is
  stripped (`:153`), so a CRLF file leaves `\r` on the last item: harmless on a host field, which
  the connect path re-splits and `new_split_host` trims (`Common/split_host.c:119-121`), but kept
  at the end of a login string on Unix (Windows' text-mode `fopen` drops it).
- **Location:** `-hostsfile` / resource `hostsFile`, with `~` and `$VAR` expanded (`do_subst`,
  `host.c:144`); otherwise `confDir/ibm_hosts` (`:140-142`). `confDir` is a resource only (no
  option), default `LIBX3270DIR` (`/usr/local/etc/x3270` on Unix, `.` on Windows). **Any** failure
  to open the default is silent; only an explicit `-hostsfile` gets `Cannot open hostsFile '%s'`
  (`:204-207`: the test is `appres.hostsfile != NULL`, not the errno).
- **Read once** per process (`hostfile_init`, `host.c:397-411`). Only display products read it:
  x3270 and c3270 define `product_has_display`; s3270 and b3270 get the false stub
  (`Common/product_stubs1.c:39-44`), so they never read it and `-hostsfile` is ignored.
- **Lookup** (`hostfile_lookup`, `host.c:417-438`): case-insensitive (`strcasecmp`), first match in
  file order, primary or alias, never a recent. `host_connect` trims blanks (`host.c:548-565`) and
  looks a name up **only when it is bare**: `new_split_host` returned it unchanged (`needed`,
  `host.c:508`, `:589-601`) — no prefix, LU, port, `=accept` (`split_host.c:284-294`), bracket
  (`:184-198`) or backslash quote (`:158-160`) was split off. It then re-splits the entry's host
  field **once**; the result is never looked up again. That one path serves the menu (whose items
  carry the base name, `x3270/menubar.c:1413-1416`, so duplicate base names all reach the first
  match), Other…, the command line and `Connect()` in x3270 and c3270. `save_recent` records the
  typed string, not the target (`host.c:572`), so a recent re-resolves on every connect.
- **Login string** (`Common/login_macro.c:132-164`): actions if it looks like `Name(`, otherwise
  `String(...)`; prefixed by `Wait(InputField)` unless `C:`. An entry's string replaces
  `-loginmacro`.
- **Menu** (`connect_menu_init`, `x3270/menubar.c:1338-1474`): primaries in file order, `>` as
  submenus merged by exact (case-sensitive) name with an existing sibling (`add_menu_hier`,
  `:302-333`), labelled with the base name; recents in a Recent pull-right after a separator when
  there are primaries, flat otherwise; then a separator and Other…. Other… is shown
  `if (!any_hosts || !no_other)` (`:1432-1442`), where `any_hosts` counts recents too, and the menu
  is rebuilt on every connection-state change (`:682-693`). `noOther` (Boolean, default False,
  x3270 only, `x3270/resources.c:268-269`) also hides "Other font" (`:2110`) and the keymap item
  (`:2543`). The Connect menu is hidden while connected.
- **c3270** has no host menu; it resolves names on its command line and in `Open`/`Connect`,
  and completes host names at its prompt (`Common/c3270/c3270.c:749`, `:790-796`, `:1528-1623`).

## The behaviour

### The file (both front ends)

1. **Rules as x3270's above**, with these declared differences:
   1. a trailing `\r` is stripped from every line, so a CRLF file's login strings carry no `\r`;
   2. bad lines — fewer than three items, or an empty `>` component — are reported, as one
      summary per launch: `ibm_hosts: N lines skipped (line L: <reason>)`, naming the first,
      then item 11's repeated names and item 1.6's names that cannot be looked up, which are
      kept and not skipped, in a clause of their own,
      `; N lines unreachable (line L: duplicate name tso, line K wins)`, also naming the first. A
      count of 1 is singular (`1 line skipped`), and a clause with nothing to count is left out;
   3. no line-length limit;
   4. a default file that exists but cannot be read (anything but "does not exist") is reported as
      item 5's error, where x3270 is silent;
   5. one U+FEFF (a UTF-8 byte-order mark) at the very start of the text is dropped, so the first
      entry's name can be typed as written. x3270 keeps it in that name, because `isspace` does not
      skip it;
   6. an entry whose name a lookup cannot reach by that name — one that is not bare (item 6:
      `lu@mvs`, `L:tso`, `a\b`), or one that item 6's trim would change (a trailing VT, FF or CR,
      which `stoken` keeps in an item) — is kept in the entries but reported, as
      `name NAME is not a bare name, so it cannot be looked up` in the `unreachable` clause, and
      left out of the File menu (item 10) and the dialog's suggestions and select (items 13, 14),
      where it does not count toward item 14's "at least one primary". x3270 lists it and, since a
      pick connects by the name, dials the name itself as a host spec; here that would dial it with
      the running TLS default rather than the entry's (findings tls-2, resolution-trim-mismatch).
2. **An entry is** `{ name, parents, type, hostSpec, login, line }`: `name` the last `>`
   component, `parents` the earlier ones, `type` `primary` or `alias`, `hostSpec` the host field
   with the `/` rewritten, `login` the rest of the line or absent, `line` its 1-based line number.
   The host field is **not** validated when the file is read (as x3270): an entry with a prefix
   we refuse (`A:`, `C:`, `P:`, `S:`, `T:`, `Y:`) or with `=accept` is listed, and fails when
   used with today's connect error, prefixed by the entry's name (`tso: ...`).
3. **Location.** The GUI's default is `ibm_hosts` in userData, beside `preferences.json` (README
   *Preferences* gives the per-OS paths). The TUI's is `ibm_hosts` beside `tui.json`
   (`$XDG_CONFIG_HOME/tn3270/` or `~/.config/tn3270/`; `%APPDATA%\tn3270\` on Windows).
   `-hostsfile PATH` overrides it in both. A leading `~` or `~/`, and `$NAME` / `${NAME}`, are
   expanded (an unset variable expands to nothing); a relative path is taken from the working
   directory. `~user`, `\$` escapes and x3270's `$TIMESTAMP`/`$UNIQUE` are not supported.
   `confDir` itself is not settable (x3270 has no option for it either).
4. **Read once, at launch,** after the preferences merge. Editing the file takes effect at the
   next launch, as in x3270.
5. **Errors:** a default file that does not exist (`ENOENT`/`ENOTDIR`) is silent. Any other failure
   to read the default, and any failure to read a `-hostsfile` file, gives
   `cannot read hosts file PATH: <reason>` — with ` (outside the app's sandbox)` appended when the
   error is `EPERM`/`EACCES` in a Mac App Store build (`process.mas`) — and the session goes on
   with no list.

### Resolving a typed name (both front ends)

6. **A bare name** — after leading and trailing white space is trimmed (C `isspace`: blank, TAB, LF, VT, FF and CR, the parser's own white space, where x3270's `host_connect` trims blanks only; NOT JS `.trim()`, which also strips U+00A0, U+FEFF, U+2028, U+3000 and others a name can hold, so a name ending in one could never be reached), it contains no `:` (so no
   prefix and no port), `@`, `=`, `[` or `\` — is looked up case-insensitively (ASCII letters only, as `strcasecmp` on UTF-8 bytes: `nameKey`) among primaries and
   aliases, first match in file order. On a match the entry's `hostSpec` replaces it and TLS is the
   entry's (`L:` or not). The entry's `hostSpec` is **not** looked up again, even when it is itself
   a bare name (`tso primary mvs` reaches the host `mvs`, never an entry `mvs`). Anything else, and
   a bare name with no match, goes through unchanged, exactly as today.
7. **Where:** in the GUI, the positional command-line host, the Connect dialog's typed or chosen
   host, a File-menu entry (by its base name, item 11), and File → Recent. In the TUI, the
   positional host and the `Host:` prompt.
8. **TLS on a match is the entry's, on every path** (decision 2):
   - a plaintext entry needs no `-insecure`: the file is the user's explicit configuration.
     `-cafile`, `-verifycert` and `-noverifycert`, from the command line or the preferences file,
     are dropped for that connect — they only configure TLS, and the entry chose none;
   - an `L:` entry keeps them, so a saved `cafile` still verifies it;
   - the command line's `-insecure` reaches only the positional host, as today: a positional name
     resolving to an `L:` entry under `-insecure` is refused exactly as a typed `L:` host is
     (`args.ts`'s existing check). The dialog, menu, Recent and the TUI prompt never see the
     command line's `-insecure` (`dialogToArgv` drops it, `connectForm.ts:29`), so there the entry
     alone decides; a host matching no entry gets its TLS from the box, the stored recent or the
     prompt answer, as today.
9. **TLS failure remedies name the file.** When the target came from an entry, the plaintext-host
   TLS failures (`HANDSHAKE_TIMEOUT`, `WRONG_VERSION_NUMBER`/`PACKET_LENGTH_TOO_LONG`) lead with
   `Remove L: from NAME in ibm_hosts:` instead of "Untick TLS", "Answer n" or "use -insecure",
   none of which an entry obeys. Certificate failures are unchanged.

### The GUI

10. **File menu** (Linux and Windows; macOS's separate File menu holds the same connection items,
    while Save Changed Options and Quit stay where they are today): the primaries in file order;
    a `>` component that exactly (case-sensitively) matches an existing sibling submenu reuses it,
    otherwise a new submenu is appended (so `vm>a`, `tk5`, `vm>b` gives one `vm` submenu holding
    `a` and `b`, before `tk5`); items labelled with the base name; a separator (only when there
    are primaries); Connect… (hidden under item 14); Recent ▸; Disconnect. With no file or no
    primaries the menu is exactly today's. A primary item 1.6 reports is not listed.
11. **Picking an entry** is enabled exactly when Recent is (neither connected nor connecting) and
    connects at once, as Recent does, with the current model — **by its base name, as if typed**
    (x3270's rule, `menubar.c:1413-1416`). So repeated base names (`vm>tso` and `mvs>tso`, or an
    alias `tso` above a primary `tso`) all reach the first match, and the recent it records means
    the same host. The bad-lines summary reports each repeated name as a problem
    (`line L: duplicate name tso, line K wins`), without skipping the line (item 1.2's `unreachable` clause counts it, never as skipped). Recent stays a submenu
    when there are no primaries (x3270 lists recents flat then: declared difference). An entry and
    a recent with the same name both appear, as in x3270.
12. **Recents** record what was typed or picked — the entry's name (`tso`), not its target — on
    success only, as now, with **the TLS the attempt used** (for a match, the entry's; never the
    disabled box's). A recent re-resolves on every use (its stored TLS applies only when its host
    no longer matches an entry), and its File → Recent label (` (no TLS)` or not) comes from the
    same resolution, so the label always says what a pick will do.
13. **The dialog.** Suggestions are the primaries' names in file order, then the recents, without
    case-insensitive duplicates. As the host field changes, a typed or chosen host that resolves
    shows a hint line under the field — `tso → L:tso.example.com:992 (TLS, from ibm_hosts)` — and
    the TLS box shows the entry's TLS, disabled; when the text stops matching, the box returns to
    the user's last value and is enabled. A recent suggestion that matches no entry fills the host
    only and leaves the box alone, as today.
14. **`-noother on|off`** (default off; a stored preference). With it on **and** at least one
    primary or recent, File → Connect… is hidden and the dialog's host field (at launch and mid-run)
    is a `<select>` of item 13's items: an entry connects with its own TLS (box disabled, showing
    it), a recent matching no entry with its stored TLS (box disabled, showing it). With no
    primaries and no recents it does nothing, as in x3270. The condition is evaluated each time the
    menu is built and each time the dialog opens, as x3270 rebuilds its menu: a run that starts
    with nothing to list shows Connect… until its first successful connect adds a recent. A host on
    the command line still connects. x3270's other two `noOther` effects (Other font, the keymap
    item) have nothing to hide here.
15. **Login actions** are not run. The first connect in a launch to an entry with a login string
    reports `ibm_hosts: login actions for NAME not run (not supported yet)`, once per entry per
    launch; the connect itself proceeds. The string stays on the entry for the future
    `login-macro` work.
16. **Messages.** The window's only message channel is `fail()`: stderr (the copy that lasts) plus
    a notice drawn over the canvas that the next host frame erases (as the model notice is today).
    - At a launch with no host, the file's message (bad-lines summary and/or the read error) goes
      on the Connect dialog's error line through `DialogInit.notice`, and lasts until the first
      submit's "Connecting to …" replaces it.
    - At a launch with a host, it goes through `fail()` before the connect starts; a connect
      failure later replaces it, so a remedy is never hidden; the login notice goes through `fail()`
      once the connect succeeds.
    - Mid-run (a menu entry, Recent, the running dialog), the login notice goes through `fail()`.
17. **The seam line.** When `SEAM_ACTIVE || SEAM.connect !== '' || TN3270_GUI_PROBE === '1'`, main
    prints exactly one line to stdout per launch, right after loading the file and before the
    replay, session and dialog paths split: `hosts: N entries from PATH (M problems)` when the file
    was read (N = primaries plus aliases, M always printed, e.g. `hosts: 0 entries from PATH (3
    problems)`), `hosts: none (PATH)` for a default that does not exist, `hosts: error (PATH)` when
    item 5's error applies.
18. **Preferences:** `hostsfile` (string) and `noother` (on/off) are stored keys; Save Changed
    Options writes them when set; a flag beats the file, as for every key. A relative `hostsfile`
    is made absolute against the saving launch's working directory before it is written (a value
    is kept as typed when it is empty or item 3's expansion of it is absolute, so `~/x` and
    `$HOME/x` stay; `~bob/x` and `$1x`, which item 3 reads as relative, are resolved; a variable
    in a resolved value keeps its segments, so `$R/../x` is saved `CWD/$R/../x`, not normalised to
    `CWD/x` before `R` is expanded), so a later launch from Finder or the Start menu finds the same
    file.

### The TUI

19. `-hostsfile PATH` (stored by `-save`, made absolute as item 18) and items 6-9 (the TUI keeps no
    recents). When the prompt's typed host resolves, it skips its `TLS [Y/n]:` question and uses
    the entry's TLS. File problems, a read error and the login notice go to stderr before the
    screen starts (the file's problems and a read error in `run()`, right after the file is read, so a launch with no host shows them above its `Host:` prompt; the login notice in `connectFirst`, where the geometry notice goes, once the connect succeeds); every later connect is a
    reconnect to the same host, so the notice never repeats. No menu and no `-noother` (c3270 has
    neither).

Not in scope: running login strings (`login-macro`); `=accept` and the refused prefixes;
`-loginmacro`; host-name completion at the TUI prompt; re-reading the file while running; a
lasting in-window notice channel; a file picker or security-scoped bookmark for MAS; reading the
system x3270 path; the CLI and the web gateway.

## Design

### `packages/frontend/src/hostsFile.ts` (new, pure)

- `parseHostsFile(text) → { entries: HostEntry[]; problems: HostsProblem[] }` — items 1-2 and
  item 11's duplicate-name problems. `HostsProblem { line, reason, skipped }`.
- `trimSpace(typed)` — item 6's trim, C `isspace` off both ends; also the TUI's answer trim,
  the Connect dialog's recent, and `dialogToArgv`'s host trim, so the token looked up is the token
  dialled (a `tso` plus U+00A0 that misses the entry `tso` dials itself, never `tso`). Defined in
  `connectForm.ts` (which `hostsFile.ts` imports) and re-exported here.
- `isBareName(typed)` — item 6's test on the `trimSpace`d text: `!/[:@=[\\]/.test(t) && t !== ''`.
- `isReachableName(name)` — item 1.6: `isBareName(name) && trimSpace(name) === name`.
- `lookupHost(entries, typed) → HostEntry | undefined` — bare test, then first case-insensitive
  match.
- `entryTls(entry) → boolean` — whether `hostSpec`'s prefixes include `L:` (via `parseHostSpec`'s
  prefix split; a hostSpec that does not parse counts as no `L:`, and fails later at connect).
- `summarizeProblems(problems) → string | undefined` — item 1.2's line.
- `nameKey(name) → string` — the ASCII-only case fold that the duplicate check, `lookupHost` and
  `connectBoot.ts`'s copy of the match all use, so they cannot disagree (`É` does not match `é`).
- No Node imports, so the browser import map is unaffected.

### `packages/frontend/src/hostsFileIo.ts` (new)

- `hostsFilePath({ explicit, defaultDir, env, home, cwd }) → { path, explicit: boolean }` —
  item 3's expansion.
- `loadHostsFile(fs, { path, explicit }) → { entries, problems, error?, state: 'read' | 'none' |
  'error' }` — item 5: `ENOENT`/`ENOTDIR` on the default is `none`; every other failure is
  `error` with the message. Injected `fs`, as `nodePrefsFs` (`prefs.ts`).
- `absoluteForSave(value, { cwd, env, home })` — item 18.

### Resolution: one site per connect, in the caller

The parsers (`parseGuiArgs`, the TUI's `parseArgs`) gain **no** lookup. Each caller resolves once,
before building the argv it parses:

- `entryArgv(argv, entry, hostIndex?) → string[]` (in `hostsFile.ts`): `argv` with the host
  replaced by `entry.hostSpec`, and, for a plaintext entry, `-cafile` and its value, `-verifycert`
  and `-noverifycert` removed and `-insecure` present exactly once (item 8; `dialogToArgv` may
  already have added it from the entry's TLS). An `L:` entry's argv is otherwise
  untouched.
- **Positional host (GUI `main.ts`, TUI `main.ts`):** parse the effective argv as today; that
  yields `hostsfile` and the raw `hostSpec` without touching the network. Load the file. If the
  positional host matches, re-parse `entryArgv(argv, entry, args.hostIndex)` — the refusal of `L:`
  under `-insecure` then comes from the existing check. A usage error in the first parse is
  reported before any hosts-file read. The GUI resolves after `planStartup` instead
  (`resolveStartup`, `packages/gui/src/startupHosts.ts`): a session plan whose host matches is
  re-parsed from `entryArgv(argv, entry, hostIndex)`, but keeps the typed `hostSpec` (what Recent
  records, item 12) and the original `hostIndex` (what a mid-run Connect removes from the
  startup argv). The re-parse's own index would be wrong: `entryArgv` drops `-cafile VALUE`, and
  a saved `cafile` comes before the typed host.
- **Dialog, Recent, menu (GUI):** `submitConnect(form, commandLine, entries)` resolves the form's
  host through `resolveFormArgv` (`hostsFile.ts`): on a match it parses
  `entryArgv(dialogToArgv({...form, tls: entryTls(entry)}, commandLine), entry)`, otherwise
  `dialogToArgv(form, commandLine)` as today, and its result carries the `recent` to record and
  the matched `entry`. File → Recent and a menu pick share main's `connectHost(host, tls)`:
  Recent passes the recent's host and stored TLS, a menu pick the entry's base name and the
  current TLS choice, which the entry's own TLS then overrides.
- **The TUI prompt:** `promptConnect` gains `entries`; on a match it skips the TLS question and
  parses `entryArgv(dialogToArgv(...), entry)`.
- **Remedy:** `TlsRemedy` gains `'hostsfile'` with the entry's name; every path above passes it on a
  match (item 9). In the GUI the name travels with each attempt: `DialogConnector.attempt(args,
  entryName?)` puts it on `AttemptTarget.entryName` (the startup connect on
  `ConnectTarget.entryName`), and the connector words a failure as `'hostsfile'` whenever
  `entryName` is set, and with its own remedy otherwise. The startup dialog hands its login
  notice to `startSession`'s own `fail`, returned as `SessionHooks.fail`, so the notice sets
  `messageUp` as every notice in the window does (item 15).

### GUI (`packages/gui`)

- `args.ts`: `-hostsfile PATH`, `-noother on|off` in `GuiArgs`, the switch and `USAGE` (the test
  that every `case '-…'` is in USAGE covers both).
- `packages/frontend/src/prefs.ts`: `{ key: 'hostsfile', flag: '-hostsfile', type: 'string' }` in
  `COMMON` (both front ends store it), `{ key: 'noother', flag: '-noother', type: 'onoff' }` in
  `GUI_PREF_KEYS`. Neither goes in `VALUE_FLAGS` (stored flags are found through the key sets).
  `guiPrefsToSave` and the TUI's `-save` apply `absoluteForSave`.
- `main.ts`: load once after the preferences merge (Resolution above); keep `hosts` (`entries`,
  `problems`, `error`, `state`); print item 17's line; route item 16's messages; keep a `Set` of
  entry names noticed for item 15.
- `connectDialog.ts` `DialogInit`: gains `hosts: { name, hostSpec, tls }[]` (primaries and aliases
  in file order, with `primary: boolean`), `noOther: boolean`, `notice?: string` (startup only),
  and `recent` becomes `{ host, tls }[]`. The preload's and the page's restated types follow.
- `connect.html` / `connectBoot.ts`: suggestions (item 13), the hint line, the TLS box's
  shown/disabled state, the `<select>` (item 14), `notice` on `#connect-error` at init.
  `connectBoot.ts` keeps importing nothing, so it repeats `isBareName` and the match (a few lines);
  a test runs both copies over the same cases.
- `menu.ts`: `FileMenu` gains `hosts` (the primaries) and `noOther`; `fileConnectionItems` builds
  the tree (item 10) with ids `file-host:<i>`, `i` the entry's index in `entries`, the separator,
  and drops Connect… under item 14; `fileMenuStates` enables `file-host:*` as Recent; handler
  `onHost(name)`. `recentLabel` takes the resolved TLS (item 12).
- `recentHosts.ts`: unchanged format; the caller records the attempt's TLS (item 12).
- `tls.ts` (frontend): the `'hostsfile'` remedy (item 9).

### TUI (`packages/tui`)

- `args.ts`: `-hostsfile`, and `USAGE`. `main.ts`: load once after the preferences merge, report to
  stderr, resolve the positional host (Resolution). `connectPrompt.ts`: `entries`, item 19.

## Testing

- **Unit:** the parser (every rule and difference, duplicate names, plus the entries from x3270's
  own `c3270/Test/testIbmHosts.py` and `testHostsFile.py`); `isBareName` (`tso`, ` tso `, `L:tso`,
  `tso:23`, `lu@tso`, `tso=foo`, `a\b`, `[::1]` not bare / bare as appropriate; `a]` bare);
  `lookupHost` (case, first match, no chaining: `tso primary mvs` + `mvs alias L:x:992`);
  `entryArgv` (plaintext drops `-cafile`/`-verifycert`/`-noverifycert` and adds `-insecure`; `L:`
  keeps them); path expansion; `loadHostsFile`'s `none`/`error` split with an injected fs throwing
  `ENOENT`, `EACCES`, `EISDIR`; `absoluteForSave`; both flags and "a flag beats the preferences
  file"; the menu tree (non-contiguous and mixed-case parents) and enabled states; `DialogInit`
  (suggestions, select mode, `notice`); `recentLabel` resolved against an entry; the boot copy of
  the match against the frontend's; the remedy text; the TUI's positional and prompt resolution.
- **Harness (`packages/gui/scripts/connect.mjs`, in CI's loop):** each case seeds `ibm_hosts` in its
  fresh user-data directory; throwaway `startServer`s are the oracle. Plaintext is proven by
  `IAC WILL TERMINAL-TYPE` arriving and no ClientHello; TLS by the client's first bytes being a TLS
  record header (`0x16 0x03`) — a new `sawClientHello` beside `willTtype` in
  `scripts/smoke-lib.mjs`, pinned in `connect-harness-flags.test.ts`; no TLS server or key is
  needed, the handshake never completes. The driver (`driveConnectDialog`) additionally reports
  `connect: host control select (N options)` / `input`, `connect: tls disabled=…`, `connect: hint
  <text>` (after dispatching an `input` event), `connect: dialog notice <text>` at load, and
  `connect: no option <host>` when a select lacks the value. Cases:
  1. a plaintext and an `L:` menu entry, each reaching its server as itself;
  2. a nested entry under a repeated, non-contiguous parent;
  3. an alias typed in the dialog with the seam's `tls` contradicting the entry (proves item 8);
  4. a saved `cafile` plus a plaintext entry connecting plaintext;
  5. `-noother`: Connect… hidden (`keys: clicked menu file-connect` absent), the select's count,
     connect through it; and the sub-case starting with nothing listed, Connect… shown until the
     first connect;
  6. an unreadable `-hostsfile`, at a launch with no host (`connect: dialog notice`) and with one
     (stderr), each with `hosts: error (PATH)`;
  7. the bad-lines summary;
  8. the login notice;
  9. a recent stored `tls:false` whose name is now an `L:` entry: labelled as TLS, connects TLS;
  10. an `L:` entry at a plaintext server: the failure leads with `Remove L: from`.
  Every case asserts item 17's line.
- **Store probe:** stage `ibm_hosts` in the stage's userData (`route.stage().userData`, inside the
  container on mac) and require `hosts: N entries from <that path>` on MAS and MSIX — the default
  location is readable when packaged. On the mac route also launch with `-hostsfile` naming a file
  outside the container and require `cannot read hosts file <path>: … (outside the app's sandbox)`
  and `hosts: error (<path>)`, the app continuing. No new entitlement is needed; reading outside
  the container under MAS is deliberately unsupported (picker deferred). MSIX is full trust, so the
  suffix does not apply there.
- **TUI:** unit tests for the prompt and positional paths; the existing `pty-smoke.py --prompt` run
  is unaffected (its hosts are `127.0.0.1:<port>`, never bare).
- **Live (the user):** a real file against VM/370 and TK5 — plaintext and `L:` entries, nested, an
  alias typed — recorded in `docs/live-testing.md`.

## Parity and docs

- `host-list` → `ours` with code, tests and the live witness. Its `gui` note records `confDir` as
  fixed to userData, `-hostsfile`, `-noother` covering `noOther` (nothing to hide for its font and
  keymap effects), and the declared differences. Gate expected 97 → 96.
- `recent-hosts`: its stale `menu.ts:296` citation is corrected while there; status unchanged.
- README: a *Host list* section (location per OS, an example file, the TLS rule, the differences);
  the "does not have yet" line (`README.md:361`) and 15b's item; HANDOFF; `live-testing.md` recipe.
