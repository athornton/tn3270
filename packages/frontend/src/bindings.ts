import type { Action } from './keymap.js';

/**
 * Which key means which action, stated once in words.
 *
 * NOT A CODE GENERATOR, and deliberately so. The terminal keymap is a table of measured
 * byte sequences and the GUI's mapper will match Chromium `KeyboardEvent`s; deriving
 * either from this would mean re-expressing a live-verified table in a form nothing has
 * tested. What this gives instead is one place to read the INTENT, plus a test that the
 * terminal keymap agrees with it -- so a key added to one front end is visibly absent
 * from the other.
 *
 * `terminal` is the byte sequence the terminal keymap should return this action for, or
 * `undefined` where the binding is GUI-only or where the terminal encodes it in more
 * than one way. The arrows and Home have BOTH SS3 (`ESC O A`) and CSI (`ESC [ A`) forms
 * because any layer -- us, tmux, screen -- can flip DECCKM, so naming one of the two here
 * would assert less than `keymap.test.ts` already does and would imply the other is
 * wrong.
 *
 * Ctrl-C is Clear and NOT an interrupt, which is correct for a 3270 and surprising to
 * everyone: a 3270 user needs Clear constantly to dismiss VM's `MORE...` state. Ctrl-]
 * is therefore the way out, and every front end must say so on startup -- an
 * undocumented escape hatch is no escape hatch.
 */
export interface Binding {
  /** How a user would describe the key. */
  readonly key: string;
  readonly action: Action;
  /** The terminal byte sequence, where a single canonical one exists. */
  readonly terminal?: string;
  /** Why this binding, where it is not obvious. */
  readonly note?: string;
}

export const BINDING_INTENT: readonly Binding[] = Object.freeze([
  {
    key: 'Enter', action: { kind: 'enter' }, terminal: '\r',
    note: 'the Enter AID -- EXCEPT while disconnected, when it RECONNECTS to the same host '
      + 'instead of sending anything. VM prints "Press Enter or Clear to continue" as a LOGOFF '
      + 'drops the line, and both keys used to do nothing at all. A deliberate divergence: '
      + 'x3270 binds no key to `Reconnect()`. See `applyAction`, and the OIA, which says so',
  },
  {
    key: 'Ctrl-C', action: { kind: 'clear' }, terminal: '\x03',
    note: 'the Clear AID, not an interrupt: it dismisses VM\'s MORE... state. Also RECONNECTS '
      + 'while disconnected, exactly as Enter does -- VM names both keys',
  },
  {
    key: 'Ctrl-]', action: { kind: 'quit' }, terminal: '\x1d',
    note: 'the way out, because Ctrl-C is Clear. Say so on startup.',
  },
  {
    key: 'Ctrl-Q', action: { kind: 'quit' }, terminal: '\x11',
    note: 'also the way out, and the one every keyboard layout can type: Ctrl-] needs AltGr on '
      + 'German and French ones. The GUI quits on it too, and offers File -> Quit on Ctrl+Q',
  },
  { key: 'Ctrl-R', action: { kind: 'reset' }, terminal: '\x12' },
  { key: 'Ctrl-U', action: { kind: 'eraseInput' }, terminal: '\x15' },
  { key: 'Tab', action: { kind: 'tab' }, terminal: '\t' },
  { key: 'Shift-Tab', action: { kind: 'backTab' }, terminal: '\x1b[Z' },
  { key: 'Backspace', action: { kind: 'backspace' }, terminal: '\x7f' },
  { key: 'Delete', action: { kind: 'delete' }, terminal: '\x1b[3~' },
  {
    key: 'End', action: { kind: 'eraseEOF' }, terminal: '\x1b[4~',
    note: 'vt220 Select/End, bound to EraseEOF as a CHOICE following c3270 -- not a '
      + 'terminfo-derived mapping',
  },
  { key: 'F1', action: { kind: 'pf', n: 1 }, terminal: '\x1bOP' },
  { key: 'F3', action: { kind: 'pf', n: 3 }, terminal: '\x1bOR' },
  {
    key: 'F12', action: { kind: 'pf', n: 12 }, terminal: '\x1b[24~',
    note: 'the function keys are irregular: F7-F11 are 18/19/20/21/23~, with no 22~',
  },
  {
    key: 'Shift-F1', action: { kind: 'pf', n: 13 }, terminal: '\x1b[1;2P',
    note: 'Shift+F(n) is PF(n+12), the c3270 convention',
  },
  {
    key: 'Alt-1', action: { kind: 'pa', n: 1 }, terminal: '\x1b1',
    note: 'the PA keys have no terminal equivalent, so ESC-digit, as c3270 does. The GUI '
      + 'matches e.code (Digit1), NOT e.key: on macOS Option-1 reports key "¡".',
  },
  { key: 'Alt-2', action: { kind: 'pa', n: 2 }, terminal: '\x1b2' },
  { key: 'Alt-3', action: { kind: 'pa', n: 3 }, terminal: '\x1b3' },
  {
    key: 'Ctrl-A', action: { kind: 'attn' }, terminal: '\x01',
    note: 'c3270\'s own default (Common/fb-c3270:83). A Telnet BREAK, not an AID.',
  },
  {
    key: 'Insert', action: { kind: 'toggleInsert' }, terminal: '\x1b[2~',
    note: 'x3270\'s Toggle(insertMode) (fb-x3270:210); `tput kich1` measured \\x1b[2~',
  },
  {
    key: 'Ctrl-D', action: { kind: 'dup' }, terminal: '\x04',
    note: 'c3270\'s own binding (Common/fb-c3270:186, and :88 in its _WIN32 keymap). Writes '
      + 'EBCDIC 0x1c and then TABS to the next unprotected field: kybd.c:1435 suppresses '
      + '`key_Character`\'s auto-skip for a keyboard Dup, but `Dup_action` moves the cursor '
      + 'itself at kybd.c:2790, so the tab happens exactly ONCE. The manual says so outright '
      + '(p. 7-12, "a Tab key operation to be performed")',
  },
  {
    key: 'Ctrl-F', action: { kind: 'fieldMark' }, terminal: '\x06',
    note: 'c3270\'s own binding (Common/fb-c3270:187, and :93 in its _WIN32 keymap). Writes '
      + 'EBCDIC 0x1e and auto-skips normally, as any typed character does -- the Dup '
      + 'suppression above is specific to EBC_dup',
  },
  {
    key: 'Ctrl-K', action: { kind: 'toggleKeypad' }, terminal: '\x0b',
    note: 'shows the keypad (GUI, browser) or the special-keys overlay (TUI). ALSO c3270\'s '
      + 'own: `Ctrl<Key>k: Keypad()` at Common/fb-c3270:191. Its _WIN32 keymap spells the same '
      + 'command Alt-K (:48), which would be ESC k in a terminal and so is not bound there; the '
      + 'canvas front ends accept both. NOT a 3270 key -- `applyAction` throws on it and each '
      + 'front end owns its own display',
  },
  {
    key: 'Ctrl-B', action: { kind: 'toggleKeyboard' },
    note: 'opens the FULL 122-key 3279 keyboard -- THE CANVAS FRONT ENDS ONLY, which is why this '
      + 'row gives NO `terminal` sequence. The TUI renders the keypad as a LIST because it '
      + 'cannot draw a keyboard inside 24x80, so `buildTable` deliberately leaves 0x02 unmapped '
      + 'and this entry documents an intent two of the four front ends honor. Stating a '
      + 'sequence here would be a lie the table\'s own test catches, since that test demands '
      + 'every `terminal` resolve in the terminal keymap. NOT c3270\'s either: it binds no such '
      + 'key in either keymap, so the spelling is ours. Invisible to the TUI overlay, which '
      + 'looks chords up BY ACTION from KEYPAD_KEYS -- a table this kind may never appear in, '
      + 'since a button for it would toggle the surface it is drawn on',
  },
  {
    key: 'Alt-M', action: { kind: 'geometryMenu' },
    note: 'opens the MODEL/OVERSIZE chooser -- the GUI\'s Model menu, the browser\'s picker overlay '
      + '-- whose choice applies at the next connect. THE CANVAS FRONT ENDS ONLY, which is why this '
      + 'row gives NO `terminal` sequence, as Ctrl-B\'s does not: the TUI changes size by being '
      + 'RESIZED and model only by flag, so there is no chooser for a sequence to open, and Alt-M '
      + 'would be ESC m there besides. Matched on e.code (KeyM), NOT e.key: on macOS Option-M '
      + 'reports key "µ", the Alt-K trap again. NOT c3270\'s: it binds no such key. NOT a 3270 key '
      + '-- `applyAction` throws on it and each front end owns its own display',
  },
  {
    key: 'Ctrl-T', action: { kind: 'transferForm' }, terminal: '\x14',
    note: 'opens the IND$FILE transfer form (TUI). NOT c3270\'s -- it binds NO transfer key at '
      + 'all, in either half of Common/fb-c3270, so there is no reference spelling to match and '
      + '0x14 is free in both. NOT a 3270 key -- `applyAction` throws on it, because a transfer '
      + 'needs arguments and each front end owns its own dialog',
  },

  {
    key: 'Ctrl-Shift-C', action: { kind: 'requestCopy' },
    note: 'copies the selected cells. NO `terminal` sequence, and for a stronger reason than '
      + 'Ctrl-B\'s: the TUI has neither a cell selection nor a clipboard of any kind -- no OSC '
      + '52, no selection state over the screen -- so there is nothing for a sequence to do, '
      + 'where Ctrl-B at least names a surface the TUI draws differently. A CANVAS-FRONT-END '
      + 'binding, and Cmd-Shift-C is its macOS spelling: this table names ONE key per action, so '
      + 'the pair is asserted directly in canvas/test/keys.test.ts. THE SHIFTED FORM IS '
      + 'DELIBERATE -- plain Ctrl-C is the Clear AID and stays Clear on every platform, which is '
      + 'why canvas/src/keys.ts matches this chord BEFORE its case-folded Ctrl table. NOT a 3270 '
      + 'key -- `applyAction` throws on it, because only the renderer knows which cells were '
      + 'dragged',
  },
  {
    key: 'Shift-Insert', action: { kind: 'insertSelection', margin: true },
    note: 'pastes the SELECTION at the cursor: PRIMARY on Linux, the clipboard elsewhere -- '
      + 'x3270\'s `Shift<Key>Insert: insert-selection(PRIMARY)` (x3270/fb-x3270:209), which is '
      + 'matched before plain Insert\'s Toggle(insertMode) on the next line. NO `terminal` '
      + 'sequence, for Ctrl-Shift-C\'s reason: the TUI has no paste of any kind, so there is '
      + 'nothing for a sequence to do. The GUI\'s binding: the browser pastes through its own '
      + 'paste event, so the gateway refuses the kind. NOT a 3270 key -- `applyAction` throws on '
      + 'it, because the front end owns its own clipboard',
  },
  {
    key: 'Ctrl-Shift-A', action: { kind: 'selectionKey', op: 'all' },
    note: 'selects the whole screen (15d piece C2). NO `terminal` sequence, for Ctrl-Shift-C\'s '
      + 'reason: the TUI has no selection to extend. A CANVAS-FRONT-END binding, and Cmd-Shift-A '
      + 'plus a plain Cmd-A (for a macOS BROWSER, which has no app menu) are its macOS spellings; '
      + 'this table names ONE key per action, so the three are asserted directly in '
      + 'canvas/test/keys.test.ts. THE SHIFTED FORM IS DELIBERATE: x3270\'s own chord is plain '
      + 'Ctrl-A (fb-x3270:326, `Ctrl<Key>a: SelectAll(PRIMARY)`), but Ctrl-A is already Attn here '
      + '(c3270\'s convention, Common/fb-c3270:83), so canvas/src/keys.ts matches the shifted form '
      + 'BEFORE its case-folded Ctrl table, exactly as Ctrl-Shift-C does over Ctrl-C. NOT a 3270 '
      + 'key -- `applyAction` throws on it, because only the renderer holds the selection',
  },
  {
    key: 'Ctrl-Shift-X', action: { kind: 'selectionKey', op: 'cut' },
    note: 'cuts the selection: copies it, then blanks it (15d piece C2). NO `terminal` sequence, '
      + 'for Ctrl-Shift-C\'s reason. A CANVAS-FRONT-END binding, and Cmd-Shift-X plus a plain '
      + 'Cmd-X (macOS browser, no app menu) are its macOS spellings, asserted in '
      + 'canvas/test/keys.test.ts for Ctrl-Shift-A\'s reason. THE SHIFTED FORM IS DELIBERATE: '
      + 'x3270\'s own chord is plain Ctrl-X (fb-x3270:333, `Ctrl<Key>x: Cut(CLIPBOARD)`), moved '
      + 'here to match this project\'s Ctrl-Shift-C/A copy convention rather than leave Ctrl-X '
      + 'unbound and inconsistent with the other two. NOT a 3270 key -- `applyAction` throws on '
      + 'it; `cut` (the wire half that blanks) throws too, because a refusal is a warning only '
      + 'the front end can show (frontend/src/cutAction.ts)',
  },
  {
    key: 'Escape', action: { kind: 'selectionKey', op: 'none' },
    note: 'unselects (15d piece C2). NO `terminal` sequence, for Ctrl-Shift-C\'s reason. '
      + 'x3270\'s own chord is Alt-U/Meta-U (fb-x3270:324-325, `Unselect()`), moved to Escape '
      + 'because Option-U is a dead key on a Mac keyboard (it composes an accent) and so never '
      + 'reaches the page as a plain keystroke',
  },
  {
    key: 'Shift-Up', action: { kind: 'selectionKey', op: 'up' },
    note: 'grows the selection up one cell: x3270\'s KybdSelect (fb-x3270:211, '
      + '`Shift<Key>Up: KybdSelect(Up,PRIMARY)`). NO `terminal` sequence, for Ctrl-Shift-C\'s '
      + 'reason. The other three directions are the same binding and are asserted alongside this '
      + 'one in canvas/test/keys.test.ts; this table names one representative',
  },

  // Sequence-less on purpose: two encodings each. See the header note on DECCKM.
  { key: 'Up', action: { kind: 'up' } },
  { key: 'Down', action: { kind: 'down' } },
  { key: 'Left', action: { kind: 'left' } },
  { key: 'Right', action: { kind: 'right' } },
  { key: 'Home', action: { kind: 'home' } },
]);
