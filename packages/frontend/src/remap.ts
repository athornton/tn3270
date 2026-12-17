/**
 * The ascii transfer remap: x3270's `remap_flag`, applied at the local-file boundary.
 *
 * In ascii mode the HOST converts EBCDIC to ASCII with IND$FILE's own fixed table, which knows
 * nothing about the session's code page. x3270 inverts that table (`I_ASC2FT`/`I_FT2ASC`, core's
 * `ft/indfileTables.ts`) and applies the page instead, writing the local file as UTF-8. So does
 * this, beside `lineEnds.ts` and in the same shape: `withRemap` wraps `TransferFiles`, and
 * `startTransfer` and the CLI's `Runner.transfer` apply it, so both engines and every front end
 * get the same bytes. The engines still move raw bytes.
 *
 * THE RULES ARE x3270's, read from its source, including two the design missed: DEL received is
 * a space, and U+007F sent is `?` (`unicode.c:525-594`). FOUR DELIBERATE DEPARTURES, each pinned
 * by `remap.test.ts`: NUL is sent as NUL (x3270's DFT sends `?`, its CUT a NUL); invalid UTF-8 is
 * decoded WHATWG-style, so the byte after a bad sequence survives (x3270 discards it); no NFC;
 * the whole file is decoded at once, because both engines take it up front.
 *
 * ORDER WITH LINE ENDS: callers wrap this OUTSIDE `withLineEnds`. On a send that is x3270's order
 * (`\n` is expanded on the raw byte, then remapped), which matters for U+008E: it remaps to a bare
 * LF and gets no CR. On a receive the order makes no difference; see the plan,
 * `docs/superpowers/plans/2026-12-17-transfer-remap.md`.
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
  // x3270's base table answers 0 below 0x41 except for 0x40, and EUO_BLANK_UNDEF writes 0 as a
  // space (unicode.c:531-561, :999-1003). Only c = 0x7F, DEL, lands here (e = 0x07).
  if (e < 0x41 && e !== 0x40) return ' ';
  return page.toUnicode(e);
}

/** Received bytes, as the UTF-8 the local file gets. */
export function remapFromHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  let out = '';
  for (const c of bytes) out += hostChar(c, page);
  return ENCODER.encode(out);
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

/** A local file's bytes, as the host-ASCII bytes to send. */
export function remapToHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  // A fresh decoder each call, so no state crosses files. `ignoreBOM`: x3270 does not strip one.
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  const out: number[] = [];
  for (const ch of text) {
    const e = hostEbcdic(ch, page);
    out.push(e === undefined ? QUESTION : I_FT2ASC[e]!);
  }
  return Uint8Array.from(out);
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
