import { describe, it, expect } from 'vitest';
import { inflateSync } from 'node:zlib';
import { PA_AIDS, PF_AIDS } from '@tn3270/core';
import type { DrawCell } from '@tn3270/canvas';
import { encodeServerMessage, decodeClientMessage, type ServerMessage } from '../src/protocol.js';

/**
 * A realistic screenful of cells: EVERY field `DrawCell` declares, because a test object that
 * omits half the shape is weak evidence about how the real thing compresses. The plan's version
 * carried only `x, y, glyph, fg, bg` and hid the gap behind `as never`.
 */
function screenful(): DrawCell[] {
  return Array.from({ length: 1920 }, (_, i) => ({
    x: (i % 80) * 9,
    y: Math.floor(i / 80) * 14,
    glyph: 64,
    fg: [0, 255, 0] as const,
    bg: [0, 0, 0] as const,
    cursor: i === 0,
    underline: false,
    blink: false,
    intensify: false,
  }));
}

describe('encodeServerMessage', () => {
  it('emits a ZLIB-wrapped deflate stream, because that is what the browser expects', () => {
    // MEASURED: DecompressionStream('deflate') wants RFC 1950, which zlib.deflateSync emits.
    // deflateRawSync emits RFC 1951, which has NO header -- its leading bytes are compressed data
    // (measured `ab 56` for this payload but `4b 04` for "a", so the `ab a8` quoted elsewhere is
    // payload-specific rather than a signature) -- and would need 'deflate-raw'. Mismatch these and
    // EVERY frame silently fails to inflate in the browser.
    const out = encodeServerMessage({ kind: 'error', message: 'x' });
    expect(out[0]).toBe(0x78);
    // This pins the FORMAT, not the compression LEVEL. MEASURED: the second byte is 01/5e/9c/da for
    // levels 0/1/6/9, so `toBe(0x9c)` would break on a level change that still emits perfectly
    // valid zlib. RFC 1950's FCHECK rule is level-independent: CMF*256 + FLG must be a multiple of
    // 31. VERIFIED to still catch the trap this test exists for -- under deflateRawSync this
    // assertion fails on its own (0xab56 = 43862, which is 28 mod 31), not just via the byte above.
    expect((out[0]! * 256 + out[1]!) % 31).toBe(0);
  });

  it('round-trips a frame message', () => {
    const msg = { kind: 'frame' as const, list: { width: 2, height: 3, cells: [] } };
    expect(JSON.parse(inflateSync(encodeServerMessage(msg)).toString())).toEqual(msg);
  });

  it("round-trips copyText, which carries the operator's own copied text", () => {
    /*
      PLAIN JSON, NO BASE64 BRANCH: unlike `atlas`'s `coverage` and `transferData`'s `bytes`, which
      are byte arrays JSON cannot hold, this payload is already a STRING. A branch for it would be
      a third convention in `encodeServerMessage` for no reason, and the `wire` expression there
      names the two kinds that need one -- so a new one must be absent from it on purpose.

      INTERIOR SPACES ARE THE PART WORTH PINNING. `extractText` trims trailing whitespace per line
      but keeps interior runs, because those carry a panel's column alignment; a transport that
      collapsed them would make a copied column paste wrong. The double space here is that, and it
      survives `JSON.stringify` and `deflateSync` intact.
    */
    const buf = encodeServerMessage({ kind: 'copyText', text: 'HELLO  WORLD' });
    const back = JSON.parse(inflateSync(buf).toString()) as Record<string, unknown>;
    expect(back['kind']).toBe('copyText');
    expect(back['text']).toBe('HELLO  WORLD');
    // AND NOTHING ELSE, which is what says it took no base64 detour: the two kinds that do get a
    // branch in `encodeServerMessage` arrive with a field whose type CHANGED on the wire.
    expect(Object.keys(back).sort()).toEqual(['kind', 'text']);
  });

  it('round-trips a multi-line copyText, since a rectangle is usually several rows', () => {
    // NEWLINE-JOINED, which is `extractText`'s output shape for any rect taller than one row --
    // and the one character in this payload a transport could plausibly mangle.
    const msg = { kind: 'copyText' as const, text: 'ROW ONE\nROW TWO\n' };
    expect(JSON.parse(inflateSync(encodeServerMessage(msg)).toString())).toEqual(msg);
  });

  it("round-trips alarm, the host's WCC sound-alarm bit forwarded to the browser", () => {
    const visual: ServerMessage = { kind: 'alarm', visual: true };
    expect(JSON.parse(inflateSync(encodeServerMessage(visual)).toString())).toEqual(visual);
    const audible: ServerMessage = { kind: 'alarm', visual: false };
    expect(JSON.parse(inflateSync(encodeServerMessage(audible)).toString())).toEqual(audible);
  });

  it('encodes a notice as plain JSON with exactly kind and message', () => {
    const msg: ServerMessage = { kind: 'notice', message: 'paste stopped: reached the last row' };
    const back = JSON.parse(inflateSync(encodeServerMessage(msg)).toString()) as Record<string, unknown>;
    expect(back).toEqual(msg);
    expect(Object.keys(back).sort()).toEqual(['kind', 'message']);
  });

  it('encodes a select answer as plain JSON with exactly kind, rect and gen', () => {
    const rect = { top: 1, left: 1, bottom: 1, right: 6 };
    const back = JSON.parse(inflateSync(encodeServerMessage({ kind: 'select', rect, gen: 7 })).toString()) as Record<string, unknown>;
    expect(back).toEqual({ kind: 'select', rect, gen: 7 });
    expect(Object.keys(back).sort()).toEqual(['gen', 'kind', 'rect']);
  });

  /*
    `url` (15d piece C2, 2026-12-27): present on the wire only when `main.ts` put one on the
    message (`outcome.url !== undefined`); absent above carries no `url` key at all, which is the
    property that matters -- a stray `url: undefined` would still round-trip through `toEqual` but
    would not match `Object.keys`.
  */
  it('encodes a select answer with a url when one is given', () => {
    const rect = { top: 0, left: 5, bottom: 0, right: 25 };
    const back = JSON.parse(inflateSync(
      encodeServerMessage({ kind: 'select', rect, gen: 9, url: 'https://example.com/x' }),
    ).toString()) as Record<string, unknown>;
    expect(back).toEqual({ kind: 'select', rect, gen: 9, url: 'https://example.com/x' });
    expect(Object.keys(back).sort()).toEqual(['gen', 'kind', 'rect', 'url']);
  });

  it('compresses a realistic frame by more than 20x', () => {
    // The measured figure is 237220 -> 6760 for a 24x80 screen. This asserts the PROPERTY that
    // makes full frames acceptable over a network, without pinning an exact byte count that a
    // zlib upgrade could legitimately change.
    const list = { width: 720, height: 350, cells: screenful() };
    const raw = JSON.stringify({ kind: 'frame', list });
    const enc = encodeServerMessage({ kind: 'frame', list });
    expect(raw.length / enc.length).toBeGreaterThan(20);
  });

  it('round-trips selectionText, the prefetched answer to a selection', () => {
    const msg: ServerMessage = { kind: 'selectionText', seq: 7, text: ' MENU\n OPTION ===>' };
    const back = JSON.parse(inflateSync(encodeServerMessage(msg)).toString());
    expect(back).toEqual({ kind: 'selectionText', seq: 7, text: ' MENU\n OPTION ===>' });
  });

  it('sends the atlas coverage as base64, since JSON cannot hold bytes', () => {
    const enc = encodeServerMessage({
      kind: 'atlas',
      geometry: { cellWidth: 9, cellHeight: 14, cols: 16, index: {} },
      coverage: new Uint8Array([1, 2, 250]),
      blank: [0, 1],
    });
    const back: unknown = JSON.parse(inflateSync(enc).toString());
    const obj = back as { coverage: unknown; blank: unknown };
    expect(obj.coverage).toBe(Buffer.from([1, 2, 250]).toString('base64'));
    expect(obj.blank).toEqual([0, 1]);
  });
});

describe('decodeClientMessage', () => {
  it('accepts hello with and without a session id', () => {
    expect(decodeClientMessage('{"kind":"hello"}')).toEqual({ kind: 'hello' });
    expect(decodeClientMessage('{"kind":"hello","sessionId":"abc"}'))
      .toEqual({ kind: 'hello', sessionId: 'abc' });
  });

  it('accepts an action', () => {
    expect(decodeClientMessage('{"kind":"action","action":{"kind":"enter"}}'))
      .toEqual({ kind: 'action', action: { kind: 'enter' } });
  });

  it('REFUSES a quit action, which a browser must not be able to do to the gateway', () => {
    // The bridge intercepts quit and closes its own socket. This is defense in depth, because the
    // bridge is served code and a client is not obliged to run it.
    expect(() => decodeClientMessage('{"kind":"action","action":{"kind":"quit"}}'))
      .toThrow(/quit/i);
  });

  it('REFUSES requestCopy, whose rect only the browser has, and says so', () => {
    /*
      THE SECOND MEMBER OF THE REFUSAL LIST, 2026-10-27, and the REASON is what this case pins --
      `integration.test.ts`'s loop can only assert that the message names the kind, which a
      superseded refusal would do just as well.

      ITS REASON IS NOT THE ONE THE THREE ACCEPTANCES BELOW OUTGREW. `transferForm`, `copy` and
      `paste` were each refused over WHOSE MACHINE the result landed on, and each was freed by
      making the socket carry the stranded thing. `requestCopy` carries NO FIELDS: the rectangle is
      the whole of what a copy needs, it lives in `canvas/src/renderer.ts`'s module-level
      `anchor`/`focus`, and only the browser holds it -- so there is nothing a future message could
      carry here. The renderer converts this kind to a real `copy` and THAT is what crosses the
      socket.

      `/selection/` AND NOT `/requestCopy/`, AND THAT WAS MEASURED HERE RATHER THAN INHERITED FROM
      THE SIBLING REFUSALS' NOTES. Replacing the throw with a call to a nonexistent method on the
      action -- an accidental crash in place of the deliberate refusal -- makes this case report
      `expected [Function] to throw error matching /selection/ but got 'action.requestCopy is not a
      function'`. The loose pattern would have PASSED against that; this one does not. Note the
      refusal message must still NAME the kind for `integration.test.ts`'s `REFUSED` loop, which
      asserts `toContain(kind)` -- so the message carries both and each test pins its own half.
    */
    expect(() => decodeClientMessage('{"kind":"action","action":{"kind":"requestCopy"}}'))
      .toThrow(/selection/);
  });

  it('REFUSES insertSelection, well-formed or not: the browser pastes through its own paste event', () => {
    // The REASON is pinned, as `requestCopy`'s is; the integration loop only checks the kind is
    // named. A malformed `margin` gets the same refusal, so the shape check is never what answers.
    for (const margin of ['true', 'false', '"yes"']) {
      expect(() => decodeClientMessage(
        `{"kind":"action","action":{"kind":"insertSelection","margin":${margin}}}`))
        .toThrow('insertSelection is not accepted from a client: the browser pastes through its own paste event');
    }
  });

  it('REFUSES selectionKey, well-formed or not: the browser holds the selection (15d piece C2)', () => {
    // `requestCopy`'s reason, pinned in full; a malformed `op` gets the same refusal, so the shape
    // check is never what answers.
    for (const op of ['"all"', '"cut"', '"bogus"', '7']) {
      expect(() => decodeClientMessage(
        `{"kind":"action","action":{"kind":"selectionKey","op":${op}}}`))
        .toThrow('selectionKey is not accepted from a client: the browser holds the selection');
    }
    expect(() => decodeClientMessage('{"kind":"action","action":{"kind":"selectionKey"}}'))
      .toThrow('selectionKey is not accepted from a client: the browser holds the selection');
  });

  it.each(['ABC', '', 'A\nB'])('ACCEPTS a well-formed cut, its rect and text %j intact (15d piece C2)', (text) => {
    const rect = { top: 0, left: 1, bottom: 2, right: 3 };
    expect(decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'cut', rect, text } })))
      .toEqual({ kind: 'action', action: { kind: 'cut', rect, text } });
  });

  it.each([
    ['missing', undefined],
    ['a number', 7],
    ['null', null],
    ['an array', ['A']],
  ])('REFUSES a cut whose text is %s: the gateway checks the screen against it (15d C2 review)', (_what, text) => {
    const rect = { top: 0, left: 1, bottom: 2, right: 3 };
    const action = text === undefined ? { kind: 'cut', rect } : { kind: 'cut', rect, text };
    expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action }))).toThrow('cut text must be a string');
  });

  it.each([
    [undefined, 'cut needs a rect object'],
    [null, 'cut needs a rect object'],
    ['0,0,1,1', 'cut needs a rect object'],
    [{ top: '0', left: 0, bottom: 0, right: 0 }, 'cut rect top must be an integer'],
    [{ top: 0, left: 0, bottom: 1.5, right: 0 }, 'cut rect bottom must be an integer'],
    [{ top: 0, left: 0, bottom: 0 }, 'cut rect right must be an integer'],
  ])('REFUSES a malformed cut, rect %j, before it can reach main.ts', (rect, msg) => {
    // A missing rect would throw inside `Session.cut`, in the gateway's socket handler.
    const action = rect === undefined ? { kind: 'cut' } : { kind: 'cut', rect };
    expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action }))).toThrow(msg);
  });

  /*
    `click` AND `selected` WERE REFUSED HERE FOR ONE COMMIT, 2026-12-22, as a stop-gap until the
    gateway could resolve a click; `main.ts` now intercepts both, so this is the acceptance that
    replaced the refusal case. The decode half only -- `integration.test.ts`'s every-kind loop and
    its `mouse clicks` cases assert the interception -- plus the FIELD checks, which are this
    file's half of the "necessary and not sufficient" rule.
  */
  it('accepts a well-formed click, its fields unchanged', () => {
    const m = decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'click', row: 2, col: 5, clicks: 2, gen: 7 },
    }));
    expect(m).toEqual({ kind: 'action', action: { kind: 'click', row: 2, col: 5, clicks: 2, gen: 7 } });
  });

  it.each([
    [{ row: 1.5, col: 0, clicks: 1, gen: 1 }, /click row/],
    [{ row: -1, col: 0, clicks: 1, gen: 1 }, /click row/],
    [{ col: 0, clicks: 1, gen: 1 }, /click row/],
    [{ row: 0, col: '3', clicks: 1, gen: 1 }, /click col/],
    [{ row: 0, clicks: 1, gen: 1 }, /click col/],
    [{ row: 0, col: 0, clicks: 4, gen: 1 }, /click clicks/],
    [{ row: 0, col: 0, clicks: 0, gen: 1 }, /click clicks/],
    [{ row: 0, col: 0, clicks: '2', gen: 1 }, /click clicks/],
    [{ row: 0, col: 0, gen: 1 }, /click clicks/],
    [{ row: 0, col: 0, clicks: 1 }, /click gen/],
    [{ row: 0, col: 0, clicks: 1, gen: 0.5 }, /click gen/],
  ])('refuses a malformed click %j', (fields, msg) => {
    expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'click', ...fields } })))
      .toThrow(msg);
  });

  // `lightpen` (15d piece B): accepted, as `click` is, and its fields checked by the same
  // `checkMouseAction`, since `main.ts` turns them into a buffer address.
  it('accepts a well-formed lightpen, its fields unchanged', () => {
    const action = { kind: 'lightpen', row: 2, col: 1 };
    expect(decodeClientMessage(JSON.stringify({ kind: 'action', action })))
      .toEqual({ kind: 'action', action });
  });

  it.each([
    [{ row: -1, col: 0 }, /lightpen row/],
    [{ row: 1.5, col: 0 }, /lightpen row/],
    [{ row: '1', col: 0 }, /lightpen row/],
    [{ col: 0 }, /lightpen row/],
    [{ row: 0, col: -1 }, /lightpen col/],
  ])('refuses a malformed lightpen %j', (fields, msg) => {
    const action = { kind: 'lightpen', ...fields };
    expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action }))).toThrow(msg);
  });

  it('accepts selected with a rect, and refuses one without or with a bad field', () => {
    const rect = { top: 0, left: 1, bottom: 0, right: 4 };
    expect(decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'selected', rect } })))
      .toEqual({ kind: 'action', action: { kind: 'selected', rect } });
    expect(() => decodeClientMessage(JSON.stringify({ kind: 'action', action: { kind: 'selected' } })))
      .toThrow(/selected needs a rect/);
    expect(() => decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'selected', rect: { ...rect, right: 4.5 } },
    }))).toThrow(/selected rect right/);
  });

  it('accepts copy and paste, both of which it refused until 2026-10-23', () => {
    /*
      THE DECODE HALF ONLY, AND SAYING SO IS THE POINT. `applyAction` THROWS on both of these
      kinds, so this file accepting them is one branch of `protocol.ts`'s two-branch rule and is
      WORTHLESS WITHOUT THE OTHER -- the `main.ts` interception, which landed in the same commit
      and is asserted by `integration.test.ts`'s every-Action-kind case, not here. This case would
      pass just as happily against the forbidden "neither" state that ends the gateway process,
      which is why the deleted refusals above point at that case rather than at this.

      AND NEITHER KIND IS IN THAT TEST'S `SWALLOWED` LIST, which the plan for this change expected
      and the repo contradicted: a swallowed kind is one answered with SILENCE, and these two are
      both answered. `copy` replies with `copyText` -- it is the first kind whose correct reply is
      neither a frame, an error, nor silence, so that test grew an `ANSWERS` map for it -- and
      `paste` types into the screen, so its interception repaints and it replies with an ordinary
      `frame`. They left `REFUSED` without joining `SWALLOWED`.

      THE FIELDS SURVIVE THE DECODE UNCHANGED, which the two cases below then make load-bearing:
      what is accepted is a WELL-FORMED frame, and a malformed one is refused rather than passed on
      to a helper that throws on it.
    */
    const copy = decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'copy', rect: { top: 0, left: 0, bottom: 1, right: 9 } },
    }));
    expect(copy).toEqual({
      kind: 'action', action: { kind: 'copy', rect: { top: 0, left: 0, bottom: 1, right: 9 } },
    });
    const paste = decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'paste', text: 'ABC' },
    }));
    expect(paste).toEqual({ kind: 'action', action: { kind: 'paste', text: 'ABC' } });
    // AN EMPTY PASTE IS VALID and must stay so: it is what a paste from an empty clipboard is.
    expect(decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'paste', text: '' },
    }))).toEqual({ kind: 'action', action: { kind: 'paste', text: '' } });
  });

  it('REFUSES a copy whose rect would make extractText throw IN THE SOCKET HANDLER', () => {
    /*
      THIS IS THE LINE THE PLAN FOR THIS CHANGE DID NOT HAVE, AND IT IS A PROCESS-ENDING ONE.

      MEASURED 2026-10-23, not feared. With both branches of `protocol.ts`'s two-branch rule
      correctly in place -- the rejection deleted, the `main.ts` interception added -- and no field
      check, `integration.test.ts` STILL reported `no reply to the copy action`, and with `copy`
      parked in `SWALLOWED` to expose the other half, `no reply to a tab after copy`: the session
      itself had gone. The cause is that `extractText(cells, cols, undefined)` throws
      `Cannot read properties of undefined (reading 'top')`, inside the same socket 'data' handler
      and with the same consequence as the `applyAction` throw the rule is about.

      SO THE TWO-BRANCH RULE IS NECESSARY AND NOT SUFFICIENT. It keeps a kind away from a THROWING
      `applyAction` and says nothing about the interception throwing on its own. A kind whose
      fields the honest renderer always fills is still a kind a HAND-BUILT FRAME can send empty --
      and that is not hypothetical, since `integration.test.ts` is exactly such a client by design.

      A NON-INTEGER RECT IS INCLUDED FOR A DIFFERENT REASON: it does not throw, it silently
      extracts NOTHING. MEASURED: `{top:0.5,left:0.5,bottom:1.5,right:3.5}` returns the empty
      string, so a browser bug of that shape would look to an operator like an empty selection
      rather than an error. `Number.isInteger` refuses NaN and the string "0" in the same stroke.

      THE RANGE IS DELIBERATELY NOT CHECKED, and the last case pins that: `extractText` CLAMPS to
      the grid (measured -- a `1e9` rect yields the screen, and so does an infinite one), so a
      second set of bounds here would be a second thing to keep in step with it.
    */
    const bad: readonly unknown[] = [
      undefined,                                        // no rect at all: the measured TypeError
      null,
      'x',                                              // a string has no `top`
      {},                                               // every field missing
      { left: 0, bottom: 1, right: 9 },                 // no top
      { top: 0, bottom: 1, right: 9 },                  // no left
      { top: 0, left: 0, bottom: 1 },                   // one field missing
      { top: 0, left: 0, bottom: 1.5, right: 9 },        // fractional: extracts nothing, silently
      { top: 0, left: 0, bottom: NaN, right: 9 },
      { top: 0, left: 0, bottom: '1', right: 9 },        // the string a JSON client can send
    ];
    for (const rect of bad) {
      const frame = JSON.stringify({ kind: 'action', action: { kind: 'copy', rect } });
      expect(() => decodeClientMessage(frame), `for rect ${JSON.stringify(rect)}`)
        .toThrow(/copy (needs a rect|rect )/);
    }
    // AND A HUGE RECT IS ACCEPTED, because clamping is `extractText`'s job and not this file's.
    expect(decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'copy', rect: { top: 0, left: 0, bottom: 1e9, right: 1e9 } },
    })).kind).toBe('action');
  });

  it('accepts a selection, a top-level message and not an action', () => {
    // DISTINCT, NON-ZERO FIELDS: a rebuilt object that swapped top/left, or zeroed either one,
    // must fail this, which a `{top:0,left:0,...}` fixture could not have caught.
    const rect = { top: 2, left: 3, bottom: 5, right: 11 };
    expect(decodeClientMessage(JSON.stringify({ kind: 'selection', seq: 3, rect })))
      .toEqual({ kind: 'selection', seq: 3, rect });
    // `seq: 0` IS VALID, the same way a non-negative-integer check must accept the smallest one.
    expect(decodeClientMessage(JSON.stringify({ kind: 'selection', seq: 0, rect })))
      .toEqual({ kind: 'selection', seq: 0, rect });
    // ONLY THE FOUR FIELDS SURVIVE: the decoded message carries exactly `top`/`left`/`bottom`/
    // `right`, not whatever else a client's object happened to include.
    expect(decodeClientMessage(JSON.stringify({
      kind: 'selection', seq: 3, rect: { ...rect, extra: 'x' },
    }))).toEqual({ kind: 'selection', seq: 3, rect });
    // A HUGE RECT IS ACCEPTED, mirroring `copy`'s case above: clamping is `extractText`'s job.
    expect(decodeClientMessage(JSON.stringify({
      kind: 'selection', seq: 1, rect: { top: 0, left: 0, bottom: 1e9, right: 1e9 },
    })).kind).toBe('selection');
  });

  /*
    THE SAME FIELD RULE AS `copy`, for the same measured reason: this is answered in the socket
    handler, where a throw from `extractText(cells, cols, undefined)` ends the gateway process and
    every operator's session. The seq is checked too, because the browser matches the answer on it.
  */
  it('REFUSES a selection whose fields would throw or mismatch in the socket handler', () => {
    const rect = { top: 0, left: 0, bottom: 1, right: 11 };
    const bad: readonly unknown[] = [
      { kind: 'selection', rect },                              // no seq
      { kind: 'selection', seq: -1, rect },
      { kind: 'selection', seq: 1.5, rect },
      { kind: 'selection', seq: '1', rect },
      // AN UNSAFE INTEGER CANNOT BE ECHOED EXACTLY: the browser matches `selectionText`'s `seq`
      // against the number it sent, and a value past `Number.MAX_SAFE_INTEGER` can lose precision
      // in either direction's JSON round-trip.
      { kind: 'selection', seq: 9007199254740993, rect },
      { kind: 'selection', seq: 1 },                            // no rect
      { kind: 'selection', seq: 1, rect: null },
      { kind: 'selection', seq: 1, rect: { left: 0, bottom: 1, right: 9 } },   // no top
      { kind: 'selection', seq: 1, rect: { top: 0, bottom: 1, right: 9 } },    // no left
      { kind: 'selection', seq: 1, rect: { top: 0, left: 0, bottom: 1 } },
      { kind: 'selection', seq: 1, rect: { top: 0, left: 0, bottom: 1.5, right: 9 } },
    ];
    for (const m of bad) {
      expect(() => decodeClientMessage(JSON.stringify(m)), JSON.stringify(m))
        .toThrow(/selection (seq|needs a rect|rect )/);
    }
  });

  it('REFUSES a paste whose text would make pasteString throw IN THE SOCKET HANDLER', () => {
    // THE SAME DEFECT AS THE `copy` CASE ABOVE, in the other direction and with its own measured
    // signature: `pasteString` does `[...text]`, which throws `text is not iterable` on a missing
    // field or a NUMBER -- and a number is something JSON carries natively and `String()` would
    // have quietly accepted. Same handler, same ended process.
    for (const text of [undefined, null, 7, [], {}, true]) {
      const frame = JSON.stringify({ kind: 'action', action: { kind: 'paste', text } });
      expect(() => decodeClientMessage(frame), `for text ${JSON.stringify(text)}`)
        .toThrow(/paste text must be a string/);
    }
  });

  /*
   * `REFUSES transferForm, and gives the FILESYSTEM as the reason rather than a missing UI` WAS
   * HERE AND IS DELETED, 2026-10-06, because its subject is gone rather than reworded. It pinned
   * the refusal's REASON -- `/filesystem/` and deliberately not `/transferForm/` -- precisely so
   * that a reason going stale would redden instead of passing on the kind's name alone. The reason
   * it pinned is now the reason the kind is ACCEPTED: socket-carried file I/O means a browser
   * transfer no longer touches the gateway's filesystem.
   *
   * DELETED RATHER THAN INVERTED because the `copy` case below already carries the discipline, and
   * `transfer messages > NO LONGER refuses the transferForm action` is its replacement. The plan
   * for this change did not mention this test at all; it was found by grep, and leaving it would
   * have made the suite assert both halves of a contradiction.
   */
  /*
   * `REFUSES copy, and gives WHOSE MACHINE as the reason rather than a missing feature` AND
   * `REFUSES paste too, because accepting it would END THE GATEWAY` WERE BOTH HERE AND ARE BOTH
   * DELETED, 2026-10-23 -- deleted rather than reworded, which is exactly what each of them said
   * should happen to it and exactly what the `transferForm` note above records happening.
   *
   * THE REASON THEY PINNED IS THE REASON THE KINDS ARE NOW ACCEPTED, which is the same inversion
   * the transfer half went through. Both pinned `/machine/` and deliberately not the kind's name,
   * because WHOSE MACHINE the text lands on is the durable objection: the gateway extracting onto
   * its own clipboard, and the gateway unable to read the operator's. A `copyText` server message
   * carrying the text back to the operator's own browser answers the first, and the browser
   * sending text it already holds answers the second. Neither refusal survives its own reason.
   *
   * WHAT REPLACES THEM IS NOT ANOTHER DECODE CASE. The `accepts copy and paste` case above pins
   * the decode half; the half that actually matters is the `main.ts` INTERCEPTION, and it is
   * `integration.test.ts`'s every-Action-kind case that asserts it -- both kinds left its
   * `REFUSED` list in this same commit. A rejection deleted without that interception is the
   * forbidden "neither" state, and the acceptance case alone could not tell the difference.
   *
   * THEY DID NOT JOIN THAT TEST'S `SWALLOWED` LIST, though the plan for this change said they
   * would: silence is the wrong answer for both. `copy` is answered with `copyText` and `paste`
   * with a `frame` from its repaint, so they left `REFUSED` for the ordinary answered path.
   *
   * THE `not.toThrow(/not implemented/)` ASSERTIONS GO WITH THEM, and their point is worth
   * keeping in view: both refusals were deliberately worded about whose machine rather than about
   * absence, so that nobody would read them as "unbuilt" and delete them while `applyAction` still
   * threw. That wording is what made these deletions safe to reason about rather than a guess.
   */

  it('refuses malformed input rather than passing it on', () => {
    // `{"kind":"action","action":{}}` is here because the `typeof aKind !== 'string'` branch was
    // otherwise VACUOUS: mutating it to `if (false)` left every test passing.
    const bads = [
      '', 'not json', '{}', '[]', '{"kind":"nope"}', '{"kind":"action"}',
      '{"kind":"action","action":{}}',
    ];
    for (const bad of bads) {
      expect(() => decodeClientMessage(bad), `for ${JSON.stringify(bad)}`).toThrow();
    }
  });

  it('accepts pf/pa numbers at both ends of core\'s AID tables', () => {
    // 1..PF_AIDS.length and 1..PA_AIDS.length -- 24 and 3 as measured, but the test reads the
    // tables so it moves with them rather than pinning literals.
    for (const n of [1, PF_AIDS.length]) {
      expect(decodeClientMessage(`{"kind":"action","action":{"kind":"pf","n":${n}}}`))
        .toEqual({ kind: 'action', action: { kind: 'pf', n } });
    }
    for (const n of [1, PA_AIDS.length]) {
      expect(decodeClientMessage(`{"kind":"action","action":{"kind":"pa","n":${n}}}`))
        .toEqual({ kind: 'action', action: { kind: 'pa', n } });
    }
  });

  it('REFUSES an out-of-range pf/pa number, which would put a bogus AID on the wire', () => {
    // `applyAction` does `PF_AIDS[action.n - 1]!`; out of range that is `undefined`, and
    // `Uint8Array.from([undefined])` in `buildReadModified` coerces to 0 -- so an unbounded `n`
    // transmits AID 0x00 to the live host and locks the keyboard. The other front ends are safe
    // only because their `n` comes from a trusted keymap.
    const bad = ['0', '-1', '1e9', '1.5', '"1"', 'null', 'true'];
    for (const kind of ['pf', 'pa'] as const) {
      const past = (kind === 'pf' ? PF_AIDS.length : PA_AIDS.length) + 1;
      for (const n of [...bad, String(past)]) {
        const text = `{"kind":"action","action":{"kind":"${kind}","n":${n}}}`;
        expect(() => decodeClientMessage(text), `for ${text}`).toThrow(/integer/i);
      }
      // A missing `n` must not sneak through as `undefined - 1` = NaN either.
      expect(() => decodeClientMessage(`{"kind":"action","action":{"kind":"${kind}"}}`))
        .toThrow(/integer/i);
    }
  });

  it('refuses a sessionId that is not a string', () => {
    expect(() => decodeClientMessage('{"kind":"hello","sessionId":42}')).toThrow();
  });

  /*
    THE BROWSER VIEWPORT, 2026-11-04, for `-oversize auto`: CSS pixels the GATEWAY turns into cells
    at scale 1 (`viewport.ts`). Shape-checked here because the measure that reads it runs inside
    `Session.connect`, and a NaN or a string reaching `Math.floor` would quietly become a size.
  */
  it('accepts a hello carrying a viewport, and a viewport message', () => {
    expect(decodeClientMessage(JSON.stringify({ kind: 'hello', viewport: { width: 1350, height: 980 } })))
      .toEqual({ kind: 'hello', viewport: { width: 1350, height: 980 } });
    expect(decodeClientMessage(JSON.stringify({
      kind: 'hello', sessionId: 'abc', viewport: { width: 1, height: 100000, extra: 'x' },
    }))).toEqual({ kind: 'hello', sessionId: 'abc', viewport: { width: 1, height: 100000 } });
    expect(decodeClientMessage(JSON.stringify({ kind: 'viewport', width: 800, height: 600 })))
      .toEqual({ kind: 'viewport', width: 800, height: 600 });
  });

  it('REFUSES a viewport that is not two integers in 1..100000, in hello and on its own', () => {
    const bad: Array<Record<string, unknown>> = [
      { width: -1, height: 600 },
      { width: 0, height: 600 },
      { width: 1.5, height: 600 },
      { width: '800', height: 600 },
      { width: 200000, height: 600 },
      { width: 800 },                         // no height
      { width: 800, height: 0 },
      { width: 800, height: null },
    ];
    for (const v of bad) {
      expect(() => decodeClientMessage(JSON.stringify({ kind: 'hello', viewport: v })),
        JSON.stringify(v)).toThrow(/viewport (width|height) must be an integer in 1\.\.100000/);
      expect(() => decodeClientMessage(JSON.stringify({ kind: 'viewport', ...v })),
        JSON.stringify(v)).toThrow(/viewport (width|height) must be an integer in 1\.\.100000/);
    }
    expect(() => decodeClientMessage('{"kind":"hello","viewport":null}')).toThrow(/viewport/);
    expect(() => decodeClientMessage('{"kind":"hello","viewport":[800,600]}')).toThrow(/viewport/);
  });
});

/**
 * THE PICKER'S CHOICE, 2026-11-04: ONE FIELD, because one click changes one thing and
 * `applyGeometryChoice` (`@tn3270/frontend`) is the rule that applies one field -- shared with the
 * GUI's Model menu, so a two-field message would need a combination rule of its own.
 */
describe('setGeometry', () => {
  it('accepts a model, case-folded to its KNOWN_MODELS key, and each oversize name', () => {
    expect(decodeClientMessage('{"kind":"setGeometry","model":"3278-4-E"}'))
      .toEqual({ kind: 'setGeometry', model: '3278-4-E' });
    expect(decodeClientMessage('{"kind":"setGeometry","model":"3278-5-e"}'))
      .toEqual({ kind: 'setGeometry', model: '3278-5-E' });
    for (const o of ['none', 'auto', 'startup']) {
      expect(decodeClientMessage(JSON.stringify({ kind: 'setGeometry', oversize: o })))
        .toEqual({ kind: 'setGeometry', oversize: o });
    }
  });

  it('REFUSES every malformed form at decode, so none reaches the socket handler', () => {
    const bad: Array<[Record<string, unknown>, RegExp]> = [
      [{ model: '3278-4-E', oversize: 'none' }, /exactly one of model or oversize/],
      [{}, /exactly one of model or oversize/],
      [{ choice: { model: '3278-4-E' } }, /setGeometry takes only kind and one of model or oversize/],   // extra nesting
      [{ model: { name: '3278-4-E' } }, /model must be a string/],               // extra nesting
      [{ model: null }, /model must be a string/],
      [{ model: 42 }, /model must be a string/],
      [{ model: '3278-9' }, /model must be one of 3279-2, /],
      [{ model: 'IBM-3278-4-E' }, /model must be one of /],
      [{ model: 'constructor' }, /model must be one of /],
      [{ oversize: '160x62' }, /oversize must be none, auto or startup/],
      [{ oversize: 160 }, /oversize must be none, auto or startup/],
      [{ oversize: { kind: 'auto' } }, /oversize must be none, auto or startup/],
      [{ oversize: 'AUTO' }, /oversize must be none, auto or startup/],
      [{ model: '3278-4-E', foo: 1 }, /setGeometry takes only kind and one of model or oversize/],
      [{ oversize: 'auto', model2: 'x' }, /setGeometry takes only kind and one of model or oversize/],
    ];
    for (const [fields, want] of bad) {
      expect(() => decodeClientMessage(JSON.stringify({ kind: 'setGeometry', ...fields })),
        JSON.stringify(fields)).toThrow(want);
    }
  });

  it('accepts disconnect, the picker\'s Disconnect button, with no other field', () => {
    // A TOP-LEVEL KIND, NOT AN `Action` (2026-11-05): the operator asks the gateway to drop the
    // host session, which `main.ts` does with `session.disconnect()` for this socket's own session.
    expect(decodeClientMessage('{"kind":"disconnect"}')).toEqual({ kind: 'disconnect' });
  });

  it('REFUSES disconnect with any other key, at decode', () => {
    for (const extra of [{ x: 1 }, { sessionId: 'someone-else' }, { action: { kind: 'enter' } }]) {
      expect(() => decodeClientMessage(JSON.stringify({ kind: 'disconnect', ...extra })),
        JSON.stringify(extra)).toThrow(/disconnect takes no fields/);
    }
  });

  it('encodes geometryChoices as plain JSON', () => {
    const msg: ServerMessage = {
      kind: 'geometryChoices',
      models: [{ name: '3278-2-E', label: '3278-2-E (24 rows by 80 columns)' }],
      oversizes: [{ name: 'none', label: 'None' }, { name: 'auto', label: 'Auto' }],
      current: { model: '3278-2-E', oversize: 'none' },
      connected: false,
      connecting: false,
    };
    expect(JSON.parse(inflateSync(encodeServerMessage(msg)).toString())).toEqual(msg);
  });
});

describe('transfer messages', () => {
  it('accepts a transferChunk with its sequence, declared total and base64 bytes', () => {
    const msg = decodeClientMessage(JSON.stringify({
      kind: 'transferChunk', seq: 0, total: 3, bytes: 'AQID',
    }));
    expect(msg.kind).toBe('transferChunk');
    if (msg.kind !== 'transferChunk') throw new Error('narrowing');
    expect(msg.seq).toBe(0);
    expect(msg.total).toBe(3);
    expect(msg.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('rejects a transferChunk whose bytes are not a string', () => {
    expect(() => decodeClientMessage(JSON.stringify({
      kind: 'transferChunk', seq: 0, total: 3, bytes: 42,
    }))).toThrow(/bytes must be a base64 string/);
  });

  /*
   * EVERY REJECTED SHAPE OF `seq` AND `total`, AND THIS CASE EXISTS BECAUSE THE TWO ABOVE WERE NOT
   * ENOUGH. Measured 2026-10-06 by mutation: with only the non-integer `seq` case and the `bytes`
   * case, deleting `|| seq < 0` left 22/22 passing, and replacing the ENTIRE `total` guard with
   * `if (false)` also left 22/22 passing -- so two of the three validations this decode performs
   * were vacuous and the suite could not tell. A negative `seq` is the one that matters most:
   * `ChunkReassembler.accept` compares it against its own `next` counter, so a bogus value is
   * refused rather than acted on, but the decode is the boundary where untrusted numbers stop and
   * `pf`/`pa` above is this file's record of what an unchecked index did reach.
   */
  it('rejects every non-index seq and total a client can send', () => {
    for (const seq of [-1, 1.5, Number.NaN, Infinity, '0', null, true]) {
      expect(() => decodeClientMessage(JSON.stringify({
        kind: 'transferChunk', seq, total: 3, bytes: 'AQID',
      })), `for seq ${String(seq)}`).toThrow(/seq must be a non-negative integer/);
    }
    for (const total of [-1, 1.5, Number.NaN, Infinity, '3', null, true]) {
      expect(() => decodeClientMessage(JSON.stringify({
        kind: 'transferChunk', seq: 0, total, bytes: 'AQID',
      })), `for total ${String(total)}`).toThrow(/total must be a non-negative integer/);
    }
    // A MISSING FIELD IS NOT A ZERO, which `undefined` would become under a `< 0` test alone.
    expect(() => decodeClientMessage('{"kind":"transferChunk","bytes":"AQID"}'))
      .toThrow(/seq must be a non-negative integer/);
    expect(() => decodeClientMessage('{"kind":"transferChunk","seq":0,"bytes":"AQID"}'))
      .toThrow(/total must be a non-negative integer/);
  });

  it('rejects a transferChunk with a non-integer seq', () => {
    expect(() => decodeClientMessage(JSON.stringify({
      kind: 'transferChunk', seq: 1.5, total: 3, bytes: 'AQID',
    }))).toThrow(/seq must be a non-negative integer/);
  });

  it('accepts transferStart with its keyword list', () => {
    const msg = decodeClientMessage(JSON.stringify({
      kind: 'transferStart', keywords: ['Direction=send', 'LocalFile=x'],
    }));
    if (msg.kind !== 'transferStart') throw new Error('narrowing');
    expect(msg.keywords).toEqual(['Direction=send', 'LocalFile=x']);
  });

  it('rejects transferStart whose keywords are not all strings', () => {
    expect(() => decodeClientMessage(JSON.stringify({
      kind: 'transferStart', keywords: ['Direction=send', 7],
    }))).toThrow(/keywords must be an array of strings/);
  });

  it('accepts transferCancel', () => {
    expect(decodeClientMessage(JSON.stringify({ kind: 'transferCancel' })).kind)
      .toBe('transferCancel');
  });

  it('NO LONGER refuses the transferForm action', () => {
    // It was refused because a browser transfer would have written to the GATEWAY's disk.
    // Socket-carried file I/O is exactly what removes that reason.
    const msg = decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'transferForm' },
    }));
    expect(msg.kind).toBe('action');
  });

  it('STILL refuses quit, which is refused for another reason', () => {
    /*
      `copy` WAS THE OTHER HALF OF THIS CASE AND IS GONE, 2026-10-23. It is now accepted, so
      asserting a throw here would have made this suite claim both halves of a contradiction --
      which is precisely the trap the deleted `transferForm` note above records, and this case was
      NOT NAMED IN THE PLAN for this change either. Found by grep for the kind, the same way that
      one was.

      `quit` STAYS, and its reason does not expire the way the other two did: it would stop the
      gateway for every connected operator, and no message traveling back to a browser changes
      that. It is the only member of `integration.test.ts`'s `REFUSED` list now.
    */
    expect(() => decodeClientMessage(JSON.stringify({
      kind: 'action', action: { kind: 'quit' },
    }))).toThrow();
  });

  it('round-trips transferProgress and transferDone as server messages', () => {
    // `inflateSync(encodeServerMessage(...))` is this suite's own idiom for a server message --
    // see its `round-trips a frame message` case. There is no decode helper and none is wanted.
    const prog = { kind: 'transferProgress' as const, text: '512 bytes' };
    expect(JSON.parse(inflateSync(encodeServerMessage(prog)).toString())).toEqual(prog);
    const done = { kind: 'transferDone' as const, ok: true as const, bytes: 249 };
    expect(JSON.parse(inflateSync(encodeServerMessage(done)).toString())).toEqual(done);
  });

  it('encodes transferData bytes as base64, the way the atlas message does', () => {
    const msg = {
      kind: 'transferData' as const, seq: 0, total: 3, bytes: new Uint8Array([1, 2, 3]),
    };
    const wire = JSON.parse(inflateSync(encodeServerMessage(msg)).toString());
    expect(wire.bytes).toBe('AQID');
  });
});

describe('transferDone narrows', () => {
  it('gives `error` as a string on the failure arm, with no assertion', () => {
    // THE CONVENTION THIS PINS: `{ok: boolean; error?: string}` leaves `error` as
    // `string | undefined` after `if (!m.ok)`, so every consumer needs a `!` to print the
    // message it just branched on. Two arms make the compiler do that work. The type-level
    // claim is what matters here; this case keeps it executable.
    const bad: ServerMessage = { kind: 'transferDone', ok: false, error: 'nope' };
    if (bad.kind !== 'transferDone') throw new Error('narrowing');
    const text: string = bad.ok ? 'fine' : bad.error;
    expect(text).toBe('nope');
    const good: ServerMessage = { kind: 'transferDone', ok: true, bytes: 249 };
    if (good.kind !== 'transferDone' || !good.ok) throw new Error('narrowing');
    expect(good.bytes).toBe(249);
  });
});
