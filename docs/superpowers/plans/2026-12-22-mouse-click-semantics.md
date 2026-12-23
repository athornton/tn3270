# 15d piece A: mouse click semantics — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A click moves the cursor in the GUI, the web page and the TUI; a double- or triple-click
selects a word or a line in the GUI and the web page; `-cc` sets word classes; a finished selection
sets PRIMARY on Linux; `-nomouse` turns the TUI's mouse off.

**Architecture:** The canvas renderer counts clicks (a DOM-free `clickCounter.ts`) and sends one
`click` action. A shared `resolveClick` in `frontend` moves the cursor or computes a word or line
rectangle from the real screen, where hidden cells read as blank. The rectangle comes back on a new
optional `onSelect` push channel. The TUI recognizes SGR mouse reports and sends the same `click`
with `clicks: 1`.

**Tech stack:** TypeScript, vitest, Electron 44, the web gateway's WebSocket protocol, Python pty
harness, Xvfb harnesses.

**Spec:** `docs/superpowers/specs/2026-12-22-mouse-click-semantics-design.md`. x3270 citations are to
`~/src/suite3270-4.5`.

## Read this before every task

- **The source beats this plan.** The code below was written against the repo at `7882bd2`, but a
  plan's literal code is a draft. Before each edit, open the file and re-derive the change against
  what is there. If this plan and the source disagree, follow the source and say so in your report.
- **Run the build, not just vitest.** vitest does not typecheck. Every task ends with
  `npm run build && npm run typecheck && npx vitest run <files>`, and the build result is checked.
- **Mutation-check every new test or harness check** named "mutation" below: break the line the
  step names, see the check fail, restore it. Commit first, so a `git checkout --` revert cannot
  eat uncommitted work.
- **Kill processes by PID, never `pkill -f`.**
- Commit messages end with:

  ```
  Generated with AI

  Co-Authored-By: SLAC AI
  ```

## File map

| File | Status | Responsibility |
|---|---|---|
| `packages/frontend/src/charClass.ts` | new | x3270's default class table, `charClassOf`, `parseCharClass` (`reclass`) |
| `packages/frontend/src/wordSelect.ts` | new | `wordAt`, `lineAt` over resolved cells, hidden read as blank |
| `packages/frontend/src/click.ts` | new | `ClickState`, `resolveClick`: move, restore, select, drop |
| `packages/frontend/src/keymap.ts` | modify | `click` and `selected` members of `Action` |
| `packages/frontend/src/actions.ts` | modify | `applyAction` refuses both kinds |
| `packages/frontend/src/prefs.ts` | modify | `-cc` (GUI), `-nomouse` (TUI) |
| `packages/frontend/src/index.ts` | modify | exports |
| `packages/canvas/src/clickCounter.ts` | new | DOM-free click counting, 300 ms |
| `packages/canvas/src/renderer.ts` | modify | send `click`/`selected`, accept `onSelect` |
| `packages/gui/src/preload.cts` | modify | `onSelect` |
| `packages/gui/src/main.ts` | modify | intercept `click`/`selected`, PRIMARY, click seam |
| `packages/gui/src/args.ts` | modify | `-cc` |
| `packages/web/src/protocol.ts` | modify | decode `click`/`selected`; `select` server message |
| `packages/web/src/bridgecore.ts` | modify | `onSelect` |
| `packages/web/src/main.ts` | modify | intercept `click`/`selected` |
| `packages/web/src/args.ts` | modify | `-cc` |
| `packages/tui/src/mouse.ts` | new | SGR report recognizer |
| `packages/tui/src/app.ts` | modify | enable/disable reporting, act on a release |
| `packages/tui/src/args.ts`, `main.ts` | modify | `-nomouse` |
| `packages/fixtures/fake-host.mjs` | new | a plaintext TN3270 host for the GUI and web harnesses |
| `packages/fixtures/traces/synthetic-hidden-field.trace` | new | a hidden field, for the leak check |
| harnesses | modify | `select.mjs`, `browser-clicks.mjs`, `pty-smoke.py` |
| docs | modify | `checklist.yaml` + render, README, scriv fragment |

---

### Task 1: charClass

**Files:**
- Create: `packages/frontend/src/charClass.ts`
- Create: `packages/frontend/test/charClass.test.ts`
- Modify: `packages/frontend/src/index.ts` (add exports)

- [ ] **Step 1: Write the failing test.** The table in the test is pasted from x3270
  (`x3270/select.c:176-210`), independently of the one in the source file, so a typo in either
  fails.

```ts
import { describe, it, expect } from 'vitest';
import { DEFAULT_CHAR_CLASS, charClassOf, parseCharClass } from '../src/charClass.js';

// x3270/select.c:176-210, suite3270 4.5, pasted verbatim.
const X3270 = [
  32, 1, 1, 1, 1, 1, 1, 1, 1, 32, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 58, 59, 60, 61, 62, 63,
  64, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 91, 92, 93, 94, 48,
  96, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 123, 124, 125, 126, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175,
  176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 178, 188, 189, 190, 191,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 215, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 247, 48, 48, 48, 48, 48, 48, 48, 48,
];

describe('the default character classes', () => {
  it('is x3270\'s table, all 256 entries', () => {
    expect(DEFAULT_CHAR_CLASS).toEqual(X3270);
  });
  it('keeps the table\'s quirk: » (0xBB) is class 178, not 187', () => {
    expect(charClassOf(0xbb)).toBe(178);
  });
  it('puts letters, digits and underscore in one class, and space and NUL in another', () => {
    expect(new Set(['A', 'z', '0', '9', '_', 'é'].map((c) => charClassOf(c.codePointAt(0)!)))).toEqual(new Set([48]));
    expect(charClassOf(0x20)).toBe(32);
    expect(charClassOf(0x00)).toBe(32);
    expect(charClassOf(0xa0)).toBe(32);
  });
  it('gives each code point from 0x100 up a class of its own, as ucs4_class does', () => {
    expect(charClassOf(0x2190)).toBe(0x2190);
    expect(charClassOf(0x2191)).not.toBe(charClassOf(0x2190));
  });
});

describe('parseCharClass, x3270\'s reclass grammar', () => {
  it('sets one entry: high:value', () => {
    const t = parseCharClass('45:48');
    expect(t[45]).toBe(48);
    expect(t[46]).toBe(46);
  });
  it('sets a range: low-high:value, several separated by commas', () => {
    const t = parseCharClass('33-47:48,58:48');
    for (let i = 33; i <= 47; i++) expect(t[i]).toBe(48);
    expect(t[58]).toBe(48);
    expect(t[59]).toBe(59);
  });
  it('leaves the default table untouched', () => {
    parseCharClass('45:48');
    expect(DEFAULT_CHAR_CLASS[45]).toBe(45);
  });
  it.each([
    [''], ['45'], ['45:'], [':48'], ['-45:48'], ['45-:48'], ['50-40:48'], ['256:1'], ['1:256'],
    ['45:48,'], ['4 5:48'], ['45;48'], ['1-2-3:4'],
  ])('refuses %j', (spec) => {
    expect(() => parseCharClass(spec)).toThrow(/-cc/);
  });
});
```

- [ ] **Step 2: Run it and see it fail.**
  `npx vitest run packages/frontend/test/charClass.test.ts`. Expected: FAIL, cannot resolve
  `../src/charClass.js`.

- [ ] **Step 3: Write `charClass.ts`.** Port `reclass` (`x3270/select.c:247-311`) as a state
  machine over the same three registers. Where x3270 pops an error and keeps the entries it had
  already applied, this throws and applies nothing: a malformed `-cc` is a startup error.

```ts
/**
 * Word classes for double-click selection: x3270's `char_class` table and its `reclass` parser.
 * x3270/select.c:176-210 (the table) and :247-311 (`reclass`), suite3270 4.5.
 *
 * Two cells are in the same word when their classes are equal. Code points of 0x100 and up are
 * each their own class (`ucs4_class`, select.c:314-317).
 */

/** x3270's default table, indexed by Latin-1 code point. Ported value for value, quirks included. */
export const DEFAULT_CHAR_CLASS: readonly number[] = Object.freeze([
  // (the 256 values, exactly as in the test's X3270 array, 16 per line)
]);

/** A full 256-entry table: the default, or the default with `-cc` applied. */
export type CharClasses = readonly number[];

export function charClassOf(cp: number, classes: CharClasses = DEFAULT_CHAR_CLASS): number {
  return cp < 0x100 ? classes[cp]! : cp;
}

/**
 * `-cc`/`charClass`: `[low-]high:value[,...]`, every number 0-255. Returns a new table; throws
 * an error naming `-cc` on anything x3270's `reclass` would reach `fail:` for.
 */
export function parseCharClass(spec: string, base: CharClasses = DEFAULT_CHAR_CLASS): number[] {
  const out = [...base];
  const fail = (): never => { throw new Error(`-cc: cannot parse ${JSON.stringify(spec)}: want [low-]high:value[,...], each 0-255`); };
  let n = -1;
  let low = -1;
  let high = -1;
  for (let i = 0; ; i++) {
    const c = i < spec.length ? spec[i]! : '\0';
    if (c >= '0' && c <= '9') {
      n = (n === -1 ? 0 : n) * 10 + (c.charCodeAt(0) - 48);
      if (n > 255) fail();
    } else if (c === '-') {
      if (n === -1 || low !== -1) fail();
      low = n; n = -1;
    } else if (c === ':') {
      if (n === -1) fail();
      high = n; n = -1;
    } else if (c === ',' || c === '\0') {
      if (n === -1 || high === -1) fail();
      const value = n;
      if (low === -1) low = high;
      if (high < low) fail();
      for (let k = low; k <= high; k++) out[k] = value;
      n = -1; low = -1; high = -1;
      if (c === '\0') return out;
    } else {
      fail();
    }
  }
}
```

  Fill `DEFAULT_CHAR_CLASS` by copying the 256 values from `x3270/select.c:176-210`, not from the
  test. Check one detail against `reclass` before trusting the test list: `'1-2-3:4'` fails on the
  second `-` because `low !== -1` (select.c's `if (n == -1 || low != -1) goto fail`).

- [ ] **Step 4: Export.** In `packages/frontend/src/index.ts` add
  `export { DEFAULT_CHAR_CLASS, charClassOf, parseCharClass, type CharClasses } from './charClass.js';`

- [ ] **Step 5: Run.** `npm run build && npm run typecheck && npx vitest run packages/frontend/test/charClass.test.ts`. Expected: PASS.

- [ ] **Step 6: Mutation.** Change `DEFAULT_CHAR_CLASS`'s 0xBB entry to 187: the table test and the
  quirk test fail. Restore.

- [ ] **Step 7: Commit.** `git add packages/frontend/src/charClass.ts packages/frontend/test/charClass.test.ts packages/frontend/src/index.ts && git commit -m "frontend: x3270's word classes and its charClass parser"` (plus the attribution lines).

---

### Task 2: wordAt and lineAt

**Files:**
- Create: `packages/frontend/src/wordSelect.ts`
- Create: `packages/frontend/test/wordSelect.test.ts`
- Modify: `packages/frontend/src/index.ts`

The cells are `ResolvedCell`s from core's `resolve(snapshot)`. `text` is a space for nulls and
field attribute positions already (`core/src/render.ts:108`), and is STILL THE REAL CHARACTER in
a hidden field, so this module must read a hidden cell as a space itself.

- [ ] **Step 1: Write the failing test.** Build screens with core's real `Screen`, as
  `frontend/test/paste.test.ts` does; put characters in with `cp037.encode`.

```ts
import { describe, it, expect } from 'vitest';
import { Screen, cp037, resolve } from '@tn3270/core';
import { wordAt, lineAt } from '../src/wordSelect.js';
import { parseCharClass } from '../src/charClass.js';

/** A 24x80 screen; `row0` is written from address 1 after a field attribute at 0. */
function screen(row0: string, attr = 0x00): { cells: ReturnType<typeof resolve>; cols: number } {
  const s = new Screen({ rows: 24, cols: 80 });
  s.setFieldAttribute(0, attr);
  [...cp037.encode(row0)].forEach((b, i) => { s.setChar(1 + i, b); });
  return { cells: resolve(s.snapshot(), {}), cols: 80 };
}

describe('wordAt', () => {
  it('selects the run of same-class characters around the cell, on one row', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    // col 3 is inside OPTION (cols 1-6)
    expect(wordAt(cells, cols, 0, 3)).toEqual({ top: 0, left: 1, bottom: 0, right: 6 });
  });
  it('stops at a punctuation class change: === is one word, > is another', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    expect(wordAt(cells, cols, 0, 8)).toEqual({ top: 0, left: 8, bottom: 0, right: 10 });
    expect(wordAt(cells, cols, 0, 11)).toEqual({ top: 0, left: 11, bottom: 0, right: 11 });
  });
  it('selects a run of blanks when the click is on a blank, and stops at the row\'s end', () => {
    const { cells, cols } = screen('AB');
    expect(wordAt(cells, cols, 0, 40)).toEqual({ top: 0, left: 3, bottom: 0, right: 79 });
  });
  it('does not run onto the next row', () => {
    const { cells, cols } = screen('X'.repeat(79));
    expect(wordAt(cells, cols, 0, 5)).toEqual({ top: 0, left: 1, bottom: 0, right: 79 });
  });
  it('treats the field attribute cell as a blank (class 32), so a word stops at it', () => {
    const { cells, cols } = screen('WORD');
    expect(wordAt(cells, cols, 0, 2)).toEqual({ top: 0, left: 1, bottom: 0, right: 4 });
  });
  it('reads a HIDDEN field as blanks: a double-click there reveals neither text nor its end', () => {
    const { cells, cols } = screen('SECRET', 0x0c);
    expect(cells[1]!.hidden).toBe(true);
    // Every cell of the row is blank-class, so the word is the whole row.
    expect(wordAt(cells, cols, 0, 3)).toEqual({ top: 0, left: 0, bottom: 0, right: 79 });
  });
  it('applies a -cc table: with . in the word class, 3.4 is one word', () => {
    const { cells, cols } = screen('OPTION ===> 3.4');
    // Columns: O=1 .. N=6, space 7, === 8-10, > 11, space 12, 3=13, .=14, 4=15.
    expect(wordAt(cells, cols, 0, 13)).toEqual({ top: 0, left: 13, bottom: 0, right: 13 });
    expect(wordAt(cells, cols, 0, 13, parseCharClass('46:48'))).toEqual({ top: 0, left: 13, bottom: 0, right: 15 });
  });
});

describe('lineAt', () => {
  it('is the whole row', () => {
    expect(lineAt(80, 5)).toEqual({ top: 5, left: 0, bottom: 5, right: 79 });
  });
});
```

- [ ] **Step 2: Run it and see it fail.** `npx vitest run packages/frontend/test/wordSelect.test.ts`.

- [ ] **Step 3: Write `wordSelect.ts`.**

```ts
import type { ResolvedCell } from '@tn3270/core';
import { charClassOf, DEFAULT_CHAR_CLASS, type CharClasses } from './charClass.js';

/** An inclusive rectangle of cells, the shape `extractText` and the renderer use. */
export interface CellRect { top: number; left: number; bottom: number; right: number }

/**
 * x3270's `select_word_x` (x3270/select.c:332-421) without its URL pass (selectUrl, piece C):
 * from (row, col), left and right while the class is unchanged, never past the row's ends (x3270
 * crosses a row only on GR_WRAP, which is NVT-only).
 *
 * A HIDDEN CELL READS AS A SPACE, as x3270's FA_IS_ZERO branch does. `ResolvedCell.text` is the
 * real character there, so this line is what keeps a double-click from showing where a password
 * ends. The field attribute cell is already a space in `text` (class 32, like x3270's `ec` 0).
 */
export function wordAt(
  cells: readonly Pick<ResolvedCell, 'text' | 'hidden'>[], cols: number, row: number, col: number,
  classes: CharClasses = DEFAULT_CHAR_CLASS,
): CellRect {
  const classAt = (c: number): number => {
    const cell = cells[row * cols + c];
    const ch = cell === undefined || cell.hidden ? ' ' : cell.text;
    return charClassOf(ch.codePointAt(0) ?? 0x20, classes);
  };
  const want = classAt(col);
  let left = col;
  while (left > 0 && classAt(left - 1) === want) left--;
  let right = col;
  while (right < cols - 1 && classAt(right + 1) === want) right++;
  return { top: row, left, bottom: row, right };
}

/** x3270's `select_line` (select.c:434-441): the whole row. */
export function lineAt(cols: number, row: number): CellRect {
  return { top: row, left: 0, bottom: row, right: cols - 1 };
}
```

  Check `ResolvedCell.text` for a GE/APL cell: if it can be more than one code point, `codePointAt(0)`
  is the class of the first, which is what x3270's `ucs4` does for one cell.

- [ ] **Step 4: Export** `wordAt`, `lineAt` and `type CellRect` from `packages/frontend/src/index.ts`.
  If `CellRect` collides with an existing export, name it `WordRect` instead and use that name in
  Tasks 3-8.

- [ ] **Step 5: Run** the build, typecheck and the test. Expected: PASS.

- [ ] **Step 6: Mutation.** Replace `cell.hidden ? ' ' : cell.text` with `cell.text`: the hidden test
  must fail (the word becomes `SECRET`'s cells). Restore.

- [ ] **Step 7: Commit:** `frontend: wordAt and lineAt, x3270's select_word and select_line`.

---

### Task 3: the `click` and `selected` actions, refused by applyAction

**Files:**
- Modify: `packages/frontend/src/keymap.ts` (the `Action` union, beside `copy` at :141)
- Modify: `packages/frontend/src/actions.ts` (beside the `copy` guard at :89)
- Modify: `packages/frontend/test/actions.test.ts`

- [ ] **Step 1: Failing tests** in `actions.test.ts`, following how the file already tests the `copy`
  refusal (find it and copy its setup):

```ts
it('refuses click: the front end owns the mouse', () => {
  expect(() => applyAction(session, { kind: 'click', row: 0, col: 0, clicks: 1, gen: 1 }))
    .toThrow(/does not handle click/);
});
it('refuses selected: the front end owns PRIMARY', () => {
  expect(() => applyAction(session, { kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 0 } }))
    .toThrow(/does not handle selected/);
});
```

- [ ] **Step 2: Run, see both fail** (a type error counts: run `npm run typecheck`).

- [ ] **Step 3: Add the union members** in `keymap.ts`, after the `copy` member, with a comment in the
  file's style saying who raises each and who handles it:

```ts
  /**
   * A mouse click on a screen cell (15d piece A), raised by `canvas/src/renderer.ts` and the TUI.
   * `clicks` is the count within x3270's 300 ms (1 moves the cursor, 2 a word, 3 a line). `gen`
   * is the renderer's press number, echoed on `onSelect` so a stale answer is dropped. Resolved by
   * `frontend/src/click.ts`'s `resolveClick` in each front end; `applyAction` refuses it.
   */
  | { kind: 'click'; row: number; col: number; clicks: 1 | 2 | 3; gen: number }
  /**
   * A selection was finished (a drag, or an `onSelect` answer). The Linux GUI writes PRIMARY from
   * it; everyone else ignores it. `applyAction` refuses it.
   */
  | { kind: 'selected'; rect: { top: number; left: number; bottom: number; right: number } }
```

- [ ] **Step 4: Add the guards** in `actions.ts`, after the `copy` guard and outside the `try`, for
  the reason the comments above them give:

```ts
  if (action.kind === 'click') {
    throw new Error('applyAction does not handle click: the front end owns the mouse');
  }
  if (action.kind === 'selected') {
    throw new Error('applyAction does not handle selected: the front end owns PRIMARY');
  }
```

  Update the docstring's list of front-end-only kinds (it names them; it does not count them), and
  check `satisfies never` at `actions.ts:203` still compiles.

- [ ] **Step 5: Find every other exhaustive switch over `Action`** that now fails to compile:
  `npm run build 2>&1 | grep -E "error TS"`. Known places that pattern-match kinds:
  `gui/src/main.ts`'s action listener, `web/src/main.ts`, `web/src/protocol.ts`, the TUI's
  `apply`. Do NOT add handlers there yet. If the build fails only on exhaustiveness elsewhere, add a
  temporary refusal matching that file's style and say so in the report; Tasks 6-9 replace it.

- [ ] **Step 6: Run** the build, typecheck and `packages/frontend/test/actions.test.ts`. Expected: PASS.

- [ ] **Step 7: Run the web integration test now**, because it catches the "neither" state the
  two-branch rule forbids: `npx vitest run packages/web/test/integration.test.ts`. A `click` sent
  from a client must not crash the gateway. If the test has a list of every `Action` kind
  (`SWALLOWED`/`REFUSED`), it will tell you; add both kinds to `REFUSED` for now, with the
  rejection in `protocol.ts` (`throw new Error('click is not accepted yet')`). Task 7 moves them.

- [ ] **Step 8: Commit:** `frontend: click and selected actions, refused by applyAction`.

---

### Task 4: resolveClick

**Files:**
- Create: `packages/frontend/src/click.ts`
- Create: `packages/frontend/test/click.test.ts`
- Modify: `packages/frontend/src/index.ts`

- [ ] **Step 1: Failing test.** A stub session with a real `Screen` and `Keyboard`, so 3270 mode can
  be set either way (a real `Session` from a replay is never in 3270 mode).

```ts
import { describe, it, expect } from 'vitest';
import { Screen, Keyboard, KeyboardState, Oia, cp037 } from '@tn3270/core';
import { newClickState, resolveClick, type ClickSession } from '../src/click.js';

function stub(in3270: boolean): ClickSession & { screen: Screen } {
  const screen = new Screen({ rows: 24, cols: 80 });
  screen.setFieldAttribute(0, 0x00);
  [...cp037.encode('OPTION ===>')].forEach((b, i) => { screen.setChar(1 + i, b); });
  screen.cursor = 500;
  const keyboard = new Keyboard(screen, new Oia());
  return { screen, keyboard, is3270Mode: () => in3270 };
}
const click = (row: number, col: number, clicks: 1 | 2 | 3) =>
  ({ kind: 'click' as const, row, col, clicks, gen: 1 });

describe('resolveClick', () => {
  it('click 1 moves the cursor in 3270 mode', () => {
    const s = stub(true);
    expect(resolveClick(s, newClickState(), click(1, 10, 1))).toEqual({ kind: 'moved', cursor: 90 });
    expect(s.screen.cursor).toBe(90);
  });
  it('click 1 is dropped outside 3270 mode, and the cursor stays', () => {
    const s = stub(false);
    expect(resolveClick(s, newClickState(), click(1, 10, 1))).toEqual({ kind: 'dropped', reason: 'not in 3270 mode' });
    expect(s.screen.cursor).toBe(500);
  });
  it('clicks 2 and 3 select in ANY mode, as x3270 tests IN_3270 only for click 1', () => {
    const s = stub(false);
    expect(resolveClick(s, newClickState(), click(0, 3, 2))).toEqual({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } });
    expect(resolveClick(s, newClickState(), click(0, 3, 3))).toEqual({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 79 } });
  });
  it('click 2 puts back the cursor click 1 moved, then selects', () => {
    const s = stub(true);
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    expect(s.screen.cursor).toBe(3);
    resolveClick(s, st, click(0, 3, 2));
    expect(s.screen.cursor).toBe(500);
  });
  it('click 3 after click 2 does not restore a second time', () => {
    const s = stub(true);
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    resolveClick(s, st, click(0, 3, 2));
    s.screen.cursor = 700;            // the operator typed or tabbed in between
    resolveClick(s, st, click(0, 3, 3));
    expect(s.screen.cursor).toBe(700);
  });
  it('moves while the keyboard is locked, as x3270\'s cursor_move does', () => {
    const screen = new Screen({ rows: 24, cols: 80 });
    const oia = new Oia();
    oia.inhibit(KeyboardState.AwaitingFirstWrite);
    const s: ClickSession = { screen, keyboard: new Keyboard(screen, oia), is3270Mode: () => true };
    expect(resolveClick(s, newClickState(), click(2, 0, 1))).toEqual({ kind: 'moved', cursor: 160 });
    expect(screen.cursor).toBe(160);
  });
  it.each([[24, 0], [0, 80], [-1, 0], [0, -1]])('drops a click at (%i, %i), outside the current screen', (row, col) => {
    const s = stub(true);
    expect(resolveClick(s, newClickState(), click(row, col, 1))).toEqual({ kind: 'dropped', reason: 'off the screen' });
    expect(resolveClick(s, newClickState(), click(row, col, 2))).toEqual({ kind: 'dropped', reason: 'off the screen' });
  });
});
```

  `KeyboardState.AwaitingFirstWrite` is the member name the source comment at `core/src/oia.ts:13`
  describes; check the enum's exact spelling before running.

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Write `click.ts`.**

```ts
import { resolve, type ScreenSnapshot } from '@tn3270/core';
import { DEFAULT_CHAR_CLASS, type CharClasses } from './charClass.js';
import { lineAt, wordAt, type CellRect } from './wordSelect.js';

/** What `resolveClick` needs of a session. `Session` satisfies it; tests stub it. */
export interface ClickSession {
  is3270Mode(): boolean;
  readonly screen: { readonly rows: number; readonly cols: number; cursor: number; snapshot(): ScreenSnapshot };
  readonly keyboard: { moveCursor(addr: number): void };
}

/** Per session: the cursor click 1 moved from, which clicks 2 and 3 put back (x3270's `saved_cursor_addr`). */
export interface ClickState { saved: number | undefined }
export function newClickState(): ClickState { return { saved: undefined }; }

export type ClickOutcome =
  | { kind: 'moved'; cursor: number }
  | { kind: 'selected'; rect: CellRect }
  | { kind: 'dropped'; reason: 'not in 3270 mode' | 'off the screen' };

/**
 * x3270's `SelectUp_xaction` (x3270/select.c), the part after the click count: click 1 moves the
 * cursor in 3270 mode, clicks 2 and 3 put it back and select a word or a line in any mode.
 *
 * CHECKED AGAINST THE CURRENT SCREEN: a host write or a size change can land between the frame the
 * operator clicked and this action.
 */
export function resolveClick(
  session: ClickSession, state: ClickState,
  action: { readonly row: number; readonly col: number; readonly clicks: 1 | 2 | 3 },
  classes: CharClasses = DEFAULT_CHAR_CLASS,
): ClickOutcome {
  const { rows, cols } = session.screen;
  const { row, col } = action;
  if (row < 0 || row >= rows || col < 0 || col >= cols) return { kind: 'dropped', reason: 'off the screen' };
  if (action.clicks === 1) {
    state.saved = undefined;
    if (!session.is3270Mode()) return { kind: 'dropped', reason: 'not in 3270 mode' };
    state.saved = session.screen.cursor;
    const addr = row * cols + col;
    session.keyboard.moveCursor(addr);
    return { kind: 'moved', cursor: addr };
  }
  if (state.saved !== undefined) {
    session.keyboard.moveCursor(state.saved);
    state.saved = undefined;
  }
  if (action.clicks === 3) return { kind: 'selected', rect: lineAt(cols, row) };
  const snap = session.screen.snapshot();
  return { kind: 'selected', rect: wordAt(resolve(snap, {}), snap.cols, row, col, classes) };
}
```

  Check `resolve`'s options: whatever the GUI passes when it extracts copy text (`gui/src/main.ts`'s
  `copy` arm calls `resolve(snapshot)`), pass the same here, so the word is found over the text
  that a copy would give.

- [ ] **Step 4: Export** `newClickState`, `resolveClick` and the three types.

- [ ] **Step 5: Run** the build, typecheck and the test. Expected: PASS.

- [ ] **Step 6: Mutations,** one at a time: delete the `is3270Mode` check (the not-3270 test fails);
  delete the restore block (the click-2 test fails); change `row >= rows` to `row > rows` (the
  `[24, 0]` case fails). Restore each.

- [ ] **Step 7: Commit:** `frontend: resolveClick, x3270's SelectUp after the click count`.

---

### Task 5: clickCounter (DOM-free)

**Files:**
- Create: `packages/canvas/src/clickCounter.ts`
- Create: `packages/canvas/test/clickCounter.test.ts`

`renderer.ts` is a browser entry point no test can import, so the counting moves here, as
`tintCache.ts` and `copyCache.ts` did. This file must stay free of value imports from workspace
packages (`renderer-imports.test.ts`).

- [ ] **Step 1: Failing test.**

```ts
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
```

- [ ] **Step 2: Run, see it fail.**

- [ ] **Step 3: Write it.**

```ts
/**
 * x3270's click count (x3270/select.c, `SelectUp_xaction`): a release within CLICK_INTERVAL of the
 * previous one adds a click; a fourth wraps to one. Pure, so vitest can drive it with fake times.
 * A drag is not a click, and ends any count in progress.
 */
export const CLICK_INTERVAL_MS = 300;

export interface ClickCounter {
  /** A release with no drag, at `now` ms; returns this click's number, 1-3. */
  release(now: number): 1 | 2 | 3;
  /** A press became a drag. */
  dragged(): void;
}

export function createClickCounter(): ClickCounter {
  let count = 0;
  let upAt = Number.NEGATIVE_INFINITY;
  return {
    release(now) {
      if (now - upAt > CLICK_INTERVAL_MS) count = 0;
      upAt = now;
      count = count >= 3 ? 1 : count + 1;
      return count as 1 | 2 | 3;
    },
    dragged() { count = 0; upAt = Number.NEGATIVE_INFINITY; },
  };
}
```

- [ ] **Step 4: Run** the build, typecheck, this test and `packages/canvas/test/renderer-imports.test.ts`. Expected: PASS.

- [ ] **Step 5: Mutation:** `>` to `>=` in the interval test; the 300 ms case fails. Restore.

- [ ] **Step 6: Commit:** `canvas: clickCounter, x3270's 300 ms click count`.

---

### Task 6: the renderer sends clicks and takes `onSelect`

**Files:**
- Modify: `packages/canvas/src/renderer.ts` (the `declare global` bridge type at :66-78; `mousedown` at :709; `mouseup` at :801; `mousemove` at :817)
- Modify: `packages/web/src/bridgecore.ts` (`BridgeApi`, beside `onFlash` at :366; declaration only here)

No unit test can import `renderer.ts`; the harnesses in Tasks 11-12 are its tests. Keep each edit
small and read the comments around each listener first: they record the measured traps.

- [ ] **Step 1: The bridge type.** In both `renderer.ts`'s `Window.tn3270` and `bridgecore.ts`'s
  `BridgeApi`, add (rect spelled inline in `bridgecore.ts`, as its own comment requires):

```ts
      /** OPTIONAL: a double- or triple-click's word or line, resolved by main or the gateway. */
      onSelect?(fn: (rect: CellRect, gen: number) => void): void;
```

- [ ] **Step 2: State.** Beside `anchor`/`focus` (:120), add:

```ts
const clicks = createClickCounter();
/** This page's press number; a `click` carries it, and an `onSelect` with an older one is dropped. */
let gen = 0;
/** The press that began this gesture cleared a selection, so its release moves nothing (x3270's `click_unselected`). */
let pressCleared = false;
```

  and `import { createClickCounter } from './clickCounter.js';` beside the `selection.js` import.

- [ ] **Step 3: mousedown.** Just before `copyCache.invalidate()` (the press replaces the selection),
  record whether there was one, and number the press:

```ts
  pressCleared = selectedRect() !== null;
  gen += 1;
```

- [ ] **Step 4: mousemove.** Where `moved` latches true (`moved = true; crossed = true;`), add
  `clicks.dragged();`.

- [ ] **Step 5: mouseup.** Replace the listener body so a release that was not a drag sends a click.
  Use the `focus` cell (set on press, unchanged without motion):

```ts
window.addEventListener('mouseup', (e) => {
  const ended = dragging;
  const cell = focus;
  const wasDrag = moved;
  release();
  if (!ended) return;
  if (wasDrag) { prefetchSelection(); announceSelected(); return; }
  if (cell === null || e.button !== 0) return;
  const n = clicks.release(e.timeStamp);
  if (n === 1 && pressCleared) return;
  window.tn3270.sendAction({ kind: 'click', row: cell.row, col: cell.col, clicks: n, gen });
});
```

  `e.timeStamp` is milliseconds and monotonic within the page, which is all the interval needs.
  Check the existing `mouseup` comment's claim that `dragging` must be read before `release()`;
  this keeps that order.

- [ ] **Step 6: announceSelected and onSelect.**

```ts
/** A finished selection, for PRIMARY on the Linux GUI. Everyone else ignores the action. */
function announceSelected(): void {
  const rect = selectedRect();
  if (rect !== null) window.tn3270.sendAction({ kind: 'selected', rect });
}

/**
 * A double- or triple-click's answer: treat it exactly as a finished drag. Dropped when it answers
 * an older press than the latest, or when a real error is up.
 */
window.tn3270.onSelect?.((rect, forGen) => {
  if (forGen !== gen || (errored && !noticeOnly) || last === undefined) return;
  anchor = { row: rect.top, col: rect.left };
  focus = { row: rect.bottom, col: rect.right };
  moved = true;
  copyCache.invalidate();
  paint(last);
  prefetchSelection();
  announceSelected();
});
```

  Place the `onSelect` registration after `prefetchSelection` is declared, or rely on function
  hoisting as `forwardCopy` does; the `copyCache` const is declared above, so there is no TDZ (see
  the memory note on optional chaining and TDZ: load the page under Xvfb to prove it, Task 11).

- [ ] **Step 7: Build and typecheck.** `npm run build && npm run typecheck`. Then run the existing
  harnesses that drive this file, unchanged, and expect them to stay green:
  `node packages/gui/scripts/select.mjs` (5 cases) and `node packages/web/scripts/browser-clicks.mjs`
  (25). `webClickNoCopy` now also sends a `click`; that is expected, and the check is about the
  clipboard, so it must still pass. If a later check in that file depends on the cursor position,
  report it rather than editing the check.

- [ ] **Step 8: Commit:** `canvas: the renderer sends click and selected, and takes onSelect`.

---

### Task 7: the web gateway

**Files:**
- Modify: `packages/web/src/protocol.ts` (`decodeClientMessage`'s action branch near `copy` at :547; `ServerMessage` union)
- Modify: `packages/web/src/main.ts` (the action handler beside `copy` at :647)
- Modify: `packages/web/src/bridgecore.ts` (implement `onSelect`, dispatch `select`)
- Modify: `packages/web/src/args.ts` (`-cc`)
- Test: `packages/web/test/protocol.test.ts`, `packages/web/test/integration.test.ts`, `packages/web/test/bridgecore.test.ts` (it already tests `onFlash` dispatch; follow it)

- [ ] **Step 1: Failing protocol tests**, in `protocol.test.ts`, following the `copy` rect tests:

```ts
it('accepts a well-formed click', () => {
  const m = decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 2, col: 5, clicks: 2, gen: 7 } }));
  expect(m).toEqual({ kind: 'action', action: { kind: 'click', row: 2, col: 5, clicks: 2, gen: 7 } });
});
it.each([
  [{ row: 1.5, col: 0, clicks: 1, gen: 1 }, /click row/],
  [{ row: -1, col: 0, clicks: 1, gen: 1 }, /click row/],
  [{ row: 0, col: '3', clicks: 1, gen: 1 }, /click col/],
  [{ row: 0, clicks: 1, gen: 1 }, /click col/],
  [{ row: 0, col: 0, clicks: 4, gen: 1 }, /click clicks/],
  [{ row: 0, col: 0, clicks: 1 }, /click gen/],
])('refuses a malformed click %j', (fields, msg) => {
  expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'click', ...fields } }))).toThrow(msg);
});
it('accepts selected with a rect, and refuses one without', () => {
  expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'selected' } }))).toThrow(/selected needs a rect/);
});
it('encodes a select answer as plain JSON with exactly kind, rect and gen', () => {
  const rect = { top: 1, left: 1, bottom: 1, right: 6 };
  const back = JSON.parse(inflateSync(encodeServerMessage({ kind: 'select', rect, gen: 7 })).toString()) as Record<string, unknown>;
  expect(back).toEqual({ kind: 'select', rect, gen: 7 });
});
```

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: Decode.** In `decodeClientMessage`, after the `copy` check:

```ts
    if (aKind === 'click') {
      const a = action as Record<string, unknown>;
      for (const k of ['row', 'col', 'gen'] as const) {
        const v = a[k];
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new Error(`click ${k} must be a non-negative integer`);
      }
      if (a['clicks'] !== 1 && a['clicks'] !== 2 && a['clicks'] !== 3) throw new Error('click clicks must be 1, 2 or 3');
    }
    if (aKind === 'selected') {
      checkRect((action as { rect?: unknown }).rect, 'selected');
    }
```

  Remove Task 3's temporary rejection. Add `| { kind: 'select'; rect: {top: number; left: number; bottom: number; right: number}; gen: number }`
  to `ServerMessage`, with a comment in the union's style.

- [ ] **Step 4: Intercept** in `main.ts`, beside the `copy` arm. The gateway keeps one
  `ClickState` per session: put it where the session is created (`newClickState()`), next to
  whatever per-session state already lives there.

```ts
      if (msg.action.kind === 'click') {
        const outcome = resolveClick(session, clickState, msg.action, charClasses);
        process.stdout.write(`click: ${outcome.kind}${outcome.kind === 'moved' ? ` cursor=${outcome.cursor}` : ''}${outcome.kind === 'dropped' ? ` ${outcome.reason}` : ''}\n`);
        if (outcome.kind === 'selected') {
          conn.sendBinary(encodeServerMessage({ kind: 'select', rect: outcome.rect, gen: msg.action.gen }));
        }
        if (outcome.kind === 'moved' || outcome.kind === 'selected') repaint?.();
        return;
      }
      if (msg.action.kind === 'selected') return;
```

  The log line carries a cursor address and never text. `charClasses` is the parsed `-cc` table
  (Step 6), or `DEFAULT_CHAR_CLASS`.

- [ ] **Step 5: The bridge.** In `bridgecore.ts`, handle the `select` server message the way `alarm`
  reaches `flashFns`: a `selectFns` list, `onSelect: (fn) => { selectFns.push(fn); }`, and on
  `select` call each with `(msg.rect, msg.gen)`. Shape-check `rect` and `gen` on the way in (the
  file's decode path already validates other server messages; follow it). Add a test beside the
  `onFlash` one.

- [ ] **Step 6: `-cc` for the gateway.** In `web/src/args.ts`, beside `-visualbell`, a value flag:

```ts
      case '-cc': {
        const v = next('-cc');            // use the file's own "needs a value" helper
        parseCharClass(v);                // a malformed value is a startup error naming -cc
        charClass = v;
        continue;
      }
```

  Add it to the usage string. In `main.ts`, build `charClasses` once:
  `const charClasses = args.charClass !== undefined ? parseCharClass(args.charClass) : DEFAULT_CHAR_CLASS;`

- [ ] **Step 7: Integration test.** In `integration.test.ts`, send a `click` (clicks 1) and assert the
  session survives (the file's "tab after X" pattern), then a `click` with clicks 2 and assert a
  `select` frame comes back with the gen sent. Remove both kinds from any `REFUSED` list Task 3
  touched; `selected` belongs in `SWALLOWED`.

- [ ] **Step 8: Run** the build, typecheck and `npx vitest run packages/web`. Expected: PASS.

- [ ] **Step 9: Mutation:** delete the `clicks` check in the decoder; the `clicks: 4` test fails.
  Restore.

- [ ] **Step 10: Commit:** `web: the gateway resolves clicks and answers with select`.

---

### Task 8: the Electron GUI

**Files:**
- Modify: `packages/gui/src/preload.cts` (beside `onFlash` at :49)
- Modify: `packages/gui/src/main.ts` (the `ipcMain.on('action')` listener at :2592, beside the `copy` arm at :2726)
- Modify: `packages/gui/src/args.ts` (`-cc`, beside `-visualbell` at :276)
- Modify: `packages/frontend/src/prefs.ts` (`GUI_PREF_KEYS`, `VALUE_FLAGS`)
- Test: `packages/gui/test/args.test.ts`, `packages/frontend/test/prefs.test.ts`

- [ ] **Step 1: Failing tests:** `parseArgs([... '-cc', '46:48', 'host'])` sets `charClass: '46:48'`;
  `-cc 1:256` fails with a message naming `-cc`; `prefsToArgv({ cc: '46:48' }, GUI_PREF_KEYS)` gives
  `['-cc', '46:48']`; `argvToPrefs` reads it back. Follow the existing `-codepage` tests in both files.

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: `-cc`.** Parse it in `gui/src/args.ts` as in Task 7 Step 6. Add
  `{ key: 'cc', flag: '-cc', type: 'string' }` to `GUI_PREF_KEYS` and `'-cc'` to `VALUE_FLAGS` in
  `prefs.ts`.

- [ ] **Step 4: preload.**

```ts
  onSelect: (fn: (rect: { top: number; left: number; bottom: number; right: number }, gen: number) => void) => {
    ipcRenderer.on('select', (_e, rect, gen) => { fn(rect, gen); });
  },
```

- [ ] **Step 5: main.** One `ClickState` for the session (`const clickState = newClickState();`
  where `session` is created) and `charClasses` built from `args.charClass` as in Task 7. In the
  action listener, after the `copy` arm:

```ts
    if (action.kind === 'click') {
      const outcome = resolveClick(session, clickState, action, charClasses);
      process.stdout.write(`click: ${outcome.kind}${outcome.kind === 'moved' ? ` cursor=${outcome.cursor}` : ''}${outcome.kind === 'dropped' ? ` ${outcome.reason}` : ''}\n`);
      if (outcome.kind === 'selected' && !win.isDestroyed()) win.webContents.send('select', outcome.rect, action.gen);
      if (outcome.kind !== 'dropped') send();
      return;
    }
    if (action.kind === 'selected') {
      if (process.platform === 'linux') {
        const snapshot = session.screen.snapshot();
        const text = extractText(resolve(snapshot), snapshot.cols, action.rect);
        if (text !== '') clipboard.writeText(text, 'selection');
        process.stdout.write(`primary: ${text.length} chars\n`);
      }
      return;
    }
```

  The `action` reaches here from `isActionShaped`, which checks only `kind`: the GUI's own windows
  are the only senders, but a throw in this listener freezes main (see the comments above it), so
  check `row`, `col`, `clicks` and `gen` with the same tests as Task 7 Step 3 before `resolveClick`,
  and drop a malformed one with `action dropped: click: malformed` on stdout. Same for `selected`'s
  rect. Put the two checks in a small exported function in `gui/src/actionFunnel.ts` and unit-test
  it there.

  Check that a child window (keypad, keyboard) cannot raise either kind: `forwardKeys` forwards
  `actionForKey`'s results, and no key binds `click` or `selected`, so it cannot. Say so in a
  comment.

- [ ] **Step 6: Run** the build, typecheck and `npx vitest run packages/gui packages/frontend`. Expected: PASS.

- [ ] **Step 7: Commit:** `gui: resolve clicks in main, PRIMARY on Linux, -cc`.

---

### Task 9: the TUI's SGR recognizer

**Files:**
- Create: `packages/tui/src/mouse.ts`
- Create: `packages/tui/test/mouse.test.ts`

- [ ] **Step 1: Failing test.**

```ts
import { describe, it, expect } from 'vitest';
import { matchMouseReport, MOUSE_ON, MOUSE_OFF } from '../src/mouse.js';

const b = (s: string) => Uint8Array.from(Buffer.from(s, 'latin1'));

describe('matchMouseReport, SGR (1006) reports', () => {
  it('reads a button-1 release: ESC [ < 0 ; x ; y m, 1-based', () => {
    expect(matchMouseReport(b('\x1b[<0;21;3m'))).toEqual({ length: 10, report: { button: 0, x: 21, y: 3, release: true } });
  });
  it('reads a press with the final M', () => {
    expect(matchMouseReport(b('\x1b[<0;1;1M'))?.report?.release).toBe(false);
  });
  it('reads three-digit coordinates, past the old 223 limit', () => {
    expect(matchMouseReport(b('\x1b[<0;240;100m'))?.report).toEqual({ button: 0, x: 240, y: 100, release: true });
  });
  it('consumes only the report, leaving typed text after it', () => {
    expect(matchMouseReport(b('\x1b[<0;5;5mABC'))?.length).toBe(9);
  });
  it('says PARTIAL for a report split across reads', () => {
    expect(matchMouseReport(b('\x1b[<0;2'))).toBe('partial');
    expect(matchMouseReport(b('\x1b['))).toBe('partial');
    expect(matchMouseReport(b('\x1b[<'))).toBe('partial');
  });
  it('is not a report for anything else, so the key scan sees it', () => {
    expect(matchMouseReport(b('\x1b[A'))).toBeNull();
    expect(matchMouseReport(b('A'))).toBeNull();
    expect(matchMouseReport(b('\x1bOP'))).toBeNull();
  });
  it('consumes a malformed report whole, with no report, so no [ is typed', () => {
    expect(matchMouseReport(b('\x1b[<0;x;3m'))).toEqual({ length: 6, report: undefined });
  });
  it('enables and disables press/release reporting and SGR encoding', () => {
    expect(MOUSE_ON).toBe('\x1b[?1000h\x1b[?1006h');
    expect(MOUSE_OFF).toBe('\x1b[?1006l\x1b[?1000l');
  });
});
```

- [ ] **Step 2: Run, see it fail.**

- [ ] **Step 3: Write `mouse.ts`.**

```ts
/**
 * xterm mouse reporting in SGR form (mode 1006), as c3270 gets it from ncurses.
 * A report is `ESC [ < b ; x ; y` then `M` (press) or `m` (release); x and y are 1-based.
 * Variable length, so it is matched here, ahead of the key table, as `printableRun` is.
 */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';

export interface MouseReport { button: number; x: number; y: number; release: boolean }

/** A longer run than this without a final byte is not a report we will finish. */
const MAX_REPORT = 32;

/**
 * `null`: not a report (let the key scan have it). `'partial'`: a prefix of one, wait for more.
 * Otherwise the bytes to consume, and the report, or `undefined` for a malformed one consumed whole.
 */
export function matchMouseReport(bytes: Uint8Array): { length: number; report: MouseReport | undefined } | 'partial' | null {
  const prefix = [0x1b, 0x5b, 0x3c];             // ESC [ <
  for (let i = 0; i < prefix.length; i++) {
    if (i >= bytes.length) return 'partial';
    if (bytes[i] !== prefix[i]) return null;
  }
  for (let i = prefix.length; i < bytes.length && i < MAX_REPORT; i++) {
    const c = bytes[i]!;
    if (c === 0x4d || c === 0x6d) {               // M, m
      const body = String.fromCharCode(...bytes.subarray(prefix.length, i));
      const m = /^(\d+);(\d+);(\d+)$/.exec(body);
      const report = m === null ? undefined
        : { button: Number(m[1]), x: Number(m[2]), y: Number(m[3]), release: c === 0x6d };
      return { length: i + 1, report };
    }
    if (!((c >= 0x30 && c <= 0x39) || c === 0x3b)) {   // not a digit or ;
      return { length: i + 1, report: undefined };
    }
  }
  return bytes.length >= MAX_REPORT ? { length: MAX_REPORT, report: undefined } : 'partial';
}
```

  The malformed test expects length 6 for `ESC [ < 0 ; x`: the `x` is the first non-digit, consumed
  with what came before. Check the TUI's key table: if `ESC [ <` is already a prefix of a bound key,
  report it, because this recognizer runs first.

- [ ] **Step 4: Run** the build, typecheck and the test. Expected: PASS.

- [ ] **Step 5: Commit:** `tui: an SGR mouse report recognizer`.

---

### Task 10: the TUI acts on a click; `-nomouse`

**Files:**
- Modify: `packages/tui/src/app.ts` (start-up writes at :392; `restore` near :490; `onInput` near :654; `pump` near :699)
- Modify: `packages/tui/src/args.ts` (beside `-visualbell` at :238), `packages/tui/src/main.ts` (:146 usage, :355 options)
- Modify: `packages/frontend/src/prefs.ts` (`TUI_PREF_KEYS`)
- Test: `packages/tui/test/app.test.ts` (it drives `App` with a fake stdin/stdout; follow it), `packages/tui/test/args.test.ts`, `packages/frontend/test/prefs.test.ts`

- [ ] **Step 1: Failing tests,** in the App test file:
  - start-up writes `MOUSE_ON` after `\x1b[?1049h`; with `mouse: false` it never does;
  - `restore()` writes `MOUSE_OFF` before `\x1b[?1049l`, on quit and on the error path (`bail`);
  - feeding `\x1b[<0;21;3m` to `onInput` on a 24x80 screen in a 24x80+1 terminal (`rowOffset` 0,
    `colOffset` 0) on a session in 3270 mode moves `session.screen.cursor` to `2 * 80 + 20 = 180`;
  - a press (`M`), a wheel report (`\x1b[<64;5;5M`) and a button-2 release move nothing and type
    nothing;
  - a release on the OIA row (y = 25) moves nothing;
  - with the keypad overlay open, a release is consumed and moves nothing;
  - `\x1b[<0;2` then, after the escape timeout, `1;3m` types no `[` into the field.

  If the App tests cannot make a session report 3270 mode, inject the click resolver's
  `ClickSession` the way the tests already inject the session, and say how in the report.

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: Options.** Add `mouse?: boolean` to the App options (default true) beside
  `visualBell` (app.ts:214), store it, and in `args.ts` parse `-nomouse` (bare) into
  `mouse = false`; pass it through `main.ts`; add it to the usage line. Add
  `{ key: 'nomouse', flag: '-nomouse', type: 'bare' }` to `TUI_PREF_KEYS`.

- [ ] **Step 4: Enable and disable.**

```ts
    this.stdout.write('\x1b[?1049h\x1b[2J');   // alternate screen buffer, cleared
    if (this.mouse) this.stdout.write(MOUSE_ON);
```

  and in `restore()`, immediately before `this.stdout.write('\x1b[?1049l');`:

```ts
    if (this.mouse) this.stdout.write(MOUSE_OFF);
```

  `restore` is idempotent and every exit path calls it (read its comment); this adds no path.

- [ ] **Step 5: Recognize, first.** At the very top of `onInput`, before the overlay and transfer
  interceptions, so an open overlay never sees report bytes, strip reports; and in `pump`, try
  `matchMouseReport` before `printableRun`:

```ts
  onInput(bytes: Uint8Array): void {
    if (this.overlayShown || this.transferShown) {
      bytes = this.dropMouseReports(bytes);
      if (bytes.length === 0) return;
    }
    // ...the existing body
```

```ts
      const mouse = matchMouseReport(bytes);
      if (mouse === 'partial') { /* fall through to the existing PARTIAL wait below */ }
      else if (mouse !== null) {
        this.buffer.splice(0, mouse.length);
        if (mouse.report !== undefined) this.onMouse(mouse.report);
        continue;
      }
```

  The `'partial'` case must reach the existing "every prefix was PARTIAL" timer, which discards a
  truncated sequence on expiry: check that `lookup` returns `PARTIAL` for `ESC [ <`; if it returns
  `null` instead, the scan would discard the bytes early, so handle `'partial'` here by arming the
  same timer and returning.

  `dropMouseReports` removes whole reports with `matchMouseReport` and keeps every other byte. A
  partial report while an overlay is up is dropped too; say so in its comment.

- [ ] **Step 6: Act.**

```ts
  /** c3270's BUTTON1_RELEASED (c3270/screen.c:1756): a release on a screen cell moves the cursor. */
  private onMouse(r: MouseReport): void {
    if (!r.release || r.button !== 0) return;
    const screen = this.session.screen;
    const place = layout(this.terminal(), { rows: screen.rows, cols: screen.cols });
    const row = r.y - 1 - place.rowOffset;
    const col = r.x - 1 - place.colOffset;
    const outcome = resolveClick(this.session, this.clickState, { row, col, clicks: 1 });
    if (outcome.kind === 'moved') this.draw();
  }
```

  `resolveClick` drops a cell off the screen, which covers the OIA row and the borders.
  `this.clickState = newClickState()` is a field. Check `layout`'s argument types against
  `render.ts:160` and what `app.ts:366` passes.

- [ ] **Step 7: Run** the build, typecheck and `npx vitest run packages/tui packages/frontend`. Expected: PASS.

- [ ] **Step 8: Mutations:** delete the `MOUSE_OFF` write (the restore test fails); swap
  `rowOffset` for `colOffset` in `onMouse` with a test layout where they differ (add one: a 30x90
  terminal); delete `!r.release ||` (the press test fails). Restore each.

- [ ] **Step 9: Commit:** `tui: a click moves the cursor, as in c3270; -nomouse`.

---

### Task 11: a fake host, and the GUI harness

**Files:**
- Create: `packages/fixtures/fake-host.mjs`
- Create: `packages/fixtures/traces/synthetic-hidden-field.trace`
- Modify: `packages/gui/src/main.ts` (a click seam beside `maybeSelect` at :3420)
- Modify: `packages/gui/scripts/select.mjs`

- [ ] **Step 1: The fake host.** Port `pty-smoke.py`'s `_negotiate_connection` and `screen_record`
  to Node, exported as `startFakeHost()` returning `{ port, records, close }`, where `records` is
  every inbound 3270 record, IAC-undoubled, split on `IAC EOR`. Plaintext only. Negotiation exactly
  as the Python: `IAC DO TTYPE`; on `IAC WILL TTYPE`, `IAC SB TTYPE SEND IAC SE`; on the `IS` reply,
  `IAC DO EOR IAC WILL EOR IAC DO BINARY IAC WILL BINARY`, 300 ms, then the Erase/Write record and
  `IAC EOR`. Every byte from `pty-smoke.py`, not from memory.

- [ ] **Step 2: Validate the fake host against real s3270 before trusting it:**
  `~/src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270 -model 3278-2 C:127.0.0.1:<port>`,
  then send `MoveCursor(2,20)` and `Enter()` on its stdin. The host must record
  `7d c2 f4`: AID Enter, then 180 in 12-bit form (180 >> 6 = 2 gives `c2`, 180 & 63 = 52 gives
  `f4`, from `pty-smoke.py`'s `addr12` table). Record the result in the
  commit message. If s3270 does not reach 3270 mode against it, the host is wrong.

- [ ] **Step 3: The hidden-field trace.** Copy `synthetic-ispf-like.trace`'s header style and its
  two negotiation lines, then one record: `f5 c3 11 40 40 1d 4c` + `SECRET` in cp037 (`e2 c5 c3 d9 c5 e3`)
  + `1d 60` + `OPEN` (`d6 d7 c5 d5`) + `ff ef`. `4c` is unprotected and non-display (0x0C), with
  the graphic-converting bit; check the attribute byte against `core/src/constants.ts` and the
  screen it replays to with `node -e` before using it.

- [ ] **Step 4: A click seam.** `TN3270_GUI_CLICK='row,col,n'`: like `maybeSelect`, find the cell
  center with `__tn3270CellCenter`, send `n` `mouseDown`/`mouseUp` pairs 50 ms apart with
  `clickCount` 1..n and no motion, wait 300 ms, then print
  `click: clipboard=${JSON.stringify(clipboard.readText())} primary=${JSON.stringify(clipboard.readText('selection'))}`
  after calling `__tn3270Copy()`. Gate it exactly as `SEAM.select` is gated (see :4132).

- [ ] **Step 5: select.mjs cases,** each asserting exact text, with the clipboard seeded with a
  sentinel first (the file's pattern):
  - double-click on (1,3) of the ISPF replay copies `OPTION`, and on Linux PRIMARY is `OPTION`;
  - triple-click on (1,3) copies ` OPTION ===>` (the row, trailing spaces trimmed);
  - double-click on (0,3) of the hidden-field trace leaves the sentinel on the clipboard and PRIMARY
    holds no `SECRET`;
  - against `startFakeHost()` (GUI started with the host's port and the plaintext flag the GUI
    uses; find it in `connect.mjs`): a single click on (2,20), then the seam types Enter
    (`sendInputEvent` keyDown `Return`); the host's last record starts `7d` + `addr12(180)`.

- [ ] **Step 6: Mutations:** in `renderer.ts`, make the `mouseup` click branch return before
  `sendAction` (the click cases fail); in `click.ts`, drop the hidden rule (the hidden case fails).

- [ ] **Step 7: CI.** If `select.mjs` gained a host-driven case, check `.github/workflows/package.yml`
  runs it on Linux under Xvfb already; PRIMARY assertions are Linux-only, so gate them on
  `process.platform`.

- [ ] **Step 8: Commit:** `gui: click harness cases, a fake host, and a hidden-field trace`.

---

### Task 12: the web harness

**Files:**
- Modify: `packages/web/scripts/browser-clicks.mjs`

The file catalogs each check (name, kind, what, mutant) before running it; follow that.

- [ ] **Step 1: `webDoubleClickWord`** (live, replay): CDP `Input.dispatchMouseEvent` press/release
  twice on (1,3), `clickCount` 1 then 2; then the copy chord; the OS clipboard holds `OPTION`.
  Mutant: `click.ts` returns `lineAt` for clicks 2.
- [ ] **Step 2: `webTripleClickLine`** (live, replay): three clicks; the clipboard holds ` OPTION ===>`.
- [ ] **Step 3: `webClickMovesCursor`:** a second gateway on `startFakeHost()`'s port (no
  `--replay`), one click on (2,20), Enter, and the host's last record starts `7d` + `addr12(180)`.
  Mutant: `resolveClick` returns before `moveCursor`.
- [ ] **Step 4: Run** `node packages/web/scripts/browser-clicks.mjs`: every old check and the new
  ones pass. Run each mutant once and record the counts in the catalog, as the file does.
- [ ] **Step 5: Commit:** `web: click, double-click and triple-click checks in browser-clicks`.

---

### Task 13: pty-smoke

**Files:**
- Modify: `packages/tui/scripts/pty-smoke.py`

- [ ] **Step 1: Click and check.** After the `XYZ` echo and before the resize block, write the SGR
  press and release for (row 2, col 20) — `\x1b[<0;21;3M\x1b[<0;21;3m` in a 25x80 pty — then
  `\r` (Enter), then wait up to 2 s for `host.inbound` to contain `bytes([0x7d]) + addr12(180)`.
- [ ] **Step 2: Three checks** added to `checks`:
  - `("a click moved the cursor (Read Modified at row 3 col 21)", clicked)`
  - `("enabled mouse reporting", b"\x1b[?1000h\x1b[?1006h" in out)`
  - `("disabled mouse reporting before leaving the alternate screen", out.rfind(b"\x1b[?1000l") != -1 and out.rfind(b"\x1b[?1000l") < out.rfind(b"\x1b[?1049l"))`
- [ ] **Step 3: A `-nomouse` sub-run** (follow `prompt_mode`'s shape): start with `-nomouse`, quit,
  and check `b"\x1b[?1000h"` never appears.
- [ ] **Step 4: Run** `python3 packages/tui/scripts/pty-smoke.py`: 15 of 15 plus the sub-run.
- [ ] **Step 5: Mutations:** delete the `MOUSE_OFF` write (the third check fails); make `onMouse`
  return at once (the first fails). Restore.
- [ ] **Step 6: Commit:** `tui: pty-smoke checks the click and the mouse teardown`.

---

### Task 14: live checks

- [ ] **Step 1: TUI on TK5.** With `live-drive.py`, log on to TSO, open ISPF option 3.4, click into
  the Dsname Level field with a synthetic SGR report, type a prefix, Enter. The dataset list for
  that prefix proves the host saw the cursor and the data where the click put them. Record the
  transcript path.
- [ ] **Step 2: GUI on TK5.** The same by hand or with the click seam against the live host, and a
  double-click on a dataset name copies exactly that name.
- [ ] **Step 3: Record both** in `docs/live-testing.md`, dated, with what was clicked and what came back.

---

### Task 15: documentation and parity

**Files:**
- Modify: `docs/parity/checklist.yaml`, then render `docs/parity.md` with the repo's renderer (never by hand)
- Modify: `README.md` (Staging 15d; *What is not implemented*; the TUI's options, including the Shift-to-select note)
- Create: a scriv fragment in `changelog.d/`

- [ ] **Step 1: Rows.** `move-cursor`: done for all three front ends, evidence the code and tests
  from Tasks 4, 6-10 and the harness checks; `select-copy`: the click, word, line and PRIMARY gaps
  closed (the browser cannot write PRIMARY: say so); `word-select-char-class`: done (`-cc` in GUI and
  gateway); add the c3270 `mouse` resource cross-reference to `move-cursor`'s TUI note, naming
  `-nomouse` as ours. Live evidence from Task 14.
- [ ] **Step 2: Render and check:** the repo's parity render and its `check` command, and the
  render test.
- [ ] **Step 3: README.** Mark 15d piece A done, with B and C still open; remove what *What is not
  implemented* says about clicks; document `-cc` and `-nomouse` in each front end's options.
- [ ] **Step 4: scriv** fragment: Added — a click moves the cursor (GUI, web, TUI); double- and
  triple-click select a word or a line; `-cc`; PRIMARY on Linux; `-nomouse`.
- [ ] **Step 5: Full verification:** `npm run build && npm run typecheck && npx vitest run`, the
  parity check, `select.mjs`, `browser-clicks.mjs`, `pty-smoke.py`, and the existing
  `clicks.mjs`, `keys.mjs` and `connect.mjs`. Report each count.
- [ ] **Step 6: Commit:** `docs: 15d piece A, the parity rows, README and changelog`.
