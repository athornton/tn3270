import { describe, it, expect } from 'vitest';
import { parsePrintText, parseScreenTrace, expandCaption } from '../src/print.js';

const opts = { modifiedItalic: false, oia: false };

describe('parsePrintText', () => {
  it.each([
    [[], { mode: 'command', command: 'lpr', format: 'text', options: opts }],
    [['string'], { mode: 'string', format: 'text', options: opts }],
    [['html', 'string'], { mode: 'string', format: 'html', options: opts }],
    [['file', 'x.txt'], { mode: 'file', name: 'x.txt', append: true, format: 'text', options: opts }],
    [
      ['replace', 'file', 'x.txt'],
      { mode: 'file', name: 'x.txt', append: false, format: 'text', options: opts },
    ],
    [['file', 'x.HTML'], { mode: 'file', name: 'x.HTML', append: true, format: 'html', options: opts }],
    [['file', 'x.htm'], { mode: 'file', name: 'x.htm', append: true, format: 'html', options: opts }],
    [['command', 'file'], { mode: 'command', command: 'file', format: 'text', options: opts }],
    [['lp -d x'], { mode: 'command', command: 'lp -d x', format: 'text', options: opts }],
    [['@lpr'], { mode: 'command', command: 'lpr', format: 'text', options: opts }],
    // 'file' ends the keyword scan immediately (print_screen.c:272-280): the next word is taken
    // as the filename verbatim, never re-parsed as a keyword. "string" here is just a filename.
    [['file', 'string'], { mode: 'file', name: 'string', append: true, format: 'text', options: opts }],
    [
      ['modi', 'oia', 'caption', 'Hi %T%', 'string'],
      { mode: 'string', format: 'text', options: { modifiedItalic: true, oia: true, caption: 'Hi %T%' } },
    ],
    [['secure', 'string'], { mode: 'string', format: 'text', options: opts }],
    [['STRING'], { mode: 'string', format: 'text', options: opts }],
    // print_screen.c:414-423's suffix rule needs strlen > suffix length: a name that IS just
    // ".html" (no basename) does not count as HTML.
    [['file', '.html'], { mode: 'file', name: '.html', append: true, format: 'text', options: opts }],
  ])('%j', (args, want) => {
    expect(parsePrintText(args)).toEqual(want);
  });

  it.each([
    // mode is already PM_STRING when 'file' is reached, so it is the contradictory one, not
    // 'string' (print_screen.c:272-276: mode != PM_NONE fires on the SECOND mode keyword seen).
    [['string', 'file', 'x'], "PrintText(): contradictory option 'file'"],
    [['html', 'html'], "PrintText(): contradictory option 'html'"],
    [['caption'], 'PrintText(): missing caption parameter'],
    [['string', 'x'], "PrintText(): extra argument with 'string'"],
    [['a', 'b'], 'PrintText(): extra arguments'],
    [['file'], 'PrintText(): missing filename'],
    [['append', 'string'], 'PrintText(): file-related option(s) given when not printing to file'],
    [['rtf', 'string'], 'PrintText(): RTF is not supported; use html'],
    [['file', 'x.rtf'], 'PrintText(): RTF is not supported; use html'],
    [['gdi'], 'PrintText(): gdi is for Windows only'],
    [['dialog'], 'PrintText(): dialog is for Windows only'],
    [['nodialog'], 'PrintText(): nodialog is for Windows only'],
    [['wordpad'], 'PrintText(): wordpad is for Windows only'],
    // 'html' sets the contradiction, not 'rtf': the conflict check runs before RTF is refused.
    [['html', 'rtf'], "PrintText(): contradictory option 'rtf'"],
    // '@' alone strips to an empty name; the missing-filename check runs AFTER the strip.
    [['file', '@'], 'PrintText(): missing filename'],
  ])('%j refused', (args, msg) => {
    expect(() => parsePrintText(args)).toThrow(msg);
  });
});

describe('parseScreenTrace', () => {
  it.each([
    [[], { kind: 'show' }],
    [['info'], { kind: 'on', target: 'file', format: 'text', name: undefined }],
    [['on'], { kind: 'on', target: 'file', format: 'text', name: undefined }],
    // ScreenTrace(file) alone: no OFF, no PRINTER_SET bit -> same as a bare 'on'.
    [['file'], { kind: 'on', target: 'file', format: 'text', name: undefined }],
    [['off'], { kind: 'off' }],
    [['on', 'x.html'], { kind: 'on', target: 'file', format: 'html', name: 'x.html' }],
    [['on', 'file', 'x', 'html'], 'Syntax error' /* 'x' is not last */],
    [['on', 'file', 'html', 'x'], { kind: 'on', target: 'file', format: 'html', name: 'x' }],
    [['x.txt'], { kind: 'on', target: 'file', format: 'text', name: 'x.txt' }],
    [['on', 'printer'], { kind: 'on', target: 'printer', format: 'text', name: undefined }],
    [['printer', 'lp -d x'], { kind: 'on', target: 'printer', format: 'text', name: 'lp -d x' }],
    // The printer branch forces text unconditionally (screentrace.c:802): a name that LOOKS
    // like HTML is just the printer command, and does not change the format.
    [['on', 'printer', 'x.html'], { kind: 'on', target: 'printer', format: 'text', name: 'x.html' }],
  ])('%j', (args, want) => {
    if (typeof want === 'string') expect(() => parseScreenTrace(args)).toThrow(`ScreenTrace(): ${want}`);
    else expect(parseScreenTrace(args)).toEqual(want);
  });

  it.each([
    [['on', 'off'], 'ScreenTrace(): Keyword conflict (on, off)'],
    [['file', 'printer'], 'ScreenTrace(): Keyword conflict (file, printer)'],
    [['text', 'html'], 'ScreenTrace(): Keyword conflict (text, html)'],
    // 'text'/'html'/'rtf' are in STK_TYPES, which is part of STK_PRINTER_SET's mutex via
    // STK_FILE_SET on 'printer', and PRINTER_SET is in each type keyword's own mutex.
    [['printer', 'html'], 'ScreenTrace(): Keyword conflict (printer, html)'],
    [['text', 'printer'], 'ScreenTrace(): Keyword conflict (text, printer)'],
    [['bogus', 'x'], 'ScreenTrace(): Syntax error'],
    [['rtf'], 'ScreenTrace(): RTF is not supported; use html'],
    [['x.rtf'], 'ScreenTrace(): RTF is not supported; use html'],
    [['gdi'], 'ScreenTrace(): gdi is for Windows only'],
    [['dialog'], 'ScreenTrace(): dialog is for Windows only'],
    [['nodialog'], 'ScreenTrace(): nodialog is for Windows only'],
    [['wordpad'], 'ScreenTrace(): wordpad is for Windows only'],
  ])('%j refused', (args, msg) => {
    expect(() => parseScreenTrace(args)).toThrow(msg);
  });
});

describe('expandCaption', () => {
  it('replaces the first %T% with local time as x3270 does (fprint_screen.c:232-246)', () => {
    const t = new Date(2026, 11, 30, 9, 5, 7).getTime();
    expect(expandCaption('a %T% b %T%', t)).toBe('a 2026-12-30 09:05:07 b %T%');
  });

  it('leaves a caption with no %T% unchanged', () => {
    expect(expandCaption('plain caption', 0)).toBe('plain caption');
  });
});
