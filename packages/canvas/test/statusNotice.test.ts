import { describe, it, expect } from 'vitest';
import {
  drawNotice, fitNotice, noticeBand, NOTICE_BACKGROUND, NOTICE_BACKGROUND_RGB, NOTICE_ELLIPSIS,
  NOTICE_TEXT, type NoticeCtx,
} from '../src/statusNotice.js';
import { isBareModifier } from '../src/keys.js';

/** A monospace measure: every code point is 10 px wide. */
const mono = (s: string): number => [...s].length * 10;

describe('fitNotice: one line, truncated at the END', () => {
  it('returns a text that fits unchanged', () => {
    expect(fitNotice('copied, not cut: not connected', 300, mono)).toBe('copied, not cut: not connected');
  });
  it('cuts the end and marks it, keeping the action that comes first', () => {
    const out = fitNotice('paste stopped: reached the last row after 23 of 25 characters', 200, mono);
    expect(out.endsWith(NOTICE_ELLIPSIS)).toBe(true);
    expect(out.startsWith('paste stopped:')).toBe(true);
    expect(mono(out)).toBeLessThanOrEqual(200);
    // The LONGEST prefix that fits: one more character would not.
    expect([...out].length).toBe(20);
  });
  it('folds newlines into spaces: a notice is one line', () => {
    expect(fitNotice('a\nb\r\nc', 1000, mono)).toBe('a b c');
  });
  it('never splits a surrogate pair', () => {
    const out = fitNotice('ab\u{1F600}\u{1F600}\u{1F600}', 40, mono);
    expect(out).toBe(`ab\u{1F600}${NOTICE_ELLIPSIS}`);
  });
  it('gives the bare ellipsis, then nothing, as the width runs out', () => {
    expect(fitNotice('abcdef', 10, mono)).toBe(NOTICE_ELLIPSIS);
    expect(fitNotice('abcdef', 5, mono)).toBe('');
  });
});

describe('noticeBand: the OIA row, or the last row without one', () => {
  const at = { x: 7, y: 3 };
  it('sits on the OIA row, scaled and offset like the blit', () => {
    const list = { width: 720, height: 350, oia: { y: 336 } };
    expect(noticeBand(list, 14, 2, at)).toEqual({ x: 7, y: 3 + 336 * 2, width: 1440, height: 28 });
  });
  it('falls back to the drawing\'s last row when the list has no OIA', () => {
    const list = { width: 720, height: 336 };
    expect(noticeBand(list, 14, 1, at)).toEqual({ x: 7, y: 3 + 322, width: 720, height: 14 });
  });
});

describe('drawNotice', () => {
  const recorder = () => {
    const calls: string[] = [];
    const ctx: NoticeCtx = {
      fillStyle: '', font: '', textBaseline: '',
      save: () => { calls.push('save'); },
      restore: () => { calls.push('restore'); },
      fillRect: (x, y, w, h) => { calls.push(`fillRect ${ctx.fillStyle} ${x},${y},${w},${h}`); },
      fillText: (t, x, y) => { calls.push(`fillText ${ctx.fillStyle} ${t} ${x},${y}`); },
      measureText: (t) => ({ width: mono(t) }),
    };
    return { ctx, calls };
  };
  it('fills the band amber, then writes the text in black inside it, saved and restored', () => {
    const { ctx, calls } = recorder();
    drawNotice(ctx, 'copied, not cut: press Cut again', { x: 0, y: 336, width: 720, height: 14 });
    expect(calls).toEqual([
      'save',
      `fillRect ${NOTICE_BACKGROUND} 0,336,720,14`,
      `fillText ${NOTICE_TEXT} copied, not cut: press Cut again 3,343`,
      'restore',
    ]);
  });
  it('truncates to the band, less its margins', () => {
    const { ctx, calls } = recorder();
    drawNotice(ctx, 'x'.repeat(100), { x: 0, y: 0, width: 206, height: 14 });
    const text = calls.find((c) => c.startsWith('fillText'))!.split(' ')[2]!;
    expect(mono(text)).toBeLessThanOrEqual(200);
    expect(text.endsWith(NOTICE_ELLIPSIS)).toBe(true);
  });
  it('the amber\'s bytes match its CSS, for the harness that reads pixels', () => {
    expect(NOTICE_BACKGROUND).toBe('#ffb000');
    expect(NOTICE_BACKGROUND_RGB).toEqual([0xff, 0xb0, 0x00]);
  });
});

describe('isBareModifier: what does not dismiss a notice', () => {
  it('is true for the modifiers alone', () => {
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']) expect(isBareModifier(k)).toBe(true);
  });
  it('is false for anything that does something', () => {
    for (const k of ['a', 'X', 'Enter', 'Escape', 'F3', 'Tab', 'ArrowUp']) expect(isBareModifier(k)).toBe(false);
  });
});
