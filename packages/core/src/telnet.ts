import { TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, EnvironQual, TERMINAL_TYPE } from './constants.js';
import { parseEnvironSend, buildEnvironIs } from './newenviron.js';
import type { Trace } from './trace.js';

/**
 * Telnet option negotiation and 3270 record framing.
 *
 * The framer is a byte-at-a-time state machine because a 3270 record has no
 * length field: it ends at IAC EOR, which can land anywhere relative to a TCP
 * segment boundary. Never assume a chunk is a record.
 */

export interface TelnetLayerOptions {
  write: (bytes: Uint8Array) => void;
  onRecord: (record: Uint8Array) => void;
  trace?: Trace;
  terminalType?: string;
  /** Offer TN3270E when the host asks. Default true; `-tn3270e off` clears it. */
  tn3270eEnabled?: boolean;
  /** Receives a TN3270E subnegotiation body with the option byte stripped. */
  onTn3270eSubneg?: (body: Uint8Array) => void;
  /**
   * Called whenever TN3270E goes OFF, so the owner can discard its negotiation.
   *
   * The mirror of `onTn3270eSubneg`, and an inbound event in the same sense: the host
   * withdrawing option 40 mid-session is something only this layer sees. The layer's
   * own flag is not the whole of the session's TN3270E state -- `Session.e` decides
   * whether records carry a 5-byte header -- so a teardown here that nobody was told
   * about leaves the framing on. See `disableTn3270e`.
   */
  onTn3270eDisabled?: () => void;
  /**
   * NEW-ENVIRON (option 39) variables, or absent to refuse the option entirely.
   *
   * CONDITIONAL LIKE OPTION 40, and for the same reason `TelnetLayerOptions.tn3270eEnabled`
   * exists as a knob rather than `DESIRED` growing a fourth entry: `DESIRED` is a constant
   * set of options we always want, and this one we want only when there is something to
   * say. Absent means "refuse" rather than "want with nothing configured" -- there is no
   * separate `environEnabled` boolean, because a `-devname`-less, `-user`-less client has
   * no reply to give a SEND, and agreeing to the option only to have nothing for the host
   * to learn is not a real acceptance.
   *
   * `uservars` IS A FUNCTION, NOT A MAP, because the interesting variable -- DEVNAME --
   * must be FRESH per request (see `DeviceName.next()` in devname.ts): a hosts asks
   * repeatedly and expects a new candidate name each time it refuses the last one. A
   * plain `ReadonlyMap<string,string>` frozen at construction could not do that; a
   * callback invoked once per reply can.
   */
  environ?: {
    readonly vars: ReadonlyMap<string, string>;
    readonly uservars: () => ReadonlyMap<string, string>;
  };
}

enum St { Data, Iac, Will, Wont, Do, Dont, Sb, SbIac }

/** Options we actively want. */
const DESIRED = new Set<number>([O.BINARY, O.TERMINAL_TYPE, O.EOR, O.SUPPRESS_GO_AHEAD]);

/**
 * Ceilings on the two per-byte accumulators.
 *
 * A record has no length field, so neither can be pre-sized — but both are
 * `number[]`, which boxes each byte at roughly 32 bytes of heap. Without a
 * ceiling, a host that never sends IAC EOR (or a stream desynchronized so that
 * EOR is consumed as an option byte) grows the heap ~32x the wire rate until the
 * process dies. A full 3278-2 rewrite is a few KB, so 64 KB is generous.
 */
export const MAX_RECORD_BYTES = 65536;
/** x3270 uses a 1024-byte sbbuf (telnet.c:1806); it does not bounds-check, we do. */
export const MAX_SUBNEG_BYTES = 1024;

/**
 * Copy `body` with every 0xFF doubled, as telnet requires of data bytes.
 *
 * RFC 854, TELNET COMMAND STRUCTURE (p.13-14): "With the current set-up, only
 * the IAC need be doubled to be sent as data, and the other 255 codes may be
 * passed transparently."
 *
 * Body only: the caller appends its own framing (IAC EOR for a 3270 record, IAC
 * SE for a subnegotiation) *after* this returns, because that trailing IAC is a
 * command introducer and must stay single. x3270 draws the same line, though
 * from the other side — it builds the framed buffer first and then tells
 * net_hexnvt_out_framed() to skip the ends (telnet.c:3003-3004). Keeping the
 * framing outside is equivalent and needs no special cases.
 *
 * Shared by the record and subnegotiation paths deliberately: they carry
 * different payloads (3270 data vs telnet option data) and end with different
 * framing, but the escaping rule is one rule, and having it in one place is why
 * only one of the two could drift out of step in the first place.
 */
function doubleIac(body: Iterable<number>): number[] {
  const out: number[] = [];
  for (const b of body) {
    out.push(b);
    if (b === T.IAC) out.push(T.IAC);
  }
  return out;
}

export class TelnetLayer {
  private readonly write: (bytes: Uint8Array) => void;
  private readonly onRecord: (record: Uint8Array) => void;
  private readonly trace: Trace | undefined;
  private readonly terminalType: string;
  private readonly tn3270eEnabled: boolean;
  private readonly onTn3270eSubneg: ((body: Uint8Array) => void) | undefined;
  private readonly onTn3270eDisabled: (() => void) | undefined;
  private readonly environ: TelnetLayerOptions['environ'];
  /**
   * Set once DEVICE-TYPE and FUNCTIONS have both completed.
   *
   * ONE writer for `true` (`setTn3270eNegotiated`) and ONE for `false`
   * (`disableTn3270e`). Both of the ways TN3270E ends go through the latter, because
   * for a while only one of them did: see that method.
   */
  private tn3270eNegotiated = false;

  private state = St.Data;
  private record: number[] = [];
  private sb: number[] = [];
  /** Set when the current record blew the ceiling; suppresses its delivery. */
  private overlongRecord = false;

  /**
   * Set when a data byte arrives outside 3270 mode, cleared when 3270 mode begins: x3270's
   * TELNET_PENDING -> CONNECTED_NVT on the first data byte (Common/telnet.c:1693-1701), and back
   * to pending, not to NVT, when 3270 mode ends (`check_in3270`, :3066-3072). See `isNvtMode`.
   */
  private nvtData = false;

  /** Options we have told the host WE will do. */
  private readonly myOpts = new Set<number>();
  /** Options we have told the host IT may do. */
  private readonly hisOpts = new Set<number>();

  constructor(opts: TelnetLayerOptions) {
    this.write = opts.write;
    this.onRecord = opts.onRecord;
    this.trace = opts.trace;
    this.terminalType = opts.terminalType ?? TERMINAL_TYPE;
    this.tn3270eEnabled = opts.tn3270eEnabled ?? true;
    this.onTn3270eSubneg = opts.onTn3270eSubneg;
    this.onTn3270eDisabled = opts.onTn3270eDisabled;
    this.environ = opts.environ;
  }

  /**
   * True once BINARY and EOR are agreed in both directions — the point at
   * which the byte stream is 3270 records rather than NVT text.
   */
  is3270Mode(): boolean {
    // TWO ROUTES, AND THE SECOND IS NOT OPTIONAL. Classic TN3270 arrives here by
    // agreeing BINARY and EOR in both directions. TN3270E arrives by completing its
    // own negotiation, because RFC 2355 §4 makes binary and EOR IMPLIED rather than
    // negotiated: "a party to the negotiation that agrees to support TN3270E is
    // automatically required to support bi-directional binary and EOR
    // transmissions."
    //
    // Measured 2026-08-27: a server sending only `IAC DO TN3270E` -- no BINARY, no
    // EOR -- still gets 3270 records out of real s3270. With only the classic test
    // here, such a session negotiates perfectly and then discards every inbound byte
    // in storeRecordByte() and every record in flushRecord(), presenting as a blank
    // screen with a trace full of "EOR received outside 3270 mode".
    //
    // Negotiation COMPLETE, not merely the option agreed: during DEVICE-TYPE and
    // FUNCTIONS there is no datastream yet. That is the distinction s3270 draws
    // between its connected-unbound and connected-tn3270e states.
    //
    // THIS SHORT-CIRCUIT IS WHAT MAKES THE TEARDOWN LOAD-BEARING. It bypasses the
    // classic test below, so a session that keeps this flag after option 40 has gone
    // away keeps framing TN3270E against a host that stopped being TN3270E. Every path
    // that turns the option off therefore goes through `disableTn3270e`, which is the
    // only writer of `false`; read that method before adding a second one.
    if (this.tn3270eNegotiated) return true;
    return (
      this.myOpts.has(O.BINARY) && this.hisOpts.has(O.BINARY) &&
      this.myOpts.has(O.EOR) && this.hisOpts.has(O.EOR)
    );
  }

  /**
   * True once the host has sent NVT text -- a data byte outside 3270 mode -- and 3270 mode has not
   * begun since: x3270's IN_NVT, as far as this client can have it. THIS CLIENT HAS NO NVT MODE
   * (the text is dropped, `storeRecordByte`), so this is a STATE TO REPORT, not one to serve: it
   * lets a caller tell "still negotiating toward 3270" (false) from "connected to a host talking
   * NVT" (true), which `is3270Mode()` alone cannot. A host that sends a banner before 3270 (a
   * session manager's prompt) reads true until its 3270 negotiation completes, as in x3270.
   */
  isNvtMode(): boolean {
    return this.nvtData && !this.is3270Mode();
  }

  /**
   * Called by the session when TN3270E negotiation completes, or is abandoned.
   *
   * `false` IS NOT A BARE FLAG WRITE, and that asymmetry is the point. Turning TN3270E
   * ON is genuinely just this flag -- the option was already agreed by DO/WILL, and
   * completing DEVICE-TYPE and FUNCTIONS adds nothing on the wire. Turning it OFF is
   * three things (the flag, `myOpts`, and telling the host), and a caller that cleared
   * only the flag would leave the exact half-teardown this class of bug is made of: the
   * host still believes we do option 40. So `false` routes through `refuseTn3270e()`,
   * which means there is NO way through this class to clear the flag alone.
   *
   * Nothing in the tree passes `false` today; the signature stays symmetric because
   * the name reads as a setter and a caller who writes one has to get it right whether
   * or not we anticipated them.
   */
  setTn3270eNegotiated(v: boolean): void {
    if (!v) {
      this.refuseTn3270e();
      return;
    }
    this.tn3270eNegotiated = true;
  }

  receive(chunk: Uint8Array): void {
    this.trace?.recv(chunk);
    for (const c of chunk) {
      this.step(c);
      // Checked per byte, so a negotiation that enters and leaves 3270 mode within one chunk
      // still goes back to pending, as x3270's per-option `check_in3270` does.
      if (this.nvtData && this.is3270Mode()) this.nvtData = false;
    }
  }

  /** Frame and transmit one inbound 3270 record. */
  sendRecord(payload: Uint8Array): void {
    const out = doubleIac(payload);
    out.push(T.IAC, T.EOR);
    const bytes = Uint8Array.from(out);
    this.trace?.send(bytes);
    this.write(bytes);
  }

  /**
   * SYSREQ is Telnet AO (RFC 2355 §11; x3270 telnet.c:3636), not an AID.
   *
   * No TN3270E header and no IAC EOR: RFC 2355 §8 recommends telnet commands travel
   * BETWEEN data messages rather than inside one, precisely because the receiver is
   * free to process an embedded command before or after the surrounding record.
   */
  sendSysreq(): void {
    const bytes = Uint8Array.of(T.IAC, T.AO);
    this.trace?.send(bytes, 'SYSREQ (IAC AO)');
    this.write(bytes);
  }

  /**
   * The 3270 Attn key on a CLASSIC (non-TN3270E) session is Telnet BREAK (RFC 1576 §8),
   * not an AID. `Session.sendAttn` picks this or `sendInterrupt` depending on whether
   * the session negotiated TN3270E and, if so, whether it is bound; this layer has no
   * opinion, it only knows the two wire forms.
   */
  sendAttn(): void {
    const bytes = Uint8Array.of(T.IAC, T.BREAK);
    this.trace?.send(bytes, 'Attn (IAC BREAK)');
    this.write(bytes);
  }

  /**
   * Attn on a BOUND TN3270E session is Telnet IP (RFC 854), not BREAK: x3270's
   * `net_interrupt` (Common/telnet.c:3608-3622), reached from `Attn_action`'s `IN_E` +
   * `net_bound()` arm (kybd.c:982-1002). `T.IP` is 244 (0xf4, RFC 854); see
   * `constants.ts`'s `TelnetCmd`.
   */
  sendInterrupt(): void {
    const bytes = Uint8Array.of(T.IAC, T.IP);
    this.trace?.send(bytes, 'Attn (IAC IP)');
    this.write(bytes);
  }

  private step(c: number): void {
    switch (this.state) {
      case St.Data:
        if (c === T.IAC) {
          this.state = St.Iac;
        } else {
          this.storeRecordByte(c);
        }
        return;

      case St.Iac:
        switch (c) {
          case T.IAC:
            // An escaped IAC is data, so it goes through exactly the same two
            // gates as a plain data byte in St.Data: it is dropped outside 3270
            // mode, and it counts against MAX_RECORD_BYTES. Pushing it
            // unconditionally leaked a 0xFF out of the pre-3270 banner into the
            // head of the first real record, and let a stream of IAC IAC grow
            // the accumulator past the ceiling. See storeRecordByte for the
            // x3270 lines.
            this.state = St.Data;
            this.storeRecordByte(0xff);
            return;
          case T.EOR:
            this.state = St.Data;
            this.flushRecord();
            return;
          case T.WILL: this.state = St.Will; return;
          case T.WONT: this.state = St.Wont; return;
          case T.DO: this.state = St.Do; return;
          case T.DONT: this.state = St.Dont; return;
          case T.SB: this.sb = []; this.state = St.Sb; return;
          case T.NOP:
            // A liveness probe. Explicitly no reply (RFC 1576 §5).
            this.state = St.Data;
            return;
          default:
            this.state = St.Data;
            return;
        }

      case St.Do:
        this.onDo(c);
        this.state = St.Data;
        return;

      case St.Dont: {
        // OPTION 40 IS NOT JUST A BIT IN `myOpts`, so this arm cannot merely delete it:
        // a COMPLETED TN3270E negotiation also short-circuits is3270Mode() (see there),
        // and a host that withdraws the option after negotiating it would otherwise
        // leave us framing TN3270E -- a 5-byte data header prepended for a host with no
        // parser for it, and five bytes eaten off the front of inbound records that
        // never carried one. Measured 2026-09-17: a real z/VM 4.4 sends `IAC DONT
        // TN3270E` after our WILL, so this arm on option 40 is a live path and not a
        // theoretical one; there it arrived before the negotiation completed, which is
        // the only reason nothing broke.
        //
        // Routed through the SAME `disableTn3270e()` that refuseTn3270e() runs, rather
        // than clearing the flag here as well: two copies of one rule is how the two
        // paths diverged in the first place, and `Session.e` had the identical hole
        // twice (session.ts, `forgetTn3270e`).
        //
        // THE TEARDOWN IS UNCONDITIONAL AND ONLY THE REPLY IS GUARDED. `myOpts` and the
        // flag are two records of the same fact; guarding the teardown on the first
        // would leave the second stuck on if they ever disagreed, which is precisely
        // the failure being fixed -- and `refuseTn3270e()` has always cleared it
        // unconditionally. The reply stays guarded because it is an ACKNOWLEDGEMENT,
        // and RFC 854 requires that a request to enter a mode we are already in go
        // unacknowledged, "essential to prevent endless loops in the negotiation".
        // x3270's TNS_DONT guards the whole block the same way with `if (myopts[c])`
        // (Common/telnet.c:2039-2048, verified against the current source).
        const wasAgreed = c === O.TN3270E ? this.disableTn3270e() : this.myOpts.delete(c);
        if (wasAgreed) this.reply(T.WONT, c);
        this.state = St.Data;
        return;
      }

      case St.Will:
        this.onWill(c);
        this.state = St.Data;
        return;

      case St.Wont:
        // TWO BRANCHES, AND THE ORDER IS LOAD-BEARING. The first is the ordinary rule:
        // the host withdraws something IT was doing, so it leaves `hisOpts` and we
        // acknowledge with DONT.
        //
        // THE SECOND IS OPTION 40 ARRIVING BY THE WRONG VERB, and x3270 carries it as a
        // named special case whose comment reads, verbatim, "Ugly hack for hosts that
        // send WONT TN3270E instead of DONT TN3270E" (Common/telnet.c:1879-1889). The
        // correct byte for withdrawing an option WE do is `DONT`, handled in the
        // `St.Dont` arm above; some real hosts send `WONT` instead. Until 2026-09-19 we
        // did nothing at all with it — `hisOpts.delete(40)` never matches, because
        // option 40 is in `myOpts` — so the teardown never ran and
        // `tn3270eNegotiated` stayed true, which SHORT-CIRCUITS `is3270Mode()`. Same
        // consequence as the `DONT` hole fixed two days earlier: a 5-byte data header
        // prepended for a host with no parser for it, and five bytes eaten off inbound
        // records that never carried one. Found by the playback oracle's
        // `wont-tn3270e.trc`, where we receive `ff fc 28`, answer nothing, and the host
        // then drops the connection.
        //
        // `else if`, not a separate `if`: an option the host genuinely had agreed keeps
        // the ordinary DONT acknowledgement, which is what x3270's own ordering gives.
        // Answering WONT to a normal withdrawal would be a protocol error on every
        // other option.
        //
        // THE REPLY IS `WONT`, NOT `DONT`, because the option is OURS: we are saying we
        // stop doing it, not answering about what the host does.
        //
        // Routed through the SAME `disableTn3270e()` as the `St.Dont` arm and
        // `refuseTn3270e()`. That method is where this rule lives precisely because two
        // copies of one teardown is how these paths diverged twice already — once in
        // `Session.e`, once in this class.
        if (this.hisOpts.delete(c)) {
          this.reply(T.DONT, c);
        } else if (c === O.TN3270E && this.disableTn3270e()) {
          this.reply(T.WONT, c);
        }
        this.state = St.Data;
        return;

      case St.Sb:
        if (c === T.IAC) {
          this.state = St.SbIac;
        } else {
          this.storeSubnegByte(c);
        }
        return;

      case St.SbIac:
        if (c === T.SE) {
          this.handleSubnegotiation();
          this.state = St.Data;
        } else {
          // Not SE, so this is subnegotiation data. IAC IAC therefore stores one
          // 0xFF — the inbound un-doubling that mirrors what we now do on the
          // way out. x3270's TNS_SB_IAC has the same shape: it stores the byte
          // unconditionally with `*sbptr++ = c` and, for c != SE, falls out of
          // the `if` leaving that single copy (telnet.c:1994-1996). Note x3270
          // therefore keeps the trailing SE in sbbuf and we do not, which is why
          // its TN3270E parser has to scan for SE to find the length
          // (telnet.c:2188-2193) while our `sb` is already exactly the body.
          //
          // This must go through the same ceiling as St.Sb. It did not, so a
          // body of IAC IAC pairs bypassed MAX_SUBNEG_BYTES entirely: measured
          // at 200001 accumulated entries against a 1024-byte cap, which is the
          // heap exhaustion the cap exists to prevent, reached through the
          // escaped-byte door.
          this.state = St.Sb;
          this.storeSubnegByte(c);
        }
        return;
    }
  }

  /**
   * Append one already-unescaped byte to the subnegotiation accumulator.
   *
   * An unterminated subnegotiation would otherwise eat the session: St.Sb is left
   * only on IAC SE, so without a ceiling the rest of the stream is silently
   * consumed and the client presents as a hang. x3270 allocates a fixed
   * 1024-byte sbbuf (telnet.c:1806) and does not bounds-check it; we do.
   */
  private storeSubnegByte(b: number): void {
    if (this.sb.length >= MAX_SUBNEG_BYTES) {
      this.trace?.note(`subnegotiation exceeded ${MAX_SUBNEG_BYTES} bytes, abandoned`);
      this.sb = [];
      this.state = St.Data;
      return;
    }
    this.sb.push(b);
  }

  /**
   * Append one already-unescaped data byte to the record accumulator.
   *
   * Outside 3270 mode the byte is NVT text — a logon banner or a session manager
   * prompt. It must NOT enter the record accumulator, or it gets prepended to
   * the first real 3270 record and the parser reads a banner character as the
   * command byte. Stage 1 renders no NVT text, so dropping it is correct.
   *
   * x3270 applies this same `if (IN_NVT && !IN_E) ... else store3270in(c)` gate
   * separately in each of the two places that store a data byte: once in
   * TNS_DATA for a plain byte (telnet.c:1703, 1735-1736) and again in TNS_IAC
   * for an escaped one (telnet.c:1745, 1772-1773). Both of our callers funnel
   * through here instead, so the two cannot disagree.
   */
  private storeRecordByte(b: number): void {
    if (!this.is3270Mode()) { this.nvtData = true; return; }
    if (this.record.length >= MAX_RECORD_BYTES) {
      this.trace?.note(`record exceeded ${MAX_RECORD_BYTES} bytes, discarded`);
      this.record = [];
      this.overlongRecord = true;
      return;
    }
    this.record.push(b);
  }

  /** Host asks us to enable an option. */
  private onDo(opt: number): void {
    // Before the DESIRED test, because option 40 is CONDITIONAL and DESIRED is a
    // constant set. The RFC 854 "only on a real change" guard applies here too.
    if (opt === O.TN3270E) {
      if (!this.tn3270eEnabled) {
        this.reply(T.WONT, opt);
        return;
      }
      if (!this.myOpts.has(opt)) {
        this.myOpts.add(opt);
        this.reply(T.WILL, opt);
      }
      return;
    }
    if (opt === O.NEW_ENVIRON) {
      // CONDITIONAL, like option 40 and for the same reason: `DESIRED` is a constant
      // set, and we want 39 only when there is something to say. Refusing when nothing
      // is configured keeps this feature dark by default, which is what holds its blast
      // radius on the existing negotiation tests at zero.
      if (this.environ === undefined) {
        this.reply(T.WONT, opt);
        return;
      }
      if (!this.myOpts.has(opt)) {
        this.myOpts.add(opt);
        this.reply(T.WILL, opt);
      }
      return;
    }
    if (DESIRED.has(opt)) {
      if (!this.myOpts.has(opt)) {
        this.myOpts.add(opt);
        this.reply(T.WILL, opt);
      }
      return;
    }
    if (opt === O.ECHO) {
      // Some hosts renegotiate ECHO repeatedly during a pre-3270 NVT login.
      // Answer as asked, but only on a real change: RFC 854 requires that a
      // request to enter a mode we are already in go unacknowledged, "essential
      // to prevent endless loops in the negotiation". x3270 guards every
      // accepted option the same way (telnet.c:2000, `if (!myopts[c])`).
      // Stage 1 implements no NVT-mode local echo.
      if (!this.myOpts.has(opt)) {
        this.myOpts.add(opt);
        this.reply(T.WILL, opt);
      }
      return;
    }
    // Everything else, including TN3270E, TIMING-MARK and 3270-REGIME.
    this.reply(T.WONT, opt);
  }

  /** Host offers to enable an option. */
  private onWill(opt: number): void {
    if (opt === O.BINARY || opt === O.EOR) {
      if (!this.hisOpts.has(opt)) {
        this.hisOpts.add(opt);
        this.reply(T.DO, opt);
      }
      return;
    }
    this.reply(T.DONT, opt);
  }

  private handleSubnegotiation(): void {
    if (this.sb[0] === O.TN3270E) {
      // Hand up the body only. The option byte is framing, and the trailing SE is
      // already absent because our accumulator drops it (see St.SbIac) -- which is
      // why the consumer can scan to end-of-buffer where x3270 has to scan for SE.
      // IAC IAC has already been un-doubled by storeSubnegByte.
      const body = Uint8Array.from(this.sb.slice(1));
      this.sb = [];
      this.onTn3270eSubneg?.(body);
      return;
    }
    if (this.sb[0] === O.TERMINAL_TYPE && this.sb[1] === S.SEND) {
      // The ttype is a subnegotiation *parameter*, so a 0xFF inside it must be
      // doubled like any other data byte. RFC 855 says so explicitly, in its
      // last paragraph: "Finally, if parameters in an option "subnegotiation"
      // include a byte with a value of 255, it is necessary to double this byte
      // in accordance the general TELNET rules." (RFC 1091, which defines
      // TERMINAL-TYPE, is silent — it just calls the ttype "an NVT ASCII
      // string" — so RFC 855 is the governing text.) x3270 does the same, by
      // running its assembled reply through net_hexnvt_out_framed(..., true)
      // at telnet.c:2025.
      //
      // Mask before testing for IAC, not after. charCodeAt yields a UTF-16 code
      // unit, which Uint8Array.from would silently truncate mod 256 — U+01FF is
      // 511, is not equal to T.IAC, and truncates to 0xFF, so doubling the
      // untruncated value would still put a bare IAC on the wire.
      const name = Array.from(this.terminalType, (ch) => ch.charCodeAt(0) & 0xff);
      const body = doubleIac(name);
      // The leading IAC SB and trailing IAC SE bracket the body and are commands,
      // not data: they stay single.
      const out = Uint8Array.from([
        T.IAC, T.SB, O.TERMINAL_TYPE, S.IS, ...body, T.IAC, T.SE,
      ]);
      this.trace?.send(out, `TERMINAL-TYPE IS ${this.terminalType}`);
      this.write(out);
      this.sb = [];
      return;
    }
    if (this.sb[0] === O.NEW_ENVIRON && this.sb[1] === EnvironQual.SEND) {
      // `this.sb` is consumed on EVERY path out of this arm, malformed or not --
      // deliberately before the `requests === null` / `environ === undefined` check
      // below, because the accumulator has to be cleared either way or the next
      // subnegotiation inherits this one's tail. Compare the TN3270E and
      // TERMINAL-TYPE arms above, which clear it before or right at their own
      // dispatch for the same reason.
      const requests = parseEnvironSend(Uint8Array.from(this.sb.slice(2)));
      this.sb = [];
      if (requests === null || this.environ === undefined) {
        // TWO DIFFERENT REASONS TO DROP, ONE OUTCOME. `requests === null` is a
        // malformed body (parseEnvironSend's contract: null rather than throwing,
        // same reason as decodeHeader/parseBind -- a client cannot correct a host).
        // `environ === undefined` is a host that sent SEND despite our refusing the
        // option in onDo (WONT 39), or one that never even asked and sent it anyway;
        // RFC compliance is not guaranteed and this layer does not require
        // `myOpts.has(NEW_ENVIRON)` before answering, matching x3270's own dispatch
        // (Common/telnet.c:2048-2049), which gates the whole SEND handler on
        // `appres.new_environ` -- the configuration flag -- and never tests
        // `myopts[TELOPT_NEW_ENVIRON]` at all. Since `environ === undefined` is
        // exactly our equivalent of `!appres.new_environ`, this one check already
        // covers "unconfigured" without a separate `myOpts` gate that x3270 itself
        // does not have.
        this.trace?.note('malformed or unconfigured NEW-ENVIRON SEND, dropped');
        return;
      }
      const body = buildEnvironIs(requests, this.environ.vars, this.environ.uservars());
      // `body` starts with the IS qualifier (0x00) and is a subnegotiation
      // PARAMETER end to end -- RFC 855's last paragraph applies to the whole
      // thing, not just the part after the qualifier. Doubling the qualifier byte
      // too is harmless as well as correct: 0x00 can never equal IAC (0xff), so
      // `doubleIac` is a no-op on it either way. Contrast the TERMINAL-TYPE arm
      // above, which doubles only the ttype string -- there the IS qualifier
      // (S.IS, also 0x00) is written OUTSIDE `doubleIac`'s argument, into the `out`
      // array literal directly, so that arm's scope choice is invisible on the
      // wire for the same reason: 0x00 doubles to itself.
      const out = Uint8Array.from([
        T.IAC, T.SB, O.NEW_ENVIRON, ...doubleIac(body), T.IAC, T.SE,
      ]);
      this.trace?.send(out);
      this.write(out);
      return;
    }
    // Anything else is dropped; we advertised nothing that needs it. This also
    // catches a NEW-ENVIRON subnegotiation with a qualifier other than SEND --
    // EnvironQual.INFO (a host telling US something, unsolicited) or IS (which
    // makes no sense from a host to a client that never sent SEND) -- and traces
    // it by option number rather than dropping it silently, the same as any other
    // subnegotiation we did not advertise.
    const optLabel = this.sb.length > 0 ? String(this.sb[0]) : '(empty)';
    this.trace?.note(`ignored subnegotiation for option ${optLabel}`);
    this.sb = [];
  }

  private flushRecord(): void {
    if (!this.is3270Mode()) {
      // EOR before negotiation completed. x3270 logs and discards the
      // accumulator (telnet.c:1848-1859, `ibptr = ibuf`); so do we.
      if (this.record.length > 0) {
        this.trace?.note(`EOR received outside 3270 mode, ${this.record.length} bytes discarded`);
        this.record = [];
      }
      return;
    }
    if (this.overlongRecord) {
      // The record already exceeded MAX_RECORD_BYTES and was dropped; deliver
      // nothing rather than a truncated tail, and resync for the next one.
      this.overlongRecord = false;
      this.record = [];
      return;
    }
    if (this.record.length === 0) return; // nothing to deliver
    const rec = Uint8Array.from(this.record);
    this.record = [];
    this.onRecord(rec);
  }

  /**
   * Frame and send a TN3270E subnegotiation body.
   *
   * The body is doubled and the brackets are not, exactly as the TERMINAL-TYPE path
   * does it: a 0xff in a subnegotiation parameter is data and must be doubled
   * (RFC 855, final paragraph), while the IAC of IAC SB and IAC SE is a command
   * introducer and stays single.
   */
  sendTn3270eSubneg(body: Uint8Array): void {
    const out = Uint8Array.from([
      T.IAC, T.SB, O.TN3270E, ...doubleIac(body), T.IAC, T.SE,
    ]);
    this.trace?.send(out, 'TN3270E subnegotiation');
    this.write(out);
  }

  /**
   * Abandon TN3270E and fall back to traditional tn3270.
   *
   * Modeled on x3270's backoff_tn3270e(): tell the host no, then forget we ever had
   * the option, so both the classic BINARY/EOR route and a later renegotiation are
   * still reachable on this same layer. Latching it off would make a reconnect
   * silently decline. This is what makes on-by-default safe.
   *
   * The WONT is UNCONDITIONAL, unlike the one the St.Dont arm sends: this is us
   * INITIATING the change rather than acknowledging one, so RFC 854's
   * do-not-acknowledge-a-mode-you-are-in rule does not apply. x3270 writes it before
   * it clears `myopts` and never tests the bit (Common/telnet.c:2224-2240).
   */
  refuseTn3270e(): void {
    this.disableTn3270e();
    this.reply(T.WONT, O.TN3270E);
  }

  /**
   * Turn TN3270E off. THE ONE PLACE THAT DOES, which is the whole point of it existing.
   *
   * TN3270E ends two ways -- WE abandon it (`refuseTn3270e`, on a DEVICE-TYPE REJECT
   * with the LU list exhausted, or a FUNCTIONS set we will not accept) and the HOST
   * withdraws it (`IAC DONT 40`, the St.Dont arm). For a while only the first cleared
   * `tn3270eNegotiated`, so the second left that flag true with the option off, and the
   * flag short-circuits is3270Mode(). Both callers now run this, so the two cannot
   * drift: adding a third way off means calling this, not copying it.
   *
   * Returns whether the option HAD been agreed. That is the caller's business, not
   * ours, because the two callers owe the host different replies -- see each.
   *
   * x3270 gets there from the other end and it is worth knowing why we cannot copy it.
   * Its TNS_DONT clears `myopts[c]` and calls check_in3270() (Common/telnet.c:2039-2048),
   * and check_in3270 tests `myopts[TELOPT_TN3270E]` BEFORE `tn3270e_negotiated`
   * (:3104-3130) -- so there the mode is DERIVED, clearing the option bit is enough, and
   * `tn3270e_negotiated` may stay set harmlessly. Ours is a stored predicate, so ours
   * has to be cleared, here. Deliberately NOT also guarded inside is3270Mode() the way
   * check_in3270 guards it: that would make a missed teardown unobservable, and a
   * defect that no test can see is worse than one that reddens.
   */
  private disableTn3270e(): boolean {
    const wasAgreed = this.myOpts.delete(O.TN3270E);
    this.tn3270eNegotiated = false;
    // The owner's copy of the negotiation dies with ours. Fired from HERE and not from
    // the two callers for exactly the reason the teardown itself is here.
    this.onTn3270eDisabled?.();
    return wasAgreed;
  }

  private reply(cmd: number, opt: number): void {
    const bytes = Uint8Array.of(T.IAC, cmd, opt);
    this.trace?.send(bytes);
    this.write(bytes);
  }
}
