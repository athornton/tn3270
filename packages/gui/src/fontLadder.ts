import { FONT_NAMES, type FontName } from '@tn3270/canvas';

/**
 * THE FONT LADDER (B3), pure and out of main.ts because vitest cannot load `electron`. Bigger and
 * Smaller step through every (font, whole-number scale) whose screen fits the work area, in order
 * of the cell they draw, so x3270's seven fonts and our whole-number scales are one control
 * (docs/superpowers/specs/2026-11-30-other-fonts-design.md, Decision 1).
 *
 * WHY AN EXPLICIT FIT TEST and not `maxScale` (viewScale.ts): `bestScale` never returns below 1,
 * so "the largest scale that fits" says 1 for a font whose scale-1 screen does NOT fit. A step is
 * on the ladder only if `grid x cell x scale` really is inside the area (spec Amendment 6).
 */

/** One font's cell in pixels at scale 1: its BDF's FONTBOUNDINGBOX, the atlas's cellWidth/Height. */
export interface Cell { readonly width: number; readonly height: number }

/** One rung: draw `font` at `scale`. */
export interface Step { readonly font: FontName; readonly scale: number }

type Grid = { readonly cols: number; readonly rows: number };
type Area = { readonly width: number; readonly height: number };

/** The cell a step draws, in screen pixels. */
const drawn = (cells: Readonly<Record<FontName, Cell>>, step: Step): Cell => {
  const cell = cells[step.font];
  return { width: cell.width * step.scale, height: cell.height * step.scale };
};

/** The ladder's order: cell height first, then width. Zero only for the same cell size. */
const order = (a: Cell, b: Cell): number => a.height - b.height || a.width - b.width;

/**
 * Every (font, scale >= 1) with grid.cols*w*scale <= area.width && grid.rows*h*scale <= area.height
 * (grid.rows INCLUDES the OIA row, as drawList's height does), sorted by cell height*scale then
 * width*scale; an exact cell-size collision keeps the LOWER scale. Empty when nothing fits.
 *
 * The collisions are a smaller font at 2x drawing the same cell as a larger one at 1x
 * (`3270-12` x2 = `3270gt24` = 14x24, `3270gt16` x2 = `3270gt32` = 18x32) and their multiples;
 * the lower scale is the font drawn natively at that size, which is the better drawing.
 *
 * Precondition: every cell and the grid are positive (a BDF cell and a draw list always are);
 * a zero would make the scale loop unbounded.
 */
export function fontLadder(cells: Readonly<Record<FontName, Cell>>, grid: Grid, area: Area): Step[] {
  const bySize = new Map<string, Step>();
  for (const font of FONT_NAMES) {
    const cell = cells[font];
    for (let scale = 1;
      grid.cols * cell.width * scale <= area.width && grid.rows * cell.height * scale <= area.height;
      scale++) {
      const key = `${cell.width * scale}x${cell.height * scale}`;
      const held = bySize.get(key);
      if (held === undefined || scale < held.scale) bySize.set(key, { font, scale });
    }
  }
  return [...bySize.values()].sort((a, b) => order(drawn(cells, a), drawn(cells, b)));
}

/**
 * The next step strictly bigger (dir 1) or smaller (dir -1) than the cell `at` draws, by the same
 * order; undefined at an end. `at` need not be IN the ladder (a collision loser, a hand resize):
 * the answer is found by comparing cell sizes, never by looking `at` up.
 */
export function stepFrom(ladder: readonly Step[], cells: Readonly<Record<FontName, Cell>>, at: Step,
  dir: 1 | -1): Step | undefined {
  const here = drawn(cells, at);
  return dir === 1
    ? ladder.find((s) => order(drawn(cells, s), here) > 0)
    : ladder.findLast((s) => order(drawn(cells, s), here) < 0);
}
