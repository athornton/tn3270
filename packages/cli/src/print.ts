/**
 * s3270's PrintText() and ScreenTrace() argument grammars, ported. PrintText:
 * Common/print_screen.c:255-391. ScreenTrace: the `stk` masks (screentrace.c:651-669), its table
 * (:677-698) and the parse loop (:725-850). Both minus RTF, which is refused by name (the spec,
 * decision 3), and minus the Windows-only keywords (`gdi`, `dialog`, `nodialog`, `wordpad`),
 * refused with ScreenTrace's own "is for Windows only" in both actions.
 */

export type PrintFormat = 'text' | 'html';

export interface PrintTextOptions {
  readonly caption?: string;
  readonly modifiedItalic: boolean;
  readonly oia: boolean;
}

export type PrintTextRequest =
  | { readonly mode: 'string'; readonly format: PrintFormat; readonly options: PrintTextOptions }
  | {
      readonly mode: 'file';
      readonly name: string;
      readonly append: boolean;
      readonly format: PrintFormat;
      readonly options: PrintTextOptions;
    }
  | {
      readonly mode: 'command';
      readonly command: string;
      readonly format: PrintFormat;
      readonly options: PrintTextOptions;
    };

export type ScreenTraceRequest =
  | { readonly kind: 'show' }
  | { readonly kind: 'off' }
  | {
      readonly kind: 'on';
      readonly target: 'file' | 'printer';
      readonly format: PrintFormat;
      readonly name: string | undefined;
    };

const WINDOWS_ONLY = new Set(['gdi', 'dialog', 'nodialog', 'wordpad']);
const RTF = 'RTF is not supported; use html';

/**
 * A name's type by suffix, x3270's rule (print_screen.c:414-423, and screentrace.c's identical
 * `type_from_file`). The length guards (`sl > 5`, `sl > 4`) mean a name that is exactly ".html"
 * or ".rtf" and nothing else does NOT count -- there has to be a basename in front of the dot.
 */
function typeOfName(name: string): PrintFormat | 'rtf' | undefined {
  const n = name.toLowerCase();
  const sl = n.length;
  if ((sl > 5 && n.endsWith('.html')) || (sl > 4 && n.endsWith('.htm'))) return 'html';
  if (sl > 4 && n.endsWith('.rtf')) return 'rtf';
  return undefined;
}

export function parsePrintText(args: readonly string[]): PrintTextRequest {
  const err = (m: string) => new Error(`PrintText(): ${m}`);

  let mode: 'file' | 'command' | 'string' | undefined;
  let ptype: PrintFormat | 'rtf' | undefined;
  let replace = false;
  let fileOptions = false;
  let modifiedItalic = false;
  let oia = false;
  let caption: string | undefined;
  let i = 0;

  for (; i < args.length; i++) {
    const a = args[i]!.toLowerCase();
    if (a === 'file' || a === 'command') {
      if (mode !== undefined) throw err(`contradictory option '${args[i]}'`);
      mode = a;
      i++;
      break;
    } else if (a === 'html') {
      if (ptype !== undefined) throw err(`contradictory option '${args[i]}'`);
      ptype = 'html';
    } else if (a === 'rtf') {
      // s3270 just records ptype = P_RTF here and keeps parsing (print_screen.c:272-278,
      // the same contradiction-check-then-assign shape as 'html' at :265-271); it never refuses
      // RTF in the loop. So a later error in the argument list still wins: 'rtf,rtf' is
      // "contradictory option 'rtf'", 'rtf,a,b' is "extra arguments", etc. The port's own
      // refusal is deferred to the same point as the '.rtf' suffix check below.
      if (ptype !== undefined) throw err(`contradictory option '${args[i]}'`);
      ptype = 'rtf';
    } else if (a === 'replace') {
      replace = true;
      fileOptions = true;
    } else if (a === 'append') {
      replace = false;
      fileOptions = true;
    } else if (WINDOWS_ONLY.has(a)) {
      throw err(`${args[i]} is for Windows only`);
    } else if (a === 'secure') {
      // Accepted with no effect: it gates x3270's GUI dialog, which this client does not have.
    } else if (a === 'string') {
      if (mode !== undefined) throw err(`contradictory option '${args[i]}'`);
      mode = 'string';
    } else if (a === 'modi') {
      modifiedItalic = true;
    } else if (a === 'caption') {
      if (i === args.length - 1) throw err('missing caption parameter');
      caption = args[++i]!;
    } else if (a === 'oia') {
      oia = true;
    } else {
      break;
    }
  }

  // Set the default mode, if none has been selected.
  mode ??= 'command';

  // Root out some additional option conflicts.
  if (fileOptions && mode !== 'file') {
    throw err('file-related option(s) given when not printing to file');
  }

  // Handle positional options.
  let name: string | undefined;
  const left = args.length - i;
  if (left === 1) {
    if (mode === 'string') throw err("extra argument with 'string'");
    name = args[i]!;
  } else if (left > 1) {
    throw err('extra arguments');
  } else if (mode === 'command') {
    // Use the default command (s3270's printTextCommand resource, "lpr" if unset).
    name = 'lpr';
  }

  // Infer the type from the file suffix (print_screen.c:413-423).
  if (mode === 'file' && ptype === undefined && name !== undefined) {
    ptype = typeOfName(name);
  }

  // RTF is refused by name (the spec's decision 3): unlike s3270, which happily sets ptype =
  // P_RTF from either the 'rtf' keyword or a '.rtf' suffix and prints it, this port refuses it
  // here, once both sources have had their say and nothing later in the argument list has
  // already failed for some other reason.
  if (ptype === 'rtf') throw err(RTF);

  // Figure out the default format, if still not selected.
  const format: PrintFormat = ptype ?? 'text';

  // Starting a name with '@' suppresses the pop-up dialog (which this client never shows
  // anyway); the '@' itself is dropped. This happens after suffix inference, as in the C.
  if (name !== undefined && name.startsWith('@')) name = name.slice(1);

  const options: PrintTextOptions = {
    modifiedItalic,
    oia,
    ...(caption !== undefined ? { caption } : {}),
  };

  if (mode === 'string') return { mode, format, options };
  if (mode === 'file') {
    if (name === undefined || name === '') throw err('missing filename');
    return { mode, name, append: !replace, format, options };
  }
  return { mode, command: name!, format, options };
}

/** Keyword masks, s3270's `stk` table (screentrace.c:651-669). */
const ON = 0x1;
const OFF = 0x2;
const INFO = 0x4;
const FILE = 0x8;
const PRINTER = 0x10;
const TEXT = 0x20;
const HTML = 0x40;
const RTF_MASK = 0x80;
const GDI = 0x100;
const DIALOG = 0x200;
const NODIALOG = 0x400;
const WORDPAD = 0x800;
const NAME = 0x1000;

const TYPES = TEXT | HTML | RTF_MASK;
const FILE_SET = FILE | TYPES;
const PRINTER_SET = PRINTER | GDI | DIALOG | NODIALOG | WORDPAD;
const WINDOWS = GDI | DIALOG | NODIALOG | WORDPAD;

interface StkEntry {
  readonly keyword: string;
  readonly mask: number;
  readonly mutex: number;
}

/**
 * The keyword table (screentrace.c:677-698). Table order matters: `stkName` returns the FIRST
 * entry (in this order) present in a mask.
 */
const STK: readonly StkEntry[] = [
  { keyword: 'on', mask: ON, mutex: ON | OFF },
  { keyword: 'off', mask: OFF, mutex: OFF | ON | FILE_SET | PRINTER_SET },
  { keyword: 'info', mask: INFO, mutex: INFO },
  { keyword: 'file', mask: FILE, mutex: FILE | OFF | PRINTER_SET },
  { keyword: 'printer', mask: PRINTER, mutex: PRINTER | OFF | FILE_SET },
  { keyword: 'text', mask: TEXT, mutex: TEXT | OFF | TYPES | PRINTER_SET },
  { keyword: 'html', mask: HTML, mutex: HTML | OFF | TYPES | PRINTER_SET },
  { keyword: 'rtf', mask: RTF_MASK, mutex: RTF_MASK | OFF | TYPES | PRINTER_SET },
  { keyword: 'gdi', mask: GDI, mutex: GDI | OFF | FILE_SET },
  { keyword: 'dialog', mask: DIALOG, mutex: DIALOG | OFF | NODIALOG | FILE_SET },
  { keyword: 'nodialog', mask: NODIALOG, mutex: NODIALOG | OFF | DIALOG | FILE_SET },
  { keyword: 'wordpad', mask: WORDPAD, mutex: WORDPAD | OFF | FILE_SET },
  { keyword: '(name)', mask: NAME, mutex: NAME | OFF },
];

/** The first keyword in table order present in `mask` (screentrace.c's `stk_name`). */
function stkName(mask: number): string {
  for (const entry of STK) {
    if (mask & entry.mask) return entry.keyword;
  }
  return '(none)';
}

export function parseScreenTrace(args: readonly string[]): ScreenTraceRequest {
  const err = (m: string) => new Error(`ScreenTrace(): ${m}`);

  if (args.length === 0) return { kind: 'show' };

  let kwMask = 0;
  let name: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const isLast = i === args.length - 1;
    const lower = args[i]!.toLowerCase();
    const entry = STK.find(
      (e) => (e.mask !== NAME && e.keyword === lower) || (isLast && e.mask === NAME),
    );
    if (entry === undefined) throw err('Syntax error');

    const badMatch = kwMask & entry.mutex;
    if (badMatch) throw err(`Keyword conflict (${stkName(badMatch)}, ${entry.keyword})`);

    if (entry.mask & WINDOWS) throw err(`${entry.keyword} is for Windows only`);

    kwMask |= entry.mask;
    if (entry.mask === NAME) name = args[i]!;
  }

  // Sort them out. Conflicts have already been caught.
  if (kwMask & OFF) return { kind: 'off' };

  if (kwMask & (PRINTER | GDI | DIALOG | NODIALOG)) {
    // Send to printer: always text (screentrace.c:796; GDI is refused above, so this client
    // never gets here with a GDI-flavored request).
    return { kind: 'on', target: 'printer', format: 'text', name };
  }

  // Send to a file.
  let format: PrintFormat | 'rtf' | undefined;
  if (kwMask & TEXT) format = 'text';
  else if (kwMask & HTML) format = 'html';
  else if (kwMask & RTF_MASK) format = 'rtf';
  else if (name !== undefined) format = typeOfName(name);
  format ??= 'text';
  if (format === 'rtf') throw err(RTF);

  return { kind: 'on', target: 'file', format, name };
}

/**
 * x3270's caption timestamp (Common/fprint_screen.c:232-246): the FIRST %T% only, local time,
 * `%04d-%02d-%02d %02d:%02d:%02d` (year is zero-padded to 4 digits too, not just 2).
 */
export function expandCaption(caption: string, nowMs: number): string {
  const at = caption.indexOf('%T%');
  if (at < 0) return caption;
  const d = new Date(nowMs);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const year = String(d.getFullYear()).padStart(4, '0');
  const ts = `${year}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  return caption.slice(0, at) + ts + caption.slice(at + 3);
}

/**
 * Expands the FIRST `%E%` in a print/trace command to the program name. s3270 does this for
 * PrintText's command (print_screen.c:477-484) and ScreenTrace's printer command
 * (screentrace.c:302-316): both `strstr` for the first occurrence only and splice the program
 * name in there, leaving any later `%E%` in the string untouched. Not wired into either parser
 * here -- s3270 expands it only when the command actually runs, not while parsing the argument
 * list, and in this port that is the runner's job.
 */
export function expandProgramName(command: string, programName: string): string {
  const at = command.indexOf('%E%');
  if (at < 0) return command;
  return command.slice(0, at) + programName + command.slice(at + 3);
}

/**
 * x3270's tilde (home directory) expansion (`do_subst(DS_TILDE)`, called on ScreenTrace's file
 * name at screentrace.c:284; `tilde_subst`, Common/util.c:605-654), narrowed to the one form
 * this port implements: a leading `~/` maps to the caller's home directory. Bare `~` (no slash,
 * x3270's "this user" case) and `~user` (someone else's home directory, by `getpwnam`) are not
 * implemented, nor is the `$VAR`/`$UNIQUE` substitution `do_subst` also runs on the same string
 * -- both are deviations noted in the design spec's CLI section. Applied to ScreenTrace's
 * explicit file names only: PrintText's file name is never substituted at all (print_screen.c
 * calls no `do_subst` on it).
 */
export function expandTilde(name: string, homedir: string): string {
  return name.startsWith('~/') ? homedir + name.slice(1) : name;
}
