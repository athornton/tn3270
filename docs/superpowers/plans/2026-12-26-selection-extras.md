# 15d piece C2: extend, Select All, Cut and Select URL — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** x3270's selection extras in the GUI and the browser: a right-button extend, Shift-arrow
growth, Select All, Unselect, Cut, and an opt-in Select URL.

**Architecture:** The renderer owns the selection, so extend, grow, select-all and unselect are pure
rectangle functions in `canvas/src/selection.ts`, applied by `renderer.ts`. Cut is two existing-
shaped messages on one ordered channel: the existing copy, then a new `{kind:'cut', rect}` that only
blanks, through a new `Session.cut`. Select URL is an option to the shared `resolveClick`, whose
`selected` outcome gains a `url` that the GUI hands to `shell.openExternal` and the gateway hands
back to the page for `window.open`.

**Tech stack:** TypeScript monorepo (core ← frontend ← canvas/gui/web), vitest, Electron 44 under
Xvfb for the harnesses.

**Spec:** `docs/superpowers/specs/2026-12-26-selection-extras-design.md`. Branch `selection-extras`.

---

## Read this first (every implementer)

- **The repository beats this plan.** The code below is a draft written against `b439a0e`. Before
  each step, read the file you are changing, and where the plan's code disagrees with the repo
  (a name, a signature, a line, a pattern), follow the repo and say so in your report. Plans in
  this project have shipped with wrong literal code before.
- **Gate before every commit:** `npm run build && npm run typecheck && npm run typecheck:tests && npx vitest run`.
  vitest does not typecheck, so a green suite over a failed build means nothing.
- **Commit trailer:** every commit message ends with

  ```
  Generated with AI

  Co-Authored-By: SLAC AI
  ```
- **US spelling** (color, behavior). **No passwords** in any file, log or commit.
- **The GUI harnesses** need Xvfb and the userspace libraries:
  `. /opt/lsst/software/stack/loadLSST.bash; export DISPLAY=:99 LD_LIBRARY_PATH=~/micromamba/envs/gui/lib:$CONDA_PREFIX/lib`.
  If `/tmp/.X11-unix/X99` is missing, start Xvfb with
  `nohup ~/micromamba/envs/gui/bin/Xvfb :99 -screen 0 1280x1024x24 >/tmp/xvfb.log 2>&1 &` and
  check that the socket appears.
- **Why the order of lines in `renderer.ts`'s keydown matters:** read the comment above
  `if (action.kind === 'requestCopy')` before touching that listener. Anything that reads or keeps
  the selection must be handled ABOVE `clearSelection()`.

## Deviations from the spec, decided while planning

1. **`cut` only blanks, in main and in the gateway alike.** The renderer runs the existing copy path
   first, then sends `cut`, on the same ordered channel, so the copy reads the cells before they are
   blanked. The spec had the GUI's `cut` handler copy too; the behavior is identical and there is
   one copy path, not two.
2. **One intent kind, not four.** `{kind:'selectionKey', op}` with `op` one of `all`, `none`, `up`,
   `down`, `left`, `right`, `cut`. Every client-side intent has to be added to the `Action` union,
   thrown on by `applyAction`, refused by the gateway's decoder and dropped by GUI main, so one kind
   costs four sites where four kinds cost sixteen.
3. **`Session.cut` returns an outcome object,** `{kind:'cut', blanked}` or `{kind:'refused', reason}`
   with reason `'not connected' | 'keyboard locked'`, in the shape `lightpenSelect` already uses.
   "Keyboard locked" covers what `lightpenSelect` counts as locked: a transfer, an inhibited OIA,
   or pending type-ahead.

## File map

| File | Change |
|---|---|
| `packages/core/src/session.ts` | `Session.cut(rect)`, `CutOutcome` |
| `packages/core/src/index.ts` | export `CutOutcome` |
| `packages/core/test/cut.test.ts` | new |
| `packages/canvas/src/selection.ts` | `extendRect`, `growRect`, `allRect` |
| `packages/canvas/test/selection.test.ts` | new cases |
| `packages/frontend/src/charClass.ts` | `URL_CHAR_CLASS` |
| `packages/frontend/src/click.ts` | `selectUrl` option, `url` on `selected` |
| `packages/frontend/test/charClass.test.ts`, `click.test.ts` | new cases |
| `packages/frontend/src/keymap.ts` | `cut` and `selectionKey` in `Action` |
| `packages/frontend/src/actions.ts` | `applyAction` throws on both |
| `packages/frontend/src/actionShape.ts` | `checkMouseAction` checks both |
| `packages/frontend/src/cutAction.ts` | new: `applyCut`, the shared refusal wording |
| `packages/frontend/src/index.ts` | exports |
| `packages/web/src/protocol.ts` | accept `cut`, refuse `selectionKey`, `select` gains `url` |
| `packages/canvas/src/keys.ts` | the chords → `selectionKey` |
| `packages/canvas/src/renderer.ts` | intents, right button, context menu, URL open in the browser |
| `packages/canvas/test/renderer-imports.test.ts` | order pins |
| `packages/gui/src/args.ts`, `guiPrefs.ts`, `menu.ts`, `main.ts`, `mouseActions.ts`, `preload.cts` | Edit items, Select URLs, `cut` arm, `selectionKey` drop, `openExternal` |
| `packages/frontend/src/prefs.ts` | `selecturl` |
| `packages/web/src/args.ts`, `main.ts`, `bridgecore.ts` | `-selecturl`, `cut` arm, `url` on `select` |
| `packages/fixtures/traces/synthetic-selection-extras.trace` | new |
| `packages/gui/scripts/select.mjs` + a seam in `gui/src/main.ts` | new cases |
| `packages/web/scripts/browser-clicks.mjs` | new cases |
| docs | parity rows, READMEs, changelog fragment, live-testing |

---

### Task 1: `Session.cut` in core

**Files:**
- Modify: `packages/core/src/session.ts` (beside `lightpenSelect`)
- Modify: `packages/core/src/index.ts`
- Create: `packages/core/test/cut.test.ts`

x3270's `Cut_xaction` (`x3270/select.c:1044-1104`): for each selected cell that is not a field
attribute and is in an unprotected field, or any selected cell in NVT mode, write a space
(`EBC_space`, 0x40) and set the field's MDT. Ours adds the lock refusal (spec Decision 4).

- [ ] **Step 1: Write the failing tests.** Copy `FakeConnection`, `newSession` and the negotiation
  helper from `packages/core/test/lightpen.test.ts` (read it: the harness there is current). Then:

```ts
// The screen: SF protected at 0, "NOW" at 1-3, SF unprotected at 4, "ABCDEF" at 5-10,
// SF protected at 11. All on row 0 of a 24x80 screen.
const PROT = FA.PROTECT;
const UNPROT = 0x00;
// cp037 bytes, hard-coded: N=0xd5 O=0xd6 W=0xe6, A..F = 0xc1..0xc6.

async function cutScreen() {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  conn.host(
    SnaCmd.EW, 0xc3,
    Order.SF, PROT, 0xd5, 0xd6, 0xe6,
    Order.SF, UNPROT, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6,
    Order.SF, PROT,
    T.IAC, T.EOR,
  );
  return { session, conn };
}

describe('Session.cut', () => {
  it('blanks the unprotected cells in the rectangle and sets their MDT', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 1, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    for (let a = 5; a <= 10; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('leaves protected cells and field attributes alone', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 0, bottom: 0, right: 11 });
    expect([1, 2, 3].map((a) => session.screen.cellAt(a).ebcdic)).toEqual([0xd5, 0xd6, 0xe6]);
    expect(session.screen.isFieldAttribute(0)).toBe(true);
    expect(session.screen.isFieldAttribute(4)).toBe(true);
    expect(session.screen.isFieldAttribute(11)).toBe(true);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
  });

  it('sets MDT even when every cut cell was already blank, as x3270 does', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    session.screen.clearMDT(4);
    const r = session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('does not move the cursor', async () => {
    const { session } = await cutScreen();
    const before = session.screen.cursor;
    session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    expect(session.screen.cursor).toBe(before);
  });

  it('clips a rectangle that runs off the screen', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 5, bottom: 99, right: 999 });
    expect(r.kind).toBe('cut');
  });

  it('refuses while the keyboard is inhibited, changes nothing and sounds the alarm', async () => {
    const { session } = await cutScreen();
    const alarms: unknown[] = [];
    session.on('alarm', () => alarms.push(1));
    session.oia.inhibit(KeyboardState.SystemWait);   // check the real name in oia.ts
    const r = session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
    expect(alarms).toHaveLength(1);
  });

  it('refuses during a file transfer', async () => {
    const { session } = await cutScreen();
    session.transferring = true;
    expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
      .toEqual({ kind: 'refused', reason: 'keyboard locked' });
  });

  it('refuses when not connected, without the alarm', () => {
    const { session } = newSession();
    expect(session.cut({ top: 0, left: 0, bottom: 0, right: 0 }))
      .toEqual({ kind: 'refused', reason: 'not connected' });
  });

  it('blanks every selected cell of an unformatted screen', async () => {
    // EW with no SF: unformatted, so nothing is protected (x3270: get_field_attribute on an
    // unformatted screen reads as unprotected).
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(SnaCmd.EW, 0xc3, 0xc1, 0xc2, T.IAC, T.EOR);
    expect(session.cut({ top: 0, left: 0, bottom: 0, right: 1 })).toEqual({ kind: 'cut', blanked: 2 });
  });
});
```

  Add an NVT-mode case if `lightpen.test.ts` or `session.test.ts` already has a way to put a
  session into NVT mode (grep for `isNvtMode` in `core/test`). If none exists, the unformatted
  case covers the same branch: in NVT mode the screen is unformatted.

- [ ] **Step 2: Run and see them fail.** `npx vitest run packages/core/test/cut.test.ts`. Expected:
  `session.cut is not a function`.

- [ ] **Step 3: Implement.** In `session.ts`, beside `lightpenSelect`:

```ts
/** `Session.cut`'s answer: how many cells were blanked, or why nothing was. */
export type CutOutcome =
  | { kind: 'cut'; blanked: number }
  | { kind: 'refused'; reason: 'not connected' | 'keyboard locked' };

  /**
   * x3270's Cut (x3270/select.c:1044-1104), the blanking half: every selected cell that is not a
   * field attribute and lies in an unprotected field (or on an unformatted screen, which is what
   * NVT mode draws on) becomes a space, and its field's MDT is set -- even when the cell was
   * already blank, as x3270's is. The copy is the caller's, done before this.
   *
   * DELIBERATE DEPARTURE: x3270 never tests `kybdlock`. Ours refuses while the keyboard is locked
   * in `lightpenSelect`'s sense (a transfer, an inhibited OIA, or pending type-ahead), because our
   * core queues edits under a host lock and an immediate blank would land ahead of keystrokes typed
   * before it. A METHOD, NOT A `run()` ACTION, for the same reason: `run` would queue it.
   *
   * The GE mark is cleared with the character (`setChar`), and extended attributes stay, as
   * `ctlr_add` leaves them. DBCS is not modeled here, so x3270's SO/SI and DBCS-half handling has
   * nothing to apply to. The cursor does not move.
   */
  cut(rect: { top: number; left: number; bottom: number; right: number }): CutOutcome {
    if (!this.isConnected()) return { kind: 'refused', reason: 'not connected' };
    if (this.transferring || this.oia.isInhibited() || this.typeahead.length > 0) {
      this.emit('alarm');
      return { kind: 'refused', reason: 'keyboard locked' };
    }
    const s = this.screen;
    const top = Math.max(0, rect.top);
    const left = Math.max(0, rect.left);
    const bottom = Math.min(s.rows - 1, rect.bottom);
    const right = Math.min(s.cols - 1, rect.right);
    let blanked = 0;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const addr = row * s.cols + col;
        if (s.isFieldAttribute(addr)) continue;
        const field = s.fieldAt(addr);
        if (field !== null && field.protected) continue;
        s.setChar(addr, EBCDIC_SPACE);
        if (field !== null) s.setMDT(field.attrAddr);
        blanked += 1;
      }
    }
    return { kind: 'cut', blanked };
  }
```

  `EBCDIC_SPACE` is already used by `lightpenAt`; check where it is defined and import it the same
  way. If `fieldAt` per cell is slow on a 27x132 screen in the test, switch to
  `forEachCellWithField` per row (it exists in `screen.ts`), but measure first.
  Export `CutOutcome` from `packages/core/src/index.ts` beside `LightpenOutcome`.

- [ ] **Step 4: Run the tests.** All pass.

- [ ] **Step 5: Mutation checks.** One at a time, then revert (commit first, so a revert cannot eat
  work): delete the `field.protected` skip; delete `setMDT`; delete the lock refusal; delete the
  `typeahead.length` clause. Each must turn at least one test red. Record the four results in your
  report.

- [ ] **Step 6: Gate and commit:** `core: Session.cut, x3270's Cut blanking with a lock refusal`.

---

### Task 2: the rectangle functions

**Files:**
- Modify: `packages/canvas/src/selection.ts`
- Modify: `packages/canvas/test/selection.test.ts`

- [ ] **Step 1: Write the failing tests.**

```ts
import { extendRect, growRect, allRect } from '../src/selection.js';

describe('extendRect (x3270 start-extend, rectangular, x3270/select.c:542-583)', () => {
  const r = { top: 5, left: 10, bottom: 8, right: 20 };
  it('moves the top when the pointer is above it, and the bottom when below', () => {
    expect(extendRect(r, { row: 2, col: 15 }, { row: 0, col: 0 })).toEqual({ ...r, top: 2 });
    expect(extendRect(r, { row: 12, col: 15 }, { row: 0, col: 0 })).toEqual({ ...r, bottom: 12 });
  });
  it('moves the nearer edge for a pointer inside, the top or left on a tie', () => {
    expect(extendRect(r, { row: 7, col: 15 }, { row: 0, col: 0 })).toEqual({ ...r, bottom: 7, left: 15 });
    // row 6: 6-5=1 < 8-6=2, nearer the top; col 15: 15-10=5 = 20-15=5, a tie, so the left moves
    expect(extendRect(r, { row: 6, col: 15 }, { row: 0, col: 0 })).toEqual({ top: 6, left: 15, bottom: 8, right: 20 });
  });
  it('a pointer on an edge moves that edge onto itself', () => {
    expect(extendRect(r, { row: 5, col: 20 }, { row: 0, col: 0 })).toEqual(r);
  });
  it('with no selection, starts from the cursor cell', () => {
    expect(extendRect(null, { row: 3, col: 4 }, { row: 10, col: 40 }))
      .toEqual({ top: 3, left: 4, bottom: 10, right: 40 });
  });
});

describe('growRect (x3270 KybdSelect, x3270/select.c:1109-1187)', () => {
  const r = { top: 5, left: 10, bottom: 8, right: 20 };
  it('grows one cell in each direction', () => {
    expect(growRect(r, 'up', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, top: 4 });
    expect(growRect(r, 'down', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, bottom: 9 });
    expect(growRect(r, 'left', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, left: 9 });
    expect(growRect(r, 'right', { row: 0, col: 0 }, 24, 80)).toEqual({ ...r, right: 21 });
  });
  it('changes nothing at a screen edge', () => {
    const edge = { top: 0, left: 0, bottom: 23, right: 79 };
    for (const d of ['up', 'down', 'left', 'right'] as const) {
      expect(growRect(edge, d, { row: 0, col: 0 }, 24, 80)).toEqual(edge);
    }
  });
  it('with no selection, starts from the cursor', () => {
    expect(growRect(null, 'right', { row: 3, col: 4 }, 24, 80)).toEqual({ top: 3, left: 4, bottom: 3, right: 5 });
  });
  it('with no selection at an edge, selects nothing, as x3270 returns', () => {
    expect(growRect(null, 'up', { row: 0, col: 4 }, 24, 80)).toBeNull();
  });
});

describe('allRect', () => {
  it('is the whole screen', () => {
    expect(allRect(24, 80)).toEqual({ top: 0, left: 0, bottom: 23, right: 79 });
  });
});
```

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement** in `selection.ts`:

```ts
/** One axis of x3270's rectangular start-extend: the nearer end moves, the low end on a tie. */
function extendAxis(lo: number, hi: number, n: number): [number, number] {
  if (n <= lo) return [n, hi];
  if (n >= hi) return [lo, n];
  return n - lo > hi - n ? [lo, n] : [n, hi];
}

/**
 * x3270's start-extend when selecting by rectangles (x3270/select.c:542-583), each axis on its
 * own. With no selection the rectangle starts as the cursor's cell: x3270 extends whatever stale
 * range it last held, which we have no equivalent of (a deliberate departure).
 */
export function extendRect(rect: CellRect | null, cell: CellAddr, cursor: CellAddr): CellRect {
  const base = rect ?? { top: cursor.row, left: cursor.col, bottom: cursor.row, right: cursor.col };
  const [top, bottom] = extendAxis(base.top, base.bottom, cell.row);
  const [left, right] = extendAxis(base.left, base.right, cell.col);
  return { top, left, bottom, right };
}

export type GrowDirection = 'up' | 'down' | 'left' | 'right';

/**
 * x3270's KybdSelect (x3270/select.c:1109-1187): one cell in `dir`, starting from the cursor when
 * nothing is selected. At a screen edge nothing changes -- and with nothing selected, nothing is
 * selected, as x3270 returns before grabbing.
 */
export function growRect(
  rect: CellRect | null, dir: GrowDirection, cursor: CellAddr, rows: number, cols: number,
): CellRect | null {
  const base = rect ?? { top: cursor.row, left: cursor.col, bottom: cursor.row, right: cursor.col };
  const atEdge = (dir === 'up' && base.top === 0) || (dir === 'down' && base.bottom === rows - 1)
    || (dir === 'left' && base.left === 0) || (dir === 'right' && base.right === cols - 1);
  if (atEdge) return rect;
  switch (dir) {
    case 'up': return { ...base, top: base.top - 1 };
    case 'down': return { ...base, bottom: base.bottom + 1 };
    case 'left': return { ...base, left: base.left - 1 };
    case 'right': return { ...base, right: base.right + 1 };
  }
}

/** x3270's SelectAll (x3270/select.c:1201-1211): addresses 0 to ROWS*COLS-1. */
export function allRect(rows: number, cols: number): CellRect {
  return { top: 0, left: 0, bottom: rows - 1, right: cols - 1 };
}
```

- [ ] **Step 4: Tests pass. Mutation check:** flip the tie (`>` to `>=` in `extendAxis`); a test
  must fail. Revert.
- [ ] **Step 5: Gate and commit:** `canvas: extendRect, growRect and allRect, x3270's rectangle rules`.

---

### Task 3: `URL_CHAR_CLASS` and Select URL in `resolveClick`

**Files:**
- Modify: `packages/frontend/src/charClass.ts`, `packages/frontend/src/click.ts`
- Modify: `packages/frontend/test/charClass.test.ts`, `packages/frontend/test/click.test.ts`
  (grep for the files that test `charClassOf` and `resolveClick`; use those)

- [ ] **Step 1: The table.** Add `URL_CHAR_CLASS`, x3270's `url_char_class`
  (`x3270/select.c:212-244`), value for value, all 256 entries, as a frozen array in the same form
  as `DEFAULT_CHAR_CLASS`. Copy the numbers from the C source, not from this plan. The test pins
  every entry against a literal copy and spot-checks the ones that differ from the default table:

```ts
it('URL_CHAR_CLASS is x3270 url_char_class value for value', () => {
  expect(URL_CHAR_CLASS).toHaveLength(256);
  // The URL-significant characters join the word class 48: % & . / : ? @ and A-Z a-z 0-9.
  for (const ch of '%&./:?@') expect(URL_CHAR_CLASS[ch.charCodeAt(0)]).toBe(48);
  // and the breaks stay breaks: space 32, '"' 34, '<' 60, '>' 62.
  expect(URL_CHAR_CLASS[0x20]).toBe(32);
  expect(URL_CHAR_CLASS[0x22]).toBe(34);
  expect(URL_CHAR_CLASS[0x3c]).toBe(60);
  expect(URL_CHAR_CLASS[0x3e]).toBe(62);
  expect([...URL_CHAR_CLASS]).toEqual(X3270_URL_CHAR_CLASS); // a literal 256-entry copy in the test
});
```

- [ ] **Step 2: `resolveClick`'s option.** Read `click.ts` (current shape: `resolveClick(session,
  state, action, classes)`). Change the fourth parameter to an options object only if that is
  cleaner for its two callers (`gui/src/mouseActions.ts`, `web/src/main.ts`); otherwise add a fifth,
  `opts: { selectUrl?: boolean } = {}`. On a click 2, when `selectUrl` is on:

```ts
  const snap = session.screen.snapshot();
  const cells = resolve(snap);
  if (opts.selectUrl === true) {
    const urlRect = wordAt(cells, snap.cols, row, col, URL_CHAR_CLASS);
    const text = textOf(cells, snap.cols, urlRect);   // the word's own text, hidden cells as blanks
    if (/^https?:\/\//.test(text)) return { kind: 'selected', rect: urlRect, url: text };
  }
  return { kind: 'selected', rect: wordAt(cells, snap.cols, row, col, classes) };
```

  `textOf` must read hidden cells as blanks, the rule `wordAt` and `extractText` already follow
  (`frontend/src/wordSelect.ts`, `canvas/src/selection.ts`'s `extractText`). Prefer calling the
  existing `extractText` if frontend can reach it without a canvas dependency; if not, write a
  small one-row reader in `wordSelect.ts` that uses the same hidden-cell test `wordAt` uses. A word
  is one row, so one row is enough. Add `url?: string` to the `selected` member of `ClickOutcome`.
  Click 3 (a line) never looks for a URL, as x3270's `select_line` does not.

- [ ] **Step 3: Tests** in the click test file, on a hand-built snapshot with a protected
  `SEE https://example.com/x NOW` and a hidden field holding `https://hidden.example/` (build it
  the way the existing click tests build theirs):
  - `selectUrl` off: a double click on `example` selects `example` and has no `url`.
  - `selectUrl` on: the same click selects columns of `https://example.com/x` and `url` is that text.
  - `http://` works as well as `https://`.
  - A word that does not start with a scheme (`NOW`) selects as before, with no `url`.
  - A double click inside the hidden field returns no `url`, whatever the option.
  - A triple click never has a `url`.
- [ ] **Step 4: Mutation checks:** remove the hidden-cell rule from the text reader; break the
  regex to `/https?:\/\//` (no `^`, so `xhttps://` would match: add a test with `Xhttps://a` that
  must not open). Each must fail a test. Revert.
- [ ] **Step 5: Gate and commit:** `frontend: x3270's URL character classes and Select URL in resolveClick`.

---

### Task 4: the `cut` and `selectionKey` kinds

**Files:**
- Modify: `packages/frontend/src/keymap.ts` (the `Action` union)
- Modify: `packages/frontend/src/actions.ts`, `packages/frontend/src/actionShape.ts`
- Create: `packages/frontend/src/cutAction.ts`
- Modify: `packages/frontend/src/index.ts`
- Modify: `packages/web/src/protocol.ts`
- Modify: `packages/gui/src/main.ts` (the `selectionKey` drop, beside `requestCopy`'s)
- Tests: `packages/frontend/test/actions.test.ts`, `actionShape.test.ts`, a new `cutAction.test.ts`,
  `packages/web/test/protocol.test.ts`, and whichever GUI test covers the `requestCopy` drop
  (grep `requestCopy` in `packages/gui/test`).

- [ ] **Step 1: The union.** In `keymap.ts`, beside `requestCopy`:

```ts
  /**
   * The selection keys, 15d piece C2: Select All, Unselect, Shift-arrow growth and Cut. AN INTENT,
   * like `requestCopy`, for `requestCopy`'s reason: only the renderer holds the selection. One kind
   * with an `op` rather than seven kinds, because each intent kind costs a throw in `applyAction`,
   * a refusal in the gateway's decoder and a drop in GUI main.
   */
  | { kind: 'selectionKey'; op: SelectionOp }
  /**
   * Cut's blanking half, 15d piece C2: `Session.cut` over `rect`. The renderer sends it AFTER the
   * selection's copy, on the same channel, so the copy reads the cells first.
   */
  | { kind: 'cut'; rect: { top: number; left: number; bottom: number; right: number } }
```

  and `export type SelectionOp = 'all' | 'none' | 'up' | 'down' | 'left' | 'right' | 'cut';`.

- [ ] **Step 2: `applyAction` throws on both**, in the style of the `requestCopy` and
  `insertSelection` throws: `'applyAction does not handle selectionKey: only the renderer knows
  the selection'` and `'applyAction does not handle cut: the front end reports the refusal'`. Tests
  assert each throw.

- [ ] **Step 3: `checkMouseAction`** checks `cut`'s rect with `checkRect(rect, 'cut')`, and
  `selectionKey`'s `op` is one of the seven strings (a test per bad shape: missing rect, a string
  coordinate, an unknown op).

- [ ] **Step 4: `applyCut`,** the shared helper both front ends call, so the refusal wording lives
  in one place (paste's `applyPaste` is the model):

```ts
import type { Session } from '@tn3270/core';

/** Cut's blanking, and the status-line warning when it refused. The copy happened before this. */
export function applyCut(
  session: Pick<Session, 'cut'>, rect: { top: number; left: number; bottom: number; right: number },
): { warning?: string } {
  const r = session.cut(rect);
  if (r.kind === 'cut') return {};
  return { warning: `copied, not cut: ${r.reason}` };
}
```

  Tests: a stub session returning each outcome; the two warnings are exactly
  `copied, not cut: keyboard locked` and `copied, not cut: not connected`.

- [ ] **Step 5: the gateway decoder.** In `protocol.ts`, `selectionKey` is REFUSED at decode, by
  `requestCopy`'s branch (read the two-branch rule's comment there): `'selectionKey is not accepted
  from a client: the browser holds the selection'`. `cut` is ACCEPTED, with its rect validated by
  `checkRect` before it can reach a handler. Tests: a refused `selectionKey` frame, an accepted
  `cut`, a `cut` with a malformed rect refused.

- [ ] **Step 6: GUI main drops `selectionKey`** exactly where it drops `requestCopy`
  (`if (action.kind === 'requestCopy') return;`), with a comment saying the kind arrives only from
  the keypad and keyboard windows, whose keystrokes `forwardKeys` forwards unfiltered, and that only
  the main window has a selection. Do NOT add the `cut` arm yet; Task 7 does. Until then `cut`
  falls through to `applyAction`, which throws inside `applyGuarded`, which is safe.

- [ ] **Step 7: Gate and commit:** `frontend, web: the cut and selectionKey kinds`.

---

### Task 5: the chords in `keys.ts`

**Files:**
- Modify: `packages/canvas/src/keys.ts`
- Modify: `packages/canvas/test/keys.test.ts`, and `packages/frontend/src/bindings.ts` if it
  lists GUI chords for the README table (grep for `requestCopy` there).

The chords (spec Decision 1). Read the `requestCopy` branch (`e.code === 'KeyC'`) and its
comment first; Select All and Cut follow its modifier rule exactly.

- [ ] **Step 1: Failing tests.**

```ts
describe('the selection keys (15d piece C2)', () => {
  it('Ctrl-Shift-A and Cmd-A select all; Ctrl-Shift-X and Cmd-X cut', () => {
    expect(actionForKey(ev({ key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', metaKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    expect(actionForKey(ev({ key: 'X', code: 'KeyX', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'cut' });
    expect(actionForKey(ev({ key: 'x', code: 'KeyX', metaKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'cut' });
  });
  it('Ctrl-A is still Attn and Ctrl-X is still nothing', () => {
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', ctrlKey: true }))).toEqual({ kind: 'attn' });
    expect(actionForKey(ev({ key: 'x', code: 'KeyX', ctrlKey: true }))).toBeNull();
  });
  it('Escape unselects', () => {
    expect(actionForKey(ev({ key: 'Escape', code: 'Escape' }))).toEqual({ kind: 'selectionKey', op: 'none' });
  });
  it('Shift-arrows grow the selection; plain arrows still move the cursor', () => {
    expect(actionForKey(ev({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'up' });
    expect(actionForKey(ev({ key: 'ArrowRight', code: 'ArrowRight', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'right' });
    expect(actionForKey(ev({ key: 'ArrowUp', code: 'ArrowUp' }))).toEqual({ kind: 'up' });
  });
  it('Ctrl-, Alt- or Meta-Shift-arrows are not selection keys', () => {
    expect(actionForKey(ev({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: true, ctrlKey: true })))
      .not.toEqual({ kind: 'selectionKey', op: 'up' });
  });
});
```

  Also check what Cmd-A, Cmd-X, Escape and Shift-arrows return TODAY, and whether the test file's
  chordless-key sweep or a pin test lists them (it lists every named key: `NAMES` around line 519).
  Update those pins deliberately, each with a comment; do not delete them.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement.** Beside the `requestCopy` branch, with the same modifier test:

```ts
  if (e.shiftKey && !e.altKey && e.ctrlKey !== e.metaKey && e.code === 'KeyX') {
    return { kind: 'selectionKey', op: 'cut' };
  }
```

  For Cmd-A and Cmd-X on macOS (Meta with NO Shift), look at how Cmd-C is handled today. If
  `requestCopy` is Ctrl-Shift-C or Cmd-Shift-C only, and plain Cmd-C is the Edit menu's
  accelerator, then Cmd-A and Cmd-X should be the Edit menu's accelerators too (Task 7), and
  `keys.ts` claims only the Ctrl-Shift forms plus whatever the browser needs. Decide from the repo
  and from `menu.ts`'s `copyAccelerator`, and make the tests above match that decision, recording it
  in your report. The constraint: on a Mac in the GUI, Cmd-A and Cmd-X select all and cut; in a
  Mac browser, the same keys do (the browser has no menu, so the renderer must claim them there).

  Shift-arrows: before the `NAMED` lookup, `if (e.shiftKey && ARROW_OPS[e.key])` with
  `ARROW_OPS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }`
  (Ctrl, Alt and Meta have returned above). Escape: add `Escape: { kind: 'selectionKey', op: 'none' }`
  to `NAMED`.

- [ ] **Step 4: Tests pass. Gate and commit:** `canvas: the selection chords`.

---

### Task 6: the renderer

**Files:**
- Modify: `packages/canvas/src/renderer.ts`
- Modify: `packages/canvas/test/renderer-imports.test.ts`

Read the keydown listener, `copyByChord`, `copySelection`, `selectedRect`, `clearSelection`,
`onSelect`, `announceSelected` and `prefetchSelection` first. All of it is in this one file.

- [ ] **Step 1: A setter for the selection.** `onSelect` already sets a rectangle and then
  repaints, prefetches and announces. Factor that into one function and use it from `onSelect`:

```ts
/** Make `rect` the selection: highlighted, prefetched for a browser copy, announced for PRIMARY. */
function setSelection(rect: CellRect): void {
  anchor = { row: rect.top, col: rect.left };
  focus = { row: rect.bottom, col: rect.right };
  moved = true;
  copyCache.invalidate();
  errored = false;
  noticeOnly = false;
  if (last !== undefined) paint(last);
  prefetchSelection();
  announceSelected();
}
```

- [ ] **Step 2: The screen size and the cursor cell.** `screenSize(list)` is the arithmetic
  `cellAt` and `__tn3270CellCenter` already use, so the three cannot disagree:

```ts
/** The screen's rows and columns in `list`, excluding the OIA, as `cellAt` computes them. */
function screenSize(list: DrawList): { rows: number; cols: number } {
  const g = atlas!.geometry;
  const screenBottom = list.oia?.y ?? list.height;
  return { rows: Math.floor(screenBottom / g.cellHeight), cols: Math.floor(list.width / g.cellWidth) };
}
```

  Check `cellAt` (around `renderer.ts:737`) for its exact arithmetic and the `atlas` guard, and
  match it; return early from callers when `atlas` is undefined. `drawlist.ts` marks the cursor's
  cell (`cursor: i === snapshot.cursor`, `drawlist.ts:178`). Write `cursorCell(list): CellAddr |
  null` that finds it in `last`; read the DrawList type to see how a cell's row and column are
  recovered.

- [ ] **Step 3: The intent, handled ABOVE `clearSelection()`** in keydown, beside the
  `requestCopy` arm:

```ts
  if (action.kind === 'selectionKey') { selectionKey(action.op); return; }
```

```ts
/**
 * The selection keys (15d piece C2). Above `clearSelection()` for the copy arm's reason: each one
 * reads or keeps the selection. Escape with nothing selected is returned UNCLAIMED -- see below.
 */
function selectionKey(op: SelectionOp): void {
  const list = last;
  if ((errored && !noticeOnly) || list === undefined) return;
  const { rows, cols } = screenSize(list);
  switch (op) {
    case 'none': clearSelection(); paint(list); return;
    case 'all': setSelection(allRect(rows, cols)); return;
    case 'cut': {
      const rect = selectedRect();
      if (rect === null) return;
      copyByChord();
      window.tn3270.sendAction({ kind: 'cut', rect });
      return;
    }
    default: {
      const cursor = cursorCell(list);
      if (cursor === null) return;
      const next = growRect(selectedRect(), op, cursor, rows, cols);
      if (next !== null) setSelection(next);
    }
  }
}
```

  ESCAPE IS CLAIMED ONLY WHILE SOMETHING IS SELECTED. The keydown listener calls
  `e.preventDefault()` for every claimed key; move the `selectionKey` check for `op === 'none'`
  ABOVE `preventDefault()` and return unclaimed when `selectedRect() === null`, so the browser keeps
  Escape (leaving full screen). Pin the order in `renderer-imports.test.ts` the way the
  `insertSelection` line is pinned.

  CUT AFTER COPY, NOT BEFORE: `copyByChord()` either raises the browser's copy event
  synchronously from the prefetched text, or sends `{kind:'copy', rect}`; `cut` follows on the same
  channel, so main and the gateway read the cells before they blank them. Then the frame that
  follows the cut clears the selection, as every frame does.

- [ ] **Step 4: The right button.** On the canvas, a `mousedown` with `e.button === 2` (and no
  Ctrl+Shift: that is the light pen's context-menu guard, read `isLightpenPress`) extends:
  `setSelection(extendRect(selectedRect(), cell, cursorCell(list)))`, without announcing until the
  release. Track a `rightDragging` flag; `mousemove` while it is set re-applies `extendRect` with
  x3270's select-extend rule (for rectangles the same per-axis rule, from the rectangle as it was
  at the press: keep the press-time rectangle and extend it to the current cell on every move). The
  window `mouseup` for `button === 2` ends it and calls `prefetchSelection(); announceSelected();`.
  `blur` ends it too (add it to `release()`).

  THE CONTEXT MENU: replace the `contextmenu` listener's body with an unconditional
  `e.preventDefault()` on the screen canvas, and rewrite its comment: the right button extends the
  selection now (spec Decision 2), in the GUI and in the browser, and the light pen's Ctrl-Shift
  case is a subset.

- [ ] **Step 5: Menu globals.** Beside `__tn3270Copy`:

```ts
(window as unknown as { __tn3270SelectionKey: (op: SelectionOp) => void }).__tn3270SelectionKey =
  (op) => { selectionKey(op); };
```

  Main's Edit menu calls it (Task 7), as Edit → Copy calls `__tn3270Copy`.

- [ ] **Step 6: The URL in the browser.** `onSelect`'s callback gains a third argument,
  `url?: string`. When it is present AND `isBrowserPage(location.protocol)`:

```ts
  const opened = window.open(url, '_blank', 'noopener');
  if (opened === null) showNotice(`popup blocked: ${url}`);
```

  `noopener` makes `window.open` return null in some browsers even when it opened. CHECK THIS in
  Electron under the harness (Task 10) before relying on null; if null is ambiguous, open with
  `window.open(url, '_blank')` and set `opened.opener = null` instead, which keeps a real
  null-means-blocked signal. Use the same notice painter `onCopyFailed` uses, so the screen stays
  visible behind it. In the GUI the URL is never passed to the renderer (main opened it).

- [ ] **Step 7: Pins and gate.** Extend `renderer-imports.test.ts` with: the `selectionKey` arm
  above `clearSelection()`; the Escape check above `preventDefault()`; the unconditional
  `contextmenu` `preventDefault`. Add `selection.js`'s new exports to whatever browser-module list
  the test checks. Gate and commit: `canvas: the selection keys, the right-button extend and Select URL in the browser`.

---

### Task 7: the GUI

**Files:**
- Modify: `packages/gui/src/args.ts`, `packages/gui/src/guiPrefs.ts`, `packages/frontend/src/prefs.ts`
- Modify: `packages/gui/src/menu.ts`, `packages/gui/src/main.ts`, `packages/gui/src/mouseActions.ts`
- Tests: `packages/gui/test/args.test.ts`, `guiPrefs.test.ts`, `menu.test.ts`, `mouseActions.test.ts`,
  `packages/frontend/test/prefs.test.ts`

Follow `-marginedpaste` through every one of these files (grep `marginedPaste`, `marginedpaste` and
`margined-paste`): `-selecturl` is the same shape, a bare flag, off by default, saved as
`selecturl`, with a checkbox in Options.

- [ ] **Step 1: The flag and the preference.** `-selecturl` in `args.ts` (and its usage line),
  `selectUrl?: boolean`; `selecturl` in `prefs.ts`'s table and `guiPrefs.ts`. Tests mirror the
  `marginedpaste` ones.

- [ ] **Step 2: The menu.**
  - Edit gains `Cut` (id `cut`), `Select All` (id `select-all`) and `Unselect` (id `unselect`),
    with accelerators decided in Task 5 (Cmd-X and Cmd-A on macOS, Ctrl-Shift-X and Ctrl-Shift-A
    elsewhere; Unselect has no accelerator: Escape belongs to the renderer). Order: Cut, Copy,
    Paste, a separator, Select All, Unselect.
  - Options gains `Select URLs` (id `select-url`), a checkbox, beside the paste modes.
  - Tests in `menu.test.ts` for ids, labels, accelerators per platform, and the checkbox state.

- [ ] **Step 3: Main.**
  - `let selectUrl = args.selectUrl === true;`, toggled by the Options item, saved by Save Changed
    Options like `pasteModes`.
  - The Edit items call `win.webContents.executeJavaScript("window.__tn3270SelectionKey && window.__tn3270SelectionKey('cut')")`
    (and `'all'`, `'none'`), the way `onCopy` calls `__tn3270Copy`.
  - The `cut` arm, after the `copy` arm, validated by `checkMouseAction` under `applyGuarded` like
    the mouse actions:

```ts
    if (action.kind === 'cut') {
      const r = applyCut(session, action.rect);
      if (r.warning !== undefined) win.webContents.send('error-message', r.warning);
      send();
      process.stdout.write(`cut: ${r.warning === undefined ? 'blanked' : 'refused'}\n`);
      return;
    }
```

    Check the order the paste arm uses for `error-message` and `send()` (the frame clears an error
    notice in the renderer, so the warning may have to follow the frame); copy that order.
  - `handleMouseAction` passes `{ selectUrl }` to `resolveClick`. When the outcome has a `url`,
    it calls a new dep `open(url)`. In main, `open` is:

```ts
      open: (url) => {
        if (!/^https?:\/\//.test(url)) return;   // checked again at the point of use
        void shell.openExternal(url).catch((err: unknown) => {
          win.webContents.send('error-message', 'could not open URL');
          process.stdout.write(`open: failed: ${explain(err)}\n`);
        });
        process.stdout.write(`open: ${url.length} chars\n`);
      },
```

    THE URL'S LENGTH, NEVER ITS TEXT: the copy line's rule. A test hook, `TN3270_GUI_OPEN_LOG=1`,
    replaces `shell.openExternal` with a stdout line `open-seam: <url>` so the harness can assert
    the exact URL without launching a browser. The hook is read with the other `SEAM` variables and
    documented beside them.
  - `mouseActions.test.ts`: a `url` outcome calls `open` exactly once; no `url`, no call; `selectUrl`
    is passed through.

- [ ] **Step 4: Gate and commit:** `gui: Edit -> Cut, Select All and Unselect, Options -> Select URLs, the cut arm`.

---

### Task 8: the web gateway

**Files:**
- Modify: `packages/web/src/args.ts`, `packages/web/src/main.ts`, `packages/web/src/protocol.ts`,
  `packages/web/src/bridgecore.ts`
- Tests: `packages/web/test/args.test.ts`, `protocol.test.ts`, `integration.test.ts`,
  `bridgecore.test.ts`

- [ ] **Step 1: `-selecturl`** in `args.ts`, following `-marginedpaste` there.
- [ ] **Step 2: `select` carries `url`.** In `protocol.ts` the server message `select` gains an
  optional `url: string`, encoded only when present and validated as a string when decoded. The
  bridge's `onSelect` passes it to the renderer's callback as the third argument.
- [ ] **Step 3: The click arm** passes `{ selectUrl: args.selectUrl === true }` to `resolveClick`
  and puts `outcome.url` on the `select` it sends.
- [ ] **Step 4: The `cut` arm**, beside `paste`'s, in paste's shape:

```ts
      if (msg.action.kind === 'cut') {
        const outcome = applyCut(session, msg.action.rect);
        if (outcome.warning !== undefined) {
          conn.sendBinary(encodeServerMessage({ kind: 'error', message: outcome.warning }));
        }
        repaint?.();
        return;
      }
```

- [ ] **Step 5: Tests.** `integration.test.ts`: a `cut` frame blanks an unprotected field (use a
  replay or the test host the file already uses; under `--replay` the session is not connected,
  so expect the `not connected` warning there and use the live test host for the blanking case if
  the file has one); a `click` with `-selecturl` on a URL returns a `select` with `url`; without
  the flag it has none. `bridgecore.test.ts`: `onSelect` receives the `url`.
- [ ] **Step 6: Gate and commit:** `web: -selecturl, the cut arm, and the URL on select`.

---

### Task 9: the GUI harness

**Files:**
- Create: `packages/fixtures/traces/synthetic-selection-extras.trace`
- Modify: `packages/gui/src/main.ts` (a new seam), `packages/gui/scripts/select.mjs`,
  `packages/gui/test/select-harness-flags.test.ts`

- [ ] **Step 1: The fixture.** Written by hand, like `synthetic-hidden-field.trace` (read its
  header and copy its negotiation lines). The screen:
  - address 0: SF protected; 1-29: `SEE https://example.com/x NOW` (the URL is columns 5-25);
  - 30: SF unprotected; 31-36: `ABCDEF`; 37: SF protected;
  - 80 (row 1, column 0): SF unprotected non-display; 81-103: `https://hidden.example/`;
    104: SF protected.

  The record (cp037, 12-bit addresses), generated and checked while planning:

```
0.000 < f5 c3 11 40 40 1d 60 e2 c5 c5 40 88 a3 a3 97 a2 7a 61 61 85 a7 81 94 97 93 85 4b 83 96 94 61 a7 40 d5 d6 e6 1d 40 c1 c2 c3 c4 c5 c6 1d 60 11 c1 50 1d 4c 88 a3 a3 97 a2 7a 61 61 88 89 84 84 85 95 4b 85 a7 81 94 97 93 85 61 1d 60 ff ef
```

  Verify it by replaying it (the CLI or a core test) and reading rows 0 and 1 back before using it.

- [ ] **Step 2: A steps seam, `TN3270_GUI_SELX`.** Comma-separated steps run in order against the
  replayed screen, then one report line. Steps:
  - `drag:r1:c1:r2:c2`: a left drag, as `maybeSelect` does it;
  - `right:r:c`: a right press and release at a cell;
  - `key:CHORD`: a chord through `sendInputEvent` and `parseKeySpec` (so Shift+Right, Ctrl+Shift+A,
    Escape, Ctrl+Shift+X);
  - `menu:ID`: the Edit item with that id, as the keys seam's `menu:` does;
  - `dbl:r:c`: a double click, as `maybeClick` does it.

  The report: `selx: rect=T,L,B,R|none clipboard="..." primary="..."|(none) row0="..." mdt=[...]`,
  where `rect` comes from a new renderer global `__tn3270SelectedRect()` (returns `selectedRect()`),
  `row0` is the session's row 0 text and `mdt` the attribute addresses whose fields are modified.
  The seam seeds CLIPBOARD and PRIMARY with sentinels first, as `maybeClick` does. Read
  `maybeSelect` and `maybeClick` and reuse their probes, waits and bails.

  NOTE THE REPLAY LIMIT: a replayed session is not connected, so `cut` refuses with
  `not connected` and blanks nothing. Cut's blanking case therefore runs against the fake host
  (`hostCase` in `select.mjs`, which uses `wait:HELLO TN3270`), not the replay. Read `hostCase` and
  the fake host's screen; if it has no unprotected field with known text, give it one.

- [ ] **Step 3: Cases in `select.mjs`** (the expected values are for the fixture above, row 0):
  - `drag:0:31:0:33` then `right:0:36`: `rect=0,31,0,36`, PRIMARY `ABCDEF` on Linux.
  - `drag:0:31:0:33` then `key:Shift+Right` twice: `rect=0,31,0,35`.
  - `key:Shift+Right` with nothing selected: starts from the cursor (read the replayed cursor
    address; with no IC order it is 0, so `rect=0,0,0,1`).
  - `key:Ctrl+Shift+A`: `rect=0,0,23,79`. `menu:select-all`: the same.
  - `key:Ctrl+Shift+A` then `key:Escape`: `rect=none`. `menu:unselect`: the same.
  - Cut against the fake host: select the unprotected field's text, `key:Ctrl+Shift+X`; the
    clipboard holds the text, `row0` shows it blanked, `mdt` lists the field. `menu:cut` the same.
  - Cut on the replay: the clipboard holds the text, `row0` unchanged, and the client printed
    `cut: refused` (it is not connected).
  - Select URL off: `dbl:0:15` (inside `example`): `rect=0,13,0,19`. Under the default classes
    `:` is 58, `/` 47 and `.` 46, each its own class (measured while planning), so the word is
    `example`. No `open-seam:` line.
  - Select URL on (`-selecturl`, with `TN3270_GUI_OPEN_LOG=1`): `dbl:0:15`: `rect=0,5,0,25` and
    exactly one line `open-seam: https://example.com/x`.
  - Select URL on, `dbl:1:10`, inside the hidden field: no `open-seam:` line.
- [ ] **Step 4: Run every GUI harness** (`for h in shot keys clicks select paste transfer connect
  seam-errors font-ladder; do node packages/gui/scripts/$h.mjs; done`) and `select-harness-flags.test.ts`.
  All pass.
- [ ] **Step 5: Mutation checks** against the harness: revert Task 6's `contextmenu` change (the
  right-button case should still pass in Electron: note whether it does, since Electron shows no
  menu without a handler); make `selectionKey('cut')` skip `copyByChord()` (the cut case's
  clipboard must fail); make main's `open` dep a no-op (the URL-on case must fail). Revert each.
- [ ] **Step 6: Commit:** `gui: the selection-extras harness`.

---

### Task 10: the browser harness

**Files:**
- Modify: `packages/web/scripts/browser-clicks.mjs`, and its flags test if it has one.

Read the file's existing `webDoubleClick`, `webMiddleClick`, `webOverlayPaste` and copy checks
first: they show how a gateway is started (`--replay`, flags), how a gesture is driven through
CDP, and how the clipboard and the gateway's log are read.

- [ ] **Step 1: Cases.**
  - `webRightExtend`: a drag then a right press; the page's `__tn3270SelectedRect()` is the
    extended rectangle, and no context menu appeared (assert `contextmenu` was default-prevented by
    a listener the check installs).
  - `webShiftArrow`, `webSelectAll`, `webEscape`: as in Task 9, through real key events.
  - `webEscapeUnclaimed`: Escape with nothing selected is NOT default-prevented.
  - `webCut`: under `--replay` the gateway answers `copied, not cut: not connected`, which proves
    the frame arrived and the copy happened (the clipboard holds the text).
  - `webSelectUrl`: a gateway with `-selecturl`; a double click on the URL; the page calls
    `window.open` with `https://example.com/x` (stub `window.open` before the click to record its
    arguments and return a fake window object), and a second run where the stub returns null shows
    `popup blocked: https://example.com/x`.
  - `webSelectUrlOff`: without the flag, `window.open` is never called.
  - **The activation measurement.** One run WITHOUT the stub, in Electron's Chromium: does the real
    `window.open` after the gateway's round trip open a window (Electron reports a new
    `web-contents-created`), or is it blocked? Record the answer in the report; it decides the
    note in the parity row's `browser` field.
- [ ] **Step 2: Run the whole file; all checks pass. Commit:** `web: browser-clicks checks for the selection extras`.

---

### Task 11: docs

**Files:**
- Modify: `docs/parity/checklist.yaml`, then `node scripts/parity.mjs render` (never edit
  `docs/parity.md` by hand), `README.md`, `packages/web/README.md`, the GUI README if it lists
  Edit-menu items.
- Create: `changelog.d/20261226_120000_athornton_selection_extras.md` (copy the shape of
  `changelog.d/20261224_120000_athornton_paste_modes.md`).

- [ ] **Step 1: Parity rows** `select-extend`, `cut`, `select-url`: `gui`, `browser`, `others` and
  `evidence` (code citations `file:line` that exist, the tests, the harness), status `ours` only
  once Task 12's live witness exists (until then leave `partial` with the reason). Keep `x3270` as
  it is unless it is wrong.
  - `select-extend`'s `covers` lists `move-select`; we do not bind it, so say so in the row (it was
    a bindable action only).
  - `select-url`'s row must say it is OFF by default here, ON in x3270, and why (spec Decision 3).
  - `cut`'s row must say how ours differs on a locked keyboard (Decision 4).
- [ ] **Step 2: READMEs:** the new chords and menu items in the key tables; `-selecturl` in both
  flag lists.
- [ ] **Step 3: Changelog fragment:** New features (extend, Shift-arrows, Select All, Unselect,
  Cut, Select URL behind `-selecturl`); Backwards-incompatible changes: Escape and Shift-arrows now
  act on the selection, the right button no longer opens the browser's context menu on the screen.
- [ ] **Step 4:** `node scripts/parity.mjs check`, the gate, commit: `docs: 15d piece C2`.

---

### Task 12: live witness (the controller, not a subagent)

Against VM/370 on `127.0.0.1:3270` and TK5 on `127.0.0.1:3271`, from the GUI under Xvfb, the way
`docs/live-testing.md`'s C1 section did it (its drivers were scratch scripts in `/tmp`; the logon
uses `TN3270_PASSWORD` from the environment, never a literal). Write each prediction to a file
before the run it predicts.

- VM/370: type `QUERY DISK A` on the CMS command line, select `DISK`, Cut. Predict: the clipboard
  holds `DISK`, the command line shows `QUERY      A`, Enter gets CMS's answer to `QUERY A`
  (whatever that is, recorded). Then select across CMS's protected output and Cut: the clipboard
  holds the text, nothing on screen changes.
- A locked-keyboard Cut: press Enter on a long-running command and Cut before the answer.
  Predict: the alarm, `copied, not cut: keyboard locked`, nothing blanked.
- TK5 ISPF: cut a field's value in a panel and press Enter; the panel sees it blanked.
- Select URL: type `https://example.com/x` on the CMS command line, `-selecturl` with
  `TN3270_GUI_OPEN_LOG=1`, double-click it: one `open-seam:` line. Without the flag: none.
- Record it in `docs/live-testing.md` as `## 15d piece C2: ...`, with an `### Owed` list for the
  user's macOS checks (Cmd-X, Cmd-A, the right button and Select URL in the GUI, Chrome, Firefox
  and Safari). Then set the parity rows to `ours` with the live witness, render, check, commit.
