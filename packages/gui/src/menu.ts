/**
 * The application menu. THE FIRST ONE THIS APP HAS HAD -- `setApplicationMenu` was never called
 * before copy/paste needed somewhere to live.
 *
 * ## DELIBERATELY NOT THE FINAL MENU STRUCTURE
 *
 * Edit, View and (geometry sessions only) Model. A connect dialog is roadmapped and will
 * want menus too; guessing their shape now would be a second copy of a decision nobody has taken.
 *
 * ## THE TEMPLATE IS A PURE FUNCTION OF THE PLATFORM, WHICH IS WHY IT IS TESTABLE
 *
 * `process.platform` is read by the CALLER and passed in. A module that read it directly could only
 * be tested on the machine it runs on, and the whole point of the split below is that both halves
 * are asserted on every machine.
 *
 * ## IT IMPORTS NOTHING FROM `electron`, ALSO DELIBERATELY
 *
 * A plain data template, so vitest can call it with no Electron runtime at all. `main.ts` passes
 * the result to `Menu.buildFromTemplate`. That is the same split the transfer window used to stay
 * testable. `@tn3270/core` IS imported, by the Model menu below: it is plain data and pure
 * functions, and the model list and the size wording must come from the one place a connect
 * reads them, not from a copy here. `@tn3270/frontend` for types and for `lookupHost`/`entryTls`
 * (pure, `hostsFile.ts`), so a Recent label resolves exactly as a pick will. `@tn3270/canvas` for
 * View -> Font's list and labels (`FONT_NAMES`, `FONT_LABELS`), the one list `-efont` and the
 * atlas bake also read; `viewScale.ts` already imports that barrel.
 */

import { posix, win32 } from 'node:path';
import { APPEARANCES, type Appearance } from './viewScale.js';
import { FONT_LABELS, FONT_NAMES, type FontName } from '@tn3270/canvas';
import { recentLabel, type RecentHost } from './recentHosts.js';
import {
  KNOWN_MODELS, describeSize, resolveTerminalType, CODE_PAGE_MENU,
  type GeometrySetting, type Oversize, type Size,
} from '@tn3270/core';
import { codePageLabel, entryTls, isReachableName, lookupHost, type GeometryChoice, type HostEntry } from '@tn3270/frontend';

/** The platform strings this file distinguishes. `process.platform`'s type. */
export type Platform = 'darwin' | 'linux' | 'win32' | string;

/**
 * The menu roles this file uses.
 *
 * A LITERAL UNION AND NOT `string`, which is what lets `main.ts` pass the template to
 * `Menu.buildFromTemplate` with no cast at all: Electron's own `role` is a union of its 40-odd
 * role names, and `string` does not overlap with it -- TypeScript rejects even an `as` between
 * them ("neither type sufficiently overlaps"), which would have left a `as unknown as` double
 * cast in main. Naming only the role we actually use keeps that honest AND documents the
 * dependency; adding a role here is a one-word change.
 */
export type MenuRole = 'appMenu' | 'quit' | 'services' | 'hide' | 'hideOthers' | 'unhide';

export interface MenuItemTemplate {
  readonly label?: string;
  readonly role?: MenuRole;
  readonly accelerator?: string;
  readonly id?: string;
  /** A literal union, for the reason `MenuRole` gives. Absent is Electron's `normal`. */
  readonly type?: 'radio' | 'checkbox' | 'separator';
  readonly checked?: boolean;
  readonly enabled?: boolean;
  readonly click?: () => void;
  /**
   * MUTABLE, UNLIKE EVERY FIELD BESIDE IT, and that asymmetry is deliberate rather than an
   * oversight to tidy. Electron's `MenuItemConstructorOptions.submenu` is a MUTABLE array, and a
   * `readonly` one is not assignable to it -- so a `readonly` here would force a double cast in
   * `main.ts` and switch off checking on the whole template to paper over one nested field.
   * Electron is entitled to sort or splice what it is given; `buildMenuTemplate` hands out a fresh
   * array on every call, so there is nothing shared for a caller to corrupt.
   */
  readonly submenu?: MenuItemTemplate[];
}

/**
 * Copy and paste accelerators.
 *
 * ## `Ctrl-C` STAYS CLEAR ON EVERY PLATFORM
 *
 * `canvas/src/keys.ts:72` binds it to `{kind:'clear'}` and the window says so at startup. Clear is
 * an AID needed constantly to dismiss VM's `MORE...` state. On macOS `Cmd` is free, so the native
 * key is available with no conflict; elsewhere `Ctrl-Shift-C` is the terminal-emulator convention,
 * adopted by gnome-terminal and VS Code's terminal for this very collision.
 *
 * REJECTED, and recorded so it is not revisited: "Ctrl-C copies when a selection exists, Clear when
 * it does not." That makes a DESTRUCTIVE AID conditional on invisible state -- the
 * one-path-does-X-and-another-doesn't shape this project has been bitten by at least five times --
 * and its failure mode is a missed Clear on a locked `MORE...` screen.
 *
 * ## THIS ACCELERATOR NOW SHARES ITS CHORD WITH A PAGE BINDING, AND THE OVERLAP IS UNMEASURED
 *
 * 2026-10-27, with the web copy gesture: `canvas/src/keys.ts` claims `Ctrl-Shift-C` in the keydown
 * listener, and on Linux/Windows that is this accelerator's chord. Both routes end at
 * `__tn3270Copy`, so a double fire would copy the same rect to the same clipboard -- idempotent,
 * but it would print `copy: N chars` TWICE, and `select.mjs` asserts on that line.
 *
 * **WHETHER THEY BOTH FIRE IS NOT KNOWN, AND THE HARNESSES HERE CANNOT ANSWER IT.** Measured
 * 2026-10-27: `webContents.sendInputEvent` -- the only input route any harness in this repo has,
 * all 20 call sites in `main.ts` -- **does not trigger menu accelerators at all.** The control run
 * that proves it: with a real `Ctrl+Shift+C` accelerator installed and the page's own keydown
 * listener disabled, the click handler still never fired, so nothing reached the menu. A probe
 * built on that seam therefore reports "no double fire" on every build, whether one exists or not,
 * which is worse than no probe. `xdotool`/`xte` are not on this box, so there is no real-key
 * injector to settle it.
 *
 * The analogous `Ctrl+Shift+V` case WAS measured to fire both -- `forwardPaste`'s docstring in
 * `canvas/src/forwardKeys.ts` is the single home for that measurement, cited here rather than
 * restated for the reason `pasteAccelerator` below spells out. That run predates this finding
 * about `sendInputEvent`, so treat a double fire as the LIKELY case rather than the disproven one. **It needs a human on a real desktop**, which the feature's
 * live pass already owes. If it doubles, the fix is to gate the page branch off `file:` the way
 * `forwardPaste` gates its listener, leaving this accelerator to own the chord in Electron.
 *
 * **2026-12-27, A MEASUREMENT THAT DISAGREES WITH THE 2026-10-27 ONE** (Electron 44, Xvfb,
 * `scripts/paste.mjs`'s `Ctrl-Shift-V` cases): a sendInputEvent'd `Ctrl+Shift+V` that the page
 * leaves UNCLAIMED did fire Edit -> Paste's accelerator -- renaming the accelerator to
 * `Ctrl+Shift+F12` made that case paste nothing -- and one the page claims with `preventDefault()`
 * on the keydown did not: the paste came once, and removing the `preventDefault()` doubled it.
 * So under sendInputEvent at least, a claimed chord does not ALSO fire its accelerator. Why the
 * copy control run above saw no click is not known; real keys are still unmeasured.
 *
 * **2026-12-30, A SECOND, INDEPENDENT CONFIRMATION** (`scripts/print.mjs`'s chord case, for
 * `printAccelerator` below, never claimed by the page): the same shape again -- a sendInputEvent'd
 * `Ctrl+Shift+P` the page does not claim reached the menu accelerator, and a control renaming it
 * to `Ctrl+Shift+F12` made the case fail. **So the 2026-10-27 claim above, "does not trigger menu
 * accelerators at all", is now wrong on two counts, not one, and should be read as describing
 * whatever that one control run hit -- a focus or window mismatch, perhaps -- rather than a
 * property of `sendInputEvent` itself.** Whether Ctrl-Shift-C/X/A double-fire when the renderer
 * CLAIMS them (this accelerator's own open question, restated just above) is still unmeasured:
 * both `Ctrl+Shift+V` runs and this one used a chord the page leaves UNCLAIMED, which is a
 * narrower case than copy's.
 */
export function copyAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+C' : 'Ctrl+Shift+C';
}

/**
 * ## THIS ACCELERATOR IS THE GUI'S ONLY PASTE, AND THAT IS NOW LOAD-BEARING. 2026-10-26.
 *
 * `canvas/src/forwardKeys.ts`'s `forwardPaste` raises `{kind:'paste'}` from a real `paste` EVENT,
 * and `renderer.ts` installs it -- but it refuses to install on `file:`, which is what this app's
 * own window is. So the menu item below is the whole of this front end's paste -- reached on macOS
 * by `Ctrl-Shift-V` too since 2026-12-27, which runs this item's own handler (`pasteChordRoute`).
 *
 * SO DO NOT "FIX" THE GUI'S MISSING `Ctrl+V` BY ADDING A `paste` ARM AND WIDENING THAT GATE. This
 * accelerator and the page's `paste` event OVERLAP rather than compose, so an arm plus a widened
 * gate is a DOUBLE PASTE into a 3270 field -- where a silently doubled dataset name can be a
 * valid different one, the failure `frontend/src/pasteAction.ts` exists to prevent.
 *
 * **`forwardPaste`'S DOCSTRING IS THE SINGLE HOME FOR THE MEASUREMENT** behind both of those
 * claims, and the Electron version it was taken on. Cited rather than restated ON PURPOSE: the
 * numbers were briefly copied into this comment and two others, which put one measurement in five
 * files and would have let an Electron upgrade falsify three of them at once -- the shape
 * `d4fce66` exists to stop. What belongs HERE is the instruction, not the evidence.
 *
 * A native `Ctrl+V` here is a real improvement and is deliberately NOT taken: it needs the
 * accelerator and the event reconciled (one of them has to stop firing), which is a decision
 * about this menu rather than a handler somebody can add.
 */
export function pasteAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+V' : 'Ctrl+Shift+V';
}

/**
 * Where main's `paste-chord` message goes (2026-12-27): Edit -> Paste's OWN handler on macOS, the
 * very function the menu item's `click` is, and nowhere elsewhere. The renderer raises it for
 * `Ctrl-Shift-V` in the macOS GUI only (`canvas/src/keys.ts` `claimsPasteChord`, which has the
 * reasons); this is the second gate, in main, so a renderer that sent it on Linux or Windows --
 * where `pasteAccelerator` above already IS `Ctrl+Shift+V` -- could not paste twice. Returning the
 * handler rather than wrapping it is the point: the clipboard (CLIPBOARD), the modes, the
 * transfer-window focus check and the status notice are `onPaste`'s, with nothing to drift.
 */
export function pasteChordRoute(
  platform: Platform, handlers: Pick<MenuHandlers, 'onPaste'>,
): (() => void) | undefined {
  return platform === 'darwin' ? handlers.onPaste : undefined;
}

/**
 * Cut and Select All (15d piece C2), split for Copy's reason: `Ctrl-X` and `Ctrl-A` are left to
 * the 3270 keyboard as `Ctrl-C` is.
 *
 * ON LINUX AND WINDOWS THE RENDERER'S KEYDOWN ALSO CLAIMS THESE CHORDS (`canvas/src/keys.ts`), so
 * both may fire for one keystroke -- unmeasured, for the reason the note above `copyAccelerator`
 * gives. Harmless either way: the renderer clears the selection after the first Cut, so a second
 * finds nothing selected and does nothing, and Select All twice selects the same screen. On macOS
 * the menu consumes `Cmd-X`/`Cmd-A` before the page sees them.
 *
 * Unselect has no accelerator: `Escape` is the renderer's.
 */
export function cutAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+X' : 'Ctrl+Shift+X';
}

/** Select All's chord: see `cutAccelerator`. */
export function selectAllAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+A' : 'Ctrl+Shift+A';
}

/**
 * File -> Print Screen's chord: `Cmd-P` on macOS, `Ctrl-Shift-P` elsewhere. Split for the reason
 * Copy is: plain `Ctrl-P` could be a 3270 chord one day, and the `Ctrl-Shift` family is where this
 * client's menu chords already live off macOS. Neither is bound in `canvas/src/keys.ts` (its
 * `CTRL` table has no `p`, and the shifted form still case-folds to `p` before that lookup runs,
 * checked 2026-12-30), so the menu accelerator owns the chord and the page claims nothing.
 */
export function printAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+P' : 'Ctrl+Shift+P';
}

/** The screen items' state (15e piece A): the continuous save's file, while one is running. */
export interface ScreenMenu {
  readonly tracing: string | undefined;
}

export interface MenuHandlers {
  readonly onCopy: () => void;
  readonly onPaste: () => void;
  /**
   * Edit -> Cut, Select All and Unselect (15d piece C2): the renderer's selection keys, since the
   * selection lives there. Optional, like every handler added after the first four.
   */
  readonly onCut?: () => void;
  readonly onSelectAll?: () => void;
  readonly onUnselect?: () => void;
  /** Open the keypad window. OPEN, not toggle -- see the View menu below. */
  readonly onKeypad: () => void;
  /** Open the full-keyboard window. OPEN, not toggle, for the same reason. */
  readonly onKeyboard: () => void;
  /**
   * One Model-menu choice. Optional, unlike the four above, because only a geometry-mode session
   * has a Model menu; the other handlers predate it and a caller without it is still complete.
   */
  readonly onGeometry?: (choice: GeometryChoice) => void;
  /**
   * File -> Disconnect (15b C; the Model menu's until then): `session.disconnect()`, which also
   * cancels a connect in flight. In every mode, `--terminal-type` included.
   */
  readonly onDisconnect?: () => void;
  /** File -> Connect... (15b C): open the Connect dialog over the running window. */
  readonly onConnect?: () => void;
  /** One File -> Recent entry (15b C): connect to it at once. */
  readonly onRecent?: (entry: RecentHost) => void;
  /**
   * One File-menu host entry (15b host list, item 11): connect at once to its BASE NAME, as if
   * typed. A name and not an index, as x3270's items carry (`menubar.c:1413-1416`), so repeated
   * base names all reach the first match and the recent recorded means the same host.
   */
  readonly onHost?: (name: string) => void;
  /**
   * File -> Print Screen… (15e piece A): load the current screen into a hidden window and print
   * it. Optional like every File handler added after Disconnect.
   */
  readonly onPrintScreen?: () => void;
  /** File -> Save Screen Contents…: write the screen once, straight to the OS save dialog. */
  readonly onSaveScreen?: () => void;
  /**
   * File -> Save Screen Contents Continuously…, a checkbox. Electron checks/unchecks it on click
   * BEFORE this runs, so the handler must rebuild the menu whatever it decides -- a canceled
   * dialog would otherwise leave it checked with nothing running.
   */
  readonly onSaveScreenTrace?: () => void;
  /**
   * Help -> About TN3270 (and, on macOS, the app menu's About). PRESENT ONLY WITH THIS HANDLER:
   * without it the template keeps Electron's stock `appMenu` role on macOS and has no Help menu,
   * which is what every caller had before the About window existed.
   */
  readonly onAbout?: () => void;
  /** File -> Save Changed Options (the app menu on macOS). Present only with this handler. */
  readonly onSaveOptions?: () => void;
  /** Options -> Color Scheme: one scheme by its canonical name. Live: repaint with it. */
  readonly onScheme?: (name: string) => void;
  /** Options -> Color Mode: true for 3279 color, false for 3278 mono. Applied at the next connect. */
  readonly onColorMode?: (color: boolean) => void;
  /** Options -> Highlight Bold, toggled. */
  readonly onHighlightBold?: () => void;
  /** Options -> Fixed Cursor Color, toggled. */
  readonly onCursorColor?: () => void;
  /** Options -> Overlay Paste (x3270's overlayPaste), toggled. */
  readonly onOverlayPaste?: () => void;
  /** Options -> Margined Paste (x3270's marginedPaste), toggled. */
  readonly onMarginedPaste?: () => void;
  /** Options -> Select URLs (x3270's selectUrl, 15d piece C2), toggled. */
  readonly onSelectUrl?: () => void;
  /** Options -> Code Page (15c): switch to this page by canonical name. Live. */
  readonly onCodePage?: (name: string) => void;
  /**
   * View -> Bigger: one step up the font ladder (B3; `fontLadder.ts`), switching the font when the
   * next step is in another one, and the window resized to it. Was one whole-number scale (B2 2b).
   */
  readonly onBigger?: () => void;
  /** View -> Smaller: one ladder step down. */
  readonly onSmaller?: () => void;
  /** View -> Fit Window: the current font at the largest scale that fits 80% of the work area. */
  readonly onFit?: () => void;
  /** View -> Snap Window: the window resized to exactly the scale it is drawing at. */
  readonly onSnap?: () => void;
  /**
   * View -> Font (B3): draw in this font, the scale choice cleared, so it draws at that font's Fit
   * (spec §2). A switch of atlas only: the session and the connection are untouched.
   */
  readonly onFont?: (font: FontName) => void;
  /** View -> Appearance: the GUI's own windows' theme. */
  readonly onAppearance?: (appearance: Appearance) => void;
}

/**
 * The View menu's inputs (B2 Part 2b; B3 the font ladder), read off the window each refresh.
 *
 * THE LADDER'S ANSWERS, NOT ITS INPUTS. `main.ts` asks `fontLadder.ts`'s `stepFrom` whether a step
 * exists each way from the step being drawn and passes the two booleans, so this file needs no cell
 * sizes and no work area, and its states stay a pure function a test can enumerate. (It took
 * `current`/`max` scale integers until B3; a ladder end is not "scale 1" or "max" any more.)
 */
export interface ViewMenu {
  /** Bigger has a step to go to: `stepFrom(ladder, cells, at, 1) !== undefined`. */
  readonly canBigger: boolean;
  /** Smaller has a step to go to: `stepFrom(ladder, cells, at, -1) !== undefined`. */
  readonly canSmaller: boolean;
  /** The font being drawn; its View -> Font radio is the checked one. */
  readonly font: FontName;
  readonly appearance: Appearance;
}

const APPEARANCE_LABELS: Readonly<Record<Appearance, string>> = { system: 'System', light: 'Light', dark: 'Dark' };

/**
 * The View menu's states, as `optionsMenuStates` is for Options, in menu order. Bigger and Smaller
 * are enabled when the ladder has a step that way; Fit, Snap and every font always (choosing a font
 * draws it at its Fit, which exists even when no ladder step fits the work area). The Font and
 * Appearance radios carry `checked` both ways, and `applyChoiceStates` writes only the true one
 * (the radio quirk). NO `checkbox` ON THE FONTS: that flag writes `false` too, which on a radio
 * selects the item, and the last font would end up checked after every refresh.
 */
export function viewMenuStates(v: ViewMenu): ChoiceState[] {
  return [
    { id: 'view-bigger', enabled: v.canBigger },
    { id: 'view-smaller', enabled: v.canSmaller },
    { id: 'view-fit', enabled: true },
    { id: 'view-snap', enabled: true },
    ...FONT_NAMES.map((f) => ({ id: `font:${f}`, checked: f === v.font, enabled: true })),
    ...APPEARANCES.map((a) => ({ id: `appearance-${a}`, checked: a === v.appearance, enabled: true })),
  ];
}

/**
 * The View menu's scale items, Font submenu and Appearance submenu. CTRL ON EVERY PLATFORM, as
 * Ctrl+K and Ctrl+B are: none of `= - 0` is bound in the 3270 keyboard (`canvas/src/keys.ts` CTRL).
 * Bigger is `Ctrl+=`, not `Ctrl+Plus`: on a US layout `+` needs Shift, and `=` is the key marked
 * `+`, which is what browsers bind for zoom in.
 *
 * FONT IS IN THIS GROUP, AFTER SNAP, NOT UNDER OPTIONS WHERE x3270 PUTS IT (`menubar.c:2365-2398`).
 * The B3 ladder makes x3270's font list part of the same size control as Bigger and Smaller
 * (choosing a font is a jump to its Fit, as Fit Window is for the current one), and that control
 * is under View here. Last in the group, so Bigger..Snap keep their places. Labels and order are
 * x3270's (`fb-x3270:151-158`; the item's own label `Font` is `fb-x3270:979`). No accelerators:
 * x3270 has none for fonts.
 */
function viewScaleItems(v: ViewMenu, handlers: MenuHandlers | undefined): MenuItemTemplate[] {
  const states = new Map(viewMenuStates(v).map((st) => [st.id, st]));
  const state = (id: string) => {
    const st = states.get(id)!;
    return { id, enabled: st.enabled, ...(st.checked !== undefined ? { checked: st.checked } : {}) };
  };
  const click = (fn: (() => void) | undefined) => (fn !== undefined ? { click: fn } : {});
  const onFont = handlers?.onFont;
  const onAppearance = handlers?.onAppearance;
  return [
    { type: 'separator' },
    { label: 'Bigger', accelerator: 'Ctrl+=', ...state('view-bigger'), ...click(handlers?.onBigger) },
    { label: 'Smaller', accelerator: 'Ctrl+-', ...state('view-smaller'), ...click(handlers?.onSmaller) },
    { label: 'Fit Window', accelerator: 'Ctrl+0', ...state('view-fit'), ...click(handlers?.onFit) },
    { label: 'Snap Window', ...state('view-snap'), ...click(handlers?.onSnap) },
    {
      label: 'Font',
      submenu: FONT_NAMES.map((f) => ({
        label: FONT_LABELS[f], type: 'radio' as const, ...state(`font:${f}`),
        ...click(onFont !== undefined ? () => { onFont(f); } : undefined),
      })),
    },
    { type: 'separator' },
    {
      label: 'Appearance',
      submenu: APPEARANCES.map((a) => ({
        label: APPEARANCE_LABELS[a], type: 'radio' as const, ...state(`appearance-${a}`),
        ...click(onAppearance !== undefined ? () => { onAppearance(a); } : undefined),
      })),
    },
  ];
}

/**
 * What one Model-menu item asks for. The type and the rule that applies it
 * (`applyGeometryChoice`) live in `@tn3270/frontend`, so the web gateway's list uses the same one.
 */
export type { GeometryChoice };

/**
 * What the Model menu is built from. `main.ts` reads it off the session each time.
 *
 * `startupFixed` is the `-oversize <cols>x<rows>` given at startup, if any: the spec's choices are
 * PICKED FROM LISTS, NOTHING TYPED (the user's decision, 2026-11-04), so the only fixed size the
 * menu can offer is the one already typed on the command line. A new size is `-oversize` or the
 * CLI's `Set(oversize,...)`.
 */
export interface GeometryMenu {
  readonly models: readonly string[];
  readonly current: GeometrySetting;
  readonly startupFixed?: Size;
  /**
   * Every choice is disabled while true. CONNECTED OR CONNECTING: `setGeometry` refuses both, and
   * an attempt in flight has already resolved the setting it will advertise.
   */
  readonly connected: boolean;
}

/**
 * The File menu's connection items (15b C, spec 2026-11-30-connect-from-running-window). x3270
 * shows its Connect menu only when not PCONNECTED (`x3270/menubar.c:668`) and enables Disconnect
 * whenever PCONNECTED, resolving and pending included (`:650`); Electron disables instead of hiding.
 */
export interface FileMenu {
  readonly connected: boolean;
  readonly connecting: boolean;
  /** Newest first, as `recentHosts.ts` keeps them. */
  readonly recent: readonly RecentHost[];
  /**
   * EVERY ibm_hosts entry, in file order (15b host list): the tree shows the primaries, and a
   * Recent label resolves against all of them. An id's `<i>` is the index here. Empty with no file.
   */
  readonly hosts: readonly HostEntry[];
  /** `-noother` (item 14): hide Connect... when anything is listed. */
  readonly noOther: boolean;
}

interface HostMenuNode { readonly kind: 'menu'; readonly id: string; readonly name: string; readonly children: HostNode[] }
interface HostItemNode { readonly kind: 'host'; readonly index: number; readonly name: string }
type HostNode = HostMenuNode | HostItemNode;

/**
 * THE PRIMARIES AS A TREE (item 10; x3270's `add_menu_hier`, `menubar.c:302-333`): in file order,
 * each `>` component reusing a sibling SUBMENU of exactly (case-sensitively) the same name, else a
 * new one appended -- so `vm>a`, `tk5`, `vm>b` gives one `vm` holding `a` and `b`, before `tk5`,
 * and `VM>c` gets a submenu of its own. Only submenus merge: an item never absorbs a component.
 * A submenu's id is its path (`file-host-menu:vm>x`), unique because merging is by exact name.
 */
function hostTree(hosts: readonly HostEntry[]): HostNode[] {
  const root: HostNode[] = [];
  hosts.forEach((e, index) => {
    // A name no lookup reaches (`lu@mvs`; item 1.6, reported at launch) is not offered: a pick
    // connects by the name, which would dial it as a host spec (finding tls-2). Declared difference.
    if (e.type !== 'primary' || !isReachableName(e.name)) return;
    let level = root;
    const path: string[] = [];
    for (const p of e.parents) {
      path.push(p);
      let sub = level.find((n): n is HostMenuNode => n.kind === 'menu' && n.name === p);
      if (sub === undefined) {
        sub = { kind: 'menu', id: `file-host-menu:${path.join('>')}`, name: p, children: [] };
        level.push(sub);
      }
      level = sub.children;
    }
    level.push({ kind: 'host', index, name: e.name });
  });
  return root;
}

/** The tree's ids in menu order, each submenu before its children. */
function hostIds(nodes: readonly HostNode[]): string[] {
  return nodes.flatMap((n) => (n.kind === 'menu' ? [n.id, ...hostIds(n.children)] : [`file-host:${n.index}`]));
}

/**
 * `-noother`'S CONDITION (item 14; x3270 `if (!any_hosts || !no_other)`, `menubar.c:1432`): hidden
 * only with something to pick instead -- a listed primary (the tree's, so an unreachable one does
 * not count) or a recent. Evaluated per build, so a run that
 * starts with nothing listed shows Connect... until its first recent (main rebuilds the menu then).
 */
function connectHidden(f: Partial<Pick<FileMenu, 'hosts' | 'noOther'>>, recentCount: number): boolean {
  return f.noOther === true && (hostTree(f.hosts ?? []).length > 0 || recentCount > 0);
}

/**
 * What a pick of this recent will really do (item 12): the entry's TLS on a match, else absent.
 * The same one lookup a pick makes (`lookupHost`, which `submitConnect`'s resolution calls): bare
 * names only, `nameKey` comparison, first match, no chaining.
 */
function resolvedTls(hosts: readonly HostEntry[], host: string): boolean | undefined {
  const entry = lookupHost(hosts, host);
  return entry === undefined ? undefined : entryTls(entry);
}

/**
 * The File menu's states, for the template and for `main.ts`'s by-id refresh. Every Recent entry
 * (`file-recent:N`) carries its parent's state too: a disabled parent can still be opened on macOS.
 * So does every host entry and host submenu (item 11: enabled exactly when Recent is). A hidden
 * Connect... (item 14) has no state. Normal items, so no `checked` (`applyChoiceStates`' radio
 * quirk cannot reach them). `hosts`/`noOther` optional, so a caller without a host list is unchanged.
 */
export function fileMenuStates(
  f: Pick<FileMenu, 'connected' | 'connecting'> & Partial<Pick<FileMenu, 'hosts' | 'noOther'>>, recentCount: number,
): ChoiceState[] {
  const busy = f.connected || f.connecting;
  return [
    ...hostIds(hostTree(f.hosts ?? [])).map((id) => ({ id, enabled: !busy })),
    ...(connectHidden(f, recentCount) ? [] : [{ id: 'file-connect', enabled: !busy }]),
    { id: 'file-recent', enabled: !busy },
    ...Array.from({ length: recentCount }, (_v, i) => ({ id: `file-recent:${i}`, enabled: !busy })),
    { id: 'file-disconnect', enabled: busy },
  ];
}

/**
 * File's connection items (item 10): the primaries' tree, a separator only when there are
 * primaries, Connect... (unless item 14 hides it), Recent and Disconnect. With no primaries this is
 * exactly the 15b C menu. Recent stays a submenu even then (x3270 lists recents flat: declared).
 */
function fileConnectionItems(f: FileMenu, handlers: MenuHandlers | undefined): MenuItemTemplate[] {
  const states = new Map(fileMenuStates(f, f.recent.length).map((st) => [st.id, st.enabled]));
  const onRecent = handlers?.onRecent;
  const onHost = handlers?.onHost;
  const recent: MenuItemTemplate[] = f.recent.length === 0
    ? [{ label: '(none)', enabled: false }]
    : f.recent.map((e, i) => ({
      label: recentLabel(e, resolvedTls(f.hosts, e.host)), id: `file-recent:${i}`,
      enabled: states.get(`file-recent:${i}`)!,
      ...(onRecent !== undefined ? { click: () => { onRecent(e); } } : {}),
    }));
  const toItem = (n: HostNode): MenuItemTemplate => (n.kind === 'menu'
    ? { label: n.name, id: n.id, enabled: states.get(n.id)!, submenu: n.children.map(toItem) }
    : {
      label: n.name, id: `file-host:${n.index}`, enabled: states.get(`file-host:${n.index}`)!,
      ...(onHost !== undefined ? { click: () => { onHost(n.name); } } : {}),
    });
  const tree = hostTree(f.hosts);
  const separator: MenuItemTemplate[] = tree.length > 0 ? [{ type: 'separator' }] : [];
  const connect: MenuItemTemplate[] = connectHidden(f, f.recent.length) ? [] : [{
    label: 'Connect…', id: 'file-connect', enabled: states.get('file-connect')!,
    ...(handlers?.onConnect !== undefined ? { click: handlers.onConnect } : {}),
  }];
  return [
    ...tree.map(toItem),
    ...separator,
    ...connect,
    { label: 'Recent', id: 'file-recent', enabled: states.get('file-recent')!, submenu: recent },
    {
      label: 'Disconnect', id: 'file-disconnect', enabled: states.get('file-disconnect')!,
      ...(handlers?.onDisconnect !== undefined ? { click: handlers.onDisconnect } : {}),
    },
  ];
}

/**
 * File's screen items (15e piece A): Print Screen, Save Screen Contents and the checkbox for its
 * continuous form. Both saves go straight to the OS save dialog -- no small dialog any more
 * (decided 2026-12-30) -- so this builder has no `Once`/`Continuously` picker to draw.
 *
 * `(platform === 'win32' ? win32 : posix).basename`, NOT the bare `basename` every other file in
 * this package imports and NOT an unconditional `win32.basename` either. `path.basename` alone is
 * HOST-dependent, which is wrong here: the path in `m.tracing` is a Windows one exactly when
 * `platform` is `'win32'`, not when the process happens to be running on Windows (every test here
 * runs on Linux). But `win32.basename` unconditionally is ALSO wrong, the opposite way: on Linux
 * and macOS `\` is a legal filename character, so `/home/u/a\b.txt` must label as `a\b.txt`, not
 * have everything up to the last `\` stripped as if it were a directory separator. `posix.basename`
 * only ever splits on `/`, which is exactly what a non-Windows path needs.
 */
function screenItems(
  platform: Platform, m: ScreenMenu, handlers: MenuHandlers | undefined,
): MenuItemTemplate[] {
  return [
    {
      label: 'Print Screen…', id: 'print-screen', accelerator: printAccelerator(platform),
      ...(handlers?.onPrintScreen !== undefined ? { click: handlers.onPrintScreen } : {}),
    },
    {
      label: 'Save Screen Contents…', id: 'save-screen',
      ...(handlers?.onSaveScreen !== undefined ? { click: handlers.onSaveScreen } : {}),
    },
    {
      // A CHECKBOX THAT ELECTRON TOGGLES ON CLICK, before the handler runs (see `onSaveScreenTrace`
      // above): the handler must rebuild the menu whatever it decides, or a canceled dialog leaves
      // this checked with nothing running.
      label: m.tracing === undefined
        ? 'Save Screen Contents Continuously…'
        : `Save Screen Contents Continuously (to ${(platform === 'win32' ? win32 : posix).basename(m.tracing)})`,
      id: 'save-screen-trace', type: 'checkbox', checked: m.tracing !== undefined,
      ...(handlers?.onSaveScreenTrace !== undefined ? { click: handlers.onSaveScreenTrace } : {}),
    },
  ];
}

/** One choice item's mutable state. `main.ts` applies these by id; see `modelMenuStates`. */
export interface ChoiceState {
  readonly id: string;
  /** ABSENT on the File menu's items, normal items with nothing to check -- see `applyChoiceStates`. */
  readonly checked?: boolean;
  readonly enabled: boolean;
  /** A checkbox, whose `checked` is written both ways; see `applyChoiceStates`. */
  readonly checkbox?: true;
}

/** The model a setting resolves to, as a `KNOWN_MODELS` key: `IBM-` stripped, core's casing. */
function currentModel(setting: GeometrySetting): string | undefined {
  try {
    // Core's own resolution, so an absent model is the product default (TERMINAL_TYPE, today
    // 3278-2-E) and `ibm-3278-5-e` is 3278-5-E -- exactly what a connect would advertise.
    return resolveTerminalType({ ...(setting.model !== undefined ? { model: setting.model } : {}) })
      .replace(/^IBM-/, '');
  } catch {
    return undefined; // a model core refuses checks nothing rather than guessing one
  }
}

/** Whether a fixed oversize is the startup one: only then is that item honestly checked. */
function isStartupFixed(o: Oversize, startup: Size | undefined): boolean {
  return o.kind === 'fixed' && startup !== undefined
    && o.rows === startup.rows && o.cols === startup.cols;
}

/**
 * Every choice item's `checked` and `enabled`, models first, then the oversize items, in menu
 * order.
 *
 * THE ONE SOURCE OF BOTH THE TEMPLATE AND `main.ts`'S UPDATES. After a click or a connect,
 * `main.ts` MUTATES the built items by id rather than rebuilding the application menu (a rebuild
 * re-creates the macOS app menu and every accelerator to change two booleans) -- and it must,
 * after EVERY click, refused or not: Electron checks a clicked radio item itself, before the
 * handler runs, so a refused choice would otherwise be left showing as chosen.
 */
export function modelMenuStates(g: GeometryMenu): ChoiceState[] {
  const enabled = !g.connected;
  const model = currentModel(g.current);
  const o = g.current.oversize;
  return [
    ...g.models.map((m) => ({ id: `model:${m}`, checked: m === model, enabled })),
    { id: 'oversize:none', checked: o.kind === 'none', enabled },
    { id: 'oversize:auto', checked: o.kind === 'auto', enabled },
    ...(g.startupFixed !== undefined
      ? [{ id: 'oversize:fixed', checked: isStartupFixed(o, g.startupFixed), enabled }]
      : []),
  ];
}

/** The two writable fields of a built Electron `MenuItem` this file touches. */
export interface MutableChoice { checked: boolean; enabled: boolean }

/**
 * Write `states` onto the BUILT menu, looking each item up with `get` (main.ts passes
 * `menu.getMenuItemById`). Pure in the same sense as the template: no Electron import, so the
 * radio rule below is pinned by a test.
 *
 * ONLY `checked = true` IS EVER WRITTEN, BECAUSE WRITING `false` CHECKS THE ITEM. MEASURED on
 * Electron 44.3.0 under Xvfb: in a radio group a/b/c with `a` checked, `c.checked = false` left
 * `c` CHECKED and `a` cleared, and `a.checked = false` on the checked `a` changed nothing -- any
 * assignment to a radio item's `checked` selects it. The first version of this loop wrote every
 * item's boolean and so left the LAST item of each group checked after every refresh, whatever
 * the session held. Selecting the one true item clears the rest of its group, which is all that is
 * needed. (A group with no true item does not arise: `setGeometry` refuses an unknown model, and
 * the only fixed size the menu can set is the startup one, which it offers.)
 */
export function applyChoiceStates(
  states: readonly ChoiceState[], get: (id: string) => MutableChoice | null,
): void {
  for (const st of states) {
    const item = get(st.id);
    if (item === null) continue;
    // A CHECKBOX IS WRITTEN BOTH WAYS: unchecking is its whole point, and the radio quirk above
    // does not apply. MEASURED 2026-11-25, Electron 44 under Xvfb, through the keys seam's
    // `menu:` step: two clicks on Highlight Bold read back `checked=true` then `checked=false`
    // after this function's write, and the same for Fixed Cursor Color.
    if (st.checkbox === true) item.checked = st.checked === true;
    else if (st.checked === true) item.checked = true;
    item.enabled = st.enabled;
  }
}

/**
 * The Model menu: the models as one radio group, a separator, and an
 * Oversize submenu.
 *
 * EACH CHOICE IS DISABLED, NOT THE MENU. The spec says "the whole menu disabled while connected";
 * disabling every item gets that everywhere, where disabling the top-level item is a per-platform
 * question (on macOS a disabled top-level menu cannot even be opened to see what is current), and
 * `Alt-M` pops the SUBMENU up directly, past any parent item, so only per-item state reaches it.
 */
function modelMenu(
  g: GeometryMenu, onGeometry: ((c: GeometryChoice) => void) | undefined,
): MenuItemTemplate {
  const states = new Map(modelMenuStates(g).map((s) => [s.id, s]));
  const item = (id: string, label: string, choice: GeometryChoice): MenuItemTemplate => {
    const s = states.get(id)!;
    return {
      label, id, type: 'radio', checked: s.checked === true, enabled: s.enabled,
      ...(onGeometry !== undefined ? { click: () => { onGeometry(choice); } } : {}),
    };
  };
  const fixed = g.startupFixed;
  return {
    label: 'Model',
    id: 'model',
    submenu: [
      // NO DISCONNECT HERE since 15b C: it is File -> Disconnect, in every mode.
      // The size in words beside each name, the spec's rule for every new message naming a size:
      // the names alone do not say that 3278-4 is the tall one.
      ...g.models.map((m) => {
        const alt = KNOWN_MODELS[m]?.alternate;
        return item(`model:${m}`, alt !== undefined ? `${m} (${describeSize(alt)})` : m, { model: m });
      }),
      { type: 'separator' },
      {
        label: 'Oversize',
        id: 'oversize',
        submenu: [
          item('oversize:none', 'None', { oversize: { kind: 'none' } }),
          item('oversize:auto', 'Auto', { oversize: { kind: 'auto' } }),
          // `<cols>x<rows>` as typed on `-oversize` (x3270's order), then the size in words.
          ...(fixed !== undefined
            ? [item('oversize:fixed', `${fixed.cols}x${fixed.rows} (${describeSize(fixed)})`,
              { oversize: { kind: 'fixed', rows: fixed.rows, cols: fixed.cols } })]
            : []),
        ],
      },
    ],
  };
}

/**
 * What the Options menu is built from (B2 Part 2a). `main.ts` reads it off its live settings and
 * the session each time.
 */
export interface OptionsMenu {
  /** The scheme names, `SCHEME_NAMES`. */
  readonly schemes: readonly string[];
  /** The current scheme's canonical name. */
  readonly scheme: string;
  /** Whether the session draws in color now (`session.colorMode()`). The schemes need it. */
  readonly mode3279: boolean;
  /**
   * The model's prefix as a choice: true 3279, false 3278. ABSENT means no Color Mode items: under
   * `-mono`, as x3270 omits them (`menubar.c:2313`), and for a `--terminal-type` session, which has
   * no model prefix to swap.
   */
  readonly colorModeChoice?: boolean;
  /** Connected or connecting: Color Mode changes the terminal type, so it waits (`menubar.c:2319`). */
  readonly connected: boolean;
  readonly highlightBold: boolean;
  readonly cursorColor: boolean;
  /** Edit -> Paste's modes (15d piece C1): x3270's overlayPaste and marginedPaste. */
  readonly overlayPaste: boolean;
  readonly marginedPaste: boolean;
  /** x3270's selectUrl (15d piece C2): a double click on a URL opens it. */
  readonly selectUrl: boolean;
  /** The current page's canonical name (`Session.currentCodePage().name`); marks the Code Page submenu. */
  readonly codePage: string;
}

const SCHEME_LABELS: Readonly<Record<string, string>> = { default: 'Default', green: 'Green' };

/**
 * The Code Page entries' states (15c): a checkbox per x3270 `charsetList` entry
 * (`CODE_PAGE_MENU`), `codepage:<index>` BY POSITION -- labels and pages both repeat, so neither
 * can be an id -- checked when its page is the current one. When cp870 is current both `Polish
 * (CP 870)` and `Slovenian (CP 870)` are checked, as x3270 marks by page name (`menubar.c:2520-2523`).
 */
export function codePageMenuStates(o: Pick<OptionsMenu, 'codePage'>): ChoiceState[] {
  return CODE_PAGE_MENU.map((m, i) => ({
    id: `codepage:${i}`, checked: m.name === o.codePage, enabled: true, checkbox: true as const,
  }));
}

/**
 * Every Options item's `checked` and `enabled`, in menu order: the one source of the template and of
 * `main.ts`'s updates, as `modelMenuStates` is for the Model menu.
 *
 * The schemes are enabled only in 3279 mode (x3270's Colors item, `menubar.c:2496`). The color modes
 * are disabled while connected (`menubar.c:2319, :2325`). The checkboxes are always enabled. The
 * Code Page entries (15c) are always enabled too: x3270 lets the page change while connected.
 */
export function optionsMenuStates(o: OptionsMenu): ChoiceState[] {
  return [
    ...o.schemes.map((n) => ({ id: `scheme:${n}`, checked: n === o.scheme, enabled: o.mode3279 })),
    ...(o.colorModeChoice !== undefined
      ? [
        { id: 'colormode:3279', checked: o.colorModeChoice, enabled: !o.connected },
        { id: 'colormode:3278', checked: !o.colorModeChoice, enabled: !o.connected },
      ]
      : []),
    { id: 'highlight-bold', checked: o.highlightBold, enabled: true, checkbox: true },
    { id: 'cursor-color', checked: o.cursorColor, enabled: true, checkbox: true },
    { id: 'overlay-paste', checked: o.overlayPaste, enabled: true, checkbox: true },
    { id: 'margined-paste', checked: o.marginedPaste, enabled: true, checkbox: true },
    { id: 'select-url', checked: o.selectUrl, enabled: true, checkbox: true },
    ...codePageMenuStates(o),
  ];
}

/**
 * Options -> Code Page's children (15c): `CODE_PAGE_MENU` walked in order. A label with no
 * `Euro>` prefix becomes a top-level leaf; the first `Euro>` label creates a submenu node at that
 * position, labeled by `codePageLabel` ("With Euro Sign (€)", a deliberate difference from
 * x3270's "Euro"), and every `Euro>` label appends a leaf, prefix stripped, to it. A general
 * one-level split on `>`, the shape x3270's `add_menu_hier` builds for any prefix, not just Euro.
 * `state` and `click` are `optionsMenu`'s own closures, so a leaf's `codepage:<index>` state comes
 * from the same `optionsMenuStates` map the rest of Options is built from.
 */
function codePageItems(
  state: (id: string) => { id: string; checked: boolean; enabled: boolean },
  click: (fn: (() => void) | undefined) => { click?: () => void },
  onCodePage: ((name: string) => void) | undefined,
): MenuItemTemplate[] {
  const top: MenuItemTemplate[] = [];
  const subs = new Map<string, MenuItemTemplate[]>();
  CODE_PAGE_MENU.forEach((m, i) => {
    const sep = m.label.indexOf('>');
    const leaf: MenuItemTemplate = {
      label: sep === -1 ? m.label : m.label.slice(sep + 1),
      type: 'checkbox' as const, ...state(`codepage:${i}`),
      ...click(onCodePage !== undefined ? () => { onCodePage(m.name); } : undefined),
    };
    if (sep === -1) { top.push(leaf); return; }
    const prefix = m.label.slice(0, sep);
    let children = subs.get(prefix);
    if (children === undefined) {
      children = [];
      subs.set(prefix, children);
      top.push({ label: codePageLabel(prefix), submenu: children });
    }
    children.push(leaf);
  });
  return top;
}

/**
 * The Options menu. Per-item enabled state, not a disabled submenu, for the reason `modelMenu`
 * gives.
 */
function optionsMenu(o: OptionsMenu, handlers: MenuHandlers | undefined): MenuItemTemplate {
  const states = new Map(optionsMenuStates(o).map((st) => [st.id, st]));
  const state = (id: string) => {
    const st = states.get(id)!;
    return { id, checked: st.checked === true, enabled: st.enabled };
  };
  const click = (fn: (() => void) | undefined) => (fn !== undefined ? { click: fn } : {});
  const onScheme = handlers?.onScheme;
  const onColorMode = handlers?.onColorMode;
  return {
    label: 'Options',
    id: 'options',
    submenu: [
      {
        label: 'Color Scheme',
        submenu: o.schemes.map((n) => ({
          label: SCHEME_LABELS[n] ?? n, type: 'radio' as const, ...state(`scheme:${n}`),
          ...click(onScheme !== undefined ? () => { onScheme(n); } : undefined),
        })),
      },
      ...(o.colorModeChoice !== undefined
        ? [{
          label: 'Color Mode',
          submenu: ([[true, '3279', '3279 color'], [false, '3278', '3278 mono']] as const).map(([c, id, label]) => ({
            label, type: 'radio' as const, ...state(`colormode:${id}`),
            ...click(onColorMode !== undefined ? () => { onColorMode(c); } : undefined),
          })),
        }]
        : []),
      { type: 'separator' },
      { label: 'Highlight Bold', type: 'checkbox', ...state('highlight-bold'), ...click(handlers?.onHighlightBold) },
      { label: 'Fixed Cursor Color', type: 'checkbox', ...state('cursor-color'), ...click(handlers?.onCursorColor) },
      { label: 'Overlay Paste', type: 'checkbox', ...state('overlay-paste'), ...click(handlers?.onOverlayPaste) },
      { label: 'Margined Paste', type: 'checkbox', ...state('margined-paste'), ...click(handlers?.onMarginedPaste) },
      { label: 'Select URLs', type: 'checkbox', ...state('select-url'), ...click(handlers?.onSelectUrl) },
      { type: 'separator' },
      { label: 'Code Page', submenu: codePageItems(state, click, handlers?.onCodePage) },
    ],
  };
}

/** The menu template for a platform. Handlers are optional so tests can inspect the shape. */
export function buildMenuTemplate(
  platform: Platform, handlers?: MenuHandlers, geometry?: GeometryMenu, options?: OptionsMenu,
  viewMenu?: ViewMenu, fileMenu?: FileMenu, screenMenu?: ScreenMenu,
): readonly MenuItemTemplate[] {
  const edit: MenuItemTemplate = {
    label: 'Edit',
    submenu: [
      {
        label: 'Cut',
        id: 'cut',
        accelerator: cutAccelerator(platform),
        ...(handlers?.onCut !== undefined ? { click: handlers.onCut } : {}),
      },
      {
        label: 'Copy',
        id: 'copy',
        accelerator: copyAccelerator(platform),
        // SPREAD AND NOT `click: handlers?.onCopy`, because `exactOptionalPropertyTypes` is on:
        // an absent handler must leave the key ABSENT rather than present-and-undefined, which is
        // a distinction Electron itself acts on.
        ...(handlers !== undefined ? { click: handlers.onCopy } : {}),
      },
      {
        label: 'Paste',
        id: 'paste',
        accelerator: pasteAccelerator(platform),
        ...(handlers !== undefined ? { click: handlers.onPaste } : {}),
      },
      { type: 'separator' },
      {
        label: 'Select All',
        id: 'select-all',
        accelerator: selectAllAccelerator(platform),
        ...(handlers?.onSelectAll !== undefined ? { click: handlers.onSelectAll } : {}),
      },
      {
        label: 'Unselect',
        id: 'unselect',
        ...(handlers?.onUnselect !== undefined ? { click: handlers.onUnselect } : {}),
      },
    ],
  };
  /**
   * The keypad's MENU route, which is what makes it discoverable.
   *
   * `Ctrl-K` alone is undiscoverable: nothing on screen says the keypad exists, and an operator
   * who has not read the README has no way to find 49 keys behind an unannounced chord. x3270
   * solves this with a keyboard ICON in its own toolbar (`x3270/keypad.bm`, placed by
   * `menubar.c:604`, shipped at three sizes beside a TLS padlock); a menu item is the
   * Electron-native spelling of the same affordance, and this app now has a menu bar to put it in
   * -- which the copy/paste work added, and which was one of the stated reasons for doing that
   * feature first.
   *
   * THE ACCELERATOR IS NOT PLATFORM-SPLIT, unlike Copy and Paste. `Ctrl+K` collides with nothing
   * in the 3270 keyboard -- the collision that forced the Copy/Paste split was `Ctrl-C` being the
   * Clear AID -- and `Ctrl-K` is already c3270's own binding (`Common/fb-c3270:191`) plus the
   * TUI's, so an operator moving between front ends does not learn two spellings. `Alt-K` is
   * honored too, in `canvas/src/keys.ts`, because that is how x3270's Windows keymap spells the
   * same command; only one of them can be shown here, and `Ctrl-K` is the documented one.
   *
   * "KEYPAD" AND NOT "SHOW KEYPAD" OR A CHECKBOX, because this OPENS and does not toggle: the
   * window's own close button closes it. A checked menu item would promise a toggle and then
   * misreport the state the moment the operator closed the window instead.
   */
  /*
    THE FULL KEYBOARD IS THE SECOND VIEW ITEM, 2026-10-23, and everything the note above says
    about discoverability applies to it MORE strongly: the keypad is 49 keys an operator might
    guess at, and this is the entire 122-key 3279 layout behind a chord nothing announces.

    `Ctrl+B` IS NOT PLATFORM-SPLIT, for the reason given above: the Copy/Paste split exists ONLY
    because `Ctrl-C` is the Clear AID. `Ctrl-B` collides with nothing in the 3270 keyboard --
    `canvas/src/keys.ts:85` is its only binding -- so `Cmd+B` on macOS would diverge from the
    documented chord for no collision at all. `menu.test.ts` pins both halves of that.

    "KEYBOARD" BESIDE "KEYPAD", AND THE TWO WORDS ARE CLOSE ENOUGH TO BE A HAZARD. They differ by
    two letters and sit adjacent. That is tolerated rather than fixed with a longer label, because
    these are the names the whole project already uses -- the README, both chords' documentation,
    `KEYPAD_BLOCKS` and `KEYBOARD_3279` -- and inventing a third name for one surface in one menu
    would be worse than the adjacency. The accelerators differ, the ids differ, and a test asserts
    all three are distinct so a copy-paste that wires one to the other's handler fails.
  */
  const view: MenuItemTemplate = {
    label: 'View',
    submenu: [
      {
        label: 'Keypad',
        id: 'keypad',
        accelerator: 'Ctrl+K',
        ...(handlers !== undefined ? { click: handlers.onKeypad } : {}),
      },
      {
        label: 'Keyboard',
        id: 'keyboard',
        accelerator: 'Ctrl+B',
        ...(handlers !== undefined ? { click: handlers.onKeyboard } : {}),
      },
      // THE SCALE ITEMS ONLY WITH A `ViewMenu`, so a caller that passes none keeps the old View.
      ...(viewMenu !== undefined ? viewScaleItems(viewMenu, handlers) : []),
    ],
  };
  // AN APP MENU IS MANDATORY ON macOS: without one the window gets NO menu bar at all, which is a
  // behavioral difference rather than a cosmetic one.
  //
  // THE MODEL MENU ONLY WITH A GEOMETRY, so a caller that passes none gets exactly the old
  // template. `main.ts` passes none for a `--terminal-type` session, which has no model to switch.
  // THE OPTIONS MENU ONLY WITH AN `OptionsMenu`, likewise, between View and Model.
  const menus = [
    edit, view,
    ...(options !== undefined ? [optionsMenu(options, handlers)] : []),
    ...(geometry !== undefined ? [modelMenu(geometry, handlers?.onGeometry)] : []),
  ];
  // QUIT, ON A MENU AND ON A KEY EVERY LAYOUT HAS. macOS's app menu carries Quit (Cmd-Q). Linux and
  // Windows had no Quit item at all, and Ctrl-] needs AltGr on German and French layouts, so they
  // get File -> Quit on Ctrl+Q. `quitChord.ts` ALSO quits on Ctrl-Q in every window's
  // before-input-event, which covers the Connect dialog (shown before this menu is installed) and
  // is what the key harness can drive; this item is what a user sees.
  const file: MenuItemTemplate = { label: 'File', submenu: [{ label: 'Quit', id: 'quit', role: 'quit', accelerator: 'Ctrl+Q' }] };
  // THE CONNECTION ITEMS ONLY WITH A `FileMenu` (15b C), so a caller that passes none keeps the old
  // File menu. FIRST, then a separator, before Save and Quit. On macOS they make a File menu of
  // their own after the app menu, which keeps Save and Quit.
  const connection = fileMenu !== undefined ? fileConnectionItems(fileMenu, handlers) : [];
  // THE SCREEN ITEMS ONLY WITH A `ScreenMenu` (15e piece A), same rule as `connection`: a caller
  // that passes none keeps the template exactly as it was, with no trace of Print Screen or Save
  // Screen Contents anywhere. Between connection and Save, on every platform.
  const screen = screenMenu !== undefined ? screenItems(platform, screenMenu, handlers) : [];
  const sep: MenuItemTemplate = { type: 'separator' };
  // On macOS, connection and screen share ONE File menu of their own, after the app menu, a
  // separator between the two groups only when both are present.
  const macItems: MenuItemTemplate[] = [
    ...connection,
    ...(connection.length > 0 && screen.length > 0 ? [sep] : []),
    ...screen,
  ];
  const macFile: MenuItemTemplate[] = macItems.length > 0 ? [{ label: 'File', submenu: macItems }] : [];
  const onSave = handlers?.onSaveOptions;
  const save: MenuItemTemplate[] = onSave === undefined ? [] : [
    { label: 'Save Changed Options', id: 'save-options', click: onSave }, { type: 'separator' },
  ];
  // Linux and Windows: connection, a separator, screen, a separator, save, a separator, quit.
  // `unshift` reverses its own call order against the final result, so the LAST call here (save)
  // ends up deepest and the FIRST (connection) ends up first.
  if (save.length > 0) file.submenu!.unshift(...save);
  if (screen.length > 0) file.submenu!.unshift(...screen, { type: 'separator' });
  if (connection.length > 0) file.submenu!.unshift(...connection, { type: 'separator' });
  const onAbout = handlers?.onAbout;
  if (onAbout === undefined) return platform === 'darwin' ? [{ role: 'appMenu' }, ...macFile, ...menus] : [file, ...menus];
  const about: MenuItemTemplate = { label: 'About TN3270', id: 'about', click: onAbout };
  if (platform === 'darwin') {
    // The appMenu role's own items, spelled out so its About can be ours rather than Electron's
    // stock panel (which shows no license and no configuration).
    const app: MenuItemTemplate = {
      label: 'TN3270',
      submenu: [about, { type: 'separator' }, ...save, { role: 'services' }, { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' },
        { role: 'quit' }],
    };
    return [app, ...macFile, ...menus];
  }
  return [file, ...menus, { label: 'Help', submenu: [about] }];
}
