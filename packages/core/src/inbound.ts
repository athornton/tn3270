import {
  AID, Order, isShortReadAID, ADDRESS_CODE_TABLE,
  EBCDIC_SOH, EBCDIC_PERCENT, EBCDIC_SLASH, EBCDIC_STX,
} from './constants.js';
import { encodeAddress } from './address.js';
import type { Screen } from './screen.js';

/**
 * Build the inbound (terminal to host) byte stream.
 *
 * IAC doubling is NOT done here — that is the telnet layer's job, so these
 * functions produce pure 3270 data and stay easy to test.
 */

/**
 * Read Modified / Read Modified All.
 *
 * GA23-0059-07: a short read transfers "only an AID byte". x3270 confirms:
 * ctlr_read_modified writes the AID and jumps to rm_done for PA1-3 and Clear
 * when `all` is false. Read Modified All suppresses the short read.
 *
 * Selector Pen (`AID.SELECT`) without `all` is a third shape: AID, cursor, and an SBA plus
 * address for every modified field, but none of the fields' DATA. x3270's `case AID_SELECT`
 * clears `send_data` (Common/ctlr.c:788-792) and falls into the ordinary heading; the field
 * scan then writes the SBA before it ever tests `send_data` (ctlr.c:822-831). The host gets
 * the address of every field whose MDT is on -- the ones the pen set AND any the operator
 * typed into or the host wrote with MDT on, with no way to tell them apart in this read. An
 * unformatted screen still sends its data -- see `modifiedData`.
 *
 * `AID.SYSREQ` is the fourth case and the strange one: it produces a TEST REQUEST READ,
 * which carries the SOH `%` `/` STX heading INSTEAD OF the AID and cursor address. See the
 * branch below. This function mirrors x3270's `ctlr_read_modified` switch case for case,
 * which is why the branch lives here rather than in a function of its own: in x3270 the
 * heading and the ordinary AID are two arms of one `switch` over the same `aid_byte`
 * (`Common/ctlr.c:768-808`), and both fall into the same field scan afterwards.
 */
export function buildReadModified(screen: Screen, aid: number, all: boolean): Uint8Array {
  const out: number[] = [];

  // TEST REQUEST READ — the Sys Req / Test Req key on a classic session.
  //
  // FOUR HEADING BYTES AND NO AID. Not a variation on the ordinary read: the AID byte and
  // the two-byte cursor address are both REPLACED, not prefixed. GA23-0059-07: the heading
  // is followed by data that is "the same as described previously for read-modified
  // operations, excluding the 3-byte read heading (AID and cursor address)"
  // (pages.txt:13786-13789). x3270's `case AID_SYSREQ` writes exactly these four and
  // `break`s (ctlr.c:770-777) — the `break` leaves the SWITCH, not the function, so the
  // field scan below still runs and the data DOES follow. Only the 3-byte heading is gone.
  //
  // Confirming that the manual and x3270 agree here mattered, because it is easy to read
  // that `break` as "send four bytes and stop". It is not.
  //
  // No ETX terminates it. The manual's BSC form has one (pages.txt:13780-13785); the
  // non-SNA form is "the same as for the BSC environment, except there is no ETX"
  // (pages.txt:14180-14184). We are neither: a telnet record ends at IAC EOR, which
  // sendRecord appends.
  if (aid === AID.SYSREQ) {
    out.push(EBCDIC_SOH, EBCDIC_PERCENT, EBCDIC_SLASH, EBCDIC_STX);
    out.push(...modifiedData(screen, all));
    return Uint8Array.from(out);
  }

  out.push(aid);

  if (!all && isShortReadAID(aid)) {
    return Uint8Array.from(out); // AID alone
  }

  out.push(...encodeAddress(screen.cursor, screen.size));

  // SELECTOR PEN WITHHOLDS THE DATA, NOT THE FIELDS. x3270 clears `send_data` for AID_SELECT
  // unless `all` (ctlr.c:788-792), and the field scan still writes SBA + address for each
  // modified field (ctlr.c:822-829) and skips only the characters (`if (send_data &&
  // ea_buf[baddr].ec)`, ctlr.c:831). This used to return after the cursor, "position only",
  // which was half the rule: the host gets the address of every MDT-on field, which
  // includes (but is not limited to) the detectable fields the pen selected.
  const sendData = all || aid !== AID.SELECT;
  out.push(...modifiedData(screen, all, sendData));

  return Uint8Array.from(out);
}

/**
 * The data portion of a read: everything after the heading, whichever heading it was.
 *
 * Shared by the ordinary AID path and the test request read because x3270 shares it too —
 * both arms of the `aid_byte` switch fall through to the same field scan
 * (`Common/ctlr.c:810-960`). Extracted verbatim from `buildReadModified`; the comments are
 * the original ones and the behavior is unchanged for every existing caller.
 *
 * `sendData` false (Selector Pen without `all`) keeps each modified field's SBA and drops its
 * characters, as x3270's `send_data` does. It defaults to true, so the test request read passes
 * nothing: x3270's `case AID_SYSREQ` never touches `send_data`.
 */
function modifiedData(screen: Screen, all: boolean, sendData = true): number[] {
  const out: number[] = [];

  // UNFORMATTED SCREEN: there are no fields to iterate, so walk the whole buffer
  // and send every non-null character, with no SBA orders at all. x3270 does
  // exactly this in ctlr_read_modified's `else` branch (ctlr.c:898-962): it
  // loops from address 0 emitting `ea_buf[baddr].ec` wherever that is nonzero.
  //
  // This is not a corner case. VM/370's logon screen is unformatted — verified
  // against a live VM/CE 1.2 host, which sends its logo with zero field
  // attributes — so without this branch everything the operator types before the
  // first formatted panel is silently dropped and LOGON never reaches CP.
  //
  // THIS BRANCH DELIBERATELY IGNORES `sendData`. x3270's unformatted loop (ctlr.c:910-931)
  // writes every nonzero `ea_buf[baddr].ec` with no `send_data` test at all, so a Selector Pen
  // read of an unformatted screen carries the buffer just like Enter. Only the formatted field
  // scan honors it.
  if (!screen.isFormatted()) {
    for (let a = 0; a < screen.size; a++) {
      const cell = screen.cellAt(a);
      // A GE character goes back behind its GE order, or the host reads a
      // different character from the one it wrote: x3270's
      // `if (ea_buf[baddr].cs & CS_GE) { *obptr++ = ORDER_GE; }` (ctlr.c:921-924).
      if (cell.ebcdic !== 0x00) out.push(...(cell.ge === true ? [Order.GE] : []), cell.ebcdic);
    }
    return out;
  }

  for (const field of screen.fields()) {
    if (!all && !field.modified) continue;

    const data: number[] = [];
    let a = field.start;
    for (let n = 0; n < field.length; n++) {
      const cell = screen.cellAt(a);
      const ebcdic = cell.ebcdic;
      // NO NULL IS TRANSMITTED, embedded or trailing: "A major feature of the read modified
      // operation is null suppression. Only non-null character data ... [is] transmitted"
      // (GA23-0059, ~/3270/ref/pages.txt:2174-2177), and x3270 sends a cell only
      // `if (send_data && ea_buf[baddr].ec)` (Common/ctlr.c:831). Until 2026-11-19 this kept
      // embedded NULs, a rule from the stage-1 plan that TK5's TSO logon showed on the wire as
      // 57 `00` bytes between a field's start and the typed text.
      //
      // A GE character goes back behind its GE order (ctlr.c:844-849, the
      // `(cs & CS_GE)` arm; the other two arms need a character-set attribute,
      // which this codebase drops). A GE NULL is suppressed like any null.
      //
      // `sendData` false (Selector Pen) drops every character here but not the SBA below: the
      // same `send_data &&` in that ctlr.c:831 test.
      if (sendData && ebcdic !== 0x00) data.push(...(cell.ge === true ? [Order.GE] : []), ebcdic);
      a = screen.inc(a);
    }

    // A modified field ALWAYS gets its SBA, even with no content left after
    // trimming. x3270 writes the SBA the moment it finds a modified field, before
    // examining any content (ctlr.c:822-829): `if (FA_IS_MODIFIED(...)) { ...
    // *obptr++ = ORDER_SBA; ENCODE_BADDR(obptr, baddr); ...`.
    //
    // Verified by byte-comparison against real x3270 driving the same VM/370 host
    // through an identical script: pressing Enter on a modified empty field, it
    // sent `7d 5b 60 11 5b 60` (AID, cursor, SBA(1760)) where we sent
    // `7d 5b 60` and omitted the SBA. The SBA tells the host WHICH field the
    // operator cleared, which is information the host cannot otherwise recover.
    out.push(Order.SBA, ...encodeAddress(field.start, screen.size), ...data);
  }

  return out;
}

/**
 * Encode a field attribute for transmission inbound.
 *
 * The attribute goes out through the same 64-entry code table as a 12-bit
 * address, after masking off the two "printable" high bits. x3270 does exactly
 * this in both places it sends an attribute inbound:
 *   ctlr.c:1112-1114  `fa = ea_buf[baddr].fa & ~FA_PRINTABLE; ... code_table[fa]`
 *   ctlr.c:1248       `code_table[ea_buf[baddr].fa & ~FA_PRINTABLE]`
 *
 * So a protected field is 0x60 on the wire, not 0x20. FA_PRINTABLE is 0xC0 and
 * the defined bits (protect, numeric, intensity, MDT) all fall inside 0x3D, so
 * masking with 0x3F is equivalent to x3270's `& ~FA_PRINTABLE` for every
 * attribute a host can send, and keeps the index inside the 64-entry table.
 */
export function encodeAttribute(attr: number): number {
  const encoded = ADDRESS_CODE_TABLE[attr & 0x3f];
  if (encoded === undefined) throw new Error(`unencodable attribute 0x${attr.toString(16)}`);
  return encoded;
}

/**
 * Read Buffer: the entire buffer, with each field attribute rendered as an SF
 * order followed by the attribute value, and every other position as its
 * character byte -- behind a GE order when the cell is a GE character.
 *
 * Every GE cell gets its GE, a GE null included: Read Buffer sends nulls, and
 * x3270 tests the mark, not the byte (`if (ea_buf[baddr].cs & CS_GE)`,
 * Common/ctlr.c:1067-1072, reached in field reply mode because `insert_sa`
 * returns at once outside character mode, :715-717).
 */
export function buildReadBuffer(screen: Screen, aid: number): Uint8Array {
  const out: number[] = [aid, ...encodeAddress(screen.cursor, screen.size)];
  for (let a = 0; a < screen.size; a++) {
    const attr = screen.attributeAt(a);
    if (attr !== null) {
      out.push(Order.SF, encodeAttribute(attr));
    } else {
      const cell = screen.cellAt(a);
      if (cell.ge === true) out.push(Order.GE);
      out.push(cell.ebcdic);
    }
  }
  return Uint8Array.from(out);
}
