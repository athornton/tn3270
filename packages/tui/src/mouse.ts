/**
 * xterm mouse reporting in SGR form (mode 1006), as c3270 gets it from ncurses.
 * A report is `ESC [ < b ; x ; y` then `M` (press) or `m` (release); x and y are 1-based.
 * Variable length, so it is matched here, ahead of the key table, as `printableRun` is.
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
 * 3-byte `ESC [ <` prefix, and only claims PARTIAL once that whole prefix has
 * arrived, which no bound key's sequence starts with (verified by reading
 * `keymap.ts`'s `TABLE`: every CSI row's third byte is a digit or a letter in
 * `A B C D H Z`, never `<`). That also means a lone `\x1b` or a plain `\x1b[`
 * reaches `lookup` as before, unexamined by this function.
 */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';

export interface MouseReport { button: number; x: number; y: number; release: boolean }

/** A longer run than this without a final byte is not a report we will finish. */
const MAX_REPORT = 32;

const PREFIX = [0x1b, 0x5b, 0x3c]; // ESC [ <

/**
 * `null`: not a report (let the key scan have it -- see the header note for why
 * that also covers every input shorter than the full `ESC [ <` prefix).
 * `'partial'`: the `ESC [ <` prefix is present and no final byte has arrived yet.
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
