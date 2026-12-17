/**
 * The ascii transfer remap: x3270's `remap_flag`, applied at the local-file boundary.
 *
 * In ascii mode the HOST converts EBCDIC to ASCII with IND$FILE's own fixed table, which knows
 * nothing about the session's code page. x3270 inverts that table (`I_ASC2FT`/`I_FT2ASC`, core's
 * `ft/indfileTables.ts`) and applies the page instead. So does this, beside `lineEnds.ts` and in
 * the same shape: `withRemap` wraps `TransferFiles`, for `startTransfer` and the CLI's
 * `Runner.transfer` to apply, so both engines and every front end end up moving the same bytes.
 * The engines themselves still move raw bytes.
 *
 * THE RULES ARE x3270's, read from its source, including two the design missed: DEL received is
 * a space, and U+007F sent is `?` (`unicode.c:525-594`).
 *
 * `remap.test.ts` pins where we read UTF-8 and plain code points rather than run x3270's own
 * local-encoding and DBCS machinery, which is NOT behaviour the design doc described: NUL is
 * sent as NUL (x3270's DFT send uses `e = 0` for both NUL and "unencodable", so it sends `?`;
 * its CUT send handles NUL separately and sends a NUL -- we take CUT's answer); invalid UTF-8 is
 * decoded WHATWG-style, one U+FFFD per maximal invalid subpart, so the byte after it survives,
 * where x3270's read loop stops the instant a sequence is invalid: the byte that exposed the
 * error is discarded along with every byte buffered before it, and the whole lot becomes one
 * literal `?` with nothing re-examined (`ft_dft.c:488-493`) -- and even that `?` can be thrown
 * away: a bad sequence immediately followed by a raw `\n`, with
 * `Cr` on, makes x3270 send CR LF for the `\n` from its one-byte ungetc cache (bypassing the
 * remap and the `?` both) and never emit the `?` at all (`ft_dft.c:471-516`); x3270 runs a DBCS
 * state machine on every page (`ft_dft.c:319-352`, `ft_cut.c:206-236`) -- host `0x0E` (SO) is
 * dropped and starts shift-out, each following byte PAIR becomes one space because no DBCS table
 * is loaded, and `0x0F` (SI) is dropped -- so x3270 turns cp037's `41 0E 41 42 0F 43` into `"A C"`;
 * we treat DBCS as out of scope, so `0x0E`/`0x0F` pass through as U+000E/U+000F and the bytes
 * between them map through the page normally, giving `"A\u000eAB\u000fC"` -- x3270's answer loses
 * the `4142`, ours does not; and we always write the local file as UTF-8, where x3270 writes
 * whatever the process locale's multibyte encoding is (`ft_multibyte_to_unicode`/
 * `ft_unicode_to_multibyte`), which on a typical Linux build is UTF-8 too but need not be.
 *
 * Two more differences are NOT departures from x3270, only from elsewhere: no NFC normalisation
 * (x3270's local read is `fgetc`, one byte at a time, and never normalises either -- `CodePage.
 * encode` does, for keyboard input, which is why this module calls `fromUnicode` directly instead)
 * and the whole file decoded in one pass with no state kept across frames (x3270 does the same,
 * one byte at a time inside one file handle; our two engines just happen to hold the whole file
 * in memory already -- see `transferRun.ts`/`runner.ts`, "TAKES THE BYTES UP FRONT").
 *
 * ORDER WITH LINE ENDS: callers wrap this OUTSIDE `withLineEnds`. On a send that is x3270's order
 * (`\n` is expanded on the raw byte, then remapped), which matters for U+008E: it remaps to a bare
 * LF and gets no CR. On a receive the order makes no difference.
 */
import { I_ASC2FT, I_FT2ASC, type CodePage } from '@tn3270/core';
import type { TransferFiles } from './transfer.js';

const QUESTION = 0x3f;
const ENCODER = new TextEncoder();

/** One host byte to its character (`ft_dft.c:353-372`). */
function hostChar(c: number, page: CodePage): string {
  if (c < 0x20 || (c >= 0x80 && c <= 0x9e)) return String.fromCodePoint(c);
  if (c === 0xff) return '\u009f';
  const e = I_ASC2FT[c]!;
  // x3270 treats an `e` below 0x41 (other than 0x40, space) as a space: `ebcdic_to_unicode`
  // (unicode.c:495) clears EUO_BLANK_UNDEF before dispatching to `ebcdic_base_to_unicode`, whose
  // default case therefore returns 0 rather than a space; `ebcdic_to_multibyte_x` then writes
  // that 0 as a space itself, using ITS OWN (uncleared) flags (unicode.c:999-1003). `I_ASC2FT[c]`
  // is below 0x41 for exactly one non-control host byte: `c = 0x7F` (DEL), where `e = 0x07`.
  if (e < 0x41 && e !== 0x40) return ' ';
  return page.toUnicode(e);
}

/** Each host byte's UTF-8 bytes on one page, built once and cached by page identity. */
const HOST_UTF8_CACHE = new WeakMap<CodePage, readonly Uint8Array[]>();

function hostUtf8Table(page: CodePage): readonly Uint8Array[] {
  const cached = HOST_UTF8_CACHE.get(page);
  if (cached) return cached;
  const table: Uint8Array[] = new Array(256);
  for (let c = 0; c < 256; c++) {
    const bytes = ENCODER.encode(hostChar(c, page));
    // Every character a 256-entry single-byte code page can name is in the BMP (`CodePage`'s own
    // constructor allows up to U+10FFFF, but none of the registered tables uses more than
    // U+2207 -- checked against every page in `remap.test.ts`), so UTF-8 never needs more than
    // 3 bytes here. If that ever changed, `remapFromHost`'s preallocation below would silently
    // truncate, so this is asserted rather than assumed.
    if (bytes.length > 3) {
      throw new Error(`remap: page ${page.name}'s host byte 0x${c.toString(16)} needs ${bytes.length} UTF-8 bytes`);
    }
    table[c] = bytes;
  }
  HOST_UTF8_CACHE.set(page, table);
  return table;
}

/**
 * Received bytes, as the UTF-8 the local file gets.
 *
 * Looks up each host byte's UTF-8 bytes in a per-page table (`hostUtf8Table`) instead of
 * building a one-character string and re-encoding it, and writes directly into one preallocated
 * buffer instead of growing a string one character at a time: measured (node --expose-gc,
 * outside this repo) on 10 MB of cp1141, that cut a ~1.2 s, ~390 MB run down to ~55 ms with the
 * output buffer as the only allocation beyond the input.
 */
export function remapFromHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  const table = hostUtf8Table(page);
  const out = new Uint8Array(bytes.length * 3); // each host byte is at most 3 UTF-8 bytes
  let o = 0;
  for (let i = 0; i < bytes.length; i++) {
    const cb = table[bytes[i]!]!;
    out[o] = cb[0]!;
    if (cb.length > 1) { out[o + 1] = cb[1]!; if (cb.length > 2) out[o + 2] = cb[2]!; }
    o += cb.length;
  }
  return out.subarray(0, o);
}

/**
 * One character to the EBCDIC byte the host should store, or `undefined` if the page has none.
 * `undefined`, NOT x3270's 0, so that NUL stays NUL (see the module comment).
 */
function hostEbcdic(ch: string, page: CodePage): number | undefined {
  const u = ch.codePointAt(0)!;
  if (u < 0x20 || (u >= 0x80 && u < 0x9f)) return I_ASC2FT[u]!;
  if (u === 0x9f) return 0xff;
  // x3270's unicode_to_ebcdic: a space is 0x40; otherwise only 0x41-0xFE are searched
  // (unicode.c:570-594). `fromUnicode` also knows the control bytes below 0x40 (U+007F is 0x07)
  // and answers SUB for no match, so both are filtered by range here.
  const e = page.fromUnicode(ch);
  return e === 0x40 || (e >= 0x41 && e <= 0xfe) ? e : undefined;
}

/**
 * A local file's bytes, as the host-ASCII bytes to send.
 *
 * One output byte per code point, so `text.length` (UTF-16 code units, counting a surrogate
 * pair twice) is a safe upper bound for a preallocated buffer -- cheaper than pushing onto a
 * plain array and letting `Uint8Array.from` copy it again at the end.
 */
export function remapToHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  // A fresh decoder each call, so no state crosses files. `ignoreBOM`: x3270 does not strip one.
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  const out = new Uint8Array(text.length);
  let o = 0;
  for (const ch of text) {
    const e = hostEbcdic(ch, page);
    out[o++] = e === undefined ? QUESTION : I_FT2ASC[e]!;
  }
  return out.subarray(0, o);
}

/** `files` with the remap applied: a read through `remapToHost`, a write or append through `remapFromHost`. */
export function withRemap(files: TransferFiles, page: CodePage): TransferFiles {
  return {
    exists: (path) => files.exists(path),
    read: (path) => remapToHost(files.read(path), page),
    write: (path, bytes) => { files.write(path, remapFromHost(bytes, page)); },
    append: (path, bytes) => { files.append(path, remapFromHost(bytes, page)); },
  };
}
