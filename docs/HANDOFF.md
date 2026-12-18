# Handoff — state as of 2026-12-18 (15c COMPLETE: PART 4 MERGED `4a509d6` and pushed, CI green; browser-clicks picker checks fixed, 25 of 25; next: the pre-0.2.0 audits; earlier: 15c CODE PAGES PART 4, THE ASCII TRANSFER REMAP, BUILT on branch `transfer-remap`: `Mode=ascii` remaps through the session's code page by default, `Remap=no` turns it off, an explicit `Remap` in binary is refused, a Remap characters checkbox in every form; live-passed against VM/370 from the CLI; 5110 passed + 1 skipped; gate FAIL 94 blocking (`transfer-remap` now `ours`, down from 95); next: the final review and merge of part 4, then the pre-0.2.0 audits; 15c PART 3 (FRONT ENDS), MERGED `00c6d11`: the GUI's Options → Code Page menu (x3270's `charsetList`, a Euro submenu, both `cp870` entries marked together), live switching with no reconnect, About and Save Changed Options, and the TUI's Thai combining-mark fix; Task 5's drive (Xvfb, replayed screen) and Task 7's live pass (Xvfb, VM/370) both clean, the Mac step owed; gate FAIL 95 blocking (`code-page` row now `ours`, down from 96); next: review, then part 4 (the ascii transfer remap); 15c CODE PAGES PART 2 (GLYPHS), BUILT on branch `code-pages-glyphs`; gate FAIL 96 blocking, unchanged (code-page row stays partial: the menu and the ascii transfer remap remain); next: review, then part 3 (the Options → Code Page menu); 15c PART 1 (CORE), MERGED `ac4a98a`, reviewed and live-passed 2026-12-09, gate 96; 15b HOST LIST, MERGED f287b93; live-passed 2026-12-03, gate 96; 15b B3, OTHER FONTS, MERGED bd63ae5; 15b C, CONNECTING FROM A RUNNING WINDOW, MERGED 866b13a and pushed; gate 97; ACTION FUNNEL GUARD MERGED 98e7c0e; ABOUT MODEL FIX MERGED d6d6620; 15b B2 PART 2b, THE VIEW MENU, MERGED efff002 and pushed (B2 complete); 15b B2 PART 2a MERGED d73b892; 15b B2 PART 2a, THE OPTIONS MENU, BUILT on branch `options-menu`, host gate passed; 15b B2 PART 1, COLOR MODE + IBM-3279-N, BUILT on branch `color-mode`; next: Part 2 plan; 15b B1, THE PREFERENCES STORE, BUILT on branch `prefs-store`; gate 101; next: B2, brainstorm first; README *STAGING* 15b SUB-PROJECT A, IDENTITY AND HELP, BUILT on branch `identity-and-help`; gate 102 blocking; next: 15b B, brainstorm first; README *STAGING* 15a LAST ITEM, THE `bracket` DEFAULT CODE PAGE + `-codepage`, BUILT on branch `bracket-codepage` (MERGED a3b836d; witnessed on VM/370 from the CLI and the GUI); README *STAGING* 15a PART 3, KEYBOARD SEMANTICS, MERGED (`d0d8395`): typeahead, oerrLock, Reset's half reset, insert-mode resets, the erase keys, numericLock off, Attn on TN3270E, GUI-witnessed on VM, gate FAIL 107 blocking; next: 15a's remaining item, x3270's default code page `bracket` (then 15b); README *STAGING* 15a PART 2, BLINK/INTENSIFY/THE BELL, MERGED (`86a9999`): canvas blink and intensify drawn, the host's alarm rings in the GUI, the browser and the TUI, `-visualbell` flashes instead, gate still FAIL 113 blocking; 15a PART 1, ASCII LINE ENDS, MERGED (`13e41b2`); PARITY TRIAGED, gate 113 blocking; ROADMAP = README item 15a-15h; x3270 PARITY CHECKLIST MERGED (`df62e6f`); THE PACKAGED GUI'S DROPPED FIRST ARGUMENT AND SYSTEM-WIDE Ctrl-] FIXED (`gui-argv-and-quit`): 413 x3270 names, 158 checklist rows, `parity.mjs gate` FAIL 157 blocking; 0.1.4 RELEASED: npm by the tag workflow with provenance, and the first GitHub release with the seven installers, SHA256SUMS and scriv notes; macOS CODE SIGNING MERGED (`db5a93d`; released installers up to 0.1.4 are UNSIGNED), Windows CI signing DROPPED for the Microsoft Store; STORE PROBE MERGED (`559ea78`); README AUDIT + FIXES MERGED (`ae8724f`); WEB RECEIVE DOWNLOADS ON COMPLETION (`4a940fe`, live-verified); `Exist` PER DIRECTION (`f533bff`); next: README *Staging* 15a part 3, the keyboard semantics (typeahead and keyboard lock, insert-mode reset, x3270's erase rules, oerr-lock))

Written to let a fresh session resume without re-deriving anything. Read this,
then `docs/superpowers/specs/2026-08-15-tn3270-client-design.md` (the spec) and
`docs/live-testing.md` (the live-host runbook and log). For the most recent work, read the spec and plan the
latest START HERE entry names. Each finished feature has its own pair under `docs/superpowers/`.

## START HERE — LATEST FIRST; NEXT: the pre-0.2.0 audits (US spelling, the SPDX license fields)

**2026-12-18, LATEST: 15c IS COMPLETE.** Part 4 merged as `4a509d6` (tree == `2df6b25`), pushed, CI
50181848412 green 6/6. **The browser harness's two picker checks are fixed** (branch
`picker-harness`): `picker` and `pickerClosed` expected 10 geometry radios with `3278-2-E` checked,
which went stale when core gained the 3279 models (`7973740`: sixteen models, `IBM-3279-2-E` the
default). Every behavioral part of both checks still passed. They now derive the expected count
(`KNOWN_MODELS` plus None and Auto) and the checked default (`TERMINAL_TYPE` without `IBM-`) from
core, so the next model change cannot leave them stale. `browser-clicks.mjs`: **25 of 25** under
Xvfb (2026-12-18).


**2026-12-17, LATEST: 15c CODE PAGES, PART 4 (THE ASCII TRANSFER REMAP), BUILT** on branch
`transfer-remap` (from `main` at `c502cfb`; part 3 merged as `00c6d11`).
- **Plan.** `docs/superpowers/plans/2026-12-17-transfer-remap.md` (`6f38fa1`), with x3270's rules
  read from suite3270 4.5's source (lines 57-126). Where the plan and the code differ, the code
  wins: `frontend/src/remap.ts`'s header comment is the reviewed list of departures.
- **What was built.**
  - `8da677f`: IND$FILE's fixed ascii/EBCDIC tables (`I_ASC2FT`/`I_FT2ASC`) in
    `core/src/ft/indfileTables.ts`, vendored from x3270's `ft.c` and checked against it.
  - `d2a087a`, `1fec5cc`, `8bae265`, `3afaf77`, `5b93899`: `frontend/src/remap.ts`.
    `remapFromHost`/`remapToHost`/`withRemap` apply the session's page byte by byte, by x3270's
    rules, plus two review rounds. **Performance:** a 10 MB receive on cp1141 dropped from about
    1.2 s and +390 MB to about 55 ms, using a per-page host-byte-to-UTF-8 table cached by page.
  - `5ac7a8a`: `Transfer(Remap=yes|no)`, on by default in ascii mode, and refused in binary mode.
  - `f6381b4`: wired in outside `withLineEnds`, through `session.currentCodePage()`, read when the
    transfer starts. `startTransfer` (`transferRun.ts`) and the CLI's `Runner.transfer` use it.
    `d2ae1a8` adds end-to-end tests through both.
  - `1d3a904`, `ba59197`: the **Remap characters** toggle in the GUI, the browser and the TUI,
    plus review fixes.
  - `24e604e`: a synthetic-page test that kills mutant 1 (below).
  - `f6a61a4`: the live check in `docs/live-testing.md`.
- **Out-of-plan changes (Tasks 5-6).** The TUI's transfer minimum went from 15 to 16 rows, and its
  box to 16x62. The GUI transfer window went from 420 to 480 px tall (its width stays 460) (the content measures
  449-450 px). The GUI got a new `__tn3270ClickToggle` seam hook and a `toggle:` step in
  `transfer.mjs`, plus a checkbox CSS rule (`gui/ui.css`). The TUI's "tall enough" test was fixed:
  it had been measuring a receive (7 fields) ever since the default direction flipped to send.
- **Departures from the spec** (`docs/superpowers/specs/2026-12-04-code-pages-design.md`):
  - **"Every control byte round-trips" is false for one byte, 0x8E.** It goes to EBCDIC 0x0A,
    which is LF. On a send, a local U+008E remaps to a bare 0x0A with no CR, in x3270's order.
  - **DEL, both ways:** a received DEL (0x7F) is written as a space, and a sent U+007F goes out
    as `?` (`unicode.c:525-594`). The spec missed both.
  - **`Remap=no` is refused in binary mode too.** Any explicit `Remap` is refused there, as in
    x3270 (`ft.c:1022`).
  - **The toggle's model is values `['', 'no']`, with `''` meaning on.** So only `Remap=no` is
    ever emitted, and the existing `clearInapplicable` resets it to on when Mode changes. It is
    **hidden, not disabled**, in binary mode, like `Cr`.
  - **The spec's "UTF-8 split across chunks" cannot arise**, because both engines take the whole
    file up front.
- **Deliberate departures from x3270** (each pinned by `remap.test.ts`):
  - NUL is sent as NUL (x3270's CUT behavior; its DFT path sends `?`);
  - invalid UTF-8 is decoded WHATWG-style, one `?` per maximal bad subpart, and the next byte
    survives;
  - SO/SI pass through, with no DBCS shift state;
  - the local file is always UTF-8, not the locale's encoding.

  These two are not departures from x3270, only from the spec or `CodePage.encode`: there is no
  NFC normalization, and the whole file is decoded at once.
- **Mutation pass (Task 7), one mutation at a time, each reverted before the next.** 14
  mutations. 13 were killed at first. #1 survived, because every real page's 0xFF is U+009F, and
  `24e604e`'s synthetic-page test then killed it. #14 is killed only by the Xvfb harness.

  | # | mutation | result | killer |
  |---|---|---|---|
  | 1 | hostChar: drop `c === 0xff` branch | SURVIVED, then test added (24e604e) | remap.test.ts rogue-ff page |
  | 2 | hostChar: drop DEL blank rule | KILLED | remap.test.ts DEL as space |
  | 3 | hostChar: control range takes in 0x9F | KILLED | remap.test.ts 0x9F, round trip |
  | 4 | remapToHost: unencodable → I_FT2ASC[0x3f] | KILLED | remap.test.ts € under cp273 |
  | 5 | hostEbcdic: drop 0x41-0xFE range check | KILLED | remap.test.ts U+007F → ? |
  | 6 | remapToHost: treat 0 as none (NUL → ?) | KILLED | remap.test.ts NUL |
  | 7 | remapToHost: ignoreBOM false | KILLED | remap.test.ts BOM |
  | 8 | parser: remap default off | KILLED | transfer.test.ts default on |
  | 9 | parser: drop binary refusal | KILLED | transfer.test.ts Remap=no in binary |
  | 10 | transferRun.ts: remap inside line ends | KILLED | tui transferRun.test.ts U+008E bare LF |
  | 11 | runner.ts: DEFAULT_CODE_PAGE, not session's | KILLED | cli runner.test.ts cp273 |
  | 12 | transferRun.ts: page read in write callback | KILLED | tui transferRun.test.ts page read at start |
  | 13 | applicable: remap always true | KILLED | transferForm.test.ts |
  | 14 | GUI checkbox: checked = value === 'no' | KILLED (Xvfb only) | gui/scripts/transfer.mjs |
- **Harnesses.** GUI `transfer.mjs`: 11 of 11. Web `browser-clicks.mjs`: 23 of 25. **The two
  failures, `picker` and `pickerClosed`, are PRE-EXISTING on `main` and not part of this change.**
  They expect 10 geometry radios and see 18, probably stale since the color-model work. This is
  an **open item**, not fixed here, and README *Verification*'s row now says so. **Fixed 2026-12-18**
  (see the entry above): stale since `7973740`; the harness now derives both expectations from core.
- **Live (Task 8): PASS**, from the CLI against VM/370, `docs/live-testing.md` *15c part 4: the
  ascii transfer remap against VM/370 — 2026-12-17*. Ascii receive under cp273 gave UTF-8
  `ÄÖÜß[]{}`. `Remap=no` gave `I_FT2ASC`'s bytes. `€` sent under cp273 arrived as `?`, and under
  cp1141 as 0x9F, then came back as `€`. **Found along the way:** VM/370's IND$FILE crashes on
  some tiny sends (3 and 5 bytes on the wire) with a protection or operation exception in
  `IND$FILD`. s3270 4.5 does the same, so the fault is the host's. Ours times out after 30 s
  with the session still usable, while s3270 hangs. The GUI and the browser were not run live.
- **Docs (Task 9).**
  - README *File transfer (IND$FILE)* has a remap paragraph with the departures. *Staging*'s 15c
    line now records part 4 as built.
  - `packages/web/README.md` adds `remap` to the field list and says the remap runs on the gateway,
    through the gateway's `-codepage`.
  - The 15c changelog fragment has a part 4 entry.
- **Parity.** `transfer-remap` is now `status: ours`, with its live heading the Task 8 section.
  `file-transfer` loses `Remap` from gap (2) and the old gap (3), "no Remap translation", so the
  later gaps are renumbered. Two of that row's line citations had drifted and were refreshed:
  `transfer.ts:353` and `:535`. Gate **FAIL, 94 blocking** (`node scripts/parity.mjs gate`,
  2026-12-17), down from 95.
- **Suite.** `npm ci && npm run build && npm run typecheck && npx vitest run` from a clean tree:
  build and typecheck clean, **5110 passed and 1 skipped** (5111, 194 files), 2026-12-17.
- **Next:** the final review of part 4 (superpowers:requesting-code-review), then the merge.
  Pushing and CI are the user's call: run `/usr/bin/gh run list -L 3` after the push. Then come
  the pre-0.2.0 audits, US spelling and the SPDX license fields among them.


**2026-12-15, LATEST: 15c CODE PAGES, PART 3 (FRONT ENDS), BUILT** on branch
`code-pages-front-ends` (from `main` at `b5657c2`, the part 3 plan commit, after part 2's merge `a47a958`).
- **Spec and plan.** Spec `docs/superpowers/specs/2026-12-04-code-pages-design.md` section 3 and
  *Build order* part 3, plan `docs/superpowers/plans/2026-12-15-code-pages-front-ends.md`. Built:
  `Session.currentCodePage()` (`core/src/session.ts`, `e8cdf4e`), the Options → Code Page submenu
  (`gui/src/menu.ts`, `ca73008`), built from core's generated `CODE_PAGE_MENU` (x3270's
  `charsetList`): checkbox items `codepage:<index>`, checked when the item's page is the session's
  current one, so both `cp870` entries (Polish, Slovenian) mark together, as x3270 marks by page
  name rather than by item (`x3270/menubar.c:2520-2523`). The wiring in `main.ts` (`3db575d`): a
  pick calls `session.setCodePage`, with no reconnect; Save Changed Options saves the page by the
  scheme's rule. About's `Host EBCDIC code page` line, logged under the keys seam's gated pattern
  (`7382e02`), so a pick with About already open has a witness (the window-open DOM dump already
  showed the line; see Task 5's drive below). And the TUI's fix (`tui/src/render.ts`,
  `4ab5661`): a cell whose text starts with a Unicode category M combining mark now draws as a
  space followed by the mark, one column wide, instead of overlaying the column before it.
- **Task 5's drive (Xvfb, the `synthetic-code-page-bytes` trace, no live host — logs in
  `~/scratch/cp15c/part3/`).** The checkbox rule holds: every click, including a re-click of the
  current item, read `checked=true`, and each `codepage: … marked …` line named exactly the
  entries for that page, both `cp870` indices together, nothing else marked. Screenshots after
  switching to `greek` and `thai` redrew with no reconnect. About opened after picking German
  showed `Host EBCDIC code page: cp273 (273)` in its `about: window shows N chars` DOM dump both
  before and after `7382e02`; that commit adds the gated `about:` line from `pushAbout`, which
  covers About updating while open. No Task 5 drive had About open during a pick; the follow-up
  GUI relay run below (`live-testing.md` item 8) did, and logged the line. (The `codepage: …
  marked …` lines are computed in the handler, not read back from the menu; only `checked=` is.) Save
  Changed Options wrote `"codepage": "cp273"` to `preferences.json`, and relaunching with that
  profile started in `cp273` — About showed the line with no menu click at all. Full detail in
  `docs/live-testing.md`, *15c part 3*, item 3.
- **Task 7's live pass against VM/370 (Xvfb, a real connection), `docs/live-testing.md` *15c part
  3*, 2026-12-15.** The GUI switch (Greek) redrew the same screen live, no reconnect, cursor and
  OIA unchanged. The TUI's own screen model (not a real terminal emulator — `pyte` is not
  installed) showed Thai's combining mark landing in its own column, with the trailing ASCII
  exactly where the cell count predicts. The browser drew Greek from the gateway's atlas through a
  standalone Electron harness (the repo's browser harnesses can't log on in that mode: the keys
  seam's `wait:` has no session there).
- **`-sbcscgcsgid` witnessed live (2026-12-15, `docs/live-testing.md` *15c part 3*, items 7 and
  8; outputs in `~/scratch/cp15c/part3-sbcs/`).** CLI traced logons: the Character Sets query
  reply's CGCSGID read `02 b9 00 25` with no flag, `02 b7 04 74` with `-sbcscgcsgid 0x02b70474`,
  and `02 b9 04 75` with `-codepage german -sbcscgcsgid 1141`, each as computed beforehand. GUI
  through a recording relay (`~/scratch/cp15c/render/relay.mjs`): with `-sbcscgcsgid 0x02b70474`,
  pick German, Disconnect, Enter; VM queried on the reconnect and the reply carried `02 b7 04 74`.
  A control with no flag carried `02 b9 01 11` (cp273) on the reconnect, so the reply does follow
  the pick and the override is what kept it at `02 b7 04 74`. The same run had About open during
  the pick and logged `about: Host EBCDIC code page: cp273 (273)`.
- **On the user's Mac: WITNESSED 2026-12-16** (`docs/live-testing.md`, 15c part 3, item 6): the
  submenu, the marks as they look, About, and a relaunch after Save Changed Options. The user found
  x3270's "Euro" label unclear, so the submenu is now **With Euro Sign (€)** (`codePageLabel` in
  frontend, shared with `-codepage help`), a deliberate difference from x3270.
- **Parity.** `code-page` is now `status: ours`: nothing in its `x3270` column is missing (the
  menu, `-codepage`/`-charset`, `sbcsCgcsgid`). Its `live` heading is *15c part 3*, which now
  holds the menu drives and the `-sbcscgcsgid` witnesses (items 7 and 8); `evidence.live` takes
  one heading, so the 2026-11-24 bracket witness and parts 1 and 2 are cited in the row's text. The ascii transfer remap gap moved to `transfer-remap`, which
  already carried it as a dedicated row. Gate **FAIL, 95 blocking** (`node scripts/parity.mjs
  gate`, 2026-12-15), down from 96.
- **Task 9's mutation pass (2026-12-15), one mutation at a time, each reverted before the next:**

  | # | mutation | result | killing test |
  |---|---|---|---|
  | 1 | `codePageMenuStates`: compare `m.name` with `'cp037'` | KILLED | menu tests: cp870-both, bracket |
  | 2 | `codePageMenuStates`: `checkbox` dropped | KILLED | menu tests: `checkbox: true` assertions |
  | 3 | `optionsMenu`: Euro items not grouped (all top level) | KILLED | menu template-shape test |
  | 4 | `optionsMenu`: leaf ids by Euro-local index | KILLED | menu id test |
  | 5 | `optionsMenuStates`: omit the code page states | KILLED | the Task 3 inclusion test |
  | 6 | `guiPrefsToSave`: always save `codepage` | KILLED | prefs test 1 (no-key-at-default) |
  | 7 | `guiPrefsToSave`: never save `codepage` | KILLED | prefs tests 2 and 3 |
  | 8 | `main.ts` `onCodePage`: drop `withSbcsCgcsgid` | SURVIVED (759/759), then helper extracted | `menuPickPage` tests (`guiPrefs.test.ts`) cover the helper; the `main.ts` call site `menuPickPage(name, args.sbcsCgcsgid)` is untested by unit tests, witnessed live instead (`live-testing.md` 15c part 3, item 8) |
  | 9 | `cellText`: test `\p{L}` instead of `\p{M}` | KILLED | TUI tests (9 failures) |
  | 10 | `currentCodePage`: return `DEFAULT_CODE_PAGE` | KILLED | session test |
  | 11 | `main.ts` `aboutNow`: read `args.codePage ?? DEFAULT_CODE_PAGE` instead of `session.currentCodePage()` | SURVIVED (762/762), left as-is | none — witnessed only by Xvfb: Task 5's About-after-pick DOM dump (`cp273 (273)`, before and after `7382e02`) and item 8's About-open pick (`about: Host EBCDIC code page: cp273 (273)`) |

  Mutation 8's fix: pulled the resolve-and-override step out of `onCodePage` into a pure
  `menuPickPage(name, sbcsCgcsgid)` in `guiPrefs.ts`, with tests that the `-sbcscgcsgid` override
  applies and that a page with none is the plain registry page (`addcee5`). Those tests cover the
  helper only: the `main.ts` call site, `menuPickPage(name, args.sbcsCgcsgid)`, has no unit test
  (`main.ts` has none), and its witness is the live relay
  run (item 8). Mutation 11: pulled
  About's `codePage` field shape into a pure `aboutCodePage(page)` in `about.ts`, tested directly
  (`2582271`) — but the call site's choice of `session.currentCodePage()` over `args.codePage`
  necessarily stays in `main.ts`, which has no unit tests and none were added (per the task's
  instruction not to build a `main.ts` test harness); re-mutating that call site after the
  refactor still survived vitest, confirming the Xvfb drive is its only witness.
- **Suite.** 5054 tests passed and 1 skipped (5055, 192 files), build and typecheck clean
  (2026-12-15).
- **Next:** part 4, the ascii transfer remap (`transfer-remap`).

**2026-12-09, LATEST: 15c CODE PAGES, PART 2 (GLYPHS), BUILT** on branch `code-pages-glyphs`
(from `main` at `95cf0dd`, which already has part 1 merged, `ac4a98a`).
- **Spec and plan.** Spec `docs/superpowers/specs/2026-12-04-code-pages-design.md` section 2 and
  *Build order* part 2, plan `docs/superpowers/plans/2026-12-09-code-pages-glyphs.md`. The canvas
  (GUI and browser) now draws every character of all 32 code pages: a cell's byte decodes through
  the session's page to Unicode, then draws from the 3270 font when x3270's `3270cg-1a` table
  (vendored `display8.c`, generated `src/uni2cg.ts`) has the code point, else a donor glyph baked
  into every atlas (Terminus Font 4.49.1, bold at the 20- and 24-point sizes; GNU Unifont
  18.0.02's Thai block for Thai — 345 donor code points, 258 Terminus and 87 Thai), else the solid
  box (`drawlist.ts`'s `glyphFor`; `scripts/build-atlas.mjs` computes the donor set and bakes the
  donor columns plus `AtlasGeometry.uni`; `src/donors.ts`, `src/placeGlyph.ts`). A new fixture,
  `packages/fixtures/traces/synthetic-code-page-bytes.trace` (every EBCDIC byte 0x41-0xFE, from
  `packages/core/tools/make-codepage-fixture.mjs`), exists for screenshotting every page.
- **Suite.** 5029 tests passed and 1 skipped (192 files), build and typecheck clean (2026-12-09,
  after final review fixes).
- **Parity.** Gate **FAIL, 96 blocking** (`node scripts/parity.mjs gate`, 2026-12-09), unchanged:
  `code-page`'s `gui` text now describes the Unicode → `uni2cg` → donor → box path, and its `gap`
  dropped the "solid boxes" clause (what remains: no Options → Code Page menu, part 3; the ascii
  transfer remap, part 4).
- **Screenshots, 2026-12-09 (Claude), under a private Xvfb (`:99`, 1280x1024x24):** 42 PNGs (six
  pages — `greek`, `russian`, `hebrew`, `thai`, `german`, `bracket` — at all seven `-efont`
  values), replaying the new fixture through the GUI, driver scripts outside the repo in
  `~/scratch/cp15c/render/`, captures in `~/scratch/cp15c/shots/` (not committed). All 42 read
  back non-blank and decodable; six contact sheets built with PIL and looked at directly:
  `~/scratch/cp15c/sheets/greek.png`, `russian.png`, `hebrew.png`, `thai.png`, `german.png`,
  `bracket.png`. **Findings:** donor letters (Terminus, Unifont) are legible and sit on the
  baseline at every size but `3270gt8` (5x8, the plan's own stated exception); no solid boxes
  anywhere — cp424's (hebrew) undefined bytes draw as the true background colour, confirmed by
  pixel sampling, not a box; Thai's combining tone/vowel marks draw correctly shaped but sit high
  in their own cell with blank space below, since each occupies one grid cell with no base
  consonant to stack onto (inherent to one-byte-per-cell, not a defect); `german` and `bracket`
  need no donor glyph at all and look unchanged from the rest of the GUI's bracket-page captures
  (no existing golden shares this screen and code page to diff pixel-for-pixel against). Full
  detail in `docs/live-testing.md`, *15c part 2: every code page drawn, from a replayed screen*.
- **GUI screenshot goldens, rerun independently a third time, 2026-12-09, at HEAD `a4f1a06`:
  `12/12 goldens matched`** — same result as Task 6's own run and a prior independent rerun, both
  at `96b4921` (the draw-path commit). The rewritten draw path left every existing golden
  byte-identical.
- **Measured `drawList` cost (review), unchanged enough that no cache was added:** 24x80 went from
  0.176 ms to 0.213 ms, 62x160 from 0.949 ms to 1.075 ms.
- **Mutation pass (Task 9), 2026-12-09: 16 mutations, 12 killed on the first run, 4 survivors, all
  16 now killed by tests.** The plan's table (12 rows) was adapted to the code as it now stands
  (`narrowed`'s Unifont half-width cropping in `placeGlyph.ts`, `placeGlyph`'s stretch reused from
  `fillGlyph`'s exported `stretch`, the page resolved in `drawList` rather than inside `glyphFor`,
  and `gen-uni2cg.mjs` brace-balancing the table's end), and four rows (13-16) were added for those
  same changes. Three of the twelve original rows (6, 7, 8) crashed `npm run build -w
  @tn3270/canvas` outright before `dist/` was ever rewritten, which counts as killed without
  needing the named test to see fresh output. One finding, not a survivor: mutation 13
  (`narrowed`: never narrow) was KILLED by `placeGlyph.test.ts` but NOT by `bake.test.ts`'s
  Thai-column test, which recomputed its own "want" by calling the same (mutated)
  `narrowed`/`placeGlyph` the bake used -- a vacuous check against this mutation family. The
  final review on 2026-12-09 fixed that: `bake.test.ts`'s donor placement tests (alpha, Thai ko
  kai, and a new Hebrew vav case) now compare against literal hand-derived bitmaps instead, which
  is also what caught `narrowed` being wrongly applied to Terminus glyphs in the first place (a
  real, shipped bug this mutation pass had not found).

  | # | mutation as applied | killed by |
  |---|---|---|
  | 1 | `gen-uni2cg.mjs` `renderUni2cg`: always overwrite on a duplicate code point (last CG wins), not only on the first | SURVIVED the real `display8.c` (it has no duplicate code point) → new test: `uni2cg.test.ts` ("renderUni2cg keeps the LOWEST cg for a code point duplicated in its input table") |
  | 2 | `gen-uni2cg.mjs` `parseDisplay8`: read table `"3270cg-1"` instead of `"3270cg-1a"` | SURVIVED (the vendored file's two tables are byte-identical) → new test: `uni2cg.test.ts` ("reads \"3270cg-1a\", not the differently-valued \"3270cg-1\"") |
  | 3 | `placeGlyph.ts` `placeGlyph`: `left = 0` always | `placeGlyph.test.ts` ("fits at k = 2, centred with no leftover") |
  | 4 | `placeGlyph.ts` `placeGlyph`: `top = 0` always (drop the baseline) | SURVIVED (every existing FIT case happens to land on top=0) → new test: `placeGlyph.test.ts` ("fits at k = 1 with a baseline shift strictly between 0 and its clamp") |
  | 5 | `placeGlyph.ts` `placeGlyph`: `<=` → `<` in the k loop | `placeGlyph.test.ts` ("fits at k = 1 with room, one empty column on the right", plus two more) |
  | 6 | `donors.ts` `DONORS`: `'3270-20': 'ter-u20b'` → `'ter-u20n'` | `donors.test.ts` (direct); the build itself also fails, `ENOENT ... ter-u20n.bdf` (no such asset) |
  | 7 | `build-atlas.mjs`: Thai donor lookup collapses to the font's own Terminus donor for both primary and secondary (no Unifont fallback) | the build itself throws `donor: neither ter-u14n nor ter-u14n has U+0e01...` before `dist/` is rewritten |
  | 8 | `build-atlas.mjs`: donor set scanned over 0x40-0xFF instead of 0x41-0xFE | the build itself throws `donor: neither ter-u14n nor unifont-thai has U+009f...` before `dist/` is rewritten |
  | 9 | `drawlist.ts` `glyphFor`: skip `unicodeToCg` (force `cg = undefined`, always donor/box) | `drawlist.test.ts` ("a german (cp273) screen draws Ä ... from the 3270 font, not a donor", plus the bracket/cp037 regression-guard tests) |
  | 10 | `drawlist.ts` `glyphFor`: `b < 0x40` → `b < 0x41` | SURVIVED (every registered page decodes 0x40 to space, so no real page distinguishes the two branches) → `glyphFor` exported, new test: `drawlist.test.ts` ("glyphFor routes byte 0x40 through the page (b < 0x40 is false for it), not the control branch") with a fabricated `CodePage` |
  | 11 | `drawlist.ts` `glyphFor`: ignore `atlas.uni` (always the solid box) | `drawlist.test.ts` (Greek, Russian, Hebrew and Thai donor-glyph tests) |
  | 12 | `scripts/freshness.mjs` `bakeStaleness`: drop the core code-page-table inputs | `packages/gui/test/xvfbStaleness.test.ts` ("refuses when a core code page table is newer than the stamp") |
  | 13 | `placeGlyph.ts` `narrowed`: never narrow (return input unchanged) | `placeGlyph.test.ts` (three `narrowed` cases); NOT caught by `bake.test.ts`'s Thai column (see finding above) |
  | 14 | `placeGlyph.ts` `narrowed`: narrow even when ink reaches the right half (`isNarrow = true` always) | `placeGlyph.test.ts` ("does not narrow U+0E5B", "leaves 'M' ... alone") |
  | 15 | `drawlist.ts` `drawList`: resolve the page as `DEFAULT_CODE_PAGE` always, ignoring `snapshot.codePage` | `drawlist.test.ts` (8 tests: cp037, greek, russian, hebrew, thai, german, and the no-donor-atlas box case) |
  | 16 | `gen-uni2cg.mjs` `parseDisplay8`: revert to the first `'}'` after the open brace, not brace-balanced | its own hardening test: `uni2cg.test.ts` ("is not fooled by a '}' inside a comment before the table's real end") |

  Four new regression tests committed (`10c4ea9`, `c708b4a`, `aebd998`, `29de25c`), each shown to
  fail under its mutation and pass after reverting it, before being committed alone.
- **For later:** `atlas-3270gt32`'s geometry is 776 columns (431 CG + 345 donor) at 18px each =
  13,968 px wide, close to the common 16,384px GPU texture size limit -- a future donor set with
  roughly 2,400 more code points than today's 345 would cross it, and nothing in the bake checks
  for that. Also, unrelated to this branch: a `vitest run` leaves `tn3270-goldens-test-*` and
  `tn3270-web-tls-*` directories behind in `/tmp` (pre-existing, not caused or fixed here).
- **Next:** review, then part 3's plan (the Options → Code Page menu).

**2026-12-09, PREVIOUS: 15c CODE PAGES, PART 1 (CORE), MERGED** `ac4a98a` (built on branch
`code-pages-core`).
- **Before 0.2.0, two audits (user, 2026-12-10):** (1) package `license` fields as accurate SPDX expressions. Canvas, core and gui ship BSD-3-Clause x3270 material, and canvas and gui also ship the HPND-style `3270-12`/NCD `3270-20` notices and OFL-1.1 Terminus/Unifont glyphs, while every field says `MIT`. Confirm the exact SPDX ids against the notice texts. (2) US spelling throughout ("license", not "licence"), listing identifier renames such as `FONT_LICENCE_FILE` for a decision, since they are public API.
- **Next release is 0.2.0, the user's decision (2026-12-09):** the library-facing semantics changed (32-bit `cgcsgid`, `CODE_PAGES` read-only, `DEFAULT_CAPABILITIES` gains 0x85); the changelog fragment says so under *Backwards-incompatible changes*. Bump at release, per `docs/releasing.md` step 1.
- **Live, 2026-12-09 (Claude, hosts up by the user): PASSED.** VM/370, TK5 and pubvm.org (PUBVM, VM/SP 5) each queried and accepted the 0x85 Character Sets unit and worked normally; `-codepage german` typed `ÄÖÜß[]{}` reached VM/370 as `4a e0 5a a1 63 fc 43 dc` (binary receive). No host negotiates NEW-ENVIRON, so CHARSET/KBDTYPE have no live witness. See `docs/live-testing.md`, *15c part 1: code pages (core)*.
- **Spec and plan.** Spec `docs/superpowers/specs/2026-12-04-code-pages-design.md`, plan
  `docs/superpowers/plans/2026-12-04-code-pages-core.md`. All 32 of x3270's single-byte code pages,
  selectable by name or alias, with `-codepage help`, `-sbcscgcsgid`, a live `Session.setCodePage`,
  and the host told the right CGCSGID in NEW-ENVIRON (`CODEPAGE`, `CHARSET`, `KBDTYPE`) and a new
  Character Sets query reply (QCODE 0x85).
- **Two defects found and fixed on this branch:** the query reply had no Character Sets unit at
  all, and NEW-ENVIRON never sent `CHARSET` or `KBDTYPE`, both silently wrong for every host asking
  either way.
- **Suite.** 4929 tests passed and 1 skipped (188 files), build and typecheck clean (2026-12-09).
- **Mutation pass (Task 12), 2026-12-09: 19 mutations, 19 killed, 0 survivors.** The plan's table
  (15 rows) was adapted to the code as it now stands (`parseCgcsgid`'s leading whitespace/`+`,
  `answerInfoFlag`'s lone-pair `-codepage help`, `buildEnviron`'s connect-time capture, the
  `*SYSVAL` KBDTYPE fallback, the generator's `CORRECTIONS` table and parser preprocessor checks),
  and four rows (16-19) were added for those same changes. No survivor, so no new test was needed.

  | # | mutation as applied | killed by |
  |---|---|---|
  | 1 | `codepage.ts` `withDefaultCgen`: `(DEFAULT_CGEN \| cgcsgid) >>> 0` → `cgcsgid` | `codepage.test.ts` (`CodePage.withCgcsgid`) + `session.test.ts` (CHARSET/KBDTYPE at the default) |
  | 2 | `codepage.ts` `parseCgcsgid`: drop the octal branch | `codepage.test.ts` (`045` → `0x02b90025`) |
  | 3 | `codepage.ts` `resolveCodePage`: drop the `ALIASES.get` lookup | `codepage.test.ts` (`resolveCodePage` alias cases, e.g. `german` → `cp273`) |
  | 4 | `tools/gen-codepages.mjs` `fullTable`: `0x0020` → `0x0000` | `codepagesGenerated.test.ts` (are fresh) |
  | 5 | `tools/gen-codepages.mjs`: skip the cp037 agreement check | `codepagesGenerated.test.ts` (refuse a cp037.ts whose rows disagree) |
  | 6 | `tools/x3270-tables.mjs` `parseCharsetList`: ignore `#ifdef X3270_DBCS` | `x3270Tables.test.ts` (32 single-byte menu lines, the DBCS ones dropped) |
  | 7 | `session.ts` `buildEnviron`: CHARSET's `>>> 16` → `>>> 8` | `session.test.ts` (CHARSET 697 at the default) |
  | 8 | `session.ts` `buildEnviron`: drop the `m.set('KBDTYPE', ...)` line | `session.test.ts` (CHARSET 697 and KBDTYPE USB at the default) |
  | 9 | `queryreply.ts` `characterSetsCapability`: flags byte `0x82` → `0x80` | `queryreply.test.ts` (Character Sets unit, default page) |
  | 10 | `session.ts` `answerQuery`: `this.codePage.cgcsgid` → `DEFAULT_CODE_PAGE.cgcsgid` | `dftSession.test.ts` (Character Sets unit through a Session) |
  | 11 | `session.ts` `setCodePage`: drop `this.keyboard.setCodePage(page)` | `session.test.ts` (setCodePage, live: the keyboard encodes) |
  | 12 | `session.ts` `setCodePage`: drop `this.emit('screen')` | `session.test.ts` (setCodePage, live: `screens` count) |
  | 13 | `codepageFlag.ts` `withSbcsCgcsgid`: return `page` always | `codepageFlag.test.ts` (withSbcsCgcsgid: the override applies to the chosen page or the default) |
  | 14 | `identity.ts` `answerInfoFlag`: `argv[1]!.toLowerCase()` → `argv[1]` | `identity.test.ts` (`-charset HELP`, uppercase) |
  | 15 | `cli/src/main.ts`: drop the `withSbcsCgcsgid` fold before `return args` | `cli/test/main.test.ts` (`-sbcscgcsgid` overrides the page's CGCSGID) |
  | 16 | `session.ts` `buildEnviron`: drop the `*SYSVAL` KBDTYPE fallback (`page.kybdtype ?? '*SYSVAL'` → `page.kybdtype!`) | `session.test.ts` (sends KBDTYPE `*SYSVAL` for a page without one) |
  | 17 | `session.ts` `buildEnviron`: move CODEPAGE/CHARSET/KBDTYPE computation back inside the per-SEND `uservars` closure, reading `this.codePage` live | `session.test.ts` (fixes CODEPAGE/CHARSET/KBDTYPE at connect time: a later `setCodePage` must not change a SEND on the same connection) |
  | 18 | `tools/gen-codepages.mjs` `generate`: skip the `applyCorrections` call | `codepagesGenerated.test.ts` (are fresh; cp1158's euro byte: throws if x3270's recorded value changed upstream) |
  | 19 | `tools/x3270-tables.mjs` `parseUnicodeC`: drop the `rejectPreprocessor(uniBody, 'uni[]')` check | `x3270Tables.test.ts` (rejects a preprocessor line inside `uni[]`) |
- **Parity.** The gate is **FAIL, 96 blocking** (`node scripts/parity.mjs gate`, 2026-12-09), unchanged:
  `code-page` stays `partial` (no Options → Code Page menu, part 3; the canvas still draws only
  `3270cg-1a`'s characters, part 2; the ascii transfer remap, part 4).
- **Next:** review, the spec's live checks 1 and 2 (`-codepage help`, a non-default page's CODEPAGE/
  CHARSET/KBDTYPE and Character Sets reply, the GUI's About), then merge; then part 2's plan (the
  canvas glyphs).
- **For part 3 (the Options → Code Page menu), carry forward:**
  - **`Session` has no getter for its current page.** `setCodePage` sets a private field; a front
    end that did not pick the page itself (the GUI's menu will) has no way to read it back.
  - **The GUI's About reads `args.codePage`** (`gui/src/main.ts` ~1420), the command-line/preference
    value captured at startup, not the session's live page -- so once the menu can call
    `setCodePage` without a restart, About goes stale until this reads the session instead.
  - **x3270's `charsetList` maps both Polish and Slovenian to `cp870`** (`fb-x3270:142,144`). A menu
    that marks "the current page" by matching a charsetList label must not mark both when `cp870`
    is current; which one wins (or neither, or both) is for part 3 to decide.
  - **`packages/core/test/parity.test.ts` timed out at 5 s once under full-suite load**, and passed
    on an immediate rerun. Noted as an observed flake, not reproduced deliberately and not fixed.

**2026-12-03, PREVIOUS: 15b HOST LIST, MERGED** `f287b93`, on branch `host-list`.
- **Spec and plan.** Spec `docs/superpowers/specs/2026-12-02-host-list-design.md` (items 1-19), plan
  `docs/superpowers/plans/2026-12-02-host-list.md`. The spec is amended where the build departs
  from it: item 1 (a leading BOM is dropped, difference 1.5; repeated names get their own
  `unreachable` clause), item 1.6 (a name no lookup reaches is reported and not listed), item 6 (a C `isspace` trim, `trimSpace`, not `.trim()`, and the ASCII-only `nameKey` fold), item 11 (a repeated name is counted as unreachable, never as skipped), item 19 (the
  TUI writes the file's messages in `run()`), and *Resolution* (`resolveStartup`, `connectHost`,
  the per-attempt remedy).
- **Suite.** 4835 tests passed and 1 skipped (185 files), build and typecheck clean (2026-12-03, after the review fixes).
- **Parity.** The gate is **96** (`node scripts/parity.mjs gate`: FAIL, 96 blocking, 2026-12-03):
  `host-list` went from missing to **ours**, witnessed live in `docs/live-testing.md` under
  *Host list (ibm_hosts) against VM/370, TK5 and pubvm.org, from the GUI and the TUI — 2026-12-03*.
- **Live, 2026-12-03 (run by Claude at the user's request, VM/370 and TK5 brought up by the user):**
  GUI steps 1-9 and TUI steps 1-4 of that section's recipe all as specified, at `73a10d6`: alias
  `tk` typed with TLS ticked connects plaintext with the hint and a disabled box; `hercules ▸`
  merges `vm2` and `tk5tls`; `pubvm` verifies TLS with no flag; `tk5tls` leads with `Remove L:`;
  Recent stores names and labels by the entry; `-noother` gives a 6-option select and no Connect…;
  `-insecure tk5tls` is refused; a bad line reaches the dialog's error line.
- **What changed:**
  - **Pure parsing and lookup.** `frontend/src/hostsFile.ts` holds `parseHostsFile`, `nameKey`,
    `summarizeProblems`, `isBareName`, `lookupHost`, `entryTls`, `entryArgv` and
    `resolveFormArgv`. `hostsFileIo.ts` holds `hostsFilePath`, `loadHostsFile`, `hostsSeamLine`,
    `hostsMessage` and `absoluteForSave`.
  - **Flags.** `-hostsfile` in the GUI and the TUI, and `-noother` in the GUI, both stored keys.
  - **Resolution.** Each caller resolves a typed host once, and the parsers are unchanged. The
    GUI's positional host goes through `resolveStartup` (`gui/src/startupHosts.ts`) after
    `planStartup`, keeping the typed `hostSpec` and `hostIndex`.
  - **The GUI.**
    - File-menu entries (`file-host:<i>`). A pick and a Recent pick share main's `connectHost(host, tls)`.
    - The dialog's suggestions, hint, entry-owned TLS box and `-noother` select, plus `DialogInit.notice`.
    - Recent labels and picks resolve through the file.
    - The `'hostsfile'` TLS remedy, carried per attempt as `entryName`.
  - **The seam line.** `hosts: N entries from PATH (M problems)`, `hosts: none (PATH)` or
    `hosts: error (PATH)`.
  - **Parity rows.** `connect-host` and `recent-hosts` now cite `fileConnectionItems` in place of the
    rotted `menu.ts:296`. `connect-host`'s `gui` notes `-noother` and name lookup.
  - **Review fixes, 2026-12-03 (since `8898ef3`).**
    - **tls-1 (`c419d9d`): an entry's TLS no longer becomes your default.** A separate `userTls`
      starts at the command line's own `-insecure` (`commandLineTls`) and only a non-entry attempt
      moves it (`userTlsAfter`). The running Connect dialog's box and a File-menu pick's fallback
      (`onHost`) read it, so a typed host after a plaintext entry still gets TLS. `tlsChoice` still follows
      every attempt, for reconnect and the socket factory. The connect seam gained
      `"tls": "as-shown"`.
    - **tls-2 and the trim mismatch (`ea39350`, `3a69dbd`): names no lookup reaches.** An entry
      named like a host spec (`lu@mvs`, `L:tso`) or ending in a VT, FF or CR is kept but reported
      (`name NAME is not a bare name, so it cannot be looked up`, in the `unreachable` clause), and
      left out of the File menu, the dialog's suggestions and `-noother`'s select
      (`isReachableName`). Every trim of a typed host is `trimSpace` (C `isspace`), now in
      `connectForm.ts`: the lookup, `isBareName`, `dialogToArgv`, the boot dialog, the TUI's
      prompt and the recorded recent. So the host dialled is the token that was looked up, and
      `tso` followed by U+00A0 is not the entry `tso`.
    - **fileio-1 and fileio-2 (`29bca27`, `dcb1721`): `-hostsfile` expansion and saving.** The
      expansion is x3270's `var_subst` scan: a `$` or `${` that starts no name is copied with the
      next character, so `/a/$$H` keeps `$H`. `absoluteForSave` takes `{ cwd, env, home }` and keeps
      a value only when it is empty or its expansion is absolute. Anything else is joined to the
      cwd, normalised only while that still names today's file (`$R/../x` with `R=sub/dir`).
    - **T2 and T3 (`982616f`, `17aeba5`): harness cases only**, counted in the witness below.
- **The six behaviours the user checked in the spec review (2026-12-02):**
  - a menu pick connects by base name, so duplicates reach the first and are reported;
  - a name is looked up once, never chained;
  - a plaintext entry drops `-cafile`, `-verifycert` and `-noverifycert`;
  - the command line's `-insecure` reaches only the positional host;
  - an `L:` failure says `Remove L: from NAME in ibm_hosts`;
  - the window's only message is `fail()`'s notice, which the next frame erases, so at a launch
    with no host the file's message goes on the dialog's error line.
- **Witness:**
  - `connect.mjs` scored 23/23: ten new cases, with TLS proven by the client's first bytes `16 03`;
    25/25 after finding tls-1's fix, whose two cases show a plaintext entry no longer unticks the
    running dialog's TLS box; 30/30 after findings T2 and T3, whose five cases put the `L:` remedy
    on the running window's three paths and the login notice on both dialogs;
  - the unit suites.

  See `docs/live-testing.md`, *Host list (ibm_hosts) in the GUI, under Xvfb with throwaway servers — 2026-12-03*.
- **Owed:**
  - **The store probe's host-list checks: written (edf81ea), not yet run.** The branch has never
    been pushed, so no CI run has seen them. Push, dispatch `package.yml`, confirm `ok mac-sandbox`
    / `ok win-msix` and `connect.mjs` on dist and app, record the run id, then Task 12's two CI
    mutations.
  - **Nothing for the merge.** The Mac step (10) was witnessed by the user on 2026-12-03 (the
    CI `.dmg` reading `~/Library/Application Support/TN3270/ibm_hosts`; suggestions, File menu,
    `-noother`, and About's `TLS: on (certificate verified)` under the TN3270 app menu).
    CI run 47184374847 green 6/6 with the store probe's host-list checks.

**2026-12-02, PREVIOUS: B3 OTHER FONTS MERGED** to `main` `--no-ff` from branch `other-fonts`
(deleted after CI). Branch CI run 46780367978 green 6/6 on `6194692`, after fixing a hang in the
Connect dialog seam that CI exposed once (`driveConnectDialog`'s `executeJavaScript` raced against
the dialog closing; witnessed with an induced 3 s delay: 7/13 before, every close-on-success case
passing after). **Live on the user's desktop and Mac, 2026-12-02:** a resize keeps a message up;
the View menu is fine; Retina is sharp at every step (scaled-up steps blocky, as designed); APL
draws in every font, legible at the larger steps but "ugly and kind of unreadable" stretched small.
**Owed:** a real host screen with GE. (`Ctrl-=`/`Ctrl--` up and down the whole ladder: witnessed
on the user's desktop, 2026-12-02, "worked fine, although obviously some sizes are better than others".)
**Follow-up idea, not scheduled:** APL glyphs drawn for each font instead of stretched from `3270`.


**2026-12-01, LATEST: 15b B3, OTHER FONTS, BUILT** on branch `other-fonts` (not merged). Spec
`docs/superpowers/specs/2026-11-30-other-fonts-design.md`, whose *Amendment 2026-12-01* wins where it
disagrees with the body; plan `docs/superpowers/plans/2026-12-01-other-fonts.md`. 4512 tests (180
files), build and typecheck clean; parity gate stays **97** (`emulator-font` missing -> partial,
and partial blocks; `window-size-and-font-scale`'s gap shrank to the fixed size and Snap's menu).
- **What changed:** canvas vendors x3270's six other BDFs byte for byte, and
  `LICENSE-3270-font.txt` now holds every font's own notice (NCD's for `3270-20`; a
  permission-style Paul Mattes notice for `3270-12`) and ships in `dist/` and `app/`. The bake writes
  `atlas-<font>.{bin,json}` for all seven (`atlasFiles(name)`, `ALL_ATLAS_FILES`,
  `readAtlas(name, dir)`; `ATLAS_FILES` gone) and fills the 117-119 codes a font lacks from `3270`
  by `fillGlyph` (exact when 9k = width and 14k <= height, so 9x16 and 18x32; otherwise a
  nearest-neighbour stretch), so every atlas has `3270`'s 431-code index. The renderer drops its
  tint cache on a new atlas and ignores tints still building for the old one. GUI:
  `fontLadder.ts` (`fontLadder`, `stepFrom`, plus Task 9's `atlasCells`/`viewStep`), View → Font
  (radios `font:<name>`, x3270's labels), Bigger/Smaller enabled by the ladder, `-efont` and the
  `efont` key, About's font line, and the seam line `view: font=<name> scale=<N> content=<W>x<H>`.
  Gateway: `-efont`, read once for every browser.
- **Graphic Escape cells (Task 10b, spec Amendment item 9):** a GE character was stored as a plain
  byte and drew, copied and read back as the code page's character for that byte (alpha `b0` as
  `^`), so no host's APL could reach the borrowed glyphs. Core now marks it (`Cell.ge`, set by
  `GE` and `RA` with GE, cleared wherever x3270's `ctlr_add` clears `CS_GE`, kept by Erase EOF
  and the insert/delete shifts), the snapshot carries it, Read Buffer and Read Modified send it
  behind `GE`, `resolve()` and `rowText` decode it through x3270's `apl2uc` (`core/src/apl.ts`),
  and `drawlist.ts`'s `glyphFor` draws it at CG `0x100 | ebc2cg0[byte]` from the raw byte, with
  514 (the stipple) for a missing page-1 code. A DECLARED difference: a GE null draws blank, where
  x3270 draws the stipple. Not done: SA/SFE character set `F1` (still dropped), typing or pasting
  GE (`apl-mode`, still missing; its row text now says what works).
- **Witness:** `font-ladder.mjs` (new, in CI's harness loop) 5/5: its fourth case APL in `3270gt24`
  after a switch, through GE cells, and its fifth (added after the final review) spec item 10's
  refusal rule with Save Changed Options' notice up, plus Snap keeping the chosen font, About naming
  it and Save writing it as `efont`; `shot.mjs` 12/12 on dist and app (seven fonts, two schemes,
  APL in `3270`, `3270gt16` and `3270gt24`, the APL goldens also checked cell by cell against the
  BDFs); `browser-shot.mjs` 2/2 (the second with `-efont 3270-20`). `docs/live-testing.md`, *Other fonts: Bigger, Smaller and View → Font,
  under Xvfb with a replayed trace — 2026-12-01* and *Other fonts: the per-font goldens on the
  1280x1024 screen, under Xvfb — 2026-12-01*.
- **Departures from the plan, kept:** the shared Xvfb screen and CI stay at 1280x1024. A window
  wider than the screen captures whole, and a larger screen would have changed the existing
  goldens. `xvfb.mjs` gained `privateDisplay`, which only `font-ladder.mjs` uses, for its own
  1280x1024 server (Task 13, as the plan's file table gives it; spec Amendment item 7 had
  expected a larger shared screen instead). `shot.mjs`'s
  1500-byte blank floor became "fewer than 2 colours", and each run gets a fresh profile, because
  a saved `{"scheme":"green"}` had reached the default golden. `viewScale.ts`'s `stepScale` is
  still exported and tested, but nothing outside its test calls it since Bigger and Smaller walk the
  font ladder: delete it, or keep it for a reason, in review. `maxScale` is NOT dead: `targetScale`,
  which `main.ts`'s `fit()` calls on every frame and View command, clamps a chosen `-scale` with it.
- **Fixed after the final review:** the renderer's `resize` listener painted the screen over an
  error message and left `errored` set (the bug the planning entry below lists), so main's
  `messageUp` refused every View command with no message left on screen. A resize now repaints the
  message, re-wrapped to the new size, while one is up (`canvas/src/renderer.ts`, `messageText`).
  Not driven by a harness: the keys seam has no window-resize step.
- **Owed before merge (the user, on a desktop and on macOS):** View → Font drawn with one radio
  checked; `Ctrl-=`/`Ctrl--` across a font boundary; Retina sharpness in every font; APL by eye in
  all seven; a switch during a live VM/370 or TK5 session; the gateway's `-efont` in a real browser;
  a real host screen with GE characters, which none of the committed host traces has (find one
  with the CLI's `Trace(on)`: `GE(0x..)` in the decoded notes; see the live-testing section's
  *Owed* list for what to look for).

**2026-12-01, LATEST: B3 OTHER FONTS IS PLANNED, NOT STARTED.** Spec
`docs/superpowers/specs/2026-11-30-other-fonts-design.md` (with Amendment items 1-11, which win),
plan `docs/superpowers/plans/2026-12-01-other-fonts.md` (Tasks 1-10, 10b, 11-14). x3270's seven
bitmap fonts as a size ladder behind View's Bigger/Smaller plus View → Font and `-efont` (GUI and
web gateway); APL borrowed from `3270` at bake time. **Scope grew while planning, with the user:
Task 10b draws Graphic Escape characters at page 1 as x3270 does** -- today core stores a GE byte
as ordinary data and every front end draws the unrelated page-0 glyph (`stream/execute.ts:504`).
Found while planning, NOT fixed by B3: a paste warning is erased at once by the next frame
(`gui/src/main.ts:2071`); a manual resize repaints over an error message without clearing
`errored` (`canvas/src/renderer.ts:800`); SA/SFE character set F1 (APL) is dropped. No real host
screen with GE is known (0 GE orders in the four committed traces); the user is looking for one.
NEXT: execute the plan (subagent-driven recommended), on a branch from `origin/main`.


**2026-11-30, LATEST: CI ON `main` GREEN AGAIN (run 46482751657 on `bdd1257`, all six jobs), after
being red from the 15b A merge `2d71193` (2026-11-24) on, unread.** Four causes, fixed in `5ebaf6d`,
`ea64c74` and `bdd1257`:
- **EVERY INSTALLER DIED AT STARTUP** ("Cannot find module '../package.json'"): frontend's
  `identity.ts` reads its version through `createRequire(import.meta.url)`, which esbuild's bundle
  resolves next to `app/main.js` -- outside `app.asar` in a package (in the checkout it found
  packages/gui/package.json, so local runs passed). `bundle.mjs` now inlines the version (exact-line
  plugin, refuses on drift) and `bundleVerify.mjs` refuses a relative package.json require in the
  bundle. No release was affected (0.1.4 predates it). package-smoke 4/4 locally on AppImage + deb.
- the golden harnesses (`shot.mjs`, install-smoke, package-checks) launched `-model 3278-2-E`,
  which draws mono since B2 Part 1; with `3279-2-E` both goldens match byte for byte.
- `pty-smoke.py` expected the old default `Model [3278-2-E]: `.
- `tuiPrefsPath` used the host's `path.join` whatever platform it was given (Windows).
Also two stale pins: packageChecks' argv, and bundleAssets' document list (no about.html), a test CI
never runs because vitest runs before `bundle:gui`. `connect.mjs` 13/13 on a GitHub runner too,
blackhole cancel cases included.

**2026-11-30, LATEST: 15b C, CONNECTING FROM A RUNNING WINDOW, MERGED** to `main` `--no-ff` as `866b13a`
and pushed (branch `connect-running`, from `06405df`; deleted local and remote). Spec
`docs/superpowers/specs/2026-11-30-connect-from-running-window-design.md`, plan
`docs/superpowers/plans/2026-11-30-connect-from-running-window.md`, run inline. 4280 tests (168
files), build and typecheck clean; parity gate 99 -> **97** (`connect-host`, `disconnect` ours;
`recent-hosts` partial).
- **What changed:** core `Session.disconnect()` aborts an attempt in flight (an `AbortSignal` per
  attempt to the socket factory; `ConnectCancelledError`, `connection attempt cancelled`; a factory
  that ignores the signal has its late connection closed); frontend `tcpConnect`'s sixth parameter
  `signal`, passed by `defaultSession`, so every front end can cancel. GUI: File -> Connect…,
  Recent, Disconnect (`menu.ts` `fileMenuStates`/`FileMenu`; a File menu of its own on macOS);
  Disconnect LEFT the Model menu; `recentHosts.ts` (`recent-hosts.json` in userData, 5, re-read
  before each write, recorded on SUCCESS for the last ATTEMPT's host, so reconnects count);
  `GuiArgs.hostSpec` and `withoutHost`; the `connect:` IPC handlers registered once and dispatched
  to a `DialogOwner` ('startup' or 'running'); the page's Quit is Cancel when running, with a
  `<datalist>` of recent hosts; `startSession` builds the connector in both modes; the menu is
  rebuilt after each recorded host.
- **Witness:** `connect.mjs` 13/13 (six new cases; `docs/live-testing.md`, *File → Connect… from a
  running window, under Xvfb — 2026-11-30*); every harness launch now has its own
  `--user-data-dir`. Control: abort removed -> 10/12, the two cancel cases.
- **Mutation:** 12 run, 9 killed after one test fix (M6 `withoutHost` first-vs-last was vacuous);
  M10/M11 equivalent (the abort listener is removed on settle, so the `settled` guard is never
  read); **M12 was a PRE-EXISTING gap:** removing `settled = true` after the TLS handshake passed
  the whole frontend suite. CLOSED 2026-11-30: `tls.test.ts` *a TLS socket error after the
  handshake* (a real TLS server on a cert generated per run, so no key in the repo, reset after the
  handshake) fails on M12 and only there (1 failed / 39 passed).
- **Independent review (2026-11-30), fixed in `1ed3d7e`:** (1) `--terminal-type` emits no
  `geometry`, so File -> Disconnect stayed disabled for a whole attempt: core now emits
  `connecting` when an attempt commits its target, and the menus refresh on it (connect.mjs case
  added; control 12/13 on exactly it); (2) an attempt refused before its target (`setGeometry`)
  left the recent host pointing at a host never dialled: the host is promoted only on `connecting`;
  (3) `withoutHost` by value -> `withoutIndex` by `GuiArgs.hostIndex`; (4) mid-run TLS failures
  worded for the dialog; stale web comments. **Not fixed, recorded:** on macOS the app menu stays
  usable under the sheet-style dialog (harmless: `already connecting`); a closing-but-not-destroyed
  dialog can swallow one Connect… click; PRE-EXISTING TLS-trap gap now reachable mid-run:
  `connectAttempt.ts` writes `tls.current` before `session.connect()`, whose `resolveGeometry` can
  throw before the target is recorded, pairing a new TLS choice with the old target. CLOSED
  2026-11-30: not reachable in practice (that resolve repeats rules the constructor and
  `setGeometry` already enforce; the GUI's measure cannot throw), but the connector no longer
  relies on it: it listens for core's `connecting` (emitted where the target is recorded) and
  puts the previous choice back when a failed attempt never got there. Tests in
  `connectAttempt.test.ts`; control (fix reverted) fails exactly the rollback test, and dropping
  the per-attempt reset fails exactly the two-attempt test. Still the same shape, NOT fixed: the
  model `setGeometry` applied stays in force after such a failure (a wrong model on the old host
  is a visible notice, not a hang).
- **HOST GATE PASSED (2026-11-30)** on VM/370 and TK5 (`docs/live-testing.md`, *File → Connect… against VM/370 and TK5, from the GUI*): VM -> Disconnect -> Connect… to TK5 with a TLS retry; Recent from a relaunch to TK5; TK5 -> Recent to VM.
- **macOS LOOK PASSED (2026-11-30, the user):** everything works; Escape closes the Connect dialog.
- **Owed:** nothing for the merge;
  cancelling a command-line launch's own first attempt is not witnessed (the keys seam runs only
  after it), though it is the same `disconnect()` path.
- **Not in scope:** `host-list` (ibm_hosts), `maxRecent`/`connectFileName` flags, quit
  confirmation while connected, TUI/web.


**2026-11-27, LATEST: 15b B2 PART 2b, THE VIEW MENU, MERGED** to `main` `--no-ff` as `efff002` and pushed (branch `view-menu`, from `d73b892`; local branch deleted). B2 is complete. The macOS Dock and menu bar say "Electron" on a run from the checkout (the bundle is `Electron.app`); the packaged app is TN3270, and the user does not need the npm run fixed.
Plan `docs/superpowers/plans/2026-11-27-view-menu-part2b.md` (on main as `27abe49`). Bigger
(Ctrl-=), Smaller (Ctrl--), Fit Window (Ctrl-0), Snap Window, Appearance (System/Light/Dark);
`-scale N` and `-appearance`, saved as `scale` and `appearance` (GUI only). The arithmetic is
`gui/src/viewScale.ts`; every View command is a window resize, because the renderer already draws at
the best scale for its window. 4220 tests, build and typecheck clean, mutation 12/12, parity gate 99.
Witnessed under Xvfb (`docs/live-testing.md`, 2026-11-27), then **on a desktop by the user**: the
chords, Snap after a resize by hand, and Appearance all work. **Scale 5 and above has no witness**
(the user's display is too small); the user ruled that not a merge blocker. Under Xvfb,
`capturePage` returns 0x0 at 3600x1750 and above, and plain Fit does the same, so that predates
this branch.
**Unreviewed plan decisions, accepted by the user 2026-11-27:** the `-scale` flag; Bigger bounded
by the full work area; `Ctrl+=` and not `Ctrl+Plus`.

**2026-11-25: 15b B2 PART 2a, THE OPTIONS MENU, BUILT** on branch `options-menu`. Plan
`docs/superpowers/plans/2026-11-25-options-menu-part2a.md` (Part 2 split: 2b is the View menu, not
planned), run inline. 4201 tests, build and typecheck clean.
- **What changed:** core `ResolvedCell.bold` (x3270's highlight_bold rule: the 0xF8 highlight, or an
  FA_IS_HIGH field when `highlightBold` in 3279 mode, always in mono), drawn by the canvas and the
  TUI instead of `intensify`; `withColorMode`; `drawList`'s sixth parameter `{ cursorColor }` and
  `FIXED_CURSOR_RGB`; `canonicalSchemeName`; `-highlightbold` (GUI, TUI, web), `-cursorcolor` (GUI,
  web), keys `highlightbold` (GUI, TUI), `cursorcolor` (GUI); the GUI Options menu (`menu.ts`
  `optionsMenuStates`) wired live in `main.ts`; `guiPrefsToSave`'s runtime argument; About's real
  color mode and scheme name; the keys seam's `menu:` step logs `checked=`.
- **BUG FIXED:** mono drew intensified fields exactly like normal ones (all green, no bold).
- **Witnessed under Xvfb with replayed traces** (`docs/live-testing.md`, *The Options menu, under
  Xvfb with replayed host traces*): checkboxes uncheck (no radio quirk); bold; red cursor; schemes;
  no Color Mode under -mono; save and relaunch.
- **HOST GATE PASSED** once the user started VM/370 and TK5: Color Mode refused while connected,
  3278 after Disconnect negotiated `IBM-3278-2-E`; web `cursorColor` live; TK5 bold 0/1446/1446
  (plain, -highlightbold, -mono) in the web, visible in the GUI, 0/63/9 SGR bold in the TUI.
  Mutation 14/14 killed. About's `Model:` line was argv's, stale after a menu change: FIXED 2026-11-27 on branch `about-model` (`aboutModel` in `gui/src/about.ts`).
- **Parity:** highlight-bold and cursor-color `ours`; color-mode and color-scheme `partial`
  (gaps updated); gate 101 -> 99.


**2026-11-25, LATEST: 15b B2 PART 1, COLOR MODE AND IBM-3279-N, BUILT** on branch `color-mode`. Spec
`docs/superpowers/specs/2026-11-24-appearance-while-running-design.md` (Parts 1 and 2), plan
`docs/superpowers/plans/2026-11-24-color-mode-part1.md`, run inline. 4152 tests, build and typecheck clean.
- **What changed:** `termtype.ts` `parseModel` (every x3270 form), `advertisedType` (x3270's
  create_3270_termtype), `isColorModel`; KNOWN_MODELS 16 names, 3279 first; default `IBM-3279-2-E`;
  `Session.colorMode()` and `ScreenSnapshot.mode3279`, so `resolve()` draws mono with no caller
  change; `-mono` in all four front ends and B1's store; `monoModelNotice` once per process.
- **BREAKING:** an explicit `3278-` model now draws mono (changelog, README, the notice).
- **Merge gate PASSED live** (`docs/live-testing.md`, *Color mode and IBM-3279-N*): TK5 and VM/370
  accept IBM-3279-2-E; the control IBM-3278-2 still gets IKT00405I.
- **Tests:** 25 pinned the old default or the eight-model list, updated; none was a regression.
  Mutation 9/9 killed.
- **Parity:** color-mode `partial` (menu in Part 2); screen-model `partial` (only the model-4
  default differs from x3270 now).


**2026-11-24, LATEST: 15b SUB-PROJECT B1, THE PREFERENCES STORE, BUILT** on branch `prefs-store`. B was
split into B1 (the store), B2 (scheme menu, 3278/3279 color mode and `-mono`, highlight-bold, cursor
color, font stepping and Snap, light and dark modes) and B3 (other fonts, probably deferred). Spec
`docs/superpowers/specs/2026-11-24-preferences-store-design.md` (amended), plan
`docs/superpowers/plans/2026-11-24-preferences-store.md`, run inline. 4112 tests, build and typecheck clean.
- **What changed:** `frontend/src/prefs.ts` (keys, `prefsToArgv`/`argvToPrefs`, atomic save
  preserving unknown keys); the GUI's `preferences.json` in userData with File → Save Changed
  Options; the TUI's `tui.json` with `-save` (`run()` reads a file only when handed one, so tests
  never read a developer's own). The file's tokens go before the typed ones, so the flags' own
  parsers check them; last-one-wins held for every stored flag (Task 2's test). The Connect
  dialog's default model now follows the startup argv (it always used the built-in default).
- **Mutation:** 10, 1 survivor (a non-stored flag's value not skipped), killed by a new test.
- **Live:** `docs/live-testing.md`, *The preferences store, from the GUI and the TUI*: Model menu →
  save → relaunch came up 3278-3-E; TUI `-save` left `-insecure` out.
- **Gap:** the store probe passes `--user-data-dir`, so the default userData under each sandbox is
  untested; a probe launch without it, on the macOS and Windows runners, would close that.
- **Parity:** `save-options` `ours`; gate 102 -> 101 blocking.


**2026-11-24, LATEST: 15b SUB-PROJECT A, IDENTITY AND HELP, BUILT** on branch `identity-and-help`.
15b was split with the user into A (identity and help), B (preferences and appearance) and C
(connecting from a running window). Spec `docs/superpowers/specs/2026-11-24-gui-identity-and-help-design.md`,
plan `docs/superpowers/plans/2026-11-24-gui-identity-and-help.md`, run inline in one session.
4056 tests, build and typecheck clean.
- **What changed:** core `Session.connectionInfo()` + a `'connection'` event (TLS stays with the
  front ends); `frontend`'s `infoFlag`/`answerInfoFlag`/`versionText`/`windowTitle`; `--help`/`-?`
  and `--version`/`-v` in all four front ends (a lone argument only, as x3270); usage lines for
  the CLI and web, and a test per front end that every `case` flag is in its usage (`-charset` was
  missing from all four); the GUI title (with `page-title-updated` prevented) and the browser tab
  (the first title rides on the `session` message: the handshake order is a tested contract);
  Help → About TN3270, one window, live, with Copy; the keys seam's new `menu:ID` step.
- **Found while building:** Electron reports `openssl: '0.0.0'` (BoringSSL), now printed as such.
- **Mutation (Task 6):** 9 mutations, 1 survivor (stale-connection bytes counted), killed by a new test.
- **Live:** `docs/live-testing.md`, *Identity and help, from the GUI and the CLI, TUI and web
  binaries*: the title before and after connecting, About through the menu with real counters.
- **Parity:** gate 107 -> 102 blocking. cmdline-help, version-flag, about-version, about-config
  `ours`; about-status `partial` (suppressHost waits for B); window-title (Title()) `skipped`.
- **Not done:** the macOS About path and the browser tab title are tests only; Copy is not read back.


**2026-11-24, LATEST: README *STAGING* 15a's LAST ITEM, THE `bracket` DEFAULT CODE PAGE, BUILT** on
branch `bracket-codepage` (from `c59eae9`; UNPUSHED, UNMERGED). Spec
`docs/superpowers/specs/2026-11-24-bracket-default-code-page-design.md`, plan
`docs/superpowers/plans/2026-11-24-bracket-default-code-page.md`; run inline, in one session (the
user's choice, for the month's budget). 4019 tests, build and typecheck clean.
- **What changed:** `bracket` table (cp037 with 0xAD/0xBA/0xBB/0xBD moved, tested against
  x3270's rows); `CodePage.cgcsgid`; `DEFAULT_CODE_PAGE = bracket` in Screen/Keyboard/Session;
  `resolveCodePage` with x3270's aliases and its all-digits `cp` prefix; NEW-ENVIRON `CODEPAGE`
  from the CGCSGID (`037`); `ScreenSnapshot.codePage` (a name) so `resolve()` decodes with the
  session's page; `-codepage`/`-charset` in all four front ends via `frontend`'s `codePageFlag`.
- **Two things the spec got wrong, found while building:** (1) `resolve()`'s callers never pass a
  page, so `-codepage cp037` would have displayed as bracket: fixed by the snapshot's name. (2)
  The canvas DID need a change: `drawlist.ts:164` is the OIA path; screen cells drew the raw byte
  through the cp037 glyph map, so bracket's `[` drew as Ý. `drawList` now maps each byte to
  cp037's byte for the same character first. Spec section 3 corrected.
- **Mutation pass (Task 7):** 14 mutations, all killed, the three default sites re-run with
  `cp037` imported so none died of a ReferenceError.
- **Parity:** `code-page` now `partial` (gap: menu 15b, other pages 15c, `sbcsCgcsgid`, live
  witness), `live: unwitnessed`; gate still FAIL 107 blocking.
- **Task 9 DONE from the CLI on VM/370 (2026-11-24):** binary receives hexdump `ad bd` (defaults)
  and `ba bb` (`-codepage cp037`); `TYPE` shows each as `[]` in its own page and `Ý¨` in the other
  (`docs/live-testing.md`). **Not witnessed live: the GUI canvas glyph path.** Next: review, merge,
  push; a GUI witness of `[]` drawing would close the parity row's last live gap.
- **Review (2026-11-24, inline, no subagents) found two items, neither blocking:** (1) nit: the
  snapshot carries only the page's NAME, so a `Screen` built with an unregistered `CodePage`
  (only tests do this) would `resolve()` as `bracket`; register pages, or carry the table, if a
  front end ever builds one. (2) Pre-existing, for 15c: x3270's DFT ascii transfers translate
  through the host code page (`Common/ft.c:1238` `ft_ebcdic_to_multibyte`); ours never consult
  the session page. Check what our DFT ascii path does with `[ ]` before calling 15c done.
- **GUI witness DONE 2026-11-24:** the GUI at the defaults draws `CPTEST DATA A` (host `AD BD`)
  as `[]`. The GUI toolchain had vanished. Rebuilt as the LSST stack (GTK, ALSA) plus a small env at
  `~/micromamba/envs/gui` (`nss nspr xorg-xvfb-server`); recipe in `docs/live-testing.md`, under
  the code page witness. Electron needs `LD_LIBRARY_PATH=$G/lib:$CONDA_PREFIX/lib`.


**2026-11-18/19, LATEST: README *STAGING* 15a PART 3, THE KEYBOARD SEMANTICS, MERGED** to `main`
`--no-ff` as `d0d8395` and pushed (branch `keyboard-semantics`, from `b4fd071`; CI 44578218532 green 6/6 on `ddec36a`). Spec
`docs/superpowers/specs/2026-11-18-keyboard-semantics-design.md`, plan
`docs/superpowers/plans/2026-11-18-keyboard-semantics.md`. `git log --oneline b4fd071..keyboard-semantics`.
3946 tests, build and typecheck clean at `7421245`.
- **What changed:** `Session.run(KeyAction)` in core is the one route for operator actions (GUI,
  browser, TUI via `applyAction`; CLI via `runner.ts`). Host lock -> queued (OIA `T`), drained after
  each 3270 write (`executeRecord`'s end); operator error -> dropped with the alarm except
  `OERR_CLEARS` (Tab, BackTab, Home, arrows, EraseEOF, EraseInput), which clear and act; dropped
  during a transfer (`Session.transferring`, set by both transfer drivers, cleared in their single
  end path and in `handleClose`); Reset with a queue only flushes it. Insert mode off on every AID,
  Reset and keyboard restore; keypad Ins and CLI `Insert()` set it on; insert uses any NUL after the
  cursor. Backspace is x3270's Erase (close-up); Delete/EraseEOF work unformatted. `numericLock`
  property, default off. Attn: IAC IP on a bound TN3270E session, `X -f` unbound, BREAK classic.
  CLI: `BackSpace()` is cursor-left (new kind `backSpaceLeft`, NOT in `OERR_CLEARS` -- x3270's
  BackSpace_action is plain enq), `Erase()`, `ToggleInsert()`; AID actions never fail on a lock or
  disconnect, as s3270 (so `Enter()` disconnected now answers `ok`).
- **Mutation pass (Task 11):** 39 mutations, 2 survivors, both now killed (`7421245`).
- **AFTER THE MERGE, 2026-11-19 (TK5 GUI witnesses):** oerr-lock, insert off after Reset and Erase
  witnessed on TK5 too. Two fixes, the user's choices: Read Modified now suppresses EVERY NUL
  (`inbound.ts`; it sent embedded ones, against pages.txt:2174-2177 and x3270 ctlr.c:831), and the
  typeahead drain waits `TYPEAHEAD_DRAIN_MS` = 50 ms after the unlocking write (`Session.drainTimer`)
  so TSO's back-to-back restore + Read Partition Query gets its Query Reply before a queued AID.
  Draining once per received chunk was tried first and FAILED live (separate reads). Both
  re-witnessed live on TK5 (`docs/live-testing.md`, the 2026-11-19 GUI entry's TK5 part).
- **GUI witnesses DONE 2026-11-19** (`docs/live-testing.md`, *The keyboard semantics, from the GUI against VM/370 — 2026-11-19*): typeahead + an AID queued behind an AID (relay holds host replies 1.5 s), oerr-lock, insert off after an AID and after Reset, Erase close-up; each run discriminates against `main`. Not live: Delete/EraseEOF unformatted, TK5, Attn on TN3270E. Gate now **107 blocking**. The user (2026-11-19) keeps aid-keys/attn non-blocking until a real TN3270E host is lined up, and accepts Reset-during-transfer not clearing `transferring` as a divergence.
- **Live (earlier):** typeahead and oerr-lock witnessed from the CLI on VM/370 (`docs/live-testing.md`,
  *Typeahead and the operator-error lock, from the CLI against VM/370 — 2026-11-19*). **Owed (Task
  12):** the GUI witnesses in the spec (typeahead, AID behind AID, oerr-lock with the bell, insert
  off after Enter/Reset, Erase close-up, Delete/EraseEOF unformatted).
- **Parity (`a41e1fc`):** gate FAIL 113 -> 110 blocking (107 after the GUI witnesses below). **The user decided 2026-11-19 (see below); originally flagged:** aid-keys,
  cursor-movement and attn went `ours` and stopped blocking on live witnesses that PREDATE this
  branch (PA1/PA2, Field Mark/Newline 2026-09-24, Attn-on-VM null result). None of them witnesses
  the new behaviour (a queued AID; Attn on TN3270E is tests-only), so the user should decide
  whether those rows stay non-blocking or need new witnesses. insert-mode, reset-key, erase-*,
  delete-key are `ours` but unwitnessed; typeahead, oerr-lock, numeric-lock stay `partial`
  ("no setting (15b)").
- **Final review (2026-11-19) found four real defects, all FIXED in `788c141`** (3955 tests): an
  operator error raised while draining now flushes the queue (x3270 `operator_error` ->
  `flush_ta`, kybd.c:750-755); Attn, and SysReq on TN3270E, bypass every lock as x3270's do;
  `transferring` drops operator keys even while the keyboard is unlocked between CUT frames
  (KL_FT is a lock bit in x3270 -- a spec defect, spec amended); keys are dropped until 3270 mode
  (and BIND, when BIND-IMAGE was agreed). Reset deliberately does NOT clear `transferring`
  (x3270's explicit Reset clears KL_FT; ours is owned by the transfer driver -- see `run`'s
  comment). The CLI witness on VM was re-run after the fixes, same results.
- **Not done:** HANDOFF item 11 (CLI `Wait` order, `aidWait`) is
  untouched.


**2026-11-17/18, LATEST: README *STAGING* 15a PART 2, BLINK, INTENSIFY AND THE BELL** (branch
`blink-intensify-bell`, merged to `main` `--no-ff` as `86a9999` and pushed). The gate is still
`parity gate: FAIL, 113 blocking` — unchanged, since both touched rows (`highlight-bold`, `bell`)
were already blocking and stay `partial` rather than `ours` (see below).
- **Blink and intensify are now drawn in the canvas front ends (GUI, browser), as x3270 draws
  them.** `canvas/src/blit.ts` takes a `blinkOff` phase (the glyph hidden, background and
  underline kept) and overstrikes an intensified glyph one source pixel right;
  `canvas/src/blinker.ts` owns the 500 ms phase timer the renderer drives. The TUI already drew
  both, through SGR 5 and SGR 1.
- **The host's alarm now rings everywhere, and `-visualbell` (the same flag in the GUI, the TUI
  and the browser) flashes instead.** GUI: `shell.beep()`, or a ~100 ms inverted canvas flash. TUI:
  BEL, or a DECSCNM reverse-video flash. Browser (the gateway's new `alarm` message): a short
  WebAudio tone, or a flash; a browser's autoplay policy can leave the very first tone silent
  until the page has had a keypress or click.
- **Live:** the bell from the GUI and the TUI, audible and `-visualbell`, against VM/370 (the logo
  screen's WCC alarm) and MVS TK5 (VTAM's `IKT00405I SCREEN ERROR` rejection). **Offline only:**
  blink and intensify, from a synthetic trace replayed through the GUI — no host here sends either
  (measured 2026-11-17 by replaying every `packages/fixtures/traces/*.trace`). **Tests only:** the
  browser's bell; no audio exists under Xvfb, so the GUI witness proves the handler chose the
  right branch. `docs/live-testing.md`, *Blink, intensify and the bell, from the GUI and TUI —
  2026-11-17*, has the recordings, the pty-driven TUI runs and the offline pixel captures.
- **Parity rows `highlight-bold` and `bell`** re-read and updated: `highlight-bold` stays
  `partial` (intensify is drawn now; the gap is x3270's `highlightBold` resource, which has no
  equivalent flag here). `bell` moves from `missing` to `partial`, not `ours`: `-visualbell` is
  equivalent reach for x3270's `visualBell` resource, but there is still no scripted `Bell()`
  action and no `bellVolume` setting.
- **This finishes 15a part 2 of 3.** Part 1, ascii line ends (`Mode=ascii` converting line ends
  as x3270 does, in every front end), merged earlier today as `13e41b2`. Part 3, the keyboard
  semantics, is next: typeahead and keyboard lock (AID and editing keys acting while the keyboard
  is locked, where x3270 queues them), insert mode surviving an AID and Reset, x3270's erase-key
  rules, and `oerr-lock`.

**2026-11-17, EARLIER: PARITY TRIAGED, FOUR KEYS WITNESSED FROM THE GUI, THE ROADMAP WRITTEN**
(branch `parity-triage`). The gate is `parity gate: FAIL, 113 blocking`; 45 of 158 rows pass
(`docs/parity.md`'s header has the counts).
- **The user's triage (2026-11-17):** 17 mechanical skips, 7 declined skips and 3 deferrals
  accepted; script-port and script-cookie REJECTED as skips and deferred instead ("someday having
  GUI scripting may be useful"), and the 11 scripting rows that need a GUI scripting interface
  deferred with them. No other deferrals.
- **GUI live witnesses** for sysreq (by CLICKING the keypad button), dup, field-mark (VM and TK5)
  and reconnect (VM, with a control), through a recording relay: `docs/live-testing.md`, *The four
  keys and reconnect, from the GUI against VM/370 and TK5 — 2026-11-17*, which has the script.
  Still `ours` + unwitnessed: tls-verify, devname, bind-limit. The user has arranged access to a
  modern z/VM (not yet reached), which may witness all three.
- **The roadmap is README *Staging* item 15, milestones 15a-15h** (correctness; the rest of the
  GUI; code pages; the mouse; printing and traces; connection and TLS; display fidelity; keyboard
  extras), replacing the 2026-11-06 items 15-17; items 18-22 keep their numbers.
- **Merged to `main` and pushed earlier today:** `e48595f`, with Ctrl-Q quitting in the GUI and TUI
  (File -> Quit on Linux and Windows; Quit ends the TUI's Ctrl-K list; Ctrl-] kept) and the parity
  checker refusing an escaping citation on Windows (`eee3773`: `relative()` uses `\` there, so
  `startsWith('../')` never fired; windows-latest had failed both escape tests).
- **The environment was reset during the session:** `gh` lost its login (`~/.config/gh` gone),
  `scriv`/`uvx` are no longer installed (two real-scriv tests skip locally; CI runs them), and the
  Hercules hosts had to be restarted by the user. VM is slow to free a terminal between sessions:
  a back-to-back VM run may show only Hercules' banner and time out, and the next works.

**2026-11-17, EARLIER: TWO GUI FIXES FOUND BY THE CHECKLIST**, branch `gui-argv-and-quit`
(`git log --oneline df62e6f..gui-argv-and-quit`): the PACKAGED app no longer drops its first
argument (`userArgv` in `gui/src/electronSwitches.ts`, slicing at 1 unless `process.defaultApp`, and
dropping a macOS `-psn_` argument), and Ctrl-] quits only from our own windows (`quitChord.ts`, a
per-window `before-input-event` hook, no `globalShortcut`). Package smoke's golden launch now leads
with `-model`: the 0.1.4 deb fails it ("more than one host given"), the fixed build passes 4/4.

**2026-11-17, EARLIER: THE x3270 PARITY CHECKLIST, MERGED as `df62e6f`** (piece 2 of the
three-piece store plan below; commits from `8693176`, merged `--no-ff`;
spec `docs/superpowers/specs/2026-11-17-x3270-parity-checklist-design.md`, plan
`docs/superpowers/plans/2026-11-17-x3270-parity-checklist.md`, Tasks 0-14 done). `scripts/parity-extract.mjs`
reads the x3270 source tree as text only (never built: `make`/`configure` are never run on it, and
it is never a cwd) and writes a name inventory to `docs/parity/x3270-names.json`, as `--dir <tree>`,
`--tag <tag>` (downloads that GitHub tag's tarball) or `--upstream <committed.json>` (checks the
committed tag against x3270's newest tagged GA and, if it is current, that re-extracting it gives
exactly the committed file); exit 0 current/success, 1 newer GA found upstream (or its linkage
changed, or the committed file doesn't match its own tag), 2 usage error, 3 other error. Against x3270 **4.5ga6** that is **413 names**: 100 actions, 65 menu
items, 69 options, 134 resources, 24 toggles, 21 xactions. `scripts/parity.mjs` (`check` / `render`
/ `uncovered` / `gate`) checks the 158 hand-written rows of `docs/parity/checklist.yaml` against
that inventory and renders `docs/parity.md`: **8 ours, 37 partial, 84 missing, 3 proposed-deferred,
26 proposed-skipped, 0 deferred, 0 skipped.** `node scripts/parity.mjs gate` is currently **FAIL,
157 blocking** — from here that count is the store gate (*Store probe*/*the parity gate*,
`docs/releasing.md`). Tests: `packages/core/test/parityExtract.test.ts` and
`packages/core/test/parity.test.ts`. The latter checks the committed checklist (no problems, every
name covered, `docs/parity.md` exactly as rendered); the former checks that the committed
`x3270-names.json` is in canonical form (what `renderInventory` writes) with sorted, unique ids --
not that it is complete against a tree, which is `--upstream`'s weekly content check.
`.github/workflows/parity-upstream.yml` runs weekly but only from the default branch, so it does
nothing until this is merged. README now points at `docs/parity.md` from *What is not
implemented*'s opening paragraph; `docs/releasing.md`'s *Store probe* section gained a paragraph on
the gate and how to regenerate on a new GA.

**Next, in order:** (1) the user triages the 29 `proposed-*` rows (26 `proposed-skipped`, 3
`proposed-deferred`) area by area; (2) the user accepts or rejects the 7 `ours` rows whose only
evidence is `live: unwitnessed` — `reconnect`, `devname`, `bind-limit`, `tls-verify`, `sysreq`,
`dup`, `field-mark`; (3) whatever is still `missing`/`partial` after that is the store roadmap, now README
*Staging* item 15a-15h (written 2026-11-17, see the LATEST entry).

### FOUND BY THE CHECKLIST (1-2 FIXED SINCE, 3-13 OPEN)

Found while populating the checklist and confirmed by an independent reviewer, mostly with a
probe. Items 1-2 were fixed afterwards in `a5aa71e`; the rest are open.

1. ~~**GUI, HIGH:** the packaged app dropped its first argument (`main.ts` sliced argv at 2).~~
   **FIXED in `a5aa71e`** (`userArgv`, slicing at 1 unless `process.defaultApp`); package smoke's
   golden launch now leads with `-model`, which the 0.1.4 deb fails and the fix passes 4/4.
2. ~~**GUI, MEDIUM:** Ctrl-] was a system-wide `globalShortcut`.~~ **FIXED in `a5aa71e`**: a
   per-window `before-input-event` hook (`quitChord.ts`), probed to quit before the renderer acts.
3. **Core:** AID keys are sent while the keyboard is locked (`Session.sendAID` has no lock check;
   x3270 queues or drops them).
4. **Core:** editing and cursor keys change the screen while host-locked.
5. **Core:** insert mode survives an AID, a keyboard restore and Reset (x3270 resets it).
6. **Core:** Backspace nulls the cell instead of closing up the field; Delete and EraseEOF are
   no-ops on an unformatted screen.
7. ~~**Canvas:** blink and intensify are never drawn (`drawlist.ts:114-115` set them; `blit.ts`
   never reads them).~~ **FIXED on branch `blink-intensify-bell` (2026-11-17/18)**: `blit.ts` draws
   both in the GUI and the browser, as x3270 does -- blink hides the glyph for a 500 ms off phase
   (background and underline stay; `canvas/src/blinker.ts` owns the timer), and intensify
   overstrikes the glyph one source pixel right. The TUI already drew both, through SGR 5 and
   SGR 1. Witnessed OFFLINE only, from a synthetic trace replayed through the GUI (no host here
   sends either); `docs/live-testing.md`, *Blink, intensify and the bell, from the GUI and TUI —
   2026-11-17*.
8. ~~**GUI:** the host's alarm is never rung (core emits `'alarm'` at `session.ts:1221`; nothing
   listens).~~ **FIXED on branch `blink-intensify-bell` (2026-11-17/18)**: on core's `'alarm'`, the
   GUI beeps (`shell.beep()`), the browser plays a short WebAudio tone, and the TUI writes BEL;
   `-visualbell` (the same flag in all three) flashes instead. Live-witnessed from the GUI and the
   TUI on VM/370 (logo screen) and TK5 (VTAM rejection); the browser's bell is tests-only.
   `docs/live-testing.md`, *Blink, intensify and the bell, from the GUI and TUI — 2026-11-17*.
9. **Code page:** x3270 defaults to `bracket`, not cp037, so `[ ]` map differently at defaults;
   the canvas glyph path (`canvas/src/cg.ts:89`) is cp037-fixed.
10. ~~**Transfer:** `Mode=ascii` did no local CR/LF or `^Z` conversion.~~ **FIXED on branch
    `ascii-line-ends` (2026-11-17)**: `frontend/src/lineEnds.ts`, as x3270 converts; live round trips
    from the GUI on VM (CUT) and TSO (DFT), *docs/live-testing.md*.
11. **CLI:** `Wait` takes its timeout last (s3270 has it first; `Wait(10,Unlock)` is refused);
    Enter/Clear/PF/PA don't wait for unlock (s3270's `aidWait` defaults on); `Snap` prints the
    screen; `Ascii(r,c,rows,cols)` silently returns a wrong answer. README calls the CLI
    "s3270-compatible" in its status paragraph.
12. **GUI:** no About or Quit menu on Linux/Windows; `--help`/`--version` are rejected.
13. **GUI:** arg parsing accepts unknown models (`-model bogus`); the refusal comes later, from
    `buildSession` (`main.ts:812`).

**2026-11-13, PREVIOUS: NEXT IS THE x3270 PARITY CHECKLIST** (piece 2 of the store plan below; the
user will start it in a new session; brainstorm it first, no spec yet). Merged since the store probe,
all `--no-ff`, each with CI green on the branch and on `main`, and `main` is the only branch:
- `ae8724f`: the README audited claim by claim (history moved verbatim to `docs/readme-history.md`);
  x3270's BSD-3-Clause notice beside its five redistributed test traces
  (`packages/fixtures/x3270/LICENSE-x3270.md`); TLS no longer reports an unreachable host as a stalled
  handshake; the TUI keypad overlay shows every bound chord; a transfer that never started says
  `transfer did not start within 30s` and quotes the host (option A; option B, ending early on a fresh
  `READY`, needs the TK5 capture written up in `docs/live-testing.md`); CHANGELOG marks 0.1.2 not
  released.
- `4a940fe`: a browser receive has no Local file/Browse/Save; Start fetches and the browser downloads
  the file named by `defaultLocalName` (VM `fn ft fm` -> `fn.ft`; TSO quotes stripped, lowercased,
  literal: `'SYS1.PROCLIB(ASMHC)'` -> `sys1.proclib(asmhc)`). The GUI's receive dialog suggests the
  same name. LIVE-VERIFIED by the user 2026-11-13.
- `f533bff`: a send's `Exist` is Replace (default) or Append in every form (Keep never kept anything
  on a send: IND$FILE replaced the host file); every direction change resets `Exist` to its default,
  so a fresh receive still refuses to overwrite a local file; the browser hides `Exist` on a receive.
  The CLI keyword parser is unchanged.

Still open, small: three hang-shaped paths (the transfer-window load, `capturePage()`, a readable but
malformed trace); TLS words an unknown socket error differently from plaintext; the web transfer form
needs CSS (milestone B, item 15). GOCA is back on the roadmap after Programmed Symbols: the user has
found a GDDM-licensed host (details not yet given).

**2026-11-12, PREVIOUS: THE STORE PROBE IS MERGED to `main` `--no-ff` as `559ea78`** (tree identical
to the gated branch head `8b7f7ee`; CI on the merge, run 43161861526, green 6/6; branch deleted,
`main` is the only branch). Spec `docs/superpowers/specs/2026-11-11-store-probe-design.md` (read its *Amendment
2026-11-12*), plan `docs/superpowers/plans/2026-11-11-store-probe.md` (Tasks 0-8 done). Every CI run, tags included, builds and launches a confined
stand-in for each store and fails if it is not confined or fails package-smoke's two checks:
`macos-latest` builds Electron's MAS app (`--mac mas --universal -c.mac.identity=null`), signs a
copy ad hoc into the App Sandbox with three entitlements files (the application group in the main
one only); `windows-latest` builds an appx, signs it with a throwaway self-signed certificate and
the Windows SDK signtool, installs it, and launches it through its `tn3270-gui.exe` alias. Nothing
is uploaded. `docs/releasing.md`, *Store probe*, has the recipe, the confinement proofs, the cost
(the probe adds 34 s on macOS and 25 s on Windows, plus 16 s of appx build), the four spike runs,
the four mutation runs with their FAIL lines, and **the rule: a feature that touches files outside
the app's data, starts other processes, or opens a new kind of network connection adds a probe
check, and its PR names the entitlement or capability.** The identity values (`TN3270.Probe`,
`CN=TN3270 Store Probe`) are placeholders; the Team ID `H68TN685J4` is public.

- **The user's decisions (2026-11-11):** both stores, the Mac App Store and the Microsoft Store
  (MSIX; the unsigned NSIS `.exe` stays a GitHub release artifact). Nothing goes into either before
  feature parity with x3270; the 026 punch is optional for parity.
- **The three-piece store plan:**
  1. **the probe: DONE** (merged `559ea78`);
  2. **the parity checklist: BUILT** (branch `parity-checklist`; spec
     `docs/superpowers/specs/2026-11-17-x3270-parity-checklist-design.md`). Each x3270 feature is a
     row in `docs/parity/checklist.yaml`, rendered to `docs/parity.md`, and
     `node scripts/parity.mjs gate` is the store gate; see START HERE for its state and the triage
     that comes next;
  3. **submission: at parity.** Name reservation, the real identities, the `mas` target's
     certificates and provisioning profile, listings. The tag run builds the store packages and
     the user uploads them by hand; the stores get a chosen subset of the GitHub releases, not
     every version. Its own spec, written when parity is near.
- **Also in that merge.** `fc5e988`: the GUI's replay and screenshot seams (`TN3270_GUI_REPLAY`,
  `TN3270_GUI_SHOT`) exit 1 with one stderr line on a file error instead of hanging (the spike's
  sandboxed EPERM sat until killed). `packages/gui/scripts/seam-errors.mjs` is the harness for it:
  a missing, directory and chmod-000 trace and an unwritable shot path, each a non-zero exit within
  10 s with the line. `9f5a4e9` runs it in CI, and a `workflow.test.ts` test now derives the
  harness loop's list from `packages/gui/scripts/`, so a new harness can't be left out of CI
  again. `44284b8`: package-smoke and the probe no longer idle ~2 minutes at exit (a race's losing
  timer kept Node alive); package-smoke's step went from 121/127 s to 8/16 s.
- **STILL OPEN: two of the three hang shapes found in `fc5e988`'s review.** Each would sit until a
  harness kills it, not fail fast: the transfer window's load (`tw.loadFile('transfer.html')` in
  `openTransferWindow`) and `capturePage()` in `maybeCapture` (awaited before the seam's `try`).
  Neither has been witnessed hanging; both need a fault no ordinary build produces. The third, a
  trace that is readable but malformed, is FIXED (2026-11-30): it hung 10 s+ on an unhandled
  rejection, and now exits 1 in ~0.5 s with `replay: cannot parse <path>: ...`, pinned by
  `seam-errors.mjs`'s `replay-malformed` case (5/5).

**2026-11-11, PREVIOUS: macOS CODE SIGNING IS PROVEN; WINDOWS CI SIGNING IS DROPPED. Branch
`signing`, pushed; MERGED 2026-11-11 as `db5a93d`.** Spec `docs/superpowers/specs/2026-11-10-code-signing-design.md`
(with its *Amendment 2026-11-11*), plan `docs/superpowers/plans/2026-11-10-code-signing.md`. A `v*`
tag run, or a `workflow_dispatch` with `sign` ticked, signs on `macos-latest` only, in the GitHub
environment `signing`: the mac app gets a Developer ID and is notarized and stapled. Signed CI run
42959265358 (2026-11-11) signed, notarized, stapled, verified and launched it, and its captures
are the signed mac fixtures (`07a64aa`). **Windows is not signed in CI:** Azure Artifact Signing
was dropped (no Azure subscription; the owner decided against Azure). `package.yml` has no
`azure/login`, no `AZURE_*` variable and no `id-token: write` in the package job;
`windows-latest` carries `verify: unsigned` and checks its installer and installed exes are
unsigned on **every** run, tags included. Windows is planned to ship signed through the
**Microsoft Store as an MSIX** (Microsoft signs it), a later, separately designed project; the
unsigned NSIS `.exe` stays a GitHub release artifact. `signing.cjs`'s win32 branch and the
verifier's Windows `signed` mode are kept, unit-tested, unused. `packages/gui/signing.cjs`
(`TN3270_SIGN=1`) refuses to start with any mac credential missing. `scripts/verify-signatures.mjs`
runs on every run: on mac, `--expect signed` on a tag or signing dispatch and `--expect unsigned`
otherwise (from the ref and input, never `matrix.sign`); on Windows, always `--expect unsigned`.
`scripts/release-notes.mjs`'s header says the mac app is signed (notarized, stapled; dmg unsigned
by design), the Windows installer is unsigned (SmartScreen: *More info* → *Run anyway*) and Linux
is unsigned; `packages/core/test/releaseNotes.test.ts` requires that wording. Measured: `environment: ''`
creates no deployment (run 42947618085), and a missing `APPLE_API_ISSUER` fails the mac build at
config time (run 43060308089). **Owed:** the merge, which removes the environment's temporary
`signing` branch rule (Task 10); then the Store/MSIX design. The Developer ID certificate expires
2027-12-11 (`docs/releasing.md`, *Rotation*).

**2026-11-09, PREVIOUS: THE GITHUB RELEASE AND THE CHANGELOG ARE BUILT, on branch `gh-release`, not
yet merged.** Spec `docs/superpowers/specs/2026-11-09-github-release-and-changelog-design.md`, plan
`docs/superpowers/plans/2026-11-09-github-release-and-changelog.md` (6 tasks). A tag run's new
`github-release` job, after `publish` and covered by its approval, creates the GitHub release with
the seven native installers, `SHA256SUMS` and notes (`scripts/release-notes.mjs`, unit-tested in
`packages/core/test/releaseNotes.test.ts`); `release-check` now also refuses a wrong installer set
and a version with no `CHANGELOG.md` entry or uncollected fragments. **The habit from now on**: a
scriv fragment (`uvx scriv create`, in `changelog.d/`) with each functional change, collected at
release (`uvx scriv collect --version X.Y.Z`); `docs/releasing.md` has the procedure. **Proof
owed: release 0.1.4** -- the release exists, its assets match the run's artifacts byte for byte,
`SHA256SUMS` verifies, and its notes hold the scriv entry and the commits since v0.1.3. **DONE
2026-11-10: 0.1.4 released, all of that verified** (`docs/releasing.md`, *Release history*; the
read-back deadline went from 2 to 10 minutes after npm took ~3 to show three packages). Next:
README *Remaining* item 15.

**2026-11-09, LATER: 0.1.3 IS PUBLISHED BY THE TAG WORKFLOW** -- trusted publishing proven: OIDC,
provenance attested, registry read back (`docs/releasing.md`, *Release history*; 0.1.2 was skipped,
also recorded there). Owed by the user: "Require two-factor authentication and disallow tokens" on
each package, once they decide whether to keep the manual Fallback. Next: the publish workflow
also cutting a GitHub release with the native installers (since built: see above), then README *Remaining*
item 15.

**2026-11-09: npm trusted publishing is BUILT, on branch `trusted-publish`, not yet merged.**
Spec and plan: `docs/superpowers/specs/2026-11-09-npm-trusted-publishing-design.md`,
`docs/superpowers/plans/2026-11-09-npm-trusted-publishing.md` (6 tasks, all 6 done as code).
`.github/workflows/package.yml` now publishes all eight `@tn3270/*` tarballs on a pushed
`vX.Y.Z` tag, over OIDC, after one approval in the GitHub environment `npm` — see
`docs/releasing.md` for the new procedure, the *Fallback*, and why a dev-box-packed tarball can
never substitute for CI's own artifact in recovery. **Proof owed before this is done: release
0.1.2**, tagged and approved by the user, with the registry read back against that tag's CI
tarballs. Merging `trusted-publish` and cutting 0.1.2 are the user's calls. Then item 15, the
rest of the GUI.

**2026-11-09: 0.1.1 IS PUBLISHED** (all eight packages, from CI run 42563103808, byte-identical;
`0.0.0-stage` deprecated). See `docs/releasing.md` *Release history*, including why the first
attempt published nothing.

**2026-11-08: branch `connect-retry` (not yet merged) fixes the defect the user hit on the first
npm release (0.1.0): with TLS left ticked against a Hercules host, the GUI said `Untick TLS in
the Connect dialog: ...` after the dialog had already closed, with no way back to it short of
quitting.** Specs: `docs/superpowers/specs/2026-11-08-connect-dialog-retry-design.md` (the GUI's
Connect dialog) and `docs/superpowers/specs/2026-11-08-tui-connect-prompt-design.md` (the TUI's
counterpart, a no-host prompt instead of a usage error); plan:
`docs/superpowers/plans/2026-11-08-connect-retry-and-tui-prompt.md` (15 tasks; Task 14 was this
documentation pass, now done; Task 15, the whole-branch gate, then pushing the branch and letting
CI run on it, is the remaining step). New coverage: `packages/gui/scripts/connect.mjs` (7 cases,
including the retry and going live), `packages/tui/scripts/pty-smoke.py --prompt`, and CI now
runs all three `pty-smoke.py` modes (default, `--oversize-auto`, `--prompt`) on both
`ubuntu-latest` and the Node-floor `ubuntu-latest-node20.19` job
(`.github/workflows/package.yml`). See the README's *Installing*, *Using the TUI* and *Connecting
over TLS* sections, and `packages/gui/README.md` / `packages/tui/README.md`.

**LIVE-VERIFIED 2026-11-09** against VM (:3270), MVS (:3271) and `pubvm.org:623`, in both front ends:
TLS failure worded for the dialog / the prompt at 10 s, the plaintext retry connecting in the SAME
dialog or prompt run, each host's first screen drawn (`docs/live-testing.md`, *Connect dialog retry
and the TUI prompt*). Also on the branch since: a 30 s plaintext connect deadline
(`CONNECT_TIMEOUT_MS`), and socket-level failures with TLS on worded as connect failures.

**STILL OWED, LIVE, BY THE USER:** on macOS, that `Cmd-V` pastes into the Connect dialog's Host
field on a retry (a risk found by code review, fixed by `goLive`/`live` in gui/src/main.ts; no
harness here can drive a real macOS paste). And, whenever a host that really negotiates TN3270E is
available, an `N:` host through a dialog retry (unit-tested only: no host here offers TN3270E).

**2026-11-08: the packaging live checks are DONE (the user): macOS runs once permitted; Linux
arm64 `.deb`, Linux x64 AppImage and Windows 11 just run. TLS verified by the user against
`pubvm.org:623` (real Let's Encrypt chain; plaintext on 23); it does NOT offer TN3270E. See
`docs/live-testing.md`, the 2026-11-08 section. Item 14: the icon and the first `npm publish` (0.1.0, from CI run 42504570737) are done too; left is npm trusted publishing from GitHub Actions (built 2026-11-09 on branch `trusted-publish`).**

**2026-11-06: the user merged `packaging` into `main` (`--no-ff`, `5669a3a`), pushed; the branch is
deleted locally and on GitHub; `main` is the only branch.** Gate on the merge commit: `npm ci`,
build, typecheck exit 0, 3113 tests in 132 files; CI run 42289622138 on `main` passed on all five
runners. The merge tree is byte-identical to the branch tip CI run 6 tested.

### NEXT: THE ROADMAP, AGREED 2026-11-06

Recorded in full in the README, *Remaining* items 14-22. In order: (14) close out packaging (live
checks, icon and 0.1.0 publish DONE 2026-11-08; npm trusted publishing from GitHub Actions
PROVEN by release 0.1.3 (2026-11-09; 0.1.2 skipped); a GitHub release with the installers and a
scriv changelog PROVEN by release 0.1.4 (2026-11-10); macOS code signing PROVEN on branch `signing`
(2026-11-11, run 42959265358; Windows CI signing dropped, Store MSIX planned), merge owed); (15) the rest of the GUI (`File` →
`Connect…`, preferences, light/dark, fonts); (16) code pages (only `cp037` exists); (17)
click-to-place-cursor, then the light pen; (18) text printing (SCS / LU3, checked against
`pr3287`); (19) Programmed Symbols, tested with our own `gif2ps` converter; (20) printer graphics
through PS, if GDDM's device docs confirm it; (21) GOCA, unverifiable until a GDDM host exists;
(22) stretch goals: the super-terminal and 5250.

**Two findings that shaped it:**
- **VMGIF needs GDDM at run time** (measured from `~/vmgif/VMGIF.MODULE.T1`: GDDM's application
  stub `ADMASLV 91067 V2R3.0` is linked in, the loader table resolves `FSINN`/`GSWIN`/`GSSEG` and
  `ADM*` entries to it, and its messages assume GDDM). Without a GDDM host it is a behavioural
  reference and a palette (`TONETABL`), not something to run. Hence `gif2ps`: PS support is tested
  from generated data streams with no mainframe at all.
- **The PS capacity of a 3279 must be read from GA23-0059 before item 19 is planned** (number of
  loadable sets, symbols per set, cell size per model, colour-plane format), since it caps how many
  unique cells an image can use.

The rest of this section is the branch's state as of the merge, kept for its detail.

**(Historical) Branch `packaging`, on top of `main` at the commit the previous entry below calls
`17129ce` (oversize and model switching, merged).**

### WHAT IS DONE

- **npm packages**, lockstep version `0.1.0`, under the `@tn3270` org, **not yet published**:
  `@tn3270/cli` (bin `tn3270-cli`), `@tn3270/tui` (bin `tn3270`), `@tn3270/web` (bin `tn3270-web`),
  `@tn3270/gui` (bin `tn3270-gui`), plus the library packages `core`, `frontend`, `canvas`,
  `node-files` (internal, no stable API, published only because the front ends depend on them).
  Every manifest has `"engines": {"node": ">=20.19"}` (">=22" in 0.1.0) and `publishConfig.access: public`, checked by
  `packages/core/test/manifests.test.ts`.
- **`tn3270-gui`** (`packages/gui/bin/tn3270-gui.mjs`) runs the esbuild bundle
  (`packages/gui/app/`, built by `npm run bundle:gui`) under the Electron npm installed beside it
  (pinned `44.10.2`). It forwards SIGINT/SIGTERM/SIGHUP to Electron and kills Electron if it exits
  first — the point being Electron's own `electron/cli.js` does neither, which is what orphaned
  the real binary to PID 1 under a harness's SIGKILL before (`scripts/xvfb.mjs`; memory note
  *Electron harness leaks look like regressions*). It does **not** add `--no-sandbox`: on this dev
  box (Rocky 9) the sandbox runs fine without it, and forcing it on would weaken every system that
  does not need the workaround. Where Chromium's sandbox cannot start, it prints both remedies
  (`chown`/`chmod` on `chrome-sandbox`, or `--no-sandbox`).
- **Native artifacts** via electron-builder (`packages/gui/electron-builder.cjs`), **unsigned in
  this milestone** (`identity: null`, `CSC_IDENTITY_AUTO_DISCOVERY: false` in CI; since branch
  `signing`, still the config for every local build, every Windows and Linux build, and every mac
  CI run except a tag or a signing dispatch, see START HERE): macOS universal
  `.dmg` + `.zip`; Linux x64 and arm64 AppImage + `.deb` (package `tn3270-gui`, executable
  `tn3270-gui`, under `/opt/TN3270`); Windows x64 NSIS installer (per-user, chosen directory).
  Artifact names `TN3270-<version>-<os>-<arch>.<ext>`. Our own icon since 2026-11-08
  (`packages/gui/resources/`; see the README's *Installing*).
- **The Connect dialog**: a double-click or no-host launch opens it (host, model — default
  `3278-2-E` — and a TLS checkbox, on by default). **As of branch `connect-retry` (2026-11-08,
  see START HERE above) the dialog stays open until a connect succeeds**: a failure is shown on
  the dialog's own error line, never the terminal window, and the next press of Connect retries
  the SAME session with whatever changed. Quit, Escape and closing the dialog quit the app until
  a connect has succeeded. Once connected the dialog closes and is not used again this run —
  `File` → `Connect…` for a session already running is still a later milestone (item 15).
  Command-line launches are unchanged.
- **Build/verify scripts** (root `package.json`): `build`, `typecheck`, `bundle:gui`, `pack:npm`
  (refuses a stale `dist`, an orphaned compiled file with no source, or an unverified gui bundle —
  `scripts/pack.mjs`), `smoke` (`scripts/install-smoke.mjs`: installs the tarballs into a fresh
  `-g --prefix` and runs each executable **by name through PATH**, 5 checks), `package:gui`
  (electron-builder for the host OS, e.g. `-- --linux --x64`), `smoke:package`
  (`scripts/package-smoke.mjs`: launches the packaged app on its own OS — a golden-screenshot
  replay and a no-host dialog connect to a throwaway telnet server — per native route, e.g. 2
  routes × 2 checks = 4 on Linux), `package` (build + package:gui + pack:npm + smoke + smoke:package),
  `version:set` (`scripts/set-version.mjs`, lockstep bump, all-or-nothing).
- **CI**: `.github/workflows/package.yml`, five runners — `ubuntu-latest`, `ubuntu-24.04-arm`,
  `macos-latest`, `macos-26-intel`, `windows-latest` — each running build, typecheck, test, the six
  GUI harnesses on both `dist/` and the bundle (`ubuntu-latest` only), `pack:npm`, `smoke`,
  `package:gui`, `smoke:package`, uploading `npm-tarballs` (from `ubuntu-latest` only) and
  `gui-<os>` (from every runner but `macos-26-intel`, which builds the same universal mac app
  `macos-latest` already uploads).

**CI run 1** found only test/checkout problems (CRLF line endings, timing assumptions, path
separators) — fixed in the commits leading up to this one (`a9a37b0`, `84e5d3d`, `59c3261`).

**CI runs 2-5** each failed only on things the runners newly exposed, all fixed: `macos-26-intel`'s
display is Retina with a colour profile (capture 1440x700, greens shifted), and Chromium on macOS
ignores `--force-device-scale-factor` (run 4: byte-identical capture with it), so the smokes accept
the golden at an exact integer scale with a one-to-one colour remap (`scaledMatch` in
`scripts/smoke-lib.mjs`); `pack:npm` packed a complete bundle of old code (now `bundleStaleness`);
the bundle-staleness file list lacked `connect.html`; one CPU-bound test sweep hit vitest's 5 s
default on the slow Intel runner (now 30 s).

**CI run 6 (42283731516, commit `b279d89`): ALL FIVE RUNNERS GREEN, 2026-11-06.** Every runner:
build, typecheck, 3110 tests, install smoke 5/5, package smoke. Per runner:

| runner | install smoke | package smoke |
|---|---|---|
| ubuntu-latest (x64) | 5/5, exact golden hash | AppImage + `.deb`, 4/4, exact hash; plus all six GUI harnesses on `dist/` and the bundle |
| ubuntu-24.04-arm | 5/5, exact hash | AppImage + `.deb`, 4/4, exact hash |
| macos-latest (arm64) | 5/5, exact hash | universal app, arm64 slice, 2/2, exact hash (x64 slice left to the Intel job: `TN3270_PACKAGE_SMOKE_X64=native`) |
| macos-26-intel | 5/5, golden at exactly 2x | universal app, x86_64 slice run natively, 2/2, golden at exactly 2x |
| windows-latest | 5/5, exact hash | NSIS silent install, 2/2, exact hash |

The CI-built universal `TN3270.app` has `LSMinimumSystemVersion` **13.0** (measured from the
`gui-macos-latest` artifact's `Info.plist`), matching Electron 44's stated "Ventura and up".

**OPEN, found while measuring:** Linux at a forced scale factor 2 (`--force-device-scale-factor=2`
on the dev box) draws blended glyph edges (green at exactly 75%: bilinear filtering), where Retina
macOS draws a clean pixel-doubled upscale. CI does not see it (Linux runs at scale 1, exact
hash). A HiDPI Linux user may get slightly soft text; not yet investigated.

### MEASURED LOCALLY ON LINUX x64, 2026-11-06

| check | result |
|---|---|
| `npm run smoke` (install-smoke) | 5/5 |
| GUI harnesses, `dist/` and the bundle (`TN3270_GUI_MAIN=app`) | identical on both: `shot` 2/2, `keys` 25 chords/23 actions/2 popups, `clicks` 9 buttons, `select` 4/4, `transfer` 10/10, `connect` 5/5 |
| `npm run smoke:package` (AppImage + `.deb`) | 4/4 (golden screenshot + dialog connect, each route) |
| First CI run | `ubuntu-24.04-arm` fully green |

### FIXED ON THIS BRANCH, WORTH CARRYING FORWARD

- Electron `44.3.0` → `44.10.2`, clearing four Electron and eight `undici` advisories.
- electron-builder was collecting `node_modules` into the app (291 MB of it, measured) because the
  bundle has none but the collector walks up to the project and workspace root; fixed with
  `beforeBuild: async () => false`.
- A missing static asset crashed the whole web gateway process; it is now a 500 for that one
  request (`7c3171f`).
- A refused plaintext connect used to be described as a TLS failure; `describeConnectError` now
  tells them apart (`main.ts`).
- An installed app missing its glyph atlas told users to rebuild `canvas`, which is wrong for an
    npm install; it now says reinstall.
- A startup failure under the shot seam used to hang the harness instead of exiting.
- `tui`/`web` used to exit 0 silently through npm's bin symlinks, because the entry point never
  checked whether it was the one invoked (`isMain`, `node-files`).
- `web` had no shebang on its bin.
- `web` served files by monorepo-relative paths, which breaks once installed standalone.
- `.gitattributes` was added, forcing LF on every OS, after a Windows checkout's CRLF broke tests.

### STILL OWED — NONE OF THIS CAN BE DONE FROM THIS SANDBOX

**2026-11-08: the first four items below are answered by the user** — macOS runs once permitted
(Gatekeeper, not a refusal); the Linux arm64 `.deb`, the Linux x64 AppImage and Windows 11 all just
run. The Mac is Apple Silicon (via *Open Anyway*). Every launch used the Connect dialog; the
Linux ones were started from a shell (no desktop environment on either box), so a Linux desktop
double-click is the only launch path not exercised. Only the registry install remains open. The list is kept as written.

- **macOS by hand**: launch the `.dmg`/`.zip` on a real Mac. Gatekeeper's path (System Settings →
  Privacy & Security → *Open Anyway*, or `xattr -dr com.apple.quarantine`) is written up in
  `docs/releasing.md` and the README but untested here. (Since branch `signing`, that path is
  for unsigned mac CI artifacts only: release mac apps are signed and notarized. A signed release
  dmg and zip on a real Mac is a new hand check, owed after the first signed release. The Windows
  release exe stays unsigned: SmartScreen's *More info → Run anyway*.) Whether a fully unsigned `arm64` build
  launches on Apple Silicon **at all** is open — `identity: null` means no signature was applied,
  not that one was applied ad-hoc, and nobody has tried the launch yet.
- **The Windows NSIS installer**, on the user's own Windows machine — CI's `windows-latest` job
  exercises the silent install (`/S /D=`) and launch, but a real interactive install/launch is a
  different thing and has not been done.
- **The Linux arm64 AppImage and `.deb`**, on real arm64 hardware (a Raspberry Pi) — CI's
  `ubuntu-24.04-arm` runner is a cloud VM, not the hardware a user would actually run this on.
- **The Connect dialog, by an actual double-click**, on each OS above — every automated check
  drives it through a seam (`TN3270_GUI_CONNECT`, Chromium `sendInputEvent`) or a replay, never a
  real click on a real double-clicked icon.
- ~~**`npm install -g @tn3270/<pkg>` from the real registry**~~ — DONE 2026-11-08: 0.1.0 is
  published, and the user installed `@tn3270/tui` and `@tn3270/gui` from the registry (locally, with
  `npx`) on Node 20.19.2; both ran.

**Merging `packaging` into `main` is the user's call, not a step in this plan.**

### NEXT

The live items above, run by the user on real hardware; then, when the user is ready, either
merge or defer `packaging` and move to whatever roadmap item follows it.

## OVERSIZE AND MODEL SWITCHING — MERGED TO `main` AS `17129ce`, KEPT FOR ITS DETAIL

This section is history: it describes the branch `packaging` branched from, before packaging
existed. For where the tree stands today, see *START HERE* at the top of this file.

**2026-11-05: MERGED.** The user approved after their live passes, and `oversize` was merged
`--no-ff` into `main` as `17129ce` (48 commits; gate re-run on the merge commit: build and
typecheck 0, 2960 tests in 119 files). The local `oversize` and `typecheck-tests` branches are
deleted; `origin/oversize` still exists on GitHub until the user removes it. The text below is
the branch's state as of the merge. **Before the merge:** branch `oversize`. It branches from `main` at `bb097af`
(still `main`'s tip) and merged `typecheck-tests` in (`1c7d412`), so merging `oversize` brings
the typechecked tests too. Spec: `docs/superpowers/specs/2026-11-04-oversize-and-model-switching-design.md`.
Plan: `docs/superpowers/plans/2026-11-04-oversize-and-model-switching.md`, 15 tasks in two steps.
**All 15 tasks are done.** Step 1 (Tasks 1-10) is described further down. Step 2 (Tasks 11-15) is
the commits `65bec0f..HEAD`.

### WHAT STEP 2 SHIPPED: CHANGING MODEL AND OVERSIZE WHILE RUNNING, APPLIED AT THE NEXT CONNECT

- **core:** `setGeometry` is refused while connected AND while a connect is in flight. New:
  `isConnecting()`, and a `connectSettled` event, which fires when an attempt ends either way (a
  failed attempt emits nothing else).
- **CLI:** `Set(model,X)`, `Set(oversize,Y)`, or both as one call, `Set(model,X,oversize,Y)`
  (`1d2708a`, `1a4713e`). The model and oversize are validated TOGETHER, so some destinations can
  only be reached in one call. It is refused while connected, while connecting, with
  `--terminal-type`, and for `Set(oversize,auto)` (no window).
- **frontend:** `geometryMenu` (`Alt-M`, matched on `e.code`), the eighth kind the front end owns.
  `applyAction` throws on it (`ab1aa39`). `geometryChoice.ts` holds the one rule shared by the GUI
  menu and the web picker: **a model choice wins**. If the current oversize refuses the new model,
  the model is applied with oversize None, and a notice says so truthfully.
- **GUI:** a Model menu (`111d02b`, `4bb724f`) with the eight models and their sizes, then
  Oversize None, Auto, and the startup `-oversize` size. Every item is disabled while connected or
  connecting, and the items are mutated by id rather than rebuilt. `--terminal-type` gets no Model
  menu. `Alt-M` pops the submenu up over the main window from any window, including through the
  Electron funnel from the keypad and keyboard windows.
- **Web gateway:** an `Alt-M` picker overlay (`0d11d22`, `eabe45b`). Its choices come from the
  gateway (`geometryChoices`), and a pick goes back as `setGeometry`. `Escape` and `Alt-M` close
  it; the arrow keys move focus and apply nothing; a pick is a click, or `Enter`/`Space`. Opening
  it closes the keypad, keyboard and transfer form. "Picked, never typed" is a rule about the
  page, NOT a security boundary.
- **TUI:** unchanged on purpose. It changes size by being resized and then reconnected, and its
  model only by `-model`.

**A PRE-EXISTING LEAK, FOUND AND FIXED IN STEP 2 (`eabe45b`): A SECOND `hello` ON ONE SOCKET.** It
used to build a second session and orphan the first, which stayed attached forever, holding a host
connection and a `--max-sessions` slot. So one page repeating `hello` could use up the gateway.
Measured: two registry entries, the first keeping every listener after the socket closed. Now a
second `hello` gets an `error` and changes nothing. It is older than the picker; the picker's
review is what found it.

**A SECOND PRE-EXISTING LEAK, FOUND AND FIXED IN THE FINAL REVIEW: `reconnect()` DURING A FIRST
CONNECT STILL IN FLIGHT.** `reconnect()`'s guard was `this.conn !== undefined || this.reconnecting`,
which missed a FIRST `connect()` that had not yet resolved: `connectNow` records `this.target`
before its own first await, so a session still dialling already looked, from `reconnect()`, like
one with somewhere to go back to. Pressing Enter/Clear (`frontend/src/actions.ts`
`reconnectInstead`) while that first connect hung (a plaintext host against TLS-by-default hangs
rather than refusing) opened a SECOND socket without closing the first — measured: two sockets
dialled, both eventually resolved, `close()` called zero times, an LU leaked on the host per
impatient keypress. Fixed by routing the guard through `isConnecting()` (`session.ts`
`reconnect()`), which already covers both halves (`connecting` for a first connect, `reconnecting`
for a second), and by giving the in-flight refusal its own truthful message, `Reconnect(): a
connection attempt is already in progress`, instead of reusing `Already connected`.

### THE FINAL GATE, MEASURED 2026-11-05 ON `eabe45b`

| check | result | Electron after |
|---|---|---|
| `npm run build` | exit 0 | 0 |
| `npm run typecheck` | exit 0 | 0 |
| `npm test` | **2932 tests in 119 files**, all pass | 0 |
| `pty-smoke.py` | 12 PASS / 0 FAIL | 0 |
| `pty-smoke.py --oversize-auto` | 7 PASS / 0 FAIL | 0 |
| `browser-clicks.mjs` | 9 buttons, 9 actions; **19/19** checks, incl. the new `picker` | 0 |
| `browser-keys.mjs` | **14 chords**, 10 actions; negatives Ctrl+K, **Alt+M**, Ctrl+Z, F13 | 0 |
| `browser-shot.mjs` | 1/1 | 0 |
| `browser-lan-copy.mjs` | 2/2, **after** `npx tsc --build --force` (below) | 0 |
| GUI `keys.mjs` | **25 chords, 23 actions, 2 Model menu popups**; negatives Ctrl+Z, F13 | 0 |
| GUI `clicks.mjs` | 9 buttons, 10 actions | 1, then 0 by the next check (a slow exit, not a leak) |
| GUI `select.mjs` | 4/4 | 0 |
| GUI `shot.mjs` | 2/2 goldens | 0 |
| GUI `transfer.mjs` | 10/10 | 0 |

**`browser-lan-copy.mjs` REFUSED a stale `dist` again** (`packages/core/dist is OLDER than
packages/core/src`) right after a clean `npm run build` with a clean tree:
`core/src/session.ts` was 75 s newer than `core/dist`, and `tsc --build` saw nothing to do. Root
`npx tsc --build --force` fails (there is no root `tsconfig.json`), so I ran
`npx tsc --build --force packages/<each>`, after which it passed 2/2. This is the third time; see
the concerns below.

### LIVE RESULTS, AND WHAT IS OWED (`docs/live-testing.md`, *OWED: oversize live pass*)

- **VM/370 (VM/CE) honours 160x62, 2026-11-04, by the user:** with `-oversize 160x62`, MECAFF's
  `EE` switches the screen to 160x62, and leaving it returns to 80x24. VM takes the size from our
  Query Reply. **EE's status line is correct (user, 2026-11-05)**, so 14-bit addressing works end
  to end: the bottom rows of a 62x160 screen are reachable only by 14-bit addresses. 80x50 (4000
  cells, 12-bit) is also correct, so both sides of the 4096-cell boundary are witnessed live.
- **Owed from step 1:** TK5 TSO; a modern z/VM or z/OS host
  (BIND size code 0x03); (all web oversize checks are done: a FIXED 160x62 through the gateway works in Firefox
  and Safari on a Mac, and `-oversize auto` through the gateway brought EE up about 180 columns
  wide under VM, and a resize applies at the next reconnect; user, 2026-11-05.)
- **Step 2:** the web picker is DONE live (user, 2026-11-05: Alt-M opens it, Disconnect works,
  a model change is accepted, and the `-E` reset notice appears; an earlier "all greyed out" was a
  stale cached page, and every asset is now served `Cache-Control: no-cache`). **Still owed:** the
  GUI Model menu on a real desktop, on Linux and on macOS (radio rendering, disabled items while
  connected, where the `Alt-M` popup appears and whether `Escape` dismisses it, a model choice then
  a reconnect actually renegotiating); the CLI's `Set(model,3278-4-E)` + `Reconnect()` against VM, expecting 43x80 from
  its Erase/Write Alternate.

### CONCERNS CARRIED FORWARD

- **The GUI menu popup under Xvfb cannot show what a real keystroke does while it is open.**
  `keys.mjs` delivers chords through `sendInputEvent`, past the menu's X keyboard grab, so it
  proves that the popup is called and that the main process survives, not how the open menu
  behaves. Only a desktop run (live item 5) can show that.
- **macOS is untested for the Model menu**: radio rendering, the disabled items, `Option-M`, and
  the popup position.
- **`forwardKeys` still forwards every kind unfiltered** from the child windows. `geometryMenu`
  needed its own arm in `main.ts`'s funnel, as `requestCopy` and `copy` did before it, and
  `keys.mjs` has a `kbd:Alt+M` with a liveness probe that was measured red without that arm. Each
  new kind the front end owns needs its own funnel arm, or it freezes the main process. The gap
  is still open (see the memory note *forwardKeys forwards any kind*).
- **The stale-`dist` refusal fires after timestamp-only changes**, three times now. It is correct
  to refuse, but its suggested remedy (`npx tsc --build --force packages/core`) is the one that
  works. A root `--force` does not (no root `tsconfig.json`).

### NEXT

**MERGED (`17129ce`).** Next: roadmap item (c), **packaging** for macOS, Linux and Windows
(README *Remaining*, item 13). The owed live items above (MVS, a modern host, the GUI menu on a
real desktop, CLI `Set()` against VM) can be run against `main` whenever the user has the hosts.

## STEP 1 OF BRANCH `oversize` (2026-11-04), KEPT FOR ITS DETAIL

**Tasks 1-10 (step 1) were done on 2026-11-04.** The plan said to stop there and report to the
user before step 2, because step 1 could ship alone and its live pass could happen at once.

### WHAT STEP 1 SHIPPED, BY LAYER

`-oversize <cols>x<rows>|auto|none`, x3270's flag and x3270's order (**columns first**: `160x62`
is 62 rows by 160 columns). The README's *Oversize* section is the user-facing description.

- **core:** `geometry.ts`'s `resolveGeometry` turns a model plus an oversize into a terminal type
  and two sizes. Any oversize is `IBM-DYNAMIC` and needs an `-E` model. It is refused with
  `--terminal-type`, below the model, or over 16383 cells. `auto` falls back to the model with a
  notice (no size known, a window smaller than the model, too wide), and is cut to fewer rows at
  the 14-bit limit. `Session` resolves at EVERY connect and reconnect, never in between, and keeps
  what it resolved (`resolvedGeometry`). On the wire: TN3270E device type `IBM-DYNAMIC`, the oversize in
  the Query Reply's Usable Area and Implicit Partition, 14-bit addressing, `-bind-limit` bounded by
  the oversize, BIND size code 0x03 giving the oversize, and UNBIND back to it.
- **frontend:** one `-oversize` parser for every front end (`oversizeFlag.ts`); `defaultSession`
  takes a geometry setting.
- **CLI:** `-oversize <cols>x<rows>`. `auto` is refused at startup (no window), and so is every
  other combination `resolveGeometry` would refuse at connect.
- **TUI:** `auto` measures the terminal less the status row (`measureTerminal`). A resize
  mid-session says `window now fits R rows by C columns; applies at the next reconnect` (or that
  the model applies), compared against what the last connect RESOLVED, not the BIND-mutable
  screen. Notices go to stderr after quit, so they survive the alternate screen.
- **GUI:** `auto` measures the display's work area at the window's own scale (`measure.ts`,
  `measureDisplay`; `fit()` and `auto` share `windowScale`). Notices go to stderr.
- **Web gateway:** `auto` measures each browser's viewport at scale 1, less the OIA row
  (`viewport.ts`). The page sends CSS pixels in `hello` and in a `viewport` message on resize,
  and a reattach replaces it. Notices go to stderr, prefixed with 8 characters of the session id.
  An unknown `-model` is a usage error.
- **`e-server.py --query`:** sends a Read Partition (Query), for the s3270 comparison below.
- **`pty-smoke.py --oversize-auto`** (`dc4b1af`): the TUI's `auto` in a real pty, below.

### THE STEP-1 GATE, MEASURED 2026-11-04 ON `dc4b1af` (SUPERSEDED BY THE FINAL GATE ABOVE)

| check | result | Electron after |
|---|---|---|
| `npm run build` | exit 0 | — |
| `npm run typecheck` | exit 0 | — |
| `npm test` | **2844 tests in 117 files**, all pass | — |
| `pty-smoke.py` | 12 PASS / 0 FAIL | — |
| `pty-smoke.py --oversize-auto` | **7 PASS / 0 FAIL** | — |
| `browser-clicks.mjs` | 9 buttons; transfer form **18/18** checks | 0 |
| `browser-keys.mjs` | 13 chords, 10 actions; negatives Ctrl+K, Ctrl+Z, F13 | 0 |
| `browser-shot.mjs` | 1/1 | 0 |
| `browser-lan-copy.mjs` | **2/2** (ran, not SKIPPED) | 0 |
| GUI `keys.mjs` | 22 chords, 20 actions; negatives Ctrl+Z, F13 | 0 |
| GUI `clicks.mjs` | 9 buttons, 10 actions | 0 |
| GUI `select.mjs` | 4/4 | 0 |
| GUI `shot.mjs` | 2/2 goldens | 0 |
| GUI `transfer.mjs` | 10/10 | 0 |

**The browser harnesses first REFUSED a stale `dist`** (`packages/gui/dist is OLDER than
packages/gui/src`; core's for `browser-lan-copy`), right after a clean `npm run build`. Only a
timestamp had moved. `npx tsc --build --force` on every package fixed it, after which the whole
gate above was re-run from `npm test` on, against that rebuild. Expect it again after a merge or
checkout.

**`--oversize-auto`, what it shows:** in a 41x100 pty with `-oversize auto`, the host is told
`IBM-DYNAMIC`; after the host's Erase/Write Alternate the OIA is drawn at `ESC[41;1H ESC[0m` and not
at 40;1, which only a 40-row by 100-column screen in that terminal gives; and resizing to 51x132
prints `window now fits 50 rows by 132 columns; applies at the next reconnect` within 2 s.
Mutation-checked against `dist`: `measureTerminal` at rows-2 and at rows-0 each fail the OIA
check and the named-size check, and a plain Erase/Write fails the OIA check. (An earlier draft
matched only `ESC[41;1H` and the rows-2 mutant passed, because the bottom border lands there.)
**Not shown:** the Query Reply, since the fake host sends no Read Partition, and a reconnect, since
the fake host accepts once (Session's unit tests cover re-measuring).

### WHAT IS VERIFIED, AND WHAT IS NOT

- **Against real s3270 4.5** (`docs/live-testing.md`, *Oversize conformance against real s3270 —
  2026-11-04*): both clients with `-oversize 160x62` against `e-server.py --query` ask for
  `IBM-DYNAMIC`. Their Usable Area and Implicit Partition bytes are **identical** (160x62
  alternate, 80x24 default, BUFFSZ 9920). x3270 sends ten Query Reply units to our six; that is by
  design. This is a scripted host, not a real one.
- **The GUI's `auto` end to end under Xvfb (Task 7):** Electron reported a 1280x1024 work area;
  the GUI negotiated `IBM-DYNAMIC` at 57 rows by 113 columns, matching `measureDisplay`; 0
  Electron processes left.
- **The web viewport's `auto` is unit-tested only**, with the integration `hello` test. The browser
  harnesses all run `--replay` gateways, and a replay never connects, so it never measures.
- **ONE LIVE HOST HAS: VM/370 (VM/CE), 2026-11-04, by the user.** With `-oversize 160x62`, `EE`
  switches the screen to 160x62 and leaving it returns to 80x24: VM takes the size from our Query
  Reply, and EE's status line is correct (2026-11-05), so 14-bit addressing works end to end.
  Details: `docs/live-testing.md`, *OWED: oversize live pass*. TK5 and a modern host
  have not been run. The web gateway works live at a fixed 160x62 in Firefox and Safari on a Mac,
  and with `-oversize auto` (EE about 180 columns wide), 2026-11-05.

### THE OWED LIVE PASS (also in `docs/live-testing.md`, *OWED: oversize live pass*)

1. ~~**VM/370 in MECAFF's `EE`**~~ **DONE (user, 2026-11-04/05):** at `-oversize 160x62` EE
   draws 160x62, returns to 80x24 on exit, and its bottom status line is correct, so the size
   AND 14-bit addressing both work live. `-oversize 80x50` (12-bit) is
   also correct, so both sides of the 4096-cell boundary are live-witnessed.
2. **TK5 TSO:** does its Read Partition get our oversize, and does ISPF draw at it?
3. **A modern z/VM or z/OS host,** when the user has one: the TN3270E BIND path, size code 0x03.
4. **Firefox and Safari:** a FIXED `-oversize 160x62` through the gateway WORKS in both on a Mac
   (user, 2026-11-05), and `-oversize auto` sized the session from the browser window (EE about
   180 columns wide under VM), and a resize applies at the next reconnect, as designed. DONE.

## SUPERSEDED BY THE ABOVE — FETCH-AHEAD COPY IS MERGED AND PUSHED; NEXT WAS ROADMAP (a), OVERSIZE + `IBM-DYNAMIC`

**2026-11-04: the user merged `fetch-ahead-copy` into `main` (a fast-forward, so there is no merge
commit), pushed it, and deleted the branch. `main` == `origin/main` at `c05f533`, checked with a
fresh `fetch --prune`. `main` is the only branch.** The gate below was measured on `f48b4c6`;
`c05f533` changes only docs. Not reported back from the live pass: Edit > Copy and
`Cmd-Shift-C` in each browser, Mac Chromium, and the one-character selection / plain-click check
on Safari and Firefox. They are no longer merge gates, but no one has confirmed them.

**NEXT:** the web gateway now matches the GUI on copy and transfer, so the pre-packaging UI items
(0a)-(0e) are all done. That leaves the agreed order, unchanged: **(a) oversize + `IBM-DYNAMIC`**,
then (b) local model-switching (both drive `Screen.resize()`; see the roadmap entry under item 5
below, and its honest testability limit), (c) packaging for macOS, Linux and Windows, (d) PS + VMGIF,
(e) GOCA, (f) printer sessions. The side branch **`typecheck-tests`** makes the tests typechecked
(see OPEN).

The rest of this section is the branch's history as of 2026-11-03. Spec and plan:
`docs/superpowers/specs/2026-11-02-fetch-ahead-copy-design.md`,
`docs/superpowers/plans/2026-11-02-fetch-ahead-copy.md` (Task 10 Step 3 is the live pass).

### LATEST, 2026-11-03: THE MAC PASS CAME BACK, AND IT FOUND A SINGLE CHARACTER UNSELECTABLE — FIXED

- **The user's Mac pass:** `Cmd-C` copies correctly in **Safari and Firefox**, at a plain LAN
  address and over a localhost tunnel. Edit > Copy, `Cmd-Shift-C` and Mac Chromium were not
  reported. One **unreproduced** Firefox glitch (the first `Cmd-C` after load missed the pasteboard
  though `selection: sent N chars` was logged) is recorded in `docs/live-testing.md` with what to
  note if it recurs.
- **The defect it found:** the smallest selection was two cells, because `isEmptyRect` called any
  1x1 rectangle a click. **Fixed in `f48b4c6`:** click-or-drag is now decided by MOVEMENT. A press
  becomes a drag once the pointer moves 4 CSS px (`selection.ts`'s `movedPastThreshold`, Chromium's
  threshold), even within one cell. The renderer records the press in `clientX/clientY` and a
  latched `moved` flag (reset by `clearSelection()`), and ONE predicate, `selectedRect()`, gates the
  highlight, the prefetch, `copySelection` and `cachedSelection`. `isEmptyRect` is deleted. The
  Electron GUI shares the renderer and changed the same way, on purpose.
- **Gate on `f48b4c6`:** build and typecheck exit 0; **2654 tests in 111 files**; `browser-clicks`
  **18/18** (new `webSingleCell`, `webClickNoCopy`); `browser-keys` 13 chords/10 actions;
  `browser-shot` 1/1; `browser-lan-copy` 2/2; GUI `keys` 22 chords/20 actions, `clicks` 9 buttons,
  **`select` 4/4** (new one-cell case), `shot` 2/2 (goldens unmoved), `transfer` 10/10; 0 leaked
  Electron processes after every harness. `pty-smoke` was not re-run (no TUI change).
- **Mutation-checked:** `DRAG_THRESHOLD_PX = 0`, and `selectedRect()` without `moved`, each fail
  only `webClickNoCopy` (17/18); the old 1x1 gate fails `webSingleCell` (17/18) and `select`'s new
  case (3/4); the threshold check moved below mousemove's same-cell return fails `select` 3/4.
- **Still owed live:** select one character in Safari and Firefox; confirm a plain click still
  selects nothing; and the rest of the owed pass below.

### WHAT SHIPPED

- **Web copy works on every gesture at every address.** At drag end the page prefetches the
  selection's text (`{kind:'selection'}` -> `{kind:'selectionText'}`; gateway logs
  `selection: sent N chars to the browser`) into `canvas/src/copyCache.ts`. A DOM `copy` event
  (`Cmd-C`, Edit > Copy) sets it with `clipboardData.setData` + `preventDefault` in `forwardCopy`,
  which needs NO secure context and no activation. `Ctrl-Shift-C`/`Cmd-Shift-C` raises the same
  event via `document.execCommand('copy')` inside the keystroke (`copyByChord`).
- **Fallback, unchanged:** nothing cached (a copy faster than the prefetch, or a blank selection)
  -> the old async path, `{kind:'copy'}`, gateway `copy: sent N chars`,
  `navigator.clipboard.writeText`. On plain-`http` LAN that paints `copy failed: use https
  (--tls-cert) or localhost ...`. Since `febeb6b` that is a NOTICE (`BridgeApi.onCopyFailed`, optional,
  not `onError`): it keeps the selection and its cache, so pressing again with no re-drag works once
  the prefetch has answered, and repaints the screen over the notice. `browser-clicks`'s
  `webCopyRetry` drives it. Before `febeb6b` the report went to `onError`, whose `clearSelection()`
  emptied the cache, and the second press did nothing.
- Unchanged: `Ctrl-C` is Clear; right-click offers only "Copy Image"; **the Electron GUI** — its
  preload has no `fetchSelection` (an OPTIONAL fifth `BridgeApi` member), so it never caches and
  always uses its menu/IPC copy. GUI `select` 3/3 is the witness (4/4 since `f48b4c6`).
- **The bridge processes inbound messages strictly in arrival order.** MEASURED: they could complete
  out of order under Node's `DecompressionStream` (183/200), never in Electron 44's Chromium
  (0/200). Firefox and Safari unmeasured.
- An error painted over the screen now clears the selection and its cached text (in the Electron
  GUI too). A copy-failure NOTICE does not; see above.
- A newer prefetch supersedes an older pending one.
- New harness `packages/web/scripts/browser-lan-copy.mjs`: gateway at the machine's LAN address
  (`isSecureContext === false`, no `navigator.clipboard`), copies by `Ctrl+Shift+C` (`lanChord`)
  and Meta+C with the `copy` command (`lanCommand`), reads the OS clipboard from a separate Electron
  (`read-clipboard.cjs`). **Exits 77 = SKIPPED (not a pass) with no LAN IPv4.**

### THE HARNESS PROCESS LEAK, FIXED (`944dacb`), AND WHY IT MATTERS

Every harness spawned `node_modules/.bin/electron`, a Node wrapper that does NOT forward SIGKILL, so
killing it orphaned the real Electron. `browser-clicks` leaked 6 per run; **60 had accumulated, some
~10 h old**, and pages failed with `net::ERR_INSUFFICIENT_RESOURCES` and `Cannot read properties of
undefined (reading 'onAtlas')` — which LOOKS LIKE A PRODUCT BUG, and probably explains the user's
"gateway crashed". The harnesses now spawn the real binary, exported once as `electron` from
`packages/gui/scripts/xvfb.mjs`; `b35b81d` makes `browser-clicks` wait for its killed browser before
reporting. **0 leaked Electron processes after every harness** in the gate below. Still pkill
between runs if a harness was interrupted.

### THE GATE, MEASURED 2026-11-03 ON THIS BRANCH

build and typecheck exit 0; **2651 tests in 111 files**; `browser-clicks` **15/15** (new
`webCopyFallback`; `webCopy`/`webNativeCopy` now witness the cached path); `browser-keys` 13
chords/10 actions; `browser-shot` 1/1; **`browser-lan-copy` 2/2**; GUI `keys` 22 chords/20
actions; `clicks` 9 buttons; `select` 3/3; `shot` 2/2; `transfer` 10/10; `pty-smoke` 12 PASS /
0 FAIL; 0 leaked Electron processes after every harness.

RE-MEASURED after `febeb6b` (copy failures as notices): build and typecheck exit 0; **2652 tests in
111 files**; `browser-clicks` **16/16** (new `webCopyRetry`); `browser-lan-copy` 2/2;
`browser-keys` 13 chords/10 actions; `browser-shot` 1/1; GUI `select` 3/3 and `keys` 22 chords/20
actions; GUI `clicks` 9 buttons, `shot` 2/2, `transfer` 10/10, `pty-smoke` 12 PASS / 0 FAIL --
the FULL gate, re-run on `78b4dd8`; 0 leaked Electron processes after every harness.

### MUTANTS THAT SURVIVE, AND WHY

- `clearSelection` without `copyCache.invalidate()`: **EQUIVALENT.** `take` is gated by
  `anchor === null`, and the only place `anchor` is set (mousedown) invalidates first. Kept as
  defence in depth.
- `copyCache.invalidate()` keeping only `asked = undefined`: survives all 11 copyCache tests,
  because clearing `asked` alone is sufficient for both stale-text cases (measured). The code
  clears all three fields.
- In `bridgecore.ts`, not deleting from `waiting` on resolve, and registering before send:
  unobservable through the API.

### OPEN

- **Test files are now typechecked (branch `typecheck-tests`, 2026-11-04).** Each package has a
  `tsconfig.test.json` (src + test, no emit); `npm run typecheck` runs them after the build check.
  Measured before: 52 errors in 6 packages. Most were stale fixtures (a missing `scheme`, `hintRow`,
  `save`/`restore`, `params` args), but one was a real hole: the 24x80 width test in
  `transferOverlay.test.ts` iterated a phase `'form'` that does not exist, so `running`, `done` and
  `failed` were never width-checked. The `.mjs` test harnesses got `.d.mts` files instead of
  `@ts-expect-error`. Mutation-checked: a type error in a test makes `typecheck` exit 1.
- `copyByChord`'s residual risk (see its docstring): a browser that dispatches `copy` but refuses
  the data it set loses that copy SILENTLY. Only the live pass can show it.

### THE OWED LIVE PASS — WAS THE MERGE GATE; THE USER MERGED 2026-11-04

In **Firefox, Safari and Chromium**, at a **plain-`http` LAN address AND over `localhost`**: try
`Ctrl-Shift-C`/`Cmd-Shift-C`, `Cmd-C`, and Edit > Copy; each should paste the selected text
elsewhere. Gateway logs `selection: sent N chars` at drag end and, on the cached path, **NO
`copy:` line**. **Firefox and Safari on a plain-`http` LAN address are the item that matters**:
only Chromium is machine-checked there. The earlier Mac `Cmd-C` witness predates this branch's
`preventDefault` and does not carry over. Full list: `docs/live-testing.md`, *OWED BEFORE
`fetch-ahead-copy` MERGES*.

## SUPERSEDED BY THE ABOVE — FIXES 1-3 AND NATIVE `Cmd-C` ON `native-copy` (STACKED ON `diagnostics`), LIVE-VERIFIED, MERGED AT `583a731`

**2026-11-02, `native-copy` (branched from `diagnostics`, so merging it brings both).** The web
gateway now listens for the browser's own `copy` event (`forwardCopy` in `canvas/src/forwardKeys.ts`,
installed by `renderer.ts`, gated on `PASTE_HOSTS` like paste). It is a second trigger for
`copySelection`, so the text still makes the gateway round trip. It **never calls
`preventDefault`**: under the spec a cancelled copy writes the event's empty `clipboardData`.
Chromium was MEASURED not to blank the clipboard on that; Firefox and Safari were not, so the rule
is a precaution, and its only cover is the unit test.

**Measured in Electron's Chromium:** Meta+C with the `copy` editing command raises one `copy`
event and puts the selection on the OS clipboard (unchanged `main`: clipboard keeps the sentinel,
gateway logs nothing). A plain `Ctrl+C` raises **no** copy event and is sent as `{"kind":"clear"}`.
Both are now `browser-clicks`' 14th check, `webNativeCopy`. It is labelled **injected** because
Linux Chromium binds no command to Meta+C, so the harness names `commands: ['copy']`, which is
what the macOS Edit menu does. Mutation-proved: dropping the `forwardCopy` call fails it 13/14.

**THE MAC PASS IS DONE (user, 2026-11-02): `Cmd-C` copies in Firefox, Chromium and Safari.** At
a plain-`http` LAN address the red refusal appeared and the pasteboard was unchanged, as expected.
That pass also found the gateway's `copy: N chars` reading as success in the failing case. It now
prints `copy: sent N chars to the browser`.

**LINUX DESKTOP PASS (user, 2026-11-02):** `Ctrl-C` Clears and leaves the clipboard alone,
`Ctrl-Shift-C` copies, `Ctrl-V` pastes. **Menu copy does not work:** Firefox's Edit > Copy is
refused (`NotAllowedError ... lack of user activation`, because the text arrives asynchronously),
and right-click offers only "Copy Image". See `docs/live-testing.md` for the fetch-ahead design that
would fix both this and plain-LAN copy. Not built, pending the user's decision. **(Built
2026-11-03 on `fetch-ahead-copy`; see START HERE.)**

**Gate on `native-copy`:** build/typecheck exit 0, **2623 tests in 110 files**, `browser-clicks`
**14/14**, `browser-keys` 13 chords, `browser-shot` 1/1, GUI `keys` 22/20, `clicks`, `select` 3/3,
`shot` 2/2, `transfer` 10/10, `pty-smoke` 12 PASS.

## FIXES 1-3, ON `diagnostics`


**2026-11-02.** All three fixes below are implemented test-first on branch `diagnostics`. Each new
test failed first, and the `catch` was mutation-checked: removing it reddens its test.
- **(1)** `onCopyText` now takes a `report` that is `dispatch('error', ...)`, so the clipboard
  refusal paints on the canvas as well as the console. Its wording is remedy-first: `copy failed:
  use https (--tls-cert) or localhost -- this address is not a secure context, ...`.
- **(2)** `onmessage`'s async chain has a `catch` that paints `gateway message could not be read:
  <cause>`.
- **(3)** The gateway prints `host H:P unreachable: <cause>` on stderr. The TUI, CLI and GUI were
  DRIVEN against an unresolvable host and already report it, so no change was needed there.

**Witnessed in a real non-secure browser context**: Electron's Chromium at
`http://192.168.70.115:<port>/` (isSecureContext false, no clipboard API) painted the new message
after a real drag and `Ctrl+Shift+C`. Unfixed `main` painted nothing under the same probe.

**Gate on the branch:** build and typecheck exit 0, **2618 tests in 110 files**, `browser-clicks`
13/13, `browser-keys` 13 chords, `browser-shot` 1/1, GUI `keys` 22/20, `clicks`, `select` 3/3,
`shot` 2/2, `transfer` 10/10, `pty-smoke` 12 PASS.

### THE HISTORY BELOW IS NOW SUPERSEDED FOR ITEMS 1-3; THE FOURTH ITEM IS STILL OPEN


**STOPPED 2026-10-28 ON BUDGET ($11 from the cap), at a clean boundary.** `main` is green and
PUSHED at `3a37914`; tree clean; nothing half-built. The live pass below is DONE and it found
three defects, each already reproduced. **No code was written for them — this is the work.**

### WHAT THE LIVE PASS ESTABLISHED (user, 2026-10-27/28)

**Copy and paste work.** Safari/Mac, Firefox/Mac, Firefox/Linux, Chromium all drove the gateway.
`Ctrl-Shift-C` copies in every browser tried. Paste works everywhere, including `Cmd-V` on Mac.
`Ctrl-Shift-V` is Chromium-only and that is the browser's doing, not ours (see below).

**AND THE LAN / NON-SECURE-CONTEXT GAP IS NOW MEASURED, which was the whole point of the pass.**
Gateway on `kamrui`, Hercules on `pi4`, browser on a Mac, plain `http` at a LAN address:
the gateway logs `copy: 28 chars` — the extraction and the protocol are fine — **and the text
never reaches the operator's pasteboard.** Reproduced here in a real non-secure context:

    isSecureContext=false
    typeof navigator.clipboard=undefined

`writeClipboard`'s `clip === undefined` warn path is correct and would fire. **`localhost` is a
secure context even on `http`; a LAN address is not.** Working LAN copy needs `--tls-cert`.

### THE THREE FIXES, in priority order

1. **THE CLIPBOARD REFUSAL IS INVISIBLE TO THE OPERATOR.** `bridge.ts:311` sends the warning to
   `console.warn` ONLY, so a copy that cannot write silently does nothing while the gateway's
   `copy: N chars` reads as success. **Worst outcome available, and exactly what the pass was
   looking for.** Route it through the **`error` frame**, which already paints operator-facing text
   on the canvas (the paste warning's channel). **Reword it too:** "this browser has no clipboard
   API" blames the browser when the cause is the ADDRESS — name the remedy, `https` via
   `--tls-cert` or reach it on `localhost`, remedy-first because that line truncates.
2. **THE USER SAW NO CONSOLE MESSAGE AT ALL, which fix 1 does not explain and which is its own
   defect.** The warn path should have fired. Prime suspect: `bridgecore.ts:334`'s `onmessage` is
   `void (async () => { ... })()` with **NO `catch`**, so anything throwing before the `copyText`
   branch — `inflate`, `JSON.parse` — vanishes as an unhandled rejection with nothing anywhere.
   Third instance of the `void`-on-a-rejecting-promise shape in this repo. **STILL UNCONFIRMED, and
   do NOT spend a live run confirming it** — the fix is warranted either way, since an `onmessage`
   that can swallow a throw is wrong independently of this symptom.

   **A BOTCHED PROBE, recorded so it is not repeated.** I asked the user for
   `window.isSecureContext, typeof navigator.clipboard` and called it "two values". That is a COMMA
   EXPRESSION: JavaScript evaluates both halves and returns only the LAST, so it can never show
   two. The answer came back "both undefined", which is uninterpretable — and `isSecureContext` is
   a boolean in every browsing context and is NEVER `undefined`, so that reading cannot be the
   page's state and is not evidence. **If it is ever worth asking again, ask for two SEPARATE
   lines.** The LAN diagnosis does not depend on it: the same state was reproduced here directly
   against a real non-secure origin.
3. **A HOST CONNECT FAILURE IS SILENT, and it cost most of an evening.** `web/src/main.ts:59` is
   `void session.connect(...).catch(() => { /* reported per-connection */ })`. The user's gateway
   could not resolve `pi4` — a **DNS failure**, about as unambiguous as errors get — and the gateway
   printed NOTHING. What the operator got was `X Disconnected`, which is `core/src/oia.ts:199`, the
   3270 OPERATOR STATUS LINE, indistinguishable from a gateway fault. We debugged bind, origin,
   auth and the WebSocket upgrade, all of which were fine. **Log it to stderr, beside the two
   warnings the operator is already reading.** `ENOTFOUND` on the host name will fail identically
   for every browser that ever attaches, so it is startup-shaped, not per-connection. **Check the
   CLI and the Electron GUI for the same swallow** — all three share `defaultSession`.

### A FOURTH ITEM, WANTED BY THE USER, LARGER AND OPTIONAL

**The platform-native copy keys do not work: `Cmd-C` on Mac does nothing** (Safari beeps, Firefox is
silent). The user asked for native copy/paste to work "consistently" and the asymmetry is real —
native PASTE works everywhere, native COPY works nowhere.

**IT IS FIXABLE AND I MEASURED THE MECHANISM.** There is **no `copy` event listener anywhere in
`packages/canvas`** (grep: none) — so the native key is not being swallowed, nothing is listening. A
Chromium probe fires `copy` with `isTrusted: true` AND a writable `clipboardData` even with no DOM
selection. The listener need not write the clipboard itself: it only has to be a SECOND TRIGGER for
`copySelection()`, exactly as `Ctrl-Shift-C` is, and the text still returns asynchronously as
`copyText`. **Linux stays safe by a property measured this session: claiming `Ctrl-C` in the keydown
listener and calling `preventDefault` SUPPRESSES the copy event entirely**, so `Ctrl-C` can never
reach it and Clear keeps working. Gate it like `forwardPaste`.

**`Ctrl-Shift-V` IS NOT FIXABLE and must not be attempted** — Firefox raises no event for it, the
only alternative (`readText()`) prompts in Chromium and does not exist in Firefox, and CLAIMING the
chord would `preventDefault` away the paste that currently works in Chromium.

### STILL OPEN FROM BEFORE, UNCHANGED

- **`forwardKeys` forwards any kind unfiltered** from the GUI child windows, so the next kind
  `applyAction` throws on reproduces the main-process freeze. Seven throw today. The `kbd:` seam is
  the tool to catch it; the structural gap is untouched.
- ~~**The host's `RC=` line is unparsed**, so an `IND$FILE` RC=12 waits the full 30 s and then says
  "host may still be transferring" — false at that moment. The user said LEAVE IT.~~
  **SUPERSEDED 2026-11-12 by the owner's decision (option A):** a transfer that never started now
  says `transfer did not start within 30s` and quotes the host's changed rows
  (`frontend/src/transferStart.ts`, shared by the CLI and `transferRun.ts`). It still waits the
  30 s; ending early (option B) needs the live capture described in `docs/live-testing.md`, after
  the RC=12 entry.
- **`Alt-C` as a Clear alias**: the user said LEAVE IT ALONE. It was never implemented; do not
  re-propose it as something to try.
- The Electron accelerator overlap on Linux stays **unmeasurable from this repo**.

## SUPERSEDED — ROADMAP (0e) IS DONE; A LIVE PASS IS OWED AND THE USER HAS AGREED TO IT

**MERGED AND PUSHED.** `web-copy-paste` merged `--no-ff` as `cd2c8ce` (18 commits, branch deleted);
`main` is the ONLY branch and `origin/main` is in sync at `cd2c8ce`, verified by a fresh `fetch`.
The gate below was re-run ON THE MERGE COMMIT. Build exit 0,
**2614 tests in 110 files**, `browser-clicks` 9 buttons + **13/13**, `browser-shot` 1/1,
`select.mjs` 3/3, `keys.mjs` **22 chords / 20 actions**.

### WHAT SHIPPED

**Web copy and paste both work in the browser, including a reachable copy gesture.**

- Paste (2026-10-26, tasks 1-7 of `2026-10-23-web-copy-paste.md`): the gateway accepts `copy` and
  `paste`, answers `copy` with a `copyText` message, the bridge writes `navigator.clipboard` via
  `writeClipboard`, and `forwardPaste` raises `{kind:'paste'}` from the page's own `paste` event.
  **`Ctrl-V` works only because `keys.ts` never claimed it** — Chromium delivers the event itself.
- The copy GESTURE (2026-10-27, `2026-10-27-web-copy-gesture.md`): **`Ctrl-Shift-C`, and
  `Cmd-Shift-C` on macOS.** Until this landed, copy's entire server path shipped with no way for an
  operator to invoke it — `__tn3270Copy` was reachable only from Electron's menu and the harnesses.

**WHY NOT THE NATIVE GESTURE, measured and not chosen.** With no DOM selection — our real case,
since the 3270 selection is `renderer.ts` module state — `Ctrl-C` fires a native `copy` event while
**`Cmd-C` fires none.** So on Linux the native gesture IS the Clear AID, and on macOS the browser
default copies nothing at all. A keymap that merely declined `Cmd-C` would leave macOS unable to
copy. **A `null` from our keymap means "we declined it", not "the platform handles it."**

**THE TWO-STEP SHAPE, and it is forced.** `actionForKey` is PURE and `{kind:'copy'}` carries a
`rect`, so a key mapper cannot raise it. `keys.ts` raises `{kind:'requestCopy'}` and `renderer.ts`
converts it. That is **`transferForm`'s** shape, NOT `toggleKeypad`'s — `toggleKeypad` is a single
kind terminally intercepted, and the spec and plan both carried that wrong analogy until it was
corrected.

### THREE THINGS THAT BIT, ALL WORTH CARRYING FORWARD

1. **`forwardKeys` FORWARDS ANY KIND, UNFILTERED**, and the keypad/keyboard child windows load
   their own boot files rather than `renderer.js`. So `Ctrl-Shift-C` pressed in a child window
   reached `applyAction`, which throws, **freezing the Electron main process** — `kill -9`, SIGTERM
   ignored. Fixed by an arm at the `ipcMain.on('action')` funnel. **THE STRUCTURAL GAP IS STILL
   OPEN: the next kind `applyAction` throws on reproduces this exact freeze from those windows.**
   Seven kinds throw today.
2. **No harness could deliver a keystroke to a child window at all**, which is precisely why that
   freeze was reachable with a fully green suite. `TN3270_GUI_KEYS` now takes a **`kbd:`** prefix.
   Its case is a chord plus an `attn` **liveness probe**, because a frozen client and a correctly
   dropped chord both produce no `action:` line. `spawnSync`'s default SIGTERM means nothing to a
   frozen event loop, so `killSignal: 'SIGKILL'` is what turns the freeze into a reported failure.
3. **The selection must SURVIVE a copy**, and `renderer.ts` clears on every claimed action. The arm
   sits BEFORE `clearSelection()` and the ordering is pinned on the built artifact — moving it below
   still builds, still typechecks, and passes all 2614 unit tests. Only `browser-clicks.mjs` catches
   a copy that succeeds and THEN clears.

### THE LIVE PASS, and it is now SMALL — four items, listed in `docs/live-testing.md`

The OS clipboard **is** machine-checked over loopback (`isSecureContext` true on `http://127.0.0.1`,
both permissions `granted`), so that is NOT owed. What is:

1. **The LAN / non-secure-context branch** — `navigator.clipboard` absent, the warn path. The common
   deployment, unreachable from any harness here.
2. **Chromium and Firefox; Safari worth adding** (no witness or prior measurement in this repo).
3. **The Electron accelerator overlap on Linux** — `Ctrl-Shift-C` is also the GUI's Copy
   accelerator. **Unmeasurable from this repo: `sendInputEvent` does not trigger menu accelerators
   at all** (control-verified). Treat a double fire as LIKELY; the `Ctrl+Shift+V` twin does it.
4. ~~**Whether a page can claim `Ctrl-L` on Linux/Windows.**~~ **ANSWERED 2026-10-27: THE BROWSER
   GRABS IT.** The user tested on a Linux desktop. So **Clear-on-`Ctrl-L` is dead** — bound there,
   Clear would be unreachable in the gateway on the two platforms most operators use, and
   unreachable silently, since the keystroke never reaches the page to be declined. `Ctrl-C` stays
   Clear; copy stays `Ctrl-Shift-C` / `Cmd-Shift-C`. **The earlier macOS run looked like evidence
   and was not**: the Mac address bar is `Cmd-L`, so `Ctrl-L` was never the browser's there and
   reaching the page proved nothing. (c3270's `Ctrl<Key>l: Redraw()` collision stood either way.)

### OPEN QUESTIONS FOR THE USER

- **`Alt-C` as a Clear alias.** Both c3270 (`fb-c3270:86-87`) and zti bind Clear there, and `Alt-C`
  is free in our keymap. Costs nothing and needs no platform detection. **Now the only live
  keybinding question**, since Ctrl-L is closed.

### THE PLANS ON THIS BRANCH HAVE A MEASURED ERROR RATE — RE-DERIVE, DO NOT DISPATCH

Every one of the four implementers found real defects in the plan text. Among them: a nonexistent
test helper, **a test that would have PASSED ON A DELETED ARM** (matching the word `requestCopy` in
a comment rather than the dispatch), a flatly wrong assertion (`{code:'KeyX'}` gives `clear`, not
`null`), and a hazard analysis that missed the freeze above. **Tell implementers the SOURCE BEATS
THE PLAN** — it is the only reason these were caught.

## THE KEYBOARD, COMPLETE: BOTH FRONT ENDS, AND CHILD WINDOWS TYPE

**The full 122-key keyboard was finished 2026-10-23.** The full gate was re-run, every line, after
the harness cover landed (see *THE FULL GATE* below). The full 122-key 3279 keyboard works in the **web gateway** AND in the **Electron GUI**,
both on `Ctrl-B`; `Ctrl-K` still gives the compact keypad. In the browser, opening either surface
closes the other; in the GUI they are separate windows and can both be open. Spec
`docs/superpowers/specs/2026-10-22-full-keyboard-design.md`, plan
`docs/superpowers/plans/2026-10-22-full-keyboard.md`.

**ALL 7 TASKS OF THE KEYBOARD PLAN ARE DONE**, Task 6 (the GUI keyboard window) at `b7b3483` with
a View menu item. **Task 7 — the harness cover — IS NOW DONE TOO, 2026-10-23**, and it was the one
piece this heading claimed early: the docs landed with Task 6 but the harness witnesses did not, so
Task 7 was re-planned as its own three tasks in
`docs/superpowers/plans/2026-10-23-keyboard-harness-cover.md` (which supersedes and reorders it).
`Ctrl+B` in `keys.mjs` at `c942ad2`, the web keyboard phase's three functional checks at `d4de4cf`,
the gate and these docs last. **Nothing in the keyboard plan is outstanding.**

**AND THE FOLLOW-ON IS DONE TOO — CHILD-WINDOW KEYSTROKES, 2026-10-23.** The user asked for it the
day the keyboard window shipped: *"typing should send keystrokes to the terminal emulator whether
the keyboard window or the terminal window has focus."* `canvas/src/forwardKeys.ts` (11 unit
tests) installs a `keydown` listener from injected deps, and both the keypad and keyboard boot
files call it. **The product's only `keydown` listener used to be `renderer.ts`'s, in the canvas
window, so a key pressed in a child window did nothing at all — silence, not a wrong action.**
`isEditableTarget` is now shared between that module and `renderer.ts` rather than copied, and
`forwardKeys.js` had to join `BROWSER_MODULES` in `canvas/src/assets.ts` because `renderer.js` is
served to the gateway. Spec `docs/superpowers/specs/2026-10-23-child-window-keystrokes-design.md`,
plan `docs/superpowers/plans/2026-10-23-child-window-keystrokes.md`. Verified by loading each document in a
real `BrowserWindow`: Ctrl-A, a plain character and Enter all reach main's `ipcMain.on('action')`
from both windows. Why no live-host run was needed is in `live-testing.md`'s newest entry.

**THAT GAP IS CLOSED, AND THE MEASUREMENT THAT FOUND IT WAS PARTLY WRONG** (2026-10-23).
`keys.mjs` drove **20 chords / 18 actions** as of that date, `Ctrl+B` among them. **It is 22 / 20
now** — two `kbd:` child-window cases joined 2026-10-27; see START HERE.

**THE CORRECTION IS WORTH MORE THAN THE FIX.** The gap was found by `grep -c "Ctrl+B"` returning 0
in every harness — but `browser-clicks.mjs` spells it **`Ctrl-B`, with a hyphen**, and dispatches
the real chord through CDP. So the WEB front end had cover all along and the "no witness anywhere"
claim was false; what was genuinely missing was a **GUI** witness, which is a narrower and still
real gap (the Electron renderer → IPC → `ipcMain` path, which no web harness touches).
**A grep for one spelling of a chord is not a measurement of its cover.** Proved by mutation, not
by reading: deleting `b:` from the `CTRL` table fails `keys.mjs`, `browser-clicks.mjs` AND
`canvas/test/keys.test.ts` — three witnesses, where the premise said zero.

**THE FULL GATE, 2026-10-23, after the keyboard's harness cover — EVERY LINE RE-RUN SERIALLY:**
build and typecheck clean (exit 0, silent), **2577 tests in 109 files**, GUI `keys` **20
chords/18 actions**, `clicks` 9 buttons/10 actions, `select` 3/3, `shot` **2/2**, `transfer` 10/10,
`browser-keys` 13 chords/10 actions, `browser-clicks` 9 buttons + **11/11** phase-two checks (seven
transfer, four keyboard), `browser-shot` **1/1**, `pty-smoke` 12 PASS / 0 FAIL. Both golden
harnesses matched, which is what says nothing leaked into the base page — the keyboard is an
overlay and neither golden contains one.

**NOTE WHAT `browser-clicks` PRINTS.** Its summary line says `transfer form: N checks` because all
of phase two shares one `TRANSFER_CHECKS` array, and most of those checks are not the transfer
form's. **The LABEL is stale, not the count.** It read `11/11` on 2026-10-23 (seven transfer, four
keyboard) and reads **13/13** since 2026-10-27, the two new ones being copy and paste.

### THE KEYBOARD'S STATE, SO NOBODY RE-DERIVES IT

**118 caps, every one read from a photograph, confirmed blank, or explicitly unidentified.** Zero
guesses. FOUR reference images settled it, and the table's header carries the full audit:
the user's own 5271 (`~/s-l960.png`), an IBM 4978, an IBM 3270 PC, and finally a sharp 5271
(`~/DSC08836-scaled.jpeg`) that corrected four caps I had misread as PC keys.

**THE LAYOUT IS A TRUE RECTANGLE** — every main row exactly 15 key units, verified in a real
browser as five equal row right edges. `Z` centres between `A` and `S`, which is the constraint
that generates the stagger. The Return key spans two rows and is drawn as a plain RECTANGLE, with
the 0.25-unit space beside it left as an oversized gap — the user's call, see the design rules
below.

**ONE-SHOT SHIFT WORKS AND RE-LETTERS THE CAPS.** Click Shift and every dual-glyph cap shows its
shifted legend; the arm survives a PF key (3270 has no shifted PF3) and clears on use, on a second
press, or when the surface closes.

### WHAT A HARNESS NOW PROVES, AND WHY IT MATTERS HERE

`browser-clicks.mjs`'s `keyboard` phase resizes a real browser and measures **ten LAYOUT
properties**: side-by-side layout, narrow reflow, the special bar on the left, the arrow diamond,
the centred PF strip, numpad column alignment, the main block's rectangle, the `Z` stagger, the
Return's shape (the gap below equals the row gap, the gap beside it is at least 3x it, and nothing
is painted into it), and **no cap clipped** (`scrollWidth > clientWidth`, which is the browser
saying a label did not fit).

**AND, SINCE 2026-10-23, THREE FUNCTIONAL ONES BESIDE THEM** — `keyboardCaps`, `keyboardInert` and
`keyboardShift`, each its own check in the phase's array. **They exist because the ten above
measured NOT ONE ACTION**, which was established by mutation rather than argued: replacing the sole
`deps.sendAction(action)` in `keyboardUi.ts` with `void action;` makes every cap dead and left all
ten green with the harness reporting 8/8. `keyboardCaps` clicks one cap from EVERY region (PF3,
Enter, Cursor up, `7`, Attention) on the keypad phase's own rule, and compares the **full action
object** — an off-by-one `n` on the PF row keeps every label and name correct, so a `kind`-only
comparison passed a cap sending the wrong PF AID. `keyboardInert` asserts `Caps Lock` sends nothing
at all. `keyboardShift` clicks `2` TWICE, since one click passes a latch. **Every cap is checked on
TWO independent witnesses** — the browser-side `__tn3270Probe.sent` and the gateway's own
`--log-actions` stdout — because misspelling the IPC frame kind in `bridgecore.ts` satisfied the
probe for all five caps and was caught only at the far end of the socket.

**EVERY ONE OF THE TEN EXISTS BECAUSE THE USER FOUND THE DEFECT ON A SCREENSHOT AND NO TEST COULD
SEE IT.** vitest has no layout engine. If a keyboard change is made, run that phase.

### SIX VACUOUS ASSERTIONS — READ THIS BEFORE WRITING A LAYOUT CHECK

**The first five were caught in ONE DAY, 2026-10-22; the sixth came the next day and is the worst
of them.** Each passed against the very defect it was written for, and each was found by MUTATING
the thing it claimed to check:

1. **A 2px tolerance** on numpad column alignment — and the defect was off by exactly 2px. Integer
   grid positions either match or do not; the tolerance hid a whole class of error.
2. **`elementFromPoint`** to prove the Return did not cover `{` — hit-testing HONOURS `clip-path`,
   so notched and un-notched both reported the brace. It proved the clip worked by assuming it did.
3. **Comparing glyph advance widths to `U+FFFD`** to detect a missing font glyph — an absent
   codepoint measures 5.40px against U+FFFD's 9.23px, so the comparison matched nothing.
4. **`document.fonts.check(font, text)`**, which looks like exactly the right API — it reports
   whether the FAMILY is available, not per-character coverage, so it returns true for a glyph no
   font has.
5. **`w > 0`** for the same question — a near-blank fallback measures 2.3px, which is not zero. The
   fix was a RATIO against a glyph known to be present.
6. **`keyboard3279.test.ts:193`'s inert-cap check, and this one is not a layout check at all —
   it is in `npm test`** (2026-10-23). Giving `Caps Lock` an action **passed the ENTIRE unit suite:
   109 files, 2577 tests, zero failures.** The check asserts `inert.length` is
   `toBeGreaterThan(3)` and that each inert cap's NAME explains why it is inert — so it pins
   neither the exact count nor WHICH caps are inert, and losing one off a population of many
   changes nothing it looks at. `browser-clicks.mjs`'s `keyboardInert` is that cap's only witness.
   **A property asserted over a filtered population says nothing about any member of it.**

**THE RULE THAT CAME OUT OF IT:** assert the thing itself, not a proxy for it, and prove the
assertion fails by breaking what it watches. Three of the first five were mine in a single
afternoon, and the sixth sat green in the fast gate for a day.

### THREE DESIGN RULES WORTH KEEPING

- **A clip or margin that makes an overlap INVISIBLE is a lie; paint extending into space no other
  key occupies is not.** This is true and it was not sufficient — see the next rule.
- **A SHAPE THAT CANNOT BE MADE CLICKABLE SHOULD NOT BE DRAWN AS A KEY**, which is the rule the
  Return key took three rounds to reach (2026-10-23). The hardware key is an inverted L; a wider
  box drew it and covered the `{`, and a `::before` drew it honestly — paint only, no hit area —
  and the user still rejected it, naming two faults no measurement had: the overhang **looks like
  a key but is dead**, and the element/pseudo-element join **draws a vertical bar** through one
  cap. **It is now a plain two-row rectangle with an oversized gap beside it**, which reads as
  deliberate where a dead half-key does not. The first rule is honesty to the LAYOUT; this one is
  honesty to the PERSON, and it is the one that binds.
- **A glyph has THREE properties and all matter:** what it looks like, what it already means
  elsewhere, and whether the font has it. The Insert cap went through four candidates, each failing
  a different one — including `U+21E7`, which is right-shaped and IS the Shift key, and `U+2041`,
  which is literally "insert here" and does not render.

### STILL OPEN, NOW THAT ALL SEVEN TASKS ARE DONE

- **HELD-SHIFT DETECTION.** Still open, and now narrower: child windows DO receive keystrokes as of
  2026-10-23 (`forwardKeys.ts`), so the focus objection is gone — what remains is the state
  question. A physical Shift held down does NOT arm the on-screen one-shot, and if held and
  one-shot share one flag, releasing a physical Shift clears an arm set by clicking. Two states
  OR'd together avoids that. The user has seen the current behaviour and chose to live with it:
  *"if it feels weird we will revisit it later."*
- **TWO CAPS REMAIN AMBIGUOUS** rather than unread: the arrow cluster's centre diagonal (Home has
  its own cap, so it is something else) and `Ex Sel` (Erase Input on some units, a field-select on
  others). Both inert, both named with the ambiguity.
- **AN SVG FOR THREE APPROXIMATED GLYPHS** is the someday fix: no Unicode point draws an `a` under
  a caret, an `a` with a diagonal strike, or that strike doubled.

**THE KEYPAD OPACITY QUESTION IS STILL THE USER'S CALL**, and is now entangled with this work: a
122-key keyboard CANNOT be corner-anchored, so it is bottom-docked, and the compact keypad stays on
`Ctrl-K` for the corner-anchoring the user was leaning toward.

**RUNNING THE GATEWAY FOR A LOOK:**

```bash
node packages/web/dist/main.js --listen 8017 \
  --allow-origin https://usdf-rsp.slac.stanford.edu \
  127.0.0.1:3270 -insecure -model 3278-2-E
```

`--listen` not `--port`; `-model 3278-2-E` is mandatory for VM/370; the user reaches it at
`https://usdf-rsp.slac.stanford.edu/nb/user/athor/proxy/8017/` **with the trailing slash**. Start
it with `nohup ... & disown` in its OWN shell call — a `pkill` in the same command kills it.

## SUPERSEDED — NEXT ACTION, 2026-10-22 (the web transfer UI is live-verified)

**THE WEB TRANSFER UI IS COMPLETE AND LIVE-VERIFIED. ALL ELEVEN TASKS.** Branch `web-transfer-ui`,
**52 commits** ahead of `main`, **PUSHED, NOT MERGED** — `main` is untouched at `64955b1`. Spec
`docs/superpowers/specs/2026-10-06-web-transfer-ui-design.md`, plan
`docs/superpowers/plans/2026-10-06-web-transfer-ui.md`.

**Firefox 158.0.1 on macOS, on a different machine from the gateway**, sent a 249-byte binary to
`WEBX DATA A` on VM/370 CMS and received it back **byte-identical**, through JupyterHub's reverse
proxy at ~03:02 UTC. Driven by
hand, because a `DrawCell` carries a glyph index and no character, so no harness can read the
terminal as text. Details, and the four gaps it leaves, in `live-testing.md`'s newest entry.
**`transferForm` has left `protocol.ts`'s `REFUSED` list**; `transferText` has not.

**THE FULL GATE, re-run 2026-10-22 after the direction-label work (the last of three changes that
day):** build and typecheck clean, **2487 tests in 104 files**, GUI `transfer` 10/10, `keys` 19 chords/17 actions, `clicks` 9
buttons/10 actions, `select` 3/3, `shot` **2/2**, `browser-shot` **1/1**, `browser-keys` 13
chords/10 actions, **`browser-clicks` 9 buttons + 7/7 transfer checks**, `pty-smoke.py`
**12 PASS / 0 FAIL**. **`drive-playback.py` and `drive-e.py` were NOT run** — nothing in this work
touches telnet negotiation or the stream layer, said rather than implied.

**THE TWO GOLDEN HARNESSES ARE THE ONES THAT MATTERED THIS TIME.** `shot` and `browser-shot`
compare rendered output, and the focus ring went into a stylesheet **shared with the Electron
GUI** — both still match, which is the evidence that a `:focus-visible`/`:focus` rule does not
paint when nothing is focused.

**A HARNESS HAZARD WORTH KNOWING: LEAKED ELECTRON PROCESSES READ AS A CODE FAILURE.** Repeated
mutation runs left **72** Electron processes contending for the single Xvfb display, and
`browser-clicks` then reported `0/7` with `the served page never assigned window.tn3270, so
bridge.js did not load` — indistinguishable from a real regression. Clean sources restored 7/7
immediately. **`pkill -9 -f node_modules/electron` between repeated browser-harness runs**, and
treat a sudden total failure as a process leak before believing it. (These scripts also refuse to
run against a `dist` older than `src`, which caught a `cp`-restored source mid-cleanup — that guard
works.)

**THE PLAN'S OWN STEP 2 CONTAINED TWO ERRORS, both of which would have cost a failed live run**
(the recorded plan-code-is-a-draft hazard, again):
- **`-model 3278-2` is WRONG for this host.** MECAFF's `IND$FILE` refuses a plain `IBM-3278-2` with
  `requires a MECAFF connected 3270 terminal` and no transfer starts at all (`live-testing.md:312`).
  **Use `-model 3278-2-E`.**
- **`--port` DOES NOT EXIST.** The flag is `--listen` (`web/src/args.ts:156`).

Also learned: **`--log-actions` requires `--replay`** and refuses otherwise, because it prints typed
text including passwords. Correct, and it means a live session cannot be action-logged.

**FOUR THINGS WORTH CARRYING:**
1. **A reverse-proxied deployment needs BOTH the trailing slash AND `--allow-origin <origin>`.**
   Without the slash, relative module specifiers resolve against the parent and every module is
   `NS_ERROR_CORRUPTED_CONTENT`; this is NOT fixable server-side, because the proxy strips the
   prefix before the gateway sees the request. Worked first try with both.
2. **THE `<a download>` FALLBACK IS NOW LIVE-WITNESSED AND THE *PICKER* IS THE UNWITNESSED ROUTE** —
   the reverse of what this handoff said when first written, and of what the plan predicted. The
   operator was in **Firefox 158.0.1**, which implements `showSaveFilePicker` in **no version**
   (caniuse 2026-10-22: Firefox 2–161 unsupported, **Mozilla's position "harmful"**), so the
   detection was false and `saveFallback` ran. **Firefox's own *always ask where to save files*
   preference showed a dialog anyway**, which is what made it look like the picker — **a visible
   save dialog does not identify the route.** Closing the picker gap needs a **Chromium-family**
   browser in a secure context, which no run has used.
   **AND THE SPEC REQUIREMENT THAT WOULD HAVE PREVENTED THE MISREADING IS UNIMPLEMENTED:** the
   overlay is supposed to say which route it will take (design doc `:302`) and says nothing. That
   omission cost a wrong entry in `live-testing.md`, which is the best argument for building it.
3. **THE START-THEN-SAVE UX DEFECT IS FIXED, and the fix is on this branch.** The user **declined
   auto-save** — it is impossible on the picker route (transient user activation) and so would have
   applied only to the fallback, giving the browsers WITHOUT a picker the better flow — and chose
   the hint-and-focus option instead. Spec
   `docs/superpowers/specs/2026-10-22-save-affordance-design.md`, plan
   `docs/superpowers/plans/2026-10-22-save-affordance.md`, both executed.
   The completion message names Save, the button takes focus so Enter saves, and **all** overlay
   buttons got a focus ring — `ui.css` had **zero `:focus`/`outline` rules** before, so this was an
   accessibility fix for a deliberately keyboard-navigable form, and it reaches the Electron GUI's
   two windows as well. **All three behaviours derive from ONE `hasUnsaved()` read**, so the text,
   the enablement and the focus cannot disagree.
   **`:focus-visible` ALONE WAS NOT ENOUGH, and this is the thing to remember:** it is decided by
   the UA's heuristic about the user's **last input modality**, not by how focus was set, so a
   programmatic focus after a *click* does **not** match it and the ring did not paint. Caught by
   the harness on the first run. `#transfer-save` now also has a plain `:focus` rule, narrowly
   scoped because clicking that button saves and then disables it.
   **THE RING IS LEGIBLE, witnessed by the user in Firefox 158.0.1 on macOS, 2026-10-22** — the one
   thing no harness here could judge, since nothing reads computed styles for legibility. Still
   unexercised: Chromium (where `Highlight` resolves differently) and a dark system theme.

   **CORRECTED, 2026-11-12: THE SAVE BUTTON DESCRIBED ABOVE IS GONE, AND THIS IS NOW THE CURRENT
   STATE.** `#transfer-save`, its focus ring, its enablement from `hasUnsaved()` and the
   `showSaveFilePicker` route it never used are all removed. A receive now downloads through
   `<a download>` as soon as it completes, named `defaultLocalName(hostFile, host)`, and the
   status line reads `received <n> bytes; downloaded as <name>`. See the plan
   `docs/superpowers/plans/2026-11-12-web-receive-download.md` and `README.md`'s *Using the web
   gateway*.
4. **`transferUi.ts` NOW LIVES IN `packages/canvas`**, and both front ends import it by deep path.
   **The import map needs one specifier per shared module**, because one specifier cannot name two
   files. Streaming downloads are groundwork recorded in the spec and **deliberately deferred**.

**NEXT ACTION: ROADMAP ITEM (0e), WEB COPY AND PASTE.** It needs the same `ServerMessage` widening
this work introduced — returning the TEXT is a new server→client message, which the copy/paste spec
wrongly called a free ride. `protocol.ts`'s refusal of `transferText` is **load-bearing until it
lands**, for the reason `web/src/main.ts`'s unguarded `applyAction` call records.

**THE DIRECTION-LABEL DATA-LOSS DEFECT IS FIXED — it was the most dangerous item on this list and
it is done.** Spec `docs/superpowers/specs/2026-10-22-direction-labels-design.md`, plan
`docs/superpowers/plans/2026-10-22-direction-labels.md`, both executed.

The form reads `send: local to host` / `receive: host to local` through `frontend`'s
`directionLabel`, shared by all three front ends, and **opens on `send`**. `local` rather than the
`this browser` first proposed, because the TUI and GUI have no browser and `local` also matches the
`Local file` field label directly above it. No arrows: Fira Code ligates `->` and the TUI draws
ASCII only.

**DISPLAY ONLY, AND THAT IS THE CONSTRAINT TO REMEMBER.** `formKeywords` emits
`Direction=${value}` and `parseTransferKeywords` validates the literals, so a renamed VALUE would
emit `Direction=send: local to host` and be refused by our own validator. The stored values are
untouched and the wire bytes are identical — which is why **no live run was needed**, said
explicitly in `live-testing.md`.

**`parseTransferKeywords` DEFAULTS TO `send` TOO — A DELIBERATE BREAK WITH x3270, decided by the
user after an earlier revision of this work had deliberately kept the two apart.** x3270
initialises `receive_flag` true (`ft.c:319`); we default to `send` in the form *and* in a scripted
`Transfer(...)` that omits `Direction=`. **The reason:** people are far more likely to use
`IND$FILE` to get something INTO a historic S/370 system than to get it out, so the default should
reflect what the tool is for — and a form/parser disagreement is its own trap for anyone who learns
the tool through the form and then writes a script.

**THE RISK WAS ACCEPTED, NOT REFUTED, and is documented loudly rather than softened:** a script
written against x3270's default — or against ours from earlier the same day — now means the
OPPOSITE, and under `Exist=replace` that overwrites a host dataset. Documented at the default in
`transfer.ts`, as a README call-out, and in the one test that pins it. The superseded argument for
keeping them apart is preserved verbatim in the spec, because it is still the strongest case
against what shipped.

**This is the SECOND deliberate divergence from x3270 in that keyword block;** `Mode` defaults to
`binary` where x3270 sets `ascii_flag` true, because a wrong ascii default silently corrupts a load
module. Both are now called out together wherever either is mentioned.

**39 OF 48 `Transfer(...)` CALLS IN `cli/test/runner.test.ts` HAD BEEN RELYING ON THAT DEFAULT**
without naming it, and 23 tests failed the moment it moved — several with symptoms that named a
local file rather than a direction. **All 48 now state `Direction=` explicitly**, so none can
change meaning the next time a default moves, and the default has exactly one home
(`transfer.test.ts`'s `keyword defaults`). The repo's own `cli/scripts/*.txt` already followed that
discipline, which is why no shipped script changed meaning.

**Knock-on, and two harnesses caught it:** `applicable()` shows `Recfm` only on a send, so the form
now draws **seven** field rows on open rather than six. `transfer.mjs` went 9/10 and
`transfer-harness-flags.test.ts` went red on the same literal — the number is pinned in two places
precisely so it cannot be bumped on faith.

**REMAINING EXPOSURE:** naming the endpoints does nothing about a correct direction with a wrong
`Host file`, and there is still no confirmation prompt (x3270 has none either).

**ONE ITEM IS STILL WAITING ON THE USER:**
- **The keypad overlay is opaque and covers the screen**, so the effect of a key just pressed is
  invisible (`Ctrl-K` dismisses first). The user said they would decide how they want it changed.
  `keypadOverlay.ts` records that **opacity is LOAD-BEARING** — the TUI's keypad once let host text
  bleed into its chord column — so "make it translucent" has a recorded failure behind it.
  Smaller, corner-anchored, auto-dismiss, or docking are the options that do not.

**A NOTE CORRECTED 2026-10-22:** an earlier handoff claimed the **receive direction was blocked** by
Task 8's nothing-staged guard, with Browse disabled and a typed name refused. **That was wrong.**
`transferBoot.ts:427-436` returns on a receive *before* that guard, the Local file control is a
plain text input, and the live run received a file by typing the name. The guard is send-only
already. **Browse being disabled on a receive is correct** (`:358`): a browser cannot name a file
that does not exist yet.

## SUPERSEDED — NEXT ACTION, 2026-10-06

**THE KEYPAD IS REAL HTML CONTROLS IN BOTH FRONT ENDS — ALL TEN TASKS — AND IS MERGED TO `main`
AND PUSHED.** Branch `keypad-window`, 15 commits, merged `--no-ff` as `17ee7bb` and deleted.
**`main` at `17ee7bb`, PUSHED and in sync, THE ONLY BRANCH local and remote, tree clean.**
`git merge-base` equalled `main` exactly beforehand and the merge reported **exactly 15** commits,
all this work's — the check that once caught 44 unfinished commits riding along. Spec
`docs/superpowers/specs/2026-10-06-keypad-window-design.md`, plan
`docs/superpowers/plans/2026-10-06-keypad-window.md`.

A separate `BrowserWindow` in the GUI, an opaque in-pane overlay in the browser, both built from
ONE shared view (`canvas/src/keypadUi.ts`) over ONE shared table (`frontend`'s `KEYPAD_KEYS`).
`Ctrl-K` OPENS rather than toggling, a **View → Keypad** menu item makes it discoverable, every
button carries a tooltip, and nothing is remembered between runs. **The canvas keypad is deleted.**

**THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT ITSELF:** build and typecheck clean, **2324 tests in 99
files**, `shot.mjs` **2/2**, `keys.mjs` 19/17, `clicks.mjs` 9/10, `transfer.mjs` 10/10,
`select.mjs` 3/3, `browser-shot.mjs` **1/1**, `browser-keys.mjs` 13 chords/10 actions,
`browser-clicks.mjs` **9/9 (new)**, `pty-smoke.py` 12 PASS / 0 FAIL. **`drive-playback.py` and
`drive-e.py` were NOT run** — nothing here touches telnet negotiation or the stream layer, said
rather than implied.

**THE TEST COUNT FELL, AND BOTH NUMBERS ARE SEPARATE ON PURPOSE** (the recorded
merge-totals-hide-lost-tests trap): **−37 from the deletion** — 32 in `canvas/test/keypad.test.ts`
plus 5 in `drawlist.test.ts`'s keypad-region block — and **+3 added back**, against 2358 before.
The plan predicted 38; the real figure is 37, because that block held five tests and not six.
**The 37 were not bad tests**: `hitTestAt`'s pinned the inverse arithmetic at scale 3 with a
non-zero offset, which no Xvfb harness can reach. They went because their subject did.

**TWO GOLDEN CASES WERE DELETED, NOT REGENERATED, and that is a real loss of evidence stated
plainly: THE KEYPAD'S APPEARANCE IS NOW VERIFIED BY NOTHING.** Its behaviour is covered three ways
(`clicks.mjs`, `browser-clicks.mjs`, `keypadUi.test.ts` on all 48 pairs), but a capture of
system-font HTML is machine-dependent — the one thing that stops a golden reproducing, and the
reason this project blits its own atlas for the screen. `browser-shot.mjs`'s surviving case still
proves `renderer.ts` is genuinely shared rather than duplicated, which was always its purpose.

**FIVE THINGS WORTH CARRYING:**
1. **THE WEB HALF LANDED IN THE SAME CHANGE, which the plan and the idea doc both assumed it would
   not.** Once the keypad was HTML the view was shared outright and only the container differed, so
   building the gateway's separately would have meant writing it twice. The consequence: the canvas
   keypad ended with NO consumers rather than one, so it was deleted rather than left behind.
2. **`browser-clicks.mjs` IS NEW AND IS THE ONLY THING THAT LOADS THE WEB OVERLAY IN A BROWSER.**
   It found four defects the unit suite could not see, including `ui.css` styling `body` and
   **displacing the 3270 canvas by 15px** — which would have put every keypad and selection click
   off target in the browser, silently.
3. **A STALE `dist/` ARTIFACT FAILED A TEST.** `tsc` does not remove outputs for deleted sources,
   so `dist/keypad.js` outlived its `.ts`. Caught by `module-cycles.test.ts` rather than by a green
   run over dead code — the harness-passes-on-stale-artifacts hazard, inverted for once.
4. **THE GATEWAY'S `toggleKeypad` INTERCEPT IS NOW AN EMPTY `return` AND MUST STAY.** `applyAction`
   still throws on the kind, and `web/src/main.ts` calls it outside any try in a socket data
   handler. Deleting it ends the process on the first raw frame, which `integration.test.ts` sends
   by construction.
5. **`Attn` HAS AN UNFIXED PROTOCOL DIVERGENCE, found in Task 1 by reviewing a COMMENT.** We send
   `IAC BREAK` unconditionally where x3270 sends `IAC IP` on a TN3270E session. Recorded in
   README's *What is not implemented*; it needs a TN3270E host, which nothing here is.

**NEXT ACTION: ROADMAP ITEM (0c), THE WEB TRANSFER UI** — it needs its own spec, and the decision
it rests on was taken long ago: **real browser file I/O**, bytes over the WebSocket so "local file"
means the operator's machine rather than the gateway's. `packages/web/src/protocol.ts` still
refuses `transferForm` for exactly that reason, and its message gives it. Then **(0e) WEB COPY AND
PASTE**, which the copy/paste spec wrongly called a free ride — returning the TEXT needs a new
server→client message, since `ServerMessage` is `frame | error`.

**THE USER HAS COMMITTED TO BOTH BEFORE PACKAGING**, in their own words: *"we're still going to
need to implement copy/paste and the transfer form in the Web interface before we go to
packaging."* So the web gateway reaches parity with the GUI before anything is shipped. Both
`REFUSED` members in `web/test/integration.test.ts` leave that list when they land.

**NOTHING IS WAITING ON THE USER.**

## SUPERSEDED — NEXT ACTION, 2026-10-05 (end of day)

**GUI COPY AND PASTE IS BUILT — ALL TEN TASKS — AND IS MERGED TO `main` AND PUSHED.** Branch
`gui-copy-paste`, 9 commits, merged `--no-ff` as `d949243` and deleted. **`main` at `d949243`,
PUSHED and in sync, THE ONLY BRANCH local and remote, tree clean.** `git merge-base` equalled `main`
exactly beforehand and the merge reported **exactly 9** commits, all this work's — the check that
once caught 44 unfinished commits riding along. Spec
`docs/superpowers/specs/2026-10-05-gui-copy-paste-design.md`, plan
`docs/superpowers/plans/2026-10-05-gui-copy-paste.md`.

**THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT ITSELF:** build and typecheck clean, **2312 tests in
93 files** (from 2274 in 89), `shot.mjs` 3/3, `keys.mjs` 19/17, `clicks.mjs` 9/10, `transfer.mjs`
10/10, **`select.mjs` 3/3 (new)**, `browser-shot.mjs` 2/2, `browser-keys.mjs` 13/11, `pty-smoke.py`
**12 PASS / 0 FAIL**. **`drive-playback.py` and `drive-e.py` were NOT run** — nothing here touches
telnet negotiation or the stream layer, said rather than implied. **NO LIVE RUN AT ALL**, which is
the honest gap: see below.

**WHAT IT DOES.** Drag to select (rectangular), copy from an Edit menu — the app's first — with
**platform-split accelerators**: `Cmd-C`/`Cmd-V` on macOS, `Ctrl-Shift-C`/`Ctrl-Shift-V` elsewhere,
because **`Ctrl-C` is the Clear AID and stays Clear**. Paste types the clipboard in with x3270's
measured rules and **never sends Enter**. Non-display fields contribute a space, so a password
cannot be copied out.

**THE ONE THING STILL UNWITNESSED: A LIVE PASTE.** Offline evidence is complete and strong — the
Xvfb harness drives a real drag and reads the OS clipboard back, asserting exact text — but "a
38-character dataset name lands in TSO's `Option ===>` field" needs a TK5 userid and has not been
run. The recipe and what it must confirm (including that no Enter was sent) are in
`docs/live-testing.md` under *Executed so far*. **Probe the userids first and remember a failed TSO
run strands one.** macOS is also unverified, since no harness here can press `Cmd`.

**FOUR THINGS WORTH CARRYING, each of which cost real time:**
1. **THE PLAN HAD NINE DEFECTS AND THE SOURCE CAUGHT ALL OF THEM.** Two would not have compiled,
   one asserted an outcome that was simply wrong, three were caught by existing guards the plan
   never mentioned, and one would have **crashed the web gateway**. Details in the commits; the
   habit is the point, and it is the same one that found six plan defects in stage 2a.
2. **THE SPEC'S "the gateway gets copy FREE" WAS WRONG** — transmitting the action is free,
   returning the TEXT is not. `copy` is now rejected at decode beside `transferForm`, and **that
   rejection is load-bearing: without it the first browser copy ends the gateway process.**
3. **`select.mjs` IS THE ONLY COVER THE GESTURE HAS, and it was mutation-proved.** With the
   `mousedown` selection branch disabled, build, typecheck and all 2312 tests stay green while the
   harness reports `copied=false`. Do not trust the fast gate for anything in `renderer.ts`.
4. **ELECTRON 44's CLIPBOARD IS PROMISE-BASED.** `readText()` returns `Promise<string>`; the sync
   forms are gone from the typings. The plan assumed otherwise and would have pasted nothing.

**NEXT ACTION: (0b), THE GUI KEYPAD WINDOW**, which the user asked for in the same instruction that
ordered copy-paste first. **It is ready to spec and needs no brainstorming** — its four open
questions were answered on 2026-09-30, recorded in `docs/ideas/native-widget-dialogs-idea.md` and in
the parked-keypad note further down this file. **Read the transfer window first: it is the
precedent** — a second `BrowserWindow` with its own preload and its own bridge, the canvas window's
four-function bridge untouched — and its AS BUILT notes record what that shape costs.

**AND THE MENU BAR NOW EXISTS**, which (0b) was going to have to invent: `gui/src/menu.ts` is a
pure, unit-tested template function with `main.ts` installing it. The keypad's toolbar icon has
somewhere to go. That was the front-loading argument for this ordering and it has already paid.

## SUPERSEDED — NEXT ACTION, earlier on 2026-10-05

**THE ROADMAP IS REORDERED BY THE USER, 2026-10-05: GUI COPY AND PASTE COMES FIRST, AHEAD OF THE
GUI KEYPAD WINDOW.** The keypad window is not cancelled and not demoted in importance — it is the
item immediately after, and the user asked for both in one instruction: *copy-paste first, then the
keypad*. So where the section below says the next action is (0b), read **(0ab) copy and paste**
first.

**Why the insertion, in the user's words after using the shipped GUI:** *"it was disconcerting that
I could neither copy text out of the window, nor paste it in. Before we package the emulator, it's a
feature we need to have."* That is a **behaves-like-a-normal-application gap**, and it is the same
argument that put packaging ahead of graphics: a shipped app a first-time user cannot copy out of is
a worse first impression than one with no vector graphics. It belongs ahead of the keypad window
because the keypad is a *restyle of something that works*, while this is a *missing* capability.

**BOTH DOCUMENTS ARE WRITTEN AND NO QUESTION IS OPEN:**
- spec `docs/superpowers/specs/2026-10-05-gui-copy-paste-design.md` — approved by the user; scope,
  paste rule, selection shape, clipboard path and accelerators were all decided.
- plan `docs/superpowers/plans/2026-10-05-gui-copy-paste.md` — **ten tasks, TDD throughout**, pure
  units first: selection geometry (1), extraction and the password rule (2), the `copy` action (3),
  paste character rules (4), `just_wrapped` and both aborts (5), the menu (6), the renderer
  gesture (7), main's clipboard and paste wiring (8), the `select.mjs` Xvfb harness (9), docs and the
  full gate (10).

**FOUR FACTS FROM THOSE DOCUMENTS THAT AN IMPLEMENTER SHOULD NOT RE-DERIVE:**
1. **SELECTION IS NOT THE LIGHT PEN, and this is the load-bearing constraint.** `lightpen_select()`
   sends an AID and sets MDT, so a copy built on anything resembling it would **transmit to the host
   on every copy attempt**. x3270 keeps them apart deliberately. The light pen gets its own spec and
   nothing here touches it.
2. **A DRAW LIST HAS NO TEXT.** `DrawCell` is pixel geometry plus a CG-order atlas index, and
   `drawlist.ts:114` has already blanked a hidden cell's glyph. So **the renderer sends the
   RECTANGLE and main extracts**, because main already calls `resolve(snapshot)` every frame and
   that is where `text` and `hidden` both live. This keeps the canvas preload at four functions.
3. **PASTE SEMANTICS ARE MEASURED FROM `Common/kybd.c`, NOT RECALLED.** `\n` while pasting is
   **Newline (next field), NOT Enter** — conflating them would submit a half-filled panel to a live
   host. `\f` while pasting types a **SPACE**, where outside pasting it is Clear.
4. **`Ctrl-C` IS ALREADY CLEAR and stays Clear.** Accelerators are platform-split: **Cmd-C/Cmd-V on
   macOS**, **Ctrl-Shift-C/V on Linux**. "Ctrl-C copies when a selection exists" is recorded as
   REJECTED so it is not revisited — it makes a destructive AID conditional on invisible state.

**AND ONE NON-NEGOTIABLE:** `hidden` cells must never reach the clipboard. `ResolvedCell.text` is
still the real character when `hidden` is set, a copy feature is exactly how a password reaches a
clipboard, and this project has already shipped a diagnostic that printed a live password on its
first run. **That test must be mutation-verified**, along with the `just_wrapped` suppression and the
selection gesture.

**THEN (0b), THE GUI KEYPAD WINDOW** — unchanged and still ready to spec, four open questions
already answered, `docs/ideas/native-widget-dialogs-idea.md`; the transfer window is its precedent
and should be read first. Then (0c) the web transfer UI, (0d) the web keypad, and **(0e) WEB COPY
AND PASTE, added 2026-10-05**.

**AND ONE ORDERING CONSTRAINT THE USER SET THE SAME DAY: (0c) AND (0e) BOTH COME BEFORE PACKAGING.**
Their words: *"we're still going to need to implement copy/paste and the transfer form in the Web
interface before we go to packaging."* **(0e) IS NOT THE FREE RIDE THIS FEATURE'S SPEC CLAIMED** —
that claim was disproved while implementing (0ab), and the spec now carries the correction with its
three measurements. `copy` is rejected at decode for now, and **that rejection is load-bearing, not
cosmetic: without it the first copy from any browser ends the gateway process** and every other
operator's session with it.
**NOTHING IS WAITING ON THE USER.**

## SUPERSEDED — NEXT ACTION, 2026-10-04

**THE DFT DIAGNOSIS IS MERGED AND PUSHED: branch `dft-big-diagnosis`, 5 commits, merged `--no-ff`
as `389aae0` and deleted. `main` at `389aae0`, PUSHED and in sync, THE ONLY BRANCH local and remote,
tree clean, no stashes.** `git merge-base` equalled `main` exactly beforehand and the merge reported
**exactly 5** commits, all this work's — the check that once caught 44 unfinished commits.
**THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT ITSELF:** build and typecheck clean, **2274 tests in
89 files**, `shot.mjs` 3/3, `keys.mjs` 19/17, `clicks.mjs` 9/10, `transfer.mjs` 10/10,
`browser-shot.mjs` 2/2, `browser-keys.mjs` 13/11, `pty-smoke.py` 12 PASS / 0 FAIL, **and the LIVE
`live-transfer.py tso` 9/9 on the merge commit too** (`tso --big` scored 13/13 on the branch).
**`drive-playback.py` and `drive-e.py` were NOT run** — nothing in this work touches telnet
negotiation or the stream layer, said rather than implied.

**"TSO/DFT AT 200 KB" IS CLOSED AND IT WAS NEVER A DFT OR A SIZE PROBLEM.** 200 KB round-trips
byte-identically over DFT from the CLI *and* from the GUI transfer window. The faults were two
defects in the GUI live harness plus one measurement defect that kept the wrong diagnosis alive for
a day. Full account: `docs/live-testing.md`, *THE TSO SCENARIO IS FIXED*.

**NEXT ACTION: ROADMAP ITEM (0b), THE GUI KEYPAD WINDOW** — ready to spec, four open questions
already answered, `docs/ideas/native-widget-dialogs-idea.md`. **The transfer window is its precedent
and should be read first:** same shape (a second `BrowserWindow`, its own preload, its own bridge,
the canvas bridge untouched), and its AS BUILT notes record what that shape costs. Then (0c) the WEB
transfer UI (needs its own spec: real browser file I/O over the WebSocket) and (0d) the web keypad.
**NOTHING IS WAITING ON THE USER.**
**OVERTAKEN 2026-10-05: GUI COPY AND PASTE (0ab) GOES AHEAD OF (0b)** — see the START HERE section
at the top of this file. The keypad window is still the item after it.

**ONE THING WORTH CARRYING INTO ANY LIVE HARNESS WORK:** the offline replay probe
(`TN3270_GUI_REPLAY` + the action log) settled in one line what five live hypotheses could not, and
it costs **no TK5 userid**. Six userid-runs were spent on the live route first. Reach for it before
dialling a host — and remember a failed TSO run strands a userid, because its `host:logoff` is typed
into whatever wrong screen the failure left behind.

## SUPERSEDED — NEXT ACTION, end of 2026-10-01

**THE LIVE-VERIFICATION WORK IS MERGED TOO, 2026-10-02: branch `gui-live-transfer`, 6 commits,
merged `--no-ff` and deleted. `git merge-base` equalled `main` exactly beforehand and the merge
reported exactly 6 commits, all this feature's. THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT
ITSELF:** build and typecheck clean, **2258 tests in 89 files**, `shot.mjs` 3/3, `keys.mjs` 19/17,
`clicks.mjs` 9/10, `transfer.mjs` 10/10, `browser-shot.mjs` 2/2, `browser-keys.mjs` 13/11,
`pty-smoke.py` 12 PASS / 0 FAIL. **`drive-playback.py` and `drive-e.py` were NOT run** — nothing in
this work touches telnet negotiation or the stream layer, said rather than implied.

**THE GUI TRANSFER UI IS BUILT — ALL TEN TASKS — AND IS MERGED TO `main` AND PUSHED.** Branch
`gui-transfer-ui`, 19 commits, merged `--no-ff` at `a363d39` and deleted. The branch was cut from
`main` at `9d5fb42` and **`git merge-base` equalled `main` exactly before the merge**, per the
standing rule; **the merge reported exactly 19 commits, all of them this feature's**, which is the
check that once caught 44 unfinished commits riding along.

**State: `main` at the merge, PUSHED and in sync, THE ONLY BRANCH local and remote, tree clean, no
stashes. 2253 tests in 89 files (from 2157 in 82), build and typecheck clean.**

**THE GUI TRANSFER WINDOW IS NOW LIVE-VERIFIED ON VM/CMS, 2026-10-02 — branch `gui-live-transfer`,
NOT MERGED.** 249 bytes, both directions, **BYTE-IDENTICAL, reproduced twice**, confirmed by `cmp`
independently of the harness. New: `packages/gui/scripts/live-transfer.py`, and a `wait:TEXT` step on
the keys seam without which the GUI could not be driven against a host at all. **This is the CUT
engine (VM declines DDM); TSO/TK5 and its DFT path are WRITTEN AND UNRUN** — do not read the VM
result as covering DFT. Full results, four defects replay structurally could not find, and three
needle traps: `docs/live-testing.md`, *The GUI transfer window*.

**macOS IS CLOSED, BY THE USER, 2026-10-02 — AND IN ASCII MODE, which no scripted run here has ever
used.** They transferred to and from VM through the GUI on a Mac (and through the TUI), so the native
file chooser -- the one thing no harness on this box can drive -- is verified. **MVS was not reachable
from that Mac, so it is VM only.**
**READ WHAT ASCII MODE DOES AND DOES NOT PROVE:** `transfer.ts` puts `ASCII` (and `CRLF`) in the
`IND$FILE` command, so the **HOST** translates. Our local half -- CR/EOF suppression, codepage remap,
DBCS shift state -- **is not implemented**, exactly as `core/src/ft/cut.ts` says under *SCOPE: binary
mode only*. So host-side ASCII works end to end through this window; `upload_convert`/
`download_convert` remain unwritten and that docstring is still correct. ASCII mode also draws the
`Cr` field, which is inapplicable in binary and had never been exercised live.

**AND TSO/DFT IS DONE TOO, 2026-10-02: 9 of 9, 249 bytes BYTE-IDENTICAL, reproduced on HERC03 and
HERC04 with a clean in-run logoff. BOTH HOSTS AND BOTH ENGINES ARE NOW COVERED from this window** --
CUT on VM, DFT on TSO.

**ONE TK5 USERID IS STILL HELD AND NEEDS THE MVS CONSOLE: `HERC02`** -- `/c u=herc02` at the
operator console; nothing reachable from a TN3270 client will clear it.
**`HERC01`, `HERC03` and `HERC04` are FREE, verified by logon probe after the work.**
HERC01 and HERC02 were both stranded during the session; **HERC01 RELEASED ITSELF within the hour**,
which is worth knowing before anyone spends console time: a held TSO address space does eventually
time out, so re-probe before assuming a strand is permanent. The cause is worth knowing because it is cheap to avoid:
**`HERC03`/`HERC04` use `<password>`, not `<password>`** -- recorded in `docs/live-testing.md` since 2026-08
and not read until three runs had been spent, and a run that fails mid-logon never reaches its own
logoff. The scenario is now ordered so every earlier failure still falls through to the logoff.

**THE 200 KB ITEMS ARE DONE ON VM, 2026-10-02: 15 of 15 checks.** A real byte count CLIMBED in the
window (17 lines, `9898 → … → 204800`), the window **REFUSED to close** mid-transfer, Cancel was
enabled and the cancel landed at **73987 of 204800** -- genuinely mid-flight -- and the host obeyed
its next command afterwards. 200 KB round-tripped byte-identical. `live-transfer.py vm --big`.

**AND THAT RUN FOUND A BUG IN SHIPPED CODE: ANY DFT TRANSFER LONGER THAN 30 SECONDS WAS KILLED.** See
the corrected asymmetry note below. **Fixed, with two mutation-verified regression tests.**

**DIAGNOSED 2026-10-02 AND IT WAS NOT WHAT THIS SAID: "TSO/DFT AT 200 KB" WAS NEITHER A DFT PROBLEM
NOR A SIZE PROBLEM.** The paragraph below is kept because a reader who remembers it must find the
correction rather than its absence; every claim in it is wrong.

~~**STILL OPEN AND NOT DIAGNOSED: TSO/DFT AT 200 KB.** After the fix it still ends
`stalled ... 0 bytes` with **no progress events at all** -- so no DFT frames are arriving, which is
not the timer. **Zero bytes moved.**~~ Two leads, BOTH NOW MOOT: the TUI's 204800-byte TSO result
predates the `-ddm` default flip and was therefore **CUT**; and `-ddm off` forces CUT as a comparison.

**WHAT IS ACTUALLY TRUE, measured both offline and live the same day:**
- **200 KB round-trips BYTE-IDENTICALLY over DFT on TSO**, from the CLI against TK5: 35 DFT frames,
  **zero** CUT frames, at 43x80, `cmp` clean, `LISTDS` `VB 1024`, clean in-run LOGOFF. Both engines
  work at size and the protocol was never in question.
- **Our own stack was cleared OFFLINE first** (the cheap half, and it should always come first): a
  full 200 KB upload through a real `Session` with a fake socket answered 13 GETs, moved 204800
  bytes, fired 17 progress events, returned `ok:true`.
- **What fails is the GUI HARNESS'S TSO LOGON, at ANY size** -- `live-transfer.py tso` scores 4/9 and
  `--big` 5/13, and **the 249-byte run fails identically**, which is what retires "200 KB" from the
  description. `tso_logon` waits on `LOGON IN PROGRESS`, which TSO prints **onto the password panel**,
  so the needle matches a screen still protected and still logging on; its one Enter is consumed
  dismissing that, and `drain:***` then finds no `***` (the pending screen is the welcome banner,
  ending in a box border) so it presses nothing. `IND$FILE` is finally typed at a screen that has no
  such command -- hence zero DFT frames. `live-drive.py` survives the same needle only because its
  drain settles 3 s and loops 8 times.
- **The wrong diagnosis survived because the stall message read CUT's byte counter on a DFT
  transfer**, where it is zero by construction. "Zero bytes moved, so this is not the timer" came from
  a number that could not have said anything else. **Fixed** (`bytesMoved()` in `transferRun.ts`, and
  the same in the CLI's loop), with a mutation-verified test.

**THE DRAIN IS FIXED AND LIVE-VERIFIED: `drain:PROMPT>TARGET`** stops on the TARGET ARRIVING rather
than on the prompt vanishing. Live on TK5: `drained "***" after 2 Enter(s) -- reached "Primary
Option|USERID|BROWSE"`, where the old form pressed **0** and never got there. The target takes `|`
alternatives, which was a second real defect -- with a bare `>Primary Option` it reported `NEVER
REACHED` while the next step `saw "USERID"`. Mutation-verified tests; the one-needle spelling is
unchanged for other scenarios.

**BUT THE TSO SCENARIO IS STILL BROKEN, AND THE REMAINING DEFECT IS LOCATED: `X` DOES NOT EXIT THIS
ISPF.** The host says so itself -- after the `X` step the panel reads `INVALID OPTION SELECTED` with
`Option ===> IND$FILE GET 'HERC04.GUIXFER.BIN'` sitting in the field. **So typing WORKS; the whole
command arrived.** That retires three hypotheses: not the drain, not character case (uppercase was
tested and refuted), not an inhibited keyboard. `IND$FILE` runs only from `READY`, the session never
left ISPF, and every downstream failure follows from this one step.

**THE TSO SCENARIO IS FIXED AND LIVE-VERIFIED, 2026-10-03: `live-transfer.py tso` scores 9/9 and
`--big` round-trips 200 KB BYTE-IDENTICALLY OVER DFT** -- the exact thing this section used to call
broken. Both directions `done: 204800 bytes`, `cmp` clean, byte count climbing (`98142 -> 204800`),
the window refusing to close mid-transfer, and a clean in-run `LOGOFF` so no userid is stranded.

**TWO DEFECTS, and the second is the one that actually unblocked it:**
1. **`sendInputEvent` FOLDS CASE**, so `host:X` delivered a lowercase `x` -- fatal on ISPF, whose exit
   is `X EXIT`, invisible on VM where CP folds. Fixed with `modifiers: ['shift']` **and the `char`
   event kept**; both halves are required, and an earlier attempt that suppressed `char` stopped
   delivery entirely (reverted). **Proved OFFLINE with no host and no userid** -- replay plus the
   action log printed `{"kind":"type","text":"x"}` for `host:X`.
2. **THE CLEAR WAS AN AID THAT RACED THE HOST REPAINT.** `host:` sent Ctrl-C before every command;
   Clear erases the screen and the host repaints, so on an ISPF menu that was already up and unlocked
   the characters went out mid-rebuild and `Option ===>` came back EMPTY. The contrast proved it: the
   FORM's own text lands in that same field reliably because `primeAndType` uses purely LOCAL
   operations (`home`/`eraseEOF`/`typeString`) and sends no AID. Clear is now conditional on
   `oia.isInhibited() || !screen.isFormatted()`, keeping it for VM's `MORE...` and skipping it at a
   prompt.

**FIVE HYPOTHESES WERE TESTED AND REFUTED FIRST** (drain ordering, harness letter case, a keyboard
lock, window focus, `actionForKey`), and **the offline replay probe is what ended the guessing** --
reach for it before a live run: six TK5 userid-runs were spent on the live route first. Details:
`docs/live-testing.md`, *THE TSO SCENARIO IS FIXED*.

**TWO HARNESS CHECKS WENT BLIND ON THEIR OWN OUTPUT while this was fixed** -- the logoff matchers are
written lowercase (`host logoff`) and TSO's step is now `host:LOGOFF`, and a new `clear=` line made
`next()` take the decision line instead of the result line. Both now case-insensitive and requiring
`->`. What they stop reporting is a stranded userid, so both are tested.

**SUPERSEDED BELOW — the intermediate reading, kept for its refutations.**

**THE PANEL HAS BEEN READ IN FULL** (the dump is ~1900 chars now, up from 240 -- the truncation was
itself hiding the answer) and it says `X EXIT  Terminate ISPF`. **So the step is not sending the wrong
command; the keystrokes are not arriving as typed.** Two captures bracket it: with plain characters a
command DOES reach the field (`Option ===> IND$FILE GET 'HERC02...'`, host answers `INVALID OPTION
SELECTED`); with `modifiers: ['shift']` the field came back EMPTY and the host said nothing at all --
**strictly worse, so that change was REVERTED rather than shipped.**

**FIVE HYPOTHESES TESTED AND REFUTED on this one step** -- drain ordering, harness letter case, a
keyboard lock after Clear, window focus, and `actionForKey` not mapping letters (tested directly: `x`,
`X`, `$`, `'` and Shift-held all map correctly). Each is recorded with its refutation in
`docs/live-testing.md`, *The TSO scenario is STILL broken*, so a sixth attempt does not repeat the list.

**NEXT PROBE IS OFFLINE AND NEEDS NO USERID, which is the point:** the working/failing split is
`keyCode: 'Enter'` (works, via `drain:`) versus a literal character (reaches the field but folded), and
adding a modifier array breaks delivery outright. That is a `sendInputEvent` spelling problem in the
`host:` step -- `keyspec.ts` already documents that an invalid `keyCode` is delivered as an EMPTY event
rather than refused, and **`host:` is the one path that bypasses `parseKeySpec`**. Drive `host:`-style
sends under `TN3270_GUI_REPLAY` with the action log on and see which spellings produce a `type` action
at all. **Six TK5 userid-runs were spent on the live route**; each failed run strands one, because
`host:logoff` is typed into the same wrong screen.

**RE-PROBE THE USERIDS BEFORE SPENDING CONSOLE TIME:** `HERC02` released itself overnight and
`HERC01` within the hour on 2026-10-01, so a strand here is usually temporary. Type the userid at the
VTAM panel and compare `IKJ56425I ... IN USE` against `ENTER CURRENT PASSWORD FOR`. **The user cleared
all four from the operator console on 2026-10-02 on request, which unblocked the drain verification;
all four were spent again by the runs that followed.**

**THE NEXT ACTION IS EITHER (a) THE ISPF-EXIT FIX above -- located, one panel capture from being
understood, needing one free TK5 userid -- or (b) ROADMAP ITEM (0b), THE
GUI KEYPAD WINDOW** — ready to spec,
`docs/ideas/native-widget-dialogs-idea.md`, its four open questions already answered. **The transfer
window is its precedent and should be read first:** same shape (a second `BrowserWindow`, its own
preload, its own bridge, the canvas bridge untouched), and its AS BUILT notes record what that shape
costs. **NOTHING IS WAITING ON THE USER.**
**OVERTAKEN 2026-10-05: the answer is now neither of those two.** GUI COPY AND PASTE (0ab) is the
next action, spec and plan both written; the keypad window follows it. See START HERE at the top.

**THE WEB TRANSFER UI IS THE OTHER OUTSTANDING HALF AND NEEDS ITS OWN SPEC** — roadmap item (0c).
The user's decision stands: **real browser file I/O**, bytes over the WebSocket so "local file"
means the operator's machine. `packages/web/src/protocol.ts` still refuses the action, and its
message now gives the *durable* reason rather than the expired one — see below.
**NOTHING IS WAITING ON THE USER.**

## Finishing the GUI transfer branch — DONE, merged 2026-10-01

**THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT ITSELF, not only on the branch**, as this repo's
practice requires: build and typecheck clean, **2253 tests in 89 files**, `shot.mjs` 3/3,
`keys.mjs` 19 chords/17 actions, `clicks.mjs` 9 buttons/10 actions, `transfer.mjs` 10/10,
`browser-shot.mjs` 2/2, `browser-keys.mjs` 13 chords/11 actions, `pty-smoke.py` 12 PASS / 0 FAIL
exit 0. **`npx tsc --build --force packages/gui packages/web` first, which is mandatory after a
merge** — it rewrites mtimes and the GUI *and* web staleness guards redden on that alone; forcing
only `gui` has failed `browser-keys.mjs` before.

**`drive-playback.py` AND `drive-e.py` WERE NOT RUN, and the reason is that nothing in this work
touches telnet negotiation or the stream layer.** Said plainly rather than implied, because "the gate
was green" must never cover a subset without naming it.

**WHAT WAS GATED ON THE BRANCH, re-measured after the pre-merge review fixes:** build and typecheck clean;
**2253 tests in 89 files** (was 2239 in 88 — the new file is `gui/test/transferSeamIpc.test.ts`, and
the last test is the TUI stale-error fix);
`shot.mjs` 3/3; `transfer.mjs` **10/10** (was 9/9 — one new check, see below);
`keys.mjs` **19 chords/17 actions**; `clicks.mjs` 9 buttons/10 actions; `browser-shot.mjs` 2/2;
`browser-keys.mjs` 13 chords/11 actions; `pty-smoke.py` 12/12.

**TWO DEFECTS THE PRE-MERGE REVIEW FOUND AT THE IPC SEAM, both operator-visible, both fixed:**

- **A transfer that completed *synchronously* left the form permanently claiming `transferring`, on
  the SUCCESS path.** `transferUi.ts`'s `start()` awaited `deps.submit` and only then armed
  `isRunning`, so an ending that arrived during the await was overwritten by the submit that started
  it (`startTransfer` can call `onDone` before returning, and a `webContents.send` issued inside an
  `ipcMain.handle` handler reaches the renderer *before* the `invoke()` resolves). Cancel and Start
  were both dead for the window's life. `start()` now announces the transfer *before* the await and
  treats `isRunning` as the latch, which is the shape `transferWindow.ts`'s `startRun` already used.
- **A session dropping mid-CUT-transfer at 24x80 left the form stuck, then told it a lie.**
  `shutdown` sent no `transfer:done` ("there is nobody left to tell" — true for a quit, false for a
  disconnect), and the cancel throws `not connected` on its way to the driver's `finish`, so `onDone`
  never fired. 30 seconds later the driver's own frame timer reported `press Attn or Clear: host may
  still be transferring` at a host that was gone. `shutdown` now takes a `ShutdownReason`, sends an
  honest ending for `'sessionLost'` only, and bumps `generation` so the stale timeout is dropped.

**WHY 2239 TESTS DID NOT CATCH EITHER: nothing composed the two halves.** Both were individually
green and individually correct. `transferSeamIpc.test.ts` instantiates `createTransferUi` and
`createTransferController` together over an ordering-controlled seam, and is the file to extend when
a new interleaving appears — *an ordering it does not encode is an ordering nobody checks*.

`transfer.mjs`'s tenth check drives a field edit *after* the refused submit. It covers the liability
the first fix introduces (the refusal arm must clear the flag it armed) and is the nearest a headless
run can get to the bug itself — replay forces a refusal, so the harness can never see a *completed*
transfer. Confirmed to redden: 8/10 with that clearing mutated out of the built renderer.

**WHAT IS NOT DONE:** the gate has **not** been re-run on a merge commit (this repo's practice is to
re-run it there, not only on the branch — and to say which subset was run when it is a subset), and
**`drive-playback.py` and `drive-e.py` were not run at all** because nothing on this branch touches
telnet negotiation or the stream layer. That reasoning should be stated rather than implied if the
merge is taken.

**WHAT HAS NO LIVE WITNESS, AND THIS IS THE HONEST LIMIT OF THE WHOLE BRANCH: no transfer has been
driven from this window against a real host.** The protocol is live-verified from the TUI (DFT on
TK5 at 43x80, CUT on VM, bytes identical both directions) and this work adds a *renderer*, not
transfer logic — but the window itself has only ever run in **replay** mode against a committed
trace. Four by-hand items are OPEN in `docs/live-testing.md` under *The GUI transfer window*, and
they are labeled as not-run rather than implied. **The teardown runs there use a FAKE
`startTransfer`, so they prove `cancel` is REACHED, not that the right bytes reach the wire.**

## What the GUI transfer work delivered, 2026-10-01

**`Ctrl-T` (or the `Xfer` keypad button) opens a real `BrowserWindow` with HTML controls**, its own
preload and its own five-function bridge. The canvas window's four-function bridge is **untouched**,
so `renderer.ts` stays shared with the web gateway. New files in `packages/gui`: `transfer.html`,
`src/transferUi.ts` (the form logic, DOM **injected**, plus `caretAfterEdit`), `src/transferBoot.ts`,
`src/transferPreload.cts`, `src/transferWindow.ts` (the controller, Electron injected), and
`scripts/transfer.mjs`. The shared model and driver are reused **unchanged**.

**`CTRL-T WAS DEAD AND THE FAST GATE WAS GREEN BY PERMISSION`** — `canvas/src/keys.ts` had no `t` in
its CTRL table, so the chord emitted **no action** while the `Xfer` button worked (a click goes
through `KEYPAD_KEYS`, never that table). `canvas/test/keys.test.ts` *exempted* it, and the
exemption's own comment said **"THIS ENTRY IS WHAT SHOULD BE DELETED when that lands"**, with the
`checked` counter as the mechanism that stopped it being forgotten. **That mechanism worked.** This
touches code **shared with the web gateway**: a browser user pressing Ctrl-T now gets a per-client
error frame rather than nothing, which is safe (`protocol.ts` throws at decode, `web/src/main.ts`
catches every decode failure per-socket) and is a second route to an answer the `Xfer` button could
already produce. **Whether the web side should ignore it instead is stage (0d)'s call.**

**THE GATEWAY'S REFUSAL REASON WAS CORRECTED, because it had expired.** It said "the gateway has no
transfer UI", which stopped being true the moment the GUI had one; it now gives the reason that was
always the real one — a browser transfer would write to the **gateway's** filesystem, not the
operator's. **AND NO TEST PINNED THE OLD WORDING AT ALL**, so the suite stayed green through the
change: `integration.test.ts`'s `REFUSED` loop asserts only `toContain(kind)`, which both wordings
satisfy. A test now pins the *reason*, mutation-verified against the old string.

**AND THE PLAN'S CLAIM ABOUT WHY IT MUST THROW WAS FALSE.** It said an unhandled throw there "ends
the gateway process and every other operator's session with it." `web/src/main.ts:151-154` wraps
`decodeClientMessage` and answers **every** decode failure with a per-socket error frame and a
`return`. The real hazard is one line lower: **`applyAction` at `main.ts:228` sits outside any try
inside a socket data handler** — which is exactly why `toggleKeypad` needs an interception above it
and `transferForm` does not. So throwing at decode is the **safe** half of the two. `keys.ts:89-95`
had already recorded the correct answer, and the plan contradicted it.

**EIGHTEEN-ODD DEFECTS WERE FOUND EXECUTING THIS PLAN, NEARLY ALL IN THE PLAN** — the same ratio as
every feature here. **Every one is written up in that plan's `PROGRESS / AS BUILT` section; read it
before re-deriving anything.** The five worth knowing cold, because each would have shipped:

1. **`ui?.running()` SHIPPED A BLANK WINDOW.** It appears three times in the plan's `render`, which
   `createTransferUi` calls **synchronously**, so `ui` is in its temporal dead zone — and
   **optional chaining does NOT guard a TDZ read.** The module throws partway through evaluation,
   no listener attaches, and the console is **empty**. Proven by building the plan's verbatim file
   and **loading it in real Electron under Xvfb**: `rows painted: 0`. **No unit test here could
   catch it — there is no `document` under vitest.** When the untestable file is the one that cannot
   be tested, **load it**.
2. **THE FORM WAS UNUSABLE FOR ITS MAIN JOB.** `render` does `replaceChildren()` on every model
   change and a text input routes every keystroke through `ui.type`, so typing one character blurred
   the input and **the second character went to `<body>`.**
3. **THE WINDOW WAS UNCLOSABLE AND THE APP UNQUITTABLE, TWICE OVER.** `onDone` **can fire
   synchronously** (`transferRun.ts:358-361` says so and an existing test drives it), so the plan's
   `isRunning = true` *after* the call set it on a transfer that had already ended. And `cancel`
   **can throw** (`not connected`), which out of `before-quit` stops the quit.
4. **THE FOURTH INSTANCE OF THE RECURRING TEARDOWN BUG WAS REAL, and the spec predicted it.**
   **Closing a child `BrowserWindow`'s PARENT destroys the child and fires `closed` WITHOUT EVER
   FIRING `close`**, so closing the terminal window mid-transfer never reached the close guard:
   `cancel` was called **zero** times with `session.dft` still set. **`before-quit` LOOKS like the
   backstop and is not** — `closed` runs first and has already nulled the state it would act on. A
   second missing path: the session dropping underneath left the window refusing **every** close.
   All four paths now reach `cancel`, and **the test asserts ORDER rather than presence**, because
   moving `shutdown()` after the clear is a silent no-op that a presence check would pass.
5. **A HARNESS THAT WOULD HAVE HUNG FOREVER, AND CHECKS THAT PASSED VACUOUSLY.** Nothing made the
   client exit under a transfer-only seam; the plan's `no did-fail-load` lookahead is **true on
   empty output**; `fields=\d+` matches `fields=0`, which is precisely the blank window the harness
   exists to catch; and the plan's step names `path=`/`host=` **are not field ids** — `host` is the
   TSO/VM **cycle** field, so `host=HARNESS.DATA` echoed `tso` and would have produced a
   plausible-looking PASS from a form where nothing was typed.

**AN ASYMMETRY RECORDED ON 2026-10-01 AS CORRECT-BY-DESIGN, AND IT WAS A BUG — FIXED 2026-10-02.**
The claim was that `onProgress` is reached only from the CUT frame handler so a silent DFT transfer is
normal. The silence was real; calling it normal was wrong. **The same missing hook meant nothing
re-armed the 30-second per-frame deadline during a DFT transfer, so ANY DFT TRANSFER LONGER THAN 30
SECONDS WAS KILLED** by a timer meant to detect a stalled CUT host — message
`stalled: no CUT frame from the host within 30s, 0 bytes`, in which nothing was stalled and nothing
was speaking CUT. `Session` now emits `transferProgress` per accepted DFT frame (Open included) and
`transferRun.ts` re-arms on it. **Two regression tests, mutation-verified.** Only a 200 KB live run
could find it; every 249-byte transfer finished inside the window.

**A DIVERGENCE THIS WORK CREATED IN THE TUI, ~~AND DID NOT FIX~~ — FIXED 2026-10-01 on the user's
instruction, before the merge.** `app.ts` left `transferState.error` set on its success path, and
there the stale error shadowed the status line for the **whole** running transfer and the `done:`
line after it — **worse than the GUI's was**, because `statusLine` recomputes from the phase every
draw and `error` outranks it. Reproduced directly: with `error: 'keyboard locked'` and
`phase: 'running'`, `statusLine` returned `"keyboard locked"`.
**Reachable with no intervening edit** — submit while the keyboard is locked or the session is
briefly not in 3270 mode, let the condition clear, press Enter again. **That is what makes it
reachable at all:** `setFieldText`/`cycleField` both write `error: undefined`, so any *accepted* edit
clears the message by accident, and only a transient refusal needs no edit to recover from.
**Fixed beside the `transferPhase = 'running'` assignment, not in `statusLine`, so both front ends
clear it at the same moment** — the GUI does it at the same point in `transferUi.ts`'s `start()`.
**Pinned by a test that flips `is3270Mode` mid-test and submits twice with nothing typed between**,
mutation-verified: removing the clear reddens exactly that one test and nothing else.

**TWO NUMBERS IN THE PLAN HAD ALREADY EXPIRED when it was executed**, which is worth expecting
rather than discovering: the baseline was 2157 in 82 and not 2156 in 82, and
`frontend/dist/transferForm.js` is **9139** bytes and not 9141 — both moved by the
ellipsis-ligature fix. **The guard test asserts the IMPORTS and not the size**, which is why it
survived the drift.

**SPELLING CONVENTION, set 2026-09-30: THIS REPO USES US ENGLISH.** Identifiers, comments, test
names, scripts and docs were swept (~1,500 occurrences, 146 files, merged at `6063e0f`). **THREE
EXCEPTIONS ARE DELIBERATE and each looks like a missed rename, so check before "finishing" any of
them:**
1. **`Color.GREY` / `COLOR_NAMES[0xfe] = 'grey'`** — `grey` is x3270's CANONICAL spelling
   (`Common/glue.c:1041-1042` marks `Gray` as the alias, in x3270's own comment), and these names
   interface with the implementation we are conformance-tested against. Long note in
   `packages/core/src/palette.ts`.
2. **`licence` at `README.md:1249`** — IBM's own wording for the GA23-0059 licence.
3. **`colour` in `packages/fixtures/**/*.trace` headers** — recorded evidence; those files carry
   their own regeneration command and `render.test.ts:840` warns that a differing number means the
   conversion differs.

**TWO branches were merged `--no-ff` and deleted**: `gui-transfer-ui-and-tui-fixes` (7 commits, at
`cee46bb`) and then `ellipsis-ligature-fix` (1 commit, at `5c7d04e`). **The merge base was checked
before each and equalled `main` exactly**, so no branch dragged in work of another's — see
[[branch-from-the-target-not-the-desk]] for why that is checked every time.

**THE FULL GATE WAS RE-RUN ON THE FIRST MERGE COMMIT ITSELF, not only on the branch:** build and
typecheck clean, 2156 tests in 82 files, `shot.mjs` 3/3, `keys.mjs` 18 chords/16 actions,
`clicks.mjs` 9 buttons/10 actions, `browser-shot.mjs` 2/2, `browser-keys.mjs` 13 chords/11 actions,
`drive-playback.py` 10/10, `pty-smoke.py` 12 PASS / 0 FAIL exit 0. **The second merge (`5c7d04e`,
2157 tests) re-ran build, typecheck, the suite and `pty-smoke.py` only** — it touches one string in
`transferOverlay.ts`, which no golden or browser harness renders, so the canvas harnesses were not
re-run. Said plainly rather than implied, because "the gate was green" should never cover a subset
without naming it.

**BUDGET — READ BEFORE SIZING ANYTHING.** 2026-09-30 ended at about **$1910 of the $2000 monthly
total**, so the last day of the period was deliberately spent on a spec, a plan and three small fixes
rather than on starting a ten-task implementation that would have stranded mid-flight.
**2026-10-01 00:00 UTC starts a FRESH 30-day budget**, so whoever picks this up has a full
allowance and should run `/spend` for the live number rather than extrapolating from this line.

**THREE THINGS FOUND ON 2026-09-30 THAT ARE NOT IN THE PLAN, in descending order of how much time
they would waste if rediscovered:**

1. **A PARTIAL TUI BORDER IS NOT A BUG IN `layout()` — CHECK THE TERMINAL EMULATOR FIRST.** A report
   of missing left verticals at 179x40 with a 27x132 screen was chased for a while and is
   **iTerm2**: it reproduced there and NOT under macOS Terminal with the same binary, host and
   geometry. At that size the render is provably correct (corners at columns 23 and 156, 132 dashes,
   verticals on all 28 rows, nothing scrolled into history — verified by feeding real renderer output
   to pyte). `docs/live-testing.md` now has a *When the terminal EMULATOR is the variable* section
   with two self-contained repro cases. The user is filing upstream.
2. **`layout()` DOES have a real, separate wart, and it is DELIBERATE — do not "fix" it.** The two
   axes are gated independently, so 0 spare columns gives both horizontal rules and NEITHER side, and
   +1 gives a left side only. Kept on the user's explicit call (option C of three offered) because a
   rule still shows where the screen begins and ends, and at 0-1 columns there is nowhere for a wall
   to go. **Pinned by two tests** in `packages/tui/test/render.test.ts`, mutation-verified — raising
   the left gate to `slackH >= 2` reddens them.
3. **DO NOT DIAGNOSE RENDERING FROM A COPY-PASTE.** A pasted screen arrived with a 245-character
   line, mismatched dash counts between its own borders, and missing verticals the code cannot emit.
   Use `script` and replay through pyte; **BSD `script` takes the command POSITIONALLY and has no
   `-c`**, which is the better form anyway because it execs directly instead of running an
   oh-my-zsh prompt into your capture. Full recipe in the runbook, Step 2.

**ALSO PARKED 2026-09-30: the user does not like the shipped keypad** — *ugly* and *modal* strongly,
awkward-to-aim somewhat, and **footprint explicitly NOT a concern**, which is the useful part because
it rules out "make it smaller". Likely answer is the same native-window treatment the transfer form
is getting. `docs/ideas/native-widget-dialogs-idea.md` records why it is a SEPARATE spec: the keypad
is shipped and shared with the web gateway, so changing the GUI **splits** a converged feature, and
`clicks.mjs` clicks by label through canvas coordinates a native window would not have.
**ITS FOUR OPEN QUESTIONS WERE ANSWERED THE SAME DAY, SO IT IS READY TO SPEC** — no brainstorming
needed, go straight to `writing-plans`' predecessor and then a spec. The answers: **the web gateway
FOLLOWS LATER** (so nothing in `canvas/src/keypad.ts` is deleted); **`Ctrl-K` stays a hotkey**, joined
by an x3270-style **toolbar keyboard icon**, which implies **the MENU BAR the connect dialog needs
anyway**; **`clicks.mjs` gets rewired to real DOM buttons**, keeping its by-LABEL property; the **four
otherwise-unreachable keys keep a route**; and **no persistence yet** (x3270 remembers via its
`keypadOn` resource, but that needs preferences the GUI lacks). The user's principle for the whole
job: ***if in doubt, do what x3270 does*** — and x3270 has **FIVE** keypad placements, of which
`integral` is the one we currently ship. Appearance should be **native, not X-ish**, and the arrows /
Home / Tab / Newline may want **real icons**, which the 3270 atlas cannot supply.

**THE WEB GATEWAY'S TRANSFER REFUSAL IS NOW THE OUTSTANDING HALF**, and the user's decision is that
it needs **real browser file I/O** — bytes over the WebSocket so "local file" means the operator's
machine, not the gateway's. That is a new protocol message pair, chunking, and a `TransferFiles` over
the socket. **Its own spec, not a rider on the GUI plan.** Plan Task 10 corrects
`packages/web/src/protocol.ts`'s message, which currently gives a reason ("the gateway has no
transfer UI") that stops being true the moment the GUI has one.

**THE FULL GATE WAS RE-RUN ON THE MERGE COMMIT ITSELF, not only on the branch:** build and typecheck
clean, 2121 tests in 82 files, conformance+golden 12/12, `pty-smoke.py` 12/12,
`drive-playback.py` 10/10, `drive-e.py` 10/10, `shot.mjs` 3/3, `keys.mjs` 18 chords/16 actions,
`clicks.mjs` 9 buttons/10 actions, `browser-shot.mjs` 2/2, `browser-keys.mjs` 13 chords/11 actions.

**THE MERGE HAD TWO CONFLICTS, both in `packages/core/src/session.ts`, both additive, and one of them
IS SEMANTIC — worth knowing if anything ever needs re-doing there.** `main`'s pending-AID work and the
branch's DFT work touched the same two functions. In `handleClose` both teardown lines were kept. In
**`answerRead` the ORDER MATTERS: the DFT retained-frame short-circuit must come FIRST**, because a
Read Modified arriving mid-upload has to replay the retained bytes and must never fall through to a
pending-AID screen scrape — that would hand the host a screen where it expects its frame.
**Mutation-verified on the resolution itself:** moving the guard after the read reddens the two replay
tests. **And the merge was verified beyond the suite total**, because 2121 matches the branch alone
while `main` had added tests of its own: all five pending-AID tests were confirmed present by name and
run green against the merged code.

**DFT FILE TRANSFER IS LIVE — the thing this whole branch existed to produce.** Against MVS 3.8j TK5
at **43x80**, a geometry CUT refuses outright: **11 `FileTransferData` frames, ZERO CUT frames, 249
bytes byte-identical in both directions**, with the request types decoding as the protocol predicts
and our DDM unit (`00 0c 81 95`) witnessed on the wire. Until this branch,
`Session.startDftTransfer` had no caller outside tests and no DFT frame had ever reached a wire.
**The VM/370 CUT control passes unregressed.** Both runs and their qualifications:
`docs/live-testing.md` *Executed so far*.

**READ ONE QUALIFICATION BEFORE QUOTING THE CONTROL: VM issued no Read Partition on that run, so we
never sent it the DDM unit** (`grep -c "81 95"` is 0 there against 36 on TK5's). The control proves
the CUT path is unregressed; it does NOT prove VM declines DDM. That second claim is settled by the
2026-09-25 `ddm-probe-vm.txt` runs, which did get the unit onto the wire. **So whether a host asks
for a Query at all varies between sessions — check that grep before reading any run as evidence
about DDM.**

**THE TWO-BRANCH SPLIT IS RESOLVED — `main` now carries both halves of 2026-09-28's work** (the
pending-AID fix and the graphics docs), so the standing "check `git merge-base` before merging to
`main`" caution no longer has a second long-lived branch to guard against. **Keep the rule for next
time:** branching off the wrong base once dragged 44 unfinished DFT commits onto `main`, caught only
because a two-commit branch reported 46 merged. This merge was checked that way and reported exactly
60, all of them the feature's own.

**THE DFT PLAN IS NOW COMPLETE TOO — ALL TWELVE TASKS.** Task 11 (the spec's deliberately-open
question) and Task 12 (the merge) were both closed 2026-09-29; each carries an AS BUILT note in
`docs/superpowers/plans/2026-09-24-dft-file-transfer.md`. **Task 11's answer, because it decides item
1 below:** `Recfm`/`Lrecl` ride through unchanged and TSO honors both (`VB 1024` / `VB 80` / `FB 80`
over DFT, three cases), while the `Open`'s record size is **16367 in all three** — `16384 - 17`, our
own advertised `DFT_BUF` less DFT's frame overhead, and x3270 only traces it. Reproduce with
`packages/cli/scripts/dft-lrecl-tso.txt`, which carries the answer in its header.

**WHAT REMAINS, in the order the work suggests:**
1. ~~`Transfer()`'s `BufferSize` keyword and `SessionOptions.dftBufferSize`.~~ **DONE 2026-09-29.**
   `Transfer(BufferSize=N)` now sets the DFT frame size and it is the SAME number advertised in the
   DDM Query Reply, read from the in-flight transfer (x3270's own design, `sf.c:890-897`).
   **This fixed a live bug**: the drivers passed no `bufferSize`, so the engine always chunked by
   16384 while the advertisement used whatever the session was given — reachable, and measured at
   32× apart. **Verified live**: `BufferSize=512` moved MVS's own `Open` record size to **495**
   (= 512 − 17) while un-keyworded transfers in the same session stayed at 16367.
   **`SessionOptions.dftBufferSize` is still reachable from no flag** — deliberately; it is the
   programmatic default, and a `-dft-buffer-size` flag would be additive if ever wanted.
2. **A transfer UI for GUI and web.** `transferRun.ts` now lives in `frontend` precisely so those two
   are renderers rather than rewrites. **SPLIT IN TWO ON 2026-09-30 on the user's decision, and the
   GUI HALF IS DONE — all ten tasks, 2026-10-01, on branch `gui-transfer-ui`, 14 commits, NOT
   MERGED.** Spec `docs/superpowers/specs/2026-09-30-gui-transfer-ui-design.md`, plan
   `docs/superpowers/plans/2026-09-30-gui-transfer-ui.md`, whose `PROGRESS / AS BUILT` section
   records the eighteen-odd defects found executing it. See the START HERE section.
   **THE WEB HALF IS NOW THE OUTSTANDING PIECE AND NEEDS ITS OWN SPEC** — the user's call is real
   browser file I/O over the WebSocket, so that "local file" means the operator's machine.
   The gateway half remains a **security decision first**: `web/src/protocol.ts` still refuses the
   `transferForm` action, because a browser-initiated transfer moves bytes between the host and the
   *gateway's* filesystem, not the operator's. **Its MESSAGE was corrected 2026-10-01** — it used to
   say "the gateway has no transfer UI", which the GUI's arrival falsified — and **no test pinned the
   old wording**, so the suite stayed green through the change. One now pins the reason.
3. ~~The `-ddm` default flip.~~ **DONE 2026-09-29, on the user's instruction — DFT plan Task 12
   Step 4, the last step of that plan.** DDM is now advertised by default and `-ddm off` restores
   the old behavior. **BLAST RADIUS MEASURED BEFORE COMMITTING, as the plan required: exactly 6
   tests in 3 files, every one a deliberate assertion about the default** and none incidental —
   so the flip was bounded rather than hopeful. All six are expectation updates that now pin BOTH
   polarities. **The real risk it carries: a DFT-capable host will now choose DFT, so the CUT path
   gets less live exercise.** `-ddm off` is what keeps every pre-flip CUT measurement in
   `docs/live-testing.md` reproducible, and there is a test pinning that specifically, because if
   it broke that evidence would become unverifiable rather than merely old.
   **LIVE-VERIFIED ON BOTH HOSTS, with NO `-ddm` flag on either command line — which is the whole
   point, since before the flip those exact lines produced zero DFT frames.** TK5: 37 `81 95` on
   the wire, 18 DFT frames, zero CUT frames, three transfers. VM/370: zero DFT frames, CUT
   throughout, 249 bytes byte-identical, `LOGOFF AT` reached. **Read VM's result with its
   qualification** — it issued no Read Partition, so it was never offered DDM; a session with its
   exact flags *does* advertise when asked, so its choice of CUT is about VM not asking.
4. **A HELD TSO USERID ON TK5 IS FREED WITH `/c u=<userid>` AT THE MVS OPERATOR CONSOLE** — the
   user's answer, 2026-09-29. A run that does not reach `LOGOFF` leaves the address space alive in
   `WAITING FOR RECONNECT`, and **a fresh logon cannot recover it**: TSO refuses rather than
   reconnecting (unlike VM/370), and `LOGOFF` typed at the `Logon ===>` prompt is read as a userid.
   `HERC01` was left held this way and **has since been freed with that command and verified** — it
   reaches the password prompt again, and the console log shows `IS PURGED`. **No userid is held
   now**; all four (`HERC01`–`HERC04`) are available. Full recipe, the console-log evidence and why
   `/FORCE` is a last resort: `docs/live-testing.md`, *Freeing a held TSO userid on TK5*.
5. **ROADMAP REORDERED BY THE USER, 2026-09-29 AND AGAIN 2026-09-30 — read the FINAL order below and
   not the reasoning in isolation, because two passes on the 29th already changed each other.**

   **THE 2026-09-30 CHANGE: FOUR UI PIECES COME FIRST, ahead of everything that was previously next.**
   The order is now:

   **(0a) the GUI transfer UI** — ~~specced and planned~~ **DONE 2026-10-01, MERGED `--no-ff` at
   `a363d39` and pushed**, `docs/superpowers/plans/2026-09-30-gui-transfer-ui.md`;
   **(0ab) GUI COPY AND PASTE — INSERTED HERE BY THE USER 2026-10-05, AND BUILT THE SAME DAY**
   on branch `gui-copy-paste` (all ten tasks; gate numbers in START HERE above; live paste still
   unwitnessed), ahead of the keypad window. Spec and plan are both written and approved:
   `docs/superpowers/specs/2026-10-05-gui-copy-paste-design.md` and
   `docs/superpowers/plans/2026-10-05-gui-copy-paste.md` (ten tasks). **It is not one of the
   two-features-×-two-front-ends four** — it is a fifth item, which is why it is lettered (0ab)
   rather than renumbering them. It earns the position on the same argument that put packaging ahead
   of graphics: *"before we package the emulator, it's a feature we need to have"*, and the keypad
   window is a restyle of something that already works where this is missing capability. It also
   front-loads the MENU BAR, which (0b) needs for its toolbar icon anyway, so the ordering pays
   twice. **The light pen is NOT part of it and gets its own spec** — `lightpen_select()` sends an
   AID, so a copy built on it would transmit on every copy attempt;
   **(0b) the GUI keypad WINDOW** — **BUILT 2026-10-06, AND IT TOOK (0d), THE WEB KEYPAD, WITH
   IT IN THE SAME CHANGE.** That was not the plan: both the plan and the idea doc had the web
   following later. Once the keypad was real HTML the view was shared outright
   (`canvas/src/keypadUi.ts`) and only the container differed -- a window in Electron, an overlay
   in the browser -- so doing the gateway separately would have meant writing the view twice. The
   consequence is that the CANVAS keypad ended with no consumers rather than one, and was deleted.
   **So (0d) is done too, and the four UI pieces are now three.** Original entry follows:
   ready to spec,
   `docs/ideas/native-widget-dialogs-idea.md`, and its four open questions are already answered
   (see the parked-keypad note below). **The transfer window is its precedent and is worth reading
   first**: a second `BrowserWindow` with its own preload and its own bridge, the canvas window's
   four-function bridge untouched, which is exactly the shape (0b) wants — and its AS BUILT notes
   record what that shape costs, including that a browser-loaded module's import graph must close
   and that the untestable boot file must be LOADED rather than reasoned about;
   **(0c) the WEB transfer UI** — needs its own spec: real browser file I/O over the WebSocket;
   **(0d) the WEB keypad window** — ~~follows the GUI's, per the user's answer that the gateway
   comes later~~ **BUILT 2026-10-06 ALONGSIDE (0b), see above.** The "gateway comes later" answer
   was given when the web keypad was expected to stay canvas-drawn; the user's 2026-10-06 decision
   made it an HTML overlay, which made it the same work as the GUI's rather than a second job;
   **(0e) WEB COPY AND PASTE — ADDED BY THE USER 2026-10-05, and it is NOT the free ride the
   copy/paste spec claimed.** The spec said the gateway got copy free because `sendAction` already
   crosses the socket; implementing (0ab) disproved it. Transmitting the action is free, returning
   the TEXT is not: `ServerMessage` is `frame | error`, `bridgecore.ts` has no clipboard among its
   four functions, `web/static/` is one `index.html`, and the browser's renderer holds a `DrawList`
   whose cells carry a CG-order atlas glyph and NO character — so the gateway would extract onto its
   own machine. It needs a new server→client message plus a `navigator.clipboard` write in the
   bridge. **`copy` is REJECTED at decode for now, beside `transferForm`, and that rejection is
   load-bearing: `applyAction` throws on it and `web/src/main.ts:229` is outside any try inside a
   socket `data` handler, so without it the first browser copy ENDS THE GATEWAY PROCESS and every
   other operator's session.**

   **THE USER'S ORDERING DECISION, 2026-10-05: (0c) AND (0e) BOTH LAND BEFORE PACKAGING** — in their
   words, *"we're still going to need to implement copy/paste and the transfer form in the Web
   interface before we go to packaging."* So the web gateway reaches feature parity with the GUI
   before anything is shipped to a first-time user, which is the same argument that put the four UI
   pieces ahead of oversize: a packaged app whose browser front end cannot copy or transfer is the
   first impression packaging exists to avoid. Both `REFUSED` members in
   `web/test/integration.test.ts` leave that list when these land, and each becomes an interception
   in `main.ts`;

   then the previously-agreed list, unchanged in content and order:
   **(a) oversize + `IBM-DYNAMIC`**, **(b) local model-switching**,
   **(c) packaging — macOS, Linux and WINDOWS**, **(d) PS + VMGIF**,
   **(e) vector graphics (GOCA)**, **(f) printer sessions LAST**.

   **WHY THE GROUPING IS THE POINT, and not just four items that happened to arrive together:** each
   of the four is one of TWO features × TWO canvas front ends, and the shared halves already exist —
   `frontend/src/transferForm.ts` + `transferRun.ts` for transfers, `frontend/src/keypad.ts` for the
   key table. Doing all four consecutively means the GUI's answer is still in hand when the web one is
   written — **and (0a) landing on 2026-10-01 is the first evidence that the grouping pays: the GUI
   transfer window reused `transferForm.ts` and `transferRun.ts` UNCHANGED and added a renderer, so
   the web half (0c) now has a worked example of the same split rather than a design to re-derive.**
   This is exactly the argument the user used on 2026-09-29 for pairing oversize with local
   model-switching (*"both imply the users doing unpredictable things with their windows"*, and both
   drive the one `Screen.resize()` path). **The reverse ordering is what would cost: interleaving these
   with oversize would mean deciding twice what a native-window front end looks like.**
   **It also front-loads everything the MENU BAR touches** — the keypad's toolbar icon needs one, and
   so does the connect dialog — so the window chrome is settled before packaging puts it in front of a
   first-time user.
   **Three pieces of the user's reasoning, all worth carrying because each is a judgement about what
   the tool is for rather than about effort:**
   - *"Without graphics it's still a pretty useful tool, but without packaging, it's very difficult
     to run"* — which is why packaging leads the graphics work.
   - **Oversize then went AHEAD of packaging**, so that strange screen sizes exist in the first
     packaged build a user ever sees. A shipped app that cannot do the geometry an operator's host
     asks for is a worse first impression than a shipped app without vector graphics.
   - **LOCAL MODEL-SWITCHING FOLLOWS `IBM-DYNAMIC` IMMEDIATELY AND SHIPS BEFORE PACKAGING TOO**, on
     the user's reasoning that the two belong together because both *"imply the users doing
     unpredictable things with their windows"*. **This restates their own call of 2026-09-17**
     ("probably right after `IBM-DYNAMIC`"), which a later reorder had dropped — so it is a
     consistent preference, not a new one.
     **AND THE CODE AGREES, which makes it an architectural coupling rather than a UX resemblance:
     `Screen.resize()` is the single mechanism both features drive**, and today it has exactly four
     callers (`session.ts:1156`, `:1205`, `stream/execute.ts:340`, `:346`) — all in `core`, all
     HOST-driven, i.e. EW/EWA and BIND/UNBIND. Oversize and model-switching both add the first
     CLIENT-driven resizing to that same path, so they will hit the same questions about what
     invalidates a renderer and what a mid-session geometry change does to a formatted screen. Doing
     them apart means answering those twice.
     **HONEST LIMIT, the user's own: neither is particularly testable on anything reachable here.**
     TK5's TSO issues a Read Partition to any `-E` client, which is the one live path
     `IBM-DYNAMIC` has; a CLIENT-initiated switch has no host that reacts to it. Expect the
     verification to be unit tests, the playback oracle and by-hand GUI runs rather than a live
     witness — and say so rather than implying a host confirmed it.
   - **Printer sessions moved to LAST despite being cheap**, because *"GDDM can involve printers and
     plotters as output devices"*, so printing is likely CONVOLVED with the graphics work.
     **`docs/goca-reference-notes.md` supports this from the other direction**: the primary GOCA
     reference is the **AFP edition, bound to MO:DCA and IPDS — printers** (its line 24-29), and the
     3270 binding is precisely what diverges. Doing printers first would mean building an SCS/3287
     path and revisiting it once GOCA lands. **Cheap is not the same as first.**
   **WINDOWS IS A NEW TARGET and it is cheap for the GUI: nothing here is POSIX-specific.** Zero
   native dependencies anywhere (workspace-internal deps only, Electron the single external), the
   `node:` builtins used are all cross-platform, and there is **not one `process.platform` branch in
   `packages/*/src`**. **A Windows TUI is a different and much worse proposition — see *A Windows
   TUI* below.**

## A Windows TUI — asked 2026-09-29, and the honest answer is "don't"

**THE ELECTRON GUI ON WINDOWS IS CHEAP AND WORTH DOING. A WINDOWS TUI IS NOT, AND THE USER'S OWN
INSTINCT ("although I'm not sure that's really very useful") IS RIGHT.** Recorded here so the
question is not re-opened from scratch.

**WHY THE GUI IS CHEAP — measured, not assumed:**
- **Zero native dependencies.** Every package depends only on other workspace packages; Electron is
  the single external one. Nothing to rebuild per platform, which is what usually makes
  cross-platform Electron packaging painful.
- **No `process.platform` branch anywhere in `packages/*/src`.** Not one.
- The `node:` builtins used across all packages are `crypto`, `fs`, `http`, `https`, `net`, `path`,
  `readline`, `stream`, `tls`, `url`, `zlib` — every one cross-platform.
- The renderer is a canvas blitting a baked glyph atlas, so it does not touch platform fonts at all.
  That is already proven portable in a stronger sense than Windows requires: `browser-shot.mjs` shows
  the served page and the Electron app producing **byte-identical** pixels.

**So the GUI's Windows cost is almost entirely packaging-and-signing, not code** — the same work as
the macOS/Linux targets, plus a code-signing certificate and whatever CI matrix runs it. It should
share one packaging task rather than be a separate item.

**WHY A WINDOWS TUI IS DIFFERENT, AND WHERE THE COST ACTUALLY IS.** The TUI is not
platform-independent the way the rest is, and the problems are not in our code:
1. **`SIGWINCH` DOES NOT EXIST ON WINDOWS.** `app.ts:362` is the only resize signal, and Node does
   not emit it there. Terminal resize would need a different mechanism entirely, and resize is not a
   nicety here — it drives `tooSmall`, the 24x80 floor, and every overlay's geometry.
2. **`SIGHUP` does not exist either**, and `SIGINT`/`SIGTERM` are emulated with different semantics
   (`app.ts:356`). Those three are what guarantee `restore()` runs; without them a crash leaves the
   console in raw mode, and the recovery this file documents — `stty sane` typed blind — is not
   available on Windows.
3. **`setRawMode` and the escape-sequence renderer** (`render.ts:174`, `const ESC = '\x1b['`) work on
   Windows Terminal and on ConHost with VT processing enabled, but **not** on older consoles, and
   "which console is the user in" is not something we can detect reliably.

**THE REAL ARGUMENT AGAINST IT, though, is not the porting cost — it is that the TUI's whole reason
for existing is already met on Windows by other means.** It exists for operators on a remote shell
with no display. A Windows user has the GUI, and a Windows user who wants a terminal client has
WSL — where the **existing** TUI runs unmodified, since WSL is Linux. So the port would serve only
"native Windows console, no WSL, no GUI", which is a narrow set.

**IF IT IS EVER WANTED ANYWAY**, the cheap version is: keep `SIGWINCH` where it works and poll
`stdout.columns`/`rows` on Windows behind the one platform branch this codebase currently does not
have; accept that abnormal-exit restore is best-effort there; and require Windows Terminal rather
than detecting console capabilities.

**THERE IS A WINDOWS BOX, AND KNOWING WHAT IT IS AND IS NOT MATTERS (user, 2026-09-29): a gaming
machine, not a development environment.** So separate the two uses, because they need very different
things from it:

- **TESTING A PACKAGED BUILD needs almost nothing of it.** That is the point of shipping an installer:
  download, run, connect. No toolchain, no Node, no repo. **So the Windows packaging target is
  testable today** — build the installer here (or in CI), carry it over, and the box is a perfectly
  good end-user test rig precisely BECAUSE it is not set up for development. That is the more
  faithful test anyway: a dev machine has a toolchain that can mask a missing runtime dependency.
- **DEVELOPING OR DEBUGGING ON WINDOWS needs it set up**, which is the cost a Windows TUI would carry
  on top of the porting work above — and the TUI is the one thing whose problems (signals, raw mode,
  console capabilities) can only be diagnosed *on* the platform, not from here. That remains the
  argument against it.

**So: the packaging target is unblocked and should include Windows. A Windows TUI stays out**, and
this is now a decision about usefulness rather than about tooling — the WSL argument above is what
settles it, not the absence of a machine.

## The 2026-09-28 state, kept for the work below

**EVERYTHING FROM HERE TO THE NEXT `##` HEADING WAS WRITTEN ON 2026-09-28 AND ITS "NEXT ACTION" IS
SUPERSEDED.** Tasks 5-8 are done; see *START HERE* above. The git facts below are also stale — the
branch has moved from `01889c0` to `e202892`+ and the test count from 2093 to 2121. What is still
current and worth reading is the pending-AID record, the branch-base trap, and the graphics notes.

**THE TWO BRANCHES HOLD DIFFERENT HALVES OF 2026-09-28'S WORK, DELIBERATELY, AND THIS IS STILL
TRUE.** `main` carries ONLY the pending-AID fix; the graphics docs and this plan are here, because
`docs/goca-reference-notes.md` and `docs/ideas/composite-model-idea.md` do not exist on `main`.
**Check `git merge-base` before merging anything to `main`** — branching off the wrong base once
dragged 44 unfinished DFT commits onto it (caught by a two-commit branch reporting 46 merged;
reversed, never pushed).

**DONE ON 2026-09-28, in order:** the pending AID (jumped the queue on the user's call — a correctness
gap in shipped code, not a feature), the HOD + 3192G ROM graphics fold, this plan, and Tasks 1-4.
Each task's commit message carries its own AS BUILT detail; do not re-derive it.

**DONE FIRST, ON THE USER'S CALL: the pending AID** (branch `pending-aid`). It jumped the queue
because it is a correctness gap in shipped code rather than a feature. A host-initiated Read
Modified / Read Modified All / Read Buffer answered with a hardcoded `0x60` regardless of what the
operator had pressed; x3270 keeps the byte in its `aid` global and passes it to all three reads
(`ctlr.c:635,641,647`). **The consequence that made it worth doing now: `buildReadModified`'s
short-read branch was UNREACHABLE from the host path**, so pressing Clear and letting the host poll
sent a full screen scrape under the wrong AID instead of the bare AID byte. **2085 tests in 81 files
(from 2075), build clean, all four clear sites and the read site mutation-verified.**

**WHY IT CAME UP: a video the user found** (<https://youtu.be/-NAT_K7ng6A>, from ~42:00) on using
host-side Read Modified polling to build responsive 3270 applications, with a table of five terminal
obligations cross-referenced to x3270's `ctlr.c`. **Four of the five we already met** — answering a
read with no key pressed, the SBA+data field scan, and the short-read *logic* — and the fifth was
this. **A worry that turned out NOT to apply: the TUI needs no listener thread.** The socket handler
and `stdin.on('data')` (`tui/src/app.ts:369`) are independent event-loop registrations and nothing in
`tui` or `frontend` blocks synchronously, so an unsolicited read arriving mid-typing was already
handled — and it is handled in `core`, so all four front ends get it. **Still absent, and moot until
SSCP-LU data is implemented: x3270's `IN_SSCP && aid_byte != AID_ENTER` guard** (`ctlr.c:756-758`).

**State, 2026-09-28: branch `dft-file-transfer`, 47 commits, tree clean, no stashes. 2085 tests in
81 files, build and typecheck clean.** The full gate was re-run: conformance+golden 12/12,
`drive-playback.py` 10/10, `pty-smoke.py` 12/12, `drive-e.py` 10/10, `shot.mjs` 3/3, `keys.mjs`
18/16, `clicks.mjs` 9/10, `browser-shot.mjs` 2/2, `browser-keys.mjs` 13/11.

**`main` IS NO LONGER UNTOUCHED — IT CARRIES THE PENDING AID (`1702c93`, not pushed).** The code
fix went to `main` on its own because nothing in it depends on DFT; the graphics docs stayed here,
because `docs/goca-reference-notes.md` and `docs/ideas/composite-model-idea.md` do not exist on
`main` at all. So the two branches hold different halves of one session's work, deliberately.
On `main` the numbers are **1981 tests in 78 files (from 1971)**.

**A PROCESS TRAP WORTH NOT REPEATING: `pending-aid` was branched off `dft-file-transfer`, not
`main`, and merging it to `main` silently dragged 44 commits of INCOMPLETE DFT work (Tasks 1-9 of
12) onto it.** Caught because the merge reported 46 commits for a two-commit branch; reversed with
`git reset --hard` since nothing was pushed. **Check `git merge-base` before merging to `main` when
more than one long-lived branch is in play.**

**A THIRD HOST, PUBLIC, AND IT SPEAKS TN3270E (user, 2026-09-25): `144.208.193.156:3270` — "Blue
Iron Terminal Server", `bits` v0.18.0.** A read-only probe negotiated TN3270E **end to end with an LU
name assigned** (`IBM-3278-4-E`, LU `PYTN0001`, functions `(none: basic TN3270E)`), issued a **Query
LIST** in the ALL form, and drove **EraseWriteAlternate at 43x80** cleanly. **This is the
live-verification path stage 2b has never had** — both Hercules hosts REFUSE option 40 — so the
standing "no live witness for the TN3270E negotiation" qualification can be retired for the
negotiation once a real run is recorded. **IT IS SOMEONE ELSE'S MACHINE: no scripted or unattended
logons, no transfer tests, nothing resembling probing, and NOT in any harness `npm test` or a gate
runs.** Constraints and what it does not give us are in `docs/live-testing.md` *Executed so far*.

**Both Hercules hosts are UP and both do 43x80: VM/370 CE on 3270 (rebuilt by the user today) and
MVS 3.8j TK5 on 3271.** VM is the CUT control and its control run PASSES; TK5 is the DFT reference
host. Note `@MOD4` selects nothing on the rebuilt VM — irrelevant, since plain `-model 3278-4-E`
gets 43 rows.

**DFT Tasks 1-9 of 12 are done. Task 10 is blocked ONLY by the spec above** (nothing selects DFT:
`startDftTransfer` has no caller outside tests, and `runner.ts` builds a `CutTransfer`
unconditionally). Tasks 11-12 consume Task 10's trace.

**A SECOND PARKED IDEA (user, 2026-09-29): RENDER AS SVG RATHER THAN RASTERIZING —
`docs/ideas/svg-renderer-idea.md`.** GOCA's orders map largely onto SVG elements, so the character
grid becomes glyph placement and we rasterize nothing; browsers and Electron both render SVG happily.
**It pairs with the composite-model idea below** and would delete a whole vector-rasterizing layer we
would otherwise write with no oracle. **THE QUESTION IT MUST ANSWER FIRST, and the reason it is parked
rather than adopted: this project's renderer evidence is PIXEL-EXACT BITMAP HASHING**, which is what
lets `browser-shot.mjs` prove the renderer is shared rather than merely similar — and `shot.mjs`
explicitly forbids pixel tolerances. SVG text is not bitwise reproducible and font smoothing abandons
that property deliberately. **Settle it BEFORE the GOCA work, which is where it would pay off, rather
than during.**

**AN IDEA PARKED FOR FUTURE BRAINSTORMING (user, 2026-09-25):
`docs/ideas/composite-model-idea.md`** — an explicit terminal type for a 3270 **that never existed**:
`IBM-DYNAMIC` sizing, the **full GOCA set including `Box`**, 3279-S3G-class PS, and the antialiased
TrueType font as the default on that model only. Downstream of everything currently scheduled, since
it *composes* those features. **Not designed and not scheduled** — but it is the only coherent target
for capabilities that otherwise have no device to aim at, which matters because vector graphics has
neither an oracle nor a live witness. The file lists the six questions a session must answer, the
sharpest being whether it is a fifth row in `KNOWN_MODELS` or a **capability bundle**, since it changes
four unrelated things.

**Graphics is roadmapped after PS and now has FIVE references (was three; two arrived 2026-09-28)** —
GOCA S544-5498-01, GA23-0059-07 in text form, the public-domain `j3270` (43 agreeing opcodes), **IBM's
Host On-Demand order-support matrix, and a 3192G ROM disassembly** (`$HOME/blueglass — 3270 Graphics
& SNA Research Findings.md`, @MK). See `docs/goca-reference-notes.md`, section *A THIRD AND FOURTH
READING*. **The ROM is a different KIND of evidence from the rest — measured firmware, not a
specification's intent** — and it closes the coordinate origin (center pel 360,191, Y up; the 720x384 drawing area is a hardware fact, not a ROM one),
confirms Arc and character angle/shear are honored, and supplies firmware-exact image rules with
error codes. **Two lessons generalise: a support matrix documents a CLIENT, not a device** (HOD leaves
Arc blank for the 3192-G while the firmware has a handler), and **`Box` is now settled as absent from
the 3270 binding by three independent sources**, which corrects `docs/ideas/composite-model-idea.md`.
**Still missing: GA18-2177, GA18-2535, blueglass's own `GRAPHICS_DATA_STREAM.md` holding the ROM
addresses (NOT on this box — ask the user), and there is still no live witness or x3270 oracle.**

## SUPERSEDED — end of 2026-09-25 (the spec was awaiting review; it is now approved)

**WAITING ON THE USER: they are reviewing
`docs/superpowers/specs/2026-09-25-transfer-protocol-selection-design.md` and will respond
MONDAY 2026-09-28.** Kept because it records that the three-day gap and cold start were anticipated,
and because the state it describes (37 commits on `dft-file-transfer`, 2075 tests) is the baseline the
pending-AID work was measured against.

## SUPERSEDED — earlier on 2026-09-25

**ON BRANCH `dft-file-transfer`, PUSHED, 24 commits, tree clean. `main` is at `b37ffdf`, untouched.
2075 tests in 81 files, build and typecheck clean.** Tasks 1-9 of
`docs/superpowers/plans/2026-09-24-dft-file-transfer.md` are **done**; the full gate was re-run this
session: conformance+golden 12/12, `drive-playback.py` 10/10, `pty-smoke.py` 12/12, `drive-e.py`
10/10, `shot.mjs` 3/3, `keys.mjs` 18/16, `clicks.mjs` 9/10, `browser-shot.mjs` 2/2,
`browser-keys.mjs` 13/11.

**NEXT ACTION: WRITE AND EXECUTE A NEW TASK THAT WIRES `Transfer()` TO DFT. NOTHING SELECTS IT
TODAY.** The DFT engine, the structured-field plumbing and the Read Modified hook are all built and
verified, but `Session.startDftTransfer` has **no caller outside tests** and `runner.ts` constructs a
`CutTransfer` unconditionally, refusing non-24x80 at `runner.ts:454` before a byte goes out. The live
run against TK5 at 43x80 therefore produced **zero DFT frames** — it never reached the wire. Tasks 10,
11 and 12 all depend on that run, so the whole tail is blocked. **This is a gap in the plan, not a
defect in the code**, and it survived nine tasks because every engine test calls `startDftTransfer`
itself — the tests supply the call the product is missing.

**The design decision that task turns on, and it is already answered by x3270: THE CLIENT DOES NOT
CHOOSE THE PROTOCOL — THE HOST DOES.** `ft_running(true/false)` merely *reports* which arrived
(`ft_cut.c:440`, `ft_dft.c:175`, read once at `ft.c:556`). So the honest shape is a transfer that can
be either, with the first inbound frame deciding — which means `runner.ts`'s poll loop cannot assume
CUT frames, and the existing 24x80 refusal must stay reachable for a CUT-only host. Also still set by
nothing: `Transfer()`'s `BufferSize` keyword and `SessionOptions.dftBufferSize`. All four front ends
reach transfers now, so the choice belongs in shared code rather than in `runner.ts` alone. The full
blocker note, with all four open decisions, is at the top of Task 10 in the plan.

**Then Task 10 proper.** `packages/cli/scripts/dft-tso.txt` is committed, correct as written, and
carries its own judging criteria. **Judge it by TRACE:** `FileTransferData(0x0012,38B)` is the line to
grep for — DFT frames now name their request type, where the `-ddm` probe could only report
`unknownSF(0xd0,38B)`. A successful transfer proves nothing on its own now that both protocols end in
a transferred file. **VM/370 was DOWN this session (port 3270 closed; only TK5 on 3271 was up), so the
VM control — "DDM advertised does not break a CUT host" — is still unmeasured.**

**Read the AS BUILT section of every task 4-9 before re-deriving anything.** They record a real bug
that shipped in Task 3 with green tests (the `Open` offsets are NOT x3270's minus 3 — `GET16` does not
advance its pointer, so `dft_open_request` receives a pointer already at struct offset 3), four
mutation checks that passed **vacuously** while their targets were load-bearing, and that `TRANS03` is
a **prefix** match rather than equality — an equality test would have reported every successful live
transfer as a failure.

## SUPERSEDED — NEXT ACTION as of 2026-09-24

**`main` is at `d1e3919`, pushed, the only branch, tree clean, no stashes.** The `ddm-probe` branch
was merged `--no-ff` and deleted local and remote; the docs commits after it went straight to
`main`, which is the precedent for docs-only work here.

**THE DFT SPEC IS WRITTEN AND ITS TASK 1 — THE PROBE — IS BUILT, RUN AND MERGED.** Spec
`docs/superpowers/specs/2026-09-24-dft-file-transfer-design.md`. Gate on the merge commit:
typecheck clean, **1971 tests in 78 files, unchanged** — a default-off capability has zero blast
radius, and confirming that *is* the test.

**NEXT ACTION, IN ORDER.** (1) **The user still owes the spec a review.** (2) Then write the
implementation plan with `writing-plans`. The state machine (`core/src/ft/dft.ts`), the wire
constants, the inbound plumbing and the Read Modified hook are **not started**.

**THE FINDING, MEASURED NOT PREDICTED, AND IT CORRECTED TWO SPECS AND THE README: MVS/TSO OFFERS
DFT.** "Both Hercules hosts speak CUT" was a property of *our advertisement*, not of the hosts. The
client does not choose CUT or DFT — the host does, on seeing a Query Reply (DDM) unit, QCODE
`0x95`, which **we had never sent**. The probe held everything constant but that one byte of
advertisement: TK5 with `-ddm off` round-tripped 249 bytes over CUT with zero `0xd0` frames, and
with `-ddm on` sent **four**, decoding as `TR_OPEN_REQ` at exactly the two lengths
`dft_open_request` accepts, and both transfers timed out at 0 bytes. VM/370's MECAFF declines and
stays on CUT, so it is the control. **So stage 2 has a live witness on TSO after all** — TK5 is the
reference host, VM the control.

**TWO TRAPS THIS PROVED, both worth carrying.** (1) **The FAILING transfer is the POSITIVE result
today, and the direction INVERTS once a parser exists** — afterwards both paths end in a
transferred file and only the trace tells them apart. Judge by trace. (2) **`Trace(on)` alone puts
nothing in the log; `TraceText` is required** — without it the VM run's "no `0x95`" reading was
about our own logging, not about VM. **Verify your own advertisement reached the wire before
concluding anything about a host.**

**WHAT `-ddm` IS AND IS NOT.** Single-dashed, **default off**, all four front ends, following
`-bind-image` exactly. Default off is what preserves CUT's live witnesses on both hosts. It is a
**measurement instrument, not a feature**: turning it on makes a host offer a protocol we cannot
parse. It flips to default-on once DFT works. **AND IT DID, 2026-09-29 — see *START HERE*; this
paragraph is the 2026-09-24 state and its last sentence is now history rather than a plan.** **It has NO unit test** — zero of the 78 test files
mention DDM — so its only evidence is the two committed probe scripts
(`packages/cli/scripts/ddm-probe-{vm,tso}.txt`) and the unchanged test count. Pinning the unit's
bytes is a stage-2 task. **`SessionOptions.dftBufferSize` exists and nothing sets it**; wiring it
to `Transfer`'s already-parsed-and-ignored `BufferSize` keyword is also stage 2.

## The 2026-09-23 state, for the work below

**MERGED AND PUSHED: `main` was at `35273d7`, the only branch, tree clean.** All 10 tasks done, and
the FULL GATE was re-run on the merge commit itself -- build/typecheck clean, **1971 tests in 78
files**, and **all eight by-hand harnesses** (`shot.mjs` 3/3, `keys.mjs`, `clicks.mjs`,
`browser-keys.mjs`, `browser-shot.mjs` 2/2, `pty-smoke.py` 12/12, `drive-e.py` 10/10,
`drive-playback.py` 10/10). The `synthetic-ispf-keypad` golden was regenerated for the 48th `Xfer`
button, confirmed by eye first. Spec
`docs/superpowers/specs/2026-09-22-interactive-file-transfer-design.md`, plan
`docs/superpowers/plans/2026-09-23-interactive-file-transfer-tui.md`.
**EVERY TASK CARRIES AN `AS BUILT` SECTION — READ THOSE BEFORE RE-DERIVING ANYTHING THE PLAN
CLAIMS.** They record roughly twenty defects, and the split is worth knowing: **the plan's prose was
usually right about the design and wrong about the details**, and **three of the defects were in my
own tests rather than in the code** — a test that passed against the very bug it named.

**WHAT SHIPPED: `IND$FILE` IS REACHABLE FROM AN INTERACTIVE FRONT END FOR THE FIRST TIME.** `Ctrl-T`
in the TUI opens a ten-field form; `Enter` starts the transfer, `Esc` closes it, and closing
mid-transfer **aborts** rather than abandoning. New: `packages/node-files` (a package holding only
`TransferFiles` over `node:fs`), `frontend/src/transferForm.ts` (the pure model, shared so stage 3's
GUI is a renderer and not a rewrite), `frontend/src/transfer.ts` (the validator, MOVED out of `cli`),
`tui/src/transferOverlay.ts` and `tui/src/transferRun.ts`, plus a public `CutTransfer.cancel` in
core.

**THE GATE, MEASURED ON THE BRANCH (not on a merge commit yet — that is Task 10):** build and
typecheck clean, **1970 tests in 78 files** (from 1869 in 74), `pty-smoke.py` **12/12 exit 0**.
**LIVE-VERIFIED ON BOTH HOSTS IN BOTH DIRECTIONS — VM/CMS 2026-09-23 (29/29 steps), MVS/TSO
2026-09-24 (26/26).** The same 249-byte binary round-tripped **byte-identically** on each, with the
hosts' own `LISTFILE`/`LISTDS` as independent checks (`V 80` on CMS, `VB 1024 BLKSIZE 1028 PS` on
TSO). Reproduce with `live-drive.py vmxfer` / `tsoxfer`, both committed, then `cmp`. **An earlier
draft of this section said NO FILE HAD CROSSED A REAL HOST; that is now false.**
**MID-FLIGHT CANCELLATION IS ALSO VERIFIED, 2026-09-24**, which was the last unwitnessed piece:
canceling a 200KB upload at 17641 of 204800 bytes made MECAFF's `IND$FILE` answer
`>> TRANS99 - Protocol error` and **return CMS to `Ready;`** -- the host left transfer mode, which is
the entire purpose of aborting rather than abandoning. 249 bytes is far too fast to interrupt; the
size was chosen from measurement (~15 ms/frame locally, 1.727x codec expansion on random data, so
200 KB is ~185 frames and ~2.8 s per direction). Harness:
`packages/tui/scripts/cancel-transfer.py vm|tso` -- **verified on BOTH hosts**, and the observable
DIFFERS: MECAFF announces `>> TRANS99 - Protocol error` where Rayborn's FFTP on TSO says nothing at
all and simply returns to `READY`. **So "the host printed an error" is NOT the test; "the next
command is obeyed" is.** **An aborted upload leaves a PARTIAL file on BOTH hosts**, which is correct
and worth expecting rather than discovering.
**Three things to carry into any future live transfer run.** Use `-model 3278-2-E`; CUT accepts no
other geometry. **Prove the session's state before trusting a result** — `QUERY DISK A` must answer
`Ready;` on VM (`?CP: QUERY` means the reconnect trap and a void run), and TSO must be at `READY`,
where `IND$FILE` runs as a plain command with no ISPF panel involved. And **compare bytes, not the
status line**: the form says `done: N bytes transferred` either way, so a transfer that reports
success and writes a wrong file is the failure mode to look for.

**FOUR FINDINGS FROM THIS BRANCH THAT GENERALISE, all measured:**
1. **A test can pass against the bug it names.** Three times here. A truncation test asserted
   `not.toContain('>\n')` over joined lines and the truncation marker was the document's final
   character; an "Enter must not reach the host" test spied on `sendAID` while an unconnected
   session takes the `reconnectInstead` path and never calls it; and a selection-repair test
   asserted a field that is applicable in every state. **Assert on the line, not the document;
   check the path the call actually takes on THIS object; and bisect a boundary rather than testing
   one grossly-wrong value.**
2. **A mutation helper MUST ASSERT ITS TARGET WAS FOUND.** Two "passes" in one sweep were silent
   no-matches, i.e. a false "this code is not load-bearing" — the most misleading result a mutation
   check can give.
3. **DEFENSE-IN-DEPTH PAIRS ARE INVISIBLE TO SINGLE MUTATION.** Two here: `ended`/`clearTimers()` in
   `transferRun`'s `finish` (with both gone `onDone` fires three times and the last overwrites
   "canceled" with "timed out"), and `app.ts` clearing `transferRun` vs `CutTransfer.cancel`'s own
   idempotence (deleting the app's half keeps the whole TUI suite green; removing both reddens
   CORE's tests). Both are now documented in the tests that cover them, so neither is deleted as
   redundant on the evidence of a green suite.
4. **A MESSAGE THAT DOES NOT FIT LOSES ITS MOST IMPORTANT WORDS, TWICE ON ONE BRANCH.** The TUI
   status line is 54 columns. The keypad-style help string was 59 and lost the key that closes the
   form; the CLI's timeout message is 113 and lost `(press Attn or Clear)` — the one actionable
   phrase, on the one failure where the host may still be mid-transfer. **Put the recovery first,
   and assert on what is drawn rather than what the code returns.**

**SUPERSEDED — everything from here to *The state of the tree* describes MERGED work and was written
for the 2026-09-19 state. The git facts in the next paragraph are stale: `main` has moved and this
branch exists.**

## The 2026-09-19 state, kept as the record of already-merged work

**GIT FACTS, CHECKED THIS DAY, NOT CARRIED FORWARD FROM AN EARLIER NOTE.** **`main` is at
`ed735fd`, pushed, and it is the ONLY branch — local and remote.** Everything earlier drafts of this
section called "not yet merged" is merged: the keypad, Sys Req on the classic path,
reconnect-on-enter, the z/VM probe and verdict, the TN3270E-DONT teardown fix, the playback oracle,
and now **BIND-IMAGE/BIND/UNBIND** (`06232cc`, `--no-ff`, branch deleted). The sections below stand
as the record of that work; none of them is the next action.

**WHAT THE BIND-IMAGE WORK DELIVERED.** The client **requests** TN3270E BIND-IMAGE (it previously
declined it by design), parses BIND and UNBIND, honors BIND's screen geometry within limits, and
gates inbound 3270 data on a BIND arriving — with a 5-second timeout that **executes the withheld
frame** rather than hanging forever as x3270 does. Two new flags, both default on: `-bind-image
on|off`, `-bind-limit on|off`. Design:
`docs/superpowers/specs/2026-09-17-bind-image-and-bind-unbind-design.md`; plan:
`docs/superpowers/plans/2026-09-17-bind-image-and-bind-unbind.md`, annotated with `**AS BUILT:**`
notes on every task that diverged from it — **read those before re-deriving anything the plan
claims; fourteen defects were found executing it and nearly all were in the plan.** Full detail:
`README.md`'s TN3270E section and `docs/live-testing.md`.

**THE `WONT TN3270E` GAP IS FIXED, 2026-09-19 (`e789b4f`).** Earlier drafts of this section recorded
it as a follow-up; it is done. A host withdrawing TN3270E with `IAC WONT TN3270E` — the
wrong-way-round form of the already-fixed `IAC DONT TN3270E` case — used to get **no reply and no
teardown**, because `St.Wont` only reacted to options in `hisOpts` and TN3270E lives in `myOpts`.
That left `tn3270eNegotiated` true, which short-circuits `is3270Mode()`, so we would have gone on
framing TN3270E against a host that had stopped. **Third instance of one shape on this project: a
teardown path that cleared nothing.** Routed through the same `disableTn3270e()` as the other two.
x3270 carries the same special case and names it verbatim — "Ugly hack for hosts that send WONT
TN3270E instead of DONT TN3270E" (`Common/telnet.c:1879-1889`). **The reply is `WONT`, not `DONT`**,
because the option is ours. **Two of the four mutations survived the first draft of its tests**, and
fixing that is most of the commit's value: a guard test used an option the host *had* agreed, so the
`else if` was never reached and dropping the option-40 guard left it green; and the `else if`
ordering turned out **unfalsifiable** (only BINARY and EOR ever enter `hisOpts`, `telnet.ts:446-455`,
so the branches are mutually exclusive by construction) — the test claiming to pin it was replaced
by one pinning that reason.

**IN PROGRESS: BRANCH `new-environ` — NEW-ENVIRON (telnet option 39) and `-devname`, 8 of 10 tasks
done, NOT MERGED.** Spec `docs/superpowers/specs/2026-09-19-new-environ-and-devname-design.md`, plan
`docs/superpowers/plans/2026-09-19-new-environ-and-devname.md`. Chosen over oversize because it is
structurally isolated (one telnet option, one subnegotiation, a string — no geometry, no renderer)
and because it makes EXISTING evidence stronger: **`drive-playback.py` went from 6 of 6 to 10 of 10,
and the four new devname traces each match NINE blocks** where the previous best was four.
**Three findings from x3270's own source, each a bug in the reference we deliberately do not copy:**
its NEW-ENVIRON parser treats `EE_NAME_ESC` as a TERMINAL state (one escape inside a name
permanently disables the delimiter — unreachable in practice, since no trace anywhere contains an
escape byte); its `find_environ` PREFIX-MATCHES (`memcmp` with no length check, so `IBM` matches
`IBMELF`); and `-devname`'s counter SATURATES rather than wrapping, which `devname_failure.trc`
proves on the wire by sending `foo9` twice.

**The whole gate passed on `main` at `ed735fd`, measured 2026-09-19 on the merge commit and again
after the WONT fix:** build and typecheck clean, **1819 tests in 72 files** (the `new-environ` branch
is at **1869 in 74**), `drive-e.py` **10/10**
(including the BIND gate and its timeout), `drive-playback.py` **6 of 6** (**10 of 10** on the
branch), `pty-smoke.py` **12/12**,
`shot.mjs` **3/3**, `keys.mjs` 18 chords/16 actions, `clicks.mjs` 9 buttons/10 actions,
`browser-keys.mjs` 13 chords/11 actions, `browser-shot.mjs` **2/2**.

**TWO RECORDED-HOST WITNESSES NOW, AND BOTH ARE NEW.** `sscp-lu-data.trc` matches 4 blocks and is
the first-ever recorded-host witness for **BIND**. `wont-tn3270e.trc` matches **5 blocks, up from
3**, and is the witness for the WONT fix — it stops on a genuine `wrongTerminalName` divergence
(we send `IBM-3278-4-E`, that recording sent the color digit `IBM-3279-4-E`), which is why its case
carries `mismatch_ok=True`. **That flag tolerates the stopping point and does not excuse the blocks
before it**: reverting the fix fails with "matched 3 blocks, expected at least 5", verified.
**No live (non-recorded) host has ever completed a TN3270E negotiation**, so BIND/UNBIND's witness
is a recording and not a network host.

**BUILD-STALENESS TRAP, hit again on this merge:** a `git checkout` or merge rewrites mtimes without
changing content, so the GUI **and web** staleness guards redden. Force-rebuild **both**:
`npx tsc --build --force packages/gui packages/web`. Forcing only `packages/gui` is what failed
`browser-keys.mjs` on the first gate attempt after the merge.

**NOTHING IS WAITING ON THE USER.** The next roadmap items are **(4) oversize + `IBM-DYNAMIC`**
(which is really oversize — the advertisement is a by-product; see the out-of-scope section of the
bind-image spec for the measurements), then **local model-switching** (user 2026-09-17, "probably
right after `IBM-DYNAMIC`"; steal x3270's `Common/model.c`), then PS+VMGIF, packaging and the
printer session.

**EVERYTHING BELOW THIS POINT, DOWN TO *THE STATE OF THE TREE*, PREDATES THE BIND-IMAGE BRANCH AND
DESCRIBES ALREADY-MERGED WORK.** It is left as-is except where a specific number or claim about
BIND-IMAGE needed correcting in place (marked where it happens) — the keypad's styling, Sys Req's
byte layout and the z/VM host findings are unaffected by this branch and do not need re-deriving.

**DONE, NOT WAITING: THE KEYPAD'S STYLING.** The user chose **inverse video on a spaced grid** on
2026-09-17, having rejected a proportional font — measured, not argued: Helvetica's capital `I` is a
bare stem, so `ErInp` renders as "Erlnp", and Inter Light puts 0.4% of its ink pixels at full white
against the screen's 100%. Every key is now a 45x14 white block with a black label, with a blank row
between key rows and a blank column at the end of every key. The keypad is 9 cell rows tall rather
than 6, so a model 2 with it shown is **720x476**, and one golden moved (`synthetic-ispf-keypad`).

**THIS FILE PREDICTED THE BLAST RADIUS WRONG, AND THE CORRECTION IS THE USEFUL PART.** It said a
restyle "changes only `canvas/src/keypad.ts`". It also changed `canvas/src/renderer.ts`: the press
highlight was `rgba(255,255,255,0.35)`, which over a now-white button is a **no-op**, so it is black
at the same alpha. That is the one piece of local, zero-latency feedback in the design and nothing
in the suite executes a line of `renderer.ts`, so the color is **unproven in pixels** — the
appearance was checked by compositing 0.35 black over the regenerated capture, not by photographing
a real press. The rest of the prediction held: the key table, the button rectangles and every hit
test are indeed independent of how a button is drawn, and `clicks.mjs` still passes 9 for 9 with
every hit rectangle moved.

**DONE, NOT WAITING: THE NON-TN3270E SYS REQ PATH.** Authorised by the user 2026-09-17 and
implemented. Sys Req now sends a **test request read** against a classic host, so all four front
ends do something against VM/370 and TK5 where they previously did nothing. **It is IMPLEMENTED and
NOT VERIFIED** — no host has been driven with it. It is on `docs/live-testing.md`'s next-run list.
See *Sys Req on both paths* below for the bytes and the two things about them that are wrong on a
first reading.

**THEN: `IBM-DYNAMIC`, which the user scheduled IMMEDIATELY AFTER THE KEYPAD on 2026-09-16**, then
(4) Programmable Symbol Sets + VMGIF. `IBM-DYNAMIC` is the one remaining TN3270E item with a live
path today: TK5's TSO issues a Read Partition to any `-E` client. **BIND/UNBIND is scheduled and
now built, on the `bind-image` branch — see *START HERE* above.** It and **printer
sessions** had no *live* path ~~at all, both hosts refusing option 40~~ —
**no host that COMPLETES the negotiation is reachable; see the next paragraph, which changes
what "no live path" means without yet removing the obstacle.** ~~And no path at all.~~
**CORRECTED 2026-09-17: "no live path" no longer means "no path". `playback -b` replays a
recorded real host with no network, and the recording it ships INCLUDES A BIND** — so
BIND/UNBIND has a host-free verification path today, described two paragraphs down. Only the
printer session still wants a host.

**A REAL TN3270E-CAPABLE HOST NOW EXISTS, 2026-09-17, IT ONLY HALF WORKS, AND THE HALF THAT
FAILS IS ITS OWN FAULT — measured, not assumed.** The user
obtained access to public z/VM 4.4 at `evievm.pubvm.org:23` (**plaintext, so `-insecure` is
required — without it the client HANGS**) and the committed probe was run, no logon attempted.
**It sends `IAC DO TN3270E` unprompted and asks `SEND DEVICE-TYPE` itself** — both firsts here,
since neither Hercules host ever mentions option 40 — **then withdraws the option (`ff fe 28`)
after our well-formed `DEVICE-TYPE REQUEST`**, identically with and without the `-E` suffix. Our
backoff carried the session to z/VM's logon screen, **so the backoff path finally has a live
witness** — and specifically the `St.Dont` arm of `TelnetLayer.step`
(`packages/core/src/telnet.ts`), a
*different* path from the DEVICE-TYPE REJECT and `-tn3270e off` cases `drive-e.py` drives, and
one nothing had ever exercised because our client never volunteers `WILL 40`. **WRITING ITS
MISSING UNIT TEST FOUND A REAL BUG, 2026-09-17, branch `tn3270e-dont-teardown`:** that arm did
not clear `tn3270eNegotiated`, which short-circuits `is3270Mode()`, so a host withdrawing option
40 *after* the negotiation completed kept the client framing TN3270E — header prepended outbound,
header stripped inbound — against a host that had stopped being TN3270E; `Session.e` had the
identical hole, and a mid-session `DONT` closes no connection so `handleClose()` never ran. Both
teardowns are now single functions (`TelnetLayer.disableTn3270e`, `Session.forgetTn3270e`) reached
by every path, and the arm has ten tests. The live run was clean only because the flag was still
false when the `DONT` arrived. But the negotiation does not complete and **TN3270E
remains functionally unverified against a host**.

**AND WHOSE FAULT THE REFUSAL IS IS NOW SETTLED, LATER THE SAME DAY: IT IS THE HOST'S, AND OUR
CLIENT IS EXONERATED.** ~~There is no s3270 on this box and no compiler to build one, so the
known-good comparison this project's discipline demands could not be run. NEXT STEP: get an LU
name and try `Connect("LUNAME@evievm.pubvm.org:23")`; failing that, an s3270/x3270 trace of that
host from any machine that has one.~~ **BOTH PREMISES OF THAT WERE FALSE AND THE CONCLUSION
INVERTS — do not repeat the reasoning.** `which cc gcc` found nothing only because the LSST
stack's conda environment is not on `PATH`; **`source /opt/lsst/software/stack/loadLSST.bash`
puts gcc 14.4.0 (conda-forge) and GNU Make 4.4.1 there** (this box is an RSP notebook container
and `/opt/lsst` is the stack — **source the script, never paste the raw path, which contains
`lsst-scipipe-13.1.0-exact` and rots at the next stack upgrade**). suite3270 4.5 in
`/home/a/athor/src/suite3270-4.5` was already configured (`--disable-x3270 --disable-x3270if`),
and **`make s3270` took 23 SECONDS, exit 0, TLS included, zero extra flags and zero
workarounds** — `s3270 v4.5ga6`, OpenSSL 3.6.4, at
`obj/x86_64-conda-linux-gnu/s3270/s3270`. `make playback` built too. So the comparison ran:

- **The two DEVICE-TYPE requests are BYTE-IDENTICAL** —
  `fffa28020749424d2d333237382d322d45fff0`, 19 bytes each — and the host's `SEND DEVICE-TYPE`
  and its `DONT` were identical to each. s3270 logged `Aborting TN3270E: negotiated off`.
- **FOUR s3270 device-type variants, all refused**: `IBM-3278-2-E`, `IBM-3278-2-E CONNECT VTAM`,
  `IBM-DYNAMIC`, `IBM-3278-4-E`. **The CONNECT-clause hypothesis is DEAD** — the LU test above
  is no longer diagnostic, so do not spend the favor asking for an LU name for that reason.
- **The decisive argument is conformance:** RFC 2355 §7.1.5 requires an unacceptable device type to
  draw a TN3270E `DEVICE-TYPE REJECT` with a reason code. **This host sends no TN3270E
  subnegotiation at all** — not `IS`, not `REJECT` — and withdraws at the *telnet* layer. That
  is an option advertised with no working implementation behind it.
- **EXONERATED IS NOT VERIFIED, and this host can never verify it.** It abandons before
  FUNCTIONS for s3270 as well as for us, so no `FUNCTIONS REQUEST`, no BIND and no LU name has
  ever been observed from any host. Probe questions 1-3 stay open.

**DONE, 2026-09-17 — `playback -b` IS NOW A COMMITTED HARNESS: `packages/cli/scripts/drive-playback.py`,
then 5 of 5 cases, and it found nothing wrong with our client.** Run it by hand like the other
harnesses (it needs the out-of-tree suite3270 build, so it is NOT in `npm test`); its four
invariants are pinned by `packages/tui/test/harness-flags.test.ts`, which is. What it proved and
what it could NOT, as of 2026-09-17, are different claims, so quote them apart:

- **PROVED, against five different real hosts' recorded bytes** (two commercial VTAM systems
  among them): our `IAC WILL TN3270E`, our `DEVICE-TYPE REQUEST` including the model the flag
  asked for, and — on `wont-tn3270e.trc`, whose host answers `WONT 40` before FUNCTIONS — our
  whole backoff to classic TN3270. **Mutation-verified twice**: corrupting the device-type string
  and reversing the DEVICE-TYPE operand order each turn all six cases red (five when that was written). **The operand-order
  bug is the one real s3270 accepts SILENTLY** (`DEVICE-TYPE ??8`, then a stall), so this is new
  coverage, not a second opinion on what unit tests already catch.
- **NOT PROVED THEN, AND THIS IS NOW STALE — CORRECTED ON THE `bind-image` BRANCH, 2026-09-19:**
  this bullet used to say we decline BIND-IMAGE by design and so every trace mismatches one block
  short of FUNCTIONS. **That decision was reversed**: the hazard (granting BIND-IMAGE and getting
  no BIND hangs a real client) was real but no host in x3270's 71-trace collection ever triggers
  it — so BIND-IMAGE is now requested, and the hang is refused with a 5-second timeout instead of
  by never asking. `devname_success.trc` (`PLU-name 'IBM0SMAJ'`) turned out not to be the witness
  this unlocked — it needs NEW-ENVIRON, which this client does not implement — but
  `sscp-lu-data.trc` (`PLU-name 'IBM0SMAA'`, a different real host) is, reaching 4 matched blocks
  including a real BIND. See `docs/live-testing.md`'s *`playback -b` as an oracle* for the current
  6-of-6 measurement, and the bind-image plan's own AS BUILT notes for the decision record.

**THREE PROPERTIES OF `playback` THAT CAN EACH MANUFACTURE A FALSE PASS, all measured here:**
1. **IT EXITS 0 WHETHER OR NOT IT MATCHED ANYTHING.** `Common/playback.c:373` is literally
   `exit(0); /* needs to be smarter */`. A mismatch exits 2, but a run that matched NOTHING and
   hit `Socket EOF` exits 0 exactly like a perfect run. **Assert on the `Matched N bytes from
   emulator` lines; never on the returncode.** The guard test forbids `pb.returncode`.
2. **It only ever compares what the trace already contains** — and **16 of the 71 shipped traces
   have no emulator side at all** (host recordings for renderer tests), so `-b` against those
   asserts precisely nothing while looking like a pass.
3. **A TRACE IS A RECORDING OF ONE CLIENT VERSION, NOT A SPEC.** `sruvm.trc` and `rpqnames.trc`
   are **c3270 v3.3.10alpha1 (2009)** recordings that expect `IBM-3279-4-E` in TERMINAL-TYPE.
   **Today's s3270 4.5ga6 sends `IBM-3278-4-E` and mismatches them IDENTICALLY to us** — the only
   reason we know the trace is at fault and not our client, and it needed
   `-xrm '*wrongTerminalName: true'` to satisfy them (with it, s3270 gets as far as Query Reply
   and then diverges on its own RPQ names). Excluded by name, with the reason, in the harness.
   **`ft_cut.trc` is excluded for a related reason worth knowing: x3270 builds `3279` for
   TERMINAL-TYPE and `3278` for DEVICE-TYPE** (`Common/model.c:135-138` `create_model`, called
   from `Common/telnet.c:2103-2106` with `force_3278` true only at `:2122`), so a color model's
   two strings differ by one digit. We always send 3278.

**TWO HARNESS DEFECTS FOUND BY THE HARNESS CLAIMING OUR CLIENT WAS BROKEN — the shape recurs, so
suspect a new harness before the product:**
1. **A readiness CONNECT PROBE IS ACCEPTED AS THE EMULATOR.** `playback` serves one connection at
   a time (`playback.c:350`, then the whole bidirectional loop), so the probe consumed the
   session and the real client was never served: a false **"0 of 5 cases passed"**, its log
   showing one expectation then `Socket EOF` — indistinguishable from our client connecting and
   saying nothing. **This is the same defect that once made `drive-e.py` fail all seven cases.**
   Wait on playback's own announcement instead.
2. **`playback` never `fflush`es that announcement** (`playback.c:283`), so waiting for it on a
   PIPE **hangs forever** — and a chatty trace would deadlock on one pipe buffer anyway. The
   harness gives it a log FILE under `stdbuf -oL`.

**AND ONE ABOUT THE GUARD TEST, which is the [[implementers-should-verify-not-trust-plans]] shape
turned on myself:** its four assertions were each mutation-falsified, but **the first attempt at
the fourth was a silent no-op whose anchor never matched the source**, so it reported "8 passed"
while proving nothing. Asserting the anchor before mutating is what exposed it. A mutation check
that cannot fail is worth less than no mutation check, because it certifies.

**THE ORIGINAL PLAN FOR THIS, kept because its reasoning about WHY this oracle matters still
stands:** ~~NEXT STEP, AND IT IS NOT ANOTHER HOST~~ — USE `playback -b`. It is the project's new
reference oracle and it is **strictly stronger than the in-repo `e-server.py`**: it replays a
**recorded real host** and asserts the client's replies match byte for byte, **with no network
and no host at all**, whereas `e-server.py` was written by us from the RFC and x3270's source
and so can only check what we thought to encode. And `s3270/Test/devname_success.trc` is a
**complete TN3270E negotiation including a real BIND** (`PLU-name 'IBM0SMAJ'`), FUNCTIONS and
all — precisely the region questions 1-3 cover:

```bash
source /opt/lsst/software/stack/loadLSST.bash
cd /home/a/athor/src/suite3270-4.5
obj/x86_64-conda-linux-gnu/playback/playback -b -p 8021 s3270/Test/devname_success.trc &
obj/x86_64-conda-linux-gnu/s3270/s3270 -devname 'foo===' -model 3278-4-E 127.0.0.1:8021
```

That is exactly how the fresh binary was validated before the live comparison was trusted —
**a silently broken build would have produced a false "the host refuses s3270 too"**, the one
failure mode that looks identical to success. It logged `Matched N bytes from emulator`
throughout. **Pointing it at OUR client is the cheapest remaining path to functional TN3270E
verification and should be tried before hunting for another host.** Two known divergences must
be accounted for first or a mismatch will be misread: BIND-IMAGE, which we declined by design at
the time this was written (**reversed on `bind-image`, 2026-09-19 — see *START HERE***), and the
bare DEVICE-TYPE below.

**A REAL DIVERGENCE FROM s3270 — NOW DECIDED BY THE USER, 2026-09-17: WE DO NOT APPEND `-E`
UNCONDITIONALLY, AND THE DIVERGENCE STAYS.** No code changed, because our behavior was already
this; what changed is that it is now a decision rather than an open question, and it is pinned by
a test. `packages/core/test/tn3270e.test.ts` *sends the terminal type VERBATIM, appending no -E of
its own* asserts the bare `IBM-3278-2` for `-model 3278-2` and separately asserts the reply
contains no `-E` at all. **Mutation-verified**: making `deviceTypeRequest` append `-E` when absent
reddens it. That test exists because **every other test in that file passes a `-E` terminal type**,
so nothing could distinguish "we pass the string through" from "we append `-E`" — and appending it
is the natural way to make one more `playback` block match, which is exactly the pressure it must
resist. The original reasoning follows.

**s3270 appends `-E` to the TN3270E DEVICE-TYPE regardless of model; we do not.**
`tn3270e_request()` calls `create_3270_termtype(true)` (`Common/telnet.c:2121-2122`), which
appends `-E` unless extended data stream is off or the `S:` prefix set `STD_DS_HOST`
(`Common/telnet.c:2106`) — the `-model` suffix reaches only TERMINAL-TYPE. Ours sends
`st.terminalType` verbatim (`packages/core/src/tn3270e.ts:188-194`, the string at `:191`; the
value from `packages/core/src/session.ts:543`). **So under `-model 3278-2` s3270 sends
`IBM-3278-2-E` and we send the bare `IBM-3278-2`.** Two consequences: (1) it **weakened**
yesterday's "the `-E` suffix is not the trigger" test, which varied our request against a form
no known-good client sends — the conclusion holds only because s3270's `-E` form was refused
too; (2) RFC 2355 permits both forms and `-model 3278-2` meaning "not extended" arguably makes
the bare form more honest, so **decide it deliberately rather than aligning with s3270 by
reflex. No code was changed.** ~~Awaiting the user.~~ **DECIDED as above, 2026-09-17: the bare
form stays.** Also for whoever next touches LU plumbing: **s3270 appends the
LU to TERMINAL-TYPE too** — `IBM-3278-2-E@VTAM` (`Common/telnet.c:2019-2024`).

Bytes, the variant table, the toolchain recipe and the four questions with a status each:
`docs/live-testing.md`, *TN3270E against a real host*; recorded against the design in the
spec's *Live host, 2026-09-17* and as testing layer 2b.

### WHAT THE KEYPAD BRANCH DELIVERED

- **A clickable 48-button virtual keypad** in both canvas front ends, toggled by `Ctrl-K` (and
  `Alt-K`), hidden by default. PF1–24, PA1–3 and the special keys, drawn through the same glyph
  atlas and the same blitter as the screen and the OIA — one drawing primitive, three regions — each
  key **inverse video on a spaced grid**, which is the user's choice of 2026-09-17 and needed no
  second font.
- **A keyboard-navigable special-keys list in the TUI**, same 48 keys, same chord `Ctrl-K`, because
  a terminal has no mouse. Arrows move, Enter fires, Esc closes; while it is open **it owns the
  keyboard**, and the window follows the selection rather than showing the first N (first-N would
  leave everything from `Attention` down, Sys Req included, permanently unreachable).
- **Four keys that `core` could do and no interactive front end could press**: **Dup** (`Ctrl-D`),
  **Field Mark** (`Ctrl-F`), **Sys Req** and **Newline** — the last two deliberately chordless.
  Plus `Dup()`, `FieldMark()` and `SysReq()` in the CLI, which is conformance with s3270 rather than
  symmetry.
- **`TN3270_GUI_CLICKS`, a fifth test seam**, and `packages/gui/scripts/clicks.mjs`: real Chromium
  mouse events at buttons addressed **by label**, main asking the renderer where each one is.
- **A third GUI golden and a second `browser-shot` case**, so the keypad is proven pixel-identical
  between Electron and the served page.

**THE ARCHITECTURE, in one paragraph, because it is not obvious and it was decided by one line.**
The key **table** is data in `packages/frontend/src/keypad.ts` (48 keys) — there and not in `canvas`
because **both package graphs reach `frontend` and the TUI cannot import `canvas`**, and two copies
of a 48-key list drift silently. The cell **layout** is `packages/canvas/src/keypad.ts`, in scale-1
pixels throughout. `hitTest`/`hitTestAt`/`KeypadButton` are in `packages/canvas/src/hittest.ts`,
which is **import-free and in `BROWSER_MODULES`** — the renderer needs them and a runtime import of
a workspace package there blanks the window with no error. Shared drawing types moved to the leaf
`packages/canvas/src/geometry.ts` to break the last import cycle. The keypad is a **third
`DrawList` region appended below the screen and the OIA**; see the next section for why that single
fact decided the rest.

**WHO HOLDS THE FLAG: Electron per WINDOW, the gateway per CONNECTION, the TUI opens a list
instead.** `applyAction` **throws** on `toggleKeypad`, exactly as it does on `quit`, so a front end
that forgot to own its own display fails loudly instead of showing a dead button — and
`default: action satisfies never` makes deleting either guard a **compile error** with zero runtime
footprint.

### Sys Req on both paths

**SYS REQ IS IMPLEMENTED FROM EVERY FRONT END ON BOTH PATHS, AND VERIFIED AGAINST NEITHER HOST.**
Keep those two halves apart; the docs used to say "reachable and inert", which was true until
2026-09-17 and is now wrong. `Session.sysreq()` picks by whether the session is TN3270E, which is
exactly what x3270's `SysReq_action` does (`Common/kybd.c:2849-2870`) — it splits on `IN_E` and on
nothing else:

- **TN3270E**: Telnet `IAC AO`. `net_abort()` then tests the SYSREQ function bit itself
  (`Common/telnet.c:3632-3648`), so an E session that declined the function sends **nothing** — and
  specifically not the classic form as a fallback, because x3270 never reaches the `else` arm on an
  E session. **Never exercised live**: neither Hercules host offers TN3270E, both answering
  `IAC WILL TN3270E` with `ff fe 28` = DONT, measured three times. **Still never exercised live
  after 2026-09-17** — z/VM 4.4 at `evievm.pubvm.org:23` does offer option 40, but withdraws it
  before FUNCTIONS, so no session has ever agreed the SYSREQ function bit with a host.
- **CLASSIC**: a **test request read**, which is what both Hercules hosts get.

**THREE THINGS ABOUT THE CLASSIC FORM THAT ARE WRONG ON A FIRST READING.** All three were checked
against `Common/ctlr.c` and `pages.txt` before the code was written; do not re-derive them.

1. **IT IS NOT AID `0xf0`.** x3270 reaches `key_AID(AID_SYSREQ)` (`kybd.c:2864`), which looks like
   it transmits the AID and does not: `ctlr_read_modified` has a dedicated
   `case AID_SYSREQ /* test request */` (`Common/ctlr.c:770-777`) writing `EBC_soh`,
   `EBC_percent`, `EBC_slash`, `EBC_stx` = **`01 6c 61 02`** in place of the AID byte and the
   cursor address. `AID.SYSREQ` exists in our `constants.ts`, selects this heading, and is never
   itself on the wire for this key.
2. **THE MODIFIED FIELD DATA STILL FOLLOWS IT.** The phrase "four-byte record" — which earlier
   drafts of this file and of the README both used — invites the opposite conclusion, and that
   `break` leaves the **switch**, not the function, so the field scan below it runs.
   GA23-0059-07 agrees and settles it: the stream is the heading then "the same as described
   previously for read-modified operations, excluding the 3-byte read heading (AID and cursor
   address)" (`pages.txt:13786-13789`). **The manual and x3270 do not disagree here**; both say
   heading-plus-data.
3. **NO ETX.** The manual's BSC form ends in one (`pages.txt:13780-13785`); the non-SNA form is
   "the same as for the BSC environment, except there is no ETX" (`pages.txt:14180-14184`). ETX is
   BSC block framing. A telnet record ends at `IAC EOR`, which `sendRecord` appends, and the
   heading bytes are none of them `0xff` so IAC doubling never touches them — though it does still
   protect a `0xff` in the field data, by construction, because the record goes out through the
   same `sendRecord` as any AID.

**ON AN INHIBITED KEYBOARD WE REFUSE, WHERE x3270 QUEUES.** It refuses outright on `KL_OIA_MINUS`
and calls `enq_ta` on any other lock (`kybd.c:2858-2864`). **This codebase has no action queue and
one was not invented for a single key**; both become a refusal into the OIA, which `applyAction`
swallows. If an action queue is ever added for other reasons, this is a caller to revisit.

**NO LIVE VERIFICATION WAS RUN FOR THIS FEATURE, deliberately, and the argument has a limit.** A
keypad press produces the same wire bytes as the equivalent keystroke, and those are already
live-verified — but **Dup, Field Mark, Sys Req and Newline have NO live witness at all.** Sys Req
can now get one, which it could not before; the other three still cannot be told apart from
nothing-happened without a host that reacts. Do not let the keypad's verification read as covering
the four keys.

### Four measured facts about these keys that are all counterintuitive

Every one of these was checked against the manual or x3270's source on the branch, and every one
contradicted a first reading. Do not re-derive them and do not "simplify" them back.

1. **THE DUP KEY PERFORMS A TAB.** `kybd.c:1435` really does suppress `key_Character`'s auto-skip
   for a keyboard Dup — but `Dup_action` then calls `cursor_move(next_unprotected(cursor_addr))`
   itself (`kybd.c:2790`), and the manual states the net effect outright (p. 7-12: a X'1C' is
   entered, **a Tab key operation is performed**, and MDT is set). **What the suppression buys is
   that the tab happens ONCE** — our `advanceAfterType` already tabs at the end of a field, so
   advancing first would skip a whole field.
2. **A NUMERIC FIELD TAKES DUP AND REFUSES FIELD MARK.** The manual's permitted set names "the
   duplicate (DUP) control" explicitly (p. 4-13). x3270's byte test refuses DUP too, but is gated on
   `numeric_lock`, which has **no default assignment**, so stock x3270 refuses neither. The manual
   wins.
3. **`Ctrl-K` IS c3270's OWN TERMINAL BINDING — there was never a divergence.** `Common/fb-c3270`
   is split at `#ifdef _WIN32` (`:41`) / `#else` (`:126`), and the non-Windows keymap a terminal
   build reads has `Ctrl<Key>k: Keypad()` at `:191`. `Alt-K` is merely the Windows spelling, which
   is why the canvas front ends take both. **Every citation the spec and plan originally gave —
   `:48`, `:88`, `:93` — was inside the Windows branch.** The ESC-path caution is real and is still
   the reason not to add an `Alt-` binding to the TUI; it just is not why `Ctrl-K` was chosen.
   (**Pre-existing and NOT fixed:** `Ctrl-A` for Attn cites the Windows branch too, and in the
   non-Windows keymap `Ctrl-A` is c3270's *escape prefix* while Attn is the two-key `Ctrl-A a`. So
   that binding is a real divergence nobody knew they were making. Decide it separately.)
4. **NEWLINE HAS NO CHORD, AND THAT IS A SETTLED USER DECISION.** c3270 binds
   `Ctrl<Key>j: Newline()` (`:190`, non-Windows) — but **`Ctrl-J` IS `\n` (0x0a), which the terminal
   keymap already maps to `enter`**. One byte cannot be both, and Enter is the AID that submits the
   screen. Recorded as the user's call on 2026-09-14 in
   `docs/superpowers/specs/2026-09-14-shared-palette-and-unreachable-keys-design.md:84-89`. The
   keypad button and the TUI list ARE Newline's route, exactly as they are Sys Req's.

**ALSO WORTH KNOWING, because it is the honest limit of what the TUI list does:** its "refuses to
open in a terminal too small" behavior is **UNREACHABLE IN A LIVE SESSION.** `tooSmall`
(`tui/src/render.ts:43`) already refuses anything below 24x80 before a session runs, and the
smallest 3270 screen *is* 24x80 — so every terminal that can reach the list clears `OVERLAY_MIN`
(12x29) comfortably. It is a floor for a caller passing a sub-window, not a refusal an operator can
provoke, and it was encoded as "`OVERLAY_MIN` must never exceed 24x80" rather than by inflating the
minimum to manufacture a reachable refusal.

### What the keypad work established during DESIGN, so it is not re-derived

Checked against sources during design, 2026-09-16. All of it is in the spec's own table; this is the
short version for anyone deciding whether to read further. **THREE OF THESE WERE LATER FOUND WRONG
BY IMPLEMENTERS AND ARE LEFT IN PLACE, MARKED** — this file's practice, because it is what let a
roadmap correction land cleanly once before. The corrected versions are in the four numbered facts
above; read those.

- **`EBC_dup = 0x1c`, `EBC_fm = 0x1e`** (x3270 `include/3270ds.h:364-365`).
- **Dup and Field Mark are typed CHARACTERS, not AIDs** — `Common/kybd.c:2788` and `:2825` both call
  `key_Character(...)`. Nothing about them touches `sendAID`.
- ~~**A keyboard Dup SUPPRESSES auto-skip; a pasted one does not** (`kybd.c:1435`). Our
  `advanceAfterType` IS that auto-skip, so `dup()` must not run it.~~ **WRONG, corrected in Task 1:
  the suppression is real but `Dup_action` then tabs itself, so THE KEY PERFORMS A TAB.** See fact 1
  above. The half that survives is that the tab must happen once, not twice.
- ~~**A numeric field refuses both**, because `key_Character` tests the EBCDIC byte
  (`kybd.c:1232-1238`).~~ **WRONG, corrected in Task 1: a numeric field TAKES Dup and refuses Field
  Mark.** See fact 2 above; x3270's byte test is gated on `numeric_lock`, which is off by default.
- **`Session.sysreq()` has existed since stage 2b with no front end able to call it.** Still true of
  history, and now reachable. ~~And inert here.~~ **No longer inert: the classic path landed
  2026-09-17** and it sends a test request read to both Hercules hosts. See *Sys Req on both paths*.
- ~~**Chords come from c3270's own keymap**: `Ctrl-D` = Dup, `Ctrl-F` = FieldMark
  (`Common/fb-c3270:88`, `:93`); c3270 toggles its keypad with `Alt-K` (`:48`), which reaches a
  terminal as `ESC k`, so the TUI uses `Ctrl-K` instead.~~ **THE CITATIONS ARE ALL IN THE `_WIN32`
  BRANCH and the reasoning was fiction, corrected in Task 4.** The chords are right; `Ctrl-K` is
  c3270's own terminal binding (`:191`) rather than a divergence. See fact 3 above.
- **The key SET is c3270's keypad** — authoritatively `Common/c3270/keypad.callbacks`, **exactly 44
  keys and NO CURSOR ARROWS**; the arrow-looking glyphs in `keypad.full:8-11` are Tab, BackTab and
  Newline. `keypad.labels`/`keypad.full` are its rendering and `keypad.outline` is literal ASCII art
  of one, worth reading.
  **RUNNING c3270 AND LOOKING AT IT, 2026-09-24 — the first direct observation, and it confirms the
  design rather than correcting it.** `~/bin/c3270` v4.5ga6 exists (built here 2026-08-17; the
  toolchain is behind `source /opt/lsst/software/stack/loadLSST.bash`, and **`hash -r` is required
  after sourcing or `command -v make` still reports MISSING with the directory on `PATH`**). Driven
  under a pty against TK5 with `-secure` (its equivalent of our `-insecure`) and toggled with
  **`Ctrl-A k`** — the two-key non-Windows binding at `fb-c3270:136`, *not* `Alt-K`, which is in the
  `_WIN32` half and does nothing here. **The keypad is 16 rows x 78 columns** (`wc -l` / max line
  length of `keypad.outline` and `keypad.labels`, and it renders into rows 1-15 of a 24-row
  terminal). **So "a faithful c3270-style keypad would hide the display" is now MEASURED, not
  inferred** — 16 of 24 rows — which is why the TUI got a navigable list instead. The rendered keys
  are exactly the shipped set including **Sys Req, Dup and Field Mark**.
- ~~**The layout is 46 buttons**, not 43.~~ **47 as shipped**: c3270's 44, minus Cursor Select and
  Compose, plus the four cursor arrows and Backspace. The spec's first draft said 43, Task 3 made it
  46 by also dropping Newline, and Newline was then added on the user's decision — so the count
  moved twice and each time by counting rather than by eye.

### One architectural fact that decides more than it looks like

**`fit()` in `packages/gui/src/main.ts` sizes the window from the DRAW LIST** —
`setContentSize(list.width * scale, list.height * scale)`, currently `main.ts:312`, **and cited by
name here because that line has now moved three times on one branch** (`:290` → `:294` → `:312`).
That is why the keypad is a third `DrawList` region rather than something the renderer owns: a
renderer-owned keypad would leave main unaware the drawing had grown, and the Electron page is
`overflow:hidden` (`gui/index.html:3`), so it would be clipped exactly as model 4's OIA row was. The
alternative was a fifth bridge function, and `bridgecore.ts` states that a fifth function means the
renderer has stopped being shared.

## The state of the tree

**THIS SECTION IS A HISTORICAL SNAPSHOT FROM THE KEYPAD BRANCH, 2026-09-17, AND THE KEYPAD IS
NOW MERGED.** For where the tree stands today, see *START HERE* at the top of this file: `main` is
at `ed735fd` and is the only branch (bind-image is merged and deleted), and the current
count is **1869 tests in 74 files** (on `new-environ`). Nothing below this note was re-derived for that; it is kept as
the record of the keypad branch's own numbers on its own day.

**`main` at `7ca0269`, pushed** — an earlier version of this line said `eb9c306`, which was
`main`'s tip when the paragraph was written and is now one commit behind it. **The branch
`keypad-and-special-keys` is ahead of it and is NOT MERGED — see *START HERE*.** Working tree clean.
(`git rev-list --count main..HEAD` for the number; it is not written down here, for the same reason
`eb9c306` was worth marking.)

**On the branch head: 1688 tests in 71 files**, `npm run typecheck` and `npm run build` clean,
**all three** GUI goldens matching, `pty-smoke.py` 12/12, and all four by-hand harnesses passing
(`keys.mjs` 18 chords / 16 actions, `clicks.mjs` 9 buttons / 10 actions, `browser-keys.mjs` 13
chords / 11 actions, `browser-shot.mjs` 2/2 cases).

**On `main` itself: 1514 tests in 66 files**, two GUI goldens, `browser-keys.mjs` 12 chords / 10
actions, `browser-shot.mjs` one case. Quote whichever you mean; the two sets are six weeks and one
feature apart.

**THE WEB GATEWAY IS DONE AND MERGED** as `d52ee57` (`--no-ff`, 39 commits; branch deleted local and
remote). Roadmap item (3) is closed: all 15 tasks plus the three follow-up questions the user then
answered — the token now defaults OFF, the AID hole is structurally closed in two layers, and
`Session.off()`/`listenerCount()` exist. The whole gate was re-run **on the merge commit itself**,
not only on the branch.
Spec `docs/superpowers/specs/2026-09-15-web-gateway-design.md`, plan
`docs/superpowers/plans/2026-09-15-web-gateway.md` — **the plan is heavily annotated with AS BUILT
notes recording the defects found while executing it, and those annotations are the most valuable
thing in it.** Do not re-derive them.

**FOUR FRONT ENDS NOW**, and the package graph is `core <- frontend <- { cli, tui }` and
`core <- canvas <- { gui, web }`. `packages/web` adds no runtime dependency.

```sh
node packages/web/dist/main.js -insecure -model 3278-4-E 127.0.0.1:3270
```

### What the WEB GATEWAY branch delivered (2026-09-16, merged)

- **`packages/canvas`**, extracted from `packages/gui`: `renderer.ts`, `blit.ts`, `keys.ts`,
  `drawlist.ts`, `cg.ts`, `bdf.ts`, the atlas baker and the BDF font, all moved byte-identical.
  (The keypad branch then added `keypad.ts`, `hittest.ts` and the leaf `geometry.ts`, and the
  package graph inside it is now a DAG pinned by `test/module-cycles.test.ts`.)
- **`packages/web`**: `args`, `wsframe` (RFC 6455), `handshake` (upgrade, token, Origin),
  `protocol` (messages and deflate), `sessions` (registry, detach, grace), `wsserver` (the
  `Connection` seam and the frame-size cap), `httpstatic` (a fixed asset table), `bridgecore` and
  `bridge` (the browser side), and `main` (the server, and the gateway's entry point).
- **`renderer.ts` IS SHARED, AND AS OF THAT BRANCH ITS ONLY CHANGE WAS TWO LINES** — the
  canvas-sizing fix below. Verified by diffing against `main`: every other line of `renderer.ts`, and
  all five of `blit.ts`, `keys.ts`, `drawlist.ts`, `cg.ts` and `bdf.ts`, were byte-identical to the
  pre-branch version. **THE TWO-LINE CLAIM IS NOW HISTORICAL** — the keypad branch added the keypad
  blit, the whole click path and the `__tn3270ButtonCenter` test seam to this file, so do not repeat
  it as current. What is still true, and is the claim worth making, is that the sharing is proven in
  PIXELS rather than asserted: `browser-shot.mjs` compares the served page against the Electron
  app's OWN goldens and they are identical, **in both of its cases** — with the keypad and without.
- **Live-verified against both Hercules systems** — see `docs/live-testing.md`, *The web gateway
  against both hosts*: VM/370 42 of 43 rows agreeing with the CLI (the 43rd is the cursor, at
  exactly 9x3 ink pixels), MVS TK5 24 of 24, two concurrent sessions on two devices, and
  reattachment across a real interruption.

### By-hand harnesses — NOT in `npm test`

**SIX run with no host, and TWO more need one.** ~~There are FIVE now.~~ **The old "FIVE" counted
only the host-free ones and did not say so** — `drive-e.py` and `live-drive.py` are harnesses too,
and an undercount here is how one gets forgotten when a default flips. None is in `npm test`; each
spawns Electron, a browser, a pty or an out-of-tree binary, and what `npm test` carries instead is a
flags test per harness pinning its argv, cases and pass conditions as text so it cannot rot
unnoticed. Figures are as measured on `playback-oracle`, 2026-09-17:

```sh
node packages/gui/scripts/shot.mjs           # 3/3 goldens matched
node packages/gui/scripts/keys.mjs           # ok 18 chords, 16 actions in order
node packages/gui/scripts/clicks.mjs         # ok 9 buttons, 10 actions in order (toggleKeypad + 9)
node packages/web/scripts/browser-keys.mjs   # ok 13 chords, 11 actions in order, over a WebSocket
node packages/web/scripts/browser-shot.mjs   # 2/2 cases matched the GUI's own goldens
python3 packages/tui/scripts/pty-smoke.py    # 12/12, and it needs no X at all
python3 packages/cli/scripts/drive-playback.py  # 5/5 traces; needs the suite3270 build, no host
```

**The `drive-playback.py` figure above is superseded on `bind-image`: 6/6 traces**, the sixth
(`sscp-lu-data.trc`) added as the recorded-host BIND witness. See *START HERE*.

**These two need something this sandbox does not always have**, which is why they are listed apart
rather than folded into a single count:

```sh
python3 packages/cli/scripts/drive-e.py      # 7 configurations against the in-repo e-server.py
python3 packages/tui/scripts/live-drive.py   # needs a LIVE Hercules host on 3270/3271
```

**`browser-shot.mjs` RUNS TWO CASES, NOT ONE.** An earlier version of this line described it as
comparing "served pixels against the GUI golden", singular; it now runs the plain screen *and* the
keypad, each sized from its own golden's PNG header. The keypad case is the one that matters — it
says the keypad the browser draws is the same keypad Electron draws.

All the browser ones pass `--no-proxy-server`, which is MANDATORY here: with `HTTP_PROXY` set,
Chromium routes even a loopback request through the proxy and the failure is completely silent — no
load error, no renderer error, and not one request in the server's log.

**Two false-pass traps these harnesses have already had, both about a STABLE OUTPUT PATH.**
`shot.mjs` scored **3/3 and exit 0 on three stale files** from a previous run, because
`/tmp/tn3270-shot-<case>.png` never changed between runs and the pass condition asked only whether a
capture EXISTED — an Electron that died in 0.24s with "Cannot find module" passed. Both it and
`browser-shot.mjs` now `rmSync` first. And **`process.exit` does not run `finally`**, so
`browser-shot.mjs`'s teardown was skipped by every bail, orphaning a listening gateway with a
replayed session open; it now counts per-case failures and returns instead. **`browser-keys.mjs`
still has that shape and was deliberately left alone** — one line, whenever someone is in there.

### What is NOT done on the gateway

No connect dialog, no menus, no preferences. **The mouse works the keypad's buttons and nothing
else** — no click-to-place-cursor, no drag-to-select, no light pen — which is the same list as the
GUI. A screen larger than the viewport SCROLLS rather than being clipped (see below); it does not
reflow or scale fractionally, because integer scaling is a design rule.

### THE DEFECT LIVE VERIFICATION FOUND, and it is the one worth remembering

**A browser cannot resize its own window, so the GUI's old clipping bug is worse in a page.** A
model-4 screen is 43 rows = 616px with the OIA; in an 800x600 viewport the ENTIRE OIA row fell off
the bottom, silently. Electron fixes this in `main.ts` with `setContentSize`; a page has no such
power, and `bestScale` floors at 1 while `center` clamps at 0, so neither rescues it.
`canvas/src/renderer.ts` now sizes the canvas to `max(viewport, drawing)` and the web page's CSS is
`overflow:auto`. **Measured both ways: `800x600 scrollable=false` before, `800x616 scrollable=true`
after.** It costs Electron nothing, because main sizes its window to exactly the drawing, and both
GUI goldens still match byte for byte — which is what made changing a SHARED file safe.

### Both earlier questions ANSWERED by the user, 2026-09-16, and done

1. **THE AID HOLE IS NOW STRUCTURALLY IMPOSSIBLE, in two layers.** Core gained `pfAID(n)`/`paAID(n)`,
   which throw a `RangeError` naming a bound taken from the table's own length, and **`Session.sendAID`
   now refuses any byte that is not in `VALID_AIDS`** (built from `AID` itself, so a new key needs no
   second edit). Only TWO call sites indexed the tables unsafely — `frontend/src/actions.ts` and
   `cli/src/runner.ts` — not all four front ends as the question assumed, so the change was much
   cheaper than feared. `runner.ts` also stopped hardcoding 24 and 3.

   **THE MUTATION MATRIX IS THE INTERESTING PART, because it is not what it looks like.** Measured,
   all four combinations, with `{kind:'pf', n:-1}`: both guards → nothing sent; accessor removed →
   nothing sent, `sendAID` refuses `undefined`; backstop removed → nothing sent, `pfAID` throws
   first; **both removed → `[0x00, 0x40, 0x40, 0xff, 0xef]` on the wire, the original defect.** So
   `sendAID`'s check is the load-bearing one and the accessors are the API-level fix that keeps the
   unsafe index unreachable — and `actions.test.ts` pins the pair rather than either, with each guard
   falsified separately in `constants.test.ts` and `session.test.ts`.
2. **THE TOKEN NOW DEFAULTS OFF** (`--auth on` opts in). **Read it together with the loopback bind:**
   out of the box only this machine can reach the port, and a token against your own emulator is
   friction that buys nothing. `main.ts` therefore warns on the COMBINATION — bound off loopback with
   auth off — and not on `--auth off` alone, which would now print on every run and be learned as
   noise. Verified by running all three configurations: loopback+off is silent, `0.0.0.0`+off gives
   both warnings, `0.0.0.0`+on gives only the TLS one. `integration.test.ts` passes `--auth on`
   EXPLICITLY now, because the flip silently removed its token coverage — the "refuses the upgrade
   without a token" case went red, having had nothing left to refuse.

3. **`Session.off()` IS DONE TOO, and the `live` flag it replaces is gone.** Core gained
   `off(event, fn)` — a no-op for an unregistered function, because the gateway calls it on every
   socket close including ones that never reached `hello` — plus **`listenerCount(event)`, which
   exists so the leak is OBSERVABLE**: without it the only symptom is wasted CPU, which no assertion
   can see. `main.ts` now removes its three listeners in `onClose`, BEFORE `detach`, so the grace
   window never holds a session pointing at a socket that has gone.

   **THE TEST FOR IT PASSED VACUOUSLY AT FIRST, and the cause is a trap this branch already
   documented.** It polled `registry.attach(id)` to read the count — but `attach` on an
   ALREADY-ATTACHED id falls through and BUILDS A NEW SESSION, so the second poll read a fresh object
   with zero listeners and the test went green with the leak fully present. `SessionRegistry.peek(id)`
   now exists for observation without mutation, and with it the mutation is caught at the FIRST
   reconnect (`expected 1 to be 0`). **Re-read a registry API's mutation semantics before using it to
   observe anything.**

**No open questions remain.**

### FINDINGS FROM THIS BRANCH THAT NO AMOUNT OF REASONING WOULD HAVE PRODUCED

1. **`packages/gui/scripts/keys.mjs`'s staleness guard went BLIND when its subject moved packages.**
   It compared `gui/dist` against `gui/src`, and `keys.ts`/`renderer.ts` — its entire unique
   coverage — moved to `canvas`. It now iterates both packages **per package**: one `max` across
   both lets a fresh `gui` build mask a stale `canvas` one.
2. **A hostile `{"kind":"pf","n":-1}` put a bogus `0x00` AID byte on the wire to a live mainframe.**
   `PF_AIDS` has 24 entries, so an out-of-range index is `undefined`, the `!` hides it, and
   `Uint8Array.from([undefined])` coerces to `0`. The other three front ends are safe only because
   their `n` comes from a trusted keymap; **the gateway is the first front end where a remote party
   supplies it.**
3. **The session registry's anti-hijacking guard was unasserted.** `found !== undefined &&
   !found.attached` is what stops a leaked id attaching to another operator's logged-on session.
4. **`registry.attach(id)` IS NOT A CHEAP LOOKUP.** Because it reattaches only a DETACHED entry, an
   already-attached id falls through and BUILDS A NEW SESSION. Calling it per action — which the
   plan's own sketch did — would have opened a fresh mainframe connection on every keystroke.
5. **A LOCAL action emits no session event.** `emit('screen')` fires for host data and for a replay,
   but tab, the arrows, Home and a typed character only move the cursor. The gateway must repaint
   unconditionally after `applyAction`, exactly as Electron's main always has.
6. **`vitest` DOES NOT TYPECHECK.** 15 tests passed green while `npm run build` failed on
   `Buffer<ArrayBufferLike>`. Build before believing a suite.
7. **`spawnSync` BLOCKS THE EVENT LOOP, so a harness that reads another child's pipe sees nothing.**
   `browser-keys.mjs` reported the product broken while the product was fine. Any harness of that
   shape has this bug.
8. **The served module graph must be CLOSED.** `bridge.js` imports `./bridgecore.js`, which the
   asset table did not serve: a 404, then a black canvas with no error anywhere. A per-file
   existence check cannot find it, because the missing file is missing from the table.
9. **A review finding that CLAIMED to be verified was false.** `Object.freeze` already preserves
   literal types, so a requested `as const` on `OPCODE` was dead syntax. Re-measure a "verified"
   claim before implementing it.
10. **A wrong working directory produces plausible non-evidence.** A mutation check reported INERT
    because `npx vitest` ran from `packages/` instead of the repo root, found no tests, and printed
    nothing. Pin the cwd in every command.

### Environment notes for whoever resumes

- **Both Hercules systems were UP and verified reachable on 2026-09-15**: VM/370 on `127.0.0.1:3270`
  (22 fields, logo painted) and MVS 3.8j TK5 on `127.0.0.1:3271`. `ss`/`netstat` show nothing in this
  sandbox — probe with `/dev/tcp/127.0.0.1/PORT`.
- **Xvfb does not survive a container restart.** Start it detached and prove the socket:
  `[ -S /tmp/.X11-unix/X99 ]`. Never `pgrep -f "Xvfb :99"`, which matches the shell command
  containing the pattern.
- **A `git checkout` reddens `keys.mjs`'s staleness guard** (it rewrites mtimes without changing
  content, which `npm run build` cannot clear). Now that two packages are watched, the fix is
  `npx tsc --build --force packages/canvas packages/gui`.
- **Pin the working directory in every command.** A bare `npx vitest` from outside the repo silently
  downloads a DIFFERENT vitest (measured: 5.0.1 against the workspace's 3.2.7) and reports plausible
  non-evidence. Use `./node_modules/.bin/vitest`.
- **Do not run two agents that both mutate the same package.** Mutation checks in a shared checkout
  cross-contaminate: two agents reported opposite results for the same mutation, and resolving it
  required re-running it on a quiet tree. Serialize, or give each agent its own worktree.

**MOST RECENT WORK, merged 2026-09-15 as `43ec70d`:** four palette schemes in
`packages/frontend/src/palette.ts` behind a new `-scheme` flag (`default`, `3279`, `x3270`,
`green` — TUI and GUI only; the CLI has no renderer); PA1-3, Attn (`Ctrl-A`) and Insert bound
in both front ends, which had been implemented in `core` and reachable from no key; a fix for
`Esc`-then-`1` typing the digit in the TUI; and the default terminal type changed to
`IBM-3278-2-E`, since MVS TSO rejects the bare form with `IKT00405I`. Design and plan are
`docs/superpowers/specs/2026-09-14-shared-palette-and-unreachable-keys-design.md` and
`docs/superpowers/plans/2026-09-14-palette-schemes-and-unreachable-keys.md`; the live results
are in `docs/live-testing.md`.

**THAT WORK'S ONE SOFT SPOT IS NOW CLOSED, on branch `gui-key-chord-guard`.** The
`TN3270_GUI_KEYS` seam sends modifier chords (`packages/gui/src/keyspec.ts` parses the
spellings), and `packages/gui/scripts/keys.mjs` is a committed harness that drove **15 chords
through real Chromium key events and asserted 13 actions in order, plus two required
absences** (`Ctrl+Z` must not type "z"; `F13` must not become PF13). **It went to 18 chords / 16
actions on the keypad branch**, which added `Ctrl-D`, `Ctrl-F` and `Ctrl-K`, **and to 19 / 17 on
2026-10-01**, when the transfer window gave `Ctrl-T` something to open and the dead chord was mapped;
the 15/13 figures in this paragraph are the ones that were measured when the guard was built. **Be precise about what
is newly guarded:** the Alt-digit *mapping* was already unit-tested — `keys.test.ts` calls
`actionForKey` directly, and unbinding `PA_CODES` reddens `npm test` too (3 failures) — so what
this harness adds is the **renderer `keydown` listener, the IPC hop and `ipcMain`'s dispatch**,
the plumbing the original bug lived in. **Its failure has been OBSERVED, not assumed:** adding
`if (e.altKey) return;` to `renderer.ts`'s `keydown` listener leaves `npm test` fully green at
1352 and reddens only `keys.mjs`, which fails all 13 positions. **The keypad branch then repeated
the whole experiment in the MOUSE path** and got the same shape: a bare `return` at the top of
`renderer.ts`'s `mousedown` listener leaves build, typecheck and every test clean — 1643 at the time
of that measurement — while every keypad button is dead, and only `clicks.mjs` reddens.

**`keys.mjs` is NOT part of `npm test`** — it spawns Electron, so run it by hand
(`node packages/gui/scripts/keys.mjs`, expecting `ok       19 chords, 17 actions in order` — **18/16
until 2026-10-01, when the dead `Ctrl-T` was mapped**; the dated figures elsewhere in this file are
history and are left alone),
like `shot.mjs`, `clicks.mjs` and `pty-smoke.py`. What `npm test` carries is
`packages/gui/test/keys-harness-flags.test.ts`, which pins that harness's argv, cases and
pass conditions as text so it cannot rot unnoticed. **Read `docs/live-testing.md`, *The GUI's
key chords, and which spellings Chromium accepts*, before touching the seam:** an invalid
`keyCode` is not refused by Chromium, it is delivered as an EMPTY event, and the invalid
spellings are the ones our own keymap makes natural.

**STAGE 2b (TN3270E) IS COMPLETE, AND ITS VERIFICATION IS QUALIFIED.** All 15 plan
tasks are done. The option, DEVICE-TYPE/FUNCTIONS, the 5-byte header, SNA responses,
SYSREQ, LU selection and the `N:` prefix all work end to end — **against real s3270
4.5ga6 and `packages/cli/scripts/e-server.py`, NOT against a live host.** Neither
Hercules system offers option 40; measured on both, accepting and refusing. Do not
quote this result without that qualifier. ~~When a real z/VM or z/OS appears, run the
probe~~ **The probe WAS run, 2026-09-17, against a real z/VM 4.4 — see
`docs/live-testing.md`, *TN3270E against a real host*, and the spec's *Live host,
2026-09-17*. One of the four questions is answered; three are not, because the host
withdraws the option after our `DEVICE-TYPE REQUEST` and the negotiation never reaches
FUNCTIONS. The qualifier above therefore STANDS: TN3270E is still not functionally
verified against a host. What is now verified live is that a host offers option 40, that
it sends `SEND DEVICE-TYPE` itself, and that our backoff reaches a usable session.**
Whether a host sends `FUNCTIONS REQUEST` first is still the largest branch no server has
ever exercised.

**AND THE REFUSAL IS DIAGNOSED, 2026-09-17: THE HOST'S FAULT.** s3270 4.5ga6 was built on this
box — the compiler was always here, behind `source /opt/lsst/software/stack/loadLSST.bash` —
and refused identically in all four recorded device-type variants after sending a byte-identical request; the host
answers with no TN3270E subnegotiation at all where RFC 2355 §7.1.5 requires a `DEVICE-TYPE
REJECT`. **So the qualifier changes shape but does not lift: our client is EXONERATED on that
exchange and still NOT functionally verified.** Never quote the first half without the second.
**The oracle that can lift it is `playback -b`, not a host** — details in *Where things stand*
above. Two known divergences from s3270 to account for before reading any mismatch as a bug:
BIND-IMAGE, declined by design at the time this was written (**reversed on `bind-image`,
2026-09-19 — see *START HERE***), and the bare DEVICE-TYPE under `-model`.

`packages/cli/scripts/drive-e.py` is the committed driver: seven configurations at the time this
was written, **now ten on `bind-image`**, asserting on the harness's exit code and the wire log.
Our `DEVICE-TYPE REQUEST` is byte-identical to s3270's; `FUNCTIONS REQUEST` used to be its list
minus BIND-IMAGE, pinned as an ABSENCE — **on `bind-image`, BIND-IMAGE is pinned as PRESENT
instead, and three of the ten configurations exercise the BIND gate and its timeout.**

**STAGE 3 IS BUILT, 2026-09-14. Both parts.** `packages/frontend` exists (graph is
`core ← frontend ← { cli, tui, gui }`, and `tui` no longer depends on `cli`), and
`packages/gui` is an Electron window that RENDERS LIVE 3270 SCREENS FROM BOTH HERCULES
SYSTEMS and accepts typed input. **1283 tests in 51 files.**

**What the GUI is not, yet:** no connect dialog, no menus, no preferences, no mouse, no
packaging. The host and flags come from the command line exactly as the TUI takes them.
(**"no mouse" was superseded by the keypad branch** — the mouse now presses keypad buttons, and
only keypad buttons. Everything else in this line still holds.)

**Two success criteria are PARTLY met and say so in the spec:** PF/PA/Clear travel the same
verified path as typing but were not exercised live, and no logon was completed (it would arm
VM's reconnect trap and could put a password in a screenshot). `Ctrl-]` and the in-window
error path are implemented but unverified live.

**Read `docs/live-testing.md`, *The Electron GUI against both hosts*, before touching the
renderer.** The verification method matters more than the result: a screenshot can be blank,
clipped, or of the wrong screen and still be a valid PNG, so the GUI's ink was compared ROW
BY ROW against the text the CLI reports from the same host. The one apparent disagreement was
the cursor, identified because its ink count was exactly 9x3 pixels.

**Five traps recorded there and in the commits, each of which cost a run:**
1. An ESM preload cannot load, and the bridge then silently never appears.
2. `include: ["src/**/*.ts"]` does not match `.cts`.
3. A browser cannot resolve `@tn3270/core`; there is no bundler, so `drawList` runs in MAIN.
4. `fetch` on `file://` is blocked, so main ships the atlas over IPC.
5. The first live run CLIPPED the host's data: model 4 needs 616px and the window was 600.

**THE ELECTRON GATE PASSED, 2026-08-28, on Electron 44.0.0** (not the 43 verified back in
August's design, and there was no Electron installed on this box any more — it had to be
re-established). Canvas renders under Xvfb and `capturePage()` returns real pixels. **Three
results that are NOT optional and will waste an afternoon if forgotten:**

- **`--no-sandbox` AND `--disable-gpu` are both required.** There is no GL at all on this
  box (`GLX is not present`).
- **`show: false` HANGS without `--disable-gpu`** — a stall, not an error, the same shape as
  the TLS trap.
- **`capturePage()` returns the CONTENT area**, so a `BrowserWindow` needs
  **`useContentSize: true`** or every screenshot golden silently depends on window chrome
  height and will not reproduce on a Mac.

Start Xvfb with `nohup` and then **check for `/tmp/.X11-unix/X99`**: backgrounding it inside
a command that exits kills it, and the symptom is `Missing X server or $DISPLAY` *with*
`DISPLAY` set. Full write-up in `docs/live-testing.md`, *Electron headless
re-verification*. Note the GUI work needs `npm install electron` (~227 MB); the spike's
copy was deliberately thrown away.

**Three defects fixed on the way, each worth knowing:**

- **TN3270E state outlived its connection.** `Session.e` was cleared only by the REJECT
  backoff path, so a second `Connect()` to a plain host still had `phase: 'negotiated'`
  and corrupted traffic both ways — inbound headers stripped from records that had
  none, outbound headers prepended for a host with no parser for them.
- **`N:` and the LU list were parsed and never applied.** `hostspec.ts` was fully
  tested while `splitTarget` was still what ran. `resolveHostSpec` now owns prefix
  meaning for BOTH front ends; `splitTarget` is deleted rather than left beside it.
- **The prefix letter class was `[A-Za-z]`.** s3270's set is exactly
  `AaCcLlNnPpSsBbYyTt` (`split_host.c:38`), so `Z:host` silently became prefix `Z` plus
  host `host`. Prefixes we do not implement are now refused by name.

**And one lesson that generalises, from the harness rather than the client:** two of the
three failures in the first `drive-e.py` run were the HARNESS's, and both presented as
client bugs — `e-server.py` scored a correct `WONT` refusal as `FAIL`, and the driver's
own readiness probe was accepted as the client (the server serves exactly one
connection), so the real client got `ECONNREFUSED` while the log claimed success. When a
new harness reports that the client is broken, suspect the harness first until it has
been shown to satisfy a known-good client.

**THERE IS NOW A WORKING TERMINAL CLIENT.** `packages/tui` is a c3270-style front
end: `node packages/tui/dist/main.js [-model M] [--colors N] host[:port]`. Color
is stored per cell, resolved through the four-level precedence, quantised to
whatever the terminal supports, and drawn with dirty-cell diffing. The plan is
`docs/superpowers/plans/2026-08-19-tui-and-color.md`, and
`...-tui-and-color-PROGRESS.md` carries the findings — read that second file
before touching this work, because most of what cost time is in it rather than here.

**ALL SIXTEEN TASKS ARE DONE, INCLUDING TASK 14's LIVE VERIFICATION.** The TUI was
driven against both Hercules systems on 2026-08-25 and logged off cleanly from
both: **VM/370 10 of 10 steps** (CMS answered `QUERY DISK A` with its disk table,
CP closed with `LOGOFF AT` and its own accounting) and **MVS 3.8j TK5 8 of 8**
(ISPF primary option menu fully rendered, `USERID : HERC04`, `TERMINAL : 3277`,
then `X` to TSO `READY` and a clean `LOGOFF`). Full write-up, including the six
things that cost time, in `docs/live-testing.md` under *TUI and color results*.

**Color is proven live: five distinct foreground colors on TK5's ISPF menu**
(green 779, turquoise 416, white 339, neutral-white 322, blue 64), where
`DEFAULT_COLORS` can only produce four — and turquoise and neutral-white are not
in that map at all, so they came from the host's SA/SFE attributes. The fixture
replay still reproduces its own numbers exactly, so resolution has not moved.

**All four TK5 userids are free.** HERC01-03 were stranded by early harness runs
(quitting the TUI does not log off, and the harness had no teardown yet) and **the
user cleared them from the MVS console on 2026-08-25** — nothing reachable from a
TN3270 client can do it, so that remains the recovery route if it happens again.
The teardown now always runs on a failed flow, and the TK5 flow has since been
**reproduced three times, 8 of 8 steps each, on HERC04, HERC01 and HERC02, with the
userid verified free after every run.**

**Two harnesses, both reusable:**

- `packages/tui/scripts/live-drive.py <tk5|vm>` — drives the TUI against a live
  host over a pty, reconstructing a 25×80 grid from the ANSI stream (you cannot
  grep a diffing renderer's output; see the doc). Password via
  `TN3270_PASSWORD`, userid via `TN3270_USER`. It always attempts a logoff and
  reports `logoff CONFIRMED` — do not trust a run that says otherwise.
- `packages/tui/scripts/pty-smoke.py` — the host-free version: a real pty against
  a local minimal TN3270 server, ten checks including **ECHO restored on the tty
  after exit**. Use it when Hercules is down; exit 0 means all ten held.

**The screen is CENTERD with a border, 2026-08-25.** A JupyterLab terminal is
essentially never 80x24, so slack is spent in priority order rather than shared out:
vertically screen → OIA → bottom border → top border, horizontally screen → left
border → right border, and whatever remains is split evenly with any odd cell falling
bottom/right. So one spare column gets a left border and one spare row gets the OIA.
The OIA outranks the bottom border deliberately (functional beats decorative) and sits
INSIDE the border. `layout()` in `render.ts` is the pure function that decides all of
it, and its test sweeps 22 heights by 5 widths asserting nothing lands outside the
terminal.

**THE TUI HAS ITS OWN PALETTE (2026-08-25), and core's is untouched.**
`packages/tui/src/colors.ts` uses **zti's** colors for F0-F7 and **x3270's** for
F8-FF, because zti advertises only F1-F7 and defines no more. F0 renders as PURE BLACK
there, as zti does, which is why core needs no divergence for a black background -- an
earlier change to core's default bg has been REVERTED and it is `NEUTRAL_BLACK` again,
faithful to `c3270/screen.c:1158`. Quantisation to 16 colors is now an EXPLICIT TABLE,
not nearest-RGB: both references' blue collides with their turquoise under nearest-RGB,
so the palette was previously carrying a burden that belongs to the quantiser.

**A rendering bug fixed the same day, worth knowing about because the class recurs:
SGR parameters ACCUMULATE.** Emitting the attributes a cell wants does NOT clear the
ones it does not; only 0/22/24/25/27 do. A reverse-video run therefore leaked into
everything after it, and ISPF's tutorial title bar turned 2178 blank cells across three
pages into solid color blocks. `paint()` now resets before setting. The monochrome path
had accidentally been correct, which is why depth-0 tests never caught it. The cursor is a green steady block via OSC 12 plus
DECSCUSR, restored on exit with OSC 112 and `\x1b[0 q`. **OSC 12 is best-effort**: a
terminal that does not implement it ignores it, which is why the shape is set too.

**Terminal geometry, changed 2026-08-25:** the minimum is now **24x80, not 25x80**,
matching c3270 -- the 3270 screen is mandatory and the OIA is optional, so an 80x24
terminal runs with no status line instead of being refused. **SIGWINCH is handled**:
the client re-measures, repaints in full, and below the minimum suspends with a
message rather than clipping, resuming when the terminal grows. Verified end to end
with a real signal in `pty-smoke.py`.

**Still not done, deliberately:** Programmable Symbol Sets (`XA.CHARSET` 0x43 is
still parsed and dropped, and `Cell` is already a tagged variant so the renderer
can dispatch on `kind` when PS lands); MF orders (parsed, counted as
`modifyFieldIgnored`, never applied — TK5's ISPF sends zero of them); mouse
support **beyond keypad buttons, which the keypad branch added — no click-to-place-cursor, no
drag-to-select, no light pen**; the Electron GUI (stage 3, since DONE); and the web front end
(**also since DONE**). **TN3270E (stage 2b) is
now done** — see *Where things stand*. Within it, BIND/UNBIND, once undone because we declined
BIND-IMAGE by design, **is now built and MERGED to `main` (`06232cc`) — see *START
HERE*** — and the **printer session now has its harness but nothing has
driven it**.

## Roadmap, from the user 2026-08-25

**STATUS AS OF 2026-09-17 — the list below is kept as WRITTEN, not rewritten.** This file's practice
is to leave superseded items in place, because that is what let a correction land cleanly once
before. Read the status here and the reasoning there. **One cell is now stale in a way that would
read as a live bug if left silent: item 1's "except BIND/UNBIND" is superseded by the `bind-image`
branch — BIND/UNBIND is built, see *START HERE*.** The table itself is left as written below.

| item | state |
| --- | --- |
| 1. the rest of TN3270E | **DONE** (stage 2b), except **BIND/UNBIND** and **printer sessions**; `IBM-DYNAMIC` also outstanding |
| 2. the Electron app | **DONE** and merged |
| 3. a webserver serving the same front end | **DONE** and merged, 2026-09-16 |
| 4. Programmable Symbol Sets + VMGIF | not started; **the user moved the keypad ahead of it** on 2026-09-15 |
| 5. packaging | not started |
| 6. TLS | **DONE** and live-verified |
| 7. the printer session | not started |
| 8. real TN3270E + `IBM-DYNAMIC` (added 2026-09-14) | **`IBM-DYNAMIC` IS NEXT** — the user scheduled it immediately after the keypad on 2026-09-16. It has a live path (TK5's Read Partition); the negotiation still does not — both Hercules hosts refuse option 40, and z/VM 4.4 (`evievm.pubvm.org:23`, probed 2026-09-17) offers it and then withdraws it, so the offer and the backoff have live witnesses and a completed negotiation does not |
| 9. keypad / special-keys menu (added 2026-09-14) | **BUILT AND VERIFIED on branch `keypad-and-special-keys`, NOT MERGED.** All 15 tasks, plus the non-TN3270E Sys Req path the user authorised on 2026-09-17; the whole gate passes. Two things wait on the user — the merge and the keypad's styling. See the top of this file |

**So the order from here is: land (9), then `IBM-DYNAMIC` from (8), then (4) PS + VMGIF, with
packaging, the printer session and BIND/UNBIND unscheduled.** The user asked about more TN3270E on
2026-09-16, so BIND/UNBIND and printer sessions may move up — but neither has a live path here.

**THIS LIST IS NOT EXHAUSTIVE, AND THE USER HAS SAID SO EXPLICITLY.** It was first
written down as "I think that will be everything", and was then corrected three times in
as many messages: Programmable Symbol Sets had been forgotten; then "so the above will
not in fact be everything"; then packaging, TLS, printer and PS were all confirmed to
remain. Treat it as an OPEN set, not a definition of done, and **do not infer that
something is out of scope merely because it is absent here.**

The confirmed work. Items 1-4 are in the user's own stated order; 5-7 are confirmed on
the roadmap but their position is not, so the old staging's relative order is used below
as a presumption only:

1. **The rest of TN3270E** — stage 2b: the telnet option (40), DEVICE-TYPE/FUNCTIONS
   subnegotiation, the 5-byte data header, BIND/UNBIND, SNA responses, LU selection.
2. **An Electron app** — stage 3. The renderer constraint to remember: cell content is a
   tagged variant, so dispatch on `kind` rather than assuming a font lookup.
3. **A simple webserver serving the app as well**, i.e. the same front end over HTTP.

4. **Programmable Symbol Sets, and VMGIF.** *Corrected 2026-08-25, minutes after the
   list above: the user had simply FORGOTTEN this, not dropped it.* PS is still wanted.
   Its hard dependency — stage 2a's Query Reply — is already built, as is the reason
   `Cell` is a tagged variant: a renderer must dispatch on `kind` rather than assume a
   font lookup, and PS is the only thing that variant exists for. **VMGIF is in hand at
   `$HOME/vmgif`** (April 1993: `VMGIF.MODULE.T1` 84600 bytes, wrapper execs, HELPCMS,
   and `TONETABL`, its palette/dither table). No source, and disassembly is probably
   unnecessary — decoding GIF from the published spec is no harder than reverse
   engineering a 1993 implementation once PS can push pixels. Treat it as a behavioral
   reference. GDDM is deliberately NOT a dependency (IBM is sunsetting it); the route is
   PS driving the 3279 screen directly.

5. **Packaging** — the old stage 4. Confirmed 2026-08-25. Presumably follows the Electron
   app and the webserver, since it packages them.
6. **TLS.** Confirmed 2026-08-25. Not polish: a 3270 client that cannot do TLS is
   unusable against anything modern, so it may well deserve to move ahead of items 2-4
   — worth asking when 2b lands.
7. **The printer session.** Confirmed 2026-08-25. Its natural companion is TN3270E,
   whose own payoff the spec lists as "LU names, printer sessions and response
   handling", so item 1 may leave this close to free.

**All four of packaging, TLS, printer and PS were explicitly confirmed to remain**, so
nothing from the older staging has been dropped.

**CORRECTED BY THE USER 2026-09-25 — NATIVE VECTOR GRAPHICS IS NOW ON THE ROADMAP, SCHEDULED
AFTER PS.** This supersedes the standing "GDDM vector graphics is deliberately NOT on the
roadmap" decision, and the distinction that resolves it is the user's: **the 3179-G and 3192-G
accept vector orders in Write Structured Field and RASTERIZE LOCALLY.** That is a TERMINAL
capability, so implementing it is not a dependency on GDDM — GDDM is merely the host software
that drives it, and its being sunset says nothing about a terminal-side data stream. The old
reasoning conflated the two. What stays true: we do not depend on GDDM, and PS remains the
prerequisite that gets pixels onto the screen.

**THE ENVELOPE IS IN THE MANUAL WE ALREADY OWN; THE PRIMITIVES ARE NOT.** Verified 2026-09-25
against `~/3270/ref/pages.txt`. Three outbound/inbound structured fields carry it, all three
with `PID`, a 2-bit `SPANF` spanning flag and a 2-bit `MODE`, and a byte 6 `OBJTYP` of `X'00'`
Graphics or `X'01'` Image:

| SFID | Name | Manual |
|---|---|---|
| `X'0F11'` | **Object Control** | `pages.txt:7219` (index `:4445`) |
| `X'0F0F'` | **Object Data** | `pages.txt:7277` (index `:4446`) |
| `X'0F10'` | **Object Picture** | `pages.txt` *Object Picture* (index `:4447`) |

**`Object Picture` has a fourth MODE the other two lack: `B'11'` STORE AND DRAW** — the others
define only `B'00'` immediate and `B'10'` store, with `B'01'` reserved. So Object Picture is the
one that actually renders, and that asymmetry is the first thing to pin in a spec.

**GOCA IS NOW IN HAND (user, 2026-09-25): `$HOME/S544-5498-01_GOCA_for_AFP_Reference_Oct2000.pdf`,
216 pages.** Extracted notes — the complete order table, the format rule, and the caveats — are in
**`docs/goca-reference-notes.md`**; do not re-derive them. Headline: **the order format is
self-describing from the opcode**, so a decoder needs no per-order length table (`X'00'` = fixed
1-byte; first hex digit < 8 AND second >= 8 = fixed 2-byte; `X'FE'` = extended and unused in AFP
GOCA; everything else = long, `code length operand`). Mechanically verified across all 49 orders.
**But it is the AFP edition, bound to MO:DCA and IPDS — printers.** It has appendices for those two
and **none for the 3270 data stream**, mentions 3270 once in 216 pages, and never mentions a 3179 or
3192. It also declares its own Extended format "not used in AFP GOCA", which is explicit evidence
that bindings are subsets. **So the primitives are almost certainly right and the 3270 SUBSET,
defaults and environment controls are NOT established.** **THE TWO TERMINAL BOOKS ARE NOW IDENTIFIED BY ORDER NUMBER — `GA18-2177` (*IBM 3179 Color Display
Station Description*) and `GA18-2535` (*IBM 3192 Display Station Description*)**, named in
GA23-0059-07's own related-publications list. Those are the acquisition targets; GOCA-for-AFP does
not substitute for them. **Also new (2026-09-25): `$HOME/GA23-0059-07-text.pdf`, a 471-page near-all-
text draft of the SAME edition as `~/3270/ref/pages.txt` — no new content, but it extracts with real
table borders and renders hex as `X'0F10'` where `pages.txt` mangles it to `X }0F10}`. Prefer it for
new structured-field work.** Searched and confirmed: **zero GOCA drawing orders appear anywhere in
those 471 pages**, and the graphics `DATA` deferral appears **seven** times — the envelope and the
contents are in genuinely separate books.

**ALL THREE DEFER THEIR CONTENTS: byte 7-n is "Data appropriate to the object type. For the
format and contents of this parameter, refer to the appropriate graphics or image
publications."** The same deferral appears in Query Reply (Segment) `X'B0'`. So the 3270
Programmer's Reference gives us the framing and **none** of the drawing orders, and prycroft6
says the same in as many words. **The architecture to chase is GOCA — *Graphics Object Content
Architecture for Advanced Function Presentation Reference*** — which prycroft6 names explicitly.
**ACQUIRED 2026-09-25, see above and `docs/goca-reference-notes.md`.** No amount of reading
`pages.txt` would have yielded a line-drawing opcode; GOCA supplies 49 of them.

**THE GDDM LINK THE USER SENT IS A FALSE LEAD, checked 2026-09-25.**
`ibm.com/docs/en/gddm?topic=asvsec-descriptions` is the **GDDM-PGF Vector Symbol Editor** command
reference — interactive `DRAW`/`LINE`/`CURVE`/`STRETCH` commands for authoring custom symbol sets
in a tool, with no hex opcodes and no data-stream format. The user's hypothesis that GDDM
instructions "might map pretty directly" to terminal orders is the right shape of question, but
that page cannot answer it; GOCA can. The z/OS "buffer description structured fields" link is
unrelated — DFSMSrmm API structured field introducers, nothing graphical.

**FOUR QUERY REPLIES GATE IT, and they are all `No / No / Yes` in Table 6-1** — returned for
Query List **All** only, never for a plain Query or an Equivalent list: **Graphic Color `X'B4'`
(`pages.txt:8603`), Graphic Symbol Sets `X'B6'` (`:8604`), Segment `X'B0'`, Line Type `X'B2'`,**
plus `Procedure X'B1'`, `Image X'82'`, `Transparency X'AB'` and `IOCA Auxiliary Device X'AA'`
nearby. **This costs us no rework:** `queryreply.ts` already models exactly that distinction with
`Capability.returnedForQuery`, and `selectCapabilities` already implements the Table 6-1 rules —
so hosting these is adding entries, not changing the capability model. Segment `X'B0'`'s own DATA
is deferred to "the appropriate graphics product publications" as well.

**Terminals: 3179-G, 3192-G, and the 3472 InfoWindow** (prycroft6). It also records that these
carried "the equivalent of the original PS-2 feature", i.e. **PS and vector graphics coexist on
the same hardware** — which is consistent with PS being sequenced first. Three protocol
generations exist and should not be conflated: PS (raster via loadable symbols), native vector
graphics (these structured fields), and Advanced Vector Graphics/PCLK (a PC-client protocol).

**Geometry is NOT hardcoded:** prycroft6 says an application reads **Usable Area** and **Implicit
Partition** to discover the drawing space — both of which we already build and send. No pixel
dimensions for the G-terminals are recorded anywhere we have yet; they are an open measurement.

**A SECOND IMPLEMENTATION EXISTS AND IT IS PUBLIC DOMAIN: `j3270`**
(<https://git.hugfreevikings.wtf/rudi/j3270>, Unlicense), a Java 3270 emulator with a working GOCA
decoder and tests. **43 opcodes agree exactly with our Table 16 extraction** — strong corroboration
from an independent source. **Crucially it is based on IBM HOST ON-DEMAND, not on the AFP book**
(`GocaDecoder.java` cites `HODDecoder`/`HODEllipse` with line numbers), so it reads the **3270
binding** we lack: ten extra orders, several obviously display-oriented, plus `Object Control`
procedure orders with no AFP analogue at all (attach/detach **graphic cursor**, erase plane). **One
real conflict is unresolved — Partial Arc is `A3`/`E3` in our book and `86`/`C6` in j3270 — and it
must not be "fixed" in either direction.** It claims **no live-host verification** of graphics (its
"verified against" list is JDK builds), so it is a better paper reference, not the witness this
feature lacks. Full analysis in `docs/goca-reference-notes.md`; treat `GocaDecoder.java` as a
behavioral reference the way VMGIF is treated for PS.
**Neither x3270 nor c3270 implements any of this** (prycroft6 mentions no emulator, and our own
`sf.c` dispatch has no `0x0F10`/`0x0F0F`/`0x0F11` arm — so unlike every stage so far, **there is
no reference implementation to diff against**, and no Hercules host here drives a G-terminal.
That makes this the first feature with neither an x3270 oracle nor a live witness, which is worth
knowing before it is scheduled: the evidence model that has carried nine stages does not apply.

Sources: `~/3270/ref/pages.txt` (GA23-0059) and
<https://www.prycroft6.com.au/misc/3270grfx.html>.

8. **Real TN3270E, and `IBM-DYNAMIC` screen size.** Added by the user 2026-09-14, position
   not stated. ~~**Blocked on access to a real modern z/VM or z/OS, which the user had still
   not arranged as of 2026-09-14**~~ (first mentioned as being arranged 2026-08-27).
   **ACCESS ARRIVED 2026-09-17** — public z/VM 4.4 at `evievm.pubvm.org:23`, plaintext —
   **and it moved the first half only part way; see *Where things stand* at the top.**
   **The two halves are NOT equally blocked, and the difference is worth acting on:**
   - **Live TN3270E is partly unblocked as of 2026-09-17.** Both Hercules systems *refuse*
     option 40 rather than merely not offering it — send `ff fb 28` and both answer
     `ff fe 28`, measured passively, accepting and refusing. ~~**No client can get TN3270E
     here by any route.**~~ **CORRECTED 2026-09-17: that was true of the two Hercules hosts
     and is no longer true of this box. z/VM 4.4 at `evievm.pubvm.org:23` sends `IAC DO
     TN3270E` unprompted and asks `SEND DEVICE-TYPE`, then withdraws the option after our
     request — so option 40 CAN be reached from here; a COMPLETED negotiation still cannot,
     and the reason is ~~unresolved~~ **the host's own non-conformance, settled later that
     same day by building s3270 here and being refused identically — see *Where things
     stand*.** So
     what item 1 lacks is a live witness, not an implementation: the negotiation is verified
     against real s3270 4.5ga6 and the in-repo `e-server.py`. Quote that qualification every
     time — **the 2026-09-17 run does not lift it; it witnesses the OFFER and the BACKOFF,
     not the negotiation, and "the host's fault" is an exoneration rather than a
     verification.** The genuinely unbuilt parts that a real host would unlock:
     BIND-IMAGE with a real
     BIND (at the time this was written, deliberately not requested — granting it and sending
     no BIND stops s3270 entering 3270 mode at all; **now requested regardless, on the
     `bind-image` branch, with a 5-second timeout instead of a hang — see *START HERE***),
     the printer session, and LU/device names actually being honored —
     ~~and an LU name is now also the **diagnostic** for why z/VM 4.4 refuses.~~ **THAT LAST
     CLAUSE IS DEAD: s3270 sent `IBM-3278-2-E CONNECT VTAM` to this host and was refused too,
     so an LU name diagnoses nothing here.** And BIND no longer needs a host at all —
     `playback -b`'s recording contains one.
   - **`IBM-DYNAMIC` is NOT blocked in the same way.** Its client-side prerequisite is Read
     Partition (Query) / Query Reply, and **MVS 3.8j TK5's TSO issues one** — captured
     2026-08-17 in `packages/fixtures/x3270/tso-query-reply.txt`, with ttype `IBM-3278-2-E`
     and **TN3270E not negotiated at all**, so the trigger is the `-E` claim and nothing to
     do with option 40. What a modern host would add is a host that *asks* for dynamic
     geometry and honors the answer; the mechanism can be exercised on TK5 today.
     `IBM-DYNAMIC` is currently out of scope by decision (`termtype.ts:40-44`) — it is not a
     model but "ask me via Query Reply", and x3270 sends it only for oversize
     (`telnet.c:2101`).

The method note, because it paid off twice inside one exchange: an end-of-session aside
is not a decision recorded against the spec. This roadmap was written down as a QUESTION
with the superseded items left in place rather than deleted, which is what let the user
catch first the forgotten item and then the false "everything" framing. **Keep asking
what is missing from a list rather than treating a stated list as closed.**

**IND$FILE FILE TRANSFER WORKS ON BOTH HOSTS, both directions** — MVS/TSO 2026-08-18,
VM/CMS 2026-08-19 (see the following paragraph). See
`docs/superpowers/specs/2026-08-18-indfile-cut-transfer-design.md` for the whole
design and every measurement. In brief:

- CUT mode, not DFT — established from the host's own source and then from the wire.
- Download: `SYS1.PARMLIB(IEASYS00)`, 1742 bytes, correct with CRLF.
- Upload: a 249-byte binary chosen to stress the quadrant machinery round-tripped
  **byte-identically** with `Recfm=variable`. `Recfm=fixed` pads to the record
  boundary, which is correct behavior and what VMARC wants (`FBLOCK 80 00`).
- The host program is Mike Rayborn's "Free File Transfer Program" 2.0.5 from the CBT
  tape, installed by the user. It needs `-model 3278-2-E`.
- **Retransmit is unit-tested only, and now we know NEITHER HOST CAN TRIGGER IT**
  (measured 2026-08-19, details in the transfer spec under *Retransmit*). MECAFF's own
  source — fetched off the live system with our client — writes exactly three frame-type
  characters, `'C'`/`'A'`/`'B'` = 0xC3/0xC1/0xC2, and never `0x4c`. TSO's closed-source
  program was tested instead: a build that corrupted the checksum of upload frame 2
  produced an **identical** 5-data-request exchange and a successful transfer, and the
  dataset read back byte-for-byte correct. So both hosts ignore the upload checksum and
  neither ever asks for a retransmit. The path stays unit-tested by necessity, not
  neglect; re-test with the same checksum-corrupting harness if a real IBM VTAM or CICS
  host ever appears.

**VM/CMS TRANSFER NOW WORKS TOO (2026-08-19), both directions.** There was no client
bug: `-model 3278-2-E` is required on VM exactly as on TSO (MECAFF's `IND$FILE` refuses
a plain `IBM-3278-2` with "requires a MECAFF connected 3270 terminal"), and the earlier
"zero outbound records" timeouts were a **contaminated account**, not a frame-loop
fault. `PROFILE EXEC A` downloads correctly at 299 bytes, and the same 249-byte binary
as the TSO test round-trips **byte-identically** with `Recfm=variable`, reproduced twice.
Script: `packages/cli/scripts/transfer-vm.txt`, run with `-model 3278-2-E`.

**The trap that produced three false failures, worth internalising: a VM account left
logged on is not "busy" — the next `LOGON` RECONNECTS to the still-running virtual
machine**, which is past its IPL, so a fixed `Enter`/`Enter`/`Clear` opening lands at
`CP READ` and every later command is read by *CP* (`?CP: IND$FILE`) rather than CMS. The
transfer times out at 0 bytes looking like our fault. A failed transfer also never
reaches its own `LOGOFF`, so it hands the trap to the next run. **Live VM scripts must
prove their state** — `transfer-vm.txt` types `QUERY DISK A` first, where `Ready;` means
CMS and `?CP: QUERY` means the run is void — and you should check the log for `LOGOFF
AT` before trusting a rerun. Also note `HostFile` must be QUOTED on CMS
(`HostFile="PROFILE EXEC A"`), because our argument splitter treats spaces as
separators. Details in that spec.

**Two gaps found during stage 2a have since been closed, and both audits found more
than the stated bug:**

- **Enter-inhibit after a Query** is now raised, per GA23-0059 p. 5-53
  (`pages.txt:6413`) and x3270's `query_reply_end()` (`Common/sf.c:929`), and cleared
  by Write/EW/EWA/EAU exactly as x3270 clears it (`ctlr.c:550`, `:1309`, `:1406`).
  The audit also found that **nothing enforced any keyboard lock on typing** —
  `Keyboard.type` consulted no lock at all, so even the pre-existing
  `AwaitingFirstWrite` was advisory. Now enforced, with operator errors excluded the
  way x3270 excludes `KL_OERR_MASK`. `Wait(Unlock)` was likewise blind to it.
- **IAC is now doubled inside telnet subnegotiation data**, required by RFC 855's
  final paragraph and done by x3270. The audit found three further defects on the
  *escaped*-byte path, all the same shape — it skipped gates the plain-byte path
  honors: escaped IACs bypassed both accumulator ceilings entirely (200k `IAC IAC`
  pairs grew a 1024-cap buffer to 200001), and an escaped IAC was stored regardless
  of 3270 mode, **leaking a banner byte into the head of the first real record** —
  the same class as the bug this module already calls "THE regression test".

**STAGE 2a IS COMPLETE AND PROVEN AGAINST A LIVE HOST.** MVS 3.8j TSO is reachable:
the acceptance script reaches the ISPF primary option menu and logs off cleanly, 0
errors and 0 program checks. **TWO FILES SHARE THIS NAME AND ONLY ONE IS
REPLAYABLE** — `packages/fixtures/traces/mvs-tk5-tso-ispf.trace` is the CANONICAL
form that `Replay()` accepts, and `packages/fixtures/mvs/mvs-tk5-tso-ispf.trace` is
raw CLI output with every line prefixed, which `Replay()` accepts with an `ok` and
then produces an EMPTY SCREEN from. Citing the `mvs/` path here without that caveat
cost a later session a wrong turn: it replayed to 0 fields and 1 color and briefly
looked like a color-resolution regression. Use `traces/`. Fixture at
`packages/fixtures/mvs/mvs-tk5-tso-ispf.trace`,
full results in `docs/live-testing.md` under *Stage 2a results*. What shipped:

- **Configurable terminal type** — `-model 3278-2` / `-model 3278-2-E`, plus
  `--terminal-type <string>` as a raw escape hatch. **The default deliberately stays
  `IBM-3278-2`**; the TSO run passes `-model 3278-2-E` explicitly. Note the
  conformance goldens do NOT enforce that default (they replay recorded bytes);
  `telnet.test.ts` does, by pinning the subnegotiation bytes.
- **Query Reply** — five units (Summary 0x80, Usable Area 0x81, Color 0x86,
  Highlighting 0x87, Implicit Partition 0xA6), generated from a capability list so
  adding one is a single entry. The three-unit set was accepted by TK5; Color and
  Highlighting were added once SA execution and color resolution made them honest.
  Byte-identical to x3270 except in Color's fifteen color-identifier bytes, where
  our capture was taken with x3270 in monochrome mode and we advertise the identity
  pairs unconditionally — see the note on `color` in `queryreply.ts`.
  **Advertising these did not change what TK5 sends us**: it emits SA color either
  way, which the trace fixture's 113 SA orders (captured before we advertised
  anything) show.
- **SFE** implemented as a field-defining order, including the case that matters: an
  SFE with no 0xC0 pair still defines a field with the default attribute 0x00.
- **SA and MF** still parsed-and-dropped, but now counted and traced.

**Three questions that were open are now answered by measurement:**

1. **TSO does not need a screen larger than 24×80.** The session stayed 1920 cells
   throughout and ISPF reports `TERMINAL: 3277`, a device with no alternate size. The
   27×132 in the old `zti` capture was `zti` advertising its own window size. So
   alternate-geometry support is not a TSO prerequisite and remains unimplemented.
2. **TK5's ISPF sends 113 SA orders and zero MF orders.** The MF deferral therefore
   cost nothing on this path. Had MF appeared, the pre-agreed response was to fold 2a
   and 2b together.
3. **TN3270E is needed for none of this** — zero `fffb28`/`fffd28` in the whole run.

**One known divergence from x3270, deliberately not fixed:** we do not raise
enter-inhibit after answering a Query, which GA23-0059 p. 5-53 makes step 1 of Read
Partition processing and x3270 implements in `query_reply_end()`. Harmless for TSO
(it queries before any write), but a mid-session Query would leave the keyboard
unlocked over a screen the host considers frozen. Details in the stage 2a spec.

**Stage 1 is COMPLETE.** All 18 tasks of
`docs/superpowers/plans/2026-08-15-stage1-protocol-core.md` are done, `README.md` is
written, and three of the plan's four completion checks pass with real output. The
fourth (`record-mvs.txt` → 0 errors) fails because MVS/TSO needs the extended data
stream terminal type and a Query Reply — that is now **stage 2a**, the next work, not
an environmental problem as an earlier version of this paragraph said. (The TK5 host
*was* un-IPLed at one point; it is IPLed now and TSO is reachable by other clients.)
Stage 1 meets the spec's success criterion against VM/370.

**Priority changed 2026-08-17:** extended data stream + Query Reply comes **before**
the Electron GUI, because MVS 3.8j is expected to be the largest group of users and
TSO does not work without it. See *Next steps* item 4, which is where to start.

### What is proven, not merely tested

- **Live VM/370.** A full scripted session against VM/CE 1.2 under Hercules
  (`localhost:3270`): 77 commands, 0 errors, 0 program checks, reaching CMS. CP
  answers `LOGOFF` with its own timestamp and accounting, which is what proves the
  host understands our inbound stream rather than merely tolerating it.
- **CMS reached.** The corrected script logs on, IPLs CMS, gets `Ready;`, has
  `QUERY TERMINAL` answered *by CMS*, and logs off cleanly — repeatedly.
- **5 of 6 inbound records byte-identical with real x3270**, reproduced three
  consecutive times. s3270 4.5ga6 is built at `~/src/suite3270-4.5` (the user
  built it), so this needs no second machine. Procedure in `docs/live-testing.md`.
  **THE BINARIES ARE UNDER `obj/`, NOT BESIDE THEIR SOURCE — checked 2026-09-24.**
  `obj/x86_64-conda-linux-gnu/s3270/s3270` and `.../playback/playback`, both built
  2026-09-17 with gcc 14.4.0. **`ls s3270/s3270` finds nothing and is NOT evidence
  the tool is unbuilt**; that mistake was made this session. `make s3270 playback`
  answers "Nothing to be done". **`c3270` is at `~/bin/c3270`, v4.5ga6.** All of it
  needs `source /opt/lsst/software/stack/loadLSST.bash` **followed by `hash -r`** —
  without the rehash, `command -v make` reports MISSING even with its directory on
  `PATH`, which is a sharper version of lesson 12 below.
  The sixth record is the AID sent on the all-protected connect-time banner, where
  the two clients differ by design (s3270 blocks on a hardcoded `Wait(InputField)`
  at `stdinscript.c:437`); both forms are correct per `ctlr.c:796-830`. The
  earlier "5 of 5" predates the banner-dismissal fix, which added slot 0.
- The host console log shows `ttype = 'IBM-3278-2'` for our connections —
  independent confirmation from the host side. (s3270 shows `IBM-3278-2-E`.)

## The one open problem — RESOLVED 2026-08-17

**`CP READ` vs `VM READ` was a bug in the recording script, not in the client.**
We now reach CMS `Ready;` and log off cleanly, verified repeatedly, with `QUERY
TERMINAL` answered by CMS (`AUTOCR OFF, MORE 050 010, HOLD ON, TIMESTAMP OFF`)
rather than rejected by CP. Full write-up in `docs/live-testing.md` under *The
logon sequence*. In short, three host behaviors:

1. **The first Enter is consumed dismissing the screen, and its text is
   discarded.** The host sends three records within 5 ms of connect, no input
   needed: the all-protected Hercules banner, then the real input field
   (`SF(0x4d) IC` at 1759), then the VM/370 logo over the top. The old script
   typed `LOGON` as its first input, so it was thrown away and everything after
   was off by one — the "password" hit a fresh `CP READ` as a command. Fix: two
   Enters after connect before typing.
2. **Use `Wait(Settle)`, not `Wait(InputField)`, on that first screen.** The
   banner is 19 all-protected fields, so for ~1 ms there is no field to match;
   losing that race costs a full timeout and an `error`. Settle doesn't race.
3. **`MORE...` silently eats input.** We transmit into it (verified on the wire)
   and CMS discards it, which swallowed the `LOGOFF` and left the account logged
   on. Send `Clear` first.

**`restart` was misdiagnosed everywhere.** It is not a marker of an
already-logged-on account; it is CP's reply to any unrecognized token at `CP
READ`, confirmed by typing `FOOBAR` on a freshly logged-off account. That wrong
claim was in this file, `docs/live-testing.md`, and both conformance scripts, and
all four are now corrected.

**The instructive part:** the reasoning that sent this to the user was "our
datastream is byte-identical, so the difference must be timing." The datastream
*was* byte-identical, and the conclusion was still false — the comparison behind
it (`conformance-vm.s3270`) never sends a password at all, so it could not have
been evidence about the logon either way. Check that a comparison actually
exercises what you are attributing to it. The user's answer — that the normal
interactive flow shows no `restart` anywhere — is what turned it from noise into
a symptom.

## Environment facts that took effort to establish

- ~~**No compiler**~~, **no X, no root on this box.** A userspace GUI toolchain was built
  with a static micromamba into `~/micromamba/envs/gui` (Chromium/Electron libs,
  gtk3, libcups, fontconfig + fonts, Xvfb). **Re-verified 2026-08-28 on Electron 44.0.0
  with `--no-sandbox --disable-gpu`** — see *Where things stand*. Real Electron renders and
  screenshots under Xvfb. Invocation is in the spec's *Development Environment*.
- **THERE IS A C COMPILER. `which cc gcc` FINDING NOTHING DOES NOT MEAN THERE ISN'T ONE**
  — corrected 2026-09-17, after the "no compiler" clause above cost a day and produced a
  wrong verdict in three documents. This box is an RSP notebook container and the toolchain
  lives in the LSST stack's conda environment, which is not on `PATH` until loaded:

  ```bash
  source /opt/lsst/software/stack/loadLSST.bash   # gcc 14.4.0 (conda-forge), GNU Make 4.4.1
  ```

  **Source that script; never paste the expanded `PATH` entry**, which contains
  `lsst-scipipe-13.1.0-exact` and rots at the next stack upgrade. With it loaded,
  `make s3270` in the already-configured suite3270 tree takes **23 seconds, exit 0, TLS
  included, no extra flags**. `make playback` likewise.

  **The false claim was refutable from THIS FILE.** The next bullet has recorded an s3270
  binary built here since 2026-08-17 — the same day the "no compiler" clause was written, in
  the same document. A stated environment limit was never re-tested against the evidence
  sitting one bullet below it.
- **s3270 4.5ga6** at
  `~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270`. Use
  `-model 3278-2`. By default it advertises the `-E` (extended data stream) ttype
  suffix, so its terminal type differs from ours; that is why conformance excludes
  negotiation. **The `-E` suffix CAN be suppressed** — an earlier note here said it
  could not. Host-prefix and flag controls, all verified on the wire:
  - `S:host` → `HOST_FLAG(STD_DS_HOST)`, drops `-E` → `IBM-3278-2` (matches us).
  - `C:host` → skips the login-macro `Wait(InputField)`; needed or it hangs on
    all-protected connect screens.
  - `-oversize 80x24` → forces `IBM-DYNAMIC` (`telnet.c:2100-2101`).
  - Prefixes stack as `S:C:127.0.0.1:3271`, each with its own colon. Writing them
    together as `SC:...` is a syntax error (`double ':'`) — tested.
  None of these turn on the TN3270E telnet option (40); check for `fffb28`/`fffd28`
  in the trace if you need to know whether TN3270E was actually negotiated.

  **AND THE `-model` SUFFIX DOES NOT REACH THE TN3270E DEVICE-TYPE — added 2026-09-17.**
  `-model 3278-2` gives s3270 a bare `IBM-3278-2` TERMINAL-TYPE but it still sends
  `IBM-3278-2-E` as its DEVICE-TYPE: `tn3270e_request()` calls `create_3270_termtype(true)`
  (`Common/telnet.c:2121-2122`), which appends `-E` unless extended data stream is off or
  `S:` set `STD_DS_HOST` (`Common/telnet.c:2106`). **We send the bare form there; s3270 never
  does.** So `-model` is NOT a way to compare device types, and only `S:` or `-tn3270e off`
  moves that field. An open conformance decision, not a bug — see *Where things stand*.
  Note also **s3270 appends the LU to TERMINAL-TYPE**, `IBM-3278-2-E@VTAM`
  (`Common/telnet.c:2019-2024`), not only to DEVICE-TYPE.
- **`playback` 4.5, built 2026-09-17, at
  `~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/playback/playback` — THE PROJECT'S NEW
  REFERENCE ORACLE.** `playback -b -p PORT file.trc` replays a recorded host **and asserts
  the client's replies match the recording byte for byte** (`Matched N bytes from emulator`),
  needing **no network and no live host**. `usage: playback [-b] [-w] [-p [address:]port]
  file`. Recordings ship in the suite; `s3270/Test/devname_success.trc` is a **complete
  TN3270E negotiation including a real BIND** (`PLU-name 'IBM0SMAJ'`). **Prefer it to the
  in-repo `e-server.py`**, which we wrote ourselves and which can only check what we thought
  to encode. Use it to validate any freshly built s3270 before trusting a comparison — a
  broken build looks exactly like a hostile host.
- **Reference sources on disk.** `~/3270/ref/ga23-0059-07.pdf` plus `pages.txt`
  (greppable extracted text; Appendix F is the hex index). x3270 source at
  `~/src/suite3270-4.5/Common/`. Source for **`zti`** — the client the user actually
  drives, and the terminal interface of the `tnz` package — at `~/git/tnz`:
  readable Python and a third reference implementation. Say `zti` for the command
  and `tnz`/`tnz/tnz.py` for the library; they are the same project.
- `npm run build` — **not** `npm run build --workspaces`, which fails on the
  data-only fixtures package.

## Lessons that cost real time today

1. **Never append repeated test runs to one log file.** Doing so produced 31
   "replies" for 15 commands with a whole disconnected run hiding at the top;
   several intermediate conclusions drawn from that mapping were wrong.
2. **A probe that samples immediately after connect sees only the first record.**
   This host reliably sends three within 5 ms, but "reliably fast" is not
   "synchronous". An 8-connection probe that waited 2.5 s each time was 8-for-8
   consistent where a no-wait probe looked random.
3. **`LOGOFF` at the end of every live script is mandatory**, and the script must
   actually reach a state where `LOGOFF` can be typed — at `MORE...` it is
   silently eaten. A leftover logged-on account breaks the next run and hangs
   s3270 outright. (The original form of this lesson blamed `restart` on the
   account being in use. That was wrong; see item 5.)
4. **Verify a reference claim against the source, not by inference.** The x3270
   trace-direction bug came from reasoning about the datastream tracer when the
   network tracer uses the opposite sense — and the test written to pin it pinned
   the error instead, because it asserted the mapping abstractly rather than
   anchoring to bytes only one side can send.
5. **Check that a comparison exercises the thing you are attributing to it.**
   "Our datastream is byte-identical to s3270's, so the logon difference must be
   timing" was false reasoning from a true premise: the comparison script never
   sends a password. A byte-identical result over records that exclude the
   behavior in question is not evidence about that behavior.
6. **Ask the user what normal looks like, early.** One sentence about the
   interactive flow — no `restart` anywhere — reclassified the central symptom and
   cost nothing. It should have been the first question, not the last.
7. **A probe that reports something's ABSENCE must first be shown able to report
   its presence.** A probe script here lacked `Trace(on)`, so it grepped a log with
   zero trace records and dutifully reported "never", six runs out of six. That
   produced a confident, wrong claim ("the host sends nothing until it gets an
   AID") that survived into committed docs until traced runs contradicted it.
   Sanity-check the negative control.
8. **A mimic of the real system is a hypothesis, not evidence.** The Hercules
   `HHC02908E`/`HHC02909E` question took *four* attempts. Attempts 1-2 were armchair
   TCP reasoning. Attempt 3 was a 12-line Python server mimicking Hercules'
   accept/send/`recv()` loop — it reproduced a clean result 6 times running and was
   still **wrong**, because Hercules emits its greeting from inside libtelnet during
   the first `recv()` and the hand-rolled loop could not reproduce that timing.
   Reproducibility inside a mimic measures the mimic. What finally settled it was a
   labeled run against the real host with 15 s of silence between phases, mapped by
   client ID. When the real system is available, instrument *it*; keep the mimic for
   generating hypotheses, and say which one a claim rests on.
9. **Before blocking on a question, check that its answer could change anything.**
   Both questions escalated to the user were answerable and neither could have
   identified the cause. The console log has no message for a bad password — a
   failed logon is simply an absent `LOGON` line — so it cannot distinguish
   "password rejected" from "LOGON never arrived", which is what had happened. It
   confirms success and diagnoses nothing. Ask what *normal* looks like (that did
   crack it); don't block on a signal that is silent in the failure case.
10. **Diff the whole conversation, not just who won.** The TSO diagnosis took three
    passes because the first two compared *outcomes* between a working client and
    ours — succeeded/failed, plus the one negotiation string that differed. Dumping
    both full exchanges side by side showed the actual mechanism immediately: the
    successful one contains a `WriteStructuredField ReadPartition Query` and a
    `QueryReply` that the failing one never even receives. The answer was sitting in
    a trace already on disk through both wrong passes.
11. **When a working reference client is available, get its trace before theorising.**
    s3270 was built locally the whole time. Every wrong turn today would have been
    caught in minutes by reading its successful exchange rather than reasoning about
    what a host "must" want.
12. **A STATED ENVIRONMENT LIMIT IS A CLAIM, AND IT DECAYS — RE-TEST IT BEFORE BUILDING A
    CONCLUSION ON IT (2026-09-17).** "There is no s3270 binary on this box and no compiler
    to build one" was written into `docs/live-testing.md`, the stage 2b spec and this file,
    and used to reason that we could not tell whether z/VM 4.4's TN3270E refusal was our
    fault — **explicitly recorded as cutting against us**. Both halves were false. The
    compiler was behind `source /opt/lsst/software/stack/loadLSST.bash`, and `make s3270`
    took 23 seconds. **The refutation was already in this file, in two places**: the
    environment bullet giving the path of an s3270 built here on 2026-08-17, and lesson 11
    above saying in as many words that "s3270 was built locally the whole time". The real
    verdict is the opposite of the one recorded: **the host is at fault and our client is
    exonerated.** Two habits, both cheap: when `which X` fails on a box with a scientific
    software stack, look for the stack's activation script before concluding X is absent;
    and when a conclusion rests on "we cannot do Y here", grep the handoff for Y before
    accepting it.
    **IT HAPPENED AGAIN ON 2026-09-24, TO THE SAME PERSON READING THIS SAME FILE, so the
    lesson is restated with the two mechanisms that actually cause it.** I reported that
    building `c3270` was "a toolchain expedition, not a small job" on the evidence of
    `which make gcc cc` — and `~/bin/c3270` had existed since 2026-08-17. **(a) `hash -r`
    IS REQUIRED after sourcing the stack**, or `command -v make` still answers MISSING
    with its directory on `PATH`: the restored shell snapshot carries stale command
    hashes, so even the correct activation looks like it failed. **(b) A built binary may
    not sit beside its source** — `s3270` and `playback` live under
    `obj/x86_64-conda-linux-gnu/`, so `ls s3270/s3270` "proving" they are unbuilt was the
    second false negative in the same five minutes. **Three wrong readings, one cause:
    every one was a search that could only have found the thing in the place I guessed.**

## Bug tally, for calibration

54+ real defects found across the project, 8 critical, **nearly all of them
defects in the plan rather than the implementations**. The live host found five
that no amount of offline testing had: unreachable trace, dropped input on
unformatted screens, missing initial keyboard lock, no way to express "ready for
input", and rejected comment lines. Conformance against x3270 found three more.
Subagents found real plan bugs repeatedly and corrected asserted values three
times; that pushback was the single most valuable part of the process.

## Next steps, in order

1. ~~**Task 18** — README and completion check.~~ **Done.** `README.md` written;
   three of the plan's four checks pass, and the MVS one is blocked on the host
   rather than the code (details in the plan under Task 18, Step 3).
2. ~~**Re-record the VM fixture and golden.**~~ **Done.** The fixture now reaches
   CMS `Ready;` and the golden shows a clean LOGOFF instead of `restart`.
3. ~~**TK5 fixture.**~~ **Partly done; the TSO half is what stage 2a unblocks.** MVS
   3.8j TK5 is up on `localhost:3271` and a pre-logon fixture is committed
   (`mvs-tk5-vtam-logon.trace`): Hercules banner, VTAM's USS logon panel, and an
   `IKT00405I` rejection. Credential-free.

   **Two linked gaps block TSO: the terminal type is the trigger, Query Reply is the
   requirement.** We advertise `IBM-3278-2`; TK5's TSO answers `IKT00405I SCREEN
   ERASURE`. Measured with s3270, TN3270E option never negotiated in any run:
   `IBM-3278-2` fails while `IBM-3278-2-E`, `IBM-3279-2-E` and `IBM-DYNAMIC` reach
   TSO. But diffing the whole successful exchange shows *why*: claiming `-E` makes
   TSO send `WriteStructuredField ReadPartition(0xff) Query` and wait for a Query
   Reply, which s3270 answers and we cannot. With `IBM-3278-2` the Query is never
   sent at all. So changing the ttype alone moves the failure rather than fixing it;
   the order of work is Query Reply first, then a configurable terminal type.

   **This took three passes, and the wrong turns are instructive.** Pass 1 said
   "needs Query Reply" — right requirement, asserted before checking the Query was
   even being sent. Pass 2 said "requires TN3270E" — wrong, because the `S:` prefix
   changes the ttype *and* suppresses the option together, so it never separated
   them; `-oversize` forcing `IBM-DYNAMIC` isolated it. Pass 3 got both halves by
   diffing the full exchange rather than the outcome. Vary one variable at a time,
   and diff the whole conversation, not just who won. Full write-up in
   `docs/live-testing.md`.

   So a TSO fixture is the natural first live test *after* TN3270E lands, not
   before. Credentials, from `doc/MVS_TK4-_v100_Users_Manual.pdf`:
   `HERC01`/`<password>`, `HERC02`/`<password>`, `HERC03`+`HERC04`/`<password>`,
   `IBMUSER`/`<password>`. The logon procedure is RESET+CLEAR on first connect to a
   terminal address, then the bare userid — or `HERC02/<password>` in one field, which
   skips the password prompt. `TSO` and `LOGON HERC01` both get `INPUT NOT
   RECOGNIZED`.
4. ~~**STAGE 2a — extended data stream + Query Reply.**~~ **DONE 2026-08-18, verified
   against a live host.** All three pieces shipped: configurable terminal type, Query
   Reply, and SFE. The acceptance test (`packages/cli/scripts/record-mvs.txt` with
   `-model 3278-2-E`) reaches the ISPF primary option menu and logs off cleanly.
   Details above under *Where things stand*, measurements in `docs/live-testing.md`.

   **Alternate geometry was NOT delivered and is not needed for TSO** — we advertise
   24×80 as both default and alternate size, which the manual prescribes for a device
   with no alternate size, and the live run confirmed TSO uses whatever the client
   offers. Mid-session resize is unimplemented.

   **Worth knowing about the process, because it was the most productive part:** six
   real defects were found in the *plan* rather than the implementations, every one by
   an implementer checking a primary source instead of trusting the instruction. The
   plan said reject zero-length structured fields (the manual makes them legal, and
   rejecting would have hung on a Query sent as the last field); said `find` where the
   manual requires last-wins (`findLast`); shipped a test helper that OOMed the vitest
   worker because the fixture is IAC-doubled; asserted the conformance goldens enforce
   the default ttype when they cannot; quoted a manual string that greps to zero hits;
   and omitted IAC-doubling from session-level test bytes, which made a negative test
   pass for the wrong reason. Mutation testing during review also found two tests that
   passed with the behavior they claimed to pin deleted. **Keep asking implementers to
   verify against `pages.txt` and x3270 rather than accepting the task text.**

5. **Stage 2b — TN3270E proper**, the telnet option (40): DEVICE-TYPE/FUNCTIONS
   subnegotiation, the 5-byte data header, BIND/UNBIND, SNA responses, LU selection.
   **Deliberately after 2a, because TSO needs none of it** — zero `fffb28`/`fffd28`
   in any successful run, and `zti` reaches TSO with `use_tn3270e = False`. Its own
   payoff is LU names, printer sessions and response handling.

6. **Stage 3 — the Electron GUI.** The renderer constraint to remember: cell content
   is a tagged variant, so dispatch on `kind` rather than assuming a font lookup,
   because Programmable Symbol Sets are a committed later deliverable.
