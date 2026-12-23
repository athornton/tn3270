/**
 * xterm mouse reporting in SGR form (mode 1006), as c3270 gets it from ncurses.
 * A report is `ESC [ < b ; x ; y` then `M` (press) or `m` (release); x and y are 1-based.
 * Variable length, so it is matched here, ahead of the key table, as `printableRun` is.
 *
 * ## AND IN X10 FORM, BECAUSE `MOUSE_ON` ALSO TURNS ON MODE 1000
 *
 * A terminal that knows 1000 but not 1006 reports in the original encoding, `ESC [ M`
 * then three bytes Cb Cx Cy, each the value plus 32 (xterm's ctlseqs, "Normal tracking
 * mode": "the low two bits of Cb encode button information: 0=MB1 pressed, 1=MB2 pressed,
 * 2=MB3 pressed, and 3=release", modifiers "4=Shift, 8=Meta, and 16=Control" added in,
 * wheel buttons as 64 plus the code with no release reported; Cx and Cy are "encoded as in
 * X10 mode", upper left 1,1, so a coordinate past 223 cannot be sent). Without this the
 * key scan dropped `ESC [ M` as an impossible prefix and TYPED the three bytes after it.
 * No key binding starts with `ESC [ M` (checked against `TERMINAL_BINDINGS`: every CSI
 * row's third byte is a digit or one of `A B C D H Z`), so claiming it takes nothing.
 *
 * An X10 RELEASE NAMES NO BUTTON (code 3), so it decodes with `anyButton` set and `button`
 * holding only the modifier bits; `app.ts` resolves it against the last press it saw.
 *
 * ## WHY A LONE `ESC` AND `ESC [` ARE `null`, NOT `'partial'`
 *
 * `app.ts`'s `pump()` already owns prefix timing for the key scan: `lookup`
 * (`packages/frontend/src/keymap.ts`) returns its own `PARTIAL` for a lone `\x1b`
 * -- which arms a timer that PROMOTES it to a PA prefix on expiry -- and for
 * `\x1b[` -- which is a live prefix of every CSI key in the table (arrows, Home,
 * `kdch1`, PF5-12, the `;2` shifted-PF rows). If this recognizer also called a
 * 1- or 2-byte input "partial", `app.ts`'s wiring would have to decide whose
 * partial wins and whose timer fires, second-guessing a decision `pump()`
 * already makes correctly. So this module stays out of it entirely: it returns
 * `null` -- "not a report, not my bytes" -- for anything shorter than the full
 * 3-byte `ESC [ <` prefix (or X10's `ESC [ M`), and only claims PARTIAL once that whole
 * prefix has arrived, which no bound key's sequence starts with (verified by reading
 * `keymap.ts`'s `TABLE`: every CSI row's third byte is a digit or a letter in
 * `A B C D H Z`, never `<`). That also means a lone `\x1b` or a plain `\x1b[`
 * reaches `lookup` as before, unexamined by this function.
 */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';

export interface MouseReport {
  /** SGR's button value: 0-2 plus 4/8/16 for Shift/Meta/Ctrl, 64 and up for the wheel. */
  button: number;
  x: number;
  y: number;
  release: boolean;
  /**
   * An X10 release, which says a button went up but not which: `button` is then only the
   * modifier bits. Absent on every SGR report, and on an X10 press.
   */
  anyButton?: true;
}

/** A longer run than this without a final byte is not a report we will finish. */
const MAX_REPORT = 32;

const PREFIX = [0x1b, 0x5b, 0x3c]; // ESC [ <
const X10_FINAL = 0x4d;             // the M of ESC [ M
/** `ESC [ M` and its three bytes. */
const X10_LENGTH = 6;
/** Cb, Cx and Cy each carry their value plus this. */
const X10_OFFSET = 32;

/**
 * `null`: not a report (let the key scan have it -- see the header note for why
 * that also covers every input shorter than the full `ESC [ <` prefix).
 * `'partial'`: the `ESC [ <` prefix is present and no final byte has arrived yet, or
 * `ESC [ M` is and its three bytes have not.
 * Otherwise the bytes to consume, and the report, or `undefined` for a malformed
 * one consumed whole (so a stray `[` from a broken report is never typed).
 */
export function matchMouseReport(
  bytes: Uint8Array,
): { length: number; report: MouseReport | undefined } | 'partial' | null {
  // Shorter than the full prefix: not this module's bytes, regardless of what
  // those bytes are. A lone ESC or ESC [ goes back to the key scan, which owns
  // their timing already.
  if (bytes.length < PREFIX.length) return null;
  if (bytes[0] === PREFIX[0] && bytes[1] === PREFIX[1] && bytes[2] === X10_FINAL) return matchX10(bytes);
  for (let i = 0; i < PREFIX.length; i++) {
    if (bytes[i] !== PREFIX[i]) return null;
  }

  for (let i = PREFIX.length; i < bytes.length && i < MAX_REPORT; i++) {
    const c = bytes[i]!;
    if (c === 0x4d || c === 0x6d) {                   // M, m
      const body = String.fromCharCode(...bytes.subarray(PREFIX.length, i));
      const m = /^(\d+);(\d+);(\d+)$/.exec(body);
      const report = m === null
        ? undefined
        : { button: Number(m[1]), x: Number(m[2]), y: Number(m[3]), release: c === 0x6d };
      return { length: i + 1, report };
    }
    if (!((c >= 0x30 && c <= 0x39) || c === 0x3b)) {   // not a digit or ;
      return { length: i + 1, report: undefined };
    }
  }
  return bytes.length >= MAX_REPORT ? { length: MAX_REPORT, report: undefined } : 'partial';
}

/**
 * `ESC [ M Cb Cx Cy`: always six bytes, consumed whole whatever they hold, so none is ever
 * typed. A coordinate byte below 32 (a terminal sending 0 for "past 223") decodes to 0 or less,
 * which the click resolver drops as off the screen.
 */
function matchX10(bytes: Uint8Array): { length: number; report: MouseReport } | 'partial' {
  if (bytes.length < X10_LENGTH) return 'partial';
  const cb = bytes[3]! - X10_OFFSET;
  const x = bytes[4]! - X10_OFFSET;
  const y = bytes[5]! - X10_OFFSET;
  const report: MouseReport = (cb & 3) === 3
    ? { button: cb & ~3, x, y, release: true, anyButton: true }
    : { button: cb, x, y, release: false };
  return { length: X10_LENGTH, report };
}
