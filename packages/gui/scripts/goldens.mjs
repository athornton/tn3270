/**
 * The screenshot goldens: WHAT is photographed (`CASES`), WHERE the goldens live (`GOLDEN_DIR`),
 * and the PNG readers: `pngShape`, which both `shot.mjs` and `web/scripts/browser-shot.mjs` judge a
 * capture with, and `pngCrop`, which `gui/test/goldens.test.ts` reads the APL goldens' cells with.
 * Both are `scripts/smoke-lib.mjs`'s `decodePng`, which `install-smoke` and `package-checks`
 * already judge the same goldens with, so there is one PNG decoder, not two.
 *
 * NOT A HARNESS: importing it starts nothing, which is why `goldens.test.ts` can pin the case list
 * exactly and why `packages/core/test/workflow.test.ts` lists it in `NOT_HARNESSES`.
 *
 * ## EACH CASE STATES THE SIZE IT MUST DRAW
 *
 * 80 columns x the cell width by 25 rows (24 + OIA) x the cell height, at the case's scale. A
 * capture of any other size is a wrong font, a wrong scale or a clamped window, and `shot.mjs`
 * says so instead of "pixels differ".
 *
 * ## THE SCREEN STAYS 1280x1024 (MEASURED 2026-12-01)
 *
 * Under Xvfb with no window manager -- the harness's own and CI's `xvfb-run` -- a 1440x800 window
 * (3270gt32 at 1x) on a 1280x1024 screen captured the same raw-bitmap hash as on 1440x900,
 * 1600x900 and 1600x1000 screens. A larger screen was therefore not needed, and it would not be
 * free: from 1920 wide, Fit draws the two oldest goldens at scale 2 (1440x700). If `size` ever
 * disagrees on another box, measure the window before changing anything here.
 *
 * ## EVERY FONT AT -scale 1, NOT AT FIT
 *
 * Fit depends on the screen (80% of it). `-scale 1` does not, as long as the window may exceed the
 * screen (above). `synthetic-ispf-font-3270` must equal `synthetic-ispf` byte for byte: on this
 * screen Fit IS 1 for 720x350, and 3270 is the default font. `goldens.test.ts` pins that.
 *
 * ## APL IN THREE FONTS
 *
 * `synthetic-apl-glyphs.trace` sends APL and a line-drawing box behind Graphic Escapes, which draw
 * from page 1 (x3270/screen.c:1442-1446). Only 3270 has APL; the others borrow it at bake time
 * (`canvas/src/fillGlyph.ts`). 3270 is the reference, 3270gt16 the EXACT half of the fill rule
 * (9x14 fits 9x16 at 1x, on the baseline), 3270gt24 the STRETCH half (no whole k gives 9k = 14).
 * `goldens.test.ts` checks the committed PNGs' cells against the BDFs and `fillGlyph`, so these
 * goldens are not merely whatever the first `--update` drew.
 *
 * The names are final: Task 13's `font-ladder.mjs` looks `synthetic-ispf-font-3270gt16` and
 * `synthetic-ispf-font-3270-20` up here by name, and `browser-shot.mjs` compares against
 * `synthetic-ispf` and `synthetic-ispf-font-3270-20`.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Node built-ins only, and its top level only defines constants: importing it starts nothing.
import { decodePng } from '../../../scripts/smoke-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const traces = join(here, '..', '..', 'fixtures', 'traces');

export const GOLDEN_DIR = join(here, '..', 'test', 'golden');

const ISPF = join(traces, 'synthetic-ispf-like.trace');
const APL = join(traces, 'synthetic-apl-glyphs.trace');

export const CASES = [
  {
    name: 'synthetic-ispf',
    trace: ISPF,
    // Not a real host: the trace is replayed, so nothing is dialled. A parseable target is
    // still required because the host argument is mandatory in every front end.
    host: '127.0.0.1:1',
    size: '720x350',
    // no extraArgv: draws the readable 'default' scheme
  },
  {
    name: 'synthetic-ispf-green',
    trace: ISPF,
    host: '127.0.0.1:3270',
    size: '720x350',
    extraArgv: ['-scheme', 'green'],
  },
  // The replay trace in each of x3270's seven fonts, in FONT_NAMES order.
  { name: 'synthetic-ispf-font-3270', trace: ISPF, host: '127.0.0.1:1', size: '720x350', extraArgv: ['-efont', '3270', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt8', trace: ISPF, host: '127.0.0.1:1', size: '400x200', extraArgv: ['-efont', '3270gt8', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270-12', trace: ISPF, host: '127.0.0.1:1', size: '560x300', extraArgv: ['-efont', '3270-12', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt16', trace: ISPF, host: '127.0.0.1:1', size: '720x400', extraArgv: ['-efont', '3270gt16', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270-20', trace: ISPF, host: '127.0.0.1:1', size: '800x500', extraArgv: ['-efont', '3270-20', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt24', trace: ISPF, host: '127.0.0.1:1', size: '1120x600', extraArgv: ['-efont', '3270gt24', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt32', trace: ISPF, host: '127.0.0.1:1', size: '1440x800', extraArgv: ['-efont', '3270gt32', '-scale', '1'] },
  // APL behind Graphic Escapes: native in 3270, filled exactly in 3270gt16, stretched in 3270gt24.
  { name: 'synthetic-apl-font-3270', trace: APL, host: '127.0.0.1:1', size: '720x350', extraArgv: ['-efont', '3270', '-scale', '1'] },
  { name: 'synthetic-apl-font-3270gt16', trace: APL, host: '127.0.0.1:1', size: '720x400', extraArgv: ['-efont', '3270gt16', '-scale', '1'] },
  { name: 'synthetic-apl-font-3270gt24', trace: APL, host: '127.0.0.1:1', size: '1120x600', extraArgv: ['-efont', '3270gt24', '-scale', '1'] },
];

/*
  A THIRD CASE, `synthetic-ispf-keypad`, WAS HERE AND IS GONE, 2026-10-06.

  It pressed Ctrl+K and photographed the canvas-drawn keypad, and its own comment recorded the
  measurement that made it worth having: deleting the chord made the capture byte-identical to
  `synthetic-ispf`, so the case really did check something new.

  IT CANNOT BE REWRITTEN OR MOVED, which is why the golden PNG was deleted rather than
  regenerated. Ctrl+K now opens a separate `BrowserWindow`; `capturePage()` here photographs the
  TERMINAL window, which looks exactly like `synthetic-ispf` whether the keypad is open or not. A
  capture of the keypad window would be a picture of HTML controls rendered by system fonts --
  machine-dependent, which is the one thing that stops a golden reproducing, and the reason this
  project blits its own atlas instead of calling `fillText`.

  WHAT REPLACED ITS COVERAGE, stated so the loss is not mistaken for a gap: `clicks.mjs` proves
  all nine sampled buttons reach the right action through real DOM clicks, and
  `canvas/test/keypadUi.test.ts` pins all 48 label/action pairs. Neither is a pixel test. The
  keypad's APPEARANCE is now unverified by machine, which is accepted: it is HTML, and the user's
  objection to the old one was precisely that it did not look like HTML.
*/

/**
 * A PNG's size and how many distinct colours it has (alpha ignored: `decodePng`'s pixels are
 * `r,g,b`). This replaces the old 1500-byte "blank" floor, which MEASURED wrong at the font sizes.
 * A renderer that threw captured 723 bytes at 400x200 and 5,210 at 1440x800, while the real
 * 3270gt8 screen is 1,114. Both blank captures have ONE colour, and every real screen has 3 to 5.
 *
 * Takes a PATH, as `decodePng` does. It throws `CheckFailed` (an `Error`) on anything but 8-bit
 * RGB/RGBA, not interlaced, rather than misreading it.
 */
export function pngShape(path) {
  const { width, height, px } = decodePng(path);
  return { width, height, colours: new Set(px.flat()).size };
}

/**
 * The `width` x `height` rectangle at (`x`, `y`) of a PNG, row by row, each pixel an `r,g,b`
 * string as `decodePng` gives it. Throws rather than returning a short rectangle when it is not
 * wholly inside the image: a test reading a cell past the edge must not compare a truncated one.
 */
export function pngCrop(path, x, y, width, height) {
  const png = decodePng(path);
  if (x < 0 || y < 0 || x + width > png.width || y + height > png.height) {
    throw new Error(`${path}: crop ${width}x${height} at ${x},${y} is outside ${png.width}x${png.height}`);
  }
  return png.px.slice(y, y + height).map((row) => row.slice(x, x + width));
}
