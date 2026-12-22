import { describe, it, expect } from 'vitest';
import { createClickCounter, CLICK_INTERVAL_MS } from '../src/clickCounter.js';

describe('clickCounter, x3270\'s SelectUp count', () => {
  it('is x3270\'s 300 ms', () => { expect(CLICK_INTERVAL_MS).toBe(300); });
  it('counts releases within 300 ms of the last: 1, 2, 3, then wraps to 1', () => {
    const c = createClickCounter();
    expect([c.release(1000), c.release(1200), c.release(1400), c.release(1600)]).toEqual([1, 2, 3, 1]);
  });
  it('300 ms is still a double-click; 301 ms is not', () => {
    const a = createClickCounter();
    a.release(0);
    expect(a.release(300)).toBe(2);
    const b = createClickCounter();
    b.release(0);
    expect(b.release(301)).toBe(1);
  });
  it('a drag resets the count, so the next click is a 1', () => {
    const c = createClickCounter();
    c.release(0);
    c.dragged();
    expect(c.release(100)).toBe(1);
  });

  // Requested explicitly, as its own case: a drag between clicks 2 and 3 of a sequence must not
  // leave the next release at 3 -- it has to restart at 1, same as a drag anywhere else.
  it('a drag between clicks 2 and 3 of a sequence makes the next release a 1, not a 3', () => {
    const c = createClickCounter();
    expect(c.release(0)).toBe(1);
    expect(c.release(100)).toBe(2);
    c.dragged();
    expect(c.release(200)).toBe(1);
  });

  // THE COUNTEREXAMPLE a release-only count gets wrong: SelectDown_xaction (select.c:769) resets
  // on a press compared to the PREVIOUS PRESS, not the previous release. A long first hold (press
  // 0, release 250) followed by a prompt tap (press 301, release 303) resets num_clicks on the
  // SECOND PRESS (301 - 0 > 300), so x3270 reports the second release as a 1. A release-only
  // count would see 303 - 250 = 53 <= 300 and report 2.
  it('a press-time reset can fire where a release-only count would miss it', () => {
    const c = createClickCounter();
    c.press(0);
    expect(c.release(250)).toBe(1);
    c.press(301);
    expect(c.release(303)).toBe(1);
  });

  // `press()` answers a different question than `release()`: whether THIS press starts a fresh
  // sequence (x3270 unselects only then, select.c:773-781), not the eventual click count. A
  // press continuing a sequence within 300 ms of the FIRST press -- here, 100 ms after the press
  // at 0 -- answers false even though a click has already completed in between.
  it('press is true for a fresh sequence, false for one continuing within 300 ms', () => {
    const c = createClickCounter();
    expect(c.press(0)).toBe(true);
    c.release(50);
    expect(c.press(100)).toBe(false);
  });

  // 301 ms after the PREVIOUS PRESS (not the release in between) starts a fresh sequence, even
  // though a click was already in progress.
  it('a press 301 ms after the previous press starts a fresh sequence', () => {
    const c = createClickCounter();
    c.press(0);
    c.release(50);
    expect(c.press(301)).toBe(true);
  });
});
