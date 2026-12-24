import { describe, it, expect } from 'vitest';
import { TelnetLayer, MAX_RECORD_BYTES, MAX_SUBNEG_BYTES } from '../src/telnet.js';
import {
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, EnvironGroup, EnvironQual,
} from '../src/constants.js';
import { Trace } from '../src/trace.js';
import { DeviceName } from '../src/devname.js';

/** ASCII to bytes, matching the same helper in newenviron.test.ts. */
const a = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));

/** Collects what the layer wants to transmit and the records it produces. */
function harness() {
  const sent: number[][] = [];
  const records: Uint8Array[] = [];
  const layer = new TelnetLayer({
    write: (b) => sent.push(Array.from(b)),
    onRecord: (r) => records.push(r),
  });
  return { layer, sent, records };
}

/** As `harness`, with an explicit terminal type. */
function harness2(terminalType: string) {
  const sent: number[][] = [];
  const records: Uint8Array[] = [];
  const layer = new TelnetLayer({
    write: (b) => sent.push(Array.from(b)),
    onRecord: (r) => records.push(r),
    terminalType,
  });
  return { layer, sent, records };
}

/**
 * As `harness`, with NEW-ENVIRON (option 39) configured.
 *
 * `devname` is a `DeviceName` TEMPLATE (e.g. `'foo==='`), not a fixed value: this
 * harness owns one `DeviceName` instance internally and calls `.next()` from inside
 * the `uservars` callback, so a fresh DEVNAME is minted per reply exactly as a real
 * `Session` will need to (Task 7's wiring). Passing a template rather than a resolved
 * name is what lets the ITERATES test below exercise the mechanism the feature exists
 * for, through real bytes, rather than by calling `DeviceName` directly.
 *
 * `{}` (no `devname`, no `vars`, no `uservars`) leaves `environ` undefined, which is
 * what makes option 39 refused -- there is nothing configured to answer a SEND with,
 * and `TelnetLayerOptions.environ` is documented as absent-means-refuse for exactly
 * this reason.
 */
function envHarness(opts: {
  devname?: string;
  vars?: ReadonlyMap<string, string>;
  uservars?: ReadonlyMap<string, string>;
}) {
  const sent: number[][] = [];
  const records: Uint8Array[] = [];
  const { devname, vars, uservars } = opts;
  const dn = devname !== undefined ? new DeviceName(devname) : undefined;
  const configured = dn !== undefined || vars !== undefined || uservars !== undefined;
  const layer = new TelnetLayer({
    write: (b) => sent.push(Array.from(b)),
    onRecord: (r) => records.push(r),
    ...(configured
      ? {
        environ: {
          vars: vars ?? new Map<string, string>(),
          // Called per reply, which is the whole point: a fresh Map is built each
          // time so DEVNAME can advance. The static `uservars`, if any, are copied
          // in first so a caller who wants both DEVNAME and other USERVARs gets both.
          uservars: () => {
            const m = new Map(uservars ?? new Map<string, string>());
            if (dn !== undefined) m.set('DEVNAME', dn.next());
            return m;
          },
        },
      }
      : {}),
  });
  return { layer, sent, records };
}

describe('option negotiation', () => {
  it('agrees to the three options that make a session TN3270', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    expect(sent[0]).toEqual([T.IAC, T.WILL, O.TERMINAL_TYPE]);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR));
    expect(sent[1]).toEqual([T.IAC, T.WILL, O.EOR]);
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.EOR));
    expect(sent[2]).toEqual([T.IAC, T.DO, O.EOR]);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY));
    expect(sent[3]).toEqual([T.IAC, T.WILL, O.BINARY]);
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.BINARY));
    expect(sent[4]).toEqual([T.IAC, T.DO, O.BINARY]);
  });

  it('reports 3270 mode only once binary and EOR are agreed both ways', () => {
    const { layer } = harness();
    expect(layer.is3270Mode()).toBe(false);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    expect(layer.is3270Mode()).toBe(false);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    expect(layer.is3270Mode()).toBe(true);
  });

  it('reports NVT mode once a data byte arrives outside 3270 mode, as x3270 does (telnet.c:1693-1701)', () => {
    const { layer } = harness();
    expect(layer.isNvtMode()).toBe(false);
    // Telnet commands alone are still negotiation: x3270 stays TELNET_PENDING.
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE, T.IAC, T.WILL, O.ECHO));
    expect(layer.isNvtMode()).toBe(false);
    layer.receive(Uint8Array.from(a('login: ')));
    expect(layer.isNvtMode()).toBe(true);
    // A banner then 3270: 3270 mode ends NVT mode.
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    expect(layer.is3270Mode()).toBe(true);
    expect(layer.isNvtMode()).toBe(false);
    // Leaving 3270 goes back to pending (check_in3270, telnet.c:3066-3072), not to NVT ...
    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.BINARY));
    expect(layer.is3270Mode()).toBe(false);
    expect(layer.isNvtMode()).toBe(false);
    // ... until the next data byte.
    layer.receive(Uint8Array.from(a('x')));
    expect(layer.isNvtMode()).toBe(true);
  });

  it('answers a terminal-type query with IBM-3279-2-E in ASCII', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE));
    const expected = [
      T.IAC, T.SB, O.TERMINAL_TYPE, S.IS,
      ...Array.from('IBM-3279-2-E', (c) => c.charCodeAt(0)),
      T.IAC, T.SE,
    ];
    expect(sent[0]).toEqual(expected);
  });

  it('advertises an ASCII-only terminal type', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE));
    const payload = sent[0]!.slice(4, -2);
    for (const code of payload) {
      expect(code).toBeGreaterThanOrEqual(0x20);
      expect(code).toBeLessThanOrEqual(0x7e);
    }
    expect(String.fromCharCode(...payload)).toBe('IBM-3279-2-E');
  });

  it('doubles an IAC inside the terminal-type body but not the framing', () => {
    // RFC 855 (option specifications), final paragraph: "Finally, if parameters
    // in an option "subnegotiation" include a byte with a value of 255, it is
    // necessary to double this byte in accordance the general TELNET rules."
    // x3270 implements exactly this for the ttype reply: the reply is built with
    // its own IAC SB / IAC SE already in the buffer and handed to
    // net_hexnvt_out_framed(..., true) (telnet.c:2025), which skips quoting the
    // first byte and the last two — telnet.c:3003-3004,
    //     if (framed && (first || len == 1)) {
    //         /* Don't quote initial IAC or trailing IAC SE. */
    // Only reachable via the raw --terminal-type escape hatch; -model produces
    // ASCII only. It is a correctness fix, not an urgent one.
    const { layer, sent } = harness2('A\xffB');
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE));
    expect(sent[0]).toEqual([
      T.IAC, T.SB, O.TERMINAL_TYPE, S.IS,
      0x41, T.IAC, T.IAC, 0x42, // the interior 0xff is doubled
      T.IAC, T.SE,              // ...but the trailing framing is not
    ]);
  });

  it('doubles a ttype IAC that only appears after truncation to a byte', () => {
    // The name is built with charCodeAt, which yields a UTF-16 code unit, and
    // Uint8Array.from then truncates it mod 256 *silently*. U+01FF is 511, which
    // is not 0xff but truncates to 0xff, so a doubling test applied to the
    // untruncated value would emit a bare IAC. The mask must come first.
    const { layer, sent } = harness2('ǿ');
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE));
    expect(sent[0]).toEqual([
      T.IAC, T.SB, O.TERMINAL_TYPE, S.IS, T.IAC, T.IAC, T.IAC, T.SE,
    ]);
  });

  it('ACCEPTS TN3270E by default, which stage 1 did not', () => {
    // THIS ASSERTION WAS INVERTED BY STAGE 2b, deliberately. It read
    // `[T.IAC, T.WONT, O.TN3270E]` and was named "refuses TN3270E in stage 1",
    // pinning a limitation rather than a decision: option 40 fell through onDo's
    // catch-all because nothing implemented it.
    //
    // TN3270E is now offered by default, matching x3270, and that is safe because
    // the negotiation can back off to traditional tn3270 on a reject. The refusal
    // path still exists and still has a test -- see "answers DO TN3270E with WONT
    // when disabled", which is what -tn3270e off and the N: prefix produce.
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent[0]).toEqual([T.IAC, T.WILL, O.TN3270E]);
  });

  it('refuses 3270-REGIME and TIMING-MARK, accepts SUPPRESS-GO-AHEAD', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.REGIME_3270));
    expect(sent[0]).toEqual([T.IAC, T.WONT, O.REGIME_3270]);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TIMING_MARK));
    expect(sent[1]).toEqual([T.IAC, T.WONT, O.TIMING_MARK]);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.SUPPRESS_GO_AHEAD));
    expect(sent[2]).toEqual([T.IAC, T.WILL, O.SUPPRESS_GO_AHEAD]);
  });

  it('ignores IAC NOP without replying', () => {
    const { layer, sent, records } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.NOP));
    expect(sent).toEqual([]);
    expect(records).toEqual([]);
  });

  it('does not re-acknowledge an option it already agreed to', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR));
    expect(sent).toHaveLength(1);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR));
    expect(sent).toHaveLength(1);
  });

  it('refuses an unknown option', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, 99));
    expect(sent[0]).toEqual([T.IAC, T.WONT, 99]);
    layer.receive(Uint8Array.of(T.IAC, T.WILL, 99));
    expect(sent[1]).toEqual([T.IAC, T.DONT, 99]);
  });

  it('drops out of 3270 mode when the host DONTs BINARY', () => {
    const { layer } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    expect(layer.is3270Mode()).toBe(true);
    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.BINARY));
    expect(layer.is3270Mode()).toBe(false);
  });

  it('accepts IAC WONT for an option we offered and drops it from hisOpts', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.EOR));
    expect(sent[0]).toEqual([T.IAC, T.DO, O.EOR]);
    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.EOR));
    expect(sent[1]).toEqual([T.IAC, T.DONT, O.EOR]);
    expect(layer.is3270Mode()).toBe(false);
  });
});

describe('record framing', () => {
  function in3270() {
    const h = harness();
    h.layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    h.layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    h.sent.length = 0;
    return h;
  }

  it('delivers a record at IAC EOR', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(0xf5, 0xc3, 0x11, 0x40, 0x40, T.IAC, T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3, 0x11, 0x40, 0x40]);
  });

  it('reassembles a record split across three chunks', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(0xf5, 0xc3));
    expect(records).toHaveLength(0);
    layer.receive(Uint8Array.of(0x11, 0x40));
    expect(records).toHaveLength(0);
    layer.receive(Uint8Array.of(0x40, T.IAC, T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3, 0x11, 0x40, 0x40]);
  });

  it('survives a chunk boundary between IAC and EOR', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(0xf5, T.IAC));
    expect(records).toHaveLength(0);
    layer.receive(Uint8Array.of(T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5]);
  });

  it('unescapes IAC IAC to a single 0xFF inside field data', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(0xf5, T.IAC, T.IAC, 0xc3, T.IAC, T.EOR));
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xff, 0xc3]);
  });

  it('handles negotiation interleaved mid-record', () => {
    const { layer, records, sent } = in3270();
    layer.receive(Uint8Array.of(0xf5, T.IAC, T.DO, O.SUPPRESS_GO_AHEAD, 0xc3, T.IAC, T.EOR));
    expect(sent[0]).toEqual([T.IAC, T.WILL, O.SUPPRESS_GO_AHEAD]);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('delivers two records from one chunk', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(0xf5, T.IAC, T.EOR, 0xf1, T.IAC, T.EOR));
    expect(records).toHaveLength(2);
    expect(Array.from(records[0]!)).toEqual([0xf5]);
    expect(Array.from(records[1]!)).toEqual([0xf1]);
  });

  it('does not deliver an empty record', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(T.IAC, T.EOR));
    expect(records).toHaveLength(0);
  });

  it('drops a subnegotiation it does not understand', () => {
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(T.IAC, T.SB, 77, 1, 2, 3, T.IAC, T.SE, 0xf5, T.IAC, T.EOR));
    expect(Array.from(records[0]!)).toEqual([0xf5]);
  });

  it('notes an empty subnegotiation as such instead of a fabricated option number', () => {
    const trace = new Trace({ enabled: true, clock: () => 0 });
    const layer = new TelnetLayer({ write: () => {}, onRecord: () => {}, trace });
    layer.receive(Uint8Array.of(T.IAC, T.SB, T.IAC, T.SE));
    expect(trace.lines()).toContain('0.000 = # ignored subnegotiation for option (empty)');
  });

  it('does not leak an NVT logon banner into the first 3270 record', () => {
    // THE regression test for this module. Hosts print a banner or a session
    // manager prompt before going 3270 — VM/ESA, TSO behind a session manager,
    // most Hercules configurations. Those bytes must never reach the record
    // accumulator, or the parser reads a banner character as the command byte.
    const { layer, records } = harness();
    const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    layer.receive(ascii('Enter terminal type: '));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.ECHO));
    layer.receive(ascii('\r\nVM/ESA ONLINE\r\n'));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));

    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('discards a record terminated before 3270 mode was negotiated', () => {
    const { layer, records } = harness();
    layer.receive(Uint8Array.of(0x68, 0x69, T.IAC, T.EOR));
    expect(records).toHaveLength(0);
  });

  it('answers a repeated DO ECHO only once, per RFC 854', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.ECHO));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.ECHO));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.ECHO));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual([T.IAC, T.WILL, O.ECHO]);
  });

  it('abandons an unterminated subnegotiation instead of eating the stream', () => {
    // St.Sb is left only on IAC SE, so a malformed or truncated subnegotiation
    // would otherwise consume everything after it and present as a hang. This
    // sends exactly enough filler after "IAC SB 99" to hit the 1024-byte cap
    // with nothing left over, so the abandonment lands exactly on a chunk
    // boundary and the next chunk is unambiguously a fresh, well-formed record.
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(T.IAC, T.SB, 99));
    layer.receive(new Uint8Array(1024).fill(0x41)); // never terminated
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('un-doubles IAC IAC inside an inbound subnegotiation body', () => {
    // The inbound direction was already correct, and matches x3270: St.SbIac
    // falls through to `this.sb.push(c)` for any non-SE byte, so IAC IAC stores
    // one 0xff — the same shape as x3270's TNS_SB_IAC, which for c != SE leaves
    // the byte it already stored via `*sbptr++ = c` (telnet.c:1994-1996) and
    // returns to TNS_SB. Observed through the trace note, because an option byte
    // of 0xff can only have arrived as a doubled IAC.
    const trace = new Trace({ enabled: true, clock: () => 0 });
    const layer = new TelnetLayer({ write: () => {}, onRecord: () => {}, trace });
    layer.receive(Uint8Array.of(T.IAC, T.SB, T.IAC, T.IAC, 1, 2, T.IAC, T.SE));
    expect(trace.lines()).toContain('0.000 = # ignored subnegotiation for option 255');
  });

  it('caps an unterminated subnegotiation made of escaped IACs', () => {
    // The ceiling was checked only on the St.Sb path, so a body of IAC IAC pairs
    // routed through St.SbIac -> sb.push() bypassed it entirely and grew the
    // number[] without bound — the exact heap exhaustion MAX_SUBNEG_BYTES exists
    // to prevent, just via the escaped-byte door. Measured before the fix: 200000
    // escaped IACs left this.sb at 200001 entries with no note emitted.
    // Sized exactly, like the plain-filler test above, so abandonment lands on
    // the chunk boundary with no pair left over: a leftover pair would be re-read
    // in St.Data as escaped data and prepended to the next record — correct
    // behavior, but it would mask what this asserts. MAX_SUBNEG_BYTES pairs, not
    // one more, because the option byte 99 already occupies the first slot.
    const { layer, records } = in3270();
    layer.receive(Uint8Array.of(T.IAC, T.SB, 99));
    const pairs = new Uint8Array(MAX_SUBNEG_BYTES * 2);
    pairs.fill(T.IAC); // every byte an IAC, so every pair is one escaped 0xff
    layer.receive(pairs);
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('caps a record made of escaped IACs', () => {
    // Same hole on the record path: St.Iac's `this.record.push(0xff)` skipped the
    // MAX_RECORD_BYTES check that St.Data applies, so escaped IACs grew the
    // accumulator past the ceiling. Measured before the fix: 100000 escaped IACs
    // left this.record at 100000 entries against a 65536 cap.
    const { layer, records } = in3270();
    const pairs = new Uint8Array(MAX_RECORD_BYTES * 2 + 64);
    pairs.fill(T.IAC);
    layer.receive(pairs);
    layer.receive(Uint8Array.of(T.IAC, T.EOR));
    expect(records).toHaveLength(0);
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('does not leak an escaped IAC into the record outside 3270 mode', () => {
    // St.Data drops NVT text, but St.Iac's escaped-IAC branch pushed 0xff
    // unconditionally, so a doubled IAC in the pre-3270 banner became the first
    // byte of the first real record. Measured before the fix: the record came out
    // as [255, 245, 195] instead of [245, 195]. x3270 gates the escaped-IAC
    // branch on mode too — telnet.c:1744-1745,
    //     case IAC:	/* escaped IAC, insert it */
    //         if (IN_NVT && !IN_E) {
    // sends it to nvt_process() and only the else calls store3270in(c)
    // (telnet.c:1772-1773).
    const { layer, records } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.IAC)); // doubled IAC while still NVT
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    expect(records).toHaveLength(1);
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });

  it('drops an over-long record rather than growing without bound', () => {
    const { layer, records } = in3270();
    layer.receive(new Uint8Array(MAX_RECORD_BYTES + 16).fill(0x41));
    layer.receive(Uint8Array.of(T.IAC, T.EOR));
    expect(records).toHaveLength(0);
    // And the layer recovers for the next record.
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    expect(Array.from(records[0]!)).toEqual([0xf5, 0xc3]);
  });
});

describe('transmission', () => {
  it('doubles IAC on output and appends IAC EOR', () => {
    const { layer, sent } = harness();
    layer.sendRecord(Uint8Array.of(0x7d, 0xff, 0x40));
    expect(sent[0]).toEqual([0x7d, T.IAC, T.IAC, 0x40, T.IAC, T.EOR]);
  });

  it('sends Attn as IAC BREAK, per RFC 1576', () => {
    const { layer, sent } = harness();
    layer.sendAttn();
    expect(sent[0]).toEqual([T.IAC, T.BREAK]);
  });

  /**
   * TN3270E Attn, bound: `net_interrupt` (Common/telnet.c:3608-3622) sends `IAC IP`,
   * not `IAC BREAK`. `Session.sendAttn` picks which of the two this layer sends; this
   * layer just needs the second wire form to exist. See `Attn_action`, kybd.c:982-1002.
   */
  it('sends Attn as IAC IP on a TN3270E session, per RFC 2355 / Attn_action', () => {
    const { layer, sent } = harness();
    layer.sendInterrupt();
    expect(sent[0]).toEqual([T.IAC, T.IP]);
  });
});

describe('trace wiring', () => {
  it('records negotiation, record framing, and Attn through an attached Trace', () => {
    const sent: number[][] = [];
    const records: Uint8Array[] = [];
    const trace = new Trace({ enabled: true, clock: () => 0 });
    const layer = new TelnetLayer({
      write: (b) => sent.push(Array.from(b)),
      onRecord: (r) => records.push(r),
      trace,
    });

    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TERMINAL_TYPE));
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY));
    layer.receive(Uint8Array.of(0xf5, 0xc3, T.IAC, T.EOR));
    layer.sendRecord(Uint8Array.of(0x7d));
    layer.sendAttn();

    const lines = trace.lines();
    expect(lines.length).toBeGreaterThan(0);
    // At least one received line (negotiation) and one sent line (our WILL reply).
    expect(lines.some((l) => l.includes(' < '))).toBe(true);
    expect(lines.some((l) => l.includes(' > '))).toBe(true);
  });

  it('labels sendInterrupt "Attn (IAC IP)"', () => {
    const trace = new Trace({ enabled: true, clock: () => 0 });
    const layer = new TelnetLayer({
      write: () => {},
      onRecord: () => {},
      trace,
    });
    layer.sendInterrupt();
    expect(trace.lines().some((l) => l.includes('Attn (IAC IP)'))).toBe(true);
  });
});

describe('TN3270E telnet option (40)', () => {
  /** As `harness`, with TN3270E control and a subnegotiation-body collector. */
  function eHarness(tn3270eEnabled: boolean) {
    const sent: number[][] = [];
    const records: Uint8Array[] = [];
    const bodies: Uint8Array[] = [];
    /** One entry per onTn3270eDisabled call, so "how many times" is answerable. */
    const disabled: true[] = [];
    const layer = new TelnetLayer({
      write: (b) => sent.push(Array.from(b)),
      onRecord: (r) => records.push(r),
      terminalType: 'IBM-3278-2-E',
      tn3270eEnabled,
      onTn3270eSubneg: (body) => bodies.push(body),
      onTn3270eDisabled: () => { disabled.push(true); },
    });
    return { layer, sent, records, bodies, disabled };
  }

  it('answers DO TN3270E with WILL when enabled', () => {
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('answers DO TN3270E with WONT when disabled', () => {
    // What -tn3270e off and the N: prefix must produce, and what keeps this stage a
    // strict addition against the two Hercules hosts.
    const { layer, sent } = eHarness(false);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WONT, O.TN3270E]]);
  });

  it('defaults to enabled when the option is not passed at all', () => {
    const { layer, sent } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('does not re-answer a repeated DO, per RFC 854', () => {
    // "essential to prevent endless loops in the negotiation" -- the same guard the
    // other accepted options already have.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E, T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('hands a TN3270E subnegotiation body up with the option byte stripped', () => {
    const { layer, bodies } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.receive(Uint8Array.of(T.IAC, T.SB, O.TN3270E, 0x08, 0x02, T.IAC, T.SE));
    expect(bodies.map((b) => Array.from(b))).toEqual([[0x08, 0x02]]);
  });

  it('un-doubles IAC IAC inside a TN3270E subnegotiation body', () => {
    // The accumulator already does this for TERMINAL-TYPE; asserting it here keeps
    // the two paths from diverging, which is how a previous escaped-byte defect got in.
    const { layer, bodies } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.receive(Uint8Array.of(
      T.IAC, T.SB, O.TN3270E, 0x02, 0x04, T.IAC, T.IAC, 0x41, T.IAC, T.SE));
    expect(Array.from(bodies[0]!)).toEqual([0x02, 0x04, 0xff, 0x41]);
  });

  it('frames an outbound subnegotiation and doubles IAC in its body', () => {
    // RFC 855's last paragraph: a 0xff in a subnegotiation PARAMETER must be doubled.
    // The bracketing IAC SB and IAC SE are commands and stay single -- the same rule
    // the TERMINAL-TYPE path follows.
    const { layer, sent } = eHarness(true);
    layer.sendTn3270eSubneg(Uint8Array.of(0x02, 0x07, 0xff, 0x41));
    expect(sent).toEqual([[
      T.IAC, T.SB, O.TN3270E, 0x02, 0x07, T.IAC, T.IAC, 0x41, T.IAC, T.SE,
    ]]);
  });

  it('IS IN 3270 MODE ON TN3270E ALONE, with no BINARY or EOR negotiated', () => {
    // RFC 2355 §4: binary and EOR are IMPLIED by TN3270E, not negotiated -- "a party
    // to the negotiation that agrees to support TN3270E is automatically required to
    // support bi-directional binary and EOR transmissions." Measured: a harness
    // sending only DO TN3270E still gets records out of real s3270.
    //
    // Without this second route, every inbound byte of a TN3270E session is dropped
    // by storeRecordByte and every record discarded by flushRecord: a perfect
    // negotiation that renders nothing.
    const { layer } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(layer.is3270Mode()).toBe(false);   // agreed, but not yet negotiated
    layer.setTn3270eNegotiated(true);
    expect(layer.is3270Mode()).toBe(true);
  });

  it('delivers a record in TN3270E mode without BINARY or EOR', () => {
    // The end-to-end consequence of the gate above.
    const { layer, records } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    layer.receive(Uint8Array.of(0x00, 0x00, 0x00, 0x00, 0x00, 0xf5, T.IAC, T.EOR));
    expect(records.map((r) => Array.from(r))).toEqual([[0, 0, 0, 0, 0, 0xf5]]);
  });

  it('still reaches 3270 mode the classic way when TN3270E is absent', () => {
    // Regression guard: the Hercules path must be untouched by the widened gate.
    const { layer } = eHarness(true);
    layer.receive(Uint8Array.of(
      T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY,
      T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR,
    ));
    expect(layer.is3270Mode()).toBe(true);
  });

  it('refuseTn3270e sends WONT and drops back out of 3270 mode', () => {
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    expect(layer.is3270Mode()).toBe(true);
    sent.length = 0;
    layer.refuseTn3270e();
    expect(sent).toEqual([[T.IAC, T.WONT, O.TN3270E]]);
    expect(layer.is3270Mode()).toBe(false);
  });

  it('can still accept TN3270E again after a refusal', () => {
    // backoff_tn3270e clears myopts so the option could be renegotiated; ours must
    // not latch off, or a reconnect on the same layer would silently decline.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.refuseTn3270e();
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('CLEARS A COMPLETED NEGOTIATION when the host sends DONT for option 40', () => {
    // THE ASYMMETRY THIS CLOSES. refuseTn3270e() cleared `tn3270eNegotiated` and the
    // St.Dont arm did not, so a host withdrawing option 40 AFTER the negotiation
    // completed left that flag true with the option off — and the flag short-circuits
    // is3270Mode(), so we would have gone on prepending a 5-byte data header to a host
    // with no parser for it and stripping one from records that never carried it.
    //
    // Not a hypothetical arm: measured 2026-09-17, a real z/VM 4.4 answers our
    // `IAC WILL TN3270E` with `IAC DONT TN3270E` (docs/live-testing.md). There it
    // arrived before the negotiation completed, which is the only reason nothing broke.
    //
    // Driven with real bytes through receive() rather than by poking the field: the bug
    // WAS that the byte path skipped the teardown, so a test that called the teardown
    // itself could not have seen it.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    expect(layer.is3270Mode()).toBe(true);
    sent.length = 0;

    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.TN3270E));

    // THE CONSEQUENCE, not merely the flag: nothing in this test negotiated BINARY or
    // EOR (RFC 2355 §4 makes them implied by TN3270E), so with the short-circuit gone
    // the classic test underneath it must answer false.
    expect(layer.is3270Mode()).toBe(false);
    // ...and the wire reply, exactly once.
    expect(sent).toEqual([[T.IAC, T.WONT, O.TN3270E]]);
  });

  it('can negotiate TN3270E again after the host withdrew it', () => {
    // `myOpts` comes off in the same teardown, so the option is renegotiable rather
    // than latched — the same property the refusal path has, for the same reason.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.TN3270E));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('leaves the TN3270E negotiation ALONE on a DONT for another option', () => {
    // The transposition-shaped mistake a careless fix makes: clearing the flag for
    // every option that gets withdrawn, not just 40.
    const { layer, sent, disabled } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.SUPPRESS_GO_AHEAD));
    layer.setTn3270eNegotiated(true);
    sent.length = 0;

    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.SUPPRESS_GO_AHEAD));

    expect(sent).toEqual([[T.IAC, T.WONT, O.SUPPRESS_GO_AHEAD]]);
    expect(layer.is3270Mode()).toBe(true);
    expect(disabled).toEqual([]);
    // Option 40 is still ours, so a fresh DO is a REPEAT and RFC 854 says it goes
    // unanswered. That is what proves `myOpts` was not touched either.
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([]);
  });

  it('answers a DONT for an option 40 we never agreed with silence', () => {
    // The teardown is unconditional; the ACKNOWLEDGEMENT is not. RFC 854 requires that
    // a request to enter a mode we are already in go unacknowledged, "essential to
    // prevent endless loops in the negotiation", and x3270 guards the whole TNS_DONT
    // block with `if (myopts[c])` (Common/telnet.c:2039-2048).
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.TN3270E));
    expect(sent).toEqual([]);
    expect(layer.is3270Mode()).toBe(false);
  });

  it('tells its owner ONCE per teardown, by either route', () => {
    // `onTn3270eDisabled` is what carries the teardown up to Session.e, which is where
    // the header framing is actually decided. Both routes fire it because both run the
    // same private teardown — that is the property, and it is asserted rather than
    // assumed.
    const { layer, disabled } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    layer.receive(Uint8Array.of(T.IAC, T.DONT, O.TN3270E));
    expect(disabled).toEqual([true]);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.refuseTn3270e();
    expect(disabled).toEqual([true, true]);
  });

  it('setTn3270eNegotiated(false) runs the WHOLE teardown, not just the flag', () => {
    // There is no way through this class to clear the flag alone: `false` routes
    // through refuseTn3270e(), so the option and the host's picture of it come off
    // with it. A bare flag write would leave the host believing we still do option 40.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    sent.length = 0;
    layer.setTn3270eNegotiated(false);
    expect(sent).toEqual([[T.IAC, T.WONT, O.TN3270E]]);
    expect(layer.is3270Mode()).toBe(false);
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(sent).toEqual([[T.IAC, T.WILL, O.TN3270E]]);
  });

  it('TEARS TN3270E DOWN when the host sends WONT for option 40, not DONT', () => {
    // THE SAME ASYMMETRY AS THE `DONT` ARM ABOVE, REACHED BY A DIFFERENT BYTE, and it
    // was open until 2026-09-19. Option 40 is something WE do, so it lives in `myOpts`
    // and the `St.Wont` arm's `hisOpts.delete(c)` never matched it: a host withdrawing
    // it this way got no reply and no teardown at all, leaving `tn3270eNegotiated` true
    // with the option conceptually off. Found while adding the playback oracle's
    // `wont-tn3270e.trc` case, where our client receives `ff fc 28`, answers nothing,
    // and the host then drops the connection.
    //
    // x3270 CARRIES THIS AS A NAMED SPECIAL CASE, verbatim: "Ugly hack for hosts that
    // send WONT TN3270E instead of DONT TN3270E" (Common/telnet.c:1879-1889). So the
    // behavior is not our invention and the hosts that need it are real.
    //
    // THE REPLY IS `WONT`, NOT `DONT`, and that is the whole point of the special case:
    // `DONT` would be answering about what the HOST does, and this option is ours. The
    // reply says we stop doing it.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    expect(layer.is3270Mode()).toBe(true);
    sent.length = 0;

    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.TN3270E));

    // The CONSEQUENCE, not merely the flag: nothing here negotiated BINARY or EOR, so
    // with the short-circuit gone the classic test underneath must answer false.
    expect(layer.is3270Mode()).toBe(false);
    expect(sent).toEqual([[T.IAC, T.WONT, O.TN3270E]]);
  });

  it('tells its owner about a WONT teardown too, so the header framing comes off', () => {
    // `onTn3270eDisabled` is what reaches `Session.e`, which is the layer that actually
    // decides the 5-byte data header. A teardown this layer performs silently would
    // leave the framing on — the worse half of the bug the DONT arm had.
    const { layer, disabled } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.TN3270E));
    expect(disabled).toEqual([true]);
  });

  it('answers a WONT for an option 40 we never claimed with silence', () => {
    // Guarded on `myOpts` exactly as x3270 guards on `myopts[c]`, and for RFC 854's
    // loop rule: an unsolicited withdrawal of something we never claimed is not an
    // event to acknowledge.
    //
    // ONLY THE WIRE REPLY IS GUARDED. The teardown, and so `onTn3270eDisabled`, runs
    // either way — an earlier draft of this test asserted `disabled` stayed empty and
    // was WRONG about the design, not about the code. `disableTn3270e()` tears down
    // unconditionally and returns only whether a REPLY is owed, because `myOpts` and
    // `tn3270eNegotiated` are two records of one fact and guarding the teardown on the
    // first would leave the second stuck on precisely when they disagree — which is the
    // bug this whole arm exists to close. Verified against the `St.Dont` arm, which has
    // behaved this way since it was fixed: a `DONT` for an unclaimed option 40 likewise
    // sends nothing and still notifies once.
    const { layer, sent, disabled } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.TN3270E));
    expect(sent).toEqual([]);
    expect(disabled).toEqual([true]);
  });

  it('still answers a WONT for an option the HOST had agreed with DONT', () => {
    // THE ORDER OF THE TWO BRANCHES IS LOAD-BEARING. x3270 tests `hisopts[c]` FIRST and
    // only falls to the option-40 hack in its `else if`, so an option the host really
    // had agreed keeps the ordinary `DONT` acknowledgement. Getting this backwards would
    // answer `WONT` to a normal withdrawal — a protocol error on every other option.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.EOR));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.EOR));
    expect(sent).toEqual([[T.IAC, T.DONT, O.EOR]]);
  });

  it('leaves the TN3270E negotiation ALONE on a WONT for another option', () => {
    // The transposition-shaped mistake: tearing TN3270E down for whichever option got
    // withdrawn rather than only for 40. The mirror of the DONT arm's own guard test.
    //
    // THE OPTION MUST BE ONE THE HOST NEVER AGREED, and that is the whole difficulty of
    // writing this test. A first draft used an EOR the host HAD agreed, so
    // `hisOpts.delete` succeeded and the `else if` was never reached at all — dropping
    // the `c === O.TN3270E` guard entirely left that draft GREEN. Mutation-checked, so
    // this is measured rather than reasoned. An unagreed option is the only input that
    // falls through to the second branch and can therefore observe its guard.
    const { layer, disabled } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);

    // SUPPRESS_GO_AHEAD was never agreed by the host, so `hisOpts.delete` misses and
    // control reaches the option-40 branch with a non-40 option in hand.
    layer.receive(Uint8Array.of(T.IAC, T.WONT, O.SUPPRESS_GO_AHEAD));

    expect(layer.is3270Mode()).toBe(true);
    expect(disabled).toEqual([]);
  });

  it('never puts option 40 in hisOpts, which is WHY the two WONT branches cannot collide', () => {
    // THE `else if` IN THE `St.Wont` ARM IS UNFALSIFIABLE, and this test records the
    // reason rather than pretending to pin the ordering. Measured: rewriting it as two
    // independent `if`s leaves all tests green, and so does dropping the option-40 guard
    // in the second branch when driven with an option the host HAD agreed. That is not a
    // test gap — the two branches are mutually exclusive by construction, and this is
    // the construction.
    //
    // `onWill` admits ONLY BINARY and EOR to `hisOpts` (telnet.ts:446-455) and answers
    // every other option with an immediate DONT. Option 40 is something WE do, so it
    // lives in `myOpts` and can never be in `hisOpts` — therefore `hisOpts.delete(40)`
    // always misses and control always reaches the second branch for option 40, never
    // for anything the first branch handled.
    //
    // Pinning THIS is what makes the arm's structure safe to reason about: if a future
    // change ever admitted option 40 to `hisOpts`, the two branches WOULD collide, and
    // this test reddens rather than the collision being discovered on a live host.
    const { layer, sent } = eHarness(true);
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    layer.setTn3270eNegotiated(true);
    sent.length = 0;

    // A host volunteering `WILL TN3270E` is odd but legal. We refuse it outright.
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.TN3270E));

    expect(sent).toEqual([[T.IAC, T.DONT, O.TN3270E]]);
    // And refusing it left OUR side of option 40 untouched: still negotiated.
    expect(layer.is3270Mode()).toBe(true);
  });

  it('ignores a TN3270E subnegotiation when no consumer was wired', () => {
    // The replay path builds a layer without the callback; a subnegotiation arriving
    // there must be dropped rather than throwing on an undefined function.
    const { layer } = harness();
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.TN3270E));
    expect(() => layer.receive(
      Uint8Array.of(T.IAC, T.SB, O.TN3270E, 0x08, 0x02, T.IAC, T.SE))).not.toThrow();
  });
});

describe('NEW-ENVIRON telnet option (39)', () => {
  it('agrees to option 39 when variables are configured', () => {
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    expect(sent).toEqual([[T.IAC, T.WILL, O.NEW_ENVIRON]]);
  });

  it('REFUSES option 39 when nothing is configured', () => {
    // Dark by default, which is what keeps this feature's blast radius on the existing
    // negotiation tests at zero. A host offering it to a client with no device name and
    // no user has nothing to learn.
    const { layer, sent } = envHarness({});
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    expect(sent).toEqual([[T.IAC, T.WONT, O.NEW_ENVIRON]]);
  });

  it('does not re-acknowledge a repeated DO', () => {
    // RFC 854's loop rule, the same guard the other options carry.
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    sent.length = 0;
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    expect(sent).toEqual([]);
  });

  it('answers a host WILL for option 39 with DONT', () => {
    // NEW-ENVIRON is something WE do. A host offering to do it is refused. Asserted
    // rather than assumed, because the WONT TN3270E bug (e789b4f) was exactly a missing
    // case for an option in the wrong direction, and it was the third of that shape
    // here.
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.WILL, O.NEW_ENVIRON));
    expect(sent).toEqual([[T.IAC, T.DONT, O.NEW_ENVIRON]]);
  });

  it('answers a SEND for DEVNAME with a full IS reply, framed', () => {
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    sent.length = 0;
    layer.receive(Uint8Array.from([
      T.IAC, T.SB, O.NEW_ENVIRON, EnvironQual.SEND,
      EnvironGroup.USERVAR, ...a('DEVNAME'), T.IAC, T.SE,
    ]));
    expect(sent).toEqual([[
      T.IAC, T.SB, O.NEW_ENVIRON, EnvironQual.IS,
      EnvironGroup.USERVAR, ...a('DEVNAME'), EnvironGroup.VALUE, ...a('foo001'),
      T.IAC, T.SE,
    ]]);
  });

  it('ITERATES the device name across successive requests', () => {
    // The behavior the whole template mechanism exists for, driven through real bytes
    // rather than by calling DeviceName directly -- the delivery is what could break.
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    const ask = Uint8Array.from([
      T.IAC, T.SB, O.NEW_ENVIRON, EnvironQual.SEND,
      EnvironGroup.USERVAR, ...a('DEVNAME'), T.IAC, T.SE,
    ]);
    sent.length = 0;
    layer.receive(ask);
    layer.receive(ask);
    layer.receive(ask);
    // Each reply is a complete, self-contained frame -- `IAC SB NEW-ENVIRON IS USERVAR
    // "DEVNAME" VALUE <name> IAC SE` -- of exactly the length the fixed prefix and
    // suffix predict for a 6-byte name, so slicing by fixed offsets from each end is
    // safe here (unlike the plan's `indexOf(VALUE)`, which would misfire on a name or
    // value that legitimately contains the VALUE byte, and `length - 2`, which assumes
    // the frame ends `IAC SE` with nothing after -- true today because nothing here
    // ever emits a trailing annotation, but not a property of the frame shape itself).
    // The prefix is `IAC SB NEW-ENVIRON IS USERVAR "DEVNAME" VALUE` = 3 + 1 + 1 +
    // 7 + 1 = 13 bytes; the suffix is `IAC SE` = 2 bytes.
    const prefixLen = 3 + 1 + 1 + a('DEVNAME').length + 1;
    const names = sent.map((frame) => String.fromCharCode(
      ...frame.slice(prefixLen, frame.length - 2)));
    expect(names).toEqual(['foo001', 'foo002', 'foo003']);
  });

  it('drops a malformed SEND rather than replying', () => {
    const { layer, sent } = envHarness({ devname: 'foo===' });
    layer.receive(Uint8Array.of(T.IAC, T.DO, O.NEW_ENVIRON));
    sent.length = 0;
    // A name byte with no group byte ahead of it: parseEnvironSend returns null.
    layer.receive(Uint8Array.from([
      T.IAC, T.SB, O.NEW_ENVIRON, EnvironQual.SEND, ...a('DEVNAME'), T.IAC, T.SE,
    ]));
    expect(sent).toEqual([]);
  });
});
