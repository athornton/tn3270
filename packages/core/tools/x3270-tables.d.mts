/** Types for `x3270-tables.mjs`, so the tests that import it are typechecked. */
export interface UniEntry {
  name: string;
  /** EBCDIC 0x41..0xFE, 190 entries; 0 means undefined. */
  codes: number[];
  hostCodePage: string;
  cgcsgid: string;
  dbcs: boolean;
  kybdtype: string;
}
export interface Alias { alias: string; canon: string }
export function parseUnicodeC(text: string): { pages: UniEntry[]; aliases: Alias[] };
export interface MenuLine { label: string; name: string }
export function parseCharsetList(text: string): MenuLine[];
