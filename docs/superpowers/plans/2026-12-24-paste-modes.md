# 15d piece C1: paste modes and middle-click paste — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** x3270's overlay and margined paste (overlay on by default), and a middle-click /
Shift-Insert paste that reads PRIMARY on the Linux GUI and CLIPBOARD on the macOS and Windows GUI.

**Architecture:** The rules live in `frontend/src/paste.ts` (shared by every front end), with one
new core primitive (typing without auto-skip). The modes are flags on the GUI, the web gateway and
the CLI (the CLI so s3270 can be the oracle), plus GUI Options checkboxes. A new front-end-owned
action, `insertSelection`, is raised by the canvas renderer in the GUI only and resolved in GUI main.

**Tech Stack:** TypeScript, vitest, Electron 44, Xvfb harnesses, s3270 4.5 as the reference.

**Spec:** `docs/superpowers/specs/2026-12-24-paste-modes-design.md`. x3270 citations are to
`~/src/suite3270-4.5`.

## Read this before every task

- **The source beats this plan.** The plan's code is a draft written against the repo on
  2026-12-24 (main 2e103a5). Before writing, re-read every file a task names and every line it
  cites. If the repo disagrees with the plan, follow the repo and say so in your report. Previous
  plans had most of their defects in their literal code.
- **x3270 beats this plan too.** Every rule cites `Common/kybd.c`; check the line before encoding
  it.
- Gate for every task: `npm run build && npm run typecheck && npm run typecheck:tests && npx vitest run`
  from the repo root, all clean. vitest does not typecheck; a green suite over a failed build means
  nothing.
- Commit messages end with:

  ```
  Generated with AI

  Co-Authored-By: SLAC AI
  ```
- US spelling (behavior, color). No private keys in the repo. Never `pkill -f`; clean up by PID.

## File map

| File | Change | Task |
|---|---|---|
| `packages/core/src/keyboard.ts` | refuse typing on an attribute cell; `type(ch, {autoSkip})` | 1, 2 |
| `packages/frontend/src/paste.ts` | overlay, margined, margin rules | 3 |
| `packages/frontend/src/pasteAction.ts` | modes in, overlay drops silent | 4 |
| `packages/frontend/src/index.ts` | export `PasteModes`, `X3270_PASTE_MODES`, `parsePasteFlag` | 3, 4 |
| `packages/gui/src/main.ts`, `packages/web/src/main.ts` | pass the modes | 4, 7, 8, 11 |
| `packages/cli/src/main.ts`, `packages/cli/src/runner.ts` | flags, `PasteString()` | 5 |
| `scripts/smoke-lib.mjs`, `scripts/paste-s3270.mjs` | `PASTE_SCREEN`, the differential | 6 |
| `packages/frontend/src/prefs.ts` | two GUI pref keys | 7 |
| `packages/gui/src/args.ts`, `guiPrefs.ts`, `menu.ts` | flags, save, Options checkboxes | 7 |
| `packages/web/src/args.ts` | flags | 8 |
| `packages/frontend/src/keymap.ts`, `actions.ts`, `actionShape.ts`, `bindings.ts` | `insertSelection` | 9 |
| `packages/web/src/protocol.ts` | refuse `insertSelection` | 9 |
| `packages/canvas/src/keys.ts`, `renderer.ts` | Shift-Insert, middle release | 10 |
| `packages/gui/src/insertSelection.ts` (new) | read the right clipboard, paste | 11 |
| `packages/gui/src/main.ts` | `TN3270_GUI_MIDDLE` seam | 12 |
| `packages/gui/scripts/paste.mjs` (new) | Xvfb harness | 12 |
| `packages/web/scripts/browser-keys.mjs` | Shift-Insert pass-through | 13 |
| docs | parity, README, CHANGELOG, usage, spec corrections | 14 |
| `docs/live-testing.md` | live and hand checks | 15 |

---

### Task 1: core refuses typing on a field attribute

A pre-existing defect found while planning (measured 2026-12-24): with the cursor ON an
unprotected field's attribute byte, `Keyboard.type('A')` returns true and overwrites the attribute
(`setChar` clears it), destroying the field. `dup()` and `fieldMark()` (`writeControl`) do the same.
The cursor gets there by an arrow key, `MoveCursor`, or a click (15d piece A). x3270 refuses:
`if (ea_buf[baddr].fa || FA_IS_PROTECTED(fa))` → `operator_error(KL_OERR_PROTECTED)`
(`Common/kybd.c:1219-1229`). Overlay paste (Task 3) relies on this cell being recognized.

**Files:** Modify `packages/core/src/keyboard.ts` (`type()` ~line 42, `writeControl()` ~line 228).
Test: `packages/core/test/keyboard.test.ts`.

- [ ] **Step 1: failing tests** (add a `describe` to `keyboard.test.ts`; reuse its existing screen
  helpers if they fit, otherwise build the screen as below):

```ts
describe('typing on a field attribute is refused (kybd.c:1219-1229)', () => {
  function onAttribute(): { s: Screen; k: Keyboard; oia: Oia } {
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(10, 0x00);   // unprotected
    s.setFieldAttribute(20, 0x20);   // protected
    s.cursor = 10;
    const oia = new Oia();
    return { s, k: new Keyboard(s, oia), oia };
  }
  for (const [name, act] of [
    ['type', (k: Keyboard) => k.type('A')],
    ['dup', (k: Keyboard) => k.dup()],
    ['fieldMark', (k: Keyboard) => k.fieldMark()],
  ] as const) {
    it(`${name} on an unprotected field's attribute keeps the attribute and inhibits`, () => {
      const { s, k, oia } = onAttribute();
      expect(act(k)).toBe(false);
      expect(s.isFieldAttribute(10)).toBe(true);
      expect(s.cursor).toBe(10);
      expect(oia.isInhibited()).toBe(true);
      // The state x3270's KL_OERR_PROTECTED gives; the existing tests read it as `oia.keyboard`.
      expect(oia.keyboard).toBe(KeyboardState.ProtectedField);
    });
  }
});
```


- [ ] **Step 2:** `npx vitest run packages/core/test/keyboard.test.ts` — the three new tests FAIL
  (each returns true).
- [ ] **Step 3: implement.** In both `type()` and `writeControl()`, immediately after the
  `isInhibited()` return and before `fieldAt`:

```ts
    // THE CURSOR ON AN ATTRIBUTE BYTE IS A PROTECTED POSITION, whatever the field's own attribute
    // says: x3270 tests `ea_buf[baddr].fa || FA_IS_PROTECTED(fa)` (Common/kybd.c:1219). Without
    // this, `setChar` below overwrote the attribute and deleted the field (measured 2026-12-24).
    if (s.isFieldAttribute(s.cursor)) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return false;
    }
```

- [ ] **Step 4:** the gate. Existing tests that typed onto an attribute on purpose would now fail.
  Read each failure. If a test encoded the overwrite, restate it, and say so in the report. If a
  failure looks like real behavior (for example `Session.run` typeahead), stop and report it.
- [ ] **Step 5: mutation.** Delete the guard in `type()` only: exactly the `type` test fails.
  Restore it.
- [ ] **Step 6: commit** `core: typing on a field attribute is refused, as x3270's protected check`.

### Task 2: core types without auto-skip on request

Overlay paste types with `auto_skip` false (`kybd.c:1215-1217`): after the character, the cursor
moves to the next cell even when that cell is an attribute (`:1435-1446`, the `else` arm).

**Files:** Modify `packages/core/src/keyboard.ts` (`type`, `advanceAfterType`). Test:
`packages/core/test/keyboard.test.ts`.

- [ ] **Step 1: failing tests.**

```ts
describe('type(ch, { autoSkip: false }): overlay paste (kybd.c:1215-1217, :1435-1446)', () => {
  it('at a field end, lands on the next attribute instead of tabbing', () => {
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(0, 0x00);    // field 1..9
    s.setFieldAttribute(10, 0x20);   // protected 11..19
    s.setFieldAttribute(20, 0x00);   // field 21..
    s.cursor = 9;
    const k = new Keyboard(s, new Oia());
    expect(k.type('A', { autoSkip: false })).toBe(true);
    expect(s.cursor).toBe(10);
  });
  it('without the option, still auto-skips (the default is unchanged)', () => {
    // same screen; k.type('A') leaves the cursor at 21
  });
  it('mid-field, advances one cell like the default', () => { /* cursor 5 -> 6 */ });
});
```

- [ ] **Step 2:** run; the first test fails: `type` ignores its second argument, and `tsc` rejects
  the call until the signature exists.
- [ ] **Step 3: implement.** `type(char: string, opts: { readonly autoSkip?: boolean } = {}): boolean`.
  Pass `opts.autoSkip !== false` to `advanceAfterType(field, autoSkip)`. When `autoSkip` is false,
  the cursor becomes `s.inc(s.cursor)` and nothing else. Insert mode, numeric lock and MDT are
  unchanged: x3270 applies them before the auto-skip block. Document the option in `type`'s
  docstring with the citation.
- [ ] **Step 4:** the gate.
- [ ] **Step 5: commit** `core: Keyboard.type can skip auto-skip, for overlay paste`.

### Task 3: the paste rules

**Files:** Modify `packages/frontend/src/paste.ts`, `packages/frontend/src/index.ts`. Test:
`packages/frontend/test/paste.test.ts`.

The new shape (re-derive against the file; keep its header table and update it):

```ts
/** x3270's two paste toggles (Options → Toggles). */
export interface PasteModes {
  /** overlayPaste: ON in x3270 (Common/glue.c:482, x3270/resources.c:397-398). */
  readonly overlay: boolean;
  /** marginedPaste: OFF in x3270 (x3270/resources.c:387-388). Overlay implies it (kybd.c:80). */
  readonly margined: boolean;
}
export const X3270_PASTE_MODES: PasteModes = Object.freeze({ overlay: true, margined: false });

export interface PasteOptions {
  readonly modes: PasteModes;
  /** The session is in 3270 mode: the margin applies only then (`MarginedPaste()`, kybd.c:80). */
  readonly in3270: boolean;
  /** false is x3270's `-nomargin` (Alt/Meta-Button2, PasteString(-nomargin,...)). Default true. */
  readonly margin?: boolean;
  readonly onAid?: (aid: number) => void;
}

export interface PasteResult {
  readonly typed: number;
  /** Characters overlay mode discarded on an attribute or a protected cell: by design, not lost. */
  readonly overlaid: number;
  /** Characters not processed because the paste stopped or a field refused one. */
  readonly dropped: number;
  readonly reason?: 'keyboard locked' | 'wrapped past the start' | 'reached the last row'
    | 'no room at the margin';
}
```

The loop, transcribed from `emulate_uinput` (`kybd.c:3846-3990`) and `remargin` (`:3774-3810`).
Keep today's code paths byte for byte when both modes are off:

```ts
export function pasteString(keyboard: Keyboard, screen: Screen, text: string, opts: PasteOptions): PasteResult {
  const cols = screen.cols;
  const rows = screen.rows;
  const startAddr = screen.cursor;
  const startCol = startAddr % cols;
  const overlay = opts.modes.overlay;
  const margined = opts.in3270 && (opts.margin ?? true) && (opts.modes.margined || overlay);
  let lastAddr = screen.cursor;
  let lastRow = Math.floor(screen.cursor / cols);
  let justWrapped = false;
  let typed = 0;
  let overlaid = 0;
  const chars = [...text];
  const stop = (from: number, reason?: PasteResult['reason']): PasteResult =>
    ({ typed, overlaid, dropped: chars.length - from, ...(reason !== undefined ? { reason } : {}) });

  /** One printable character (or `\f`'s space): kybd.c:1215-1227 under overlay, else today's. */
  const typeOne = (ch: string): boolean => {
    if (overlay) {
      const at = screen.cursor;
      if (screen.isFieldAttribute(at) || screen.fieldAt(at)?.protected === true) {
        keyboard.moveCursor(screen.inc(at));
        overlaid += 1;
        return true;
      }
      if (!keyboard.type(ch, { autoSkip: false })) return false;
    } else if (!keyboard.type(ch)) {
      return false;
    }
    typed += 1;
    return true;
  };

  for (let i = 0; i < chars.length; i++) {
    if (keyboard.oia.isInhibited()) return stop(i, 'keyboard locked');
    if (screen.cursor < startAddr && i > 0) return stop(i, 'wrapped past the start');
    // kybd.c:3890-3895: before each character, back over the left margin.
    if (margined && screen.cursor % cols < startCol) {
      if (!remargin(keyboard, screen, startCol, overlay)) return stop(i, 'no room at the margin');
    }
    if (lastAddr !== screen.cursor) {
      lastAddr = screen.cursor;
      const row = Math.floor(screen.cursor / cols);
      justWrapped = row !== lastRow;
      lastRow = row;
    }
    const ch = chars[i]!;
    switch (ch) {
      case '\n':
        if (overlay) {
          // kybd.c:3937-3950: the LAST character is ignored; else column 0 of the next row, and
          // on the last row the paste stops (the newline itself consumed: x3270 returns xlen-1).
          if (i === chars.length - 1) return { typed, overlaid, dropped: 0 };
          if (!justWrapped) {
            const row = Math.floor(screen.cursor / cols);
            if (row >= rows - 1) return stop(i + 1, 'reached the last row');
            keyboard.moveCursor(screen.fromRowCol(row + 1, 0));
          }
        } else if (!justWrapped) {
          keyboard.newline();
        }
        lastRow = Math.floor(screen.cursor / cols);
        justWrapped = false;
        break;
      case '\b': keyboard.left(); break;
      case '\f': if (!typeOne(' ')) return stop(i); break;
      case '\t': keyboard.tab(); break;
      case '\r': break;
      default: if (!typeOne(ch)) return stop(i); break;
    }
  }
  // kybd.c:4248-4250: once more after the last character.
  if (margined && screen.cursor % cols < startCol) remargin(keyboard, screen, startCol, overlay);
  return { typed, overlaid, dropped: 0 };
}

/** x3270's `remargin` (kybd.c:3774-3810). */
function remargin(keyboard: Keyboard, screen: Screen, lmargin: number, overlay: boolean): boolean {
  const cols = screen.cols;
  const rowOf = (a: number): number => Math.floor(a / cols);
  if (overlay) {
    keyboard.moveCursor(screen.fromRowCol(rowOf(screen.cursor), lmargin));
    return true;
  }
  let baddr = screen.cursor;
  let b0 = 0;
  let ever = false;
  while (baddr % cols < lmargin) {
    baddr = screen.fromRowCol(rowOf(baddr), lmargin);
    if (!ever) { b0 = baddr; ever = true; }
    if (screen.isFieldAttribute(baddr) || screen.fieldAt(baddr)?.protected === true) {
      baddr = nextUnprotected(screen, baddr);
      if (baddr <= b0) return false;
    }
  }
  keyboard.moveCursor(baddr);
  return true;
}

/** x3270's `next_unprotected` (Common/ctlr.c:524-539): 0 when there is none. */
function nextUnprotected(screen: Screen, baddr0: number): number {
  let nbaddr = baddr0;
  do {
    const baddr = nbaddr;
    nbaddr = screen.inc(nbaddr);
    const fa = screen.attributeAt(baddr);
    if (fa !== null && (fa & 0x20) === 0 && !screen.isFieldAttribute(nbaddr)) return nbaddr;
  } while (nbaddr !== baddr0);
  return 0;
}
```

Check against the source: x3270's `remargin` uses `find_field_attribute`. On an unformatted screen
that is -1, and our `fieldAt` returns null there; with no attributes nothing is protected, so
`null` correctly means "not protected". Use core's protected-bit constant if one exists instead
of `0x20`. `screen.rows` exists (`core/src/screen.ts`).

- [ ] **Step 1: failing tests.** Update every existing call to pass
  `{ modes: { overlay: false, margined: false }, in3270: true }`, so the 11 existing tests pin
  today's rules unchanged. Add one `describe` per rule, each `it` naming its `kybd.c` line. Assert
  the screen (`rowText`) and `screen.cursor`, not only the counts. Build the screens with a helper
  `formScreen()`:
  - row 3: protected label `NAME ===>` (attribute at (3,0), protected, text at cols 1-9), an
    unprotected field with its attribute at (3,10), data at 11-30, and a protected attribute at
    (3,31);
  - row 4: the same, with `ADDR ===>`;
  - row 23: an unprotected field with its attribute at (23,0), data at 1-40.

  Cases (each a separate `it`):
  1. overlay: `'NAME ===> ABC\nADDR ===> DEF'` pasted at (3,1) gives `ABC` at (3,11..13) and `DEF`
     at (4,11..13), with labels unchanged, `overlaid` 20 (per row: 9 label cells plus the
     field's attribute at col 10), `typed` 6, no reason.
  2. overlay off, margined off: the same text at (3,1) stops at the first character (protected),
     `dropped` = the whole length, warning-worthy.
  3. overlay: 25 characters at (3,11) fill 11-30; the 21st lands on the attribute at 31 and is
     overlaid; the rest are overlaid on the protected cells after it; the cursor ends at (3,36).
     Overlay off: the auto-skip carries the 21st into (4,11).
  4. overlay: `'AB\nCD'` at (3,11): `CD` at (4,11), because the newline goes to (4,0) and the
     margin pulls the cursor back to column 11 before `C` (kybd.c:3890).
  5. overlay, `margin: false`: the same text puts `C` on (4,0), the attribute: overlaid, and `D`
     onto (4,1), the protected label: overlaid.
  6. overlay: a trailing `'\n'` is ignored (`ABC\n`, cursor stays at (3,14)).
  7. overlay: `'X\nY'` at (23,1) stops with `reached the last row`, `dropped` 1 (`Y`).
  8. overlay: a newline right after a wrap is suppressed (fill a row exactly, then `\n`).
  9. margined only (overlay off): `'AB\nCD'` at (3,12): the newline goes to (4,11); the margin
     moves it to (4,12) before `C`. Work this one out by hand from `remargin` and write the
     derivation in the test's comment.
  10. margined only, with no unprotected cell at or right of the start column on later rows:
      `no room at the margin`. Construct it and derive the expected stop by hand.
  11. `in3270: false`: no margin applies in either mode (case 4 with `in3270: false` puts `C` on
      (4,0) and it is overlaid).
  12. overlay: `\f` on a protected cell is overlaid like any character.

  For cases 9 and 10, if the hand derivation and the code disagree, the s3270 run (Task 6) decides.
  Leave a note in the report.
- [ ] **Step 2:** run; the new cases fail (they don't compile until the options exist).
- [ ] **Step 3: implement** as above. Update the header table, and replace the comment saying
  "OVERLAY-PASTE MODE IS NOT IMPLEMENTED". Export `PasteModes` and `X3270_PASTE_MODES` from
  `frontend/src/index.ts`.
- [ ] **Step 4:** gate (callers break until Task 4: do Task 4 in the same session before running
  the full gate, or keep `applyPaste` compiling with a temporary explicit
  `{ overlay: false, margined: false }`; state which in the report).
- [ ] **Step 5: mutations.** (a) Drop the `margined &&` pre-character remargin: cases 4 and 9 fail.
  (b) Make `typeOne` call `keyboard.type(ch)` under overlay: case 3 fails. (c) Remove the
  last-character newline check: case 6 fails. Restore each.
- [ ] **Step 6: commit** `frontend: overlay and margined paste, x3270's emulate_uinput rules`.

### Task 4: `applyPaste` takes the modes; GUI and gateway pass x3270's defaults

**Files:** `packages/frontend/src/pasteAction.ts`, `packages/frontend/test/pasteAction.test.ts`,
`packages/gui/src/main.ts` (`onPaste`, ~line 2512), `packages/web/src/main.ts` (~line 795).

```ts
export function applyPaste(
  session: Session, text: string, modes: PasteModes, opts: { readonly margin?: boolean } = {},
): PasteOutcome {
  const r = pasteString(session.keyboard, session.screen, text,
    { modes, in3270: session.is3270Mode(), ...(opts.margin !== undefined ? { margin: opts.margin } : {}) });
  const total = r.typed + r.overlaid + r.dropped;
  if (r.reason !== undefined) {
    return { typed: r.typed, dropped: r.dropped,
      warning: `paste stopped: ${r.reason} after ${r.typed + r.overlaid} of ${total} characters` };
  }
  if (r.dropped > 0) {
    return { typed: r.typed, dropped: r.dropped,
      warning: `paste short: ${r.typed} of ${total} characters (field full or protected)` };
  }
  return { typed: r.typed, dropped: r.dropped };
}
```

Check the wording rule before keeping `r.typed + r.overlaid`: "after N" counts the characters the
paste got through, and overlaid ones were processed. Keep it remedy-first.

- [ ] **Step 1: failing tests:** overlay drops give no warning; `reached the last row` warns with
  the remedy first; with both modes off, every existing expectation holds. `newSession()` is not in
  3270 mode, so `in3270` is false there; add one case with a fake `is3270Mode` (an object spread
  over the session, or a stub) to show the margin is wired through.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement. GUI `onPaste` and the gateway's `paste` arm pass `X3270_PASTE_MODES`
  for now; Tasks 7 and 8 replace that with the flags. **This is the default flip.**
- [ ] **Step 4:** gate. Run `node packages/gui/scripts/select.mjs` and
  `node packages/web/scripts/browser-clicks.mjs`. If either pastes, an expectation may move: show
  the diff and justify it from x3270 in the report.
- [ ] **Step 5: commit** `frontend: applyPaste takes the paste modes; x3270's defaults (overlay on)`.

### Task 5: CLI `PasteString()` and the two flags

The CLI gets these so s3270 can be its oracle (a spec correction: the spec named only the GUI and
the gateway; Task 14 amends it).

**Files:** `packages/cli/src/main.ts` (flag parse, ~line 100-165, and its usage text),
`packages/cli/src/runner.ts` (a case beside `String`, ~line 322), their tests in
`packages/cli/test/`.

- `-nooverlaypaste` and `-marginedpaste` set the runner's `PasteModes` (default
  `X3270_PASTE_MODES`). Find how the runner receives options from `main.ts` (`-mono` is a model).
- `PasteString([-nomargin,] hex[, hex...])`, x3270's shape (`kybd.c:3650-3698`): an optional
  `-nomargin` first (case-insensitive), then hex strings, each with an optional `0x` prefix,
  concatenated. Decode hex to bytes, bytes to text as UTF-8 (`emulate_input`, `kybd.c:4257-4275`;
  check what `push_string(s, true, ...)` passes and match it). Then
  `applyPaste(s, text, modes, { margin })`. A malformed hex string throws
  `PasteString(): <reason>`. A warning is written where the runner writes other diagnostics;
  check whether s3270's `PasteString` fails on a short paste (it returns true unconditionally,
  `:3697`), and match that: never throw on a short paste.
- [ ] **Step 1: failing tests** in the runner's test file, using its existing fake-session pattern:
  `PasteString(414243)` types `ABC`; `PasteString(0x41,42)` types `AB`; `PasteString(-nomargin,41)`
  passes `margin: false` (observe it by a case where it matters, or by a spy on `applyPaste` if the
  test file already spies); `PasteString(4G)` throws; flags parse.
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** gate.
- [ ] **Step 5: commit** `cli: PasteString() and -nooverlaypaste/-marginedpaste`.

### Task 6: the s3270 differential

**Files:** `scripts/smoke-lib.mjs` (add `PASTE_SCREEN`), create `scripts/paste-s3270.mjs`.

- `PASTE_SCREEN`, built like `LIGHTPEN_SCREEN` (`F5 C3`, SBA/SF orders, `IAC EOR`), with Task 3's
  layout: row 1 `HELLO TN3270` (the harnesses' wait text, protected, as `LIGHTPEN_SCREEN` has it);
  rows 3 and 4 the protected labels `NAME ===>` and `ADDR ===>` at cols 1-9, unprotected fields
  with attributes at col 10, protected attributes at col 31; row 23 an unprotected field with its
  attribute at col 0; the IC (`0x13`) at (3,11). Encode the label text with the EBCDIC table
  smoke-lib already has (extend `HELLO_EBCDIC` with the letters needed; check every byte against
  `core/src/codepage.ts`'s CP037 table, not memory).
- `paste-s3270.mjs`: copy `lightpen-s3270.mjs`'s structure (interactive `command`, `drive`,
  quiet-period end, exit 0/1/2). Each case is `{ name, flags: {ours, s3270}, steps }`. Steps are a
  `MoveCursor(r,c)`, a `PasteString(<hex>)`, and `Enter()` last, so the host's record carries the
  cursor and every modified field. The four toggle combinations: s3270
  `-set overlayPaste`/`-clear overlayPaste`, `-set marginedPaste`/`-clear marginedPaste`; ours
  `-nooverlaypaste`, `-marginedpaste`. Check s3270's `-set`/`-clear` spelling in
  `Common/toggles.c` and its usage text before relying on it. Cases: Task 3's 1-10 that a screen can
  express, each in all four combinations where it means something, plus the `-nomargin` case.
- [ ] **Step 1:** `npm run build`, then `node scripts/paste-s3270.mjs`. Every case should be SAME. A
  DIFFERENT is a finding: decide from `kybd.c` which side is wrong; fix ours (with a Task 3 test that
  fails first) or the case. Never edit an expectation to match ours without the source's word.
- [ ] **Step 2: mutation.** Flip `X3270_PASTE_MODES.overlay` to false: the overlay cases report
  DIFFERENT and the script exits 1. Restore it.
- [ ] **Step 3:** paste the SAME lines (with their record hex) into the commit message, as
  234fc2b did.
- [ ] **Step 4: commit** `scripts: a paste fake host, checked against s3270`.

### Task 7: GUI flags, saved options and the Options checkboxes

**Files:** `packages/frontend/src/prefs.ts` (`GUI_PREF_KEYS`), `packages/gui/src/args.ts`,
`packages/gui/src/guiPrefs.ts`, `packages/gui/src/menu.ts`, `packages/gui/src/main.ts`, and tests
`args.test.ts`, `guiPrefs.test.ts`, `menu.test.ts`, plus `frontend/test/prefs.test.ts` if it pins
the key list.

- prefs: `{ key: 'nooverlaypaste', flag: '-nooverlaypaste', type: 'bare' }` and
  `{ key: 'marginedpaste', flag: '-marginedpaste', type: 'bare' }` in `GUI_PREF_KEYS`, with a
  comment: a negative flag because overlay defaults on and a saved bare flag is written only when
  on.
- args: `noOverlayPaste?: boolean`, `marginedPaste?: boolean`; usage line.
- `RuntimeOptions` gains `overlayPaste?: boolean` and `marginedPaste?: boolean` (optional, "absent
  is not set by the menu", the shape `appearance` uses, so the existing `off` fixtures still
  compile). `guiPrefsToSave`: `overlayPaste === false` writes `nooverlaypaste: true`, `true` deletes
  it; `marginedPaste` like `highlightbold`.
- menu: `OptionsMenu` gains `overlayPaste` and `marginedPaste`; `optionsMenuStates` adds
  `{ id: 'overlay-paste', ... checkbox: true }` and `{ id: 'margined-paste', ... }` after
  `cursor-color`; the template adds `Overlay Paste` and `Margined Paste` checkboxes after
  `Fixed Cursor Color`; `MenuHandlers` gains `onOverlayPaste` and `onMarginedPaste`. Electron 44
  radio items misbehave on `checked=false` (memory); these are checkboxes, but test the states
  through `optionsMenuStates` as the existing ones are.
- main: `let pasteModes: PasteModes = { overlay: args.noOverlayPaste !== true, margined: args.marginedPaste === true };`
  beside `highlightBold`; handlers flip a field and call `refreshOptionsMenu()` (no repaint: nothing
  on screen changes); `optionsMenu()` reports both; `onSaveOptions` passes both; `onPaste` passes
  `pasteModes` instead of `X3270_PASTE_MODES`.
- [ ] **Step 1: failing tests:** args parse both flags; `guiPrefsToSave` writes `nooverlaypaste` only
  when overlay is off, deletes a saved one when the menu turns it back on, and the same for
  `marginedpaste`; `optionsMenuStates` has both checkboxes with the right `checked`; a menu template
  test finds both labels in Options.
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** gate.
- [ ] **Step 5: commit** `gui: Overlay Paste and Margined Paste, flags, menu and saved`.

### Task 8: gateway flags

**Files:** `packages/web/src/args.ts` (+ `USAGE`), `packages/web/src/main.ts`, `packages/web/test/args.test.ts`.

- `-nooverlaypaste` and `-marginedpaste` as `noOverlayPaste`/`marginedPaste`, like `-highlightbold`
  (~line 276). The paste arm builds `PasteModes` from them once per gateway, not per paste.
- [ ] **Step 1: failing tests:** both flags parse; the usage test names both. Add an
  `integration.test.ts` case if that file already drives a paste: a two-line paste over a socket
  differs between the default and `-nooverlaypaste`. A replayed session is never in 3270 mode, so
  pick text where overlay differs WITHOUT the margin (a label pasted over protected cells: overlaid
  under overlay, a refusal without it).
- [ ] **Step 2-4:** fail, implement, gate.
- [ ] **Step 5: commit** `web: -nooverlaypaste and -marginedpaste for every session`.

### Task 9: the `insertSelection` action

**Files:** `packages/frontend/src/keymap.ts` (union), `actions.ts` (throw), `actionShape.ts`
(shape check), `bindings.ts` (a GUI-only row), `packages/web/src/protocol.ts` (refusal), and tests
`actions.test.ts`, `actionShape.test.ts`, `bindings.test.ts`, `web/test/protocol.test.ts`,
`web/test/integration.test.ts` (its every-kind test). Model it on `requestCopy` (refused at the
gateway, thrown by `applyAction`) and `lightpen` (shape-checked fields).

```ts
  /**
   * PASTE FROM THE SELECTION, x3270's `insert-selection` (15d C1). Raised by the GUI's renderer on a
   * middle-button release and by Shift-Insert; main reads PRIMARY on Linux and CLIPBOARD
   * elsewhere, then pastes at the CURSOR, not the pointer (x3270's <Btn2Up>, fb-x3270:200-209).
   * `margin: false` is `-nomargin` (Alt/Meta). Front-end owned: `applyAction` throws on it, and
   * the gateway refuses it: a browser cannot read PRIMARY, and the renderer never sends it there.
   */
  | { kind: 'insertSelection'; margin: boolean }
```

- `applyAction` throws `applyAction does not handle insertSelection: the front end owns its own clipboard`.
- `actionShape`: `margin` must be a boolean; its message in the existing style.
- gateway `decodeClientMessage`: `insertSelection is not accepted from a client: the browser pastes through its own paste event`.
- `bindings.ts`: a `Shift-Insert` row, `{ kind: 'insertSelection', margin: true }`, with no terminal
  sequence (the TUI has no paste), in the existing GUI-only-row style (read `Ctrl-Shift-C`'s row and
  copy its fields). Check what the TUI overlay and README key list do with a row that has no
  terminal sequence.
- [ ] **Step 1: failing tests** for each of the above; the `actionKinds` canaries pick up the new
  kind automatically. Check that the integration every-kind test now expects a refusal for it.
- [ ] **Step 2-4:** fail, implement, gate.
- [ ] **Step 5: commit** `frontend, web: the insertSelection action`.

### Task 10: canvas raises it (GUI only)

**Files:** `packages/canvas/src/keys.ts`, `packages/canvas/src/renderer.ts`,
`packages/canvas/test/keys.test.ts`, and `forwardKeys.ts` if the gate helper lives there.

- keys.ts: in `actionForKey`, before `NAMED`, add
  `if (e.key === 'Insert' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) return { kind: 'insertSelection', margin: true };`.
  Plain Insert still toggles. Check the chordless-key sweep test (1a89f16) for an assumption that
  Shift leaves Insert unchanged.
- keys.ts: a pure predicate beside `isLightpenPress`:

```ts
/**
 * A middle-button RELEASE that pastes the selection, x3270's <Btn2Up> (fb-x3270:204); Alt or Meta is
 * `-nomargin` (:202-203). Ctrl or Shift: nothing (x3270's Ctrl<Btn2Down> is a menu we lack).
 */
export function insertSelectionRelease(e: PressLike): { readonly margin: boolean } | null {
  if (e.button !== 1 || e.ctrlKey || e.shiftKey) return null;
  return { margin: !(e.altKey || e.metaKey) };
}
```

- A gate: the GUI raises `insertSelection`, the browser never does. Reuse the predicate that
  confines `forwardPaste` to `http:`/`https:` (`PASTE_HOSTS` in `forwardKeys.ts`): export a
  `isBrowserPage(protocol)` (or reuse an existing export) and test it.
- renderer.ts:
  - keydown: right after `const action = actionForKey(e); if (action === null) return;`, add
    `if (action.kind === 'insertSelection' && isBrowserPage(location.protocol)) return;` BEFORE
    `preventDefault()`, so the browser's own Shift-Insert behavior (a `paste` event, where it gives
    one) survives. In the GUI it falls through: `preventDefault`, `clearSelection()` (a paste
    changes the screen; the same rule as every claimed key), and `sendAction`.
  - a `canvas.addEventListener('mouseup', ...)` for the middle button, GUI only: return unless
    `!isBrowserPage(location.protocol)`; `const r = insertSelectionRelease(e)`; return if null; the
    same error guard the click path uses (`errored && !noticeOnly`, `last === undefined`); require
    `cellAt(e.offsetX, e.offsetY, last) !== null` (the screen, not the OIA); then
    `sendAction({ kind: 'insertSelection', margin: r.margin })`. It does NOT clear the selection
    (x3270's insert-selection does not); the repaint after the paste does, as Edit → Paste's does
    (a frame clears the selection). Also `e.preventDefault()` on the middle `mousedown` in the GUI,
    if Chromium's autoscroll or the native middle-click `paste` would otherwise act (the native
    `paste` is already gated off in the GUI, `forwardPaste`); decide by Task 12's harness, not by
    guess.
  - `renderer.ts` cannot be imported by vitest. Its import graph is pinned by
    `renderer-imports.test.ts`. If you add an import, update `BROWSER_MODULES` and read that test's
    note first.
- [ ] **Step 1: failing tests** (`keys.test.ts`): Shift-Insert, Insert, Ctrl-Shift-Insert (null or
  unchanged: check what it is today and keep it); `insertSelectionRelease` across button 0/1/2 and
  each modifier; `isBrowserPage` for `http:`, `https:`, `file:` and the GUI's actual protocol (find
  it: `gui/index.html` loads via `loadFile`, so `file:`, but check).
- [ ] **Step 2-4:** fail, implement, gate.
- [ ] **Step 5: commit** `canvas: Shift-Insert and the middle release raise insertSelection in the GUI`.

### Task 11: GUI main pastes from the right clipboard

**Files:** create `packages/gui/src/insertSelection.ts`, `packages/gui/test/insertSelection.test.ts`;
modify `packages/gui/src/main.ts`'s `ipcMain.on('action')` (beside the mouse arms, ~line 2629).

```ts
import { applyPaste, type PasteModes } from '@tn3270/frontend';
import type { Session } from '@tn3270/core';

export interface InsertSelectionDeps {
  readonly platform: NodeJS.Platform;
  readonly clipboard: { readText(): Promise<string>; readonly selection: { readText(): Promise<string> } };
  readonly session: Session;
  readonly modes: () => PasteModes;
  readonly warn: (message: string) => void;
  readonly send: () => void;
  readonly report: (line: string) => void;
}

/**
 * x3270's insert-selection: PRIMARY on Linux, CLIPBOARD on macOS and Windows (spec decision 3:
 * beyond x3270 there, by choice). The same applyPaste, warnings and unconditional repaint as
 * Edit → Paste. A refused read is reported, never an unhandled rejection: a rejection inside
 * main's action listener is the freeze `actionFunnel.ts` records.
 */
export async function insertSelection(deps: InsertSelectionDeps, margin: boolean): Promise<void> {
  let text: string;
  try {
    text = deps.platform === 'linux'
      ? await deps.clipboard.selection.readText()
      : await deps.clipboard.readText();
  } catch (err) {
    deps.report(`paste failed: ${String(err)}`);
    deps.warn('paste failed: the selection could not be read');
    return;
  }
  if (text === '') return;
  const r = applyPaste(deps.session, text, deps.modes(), { margin });
  if (r.warning !== undefined) deps.warn(r.warning);
  deps.send();
}
```

Check Electron 44's typings for `clipboard.selection` (main.ts already calls
`clipboard.selection.readText()`, ~line 3559) and copy its exact shape. Check how `onPaste` treats
`transferHasFocus()` and an empty clipboard, and match them.

- main: `if (action.kind === 'insertSelection') { if (!checked) ...; void insertSelection(deps, action.margin).catch(...); return; }`.
  Route it through the same shape check and `applyGuarded` funnel the mouse arms use
  (`mouseActions.ts`), because `isActionShaped` checks only `kind`. The caught `.catch` prints
  rather than throwing.
- [ ] **Step 1: failing tests:** Linux reads `selection` and not the clipboard (two fakes holding
  different text; assert what was typed into a real `Session`'s screen or a spy on `applyPaste`);
  darwin and win32 read the clipboard; a rejecting read reports and warns and does not call `send`;
  empty text does nothing; `margin: false` reaches `applyPaste`; a warning from `applyPaste`
  reaches `warn` and `send` still runs.
- [ ] **Step 2-4:** fail, implement, gate.
- [ ] **Step 5: commit** `gui: insertSelection pastes PRIMARY on Linux, CLIPBOARD elsewhere`.

### Task 12: GUI harness under Xvfb

**Files:** `packages/gui/src/main.ts` (a `TN3270_GUI_MIDDLE` seam beside `maybeClick`), create
`packages/gui/scripts/paste.mjs`. Add it to whatever list runs the harnesses (the seam-errors
test derives its loop from `packages/gui/scripts`, 9f5a4e9; check whether a new script needs an
entry).

- Seam `TN3270_GUI_MIDDLE='row,col[,alt][,enter]'`: on Linux, seed PRIMARY with
  `tn3270-primary-sentinel`, and on every OS seed CLIPBOARD with `tn3270-click-sentinel` (reuse
  `PRIMARY_SENTINEL`/`CLICK_SENTINEL`). Then a real `mouseDown`/`mouseUp` with `button: 'middle'`
  through `sendInputEvent` at `__tn3270CellCenter(row,col)`, with `modifiers: ['alt']` for `alt`;
  wait; with `enter`, type Enter; print `middle: sent`. The sentinels are not ASCII uppercase on
  purpose: what lands is observable in the host's record.
- `paste.mjs`, modeled on `select.mjs`'s fake-host cases (`startHost({ screen: PASTE_SCREEN })`,
  staleness check, fresh output each run, every child cleaned up by PID):
  1. Linux: middle release at (10,40) with the cursor at the IC (3,11), then Enter: the record
     carries the cursor and `tn3270-primary-sentinel`'s bytes in the field at (3,11), and NOT the
     clipboard's. The cursor address is not (10,40).
  2. The same with `alt`: the expected bytes come from s3270 with `PasteString(-nomargin, ...)`;
     take them from Task 6's output for the same text, or add that case there.
  3. Edit → Paste (`TN3270_GUI_KEYS='Ctrl+Shift+v'` off darwin) of `'NAME ===> ABC\nADDR ===> DEF'`
     placed on the clipboard, cursor at (3,1) by click 1, then Enter: the record equals s3270's for
     Task 6 case 1 in the overlay-on combination. The same under `-nooverlaypaste`: s3270's
     overlay-off record (the refusal: no data). These two prove the modes differ on a real window.
  4. Shift-Insert (`TN3270_GUI_KEYS='Shift+Insert'`): the same as case 1, and NOT an insert-mode
     toggle (the OIA's insert indicator stays off; check how `keys.mjs` reads the OIA, if it does).
  Before trusting it: mutation, change `insertSelection`'s Linux branch to read the clipboard. Case
  1 must fail naming the sentinel it got. Restore.
- [ ] **Step 1:** write the seam and the harness; `npm run build`; run `node packages/gui/scripts/paste.mjs`.
- [ ] **Step 2:** the mutation above. **Step 3:** rerun `select.mjs` and `clicks.mjs`, unchanged.
- [ ] **Step 4: commit** `gui: paste harness, middle-click PRIMARY and the two modes`.

### Task 13: browser harness

**Files:** `packages/web/scripts/browser-keys.mjs` (or `browser-clicks.mjs`, whichever already
drives a paste; read both).

- Shift-Insert in the page: the renderer does not `preventDefault` it, and no `insertSelection`
  reaches the gateway (`--log-actions` shows none). Record whether Chromium (Electron as the
  browser) then raised a `paste` event, and if it did, that the gateway logged a `paste` action.
- A middle-button press and release on the canvas: no `insertSelection` in the log. Record whether
  Chromium raised a native `paste` (on Linux it may carry PRIMARY: `forwardKeys.ts`'s 2026-10-26
  measurement saw it in Electron). Whatever happens is recorded in the parity row, not asserted as
  a feature.
- A synthetic `paste` event of `'NAME ===> ABC'` over the replay: pasted under the gateway's
  default overlay (the label overlaid, no warning frame); under `-nooverlaypaste`, the refusal's
  warning frame. Replay is not 3270 mode, so the margin plays no part.
- [ ] **Step 1:** write; `npm run build`; run. **Step 2:** mutation: remove Task 10's browser
  early-return; the Shift-Insert check fails. Restore.
- [ ] **Step 3: commit** `web: browser checks for Shift-Insert, middle-click and overlay paste`.

### Task 14: docs

**Files:** `docs/parity/checklist.yaml` then `node scripts/parity.mjs render` (`parity.md` is rendered:
never hand-edit it), `README.md`, the GUI, web
and CLI usage text (already done in their tasks: verify), `CHANGELOG.md`, the spec.

- `paste-modes`: `ours`, citing `paste.ts` and the s3270 differential; the TUI's absence (a terminal
  paste arrives as keystrokes, as in c3270).
- `paste`: remove "no middle-click or PRIMARY paste" and the overlayPaste-off sentence; middle-click
  and Shift-Insert: PRIMARY on the Linux GUI, CLIPBOARD on the macOS and Windows GUI (beyond x3270
  there, by choice); the browser: what Task 13 measured.
- `select-copy`: its "middle-click paste are piece C" clause now only lists C2's rows.
- README: the two flags, Options → Overlay Paste / Margined Paste, middle-click and Shift-Insert;
  every summary line that says what paste does (memory: summary lines outlive their corrections;
  grep for `overlay`, `paste`, `Shift-Insert`, `Insert` in README and docs).
- CHANGELOG (unreleased): overlay paste is now the default, as x3270's (`-nooverlaypaste` restores
  the old rules); Shift-Insert pastes the selection instead of toggling insert mode; typing on a
  field attribute is refused instead of deleting the field (Task 1).
- Spec corrections, in the spec file: the CLI gets the flags and `PasteString()` (Task 5); "the
  selection is kept" means the release does not clear it and the paste's repaint does (Task 10).
- [ ] **Step 1:** edit and render; `node scripts/parity.mjs check` passes. **Step 2:** gate. **Step 3: commit** `docs: paste modes and middle-click paste`.

### Task 15: live and hand checks

**Files:** `docs/live-testing.md`.

- VM/370 (Linux GUI): a block copied from a CMS screen, labels included, pasted back with overlay
  on lands in place. With `-nooverlaypaste` it stops at the first protected cell with the warning.
  Never paste passwords; use a screen with no secrets.
- TK5 ISPF (Linux GUI): select a dataset name, middle-click in the command line: it lands at the
  cursor, not under the pointer.
- By the user, macOS: GUI middle-click and Shift-Insert paste CLIPBOARD; Shift-Insert in Safari,
  Chrome and Firefox (record which turn it into a paste). Windows: unit tests and CI only.
- [ ] **Step 1:** run the two live checks, record date, host and outcome. **Step 2:** list the
  user's hand checks as owed. **Step 3: commit** `live: paste modes and middle-click paste`.
