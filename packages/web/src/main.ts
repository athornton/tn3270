#!/usr/bin/env node
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createReadStream, readFileSync } from 'node:fs';
import type { Session } from '@tn3270/core';
import { readAtlas, drawList, blankColumns, extractText, DEFAULT_FONT } from '@tn3270/canvas';
import { resolve } from '@tn3270/core';
import {
  answerInfoFlag, monoModelNotice, windowTitle, applyAction, applyCut, applyPaste, X3270_PASTE_MODES, resolveScheme, resolveTls,
  startTransfer,
  DEFAULT_CHAR_CLASS, describeClick, describeLightpen, newClickState, parseCharClass, resolveClick,
  resolveLightpen, type ClickState, type PasteModes,
} from '@tn3270/frontend';
import { isMain } from '@tn3270/node-files';
import {
  buildSession, parseWebArgs, printGeometryNotices, USAGE, UsageError, type WebArgs,
} from './args.js';
import { resolveAsset, tokenCookie, parseCookies } from './httpstatic.js';
import { checkUpgrade, tokenMatches } from './handshake.js';
import { Connection } from './wsserver.js';
import { SessionRegistry } from './sessions.js';
import { encodeServerMessage, decodeClientMessage } from './protocol.js';
import { createGatewayTransfer } from './transferGateway.js';
import { applyPick, geometryChoices } from './geometryChoices.js';

/**
 * The gateway: an HTTP(S) server, a WebSocket per client, and one 3270 Session each.
 *
 * This is Electron's `main.ts` with a socket where the IPC was. The draw list is computed HERE for
 * the same reason it is computed in Electron's main process -- `drawList` needs core's palette and
 * code page, and a browser cannot resolve a bare specifier without a bundler.
 *
 * ## WHAT MAKES THIS SAFE TO EXPOSE, AND WHAT DOES NOT
 *
 * Loopback by default, a token by default, and a mismatched Origin refused. Without `--tls-cert`
 * every keystroke -- including a password -- crosses the network in the clear, which is why
 * startup says so out loud rather than burying it in a doc.
 */
/**
 * The text a copy of `rect` gives on `session`'s screen NOW: `resolve` (no bold highlighting, which
 * changes colors and not text) and `extractText`, which honors `hidden` and trims each line. ONE
 * FUNCTION for the `selection` prefetch, the `copy` arm and the `cut` arm's screen check (15d
 * piece C2 review), so what Cut compares against is exactly what the browser was given.
 */
function copyOf(session: Session, rect: { top: number; left: number; bottom: number; right: number }): string {
  const snapshot = session.screen.snapshot();
  return extractText(resolve(snapshot), snapshot.cols, rect);
}

export function buildServer(args: WebArgs) {
  // `-efont`'s atlas, or the default font's. ONE per gateway: every browser gets this atlas in its
  // `atlas` message, and `blank`, `cell` and every frame's `drawList` below all derive from it, so
  // they cannot disagree about the cell size.
  const atlas = readAtlas(args.efont ?? DEFAULT_FONT);
  const blank = [...blankColumns(atlas.coverage, atlas.geometry)];
  // `resolveScheme` already treats `undefined` as "the default", so no conditional is needed.
  const scheme = resolveScheme(args.scheme);
  // The atlas cell, which `-oversize auto` divides each browser's viewport by (scale 1). It is
  // `-efont`'s font's cell, read from the atlas just loaded and never a literal: a 9x14 here
  // would size a 10x20 gateway's hosts for a font it does not draw.
  const cell = { width: atlas.geometry.cellWidth, height: atlas.geometry.cellHeight };
  const secure = args.tls !== undefined;
  // THE `-oversize <cols>x<rows>` GIVEN AT STARTUP, if that is what was given: the only fixed size
  // the `Alt-M` picker can offer, because its choices are picked, never typed (the spec). It is
  // what `setGeometry {oversize:'startup'}` maps to, and the GUI reads its own argv the same way.
  const startupFixed = args.oversize?.kind === 'fixed'
    ? { rows: args.oversize.rows, cols: args.oversize.cols } : undefined;

  // `parseWebArgs` yields RAW `TlsFlags`; `defaultSession` needs resolved `TlsOptions`, exactly as
  // the CLI and TUI do it (`main.ts:81` and `:143`). Resolved ONCE, here, and deliberately not
  // inside the session factory: `resolveTls` THROWS on contradictory flags (`-insecure` with
  // `-cafile`), and inside the factory that throw would land on the first browser's `hello` as a
  // failed session rather than on the operator's terminal as a usage error at startup.
  const hostTls = resolveTls(args.hostTls, (m) => new UsageError(m));
  // `-cc`'s table, parsed ONCE for the process like `-visualbell` is read once: every session's
  // double-click finds its word with the same classes. `parseWebArgs` already proved it parses.
  const charClasses = args.charClass !== undefined ? parseCharClass(args.charClass) : DEFAULT_CHAR_CLASS;
  // The paste modes, ONCE PER GATEWAY: one setting for every session, as `-highlightbold` is.
  // x3270's defaults (overlay on, `Common/glue.c:482`) unless a flag flips one.
  const pasteModes: PasteModes = {
    overlay: args.noOverlayPaste === true ? false : X3270_PASTE_MODES.overlay,
    margined: args.marginedPaste === true ? true : X3270_PASTE_MODES.margined,
  };
  /*
    ONE `ClickState` PER SESSION. `saved` is x3270's `saved_cursor_addr`: the cursor a click 1
    moved FROM, which a click 2 or 3 puts back. Per session because that matches the GUI's single
    per-window state (Task 8), one cursor and one saved address beside it, and because its
    lifetime is then exactly the `Session`'s. Per socket would BEHAVE THE SAME: a reloaded page's
    first release is always a click 1, which overwrites `saved` before anything could restore it,
    so no state carried across a reattach is ever read. Nothing in it is anybody's input -- it is
    one cursor address -- so handing it to the next attacher leaks nothing either way.

    A `WeakMap` KEYED ON THE `Session`, created on a session's first click, rather than a field on
    the registry's handle: the state then lives exactly as long as the session object and needs
    no change to `sessions.ts`, whose handle is about lifecycle, not about what front ends keep.
  */
  const clickStates = new WeakMap<Session, ClickState>();
  const clickStateFor = (s: Session): ClickState => {
    let state = clickStates.get(s);
    if (state === undefined) { state = newClickState(); clickStates.set(s, state); }
    return state;
  };

  const registry = new SessionRegistry({
    graceMs: args.graceMs,
    maxSessions: args.maxSessions,
    /*
      `viewport` IS THE CREATING HELLO'S, and it is in the box BEFORE the connect below, which is
      where `-oversize auto` is measured. A reattach replaces it through the handle's `setViewport`
      (`SessionRegistry.attach`), so a reconnect measures the tab attached THEN.
    */
    factory: (id, viewport) => {
      const { session, setViewport } = buildSession(args, hostTls, cell, viewport);
      // Before the connect, so the first connect's notice is printed too.
      printGeometryNotices(session, id, process.stderr);
      if (args.replay !== undefined) {
        // The hostless test seam: paint a recorded trace and open no socket at all, so no test
        // can reach a host or capture a credential. NO GEOMETRY IS RESOLVED HERE: only `connect()`
        // resolves it, so `-oversize` (and `auto`'s measure) does not apply under `--replay`.
        session.replay(readFileSync(args.replay, 'utf8'));
      } else {
        /*
          ON STDERR, 2026-11-02, beside the startup warnings the operator is already reading. The
          live pass lost most of an evening to the empty `catch` this replaced: an unresolvable host
          printed nothing, and the browser's only symptom was `X Disconnected` -- the 3270 status
          line, indistinguishable from a gateway fault. Every attaching browser fails the same way,
          so the cause belongs to whoever started the gateway, not to one tab.
        */
        void session.connect(args.host, args.port).catch((err: unknown) => {
          process.stderr.write(`host ${args.host}:${args.port} unreachable: `
            + `${err instanceof Error ? err.message : String(err)}\n`);
        });
      }
      return { session, close: () => { session.disconnect(); }, setViewport };
    },
  });

  const handler = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): void => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const asset = resolveAsset(url.pathname);
    if (asset === undefined) { res.writeHead(404).end('not found'); return; }

    if (args.auth) {
      const cookies = parseCookies(req.headers.cookie);
      const given = cookies['tn3270_token'] ?? url.searchParams.get('t') ?? undefined;
      // `tokenMatches`, NOT `!==`. `handshake.ts` exports it for this exact route and says why: a
      // plain comparison here would leak the token by timing on the asset path while the upgrade
      // path was careful, which is the same secret and so the same leak. One comparison, used twice.
      if (!tokenMatches(given, args.token)) { res.writeHead(403).end('forbidden'); return; }
      // Set it on every page load, so a bookmarked ?t= link keeps working and the cookie refreshes.
      if (asset.type.startsWith('text/html')) {
        res.setHeader('Set-Cookie', tokenCookie(args.token, secure));
      }
    }
    // `no-cache`: a browser may store these, but must revalidate before every use. Without any
    // header it reused its cached bridge after a rebuild, and a stale page was reported as a picker
    // defect (2026-11-05; see the integration test). The files are small and local.
    //
    // A MISSING OR UNREADABLE FILE IS ONE FAILED REQUEST, NOT A DEAD GATEWAY. This used to write the
    // 200 first and pipe a stream with no 'error' listener, so an ENOENT was an unhandled 'error'
    // event that killed the process and every session in it (measured 2026-11-06, by the install
    // smoke, on a tarball missing `static/`). The 200 now waits for the file to OPEN, so a file that
    // is not there gets a real 500. 500, not 404, because the path is in the table: the gateway was
    // supposed to have this file, and the fault is the installation, not the browser's request. An
    // error AFTER the headers went out cannot change the status, so the response is destroyed, and
    // the browser sees a truncated body rather than a complete-looking wrong one.
    const stream = createReadStream(asset.file);
    stream.on('open', () => {
      res.writeHead(200, { 'content-type': asset.type, 'cache-control': 'no-cache' });
      stream.pipe(res);
    });
    stream.on('error', (err) => {
      process.stderr.write(`cannot serve ${url.pathname} from ${asset.file}: ${err.message}\n`);
      if (res.headersSent) res.destroy(err);
      else res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('internal error');
    });
    // A browser that goes away mid-read must not leave the file descriptor open.
    res.on('close', () => { stream.destroy(); });
  };

  const server = args.tls !== undefined
    ? createHttps({
        cert: readFileSync(args.tls.cert), key: readFileSync(args.tls.key),
        ...(args.tls.chain !== undefined ? { ca: readFileSync(args.tls.chain) } : {}),
      }, handler)
    : createHttp(handler);

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const check = checkUpgrade({
      headers: req.headers as Record<string, string | undefined>,
      cookies: parseCookies(req.headers.cookie),
      query: Object.fromEntries(url.searchParams),
      auth: args.auth,
      token: args.token,
      // REQUIRED, and omitting it silently disables `--allow-origin` -- the whole of Task 4b, which
      // exists so a reverse proxy does not break the Origin rule.
      allowOrigins: args.allowOrigins,
    });
    if (!check.ok) {
      process.stderr.write(`upgrade refused: ${check.reason}\n`);
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${check.accept}\r\n\r\n`,
    );

    // BYTES CAN ARRIVE WITH THE UPGRADE. Node hands the first packet of the upgraded stream as
    // `head`, and anything in it was read off the socket BEFORE `Connection` attached its listener,
    // so it would be silently lost -- a first frame that vanishes, which is the read-boundary class
    // of bug Task 7 exists to prevent. `unshift` puts it back for the listener to pick up.
    if (head.length > 0) socket.unshift(head);

    const conn = new Connection(socket);
    let id: string | undefined;
    let session: Session | undefined;
    // Set on `hello`. Called after EVERY action, because a local one emits no session event -- see
    // the comment at its call site below.
    let repaint: (() => void) | undefined;
    /**
     * Set on `hello`: takes this socket's listeners OFF the session, which outlives it.
     *
     * This replaces a `live` boolean that made a dead connection's listeners return early. That
     * worked, but it left them REGISTERED, so a session reattached ten times carried thirty
     * listeners and every screen change walked all thirty. `Session.off` removes them instead, which
     * is why no guard is needed inside `send` any more: after this runs, nothing can call it.
     */
    let stopListening: (() => void) | undefined;
    // Set on `hello`: replaces the viewport of THE SESSION THIS SOCKET ATTACHED TO, for the
    // `viewport` message. Bound by the registry to that entry, so it cannot reach another one.
    let setViewport: ((v: { width: number; height: number }) => void) | undefined;
    // Set on `hello`: this socket's `geometryChoices` sender, for the `setGeometry` reply.
    let sendGeometryChoices: ((notice?: string) => void) | undefined;
    /**
     * File transfer's staging and its live run -- PER CONNECTION, and that is the whole reason it
     * is built here rather than once per process.
     *
     * A gateway `Session` deliberately OUTLIVES its socket so a reload can reattach, so anything
     * held per SESSION is handed to whoever attaches NEXT -- a different window, possibly a
     * different person. A half-staged upload passed over that way would be a file the new
     * operator never chose, transferred under their session. The deleted `showKeypad` flag
     * obeyed the same rule for the same reason; its reasoning is just below.
     *
     * In a closure, so the isolation is STRUCTURAL rather than a clear anybody has to remember: a
     * reattaching client gets a new `Connection`, a new handler closure and a new one of these,
     * so the previous operator's bytes are not merely cleared but unreachable. `transfer.discard()`
     * in `onClose` is about releasing up to 10 MB promptly and about aborting a run the dropped
     * socket can no longer hear from -- see that method's own note, which is careful about which
     * of the two it actually buys.
     *
     * `session` IS NOT CAPTURED HERE. It is `undefined` until `hello`, and the one held below is
     * the session this socket attached to -- so it is passed per `start` instead, at a point where
     * the guard above has already proven it exists.
     */
    const transfer = createGatewayTransfer({
      send: (msg) => { conn.sendBinary(encodeServerMessage(msg)); },
      // `repaint?.()`, so a transfer that types into the screen produces a frame. The optional
      // call is for a transfer message arriving before `hello`, which the guard below makes
      // unreachable -- but `repaint` is typed optional and this costs one character.
      repaint: () => { repaint?.(); },
      startTransfer,
    });
    /*
      A per-CONNECTION `showKeypad` flag lived here and is gone, 2026-10-06: the keypad is a DOM
      overlay the browser owns, so the server holds no keypad state at all.

      ITS REASONING SURVIVED THE FLAG AND IS NOW THE BROWSER'S PROBLEM, so it is worth keeping. It
      was per CONNECTION rather than per session because a gateway `Session` deliberately outlives
      its socket -- a reload reattaches -- so a session-scoped flag would have handed the
      preference to whoever attached NEXT: a different window, possibly a different person, who
      never asked for a keypad and would find their screen 9 rows taller than they left it.
      `createKeypadOverlay` starts hidden on every page load for exactly that reason, which is the
      same rule arriving at the same answer one layer up.
    */
    conn.onText((text) => {
      let msg;
      try { msg = decodeClientMessage(text); } catch (err) {
        conn.sendBinary(encodeServerMessage({ kind: 'error', message: String(err) }));
        return;
      }
      if (msg.kind === 'hello') {
        /*
          ONE HELLO PER SOCKET, 2026-11-05 -- a leak the picker's review measured, older than the
          picker. A second `hello` used to run the whole branch below again: `registry.attach`
          built a SECOND session, and `id`, `session` and `stopListening` were overwritten without
          the old `stopListening` ever running -- so the first session stayed ATTACHED for good,
          never detached and so never reaped, holding a host connection and a `--max-sessions`
          slot. One page repeating `hello` exhausted the gateway. Measured: two registry entries,
          the first keeping every listener after the socket closed.

          REFUSED, AND NOTHING ELSE CHANGES, rather than "switch this socket to the new session":
          a switch would have to tear down listeners, the transfer staging and the viewport binding
          in the right order, and every one of those is a place to get the leak back. The served
          bridge sends `hello` exactly once, at `onopen`, so the only sender of a second one is a
          client this file must already distrust. An `error` and not a close, like every other bad
          frame: the socket and its session stay as they were.
        */
        if (session !== undefined) {
          conn.sendBinary(encodeServerMessage({
            kind: 'error', message: 'this socket already said hello; open a new connection for another session',
          }));
          return;
        }
        let attached;
        try { attached = registry.attach(msg.sessionId, msg.viewport); } catch (err) {
          conn.sendBinary(encodeServerMessage({ kind: 'error', message: String(err) }));
          conn.close();
          return;
        }
        id = attached.id;
        session = attached.session;
        setViewport = attached.setViewport;
        const mine = attached.session;
        if (attached.created) {
          conn.sendBinary(encodeServerMessage({
            kind: 'session', id: attached.id, title: windowTitle(attached.session.connectionInfo()),
          }));
        }
        conn.sendBinary(encodeServerMessage({
          kind: 'atlas', geometry: atlas.geometry, coverage: atlas.coverage, blank,
        }));
        /*
          THE PICKER'S CHOICES, AFTER `atlas` AND BEFORE THE FIRST FRAME, and again on every event
          that can change what they say: 'geometry' (a connect has started, so `isConnecting()` is
          already true), 'connect', 'connectSettled' (a failed attempt, which emits nothing else)
          and 'disconnect'. The GUI's Model menu refreshes on the same four. `notice` is passed
          only by the `setGeometry` reply below. A session with no geometry setting sends none.
        */
        const sendChoices = (notice?: string): void => {
          const c = geometryChoices(mine, startupFixed, notice);
          if (c !== undefined) conn.sendBinary(encodeServerMessage({ kind: 'geometryChoices', ...c }));
        };
        const refreshChoices = (): void => { sendChoices(); };
        sendChoices();
        const send = (): void => {
          const snapshot = mine.screen.snapshot();
          const oia = mine.oia.toText();
          conn.sendBinary(encodeServerMessage({
            kind: 'frame',
            // NO KEYPAD ARGUMENT ANY MORE: the web keypad is a DOM overlay the browser builds and
            // toggles itself, so there is nothing for this side to draw or to remember per socket.
            // A `showKeypad` boolean lived here, closed over so a toggle needed only a repaint.
            list: drawList(snapshot, resolve(snapshot, { highlightBold: args.highlightBold === true }),
              atlas.geometry, scheme, oia === '' ? undefined : oia, { cursorColor: args.cursorColor === true }),
          }));
        };
        mine.on('screen', send);
        mine.on('connect', send);
        mine.on('disconnect', send);
        /*
          THE HOST'S ALARM (WCC bit; core emits 'alarm'), rung in the browser as x3270's
          ring_bell does: a short WebAudio tone, or with -visualbell a flash instead --
          `bridgecore.ts`'s `onFlash`/`tone`, which the GUI's `shell.beep()`/flash pair mirrors
          for the same event. `visual` is this GATEWAY PROCESS's own `-visualbell` setting, not
          a per-message choice, so every alarm on every session this process serves rings the
          same way (see `args.ts` and `protocol.ts`'s `alarm` member).

          UNCONDITIONAL ON STDOUT, like `selection`'s and `copy`'s own lines just below in this
          file -- NOT gated behind `--log-actions`, which exists only because an `Action` can
          carry typed text (a password). An alarm carries nothing an operator typed.
        */
        const alarm = (): void => {
          conn.sendBinary(encodeServerMessage({ kind: 'alarm', visual: args.visualBell ?? false }));
          process.stdout.write(`bell: ${args.visualBell ? 'visual' : 'audible'}\n`);
        };
        mine.on('alarm', alarm);
        const title = (): void => {
          conn.sendBinary(encodeServerMessage({ kind: 'title', text: windowTitle(mine.connectionInfo()) }));
        };
        // NOT sent now: the handshake's order (session, atlas, frame) is a tested contract, so the
        // first title rides on the `session` message above, and these are only the changes.
        mine.on('connection', title);
        const choiceEvents = ['geometry', 'connect', 'connectSettled', 'disconnect'] as const;
        for (const ev of choiceEvents) mine.on(ev, refreshChoices);
        // Paired with the lines above, in one place, so another event cannot be added to one
        // list and forgotten in the other.
        stopListening = () => {
          mine.off('screen', send);
          mine.off('connect', send);
          mine.off('disconnect', send);
          mine.off('alarm', alarm);
          mine.off('connection', title);
          for (const ev of choiceEvents) mine.off(ev, refreshChoices);
        };
        repaint = send;
        sendGeometryChoices = sendChoices;
        send();                                     // repaint immediately, which is what makes
        return;                                     // a reattach show the CURRENT screen
      }
      if (session === undefined) return;            // an action before hello: nothing to apply to
      // THE SESSION IS HELD HERE, NOT RE-FETCHED. `registry.attach(id)` is NOT a cheap lookup for
      // an id that is already attached: its anti-hijacking rule reattaches only a DETACHED entry, so
      // an attached id falls through and BUILDS A NEW SESSION. Calling it per action would open a
      // fresh connection to the mainframe on every keystroke, apply the action to a screen nobody is
      // looking at, and exhaust `--max-sessions` (default 16) within a dozen keys.
      /*
        THE THREE TRANSFER KINDS ARE HANDLED HERE, AND THEY MUST SIT ABOVE THE GUARD BELOW.

        That guard -- `if (msg.kind !== 'action') return;` -- is what makes the widened
        `ClientMessage` compile at all: `protocol.ts` decodes `transferChunk`, `transferStart` and
        `transferCancel`, so `msg` past the `hello` branch is no longer `{kind:'action'}` by
        elimination and the three `msg.action` uses below need the narrowing. ANYTHING AFTER IT IS
        DEAD CODE, which is where this plan's draft said to put these branches -- RE-MEASURED
        2026-10-07 by actually moving this line below the guard and running `tsc`, rather than
        repeating the plan's figures: `TS2367: This comparison appears to be unintentional because
        the types '"action"' and '"transferChunk"' have no overlap`, plus a `TS2339` for each of
        `seq`, `total` and `bytes` -- on `{ kind: "action"; action: Action; }`, which is what `msg`
        has narrowed to by then, and NOT on `never` as a first draft of this note said.

        THEY ANSWER NOW, where the note that stood here described them as deliberately dropped --
        "a protocol kind whose server half is not built". It is built: `transferGateway.ts` stages
        the operator's bytes, hands them to an UNMODIFIED `startTransfer` through an in-memory
        `TransferFiles`, relays the progress and chunks a received file back out.

        EVERY REFUSAL IS A `transferDone {ok:false}` AND NEVER A CLOSE, which is the property that
        file's header states and the one most worth repeating at the call site: closing this socket
        would take the operator's whole 3270 session with it, over a mistyped `HostFile`.
      */
      if (msg.kind === 'transferChunk') { transfer.chunk(msg.seq, msg.total, msg.bytes); return; }
      if (msg.kind === 'transferStart') { transfer.start(msg.keywords, session); return; }
      if (msg.kind === 'transferCancel') { transfer.cancel(); return; }
      /*
        THE SELECTION PREFETCH, 2026-11-02, AND IT MUST SIT ABOVE THE GUARD BELOW for the identical
        reason the three transfer kinds above do: `msg` here is `ClientMessage` minus `hello` by
        elimination, so a branch written after `if (msg.kind !== 'action') return;` would not
        compile -- `tsc` reports `TS2367` on the `msg.kind === 'selection'` comparison plus a
        `TS2339` for each of `rect` and `seq`, the same shape the transfer kinds' own note above
        measures. It is dead code only under `vitest`, which does not typecheck; `npm run build` is
        what actually catches a branch planted below that guard. MEASURED test-first, 2026-11-02:
        `integration.test.ts`'s "selection prefetch" case was written and run BEFORE this arm
        existed, and reported `after` equal to `[]` -- the frame fell through the guard unanswered,
        which is the failure a branch below it would still produce at runtime even though `tsc`
        would refuse to build it there at all.

        THE BROWSER ASKS WHEN A DRAG ENDS, so its own `copy` event can set `clipboardData`
        synchronously later -- see `canvas/src/copyCache.ts` for the cache this fills on the other
        side of the socket. THE SAME EXTRACTION AS the `copy` intercept below: `resolve(snapshot)`
        feeds `extractText` the identical way, so a hidden field still contributes spaces rather
        than the typed password underneath it -- see that arm's note for why this matters at all.

        THIS ARM ALWAYS REPLIES, EVEN WHEN `text` IS `''`, AND THAT IS NOT AN OVERSIGHT TO
        "HARMONISE" WITH `copy`'s `if (text !== '')` BELOW. The browser matches this reply to a
        PENDING PROMISE by `seq` (`fetchSelection` in `packages/web/src/bridgecore.ts`; `copyCache.ts` then
        keys the answer by a generation counter, not the seq); `copy` has no such promise,
        only a clipboard write it is free to skip. Skip the reply here on an empty selection and
        that promise never resolves -- a leaked, permanently-pending prefetch on every blank-region
        drag, not merely a missed optimization. `copyCache.ts`'s `accept` already treats an empty
        string as nothing cached, so replying with `''` is harmless on the far side; it is the
        SILENCE that would be the defect.

        NO REPAINT. Nothing on the screen changed, so no `frame` is owed on its own account -- but
        unlike `copy`, which has no repaint call either, this arm's silence matters for a second
        reason: `canvas/src/renderer.ts`'s `onFrame` handler calls `clearSelection()` on EVERY
        frame it is handed, so a frame sent here (e.g. by a reflexive `repaint?.()`) would
        invalidate the very selection the operator just finished dragging and silently disable the
        cache on every drag, not just this one. The real ordering requirement is that a frame for a
        GENUINE screen change still arrives before this reply, not after it -- host output racing a
        drag's prefetch must not let a stale `selectionText` answer win. MUTATION-CHECKED by adding
        `repaint?.();` after the reply and re-running the first case: it fails, seeing a `frame`
        follow the `selectionText` the test does not expect one after.

        A `selection` ARRIVING BEFORE `hello` GETS NO REPLY AT ALL, same as every other kind here:
        the shared `if (session === undefined) return;` above swallows it, which a real browser
        never triggers because it only prefetches from an attached session.

        THE LOG LINE SAYS "selection", NOT "copy", deliberately: a prefetch is not a copy and the
        operator may never raise one; on the cached path -- the whole point of this feature -- a
        copy never reaches this process at all, so logging it as one would overstate what happened
        here.
      */
      /*
        THE WINDOW RESIZED, 2026-11-04: keep it for `-oversize auto`'s NEXT connect. ABOVE THE
        GUARD BELOW for the reason the `selection` arm gives. NO REPLY AND NO REPAINT: nothing on
        the screen changed, and the host learns a new size only at a reconnect (the spec's "Why
        auto is measured at connect, and only then"). Fields already checked by `checkViewport`.
        Before `hello` it never gets here -- `if (session === undefined) return;` above.
      */
      if (msg.kind === 'viewport') {
        setViewport?.({ width: msg.width, height: msg.height });
        return;
      }
      /*
        THE PICKER'S CHOICE, 2026-11-04, ABOVE THE GUARD BELOW for the `selection` arm's reason --
        and it is not an `Action`, so it never comes near `applyAction`. Before `hello` it never
        gets here (`if (session === undefined) return;` above), like every other kind.

        `applyPick` NEVER THROWS: it runs `applyGeometryChoice` -- the GUI's rule, unchanged --
        inside a try, and turns every refusal (`disconnect first`, `wait for the connection
        attempt`, a `startup` this gateway was not given) into a notice. A throw here would end the
        process and every other operator's session, which is the whole of `protocol.ts`'s rule.

        ALWAYS ANSWERED WITH FRESH CHOICES, accepted or not: the browser checks a clicked radio
        itself before this reply, so a refused or reset choice would otherwise be left looking
        chosen -- the GUI's "refresh after every click" for the same reason. The notice rides on
        that reply, shown in the picker, NOT as an `error`: `error` paints the canvas underneath
        the open picker and stays until a frame, which an idle session never sends. See
        `protocol.ts`'s `geometryChoices`.

        A RESET OR A REFUSAL ALSO GOES TO STDERR, prefixed with the session id's first 8
        characters like `printGeometryNotices`' lines, because the operator who started the gateway
        is the one who chose its `-oversize`, and one gateway serves many sessions.
      */
      if (msg.kind === 'setGeometry') {
        const outcome = applyPick(session, startupFixed,
          'model' in msg ? { model: msg.model } : { oversize: msg.oversize });
        // ONLY THE TWO THE GATEWAY'S OPERATOR CAN ACT ON go to stderr: a reset (their `-oversize`
        // did not fit the model picked) and a `startup` this gateway was started without. Every
        // other refusal -- `disconnect first`, `wait for the connection attempt` -- is one tab's
        // timing, and logging each click would bury the lines that matter.
        if (outcome.notice !== undefined && id !== undefined && outcome.log) {
          process.stderr.write(`${id.slice(0, 8)}: ${outcome.notice}\n`);
        }
        sendGeometryChoices?.(outcome.notice);
        return;
      }
      /*
        THE PICKER'S DISCONNECT BUTTON, 2026-11-05, ABOVE THE GUARD BELOW for the `selection` arm's
        reason. THE SOCKET'S OWN SESSION ONLY -- `session`, the one `hello` attached -- and before
        `hello` it never gets here (`if (session === undefined) return;` above), so it is swallowed.

        NO REPLY OF ITS OWN: `disconnect()` emits 'disconnect' when there was a connection, and the
        listeners above already repaint (the OIA's `X Disconnected`) and refresh the choices
        (connected:false). With no connection there is nothing to change and nothing is sent.

        A CONNECT IN FLIGHT: since 15b C (2026-11-30) core's `Session.disconnect()` cancels one
        too, but the picker still disables its button while connecting (`geometryOverlay.ts`), so
        only a browser that leaves reaches that path, through the bridge's `close`.
      */
      if (msg.kind === 'disconnect') {
        session.disconnect();
        return;
      }
      if (msg.kind === 'selection') {
        const text = copyOf(session, msg.rect);
        conn.sendBinary(encodeServerMessage({ kind: 'selectionText', seq: msg.seq, text }));
        process.stdout.write(`selection: sent ${text.length} chars to the browser\n`);
        return;
      }
      if (msg.kind !== 'action') return;
      // Gated on `--log-actions`, which `parseWebArgs` refuses without `--replay`. The action
      // carries typed text, so on a live gateway this line would be a password in a log file.
      if (args.logActions) process.stdout.write(`action: ${JSON.stringify(msg.action)}\n`);
      /**
       * INTERCEPTED, and this is what makes the kind safe to admit at all.
       *
       * `applyAction` THROWS on `toggleKeypad` (its guard in `frontend/src/actions.ts`) rather than ignoring
       * it, deliberately, so a front end that forgot to own its own display fails loudly. But the
       * call below is outside any try and runs inside a socket 'data' handler, where `wsserver.ts`
       * records that a throw ends the PROCESS and every other operator's session with it. So
       * `protocol.ts` rejected this kind outright until now; that rejection is gone, and THIS
       * `return` is the whole of what replaces it. It is unconditional for the kind and sits above
       * every path to `applyAction`, so the kind cannot reach it.
       *
       * AFTER the log line above, on purpose: `--log-actions` is the only thing the browser chord
       * harness can observe, and in replay mode a toggle changes no screen.
       *
       * ## IT NOW DOES NOTHING BUT RETURN, AND DELETING IT WOULD REOPEN THE HOLE
       *
       * The keypad became a BROWSER-SIDE DOM OVERLAY on 2026-10-06, so `bridgecore.ts` intercepts
       * this action client-side and it should never arrive here at all -- and there is no
       * `showKeypad` flag left to flip, nor any repaint owed, since no frame this side builds
       * depends on it.
       *
       * BUT A CLIENT IS NOT OBLIGED TO RUN SERVED CODE. `integration.test.ts` sends every `Action`
       * kind as a raw frame, which is precisely that client, and `applyAction` still THROWS on this
       * one. So the `return` is the whole point and the body is empty on purpose: it is the
       * server-side half of `protocol.ts`'s two-branch rule, and `toggleKeypad` has already spent
       * one commit in the forbidden "neither" state.
       *
       * The log line above still runs, which is what `browser-keys.mjs` reads -- and that harness
       * now asserts this action's ABSENCE from the log, since a client-side interception means it
       * never crosses the socket. An entry appearing here would mean that interception had broken.
       */
      if (msg.action.kind === 'toggleKeypad') return;
      /*
        THE FULL KEYBOARD, 2026-10-22, AND THIS LINE IS NOT OPTIONAL.

        `applyAction` THROWS on `toggleKeyboard` (`frontend/src/actions.ts`, the fifth guard of
        that shape), and this call is OUTSIDE ANY TRY in a socket 'data' handler -- so without
        this return, the first `Ctrl-B` from any browser ends the gateway PROCESS rather than
        failing anything. MEASURED on the way in: `integration.test.ts` reported
        `no reply to the toggleKeyboard action` before this line existed.

        This is the interception branch of `protocol.ts`'s two-branch rule; the decode acceptance
        is the other, and both landed in the same commit -- which is what that rule demands and
        what `toggleKeypad` once spent a commit violating.

        The log line above still runs, which is what `browser-keys.mjs` reads: that harness
        asserts this kind's ABSENCE from the log, since both DOM front ends intercept the chord
        client-side and it should never cross the socket at all. An entry appearing here would
        mean the client-side interception had broken.
      */
      if (msg.action.kind === 'toggleKeyboard') return;
      /*
        THE MODEL/OVERSIZE CHOOSER, `Alt-M`, 2026-11-04 -- the `toggleKeyboard` line above, again,
        and NOT OPTIONAL for the same reason: `applyAction` THROWS on `geometryMenu` (the eighth
        guard of that shape in `frontend/src/actions.ts`) and this call is outside any try in a
        socket 'data' handler. MEASURED on the way in: `integration.test.ts` reported
        `no reply to a tab after geometryMenu` over an uncaught
        `applyAction does not handle geometryMenu` before this line existed.

        The picker is the browser's own overlay, so `bridgecore.ts` intercepts the kind client-side
        and it should never arrive; this is the server half of `protocol.ts`'s two-branch rule,
        because a client is not obliged to run served code. What the operator CHOOSES arrives as
        its own message, not as this action -- so there is nothing for this side to do but return.
      */
      if (msg.action.kind === 'geometryMenu') return;
      /*
        `transferForm` NOW NEEDS AN INTERCEPTION HERE, AND THIS LINE IS IT -- 2026-10-06. The note
        that stood here said the kind "NEEDS NO INTERCEPTION" because `protocol.ts` rejected it at
        decode. That rejection is gone, since socket-carried file I/O removed the reason for it, so
        this is the OTHER branch of `protocol.ts`'s two-branch rule arriving in the same change that
        accepted the kind -- which is what that rule requires and what `toggleKeypad` once spent a
        commit violating.

        IT IS NOT OPTIONAL AND IT IS NOT TIDINESS, measured both ways 2026-10-06. `applyAction`
        still THROWS on `transferForm` (`frontend/src/actions.ts:57-59`, "the front end owns its own
        dialog"), and the call below is outside any try inside a socket 'data' handler. Without this
        line `integration.test.ts`'s every-Action-kind case reports `no reply to a tab after
        transferForm` over an uncaught `applyAction does not handle transferForm` -- the same shape
        `copy` and `toggleKeypad` produced -- and on a real gateway that ends the process and every
        other operator's session. (Re-measured 2026-10-06 by deleting this line; the string names
        the TAB the case sends afterwards to prove the session survived, not the action itself.)

        AN EMPTY RETURN AND NOTHING MORE, on purpose: the transfer is driven by the `transferStart`,
        `transferChunk` and `transferCancel` messages `protocol.ts` now decodes, which is where the
        operator's own file bytes travel. The browser opens the shared form itself. Task 7 of this
        plan is what gives those messages a session to act on; this line only has to keep the kind
        away from `applyAction`, and it is unconditional and above every path to it.
      */
      /*
        `copy` IS INTERCEPTED HERE AND ANSWERED WITH THE TEXT, 2026-10-23. This is the other branch
        of `protocol.ts`'s two-branch rule, landing in the SAME commit that deleted that file's
        `copy` rejection -- which is what the rule demands and what `toggleKeypad` once spent a
        commit violating. `applyAction` THROWS on this kind ("the front end owns its own
        clipboard"), and the call below is outside any try inside a socket text handler that
        `wsserver.ts` runs from a socket 'data' handler, so without this `return` the first browser
        copy would end the gateway PROCESS and every other operator's session. MUTATION-PROVED by
        deleting this block: `integration.test.ts` reports `no reply to the copy action` over an
        uncaught `applyAction does not handle copy` -- the same shape `toggleKeypad`,
        `transferForm` and `toggleKeyboard` each produced on the way in.

        ONLY THIS SIDE CAN EXTRACT, which is forced rather than chosen and is why a server->client
        message was needed at all. A `DrawCell` carries a CG-order atlas glyph and NO character
        (`canvas/src/drawlist.ts`), so the browser's renderer has nothing to read and sends the
        RECTANGLE; `text` and `hidden` live on `ResolvedCell`, and `resolve(snapshot)` is called
        only here. Electron's main does the identical thing and writes an OS clipboard
        (`gui/src/main.ts`); the difference is only where the result goes, and `copyText` going
        back to the operator's own browser is what removed this kind's refusal.

        `hidden` IS HONORED INSIDE `extractText`, AND IT IS THE ONE LINE IN THIS FEATURE WHOSE
        FAILURE MODE IS A LEAKED PASSWORD. `ResolvedCell.text` is STILL THE REAL CHARACTER in a
        non-display field -- core leaves redaction to the consumer, because only the consumer knows
        what to substitute -- so a hidden cell yields a space there and would otherwise put a
        typed password on the wire. Mutation-verified in `canvas/test/selection.test.ts`, which is
        where that check lives and where it must stay: duplicating it here would be a second copy
        that could disagree with the one the GUI relies on.

        AN EMPTY RESULT SENDS NOTHING. Copying a blank region must not silently wipe whatever the
        operator copied from somewhere else: the consumer of this message is a clipboard WRITE, so
        sending `''` would be exactly that wipe. Doing nothing is the lesser surprise, and it is
        the same rule Electron's main follows for the same reason -- `if (text !== '')` there too.

        THAT CONSUMER NOW EXISTS, 2026-10-26: `bridgecore.ts`'s `copyText` branch hands the text
        to an optional `onCopyText` dep and `bridge.ts` writes `navigator.clipboard` from it. This
        paragraph said the opposite for three commits, which was true and deliberately recorded
        when the gateway half landed FIRST -- the two-branch rule made that half urgent, because
        the kind was already accepted at decode, and a `copyText` nobody read was inert while an
        acceptance nobody intercepted was the gateway process. Corrected here rather than left as
        a sentence about a state that is gone.

        THE LENGTH IS LOGGED AND NEVER THE TEXT. The action log above is gated behind
        `--log-actions` precisely because a `type` action carries typed characters; this line is
        UNGATED and runs against a live host, and a copied rectangle can contain anything on the
        screen -- including the field the `hidden` check just redacted. A count is enough for a
        harness to assert against and cannot leak a field.

        THE RECT IS ALREADY VALIDATED, by `decodeClientMessage`, and that is not belt-and-braces --
        it is what makes this line safe. MEASURED 2026-10-23: with both branches of the two-branch
        rule correctly in place and no field check, `extractText(cells, cols, undefined)` throws a
        TypeError right here, in the same handler and with the same process-ending consequence as
        the `applyAction` throw the rule is about; `integration.test.ts` reported `no reply to the
        copy action`, and then `no reply to a tab after copy` -- the session itself gone. The
        RANGE is deliberately not checked anywhere: `extractText` clamps a rect to the grid.
      */
      if (msg.action.kind === 'copy') {
        const text = copyOf(session, msg.action.rect);
        if (text !== '') {
          conn.sendBinary(encodeServerMessage({ kind: 'copyText', text }));
        }
        // "SENT TO THE BROWSER", NOT "COPIED", 2026-11-02: the gateway cannot see the clipboard.
        // On plain `http` at a LAN address the browser has no clipboard API, and the bare
        // `copy: N chars` this used to print read as success on exactly that failure, twice in live
        // passes. Whether the write landed is reported in the browser, on the canvas.
        process.stdout.write(`copy: sent ${text.length} chars to the browser\n`);
        return;
      }
      /*
        `click` IS RESOLVED HERE, 2026-12-22 (15d piece A), AND THIS ARM IS NOT OPTIONAL: it is
        the interception branch of `protocol.ts`'s two-branch rule for a kind `applyAction` throws
        on ("the front end owns the mouse"), landing in the commit that deleted that file's
        stop-gap rejection. `resolveClick` (`frontend/src/click.ts`) is x3270's `SelectUp`: click 1
        moves the cursor in 3270 mode, clicks 2 and 3 put a moved cursor back and select a word or
        a line, all checked against the CURRENT screen.

        THREE OUTCOMES, THREE ANSWERS, AND NONE OF THEM IS AN `error`:
          - `dropped` (not in 3270 mode, off the screen) SENDS NOTHING. An `error` would be wrong
            twice: the page's `onError` clears the selection and paints over the screen, and a
            dropped click is normal -- under `--replay` EVERY click 1 is one, since a replayed
            `Session` never has a telnet layer and so is never in 3270 mode. Logged, only.
          - `moved` REPAINTS, because a cursor move is a local action that emits no session event
            (the unconditional repaint's note at the foot of this handler).
          - `selected` REPAINTS FIRST AND ANSWERS SECOND, and the order is the point. A click 2
            or 3 may have restored the cursor, which needs a frame -- and the renderer's `onFrame`
            calls `clearSelection()`, so a frame handled AFTER the `select` would wipe the very
            selection it paints. `repaint` is this socket's `send`, which calls `conn.sendBinary`
            synchronously, and `sendBinary` is a synchronous `socket.write`; both writes are on
            THIS socket, so they reach the browser in this order, and `bridgecore.ts` handles
            messages on one chain in arrival order. A host frame after the `select` would clear
            the selection too, which is right: the word may no longer be there.
        The `select` goes to THIS connection only, with THIS click's `gen`: another tab on another
        session never sees it, and the renderer drops an answer whose `gen` is not its latest.

        The size is the session's current screen, the one `resolveClick` judged the click against,
        not a value stored from some earlier frame.

        UNGATED ON STDOUT, like `copy`'s line above: `describeClick` prints coordinates, a count
        and a rectangle, NEVER SCREEN TEXT, and `--log-actions` exists only for actions that carry
        typed text. Nor can the logged rectangle reveal a hidden field's EXTENT: `wordAt` reads a
        hidden cell as a space (`frontend/src/wordSelect.ts`), so a double-click on a password
        returns the blank run around it, never the length of what was typed.

        THE FIELDS ARE ALREADY VALIDATED by `decodeClientMessage`, for `copy`'s measured reason.

        `-selecturl` (15d piece C2, 2026-12-27) THREADS THROUGH HERE, exactly as `-marginedpaste`
        threads into `pasteModes` above: read ONCE from `args` and passed to `resolveClick` on
        every click, never per-session or per-socket -- one setting for the whole gateway process.
        When the outcome carries a `url` (a double-clicked `http(s)://` word, with the flag on),
        it rides on the `select` message too, absent otherwise -- the gateway itself never opens
        it; that is the browser's `renderer.ts`, which re-checks the scheme before calling
        `window.open`.
      */
      if (msg.action.kind === 'click') {
        const outcome = resolveClick(
          session, clickStateFor(session), msg.action, charClasses,
          { selectUrl: args.selectUrl === true },
        );
        const size = { rows: session.screen.rows, cols: session.screen.cols };
        process.stdout.write(`${describeClick(msg.action, outcome, size)}\n`);
        if (outcome.kind === 'dropped') return;
        repaint?.();
        if (outcome.kind === 'selected') {
          conn.sendBinary(encodeServerMessage({
            kind: 'select', rect: outcome.rect, gen: msg.action.gen,
            ...(outcome.url !== undefined ? { url: outcome.url } : {}),
          }));
        }
        return;
      }
      /*
        `lightpen` (15d piece B): a Ctrl-Shift-click, x3270's `MouseSelect` (x3270/xkybd.c:106).
        The rules are `lightpenSelect`'s behind `resolveLightpen`'s off-screen drop, the line is
        `describeLightpen`'s (shared with the GUI), UNGATED on stdout for `describeClick`'s reason:
        it prints no screen text. NOT OPTIONAL: `applyAction` throws on the kind, outside any try.

        A REPAINT ON `sent`, `toggled` AND `bell`, as `click` repaints on all but `dropped`: a
        toggle rewrote the designator, and a local edit emits no session event. `dropped` and
        `refused` send NOTHING, `click`'s drop rule, and never an `error`. Under `--replay` every
        on-screen lightpen is refused (`not connected`: a replayed `Session` has no telnet layer)
        and an off-screen one is dropped before that, so neither repaints, which is why
        `integration.test.ts` lists the kind in `SWALLOWED`.

        THE FIELDS ARE ALREADY VALIDATED by `decodeClientMessage` (`checkMouseAction`).
      */
      if (msg.action.kind === 'lightpen') {
        const outcome = resolveLightpen(session, msg.action);
        const size = { rows: session.screen.rows, cols: session.screen.cols };
        process.stdout.write(`${describeLightpen(msg.action, outcome, size)}\n`);
        if (outcome.kind !== 'dropped' && outcome.kind !== 'refused') repaint?.();
        return;
      }
      /*
        `selected` IS SWALLOWED: a finished selection means PRIMARY to the Linux GUI and nothing to
        anyone else, and a browser has no PRIMARY this side could write. A bare `return` and not an
        answer, so `SWALLOWED` in `integration.test.ts` is where it is asserted; NOT OPTIONAL, for
        the reason every `return` above is not -- `applyAction` throws on the kind.
      */
      if (msg.action.kind === 'selected') return;
      /*
        `paste` IS INTERCEPTED HERE, AND THIS RETURN IS NOT OPTIONAL EITHER -- same commit, same
        rule, same measured consequence. `applyAction` THROWS on `paste` for the reason it throws
        on `copy`: a clipboard belongs to whoever has one, and in a browser reading it is async and
        permissioned while `applyAction` is neither. Deleting this block turns
        `integration.test.ts` red with an uncaught `applyAction does not handle paste`.

        `applyPaste` IS THE SHARED HELPER AND NOT A SECOND COPY OF THE RULES. The Electron GUI
        calls the same function (`frontend/src/pasteAction.ts`), so which outcomes deserve a
        warning, and in which words, is decided in exactly one place -- this project has already
        watched a fix reach a message's prose body and never the heading that summarized it.

        THE WARNING TRAVELS AS A `notice` (2026-12-27), NOT AN `error`. It went as `error` until
        then, on the argument that `onError` already rendered it -- and it did, for one task:
        `onError` blacked the canvas out to draw it, and the repaint below, whose `onFrame` clears
        that state, took it straight back off the screen. A `notice` is drawn over the OIA by the
        renderer and survives frames until the operator's next key or press. It is operator-facing
        and remedy-first, because the status line TRUNCATES. A paste that lost nothing returns no
        warning and sends none.

        THE REPAINT IS UNCONDITIONAL, deliberately: a paste emits NO session event. `emit('screen')`
        fires for host data and for a replay, but typing into the buffer does not, so without this
        the browser would show nothing until the host next spoke -- the same 5-second timeout the
        `tab` case measured. The characters that DID land must become visible even on the warning
        paths, which is the rule the GUI's own `send()` after this call follows. The notice goes
        first and the frame second; the order no longer matters, and is kept.

        `msg.action.text` IS ALREADY VALIDATED AS A STRING by `decodeClientMessage`, for the reason
        the `copy` block above records in full: `pasteString` does `[...text]`, which throws `text
        is not iterable` on a number or a missing field -- in this handler, so the gateway process.
        An EMPTY string is valid and reaches here: it types nothing, warns about nothing, and still
        repaints.
      */
      if (msg.action.kind === 'paste') {
        // `-nooverlaypaste` and `-marginedpaste`, read once in `buildServer` above.
        const outcome = applyPaste(session, msg.action.text, pasteModes);
        if (outcome.warning !== undefined) {
          conn.sendBinary(encodeServerMessage({ kind: 'notice', message: outcome.warning }));
        }
        repaint?.();
        return;
      }
      /*
        `cut` IS INTERCEPTED HERE (15d piece C2), AND THIS RETURN IS NOT OPTIONAL: `applyAction`
        throws on the kind, outside any try in this handler, and `decodeClientMessage` ACCEPTS it --
        so without this arm one well-formed frame would end the gateway process. The rect is
        already shape-checked there (`checkMouseAction`'s `checkRect(rect, 'cut')`).

        IT ONLY BLANKS. The renderer sent the selection's `copy` first on this same socket, and
        the `copy` arm above extracted the cells synchronously before this frame was read, so the
        text left in its `copyText` before anything here blanks it. `applyCut` holds the wording, one copy for every front end.

        AND ONLY THE SCREEN THE OPERATOR COPIED (15d piece C2 review). The browser's copy is usually
        the PREFETCHED text, taken when the selection was made, so an unsolicited host write can land
        between that copy and this frame; blanking then would put the new text on neither the screen
        nor the clipboard. The frame carries the text copied (`text`, required at decode), and
        `applyCut` compares it with `copyOf(rect)` -- the very function the `copy` and `selection`
        arms use, so trimming and hidden cells agree -- refusing with `copied, not cut: screen
        changed` before anything is blanked.

        THE WARNING TRAVELS AS A `notice`, for `paste`'s reasons above: `copied, not cut: not
        connected`, `... keyboard locked` or `... screen changed`. Under `--replay` the session is never
        connected, so every cut there answers with the first.

        THE REPAINT IS UNCONDITIONAL, also for `paste`'s reasons: `Session.cut` emits no `screen`
        event, so a cut that blanked shows nothing without it. Notice first, frame second; the
        frame does not dismiss the notice.
      */
      if (msg.action.kind === 'cut') {
        // `text` is required at decode; `applyCut` refuses an undefined one anyway (`CutCheck`).
        const live = session;
        const outcome = applyCut(live, msg.action.rect, {
          text: msg.action.text, copyNow: (rect) => copyOf(live, rect),
        });
        if (outcome.warning !== undefined) {
          conn.sendBinary(encodeServerMessage({ kind: 'notice', message: outcome.warning }));
        }
        repaint?.();
        return;
      }
      if (msg.action.kind === 'transferForm') return;
      applyAction(session, msg.action);
      // REPAINT UNCONDITIONALLY, exactly as Electron's main does (`gui/src/main.ts:365-366`).
      // A LOCAL action emits NO session event: `emit('screen')` fires for host data and for a
      // replay, but tab, the arrow keys, Home and an ordinary typed character only move the cursor
      // or write into the buffer. Relying on the event listeners alone therefore leaves a browser
      // showing nothing at all until the host next speaks -- measured, as a 5-second timeout in the
      // integration test's `tab` case, which is the only reason this was not shipped.
      repaint?.();
    });
    conn.onClose(() => {
      // BEFORE `detach`, so the grace window never holds a session with listeners pointing at a
      // socket that has gone. `stopListening` is undefined for a socket that closed before `hello`.
      stopListening?.();
      // AND THE TRANSFER'S OWN LISTENERS WITH THEM, which `stopListening` does NOT cover: the
      // three above are this file's, while `startTransfer` registers three more of its own plus
      // two timers (`transferRun.ts:441-455`), and only its `cancel` takes those off. Without
      // this, a drop mid-transfer leaves a run reporting into a socket that is gone and up to ten
      // minutes later `totalTimer` fires into it -- on a session the next client will reattach to.
      // `discard` also tells the HOST, which is the difference between aborting and abandoning.
      transfer.discard();
      if (id !== undefined) registry.detach(id);
    });
  });

  return { server, registry };
}

/** Entry point. Kept separate from `buildServer` so tests can bind an ephemeral port. */
export function run(argv: readonly string[]): void {
  const infoExit = answerInfoFlag(argv, 'web', USAGE, (s) => { process.stdout.write(s); });
  if (infoExit !== undefined) process.exit(infoExit);
  let args;
  let built;
  // `buildServer` IS INSIDE THE TRY, not after it. It resolves the TLS flags, and a contradiction
  // there is a usage error like any other -- reported by name and exiting 2, rather than surfacing as
  // an uncaught exception with a stack trace over a message that already says what to fix.
  try {
    args = parseWebArgs(argv);
    const modelNote = monoModelNotice(args.model);
    if (modelNote !== undefined) process.stderr.write(`${modelNote}\n`);
    built = buildServer(args);
  } catch (err) {
    process.stderr.write(`${err instanceof UsageError ? err.message : String(err)}\n`);
    process.exit(2);
  }
  const { server } = built;
  server.listen(args.listen, args.bind, () => {
    const scheme = args.tls !== undefined ? 'https' : 'http';
    const shown = args.bind === '0.0.0.0' ? 'YOUR-HOST' : args.bind;
    // THE PORT COMES FROM THE SOCKET, NOT FROM `args.listen`. With `--listen 0` -- which this
    // package's own args parser goes out of its way to accept, because 0 means "let the kernel
    // choose" -- echoing the argument prints `http://127.0.0.1:0/`, a URL that cannot be opened.
    // Measured on the first run of the gateway as a program.
    const bound = (server.address() as { port: number } | null)?.port ?? args.listen;
    process.stdout.write(`serving ${args.host}:${args.port} at ${scheme}://${shown}:${bound}/`
      + (args.auth ? `?t=${args.token}\n` : '\n'));
    /**
     * THE WARNINGS FIRE ON THE COMBINATION, NOT ON THE FLAG.
     *
     * Auth is off by DEFAULT now, so warning about `--auth off` alone would print on every single
     * run — and a warning that appears every time is read as decoration and then not read at all,
     * which would cost more than it buys on the one run that matters. What is actually dangerous is
     * being reachable from the network WITHOUT a token, so that pair is what speaks up.
     *
     * `loopback` is a prefix test rather than a `=== '127.0.0.1'` comparison: `127.0.0.53` and
     * `::1` are equally unreachable from elsewhere, and the old exact test would have called them
     * exposed and cried wolf.
     */
    const loopback = args.bind.startsWith('127.') || args.bind === '::1' || args.bind === 'localhost';
    if (!args.auth && !loopback) {
      process.stderr.write(`WARNING: bound to ${args.bind} with --auth off. Anything that can reach `
        + `this port can type at ${args.host}:${args.port}, with no token required. `
        + 'Use --auth on.\n');
    }
    if (args.tls === undefined && !loopback) {
      process.stderr.write('WARNING: no --tls-cert and not bound to loopback. Keystrokes, '
        + 'including passwords, cross the network in the clear.\n');
    }
  });
}

// The same `isMain` guard the TUI uses (`tui/src/main.ts`), so this file is both the module the
// tests import and the program `node packages/web/dist/main.js` (or, installed, `tn3270-web`)
// runs. It replaced `import.meta.url === \`file://${process.argv[1]}\`` here too (packaging
// milestone, 2026-11-05): that comparison is false through npm's installed symlink, so the
// gateway would exit 0 having done nothing with no way to start it at all, and
// `browser-keys.mjs` would have nothing to spawn. `isMain` compares real paths instead.
if (isMain(import.meta.url)) {
  run(process.argv.slice(2));
}
