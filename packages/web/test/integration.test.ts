import { KNOWN_MODELS, Session } from '@tn3270/core';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import { connect, createServer, type Socket } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildServer } from '../src/main.js';
import { parseWebArgs } from '../src/args.js';
// The `Action`-union scan MOVED to `frontend/test/helpers/actionKinds.ts` when
// `frontend/test/actions.test.ts` grew its dispatch table and needed the identical list. It is
// shared rather than copied because the bounding of that regex to the union's own declaration is
// what makes it trustworthy, and a second copy could lose it and still pass. This package already
// depends on `@tn3270/frontend`, and `cli/test/tls.test.ts:8` is the precedent for a test reaching
// into a sibling package.
import { actionKinds, ACTION_KIND_FLOOR, ACTION_KIND_CANARIES }
  from '../../frontend/test/helpers/actionKinds.js';

/**
 * THE WHOLE GATEWAY, DRIVEN BY NODE'S BUILT-IN WebSocket.
 *
 * This is the important test in the package. The framing is hand-rolled, so testing it only
 * against our own client would be self-consistent and prove nothing; Node's built-in WebSocket is
 * an INDEPENDENT implementation and is therefore an oracle. If our handshake or framing is subtly
 * wrong, this is what says so.
 *
 * Hostless: `--replay` paints a recorded trace, so no socket is opened to any mainframe and no
 * credential can appear.
 */
const trace = join(process.cwd(), 'packages/fixtures/traces/synthetic-ispf-like.trace');

/**
 * Select URL's own fixture (15d piece C2): row 0 is a protected `SEE https://example.com/x NOW`
 * (the URL at columns 5-25), row 1 column 80 a NON-DISPLAY field holding `https://hidden.example/`.
 * See the file's own header for the exact layout. `start()`'s `extra` reassigns `--replay` to this
 * path for the `-selecturl` tests below -- `args.ts`'s `--replay` case takes the LAST occurrence.
 */
const selectionExtrasTrace = join(
  process.cwd(), 'packages/fixtures/traces/synthetic-selection-extras.trace',
);

/**
 * A REAL-HOST TRACE THAT RINGS THE ALARM, for the `alarm` message test below. MEASURED
 * 2026-11-17, by replaying each of `packages/fixtures/traces/*.trace` through a bare `Session`
 * and counting `'alarm'` emissions: every real capture (this one, `vm370-logon-logoff.trace` and
 * `mvs-tk5-tso-ispf.trace`) carries exactly one, and the synthetic golden above carries none --
 * which is exactly the plan's own measured note, re-verified rather than taken on faith. The
 * smallest of the three, chosen only to keep the test fast.
 */
const alarmTrace = readFileSync(
  join(process.cwd(), 'packages/fixtures/traces/mvs-tk5-vtam-logon.trace'), 'utf8',
);

/**
 * As much of a `DrawList` as the keypad cases read, spelled out rather than imported.
 *
 * These messages have been through `JSON.stringify` and `inflateSync`, so they are plain data and
 * NOT a `DrawList` -- `coverage` arrives as base64 in the atlas message for exactly that reason.
 * The optional `keypad` mirrors `canvas/src/drawlist.ts:77`.
 *
 * `keypad.height` is deliberately ABSENT: the assertions below measure the region against the
 * buttons that occupy it instead, so declaring the field would invite exactly the tautology they
 * were written to avoid.
 */
type FrameList = {
  readonly height: number;
  readonly keypad?: {
    readonly y: number;
    readonly buttons: ReadonlyArray<{ readonly y: number; readonly h: number }>;
  };
};
let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });

/** Start on an ephemeral port and return its URL and token. */
async function start(extra: string[] = []): Promise<{
  url: string; token: string; port: number; registry: ReturnType<typeof buildServer>['registry'];
}> {
  // `--auth on` EXPLICITLY, because the default is now OFF and these tests are about the
  // authenticated path. Relying on the default would have made every one of them silently stop
  // exercising the token the moment that default changed -- which is exactly what happened: the
  // "refuses the upgrade without a token" case went green-to-red on the flip, because with no token
  // required there was nothing to refuse. The unauthenticated default has its own test below.
  const args = parseWebArgs(['--replay', trace, '--listen', '0', '--auth', 'on', ...extra,
    '127.0.0.1:3270']);
  const { server, registry } = buildServer(args);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  const port = (server.address() as { port: number }).port;
  stop = () => { registry.closeAll(); server.close(); };
  return { url: `ws://127.0.0.1:${port}/ws?t=${args.token}`, token: args.token, port, registry };
}

/**
 * The fields a kind cannot travel without. Anything absent here is sent bare.
 *
 * `pf`/`pa` carry a number `decodeClientMessage` bounds against core's AID tables, and `type`
 * carries text. A NEW kind with a required field and no entry here still gets sent bare, and that is
 * deliberate: the test then asserts the gateway answers a malformed action rather than dying on it,
 * which is a property worth having too.
 *
 * THAT LAST SENTENCE WAS PAID OUT ON 2026-10-23, and the two entries added then are why the rest of
 * this docblock is worth trusting. `copy` and `paste` became accepted kinds; both carry a required
 * field; and with no entries here the bare frames reached `extractText(cells, cols, undefined)` and
 * `pasteString(..., undefined)`, which throw a TypeError and `text is not iterable` respectively --
 * inside the socket handler, so the gateway PROCESS, not a failed assertion. `decodeClientMessage`
 * now shape-checks both kinds, which is what makes "answers rather than dying" true for them.
 *
 * SO THESE ENTRIES ARE NOT WHAT MAKES THE GATEWAY SAFE; the decode checks are. They are here so
 * the loop exercises the kinds' REAL PATHS -- an extraction that returns text, and a paste that
 * types into the screen -- rather than only their refusal paths, which a bare frame would.
 *
 * `copy`'s rect is 2 ROWS BY 10 COLUMNS of the replayed screen, so the extraction joins lines.
 * (It once had to avoid 1x1, which the renderer then refused as a click; since 2026-11-03 a
 * one-cell drag is a real selection and the renderer sends 1x1 rects too.)
 */
const ACTION_FIELDS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  pf: { n: 1 },
  pa: { n: 1 },
  type: { text: 'a' },
  copy: { rect: { top: 0, left: 0, bottom: 1, right: 9 } },
  paste: { text: 'AB' },
  // A DOUBLE-CLICK, NOT A SINGLE ONE: under `--replay` a click 1 is always dropped (a replayed
  // `Session` is never in 3270 mode) and answered with silence, so it would exercise only the drop.
  // A click 2 on row 0 runs `resolveClick`'s word path for real and owes a frame, then a `select`;
  // the loop reads the frame and `settle` discards the `select`, which `mouse clicks` below asserts.
  click: { row: 0, col: 2, clicks: 2, gen: 1 },
  selected: { rect: { top: 0, left: 0, bottom: 0, right: 4 } },
  // WELL-FORMED, so the loop reaches `main.ts`'s arm rather than `decodeClientMessage`'s field
  // refusal. Under `--replay` the outcome is `refused, not connected`, answered with silence,
  // which is why the kind is in `SWALLOWED`; `mouse clicks > light pen` drives the rest.
  lightpen: { row: 0, col: 0 },
  // WELL-FORMED, so the refusal it gets is the kind's own and not the shape check's.
  insertSelection: { margin: true },
  // WELL-FORMED, for the same reason: `selectionKey`'s refusal is its own, not the shape check's.
  selectionKey: { op: 'all' },
  // WELL-FORMED, so the loop reaches `main.ts`'s `cut` arm. Under `--replay` the session is never
  // connected, so `applyCut` answers `copied, not cut: not connected` -- a `notice`, then the
  // repaint's frame, which `settle` discards. `ANSWERS` records the `notice`; the case
  // `a cut under --replay` below pins its text and the frame after it.
  // `text` is what a copy of the rect gives on this fixture (` MENU`, see `selection` below), so
  // the screen check passes and the refusal is the session's.
  cut: { rect: { top: 0, left: 0, bottom: 0, right: 11 }, text: ' MENU' },
};

/**
 * Kinds the GATEWAY must refuse outright, rather than answer.
 *
 * An expected-refusal list and NOT an exemption list: a kind named here must still produce an
 * `error` naming it, so a rejection that silently stopped happening still fails. The bar for a
 * member is high -- see `protocol.ts`'s two-branch rule. A front end action that is the SENDER's own
 * business, like `toggleKeypad`, belongs in `main.ts` as an interception and must be answered here,
 * not added to this list.
 *
 * FOUR MEMBERS NOW: `quit`, `requestCopy` (2026-10-27), `insertSelection` (2026-12-24) and
 * `selectionKey` (2026-12-27) -- `click` and `selected` having joined on 2026-12-22 as a stop-gap
 * and left the same day (see the foot of this note). This line said "TWO MEMBERS AGAIN" through
 * `insertSelection`'s arrival, a summary that outlived its correction. The full size history is tabulated
 * at the foot of this note rather than narrated here, which is what keeps it checkable; the one
 * episode worth calling out in prose is that the docblock which stood here predicted the 2026-10-23
 * drop to a single member in those words ("when it lands, this list should be back to one member").
 *
 * `quit`'s REASON DOES NOT EXPIRE: it would stop the gateway, taking every connected operator's
 * mainframe session with it, and no message traveling back to a browser changes whose process is
 * being stopped.
 *
 * `requestCopy`'s DOES NOT EITHER, AND IT IS NOT THE SAME REASON -- which is the distinction that
 * earns it a place here rather than in `SWALLOWED` or `ANSWERS`. The copy GESTURE raises it
 * (2026-10-27) carrying NO rect, because `actionForKey` is pure and the selection lives in
 * `canvas/src/renderer.ts`'s module state; the renderer converts it to a real `copy` and that is
 * what crosses the socket. So the gateway never legitimately receives this kind, and it could do
 * nothing with it if it did: the rectangle is the whole of what a copy needs and only the browser
 * has it, so unlike the three below there is no message that could free this kind later. An
 * interception in `main.ts` would be a bare `return`, i.e. telling a buggy client its copy had
 * succeeded when nothing was copied -- so this takes `quit`'s branch of the two-branch rule.
 *
 * `copy` AND `paste` LEFT FOR THE REASON `transferForm` DID, which is the third time this list has
 * watched the same inversion. All three were refused over WHOSE MACHINE the result lands on, and
 * all three were freed by making the socket carry the thing that had been stranded:
 *   - `transferForm`: the bytes, as `transferChunk` and `transferData`.
 *   - `copy`: THE TEXT, as the new `copyText` server message. The gateway extracting onto its own
 *     clipboard was the objection; the extracted text going back to the operator's own browser is
 *     what answers it. Only the gateway side CAN extract -- a `DrawCell` carries a CG-order atlas
 *     glyph and no character, so the browser's renderer has nothing to read and sends the
 *     RECTANGLE instead.
 *   - `paste`: the text in the other direction, which the browser already holds. This was `copy`'s
 *     reason read backwards, and it is answered by the sender simply sending it.
 * The feature's spec claimed the gateway got copy "free" because `sendAction` already crosses the
 * socket -- THIS TEST IS WHAT DISPROVED IT, by reporting `no reply to the copy action` over an
 * uncaught `applyAction does not handle copy`. Transmitting the ACTION was indeed free; returning
 * the TEXT needed a new `ServerMessage` member, and that is what this change added.
 *
 * AND THIS TEST DISPROVED A SECOND CLAIM ON THE WAY OUT, which is why the exit was not the
 * one-line move it looked like. With the decode rejections deleted and `main.ts` interceptions
 * added -- both branches of the rule, correctly -- this case reported `no reply to the copy
 * action` ANYWAY: the hand-built frame below carries NO `rect`, and `extractText(cells, cols,
 * undefined)` throws a TypeError in the same socket handler and with the same process-ending
 * consequence as the `applyAction` throw the rule is about. Then, with `copy` parked in
 * `SWALLOWED` to expose the other half, `no reply to a tab after copy` -- the session itself had
 * gone. So the kinds are validated in `main.ts` before either helper is called, and THAT is what
 * these two members' departure actually required. The two-branch rule is about keeping a kind away
 * from a throwing `applyAction`; it does not say the interception cannot throw on its own.
 *
 * BOTH ARE REACHABLE FROM A GESTURE, not only from a hand-built frame like the ones below: the
 * browser runs the same `renderer.ts`, so a drag plus the Copy accelerator raises `copy` there.
 *
 * THE MESSAGE CHECK BELOW IS `toContain(kind)` AND THAT IS ALL IT IS. It cannot tell the current
 * refusal from a superseded one, since both name the kind; `protocol.test.ts` pins the REASON,
 * which is the half that went stale here when the transfer reason rotted.
 *
 * A LIST AND NOT AN `if`, deliberately -- and it was worth keeping as one while it had a single
 * member: the shape is what made the next refusal's arrival a one-word change beside the reasoning
 * that justifies it, which is exactly what `requestCopy` then was.
 *
 * THE SIZES, TRACED FROM THE LITERAL RATHER THAN COUNTED FROM MEMORY, because a bare tally of
 * "dates" is ambiguous about whether it counts the day the list was created and about two changes
 * landing on one day -- and both happened here, which is how the draft of this line got the number
 * wrong:
 *   2026-09-16 `b1fd951`  1  introduced, `['quit']`
 *   2026-09-23 `a7d9743`  2  `transferForm` joins
 *   2026-10-05 `fea689a`  3  `copy` joins
 *   2026-10-06 `212df60`  2  `transferForm` leaves for `SWALLOWED`
 *   2026-10-23 `a7995a4`  3  `paste` joins with the kind itself
 *   2026-10-23 `3eb562b`  1  `copy` and `paste` both leave -- SAME DAY as the line above
 *   2026-10-27 `7f2f52e`  2  `requestCopy` joins
 *   2026-12-22 `04cfd65`  4  `click` and `selected` join, AS A STOP-GAP (15d piece A)
 *   2026-12-22 `929d2d1`  2  both leave: `main.ts` resolves `click`, and `selected` is SWALLOWED
 *   2026-12-24  (15d C1)  3  `insertSelection` joins: a browser cannot read PRIMARY
 *   2026-12-27  (15d C2)  4  `selectionKey` joins: only the browser holds the selection
 *
 * `click` AND `selected` WERE HERE FOR ONE DAY, as `transferForm`, `copy` and `paste` were for
 * longer: `applyAction` throws on both and the gateway had no mouse handling, so `protocol.ts`
 * rejected them at decode until `main.ts` could intercept them. MEASURED on the way in: with the
 * kinds in the union and neither branch, this case reported `no reply to the click action` over an
 * uncaught `applyAction does not handle click`. `click` now owes a frame (its `ACTION_FIELDS`
 * entry is a double-click); `selected` is answered with silence.
 */
const REFUSED: readonly string[] = ['quit', 'requestCopy', 'insertSelection', 'selectionKey'];

/**
 * Kinds the gateway accepts and answers with SILENCE, which is a third category this loop needed.
 *
 * `toggleKeypad` was the only member until `transferForm` JOINED IT on 2026-10-06, moving here out
 * of `REFUSED` above. Neither is refused and neither is applied.
 *
 * BOTH ARE NOW SWALLOWED FOR THE SAME REASON, AND THEY REACHED IT ON DIFFERENT DAYS.
 * `toggleKeypad` is a browser-side DOM overlay, so `bridgecore.ts` intercepts it client-side
 * (`:216`) and it should never cross the socket at all; `main.ts`'s `return` is only for clients
 * that send it anyway -- which is exactly this test, since it builds raw frames rather than
 * running the served bridge. **`transferForm` joined it on 2026-10-07**: `bridgecore.ts:247`
 * intercepts that too, now that the browser has its own overlay to show.
 *
 * THIS PARAGRAPH SAID THE OPPOSITE UNTIL THEN -- that `bridgecore.ts` "contains no `transferForm`
 * at all" and that Task 8 of the transfer plan would change it. It was true when written and
 * Task 8 is what falsified it, which is the shape worth noticing: a comment naming the future
 * change that will invalidate it does not thereby survive that change.
 *
 * SO BOTH `main.ts` RETURNS STAY, and for the reason `protocol.ts`'s two-branch rule gives rather
 * than because either is now redundant: served code is not code a client is obliged to run, and
 * this test IS the unobliged client. `applyAction` throws on both kinds outside any try in a
 * socket handler, where a throw ends the gateway and every other operator's session.
 *
 * `transferForm` EARNS ITS PLACE HERE BY THE SAME RULE `toggleKeypad` DOES, which is the half worth
 * stating: `applyAction` still THROWS on it, so `protocol.ts` accepting the kind would have ended
 * the gateway process without the `main.ts` interception that landed with it. That is `protocol.ts`'s
 * two-branch rule -- a rejection OR an interception, never neither -- taking its other branch.
 * MEASURED 2026-10-06, by deleting that line and re-running: this case reports `no reply to a
 * tab after transferForm` over an uncaught `applyAction does not handle transferForm`. The string
 * names the TAB this case sends after each kind to prove the session survived it -- which is the
 * point of the tab, and is why the message is not `no reply to the transferForm action`.
 *
 * IT USED TO ANSWER WITH A FRAME, because the keypad was a region of the draw list and flipping a
 * `showKeypad` flag owed a repaint. There is no flag and no repaint now, so a frame here would
 * mean the gateway had taken on work it should not have.
 *
 * A MEMBER OF THIS LIST IS STILL FULLY TESTED, which is what keeps it from being an exemption: the
 * `tab` sent after every kind must still come back as a frame, and that is the assertion that
 * `applyAction` was never reached -- the throw would have taken the socket handler with it.
 */
// `geometryMenu` JOINED 2026-11-04, by the `toggleKeyboard` rule: the picker is the browser's own
// overlay, the choice travels later as its own message, and `main.ts` returns before `applyAction`.
// `selected` JOINED 2026-12-22, out of `REFUSED`: a finished selection is PRIMARY to the Linux GUI
// and nothing to a browser, so `main.ts` returns before `applyAction` and sends nothing.
// `lightpen` JOINED 2026-12-23 (15d piece B), never having been in `REFUSED`: a replayed session
// is never connected, so `lightpenSelect` refuses every press and `main.ts` sends nothing. The
// SAME arm repaints for `sent`, `toggled` and `bell`; `mouse clicks > light pen` drives those.
const SWALLOWED: readonly string[] =
  ['toggleKeypad', 'transferForm', 'toggleKeyboard', 'geometryMenu', 'selected', 'lightpen'];

/**
 * Kinds whose correct reply is a SERVER MESSAGE OTHER THAN A FRAME. Anything absent owes a frame.
 *
 * A FOURTH CATEGORY, ADDED 2026-10-23 WITH ONE MEMBER, and the loop below had three until then:
 * refused with an `error`, answered with a `frame`, or answered with silence. `copy` is none of
 * those -- it is answered with `copyText`, carrying the extracted text back to the operator's own
 * browser, which is the entire reason the kind could stop being refused at all.
 *
 * `paste` IS DELIBERATELY NOT HERE, and that is the distinction this map exists to keep sharp: a
 * paste types into the screen, which is a LOCAL action emitting no session event, so `main.ts`
 * repaints and the reply is an ordinary `frame`. It needs no entry, and giving it one would have
 * asserted the wrong thing about the one kind here whose interception has a visible effect on the
 * screen. (Its `notice` reply on a warning is a DIFFERENT path, reached only when a paste is
 * truncated or the keyboard is locked; `pasteAction.test.ts` owns that, and this loop's two-row
 * rect into a replayed screen does not trip it.)
 *
 * A MAP AND NOT A SECOND LIST because the thing that varies is the expected KIND, not membership:
 * a list named `ANSWERS_COPYTEXT` would need a sibling for every future message, and the loop
 * would grow a branch per sibling. The `?? 'frame'` default is what keeps every other kind
 * unmentioned here ("the other 24" when written; 40 kinds in the union by 2026-12-27).
 */
// `cut` JOINED 2026-12-27 (15d piece C2): under `--replay` its answer is `applyCut`'s refusal,
// carried as a `notice` (`copied, not cut: not connected`) and followed by the repaint's frame --
// a status-line warning, not an `error`, since the same day: the renderer's `onError` blacked the
// screen out and the frame wiped it. Its text is pinned by its own case below.
const ANSWERS: Readonly<Record<string, string>> = { copy: 'copyText', cut: 'notice' };

/**
 * One socket, read as a queue: `next` takes messages in order, `settle` waits for the flow to stop
 * and discards whatever is left.
 *
 * `collect(ws, n)` cannot serve the loop below, because it needs an exact count per send and a kind
 * that produced two frames -- a local action that also emitted `screen` -- would desynchronise every
 * later step and be reported against the wrong kind.
 */
function reader(ws: WebSocket): {
  next(what: string): Promise<Record<string, unknown>>;
  settle(): Promise<void>;
} {
  const got: Array<Record<string, unknown>> = [];
  let last = Date.now();
  let read = 0;
  ws.binaryType = 'arraybuffer';
  ws.addEventListener('message', (e) => {
    got.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    last = Date.now();
  });
  return {
    async next(what: string): Promise<Record<string, unknown>> {
      // 2s, DELIBERATELY UNDER vitest's 5s per-test timeout, so a kind that hangs fails with
      // `no reply to the sysreq action` and names itself. MEASURED against a temporary throwing
      // guard in `applyAction`: with a deadline above the test timeout, vitest's anonymous
      // `Test timed out in 5000ms` won the race and left the next reader to bisect 24 kinds. The
      // caller raises the TEST timeout to match, since one hang must not starve the kinds after it.
      const deadline = Date.now() + 2000;
      while (read >= got.length) {
        if (Date.now() > deadline) throw new Error(`no reply to ${what}`);
        await new Promise((r) => { setTimeout(r, 5); });
      }
      read += 1;
      return got[read - 1]!;
    },
    async settle(): Promise<void> {
      // 25ms of quiet. Frames for one action are written synchronously inside the `data` handler, so
      // this is a boundary between sends and not a race with one: without it an extra frame would be
      // read as the answer to the NEXT thing sent.
      while (Date.now() - last < 25) await new Promise((r) => { setTimeout(r, 25); });
      read = got.length;
    },
  };
}

/** Collect inflated server messages until `want` of them have arrived. */
function collect(ws: WebSocket, want: number): Promise<Array<Record<string, unknown>>> {
  const got: Array<Record<string, unknown>> = [];
  return new Promise((resolveP, rejectP) => {
    const timer = setTimeout(() => rejectP(new Error(`only ${got.length} of ${want} messages`)), 8000);
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('message', (e) => {
      const text = inflateSync(Buffer.from(e.data as ArrayBuffer)).toString();
      got.push(JSON.parse(text) as Record<string, unknown>);
      if (got.length >= want) { clearTimeout(timer); resolveP(got); }
    });
  });
}

/**
 * A RAW upgrade, so two things Node's WebSocket client cannot reach are testable.
 *
 * Node's built-in client sends no `Origin` header and gives no way to add one, and it never writes
 * payload before the server's 101 -- so neither the `--allow-origin` wiring nor the `head` bytes of
 * an upgrade have any behavioral test without going down to a socket. Both were confirmed INERT to
 * mutation before this existed.
 *
 * Everything is written in ONE `socket.write`, deliberately: that is what puts the first frame in
 * Node's `head` argument, the bytes read off the socket BEFORE `Connection` attaches its listener.
 */
function rawUpgrade(opts: {
  port: number; token: string; origin?: string; body?: Buffer;
  /** With a body: how many server messages make the response complete. */
  expect?: number;
}): { socket: Socket; response: Promise<Buffer> } {
  const socket = connect(opts.port, '127.0.0.1');
  const chunks: Buffer[] = [];
  const response = new Promise<Buffer>((resolveP) => {
    socket.on('data', (b: Buffer) => {
      chunks.push(b);
      const all = Buffer.concat(chunks);
      // WHEN IS THE RESPONSE COMPLETE? It depends on whether a body was sent, and getting this
      // wrong hangs rather than fails: with no body the server answers only the ~130-byte 101 and
      // then waits for a `hello` that never comes, so a fixed byte threshold never trips.
      //
      // WITH a body, complete means the server's reply to it has ARRIVED, which is a count of
      // parsed messages and never a byte count. A `> 2000` threshold stood here, and it passed on
      // Linux for months because loopback delivered the whole burst in one or two chunks; the first
      // macOS CI run (2026-11-06) resolved after `geometryChoices` and lost the `frame`, since the
      // atlas message alone is past 2000 bytes. `serverMessagesFrom` stops at a partial frame, so a
      // short read simply waits for the next chunk.
      const headerDone = all.includes('\r\n\r\n');
      if (!headerDone) return;
      if (opts.body === undefined || serverMessagesFrom(all).length >= (opts.expect ?? 1)) resolveP(all);
    });
    socket.on('close', () => resolveP(Buffer.concat(chunks)));
    socket.on('error', () => resolveP(Buffer.concat(chunks)));
  });
  const lines = [
    `GET /ws?t=${opts.token} HTTP/1.1`,
    `Host: 127.0.0.1:${opts.port}`,
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
    'Sec-WebSocket-Version: 13',
    ...(opts.origin !== undefined ? [`Origin: ${opts.origin}`] : []),
    '', '',
  ];
  socket.on('connect', () => {
    socket.write(Buffer.concat([
      Buffer.from(lines.join('\r\n')),
      ...(opts.body !== undefined ? [opts.body] : []),
    ]));
  });
  return { socket, response };
}

/** One masked client text frame, as a browser would send it. */
function maskedTextFrame(text: string): Buffer {
  const payload = Buffer.from(text);
  const key = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i += 1) masked[i] = masked[i]! ^ key[i % 4]!;
  const head = Buffer.from([0x81, 0x80 | payload.length]);   // FIN + TEXT, masked, short length
  return Buffer.concat([head, key, masked]);
}

/** Inflate the server's binary frames out of a raw byte stream, after the HTTP response. */
function serverMessagesFrom(raw: Buffer): Array<Record<string, unknown>> {
  const split = raw.indexOf('\r\n\r\n');
  let buf = raw.subarray(split + 4);
  const out: Array<Record<string, unknown>> = [];
  while (buf.length >= 2) {
    let len = buf[1]! & 0x7f;
    let off = 2;
    if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
    if (buf.length < off + len) break;
    out.push(JSON.parse(inflateSync(buf.subarray(off, off + len)).toString()) as Record<string, unknown>);
    buf = buf.subarray(off + len);
  }
  return out;
}

describe('the gateway end to end', () => {
  it('completes a handshake with a standards-compliant client and sends session, atlas, frame', async () => {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const messages = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const got = await messages;
    expect(got.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    expect(typeof got[0]!['id']).toBe('string');
    expect(typeof got[1]!['coverage']).toBe('string');       // base64
    const list = got[3]!['list'] as { cells: unknown[] };
    expect(list.cells.length).toBeGreaterThan(100);          // the trace paints a real screen
    ws.close();
  });

  it('-efont 3270gt16: the atlas message and the frame carry the 9x16 cell', async () => {
    const { url } = await start(['-efont', '3270gt16']);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const messages = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const got = await messages;
    expect(got.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const geometry = got[1]!['geometry'] as { cellWidth: number; cellHeight: number; cols: number };
    // 3270gt16.bdf's FONTBOUNDINGBOX is 9 16; the default 3270 is 9 14.
    expect([geometry.cellWidth, geometry.cellHeight]).toEqual([9, 16]);
    // Every atlas holds 3270's 431 CG codes (Task 4's bake fills the rest) plus the donor set
    // (15c, the same count for every font), so `cols` is read off the geometry rather than
    // pinned as 431 here -- that pin lives in `bake.test.ts`, against the atlas that bakes it.
    expect(geometry.cols).toBeGreaterThan(431);
    // One row of `cols` cells of 9x16 coverage bytes, so the coverage came from the same atlas
    // as the geometry.
    expect(Buffer.from(String(got[1]!['coverage']), 'base64').length).toBe(geometry.cols * 144);
    // The frame is laid out in the same cell: 80 columns * 9 = 720 wide, and 24 rows plus the OIA
    // row * 16 = 400 high. The default font's frame for this trace is 720x350.
    const list = got[3]!['list'] as { width: number; height: number };
    expect([list.width, list.height]).toEqual([720, 400]);
    ws.close();
  });

  it('-cursorcolor and -highlightbold reach the frame (B2 Part 2a)', async () => {
    const frame = async (extra: string[]) => {
      const { url } = await start(extra);
      const ws = new WebSocket(url);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const messages = collect(ws, 4);
      ws.send(JSON.stringify({ kind: 'hello' }));
      const list = (await messages)[3]!['list'] as { cells: { intensify: boolean }[]; cursorColor?: unknown };
      ws.close();
      stop?.();
      return list;
    };
    const plain = await frame([]);
    const set = await frame(['-cursorcolor', '-highlightbold']);
    expect('cursorColor' in plain).toBe(false);
    expect(set.cursorColor).toEqual([255, 0, 0]);
    const bold = (l: typeof plain) => l.cells.filter((c) => c.intensify).length;
    // The replayed screen has intensified fields, which only highlightBold draws bold in 3279 mode.
    expect(bold(set)).toBeGreaterThan(bold(plain));
  });

  it('-nooverlaypaste reaches the paste arm (15d piece C1)', async () => {
    // A REPLAYED SESSION IS NEVER IN 3270 MODE, so the margin never applies and `-marginedpaste`
    // has no visible effect here; overlay is the toggle this can tell apart. The replayed screen's
    // cursor field runs from row 1 to the end of the screen, with no protected cell after it, so a
    // protected-cell label is out of reach. What overlay DOES change is the last row: under overlay
    // a newline there stops the paste (`paste stopped: reached the last row`), while without it the
    // newline wraps to the first unprotected field and the paste completes with no warning.
    // MEASURED 2026-12-24 against `applyPaste` on this trace before writing it.
    const text = `${'\n'.repeat(23)}AB`;
    const replies = async (extra: string[]) => {
      const { url } = await start(extra);
      const ws = new WebSocket(url);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const io = reader(ws);
      ws.send(JSON.stringify({ kind: 'hello' }));
      for (let i = 0; i < 4; i += 1) await io.next('hello');
      await io.settle();
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'paste', text } }));
      const first = await io.next('the paste');
      ws.close();
      stop?.();
      return first;
    };
    const overlaid = await replies([]);
    // A `notice`, NOT an `error` (2026-12-27): a status-line warning the renderer keeps across the
    // frame that follows, where an `error` blacked the screen out and that frame wiped it.
    expect(overlaid['kind']).toBe('notice');
    expect(String(overlaid['message'])).toMatch(/^paste stopped: reached the last row/);
    expect((await replies(['-nooverlaypaste']))['kind']).toBe('frame');
  });

  it('a cut under --replay answers copied, not cut: not connected, then repaints (15d piece C2)', async () => {
    // A REPLAYED SESSION IS NEVER CONNECTED, so `Session.cut` refuses before it blanks anything and
    // `applyCut`'s warning travels as a `notice` -- notice first, then the unconditional repaint's
    // frame, which the renderer draws the notice over rather than dismissing it. No test here has a
    // CONNECTED host (every gateway in this file runs under `--replay`), so the blanking itself is
    // pinned in `core/test` against `Session.cut` and not here.
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    for (let i = 0; i < 4; i += 1) await io.next('hello');
    await io.settle();
    // THE TEXT IS WHAT A COPY OF THE RECT GIVES NOW (the `selection` case below reads the same
    // rect), so the screen check passes and the refusal is the session's own.
    const rect = { top: 0, left: 0, bottom: 1, right: 11 };
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'cut', rect, text: ' MENU\n OPTION ===>' } }));
    expect(await io.next('the cut')).toEqual({ kind: 'notice', message: 'copied, not cut: not connected' });
    expect((await io.next('the repaint after the cut'))['kind']).toBe('frame');
    await io.settle();
    // 15d C2 review: TEXT THE SCREEN NO LONGER SAYS is refused before `Session.cut` is asked -- the
    // check runs first, so even this never-connected session answers `screen changed` -- and the
    // repaint still follows.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'cut', rect, text: ' MENU\n OPTION ==>' } }));
    expect(await io.next('the changed-screen cut')).toEqual({ kind: 'notice', message: 'copied, not cut: screen changed' });
    expect((await io.next('the repaint after the changed-screen cut'))['kind']).toBe('frame');
    await io.settle();
    // A cut WITHOUT its text is refused at decode, not blanked unchecked, with the session intact.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'cut', rect } }));
    const untexted = await io.next('the cut without text');
    expect(untexted['kind']).toBe('error');
    expect(String(untexted['message'])).toContain('cut text must be a string');
    await io.settle();
    // A MALFORMED cut is refused at decode, with the session intact.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'cut' } }));
    const refusal = await io.next('the malformed cut');
    expect(refusal['kind']).toBe('error');
    expect(String(refusal['message'])).toContain('cut needs a rect object');
    await io.settle();
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await io.next('a tab after the cuts'))['kind']).toBe('frame');
    ws.close();
  });

  it('applies an action and sends a new frame', async () => {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;
    const next = collect(ws, 1);
    // `tab` moves the cursor with no host involved, so a replayed session can show it.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await next)[0]!['kind']).toBe('frame');
    ws.close();
  });

  it('applies actions to the SAME session, without creating one per keystroke', async () => {
    // WHAT THIS CATCHES, and nothing else here does: re-fetching the session per action with
    // `registry.attach(id)` looks like a cheap lookup and is not one. Its anti-hijacking rule
    // reattaches only a DETACHED entry, so an id that is currently attached falls through and BUILDS
    // A NEW SESSION -- a fresh connection to the mainframe on every keystroke, with the action
    // applied to a screen nobody is looking at.
    //
    // The `tab` test above cannot see it: the repaint closure holds the session from `hello`, so a
    // frame still arrives and the assertion still passes. `--max-sessions 1` is what makes the
    // second session impossible instead of merely wasteful, so the bug becomes an error rather than
    // a silent leak.
    const { url } = await start(['--max-sessions', '1']);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;

    const got = collect(ws, 3);
    for (const kind of ['tab', 'tab', 'home']) {
      ws.send(JSON.stringify({ kind: 'action', action: { kind } }));
    }
    const frames = await got;
    expect(frames.map((m) => m['kind'])).toEqual(['frame', 'frame', 'frame']);
    ws.close();
  });

  it('reattaches the SAME session after a reconnect, and repaints', async () => {
    const { url } = await start();
    const a = new WebSocket(url);
    await new Promise((r) => a.addEventListener('open', r, { once: true }));
    const firstBatch = collect(a, 4);
    a.send(JSON.stringify({ kind: 'hello' }));
    const id = (await firstBatch)[0]!['id'] as string;
    a.close();

    const b = new WebSocket(url);
    await new Promise((r) => b.addEventListener('open', r, { once: true }));
    const second = collect(b, 3);
    b.send(JSON.stringify({ kind: 'hello', sessionId: id }));
    const got = await second;
    // No fresh `session` message, because nothing was created: atlas then frame.
    expect(got.map((m) => m['kind'])).toEqual(['atlas', 'geometryChoices', 'frame']);
    b.close();
  });

  it('refuses the upgrade without a token', async () => {
    const { url } = await start();
    const bad = url.replace(/\?t=.*/, '');
    const ws = new WebSocket(bad);
    const err = await new Promise<string>((r) => {
      ws.addEventListener('error', () => r('error'), { once: true });
      ws.addEventListener('close', () => r('close'), { once: true });
    });
    expect(err).toMatch(/error|close/);
  });

  it('by DEFAULT needs no token, which is the flipped default paired with loopback', async () => {
    // Pins the new default from the OUTSIDE rather than trusting `args.auth === false`: a browser
    // reaching the default gateway must actually get a session with no token anywhere.
    //
    // Note what this does and does not say. It says a LOCAL operator is not asked for a token, which
    // is the intent. It says nothing about safety off the loopback interface -- there, `--auth on` is
    // required and `main.ts` warns on exactly that pair. The token protects ACCESS; `--tls-cert`
    // protects the traffic; neither substitutes for the other.
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '127.0.0.1:3270']);
    expect(args.auth).toBe(false);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);       // no ?t= at all
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const messages = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    expect((await messages).map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    ws.close();
  });

  it('takes its listeners OFF a session that outlives the socket, however often it reattaches', async () => {
    // THE LEAK THIS PINS. A gateway session outlives its socket by design so a reload reattaches, and
    // each attach registers three listeners. Without `Session.off` they accumulated: ten reconnects
    // left thirty, and every later screen change ran `drawList` and `deflateSync` thirty times --
    // twenty-nine for dead sockets that discard the result. Unbounded in reconnections, and
    // INVISIBLE, because the output stayed correct throughout. Wasted CPU is not something an
    // assertion can see, which is why `listenerCount` exists.
    //
    // `--grace 30` keeps the session alive across the loop; the registry hands back the same one.
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '--auth', 'on', '--grace', '30',
      '127.0.0.1:3270']);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };
    const url = `ws://127.0.0.1:${port}/ws?t=${args.token}`;

    let id: string | undefined;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const ws = new WebSocket(url);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const want = collect(ws, id === undefined ? 4 : 3);
      ws.send(JSON.stringify(id === undefined ? { kind: 'hello' } : { kind: 'hello', sessionId: id }));
      const got = await want;
      id ??= got.find((m) => m['kind'] === 'session')?.['id'] as string;
      ws.close();
      // `peek`, NEVER `attach`. MEASURED: a version of this polled `attach` and passed with the leak
      // fully present, because `attach` on an ALREADY-ATTACHED id falls through and builds a fresh
      // session -- so the second poll read a brand-new object with zero listeners. `peek` observes
      // without changing attachment.
      for (let waited = 0; waited < 40; waited += 1) {
        await new Promise((r) => { setTimeout(r, 25); });
        if ((registry.peek(id)?.listenerCount('screen') ?? -1) === 0) break;
      }
      const session = registry.peek(id);
      expect(session, `session ${id} should still exist inside the grace window`).toBeDefined();
      // 'geometry' and 'connectSettled' since 2026-11-04: the picker's `geometryChoices` refresh.
      // 'geometry' keeps ONE: the factory's `printGeometryNotices`, registered once per SESSION
      // for stderr, not per socket -- so it stays at one however often the session reattaches.
      // 'alarm' since 2026-11-17 (Task 4 of the blink/intensify/bell plan): the same leak this
      // case exists to pin would reappear for it specifically if `stopListening` ever dropped its
      // `mine.off('alarm', alarm)` -- and no OTHER case in this file would catch that, since this
      // is the only place any session's listener counts are asserted after a reattach.
      for (const event of
        ['screen', 'connect', 'disconnect', 'geometry', 'connectSettled', 'alarm'] as const) {
        expect(session!.listenerCount(event), `${event} after close ${attempt + 1}`)
          .toBe(event === 'geometry' ? 1 : 0);
      }
    }
  });

  it('REFUSES a second hello on the same socket, and leaks no session', async () => {
    /*
      THE LEAK THIS PINS, found in review 2026-11-05: a second `hello` built a NEW session and
      overwrote `id` and `stopListening` without running the old one, so the first session stayed
      ATTACHED for ever -- never detached, never reaped, holding a host connection and a
      `--max-sessions` slot. One page repeating `hello` could exhaust every slot. `--grace 1` so
      the reap after close is observable inside the test.
    */
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '--grace', '1', '127.0.0.1:3270']);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const first = await io.next('hello');
    expect(first['kind']).toBe('session');
    const id = String(first['id']);
    await io.settle();
    ws.send(JSON.stringify({ kind: 'hello' }));
    const reply = await io.next('the second hello');
    expect(reply['kind']).toBe('error');
    expect(String(reply['message'])).toMatch(/already said hello/);
    await io.settle();
    expect(registry.size(), 'a second hello must not build a second session').toBe(1);
    // The FIRST session is still this socket's, and still serves.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await io.next('a tab after the second hello'))['kind']).toBe('frame');
    ws.close();
    for (let waited = 0; waited < 100 && registry.peek(id) !== undefined; waited += 1) {
      await new Promise((r) => { setTimeout(r, 25); });
    }
    expect(registry.peek(id), 'the session must be detached and reaped after the grace').toBeUndefined();
    expect(registry.size()).toBe(0);
  });

  /*
    THE HOST'S ALARM, 2026-11-17 (Task 4 of the blink/intensify/bell plan). Core's `Session`
    emits `'alarm'` on a WCC sound-alarm bit; `main.ts` now forwards it as a new server message,
    `{kind:'alarm', visual}`, the way it already forwards `'screen'`/`'connect'`/`'disconnect'`.

    WHY THIS CANNOT USE THE `trace` THIS DESCRIBE ALREADY REPLAYS ON `hello`: `buildServer`'s
    session factory calls `session.replay()` SYNCHRONOUSLY, inside `registry.attach`, which runs
    and returns before `main.ts`'s `mine.on('alarm', ...)` is ever registered a few lines later in
    the SAME `hello` handler -- the identical ordering `screen` and `connect` have, which is
    harmless for THOSE because their state can be resent (the explicit `send()` right after
    registering). An alarm is an instant, not a state, and nothing can un-ring a bell this socket
    never heard -- so the FIRST hello's own trace alarm, if it had one, would be lost by
    construction, and a test against it would prove nothing about the listener this task adds.

    SO THE ALARM IS FIRED BY A SECOND, DIRECT CALL TO THE SESSION'S OWN PUBLIC `replay()`, after
    `hello` has already wired the socket's listeners -- exactly the `registry.peek(id)!` pattern
    already used above (`disconnect()`/`reconnect()`) and in the `-oversize auto` tests below, not
    a new seam. `disconnect()` first because `replay()` refuses a connected session; it is a
    no-op here (replay never sets `this.conn`) but costs nothing and matches that pattern.
  */
  it('sends the first title on the session message, and a title message on each connection change', async () => {
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '127.0.0.1:3270']);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const hello = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const first = (await hello)[0]!;
    expect(first['kind']).toBe('session');
    expect(typeof first['title']).toBe('string');

    const after: Array<Record<string, unknown>> = [];
    ws.addEventListener('message', (e) => {
      after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    });
    // A replay session is never connected, so disconnect() emits nothing; the gateway's forwarding
    // of the event is what is under test, so emit it as core would.
    (registry.peek(first['id'] as string)! as unknown as { emit(e: string): void }).emit('connection');
    const deadline = Date.now() + 2000;
    while (!after.some((m) => m['kind'] === 'title') && Date.now() < deadline) {
      await new Promise((r) => { setTimeout(r, 10); });
    }
    expect(after.find((m) => m['kind'] === 'title')).toEqual({ kind: 'title', text: 'TN3270 — not connected' });
    ws.close();
  });

  it('rings the host\'s alarm in the browser: forwards a new {kind:"alarm",visual} message', async () => {
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '127.0.0.1:3270']);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const hello = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const id = (await hello)[0]!['id'] as string;

    const after: Array<Record<string, unknown>> = [];
    ws.addEventListener('message', (e) => {
      after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    });
    const session = registry.peek(id)!;
    session.disconnect();
    session.replay(alarmTrace);

    const deadline = Date.now() + 2000;
    while (!after.some((m) => m['kind'] === 'alarm') && Date.now() < deadline) {
      await new Promise((r) => { setTimeout(r, 10); });
    }
    expect(after.find((m) => m['kind'] === 'alarm'),
      'the gateway must forward the session\'s alarm').toEqual({ kind: 'alarm', visual: false });
    ws.close();
  });

  it('sends visual:true when the gateway was started with -visualbell', async () => {
    const args = parseWebArgs(['--replay', trace, '--listen', '0', '-visualbell', '127.0.0.1:3270']);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const hello = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const id = (await hello)[0]!['id'] as string;

    const after: Array<Record<string, unknown>> = [];
    ws.addEventListener('message', (e) => {
      after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    });
    const session = registry.peek(id)!;
    session.disconnect();
    session.replay(alarmTrace);

    const deadline = Date.now() + 2000;
    while (!after.some((m) => m['kind'] === 'alarm') && Date.now() < deadline) {
      await new Promise((r) => { setTimeout(r, 10); });
    }
    expect(after.find((m) => m['kind'] === 'alarm')).toEqual({ kind: 'alarm', visual: true });
    ws.close();
  });

  it('accepts a proxied browser Origin ONLY when --allow-origin names it', async () => {
    // Pins Task 4b's flag all the way through `main.ts`. Without the wiring, `checkUpgrade` is
    // called with an empty list and every browser behind a Host-rewriting proxy is refused -- which
    // is the entire failure that task exists to prevent, and it was INERT to mutation until now.
    const proxied = 'https://gw.example';
    const named = await start(['--allow-origin', proxied]);
    const accepted = rawUpgrade({ port: named.port, token: named.token, origin: proxied });
    expect((await accepted.response).toString('latin1')).toMatch(/^HTTP\/1\.1 101 /);
    accepted.socket.destroy();
    stop?.(); stop = undefined;

    const plain = await start();
    const refused = rawUpgrade({ port: plain.port, token: plain.token, origin: proxied });
    expect((await refused.response).toString('latin1')).toMatch(/403/);
    refused.socket.destroy();
  });

  it('does not lose a frame that arrives in the SAME packet as the upgrade', async () => {
    // Node hands those bytes over as `head`, already read off the socket before `Connection` can
    // listen. Dropping them loses the client's first message -- here the `hello` itself, so the
    // session never starts and the browser waits forever with no error. Also INERT to mutation
    // before this test, because no browser and no Node client writes before the 101.
    const { port, token } = await start();
    const { socket, response } = rawUpgrade({
      port, token, body: maskedTextFrame(JSON.stringify({ kind: 'hello' })), expect: 4,
    });
    const raw = await response;
    expect(raw.toString('latin1')).toMatch(/^HTTP\/1\.1 101 /);
    const messages = serverMessagesFrom(raw);
    expect(messages.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    socket.destroy();
  });

  it('compares the token ONLY through tokenMatches, on both routes', () => {
    // A SOURCE SCAN, because the property is invisible to behavior: a plain `!==` rejects exactly
    // the same tokens and every functional test passes either way (measured -- that mutation is
    // inert). What differs is timing, and `handshake.ts` exports `tokenMatches` precisely so the
    // asset route cannot leak by timing while the upgrade route is careful. The same instinct as
    // `renderer-imports.test.ts`, which scans built output for a property no assertion can see.
    const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/tokenMatches\(given, args\.token\)/);
    expect(source).not.toMatch(/given\s*[!=]==\s*args\.token/);
  });

  it('refuses a quit action rather than stopping the gateway', async () => {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;
    const next = collect(ws, 1);
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'quit' } }));
    const got = await next;
    expect(got[0]!['kind']).toBe('error');
    expect(String(got[0]!['message'])).toMatch(/quit/i);
    ws.close();
  });

  it('SWALLOWS toggleKeypad without throwing, and STAYS UP to serve the next action', async () => {
    // THE SAME HOLE AS `quit`, AND IT WAS LIVE. `applyAction` throws on `toggleKeypad`, `main.ts`
    // calls it outside any try, and that runs in a socket 'data' handler -- so while this kind was
    // reachable but unhandled, one frame from any client ended the gateway PROCESS and took every
    // other operator's session down with it. Task 2 stopped that with a rejection in
    // `decodeClientMessage`; this task replaced the rejection with real handling, so what closes the
    // hole now is the interception in `main.ts` that returns BEFORE `applyAction`.
    //
    // IT ANSWERS WITH SILENCE NOW, AND THAT IS THE 2026-10-06 CHANGE. This test used to assert a
    // FRAME came back, because the gateway flipped a `showKeypad` flag and repainted. The web
    // keypad is a browser-side DOM overlay now: the server holds no keypad state, owes no repaint,
    // and the interception is an empty `return` whose ONLY job is keeping the kind away from
    // `applyAction`. So a frame here would mean the gateway had taken on work it should not have.
    //
    // THE SURVIVAL HALF IS NOW THE WHOLE TEST, and it is unchanged in intent: sending a real
    // action afterwards and getting a frame back is what proves the process is still up. Asserting
    // the interception alone would pass against a gateway that swallowed the action and then died,
    // since silence is what both look like.
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;

    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'toggleKeypad' } }));

    const after = collect(ws, 1);
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    // `toBe('frame')`, not `toBeTypeOf('string')`: the loose form this replaces was satisfied by an
    // `error` message too, so it proved the socket was answering and nothing about the action.
    //
    // AND IT IS EXACTLY ONE REPLY, which is what makes the silence above an assertion rather than
    // an absence of one: `collect(ws, 1)` resolves on the FIRST message, so had the toggle also
    // produced a frame this would have read that one and the `tab` frame would be left unread --
    // passing for the wrong reason. The count is the pin.
    expect((await after)[0]!['kind']).toBe('frame');
    ws.close();
  });

  it('accounts for EVERY kind in the Action union, and stays up after each one', async () => {
    /**
     * THE CLASS, NOT THE INSTANCE. `protocol.ts`'s second rule says a kind `applyAction` throws on
     * must grow either a rejection there or an interception in `main.ts` -- and until this test that
     * rule was PROSE WITH NO ENFORCEMENT. `toggleKeypad` spent a commit in the forbidden "neither"
     * state for exactly that reason: one 48-byte frame from any client ended the gateway process and
     * every other operator's session with it, and the whole suite stayed green. Nothing mechanical
     * could have caught it -- `applyAction`'s `satisfies never` proves exhaustiveness in `frontend`
     * and nothing here, and no test in this package enumerated the union.
     *
     * So every kind is sent over a live socket and every kind must be answered. The next
     * `applyAction` refusal reddens this the moment it lands, rather than depending on its author
     * reading a docstring in another package.
     *
     * THE SECOND HALF OF EACH STEP IS THE LOAD-BEARING ONE. A gateway that answers and then dies
     * passes the first assertion, because the reply is written before the process goes; the `tab`
     * afterwards is what proves it survived. In-process the throw surfaces as an unhandled error
     * rather than an exit, so the reply assertion is what actually reddens here -- but the pair is
     * what the property is, and `dist/main.js` driven as a child process is where the exit is
     * visible.
     */
    const kinds = actionKinds();
    // A FLOOR, not an equality: adding an action must not fail this, but a scan that stopped
    // matching must. Both the floor and the canaries now live beside the scan itself, so the
    // dispatch-table test in `frontend` sanity-checks it the same way.
    expect(kinds.length, 'the Action union scan found too few kinds to be right')
      .toBeGreaterThanOrEqual(ACTION_KIND_FLOOR);
    for (const canary of ACTION_KIND_CANARIES) {
      expect(kinds, 'the Action union scan missed a known kind').toContain(canary);
    }

    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    for (const want of ['session', 'atlas', 'geometryChoices', 'frame']) {
      expect((await io.next('hello'))['kind']).toBe(want);
    }
    await io.settle();

    for (const kind of kinds) {
      const action = { kind, ...(ACTION_FIELDS[kind] ?? {}) };
      ws.send(JSON.stringify({ kind: 'action', action }));
      if (SWALLOWED.includes(kind)) {
        // NO REPLY AT ALL IS THE CORRECT ANSWER for these, so there is nothing to read -- and
        // reading would block until `next`'s deadline and report the kind as hung. The survival
        // check below is what proves the gateway handled it rather than died on it, which is the
        // same property the other branches get from their reply.
        await io.settle();
      } else {
        const reply = await io.next(`the ${kind} action`);
        if (REFUSED.includes(kind)) {
          expect(reply['kind'], `${kind} must be refused, not applied`).toBe('error');
          expect(String(reply['message']), `${kind}'s refusal must name it`).toContain(kind);
        } else {
          // An `error` here means the gateway refused a kind nothing documents as refusable; a
          // timeout in `next` above means `applyAction` threw and took the handler with it.
          //
          // `ANSWERS` IS CONSULTED FOR THE EXPECTED KIND, which was a bare `'frame'` until
          // 2026-10-23: `copy` is answered with `copyText` and is the first kind here whose
          // correct reply is neither a frame, nor an error, nor silence. See that map's own note.
          const want = ANSWERS[kind] ?? 'frame';
          expect(reply['kind'], `${kind} must be answered with a ${want}`).toBe(want);
        }
        await io.settle();
      }
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
      expect((await io.next(`a tab after ${kind}`))['kind'],
        `the gateway must still serve actions after ${kind}`).toBe('frame');
      await io.settle();
    }
    ws.close();
    // Two sends a kind -- 80 for the 40 members on 2026-12-27, 50 for 25 when written -- and a
    // 25ms settle between them, so this is the one case here that does not fit the 5s default.
    // And it must not, or a single hanging kind would be reported as a whole-test timeout instead
    // of by name. See `reader`'s own 2s deadline.
  }, 30_000);

  it('REATTACHES to the same session without carrying display state across the socket', async () => {
    /*
      THIS WAS 'toggles the keypad per CONNECTION', AND MOST OF IT WAS DELETED ON 2026-10-06.

      It toggled the keypad three times and asserted the `keypad` region's presence, its top edge
      against the frame's old bottom, and the frame's new height against the lowest BUTTON -- all of
      which named things the server no longer sends. The web keypad is a browser-side DOM overlay:
      there is no `showKeypad` flag, no `DrawList.keypad`, and a `toggleKeypad` frame is answered
      with silence.

      WHAT SURVIVES IS THE PROPERTY THAT WAS NEVER ABOUT THE KEYPAD: a reattach returns the SAME
      session and the second connection inherits no display state from the first. That mattered
      because a gateway `Session` deliberately outlives its socket, so anything held per session is
      handed to whoever attaches next -- a different window, possibly a different person. The old
      test measured something sharp here and the measurement is worth keeping verbatim: with only
      the first two toggles, it PASSED against a flag stored per SESSION, because the second toggle
      left the preference OFF and a surviving flag had nothing to carry. Closing with it ON is what
      made per-session and per-connection give different answers.

      The overlay now starts hidden on every page load for exactly that reason -- the same rule
      arriving at the same answer one layer up, where `keypadOverlay.test.ts` pins it. So this test
      keeps the SESSION half, which is the half only a real socket can show.
    */
    const { url } = await start();
    const a = new WebSocket(url);
    await new Promise((r) => a.addEventListener('open', r, { once: true }));
    const first = collect(a, 4);
    a.send(JSON.stringify({ kind: 'hello' }));
    const id = (await first)[0]!['id'] as string;

    // A toggle still goes over the wire from a client that does not run the served bridge, and the
    // gateway must swallow it: no reply, and the session unharmed. Proven by what follows working.
    a.send(JSON.stringify({ kind: 'action', action: { kind: 'toggleKeypad' } }));
    const typed = collect(a, 1);
    a.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await typed)[0]!['kind']).toBe('frame');
    a.close();

    const b = new WebSocket(url);
    await new Promise((r) => b.addEventListener('open', r, { once: true }));
    const second = collect(b, 3);
    b.send(JSON.stringify({ kind: 'hello', sessionId: id }));
    const got = await second;
    // NO `session` MESSAGE: the same session came back, which is what makes this a reattach rather
    // than a fresh connection -- and a fresh connection would satisfy everything below for a much
    // less interesting reason.
    expect(got.map((m) => m['kind'])).toEqual(['atlas', 'geometryChoices', 'frame']);
    const frame = got.find((m) => m['kind'] === 'frame')!['list'] as FrameList;
    // AND THE FRAME CARRIES NO KEYPAD REGION, which is now a statement about the SHAPE of what the
    // server sends rather than about a toggle: `DrawList` has no such member any more, so this
    // would fail if one came back.
    expect('keypad' in frame).toBe(false);
    b.close();
  });

  it('logs an action BEFORE intercepting it, so an intercepted kind is still observable', async () => {
    /*
      ORDERING, and `toggleKeypad` is still the kind that shows it -- but the REASON changed on
      2026-10-06 and the old one is now false.

      It used to be that `--log-actions` was the only observable `browser-keys.mjs` had for the
      Ctrl-K chord, so an interception above the log line would make that chord unprovable. The web
      keypad is a client-side overlay now: the chord never crosses the socket, and that harness
      asserts its ABSENCE from this very log. So the old justification has expired.

      WHAT THE ORDERING STILL BUYS, and why this is not deleted: it is the ONLY way an intercepted
      action is visible to anyone at all. A kind that returns early reaches no `Session`, changes no
      screen and produces no frame -- so if the log line sat below the interception, a gateway
      swallowing actions it should have applied would look identical to one applying them. This
      kind is the one the suite can reach; the property is general.
    */
    const written: string[] = [];
    // CALLS THROUGH, rather than returning `true` and swallowing the write. Nothing else writes to
    // stdout in this window today, so a swallowing spy would be harmless -- and silently wrong the
    // day `buildServer` or `start` logs anything, which is the sort of gap that turns into a lost
    // diagnostic hours later. `bind` because the original needs its `this`.
    const through = process.stdout.write.bind(process.stdout);
    const spy = vi.spyOn(process.stdout, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stdout.write);
    try {
      // `--log-actions` needs `--replay`, which `start` always passes; `args.ts:173` refuses the
      // pair otherwise, because the log carries typed text.
      const { url } = await start(['--log-actions']);
      const ws = new WebSocket(url);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const first = collect(ws, 4);
      ws.send(JSON.stringify({ kind: 'hello' }));
      await first;
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'toggleKeypad' } }));
      // NO REPLY TO WAIT FOR -- the interception is silent now, where it used to repaint. A real
      // action afterwards gives this something to await, and doubles as the proof the gateway
      // survived: `collect` would hang if the handler had died on the throw.
      const next = collect(ws, 1);
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
      await next;
      ws.close();
      expect(written.join('')).toContain('action: {"kind":"toggleKeypad"}');
    } finally {
      spy.mockRestore();
    }
  });
});

/**
 * THE SELECTION PREFETCH, 2026-11-02 -- `selection` in, `selectionText` out. `copy`'s own case
 * above already covers the extraction itself (`ANSWERS`'s `copyText` entry, same fixture rect
 * shape); what is new here is where `selection` DIFFERS from `copy`, which is two things and not
 * one: it must repaint NOTHING, because a prefetch changes no screen, and it must ALWAYS reply,
 * even on an empty selection, because the browser is awaiting this `seq` by promise and `copy`'s
 * habit of sending nothing on `''` would leave that promise pending forever. See `main.ts`'s
 * comment on the arm these cases exercise for both.
 */
describe('served assets are revalidated, never reused stale', () => {
  /*
    MEASURED LIVE, 2026-11-05: after a pull, rebuild and gateway restart, a browser kept running its
    CACHED bridge and overlay, from before the picker's fixes. The page showed every choice grayed
    out while disconnected, and that was reported as a defect -- the second time on this project
    that stale code was mistaken for a regression. The gateway sent no cache headers at all, which
    lets a browser reuse a file heuristically without asking. `no-cache` means: store it, but
    revalidate before every use. The files are small and local, so the cost is nil.
  */
  async function headersOf(port: number, token: string, path: string): Promise<Headers> {
    // `connection: close`, or the keep-alive socket fetch leaves open holds the server's
    // `close()` in `afterEach`, and the test times out after passing.
    const res = await fetch(`http://127.0.0.1:${port}${path}?t=${token}`,
      { headers: { connection: 'close' } });
    expect(res.status, path).toBe(200);
    await res.arrayBuffer();
    return res.headers;
  }

  // THE PAGE ONLY, AND NOT THE MODULES, because under vitest `buildServer` comes from `src/`, and
  // `resolveAsset` finds the browser modules beside itself -- in `src/`, where no `.js` exists --
  // so fetching one here is a 500 (see 'an asset whose file is missing' below). Every asset goes through the one `writeHead` in
  // `main.ts`, so the page's header is the modules' header; the built gateway's `bridge.js` was
  // checked by hand with curl on 2026-11-05.
  it('sends Cache-Control: no-cache on the page', async () => {
    const { port, token } = await start();
    for (const path of ['/', '/index.html']) {
      expect((await headersOf(port, token, path)).get('cache-control'), path).toBe('no-cache');
    }
  });
});

/*
  A TABLE ENTRY WHOSE FILE IS MISSING. Before this, `main.ts` wrote a 200 and piped a
  `createReadStream` with no 'error' listener, so the ENOENT was an unhandled 'error' event that
  killed the GATEWAY PROCESS, and every browser's session with it. MEASURED 2026-11-06 by the
  install smoke, with `static/` left out of the tarball: `GET /` crashed the gateway, and every
  later request was ECONNREFUSED.

  The missing file here is a REAL one, not a mock: under vitest `resolveAsset` places web's own
  browser modules beside `src/main.ts`, where no `bridge.js` exists -- the same gap the note above
  `headersOf` describes.

  500, NOT 404: the path is in the table, so the gateway was supposed to have it. A 404 would say
  the browser asked for something that does not exist, and send whoever reads the console looking
  for a typo in an import map. A 500 says the installation is broken, which is the truth.
*/
describe('an asset whose file is missing', () => {
  it('is a 500 for that request, and the gateway still serves the next one', async () => {
    const { port, token } = await start();
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const missing = await fetch(`http://127.0.0.1:${port}/bridge.js?t=${token}`,
        { headers: { connection: 'close' } });
      expect(missing.status).toBe(500);
      await missing.arrayBuffer();
      const page = await fetch(`http://127.0.0.1:${port}/?t=${token}`, { headers: { connection: 'close' } });
      expect(page.status).toBe(200);
      expect(await page.text()).toMatch(/<html/i);
      // The operator is told which file, since the browser only sees a status.
      expect(err.mock.calls.map((c) => String(c[0])).join('')).toMatch(/bridge\.js/);
    } finally {
      err.mockRestore();
    }
  });
});

describe('the selection prefetch', () => {
  /** Handshake, then every message after it, so "nothing else was sent" is checkable. */
  async function attached(): Promise<{ ws: WebSocket; after: Array<Record<string, unknown>> }> {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;
    const after: Array<Record<string, unknown>> = [];
    ws.addEventListener('message', (e) => {
      after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    });
    return { ws, after };
  }

  it('answers with the extracted text and the request seq, and repaints NOTHING', async () => {
    /*
      STDOUT IS SPIED THE SAME WAY `--log-actions`'s test above does it -- calling through, and
      `mockRestore` in a `finally` -- because this is the one place that could leak a screen's text
      into the gateway's own log. `selection`'s log line is UNGATED (`main.ts`'s note on the `copy`
      arm gives the reason: an operator's own text, not typed characters), so the length is all it
      may ever print.
    */
    const written: string[] = [];
    const through = process.stdout.write.bind(process.stdout);
    const spy = vi.spyOn(process.stdout, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stdout.write);
    try {
      const { ws, after } = await attached();
      ws.send(JSON.stringify({
        kind: 'selection', seq: 41, rect: { top: 0, left: 0, bottom: 1, right: 11 },
      }));
      for (let waited = 0; waited < 40 && after.length === 0; waited += 1) {
        await new Promise((r) => { setTimeout(r, 25); });
      }
      // A FURTHER WINDOW, because a repaint after the answer is the defect and it would land late.
      await new Promise((r) => { setTimeout(r, 250); });
      ws.close();
      expect(after).toEqual([{ kind: 'selectionText', seq: 41, text: ' MENU\n OPTION ===>' }]);
      expect(written.join('')).toContain('selection: sent 18 chars to the browser');
      // THE SCREEN TEXT MUST NEVER REACH THE LOG -- kills a mutant that logged `${text}` instead
      // of `${text.length}`, which `toContain` above cannot: a line containing the right byte
      // count could still ALSO contain the text if the format string grew a second interpolation.
      expect(written.some((w) => w.includes('OPTION ===>'))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  /*
    A BLANK SELECTION STILL GETS A REPLY, AND THAT IS THE WHOLE POINT OF THIS CASE -- see the note
    on the `main.ts` arm this exercises: the browser is awaiting this `seq` by promise, and a
    skipped reply (the `copy` arm's `if (text !== '')` habit) would leave it pending forever. Row
    23 of the fixture is blank -- verified against the trace with `extractText`, not assumed from
    the other rows' visible text -- so a 1-row, full-width rect there is the shortest honest way to
    produce an empty extraction without faking one.
  */
  it('answers a blank selection with an empty string, never with silence', async () => {
    const { ws, after } = await attached();
    ws.send(JSON.stringify({
      kind: 'selection', seq: 7, rect: { top: 23, left: 0, bottom: 23, right: 79 },
    }));
    for (let waited = 0; waited < 40 && after.length === 0; waited += 1) {
      await new Promise((r) => { setTimeout(r, 25); });
    }
    ws.close();
    expect(after).toEqual([{ kind: 'selectionText', seq: 7, text: '' }]);
  });

  /*
    THIS EXERCISES THE DECODE PATH, NOT THIS ARM -- the refusal comes from `protocol.ts`'s
    `checkRect` (Task 2), reached before `main.ts` ever sees a `{kind:'selection'}` value. What
    this case PINS is the gateway's survival of a malformed frame: a `selection` with no `rect` at
    all must answer with `error` and keep serving the connection, the same property every other
    malformed client message in this file is held to.
  */
  it('refuses a malformed selection with an error frame, and keeps serving', async () => {
    const { ws, after } = await attached();
    ws.send(JSON.stringify({ kind: 'selection', seq: 1 }));
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    for (let waited = 0; waited < 80 && after.length < 2; waited += 1) {
      await new Promise((r) => { setTimeout(r, 25); });
    }
    ws.close();
    expect(after.map((m) => m['kind'])).toEqual(['error', 'frame']);
    expect(String(after[0]!['message'])).toMatch(/selection needs a rect/);
  });
});

describe('mouse clicks', () => {
  /*
    THE GATEWAY HALF OF 15d PIECE A, 2026-12-22. `main.ts` resolves a `click` with `resolveClick`
    against the socket's own session and answers by outcome: `dropped` with NOTHING (never an
    `error`, which the page would paint over the screen), `moved` with a frame, `selected` with a
    frame and THEN a `select` carrying the click's `gen` -- in that order, because the renderer's
    `onFrame` clears the selection a `select` paints.

    `moved` IS NOT REACHABLE HERE: a `--replay` session is never in 3270 mode (`Session.replay`
    never assigns a telnet layer), so every click 1 is dropped. That drop is asserted instead, as
    the property the browser harness depends on: silence, not an error.
  */
  async function attached(): Promise<{ ws: WebSocket; after: Array<Record<string, unknown>> }> {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;
    const after: Array<Record<string, unknown>> = [];
    ws.addEventListener('message', (e) => {
      after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
    });
    return { ws, after };
  }
  /** Run `body` with stdout captured (and still written), so the click log line is checkable. */
  async function withStdout(body: (written: string[]) => Promise<void>): Promise<void> {
    const written: string[] = [];
    const through = process.stdout.write.bind(process.stdout);
    const spy = vi.spyOn(process.stdout, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stdout.write);
    try { await body(written); } finally { spy.mockRestore(); }
  }
  const quiet = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

  it('answers a double-click with a frame and THEN a select carrying its gen, and logs no text', async () => {
    await withStdout(async (written) => {
      const { ws, after } = await attached();
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 0, col: 2, clicks: 2, gen: 41 } }));
      for (let waited = 0; waited < 40 && after.length < 2; waited += 1) await quiet(25);
      await quiet(100);
      ws.close();
      expect(after.map((m) => m['kind'])).toEqual(['frame', 'select']);
      // Row 0 of the fixture is ` MENU ...`: the word under column 2 is columns 1-4.
      expect(after[1]).toEqual({ kind: 'select', rect: { top: 0, left: 1, bottom: 0, right: 4 }, gen: 41 });
      // THE WHOLE LINE, EXACTLY: a format string that grew a second interpolation (the word's
      // text, say) would still `toContain` the right prefix, and fails this.
      const clickLines = written.join('').split('\n').filter((l) => l.startsWith('click '));
      expect(clickLines).toEqual(['click 2 at (0,2): selected 0,1-0,4']);
    });
  });

  it('click 1 moves the cursor and click 2 puts it back: the SESSION keeps the saved address', async () => {
    /*
      THE ONLY CASE THAT REACHES `ClickState`. Under `--replay` a click 1 always drops, so without
      this a fresh state per click, or no state at all, would pass every other case here. 3270
      mode is FORCED on the prototype for this case alone and restored in `finally`; the session
      is fetched through the registry's observe-only `peek`, by the id `hello` returned.
    */
    const mode = vi.spyOn(Session.prototype, 'is3270Mode').mockReturnValue(true);
    try {
      await withStdout(async (written) => {
        const { url, registry } = await start();
        const ws = new WebSocket(url);
        await new Promise((r) => ws.addEventListener('open', r, { once: true }));
        const first = collect(ws, 4);
        ws.send(JSON.stringify({ kind: 'hello' }));
        const id = String((await first)[0]!['id']);
        const session = registry.peek(id)!;
        const c0 = session.screen.cursor;
        expect(c0, 'the fixture cursor must differ from the click target').not.toBe(180);
        const after: Array<Record<string, unknown>> = [];
        ws.addEventListener('message', (e) => {
          after.push(JSON.parse(inflateSync(Buffer.from(e.data as ArrayBuffer)).toString()) as Record<string, unknown>);
        });

        ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 2, col: 20, clicks: 1, gen: 1 } }));
        for (let waited = 0; waited < 40 && after.length < 1; waited += 1) await quiet(25);
        await quiet(100);
        expect(after.map((m) => m['kind'])).toEqual(['frame']);
        expect(written.join('')).toContain('click 1 at (2,20): moved cursor=180\n');
        expect(session.screen.cursor).toBe(180);

        after.length = 0;
        ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 2, col: 20, clicks: 2, gen: 2 } }));
        for (let waited = 0; waited < 40 && after.length < 2; waited += 1) await quiet(25);
        await quiet(100);
        ws.close();
        expect(after.map((m) => m['kind'])).toEqual(['frame', 'select']);
        expect(session.screen.cursor, 'click 2 must restore the cursor click 1 moved from').toBe(c0);
      });
    } finally {
      mode.mockRestore();
    }
  });

  it('answers a triple-click with the whole line, frame first', async () => {
    const { ws, after } = await attached();
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 3, col: 9, clicks: 3, gen: 2 } }));
    for (let waited = 0; waited < 40 && after.length < 2; waited += 1) await quiet(25);
    await quiet(100);
    ws.close();
    expect(after.map((m) => m['kind'])).toEqual(['frame', 'select']);
    expect(after[1]).toEqual({ kind: 'select', rect: { top: 3, left: 0, bottom: 3, right: 79 }, gen: 2 });
  });

  it('-cc reaches the word a double-click finds', async () => {
    /*
      Row 1 of the fixture is ` OPTION ===>`. By default `=` and `>` are different classes, so the
      word under column 9 is the `===` run alone (8-10); `-cc 61-62:48` puts both in the
      alphanumeric class, and the word grows to take the `>` (8-11). The gateway reading
      `DEFAULT_CHAR_CLASS` instead of `-cc`'s table would answer 8-10 both times.
    */
    const wordAt9 = async (extra: string[]): Promise<unknown> => {
      const { url } = await start(extra);
      const ws = new WebSocket(url);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const first = collect(ws, 4);
      ws.send(JSON.stringify({ kind: 'hello' }));
      await first;
      const answer = collect(ws, 2);
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row: 1, col: 9, clicks: 2, gen: 3 } }));
      const got = await answer;
      ws.close();
      stop?.(); stop = undefined;
      return got[1]!['rect'];
    };
    expect(await wordAt9([])).toEqual({ top: 1, left: 8, bottom: 1, right: 10 });
    expect(await wordAt9(['-cc', '61-62:48'])).toEqual({ top: 1, left: 8, bottom: 1, right: 11 });
  });

  it.each([
    [{ row: 0, col: 2, clicks: 1 }, 'click 1 at (0,2): dropped, not in 3270 mode\n'],
    [{ row: 24, col: 0, clicks: 2 }, 'click 2 at (24,0): dropped, off the screen (24x80)\n'],
  ])('DROPS %j SILENTLY -- no error, no frame -- logs it, and keeps serving', async (click, line) => {
    await withStdout(async (written) => {
      const { ws, after } = await attached();
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', ...click, gen: 5 } }));
      await quiet(250);
      expect(after).toEqual([]);
      expect(written.join('')).toContain(line);
      ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
      for (let waited = 0; waited < 40 && after.length === 0; waited += 1) await quiet(25);
      ws.close();
      expect(after.map((m) => m['kind'])).toEqual(['frame']);
    });
  });

  it('SWALLOWS selected: nothing is sent back', async () => {
    const { ws, after } = await attached();
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'selected', rect: { top: 0, left: 0, bottom: 1, right: 9 } } }));
    await quiet(250);
    ws.close();
    expect(after).toEqual([]);
  });

  describe('light pen', () => {
    /*
      15d piece B. `main.ts` hands the cell to `resolveLightpen` and repaints on `sent`, `toggled`
      and `bell`, never on `dropped` or `refused`. A `--replay` session is never connected, so the
      real `lightpenSelect` refuses every press; the repainting branch is reached by stubbing it on
      the prototype, which also shows the address the gateway computed. Core's tests own the rules.
    */
    const press = (row: number, col: number): string =>
      JSON.stringify({ kind: 'action', action: { kind: 'lightpen', row, col } });

    it.each([
      [0, 0, 'lightpen at (0,0): refused, not connected\n'],
      [24, 0, 'lightpen at (24,0): dropped, off the screen (24x80)\n'],
    ])('answers a lightpen at (%i,%i) with SILENCE, logs it, keeps serving',
      async (row, col, line) => {
      await withStdout(async (written) => {
        const { ws, after } = await attached();
        ws.send(press(row, col));
        await quiet(250);
        expect(after).toEqual([]);
        expect(written.join('')).toContain(line);
        ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
        for (let waited = 0; waited < 40 && after.length === 0; waited += 1) await quiet(25);
        ws.close();
        expect(after.map((m) => m['kind'])).toEqual(['frame']);
      });
    });

    it.each([
      [{ kind: 'toggled', designator: '>' } as const, 'toggled to >'],
      [{ kind: 'bell', reason: 'not selectable' } as const, 'bell, not selectable'],
    ])('REPAINTS a %j lightpen, selecting the address of the pressed cell', async (out, said) => {
      const pen = vi.spyOn(Session.prototype, 'lightpenSelect').mockReturnValue(out);
      try {
        await withStdout(async (written) => {
          const { ws, after } = await attached();
          ws.send(press(2, 1));
          for (let waited = 0; waited < 40 && after.length === 0; waited += 1) await quiet(25);
          await quiet(100);
          ws.close();
          expect(after.map((m) => m['kind'])).toEqual(['frame']);
          expect(pen.mock.calls).toEqual([[161]]);
          expect(written.join('')).toContain(`lightpen at (2,1): ${said}\n`);
        });
      } finally {
        pen.mockRestore();
      }
    });
  });
});

/*
 * `-selecturl` (15d piece C2, 2026-12-27): the click arm passes `{ selectUrl: args.selectUrl ===
 * true }` to `resolveClick`, and a `selected` outcome carrying a `url` puts it on the `select` it
 * sends. These three cases were checked against the real `resolveClick`/`Session.replay` pipeline
 * before being written here, not taken on the plan's say-so: without the flag, a double click
 * inside the URL selects only the plain-word run `example` (columns 13-19, `/` and `.` are their
 * own classes); with it, the whole URL (columns 5-25) and its text; and a double click in the
 * hidden field never yields a `url` even with the flag on, because `wordAt`/`wordText` read a
 * hidden cell as a space (`frontend/src/wordSelect.ts`), so the word under it is the row's entire
 * blank run, not `https://hidden.example/`.
 */
describe('-selecturl', () => {
  async function clickAt(extra: string[], row: number, col: number): Promise<Record<string, unknown>> {
    const { url } = await start(['--replay', selectionExtrasTrace, ...extra]);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    await first;
    const answer = collect(ws, 2);
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'click', row, col, clicks: 2, gen: 9 } }));
    const got = await answer;
    ws.close();
    stop?.(); stop = undefined;
    return got[1]!;
  }

  it('without the flag, selects only the word under the double click', async () => {
    const select = await clickAt([], 0, 15);
    expect(select).toEqual({ kind: 'select', rect: { top: 0, left: 13, bottom: 0, right: 19 }, gen: 9 });
    expect(select['url']).toBeUndefined();
  });

  it('with -selecturl, selects the whole URL and carries its text', async () => {
    const select = await clickAt(['-selecturl'], 0, 15);
    expect(select).toEqual({
      kind: 'select', rect: { top: 0, left: 5, bottom: 0, right: 25 }, gen: 9,
      url: 'https://example.com/x',
    });
  });

  it('with -selecturl, a hidden field never yields a url', async () => {
    const select = await clickAt(['-selecturl'], 1, 10);
    expect(select).toEqual({ kind: 'select', rect: { top: 1, left: 0, bottom: 1, right: 79 }, gen: 9 });
    expect(select['url']).toBeUndefined();
  });
});

describe('a host the gateway cannot reach', () => {
  it('SAYS SO ON STDERR, naming the host and the cause', async () => {
    /*
      THE LIVE PASS OF 2026-10-27 LOST MOST OF AN EVENING TO THIS. The gateway could not resolve
      its host -- `ENOTFOUND`, as unambiguous as errors get -- and printed NOTHING, because the
      factory's `connect` ended in `.catch(() => {})`. The browser showed `X Disconnected`, which is
      the 3270 OPERATOR STATUS LINE and indistinguishable from a gateway fault, so bind, origin,
      auth and the upgrade were all debugged first and all were fine.

      A REFUSED PORT, NOT AN UNRESOLVABLE NAME: both reject the same promise, and a refused
      loopback port fails in milliseconds with no resolver involved. The port is one the kernel
      just handed out and then took back, so nothing is listening on it.
    */
    const probe = createServer();
    await new Promise<void>((r) => { probe.listen(0, '127.0.0.1', r); });
    const dead = (probe.address() as { port: number }).port;
    await new Promise<void>((r) => { probe.close(() => { r(); }); });

    const written: string[] = [];
    const through = process.stderr.write.bind(process.stderr);
    const spy = vi.spyOn(process.stderr, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stderr.write);
    try {
      const args = parseWebArgs(['--listen', '0', '-insecure', `127.0.0.1:${dead}`]);
      const { server, registry } = buildServer(args);
      await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
      const port = (server.address() as { port: number }).port;
      stop = () => { registry.closeAll(); server.close(); };
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      ws.send(JSON.stringify({ kind: 'hello' }));
      for (let waited = 0; waited < 80 && !written.join('').includes('ECONNREFUSED'); waited += 1) {
        await new Promise((r) => { setTimeout(r, 25); });
      }
      ws.close();
    } finally {
      spy.mockRestore();
    }
    const line = written.find((w) => w.includes('ECONNREFUSED'));
    expect(line, 'a refused host must be reported on stderr').toBeDefined();
    expect(line).toContain(`127.0.0.1:${dead}`);
  });
});

describe('socket-carried file transfer', () => {
  /*
    WHAT THIS SUITE PROVES AND WHAT IT CANNOT, which decides every case in it.

    IT PROVES THE WIRING, over a real socket with a real `startTransfer`: that `main.ts` reaches
    `transferGateway.ts` at all, that it does so ABOVE the `kind !== 'action'` guard rather than
    in the dead code past it, that a refusal answers on this socket and LEAVES IT OPEN, and that
    the 3270 session survives each one.

    IT CANNOT PROVE ANY SUCCESSFUL TRANSFER. Every gateway here runs under `--replay`, and
    `Session.replay` builds its own local `TelnetLayer` rather than assigning `this.telnet`
    (`core/src/session.ts:1626-1668`) -- so `is3270Mode()` is FALSE on a replayed session, MEASURED
    2026-10-07 against all four fixture traces. `startTransfer`'s first guard is exactly that
    (`transferRun.ts:90`), so a `transferStart` that gets all the way through can only ever come
    back `not in 3270 mode`. THAT IS WHY `transferGateway.test.ts` EXISTS and injects the driver:
    the receive path, the progress relay, the chunk-out and the zero-byte receive are unreachable
    from here, and would have been unmutatable had they been written into this file's closure.

    The one thing that refusal IS good for is the case it names below: `startTransfer`'s early
    refusal never calls `onDone`, so a gateway that failed to report it at the call site would go
    silent -- and here that is the ONLY arm, which makes this the sharpest place to pin it.
  */

  /** Open, handshake, and settle past the unprompted session/atlas/frame. */
  async function connected(extra: string[] = []): Promise<{
    ws: WebSocket; r: ReturnType<typeof reader>;
  }> {
    const { url } = await start(extra);
    const ws = new WebSocket(url);
    await new Promise((res) => { ws.addEventListener('open', res, { once: true }); });
    const r = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    // WAIT FOR THE HANDSHAKE BY COUNT, then settle. `settle()` alone measures quiet from the last
    // message OR from when the reader was made, so on a slow runner -- the first macOS CI run,
    // 2026-11-06 -- it returned before `session` had even arrived, and the test then read
    // `session` as the reply to its transfer. On Linux the reply always beat the 25 ms window.
    const kinds = [];
    for (let i = 0; i < 4; i++) kinds.push((await r.next(`handshake message ${i + 1}`))['kind']);
    expect(kinds).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    await r.settle();
    return { ws, r };
  }

  const SEND = ['Direction=send', 'LocalFile=local.txt', 'HostFile=HOST.FILE'];

  /** The gateway must still serve actions -- the property every case here shares. */
  async function stillAlive(ws: WebSocket, r: ReturnType<typeof reader>, what: string): Promise<void> {
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await r.next(`a tab after ${what}`))['kind'],
      `the gateway must still serve actions after ${what}`).toBe('frame');
  }

  it('refuses a declared total over 10 MB WITHOUT closing the socket', async () => {
    const { ws, r } = await connected();
    ws.send(JSON.stringify({
      kind: 'transferChunk', seq: 0, total: 10 * 1024 * 1024 + 1, bytes: 'AQ==',
    }));
    const msg = await r.next('the oversize transferChunk');
    expect(msg['kind']).toBe('transferDone');
    expect(msg['ok']).toBe(false);
    expect(String(msg['error'])).toMatch(/exceeds the 10485760-byte limit/);
    // THE PROPERTY THAT MATTERS, and it is why `ChunkReassembler`'s constructor throw is caught
    // rather than allowed to escape: a throw out of this socket 'data' handler ends the PROCESS
    // (`wsserver.ts:30-34`), and even a deliberate close would take this operator's whole 3270
    // session with it over a client bug.
    expect(ws.readyState, 'a refusal must not close the socket').toBe(WebSocket.OPEN);
    await r.settle();
    await stillAlive(ws, r, 'an oversize chunk');
    ws.close();
  });

  it('does not send an EMPTY file after refusing an over-cap chunk', async () => {
    /*
      A DEFECT IN THIS TASK'S FIRST IMPLEMENTATION, found by self-review and measured 2026-10-07
      against the built `dist`. `ChunkReassembler`'s refusals from `accept` leave a LATCHED object
      behind, which is how the gateway tells a refused upload from the legal zero-byte one; its
      CONSTRUCTOR's throw assigns nothing, so `staging` stayed `undefined` and the following
      `transferStart` was treated as an empty file -- `startTransfer` was called with a zero-length
      source.

      WHAT THAT COSTS AN OPERATOR, which is why it is worth a socket-level case of its own: they
      ask to send a file that is too large, are correctly refused, and the gateway then uploads an
      EMPTY FILE to the host dataset they named -- under `Exist=replace`, destroying it -- and
      reports success. The `not in 3270 mode` this suite's gateway would answer instead is the
      tell: it means the start reached `startTransfer` at all.
    */
    const { ws, r } = await connected();
    ws.send(JSON.stringify({
      kind: 'transferChunk', seq: 0, total: 10 * 1024 * 1024 + 1, bytes: 'AQ==',
    }));
    expect(String((await r.next('the oversize chunk'))['error']))
      .toMatch(/exceeds the 10485760-byte limit/);
    await r.settle();
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await r.next('the transferStart after an over-cap refusal');
    expect(String(msg['error']), 'a refused upload must not become an empty one')
      .toMatch(/was refused/);
    // AND NOT `not in 3270 mode`, which is what reaching `startTransfer` looks like here.
    expect(String(msg['error'])).not.toMatch(/3270/);
    ws.close();
  });

  it('refuses an out-of-sequence chunk, and the session survives it', async () => {
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 4, bytes: 'AQI=' }));
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 9, total: 4, bytes: 'AwQ=' }));
    const msg = await r.next('the out-of-sequence transferChunk');
    expect(msg['ok']).toBe(false);
    expect(String(msg['error'])).toMatch(/out of sequence/);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    await r.settle();
    await stillAlive(ws, r, 'an out-of-sequence chunk');
    ws.close();
  });

  it('answers a GOOD chunk with silence, which is what the browser half expects', async () => {
    // `transferBridge.sendFile` sends every chunk and then `transferStart` without waiting for
    // any reply (`transferBridge.ts:213-227`), so a per-chunk acknowledgement would be a message
    // the browser must learn to ignore. The `tab` afterwards is what makes the silence an
    // assertion rather than an absence of one -- `next` would read an ack as the tab's frame.
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 2, bytes: 'AQI=' }));
    await r.settle();
    await stillAlive(ws, r, 'a good chunk');
    ws.close();
  });

  it('refuses transferStart before the declared bytes have all arrived', async () => {
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 99, bytes: 'AQI=' }));
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await r.next('the premature transferStart');
    expect(msg['ok']).toBe(false);
    expect(String(msg['error'])).toMatch(/incomplete: 2 of 99 bytes/);
    ws.close();
  });

  it('refuses a transferStart whose staged chunk fell SHORT through lenient base64', async () => {
    /*
      THE STALL THIS TASK OWNS, DRIVEN OVER A REAL SOCKET.

      `'AQ!DBA'` is the 6-byte-looking encoding of a 6-byte file with a `!` in it, and
      `Buffer.from(s, 'base64')` SKIPS what it cannot use rather than throwing (`protocol.ts`
      :294-297) -- so the gateway stages FEWER bytes than the client declared, with no overrun for
      `ChunkReassembler` to refuse and `complete()` left false. Before this task that was the end
      of it: no `transferDone` was ever sent, and the operator watched a progress line stop with
      nothing in any console. `transferStart` is where it is now caught, because that is the
      earliest moment short can be told from unfinished.
    */
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 6, bytes: 'AQ!DBA' }));
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await r.next('the short-chunk transferStart');
    expect(msg['kind']).toBe('transferDone');
    expect(msg['ok']).toBe(false);
    // 3 OF 6 IS THE MEASURED DECODE, and the number was measured rather than reasoned: this
    // assertion first said 4, on the arithmetic that `'AQ!DBA'` is "8 characters minus one". It
    // is SIX characters, the `!` leaves five usable, and five base64 characters decode to 3
    // bytes. The suite answered `3 of 6` and the comment was the thing that was wrong -- which is
    // the whole argument for pinning the number instead of matching a generic word.
    expect(String(msg['error'])).toMatch(/incomplete: 3 of 6 bytes/);
    await r.settle();
    await stillAlive(ws, r, 'a short chunk');
    ws.close();
  });

  it('reports a bad keyword list, which the operator typed', async () => {
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 2, bytes: 'AQI=' }));
    ws.send(JSON.stringify({
      kind: 'transferStart', keywords: ['Direction=send', 'Nonsense=1'],
    }));
    const msg = await r.next('the bad-keyword transferStart');
    expect(msg['ok']).toBe(false);
    // `transferCommand` THROWS on this (`frontend/src/transfer.ts:460-464`) and this runs inside a
    // socket 'data' handler, so an uncaught one would end the gateway and every other operator's
    // session. The `tab` below is what proves it did not.
    expect(String(msg['error'])).toMatch(/unknown option 'Nonsense'/);
    await r.settle();
    await stillAlive(ws, r, 'a bad keyword list');
    ws.close();
  });

  it('reports startTransfer\'s OWN refusal, which never reaches onDone', async () => {
    /*
      `startTransfer` returns `{ok:false, error}` for everything checkable locally and `onDone` is
      NEVER CALLED in that case (`transferRun.ts:80-83`), so the refusal has to be reported at the
      call site or it is lost entirely -- a form that goes quiet with nothing anywhere.

      AND THIS IS THE ONE ARM A REPLAYED GATEWAY CAN TAKE, which makes this the sharpest place in
      the repo to pin it: `is3270Mode()` is false on a replayed session (see this suite's header),
      which is `startTransfer`'s very first guard. The message is asserted exactly, because a
      generic "a string arrived" would also pass against a gateway that invented its own text and
      threw the driver's away.
    */
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 2, bytes: 'AQI=' }));
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await r.next('the transferStart');
    expect(msg['kind']).toBe('transferDone');
    expect(msg['ok']).toBe(false);
    expect(msg['error']).toBe('not in 3270 mode');
    await r.settle();
    await stillAlive(ws, r, 'a refused transfer');
    ws.close();
  });

  it('repaints after a start, because a transfer TYPES into the screen', async () => {
    /*
      MEASURED 2026-10-07: `primeAndType`'s three keyboard calls -- `home()`, `eraseEOF()`,
      `typeString(command)` (`transferRun.ts:524-575`) -- change the screen buffer and emit ZERO
      `screen` events, so this socket's three session listeners see nothing and the browser would
      show a screen without the IND$FILE command on it until the host next spoke. Same measurement
      `main.ts`'s action path already carries for a local action.

      THIS GATEWAY REFUSES THE TRANSFER BEFORE TYPING ANYTHING -- not in 3270 mode is the first
      guard of all -- so what this case pins is that the frame comes on the REFUSAL path too, which
      is the half most likely to be dropped as pointless. It is not: `eraseEOF` runs before
      `typeString`, whose own failure is a returned refusal, so a refused start can leave the
      operator's field already nulled.
    */
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 2, bytes: 'AQI=' }));
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    expect((await r.next('the transferStart'))['kind']).toBe('transferDone');
    // THE FRAME IS THE ASSERTION, and the ORDER is too: the outcome first, then the repaint.
    expect((await r.next('the repaint after a transferStart'))['kind']).toBe('frame');
    ws.close();
  });

  it('swallows a transferCancel with nothing running, and stays up', async () => {
    // `transferBridge.cancel()` sends one unconditionally (`transferBridge.ts:331-340`), including
    // when the operator closes a form that never started. Answering it would be a `transferDone`
    // for a transfer that never existed.
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferCancel' }));
    await r.settle();
    await stillAlive(ws, r, 'a transferCancel');
    ws.close();
  });

  it('a transferCancel DROPS the staged upload, which is its only socket-visible effect', async () => {
    /*
      THE CANCEL BRANCH WAS INERT TO MUTATION UNTIL THIS CASE -- measured 2026-10-07: replacing
      `transfer.cancel()` in `main.ts` with a bare `return` left all 308 cases in this package
      green. Every other cancel case here sends one with nothing running, where doing nothing and
      canceling nothing are indistinguishable; and this gateway cannot have a LIVE run to cancel,
      because `is3270Mode()` is false under `--replay` (see this suite's header).

      WHAT IS STILL OBSERVABLE IS THE STAGING CLEAR. Stage an incomplete upload, cancel, then
      start: with the cancel wired, the staging is gone and the start proceeds as the legal
      zero-byte upload to be refused by the session's own 3270 guard. Without it, the half-filled
      buffer survives and the start is refused `incomplete: 2 of 99 bytes` -- which is also the
      operator-visible bug the clear exists to prevent, since a canceled half-upload left in place
      makes every later transfer on this connection fail for the life of the socket.
    */
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 99, bytes: 'AQI=' }));
    ws.send(JSON.stringify({ kind: 'transferCancel' }));
    await r.settle();
    ws.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await r.next('the transferStart after a cancel');
    expect(String(msg['error']), 'a cancel must drop the staged upload').toBe('not in 3270 mode');
    ws.close();
  });

  it('rejects a malformed transfer message without killing the session', async () => {
    const { ws, r } = await connected();
    ws.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 3, bytes: 42 }));
    const msg = await r.next('the malformed transferChunk');
    // AN `error` AND NOT A `transferDone`, which is the one place the two answers differ: a decode
    // failure is caught by `main.ts`'s existing `try` around `decodeClientMessage` and never
    // reaches the transfer code at all. The distinction matters because it means a chunk refused
    // at DECODE leaves no trace in the staging -- which is half the reason the short-chunk check
    // lives at `transferStart` rather than in `protocol.ts`.
    expect(msg['kind']).toBe('error');
    expect(ws.readyState).toBe(WebSocket.OPEN);
    await r.settle();
    await stillAlive(ws, r, 'a malformed chunk');
    ws.close();
  });

  it('keeps one connection\'s staged upload out of another\'s, on the SAME session', async () => {
    /*
      THE ISOLATION PROPERTY, and it takes two sockets to show: one operator's staged upload must
      not be reachable from another's connection, and a reattaching client must not inherit it.

      `--grace 30` is what makes this sharp rather than vacuous. Without it the session is gone by
      the time the second socket attaches and gets a brand-new one, so the staging would be fresh
      for a much less interesting reason. With it, the SECOND SOCKET REATTACHES TO THE VERY SESSION
      THE FIRST STAGED AGAINST -- asserted below by the absence of a `session` message -- and its
      `transferStart` must still find nothing.

      THE FIRST STAGING IS DELIBERATELY INCOMPLETE, AND THAT IS WHAT MAKES THIS OBSERVABLE AT
      ALL -- the first version of this case staged a COMPLETE one and could not tell the two
      outcomes apart. "Nothing staged" is a LEGAL ZERO-BYTE UPLOAD on this protocol
      (`transferGateway.ts`'s `start` records why), so with isolation working the second socket's
      `transferStart` reaches `startTransfer` and comes back `not in 3270 mode` -- which is exactly
      what a gateway that HANDED OVER a complete staging would also say. Measured: the assertion
      read `not in 3270 mode` in both worlds and proved nothing.

      An INCOMPLETE staging separates them, because a leak is then reported BY ITS NUMBERS: a
      second socket that inherited it answers `incomplete: 2 of 99 bytes`, naming bytes the second
      operator never sent, while an isolated one answers `not in 3270 mode`.
    */
    const { url } = await start(['--grace', '30']);
    const a = new WebSocket(url);
    await new Promise((res) => { a.addEventListener('open', res, { once: true }); });
    const ra = reader(a);
    a.send(JSON.stringify({ kind: 'hello' }));
    const first = await ra.next('hello');
    expect(first['kind']).toBe('session');
    const id = String(first['id']);
    await ra.settle();
    // INCOMPLETE ON PURPOSE -- see the note above. 2 of 99, so a leak names itself.
    a.send(JSON.stringify({ kind: 'transferChunk', seq: 0, total: 99, bytes: 'AQI=' }));
    await ra.settle();
    a.close();

    const b = new WebSocket(url);
    await new Promise((res) => { b.addEventListener('open', res, { once: true }); });
    const rb = reader(b);
    b.send(JSON.stringify({ kind: 'hello', sessionId: id }));
    // NO `session` MESSAGE: the same session came back, which is what makes this a reattach.
    expect((await rb.next('the reattach'))['kind']).toBe('atlas');
    await rb.settle();
    b.send(JSON.stringify({ kind: 'transferStart', keywords: SEND }));
    const msg = await rb.next('the reattached transferStart');
    expect(msg['ok']).toBe(false);
    // `not in 3270 mode` IS THE PASSING ANSWER HERE, which reads backwards until the note above is
    // read: it means this socket's `transferStart` got all the way to `startTransfer` with its OWN
    // empty staging, which is the legal zero-byte upload, and was then refused by the replayed
    // session's first guard. An `incomplete` answer would mean it had inherited bytes the first
    // socket staged -- 99 declared, 2 arrived, neither of them this operator's.
    expect(String(msg['error']), 'a reattaching client must not inherit a staged upload')
      .toBe('not in 3270 mode');
    expect(String(msg['error'])).not.toMatch(/incomplete/);
    b.close();
  });

  it('refuses the kinds ABOVE the action guard, which is where they have to be', () => {
    /*
      A SOURCE SCAN, for a property no assertion above can see: the three branches must sit ABOVE
      `if (msg.kind !== 'action') return;` and not below it.

      THIS PLAN'S DRAFT SAID TO PUT THEM BELOW -- "after the existing `action` case" -- and that is
      DEAD CODE: measured 2026-10-07 as `TS2367` (unsatisfiable comparison, no overlap) plus
      `TS2339` (no `seq`). So the mistake does not compile today, and a scan is still worth having
      because the mistake that DOES compile is the opposite one: moving the guard up above them,
      which typechecks perfectly and silently restores the stall this whole task exists to close.
      `vitest` does not typecheck either way, and the behavioral cases above would all go quiet
      rather than fail with a reason -- `next`'s 2s deadline naming a kind that hung.

      The same instinct as this file's `tokenMatches` scan and `renderer-imports.test.ts`.

      LINE NUMBERS AND NOT `indexOf` OFFSETS, which the first draft used and which FAILED for a
      reason worth keeping: `main.ts`'s own comment above those branches QUOTES THE GUARD
      VERBATIM, to say what it is and why they sit above it. So the first textual occurrence of the
      guard is inside a comment, 1249 characters ahead of the real statement, and the scan reported
      the correctly-placed branches as unreachable. A line whose TRIMMED text STARTS WITH the
      statement cannot match a quotation inside a block comment, where every line is indented prose.
    */
    const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const lines = source.split('\n');
    const lineOf = (code: string, what: string): number => {
      const at = lines.findIndex((l) => l.trim().startsWith(code));
      expect(at, `${what} must still be in main.ts`).toBeGreaterThan(0);
      return at;
    };
    const guard = lineOf("if (msg.kind !== 'action') return;", 'the action guard');
    for (const kind of ['transferChunk', 'transferStart', 'transferCancel']) {
      expect(lineOf(`if (msg.kind === '${kind}')`, kind),
        `${kind} must be handled ABOVE the action guard, or it is unreachable`)
        .toBeLessThan(guard);
    }
    // AND THE `transferForm` INTERCEPTION STAYS, which this task was explicitly told not to
    // replace with real handling: `applyAction` still THROWS on that kind
    // (`frontend/src/actions.ts:57-59`) and the browser opens the form itself. It is also in this
    // file's `SWALLOWED` list, which asserts the behavior; this asserts the LINE, because the
    // tempting mistake while adding the three branches above is to delete it as now-redundant.
    expect(source).toMatch(/if \(msg\.action\.kind === 'transferForm'\) return;/);
    /*
      AND `discard` IS CALLED WHEN THE CONNECTION CLOSES, scanned rather than driven because it is
      INVISIBLE TO BEHAVIOR FROM OUT HERE -- measured 2026-10-07: deleting that call left all 309
      cases in this package green, and no test in this repo can redden it.

      BOTH OF ITS EFFECTS ARE UNREACHABLE TO A CLIENT, for different reasons. The staging clear is
      unobservable BY CONSTRUCTION: staging lives in the per-connection closure, so a reattaching
      client gets a fresh one whether or not the old one was cleared -- what the clear buys is
      releasing up to 10 MB promptly instead of waiting on a garbage collector, which is a property
      no assertion can see. And the run cancel needs a LIVE run, which no gateway in this suite can
      have, because `is3270Mode()` is false under `--replay`.

      So this is the same class as this file's `tokenMatches` scan -- a property that is real,
      load-bearing and invisible to every functional test, pinned by reading the source. What it
      actually protects is a reattaching operator finding a session wedged in transfer mode by the
      previous socket's abandoned run, plus a `totalTimer` firing into a closed connection up to
      ten minutes later (`transferRun.ts:452-455`).
    */
    const close = lineOf('conn.onClose(() => {', "the connection's close handler");
    const discard = lineOf('transfer.discard();', 'the transfer discard on close');
    expect(discard, 'discard must be called from the close handler').toBeGreaterThan(close);
    // BEFORE `detach`, for the same reason `stopListening` is: the grace window must never hold a
    // session with a transfer still reporting into a socket that has gone.
    expect(discard).toBeLessThan(lineOf('if (id !== undefined) registry.detach(id);', 'the detach'));
  });
});

/**
 * `-oversize auto`, MEASURED FROM THE BROWSER VIEWPORT (2026-11-04).
 *
 * A REAL LISTENER STANDS IN FOR THE HOST, because the measure runs only inside `Session.connect()`
 * -- `--replay` never connects, so it never measures. The listener says nothing; geometry is
 * resolved and applied before the socket opens, so `resolvedGeometry` is what the host WOULD be
 * told, which is what each case reads. With no `-efont` the atlas cell is the default `3270`
 * font's 9x14 (`measureViewport`'s own test), so 1350x980 is 150 columns by 69 rows and 900x700
 * is 100 by 49. Those numbers hold for the default font ONLY: the `-efont 3270-20` case below
 * measures the same viewport in a 10x20 cell and gets 135 by 48.
 */
describe('-oversize auto, from the browser viewport', () => {
  const hosts: Array<{ close(): void }> = [];
  const peers: Socket[] = [];
  afterEach(() => {
    for (const p of peers.splice(0)) p.destroy();
    for (const h of hosts.splice(0)) h.close();
  });

  async function gateway(extra: string[] = []) {
    const host = createServer((s) => { peers.push(s); });
    await new Promise<void>((r) => { host.listen(0, '127.0.0.1', r); });
    hosts.push(host);
    const hostPort = (host.address() as { port: number }).port;
    const args = parseWebArgs(['--listen', '0', '-insecure', '-oversize', 'auto', ...extra,
      `127.0.0.1:${hostPort}`]);
    const { server, registry } = buildServer(args);
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const port = (server.address() as { port: number }).port;
    stop = () => { registry.closeAll(); server.close(); };
    return { url: `ws://127.0.0.1:${port}/ws`, registry };
  }

  /** Open a tab, say hello, and return its socket and the session id it ended up with. */
  async function tab(url: string, hello: Record<string, unknown>) {
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 'sessionId' in hello ? 3 : 4);
    ws.send(JSON.stringify({ kind: 'hello', ...hello }));
    const got = await first;
    return { ws, got };
  }

  const until = async (ok: () => boolean): Promise<void> => {
    for (let waited = 0; waited < 80 && !ok(); waited += 1) {
      await new Promise((r) => { setTimeout(r, 25); });
    }
  };

  it('measures a NEW session from hello\'s viewport, at its first connect', async () => {
    const { url, registry } = await gateway();
    const { ws, got } = await tab(url, { viewport: { width: 1350, height: 980 } });
    const id = got[0]!['id'] as string;
    const session = registry.peek(id)!;
    await until(() => session.resolvedGeometry !== undefined);
    expect(session.resolvedGeometry?.terminalType).toBe('IBM-DYNAMIC');
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 69, cols: 150 });
    ws.close();
  });

  it('-efont 3270-20 measures the viewport in that font\'s 10x20 cell, not 9x14', async () => {
    // The same 1350x980 viewport as the case above, which gives 150x69 in the default 9x14 cell.
    // In 10x20: floor(1350 / 10) = 135 columns; floor(980 / 20) - 1 (the OIA row) = 48 rows.
    const { url, registry } = await gateway(['-efont', '3270-20']);
    const { ws, got } = await tab(url, { viewport: { width: 1350, height: 980 } });
    const id = got[0]!['id'] as string;
    const session = registry.peek(id)!;
    await until(() => session.resolvedGeometry !== undefined);
    expect(session.resolvedGeometry?.terminalType).toBe('IBM-DYNAMIC');
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 48, cols: 135 });
    ws.close();
  });

  it('a REATTACHING tab replaces the viewport the session measures at its next reconnect', async () => {
    const { url, registry } = await gateway();
    const a = await tab(url, { viewport: { width: 1350, height: 980 } });
    const id = a.got[0]!['id'] as string;
    const session = registry.peek(id)!;
    await until(() => session.resolvedGeometry !== undefined);
    a.ws.close();
    await new Promise((r) => { setTimeout(r, 50); });   // let the gateway see the close and detach

    const b = await tab(url, { sessionId: id, viewport: { width: 900, height: 700 } });
    // The SAME session, reattached -- no fresh `session` message.
    expect(b.got.map((m) => m['kind'])).toEqual(['atlas', 'geometryChoices', 'frame']);
    expect(registry.peek(id)).toBe(session);
    session.disconnect();
    await session.reconnect();
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 49, cols: 100 });
    b.ws.close();
  });

  it('a viewport message replaces it too, for the next reconnect, with no reply', async () => {
    const { url, registry } = await gateway();
    const { ws, got } = await tab(url, { viewport: { width: 1350, height: 980 } });
    const id = got[0]!['id'] as string;
    const session = registry.peek(id)!;
    await until(() => session.resolvedGeometry !== undefined);
    const after: unknown[] = [];
    ws.addEventListener('message', (e) => { after.push(e.data); });
    ws.send(JSON.stringify({ kind: 'viewport', width: 900, height: 700 }));
    // A BARRIER, NOT A SLEEP. The viewport message has no reply by design, so nothing says when
    // the gateway has applied it -- and a fixed 100 ms was not enough on CI's macos-26-intel runner
    // (2026-11-09: the reconnect measured the OLD 1350x980 viewport, 69x150). The gateway handles
    // each message to completion in arrival order (main.ts's `viewport` arm is synchronous), so
    // the answer to a `selection` request sent right after it proves the viewport was applied.
    // Server messages are DEFLATED binary frames (see `collect`), so the reply is inflated before
    // it is looked at; and `until` gives up silently, so the barrier is ASSERTED, or a missed reply
    // would quietly turn it back into a 2-second sleep.
    const barrier = (d: unknown): boolean => {
      const m = JSON.parse(inflateSync(Buffer.from(d as ArrayBuffer)).toString()) as Record<string, unknown>;
      return m['kind'] === 'selectionText' && m['seq'] === 7;
    };
    ws.send(JSON.stringify({ kind: 'selection', seq: 7, rect: { top: 0, left: 0, bottom: 0, right: 0 } }));
    await until(() => after.some(barrier));
    expect(after.some(barrier), 'the selection reply that proves the viewport was applied').toBe(true);
    session.disconnect();
    await session.reconnect();
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 49, cols: 100 });
    // Only the disconnect/reconnect repaints, never a reply to the viewport message itself --
    // checked by sending it again once the reconnect's own frames have drained.
    await new Promise((r) => { setTimeout(r, 150); });
    after.length = 0;
    ws.send(JSON.stringify({ kind: 'viewport', width: 800, height: 600 }));
    await new Promise((r) => { setTimeout(r, 100); });
    expect(after).toEqual([]);
    ws.close();
  });

  it('a client that sent no viewport falls back to the model, and stderr says so with the id', async () => {
    const written: string[] = [];
    const through = process.stderr.write.bind(process.stderr);
    const spy = vi.spyOn(process.stderr, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stderr.write);
    try {
      const { url, registry } = await gateway();
      const { ws, got } = await tab(url, {});
      const id = got[0]!['id'] as string;
      const session = registry.peek(id)!;
      await until(() => session.resolvedGeometry !== undefined);
      expect(session.resolvedGeometry?.terminalType).toBe('IBM-3279-2-E');
      expect(session.resolvedGeometry?.alternate).toEqual({ rows: 24, cols: 80 });
      const line = written.find((w) => w.includes('no window size known'));
      expect(line, 'the auto fallback must be reported on stderr').toBeDefined();
      expect(line!.startsWith(`${id.slice(0, 8)}: oversize auto: no window size known`)).toBe(true);
      ws.close();
    } finally {
      spy.mockRestore();
    }
  });

  it('the picker\'s choices follow the connection: connected while up, a pick refused, free after', async () => {
    // THE CASE A REPLAY GATEWAY CANNOT REACH: only a real connect fires 'geometry', 'connect' and
    // 'disconnect', so only here can the refresh -- and `setGeometry`'s connected refusal arriving
    // as a notice rather than a dead handler -- be seen. The silent listener is the host.
    const { url, registry } = await gateway();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello', viewport: { width: 1350, height: 980 } }));
    const seen: Array<Record<string, unknown>> = [];
    let id = '';
    // MORE THAN THE HELLO'S OWN `geometryChoices`: the factory's connect emits 'geometry'
    // synchronously inside `attach`, so the hello's already says connected:true and a deleted
    // refresh would pass a "some connected" check (measured in review, 2026-11-05). The 'connect'
    // event fires later, when the socket opens, and only the refresh sends a second one.
    for (let i = 0; i < 40 && seen.length < 2; i += 1) {
      const m = await io.next('the connect');
      if (m['kind'] === 'session') id = String(m['id']);
      if (m['kind'] === 'geometryChoices') seen.push(m);
    }
    expect(seen.length, 'a connect must refresh the choices AFTER the hello\'s').toBeGreaterThanOrEqual(2);
    expect(seen[1]!['connected']).toBe(true);
    // CONNECTED, NOT CONNECTING: the 'connect' event fires once the socket is actually up, so by
    // the time this refresh is sent the attempt has already settled -- `disconnect first` is the
    // true remedy here, not the in-flight one.
    expect(seen[1]!['connecting'], 'a settled connect is connected, not connecting').toBe(false);
    await io.settle();
    const written: string[] = [];
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((c: string | Uint8Array) => {
      written.push(String(c)); return true;
    }) as typeof process.stderr.write);
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4-E' }));
    const refused = await io.next('the setGeometry while connected');
    errSpy.mockRestore();
    // ONE TAB'S TIMING, NOT THE GATEWAY OPERATOR'S PROBLEM: not logged (review, 2026-11-05).
    expect(written.filter((w) => w.includes('disconnect first'))).toEqual([]);
    expect(refused['kind']).toBe('geometryChoices');
    expect(String(refused['notice'])).toMatch(/^disconnect first; /);
    expect(refused['current']).toEqual({ model: '3279-2-E', oversize: 'auto' });
    await io.settle();
    registry.peek(id)!.disconnect();
    let freed: Record<string, unknown> | undefined;
    for (let i = 0; i < 10 && freed === undefined; i += 1) {
      const m = await io.next('the disconnect');
      if (m['kind'] === 'geometryChoices' && m['connected'] === false) freed = m;
    }
    expect(freed, 'a disconnect must re-enable the choices').toBeDefined();
    await io.settle();
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4-E' }));
    expect((await io.next('the setGeometry after disconnect'))['current'])
      .toEqual({ model: '3278-4-E', oversize: 'auto' });
    ws.close();
  });

  it('a FAILED connect re-enables the picker: connectSettled alone sends connected:false', async () => {
    // A REFUSED PORT: the attempt ends with no 'connect' and no 'disconnect', so 'connectSettled'
    // is the only event that can tell the browser the choices are usable again.
    const closed = createServer();
    await new Promise<void>((r) => { closed.listen(0, '127.0.0.1', r); });
    const deadPort = (closed.address() as { port: number }).port;
    await new Promise<void>((r) => { closed.close(() => { r(); }); });
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const args = parseWebArgs(['--listen', '0', '-insecure', `127.0.0.1:${deadPort}`]);
      const { server, registry } = buildServer(args);
      await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
      const port = (server.address() as { port: number }).port;
      stop = () => { registry.closeAll(); server.close(); };
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      const io = reader(ws);
      ws.send(JSON.stringify({ kind: 'hello' }));
      const choices: Array<Record<string, unknown>> = [];
      for (let i = 0; i < 40 && !(choices.length >= 2 && choices.at(-1)!['connected'] === false); i += 1) {
        const m = await io.next('the failed connect');
        if (m['kind'] === 'geometryChoices') choices.push(m);
      }
      expect(choices[0]!['connected'], 'the hello\'s choices are sent mid-attempt').toBe(true);
      // CONNECTING, NOT CONNECTED: the attempt never reaches a live socket (the port is dead), so
      // the picker's wording must be the in-flight one and not `disconnect first` -- see
      // `geometryOverlay.ts`'s `CONNECTING_LINE`.
      expect(choices[0]!['connecting'], 'mid-attempt is CONNECTING, not merely connected').toBe(true);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(choices.at(-1)!['connected'], 'the settled attempt must re-enable the picker').toBe(false);
      expect(choices.at(-1)!['connecting'], 'settled means not connecting either').toBe(false);
      ws.close();
    } finally {
      err.mockRestore();
    }
  });

  /**
   * THE PICKER'S DISCONNECT BUTTON, 2026-11-05: `{kind:'disconnect'}` drops THIS SOCKET'S host
   * session. Before it the picker could be used only after the HOST dropped the line (LOGOFF).
   * The witnesses are what the browser sees: fresh choices saying connected:false, and a frame
   * whose OIA says `X Disconnected`.
   */
  async function connectedTab(url: string) {
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    let id = '';
    let connected = false;
    for (let i = 0; i < 40 && !connected; i += 1) {
      const m = await io.next('the connect');
      if (m['kind'] === 'session') id = String(m['id']);
      if (m['kind'] === 'geometryChoices' && m['connected'] === true && m['connecting'] === false) {
        connected = true;
      }
    }
    expect(connected, 'the tab must reach a settled connect first').toBe(true);
    await io.settle();
    return { ws, io, id };
  }

  it('a disconnect message drops the host session: choices say free, the OIA says Disconnected', async () => {
    const { url, registry } = await gateway();
    const { ws, io, id } = await connectedTab(url);
    const session = registry.peek(id)!;
    expect(session.isConnected()).toBe(true);
    ws.send(JSON.stringify({ kind: 'disconnect' }));
    let freed: Record<string, unknown> | undefined;
    let frame: Record<string, unknown> | undefined;
    for (let i = 0; i < 10 && (freed === undefined || frame === undefined); i += 1) {
      const m = await io.next('the disconnect');
      if (m['kind'] === 'geometryChoices' && m['connected'] === false) freed = m;
      if (m['kind'] === 'frame') frame = m;
    }
    expect(freed, 'a disconnect must send choices with connected:false').toBeDefined();
    expect(freed!['connecting']).toBe(false);
    const oia = (frame?.['list'] as { oia?: { text: string } } | undefined)?.oia?.text;
    expect(oia, 'the frame after a disconnect must show the disconnected OIA').toMatch(/^X Disconnected/);
    expect(session.isConnected()).toBe(false);
    // AND THE SOCKET IS STILL SERVED: a pick now goes through.
    await io.settle();
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4-E' }));
    expect((await io.next('a pick after the disconnect'))['current'])
      .toEqual({ model: '3278-4-E', oversize: 'auto' });
    ws.close();
  });

  it('a disconnect BEFORE hello is swallowed: no reply, and the session it then opens connects', async () => {
    const { url, registry } = await gateway();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'disconnect' }));
    ws.send(JSON.stringify({ kind: 'hello' }));
    const got = await first;
    // No `error` and nothing else ahead of the handshake: swallowed, like every kind before hello.
    expect(got.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const session = registry.peek(got[0]!['id'] as string)!;
    await until(() => session.isConnected());
    expect(session.isConnected()).toBe(true);
    ws.close();
  });

  it('a disconnect affects ONLY the socket\'s own session, never another tab\'s', async () => {
    const { url, registry } = await gateway();
    const a = await connectedTab(url);
    const b = await connectedTab(url);
    expect(a.id).not.toBe(b.id);
    const sa = registry.peek(a.id)!;
    const sb = registry.peek(b.id)!;
    a.ws.send(JSON.stringify({ kind: 'disconnect' }));
    await until(() => !sa.isConnected());
    expect(sa.isConnected()).toBe(false);
    // Long enough for a wrong-session disconnect to have landed too.
    await new Promise((r) => { setTimeout(r, 100); });
    expect(sb.isConnected(), 'the other tab\'s session must stay up').toBe(true);
    a.ws.close();
    b.ws.close();
  });

  it('a viewport message BEFORE hello is swallowed, and changes nothing', async () => {
    const { url, registry } = await gateway();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'viewport', width: 1350, height: 980 }));
    ws.send(JSON.stringify({ kind: 'hello' }));
    const got = await first;
    expect(got.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const session = registry.peek(got[0]!['id'] as string)!;
    await until(() => session.resolvedGeometry !== undefined);
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 24, cols: 80 });
    ws.close();
  });

  it('a --replay gateway with -oversize auto accepts a viewport in hello and a viewport message', async () => {
    // REPLAY NEVER CONNECTS, SO IT NEVER MEASURES: geometry is resolved only by `connect()`, and
    // the replayed screen keeps the model's sizes. This proves only that both messages are
    // accepted and the session keeps serving.
    const { url } = await start(['-oversize', 'auto']);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const first = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello', viewport: { width: 1350, height: 980 } }));
    expect((await first).map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const next = collect(ws, 1);
    ws.send(JSON.stringify({ kind: 'viewport', width: 900, height: 700 }));
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await next)[0]!['kind']).toBe('frame');      // not an error: the viewport was accepted
    ws.close();
  });
});

/**
 * THE `Alt-M` PICKER'S GATEWAY HALF, 2026-11-04: `geometryChoices` out, `setGeometry` in.
 *
 * A `--replay` gateway NEVER CONNECTS, so every session here is disconnected and every choice
 * must be ACCEPTED -- which is the case a refused-while-connected test could not reach anyway
 * without a host. The connected refusal is `Session.setGeometry`'s own and is unit-tested in core.
 */
describe('the model/oversize picker', () => {
  /** Hello, then a reader positioned after the handshake, plus the handshake's geometryChoices. */
  async function picker(extra: string[] = []) {
    const { url } = await start(extra);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const kinds: string[] = [];
    let choices: Record<string, unknown> | undefined;
    let id = '';
    for (let i = 0; i < 4; i += 1) {
      const m = await io.next('hello');
      kinds.push(String(m['kind']));
      if (m['kind'] === 'geometryChoices') choices = m;
      if (m['kind'] === 'session') id = String(m['id']);
    }
    await io.settle();
    return { ws, io, kinds, choices: choices!, id };
  }

  /** stderr, captured and passed through, as the `-oversize auto` cases capture it. */
  function captureStderr(): { written: string[]; restore: () => void } {
    const written: string[] = [];
    const through = process.stderr.write.bind(process.stderr);
    const spy = vi.spyOn(process.stderr, 'write')
      .mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
        return (through as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof process.stderr.write);
    return { written, restore: () => { spy.mockRestore(); } };
  }

  const MODELS = Object.keys(KNOWN_MODELS);   // 3279 (color) first, then 3278 (mono): core's list, in its order

  it('sends geometryChoices after atlas on hello: eight models, disconnected, the current setting', async () => {
    const { ws, kinds, choices } = await picker();
    expect(kinds).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const models = choices['models'] as Array<{ name: string; label: string }>;
    expect(models.map((m) => m.name)).toEqual(MODELS);
    expect(models[4]!.label).toBe('3279-4 (43 rows by 80 columns)');
    expect(choices['oversizes']).toEqual([{ name: 'none', label: 'None' }, { name: 'auto', label: 'Auto' }]);
    expect(choices['connected']).toBe(false);
    // The product default, as a connect would advertise it: `TERMINAL_TYPE` with `IBM-` stripped.
    expect(choices['current']).toEqual({ model: '3279-2-E', oversize: 'none' });
    expect('notice' in choices).toBe(false);
    ws.close();
  });

  it('applies a model choice and answers with fresh choices naming it', async () => {
    const { ws, io } = await picker();
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4-E' }));
    const reply = await io.next('the setGeometry');
    expect(reply['kind']).toBe('geometryChoices');
    expect(reply['current']).toEqual({ model: '3278-4-E', oversize: 'none' });
    expect('notice' in reply).toBe(false);
    await io.settle();
    // AND THE SESSION SURVIVED, the property every case in this file pins.
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await io.next('a tab after setGeometry'))['kind']).toBe('frame');
    ws.close();
  });

  it('refuses an unknown model AT DECODE, with an error, and keeps serving', async () => {
    const { ws, io } = await picker();
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-9' }));
    const reply = await io.next('the bad setGeometry');
    expect(reply['kind']).toBe('error');
    expect(String(reply['message'])).toMatch(/setGeometry model must be one of 3279-2/);
    await io.settle();
    ws.send(JSON.stringify({ kind: 'action', action: { kind: 'tab' } }));
    expect((await io.next('a tab after a bad setGeometry'))['kind']).toBe('frame');
    ws.close();
  });

  it('refuses oversize startup on a gateway given no -oversize, remedy first, and changes nothing', async () => {
    const err = captureStderr();
    try {
      const { ws, io } = await picker();
      ws.send(JSON.stringify({ kind: 'setGeometry', oversize: 'startup' }));
      const reply = await io.next('the startup setGeometry');
      expect(reply['kind']).toBe('geometryChoices');
      expect(reply['notice']).toBe(
        'no startup size to return to; this gateway was started without -oversize <cols>x<rows>');
      expect(reply['current']).toEqual({ model: '3279-2-E', oversize: 'none' });
      ws.close();
    } finally {
      err.restore();
    }
  });

  it('with -oversize 160x62, offers the startup size and returns to it', async () => {
    const { ws, io, choices } = await picker(['-oversize', '160x62']);
    expect(choices['oversizes']).toEqual([
      { name: 'none', label: 'None' }, { name: 'auto', label: 'Auto' },
      { name: 'startup', label: '160x62 (62 rows by 160 columns)' },
    ]);
    expect(choices['current']).toEqual({ model: '3279-2-E', oversize: 'startup' });
    ws.send(JSON.stringify({ kind: 'setGeometry', oversize: 'none' }));
    expect((await io.next('none'))['current']).toEqual({ model: '3279-2-E', oversize: 'none' });
    await io.settle();
    ws.send(JSON.stringify({ kind: 'setGeometry', oversize: 'startup' }));
    const back = await io.next('startup');
    expect(back['current']).toEqual({ model: '3279-2-E', oversize: 'startup' });
    expect('notice' in back).toBe(false);
    ws.close();
  });

  it('a model that resets the oversize says so to the client AND on stderr with the session id', async () => {
    const err = captureStderr();
    try {
      const { ws, io, id } = await picker(['-oversize', '160x62']);
      ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4' }));
      const reply = await io.next('the resetting setGeometry');
      expect(reply['kind']).toBe('geometryChoices');
      expect(reply['current']).toEqual({ model: '3278-4', oversize: 'none' });
      expect(reply['notice']).toBe('oversize is now None: model 3278-4 has no extended data stream; '
        + 'pick 3278-4-E for an oversize');
      const line = err.written.find((w) => w.includes('oversize is now None'));
      expect(line, 'the reset must be reported on stderr').toBeDefined();
      expect(line!.startsWith(`${id.slice(0, 8)}: oversize is now None: model 3278-4 `)).toBe(true);
      ws.close();
    } finally {
      err.restore();
    }
  });

  it('a setGeometry BEFORE hello is swallowed, and the handshake that follows is unchanged', async () => {
    const { url } = await start();
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const io = reader(ws);
    ws.send(JSON.stringify({ kind: 'setGeometry', model: '3278-4-E' }));
    ws.send(JSON.stringify({ kind: 'hello' }));
    const kinds: string[] = [];
    let current: unknown;
    for (let i = 0; i < 4; i += 1) {
      const m = await io.next('hello');
      kinds.push(String(m['kind']));
      if (m['kind'] === 'geometryChoices') current = m['current'];
    }
    expect(kinds).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    expect(current).toEqual({ model: '3279-2-E', oversize: 'none' });
    ws.close();
  });
});
