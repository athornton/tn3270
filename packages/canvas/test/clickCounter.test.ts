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
});
