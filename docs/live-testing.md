# Live-host testing runbook

**Status: a live VM/370 session has been recorded.** See the *Recording log* at
the end of this document for what ran, what it found, and what remains. MVS 3.8J
has not been recorded — no such system exists yet.

This document is both the procedure and the log: the steps below are what to run,
and the Recording log says what happened when they were run.

## Executed so far

- **THE FULL KEYBOARD'S FUNCTIONAL COVER, 2026-10-23 — NO LIVE HOST RUN WAS NEEDED, AND THIS IS
  WHY.**

  Every action a cap raises is one an existing keypad button or chord already raises, through the
  same `applyAction` — so nothing new reaches the wire and no host could tell a cap from a
  keystroke.

  **What is now proven in a real browser,** by `browser-clicks.mjs`'s keyboard phase: one cap from
  EVERY region reaches the gateway as the right action, compared on the full action object; an
  inert cap sends nothing; and the one-shot Shift arms, sends the shifted legend and is spent. Each
  cap is asserted on TWO independent witnesses — what the page sent over the socket and the
  gateway's own decoded log — because a mutation renaming the IPC frame kind satisfied the
  browser-side probe alone. Plus `Ctrl+B` in `keys.mjs`, the GUI's own witness for the chord.

  **Three things that cover proved about itself, each by mutation:** making every cap dead left all
  TEN of the phase's layout properties green and the harness at 8/8, so layout cover said nothing
  about function; a PF cap sending the wrong number passed a `kind`-only comparison, which is why
  the full action object is compared; and **an inert cap made actionable passes the ENTIRE unit
  suite** — `keyboard3279.test.ts:193` asserts only that MORE THAN THREE caps are inert and that
  each inert cap's name says why, so it pins neither the count exactly nor which caps they are, and
  the browser check is that cap's only witness.

  **What is still NOT machine-checkable, stated rather than left to be inferred:** the LAYOUT'S
  FIDELITY to the reference photograph. Every cap's legend, position and width was read from
  photographs by eye, and no test can tell a correct keyboard from a plausible one. Two caps remain
  deliberately ambiguous — the arrow cluster's center diagonal (`↖`, inert as "diagonal arrow,
  function unidentified", since `Home` already has a cap of its own) and `Ex Sel` (inert as "not
  implemented: ambiguous function") — and three glyphs are approximations no Unicode point draws
  correctly: the `a` under a caret for Insert (`⌃`), the `a` with a diagonal strike for Delete
  (`↛`), and that strike doubled for its unimplemented shifted form (`↛↛`). An SVG is the someday
  fix for all three.

- **CHILD-WINDOW KEYSTROKES, 2026-10-23 — NO LIVE HOST RUN WAS NEEDED, AND THIS IS WHY.**

  The GUI's keypad and keyboard windows now forward the physical keyboard to the session. **Every
  action a forwarded keystroke can raise is one an existing chord or cap already raises**, through
  the same `actionForKey` table and the same `applyAction` — so there is no new wire format, no new
  protocol message, and no path a host could tell apart from a keystroke in the terminal window.

  **What IS proven, offline:** `forwardKeys.test.ts`'s 11 cases cover the table lookup, the
  unclaimed-key drop, `preventDefault` in both directions and the form-control skip; and both
  documents were LOADED in a real `BrowserWindow` where real input arrived at main's own
  `ipcMain.on('action')` as `{kind:'attn'}` for Ctrl-A, `{kind:'type',text:'x'}` for a plain
  character and `{kind:'enter'}` for Enter, in both windows.

  **What is NOT verified:** whether a real operator's modifier habits feel right in a child window
  — in particular that HELD PHYSICAL SHIFT does not arm the on-screen one-shot, which is out of
  scope by the user's decision (*"if it feels weird we will revisit it later"*). Also unverified on
  macOS and Windows, where `keys.ts` already records that Option/AltGr behave differently — both
  report `AltGraph`, Windows reports AltGr as `ctrlKey+altKey`, and a Mac's left-Option may be
  remapped to Command. That reasoning lives in `canvas/src/keys.ts`, which is the table
  `forwardKeys` calls, so a child window inherits it unchanged — and inherits its platform gaps too.

- **THE DIRECTION LABELS AND THE `send` DEFAULT ARE BUILT — AND THIS ONE NEEDED NO LIVE RUN,
  2026-10-22.** Said in the heading because the convention in this file is that an unqualified
  claim was witnessed on a host: **the emitted keywords are byte-identical to before**, so there is
  nothing a host could tell apart. `formKeywords` still emits `Direction=send`; only what is DRAWN changed.
  Spec `docs/superpowers/specs/2026-10-22-direction-labels-design.md`, plan
  `docs/superpowers/plans/2026-10-22-direction-labels.md`.

  **This closes the defect that cost a real file.** On 2026-10-07 the user — an expert on this
  protocol, driving their own client — read the bare `send`/`receive` the wrong way round and
  **overwrote their own `PROFILE EXEC A`** under `Exist=replace`. The form now reads:

  ```
  > Direction   send: local to host
    Host        tso
    Local file  -
  ```

  which is the point of saying `local` rather than `this browser` (the phrasing first proposed):
  it sits directly above `Local file`, so the two lines explain each other — **and it is true in
  all three front ends**, where the web gateway's "local" is a browser but the TUI's and GUI's is
  this machine's filesystem.

  **BOTH DEFAULTS ARE NOW `send` — the form AND `parseTransferKeywords`**, a deliberate break with
  x3270 (which initializes `receive_flag` true, `ft.c:319`). The user's reason: people are far more
  likely to use `IND$FILE` to get something INTO a historic S/370 system than to get it out, so
  until VM has a TCP/IP stack this client's job is mostly putting software onto these machines.

  An earlier revision the same day kept the two APART — form `send`, parser `receive` — arguing an
  unattended script has no label to read. **The user overruled that and the risk was accepted, not
  refuted:** a script written against x3270's default now means the opposite, and under
  `Exist=replace` that overwrites a host dataset rather than a local file. It is documented at the
  default, in the README, and in the single test that pins it; the superseded argument is kept
  verbatim in the spec.

  **39 of 48 `Transfer(...)` calls in `cli/test/runner.test.ts` had relied on that default without
  naming it**, and 23 tests failed when it moved. All 48 now state their direction, which is the
  discipline `cli/scripts/*.txt` already followed — and why no shipped script changed meaning.

  **What offline evidence there is, and it is unusually good for a UI change:**

  - **2487 unit tests**, including the pair that distinguishes a display mapping from a renamed
    value: the keywords must contain `Direction=send` and must NOT contain the label text.
  - **A real browser reads it**: `browser-clicks`'s `overlay` phase reports *"the direction reading
    `"send: local to host"` while still submitting `"send"`"*. **Mutation-proved** — making
    `optionLabels` the identity turns that phase red.
  - **The TUI's whole box is pinned inside 24x80**, and every line pinned to one width. That second
    invariant is not cosmetic: a short line once let a live host's screen show through beside it.
  - **Both golden harnesses still match** (`shot` 2/2, `browser-shot` 1/1).

  **TWO HARNESSES CAUGHT THE EXPECTED KNOCK-ON, which is the part worth recording.** `applicable()`
  shows `Recfm` only on a send, so opening on send draws **one more field row** — `transfer.mjs`
  went 9/10 on its `FIELD_ROWS = 6` literal and `transfer-harness-flags.test.ts` went red on the
  same number. Two independent signals that the arithmetic had to be re-derived rather than bumped.

  **THE REMAINING EXPOSURE, STATED SO IT IS NOT MISTAKEN FOR CLOSED:** naming the endpoints does
  nothing about a CORRECT direction with a WRONG `Host file`. An operator can still overwrite a
  different host dataset deliberately, and `Exist=replace` is still one cycle away. There is also
  **no confirmation prompt** — x3270 has none either, and a modal on every transfer would be worse
  than the disease.

- **THE WEB TRANSFER UI IS LIVE-VERIFIED THROUGH A REAL BROWSER, BOTH DIRECTIONS, 249 BYTES
  BYTE-IDENTICAL — 2026-10-22.** Driven BY HAND by the user, which is what this feature needed:
  a `DrawCell` carries an atlas glyph index and no character (`canvas/src/index.ts:44`), so no
  harness in this repo can read the terminal half of the page as text.

  **Operator's browser: Firefox 158.0.1 on macOS. Transfer at ~03:02 UTC.** The browser matters
  more than usual here — see the save-route finding below, which is the opposite of what this
  entry first claimed.

  **Host:** VM/370 Community Edition V1 R1.2 on `localhost:3270`, CMS, userid `CMSUSER`,
  **CUT engine** (MECAFF implements no DFT — see the 2026-09-25 entry). Gateway:

  ```bash
  node packages/web/dist/main.js --listen 8017 \
    --allow-origin https://usdf-rsp.slac.stanford.edu \
    127.0.0.1:3270 -insecure -model 3278-2-E
  ```

  **Browser reached it through JupyterHub's proxy**, not from localhost — there is no browser in
  the RSP environment the gateway runs in, so the operator's browser was on a different machine
  entirely: `https://usdf-rsp.slac.stanford.edu/nb/user/athor/proxy/8017/`. This is the
  reverse-proxy deployment the two bugs fixed at `7878485` were about, and it worked first try with
  the trailing slash and `--allow-origin` both present.

  **What transferred:** a 249-byte random binary, sent to `WEBX DATA A` with `Recfm=variable`,
  then received back and saved. **Byte-identical**, verified by the user against the source's
  sha256 (`52f52dc2ccce3e5b64b2ff89680eaca2fcd55d82b4f664eede9c689f6950ce71`). `WEBX DATA A`
  erased and `CMSUSER` logged off afterwards, so no reconnect trap is handed forward.

  **STATE THE GAPS, because this file's convention is that an unqualified claim was witnessed:**

  - **THE SAVE ROUTE EXERCISED WAS THE `<a download>` FALLBACK, AND THE PICKER IS THE ROUTE STILL
    UNWITNESSED LIVE.** This is the REVERSE of what this entry and the plan both first said, and the
    reversal is worth keeping because the reasoning that produced it was wrong twice over.

    The operator was in **Firefox 158.0.1**, and **Firefox implements `showSaveFilePicker` in no
    version at all** — checked against caniuse's File System Access data 2026-10-22, which shows
    Firefox 2–161 unsupported and records **Mozilla's position as "harmful"**, so it is not coming.
    Safari is unsupported across every version too. So `'showSaveFilePicker' in globalThis` was
    FALSE, `transferBoot.ts:124` injected `undefined`, and `saveFallback` ran.

    **A FILE DIALOG APPEARED ANYWAY, AND THAT IS WHAT MADE THIS MISREADABLE.** Firefox's own
    *always ask where to save files* preference prompts on an `<a download>` click, so the operator
    saw a save dialog and reported one — and a dialog was taken as proof of the picker. **A VISIBLE
    SAVE DIALOG DOES NOT IDENTIFY THE ROUTE.** The only reliable discriminators are the browser
    (Chromium-family or not) and the context (secure or not).

    **The plan's stated REASON was also wrong, independently of which route ran.** It said a
    localhost gateway makes the picker available "localhost being a secure context" — true, but ANY
    secure context does it, and the proxied `https://` origin here was one. So secure context was
    never the deciding factor on this run; **the browser was.**

    **Closing the picker gap needs a Chromium-family browser** (Chrome/Edge/Opera desktop, 105+) in
    a secure context. Neither of this project's live runs has used one, and the author's own stated
    target is a Mac — where Safari cannot do it either.
  - **The 10 MB refusal was checked offline only**, never against a host dataset that size.
  - **`LISTFILE WEBX DATA A` was not captured.** The send's success rests on the client's report
    plus the byte-identical receive of the same file, which is strong but is not the independent
    host-side confirmation the plan asked for.
  - **One file, one size, one host, one engine.** No DFT host (TK5) was driven from the browser,
    and no file large enough to exercise chunking across many frames.

  **AN UNIMPLEMENTED SPEC REQUIREMENT, FOUND BY THIS MISREADING AND NOT BY ANY TEST.** The spec
  says the feature detection is one `'showSaveFilePicker' in window` test *"and the overlay says
  which route it will take so the operator is never surprised about where the file went"*
  (design doc `:302`). **The overlay says no such thing** — the only text naming either route
  lives in CODE COMMENTS (`transferBridge.ts:52`, `transferGateway.ts:415`), and the Save button
  is unlabelled as to destination. Had that line been built, the operator's report would have
  identified the route and this entry would not have had to be rewritten. **The misrecording IS
  the cost of the missing feature**, which is the strongest argument for building it.

  **A UX defect the run found: the operator must click Start and then Save**, and found the second
  click unintuitive — *"if I started the transfer, of course I want to save the file"*.

  **THE CONSTRAINT APPLIES TO THE PICKER ONLY, AND THE OPERATOR WAS NOT ON THE PICKER** — which is
  what the browser correction above changes about this defect, and why it is stated after it.
  `showSaveFilePicker` requires **transient user activation**, and the click that started the
  transfer is spent by the time `transferDone` arrives (`transferBoot.ts:471-478`, spec decision 6
  condition 2), so on Chromium the dialog genuinely cannot be opened from the completion callback.
  **But `<a download>` has no activation requirement at all**, so on this operator's own browser —
  Firefox, the fallback route — auto-saving on completion is **possible today**.

  **THE AWKWARD CONSEQUENCE:** implementing auto-save only where it is possible makes the two
  routes behave differently, and gives the browsers WITHOUT a picker the smoother flow. Uniformity
  and the better flow are in genuine conflict.

  **RESOLVED THE SAME DAY: THE USER DECLINED AUTO-SAVE AND CHOSE THE MIDDLE OPTION, WHICH IS NOW
  BUILT.** Spec `docs/superpowers/specs/2026-10-22-save-affordance-design.md`, plan
  `docs/superpowers/plans/2026-10-22-save-affordance.md`. Most of the reported friction was not
  knowing Save was the next step, so: the completion message now names Save, the button takes the
  focus so Enter saves, and every overlay button got a focus ring — `ui.css` had **no `:focus` or
  `outline` rule at all** beforehand, which made this an accessibility fix for a form built to be
  keyboard-navigable. All three facts derive from one `hasUnsaved()` read, so the text, the
  enablement and the focus cannot disagree.

  **AND BUILDING IT FOUND A DEFECT THAT THE USER HAD ASKED ABOUT IN ADVANCE** — *"assuming there's
  some highlighting that shows focus, and if not, let's add some"*. The first ring used
  `:focus-visible`, correct for any button an operator tabs to, and **it did not paint on the
  programmatically focused Save button**: the harness reported `:focus-visible matched: false` with
  the focus correctly on `#transfer-save`. `:focus-visible` is decided by the UA's heuristic about
  the user's **last input modality**, not by how the focus was set — and the operator reaches a
  completed transfer by CLICKING Start, so the modality is pointer and the ring is suppressed
  (confirmed against MDN 2026-10-22). **The autofocus would have landed invisibly, which is the
  whole defect it exists to cure.** `#transfer-save` now opts into plain `:focus` as well; the
  selector is deliberately narrow, because clicking THAT button saves the file and then disables
  it, so the left-behind-ring objection to `:focus` cannot arise for it.

  **Covered by `browser-clicks.mjs`'s `progress` phase**, which now asserts `activeElement` is Save
  after a completed receive, that Save is **not** focused mid-transfer, that the status line names
  it, and that a `2px solid` outline is **resolved on it** — a `getComputedStyle` read, the first in
  this repo's harnesses, because matching `:focus` would be trivially true and would prove nothing
  about a stylesheet that forgot to style it. **Mutation-proved with three mutants** — dropping the
  focus call, dropping the hint, and removing the outline declaration each turn the phase red (6/7).

  **THE RING IS LEGIBLE — WITNESSED BY THE USER IN FIREFOX 158.0.1 ON macOS, 2026-10-22, over the
  proxied gateway.** They ran a transfer through the merged code and reported the status text as
  described and the ring readable. That closes the one claim this entry could not make from a
  harness: `outlineStyle: solid` is not "a human can see it", and nothing here reads computed
  styles for legibility. **A 2px `Highlight` outline against the overlay's `Canvas` background is
  now a measured-good combination on that browser** — untested on Chromium, where `Highlight`
  resolves differently, and untested in a dark system theme.

  **NOTE, 2026-11-12: the Save step this record describes was removed the same day.** A receive
  now downloads through `<a download>` as soon as it completes, named from the host file; there
  is no Save button, no focus ring to read, and no `showSaveFilePicker` route. The record above is
  left as it was recorded and is not rewritten. The new flow is **not yet live-verified**: owed is
  a receive from VM/CMS in Firefox and in Chrome, landing under the derived name with no further
  clicks.

- **THE KEYPAD IS REAL HTML CONTROLS IN BOTH FRONT ENDS — OFFLINE EVIDENCE COMPLETE, AND NO LIVE
  RUN IS NEEDED, 2026-10-06.** The second clause is the unusual one and it is worth stating plainly:
  **nothing about this change alters what reaches the host.** A keypad button raises the same
  `Action` it always did, through the same `applyAction`; only the thing the operator clicks moved
  from a blitted canvas region to a DOM button. There is no new wire format, no new protocol
  message, and no path a host could tell apart.

  **What IS proven, and how:**

  ```bash
  npm run build && npx tsc --build --force packages/gui packages/web
  node packages/gui/scripts/clicks.mjs          # 9 buttons, 10 actions in order
  node packages/web/scripts/browser-clicks.mjs  # 9 buttons, 9 actions, over a WebSocket
  ```

  `clicks.mjs` opens the GUI's keypad **window** with a real `Ctrl+K`, clicks nine buttons by
  querying `button[data-label=...]`, and compares the whole ordered action sequence from main's own
  log. `browser-clicks.mjs` does the same against the **web overlay** in a served page and reads
  the GATEWAY's log back over the socket — which is the only thing in the repo that loads that
  overlay in a browser at all. Both sample one button from every block of `KEYPAD_BLOCKS`, so no
  block can go dead unseen, and both include `SysRq` and `NewLn`, the two keys with no chord
  anywhere.

  **The ten-action/nine-action difference between them IS an assertion.** `clicks.mjs` expects a
  leading `toggleKeypad` because in Electron that action crosses IPC and main logs it;
  `browser-clicks.mjs` expects nine, because the browser intercepts the chord client-side and it
  never reaches the gateway. A tenth entry there would mean that interception had broken.

  **Mutation checks that make those numbers mean something.** Removing the client-side toggle, and
  separately dropping one served module, each fail `browser-clicks.mjs` with
  `the overlay had no clickable button -- did Ctrl+K open it?`. Swapping two keys' actions in the
  shared view reddens the label/action pairs.

  **Four defects this found that reasoning had not,** all in the web half and all invisible to the
  unit suite: `keypadUi.ts` sitting in `packages/gui` where the gateway cannot import it; two
  missing entries in `httpstatic.ts` (one of which made `bridge.js` fail to load entirely, so the
  error surfaced in `renderer.js` as `Cannot read properties of undefined (reading 'onAtlas')` —
  naming the wrong file); and `ui.css` styling `body`, which **displaced the 3270 canvas by 15px**
  and would have put every keypad and selection click off target in the browser, silently.

  **Not verified, stated rather than left to be inferred:** the keypad's APPEARANCE, by anything.
  The golden that photographed the drawn keypad was deleted rather than regenerated — HTML in
  system fonts is machine-dependent, which is the one thing that stops a golden reproducing. And
  macOS, where the window chrome and the menu bar differ and no harness on this box can look.

- **COPY AND PASTE IN THE GUI — OFFLINE EVIDENCE COMPLETE, LIVE PASTE NOT YET WITNESSED,
  2026-10-05.** Said in that order deliberately, because the offline half is strong and the live
  half is simply absent rather than failing.

  **What IS proven, and how.** `packages/gui/scripts/select.mjs` drives a real drag under Xvfb —
  Chromium `mouseDown`/`mouseMove`/`mouseUp` through `sendInputEvent`, the renderer's own `cellAt`,
  `sendAction`, the IPC hop, main's `extractText` over `resolve(snapshot)`, `clipboard.writeText`,
  and then the OS clipboard **read back through Electron**. **3/3 cases, asserting the EXACT text**
  against the replayed fixture's screen: one row with trailing blanks trimmed (`" MENU"`), two rows
  joined by a newline, and a column out of the middle of a row. *(4/4 since 2026-11-03: a fourth
  case drags inside ONE cell and copies `"M"`.)* Nothing short of the read-back is
  honest — every earlier step can pass while the text never reaches the clipboard.

  ```bash
  npm run build && npx tsc --build --force packages/gui packages/web
  node packages/gui/scripts/select.mjs        # 4/4 selection cases passed (3/3 before 2026-11-03)
  ```

  **The mutation that makes that number mean something.** Put `if (Date.now() > 0) return;` at the
  top of the `mousedown` selection branch in `canvas/src/renderer.ts`. `npm run build`,
  `npm run typecheck` and **all 2312 unit tests stay green** while `select.mjs` reports
  `copied=false` and an empty clipboard on all three cases. The entire gesture is dead and the fast
  gate cannot see it — which is the whole argument for this harness existing, and the same shape
  `clicks.mjs` measured for the keypad in 2026-09-16.

  **Paste's semantics are unit-tested, not live-witnessed.** Every rule is measured from
  `Common/kybd.c` and pinned in `frontend/test/paste.test.ts`, including the two that would have
  been guessed wrong — `\n` is Newline and **not** Enter (`:3928` against `:3957`), and `\f` types a
  space where outside a paste it is Clear (`:3918` against `:3920`). The `just_wrapped` suppression
  is mutation-verified. What none of that proves is that **a 38-character dataset name lands in
  TSO's `Option ===>` field on a real host.**

  **The live check, when a userid is free.** Probe first — type the userid at the VTAM panel and
  compare `IKJ56425I ... IN USE` against `ENTER CURRENT PASSWORD FOR` — and remember **a failed TSO
  run strands one**, because its `host:logoff` is typed into whatever wrong screen the failure left
  behind. Then: log on, reach ISPF, put a dataset name on the clipboard, press the paste accelerator
  over the `Option ===>` field, and confirm the characters land and that **no Enter was sent** (the
  panel must still be waiting, not submitted). **If it fails, use the offline replay probe BEFORE a
  second live run** — `TN3270_GUI_REPLAY` plus the action log settled in one line what five live
  hypotheses could not, and it costs no userid.

  **Not verified, stated rather than left to be inferred:** the live paste above; and macOS, where
  the accelerators differ (`Cmd-C`/`Cmd-V`) and no harness on this box can press them.

  **SUPERSEDED 2026-10-27 — the web gateway now has BOTH copy and paste**, so the sentence that
  stood here ("the web gateway, which refuses both copy and paste ... the action is rejected at
  decode") is false. Paste landed 2026-10-26 via the page's own `paste` event; copy's gesture
  landed 2026-10-27 as `Ctrl-Shift-C` / `Cmd-Shift-C`.

  **AND A CLAIM THIS DOCUMENT USED TO MAKE IS ALSO FALSE: the OS clipboard IS machine-checked**,
  over loopback. `browser-clicks.mjs` drives the real chord through Chromium's input pipeline and
  reads the actual OS clipboard back, over a sentinel. Measured on that run: `isSecureContext` is
  **true** on `http://127.0.0.1`, `navigator.clipboard` is an object, and both clipboard
  permissions are `granted` — Chromium treats loopback as secure even on plain `http`.

  **FIREFOX/LINUX DOES NOT PASTE ON `Ctrl-Shift-V`; CHROMIUM DOES. 2026-10-27, user-reported and
  measured on our side.** The user asked for the chord on symmetry grounds -- `Ctrl-C` is Clear so
  `Ctrl-Shift-C` is copy, therefore `Ctrl-Shift-V` should paste. **It already does, and no code
  change was made or needed.** Measured three ways:

  - `actionForKey` returns `null` for BOTH `Ctrl-V` and `Ctrl-Shift-V`, so the keymap claims
    neither and neither is `preventDefault`ed away;
  - `forwardPaste` accepts ANY `paste` event -- it has no modifier filtering at all;
  - driven end to end against the real gateway by temporarily pointing `browser-clicks.mjs`'s
    `webPaste` press at `CDP_CTRL | CDP_SHIFT`: the gateway logged
    `action: {"kind":"paste","text":"TN3270-PASTE-PROBE"}`, the text was verified on screen, and
    the phase stayed **13/13**. (Reverted; the committed harness still drives plain `Ctrl+V`.)

  So the chord works wherever the BROWSER raises a `paste` event for it.

  **CONFIRMED BY THE USER IN BOTH REAL BROWSERS, 2026-10-27, which is what makes this a live
  witness rather than a probe result: `Ctrl-Shift-V` PASTES IN CHROMIUM AND DOES NOT IN
  FIREFOX/LINUX.** My own Electron-Chromium probe agreed (both chords fire `paste` with
  `isTrusted: true`), but Electron is not a browser and could not have settled Firefox either way.
  Firefox reserves `Ctrl-Shift-V` for paste-as-plain-text in editable contexts, and a canvas with
  nothing editable focused gives it nothing to act on.

  **So BOTH engines are now witnessed for paste**: plain `Ctrl-V` works in both, and the shifted
  form is Chromium-only. No code is engine-conditional -- the difference is entirely in which
  events the browser raises.

  **THIS IS NOT FIXABLE BY BINDING THE CHORD.** The only way to paste from an arbitrary keystroke
  is `navigator.clipboard.readText()`, which prompts for permission in Chromium and **does not
  exist in Firefox** -- the measurement that made this feature event-driven rather than
  keymap-driven in the first place. Binding it in `keys.ts` would be strictly worse: the keymap
  would then `preventDefault` the chord, which in Chromium would SUPPRESS the working paste.

  **THE LIVE PASS IS DONE, 2026-10-27/28 — FOUR BROWSERS, AND THE LAN GAP IS MEASURED.** Driven by
  the user. Supersedes the owed-items list below, which is kept for its reasoning.

  **Browsers:** Safari/Mac, Firefox/Mac, Firefox/Linux, Chromium. `Ctrl-Shift-C` copies in all of
  them. Paste works in all, `Cmd-V` included. `Ctrl-Shift-V` is Chromium-only (browser behavior,
  not ours). **`Cmd-C` does nothing anywhere** — Safari beeps, Firefox is silent — because there is
  **no `copy` event listener in `packages/canvas` at all**; nothing is swallowing it, nothing is
  listening. Fixable: a Chromium probe fires `copy` with `isTrusted: true` and a writable
  `clipboardData` even with no DOM selection, so a listener need only be a second trigger for
  `copySelection()`.

  **THE LAN / NON-SECURE-CONTEXT CASE, which no harness here can reach — now witnessed.** Gateway
  on `kamrui`, Hercules on `pi4`, Mac browser, plain `http` at a LAN address. The gateway logged
  `copy: 28 chars` — extraction and protocol correct — **and nothing reached the pasteboard.**
  Reproduced in a real non-secure context: `isSecureContext=false`,
  `typeof navigator.clipboard === 'undefined'`. So `writeClipboard`'s `clip === undefined` branch is
  the live path on a LAN deployment, and **`localhost` is secure even over `http` while a LAN
  address is not**. Working LAN copy needs `--tls-cert`.

  **ALL THREE DEFECTS BELOW ARE FIXED on branch `diagnostics`, 2026-11-02.** The copy refusal now
  paints on the canvas, remedy-first (`copy failed: use https (--tls-cert) or localhost -- ...`);
  `onmessage`'s chain has a `catch` that paints `gateway message could not be read: <cause>`; and
  the gateway prints `host H:P unreachable: <cause>` on stderr. The TUI, CLI and Electron GUI were
  each DRIVEN against `no-such-host.invalid` and already report it (`fatal: getaddrinfo ENOTFOUND`,
  a `data:` line, and `TLS connection to ... failed (ENOTFOUND)` respectively), so only the gateway
  swallowed it. **The LAN branch IS reachable from this box after all:** Electron's Chromium
  pointed at the gateway on `http://192.168.70.115:<port>/` gets `isSecureContext: false` and no
  `navigator.clipboard`. A real drag plus `Ctrl+Shift+C` there painted the new message, and the
  same probe on unfixed `main` painted nothing while the gateway logged `copy: 21 chars`. That was
  a one-off probe in `/tmp`, NOT a harness in the repo.

  **TWO DEFECTS IT FOUND, both diagnostic, both unfixed as of 2026-10-28 (budget):**

  1. **The refusal never reaches the operator.** `bridge.ts:311` warns to `console.warn` only, so
     the copy silently does nothing while `copy: N chars` reads as success. It belongs on the
     `error` frame, with the remedy named (`https` via `--tls-cert`, or `localhost`).
  2. **The user saw NO console message at all**, which (1) does not explain. Suspect
     `bridgecore.ts:334` — `onmessage` is `void (async () => {...})()` with no `catch`, so a throw
     before the `copyText` branch disappears entirely. Unconfirmed; needs
     `window.isSecureContext, typeof navigator.clipboard` from that console.

  **AND A THIRD, FOUND ON THE WAY AND WORTH MORE THAN EITHER.** The gateway could not resolve
  `pi4` — a plain DNS failure — and **printed nothing**. `web/src/main.ts:59` swallows the host
  connect into `.catch(() => {})`, so the only symptom was `X Disconnected`, which is
  `core/src/oia.ts:199`: **the 3270 OPERATOR STATUS LINE, not a gateway error.** Bind, origin, auth
  and the WebSocket upgrade were all debugged first and all were fine. `curl` proved both the page
  and the upgrade. **An unresolvable host is startup-shaped — it fails identically for every
  browser that ever attaches — so it belongs on stderr beside the startup warnings.** Check the CLI
  and Electron GUI for the same swallow; all three share `defaultSession`.

  **NATIVE `Cmd-C` WORKS ON A REAL MAC — WITNESSED BY THE USER 2026-11-02**, in Firefox, Chromium
  and Safari, against the homelab gateway with Hercules elsewhere on the LAN. The same pass
  confirmed fix 1 at a plain-`http` LAN address: the red `copy failed: use https ...` line appeared
  and the pasteboard was unchanged, as it must be.

  **AND IT FOUND ONE MORE MISLEADING LINE, NOW FIXED.** In that failing LAN case the gateway still
  printed `copy: N chars`, which reads as success. The gateway cannot see the browser's clipboard;
  all it knows is that it extracted the text and sent it. The line now reads
  `copy: sent N chars to the browser`. The browser's write is reported on the canvas, where the
  operator is looking.

  **LINUX DESKTOP, user, 2026-11-02:** `Ctrl-C` Clears and leaves the clipboard alone,
  `Ctrl-Shift-C` copies, and `Ctrl-V` pastes, all as expected.

  **SUPERSEDED 2026-11-03 BY BRANCH `fetch-ahead-copy` (MERGED TO `main` 2026-11-04; `Cmd-C` LIVE-PASSED IN SAFARI AND FIREFOX): the
  limit below was the old design's, and the fetch-ahead design it names IS NOW BUILT.** The page
  prefetches the selection's text when the drag ends (`{kind:'selection'}` ->
  `{kind:'selectionText'}`), and the `copy` event writes it synchronously with
  `clipboardData.setData` + `preventDefault`, which needs neither user activation nor a secure
  context. `Ctrl-Shift-C` raises the same event via `execCommand('copy')`. With nothing cached the
  old async path still runs as the fallback. Machine-checked in Chromium only: `browser-clicks`
  16/16 over loopback, `browser-lan-copy` 2/2 at a plain-`http` LAN address. The record below is
  kept as the measurement that motivated it.

  **MENU COPY DOES NOT WORK, AND THAT IS A LIMIT OF THE DESIGN, NOT A REGRESSION.** *(Superseded,
  above.)*
  - **Edit > Copy in Firefox** fires `forwardCopy`, but the canvas painted `copy failed: the browser
    refused the clipboard: NotAllowedError: Clipboard write was blocked due to lack of user
    activation`. The text arrives from the gateway asynchronously, and `navigator.clipboard
    .writeText` needs transient user activation. A keystroke in the page grants that; a choice from
    the browser's own menu does not. So `Cmd-C` and `Ctrl-Shift-C` work and the menu item cannot.
    Fix 1 reported the refusal correctly. Chromium's Edit menu was not tried.
  - **Right-click in Firefox** offers only "Copy Image", because the screen is a canvas.
  - The way to get menu copy would be to fetch the selection's text ahead of time, when the drag
    ends, and write it synchronously in the `copy` event. That would also make copy work at a
    plain-`http` LAN address. NOT BUILT; it is a redesign of a copy path that has just been
    live-verified. *(BUILT 2026-11-03 on `fetch-ahead-copy`; see the superseding note above.)*

  **OWED BEFORE `fetch-ahead-copy` MERGED — THE LIVE PASS THAT GATED IT, 2026-11-03 (MERGED 2026-11-04; the items the Mac pass below did not report are still unconfirmed).** In
  **Firefox, Safari and Chromium**, each **at a plain-`http` LAN address AND over `localhost`**:
  drag a selection, then try **`Ctrl-Shift-C` / `Cmd-Shift-C`**, **`Cmd-C`** (Mac) and **Edit >
  Copy**, and paste each somewhere else. Every one should paste the selected text. Watch the
  gateway's stdout: a drag end logs `selection: sent N chars to the browser`, and **a copy served
  from the cache logs NO `copy:` line**. A `copy: sent N chars` line means the fallback ran; on a
  plain-`http` LAN page that fallback should paint `copy failed: use https (--tls-cert) or
  localhost ...` as a notice that keeps the selection; pressing again, with no re-drag, should then
  copy once the drag's `selection:` line has appeared, and bring the screen back with the highlight. Also confirm on Linux that `Ctrl-C` still
  Clears and leaves the clipboard alone, and that right-click still offers only "Copy Image".
  - **THE ONE ITEM NO HARNESS HERE CAN SETTLE: Firefox and Safari BOTH on a plain-`http` LAN
    address.** Only Chromium is machine-checked there (`browser-lan-copy` 2/2). The residual risk is
    named in `renderer.ts` above `copyByChord`: a browser that DISPATCHES the `copy` event but
    refuses the data it set would lose that copy SILENTLY, with no fallback, because the event did
    reach our listener. If either browser does that, the fix belongs in `copyByChord`.
  - **The 2026-11-02 Mac `Cmd-C` witness predates this branch**, which changed `forwardCopy`'s
    cached branch to call `preventDefault`. It must be re-witnessed, not inherited.

  **THE MAC PASS ON `fetch-ahead-copy`, BY THE USER, 2026-11-03 — `Cmd-C` COPIES IN SAFARI AND
  FIREFOX.** Both browsers copied the selected text correctly by `Cmd-C`, both at a **plain LAN
  address** and **over a localhost tunnel**. That re-witnesses, on this branch's `preventDefault`,
  the 2026-11-02 `Cmd-C` result the owed list said must not be inherited, and it answers the LAN
  half of "the one item no harness here can settle" for `Cmd-C` in both browsers. Not covered by
  this report: Edit > Copy and `Cmd-Shift-C` in each, and Chromium on the Mac.

  - **AN UNREPRODUCED OBSERVATION, RECORDED SO IT IS NOT LOST.** Once, in **Firefox on the Mac**,
    the **first `Cmd-C` after page load** did not reach the pasteboard, although the gateway had
    logged `selection: sent N chars to the browser` for the drag; later copies in the same page
    worked. It could not be reproduced, and the user wrote it off as possible operator error. It
    is also the exact shape `copyByChord`'s docstring names as the residual risk (an event that
    reaches our listener while the browser drops its data), so **if it recurs, note: which gesture
    (`Cmd-C`, `Cmd-Shift-C` or Edit > Copy); whether the gateway printed a `copy:` line for it (one
    means the fallback ran, none means the cached path ran); and whether it is only the FIRST copy
    after a page load, or the first copy after EVERY drag.**
  - **THE SAME PASS FOUND THAT A SINGLE CHARACTER COULD NOT BE SELECTED**, in both browsers: the
    smallest selection was two cells. The cause was `canvas/src/selection.ts`'s `isEmptyRect`
    (`5edaff5`, 2026-10-05), which called every 1x1 rectangle a click so a stray click would not
    arm a one-character copy. **FIXED the same day on this branch:** a press is now a drag once
    the pointer has moved 4 CSS px from it (`movedPastThreshold`, Chromium's own drag threshold off
    macOS), even inside one cell, so a plain click still selects nothing and a nudge on one
    character selects it. This is the shared renderer, so the Electron GUI changed the same way.
    Machine-checked: GUI `select.mjs` 4/4 (new: one cell, 5 px move, copies `"M"`) and
    `browser-clicks` 18/18 (new `webSingleCell`, and `webClickNoCopy`: a 2 px move leaves the
    clipboard holding its sentinel). **Owed live: select one character in Safari and Firefox, and
    confirm a plain click on the screen still selects and highlights nothing.**

  **What a human still owes on copy and paste, and only these:**

  1. **The LAN / non-secure-context branch.** A gateway reached at a LAN address over plain `http`
     has no secure context, so `navigator.clipboard` is absent and `writeClipboard`'s warn path
     runs. It is the COMMON deployment, not an edge one. Check it reports rather than silently
     failing. **Since 2026-11-02 it reports on the canvas, and that is witnessed in Electron's
     Chromium at a LAN address (see above). Firefox and Safari at a LAN address are still owed.**
     **Since 2026-11-03 (`fetch-ahead-copy`) that branch is only the FALLBACK; a normal LAN copy is
     served from the prefetch and should succeed. Folded into the owed pass above.**
  2. **Chromium AND Firefox, and Safari is worth adding.** Safari has neither a harness witness nor
     any prior measurement in this repo.
  3. **The Electron accelerator overlap on Linux.** `Ctrl-Shift-C` is both the page's copy chord
     and the GUI's Copy menu accelerator. Whether both fire — printing `copy: N chars` twice — is
     **unmeasurable from this repo**: `webContents.sendInputEvent` does not trigger menu
     accelerators at all (control-verified 2026-10-27, with the page listener disabled and the
     click handler still never firing), and there is no `xdotool`/`xte` on this box. Treat a double
     fire as LIKELY, since the `Ctrl+Shift+V` twin was measured to do exactly that. `menu.ts`'s
     `copyAccelerator` carries the detail and the remedy.
  4. ~~**Whether a page can claim `Ctrl-L` on Linux or Windows.**~~ **ANSWERED BY THE USER ON A
     LINUX DESKTOP, 2026-10-27: THE BROWSER GRABS IT.** A page cannot claim `Ctrl-L` there, so
     Clear bound to it would be unreachable in the gateway on the two platforms most operators
     use — and unreachable *silently*, since the keystroke never arrives for the page to decline.
     **Clear-on-`Ctrl-L` is dead**; `Ctrl-C` stays Clear and copy stays `Ctrl-Shift-C`.
     Recorded because the reasoning generalizes: the user's earlier macOS run DID reach the page,
     which looked like evidence and was not — the Mac address bar is `Cmd-L`, so `Ctrl-L` was
     never the browser's shortcut there and there was nothing to win. One platform's answer was
     the entire question. (c3270's `Ctrl<Key>l: Redraw()` collision stood against it either way.)

  **A product race the human pass should expect**, because it looks like a bug: `renderer.ts`
  clears the selection on EVERY frame, not only frames touching the selected cells. A host repaint
  between the drag and the copy silently discards the selection, and the copy then does nothing and
  reports nothing (`__tn3270Copy` returning `false` is deliberately not an error). Pre-existing
  since 2026-10-05 and identical in the Electron GUI, but the copy gesture makes it reachable where
  it previously needed the menu.

- **THE `-ddm` DEFAULT FLIP IS LIVE-VERIFIED ON BOTH HOSTS, WITH NO FLAG ON EITHER COMMAND LINE —
  2026-09-29.** The point of the run is the *absent* flag: before the flip these exact command lines
  produced zero DFT frames.

  ```bash
  # TK5: no -ddm, so the new default is the only thing that can offer DDM
  node packages/cli/dist/main.js -insecure -model 3278-4-E < /tmp/dft-default.txt
  # VM/370: likewise, the CUT control
  node packages/cli/dist/main.js -insecure -model 3278-2-E < packages/cli/scripts/transfer-vm.txt
  ```

  | | TK5 (MVS/TSO) | VM/370 (CMS) |
  |---|---|---|
  | `81 95` on the wire | **37** | 0 — *it never asked*, see below |
  | DFT frames | **18** | **0** |
  | CUT frames | **0** | CUT throughout |
  | transfers | **3 complete** | **2 complete**, 249 bytes byte-identical |
  | cleanup | 3 datasets deleted | `LOGOFF AT` reached |

  **TK5 chose DFT purely from the default** — 18 frames, zero CUT frames, the request types reading
  as the protocol predicts (Open/Get/Data Insert/Set Cursor/Close), and `VB 1024` / `VB 80` / `FB 80`
  per `LISTDS` unchanged. **VM/370 stayed on CUT and is unregressed**, with `Ready;` proving CMS
  rather than the reconnect trap.

  **THE SAME QUALIFICATION AS THE PRE-FLIP CONTROL, AND IT IS NOT A WEAKNESS OF THE FLIP: VM ISSUED
  NO READ PARTITION**, so it was never told about DDM — `grep -c ReadPartition` and
  `grep -c "+ 88"` are both **0** on that log. **What was checked instead, because the run could not
  check it:** a session built with exactly the VM run's flags *does* advertise DDM when asked
  (`ddmAdvertised: true`, `0x95` present in the reply it would send). So VM's choice of CUT is about
  VM not asking, not about our offer being absent. **Do not read this run as "VM declines DDM"** —
  that claim rests on the 2026-09-25 `ddm-probe-vm.txt` runs, which did get the unit onto the wire.

- **`BufferSize=512` MOVES THE HOST'S OWN RECORD SIZE TO 495, EXACTLY AS PREDICTED — TK5,
  2026-09-29.** The end-to-end proof that the DFT buffer size is one number and the host reads it.
  Same three-case script with `BufferSize=512` added to the FIRST transfer only:

  | Transfer | Keyword | `Open` recordSize | Predicted |
  |---|---|---|---|
  | 1 | `BufferSize=512` | **495** | 512 − 17 ✓ |
  | 2 | *(none)* | **16367** | 16384 − 17 ✓ |
  | 3 | *(none)* | **16367** | 16384 − 17 ✓ |

  **MVS sized its side from our advertisement**, and the un-keyworded transfers in the same session
  stayed at the default — so this is not a session-wide setting being read once, it is per-transfer,
  which is what x3270's `do_qr_ddm` reading `ftc->dft_buffersize` implies (`sf.c:890-897`).
  **Nothing else changed:** 18 DFT frames, three `Transfer complete`, `VB 1024` / `VB 80` / `FB 80`
  per `LISTDS` exactly as without the keyword, all three datasets deleted, `HERC02` logged off and
  `IS PURGED`. **A smaller buffer does not change the dataset, only the frame size** — worth knowing,
  since the two are easy to conflate given both end up as numbers in a trace.

  **This is what the wiring bought, and before it the two could not have agreed:** the drivers passed
  no `bufferSize`, so the engine always chunked by 16384 no matter what was advertised.

- **DFT's OPEN RECORD SIZE IS OUR OWN BUFFER SIZE, NOT THE DATASET'S — three-case run on TK5,
  2026-09-29.** This is DFT plan Task 11, and it closes the one question the DFT spec deliberately
  left open. Run on **`HERC02`** (see the userid trap below), `-ddm on -model 3278-4-E`, three
  transfers of the same 249-byte file differing only in the keywords, with `LISTDS` after each:

  | Requested | TSO created (`LISTDS`) | `Open` recordSize |
  |---|---|---|
  | `Recfm=variable,Lrecl=1024` | **`VB 1024`** BLKSIZE 1028 | **16367** |
  | `Recfm=variable,Lrecl=80` | **`VB 80`** BLKSIZE 15040 | **16367** |
  | `Recfm=fixed,Lrecl=80` | **`FB 80`** BLKSIZE 15040 | **16367** |

  **18 `FileTransferData` frames, three `Transfer complete`, zero `input inhibited`.** So:
  **`Recfm` and `Lrecl` ride through as `IND$FILE` keywords and TSO honors both** (A vs B isolates
  `Lrecl`, B vs C isolates `Recfm` — three cases, because two cannot tell "host ignored it" from
  "client never sent it"), while **`recordSize` is CONSTANT at 16367 = `16384 - 17`** — our advertised
  `DFT_BUF` less DFT's 17-byte frame overhead (x3270's `bufptr = obuf + 17`, `ft_dft.c:585`). The host
  quotes back the capacity *we* advertised; it says nothing about the dataset. **x3270 only traces
  `recsz`** (`ft_dft.c:151-152`, `:165-166`) and so do we. Full reasoning and the consequence for the
  unwired `BufferSize`/`dftBufferSize` pair: the DFT spec's *The question that was left open*.

  **THREE TRAPS THIS RUN COST, all mine and all worth not repeating:**
  1. **`Wait(Unlock)` IS REQUIRED AFTER EVERY `Transfer()`** — this is the fix for the lock reported
     below, and it works: `input inhibited` went from 2 occurrences to **0**, and the `LISTDS` steps
     that were previously swallowed all ran. **Do NOT add `Wait(Unlock)` to the logon dance**,
     though: it advances past TSO's password prompt and the password is then read as a command
     (`IKJ56410I <password> COMMAND NOT ACCEPTED DURING LOGON`). Plain `Wait(Settle)` there is what works.
  2. **TSO's `DELETE` TAKES ONE DATASET NAME AT A TIME.** `DELETE 'A' 'B' 'C'` is `INVALID KEYWORD`,
     which leaves TSO at a **`REENTER` prompt that silently swallows every later command** — three
     transfers then reported `REENTER - IND$FILE PUT ...` and zero DFT frames, which reads exactly
     like a client that cannot transfer.
  3. **A HELD USERID CANNOT BE FREED FROM A FRESH LOGON — FREE IT WITH `/c u=<userid>` AT THE MVS
     OPERATOR CONSOLE.** See *Freeing a held TSO userid on TK5* below for the whole recipe; the
     symptom is `IKJ56425I LOGON REJECTED, USERID HERC01 IN USE` on screen, and the *downstream*
     symptoms (the password rejected as a command) look like the real fault. The run was completed on
     `HERC02` instead. **`HERC01` was afterwards freed with `/c u=herc01` and verified** — password
     prompt reached, `$HASP250 HERC01 IS PURGED` on the console — so no userid is held now; all four
     (`HERC01`–`HERC04`) are available.

- **DFT FILE TRANSFER IS LIVE AGAINST MVS 3.8j TK5, AT 43x80, 2026-09-29 — the run the whole
  `dft-file-transfer` branch existed to produce.** Until today `Session.startDftTransfer` had no
  caller outside tests and `runner.ts` built a `CutTransfer` unconditionally, so **no DFT frame had
  ever reached a wire**. Commands, both offline-gated first:

  ```bash
  python3 -c "import random; random.seed(3270); open('/tmp/rt-src.bin','wb').write(bytes(random.randrange(256) for _ in range(249)))"
  sed "/^String/s/TK5PASSWORD/$TN3270_PASSWORD/" packages/cli/scripts/dft-tso.txt \
    | node packages/cli/dist/main.js -insecure -model 3278-4-E -ddm on > /tmp/dft-tso.log 2>&1
  ```

  **JUDGED BY TRACE, NOT BY THE FILE**, because both protocols now end in a transferred file and
  success alone no longer says which ran. The evidence, all four checks the script itself names:

  | Check | Expected | Measured |
  |---|---|---|
  | `grep -c FileTransferData` | > 0 | **11** |
  | `grep -c "O_SF\|CutFrame"` | 0 | **0** |
  | geometry | 43x80 | **43 80** in the status line |
  | `cmp /tmp/rt-src.bin /tmp/tso-dft-back.bin` | identical | **identical** |

  **The request types read exactly as the protocol predicts**, which is a stronger result than the
  count: `FileTransferData(0x0012,38B)` and `(0x0012,32B)` are Open, `(0x4611,6B)` Get,
  `(0x4704,256B)`/`(0x4704,92B)` Data Insert, `(0x4511,12B)` Set Cursor, `(0x4112,2B)` Close. The
  `-ddm` probe of 2026-09-24 could only report `unknownSF(0xd0,38B)`.
  **And our DDM advertisement is witnessed on the wire**: `00 0c 81 95 ...` — the 12-byte Query
  Reply unit, QCODE `0x95` — in answer to TK5's `ReadPartition`, 36 occurrences in the log. That
  byte is what made the host choose DFT.
  **249 bytes round-tripped byte-identically in BOTH directions at 43x80, a geometry CUT refuses
  outright** (`frames.ts` throws on anything but 24x80), so this transfer was only possible over DFT.

  **TWO THINGS THE RUN FOUND THAT ARE NOT IN ANY PLAN, and both are about what happens AFTER a
  successful DFT transfer.** Worth expecting rather than rediscovering:
  1. **TK5 leaves the screen at 24x80 with the keyboard LOCKED once a DFT transfer completes**, so
     the very next `String()` is refused with `input inhibited` and the script's following step is
     lost. Measured twice, once per direction, at identical points. Both transfers still succeeded
     and reported `Transfer complete, 249 bytes transferred`; what broke was the script's
     *sequencing* after them. A future script needs a `Wait(Unlock)` after each `Transfer()`.
  2. **BECAUSE OF (1) THE SCRIPT NEVER REACHED ITS `LOGOFF`**, which is exactly the trap
     `dft-tso.txt`'s own header warns about — it leaves `HERC01` held and `HERC01.DFTX.BIN` behind.
     Here the userid was in fact released when the connection dropped (verified: the host was back
     at a fresh `Logon ===>`), and the dataset was deleted by a follow-up run
     (`ENTRY (A) HERC01.DFTX.BIN DELETED`). **Check both before trusting a rerun**, or the next
     logon draws `IKJ56425I LOGON REJECTED, USERID IN USE`.

- **THE VM/370 CUT CONTROL PASSES, AND ITS QUALIFICATION MATTERS MORE THAN ITS RESULT,
  2026-09-29.** Run with `-ddm on` deliberately, to show that a client offering DFT does not break
  a CUT host:

  ```bash
  node packages/cli/dist/main.js -insecure -model 3278-2-E -ddm on \
    < packages/cli/scripts/transfer-vm.txt > /tmp/cut-vm.log 2>&1
  ```

  **Zero `FileTransferData` frames, both transfers complete with MECAFF's own
  `TRANS03 - File transfer complete`, 249 bytes byte-identical, `Ready;` proving CMS rather than the
  reconnect trap, and `LOGOFF AT` reached** so the account is released.

  **BUT VM ISSUED NO READ PARTITION ON THIS RUN, SO WE NEVER SENT IT THE DDM UNIT —
  `grep -c "81 95"` is 0 on this log against 36 on TK5's, and `grep -c "+ 88"` (outbound structured
  fields) is 0 against 5.** A host that asks no Query is never told our capabilities, so this run
  cannot speak to what VM does with the advertisement. State the halves apart:
  - **PROVED HERE:** the CUT path is unregressed by this branch. Both engines are now built and a
    DFT engine is registered before the host is primed, and a real CUT host round-trips a file
    exactly as before, with nothing extra on the wire.
  - **NOT PROVED HERE:** that VM/370 *declines* DDM when offered.

  **THAT SECOND CLAIM IS ALREADY SETTLED ELSEWHERE, AND BY BETTER EVIDENCE — do not re-derive it
  from this run.** The `ddm-probe-vm.txt` runs of 2026-09-25 (same `-model 3278-2-E`, `-ddm on` vs
  `-ddm off` as the only variable) DID get the unit onto the wire — **4 occurrences of
  `00 0c 81 95 00 00 40 00 40 00 01 01` with it on, 0 with it off** — and VM chose CUT both ways
  with 249 bytes byte-identical each time. **So VM's Read Partition is not something it does on
  every session**, which is itself worth knowing: whether the advertisement is even exercised
  depends on the host asking, and a control run that looks identical may or may not have tested it.
  **Check `grep -c "81 95"` before reading any such run as evidence about DDM.**

- **A PUBLIC HOST THAT SPEAKS TN3270E — the first one available to this project, 2026-09-25.** The
  user supplied **`144.208.193.156:3270`**, which identifies itself as **"Blue Iron Terminal Server",
  `bits` v0.18.0**. A read-only probe (connect, settle, trace, quit — no logon, no menu selection)
  established:
  - **TN3270E NEGOTIATED END TO END, with an LU name assigned: `IBM-3278-4-E`, LU `PYTN0001`,
    session id echoed on screen.** Functions came back as **`(none: basic TN3270E)`** — the host
    granted no optional function — so this exercises DEVICE-TYPE/FUNCTIONS and the 5-byte header
    path, not RESPONSES or SYSREQ.
  - **It issues a Query LIST, not a plain Query:** `ReadPartition(pid=0xff,type=0x03,reqtyp=0x80,
    qcodes=[])` — `reqtyp=0x80` with an empty QCODE list, the "ALL" form.
  - **It drives EraseWriteAlternate at model 4** — 43x80, many SF/SBA orders, rendered without
    program checks.
  - It **echoes our own client IP back onto the screen**, so assume the operator can see connections.
  **WHY THIS MATTERS: it is the live-verification path stage 2b has never had.** Both Hercules hosts
  REFUSE option 40 (`ff fe 28`, measured three times), which is why the TN3270E negotiation has been
  verified only against `e-server.py` and real s3270 since 2026-08-27, and why this file has carried
  "the FIRST stage with no live-verification path here" ever since. **That qualification can now be
  retired for the negotiation itself, once a proper run is recorded** — this probe is a capability
  survey, not that run.
  **ATTRIBUTION IS PENDING, 2026-09-25: the user is asking the person who passed the host on how they
  want to be cited.** Until they answer, this section names the service by its own banner
  ("Blue Iron Terminal Server") and credits nobody — **do not invent an attribution, and do not add a
  name to any commit message or doc until the user relays the answer.** When they do, the credit goes
  here and in the README's acknowledgements if one is wanted.
  **IT IS A THIRD PARTY'S SYSTEM — CONFIRMED BY THE USER 2026-09-25. TREAT IT ACCORDINGLY, and this is
  a hard constraint rather than a preference:**
  - **No unattended or scripted logons**, and no credential guessing. Every other host section in this
    runbook assumes a system we own and may `LOGOFF` freely; that does not hold here.
  - **No file-transfer tests** — they create datasets on someone else's machine.
  - **Nothing that resembles probing**: no port scanning, no repeated reconnects, no load.
  - Read-only capability observation of the pre-logon screen is what the above was, and is the
    ceiling for anything automated. **Anything beyond it is the user's call to make, per connection.**
  - **Do not add it to any harness that `npm test` or a gate runs.** A committed script that hits a
    third party on every CI run is the failure mode to avoid.
  **What it does NOT give us:** no `0x0F0F`/`0x0F10`/`0x0F11` graphics (unprobed, and a terminal server
  is unlikely to drive a G-terminal), and no DFT evidence — `-ddm` was off for this probe and TK5
  remains the DFT reference host.

- **CUT AT 43x80 IS MEASURED, 2026-09-25 — THE HOST REFUSES AND SELF-RECOVERS, so the protocol-
  selection spec's one open question is closed.** Attempted a CUT upload against VM/370 CMS on a
  43-row screen with the `dist` geometry gate disabled (source untouched; build restored and
  re-verified at 2075 tests immediately afterwards). State proven first: `QUERY DISK A` → `Ready;`.
  MECAFF answered **`Error: IND$FILE requires a MECAFF connected 3270 terminal`**, then
  `... aborting`, and CMS returned to **`Ready(00032)` by itself**. **Zero CUT frames, zero `0xd0`
  frames**, and `LOGOFF` completed with `CONNECT= 00:00:04` spanning only that run — no wedged
  session and no manual recovery.
  **THIS IS THE SAME REFUSAL `transfer-vm.txt` ALREADY DOCUMENTS FOR A PLAIN `IBM-3278-2`**, word for
  word. So MECAFF is checking **whether it recognizes the terminal, not the geometry**, and a model-4
  session fails that check the same way a model-2-without-`-E` does. The question "does a CUT host
  paint a frame at the wrong offsets" therefore **never arises on this host** — no transfer starts.
  **Why it was worth one run:** it shrank an accepted regression in the selection design (removing the
  up-front geometry gate does not leave this host mid-transfer), **deleted a planned code branch** (a
  fast-fail on "screen arrived, not a CUT frame, not 24x80" is not worth building for a case that
  resolves in ~1s), and **corrected a planned error message** — we were going to print "the host chose
  CUT, which needs a 24x80 screen", but the host's own text is more accurate and must not be
  overridden by our guess.

- **THE VM CUT CONTROL FOR DFT IS NOW MEASURED, 2026-09-25 — the gap left open earlier that day.**
  The user recreated the VM/370 system from scratch and it is back on `localhost:3270`. Same
  version (**VM/370 Community Edition V1 R1.2**), logo paints, 22 fields, 24x80, zero program checks.
  **`ddm-probe-vm.txt` run twice with `-ddm on` and `-ddm off` as the only variable, and VM chose CUT
  BOTH WAYS:**
  - Our DDM unit **demonstrably reached the wire** with `-ddm on` — `00 0c 81 95 00 00 40 00 40 00
    01 01`, **4 occurrences**, against **0** with `-ddm off`. This matters because of the trap the
    runbook already records: without proving our own advertisement was sent, "no DFT frames" would
    be a statement about our logging rather than about the host.
  - **ZERO `FileTransferData` / `0xd0` frames in either run.** MECAFF does not implement DFT.
  - Both directions transferred both times, and **`cmp` byte-identical on 249 bytes** each run.
  - **State PROVEN before trusting any of it:** `QUERY DISK A` answered `Ready;` (not `?CP:`), so
    these were real CMS sessions and not reconnects to a stranded machine. Both runs reached
    `LOGOFF AT`, with `CONNECT= 00:00:05` spanning only the current run — no trap handed forward.
  **So `-ddm on` does NOT break a CUT host**, which was the open question, and VM remains the control
  for DFT work while TK5 is the reference host.
  **A LIVE CONFIRMATION OF A UNIT-TEST DECISION, worth recording because no test could have shown
  it:** MECAFF's completion message arrives as **`TRANS03 - File transfer complete`** — `TRANS03`
  with host text appended. That is exactly why the DFT engine matches `TRANS03` as a **PREFIX** and
  not by equality (`memcmp` over `strlen`, `ft_dft.c:268`); an equality test would have reported this
  successful transfer as a failure whose error text was the success message.
  **CORRECTED SAME DAY — MY "VM IS 24x80-ONLY" CLAIM WAS A TEST ARTIFACT, NOT A PROPERTY OF THE
  HOST.** The user uncommented the 3278s and reported a TUI mod-4 session at 43 lines working fine;
  re-measuring on the CLI agrees. **Plain `-model 3278-4-E` reaches 43x80 with 41 fields**, with EWA
  (`7e`) on the wire twice and the status progression `24 80` → **`43 80` at 0.505s**.
  **The error was mine and is worth recording as a method trap: my one-liner read the LAST
  `^[LU] ` status line from a run whose `Wait(Settle)` was too short, so it captured the state BEFORE
  the host's EWA resize arrived.** A 24x80 reading taken before EWA is indistinguishable from a
  24x80-only host unless the whole status history is printed. **Print the progression, not the last
  line** — the resize is the event being measured, so a single sample cannot show it.
  **What IS true, and is a config difference rather than a client issue: `@MOD4` does not select
  anything.** Measured across four suffixes: **`@MOD2` works** (22 fields, 24x80), while
  **`@MOD4`, `@01C0` and `@02C0` all fail to complete negotiation**. We send the suffix correctly
  (traced `40 4d 4f 44 34 ff f0`), so the rebuilt `vm370ce.conf` defines its 3278-4s under some other
  group name or device numbering than the old one. **This blocks nothing: plain `-model 3278-4-E`
  gets 43x80, so the `@group` selector is not needed for a model-4 session here.**
  **A GREP TRAP THAT PRODUCED A FALSE READING FIRST TIME, and it generalizes to any wire log here:**
  `grep -c "81 95"` reported **12 hits in the `-ddm off` run**, which looked like the flag leaking.
  It is EBCDIC TEXT: `0x95` is the letter **`n`**, and `81 95 84` is **`and`** in VM's copyright
  banner. Anchor on the unit header (`00 0c 81 95`) or decode; a bare hex grep for a byte that is
  also a common letter will match prose. Same lesson as the Query Reply walk: parse the structure,
  do not grep it.

- **DFT'S FIRST LIVE ATTEMPT FAILED, 2026-09-25, AND THE FAILURE IS THE FINDING: `Transfer()` HAS NO
  DFT PATH.** The run reached TK5 at **43x80** and logged on cleanly, then `Transfer()` refused
  before sending anything: *"CUT file transfer needs a 24x80 screen; this session is 43x80"*
  (`packages/cli/src/runner.ts:454`, a `screen.size !== 1920` check). **Zero `FileTransferData`
  frames, no readback file, exit 0.** So this is NOT a defect in the DFT engine, which is built,
  plumbed and unit-tested — it is that **nothing selects it**: `Session.startDftTransfer` has no
  caller outside tests, and `runner.ts` constructs a `CutTransfer` unconditionally.
  **The implementation plan has a structural gap.** Tasks 1-9 build the engine, the wire plumbing and
  the Read Modified hook; **no task wires the `Transfer()` action to choose DFT over CUT**, and Tasks
  11 and 12 both depend on Task 10's trace, so the whole tail is blocked behind work no task
  specifies. That wiring is its own task and needs decisions the plan never poses: what chooses DFT
  (geometry? `-ddm`? a keyword?), what happens when a host offered DFT but the screen is 24x80, and
  whether `Transfer()`'s already-parsed-and-ignored `BufferSize` keyword now feeds
  `DftOptions.bufferSize`.
  Script committed as `packages/cli/scripts/dft-tso.txt` with its judging criteria; it is correct as
  written and will be the run once a front end can start a DFT transfer.
  **The VM control could not run: port 3270 was closed, i.e. VM/370 was down. Only TK5 (3271) was
  up.** So "DDM does not break a CUT host" is still unmeasured, and this run says nothing about it.
  **What the run DID establish, and it is not nothing:** the `-ddm on` advertisement reaches a live
  host without disturbing logon at 43x80, and the geometry refusal fires **before** the host is told
  to start a transfer, which is the behavior `runner.ts:450`'s comment claims and the reason a failed
  run left no half-open transfer on TSO. `LOGOFF` completed, so no stranded userid.

- **ALL FOUR SPECIAL KEYS NOW HAVE A LIVE WITNESS, 2026-09-24.** Field Mark and Newline were the
  last two without one; both are now witnessed on **both** hosts against matched controls. Field
  Mark puts `0x1e` on the wire and both hosts parse the field (on VM it is the entire payload), and
  **its advance is witnessed**, which is the recorded contrast with Dup's TAB. Newline's record is
  byte-identical to its control **except the cursor address** — what "purely local" must look like
  on the wire. **Two gaps survive: every run drove the CLI, so the keypad CLICK path is still
  offline-only, and Dup's TAB is still unwitnessed** (it needs a multi-field panel, hence a logon).
  See *Field Mark and Newline against VM/370 and TK5*.
- **CMS IGNORES `LRECL` WITH `RECFM V` — confirmed on the wire 2026-09-24, closing the last open
  question on the transfer work.** Three cases in one session: `RECFM V LRECL 80` and `RECFM V`
  alone both store `V 80` (indistinguishable), while `RECFM F LRECL 80` stores `F 80` — **and that
  third case is what makes the first two mean anything**, since without it "the two V cases match"
  cannot tell a host that ignores the keyword from a client that never sent it. The field therefore
  **stays enabled** for `V`: TSO honors it as a maximum. See *CMS ignores `LRECL` with `RECFM V`*.
- **MID-FLIGHT CANCELLATION IS LIVE-VERIFIED ON VM/CMS, 2026-09-24 — the last unwitnessed piece of
  the form, and the one whose whole purpose is what the host does next.** Canceling a 200KB upload
  at **17641 of 204800 bytes** made MECAFF's `IND$FILE` answer `>> TRANS99 - Protocol error` and
  **return CMS to `Ready;`** — the host left transfer mode, which is the property the feature rests
  on. The final count was 24261, not 204800, which is what proves it was mid-flight. **An aborted
  upload leaves a PARTIAL file on the host** (measured by comparing the two `ERASE`s). Also
  measured: CUT runs at ~15 ms/frame locally and the codec expands random data 1.727x, so 200 KB is
  the smallest file that gives a usable interruption window. **ALSO VERIFIED ON MVS/TSO** (canceled
  at 15430 of 204800), where the observable is DIFFERENT: MECAFF announces `TRANS99 - Protocol
  error` and Rayborn's FFTP says nothing at all and simply returns to `READY`. **So "the host
  printed an error" is not the test — "the next command is obeyed" is.** Both leave a partial file.
  See *Mid-flight cancellation*.
- **AND ON MVS/TSO, 2026-09-24 — BOTH HOSTS ARE NOW CLOSED FOR THE FORM.** 26 of 26 steps, both
  directions, the same 249-byte binary **round-tripping byte-identically**, with TSO's own `LISTDS`
  confirming `VB 1024` on `TSO003`. It exercises the OTHER dialect (`RECFM(V) LRECL(1024)`
  parenthesised, against CMS's bare form) and **both TSO quoting conventions in one session** —
  unquoted on the send, quoted on the receive. `IND$FILE` on TK5 is **Mike Rayborn's FFTP 2.0.5
  from the CBT disks, a plain TSO command run from `READY`**; no ISPF panel is involved. The userid
  was confirmed free afterwards rather than assumed. See *The transfer form against live MVS/TSO*.
- **THE TUI'S `Ctrl-T` TRANSFER FORM IS LIVE-VERIFIED ON VM/CMS, 2026-09-23 — the first live run
  of interactive file transfer.** 29 of 29 steps, both directions, a 249-byte binary
  **round-tripping byte-identically**, and CMS's own `LISTFILE` confirming the file it wrote. The
  *engine* has been verified since 2026-08-18; the *form* had no witness until now, and those stay
  separate claims because the code underneath is the same. **A real defect was found that no unit
  test could see: the 24x80 refusal was 109 characters against a 54-column status line and lost
  every word of its remedy.** MVS/TSO through the form is still unverified. See *The TUI's `Ctrl-T`
  transfer form against live VM/CMS* at the end.
- **A REAL TN3270E-CAPABLE HOST HAS NOW BEEN PROBED, 2026-09-17, AND THE REFUSAL IS THE HOST'S
  FAULT.** z/VM 4.4 at `evievm.pubvm.org:23` sends `IAC DO TN3270E` unprompted and asks
  `SEND DEVICE-TYPE`, both firsts here, then **withdraws the option** after our request and we
  fall back to base TN3270 and reach its logon screen. So the backoff path finally has a live
  witness. ~~And with no s3270 on this box we cannot say whose fault the refusal is.~~
  **CORRECTED LATER THE SAME DAY: s3270 4.5ga6 was built here and refused identically, in five
  variants, having sent a byte-identical request — so our client is EXONERATED on this
  exchange.** **But the negotiation still does not complete, so TN3270E is NOT functionally
  verified against a host**, and this host cannot verify it: it abandons before FUNCTIONS, so no
  BIND and no LU has ever been observed. Full bytes, the verdict, the variant table and the
  corrected probe: *TN3270E against a real host*.
- **THE VIRTUAL KEYPAD — NOTHING WAS RUN AGAINST A HOST, 2026-09-17, and that is a decision rather
  than a gap.** A button press produces the same wire bytes as the equivalent keystroke, and those
  are already verified below. ~~**But Sys Req, Dup, Field Mark and Newline have NO live witness at
  all**~~ — **SUPERSEDED: all four were witnessed on both hosts, Sys Req and Dup 2026-09-21 and
  Field Mark and Newline 2026-09-24.** See *The virtual keypad and the four new keys* at the end of
  this document. ~~And Sys Req cannot get one here.~~
  **Corrected 2026-09-17: Sys Req CAN now get a witness on both existing hosts**, the non-TN3270E
  test-request path having landed. **What survives of this bullet is the CLICK path**: every one of
  those runs drove the CLI, so `mousedown` → `hitTestAt` → IPC has still never been exercised at a
  host. All of them needed a **trace**, not a screenshot — a host is free to ignore a test request,
  and on TK5 the Field Mark control produced the *same screen message* as the run, so
  "nothing visible happened" and "the screen changed" are both uninformative.
- **BIND-IMAGE, BIND and UNBIND have NO live-host witness either, 2026-09-19, and for the same
  reason as everything else past DEVICE-TYPE: no reachable host completes a TN3270E negotiation.**
  We now request BIND-IMAGE, parse BIND and UNBIND, and honor BIND's geometry within `-model`'s
  limits (`-bind-limit off` to disable the check), with a 5-second timeout that executes a withheld
  frame rather than hanging the way x3270 does. The witness for all of it is a **recorded** host,
  not a reachable one — `packages/fixtures/x3270/sscp-lu-data.trc` via `playback -b` — added to *The
  four questions* below and to *Still to try*.
- **VM/370 R6 (VM/CE 1.2) on `localhost:3270` — recorded 2026-08-17.** 43
  commands, 0 errors, 0 program checks. Fixture and golden committed. Five real
  bugs found and fixed; one spec claim falsified. Details in the Recording log.
- **Logon sequence fixed 2026-08-17.** The scripts now reach CMS `Ready;` and log
  off cleanly; the old ones stalled at `CP READ` because of three host behaviors
  documented under *The logon sequence*. The committed VM fixture and golden still
  come from the old, pre-CMS run and are due to be re-recorded.
- **MVS 3.8J TK5 — pre-logon capture recorded 2026-08-17.** TK5 Update 5 on
  `localhost:3271`. We negotiate, render the TK5 logo and VTAM's USS logon panel,
  and VTAM answers us. Fixture `mvs-tk5-vtam-logon.trace` + golden; no credentials
  in it. **TSO is not reached: this TSO rejects the terminal type `IBM-3278-2` that
  we hardcode.** Not a TN3270E problem — `IBM-3278-2-E` reaches TSO with the TN3270E
  option never negotiated. See the Recording log. `record-mvs.txt` remains a draft.

## 15e piece A: PrintText, ScreenTrace and the GUI's Print Screen and Save Screen Contents against VM/370 and TK5 — 2026-12-31

**Run 2026-12-31 by Claude,** on `print-screen` at `39c0ec8`, built with `npm run build`. No
product source changed for the run. The hosts were VM/370 CE on `127.0.0.1:3270` as CMSUSER and
TK5 on `127.0.0.1:3271` as HERC01, both plaintext with `-insecure`. The CLI ran as
`node packages/cli/dist/main.js -insecure -model 3278-2-E`, fed scratch scripts in `/tmp/psl` whose
password line was filled from `TN3270_PASSWORD` by `sed`. The GUI ran under Xvfb `:99` as Electron
`--no-sandbox --disable-gpu --user-data-dir=/tmp/psl/ud -insecure -model 3279-2-E`, driven by a
scratch `gui.py` that reuses `live-transfer.py`'s `vm_logon` and `typed`, with
`TN3270_GUI_SCREEN_PATH` and `TN3270_GUI_PRINT_CAPTURE` in place of the two dialogs. None of the
scripts is committed. Every log, trace and capture was searched for the password; the one run that
echoed it (below) was deleted.

### CLI against VM/370: `ScreenTrace(on,FILE)` over a CMS session

After the logon and a Clear of the `MORE...` banner: `ScreenTrace(on,/tmp/psl/vm-trace.txt)`
(`Screen tracing is enabled, file: /tmp/psl/vm-trace.txt.`), `QUERY TERMINAL`, `LISTFILE`,
`PrintText(string)`, `PrintText(command,"cat > /tmp/psl/vm-pt.txt")`, Clear, `ScreenTrace` (the
status), `LOGOFF`, `ScreenTrace(off)` (`Screen tracing complete. Trace file is …`). Zero `error`
replies.

The file held 7 screens, separated by rows of `=`:

1. the welcome text with `Ready;`, status `RUNNING`;
2. and 3. the same with the `QUERY TERMINAL` output, status `RUNNING`;
4. the same, status `MORE...`;
5. the `LISTFILE` output (19 files, `Ready;`), status `RUNNING`: the screen the Clear erased;
6. the same with `LOGOFF` typed;
7. the same, status `MORE...`: the screen showing at `ScreenTrace(off)`.

The near-duplicates are x3270's rule working, not noise: each host write records the screen once,
before it first changes a non-blank cell, and CP rewrites its status area (`RUNNING` ↔ `MORE...`)
with writes of their own. The 14-screen VM/370 replay test pins the same behavior. **What a broken
feature would have shown:** an AID-primed trace (the rule first proposed and rejected) records
nothing for screens the host repaints on its own, so 2–4 would be one screen; a trace that never
recorded on Clear would lack 5; a trace that did not record at stop would end at 6.

**`PrintText(string)` and `PrintText(command,…)` agree:** the 24-line `data:` reply and
`/tmp/psl/vm-pt.txt` are byte-identical.

The script's own `LOGOFF` landed on a `MORE...` screen, which CMS ignores, so CMSUSER was left on;
a separate CLI run reconnected and logged it off (`LOGOFF AT 00:23:18`). Two earlier attempts typed
into a held `MORE...` screen and are not counted.

### CLI against TK5: the same through ISPF

After the logon to the ISPF primary option menu, `ScreenTrace(on,FILE)` was started, then option
`1`, PF3, `X`, `ScreenTrace(off)`, `LOGOFF`. Zero `error` replies; the logoff returned to
`Logon ===>`. The file held 5 screens, one per panel, because ISPF sends an Erase/Write per panel:
the primary menu; `REVIEW - ENTRY PANEL`; the menu again; `CLST020 LIST data set not allocated`
(ISPF's exit); `READY` (at stop). **Broken, it would have shown** fewer screens than panels (a
missed EW clear) or none at all.

**Two failed attempts first, both the script's fault.** The first pressed Clear at ISPF, which left
TSO on a blank, locked screen; the trace correctly stayed empty, and HERC02 was left held. The
second, as HERC02, drew `IKJ56425I LOGON REJECTED, USERID HERC02 IN USE`, and **the password then
typed at TSO's line-mode prompt was echoed into the log and the trace file; both were deleted.**
HERC02 needs `/c u=HERC02` at the operator console (*TK5 held userid recovery*). The counted run
used HERC01.

### GUI against VM/370: Save Screen Contents Continuously, then Print Screen

Keys: the logon; `menu:save-screen-trace` (logged `checked=true`); `query terminal`; `listfile`,
waiting for `MORE...`; Clear; `menu:save-screen-trace` (`checked=false`); `menu:print-screen`
(`print: captured 3613 bytes`); `#cp logoff` (`saw "LOGOFF AT"`). Exit 0.

The trace file held 5 screens: the blank `RUNNING` screen the trace started on; the
`QUERY TERMINAL` output; the same plus the first page of `LISTFILE` (`RUNNING`, then `MORE...`);
and the second page (`T15CG` … `WEBX`, `Ready;`), the screen at stop. The capture's text is that
same second page, so Print Screen printed the screen showing, not an earlier one.

Three earlier GUI attempts timed out on the script's own `wait:` needles (a `Ready;` the logon's
Clear had already erased, and a `WEBX` that `MORE...` held back); CMSUSER was logged off from the
CLI after each.

**Not witnessed here, and owed to the user's Mac:** the real print dialog (Cmd-P), Save as PDF,
Cancel doing nothing, the real save dialog and its default folder (unverified under the MAS
sandbox), and the checkbox's label following the state.

## 15c part 1: code pages (core) against VM/370, TK5 and pubvm.org — 2026-12-09

**Run 2026-12-09 by Claude, at the user's request,** on `code-pages-core` at `98a8bf4` (built at HEAD),
from the CLI (`packages/cli/dist/main.js`) with `Trace(on)`/`TraceText`. VM/370 CE on `127.0.0.1:3270`
and TK5 on `:3271` (local Hercules, brought up by the user); `pubvm.org:623` over TLS. Scripts and
outputs were kept outside the repo (`~/scratch/cp15c/live/`).

**1. Every host still works with the new Character Sets query reply.** Each one sent a Read Partition
Query, got our reply with the 0x85 unit `00 1b 81 85 82 00 09 0c 00 00 00 00 07 00 10 00 02 b9 00 25
01 00 f1 03 c3 01 36` (Summary `80 81 85 86 87 95 a6`), and carried on normally:

| host | query | result |
|---|---|---|
| VM/370 CE | `ReadPartition(type=0x03, reqtyp=0x80)` (Query List, All), twice | `record-vm.txt`'s run: logon, `IPL CMS`, `QUERY TERMINAL` (`AUTOCR OFF, MORE 050 010, HOLD ON`), `LOGOFF` |
| TK5 (MVS 3.8j) | Read Partition Query | `record-mvs.txt`'s run with `-model 3278-2-E`: TSO logon, ISPF primary option menu, `X`, `READY`, `LOGOFF`, back at the logon panel; 0 errors |
| pubvm.org | `ReadPartition(type=0x02)` (Query), twice | the PUBNET System Menu, then option 1, PUBVM (VM/SP 5): its logo and `Welcome to vm.pubvm.org!`. No logon (not needed for this check) |

**NEW-ENVIRON could not be witnessed.** All three runs passed `-devname T15C===`, and no host sent
`DO NEW-ENVIRON` (no `ff fd 27` in any trace), as recorded before for pubvm.org (TTYPE, EOR, BINARY
only). The `CODEPAGE 037`/`CHARSET 697`/`KBDTYPE USB` exchange rests on the unit tests until a host
that asks is available.

**2. `-codepage german` (cp273) reaches the host as cp273's bytes.** VM/370, CMSUSER: `CP TERMINAL
LINEDEL OFF CHARDEL OFF LINEND OFF ESCAPE OFF`, `EDIT T15C DATA A`, `INPUT`, `ÄÖÜß[]{}`, a null line,
`FILE`, Clear, then `Transfer(Direction=receive,"HostFile=t15c data a",…,Mode=binary,Host=vm)`:
80 bytes, `od -An -tx1` gives **`4a e0 5a a1 63 fc 43 dc`** then `40`s. Derived beforehand from
`packages/core/src/codepages/cp273.ts`: Ä 0x4A, Ö 0xE0, Ü 0x5A, ß 0xA1, `[` 0x63, `]` 0xFC, `{` 0x43,
`}` 0xDC. `TYPE T15C DATA A` displays `ÄÖÜß[]{}`. LOGOFF clean.

**CP's line editing must be off first, and its effect is itself evidence.** On the first try, with
CP's defaults, the `Ä` vanished: cp273's `Ä` is byte 0x4A, which is `¢` in CP's own page, and `¢`
is VM/370's default line-delete character. So CP consumed it, which shows we sent 0x4A. The same run
stopped at `MORE...` after `FILE` (Clear is needed before the transfer) and left CMSUSER
disconnected; a `#CP LOGOFF` after reconnecting cleared it.

## 15c part 2: every code page drawn, from a replayed screen — 2026-12-09

**Run 2026-12-09 by Claude,** on `code-pages-glyphs` at `a4f1a06` (built at HEAD), under a private
Xvfb (`:99`, 1280x1024x24, the `~/micromamba/envs/gui` binary) driving the GUI
(`packages/gui/dist/main.js`) through `TN3270_GUI_REPLAY`/`TN3270_GUI_SHOT`, replaying
`packages/fixtures/traces/synthetic-code-page-bytes.trace` (a protected screen holding every
EBCDIC byte 0x41-0xFE, one row per high nibble). Driver scripts were kept outside the repo, in
`~/scratch/cp15c/render/` (`shoot.mjs`, `check.mjs`, `sheet.py`); captures in
`~/scratch/cp15c/shots/` (not committed, 42 PNGs plus their `.sha256`s).

**1. The 42-shot matrix.** Six code pages (`greek`, `russian`, `hebrew`, `thai`, `german`,
`bracket`) at all seven `-efont` values (`3270`, `3270gt8`, `3270-12`, `3270gt16`, `3270-20`,
`3270gt24`, `3270gt32`), `-model 3279-2-E`, `-insecure`, a fresh `--user-data-dir` per run.
All 42 captured with no renderer error, then read back (`check.mjs`, using the same `pngShape`
decoder `shot.mjs`'s own harness trusts): every one is present, non-empty, decodable as a PNG, and
has more than 2 colors (4, consistently: background, the glyph color, and the OIA's two).

**Window size varies with `-efont`, and nothing was cropped by the 1280x1024 screen.** View →
Fit Window (the GUI's default with no saved preferences) draws each font at the largest
whole-number scale that fits 80% of the work area:

| font | native size | drawn size | why |
|---|---|---|---|
| `3270` | 720x350 | 720x350 | Fit stays at scale 1 (scale 2 would not fit) |
| `3270gt8` | 400x200 | 800x400 | the only one Fit enlarges here: scale 2 still fits 80% of 1280x1024 |
| `3270-12` | 560x300 | 560x300 | scale 1 |
| `3270gt16` | 720x400 | 720x400 | scale 1 |
| `3270-20` | 800x500 | 800x500 | scale 1 |
| `3270gt24` | 1120x600 | 1120x600 | scale 1 (already over 80% width; Fit never goes below 1) |
| `3270gt32` | 1440x800 | 1440x800 | scale 1, wider than the 1280-pixel screen itself |

`3270gt24` and `3270gt32` draw windows wider than the Xvfb screen, but neither shot came back
cropped: Electron's capture is `webContents.capturePage()` of the window's own off-screen buffer,
not a screen grab, so the full 1440x800 content was captured regardless of the virtual screen's
width. Both were confirmed non-blank (4 colors) and, on inspection (below), undamaged.

**2. Six contact sheets**, one per page, each its seven font shots stacked with a label
(`~/scratch/cp15c/sheets/<page>.png`, via `sheet.py`, PIL, `python3 -I`). Looked at directly:

- **greek, russian:** every donor letter (Terminus) legible and sitting on the baseline at every
  size but `3270gt8`: at 5x8 the bitmap is too coarse to tell individual Greek or Cyrillic letters
  apart (expected -- the plan's own stated exception), though something is clearly drawn, not a
  blank or a box. No solid boxes anywhere on either sheet.
- **hebrew:** same. cp424's undefined bytes (the gap in row `7X`, between tav (U+05EA, cp424
  byte 0x71 -- easily misread as the Greek capital `Π`, which it is not) and the next printable
  glyph) draw as the plain background color -- checked by sampling the region's pixels
  directly: exactly two colors present (background and the row's foreground elsewhere), no third
  "box" color -- matching the plan's stated exception for cp424 (and cp803, not shot here).
- **thai:** Unifont's consonants (rows `4X`-`BX`) are legible and sit on the baseline at every
  size but `3270gt8`, same as the other donor scripts. The combining tone and vowel marks (rows
  `CX`-`FX`: mai ek, mai tho, sara i/ii, sara am and friends) each draw in their own cell, sitting
  high in it with visible blank space below where a preceding base consonant would normally carry
  them -- correctly shaped, legible, not clipped and not boxes, but visually "orphaned" since the
  fixture never puts a base consonant in the same cell. That is inherent to one EBCDIC byte per
  screen cell, not a defect in this draw path.
- **german, bracket:** both fully covered by the 3270 font (no donor needed; nothing here is
  outside `3270cg-1a`), clean and legible at every size, matching the look of the GUI's other
  bracket-page screens. No existing golden uses this exact screen and code page to diff against
  pixel-for-pixel (none does, as the plan expected), so this is inspection only, not a pixel
  comparison: nothing about bracket's drawing here looks different from any of the GUI's other
  bracket-page captures.

Contact sheets: `~/scratch/cp15c/sheets/greek.png`, `russian.png`, `hebrew.png`, `thai.png`,
`german.png`, `bracket.png`.

**3. GUI screenshot goldens (unrelated screen, same draw path).** Task 6's run and a later
independent rerun both reported `12/12 goldens matched` (`packages/gui/scripts/shot.mjs`, at
`96b4921`, the draw-path commit). **Rerun a third time here, independently, at HEAD `a4f1a06`**
(built, same Xvfb): `12/12 goldens matched` again. The Unicode → `uni2cg` → donor → box rewrite of
the draw path left every one of the twelve existing goldens (bracket-page and cp037-OIA screens,
all seven fonts, three APL cases) byte-identical to before 15c part 2.

## 15c part 3: the Code Page menu, the TUI and the browser against VM/370 — 2026-12-15

**Run 2026-12-15 by Claude,** on `code-pages-front-ends` at `4ab5661` (built at HEAD), against VM/370
CE on `127.0.0.1:3270` (plaintext, `-insecure`), user CMSUSER. Scripts were kept outside the repo in
`~/scratch/cp15c/render/` (`vm-greek.txt`, `vm-thai.txt`, `gui-live.mjs`, `xwd2png.py`,
`tui-thai.py`, `browser-live.mjs`, `browser-live-main.mjs`). Outputs are in `~/scratch/cp15c/part3-live/`.
Every run ended with its own `LOGOFF` (`LOGOFF AT` seen each time), so CMSUSER was left logged off.

**1. The test files, from the CLI, with their bytes checked.** Part 1's `vm-german.txt` was reused
with the text and file name changed. The flow: `CP TERMINAL LINEDEL OFF CHARDEL OFF LINEND OFF
ESCAPE OFF`, `EDIT`, `INPUT`, the line, a null line, `FILE`, Clear, then a binary `Transfer(...,
Mode=binary,Host=vm)` receive. The expected bytes were derived beforehand by inverse lookup in the
generated tables (`packages/core/src/codepages/cp875.ts`, `cp1160.ts`, through `dist/`):

| page | line | expected | `od -An -tx1` of the 80-byte receive |
|---|---|---|---|
| `-codepage greek` (cp875) | `ΑΒΓΔ αβγδ` in `T15CG DATA A` | `41 42 43 44 40 8a 8b 8c 8d` | `41 42 43 44 40 8a 8b 8c 8d`, then `40`s |
| `-codepage thai` (cp1160) | `กัก\|ABC 123` in `T15CT DATA A` | `42 bc 42 4f c1 c2 c3 40 f1 f2 f3` | `42 bc 42 4f c1 c2 c3 40 f1 f2 f3`, then `40`s |

`|` exists in cp1160, at 0x4F, so it was kept as the marker. The ASCII after it is uppercase
because CMS EDIT runs `CASE=U`. `TYPE` from the same CLI session showed each line back unchanged.

**2. GUI: switching the code page while connected.** The GUI (`packages/gui/dist/main.js`) ran at
its defaults (bracket, `3279-2-E`), with `-insecure` and a fresh `--user-data-dir`, under a private
Xvfb `:99` (1280x1024x24, the `~/micromamba/envs/gui` binary). The keys seam drove it: the
`live-transfer.py` VM logon, Clear, `type t15cg data a`, then `wait:Ready;`. The `TN3270_GUI_SHOT`
seam takes one picture and then quits, so the shots came from Xvfb itself instead: it ran with
`-fbdir`, and the framebuffer was copied 0.7 s after a `keys: clicked menu ...` line, then
converted with `xwd2png.py`. A `menu:` step pauses 1.5 s after its click, which leaves room for the
copy. The first shot rides on a pad click of `codepage:1`, the page that was already current.

| shot | what it shows |
|---|---|
| `gui-1-bracket-type.png` (and `-crop`, `-zoom`) | `type t15cg data a`, then the Latin junk the bracket page makes of those bytes: ` âäà «»ðý` (0x41 is NBSP, so it draws blank), then `Ready; T=0.01/0.01 21:56:53`. Cursor at the bottom left. |
| `gui-2-greek-switched.png` (and `-crop`, `-zoom`) | after `menu:codepage:18`: the **same screen** redrawn as `ΑΒΓΔ αβγδ`. The `Ready;` timestamp is still `21:56:53`, so the host sent nothing new. The cursor and the OIA (`4 A`, `RUNNING VM370CE`) are unchanged. |
| `gui-3-greek-retyped.png` (and `-crop`) | after Enter, Clear and `type t15cg data a` again: `ΑΒΓΔ αβγδ`, `Ready; T=0.01/0.01 21:56:59`. Still Greek. |

**There was no reconnect.** Between the two picks, stdout (`gui-live.log`) holds only `codepage:
bracket marked codepage:1`, then `keys: clicked menu codepage:1 checked=true`, then `codepage:
cp875 marked codepage:18` and `keys: clicked menu codepage:18 checked=true`. The single `title:
127.0.0.1:3270 — TN3270 3279-2-E` and `recent:` lines appear once, at the start, and nothing else
mentions connecting or disconnecting. After the switch the session went on to `TYPE` and `LOGOFF`
in Greek (`keys: saw "LOGOFF AT"`), and the client exited 0. The seam's `codepage: ... marked ...` lines
are **computed in the `onCodePage` handler** (`codePageMenuStates` for the new page), not read back
from the menu: they say which entries the rule marks, not what Electron holds. The one readback is
`checked=` on the `keys: clicked menu` line, the clicked item's own state after the handler's
refresh (item 3's re-click step is what shows the refresh writes it). Nobody opened the menu, though: the seam clicks items
by id, and no dropdown was drawn or photographed. So the Euro submenu, the marks as they look and
About are left to the Mac recipe below.

**3. The menu's checkbox rule, under Xvfb (replayed screen).** Task 5's drive, separate from item 2
above: no live host at all, the GUI (`packages/gui/dist/main.js`) replaying
`packages/fixtures/traces/synthetic-code-page-bytes.trace` through `TN3270_GUI_REPLAY`, driven by
`TN3270_GUI_KEYS`. Driver (`drive.mjs`) and lookup (`expect.mjs`) in `~/scratch/cp15c/render/`;
logs and shots in `~/scratch/cp15c/part3/`.

- **Step 1, the checkbox rule itself (`step1.log`).** Five clicks in one run: `codepage:17`
  (German, cp273), `codepage:24` (Polish, cp870), `codepage:24` again (a re-click of the current
  item), `codepage:2` (cp1140, a Euro entry), `codepage:1` (back to bracket). Every one of the five
  `keys: clicked menu … checked=…` lines read `checked=true`, including the re-click. That line is
  a readback of the clicked item after the handler's refresh, and the re-click is the step that
  proves the refresh: Electron's own toggle would have left a re-clicked checkbox `checked=false`
  (the plan's named failure mode), and it did not. Each `codepage: … marked …` line named exactly
  the entries for that page: `cp870` marked `codepage:24,codepage:26` both times (Polish and
  Slovenian together, as x3270 marks by page name), the others one index each. **Those lines are
  computed in the handler** (`codePageMenuStates` for the new page), not read back from the menu,
  so they witness the rule, not the items Electron holds; whether the other items were unchecked
  was not read back.
- **Step 2, screenshots (`step2-greek.log`, `step2-thai.log`, `greek-codepage.png`,
  `thai-codepage.png`, both 720x350).** Switching to `greek` (`codepage:18`) and to `thai`
  (`codepage:28`) each redrew the byte grid in the new page with no reconnect (one `codepage: …
  marked …` line, one shot, nothing else in between).
- **Step 3, About after a switch (`step3-before.log`, `step3-after.log`).** Before `7382e02`,
  opening About after picking German logged `about: Model: 3279-2-E` and then the existing `about:
  window shows 468 chars` dump of the window's own DOM, which **already reads `Host EBCDIC code
  page: cp273 (273)`** (and `Host SBCS CGCSGID: GCSGID 697, CPGID 273`). So About following a pick
  had a witness before the fix, at the moment the window opens. What `7382e02` adds is a second
  gated line in `pushAbout`, `about: Host EBCDIC code page: …`, following the Model line's pattern,
  which also fires when About is **already open** during a pick (`pushAbout` from `onCodePage`).
  This drive never had About open during a pick, so it did not witness that path; item 8 below does.
  After the fix, the same drive logs `about: Host EBCDIC code page: cp273 (273)` immediately after
  `codepage: cp273 marked codepage:17`.
- **Step 4, Save Changed Options and a relaunch (`step4-save.log`, `step4-relaunch.log`,
  `preferences.json`).** Picking German, then `menu:save-options` against a fresh
  `--user-data-dir`, logged `prefs: saved 2 settings to …/preferences.json`; the file holds
  `{"model": "3279-2-E", "codepage": "cp273"}`. Relaunching Electron against that same profile and
  opening About directly, with no menu click at all, logged `about: Host EBCDIC code page: cp273
  (273)` straight away — the session started in `cp273` from the saved preference, not from a
  menu refresh.
- **Step 5.** Xvfb was killed by PID, not `pkill -f`. No fix was needed beyond the About line
  above, which is already committed as part of this branch's work (`7382e02`).

**4. TUI: Thai lands in the right columns.** `live-drive.py`'s `AnsiScreen` keeps only bytes
0x20-0x7E and drops UTF-8 without moving the column, so it cannot place Thai. Its own fix for that
would be a change to the repo's harness, so `tui-thai.py` was written instead. It uses the same pty
recipe (25x80, `TERM=xterm-256color`, `-insecure -model 3278-2-E --colors 256`, plus `-codepage
thai`) and `flow_vm`'s logon, then `TYPE T15CT DATA A` and LOGOFF (11/11 steps, 0 unknown
escapes). Its screen model is its own, because `pyte` is not installed. It decodes UTF-8, gives a
character of Unicode category M width 0 (attached to the cell before it, as xterm does) and every
other character width 1, and logs the column of each one drawn. **Method: an analysis of the raw
stream through that model, not a real terminal emulator.** The TUI drew the row as:

```
ESC[4;1H ESC[0;38;5;77;48;5;16m  ก  ␠  ั  ก  |ABC  ESC[4;9H  123
```

| 3270 cell | host byte | drawn | terminal column (1-based) |
|---|---|---|---|
| 0 | 0x42 | `ก` U+0E01 | 1 |
| 1 | 0xBC | ` ` then `ั` U+0E31 (Mn, combined onto that space) | 2 |
| 2 | 0x42 | `ก` U+0E01 | 3 |
| 3 | 0x4F | `\|` | **4** |
| 4-6 | `c1 c2 c3` | `ABC` | 5-7 |
| 8-10 | `f1 f2 f3` | `123`, after the renderer's own `ESC[4;9H` | 9-11 |

So the marker sits at column 4, which is its cell index 3, plus 1, and `ABC` runs on to column 7.
**The mark renders detached, by design:** `ั` combines onto the blank the TUI draws in its own
column 2, not onto the `ก` before it, so it shows on a column of its own rather than over the
consonant. That is the price of keeping every later cell in its column.
`123` sits at column 9, where the renderer's absolute positioning puts it, and column 8 (the
unchanged blank) lies between them, so the screen reads `กัก|ABC 123` as it should. Without the
space, the mark would overlay `ก` at column 1, `|ABC` would land at columns 3-6, and the row would
read `กัก|ABC␠␠123` with a gap the host never sent. Raw stream, screen and per-character log:
`tui-thai-raw.bin`, `tui-thai-screen.txt`, `tui-thai-draws.txt`.

**5. Browser: Greek from the gateway's atlas.** The web gateway ran as `packages/web/dist/main.js
--listen 0 -codepage greek -insecure 127.0.0.1:3270`. The repo's browser harnesses load the
served page in the GUI's Electron through `TN3270_GUI_URL`, but in that mode the keys seam refuses
`wait:` (it has no session), so a logon could not wait on the host. `browser-live-main.mjs` is a
small Electron main of its own instead: it loads the same URL, types with
`webContents.sendInputEvent` and fixed, generous sleeps, and shoots each phase with
`capturePage()`. All five shots are 760x480:

| shot | what it shows |
|---|---|
| `browser-1-first-screen.png` | `VM/370 Online` and the VM/370 CE logo, drawn through the Greek atlas, all Latin and correct |
| `browser-2-cp-read.png` | after the first Enter: a cleared screen with `CP READ VM370CE` in the status area |
| `browser-3-logged-on.png` | `LOGON CMSUSER`, `LOGON AT 21:59:41`, the Community Edition welcome box, and `Ready;`. The box's side bars draw as `!`, which is right for cp875: there 0x4F is `!`, where cp037 has `\|` |
| `browser-4-type-greek.png` | `type t15cg data a`, then **`ΑΒΓΔ αβγδ`**, then `Ready; T=0.01/0.01 21:59:55` |
| `browser-5-logoff.png` | `logoff`, `CONNECT= 00:00:20 ...`, `LOGOFF AT 22:00:01` |

**6. On the user's Mac: WITNESSED 2026-12-16** by the user, all six steps as written below (the
user reported "all five of these work correctly", counting steps 5 and 6 as one). The user also
found the submenu's x3270 label "Euro" unclear (it read as "European"), so it was relabeled "With
Euro Sign (€)" the same day; the steps below name it as it was when run:

1. Open Options → Code Page and check that the Euro submenu is there, with its eleven CP 114x/1158 entries.
2. Pick German (CP 273) and check that its mark moves there from the old page.
3. Pick Polish (CP 870) and check that **both** Polish (CP 870) and Slovenian (CP 870) are marked.
4. Open About and check that it reads `Host EBCDIC code page: cp870 (870)`.
5. Run File → Save Changed Options, quit and relaunch.
6. Check About again: still `cp870 (870)`, and Polish and Slovenian still marked.

**7. `-sbcscgcsgid` on the wire, from the CLI (2026-12-15, at `e9ea90f`, built at HEAD).** Part 1's
traced logon, `~/scratch/cp15c/live/vm-logon.txt` (`Trace(on)` … `TraceText`, LOGOFF at the end),
run three times through `packages/cli/dist/main.js -insecure`; outputs in
`~/scratch/cp15c/part3-sbcs/cli-*.out`. Expectations were computed first from `parseCgcsgid`
(`core/src/codepage.ts`): a value with a nonzero upper half is kept as is, and a 16-bit one gets
`DEFAULT_CGEN` (`0x02b90000`) ORed in. The CGCSGID is the four bytes after `07 00 10 00` in the
Query Reply's Character Sets unit, `00 1b 81 85 82 00 09 0c 00 00 00 00 07 00 10 00 <CGCSGID> 01
00 f1 03 c3 01 36`. VM queried twice in each run (on connect and after the first Enter), and both
replies carried the same bytes:

| run | expected | Character Sets unit's CGCSGID |
|---|---|---|
| no flag (control: bracket, 37) | `02 b9 00 25` | `02 b9 00 25` |
| `-sbcscgcsgid 0x02b70474` | `02 b7 04 74` | `02 b7 04 74` |
| `-codepage german -sbcscgcsgid 1141` (1141 = 0x475, 16-bit) | `02 b9 04 75` | `02 b9 04 75` |

Every run reached `LOGOFF AT`.

**8. `-sbcscgcsgid` through a Code Page menu pick and a reconnect, from the GUI (2026-12-15).** The
GUI has no trace seam, so `~/scratch/cp15c/render/relay.mjs` (a recording TCP relay: a free
local port, forwarded to `127.0.0.1:3270`, every chunk logged in hex with a timestamp, the
connection number and `>` to the host or `<` from it) sat between it and VM. The driver,
`gui-sbcs.mjs`, ran the GUI under a private Xvfb `:97` with `-insecure -sbcscgcsgid 0x02b70474`
and the keys seam: the VM logon, `menu:about`, `menu:codepage:17` (German) **with About open**,
`logoff` (`LOGOFF AT` seen), `menu:file-disconnect`, then Enter, which reconnected (`title: TN3270
— not connected`, then `recent:` and the title again). Logs: `~/scratch/cp15c/part3-sbcs/gui-sbcs.log`
and `gui-sbcs-wire.log`. **VM queries on a reconnect too**: the new connection's first host
record, behind the Hercules banner, ends `f3 00 07 01 ff ff 03 80 00` (Read Partition, Query List),
and the GUI answered it 43 ms later.

| connection | when | Character Sets unit's CGCSGID |
|---|---|---|
| c1, bracket + override | on connect, and after the first Enter | `02 b7 04 74` (both) |
| c2, after the German pick + override | on the reconnect's query | **`02 b7 04 74`** |

The override survived the pick. Ignored, the c2 reply would carry plain registry cp273's
`02 b9 01 11`. **A control shows c2's reply does follow the pick, so the bytes above are the
override and not a pick that never reached the new connection:** `gui-control.mjs`, the same relay
and keys seam with no `-sbcscgcsgid` and no logon (pick German at the logo, Disconnect, Enter),
recorded c1 `02 b9 00 25` (bracket) and c2 **`02 b9 01 11`** (cp273) (`gui-control.log`,
`gui-control-wire.log`). This is the live witness for `main.ts`'s `menuPickPage(name,
args.sbcsCgcsgid)` call site, which no unit test covers (HANDOFF, mutation 8).

**About open during a pick**, the path `7382e02`'s line exists for (item 3, step 3): About opened
on bracket and dumped `Host EBCDIC code page: bracket (37)` and `Host SBCS CGCSGID: GCSGID 695,
CPGID 1140` (0x02b7, 0x0474: the override). Then, with the window still open, the German pick logged
`about: Host EBCDIC code page: cp273 (273)` from `pushAbout`, just before `codepage: cp273 marked
codepage:17`. The run exited 0. Xvfb, Electron and the relay were stopped by PID.

## 15c part 4: the ascii transfer remap against VM/370 — 2026-12-17

**Run 2026-12-17 by Claude, at the user's request,** on `transfer-remap` at `24e604e` (built at
HEAD), from the CLI (`packages/cli/dist/main.js -insecure`), with `Trace(on)`/`TraceText` around
the sends. VM/370 CE on `127.0.0.1:3270` (local Hercules, brought up by the user), CMSUSER. Scripts
and outputs were kept outside the repo, in `~/scratch/cp15c/part4/`. The expectations were written
first, in `expected.md` there, computed by `compute.mjs` from `packages/core/dist` (`CODE_PAGES`,
`I_FT2ASC`). The trace's CUT data frames were decoded with core's `ft/cut` `hostToLocal`
(`enc.mjs`). Every run ended at `LOGOFF AT`.

**1. Ascii receive under `-codepage german` (cp273)** (`step1.txt`, `step1.out`). `T15C DATA A` was
re-created as in part 1: `CP TERMINAL LINEDEL OFF CHARDEL OFF LINEND OFF ESCAPE OFF`, `EDIT`,
`INPUT`, `ÄÖÜß[]{}`, a null line, `FILE`, Clear. `TYPE T15C DATA A` displays `ÄÖÜß[]{}`.

| transfer | expected | actual |
|---|---|---|
| `Mode=binary` | `4a e0 5a a1 63 fc 43 dc`, then 72 × `40` | `4a e0 5a a1 63 fc 43 dc`, then 72 × `40` (80 bytes) |
| `Mode=ascii` (Remap on by default) | starts `c3 84 c3 96 c3 9c c3 9f 5b 5d 7b 7d` (UTF-8 `ÄÖÜß[]{}`) | `c3 84 c3 96 c3 9c c3 9f 5b 5d 7b 7d 0a` (13 bytes) |
| `Mode=ascii,Remap=no` | starts `5b 5c 21 7e b3 fc a2 f0` (`I_FT2ASC` of the EBCDIC) | `5b 5c 21 7e b3 fc a2 f0 0a` (9 bytes) |

**The host trims the trailing blanks of an F 80 record on an ascii receive.** Both ascii receives
reported `Transfer complete, 10 bytes transferred`: the 8 characters and CR LF. The local line-end
conversion left one LF. The binary receive kept all 80 bytes.

**2. Ascii send of `€`, under cp273 and then cp1141** (`step2p-273.txt`, `step2p-1141.txt`, and
their `.out`). The plan's one-line `€\n` cannot be sent to this host (item 3). The file was padded
to `€ABCDEF\n` (`e2 82 ac 41 42 43 44 45 46 0a`), which is 9 bytes on the wire after the remap and
the CR insertion. 9 is a size that completes. `T15CE DATA A` was erased before each send, and CMS
created it as `V 7`, one record.

| | expected | actual |
|---|---|---|
| cp273, the send's wire bytes (client CUT data frame) | `7e 6f c1 c2 c3 c4 c5 c6 5c d5 d2`, which decodes to `3f 41 42 43 44 45 46 0d 0a` | `7e 6f c1 c2 c3 c4 c5 c6 5c d5 d2`, which decodes to `3f 41 42 43 44 45 46 0d 0a` |
| cp273, binary receive of `T15CE DATA A` | starts `6f c1 c2 c3 c4 c5 c6` (`€` is unmappable in cp273, so it is sent as `?`) | `6f c1 c2 c3 c4 c5 c6` (7 bytes) |
| cp1141, the send's wire bytes | `7d a8 7e c1 c2 c3 c4 c5 c6 5c d5 d2`, which decodes to `d0 41 42 43 44 45 46 0d 0a` (`d0` = `I_FT2ASC[0x9f]`) | `7d a8 7e c1 c2 c3 c4 c5 c6 5c d5 d2`, which decodes to `d0 41 42 43 44 45 46 0d 0a` |
| cp1141, binary receive | starts `9f c1 c2 c3 c4 c5 c6` | `9f c1 c2 c3 c4 c5 c6` (7 bytes) |
| cp1141, ascii receive | `e2 82 ac 41 42 43 44 45 46 0a` | `e2 82 ac 41 42 43 44 45 46 0a` (10 bytes) |

So the host's IND$FILE turned our `d0` back into cp1141's `€` (0x9F), and `9f` came back as `€`.
The remap is the inverse of the host's fixed table at both ends.

**3. VM/370's IND$FILE crashes on some very small sends. The fault is the host's, not ours.** The
first try at item 2 used `€\n`, which is 3 bytes on the wire (`3f 0d 0a`). It stalled. After our
first CUT data frame the host wrote `DMSITP141T PROTECTION EXCEPTION OCCURRED AT 02B8F4 IN ROUTINE
IND$FILD.`, then `CMS`, and the file was never created. Plain-ASCII controls under the same page
failed the same way, so the remap is not involved. They also failed with `-model 3278-2-E`, with
`Recfm=variable`, and without the `CP TERMINAL` line (`ctlA-*-trace.out`). One session across
several sizes (`sizes.out`) gave these results, where the counts are bytes on the wire:

| wire bytes | local file | result |
|---|---|---|
| 3 | `A\n`, ascii | crash: `DMSITP141T PROTECTION EXCEPTION OCCURRED AT 02B8F4 IN ROUTINE IND$FILD.` |
| 3 | `A\r\n`, binary, `Recfm=variable` | crash: the same protection exception |
| 4 | `AB\n`, ascii | `Transfer complete, 4 bytes transferred` |
| 5 | `ABC\n`, ascii | crash: `DMSITP141T OPERATION EXCEPTION OCCURRED AT 000002 IN ROUTINE IND$FILD.` |
| 9 | `ABCDEFG\n`, ascii | complete |
| 17 | `ABCDEFGHIJKLMNO\n`, ascii | complete |
| 276 | 6 printable lines, ascii | complete |

The committed binary round trip (`packages/cli/scripts/transfer-vm.txt`, 249 bytes) was also run,
and it came back byte-identical. **s3270 4.5ga6 (`~/src/suite3270-4.5`) reproduces the crash.** With
`-codepage german`, sending the same `A\n` file, its trace shows `< CONTROL_CODE HOST_ACK`,
`< DATA_REQUEST 1`, `> DATA 1`, then the identical `DMSITP141T PROTECTION EXCEPTION OCCURRED AT
02B8F4 IN ROUTINE IND$FILD.` (`s3270-sizes.trace`). So it is this host's IND$FILE. **The two clients
behave differently afterwards.** Ours fails after 30 s with `Transfer(): transfer no CUT frame from
the host within 30s after 3 bytes; the host may still be in transfer mode (press Attn or Clear)`.
The session is still usable: the next command ran and the script reached `LOGOFF AT`. s3270 has no
such timeout and hung until it was killed after 400 s. That left CMSUSER disconnected, and
reconnecting with part 1's `vm-cleanup.txt` and `#CP LOGOFF` cleared it.

**The GUI and the browser were not run live.** They reach the same `withRemap` wrapper through
`startTransfer` (`frontend/src/transferRun.ts`). The TUI's end-to-end tests pin the bytes that pass
through it. The Xvfb harnesses drive the GUI's and the browser's transfer forms, including the
Remap characters toggle: `packages/gui/scripts/transfer.mjs` and
`packages/web/scripts/browser-clicks.mjs`. No live GUI or browser pass is claimed for part 4.

## 15d piece C1: paste modes and middle-click paste against VM/370 and TK5, from the CLI and the GUI — 2026-12-24

**Run 2026-12-24 by Claude, at the user's request,** on `paste-modes` at `c4c5d31`, built with
`npm run build`. No product source changed for the run. The hosts were VM/370 CE on `127.0.0.1:3270`
as CMSUSER and TK5 on `127.0.0.1:3271` as HERC01, both plaintext with `-insecure`. The GUI ran under
Xvfb `:99`, which was already running, as Electron `--no-sandbox --disable-gpu
--user-data-dir=/tmp/c1live/ud-<run> -insecure -model 3278-2-E`. Each run had its own user-data
directory so that `-nooverlaypaste` could not reach the user's saved options. The drivers were
scratch scripts in `/tmp/c1live` and are not committed: `drive.py` and `checkA.py` for the CLI,
`gui.py` for the GUI. The GUI logons are `live-transfer.py`'s keys, with `wait:` steps. The keys
seam's closing line now prints only a step count, and the logs were checked: no password appears
in any of them. The predictions were written to `/tmp/c1live/PREDICTION-*.txt` before the runs
they predict.

### Check A: overlay paste against CMS's protected output (VM/370)

**The field map, read live** (CLI `ScreenJson` after `QUERY DISK A`): two fields.

- The command line is unprotected. Its attribute is at (21,79), and it runs from (22,0) for 139 cells.
- Everything else is one protected field, attribute at (23,59). It wraps from the status area round
  to the end of row 21, so every output row, row 21 included, is protected.

**The test.** A two-row block, as an operator would copy it off the screen: CMS's `Ready;` line,
then a command under it. It is pasted with the cursor at (21,0), the protected row above the
command line, where the block's first row would go back.

**Prediction** (written down before the paste ran, from `paste.ts`'s rules):

- **Overlay on.** The 27 characters of row 1 land on protected cells. They are discarded and the
  cursor walks right. The `\n` takes it to column 0 of the next row, (22,0), and the command is
  typed there. CMS runs it.
- **`-nooverlaypaste`.** The first character is refused on the protected cell and the paste stops
  there. The CLI reports `paste short: 0 of 40 characters (field full or protected)` and then
  `Operator error`. The command line stays empty, and CMS gets nothing to run.

**1. CLI** (`PasteString(hex)`). The text was `Ready; T=0.01/0.01 15:26:43\nQUERY DISK A`.
Before each case: Clear, then `cp query time`, which leaves a fresh formatted screen. The field
map was re-read each time and matched the one above. Then `MoveCursor`, the paste and Enter. A
case is judged by whether a new `CMS191` disk row appeared.

| run | case | `PasteString` answered | command line after | CMS's reply | predicted |
|---|---|---|---|---|---|
| default | block at (21,0) | `ok`, no warning | `QUERY DISK A` | the disk table, `CMS191 191 A   R/W ...`, then `Ready;` | yes |
| default | control: no paste, Enter at (22,0) | — | empty | nothing, `VM READ` | yes |
| `-nooverlaypaste` | block at (21,0) | `PasteString(): paste short: 0 of 40 characters (field full or protected)`, then `error` (`Operator error`) | empty | after Reset and Enter, nothing, `VM READ` | yes |
| `-nooverlaypaste` | control: `QUERY DISK A` alone at (22,0) | `ok`, no warning | `QUERY DISK A` | the disk table | yes |

The second control is what makes the `-nooverlaypaste` row mean something. That mode pastes into
the command line normally. What stops it is the protected cells at the start of the block, and
only overlay goes past them.

**2. GUI, Edit → Paste** (`TN3270_GUI_MIDDLE=menu,form`). The seam puts its own form text in
CLIPBOARD, `NAME ===> ABC\nADDR ===> DEF`, which is 27 characters. It then clicks Edit → Paste's
menu item. The keys log on and run `cp query time`. `TN3270_GUI_CLICK=21,0,1` puts the cursor at
(21,0); every run logged `moved cursor=1680`, which is 21×80. The Enter is a `TN3270_GUI_TRANSFER`
`host:|nknown` step.

| run | prediction | result |
|---|---|---|
| overlay on | row 1 discarded, `ADDR ===> DEF` typed at (22,0), so CMS answers `Unknown CP/CMS command` | `host  -> saw "nknown"`, then `host #cp logoff -> saw "LOGOFF AT"` |
| `-nooverlaypaste` | refused at the first character, operator-error lock, Enter dropped | `host  -> TIMED OUT waiting for "nknown" -- OIA "4 A  X Protected" inhibited=true`, and the screen still showed the `cp query time` output |
| control, click only | an empty Enter, no CMS reply | `TIMED OUT waiting for "nknown" -- OIA "4 A" inhibited=false`, and CMS showed `VM READ` |

**Every check A result matched its prediction.**

**Two of the GUI runs did not log themselves off, and one of them reported that it had.**

- **`-nooverlaypaste`.** This run ends with the keyboard locked by the operator error. The
  `host:` steps have no Reset, so they cannot type `#cp logoff` into it. The step's alternatives
  were `LOGOFF AT|CONNECT=`, and **`CONNECT=` was already on the screen**: it is a line of
  `cp query time`'s output. The step reported `saw "CONNECT="` for a logoff that never happened.
- **The control.** The click left the cursor on protected row 21, so the typed `#cp logoff` was
  refused (`X Protected`). That run timed out honestly.

After each of those two runs a CLI logon answered `RECONNECTED`, which shows CMSUSER was still
logged on. `#cp logoff` then reached `LOGOFF AT`. The control was run after the needle had been cut
to `LOGOFF AT` alone. Lesson: a logoff needle must be text that the screens before it cannot
contain.

### Check B: middle-click paste of PRIMARY in TK5's ISPF 3.4 (Linux GUI)

**The panel.** RFE's DSLIST entry panel, ISPF option 3.4, has three input fields, read live with
the CLI:

- `Command ===>`, from (1,14), 146 cells;
- `Data set name prefix ==>`, from (8,31), 44 cells;
- `Volume serial number ==>`, from (10,31), 6 cells.

Pointing the press at another INPUT field makes "under the pointer" a reply the host would show, not
just a paste that silently does nothing.

**How the replies were mapped.** Before any GUI run, `PasteString` of the seam's PRIMARY text,
`PRIMARY\nSELECTION`, was run once at each place, with `HERC01` in the prefix field:

- **At the Command field:** the command line reads `PRIMARY` with `SELECTION` under it, at the
  margin. ISPF answers `Invalid command`, clears the Command field, and puts the cursor in the prefix
  field.
- **At the prefix field:** the prefix becomes `PRIMARY`, and `SELECTION` falls on protected row 9.
  ISPF answers `No data sets found`.
- **With the Command field blank:** the HERC01 list, `DATA-SET-NAME` header and all.

**The runs.** The keys log on and open 3.4. They set the prefix to `HERC01` and erase the volume.
Then `Home` puts the cursor in the Command field, or, for the swapped case, `Home` and `Tab` put it
in the prefix field. `TN3270_GUI_MIDDLE=row,col` makes a real middle press and release at that cell.
The seam puts `PRIMARY\nSELECTION` in PRIMARY and `CLIPBOARD\nTEXT` in CLIPBOARD. The steps after
that are `host:` steps:

- an empty Enter, `host:|Invalid command|No data sets found|DATA-SET-NAME`, which is the judged
  reply;
- `host:HERC01 |DATA-SET-NAME`, which types over the prefix field, where ISPF leaves the cursor
  after either error;
- `host:=X|READY`;
- `host:LOGOFF|LOGGED OFF|Logon`.

| run | cursor in | press at | prediction | host's reply |
|---|---|---|---|---|
| press | Command (1,14) | the prefix field (8,31) | at the cursor: `Invalid command` (under the pointer it would be `No data sets found`) | `saw "Invalid command"` |
| swapped | prefix (8,31) | the Command field (1,20) | at the cursor: `No data sets found` (under the pointer it would be `Invalid command`) | `saw "No data sets found"` |
| control | Command (1,14) | no press | the HERC01 list | `saw "DATA-SET-NAME"` |

**The paste went to the cursor both ways round, and never to the pointer.** The press and the
control were run twice. Both times the press answered `Invalid command` and the control answered
the list: first with the original logon keys, then with the drain change described below. Every
run then reached `READY` and `Logon`. The first swapped attempt was a fourth witness, by accident.
Its keys used `BackTab`, which is not a key name Electron knows. The keys seam sent it as an empty
event, as `keyspec.ts`'s comment says it will, so the cursor stayed in the volume field. ISPF
answered `Volume cannot be accessed`: the text had gone into the volume field at the cursor, and
not into the Command field under the pointer.

**`native` on every press was `{"paste":1,"auxclick":1,...}`.** Chromium raised its own paste event
for the middle press, as `paste.mjs` measured offline. It was inert here: the GUI has no `paste`
listener. No reply above shows a second paste.

**What this does not show: which selection was pasted.** The host's replies do not separate
PRIMARY from CLIPBOARD. `CLIPBOARD\nTEXT` at the Command field would also be an invalid command.
`paste.mjs` is the witness for the selection: its records name which seed arrived, and its
mutation reads CLIPBOARD on Linux.

**HERC01 was held three times, and freed each time.**

- **The `BackTab` run.** It left the cursor in the volume field, so its `host:` steps typed into
  the wrong field and never reached `READY`.
- **Two swapped attempts after it.** Each timed out in the keys seam at `wait:Data set name
  prefix`, after `3.4` was typed on the primary menu. A `wait:` that times out ends the process, by
  design. The cause was not established.

The keys had dismissed TSO's `***` prompts with four blind Enters, as piece A's did, which leaves
some Enters still queued when the menu arrives. Replacing them with `wait:fortune cookie jar`,
`Enter` fixed it: the next three TK5 runs, the swapped run and the press and control run again,
all passed.

**Each hold was freed with `/c u=herc01` at the MVS console, reached over Hercules' HTTP server on
`127.0.0.1:8038`.** The server's `cgi-bin/tasks/syslog` page is both the console log and its command
form. A POST of `command=/c u=herc01` is the same as typing the command at the console. So the
console is readable and writable from this box after all; until now this runbook said an agent
could not reach it. *Freeing a held TSO userid on TK5* now records the route. The log answered `IEE301I HERC01 CANCEL COMMAND ACCEPTED`, then
`IEF450I ... ABEND S222`, `$HASP395 HERC01 ENDED`. The first cancel took about 45 seconds to end
the session, which was in `IKT108I ... WAITING FOR RECONNECT`. The other two ended at once. After
the first hold a CLI logon put the prefix back to `HERC01`, with the volume blank. The same log
shows every other run ending in `IEF126I HERC01 - LOGGED OFF`, the last at 16.57.43 (TK5's clock).

**Every session was logged off at the end.** CMSUSER last reached `LOGOFF AT` from the CLI, after
the GUI control. HERC01 last reached `LOGGED OFF` from the GUI control.

### Check C: macOS, by hand (the user)

**Run 2026-12-24 by the user** on macOS, on `paste-modes` (the GUI rebuilt from it), with an
IBM Model M (1995, converted to USB), which has a real Insert key. Browsers were pointed at the
web gateway. The paste-event observations come from a console snippet that logs the page's
`paste` events.

| Front end | Cmd-V | Shift-Insert | Middle click |
|---|---|---|---|
| GUI (Electron) | pastes | did nothing; after `dbe29bc`, pastes CLIPBOARD at the cursor | pastes CLIPBOARD at the cursor |
| Chrome | pastes | pastes | no paste |
| Firefox | pastes | no paste | no paste |
| Safari | pastes | no paste event | no paste event |

**The GUI's Shift-Insert, and its plain Insert, were a real defect, older than this piece.** Chromium
on macOS reports the Model M's Insert key as `key: 'Help'`, `code: 'Insert'`, keyCode 45
(Karabiner shows HID usage page 7, usage 73: the keyboard sends Insert). Apple keyboards put Help
in that position. `canvas/src/keys.ts` read only `e.key`, so on a Mac Insert had never toggled
insert mode and Shift-Insert had never pasted. `dbe29bc` takes `key: 'Help'` with `code: 'Insert'`
as Insert; `keys.test.ts` pins the measured values.

**The browsers are the browsers' choice.** The page claims neither gesture (parity row `paste`).
Chrome raises a paste event for Shift-Insert, which the gateway pastes; no macOS browser raises
one for a middle click. Nothing in our code can change either: a page cannot read the clipboard
from an arbitrary keystroke without a permission prompt.

**Retested by the user after `dbe29bc`, 2026-12-24:** in the GUI on the Model M, Shift-Insert
pastes and plain Insert toggles insert mode.

### Owed

Nothing on macOS.

Windows: unit tests and CI only.

## 15d piece C2: Cut, Select URL and a locked-keyboard Cut against VM/370 and TK5, from the GUI — 2026-12-27

**Run 2026-12-27 by Claude,** on `selection-extras` at `1565f5a`, built with `npm run build`. No
product source changed for the run. The host was VM/370 CE on `127.0.0.1:3270` as CMSUSER,
plaintext with `-insecure`. The GUI ran under Xvfb `:99` as Electron `--no-sandbox --disable-gpu
--user-data-dir=/tmp/c2live/ud-<run> -insecure -model 3278-2-E`. The driver was a scratch script,
`/tmp/c2live/gui.py`, not committed: it reuses `live-transfer.py`'s `vm_logon` and `typed`, takes the
password from `TN3270_PASSWORD`, and drives the selection through the `TN3270_GUI_SELX` seam
(`select.mjs`'s seam) after the keys, with `TN3270_GUI_OPEN_LOG=1` so an open prints
`open-seam: <url>` instead of launching a browser. The Enter and the logoff are `TN3270_GUI_TRANSFER`
`host:` steps. The logs were checked: no password appears in any of them. The predictions were
written to `/tmp/c2live/PREDICTION-vm.txt` before the first GUI run.

**What CMS says to the blanked command, measured first from the CLI:** `QUERY      A` (the command
`QUERY DISK A` with `DISK` blanked) is echoed and answered `DEV A DOES NOT EXIST`, then
`Ready(00040);`. `QUERY DISK A` itself answers with the disk table, so that reply tells the two apart.

| run | steps | prediction | result |
|---|---|---|---|
| Cut on the command line | type `query disk a`; drag (22,6)-(22,9); Ctrl-Shift-X; Enter | clipboard `disk`; the command field's MDT set; CMS answers `DEV A DOES NOT EXIST` | `cut: blanked`, `clipboard="disk" primary="disk" mdt=[1759] notice=none`; `host -> saw "DOES NOT EXIST"` |
| Cut over protected output | `cp query time`; drag (0,0)-(0,40) over CMS's echo line; Ctrl-Shift-X | clipboard holds the text; row 0 unchanged | `clipboard="cp query time"`, `row0="cp query time"`, notice none |
| control for the row above | the same drag, no Cut | — | `mdt=[1759]` here too: CMS writes the command field with MDT on, so the Cut did not set it |
| Cut with the keyboard locked | type `query disk a`; Up to protected row 21; type `x` (operator error, `X Protected`); drag `disk`; Ctrl-Shift-X | clipboard `disk`; refused with the alarm; notice `copied, not cut: keyboard locked`, drawn | `cut: refused`, `events=notice,frame`, `clipboard="disk"`, `notice="copied, not cut: keyboard locked" amber=9388` |
| Select URL on | `-selecturl`; type `https://example.com/x`; double click (22,10) | exactly one `open-seam: https://example.com/x` | one `open-seam: https://example.com/x`; PRIMARY `https://example.com/x` |
| Select URL off | the same without `-selecturl` | no open | no `open-seam:` line; PRIMARY `example`, the word under the click |

**Every result matched its prediction.**

- **The locked keyboard is an operator error, not a busy host.** The plan said to Cut during a
  long-running command, but this host answers in milliseconds, too fast to Cut inside reliably. An
  operator-error lock stays until Reset, and `Session.cut` treats it like any other inhibit.
- **`cut: blanked` is printed for the protected-output Cut too,** where nothing was blanked:
  `handleCut`'s log line (`gui/src/mouseActions.ts:178`) says whether the Cut was refused, not how
  many cells it blanked. Row 0 being unchanged is the evidence.
- **The locked run left CMSUSER logged on,** as planned: it has no logoff, because the operator
  error refuses typing. The logoff run after it then timed out: the reconnect landed on `CP READ`,
  which its needles do not list after the Enter. Two runs later than planned, a CLI logon answered
  `RECONNECTED AT ... CP READ` and `#CP LOGOFF` reached `LOGOFF AT`. Every other run logged itself
  off.

### TK5: a Cut in an ISPF panel

**Run the same day,** at `8c0598e`, against TK5 on `127.0.0.1:3271` as HERC01, with the password
from `TN3270_PASSWORD`. The panel is RFE's DSLIST (ISPF 3.4); the prefix in HERC01's profile is
`HERC01` and the volume is blank. The keys log on, open 3.4, press Home (the Command field, from
(1,14)) and type `HERC01`. The prediction (`/tmp/c2live/PREDICTION-tk5.txt`) came from a CLI probe
the same day: `HERC01` in the Command field answers `Invalid command`, a blank Command field lists
the data sets, `HERC01.CMDPROC` first.

| run | steps | prediction | result |
|---|---|---|---|
| control | drag (1,14)-(1,19); Enter | `Invalid command` | `row0=" Invalid command ---..."`; logged off |
| Cut | drag (1,14)-(1,19); Ctrl-Shift-X; Enter | clipboard `HERC01`; ISPF sees a blank command and lists the data sets | `cut: blanked`, `clipboard="HERC01"`; `saw "HERC01.CMDPROC"`, `Row 1 of 10`; logged off |

**Both matched.** The Enter and a Home after it are `TN3270_GUI_SELX` steps, and the reply is judged
by a transfer-seam `wait:`, which presses nothing; the Home is queued behind the Enter and puts the
cursor back in the Command field for `=X` and `LOGOFF`.

**The first control run left HERC01 logged on.** Its `=X` and `LOGOFF` were `host:` steps typed at
the cursor, and after `Invalid command` ISPF puts the cursor in the prefix field, as C1 recorded, so
both went into the prefix (`No data sets found`). `/c u=herc01` through the console page on
`127.0.0.1:8038` freed it (`IEE301I HERC01 CANCEL COMMAND ACCEPTED`, `$HASP395 HERC01 ENDED`). A CLI
logon then found the prefix still `HERC01`, since the cancelled session never saved its profile,
listed the data sets and logged off.

**The CLI probe's screen dump held the password:** TSO's password prompt displayed what was typed,
and the probe's `ScreenText` after it recorded it. The file was scratch in `/tmp` and was scrubbed;
the probe that followed had no `ScreenText` until the menu. Nothing committed holds it.

### macOS, by hand by the user — 2026-12-27

On `selection-extras` at `b40ddb0`, pulled to the user's Mac.

- **GUI:** Cmd-X, Cmd-A, Edit → Cut / Select All / Unselect, Escape, and the right button extending a
  selection all worked. With Options → Select URLs on, a DOUBLE click on a URL opened it in the
  default browser; the first report, "nothing happens", was a dragged selection, which is not how
  Select URL is invoked (x3270's isn't either). Only a lowercase `http://`/`https://` prefix counts,
  as in x3270 (`x3270/select.c:1828-1832`), so a URL CMS has echoed in uppercase does not open.
- **Ctrl-Shift-V in the GUI** (added after the first pass, at `7a671d5`): pastes the clipboard as
  Edit → Paste does, and under `-nooverlaypaste` over a protected field shows the warning on the
  status line.
- **Chrome and Firefox through the gateway:** the chords, Escape and the right button behaved as in
  the GUI, and a double-clicked URL opened.
- **Safari through the gateway:** the double click showed `popup blocked: <url>`. The page learns the
  URL only from the gateway's `select` answer, and by then Safari no longer treats the open as part
  of the click. Chrome and Firefox let it through. Safari's limit, not fixable in the page without
  the screen text, which the page does not have; the workaround is allowing pop-ups for the
  gateway's address.
- **Firefox, Shift with the right button:** the extend works and Firefox shows its context menu as
  well. Firefox always shows it on Shift-right-click and lets no page suppress it
  (`dom.event.contextmenu.shift_suppresses_event`, on by default); a plain right press shows none.

## 15d piece A: mouse clicks against VM/370 and TK5, from the TUI and the GUI — 2026-12-23

**Run 2026-12-23 by Claude, at the user's request,** on `mouse-clicks`: the product code was
`0de2ca8` (built with `npm run build`), and the TUI harness was the `live-drive.py` that `a96672d`
then committed with this section (its `vmclick` flow; no product source changed between the two). VM/370 CE on `127.0.0.1:3270` (plaintext, `-insecure`), CMSUSER. **The plan named
TK5, and TK5 was down** (connection refused on `:3271`, not ours to start), so the checks were moved
to VM/370. TK5 came back later the same day and its pass is the last subsection, *TK5: ISPF 3.4*.
VM/370 has no ISPF and no XEDIT. The field clicked into
is CMS's command line, the unprotected input area at the bottom of the screen (3270 row 22, from 0).
Every run ended at `LOGOFF AT`, so CMSUSER was left logged off. CMSUSER was not held at the start:
every logon saw `LOGON AT`, never `RECONNECTED`.

**The test.** Type `QXERY DISK A` without Enter, click the `X`, type `U`, press Enter. If the click
moved the cursor, the `U` overtypes the `X`, and CMS runs `QUERY DISK A` and answers with its disk
table. If the click did nothing, the `U` goes after the `A`, and CMS is asked `QXERY DISK AU`, which
it refuses. The same keys with no click were run as the control, on the same day.

**1. TUI** (`live-drive.py vmclick`, new). The harness finds `QXERY DISK A` on the screen it rebuilds
from what the TUI drew, and clicks the cell after the `Q`. That cell was terminal row 23, column 2
(1-based), i.e. 3270 (22,1). It sent an SGR press and release, `\x1b[<0;2;23M\x1b[<0;2;23m`. After
the click the TUI put the terminal cursor at row 23, column 2. The run was 17 of 17 steps, and three
replies were judged:

```
TN3270_PASSWORD=CMSUSER python3 packages/tui/scripts/live-drive.py vmclick
PASS QUERY answered by CMS: wanted 'R/W', host answered 'R/W'
PASS control answered: wanted 'nknown', host answered 'nknown'
PASS clicked command answered: wanted 'R/W', host answered 'R/W'
```

The host's screens, from `/tmp/live-vmclick-panels.txt`:

| | screen after Enter |
|---|---|
| control, no click | `QXERY DISK AU`, then `Unknown CP/CMS command` |
| clicked on the `X` | `QUERY DISK A`, the `Label  CUU M  Stat ...` header, `CMS191 191 A   R/W  115 3350  800  19  139-00  65392  65531`, `Ready; T=0.01/0.01 01:45:58` |

A step that matched is not a step that passed. Each step's needle list holds the host's failure
replies too, so a refusal is reported instead of timing out. The new `expect` option then judges
which reply came back, and a wrong one fails the run (exit 1). The new `new` option counts a needle
only when it occurs more often than just before the step's keys went out, so an old reply on the
screen cannot satisfy the step. **Mutation:** with the click replaced by nothing (a copy of the
script, run live), the same run reported `FAIL clicked command answered: wanted 'R/W', host answered
'nknown'` and exited 1, and it still logged off. The transcript and raw capture are
`/tmp/live-vmclick-panels.txt` and `/tmp/live-vmclick-raw.bin`. Both may contain the password.

**2. GUI, under Xvfb** (`:99`, already running). Electron `packages/gui/dist/main.js --no-sandbox
--disable-gpu -insecure -model 3278-2-E 127.0.0.1:3270`. The logon is `live-transfer.py`'s
`vm_logon` keys (`TN3270_GUI_KEYS`, with `wait:` steps, `TN3270_GUI_KEYS_MS=3000`,
`TN3270_GUI_WAIT_MS=45000`). The click is `TN3270_GUI_CLICK`. The command after the click, and the
logoff, are `TN3270_GUI_TRANSFER` `host:` steps, because those run after the click seam and the keys
seam runs before it. The driver was a scratch script, `/tmp/t14/gui-click.py`, not committed. Logs
are `/tmp/t14/gui-{one,control,dbl}.log`.

| run | keys, then click, then `host:` steps | result |
|---|---|---|
| click 1 | logon, `qxery disk a`; `TN3270_GUI_CLICK=22,1,1`; `host:U\|R/W\|nknown\|NKNOWN`, `host:#cp logoff\|LOGOFF AT\|CONNECT=` | `click 1 at (22,1): moved cursor=1761`, then `host U -> saw "R/W"`: CMS ran `QUERY DISK A` |
| control | the same, with no click | `host U -> saw "nknown"`: CMS refused `QXERY DISK AU` |
| double click | logon, `query disk a` and `wait:R/W`, Clear, the same again; `TN3270_GUI_CLICK=2,2,2`; `host:\|Ready;` (an empty Enter, see below), then the logoff | `click 1 at (2,2): moved cursor=162`, `click 2 at (2,2): selected 2,0-2,5`, `primary: 6 chars`, `click: copied=true clipboard="CMS191" primary="CMS191"` |

So the double click copied exactly `CMS191`, the disk label in the host's `QUERY DISK A` output, and
nothing around it. 1761 is 22×80+1 and 162 is 2×80+2.

**My first double click aimed at the wrong row, and the result was still correct.** That run did
one `QUERY DISK A` after the logon's Clear and clicked (3,2), copying the TUI run's layout. The
logon had ended at `Ready;` instead of `MORE...`, so row 3 held `Ready;` and not `CMS191`. The seam
reported `selected 3,0-3,4` and `clipboard="Ready"`: the word, without its `;`, which is x3270's
character-class rule working on a live screen. The final run does a Clear at `Ready;` before the
query. That puts the echo on row 0 whichever way the logon ended, so `CMS191` is on row 2.

**Why the double-click run sends an empty Enter before logging off.** As a precaution, and this run
does not show that it was needed. The driver was written on the belief that the double click left
the cursor at 162, in CMS's protected output, where a `host:` step's typed `#cp logoff` would land.
That belief was wrong: click 1 moved the cursor to 162, but click 2 puts back the cursor click 1
moved from (`resolveClick`'s `state.saved` restore, `frontend/src/click.ts`, and the GUI keeps one
`ClickState` for the session). So after the double click the cursor was wherever it had been before
it. The log does not record that position. The last keys before the clicks were `query disk a`,
Enter, and a wait for `R/W`. No run of this flow logged off without the empty Enter, so nothing was
ever refused. What the log does show: `host:|Ready;` sent Enter alone and reported `saw "Ready;"`,
and the `#cp logoff` after it reached `LOGOFF AT`.

**`TN3270_GUI_CLICK` was used against a live host, against its own comment.** `maybeClick`'s comment
says it prints whatever the clipboard holds, so it "belongs on a replay or a fake host only -- never a
live one". It was acceptable here: the only text the clicks could reach was CMS output from a demo
account, and VM's password field is non-display (the GUI redacts hidden cells on copy). Only
`CMS191` and `Ready` were printed. Do not point it at a live screen that can show anything private.

### TK5: ISPF 3.4

**Run 2026-12-23 by Claude, at the user's request,** on `tk5-clicks` from `main` at `0383b96`
(built with `npm run build`; no product source changed). TK5 (MVS 3.8j) on `127.0.0.1:3271`
(plaintext, `-insecure`), HERC01. Every logon saw `LOGON IN PROGRESS`, never `IKJ56425I ... IN
USE`. Every run ended logged off: the TUI's at TSO's `HERC01 LOGGED OFF` and then VTAM's `Logon`
screen, the GUI's at `host LOGOFF -> saw "Logon"`. That includes the scratch TUI runs that mapped
the panels first, so HERC01 was left logged off. ISPF option 3.4 on TK5 is RFE's DSLIST. Its entry panel has three input fields:
`Command ===>` (3270 row 1), `Data set name prefix ==>` (row 8) and `Volume serial number ==>`
(row 10). **ISPF opens it with the cursor already in the prefix field** (terminal row 9, column
32), so a click there would prove nothing.

**1. TUI** (`live-drive.py tk5click`, new). Every attempt first erases all three fields and
sends Home, which leaves the cursor in the Command field (terminal row 2, column 15, logged). The
erasing is needed: ISPF keeps the last prefix and volume in the profile, and a stale volume made
a scratch run answer `Volume cannot be accessed`. Then `HERC01`, Enter. With no click it goes to
the Command line. The click attempt reopens the panel from the utility menu (`4`), so it starts
from the same fresh panel and the control's message is gone. The harness then finds `Data set
name prefix ==>` on the screen it rebuilds and clicks the field's first input cell, one past the
attribute byte. That was terminal row 9, column 32, i.e. 3270 (8,31), sent as
`\x1b[<0;32;9M\x1b[<0;32;9m`. After the click the TUI put the terminal cursor at row 9, column 32.
The run was 21 of 21 steps:

```
TN3270_PASSWORD=<password> python3 packages/tui/scripts/live-drive.py tk5click
PASS control answered: wanted 'Invalid command', host answered 'Invalid command'
PASS clicked list answered: wanted 'HERC01.', host answered 'HERC01.'
```

| | screen after Enter |
|---|---|
| control, no click | the panel again, titled `Invalid command`: `HERC01` had gone to the Command line |
| clicked on the prefix field | `RFE DSLIST ... Row 1 of 10`, `S DATA-SET-NAME------- VOLUME ...`, `' HERC01.CMDPROC TSO001 ...` through `' HERC01.TEST.LOADLIB`, `**END** TOTALS: 108 TRKS ALLOC` |

The steps judge replies with `vmclick`'s `expect` and `new` options. `HERC01.` is in nothing the
flow types. Two options are new. `cursor` logs where the TUI put the terminal cursor. `abort`
stops the run on `IN USE` rather than typing on into a held userid. **Mutation:** in a copy of the
script with the click replaced by nothing, run live, the cursor stayed at row 2, column 15 after
the "click". The run reported `FAIL clicked list answered: wanted 'HERC01.', host answered
'Invalid command'` and exited 1. The copy was then deleted. Its teardown logged HERC01 off. That
teardown also exposed a harness defect, fixed here. After `HERC01 LOGGED OFF`, VTAM answers the
teardown's last Enter with `INPUT NOT RECOGNIZED` on a fresh screen. The check read only the final
screen, so it reported a real logoff as `logoff NOT confirmed`. It now also accepts `LOGGED OFF` in
what the host sent during the teardown, and the mutation run, repeated, said `CONFIRMED`. The password
did not appear in either capture this time (checked); the files were deleted all the same.

**2. GUI, under Xvfb** (`:99`, already running). Electron `packages/gui/dist/main.js --no-sandbox
--disable-gpu -insecure -model 3278-2-E 127.0.0.1:3271`. The keys are `live-transfer.py`'s
`tso_logon`, then four more Enters, then `3.4`, then the prefix `HERC01` with the volume erased,
ending at `wait:DATA-SET-NAME`. The keys seam has no `drain:`, so the extra Enters stand in for
it. The core's typeahead queues them under the host lock and replays one per unlock, so they
dismiss TSO's variable count of `***` prompts. Any left over land on the ISPF primary menu, where
an Enter with a blank option only redisplays it. The click is `TN3270_GUI_CLICK`. The commands
after it, and the exit, are `TN3270_GUI_TRANSFER` `host:` steps: `=X` (ISPF's jump to its exit,
straight to `READY`) and `LOGOFF`. The driver was a scratch script, `/tmp/tk5click/gui-click.py`,
not committed. The list has `HERC01.TEST.CNTL` on 3270 row 11: its selection field at column 1,
the name in columns 3-18.

| run | click, then `host:` steps | result |
|---|---|---|
| click 1 | `TN3270_GUI_CLICK=11,1,1`; `host:I\|DATA SET NAME: HERC01.TEST.CNTL\|DATA SET INFORMATION\|Invalid command`, two empty Enters, `host:=X\|READY`, `host:LOGOFF\|LOGGED OFF\|Logon` | `click 1 at (11,1): moved cursor=881`, then `host I -> saw "DATA SET NAME: HERC01.TEST.CNTL"`: the `I` went into that row's selection field and RFE showed `RFEINFO`, the data set information, for `HERC01.TEST.CNTL` |
| control | the same, with no click | `host I -> saw "Invalid command"`: the `I` went to the Command line |
| double click | `TN3270_GUI_CLICK=11,11,2` (the `E` of `TEST`); `host:=X\|READY`, then the logoff | `click 1 at (11,11): moved cursor=891`, `click 2 at (11,11): selected 11,10-11,13`, `primary: 4 chars`, `click: copied=true clipboard="TEST" primary="TEST"` |

881 is 11×80+1 and 891 is 11×80+11. **The double click copied one qualifier, `TEST`, and not the
name.** That is x3270's result. In `char_class` (`x3270/select.c:176`, suite3270 4.5), `.` (0x2E)
has its own class 46, while letters and digits share 48. So the word stops at the dots on both
sides. `frontend/src/charClass.ts` has the same table. x3270's `select_word` (`select.c:423`) first
tries `url_char_class`, in which `.` is 48. It keeps that wider word only when the
`SELECT_URL` toggle is on and the text starts `http://` or `https://`. Otherwise `grab_sel`
returns false and the word is taken again with `char_class`, so a dataset name is never treated as
a URL. The `=X` after the double click reached `READY`. That is consistent with click 2 having put
back the cursor click 1 moved, to the Command line where the list leaves it: typed at 891, on
protected text, `=X` would have been refused.

**What the seams printed.** The click seam printed only `TEST` and its sentinels. Nothing on the
3.4 list is private, and TSO's password field did not echo. **The keys seam's closing `keys: sent
...` line spells out the whole key list, and that includes the password as `Shift+` chords.** It
did the same in the VM run. The logs kept, `/tmp/tk5click/gui-{one,control,dbl}.log`, have that
run of chords replaced with `<password keys redacted>`. The unredacted logs were deleted. **Fixed
the same day:** the line now reads `keys: sent N steps`, a count, never the keys.

## Host list (ibm_hosts) against VM/370, TK5 and pubvm.org, from the GUI and the TUI — 2026-12-03

**Run 2026-12-03 by Claude, at the user's request,** on `host-list` at `73a10d6` (built at HEAD), on
the Linux dev box: GUI under Xvfb driven through the `TN3270_GUI_CONNECT` and `TN3270_GUI_KEYS`
seams (`wait:` on the host's own text, `menu:` clicks), TUI over a pty with `live-drive.py`'s screen
parser. VM/370 CE on :3270 and TK5 on :3271 (local Hercules, brought up by the user), pubvm.org:623.
No logon was typed anywhere. Every launch printed `hosts: 6 entries from /tmp/hl/ibm_hosts (0
problems)` (step 9: `(1 problems)`). The driver scripts were scratch, outside the repo.

Each step's wait was chosen so the previous screen could not satisfy it (TK5 → VM → pubvm →
TK5), so a match is the new host's own paint, not a stale screen.

| Step | What happened |
|---|---|
| GUI 1 | No host: dialog `host control input`; typing `tk` with the box ticked showed `connect: tls disabled=true checked=false` and the hint `tk → 127.0.0.1:3271 (no TLS, from ibm_hosts)`; Connect drew TK5 (`The MVS 3.8j`), title `127.0.0.1:3271`, recent `tk`. No `-insecure` anywhere. |
| GUI 2-3 | Positional `tk5` drew TK5 without `-insecure`. After Disconnect, `file-host:3`'s path was `File > hercules > vm2` (hercules at File index 2, after vm and tk5: merged though not adjacent in the file); the pick drew `VM/370 Online` through the `host/port` spelling. |
| GUI 4 | `file-host:4` (`File > pubvm`, index 3) drew `PUBNET System Menu`; Help → About: `Host: pubvm.org:623`, `TLS: on (certificate verified)`, with no TLS flag. |
| GUI 5 | From `vm`, `file-host:5` (`File > hercules > tk5tls`): stderr `Remove L: from tk5tls in ibm_hosts: 127.0.0.1:3271 accepted the connection but never completed a TLS handshake, so it probably does not speak TLS — a Hercules or other vintage system.` |
| GUI 6 | `recent-hosts.json` holds names with the TLS each attempt used (`pubvm` true, the rest false). Recent labels read `vm2 (no TLS)`, `tk (no TLS)`, `pubvm`; each pick reached its host (VM, TK5, pubvm) and moved to the top. |
| GUI 7 | `-noother on`, no host: `host control select (6 options)` (the five primaries and the recent `tk`, which is no primary); choosing `vm` showed the box disabled and the hint, and drew VM; `menu:file-connect` → `NO MENU ITEM "file-connect"`. |
| GUI 8 | `-insecure tk5tls`: refused at startup, `tk5tls: L:127.0.0.1:3271 asks for TLS with the L: prefix, but -insecure disables TLS` (the window then shows the message, as any startup failure). |
| GUI 9 | `broken primary` appended: stderr and the dialog's error line (`connect: dialog notice`) both `ibm_hosts: 1 line skipped (line 8: needs a name, a type and a host)`; `vm` still connected. File restored. |
| TUI 1 | `tk`: TK5 drew, no TLS question. |
| TUI 2 | No host, `Host: vm`: the hint line `vm → 127.0.0.1:3270 (no TLS, from ibm_hosts)`, `Model [3279-2-E]:`, no `TLS [Y/n]:` question; VM drew. |
| TUI 3 | `pubvm`: `PUBNET System Menu` over TLS. |
| TUI 4 | `tk5tls`: `fatal: Remove L: from tk5tls in ibm_hosts: …`, exit 1 after the 10 s handshake deadline. |

**Step 10, on the user's Mac, 2026-12-03:** the unsigned `gui-macos-latest` `.dmg` from CI run
47184374847 (`6323198`), installed to /Applications, with the live-pass file copied to
`~/Library/Application Support/TN3270/ibm_hosts` and launched from Finder with no flags. The user:
"everything works as expected" -- the Connect dialog's suggestions (the primaries, not the alias
`tk`; the one thing the Linux seams could not read), the `pubvm` hint and disabled TLS box, the
`PUBNET System Menu`, the File menu (after the app menu) listing `vm`, `tk5`, `hercules ▸` and
`pubvm` before Connect…, Recent and Disconnect, and `-noother on`. About (TN3270 → About TN3270; macOS has no Help menu, which the recipe first got
wrong) showed `TLS: on (certificate verified)` while connected to `pubvm` (the user, 2026-12-03). The
store probe's default-location checks passed on MAS and MSIX in the same CI run (`ok mac-sandbox`
5 of 5, `ok win-msix` 3 of 3).

**Setup.**
- **Hosts.** The local Hercules runs VM/370 CE on :3270 and TK5 on :3271. `pubvm.org` port 623 is real
  TLS whose chain verifies against the system store.
- **Type no logon anywhere.** That avoids the reconnect trap. A held TSO userid needs `/c u=<userid>` at the TK5 console.
- **pubvm.org's guest userids** are in its banner and are not written here.

```sh
mkdir -p /tmp/hl && cat > /tmp/hl/ibm_hosts <<'EOF'
# tn3270 host-list live pass
vm              primary  127.0.0.1:3270
tk5             primary  127.0.0.1:3271
tk              alias    127.0.0.1:3271
hercules>vm2    primary  127.0.0.1/3270
pubvm           primary  L:pubvm.org:623
hercules>tk5tls primary  L:127.0.0.1:3271
EOF
npm run build
G="./node_modules/.bin/electron packages/gui/dist/main.js --user-data-dir=/tmp/hl/ud -hostsfile /tmp/hl/ibm_hosts"
T="node packages/tui/dist/main.js -hostsfile /tmp/hl/ibm_hosts"
```

**The GUI.** Every step uses the same `--user-data-dir`, so Recent carries from step to step.

1. `$G`, with no host.
   - The Connect dialog's host field suggests `vm`, `tk5`, `vm2`, `pubvm` and `tk5tls`: the primaries. The alias `tk` is not suggested.
   - Tick TLS and type `tk`. A hint line appears under the field, and the TLS box shows unticked and disabled.
   - Connect: TK5's logon screen (`Logon ===>`), with no `-insecure` anywhere.
2. File → Disconnect. File lists `vm`, `tk5`, `hercules ▸` and `pubvm`, then a separator, Connect…, Recent and Disconnect. `hercules ▸` holds `vm2` and `tk5tls`, although they are not adjacent in the file.
3. File → hercules → vm2: VM's `VM/370 Online` logo. The entry uses the `host/port` spelling.
4. Disconnect, then File → pubvm: pubvm.org's logon screen. Help → About (on macOS: TN3270 → About TN3270) shows `TLS: on (certificate verified)`, with no TLS flag given.
5. Disconnect, then File → hercules → tk5tls: the message leads with `Remove L: from tk5tls in ibm_hosts:`.
6. File → Recent shows `pubvm`, `vm2` and `tk`: names, newest first, with ` (no TLS)` on `vm2` and `tk`. Pick `tk`: TK5 again.
7. Quit, then `$G -noother on`. The dialog's host is a drop-down of the same items, and File has no Connect…. Choose `vm`: VM.
8. Quit, then `$G -insecure tk5tls`: refused at startup, as `-insecure L:host` is. Then `$G tk5`: TK5, without `-insecure`.
9. `echo 'broken primary' >> /tmp/hl/ibm_hosts; $G`: the dialog's error line shows the `ibm_hosts:` summary naming line 8. Remove the line afterwards.
10. On the Mac, with the `.dmg` build installed (not the Mac App Store build, whose default file is inside its container):
    - copy the file to `~/Library/Application Support/TN3270/ibm_hosts`;
    - launch with no flags. The File menu, the connection menu after the app menu, lists the entries.

**The TUI.** `Ctrl-]` quits each run.

1. `$T tk`: TK5's logon screen, with no `-insecure`.
2. `$T`, then `Host: vm`: no `TLS [Y/n]:` question, and VM's logo.
3. `$T pubvm`: pubvm.org over TLS.
4. `$T tk5tls`: the failure leads with `Remove L: from tk5tls in ibm_hosts:`.

**Record:**
- the date, the commit and the machine;
- for each step, what drew (the screen's identifying text) or the exact message;
- anything that differed.

## Host list (ibm_hosts) in the GUI, under Xvfb with throwaway servers — 2026-12-03

**15b host list, witnessed without a host.** Spec
`docs/superpowers/specs/2026-12-02-host-list-design.md`, plan
`docs/superpowers/plans/2026-12-02-host-list.md`, branch `host-list` at `edf81ea`.

**The run.** `node packages/gui/scripts/connect.mjs`, which is in CI's harness loop (this branch's
cases have not yet run there), scored **23/23**: the 13 earlier cases (*File → Connect… from a running window, under Xvfb — 2026-11-30*) and ten new ones.
- **Re-run after finding tls-1's fix (2026-12-03): 25/25.** Two more cases: after a plaintext entry (positional, and picked from the File menu) the running Connect dialog's TLS box is enabled and ticked, and a typed non-entry host pressed with the box as shown sends a ClientHello. With `DialogInit.tls` read from `tlsChoice` again, both fail.
- **Re-run after findings T2 and T3 (2026-12-03): 30/30.** Five more cases.
  - **T2, three cases:** an `L:` entry `sec` at a server that never answers TLS, reached from a
    command-line launch's File-menu entry, File → Recent, and the running Connect dialog. Each
    failure leads with `Remove L: from sec in ibm_hosts` and says neither `Untick TLS` nor
    `-insecure`. The menu picks end their keys with a `wait:` for text no screen paints, because
    the keys seam quits after its last step, before the 10 s handshake deadline. With
    `runningConnector`'s remedy hard-coded to `'dialog'`, all three fail on `Untick TLS in the
    Connect dialog`; hard-coded to `'flag'`, all three fail on `use -insecure`. Every other case
    passes under both.
  - **T3, two cases:** the startup dialog and the running dialog each submit an entry with a
    login string, and stderr carries the notice exactly once. Deleting either dialog's
    `noticeLogin` call fails its own case and only that one. A doubled call passes, because
    `noticeLogin` dedupes per entry; the File-menu case's second pick is what pins that.
  - **The suite** at this commit: 4835 tests passed and 1 skipped, in 185 files, with build and
    typecheck clean.
- **Setup.** Each new case writes an `ibm_hosts` into its own throwaway `--user-data-dir`. The oracle is throwaway `startServer` listeners from `scripts/smoke-lib.mjs`.
- **Plaintext** is proven by `IAC WILL TERMINAL-TYPE` coming back with no ClientHello.
- **TLS** is proven by the client's first bytes being a TLS record header, `16 03` (`sawClientHello`,
  pinned in `connect-harness-flags.test.ts`). No TLS server or key is involved, and the handshake
  never completes. So a TLS case proves the client chose TLS, not that a TLS session works: the
  live pass's `pubvm` entry is what shows that.
- **Every case asserts main's seam line:** `hosts: N entries from PATH (M problems)`, `hosts: none
  (PATH)` or `hosts: error (PATH)` (spec item 17).

The ten new cases, as the run printed them:

- `ok       ibm_hosts: a plaintext and an L: File-menu entry each reach their server as themselves`
- `ok       ibm_hosts: a nested entry under a repeated, non-contiguous parent`
- `ok       ibm_hosts: an alias typed in the dialog takes the ENTRY's TLS, not the box's (item 8)`
- `ok       ibm_hosts: a saved cafile does not stop a plaintext entry (item 8)`
- `ok       ibm_hosts: -noother hides Connect... and makes the host a select; with nothing listed it does nothing (item 14)`
- `ok       ibm_hosts: an unreadable -hostsfile is reported, on the dialog and on stderr, and the app goes on (items 5, 16)`
- `ok       ibm_hosts: the bad-lines summary names the first, and the good lines still work (item 1.2)`
- `ok       ibm_hosts: a login string is reported once per entry, and the connect proceeds (item 15)`
- `ok       ibm_hosts: a recent stored without TLS whose name is now an L: entry is labeled and connected as TLS (item 12)`
- `ok       ibm_hosts: an L: entry at a plaintext server leads with "Remove L: from" (item 9)`

They cover, in the spec's order:
1. a plaintext and an `L:` File-menu entry, each reaching its own server;
2. a nested entry under a repeated, non-contiguous parent;
3. an alias typed in the dialog with the seam's TLS contradicting the entry, where the entry wins
   (item 8);
4. a saved `cafile` with a plaintext entry, which connects plaintext;
5. `-noother`. The case checks four things:
   - Connect… is hidden;
   - the select's option count;
   - a connect through the select;
   - Connect… is shown until the first connect when nothing is listed yet.
6. an unreadable `-hostsfile`, at a launch with no host (`connect: dialog notice`) and with one
   (stderr);
7. the bad-lines summary;
8. the login-actions notice;
9. a recent stored `tls:false` whose name is now an `L:` entry, labeled as TLS and connecting TLS;
10. an `L:` entry at a plaintext server, whose failure leads with `Remove L: from`.

**The suite:** 4779 tests passed and 1 skipped, in 185 files, with build and typecheck clean.

**Not witnessed here:**
- a real host, and a TLS handshake completing;
- the macOS File menu;
- the TUI, which has unit tests only: `pty-smoke.py --prompt`'s hosts are `127.0.0.1:<port>`, never
  a bare name;
- reading the default file in a packaged, sandboxed build. The store probe's checks for that are
  written for CI's package workflow (`edf81ea`, plan Task 12) but not yet run: the branch has not
  been pushed;
- the review fixes with no harness case, which have unit tests only: names no lookup reaches
  (`lu@mvs`, a trailing VT/FF/CR) reported and not listed, and the C `isspace` trim on every
  path (`ea39350`, `3a69dbd`); `-hostsfile`'s `var_subst` scan and `absoluteForSave` (`29bca27`,
  `dcb1721`).

**Owed:** the live pass in the section above.

## Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01

**15b B3, witnessed without a host** (display only, so the gate is Xvfb, as for B2 Part 2b).
Spec `docs/superpowers/specs/2026-11-30-other-fonts-design.md` with its amendment of 2026-12-01,
plan `docs/superpowers/plans/2026-12-01-other-fonts.md`, branch `other-fonts`. `node
packages/gui/scripts/font-ladder.mjs` (in CI's harness loop) replays `synthetic-ispf-like.trace`
(24x80 plus the OIA row: an 80x25-cell draw list, 720x350 in `3270` at 1x) on the harnesses'
1280x1024 Xvfb screen, with a throwaway `--user-data-dir` per launch, and drives the View menu
through the keys seam's `menu:ID` steps (`view-bigger`, `view-smaller`, `view-fit`,
`font:<name>`). Under a seam a View command now logs `view: font=<name> scale=<N>
content=<W>x<H>` (it was `view: scale=N content=WxH`, recorded below on 2026-11-27).

- **The ladder on this screen**, worked by hand from the BDF cells and pinned by
  `fontLadder.test.ts`: eight steps, `3270gt8`@1 5x8, `3270-12`@1 7x12, `3270`@1 9x14,
  `3270gt16`@1 9x16, `3270gt8`@2 10x16, `3270-20`@1 10x20, `3270gt24`@1 14x24, `3270gt8`@3
  15x24. `3270-12`@2 is 14x24 too and gives way to `3270gt24`@1, the lower scale. `3270gt32`@1
  is 1440 wide and is not on it. So from the default `3270`@1, **Bigger is a font switch at the
  very first step** (`3270gt16`, 720x400), and the next Bigger changes the font and the scale
  together (`3270gt8`@2, 800x400).
- **What the harness drove** (from `font-ladder.mjs`'s `CASES`; each launch is a fresh window
  in `3270`@1). The ladder case's keys are `menu:view-bigger` six times, `menu:view-smaller` eight
  times, then `menu:view-fit`, `menu:font:3270gt16`, `menu:font:3270-20`, `menu:view-bigger` and
  `menu:font:3270`. Its `view:` lines, in order:

  ```
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270gt8 scale=3 content=1200x600
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270 scale=1 content=720x350
  view: font=3270-12 scale=1 content=560x300
  view: font=3270gt8 scale=1 content=400x200
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270 scale=1 content=720x350
  ```

  The sixth Bigger and the eighth Smaller log `keys: clicked menu view-bigger (DISABLED)` and
  `... view-smaller (DISABLED)` with no `view:` line: at either end there is no step. The harness
  asserts the whole `view:`/`keys:` transcript line for line, so a step that kept the old font
  fails even when its size is right (`3270-12`@2 is also 1120x600). The three shot cases are one
  Bigger (`view: font=3270gt16 scale=1 content=720x400`), one Font `3270-20` (`view:
  font=3270-20 scale=1 content=800x500`), and one Font `3270gt24` on
  `synthetic-apl-glyphs.trace` (`view: font=3270gt24 scale=1 content=1120x600`). Each is
  photographed after the switch and hash-equal to Task 12's golden of that font drawn from
  startup (`synthetic-ispf-font-3270gt16`, `synthetic-ispf-font-3270-20`,
  `synthetic-apl-font-3270gt24`): the tint cache and the fresh frame both followed the switch.
  Result: `4/4` on `dist/` and on the bundle; `5/5` since the refusal case below was added.
- **APL after a switch, through Graphic Escape cells.** The APL trace writes alpha, rho, iota,
  omega, epsilon and quad behind `GE` orders inside a GE box (row 4, addresses 243-248; CG 314
  313 285 464 284 312). `3270gt24` has none of those six codes, so they are the bake's stretched
  fill from `3270`. A GE cell reaches them only because core marks it (`Cell.ge`) and the draw list
  draws it at CG `0x100 | ebc2cg0[byte]`, as x3270's `apl_display_char` does
  (x3270/screen.c:1442-1446). Before B3 the same screen drew `^` for alpha and cp037's `E`, `s`,
  `N`, `e`, `D` and `M` for the box. With that page-1 branch deleted (control 5 below), only this
  case fails, with its transcript and size still right: the window was correct and the glyphs
  were page 0's.
- **Fit keeps the font**: after Smaller reaches `3270gt8`@1, Fit gives `3270gt8`@2 (800x400),
  that font's own Fit, not `3270`'s. View → Font draws the chosen font at its Fit, and Bigger
  from a font the menu chose steps from that font (`3270-20` to `3270gt24`).
- **Controls** (Task 13 Step 11, each a mutation of the built tree, run on `dist/` and restored):
  - Task 5's `tints.reset();` removed: `1/4`; the three shot cases fail, each with one line,
    `pixels differ from synthetic-ispf-font-3270gt16: golden 9d279ee7d6595485, actual 8c98dad26ac4e815; ...` (and
    `synthetic-ispf-font-3270-20`, `synthetic-apl-font-3270gt24`), with transcripts and sizes
    matching. Only the ladder case, which takes no shot, passes;
  - Task 9's `send();` after the new atlas removed: `0/4`; the ladder case's first problem is
    `line 1 of 37: wanted "view: font=3270gt16 scale=1 content=720x400", got "view: font=3270gt16 scale=1 content=720x350"`,
    and each shot case's is its own line 1 with `content=720x350` (the APL case's
    `line 1 of 3: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270gt24 scale=1 content=720x350"`);
  - the ladder's collision rule reversed: `3/4`; only the ladder case fails,
    `line 7 of 37: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270-12 scale=2 content=1120x600"`;
  - a golden removed: `3/4`; `no golden synthetic-ispf-font-3270-20.{png,sha256} in packages/gui/test/golden: ...`,
    and the harness wrote none;
  - Task 10b's page-1 draw deleted (`glyphFor`'s GE branch): `3/4`; only the APL case fails,
    `pixels differ from synthetic-apl-font-3270gt24: golden ff35aa5591c1c9dc, actual 8fba0399f58e4f00; ...`, with
    its transcript and its `shot: ... 1120x600` matching.
  (These five controls were run with the four cases above; the fifth case came later.)
- **Spec item 10's refusal rule, a fifth case, added after the final review (2026-12-01).** Keys
  `menu:font:3270-20`, `menu:view-snap`, `menu:about`, `menu:save-options`, `menu:view-bigger`,
  `menu:font:3270gt16`, `menu:view-snap`, on `synthetic-ispf-like.trace`. Save Changed Options'
  notice goes through `fail` like any error, so it is the message; it is written to the launch's
  throwaway userData. The compared transcript (`view:`, `view-refused:`, `keys:` and `prefs:` lines):

  ```
  view: font=3270-20 scale=1 content=800x500
  keys: clicked menu font:3270-20 checked=true
  view: font=3270-20 scale=1 content=800x500
  keys: clicked menu view-snap
  keys: clicked menu about
  prefs: saved 3 settings to /tmp/tn3270-font-ladder-oupxYr/preferences.json
  keys: clicked menu save-options
  view-refused: a message is shown
  keys: clicked menu view-bigger
  view-refused: a message is shown
  keys: clicked menu font:3270gt16 checked=false (font:3270-20 checked)
  view-refused: a message is shown
  keys: clicked menu view-snap
  ```

  The keys seam now names the checked radio beside a radio left unchecked, so the last Font line
  says the check went back to the font still drawn. The case also reads About's `  Font:` line
  (`..., 3270-20 (built in)`) from the About window's DOM and `preferences.json`'s `efont`
  (`3270-20`) before the userData is removed. Controls, each a mutation of `main.ts`, built, run on
  `dist/` and restored: `applyView`'s `if (messageUp)` branch deleted, `4/5`, only this case,
  `line 8 of 14: wanted "view-refused: a message is shown", got "view: font=3270gt24 scale=1 content=1120x600"`;
  Save given `args.efont ?? DEFAULT_FONT` for `chosenFont`, `4/5`, `preferences.json has
  efont=undefined, wanted "3270-20"`; About given `args.efont ?? DEFAULT_FONT`, `4/5`, `no stdout
  line matches /^ {2}Font: .+, 3270-20 \(built in\)$/m`; Snap given `DEFAULT_FONT` for the font
  drawn, `4/5`, `line 3 of 14: wanted "view: font=3270-20 scale=1 content=800x500", got "view:
  font=3270 scale=1 content=720x350"`. **Not driven:** a resize by hand while the message is up.
  The renderer now repaints the message, re-wrapped, on a resize (it used to paint the screen over
  it and leave `errored` set), but the keys seam has no resize step and `TN3270_GUI_SIZE` applies
  only with `TN3270_GUI_URL`. Owed on a desktop: put a message up (Save Changed Options), drag the
  window, and see the message stay. **WITNESSED on the user's desktop, 2026-12-02:** "Resize works
  well, even with a message up." 
- **Owed, not witnessed** (a real desktop, Linux and macOS, by the user):
  - ~~the View → Font submenu drawn, with exactly one radio checked after each choice~~
    **WITNESSED on the user's desktop, 2026-12-02** ("Menu is fine"). Not separately reported:
    the chords below;
  - ~~the chords `Ctrl-=` and `Ctrl--` crossing a font boundary (`sendInputEvent` cannot trigger
    accelerators, as on 2026-11-27)~~ **WITNESSED on the user's desktop, 2026-12-02:** `Ctrl-=`
    and `Ctrl--` up and down the whole ladder "worked fine, although obviously some sizes are
    better than others";
  - **Retina: WITNESSED on the user's Mac, 2026-12-02.** Nothing blurry at any step; the steps that
    double or triple a smaller font look blocky, as designed, and the steps that draw a font at its
    own size look best. (Which fonts and steps were looked at was not itemised.) The owed wording was:
    **Retina** (device pixel ratio 2): every font sharp at every step, with no smearing from a
    fractional backing scale;
  - **APL by eye: WITNESSED on the user's desktop, 2026-12-02,** from `synthetic-apl-glyphs.trace`:
    "APL looks fine. I mean, the glyphs are ugly and kind of unreadable at scaled sizes, but it's
    fine when it's at a good resolution." So GE reaches page 1 in every font; the stretched fill
    (spec Decision 2) is legible only at the larger steps. A later improvement, NOT part of B3:
    APL glyphs drawn for each font rather than stretched from `3270`. Recipe, from the root of a
    checkout after `npm ci && npm run build`, ON ONE LINE (a pasted line break splits the
    environment variable from the command; that broke the first attempt):
    `TN3270_GUI_REPLAY=packages/fixtures/traces/synthetic-apl-glyphs.trace ./node_modules/.bin/electron packages/gui/dist/main.js -insecure -model 3279-2-E 127.0.0.1:1`
    (the host is a placeholder; a replay dials nothing), then View → Font through all seven: a
    line-drawn box holding `⍺⍴⍳⍵∊⎕`, never solid boxes, stipples or `^·¥©£°`. Only `3270`, `3270gt16` and `3270gt24` have APL goldens; `3270gt8`'s 5x8 APL
    is rough by design (spec Decision 2);
  - **a REAL host screen with GE characters.** Every GE witness here is the synthetic trace. No
    screen known on VM/370 or TK5 sends a GE order: 10b counted 0 GE and 0 RA-with-GE in all four
    committed traces, three of them from the hosts (`vm370-logon-logoff` and `mvs-tk5-vtam-logon`,
    live captures, and `mvs-tk5-tso-ispf`, derived from one: VM logon to CMS, VTAM, TSO and ISPF).
    Candidates are an APL interpreter, if either host has one installed, a panel that draws boxes
    with GE line-drawing characters, and the GDDM-licensed host's panels. Find one first, from the
    CLI with `Trace(on)` and `TraceText`: the decoded `=` notes name each one as `GE(0x..)` or
    `RA(->N,GE 0x..)` (`core/src/stream/parse.ts`). On such a screen, look for: the APL or box
    glyph where B3's predecessor drew the cp037 character with the same byte (`b0` alpha was
    `^`, `c5` corner `E`, `a2` bar `s`); the same character in the TUI and in a copy (Unicode,
    `⍺`, `┌`, `─`; a byte with no Unicode equivalent copies as a space); a stipple (the font's
    default character, 514) for a GE byte outside CP310's assigned set; and, in an input field
    that holds GE characters, Enter sending each behind `08` in the trace's `>` record, with an
    erased GE character (Erase EOF keeps the mark) sent as nothing. If no host has one, record
    that here, and the synthetic trace stays the only witness;
  - a font switch during a LIVE session against VM/370 or TK5, with the connection kept (the
    harness replays a trace, so no run here could show a connection surviving a switch);
  - the gateway's `-efont` by eye in a desktop browser (`browser-shot.mjs` compares pixels under
    Xvfb only);
  - scale 5 and above: still no witness (2026-11-27), and `capturePage` returns 0x0 there under
    Xvfb.

## Other fonts: the per-font goldens on the 1280x1024 screen, under Xvfb — 2026-12-01

**15b B3, Task 12's measurements**, made at `37b3d22` on a throwaway copy of the tree whose
`canvas/dist/atlas.{bin,json}` were re-baked from each x3270 BDF, under a private Xvfb with no
window manager, as the harness and CI's `xvfb-run` have. The raw-bitmap sha256 is truncated to 16
hex digits.

| screen | argv | capture | raw-bitmap sha256 (16) |
|---|---|---|---|
| 1280x1024 | `3270gt32` atlas, `-scale 1` | 1440x800 | `92e29fb77ca63997` |
| 1440x900, 1600x900, 1600x1000 | same | 1440x800 | `92e29fb77ca63997` |
| 1280x1024 | `3270` (real dist), Fit | 720x350 | `0e327b1504bc1f6f` (= the committed golden) |
| 1600x900, 1680x1050 | same | 720x350 | `0e327b1504bc1f6f` |
| 1920x1080, 1920x1200, 2560x1600 | same | **1440x700** | `413be2127f6fa47e` |

- **A window wider than the screen is captured whole and byte-identical**, so `3270gt32` at 1x
  needs no larger screen, and `xvfb.mjs` and CI keep 1280x1024. From 1920 wide up, Fit draws the
  existing goldens at 2x, so a larger screen would have changed them.
- **The 1500-byte blank floor was wrong both ways at the new sizes.** A renderer that throws on
  load captured 723 bytes at 400x200 and 5,210 bytes at 1440x800. The real `3270gt8` screen is
  1,114 bytes and the real `3270gt32` screen is 6,335. Both blank captures decode to 1 color,
  and the real screens to 3-5. `shot.mjs` and `browser-shot.mjs` now call fewer than 2 colors
  blank, and each case states the capture size it must produce (`drew WxH, the case expects WxH`).
- **Saved preferences reached the goldens.** A `preferences.json` of `{"scheme":"green"}` in the
  `--user-data-dir` turned the default case's hash into the green golden's (`f1d7850620cbfcd1`).
  Each `shot.mjs` run now gets a fresh private profile.
- **Result:** `shot.mjs` **12/12 goldens matched** on `dist/` and on the bundled app. The cases
  are the default and `green` schemes, `synthetic-ispf-font-<name>` for each of the seven fonts
  at 1x (720x350, 400x200, 560x300, 720x400, 800x500, 1120x600, 1440x800), and three replays of
  `synthetic-apl-glyphs.trace`: `synthetic-apl-font-3270` (720x350, the native APL),
  `synthetic-apl-font-3270gt16` (720x400, APL copied exactly onto the baseline) and
  `synthetic-apl-font-3270gt24` (1120x600, APL stretched from `3270`). `browser-shot.mjs`
  **2/2**: the plain screen, and a gateway started with `-efont 3270-20` against
  `synthetic-ispf-font-3270-20`.
- **The APL goldens are checked pixel by pixel, not only by hash**, because a hash accepts
  whatever the first run drew. `goldens.test.ts` (*the APL goldens draw GE cells from page 1,
  filled from 3270 where the font lacks APL*) reads three cells of row 4 from each APL golden and
  compares their ink with the BDFs: a plain space is blank; GE `85` is the font's own
  `apl_midvbar` (CG 388, which every font has); GE `b0` is `3270`'s `apl_alpha` (CG 314) in
  `3270`, and `fillGlyph` of it in `3270gt16` and `3270gt24`, which lack it. So the goldens show
  GE cells drawn from page 1 and the fill rule's two halves, computed apart from the renderer.

## File → Connect… against VM/370 and TK5, from the GUI — 2026-11-30

**The 15b C host gate**, branch `connect-running` at `cbba56f`, against the user's local Hercules
(VM/370 Community Edition on :3270, TK5 on :3271), under Xvfb with the keys and connect seams and a
throwaway `--user-data-dir` shared by the three runs. No logon was typed (the reconnect trap).

1. **VM, then TK5 through the running dialog, with a TLS mistake on the way.** `-insecure
   127.0.0.1:3270`; keys `wait:VM/370|CP READ,menu:file-connect,menu:file-disconnect,menu:file-connect`;
   connect forms TK5 with TLS ticked, then unticked. Logged: `recent: 127.0.0.1:3270`; Connect…
   while connected `(DISABLED)`; Disconnect; the running dialog; the TLS press answered AT ONCE
   with `Untick TLS in the Connect dialog: 127.0.0.1:3271 answered with something that is not TLS`
   (the dialog's wording on a COMMAND-LINE launch, the review fix); the plaintext press recorded
   `127.0.0.1:3271` and closed the dialog. File: TK5, then VM.
2. **Recent from a relaunch.** `-insecure 127.0.0.1:1` (refused); keys
   `menu:file-recent:0,wait:Logon|LOGON`: TK5's logon screen drew (`Logon ===>`, `RUNNING TK5`,
   screenshot checked by eye).
3. **The other way.** `-insecure 127.0.0.1:3271`; keys `wait:Logon|LOGON,menu:file-disconnect,
   menu:file-recent:1,wait:VM/370|CP READ`: the rebuilt menu's second entry was VM, which drew its
   `VM/370 Online` logo (`RUNNING VM370CE`); the file became VM, then TK5.

Not driven live: a cancel against a real host (both answer at once, so there is nothing to
cancel; the blackhole cases above cover it).

**Then on macOS, by the user, 2026-11-30**, from the pushed branch at `5ac8b06`: everything works:
the File menu after the app menu, the enabling rule, the running dialog's Cancel, the host
suggestions and Recent. Escape closes the Connect dialog (with the suggestion list open too).

## File → Connect… from a running window, under Xvfb — 2026-11-30

**15b C** (spec `docs/superpowers/specs/2026-11-30-connect-from-running-window-design.md`), branch
`connect-running`. `node packages/gui/scripts/connect.mjs` gained six cases, **13/13** with the
seven startup-dialog cases (12/12 before the review fixes; the sixth is the review's). Each launch has its own throwaway `--user-data-dir`. The servers are
plain TCP listeners from `smoke-lib.mjs` that open with `IAC DO TERMINAL-TYPE`. The keys seam's
`menu:ID` steps click File's items, and the step now logs `(DISABLED)` when the item was disabled,
since `MenuItem.click()` runs a disabled item's handler anyway. The connect seam types into the
first running dialog of a command-line launch.

- **Disconnect, then Connect… to another host.** `menu:file-connect` while connected logged
  `(DISABLED)` and opened nothing. Disconnect was enabled; Connect… after it opened the running
  dialog, which connected to B (plaintext, `IAC WILL TERMINAL-TYPE` back) and closed.
  `recent-hosts.json` held B then A.
- **Cancel during an attempt.** A form to `10.255.255.1:3270` (no answer here, no RST, no ICMP)
  with `cancelAfterMs: 1500`: the dialog closed 28 ms after Cancel, stderr said `connection attempt
  canceled`, and the blackhole was not recorded.
- **Recent from a relaunch.** A run that connected to A, then a relaunch with the same userData at
  a refused port: `menu:file-recent:0` was enabled and connected to A again.
- **Disconnect cancels a Recent attempt.** A recent file written by hand with the blackhole: Recent,
  then Disconnect 1.5 s later (enabled while connecting), ended the attempt as canceled, not by
  the 30 s deadline; Connect… was enabled again after it.
- **`--terminal-type IBM-3278-2`** (no Model menu): File → Disconnect worked, and the running
  dialog connected to a second host. **And during a Recent attempt** (the review's finding: that
  mode emits no `geometry`, so Disconnect stayed disabled for the attempt): enabled, and it
  canceled. **Its control:** with `connecting` dropped from the File menu's refresh events, 12/13,
  failing exactly `Disconnect during the attempt was ENABLED` in that case.
- **The control:** with `this.attemptAbort?.abort()` removed from core's `disconnect()`, the
  harness scored 10/12, failing exactly the two cancel cases.
- **Not witnessed here:** canceling a COMMAND-LINE launch's own first attempt (the keys seam runs
  only after it settles; the same `disconnect()` path as the Recent case); the datalist's
  suggestions drawn and picked; the macOS File menu; a live host. **Owed: the host gate**
  (VM/370 and TK5 when Hercules is up), and a desktop look by the user.

## The action funnel's guard, under Xvfb — 2026-11-27

Branch `action-funnel`. `keys.mjs` passed with the guard (25 chords, 23 actions). Then, with the
`requestCopy` arm REMOVED so a kind that `applyAction` throws on reached it, keys
`Ctrl+B,kbd:Ctrl+Shift+C,Ctrl+A` on the replayed VM trace logged
`action dropped: requestCopy: applyAction does not handle requestCopy: …`, followed by
`action: {"kind":"attn"}`: the process stayed alive. **The control**, with the arm removed and
the guard removed too, logged `requestCopy` and then nothing at all until `timeout -s KILL 45`
killed it (rc 137): the 2026-10-27 freeze, reproduced.

## About's Model line after a menu change, under Xvfb — 2026-11-27

Branch `about-model`. Replayed `vm370-logon-logoff.trace` with `-model 3279-2-E`, keys
`menu:about,menu:model-disconnect,menu:model:3278-4-E,menu:colormode:3279`. Under a seam, About now
logs its `Model:` line when it changes: `3279-2-E`, then `3278-4-E`, then `3279-4-E`. **The control
run**, with main reading argv's model again, logged only `3279-2-E`: the stale line reproduced.

## The View menu's scale and Appearance, under Xvfb with a replayed trace — 2026-11-27

**15b B2 Part 2b, witnessed without a host** (display only, so the spec's gate is Xvfb). Branch
`view-menu`. `TN3270_GUI_REPLAY` of `vm370-logon-logoff.trace` (a 720x350 draw list), driven by the
keys seam's `menu:ID` steps, on a **3840x2160** Xvfb screen: at the recipe's 1280x1024 every scale is
1 and nothing is shown. A View command logs `view: scale=N content=WxH`.

- **Fit is 4** (80% is 3072x1728). Smaller went 3, 2, 1, then stayed at 1. Bigger went 2, 3, 4, 5,
  then stayed at 5. Fit returned to 4. Content was exactly 720x350 times the scale at every step.
- **Bigger's bound is the full work area.** At 5 the content is 3600x1750 on a 3840x2160 screen,
  which fits. Xvfb has no window manager, so a desktop's frame and menu bar are not measured here.
- **Appearance:** `menu:appearance-dark`, `-light` and `-system` each logged `appearance: X` and
  `checked=true`. **No screenshot of a themed window was taken**, so the visible change is owed.
- **Save:** Bigger, Dark, Save Changed Options logged `saved 2 settings` and wrote
  `{"scale":5,"appearance":"dark"}`.
- **Capture fails at scale 5 and above, and that is NOT new.** `capturePage` returned 0x0 for every
  3600x1750 or larger window. That held for `-scale 5` and `-scale 6` on a 5120x2880 screen, and for
  **plain Fit** on that screen, which picks 5 with no View command involved. Scale 4 (2880x1400)
  captures fine. So the relaunch from the saved file and the `-scale 5` run could not be compared
  by image. Whether such a window draws, as opposed to whether it captures, is owed to a desktop.
- **Owed, not witnessed:** the chords Ctrl-=, Ctrl-- and Ctrl-0 (`sendInputEvent` cannot trigger
  accelerators, and `xdotool` is not installed); **Snap Window after a resize by hand** (no seam
  resizes a session window); Appearance's visible effect; scale 5 and above drawing.
- **Then on a real desktop, by the user, 2026-11-27:** the three chords work; Snap Window after a
  resize by hand works; Light and Dark change the GUI's windows. **Scale 5 and above has NO
  witness**: the user's display is too small to reach it. Not a merge blocker (the user's call).
- **Mutation:** 12 of 12 killed (stepScale's two clamps, targetScale's two branches, the max bound,
  both enabled states, the appearance check, the two save rules, `-scale 0`, the missing key).

## Color mode and IBM-3279-N, against TK5 and VM/370 — 2026-11-24

**15b B2 Part 1's merge gate, passed.** Branch `color-mode`. CLI with `Trace(on)` and `TraceText`.

| host | flags | advertised (trace) | result |
|---|---|---|---|
| TK5 `:3271` | `--terminal-type IBM-3278-2` (the control) | `IBM-3278-2` | `IKT00405I` (refused, as recorded on 2026-08-17) |
| TK5 | default (new code) | `IBM-3279-2-E` | `IKJ56700A ENTER USERID` |
| TK5 | `-model 3278-2-E` | `IBM-3278-2-E` | `IKJ56700A`, plus the once-per-run notice |
| TK5 | `-mono` | `IBM-3278-2-E` | `IKJ56700A` |
| VM/370 `:3270` | default | `IBM-3279-2-E` | logon, `IPL CMS`, `Ready;`, `LOGOFF` |

The TK5 recipe: Enter to dismiss the all-protected greeting, then `tso`. **The GUI in mono:**
`-model 3278-2-E` against VM drew `CP READ   VM370CE` in green, where color draws it blue, and its
title read `127.0.0.1:3270 — TN3270 3278-2-E`.

## The Options menu, under Xvfb with replayed host traces — 2026-11-25

**15b B2 Part 2a, witnessed without a host.** Branch `options-menu`. No Hercules was installed on
this pod (VM/370 and TK5 both absent), so the GUI was driven under Xvfb with `TN3270_GUI_REPLAY`
of the recorded `vm370-logon-logoff.trace` and `mvs-tk5-tso-ispf.trace`, through the keys seam's
`menu:ID` step, which now logs a checkbox's or radio's `checked` after the click.

- **Checkboxes have no radio quirk** (Electron 44): two clicks on Highlight Bold logged
  `checked=true` then `checked=false`, likewise Fixed Cursor Color; the double-toggled screenshot
  was byte-identical to the untouched one.
- **Highlight Bold** on the ISPF trace's last screen changed the image: the white `Terminal` label
  and the red intensified art gained the overstrike. **`-mono`** drew everything green with the
  same intensified text still bold. On the VM trace's last screen (LOGOFF, no intensified field)
  the image did not change, as it should not.
- **Fixed Cursor Color:** the cursor bar's pixels were `(36,216,48)` (the cell's green) without it
  and `(255,0,0)` with it.
- **Color Scheme:** `scheme:green` and `scheme:x3270` each gave a distinct image.
- **Under `-mono` there is no Color Mode item:** `menu:colormode:3278` logged `NO MENU ITEM`.
  (The seam's `item.click()` ignores `enabled`, so it can click a scheme radio that a person
  could not; that is the seam, not the menu.)
- **Save:** Color Scheme → Green, Highlight Bold, Fixed Cursor Color, Save Changed Options logged
  `saved 4 settings` and wrote `{"model":"3279-2-E","scheme":"green","highlightbold":true,"cursorcolor":true}`.
  The relaunch from that file, a run given `-scheme green -highlightbold -cursorcolor`, and the menu
  choices without saving produced the same image hash.

**Then against the hosts, the same day** (the user started VM/370 CE on `127.0.0.1:3270` and TK5 on
`:3271`), the GUI under Xvfb, the gateway binary with a WebSocket client, the TUI under a pty:

- **VM/370, Color Mode:** connected at the default (`IBM-3279-2-E` in About), `menu:colormode:3278`
  was refused, `disconnect first; model and oversize apply at the next connect`, and left
  `checked=false`. After `menu:model-disconnect` it was accepted (`checked=true`); Enter reconnected
  and the title, built from the negotiated type, read `127.0.0.1:3270 — TN3270 3278-2-E`, drawn green.
- **VM/370, web `-cursorcolor`:** the live frames carry `cursorColor [255,0,0]`, absent without it.
  VM's logo has no intensified field, so no overstrike either way, in the GUI or the web.
- **TK5, bold, its greeting panel:** the web gateway overstruck **0** cells plain, **1446** with
  `-highlightbold`, **1446** with `-mono` alone. The GUI's Options → Highlight Bold thickened the
  white `Terminal` label and the red art, and `-mono` drew them green and bold. The TUI
  (`TERM=xterm-256color`, 100x30) emitted **0** bold SGRs plain, **63** with `-highlightbold`, **9**
  with `-mono` (fewer, longer runs in one color).

## The preferences store, from the GUI and the TUI — 2026-11-24

**15b sub-project B1, witnessed.** Branch `prefs-store`.

- **GUI, against VM/370 CE (`127.0.0.1:3270`), Xvfb, a fresh `--user-data-dir`:** launched with only
  `-insecure 127.0.0.1:3270`, connected at the default (`title: 127.0.0.1:3270 — TN3270 3278-2-E`).
  Then, through the keys seam, `menu:model-disconnect`, `menu:model:3278-3-E` and
  `menu:save-options`. The log said `prefs: saved 1 setting to …/preferences.json`, and the file
  held `{"model": "3278-3-E"}`. **Relaunched with the same data directory and the same two
  arguments: `title: 127.0.0.1:3270 — TN3270 3278-3-E`.**
- **TUI, the real filesystem, `XDG_CONFIG_HOME` pointed at a temporary directory:**
  `-model 3278-4-E -scheme green -insecure -save` printed `saved 2 settings to …/tn3270/tui.json`.
  The file held the model and the scheme, **and not `-insecure`**. A file with
  `{"scheme":"nope"}` then stopped a plain run with `tui.json: unknown color scheme "nope"; use one
  of …`, exit 2. A TUI *connect* from saved settings is tests only (it needs a terminal).

**Not witnessed:** the Store builds. `scripts/store-probe.mjs` launches its sandboxed stand-ins with
an explicit `--user-data-dir` inside the container, so a save there wouldn't test where the
default `userData` lands under the sandbox. That needs a probe launch without `--user-data-dir`,
on the macOS and Windows runners.

## Identity and help, from the GUI and the CLI, TUI and web binaries — 2026-11-24

**15b sub-project A, witnessed.** Branch `identity-and-help`. Electron GUI under Xvfb (the rebuilt
toolchain; see the code page entry below) against VM/370 CE on `127.0.0.1:3270`.

- **The title**, read back with `win.getTitle()` after each set: `TN3270 — not connected` at
  startup, then `127.0.0.1:3270 — TN3270 3278-2-E` once connected.
- **Help → About TN3270**, clicked through the keys seam's new `menu:about` step (the same `click`
  a person's click calls). The text was read back from the About window's own DOM: 523 chars,
  with the version block, the Configuration (`Code page: bracket (CGCSGID 37)`, `Terminal type:
  IBM-3278-2-E`) and the Connection section. **The counters were real**, after a logon and
  `IPL CMS`: `Bytes in/out: 3902 / 343`, `Host records: 41`, `TN3270E: no`, `TLS: off`.
- **`--help` and `--version`** from the built CLI, TUI and web binaries and the GUI: each exits 0
  as a lone argument. `--help vm` stays a usage error (exit 2). The GUI's first try printed
  `TLS: OpenSSL 0.0.0`: Electron's Node reports a placeholder because it's built on BoringSSL. It
  now prints `TLS: BoringSSL (Electron's)`.

**Not witnessed:** the browser tab's title (tests only, `web/test/integration.test.ts` and
`bridgecore.test.ts`); the About window on macOS (the explicit app menu is tests only); Copy
(the clipboard write is not read back). CMSUSER was logged off.

## The `bracket` default code page, from the CLI and GUI against VM/370 — 2026-11-24

**At the defaults, typed `[]` reaches the host as `AD BD`, x3270's `bracket` bytes, and with
`-codepage cp037` as `BA BB`. Each session displays the other's file as `Ý¨`.** The proof comes
from the host's bytes, not from our tables: each file was fetched with a binary `IND$FILE`
receive (no translation) and hexdumped locally. Branch `bracket-codepage`.

**Method.** CLI (`packages/cli/dist/main.js -insecure`, with and without `-codepage cp037`) to
VM/370 CE on `127.0.0.1:3270`, user `CMSUSER`. The sequence: two Enters after connect (see *The
logon sequence*), `logon cmsuser`, the password, `ipl cms`, and Clear at each `MORE...`. Then
`EDIT CPTEST DATA A`, `INPUT`, `[]`, a null line, `FILE`. **A reconnect lands at `CP READ`, not in
CMS**, so each run re-IPLs. Receive:
`Transfer(Direction=receive,"HostFile=cptest data a",LocalFile=/tmp/cptest.bin,Mode=binary,Host=vm)`,
where the quotes are needed because `Transfer()` splits unquoted values on spaces.

| file | typed with | `od -An -tx1` of the binary receive | `TYPE` at defaults | `TYPE` with cp037 |
|---|---|---|---|---|
| `CPTEST DATA A` | defaults (`bracket`) | `ad bd 40 40 …` (80 bytes, F 80) | `[]` | `Ý¨` |
| `CPTEST2 DATA A` | `-codepage cp037` | `ba bb 40 40 …` (80 bytes, F 80) | `Ý¨` | `[]` |

**The GUI canvas, the same day.** The Electron GUI at the defaults (`-insecure -model 3278-2-E`)
under Xvfb, driven by `TN3270_GUI_KEYS` through logon, `IPL CMS`, `TYPE CPTEST DATA A` and
`TYPE CPTEST2 DATA A`, with `TN3270_GUI_SHOT` capturing the window. **`CPTEST DATA A` (host bytes
`AD BD`) is drawn as `[]`.** This discriminates: before `drawList`'s cp037 byte map, those bytes
drew as `Ý¨`. `CPTEST2`'s line sat behind `MORE...` in the capture, so the reverse case (cp037
bytes drawn under bracket) is witnessed from the CLI only. The PNG wasn't committed (720x350,
`/tmp/witness/cp.png` on the day). CMSUSER was logged off after each run.

**The GUI toolchain was rebuilt for this.** `~/micromamba/envs/gui` had vanished from the host.
The LSST stack (`. /opt/lsst/software/stack/loadLSST.bash`) supplies GTK and ALSA but not
NSS/NSPR or Xvfb, so a small env adds those, created with the stack's own mamba and a writable
package cache:

```bash
. /opt/lsst/software/stack/loadLSST.bash
CONDA_PKGS_DIRS=$HOME/.cache/conda-pkgs mamba create -y -p ~/micromamba/envs/gui \
    -c conda-forge --override-channels nss nspr xorg-xvfb-server
G=$HOME/micromamba/envs/gui
LD_LIBRARY_PATH=$G/lib nohup $G/bin/Xvfb :99 -screen 0 1280x1024x24 &
DISPLAY=:99 LD_LIBRARY_PATH=$G/lib:$CONDA_PREFIX/lib ./node_modules/.bin/electron \
    packages/gui/dist/main.js --no-sandbox --disable-gpu ...
```

**A `wait:` step is case-sensitive, and CMS echoes commands in lowercase**: `wait:CPTEST2` timed
out where `wait:cptest2` matched.

## The four keys and reconnect, from the GUI against VM/370 and TK5 — 2026-11-17

**Dup, Field Mark and Sys Req now have live witnesses from the Electron GUI on both hosts, and
reconnect has one on VM**, closing the parity checklist's `ours` + `unwitnessed` rows for them. The
September witnesses above were CLI runs, which the checklist does not count for the GUI. **Sys Req
was clicked on the real keypad button** (`TN3270_GUI_CLICKS=SysRq` after a real `Ctrl+K`), so the
"no keypad button has been clicked at a host" gap is closed too. Dup and Field Mark went through
`TN3270_GUI_KEYS` (`Control+D`, `Control+F`), which is `sendInputEvent` into the renderer's own
`keydown` listener, the path a keypress takes.

**METHOD: a recording relay between the GUI and the host.** The GUI has no trace seam, so a TCP relay
on a free local port forwards to `127.0.0.1:3270` (VM) or `:3271` (TK5) and logs both directions in
hex. The GUI is the real client and the host is the real host; the relay only records, except in the
reconnect run below, where it drops the line on purpose. No logon was attempted in any run.

| key | path | host | inbound record | CLI record (above) |
|---|---|---|---|---|
| Dup | `Control+D`, `Enter` | VM/370 | `7d 5b 60 11 5b 60 1c ff ef` | (TK5 only in September) |
| Dup | `Control+D`, `Enter` | MVS TK5 | `7d 5b 6b 11 5b 6b 1c 40 40 …` | identical |
| Field Mark | `Control+F`, `Enter` | VM/370 | `7d 5b 61 11 5b 60 1e ff ef` | identical |
| Field Mark | `Control+F`, `Enter` | MVS TK5 | `7d 5b 6c 11 5b 6b 1e 40 40 …` | identical |
| Sys Req | keypad button | VM/370 | `01 6c 61 02 11 5b 60 ff ef` | identical |
| Sys Req | keypad button | MVS TK5 | `01 6c 61 02 ff ef` | identical |

The controls are the September ones (Enter alone on VM is `7d 5b 60 11 5b 60 ff ef`, on TK5 `7d 5b
6b ff ef`), so the `1c`, the `1e` and the TEST REQUEST READ heading are the differences. **Host
reactions** match September: VM answered Dup with a Read Partition and a `CP READ` repaint, and Sys
Req with a **second** Read Partition, the sign it processed the test request; TK5 ignored Sys Req.
**Dup's TAB is still unobserved**, for the reason given above: both logon panels have one input field.

**RECONNECT, ON VM, WITH A CONTROL.** The relay closes both ends when the client sends a Clear AID
(`6d`), which the GUI sees as a dropped line. Keys: wait for `VM/370`, `Control+C` (Clear), `Enter`,
wait for `VM/370` again.

- **Run:** `c1 > 6d ff ef`, the relay drops `c1`, and **150 ms later** (the seam's key spacing, when
  it sends Enter) the GUI opens `c2`, over which VM repaints its `VM/370` logo. **No `7d` is sent on
  either connection**: Enter reconnected rather than sending an AID.
- **Control:** the same keys without `Enter`. The drop happens, **no second connection opens in 25
  s**, and the wait for `VM/370` times out. So the reconnect is the Enter key's doing.

**VM IS SLOW TO FREE A TERMINAL BETWEEN SESSIONS.** Four times a VM run that followed a successful
one painted only Hercules' own connection banner and never the VM/370 logo, timing out at 40 s (once
at 120 s); the next run worked each time. The stall is before any key is sent, so it does not touch
the results, but a harness driving VM back to back should expect it.

**Reproduce:** start Xvfb as in *Typed input, proved end to end* above, `npm run build`, then save
the script below as `run.mjs` in a scratch directory, `mkdir -p /tmp/witness`, and run it from
there (it names this checkout's path, `/home/a/athor/git/tn3270`; change `repo` for another), for
example:

```bash
node run.mjs vm-dup 3270 'wait:VM/370|CP READ,Control+D,Enter'
node run.mjs tk5-sysreq 3271 'wait:Logon|LOGON,Control+K' 'SysRq'
node run.mjs vm-reconnect 3270 'wait:VM/370|CP READ,Control+C,Enter,wait:VM/370|CP READ' '' 6d
```

Each writes `NAME.log` in `/tmp/witness/`: the seam lines, then every chunk on the wire with a
timestamp, the connection number and `>` (to the host) or `<` (from it).

```js
// Live GUI witness: Electron GUI -> recording relay -> live Hercules host. The relay only logs;
// with DROP_ON_AID set it closes BOTH ends when the client sends that AID (a simulated network drop).
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { displayEnv } from '/home/a/athor/git/tn3270/scripts/smoke-lib.mjs';
const repo = '/home/a/athor/git/tn3270';
const [name, upstreamPort, keys, clicks = '', dropAid = ''] = process.argv.slice(2);
const log = []; const t0 = Date.now(); let conn = 0;
const rec = (c, dir, buf) => log.push(`${((Date.now() - t0) / 1000).toFixed(3)} c${c} ${dir} ${buf.toString('hex').replace(/(..)/g, '$1 ').trim()}`);
const relay = net.createServer((client) => {
  const c = ++conn; log.push(`${((Date.now() - t0) / 1000).toFixed(3)} c${c} OPEN`);
  const host = net.connect(Number(upstreamPort), '127.0.0.1');
  let dropped = false;
  client.on('data', (b) => {
    rec(c, '>', b);
    if (dropAid && !dropped && b[0] === parseInt(dropAid, 16)) { dropped = true; log.push(`c${c} DROP on AID ${dropAid}`); client.destroy(); host.destroy(); return; }
    host.write(b);
  });
  host.on('data', (b) => { rec(c, '<', b); client.write(b); });
  const end = () => { client.destroy(); host.destroy(); };
  client.on('close', end); host.on('close', end); client.on('error', end); host.on('error', end);
});
await new Promise((r) => relay.listen(0, '127.0.0.1', r));
const port = relay.address().port;
const electron = createRequire(`${repo}/packages/gui/package.json`)('electron');
const d = mkdtempSync('/tmp/witness/ud-');
const env = await displayEnv({ ...process.env });
const p = spawn(electron, [`${repo}/packages/gui/dist/main.js`, '--no-sandbox', '--disable-gpu', `--user-data-dir=${d}`, '-insecure', '-model', '3278-2-E', `127.0.0.1:${port}`],
  { env: { ...env, TN3270_GUI_KEYS: keys, TN3270_GUI_CLICKS: clicks, TN3270_GUI_KEYS_MS: '3000', TN3270_GUI_WAIT_MS: process.env.WAIT_MS ?? '40000' }, cwd: d });
let out = ''; p.stdout.on('data', (b) => { out += b; }); p.stderr.on('data', (b) => { out += b; });
const timer = setTimeout(() => p.kill('SIGTERM'), 200000);
const code = await new Promise((r) => p.on('exit', (c, s) => r(c ?? s)));
clearTimeout(timer); relay.close();
const seam = out.split('\n').filter((l) => /^(keys|clicks|wait|shot|action)|FAIL|rror/.test(l) && !/dbus|OOM|Security/.test(l));
writeFileSync(`/tmp/witness/${name}.log`, `exit ${code}\n${seam.join('\n')}\n--- wire ---\n${log.join('\n')}\n`);
console.log(`${name}: exit ${code}, ${conn} connection(s), ${log.length} wire lines`);
process.exit(0);
```

## Ascii transfers convert line ends, from the GUI against VM/370 and TK5 — 2026-11-17

**`Mode=ascii` round-trips an LF-only text file byte-identically from the Electron GUI's transfer
window, over CUT to VM/370 and over DFT to TK5**, and with the conversion removed it does not. This
is the live witness for the local line-end conversion (`packages/frontend/src/lineEnds.ts`, wired
once in `startTransfer`): a receive drops every CR and `^Z`, a send puts a CR before each LF that
does not already follow one.

**METHOD.** `packages/gui/scripts/live-transfer.py --ascii` logs on, sends a 244-byte, 7-line,
LF-only, LF-terminated printable-ASCII file with `Mode=ascii` (`Cr` left at its default, auto),
receives it back with `Mode=ascii` to a different path and compares the bytes. On CMS it also runs
`LISTFILE GUIXA TEST A (DATE` between the two transfers. The host files are `GUIXA TEST A` and
`'HERC01.GUIXFER.TXT'`, so they never collide with the binary runs' `GUIX TEST A` and
`GUIXFER.BIN`. **The protocol of each run comes from the wire, not from the host's name.** The GUI
prints no engine and its status line reads `done: N bytes` on both, so each run went through a
counting relay (below, pointed at with the harness's new `TN3270_TARGET`) that records only record
counts, never bytes. A DFT transfer shows `client> SF DFT (d0)` frames; a run with none moved its
file over CUT.

| run | host | protocol, from the relay | send `done` | receive `done` | local file | checks |
|---|---|---|---|---|---|---|
| `vm --ascii` | VM/370 | CUT: 0 DFT SFs either way, 65 Write/EW from the host | 251 bytes | 251 bytes | 244 B, `cmp` identical, 0 CR, 0 `^Z`, 7 LF | 12/12 |
| `tso --ascii` | TK5 | DFT: 11 `d0` SFs from the host, 11 from the client | 251 bytes | 251 bytes | 244 B, `cmp` identical, 0 CR, 0 `^Z`, 7 LF | 11/11 |
| `vm` (binary) | VM/370 | CUT: 0 DFT SFs, 61 Write/EW | 249 bytes | 249 bytes | 249 B, `cmp` identical | 9/9 |
| `tso` (binary) | TK5 | DFT: 11 `d0` SFs from the client | 249 bytes | 249 bytes | 249 B, `cmp` identical | 9/9 |

**THE CMS LISTING:** `host listfile GUIXA TEST A (date -> saw "GUIXA TEST A1 V 64 7"`, which is
`V` format, a longest record of 64 (line 5) and 7 records, one per line. The `251 bytes` are
244 + 7: the status count is what crossed the wire, so the send put up one CR per line and the
receive brought one back per line, which the local file no longer has. Every run logged off in the
run (`host #cp logoff -> saw "LOGOFF AT"` on VM, `host LOGOFF -> saw "Logon"` on TSO), so no
account was left held. **No VM retry was needed**: none of the six VM runs this session stalled on
Hercules' banner, though *The four keys and reconnect* above saw it four times today.

**THE CONTROL, ON BOTH HOSTS.** The wrap in `transferRun.ts` was replaced with
`const files = opts.files;`, the tree rebuilt (`dist/transferRun.js` checked), and one ascii flow run
on each host:

| control | send `done` | receive `done` | local file | result |
|---|---|---|---|---|
| `vm --ascii` (CUT) | **244 bytes** | 251 bytes | 251 B, 7 CR | `FAIL BYTES ARE IDENTICAL: expected 244B, got 251B`, 9/11 |
| `tso --ascii` (DFT) | **244 bytes** | 251 bytes | 251 B, 7 CR (`od -c`: `\r \n` per line) | same FAIL, 8/10 |

The line was then restored with `git checkout`, rebuilt, and the two ascii runs in the first table
are from after the restore.

**WHAT THE CONTROL FOUND: NEITHER HOST NEEDS THE SEND HALF.** With no CRs sent, CMS still listed
`GUIXA TEST A1 V 64 7`, and both hosts sent back the same seven CRLF lines (251 bytes) as after a
converted send. MECAFF's IND$FILE and TK5's FFTP both split records on a bare LF. So **the byte
compare fails on the receive half alone**, and the CMS listing does not judge our send either. The
send half's only live witness is its wire count, 251 bytes where the control sent 244, and the
harness now scores that as its own check (`the SEND put a CR before each LF (wire count)`). The
controls above ran before that check existed (they scored 9/11 and 8/10); with 244 bytes sent they
would fail it. **`^Z` stripping was not exercised live**: neither host sent one (251 = 244 + 7
CRs, with nothing extra), so its only cover is the unit and fake-wire tests.

**Command lines** (Xvfb starts itself; `npm run build` first; the relays run from a scratch directory
holding `relay.py` below):

```bash
python3 -I relay.py 23270 3270 /tmp/ascii-witness/vm.txt &
TN3270_TARGET=127.0.0.1:23270 TN3270_PASSWORD=CMSUSER \
  python3 packages/gui/scripts/live-transfer.py vm --ascii
python3 -I relay.py 23271 3271 /tmp/ascii-witness/tso.txt &
TN3270_TARGET=127.0.0.1:23271 TN3270_PASSWORD=<password> \
  python3 packages/gui/scripts/live-transfer.py tso --ascii
# and the binary defaults: the same, without --ascii
```

Without `TN3270_TARGET` the harness dials the host directly and the transfers behave the same; the
first `vm --ascii` run was made that way (11/11, before the wire-count check existed). The relay
was refined during the session, and the two TSO runs before the refinement counted only the first
structured field in each host WSF (it reported `40`, an Outbound 3270DS ahead of the `d0`); their
client-side `d0` counts, 11 each, were the same as after. The final `relay.py`, used for the last
VM run above (12/12, the same counts):

```python
#!/usr/bin/env python3
"""Counting relay: GUI -> here -> Hercules. Logs NO payload bytes, only per-record counts.

usage: relay.py LISTEN_PORT UPSTREAM_PORT SUMMARY_FILE
Splits each direction into 3270 records at IAC EOR (ff ef), undoes IAC doubling, drops telnet
negotiation, and on each connection's close appends one line of counts to SUMMARY_FILE:
  host> WSF (f3/11) records carrying a DFT structured field (id d0), and those without one
  host> Write / Erase-Write records (the CUT carrier, and every ordinary screen)
  client> AID 0x88 records whose first structured field is DFT (id d0)
  client> Query Replies carrying DDM (81 95)
"""
import socket, sys, threading
lp, up, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
lock = threading.Lock()
conn_no = 0


def records(buf):
    """Yield complete records from a bytearray, leaving the remainder in place."""
    while True:
        i = 0; rec = bytearray(); found = False
        while i < len(buf) - 1:
            if buf[i] == 0xff:
                if buf[i+1] == 0xef:
                    found = True; break
                if buf[i+1] == 0xff:
                    rec.append(0xff); i += 2; continue
                cmd = buf[i+1]
                if cmd in (0xfb, 0xfc, 0xfd, 0xfe):      # WILL/WONT/DO/DONT option
                    i += 3; rec.clear(); continue
                if cmd == 0xfa:                          # SB ... IAC SE
                    j = buf.find(b'\xff\xf0', i)
                    if j < 0: return
                    i = j + 2; rec.clear(); continue
                i += 2; continue
            rec.append(buf[i]); i += 1
        if not found: return
        del buf[:i+2]
        yield bytes(rec)


def bump(counts, k):
    counts[k] = counts.get(k, 0) + 1


def pump(src, dst, direction, counts):
    buf = bytearray()
    try:
        while True:
            b = src.recv(65536)
            if not b: break
            dst.sendall(b)
            buf += b
            for r in records(buf):
                if not r: continue
                bump(counts, direction + ' records')
                if direction == 'host>' and r[0] in (0xf3, 0x11) and len(r) > 3:
                    # every structured field in the WSF, not just the first
                    i = 1; ids = []
                    while i + 3 <= len(r):
                        ln = (r[i] << 8) | r[i+1]
                        ids.append(r[i+2])
                        if ln < 3: break
                        i += ln
                    bump(counts, 'host> WSF with a DFT (d0) SF' if 0xd0 in ids else 'host> WSF without d0')
                elif direction == 'host>' and r[0] in (0xf1, 0xf5, 0x7e, 0x01, 0x05, 0x0d):
                    bump(counts, 'host> Write/EW')
                elif direction == 'client>' and r[0] == 0x88:
                    if len(r) > 3 and r[3] == 0xd0:
                        bump(counts, 'client> SF DFT (d0)')
                    if b'\x81\x95' in r:
                        bump(counts, 'client> Query Reply DDM (81 95)')
    except OSError:
        pass
    finally:
        for s in (src, dst):
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass


def handle(c):
    global conn_no
    with lock:
        conn_no += 1; n = conn_no
    h = socket.create_connection(('127.0.0.1', up))
    counts = {}
    t1 = threading.Thread(target=pump, args=(c, h, 'client>', counts))
    t2 = threading.Thread(target=pump, args=(h, c, 'host>', counts))
    t1.start(); t2.start(); t1.join(); t2.join()
    with lock, open(out, 'a') as f:
        f.write(f"conn {n} upstream :{up}: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())) + "\n")


s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(('127.0.0.1', lp)); s.listen(4)
while True:
    c, _ = s.accept()
    threading.Thread(target=handle, args=(c,), daemon=True).start()
```

## Blink, intensify and the bell, from the GUI and TUI — 2026-11-17

**The host's alarm has live witnesses in the GUI and the TUI, audible and `-visualbell`, on both
VM/370 and MVS TK5. Blink and intensify are witnessed OFFLINE only**, from a synthetic trace
replayed through the GUI, because no host here sends either (the plan's measurement: no recorded
trace has a single blinking or intensified cell). **The browser's bell is covered by tests only.**
Run 2026-11-18 at `66b944b`. No logon was attempted anywhere, and no screen below came from one.

**WHERE EACH HOST RINGS.** The alarm is bit 0x04 of the WCC, the byte after a Write command. VM sets
it on the Write that paints its `VM/370` logo (`f1 c6`), so connecting is enough. TK5's USS logon
panel is `f5 c3`, no alarm; TK5 rings on VTAM's `IKT00405I SCREEN ERROR` answer (`f5 c6`), which is
what `mvs-tk5-vtam-logon.trace` records: `tso` typed at the panel under `-model 3278-2` (no `-E`),
which VTAM rejects before TSO is reached. No userid is entered.

**GUI.** The recording relay from *The four keys and reconnect* above, with two changes: the seam
filter keeps `bell` lines, and extra arguments (`-visualbell`) pass through to the GUI. Its stdout
line is printed after the listener's `shell.beep()` or `flash` send, under any test seam.

| host | keys | flag | host Write (wire) | GUI stdout |
|---|---|---|---|---|
| VM/370 | `wait:VM/370\|CP READ` | — | `f5 42`, `f5 c2`, then `f1 c6` (alarm) | `bell: audible`, 41 ms after the `f1 c6` |
| VM/370 | same | `-visualbell` | same three | `bell: visual`, 41 ms after |
| TK5 | `wait:Logon\|LOGON` | either | `f5 42`, `f5 c3` (no alarm) | **no bell line**: the control |
| TK5, `-model 3278-2` | `wait:Logon\|LOGON,T,S,O,Enter,wait:IKT` | — | `> 7d 5b 6e 11 5b 6b a3 a2 96 …`, then `< f5 c6 … IKT00405I` | `bell: audible`, 39 ms after |
| TK5, `-model 3278-2` | same | `-visualbell` | same | `bell: visual`, 39 ms after |

One bell line per alarm Write in every run, and none in the two TK5 runs whose Writes have no
alarm bit. (`T,S,O` arrives as lower case `a3 a2 96`; VTAM rejects it either way, as in the trace.)

**TUI.** A short Python pty driver on `packages/tui/scripts/pty-smoke.py`'s spawn (fork, `setsid`,
`TIOCSCTTY`, 25x80, `TERM=xterm-256color`): run `node packages/tui/dist/main.js -insecure HOST`,
wait for `VM/370` or `Logon` (type `tso\r` for the TK5 rejection), let it settle 1.5 s, send
Ctrl-], and capture everything. **A bare `\x07` must be counted AFTER removing OSC sequences**: the
TUI's cursor color set and reset (`\x1b]12;#00ff00\x07`, `\x1b]112\x07`) end in BEL too, so every
run has two `\x07` that are not a bell.

| host | flag | bare BEL | `\x1b[?5h` / `\x1b[?5l` | exit, tty after |
|---|---|---|---|---|
| VM/370 | — | **1** | 0 / 0 | 0; alt screen left, lflag equal to before (ECHO, ICANON on) |
| VM/370 | `-visualbell` | 0 | **1 / 1, 101 ms apart** | same |
| TK5 logon panel | either | 0 | 0 / 0 | same (the control) |
| TK5 `tso` rejection, `-model 3278-2` | — | **1** | 0 / 0 | same |
| TK5 `tso` rejection, `-model 3278-2` | `-visualbell` | 0 | **1 / 1, 101 ms apart** | same |

The `?5l` is the 100 ms timer's, not `restore()`'s: it was read at least 1.4 s before Ctrl-] was sent,
and `restore()` writes one only while the timer is pending, so a second would have appeared. Raw
mode was in effect (ECHO off) in every run before the quit.

**OFFLINE: BLINK AND INTENSIFY.** One Erase/Write: `BLINKBLINK` at row 2 column 10 in an SFE field
with highlighting `f1` (blink), `INTENSIFY` at row 4 with `f8` (intensify), and `INTENSIFY` again at
row 6 in a plain SF field, for comparison. Core resolves 11 blink cells on row 2 and 10 intensify
cells on row 4 (the attribute cell included), none on row 6. Replayed with `TN3270_GUI_REPLAY` and
captured with `TN3270_GUI_SHOT` at `TN3270_GUI_SHOT_MS` 600, 850, 1100 and 1350, with
`CAPTURE_SWITCHES` (720x350, cells 9x14). Ink is pixels not equal to the background, columns 10-19:

| capture | row 2, blink | row 4, intensify | row 6, plain |
|---|---|---|---|
| 600 ms, 850 ms | **0** | 275 | 165 |
| 1100 ms, 1350 ms | **192** | 275 | 165 |

- **Blink:** 600 and 850 are byte-identical bitmaps, as are 1100 and 1350, and the two pairs differ
  in **192 pixels, every one in row 2 columns 10-19**: the glyphs and nothing else. The phase starts
  on and flips every 500 ms, so 600-850 is the first off phase and 1100-1350 the next on phase.
- **Intensify:** 275 pixels against 165 for the same nine characters plain. All 1260 pixels of the
  intensified cells equal the plain cells' ink OR'd with itself shifted one pixel right (0
  mismatches): the one-source-pixel overstrike, in the same color (`120,144,240`) as the plain row.

The generator (the trace is not kept as a fixture; regenerate it from the checkout root with
`node --input-type=module < gen.mjs > blink.trace`):

```js
import { ADDRESS_CODE_TABLE, Order, FA, SnaCmd, XA, XAH, cp037 } from './packages/core/dist/index.js';
const sba = (a) => [Order.SBA, ADDRESS_CODE_TABLE[(a >> 6) & 0x3f], ADDRESS_CODE_TABLE[a & 0x3f]];
const eb = (s) => Array.from(cp037.encode(s));
const sfe = (hl) => [Order.SFE, 2, 0xc0, FA.PROTECT, XA.HIGHLIGHTING, hl];
const bytes = [SnaCmd.EW, 0xc3,
  ...sba(169), ...sfe(XAH.BLINK), ...eb('BLINKBLINK'), Order.SF, FA.PROTECT,
  ...sba(329), ...sfe(XAH.INTENSIFY), ...eb('INTENSIFY'), Order.SF, FA.PROTECT,
  ...sba(489), Order.SF, FA.PROTECT, ...eb('INTENSIFY'), Order.SF, FA.PROTECT, 0xff, 0xef];
const lines = ['0.000 < ff fd 19 ff fb 19', '0.000 < ff fd 00 ff fb 00'];
for (let i = 0; i < bytes.length; i += 16)
  lines.push('0.000 < ' + bytes.slice(i, i + 16).map((b) => b.toString(16).padStart(2, '0')).join(' '));
process.stdout.write(lines.join('\n') + '\n');
```

Launch the GUI with a host argument even for a replay (`127.0.0.1:1`, as `shot.mjs` does): without
one it paints its usage text, and four captures of that were byte-identical, which looked at first
like a blink that never flipped. `decodePng` in `scripts/smoke-lib.mjs` reads the PNGs.

**NOT WITNESSED.**

- **No sound and no GUI flash was observed.** Xvfb has no audio, and the GUI's stdout line says the
  listener ran and took the right branch, not that `shell.beep()` made a noise or the window
  inverted (the flash's drawing is unit-tested in `canvas`). The TUI's bytes were captured; how a
  given terminal renders BEL or DECSCNM was not.
- **Blink and intensify from a real host:** none sends them.
- **The browser's bell, tests only:** no `packages/web/scripts` harness rings it. Covered by
  `protocol.test.ts` (`alarm` round-trips), `integration.test.ts` (the gateway forwards
  `{kind:"alarm", visual}`, and `visual:true` under `-visualbell`) and `bridgecore.test.ts` (the
  flash handlers, the tone through an injected AudioContext, one context reused, a malformed alarm
  dropped).

## The keyboard semantics, from the GUI against VM/370 — 2026-11-19

Branch `keyboard-semantics` at `ddec36a`, the Electron GUI under Xvfb, through the recording relay
of *The four keys and reconnect, from the GUI against VM/370 and TK5 — 2026-11-17* (its `run.mjs`,
saved as `run2.mjs` with ONE change: a `DELAY_MS` environment variable that holds every
host-to-client chunk back by that many milliseconds, in order -- the host is still the real host,
it just answers as slowly as a busy one would). Keys go through `TN3270_GUI_KEYS`, 150 ms apart.
Each run below was designed so that `main` (`b4fd071`) would put different bytes on the wire. No
logon was attempted.

```js
// run2.mjs: the only change from run.mjs -- the host-to-client handler.
host.on("data", (b) => { const delay = Number(process.env.DELAY_MS ?? 0); if (delay > 0) { setTimeout(() => { rec(c, "<", b); if (!client.destroyed) client.write(b); }, delay); } else { rec(c, "<", b); client.write(b); } });
```

- **Typeahead, and an AID queued behind an AID** —
  `DELAY_MS=1500 node run2.mjs vm-typeahead-delay 3270 'wait:VM/370|CP READ,Enter,l,o,g,o,n,Enter,wait:DMKLOG020E'`.
  The first Enter went out at 6.886 s (`7d 5b 60 11 5b 60 ff ef`); `l o g o n` and the second Enter
  were pressed between 7.04 and 7.64 s, with the keyboard locked and nothing on the wire. VM's
  restoring write was delivered at 8.388 s and the queued keys ran 3 ms later:
  `8.391 c1 > 7d 5b e5 11 5b 60 93 96 87 96 95 ff ef` -- `logon` in EBCDIC, then VM's
  `DMKLOG020E USERID MISSING OR INVALID`. `main` refused typing under a host lock and sent the
  second Enter at once, bare. **Without the delay** (`vm-typeahead`) VM answered the first Enter in
  ~100 ms, before the first letter went out, so that run proves nothing about the queue; that is
  why the delay exists.
- **oerr-lock** — `node run2.mjs vm-oerr 3270 'wait:VM/370,Enter,wait:CP READ,Up,a,Enter,Tab,c,Enter'`.
  Up puts the cursor in CP's protected output area and `a` raises X Protected. The Enter after it
  sent NOTHING. Tab cleared the error and moved to the input line, and the only AID after the
  logo's was `4.564 c1 > 7d 5b 61 11 5b 60 83 ff ef`, the `c` alone (VM: `DMKCFC001E ?CP: C`). On
  `main` that Enter would have sent an AID. The bell itself is not observable under Xvfb (no audio).
- **Insert off after an AID, insert off after Reset, Erase closing up** —
  `node run2.mjs vm-insert-erase 3270 'wait:VM/370,Enter,wait:CP READ,Insert,Enter,a,b,c,Left,Left,Left,x,Enter,Insert,Control+R,a,b,c,Left,Left,Left,y,Enter,a,b,c,d,Left,Left,Left,Backspace,z,Enter'`.
  The three AIDs carrying data were `7d 5b 61 11 5b 60 a7 82 83` (`xbc`: insert ended with the
  Enter -- on `main`, `xabc`), `... a8 82 83` (`ybc`: insert ended with Reset, Ctrl-R -- on `main`,
  `yabc`) and `... a9 83 84` (`zcd`: Backspace on `b` erased `a` and closed up the field -- on
  `main`, which nulled the cell and left the gap, `zbcd`).
- **Not witnessed live:** Delete and EraseEOF on an unformatted screen (tests only), TK5's
  insert-off-after-an-AID, and Attn on TN3270E (no TN3270E host).
- **TK5 (MVS 3.8j, `localhost:3271`), the same day, same harness.** Typing at VTAM's
  `Logon ===>` goes to TSO as a userid; a made-up one is refused (`IKJ56420I USERID ABC NOT
  AUTHORIZED TO USE TSO`, `IKJ56429A REENTER -`), so no logon happens and a second AID is available.
  - **oerr-lock** — `node run2.mjs tk5-oerr 3271 'wait:Logon ===>,Up,a,Enter,Down,c,Enter,wait:USERID C NOT'`:
    Up into the logo, `a` (X Protected), Enter sent NOTHING, Down cleared the error and came back
    to the input field, and the only AID was `7d 5b 6c 11 5b 6b 83 40 …`, the `c` (TSO: `USERID C
    NOT AUTHORIZED`).
  - **Insert off after Reset, and Erase** — `node run2.mjs tk5-insert-erase 3271 'wait:Logon ===>,Insert,Control+R,a,b,c,Left,Left,Left,y,Enter,wait:REENTER,a,b,c,d,Left,Left,Left,Backspace,z,Enter,wait:ZCD'`:
    `7d 5b 6c 11 5b 6b a8 82 83 …` (`ybc`), and at the REENTER prompt an AID carrying `a9 83 84`
    (`zcd`; TSO: `USERID ZCD NOT AUTHORIZED`).
  - **Typeahead** — `DELAY_MS=1500 node run2.mjs tk5-typeahead 3271 'wait:Logon ===>,a,b,c,Enter,x,y,z,Enter,wait:XYZ NOT'`:
    the queue worked -- `abc` went at 6.390 s, `x y z` and Enter were held, and `7d 40 c3 11 40 40
    a7 a8 a9` went out 3 ms after TSO's restoring write (7.902 s). **But TSO did not accept it.**
    TSO sent its restoring Erase/Write (WCC `c3`) and, in the very next record, a Read Partition
    Query; our drain ran after the first record, so the queued AID went out BEFORE our Query Reply
    (7.908 s), and TSO's logon read it in the reply's place: `IKTXLOG TGET RC=X'18',LEN=X'0009',
    DATA=X'7D40C3114040A7A8A9' ... LOOPING USE PF3/15 TO END`, then `USERID ABC ... REENTER` again.
    **x3270 would do the same**: it drains in `ps_process` at the end of `ctlr_write`
    (`Common/ctlr.c:2188`, `:2652-2655`), before the next record is read, and its `unlockDelay` --
    which would have covered this -- defaults off (`Common/glue.c:476`). **FIXED the same day**
    (the user's choice): the drain now waits `TYPEAHEAD_DRAIN_MS` (50 ms) after the unlocking
    write; the keyboard itself still unlocks at once. A first attempt, draining once per received
    chunk, failed this same run (`tk5-typeahead-2`: AID at 7.214, Query Reply at 7.217), because
    the two records arrive in SEPARATE reads within one millisecond. **Re-run with the delay**
    (`tk5-typeahead-3`): `abc` at 5.799; our Query Reply FIRST at 7.353, with `xyz` + Enter still
    queued (the Query's enter-inhibit); TSO's `REENTER` write at 8.860; and 53 ms later
    `8.913 c1 > 7d c2 e3 11 c1 e5 a7 a8 a9 ff ef` -- `xyz` into the REENTER field -- answered
    `IKJ56420I USERID XYZ NOT AUTHORIZED TO USE TSO`.
  - **FOUND, pre-existing, not from this branch: Read Modified sends embedded NULs.** The `zcd` AID
    above was `7d c2 61 11 c1 e5`, then 57 `00` bytes, then `a9 83 84`: the cells from the start of
    TSO's input field to the cursor. GA23-0059 says "Only non-null character data ... are
    transmitted" (`~/3270/ref/pages.txt:2174-2177`, and "nulls suppressed" at :13751-13793), and
    x3270 sends a cell only `if (send_data && ea_buf[baddr].ec)` (`Common/ctlr.c:831`).
    `core/src/inbound.ts` strips only trailing NULs ("embedded ones are" transmitted), pinned by
    `inbound.test.ts`'s "sends embedded nulls but not trailing ones" -- a rule from the stage-1 plan,
    never measured. TSO tolerated it here. **FIXED the same day**: every NUL is suppressed. Re-run
    (`tk5-insert-erase-2`): the `zcd` AID is `7d c2 61 11 c1 e5 a9 83 84 ff ef`, no NULs.
- VM failed to free its terminal between sessions three times (only Hercules' banner, a 60-90 s
  timeout); waiting 30-60 s and re-running worked each time, as recorded on 2026-11-17.

## Typeahead and the operator-error lock, from the CLI against VM/370 — 2026-11-19

Branch `keyboard-semantics` at `7421245`, the CLI (`packages/cli/dist/main.js -insecure`),
against VM/370 CE on `localhost:3270`, not logged on. The CLI reaches the keyboard through the
same `Session.run` as the GUI, the browser and the TUI; the GUI witnesses in the spec are still
owed.

```bash
printf 'Connect(127.0.0.1:3270)\nWait(3270Mode,20)\nWait(Settle,10)\nScreenText\nEnter\nString("logon cmsuser")\nWait(Settle,10)\nScreenText\nMoveCursor(0,0)\nString("a")\nString("b")\nTab\nString("c")\nScreenText\nQuit\n' \
  | node packages/cli/dist/main.js -insecure
```

- **Typeahead:** on the logo screen, `Enter` locked the keyboard (status field 1 `L`), and the
  `String("logon cmsuser")` sent straight after it answered `ok` with the keyboard still `L`:
  queued, not refused (before this branch it failed with `input inhibited`). After
  `Wait(Settle)` the CP READ screen showed `logon cmsuser` on row 22 with the cursor at column
  13: the queued text ran when VM unlocked the keyboard.
- **oerr-lock:** `MoveCursor(0,0)` (a protected cell) then `String("a")`: `error`,
  `input inhibited`, keyboard `L`, field 3 `P` (X Protected). `String("b")`: `error` again,
  dropped. `Tab`: `ok`, keyboard `U`, cursor 22,0. `String("c")`: `ok`, and the input line read
  `cogon cmsuser` (overtyping, insert off). Before this branch `b` would have gone in under the
  still-displayed X Protected.

## Step 1 — Confirm the host is reachable

Substitute the real host and port (do not guess; get these from whoever
stood up the Hercules instance):

**There is no way to probe this port without Hercules logging an error, short of
completing the telnet negotiation.** Read the source before trying to be clever
here — `console.c:2955-2989` in the Aethra build (`~/git/aethra/console.c`, the one
running on this box) loops on `recv()` and will not leave that loop until it has
learned the client's **terminal type**:

```c
if ((rc = recv( csock, buf, sizeof( buf ), 0 )) > 0) { ... telnet_recv(...); }
else {
    if (rc == 0) WRMSG( HHC02908, "E", ... );   // "Connection closed during negotiations"
    else         WRMSG( HHC02909, "E", ... );   // "Recv() error during negotiations: %s"
    disconnect_telnet_client( tn ); return NULL;
}
} while (1 && !tn->ttype[0] && !tn->neg_fail && !tn->send_err && !tn->overflow);
```

So *any* disconnect before the `TERMINAL-TYPE IS` subnegotiation is an error, and
the only choice is which error. Which one you get depends on whether Hercules'
greeting was left **unread** in the client's receive queue, because abandoning
unread data is what makes Linux send RST instead of FIN. **Measured against the
real host** in a labeled four-phase run (consecutive client IDs 302-305, each
phase isolated by 15 s of silence):

| what the client does | close | message |
|---|---|---|
| `cat < /dev/null > /dev/tcp/HOST/PORT` — greeting abandoned unread | RST | `HHC02909E Recv() error … reset by peer`, `console.c(2974)` |
| open, `recv()` the greeting, `shutdown(SHUT_WR)` | FIN | `HHC02908E Connection closed during negotiations`, `console.c(2971)` |
| negotiate through `ttype`, then close | after negotiation | `HHC02914I … ttype = 'IBM-3278-2'` then `HHC01022I`, **no error** |

A local mimic of the server got the first row backwards, predicting `HHC02908E`
for the one-liner on the theory that its FIN outruns the greeting. Against the real
host it is `HHC02909E`: the greeting does land first, so there *is* unread data to
abandon. The mimic was not faithful enough — Hercules writes its greeting from
inside libtelnet during the first `recv()`, and the timing that produces cannot be
reproduced by a hand-rolled `accept()`/`send()`/`recv()` loop. Trust the labeled
run against the real host over the mimic.

Use the bash one-liner. It is the simplest thing that answers the question, and
"which flavor of cosmetic error appears" is not worth extra machinery:

```bash
timeout 5 bash -c 'cat < /dev/null > /dev/tcp/HOST/PORT' && echo reachable || echo unreachable
```

Expected output: `reachable`. If you get `unreachable`, stop here — do not
proceed to record a fixture against a host that isn't actually listening, and
do not substitute a different (e.g. public) host to make progress. There is
no substitute for the real Hercules instance for this task.

**Expect one `HHC02909E` per probe, and do not chase it.** It is
cosmetic: no session is harmed and the port really is reachable. If you want a
probe that leaves the console clean, run the real client — verified to produce
`HHC02914I … ttype = 'IBM-3278-2'` followed by a clean `HHC01022I` and no error at
all, both for a full session and for a bare connect-and-quit:

```bash
printf 'Connect(HOST:PORT)\nWait(3270Mode,20)\nWait(Settle,10)\nScreenText\nQuit\n' \
  | node packages/cli/dist/main.js -insecure
```

**`-insecure` is required on every line in this runbook that targets Hercules.** TLS
is on by default since `6337c99`, and neither Hercules system speaks it. The failure
mode is not a clean refusal: a plaintext host does not reject a TLS handshake, it goes
quiet, so the symptom is a stall or a 10-second timeout rather than an error naming the
cause. `Connect()` routes through the same TLS decision as the command line
(`packages/cli/src/runner.ts:87`), so putting the flag on the *script* is not an option
— it belongs on the invocation.

**Our client is measured clean, not merely argued clean.** In the four-phase run
above, both phases that used the real client produced only informational messages:

```
HHC02915I client 302 COMM: Connection received
HHC02914I 0:02C8 COMM: client 302 negotiations complete; ttype = 'IBM-3278-2'
HHC01018I 0:02C8 COMM: client 127.0.0.1 devtype 3270: connected
/21:36:58 GRAF 2C8 LOGON  AS CMSUSER  USERS = 005
/21:37:00 GRAF 2C8 LOGOFF AS CMSUSER  USERS = 004
HHC01022I 0:02C8 COMM: client 127.0.0.1 devtype 3270: connection closed by client
```

Note `HHC01022I` is *informational* — `console.c:2629` logs it when `recv()` returns
0, i.e. a clean client FIN, which is the normal way a session ends. It is not an
error despite sitting next to error messages in the log. The client closes with
`sock.destroy()` (`packages/cli/src/runner.ts:36`), an abrupt close, but by then
`ttype` is long known and the negotiation loop has been left, so it produces this
same clean pairing — confirmed by a bare connect-and-quit (client 305) that logged
`HHC02914I` + `HHC01022I` and nothing else.

**A `2909`/`2908` interleaved with your session's messages is very likely a
separate connection, not yours.** Client IDs increment per connection and are the
reliable way to tell: in the run above, one full session and three other
connections came out as 302, 303, 304, 305 with nothing unaccounted for. Match on
the ID, not on adjacency in the log — an earlier investigation burned real time
because an `HHC01022I` (our clean close) sat directly above an `HHC02915I` +
`HHC02909E` for an entirely different client, which reads as one event and is two.

## Step 2 — Record a session

```bash
sed -e 's/HOST:PORT/localhost:3271/' -e "/^String/s/TK5PASSWORD/$TN3270_PASSWORD/" \
    packages/cli/scripts/record-mvs.txt \
  | node packages/cli/dist/main.js -insecure > /tmp/mvs-session.log 2>&1
grep -c "^ok$" /tmp/mvs-session.log
grep -c "^error$" /tmp/mvs-session.log
```

Expected: many `ok` lines, zero `error` lines. That alone is not sufficient
evidence of success — **read the `ScreenText` output for each step in the
log.** A script that clicks through blind Enter presses can produce all-`ok`
status lines while actually failing a logon (wrong password, APPLID not
found, ISPF not installed) if nothing checks the panel content itself. Confirm
each panel is the panel you expect (TSO logon, TSO READY, ISPF primary menu,
etc.) before trusting anything downstream of this step.

If you see `program check` or `X PROG` anywhere in the log:

```bash
grep -n "program check\|X PROG" /tmp/mvs-session.log
```

that is a real bug in the parser or executor surfaced by a real host — the
exact thing this task exists to find. Fix the code, add a unit test that
reproduces the offending record with a minimal synthetic trace, and only then
re-record.

Repeat with `record-vm.txt` for the VM/370 side if that instance is also
available.

### Capturing what the TUI actually DREW, not what the client sent

The above records the client's own log. To capture the **terminal output** — which
is what you need when the question is about rendering rather than protocol — use
`script`, and mind which one you have:

```bash
# BSD (macOS): the command is POSITIONAL, and there is NO -c flag.
script -q /tmp/tn-cap.raw node packages/tui/dist/main.js -insecure -model 3278-5-E 127.0.0.1:3270

# GNU (Linux): the command needs -c, and -c takes ONE string.
script -q -c "node packages/tui/dist/main.js -insecure -model 3278-5-E 127.0.0.1:3270" /tmp/tn-cap.raw
```

**The BSD form is the better one and not merely the available one: it EXECS the
command directly, so no shell runs.** GNU's `-c` hands the string to `$SHELL`, and
an interactive shell with a themed prompt (oh-my-zsh, starship, powerlevel10k)
writes its own escape sequences into the capture — indistinguishable from ours when
the thing being diagnosed is a cursor address or a box-drawing run. Measured on
macOS 2026-09-30: BSD `script` has no `-c` at all, and there is no other way to
bypass the shell there.

**Do NOT diagnose a rendering question from a copy-paste of the terminal.** Tried
2026-09-30 and it wasted real time: a pasted 27x132 screen arrived with one line of
245 characters, mismatched dash counts between the top and bottom borders, and the
middle rows' left border missing — none of which any render this client can emit.
Soft-wrap re-joining had mangled it. Replay the raw capture through a real VT
emulator instead (see *Reading a raw capture* below).

### Reading a raw capture

`pyte` is a real VT emulator and is the right tool; a hand-rolled rasterizer is
not. **Two reasons, both paid for here:** this repo has already hand-written a PNG
filter decoder and a VT emulator and been misled by both, and the specific trap is
DEFERRED WRAP — a real terminal writing the last column sets a pending-wrap flag
that the next absolute cursor-position escape CLEARS, so it never scrolls. A
rasterizer that wraps immediately reports scrolling that does not happen; mine
claimed the 80x24 case scrolled, which would have contradicted a year of live
testing.

```bash
python3 -m venv --system-site-packages /tmp/vtenv && /tmp/vtenv/bin/pip install -q pyte
```

Feed the capture to `pyte.HistoryScreen` and read `screen.display`. **Detect
scrolling with `len(screen.history.top)`, not with a sentinel on the last row** —
the drawing legitimately overwrites that row, so a sentinel there reports a scroll
on every normal paint. And validate the emulator before trusting it: write N
characters into an N-column terminal, then a CUP, and assert the history is still
empty. A harness that has not satisfied a known-good case cannot say which side is
wrong.

### When the terminal EMULATOR is the variable

If a rendering oddity cannot be reproduced from the byte stream, suspect the
emulator before the code. Measured 2026-09-30: a partial border reproduced under
iTerm2 and **not** under macOS Terminal with the same binary, host and geometry —
so it was glyph layout in the emulator, not our output. Two self-contained repro
cases that need no 3270 at all:

- Print `┌` + 130 × `─` + `┐` and the same box in ASCII (`+`, `-`), both exactly 132
  cells. If the box-drawing one looks wider or wraps, the font is mis-measuring
  U+2500.
- Print four lines of exactly 61 cells — a hyphen run, a U+2500 run, `<-/->`
  repeated, and plain `X`. If the closing `|` does not land in the same column on
  all four, the font is ligating, and which row misaligns names the culprit.

## Step 3 — Extract the trace into a fixture

The session log interleaves the s3270-protocol replies with the trace lines
Trace(on) emits. Pull out just the trace lines:

```bash
grep -E "^[0-9]+\.[0-9]{3} [<>=]" /tmp/mvs-session.log > packages/fixtures/traces/mvs-tso-ispf.trace
wc -l packages/fixtures/traces/mvs-tso-ispf.trace
```

## Step 4 — Redact credentials before this goes anywhere near git

**This is not optional. These files are committed to a version-controlled
repository, and git history is effectively permanent** (rewriting history
after the fact to remove a leaked credential is far more painful than not
committing it in the first place, and a `.trace` file is exactly the kind of
artifact that gets copied elsewhere before anyone notices). Find where the
password appears:

```bash
grep -n -i -e HERC01 -e "$TN3270_PASSWORD" packages/fixtures/traces/mvs-tso-ispf.trace
```

The password is typed by us, so it appears in the `>` (sent) direction,
encoded as EBCDIC bytes inside a 3270 inbound record — it will not look like
readable text in the hex dump, but it is recoverable by anyone who runs it
through the same EBCDIC table we ship. Replace those specific sent records
(not the whole file, not surrounding unrelated records) with a single `#`
comment line noting what was redacted and why, e.g.:

```
# redacted: sent record containing typed TSO password (see docs/live-testing.md)
```

Because the redacted record is removed rather than replaced with fake bytes,
the fixture is **replay-only up to the logon point** — a golden test can
still exercise the pre-logon negotiation and the VTAM/TSO panels, but nothing
that depends on replaying the exact redacted record byte-for-byte. Say this
explicitly in this file's "Recording log" section for each fixture that had a
redaction, so nobody mistakes the truncation for a bug six months from now.

Use the same credential-redaction check on the VM/370 CP LOGON record, and
on the x3270 reference trace from Task 17 if/when that materializes — a
reference capture typed the same password and is just as exposed.

## Step 5 — Generate the golden screen

```bash
cd packages/core
node tools/make-golden.mjs ../fixtures/traces/mvs-tso-ispf.trace > ../fixtures/screens/mvs-tso-ispf.txt
cat ../fixtures/screens/mvs-tso-ispf.txt
```

Read the output before committing it. It should be recognizable as a real
TSO or ISPF screen — field labels in the right places, no garbage characters,
no obviously-wrong attribute rendering. The golden test in
`packages/core/test/golden.test.ts` (Task 15) picks up any new
`packages/fixtures/traces/*.trace` file automatically and requires a matching
`packages/fixtures/screens/*.txt`; there is nothing else to wire up.

Things to check specifically before committing a golden:
- The screen isn't blank (a trace missing its negotiation replays as blank
  rather than failing — `golden.test.ts` has an explicit test for this, but
  eyeball it anyway).
- The cursor position and OIA line in the golden's header comment look
  sane for wherever the trace ends (e.g. sitting in an input field, keyboard
  unlocked).
- Field boundaries look right for whatever panel this is — no field that
  should be one contiguous block of text and appears with the wrong number
  of attribute bytes.

## Step 6 — Run the full suite

```bash
npm test
```

Expected: all existing tests pass, plus a new golden test for each real
fixture added.

## Step 7 — Commit

```bash
git add packages/fixtures packages/cli/scripts docs/live-testing.md
git commit -m "test: add live-host trace fixtures and golden screens from Hercules"
```

Note in the commit message which fixtures are new and which host/OS produced
them.

## Recording log

### VM/370 R6 (VM/CE 1.2) — recorded 2026-08-17

- **Host:** `localhost:3270` under Hercules, user's machine. Unprivileged account
  `CMSUSER`.
- **Script:** `packages/cli/scripts/record-vm.txt`
- **Result (re-recorded 2026-08-17 after the logon fix):** 77 commands, **0 errors,
  0 program checks**, and the session **reaches CMS**. It logs on, IPLs CMS, gets
  `Ready;`, has `QUERY TERMINAL` answered *by CMS* (`AUTOCR OFF, MORE 050 010,
  HOLD ON, TIMESTAMP OFF`), and logs off cleanly with CP's own accounting
  (`CONNECT= 00:00:02 VIRTCPU= …`, `LOGOFF AT 21:48:27`). A CMS command getting a
  CMS answer is the proof we are genuinely past CP, not merely tolerated by it.
- **Fixture:** `packages/fixtures/traces/vm370-logon-logoff.trace` (391 lines),
  golden at `packages/fixtures/screens/vm370-logon-logoff.txt`.
- **Redaction:** the one sent record containing the password was replaced with a
  comment line. Verified zero occurrences of the password's EBCDIC bytes remain
  anywhere in the file. The fixture is replay-faithful only up to the password
  prompt.

  Note the password happens to equal the userid on this system, so the same byte
  sequence also appears legitimately inside `LOGON CMSUSER` and the host's echo of
  it. Those are the userid — not secret, and already in the script — so only the
  bare-password record was redacted. **A naive `grep -c` for those bytes will
  therefore report hits on a correctly-redacted fixture;** check whether each hit
  is preceded by the `LOGON` verb before concluding anything. The host does *not*
  echo the password itself, because the prompt's field is nondisplay (`SF(0x4d)`),
  so unlike the previous capture there is only one record to redact rather than two.

**What this capture exercises** that the previous one could not: the `VM READ`
state, the CMS IPL, disk-access and disk-substitution messages, a `MORE...` pause
released by `Clear`, and a CMS command with a CMS reply. The old capture stalled at
`CP READ` and its golden showed `restart` plus `DMKCFC001E ?CP: QUERY` — both
artifacts of the logon bug described under *The logon sequence*, not host quirks as
previously recorded here.

**Bugs this session found**, none of which were findable offline:

1. The trace was unreachable — `Trace(on)` enabled it but nothing emitted it, so
   recording a fixture at all was impossible. Added `TraceText`.
2. Input on an unformatted screen was silently dropped. VM's logon screen has zero
   field attributes, and we only iterated fields, so `LOGON` never reached CP.
3. No initial keyboard lock, so `Wait(Unlock)` returned immediately after
   `Connect` and scripts typed into a blank buffer.
4. `Wait` could not express "ready for input"; added `Wait(InputField)`.
5. Comment lines in a script file were rejected as unknown commands — 15 spurious
   errors in the first full run.

It also **falsified a spec claim**: this host sent `Erase/Write Alternate` with
addresses only fitting a 32×80 screen while we identified as `IBM-3278-2`.

**Cause found 2026-08-17: another client taught the host that geometry.** The
client the user actually runs is **`zti`** — the terminal interface shipped by the
`tnz` package (console script `tnz.zti:main`), with the protocol implemented in
`tnz/tnz.py`. Naming matters here only because the *behavior* below lives in the
library while the *command you type* is `zti`; `~/git/tnz` is the source for both.

It advertises terminal type **`IBM-DYNAMIC`** and answers Read Partition (Query)
with an Implicit Partitions Query Reply whose alternate size comes from the
**terminal window height** — `tnz/tnz.py:265-282` picks `32×80` for any terminal
with at least 32 lines. The user's was 41. VM remembered that for `GRAF 2C8` and
later drove our session with it. `SBA(2399)`/`EUA(→2539)` fit 2560 cells, not 1920.

Two consequences for testing here:

- **Watch for cross-client contamination on a shared device.** Every connection on
  this box lands on `GRAF 2C8`, so a `zti` session from a tall terminal can change
  what the host sends *us* on a later connection. If unexplained out-of-range
  addresses reappear, check what else has touched that device before suspecting our
  parser.
- **To pin `zti` to 80×24, export `SESSION_PS_SIZE=2`** before starting it
  (verified: `_util.py` maps `"2" → (24, 80)`, `"3" → (32, 80)`, `"4" → (43, 80)`).
  The terminal *type* cannot be changed — `terminal_type` is hardcoded to
  `IBM-DYNAMIC` at `tnz/tnz.py:177` with nothing reading an override — so size is
  the available control. Setting it also makes the advertised geometry independent
  of your window size, which is worth doing before any comparison run regardless.

To reproduce the 32×80 condition deliberately, run `zti` from a terminal ≥32 lines
and then connect with our client. See the spec's *Outbound* section.

### MVS 3.8J — a system now EXISTS, but nothing is recorded yet

**Discovered 2026-08-17: MVS 3.8j TK5 (Update 5) is running on `localhost:3271`.**
A second Hercules instance (`conf/tk5.cnf`, cwd
`~/Emulators/S370/mvs-tk5`) is up alongside the VM/370 one on 3270. Its
`CNSLPORT` defaults to 3270, so it took 3271 because VM/370 already held 3270 —
do not assume the port; check `ss -ltn` and the running processes.

What has been established, read-only, without logging on:

- We connect, negotiate, and render its greeting correctly on first contact —
  the TK5 banner with the ASCII cat, credits, and `Device number : 0:00C0`.
- That greeting is **all protected**: 25 `SF(0x60)` plus 8 `SF(0xe8)`, no
  unprotected field and no `IC` order anywhere in the 5 startup records. So TK5
  opens with a dismissal screen needing an Enter, structurally the same as VM's
  banner — the `record-mvs.txt` script, which types `LOGON APPLID(TSO)` as its
  *first* input, will therefore lose it exactly as `record-vm.txt` did. Fix it the
  same way before running it.

**TSO logon on this system rejects the terminal type `IBM-3278-2`. It does NOT
require TN3270E.** Established by a controlled experiment against the live host —
same script, same byte-identical inbound records, only the advertised terminal type
varying. The fourth row is the one that matters:

| client | terminal type | TN3270E? | result |
|---|---|---|---|
| s3270 | `IBM-3278-2-E` | yes | **reaches TSO**: `HERC02 LOGON IN PROGRESS`, `Welcome to the TSO system on TK5R` |
| s3270, `S:` host prefix | `IBM-3278-2` | no | `IKT00405I SCREEN ERASURE CAUSED BY ERROR RECOVERY PROCEDURE` |
| ours | `IBM-3278-2` | no | `IKT00405I` — identical |
| s3270, `S:` prefix + `-oversize 80x24` | **`IBM-DYNAMIC`** | **no** | **reaches TSO** — `Welcome to the TSO system on TK5R` |
| `zti` (the `tnz` package) | `IBM-DYNAMIC` | no (off by default) | reaches TSO, ISPF, clean logoff (per the user, as `HERC02`) |

Row 4 isolates the variable. The `S:` prefix sets `HOST_FLAG(STD_DS_HOST)`, which
suppresses the `-E` suffix in `create_3270_termtype()` (`telnet.c:2095-2110`), and
`-oversize` makes that same function return `IBM-DYNAMIC` (`telnet.c:2100-2101`).
Verified on the wire: `fffa1800 49424d2d44594e414d4943 fff0` = `IBM-DYNAMIC`, and
**zero** `fffb28`/`fffd28` — no TN3270E negotiation anywhere in the successful run.
`zti` corroborates: `use_tn3270e` defaults to `False` (`tnz/tnz.py:91`) and is only
enabled by `SESSION_TN_ENHANCED` (`ati.py:2654-2656`), which the user has not set.

So `IBM-3278-2` is the thing this TSO rejects, and either `-E` or `IBM-DYNAMIC` gets
past it. Our client is not at fault in its data stream — our inbound records are
byte-identical to the ones s3270 sends when it succeeds
(`7d 5b f8 11 5b 6b c8 c5 d9 c3 f0 f2 61` + the password in EBCDIC + field blanks).

**This took three passes to get right, and the intermediate answers are worth keeping
because each was wrong in a different way.**

- **Pass 1: "TSO needs a Query Reply we don't send."** Right about the requirement,
  but asserted before checking whether the Query was even being sent to us — it
  isn't, with our ttype.
- **Pass 2: "TSO requires TN3270E."** Wrong. It rested on rows 1-3 below, which are
  equally consistent with "the ttype string matters"; the `S:` prefix changes the
  `-E` suffix *and* suppresses the TN3270E option together, so it could not separate
  them. Row 4 (`-oversize` forcing `IBM-DYNAMIC` with `S:` still set) isolated it.
  Vary one thing at a time — especially when the convenient conclusion points at a
  feature you have not built.
- **Pass 3, current: the ttype is the trigger and Query Reply is the requirement.**
  Both, in sequence. Reached by diffing the *whole* successful exchange against the
  failing one rather than just the outcome, which is what should have been done first.

The rows below are what isolated the trigger. All runs had **zero** `fffb28`/`fffd28`
in the trace, so the TN3270E telnet option is not involved in any of this:

**Full causal chain, third and final version.** Two things are true in sequence, and
each earlier attempt at this had one half:

1. **The terminal type is the trigger.** With `IBM-3278-2` the host never sends a
   Query at all. With `-E` or `IBM-DYNAMIC` it does.
2. **Query Reply is the requirement.** Claiming extended data stream makes TSO ask
   `WriteStructuredField ReadPartition(0xff) Query`, and it expects an answer.

From s3270's successful `IBM-3278-2-E` trace, in order:

```
> ttype IBM-3278-2-E                     (negotiation)
> 6dffef                                 (Clear)
> 7d5bf8...c8c5d9c3f0f161...             (userid/password — identical to ours)
< EraseWrite ... SetBufferAddress(24,80)
< WriteStructuredField ReadPartition(0xff) Query          <-- TSO asks
> QueryReply(Summary, UsableArea, AlphanumericPartitions, CharacterSets,
            Color, Highlighting, ReplyModes, DDM, RPQNames)   <-- s3270 answers
  → $HASP100 / IEF125I HERC02 - LOGGED ON
```

With `IBM-3278-2` that Query step never happens; instead the host logs
`IKT108I RECEIVE ERROR … SENSE=00000200` and `IEA000I 0C0,IOE` (an I/O error on the
device) and the session dies at `IKT00405I`.

**So advertising `-E` without implementing Query Reply would move the failure, not
fix it** — TSO would start asking and we would not reply. The work is: make the
terminal type configurable *and* answer Read Partition. The user's own `zti` session
confirms the successful shape end to end, with no `IKT108I` and no `IEA000I` anywhere:

```
HHC02914I 0:00C0 COMM: client 13 negotiations complete; ttype = 'IBM-DYNAMIC'
LGN001I TSO logon in progress at VTAM terminal CUU0C0
$HASP100 HERC02   ON TSOINRDR
$HASP373 HERC02   STARTED
IEF125I HERC02 - LOGGED ON - TIME=23.23.05
IEF126I HERC02 - LOGGED OFF - TIME=23.23.16
$HASP395 HERC02   ENDED   /  $HASP250 HERC02  IS PURGED
```

| ttype advertised | TN3270E negotiated | reaches TSO |
|---|---|---|
| `IBM-3278-2` | no | **no** — `IKT00405I` |
| `IBM-3278-2-E` | no | **yes** |
| `IBM-3279-2-E` | no | **yes** |
| `IBM-DYNAMIC` | no | **yes** |

So the whole failure is that we advertise `IBM-3278-2` and this TSO wants the `-E`
form. The `-E` suffix here means *extended data stream* — a 3270 capability claim in
the terminal-type string — which is a different thing from the TN3270E telnet option
(40), and conflating the two is what produced the wrong diagnosis above.

Beware a confound when re-running these: TSO answers a second logon for a
live session with `IKJ56425I LOGON REJECTED, USERID HERC02 IN USE`, which is *not*
the `IKT00405I` failure and means the ttype was accepted. One run was briefly scored
as a failure for this reason. Use a different userid per run (`HERC01`, `HERC02`,
`HERC03`, `HERC04`) or log off properly.

**Consequence for us:** two pieces of work, in this order.

1. **Answer Read Partition (Query)** with at least Usable Area (`0x81`) and Implicit
   Partitions (`0xA6`); s3270 also sends Summary, Alphanumeric Partitions, Character
   Sets, Color, Highlighting, Reply Modes, DDM and RPQ Names, and the minimum this
   TSO accepts is untested.
2. **Make the terminal type configurable** and advertise `IBM-3278-2-E`.

Doing 2 without 1 moves the failure rather than fixing it. Doing 1 first is
harmless — nothing asks us today, since `IBM-3278-2` never elicits a Query.

Then expect fallout, because claiming extended data stream invites extended orders:
SA/SFE/MF are parsed and ignored today (`execute.ts:204`), and SFE *defines a field*,
so a host that uses it would leave our screen without that structure. `IBM-DYNAMIC`
additionally invites host-driven alternate geometry — the 32×80 case above, which
stage 1 reports as a program check.

**An earlier note in the spec said alternate-geometry support "belongs with the
Query Reply work rather than strictly with TN3270E, and `zti` does it without
TN3270E."** That is now confirmed on the wire from three directions: `zti` reaches
TSO with `use_tn3270e = False`, s3270 does the whole Query exchange with zero
`fffb28`/`fffd28`, and the Query is what TSO actually waits on.

Corroborating host-side evidence, from the Hercules console at *every* one of our
connects, before we type anything:

```
IKT108I RECEIVE ERROR,RPLRTNCD=04,RPLFDB2=03,SENSE=00000200,WAITING FOR RECONNECT CUU0C0
LGN001I TSO logon in progress at VTAM terminal CUU0C0
```

**A theory that was wrong, recorded so it is not re-derived — but note the
correction below it:** pass 2's explanation was that the Query is "a *consequence*
of TN3270E negotiation, not the cause", on the evidence that a successful
`HERC02/<password>` run reached TSO with no Query in the exchange and that our own
sessions received no WSF at all (zero structured-field tokens).

**That last sentence used to read "Query Reply is still worth implementing, but it
is not what blocks TSO." That was wrong, and stage 2a proved it wrong on the wire.**
The reason we saw no WSF is that we advertised `IBM-3278-2`, which never elicits a
Query — absence of the Query was a consequence of our own ttype, not evidence about
what TSO needs. Once we advertise `IBM-3278-2-E`, TSO *does* send
`WriteStructuredField ReadPartition(pid=0xff,type=0x02)` and waits on it, and
answering it is exactly what reaches ISPF (2026-08-18 run, `packages/fixtures/mvs/mvs-tk5-tso-ispf.trace`).
So the ttype is the trigger and Query Reply is the requirement, as pass 3 concluded;
TN3270E is needed for neither.

Also ruled out, each by experiment rather than argument:

- **Trailing blanks.** We send the field's 128 EBCDIC blanks back with the userid.
  So does s3270, byte for byte; the host fills the field with `0x40` and x3270's
  `ctlr.c:831` transmits every non-zero `ec`. Not a difference.
- **Pacing.** s3270 waits ~2 s after `Clear` before typing. Matching that pacing
  changed nothing.
- **Logon syntax.** The manual's procedure (`doc/MVS_TK4-_v100_Users_Manual.pdf`,
  *Logon to TSO*) is: RESET then CLEAR on the first connection to a terminal
  address this IPL, then the **bare userid** at the cursor. `TSO` and
  `LOGON HERC01` both get `INPUT NOT RECOGNIZED` from VTAM's USS table.
  `HERC02/<password>` in one field works and skips the password prompt.

**Credentials, from that manual** (not guesses; the passwords are in the manual and
are deliberately not kept in this repo): `HERC01` fully authorized with RAKF table
access, `HERC02` fully authorized without it, `HERC03` and `HERC04` regular users
with a **different** password from `HERC01`/`HERC02`, `IBMUSER` for recovery only.

### The target sequence, and a geometry trap in it

A working `zti` session was captured with `script -B` (2026-08-17) and transcribed
into `packages/cli/scripts/record-mvs.txt`. The sequence:

| screen size | step |
|---|---|
| 24×80 | Hercules banner → `Reset` `Clear` → VTAM USS panel (`Logon ===>`) |
| 24×80 | bare userid `HERC02` + Enter |
| **27×132** | `ENTER CURRENT PASSWORD FOR HERC02-` → password + Enter |
| 27×132 | `HERC02 LOGON IN PROGRESS`, `Welcome to the TSO system on TK5R`, `***` |
| 27×132 | Enter → a fortune cookie, `***` |
| 27×132 | Enter → **ISPF primary option menu** (`USERID: HERC02`, `TERMINAL: 3277`) |
| 27×132 | `X` + Enter → `CLST020 LIST data set not allocated`, then TSO `READY` |
| 27×132 | `LOGOFF` + Enter → `HERC02 LOGGED OFF TSO` |
| 24×80 | `******`, then the VTAM panel again |

**The screen size changes mid-session, at the password prompt, and reverts at
logoff.** That 27×132 was not TSO's choice: `zti` advertised it, derived from the
operator's **171×41 terminal window** (`tnz/tnz.py:265-282` selects 27×132 for ≥27
rows and ≥132 columns — checked, 41 and 171 hit exactly that branch), and TSO used
what the client offered. 27×132 is 3564 cells, well past 80×24's 1920.

Two consequences worth internalising before implementing Query Reply:

- **What we answer the Query with determines the geometry we then have to handle.**
  Reply 24×80 and the session should stay 24×80 throughout; offer more and the host
  will address beyond 1920 cells, which stage 1 reports as a program check. That
  program check is the honest failure and must not be "fixed" by wrapping.
- **This is the same mechanism as the VM/370 32×80 surprise**, seen from the
  cooperative end rather than as cross-client contamination. There, `zti` taught the
  host a geometry and the host later drove *us* with it. Here the client offers a
  geometry and the host uses it immediately. One mechanism, two symptoms.

Two more details from the transcript, both easy to get wrong: **ISPF starts
automatically** from this account's `ISPLOGON` proc — nothing is typed to launch it,
just an Enter past the `***` — and `TERMINAL: 3277` on the ISPF panel is ISPF's own
notion of the terminal, not the telnet terminal type we negotiated.

**A TK5/TSO fixture is no longer blocked — it exists.** An earlier version of this
paragraph said it was "blocked until TN3270E lands", which was wrong twice over: the
blocker was stage 2a (ttype + Query Reply), and TN3270E is not needed at all. The
full session is committed at `packages/fixtures/mvs/mvs-tk5-tso-ispf.trace`
(2026-08-18): Hercules banner, VTAM USS panel, logon, ISPF primary option menu,
clean logoff. 0 errors, 0 program checks.

**Redaction is a two-place job, and the second place is easy to miss.** The password
appears as EBCDIC on the wire (six bytes, one per character) *and* as plaintext in a
`ScreenText` dump, because MVS 3.8j echoes the password to the screen with no
masking. Grep for both before committing a re-record.

## Stage 2a results — TSO reached, 2026-08-18

**The acceptance test passes, and it is REPRODUCED — twice, on two different
userids, across a TK5 re-IPL.** `packages/cli/scripts/record-mvs.txt` run with
`-model 3278-2-E` against TK5 on `localhost:3271` reaches the ISPF primary option
menu (`TERMINAL: 3277`) and logs off cleanly to the VTAM panel. 0 errors, 0 program
checks, no `IKT00405I`, no `IKJ56425I`. Run 1 used `HERC02`, run 2 used `HERC01`
after the host was re-IPLed. Fixture (run 1):
`packages/fixtures/mvs/mvs-tk5-tso-ispf.trace`.

Reproducing mattered: the **first** connection to a terminal address after an IPL
takes a different path (the all-protected Hercules banner needing RESET+CLEAR), so a
single run on an already-warmed address would not have shown that the cold path also
works. It does.

What was measured, as distinct from what was assumed:

| Question | Answer | Evidence |
|---|---|---|
| Does the 3-unit Query Reply suffice? | **Yes** | Session proceeds past the Query to ISPF; host never re-queries or rejects |
| Does TSO need a screen bigger than 24×80? | **No** | Every status line reads `24 80`; ISPF reports `TERMINAL: 3277`, which has no alternate size; no address exceeded 1920 |
| Does TK5's ISPF send SA? | **Yes — 113 as HERC02, 92 as HERC01** | `ignored orders: SA=…` trace lines, summed |
| Does TK5's ISPF send MF? | **No, zero on both runs** | same |
| Is TN3270E needed? | **No** | no `fffb28`/`fffd28` anywhere in the run |

**The geometry answer settles a question that had been open since the 32×80
surprise.** The host uses whatever geometry the client advertises; it has no
requirement of its own. The 27×132 in the earlier `zti` capture was `zti` offering
its window size, exactly as the `tnz/tnz.py:265-282` reading predicted. Alternate-size
support is therefore *not* a prerequisite for TSO and remains unimplemented.

**The SA count is why the MF deferral was safe here, and it was measured rather than
hoped.** 113 SA orders are parsed and dropped, costing only color and highlighting;
zero MF orders means nothing relied on the field-modifying behavior stage 2a omits.
Had MF appeared, the pre-agreed response was to fold 2a and 2b together. The counters
were shown able to report a *presence* (a unit test asserts non-zero on a synthetic
SA/MF record) before this run's zero was trusted — stage 1 lesson 7 applied
deliberately.

**One known divergence from x3270, found during implementation and not fixed.** We do
not raise the enter-inhibit condition after answering a Query, which GA23-0059 p. 5-53
(`pages.txt:6412`) makes step 1 of Read Partition processing and which x3270 implements
in `query_reply_end()` (`Common/sf.c:929`). For TSO the behavior coincides — it queries
before any write, so we stay locked either way — but a *mid-session* Query would leave
the keyboard unlocked over a screen the host considers frozen. See the stage 2a spec.

## Conformance against real x3270 — 2026-08-17

**Result: 5 of 6 inbound records byte-identical**, reproduced three times, with
the sixth differing for a known and harmless reason.

The earlier "5 of 5" was recorded before the scripts were corrected on
2026-08-17. Both scripts now dismiss the connect-time banner, which adds one
record at slot 0 — and that added record is the one that differs. It is the AID
sent on the all-protected Hercules banner, where the two clients legitimately
disagree because s3270 has a hardcoded `Wait(InputField)` in `stdinscript.c:437`
before it reads any command, so it is often still blocked on the banner when we
have already moved on. Both forms are correct per x3270's own `ctlr.c:796-830`
(AID + `ENCODE_BADDR(cursor_addr)`, then only modified fields): `7d 40 40` for a
screen with no modified field, `7d 5b 60 11 5b 60` for the logo's field at 1760.

The five records this comparison exists to check — typed LOGON, Enter on a
modified-but-empty field, Clear as a short read, LOGOFF — all match.

Drive s3270 with the `C:` host prefix (`C:127.0.0.1:3270`). Without it s3270 adds
its login-macro `Wait(InputField)` and hangs outright on banner runs, producing
zero inbound records; `compare-conformance.mjs` warns in that case, and the
warning must not be read as a regression.

s3270 4.5ga6 is built locally at `~/src/suite3270-4.5`, so this needs no second
machine. Both clients drive paired scripts against the same host:

```sh
S=~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270
$S -model 3278-2 -trace -tracefile /tmp/ref.trace 127.0.0.1:3270 \
    < packages/cli/scripts/conformance-vm.s3270
node packages/cli/dist/main.js -insecure < packages/cli/scripts/conformance-vm.txt > /tmp/ours.log
node packages/core/tools/compare-conformance.mjs /tmp/ours.log /tmp/ref.trace
```

The matched records cover Enter with typed field data, Enter on a
modified-but-empty field, Clear (a short read — AID byte alone), and LOGOFF.

**Both scripts MUST end with LOGOFF**, and the session must actually reach a
state where `LOGOFF` can be typed — see the `MORE...` trap below. A leftover
logged-on account makes the next run fail, and it makes s3270 hang outright.

**Correction, 2026-08-17: `restart` has nothing to do with the account being
already logged on.** That claim was in this document, in both conformance
scripts, and in HANDOFF.md, and it was wrong. `restart` is simply CP's reply to
any token it does not recognize as a command at `CP READ`. Verified directly:
typing `FOOBAR` at `CP READ` produces `restart` too, on a freshly logged-off
account. The observed `restart` was CP rejecting the *password* as a command,
because the password had arrived at a `CP READ` prompt — see below.

**Excluded from the comparison, deliberately:** telnet negotiation. s3270 always
advertises `IBM-3278-2-E` and has no flag to suppress TN3270E, so the
terminal-type strings differ by design. The 3270 datastream is what stage 1
implements and what is compared. This difference goes away when TN3270E lands.

## The logon sequence — resolved 2026-08-17

**`CP READ` vs `VM READ` was never a client bug. It was a bug in the recording
script, and the client had been correct all along.** We now reach CMS `Ready;`
and log off cleanly, verified repeatedly. Three host behaviors caused it, none of
them guessable from the datastream alone.

### 1. Three screens arrive in 4 ms, and the first Enter is consumed dismissing them

On connect this host sends **three** records back to back, with no input required,
measured 8 connections out of 8:

| t | record |
|---|---|
| 0.003 s | Hercules/Aethra banner — 19 fields, **all protected** |
| 0.004 s | `EraseWrite` … `SF(0x4d) IC` at 1759 — the real input field |
| 0.005 s | `Write` overlaying the VM/370 logo art |

So the banner is always sent and is then wiped 1 ms later. Which screen a client
appears to "start" on is purely a race against that 1 ms, and `Wait(Settle)`
usually lands after all three.

The Enter that follows is consumed dismissing this screen and **its text is
discarded**. The old script typed `LOGON CMSUSER` as its first input, so the LOGON
was thrown away. Everything after was off by one: what the script thought was the
password arrived at a fresh `CP READ` as a command, CP answered `restart`, and no
password prompt ever appeared. Hence `CP READ` forever.

The fix is two Enters after connect, before typing anything.

**A retracted claim, kept as a warning.** An earlier version of this section said
the host "sends nothing at all until it receives an AID", citing a probe that
waited without typing and never saw the field screen, six runs out of six. That
probe script had no `Trace(on)` line, so it was grepping a log containing zero
trace records — it could only ever report "never", whatever the host did. The
timings above come from traced runs and contradict it. Two lessons, both already
learned once on this project: a probe that reports the *absence* of something must
first be shown capable of reporting its presence, and "reliably fast is not
synchronous" cuts both ways — a 1 ms window looks like solid ground until it
doesn't.

### 2. `Wait(InputField)` cannot work on the first screen

The banner is 19 fields, **all protected** — no input field exists on it, and the
host will not send one until it gets an AID. So `Wait(InputField)` here can only
burn its full timeout, emit an `error`, and let the keystroke fire on the way
past. Use `Wait(Settle)`.

### 3. `MORE...` silently eats input

CMS pauses with `MORE...` in the OIA when output fills the screen, and the
welcome banner does exactly that. **We transmit into it** — confirmed on the wire:
a probe typed `ZZTESTZZ` at `MORE...`, our client sent it (`> 7d 5b e8 ... e9 e9
e3 c5 e2 e3 e9 e9`), the host echoed it into the screen buffer, and CMS discarded
it as a command. That is what swallowed the `LOGOFF` and left the account logged
on for the next run. Send `Clear` to release `MORE...` first.

The proof that the fix reaches CMS rather than merely surviving: `QUERY TERMINAL`
is a CMS command, and it now answers `AUTOCR OFF, MORE 050 010, HOLD ON,
TIMESTAMP OFF` instead of `DMKCFC001E ?CP: QUERY`.

### What this cost, and the lesson

The handoff had concluded "our datastream is byte-identical, so the difference is
timing or sequence, not content" and asked the user to investigate the host. Both
halves were wrong in an instructive way. The datastream *was* byte-identical, and
the conclusion drawn from that was still false — because the comparison that
produced it (`conformance-vm.s3270`) **never sends a password at all**; it presses
a bare Enter at the prompt. It could not have been evidence about the logon
sequence either way. Check that a comparison exercises the thing you are
attributing to it.

The user's answer settled it in one line: the normal interactive flow shows no
`restart` anywhere, which made it a symptom rather than background noise.

### Freeing a held TSO userid on TK5

**`/c u=<userid>` at the MVS operator console. Confirmed by the user, 2026-09-29.**

A run that does not reach `LOGOFF` leaves the TSO address space alive, and the next logon draws
`IKJ56425I LOGON REJECTED, USERID HERC01 IN USE` on screen / `IKJ606I TSOLOGON REJECTED. USERID,
HERC01,IN USE` on the console. The console is the terminal running Hercules with `conf/tk5.cnf`;
MVS commands are passed through it with a leading `/`:

```
/c u=herc01
```

**An agent can reach this console too, through Hercules' HTTP server (measured 2026-12-24).** On
`127.0.0.1:8038`, `cgi-bin/tasks/syslog` shows the console log, and POSTing `command=/c u=herc01`
to it runs the command. It freed three holds in *15d piece C1*. That page is TK5's console: its
log is MVS's. *Reading the Hercules console log* below is about VM/370's Hercules and its
controlling terminal. Whether that instance also has an HTTP console was not checked.

**WHY A FRESH LOGON CANNOT FIX IT, so nobody spends another twenty minutes on this.** Logging on
again is *refused*, not reconnected — unlike VM/370, where a held account reconnects and lands you at
`CP READ` (the trap `transfer-vm.txt` documents). And **`LOGOFF` typed at the `Logon ===>` prompt is
read as a USERID**, answering `IKJ56420I USERID LOGOFF NOT AUTHORIZED TO USE TSO`. So there is no
in-band escape: it has to be the console.

**WHAT THE CONSOLE LOG SHOWS, and it explains the hold rather than just reporting it.**
`log/hardcopy.log` in the TK5 directory is the console hardcopy and is readable after the fact (the
live console is Hercules' controlling terminal, which an agent cannot read — see the next section):

```
4000 19.46.15 TSU  19  IEF125I HERC01 - LOGGED ON - TIME=19.46.15
4100 19.48.29 TSU  19  IKT108I HERC01 RECEIVE ERROR,...,WAITING FOR RECONNECT CUU0C0
4080 19.48.36         IKJ606I TSOLOGON REJECTED. USERID, HERC01,IN USE
```

**`WAITING FOR RECONNECT` is the state to recognize:** TCAM is holding the address space open for a
terminal that went away, which is exactly what a script that dies mid-session produces. JES2 sees it
as a job (`TSU 19`), so `/$CJ19` reaches the same address space if the userid form is refused.

**`/FORCE U=<userid>` EXISTS AND IS A LAST RESORT, not a stronger synonym.** It can leave enqueues
held and datasets allocated, which is a worse state than a stuck userid. Try `/c u=...` first, then
`/c u=...,dump`, and only then `FORCE`.

**Reaching `LOGOFF` is cheaper than any of this**, which is why every committed TSO script ends with
one and says so in its header — and why `Wait(Unlock)` after each `Transfer()` matters: without it the
script loses its tail, including the `LOGOFF`.

### Reading the Hercules console log

The user's console log for a healthy interactive logon looks like:

```
/19:54:56 GRAF 2C8 LOGON  AS CMSUSER  USERS = 005
```

Useful for confirming the host's own view: a clean `LOGON AS`, no `HCPxxx` error,
and a timestamp that should match the `LOGON AT` on the screen. `GRAF 2C8` is the
real 3270 device. Every connection we made landed on that same device — `QUERY
CONSOLE` answers `CONS 009 ON GRAF 2C8` (009 is VM's virtual console address), 6
runs out of 6 — so device assignment is *not* a variable to chase here.

**You cannot get timestamps on the live console, so design around it.** `logopt
TIMESTAMP DATESTAMP` exists (`hsccmd.c:920-983`) and is worth setting, but
**tested: it does not change what the interactive console displays** — the
`HHCxxxxx` lines stay unstamped there. It affects `log.txt`, which is not written
until the Hercules session exits. Only CP's own `LOGON`/`LOGOFF` lines carry a time
on the console, because those come from CP rather than from Hercules' message layer.

Two things follow, and they make console correlation tractable:

- **Match on client ID, not on position.** `HHC02915I client NNN` numbers increment
  per connection, so a labeled run maps cleanly onto them (302, 303, 304, 305 for
  four connections) with no timestamps needed at all.
- **Bracket each action with something CP timestamps.** A `LOGON`/`LOGOFF` pair is a
  visible anchor, so ask ordering questions — "which client IDs fall between this
  LOGON and that LOGOFF" — rather than wall-clock ones.

Also note Hercules writes this log to its controlling terminal (its stdout is a
pipe), so an agent cannot read it. It has to be pasted. Ask for a paste of a
*bounded, labeled* run rather than asking the user to count events by eye.

**The console log only ever confirms success, never diagnoses failure.** Per the
user: there is no message for an incorrect password — you simply never get the
`GRAF ... LOGON` line. So its evidential value is one-directional. `LOGON AS`
present means the logon worked; absent means only "no logon happened", which is
equally true of a wrong password, a discarded LOGON command, and a client that
never sent anything.

This is worth stating because that log was one of the two questions the previous
session escalated to the user and then blocked on. It could not have distinguished
the actual cause (the LOGON being discarded by the dismissal screen) from the
suspected one (a rejected password). The console log is a good confirmation tool
and a poor differential one — reach for a trace instead. Note also that Hercules
writes it to its controlling terminal, not to a file, so an agent cannot read it
without the user pasting it.

**Two testing lessons worth keeping:**

- Appending repeated runs to one log file made the evidence unreadable — 31
  "replies" for 15 commands, with a whole disconnected run hiding at the top.
  Use a fresh file per run.
- A probe that connects and samples immediately sees only the first record. This
  host reliably sends three within 5 ms, but "reliably fast" is not "synchronous";
  an 8-connection probe that waited 2.5 s each time was 8-for-8 consistent where
  a no-wait probe looked random.

---

## TUI and color results — 2026-08-25

Task 14 of `docs/superpowers/plans/2026-08-19-tui-and-color.md`. **Both hosts, both
driven through the TUI itself, both logged off cleanly.** Terminal was a pty at
25×80, `TERM=xterm-256color`, `--colors 256`.

### What was verified, and how

Driving is scripted, not hand-typed: `packages/tui/scripts/live-drive.py <tk5|vm>`,
password from `TN3270_PASSWORD` and userid from `TN3270_USER`. An agent has no
terminal, and a script is better anyway — every step waits for **text the host
sent** rather than for a delay, because the keyboard is locked until the host
writes and anything typed early is correctly refused.

**VM/370 CE on 3270, as CMSUSER — 10 of 10 steps.** CMS answered `QUERY DISK A`
itself, which is the proof that CMS and not CP is reading:

```
Ready; T=0.01/0.01 00:03:01
QUERY DISK A
Label  CUU M  Stat  Cyl Type Blksize   Files  Blks Used-(%) Blks Left  Blk Total
CMS191 191 A   R/W  115 3350  800          6        109-00      65422      65531
Ready; T=0.01/0.01 00:03:08
```

and CP closed with its own accounting, which is what shows the host understood our
inbound stream rather than merely tolerating it:

```
CONNECT= 00:00:14 VIRTCPU= 000:00.10 TOTCPU= 000:00.24
LOGOFF AT 00:03:14 GMT TUESDAY 08/25/26
```

**MVS 3.8j TK5 on 3271, as HERC04 — 8 of 8 steps.** The ISPF primary option menu
rendered fully — `USERID : HERC04`, `TERMINAL : 3277`, `PANEL : ISP@PRIM`,
`SYSTEMID : TK5R`, `RELEASE : V2.2.000` — then `X` reached TSO `READY`, `LOGOFF`
returned the VTAM panel, and **HERC04 was confirmed free afterwards** by a separate
logon that got the password prompt rather than `IN USE`.

### Color: five distinct foregrounds live, where the default map can produce four

Via the CLI, `record-mvs.txt` with `-model 3278-2-E`, counting `ScreenJson`'s
`resolved` array at the ISPF menu — 1920 cells, 84 fields, 24×80:

| color | cells |
|---|---|
| green | 779 |
| turquoise | 416 |
| white | 339 |
| neutral-white | 322 |
| blue | 64 |

**Five, and two of them — turquoise and neutral-white — are not in
`DEFAULT_COLORS` at all**, so they can only have come from the host's SA/SFE
extended attributes. That is the live counterpart of the fixture test, and it is
the gap this whole stage existed to close. Background was `neutral-black` for all
1920 cells and no cell carried highlighting.

The TUI drew the same panel with 4 of those 5 as 256-color cube indices — 46
green, 51 turquoise, 188 neutral-white, 231 white — blue being absent from the
panel state captured. Reconstructed from the ANSI stream, so this is what a user
would actually see.

**The fixture replay still reproduces its own numbers exactly** (28 fields; white
793, blue 618, red 329, neutral-white 144, yellow 36), so color resolution has not
moved. Those differ from the live figures above only because the replay ends on a
different screen — the Hercules banner, not the ISPF menu. Checked rather than
assumed, after the live/fixture mismatch first looked like a regression.

### `zti` comparison — PARTIAL, and do not read more into it than it says

Established: **`zti` emits 24-bit truecolor (`38;2;r;g;b`), never 256-color
indices**, and its palette is its own — its green is `(35,215,47)` where ours is
`(0,255,0)`, its turquoise `(87,239,239)` where ours is `(0,255,255)`. On a VTAM
logon panel it used six foregrounds: green, white, turquoise, red, blue, yellow.
Differing RGB is expected and not a defect; the manual fixes which color each code
IS, not its chromaticity, and `palette.ts` already documents ours as a deliberate
choice.

**A cell-by-cell comparison was NOT completed.** Two reasons, both worth knowing
before anyone repeats this:

1. Those six colors are tallied over `zti`'s **whole byte stream**, which includes
   its OWN interface chrome, not just host cells. It is not a count of one panel.
2. Comparing properly means reconstructing `zti`'s screen as well, and `zti` is a
   curses application using relative cursor motion, so the small absolute-only
   parser in `live-drive.py` is not sufficient for it.

So: `zti` renders host color and uses truecolor. Whether every cell agrees with
ours is **still unverified**. Two traps if you take it up: `zti` does **not**
autoconnect from `SESSION_HOST` — it waits at its own prompt for `goto <host>`, and
a capture that misses this records a couple of hundred bytes and zero color, which
looks like a real negative result — and parsing SGR parameters naively will read the
`35` of `38;2;35;215;47` as ANSI magenta. Both of those happened here.

### Things that cost time, all of them mine and not the client's

1. **You cannot grep a diffing renderer's output stream.** `TerminalRenderer` emits
   only changed cells, so on-screen text is not contiguous in the byte stream — a
   redrawn `USERID` can arrive as `USER`, a cursor move, then `ID`. Substring
   matching found panels on the first full paint and lost them on every later diff.
   The harness reconstructs a 25×80 grid and searches that.
2. **An escape sequence splits across reads.** A chunk ending on a bare `\x1b` left
   the next chunk's parameters written into the grid as text, producing a panel line
   that literally read `[38;5;188;48;5;59m  Summary of changes made in TK5`. The
   client was correct; the parser needed to hold incomplete tails over.
3. **TSO has THREE more-output prompts before ISPF, not two** — welcome banner,
   fortune cookie, and the fortune's own `***`. A fixed count timed out staring at
   ASCII cat art. Loop Enter until no `***` remains; do not count them.
4. **`MORE...` eats input, so Clear goes BEFORE the command, not after.** The flow
   sent `QUERY DISK A` and then cleared, so the QUERY was swallowed and the step
   timed out on a screen that plainly read `MORE...`. Already documented in
   HANDOFF.md; re-learned anyway.
5. **Never match the bare string `CMS`** — it matches the userid `CMSUSER`, firing
   steps before CMS is ready. That put a Clear in early, left the session at `CP
   READ`, and got `DISK NOT LOGGED ON` from CP, which looked like a client fault.
   Match `Ready;`, `MORE...` or `CP READ`.
6. **`X` only exits ISPF from the Option field.** Sent from elsewhere ISPF answers
   "Enter END command to terminate ISPF" and stays; the teardown now sends PF3,
   which IS END and works from any panel.

### The TK5 flow, reproduced three times — and a stranding that has been cleared

**Reproduced 8 of 8 steps on HERC04, then HERC01, then HERC02**, identical each time
including "drained after 3 Enter(s)", and **the userid was verified free after every
run** by a separate logon that got the password prompt rather than `IN USE`. So the
clean logoff is a property of the flow, not a lucky run.

**HERC01, HERC02 and HERC03 were stranded** by the earliest runs — quitting the TUI
does not log off, and the harness had no teardown yet, so each failure held one. They
answered `IKJ56425I LOGON REJECTED, USERID ... IN USE`, did not time out over the
session, and **the user cleared them from the MVS console on 2026-08-25**. Nothing
reachable from a TN3270 client will clear them, so that console is the recovery route
if it happens again. All four userids are free as of that clearing.

The harness now always attempts a logoff when it got as far as sending a password.

**And a reporting bug fixed in the same pass, because it was actively misleading:**
the teardown used to run even on a fully successful flow, typing PF3/LOGOFF into the
already-post-logoff VTAM panel; that disturbed the screen, its own check then failed,
and the run printed `logoff NOT confirmed` **on runs where the account was
independently verified free**. A flag that cries wolf on success trains the reader to
ignore it, which is worse than not having it. The teardown is now skipped when the
flow completed, since the flow's last step already confirms the logoff.

Once it stopped disturbing that final screen, the post-logoff VTAM panel showed **five
foreground colors** of its own — blue 332, white 124, red 113, neutral-white 93,
yellow 32 — a second live screen exceeding the four-color default map.

## Packaging and TLS against a real TLS host — reported by the user 2026-11-08

**Packaging.** The user ran the native artifacts by hand. On an **Apple Silicon** Mac the fully
unsigned build runs once permitted through System Settings → Privacy & Security → *Open Anyway*
(Gatekeeper, as expected; cumbersome but not refused — which answers the open question of whether
an unsigned `arm64` app launches at all). Linux arm64 (the `.deb`), Linux x64 (the AppImage) and
Windows 11 all just run. **Every launch went through the Connect dialog.** The Mac and Windows
launches were from the icon; the two Linux boxes have the X libraries but no desktop environment,
so those were a direct invocation of `tn3270-gui` and of the AppImage from a shell — a
double-click from a Linux desktop file manager is the one launch path still unexercised.

**TLS.** Works against `pubvm.org`, a public VM/SP 5 or VM/ESA 2.4 system: port 23 is
plaintext, port 623 is TLS. Guest credentials are printed in its logon banner; keep them out of
the repo. Checked from this box the same day with `openssl s_client`: TLS 1.3, `CN=pubvm.org`
issued by Let's Encrypt `YE2`, `Verify return code: 0` — so a run with no flags exercises the
default **chain-verified** path, which until now had only been tested against our own proxy and a
generated CA via `-cafile`. The leaf expires 2027-01-10 and will be renewed.

**It is not a TN3270E witness.** A raw probe of port 623 (answering `WILL TTYPE`, sending
`IBM-3278-2-E`) got `DO TTYPE`, `SB TTYPE SEND`, `DO`/`WILL EOR`, `DO`/`WILL BINARY` and then a
Read Partition Query (`f3 00 05 01 ff ff 02`) followed by the logon screen — the host never
offered `DO TN3270E`. The "modern z/OS or z/VM" witness for TN3270E, `IBM-DYNAMIC` and BIND is
still owed. What `pubvm.org` does give us is a newer VM to check the query reply, alternate
models and `IND$FILE` against.

## Connect dialog retry and the TUI prompt — verified live 2026-11-09, branch `connect-retry`

Specs: `docs/superpowers/specs/2026-11-08-connect-dialog-retry-design.md` and
`docs/superpowers/specs/2026-11-08-tui-connect-prompt-design.md`. Offline coverage:
`packages/gui/scripts/connect.mjs` (7 cases) and `packages/tui/scripts/pty-smoke.py --prompt`.
Driven here against the user's Hercules hosts (VM/370 CE on 127.0.0.1:3270, TK5 MVS on
127.0.0.1:3271; both open with `IAC DO TERMINAL-TYPE`) and against `pubvm.org`. Nobody logged
on; every run stops at the host's first screen.

**TUI, in a real pty, `node packages/tui/dist/main.js` with NO arguments** (driver: a Python
`pty.fork` script answering each prompt only once its Nth occurrence has appeared — a first
version matched round 1's still-buffered prompts in round 2 and typed ahead of the questions,
which readline then dropped; that was the script, not the client):

| Host | Round 1: TLS `Y` | Round 2: `n` | Exit (Ctrl-]) |
|---|---|---|---|
| VM, :3270 | `Answer n to TLS: 127.0.0.1:3270 accepted the connection but never completed a TLS handshake...` at 10.6 s | full screen, `VM/370` drawn | 0 |
| MVS, :3271 | the same wording, at 10.5 s | full screen, the TK5 logon panel | 0 |
| `pubvm.org:623` | (TLS default, one round) connected; `Connecting to pubvm.org:623...`, the VM logon screen drawn | — | 0 |

**GUI, the Connect dialog driven through `TN3270_GUI_CONNECT` under Xvfb** (two presses, TLS
ticked then unticked; screenshot via `TN3270_GUI_SHOT` once live):

| Host | Press 1 (TLS) | Press 2 (no TLS) | Screen |
|---|---|---|---|
| VM, :3270 | error line `Untick TLS in the Connect dialog: 127.0.0.1:3270 accepted the connection but never completed a TLS handshake...` at +10.0 s; dialog stayed open | connected; `connect: dialog closed` 0.1 s later | VM/370 CE V1 R1.2 logo, `RUNNING VM370CE` |
| MVS, :3271 | the same, at +10.0 s | connected, dialog closed | TK5 logon panel (`Terminal CUU0C0`, `Logon ===>`) |
| `pubvm.org:623` | one press, TLS ticked: connected in 0.1 s, dialog closed | — | the PUBNET System Menu |

The PUBNET menu is worth recording: `pubvm.org` is a front end offering two systems, `1 PUBVM,
VM/IS 5 (VM/SP 5)` and `2 DANVM1, VM/ESA 2.4.0` — which is why the user described it as "VM/SP 5
or VM/ESA 2.4".

**Not reachable against these hosts: the `N:` (no-TN3270E) prefix through a retry.** Neither
Hercules system ever offers TN3270E (measured 2026-08-27, above), and `pubvm.org` does not
either (2026-11-08), so whether the client offers it cannot be seen on any wire available here.
It is covered at unit level (`packages/gui/test/connectAttempt.test.ts`: `N:host1` failing, then
`host2`) and is owed against a host that really negotiates TN3270E.

**Still owed, by the user:** on macOS, that `Cmd-V` pastes into the Connect dialog's Host field on
a retry. The risk was found by CODE REVIEW, not observed: before the fix, the session's app menu
was installed on the first press, while the dialog stayed open for retries, so its paste
accelerator would have sent `Cmd-V` into the session. `main.ts` now installs the menu only after
the first successful connect (`goLive`), and gates everything else on `live`; no harness here can
deliver a real macOS paste event to prove it.

## TLS against both hosts — verified 2026-08-25

Neither Hercules system can speak TLS, so TLS is tested by putting a terminating proxy in
front of one. The proxy is in-repo (`packages/cli/scripts/tls-proxy.mjs`) rather than
stunnel or socat because neither is installed here and there is no root to install them —
and because the unit tests need to start it themselves on an ephemeral port with a
just-generated certificate.

```sh
node packages/cli/scripts/gen-test-certs.mjs /tmp/livetls
node packages/cli/scripts/tls-proxy.mjs --to 127.0.0.1:3270 --listen 19270 \
    --cert /tmp/livetls/cert.pem --key /tmp/livetls/key.pem &   # VM/CE
node packages/cli/scripts/tls-proxy.mjs --to 127.0.0.1:3271 --listen 19271 \
    --cert /tmp/livetls/cert.pem --key /tmp/livetls/key.pem &   # TK5

printf 'Connect(127.0.0.1:19271)\nWait(InputField)\nAscii()\nQuit()\n' |
  node packages/cli/dist/main.js -cafile /tmp/livetls/cert.pem -model 3278-2-E
```

**Certificates are generated, never committed.** A committed certificate expires and turns
a green suite red on a date nobody chose, in a commit that did not touch TLS.

**No logon is performed.** Reading the opening screen proves the transport, and staying
out of `LOGON` avoids handing the VM reconnect trap to the next run — see *The logon
sequence*.

Five results, all with the client's own binaries, not `openssl s_client`:

| What | Result |
|---|---|
| VM/370 CE via proxy, `-cafile` | connected, verified; screen went formatted, 22 fields, `RUNNING VM370CE` |
| MVS 3.8j TK5 via proxy, `-cafile` | connected, verified; full turnkey banner rendered |
| TK5 via proxy, `-cafile`, **TUI** in a pty | banner drawn in 256 color, no TLS diagnostics |
| `-insecure` straight at `:3270` | connected exactly as before TLS existed |
| default TLS straight at `:3270` | **failed in 10.013 s** with the `-insecure` message |

That last row is the one worth keeping. A plaintext host does not refuse a TLS handshake,
it goes quiet — Hercules sends `IAC DO TN3270E` and waits, and OpenSSL reads the leading
`0xff` as a record content type and blocks for a length that never arrives. Without the
handshake deadline this is an indefinite hang with no output, which is why the deadline is
part of the design rather than a refinement of it. Pointing default TLS at the *proxy*
without `-cafile` is the other half of the check: it is refused for a self-signed
certificate, which is what proves verification is genuinely on.

## Model 4 (43x80) on VM/CE — verified 2026-08-25

**THE HOST DOES NOT ADAPT TO US. `-model` MUST MATCH THE DEVICE DEFINITION.**

VM/370 takes a display's geometry from **DMKRIO**, its own real-I/O configuration,
not from our TELNET TERMINAL-TYPE negotiation. So on a device DMKRIO defines as a
3278-4, VM sends a 43-row screen whatever we advertise, and a model-2 client does
not degrade gracefully — it ends up with a locked keyboard and no fields:

```
$ node packages/cli/dist/main.js -insecure          # i.e. IBM-3278-2
data: timed out waiting for InputField
E U U C(127.0.0.1) I 2 24 80 0 0 0x0 30.003         # E = error, 0 fields

$ node packages/cli/dist/main.js -insecure -model 3278-4
U F U C(127.0.0.1) I 2 43 80 41 0 0x0 0.010         # 43x80, 41 fields
```

Field 1 is the keyboard state and fields 7-8 are rows and cols, so those two status
lines are the whole story. This is the reverse of the usual worry: the risk is not
claiming a model the host will not honor, it is failing to claim the model the host
already assumes.

**Getting a model-4 device in the first place is a Hercules config change.**
`vm370ce.conf` ships with two pools of displays, and out of the box the attachable
ones are 3277s — which have no alternate size at all, so no `-model` could have
helped. The 3278-4s at `01C0`/`02C0`/`03C0` are commented out:

```
# 00C0.32 3270  MOD2      <- 3277s in DMKRIO; comment OUT
# 01C8.7  3270  MOD2      <- likewise
01C0.7  3270    MOD4      <- 3278-4s in DMKRIO; uncomment
02C0.7  3270
03C0.7  3270
```

Commenting out the 3277 pool is not optional tidiness. **A plain TN3270 client cannot
request a device address** — that needs TN3270E device names, which is stage 2b — so
Hercules assigns the first free device and we have no say. Leaving only model-4
displays attachable is what makes the assignment deterministic. Requires a shutdown
and re-IPL.

TUI results at 43x80, driven over a pty:

| Window | Result |
|---|---|
| 46 rows | all 43 screen rows drawn, plus hint, border and OIA — terminal rows 1-46 |
| 30 rows | refuses with "terminal too small", draws no partial screen |

43 rows needs a 46-row window for the full frame. The refusal is the designed
behavior, not a limitation: a clipped 3270 screen hides the host's data.

### EWA is live-verified, and VM sends EW then EWA

`-model 3278-4-E` against VM/CE, whole session traced. Everything we sent was
telnet negotiation — `ff fa 18 00 "IBM-3278-4-E"` and nothing else — and the host
sent exactly two 3270 records:

| Received | Command | Effect |
|---|---|---|
| `f5 42 ...` | Erase/Write | the VM logo, at the DEFAULT 24x80 |
| `7e c2 ...` | Erase/Write **Alternate** | switches to the ALTERNATE 43x80 |

So the architected default-then-alternate sequence happens on a real host in one
session, both halves of the switch fire, and the result is 43x80 with 41 fields and
**zero program checks**. This is the live proof the alternate-size work previously
lacked; before this it was verified only from host bytes fed to a Session in a test.

**The Query Reply is still NOT exercised live.** `-E` claims extended data stream, and
the expectation was that it would invite a Read Partition (Query) — it did not. VM/370
never asked, and we sent no 3270 records at all. So the default/alternate pair now
reported in Usable Area, BUFFSZ and Implicit Partition remains unit-tested only. A host
that queries is still wanted; TSO is the likely candidate, since it is what forced `-E`
in the first place.

## TN3270E harness validation — 2026-08-27

**Neither Hercules system speaks TN3270E, so there is no live host to test stage 2b
against.** Measured by completing full telnet negotiation against both and logging
every option: each opens `IAC DO TERMINAL-TYPE`, goes on to BINARY and EOR(25), and
never mentions option 40 — whether we answer `WILL` or `WONT`. VM/370 953 bytes, MVS
TK5 2901 bytes.

So the counterparty was built: `packages/cli/scripts/e-server.py`, the same move
`tls-proxy.mjs` made rather than installing stunnel.

**THE HARNESS IS VALIDATED AGAINST REAL s3270 BEFORE IT IS POINTED AT OUR CLIENT**, and
that order is not interchangeable. A harness never shown to satisfy a known-good client
cannot tell us which side is wrong when ours fails. See lesson 8 in `docs/HANDOFF.md` —
"a mimic of the real system is a hypothesis, not evidence" — which took four attempts to
learn on a different question.

```bash
S=~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270
python3 packages/cli/scripts/e-server.py --port 4941 --grant responses,sysreq &
sleep 1.2
printf 'Wait(3270Mode,8)\nWait(InputField,4)\nString(HI)\nEnter\nWait(0.5)\nQuit\n' \
  | $S -model 3278-2 C:127.0.0.1:4941
```

The `C:` prefix is required or s3270 hangs on the connect screen (`stdinscript.c:437`).
For our own client use `-insecure`: the harness speaks plaintext and TLS is on by
default.

### Results, s3270 4.5ga6, six configurations

| # | configuration | s3270 reached 3270 mode | harness exit |
|---|---|---|---|
| A | `--grant responses,sysreq` | **yes** — inbound `00000000007d40c2c8c9` | 0 |
| B | `--grant bind-image,responses,sysreq --send-bind` | **yes** — identical inbound record | 0 |
| C | `--grant bind-image,responses,sysreq` (no BIND) | **NO** — write ignored, `Wait(3270Mode)` timed out | 0 |
| D | `--grant ""` (basic TN3270E, §9) | **yes** — a null function list is legal | 0 |
| E | `--reject device-in-use` | n/a — answered `IAC WONT TN3270E` and backed off | 0 |
| F | `--grant responses,sysreq --response-flag 2` | **yes**, and answered the response | 0 |

**C is the load-bearing measurement behind not requesting BIND-IMAGE.** Granted the
function and sent no BIND, s3270 never enters 3270 mode at all: the Erase/Write is
delivered and ignored. Granting it *with* a BIND works, and denying it works. Only
advertise-then-stay-silent hangs, so declining to ask is what makes that state
unreachable. x3270's rule is `telnet.c:2339`. **If C ever starts succeeding, the design's
premise has changed and stage 2b's function set should be revisited.**

**F gave a golden the RFC alone could not.** Asked for `ALWAYS-RESPONSE`, s3270 replied
with a 6-byte record: `02 00 00 00 00 00` — DATA-TYPE `RESPONSE` (0x02), REQUEST-FLAG
0x00, RESPONSE-FLAG `POSITIVE-RESPONSE` (0x00), SEQ-NUMBER `0x0000` copied from the
message being answered, then one data byte `0x00` = "successful completion". That is a
measured reference for our own response path, not a derivation from §10.4.1.

**E confirmed the backoff path on a real client**, which is what makes on-by-default
safe: a `DEVICE-TYPE REJECT` produced `IAC WONT TN3270E` and the session continued.

The negotiation itself, captured byte for byte, is in
`docs/superpowers/specs/2026-08-27-stage2b-tn3270e-design.md`. Note the asymmetric
operand order recorded there: the server sends `SEND DEVICE-TYPE` (`08 02`) and the
client replies `DEVICE-TYPE REQUEST` (`02 07`). Sending `02 08` made s3270 log
`DEVICE-TYPE ??8` and then stall — no reject, no error.

### Our client against the same harness — verified 2026-08-28

The second half, and the order was not interchangeable: the harness above was shown to
satisfy real s3270 **first**, so that a failure here could only be ours. Driven by
`packages/cli/scripts/drive-e.py`, which is committed and asserts on both the harness's
exit code and the wire log. Re-run it with:

```bash
npm run build                      # it drives packages/cli/dist/main.js
python3 packages/cli/scripts/drive-e.py
```

| # | configuration | our client | harness exit |
|---|---|---|---|
| 1 | `--grant responses,sysreq,contention-resolution` | **negotiated**, inbound `00000000007d40c31140c1c8c9` | 0 |
| 2 | `--grant ""` (basic TN3270E) | **negotiated** | 0 |
| 3 | `--grant responses` with `Connect("MYLU01,BACKUPLU@…")` | **negotiated as `MYLU01`** | 0 |
| 4 | `--reject inv-name` with the same LU list | tried `MYLU01`, then `BACKUPLU`, then `IAC WONT TN3270E` | 0 |
| 5 | `-tn3270e off` | refused, **without** asking for a device type | 0 |
| 6 | `Connect(N:…)` | refused identically, per connection | 0 |
| 7 | `--response-flag 2` (ALWAYS-RESPONSE) | answered `DATA-TYPE=RESPONSE` | 0 |

**Byte-comparable with s3270 where it should be, and different only where intended.**
Our `DEVICE-TYPE REQUEST` is `020749424d2d333237382d322d45`, identical to s3270's. Our
`FUNCTIONS REQUEST` is `0307020405` against s3270's `030700020405` — the same list with
BIND-IMAGE (`0x00`) removed, which is deliberate and is measurement C above. Case 1
pins that difference as an **absence**, because asserting our own bytes would not catch
us starting to ask for it.

**Case 4 is the one the unit tests could not give.** LU fallback needs a counterparty
that rejects: each name is offered in turn and only an exhausted list produces the
backoff. Both names appear in the log in the order written.

Two harness defects were found and fixed by writing the driver, and both would have
been read as client bugs:

- **`e-server.py` scored a correct refusal as a failure.** With neither `--reject` nor
  the new `--expect-refuse`, a client that answers `WONT TN3270E` — which is exactly
  what `-tn3270e off` and `N:` are for — exited 3 and printed `FAIL`. Cases 5 and 6 are
  the ones that need it. The same inversion had already been fixed once for `--reject`;
  this was the other route to a legitimate refusal.
- **The driver's own readiness probe stole the connection.** `e-server.py` serves
  exactly one client, so dialling the port to check it was listening was *accepted as*
  the client; the real client then got `ECONNREFUSED` while the log said something had
  connected. It failed all seven cases and looked like a client fault. It now waits for
  the server's own `listening on` line instead.

**One flake found and removed.** `Wait(3270Mode)` returns when option negotiation
finishes, which is before the host's Erase/Write carrying the field has arrived, so
`String()` intermittently failed as `input inhibited` — passing on one run, failing on
the next. Case 1 now waits for `InputField` as well. Three consecutive clean runs.

`-insecure` is mandatory on every case, and its absence is a **hang** rather than an
error, for the reason the TLS section records. That argv is pinned by
`packages/tui/test/harness-flags.test.ts` — both the flag constant and the spread that
passes it, each mutation-checked — so this harness cannot rot the way `pty-smoke.py`
and `live-drive.py` silently did when TLS went on by default.

## How Hercules device selection actually works — 2026-08-28

Prompted by the question "are MOD2 and MOD4 defined as LU names?". They are **group
names**, and they are **not** reachable via TN3270E. Two findings, one measured and one
from Hercules' own source.

### 1. Both hosts REFUSE TN3270E when offered — stronger than never offering it

Previously recorded as "neither host ever mentions option 40", which was true but only
covered the passive case. Probed directly with a raw socket:

| probe | VM/370 :3270 | MVS TK5 :3271 |
|---|---|---|
| connect and just listen | `ff fd 18` (DO TERMINAL-TYPE) | `ff fd 18` |
| send `IAC WILL TN3270E` (`ff fb 28`) first | **`ff fe 28` — DONT TN3270E** | **`ff fe 28`** |

So it is not that Hercules waits to be asked. **It says no.** A client cannot obtain
TN3270E from either host by any route, which closes off the possibility that our client
was simply failing to offer it — worth knowing, because "the host never offered" and "the
host refuses" have very different implications for whether the gap is ours.

### 2. The selector rides on the TERMINAL-TYPE string, not on an LU name

From `~/git/hyperion/console.c`, `negotiate_ttype()` at lines 2234-2246:

```c
s = strchr( tn->ttype, '@' );                        /* '@' in the TERMINAL-TYPE string */
if (s && strlen( s ) < sizeof( tn->tgroup ))
    strlcpy( tn->tgroup, &s[1], sizeof( tn->tgroup ));   /* after @ = GROUP name */
if (s && sscanf( s, "@%hx%c", &devnum, &c ) == 1)        /* ...or a hex DEVICE NUMBER */
    tn->devnum = devnum;
```

and its header comment: *"An optional device number suffix (example: `IBM-3270@01F`) may be
specified to request allocation to a specific device number."* The group is matched against
the third token of the device statement in `vm370ce.conf` (`dev->filename`, compared at
`console.c:2940`), which is where `MOD2` and `MOD4` come from.

**So this is a Hercules extension carried in the terminal type, and it needs no TN3270E at
all.** Our client already sends it with no code change:

```bash
node packages/cli/dist/main.js -insecure -model 3278-4-E \
    --terminal-type 'IBM-3278-4-E@MOD4' ...
```

traced as `TERMINAL-TYPE IS IBM-3278-4-E@MOD4`, and the host answered with `7e` — Erase/
Write **Alternate**, the 43-row path — with zero program checks.

**It demonstrably steers**, which is the part worth checking rather than assuming: `@MOD2`
reached a formatted 22-field panel while `@MOD4` and `@01C0` both reached a device that
presented differently (0 fields), and no suffix behaved like `@MOD2`. Three distinct
outcomes from three selectors is selection, not luck.

**THIS CORRECTS AN EARLIER CONCLUSION IN THIS FILE AND IN HANDOFF.** The note that "a plain
TN3270 client cannot request a device address (needs TN3270E device names), so Hercules
takes the first free device, and selecting a geometry means configuring which displays are
attachable" is **wrong**. You can choose at connect time with `@group` or `@devnum`, and no
config editing is needed to pick between the 3277 pool and the 3278-4s.

### The group selector works on MVS TK5 too, and the "0 fields" lead is EXPLAINED

TK5 defines groups in its own config: `03C0`-`03C7` are group **TCAM**, `00C0`-`00C6` have
no group, and `0010` is group **CONS** — the operator console. Selectors behave the same way:

| terminal type | MVS TK5 result |
|---|---|
| `IBM-3278-2-E` (no suffix) | formatted, **22 fields**, unprotected |
| `IBM-3278-2-E@TCAM` | formatted, **0 fields**, protected |
| `IBM-3278-2-E@00C1` | formatted, **0 fields**, protected |

**`@CONS` was deliberately NOT tried:** `0010` is the Hercules operator console, and seizing
the master console of a running MVS could disrupt the system. Worth knowing it is reachable;
not worth finding out by accident.

**This explains the 0-field observation, and the evidence was already in hand.** The
hypothesis was that an `@` suffix defeats geometry resolution — but on VM, **`@MOD2` also
carries a suffix and yielded a normal 22-field panel.** So the suffix parses fine, and 0
fields tracks **which device you land on**, not how you asked for it: the host's logon
process is painting one device, and the others sit idle with nothing on them. On MVS,
`@00C1` is the same device *type* as the working `00C0` and still shows 0 fields, which fits
the same reading.

**So there is no client defect here.** What remains is a host-behavior question, not ours:
whether VTAM/CP paints a logon panel on a device only when configured to. Selecting a device
you can actually log on to means picking one the host is driving — on VM that is what makes
`@MOD4` interesting only once DMKRIO drives `01C0`.



With an `@`-suffixed terminal type, `@MOD4` and `@01C0` reported **0 fields** where `@MOD2`
reported 22, and the status line said model 2 / 24x80 despite `-model 3278-4-E`. The
obvious hypothesis — that the `@` suffix defeats geometry resolution — **was tested and is
not supported**: calling `resolveAlternateSize` directly returned `undefined` for the plain
`IBM-3278-4-E` case too, which means that ad-hoc call used the wrong option shape rather
than exposing a defect. EWA is live-verified elsewhere in this file, so the real code path
works. **Unresolved: whether 0 fields on a MOD4 device is a real client problem or just the
logon panel that device happens to present.** Start by reading how `main.ts` builds
`typeOpts` for `resolveAlternateSize`, then re-run the three selectors and compare screens
rather than status lines.

## Stage 2b strict addition, live against VM/370 — verified 2026-08-28

**Closes the one success criterion stage 2b had to leave open.** VM/CE 1.2 on
`localhost:3270`, `-model 3278-4-E`, four runs, **no logon in any of them** — the
negotiation is all this needs, and not logging on means the VM reconnect trap is never
armed for the next run.

| run | bytes sent | bytes received | vs the default session |
|---|---|---|---|
| default (TN3270E **on**) | 140 | 1806 | baseline |
| `-tn3270e off` | 140 | 1806 | **identical** |
| `Connect(N:127.0.0.1:3270)` | 140 | 1806 | **identical** |
| `Connect("MYLU01,BACKUPLU@127.0.0.1:3270")` | 140 | 1806 | **identical** |

So stage 2b **is** a strict addition on this host: with TN3270E on by default, a host that
never offers option 40 gets exactly the bytes it got before the stage existed. No
`ff fa 28` subnegotiation appears in any run, and **the LU names never reach the wire** —
correct, because `CONNECT` is only ever sent inside a TN3270E negotiation that never
happens here. That last one matters: an LU list leaking into a plain session would be a
protocol violation invisible to every unit test.

Confirmed again, since it is the reason 2b has no live path: **VM opens `ff fd 18`** — DO
TERMINAL-TYPE, option 24 — then BINARY (`00`) and EOR (`19`), and never mentions option 40.

**METHODOLOGICAL TRAP, and it nearly produced a false failure.** A line-by-line diff of
two traces reported differences in the `N:` and LU runs. They were **read boundaries, not
bytes**: the default run received `ff fb 00` and `ff fd 00 ff fb 19 ff fd 19` as two
separate reads, while the others got them coalesced into one, so the traces had 134 lines
against 135. Nothing about the protocol differed. **Compare the CONCATENATED stream per
direction, not the trace lines** — trace lines record how TCP happened to deliver the
bytes that time, which is not a property of our client at all. See
`docs/HANDOFF.md` on checking what a comparison actually covers.

### MVS 3.8j TK5 too — both hosts done, 2026-08-28

MVS came up the same afternoon. Same four runs on `localhost:3271`, `-model 3278-2-E`, no
logon:

| run | bytes sent | bytes received | vs the default session |
|---|---|---|---|
| default (TN3270E **on**) | 33 | 2901 | baseline |
| `-tn3270e off` | 33 | 2901 | **identical, both directions** |
| `Connect(N:127.0.0.1:3271)` | 33 | 2901 | sent identical; received differs by **one byte** |
| `Connect("MYLU01,BACKUPLU@…")` | 33 | 2901 | sent identical; received differs by **one byte** |

**Everything WE sent was byte-identical in all four runs — 33 bytes.** That is the claim the
criterion is about, and it holds.

**The one differing received byte is the host's own clock**, and it is worth recording how
that was established rather than assumed. Decoding the difference from EBCDIC gives:

```
baseline: ...Time  22:28:24 ...
this run: ...Time  22:28:25 ...
```

A single digit of the seconds on TK5's VTAM logon panel, at offset 1664 of 2901. Nothing to
do with our client. **A red/green diff verdict would have reported "DIFFERS" and left a
false doubt over the whole result** — the difference had to be decoded to be understood, and
the same instinct applies to any future comparison against a host that paints a clock.

Note MVS sends far less than VM before settling (33 bytes out versus VM's 140) because it
negotiates only TERMINAL-TYPE, BINARY and EOR and asks nothing else. **Neither host ever
sent `ff fd 28` or `ff fb 28`** in any of these eight runs, which is the measurement that
makes stage 2b unverifiable **against these two hosts** in the first place. (It does not
make it unverifiable *on this box*: see *`playback -b` as an oracle*, which replays a
recorded TN3270E host with no network at all.)

**So the criterion is MET on both hosts**, with the clock caveat stated. The remaining
TN3270E gap is unchanged and is about the negotiation itself, not about strict addition:
see *TN3270E against a real host*, where the 2026-09-17 verdict is that the one host which
offers the option is itself at fault, and our client is exonerated but still not
functionally verified.

## The Electron GUI against both hosts — verified 2026-09-14

**It renders live 3270 screens from both Hercules systems, and typed input reaches the
host.** Xvfb, Electron 44.3.0, `--no-sandbox --disable-gpu`.

### How it was verified, since a screenshot proves less than it looks like

A capture can be blank, or clipped, or show the wrong screen, and still be a perfectly valid
PNG. So the GUI's rendered ink was compared **row by row against the text the CLI reports
from the same host** — two independent front ends over the same protocol core.

| host | model | window | rows agreeing on content-present |
|---|---|---|---|
| VM/370 CE, `:3270` | `3278-4-E` | 720x616 | **42 of 43**, and the 43rd is explained below |
| MVS 3.8j TK5, `:3271` | `3278-2-E` | 720x350 | **24 of 24** |

The VM "disagreement" is the CURSOR: row 41 carries exactly **27 ink pixels = 9 x 3**, which
is one cursor bar at scale 1 on an otherwise empty row. `ScreenText` does not include a
cursor, so the two views are both right. Finding that the count matched the bar's geometry
exactly is what turned an anomaly into a confirmation.

Color is live on both: VM draws its logo in blue, TK5's logon panel uses blue, white and
**red**. The OIA is drawn below the screen on both, through the same glyph atlas.

### THE FIRST LIVE RUN CLIPPED THE HOST'S DATA, and that is the bug worth remembering

Model 4 is 43 rows. With the OIA that is 44 x 14 = **616px**, and the window default was
600 — so the bottom 16px vanished, taking the ENTIRE OIA row with it, silently and with no
error anywhere. Geometry is not known until the host has spoken, because VM sends
Erase/Write Alternate and *then* the screen is 43 rows.

The window now resizes on the first frame whose size changes, to the largest integer scale
fitting 80% of the work area. **The TUI refuses to draw rather than clip, because it cannot
resize a terminal; a window can, so it does.** Note the asymmetry is deliberate, not an
inconsistency: in both cases the rule is "never show the operator a partial screen".

### Typed input, proved end to end — and the clock nearly faked it

`TN3270_GUI_KEYS` delivers real key events through `webContents.sendInputEvent`, which
enters at the top of Chromium's input pipeline and so exercises the one link nothing else
reaches: the renderer's own `keydown` listener, `actionForKey`, the IPC hop and
`applyAction`. Injecting at `ipcMain` instead would have skipped precisely the untested part.

Typing `HERC01` at TK5's logon panel produced a capture that differed from the baseline —
but **that alone proves nothing, because TK5's panel paints a clock**, the same trap that
produced a false DIFFERS in the stage 2b comparison. Diffing the two images SPATIALLY
settles it:

```
cell rows that differ: [1, 22]
  row  1: columns 79..79   (1 cell)    <- the clock's seconds digit
  row 22: columns 11..17   (7 cells)   <- the six typed characters, plus the cursor
```

Six characters and an advanced cursor, exactly where the input field is. **No logon was
completed**: on VM that would arm the reconnect trap for the next run, and a capture of a
logged-on screen can contain a password.

### Reproduce it

```bash
npm run build
GUI=$HOME/micromamba/envs/gui
export LD_LIBRARY_PATH=$GUI/lib FONTCONFIG_PATH=$GUI/etc/fonts \
       FONTCONFIG_FILE=$GUI/etc/fonts/fonts.conf
[ -S /tmp/.X11-unix/X99 ] || { nohup $GUI/bin/Xvfb :99 -screen 0 1280x1024x24 & sleep 3; }
export DISPLAY=:99
./node_modules/.bin/electron packages/gui/dist/main.js --no-sandbox --disable-gpu \
    -insecure -model 3278-4-E 127.0.0.1:3270
```

Screenshot goldens: `node packages/gui/scripts/shot.mjs`, one case, from a replayed
synthetic trace rather than a live logon — see that script's header for why.

## Electron headless re-verification — 2026-08-28

**PASSES, on the version we would actually ship, with three caveats that change how the
window must be created.** Re-run because the original claim (`docs/HANDOFF.md`, stage 3)
was made on 2026-08-15 against **Electron 43**, and as of today there was **no Electron
installed on this box at all** — that install is gone — while npm offers **44.0.0**. A
13-day-old claim about a different major version underpinned every task of the GUI plan.

Method: a throwaway spike in `/tmp` (deleted afterwards, so a failure leaves no 227 MB
binary in the workspace) drawing a green rect on a **canvas** — not a DOM page, since the
canvas is what the real renderer uses — then `capturePage()` and a pixel check.

Result: `(0, 255, 0)` inside the rect, `(0, 0, 0)` outside. Channel order is **RGB**, and
the PNG is **color type 2** (RGB, no alpha).

**The three caveats, each measured:**

1. **`--no-sandbox` and `--disable-gpu` are both required.** There is no GL:
   `ANGLE Display::initialize error 12289: GLX is not present`, then
   `eglInitialize OpenGL failed`. Harmless in itself — we rasterise 2D — but see 2.
2. **`show: false` HANGS unless the GPU is disabled.** The first attempt sat until a
   120-second timeout with no output past `app ready`. With `--disable-gpu`, a hidden
   window captures fine and fast. So the failure of a headless capture is a **stall, not
   an error** — the same shape as the TLS trap, and worth recognizing as such.
3. **`capturePage()` returns the CONTENT area, not the window.** A `BrowserWindow` of
   `400x200` produced a **400x173** PNG, because width/height include the frame. Pass
   **`useContentSize: true`** and the capture is exactly `400x200`. Without it every
   golden would silently depend on window chrome height, which is a platform and
   theme detail — the goldens would be unreproducible on the user's Mac.

Also worth knowing for the golden comparator: PNG rows here use filters **1, 2 and 4**
(Sub, Up, Paeth), so any reader that handles only filter 0 reports every pixel as black.
That produced a false "the canvas is blank" reading during this very check, which is a
neat illustration of why the plan says to verify pixels rather than image size — and of
why a *byte-exact* comparison of whole PNGs is simpler and safer than decoding them.

The working recipe:

```bash
GUI=$HOME/micromamba/envs/gui
export LD_LIBRARY_PATH=$GUI/lib
export FONTCONFIG_PATH=$GUI/etc/fonts FONTCONFIG_FILE=$GUI/etc/fonts/fonts.conf
nohup $GUI/bin/Xvfb :99 -screen 0 1280x1024x24 > /tmp/xvfb.log 2>&1 &
sleep 3 && ls /tmp/.X11-unix/X99      # prove it is up before trusting DISPLAY
export DISPLAY=:99
electron main.js --no-sandbox --disable-gpu
```

**Start Xvfb with `nohup` and then CHECK FOR THE SOCKET.** Backgrounding it inside a
command that exits kills it, and the symptom is Electron's
`Missing X server or $DISPLAY` even though `DISPLAY` is set — which reads as a
configuration error rather than a dead server. Cost two runs to spot.

## TN3270E against a real host — WHOSE FAULT: ANSWERED (the host's); FUNCTIONALLY VERIFIED: NO — 2026-09-17

**A real host has now offered option 40, asked us for a device type, and then withdrawn
the option; our fallback carried the session through to a usable screen.** That is three
firsts, and the negotiation **does not complete**, so TN3270E remains *functionally*
unverified against a host. What is verified is that a host offers it, that it asks for a
device type, and that our backoff is correct.

**AND THE "WHOSE FAULT" QUESTION IS NOW ANSWERED — IT IS THE HOST'S, AND OUR CLIENT IS
EXONERATED ON THIS EXCHANGE.** This section originally said the question could not be
settled because there was no s3270 binary and no compiler on this box. **Both premises were
false**; s3270 4.5ga6 has been built here and shown the same host, and it is refused too,
after sending a request byte-identical to ours. See *The verdict* below, which is the part
to quote. **Exonerated is not verified**: the host still abandons before FUNCTIONS, so
nothing downstream of DEVICE-TYPE has any live witness, and this host cannot supply one.

Host: **`evievm.pubvm.org:23`**, a public z/VM 4.4 system. **Plaintext only — it does not
do TLS**, so `-insecure` is required (see the trap below). Run 2026-09-17, **no logon
attempted**, so the VM reconnect trap was not armed for the next run. Two connections.

### Run 1 — `-insecure -model 3278-2-E`

```
data: 0.000 < ff fd 28
data: 0.000 > ff fb 28
data: 0.078 < ff fa 28 08 02 ff f0
data: 0.079 > ff fa 28 02 07 49 42 4d 2d 33 32 37 38 2d 32 2d
data: 0.079 + 45 ff f0  # TN3270E subnegotiation
data: 0.157 < ff fe 28 ff fd 18
```

Read that as: `IAC DO TN3270E` unprompted; our `IAC WILL TN3270E`; the host's
`SB TN3270E SEND DEVICE-TYPE`; our `DEVICE-TYPE REQUEST IBM-3278-2-E`; then
`IAC DONT TN3270E` followed immediately by `IAC DO TERMINAL-TYPE`. We answered
`IAC WONT TN3270E` and `IAC WILL TERMINAL-TYPE`, fell back to base TN3270, and reached
the **z/VM logon screen**: the `z/VM ONLINE` logo, `Fill in your USERID and PASSWORD and
press ENTER`, `USERID ===>`, `PASSWORD ===>`, `COMMAND ===>` and `RUNNING   EVIEVM` in
the bottom right. Status line `U F U C(evievm.pubvm.org) I 2 24 80 19 16 0x0`.

### Run 2 — `-insecure -model 3278-2`, no `-E`

**Byte-identical outcome.** Same `SEND DEVICE-TYPE`, our request carries `IBM-3278-2`,
and the host again answers `ff fe 28` then `ff fd 18`; our fallback sent `> ff fc 28`
then `> ff fb 18`. **So the `-E` suffix is not the trigger** — the refusal follows a
well-formed `DEVICE-TYPE REQUEST` either way.

> **THE REASONING RECORDED HERE FOR THAT WAS WRONG, corrected 2026-09-17.** The conclusion
> stands, but not for the reason first given, and the reason matters because it was presented
> as a comparison. **s3270 sends `IBM-3278-2-E` in DEVICE-TYPE even under `-model 3278-2`** —
> `create_3270_termtype(true)` appends `-E` unless extended data stream is off or the `S:`
> prefix set `STD_DS_HOST` (`Common/telnet.c:2106`, called from `:2121-2122`), and the model
> suffix reaches only TERMINAL-TYPE. **We send the bare `IBM-3278-2` there; no known-good
> client sends that form at all**, so run 2 varied our request against nothing and could not
> have settled anything about the host. See *A divergence from s3270 in our DEVICE-TYPE*
> below. What actually rules the suffix out is that s3270's `-E` form is refused too, plus
> the three other device types in *The verdict*.

### What this establishes

1. **A real host DOES offer TN3270E.** `< ff fd 28` is `IAC DO TN3270E`, unprompted. No
   host on this box had ever sent it.
2. **A real host sends `SEND DEVICE-TYPE` itself** (`08 02`). `e-server.py` does that
   only because it was written to; now a host has been seen doing it.
3. **The backoff path has a live witness — this answers question 4 below.** It had only
   ever been exercised against our own harness, and it is what makes TN3270E-on-by-default
   safe. **But it is a DIFFERENT backoff from the one the harness drives, and saying which
   is the whole value of the run.** `drive-e.py`'s refusal cases are a DEVICE-TYPE
   **REJECT** (`--reject`, reaching `refuseTn3270e()` once the LU list is exhausted) or *us*
   declining (`--expect-refuse`: `-tn3270e off`, `N:`). z/VM sent `IAC DONT TN3270E` **after
   our `WILL`**, which takes the `St.Dont` arm of `TelnetLayer.step` instead
   (`packages/core/src/telnet.ts` — drop it from `myOpts`, reply `WONT`). Nothing
   had ever driven that arm on option 40: our client never volunteers `WILL 40`, so the
   Hercules hosts' willingness to answer a bare `ff fb 28` with `ff fe 28` was only ever
   measured by a **passive probe**, never by us. **AND DRIVING IT FOUND A BUG** — that arm
   did not clear `tn3270eNegotiated`, which short-circuits `is3270Mode()`, so a host
   withdrawing option 40 *after* the negotiation completed would have kept the client
   framing TN3270E (header prepended outbound, header stripped inbound) against a host that
   had stopped being TN3270E; `Session.e` had the same hole, and a mid-session `DONT` closes
   no connection so `handleClose()` never ran. Here the flag was still false when the `DONT`
   arrived, which is the only reason the run was clean. Fixed on branch
   `tn3270e-dont-teardown`, with the unit tests this arm had never had.
4. **The TLS trap generalizes to a third host.** Omitting `-insecure` against a plaintext
   host **HANGS** rather than failing: the leading `0xff` of `IAC DO TERMINAL-TYPE` is read
   as a TLS record content type and the read blocks for a length that never arrives. Same
   shape as the two Hercules hosts and as the headless-Electron stall — a plaintext host
   failing under default TLS is a stall, not an error.

### What this does NOT establish — the important half

- ~~**Whose fault the refusal is is UNRESOLVED, and this cuts against us.** There is no s3270
  binary on this box and no compiler to build one, so the comparison this project's own
  discipline demands could not be run.~~ **WITHDRAWN, 2026-09-17 — BOTH PREMISES WERE FALSE
  AND THE CONCLUSION INVERTS.** There is a compiler; `which cc gcc` failed only because the
  LSST stack's conda environment was not on `PATH`. s3270 was built and run, the comparison
  WAS made, and it exonerates us. *The verdict* is the next section. Do not reinstate this
  bullet or anything citing it; it is kept struck only so the reasoning is not repeated.
- ~~Two candidate explanations, **both untested**: **(a)** the host may require a `CONNECT`
  clause naming an LU; **(b)** the option may be advertised but not functional.~~ **RESOLVED
  IN FAVOR OF (b), 2026-09-17.** Hypothesis (a) is **dead**: s3270 sent `IBM-3278-2-E
  CONNECT VTAM` and was refused identically. Details in *The verdict*.
- **Questions 1, 2 and 3 remain unanswered**, because the negotiation never gets past
  DEVICE-TYPE — **and this host can never answer them.** It abandons first, so no
  `FUNCTIONS REQUEST`, no BIND and no LU name has been observed from it, by us or by s3270.
  For a host-free way to close that gap, see *`playback -b` as an oracle* below.
- **TLS still has no native-TLS-mainframe witness.** This host is plaintext, so our TLS
  verification remains via the in-repo proxy against Hercules. Honest — but keep it
  labeled that way wherever it is quoted.

### The verdict — the host's fault, 2026-09-17

**s3270 4.5ga6 was shown the same host and was refused in exactly the same way, after
sending a byte-identical request. Our implementation is exonerated on this exchange.**

The two DEVICE-TYPE subnegotiations, as bytes:

```
ours  : fffa28020749424d2d333237382d322d45fff0   (19 bytes)
s3270 : fffa28020749424d2d333237382d322d45fff0   (19 bytes)
```

The host's `SEND DEVICE-TYPE` was identical to each (`fffa280802fff0`) and its reply
identical to each (`fffe28fffd18`). s3270's own trace, verbatim:

```
RCVD DO TN3270E
SENT WILL TN3270E
RCVD SB TN3270E SEND DEVICE-TYPE SE
SENT SB TN3270E DEVICE-TYPE REQUEST IBM-3278-2-E SE
RCVD DONT TN3270E
SENT WONT TN3270E
"Aborting TN3270E: negotiated off"
SENT WILL TERMINAL TYPE
```

**FOUR s3270 device-type variants are on record and all four were refused** — which kills both
candidate explanations rather than one, and rules device type out as the trigger:

| s3270 sent as DEVICE-TYPE | host reply |
|---|---|
| `IBM-3278-2-E` | `DONT TN3270E` |
| `IBM-3278-2-E CONNECT VTAM` (operand `01` = CONNECT) | `DONT TN3270E` |
| `IBM-DYNAMIC` (via `-oversize 100x30`) | `DONT TN3270E` |
| `IBM-3278-4-E` | `DONT TN3270E` |

> **A COUNT DISCREPANCY, LEFT VISIBLE RATHER THAN PADDED.** The session note this was written
> from said **five** variants, and enumerated **four**. The fifth was not recorded and has not
> been reconstructed, so **four** is the number stated here — the table is the evidence and the
> tally follows it, not the other way round. The argument does not depend on the count: the
> `CONNECT` row alone kills hypothesis (a), and the conformance argument below is independent
> of how many device types were offered. **If you re-run this, log each invocation.**

**THE DECISIVE ARGUMENT IS CONFORMANCE, NOT THE TALLY.** RFC 2355 §7.1.5 requires a host that
finds a device type unacceptable to answer with a TN3270E **`DEVICE-TYPE REJECT` carrying a
reason code** — *"If the server wishes to deny the request, it sends back the DEVICE-TYPE
REJECT command with one of the following reason-codes"* (`rfc2355.txt:702-703`; the command is
defined in §4 at `:420-423`, and `INV-DEVICE-TYPE` is the reason code for exactly this case,
`:707-708`). **Note this is §7.1.5 and §4, NOT §3** — §3 (`:313`) is only the table of command
names and codes, and an earlier draft of this write-up cited it wrongly.
This host sends **no TN3270E subnegotiation at all** in reply — not `IS`, not
`REJECT` — and withdraws at the *telnet* layer instead. That is the signature of an option
advertised without a functional implementation behind it, and it is true independently of
what device type was offered. So hypothesis (b) is the finding and (a) is refuted.

**What this does NOT make true.** The host is at fault; **our TN3270E is not thereby
verified**. Everything past DEVICE-TYPE — FUNCTIONS, the 5-byte header on a real host, SNA
responses, BIND, an assigned LU — remains unwitnessed by any host, and **this host cannot
witness it**, because it abandons before any of it. Anyone quoting "the host's fault" must
carry that sentence with it.

### Toolchain — how s3270 got built here, and why `which cc` lied

**`which cc gcc` finding nothing did not mean there was no compiler.** This box is an RSP
notebook container and the toolchain lives in the LSST stack's conda environment, which is
not on `PATH` until it is loaded:

```bash
source /opt/lsst/software/stack/loadLSST.bash   # puts gcc and make on PATH
gcc --version   # gcc (conda-forge gcc 14.4.0-4) 14.4.0
make --version  # GNU Make 4.4.1
```

**Source the `loadLSST.bash` script; do NOT copy the raw environment path out of `PATH`.**
The expanded path contains `lsst-scipipe-13.1.0-exact` and will rot at the next stack
upgrade — the script is the stable name for the same thing.

suite3270 4.5 in `/home/a/athor/src/suite3270-4.5` was already `configure`d as
`./configure --disable-x3270 --disable-x3270if` (recorded in its `config.log:7`), so:

```bash
source /opt/lsst/software/stack/loadLSST.bash
cd /home/a/athor/src/suite3270-4.5 && make s3270 && make playback
```

**`make s3270` took 23 seconds, exit 0, with zero extra flags and zero workarounds**, and
**TLS came along for free** — configure found conda's OpenSSL, and `s3270 --version` reports
`TLS provider: OpenSSL 3.6.4 25 Aug 2026`. Binary:
`/home/a/athor/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270`, `s3270 v4.5ga6`.
`make playback` builds the replay tool used below.

### The binary was validated BEFORE it was trusted

This step is not ceremony. **A silently broken build would have produced a false "the host
refuses s3270 too" and the verdict above would have been worthless** — it is the one failure
mode that would have looked exactly like success.

The suite ships its own oracle: `playback -b` replays a recorded host **and asserts the
client's replies match the recording byte for byte**, failing if they do not.

```bash
cd /home/a/athor/src/suite3270-4.5
obj/x86_64-conda-linux-gnu/playback/playback -b -p 8021 s3270/Test/devname_success.trc &
obj/x86_64-conda-linux-gnu/s3270/s3270 -devname 'foo===' -model 3278-4-E 127.0.0.1:8021
```

It logged `Matched N bytes from emulator` throughout, over a **complete TN3270E
negotiation**: `DEVICE-TYPE REQUEST IBM-3278-4-E`, `FUNCTIONS REQUEST BIND-IMAGE RESPONSES
SYSREQ CONTENTION-RESOLUTION`, `FUNCTIONS IS BIND-IMAGE`, a real BIND with
`PLU-name 'IBM0SMAJ'`, the transition to `connected-tn3270e`, and a rendered screen.

### `playback -b` as an oracle — better than what we have, and no host needed

**This was the cheapest remaining route to functional TN3270E verification, and it has now
been tried.** `playback -b` is strictly stronger than the in-repo
`packages/cli/scripts/e-server.py`: the harness was written by us from the RFC and x3270's
source, so it can only check what we thought to encode, whereas `playback -b` replays a
*recorded real host* and diffs the client's entire side of the conversation byte for byte,
**with no network and no host**.

**`s3270/Test/devname_success.trc` was the original plan for this role and is NOT viable.**
It requires NEW-ENVIRON (telnet option 39) for `-devname` — the host sends `DO NEW-ENVIRON`
and expects `WILL` before it will even offer TN3270E's DEVICE-TYPE step — and this client
implements no NEW-ENVIRON at all (no `TelnetOpt` entry, no handling in `telnet.ts`), so a
direct run against it answers `WONT NEW-ENVIRON` where the trace expects `WILL` and
mismatches after one matched block. **The real witness is
`packages/fixtures/x3270/sscp-lu-data.trc`** (copied into the repo's own fixtures rather than
referenced from a hand-built `~/src/suite3270-4.5` checkout, per this project's convention
for reproducibility): a real host, recorded by x3270 v4.3pre1 against its own public test
target, that grants BIND-IMAGE and sends a real BIND with no NEW-ENVIRON needed. It reaches
**4 matched blocks (3, 19, 11, 8 bytes)** — the host narrowing the function set to
BIND-IMAGE alone and our correctly adopting that narrower set, then the real BIND itself —
where the five other committed traces stop at 3, one block short of it, each for a distinct,
documented reason (a host `WONT`, a scripted keystroke the harness's short script never
drives, or a BID reply this client does not implement). Driven by
`packages/cli/scripts/drive-playback.py`, **10 of 10 cases**.

### A divergence from s3270 in our DEVICE-TYPE — recorded, not fixed

**s3270 appends `-E` to the TN3270E DEVICE-TYPE regardless of model; we do not.** Found
while building the comparison above, and it is why run 2's reasoning had to be corrected.

- **s3270**: `tn3270e_request()` calls `create_3270_termtype(true)`
  (`Common/telnet.c:2121-2122`), and that function appends `-E` unless extended data stream
  is off or the `S:` host prefix set `STD_DS_HOST` (`Common/telnet.c:2106`). The model
  suffix from `-model` therefore reaches **only** TERMINAL-TYPE.
- **ours**: `deviceTypeRequest()` sends `st.terminalType` verbatim
  (`packages/core/src/tn3270e.ts:188-194`, the string at `:191`), which is the same as the TERMINAL-TYPE
  reply — `opts.terminalType ?? TERMINAL_TYPE` (`packages/core/src/session.ts:543`). So
  **under `-model 3278-2` s3270 still sends `IBM-3278-2-E` while we send the bare
  `IBM-3278-2`.** With no `-model` at all both send `IBM-3278-2-E`, which is why the
  committed comparison against s3270 is byte-identical and never caught this.

**This is an open decision for the user, not a bug fixed here, and no code was changed.**
RFC 2355 permits both forms, and there is a real argument that `-model 3278-2` meaning
"not extended" makes the bare form the more honest one — s3270's behavior arguably leaks
an unrelated default. Decide it deliberately; do not "align with s3270" reflexively.

Also worth recording for whoever next touches LU plumbing: **s3270 appends the LU to
TERMINAL-TYPE too**, not only to DEVICE-TYPE — it sends `IBM-3278-2-E@VTAM` in the
TERMINAL-TYPE `IS` (`Common/telnet.c:2019-2024`, the `"@"` and `try_lu` operands at
`:2022-2023`).

### The probe — and the defect that was in it until 2026-09-17

**`Trace(on)` MUST come FIRST, before `Connect()`.** The version of this probe committed
between 2026-08-27 and 2026-09-17 put `Trace(on)` *after* `Connect()` and
`Wait(3270Mode)`, which captures **none of the negotiation** — the entire point of all
four questions. `Trace.setEnabled` (`packages/core/src/trace.ts:47`) only flips a boolean;
it retains nothing from before it was called. And there is **no `-trace` argv flag** to
work around it: `parseArgs` (`packages/cli/src/main.ts:52-78`) accepts only `-tn3270e`,
`-model`, `--terminal-type` and the TLS flags, and throws `UsageError` on anything else.
**Do not reorder these lines back.** The run above is what the corrected order produces.

```bash
npm run build
printf 'Trace(on)\nConnect(HOST:PORT)\nWait(3270Mode,20)\nWait(Settle,10)\nScreenText\nTraceText\nQuit\n' \
  | node packages/cli/dist/main.js -insecure -model 3278-2-E > /tmp/e-live.log 2>&1
grep -iE 'TN3270E|DEVICE.TYPE|FUNCTIONS|BIND' /tmp/e-live.log
```

**`-insecure` is required for a plaintext host** such as `evievm.pubvm.org:23`. Omit it
and the probe hangs, silently, for the reason in point 4 above — you will read the empty
log as "the host said nothing" rather than "we never spoke TCP-clear". It needs no logon,
so it cannot hand the VM reconnect trap to the next run.

### The four questions, with status

**Record the answers against the spec**
(`docs/superpowers/specs/2026-08-27-stage2b-tn3270e-design.md`), not in a session note —
an end-of-session aside is not a decision recorded against the design. The 2026-09-17
answers are recorded there under *Live host, 2026-09-17*.

**And questions 1-3 CANNOT be answered by this host — it abandons before FUNCTIONS, for
s3270 as well as for us. Stop treating it as the route to them; see *`playback -b` as an
oracle* above for one that needs no host.**

1. **Does the host send `FUNCTIONS REQUEST` itself rather than waiting for ours?**
   **STILL UNANSWERED.** Transition 5 of the state machine is implemented from x3270's
   source and no server has ever exercised it. `e-server.py` always waits for the client,
   so this is still the single largest untested branch in `tn3270e.ts`. z/VM 4.4 refused
   before FUNCTIONS was reached, and will refuse next time too.
2. **Does it ever send `ALWAYS-RESPONSE`?** **STILL UNANSWERED** — same reason. Until one
   does, the positive-response path is exercised only by us asking the harness to send it
   — the same honest position retransmit is in. If a host does, check the SEQ it expects
   copied back.
3. **Does it send a BIND, and does it assign an LU we did not request?** **STILL
   UNANSWERED BY ANY REACHABLE HOST** — same reason as 1 and 2, and the question's
   premise has changed since it was first written: **we now request BIND-IMAGE**
   rather than declining it, so a granting host sending a BIND is the expected case,
   not an anomaly. `sscp-lu-data.trc` (see *`playback -b` as an oracle*, below) answers
   the shape of this question against a **recorded** host: it grants BIND-IMAGE and
   sends a real BIND, PLU name `IBM0SMAA`, default 24x80, alternate 43x80, LU
   unspecified in that trace. Added for a live host, still unanswered: **with what size
   code does it BIND**, and **does it ever UNBIND with reason `BIND_FORTHCOMING`** —
   the "another BIND is coming" case that must not be treated as a teardown? Neither
   `sscp-lu-data.trc` nor any other trace here contains an UNBIND at all, so that half
   of the question has no witness, recorded or live.
4. **Does `-tn3270e off` still reach a usable session there?** **ANSWERED YES, 2026-09-17,
   and by a route the harness cannot produce** — we did not have to ask for `off`. The
   host's own `IAC DONT TN3270E` drove the backoff and the session reached z/VM's logon
   screen. Note the literal flag `-tn3270e off` was **not** run against this host; what was
   run is on-by-default meeting a host that withdraws. Worth doing the explicit `off` run
   too next time, since it is free.

### Still to try, in order of what each would settle

- ~~**`playback -b` against `s3270/Test/devname_success.trc`, driving OUR client.**~~ **DONE,
  2026-09-18/19, AND devname_success.trc TURNED OUT NOT VIABLE.** That trace needs
  NEW-ENVIRON (telnet option 39) to reach TN3270E at all — it expects `WILL NEW-ENVIRON`
  where we send `WONT`, since we implement no NEW-ENVIRON support whatsoever — so it
  mismatches after one block regardless of BIND-IMAGE. The substitute,
  `packages/fixtures/x3270/sscp-lu-data.trc` (also a real host, recorded by x3270 v4.3pre1
  against its own public test target, no NEW-ENVIRON required), is what actually gets past
  FUNCTIONS to a real BIND: 4 matched blocks where the other five committed cases stop at
  3. See *`playback -b` as an oracle* below and *drive-playback.py*'s own comments for the
  full measurement. This closes the BIND half of question 3; the UNBIND/`BIND_FORTHCOMING`
  half still has no witness anywhere, recorded or live — no shipped trace contains an
  UNBIND.
- **A live host that completes a TN3270E negotiation at all, past DEVICE-TYPE.** Nothing
  reachable from this sandbox has ever done so — both Hercules systems never offer option
  40, and the one public host that does (z/VM 4.4) withdraws it before FUNCTIONS. Until one
  turns up, BIND, UNBIND and LU assignment stay witnessed only by recorded traces, never by
  a live exchange. Worth trying against the next real host: does it send a BIND, with what
  size code, and does it ever UNBIND with `BIND_FORTHCOMING`?
- ~~**An LU name against this host.** `Connect("LUNAME@evievm.pubvm.org:23")` is the one
  test that could distinguish explanation (a) from (b) above.~~ **NO LONGER DIAGNOSTIC,
  2026-09-17.** s3270 sent `IBM-3278-2-E CONNECT VTAM` to this host and was refused
  identically, so (a) is dead and an LU name would settle nothing here. Still worth having
  for the LU path in general, but it is no longer this host's diagnostic.
- ~~**An s3270 or x3270 trace of `evievm.pubvm.org:23` from a machine that has one.** This
  is the missing known-good comparison, and it is the only thing that can say whether the
  refusal is ours or the host's. It does not need this box.~~ **DONE, 2026-09-17, ON THIS
  BOX.** s3270 4.5ga6 was built here in 23 seconds — see *Toolchain* — and refused in five
  variants. Verdict: the host's. Nothing further is needed from another machine.
- **A printer session.** Its harness exists; nothing has driven it, and it needs a host
  that completes the negotiation — or a recording of one.
- **Whether a host that completes TN3270E exists at all among the public systems.** z/VM
  4.4 here offers and withdraws; another public z/OS or z/VM may not.
- **The explicit `-tn3270e off` run against this host**, for question 4's literal wording.
- ~~**A unit test for `IAC DONT TN3270E` arriving after our `WILL`** — the `St.Dont` arm on
  option 40, which this run is currently the only evidence for.~~ **DONE, and it found a
  real teardown bug at both layers** (see item 3 above): branch
  `tn3270e-dont-teardown`, ten tests. Not a live-testing item, but it was found by a live
  test and would otherwise have been forgotten — which is the argument for writing these
  down here.

## Task 11 — the no-flag default, the schemes, and the unreachable keys — verified 2026-09-15

Both Hercules systems reachable throughout (`/dev/tcp` probe; `ss`/`netstat` show no
listeners in this sandbox and must not be used). **Both hosts left clean at the end**: no
VM logon was attempted (only pre-logon Attn), and MVS's `HERC03` was confirmed free by a
follow-up bare-userid probe that got the password prompt, not `IKJ56425I ... IN USE`.
Neither `packages/tui/scripts/live-drive.py` nor `packages/cli/scripts/record-mvs.txt`
was touched — the no-`-model` and PA probes were separate throwaway scripts in `/tmp`.

### The no-flag default — the headline fix, confirmed on both hosts

`node packages/tui/dist/main.js -insecure --colors 256 <host>`, **with no `-model` at
all**, driven over a pty (a throwaway script, not `live-drive.py`, which is pinned to
`-model 3278-2-E` by `harness-flags.test.ts` and was left untouched).

Against MVS TK5 (`127.0.0.1:3271`) the panel rendered is the TSO/VTAM logon screen:

```
Terminal   CUU0C0                                                 Date  15.09.26
...
Logon ===>
                                                            RUNNING  TK5
4 A
```

**Not** `IKT00405I`. Against VM/370 CE (`127.0.0.1:3270`), unaffected as expected:

```
VM/370 Online
...
                     VM/370 Community Edition V1 Release 1.2
                                                            RUNNING   VM370CE
4 A
```

Both captured fresh in this session, immediately before writing this section.

### The Query Reply exchange, seen in a trace, not inferred from a working logon

CLI `Trace(on)` / `TraceText`, connecting to MVS with no `-model`, stopping right after
the bare userid is submitted (before any password, so no session is armed):

```
data: 0.432 < f3 00 05 01 ff ff 02 ff ef
data: 0.432 = # WriteStructuredField ReadPartition(pid=0xff,type=0x02)
data: 0.433 > 88 00 09 81 80 80 81 86 87 a6 00 17 81 81 01 00 ...
```

The host's Read Partition Query (`f3 00 05 01 ff ff 02 ff ef` — the `ff ff` is the
doubled IAC for `pid=0xff`, "any partition") arrived at 0.432s; our answer went out at
0.433s. **Byte offsets inside our reply** (offset 0 = the leading `88`,
`AID.SF` in `constants.ts` — the "this is a structured field" indicator, not itself a Query
Reply; `Sfid.QUERY_REPLY: 0x81`, also in `constants.ts`, is the SFID each unit below carries.
Both cited by name: these line numbers were stale twice over and have been dropped):

| offset | LL | SFID | QCODE | reply unit |
|---|---|---|---|---|
| 0 | — | — | — | `AID.SF` (`0x88`) |
| 1–9 | 9 | 0x81 | 0x80 | Summary — lists `80 81 86 87 a6` |
| 10–32 | 23 | 0x81 | 0x81 | UsableArea |
| 33–72 | 38 | 0x81 | 0x86 | Color (wire span is 40 bytes, not 38 — one color pair is `ff,ff`, and each `0xff` doubles on the wire; the `LL` field itself counts logical, not wire, bytes) |
| 73–87 | 15 | 0x81 | 0x87 | Highlighting |
| 88–104 | 17 | 0x81 | 0xa6 | ImplicitPartitions |
| 105–106 | — | — | — | `ff ef` (IAC EOR) |

The host accepted it and continued: `ENTER CURRENT PASSWORD FOR HERC01-` followed
immediately, which is the proof the exchange succeeded rather than merely completed.
Cross-checked against VM (`127.0.0.1:3270`): its Read Partition arrives as
`f3 00 07 01 ff ff 03 80 00 ff ef` — `type=0x03` (QueryList) with `qcodes=[0x00]`
(Null, meaning "all") rather than MVS's plain `type=0x02` — and our reply is
byte-identical for its first 10 bytes (`88 00 09 81 80 80 81 86 87 a6`). Two different
Read Partition variants, same five-unit answer, which is architecturally correct: Null
QueryList means "send everything you have," same as a plain Query.

### The three color schemes, live against VM at `-model 3278-4-E`

`DISPLAY=:99` Electron, `--no-sandbox --disable-gpu`, `TN3270_GUI_SHOT`, genuinely
connected (not replayed) to `127.0.0.1:3270`. Three captures, three distinct SHA-256
digests (`30f38ff5…`, `56b48bc6…`, `2011afd4…` — no scheme is a no-op).

**Row-by-row against the CLI**, the same method used for the 2026-09-14 GUI check: CLI
`ScreenText` at `-model 3278-4-E` reports non-blank rows `[0, 13–26, 28, 42]`; all three
screenshots show ink on rows `[0, 12–28, 40–42]` — identically, across all three
schemes. The one-row shift in the middle band is pixel-height/row-count rounding (same
kind of off-by-one the 2026-09-14 section already explains); rows 40–41 are the cursor,
at status-line row 41, matching the CLI's own `41 0` cursor report. **All three schemes
paint the same content**; only the palette changes.

Dominant colors (`PIL`, most frequent RGB triples, background excluded from the count
below):

| scheme | background | "blue" foreground | relative luminance of that blue |
|---|---|---|---|
| default (no `-scheme`) | `(0,0,0)` pure black | `(120,144,240)` | ≈57% |
| `3279` | `(26,26,26)` dark gray, not pure black | `(0,0,255)` pure architected blue | ≈7.2% |
| `green` | `(0,0,0)` pure black | `(33,160,33)` — routed through green | ≈49% |

This is a direct, measured corroboration of `palette.ts`'s own comment: architected pure
blue (`0,0,255`) is close to illegible on pure black (≈7.2% luminance), which is exactly
why the default scheme lightens it to `(120,144,240)` (≈57%). The `3279` scheme ships
the pure architected colors as-is, legible only because its background is not pure
black either. The `green` scheme reroutes every color through green tones, which is
visibly, measurably a different rendering, not a cosmetic tint of the same one.

### Attn against VM/370 — measured, and the answer is a null result

Sent to VM at the pre-logon banner (`ff f3`, a Telnet BREAK per RFC 1576 §8), traced:

```
data: 0.415 > ff f3  # Attn (IAC BREAK)
```

`ScreenText` captured immediately before and immediately after (with a 5-second settle)
are **byte-for-byte identical** — the same 24 lines of the VM/370 banner — and no
inbound (`<`) trace line follows the Attn in the capture. **CP did not visibly react to
Attn at the pre-logon banner.** This is a measured null result, not an absence of
testing: the BREAK was sent, observed on the wire, and produced no observable host
response at this point in VM's state. Whether CP reacts to Attn once logged on to CMS
is a different, untested state and is not claimed here either way.

### PA1 and PA2 — a real host reaction, observed, not the user's Mac check after all

The plan anticipated this could not be closed here (Task 11's own text: "state plainly
that PA1/PA2 end-to-end is the user's check on their Mac"). It could be, this time,
because MVS's ISPF gave an unambiguous, quoted answer. The CLI's `PA(n)` command
(`packages/cli/src/runner.ts:200-205`) calls `s.sendAID(PA_AIDS[n-1])` — **the exact same
call the GUI/TUI's `Alt-1`/`Alt-2` bindings make** (`packages/frontend/src/actions.ts:40`,
`packages/frontend/src/bindings.ts:67-72`) — so this exercises the identical wire path a
real keypress would, short of the physical key event itself.

Logged on to MVS TK5 as `HERC03`, reached the ISPF primary option menu (confirmed:
`USERID   : HERC03`, `PANEL    : ISP@PRIM`, `SYSTEMID : TK5R`). Sent `PA(1)`:

```
data: 4.973 > 6c ff ef
data: 4.984 < f1 c1 11 c1 50 1d c8 c9 e2 d7 f0 f8 f8 c5 40 d7 ...
```

`0x6c` is `AID.PA1` (in `constants.ts`, cited by name; note the same byte is
`EBCDIC_PERCENT`, the second byte of the test request heading, which is a
collision and not a use). Decoding the host's EBCDIC reply
(`cp037`) gives, verbatim:

```
ISP088E PANEL ISP@PRIM TERMINATED DUE TO ATTENTION INTERRUPT
CLST020  LIST data set not allocated
READY
```

**ISPF's own message says it treated PA1 as an attention interrupt and tore down its own
panel**, dropping the session to the TSO `READY` prompt. Sent `PA(2)` (`0x6e`,
`AID.PA2`) from `READY`:

```
data: 5.894 > 6e ff ef
data: 5.896 < f1 c3 11 c2 60 1d c8 d9 c5 c1 c4 e8 40 1d 40 11 c3 f0 13 ff ef
```

which decodes to a bare `READY` again — TSO re-displays its prompt with no further
message, since nothing was pending. To confirm ISPF had genuinely exited (not merely
that the screen looked like it had), `X` was then typed at the command line and got
`COMMAND X NOT FOUND` — the TSO command processor's answer, not ISPF's "Enter END
command" — proving the session really was at `READY`, not still inside ISPF. `LOGOFF`
then returned the terminal to the fresh TK5 VTAM logon banner, and a separate follow-up
probe confirmed `HERC03` free (password prompt, not `IN USE`).

**What this closes and what it does not.** Closed: our AID bytes for PA1/PA2 are
correct, and a real host (MVS/ISPF/TSO) visibly, distinctly reacts to each — this was
OBSERVED, with the host's own message quoted above, not inferred from "the logon still
worked." **Left open here**: whether a physical key on a Mac keyboard, inside the app,
actually generates the `Alt-1`/`Alt-2` keydown that reaches `actionForKey`/`applyAction` —
this sandbox has no real keyboard and did not run the packaged app. PA3 was not exercised
(not asked for).

**CLOSED BY HAND 2026-09-15, and the distinction matters:** the author reported PA1 working
from a real keypress against MVS on their own Mac. So the local-input link is now known good
on that machine. The 2026-09-14 GUI section had already proved the analogous claim for
ordinary typed keys through the `TN3270_GUI_KEYS` seam.

**SUPERSEDED THE SAME DAY, and the superseded text is kept because it names the gap:** the
rest of this paragraph used to read *"nothing in `npm test` knows it. `keys.test.ts` drives
a synthetic key-like object, and the `TN3270_GUI_KEYS` seam could not express a modifier
chord at all — `main.ts`'s `sendInputEvent` call passes no `modifiers` array. So this link
has a live witness but no regression guard: if it broke tomorrow the suite would stay green
… teaching it modifiers would close this properly, and is the obvious next small job if PA
regressions ever appear."* **The seam sends chords now, and `packages/gui/scripts/keys.mjs`
drives 15 of them through real Chromium key events** — see *The GUI's key chords, and which
spellings Chromium accepts*, at the end of this file. Read that section rather than this
paragraph before quoting what the guard covers: it turned out to cover the renderer/IPC
plumbing and NOT the mapping, which `keys.test.ts` was already guarding all along.

### What remains unverified, and why

- **Whether CP reacts to Attn once logged on to CMS** (only the pre-logon banner state
  was measured here, to avoid arming the VM reconnect trap).
- **The GUI's own `Alt-1`/`Alt-2` key bindings, via a real keyboard in the packaged app**
  (see above) — the AID-byte-to-host-reaction link is closed; the physical-key-to-AID
  link inside a packaged app on the user's own machine is not. Narrowed since, not closed:
  the chord harness below drives a real Chromium key event through the renderer, but it
  injects it with `sendInputEvent` under Xvfb, so a physical keyboard and a packaged `.app`
  remain untested — and the Mac spelling behavior is reasoned, not measured.
- **A cell-by-cell color comparison against `zti`'s truecolor output for the new
  schemes** — the 2026-08-25 section already marks the equivalent check PARTIAL for the
  default scheme, for reasons (relative-cursor curses app, whole-stream color tally)
  that apply here unchanged; not repeated for `3279`/`green`.

## The GUI's key chords, and which spellings Chromium accepts — verified 2026-09-15

**The `TN3270_GUI_KEYS` seam sends modifier chords now, and a committed harness drives 15 of
them through real Chromium key events.** This closes the soft spot the Task 11 section above
left open. Before it, the seam could not express a chord at all, so PA1-3 (`Alt`+digit), Attn
(`Ctrl+A`), Clear (`Ctrl+C`) and PF13 (`Shift+F1`) were unreachable through it — and no
committed harness drove the seam at all, live witness or not.

Everything below was measured on 2026-09-15 under Xvfb, `--no-sandbox --disable-gpu`, against
the Electron this tree installs: `packages/gui/package.json` asks for `^44.0.0` and
`node_modules/electron` reports **44.3.0**, which is the binary every run here used.
(`keyspec.ts`, its test and the design doc named 44.0.0 -- the declared range rather than the
resolved build -- until `f33e7e6` corrected all three. Nothing below is version-sensitive as far as anyone has
measured, but a chord that stops arriving after an upgrade should be re-probed with the table
below rather than debugged in the mapper.)

### `keys.mjs` is NOT part of `npm test` — run it by hand

```bash
node packages/gui/scripts/keys.mjs
```

```
ok       15 chords, 13 actions in order
         negatives asserted: Ctrl+Z, F13
```

It spawns Electron, so it sits outside the fast gate exactly as `packages/gui/scripts/shot.mjs`
and `packages/tui/scripts/pty-smoke.py` do: **`npm test` never runs it**, and a green suite
therefore says nothing at all about the chords. What `npm test` does carry is
`packages/gui/test/keys-harness-flags.test.ts` (12 tests), which reads `keys.mjs` as TEXT and
pins the things whose absence would disable it silently — the argv constant *and* the spread
that passes it, the replay-only wiring, at least one `Alt`+digit case, both negatives, and the
ORDER of its three bail conditions. Same treatment `harness-flags.test.ts` gives
`live-drive.py`, for the reason recorded there: a harness outside the gate is exempt from
every change until somebody remembers it, and `pty-smoke.py` sat at 1 of 12 for two days
proving it. Xvfb startup and the GL-less environment are now shared with `shot.mjs` through
`packages/gui/scripts/xvfb.mjs`, so the traps in it cannot be re-learned separately.

The run is a replayed trace against `127.0.0.1:1`, never a live host, and the case table
covers every entry in `keys.ts`'s Ctrl table **except `Ctrl+]`**, which quits and would
truncate the run — so a chord dropped from that table cannot hide.

Suite with all of this in: **1352 tests in 55 files** (1340 in 54 before the pin file was
added, 1328 in 53 before the branch). Both screenshot goldens still match without `--update`.

### Which seam spellings Chromium accepts — the table, and why it is the finding

`sendInputEvent` takes Electron **Accelerator** names, never DOM code names. Each `keyCode`
was sent through the seam and logged by a `keydown` listener in the renderer:

| seam spelling | what the renderer received | verdict |
|---|---|---|
| `1`, `2`, `3` | `key: '1'`, `code: 'Digit1'` | valid — and `code` is what the PA path matches on |
| `Digit1` | `key: ''`, `code: ''`, `keyCode: 0` | **invalid, and SILENT** |
| `Up` / `Down` / `Left` / `Right` | `key: 'ArrowUp'` etc. | valid |
| `ArrowUp` | `key: ''`, `code: ''` | **invalid, and SILENT** |
| `A` and `a` | both `key: 'a'` | the case of the spelling is IGNORED |
| `Space` | a space | valid |
| `Home` / `End` / `Delete` / `Backspace` / `Tab` / `Escape` / `Insert` | same as the spelling | valid |
| `F1` / `F12` / `F13` | `key: 'F1'` etc. | valid; `F13` is a deliberate negative |
| `]` | `key: ']'`, `code: 'BracketRight'` | valid |
| `Alt+1` | `key: '1'`, `code: 'Digit1'`, `altKey: true` | valid — the gate the design needed |
| `Ctrl+Z` | `key: 'z'`, `ctrlKey: true` | valid; a deliberate negative |

**The consequence is the whole point: an invalid spelling is not refused, it is delivered as
an EMPTY event.** `actionForKey` then returns null, no action is sent, the client still exits
0, and a harness would still report success. **And the invalid spellings are exactly the ones
a reader of our own keymap reaches for**, because that keymap is written in terms of `e.code`
— `Digit1` is literally what the PA table matches on (`keys.ts`, and the reason is macOS:
Option-1 reports `key === '¡'`). So `parseKeySpec` **throws** on anything matching
`/^(Digit|Key|Numpad|Arrow)/` and names the valid form in the message. It deliberately does
NOT translate `Digit1` into `1`, which would teach a spelling only our own harness accepts.

Two smaller results from the same probe. The seam's old docstring example — the spec list
`A,B,Enter` — types **"ab"**, not "AB", since the case of the spelling is dropped; the seam
types lowercase unless `Shift+` is given, and the docstring now shows a chord instead. And
**whether `Shift+A` yields a capital was NOT measured**: no case needs it, so nothing here
assumes it either way.

### What this guard proves, and what it does NOT — this CORRECTS the plan and the design doc

**The plan and the spec both claimed that unbinding `PA_CODES` would leave `npm test` green,
which is how the harness's unique value was to be demonstrated. That was false, and
measurement caught it.** Unbinding `PA_CODES` reddens `npm test` too:

```
Tests  3 failed | 1349 passed
```

All three failures are in `packages/canvas/test/keys.test.ts` (**written as
`packages/gui/test/...` until 2026-09-24 — the file MOVED in the `packages/canvas` extraction,
along with `keys.ts` and `renderer.ts`, and the three test names below are unchanged there**) — *satisfies the shared
BINDING_INTENT table for every key it names*, *maps Alt+digit to PA1-3*, and *matches on
e.code, because macOS Option-1 reports key "¡"*. The reason, obvious only in hindsight: the
mutation is INSIDE `actionForKey`, which is exactly what those synthetic-`KeyLike` tests call.
A PA2→PA3 transposition reddens `npm test` the same way (3 failures), and giving `Ctrl+Z` a
binding reddens it (1).

**The honest proof is a PLUMBING mutation.** Add `if (e.altKey) return;` to `renderer.ts`'s
`keydown` listener — the original bug's shape, chords never reaching the mapper — and
`npm test` stays **fully green at 1352 passed in 55 files** while `keys.mjs` fails all 13
positions and exits 1. `actionForKey` is untouched and correct; the chords are simply dead in
the real GUI. **That is this guard's first OBSERVED failure, and it settles the claim to make
for it: the renderer `keydown` listener, the IPC hop and `ipcMain`'s dispatch — not the
mapping, which `keys.test.ts` was already covering.** Anyone quoting `keys.mjs` as the guard
on the PA *mapping* is quoting the retracted version of this claim.

### The mapping mutations still taught two things

- **The failure is cleanly localized, so this catches a realistic regression and not only
  wholesale removal.** The PA2→PA3 transposition reports `FAIL at position 1`, expected
  `pa 2`, actual `pa 3` — one position, not a cascade, and the offending chord is named.
- **The comparison being ORDERED is load-bearing, not stylistic.** Binding `Ctrl+Z` is caught
  because of it: the action it injected was `reset`, which already appears in the sequence
  from `Ctrl+R`, so a set-of-sightings comparison would have seen **nothing new** and passed.
  That retires "ordered comparison" as a matter of taste.

### The action log is gated on REPLAY as well as the seam, and that is a privacy control

`main.ts` logs each action at the `ipcMain` funnel — the one place every renderer action
passes through, and the only observable consequence a PA key has in replay mode, since
nothing is connected, `sendAID` throws `not connected` and `applyAction` swallows it.

The gate is `SEAM.keys !== '' && SEAM.replay !== ''`, and **the second half is not tidiness.**
A `type` action carries the text typed. Gating on seam-presence alone was wrong because
`TN3270_GUI_KEYS` has been driven against a LIVE host before — this document's own *Typed
input, proved end to end* section records typing `HERC01` at TK5's logon panel through that
very seam. A replayed session cannot reach a host, so replay mode is what makes a logged
keystroke impossible to be a credential; the seam variable alone says nothing about what is on
screen. Found in code review, not by the author. Do not "simplify" it back to one variable —
every caller sets both anyway, so the gate costs no coverage.

### A refused spelling used to HANG, which read as a broken client

`parseKeySpec` throws by design, and `maybeSendKeys` runs inside `app.whenReady()`'s promise,
so the throw became an unhandled rejection and every step after it — including the keys-only
quit path — never ran. MEASURED: `TN3270_GUI_KEYS=Digit1` printed the refusal and then SAT
until it was killed. Confirmed independently with a standalone Electron repro: an unhandled
rejection there does not crash the process, it leaves the window alive with nothing left to
call `app.quit()`. Same shape as the `show: false` stall and the TLS-against-plaintext hang
recorded elsewhere in this file — **a failure in Electron is usually a stall, not an error.**

Now: **all specs are parsed BEFORE any is sent**, so a bad third spelling cannot half-deliver
the first two (which would leave the action log looking like a mapping bug), and a refusal
exits **2** with the valid form named on stderr, in about a second. `2` is this repo's
usage-error code — `packages/cli/src/main.ts` and `packages/tui/src/main.ts` both use it for a
bad argument, and a misspelled spec is the same kind of mistake.

### Truncation on exit is real, not folklore

Because a fixed sleep before `app.quit()` would have been exactly the sort of unmeasured
number this code refuses. Writing ~5MB to a PIPE and exiting immediately:

- with **no drain at all**, exactly **64000 bytes** arrived — one pipe buffer — and the last
  line was LOST. Three runs out of three.
- with `process.stdout.write('', cb)` and the exit moved into the callback, all **5000005
  bytes** arrived. Three out of three.

So an empty-chunk write does queue behind the pending ones, and it is sufficient on its own: a
200ms sleep after the callback was tried and REMOVED, because 20 out of 20 full chord runs
kept every `action:` line and the trailing `keys:` line with the callback alone. The seam's own
output is a few hundred bytes and would survive regardless; the drain earns its place for the
run that adds a longer chord list or a slower reader.

### `tsc --build --dry` is NOT a staleness oracle

`dist/` is what the harness runs, and nothing in the harness builds it — and `dist/keys.js`
was found a day older than `src/keys.ts` in this tree during review. It happened to still
agree, so those runs were honest, but **a mutation proof run against a stale `dist/` proves
nothing**, which is the one thing this harness cannot afford.

Two obvious checks were tried and both fail:

- **`tsc --build --dry` reported "up to date" with `dist/keys.js` DELETED**, because `--build`
  trusts its `.tsbuildinfo` rather than looking at the outputs.
- **Comparing `dist/main.js` alone against the newest source is wrong and fails honest work**:
  `tsc --build` re-emits only what changed, so editing `keys.ts` and rebuilding leaves
  `main.js` at its old mtime, and no honest build would clear the red.

So the harness compares the **newest output** (`.js`/`.cjs`, so `preload.cts`'s output counts —
the IPC hop it implements is half of what the harness claims to cover) against the **newest
`.ts` under `src/`**, and refuses before spawning Electron. One residual false red is
documented in the code and worth knowing: a content-preserving `touch` leaves `tsc`
legitimately emitting nothing, and then no ordinary build can restore the ordering — which is
why the remedy line names `npx tsc --build --force` as the fallback. The trade is deliberate:
a refusal costs a rebuild, a false pass costs a wrong belief about the PA keys.

**AND `git checkout` IS THAT CASE — measured immediately after merging this work, so expect
it.** A checkout rewrites the mtime of every file it touches without changing content, so
switching branches reddens the guard, and `npm run build` reports everything up to date and
**cannot clear it**. Run `npx tsc --build --force packages/gui` once after a branch switch.
The correction to the source-side suffix list is worth recording too: it originally read
`'.ts'` alone, and `'preload.cts'.endsWith('.ts')` is **false**, so the preload — the IPC
bridge this harness names as its own coverage — was exempt from the staleness check. That is
a false GREEN, not a false red, and it survived every per-task review; the whole-branch review
found it. The list now matches `packages/gui/tsconfig.json`'s own `include`
(`.ts` and `.cts`), and the directory scan is recursive because that `include` is.

### A signal-killed client produced a FALSE PASS

MEASURED with a fake client that printed the whole expected sequence plus `keys: sent` and
then `kill -SEGV $$`: `spawnSync` reports `status: null`, `signal: 'SIGSEGV'`,
`error: undefined` and **stdout INTACT**. The guard as first written — `status !== null &&
status !== 0` — skipped that death outright, and the harness printed `ok` and exited 0. **A
Chromium process is likelier to be killed than to exit non-zero**, and a timeout has the same
shape (`status: null`, `signal: 'SIGTERM'`), so a regression that stopped the client quitting
would have burned 120s and then said `ok`.

Fixed with three bails in a pinned ORDER: `error` first, because ENOENT and a timeout both
leave `status` null and `error.message` is then the only diagnosis of either (a missing
`electron` gives ENOENT with both streams empty); `signal` next, which carries no exit code to
report; `status` last and unguarded, safe once neither null case can reach it. All three come
before the "did the seam run at all" check, because the everyday failure is a bad spelling in
the case table, which exits 2 having sent nothing — the explanation is already on stderr, and
reporting the silence instead would read as a broken client. Found in code review, after the
author had already tried to close this exact gap once.

### Two anticipated risks: one did not materialise, one will bite on upgrade

- **`Ctrl+A` is NOT swallowed by Electron's default application menu.** This was an
  anticipated risk that could have forced a chord to be dropped from the case table; it did
  not, and Attn is asserted like every other chord.
- **`renderer[3]` is the error level on a scale Electron has DEPRECATED.** `0..3` is verbose,
  info, warning, error, and the harness fails a run in which the renderer threw by filtering
  on that literal — a renderer exception otherwise presents as a window that receives keys and
  does nothing with them. Electron 44's own typings mark the numeric argument `@deprecated` in
  favor of an event object, and a run prints that notice on stderr, so **the literal will
  drift silently on an upgrade**: the filter would just stop matching. It cannot be loosened
  to `renderer[` either, because level 2 arrives on EVERY run here as Chromium's own CSP
  warning and would fail every run. `shot.mjs` filters on the same literal; if the level
  moves, that is the other place to fix.

## The web gateway against both hosts — verified 2026-09-16

**It serves live 3270 screens from both Hercules systems to a real browser, and the session
registry survives a real interruption.** Xvfb, Electron 44 as the browser, gateway on an
ephemeral port, `-insecure` throughout.

### `-insecure` IS REQUIRED and its absence HANGS rather than failing

The gateway makes the HOST connection with the same default-on TLS as every other front end, so
against plaintext Hercules it must be given `-insecure`. Without it the socket does not get
refused — Hercules writes `IAC DO TERMINAL-TYPE` and waits, OpenSSL reads that leading `0xff` as a
record content type, and the connection stalls. Note the two flag families do not share a prefix:
the GATEWAY's own options are double-dashed (`--listen`, `--grace`, `--replay`, `--allow-origin`),
while the client options it inherits keep s3270's single dash (`-insecure`, `-model`, `-scheme`).
`--scheme` is refused as an unknown flag.

### Row-by-row ink, the same method used for the Electron GUI

A capture can be blank, clipped, or of the wrong screen and still be a valid PNG, so the rendered
ink was compared **row by row against what the CLI reports for the same host** — two independent
front ends over the same protocol core, one of them not even a browser.

| host | model | window | rows agreeing on content-present |
|---|---|---|---|
| VM/370 CE, `:3270` | `3278-4-E` | 720x616 | **42 of 43**, the 43rd explained below |
| MVS 3.8j TK5, `:3271` | `3278-4-E` | 720x350 | **24 of 24** |

**The VM disagreement is the CURSOR, and it is the same one the GUI produced**: row 41 carries
exactly **27 ink pixels = 9 x 3**, one cursor bar at scale 1 on an otherwise empty row.
`ScreenText` does not include a cursor, so both views are right. The OIA band carries ink (44 px)
on both hosts. Neither host was logged on: a logged-on VM account makes the next `LOGON`
reconnect past the IPL to `CP READ`, which has produced three false failures here.

**These numbers are IDENTICAL to the Electron GUI's**, which is the point — same renderer, same
atlas, different transport.

### THE CLIPPING BUG IS REAL IN A BROWSER, AND A BROWSER CANNOT RESIZE ITS WINDOW

Model 4 is 43 rows, which with the OIA is 44 x 14 = **616px**. In an 800x600 viewport the entire
OIA row fell **off the bottom of the image** — measured, `row OIA: OFF THE BOTTOM OF THE IMAGE`.
This is the same failure the GUI hit on its first live run, and there `main.ts` fixes it by
calling `setContentSize`. A page has no such power.

`bestScale` floors at 1 and `center` clamps its offsets at 0, so neither rescues it.

The fix is in `canvas/src/renderer.ts`: the canvas is sized to
`max(viewport, drawing)` rather than to the viewport, and the web page's CSS is `overflow:auto`
rather than `hidden`, so the operator can scroll to data that does not fit. Measured both ways
against live VM/370, by instrumenting the built renderer:

| canvas sizing | canvas | viewport | page scrollable |
|---|---|---|---|
| viewport only (before) | 800x600 | 800x600 | **false** — the OIA is unreachable |
| `max(viewport, drawing)` | 800x616 | 800x600 | **true** — the OIA is reachable |

**It costs the Electron path nothing**, which is why changing a shared file was safe: main sets the
content size to exactly `list.width * scale` by `list.height * scale`, so the `max` picks the
viewport and the line does what it always did. **Both GUI goldens still match byte for byte**, and
the served page remains pixel-identical to `synthetic-ispf.sha256`.

### Two sessions, and reattachment across a real interruption

Driven with Node's built-in WebSocket rather than a browser: the browser half is already proven by
`browser-keys.mjs` and `browser-shot.mjs`, and what is under test here is the registry against a
real host holding a real connection open, which no unit test can do. Run with `--grace 8` so the
expiry half does not take a minute.

| step | measured |
|---|---|
| two concurrent sessions | two DISTINCT ids, **both painting a full 43x80 screen** — two Hercules devices, both being driven |
| reattach after 4s (grace 8s) | **no fresh `session` message**, so the SAME session was handed back and repainted |
| reconnect after grace expiry | a **new** id, differing from the old, and a fresh screen |

The absence of the `session` message is the load-bearing observation for reattachment: it is what
says the registry returned the existing `Session` rather than building another one. Note that
neither host showed the documented **0 fields** case here — both devices were being driven — so
that remains a possibility rather than something seen on this run.


## The virtual keypad and the four new keys — keypad NO LIVE RUN 2026-09-17; SYS REQ AND DUP LIVE-WITNESSED 2026-09-21

**SUPERSEDED IN PART, 2026-09-21: Sys Req and Dup now HAVE live wire witnesses on both Hercules
hosts — see *Sys Req and Dup against VM/370 and TK5* at the end of this section. Field Mark and
Newline still have none, and no *keypad button* has been clicked at a host: the 2026-09-21 runs drove
the CLI, which shares `applyAction` with the button but not the click plumbing.** The rest of this
section stands as written.

**Nothing was driven against a host for this feature, deliberately, and this section exists so that
absence is on the record rather than inferred from silence.**

**The argument for not running one, and it is sound as far as it goes.** A keypad button press
produces *the same wire bytes as the equivalent keystroke* — the button carries an `Action`, and that
`Action` goes through the same `applyAction` a chord does — and those bytes are already live-verified
on both hosts. PF and PA in particular have observed host reactions on MVS/ISPF, quoted under *Task
11* above: `ISP088E ... TERMINATED DUE TO ATTENTION INTERRUPT` for PA1 and a bare `READY` redisplay
for PA2. The parts of the keypad that are genuinely new are *local* — a rectangle, a hit test, a
press highlight and a window resize — and every one of them is checked offline, in pixels
(`shot.mjs` 3/3, `browser-shot.mjs` 2/2) or through real Chromium input events (`clicks.mjs`,
9 buttons / 10 actions).

### WHERE THAT ARGUMENT STOPPED: FOUR KEYS, AND ALL FOUR NOW HAVE A LIVE WITNESS

**As written 2026-09-17, none of Sys Req, Dup, Field Mark and Newline had ever been pressed at a host
by anything, and the keypad's verification must not be read as covering them.** They are new in this
branch precisely because no interactive front end could reach them, so there is no earlier run to
inherit. **Sys Req and Dup were witnessed 2026-09-21, Field Mark and Newline 2026-09-24 — the table
below has no `none` entries left.** Two narrower gaps survive all four runs and are named under the
table: **every run drove the CLI, so the click path is still offline-only**, and **Dup's TAB is
unwitnessed** even though its `0x1c` is not.

| key | offline evidence | live witness |
|---|---|---|
| **Dup** | writes EBCDIC `0x1c`, sets MDT, then TABs; mutation-checked both halves | **YES, MVS TK5 2026-09-21 — the `0x1c` is on the wire and the host PARSED it.** The TAB half is **not** witnessed: the panel it was driven on has one unprotected field, where plain `Tab` does not move either |
| **Field Mark** | writes `0x1e` and advances as a typed character; the distinguishing last-cell case is pinned | **YES, BOTH HOSTS 2026-09-24** — the `0x1e` is on the wire and both parsed the field; on VM it is the entire payload. **The advance is witnessed too**, which is the documented contrast with Dup |
| **Newline** | `Keyboard.newline()` has existed since stage 1 and the CLI could always call it | **YES, BOTH HOSTS 2026-09-24** — the record is byte-identical to its control **except the cursor address**, which is what "purely local" looks like on the wire |
| **Sys Req** | the classic **test request read**, `01 6c 61 02` plus modified field data, byte-exact in `core/test/session.test.ts`; the TN3270E `IAC AO` separately in `core/test/tn3270e-session.test.ts` | **YES, BOTH HOSTS 2026-09-21 — and both PREDICTED FORMS appeared, one per host.** The TN3270E `IAC AO` half remains unobtainable here |

### SYS REQ IS NOW REACHABLE *AND ACTIVE* ON BOTH HOSTS — AND AS OF 2026-09-21 IT HAS A LIVE WITNESS

**This section used to say a live witness was UNOBTAINABLE here. That stopped being true on
2026-09-17**, when the non-TN3270E path landed, **and the witness was actually taken on 2026-09-21 —
see *Sys Req and Dup against VM/370 and TK5* below. The classic half is now verified, not merely
implemented.** The TN3270E `IAC AO` half is still unobtainable here, for the measured reason below.

The TN3270E half is still unobtainable here, and for the measured reason it always was: send
`IAC WILL TN3270E` (`ff fb 28`) and both Hercules systems answer `ff fe 28` = **DONT**, measured
three separate times and recorded under *Both hosts REFUSE TN3270E when offered* above. So neither
host will ever take the `IAC AO` branch. **Both take the classic branch instead, and that branch now
sends something.** x3270 splits on exactly this and nothing else — `SysReq_action` is
`if (IN_E) net_abort(); else { ... key_AID(AID_SYSREQ); }` (`Common/kybd.c:2849-2870`).

**WHAT TO EXPECT ON THE WIRE, and it is not the AID anyone would guess.** That `else` branch does
**not** put AID `0xf0` on the wire. `ctlr_read_modified` has a dedicated
`case AID_SYSREQ: /* test request */` (`Common/ctlr.c:770-777`) emitting the four-byte **TEST
REQUEST READ heading** — `EBC_soh`, `EBC_percent`, `EBC_slash`, `EBC_stx` = **`01 6c 61 02`** — in
place of the AID byte and the two-byte cursor address. `AID.SYSREQ = 0xf0` exists in our
`constants.ts`, selects that heading, and is **never** the thing on the wire for this key.

**Two corrections to what this section previously claimed, both found by reading the source rather
than trusting the summary:**

- **The record is NOT four bytes.** It said the `break` "skips the ordinary-AID path entirely. No
  AID byte, no cursor address, no field data." The first two are right and the third is **wrong**:
  the `break` leaves the **switch**, not the function, so the field scan below it runs and the
  modified field data follows the heading. GA23-0059-07 settles it and agrees with x3270 — the
  stream is the heading then "the same as described previously for read-modified operations,
  excluding the 3-byte read heading (AID and cursor address)" (`pages.txt:13786-13789`). So on an
  unformatted VM/370 logon screen expect `01 6c 61 02` followed by every non-null byte in the
  buffer; with nothing modified, expect the heading alone.
- **There is no ETX.** The manual's BSC form ends in one (`pages.txt:13780-13785`) because ETX is
  BSC block framing; the non-SNA form is "the same as for the BSC environment, except there is no
  ETX" (`pages.txt:14180-14184`). Expect `IAC EOR` instead, as for any inbound record.

### WHAT TO RUN IF A HOST IS EVER AVAILABLE FOR THIS

Cheap, and worth doing on the first real host that appears. **Sys Req's classic half needs no new
host — do it on the next VM/370 or TK5 run**; only its TN3270E half still waits on a modern z/VM or
z/OS:

1. **Dup on a real data-entry panel.** On MVS/TSO, put the cursor mid-field and press the keypad's
   `Dup`. Expect `0x1c` in the buffer and the cursor at the **next unprotected field** — the tab is
   the counterintuitive half. Then repeat in a **numeric** field, which the manual says must accept
   it (p. 4-13) where Field Mark must be refused.
2. ~~**Field Mark in the last data cell of a field**, which is where it differs from Dup: it must
   auto-skip like a typed character rather than park on the attribute byte.~~ **DONE 2026-09-24 on
   TK5 — it auto-skips, and a typed character in the same cell is the control that gives that
   meaning.** See *Field Mark and Newline against VM/370 and TK5*. Still open from item 1: **Dup in a
   NUMERIC field**, which needs a panel that has one.
3. **SYS REQ AGAINST VM/370 AND TK5 — the newly available one, and the first thing to do on the
   next live run.** Both take the classic path. Trace the session (`Trace(on)` as the FIRST script
   line — **there is no `-trace` argv flag**, as *The probe* above records, and this step said there
   was until 2026-09-21) and check the inbound
   record is exactly `01 6c 61 02` plus whatever is modified, terminated by `ff ef`, **with no
   `f0` anywhere in it** — a stray `f0` means the ordinary-AID path ran. Then watch the host:
   CP/CMS and MVS are each free to ignore a test request, so **"nothing visible happened" is a
   valid result and is NOT the same as "nothing was sent"** — that is what the trace is for, and
   it is the whole reason this key needed a wire-level witness rather than a screen-level one.
   Worth trying twice: once on the unformatted VM/370 logon screen (expect buffer contents to
   follow the heading) and once on a formatted panel with nothing typed (expect the heading alone).
   Note the keyboard **locks** afterwards, as it does after Enter, until the host writes.
4. **Sys Req against a host that grants the TN3270E SYSREQ function**, which neither Hercules
   system will ever be. Watch for `IAC AO` on the wire, and watch what the host does with it.
5. ~~**Newline**, which needs no host at all to be interesting — but confirm the host does not treat
   the resulting cursor position as an AID, which it should not, Newline being purely local.~~
   **DONE 2026-09-24 on BOTH hosts, and the prediction held exactly**: the inbound record is
   byte-identical to its control apart from the cursor address. See *Field Mark and Newline against
   VM/370 and TK5*.

Do all five **through the keypad button**, not through the CLI: the CLI path is the one already
covered offline, and the button is the path a user actually has. **Items 2, 3 and 5 are done and
item 1 is half done — but every one of them was driven through the CLI, so this instruction is still
outstanding for all of them.** What remains host-side is **Dup's TAB and a numeric field** (both need
a multi-field panel, hence a logon) and **Sys Req's TN3270E half** (needs a host that grants the
function, which neither Hercules system will).

### Sys Req and Dup against VM/370 and TK5 — DONE 2026-09-21, and the keypad button is still untried

**Driven through the CLI, NOT the keypad button, so the advice immediately above is only half taken
and this is an honest partial.** What the CLI shares with the button is `applyAction` and everything
below it — the wire bytes, which is what had no witness. What it does not share is `mousedown` →
`hitTestAt` → IPC, and that plumbing has only ever been exercised offline (`clicks.mjs`). **So the
protocol half of items 1 and 3 is closed and the click half of every item is still open.**

Both runs used the probe's shape — `Trace(on)` FIRST, no logon, so neither can hand the VM reconnect
trap to the next run:

```bash
{ printf 'Trace(on)\nConnect(127.0.0.1:3270)\nWait(3270Mode,20)\nWait(Settle,10)\nScreenText\nSysReq()\n'
  sleep 3
  printf 'ScreenText\nTraceText\nQuit\n'; } \
  | node packages/cli/dist/main.js -insecure -model 3278-2-E > /tmp/sysreq-vm.log 2>&1
```

**FEEDING THE SCRIPT WITH A `sleep` IN THE MIDDLE IS LOAD-BEARING, and it is what made the control
valid.** `parseCommand` is driven by `readline` over stdin (`cli/src/main.ts:166`), so lines are
consumed as they arrive and a `sleep` between two `printf`s holds the connection open for real. A
single `printf` of the whole script runs every line in milliseconds and **quits before the host's
reply can arrive** — see the invalidated control below.

**SYS REQ: BOTH PREDICTED FORMS APPEARED, ONE PER HOST, AND THE PREDICTION WAS EXACTLY RIGHT.**
The section above predicted the heading plus modified buffer contents on VM's unformatted screen and
the heading alone on a formatted panel with nothing typed. Both were observed:

| host | inbound record | matches |
|---|---|---|
| **VM/370** | `01 6c 61 02  11 5b 60  ff ef` | the heading, then an SBA to address 1760 (row 22, col 0) as the modified field data, then EOR |
| **MVS TK5** | `01 6c 61 02  ff ef` | the heading **alone**, as predicted for a formatted panel with nothing modified |

**NO `f0` ANYWHERE IN EITHER RECORD**, which was the specific check: a stray `f0` would have meant the
ordinary-AID path ran instead of `ctlr_read_modified`'s `case AID_SYSREQ`. And **no ETX**, terminated
by `ff ef` as predicted.

**THE HOST REACTION ON VM IS NOT NOTHING, AND THAT IS THE SURPRISE.** The section above prepared for
"nothing visible happened" as a valid result. VM/370 instead **acted on the test request**: the OIA
status area went from `RUNNING   VM370CE` to **`CP READ   VM370CE`**, and the host followed with a
**second Read Partition** (`f3 00 07 01 ff ff 03 80 00`) plus an EraseWrite repainting the logon
panel. MVS TK5 did ignore it, as the section allowed — no reply at all, just the keyboard left locked.

**THE KEYBOARD LOCKS AFTERWARDS ON BOTH HOSTS, as predicted** — the OIA's first field goes `U` → `L`
(`cli/src/status.ts`). On VM it then unlocks again when the host writes; on MVS, which never writes,
it stays locked for the rest of the session. **That difference is itself the tell that VM processed
the request and MVS did not.**

**THE FIRST CONTROL RUN WAS INVALID AND WOULD HAVE MANUFACTURED THE WHOLE RESULT.** Dropping
`SysReq()` but keeping one `printf` gave a log ending at **0.003s** against the Sys Req run's
**0.457s** — so it showed **zero** Read Partitions and no status line at all, and the `CP READ`
transition would have looked like Sys Req's doing when it might merely have been elapsed time. The
valid control holds the connection open for the same 3 seconds and does nothing: **one** Read
Partition, and the status area stays `RUNNING   VM370CE` across both `ScreenText`s. *That* is what
makes the second Read Partition and the `CP READ` attributable. See
[[check-what-a-comparison-covers]] — a control that ends before the effect could appear is not a
control.

**DUP: THE `0x1c` IS ON THE WIRE AND MVS PARSED IT — but its TAB is UNOBSERVABLE on that panel.**
`MoveCursor`-free run on TK5's logon panel, `Dup()` then `Enter`:

```
> 7d 5b 6b  11 5b 6b  1c 40 40 40 …  ff ef
```

AID `0x7d` (Enter), cursor at 1771 = row 22 col 11, SBA to the same, then **`1c`** followed by the
field's trailing blanks. MVS answered with an EraseWrite reading **`INPUT NOT RECOGNIZED`** (EBCDIC
`c9 d5 d7 e4 e3 …`), which is a host that *read the field and rejected its contents* — not a host that
ignored the record. **The MDT half is therefore witnessed too**: an unmodified field is not
transmitted at all, so the `1c` reaching the host proves the MDT was set.

**WHAT THIS RUN CANNOT SHOW, and do not record it as showing it: the TAB.** The cursor stayed at row
22 col 11 across the `Dup()`. That is **not** a falsification of `Dup_action`'s documented tab
(`kybd.c:2790`) — **plain `Tab` does not move on that panel either**, measured in the same session
across two consecutive `Tab`s, because TK5's logon panel has exactly one unprotected field and a tab
from the only field wraps to itself. **Item 1's "cursor at the next unprotected field" check needs a
panel with two or more input fields** — an ISPF panel after logon, which needs credentials this run
deliberately did not use. Still open.

### Field Mark and Newline against VM/370 and TK5 — DONE 2026-09-24, so all four keys are witnessed

**The last two keys with no live witness now have one, on BOTH hosts, each against a matched
control.** Same shape as the Sys Req/Dup runs above — `Trace(on)` and `TraceText` first, no logon, a
`sleep` mid-script so the connection stays open for a real reply, and **driven through the CLI, so
the click path remains offline-only**. The controls differ from the runs by exactly one line, the
`FieldMark()` or `Newline()` call.

**FIELD MARK: the `1e` is on the wire and BOTH hosts parsed the field.**

| host | inbound record | reading |
|---|---|---|
| **VM/370** | `7d 5b 61  11 5b 60  1e  ff ef` | AID Enter, cursor **1761**, SBA to 1760, then `1e` as **the entire field data** — VM's screen is unformatted here, so there are no trailing blanks for it to hide among |
| **MVS TK5** | `7d 5b 6c  11 5b 6b  1e 40 40 40 …  ff ef` | AID Enter, cursor **1772**, SBA to 1771, `1e`, then the field's trailing blanks |

**VM's is the stronger of the two** because the `1e` is the whole payload. Both show the **advance**:
Field Mark is a typed character, so the cursor ends one column past where it began (1760→1761,
1771→1772). **Contrast the Dup witness above, whose cursor did not move at all** — that is the
recorded asymmetry (Dup TABs, Field Mark advances) showing up on the wire, and one run could not have
shown it.
**The MDT half comes free, as it did for Dup:** an unmodified field is never transmitted, so the
`1e` arriving at all proves the MDT was set.
**Host reactions, and they differ:** VM answered with a **Read Partition**
(`f3 00 07 01 ff ff 03 80 00`), which our 105-byte Query Reply satisfied — a host processing the
record. TK5 answered `INPUT NOT RECOGNIZED`, a host reading the field and rejecting its contents.

**THE TK5 CONTROL SHOWS WHY THE SCREEN IS NOT THE TEST HERE: it also says `INPUT NOT RECOGNIZED`.**
A bare `Enter()` on that panel gets the same message, so the rendered screen cannot distinguish Field
Mark from nothing. What distinguishes them is the record: the control is `7d 5b 6b ff ef` — **AID and
cursor only, no SBA and no data at all** — against the run's SBA-plus-`1e`. Judge by trace, as with
Sys Req.

**NEWLINE: purely local, confirmed by a record that is byte-identical to its control except for the
cursor address.** This was the specific prediction in the list above — that the host must not treat
the new cursor position as an AID — and it holds.

| host | control (`Enter` alone) | with `Newline()` first |
|---|---|---|
| **VM/370** | `7d 5b 60  11 5b 60  ff ef` | `7d 5c f0  11 5b 60  ff ef` |
| **MVS TK5** | `7d 5b 6b  ff ef` | `7d 5c f0  ff ef` |

On VM the two records differ in **three bytes and nothing else**: the cursor address goes `5b 60`
(1760) → `5c f0` (1840), exactly one row of 80, while **the SBA and the field data are unchanged**.
Nothing was modified and nothing extra was sent — which is what "purely local" has to look like on
the wire. On TK5 the cursor goes 1771 → 1840 with no SBA in either record. Both hosts then simply
repainted.

**ITEM 2 IS ALSO CLOSED: FIELD MARK AUTO-SKIPS FROM THE LAST DATA CELL, AND IT IS INDISTINGUISHABLE
FROM A TYPED CHARACTER THERE.** This is the case the list above singles out as where Field Mark
differs from Dup, so it was worth positioning the cursor for. TK5's input field runs **1771 to 1898**
(128 bytes, measured by walking `MoveCursor` along it), and its attribute byte is at 1899.

| action at row 23 col 58 (addr 1898, the last data cell) | cursor afterwards |
|---|---|
| `FieldMark()` | **22/11** — the start of the next unprotected field |
| `String(z)`, an ordinary typed character | **22/11**, identical |
| `Dup()` | **22/11**, also identical *on this panel* |

**It did NOT park on the attribute byte at 1899, which is the thing being checked.** The typed
character is the control that gives that meaning: Field Mark must behave like one, and it does.
**Dup agreeing here is NOT evidence that Dup and Field Mark are the same** — this panel has exactly
one unprotected field, so the auto-skip destination and the TAB destination coincide. That is the
same one-field limitation that leaves Dup's TAB unwitnessed, and it is why the table above is read as
"three actions agree on this panel" rather than "Dup auto-skips".
**Mid-field is a different case and was run too:** Field Mark at row 22 col 79 put `1e` at index 74
of a 128-byte field and advanced the cursor to 23/0 — a plain advance, no skip, since the field
continues.

**A TRAP FOR ANY VM RE-RUN: VM/370 SETTLES ON EITHER OF TWO SCREENS, AND THE FIRST ATTEMPT AT THIS
COMPARISON WAS INVALID BECAUSE OF IT.** Consecutive identical invocations landed once at cursor 0/0
(reaching `Wait(Settle)` after 2.0s, AID record `7d c1 50 ff ef`, cursor 80 = row 2) and once at
22/0 (0.44s, the record tabled above). **A run and a control that started on different screens
cannot be compared** — the differing cursor would have been the screen's doing, not Newline's. The
pair above is the matched one: same starting cursor, same timing. Re-run until the control and the
run agree on their starting position, and check the `Wait(Settle)` elapsed time as the tell.

## `playback -b` as a reference oracle — the traces, and how to read them, 2026-09-17

**What this is.** x3270 ships `playback`, which replays a recorded trace as if it were the host,
and in bidirectional mode (`-b`) asserts that the connected emulator's replies match, byte for
byte, what the client that made the recording really sent. **No host and no network are involved**,
which is why it works in this sandbox where TN3270E has never once completed against a reachable
host. It is a stronger oracle than our own `e-server.py` in one specific way: `e-server.py` was
written by us from RFC 2355 and x3270's source, so a misreading we share with it passes; a trace is
a recording of a real host and a known-good client, so it cannot agree with our mistakes.

Committed driver: `packages/cli/scripts/drive-playback.py`, **10 of 10 cases** (measured
2026-09-20). Two of them are witnesses for features that had none: `sscp-lu-data.trc` for BIND
(4 blocks), and `wont-tn3270e.trc` for the `WONT TN3270E` teardown (5 blocks, up from 3 before
that fix). **The four `devname_*.trc` cases each match NINE blocks** — further than any other case
here, because NEW-ENVIRON's per-request `DEVNAME` exchanges interleave with TN3270E's own steps —
and they cover the ITERATION mechanism rather than just the negotiation: disabling the device-name
counter's increment reddens all four. **None of the four requests `USER` or `CODEPAGE`**, checked by
grep across all of them, which is why our `$USER`-derived value never mismatches the recording's
own (`dbcs-wrap.trc` records `USER=pdm`; ours would be whatever the local account is). See
*`playback -b` as an oracle* below. Build the tools with:

```bash
source /opt/lsst/software/stack/loadLSST.bash    # never paste the raw conda path; it is version-pinned
cd ~/src/suite3270-4.5 && make s3270 playback    # ~23 s, exit 0, no extra flags
```

### THREE PROPERTIES OF THE INSTRUMENT, EACH OF WHICH CAN MANUFACTURE A FALSE PASS

1. **`playback` EXITS 0 WHETHER OR NOT IT MATCHED ANYTHING.** `Common/playback.c:373` is literally
   `exit(0); /* needs to be smarter */` at the end of the bidirectional loop. A data mismatch does
   exit 2 (`:961`), but a run that matched **nothing** and hit `Socket EOF` exits 0 exactly like a
   perfect run. **Assert on the `Matched N bytes from emulator` lines.** The guard test in
   `packages/tui/test/harness-flags.test.ts` forbids a `returncode` check for this reason.
2. **It compares only what the trace already contains.** **16 of the 71 shipped traces have no
   emulator side at all** — they are host recordings for renderer tests — so `-b` against one of
   those asserts precisely nothing while printing and exiting like a success.
3. **A TRACE IS A RECORDING OF ONE CLIENT VERSION, NOT A SPECIFICATION.** See the excluded traces
   below; two of them fail against **today's s3270** just as they fail against us.

### THE FORMER STRUCTURAL LIMIT: BIND-IMAGE, RESOLVED 2026-09-19

**This section used to explain why we declined BIND-IMAGE. That decision has been reversed, and
the reasoning below is kept as the record of why, not as the current design.**

**All traces with an emulator side ask for BIND-IMAGE** in FUNCTIONS (`07 00 ...`). We used to
decline it (`REQUESTED_FUNCTIONS`, `packages/core/src/tn3270e.ts`) because granting BIND-IMAGE and
then receiving no BIND made a real client never enter 3270 mode — measured, not theorised, against
x3270's own gate (`telnet.c:2681`). So in every trace that reached FUNCTIONS, our (then) 10-byte
`fffa280307020405fff0` met an expected 11-byte `fffa28030700020405fff0` and the comparison stopped
there, one block short.

**What changed the decision: the hazard was real, but no host anywhere in x3270's 71-trace
collection ever triggers it.** 29 of 29 hosts that grant BIND-IMAGE send a BIND in the same turn
as FUNCTIONS, counted by bytes across all 71 traces (not by grepping decoded `< BIND` annotation
lines — older traces carry none). The advertise-then-stay-silent case existed only in our own
`e-server.py`, because we told it to. So BIND-IMAGE is now requested (`packages/core/src/bind.ts`,
`session.ts`), and the hang it once justified avoiding is refused on its own terms instead of by
never asking: a pre-BIND 3270-DATA record is retained rather than dropped, and a 5-second timeout
executes it if no BIND arrives. **The real BIND witness this unlocked is not `devname_success.trc`**
— that trace needs NEW-ENVIRON, which this client does not implement, and was found not viable —
**but `packages/fixtures/x3270/sscp-lu-data.trc`**, which reaches 4 matched blocks including the
real BIND. See *`playback -b` as an oracle*, above, for the measurement.

### WHAT THE SIX CASES DO PROVE

Against six different real hosts' recorded bytes — two commercial VTAM systems among them — our
`IAC WILL TN3270E`, our `DEVICE-TYPE REQUEST` carrying the model the flag asked for, our
`FUNCTIONS REQUEST` now including BIND-IMAGE, and (on `wont-tn3270e.trc`, whose host sends
`WONT 40` before FUNCTIONS is ever arbitrated) **the whole backoff to classic TN3270**.
Mutation-verified twice: corrupting the device-type string, and reversing the DEVICE-TYPE operand
order, each turn all six cases red. **The operand-order bug is the one real s3270 accepts
SILENTLY** — it logs `DEVICE-TYPE ??8` and stalls — so this is genuinely new coverage rather than
a second opinion on what the unit tests already catch.

**A real gap this work surfaced, AND IT IS NOW FIXED — `e789b4f`, 2026-09-19.**
`wont-tn3270e.trc`'s host answers our FUNCTIONS REQUEST with `IAC WONT TN3270E` — a host withdrawing
an option **we** enabled, spelled the wrong way round from the `IAC DONT TN3270E` case fixed two days
earlier. `telnet.ts`'s `St.Wont` handler only reacted to options in `hisOpts` (options the host does);
TN3270E lives in `myOpts` (options we do), so it was a **silent no-op** — no reply, no teardown, and
`playback` then reported `Socket EOF` waiting for one. Worse than the silence: `tn3270eNegotiated`
stayed true, and that flag short-circuits `is3270Mode()`, so we would have gone on framing TN3270E
against a host that had stopped. **Third instance on this project of one shape — a teardown path that
cleared nothing** — so it routes through the same `disableTn3270e()` as the other two rather than
repeating the rule. x3270 carries the same special case and names it verbatim ("Ugly hack for hosts
that send WONT TN3270E instead of DONT TN3270E", `Common/telnet.c:1879-1889`). **The reply is `WONT`,
not `DONT`**, because the option is ours: we are saying we stop doing it, not answering about what
the host does.

**THIS TRACE IS NOW THE WITNESS FOR THE FIX, at 5 matched blocks instead of 3** — `WILL TN3270E`,
`DEVICE-TYPE REQUEST`, `FUNCTIONS REQUEST`, **`WONT TN3270E`**, then `WILL TERMINAL-TYPE` on the
classic path. All five are asserted, so a regression to silence cannot pass quietly: reverting the
fix fails with *"matched 3 blocks, expected at least 5"*, verified by mutation.

**It stops on a divergence that is NOT our bug**, which is why its case now carries
`mismatch_ok=True`. At the 6th block we send TERMINAL-TYPE `IBM-3278-4-E`; the recording sent the
**color digit** `IBM-3279-4-E` (its line 105) while still sending `IBM-3278-4-E` for its own TN3270E
DEVICE-TYPE (line 78). That is `wrongTerminalName`: `telnet.c:2104` uses the color digit when
`model_num < 4` **or** the resource is set, and this recording is a model 4 with it set (`Model
3279-4-E` in its header) — the same mechanism that excludes `sruvm.trc` and `rpqnames.trc` below.
Before the fix the run ended in `Socket EOF`, which emits no mismatch line at all, so the flag was
unnecessary then and is load-bearing now.

### THE EXCLUDED TRACES, EACH WITH ITS MEASURED REASON

An unexplained absence invites someone to add the trace back and misread the failure, so:

- **`sruvm.trc`, `rpqnames.trc`** — recorded by **c3270 v3.3.10alpha1 (2009)**, and they expect
  `IBM-3279-4-E` in TERMINAL-TYPE. **Modern s3270 4.5ga6 sends `IBM-3278-4-E` and mismatches them
  IDENTICALLY to us**, which is the only reason we can say the trace is stale rather than our
  client wrong — run the known-good binary before believing any mismatch. With
  `-xrm '*wrongTerminalName: true'` s3270 satisfies TERMINAL-TYPE and gets all the way into Query
  Reply, then diverges on its own RPQ names, which we do not implement.
- **`ft_cut.trc`, `ft_cut_ewa.trc`, `ft_dft.trc`** — classic TN3270 with no option 40 at all, which
  would otherwise make them ideal. They were recorded in color mode, and **x3270 builds `3279` for
  TERMINAL-TYPE but `3278` for the TN3270E DEVICE-TYPE**: `create_model()`
  (`Common/model.c:135-138`) picks the digit from `mode3279`, and `create_3270_termtype`'s
  `force_3278` argument (`Common/telnet.c:2103-2106`) is true only at the TN3270E call site
  (`:2122`). We always send `3278`, so TERMINAL-TYPE differs by one digit.
- **The 16 host-only traces** (`b3270/Test/*`, `s3270/Test/930.trc` and others) — no emulator side,
  so `-b` asserts nothing.

### TWO HARNESS DEFECTS THAT PRESENTED AS CLIENT BUGS

The lesson generalizes and this project has now hit it three times: **when a NEW harness says the
client is broken, suspect the harness until it has satisfied a known-good client.**

1. **A readiness CONNECT PROBE is accepted AS the emulator.** `playback` serves one connection at a
   time (`playback.c:350` accepts, then the entire bidirectional loop runs before the next accept),
   so the probe consumed the session and the real client was never served. Result: a confident
   **"0 of 5 cases passed"** whose log showed one expectation then `Socket EOF` — indistinguishable
   from our client connecting and saying nothing. **This is the same defect that once made
   `drive-e.py` fail all seven of its cases.** Wait on playback's own stdout announcement instead.
2. **`playback` never `fflush`es that announcement** (`playback.c:283`), and stdout to a pipe is
   fully buffered — so waiting for the line on a **pipe hangs forever**. A chatty trace would also
   deadlock on one pipe buffer with nobody draining it, which this project has been bitten by
   before. The harness gives playback a log **file** under `stdbuf -oL` and tails that.

### AND ONE ABOUT THE GUARD TEST ITSELF

Its four assertions were each mutation-falsified separately — but **the first attempt at the fourth
was a silent no-op whose anchor never matched the source**, so it reported "8 passed" while proving
nothing about the assertion under test. Asserting the anchor exists *before* mutating is what
exposed it. **A mutation check that cannot fail is worse than none, because it certifies.**

## The TUI's `Ctrl-T` transfer form against live VM/CMS — verified 2026-09-23

**THE FIRST LIVE RUN OF INTERACTIVE FILE TRANSFER.** The transfer *engine* has been
live-verified on both hosts since 2026-08-18; the *form* had no witness until now, and those
two claims must stay separate because the code underneath is the same. It is now closed for
VM/CMS in both directions.

**Result: 29 of 29 steps matched, and the 249-byte binary round-tripped BYTE-IDENTICALLY.**

```
/tmp/form-src.bin   3c0f28c0000d3d6098eec6982b44977bb14e4e9841e995741d7d6b902df6a5de
/tmp/form-back.bin  3c0f28c0000d3d6098eec6982b44977bb14e4e9841e995741d7d6b902df6a5de
cmp: identical
```

Reproduce it with the new flow in the existing pty harness:

```bash
head -c 249 /dev/urandom > /tmp/form-src.bin && rm -f /tmp/form-back.bin
TN3270_PASSWORD=CMSUSER python3 packages/tui/scripts/live-drive.py vmxfer
cmp /tmp/form-src.bin /tmp/form-back.bin
```

**COMPARE BYTES, NOT THE STATUS LINE.** A transfer that reports success and writes a wrong
file is the failure mode here, and the form says `done: 249 bytes transferred` either way.
The harness asserts on screens; the `cmp` is what makes the run mean anything.

### What the form actually looked like, on a real host

Straight out of `/tmp/live-vmxfer-panels.txt`, the send:

```
  File Transfer (IND$FILE)
  Direction   send
  Host        vm
  Local file  /tmp/form-src.bin
> Host file   FORM TEST A
  Mode        binary
  Exist       keep
  Recfm       -

done: 249 bytes transferred
```

Three things this confirms that no unit test could: the form renders **opaquely** over a live
host screen (no host text bleeding into any line); `Recfm` appears on the send and **is absent
from the receive form**, which is the applicability rule working against real data rather than
a fixture; and **CMS file names with spaces need no quoting here**, unlike the CLI, where
`HostFile="RT TEST A"` is required because `splitArgs` breaks on spaces. The form has no
argument splitter in the path, so `FORM TEST A` is typed literally.

**The host's own view, which is the independent check:**

```
LISTFILE FORM TEST A (DATE
Filename Filetype Fm  Format    Recs Blocks     Date    Time
FORM     TEST     A1  V    80      4      1  09/23/26   23:36
Ready; T=0.01/0.01 23:36:25
```

CMS holds the file, `V 80`, 4 records — written by the form, then read back identically.

### A REAL DEFECT THE LIVE RUN FOUND, AND NO TEST COULD: THE 24x80 REFUSAL LOST ITS REMEDY

Driving the TUI at `-model 3278-4-E` against VM and submitting the form produced, on screen:

```
CUT file transfer needs a 24x80 screen; this session >
```

The message was **109 characters** against the form's status line of **54**, so every word of
the remedy — `Restart with -model 3278-2-E, or wait for DFT` — was truncated away. That is the
only reason the message is worded at all: `-model` is parsed once at launch and runtime
model-switching does not exist, so a user cannot fix this from inside the running client.

**Every unit test read `r.error` rather than what was drawn, so all sixteen passed.** The fix
puts the action first —

```
restart with -model 3278-2-E: CUT needs 24x80, not 43>
```

— and the new test renders the refusal through `transferLines` and asserts the remedy survives
truncation. Mutation-verified by restoring the old wording: it reddens.

**THIRD INSTANCE OF ONE SHAPE ON A SINGLE BRANCH.** The keypad-style help string was 59
characters and lost the key that closes the form; the timeout message was 113 and lost
`(press Attn or Clear)`; this was 109 and lost the restart. **On a 54-column line, put the
action first — and assert on what is DRAWN, not on what the function returns.**

### Two harness fixes, both measured rather than guessed

1. **CMS answers a failed `ERASE` with `Ready(00028);`** — the return code in parentheses — and
   `File 'FORM TEST A' not found.` in **mixed case**. A step matching `["Ready;", "NOT FOUND"]`
   times out on a screen that plainly says both. Match the stems `Ready` and `not found`.
2. **The keystroke counts are derived from `TRANSFER_FIELDS` and applicability, not guessed.**
   On a fresh *receive* form Tab visits only `direction host localFile hostFile mode exist` —
   `recfm`/`lrecl`/`blksize` are send-only and `cr` needs ascii mode — so the send flow sets
   Direction *first* and counts against the longer list that reveals. **Getting this wrong is
   silent**: a path typed into the wrong field is still a valid string.

### What is still unverified

- **MVS/TSO through the form.** The CLI's `Transfer()` is verified there; the form is not. The
  flow is `vmxfer`-shaped but TSO needs quoting decisions (`'HERC01.X.Y'` vs userid-relative)
  that the form passes through verbatim, so it deserves its own run rather than an assumption.
- ~~**A canceled transfer mid-flight.**~~ **CLOSED 2026-09-24 ON BOTH HOSTS** — see
  *Mid-flight cancellation*. A 249-byte transfer is indeed too fast; 200 KB was the measured
  answer.
- ~~**The `Lrecl`-with-`Recfm=V` asymmetry through the form.**~~ **CLOSED 2026-09-24** — see
  *CMS ignores `LRECL` with `RECFM V`*.

## The transfer form against live MVS/TSO — verified 2026-09-24

**BOTH HOSTS ARE NOW CLOSED FOR THE FORM.** The VM/CMS run above was the first; this is the
second, and it exercises the *other* dialect — TSO's parenthesised `RECFM(V) LRECL(1024)`
against CMS's bare `RECFM V`, which is the dialect seam the design anticipated.

**Result: 26 of 26 steps, both directions, the same 249-byte binary ROUND-TRIPPING
BYTE-IDENTICALLY**, with TSO's own `LISTDS` as the independent check.

```
/tmp/form-src.bin        3c0f28c0000d3d6098eec6982b44977bb14e4e9841e995741d7d6b902df6a5de
/tmp/form-back-tso.bin   3c0f28c0000d3d6098eec6982b44977bb14e4e9841e995741d7d6b902df6a5de
cmp: identical
```

```bash
head -c 249 /dev/urandom > /tmp/form-src.bin && rm -f /tmp/form-back-tso.bin
TN3270_PASSWORD=<password> TN3270_USER=HERC01 python3 packages/tui/scripts/live-drive.py tsoxfer
cmp /tmp/form-src.bin /tmp/form-back-tso.bin
```

### A LIVE TSO STALL AT 0 BYTES, 2026-10-27 — AND THE ANSWER WAS THE SECTION BELOW

The user drove a GUI transfer to TSO **from inside ISPF** and got:

    press Attn or Clear: host may still be transferring. stalled: no CUT frame from the
    host within 30s, 0 bytes (host may want 24x80; this session is 43x80)

**They read it as "it is not doing DFT at all", which was the natural reading and was wrong.**
`IND$FILE` typed into an ISPF command field never runs — ISPF paints a response, so
`sawNonFrameScreen` is true and the geometry clause fires, while no CUT frame and no `0xd0` ever
arrive and the byte count is a truthful zero. **The fix was to transfer from `READY`.**

**THREE THINGS THE MESSAGE GOT WRONG, all fixed the same day:**

1. **It only ever says "no CUT frame".** `armFrameTimer`'s text is CUT's, but BOTH engines re-arm
   that timer — so on a DDM-advertised session it named a protocol the host may never have been
   asked to speak. It now adds **`(we offered CUT or DFT)`**, from `session.ddmAdvertised`. It
   deliberately does NOT claim which engine the host *chose*: `committed` is still `undefined` at
   the timeout by construction.
2. **The geometry clause led with a guess.** `sawNonFrameScreen` is a MEASUREMENT and geometry is
   an inference, so the clause now leads with *the host ANSWERED but sent no transfer frame — read
   its screen*, and offers both a misdirected command and a 24x80 demand as candidates. The host's
   own screen says which; ours cannot.
3. **`frontend/src/session.ts` said the `-ddm` default was OFF.** It flipped ON 2026-09-29 and the
   comment went stale for a month. **It nearly supplied a false explanation** — that DDM had not
   been advertised, so the host fell back to CUT. Both polarities are now pinned by a test, which
   was mutation-verified in each direction.

**The page that looked like an answer and was not.** `jaymoseley.com`'s IND$FILE page states
*"Currently IND$FILE only supports CUT mode file transfers which limits the buffer size to that of
the screen (24x80=~1900)"* — but it documents Rayborn's **v1.0.6**, and TK5 runs **FFTP 2.0.5** by
the same author. Our own `0xd0` measurements stand. **A documented limitation can be a VERSION's
limit rather than the program's**, which is [[support-matrices-document-clients]] with the client
and the server swapped.

### `IND$FILE` ON TK5 IS A PLAIN TSO COMMAND, RUN FROM `READY`

Confirmed by the user and borne out by the run: TK5's `IND$FILE` is **Mike Rayborn's Free
File Transfer Program 2.0.5**, installed from the CBT disks, and its usage text
(`IND$FILE {GET|PUT} 'dataset.name' options`) is an ordinary TSO command. **No ISPF panel is
involved** — the flow leaves ISPF with `X` and transfers from `READY`, which is also where
`packages/cli/scripts` drove it. The form itself needs no ISPF anything, since it owns the
keyboard and types into whatever input field the screen offers.

### The form on a real TSO session, and what it shows that VM's run could not

```
  File Transfer (IND$FILE)
  Direction   send
  Host        tso
  Local file  /tmp/form-src.bin
  Host file   FORMV.BIN
  Mode        binary
  Exist       keep
  Recfm       variable
> Lrecl       1024
  Blksize     -

done: 249 bytes transferred
```

**`Blksize` is DRAWN here and was ABSENT on VM.** That is the applicability rule
(`blksize` requires `host !== 'vm'`, because CMS files have no block size) doing its job
against two real hosts rather than against a fixture — the strongest form of that check
available, and it needed both runs to be worth anything.

**The host's own view, which is the independent check:**

```
LISTDS 'HERC01.FORMV.BIN'
 HERC01.FORMV.BIN
 --RECFM-LRECL-BLKSIZE-DSORG
   VB    1024  1028    PS
 --VOLUMES--
   TSO003
 READY
```

Note **`VB`, not `V`** — TSO reports the blocked form, so a readback cannot string-compare
against what was sent. Already recorded on 2026-09-22 from `transferCommand` directly;
now seen end to end through the form. `BLKSIZE 1028` is the host's own choice (`LRECL+4`
for a variable-length record's RDW), not ours: the form sent no `Blksize`.

### BOTH TSO QUOTING FORMS WERE EXERCISED IN ONE SESSION, DELIBERATELY

TSO quoting is **semantic, not syntactic**, and the form passes the name through verbatim as
x3270 does. So:

- **The send used `FORMV.BIN` UNQUOTED** and TSO prepended the userid, creating
  `HERC01.FORMV.BIN` — which `LISTDS` above confirms.
- **The receive used `'HERC01.FORMV.BIN'` QUOTED**, i.e. absolute.

Both are legitimate requests and only the operator knows which is meant. Running one of each
in a single session is what proves the form is not quietly normalizing them.

### `Recfm=variable`, never `fixed`, and this is a byte-comparison matter

`fixed` PADS to the record boundary: the same 249-byte payload came back as **320 bytes —
249 followed by 71 nulls** — because a fixed-record dataset cannot record that its last
record was short (`ceil(249/80) = 4` records x 80 = 320). Correct behavior, and it fails a
`cmp`. Measured 2026-08-18 through the CLI and unchanged; the form offers `variable` as the
second of three cycle states for exactly this reason.

### THE USERID WAS NOT LEFT HELD, AND THAT WAS CHECKED RATHER THAN ASSUMED

`IKJ56425I LOGON REJECTED, USERID IN USE` is the trap here, and it looks exactly like a
failure of the thing being tested. The flow reached its own `LOGOFF` (final panel: the fresh
TK5 VTAM banner), and **a follow-up logon confirmed `HERC01` free** — no `IN USE`, reached
`READY`, logged off again cleanly.

**One caution learned in that follow-up: the `tk5` flow expects the ISPF TUTORIAL and sends
`X` (exit to READY) unless `TN3270_TUTORIAL` is set**, so running it bare times out waiting
for a tutorial panel while sitting at `READY`. That is a flow-selection mistake, not a host
or client fault — but it ends without reaching `LOGOFF`, so it is exactly the way to strand a
userid by accident. Use `tsoxfer`, or set `TN3270_TUTORIAL=1`.

### What is still unverified, after both hosts

- ~~**Canceling a transfer mid-flight.**~~ **CLOSED 2026-09-24, on BOTH hosts** — see
  *Mid-flight cancellation*.
- ~~**`Lrecl` with `Recfm=V` as a disagreement between the hosts.**~~ **CLOSED 2026-09-24.** TSO's
  half was witnessed by this run (`LISTDS` reporting `1024`); **CMS's half was closed the same day
  by a three-case comparison** — see *CMS ignores `LRECL` with `RECFM V`*.

**NOTHING ON THE TRANSFER FORM IS NOW UNVERIFIED AGAINST A LIVE HOST.** Both directions, both
hosts, both dialects, both quoting conventions, mid-flight cancellation, the geometry refusal and
the `LRECL` asymmetry all have witnesses.

## MID-FLIGHT CANCELLATION, live against VM/CMS — verified 2026-09-24

**THE LAST UNWITNESSED PIECE OF THE TRANSFER FORM, AND THE ONE THAT MATTERS MOST**, because
it is the only part whose *purpose* is what the host does afterwards. `CutTransfer.cancel`,
the abort response bytes and PF2 had unit tests and no live witness at all until now.

**Result: the host LEFT TRANSFER MODE and returned CMS to its own prompt.**

```
Transfer canceled by user          <- our form
>> TRANS99 - Protocol error        <- MECAFF's IND$FILE, terminating
Ready; T=0.13/0.14 00:19:20        <- CMS, back at its prompt
```

Everything afterwards behaved normally: `ERASE CANC TEST A` answered `Ready;`, and `LOGOFF`
completed with `CONNECT= 00:00:37` — one fresh session, so the result is not contaminated by
a reconnect.

### PROVING IT WAS ACTUALLY MID-FLIGHT IS THE HARD PART, NOT THE CANCEL

A cancel sent before the first frame or after the last exercises **nothing**:
`CutTransfer.cancel` is idempotent and a completed transfer swallows it. So the harness
(`/tmp/cancel-test.py`, reproduced below in outline) waits for the status line to read
`transferring...`, records the byte count **at that moment**, sends `Esc`, and requires the
final count to be far short of the file size.

```
canceling a 204800-byte transfer mid-flight
  progress when canceling: 17641 of 204800 bytes     <- 8.6% in
  byte counts seen after the cancel: 22069 23162 23162 24261
  'canceled by user'   present: True
  'bytes transferred'  present: False                 <- it did NOT complete
```

**24261 of 204800 is the proof.** A canceled transfer reporting 204800 was not canceled.

### THE ABORTED UPLOAD LEAVES A PARTIAL FILE ON THE HOST, and that is correct

Measured by comparing the two `ERASE`s in one run: the **pre-run** `ERASE CANC TEST A`
answered `File 'CANC TEST A' not found.`, and the **post-cancel** one answered a bare
`Ready;` — so a file existed by then. The host wrote what it had received before the abort,
which is the only thing it can do. **An operator canceling an upload must therefore expect a
truncated host file, not the absence of one**, and clean up if that matters.

### HOW BIG A FILE, MEASURED RATHER THAN GUESSED

CUT against local Hercules is **much faster than it looks** — roughly 15 ms per frame, not
the 50 ms first estimated:

| size | frames | per direction |
|---|---|---|
| 249 B | 1 | instant — **far too fast to interrupt** |
| 20 KB | ~19 | ~1 s |
| 200 KB | ~185 | **~2.8 s — the size used here** |

**Encoding expansion is 1.727x on random data**, measured through `CutCodec.localToHost`
rather than estimated: bytes outside the codec's current quadrant cost two encoded bytes, so
~1107 source bytes fit in the 1912-byte frame payload. Random data is the worst case and
therefore the right choice for a timing probe. **200 KB round-trips byte-identically in both
directions** (verified separately before the cancellation test, so a failed cancel could not
be confused with a size the transfer could not handle).

### THE VM RECONNECT TRAP BIT AGAIN, AND THE LESSON IS SHARPER THAN THE OLD NOTE

Three consecutive runs timed out at `0 bytes` with `Transfer(): transfer no CUT frame from
the host within 30s`, including one using the **committed, known-good**
`packages/cli/scripts/transfer-vm.txt` with only a filename changed. Every one showed
`DMKCFC001E ?CP: QUERY` at the state proof. **The cause was not a stranded machine from an
earlier script — it was the OPERATOR being logged on as `CMSUSER` at the time.** The
`LOGON` reconnected to their live session, and each script's closing `LOGOFF` then logged
*them* off.

**So the old note "a failed transfer hands the trap to the next run" understates it: ANY other
CMSUSER session, human or scripted, produces an identical signature.** `QUERY DISK A`
answering `?CP:` means the run is void and says nothing about the client — and **it is not
safe to "clean up" by logging the machine off**, because the session may not be yours. Ask.

The distinguishing evidence when it is genuinely clear: `QUERY DISK A` answers with the disk
table (`CMS191 191 A R/W ... 65422` blocks free) and `Ready;`, and the closing `CONNECT=`
spans only the current run.

### AND ON MVS/TSO — verified 2026-09-24, with a DIFFERENT observable

The same harness (`cancel-transfer.py tso`) against the other `IND$FILE` implementation.
**Worth running both**: what we send is our code, but what the host does with an abort is
theirs, and only the host can say whether it left transfer mode.

**Result: canceled at 15430 of 204800 bytes, final count 23162 — and TSO also returned to
its prompt.** Same conclusion as VM, reached through different evidence:

| | VM/CMS (MECAFF) | MVS/TSO (Rayborn FFTP 2.0.5) |
|---|---|---|
| host's own message | **`>> TRANS99 - Protocol error`** then `Ready;` | **nothing at all** — straight back to `READY` |
| next command works | `ERASE` → `Ready;` | `DELETE` → `READY` |
| clean logoff after | `LOGOFF AT 00:25:44` | `HERC02 LOGGED OFF TSO AT 01:26:52` |
| partial file left | **yes** | **yes** |

**THE DIFFERENCE IS THE HOST'S VERBOSITY, NOT ITS BEHAVIOR, and that matters for how a
future run is judged.** MECAFF announces the aborted conversation as a protocol error; FFTP
says nothing and simply ends. **So "the host printed an error" is NOT the test** — a silent
return to the prompt is an equally correct outcome, and on TSO it is the only one available.
The test is that the NEXT COMMAND IS OBEYED, which is what both `DELETE`/`ERASE` lines show.

**A partial dataset is left on TSO too**, measured the same way as on CMS by comparing the
two `DELETE`s in one run: the **pre-run** one answered `ENTRY HERC02.CANC.BIN NOT FOUND+ /
**ENTRY ... NOT DELETED / LASTCC=8`, and the **post-cancel** one answered a bare `READY`. So
the rule generalizes across both dialects: **an aborted upload leaves a truncated host file,
not the absence of one.**

**The VM result was re-run after the harness was generalized** and reproduced byte-for-byte
(17641 of 204800, same final counts) — a refactor of a live harness is exactly the kind of
change that can silently invalidate the result it was written to capture.

## CMS IGNORES `LRECL` WITH `RECFM V` — confirmed on the wire, 2026-09-24

The last open question on the transfer work, and it is now closed by a **three-case** run in
one session (`/tmp/lrecl-vm.txt`, a variant of the committed oracle). The asymmetry was
measured through `transferCommand` on 2026-09-22; this confirms it end to end against the
live host.

| case | command we sent | CMS `LISTFILE (FORMAT` reports |
|---|---|---|
| LR1 | `IND$FILE PUT LR1 TEST A (RECFM V LRECL 80` | **`V 80`** |
| LR2 | `IND$FILE PUT LR2 TEST A (RECFM V` | **`V 80`** — identical |
| LR3 | `IND$FILE PUT LR3 TEST A (RECFM F LRECL 80` | **`F 80`** |

**LR1 and LR2 are indistinguishable, so CMS ignores `LRECL` when `RECFM` is `V`.** The 1000-byte
payload was deliberately **not** a multiple of 80, so a differing record length would have shown
as a different record count rather than coincidentally matching.

**CASE 3 IS THE LOAD-BEARING ONE AND THE REASON THIS IS EVIDENCE AT ALL.** Without it, "the two
V cases match" cannot distinguish *a host that ignores the keyword* from *a client that never
sent it*. LR3 differs (`F 80`, not `V 80`) from a command whose only change is the RECFM letter,
which proves the keyword really does reach the host and is really parsed. That is the same
three-case discipline the 2026-09-22 measurement used, and it is the whole design of the check.

**So the field STAYS ENABLED for `Recfm=V`**, and the README's wording stands: TSO honors
`LRECL` as a *maximum* record length (`VB 1024` measured through the form on 2026-09-24, against
`VB 255` without it), CMS ignores it, and disabling the field would make a real TSO attribute
unexpressible in order to satisfy a VM quirk. x3270 agrees — both its branches gate `LRECL` on
`recfm != DEFAULT_RECFM` only, with no `V` check (`ft.c:721-726`, `ft.c:763-766`).

Clean run: state proof `Ready;`, three transfers complete, `CONNECT= 00:00:09` (one session),
`LOGOFF AT 00:33:08`.

## MVS/TSO OFFERS DFT AND VM/370 DOES NOT — measured both ways on both hosts, 2026-09-24

**This retires the standing claim that "neither Hercules host speaks DFT, so stage 2 has no live
witness". That claim described OUR ADVERTISEMENT as a property of the hosts.** Both earlier
measurements were taken while we had never sent Query Reply (Distributed Data Management), QCODE
`0x95` — which is the only thing that lets a host choose DFT over CUT. See
`docs/superpowers/specs/2026-09-24-dft-file-transfer-design.md` for why that switch is ours and not
the host's (`ft_cut.c:440`/`ft_dft.c:175` *report* the protocol that arrived; they do not select one).

Scripts, both committed with their results in their headers:

    node packages/cli/dist/main.js -insecure -model 3278-2-E -ddm off < packages/cli/scripts/ddm-probe-vm.txt
    node packages/cli/dist/main.js -insecure -model 3278-2-E -ddm on  < packages/cli/scripts/ddm-probe-vm.txt
    sed "/^String/s/TK5PASSWORD/$TN3270_PASSWORD/" packages/cli/scripts/ddm-probe-tso.txt | node packages/cli/dist/main.js -insecure -model 3278-2-E -ddm off
    sed "/^String/s/TK5PASSWORD/$TN3270_PASSWORD/" packages/cli/scripts/ddm-probe-tso.txt | node packages/cli/dist/main.js -insecure -model 3278-2-E -ddm on

| Host | `-ddm off` | `-ddm on` |
|---|---|---|
| MVS 3.8j TK5 | 0 × `0xd0`, 249 bytes round-tripped over CUT | **4 × `0xd0`**, both transfers time out at 0 bytes |
| VM/370 MECAFF | 249 bytes round-tripped over CUT | 249 bytes round-tripped over CUT, **0 × `0xd0`** |

**One byte of advertisement is the only variable** — same script, same client build, same session
shape. That is what the flag is for, and it is why the probe is attributable.

### What TK5 actually sent

    < f3 00 06 40 00 f1 c2 00 29 d0 00 12 01 06 01 01 ...  03 09 46 54 3a 44 41 54 41
    = # WriteStructuredField unknownSF(0x40,3B) unknownSF(0xd0,38B)

and again at 32B. SFID `0xd0` is `SF_TRANSFER_DATA`. **Both frames decode as `TR_OPEN_REQ`
(`0x0012`), and their lengths `0x29` and `0x23` are exactly the two `dft_open_request` accepts**
(`ft_dft.c:146-157`) — predicted from the source before any host was touched, then sent by a real host
in one session. The trailing `46 54 3a 44 41 54 41` is ASCII **`FT:DATA`**, *not* `FT:MSG`, so
`message_flag` is false and these are real file opens rather than the message channel.

### THE FAILING TRANSFER IS THE POSITIVE RESULT, and the trap reverses later

We have no DFT parser, so `-ddm on` on TK5 fails with `no CUT frame from the host within 30s after 0
bytes`. **Judging this probe by whether the transfer succeeded would have inverted the finding.**
Note the direction changes once a parser exists: *today* success means the host chose CUT and failure
means it chose DFT; *afterwards* both end in a transferred file and only the trace distinguishes
`SF_TRANSFER_DATA` frames from CUT screens. Same rule as the Sys Req run — judge by trace.

### VM's result is a measurement, not an absence of one

Our unit `00 0c 81 95 00 00 40 00 40 00 01 01` was on the wire 16 times and Summary listed `0x95`,
against four Read Partitions from VM (`type=0x03, reqtyp=0x80, qcodes=[0x00]`). **MECAFF saw DDM and
declined it.** Without that check the run would have been indistinguishable from a client that never
sent the unit — which is the whole reason `TraceText` was added to the VM probe.

### Consequences

- **Stage 2 has a live witness on TSO, and TK5 is the reference host** — to be driven at **43x80**,
  the geometry that motivated the stage and that CUT refuses.
- **VM is the control**, exercising the advertised-and-declined path that proves the flag does not
  break a CUT host.
- CUT keeps its witnesses on both hosts, because `-ddm` defaults off.

Clean runs: no `?CP:` on VM and `LOGOFF AT` present in both VM runs; no `IN USE` on TK5 and both TSO
runs ended at a fresh VTAM logon panel. No userid was stranded.

## The transfer window's four teardown paths — verified by hand under Xvfb, 2026-10-01

**BY HAND BECAUSE NOTHING ELSE CAN REACH THEM, and this section exists so a green `npm test` is not
mistaken for evidence.** `packages/gui/test/transferTeardown.test.ts` pins these four wirings as
SOURCE TEXT — `main.ts` calls `app.whenReady()` in its module body, so it cannot be imported, and the
handlers live inside that callback's closure. Those assertions would pass against a `shutdown` that
did nothing. The controller's own half *is* unit-tested properly against a fake
(`transferWindow.test.ts`: `shutdown` cancels, is idempotent, survives a throwing `cancel`, and a
late ending cannot resurrect a run). What follows is the behavioral half.

Driven with the REAL `createTransferController` from `dist/`, real parent and child
`BrowserWindow`s, and a counting `cancel`, reproducing `main.ts`'s wirings verbatim.

### Closing the TERMINAL window mid-transfer — the fourth instance of the teardown bug

**The mechanism, measured first on a bare parent/child pair:** closing a child window's PARENT
destroys the child and fires the child's `closed` **without ever firing its `close`**.

```
--- closing PARENT only ---
EVENT child closed            <-- `close` never fired, so the close guard is BYPASSED
EVENT parent closed
EVENT window-all-closed
child destroyed? true
```

So the close guard at `main.ts`'s `tw.on('close')` cannot see this path at all. And `closed` runs
*before* `window-all-closed` → `app.quit()` → `before-quit`, so the quit hook arrives too late:

```
WITHOUT the fix (the committed code):     WITH the fix:
running after submit: true                running after submit: true
--- closing the PARENT window ---         --- closing the PARENT window ---
EVENT closed                              EVENT closed
                                          CANCEL CALLED
EVENT before-quit transfer=UNDEFINED      EVENT before-quit transfer=UNDEFINED
RESULT cancel called 0 time(s)            RESULT cancel called 1 time(s)
```

`transfer` is already `undefined` by the time `before-quit` runs, so **`before-quit` is not
sufficient on its own** — the non-obvious part, and why the fix is a `shutdown()` inside the `closed`
handler, ordered BEFORE the two assignments that clear the state. Left unfixed this is the spec's
"`session.dft` set with the window gone": the host's program waits for a frame that never comes.

Not a double cancel on the ordinary paths: a `closed` following a REFUSED close can only happen after
the transfer ended, so `run` is already clear. Cmd-Q does reach `before-quit` first — verified order
`before-quit` → child `close` → PREVENTED → `closed` — and both `shutdown` and
`TransferRun.cancel` (`transferRun.ts:388`) are idempotent.

### The session dropping underneath

`Session.handleClose` clears its own `dft`, so core does not leak — but the controller kept
`run !== undefined` forever, and `shouldPreventClose()` with it, so **the window refused every close
on a dead session**. The only control left was Cancel, which throws `not connected`
(`session.ts:1513`), gets swallowed by `cancelRun` and reported: an escape by error message rather
than by a working control.

```
running after submit: true
--- session disconnects underneath ---
EVENT disconnect
CANCEL CALLED
shouldPreventClose after disconnect: false      <-- the window can be closed again
RESULT cancel called 1 time(s)
```

The repaint listener (`session.on('disconnect', send)`) stays alongside the new one: a disconnect
still has to redraw the OIA, which is how the operator learns the session dropped.

#### Canceling was NOT sufficient — the pre-merge review found the form was never told, 2026-10-01

**The run above proves `cancel` is REACHED. It does not prove the FORM learned anything, and it did
not.** With a fake `startTransfer` the cancel returns normally; with the real one at **24x80** it
throws `not connected` (`transferRun.ts:438` → `session.sendAID` → `session.ts:1513`) *before* the
driver's own `finish`, so `onDone` never fired — and the old `shutdown` discarded the failure by
design, on the reasoning that "there is nobody left to tell". That is true for a quit and **false for
a disconnect**: the window is still on screen and the operator is still looking at it.

Measured with a real `Session`, real `startTransfer`, real controller and real UI composed together:

```
BEFORE THE FIX                                          AFTER
24x80 (size=1920): running=true  "transferring"  STUCK  running=false "transfer ended: the session disconnected"
43x80 (size=3440): running=false "transfer canceled by user"   running=false  (same honest message)
AFTER CANCEL  running=true "transferring"   (dead)      --
AFTER START   running=true "transferring"   (dead)      --
```

**Geometry-dependent, and 24x80 — the common case — was the broken one:** at any non-CUT geometry
`transferRun.ts:429-432` returns `finish(...)` before the throwing `sendAID`. It then self-healed
after 30 seconds by an undocumented route: `shutdown` did not bump `generation`, so the driver's
still-armed frame timer fired and reported `press Attn or Clear: host may still be transferring` —
**a false message, because the session is gone and there is no host to press Attn at.**

`shutdown` now takes a `ShutdownReason` (`'quit' | 'windowGone' | 'sessionLost'`), sends
`transfer:done` for `'sessionLost'` only, and bumps `generation` so the stale timeout is dropped
rather than contradicting the truth. Both halves are mutation-confirmed in
`gui/test/transferSeamIpc.test.ts`: removing the send reddens 3 tests, and removing *only* the
generation bump reddens the stale-timeout test with that exact false message.

### Still to be driven against a live host

These runs use a fake `startTransfer`, so what they prove is that `cancel` is REACHED on each path.
That it then puts the right bytes on the wire is `TransferRun.cancel`'s own business and is covered
for the TUI by the VM/CMS run above; **a GUI transfer interrupted by closing the terminal window has
not yet been watched against a real host.** That is the next live item for this window.

## THE GUI TRANSFER WINDOW WORKS AGAINST MVS/TSO BY HAND, BOTH DIRECTIONS — 2026-10-27

**Confirmed by the user driving the window themselves**, after the copy/paste work. Both
directions, from TSO's `READY` prompt. This is a BY-HAND witness and is quoted that way: it is not
`live-transfer.py tso`, which has its own scripted record below, and no `cmp` was reported — so it
says the window drives a real MVS transfer, not that the bytes were byte-compared on this run.

**IT TOOK TWO FALSE STARTS, AND BOTH WERE OPERATOR-FACING RATHER THAN CODE DEFECTS. Both are
recorded because each produced a message that sent the diagnosis the wrong way:**

1. **The transfer was started from inside ISPF.** TK5's `IND$FILE` is a plain TSO command run from
   `READY`, so it never ran; the stall looked like a protocol failure. See the 2026-10-27 stall
   entry above for what the message got wrong and how it was fixed.
2. **The download omitted the single quotes.** TSO quoting is SEMANTIC: an unquoted name gets the
   userid prepended, a quoted one is absolute. The upload created one name and the download asked
   for another, so TSO could not find it and **IND$FILE exited `RC=12`** — the host's own message,
   which the improved stall text now tells the operator to read. `LISTDS 'HERC01.NAME'` from
   `READY` settles the real name in one line. Our own `dft-tso.txt` runs one quoted and one
   unquoted transfer in a single session precisely so the form is never seen to normalize them.

**THE REMAINING DEFECT IS OURS AND IS STILL OPEN.** When `IND$FILE` exits `RC=12` the host leaves
transfer mode at once — but **we do not parse the host's `RC=` line at all** (verified by grep: that
text came entirely from TSO). So we waited the full 30 s and then printed *"host may still be
transferring"*, which was FALSE at that moment, in the one clause whose whole job is to say what
state the host is in. Seeing `IND$FILE ended with RC=` should end the wait immediately and report
the host's code. Two cares if it is implemented: do not over-match (a dataset whose CONTENT carries
that text must not trigger it), and `cli/src/runner.ts` has its own copy of the message, so both
must change or they diverge.

**UPDATE 2026-11-12: THE FALSE CLAUSE IS FIXED; THE 30 s WAIT IS NOT.** By the owner's decision
(option A), a transfer that never started (no CUT frame, no DFT frame of any kind) now fails with
x3270's `ftStartTimeout` wording, `transfer did not start within 30s` (suite3270-4.5
`fb-common:34`, `ft_didnt_start` at `ft.c:488-501`; x3270 also waits 30 s and reads nothing off the
screen), followed by the rows the host changed since the command was sent, quoted. Both drivers
call one function, `frontend/src/transferStart.ts`. `press Attn or Clear` leads only while the
keyboard is still locked. **Nothing matches `RC=`**, because the exact TSO text was never
captured: the `IND$FILE ended with RC=` above is a guess, not a quote.

**THE CAPTURE THAT WOULD LET THE WAIT END EARLY (option B), not yet run.** On TK5 from `READY`, with
`Trace(on)` as the FIRST script line (there is no `-trace` argv flag; see *The probe*) and
`TraceText` at the end, so every host write is recorded, not only the final screen:

1. `LISTDS 'HERC01.NOSUCH.BIN'` first, to prove the dataset does not exist (expect `NOT IN
   CATALOG`), then `IND$FILE GET 'HERC01.NOSUCH.BIN'`, quoted. This is the 2026-10-27 RC=12
   reproduction. Run it once with `-ddm on` and once with `-ddm off`, because FFTP may refuse
   differently, or open DFT first, depending on what we advertised.
2. The same `IND$FILE GET` unquoted (`IND$FILE GET NOSUCH.BIN`), since that was the real cause.
3. A WORKING `IND$FILE GET` of an existing dataset, the control. Its writes between Enter and the
   first CUT frame or `0xd0` are what an early-ending rule must NOT misread as a refusal.

What to keep from each trace: every outbound record after Enter, in order, with its WCC
(keyboard-restore bit) and time from Enter; the screen text after each one; and whether a fresh
`READY` appears and on which row, relative to the `READY` already on screen. Those decide whether
"a new `READY` after Enter, with no frame" is a safe signal and how fast it arrives, and they
become the fixtures for the tests.

## The GUI transfer window — LIVE-VERIFIED ON BOTH HOSTS AND BOTH ENGINES, 2026-10-02

**THE WINDOW HAS NOW DRIVEN A REAL TRANSFER, BOTH DIRECTIONS, AGAINST VM/370 CMS: 8 of 8 checks and
249 bytes BYTE-IDENTICAL, reproduced twice.** Harness:
`packages/gui/scripts/live-transfer.py vm`, which logs on, erases the host file, sends, waits for
completion, receives into a different path, and `cmp`s. Confirmed independently afterwards with
`cmp /tmp/gui-xfer-src-vm.bin /tmp/gui-xfer-back-vm.bin`.

```
transfer window: submit -> ok=true status=transferring
transfer window: done -> running=false timedOut=false status=done: 249 bytes   (send)
transfer window: submit -> ok=true status=transferring
transfer window: done -> running=false timedOut=false status=done: 249 bytes   (receive)
PASS BYTES ARE IDENTICAL: identical
```

**BOTH ENGINES ARE COVERED.** VM exercises **CUT** (MECAFF declines DDM); **TSO/TK5 exercises DFT**
and was verified the same day -- 9 of 9 checks, 249 bytes byte-identical, reproduced on two userids.
See item 1 under *STILL OPEN* below, which is now closed, for the TSO specifics.

**FOUR TSO LESSONS THAT COST TWO STRANDED USERIDS -- of which ONE RELEASED ITSELF within the hour,
so re-probe before spending console time. `HERC02` was still held at the end of the session and
wants `/c u=herc02`; `HERC01`, `HERC03` and `HERC04` were verified free. The first lesson is the
embarrassing one:**

1. **`HERC03` AND `HERC04` USE A DIFFERENT PASSWORD FROM `HERC01`/`HERC02`.** This document has
   recorded it since 2026-08 (the credentials paragraph above, from TK5's own manual) -- and three
   runs were spent before it was read. `PASSWORD NOT AUTHORIZED FOR USERID` was literally true and was chased as a client bug.
   **A screenshot settled it in one run where log-reading had failed three times.**
2. **Chromium's `sendInputEvent` FOLDS CASE, and a 3270 field does not fold it back.** The
   all-uppercase password arrived in lowercase. The harness's own docstring had named this exception while walking into it.
   Fixed with `Shift+<letter>`, which **does** carry uppercase: `Shift+C` produces
   `{"kind":"type","text":"C"}` through the renderer's `keydown` path even though a modified chord
   sends no `char` event. **This was a real bug and NOT the cause of the failure above** -- two
   defects with one symptom, and fixing the first one did not move the needle.
3. **TSO RETURNS TO THE VTAM PANEL RATHER THAN PRINTING A LOGOFF MESSAGE.** Waiting only for
   `LOGGED OFF` reported a failure on a logoff that had succeeded -- the userid was verified free
   afterwards. `Logon` and `RUNNING` are accepted too, as `live-drive.py` has always done.
4. **A RUN THAT DIES MID-LOGON NEVER REACHES ITS OWN LOGOFF, which is what strands a userid.**
   HERC01 and HERC02 were lost that way. The scenario's steps are now ordered so **every earlier
   failure still falls through to the logoff step** -- verified deliberately by driving a scenario
   whose every preceding step times out.

**THE SCRIPTED RUN IS `Mode=binary`. The USER separately verified ASCII mode by hand on macOS**, GUI
and TUI, to and from VM -- see *macOS, BY HAND BY THE USER* below, which also explains why that
exercises the HOST's translation and not our unimplemented local one.

**FOUR THINGS THE LIVE RUN FOUND THAT REPLAY COULD NOT, all now fixed:**

1. **The seam quit mid-transfer and killed a real one.** `Ctrl+t` in a keys list makes
   `driveTransferWindow` run inside `maybeSendKeys`, and `quitIfKeysOnly` fires as soon as that loop
   ends -- so the log read `submit -> ok=true status=transferring` and then stopped, with **no
   completion ever observed**. A real send to VM was started and torn down, twice, before this was
   understood. Replay mode cannot see it: there a submit is always refused, so there is never
   anything to cut off.
2. **`__tn3270Submit` returns when the submit is ACCEPTED, not when the transfer ENDS.** Hence
   `__tn3270AwaitDone` and the `done=` step.
3. **A CYCLE FIELD CANNOT BE SET AS TEXT, and the seam echoed the unchanged value honestly while the
   scenario was still wrong.** `direction=send,host=vm` echoed `direction=receive,host=tso`, i.e. a
   RECEIVE aimed at a TSO host. Hence `__tn3270CycleField`, and `__tn3270FieldKind` which asks the
   DOM which control was drawn rather than keeping a second copy of the field table.
4. **`void openTransferWindow()` made any failure in it an UnhandledPromiseRejection** --
   `ERR_FAILED (-2) loading transfer.html`, seen when a timed-out wait called `app.exit` while the
   load was in flight. The old comment claimed `void` *avoided* an unhandled rejection; `void` on a
   rejecting promise is what creates one.

**THREE NEEDLE TRAPS, each of which cost a run, and all three generalize:**

- **The first screen from VM is the HERCULES banner, not VM's.** Waiting for `VM/370` timed out on a
  screen that genuinely does not contain it; the logo appears only after an Enter. (`370` DOES match
  it, via Hercules' own "S/370" -- an accidental match that would have looked like success.)
- **An alternation is only as good as its WEAKEST needle.** `wait:CP READ|VM/370` satisfied on the
  LOGO, a moment before `CP READ` appeared, so the `logon` went in against a locked keyboard and was
  correctly refused. Adding an alternative to cover a second entry state also widens what the first
  state accepts, and the wider needle wins the race.
- **A HELD VM ACCOUNT RECONNECTS**, landing at `CP READ` with `RECONNECTED AT` and no logo -- so a
  run that dies mid-flow poisons the next one, including the TUI harness. That happened three times
  here.

### macOS, BY HAND BY THE USER — CLOSED 2026-10-02, and in a MODE the scripted run never touched

**THE USER TRANSFERRED TO AND FROM VM IN *ASCII* MODE THROUGH THE GUI ON macOS, AND THROUGH THE TUI
AS WELL.** That closes the macOS item -- the native chooser, which no harness here can drive -- and
it is the FIRST ASCII-mode transfer recorded anywhere in this project. Every scripted run, CLI, TUI
and GUI, has been `Mode=binary`.

**WHAT ASCII MODE ACTUALLY EXERCISES, because it is NOT the local translation and the code says so.**
`transfer.ts` puts the word `ASCII` in the `IND$FILE` command (and `CRLF` unless `Cr=keep`), so **the
HOST does the translation**. Our own local half -- CR/EOF suppression, the codepage remap, DBCS
shift-in/shift-out -- is **genuinely not implemented**, which `packages/core/src/ft/cut.ts` states
outright under *SCOPE: binary mode only, for now*. Nothing refuses the mode; we simply do not do the
local conversion, and for plain text the host's own is sufficient. **So this result says host-side
ASCII works end to end through this window; it does NOT mean `upload_convert`/`download_convert`
have been implemented, and that docstring is still accurate.** A file needing the local remap (DBCS,
or a codepage the host will not do) remains unimplemented and untested.

**AND ASCII MODE REACHES A FIELD BINARY MODE CANNOT:** `Cr` is applicable only when
`mode === 'ascii'` (`transferForm.ts`'s `applicable`), so this is also the first live exercise of
that field being drawn, and of `wantsCrlf`'s rule that every `Cr` value except `keep` adds `CRLF`.

**MVS WAS NOT REACHABLE FROM THE MAC** (the user's note), so the macOS verification is **VM only**.
TSO/TK5 remains unrun from any platform -- see item 2.

**WHAT THE USER'S RUN DOES NOT SETTLE, and these were in the item's checklist rather than assumed:**
whether the panel leaves `Exist` alone (pick `replace`, confirm it overwrites; then `keep`, confirm
it refuses LOCALLY without telling the host), and whether CANCELING the panel leaves the Local file
field as it was rather than blanking it. Both are cheap to check next time a Mac is in front of
someone, and neither is claimed here.

**STILL OPEN:**
1. ~~**TSO/TK5, the DFT host — OPEN.**~~ **DONE 2026-10-02: 9 of 9 checks, 249 bytes BYTE-IDENTICAL,
   reproduced on HERC03 and HERC04, with a clean in-run logoff.** `Recfm=variable` with `Lrecl=1024`
   on the send, as the TUI run established -- fixed PADS to the record boundary and turns 249 bytes
   into 320. **Both engines are now covered from this window: CUT on VM, DFT on TSO.**
   `python3 packages/gui/scripts/live-transfer.py tso`, with `TN3270_PASSWORD` set to the HERC03/HERC04
   password from TK5's manual.

   **THE DRAIN EARNED ITS KEEP HERE:** `drained "***" after 2 Enter(s)` -- the variable prompt count
   `live-drive.py` has warned about since 2026-08, and the reason a fixed number of Enters cannot
   work. Note it was **0 Enters on one run and 2 on another against the same host**, which is the
   whole argument.
2. ~~**The close guard against a transfer actually in flight — OPEN.**~~ **DONE ON VM/CMS
   2026-10-02, 15 of 15 checks, with a 200 KB file** (`live-transfer.py vm --big`). The window
   **refused to close** mid-transfer (`close -> survived=true`), **Cancel was enabled and clickable**,
   and the cancel landed at **73987 of 204800 bytes** -- genuinely mid-flight, which is the hard part
   rather than the cancel itself: *"A canceled 200KB transfer that reports 204800 bytes was not
   canceled."* The host then **obeyed its next command** (`#cp logoff` → `LOGOFF AT`), which is how an
   abort is judged here and not by an error message.
   **STILL OPEN on TSO**, for the reason in item 1 below.
   **AND TWO CLOSE PATHS ARE DELIBERATELY NOT DRIVEN, rather than half-claimed:** closing the
   TERMINAL window never fires the transfer window's `close` at all (a parent's destruction fires only
   `closed`) and `Cmd-Q` goes through `before-quit` -- **both END THE PROCESS, so neither can be
   observed from inside a scenario that has to report afterwards.** They remain covered only by the
   fake-`startTransfer` Xvfb runs recorded above.
3. ~~**The progress line against real byte counts — OPEN.**~~ **DONE ON VM/CMS 2026-10-02.** A real
   count climbed in the window's own status line -- 17 distinct lines,
   `9898 → 23162 → 35342 → … → 198764 → 204800`, ending `done: 204800 bytes`, with the 200 KB file
   round-tripping **byte-identical**. Sampled as a SEQUENCE and not a reading, because climbing is the
   property: a transfer that reports one count and goes quiet is the failure this window hides best.

   **AND THE "DFT IS SILENT BY DESIGN" CLAIM WAS WRONG -- IT WAS A LIVE BUG, found by this very run
   and now FIXED. See *A 200 KB DFT transfer was killed by CUT's stall detector* below.**

### A 200 KB DFT transfer was killed by CUT's stall detector — FOUND AND FIXED 2026-10-02

**THE BUG, IN SHIPPED CODE, AND ONLY A BIG LIVE FILE COULD FIND IT.** `transferRun.ts` re-armed its
30-second per-frame deadline **only from the CUT path**, so nothing re-armed it during a DFT
transfer: **any DFT transfer taking longer than 30 seconds was killed by a timer meant to detect a
stalled CUT host.** The 249-byte runs finished well inside the window, which is why every previous
result was green.

**The error message was DOUBLY WRONG, which is what made it hard to read:**
`stalled: no CUT frame from the host within 30s, 0 bytes` -- nothing was stalled, and nothing was
speaking CUT.

**AND IT UNMASKED A SECOND CLAIM AS FALSE.** This document and the README both said DFT reporting no
progress was *correct by design*, because `onProgress` was reached only from the CUT frame handler.
That was the same silence seen from the operator's side. `Session` now emits a `transferProgress`
event per accepted DFT frame -- **including the Open frame, which matters because a host that
announces a transfer and then thinks is the commonest real pause** -- and `transferRun.ts` re-arms
the deadline and reports bytes on it. **Two regression tests, mutation-verified:** removing the
re-arm reddens the long-transfer test specifically.

**A TEST I WROTE WRONG FIRST, worth recording because the correction is the insight:** it asserted
that a gap LONGER than `frameMs` should survive. It should not -- that is a stall by definition and
the timer's whole job. The property is that **each gap is shorter than the deadline while the TOTAL
is far longer**, which is what a long transfer actually looks like.

**SUPERSEDED 2026-10-02 (later the same day) -- EVERY CLAIM IN THE PARAGRAPH BELOW IS WRONG, AND HOW
IT CAME TO BE WRONG IS THE LESSON. See *TSO/DFT at 200 KB was never a DFT problem* immediately after
it.** Kept rather than deleted because the reasoning is instructive and because a reader who
remembers it needs to find the correction, not its absence.

**TSO/DFT AT 200 KB IS STILL NOT WORKING AND IS STILL OPEN.** After the fix the transfer still ends
`stalled ... 0 bytes` with **no progress events at all**, which means no DFT frames are reaching us
rather than the timer firing early. **Zero bytes moved, so this is not the timer.** Not diagnosed;
the session's budget ran out. Two leads for whoever picks it up:
- **The TUI's `cancel-transfer.py tso` reached 204800 bytes on 2026-09-24** -- but that was BEFORE the
  `-ddm` default flip on 2026-09-29, so it was a **CUT** transfer. Re-run today it reports
  `'transferring' present: False` with counts ending at 204800, i.e. it now takes the DFT path too
  and its cancel can no longer be timed. **So no harness anywhere has moved 200 KB over DFT.**
- `-ddm off` forces CUT and is the obvious comparison: if 200 KB succeeds over CUT on TSO and fails
  over DFT, the fault is in the DFT path at size rather than in the host or the window.

### TSO/DFT at 200 KB was never a DFT problem, nor a size problem — diagnosed 2026-10-02

**200 KB ROUND-TRIPS BYTE-IDENTICALLY OVER DFT ON TSO.** Measured from the CLI against TK5 the same
day: `/tmp/dftbig-rt.log`, **35 `FileTransferData` frames, ZERO CUT frames, at 43x80**, both
directions, `cmp` clean, `LISTDS` reporting `VB 1024`, a clean in-run `LOGOFF`, and `0` occurrences of
`input inhibited`. A send-only run beforehand moved 204800 bytes with 18 DFT frames. **So both engines
work at size and the protocol was never in question.** Scripts: the two `/tmp/dftbig-*.txt` step
lists, which are `packages/cli/scripts/dft-tso.txt` with a 200 KB payload and a longer `Wait(Unlock)`.

**AND OUR OWN STACK WAS CLEARED OFFLINE FIRST, which is the cheap half and should always be done
first:** a full 200 KB upload driven through a real `Session` with a fake socket answered **13 GETs,
moved 204800 bytes, fired 17 progress events and returned `ok:true`** — so no size-dependent fault
exists in the engine, the chunking or the IAC doubling. (Reply frames measure 16451/16453/16455 bytes:
~16 KB each, differing because `doubleIac` expands the payload. Hercules's own 3270 buffer is
`BUFLEN_3270` 65536, `console.c:48`, so there is ample room — worth knowing before suspecting it.)

**WHAT ACTUALLY FAILS IS THE GUI HARNESS'S TSO LOGON, AT ANY SIZE.** `live-transfer.py tso` scores
**4 of 9** and `--big` scores **5 of 13**, and the 249-byte run fails IDENTICALLY to the 200 KB one --
which is what retires "200 KB" from the description of this bug. The chain, now visible in one line
because a timed-out scenario wait prints the screen:

    transfer window: drained "***" after 0 Enter(s)
    transfer window: wait TIMED OUT for "Primary Option|USERID|BROWSE" -- screen was
      "ENTER CURRENT PASSWORD FOR HERC02- <redacted> HERC02 LOGON IN PROGRESS AT 18:23:02
       ON OCTOBER 2, 2026 NO BROADCAST MESSAGES +-------------------------+ !"
    transfer window: host x -> TIMED OUT waiting for "READY"
    transfer window: host delete 'HERC02.GUIXFER.BIN' -> TIMED OUT waiting for "READY"

**READ THAT SCREEN: it is the PASSWORD PANEL with the logon message appended, and it ends in a BOX
BORDER — there is no `***` on it anywhere.** So `drain:***` breaks on its first poll and presses
nothing, TSO is still mid-logon behind that panel, and the ISPF wait burns its whole 45 s budget.

**THE ROOT CAUSE IS ONE STEP EARLIER, IN `tso_logon`, AND IT IS A TRAP THIS RUNBOOK ALREADY RECORDS
FOR VM.** It waits for `LOGON IN PROGRESS|Welcome|***` and sends ONE Enter — but `LOGON IN PROGRESS`
is printed **onto the password panel**, so the needle matches a screen that is still protected and
still logging on. That Enter is consumed dismissing it (`live-drive.py`: *"the FIRST Enter is consumed
dismissing the all-protected banner and its text is discarded"*), the welcome banner arrives
afterwards, and nothing presses past it. **`live-drive.py` survives the SAME needle only because its
`DRAIN***` settles 3 s before each check and loops 8 times**, so it is still pressing when the banner
appears; the GUI's `drain:` polls 1.5 s and **breaks on absence**, which here is immediately.
Same family as *"never match the bare string `CMS`"* and *"TSO has THREE more-output prompts, not
two"*: **a needle that matches the screen you are leaving rather than the one you are waiting for.**

**THE DRAIN IS FIXED AND LIVE-VERIFIED — `drain:PROMPT>TARGET`, 2026-10-02.** The stopping rule is
now the ARRIVAL of the target panel rather than the absence of the prompt, because an absent prompt
cannot be told from one not yet painted. Live on TK5: `drained "***" after 2 Enter(s) -- reached
"Primary Option|USERID|BROWSE"`, where the old form pressed **0** Enters and never reached it.
**The target takes `|` alternatives, and that was a second real defect, not a nicety:** with a bare
`>Primary Option` the drain reported `NEVER REACHED` while the very next step `saw "USERID"` — TK5
names this panel `USERID`, so a one-name target drains its full budget on a finished host. The
one-needle spelling still means exactly what it did, since `drain:` is a shared seam.

### THE TSO SCENARIO IS FIXED — 9 of 9, bytes byte-identical over DFT, 2026-10-03

**Two defects, and the second is the one that mattered.** `live-transfer.py tso` now scores **9/9**
with the 249-byte payload: both directions `done: 249 bytes`, `cmp` clean, and a clean in-run
`LOGOFF` (`host LOGOFF -> saw "Logon"`), so no userid is stranded.

**1. `sendInputEvent` FOLDS CASE, so `host:X` delivered a lowercase `x`.** Proved **offline, with no
host and no userid**, by replaying a trace with the action log on: `host:X` printed
`action: {"kind":"type","text":"x"}`. Nothing was lost — every character arrived, just lowercase,
which is invisible against VM (CP folds) and fatal against TSO's ISPF `Option ===>`, whose exit is
`X EXIT`. Fixed by sending `modifiers: ['shift']` **and keeping the `char` event**. Both halves are
required: an earlier attempt added the modifier and suppressed `char` (copying `sendKeys`'s rule that
a Ctrl-/Alt-held keystroke produces none) and delivery stopped **entirely** — strictly worse than the
folding, and reverted. **Shift is not like Ctrl/Alt: a real Shift-held letter DOES produce a `char`.**

**2. THE CLEAR WAS AN AID THAT RACED THE HOST'S REPAINT — this is what actually unblocked it.** The
`host:` step sent Ctrl-C (CLEAR) before every command. Clear erases the screen and **the host
repaints**; on TK5's ISPF the menu was already up and unlocked, Clear wiped it, and the characters
went out while ISPF was still rebuilding its fields, so `Option ===>` came back **empty**. **The
contrast is what proves it rather than suggests it:** the FORM's own `IND$FILE` text lands in that
same field reliably, and `primeAndType` does it with purely **local** operations — `home()`,
`eraseEOF()`, `typeString()` — sending no AID and so racing no repaint. The Clear is now conditional
(`oia.isInhibited() || !screen.isFormatted()`), which keeps it for the VM `MORE...` state it was
built for and skips it at a live prompt. The step logs `clear=` so the decision is visible.

**A HARNESS CHECK WENT BLIND TWICE WHILE THIS WAS FIXED, both times on its own output format:** the
logoff matcher is `host logoff` lowercase (TSO's step is now `host:LOGOFF`), and the new `clear=`
line meant `next()` took the decision line instead of the result line — so a logoff that plainly
succeeded reported `(no host step line)` and scored FAIL. Now case-insensitive **and** requiring
`->`. The thing it stops reporting correctly is a stranded userid, which is why it is tested.

**FIVE EARLIER HYPOTHESES WERE TESTED AND REFUTED** before the two real causes: drain ordering (the
drain *was* separately broken, is fixed and verified, and the step still failed), the harness's own
letter case, a keyboard lock after Clear, window focus, and `actionForKey` not mapping letters
(tested directly — `x`, `X`, `$`, `'` and Shift-held all map correctly). **The offline replay probe
is what ended the guessing, and it costs no userid** — drive `host:`-style sends under
`TN3270_GUI_REPLAY` with the action log on and read which spellings produce which `type` action.
Reach for it before a live run next time: six userid-runs were spent on the live route first.

### SUPERSEDED — `X` does not exit ISPF (the intermediate reading, kept for its refutations)

**The host's own words settle it.** After the `X` step the panel reads:

    ISPF primary option menu   INVALID OPTION SELECTED
    Option ===> IND$FILE GET 'HERC04.GUIXFER.BIN'

**So typing WORKS — the whole 38-character command reached the field.** That retires three
hypotheses in one line: it is **not** the drain (which now reports `reached`), **not** character case
(`X` and `x` behave identically here, and the uppercase theory was tested and refuted), and **not** an
inhibited keyboard (the field accepted the text). `IND$FILE` is a plain TSO command that runs only
from `READY`; the session never left ISPF, so the host correctly refused it as a menu option. Every
downstream failure — both transfers, the byte comparison, the stranded userid — follows from this one
step.

**WHAT IS NOT YET KNOWN is what this ISPF's exit actually is.** `live-drive.py` sends `b"X" + CR` here
and has worked since 2026-08, so either the panel differs from what that harness meets, or the `X`
needs to land somewhere this step does not put it — **the `host:` step sends Ctrl-C (Clear) before
typing**, which on a menu may leave the cursor off `Option ===>`, and that Clear exists for VM's
`MORE...` state rather than for ISPF.

**THE PANEL HAS NOW BEEN READ IN FULL** (the diagnostic prints ~1900 characters, up from 240 — the
truncation was itself hiding the answer). Its own option list says:

    X EXIT  Terminate ISPF using log and list defaults
    Enter END command to terminate ISPF.

**So `X` IS the right option, and the step is not sending the wrong command — the keystrokes are not
arriving as typed.** Two captures bracket it exactly:
- With **plain characters**, a command DOES reach the field: `Option ===> IND$FILE GET
  'HERC02.GUIXFER.BIN'`, with the host answering `INVALID OPTION SELECTED`. Lowercase arrives.
- With **`modifiers: ['shift']`** on the uppercase letters, the field came back **EMPTY with ZERO
  `INVALID OPTION`** — i.e. the keystrokes stopped arriving at all. **Strictly worse**, so that change
  was REVERTED rather than shipped: it trades delivering the wrong case for delivering nothing, while
  looking like a fix.

**FIVE HYPOTHESES HAVE BEEN TESTED AND REFUTED ON THIS ONE STEP.** Recorded so a sixth attempt starts
from evidence and not from this same list:
1. **Drain ordering** (`drain` before `wait`) — refuted; the drain was separately broken and is now
   fixed and verified, and the step still fails.
2. **The harness's letter case** (`host:X` instead of `host:x`) — refuted; identical behavior, because
   the seam folds case before it reaches the host either way.
3. **A keyboard lock after Clear** — refuted; waiting on `oia.isInhibited()` instead of a flat 600 ms
   changed nothing, and the OIA reads `4 A inhibited=false` at the timeout.
4. **Window focus** (the transfer window being on top under Xvfb) — refuted; the `drain:` step shares
   the same `win.show()`/`win.focus()` and its Enters DO reach the host.
5. **`actionForKey` not mapping plain letters** — refuted by direct test: `x`, `X`, `$`, `'` and a
   Shift-held letter all map correctly to `{kind:'type'}`.

**WHAT THE EVIDENCE NOW POINTS AT, untested:** the difference between what works and what does not is
`keyCode: 'Enter'` (works, via `drain:`) versus a literal character (reaches the field but folded), and
adding a modifier array breaks delivery entirely. That is a `sendInputEvent` spelling problem in the
`host:` step, not a host problem — `keyspec.ts` already documents that an invalid `keyCode` is
delivered as an EMPTY event rather than refused, and `host:` is the one path that bypasses
`parseKeySpec`. **The cheap next probe is offline, not live:** drive `host:`-style sends under
`TN3270_GUI_REPLAY` with the action log on (`logActions` needs `SEAM.replay`, which is also the privacy
gate that keeps typed text out of a live log) and see which spellings produce a `type` action at all.
**No userid needed for that**, which matters: each failed live run strands one, because `host:logoff`
is typed into the same wrong screen. Six TK5 userid-runs were spent reaching this point.

**The `host:` step now prints the OIA and the screen on a timeout**, which is what makes the
difference between a refused keystroke and an ignored command readable at all; a bare
`TIMED OUT waiting for "READY"` cannot distinguish them, and that ambiguity is what cost the guesses.

**HOW THE WRONG DIAGNOSIS SURVIVED, because the mechanism generalizes:** the stall message
interpolated **CUT's** byte counter on a **DFT** transfer, where it is zero by construction. So
`stalled ... 0 bytes` was printed for every DFT stall whatever had moved, and "zero bytes moved, so
this is not the timer" was derived from a number that could not have said anything else. The harness
compounded it by asserting `len(counts) <= 1` as a PASS for TSO (*"DFT reported NO intermediate
progress (correct for DFT)"*) — a check written before DFT progress existed, which now certifies the
silence it was meant to expose. **Fixed: one `bytesMoved()` in `transferRun.ts`, and the same fix in
the CLI's blocking loop.** See [[check-what-a-comparison-covers]].

**ALL FOUR TK5 USERIDS WERE HELD when this was written** (`HERC01`-`HERC04`), each stranded by a
failed GUI run whose `host:logoff` step timed out — **the harness defect strands a userid every time
it fires.** `/c u=<userid>` at the MVS console clears one, but **re-probe first: HERC02 released
itself overnight and HERC01 did so within the hour on 2026-10-01**, so a strand here is usually
temporary. Probe cheaply by typing the userid at the VTAM panel and looking for `IKJ56425I ... IN USE`
versus `ENTER CURRENT PASSWORD FOR`.

**A KNOWN HARNESS GAP: `live-transfer.py`'s logoff step is unreliable on VM and you must check the
host.** The transfer run leaves CMS running, so the logoff run RECONNECTS into an indeterminate
state and has not been made to catch it reliably. Treat a FAIL there as "the account is probably
held" and clear it with `TN3270_PASSWORD=CMSUSER python3 packages/tui/scripts/live-drive.py vm`,
which logs off reliably and is what every run here used to reset the host. The right fix is to log
off from inside the TRANSFER run, which needs a seam step that runs AFTER `driveTransferWindow`;
`maybeSendKeys` runs before it and cannot express that. **Not attempted.**

## The GUI transfer window by hand — superseded by the section above, 2026-10-01

**NO LIVE HOST HAS SEEN THIS FRONT END. Nothing below has been executed**, and this section exists so
that the green harnesses are not read as a live witness. The *protocol* is live-verified in both
directions on both hosts (DFT on TK5 at 43x80, CUT on VM/CMS — see the three transfer sections
above); what is new and unwitnessed is **this window driving it**.

What is already covered, so a run does not re-prove it: `packages/gui/scripts/transfer.mjs` drives
the window under Xvfb in replay mode with a **stubbed** dialog and passes **10 checks** — the window
opens, the form draws its 6 applicable rows, a local path and a host file reach the model, submit is
refused with `not in 3270 mode`, **the form still accepts an edit after that refusal**, every step was
understood, the window did not fail to load, the renderer did not throw, and the client exited on its
own. (The tenth is new: it covers the refusal arm clearing the running state that `start()` now arms
*before* awaiting the submit. Replay always refuses, so this harness can never see a transfer that
COMPLETES — which is exactly the blind spot that let the synchronous-completion bug through, and why
`gui/test/transferSeamIpc.test.ts` exists.) The four teardown paths are covered by the
section immediately above, **with a fake `startTransfer`**. `keys.mjs` drives `Ctrl+T` as a real
Chromium key event.

**Four things no harness here can reach. Each is OPEN:**

1. **The native dialog's appearance and behavior on macOS — OPEN.** There is no macOS on the build
   box, and the harness replaces the whole dialog rather than its default (a real modal under Xvfb
   has nobody to click it and would stall the run, not fail it). Check that `Browse…` on a
   `Direction=send` offers an **Open** panel and on a `receive` offers a **Save** panel
   (`gui/src/main.ts`'s `openDialog`/`saveDialog`, chosen by direction in `transferUi.ts`'s
   `browseLocal`). **The panel must NOT set `Exist`**: on a receive, pick `replace` in the form and
   confirm the transfer overwrites, then `keep` and confirm it refuses *locally*, without telling
   the host. (A send offers only `replace` and `append` since 2026-11-13.)
   Confirm too that **canceling the panel leaves the Local file field as it was** rather than
   blanking it — the `canceled` check exists for that, and a Save panel returns `''` where an Open
   panel returns an empty array.
2. **A real transfer, both directions, against TK5 and VM — OPEN.** Compare **BYTES** against the
   host's own listing (`LISTFILE` on CMS, a `DELETE`/listing on TSO), never the status line — this
   document's own rule, and the reason the TUI's runs are trusted. Both protocols are worth a run
   for the same reason they were on the TUI: CUT and DFT are different engines and the host picks.
3. **The close guard against a transfer actually in flight — OPEN.** Start a receive large enough to
   watch (the TUI runs used 200KB, which gave a usable window), then try the red button and `Cmd-W`:
   both must be refused and the window brought forward with Cancel as the only enabled control.
   **Then check the paths the guard does NOT cover, because they are guarded elsewhere and by a
   different mechanism:** closing the TERMINAL window never fires the transfer window's `close` at
   all (measured above) and is caught by its `closed` handler instead, and `Cmd-Q` is caught by
   `before-quit` — so each must be tried separately rather than assumed from the red button. In every
   case the host must LEAVE transfer mode afterwards. **Judge that by the next command being obeyed,
   not by an error message**: MECAFF prints `>> TRANS99 - Protocol error` and TSO's FFTP prints
   **nothing at all** before returning to `READY`, both correct (see *MID-FLIGHT CANCELLATION*).
   `Cmd-Q` must cancel and then quit rather than hanging.
4. **The progress line against real byte counts — OPEN.** `onProgress` reaches the status line
   through IPC and is unit-tested with synthetic text; no run has yet watched a real count climb in
   this window, and the status line is also where an error and the idle help text land (they are
   indistinguishable strings by the time they reach the DOM — `transfer.html` says why there is no
   error styling). Worth one deliberate look, since a progress report that silently stops is the
   failure this window would hide best.

## Oversize conformance against real s3270 — 2026-11-04

**What this is, stated exactly so it is not read for more than it shows.** This is a scripted
host, `packages/cli/scripts/e-server.py`, not a real one — it proves our Query Reply bytes agree
with s3270's on the fields a host would use to learn the screen size, not that any real host
accepts an `IBM-DYNAMIC` terminal type or an oversize screen. See the design doc's Testing
section, `docs/superpowers/specs/2026-11-04-oversize-and-model-switching-design.md`.

**The order was not interchangeable.** Per this project's standing rule for this harness
(`e-server.py`'s docstring, ~:11-17), the harness was pointed at real s3270 first, and only after
that produced the expected `IBM-DYNAMIC` negotiation and a Query Reply was it pointed at our
client.

### What changed in `e-server.py`

`--query` is new: after `after_negotiation`'s existing Erase/Write (and any BIND), it sends one
more 3270-DATA record carrying a Write Structured Field, Read Partition (Query):

```
f3 00 05 01 ff 02
```

checked byte-by-byte against `packages/fixtures/x3270/tso-query-reply.txt` (which explains the
same six bytes against GA23-0059, `~/3270/ref/pages.txt:6345-6356`, the Read Partition format `L
L SFID PID TYPE`): `f3` Write Structured Field, `00 05` length 5 (covering `00 05 01 ff 02`), `01`
SFID Read Partition, `ff` PID X'FF' (the QUERY partition id — the byte that must come back
doubled on the wire), `02` TYPE Query. `send_record`'s existing `double_iac` runs over the whole
header+payload, so the `0xff` doubles automatically; confirmed on the wire below (`...0501ffff02...`,
the doubled pair sitting where the single `ff` was written). Without `--query`, behavior is
unchanged. `--device-name IBM-DYNAMIC` already existed, so `DEVICE-TYPE IS` echoes it back.

### Commands run

Three throwaway ports (14942 s3270, 14943-14945 scratch, 14945 the recorded client run), killed
by PID, nothing left listening afterward.

```bash
npm run build
python3 packages/cli/scripts/e-server.py --port 14942 --query --device-name IBM-DYNAMIC \
  --timeout 10 &
S=~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270
printf 'Wait(8,3270Mode)\nWait(4,InputField)\nWait(1,Seconds)\nQuit\n' \
  | $S -oversize 160x62 C:127.0.0.1:14942
```

```bash
python3 packages/cli/scripts/e-server.py --port 14945 --query --device-name IBM-DYNAMIC \
  --timeout 10 &
printf 'Connect(127.0.0.1:14945)\nWait(3270Mode,8)\nWait(Output,5)\nWait(Output,5)\nQuit\n' \
  | node packages/cli/dist/main.js -insecure -oversize 160x62
```

(s3270's `Wait` syntax takes the timeout FIRST, `Wait(seconds,keyword)` — checked against
`~/src/suite3270-4.5/Common/task.c:3581-3592` (`Wait_action` picks off a leading numeric argument
before matching the keyword) — where our `Runner.wait` takes it second,
`Wait(keyword,seconds)` (`packages/cli/src/runner.ts:789-791`). Two `Wait(Output,5)` were needed
for our client because the harness's Erase/Write and its Query Reply are two separate 3270-DATA
records, each one `screen` emission; one `Wait(Output)` only caught the first.)

**No adjustment was needed to reach s3270's `IBM-DYNAMIC` request or its reply.** The design doc's
worry — x3270 silently drops oversize without the extended data stream (`Common/model.c:203-205`,
`:333-335`) — did not apply: s3270's own default is `appres.extended_data_stream = true`
(`~/src/suite3270-4.5/Common/glue.c:497`), confirmed by checking that file rather than assuming it,
so `-oversize 160x62` with no explicit `-E` model still asked for `IBM-DYNAMIC` and sent a full
reply on the first run.

### Device-type log lines

```
s3270: ** client asked for device-type 'IBM-DYNAMIC' lu=None
ours:  ** client asked for device-type 'IBM-DYNAMIC' lu=None
```

Identical.

### Full inbound Query Reply, as logged (IAC-doubled wire bytes stripped of the 5-byte TN3270E
header; the payload begins at the AID `88`)

s3270, 180 bytes:

```
88000e81808081848586878895a1a600178181010000a0003e01000a02e50002006f090c26c000
0881840026c000001b81858200090c000000000700100002b900250100f103c301360026818600
1000f4f1f1f2f2f3f3f4f4f5f5f6f6f7f7f8f8f9f9fafafbfbfcfcfdfdfefeffff000f81870500
f0f1f1f2f2f4f4f8f800078188000102000c81950000400040000101001281a10000000000000
00006a7f3f2f7f0001181a600000b01000050001800a0003e
```

ours, 116 bytes:

```
88000a81808081868795a600178181010000a0003e01000a02e50002006f090c26c0002681860
01000f4f1f1f2f2f3f3f4f4f5f5f6f6f7f7f8f8f9f9fafafbfbfcfcfdfdfefeffff000f8187050
0f0f1f1f2f2f4f4f8f8000c81950000400040000101001181a600000b01000050001800a0003e
```

### Units each client sends — expected to differ, not a failure

Split after the AID into length-prefixed units (`L L SFID QCODE ...`), per
`packages/core/src/queryreply.ts`'s own framing (`buildQueryReply`, which this project's reply
builder already matches byte for byte):

| QCODE | unit | s3270 | ours |
|---|---|---|---|
| 0x80 | Summary | yes | yes |
| 0x81 | Usable Area | yes | yes |
| 0x84 | Alphanumeric Partitions (`QR_ALPHA_PART`, `~/src/suite3270-4.5/include/3270ds.h:140`) | yes | no |
| 0x85 | Character Sets (`QR_CHARSETS`, `:141`) | yes | no |
| 0x86 | Color | yes | yes |
| 0x87 | Highlighting | yes | yes |
| 0x88 | Reply Modes (`QR_REPLY_MODES`, `:144`) | yes | no |
| 0x95 | Distributed Data Management | yes | yes |
| 0xa1 | RPQ Names (`QR_RPQNAMES`, `:165`) | yes | no |
| 0xa6 | Implicit Partition | yes | yes |

x3270 sends ten units against our six — exactly what `queryreply.ts`'s own module comment says
("x3270 sends ten units; we still send five[, now six with DDM]"), and is a documented, deliberate
scope choice, not a defect: Summary's own list (QCODE 0x80's params) is required to name only what
each device supports, and the manual imposes no ordering or completeness requirement on which
Query-returnable units a device carries beyond that. The two units compared below (Usable Area,
Implicit Partition) are present on both sides, which is what conformance on oversize actually
needs.

### Per-field comparison

Both Usable Area and Implicit Partition parameter bytes, byte for byte, are **identical** between
s3270 and our client — compared with a throwaway parser in `/tmp` (not committed), which split
each reply after the AID into `L L SFID QCODE params` units and diffed the two units' param bytes
directly:

- **Usable Area (QCODE 0x81), params `010000a0003e01000a02e50002006f090c26c0`, identical on both
  sides.** Decoded against `packages/core/src/queryreply.ts`'s own byte commentary and GA23-0059 p.
  6-101 (`pages.txt:11601` FLAGS byte 4, `:11612-11614` byte 5 CELLUNITS, `:11619-11634` UNITS
  through AH):
  - FLAGS bytes 4-5: `0x01 0x00` on both — ADDR=X'1' (12/14-bit addressing allowed), VCP=0,
    CHAR=0, CELLUNITS=0 (cells, not pels). Identical.
  - W/H (bytes 6-9): `00a0 003e` = 160 x 62 on both — the MAXIMUM, i.e. the oversize alternate,
    which both clients report identically.
  - BUFFSZ (bytes 21-22, `26c0` = 9920 = 160*62): identical on both, and matches W*H.
  - **Units/Xr/Yr/AW/AH (bytes 10-20, `01 000a02e5 00 02006f 09 0c`) are also byte-identical
    between the two clients**, and this is EXPECTED rather than a coincidence worth re-deriving:
    both x3270 and our client hardcode these as dimensional constants of a 3279-2 display
    (`queryreply.ts`'s comment on `usableArea`, citing `Common/sf.c:711-732`), independent of
    screen size — a *model* claim (cell pitch, physical units), not a *geometry* claim (how many
    cells). So they do not vary with oversize on either side and their agreement here says nothing
    new about the oversize path; it is inherited from both clients claiming the same reference
    device (`Common/sf.c:54-57`, `Xr_3279_2`/`Yr_3279_2`/`SW_3279_2`/`SH_3279_2`). Does it matter?
    No: nothing in this comparison depends on it, and `queryreply.ts`'s own comment already flags
    the UNITS/Xr/Yr inconsistency (millimeters claimed, inches-scaled fractions) as inherited from
    x3270 rather than a defect.

- **Implicit Partition (QCODE 0xa6), params `00000b01000050001800a0003e`, identical on both
  sides.** Decoded against GA23-0059 p. 6-71/6-72 (`pages.txt:10528`, base FLAGS;
  `:10558-10566`, the Sizes-for-Display SDP) and `queryreply.ts`'s `implicitPartition`:
  - base FLAGS (bytes 4-5): `0000` on both — reserved.
  - SDP: `L=0x0b SDPID=0x01 flags=0x00`, then `WD HD WA HA` = `0050 0018 00a0 003e` = 80 x 24 x
    160 x 62 on both. WD/HD is the model's own DEFAULT size (80 columns x 24 rows), WA/HA is the
    oversize ALTERNATE (160 x 62) — identical on both sides, in both the default and the oversize
    fields.

**No field differed.** Nothing was adjusted on either side to force agreement; this is the result
of the first run of each client against the first run of the harness that produced a Query Reply.

### Verdict

Conformant on the fields that matter for oversize: both s3270 4.5 and our client, each run with
`-oversize 160x62` against the same scripted TN3270E host with `--query`, ask for TN3270E device
type `IBM-DYNAMIC` and answer a Read Partition (Query) with a Usable Area and an Implicit
Partition unit whose geometry fields (W/H, BUFFSZ, WD/HD/WA/HA) are byte-identical: 160 columns by
62 rows as the maximum/alternate, 80x24 preserved as the model default. The unit-count difference
(ten units vs. six) is x3270 sending more capabilities than we claim, which the design's own
testing section anticipated and which does not affect the oversize fields compared here.

**What this does NOT show:** that any real host accepts `IBM-DYNAMIC` or acts on this reply —
`e-server.py` is a hand-written counterparty built because TK5 and VM/370 never speak TN3270E at
all (see "TN3270E harness validation" above), not a stand-in for a host that implements Read
Partition (Query) the way a modern VTAM host would. The live witness for that remains the item in
the design doc's Testing section: a real z/VM or z/OS host, expected within a couple of weeks of
2026-11-04 per the user.

## OWED: oversize live pass — steps 1 and 2 of branch `oversize`, 2026-11-04/05 (VM/370 160x62 witnessed, 14-bit included; step-2 items 5-7 not run)

**Item 1 has a first live result (below); items 2-4 have not been run.** The conformance record
above shows our Query Reply matches s3270's against a scripted host. These items show what a REAL
host does with it.

**RESULT, VM/370 (VM/CE), 2026-11-04, by the user, on their own machine from branch `oversize` at
`8f09c20`: with `-oversize 160x62`, running `EE` switches the screen to 160x62, and leaving `EE`
returns it to 80x24.** That is VM honoring the size from our Query Reply: EE's full-screen write
is an Erase/Write Alternate at 62 rows by 160 columns, and the CMS screen after it is a plain
Erase/Write at the model's default 24x80, exactly the default/alternate split the design specifies.
It is the first live host to act on a geometry we reported, and it rules out the bottom row of the
table below ("DMKRIO wins") for 160x62.

**AND 14-BIT ADDRESSING WORKS END TO END (user, 2026-11-05): EE's status line is correct at
160x62.** EE keeps its status line at the bottom of the screen, and at 62 rows by 160 columns
every cell past 4095 (from row 26 on) is reachable ONLY by a 14-bit address. So VM/MECAFF wrote
14-bit addresses, our client decoded them, and the line landed where it belongs. That is the top
row of the table below: VM honors the oversize, 14-bit included. The 80x50 run was no longer
needed to tell the failure rows apart, **but the user ran it anyway and it is correct too
(2026-11-05)**: an oversize inside 12-bit addressing (50 rows by 80 columns, 4000 cells) is also
honored. So both sides of the 4096-cell boundary are witnessed live. Not reported, so not claimed:
the OIA during EE, and a trace.

Items 2-7 still need the user's systems or browsers. Build from branch `oversize`, and run
`npm run build` first.

1. **VM/370, two runs, smaller first** (TUI or GUI, `-insecure -model 3278-2-E -oversize ...`).
   Log on and open a file in MECAFF's **`EE`**, then (optionally) `FSLIST`. EE is the right probe:
   it fills the whole screen and keeps its status and command lines at the BOTTOM, so at 62x160 it
   must address cells past 4095, which only 14-bit addressing reaches. (Not FLIST, which an earlier
   draft of this list named: VM/CE's readme lists MECAFF's full-screen tools as FSLIST, FSHELP and
   EE (`readme-1_3.txt:9-10`), and FLIST is unconfirmed on VM/370, like XEDIT.)
   1. **`-oversize 80x50`** (50 rows by 80 columns, 4000 cells): an oversize that stays inside
      12-bit addressing.
   2. **`-oversize 160x62`** (62 rows by 160 columns, 9920 cells): needs 14-bit addressing.

   Why two: VM/CE 1.3's DMKRIO terminals "auto negotiate screen size" (`readme-1_3.txt:19-20`,
   DIAG58 V3), and VM has sent our client Read Partition Queries before (*VM's result is a
   measurement* above), so VM is expected to learn our size from the Query Reply. A failure at
   160x62 alone cannot say whether VM ignored the size or accepted it and cannot address past 4095;
   the 80x50 run separates the two:

   | 80x50 | 160x62 | means |
   |---|---|---|
   | full size | full size | done: VM honors the oversize, 14-bit included |
   | full size | broken or VM's size | VM honors the size but not 14-bit addressing: a VM/MECAFF limit |
   | VM's size | VM's size | VM does not use our Query Reply for geometry (DMKRIO wins) |

   **Report, for each run:** whether the screen is full width and height; whether EE's bottom
   status and command lines sit on the last rows (at 62x160, misplaced or wrapped bottom lines are
   the 14-bit symptom); the OIA, where `X PROG755` means the host addressed past our buffer; and,
   with the trace on, the Query Reply we sent and the address bytes in the EWA.
2. **TK5 TSO, `-oversize 160x62`** (the GUI): TSO issues a Read Partition to any `-E` client.
   Does it get our oversize (the trace shows the Query Reply sent), and does ISPF draw at 62 rows
   by 160 columns?
3. **A modern z/VM or z/OS host, when the user has one:** the TN3270E path. The device type is
   `IBM-DYNAMIC`, and a BIND with screen-size code 0x03 should give the oversize. This is the path
   a modern VTAM host takes, and the only one neither Hercules system can exercise.
4. **RESULT, web gateway at a FIXED `-oversize 160x62`, Firefox and Safari on a Mac (user,
   2026-11-05): works correctly in both.** The gateway's session negotiated the oversize and both
   browsers drew the 62x160 screen; the page sizes its canvas to the drawing, so this is the
   rendering half. NOT covered by that run, and still owed: `-oversize auto`, below, which is
   the path that measures the BROWSER'S VIEWPORT.

   **RESULT, `-oversize auto` through the web gateway (user, 2026-11-05): EE under VM came up
   about 180 columns wide ("180-something"),** so the gateway measured the browser's viewport,
   resolved an oversize from it, and VM drew EE at that size. That is the viewport path working
   end to end, which no harness can drive (the browser harnesses run `--replay` gateways). ~180
   columns is the 9-pixel cell into a viewport of roughly 1620-1700 CSS px, so the measure is
   plausible. The browser was not named and is recorded as the user's Mac browser from the run
   above. **And the resize-then-reconnect half "runs as expected" (user, 2026-11-05):** a
   browser resize changes the size at the next reconnect, not at once. Not reported, so not
   claimed: the exact rows and columns, and a stderr fallback line.

   **Firefox and Safari, web gateway with `-oversize auto`:** the session is sized to the browser
   window (stderr names any fallback, prefixed with 8 characters of the session id), and resizing
   the window mid-session applies at the next reconnect, not at once. **Only unit tests cover the
   viewport path**: the browser harnesses run `--replay` gateways, which never connect and so never
   measure.

**Step 2 (changing the model and oversize while running, applied at the next connect), added
2026-11-05 at `eabe45b`. None of items 5-7 has been run.** The gate covers each one offline only:
`keys.mjs` checks that `Alt+M` pops the Model menu up (2 popups), and `browser-clicks.mjs`'s
`picker` drives the web overlay. But under Xvfb the harness's keystrokes go in through
`sendInputEvent`, not through X, so **no harness shows what a real keystroke does while the GUI
menu is open**. And no harness renegotiates against a host after a choice.

5. **The GUI's Model menu on a real desktop: Linux, and macOS (not yet run on macOS at all).**
   - **Radio rendering:** the eight models are one radio group, each with its size in words, and
     the Oversize submenu (None, Auto, and the `-oversize` size if one was given) is another. Is
     exactly one item checked in each?
   - **Disabled while connected or connecting:** every choice is grayed out while connected and
     during a connect attempt, and comes back after a disconnect and after a failed connect. On
     macOS, check that the top-level Model menu still OPENS while connected (only the items are
     disabled, on purpose).
   - **A hung connect attempt cannot be canceled from here:** `Session.disconnect()` only calls
     `conn?.close()` (pre-existing), and during a first connect still dialling there is no `conn`
     yet to close — so the GUI's menu and the web picker both stay disabled, and their
     **Disconnect** (added 2026-11-05) is disabled too, until the TCP or TLS handshake itself
     times out. Worth observing on a real
     host: start a connect against one that will hang (e.g. a plaintext host under TLS-by-default)
     and confirm nothing in either front end shortens the wait.
   - **Disconnect (added 2026-11-05), the menu's first item:** enabled only while connected.
     Choosing it against VM should show `X Disconnected -- press Enter to reconnect` and enable
     the choices; pick `3278-4-E`, press `Enter`, and VM should come back at 43x80. Check it is
     grayed during a connect attempt and after the host drops the line.
   - **`Alt-M`:** where the popup appears (it should be over the main window, even when pressed
     in the keypad or keyboard window); whether `Escape` dismisses it; and whether a real arrow
     key or `Enter` goes to the menu and not to the 3270 screen. On macOS, `Option-M` is the chord
     (matched on the key code, since its `key` is `µ`).
   - **A model choice, then a reconnect, actually renegotiates:** e.g. pick `3278-4-E` while
     disconnected, press `Enter` to reconnect, and check that VM sends a 43x80 Erase/Write
     Alternate. Also check the reset: with `-oversize 160x62`, picking a non-`-E` model (e.g.
     `3278-2`) resets the oversize to None, and the window says so. (No model is larger than
     160x62, so that size never triggers the too-small reset; `-oversize 100x30` then `3278-5-E`,
     27x132, does.)
6. **The web picker, Firefox and Safari** (gateway, not `--replay`):
   **RESULT, 2026-11-05, by the user on a Mac:** `Alt-M` opens the picker; **Disconnect** is
   there, drops the session, and the model choices then become enabled; changing the model works;
   and picking a model without `-E` while an oversize was set gave the reset notice "... pick
   3278-x-E for an oversize". **AN EARLIER RUN REPORTED EVERY CHOICE GRAYED OUT WHILE
   DISCONNECTED, AND IT WAS A STALE PAGE:** that browser was running a cached copy from before the
   picker's fixes (no Disconnect button). The current code could not be made to show it (real
   Chromium against a host that drops the line: 0 of 10 enabled while connected, 10 of 10 the
   moment the line dropped). The gateway sent no cache headers at the time; it now sends `Cache-Control: no-cache` on every asset.
   Not reported, so not claimed: the browser, the reconnect geometry after the pick, the
   second-tab check, and `Escape`.
   - **`Alt-M` reaches the page** and is not taken by the browser (`Option-M` on macOS Safari),
     and `Escape` or `Alt-M` closes the picker.
   - **A pick, then a reconnect, renegotiates:** pick `3278-4-E` while disconnected, reconnect,
     and check for 43x80 from VM, as in item 5.
   - **The Disconnect button (added 2026-11-05):** first in the picker, enabled only while
     connected. Clicking it (and `Enter`/`Space` on it) should disconnect THIS tab only -- a
     second tab on the same gateway stays connected -- show `X Disconnected -- press Enter to
     reconnect`, and enable the choices, without `Enter` also reaching the host. Then pick and
     reconnect as above.
   - **The gateway going away (fixed 2026-11-05):** stop the gateway with the picker open; it
     should say `The connection to the gateway closed; reload to reconnect.` with everything
     disabled, not the stale `Disconnect first`.
7. **The CLI's `Set()` against VM:** `Set(model,3278-4-E)` then `Reconnect()`, and `ScreenText`
   after EE or any full-screen panel should show 43 rows, from VM's Erase/Write Alternate. A
   two-pair call, e.g. `Set(model,3278-5-E,oversize,160x62)`, should then reach 160x62 the same
   way as item 1.

## The light pen on macOS, by hand by the user — 2026-12-24 (15d piece B)

Branch `light-pen` at `3c491d9`, against `scripts/smoke-lib.mjs`'s `startHost({ screen:
LIGHTPEN_SCREEN })` on the Mac, printing each inbound record in hex. A Ctrl-Shift-click on the
`SELECT` field (row 2, a space designator):

- **GUI (Electron): works.** The host printed a `7e` (Select) record; no context menu.
- **Chrome, against the web gateway (`-insecure`): works**, the same.
- **Safari, against the web gateway: works**, the same.
- **Firefox: does not work.** Firefox opens its own context menu and the host prints **no**
  record: the press never reaches the page as a primary press, so the renderer's light-pen branch
  never runs, and the canvas's `contextmenu` suppression cannot stop Firefox's Shift-right-click
  menu. Recorded as a known limitation (README *The light pen*, `packages/web/README.md`, parity
  row `mouse-light-pen`); the Cursor Select key (`CrSel` on the keypad overlay) is the route in
  Firefox on macOS. Not investigated further: which events Firefox does deliver for that press.

No live-host witness: no VM/370 or TK5 panel is known to write detectable fields, so the parity
rows `cursor-select` and `mouse-light-pen` stay `live: unwitnessed`.
