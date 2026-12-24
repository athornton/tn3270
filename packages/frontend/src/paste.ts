import { FA, type Keyboard, type Screen } from '@tn3270/core';

/** x3270's two paste toggles (Options -> Toggles). */
export interface PasteModes {
  /** overlayPaste: ON in x3270 (`Common/glue.c:482`, `x3270/resources.c:397-398`). */
  readonly overlay: boolean;
  /** marginedPaste: OFF in x3270 (`x3270/resources.c:387-388`). Overlay implies it (`kybd.c:80`). */
  readonly margined: boolean;
}

/** x3270's defaults: overlay paste on, margined paste off. */
export const X3270_PASTE_MODES: PasteModes = Object.freeze({ overlay: true, margined: false });

/** What a paste did. `reason` is present only when the paste stopped early. */
export interface PasteResult {
  readonly typed: number;
  /** Characters overlay mode discarded on an attribute or a protected cell: by design, not lost. */
  readonly overlaid: number;
  /** Characters not processed because the paste stopped or a field refused one. */
  readonly dropped: number;
  readonly reason?: 'keyboard locked' | 'wrapped past the start' | 'reached the last row'
    | 'no room at the margin';
}

export interface PasteOptions {
  readonly modes: PasteModes;
  /** The session is in 3270 mode: the margin applies only then (`MarginedPaste()`, `kybd.c:80`). */
  readonly in3270: boolean;
  /** false is x3270's `-nomargin` (Alt/Meta-Button2, `insert-selection(-nomargin, ...)`). Default true. */
  readonly margin?: boolean;
  /** Observability hook for tests; production passes nothing. */
  readonly onAid?: (aid: number) => void;
}

/**
 * Paste text into the screen with x3270's rules, both paste toggles included: `emulate_uinput`
 * (`Common/kybd.c:3846-4253`), `remargin` (`:3774-3810`) and `next_unprotected`
 * (`Common/ctlr.c:524-539`). With both modes off this is exactly the overlay-off path this
 * function had before the modes existed.
 *
 * ## IT LIVES IN `frontend` BECAUSE EVERY FRONT END WANTS THE SAME RULES
 *
 * The graph is `core <- frontend <- { cli, tui, canvas, gui, web }`, so `frontend` is the one place
 * all four front ends can consume. Keeping these rules here is what stops them being written twice,
 * and the keyboard is INJECTED so this is testable with no Electron and no Session.
 *
 * ## THE RULES ARE MEASURED FROM `Common/kybd.c`, NOT RECALLED
 *
 * Every line below was read in the reference, not remembered:
 *
 * | Input | While pasting, overlay off | While pasting, overlay on | Outside pasting | Line |
 * |---|---|---|---|---|
 * | printable | typed, auto-skip | typed, cursor one cell right (no skip); **on an attribute or protected cell: discarded, cursor one cell right** | typed | `:1215-1227`, `:1435-1446` |
 * | `\n` | Newline, i.e. next unprotected field | **column 0 of the next row; on the last row the paste stops; as the LAST character, ignored** | **Enter, an AID** | `:3926-3955`, `:3957` |
 * | `\n` after a wrap | **suppressed** | **suppressed** | -- | `:3929`, `:3945` |
 * | `\b` | Left | Left | Left | `:3914` |
 * | `\f` | a **SPACE** | a SPACE, typed as above | **Clear, an AID** | `:3918`, `:3920` |
 * | `\r` | **dropped** | dropped | Newline | `:3963-3967` |
 * | `\t` | Tab | Tab | Tab | `:3968` |
 *
 * The rows with a different meaning inside a paste are the ones that matter, and both would
 * have been guessed wrong: `\n` as Enter would SUBMIT a half-filled panel to a live host, and `\f`
 * as Clear would WIPE the screen mid-paste. `\r` is dropped so that CRLF text does not gain a
 * stray character per line -- the `\n` after it carries the meaning.
 *
 * ## THE MARGIN (`:3890-3895`, `:4248-4250`)
 *
 * In 3270 mode, with `margin` not turned off and margined paste on -- which OVERLAY IMPLIES
 * (`MarginedPaste()`, `:80`) -- a cursor left of the column the paste started in is pulled back
 * to that column before each character and once after the last. Overlay just moves it along its
 * own row; without overlay it must land on an unprotected cell, searching forward, and the paste
 * stops if that search finds none ahead of its first candidate. That is what makes a pasted
 * screen region land as a rectangle.
 *
 * ## NO ENTER IS EVER SYNTHESIZED
 *
 * `\n` becomes `Enter_action` in the reference ONLY WHEN NOT PASTING (`:3957`). Enter submits the
 * screen; quietly submitting a half-filled panel to a live host is not a trade this makes. The
 * test asserts it as an ABSENCE, through `onAid`, because "no AID was sent" is the property.
 *
 * ## CONTROL CHARACTERS, AND WHAT IS NOT DROPPED
 *
 * Any other character below U+0020 is dropped without moving the cursor, as key_UCharacter does
 * (`kybd.c:1846-1849`). That includes the both-modes-off path, which used to type the code page's
 * substitute for each one. x3270 also drops a character with no EBCDIC translation (`:1852-1855`);
 * this function does not: `Keyboard.type` stores the code page's substitute for it.
 *
 * ## DELIBERATE DIFFERENCES FROM THE REFERENCE
 *
 * x3270 checks the wrap-past-the-start abort only `if (pasting && IN_3270)` (`:3883-3888`). Out of
 * 3270 mode x3270 does not type into the buffer at all (NVT sends to the host), so the guard has
 * nothing to protect there; this function DOES type into the buffer out of 3270 mode, so the guard
 * stays unconditional, as it always was here. And x3270 ignores `emulate_uinput`'s return value
 * for a paste (`stringscript.c:149`), so `dropped` is this module's own count: the character in
 * hand when the paste stops is counted dropped, except a `\n` on the last row, which did its job,
 * and a stop that leaves only `\r` and `\n` is reported as complete. `remargin` fails where
 * x3270's loops forever (see its comment).
 */
export function pasteString(
  keyboard: Keyboard, screen: Screen, text: string, opts: PasteOptions,
): PasteResult {
  const cols = screen.cols;
  const rows = screen.rows;
  const startAddr = screen.cursor;
  const startCol = startAddr % cols;
  const overlay = opts.modes.overlay;
  // `MarginedPaste()` (`kybd.c:80`) gated on the `margin` argument (`:3891`).
  const margined = opts.in3270 && (opts.margin ?? true) && (opts.modes.margined || overlay);
  let lastAddr = screen.cursor;
  let lastRow = Math.floor(screen.cursor / cols);
  let justWrapped = false;
  let typed = 0;
  let overlaid = 0;

  const chars = [...text];
  /**
   * The paste stops at `chars[from]`. A stop that leaves only `\r` and `\n` behind loses nothing
   * that would have been typed (x3270 never warns at all), so it reports a complete paste. A
   * refusal (no `reason`) always has a character in hand, so it is never one of these.
   */
  const stop = (from: number, reason?: PasteResult['reason']): PasteResult => {
    if (reason !== undefined && chars.slice(from).every((c) => c === '\r' || c === '\n')) {
      return { typed, overlaid, dropped: 0 };
    }
    return { typed, overlaid, dropped: chars.length - from, ...(reason !== undefined ? { reason } : {}) };
  };

  /** One printable character (or `\f`'s space): `key_Character`, `kybd.c:1215-1227` under overlay. */
  const typeOne = (ch: string): boolean => {
    if (overlay) {
      const at = screen.cursor;
      // `if (ea_buf[baddr].fa || FA_IS_PROTECTED(fa))` with `auto_skip` false: "protected fields
      // cause paste buffer data to be dropped while moving the cursor right" (`:1219-1227`).
      if (screen.isFieldAttribute(at) || screen.fieldAt(at)?.protected === true) {
        keyboard.moveCursor(screen.inc(at));
        overlaid += 1;
        return true;
      }
      if (!keyboard.type(ch, { autoSkip: false })) return false;
    } else if (!keyboard.type(ch)) {
      return false;
    }
    typed += 1;
    return true;
  };

  for (let i = 0; i < chars.length; i++) {
    // THE KEYBOARD LOCK IS FATAL TO THE REMAINDER, matching the reference: "it isn't possible to
    // unlock the keyboard from a string, so if the keyboard is locked, it's fatal"
    // (`kybd.c:3874-3880`). We report how many got in rather than dropping it silently.
    if (keyboard.oia.isInhibited()) return stop(i, 'keyboard locked');
    // A CURSOR THAT WRAPPED PAST WHERE IT STARTED ABORTS (`kybd.c:3886`), or a long paste
    // circles the screen and overwrites what it already typed.
    if (screen.cursor < startAddr && i > 0) return stop(i, 'wrapped past the start');
    // BACK OVER THE LEFT MARGIN before each character (`kybd.c:3890-3895`).
    if (margined && screen.cursor % cols < startCol) {
      if (!remargin(keyboard, screen, startCol, overlay)) return stop(i, 'no room at the margin');
    }

    // ROW TRACKING FOR `justWrapped` (`kybd.c:3898-3906`): if the cursor moved to a different row
    // on its own -- because filling a field wrapped it -- the wrap has already done a newline's
    // job, and the next `\n` must be swallowed.
    if (lastAddr !== screen.cursor) {
      lastAddr = screen.cursor;
      const row = Math.floor(screen.cursor / cols);
      justWrapped = row !== lastRow;
      lastRow = row;
    }

    const ch = chars[i]!;
    switch (ch) {
      case '\n':
        if (overlay) {
          // `kybd.c:3937-3953`: the LAST character is ignored (`xlen == 1`, and the final
          // remargin is skipped with it); else column 0 of the next row, and on the last row the
          // paste stops, this newline consumed.
          if (i === chars.length - 1) return { typed, overlaid, dropped: 0 };
          if (!justWrapped) {
            const row = Math.floor(screen.cursor / cols);
            if (row >= rows - 1) return stop(i + 1, 'reached the last row');
            keyboard.moveCursor((row + 1) * cols);
          }
        } else if (!justWrapped) {
          // SUPPRESSED AFTER A WRAP. Without this every line after the first FULL one lands ONE
          // FIELD LATE, which presents as a core keyboard fault rather than a paste bug.
          keyboard.newline();
        }
        lastRow = Math.floor(screen.cursor / cols);
        justWrapped = false;
        break;
      case '\b':
        keyboard.left();
        break;
      case '\f':
        if (!typeOne(' ')) return stop(i);
        break;
      case '\t':
        keyboard.tab();
        break;
      case '\r':
        // DROPPED, not typed and not Enter: CRLF text would otherwise put a stray character in
        // every field. The `\n` that follows carries the meaning.
        break;
      default:
        // A CONTROL CHARACTER IS DROPPED WITHOUT MOVING THE CURSOR, in every mode:
        // key_UCharacter's `if (ucs4 < 0x20) { "dropped (control char)"; return; }`
        // (`kybd.c:1846-1849`), reached from emulate_uinput's default arm (`:4002-4009`).
        if (ch.codePointAt(0)! < 0x20) break;
        if (!typeOne(ch)) return stop(i);
        break;
    }
  }
  // Once more after the last character (`kybd.c:4248-4250`); its result is ignored there too.
  if (margined && screen.cursor % cols < startCol) remargin(keyboard, screen, startCol, overlay);
  return { typed, overlaid, dropped: 0 };
}

/**
 * x3270's `remargin` (`kybd.c:3774-3810`): move the cursor back within the paste's left margin.
 * Returns false when no legal position exists.
 *
 * `find_field_attribute` is -1 on an unformatted screen, where x3270 reads a default
 * (unprotected) attribute; `fieldAt` returns null there, and null correctly means "not protected".
 */
function remargin(keyboard: Keyboard, screen: Screen, lmargin: number, overlay: boolean): boolean {
  const cols = screen.cols;
  const rowStart = (a: number): number => a - (a % cols);
  if (overlay) {
    // "just drop down to the margin column on the next line, and don't worry about protected
    // fields" -- the code moves within the cursor's OWN row (`ROWCOL_TO_BA(BA_TO_ROW(...))`).
    keyboard.moveCursor(rowStart(screen.cursor) + lmargin);
    return true;
  }
  // x3270 keeps `b0`, the FIRST candidate, and fails when the search returns at or before it.
  // This compares with the candidate the search started from instead, which differs only where
  // x3270 LOOPS FOREVER: a search that wraps behind its own candidate but lands after `b0` can
  // only have found the first unprotected cell after `b0` again -- the one whose row brought the
  // loop here, left of the margin -- so x3270 goes round the same two addresses for good. It is
  // reachable: a paste ending in `\b` skips the wrap check and runs the final remargin
  // (`paste.test.ts`, "fails instead of looping forever"). Elsewhere each pass's candidate is on
  // a later row than the last, so the two tests agree.
  let baddr = screen.cursor;
  while (baddr % cols < lmargin) {
    const candidate = rowStart(baddr) + lmargin;
    baddr = candidate;
    if (screen.isFieldAttribute(baddr) || screen.fieldAt(baddr)?.protected === true) {
      baddr = nextUnprotected(screen, baddr);
      if (baddr <= candidate) return false;
    }
  }
  keyboard.moveCursor(baddr);
  return true;
}

/**
 * x3270's `next_unprotected` (`Common/ctlr.c:524-539`): the first cell of the next unprotected
 * field of nonzero width after `baddr0`, wrapping; 0 when there is none.
 */
function nextUnprotected(screen: Screen, baddr0: number): number {
  let nbaddr = baddr0;
  do {
    const baddr = nbaddr;
    nbaddr = screen.inc(nbaddr);
    const fa = screen.attributeAt(baddr);
    if (fa !== null && (fa & FA.PROTECT) === 0 && !screen.isFieldAttribute(nbaddr)) return nbaddr;
  } while (nbaddr !== baddr0);
  return 0;
}
