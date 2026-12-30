/**
 * Rules shared by every front end: the host argument, the TLS flags, the session
 * factory, the keymap and the action dispatch.
 *
 * WHY THIS PACKAGE EXISTS. Two front ends already shared these by importing them from
 * `@tn3270/cli`, which was the wrong home the moment a third front end appeared: a GUI
 * has no business depending on the s3270 line protocol to find out what `-insecure`
 * means. Both defects fixed on 2026-08-28 were one rule with two homes -- `splitTarget`
 * beside `hostspec.ts`, and `-insecure` drifting between the two arg parsers until
 * `harness-flags.test.ts` pinned it.
 *
 * WHAT DOES NOT BELONG HERE. Anything a front end owns because of HOW it presents:
 * ANSI generation, SGR depth, canvas geometry, the s3270 reply format. If a symbol here
 * would be used by exactly one front end, it is in the wrong package.
 */

// The host argument's shape. Prefix meaning and port validation must be identical in
// every front end -- `N:` disabling TN3270E in one and not another would be the drift
// this package exists to prevent.
export { parseHostSpec, resolveHostSpec } from './hostspec.js';
export type { HostSpec, ResolvedHost } from './hostspec.js';

// The connect dialog's form, turned into the argv the user would have typed -- shared by the
// GUI's Connect dialog and the TUI's no-host prompt.
export { dialogToArgv } from './connectForm.js';
export type { ConnectForm } from './connectForm.js';

// x3270's host list (`ibm_hosts`): the file's grammar, its one-line problem summary, and the
// name key every lookup must compare by -- for the GUI and the TUI (s3270 never reads the file, so
// the CLI does not either). Pure, no Node imports.
export {
  parseHostsFile, summarizeProblems, nameKey, isBareName, isReachableName, trimSpace, lookupHost,
  entryTls, entryArgv, resolveFormArgv,
} from './hostsFile.js';
export type { HostEntry, HostsProblem, ParsedHosts } from './hostsFile.js';

// The TLS flags. Every front end parses the same ones and must resolve them by the same
// rules -- they were already shared between two front ends for exactly this reason.
// `tcpConnect` comes too: it is the one transport all of them need.
export {
  takeTlsFlag, resolveTls, tcpConnect, describeTlsError, describeConnectError,
  DEFAULT_TLS, HANDSHAKE_TIMEOUT_MS, CONNECT_TIMEOUT_MS, TLS_USAGE,
} from './tls.js';
export type { TlsFlags, TlsOptions, TlsRemedy } from './tls.js';

// `-oversize`, the same way: one parser so the front ends cannot drift on it either.
export { takeOversizeFlag, OVERSIZE_USAGE } from './oversizeFlag.js';
export { codePageFlag, codePageLabel, codePageListing, sbcsCgcsgidFlag, withSbcsCgcsgid } from './codepageFlag.js';
export { monoModelNotice, resetMonoModelNotice } from './modelNotice.js';
export {
  GUI_PREF_KEYS, TUI_PREF_KEYS, prefsToArgv, argvToPrefs, parsePrefsJson, oversizeFlagValue, loadPrefs,
  savePrefs, nodePrefsFs,
} from './prefs.js';
export type { PrefKey, PrefsFs } from './prefs.js';
// The host list's FILE half (spec 2026-12-02-host-list-design.md items 3, 5, 17, 18): where
// `ibm_hosts` is, reading it once, and the seam line and user message that report it. It reads
// through `node:fs`, so, like `prefs.js`, it is for the Node-side front ends only.
export {
  hostsFilePath, nodeHostsFs, loadHostsFile, hostsSeamLine, hostsMessage, absoluteForSave,
} from './hostsFileIo.js';
export type { HostsPath, HostsFs, HostsLoad, SaveWhere } from './hostsFileIo.js';
export { answerInfoFlag, infoFlag, versionText, windowTitle, COPYRIGHT } from './identity.js';

// A model or oversize PICKED FROM A LIST (the GUI's Model menu, the web's Alt-M overlay): one
// rule for what a click does, including the reset to None when the old oversize refuses the model.
export { applyGeometryChoice } from './geometryChoice.js';
export type { GeometryChoice } from './geometryChoice.js';

// The session factory. It wraps the TCP/TLS `Connection` adapter, which is the one
// transport every front end needs -- and it defaults to VERIFIED TLS, so it must not be
// reimplemented per front end where one copy could quietly default to plaintext.
export { defaultSession } from './session.js';

// The terminal keymap. Shared for its ACTION VOCABULARY, which every front end needs --
// the byte-sequence table itself is terminal-specific, and the GUI will have its own
// KeyboardEvent mapper beside it rather than a shared abstraction over both. See
// keymap.ts on why the table is MOVED here rather than generalized.
export {
  lookup, printableRun, isValidPf, PARTIAL, MAX_SEQUENCE_LENGTH, TERMINAL_BINDINGS,
} from './keymap.js';
export type { Action, SelectionOp, TerminalBinding } from './keymap.js';

// The virtual keypad's key set, as data. Here rather than in `canvas` because the TUI's
// overlay offers the same keys and `tui` cannot import `canvas` -- two lists of 49 keys
// would drift silently. Pure data: no pixels, no cells-to-pixels arithmetic.
export { KEYPAD_KEYS } from './keypad.js';
export type { KeypadKey } from './keypad.js';

// The DOM-facing view of the same 49 keys: semantic blocks and tooltip text. SEPARATE from
// `KEYPAD_KEYS` rather than folded into it, because `row`/`col` there are cell coordinates for a
// blitter -- six cells per key, sized to fit an 80-column screen -- and a DOM layout uses none of
// that. `tooltipFor` is the first thing in this project to show `BINDING_INTENT`'s prose to a user.
//
// NOTE FOR ANYONE IMPORTING THESE INTO BROWSER-LOADED CODE: take them from `./keypadView.js`
// DIRECTLY, never from this barrel. The barrel re-exports `tls.js`, whose `node:net`/`node:tls`/
// `node:fs` imports no browser can resolve, and the failure is a BLANK WINDOW with no error at
// all. `keypadModule.test.ts` walks the built graph to pin that boundary.
export { KEYPAD_BLOCKS, tooltipFor } from './keypadView.js';
export type { KeypadBlock } from './keypadView.js';

// The action dispatch. The one translation from a named action onto the session that
// every front end needs and none should own -- the CLI's command table, the TUI's keymap
// and the GUI's KeyboardEvent mapper all produce these same names.
export { applyAction } from './actions.js';

// Paste semantics, here rather than in a front end because every front end wants the SAME rules
// and they are measured from `Common/kybd.c` rather than invented -- `\n` is Newline and not
// Enter, `\f` types a space where outside a paste it would Clear the screen. The keyboard is
// injected, so this is testable with no Electron and no Session.
export { pasteString, X3270_PASTE_MODES } from './paste.js';
export type { PasteResult, PasteOptions, PasteModes } from './paste.js';

// The POLICY on top of those semantics: which outcome warrants a warning, and in which words.
// Separate from `paste.js` because that file answers "what does `\f` mean while pasting" while
// this one answers "what do we tell the operator" -- and the second question is the one both DOM
// front ends must answer identically. The GUI had these rules inline in its menu handler; the
// wording is load-bearing because the status line truncates, so there is one copy of it.
export { applyPaste } from './pasteAction.js';
export type { PasteOutcome } from './pasteAction.js';
// Cut's blanking half (15d piece C2): `Session.cut` and the warning when it refused, one copy of
// the wording for the GUI and the gateway, as `applyPaste` is. `applyAction` refuses the kind.
export { applyCut, type CutCheck } from './cutAction.js';

// Which key means which action, in words. Documentation with a test rather than a code
// generator: each front end satisfies it in its own encoding, and bindings.test.ts checks
// the terminal keymap actually agrees.
export { BINDING_INTENT } from './bindings.js';
export type { Binding } from './bindings.js';

// The display palettes. Shared because a front end's colors are a presentation choice that
// must not differ BETWEEN front ends -- the GUI drew core's saturated primaries while the
// TUI had its own gentler table, and a user reported the blue as unreadable. Core keeps the
// architected meaning; this decides what gets drawn.
export { SCHEMES, SCHEME_NAMES, DEFAULT_SCHEME, resolveScheme, canonicalSchemeName, schemeRgb } from './palette.js';
export type { Scheme, Slot } from './palette.js';

// IND$FILE transfer's host-independent half: keyword validation and command construction.
// Here rather than in `cli` because the TUI must be able to validate a transfer request and
// `tui` deliberately does not depend on `cli` -- severing that dependency was the point of
// creating this package. The Node-coupled half (`TransferFiles` over `node:fs`) lives in
// `@tn3270/node-files`, so this stays safe for the browser bundles in `gui` and `web`.
export {
  parseTransferKeywords, transferCommand, dialectFor,
  TSO_DIALECT, VM_DIALECT, TransferOptionError, IND_FILE,
} from './transfer.js';
export type {
  TransferFiles, TransferRequest, Dialect,
  FtHostType, FtMode, FtCr, FtExist, FtRecfm,
} from './transfer.js';

// Ascii line ends, converted locally exactly as x3270 does: the one rule
// (`convertsLineEnds`, which `wantsCrlf` above delegates to), the two byte transforms, and the
// `TransferFiles` wrapper. `startTransfer` (transferRun.ts) applies it once for the TUI, GUI and
// web gateway; the CLI's OWN blocking loop (`cli/src/runner.ts`, `transfer()`) does not call
// `startTransfer` at all (see the comment below), so it wraps with the same two functions itself
// -- same rule, two call sites, because `convertsLineEnds`/`withLineEnds` are the one definition
// either can drift from.
export { convertsLineEnds, fromHost, toHost, withLineEnds } from './lineEnds.js';

// The ascii transfer remap, beside `lineEnds.js` and in the same shape: `withRemap` wraps
// `TransferFiles` through the session's code page, inverting IND$FILE's own fixed ASCII table
// (`@tn3270/core`'s `I_ASC2FT`/`I_FT2ASC`), for `startTransfer` and the CLI's `Runner.transfer`
// to apply.
export { remapFromHost, remapToHost, withRemap } from './remap.js';

// The event-driven transfer driver. Here rather than in `tui` because its own header's
// reason for existing -- "a TUI cannot block" -- applies equally to the GUI and the web
// gateway, and both already depend on this package. The CLI keeps its own blocking loop AND ITS
// OWN FILE I/O (`runner.ts`'s `transfer()` builds its own engines and reads/writes `files`
// directly): collapsing the two would change the s3270 line protocol's behavior.
export { startTransfer } from './transferRun.js';
export type { TransferRun, StartTransferOptions } from './transferRun.js';
// The text for a transfer that never started, shared with the CLI's own loop so the two cannot drift.
export { describeNonStart, screenRows, NON_START_ROWS_SHOWN } from './transferStart.js';
export type { NonStart } from './transferStart.js';

// The transfer form's model. Pure data and pure functions, so the TUI and (stage 3) the
// GUI render the same form without a second field table to drift.
export {
  TRANSFER_FIELDS, newTransferForm, cycleField, setFieldText,
  applicable, formKeywords, moveField, directionLabel,
  defaultLocalName, FALLBACK_LOCAL_NAME,
} from './transferForm.js';

/*
  The 122-key 3279 keyboard, for the two DOM front ends only. A SECOND table beside `KEYPAD_KEYS`
  rather than an extension of it -- see `keyboard3279.ts`'s header for why, and note the TUI
  consumes neither this nor its geometry.
*/
export { KEYBOARD_3279, KEYBOARD_REGIONS, SHIFT_NAME } from './keyboard3279.js';
export type { KeyCap, KeyboardRegion } from './keyboard3279.js';
export type {
  TransferFieldId, TransferFieldKind, TransferField, TransferValues, TransferFormState,
} from './transferForm.js';

// Word classes for double-click/triple-click selection: x3270's `char_class` table and its
// `reclass` (`-cc`) parser, ported value for value from select.c.
export { DEFAULT_CHAR_CLASS, URL_CHAR_CLASS, charClassOf, parseCharClass } from './charClass.js';
export type { CharClasses } from './charClass.js';

// Double-click (word) and triple-click (line) selection extents: x3270's `select_word_x` and
// `select_line` (select.c:332-441). The rectangle shape is NOT exported as a type here: it would
// be a second `CellRect`, and canvas's own `CellRect` (selection.ts) is the one callers across
// that package boundary already use (frontend cannot import it -- see wordSelect.ts).
export { wordAt, lineAt } from './wordSelect.js';

// Resolving a raised `click` action (15d piece A, Task 4): x3270's `SelectUp_xaction` after the
// click count -- a cursor move on click 1, a word/line selection on clicks 2 and 3. Each front
// end owns a `ClickState` and calls this from its own `click` handler; `applyAction` refuses the
// action itself (see `actions.ts`). `ClickOutcome`'s `selected` rect is typed `ReturnType<typeof
// wordAt>` rather than a named `CellRect` -- see click.ts's own comment on that member for why.
// `describeClick` is the one log line the gateway and the GUI share for it; the TUI logs nothing.
export { newClickState, resolveClick, describeClick } from './click.js';
export type { ClickSession, ClickState, ClickOutcome } from './click.js';
// Resolving a raised `lightpen` action (15d piece B): x3270's `MouseSelect`, the cell re-checked
// against the current screen and handed to `Session.lightpenSelect`; `describeLightpen` is the
// gateway's and the GUI's shared log line for it. `applyAction` refuses the action itself.
export { resolveLightpen, describeLightpen } from './lightpen.js';
export type { LightpenSession, LightpenResult } from './lightpen.js';
// The `click`/`selected`/`lightpen`/`insertSelection`/`cut`/`selectionKey` field checks and the rect
// check, one copy for the gateway's `decodeClientMessage` and the GUI's action listener (Task 8):
// see actionShape.ts.
export { checkMouseAction, checkRect } from './actionShape.js';

// Print Screen, Save Screen Contents, PrintText and ScreenTrace's rendering (15e piece A).
export { screenToText, screenToHtml, htmlHead, htmlScreen, HTML_FOOT, escapeHtml } from './printScreen.js';
export type { PrintOptions } from './printScreen.js';

// Continuous screen saving (15e piece A, Task 4): x3270's screen trace over `Session.onScreenLost`.
export { ScreenTraceWriter } from './screenTrace.js';
export type { TraceSink, PrintIo, ScreenLostSource, ScreenTraceOptions } from './screenTrace.js';
