import { describe, it, expect } from 'vitest';
import { parsePrintText, parseScreenTrace, expandCaption, expandProgramName } from '../src/print.js';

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
    // 'file' ends the keyword scan immediately (print_screen.c:256-264): the next word is taken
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
    // By contrast, ".htm" alone, with no 'file' keyword in front of it, never reaches suffix
    // inference at all: inference is gated on mode === PM_FILE (print_screen.c:414), and with
    // no 'file'/'command'/'string' keyword seen, the default mode is PM_COMMAND. It's just a
    // command name (unlike the ['file', 'x.htm'] row above, which infers HTML).
    [['.htm'], { mode: 'command', command: '.htm', format: 'text', options: opts }],
    // Likewise ".rtf" alone is just a command name, and is NOT refused: the RTF check only fires
    // for mode === 'file' (suffix) or the 'rtf' keyword itself, neither of which applies here.
    [['.rtf'], { mode: 'command', command: '.rtf', format: 'text', options: opts }],
    // Suffix inference is gated on mode === PM_FILE: 'command' never infers a type from the name,
    // so an HTML-looking command name stays plain text.
    [['command', 'x.html'], { mode: 'command', command: 'x.html', format: 'text', options: opts }],
    // An explicit 'html' keyword sets ptype before 'file' is even reached, so the suffix
    // inference block is skipped entirely (its guard is `ptype == P_NONE`, print_screen.c:414);
    // the '.rtf' suffix is never looked at, and the RTF refusal never fires.
    [
      ['html', 'file', 'x.rtf'],
      { mode: 'file', name: 'x.rtf', append: true, format: 'html', options: opts },
    ],
    // Suffix inference runs on the name BEFORE the '@' strip (as the '@lpr' row above also
    // shows for command mode): "@.html" infers HTML from its suffix, then '@' is dropped.
    [['file', '@.html'], { mode: 'file', name: '.html', append: true, format: 'html', options: opts }],
    // A bare '@' strips to an empty command name. s3270 passes that straight to the shell (where
    // it would fail at run time); the parser itself does not call that an error, because the
    // missing-filename check only applies to mode === 'file', not 'command'.
    [['@'], { mode: 'command', command: '', format: 'text', options: opts }],
  ])('%j', (args, want) => {
    expect(parsePrintText(args)).toEqual(want);
  });

  it.each([
    // mode is already PM_STRING when 'file' is reached, so it is the contradictory one, not
    // 'string': each mode keyword's own `mode != PM_NONE` check fires on the SECOND mode keyword
    // seen (print_screen.c:257-261 for 'file', :318-321 for 'string').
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
    // s3270 never refuses 'rtf' in the loop -- it just records ptype = P_RTF and keeps parsing
    // (print_screen.c:272-278), exactly like 'html' (:265-271). So a LATER error in the argument
    // list wins over the port's own RTF refusal, which is deferred to the end:
    [['rtf', 'rtf'], "PrintText(): contradictory option 'rtf'"],
    [['rtf', 'html'], "PrintText(): contradictory option 'html'"],
    [['rtf', 'a', 'b'], 'PrintText(): extra arguments'],
    [['rtf', 'append'], 'PrintText(): file-related option(s) given when not printing to file'],
    [['rtf', 'string', 'string'], "PrintText(): contradictory option 'string'"],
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
    // The printer branch forces text unconditionally (screentrace.c:796): a name that LOOKS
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
    // 'printer's own mutex includes STK_FILE_SET (= STK_FILE | STK_TYPES), so it conflicts with
    // text/html/rtf directly (screentrace.c:683); each type keyword's mutex also lists
    // STK_PRINTER_SET, so the conflict is caught symmetrically whichever keyword comes second.
    [['printer', 'html'], 'ScreenTrace(): Keyword conflict (printer, html)'],
    [['text', 'printer'], 'ScreenTrace(): Keyword conflict (text, printer)'],
    // Sandwiching a non-conflicting keyword ('text', which gets along fine with 'file') between
    // the two conflicting ones doesn't change which keyword stk_name reports: 'file' is still
    // the first table entry present in the bad-match mask (which also includes 'text', since
    // STK_TYPES is part of 'printer's mutex -- but 'file' comes first in table order).
    [['file', 'text', 'printer'], 'ScreenTrace(): Keyword conflict (file, printer)'],
    // The conflict check runs before the Windows-only check in the per-argument loop
    // (screentrace.c:770 vs :778), so a keyword that is both windows-only AND conflicting
    // reports the conflict, not "is for Windows only".
    [['file', 'gdi'], 'ScreenTrace(): Keyword conflict (file, gdi)'],
    // The '(name)' table entry's own keyword text is literally "(name)" (screentrace.c:696);
    // stk_name reports the EARLIER keyword in table order, which is 'off' here.
    [['off', 'x'], 'ScreenTrace(): Keyword conflict (off, (name))'],
    // 'rtf' comes before 'html' in table order, so stk_name(bad_match) reports 'rtf' even though
    // 'html' is the one actually being rejected (the one in the error's second slot).
    [['rtf', 'html'], 'ScreenTrace(): Keyword conflict (rtf, html)'],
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

  it('zero-pads the year to 4 digits, not 2 (fprint_screen.c:236: "%04d-%02d-%02d ...")', () => {
    const t = new Date(999, 0, 2, 2, 3, 4).getTime();
    expect(expandCaption('%T%', t)).toBe('0999-01-02 02:03:04');
  });
});

describe('expandProgramName', () => {
  it('replaces a %E% with the program name (print_screen.c:477-484, screentrace.c:302-316)', () => {
    expect(expandProgramName('lpr -t %E%', 'tn3270-cli')).toBe('lpr -t tn3270-cli');
  });

  it('leaves a command with no %E% unchanged', () => {
    expect(expandProgramName('lpr', 'tn3270-cli')).toBe('lpr');
  });

  it('replaces only the FIRST %E%, as strstr does, leaving a later one untouched', () => {
    expect(expandProgramName('%E% and %E%', 'tn3270-cli')).toBe('tn3270-cli and %E%');
  });
});
