/**
 * The screen as text or HTML, for Print Screen, Save Screen Contents and the CLI's PrintText and
 * ScreenTrace: one rendering, so the page, the file and the CLI cannot disagree.
 *
 * x3270's renderer is `Common/fprint_screen.c`. Kept from it: a caption is the first line and a
 * blank (text, the `P_TEXT` case in `fprint_screen_start`, :208 for the function and :328 for the
 * caption itself) or a `<p>` (HTML, :319); `modi` italicizes modified fields in HTML only
 * (`fa_ital = mi && FA_IS_MODIFIED(fa)`, :474); a reverse cell swaps foreground and background for
 * HTML (:793-798); every row is kept even if blank in the middle, not just the screens that have
 * data in them -- x3270's per-row newline bookkeeping in `fprint_screen_body`'s main loop runs
 * unconditionally and is flushed at :891-903. The ONE thing x3270 skips is emitting anything at
 * all for a WHOLLY blank screen under `P_TEXT` without `FPS_EVEN_IF_EMPTY` (:888-890) -- a case this
 * module does not special-case, so an all-blank screen still renders at full height here, unlike
 * x3270's default PrintText.
 *
 * Ours rather than its: trailing blanks are trimmed per TEXT row (Copy's rule,
 * `canvas/src/selection.ts` `extractText`, restated here because frontend cannot import canvas) --
 * but NOT per HTML row: a row's trailing cells can carry a non-black background (a reverse-video
 * or SFE-colored field reaching the edge of the screen), and trimming them would silently shorten
 * a colored bar the host actually drew; HTML colors come from our palette, not its named-color
 * table.
 *
 * BLINK IS NOT DRAWN: a printed page cannot blink, so `ResolvedCell.blink` is read nowhere in
 * this module.
 *
 * CURSOR POSITION IS NOT MARKED AT ALL, unlike x3270's HTML renderer, which gives the cursor cell
 * a red background rather than reversing it (fprint_screen.c:789-792) -- neither the plan nor the
 * design spec asks for a cursor indicator, and a saved/printed page has no cursor to point at.
 *
 * Every loop below indexes a resolved cell as `r * snap.cols + c`, which assumes
 * `snap.cells.length === snap.rows * snap.cols` -- a guarantee `Screen.snapshot()` makes
 * (screen.ts). `cellsOf` checks it once, so a malformed hand-built snapshot fails there with a
 * clear message instead of silently reading `undefined` deep inside a row loop.
 */
import { resolve, type ResolvedCell, type ScreenSnapshot } from '@tn3270/core';
import { resolveScheme, schemeRgb, type Scheme } from './palette.js';

export interface PrintOptions {
  /** A first line (text) or the title and a heading (HTML). Already expanded (`%T%`). */
  readonly caption?: string;
  /** The status line's text, as a last line. */
  readonly oia?: string;
  /** x3270's `modi`: modified fields in italics, HTML only. */
  readonly modifiedItalic?: boolean;
  /** Colors for HTML; the default scheme when absent. */
  readonly scheme?: Scheme;
  /** `resolve`'s `highlightBold`. */
  readonly highlightBold?: boolean;
}

function cellsOf(snap: ScreenSnapshot, opts: PrintOptions): ResolvedCell[] {
  if (snap.cells.length !== snap.rows * snap.cols) {
    throw new RangeError(
      `screen snapshot shape mismatch: ${snap.cells.length} cells for ${snap.rows}x${snap.cols}`,
    );
  }
  return resolve(snap, opts.highlightBold === true ? { highlightBold: true } : {});
}

/** The visible character: a hidden cell is a space, or a password reaches the page. */
const shown = (c: ResolvedCell): string => (c.hidden ? ' ' : c.text);

export function screenToText(snap: ScreenSnapshot, opts: PrintOptions = {}): string {
  const cells = cellsOf(snap, opts);
  const out: string[] = [];
  if (opts.caption !== undefined) out.push(opts.caption, '');
  for (let r = 0; r < snap.rows; r++) {
    let line = '';
    for (let c = 0; c < snap.cols; c++) line += shown(cells[r * snap.cols + c]!);
    out.push(line.replace(/\s+$/, ''));
  }
  if (opts.oia !== undefined) out.push(opts.oia);
  return `${out.join('\n')}\n`;
}

/** `&` first, or escaping `<` and `>` first would double-escape the entities this just made. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const css = (scheme: Scheme, code: number): string =>
  `#${schemeRgb(scheme, code).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/**
 * The document's start, up to and including `<body>`.
 *
 * `pre` gets a default `color:`, NOT just `body`'s background: every cell in `htmlScreen`'s own
 * output is wrapped in a `<span>` that sets its own `color`, but the `oia` line is written
 * straight into the `<pre>` with no span at all (see `htmlScreen` below) -- without a default it
 * inherits the browser's initial black text color, which is invisible on the black-by-default
 * page. 0xF7 Neutral White, the same color already used for the caption's `<p>`: it renders as a
 * bright, clearly-visible color in all four schemes (white in `default`/`3279`/`x3270`, lime in
 * `green`), where 0xF4 Green -- the other plausible pick -- renders as a dim mid-green in the
 * `green` scheme itself, i.e. the one scheme most likely to be read on a dark terminal.
 */
export function htmlHead(title: string, scheme: Scheme = resolveScheme()): string {
  const bg = css(scheme, 0xf0);
  const fg = css(scheme, 0xf7);
  return '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n'
    + `<title>${escapeHtml(title)}</title>\n`
    + `<style>body{background:${bg};margin:1em}pre{font-family:monospace;margin:0 0 1em 0;color:${fg}}`
    + `p{color:${fg};font-family:sans-serif}</style>\n</head>\n<body>\n`;
}

export const HTML_FOOT = '</body>\n</html>\n';

/** Which cells are in a modified field, for `modi`. */
function modifiedCells(snap: ScreenSnapshot): Uint8Array {
  const size = snap.rows * snap.cols;
  const m = new Uint8Array(size);
  for (const f of snap.fields) {
    if (!f.modified) continue;
    for (let i = 0, a = f.start; i < f.length; i++, a = (a + 1) % size) m[a] = 1;
  }
  return m;
}

/** One screen: an optional `<p>` caption and one `<pre>`, each run of like cells one `<span>`. */
export function htmlScreen(snap: ScreenSnapshot, opts: PrintOptions = {}): string {
  const scheme = opts.scheme ?? resolveScheme();
  const cells = cellsOf(snap, opts);
  const italic = opts.modifiedItalic === true ? modifiedCells(snap) : undefined;
  const styleOf = (c: ResolvedCell, i: number): string => {
    const fg = css(scheme, c.reverse ? c.bg : c.fg);
    const bg = css(scheme, c.reverse ? c.fg : c.bg);
    return `color:${fg};background:${bg}`
      + (c.bold ? ';font-weight:bold' : '')
      + (c.underscore ? ';text-decoration:underline' : '')
      + (italic?.[i] === 1 ? ';font-style:italic' : '');
  };
  let out = opts.caption !== undefined ? `<p>${escapeHtml(opts.caption)}</p>\n` : '';
  out += '<pre>';
  for (let r = 0; r < snap.rows; r++) {
    let style: string | undefined;
    let run = '';
    const flush = (): void => {
      if (style !== undefined && run !== '') out += `<span style="${style}">${escapeHtml(run)}</span>`;
      run = '';
    };
    for (let c = 0; c < snap.cols; c++) {
      const i = r * snap.cols + c;
      const cell = cells[i]!;
      const s = styleOf(cell, i);
      if (s !== style) { flush(); style = s; }
      run += shown(cell);
    }
    flush();
    out += '\n';
  }
  if (opts.oia !== undefined) out += `${escapeHtml(opts.oia)}\n`;
  return `${out}</pre>\n`;
}

export function screenToHtml(snap: ScreenSnapshot, opts: PrintOptions = {}): string {
  return htmlHead(opts.caption ?? 'Screen', opts.scheme) + htmlScreen(snap, opts) + HTML_FOOT;
}
