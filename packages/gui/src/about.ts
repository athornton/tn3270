import type { CodePage, ConnectionInfo } from '@tn3270/core';
import { FONT_LABELS, type FontName } from '@tn3270/canvas';

/** What the About window's Configuration section shows. Gathered in main from what it holds. */
export interface AboutConfig {
  readonly model: string;
  readonly colorMode: string;
  readonly codePage: { readonly name: string; readonly hostCodePage: string; readonly cgcsgid: number };
  readonly font: string;
  readonly scheme: string;
  readonly keymap: string;
}

/**
 * About's Model line: the session's CURRENT setting, which the Model menu and Options -> Color Mode
 * change, before the command line's `-model`. Reading only argv left the line stale after a menu
 * change (known since B2 Part 2a). `setting` is undefined for a `--terminal-type` session.
 */
export function aboutModel(
  setting: { readonly model?: string | undefined } | undefined, argvModel: string | undefined,
): string {
  return setting?.model ?? argvModel ?? '(default)';
}

/**
 * About's Code Page field from a `CodePage` (15c, Task 9 mutation 11): the three fields
 * `AboutConfig.codePage` takes, picked off whichever page `main.ts`'s `aboutNow` passes in. Pulled
 * out so the shape is pinned by a test; `aboutNow` itself has no unit test (main.ts has none), so
 * WHICH page it passes -- `session.currentCodePage()` -- is witnessed only by the Xvfb drive
 * (Task 5's `about: Host EBCDIC code page: ...` line after a Code Page menu pick), not by this test.
 */
export function aboutCodePage(page: CodePage): AboutConfig['codePage'] {
  return { name: page.name, hostCodePage: page.hostCodePage, cgcsgid: page.cgcsgid };
}

/**
 * The About window's whole text: version, configuration, connection. ONE FUNCTION FOR BOTH what
 * the window shows and what Copy copies, so a pasted bug report is exactly what was on screen.
 * `tls` is the front end's, since core never sees it (`ConnectionInfo`'s comment).
 */
export function aboutText(
  version: string, config: AboutConfig, info: ConnectionInfo, tls: string,
): string {
  const lines = [
    version,
    '',
    'Configuration',
    `  Model: ${config.model}`,
    `  Terminal type: ${info.terminalType ?? '(not known)'}`,
    `  Color mode: ${config.colorMode}`,
    `  Host EBCDIC code page: ${config.codePage.name} (${config.codePage.hostCodePage})`,
    `  Host SBCS CGCSGID: GCSGID ${(config.codePage.cgcsgid >>> 16) & 0xffff}, CPGID ${config.codePage.cgcsgid & 0xffff}`,
    `  Font: ${config.font}`,
    `  Color scheme: ${config.scheme}`,
    `  Keymap: ${config.keymap}`,
    '',
    'Connection',
  ];
  if (!info.connected) {
    lines.push('  not connected');
  } else {
    lines.push(
      `  Host: ${info.host ?? '?'}:${info.port ?? '?'}`,
      `  LU: ${info.lu ?? '(none)'}`,
      `  TLS: ${tls}`,
      `  TN3270E: ${info.tn3270e ? 'yes' : 'no'}`,
      `  Connected since: ${info.since?.toISOString() ?? '?'}`,
      `  Bytes in/out: ${info.bytesIn} / ${info.bytesOut}`,
      `  Host records: ${info.recordsIn}`,
    );
  }
  return lines.join('\n');
}

/**
 * About's Font line (B3): the font being drawn, by x3270's own menu label and by the name `-efont`
 * and the preferences file take, so a pasted report says both. Every font is baked into the
 * package, hence "built in". Main passes the CURRENT font, so the line follows View -> Font.
 */
export function aboutFont(font: FontName): string {
  return `${FONT_LABELS[font]}, ${font} (built in)`;
}
