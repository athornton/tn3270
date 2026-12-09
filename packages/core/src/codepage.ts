import { PAGES, ALIASES } from './codepages/index.js';

export { MENU as CODE_PAGE_MENU } from './codepages/index.js';

/** EBCDIC substitute character — used for anything we cannot map. */
const EBCDIC_SUB = 0x3f;

/** x3270's DEFAULT_CGEN (Common/codepage.c:72): the GCSGID half a 16-bit CGCSGID gets. */
export const DEFAULT_CGEN = 0x02b90000;

/** x3270's rule for a CGCSGID that fits in 16 bits: OR in DEFAULT_CGEN (codepage.c:181-185). */
function withDefaultCgen(cgcsgid: number): number {
  return (cgcsgid & ~0xffff) === 0 ? (DEFAULT_CGEN | cgcsgid) >>> 0 : cgcsgid;
}

/**
 * A CGCSGID as x3270's `set_cgcsgid` reads one (codepage.c:172-190): `strtoul(spec, &ptr, 0)` —
 * C's `isspace` leading whitespace, then an optional `+`, then decimal, `0x` hex or leading-0
 * octal, the whole string consumed, nonzero; then the 16-bit rule. Two deliberate refusals,
 * where we are NOT just mirroring strtoul: a leading `-` is rejected rather than accepted and
 * negated to a huge unsigned wraparound value (x3270 would do that; we never want it), and a
 * value above 0xffffffff is rejected to hold `CodePage.cgcsgid`'s 32-bit invariant, where a
 * 64-bit `strtoul` would accept one. Shared by the page table and `-sbcscgcsgid`.
 */
export function parseCgcsgid(spec: string): number | undefined {
  // C's isspace (LC_ALL=C): space, \t, \n, \v, \f, \r.
  let s = spec.replace(/^[ \t\n\v\f\r]+/, '');
  if (s.startsWith('+')) s = s.slice(1);
  let n: number;
  if (/^0[xX][0-9a-fA-F]+$/.test(s)) n = parseInt(s.slice(2), 16);
  else if (/^0[0-7]+$/.test(s)) n = parseInt(s.slice(1), 8);
  else if (/^[1-9][0-9]*$/.test(s)) n = parseInt(s, 10);
  else return undefined;
  if (n === 0 || n > 0xffffffff) return undefined;
  return withDefaultCgen(n);
}

export interface CodePageMeta {
  /** x3270's host code page number (`uni_t.host_codepage`); About prints it. */
  readonly hostCodePage?: string;
  /** NEW-ENVIRON KBDTYPE; absent means the variable is sent as `*SYSVAL`, x3270's own fallback. */
  readonly kybdtype?: string;
}

/**
 * A single-byte EBCDIC code page. Table-driven so that CP285, CP297, CP500 and
 * friends are data files rather than code changes.
 */
export class CodePage {
  readonly name: string;
  /**
   * The full 32-bit CGCSGID: GCSGID in the high half, CPGID in the low. A 16-bit value given to the
   * constructor gets DEFAULT_CGEN, as x3270 gives every page (codepage.c:181-182), so cp037's 37 is
   * 0x02b90025. NEW-ENVIRON sends both halves and the Character Sets query reply all four bytes.
   */
  readonly cgcsgid: number;
  readonly hostCodePage: string;
  readonly kybdtype: string | undefined;
  private readonly toUni: readonly number[];
  private readonly fromUni: Map<number, number>;

  constructor(name: string, toUnicodeTable: readonly number[], cgcsgid: number, meta: CodePageMeta = {}) {
    if (!Number.isInteger(cgcsgid) || cgcsgid < 0 || cgcsgid > 0xffffffff) {
      throw new Error(`code page ${name}: cgcsgid is not a 32-bit unsigned integer: ${cgcsgid}`);
    }
    if (toUnicodeTable.length !== 256) {
      throw new Error(`code page ${name}: table must have 256 entries, got ${toUnicodeTable.length}`);
    }
    for (let b = 0; b < 256; b++) {
      const cp = toUnicodeTable[b]!;
      if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) {
        throw new Error(
          `code page ${name}: entry for byte 0x${b.toString(16).padStart(2, '0')} is not a valid code point: ${cp}`,
        );
      }
    }
    this.name = name;
    this.cgcsgid = withDefaultCgen(cgcsgid);
    this.hostCodePage = meta.hostCodePage ?? String(cgcsgid & 0xffff);
    this.kybdtype = meta.kybdtype;
    this.toUni = toUnicodeTable;
    this.fromUni = new Map();
    // Iterate high to low so the lowest EBCDIC byte is written last and
    // therefore wins, for any Unicode char with more than one representation.
    // Deterministic.
    for (let b = 255; b >= 0; b--) {
      this.fromUni.set(toUnicodeTable[b]!, b);
    }
  }

  /** The same page reporting another CGCSGID: `-sbcscgcsgid` (x3270's sbcsCgcsgid, codepage.c:152-154). */
  withCgcsgid(cgcsgid: number): CodePage {
    return new CodePage(this.name, this.toUni, cgcsgid, {
      hostCodePage: this.hostCodePage, ...(this.kybdtype !== undefined ? { kybdtype: this.kybdtype } : {}),
    });
  }

  /** EBCDIC byte to a single-character string. */
  toUnicode(byte: number): string {
    const cp = this.toUni[byte & 0xff];
    return String.fromCodePoint(cp!);
  }

  /** A single character to its EBCDIC byte, or the substitute if unmappable. */
  fromUnicode(char: string): number {
    const cp = char.codePointAt(0);
    if (cp === undefined) return EBCDIC_SUB;
    return this.fromUni.get(cp) ?? EBCDIC_SUB;
  }

  decode(bytes: Uint8Array): string {
    let out = '';
    for (const b of bytes) out += this.toUnicode(b);
    return out;
  }

  encode(text: string): Uint8Array {
    // Normalize to NFC first: decomposed input (e.g. macOS keyboard/paste
    // delivering 'e' + combining acute instead of precomposed 'e-acute')
    // would otherwise expand to two cells for one visible character and
    // shift every following column.
    const chars = Array.from(text.normalize('NFC'));
    const out = new Uint8Array(chars.length);
    for (let i = 0; i < chars.length; i++) out[i] = this.fromUnicode(chars[i]!);
    return out;
  }
}

function parseCgcsgidOrThrow(name: string, spec: string): number {
  const n = parseCgcsgid(spec);
  if (n === undefined) throw new Error(`code page ${name}: x3270's CGCSGID '${spec}' does not parse`);
  return n;
}

/** Registry, every x3270 single-byte page by canonical name, the default first (codepages/index.ts). */
export const CODE_PAGES: ReadonlyMap<string, CodePage> = new Map(PAGES.map((p) => [p.name, new CodePage(
  p.name, p.table, parseCgcsgidOrThrow(p.name, p.cgcsgid), { hostCodePage: p.hostCodePage, kybdtype: p.kybdtype },
)]));

export const cp037 = CODE_PAGES.get('cp037')!;

/** x3270's default (`Common/codepage.c:358`). */
export const bracket = CODE_PAGES.get('bracket')!;

/** The page a session uses when none is chosen: x3270's default. */
export const DEFAULT_CODE_PAGE = bracket;

/** Canonical names, default first: what `-codepage` accepts besides the aliases. */
export const CODE_PAGE_NAMES: readonly string[] = [...CODE_PAGES.keys()];

/** A page by canonical name or x3270 alias, ignoring case. Throws, remedy first, if unknown. */
export function resolveCodePage(name: string): CodePage {
  // All digits gets a 'cp' prefix first, so '037' -> 'cp037' and '37' -> 'cp37' -> alias
  // (x3270 canonical_codepage, Common/unicode.c:791-793; set_uni :685-687). Case is ignored
  // as set_uni's strcasecmp ignores it (:691, :702).
  const lower = name.toLowerCase();
  const key = /^[0-9]+$/.test(lower) ? `cp${lower}` : lower;
  const cp = CODE_PAGES.get(ALIASES.get(key) ?? key);
  if (!cp) throw new Error(`use -codepage help to list code pages (got '${name}')`);
  return cp;
}
