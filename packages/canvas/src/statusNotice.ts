/**
 * THE STATUS-LINE NOTICE: one line of operator text drawn over the OIA row, for a warning that
 * changed nothing the operator needs to stop for -- a paste that stopped short, a Cut that copied
 * and did not blank, a blocked popup. 2026-12-27.
 *
 * NOT AN ERROR, and that is why this exists. Until today every such warning went through the
 * renderer's `onError`, whose painter blacks out the WHOLE canvas in red and clears the selection;
 * the frame that always follows a paste or a cut then cleared `errored` and repainted, so the
 * warning was on screen for one task and gone. The docs said paste "warns on the status line";
 * it never had. A notice is drawn by `paint` itself, after the OIA blit, so it survives every frame
 * and every repaint until the operator's next keystroke or press dismisses it (`renderer.ts`).
 *
 * PURE AND DOM-FREE, like `blinker.ts` and `clickCounter.ts`, so `statusNotice.test.ts` can drive
 * it with a recorder under `environment: 'node'`. It imports nothing, so it is safe to serve to a
 * browser: listed in `BROWSER_MODULES` (`assets.ts`), which `httpstatic.test.ts`'s graph closure in
 * `web` checks.
 *
 * WHY FILLTEXT AND NOT THE ATLAS: the OIA itself goes through the atlas so the goldens stay
 * byte-reproducible, but a notice is never in a golden (none of `shot.mjs`'s cases raise one), and
 * the atlas has no glyph for half of what a message can hold (a URL's `~`, `{`). The error painter
 * made the same choice for the same reason.
 */

/**
 * AMBER, `#ffb000`, the band's fill: not in any 3270 palette (`core/src/palette.ts`'s nearest is
 * orange `#ff8000`), so it cannot be mistaken for host data or for the OIA's own cells, and the
 * browser harness can find it in the canvas pixels exactly. The text is black on it.
 */
export const NOTICE_BACKGROUND = '#ffb000';
export const NOTICE_TEXT = '#000000';
/** The band's fill as bytes, for a harness reading `getImageData`. */
export const NOTICE_BACKGROUND_RGB: readonly [number, number, number] = [0xff, 0xb0, 0x00];

/** Appended when the text was cut short. One character, so it costs little of the line. */
export const NOTICE_ELLIPSIS = '\u2026';

/** What `drawNotice` needs of a 2D context: the DOM's own names, so a real one passes as is. */
export interface NoticeCtx {
  fillStyle: string;
  font: string;
  textBaseline: string;
  save(): void;
  restore(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}

/** The band, in canvas pixels. */
export interface NoticeBand { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/**
 * Where the notice goes, in canvas pixels: THE OIA ROW, or the drawing's LAST ROW when the list
 * has no OIA.
 *
 * NO OIA IS NOT A LIVE CASE TODAY: both front ends pass `session.oia.toText()`, which always
 * returns at least the connection state, and map only `''` to "no OIA". But `DrawList.oia` is
 * optional and a list without one is well-formed (tests build them), so the notice must still land
 * somewhere visible rather than nowhere: the bottom row of the screen, where an operator already
 * looks for the status line. It covers that row's host data until it is dismissed, which is the
 * lesser cost than a warning nobody sees.
 */
export function noticeBand(
  list: { readonly width: number; readonly height: number; readonly oia?: { readonly y: number } },
  cellHeight: number, scale: number, at: { readonly x: number; readonly y: number },
): NoticeBand {
  const rowY = list.oia?.y ?? Math.max(0, list.height - cellHeight);
  return { x: at.x, y: at.y + rowY * scale, width: list.width * scale, height: cellHeight * scale };
}

/**
 * `text` cut to fit `maxWidth` as `measure` reports it, ONE LINE, TRUNCATED AT THE END with
 * `NOTICE_ELLIPSIS`: the messages put the action first (`copied, not cut: press Cut again`,
 * `paste stopped: ...`), so the end is what can be lost. Returned whole when it fits, and as `''`
 * when not even the ellipsis does. Newlines are folded to spaces: this is one line.
 */
export function fitNotice(text: string, maxWidth: number, measure: (s: string) => number): string {
  const line = text.replace(/\s*[\r\n]+\s*/g, ' ');
  if (measure(line) <= maxWidth) return line;
  // By code point, so a surrogate pair is never split.
  const chars = [...line];
  for (let n = chars.length - 1; n > 0; n -= 1) {
    const cut = `${chars.slice(0, n).join('').trimEnd()}${NOTICE_ELLIPSIS}`;
    if (measure(cut) <= maxWidth) return cut;
  }
  return measure(NOTICE_ELLIPSIS) <= maxWidth ? NOTICE_ELLIPSIS : '';
}

/**
 * Draw `text` as the notice band: amber over the whole row, black text inside a small margin.
 * Saves and restores the context, so the font and fill cannot leak into the next frame's blit.
 */
export function drawNotice(ctx: NoticeCtx, text: string, band: NoticeBand): void {
  const pad = Math.max(2, Math.floor(band.height / 4));
  ctx.save();
  ctx.fillStyle = NOTICE_BACKGROUND;
  ctx.fillRect(band.x, band.y, band.width, band.height);
  ctx.font = `${Math.max(8, Math.floor(band.height * 0.75))}px monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NOTICE_TEXT;
  const shown = fitNotice(text, band.width - 2 * pad, (s) => ctx.measureText(s).width);
  if (shown !== '') ctx.fillText(shown, band.x + pad, band.y + band.height / 2);
  ctx.restore();
}
