import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The renderer's runtime graph must contain no workspace import.
 *
 * A browser cannot resolve a bare specifier like `@tn3270/core`; there is no bundler. The
 * failure mode is what makes this worth a test: the window goes BLANK WITH NO ERROR, and
 * nothing in the suite notices. `drawList` runs in main for exactly this reason, and this
 * pins the boundary rather than trusting a comment to be read.
 *
 * `import type` is invisible here because it erases at compile time -- which is why this
 * test reads the BUILT javascript rather than the TypeScript source.
 *
 * The walker sees static `import ... from '...'` / `export ... from '...'` and dynamic
 * `import('...')`, in both their relative-specifier (followed into the graph) and
 * `@tn3270/`-specifier (flagged as an offender) forms. It does NOT see a specifier built at
 * runtime from a variable (e.g. `import(pkgName)`) -- no regex can, and catching that would
 * need real bundler-grade analysis, not a text scan.
 */
const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)));
const distDir = join(pkgDir, 'dist');

/** Every local module reachable from an entry point, following relative imports. */
function graphFrom(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*['"](\.[^'"]+)['"]/g)) {
      queue.push(resolvePath(dirname(file), m[1]!));
    }
    for (const m of text.matchAll(/import\(\s*['"](\.[^'"]+)['"]/g)) {
      queue.push(resolvePath(dirname(file), m[1]!));
    }
  }
  return [...seen];
}

describe('the renderer bundle', () => {
  it('was built (run npm run build first)', () => {
    expect(existsSync(join(distDir, 'renderer.js')), `missing ${distDir}/renderer.js`).toBe(true);
  });

  it('imports no workspace package anywhere in its runtime graph', () => {
    const graph = graphFrom(join(distDir, 'renderer.js'));
    // Not `length > 1`: that cannot distinguish "found everything" from "found something",
    // and a walker that silently stopped following edges would still pass it. Naming the
    // real edges means a missed one fails here rather than turning the offender scan below
    // into a scan of nothing.
    expect(graph.some((f) => f.endsWith('keys.js')), 'keys.js not reached').toBe(true);
    expect(graph.some((f) => f.endsWith('blit.js')), 'blit.js not reached').toBe(true);
    // The third real edge. It was `hittest.js` until 2026-10-06, since the renderer hit-tested a
    // keypad click itself; that module went with the canvas keypad, and `selection.js` -- which the
    // copy/paste gesture added -- is now the third thing the renderer reaches. Named for the same
    // reason as the other two: an unnamed edge is one the walker may quietly stop following.
    expect(graph.some((f) => f.endsWith('selection.js')), 'selection.js not reached').toBe(true);
    // The fourth real edge, 2026-11-17: `blinker.ts` owns the 500 ms blink-phase timer `paint`
    // drives. Named for the same reason as the other three.
    expect(graph.some((f) => f.endsWith('blinker.js')), 'blinker.js not reached').toBe(true);
    // The fifth, 2026-12-01 (B3): `tintCache.ts` holds the per-atlas tinted bitmaps. Named for the
    // same reason as the other four.
    expect(graph.some((f) => f.endsWith('tintCache.js')), 'tintCache.js not reached').toBe(true);
    // The sixth, 2026-12-22 (15d): `clickCounter.ts` counts x3270's double and triple clicks.
    // Named for the same reason as the other five.
    expect(graph.some((f) => f.endsWith('clickCounter.js')), 'clickCounter.js not reached').toBe(true);
    // The seventh, 2026-12-27: `statusNotice.ts` draws the status-line notice over the OIA.
    expect(graph.some((f) => f.endsWith('statusNotice.js')), 'statusNotice.js not reached').toBe(true);
    const offenders: string[] = [];
    for (const file of graph) {
      const text = readFileSync(file, 'utf8');
      if (/(?:from|import)\s*['"]@tn3270\//.test(text)) offenders.push(file);
      else if (/import\(\s*['"]@tn3270\//.test(text)) offenders.push(file);
    }
    expect(offenders, 'these run in the renderer and would blank the window').toEqual([]);
  });

  /*
    THE PASTE GATE'S CALL SITE, AND IT IS HERE BECAUSE NOTHING ELSE COULD SEE IT. 2026-10-26.

    `forwardPaste` (`forwardKeys.ts`) will not install its `paste` listener unless the protocol it
    is HANDED is the web gateway's, and 11 unit tests drive that gate directly. What no unit test
    can reach is whether `renderer.ts` hands it the REAL one: the call site touches `location`, so
    it cannot be imported under `environment: 'node'`.

    MEASURED, which is why this exists at all: replacing `protocol: location.protocol` with a
    literal `protocol: 'https:'` and rebuilding leaves THE WHOLE SUITE GREEN -- 110 files, 2602
    tests. That mutant re-arms the hazard the gate was added for, since the Electron GUI's page is
    `file:` and would then install a listener whose `paste` action freezes the main process.

    A TEXT ASSERTION ON THE BUILT ARTIFACT, following the `selection.js` case below, which reads
    `dist/` as text for its own reason. The alternative considered and REJECTED was a `Ctrl+v`
    negative case in `gui/scripts/keys.mjs`, which looked closer to the original measurement and
    is a worse test: MEASURED both ways, it depends on the X11 CLIPBOARD HAVING CONTENT. With an
    empty clipboard the mutant passes it (`ok 21 chords`, because an empty paste is declined
    before any action is sent); with a clipboard primed by a second live Electron it does catch
    the mutant, but by HANGING -- the frozen client ignored SIGTERM and the harness died of
    `ETIMEDOUT` rather than reporting. A check that needs an X selection owner and fails by
    timeout is not one CI can rely on.

    SCOPED TO THE CALL AND NOT TO THE FILE, deliberately, and VERIFIED in both directions rather
    than eyeballed: `renderer.js`'s own comment block contains the words `location.protocol` as
    PROSE, so a bare substring scan PASSES on the mutated call site -- checked, the mutant text
    still matches `/location\.protocol/`. That is the precise mistake the `selection.js` case
    below records under "MATCHED ON THE IMPORT FORM".

    THE BOUND IS `{0,400}?` AND NOT `[^)]*`, which was the first attempt and was wrong: the
    object's own `on:` member is an arrow taking `(type, handler)`, so a no-close-paren class
    cannot reach `protocol:` at all and the assertion FAILED ON A CORRECT BUILD. A counted bound
    keeps the match inside the `forwardPaste({...})` argument -- measured at 210 characters in the
    current emit, so 400 is roughly double -- without caring what punctuation the members contain.
    If a member is ever added that pushes the call past the bound, this goes red on a correct
    build, which is the safe direction to fail in.
  */
  /*
    THE Ctrl-Shift-V CLAIM'S CALL SITE (2026-12-27), for the paste gate's reason above: the call
    touches `location`, so no unit test reaches it, and `claimsPasteChord`'s own tests would stay
    green if the renderer handed it a literal `browserPage: false` -- which would claim the chord
    in a browser on a Mac only if the bridge also had a `platform`, but the GUI-only gate should
    not rest on one of its two halves. And it must come BEFORE `actionForKey`'s null return, or the
    chord is never claimed at all.
  */
  it('hands claimsPasteChord the document\'s protocol and the bridge\'s platform, before actionForKey', () => {
    const text = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const claim = /claimsPasteChord\(e, \{\s*browserPage: isBrowserPage\(location\.protocol\),\s*platform: window\.tn3270\.platform\s*\}\)/
      .exec(text);
    expect(claim, 'renderer.js must call claimsPasteChord with the real protocol and platform').not.toBeNull();
    const fn = text.search(/function pasteByChord\(e\)/);
    expect(fn, 'renderer.js must define pasteByChord').toBeGreaterThan(-1);
    expect(claim!.index).toBeGreaterThan(fn);
    const call = text.indexOf('const action = actionForKey(e)');
    const use = text.indexOf('if (pasteByChord(e))');
    expect(call).toBeGreaterThan(-1);
    expect(use, 'the keydown listener must try pasteByChord').toBeGreaterThan(-1);
    expect(use).toBeLessThan(call);
  });

  it('passes the DOCUMENT\'s protocol into the paste gate, not a literal', () => {
    const text = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    expect(
      /forwardPaste\(\{[\s\S]{0,400}?protocol:\s*location\.protocol/.test(text),
      'renderer.js must pass `location.protocol` to forwardPaste: the gate that keeps a paste '
      + 'action out of the Electron GUI (where it FREEZES the main process) is only real if the '
      + 'renderer hands it the document\'s own protocol. A literal here re-arms that hazard and '
      + 'no other test in the repo can see it.',
    ).toBe(true);
  });

  /*
    THE ORDER OF TWO LINES IS THE WHOLE BEHAVIOR OF COPY, 2026-10-27.

    `renderer.ts`'s keydown listener clears the selection on every CLAIMED key, because a key that
    changes the screen invalidates a highlight drawn over the old text. `requestCopy` is the one
    claimed kind that changes nothing, and it is the one kind that READS the selection -- so it
    must be intercepted BEFORE `clearSelection()`. Below that call it still compiles, still
    typechecks, and copies nothing at all every time: `copySelection()` would find
    `anchor === null` and return false WITHOUT SENDING A FRAME, so the gesture becomes silently
    inert. (That is `copySelection()` and not `__tn3270Copy` -- the global is the Electron menu's
    route and is not on the keydown path at all; both end at the same body, which is why the
    distinction never changes the outcome, only who is to blame.) MEASURED from the outside
    2026-10-27: `browser-clicks.mjs` reported the page sending `[]` and the gateway logging
    nothing.

    A TEXT ASSERTION ON THE BUILT ARTIFACT, following the two cases above, and for the same reason:
    `renderer.ts` touches `window` at module load, so no unit test can import it and observe the
    listener. The ordering is only visible in the emit.

    COMMENTS ARE STRIPPED BEFORE THE SCAN, which is the correction this test's first draft needed.
    The plan proposed a bare `js.indexOf('requestCopy')`, and the arm's OWN comment block explains
    the hazard at length and therefore contains the word `requestCopy` as prose -- several times,
    and ABOVE the code. A bare substring scan would have found that prose, measured its position
    as the "arm", and passed on a build where the arm had been deleted outright. The same mistake
    is recorded under "MATCHED ON THE IMPORT FORM" below and for `location.protocol` above; this is
    its third appearance in this file, which is why the stripper is shared from here on.

    Stripping is safe on THIS emit rather than in general: verified that no string or template
    literal in `renderer.js` contains `//` or an opening block-comment marker, so there is nothing
    for a naive stripper to mistake for a comment. `tsc` emits no minification and renames no
    members, so `action.kind === 'requestCopy'` survives verbatim.

    MATCHED ON THE COMPARISON AND NOT THE BARE WORD, so the thing being pinned is the ARM -- a
    dispatch on the kind -- and not any mention of it.

    WHAT THIS TEST DOES NOT COVER, MEASURED 2026-10-27 RATHER THAN REASONED. It pins an ORDER, so
    it is satisfied by any emit in which the arm precedes a `clearSelection()` -- INCLUDING one
    whose arm is `copySelection(); clearSelection(); return;`. That mutant is a copy that succeeds
    and then destroys the selection, breaking `copySelection`'s "an operator who copies twice gets
    the same text twice" contract, and it left ALL 2614 TESTS IN 110 FILES GREEN, this one among
    them. `web/scripts/browser-clicks.mjs`'s `webCopy` is the only thing that failed: it presses
    the real chord twice over two different clipboard sentinels, which is the assertion an order
    scan cannot make. Stated here so nobody reads this test as cover for selection SURVIVAL -- it
    covers only that the arm is reachable with a selection still in hand.
  */
  it('intercepts requestCopy BEFORE clearSelection, or copy copies nothing', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    // Block comments first, then line comments: the reverse order lets a `//` inside a block
    // comment truncate that block's opening line and leave its body behind as "code".
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');

    const arm = code.search(/action\.kind\s*===\s*['"]requestCopy['"]/);
    expect(
      arm,
      'renderer.js must dispatch on `action.kind === \'requestCopy\'` in the keydown listener: '
      + 'the chord is claimed by actionForKey, applyAction THROWS on the kind (which freezes the '
      + 'Electron main process) and the web gateway refuses it at decode, so a front end that '
      + 'does not consume it here has a broken copy gesture at best.',
    ).toBeGreaterThan(-1);

    const clear = code.indexOf('clearSelection()', arm);
    expect(
      clear,
      'and `clearSelection()` must come AFTER that arm. Below the arm the selection survives the '
      + 'copy; above it the rectangle is destroyed a moment before it is read, and the gesture '
      + 'copies nothing while every type check still passes.',
    ).toBeGreaterThan(arm);
  });

  /*
    SHIFT-INSERT STAYS OFF THE BROWSER'S SOCKET, AND ITS OWN BEHAVIOR SURVIVES. 15d piece C1.

    `actionForKey` claims Shift-Insert as `insertSelection` everywhere, the gateway refuses that
    kind at decode with an `error` frame (blanking the canvas), and only the GUI answers it. So the
    keydown listener returns on it in a browser page -- and must do so BEFORE `e.preventDefault()`,
    or the browser's own Shift-Insert paste is suppressed for nothing. Below the prevent the key
    is still kept off the socket but becomes a dead key; below `sendAction` it is the error frame.
    Neither is visible to a unit test: `renderer.ts` touches `window` at module load.

    MATCHED ON THE WHOLE GUARD, the kind AND the gate, comments stripped as above: a guard that lost
    `isBrowserPage(location.protocol)` would silence Shift-Insert in the GUI too, and a literal
    protocol would make the gate a constant.
  */
  it('returns on insertSelection in a browser page BEFORE preventDefault', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/addEventListener\(\s*['"]keydown['"]/);
    expect(start, 'renderer.js must register a keydown listener').toBeGreaterThan(-1);
    const guard = code.slice(start).search(
      /if\s*\(\s*action\.kind\s*===\s*['"]insertSelection['"]\s*&&\s*isBrowserPage\(\s*location\.protocol\s*\)\s*\)\s*return;/,
    );
    expect(
      guard,
      'the keydown listener must return on `insertSelection` when `isBrowserPage(location.protocol)`: '
      + 'the gateway refuses the kind with an error frame that blanks the canvas.',
    ).toBeGreaterThan(-1);
    const prevent = code.slice(start).indexOf('e.preventDefault()');
    expect(
      prevent,
      'and that return must come BEFORE `e.preventDefault()`, or the browser loses its own '
      + 'Shift-Insert for a key this page then does nothing with.',
    ).toBeGreaterThan(guard);
  });

  /*
    SHIFT-INSERT IN THE GUI LEAVES THE SELECTION ALONE, as x3270's insert-selection does and as the
    middle release already does. 15d piece C1 final review.

    Below the browser guard, the GUI's `insertSelection` is claimed and sent -- and it must be sent
    and RETURNED FROM BEFORE `clearSelection()`, the way `requestCopy` is intercepted above it. Let
    it fall through and every type check still passes while a paste of an empty PRIMARY, which
    sends back no frame, silently drops the operator's highlight and prefetched copy text.

    MATCHED ON THE WHOLE ARM, the bare kind test (not the browser guard, which also names the kind
    and ends in `return;` with no send), its `sendAction(action)` and its `return`, inside the
    keydown listener, comments stripped as above, and then ORDERED against that listener's
    `clearSelection()`.
  */
  it('sends a GUI insertSelection BEFORE clearSelection, so the selection survives', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/addEventListener\(\s*['"]keydown['"]/);
    expect(start, 'renderer.js must register a keydown listener').toBeGreaterThan(-1);
    const listener = code.slice(start);
    const arm = listener.search(
      /if\s*\(\s*action\.kind\s*===\s*['"]insertSelection['"]\s*\)\s*\{\s*window\.tn3270\.sendAction\(\s*action\s*\);\s*return;\s*\}/,
    );
    expect(
      arm,
      'the keydown listener must send `insertSelection` and return in its own arm: x3270\'s '
      + 'insert-selection leaves the selection, and so does the middle release.',
    ).toBeGreaterThan(-1);
    expect(
      listener.indexOf('clearSelection()'),
      'and that arm must come BEFORE the listener\'s `clearSelection()`, or Shift-Insert clears '
      + 'the selection like every other claimed key.',
    ).toBeGreaterThan(arm);
  });

  /*
    THE SELECTION KEYS ARE HANDLED WITH THE SELECTION STILL IN HAND. 15d piece C2.

    Select All, Unselect, Shift-arrow growth and Cut are a renderer-side intent (`selectionKey`),
    and every one reads or keeps the selection -- so, like `requestCopy`, the arm must come BEFORE
    the keydown listener's `clearSelection()`. Below it everything still compiles: growth starts
    over from the cursor every press and Cut finds nothing to copy or blank. Matched on the whole
    arm, comments stripped as above, inside the listener, then ordered against its first
    `clearSelection()`.
  */
  it('handles selectionKey BEFORE clearSelection, so growth and Cut see the selection', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/addEventListener\(\s*['"]keydown['"]/);
    expect(start, 'renderer.js must register a keydown listener').toBeGreaterThan(-1);
    const listener = code.slice(start);
    const arm = listener.search(
      /if\s*\(\s*action\.kind\s*===\s*['"]selectionKey['"]\s*\)\s*\{\s*selectionKey\(\s*action\.op\s*\);\s*return;\s*\}/,
    );
    expect(
      arm,
      'the keydown listener must hand `selectionKey` to `selectionKey(action.op)` and return: the '
      + 'gateway refuses the kind at decode and `applyAction` throws on it.',
    ).toBeGreaterThan(-1);
    expect(
      listener.indexOf('clearSelection()'),
      'and that arm must come BEFORE the listener\'s `clearSelection()`, or Shift-arrows and Cut '
      + 'find the selection already gone.',
    ).toBeGreaterThan(arm);
  });

  /*
    ESCAPE WITH NOTHING SELECTED STAYS THE BROWSER'S. 15d piece C2.

    `actionForKey` raises Unselect for Escape without knowing the selection. With none, the key must
    return UNCLAIMED, BEFORE `e.preventDefault()`, or the page swallows the browser's own Escape
    (leaving full screen) to do nothing. Matched on the whole guard -- kind, op and the
    `selectedRect() === null` test -- so a guard that lost its selection test (and so never claimed
    Escape at all) fails as surely as one moved below the prevent.
  */
  it('returns Escape unclaimed with nothing selected, BEFORE preventDefault', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/addEventListener\(\s*['"]keydown['"]/);
    expect(start, 'renderer.js must register a keydown listener').toBeGreaterThan(-1);
    const listener = code.slice(start);
    const guard = listener.search(
      /if\s*\(\s*action\.kind\s*===\s*['"]selectionKey['"]\s*&&\s*action\.op\s*===\s*['"]none['"]\s*&&\s*selectedRect\(\)\s*===\s*null\s*\)\s*return;/,
    );
    expect(
      guard,
      'the keydown listener must return on Unselect when nothing is selected: the key is the '
      + 'browser\'s then.',
    ).toBeGreaterThan(-1);
    expect(
      listener.indexOf('e.preventDefault()'),
      'and that return must come BEFORE `e.preventDefault()`, or Escape is swallowed for nothing.',
    ).toBeGreaterThan(guard);
  });

  /*
    THE RIGHT BUTTON EXTENDS, SO THE SCREEN CANVAS NEVER OPENS A CONTEXT MENU. 15d piece C2.

    It used to be suppressed only for Ctrl-Shift (the macOS light pen). With the right button now
    extending the selection in both front ends, a menu opening on the press would take the pointer
    and the release. Matched on the whole listener, comments stripped, so a condition reintroduced
    in front of the prevent fails.
  */
  it('suppresses the canvas context menu unconditionally', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    expect(
      /canvas\.addEventListener\(\s*['"]contextmenu['"]\s*,\s*\(e\)\s*=>\s*\{\s*e\.preventDefault\(\);\s*\}\s*\)/.test(code),
      'renderer.js must prevent the canvas\'s `contextmenu` with no condition: the right button '
      + 'extends the selection, and a menu would open over it.',
    ).toBe(true);
  });

  /*
    CUT CLEARS THE SELECTION RIGHT AFTER IT SENDS `cut`. 15d piece C2.

    A REQUIRED GUARD (see `selectionKey`'s docstring in `renderer.ts`): on Linux and Windows the
    GUI's Ctrl+Shift+X accelerator probably fires alongside the keydown, and a second cut while the
    first's cells are being blanked would copy BLANKS over the clipboard. Clearing makes the second
    find nothing selected. Delete the `clearSelection()` and everything still typechecks while the
    double fire destroys the copied text. Scoped to the `cut` arm: the `clearSelection()` must fall
    between its `sendAction({kind: 'cut', ...})` and the arm's `return;`.
  */
  it('clears the selection in the cut arm, after sending cut', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const fn = code.search(/function\s+selectionKey\s*\(/);
    expect(fn, 'renderer.js must declare `selectionKey`').toBeGreaterThan(-1);
    const body = code.slice(fn);
    const send = body.search(/window\.tn3270\.sendAction\([^;]*\{\s*kind:\s*['"]cut['"]\s*,\s*rect\s*[,}][^;]*\);/);
    expect(send, '`selectionKey` must send `{kind: \'cut\', rect}`').toBeGreaterThan(-1);
    const ret = body.indexOf('return;', send);
    const clear = body.indexOf('clearSelection()', send);
    expect(ret, 'the cut arm must end in a `return;`').toBeGreaterThan(send);
    expect(
      clear > send && clear < ret,
      'the cut arm must call `clearSelection()` after `sendAction({kind:\'cut\'})` and before its '
      + '`return;`: a second, doubled Cut must find nothing selected, or it copies the blanks.',
    ).toBe(true);
  });

  /*
    IN THE BROWSER, CUT BLANKS ONLY AFTER A CONFIRMED COPY. 15d piece C2, the user's rule that Cut
    must never lose text.

    The browser's fallback copy is asynchronous and can fail after the fact on a plain-`http` page,
    so `cut` may be sent only when `copyByChord()` reported a confirmed write (next test). Pinned
    STRUCTURALLY inside `selectionKey`: the value of `copyByChord()` is kept in a variable, a guard
    `if (isBrowserPage(location.protocol) && !<that variable>) { ... return; }` follows it, and the
    `cut` send comes only AFTER that guard. Sending unconditionally -- dropping the guard, ignoring the
    result, or sending above the guard -- fails one of the three. The guard's body must show the
    notice ON THE STATUS LINE (`showNotice`, since 2026-12-27; `paintMessage` blacked out the very
    selection the notice asks you to Cut again) and must not send `cut` itself.
  */
  it('sends a browser cut only after copyByChord confirmed the copy', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const fn = code.search(/function\s+selectionKey\s*\(/);
    expect(fn, 'renderer.js must declare `selectionKey`').toBeGreaterThan(-1);
    const body = code.slice(fn);
    // 15d C2 review: `copyByChord()` returns the confirmed TEXT (or undefined), and an empty
    // answer (`copyCache.answeredEmpty`) counts as a confirmed '' -- see the next test.
    const kept = /const\s+(\w+)\s*=\s*copyCache\.answeredEmpty\(\s*rect\s*\)\s*\?\s*''\s*:\s*copyByChord\(\);/.exec(body);
    expect(kept, 'the cut arm must keep `copyByChord()`\'s result in a const').not.toBeNull();
    const name = kept![1]!;
    const guard = new RegExp(
      String.raw`if\s*\(\s*isBrowserPage\(\s*location\.protocol\s*\)\s*&&\s*${name}\s*===\s*undefined\s*\)\s*\{([\s\S]*?)return;\s*\}`,
    ).exec(body.slice(kept!.index));
    expect(
      guard,
      `the cut arm must return when \`isBrowserPage(location.protocol) && ${name} === undefined\`: an unconfirmed `
      + 'browser copy may still fail, and blanking then loses the operator\'s text.',
    ).not.toBeNull();
    expect(guard![1], 'the unconfirmed branch must show the notice').toMatch(/showNotice\(\s*CUT_NOT_CONFIRMED\s*\)/);
    expect(guard![1], 'on the status line, not over the screen').not.toMatch(/paintMessage\(/);
    expect(guard![1], 'and must not send `cut`').not.toMatch(/kind:\s*['"]cut['"]/);
    const guardEnd = kept!.index + guard!.index + guard![0].length;
    const send = body.search(/window\.tn3270\.sendAction\([^;]*kind:\s*['"]cut['"]/);
    expect(send, 'and the `cut` send must come AFTER that guard').toBeGreaterThanOrEqual(guardEnd);
    // THE CUT CARRIES WHAT WAS COPIED (15d C2 review), so the gateway can refuse a changed screen:
    // the send is `{kind:'cut', rect, text: <that const>}` whenever it is defined.
    expect(body.slice(send, body.indexOf(';', send)), 'the cut must carry the copied text').toMatch(
      new RegExp(String.raw`${name}\s*===\s*undefined\s*\?\s*\{\s*kind:\s*['"]cut['"],\s*rect\s*\}\s*:\s*\{\s*kind:\s*['"]cut['"],\s*rect,\s*text:\s*${name}\s*\}`),
    );
  });

  /*
    ONE MORE CUT RULE, 15d C2 review: an EMPTY answer confirms. The cache does not hold '', so
    without the `answeredEmpty` branch (pinned in the test above) a blank selection could never be
    Cut (`browser-clicks.mjs`'s `webCutEmpty`). (A second rule here until 2026-12-28 -- a confirmed
    Cut clearing a pending, UNDRAWN `CUT_NOT_CONFIRMED` -- went with the "copy failed" message that
    could cover that notice: a browser Cut is a keystroke, whose `dismissNotice` takes a drawn
    notice down first, and nothing leaves one undrawn now. `webCutStaleNotice` still drives the
    sequence, a confirmed Cut after a refused copy, and finds no notice left.)
  */
  /*
    A FINISHED SELECTION ENDS ANY HELD DRAG, LEFT OR RIGHT (15d C2 review). `setSelection` -- Select
    All, Shift-arrows, a double- or triple-click's answer -- replaces whatever the mouse was
    building, so the drag's next `mousemove` must not overwrite it: `right = null` and
    `dragging = false` both, before the selection is shown. `browser-clicks.mjs`'s
    `webSelectAllMidDrag` is the screen-level witness.
  */
  it('setSelection ends a held left drag and a right extend before it shows the selection', () => {
    const code = readFileSync(join(distDir, 'renderer.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const at = code.search(/function\s+setSelection\s*\(/);
    expect(at, 'renderer.js must declare `setSelection`').toBeGreaterThan(-1);
    const body = code.slice(at, code.indexOf('\n}', at));
    const show = body.search(/showSelection\(/);
    for (const end of [/right\s*=\s*null;/, /dragging\s*=\s*false;/]) {
      const i = body.search(end);
      expect(i, `setSelection must set ${end.source}`).toBeGreaterThan(-1);
      expect(i, `and before showSelection`).toBeLessThan(show);
    }
  });

  /*
    THE CONFIRMATION IS THE WRITE ITSELF, NOT THE LISTENER TAKING THE EVENT. 15d piece C2 review.

    `forwardCopy` calls `onHandled` (`copyHandled`) BEFORE it checks `clipboardData` and the text,
    and falls back to the async copy when either is missing -- so a `copyByChord` that returned
    `copyHandled` would confirm a copy that can still fail, and the browser's Cut would blank after
    it. `onCopied` runs only after `setData` and `preventDefault`. Pinned on both ends: the
    `forwardCopy` call's `onCopied` sets `copyConfirmed = true`, and `copyByChord` returns
    `copyConfirmed` from its `copyHandled` branch, never `copyHandled`. And `copyConfirmed = true`
    appears exactly once, so setting it in `onHandled` too (a mutant that survived the first draft
    of this pin) fails.
  */
  it('confirms a copy on onCopied (the write), not on onHandled', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    expect(
      /forwardCopy\(\{[\s\S]{0,600}?onCopied:\s*\(\)\s*=>\s*\{\s*copyConfirmed\s*=\s*true;/.test(code),
      'forwardCopy\'s `onCopied` must set `copyConfirmed = true`: it is the only callback that runs '
      + 'after the text was actually set on the clipboard event.',
    ).toBe(true);
    expect(
      [...code.matchAll(/copyConfirmed\s*=\s*true/g)].length,
      '`copyConfirmed = true` must appear ONLY in `onCopied`: set anywhere else (`onHandled`, say) '
      + 'it confirms a copy whose write is not yet known.',
    ).toBe(1);
    const fn = code.search(/function\s+copyByChord\s*\(/);
    expect(fn, 'renderer.js must declare `copyByChord`').toBeGreaterThan(-1);
    const body = code.slice(fn, code.indexOf('\n}', fn));
    expect(body, 'copyByChord must reset `copyConfirmed` before execCommand').toMatch(
      /copyConfirmed\s*=\s*false;[\s\S]*execCommand\(/,
    );
    expect(body, 'and return the text only when it is set, from the handled branch').toMatch(
      /if\s*\(\s*copyHandled\s*\)\s*return\s+copyConfirmed\s*\?\s*cached\s*:\s*undefined\s*;/,
    );
    expect(body, 'never `copyHandled`, which is set before the write is known').not.toMatch(
      /return\s+copyHandled\b/,
    );
  });

  /*
    THE BLINK TICK MUST NOT REPAINT OVER AN ERROR MESSAGE, 2026-11-17 review finding.

    `paint(last)` draws the SCREEN; `onError` draws its message over the canvas through
    `paintMessage`, which never touches `last` (see `errored`'s own docstring in `renderer.ts`). A
    repaint with no gate, firing twice a second from the blink timer whenever the last screen had a
    blinking cell, paints that stale screen right back over the message -- which is exactly the
    trap `errored` exists to close for the keypad/mousedown guard, reopened here. (Until 2026-12-28
    the "copy failed" report was painted the same way; it is a status-line notice now, which
    `paint` itself draws.)

    A SOURCE-TEXT ASSERTION ON THE BUILT ARTIFACT, following the two cases above, for the same
    reason: `renderer.ts` touches `window` at module load, so no unit test can import it and drive
    the timer. Comments are stripped first so this cannot match the surrounding docstring's own
    prose about the gate, the same correction `requestCopy` above needed.
  */
  it('gates the blinker\'s repaint on `!errored`, so it cannot paint over a message', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    expect(
      /repaint:\s*\(\)\s*=>\s*\{\s*if\s*\(\s*!errored\s*&&\s*last\s*!==\s*undefined\s*\)/.test(code),
      'renderer.js must gate the blinker\'s repaint callback on `!errored` before calling '
      + '`paint(last)`: without it, the 500 ms blink tick repaints the stale screen over whatever '
      + '`onError` painted, on a two-per-second clock, for as long as that '
      + 'screen had a blinking cell.',
    ).toBe(true);
  });

  /*
    A NEW ATLAS MUST DROP THE TINT CACHE, BEFORE IT REPAINTS. 2026-12-01 (B3).

    `tintCache.test.ts` proves `reset()` does its job. What it cannot see is whether `renderer.ts`
    CALLS it: the cache is keyed by color alone, so an `onAtlas` without the reset keeps every
    color already drawn on the OLD font's bitmap after a font switch. The pixels are wrong for good,
    with no error, and every unit test stays green. The reset must also come BEFORE
    `paint(last)`, or that repaint blits the stale bitmaps once more.

    A TEXT ASSERTION ON THE BUILT ARTIFACT, like the three cases above and for the same reason:
    `renderer.ts` touches `window` at module load. Comments are stripped first (none of the prose
    today falls inside the slice, but the comment above the handler names `tints` and `reset`, and
    a comment added inside the handler would satisfy a raw scan). The slice runs from `.onAtlas(`
    to the handler's first `});`. The only `.onAtlas(` left in code is the call, because
    `declare global` erases. The screen-level witness is `gui/scripts/font-ladder.mjs` (B3 Task 13).
  */
  it('resets the tint cache in onAtlas, before the repaint', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/\.onAtlas\(/);
    expect(start, 'renderer.js must register an onAtlas handler').toBeGreaterThan(-1);
    const body = code.slice(start, code.indexOf('});', start));
    const reset = body.indexOf('tints.reset()');
    expect(
      reset,
      'onAtlas must call `tints.reset()`: the tint cache is keyed by color alone, so without it a '
      + 'font switch keeps drawing every color already used from the OLD font\'s bitmap.',
    ).toBeGreaterThan(-1);
    expect(
      body.indexOf('paint(last)'),
      'and the reset must come BEFORE `paint(last)`, or that repaint blits the old bitmaps.',
    ).toBeGreaterThan(reset);
  });

  /*
    THE STATUS-LINE NOTICE, 2026-12-27. Paste and cut warnings went through `onError`, which blacked
    the screen out, and the frame that always follows them cleared `errored` and repainted at once:
    the warning was never readable. `notice` is drawn by `paint` and kept across frames. Pinned on
    the BUILT ARTIFACT for the cases above' reason (`renderer.ts` touches `window` at load, so no
    test can import it); `web/scripts/browser-clicks.mjs`'s `webCutNotice` and `webOverlayPaste`
    are the screen-level witnesses, reading the notice's amber back out of the canvas pixels.
  */
  describe('the status-line notice', () => {
    const code = (): string => readFileSync(join(distDir, 'renderer.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    /** The text of `function <name>(` up to the first line that is exactly `}`. */
    const fnBody = (c: string, name: string): string => {
      const at = c.search(new RegExp(String.raw`function\s+${name}\s*\(`));
      expect(at, `renderer.js must declare \`${name}\``).toBeGreaterThan(-1);
      return c.slice(at, c.indexOf('\n}', at));
    };

    it('is NOT cleared by a frame: onFrame never assigns `notice`', () => {
      const c = code();
      const start = c.search(/\.onFrame\(/);
      expect(start, 'renderer.js must register an onFrame handler').toBeGreaterThan(-1);
      const body = c.slice(start, c.indexOf('});', start));
      expect(body, 'onFrame must still paint the frame').toMatch(/paint\(list\)/);
      expect(
        body,
        'onFrame must not touch `notice`: a paste or cut ALWAYS answers with a frame after its '
        + 'warning, so clearing it there takes the warning down unread -- the defect this fixed.',
      ).not.toMatch(/\bnotice\b|dismissNotice/);
    });

    it('is drawn by paint, after the OIA blit, gated on `notice !== null`', () => {
      const body = fnBody(code(), 'paint');
      const oia = body.search(/blit\(ctx,\s*\{\s*cells:\s*list\.oia\.cells/);
      const draw = body.search(/if\s*\(\s*notice\s*!==\s*null\s*\)\s*\{?\s*drawNotice\(/);
      expect(oia, 'paint must blit the OIA').toBeGreaterThan(-1);
      expect(draw, 'paint must draw the notice when there is one').toBeGreaterThan(-1);
      expect(draw, 'and AFTER the OIA blit, or the OIA paints over it').toBeGreaterThan(oia);
    });

    it('showNotice and dismissNotice never set `errored` or touch the selection', () => {
      for (const name of ['showNotice', 'dismissNotice']) {
        const body = fnBody(code(), name);
        expect(body, `${name} must not set errored`).not.toMatch(/errored\s*=/);
        expect(body, `${name} must not paint a message`).not.toMatch(/paintMessage\(/);
        expect(body, `${name} must not clear the selection`).not.toMatch(/clearSelection\(|anchor\s*=|focus\s*=/);
      }
      expect(fnBody(code(), 'showNotice'), 'showNotice must set the notice').toMatch(/notice\s*=\s*message/);
      expect(fnBody(code(), 'dismissNotice'), 'dismissNotice must clear it').toMatch(/notice\s*=\s*null/);
    });

    /*
      NEVER DISMISSED UNSEEN (review finding, 2026-12-27). `noticeDrawn` is set where `paint` draws
      it, reset by `showNotice`, and `dismissNotice` returns while it is false. The finding was a
      notice stored undrawn under a full-screen "copy failed" message; since 2026-12-28 nothing
      covers a notice (next test), so this guards only the time before the first frame.
    */
    it('is never dismissed before it was drawn: dismissNotice returns while !noticeDrawn', () => {
      const c = code();
      expect(fnBody(c, 'dismissNotice')).toMatch(
        /^function\s+dismissNotice\s*\(\)\s*\{\s*if\s*\(\s*notice\s*===\s*null\s*\|\|\s*!noticeDrawn\s*\)\s*return;/,
      );
      expect(fnBody(c, 'paint'), 'paint must mark the notice drawn, right after drawing it').toMatch(
        /drawNotice\([^;]*\);\s*noticeDrawn\s*=\s*true;/,
      );
      expect(fnBody(c, 'showNotice'), 'a new notice has not been drawn yet').toMatch(
        /notice\s*=\s*message;\s*noticeDrawn\s*=\s*false;/,
      );
      expect([...c.matchAll(/noticeDrawn\s*=\s*true/g)].length, 'set ONLY where paint draws it').toBe(1);
    });

    /*
      NOTHING COVERS A NOTICE, 2026-12-28: the one full-screen painter, `paintMessage`, is reached
      only by `onError` -- which clears `notice` before it paints -- and by the resize repaint of
      that same error; `showNotice` refuses while `errored` is set, and otherwise repaints at once.
      Which is why `paintMessage` no longer resets `noticeDrawn`.
    */
    it('cannot be covered by a message: onError clears it first, showNotice refuses while errored', () => {
      const c = code();
      expect(fnBody(c, 'showNotice'), 'showNotice must refuse while any message is up, then repaint').toMatch(
        /^function\s+showNotice\s*\(message\)\s*\{\s*if\s*\(\s*errored\s*\)\s*return;\s*notice\s*=\s*message;\s*noticeDrawn\s*=\s*false;\s*if\s*\(\s*last\s*!==\s*undefined\s*\)\s*paint\(last\);/,
      );
      const start = c.search(/\.onError\(/);
      const body = c.slice(start, c.indexOf('});', start));
      const cleared = body.search(/notice\s*=\s*null/);
      expect(cleared, 'onError must clear the notice').toBeGreaterThan(-1);
      expect(body.search(/paintMessage\(/), 'BEFORE it paints its message').toBeGreaterThan(cleared);
      expect([...c.matchAll(/paintMessage\(/g)].length,
        'paintMessage: its declaration, onError and the resize listener, nothing else').toBe(3);
      expect(c, 'and the full-screen copy notice\'s flag is gone').not.toMatch(/\bnoticeOnly\b/);
    });

    /*
      THE BROWSER'S "COPY FAILED" IS A STATUS-LINE NOTICE, 2026-12-28. `bridgecore.ts` hands
      `onCopyText`'s report to `onNotice`, which reaches `showNotice` (the pin below); the renderer
      has no `onCopyFailed` handler left, so nothing can paint it full screen. A successful cached
      copy takes the notice down (`onCopied`), for the browser's Edit > Copy, which has no keystroke
      to do it. `browser-clicks.mjs`'s `webCopyRetry` is the screen-level witness.
    */
    it('has no copy-failed painter: no onCopyFailed, and a cached copy dismisses the notice', () => {
      const c = code();
      expect(c, 'no onCopyFailed handler').not.toMatch(/onCopyFailed/);
      expect(c, 'onCopied confirms the copy, then takes the notice down').toMatch(
        /onCopied:\s*\(\)\s*=>\s*\{\s*copyConfirmed\s*=\s*true;\s*dismissNotice\(\);\s*\}/,
      );
    });

    it('a real error supersedes it: onError clears `notice`', () => {
      const c = code();
      const start = c.search(/\.onError\(/);
      const body = c.slice(start, c.indexOf('});', start));
      expect(body).toMatch(/notice\s*=\s*null/);
    });

    it('the next keystroke (not a bare modifier) and the next canvas press dismiss it, FIRST', () => {
      const c = code();
      const key = c.search(/addEventListener\(\s*['"]keydown['"]/);
      const keyBody = c.slice(key, key + 400);
      expect(keyBody, 'the keydown listener must open with the dismissal').toMatch(
        /^addEventListener\(\s*['"]keydown['"],\s*\(e\)\s*=>\s*\{\s*if\s*\(\s*!isBareModifier\(\s*e\.key\s*\)\s*\)\s*dismissNotice\(\);/,
      );
      const press = c.search(/canvas\.addEventListener\(\s*['"]mousedown['"]/);
      expect(c.slice(press, press + 200), 'the canvas mousedown must open with the dismissal').toMatch(
        /^canvas\.addEventListener\(\s*['"]mousedown['"],\s*\(e\)\s*=>\s*\{\s*dismissNotice\(\);/,
      );
    });

    it('the bridge feeds it, and the renderer-local warnings use it rather than paintMessage', () => {
      const c = code();
      expect(c).toMatch(/window\.tn3270\.onNotice\?\.\(\s*\(message\)\s*=>\s*\{\s*showNotice\(message\);/);
      expect(c, 'a blocked popup goes on the status line').toMatch(/showNotice\(`popup blocked: \$\{url\}`\)/);
      expect(c, 'and is not painted over the screen').not.toMatch(/paintMessage\(`popup blocked/);
    });
  });

  it('confirms drawlist.js is NOT in that graph, since it imports core and frontend', () => {
    // This is implied by the offender scan above, since drawlist.js's own @tn3270/core import
    // would already be caught if drawlist.js ever entered the graph. It earns its place anyway:
    // if it fails, it names the regression precisely -- palette or draw-list work moved into
    // the renderer -- rather than leaving whoever broke it to work backward from a generic
    // offender list.
    const graph = graphFrom(join(distDir, 'renderer.js'));
    expect(graph.some((f) => f.endsWith('drawlist.js'))).toBe(false);
  });

  it('can import selection.js, whose whole graph is itself', () => {
    /*
      THIS TEST WAS ABOUT `hittest.js` UNTIL 2026-10-06, and the property it pins is worth keeping
      even though its subject changed. The keypad's hit test was the one part of `keypad.ts` the
      RENDERER needed, and importing it from `keypad.js` would have pulled in `drawlist.js`,
      `@tn3270/core` and `@tn3270/frontend` -- MEASURED during review, when both assertions failed.
      It therefore lived in its own module whose only import was an erasing `import type`.

      `selection.js` is in exactly that position now: the renderer needs `normalizeRect` and
      `movedPastThreshold`, its only import is `import type { ResolvedCell }`, and taking them from the
      barrel instead would blank the window. The point of pinning it HERE rather than trusting the
      offender scan above is that the scan reports a generic list, where this names the module --
      and that it fails as a RED TEST rather than as a blank window.
    */
    const graph = graphFrom(join(distDir, 'selection.js'));
    // `relative`, not a `${distDir}/` prefix: on Windows the separator is `\\` (first Windows CI run).
    expect(graph.map((f) => relative(distDir, f))).toEqual(['selection.js']);
    // MATCHED ON THE IMPORT FORM, not on the bare string `@tn3270/`, and that is a correction the
    // switch of subject forced: `selection.js`'s own docstring EXPLAINS the hazard and so contains
    // `@tn3270/core` as prose. The old `hittest.js` happened not to mention it, so a substring
    // test passed there and would fail here for the wrong reason -- rejecting a file whose only
    // offense is documenting the rule it obeys.
    const text = readFileSync(join(distDir, 'selection.js'), 'utf8');
    const specifiers = [...text.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(specifiers, 'selection.js must import nothing at runtime').toEqual([]);
  });
});
