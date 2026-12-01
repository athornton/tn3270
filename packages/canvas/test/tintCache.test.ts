import { describe, it, expect } from 'vitest';
import { createTintCache } from '../src/tintCache.js';

/**
 * A fake `createImageBitmap`: every call returns a promise that stays pending until the test
 * resolves it by index, so the test decides when each build lands -- including AFTER a reset.
 * The "bitmap" is a string naming the atlas it was built from.
 */
function fakeBuilds(): { build: () => Promise<string>; resolve: (i: number, bitmap: string) => void; calls: () => number } {
  const pending: Array<(bitmap: string) => void> = [];
  return {
    build: () => new Promise<string>((res) => { pending.push(res); }),
    resolve: (i, bitmap) => { pending[i]!(bitmap); },
    calls: () => pending.length,
  };
}

/** Let every settled promise's `.then` run. A macrotask, so all queued microtasks drain first. */
const settle = (): Promise<void> => new Promise((res) => { setTimeout(res, 0); });

const WHITE = '255,255,255';
const GREEN = '0,255,0';

describe('tintCache, one tinted atlas per colour, dropped on a new atlas', () => {
  it('a miss starts ONE build, and its bitmap is returned once it lands', async () => {
    let ready = 0;
    const cache = createTintCache<string>(() => { ready += 1; });
    const f = fakeBuilds();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(cache.get(WHITE, f.build)).toBeUndefined();   // in flight: no second build
    expect(f.calls()).toBe(1);
    f.resolve(0, '3270:white');
    await settle();
    expect(ready).toBe(1);
    expect(cache.get(WHITE, f.build)).toBe('3270:white');
    expect(f.calls()).toBe(1);
  });

  it('keeps colours apart', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.get(GREEN, f.build);
    expect(f.calls()).toBe(2);
    f.resolve(1, '3270:green');
    await settle();
    expect(cache.get(GREEN, f.build)).toBe('3270:green');
    expect(cache.get(WHITE, f.build)).toBeUndefined();   // still in flight
    expect(f.calls()).toBe(2);
  });

  // THE FONT-SWITCH DEFECT: a colour already tinted kept the OLD font's bitmap for good.
  it('reset drops a bitmap already built, and the next get builds afresh', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270:white');
    cache.reset();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
    f.resolve(1, '3270gt16:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270gt16:white');
  });

  // A build in flight at the switch must not block the new atlas's build of the same colour.
  it('reset forgets a build in flight, so the next get starts one for the new atlas', () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.reset();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
  });

  // THE RACE: the old atlas's build lands AFTER the reset and AFTER the new atlas's build started.
  // It must not be stored, must not repaint, and must not cancel the new build's in-flight mark.
  it('an old-atlas build landing after reset is dropped, and the new one still lands', async () => {
    let ready = 0;
    const cache = createTintCache<string>(() => { ready += 1; });
    const f = fakeBuilds();
    cache.get(WHITE, f.build);            // build 0, from the old atlas
    cache.reset();
    cache.get(WHITE, f.build);            // build 1, from the new atlas
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);            // build 1 is still the one in flight: no third
    expect(ready).toBe(0);
    f.resolve(1, '3270gt16:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270gt16:white');
    expect(ready).toBe(1);
  });

  // The same race with no get in between: nothing else would overwrite the stale bitmap.
  it('an old-atlas build landing after reset is dropped even when nothing asked again', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.reset();
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
  });
});
