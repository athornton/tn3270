/**
 * Word classes for double-click selection: x3270's `char_class` table and its `reclass` parser.
 * x3270/select.c:176-210 (the table) and :247-311 (`reclass`), suite3270 4.5.
 *
 * Two cells are in the same word when their classes are equal. Code points of 0x100 and up are
 * each their own class (`ucs4_class`, select.c:314-317).
 */

/**
 * A full 256-entry table: the default, or the default with `-cc` applied. Every table this
 * module hands out or accepts -- `DEFAULT_CHAR_CLASS` and `parseCharClass`'s return value --
 * has exactly 256 entries; a caller building its own table for `charClassOf` must supply all 256
 * too, since `charClassOf` indexes it directly with no bounds check.
 */
export type CharClasses = readonly number[];

/** x3270's default table, indexed by Latin-1 code point. Ported value for value, quirks included. */
export const DEFAULT_CHAR_CLASS: CharClasses = Object.freeze([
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

/**
 * x3270's `url_char_class` (select.c): the table `select_word_x` uses when isolating a URL
 * (Select URL, piece C2) instead of `DEFAULT_CHAR_CLASS`. Ported value for value. It differs from
 * `DEFAULT_CHAR_CLASS` only where x3270 widens a punctuation class to 48 (the letters/digits
 * class) so a URL's `%`, `&`, `.`, `/` and `?` stay inside the same word as the scheme and host;
 * `<`, `>`, `"` and the quoting characters keep their own classes so a URL embedded in HTML or a
 * quoted string still stops there.
 */
export const URL_CHAR_CLASS: CharClasses = Object.freeze([
  32, 1, 1, 1, 1, 1, 1, 1, 1, 32, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 33, 34, 35, 36, 48, 48, 39, 40, 41, 42, 43, 44, 45, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 59, 60, 61, 62, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 92, 48, 94, 48,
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

/**
 * x3270's `ucs4_class` (select.c:314-317): the table's entry for code points below 0x100, the
 * code point itself for everything at or above it. `cp` must be a non-negative integer.
 */
export function charClassOf(cp: number, classes: CharClasses = DEFAULT_CHAR_CLASS): number {
  return cp < 0x100 ? classes[cp]! : cp;
}

/**
 * `-cc`/`charClass`: `[low-]high:value[,...]`, every number 0-255. Returns a new table built
 * from `DEFAULT_CHAR_CLASS`; throws an error naming `-cc` on anything x3270's `reclass` would
 * reach `fail:` for.
 *
 * DELIBERATE DEPARTURE FROM x3270, pinned by `charClass.test.ts`: x3270's `reclass` pops an
 * error (`popup_an_error`, select.c:309) and keeps whatever entries it had already applied from
 * earlier, well-formed clauses before the bad one -- there is no rollback. This throws instead
 * and applies nothing: a malformed `-cc` is a startup error, not a partially-applied table.
 */
export function parseCharClass(spec: string): number[] {
  const out = [...DEFAULT_CHAR_CLASS];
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
