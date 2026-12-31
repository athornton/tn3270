# 15e piece A: Print Screen and Save Screen Contents — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The GUI prints the screen through the system print dialog and saves screen contents once
or continuously. The CLI gets s3270's `PrintText()` and `ScreenTrace()` (minus RTF). Continuous
saving records screens by x3270's per-host-write rule.

**Architecture:**
- **Core:** `Screen` gains x3270's `trace_primed` flag and a loss hook. `execute` primes each host
  write, and `Session.onScreenLost` hands out a snapshot of each screen just before data on it is
  lost.
- **`frontend`:** pure renderers (`screenToText`, `screenToHtml`) and a `ScreenTraceWriter` that
  writes to an injected sink.
- **`node-files`:** supplies the real file and `sh -c` sinks.
- **CLI:** parses s3270's grammar.
- **GUI:** adds three File-menu items. The logic sits in a vitest-testable module, and `main.ts`
  only wires Electron.

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`), vitest, Electron 44, Xvfb
harnesses (`packages/gui/scripts/*.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-30-print-screen-design.md`, as corrected by d69ef56 and
the commit with this plan. **Read the spec first.** Where the spec and this plan disagree, the spec
wins. Where either disagrees with the x3270 source (`~/src/suite3270-4.5`) or this repo's code,
the source wins: stop and report it.

**CORRECTIVE NOTE (2026-12-31, final review):** this plan's tasks below, and the spec it was
written against, say BIND, UNBIND and a geometry change never emit `screenLost` and that
`clear()` with no argument is the right call on those paths (e.g. the test titled "clear() with no
argument records nothing (BIND, UNBIND, a geometry change)" further down). That is wrong: all
three reach x3270's `ctlr_erase`, which always runs `ctlr_clear(true)` regardless of its own
argument (`Common/ctlr.c:552`) -- BIND at `Common/telnet.c:2559`, UNBIND at `:2762`, a geometry/
model change at `Common/model.c:404`, matching the connect handler at `Common/s3270.c:121-125`.
The spec has been corrected (see its own "Clears" bullet); `session.ts`'s `handleBind`,
`handleUnbind` and `applyGeometry` now call `screen.clear(true)`, and
`packages/core/test/screenLost.test.ts` carries the tests this plan's own test sketch got wrong.
The task text below is left as originally written, for the history; do not follow its BIND/UNBIND/
geometry-change claims.

**DEVIATION FROM THE SPEC, PENDING THE USER'S APPROVAL (Tasks 8-10):** the spec's GUI has a small
"Save Screen Contents…" dialog (Once/Continuously, Text/HTML, Save…). This plan replaces it with
two menu items that go straight to the OS save dialog:
- **Save Screen Contents…** saves once.
- **Save Screen Contents Continuously…** is a checkbox item.

In both, the format comes from the chosen name: `.html`/`.htm` gives HTML, anything else gives
text. This uses one window fewer and the same choices. If the user wants the dialog, Tasks 8-10
change and nothing else does.

## Ground rules for every task

- **Shell:** `grep` is ugrep and `find` is bfs. Use `/usr/bin/gh`. Never `pkill -f`. Clean up
  processes by PID.
- **Gate before each commit** (at the repo root):
  `npm run build && npm run typecheck && npm run typecheck:tests && npx vitest run`. The count was
  5727 passed, 1 skipped at the start. vitest does not typecheck, so a green suite over a failed
  build means nothing.
- **Commit trailer**, after a blank line:
  ```
  Generated with AI

  Co-Authored-By: SLAC AI
  ```
- **Spelling:** US spelling.
- **Mutation-check each new test:**
  1. Break the line it guards and run the test to watch it fail.
  2. Commit before you mutate.
  3. Restore with `git checkout -- FILE` only after committing; otherwise the restore eats
     uncommitted work.
- **GUI work:**
  - The Electron toolchain:
    ```
    . /opt/lsst/software/stack/loadLSST.bash; export DISPLAY=:99 LD_LIBRARY_PATH=~/micromamba/envs/gui/lib:$CONDA_PREFIX/lib
    ```
    with Xvfb on :99.
  - Harnesses read `dist/`, so build first.

## File map

| File | Change |
|---|---|
| `packages/core/src/screen.ts` | `primed`, `onLoss`, `hasData()`, `clear(snap)`, the `setChar` check |
| `packages/core/src/stream/execute.ts` | prime each Write/EW/EWA; EW/EWA clear with `snap` |
| `packages/core/src/session.ts` | `onScreenLost`; the Clear key clears with `snap` |
| `packages/core/test/screenLost.test.ts` | new |
| `packages/frontend/src/printScreen.ts` | new: `screenToText`, `screenToHtml`, `htmlHead`, `htmlScreen`, `HTML_FOOT` |
| `packages/frontend/src/screenTrace.ts` | new: `TraceSink`, `PrintIo`, `ScreenLostSource`, `ScreenTraceWriter` |
| `packages/frontend/src/index.ts` | exports |
| `packages/frontend/test/printScreen.test.ts`, `screenTrace.test.ts` | new |
| `packages/fixtures/print/` | new: text and HTML goldens per fixture trace |
| `packages/node-files/src/print.ts`, `index.ts` | new: `nodePrintIo` |
| `packages/node-files/test/print.test.ts` | new |
| `packages/cli/src/print.ts` | new: `parsePrintText`, `parseScreenTrace`, `expandCaption` |
| `packages/cli/src/commands.ts`, `runner.ts`, `main.ts` | the two actions; `print` option; `close()` |
| `packages/cli/test/print.test.ts`, `printRunner.test.ts` | new |
| `packages/gui/src/menu.ts` | `ScreenMenu`, `printAccelerator`, three File items |
| `packages/gui/src/screenSave.ts` | new: `ScreenSaver`, `printScreen`, `formatOfPath` |
| `packages/gui/src/main.ts` | wiring, two seams, the print window |
| `packages/gui/resources/entitlements.mas.plist` | `com.apple.security.print` |
| `packages/gui/test/menu.test.ts`, `screenSave.test.ts`, `storeConfig.test.ts`, `print-harness-flags.test.ts` | tests |
| `scripts/smoke-lib.mjs` | `startHost({ replies })`, `TRACE_SCREEN_2` |
| `packages/gui/scripts/print.mjs` | new harness |
| `.github/workflows/package.yml` | `print` in the harness loop |
| docs | parity rows, README, live-testing, changelog fragment |

---

### Task 1: Core — x3270's trace priming on `Screen` and `execute`

**Files:**
- Modify: `packages/core/src/screen.ts` (near `setChar` :383, `clear` :527,
  `eraseAllUnprotected` :552)
- Modify: `packages/core/src/stream/execute.ts` (EW :340-344, EWA :346-350, the token loop
  after :365)
- Test: `packages/core/test/screenLost.test.ts` (new)

**x3270's rule**, which the spec cites:
- **Per host write.** `ctlr_write` sets `trace_primed` at its start (`Common/ctlr.c:1419`) and
  clears it at its end (:2187).
- **The first overwrite.** `ctlr_add` (:2741-2753) records once, before the change, when primed
  and the cell's OLD character is not blank (`IsBlank`, :138: NUL or space) and the cell actually
  changes. It then unprimes.
- **Clears.** `ctlr_clear(true)` (:2693-2700) records whenever the screen has data, primed or not.
- **Field attributes too.** `ctlr_add_fa` stores a NUL through `ctlr_add` first
  (`Common/ctlr.c:2803-2806`), so SF/SFE over a non-blank character records. (Corrected
  2026-12-30 by review; an earlier draft said it did not check.)

Here every host character write goes through `Screen.setChar` (execute.ts :496, :510, :525, :550,
:575). The field attribute path is `setFieldAttribute`, which must run the same check as
`setChar(addr, 0x00)`.

- [ ] **Step 1: Write the failing tests**

```ts
// packages/core/test/screenLost.test.ts
import { describe, it, expect } from 'vitest';
import { Screen } from '../src/screen.js';
import { execute } from '../src/stream/execute.js';
import { parseRecord } from '../src/stream/parse.js';
import { SnaCmd, Order } from '../src/constants.js';

/**
 * x3270's screen-trace rule (Common/ctlr.c:1419, :2187, :2693-2700, :2741-2753): each host write
 * records the screen at most once, just before it first replaces a non-blank character; a clear
 * of a screen with data records it. `lost` holds the screen's text at each `onLoss`, i.e. BEFORE
 * the change.
 */
function harness() {
  const screen = new Screen();
  const lost: string[] = [];
  screen.onLoss = () => { lost.push(screen.toText().trimEnd()); };
  const run = (...bytes: number[]) => execute(screen, parseRecord(Uint8Array.from(bytes)));
  return { screen, lost, run };
}
const WCC = 0xc3;
const A = 0xc1, B = 0xc2, SPACE = 0x40;
/** SBA to address 0. */
const SBA0 = [Order.SBA, 0x40, 0x40] as const;

describe('Screen loss hook (x3270 trace_primed)', () => {
  it('a write into blank cells records nothing', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    expect(lost).toEqual([]);
  });

  it('a write over non-blank cells records once, before the change, however many it changes', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    run(SnaCmd.W, WCC, ...SBA0, B, A);
    expect(lost).toEqual(['AB']);
  });

  it('each write that overwrites records once', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A);
    run(SnaCmd.W, WCC, ...SBA0, B);
    run(SnaCmd.W, WCC, ...SBA0, A);
    expect(lost).toEqual(['A', 'B']);
  });

  it('rewriting a cell with the same character records nothing', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    expect(lost).toEqual([]);
  });

  it('overwriting spaces records nothing (IsBlank is NUL or space)', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, SPACE, SPACE);
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    expect(lost).toEqual([]);
  });

  it('a field attribute written over a character records once (ctlr_add_fa stores a NUL via ctlr_add)', () => {
    const { lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    run(SnaCmd.W, WCC, ...SBA0, Order.SF, 0x60);
    expect(lost).toEqual([]);
  });

  it('Erase/Write records a screen with data, once, and not an empty one', () => {
    const { lost, run } = harness();
    run(SnaCmd.EW, WCC, A, B);
    run(SnaCmd.EW, WCC, B, A);
    expect(lost).toEqual(['AB']);
  });

  it('Erase/Write Alternate records as Erase/Write does', () => {
    const { lost, run } = harness();
    run(SnaCmd.EW, WCC, A, B);
    run(SnaCmd.EWA, WCC, B);
    expect(lost).toEqual(['AB']);
  });

  it('Erase All Unprotected on an UNFORMATTED screen records it', () => {
    const { lost, run } = harness();
    run(SnaCmd.EW, WCC, A, B);
    run(SnaCmd.EAU);
    expect(lost).toEqual(['AB']);
  });

  it('Erase All Unprotected on a FORMATTED screen records nothing', () => {
    const { lost, run } = harness();
    run(SnaCmd.EW, WCC, Order.SF, 0x40, A, B);
    run(SnaCmd.EAU);
    expect(lost).toEqual([]);
  });

  it('a character change outside a host write records nothing (typing)', () => {
    const { screen, lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    screen.setChar(0, B);
    expect(lost).toEqual([]);
  });

  it('clear() with no argument records nothing (BIND, UNBIND, a geometry change)', () => {
    const { screen, lost, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A, B);
    screen.clear();
    expect(lost).toEqual([]);
  });

  it('a write that fails part-way leaves the screen unprimed', () => {
    const { screen, run } = harness();
    run(SnaCmd.W, WCC, ...SBA0, A);
    expect(screen.primed).toBe(false);
  });

  it('hasData is any non-blank character', () => {
    const { screen, run } = harness();
    expect(screen.hasData()).toBe(false);
    run(SnaCmd.W, WCC, ...SBA0, SPACE);
    expect(screen.hasData()).toBe(false);
    run(SnaCmd.W, WCC, ...SBA0, A);
    expect(screen.hasData()).toBe(true);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run packages/core/test/screenLost.test.ts`

Expected: a typecheck-free failure (vitest does not typecheck). The tests fail on `lost` staying
`[]`, `screen.hasData is not a function`, and so on.

- [ ] **Step 3: Implement in `screen.ts`**

Add the two fields after `mode3279 = true;` (about :193):

```ts
  /**
   * x3270's `trace_primed` (Common/ctlr.c:109): true for the length of ONE host write, set and
   * cleared by `execute` (ctlr.c:1419, :2187). While it holds, the first `setChar` that replaces a
   * non-blank character calls `onLoss` once and clears it (`ctlr_add`, :2741-2753).
   */
  primed = false;
  /**
   * Called just BEFORE the screen loses data, with the screen still as it was: the hook behind
   * `Session.onScreenLost`. Undefined means no one is listening.
   */
  onLoss: (() => void) | undefined = undefined;
```

Replace `setChar`'s body (keep its doc comment, and add the paragraph below to it):

```ts
   * WHILE `primed`, the first write that changes a cell holding a non-blank character (not NUL,
   * not space: x3270's `IsBlank`, ctlr.c:138) calls `onLoss` before the change and unprimes, as
   * `ctlr_add` does. A field attribute position holds 0x00 here, so writing over one records
   * nothing, which is x3270's too (its `oc` stays 0 there).
   */
  setChar(addr: number, ebcdic: number, ge = false): void {
    this.check(addr);
    const c = ebcdic & 0xff;
    const g = ge ? 1 : 0;
    if (this.primed) {
      const old = this.chars[addr]!;
      if (old !== 0x00 && old !== 0x40 && (old !== c || this.ges[addr] !== g)) {
        this.primed = false;
        this.onLoss?.();
      }
    }
    this.chars[addr] = c;
    this.attrs[addr] = NOT_ATTR;
    this.ges[addr] = g;
  }
```

Add `hasData` beside `isFormatted`:

```ts
  /** x3270's `ctlr_any_data` (Common/ctlr.c:2675-2686): any character that is not NUL or space. */
  hasData(): boolean {
    for (let i = 0; i < this.size; i++) {
      const c = this.chars[i]!;
      if (c !== 0x00 && c !== 0x40) return true;
    }
    return false;
  }
```

Before you write the citation for `ctlr_any_data`, check its line range in
`~/src/suite3270-4.5/Common/ctlr.c` and correct it.

Change `clear()` to take x3270's `can_snap`:

```ts
  /**
   * Erase/Write and the Clear key: everything goes, including attributes.
   *
   * `snap` is x3270's `ctlr_clear(can_snap)` (Common/ctlr.c:2693-2700): true for the clears that
   * record a screen with data (EW/EWA, the Clear key, EAU and Erase Input on an unformatted
   * screen), false (the default) for the ones that do not (BIND, UNBIND, a geometry change).
   */
  clear(snap = false): void {
    if (snap && this.hasData()) this.onLoss?.();
    this.chars.fill(0x00);
    // ...the rest of the body unchanged...
```

In `eraseAllUnprotected`, change `this.clear();` to `this.clear(true);`. This covers both the
EAU command and the Erase Input key (`keyboard.ts:530`); x3270 records for both on an unformatted
screen (`Common/ctlr.c:1347`, `Common/kybd.c:3110`). Say so in the method's comment.

- [ ] **Step 4: Implement in `execute.ts`**

1. In the `'EraseWrite'` and `'EraseWriteAlternate'` cases, change `screen.clear();` to
   `screen.clear(true);`.
2. Wrap the token loop (the `for (const token of record.tokens)` after the WCC lines) so the
   write is primed for its whole length and is never left primed by a throw:

```ts
  // x3270's trace_primed (Common/ctlr.c:1419, :2187): set for this write's data, AFTER the EW/EWA
  // clear above, so one Erase/Write records once for its clear and not again for its data.
  screen.primed = true;
  try {
    for (const token of record.tokens) {
      // ...existing loop body unchanged...
    }
  } finally {
    screen.primed = false;
  }
```

Only Write, EW and EWA reach that loop. NoOp, the Reads, EAU and WSF all `return` inside the
switch. Confirm this by reading the switch before you rely on it.

- [ ] **Step 5: Run the tests and see them pass, then run the whole gate**

Run: `npx vitest run packages/core/test/screenLost.test.ts`

Expected: 14 passed.

Then run the full gate. Nothing else should move: with `onLoss` undefined the hook is inert.

- [ ] **Step 6: Mutation checks, then commit**

Commit, then do each mutation in turn:
1. Delete `this.primed = false;` in `setChar`. Expect "records once" to fail with `['AB','AB']`
   or similar.
2. Drop `|| this.ges[addr] !== g`. No test catches this one. Add a test: `Order.GE` followed by
   the same byte over a plain character records once. The GE order is 0x08 followed by the byte;
   check `Order.GE` in `constants.ts`.
3. Make `clear(true)` in EW unconditional `onLoss`. Expect "not an empty one" to fail.
4. Remove the `finally`. Expect the "part-way" test to fail, once it is rewritten to use a write
   that actually throws.

On mutation 4: `parseRecord` errors happen before `execute`, so find a token `applyToken` throws
on, if one exists. If none does, delete that test and say why in the commit message. Do not keep
a test that cannot fail.

```bash
git add packages/core/src/screen.ts packages/core/src/stream/execute.ts packages/core/test/screenLost.test.ts
git commit -m "core: x3270's screen-trace priming on Screen and execute"
```

---

### Task 2: Core — `Session.onScreenLost` and the Clear key

**Files:**
- Modify: `packages/core/src/session.ts` (constructor after
  `this.keyboard = new Keyboard(...)` about :590; `sendAID`'s Clear branch :2392-2395; near
  `on`/`off` :732)
- Test: `packages/core/test/screenLost.test.ts` (append)

- [ ] **Step 1: Write the failing tests** (append to `screenLost.test.ts`)

Use `cut.test.ts`'s `FakeConnection`/`newSession`, copied in. The repo does not export test
helpers.

```ts
import { Session, type Connection, type SessionOptions } from '../src/session.js';
import { TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, AID } from '../src/constants.js';
import type { ScreenSnapshot } from '../src/screen.js';

// FakeConnection and newSession: copy from cut.test.ts verbatim.

async function connected() {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  const lost: ScreenSnapshot[] = [];
  const off = session.onScreenLost((snap) => { lost.push(snap); });
  return { session, conn, lost, off };
}
const firstBytes = (snap: ScreenSnapshot, n: number) => snap.cells.slice(0, n).map((c) => c.ebcdic);

describe('Session.onScreenLost', () => {
  it('hands each listener a snapshot of the screen BEFORE the change', async () => {
    const { conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, B, T.IAC, T.EOR);
    conn.host(SnaCmd.EW, WCC, B, T.IAC, T.EOR);
    expect(lost.map((s) => firstBytes(s, 2))).toEqual([[A, B]]);
  });

  it('the Clear key records a screen with data, and not an empty one', async () => {
    const { session, conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    session.sendAID(AID.CLEAR);
    session.sendAID(AID.CLEAR);
    expect(lost.map((s) => firstBytes(s, 1))).toEqual([[A]]);
  });

  it('a disconnect records nothing', async () => {
    const { session, conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    session.disconnect();
    expect(lost).toEqual([]);
  });

  it('the returned function unsubscribes', async () => {
    const { conn, lost, off } = await connected();
    off();
    conn.host(SnaCmd.EW, WCC, A, T.IAC, T.EOR);
    conn.host(SnaCmd.EW, WCC, B, T.IAC, T.EOR);
    expect(lost).toEqual([]);
  });

  it('typing over a field records nothing', async () => {
    const { session, conn, lost } = await connected();
    conn.host(SnaCmd.EW, WCC, Order.SF, 0x40, A, B, Order.IC, T.IAC, T.EOR);
    session.keyboard.type('X');
    expect(lost).toEqual([]);
  });
});
```

Before relying on them, check the names `session.keyboard.type`, `Order.IC` and the
`connect`/`negotiate` flow against `cut.test.ts` and `keyboard.ts`, and fix the test to the real
API. Also check whether the Clear key's AID record goes out only when the keyboard is unlocked:
`sendAID` may refuse while `waitingForHost`. If the second `sendAID(AID.CLEAR)` is refused, the
test still proves "not an empty one" only if the FIRST clear emptied the screen. Assert
`session.screen.hasData()` is false between the two calls so the test says which it proved.

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run packages/core/test/screenLost.test.ts`

Expected: `session.onScreenLost is not a function`.

- [ ] **Step 3: Implement**

Beside `listeners`, add:

```ts
  /** `onScreenLost`'s listeners. Their own set: `SessionEvent` listeners take no arguments. */
  private readonly lostListeners = new Set<(snap: ScreenSnapshot) => void>();
```

In the constructor, right after `this.keyboard = new Keyboard(...)`:

```ts
    // The screen is built once, above, and never replaced, so the hook is installed once.
    this.screen.onLoss = () => {
      if (this.lostListeners.size === 0) return;
      const snap = this.screen.snapshot();
      for (const fn of [...this.lostListeners]) fn(snap);
    };
```

Verify "never replaced": `grep -n "this.screen = " packages/core/src/session.ts` must show only
the two constructor assignments.

After `off`:

```ts
  /**
   * Call `fn` with a snapshot of the screen just before data on it is lost, by x3270's screen-trace
   * rule (Common/ctlr.c:1419, :2187, :2693-2700, :2741-2753): at most once per host write, before
   * it first replaces a non-blank character; and before a clear of a screen with data (Erase/Write,
   * Erase/Write Alternate, the Clear key, EAU or Erase Input on an unformatted screen). Never for
   * typing, a disconnect, BIND, UNBIND or a geometry change. Returns the unsubscribe.
   *
   * Replay runs the same `execute`, so a replayed trace emits as a live session would.
   */
  onScreenLost(fn: (snap: ScreenSnapshot) => void): () => void {
    this.lostListeners.add(fn);
    return () => { this.lostListeners.delete(fn); };
  }
```

Import `ScreenSnapshot` as a type if `session.ts` does not already.

In `sendAID`'s Clear branch, change `this.screen.clear();` to `this.screen.clear(true);`. Add a
comment citing `Common/kybd.c:2894`.

- [ ] **Step 4: Run, gate, mutate, commit**

1. Run the gate.
2. Mutate the Clear branch back to `clear()`: the Clear test must fail.
3. Mutate `onScreenLost` to ignore the unsubscribe: that test must fail.

```bash
git add packages/core/src/session.ts packages/core/test/screenLost.test.ts
git commit -m "core: Session.onScreenLost, and the Clear key records the screen it clears"
```

---

### Task 3: Frontend — the renderers

**Files:**
- Create: `packages/frontend/src/printScreen.ts`
- Modify: `packages/frontend/src/index.ts`
- Test: `packages/frontend/test/printScreen.test.ts`
- Create: `packages/fixtures/print/*.txt`, `*.html` (generated by the test, reviewed by hand)

These are pure functions over a `ScreenSnapshot`, through core's `resolve` (`render.ts:358`), so
color, mono, highlighting and the code page are decided in one place:
- **Hidden cells:** come out as spaces, which is the rule Copy uses (`canvas/src/selection.ts:158`
  `extractText`). `frontend` cannot import `canvas`, and the rule is one line, so it is restated
  here and cited, not shared.
- **Trailing blanks:** trimmed per row.
- **Rows:** every row is kept (x3270 keeps them too, `Common/fprint_screen.c:886-902`), so each
  screen in a trace file is the same height.
- **Caption:** text writes the caption, then a blank line (:327-328). HTML writes `<p>caption</p>`
  (:318-319).
- **`modi`:** italics for modified fields, HTML only (`fa_ital = mi && FA_IS_MODIFIED(fa)`).

- [ ] **Step 1: Write the failing tests**

```ts
// packages/frontend/test/printScreen.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Screen, Session, execute, parseRecord, SnaCmd, Order, type ScreenSnapshot } from '@tn3270/core';
import { screenToText, screenToHtml } from '../src/printScreen.js';
import { resolveScheme, schemeRgb } from '../src/palette.js';

function snapOf(...records: number[][]): ScreenSnapshot {
  const screen = new Screen();
  for (const r of records) execute(screen, parseRecord(Uint8Array.from(r)));
  return screen.snapshot();
}
const WCC = 0xc3;
/** cp037: A-F C1-C6, '<' 4C, '&' 50, '>' 6E, space 40. */
const hex = (rgb: readonly number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

describe('screenToText', () => {
  it('one line per row, trailing blanks trimmed, every row kept', () => {
    const t = screenToText(snapOf([SnaCmd.EW, WCC, 0xc1, 0xc2, 0x40, 0x40]));
    const lines = t.split('\n');
    expect(lines.length).toBe(24 + 1); // 24 rows and the final newline
    expect(lines[0]).toBe('AB');
    expect(lines[23]).toBe('');
  });

  it('a hidden field prints as spaces; a field attribute as a space', () => {
    // SF 0x4C = intensity 0x0C (non-display), graphic-encoded; then 'AB'. SF 0x40 then 'CD'.
    const t = screenToText(snapOf([SnaCmd.EW, WCC, Order.SF, 0x4c, 0xc1, 0xc2, Order.SF, 0x40, 0xc3, 0xc4]));
    expect(t.split('\n')[0]).toBe('     CD');
    expect(t).not.toContain('AB');
  });

  it('caption, then a blank line, then the screen; oia as the last line', () => {
    const t = screenToText(snapOf([SnaCmd.EW, WCC, 0xc1]), { caption: 'CAP', oia: '4A  OIA' });
    const lines = t.split('\n');
    expect(lines.slice(0, 3)).toEqual(['CAP', '', 'A']);
    expect(lines[lines.length - 2]).toBe('4A  OIA');
  });
});

describe('screenToHtml', () => {
  it('is a complete document with the text escaped', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0x4c, 0x50, 0x6e]));
    expect(h.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(h).toContain('&lt;&amp;&gt;');
    expect(h.trimEnd().endsWith('</html>')).toBe(true);
  });

  it('never contains a hidden field’s characters', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SF, 0x4c, 0xc1, 0xc2]));
    expect(h).not.toMatch(/AB/);
  });

  it('colors a run with the scheme’s RGB for its foreground', () => {
    // SFE (0x29), 1 pair: type 0x42 (foreground) = 0xF2 red; then 'AB'.
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, Order.SFE, 0x01, 0x42, 0xf2, 0xc1, 0xc2]));
    const red = hex(schemeRgb(resolveScheme(), 0xf2));
    expect(h).toMatch(new RegExp(`<span style="[^"]*color:${red}[^"]*">AB`));
  });

  it('modi puts a modified field in italics, and only with modi', () => {
    // SF 0x41: unprotected, MDT on (graphic-encoded 0x01).
    const snap = snapOf([SnaCmd.EW, 0xc2 /* WCC without reset-MDT */, Order.SF, 0xc1, 0xc1, 0xc2]);
    expect(screenToHtml(snap, { modifiedItalic: true })).toContain('font-style:italic');
    expect(screenToHtml(snap)).not.toContain('font-style:italic');
  });

  it('a caption is the title and a heading', () => {
    const h = screenToHtml(snapOf([SnaCmd.EW, WCC, 0xc1]), { caption: 'A<B' });
    expect(h).toContain('<title>A&lt;B</title>');
    expect(h).toContain('<p>A&lt;B</p>');
  });
});

/**
 * Goldens: every fixture trace, replayed, rendered both ways. Regenerate with
 * `TN3270_UPDATE_PRINT_GOLDENS=1 npx vitest run packages/frontend/test/printScreen.test.ts`
 * and REVIEW THE DIFF: a golden written by the code under test proves only that it did not change.
 */
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'fixtures');
const traces = readdirSync(join(fixtures, 'traces')).filter((f) => f.endsWith('.trace'));
const printDir = join(fixtures, 'print');
describe('print goldens', () => {
  it.each(traces)('%s', (name) => {
    const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
    session.replay(readFileSync(join(fixtures, 'traces', name), 'utf8'));
    const snap = session.screen.snapshot();
    const base = name.replace(/\.trace$/, '');
    for (const [ext, body] of [['txt', screenToText(snap)], ['html', screenToHtml(snap)]] as const) {
      const file = join(printDir, `${base}.${ext}`);
      if (process.env['TN3270_UPDATE_PRINT_GOLDENS'] === '1') {
        mkdirSync(printDir, { recursive: true });
        writeFileSync(file, body);
      }
      expect(existsSync(file), `${file} missing; see the regenerate note`).toBe(true);
      expect(body).toBe(readFileSync(file, 'utf8'));
    }
  });
});
```

Check every byte against the manual and the parser before trusting the tests:
- `Order.SFE` and its pair format (`stream/parse.ts`).
- Whether the SF attribute byte needs graphic encoding to parse as intended. The parser keeps the
  raw byte; the intensity bits are 0x0C, and 0x4C has them.
- The SFE color type 0x42.

The golden test needs a check that the goldens are not vacuous: `mvs-tk5-tso-ispf.html` must
contain at least two different `color:` values. Add that assertion.

- [ ] **Step 2: Run and see them fail** (module not found)

- [ ] **Step 3: Implement**

```ts
// packages/frontend/src/printScreen.ts
/**
 * The screen as text or HTML, for Print Screen, Save Screen Contents and the CLI's PrintText and
 * ScreenTrace: one rendering, so the page, the file and the CLI cannot disagree.
 *
 * x3270's renderer is `Common/fprint_screen.c`. Kept from it: every row is printed (:886-902); a
 * hidden field, a NUL and a field attribute print as spaces; a caption is the first line and a
 * blank (text, :327-328) or a `<p>` (HTML, :318-319); `modi` italicizes modified fields in HTML
 * only. Ours rather than its: trailing blanks are trimmed per row (Copy's rule,
 * `canvas/src/selection.ts` `extractText`, restated here because frontend cannot import canvas),
 * and HTML colors come from our palette, not its named-color table.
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

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const css = (scheme: Scheme, code: number): string =>
  `#${schemeRgb(scheme, code).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** The document's start, up to and including `<body>`. */
export function htmlHead(title: string, scheme: Scheme = resolveScheme()): string {
  const bg = css(scheme, 0xf0);
  return '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n'
    + `<title>${escapeHtml(title)}</title>\n`
    + `<style>body{background:${bg};margin:1em}pre{font-family:monospace;margin:0 0 1em 0}`
    + `p{color:${css(scheme, 0xf7)};font-family:sans-serif}</style>\n</head>\n<body>\n`;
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
```

Blink is not drawn, because a printed page cannot blink. Say so in the module comment.

Export from `index.ts`:

```ts
// Print Screen, Save Screen Contents, PrintText and ScreenTrace's rendering (15e piece A).
export { screenToText, screenToHtml, htmlHead, htmlScreen, HTML_FOOT, escapeHtml } from './printScreen.js';
export type { PrintOptions } from './printScreen.js';
```

- [ ] **Step 4: Generate the goldens and review them**

Run: `TN3270_UPDATE_PRINT_GOLDENS=1 npx vitest run packages/frontend/test/printScreen.test.ts`, then
`npx vitest run packages/frontend/test/printScreen.test.ts`.

Expected: all pass.

**Review by hand:**
1. Each `.txt` against `packages/fixtures/screens/<name>.txt`. The bodies must match those goldens'
   rows with trailing blanks trimmed. Check this with a short `diff` after stripping their
   `|`/`+` frame.
2. Open `mvs-tk5-tso-ispf.html` in a browser, or render it to PNG with the Electron toolchain.
   Compare it with `packages/gui/test/golden` for the same trace: same colors, same text.
3. Confirm `synthetic-hidden-field.txt` does not contain the hidden text. Find that text in the
   trace's header comment.

- [ ] **Step 5: Gate, mutate, commit**

Mutations:
- Drop the `c.hidden ?` check in `shown`: the hidden tests must fail.
- Swap `escapeHtml`'s `&` replacement to run last: the escaping test must fail.

```bash
git add packages/frontend/src/printScreen.ts packages/frontend/src/index.ts packages/frontend/test/printScreen.test.ts packages/fixtures/print
git commit -m "frontend: the screen as text and HTML, with goldens per fixture"
```

---

### Task 4: Frontend — `ScreenTraceWriter`

**Files:**
- Create: `packages/frontend/src/screenTrace.ts`
- Modify: `packages/frontend/src/index.ts`
- Test: `packages/frontend/test/screenTrace.test.ts`

**Separators:**
- **Text:** before every screen but the first, a row of `=` as wide as the screen and a newline
  (`Common/fprint_screen.c:518-531`). For a printer target, a form feed instead (:519-523,
  `FPS_FF_SEP`).
- **HTML:** one document, with `htmlHead` at the start, one `htmlScreen` per screen, and
  `HTML_FOOT` at `stop()`.

**`stop()`** records the current screen if it has data (`Common/screentrace.c:571-573`).

**Errors:** a sink failure stops the writer and reports the reason once.

- [ ] **Step 1: Write the failing tests**

```ts
// packages/frontend/test/screenTrace.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session, SnaCmd, type ScreenSnapshot } from '@tn3270/core';
import { ScreenTraceWriter, type TraceSink, type ScreenLostSource } from '../src/screenTrace.js';
import { screenToText } from '../src/printScreen.js';

/** A sink that keeps what it was given; `failAt` makes the Nth write throw. */
function memorySink(failAt?: number) {
  const parts: string[] = [];
  let closed = 0;
  const sink: TraceSink = {
    write: (s) => { if (failAt !== undefined && parts.length + 1 === failAt) throw new Error('disk full'); parts.push(s); },
    close: async () => { closed++; },
  };
  return { sink, text: () => parts.join(''), closed: () => closed };
}

/** A source driven by hand: `lose(snap)` is a screenLost; `current` is what stop() reads. */
function handSource(current: ScreenSnapshot, hasData = true) {
  const fns = new Set<(s: ScreenSnapshot) => void>();
  const source: ScreenLostSource = {
    onScreenLost: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    screen: { snapshot: () => current, hasData: () => hasData },
  };
  return { source, lose: (s: ScreenSnapshot) => { for (const f of [...fns]) f(s); }, listeners: () => fns.size };
}
```

Build two snapshots `s1`/`s2` with `Screen` + `execute` as in Task 3: an EW with `A`, then one
with `B`. Then write these tests:

1. **text, two losses then stop:** the output equals
   `screenToText(s1) + '='.repeat(80) + '\n' + screenToText(s2) + '='.repeat(80) + '\n' + screenToText(cur)`;
   `closed() === 1`; `listeners() === 0`.
2. **stop() with an empty screen** (`hasData` false) writes no final screen.
3. **formfeed separator:** `screenToText(s1) + '\f' + screenToText(s2)`.
4. **html:**
   - It starts with `<!DOCTYPE html>` and ends with `</html>\n`.
   - It holds exactly 3 `<pre>` blocks after two losses and a stop.
   - It holds exactly one `<!DOCTYPE`.
5. **a write that throws:** the writer stops listening, `onError` is called once with
   `'disk full'`, `error === 'disk full'`, later losses write nothing, and `stop()` still closes
   the sink once.
6. **stop() twice:** closes once, records once.
7. **over a real recording:**
   - Replay `vm370-logon-logoff.trace` into a fresh `Session` with a writer attached, using a
     memory sink, then `stop()`.
   - Split the text on the `=` rule lines.
   - Pin the number of screens. Pin each screen's first non-blank line, in order.
   - **Measure, don't guess:** run once, print the list, and check it against the trace by eye.
     Read the trace's records in order; each EW should start a new screen, with CP's
     `VM/370 ONLINE` logo first and the CMS `Ready;` screens after.
   - Then write the pinned values into the test. Put a comment above them saying they were
     measured and checked by hand on which date.

```ts
// sketch of 7
const here = dirname(fileURLToPath(import.meta.url));
const trace = readFileSync(join(here, '..', '..', 'fixtures', 'traces', 'vm370-logon-logoff.trace'), 'utf8');
const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
const m = memorySink();
const w = new ScreenTraceWriter(session, { format: 'text', sink: m.sink, separator: 'rule' });
session.replay(trace);
await w.stop();
const screens = m.text().split(/^={80}\n/m);
```

- [ ] **Step 2: Run and see them fail** (module not found)

- [ ] **Step 3: Implement**

```ts
// packages/frontend/src/screenTrace.ts
/**
 * Continuous screen saving: x3270's screen trace (Common/screentrace.c), over `Session.onScreenLost`.
 * Writes each screen as it is about to be lost, separated as x3270 separates them, and on `stop()`
 * records the screen then showing if it has data (screentrace.c:571-573), finishes an HTML
 * document, and closes the sink. A sink failure stops it and is reported once.
 */
import type { ScreenSnapshot } from '@tn3270/core';
import { htmlHead, htmlScreen, HTML_FOOT, screenToText, type PrintOptions } from './printScreen.js';

/** Where the screens go: a file or a command's stdin, supplied by the front end. */
export interface TraceSink {
  /** Throws if the bytes cannot be written. */
  write(text: string): void;
  /** Rejects if the file or the command failed (a command's non-zero exit). */
  close(): Promise<void>;
}

/** The Node half, injected so `frontend` stays free of `node:fs` (`@tn3270/node-files` has it). */
export interface PrintIo {
  /** Create or truncate (`append` false) or append to a file. Throws if it cannot be opened. */
  openFile(path: string, append: boolean): TraceSink;
  /** `sh -c command` with the text on its stdin; `close()` rejects on a non-zero exit. */
  openCommand(command: string): TraceSink;
  exists(path: string): boolean;
  /** For x3270's default trace file name, `/tmp/x3scr.PID.txt`. */
  readonly tmpdir: string;
  readonly pid: number;
}

/** What the writer needs of a session. `Session` satisfies it. */
export interface ScreenLostSource {
  onScreenLost(fn: (snap: ScreenSnapshot) => void): () => void;
  readonly screen: { snapshot(): ScreenSnapshot; hasData(): boolean };
}

export interface ScreenTraceOptions {
  readonly format: 'text' | 'html';
  readonly sink: TraceSink;
  /** `rule`: a row of `=` (a file). `formfeed`: `\f` (a printer). Text only. */
  readonly separator: 'rule' | 'formfeed';
  /** Scheme and highlightBold for HTML; caption and oia are not used in a trace. */
  readonly print?: PrintOptions;
  readonly onError?: (reason: string) => void;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class ScreenTraceWriter {
  private screens = 0;
  private failed: string | undefined;
  private stopped = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly source: ScreenLostSource, private readonly opts: ScreenTraceOptions) {
    this.unsubscribe = source.onScreenLost((snap) => { this.record(snap); });
    if (opts.format === 'html') this.write(htmlHead('Screen trace', opts.print?.scheme));
  }

  /** Screens written so far. */
  get count(): number { return this.screens; }
  /** Why it stopped by itself, if it did. */
  get error(): string | undefined { return this.failed; }

  private write(text: string): void {
    if (this.failed !== undefined) return;
    try {
      this.opts.sink.write(text);
    } catch (e) {
      this.fail(reasonOf(e));
    }
  }

  private fail(reason: string): void {
    if (this.failed !== undefined) return;
    this.failed = reason;
    this.unsubscribe();
    this.opts.onError?.(reason);
  }

  private record(snap: ScreenSnapshot): void {
    if (this.stopped || this.failed !== undefined) return;
    const print = { ...this.opts.print, caption: undefined, oia: undefined };
    if (this.opts.format === 'html') {
      this.write(htmlScreen(snap, print));
    } else {
      if (this.screens > 0) this.write(this.opts.separator === 'formfeed' ? '\f' : `${'='.repeat(snap.cols)}\n`);
      this.write(screenToText(snap, print));
    }
    if (this.failed === undefined) this.screens++;
  }

  /**
   * Record the current screen if it has data, finish, close. Idempotent. Everything up to the
   * sink's `close()` runs synchronously, so a caller that cannot await (Electron's `before-quit`)
   * still gets the last screen written.
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    if (this.failed === undefined && this.source.screen.hasData()) this.record(this.source.screen.snapshot());
    this.stopped = true;
    this.unsubscribe();
    if (this.opts.format === 'html') this.write(HTML_FOOT);
    try {
      await this.opts.sink.close();
    } catch (e) {
      this.fail(reasonOf(e));
    }
  }
}
```

**Type checks:**
- `{ ...this.opts.print, caption: undefined, oia: undefined }` may not compile under
  `exactOptionalPropertyTypes`. If not, build it without those keys:
  `const { caption: _c, oia: _o, ...print } = this.opts.print ?? {};`.
- `htmlHead(title, undefined)` needs `htmlHead`'s second parameter typed `scheme?: Scheme`. A
  default parameter value already allows `undefined`; confirm this with `npm run typecheck`.

Export from `index.ts`:

```ts
export { ScreenTraceWriter } from './screenTrace.js';
export type { TraceSink, PrintIo, ScreenLostSource, ScreenTraceOptions } from './screenTrace.js';
```

- [ ] **Step 4: Gate, mutate, commit**

Mutations:
- Remove `if (this.screens > 0)`: test 1 must fail.
- Remove `this.unsubscribe()` from `fail`: test 5 must fail. Its later-loss check catches this.
- Remove the final `record` in `stop`: tests 1 and 7 must fail.

```bash
git add packages/frontend/src/screenTrace.ts packages/frontend/src/index.ts packages/frontend/test/screenTrace.test.ts
git commit -m "frontend: ScreenTraceWriter, x3270's screen trace over onScreenLost"
```

---

### Task 5: node-files — `nodePrintIo`

**Files:**
- Create: `packages/node-files/src/print.ts`
- Modify: `packages/node-files/src/index.ts`
- Test: `packages/node-files/test/print.test.ts`

- [ ] **Step 1: Write the failing tests**

Use a temp directory from `mkdtempSync(join(tmpdir(), 'tn3270-print-'))`, removed in `afterEach`.
Write these tests:
1. `openFile(p, false)` truncates: write `x`, then a second open, write `y`, close; the file is
   `y`.
2. `openFile(p, true)` appends: `xy`.
3. `openFile` on a missing directory throws, and the message contains `ENOENT`.
4. `openCommand(`cat > ${q(out)}`)`: write `a`, write `b`, `await close()`; `out` is `ab`.
   `q` single-quotes for `sh`.
5. `openCommand('exit 3')`: `close()` rejects with a message containing `exited 3`.
6. `openCommand('echo oops >&2; exit 1')`: the message contains `oops`.
7. `openCommand('true')` with a write of 1 MB: `close()` resolves, because an EPIPE from a
   command that exited 0 is not a failure. Write in 64 KB chunks.
8. The command's stdout does NOT reach this process's stdout. Spy on `process.stdout.write`
   around `openCommand('echo leaked')` and check it never sees `leaked`.

- [ ] **Step 2: Run and see them fail**

- [ ] **Step 3: Implement**

```ts
// packages/node-files/src/print.ts
/**
 * `PrintIo` over `node:fs` and `sh -c`, for the CLI's PrintText/ScreenTrace and the GUI's Save
 * Screen Contents. Here, not in `frontend`, for `nodeTransferFiles`' reason (index.ts): no
 * `node:` import may reach a browser bundle.
 *
 * THE COMMAND'S STDOUT IS DISCARDED, where s3270's popen lets it inherit: the CLI's stdout IS the
 * s3270 reply stream, and a print command that echoes would corrupt it. Its stderr is kept for
 * the failure message.
 */
import { openSync, writeSync, closeSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import type { PrintIo, TraceSink } from '@tn3270/frontend';

function fileSink(path: string, append: boolean): TraceSink {
  const fd = openSync(path, append ? 'a' : 'w');
  let open = true;
  return {
    write: (text) => { writeSync(fd, text); },
    close: async () => { if (open) { open = false; closeSync(fd); } },
  };
}

function commandSink(command: string): TraceSink {
  const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d: string) => { stderr += d; });
  // A command that exits without reading its stdin raises EPIPE here; its exit status decides.
  child.stdin.on('error', () => { /* judged by the exit status */ });
  const exited = new Promise<void>((resolve, reject) => {
    child.on('error', (e) => { reject(new Error(`cannot run ${command}: ${e.message}`)); });
    child.on('close', (code, signal) => {
      if (code === 0) { resolve(); return; }
      const why = stderr.trim();
      reject(new Error(`${command} exited ${code ?? signal}${why === '' ? '' : `: ${why}`}`));
    });
  });
  exited.catch(() => { /* reported by close() */ });
  return {
    write: (text) => { if (child.stdin.writable) child.stdin.write(text); },
    close: async () => { child.stdin.end(); await exited; },
  };
}

export const nodePrintIo: PrintIo = {
  openFile: fileSink,
  openCommand: commandSink,
  exists: (path) => existsSync(path),
  tmpdir: tmpdir(),
  pid: process.pid,
};
```

`tmpdir()` and not `/tmp`: x3270 uses its trace directory, default `/tmp`. `os.tmpdir()` is
`/tmp` on Linux unless `TMPDIR` says otherwise, which is the better answer on macOS. Say so in
the comment.

Add to `index.ts`: `export { nodePrintIo } from './print.js';`

- [ ] **Step 4: Gate, mutate, commit**

Mutation: change `'ignore'` to `'inherit'`; test 8 must fail.

```bash
git add packages/node-files/src/print.ts packages/node-files/src/index.ts packages/node-files/test/print.test.ts
git commit -m "node-files: nodePrintIo, file and sh -c sinks for printing"
```

---

### Task 6: CLI — the two parsers

**Files:**
- Create: `packages/cli/src/print.ts`
- Test: `packages/cli/test/print.test.ts`

These port s3270's parsers: `Common/print_screen.c:255-391` (PrintText) and
`Common/screentrace.c:651-694`, :725-850 (ScreenTrace). The spec's CLI section is the contract;
read it, and the two C functions, before writing a line.

- [ ] **Step 1: Write the failing tests** (table-driven; each row is input args → result or error)

```ts
import { describe, it, expect } from 'vitest';
import { parsePrintText, parseScreenTrace, expandCaption } from '../src/print.js';

const opts = { modifiedItalic: false, oia: false };
describe('parsePrintText', () => {
  it.each([
    [[], { mode: 'command', command: 'lpr', format: 'text', options: opts }],
    [['string'], { mode: 'string', format: 'text', options: opts }],
    [['html', 'string'], { mode: 'string', format: 'html', options: opts }],
    [['file', 'x.txt'], { mode: 'file', name: 'x.txt', append: true, format: 'text', options: opts }],
    [['replace', 'file', 'x.txt'], { mode: 'file', name: 'x.txt', append: false, format: 'text', options: opts }],
    [['file', 'x.HTML'], { mode: 'file', name: 'x.HTML', append: true, format: 'html', options: opts }],
    [['file', 'x.htm'], { mode: 'file', name: 'x.htm', append: true, format: 'html', options: opts }],
    [['command', 'file'], { mode: 'command', command: 'file', format: 'text', options: opts }],
    [['lp -d x'], { mode: 'command', command: 'lp -d x', format: 'text', options: opts }],
    [['@lpr'], { mode: 'command', command: 'lpr', format: 'text', options: opts }],
    [['modi', 'oia', 'caption', 'Hi %T%', 'string'],
      { mode: 'string', format: 'text', options: { modifiedItalic: true, oia: true, caption: 'Hi %T%' } }],
    [['secure', 'string'], { mode: 'string', format: 'text', options: opts }],
    [['STRING'], { mode: 'string', format: 'text', options: opts }],
  ])('%j', (args, want) => { expect(parsePrintText(args)).toEqual(want); });

  it.each([
    [['file', 'string'], "PrintText(): contradictory option 'file'"],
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
    [['nodialog'], 'PrintText(): nodialog is for Windows only'],
  ])('%j refused', (args, msg) => { expect(() => parsePrintText(args)).toThrow(msg); });
});
```

The `['string', 'file', 'x']` row needs care. s3270 checks `mode != PM_NONE` when it reaches
`file`, so it reports `'file'`. Confirm every refusal row against the C before you trust it: the
order of checks decides which message wins.

```ts
describe('parseScreenTrace', () => {
  it.each([
    [[], { kind: 'show' }],
    [['info'], { kind: 'on', target: 'file', format: 'text', name: undefined }],
    [['on'], { kind: 'on', target: 'file', format: 'text', name: undefined }],
    [['off'], { kind: 'off' }],
    [['on', 'x.html'], { kind: 'on', target: 'file', format: 'html', name: 'x.html' }],
    [['on', 'file', 'x', 'html'], 'Syntax error' /* 'x' is not last */],
    [['on', 'file', 'html', 'x'], { kind: 'on', target: 'file', format: 'html', name: 'x' }],
    [['x.txt'], { kind: 'on', target: 'file', format: 'text', name: 'x.txt' }],
    [['on', 'printer'], { kind: 'on', target: 'printer', format: 'text', name: undefined }],
    [['printer', 'lp -d x'], { kind: 'on', target: 'printer', format: 'text', name: 'lp -d x' }],
  ])('%j', (args, want) => {
    if (typeof want === 'string') expect(() => parseScreenTrace(args)).toThrow(`ScreenTrace(): ${want}`);
    else expect(parseScreenTrace(args)).toEqual(want);
  });

  it.each([
    [['on', 'off'], 'ScreenTrace(): Keyword conflict (on, off)'],
    [['file', 'printer'], 'ScreenTrace(): Keyword conflict (file, printer)'],
    [['text', 'html'], 'ScreenTrace(): Keyword conflict (text, html)'],
    [['bogus', 'x'], 'ScreenTrace(): Syntax error'],
    [['rtf'], 'ScreenTrace(): RTF is not supported; use html'],
    [['gdi'], 'ScreenTrace(): gdi is for Windows only'],
    [['wordpad'], 'ScreenTrace(): wordpad is for Windows only'],
  ])('%j refused', (args, msg) => { expect(() => parseScreenTrace(args)).toThrow(msg); });
});
```

**The conflict message uses `stk_name(bad_match)`:** the FIRST keyword in table order present in
the conflicting mask, then the new keyword. Derive each expected message from that rule and the
table, not from intuition. For example, `['text', 'html']` conflicts on `STK_TYPES`, and
`stk_name` of `STK_TEXT` is `text`.

```ts
describe('expandCaption', () => {
  it('replaces the first %T% with local time as x3270 does (fprint_screen.c:232-246)', () => {
    const t = new Date(2026, 11, 30, 9, 5, 7).getTime();
    expect(expandCaption('a %T% b %T%', t)).toBe('a 2026-12-30 09:05:07 b %T%');
  });
});
```

- [ ] **Step 2: Run and see them fail**

- [ ] **Step 3: Implement `packages/cli/src/print.ts`**

```ts
/**
 * s3270's PrintText() and ScreenTrace() argument grammars, ported. PrintText:
 * Common/print_screen.c:255-391. ScreenTrace: the `stk` table and loop, Common/screentrace.c:651-694
 * and :725-850. Both minus RTF, which is refused by name (the spec, decision 3), and minus the
 * Windows-only keywords, refused with ScreenTrace's own "is for Windows only".
 */

export type PrintFormat = 'text' | 'html';
export interface PrintTextOptions {
  readonly caption?: string;
  readonly modifiedItalic: boolean;
  readonly oia: boolean;
}
export type PrintTextRequest =
  | { readonly mode: 'string'; readonly format: PrintFormat; readonly options: PrintTextOptions }
  | { readonly mode: 'file'; readonly name: string; readonly append: boolean; readonly format: PrintFormat; readonly options: PrintTextOptions }
  | { readonly mode: 'command'; readonly command: string; readonly format: PrintFormat; readonly options: PrintTextOptions };

const WINDOWS_ONLY = new Set(['gdi', 'dialog', 'nodialog', 'wordpad']);
const RTF = 'RTF is not supported; use html';

/** A name's type by suffix, x3270's rule (print_screen.c:414-423). */
function typeOfName(name: string): PrintFormat | 'rtf' | undefined {
  const n = name.toLowerCase();
  if (n.endsWith('.html') || n.endsWith('.htm')) return 'html';
  if (n.endsWith('.rtf')) return 'rtf';
  return undefined;
}

export function parsePrintText(args: readonly string[]): PrintTextRequest {
  const err = (m: string) => new Error(`PrintText(): ${m}`);
  let mode: 'file' | 'command' | 'string' | undefined;
  let format: PrintFormat | undefined;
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
      if (format !== undefined) throw err(`contradictory option '${args[i]}'`);
      format = 'html';
    } else if (a === 'rtf') {
      throw err(RTF);
    } else if (a === 'replace') {
      replace = true; fileOptions = true;
    } else if (a === 'append') {
      replace = false; fileOptions = true;
    } else if (WINDOWS_ONLY.has(a)) {
      throw err(`${args[i]} is for Windows only`);
    } else if (a === 'secure') {
      // Accepted: it gates x3270's GUI dialog, which this client does not have.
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
  mode ??= 'command';
  if (fileOptions && mode !== 'file') throw err('file-related option(s) given when not printing to file');
  let name: string | undefined;
  const left = args.length - i;
  if (left === 1) {
    if (mode === 'string') throw err("extra argument with 'string'");
    name = args[i]!;
  } else if (left > 1) {
    throw err('extra arguments');
  } else if (mode === 'command') {
    name = 'lpr';
  }
  if (mode === 'file' && format === undefined && name !== undefined) {
    const t = typeOfName(name);
    if (t === 'rtf') throw err(RTF);
    format = t;
  }
  format ??= 'text';
  if (name?.startsWith('@') === true) name = name.slice(1);
  const options: PrintTextOptions = { modifiedItalic, oia, ...(caption !== undefined ? { caption } : {}) };
  if (mode === 'string') return { mode, format, options };
  if (mode === 'file') {
    if (name === undefined || name === '') throw err('missing filename');
    return { mode, name, append: !replace, format, options };
  }
  return { mode, command: name!, format, options };
}
```

**Two things to check against the C:**
1. s3270's "missing filename" happens after the `@` strip and the type inference. A name of
   just `@` therefore reaches it as empty. Keep that order.
2. The `options` object's key order must match the test's `toEqual`, which ignores key order
   anyway.

**ScreenTrace.** Port the `stk` table: masks, mutexes, and table order (on, off, info, file,
printer, text, html, rtf, gdi, dialog, nodialog, wordpad, name). Port the loop line for line:
for each argument, find the first entry whose keyword matches case-insensitively, or, for the
LAST argument only, the name entry. Then:
- the conflict check (`Keyword conflict (${stkName(kwMask & entry.mutex)}, ${entry.keyword})`);
- for Windows-only entries, `${keyword} is for Windows only`;
- for rtf, the RTF refusal;
- no match: `Syntax error`.

Then sort the mask out as :794-833 do. The result:

```ts
export type ScreenTraceRequest =
  | { readonly kind: 'show' }
  | { readonly kind: 'off' }
  | { readonly kind: 'on'; readonly target: 'file' | 'printer'; readonly format: PrintFormat; readonly name: string | undefined };
```

- `[]` gives `show`; `off` in the mask gives `off`.
- `printer` gives `{ target: 'printer', format: 'text' }`.
- Otherwise it is a file: the format comes from text or html, else the name's suffix (`.rtf`
  refused), else text.
- `stkName` for the conflict message: the first entry in table order whose mask is in the given
  bits. For the name entry, x3270 prints `(name)`.

```ts
/** x3270's caption timestamp (Common/fprint_screen.c:232-246): the FIRST %T% only, local time. */
export function expandCaption(caption: string, nowMs: number): string {
  const at = caption.indexOf('%T%');
  if (at < 0) return caption;
  const d = new Date(nowMs);
  const p = (n: number) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return caption.slice(0, at) + ts + caption.slice(at + 3);
}
```

- [ ] **Step 4: Gate, mutate, commit**

Mutations:
- Make `append` default to false: the `file` rows fail.
- Remove the last-argument condition on the name entry: `['bogus', 'x']` stops failing.

```bash
git add packages/cli/src/print.ts packages/cli/test/print.test.ts
git commit -m "cli: s3270's PrintText and ScreenTrace grammars, minus RTF"
```

---

### Task 7: CLI — the actions, and `main.ts`

**Files:**
- Modify: `packages/cli/src/commands.ts` (`COMMAND_NAMES`: add `'PrintText', 'ScreenTrace'`)
- Modify: `packages/cli/src/runner.ts` (`RunnerOptions.print`, state, two `case`s, `close()`)
- Modify: `packages/cli/src/main.ts` (pass `print: nodePrintIo`; `await runner.close()` after
  the loop)
- Test: `packages/cli/test/printRunner.test.ts`

The table comment in `commands.ts` says it: a name must be in BOTH `COMMAND_NAMES` and
`dispatch`.

- [ ] **Step 1: Write the failing tests**

Build the runner the way existing runner tests do. Find one with
`grep -ln "new Runner(" packages/cli/test` and copy its session setup: a replayed or fake-host
session with a screen showing `AB`. Inject a fake `PrintIo`:

```ts
function fakeIo(existing: string[] = []) {
  const files = new Map<string, string>();
  const commands: { command: string; text: string; exit: number }[] = [];
  let nextExit = 0;
  const io: PrintIo = {
    openFile: (path, append) => {
      if (path.startsWith('/nope/')) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
      if (!append) files.set(path, '');
      return { write: (s) => { files.set(path, (files.get(path) ?? '') + s); }, close: async () => {} };
    },
    openCommand: (command) => {
      const rec = { command, text: '', exit: nextExit };
      commands.push(rec);
      return {
        write: (s) => { rec.text += s; },
        close: async () => { if (rec.exit !== 0) throw new Error(`${command} exited ${rec.exit}`); },
      };
    },
    exists: (p) => files.has(p) || existing.includes(p),
    tmpdir: '/tmp', pid: 4242,
  };
  return { io, files, commands, failNext: (code: number) => { nextExit = code; } };
}
```

The cases, each through `runner.run(line)`, asserting the reply's `data:` lines and its last
line (`ok` or `error`):
1. `PrintText(string)`: the data lines are `screenToText(snap)`'s lines, and the reply is `ok`.
2. `PrintText(html,string)`: the first data line is `data: <!DOCTYPE html>`.
3. `PrintText(file,/x/a.txt)`, twice: the file holds the text twice (append is the default).
   `PrintText(replace,file,/x/a.txt)` then holds it once.
4. `PrintText()`: one command, `lpr`, given the text.
5. `PrintText(command,"cat > /dev/null")` with `failNext(2)`: `error`, and the message names
   `exited 2`.
6. `PrintText(file,/nope/a)`: `error`, `PrintText(): /nope/a: ENOENT...`.
7. `PrintText(caption,"at %T%",string)` with `clock: () => new Date(2026,11,30,9,5,7).getTime()`:
   the first data line is `data: at 2026-12-30 09:05:07`.
8. `PrintText(oia,string)`: the last data line is the session's `oia.toText()`.
9. `ScreenTrace()`: `data: Screen tracing is disabled.`
10. `ScreenTrace(on,/x/t.txt)`:
    - The reply is `data: Screen tracing is enabled, file: /x/t.txt.`
    - Make the host overwrite the screen, then send `ScreenTrace(off)`. The reply is
      `data: Screen tracing complete. Trace file is /x/t.txt.`
    - The file holds two screens with a `=` rule: the lost one and the one at `off`.
11. `ScreenTrace(on)`: the file is `/tmp/x3scr.4242.txt`. With that name already existing, it is
    `/tmp/x3scr.4242-1.txt`.
12. `ScreenTrace(on,printer)`: a command `lpr`. Screens are separated by `\f`. At off:
    `Screen tracing to printer complete.`
13. `ScreenTrace(on,x)` twice: the second is `error`,
    `ScreenTrace(): Screen tracing is already enabled.`
14. `ScreenTrace(off)` while off: `error`, `Screen tracing is already disabled.`
15. `ScreenTrace(on,printer)` with `failNext(1)`, then `off`: `error` naming `exited 1`.
16. `runner.close()` with a trace on: the file gets its final screen.
17. **No PrintIo:** `new Runner(session, {})` and `PrintText()`: `error`, with a message saying
    printing needs the file system. Mirror the wording of `Transfer()`'s no-`files` error. Find
    it in `runner.ts` and keep the two parallel.

How the host overwrites the screen in case 10 depends on the session setup you copied. A fake
connection's `host(SnaCmd.EW, ...)` is the direct route.

- [ ] **Step 2: Run and see them fail**

Expected: `unknown command: PrintText`.

- [ ] **Step 3: Implement**

In `RunnerOptions`:

```ts
  /**
   * The file system and `sh -c`, for `PrintText()` and `ScreenTrace()`. Absent by default, for the
   * reason `files` is: runner.ts imports no `node:` module. main.ts supplies `nodePrintIo`.
   */
  print?: PrintIo;
```

Store it in the constructor beside `files`. Then add the state and helpers:

```ts
  /** The running ScreenTrace, if any. */
  private trace: { writer: ScreenTraceWriter; target: 'file' | 'printer'; name: string } | undefined;
  /** Why the last trace stopped by itself; said once, by the next ScreenTrace() reply. */
  private traceStopped: string | undefined;

  private printIo(action: string): PrintIo {
    if (this.print === undefined) throw new Error(`${action}(): ... `); // mirror Transfer()'s wording
    return this.print;
  }

  private printOptions(o: PrintTextOptions): PrintOptions {
    return {
      ...(o.caption !== undefined ? { caption: expandCaption(o.caption, this.clock()) } : {}),
      ...(o.oia ? { oia: this.session.oia.toText() } : {}),
      ...(o.modifiedItalic ? { modifiedItalic: true } : {}),
    };
  }

  private traceStatus(): string {
    if (this.trace !== undefined) {
      return `Screen tracing is enabled, ${this.trace.target === 'file' ? 'file' : 'with print command'}: ${this.trace.name}.`;
    }
    const why = this.traceStopped;
    this.traceStopped = undefined;
    return why === undefined ? 'Screen tracing is disabled.' : `Screen tracing is disabled (it stopped: ${why}).`;
  }

  private defaultTraceName(io: PrintIo, format: PrintFormat): string {
    const ext = format === 'html' ? 'html' : 'txt';
    let name = `${io.tmpdir}/x3scr.${io.pid}.${ext}`;
    for (let n = 1; io.exists(name); n++) name = `${io.tmpdir}/x3scr.${io.pid}-${n}.${ext}`;
    return name;
  }

  /** Stop a running trace as ScreenTrace(off) does. main.ts calls this at Quit and end of input. */
  async close(): Promise<void> {
    const t = this.trace;
    this.trace = undefined;
    if (t !== undefined) await t.writer.stop();
  }
```

Check whether `this.clock` returns ms since the epoch in production. The test used `() => 0`;
read the constructor. If it returns something else, use `Date.now()` for the caption and inject
it the same way.

The two cases in `dispatch`:

```ts
      case 'PrintText': {
        const req = parsePrintText(args);
        const snap = s.screen.snapshot();
        const o = this.printOptions(req.options);
        const body = req.format === 'html' ? screenToHtml(snap, o) : screenToText(snap, o);
        if (req.mode === 'string') {
          data.push(...body.replace(/\n$/, '').split('\n'));
          return;
        }
        const io = this.printIo('PrintText');
        const target = req.mode === 'file' ? req.name : req.command;
        let sink: TraceSink;
        try {
          sink = req.mode === 'file' ? io.openFile(req.name, req.append) : io.openCommand(req.command);
        } catch (e) {
          throw new Error(`PrintText(): ${target}: ${e instanceof Error ? e.message : String(e)}`);
        }
        try {
          sink.write(body);
        } finally {
          await sink.close();
        }
        return;
      }

      case 'ScreenTrace': {
        const req = parseScreenTrace(args);
        if (req.kind === 'show') { data.push(this.traceStatus()); return; }
        if (req.kind === 'off') {
          const t = this.trace;
          if (t === undefined) {
            const why = this.traceStopped;
            this.traceStopped = undefined;
            throw new Error(why === undefined ? 'Screen tracing is already disabled.' : `Screen tracing stopped: ${why}`);
          }
          this.trace = undefined;
          await t.writer.stop();
          if (t.writer.error !== undefined) throw new Error(`ScreenTrace(): ${t.name}: ${t.writer.error}`);
          data.push(t.target === 'file'
            ? `Screen tracing complete. Trace file is ${t.name}.`
            : 'Screen tracing to printer complete.');
          return;
        }
        if (this.trace !== undefined) throw new Error('ScreenTrace(): Screen tracing is already enabled.');
        const io = this.printIo('ScreenTrace');
        const name = req.name ?? (req.target === 'printer' ? 'lpr' : this.defaultTraceName(io, req.format));
        let sink: TraceSink;
        try {
          sink = req.target === 'file' ? io.openFile(name, true) : io.openCommand(name);
        } catch (e) {
          throw new Error(`ScreenTrace(): ${name}: ${e instanceof Error ? e.message : String(e)}`);
        }
        let entry: { writer: ScreenTraceWriter; target: 'file' | 'printer'; name: string } | undefined;
        const writer: ScreenTraceWriter = new ScreenTraceWriter(s, {
          format: req.format, sink, separator: req.target === 'printer' ? 'formfeed' : 'rule',
          onError: (reason) => {
            // Guarded by `entry` first, so a failure inside the constructor (HTML's head) never
            // reads `writer` before it exists.
            if (entry !== undefined && this.trace === entry) {
              this.trace = undefined;
              this.traceStopped = reason;
              void writer.stop();
            }
          },
        });
        if (writer.error !== undefined) {
          await writer.stop();
          throw new Error(`ScreenTrace(): ${name}: ${writer.error}`);
        }
        entry = { writer, target: req.target, name };
        this.trace = entry;
        data.push(this.traceStatus());
        return;
      }
```

The printer target writes text only: `parseScreenTrace` gives `format: 'text'` for it.

Imports in `runner.ts`, alongside the existing `@tn3270/frontend` import:
- from `@tn3270/frontend`: `ScreenTraceWriter`, `screenToHtml`, `screenToText`, and the types
  `PrintIo`, `PrintOptions`, `TraceSink`;
- from `./print.js`: `parsePrintText`, `parseScreenTrace`, `expandCaption`, and the types
  `PrintFormat`, `PrintTextOptions`.

In `main.ts`:
1. Add `print: nodePrintIo` to the `new Runner(...)` options, importing it from
   `@tn3270/node-files`.
2. After the `for await` loop and before `session.disconnect()`, add `await runner.close();`.

Also find the CLI's usage or README list of supported actions, if `main.ts` prints one, and add
the two names.

- [ ] **Step 4: Gate; one real run; mutate; commit**

**Real run**, with no host. Replay a fixture, then save it:

```bash
printf 'Replay(packages/fixtures/traces/vm370-logon-logoff.trace)\nPrintText(file,/tmp/pt.txt)\nPrintText(command,"cat > /tmp/pt2.txt")\nScreenTrace()\nQuit\n' | node packages/cli/dist/main.js
cmp /tmp/pt.txt /tmp/pt2.txt && head -5 /tmp/pt.txt
```

Expected: every reply is `ok`, the two files are identical, and the head shows the replayed
screen. Remove `/tmp/pt*.txt` after.

**Mutations:**
- Drop `await runner.close()` in `main.ts` and run a ScreenTrace through the real binary: the
  last screen goes missing. Test 16 covers the runner half.
- Drop the `entry` guard. Test 15 covers it; confirm that test fails.

```bash
git add packages/cli/src packages/cli/test/printRunner.test.ts
git commit -m "cli: PrintText() and ScreenTrace(), s3270's grammar, minus RTF"
```

---

### Task 8: GUI — the File menu items

**Files:**
- Modify: `packages/gui/src/menu.ts` (`MenuHandlers` :186; accelerator helpers :119-182;
  `buildMenuTemplate` :798, the file assembly near :914-924)
- Test: `packages/gui/test/menu.test.ts`

- [ ] **Step 1: Write the failing tests** (append to `menu.test.ts`; use its existing helpers for
  finding items by id)

1. `printAccelerator('darwin') === 'Cmd+P'`; `printAccelerator('linux') === 'Ctrl+Shift+P'`;
   `printAccelerator('win32') === 'Ctrl+Shift+P'`.
2. **Linux,** with a `ScreenMenu` `{ tracing: undefined }` and handlers:
   - The File menu holds `print-screen`, `save-screen` and `save-screen-trace`, in that order.
   - They come after the connection items and before `save-options` and `quit`.
   - `print-screen` has the accelerator `Ctrl+Shift+P`.
   - `save-screen-trace` is a checkbox, unchecked, labeled
     `Save Screen Contents Continuously…`.
3. With `{ tracing: '/home/u/screens.txt' }`: checked, labeled
   `Save Screen Contents Continuously (to screens.txt)`.
4. **darwin** with handlers and a `ScreenMenu` but NO `FileMenu`: there is a `File` menu after the
   app menu, holding the three items, and `print-screen`'s accelerator is `Cmd+P`.
5. **No `ScreenMenu`:** the template is unchanged. Compare it to the current output for both
   platforms; existing tests may already pin this. This keeps every existing caller's menu
   exactly as it is.
6. **Accelerators stay distinct:** none of the three collides with another accelerator in the
   template. Find the existing distinct-accelerator test and make sure it covers these too.

- [ ] **Step 2: Run and see them fail**

- [ ] **Step 3: Implement**

```ts
/**
 * File -> Print Screen's chord: Cmd-P on macOS, Ctrl-Shift-P elsewhere. Split for the reason Copy
 * is: plain Ctrl-P could be a 3270 chord, and the Ctrl-Shift family is where this client's menu
 * chords live off macOS. Neither is bound in `canvas/src/keys.ts` (its CTRL table has no `p`,
 * checked 2026-12-30), so the menu accelerator owns it and the page claims nothing.
 */
export function printAccelerator(platform: Platform): string {
  return platform === 'darwin' ? 'Cmd+P' : 'Ctrl+Shift+P';
}

/** The screen items' state (15e piece A): the continuous save's file, while one is running. */
export interface ScreenMenu {
  readonly tracing: string | undefined;
}
```

Add three optional handlers to `MenuHandlers`, with a comment like the C2 ones:
`onPrintScreen?`, `onSaveScreen?`, `onSaveScreenTrace?`.

Add the builder:

```ts
function screenItems(platform: Platform, m: ScreenMenu, handlers: MenuHandlers | undefined): MenuItemTemplate[] {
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
      // A CHECKBOX THAT ELECTRON TOGGLES ON CLICK, before the handler runs: the handler must
      // rebuild the menu whatever it decides (a canceled dialog leaves it checked otherwise).
      label: m.tracing === undefined
        ? 'Save Screen Contents Continuously…'
        : `Save Screen Contents Continuously (to ${basename(m.tracing)})`,
      id: 'save-screen-trace', type: 'checkbox', checked: m.tracing !== undefined,
      ...(handlers?.onSaveScreenTrace !== undefined ? { click: handlers.onSaveScreenTrace } : {}),
    },
  ];
}
```

Import `basename` from `node:path`. Check first that `menu.ts` may import `node:`: it runs in
main, and the bundle (`scripts/bundle.mjs`) must accept it. Other main-process modules import
`node:` already; confirm one does.

`buildMenuTemplate` gains a seventh parameter, `screenMenu?: ScreenMenu`. In the body:

```ts
  const screen = screenMenu !== undefined ? screenItems(platform, screenMenu, handlers) : [];
```

**Linux and Windows.** Final order: connection, separator, screen, separator, save, separator,
quit. `unshift` reverses its call order, so:
1. Keep `if (save.length > 0) file.submenu!.unshift(...save);`.
2. Then add `if (screen.length > 0) file.submenu!.unshift(...screen, { type: 'separator' });`.
3. Then keep the existing connection `unshift`.

**darwin.** Replace `macFile`'s construction:

```ts
  const macItems: MenuItemTemplate[] = [
    ...connection,
    ...(connection.length > 0 && screen.length > 0 ? [{ type: 'separator' } as const] : []),
    ...screen,
  ];
  const macFile: MenuItemTemplate[] = macItems.length > 0 ? [{ label: 'File', submenu: macItems }] : [];
```

`as const` on a `MenuItemTemplate` literal may not typecheck. Use a typed constant instead:
`const sep: MenuItemTemplate = { type: 'separator' };`.

- [ ] **Step 4: Gate, mutate, commit**

Mutation: put the screen `unshift` after the connection one. Test 2's order check must fail.

```bash
git add packages/gui/src/menu.ts packages/gui/test/menu.test.ts
git commit -m "gui: File -> Print Screen, Save Screen Contents, and its continuous form"
```

---

### Task 9: GUI — `ScreenSaver` and `printScreen`

**Files:**
- Create: `packages/gui/src/screenSave.ts`
- Test: `packages/gui/test/screenSave.test.ts`

`main.ts` cannot be imported by vitest, so this module holds everything but Electron, the
`insertSelection.ts` pattern.

- [ ] **Step 1: Write the failing tests**

Use a hand source, as in Task 4, and a memory `openFile` that records `(path, append)` and the
text.

`deps`:
- `chooseFile` resolves to a queued answer;
- `notify` and `changed` push to arrays;
- `printOptions` returns `{}`.

The tests:
1. `formatOfPath`: `a.html`, `a.HTM` → `html`; `a.txt`, `a`, `a.html.txt` → `text`.
2. `saveOnce`:
   - The chooser gives `/x/s.txt`: the file is opened with `append: false` and holds
     `screenToText(current)`.
   - With `/x/s.html` it holds `screenToHtml(current)`.
   - Canceled (`undefined`): nothing opened, no notice.
3. `saveOnce` where `openFile` throws `EACCES`: the notice is `screen save failed: EACCES...`.
4. `toggleContinuous`:
   - The chooser gives `/x/t.txt`: `tracing === '/x/t.txt'` and `changed` is called.
   - A loss writes a screen.
   - `toggleContinuous` again: stopped; the file has two screens (the loss and the final one);
     `tracing === undefined`; `changed` is called again.
5. `toggleContinuous` canceled: `tracing === undefined`, and `changed` IS called. The menu's
   checkbox was toggled by Electron and must be rebuilt.
6. **A second click while the first dialog is open:** call `toggleContinuous` twice before
   resolving the chooser. Only one dialog is asked for, the second call only calls `changed`, and
   one trace results.
7. **A sink write that throws mid-trace:**
   - The notice is `screen save stopped: disk full`.
   - `tracing === undefined` and `changed` is called.
   - A later `stop()` does nothing more.
8. `stop()` with no trace: no-op, no `changed`.
9. **Synchronous flush:** call `stop()` without awaiting, then read the memory file at once. It
   already holds the final screen. This is the property `before-quit` relies on.
10. `printScreen`:
    - `print` receives `screenToHtml(current, opts)`.
    - When `print` rejects with `failed`, the notice is `print failed: failed`.

- [ ] **Step 2: Run and see them fail**

- [ ] **Step 3: Implement**

```ts
// packages/gui/src/screenSave.ts
/**
 * File -> Print Screen and Save Screen Contents (15e piece A), everything but Electron: main.ts
 * supplies the dialogs, the file system and the print window. The format comes from the chosen
 * file's name, x3270's own suffix rule (Common/print_screen.c:414-419). Text otherwise.
 *
 * A continuous save is x3270's screen trace (`ScreenTraceWriter`): each screen just before the
 * host replaces it, and the screen showing at stop. The OS dialog has already confirmed a replace,
 * so the file is truncated, where the CLI's ScreenTrace appends as s3270's does.
 */
import {
  screenToHtml, screenToText, ScreenTraceWriter,
  type PrintIo, type PrintOptions, type ScreenLostSource,
} from '@tn3270/frontend';

export type SaveFormat = 'text' | 'html';
export const formatOfPath = (path: string): SaveFormat => (/\.html?$/i.test(path) ? 'html' : 'text');
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ScreenSaveDeps {
  readonly source: ScreenLostSource;
  readonly io: Pick<PrintIo, 'openFile'>;
  /** The OS save dialog. Undefined when canceled. */
  readonly chooseFile: (title: string, defaultName: string) => Promise<string | undefined>;
  /** The window's scheme and highlightBold, read when used. */
  readonly printOptions: () => PrintOptions;
  /** A status-line notice (main's `notify`). */
  readonly notify: (message: string) => void;
  /** The continuous state changed, or a click must be undone: rebuild the menu. */
  readonly changed: () => void;
}

export class ScreenSaver {
  private trace: { writer: ScreenTraceWriter; path: string } | undefined;
  private choosing = false;

  constructor(private readonly deps: ScreenSaveDeps) {}

  /** The continuous save's file, while one runs. */
  get tracing(): string | undefined { return this.trace?.path; }

  async saveOnce(): Promise<void> {
    if (this.choosing) return;
    this.choosing = true;
    let path: string | undefined;
    try {
      path = await this.deps.chooseFile('Save Screen Contents', 'screen.txt');
    } finally {
      this.choosing = false;
    }
    if (path === undefined) return;
    const snap = this.deps.source.screen.snapshot();
    const o = this.deps.printOptions();
    const body = formatOfPath(path) === 'html' ? screenToHtml(snap, o) : screenToText(snap, o);
    try {
      const sink = this.deps.io.openFile(path, false);
      try { sink.write(body); } finally { await sink.close(); }
    } catch (e) {
      this.deps.notify(`screen save failed: ${reasonOf(e)}`);
    }
  }

  async toggleContinuous(): Promise<void> {
    if (this.trace !== undefined) { await this.stop(); return; }
    if (this.choosing) { this.deps.changed(); return; }
    this.choosing = true;
    let path: string | undefined;
    try {
      path = await this.deps.chooseFile('Save Screen Contents Continuously', 'screens.txt');
    } finally {
      this.choosing = false;
    }
    if (path === undefined) { this.deps.changed(); return; }
    let sink;
    try {
      sink = this.deps.io.openFile(path, false);
    } catch (e) {
      this.deps.notify(`screen save failed: ${reasonOf(e)}`);
      this.deps.changed();
      return;
    }
    let entry: { writer: ScreenTraceWriter; path: string } | undefined;
    const writer: ScreenTraceWriter = new ScreenTraceWriter(this.deps.source, {
      format: formatOfPath(path), sink, separator: 'rule', print: this.deps.printOptions(),
      onError: (reason) => {
        if (entry === undefined || this.trace !== entry) return;
        this.trace = undefined;
        void writer.stop();
        this.deps.notify(`screen save stopped: ${reason}`);
        this.deps.changed();
      },
    });
    if (writer.error !== undefined) {
      await writer.stop();
      this.deps.notify(`screen save failed: ${writer.error}`);
      this.deps.changed();
      return;
    }
    entry = { writer, path };
    this.trace = entry;
    this.deps.changed();
  }

  /** Stop a continuous save: the last screen, the HTML footer, close. Flushes synchronously. */
  async stop(): Promise<void> {
    const t = this.trace;
    if (t === undefined) return;
    this.trace = undefined;
    await t.writer.stop();
    if (t.writer.error !== undefined) this.deps.notify(`screen save stopped: ${t.writer.error}`);
    this.deps.changed();
  }
}

export interface PrintDeps {
  readonly source: ScreenLostSource;
  readonly printOptions: () => PrintOptions;
  /** Show the system print dialog for this document. Resolves on print or cancel. */
  readonly print: (html: string) => Promise<void>;
  readonly notify: (message: string) => void;
}

export async function printScreen(deps: PrintDeps): Promise<void> {
  try {
    await deps.print(screenToHtml(deps.source.screen.snapshot(), deps.printOptions()));
  } catch (e) {
    deps.notify(`print failed: ${reasonOf(e)}`);
  }
}
```

**Test 9 depends on the synchronous flush in `stop()`.** `ScreenSaver.stop` calls
`t.writer.stop()` with no `await` before it, and the writer writes everything before its first
`await`. If test 9 fails, the order is wrong somewhere: fix it, don't relax the test.

- [ ] **Step 4: Gate, mutate, commit**

Mutation: remove `this.deps.changed()` in the canceled branch. Test 5 must fail.

```bash
git add packages/gui/src/screenSave.ts packages/gui/test/screenSave.test.ts
git commit -m "gui: ScreenSaver and printScreen, the Electron-free half"
```

---

### Task 10: GUI — `main.ts` wiring, the two seams, the print window, the MAS entitlement

**Files:**
- Modify: `packages/gui/src/main.ts`:
  - `SEAM` :111-339, next to `transferPath` :236;
  - `menuHandlers`, near `onPaste`, about :2610;
  - `buildAppMenu` :2643;
  - the window's `closed` handler and `before-quit` :1926.
- Modify: `packages/gui/resources/entitlements.mas.plist`, `packages/gui/test/storeConfig.test.ts`

- [ ] **Step 1: The seams**

In `SEAM`, after `transferPath`:

```ts
  /**
   * What Save Screen Contents' save dialog returns, INSTEAD OF SHOWING (15e piece A), for
   * `transferPath`'s reason: a modal nobody can click hangs the harness. Empty shows the dialog.
   */
  screenPath: process.env['TN3270_GUI_SCREEN_PATH'] ?? '',
  /**
   * Print Screen writes its HTML here and prints nothing: Electron cannot print headless under Xvfb,
   * and the HTML is what decides the page. Empty prints for real.
   */
  printCapture: process.env['TN3270_GUI_PRINT_CAPTURE'] ?? '',
```

Find every place that enumerates seam variables:
`grep -rn "TN3270_GUI_TRANSFER_PATH\|transferPath" packages/gui scripts`. If a list such as
`SEAM_ACTIVE`, the seam-errors harness or a docs table must name them, add them there too.

- [ ] **Step 2: The saver, the print function and the handlers**

Next to where `session`, `notify`, `scheme` and `highlightBold` all exist, before `menuHandlers`:

```ts
  /**
   * File -> Save Screen Contents and Print Screen (15e piece A). `screenSave.ts` holds the logic;
   * this is the Electron half: the save dialog (or its seam), the file system, the print window.
   */
  const printOptions = (): PrintOptions => ({ scheme, ...(highlightBold ? { highlightBold: true } : {}) });
  const screenSaver = new ScreenSaver({
    source: session,
    io: nodePrintIo,
    chooseFile: async (title, defaultName) => {
      if (SEAM.screenPath !== '') return SEAM.screenPath;
      const r = await dialog.showSaveDialog(win, {
        title, defaultPath: defaultName,
        filters: [{ name: 'Text', extensions: ['txt'] }, { name: 'HTML', extensions: ['html', 'htm'] }],
      });
      return r.canceled ? undefined : r.filePath;
    },
    printOptions,
    notify,
    changed: () => { installMenu(); },
  });
  const printHtml = async (html: string): Promise<void> => {
    if (SEAM.printCapture !== '') {
      writeFileSync(SEAM.printCapture, html);
      process.stdout.write(`print: captured ${Buffer.byteLength(html)} bytes\n`);
      return;
    }
    // A HIDDEN WINDOW of the page, then the system print dialog. JavaScript off: the page is ours,
    // but there is nothing in it to run.
    const pw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
    try {
      await pw.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise<void>((resolve, reject) => {
        pw.webContents.print({}, (ok, reason) => {
          if (ok || reason === 'cancelled') resolve(); else reject(new Error(reason));
        });
      });
    } finally {
      if (!pw.isDestroyed()) pw.destroy();
    }
  };
```

**Check each name against `main.ts` before using it:**
- `scheme`: the variable at :1186, `let scheme`.
- `highlightBold`: find its declaration.
- `dialog`, `BrowserWindow`, `writeFileSync`: check the imports.
- `installMenu`: declared AFTER `menuHandlers`, at :2652. `changed` calls it later, so a `const`
  in TDZ at construction is fine only if nothing calls `changed` during construction, and nothing
  does. Per the memory "Optional chaining does not guard TDZ", load the window in Xvfb
  (Step 5) to prove it.
- Electron 44's `print` callback reason strings: check the `print` callback in `electron.d.ts`
  (`node_modules/electron/electron.d.ts`). If canceling gives something other than `'cancelled'`,
  use what it says and cite the line.

In `menuHandlers`:

```ts
      onPrintScreen: ifLive(() => { void printScreen({ source: session, printOptions, print: printHtml, notify }); }),
      onSaveScreen: ifLive(() => { void screenSaver.saveOnce(); }),
      onSaveScreenTrace: ifLive(() => { void screenSaver.toggleContinuous(); }),
```

None of the three rejects: each catches internally. Check that; per the memory, `void` on a
rejecting promise creates an unhandled rejection.

`buildAppMenu` passes `{ tracing: screenSaver.tracing }` as the new seventh argument.

**Stopping.** In `before-quit` and in the main window's `closed` handler, call
`void screenSaver.stop();`. It is idempotent and flushes synchronously (Task 9, test 9). The
memory "Closing a parent skips the child close" is why both paths get it. A disconnect does NOT
stop it (the spec). Add a comment saying so where the disconnect handler is.

- [ ] **Step 3: The MAS entitlement**

Add `<key>com.apple.security.print</key><true/>` to `entitlements.mas.plist`, after
`files.user-selected.read-write`, with an XML comment citing this piece. Then extend
`storeConfig.test.ts`: the main entitlements grant `com.apple.security.print`.
`files.user-selected.read-write`, already present, covers writing the file the save dialog chose.

- [ ] **Step 4: Gate**

- [ ] **Step 5: Load the real window**

Build, then use the Electron toolchain:

```bash
TN3270_GUI_REPLAY=packages/fixtures/traces/vm370-logon-logoff.trace TN3270_GUI_SCREEN_PATH=/tmp/ss.txt TN3270_GUI_KEYS='menu:save-screen' \
  npx electron packages/gui/dist/main.js --no-sandbox --disable-gpu -model 3278-2-E
diff <(sed 's/ *$//' /tmp/ss.txt) <(...)  # compare with packages/fixtures/print/vm370-logon-logoff.txt
```

Expected:
- `keys: clicked menu save-screen` on stdout;
- `/tmp/ss.txt` identical to the Task 3 golden for that trace;
- no `TypeError`/`ReferenceError` on stderr.

Copy the exact command shape from an existing harness: `select.mjs`'s replay cases, `ARGV` and
`guiEnv`. Run the menu click once with `TN3270_GUI_PRINT_CAPTURE=/tmp/pc.html` and
`menu:print-screen` too. Remove the temp files after.

- [ ] **Step 6: Commit**

```bash
git add packages/gui/src/main.ts packages/gui/resources/entitlements.mas.plist packages/gui/test/storeConfig.test.ts
git commit -m "gui: wire Print Screen and Save Screen Contents; the print entitlement"
```

---

### Task 11: GUI harness `print.mjs`, a two-screen fake host, CI

**Files:**
- Modify: `scripts/smoke-lib.mjs` (`startHost` :269; a new exported `TRACE_SCREEN_2`)
- Create: `packages/gui/scripts/print.mjs`
- Create: `packages/gui/test/print-harness-flags.test.ts`
- Modify: `.github/workflows/package.yml` (the harness loop and its header comment: nine → ten
  harnesses)

- [ ] **Step 1: `startHost({ replies })`**

Each inbound record after the screen sends the next reply, if any:

```js
export async function startHost({ screen = HOST_SCREEN, replies = [] } = {}) {
  // ...as now, plus in the data handler, after the screen-sending branch:
  //   if (conn.screenAt >= 0) {
  //     const n = inboundRecords(conn.bytes.subarray(conn.screenAt)).length;
  //     while (conn.replied < Math.min(n, replies.length)) sock.write(replies[conn.replied++]);
  //   }
  // with `replied: 0` in `conn`.
```

`inboundRecords` is declared below `startHost` as a function declaration, so hoisting makes it
callable. Check that it is a `function`, not a `const`.

```js
/** A second screen for `startHost({ replies: [TRACE_SCREEN_2] })`: Erase/Write, `SCREEN TWO` on row 1. */
export const TRACE_SCREEN_2 = Buffer.from([
  0xF5, 0xC3,
  0x11, ...addr12(0), 0x1D, 0xF0, 0xE2, 0xC3, 0xD9, 0xC5, 0xC5, 0xD5, 0x40, 0xE3, 0xE6, 0xD6,
  IAC, EOR,
]);
```

Verify the EBCDIC: S=E2, C=C3, R=D9, E=C5, E=C5, N=D5, space=40, T=E3, W=E6, O=D6, giving
`SCREEN TWO`.

- [ ] **Step 2: The harness**

Model it on `paste.mjs`:
- the staleness check;
- `ARGV`;
- `guiEnv`, with every other seam variable cleared, plus the two new ones;
- an async spawn, killed by PID on overrun;
- a `finally` that closes the host;
- one fresh temp directory per run, removed at the end.

**Cases.** Each checks `keys: saw "HELLO TN3270"` and exit 0, then:

| case | KEYS | env | check |
|---|---|---|---|
| once, text | `wait:HELLO TN3270,menu:save-screen` | `TN3270_GUI_SCREEN_PATH=DIR/once.txt` | file equals `expectText(['HELLO TN3270'])` |
| once, html | same | `…=DIR/once.html` | starts `<!DOCTYPE html>`, has `HELLO TN3270`, at least one `color:#` |
| continuous | `wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:SCREEN TWO,menu:save-screen-trace` | `…=DIR/trace.txt`, host `replies: [TRACE_SCREEN_2]` | file equals screen 1 (row 0 ` HELLO TN3270`, row 2 ` x`), a row of 80 `=`, screen 2 (row 0 ` SCREEN TWO`) |
| print, menu | `wait:HELLO TN3270,menu:print-screen` | `TN3270_GUI_PRINT_CAPTURE=DIR/p.html` | `print: captured` on stdout; the file has `HELLO TN3270` |
| print, chord | `wait:HELLO TN3270,Ctrl+Shift+P` | same | the same, so the accelerator reaches the menu from the page (Linux) |

About the expected files:
- **Layout.** `expectText(rows)` builds 24 lines, the given rows first and the rest empty, joined
  by `\n` with a final `\n`.
- **Row 0.** Its leading space is the field attribute.
- **Row 2's field.** HOST_SCREEN's SF at 160 puts the unprotected field at row 2, column 1, with
  the IC there, so typing `x` puts it at (2,1).

**The continuous case is the one that matters.** It proves:
- the screen the host replaced was recorded with what was typed;
- the screen showing at stop was recorded;
- nothing was recorded for the keystroke.

Write in the harness's header which mutation proves it. Measure it, as `paste.mjs` does: make
`Screen.clear(snap)` ignore `snap`, and the continuous case must fail with one screen.

The chord case may need the chord spelled as the keys seam spells it. Read `parseKeySpec`.

- [ ] **Step 3: The flags test**

Copy `paste-harness-flags.test.ts` and adjust it:
- it runs `guiMain()` and prints the entry;
- it passes `-insecure`, `--no-sandbox` and `--disable-gpu`;
- it clears the other seams;
- it sets `TN3270_GUI_SCREEN_PATH` and `TN3270_GUI_PRINT_CAPTURE` only per case;
- it has the continuous case with `replies`.

- [ ] **Step 4: Run it, on dist and on the bundle**

Build first (`npm run build`; the bundle via `scripts/bundle.mjs`, as the README's Verification
section says). Then:

```bash
node packages/gui/scripts/print.mjs
TN3270_GUI_MAIN=app node packages/gui/scripts/print.mjs
```

Expected: 5 of 5 each.

Then run the mutation from Step 2 and watch the continuous case fail. Restore after committing.

- [ ] **Step 5: CI, gate, commit**

Add `print` to the loop's list in `package.yml` and update the comment's harness count. If a test
pins the list (`grep -rn "seam-errors font-ladder" packages scripts docs`), update it, along with
README.md:2179.

```bash
git add scripts/smoke-lib.mjs packages/gui/scripts/print.mjs packages/gui/test/print-harness-flags.test.ts .github/workflows/package.yml README.md
git commit -m "gui: print.mjs harness for Print Screen and Save Screen Contents; in CI"
```

---

### Task 11b: A store-probe check for Save Screen Contents

**Decided 2026-12-30:** the user asked for a probe check (docs/releasing.md's rule, about :876).

**Files:** `scripts/package-checks.mjs` (where `hostsOutsideSandbox` and `CHECKS` live),
`scripts/store-probe.mjs` (`MAC_CHECKS`), their `.d.mts`, and the tests that pin the check lists
(`packages/core/test/packageChecks.test.ts`, `storeProbe.test.ts`).

The probe cannot click a save dialog, so the check uses the `TN3270_GUI_SCREEN_PATH` seam. It
proves the save path runs in the confined app, and that a refusal is reported; it does NOT prove
`files.user-selected.read-write` or `print` (say so in the check's comment and in releasing.md).

- **Both routes:** with a replayed trace, `TN3270_GUI_KEYS=wait:…,menu:save-screen` and the
  seam naming a file in the stage's own data (where the host-list check's `user-data` is), the
  file appears and holds the replayed screen's text.
- **mac only**, added to `MAC_CHECKS` like `hostsOutsideSandbox`: the seam naming a file OUTSIDE
  the container; the file is not created, and stdout or stderr carries the
  `screen save failed: …` notice (EPERM).

Model both on the existing checks exactly (launch, held, judged twice). Run the pure tests; the
real routes run only in CI's store-probe job, so push and read that job's log before calling it
done (memory "Check CI after every push").

---

### Task 12: Docs

**Files:**
- `docs/parity/checklist.yaml`: rows `print-text` (:1191) and `screen-trace` (:1237). Then run
  `node scripts/parity.mjs render`; never hand-edit `docs/parity.md`.
- `README.md`: Using the GUI (File menu list, key chords); Using the CLI (actions list); What is
  not implemented (remove what this lands; keep RTF, PrintWindow and the printer target in the
  GUI); Verification (the harness row, as `font-ladder.mjs` has one).
- `changelog.d/`: a fragment. Check `_template.md.jinja` and an existing fragment in git history
  for the shape (`git log --diff-filter=A --name-only -- changelog.d | head`).
- `docs/releasing.md`: under the store-probe rule (about :876), the entitlements this needs and
  why: `print`, plus the existing `files.user-selected.read-write`. Also name the probe check Task 11b
  adds, and what it does not prove (the dialog grant and `print`).

- [ ] **Step 1: The parity rows**

Both become `status: ours`, partial where honest, using the vocabulary the checklist's rules
define (read `docs/superpowers/specs/2026-11-17-x3270-parity-checklist-design.md`).

**`gui`:**
- File → Print Screen… (`Cmd-P` / `Ctrl-Shift-P`) through the system print dialog, HTML;
- File → Save Screen Contents… (once) and Save Screen Contents Continuously…, text or HTML by
  file name;
- not: x3270's Alt-P chord, the printer target, RTF, printTextFont/printTextSize/
  printTextScreensPerPage.

**`others.cli`:** s3270's PrintText() and ScreenTrace() grammars, minus RTF.

Every citation must be `file:line` that `scripts/parity.mjs check` accepts. Run
`node scripts/parity.mjs check` and the parity tests.

- [ ] **Step 2: README, changelog, releasing**

Everything written must be checked against the code: the memory "README audits find real
defects". Keep the summary lines consistent with the body (the memory "Summary lines outlive
their corrections").

- [ ] **Step 3: Gate, commit**

```bash
git add docs README.md changelog.d
git commit -m "docs: Print Screen and Save Screen Contents; PrintText and ScreenTrace"
```

---

### Task 13: Live witnesses (controller, not a subagent)

- **VM/370** (`. ~/.creds/vm370-creds.env`; never print it): run the CLI.
  1. Logon; then `ScreenTrace(on,/tmp/vm-trace.txt)`.
  2. Run `QUERY TERMINAL`, `LISTFILE`, `Clear`, `LOGOFF`; then `ScreenTrace(off)`.
  3. Check that the file's screens follow, in order: CP's logo; `Ready;` with the typed command;
     the output; the screen the Clear erased.
  4. Then `PrintText(string)` and `PrintText(command,"cat > /tmp/vm-pt.txt")`, and compare the
     two.
- **TK5** (`. ~/.creds/mvs-creds.env`): the same through ISPF.
  - Each Enter usually brings an Erase/Write, so it gives one screen per panel.
  - TSO's line-mode password prompt echoes the password (the memory), so DO NOT start the trace
    before the logon has finished. Scrub any `/tmp` output that shows the prompt.
- **GUI against VM/370:** Save Screen Contents Continuously over a CMS session, then stop; and
  File → Print Screen with `TN3270_GUI_PRINT_CAPTURE`.
- **Record each in `docs/live-testing.md`**, a section like C2's, with the date and what each
  check would show if the feature were broken. Never include a password.
- **Ask the user** to check on macOS:
  - Cmd-P opens the real print dialog;
  - Save as PDF looks right;
  - Cancel does nothing;
  - the continuous item's label and check follow the state.
