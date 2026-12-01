/**
 * THE TINTED-ATLAS CACHE, one bitmap per colour, for ONE atlas at a time. 2026-12-01 (B3).
 *
 * The atlas is coverage, not colour, so `renderer.ts` builds one tinted copy per colour on first
 * use (`createImageBitmap`, which is asynchronous) and keeps it. A 3279 has sixteen colours, so
 * the cache is bounded by the palette.
 *
 * KEYED BY COLOUR ALONE, WHICH IS WHY `reset()` EXISTS. Until B3 there was only one atlas per
 * session and the cache was never cleared. A font switch sends a second atlas, and without a reset
 * every colour already drawn would go on blitting the OLD font's bitmap with the NEW cell
 * rectangles: wrong glyphs, permanently, and no error.
 *
 * THE GENERATION, NOT TIMING, KEEPS A STALE BUILD OUT, the same idea as `copyCache.ts`. A build
 * started before a `reset()` can resolve after it. Its result must not be stored: it would
 * reinstate the old font. It must not repaint: there is nothing new to show. And it must not clear
 * the in-flight mark that a build for the NEW atlas, for the same colour, has set meanwhile:
 * that would start a duplicate. So the result is discarded unless the generation it started
 * under is still current, and the discard comes BEFORE any other effect.
 *
 * DOM-FREE AND WITH NO IMPORTS, like `blinker.ts`, so `tintCache.test.ts` drives it under
 * `environment: 'node'` with a fake build. Served to the browser from `BROWSER_MODULES`
 * (`assets.ts`), since `renderer.ts` imports it.
 *
 * NOT HANDLED, as before this module existed: a build that REJECTS leaves its key marked in
 * flight for the current atlas, so that colour is skipped until the next `reset()`.
 * `createImageBitmap` of a well-formed `ImageData` is not known to reject.
 */
export interface TintCache<B> {
  /**
   * The bitmap for `key` under the current atlas, or `undefined` while there is none. The first
   * miss for a key calls `build` SYNCHRONOUSLY, so it reads the atlas the caller holds now. Later
   * misses while that build is in flight call nothing. When the build lands under the same
   * generation, the bitmap is stored and `onReady` runs.
   */
  get(key: string, build: () => Promise<B>): B | undefined;
  /** A new atlas: forget every bitmap and every build in flight, and bump the generation. */
  reset(): void;
}

export function createTintCache<B>(onReady: () => void): TintCache<B> {
  let generation = 0;
  const tints = new Map<string, B>();
  const building = new Set<string>();
  return {
    get(key, build) {
      const got = tints.get(key);
      if (got !== undefined) return got;
      if (building.has(key)) return undefined;
      building.add(key);
      const started = generation;
      void build().then((bitmap) => {
        if (started !== generation) return;   // built from an atlas that has been replaced
        tints.set(key, bitmap);
        building.delete(key);
        onReady();
      });
      return undefined;
    },
    reset() {
      generation += 1;
      tints.clear();
      building.clear();
    },
  };
}
