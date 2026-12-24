/**
 * One `TN3270_GUI_KEYS` spelling to an Electron `sendInputEvent` chord.
 *
 * ## WHY THIS REFUSES INSTEAD OF TRANSLATING
 *
 * MEASURED on Electron 44.3.0, 2026-09-15 (`package.json` asks for `^44.0.0`; 44.3.0 is what
 * this tree resolves to and what every run here used): `sendInputEvent` accepts Accelerator names
 * (`1`, `Up`, `F1`, `]`), and a DOM CODE NAME is not rejected -- it is delivered as an
 * EMPTY event, `key: ''` and `keyCode: 0`. `actionForKey` then returns null, no action is
 * sent, and the harness still reports that it sent the key. A guard written with the wrong
 * spelling therefore passes while proving nothing.
 *
 * That spelling is the natural mistake here, because the GUI's own keymap is written in
 * terms of `e.code` and `e.key`: `Digit1` is exactly what the PA table matches on. So this
 * throws and names the valid form. It does NOT silently map `Digit1` to `1`, because that
 * would teach a spelling only our harness accepts.
 *
 * A name Electron does not know at all fails the same way, measured 2026-12-24: `BackTab` (the
 * 3270 key, which is `Shift+Tab` here), `Help`, `F25` and non-ASCII characters all arrived
 * empty. So the key must be a single printable ASCII character or one of `NAMED_KEYS`.
 *
 * Modifier names are the ones a person writes; Electron wants lowercase `control`, `alt`,
 * `shift`, `meta`.
 */

/** Electron's modifier names, which are not the names anybody types. */
export type ChordModifier = 'control' | 'alt' | 'shift' | 'meta';

export interface KeySpec {
  /** Passed to `sendInputEvent` verbatim: an Electron Accelerator key name. */
  readonly keyCode: string;
  readonly modifiers: readonly ChordModifier[];
}

// A Map, not a plain object: a frozen plain object still inherits Object.prototype, so a
// bare index lookup on a segment like 'constructor' or '__proto__' returns a function or
// object instead of undefined -- truthy, not a ChordModifier, and invisible to tsc.
const MODIFIER_ALIASES: ReadonlyMap<string, ChordModifier> = new Map([
  ['ctrl', 'control'], ['control', 'control'],
  ['alt', 'alt'], ['option', 'alt'],
  ['shift', 'shift'],
  ['meta', 'meta'], ['cmd', 'meta'], ['command', 'meta'], ['super', 'meta'],
]);

/** The families of DOM code names, all of which arrive empty. */
const DOM_CODE = /^(Digit|Key|Numpad|Arrow)/;

/** The valid spelling for the DOM names somebody is most likely to write. */
function validSpelling(key: string): string | undefined {
  const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(key);
  if (arrow !== null) return arrow[1];
  const digit = /^Digit(\d)$/.exec(key);
  if (digit !== null) return digit[1];
  const letter = /^Key([A-Za-z])$/.exec(key);
  if (letter !== null) return letter[1]!.toLowerCase();
  return undefined;
}

/**
 * Every key name `sendInputEvent` DELIVERS, lowercased, because Electron matches them
 * case-insensitively. Measured on Electron 44 under Xvfb, 2026-12-24, by sending each name and
 * logging the page's keydown: all of these arrived as real keys. Every name outside this set
 * that the probe tried arrived EMPTY, as a DOM code name does: `BackTab`, `Help`, `Clear`,
 * `F25`, a misspelling, a non-ASCII character. An empty event is a guard that passes while
 * proving nothing, so a name outside the set is refused rather than sent.
 */
const NAMED_KEYS: ReadonlySet<string> = new Set([
  'backspace', 'tab', 'enter', 'return', 'esc', 'escape', 'space', 'plus',
  'insert', 'delete', 'home', 'end', 'pageup', 'pagedown', 'up', 'down', 'left', 'right',
  'capslock', 'numlock', 'scrolllock', 'printscreen',
  'numdec', 'numadd', 'numsub', 'nummult', 'numdiv',
  'mediaplaypause', 'medianexttrack', 'mediaprevioustrack', 'mediastop',
  'volumeup', 'volumedown', 'volumemute',
  'shift', 'control', 'ctrl', 'alt', 'option', 'altgr', 'meta', 'super', 'cmd', 'command',
  'cmdorctrl', 'commandorcontrol',
  ...Array.from({ length: 10 }, (_, n) => `num${n}`),
  ...Array.from({ length: 24 }, (_, n) => `f${n + 1}`),
]);

/** A single printable ASCII character, which Electron delivers as that character's key. */
const PRINTABLE_ASCII = /^[\x21-\x7e]$/;

/** The valid spelling for a 3270 key name somebody might write as if it were a PC key. */
const KEY_HINTS: ReadonlyMap<string, string> = new Map([['backtab', 'Shift+Tab']]);

export function parseKeySpec(spec: string): KeySpec {
  const trimmed = spec.trim();
  if (trimmed === '') throw new Error('empty key spec');

  const segments = trimmed.split('+');
  const modifiers: ChordModifier[] = [];
  let i = 0;
  // Consumed GREEDILY FROM THE FRONT, with the remainder rejoined as the key, so that '+'
  // and 'Ctrl++' still name a literal plus. A `pop()` would turn both into an empty key,
  // and an empty key is an empty event.
  while (i < segments.length - 1) {
    const alias = MODIFIER_ALIASES.get(segments[i]!.toLowerCase());
    if (alias === undefined) break;
    if (!modifiers.includes(alias)) modifiers.push(alias);
    i += 1;
  }

  const rest = segments.slice(i);
  const key = rest.join('+');
  if (key === '') {
    throw new Error(`key spec '${spec}' names modifiers but no key`);
  }
  // More than one leftover segment is only legitimate when the key IS a plus, which arrives
  // as empty segments. Anything else -- 'Ctl+1' -- is a misspelled modifier, and passing it
  // through verbatim is how it would reach Chromium as an empty event.
  if (rest.length > 1 && !rest.every((s) => s === '')) {
    throw new Error(
      `unknown modifier in key spec '${spec}': use Ctrl, Alt, Shift or Meta`,
    );
  }

  if (DOM_CODE.test(key)) {
    const valid = validSpelling(key);
    throw new Error(
      `key spec '${spec}' uses the DOM code name '${key}', which sendInputEvent delivers ` +
      `as an empty event rather than refusing` +
      (valid !== undefined ? `; use '${valid}'` : ''),
    );
  }

  if (!PRINTABLE_ASCII.test(key) && !NAMED_KEYS.has(key.toLowerCase())) {
    const hint = KEY_HINTS.get(key.toLowerCase());
    throw new Error(
      `key spec '${spec}': '${key}' is not a key name sendInputEvent knows, and it would ` +
      `arrive as an empty event` + (hint !== undefined ? `; use '${hint}'` : ''),
    );
  }

  return { keyCode: key, modifiers };
}
