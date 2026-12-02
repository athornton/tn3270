/**
 * The emulator fonts: their names, their menu labels, and the one parser for a font flag.
 *
 * THE ONE LIST. The atlas bake, `readAtlas`, the GUI's View -> Font menu and ladder, the GUI's and
 * the web gateway's `-efont`, and the `efont` preference all name a font, and every one of them
 * takes the name from here. A second, retyped list is how a font gets baked and never offered, or
 * offered and never baked.
 *
 * THE ORDER IS x3270's MENU ORDER, NOT SIZE ORDER: `x3270/fb-x3270:151-158`
 * (`x3270.emulatorFontList`) lists `3270` first and then the six others smallest to largest, and
 * View -> Font copies it. Size order belongs to the ladder (`packages/gui/src/fontLadder.ts`), which
 * sorts by cell size itself and must not lean on this order.
 *
 * THE LABELS ARE x3270's OWN, character for character, from the same lines. They are what an
 * x3270 user already knows, and they are why `3270` says "14 point": x3270 calls it that.
 *
 * BROWSER-SAFE: this module imports nothing, so it can sit in any graph, the renderer's included.
 * No browser module imports it today, so it is NOT in `BROWSER_MODULES` (assets.ts); the menu and
 * both `-efont` parsers run in Node. `fonts.test.ts` pins the no-import property on the built file.
 */
export const FONT_NAMES = Object.freeze(
  ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32'] as const,
);

export type FontName = typeof FONT_NAMES[number];

/** The font drawn when none is chosen: today's look, unchanged (spec Decision 4). */
export const DEFAULT_FONT: FontName = '3270';

/** x3270's own menu labels (x3270/fb-x3270:151-158). */
export const FONT_LABELS: Readonly<Record<FontName, string>> = Object.freeze({
  '3270': '3270 Font (14 point)',
  '3270gt8': '8-point Font',
  '3270-12': '12-point Font',
  '3270gt16': '16-point Font',
  '3270-20': '20-point Font',
  '3270gt24': '24-point Font',
  '3270gt32': '32-point Font',
});

/**
 * True for exactly the seven names. A membership test on the LIST, not `s in FONT_LABELS`: `in`
 * walks the prototype chain, so `'constructor'` and `'toString'` would pass as font names.
 */
export function isFontName(s: string): s is FontName {
  return (FONT_NAMES as readonly string[]).includes(s);
}

/**
 * Validate a font flag's value. Throws a plain `Error` naming the flag, all seven names and the
 * rejected value; each front end wraps it in its own usage error, so this module needs none of
 * theirs. Case-sensitive, as x3270's font names are: `3270GT8` is not a font.
 */
export function parseFontName(value: string, flag = '-efont'): FontName {
  if (isFontName(value)) return value;
  throw new Error(`${flag} takes one of ${FONT_NAMES.join(', ')}, not ${JSON.stringify(value)}`);
}
