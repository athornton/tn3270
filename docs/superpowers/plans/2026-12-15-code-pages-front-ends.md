# 15c Part 3: Code Pages — Front Ends — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- The GUI gets x3270's Options → Code Page menu. A pick switches the session's page live, About follows it, and Save Changed Options saves it.
- The TUI draws Thai's combining marks one column wide.
- Live witnesses: the GUI switch, the TUI, the browser, and the user's Mac.

**Architecture:**
- **Core.** `Session` gets `currentCodePage()`, a read-back for `setCodePage`.
- **The menu.** In `packages/gui/src/menu.ts`, Options gains a Code Page submenu built from core's generated `CODE_PAGE_MENU`, which is x3270's `charsetList`. Items are checkboxes with ids `codepage:<index>`, because labels and pages repeat. The states come from a pure `codePageMenuStates` and are written by the existing `applyChoiceStates`, which writes checkboxes both ways. An item is checked when its page is the current one, so `Polish (CP 870)` and `Slovenian (CP 870)` are both checked when cp870 is current, as in x3270.
- **Wiring.** `main.ts` handles a pick with `session.setCodePage(withSbcsCgcsgid(resolveCodePage(name), args.sbcsCgcsgid))`. Save Changed Options saves the page by the scheme's rule.
- **The TUI.** Its renderer writes a cell whose text starts with a combining mark as a space followed by the mark.

**Tech Stack:** TypeScript 7, vitest 3, Electron 44 under Xvfb (the keys seam), the TUI over a pty (`packages/tui/scripts/live-drive.py`), and the web gateway's browser harness.

**Spec:** `docs/superpowers/specs/2026-12-04-code-pages-design.md` section 3, plus *Build order* part 3. Decisions in this plan: **mark both cp870 entries, as x3270 does (user, 2026-12-15)**, and saving follows Save Changed Options (Task 1).

**THE SOURCE BEATS THIS PLAN.** The code below was drafted against `main` at `a47a958`. Re-read every file a task names before changing it; where the repo disagrees, follow the repo and report the difference. These facts were read from the code on 2026-12-15:
- `applyChoiceStates` (`menu.ts:520`) writes a `checkbox: true` state both ways. For radio items it writes only the true item, because Electron 44 checks a radio item when `checked=false` is written.
- Options choices are saved only by File → Save Changed Options (`main.ts` `onSaveOptions`, then `guiPrefs.ts` `guiPrefsToSave`), with the scheme's rule: a key is saved once it differs from the default, or if argv had set it.
- About reads `args.codePage` (`main.ts` `aboutNow`).
- The keys seam's `menu:<id>` step clicks an item and logs `keys: clicked menu <id> checked=<bool>` (`main.ts` around line 3118).
- x3270 marks the current entry by page-name comparison (`x3270/menubar.c:2520-2523`). `fb-x3270:142` and `:144` both name `cp870`.

**Run from the repo root.** Packages consume each other through their built `dist/`, so build before testing across packages. The full gate is `npm run build && npm run typecheck && npx vitest run`.

**Commits end with:**

```
Generated with AI

Co-Authored-By: SLAC AI
```

**Branch:** `code-pages-front-ends`, from `main` at or after `a47a958`.

**Shell note:** `grep` and `find` are ugrep and bfs shell functions; use `command grep` and `command find`. Use US spelling in everything new: "license", "color", "behavior". The user wants the repo audited to US spelling before 0.2.0, so don't add new "licence" text.

---

## File structure

| file | change | responsibility |
|---|---|---|
| `docs/superpowers/specs/2026-12-04-code-pages-design.md` | modified | Task 1's amendments |
| `packages/core/src/session.ts` | modified | `currentCodePage()` |
| `packages/gui/src/menu.ts` | modified | `codePageMenuStates`, the Code Page submenu, `OptionsMenu.codePage`, `MenuHandlers.onCodePage` |
| `packages/gui/src/main.ts` | modified | `onCodePage`; About from the session; the save; a seam log line |
| `packages/gui/src/guiPrefs.ts` | modified | `RuntimeOptions.codepage`, saved by the scheme's rule |
| `packages/tui/src/render.ts` | modified | `cellText`: combining marks one column wide |
| tests beside each | new and modified | |

---

### Task 1: Spec amendments

**Files:** Modify `docs/superpowers/specs/2026-12-04-code-pages-design.md`, section 3, *GUI*.

- [ ] **Step 1: Edit.**
  - Replace step 3 of *Choosing a page* ("saves the `codepage` preference") with:
    > is saved by File → Save Changed Options, like every Options choice (B2's convention, x3270's `Save Changed Options`). A page is written once it differs from the default (`bracket`), or when argv or the preferences had set one, the scheme's rule in `guiPrefsToSave`.
  - Replace the *marks* sub-bullet with:
    > **The marks are checkbox items**, `codepage:<index>` by position in `CODE_PAGE_MENU`. Labels repeat and so do pages, so neither can be an id. Every item whose page is the current one is checked; the rest are unchecked. When cp870 is current, both `Polish (CP 870)` and `Slovenian (CP 870)` are checked, as in x3270, which marks by page name (`menubar.c:2520-2523`; user, 2026-12-15). Checkboxes, not radios: Electron radio groups don't span submenus, and `applyChoiceStates` writes checkboxes both ways. A click on the current page unchecks it in Electron before our handler runs, and the refresh checks it again. That is driven and witnessed in Task 5.
  - Add:
    > **Placement.** The Code Page submenu is the last item in Options, after a separator, as x3270 adds it (`menubar.c:2531-2538`). Its `Euro>` entries form a Euro submenu at the position of the first one, as `add_menu_hier` does. It is always enabled: x3270 lets the page change while connected.
  - In *About*, add: "About reads the session's page (`Session.currentCodePage()`), so a menu pick shows at once."
- [ ] **Step 2: Commit** `docs: 15c spec -- the Code Page menu saves by Save Changed Options; both cp870 entries marked`.

---

### Task 2: `Session.currentCodePage()`

**Files:** Modify `packages/core/src/session.ts`. Test in `packages/core/test/session.test.ts`, inside the `setCodePage, live` describe.

- [ ] **Step 1: The failing test:**

```ts
  it('currentCodePage reads back the page in use: the option, then each setCodePage', () => {
    const { session } = newSession({ codePage: resolveCodePage('cp037') });
    expect(session.currentCodePage().name).toBe('cp037');
    const german = resolveCodePage('german');
    session.setCodePage(german);
    expect(session.currentCodePage()).toBe(german);
  });

  it('currentCodePage is the default page when none was given', () => {
    expect(newSession({}).session.currentCodePage().name).toBe('bracket');
  });
```

- [ ] **Step 2:** See it fail (`currentCodePage is not a function`).
- [ ] **Step 3:** Add to `Session`, beside `setCodePage`:

```ts
  /** The page in use now: the constructor's, then each `setCodePage`'s. Front ends read it back for About and the menu. */
  currentCodePage(): CodePage { return this.codePage; }
```

- [ ] **Step 4:** `npx vitest run packages/core/test/session.test.ts`, which should pass. Then `npm run build -w @tn3270/core`.
- [ ] **Step 5: Commit** `core: Session.currentCodePage(), the read-back for setCodePage`.

---

### Task 3: The Code Page submenu (`menu.ts`)

**Files:** Modify `packages/gui/src/menu.ts`. Test in the GUI's menu test file (`command grep -ln optionsMenuStates packages/gui/test`).

- [ ] **Step 1: Failing tests** in that file, in its style:
  1. **`codePageMenuStates({ codePage: 'cp037' })`** gives one checkbox state per `CODE_PAGE_MENU` entry, `codepage:0` to `codepage:31`, all enabled. Exactly one is checked: index 0, `U.S. English (CP 037)`, whose `name` is `cp037`.
  2. **`cp870` current** checks exactly the two entries whose name is `cp870`, Polish and Slovenian. Find their indices from `CODE_PAGE_MENU`, not by hand.
  3. **`bracket` current** checks only `Bracket (CP 037, modified)`. **`cp803` current**, a page with no menu entry, checks none.
  4. **Template shape.** In `buildMenuTemplate(…, options)`, Options' last item is the `Code Page` submenu, after a separator. Its top-level labels are, in order: `U.S. English (CP 037)`, `Bracket (CP 037, modified)`, `Euro`, then the non-Euro labels in `CODE_PAGE_MENU` order. `Euro`'s submenu holds the 11 `Euro>` labels without the prefix, in order. Every leaf is `type: 'checkbox'` with id `codepage:<index>`, and its index is its position in `CODE_PAGE_MENU`, Euro items included.
  5. **Click handlers.** A leaf's click calls `onCodePage(name)` with its entry's `name` (`cp870` for both Slovenian and Polish). Without `onCodePage` there is no `click`.
  6. **Every leaf checkbox's `checked`** in the template agrees with `codePageMenuStates`.
  7. **`optionsMenuStates` includes the code page states**, so `refreshOptionsMenu` writes them; assert they're present and in menu order.

- [ ] **Step 2:** See them fail.

- [ ] **Step 3: Implement.** Import `CODE_PAGE_MENU` from `@tn3270/core`. Check that core's index exports it; part 1 re-exported it as `CODE_PAGE_MENU` from `codepage.ts`.

```ts
/** The Code Page entries' states (15c): a checkbox per x3270 charsetList entry, checked when its page is current. */
export function codePageMenuStates(o: Pick<OptionsMenu, 'codePage'>): ChoiceState[] {
  return CODE_PAGE_MENU.map((m, i) => ({
    id: `codepage:${i}`, checked: m.name === o.codePage, enabled: true, checkbox: true as const,
  }));
}
```

- `OptionsMenu` gains `readonly codePage: string;`, the current page's canonical name.
- `optionsMenuStates` appends `...codePageMenuStates(o)`.
- `MenuHandlers` gains:

  ```ts
  /** Options -> Code Page (15c): switch to this page by canonical name. Live. */
  readonly onCodePage?: (name: string) => void;
  ```

- In `optionsMenu`, after the two checkboxes, add `{ type: 'separator' }` and a `Code Page` submenu. Build its children by walking `CODE_PAGE_MENU` in order. A label with no `Euro>` prefix becomes a top-level leaf. The first `Euro>` label creates a `{ label: 'Euro', submenu: [] }` node at that position, and every `Euro>` label appends a leaf, with the prefix stripped, to that node. Each leaf is:

  ```ts
  { label, type: 'checkbox' as const, ...state(`codepage:${i}`),
    ...click(onCodePage !== undefined ? () => { onCodePage(m.name); } : undefined) }
  ```

  This is a general one-level split on `>`, as x3270's `add_menu_hier` builds; write it for any prefix, not just `Euro`.
- Fix every existing `OptionsMenu` literal in the GUI's tests and in `main.ts` (`command grep -rn "highlightBold, cursorColor" packages/gui`) so it supplies `codePage`. Tests should use `'bracket'` unless they're about code pages.

- [ ] **Step 4:** `npx vitest run packages/gui` (build core first) should pass, and `npm run typecheck` should be clean.
- [ ] **Step 5: Commit** `gui: Options -> Code Page, from x3270's charsetList, checkboxes marked by page`.

---

### Task 4: Wiring in `main.ts` and `guiPrefs.ts`

**Files:** Modify `packages/gui/src/main.ts` and `packages/gui/src/guiPrefs.ts`. Test in the GUI's prefs test file (`command grep -ln guiPrefsToSave packages/gui/test`).

- [ ] **Step 1: Failing tests** for `guiPrefsToSave` with a `codepage` runtime field:
  1. Runtime `codepage: 'bracket'`, with no argv code page, saves no `codepage` key.
  2. Runtime `codepage: 'cp273'` saves `codepage: 'cp273'`.
  3. With argv `-codepage german` and runtime `'bracket'`, `codepage: 'bracket'` is saved, replacing the saved `german`.
  4. A saved `sbcscgcsgid` from argv is kept exactly as argv had it; it isn't touched by the menu.

- [ ] **Step 2:** See them fail.

- [ ] **Step 3: Implement.**
  - **`guiPrefs.ts`.** `RuntimeOptions` gains `readonly codepage?: string`. In `guiPrefsToSave`, by the scheme's rule:

    ```ts
        if (runtime.codepage !== undefined && (runtime.codepage !== DEFAULT_CODE_PAGE.name || 'codepage' in prefs)) {
          prefs['codepage'] = runtime.codepage;
        }
    ```

    Careful: argv may have used the `-charset` alias. Check how `argvToPrefs` maps `-charset` to the `codepage` key (`frontend/src/prefs.ts`, the `aliases` field), and add a test that argv `-charset german` with runtime `'bracket'` saves `codepage: 'bracket'` and no other key.
  - **`main.ts`.**
    - `optionsMenu()` passes `codePage: session.currentCodePage().name`.
    - Add the handler beside `onScheme`:

      ```ts
            /**
             * OPTIONS -> CODE PAGE (15c): the session reads its screen through the page from now on, typing
             * encodes through it, and the next Query reply carries its CGCSGID. `-sbcscgcsgid`, if given,
             * still applies (x3270 reapplies sbcsCgcsgid on every codepage_init, codepage.c:152-154).
             * NEW-ENVIRON keeps the values from connect time, as x3270's do.
             */
            onCodePage: ifLive((name: string) => {
              const page = withSbcsCgcsgid(resolveCodePage(name), args.sbcsCgcsgid)!;
              session.setCodePage(page);
              refreshOptionsMenu();
              pushAbout();
              if (SEAM_ACTIVE) {
                const marked = codePageMenuStates({ codePage: page.name }).filter((s) => s.checked).map((s) => s.id);
                process.stdout.write(`codepage: ${page.name} marked ${marked.join(',')}\n`);
              }
            }),
      ```

      Read how `onScheme`'s `restyle` repaints. `setCodePage` emits `'screen'`; confirm the GUI redraws on `'screen'`, and if it doesn't, repaint the way `onScheme` does.
    - **About.** `aboutNow` reads `session.currentCodePage()` in place of `args.codePage ?? DEFAULT_CODE_PAGE`.
    - **Save Changed Options.** Add `codepage: session.currentCodePage().name` to the runtime object.
    - Import `resolveCodePage` from `@tn3270/core`, `withSbcsCgcsgid` from `@tn3270/frontend` and `codePageMenuStates` from `./menu.js`, unless they're already imported.

- [ ] **Step 4:** Run `npm run build && npx vitest run packages/gui packages/core packages/frontend`, which should pass, and `npm run typecheck`.
- [ ] **Step 5: Commit** `gui: a Code Page pick switches the session live; About follows it; Save Changed Options saves it`.

---

### Task 5: Drive the menu in Electron (Xvfb)

**Files:** none in the repo, unless a fix is needed. The driver script goes in `~/scratch/cp15c/render/`.

Use the toolchain from `docs/live-testing.md`'s 15c part 2 entry: the LSST stack, `~/micromamba/envs/gui`, Xvfb on `:99`, and Electron launched as `packages/gui/scripts/shot.mjs` launches it. Replay `packages/fixtures/traces/synthetic-code-page-bytes.trace` with `TN3270_GUI_REPLAY`, and drive it with `TN3270_GUI_KEYS`. Read `packages/gui/scripts/keys.mjs` for the step syntax.

- [ ] **Step 1: Prove the checkbox rule before relying on it.** Run:
  1. `menu:codepage:<german index>`
  2. `menu:codepage:<cp870 Polish index>`
  3. `menu:codepage:<the same Polish index>` again, clicking the current item
  4. `menu:codepage:<a Euro entry's index>`
  5. `menu:codepage:1`, back to bracket

  Record each `keys: clicked menu … checked=…` line and each `codepage: … marked …` line. Expected:
  - every clicked item reads `checked=true`, including the re-click of the current one;
  - the `marked` list names exactly the entries for that page, both cp870 indices together;
  - nothing else stays marked.

  If the re-click reads `checked=false`, stop and fix the refresh (re-check after Electron's toggle). That is the Electron behavior the spec says must be driven, not assumed.
- [ ] **Step 2: Screenshots** (`TN3270_GUI_SHOT`) after switching to `greek` and to `thai` from the menu. Read them back: the byte grid must redraw in the new page without a reconnect, and match Task 8 of part 2's per-page shots at the default font. Compare by eye; the window and font are the same.
- [ ] **Step 3: About after a switch.** The keys seam has `menu:about`. Find how About's text is logged under the seam; the Model line is logged in `pushAbout`. If no code page line is logged, add one in the same gated way, `about: Host EBCDIC code page: …`. Assert it shows `cp273 (273)` after picking German.
- [ ] **Step 4: Save Changed Options.** Pick German, then run `menu:save-options` with a fresh `--user-data-dir`. Read the saved `preferences.json` (its path is logged in `prefs: saved …`): it holds `"codepage": "cp273"`. Restart with that profile, open nothing else, and check the session starts in cp273 (About, or the `marked` log at the first menu refresh).
- [ ] **Step 5:** Kill Xvfb by PID, never with `pkill -f`. Write the results down for Task 8's docs. Commit only if a fix was needed: `gui: <what the drive found>`.

---

### Task 6: TUI — combining marks one column wide

**Files:** Modify `packages/tui/src/render.ts` (the `parts.push(cell.hidden ? ' ' : cell.text)` line). Test in `packages/tui/test/render.test.ts`.

- [ ] **Step 1: Failing tests:**
  1. **`cellText`, exported for the test.**
     - A cell whose text is `'ั'` (MAI HAN-AKAT, category Mn) gives `' ั'`.
     - `'ก'` gives `'ก'`.
     - `'A'` gives `'A'`.
     - `'ำ'` (SARA AM, category Lo, not a mark) gives `'ำ'`.
  2. **Through the renderer.** Render a Thai row through the renderer the way the file's existing tests render a screen: a cp1160 screen holding ก, MAI HAN-AKAT (U+0E31), MAI EK (U+0E48) and `A`. Find their bytes from `resolveCodePage('thai')`, not by hand. Then assert the output for that row is ก, space, U+0E31, space, U+0E48, then `A`. Also assert that a positioning escape for the following row still lands at the right column. The point is that a terminal draws exactly as many columns as there are cells.

- [ ] **Step 2:** See them fail.
- [ ] **Step 3: Implement:**

```ts
/**
 * A cell's text for the terminal: a combining mark (Unicode category M) is written after a space, so it
 * takes exactly one column, its own cell's, instead of overlaying the previous cell and shifting every
 * later column left (15c spec section 3). Thai's above and below vowels and tone marks are the cases.
 */
export function cellText(text: string): string {
  return /^\p{M}/u.test(text) ? ` ${text}` : text;
}
```

  The line becomes `parts.push(cell.hidden ? ' ' : cellText(cell.text));`. Check for any other place the TUI writes cell text, such as the keypad and transfer overlays or a copy path (`command grep -n "\.text" packages/tui/src/*.ts`). Apply the same rule only where the text is drawn to the terminal, not where it's copied.
- [ ] **Step 4:** `npx vitest run packages/tui` should pass.
- [ ] **Step 5: Commit** `tui: draw a combining mark after a space, one column wide`.

---

### Task 7: Live checks

These need the user's hosts (VM/370 on `127.0.0.1:3270`) and, for step 4, the user. Ask first. Record each in `docs/live-testing.md`.

- [ ] **Step 1: GUI, connected, switch while connected.**
  1. Use the CLI (as in part 1's live pass) under `-codepage greek` to create `T15CG DATA A` holding Greek text, e.g. `ΑΒΓΔ αβγδ`. First turn CP's line editing off: `CP TERMINAL LINEDEL OFF CHARDEL OFF LINEND OFF ESCAPE OFF`. Part 1's pass found that CP's line-delete is byte 0x4A.
  2. Under Xvfb, start the GUI at the defaults against VM/370, log on, IPL CMS, and run `TYPE T15CG DATA A`. Screenshot: Latin junk.
  3. Pick `Greek (CP 875)` from the menu. Screenshot: the same screen redrawn as Greek, with no reconnect, the connection unchanged, and the cursor where it was.
  4. Press Enter and run `TYPE` again: still Greek.
  5. LOGOFF.

  The keys seam's `wait:` steps are case-sensitive, and CMS echoes in lowercase (part 1's note).
- [ ] **Step 2: TUI, Thai alignment.**
  1. With the CLI under `-codepage thai`, write a CMS file whose line is `กัก|` followed by plain ASCII (`|` marks the column after the Thai).
  2. In the TUI under `-codepage thai`, driven by `packages/tui/scripts/live-drive.py` on a pty, `TYPE` it. Capture the screen through the driver's own screen capture, then check that the characters after the Thai sit in the columns the cell count predicts.
  3. Read the driver to see how it captures; if it reads the raw stream, use a terminal emulator library it already uses, or state the limit honestly.
- [ ] **Step 3: Browser.** Start the web gateway with `-codepage greek` against VM/370. Load the page in the browser harness (`packages/web/scripts/browser-clicks.mjs`; read its usage), `TYPE T15CG DATA A`, and screenshot: Greek drawn from the gateway's atlas.
- [ ] **Step 4: The user's Mac** (owed by the user, step 6 of the spec's live list). Write a short recipe in `docs/live-testing.md`:
  1. open Options → Code Page and check the Euro submenu;
  2. pick German and check its mark moves;
  3. pick Polish and check Polish and Slovenian are both marked;
  4. open About and check its code page line;
  5. run Save Changed Options and relaunch.

  Record it as owed until they run it.
- [ ] **Step 5: Commit** the live-testing entries: `docs: 15c part 3 live pass -- the Code Page menu on VM/370, the TUI's Thai, the browser`.

---

### Task 8: Docs, parity and the full gate

**Files:** `README.md`, `docs/parity/checklist.yaml` (then render), `docs/HANDOFF.md`, `changelog.d/` (the existing 15c fragment, if it's still uncollected).

- [ ] **Step 1: README.** Describe Options → Code Page in the GUI's menu section, in that section's style: x3270's list, the Euro submenu, live, saved by Save Changed Options. Note that the TUI and the gateway take `-codepage` only. Update the 15c *Staging* paragraph: "**Part 3 (front ends) done**".
- [ ] **Step 2: Parity.** Update the `code-page` row:
  - `gui`: add the menu.
  - `gap`: what remains, if anything. The ascii remap is part 4; check whether it's this row's gap or the file-transfer row's, and put it where it belongs.
  - If nothing from the row's `x3270` column is missing (the menu, `-codepage`/`-charset`, `sbcsCgcsgid`) and the GUI witness from Task 7 is recorded, `status: ours`, with the live-testing section as `live`.

  The Mac step is owed; check how other rows record a witness owed on the Mac, and follow it. Render with `node scripts/parity.mjs render`, then run `check` and `gate`, and copy the gate's line. If the row became `ours`, the blocking count drops from 96.
- [ ] **Step 3: changelog fragment.** Under *New features*, the GUI's Options → Code Page menu: live switching, About and Save Changed Options. Under *Bug fixes*, or wherever the fragment's categories fit: the TUI now draws Thai's combining marks in their own column.
- [ ] **Step 4: HANDOFF.** A START HERE entry: what was built, the drive results from Task 5, the live results from Task 7, the Mac step owed, the gate, and the suite count. Next is part 4 (the remap).
- [ ] **Step 5: The full gate:** `npm run build && npm run typecheck && npx vitest run`.
- [ ] **Step 6: Commit** `docs: 15c part 3 -- README, parity, HANDOFF, changelog`.

---

### Task 9: Mutation pass

Only ONE agent works in the checkout. Commit everything first. Apply one mutation at a time; rebuild a package whose `dist` other packages read; run the named tests; revert with `git checkout -- <file>`; and confirm `git status` is clean before the next.

| # | mutation | must fail |
|---|---|---|
| 1 | `codePageMenuStates`: compare `m.name` with `'cp037'` | menu tests (cp870 both, bracket) |
| 2 | `codePageMenuStates`: `checkbox` dropped (radio semantics) | menu tests, and `applyChoiceStates` writing false |
| 3 | `optionsMenu`: Euro items not grouped (all top level) | menu template-shape test |
| 4 | `optionsMenu`: leaf ids by Euro-local index | menu id test |
| 5 | `optionsMenuStates`: omit the code page states | the Task 3 inclusion test |
| 6 | `guiPrefsToSave`: always save `codepage` | prefs test 1 |
| 7 | `guiPrefsToSave`: never save `codepage` | prefs tests 2 and 3 |
| 8 | `onCodePage`: drop `withSbcsCgcsgid` | none in unit tests? If it survives, add a test seam or record why it can't be unit-tested |
| 9 | `cellText`: test `\p{L}` instead of `\p{M}` | TUI tests |
| 10 | `currentCodePage`: return `DEFAULT_CODE_PAGE` | session test |

For any mutation that survives, write the missing test, show it fails under the mutation, revert, and commit the test alone. Mutation 8 lives in `main.ts`, which has no unit tests. If it survives, the right fix is to pull the page construction into a tested helper, e.g. `menuPickPage(name, sbcsCgcsgid)` in `guiPrefs.ts` or a small module, and have `main.ts` call it. Then record the table in HANDOFF and commit.

---

## Self-review (done while writing)

- **Spec section 3 coverage:**
  - GUI menu and marks: Task 3;
  - choosing a page (switch, redraw, save, About): Task 4;
  - works disconnected: Task 4, since `setCodePage` doesn't depend on a connection;
  - command line wins over the preference: unchanged, the existing argv-after-prefs rule;
  - About: Tasks 2 and 4;
  - TUI combining marks: Task 6;
  - web gateway: nothing new in code (all 32 pages since part 1, the atlas since part 2); witnessed in Task 7 step 3;
  - live checks 3 (switch), 4, 5 and 6: Task 7;
  - the Electron checkbox behavior "driven before the plan relies on it": Task 5, step 1.
- **Decision:** both cp870 entries are marked (user). Saving follows Save Changed Options (Task 1 amends the spec; it was a contradiction with B2's convention).
- **Names used across tasks:** `currentCodePage`, `codePageMenuStates`, `OptionsMenu.codePage`, `onCodePage`, `RuntimeOptions.codepage`, `cellText`, and `codepage:<index>`, the same in every task.
