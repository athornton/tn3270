import { WCC, FA, Order, XA, XA_3270, MODEL_3, MODEL_4, MODEL_5 } from '../constants.js';
import type { Screen } from '../screen.js';
import type { ParsedRecord, Token, CommandName } from './parse.js';
import { isQueryRequest, queryListRequest } from './sf.js';
import type { QueryRequest } from '../queryreply.js';

/**
 * The running character-attribute state an SA order maintains.
 *
 * A MAP BY TYPE, not a single value, because the manual requires a composite:
 * "The set of type-value pairs applied during character processing is a
 * composite, by attribute type, of the last value specified in previously
 * encountered SA orders" (p. 4-7, pages.txt:2995-2996). One value would make an
 * SA color silently clear a preceding SA highlighting.
 *
 * Lives for one write command and is discarded: "Another write type command is
 * sent" returns the set to defaults (p. 4-6, pages.txt:2978), which x3270 does by
 * zeroing default_fg/bg/gr at the top of write processing (ctlr.c:1414-1416).
 * Declared inside `execute` for exactly that reason — module scope would leak it
 * between records, which is reset trigger 2 silently not happening.
 *
 * The Clear key — the manual's third trigger (pages.txt:2979) — resets it
 * through Screen.clear() instead, because Clear originates locally rather than in
 * a datastream, so there is no SaState alive to reset when it happens. The fourth
 * trigger is a power switch.
 *
 * A MEMBER'S ABSENCE IS LOAD-BEARING, and is not the same as a zero: absent means
 * "this type is at its default, write nothing", where 0x00 under FOREGROUND is
 * `XAC_DEFAULT`, a value the host legitimately set. `delete` rather than `= 0` in
 * the reset paths below for that reason.
 */
interface SaState {
  fg?: number;
  bg?: number;
  gr?: number;
}

/**
 * Every attribute type back to its default.
 *
 * `delete`, not `= 0`: absence means "unspecified", where 0x00 is a value the host
 * can legitimately set. See the note on SaState.
 *
 * ONE CALLER, the SA X'00' handler. An earlier version of this comment also
 * claimed "the plain-SF reset", which was true when written and is now wrong: the
 * SF case deliberately leaves the running state alone (see the long note in the
 * `'sf'` arm), because clearing character state on a field event conflates the two
 * scopes. Left as a named function rather than inlined because the manual treats
 * "all attribute types to their defaults" as one operation.
 */
function resetSa(sa: SaState): void {
  delete sa.fg;
  delete sa.bg;
  delete sa.gr;
}

/**
 * What each SA attribute type does to the running state.
 *
 * A TABLE RATHER THAN A SWITCH because two callers need the same answer and they
 * MUST NOT DRIFT: the `'deferred'` case decides what to apply, and the token loop
 * decides what to count in `setAttributeIgnored`. With the membership test written
 * out separately, adding a fifth type to one and forgetting the other would make
 * that counter report applied work as dropped — the exact silent lie its contract
 * exists to rule out. Here `saTypeImplemented` is *derived* from this table, so
 * adding an entry updates both callers at once and forgetting is not possible.
 *
 * Same motive as the `_never` guard in the token loop: make the failure a
 * structural impossibility rather than something a reviewer has to notice.
 *
 * KEYED BY `XA`'s OWN VALUES, not by `number`: under a `Record<number, ...>` a
 * typo'd `0x99` entry would typecheck silently and quietly become "implemented".
 * `Partial` because not every `XA` member has a handler — `XA.CHARSET` deliberately
 * does not.
 *
 * The cost of that tightening is that a wire byte, being a plain `number`, can no
 * longer index this directly; `saHandler` below owns the one widening cast, so the
 * table stays closed to typos while lookups stay honest.
 */
type SaHandler = (sa: SaState, value: number) => void;
const SA_HANDLERS: Readonly<Partial<Record<(typeof XA)[keyof typeof XA], SaHandler>>> = {
  // "All character attributes reset all character attribute types that are
  // specifiable in the SA order to their default value. Attribute types affected
  // are color, highlighting, and character set" (p. 4-18, pages.txt:3449-3456) —
  // so ALL types, not one. Twelve of these are in the committed TK5 fixture, so
  // this path is live. Character set is among the types reset and we store none,
  // so there is nothing to drop for it. x3270 zeroes all five of its defaults in
  // its XA_ALL arm (ctlr.c:1915-1921).
  //
  // The value is ignored deliberately: "The only valid value setting is X'00'; all
  // others are reserved" (pages.txt:3452). x3270 does not look at it either.
  [XA.RESET]: (sa) => { resetSa(sa); },
  // These three store the VALUE the host sent, INCLUDING 0x00 — which under them
  // is XAC_DEFAULT/XAH.DEFAULT, "device default", a legitimate setting and NOT a
  // reset. See the TYPE-vs-VALUE warning in constants.ts.
  [XA.FOREGROUND]: (sa, value) => { sa.fg = value; },
  [XA.BACKGROUND]: (sa, value) => { sa.bg = value; },
  [XA.HIGHLIGHTING]: (sa, value) => { sa.gr = value; },
};

/**
 * The handler for a wire attribute-type byte, or undefined if we drop that type.
 *
 * THE ONE PLACE the table is indexed, so the one place the unavoidable widening
 * lives. `SA_HANDLERS` is keyed by `XA`'s literal union to stop a typo'd entry
 * typechecking (see its note), but a byte off the wire is a plain `number`, so
 * some cast is required to look one up. Confining it here keeps it auditable and
 * keeps both callers below honest — neither can reach the table directly.
 */
function saHandler(type: number): SaHandler | undefined {
  return (SA_HANDLERS as Readonly<Record<number, SaHandler | undefined>>)[type];
}

/**
 * Does the SA order apply this attribute type, or drop it?
 *
 * Derived from `SA_HANDLERS` so it cannot disagree with what is actually applied.
 * `XA.CHARSET` (Programmed Symbol Sets; not yet implemented, planned -- README
 * *Staging*) and anything unrecognized are false, and stay counted by
 * `setAttributeIgnored`.
 *
 * Presence of a handler, not `Object.hasOwn`, now that the lookup is centralized:
 * one accessor, so "is it implemented" and "what does it do" cannot answer from
 * different places. An explicitly-undefined entry would count as unimplemented,
 * which is also what applying it would do — the two still agree.
 */
function saTypeImplemented(type: number): boolean {
  return saHandler(type) !== undefined;
}

/**
 * Apply a parsed record to a screen.
 *
 * Throws ExecuteError for conditions the hardware treats as a program check
 * (an address beyond the buffer, for instance). The session catches it, shows
 * X PROG in the OIA, and keeps the connection up.
 */

export class ExecuteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExecuteError';
  }
}

export interface ExecuteResult {
  /** The host asked us to send something back. */
  readRequest?: Extract<CommandName, 'ReadBuffer' | 'ReadModified' | 'ReadModifiedAll'>;
  /**
   * The host asked what this terminal can do, and we should answer.
   *
   * Carries WHICH request it was, not just that one happened: a plain Query and
   * the three Query List versions produce different sets of units, and the
   * session cannot tell them apart from a bare flag. This replaced the string
   * literal 'queryReply' when Query List landed.
   *
   * The DECISION of which units to send is not made here — it belongs with the
   * capability list in queryreply.ts, which owns the Table 6-1 rules. This field
   * carries the request; selectCapabilities interprets it.
   */
  sfReply?: QueryRequest;
  /**
   * DFT file-transfer payloads from this record, in arrival order. Surfaced as a
   * REQUEST for the session to answer, exactly as `sfReply` is — `execute` stays
   * pure and does no I/O.
   *
   * An ARRAY because one `WriteStructuredField` may carry several fields, and
   * taking only the first would lose data silently: a truncated file with nothing
   * in the log.
   */
  transferData?: Uint8Array[];
  /** WCC bit 6: unlock the keyboard. */
  keyboardRestore: boolean;
  /**
   * This command releases the enter-inhibit condition raised by a Query.
   *
   * Distinct from keyboardRestore, and deliberately so. keyboardRestore is the
   * host asking, via WCC bit 6, to unlock EVERYTHING; this is the far narrower
   * "a write happened, so the screen the Query froze is no longer frozen", and
   * it holds whether or not the WCC sets that bit. The session applies each
   * separately.
   *
   * True for exactly four commands, which are exactly the four x3270 clears
   * KL_ENTER_INHIBIT on:
   *
   *   - Erase/Write and Erase/Write Alternate, via ctlr_erase's opening
   *     `kybd_inhibit(false);` (Common/ctlr.c:546-550); process_ds routes both
   *     there, `case CMD_EWA: ... ctlr_erase(true);` and `case CMD_EW: ...
   *     ctlr_erase(false);` (ctlr.c:615-625).
   *   - Erase All Unprotected, via ctlr_erase_all_unprotected (ctlr.c:1303-1309).
   *   - Write, via ctlr_write (ctlr.c:1406). Note this one covers all three
   *     write commands, since process_ds calls ctlr_write after ctlr_erase for
   *     EW and EWA too — hence EW/EWA clear it twice in x3270, harmlessly.
   *
   * And false for everything else, which is what makes the inhibit outlast a
   * read: process_ds sends CMD_RB/RM/RMA to ctlr_read_buffer/ctlr_read_modified,
   * CMD_WSF to write_structured_field, and CMD_NOP to a trace line and nothing
   * else (ctlr.c:632-657) — none of the three clearing functions among them.
   */
  releasesEnterInhibit: boolean;
  /** WCC bit 5: sound the alarm. */
  alarm: boolean;
  /** WCC bit 4 asked for a local copy and we have no printer. */
  printerUnavailable: boolean;
  /**
   * The screen changed geometry, so a renderer must re-place everything rather
   * than diff against a buffer of the wrong shape. False for a whole session on
   * a model 2, where the default and alternate sizes are equal.
   */
  resized: boolean;
  /** How many structured fields we skipped, for the trace. */
  structuredFieldsIgnored: number;
  /**
   * SA orders parsed and dropped — the ones whose attribute TYPE we do not
   * implement, which is `XA.CHARSET` and anything unrecognized.
   *
   * NOT a count of SA orders seen. Color, background, highlighting and the
   * X'00' reset are applied now, and counting those would break what this field
   * is for: a zero must keep meaning "we never saw one we had to throw away"
   * rather than "we stopped looking". The session reports it as dropped work
   * (`Session.handleRecord`'s `ignored orders:` trace line), so an applied order
   * appearing here would be a false
   * report of a gap.
   *
   * Per-record, and nothing sums these across a session: the live run measures
   * SA and MF by grepping the trace for `deferred(0x28` / `deferred(0x2c`
   * (parse.ts describeRecord emits them), which is what aggregates.
   */
  setAttributeIgnored: number;
  /**
   * MF orders parsed and dropped.
   *
   * A NONZERO VALUE HERE IS A FOLD-INTO-2B SIGNAL: MF modifies an existing
   * field's attributes, so ignoring one can leave a field's protection stale
   * and the operator unable to type where they should. See the stage 2a spec.
   * Measured via the trace grep, as for setAttributeIgnored above.
   */
  modifyFieldIgnored: number;
  /** Set when a recoverable protocol fault occurred. */
  programCheck?: string;
}

export function execute(screen: Screen, record: ParsedRecord): ExecuteResult {
  const result: ExecuteResult = {
    keyboardRestore: false,
    releasesEnterInhibit: false,
    alarm: false,
    printerUnavailable: false,
    resized: false,
    structuredFieldsIgnored: 0,
    setAttributeIgnored: 0,
    modifyFieldIgnored: 0,
  };

  switch (record.command) {
    case 'NoOp':
      return result;

    case 'ReadBuffer':
    case 'ReadModified':
    case 'ReadModifiedAll':
      result.readRequest = record.command;
      return result;

    case 'EraseAllUnprotected':
      // Screen.eraseAllUnprotected handles the unformatted case by clearing the
      // whole buffer (x3270 Common/ctlr.c:1347 `else ctlr_clear(true)`), since an
      // unformatted buffer is entirely unprotected.
      screen.eraseAllUnprotected();
      // EAU also unlocks the keyboard and homes the cursor. Use the screen's
      // own helper, which skips zero-length fields the way x3270's
      // next_unprotected does (ctlr.c:623-638) — a zero-length field's `start`
      // is another field attribute, and parking the cursor there corrupts the
      // buffer on the next keystroke.
      screen.cursor = screen.firstUnprotectedStart() ?? 0;
      result.keyboardRestore = true;
      // Redundant against keyboardRestore just above, which already unlocks
      // everything — set anyway so the flag means "this command releases the
      // inhibit" for all four commands uniformly, rather than "…except where
      // some other flag happens to cover it". x3270 is equally redundant here:
      // ctlr_erase_all_unprotected calls kybd_inhibit(false) at its top
      // (ctlr.c:1309) and do_reset(false) at its bottom (ctlr.c:1350), and the
      // latter clears the same bit again (kybd.c:2062).
      result.releasesEnterInhibit = true;
      return result;

    case 'WriteStructuredField':
      for (const t of record.tokens) {
        if (t.kind !== 'structuredField') continue;
        // Two predicates, not one, and both check the PID. isQueryRequest is a
        // plain Query (TYPE=0x02); queryListRequest is a Query List (0x03) and
        // hands back its REQTYP and QCODE list. They are kept separate because
        // the replies differ — see the note on isQueryRequest in stream/sf.ts.
        //
        // The subsetting rules span p. 6-19 AND p. 6-20, not p. 6-19 alone.
        // p. 6-19 introduces the selector — "an additional parameter, REQTYP
        // (Request Type), bits 0-1 of byte 5 and, / optionally, a list of
        // QCODES starting at byte 6" (pages.txt:8508-8509) — and the rules for
        // each of its three values are the table on p. 6-20. Those rules are
        // implemented in queryreply.ts selectCapabilities, which is where the
        // capability list they filter lives; this case only classifies.
        //
        // WHY THIS MATTERS FOR VM: VM/370's MECAFF IND$FILE asks with a Query
        // List, not a Query, and waits for a reply. While this branch counted
        // 0x03 as ignored, file transfer on VM/CMS hung forever. MVS/TSO sends a
        // plain Query and was unaffected.
        const list = queryListRequest(t.field);
        if (isQueryRequest(t.field)) {
          result.sfReply = { kind: 'query' };
        } else if (list !== undefined) {
          result.sfReply = { kind: 'queryList', reqtyp: list.reqtyp, qcodes: list.qcodes };
        } else if (t.field.kind === 'transferData') {
          // Before the fallback, so a DFT frame is NOT counted in
          // structuredFieldsIgnored: it is answered, not ignored, and a counter
          // that said otherwise would misreport a working transfer in the trace.
          (result.transferData ??= []).push(t.field.payload);
        } else {
          // Everything else: a read against a real partition (non-0xFF PID on a
          // query, which x3270 rejects at sf.c:230-251), a TYPE we do not
          // implement, or an SFID we do not implement. Counted and traced rather
          // than answered — an unanswered request is honest; a guessed answer is
          // not.
          //
          // Counted rather than program-checked, which is where we knowingly
          // diverge from x3270: it returns PDS_BAD_CMD for a bad PID, and under
          // TN3270E that becomes a negative response (telnet.c:3432-3436). We
          // negotiate no TN3270E yet, so there is nowhere to send one, and
          // dropping the session over a field we can simply ignore would be
          // worse behavior than the trace line. Revisit with stage 2b.
          result.structuredFieldsIgnored++;
        }
      }
      return result;

    // EW and EWA are THE screen-size switch, and nothing to do with TN3270E --
    // x3270 does it at `ctlr.c:558-561`, `newROWS = altROWS` against
    // `newROWS = defROWS`, with no reference to the telnet option. On a model 2
    // the two sizes are equal, so both still clear the same buffer and `resized`
    // stays false for the whole session.
    case 'EraseWrite':
      // Record BEFORE switching size, not after: ctlr_erase calls
      // ctlr_clear(true) (Common/ctlr.c:552) BEFORE it switches ROWS/COLS.
      // Clearing after the resize, as an earlier version of this code did,
      // let a size-changing EW/EWA lose data unrecorded -- useDefaultSize /
      // useAlternateSize reallocate a freshly zeroed buffer when the size
      // actually changes, so hasData() would already be false by the time
      // clear(true) ran, and onLoss would never fire. This clear and the
      // Write that follows it never both emit for the SAME data -- not
      // because the clear runs before the write is primed, but because the
      // write's own data lands on cells THIS clear just blanked, so
      // checkLoss's IsBlank(oc) reads true for every one of them.
      screen.clear(true);
      result.resized = screen.useDefaultSize();
      result.releasesEnterInhibit = true;
      break;

    case 'EraseWriteAlternate':
      screen.clear(true);
      result.resized = screen.useAlternateSize();
      result.releasesEnterInhibit = true;
      break;

    case 'Write':
      result.releasesEnterInhibit = true;
      break;
  }

  // Only Write, Erase/Write and Erase/Write Alternate reach here — every
  // other command returned above. That is exactly x3270's set of
  // ctlr_write callers (process_ds's CMD_W/CMD_EW/CMD_EWA).
  const wcc = record.wcc ?? 0;
  // WCC reset-MDT is UNCONDITIONAL: manual Table 3-2 bit 7 says "all MDT bits in
  // the device's existing character buffer are reset", and x3270's handler
  // (ctlr.c:1439-1451) calls mdt_clear on every field attribute with no
  // protection check. This matters because ctlr_read_modified filters on
  // FA_IS_MODIFIED alone (ctlr.c:822) — a protected field carrying MODIFY would
  // otherwise leak its data to the host. Erase Input is the unprotected-only
  // one; see Screen.clearUnprotectedMDT.
  if (wcc & WCC.RESET_MDT) screen.clearAllMDT();
  if (wcc & WCC.KEYBOARD_RESTORE) result.keyboardRestore = true;
  if (wcc & WCC.SOUND_ALARM) result.alarm = true;
  if (wcc & WCC.START_PRINTER) result.printerUnavailable = true;

  let addr = 0;
  /** True when the previous token wrote something — PT nulls only then. */
  let wroteSinceOrder = false;
  // Fresh per write command, and deliberately not per session; see SaState.
  // This declaration IS reset trigger 2.
  const sa: SaState = {};

  // ctlr_write primes at its very top, before even WCC processing
  // (`trace_primed = true;`, Common/ctlr.c:1419) and unprimes at its very end
  // (:2187) — reproduced here as the bracketing of the token loop below.
  // Primed immediately before the try, with nothing else in between, and
  // unprimed only in the `finally`: x3270 reaches `trace_primed = false;`
  // even after an aborted write — every ABORT_WRITE breaks out of the token
  // switch, not out of the function, and falls through to the same
  // unconditional epilogue a clean write takes. A ParsedRecord here can
  // instead make applyToken throw ExecuteError (requireOnScreen, an SBA/RA/EUA
  // past the buffer end) and unwind out of this function entirely; without the
  // finally, `screen.primed` would stay true across that throw, and the NEXT
  // thing to call `setChar` — not necessarily another host write, possibly a
  // local keystroke `Keyboard` applies afterward — would be wrongly treated as
  // still inside a primed host write.
  screen.primed = true;
  try {
    for (const token of record.tokens) {
      // Tally the orders we drop, here rather than in applyToken because
      // applyToken has no access to the result.
      //
      // The commands that return before this loop cannot deliver a deferred token
      // that matters: WSF parses to structuredField tokens only, and NoOp, EAU and
      // Read Buffer/Read Modified/Read Modified All carry no data field at all
      // (NOP is "sent with no WCC or data", pages.txt:1730; EAU's format at
      // pages.txt:1951-1958 has no data field), so an SA or MF riding along in one
      // is a malformed record the real hardware would never see. Deferred tokens
      // on those six paths therefore go uncounted, and that is the whole of the
      // gap — verified by walking every case in the switch above.
      // An exhaustive switch, not an if/else chain: 8017c49 narrowed
      // deferred.order to SA|MF, so the never guard turns "a third deferred order
      // was added and nothing counts it" into a compile error. Without it such an
      // order would be silently uncounted, and a zero here would then mean "we
      // never saw one" when it actually meant "we never looked" — the precise
      // failure these counters exist to rule out.
      if (token.kind === 'deferred') {
        switch (token.order) {
          case Order.SA:
            // ONLY the types still dropped, now that four of them are applied
            // below. Counting an implemented type would make a nonzero here mean
            // "some SA arrived" rather than "an SA was thrown away", and the
            // session's `ignored orders:` trace line reports it as the latter.
            // The predicate is shared with the case that does the applying, so the
            // two cannot drift; see saTypeImplemented.
            if (!saTypeImplemented(token.data[0]!)) result.setAttributeIgnored++;
            break;
          case Order.MF: result.modifyFieldIgnored++; break;
          default: { const _never: never = token.order; void _never; }
        }
      }
      addr = applyToken(screen, token, addr, () => { wroteSinceOrder = true; }, wroteSinceOrder, sa);
      if (token.kind !== 'data' && token.kind !== 'ge' && token.kind !== 'ra') {
        wroteSinceOrder = false;
      }
    }
  } finally {
    screen.primed = false;
  }

  return result;
}

/**
 * Stamp the running SA state onto a cell just written.
 *
 * Called after `setChar`, never before: `setChar` deliberately leaves extended
 * attributes alone (see its comment) precisely so this can run second.
 *
 * CLEARS FIRST, and that is not redundant. "Character attributes are associated
 * with a character and not with the character's position in the buffer. Thus,
 * whenever a character is overwritten by a new character (or cleared or erased),
 * the old character attribute is overwritten by the character attribute of the
 * new character" (p. 4-16, pages.txt:3388-3391). `Screen.setExtended` MERGES, to
 * serve the composite rule, so merging the state alone would leave a previous
 * record's color on a cell this record has just overwritten. x3270 has no such
 * hazard because it stamps all three unconditionally (ctlr.c:2141-2143) through
 * `ctlr_add_fg`, whose `ea_buf[baddr].fg = color` assigns rather than merges
 * (ctlr.c:2852-2867) — so the clear here is what makes this an assignment,
 * matching x3270 exactly.
 *
 * Note the consequence: this must NOT short-circuit when the state is empty. An
 * empty state means "default", and stamping a default over a stale attribute is
 * the whole point.
 */
function applySa(screen: Screen, addr: number, sa: SaState): void {
  screen.clearExtended(addr);
  screen.setExtended(addr, sa);
}

function applyToken(
  screen: Screen,
  token: Token,
  addr: number,
  markWrote: () => void,
  wroteSinceOrder: boolean,
  sa: SaState,
): number {
  switch (token.kind) {
    case 'sba':
      requireOnScreen(screen, token.address, 'SBA');
      return token.address;

    case 'sf':
      // "If the display receives an SF order, it sets the associated extended
      // field attribute to its default value" (p. 4-4, pages.txt:2869-2870). That
      // is entirely a FIELD-level rule, and setFieldAttribute already satisfies it
      // by clearing this cell's extended attributes (screen.ts, Task 3).
      //
      // AND THE RUNNING SA STATE IS DELIBERATELY LEFT ALONE. An earlier version
      // called resetSa here, reading "sets the extended field attribute to its
      // default" as also clearing character state. It does not, and the two must
      // not be conflated — the same field-scope/character-scope error as the SFE
      // seeding removed below, in the opposite direction: there a field attribute
      // was given a character lifetime, here a field event was destroying
      // character state.
      //
      // The manual lists exactly four things that reset the SA set, and SF is not
      // among them: "A new SA order changes it. / Another write type command is
      // sent. / The Clear key is pressed. / Power at the display is switched off"
      // (p. 4-6, pages.txt:2977-2980), followed by "These four actions all return
      // the established set ... to their default value" (:2981-2982) — "these
      // four", so the list is closed. SA state applies to "subsequently
      // interpreted characters in the data stream" (:2969-2971), and an SF does not
      // stop them being subsequent.
      //
      // x3270 agrees exactly: its ORDER_SF zeroes the FA CELL's color
      // (START_FIELD at ctlr.c:1394-1398, plus :1486-1487) and never touches
      // default_fg/default_bg/default_gr, whose only assignments are write-command
      // reset (:1414-1416) and the SA order itself (:1905, :1917).
      screen.setFieldAttribute(addr, token.attr);
      return screen.inc(addr);

    case 'ic':
      screen.cursor = addr;
      return addr;

    case 'data': {
      let a = addr;
      for (const b of token.bytes) {
        screen.setChar(a, b);
        applySa(screen, a, sa);
        a = screen.inc(a);
      }
      markWrote();
      return a;
    }

    case 'ge':
      // A graphic-escaped character is the byte plus the cell's GE mark, which
      // is how x3270 stores it: `ctlr_add(buffer_addr, *cp, CS_GE)`
      // (Common/ctlr.c:1738). The mark is what draws it from the font's page 1
      // and decodes it as APL text; see `Cell.ge`. (Programmed Symbol Sets,
      // when they land, are a different thing: a loaded set, `{kind:'ps',...}`.)
      screen.setChar(addr, token.ebcdic, true);
      // A GE character carries the running attributes like any other character;
      // x3270 stamps default_fg/bg/gr on it identically (ctlr.c:1739-1741).
      applySa(screen, addr, sa);
      markWrote();
      return screen.inc(addr);

    case 'ra': {
      requireOnScreen(screen, token.stop, 'RA');
      // do-while: stop === addr fills the whole buffer, matching x3270.
      // A GE fill marks every filled cell, as x3270's
      // `if (ra_ge) ctlr_add(buffer_addr, add_c1, CS_GE)` does inside its own
      // loop (Common/ctlr.c:1661-1662); a plain fill clears the mark (:1666).
      let a = addr;
      do {
        screen.setChar(a, token.fill, token.ge);
        // RA-filled positions are "subsequently interpreted characters" and take
        // the running attributes; x3270 stamps them per fill iteration inside its
        // own do-while (ctlr.c:1669-1671).
        applySa(screen, a, sa);
        a = screen.inc(a);
      } while (a !== token.stop);
      markWrote();
      return a;
    }

    case 'eua': {
      requireOnScreen(screen, token.stop, 'EUA');
      // Carry the governing attribute forward instead of calling fieldAt per
      // cell: fieldAt is O(size), so a per-cell call over a full buffer is
      // ~3.7M operations. x3270 does the same by tracking current_fa and
      // updating it when it encounters an attribute (ctlr.c:1809-1816).
      let a = addr;
      let protectedHere = screen.fieldAt(a)?.protected ?? false;
      do {
        const attr = screen.attributeAt(a);
        if (attr !== null) {
          // A field attribute: never erased, and it changes what follows.
          protectedHere = (attr & FA.PROTECT) !== 0;
        } else if (!protectedHere) {
          screen.setChar(a, 0x00);
          // NOT applySa: EUA nulls rather than writes, so it must not stamp the
          // running state — it clears instead. "Field attributes and extended
          // field attributes are not affected by EUA. Character attributes for
          // every character changed to nulls are reset to their defaults" (p.
          // 4-11, pages.txt:3165-3166). Needed as its own call because setChar
          // deliberately leaves extended attributes alone; without it a nulled
          // cell keeps the color of the character that used to be there.
          screen.clearExtended(a);
        }
        a = screen.inc(a);
      } while (a !== token.stop);
      return a;
    }

    case 'pt': {
      // Advance to the first data cell of the next unprotected field. If the
      // previous token wrote data, null what we skip over.
      let a = addr;
      for (let n = 0; n < screen.size; n++) {
        if (screen.isFieldAttribute(a)) {
          const attr = screen.attributeAt(a)!;
          const isUnprotected = (attr & FA.PROTECT) === 0;
          if (isUnprotected) return screen.inc(a);
        } else if (wroteSinceOrder) {
          screen.setChar(a, 0x00);
          // Same rule as EUA above, and stated for PT explicitly: "The PT order
          // resets the character attribute to its default value for each
          // character set to nulls" (p. 4-9, pages.txt:3090-3091). x3270 zeroes
          // fg, bg and gr beside the null (ctlr.c:1555-1560). Guarded by
          // wroteSinceOrder along with the null itself, because a PT that
          // "immediately follows a command, order, or order sequence" leaves the
          // buffer unmodified (pages.txt:3088-3089) — and an attribute is buffer
          // content.
          screen.clearExtended(a);
        }
        a = screen.inc(a);
      }
      return 0; // unformatted: PT homes
    }

    case 'sfe': {
      // SFE DEFINES A FIELD. The 0xC0 pair carries the basic field attribute; the
      // color and highlighting pairs become the field's EXTENDED FIELD ATTRIBUTE,
      // stored on the attribute cell, and also seed the running SA state — see the
      // two uses at the bottom of this case. 0x43 character set is still dropped —
      // Programmed Symbol Sets are not yet implemented, planned (README *Staging*)
      // — other unrecognized character sets are simply out of scope.
      //
      // A missing 0xC0 pair does NOT mean "no field": p. 4-5 says unspecified
      // attribute types take their defaults, so the field exists with attribute
      // 0x00 (unprotected, unintensified, MDT clear). Skipping it would lose
      // the field, which is the failure SFE is implemented to prevent. x3270
      // does exactly this, ctlr.c:1883-1885: `if (!any_fa) { START_FIELD(0); }`
      // — note 0, not FA.PRINTABLE, even though a real host's plain unprotected
      // field arrives as 0xC0.
      //
      // findLast, not find: p. 4-5 (pages.txt:2899-2901, OCR intact) says "All
      // attribute types and values are checked for validity. If the same
      // attribute / type-value pair appears more than once, the last
      // specification for a repeated / attribute type takes effect." x3270 gets
      // this for free by calling START_FIELD on every 0xC0 it walks past
      // (ctlr.c:1838-1842), so its last one is the one left in the buffer.
      const basic = token.pairs.findLast((p) => p.type === XA_3270);
      screen.setFieldAttribute(addr, basic?.value ?? 0x00);

      // Collect the extended pairs. In pair order, assigning as it goes, so a
      // repeat resolves to the last one: "All attribute types and values are
      // checked for validity. If the same attribute type-value pair appears more
      // than once, the last specification for a repeated attribute type takes
      // effect" (p. 4-5, pages.txt:2899-2901). Same rule as findLast above, by a
      // different means — findLast is needed there because setFieldAttribute is
      // called once.
      //
      // XA.RESET is deliberately NOT handled: "The attribute type X'00' can
      // appear only in the SA order" (p. 4-18, pages.txt:3456), so in an SFE it is
      // not a reset but an invalid type, and invalid types "are rejected"
      // (pages.txt:2897-2898) — i.e. ignored, leaving the other pairs to stand.
      // x3270 agrees: its SFE arm for XA_ALL traces the pair and advances past it
      // without touching efa_fg/bg/gr (ctlr.c:1869-1871), where its SA arm for the
      // same type zeroes all five defaults (ctlr.c:1915-1921). An earlier draft
      // treated it as a reset here, which would have let a trailing X'00' silently
      // discard a color the host did set.
      const efa: SaState = {};
      for (const p of token.pairs) {
        if (p.type === XA.FOREGROUND) efa.fg = p.value;
        else if (p.type === XA.BACKGROUND) efa.bg = p.value;
        else if (p.type === XA.HIGHLIGHTING) efa.gr = p.value;
      }

      // Store them on the FIELD ATTRIBUTE CELL, which is where the EXTENDED FIELD
      // ATTRIBUTE lives, and which is the ONLY place SFE writes them. This is the
      // level a character attribute falls back to: "If there are field attributes
      // in the character buffer and if a character attribute specifies default for
      // any character property (color, highlighting, or character set), the
      // character is displayed using the value of that property established for the
      // field in the extended field attribute. Otherwise, the character attribute
      // overrides the field attribute" (p. 4-16, pages.txt:3383-3387).
      //
      // THE FIELD'S COLOR LIVES HERE AND NOWHERE ELSE, so this is what makes it
      // survive at all. A later record that overwrites one character mid-field,
      // with no SFE and no SA, correctly clears that character's own attribute
      // (pages.txt:3388-3391) and must have something to fall back on — otherwise
      // one colorless cell sits between colored neighbors, inside a field the
      // host still defines as colored.
      //
      // The FA cell is exactly where x3270 puts them, immediately after its pair
      // loop: `ctlr_add_fg(buffer_addr, efa_fg)` and siblings at ctlr.c:1886-1889,
      // with buffer_addr still on the attribute position (it increments at :1891).
      // Its renderer reads them straight back off that cell — `if (xea[i].fg)
      // fa_fg = xea[i].fg & 0x0f; else fa_fg = color_from_fa(fa)`
      // (fprint_screen.c:581-585), then falls back to it per character at :754-758.
      //
      // Safe to write unconditionally: setFieldAttribute above has just cleared
      // this cell (pages.txt:2869-2870), so an empty `efa` leaves it clean rather
      // than inheriting the previous field's color. CONSUMING this fallback is
      // Task 5's job in render.ts; storing it is this task's.
      screen.setExtended(addr, efa);

      // AND DELIBERATELY NOTHING ELSE — in particular, SFE does NOT seed the
      // running SA state, and must not.
      //
      // THE TWO ATTRIBUTES HAVE DIFFERENT SCOPES, and the running state carries
      // only one of them. SA is character-scoped and follows the buffer address:
      // it applies to "subsequently interpreted characters in the data stream"
      // (p. 4-6, pages.txt:2969-2971), wherever those land. An extended FIELD
      // attribute is field-scoped: it belongs to the field, and reaches a character
      // only through the fallback above. Seeding a field-scoped value into the
      // character-scoped running variable gives it the WRONG LIFETIME.
      //
      // An earlier version did seed it, and the bug was real rather than
      // theoretical. Within a single record: a plain SF at 10 with no extended
      // attributes, then SBA 0, SFE(fg=yellow), a character at 1, then SBA to 11
      // and a character at 11. Cell 11 came out yellow — but it belongs to the
      // plain field at 10, which the host gave no color at all. An SBA (or PT) can
      // move the write address into a DIFFERENT, ALREADY-EXISTING field without
      // passing an SF or SFE, so nothing clears the seeding and a field's color
      // follows the address across the boundary. sa.test.ts pins this.
      //
      // The redundancy could not be waved through as harmless on the grounds that
      // a character attribute is authoritative when set (pages.txt:3386-3387):
      // that licenses redundancy only where the two levels AGREE. Here they
      // disagree, and the wrong one wins precisely because a character attribute
      // genuinely set to yellow beats a field carrying none.
      //
      // x3270 does exactly what this now does: `default_fg`/`default_bg`/
      // `default_gr` appear NOWHERE in its SFE case (ctlr.c:1816-1894) — its
      // assignments to them are confined to write-command reset (:1414-1416) and
      // the SA order (:1905, :1917) — and it relies wholly on the FA-cell fallback.
      return screen.inc(addr);
    }

    case 'deferred': {
      // MF is still unimplemented and still counted; see modifyFieldIgnored.
      if (token.order === Order.MF) return addr;

      // SA. token.data is exactly [type, value] (parse.ts:240-246). An absent
      // handler is a type we do not implement, which the token loop has already
      // counted via saTypeImplemented — same accessor, so the two cannot disagree.
      saHandler(token.data[0]!)?.(sa, token.data[1]!);
      return addr;
    }

    case 'structuredField':
      return addr;
  }
}

/**
 * The architected model whose alternate size would hold `addr`, if any.
 *
 * Exists because "SBA address 3279 beyond buffer end 1919" is a true statement
 * that tells an operator nothing they can act on. The overwhelmingly likely cause
 * of a host addressing past our buffer is that its device is defined as a bigger
 * model than we claimed -- VM/370 takes a display's geometry from DMKRIO, not from
 * our TERMINAL-TYPE, so it will send 43 rows to a client that said 3278-2 and the
 * session dies with a program check on the first SBA past row 24. Naming the model
 * that fits turns a dead session into a one-flag fix.
 */
function modelThatWouldFit(addr: number): string | undefined {
  const candidates = [
    ['3278-3', MODEL_3], ['3278-4', MODEL_4], ['3278-5', MODEL_5],
  ] as const;
  for (const [name, geom] of candidates) {
    if (addr < geom.rows * geom.cols) return `${name} (${geom.rows}x${geom.cols})`;
  }
  return undefined;
}

function requireOnScreen(screen: Screen, addr: number, what: string): void {
  if (addr < 0 || addr >= screen.size) {
    let msg = `${what} address ${addr} beyond buffer end ${screen.size - 1}`;
    // Only for an address PAST the end, and only when a real model would hold it:
    // a negative address is a malformed stream, and an address past even a model 5
    // is not a geometry mismatch either.
    if (addr >= screen.size) {
      const fits = modelThatWouldFit(addr);
      if (fits !== undefined) {
        msg += `. The host is addressing a screen larger than this session's `
          + `${screen.rows}x${screen.cols}; its device is probably defined as a `
          + `${fits}, which -model must match`;
      }
    }
    throw new ExecuteError(msg);
  }
}
