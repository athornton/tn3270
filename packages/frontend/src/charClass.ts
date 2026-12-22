/**
 * Word classes for double-click selection: x3270's `char_class` table and its `reclass` parser.
 * x3270/select.c:176-210 (the table) and :247-311 (`reclass`), suite3270 4.5.
 *
 * Two cells are in the same word when their classes are equal. Code points of 0x100 and up are
 * each their own class (`ucs4_class`, select.c:314-317).
 */

/** x3270's default table, indexed by Latin-1 code point. Ported value for value, quirks included. */
export const DEFAULT_CHAR_CLASS: readonly number[] = Object.freeze([
  32, 1, 1, 1, 1, 1, 1, 1, 1, 32, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 58, 59, 60, 61, 62, 63,
  64, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 91, 92, 93, 94, 48,
  96, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 123, 124, 125, 126, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175,
  176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 178, 188, 189, 190, 191,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 215, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 247, 48, 48, 48, 48, 48, 48, 48, 48,
]);

/** A full 256-entry table: the default, or the default with `-cc` applied. */
export type CharClasses = readonly number[];

export function charClassOf(cp: number, classes: CharClasses = DEFAULT_CHAR_CLASS): number {
  return cp < 0x100 ? classes[cp]! : cp;
}

/**
 * `-cc`/`charClass`: `[low-]high:value[,...]`, every number 0-255. Returns a new table; throws
 * an error naming `-cc` on anything x3270's `reclass` would reach `fail:` for.
 */
export function parseCharClass(spec: string, base: CharClasses = DEFAULT_CHAR_CLASS): number[] {
  const out = [...base];
  const fail = (): never => { throw new Error(`-cc: cannot parse ${JSON.stringify(spec)}: want [low-]high:value[,...], each 0-255`); };
  let n = -1;
  let low = -1;
  let high = -1;
  for (let i = 0; ; i++) {
    const c = i < spec.length ? spec[i]! : '\0';
    if (c >= '0' && c <= '9') {
      n = (n === -1 ? 0 : n) * 10 + (c.charCodeAt(0) - 48);
      if (n > 255) fail();
    } else if (c === '-') {
      if (n === -1 || low !== -1) fail();
      low = n; n = -1;
    } else if (c === ':') {
      if (n === -1) fail();
      high = n; n = -1;
    } else if (c === ',' || c === '\0') {
      if (n === -1 || high === -1) fail();
      const value = n;
      if (low === -1) low = high;
      if (high < low) fail();
      for (let k = low; k <= high; k++) out[k] = value;
      n = -1; low = -1; high = -1;
      if (c === '\0') return out;
    } else {
      fail();
    }
  }
}
