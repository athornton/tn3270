/**
 * The browser side of the bridge, with the browser injected.
 *
 * Supplies exactly what `preload.cts` supplies over IPC -- `onAtlas`, `onFrame`, `onError`,
 * `sendAction` -- so ONE `renderer.ts` serves both clients. Those four are the REQUIRED width, and
 * that is what this file's "four-function rule" means wherever it is cited below.
 * `BridgeApi` grew a fifth member on 2026-11-02, `fetchSelection`, and a sixth on 2026-11-03,
 * `onCopyFailed`, and both are OPTIONAL for exactly this reason: `preload.cts` implements neither,
 * so `renderer.ts` -- which was modified to use them -- tests for each before calling it, and the
 * one renderer stays shared between both clients. A REQUIRED member beyond the four would mean it
 * had stopped being shared.
 *
 * THAT RULE IS ABOUT `BridgeApi` AND NOT ABOUT THIS FILE'S EXPORTS, which is worth spelling out
 * because the two have drifted: `socketUrl` and `writeClipboard` are exported plain functions
 * nothing in the renderer can see, and `BridgeDeps` has grown several members. The renderer
 * consumes `BridgeApi` alone, so its REQUIRED width is what must not move; an optional member,
 * which Electron's bridge may leave out, can be added only when the renderer is written to manage
 * without it.
 *
 * ## THE QUEUE IS NOT DEFENSIVE CODING
 *
 * The server sends `atlas` as soon as the socket opens. `renderer.js` registers its handlers when
 * its module body runs. Those orders are independent, so without a queue the atlas can be
 * delivered to nobody and the canvas stays black with no error in any console -- the same
 * signature as the ESM-preload, missing-`.cts`, bare-specifier and `file://`-fetch traps already
 * recorded for this renderer. So inbound messages are held until a handler for their kind exists.
 */
/**
 * ## THESE HANDLER TYPES ARE THE DOM'S, NOT A CONVENIENT APPROXIMATION
 *
 * MEASURED: the obvious spelling -- `onmessage?: ((e: { data: unknown }) => void) | undefined` --
 * does not accept a real `WebSocket`, and the error is two levels deep. A `WebSocket`'s handlers are
 * `| null`, never `| undefined`, and `onopen`/`onclose` are called WITH an `Event`. A function
 * needing one argument is not assignable to a zero-argument type, and `{ data: unknown }` is not a
 * supertype of `MessageEvent`, so parameter contravariance rejects that too. Approximating the
 * shapes therefore forces a cast in `bridge.ts`, which is the one place a cast would hide a real
 * break. Naming the DOM types instead means the shim needs no cast for the socket at all, and
 * `packages/web` already compiles with the DOM lib.
 *
 * The test fakes pass `as never`, so they are unaffected by this and still need no DOM.
 */
export interface BridgeDeps {
  /**
   * Set the page's title from the gateway's `title` message. Injected for tests; absent means
   * `document.title`, the browser tab's title.
   */
  readonly setTitle?: (title: string) => void;
  readonly socket: {
    send(data: string): void;
    close(): void;
    onmessage: ((e: MessageEvent) => void) | null;
    onopen: ((e: Event) => void) | null;
    // A `CloseEvent`, not an `Event`: it carries `code`/`reason`/`wasClean`, and `Event` is missing
    // all three, so the narrower spelling is rejected by parameter contravariance.
    onclose: ((e: CloseEvent) => void) | null;
  };
  readonly storage: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  /** Inflate one binary message to JSON text. Injected because Node and the browser differ. */
  readonly inflate: (data: unknown) => Promise<string>;
  /**
   * Show or hide the keypad overlay. OPTIONAL, and absent means "this client has no keypad".
   *
   * THIS IS THE FIFTH MEMBER OF `BridgeDeps` AND IT DOES NOT BREAK THE FOUR-FUNCTION RULE, which
   * is about `BridgeApi` below -- the surface `renderer.ts` consumes, and whose width is what lets
   * that file be reused UNMODIFIED by Electron. `BridgeDeps` is what the BROWSER ENTRY POINT hands
   * in, and it has always been browser-specific (a socket, `sessionStorage`, a
   * `DecompressionStream`). The renderer never sees it.
   *
   * Here because `toggleKeypad` is intercepted in `sendAction` below rather than sent: the keypad
   * is a DOM overlay in this front end, so showing it is a local display decision with nothing for
   * the server to do. Injected rather than imported so this module still needs no DOM.
   */
  readonly toggleKeypad?: () => void;
  /**
   * Show or hide the FULL 122-KEY KEYBOARD, `Ctrl-B`. 2026-10-22.
   *
   * Here for exactly the reason `toggleKeypad` above is: it is a DOM overlay in this front end, so
   * showing it is a local display decision with nothing for the server to do, and it is
   * intercepted in `sendAction` below rather than sent. OPTIONAL for the same reason too -- the
   * gateway's own tests and any caller with no DOM must be able to construct a bridge without one.
   */
  readonly toggleKeyboard?: () => void;
  /**
   * Show or hide the MODEL/OVERSIZE PICKER, `Alt-M`. 2026-11-04.
   *
   * Here for exactly the reason `toggleKeyboard` above is: the picker is a DOM overlay in this
   * front end, so opening it is a local display decision, and `geometryMenu` is intercepted in
   * `sendAction` below rather than sent. OPTIONAL for the same reason too: absent, the chord is
   * DROPPED, never sent. `bridge.ts` wires it to `geometryOverlay.ts` since the overlay landed.
   */
  readonly toggleGeometry?: () => void;
  /**
   * The gateway's `geometryChoices`, for the picker. 2026-11-04. OPTIONAL, and absent means "this
   * client has no picker": the message is dropped.
   *
   * NOT ROUTED THROUGH `dispatch`, for `onTransfer`'s reason below: injected by the module that
   * builds the bridge, so it cannot be late, while a dispatched kind no renderer registers for
   * would sit in that queue forever. TYPED LOOSELY for `onTransfer`'s reason too: this file
   * validates nothing it receives, and `geometryOverlay.ts`'s `parseGeometryChoices` is the
   * narrowing -- a throw there reaches the chain's `catch` and is painted.
   */
  readonly onGeometryChoices?: (msg: { kind: string } & Record<string, unknown>) => void;
  /**
   * The GATEWAY socket closed, or `quit` closed it. 2026-11-05. OPTIONAL, absent means nothing is
   * told. The picker's, so it stops showing its last reply's "Disconnect first" forever: no
   * further `geometryChoices` can arrive on a closed socket (reported live). Called from
   * `onclose` AND from the `quit` intercept, which does not wait for the browser's own `close`
   * event; the receiver must be idempotent (`markGatewayClosed` is).
   */
  readonly onGatewayClosed?: () => void;
  /**
   * Transfer messages from the gateway. OPTIONAL, and absent means "this client has no transfer
   * form" -- the same contract `toggleKeypad` above has, for the same reason: the gateway's own
   * tests and any caller with no DOM must not need one.
   *
   * SIXTH MEMBER OF `BridgeDeps`, AND STILL NOT A BREACH OF THE FOUR-FUNCTION RULE, which is
   * about `BridgeApi` below -- the surface `renderer.ts` consumes unmodified. See the note on
   * `toggleKeypad`, which made this argument first.
   *
   * WITHOUT THIS HOOK THE THREE TRANSFER KINDS VANISH. The `onmessage` chain below returns on
   * each kind it knows and then simply ends, so an unhandled kind is dropped with nothing in any
   * console -- the operator would see a transfer form that never updates and no way to tell why.
   *
   * NOT ROUTED THROUGH `dispatch`, unlike every other inbound kind, and the asymmetry is the
   * point: that queue exists because `renderer.js` registers its handlers when its module body
   * runs, which races the atlas. The transfer overlay is built by the SAME module that constructs
   * this bridge (`bridge.ts`), so its handler cannot be late and there is nothing to queue --
   * while `dispatch`ing an unclaimed transfer kind would park it in that queue forever.
   *
   * TYPED LOOSELY, MATCHING THE `JSON.parse` RESULT BELOW RATHER THAN `protocol.ts`'s
   * `ServerMessage`. `import type` from that module would erase at build (checked: no
   * `verbatimModuleSyntax`, so it does not reach the browser's import graph), so servability is
   * NOT the reason -- an earlier draft of this comment claimed it was and was wrong. The reason
   * is that narrowing a parsed JSON object to a discriminated union takes an unchecked `as`, and
   * this file validates nothing: it would be telling the compiler the gateway sent a well-formed
   * message, which is exactly the claim a cast must not make. The overlay narrows on `kind`.
   */
  readonly onTransfer?: (msg: { kind: string } & Record<string, unknown>) => void;
  /**
   * Open the transfer form. OPTIONAL, and absent means "this client has no transfer form" --
   * the same contract `toggleKeypad` above has, for the same reason.
   *
   * SEVENTH MEMBER OF `BridgeDeps`, and still not a breach of the four-function rule, which is
   * about `BridgeApi` below. See the note on `toggleKeypad`, which made that argument first.
   *
   * THE SERVER'S OWN `transferForm` INTERCEPT STAYS (`main.ts:314`), and this does not replace
   * it. `applyAction` still THROWS on this kind (`frontend/src/actions.ts:57-59`) and `main.ts`
   * calls it outside any try inside a socket `data` handler, where an escaping throw ends the
   * GATEWAY PROCESS -- and a client is not obliged to run served code:
   * `integration.test.ts` sends every `Action` kind as a raw frame. Both halves are required,
   * which is `protocol.ts`'s two-branch rule.
   *
   * `| undefined` EXPLICITLY, unlike `toggleKeypad` beside it. Under
   * `tsconfig.base.json`'s `exactOptionalPropertyTypes: true` a bare `?:` accepts the property
   * being ABSENT but rejects it being present and `undefined`, so the annotation is what lets a
   * caller inject the result of a condition rather than branching on the whole object literal.
   * `bridge.ts` passes a real function today. MEASURED 2026-10-07 on a dep that WAS handed
   * `undefined` (the since-removed `savePicker`): without the annotation, the pattern
   * `dep: cond ? fn : undefined` fails with `TS2379 ... Consider adding 'undefined' to the types
   * of the target's properties`.
   */
  readonly showTransfer?: (() => void) | undefined;
  /**
   * The operator's copied text, for THEIR clipboard. 2026-10-23.
   *
   * OPTIONAL, the same contract `toggleKeypad`, `toggleKeyboard` and `onTransfer` above have and
   * for the same reason: the gateway's own tests and any caller with no DOM must be able to
   * construct a bridge without one.
   *
   * STILL NOT A BREACH OF THE FOUR-FUNCTION RULE, which is about `BridgeApi` below -- the surface
   * `renderer.ts` consumes unmodified, and whose width is what lets that file be reused by
   * Electron. See the note on `toggleKeypad`, which made this argument first. LAST IN THE
   * INTERFACE DELIBERATELY: `showTransfer` above states its own position in this list, so
   * inserting beside `onTransfer` -- where the plan for this task said to put it -- would have
   * falsified that sentence.
   *
   * WHY A SERVER->CLIENT MESSAGE EXISTS AT ALL is stated once in `protocol.ts`, on the `copyText`
   * member: only the gateway can extract the text. Cited rather than restated, because it is a
   * fact about `canvas/src/drawlist.ts`'s `DrawCell` and this rationale is already copied into
   * enough files to drift independently.
   *
   * WITHOUT THIS HOOK THE REPLY IS DROPPED: the `onmessage` chain below returns on each kind it
   * knows and then falls off the end, with no `else`, no throw and no log -- so the operator would
   * press copy, the gateway would log that it sent the text, and their clipboard would be unchanged with
   * nothing in any console. Same shape as the transfer kinds before `onTransfer` existed.
   *
   * NOT ROUTED THROUGH `dispatch`, for the reason `onTransfer` gives above: that queue exists
   * because `renderer.js` registers its handlers when its module body runs, which races the atlas.
   * This handler is injected by the SAME module that constructs the bridge (`bridge.ts`), so it
   * cannot be late and there is nothing to queue -- while `dispatch`ing this kind would park it in
   * that queue forever, since `onAtlas`/`onFrame`/`onError` are the only registrars and each
   * hardcodes its kind.
   *
   * ## `String(msg['text'])` IS SUFFICIENT, AND THAT IS ABOUT DIRECTION RATHER THAN TRUST
   *
   * This repo's rule is that the two-branch rule is necessary but not sufficient -- a kind's
   * FIELDS must be shape-checked at decode -- so the bare coercion below invites the question.
   * `decodeClientMessage` is the boundary that rule governs: it guards CLIENT->server messages,
   * where the sender is a client under nobody's control and the prior task measured the cost as
   * the GATEWAY PROCESS and every other operator's session with it. `copyText` runs the other way.
   * Its sender is the gateway whose own JS this browser is already executing, and the blast radius
   * of a malformed one is one string on one operator's clipboard in one tab.
   *
   * MEASURED 2026-10-26 rather than reasoned about, and the convenient version of this claim is
   * WRONG: `String()` is not total over JSON-reachable values. `{"text":{"toString":null}}` parses
   * fine -- `toString` is an ordinary own property and the prototype is untouched -- and coercing
   * it throws `TypeError: Cannot convert object to primitive value`, inside the un-awaited async
   * IIFE below. That was an unhandled rejection until 2026-11-02; the chain's `catch` now paints
   * it on the canvas instead.
   *
   * THE RULE IS AN OWN `toString` THAT IS NOT CALLABLE, not that one specific literal:
   * `{"toString":1}` throws identically, and so does `[{"toString":null}]` -- `Array.prototype
   * .join` coerces each ELEMENT, so an array is only as safe as its contents, at any depth. A
   * literal `__proto__` key does NOT hijack it, because `JSON.parse` leaves the prototype intact,
   * so `{"text":{"__proto__":{"toString":null}}}` coerces to `"[object Object]"`.
   *
   * THE SHAPES CHECKED, and deliberately not "every other shape": `{}`, `[1,2]`, `[null,1,"a"]`,
   * `[{}]`, `{"valueOf":null}`, `null`, a number, a boolean and an absent field all coerce without
   * throwing. An enumeration is the evidence for "only this family throws", so a reader who tests
   * it must not find a thrower it implied was safe -- which is what an unqualified "every other
   * shape" did here, by inviting generalization from `[1,2]` to arrays.
   *
   * NOT HARDENED HERE, because the thrower has to be the gateway and the gateway encodes this
   * field from a `string`; recorded so the next reader neither hardens it on a false premise nor
   * cites it as precedent for skipping a check on the inbound side, where the cost is the process.
   *
   * NO `| undefined` ANNOTATION, unlike `showTransfer` above. That annotation is what lets a
   * caller inject the result of a condition under `exactOptionalPropertyTypes`; `bridge.ts` passes
   * a real function here unconditionally, and the capability detection lives one level down in
   * `writeClipboard` below -- injected there, which is what gives the no-API route a test.
   *
   * ## `report` PAINTS ON THE CANVAS, 2026-11-02, AS A NOTICE SINCE 2026-11-03
   *
   * The live pass of 2026-10-27 found a copy that wrote nothing and told only `console.warn` --
   * while the gateway's `copy: N chars` read as success (it now says `sent N chars to the
   * browser`). So `report` reaches the canvas. Until 2026-11-03 it was `dispatch('error', ...)`,
   * and that was a defect: `renderer.ts`'s `onError` clears the selection and its prefetched text,
   * so the documented remedy -- press copy again once the prefetch has answered -- found nothing
   * selected and did nothing. It now goes to `BridgeApi.onCopyFailed`, which paints the same
   * message and KEEPS the selection; see that member. Absent a registered `onCopyFailed` it still
   * falls back to `dispatch('error', ...)`, so the message is never lost.
   */
  readonly onCopyText?: (text: string, report: (message: string) => void) => void;
  /**
   * The browser viewport in CSS pixels, for the gateway's `-oversize auto`. 2026-11-04.
   *
   * OPTIONAL, and absent means `hello` carries no `viewport` field at all -- so every existing
   * caller and test is unchanged, and the gateway takes its "no window size known" fallback.
   * Read WHEN CALLED: at `onopen` for `hello`, and when a resize settles. Not the cell count --
   * the page has no cell size until the `atlas` reply, which follows `hello`; the gateway divides.
   */
  readonly viewport?: () => { width: number; height: number };
  /**
   * Subscribe to window resizes. OPTIONAL; with `viewport` present, each burst of resizes sends
   * ONE `{kind:'viewport'}` message 250 ms after the last, so the gateway keeps the latest size
   * per session for the next reconnect. Injected, like every browser capability here, so the
   * debounce is testable with no `window`.
   */
  readonly onResize?: (fn: () => void) => void;
  /**
   * Build an `AudioContext` for the alarm's tone, or `undefined` if none exists. 2026-11-17.
   *
   * OPTIONAL, the same contract every browser capability here has (`viewport`, `onResize`,
   * `toggleKeypad`, ...): absent means this client plays no tone, ever -- the gateway's own
   * tests and any caller with no DOM must be able to construct a bridge without one.
   *
   * INJECTED RATHER THAN `new AudioContext()` AT THE POINT OF USE, which is what lets a test
   * supply a FAKE one, one that THROWS, or `undefined` -- and all three are real browser
   * behavior, not merely test conveniences: a missing `AudioContext` constructor on an old
   * engine, and a context a browser's autoplay policy starts `suspended` rather than refusing
   * outright (`tone`, in this file, swallows every one of the three and never throws).
   *
   * A CONTEXT BUILT BEFORE A USER GESTURE DOES NOT THROW: it is simply created `suspended`, and
   * stays that way -- `start()` on an oscillator through it runs and produces no error, just no
   * audible sound, until something calls `resume()` after a gesture has happened. `tone` calls
   * `resume()` on every alarm for exactly this reason, and ignores a rejection the same way: the
   * remedy for a silent first alarm is interacting with the page, same as it always was.
   */
  readonly audioContext?: () => AudioContext | undefined;
}

/** How long a burst of resizes must go quiet before its viewport is sent. */
export const VIEWPORT_DEBOUNCE_MS = 250;

/**
 * A viewport the gateway will ACCEPT, or `undefined`. `protocol.ts`'s `checkViewport` refuses
 * anything but integers in 1..100000, and a refused `hello` gets an `error` and NO SESSION -- so a
 * window reporting 0x0 (a hidden iframe, a minimized headless page) would cost the operator the
 * whole page over a measurement. Omitted instead, which the gateway reads as "no window size
 * known" and falls back to the model.
 */
function sendable(vp: { width: number; height: number }): { width: number; height: number } | undefined {
  const ok = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 100_000;
  return ok(vp.width) && ok(vp.height) ? { width: vp.width, height: vp.height } : undefined;
}

export interface BridgeApi {
  onAtlas(fn: (atlas: unknown) => void): void;
  onFrame(fn: (frame: unknown) => void): void;
  onError(fn: (message: string) => void): void;
  sendAction(action: unknown): void;
  /**
   * Ask the gateway for the text under `rect`, ahead of any copy. 2026-11-02.
   *
   * OPTIONAL, AND THAT IS WHAT KEEPS `renderer.ts` SHARED BETWEEN BOTH CLIENTS: Electron's
   * `preload.cts` does not expose it, and the GUI's main process has no reply path that could
   * answer one, so the renderer tests for it and prefetches only where it exists. (Not "an
   * unknown IPC kind freezes main", which an earlier draft said: what was measured, recorded on
   * `forwardPaste` in `canvas/src/forwardKeys.ts`, is an uncaught THROW inside an `ipcMain.on`
   * listener.)
   *
   * THE RECT IS SPELLED INLINE, not imported as `CellRect`, because this module is served to the
   * browser unbundled and must not grow a bare-specifier import -- even a type-only one is one
   * careless edit from a runtime one.
   *
   * A NEWER CALL SUPERSEDES AN OLDER ONE: starting a request rejects every older waiter with
   * `superseded`, before sending. The cache only wants the newest drag's answer, and the renderer
   * catches rejections, so nothing is lost -- and it bounds the waiters to ONE, which is what turns
   * every route below that strands a waiter into a single entry living until the next drag.
   *
   * IT RESOLVES on the gateway's answer, which `main.ts` sends even for `''`. IT REJECTS on a
   * close, on a call after the close, on a `send` that throws, on an answer whose `text` is not a
   * string, and on being superseded.
   *
   * THE ROUTES THAT STRAND A WAITER until the next drag or a close -- answered by nothing here,
   * because nothing here can tell which request they belong to:
   *   - the gateway REFUSES the frame with an `error`, which carries no `seq` (and is painted);
   *   - the answer fails to decode -- `inflate` or `JSON.parse` throws -- which the chain's `catch`
   *     paints;
   *   - the answer's `seq` is not a number, so it matches nobody and is dropped;
   *   - a gateway that never answers an open socket, which would be a gateway bug.
   * `selection` BEFORE `hello` is unreachable by construction: `onopen` sends `hello` in the same
   * task the socket opens, so it is first on the wire. And a RELOAD discards all of this anyway.
   */
  fetchSelection?(rect: { top: number; left: number; bottom: number; right: number }): Promise<string>;
  /**
   * A failed clipboard write, reported as a NOTICE and not as a screen failure. 2026-11-03.
   *
   * OPTIONAL FOR `fetchSelection`'s REASON: `preload.cts` does not implement it, and need not --
   * Electron copies through IPC and `clipboard.writeText` in main, and never reports this way. The
   * renderer registers it only where it exists, so the four REQUIRED functions stay the width.
   *
   * WHY A SEPARATE CHANNEL AND NOT `onError`: an error means the screen the operator was looking
   * at is gone, so the renderer's `onError` clears the selection and its prefetched text. A copy
   * that the browser refused changed nothing on the screen, and the remedy the docs give -- press
   * copy again once the prefetch has answered -- needs that selection and that text to survive.
   * Routed through `onError` it found neither, and the second press did nothing.
   *
   * NOT QUEUED, unlike `error`, and deliberately: the only sender is `onCopyText`'s `report`, which
   * runs in reply to a `copy` the renderer itself sent -- so the renderer's module body has already
   * run, and registered this, before any report can exist. A renderer that never registers one
   * (an older build, any third client) gets the old route instead: the report falls back to
   * `dispatch('error', ...)`, which IS queued, so the message is never lost. A queue here would
   * park every report forever in a client that never registers.
   */
  onCopyFailed?(fn: (message: string) => void): void;
  /**
   * A WARNING for the status line -- `paste stopped: ...`, `paste short: ...`, `copied, not cut:
   * ...` -- from the gateway's `{kind:'notice'}`. 2026-12-27.
   *
   * OPTIONAL, and `preload.cts` implements the SAME METHOD over `status-notice`, so the one
   * `window.tn3270.onNotice?.(...)` in `renderer.ts` serves both clients (`onFlash`'s reason).
   *
   * WHY A SEPARATE CHANNEL AND NOT `onError`, `onCopyFailed`'s reason exactly: the renderer's
   * `onError` blacks the screen out and clears the selection, and the repaint frame the gateway
   * always sends after a paste or a cut cleared it again at once, so the warning was never seen.
   * The renderer draws a notice over the OIA and keeps it across frames.
   *
   * NOT QUEUED, FOR `onCopyFailed`'s REASON: the gateway sends a notice only in reply to a `paste`
   * or a `cut` the renderer itself sent, so the renderer's module body has already run and
   * registered this. A renderer that never registers one (an older build, any third client) gets
   * the notice as an `error` instead, which IS queued, so the warning is never lost.
   */
  onNotice?(fn: (message: string) => void): void;
  /**
   * The host's alarm, flashed instead of toned when the gateway was started with `-visualbell`.
   * 2026-11-17.
   *
   * OPTIONAL, AND THAT IS WHAT KEEPS `renderer.ts` SHARED BETWEEN BOTH CLIENTS, `fetchSelection`'s
   * reason: Electron exposes the SAME METHOD from `preload.cts` (Task 3 of this plan), so the one
   * `window.tn3270.onFlash?.(() => flash())` call in `renderer.ts` reaches whichever client is
   * running, and a bridge built with neither (the gateway's own tests) is still well-formed.
   */
  onFlash?(fn: () => void): void;
  /**
   * A double- or triple-click's word or line, as the gateway resolved it, with the `gen` of the
   * `click` it answers; the renderer drops an answer for any press but its latest. 2026-12-22.
   *
   * OPTIONAL FOR `onFlash`'s REASON: `renderer.ts` registers through `onSelect?.`, so a bridge
   * built without it still loads. Fed by the gateway's `select` message, shape-checked and dropped
   * if malformed (the `select` branch of `onmessage`). The rect is spelled inline for
   * `fetchSelection`'s reason.
   *
   * `url`, THE THIRD ARGUMENT, IS OPTIONAL (2026-12-27, 15d piece C2): present only when the
   * double-clicked word was a URL and `-selecturl` was on (`resolveClick`'s `selected.url`,
   * threaded through `protocol.ts`'s `select` message). `renderer.ts` re-checks `^https?://`
   * itself before opening anything, so a malformed value reaching here costs nothing worse than a
   * missed open -- which is why a non-string `url` on the wire is dropped rather than the whole
   * message, the same choice `session`'s optional `title` field makes above.
   */
  onSelect?(fn: (rect: { top: number; left: number; bottom: number; right: number }, gen: number, url?: string) => void): void;
}

/**
 * The gateway's WebSocket URL, resolved against the document the page was served from.
 *
 * HERE RATHER THAN IN `bridge.ts` SO IT CAN BE TESTED. That file touches real browser globals at
 * module load, so no unit test can import it -- and this is pure arithmetic on two strings, which
 * is exactly the split this module exists for.
 *
 * ## WHY IT IS RELATIVE AND NOT BUILT FROM THE HOST
 *
 * The first version was `` `${proto}//${location.host}/ws` ``, which discards the PATH. That is
 * correct at the root and broken behind every reverse proxy with a prefix.
 *
 * MEASURED 2026-10-07 against a JupyterLab `/proxy/<port>/` route on the Rubin Science Platform:
 * served at `https://host/nb/user/athor/proxy/8017/`, all eighteen browser modules loaded with
 * HTTP 200 and the socket went to `wss://host/ws` -- the platform's own root rather than the
 * gateway. Nothing errored visibly; the page simply never received an atlas or a frame, so the
 * canvas stayed BLACK AND UNRESPONSIVE. That is this project's most-repeated failure signature,
 * arriving by a route no harness covers, because every harness loads the page from `/`.
 *
 * THE PROTOCOL SWAP IS STILL OURS. `new URL` keeps the document's `http:`/`https:`, so the
 * `ws:`/`wss:` substitution has to be explicit -- which is also what makes a TLS gateway work
 * with no flag, the property `bridge.ts`'s header claims.
 *
 * NO SERVER CHANGE IS NEEDED, which is worth saying because it looks like it should be:
 * `main.ts`'s `upgrade` handler parses the request URL only for its query string and NEVER
 * compares the path, so it accepts an upgrade at any path. `/ws` was a convention, not a route.
 */
export function socketUrl(documentHref: string): string {
  const url = new URL('ws', documentHref);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

/**
 * A narrowing of `navigator.clipboard` to the one method this uses.
 *
 * Declared rather than taken from `lib.dom` so `writeClipboard` can be handed `undefined`, which
 * `Navigator.clipboard`'s own type forbids -- see that function's note. Narrowed to what this uses,
 * so a unit test can supply one.
 */
export interface ClipboardWriter {
  writeText(text: string): Promise<void>;
}

/**
 * Put the operator's copied text on their clipboard, or say why it could not be done.
 *
 * HERE RATHER THAN IN `bridge.ts` SO THE NO-API ROUTE CAN BE TESTED, which is the same split
 * `socketUrl` above exists for and the same one `transferBridge.ts` makes for its download sink.
 * `bridge.ts` touches real browser globals at module load, so no unit test can import it; this
 * takes the clipboard and the warn sink as PARAMETERS, so both routes are drivable with no DOM.
 * It is an exported plain function and not a fifth member of `BridgeApi`, exactly as `socketUrl`
 * is -- the four-function rule is about the surface `renderer.ts` consumes.
 *
 * ## `clip === undefined` IS THE COMMON CASE AND THE UNTESTED ROUTE IS THE ONE THAT ROTS
 *
 * `navigator.clipboard` is SECURE-CONTEXT-ONLY, and a LAN deployment of this gateway on plain
 * `http` does not have one. `transferBridge.ts` recorded the identical situation for
 * `showSaveFilePicker` (a route removed 2026-11-12): "`undefined` is the COMMON case for this
 * gateway, not an edge one", and the structural lesson with it: "the fallback is the one at risk
 * of rotting, because a developer on Chrome-over-localhost always gets the picker." So the
 * capability is INJECTED here
 * rather than read from `navigator` at the point of use, which is the whole reason this function
 * exists instead of an inline `if` in the entry point.
 *
 * ## THE GUARD BELOW IS COMPILER-ENFORCED, NOT COMMENT-ENFORCED
 *
 * MEASURED 2026-10-26: deleting the `clip === undefined` branch FAILS THE BUILD with
 * `TS18048: 'clip' is possibly 'undefined'`. So a reader who takes it for dead code finds out
 * from `tsc` rather than from an operator whose copy silently did nothing, and that is the
 * durable half of this note -- re-measure it rather than trusting this line if the signature
 * ever changes.
 *
 * THE `| undefined` IN THE SIGNATURE IS WHAT BUYS THAT, and it is also why `bridge.ts`'s call
 * needs no cast. `lib.dom.d.ts` declares `readonly clipboard: Clipboard` on `Navigator`, NOT
 * `| undefined`, which is wrong about every non-secure context; inlined in `bridge.ts` that
 * narrowed this guard's body to `never`, and the branch most likely to RUN in production read as
 * dead code to anyone cleaning up. Injecting the capability is what inverted that.
 *
 * CAUGHT, NOT VOIDED. `void` on a rejecting promise is what CREATES an unhandled rejection --
 * measured on this project's transfer window, and the reason `gui/src/main.ts` wraps its own
 * clipboard call. A clipboard the browser refuses (permission denied, an unfocused document) is
 * reportable and recoverable, never fatal: this returns `void` rather than the promise precisely
 * so no caller can forget to handle it.
 *
 * NO `execCommand` FALLBACK, which is a refusal to guess rather than an omission.
 * `document.execCommand('copy')` would need a hidden textarea, a selection and transient user
 * activation that this path -- a server message arriving asynchronously -- does not have. What a
 * non-secure-context browser actually does here is NOT YET MEASURED; the real-browser task is
 * where that belongs, and a speculative fallback would be untested code on the exact path whose
 * failure mode is already silent.
 */
export function writeClipboard(
  clip: ClipboardWriter | undefined,
  text: string,
  warn: (message: string) => void,
): void {
  if (clip === undefined) {
    warn('copy failed: use https (--tls-cert) or localhost -- this address is not a secure '
      + 'context, so the browser offers no clipboard');
    return;
  }
  clip.writeText(text).catch((err: unknown) => {
    warn(`copy failed: the browser refused the clipboard: ${String(err)}`);
  });
}

/**
 * `tone`'s cache of the `AudioContext` it has already built, one per `createBridge` call.
 *
 * A PLAIN OBJECT A CALLER OWNS, RATHER THAN STATE INSIDE `tone` ITSELF: a module-level cache
 * would leak ONE page's (or one test's) context into every other caller, including a second
 * `createBridge` in the very same test file. `createBridge` below holds exactly one of these for
 * the lifetime of the bridge, the same scope `flashFns` and `copyFailed` already have.
 */
interface ToneCache {
  attempted: boolean;
  ac: AudioContext | undefined;
}

/**
 * Play a short tone for the host's alarm, or do nothing. 2026-11-17, context reuse 2026-11-18.
 *
 * HERE RATHER THAN INLINE IN THE `alarm` BRANCH BELOW, so it is a plain function a test can call
 * directly with a fake/throwing/absent `make` -- the same split `writeClipboard` and `socketUrl`
 * exist for, and the same reason: the no-audio route is the COMMON one (most hosts never ring
 * the bell, and a browser may block sound entirely before a user gesture), so it is the route
 * most at risk of rotting if it only ever ran inline and untested.
 *
 * ONE `AudioContext`, BUILT LAZILY AND REUSED, NEVER CLOSED: `make` used to run on EVERY alarm,
 * leaking a fresh context (and the browser-side resources behind it, which nothing ever
 * released) per bell. `cache` is what makes `make` run AT MOST ONCE PER BRIDGE: the first alarm
 * builds (or fails to build) the context, `cache.attempted` is set either way, and every alarm
 * after reuses whatever that produced -- including reusing `undefined`, i.e. never retrying a
 * `make` that returned nothing or threw.
 *
 * `resume()` RUNS BEFORE EVERY TONE, not only the first, and its rejection is swallowed: see this
 * function's own doc comment on `BridgeDeps.audioContext` for why a context can be `suspended`
 * at any point, including ones this cache is already reusing. A rejected `resume()` just means
 * the suspend has not been lifted yet, so the oscillator below still starts and still produces no
 * audible sound -- the same silent outcome `BridgeDeps.audioContext`'s doc comment already
 * documents, now reached by `resume()` rejecting instead of by never calling it at all.
 *
 * STILL NEVER THROWS, by design, not by accident: `make` is `undefined` when no `audioContext`
 * dep was given, `make()` can return `undefined` (an old engine with no `AudioContext`
 * constructor), and either `make()` ITSELF or any call inside the `try` can throw (an old or
 * locked-down engine that refuses to construct one at all). A bell is never worth an error on a
 * socket message handler whose `catch` would otherwise paint it on the canvas as if the SCREEN
 * had failed, which it has not.
 */
function tone(make: (() => AudioContext | undefined) | undefined, cache: ToneCache): void {
  try {
    if (!cache.attempted) {
      cache.attempted = true;
      cache.ac = make?.();
    }
    const ac = cache.ac;
    if (ac === undefined) return;
    // Ignored on purpose -- see the doc comment above and on `BridgeDeps.audioContext`.
    ac.resume().catch(() => { /* still suspended: play (silently) anyway */ });
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.1;
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.1);
  } catch { /* no audio here, or not allowed yet: a bell is never worth an error */ }
}

const ID_KEY = 'tn3270.sessionId';

export function createBridge(deps: BridgeDeps): BridgeApi {
  const handlers = new Map<string, (payload: unknown) => void>();
  const queue: Array<{ kind: string; payload: unknown }> = [];

  // THE PREFETCH IN FLIGHT, by seq -- at most one, since a new request supersedes the old. Matching
  // on the seq is what keeps a superseded request's late answer from resolving the newer one.
  // `seq` starts at 1 and only grows, inside the non-negative safe integers `decodeClientMessage`
  // insists on -- a page would need 2^53 drags to leave them.
  let nextSeq = 0;
  const waiting = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  // SET BY `onclose`, AND NOT READ FROM `readyState`, which `BridgeDeps.socket` does not expose. A
  // real `WebSocket.send` after close DISCARDS SILENTLY, so without this a late fetch would be sent
  // into nothing and wait forever, the close that rejects pending fetches having already run.
  let closed = false;
  // THE RENDERER'S `onCopyFailed`, if it registered one. Not in `handlers`, because it is not
  // queued -- see that member's docstring.
  let copyFailed: ((message: string) => void) | undefined;
  // THE RENDERER'S `onNotice`, if it registered one; not in `handlers` for `copyFailed`'s reason.
  let noticeFn: ((message: string) => void) | undefined;
  const setTitle = (t: string): void => {
    if (deps.setTitle !== undefined) deps.setTitle(t);
    else if (typeof document !== 'undefined') document.title = t;
  };
  // EVERY `onFlash` THE RENDERER REGISTERED -- in practice exactly one, `renderer.ts`'s own, but
  // an array rather than a single slot for the same reason `handlers` is a map and not a switch:
  // nothing here assumes there is only one consumer. NOT IN `handlers`/`dispatch`, for `onFlash`'s
  // own reason on `BridgeApi`: `renderer.ts`'s module body registers it before any `alarm` could
  // possibly arrive (the socket has not even said `hello` yet), so there is nothing to queue, and
  // queuing an unclaimed one would strand it forever in a client that never registers it.
  const flashFns: Array<() => void> = [];
  // EVERY `onSelect` THE RENDERER REGISTERED, for `flashFns`' reasons exactly: registered at module
  // load, long before any click could be answered, so nothing to queue and nothing to strand.
  const selectFns: Array<(rect: { top: number; left: number; bottom: number; right: number }, gen: number, url?: string) => void> = [];
  // `tone`'s own `AudioContext`, built lazily on the first alarm and reused by every one after --
  // see `ToneCache`'s doc comment and `tone`'s. One per bridge, the same scope `flashFns` has.
  const toneCache: ToneCache = { attempted: false, ac: undefined };

  const dispatch = (kind: string, payload: unknown): void => {
    const fn = handlers.get(kind);
    if (fn === undefined) { queue.push({ kind, payload }); return; }
    fn(payload);
  };

  const register = (kind: string, fn: (payload: unknown) => void): void => {
    handlers.set(kind, fn);
    // Flush in arrival order, keeping anything still unclaimed.
    const mine = queue.filter((m) => m.kind === kind);
    for (let i = queue.length - 1; i >= 0; i -= 1) if (queue[i]!.kind === kind) queue.splice(i, 1);
    for (const m of mine) fn(m.payload);
  };

  // SET BY `onopen`. A resize before it sends nothing: a real `WebSocket.send` THROWS while
  // CONNECTING, and `hello` reads the viewport at open anyway, so nothing is lost.
  let opened = false;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  deps.socket.onopen = () => {
    opened = true;
    const id = deps.storage.getItem(ID_KEY);
    const read = deps.viewport?.();
    const vp = read === undefined ? undefined : sendable(read);
    deps.socket.send(JSON.stringify({
      kind: 'hello',
      ...(id === null ? {} : { sessionId: id }),
      ...(vp === undefined ? {} : { viewport: vp }),
    }));
  };

  // THE RESIZE, debounced. Sent only between open and close -- after close a real `send` is
  // DISCARDED silently, and the closed-socket rule above (`closed`) is the one this obeys.
  const viewport = deps.viewport;
  if (viewport !== undefined) {
    deps.onResize?.(() => {
      if (resizeTimer !== undefined) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = undefined;
        if (!opened || closed) return;
        const vp = sendable(viewport());
        if (vp === undefined) return;
        deps.socket.send(JSON.stringify({ kind: 'viewport', width: vp.width, height: vp.height }));
      }, VIEWPORT_DEBOUNCE_MS);
    });
  }

  deps.socket.onclose = () => {
    closed = true;
    if (resizeTimer !== undefined) { clearTimeout(resizeTimer); resizeTimer = undefined; }
    for (const w of waiting.values()) w.reject(new Error('the gateway connection closed'));
    waiting.clear();
    deps.onGatewayClosed?.();
    dispatch('error', 'The connection to the gateway closed. Reload to reconnect.');
  };

  /*
    THE `catch` IS THE LOAD-BEARING PART, 2026-11-02. Nothing awaits this chain, so before it a throw
    anywhere inside -- `inflate`, `JSON.parse`, the coercion `onCopyText`'s note measures -- was an
    unhandled rejection: nothing on the canvas, and in the live pass nothing the operator saw in the
    console either. Third instance in this repo of `void` on a promise that can reject. It also
    keeps `inbound` below from ever rejecting, so one bad message neither breaks the chain nor goes
    unpainted.

    ONE CHAIN, NOT ONE PER MESSAGE, 2026-11-02. Until then each message started its own async
    chain, so messages were HANDLED in the order their `inflate` finished, not the order they
    arrived. MEASURED with this bridge's own `inflate`: in Electron 44's Chromium a small message
    never overtook a large one (0/200, at 6 KB and at 120 KB), but under Node's
    `DecompressionStream` it did (183/200 and 200/200). No spec promises the order, and Firefox
    and Safari are unmeasured. Two things depend on it: out-of-order FRAMES would paint an older
    screen last, and the fetch-ahead design's stale-answer argument needs a `frame` handled before
    the `selectionText` sent after it (`docs/superpowers/specs/2026-11-02-fetch-ahead-copy-design.md`,
    "Ordering"). So each message waits for the one before it.
  */
  let inbound: Promise<void> = Promise.resolve();
  deps.socket.onmessage = (e) => {
    inbound = inbound.then(async () => {
      const text = await deps.inflate(e.data);
      const msg = JSON.parse(text) as { kind: string } & Record<string, unknown>;
      if (msg.kind === 'session') {
        deps.storage.setItem(ID_KEY, String(msg['id']));
        // The first window title rides here so the handshake keeps its order; see `title` below.
        if (typeof msg['title'] === 'string') setTitle(msg['title']);
        return;
      }
      if (msg.kind === 'atlas') {
        // base64 is a transport detail; the renderer must see what structured clone gave it.
        const bytes = Uint8Array.from(atob(String(msg['coverage'])), (c) => c.charCodeAt(0));
        dispatch('atlas', { geometry: msg['geometry'], coverage: bytes, blank: msg['blank'] });
        return;
      }
      if (msg.kind === 'frame') { dispatch('frame', msg['list']); return; }
      if (msg.kind === 'error') { dispatch('error', String(msg['message'])); return; }
      /*
        A STATUS-LINE WARNING, 2026-12-27. NOT THROUGH `dispatch`, for `copyText`'s reason below:
        the renderer registers `onNotice` at module load, long before it can send the paste or the
        cut this answers. SHAPE-CHECKED like `alarm` and `select`: a non-string `message` is
        DROPPED with a debug line, never thrown and never painted -- `String(undefined)` on the
        status line would be a lie. Falls back to `error` where no `onNotice` is registered, so a
        warning is never lost (`onCopyFailed`'s fallback).
      */
      if (msg.kind === 'notice') {
        const m = msg['message'];
        if (typeof m !== 'string') { console.debug('notice dropped: malformed'); return; }
        if (noticeFn !== undefined) noticeFn(m);
        else dispatch('error', m);
        return;
      }
      // THE RECEIVING HALF OF `copy`, 2026-10-23. NOT through `dispatch`, for the reason the
      // transfer branch below gives: that queue is for handlers `renderer.js` registers in its
      // module body, and this is not one of them -- `bridge.ts` injects it at construction, so it
      // cannot be late, and a `dispatch`ed `copyText` would sit in the queue forever. Absent, the
      // text is dropped, which is correct for a client with no clipboard to write.
      if (msg.kind === 'copyText') {
        // A NOTICE WHERE THE RENDERER TAKES ONE, keeping the selection; an error otherwise.
        deps.onCopyText?.(String(msg['text']), (m) => {
          if (copyFailed !== undefined) copyFailed(m);
          else dispatch('error', m);
        });
        return;
      }
      // THE PREFETCH ANSWER, 2026-11-02. NOT through `dispatch`, for `copyText`'s reason above. An
      // answer with no waiter is dropped. One WITH a waiter but a non-string `text` -- which only a
      // broken gateway sends -- REJECTS that waiter rather than dropping it, since dropping would
      // strand the promise; either way the cache stays empty and a copy falls back.
      if (msg.kind === 'selectionText') {
        const seq = msg['seq'];
        if (typeof seq !== 'number') return;
        const w = waiting.get(seq);
        if (w === undefined) return;
        waiting.delete(seq);
        const t = msg['text'];
        if (typeof t === 'string') w.resolve(t);
        else w.reject(new Error(`selectionText ${seq} carried no string text`));
        return;
      }
      // THE PICKER'S CHOICES, 2026-11-04. Not through `dispatch`; see `onGeometryChoices`.
      if (msg.kind === 'geometryChoices') { deps.onGeometryChoices?.(msg); return; }
      /*
        THE HOST'S ALARM, 2026-11-17. NOT THROUGH `dispatch`, for `copyText`'s reason above: this
        is injected at construction (`renderer.ts`'s `window.tn3270.onFlash?.(() => flash())`
        runs at module load, before the socket has even said `hello`), so there is nothing for a
        queue to buy and a dispatched one would risk stranding in a client that registers none.

        SHAPE-CHECKED HERE, THE WAY `selectionText`'s `seq` AND EVERY OTHER INBOUND KIND IS:
        `visual` must be an actual boolean, and a malformed one -- a missing field, a string, a
        number -- is DROPPED rather than acted on, never thrown. This is the mirror image of
        `protocol.ts`'s two-branch rule for CLIENT messages, where a malformed frame can end the
        whole gateway process: here the sender is the gateway whose own JS this browser is
        already running, and the blast radius of a malformed one is a bell that does not ring in
        one tab, not a crashed server -- so dropping it silently is the right answer, matching
        every other inbound kind above rather than inventing a stricter rule for this one alone.
      */
      // The window title (`frontend`'s `windowTitle`, host first). Shape-checked and dropped if
      // malformed, as `alarm` below is.
      if (msg.kind === 'title') {
        const text = msg['text'];
        if (typeof text !== 'string') return;
        setTitle(text);
        return;
      }
      if (msg.kind === 'alarm') {
        const visual = msg['visual'];
        if (typeof visual !== 'boolean') return;
        if (visual) { for (const fn of flashFns) fn(); } else { tone(deps.audioContext, toneCache); }
        return;
      }
      /*
        A DOUBLE- OR TRIPLE-CLICK'S WORD OR LINE, 2026-12-22 -- the gateway's answer to a `click`.
        NOT THROUGH `dispatch`, for `alarm`'s reason. SHAPE-CHECKED THE WAY `alarm` IS: four
        integer rect fields and an integer `gen`, and a malformed one is DROPPED, never thrown and
        NEVER PAINTED AS AN ERROR. Painting it would be worse than the defect it reports: the
        renderer's `onError` clears the selection and covers the screen, all for a highlight that
        did not appear -- and the operator can simply click again. Dropping matches `alarm` and
        `title`, which is this file's precedent for every inbound kind whose failure costs only a
        missing effect. The handlers get a FRESH rect of exactly four fields, so a stray extra field
        from the wire never reaches the renderer's selection state.
      */
      if (msg.kind === 'select') {
        const r = msg['rect'];
        const gen = msg['gen'];
        // A debug line, NOT an error: `onError` would clear the selection and cover the screen
        // over a highlight that did not appear. Logged so a gateway/page version skew is findable.
        const f = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
        if (!Number.isInteger(gen) || !['top', 'left', 'bottom', 'right'].every((k) => Number.isInteger(f[k]))) {
          console.debug('select dropped: malformed');
          return;
        }
        const rect = {
          top: f['top'] as number, left: f['left'] as number,
          bottom: f['bottom'] as number, right: f['right'] as number,
        };
        // `url` IS OPTIONAL (15d piece C2): a non-string value drops just the url, the way
        // `session`'s optional `title` is handled above, rather than the whole `select` -- `gen`
        // and `rect` are still good and the renderer can still paint the selection; it would just
        // not be openable. `renderer.ts` re-checks `^https?://` itself before opening anything.
        const url = msg['url'];
        for (const fn of selectFns) fn(rect, gen as number, typeof url === 'string' ? url : undefined);
        return;
      }
      if (msg.kind === 'transferProgress' || msg.kind === 'transferDone'
        || msg.kind === 'transferData') {
        // `atob`, NOT `Buffer.from(s, 'base64')`: this module is SERVED TO THE BROWSER by
        // `httpstatic.ts` and `Buffer` does not exist here. The atlas branch above decodes its
        // `coverage` the same way, which is the one convention for bytes over this socket -- and
        // `encodeServerMessage` in `protocol.ts` records that an earlier comment there named
        // `Buffer` for this very message and had to be corrected. (Both of this sentence's line
        // references were stale before this feature touched the file -- `:233` for the atlas and
        // `protocol.ts:64-68` for that note -- which is why neither is a number any more.)
        //
        // ONLY `transferData` CARRIES BYTES. `transferProgress` and `transferDone` are passed
        // through untouched, and decoding a missing `bytes` field would turn `undefined` into the
        // string "undefined" and then into nine garbage bytes.
        deps.onTransfer?.(msg.kind === 'transferData'
          ? { ...msg, bytes: Uint8Array.from(atob(String(msg['bytes'])), (c) => c.charCodeAt(0)) }
          : msg);
        return;
      }
    }).catch((err: unknown) => {
      dispatch('error', `gateway message could not be read: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  return {
    onAtlas: (fn) => { register('atlas', fn as (p: unknown) => void); },
    onFrame: (fn) => { register('frame', fn as (p: unknown) => void); },
    onError: (fn) => { register('error', (p) => { fn(String(p)); }); },
    onCopyFailed: (fn) => { copyFailed = fn; },
    onNotice: (fn) => { noticeFn = fn; },
    onFlash: (fn) => { flashFns.push(fn); },
    onSelect: (fn) => { selectFns.push(fn); },
    sendAction: (action) => {
      // `quit` never goes to the server: a browser must not be able to stop the gateway. But the
      // renderer binds Ctrl-] and a dead key is worse than either alternative, so it means
      // "disconnect this session" -- which, after the grace window, is exactly what it says.
      if ((action as { kind?: unknown }).kind === 'quit') {
        deps.socket.close();
        // NOT LEFT TO `onclose`: a real `close()` fires it only after the closing handshake (and
        // the test fake's `close` fires nothing), so the picker is told now. See `onGatewayClosed`.
        deps.onGatewayClosed?.();
        dispatch('error', 'Disconnected. Reload to start a new session.');
        return;
      }
      /**
       * `toggleKeypad` IS NOW CLIENT-SIDE AND MUST NOT REACH THE SERVER.
       *
       * It used to, and the reason is worth keeping: the keypad was a REGION OF THE DRAW LIST the
       * server builds, so `web/src/main.ts` flipped a `showKeypad` flag and repainted. As of
       * 2026-10-06 the web keypad is a DOM overlay drawn in the browser, so the server has nothing
       * to toggle and a round trip would be a full repaint for no visible change.
       *
       * ## THE SERVER'S OWN INTERCEPT STAYS, AND REMOVING IT WOULD BE A BUG RATHER THAN A CLEANUP
       *
       * `applyAction` still THROWS on this kind, and `web/src/main.ts` calls it OUTSIDE any try
       * inside a socket `data` handler -- where a throw ends the GATEWAY PROCESS and every other
       * operator's session with it. This interception is served code, and a client is not obliged
       * to run served code: `integration.test.ts` sends every `Action` kind as a raw frame, which
       * is precisely the unobliged client. So BOTH halves are required, which is the two-branch
       * rule `protocol.ts` writes down at length -- and `toggleKeypad` has already spent one
       * commit in the forbidden "neither" state.
       *
       * `deps.toggleKeypad` is OPTIONAL, so the gateway's own tests and any caller with no DOM
       * can construct a bridge without one. Absent, the action is simply dropped -- which is
       * correct for a client that has no keypad to show, and is why this returns either way
       * rather than falling through to the socket.
       */
      if ((action as { kind?: unknown }).kind === 'toggleKeypad') {
        deps.toggleKeypad?.();
        return;
      }
      /**
       * `toggleKeyboard` IS CLIENT-SIDE TOO, BY THE SAME ARGUMENT, 2026-10-22.
       *
       * The full keyboard is a DOM overlay drawn in the browser, so showing it is a local display
       * decision the server has nothing to do with. `main.ts` keeps its OWN intercept regardless,
       * which is the two-branch rule rather than belt and braces: a client is not obliged to run
       * the code we served it, and `applyAction` throws on this kind OUTSIDE ANY TRY in a socket
       * handler -- so a hand-rolled client sending it would end the gateway process. Measured on
       * the way in: `integration.test.ts` reported `no reply to the toggleKeyboard action` before
       * the server-side return existed.
       *
       * Absent `deps.toggleKeyboard`, the action is DROPPED rather than falling through to the
       * socket -- correct for a client with no keyboard to show, and the same bargain the keypad
       * branch above makes.
       */
      if ((action as { kind?: unknown }).kind === 'toggleKeyboard') {
        deps.toggleKeyboard?.();
        return;
      }
      /**
       * `geometryMenu` IS CLIENT-SIDE TOO, 2026-11-04, by the `toggleKeyboard` argument above.
       *
       * The model/oversize picker is a DOM overlay drawn in the browser; what the operator picks
       * travels later as its own message, so this action itself has nothing for the server to do.
       * `main.ts` keeps its OWN return regardless -- the two-branch rule, because a client need not
       * run served code and `applyAction` throws on this kind outside any try in the socket
       * handler.
       *
       * Absent `deps.toggleGeometry` -- the gateway's own tests, any caller with no DOM -- the
       * action is DROPPED rather than falling through to the socket, the keypad branch's bargain.
       */
      if ((action as { kind?: unknown }).kind === 'geometryMenu') {
        deps.toggleGeometry?.();
        return;
      }
      /**
       * `transferForm` IS CLIENT-SIDE TOO, AND FOR THE SAME REASON THE KEYPAD IS.
       *
       * The transfer form is a DOM overlay drawn in the browser (`transferOverlay.ts`), so
       * showing it is a local display decision with nothing for the server to do. The operator
       * reaches this through the keypad's `Xfer` button (`frontend/src/keypad.ts:145`) or the
       * renderer's key binding, and both arrive here as an `Action`.
       *
       * BEFORE THIS BRANCH THE ACTION CROSSED THE SOCKET AND WAS SWALLOWED. `main.ts:314` is
       * `if (msg.action.kind === 'transferForm') return;` -- a bare return with no reply, which
       * Task 3 of this plan recorded as the deliberate "SWALLOWED" state while the browser half
       * did not exist yet. So an `Xfer` press was a round trip that produced nothing visible.
       *
       * ## THE SERVER'S INTERCEPT STAYS AND REMOVING IT WOULD BE A BUG, NOT A CLEANUP
       *
       * Exactly as the `toggleKeypad` note above argues: `applyAction` THROWS on this kind
       * (`frontend/src/actions.ts:57-59`, "the front end owns its own dialog") and `main.ts`
       * calls it outside any try inside a socket `data` handler. This interception is SERVED
       * code, and a client is not obliged to run served code -- `integration.test.ts` sends
       * every `Action` kind as a raw frame, which is precisely the unobliged client. Both halves
       * are required, which is `protocol.ts`'s two-branch rule.
       *
       * `deps.showTransfer` is OPTIONAL, so the gateway's own tests and any caller with no DOM
       * can construct a bridge without one. Absent, the action is DROPPED rather than sent --
       * which is correct for a client with no form to show, and is why this returns either way
       * rather than falling through to the socket.
       */
      if ((action as { kind?: unknown }).kind === 'transferForm') {
        deps.showTransfer?.();
        return;
      }
      deps.socket.send(JSON.stringify({ kind: 'action', action }));
    },
    fetchSelection: (rect) => new Promise<string>((resolve, reject) => {
      if (closed) { reject(new Error('the gateway connection closed')); return; }
      nextSeq += 1;
      // SUPERSEDE FIRST, so at most one waiter ever exists -- see the docstring on `BridgeApi`.
      for (const w of waiting.values()) w.reject(new Error('superseded by a newer selection'));
      waiting.clear();
      // SENT BEFORE THE WAITER IS REGISTERED. A real `WebSocket.send` THROWS `InvalidStateError`
      // while CONNECTING; the executor turns that into this promise's rejection whichever order
      // these two lines are in, so the order only spares the map one dead entry -- it is not what
      // makes the promise settle. The answer cannot overtake the registration, because `onmessage`
      // cannot run until this turn ends. (`sendAction` has no such guard: a keystroke while
      // CONNECTING throws `InvalidStateError` out of `renderer.ts`'s keydown handler, which costs a
      // console error and nothing else.)
      deps.socket.send(JSON.stringify({ kind: 'selection', seq: nextSeq, rect }));
      waiting.set(nextSeq, { resolve, reject });
    }),
  };
}
