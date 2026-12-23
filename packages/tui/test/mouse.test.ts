import { describe, it, expect } from 'vitest';
import { matchMouseReport, MOUSE_ON, MOUSE_OFF } from '../src/mouse.js';

const b = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'latin1'));

/**
 * Narrows past the `'partial' | null` members so `.length`/`.report` typecheck
 * -- and, for `.length`, so a wrongly-returned `'partial'` fails loudly instead
 * of silently handing back the STRING's length (7), which `?.length` would.
 */
function matchOf(result: ReturnType<typeof matchMouseReport>) {
  if (typeof result !== 'object' || result === null) throw new Error(`expected a match, got ${String(result)}`);
  return result;
}
const reportOf = (result: ReturnType<typeof matchMouseReport>) => matchOf(result).report;

describe('matchMouseReport, X10 (mode 1000 without 1006) reports', () => {
  const x10 = (cb: number, x: number, y: number, tail = ''): Uint8Array =>
    b(`\x1b[M${String.fromCharCode(32 + cb, 32 + x, 32 + y)}${tail}`);
  it('decodes a button-1 press: ESC [ M then 32 + button, x, y, 1-based', () => {
    expect(matchMouseReport(x10(0, 21, 3))).toEqual({ length: 6, report: { button: 0, x: 21, y: 3, release: false } });
  });
  it('decodes a release (code 3) as a release naming no button', () => {
    expect(reportOf(matchMouseReport(x10(3, 1, 1)))).toEqual({ button: 0, x: 1, y: 1, release: true, anyButton: true });
  });
  it('keeps the modifier bits, as SGR has them, on a press and on a release', () => {
    expect(reportOf(matchMouseReport(x10(4 + 1, 2, 2)))).toEqual({ button: 5, x: 2, y: 2, release: false });
    expect(reportOf(matchMouseReport(x10(16 + 3, 2, 2)))).toEqual({ button: 16, x: 2, y: 2, release: true, anyButton: true });
  });
  it('decodes the wheel as 64 and up, a press', () => {
    expect(reportOf(matchMouseReport(x10(65, 9, 9)))).toEqual({ button: 65, x: 9, y: 9, release: false });
  });
  it('says PARTIAL from ESC [ M until all six bytes are in', () => {
    expect(matchMouseReport(b('\x1b[M'))).toBe('partial');
    expect(matchMouseReport(b('\x1b[M '))).toBe('partial');
    expect(matchMouseReport(b('\x1b[M !'))).toBe('partial');
  });
  it('consumes exactly six bytes whatever they are, leaving typed text after it', () => {
    expect(matchOf(matchMouseReport(x10(0, 1, 1, 'ABC'))).length).toBe(6);
    // A coordinate the terminal could not encode (sent as 0) is still consumed whole.
    expect(matchOf(matchMouseReport(b('\x1b[M \x00\x00'))).length).toBe(6);
  });
});

describe('matchMouseReport, SGR (1006) reports', () => {
  it('reads a button-1 release: ESC [ < 0 ; x ; y m, 1-based', () => {
    expect(matchMouseReport(b('\x1b[<0;21;3m'))).toEqual({ length: 10, report: { button: 0, x: 21, y: 3, release: true } });
  });
  it('reads a press with the final M', () => {
    expect(reportOf(matchMouseReport(b('\x1b[<0;1;1M')))?.release).toBe(false);
  });
  it('reads three-digit coordinates, past the old 223 limit', () => {
    expect(reportOf(matchMouseReport(b('\x1b[<0;240;100m')))).toEqual({ button: 0, x: 240, y: 100, release: true });
  });
  it('consumes only the report, leaving typed text after it', () => {
    expect(matchOf(matchMouseReport(b('\x1b[<0;5;5mABC'))).length).toBe(9);
  });
  it('says PARTIAL once the ESC [ < prefix is in and no final byte has arrived', () => {
    expect(matchMouseReport(b('\x1b[<0;2'))).toBe('partial');
    expect(matchMouseReport(b('\x1b[<'))).toBe('partial');
  });
  it('is null, not partial, for anything shorter than the full ESC [ < prefix -- the key scan owns that timing', () => {
    expect(matchMouseReport(b('\x1b'))).toBeNull();
    expect(matchMouseReport(b('\x1b['))).toBeNull();
  });
  it('is not a report for anything else, so the key scan sees it', () => {
    expect(matchMouseReport(b('\x1b[A'))).toBeNull();
    expect(matchMouseReport(b('A'))).toBeNull();
    expect(matchMouseReport(b('\x1bOP'))).toBeNull();
  });
  it('consumes a malformed report whole, with no report, so no [ is typed', () => {
    expect(matchMouseReport(b('\x1b[<0;x;3m'))).toEqual({ length: 6, report: undefined });
  });
  it('treats an empty field as malformed, consumed whole', () => {
    expect(matchMouseReport(b('\x1b[<0;;3m'))).toEqual({ length: 8, report: undefined });
  });
  it('passes a button/modifier value through as a plain number, for app.ts onMouse to interpret', () => {
    expect(reportOf(matchMouseReport(b('\x1b[<16;1;1m')))).toEqual({ button: 16, x: 1, y: 1, release: true });
  });
  it('caps an unterminated run at MAX_REPORT (32 total bytes), consumed whole as malformed', () => {
    const run = '\x1b[<' + '1'.repeat(29); // 3 + 29 = 32 bytes, no final byte
    expect(matchMouseReport(b(run))).toEqual({ length: 32, report: undefined });
  });
  it('one byte short of the cap is still partial', () => {
    const run = '\x1b[<' + '1'.repeat(28); // 3 + 28 = 31 bytes, no final byte
    expect(matchMouseReport(b(run))).toBe('partial');
  });
  it('enables and disables press/release reporting and SGR encoding', () => {
    expect(MOUSE_ON).toBe('\x1b[?1000h\x1b[?1006h');
    expect(MOUSE_OFF).toBe('\x1b[?1006l\x1b[?1000l');
  });
});
