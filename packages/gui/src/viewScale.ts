import { bestScale, type Surface } from '@tn3270/canvas';
import { windowScale } from './measure.js';

/**
 * THE VIEW MENU'S SCALE ARITHMETIC (B2 Part 2b), pure and out of main.ts because vitest cannot
 * load `electron`. Every View command is a WINDOW RESIZE: the renderer already draws at
 * `bestScale(list, innerWidth x innerHeight)` and centers the rest (canvas/src/renderer.ts), so
 * main only has to pick a content size of `list x scale`.
 */

type Area = { readonly width: number; readonly height: number };

/** System follows the OS; Light and Dark override it for the GUI's own windows. */
export type Appearance = 'system' | 'light' | 'dark';
export const APPEARANCES: readonly Appearance[] = ['system', 'light', 'dark'];

/**
 * The largest scale whose screen fits the WHOLE work area: `targetScale`'s clamp on a chosen scale
 * (`-scale N`, Snap, a ladder step), so a choice never sizes the window off the display. Not
 * `windowArea`'s 80%, which is Fit's rule. It was Bigger's bound in B2 Part 2b; since B3 Bigger and
 * Smaller walk the font ladder (fontLadder.ts), whose own bound is the same whole work area.
 */
export const maxScale = (list: Surface, workArea: Area): number => bestScale(list, workArea);

/** The scale the renderer is drawing at in a window of this content size. */
export const currentScale = (list: Surface, content: Area): number => bestScale(list, content);

/**
 * B2 Part 2b's Bigger (+1) or Smaller (-1) step, kept within 1..max. NOTHING CALLS IT since B3:
 * Bigger and Smaller step the font ladder instead (fontLadder.ts `stepFrom`, through `viewStep`).
 * Kept, with its test, until review decides whether to delete it (docs/HANDOFF.md, B3).
 */
export function stepScale(current: number, dir: 1 | -1, max: number): number {
  return Math.max(1, Math.min(max, Math.min(current, max) + dir));
}

/** The scale to size the window to: Fit's rule when nothing is chosen, else the choice, clamped. */
export function targetScale(chosen: number | undefined, list: Surface, workArea: Area): number {
  return chosen === undefined ? windowScale(list, workArea) : Math.min(chosen, maxScale(list, workArea));
}
