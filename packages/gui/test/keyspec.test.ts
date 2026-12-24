import { describe, it, expect } from 'vitest';
import { parseKeySpec } from '../src/keyspec.js';

/**
 * The parser for the `TN3270_GUI_KEYS` seam.
 *
 * THE REFUSALS ARE THE POINT OF THIS FILE. Measured on Electron 44.3.0: a DOM code name
 * like `Digit1` or `ArrowUp` is not an invalid keyCode, it is an EMPTY one -- Chromium
 * delivers `key: ''`, `code: ''`, `keyCode: 0`, `actionForKey` returns null, no action is
 * sent, and the harness still exits 0 reporting that it sent the key. Our own keymap is
 * written in terms of `e.code`, so that spelling is the one a reader reaches for first.
 */
describe('parseKeySpec', () => {
  it('parses a bare key with no modifiers', () => {
    expect(parseKeySpec('1')).toEqual({ keyCode: '1', modifiers: [] });
  });

  it('parses the Alt chord the PA keys need', () => {
    expect(parseKeySpec('Alt+1')).toEqual({ keyCode: '1', modifiers: ['alt'] });
  });

  it('keeps multiple modifiers in the order written', () => {
    expect(parseKeySpec('Ctrl+Shift+F1')).toEqual({
      keyCode: 'F1', modifiers: ['control', 'shift'],
    });
  });

  it('accepts every spelling of each modifier, case-insensitively', () => {
    expect(parseKeySpec('CTRL+c').modifiers).toEqual(['control']);
    expect(parseKeySpec('control+c').modifiers).toEqual(['control']);
    expect(parseKeySpec('Option+2').modifiers).toEqual(['alt']);
    expect(parseKeySpec('Cmd+a').modifiers).toEqual(['meta']);
    expect(parseKeySpec('Command+a').modifiers).toEqual(['meta']);
    expect(parseKeySpec('Super+a').modifiers).toEqual(['meta']);
  });

  it('passes the key through VERBATIM, including punctuation', () => {
    // ']' arrives as code BracketRight; nothing here normalizes it.
    expect(parseKeySpec('Ctrl+]')).toEqual({ keyCode: ']', modifiers: ['control'] });
  });

  it('handles a literal plus as the key', () => {
    // A naive split-and-pop turns '+' into an empty key and then into an empty event.
    expect(parseKeySpec('+')).toEqual({ keyCode: '+', modifiers: [] });
    expect(parseKeySpec('Ctrl++')).toEqual({ keyCode: '+', modifiers: ['control'] });
  });

  it('de-duplicates a repeated modifier', () => {
    expect(parseKeySpec('Alt+Alt+1').modifiers).toEqual(['alt']);
  });

  it('trims surrounding whitespace', () => {
    expect(parseKeySpec('  Alt+1  ')).toEqual({ keyCode: '1', modifiers: ['alt'] });
  });

  it('REFUSES a DOM code name, naming the valid spelling', () => {
    expect(() => parseKeySpec('Digit1')).toThrow(/Digit1.*empty/i);
    expect(() => parseKeySpec('Digit1')).toThrow(/use '1'/);
    expect(() => parseKeySpec('ArrowUp')).toThrow(/use 'Up'/);
    expect(() => parseKeySpec('KeyA')).toThrow(/use 'a'/);
    // No hint exists for this one, but it is still refused rather than passed through.
    expect(() => parseKeySpec('Numpad0')).toThrow(/empty/i);
    // And the refusal survives a modifier prefix, which is how it would really be written.
    expect(() => parseKeySpec('Alt+Digit1')).toThrow(/use '1'/);
  });

  it('refuses an unknown modifier name rather than passing it to Chromium', () => {
    // 'Ctl+1' would otherwise reach sendInputEvent verbatim and deliver an empty event.
    expect(() => parseKeySpec('Ctl+1')).toThrow(/unknown modifier/i);
  });

  it('refuses a segment that collides with Object.prototype members', () => {
    // A frozen PLAIN object still inherits Object.prototype, so a bare index lookup
    // returns a function for 'constructor' and an object for '__proto__' -- both truthy,
    // neither a ChordModifier, and invisible to tsc.
    expect(() => parseKeySpec('Constructor+1')).toThrow(/unknown modifier/i);
    expect(() => parseKeySpec('__proto__+1')).toThrow(/unknown modifier/i);
  });

  it('REFUSES a key name Electron does not know, which also arrives empty', () => {
    // Measured on Electron 44 under Xvfb, 2026-12-24: each of these reached the page as
    // `key: ''`, `code: ''`, `keyCode: 0`, exactly as a DOM code name does. `BackTab` is the
    // one a 3270 reader reaches for; the 3270 key is Shift+Tab here.
    expect(() => parseKeySpec('BackTab')).toThrow(/BackTab.*not a key name/);
    expect(() => parseKeySpec('BackTab')).toThrow(/Shift\+Tab/);
    expect(() => parseKeySpec('Shift+BackTab')).toThrow(/not a key name/);
    for (const name of ['Help', 'Clear', 'F25', 'Bogus', '\u00a2', '\u00e9']) {
      expect(() => parseKeySpec(name), name).toThrow(/not a key name/);
    }
  });

  it('accepts the names Electron delivers, in any case', () => {
    // The same probe: each of these arrived as a real key.
    for (const name of ['Tab', 'Insert', 'insert', 'Return', 'Enter', 'Esc', 'Escape',
      'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Up', 'Down', 'Left',
      'Right', 'Space', 'Plus', 'F1', 'F24', 'num0', 'numadd', 'Capslock', 'PrintScreen',
      'MediaPlayPause', 'VolumeUp', 'Shift', 'AltGr', 'TAB']) {
      expect(parseKeySpec(name).keyCode, name).toBe(name);
    }
    // Every printable ASCII character arrived too, punctuation and shifted forms included.
    for (let c = 0x21; c < 0x7f; c += 1) {
      const ch = String.fromCharCode(c);
      expect(parseKeySpec(ch).keyCode, ch).toBe(ch);
    }
  });

  it('refuses modifiers with no key, and an empty spec', () => {
    expect(() => parseKeySpec('Alt+')).toThrow(/no key/i);
    expect(() => parseKeySpec('')).toThrow(/empty/i);
    expect(() => parseKeySpec('   ')).toThrow(/empty/i);
  });
});
