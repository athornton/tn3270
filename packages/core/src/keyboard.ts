import { DEFAULT_CODE_PAGE, type CodePage } from './codepage.js';
import { EBCDIC_DUP, EBCDIC_FIELD_MARK } from './constants.js';
import { Oia, KeyboardState } from './oia.js';
import type { Screen, Field } from './screen.js';

/**
 * 3270 keyboard actions over a screen buffer.
 *
 * Operates on ACTIONS (Enter, Tab, EraseEOF), never on physical keys — mapping
 * keys to actions is the GUI's job in stage 2, and the CLI's job here. Every
 * method that can be refused returns false and records why in the OIA rather
 * than throwing, because an input inhibit is a normal operating condition.
 */
export class Keyboard {
  insertMode = false;
  /**
   * x3270's `numericLock` resource (`ResNumericLock`, x3270/resources.c:336-337),
   * default `ResFalse`. OFF means `type()`'s digit/+/-/./, test never runs
   * (`key_Character`'s own test is `FA_IS_NUMERIC(fa) && appres.numeric_lock &&
   * !(...)`, kybd.c:1232-1238 -- `numeric_lock` false makes the whole
   * expression false), so a letter in a numeric field goes in exactly as it
   * does in stock x3270. ON restores the refusal this class enforced
   * unconditionally before this property existed. 15b will expose this as a
   * setting; until then it is this property, read by `type()` alone --
   * `writeControl()`'s Dup/Field Mark policy is a DIFFERENT, manual-derived
   * rule (see `dup()`'s own comment) that this property does not gate.
   */
  numericLock = false;

  constructor(
    private readonly screen: Screen,
    readonly oia: Oia,
    private codePage: CodePage = DEFAULT_CODE_PAGE,
  ) {}

  /** Encode typed characters through another page from now on. */
  setCodePage(page: CodePage): void { this.codePage = page; }

  // ---- typing ----

  /**
   * Type one character. Returns false if the keyboard is inhibited.
   *
   * `opts.autoSkip: false` is overlay paste: x3270 clears `auto_skip` when
   * pasting with OVERLAY_PASTE on (Common/kybd.c:1215-1217), so after the
   * character is stored (and `baddr` incremented past it, kybd.c:1380-1381)
   * the cursor goes to the next cell even when that cell is a field attribute
   * -- the `else { cursor_move(baddr); }` arm at kybd.c:1435-1446 -- instead
   * of skipping to the next field. Insert mode, numeric lock and MDT are
   * unaffected (they all happen before that block). Omitted or true keeps the
   * ordinary auto-skip.
   */
  type(char: string, opts: { readonly autoSkip?: boolean } = {}): boolean {
    const s = this.screen;

    // A HOST-IMPOSED LOCK REFUSES THE KEYSTROKE OUTRIGHT, and leaves the state
    // alone for the host to clear.
    //
    // Before this guard nothing enforced any lock on typing: only the CLI's
    // Wait(Settle) and Wait(InputField) consulted isInhibited (both predicates in
    // `cli/src/runner.ts`, spelled `if (this.session.oia.isInhibited()) return false;`), so a
    // caller reaching Keyboard.type directly could write into a screen the host
    // had frozen — and after answering a Query that is precisely the screen it
    // would be writing into. An unenforced state is not a fix.
    //
    // x3270 refuses on ANY lock bit and it is the first thing key_Character
    // does: `if (kybdlock) { ... enq_fta(key_Character_wrapper, ...); return
    // true; }` (Common/kybd.c:1201-1210), the DBCS twin key_WCharacter doing
    // the same at kybd.c:1489-1497. It parks the keystroke on the typeahead
    // queue rather than discarding it — a queue we do not have, so we refuse
    // and return false, which is this class's documented contract for a
    // refusal.
    //
    // NO OPERATOR-ERROR EXCLUSION HERE ANY MORE (removed for oerrLock, spec
    // section A step 4): key_Character is UNCONDITIONAL on `kybdlock`, which
    // includes KL_OERR_MASK — unlike Tab, Home, the arrows and the two Erase
    // keys, it is NOT wrapped in OERR_CLEAR_OR_ENQ (kybd.c:146-157 names only
    // those five; key_Character at kybd.c:1200 has no such wrapper at all). A
    // typed character under an operator error is therefore dropped (with the
    // alarm) exactly like any other non-clearing action, and clearing the
    // error is `Session.run`'s job now: it is the one caller with the lock
    // rules, and this method carries none of its own beyond the host-imposed
    // refusal above. (The two tests this broke — a numeric-field refusal
    // followed immediately by a good digit, and typing on into a field that
    // just auto-skipped past a full one — are `keyboard.test.ts`'s own
    // problem to restate, not this method's to special-case.)
    if (this.oia.isInhibited()) return false;

    // THE CURSOR ON AN ATTRIBUTE BYTE IS A PROTECTED POSITION, whatever the field's own attribute
    // says: x3270 tests `ea_buf[baddr].fa || FA_IS_PROTECTED(fa)` (Common/kybd.c:1219). Without
    // this, `setChar` below overwrote the attribute and deleted the field (measured 2026-12-24).
    if (s.isFieldAttribute(s.cursor)) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return false;
    }

    const field = s.fieldAt(s.cursor);

    if (field !== null) {
      if (field.protected) {
        this.oia.inhibit(KeyboardState.ProtectedField);
        return false;
      }
      // Task 7 (spec section D): gated on `numericLock`, default false -- see
      // the property's own comment. x3270 refuses NOTHING ELSE here when the
      // resource is off; `key_Character`'s numeric test is wholly skipped,
      // not narrowed, so there is no separate "what, if anything, is still
      // refused" rule to encode.
      if (field.numeric && this.numericLock && !/[0-9.\-+,]/.test(char)) {
        this.oia.inhibit(KeyboardState.Numeric);
        return false;
      }
    }

    const ebcdic = this.codePage.fromUnicode(char);

    // NOT gated on `field !== null` any more (Task 5): x3270's `ins_prep` runs
    // on an unformatted screen too, using the end of the SCREEN as its
    // boundary instead of a field attribute (kybd.c:1079-1081, the `faddr ==
    // -1` arm). Skipping it there made every unformatted insert a silent
    // overwrite.
    if (this.insertMode) {
      if (!this.shiftRight(field, s.cursor)) {
        this.oia.inhibit(KeyboardState.Overflow);
        return false;
      }
    }

    s.setChar(s.cursor, ebcdic);
    if (field !== null) s.setMDT(field.attrAddr);
    this.advanceAfterType(field, opts.autoSkip !== false);
    return true;
  }

  /** Type a string, stopping at the first refusal. */
  typeString(text: string): boolean {
    for (const ch of text) {
      if (!this.type(ch)) return false;
    }
    return true;
  }

  /**
   * The Dup key: write 0x1c, set MDT, then TAB.
   *
   * THE TAB IS THE PART THAT LOOKS WRONG AND IS RIGHT. `kybd.c:1435` suppresses
   * key_Character's auto-skip for a keyboard-generated Dup — `if (auto_skip &&
   * (pasting || (ebc != EBC_dup)))`, commented "for all pasted data (even DUP),
   * and for all keyboard-generated data except DUP" — so it is easy to conclude
   * that Dup advances one position and stops. It does not: `Dup_action` moves the
   * cursor itself once key_Character returns (`kybd.c:2788-2792`),
   *
   *     if (key_Character(EBC_dup, false, false, oerr_fail, &consumed)) {
   *         if (consumed) { cursor_move(next_unprotected(cursor_addr)); }
   *
   * so the NET effect of the key is always a move to the next unprotected field,
   * from anywhere in the field. The manual states it directly (p. 7-12,
   * pages.txt:12637-12638): "Operation of this key causes a X'1C' code to be
   * entered into the presentation space, a Tab key operation to be performed, and
   * the MDT bit to be set to 1." It is what the key MEANS — "duplicate the rest
   * of this field from the previous record" leaves nothing more to type here.
   *
   * What the suppression buys is that the tab happens ONCE. `advanceAfterType`
   * already tabs at the end of a field, so advancing first and tabbing after
   * would skip a whole field when Dup is pressed in the last cell. That is
   * exactly what x3270 avoids by starting `next_unprotected` from the field
   * attribute instead of from the next field's first data cell.
   *
   * `tab()` is the faithful equivalent of `next_unprotected` (ctlr.c:518-539)
   * here: both look for the next unprotected field of non-zero width, both wrap,
   * and both fall back to address 0 when there is none. Its extra `!autoSkip`
   * filter costs nothing, an auto-skip field being protected by definition.
   */
  dup(): boolean {
    return this.writeControl(EBCDIC_DUP, {
      cursorAfter: 'tab',
      // A NUMERIC FIELD TAKES DUP, and it is the manual's list that says so rather
      // than x3270's byte test. The permitted set names DUP explicitly (p. 4-13,
      // pages.txt:3261-3262): "Numeric fields are limited to numeric characters,
      // the minus and decimal sign characters, and the duplicate (DUP) control."
      // Duplicating the previous record's date in a numeric data-entry field is
      // the key's whole purpose, so refusing it there would break the one thing it
      // is for.
      //
      // x3270's numeric test permits only EBC_0..EBC_9, plus, minus, period and
      // comma (kybd.c:1232-1238) and so refuses DUP as well — but it is gated on
      // `appres.numeric_lock`, which defaults to ResFalse (x3270/resources.c:337),
      // so stock x3270 refuses NEITHER Dup nor Field Mark here. That byte set is
      // the shape of the numeric-lock feature, not a ruling on DUP; the manual is,
      // so the manual wins.
      allowedInNumericField: true,
    });
  }

  /**
   * The Field Mark key: write 0x1e and advance like any other typed character.
   *
   * `kybd.c:2825` is a bare `return key_Character(EBC_fm, ...)` with nothing after
   * it, so FM gets the ordinary typed-character advance — right, because a field
   * mark marks a boundary INSIDE a field, so there may well be more to type after
   * it. The manual (p. 7-13, pages.txt:12653-12655): the field mark character
   * "informs the application program of the end of a field in an unformatted
   * buffer or subfield in a formatted buffer" — quoted with its OCR repaired, the
   * scan reading "formatted butter", so do not grep for the clean phrase.
   *
   * THE MANUAL CORROBORATES THE ASYMMETRY BY OMISSION, which is worth more than
   * the x3270 code alone: its Field Mark paragraph describes the byte and the MDT
   * bit and names NO cursor operation, where Dup's paragraph one page earlier
   * spells out "a Tab key operation to be performed". Two keys documented side by
   * side, one given a tab and the other not.
   */
  fieldMark(): boolean {
    return this.writeControl(EBCDIC_FIELD_MARK, {
      cursorAfter: 'advance',
      // Field Mark is NOT in the manual's permitted set for a numeric field; see
      // the note on `dup()` for the set and for why we enforce it at all.
      allowedInNumericField: false,
    });
  }

  /**
   * Write one EBCDIC control byte as if typed, then move the cursor.
   *
   * DELIBERATELY NOT `type(ch)`: these bytes have no sensible Unicode source
   * character, so routing them through `codePage.fromUnicode` would mean
   * inventing one. It also leaves `type()`'s numeric test — a Unicode regex —
   * untouched, and states the equivalent EBCDIC rule here instead.
   *
   * Everything up to the write is `type()`'s sequence, for the reasons documented
   * there: ANY lock, operator error included, refuses outright now (removed for
   * oerrLock, spec section A step 4 — Dup and Field Mark are `key_Character(EBC_dup/
   * EBC_fm, ...)` in x3270, kybd.c:2788 and :2825, so they share `type()`'s
   * unconditional `kybdlock` test and are not in OERR_CLEAR_OR_ENQ either); a
   * protected field is an operator error, and insert mode shifts the field right
   * first.
   *
   * BOTH PER-KEY POLICIES ARE THE CALLER'S, and neither is optional. An earlier
   * version took the cursor rule as a parameter but decided the numeric rule in
   * here by comparing the byte against `EBCDIC_DUP` — so a function promising to
   * write "one EBCDIC control byte" applied a Dup-only exemption to whatever byte
   * it was handed. Table 4-3 has two more members this codebase already names,
   * NUL and SUB, and a later `nul()` routed through here would have been refused
   * in a numeric field — nulls being exactly what an empty numeric cell holds —
   * with nobody having edited this method to cause it. Required fields make that
   * unwritable: a new key cannot compile without stating both answers.
   */
  private writeControl(
    ebcdic: number,
    policy: {
      /** `'tab'` is the manual's own word for what Dup does; `'advance'` is what a typed character does. */
      cursorAfter: 'tab' | 'advance';
      /** Whether a numeric field accepts this byte. Per-KEY, so it cannot be inferred here. */
      allowedInNumericField: boolean;
    },
  ): boolean {
    const s = this.screen;
    if (this.oia.isInhibited()) return false;

    // The same attribute-byte refusal as `type()`, and for the same reason: Dup_action and
    // FieldMark_action both end in `key_Character(EBC_dup|EBC_fm, ...)` (Common/kybd.c:2788,
    // 2825), so x3270's `ea_buf[baddr].fa` test at kybd.c:1219 refuses them too.
    if (s.isFieldAttribute(s.cursor)) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return false;
    }

    const field = s.fieldAt(s.cursor);
    if (field !== null) {
      if (field.protected) {
        this.oia.inhibit(KeyboardState.ProtectedField);
        return false;
      }
      // The caller's flag, not a byte test: which control characters a numeric
      // field accepts is a fact about each KEY and is documented on each one. No
      // character-class test is possible or wanted for a control code.
      if (field.numeric && !policy.allowedInNumericField) {
        this.oia.inhibit(KeyboardState.Numeric);
        return false;
      }
    }

    // See the identical comment in `type()`: not gated on `field !== null`.
    if (this.insertMode) {
      if (!this.shiftRight(field, s.cursor)) {
        this.oia.inhibit(KeyboardState.Overflow);
        return false;
      }
    }

    s.setChar(s.cursor, ebcdic);
    if (field !== null) s.setMDT(field.attrAddr);
    if (policy.cursorAfter === 'tab') this.tab();
    else this.advanceAfterType(field);
    return true;
  }

  /**
   * Move on after typing. At the end of a field, skip to the next typable one —
   * this is what makes "type into a panel" work.
   *
   * NOT byte-for-byte x3270's auto-skip, and the difference is here rather than
   * hidden: x3270's loop (kybd.c:1436-1442) walks off attribute bytes one at a
   * time and stops at the first position that is not one, calling
   * next_unprotected only for a field flagged auto-skip — so it can leave the
   * cursor in a PROTECTED non-auto-skip field, whereas `tab()` always finds a
   * typable one. Dup and Field Mark inherit that difference rather than
   * introduce it; what matters for them is that Field Mark advances exactly as a
   * typed character does, which it does by construction.
   *
   * `autoSkip` false (overlay paste, see `type()`) is the one-cell move even
   * onto an attribute byte: x3270's `else { cursor_move(baddr); }` arm.
   */
  private advanceAfterType(field: Field | null, autoSkip = true): void {
    const s = this.screen;
    const next = s.inc(s.cursor);
    if (field === null || !autoSkip) {
      s.cursor = next;
      return;
    }
    const endOfField = next === field.attrAddr
      || (s.isFieldAttribute(next) && next !== field.attrAddr);
    if (endOfField) {
      this.tab();
    } else {
      s.cursor = next;
    }
  }

  /**
   * Room to insert at `from`: ANY NUL from `from` up to (not including) the
   * field's end, not only the field's own last cell. Mirrors x3270's
   * `ins_prep` (kybd.c:1030-1134): it scans forward from `baddr` to
   * `next_faddr` for the first NUL, then shifts only the cells between
   * `baddr` and that NUL right by one -- cells beyond it do not move. A NUL
   * BEFORE `from` is never considered, because the scan starts at `from`.
   *
   * `field === null` is the unformatted case: `ins_prep`'s `faddr == -1` arm
   * uses the end of the SCREEN, `(ROWS*COLS)-1`, as the boundary instead of a
   * field attribute (kybd.c:1079-1081) -- a FIXED address, not derived by
   * wrapping from `from`, which is why `end` below is `s.size - 1` rather
   * than something reached via `s.dec`. Trailing BLANKS counting as room is
   * x3270's `blankFill` (`toggled(BLANK_FILL)`, ins_prep), ON by default
   * (x3270/resources.c:383-384, Common/glue.c:481) and a separate row
   * (`blank-fill`) -- not modeled here.
   *
   * No DBCS/charset-SA checks here: `ins_prep`'s `ctlr_mutable_cs()` guard,
   * which refuses an insert that would move a charset SA, has no equivalent
   * in this codebase (we carry no DBCS or charset-SA state).
   */
  private shiftRight(field: Field | null, from: number): boolean {
    const s = this.screen;
    // x3270's `next_faddr`: the NEXT field attribute after this one, found by
    // walking forward from the field's start -- NOT `field.attrAddr`, which
    // is the attribute at the field's OWN START, behind `from`. A single
    // field that wraps the whole buffer lands back on its own `attrAddr`,
    // matching `ins_prep`'s `next_faddr != faddr` loop test.
    const end = field !== null ? this.fieldEnd(field) : s.size - 1;
    let firstNull = -1;
    for (let a = from; a !== end; a = s.inc(a)) {
      if (s.cellAt(a).ebcdic === 0x00) { firstNull = a; break; }
    }
    if (firstNull === -1) return false; // no room
    let a = firstNull;
    while (a !== from) {
      const prev = s.dec(a);
      // The GE mark travels with its character: `ins_prep` shifts whole
      // `struct ea` entries with `ctlr_wrapping_memmove` (kybd.c:1114, :1134),
      // `cs` included (ctlr.c:2934-2936, "the character set ... is considered
      // part of the characters here").
      const moved = s.cellAt(prev);
      s.setChar(a, moved.ebcdic, moved.ge === true);
      a = prev;
    }
    return true;
  }

  /** The address just past `field`'s last data cell -- the next field attribute. */
  private fieldEnd(field: Field): number {
    let a = field.start;
    for (let n = 0; n < field.length; n++) a = this.screen.inc(a);
    return a;
  }

  // ---- movement ----

  left(): void { this.screen.cursor = this.screen.dec(this.screen.cursor); }
  right(): void { this.screen.cursor = this.screen.inc(this.screen.cursor); }

  up(): void {
    const s = this.screen;
    s.cursor = (s.cursor - s.cols + s.size) % s.size;
  }

  down(): void {
    const s = this.screen;
    s.cursor = (s.cursor + s.cols) % s.size;
  }

  /**
   * First typable cell, or 0 if there is none.
   *
   * Delegates to the screen so the zero-length-field guard lives in one place:
   * a zero-length field's `start` IS the next field attribute, and parking the
   * cursor there corrupts the buffer on the next keystroke. x3270's
   * next_unprotected (ctlr.c:623-638) skips them for the same reason.
   */
  home(): void {
    this.screen.cursor = this.screen.firstUnprotectedStart() ?? 0;
  }

  /**
   * Next typable field. Wraps.
   *
   * x3270's Tab_action is `cursor_move(next_unprotected(cursor_addr))`
   * (Common/kybd.c:1932-1945), and next_unprotected (Common/ctlr.c:524-539)
   * tests the cell it STARTS on: from an unprotected field's own attribute
   * byte it enters THAT field. `fieldAt` on an attribute byte returns the
   * field that attribute starts, so the search below starts one cell earlier
   * there; inside a field it starts after the field's attribute, as before.
   * Overlay paste leaves the cursor on attribute bytes routinely.
   */
  tab(): void {
    const s = this.screen;
    const fields = s.typableFields();
    if (fields.length === 0) { s.cursor = 0; return; }
    const from = s.isFieldAttribute(s.cursor) ? s.cursor - 1 : (s.fieldAt(s.cursor)?.attrAddr ?? -1);
    const after = fields.find((f) => f.attrAddr > from);
    s.cursor = (after ?? fields[0]!).start;
  }

  /**
   * Start of the field we are in; if already there, the previous typable field.
   */
  backTab(): void {
    const s = this.screen;
    const fields = s.typableFields();
    if (fields.length === 0) { s.cursor = 0; return; }
    const current = s.fieldAt(s.cursor);
    // The fast path — "already inside a typable field, so go to its start" —
    // must require length > 0 as well as unprotected. A zero-length field's
    // `start` IS the next field's attribute byte, so without that check
    // backTab parks the cursor on an attribute and the next keystroke destroys
    // that field's boundary. x3270's BackTab_action guards the same way, with
    // `!ea_buf[nbaddr].fa` in its search loop (kybd.c:1976-1979).
    //
    // NOT from the field's own attribute byte: `fieldAt` returns the field that
    // attribute STARTS, which lies ahead of the cursor, so the fast path would
    // move it forward. BackTab_action starts at `cursor_addr - 1` (kybd.c:1968-1969)
    // and goes back to the previous field.
    if (current !== null && !current.protected && current.length > 0
        && s.cursor !== current.start && !s.isFieldAttribute(s.cursor)) {
      s.cursor = current.start;
      return;
    }
    const before = [...fields].reverse()
      .find((f) => f.attrAddr < (current?.attrAddr ?? s.size));
    s.cursor = (before ?? fields[fields.length - 1]!).start;
  }

  /** First unprotected cell at or after the start of the next line. */
  newline(): void {
    const s = this.screen;
    const nextLine = (Math.floor(s.cursor / s.cols) + 1) % s.rows * s.cols;
    let a = nextLine;
    for (let n = 0; n < s.size; n++) {
      if (!s.isFieldAttribute(a)) {
        const f = s.fieldAt(a);
        if (f === null || !f.protected) { s.cursor = a; return; }
      }
      a = s.inc(a);
    }
    s.cursor = nextLine;
  }

  moveCursor(addr: number): void {
    this.screen.cursor = ((addr % this.screen.size) + this.screen.size) % this.screen.size;
  }

  // ---- erasing ----

  /**
   * Null from the cursor to the end of the field -- or, on an unformatted
   * screen, to the end of the SCREEN (`EraseEOF_action`'s `else` arm,
   * kybd.c:3026-3039: `do { ...null...; INC_BA(baddr); } while (baddr !=
   * 0)`). That loop does NOT wrap past address 0 -- it nulls from the
   * cursor up to the last cell of the buffer and stops, touching address 0
   * only when the cursor started there. No field on an unformatted screen,
   * so no protection check and no MDT to set.
   */
  eraseEOF(): void {
    const s = this.screen;
    const f = s.fieldAt(s.cursor);
    // KEEPS each cell's GE mark while it nulls the character. x3270 nulls with
    // `ctlr_add(baddr, EBC_null, ctlr_mutable_cs() ? 0 : ea_buf[baddr].cs)`
    // (kybd.c:3031, :3037), and `ctlr_mutable_cs()` is true only in character
    // reply mode with a character-set attribute (ctlr.c:3336-3339), which this
    // codebase never enters. Read Modified skips a GE null and Read Buffer sends
    // it as `GE 00`, as x3270's do. The canvas draws it blank (drawlist.ts
    // glyphFor: x3270 draws a stipple there, a declared difference).
    const nullKeepingGe = (a: number): void => s.setChar(a, 0x00, s.cellAt(a).ge === true);
    if (f === null) {
      let a = s.cursor;
      do {
        nullKeepingGe(a);
        a = s.inc(a);
      } while (a !== 0);
      return;
    }
    if (f.protected) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return;
    }
    let a = s.cursor;
    while (!s.isFieldAttribute(a)) {
      nullKeepingGe(a);
      a = s.inc(a);
      if (a === s.cursor) break; // wrapped the whole buffer
    }
    s.setMDT(f.attrAddr);
  }

  /**
   * Clear every unprotected field, reset their MDT, home the cursor.
   *
   * eraseAllUnprotected already resets MDT on the unprotected fields it clears
   * (manual 3-8), which is the Erase Input rule — unlike WCC reset-MDT, which is
   * unconditional. Do not reach for clearAllMDT here.
   */
  eraseInput(): void {
    this.screen.eraseAllUnprotected();
    this.home();
  }

  /**
   * CHANGED (Task 6, spec section C): `backspace` is x3270's `Erase`
   * (`Erase_action` -> `do_erase`, kybd.c:2317-2346), not a null-in-place --
   * it moves the cursor left one and DELETES there, closing up the rest of
   * the field (or the screen, unformatted) rather than leaving a gap.
   *
   * `do_erase`'s OWN "protected" check is `if (faddr == baddr ||
   * FA_IS_PROTECTED(ea_buf[baddr].fa)) { operator_error(...); }` -- WITHOUT
   * a `return`, so x3270 falls through regardless. Read closely (per the
   * task's own instruction to check what x3270 does next, since this is not
   * simply a no-op): `ea_buf[baddr].fa` is the CURSOR'S OWN cell, which
   * `find_field_attribute` (ctlr.c:435-446) makes nonzero ONLY when `baddr`
   * itself IS an attribute byte -- and `faddr == baddr` is exactly that same
   * condition. So for an ORDINARY data cell, including one inside a
   * protected field, this test is FALSE and `operator_error` does not fire
   * here at all; every OTHER erase key (`do_delete`, `EraseEOF_action`, ...)
   * tests `FA_IS_PROTECTED(get_field_attribute(baddr))` -- the GOVERNING
   * field -- not the cursor's own cell, so `do_erase` alone has this
   * asymmetry. No Keyboard method here ever parks the cursor on an attribute
   * byte, so the branch cannot arise in our model and is not reproduced.
   * (No DBCS here either: `do_erase`'s SO/SI handling is skipped, we carry
   * no such state.)
   *
   * The NEXT line, `if (baddr && faddr == baddr - 1) return;`, is what
   * actually governs: at a field's OWN FIRST data cell -- protected or not
   * -- Erase is a complete no-op (no move, no delete, no alarm). Everywhere
   * else, `do_left()` runs unconditionally and `do_delete()` then runs AT
   * THE NEW position -- which is where a protected field actually raises
   * X Protected, via `do_delete`'s correct (governing-field) check. So Erase
   * in a protected field, away from its first cell, DOES move the cursor
   * left by one before it errors, leaving no cell changed.
   *
   * Composing this from a plain cursor-left plus `deleteChar` reproduces
   * exactly that sequence -- INCLUDING the unformatted case, where there is
   * no field and so no first-cell guard: `do_left` is unconditional there.
   */
  backspace(): void {
    const s = this.screen;
    const baddr = s.cursor;
    const f = s.fieldAt(baddr);
    if (f !== null && baddr === f.start && baddr !== 0) return; // field's own first cell: no-op
    s.cursor = s.dec(baddr);
    this.deleteChar();
  }

  /**
   * Delete under the cursor, shifting the remainder of the field left -- or,
   * on an unformatted screen, the remainder of the SCREEN (`do_delete`'s
   * `!formatted` arm, kybd.c:2168-2200: `end_baddr = (ROWS*COLS)-1`, a FIXED
   * address, not one derived by wrapping from the cursor). No field there,
   * so no protection check and no MDT to set (`mdt_set` would resolve a
   * governing attribute that does not exist).
   */
  deleteChar(): void {
    const s = this.screen;
    const f = s.fieldAt(s.cursor);
    if (f === null) {
      const end = s.size - 1;
      let a = s.cursor;
      while (a !== end) {
        const next = s.inc(a);
        this.moveCell(next, a);
        a = next;
      }
      s.setChar(end, 0x00);
      return;
    }
    if (f.protected) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return;
    }
    let a = s.cursor;
    while (true) {
      const next = s.inc(a);
      if (s.isFieldAttribute(next) || next === f.attrAddr) {
        s.setChar(a, 0x00);
        break;
      }
      this.moveCell(next, a);
      a = next;
    }
    s.setMDT(f.attrAddr);
  }

  /**
   * Copy one cell's character to another, GE mark included: `do_delete` shifts
   * whole `struct ea` entries with `ctlr_bcopy` (kybd.c:2230-2236), `cs` and all.
   * It passes `move_ea` = 0, but `ctlr_bcopy` ignores that and `memmove`s the
   * whole struct (ctlr.c:2942-2945, `XXX: What about move_ea?` :2957).
   * The null it then writes at the end takes no mark (`ctlr_add(..., EBC_null, 0)`,
   * kybd.c:2241), which is the plain `setChar(end, 0x00)` its callers write.
   */
  private moveCell(from: number, to: number): void {
    const c = this.screen.cellAt(from);
    this.screen.setChar(to, c.ebcdic, c.ge === true);
  }

  reset(): void {
    this.oia.reset();
  }

  setInsertMode(on: boolean): void {
    this.insertMode = on;
    this.oia.insertMode = on;
  }
}
