import {
  AID, FA, MODEL_2, TERMINAL_TYPE,
  EBCDIC_AMPERSAND, EBCDIC_GREATER, EBCDIC_QUESTION, EBCDIC_SPACE, Tn3270eDataType, Tn3270eFunc, Tn3270eResponseFlag,
  Tn3270eSense, VALID_AIDS, pfAID, paAID,
} from './constants.js';
import { Screen, type ScreenSnapshot } from './screen.js';
import { Keyboard } from './keyboard.js';
import { OERR_CLEARS, type KeyAction, type RunResult } from './keyAction.js';
import { Oia, KeyboardState } from './oia.js';
import { Trace, parseTrace } from './trace.js';
import { TelnetLayer, type TelnetLayerOptions } from './telnet.js';
import { DeviceName } from './devname.js';
import {
  initialState, negotiate, encodeHeader, decodeHeader, carriesDatastream,
  TN3270E_HEADER_BYTES, type Tn3270eState, type Tn3270eHeader,
} from './tn3270e.js';
import { parseRecord, ParseError, describeRecord } from './stream/parse.js';
import { execute, ExecuteError } from './stream/execute.js';
import { buildReadModified, buildReadBuffer } from './inbound.js';
import { buildReply, DEFAULT_CAPABILITIES, withCharacterSets, withDdm, type QueryRequest } from './queryreply.js';
import { DftTransfer } from './ft/dft.js';
import { AddressError } from './address.js';
import { DEFAULT_CODE_PAGE, type CodePage } from './codepage.js';
import { isColorModel } from './termtype.js';
import { parseBind, parseUnbind, acceptBindDims, NO_BIND_TIMEOUT_MS } from './bind.js';
import { resolveGeometry, type GeometrySetting, type ResolvedGeometry, type Size } from './geometry.js';

/**
 * A single TN3270 session: socket, telnet layer, screen, keyboard.
 *
 * No module-level state anywhere in this file — construct as many as you like.
 * That is what makes multi-session tabs a UI change rather than a core rewrite.
 */

/** The transport, injected so tests and Replay() need no real socket. */

/** How long after a 3270 write the typeahead queue waits to drain; see `Session.drainTimer`. */
export const TYPEAHEAD_DRAIN_MS = 50;

export interface Connection {
  write(bytes: Uint8Array): void;
  close(): void;
  onData: ((bytes: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((err: Error) => void) | undefined;
}

export interface SessionOptions {
  /**
   * Opens the transport. `signal` aborts when `disconnect()` cancels this attempt (15b C, spec
   * 2026-11-30-connect-from-running-window): a factory should then give up and reject. One that
   * ignores it still works -- `connectNow` closes whatever it resolves with and rejects anyway.
   */
  connect: (host: string, port: number, signal?: AbortSignal) => Connection | Promise<Connection>;
  /** The DEFAULT (Erase/Write) screen size. Always 24x80 on a real model. */
  rows?: number;
  cols?: number;
  /**
   * The ALTERNATE (Erase/Write Alternate) size, from the model number. Defaults
   * to the default size, which is a model 2.
   */
  alternateRows?: number;
  alternateCols?: number;
  codePage?: CodePage;
  /** x3270's `-mono`: every model is a mono 3278 (advertised and drawn). */
  mono?: boolean;
  /** Telnet TERMINAL-TYPE to advertise. Defaults to IBM-3278-2-E. */
  terminalType?: string;
  /** Offer TN3270E. Defaults to true; `-tn3270e off` and the N: prefix clear it. */
  tn3270e?: boolean;
  /** LU names to request via CONNECT, tried in order as REJECTs come back. */
  lus?: readonly string[];
  /**
   * Range-check a BIND's geometry against the model before applying it. Defaults to
   * true, matching x3270's `bind_limit` resource (Common/glue.c:458) and its polarity:
   * the flag that turns it OFF, not on. `-bind-limit off` (Task 11) will drive this
   * directly; this task defaults it and wires the check.
   */
  bindLimit?: boolean;
  /**
   * Request the BIND-IMAGE function. Defaults to true; `-bind-image off` clears it.
   *
   * Off means the gate never closes, because the gate is conditional on the host
   * having AGREED the function.
   */
  bindImage?: boolean;
  /**
   * Advertise Query Reply (DDM), QCODE 0x95, which is what lets a host choose DFT
   * file transfer instead of CUT. **Defaults to TRUE as of 2026-09-29**; `-ddm off`
   * clears it.
   *
   * ## THE FLIP, AND WHY IT WAITED
   *
   * This is the one capability here that is not simply "do we honor it": the client
   * does not select a transfer protocol, it declares a capability and the HOST picks.
   * So the flag changes which protocol live hosts speak. It shipped DEFAULT OFF on
   * 2026-09-24 precisely because DFT did not work yet — turning it on made a host
   * offer a protocol we could not parse, and every transfer witness this project had
   * was gathered over CUT.
   *
   * **The user's plan then was: ship it off, measure which hosts offer DFT, then flip.
   * DFT now works and is live-verified** (11 DFT frames against MVS 3.8j TK5 at 43x80,
   * 249 bytes byte-identical both directions, `docs/live-testing.md`), so the flip is
   * their call of 2026-09-29.
   *
   * **WHAT TURNING IT ON MEANS, stated plainly because it is a real trade:** a host
   * that speaks DFT will now choose DFT, so the CUT path gets less live exercise than
   * it did. CUT is still fully implemented, still the only option at 24x80 against a
   * CUT-only host, and `-ddm off` still restores exactly the old behavior — which is
   * how every pre-2026-09-29 CUT measurement can be reproduced.
   *
   * See docs/superpowers/specs/2026-09-24-dft-file-transfer-design.md.
   */
  ddm?: boolean;
  /**
   * Inbound/outbound DDM byte limit advertised in the DDM Query Reply, clamped to
   * 256..32767. Only read when `ddm` is on. Defaults to 16384.
   */
  dftBufferSize?: number;
  /**
   * Device-name template for NEW-ENVIRON's DEVNAME uservar. Absent means we refuse
   * telnet option 39 entirely.
   *
   * Trailing `=` characters become a counter: `foo===` yields foo001, foo002, ... See
   * devname.ts for why a host wants a fresh name per request.
   */
  devname?: string;
  /**
   * Value for NEW-ENVIRON's USER var. Defaults to $USER, then $USERNAME, then UNKNOWN,
   * matching x3270 (telnet_new_environ.c:221-228).
   *
   * THIS PUTS THE LOCAL ACCOUNT NAME ON THE WIRE to any host that asks for it. x3270
   * does the same unconditionally. Documented in the README rather than left for someone
   * to discover in a trace.
   */
  user?: string;
  /**
   * The model and oversize, as one setting resolved at EVERY connect -- GEOMETRY MODE.
   *
   * Absent means legacy mode: `terminalType`, `rows`/`cols` and `alternateRows`/`alternateCols`
   * fix the session's geometry at construction, exactly as before this option existed. Given,
   * it replaces all of them, and the constructor refuses it alongside any of them: two sources
   * for one terminal type would leave a reader of the call site unable to tell which one the
   * host saw. See `Session.setGeometry`, and the spec,
   * docs/superpowers/specs/2026-11-04-oversize-and-model-switching-design.md.
   */
  geometry?: GeometrySetting;
  /**
   * Measure the window for `oversize: { kind: 'auto' }`, called once per connect and never at
   * construction (see the spec's "Why auto is measured at connect, and only then").
   *
   * A SESSION option rather than a field of `geometry`, and kept for the session's lifetime:
   * `setGeometry` REPLACES the setting wholesale, and a function riding inside it would be
   * dropped by the first replacement that did not happen to repeat it -- the reason
   * `GeometrySetting` is plain data (geometry.ts).
   */
  measure?: () => Size | undefined;
}

/**
 * A connect attempt ended by `disconnect()` before its transport was up (15b C). Thrown by
 * `connect()` and `reconnect()`, and by frontend's `tcpConnect` when its signal aborts, so a front
 * end can tell a cancel the operator asked for from a failure.
 */
export class ConnectCanceledError extends Error {
  readonly code = 'CONNECT_CANCELED';
  constructor() {
    super('connection attempt canceled');
    this.name = 'ConnectCanceledError';
  }
}

/**
 * Settings that belong to ONE connection rather than to the session.
 *
 * In s3270 these are properties of a HOST — they are written in the host argument
 * (`N:`, `LUname@`), and `Connect()` can name a different host every time. Passing
 * them to the constructor alone would make them properties of the process, so a CLI
 * script that connects to a plain host and then to a TN3270E one could only be right
 * about one of them. Each field falls back to the `SessionOptions` value.
 *
 * Lives on the connection, and so is discarded with it: see `handleClose`.
 */
export interface ConnectOptions {
  /** Offer TN3270E on this connection. The `N:` host prefix passes `false`. */
  tn3270e?: boolean;
  /** LU names to request on this connection, tried in order as REJECTs come back. */
  lus?: readonly string[];
}

/**
 * `transferEnd` fires when a DFT transfer finishes, however it finished — success,
 * the host's own error message, a cancellation, or a malformed frame. A front end
 * uses it to close a progress display without polling.
 *
 * `transferProgress` fires once per DFT data frame accepted, and it exists because a DFT
 * transfer is otherwise COMPLETELY SILENT between its start and its end. That silence was a
 * live bug, not a cosmetic gap: `transferRun.ts` re-arms its 30-second per-frame deadline only
 * from the CUT path, so nothing re-armed it during a DFT transfer and **any DFT transfer taking
 * longer than 30 seconds was killed by a timer meant to detect a stalled CUT host.** Measured
 * 2026-10-02 against MVS/TSO: a 249-byte file finished well inside the window and a 200 KB one
 * died with `stalled: no CUT frame from the host within 30s, 0 bytes` — a message that was
 * doubly misleading, since the host was neither stalled nor speaking CUT.
 *
 * It also gives DFT the progress display it never had, which is the same fact seen from the
 * operator's side.
 *
 * `geometry` fires on every connect in geometry mode (`SessionOptions.geometry`), once the
 * setting has been resolved and the screen resized, and BEFORE the socket is opened -- so a
 * front end can print `lastGeometryNotice` (an `auto` that fell back to the model) before
 * anything the host sends. Never in legacy mode, where nothing is resolved.
 *
 * `connecting` fires on EVERY attempt, geometry mode or not (15b C), at the moment `connect()` (or
 * `reconnect()`) COMMITS ITS TARGET -- after the geometry is resolved and applied, before the socket
 * is opened -- with `isConnecting()` already true. Not before: an attempt refused earlier (a
 * geometry `resolveGeometry` throws on) has no target and emits only `connectSettled`. A front end
 * enables a Disconnect (cancel) control on it, and learns which attempt `reconnect()` will replay.
 *
 * `connectSettled` fires once when the last connection attempt in flight ENDS, succeeded or
 * failed, with `isConnecting()` already false -- the counterpart of 'geometry' for a front end
 * that disables controls while an attempt is in flight. A failed attempt emits nothing else.
 *
 * Not exported from `index.ts` and referenced only by `on`/`off`/`listenerCount`/
 * `emit`, so widening it has no blast radius (checked 2026-09-25, re-checked 2026-10-02).
 */
export type SessionEvent =
  | 'screen' | 'connect' | 'connecting' | 'disconnect' | 'alarm' | 'transferEnd' | 'transferProgress'
  | 'geometry' | 'connectSettled'
  /** `connectionInfo()` changed, other than its counters: connect, TN3270E up or down, disconnect. */
  | 'connection';

/**
 * What a light-pen selection did (`Session.lightpenSelect`). Never carries screen text, so a
 * front end can trace or report it without leaking what was on the screen. `toggled.designator`
 * is the NEW character, the one the cell holds after the selection.
 */
export type LightpenOutcome =
  | { kind: 'sent'; aid: 'select' | 'enter' }
  | { kind: 'toggled'; designator: '>' | '?' }
  | { kind: 'bell'; reason: 'not selectable' | 'bad designator' }
  | { kind: 'refused'; reason: 'not connected' | 'not in 3270 mode' | 'keyboard locked' };

/** `Session.cut`'s answer: how many cells were blanked, or why nothing was. */
export type CutOutcome =
  | { kind: 'cut'; blanked: number }
  | { kind: 'refused'; reason: 'not connected' | 'keyboard locked' };

/** Program check codes. x3270 shows a number after "X PROG". */
const PROG_INVALID_COMMAND = 754;
const PROG_INVALID_ADDRESS = 755;

/**
 * What the About window and the window title show (`Session.connectionInfo()`). TLS is NOT here:
 * the connection is opened by the front end's `connect` (frontend's `tcpConnect`), so only the
 * front end knows it. Counters reset on each connect and keep their last values after a
 * disconnect, so a status display can still show what the last connection did.
 */
export interface ConnectionInfo {
  readonly connected: boolean;
  readonly host: string | undefined;
  readonly port: number | undefined;
  /** The LU a TN3270E host connected us to, when it named one. */
  readonly lu: string | undefined;
  /** TN3270E negotiated on this connection (not merely offered). */
  readonly tn3270e: boolean;
  readonly terminalType: string | undefined;
  readonly since: Date | undefined;
  readonly bytesIn: number;
  readonly bytesOut: number;
  /** Host records applied since this connection began. */
  readonly recordsIn: number;
}

export class Session {
  readonly screen: Screen;
  readonly keyboard: Keyboard;
  readonly oia = new Oia();
  readonly trace = new Trace();

  private readonly opts: SessionOptions;
  /** The session's code page: the screen's, the keyboard's and the host's. `setCodePage` replaces it. */
  private codePage: CodePage;
  private conn: Connection | undefined;
  private telnet: TelnetLayer | undefined;
  private error: string | undefined;
  private readonly listeners = new Map<SessionEvent, Set<() => void>>();
  /** `onScreenLost`'s listeners. Their own set: `SessionEvent` listeners take no arguments. */
  private readonly lostListeners = new Set<(snap: ScreenSnapshot) => void>();
  /**
   * The DFT transfer in flight, if any. `undefined` means a `SF_TRANSFER_DATA`
   * frame is unexpected — which x3270 also treats as a no-op rather than an
   * error, tracing "(no transfer in progress)" (`ft_dft.c:97-100`).
   */
  private dft: DftTransfer | undefined;
  /**
   * The in-flight transfer's DFT buffer size, for the DDM Query Reply to advertise.
   *
   * ## WHY THIS IS NOT JUST `opts.dftBufferSize`
   *
   * THE SIZE WE ADVERTISE AND THE SIZE WE CHUNK BY MUST BE ONE NUMBER, which
   * `DftOptions.bufferSize` has always said and nothing enforced. Before this field
   * existed the two could differ and did: with `dftBufferSize: 512` the Query Reply
   * advertised 512 while the engine every driver builds chunked by the 16384 default
   * — a 32x overrun of the frame size we had promised the host. Task 11 measured the
   * host READING that advertisement and quoting it back in its `Open` (recordSize =
   * advertised − 17), so the number is not decorative.
   *
   * x3270 has the same single source of truth and reads it the same way: `do_qr_ddm`
   * takes `ftc->dft_buffersize` from the in-flight transfer and falls back to the
   * resource default only when none is running (`sf.c:890-897`).
   *
   * ## A DELIBERATE DIVERGENCE: WE CLEAR IT, x3270 DOES NOT
   *
   * x3270 never clears `ftc` — the only assignment in `ft.c` is `:807` — so after any
   * transfer its Query Reply keeps quoting that transfer's size forever. Cleared here
   * at all four sites that clear `dft`, so a host querying between transfers gets the
   * session default back. Fifth instance in this file of "one path sets state and
   * another must clear it"; see `handleClose`.
   */
  private dftBuffer: number | undefined;
  /**
   * Host records applied since connect. Monotonic; never reset.
   *
   * Exposed so a caller can wait for the stream to QUIESCE rather than for a
   * particular screen predicate. tnz uses exactly this technique — it polls the
   * session's byte count and proceeds once it stops changing, with a WAITSLEEP
   * interval (ati.py:1965-1976) — and it is the robust answer when a host sends
   * one logical screen as several records, which VM/370 does.
   */
  private records = 0;
  /** TN3270E negotiation state. Undefined until the host offers option 40. */
  private e: Tn3270eState | undefined;
  /** Outbound SEQ-NUMBER. Only advances when RESPONSES was agreed (§8.1.4). */
  private eSeq = 0;
  /**
   * True once a BIND has been received on a session that granted BIND-IMAGE.
   *
   * Mirrors x3270's `tn3270e_bound` (Common/telnet.c:182), which the gate below reads
   * at telnet.c:2681-2682 and BIND/UNBIND set and clear at :2742 and :2752. Meaningless
   * -- and never consulted -- on a session that never granted the function: see
   * `bindImageGranted()`.
   *
   * Cleared in `forgetTn3270e()`, alongside `pendingBindRecord`: see that method's
   * comment for why a negotiation ending is the one place both belong, and for the
   * enumeration of every path that reaches it.
   */
  private bound = false;
  /**
   * The most recent 3270-DATA record withheld by the BIND gate (`handleRecord`).
   *
   * ONLY THE MOST RECENT, DELIBERATELY NOT A QUEUE: a host that painted twice before
   * binding has overwritten its own first screen, so keeping the first would show the
   * operator a screen the host itself has abandoned, and an unbounded queue is a
   * memory hole a remote party controls -- it decides how many records precede its
   * own BIND. `wants` is the decoded header, kept alongside the header-stripped body
   * because they are exactly `executeRecord`'s two parameters: the timeout path
   * (Task 9) calls `executeRecord(pendingBindRecord.body, pendingBindRecord.wants)`,
   * so a host that asked for ALWAYS-RESPONSE on the withheld record still gets one.
   *
   * Cleared in `forgetTn3270e()`; see `bound`'s comment.
   */
  private pendingBindRecord: { wants: Tn3270eHeader; body: Uint8Array } | undefined;
  /**
   * The no-BIND deadline: gives up waiting for a BIND after NO_BIND_TIMEOUT_MS
   * (bind.ts) and executes `pendingBindRecord` anyway. Armed by `armNoBindTimer()`
   * when the gate first withholds a record; see that method for why it is not
   * re-armed per record and why it is not `.unref()`'d.
   */
  private noBindTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Whether a BIND's geometry is range-checked against the model before being applied.
   * x3270's `bind_limit` (Common/glue.c:458, default true) -- see `SessionOptions.bindLimit`.
   */
  private readonly bindLimit: boolean;
  /**
   * THE MODEL'S ALTERNATE GEOMETRY, CAPTURED AT CONSTRUCTION -- NOT READ FROM
   * `this.screen.alternateSize`.
   *
   * `screen.alternateSize` is mutable now that a BIND can rewrite it (`Screen.setSizes`),
   * so by the time an UNBIND arrives it may hold whatever the MOST RECENT BIND asked for,
   * not the model the session was built with. x3270 keeps the same distinction: `altROWS`/
   * `altCOLS` are the LIVE, mutable values `process_bind` overwrites (telnet.c:2554-2555),
   * while UNBIND's revert (telnet.c:2760-2761) assigns them back from `maxROWS`/`maxCOLS` --
   * the model's fixed maximum, set once at `-model` parse time and never touched by BIND.
   * This field is that same fixed point on our side. Deriving it from the screen instead
   * would revert an UNBIND to the PREVIOUS BIND's geometry rather than the model's -- wrong,
   * and it looks completely correct while doing so. See the mutation test in
   * tn3270e-session.test.ts pinning exactly this.
   *
   * IN GEOMETRY MODE (`SessionOptions.geometry`) IT IS THE RESOLVED ALTERNATE FOR THE CURRENT
   * CONNECTION, written by `applyGeometry()` early in every `connect()` -- hence no longer
   * `readonly`. Still the fixed point the paragraph above describes, just fixed per connection
   * rather than per session: no BIND writes it, only a connect. This mirrors x3270 making an
   * oversize the model's maximum (`ctlr.c:334`, `ov_cols = maxCOLS = ovc`), so BIND's limit
   * (`acceptBindDims(dims, model)` in `handleBind`), BIND's screen-size byte 0x03 (`'caller'`)
   * and UNBIND's revert all read the oversize from here with no change of their own.
   */
  private modelAlternate: { readonly rows: number; readonly cols: number };
  /**
   * The model and oversize to resolve at the next connect, or `undefined` for LEGACY MODE, in
   * which the constructor's `terminalType`/alternate options are fixed for the session's
   * lifetime and nothing below is resolved. See `SessionOptions.geometry`.
   *
   * A property of the session's configuration, like `target`, so `handleClose` leaves it alone.
   */
  private setting: GeometrySetting | undefined;
  /**
   * The terminal type this CONNECTION advertises, resolved from `setting` at connect; read
   * instead of `opts.terminalType` by the TelnetLayer build and by TN3270E's DEVICE-TYPE
   * REQUEST, so the two can never disagree. `undefined` in legacy mode, where both fall back to
   * `opts.terminalType` exactly as before.
   */
  private ttype: string | undefined;
  /** See `lastGeometryNotice`. */
  private geometryNotice: string | undefined;
  /** See `resolvedGeometry`. */
  private resolved: ResolvedGeometry | undefined;
  /** This connection's overrides. Empty between connections. See ConnectOptions. */
  private per: ConnectOptions = {};
  /**
   * The last target `connect()` was ASKED for, kept so `reconnect()` can replay it.
   *
   * ## IT SURVIVES `handleClose()`, AND THAT IS NOT A VIOLATION OF ITS RULE
   *
   * `handleClose` discards everything that belongs to the connection — the telnet layer, the
   * TN3270E state, `per` — because a second connection must not inherit the first one's
   * negotiation. This field is the one thing here that is NOT a property of the connection: it
   * is a property of the session's CONFIGURATION, the answer to "which host is this session
   * for", and it is read only when there is no connection at all. Clearing it on close would
   * make `reconnect()` unreachable by construction, since the only time anyone wants to
   * reconnect is after a close.
   *
   * `per` is copied in rather than aliased, and stored HERE as well as in `this.per`, precisely
   * because the two have different lifetimes: `this.per` dies with the connection (see
   * `ConnectOptions`), while the remembered copy is part of the target. `N:` and `LU@` are
   * written in the HOST argument, so "the host we were told to talk to" includes them —
   * replaying the host and port without them would silently reconnect with TN3270E back on to a
   * host the operator spelled `N:`.
   *
   * NOT the resolved socket, and NOT a TLS decision: see `reconnect()` for why that matters.
   */
  private target: { host: string; port: number; per: ConnectOptions } | undefined;
  /** `connectionInfo()`'s counters and start time; reset in `connect()`. */
  private bytesIn = 0;
  private bytesOut = 0;
  private recordsAtConnect = 0;
  private since: Date | undefined;
  private tn3270eUp = false;
  /**
   * A `reconnect()` between its call and its socket. See that method: this is the half of
   * x3270's `PCONNECTED` that `isConnected()` does not cover, and it is what stops two quick
   * presses of the reconnect key opening two sockets.
   */
  private reconnecting = false;
  /**
   * How many `connect()` calls are between their start and their end -- the FIRST connect's
   * equivalent of `reconnecting`, which covers only `reconnect()`. A COUNT and not a flag, because
   * two overlapping `connect()` calls are legal and the first to finish must not clear the
   * second's.
   *
   * WHY `setGeometry` NEEDS IT: `connect()` resolves the setting BEFORE its first await, so a
   * change accepted while the socket or TLS handshake is still in flight would never reach the
   * host -- and a front end would show it as the current geometry all the same.
   */
  private connecting = 0;
  /**
   * The attempt in flight's abort, between `connectNow`'s dial and its answer; `disconnect()`
   * fires it (15b C). x3270's Disconnect is enabled whenever PCONNECTED, resolving and pending
   * included (`x3270/menubar.c:650`), so it can end an attempt; before this, ours could not.
   */
  private attemptAbort: AbortController | undefined;
  /**
   * THE PENDING AID: which key the operator last pressed, for the host to learn about on
   * its own schedule rather than ours.
   *
   * This is x3270's `aid` global (declared `include/kybd.h:51`, defined `Common/kybd.c:111`
   * as `AID_NO`). It exists because **a Read Modified is not always a reply.** The operator
   * path and the host path are separate: `key_AID` transmits immediately AND records the
   * byte (`kybd.c:922-923`), and a *later* host-initiated read reports the same byte again
   * (`ctlr.c:641` Read Modified, `:647` Read Modified All, `:635` Read Buffer — all three
   * pass this one variable). A host polling with Read Modified is how an application gets
   * responsiveness without waiting for the terminal to volunteer anything.
   *
   * 0x60 (`AID.NONE`, x3270's `AID_NO`) means "no key generated this read", which is a real
   * value on the wire and not a sentinel for "unset".
   *
   * WHY IT IS NOT MERELY COSMETIC: `buildReadModified`'s short-read branch is reachable
   * only through it. Press Clear, and a host that reads before writing must get the AID
   * byte ALONE — no cursor address, no field data. With this hardcoded to 0x60 that branch
   * was dead code on the host path, and we would have answered with a full screen scrape
   * under the wrong AID.
   *
   * Cleared in four places, mirroring x3270 one for one. Three are host actions and live in
   * `executeRecord`; the fourth is `handleClose`, which is this codebase's equivalent of the
   * connection-scoped part of `restore_keyboard` (`ctlr.c:593`) — and it is there for the
   * reason recorded twice already in this file: one teardown path clearing state while
   * another does not is a bug shape this project has paid for with both `e` and `dft`.
   */
  private pendingAid: number = AID.NONE;

  /**
   * x3270's `ta_head`/`ta_tail` (Common/kybd.c:270): operator actions parked while the
   * keyboard is host-locked (`Session.run`), run oldest-first by `drainTypeahead` once the
   * lock lifts.
   *
   * A property of the CONNECTION, not the session: a reconnect must not replay a queue
   * built for the host that just went away. Emptied in `handleClose`, alongside
   * `oia.typeahead` -- x3270's `flush_ta`, called from `kybd_connect` (kybd.c:591).
   */
  private readonly typeahead: KeyAction[] = [];

  /**
   * THE TYPEAHEAD DRAIN RUNS `TYPEAHEAD_DRAIN_MS` AFTER A 3270 WRITE, not at the end of the
   * write as x3270's `ps_process` does (Common/ctlr.c:2188, :2652-2655). TSO's logon sends a
   * restoring Erase/Write and then a Read Partition Query, as two records that arrive in
   * separate network reads within the same millisecond; draining at once put a queued AID ahead
   * of our Query Reply, and TSO read it in the reply's place (`IKTXLOG TGET RC=X'18'`,
   * docs/live-testing.md, *The keyboard semantics, from the GUI against VM/370 — 2026-11-19*).
   * The delay lets the Query be answered first; its enter-inhibit then holds the queue until the
   * host's next write. Only the drain waits: the keyboard itself unlocks at once. This is
   * x3270's own `unlockDelay` idea (350 ms, off by default, Common/glue.c:476-477) applied to
   * the queue alone -- a deliberate divergence, the user's decision of 2026-11-19. One timer at
   * a time: a later write inside the window does not push it back.
   */
  private drainTimer: ReturnType<typeof setTimeout> | undefined;

  private scheduleDrain(): void {
    // Nothing queued, no timer: an idle session arms nothing after every host write.
    if (this.drainTimer !== undefined || this.typeahead.length === 0) return;
    const conn = this.conn;
    this.drainTimer = setTimeout(() => {
      this.drainTimer = undefined;
      if (this.conn === conn) this.drainTypeahead();
    }, TYPEAHEAD_DRAIN_MS);
  }
  /**
   * Set by a transfer driver (Task 10) for the whole of a DFT or CUT transfer in progress --
   * x3270's `KL_FT`. While true, `run` drops a locked-keyboard action with the alarm instead
   * of queuing it, so an operator keystroke made during a transfer does not land, unannounced,
   * on the host's post-transfer READY screen. Cleared by the transfer driver and, as a
   * backstop, by `handleClose`, so a dropped connection can never leave it stuck on.
   */
  transferring = false;

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.codePage = opts.codePage ?? DEFAULT_CODE_PAGE;
    this.bindLimit = opts.bindLimit ?? true;
    if (opts.geometry !== undefined) {
      // ONE SOURCE OF GEOMETRY, refused rather than merged: with both, a reader of the call
      // site could not tell which terminal type the host saw.
      const legacy = (['terminalType', 'rows', 'cols', 'alternateRows', 'alternateCols'] as const)
        .filter((k) => opts[k] !== undefined);
      if (legacy.length > 0) {
        throw new Error(`geometry replaces ${legacy.join(', ')}: give one or the other, not both`);
      }
      // Validated as `setGeometry` validates, so a setting that every connect would refuse --
      // a fixed oversize below the model, `-oversize` on a non-`-E` model -- is refused here,
      // to whoever built the session, and not at the first connect.
      this.validateGeometry(opts.geometry);
      this.setting = opts.mono === true ? { ...opts.geometry, mono: true } : opts.geometry;
      // THE MODEL'S GEOMETRY, NOT THE OVERSIZE'S: `auto` must not be measured here (the GUI's
      // font atlas, which its measure reads, does not exist yet -- see the spec's "Why auto is
      // measured at connect, and only then"), so the oversize is dropped for this one call and
      // the real resolve waits for `connect()`. A fixed oversize therefore also starts at the
      // model's sizes, which is harmless: nothing is on the screen before a connect.
      const g = resolveGeometry({ ...this.setting, oversize: { kind: 'none' } });
      this.screen = new Screen({
        rows: g.default.rows,
        cols: g.default.cols,
        alternateRows: g.alternate.rows,
        alternateCols: g.alternate.cols,
        codePage: this.codePage,
      });
      this.modelAlternate = g.alternate;
      this.ttype = g.terminalType;
    } else {
      this.screen = new Screen({
        rows: opts.rows ?? MODEL_2.rows,
        cols: opts.cols ?? MODEL_2.cols,
        ...(opts.alternateRows !== undefined ? { alternateRows: opts.alternateRows } : {}),
        ...(opts.alternateCols !== undefined ? { alternateCols: opts.alternateCols } : {}),
        codePage: this.codePage,
      });
      // Captured from OPTIONS, not from `this.screen.alternateSize` -- see the field's own
      // comment for why reading it back off the screen would be the trap.
      this.modelAlternate = {
        rows: opts.alternateRows ?? opts.rows ?? MODEL_2.rows,
        cols: opts.alternateCols ?? opts.cols ?? MODEL_2.cols,
      };
    }
    this.keyboard = new Keyboard(this.screen, this.oia, this.codePage);
    this.screen.mode3279 = this.colorMode();

    // The screen is built once, above, and never replaced, so the hook is installed once.
    // `Screen.onLoss`'s contract is "must not throw" -- a throw here would propagate out of
    // `setChar`/`setFieldAttribute`/`clear` mid-mutation and leave a host write half-applied
    // (see that field's own doc comment) -- so each listener is called in its own try/catch:
    // one bad listener loses only itself, not the write, and not the other listeners.
    this.screen.onLoss = () => {
      if (this.lostListeners.size === 0) return;
      const snap = this.screen.snapshot();
      for (const fn of [...this.lostListeners]) {
        try {
          fn(snap);
        } catch (err) {
          this.trace.note(`onScreenLost listener threw: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    };
  }

  /**
   * Change the host code page now, connected or not (x3270's Options -> Code Page). The screen
   * re-reads its bytes, typing encodes through the new page, and the next Query reply carries its
   * CGCSGID. NEW-ENVIRON is not re-sent, and a host that asks again on this same connection still
   * hears the OLD page: x3270's own CODEPAGE/CHARSET/KBDTYPE come from `environ_init()`, computed
   * once at connect time (`Common/telnet.c:688`) and never recomputed for a later SEND, and
   * `buildEnviron()` here keeps the values from that same connect-time moment the same way. Only
   * the NEXT connect or reconnect reports the new page over NEW-ENVIRON.
   */
  setCodePage(page: CodePage): void {
    this.codePage = page;
    this.screen.setCodePage(page);
    this.keyboard.setCodePage(page);
    this.emit('screen');
  }

  /** The page in use now: the constructor's, then each `setCodePage`'s. Front ends read it back for About and the menu. */
  currentCodePage(): CodePage { return this.codePage; }

  /** The setting the next connect will resolve, or `undefined` in legacy mode. */
  get geometrySetting(): GeometrySetting | undefined { return this.setting; }

  /**
   * The last connect's operator notice -- an `auto` that fell back to the model -- or
   * `undefined` when that connect had none (or in legacy mode, or before any connect). Every
   * front end prints it on stderr, though not necessarily on the `geometry` event itself -- the
   * TUI holds a reconnect's until it has left the alternate screen; see the spec's "Data flow on
   * a connect" for why none can hold it on screen.
   */
  get lastGeometryNotice(): string | undefined { return this.geometryNotice; }

  /**
   * What the last connect RESOLVED -- terminal type and both sizes -- or `undefined` in legacy
   * mode or before any connect. Not `screen.alternateSize`, which a BIND rewrites mid-session:
   * this is what the host was told, so a front end can compare a fresh `resolveGeometry` against
   * it to say whether a reconnect would change anything.
   */
  get resolvedGeometry(): ResolvedGeometry | undefined { return this.resolved; }

  /**
   * Replace the model and oversize, to take effect at the NEXT connect.
   *
   * REFUSED WHILE CONNECTED, and while a `reconnect()` is between its call and its socket
   * (`reconnecting` is the half of x3270's `PCONNECTED` that `conn` does not cover -- see that
   * field). The terminal type has already gone out in telnet negotiation and no 3270 message
   * lets a terminal announce a new size, so a mid-session change could only be a lie to the
   * host. x3270 refuses the same way; it can also queue the change for the disconnect
   * (`XN_DEFER`), which this deliberately does not: a pending change the operator cannot see
   * is a surprise.
   *
   * VALIDATED NOW, by `validateGeometry`, so a bad setting is refused to the operator who
   * typed it rather than at some later connect.
   *
   * Does not touch the screen; `connect()` does that.
   */
  setGeometry(next: GeometrySetting): void {
    if (this.setting === undefined) {
      throw new Error('setGeometry needs a session built with the geometry option; '
        + 'this one fixed its terminal type at construction');
    }
    if (this.conn !== undefined) {
      throw new Error('disconnect first; model and oversize apply at the next connect');
    }
    // NOT `disconnect first` here: there is no connection to disconnect yet, and the one being
    // made has already resolved the setting it will advertise. See `connecting`.
    if (this.reconnecting || this.connecting > 0) {
      throw new Error('wait for the connection attempt to finish; '
        + 'model and oversize apply at the next connect');
    }
    this.validateGeometry(next);
    this.setting = this.opts.mono === true ? { ...next, mono: true } : next;
    this.screen.mode3279 = this.colorMode();
  }

  /**
   * Throw whatever `resolveGeometry` would throw for `setting` at a connect, WITHOUT measuring.
   *
   * `auto` is resolved against a STAND-IN measure that reports no window, never the real one:
   * measuring is the connect's job, and the window may change before then. The stand-in takes
   * geometry.ts's "no window size known" fallback, but only after every rule `auto` can break
   * has run -- the terminal-type conflict and the `-E` requirement both precede the
   * `measure()` call there (`resolveGeometry`, geometry.ts) -- so it refuses exactly what a
   * connect would. With no measure option at all, `undefined` is passed through and geometry.ts
   * gives its own "auto needs a window to measure" refusal.
   *
   * An earlier version validated `auto` with its oversize swapped to `none`, which returns
   * before either rule: `{ model: '3278-2', oversize: auto }` was accepted here and refused only
   * at the next connect.
   */
  private validateGeometry(setting: GeometrySetting): void {
    resolveGeometry(setting, this.opts.measure !== undefined ? () => undefined : undefined);
  }

  /**
   * Apply a geometry `connect()` has already resolved.
   *
   * TWO HALVES, AND `connect()` RUNS THE TEARDOWN BETWEEN THEM. The RESOLVE comes first, before
   * the teardown and before `target` is recorded, so a refusal opens no socket, disturbs no live
   * connection and leaves `reconnect()` exactly as it was -- a first connect refused there still
   * has "No previous host". THIS half comes after the teardown, because it erases the screen and
   * emits: run before it, a connect while connected would clear the OLD host's screen with its
   * connection still up, and announce 'screen' and 'geometry' while `isConnected()` was still
   * true, ahead of that connection's own 'disconnect'.
   *
   * THE SCREEN IS RESIZED AND CLEARED ONLY WHEN THE GEOMETRY CHANGED. Every front end runs in
   * geometry mode, so this runs on every reconnect, and a reconnect to the same model must
   * leave the operator's last screen exactly where legacy mode leaves it -- on it. When it did
   * change, the path is UNBIND's (`handleUnbind`): `setSizes`, `clear(true)`, then
   * `useDefaultSize` -- `clear(true)` because `useDefaultSize` alone skips the erase when the
   * screen is already at the default size -- the usual case, though not a certain one, since a
   * BIND can have set another -- and `true` because this clear can lose data: x3270's own
   * connect handler, `s3270_connect` (`Common/s3270.c:121-125`, registered on `ST_CONNECT` and
   * `ST_3270_MODE`), calls `ctlr_erase(true)` whenever the state change leaves it `CONNECTED`,
   * which always runs `ctlr_clear(true)` and so snaps a screen that has data. ORDERED
   * clear-THEN-resize, matching `handleBind`/`handleUnbind`/`execute.ts`'s EraseWrite: resizing
   * first would let `useDefaultSize()`'s `allocate()` discard the data before `clear(true)`
   * ever saw it.
   *
   * x3270's rule is actually looser than this: `ctlr_erase` runs unconditionally on EVERY
   * connect, geometry change or not, so x3270 also erases (and would snap) a reconnect to the
   * SAME model. This method does not -- that is the documented divergence above, kept because
   * geometry mode uses the erase as the signal that the operator is looking at a different
   * screen, and a same-model reconnect is not one (the comment block's opening paragraph).
   * Legacy mode goes further still: it has no `applyGeometry` call at all, so a legacy
   * reconnect never erases or snaps, matching x3270 even less. Both are pre-existing, reasoned
   * choices this task did not unwind; what changed here is only that the branch that DOES
   * clear now also snaps, as x3270's always does. IN PLACE, never a new `Screen`: `Keyboard`
   * holds a reference to this one. And, like UNBIND, a 'screen' event announces the erase,
   * since a front end repaints only on 'screen'.
   */
  private applyGeometry(g: ResolvedGeometry): void {
    const alt = this.modelAlternate;
    const changed = g.terminalType !== this.ttype
      || g.alternate.rows !== alt.rows || g.alternate.cols !== alt.cols;
    if (changed) {
      this.screen.setSizes(g.default, g.alternate);
      this.screen.clear(true);
      this.screen.useDefaultSize();
      this.modelAlternate = g.alternate;
      this.ttype = g.terminalType;
    }
    if (g.notice !== undefined) this.trace.note(g.notice);
    if (g.clamp !== undefined) this.trace.note(g.clamp);
    this.geometryNotice = g.notice;
    this.resolved = g;
    if (changed) this.emit('screen');
    this.emit('geometry');
  }

  /** The model's alternate geometry -- see `modelAlternate`'s field comment. */
  private modelSize(): { readonly rows: number; readonly cols: number } {
    return this.modelAlternate;
  }

  on(event: SessionEvent, fn: () => void): void {
    let set = this.listeners.get(event);
    if (!set) { set = new Set(); this.listeners.set(event, set); }
    set.add(fn);
  }

  /**
   * Stop calling `fn` for `event`. A no-op if it was never registered.
   *
   * ## WHY THIS EXISTS: A SESSION CAN OUTLIVE ITS LISTENER
   *
   * For three of the four front ends it does not — a TUI or a GUI registers once and lives as long
   * as the process. The web gateway is different BY DESIGN: its sessions outlive their sockets so an
   * operator can reload, or survive a wifi handoff, and reattach to the running 3270 session. Each
   * attach registers three listeners, and with no way to remove them a session reattached ten times
   * carried thirty. Every later screen change then ran `drawList` and `deflateSync` thirty times,
   * twenty-nine of them for dead connections that discard the result — unbounded in the number of
   * reconnections, and invisible because the output was correct throughout.
   *
   * A no-op rather than a throw for an unknown function, because the gateway calls this on every
   * socket close, including sockets that never reached `hello` and so registered nothing. Throwing
   * there would turn an ordinary disconnect into an error on a path with nobody to tell.
   */
  off(event: SessionEvent, fn: () => void): void {
    this.listeners.get(event)?.delete(fn);
  }

  /**
   * Call `fn` with a snapshot of the screen just before data on it is lost, by x3270's screen-trace
   * rule (Common/ctlr.c:1419, :2187, :2693-2700, :2741-2753). TWO INDEPENDENT triggers, each capped
   * at most once per write:
   *
   * - The OVERWRITE rule: before the first order or character within the write that would replace
   *   a non-blank cell -- including a field attribute (SF, SFE) written over a non-blank character,
   *   which `ctlr_add_fa` records the same way a plain character write would (:2803-2806).
   * - The CLEAR rule: before a clear of a screen that already has data (Erase/Write, Erase/Write
   *   Alternate, the Clear key, EAU or Erase Input on an unformatted screen, BIND, UNBIND, or a
   *   geometry change that resizes the screen). BIND and UNBIND reach `ctlr_erase` the same as
   *   Erase/Write does (`Common/telnet.c:2559`, `:2762`), and `ctlr_erase` always runs
   *   `ctlr_clear(true)` regardless of its own `alt` argument (`Common/ctlr.c:552`) -- x3270's
   *   screen-trace rule makes no exception for them. A geometry change follows the same rule for
   *   the same reason x3270's connect handler does (`Common/s3270.c:121-125`), though only when
   *   it actually resizes the screen -- see `applyGeometry`'s own comment for why a reconnect to
   *   the same model does not clear at all, and so cannot fire this either.
   *
   * A single Erase/Write or Erase/Write Alternate can therefore fire TWICE: once for its own clear
   * (if the screen had data before it), and once more if the write's data then overwrites a cell
   * the SAME write already wrote -- e.g. `EW` with data `B`, `SBA(0)`, `A`, on a screen that already
   * holds data: the clear fires for the pre-existing data, then the `A` over the `B` this write just
   * placed at address 0 fires the overwrite rule, because the clear (unconditional on `primed`) and
   * the overwrite check (gated on it) are unrelated mechanisms that both happen to run inside one
   * write. Never for typing or a disconnect. Returns the unsubscribe.
   *
   * A throwing listener is caught and traced (see the constructor's installation of
   * `screen.onLoss`); it does not stop the write or any other listener.
   *
   * Replay runs the same `execute`, so a replayed trace emits as a live session would.
   */
  onScreenLost(fn: (snap: ScreenSnapshot) => void): () => void {
    this.lostListeners.add(fn);
    return () => { this.lostListeners.delete(fn); };
  }

  /**
   * How many listeners `event` has. Exists so a leak is OBSERVABLE to a test: without it the only
   * symptom of the bug above is wasted CPU, which no assertion can see.
   */
  listenerCount(event: SessionEvent): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  private emit(event: SessionEvent): void {
    for (const fn of this.listeners.get(event) ?? []) fn();
  }

  /**
   * Start a DFT transfer. The caller drives it by letting host records arrive —
   * there is nothing to send first, because DFT is host-driven: the host opens,
   * asks and closes, and we answer.
   *
   * Replaces any transfer already in flight. Not refused, because the previous one
   * can only still be here if it never completed, and a caller that has decided to
   * start a new transfer has more current information than this method does.
   */
  startDftTransfer(transfer: DftTransfer): void {
    this.dft = transfer;
    // READ OFF THE ENGINE, already clamped by its own constructor (`dft.ts:172`, the same
    // `boundDftBufferSize` the advertisement uses). Taking it from here rather than from a
    // second parameter is what makes the advertised and chunked sizes structurally incapable
    // of disagreeing: there is ONE value and both sides read it.
    this.dftBuffer = transfer.bufferSize;
  }

  /** The DFT transfer in flight, for a front end to read progress or cancel. */
  get dftTransfer(): DftTransfer | undefined { return this.dft; }

  /**
   * Release a registered DFT transfer without telling the host anything.
   *
   * FOR THE LOSER OF A PROTOCOL RACE, which is the only caller. `Transfer()` registers a
   * DFT transfer *before* priming the host, because a fast host's first `0xd0` arrives
   * from inside `handleRecord` before any driver code runs again — so `handleTransferData`
   * must already have one. When the host answers with a CUT frame instead, that
   * registration has to go, or `answerRead` would keep replaying its retained frame at a
   * host now running a CUT transfer.
   *
   * SENDS NOTHING, and that is the whole difference from `DftTransfer.cancel()`: that
   * negotiates an end with a host that is mid-transfer, while this discards an engine the
   * host never addressed. Synthesising an abort here would put bytes on the wire that no
   * captured session contains — the same rule `transferRun.ts` gives for refusing to
   * invent one from a timeout.
   *
   * Idempotent, so a driver need not track whether it has already committed.
   */
  cancelDftTransfer(): void {
    this.dft = undefined;
    this.dftBuffer = undefined;
  }

  /**
   * Did we advertise DDM, i.e. offer the host the chance to choose DFT?
   *
   * FOR A DIAGNOSTIC MESSAGE, which is the only caller and the reason this is not just
   * `opts.ddm` read at the call site: `opts` is private, and a front end driving a transfer
   * has no other route to the flag. A host that speaks only DFT cannot CHOOSE DFT unless the
   * Query Reply carried QCODE 0x95 (`queryreply.ts`, appended at `:1410` only when this is
   * on), so "the transfer timed out and DDM was never advertised" is a different failure from
   * "the transfer timed out", and an operator who passed `-ddm off` and then wonders why DFT
   * never happens is exactly who needs telling.
   *
   * REPORTS WHAT WE OFFERED, NOT WHAT THE HOST DID WITH IT. The host may ignore the unit
   * entirely -- VM/370's MECAFF does, and stays on CUT -- so this must not be read as "DFT is
   * available". Defaults to true, like the flag, as of 2026-09-29.
   */
  get ddmAdvertised(): boolean { return this.opts.ddm !== false; }

  isConnected(): boolean {
    return this.conn !== undefined;
  }

  is3270Mode(): boolean {
    return this.telnet?.is3270Mode() ?? false;
  }

  /** The host is talking NVT, not negotiating toward 3270: `TelnetLayer.isNvtMode`. */
  isNvtMode(): boolean {
    return this.telnet?.isNvtMode() ?? false;
  }

  lastError(): string | undefined {
    return this.error;
  }

  /**
   * Build the `environ` option for a fresh `TelnetLayer`, or `undefined` to refuse
   * option 39 -- ONE place, called from both `connect()` and `replay()`, so the two
   * can never disagree about what a host learns. `forgetTn3270e()` is the precedent
   * for consolidating related state into one method rather than trusting two call
   * sites to stay in step; this is the same discipline applied to a different piece
   * of per-connection state.
   *
   * `undefined` UNLESS `devname` OR `user` WAS CONFIGURED, matching `TelnetLayerOptions.environ`'s
   * own contract: agreeing to the option with nothing to tell a host is not a real
   * acceptance. Note that `user` ALONE already crosses that line, because `user`
   * defaults from `$USER`/`$USERNAME`/`UNKNOWN` and is therefore ALMOST ALWAYS resolvable
   * even when nobody passed `-devname` -- see the field comments on `devname`/`user` and
   * the Task 7 report for why this is the deliberately-chosen "blast radius".
   *
   * A FRESH `DeviceName` PER CALL, not one held for the session's lifetime: verified
   * against x3270's own C source, `net_connect()` calls `environ_init()` on EVERY
   * connect (`Common/telnet.c:688`, called from `host_connect()` at :645), and
   * `host_reconnect()` re-enters `host_connect()` (`Common/host.c:786`) rather than
   * reusing state -- so x3270 itself resets its devname counter on every connect
   * INCLUDING every reconnect. A counter that survived across `reconnect()` here would
   * offer a host `foo004` on a fresh connection where x3270 would offer `foo001`,
   * which is a real, observable divergence on the wire, not a cosmetic one.
   *
   * CODEPAGE/CHARSET/KBDTYPE ARE CAPTURED HERE TOO, for the same reason and against the same
   * source: `environ_init()` resolves them once, from the page in force when IT runs, not when
   * a later SEND does. See the capture a few lines into the method body, just before the
   * returned object, for where that happens -- deliberately OUTSIDE the `uservars()` closure a
   * SEND re-invokes, unlike DEVNAME's `dn.next()`, which must keep advancing on every SEND and
   * so stays inside it.
   */
  private buildEnviron(): TelnetLayerOptions['environ'] {
    const { devname, user } = this.opts;
    if (devname === undefined && user === undefined) return undefined;
    const vars = new Map<string, string>();
    // USER first, matching x3270's environ_init order (telnet_new_environ.c:220-245).
    const resolvedUser = user ?? process.env['USER'] ?? process.env['USERNAME'] ?? 'UNKNOWN';
    vars.set('USER', resolvedUser);

    const dn = devname !== undefined ? new DeviceName(devname) : undefined;
    // CAPTURED HERE, not read from `this.codePage` inside `uservars()` below: x3270 computes
    // CODEPAGE/CHARSET/KBDTYPE once, in `environ_init()`, which `net_connect()` calls on every
    // connect (`Common/telnet.c:688`, called from `host_connect()` at :645) -- NOT on every
    // SEND. `buildEnviron()` is itself called exactly once per connect (see this method's own
    // doc comment), so reading `this.codePage` right here, rather than inside the closure a
    // later SEND re-invokes, is what makes a `setCodePage()` between two SENDs on the SAME
    // connection invisible to the second one, matching x3270: only the NEXT connect's
    // `environ_init()` moment -- the next call to `buildEnviron()` -- can pick up a new page.
    // DEVNAME is deliberately NOT captured this way: `dn.next()` must still run once per SEND,
    // which is why `dn` itself (not a resolved string) is what the closure below closes over.
    const page = this.codePage;
    const cpgid = page.cgcsgid & 0xffff;
    const codepageValue = cpgid < 100 ? String(cpgid).padStart(3, '0') : String(cpgid);
    const charsetValue = String((page.cgcsgid >>> 16) & 0xffff);
    const kbdtypeValue = page.kybdtype ?? '*SYSVAL';
    return {
      vars,
      uservars: () => {
        const m = new Map<string, string>();
        // DEVNAME, then IBMELF, then IBMAPPLID -- x3270's own insertion order, which a
        // whole-group SEND dump reproduces on the wire (see newenviron.ts's doc comment
        // on Map iteration order).
        if (dn !== undefined) m.set('DEVNAME', dn.next());
        // IBMELF IS THE EXPRESS LOGON FEATURE, identified 2026-09-20 from IBM's Personal
        // Communications 15.0 docs (*Express Logon Feature*) -- x3270's own source
        // documents it nowhere, `telnet_new_environ.c:237-238`'s only comment being
        // "/* Set IBMELF. */", so this is IBM's meaning rather than a derived one.
        //
        // ELF replaces an interactive logon with a CLIENT CERTIFICATE: the host's TN3270
        // server validates the certificate, obtains a passticket and logs the user on
        // without a userid or password crossing the network. IBM is explicit that "the
        // host session must be configured for SSL with client authentication in order to
        // play an ELF macro" -- so client authentication is a PREREQUISITE, not an option.
        //
        // WE SEND `YES` AND CANNOT HONOR IT, WHICH IS DELIBERATE BUT WORTH KNOWING.
        // This client has no client-certificate support at all (see the README's *What is
        // not implemented*: -certfile/-keyfile/-clientcert are all absent), so TLS here
        // authenticates the host to us and never us to the host. A host that acted on this
        // `YES` would ask for a certificate we cannot produce. We send it anyway because
        // x3270 does, unconditionally, and a host keying off its mere presence should see
        // the same bytes from both clients -- but NO HOST HAS BEEN TRIED: the user has
        // access to none that implements ELF, so what a real one does with our `YES` is
        // unmeasured. If client certificates are ever implemented, THIS is the variable
        // that makes ELF reachable, and the pairing with IBMAPPLID below is how.
        m.set('IBMELF', 'YES');
        // IBMAPPLID is ELF's other half: the application ID IBM's docs describe as stored
        // in the ELF macro and replayed with the secured connection. x3270 reads it from
        // its OWN environment (`getenv("IBMAPPLID")`, telnet_new_environ.c:241-244) and
        // falls back to the literal string "None" when unset. We have no equivalent
        // environment variable to read -- nothing in this codebase sets one -- so the
        // fallback is all we ever send, which is consistent with not supporting ELF.
        m.set('IBMAPPLID', 'None');
        // CODEPAGE, CHARSET and KBDTYPE, in x3270's order (telnet_new_environ.c:248-279), from
        // the page CAPTURED ABOVE at connect time, not `this.codePage` -- see this method's
        // doc comment just above `page`. CODEPAGE is the CGCSGID's low half, `%03d` under 100
        // else `%d`; CHARSET its high half (GCSGID), which x3270 always has because a 16-bit
        // CGCSGID gets DEFAULT_CGEN 0x02b9 (codepage.c:72) -- so the default sends CHARSET=697.
        // KBDTYPE is the page's keyboard type from x3270's table (codepage.c:151), `USB` at the
        // default, and the literal `*SYSVAL` for a page without one -- x3270's own fallback for
        // any of the three it could not otherwise resolve (`#define SYSVAL "*SYSVAL"`,
        // telnet_new_environ.c:75, applied at :275-277) rather than leaving the USERVAR out;
        // CODEPAGE/CHARSET here are never `undefined` so only KBDTYPE can take that path.
        // x3270's environment overrides for all three (getenv, NO_CODEPAGE) are not copied:
        // nothing here reads them.
        m.set('CODEPAGE', codepageValue);
        m.set('CHARSET', charsetValue);
        m.set('KBDTYPE', kbdtypeValue);
        return m;
      },
    };
  }

  /**
   * True while a `connect()` -- a first connect or a reconnect's -- has started and not finished:
   * TCP or TLS setup, before `isConnected()`. True already when 'geometry' fires inside it, so a
   * front end can disable its geometry controls from that event.
   */
  isConnecting(): boolean {
    return this.connecting > 0 || this.reconnecting;
  }

  async connect(host: string, port: number, per: ConnectOptions = {}): Promise<void> {
    // COUNTED BEFORE ANYTHING ELSE, so 'geometry' (emitted by `applyGeometry` below) already sees
    // it, and cleared in `finally` on every exit -- a refused geometry, a refused socket, success.
    this.connecting += 1;
    try {
      await this.connectNow(host, port, per);
    } finally {
      this.connecting -= 1;
      // Inside a `reconnect()`, `reconnecting` is still true here: that method's own `finally`
      // emits instead, so one attempt settles once.
      if (!this.isConnecting()) this.emit('connectSettled');
    }
  }

  private async connectNow(host: string, port: number, per: ConnectOptions): Promise<void> {
    // RESOLVED FIRST, before anything below can touch the live connection or the remembered
    // target; APPLIED after the teardown. See `applyGeometry` for why it is split around it.
    // `reconnect()` comes through here too, so `auto` is re-measured on every reconnect -- the
    // only moment the host can learn a new size.
    const geometry = this.setting !== undefined
      ? resolveGeometry(this.setting, this.opts.measure)
      : undefined;

    // Tear down any live connection first. Without this the old Connection is
    // dropped without close(), and its onClose/onError closures still capture
    // `this` — so when the stale socket eventually closes it calls
    // handleClose() and tears down the NEW session.
    if (this.conn !== undefined) this.disconnect();
    if (geometry !== undefined) this.applyGeometry(geometry);

    // AFTER the teardown, which clears the previous connection's overrides — set it
    // before and disconnect() would wipe the ones just passed in.
    this.per = per;

    // REMEMBERED BEFORE THE AWAIT, so a target that never came up is still a target: a refused
    // socket or a TLS handshake that failed is exactly the case an operator wants to retry, and
    // recording it only on success would leave the reconnect key dead after the one failure
    // that makes it useful. Copied, not aliased: a caller that reuses and mutates its options
    // object must not silently change where this session reconnects to.
    //
    // The OIA carries the same fact so the STATUS LINE can offer the key, and it is set here for
    // the same reason: see `Oia.reconnectable`.
    this.target = { host, port, per: { ...per } };
    this.bytesIn = 0;
    this.bytesOut = 0;
    this.recordsAtConnect = this.records;
    this.since = new Date();
    this.tn3270eUp = false;
    this.oia.reconnectable = true;
    this.emit('connecting');

    // CANCELLABLE (15b C): `disconnect()` aborts this attempt's signal. A rejection after the
    // abort is reported as the cancel it is, whatever the factory threw; and a factory that
    // ignored the signal and resolved anyway has its connection closed here -- its callbacks are
    // not wired yet, so closing it cannot reach `handleClose`.
    const abort = new AbortController();
    this.attemptAbort = abort;
    let conn: Connection;
    try {
      conn = await this.opts.connect(host, port, abort.signal);
    } catch (err) {
      if (abort.signal.aborted) throw new ConnectCanceledError();
      throw err;
    } finally {
      if (this.attemptAbort === abort) this.attemptAbort = undefined;
    }
    if (abort.signal.aborted) {
      conn.close();
      throw new ConnectCanceledError();
    }
    this.conn = conn;
    this.error = undefined;
    this.oia.connected = true;
    // The keyboard is locked until the host writes something: there is no screen
    // to type into yet. x3270 sets KL_AWAITING_FIRST here for the same reason
    // (kybd.c:580-585). This is what makes Wait(Unlock) meaningful immediately
    // after Connect — without it the wait returns at once and a script types
    // into a blank buffer.
    this.oia.waitingForHost = true;
    this.oia.inhibit(KeyboardState.AwaitingFirstWrite);

    // Built ONCE, not inline, so the conditional spread below and the value it spreads
    // cannot evaluate `buildEnviron()` twice and hand the TelnetLayer a DIFFERENT
    // `DeviceName` (and thus a different starting counter) than the one the presence
    // check just examined.
    const environ = this.buildEnviron();
    // The resolved terminal type in geometry mode; `undefined` in legacy mode, where
    // `opts.terminalType` is read exactly as before.
    const terminalType = this.ttype ?? this.opts.terminalType;
    this.telnet = new TelnetLayer({
      write: (b) => { this.bytesOut += b.length; conn.write(b); },
      onRecord: (r) => this.handleRecord(r),
      trace: this.trace,
      // Spread conditionally: with exactOptionalPropertyTypes an explicit
      // `terminalType: undefined` is a type error, and passing it would also
      // bypass the layer's own `?? TERMINAL_TYPE` default if that guard ever
      // became a truthiness check.
      ...(terminalType ? { terminalType } : {}),
      tn3270eEnabled: this.per.tn3270e ?? this.opts.tn3270e ?? true,
      onTn3270eSubneg: (body) => { this.handleTn3270eSubneg(body, this.telnet); },
      onTn3270eDisabled: () => { this.tn3270eDisabled(); },
      // `environ` is `undefined` unless `devname` or `user` was configured -- see
      // `buildEnviron()`'s own comment. Spread conditionally for the same
      // exactOptionalPropertyTypes reason as `terminalType` above: an explicit
      // `environ: undefined` is a type error here.
      ...(environ !== undefined ? { environ } : {}),
    });

    // Each callback checks identity against the `conn` it closes over, not just
    // `this.conn !== undefined`. Real transports fire data/close/error
    // asynchronously (not necessarily inside our call to close()), so a stale
    // connection's event can still arrive after connect() has already swapped
    // in a new one. Without the identity check, stale data would be fed into
    // the NEW telnet layer, and a stale close/error would tear down the live
    // connection via handleClose().
    conn.onData = (bytes) => {
      if (this.conn !== conn) return;
      this.bytesIn += bytes.length;
      this.telnet?.receive(bytes);
      this.oia.tn3270Mode = this.is3270Mode();
    };
    conn.onClose = () => { if (this.conn === conn) this.handleClose(); };
    conn.onError = (err) => {
      if (this.conn !== conn) return;
      this.error = err.message;
      this.trace.note(`transport error: ${err.message}`);
      this.handleClose();
    };

    this.emit('connect');
    this.emit('connection');
  }

  disconnect(): void {
    // An attempt in flight first: it has no `conn` yet, so nothing below would reach it.
    this.attemptAbort?.abort();
    this.conn?.close();
    this.handleClose();
  }

  /**
   * Connect again to the host this session was last asked for.
   *
   * ## WHY IT REUSES `this.opts.connect` AND TAKES NO ARGUMENTS — THE TLS TRAP
   *
   * `SessionOptions.connect` is INJECTED, and the injected function is where the TLS decision
   * lives: `frontend`'s `defaultSession` closes over a `TlsOptions` or a `() => TlsOptions`
   * (`tcpConnect(h, p, tls)`). Replaying the remembered host and port THROUGH THAT SAME FUNCTION
   * means `reconnect()` reuses whichever choice is IN FORCE when it runs — not a decision frozen
   * at construction. A plain `TlsOptions` never changes, so for the command line "in force" and
   * "chosen once at startup" are the same thing; a function's result is whatever its OWNER last
   * wrote there. **There are two owners today:** the command line, which passes a plain
   * `TlsOptions` and so never changes it; and the GUI's Connect dialog, whose session is built with
   * `() => tlsChoice.current` (`gui/src/main.ts`, `startSession`) and whose `attempt`
   * (`gui/src/connectAttempt.ts`, `makeConnector`) writes `tlsChoice.current` once per press of
   * Connect, immediately before the `connect()` that choice belongs to. Either way, NO TERMINAL KEYSTROKE, MENU OR HOST
   * FRAME CAN WRITE IT, only whoever owns the function — and THE RULE AN OWNER MUST KEEP is to
   * write the choice only as part of a `connect()` to the target the choice belongs to.
   * `connect()` records the target before it dials, even when the dial then fails (see
   * `connectNow`'s "REMEMBERED BEFORE THE AWAIT" comment), so `reconnect()` replays the LATEST
   * ATTEMPT's target with the choice in force -- not only a successful one's. An owner must
   * therefore write a new choice only IMMEDIATELY BEFORE a `connect()` to that choice's target,
   * and after anything that can throw first (`setGeometry`; and `connect()`'s own geometry
   * resolution runs before the target is recorded), or a new choice ends up paired with the old
   * target.
   *
   * That is not a stylistic preference. A PLAINTEXT HOST DOES NOT REJECT A TLS HANDSHAKE, IT
   * HANGS: Hercules writes `IAC DO TERMINAL-TYPE` and waits, and OpenSSL reads that leading 0xff
   * as a record content type and blocks for a length that never arrives. TLS is ON by default in
   * this client and the Hercules hosts are reached with `-insecure`, so anything that re-parsed
   * the front end's arguments — or built a fresh socket factory — would turn a keypress into a
   * hung client against the two hosts this project actually tests against. No parameters is also
   * what keeps the WEB gateway safe: a browser pressing Enter cannot name a host or a scheme,
   * because there is no argument for it to name one in.
   *
   * ## THE TWO REFUSALS, BOTH x3270's
   *
   * `Reconnect_action` (`Common/host.c`, verified against the current source) is exactly these
   * two checks and nothing else:
   *
   *     if (PCONNECTED) { popup_an_error(AnReconnect "(): Already connected"); return false; }
   *     if (current_host == NULL) {
   *         popup_an_error(AnReconnect "(): No previous host to connect to"); return false; }
   *     host_reconnect();
   *
   * So both are refusals rather than no-ops, and the wording is x3270's own — including the
   * capitalized `Reconnect()` prefix, which is the s3270 ACTION name: `cli/src/runner.ts` passes
   * these messages straight through to a script, exactly as it copies `check_argc`'s wording for
   * `Connect()`, so a script written for s3270 reads the same text from us.
   *
   * `PCONNECTED` in x3270 is "connected OR half-connected", which is why the first check also
   * covers a connect attempt ALREADY IN FLIGHT and not just `this.conn` -- a RECONNECT's (via
   * `reconnecting`) AND A FIRST `connect()`'s (via `isConnecting()`, which also covers
   * `connecting`). Our `isConnected()` sees only the completed case, and this method is reachable
   * from a KEY: two quick presses would otherwise start two connects, both of which passed
   * `connect()`'s teardown check while `this.conn` was still undefined, so the first socket would
   * be replaced without being closed and left open on the mainframe forever — an LU leaked per
   * impatient keypress. A FIRST connect counts too, and not only a second `reconnect()`:
   * `connectNow` records `this.target` and sets `oia.reconnectable` BEFORE its own first await, so
   * a first connect still dialling (TLS setup against a plaintext host hangs rather than refusing)
   * already looks, from here, like a session with somewhere to go back to. Checking only
   * `this.conn !== undefined || this.reconnecting` missed exactly that case: `this.conn` is still
   * undefined and `reconnecting` is the reconnect flag, not the first-connect one, so the guard let
   * `reconnect()` through, which tore down `this.conn` (a no-op, since it was undefined) and opened
   * a SECOND socket while the first was still outstanding -- never closed, because nothing but the
   * now-overwritten `this.conn` could reach it. `isConnecting()` is the one check that already
   * covers both halves (`connecting > 0` for a first connect, `reconnecting` for a reconnect), so
   * the guard here uses it instead of naming `reconnecting` on its own.
   *
   * ## `async`, BECAUSE `connect` IS
   *
   * It resolves when the connection is up, so the CLI's `Reconnect()` can report failure the way
   * `Connect()` does. INTERACTIVE CALLERS MUST STILL CONTAIN THE REJECTION: `applyAction` is
   * synchronous and an unhandled rejection ends the process on modern Node — in the web gateway
   * that would take every other operator's session with it. See `applyAction`.
   *
   * The failure is recorded in `lastError()` and in the trace before it is rethrown, so a front
   * end that can only swallow it still leaves the reason somewhere findable.
   */
  async reconnect(): Promise<void> {
    if (this.conn !== undefined) {
      throw new Error('Reconnect(): Already connected');
    }
    // COVERS A RECONNECT ALREADY IN FLIGHT (`reconnecting`) AND A FIRST CONNECT STILL DIALLING
    // (`connecting`), both of `isConnecting()`'s halves -- see the doc comment above for why a
    // first connect counts too. A DIFFERENT MESSAGE from the one above: `this.conn !== undefined`
    // is a genuinely live connection, which is what x3270's wording describes; this is a connection
    // attempt still in the air, which is not "already connected" by any honest reading, and a
    // script or an operator reading the refusal deserves the true one.
    if (this.isConnecting()) {
      throw new Error('Reconnect(): a connection attempt is already in progress');
    }
    const target = this.target;
    if (target === undefined) throw new Error('Reconnect(): No previous host to connect to');
    this.reconnecting = true;
    try {
      // The remembered ConnectOptions are copied out again, so the session's memory of its target
      // cannot be reached through the object handed to `connect()`.
      await this.connect(target.host, target.port, { ...target.per });
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      this.error = why;
      this.trace.note(`reconnect to ${target.host}:${target.port} failed: ${why}`);
      throw err;
    } finally {
      this.reconnecting = false;
      if (!this.isConnecting()) this.emit('connectSettled');
    }
  }

  private handleClose(): void {
    if (this.conn === undefined) return;
    this.conn = undefined;
    this.telnet = undefined;
    this.oia.connected = false;
    this.oia.tn3270Mode = false;
    this.oia.waitingForHost = false;
    // The pending AID is a property of the CONNECTION, not of the Session: a keypress sent
    // to one host must never be reported to the next one. See `pendingAid`, and note this
    // is the same one-teardown-path-clears-it shape already fixed here for `e` and `dft`.
    this.pendingAid = AID.NONE;
    // THE TYPEAHEAD QUEUE BELONGS TO THE CONNECTION, same reasoning as `pendingAid`
    // immediately above: x3270's `kybd_connect` -> `flush_ta` (kybd.c:591) empties it on
    // disconnect, and a queue left standing would run on the NEXT connection's first unlock,
    // typing keystrokes the operator aimed at a host that is already gone.
    this.typeahead.length = 0;
    this.oia.typeahead = false;
    if (this.drainTimer !== undefined) { clearTimeout(this.drainTimer); this.drainTimer = undefined; }
    // `transferring` IS ALSO A BACKSTOP HERE, not only the transfer driver's job (Task 10):
    // a dropped connection must never leave future keystrokes dropped-with-alarm forever
    // because nothing else cleared the flag -- the same "one teardown path clears it, another
    // doesn't" shape this file keeps finding (see `pendingAid`'s own comment, three
    // paragraphs up).
    this.transferring = false;
    // A DFT TRANSFER BELONGS TO THE CONNECTION CARRYING IT. Without this, a transfer
    // registered on one connection stays registered on the next, and `answerRead`'s
    // retained-frame replay would answer a host that knows nothing about it.
    //
    // FOURTH TIME THIS SHAPE HAS BEEN FIXED IN THIS FILE — `Session.e` once cleared only
    // on the REJECT path, `IAC DONT TN3270E` once cleared the option but not
    // `tn3270eNegotiated`, and the pending AID above is the third. One teardown path clears
    // the state and another does not.
    this.dft = undefined;
    this.dftBuffer = undefined;
    // TN3270E state DIES WITH THE CONNECTION THAT NEGOTIATED IT. Until this line, `e`
    // was cleared only by the REJECT backoff below, so a second connection to a host
    // that never mentions option 40 inherited `phase: 'negotiated'` — and then
    // corrupted traffic in both directions: decodeHeader ate the first five bytes of
    // every inbound record, and sendRecord prepended a header the plain host parses as
    // 3270 data. The CLI reaches this with two `Connect()` actions in one script,
    // which is its ordinary mode of operation.
    //
    // Here rather than in connect(), because this is the ONE place a connection ends:
    // connect() tears down a live predecessor through disconnect(), so both routes
    // pass through here. `eSeq` too — it is only reset on a completed negotiation
    // (below), so a second session that never negotiates would keep counting from the
    // first one's total. Both live in `forgetTn3270e()`, because a connection ending is
    // not the only way a negotiation ends: see that method.
    this.forgetTn3270e();
    // The connection's own overrides go with it, for the same reason: `N:` applied to
    // one host must not silently disable TN3270E for the next one.
    this.per = {};
    // `this.target` AND `this.oia.reconnectable` ARE DELIBERATELY NOT CLEARED HERE, and this is
    // the one exception to the rule above. They record which host this SESSION is for, not
    // anything the closing connection negotiated, and `reconnect()` runs only after this method
    // has already run — clearing them would make the feature unreachable rather than clean. See
    // the field's own comment.
    this.emit('disconnect');
    this.emit('connection');
  }

  /**
   * Apply one host record.
   *
   * Protocol violations become a program check and the session stays up; that
   * is what real hardware does, and a client that dies on a malformed record is
   * useless against real hosts.
   */
  /**
   * x3270's `mode3279`: the model's prefix (3279 or bare is color, 3278 mono), forced off by
   * `-mono` (`Common/model.c:155`). Without a geometry setting (an explicit terminal type), only
   * `-mono` decides, as in x3270, where a terminal-name override doesn't change the mode.
   */
  colorMode(): boolean {
    return isColorModel(this.setting ?? (this.opts.mono === true ? { mono: true } : {}));
  }

  /** See `ConnectionInfo`. */
  connectionInfo(): ConnectionInfo {
    return {
      connected: this.isConnected(),
      host: this.target?.host,
      port: this.target?.port,
      lu: this.tn3270eUp ? this.e?.lu : undefined,
      tn3270e: this.tn3270eUp,
      terminalType: this.ttype ?? this.opts.terminalType,
      since: this.since,
      bytesIn: this.bytesIn,
      bytesOut: this.bytesOut,
      recordsIn: this.records - this.recordsAtConnect,
    };
  }

  /** Count of host records applied. Monotonic. */
  recordCount(): number {
    return this.records;
  }

  private handleRecord(record: Uint8Array): void {
    let body = record;
    /** The header of a TN3270E record, kept so the catch below can answer it. */
    let wants: ReturnType<typeof decodeHeader> = null;
    if (this.inTn3270e()) {
      const h = decodeHeader(record);
      if (h === null) {
        // Shorter than a header: malformed rather than truncated, so there is nothing
        // to salvage. Trace and drop, rather than handing the parser five bytes of
        // nothing and raising a program check the host never caused.
        this.trace.note(
          `TN3270E record shorter than a header, ${record.length} bytes, dropped`);
        return;
      }
      // BIND and UNBIND are dispatched BEFORE the carriesDatastream/gate checks below,
      // because neither carries a 3270 datastream and the gate condition below tests
      // `!this.bound` -- reaching it before `handleBind` has had a chance to flip that
      // flag would make a session's OWN BIND look like more pre-BIND data.
      //
      // BOTH ARE GATED ON `bindImageGranted()`, NOT DISPATCHED UNCONDITIONALLY ON THE
      // DATA TYPE. This departs from the plan's sketch, which dispatched on data type
      // alone -- but x3270 does not: `case TN3270E_DT_BIND_IMAGE` and `case
      // TN3270E_DT_UNBIND` each open with `if (!b8_bit_is_set(&e_funcs,
      // TN3270E_FUNC_BIND_IMAGE)) return 0;` (Common/telnet.c:2709 and :2746) before
      // doing anything else. A record carrying data type BIND-IMAGE on a session that
      // never negotiated the FUNCTION is not a BIND we are owed; it falls through to
      // the same "not implemented, dropped" trace as any other type we do not handle,
      // exactly as it did before this task and exactly as x3270's silent `return 0`
      // does. Confirmed against session.test.ts's own regression: `negotiateE()`
      // grants RESPONSES and SYSREQ only, so its BIND-IMAGE-data-type test is (and
      // must stay) a "not implemented" trace, not a bind.
      if (this.bindImageGranted() && h.dataType === Tn3270eDataType.BIND_IMAGE) {
        this.handleBind(record.subarray(TN3270E_HEADER_BYTES));
        return;
      }
      if (this.bindImageGranted() && h.dataType === Tn3270eDataType.UNBIND) {
        this.handleUnbind(record.subarray(TN3270E_HEADER_BYTES));
        return;
      }
      if (!carriesDatastream(h.dataType)) {
        // RESPONSE, NVT-DATA, SSCP-LU-DATA, PRINT-EOJ. None of these carries a 3270
        // datastream, and feeding one to the executor would raise a spurious program
        // check. Traced rather than silently ignored: the trace is how we would find
        // out a real host sends these.
        this.trace.note(
          `TN3270E data type 0x${h.dataType.toString(16)} not implemented, dropped`);
        return;
      }
      if (this.bindImageGranted() && !this.bound) {
        // THE GATE (x3270's telnet.c:2681-2682), with the hang removed. x3270 returns
        // here and the record is gone; we keep the most recent one so the Task 9
        // timeout can run it through this same `executeRecord`. Only the most recent:
        // a host that painted twice before binding has overwritten its own first
        // screen, and a queue would be a memory hole a remote party controls. See
        // `pendingBindRecord`'s own comment.
        this.pendingBindRecord = { wants: h, body: record.subarray(TN3270E_HEADER_BYTES) };
        this.armNoBindTimer();
        this.trace.note('3270 data before BIND, retained');
        return;
      }
      body = record.subarray(TN3270E_HEADER_BYTES);
      wants = h;
    }
    this.executeRecord(body, wants);
  }

  /**
   * Parse and apply one 3270 datastream, once `handleRecord` has decided it is safe
   * to run: past the BIND gate, with any TN3270E header already stripped.
   *
   * PULLED OUT OF `handleRecord` SO THE RETAINED PATH AND THE LIVE PATH CANNOT DRIFT.
   * `handleBind` (Task 9's timeout does the same) calls this directly on a record
   * `pendingBindRecord` held back, with the exact `wants` that record arrived with --
   * so a host that asked for ALWAYS-RESPONSE on the withheld record still gets one,
   * and every side effect below (OIA, alarm, Query reply, program check) runs exactly
   * as it would have if the BIND had arrived first. Two copies of this logic, one for
   * "arrived before BIND" and one for "arrived after", is exactly the kind of drift
   * this project has already paid for once with `e` (see `forgetTn3270e`).
   */
  private executeRecord(body: Uint8Array, wants: Tn3270eHeader | null): void {
    this.records++;
    if (this.trace.isEnabled()) {
      this.trace.note(describeRecord(body));
    }
    try {
      const parsed = parseRecord(body);
      const result = execute(this.screen, parsed);

      // Release the enter-inhibit condition raised by an earlier Query.
      //
      // Placed before the two branches below for READABILITY, narrowest rule
      // first, and NOT because the order is load-bearing: it was checked by
      // moving this block after them, and all 45 session tests still passed.
      // The three rules turn out to commute, because the state EnterInhibit
      // can coexist with is only itself. Reaching the AwaitingFirstWrite
      // branch requires the state to BE AwaitingFirstWrite, and enterInhibit()
      // never overwrites that, so the two can never contend for the same
      // record. Do not read the sequence here as an invariant.
      //
      // releaseEnterInhibit, not reset(): it clears that one state and leaves
      // any other alone, mirroring x3270's single-bit `kybdlock_clr(
      // KL_ENTER_INHIBIT, "kybd_inhibit")` (Common/kybd.c:533). A reset() here
      // would let a routine host write clear a program check the host has not
      // acknowledged.
      //
      // Unconditional on the flag rather than guarded by "are we inhibited":
      // x3270 calls kybd_inhibit(false) on every Erase/EAU/Write regardless of
      // the current lock (ctlr.c:550, :1309, :1406), and releaseEnterInhibit is
      // itself a no-op unless EnterInhibit is the live state.
      if (result.releasesEnterInhibit) {
        this.oia.releaseEnterInhibit();
      }

      if (result.keyboardRestore) {
        // THE PENDING AID GOES WITH THE KEYBOARD LOCK, and the pairing is x3270's, not a
        // convenience: `if (wcc_keyboard_restore) { aid = AID_NO; do_reset(false); }`
        // (ctlr.c:2168-2170) and the same two lines again for EAU (ctlr.c:1349-1350). The
        // host restoring the keyboard is exactly the moment the previous keypress stops
        // being the pending answer, because the operator is now free to press another.
        //
        // Gated on `keyboardRestore`, which `execute` sets for a WCC restore bit AND
        // unconditionally for EAU (execute.ts:275) -- so one line here covers two of
        // x3270's four clear sites. A write that leaves the keyboard LOCKED must NOT clear
        // it: the host has not given the screen back, so our answer is still the same key.
        this.pendingAid = AID.NONE;
        this.oia.waitingForHost = false;
        this.oia.reset();
        // INSERT MODE OFF TOO: this IS x3270's `do_reset(false)` (ctlr.c:2168-2170's
        // `if (wcc_keyboard_restore) { aid = AID_NO; do_reset(false); }`), and `do_reset`
        // sets insert mode to the `alwaysInsert` default -- off -- whenever CONNECTED,
        // explicit or not (kybd.c ~2037). A write that does not restore the keyboard (the
        // `else if` below) must leave insert mode alone: the operator has not been given
        // the screen back either.
        this.keyboard.setInsertMode(false);
      } else if (this.oia.keyboard === KeyboardState.AwaitingFirstWrite
        && parsed.command !== 'WriteStructuredField') {
        // "Wait for any output OR a WCC(restore)" (x3270 kybd.c:583): the
        // initial post-connect lock is released by the host writing anything at
        // all, not only by an explicit keyboard-restore. VM/370's logo arrives
        // with WCC 0x42 (restore set) but a host that omits the bit must not
        // leave us locked out forever.
        //
        // ...and a Write Structured Field is NOT such a write: it puts nothing
        // in the buffer. TSO sends its Read Partition (Query) BEFORE any write,
        // so without this exclusion the operator gets an unlocked keyboard over
        // a blank screen.
        this.oia.waitingForHost = false;
        this.oia.reset();
      }
      if (result.alarm) {
        this.oia.alarm = true;
        this.emit('alarm');
      }
      if (result.readRequest !== undefined) {
        this.answerRead(result.readRequest);
      }
      if (result.sfReply !== undefined) {
        this.answerQuery(result.sfReply);
      }
      if (result.transferData !== undefined) {
        for (const payload of result.transferData) this.handleTransferData(payload);
      }
      // The only thing that OBSERVES the SA/MF counters. execute() bumps them
      // per record and nothing sums them, so without a line here a live run
      // could not tell "we saw no SA/MF" from "nobody looked" — the precise
      // failure those counters exist to rule out. Named in the message so a
      // trace grep finds them.
      //
      // isEnabled() first, matching describeRecord above: this runs on every
      // record, and trace.note's own guard would still have us build the string.
      if (this.trace.isEnabled()
        && (result.setAttributeIgnored > 0 || result.modifyFieldIgnored > 0)) {
        this.trace.note(
          `ignored orders: SA=${result.setAttributeIgnored} MF=${result.modifyFieldIgnored}`);
      }
      this.emit('screen');
      if (wants?.responseFlag === Tn3270eResponseFlag.ALWAYS_RESPONSE) {
        // Only ALWAYS-RESPONSE gets a positive answer. ERROR-RESPONSE means "tell me
        // only if it went wrong", so a success there is answered with silence.
        this.sendResponse(wants.seq, true, Tn3270eSense.DEVICE_END);
      }
    } catch (err) {
      // The response goes to the host and the program check to the operator: BOTH,
      // not either. A silent negative response would leave an operator looking at a
      // screen that never updated with no indication why.
      //
      // The sense code is mapped from the ERROR rather than from our program check
      // code, because RFC 2355's two reachable senses are finer-grained than our two
      // codes: 0x00 is "an invalid 3270 command was received" and 0x02 is "an illegal
      // 3270 buffer address or order sequence". A ParseError is the former, an
      // AddressError the latter -- even though both report program check 754.
      // DO NOT collapse the program check codes to match: they are pinned by goldens
      // and by the live VM/370 measurement.
      const answerable = wants !== null
        && wants.responseFlag !== Tn3270eResponseFlag.NO_RESPONSE;
      if (err instanceof ParseError || err instanceof AddressError) {
        this.programCheck(PROG_INVALID_COMMAND, err.message);
        if (answerable) {
          this.sendResponse(wants!.seq, false, err instanceof ParseError
            ? Tn3270eSense.COMMAND_REJECT
            : Tn3270eSense.OP_CHECK);
        }
      } else if (err instanceof ExecuteError) {
        this.programCheck(PROG_INVALID_ADDRESS, err.message);
        if (answerable) this.sendResponse(wants!.seq, false, Tn3270eSense.OP_CHECK);
      } else {
        // Our own bug: never swallowed.
        throw err;
      }
    }
    // x3270 calls `ps_process()` -- and so `run_ta()` -- unconditionally near the end of
    // `ctlr_write` (ctlr.c:2188-2189), AFTER a bad order or address has already set
    // `rv = PDS_BAD_ADDR` (:2184): that is a local variable checked only by the function's
    // own `return rv` at the very end, not an early return, so a mid-stream error there
    // still reaches `ps_process()`. (ctlr_write's actual early `return` for a too-short
    // record, :1411, is this codebase's `decodeHeader() === null` check in `handleRecord`,
    // which never reaches `executeRecord` at all -- so there is no case here that should
    // skip the drain but does reach this line.) Placed after the whole try/catch, covering
    // both of `executeRecord`'s `emit('screen')` sites (the one above, and `programCheck`'s)
    // with one call. Never reached if the catch's own re-throw fires (our bug, not the
    // host's) -- a client that has crashed does not go on to drain a queue.
    //
    this.scheduleDrain();
  }

  /**
   * Advance TN3270E negotiation by one subnegotiation body.
   *
   * All the protocol logic is in tn3270e.ts; this only moves bytes and applies
   * effects, which is what lets the state machine be tested without a socket.
   *
   * The layer is passed in rather than read from `this.telnet`, because replay()
   * builds a local one and leaves the field undefined.
   */
  private handleTn3270eSubneg(body: Uint8Array, layer: TelnetLayer | undefined): void {
    this.e ??= initialState({
      // The resolved type in geometry mode, so DEVICE-TYPE REQUEST names what TERMINAL-TYPE
      // IS named -- IBM-DYNAMIC under an oversize, as x3270 sends: its `tn3270e_request`
      // (`telnet.c:2122`) calls the same `create_3270_termtype` that returns IBM-DYNAMIC
      // whenever an oversize is set (`:2100-2101`).
      terminalType: this.ttype ?? this.opts.terminalType ?? TERMINAL_TYPE,
      lus: this.per.lus ?? this.opts.lus ?? [],
      bindImage: this.opts.bindImage ?? true,
    });
    const r = negotiate(this.e, body);
    this.e = r.next;
    if (r.reply) layer?.sendTn3270eSubneg(r.reply);
    if (r.effect?.kind === 'complete') {
      this.eSeq = 0;
      layer?.setTn3270eNegotiated(true);
      this.tn3270eUp = true;
      this.trace.note(
        `TN3270E negotiated, device ${this.e.deviceType ?? '?'}`
        + `${this.e.lu === undefined ? '' : ` LU ${this.e.lu}`}`
        + `, functions: ${r.effect.agreed.join(',') || '(none: basic TN3270E)'}`);
      this.emit('connection');
    } else if (r.effect?.kind === 'backoff') {
      // Tell the host no and forget the option, so the classic BINARY/EOR route is
      // still reachable on this same connection. x3270's backoff_tn3270e().
      //
      // The reason is traced BEFORE the state goes, and the state goes before
      // refuseTn3270e(): that call reaches `tn3270eDisabled()` back through the layer,
      // which traces a line of its own only if there is still state to discard. So the
      // specific reason above is what a trace of this path shows, not a generic one.
      this.trace.note(`TN3270E abandoned: ${r.effect.why}`);
      this.forgetTn3270e();
      layer?.refuseTn3270e();
      this.emit('connection');
    }
  }

  /**
   * Forget a TN3270E negotiation: `e`, and the sequence counter that belongs to it.
   *
   * ONE place, THREE callers — the connection ending (`handleClose`), our own backoff
   * (`handleTn3270eSubneg`) and the HOST withdrawing option 40 mid-session
   * (`tn3270eDisabled`). The third was missing, and it is the same defect as the first
   * one layer along: `e` outliving the negotiation makes `inTn3270e()` true on a session
   * that is no longer TN3270E, so `handleRecord` eats five bytes off the front of every
   * inbound record and `sendInbound` prepends five the host has no parser for. That
   * exact corruption shipped once already, through `connect()` rather than through a
   * `DONT` — see the comment in `handleClose`.
   *
   * `eSeq` goes with it: it is zeroed only on a COMPLETED negotiation, so a
   * renegotiation on this same connection would otherwise keep counting from the
   * abandoned one's total. Nothing observes that today, because a session with no
   * negotiation writes no SEQ-NUMBER — which is the argument for putting it here rather
   * than at each caller, where "nothing observes it" would have to be re-derived.
   *
   * `bound`, `pendingBindRecord` and `noBindTimer` go with it for the SAME reason, not
   * a new one: the BIND gate is meaningless without a live TN3270E negotiation to have
   * granted the function, so every path that ends one must also end the gate, or a
   * second negotiation on this connection (or the next connection entirely) could
   * inherit `bound = true` from the first and skip the gate for data the new host has
   * not yet earned -- or, worse, inherit a `pendingBindRecord` addressed to a screen
   * geometry that no longer applies and execute it against the wrong buffer size. This
   * project has shipped exactly that shape of bug twice already for `e` itself (see
   * above and `tn3270eDisabled`), which is why the gate's state is retired in the same
   * place rather than trusted to a fourth call site remembering to do it by hand.
   */
  private forgetTn3270e(): void {
    this.e = undefined;
    this.tn3270eUp = false;
    this.eSeq = 0;
    this.bound = false;
    this.pendingBindRecord = undefined;
    this.clearNoBindTimer();
  }

  /**
   * Cancel the no-BIND deadline, if one is running. A no-op otherwise -- every caller
   * (here, `handleBind`, `handleUnbind`) reaches this on paths where a timer may or may
   * not be pending, and forcing each of them to check first would just move the guard
   * out of the one place that needs to get it right.
   *
   * PULLED OUT rather than left inline in each of the three call sites deliberately:
   * this project has twice shipped a bug where one teardown path cleared a piece of
   * state and another did not (see `forgetTn3270e`'s own history with `e`). One method
   * is what makes that drift impossible here.
   */
  private clearNoBindTimer(): void {
    if (this.noBindTimer !== undefined) {
      clearTimeout(this.noBindTimer);
      this.noBindTimer = undefined;
    }
  }

  /**
   * The telnet layer turned TN3270E off. Our negotiation goes with it.
   *
   * Wired to `TelnetLayerOptions.onTn3270eDisabled`, so it runs for BOTH ways the option
   * dies — the host's `IAC DONT 40` and our own `refuseTn3270e()` — rather than only the
   * one whose call site remembered. The host's is the one that had no route here at all:
   * a mid-session `DONT` does not close the connection, so `handleClose` never runs and
   * `e` survived a host that had stopped speaking TN3270E.
   *
   * The trace line is conditional because the backoff path clears `e` itself and has
   * already traced its own, more specific reason before calling `refuseTn3270e()`. A
   * line here regardless would report the same event twice with the second one vaguer.
   */
  private tn3270eDisabled(): void {
    if (this.e !== undefined) {
      this.trace.note('TN3270E turned off; negotiation state discarded');
    }
    const was = this.tn3270eUp;
    this.forgetTn3270e();
    if (was) this.emit('connection');
  }

  /** True once TN3270E negotiation completed, i.e. records carry a header. */
  private inTn3270e(): boolean {
    return this.e?.phase === 'negotiated';
  }

  /**
   * True when the host agreed the BIND-IMAGE FUNCTION (0x00), NOT when a record of
   * BIND-IMAGE DATA TYPE (0x03) has arrived — those are two different meanings of the
   * same name, one negotiated once, the other carried on every BIND record. This
   * method answers only the first question, which is the one the gate in
   * `handleRecord` needs: whether a BIND is owed at all.
   */
  private bindImageGranted(): boolean {
    return this.e?.agreed.includes(Tn3270eFunc.BIND_IMAGE) ?? false;
  }

  /**
   * A BIND: the host naming an application and, often, dictating geometry.
   *
   * THE ORDER HERE MATTERS AND MATCHES x3270: parse, apply geometry, erase, THEN
   * release the gate. Verified against `process_bind`/`process_eor`
   * (Common/telnet.c:2449-2590, :2708-2744): `process_bind` runs to completion --
   * including `ctlr_erase(false)` at :2559 -- and only once it returns does the
   * `TN3270E_DT_BIND_IMAGE` case in `process_eor` set `tn3270e_bound = 1` (:2742).
   * Releasing the gate FIRST would let the retained record drain through
   * `executeRecord` at the OLD geometry, which is the bug the gate exists to
   * prevent -- a record painted at 24x80 and then silently viewed through a 43x80
   * buffer, or vice versa.
   */
  private handleBind(body: Uint8Array): void {
    const bind = parseBind(body);
    if (bind === null) {
      this.trace.note('BIND-IMAGE record that is not a BIND, dropped');
      return;
    }
    if (bind.dims !== undefined) {
      const model = this.modelSize();
      const alt = bind.dims.alternate === 'caller' ? model : bind.dims.alternate;
      const dims = { ...bind.dims, alternate: alt };
      const verdict = this.bindLimit
        ? acceptBindDims(dims, model)
        : { ok: true as const };
      if (verdict.ok) {
        this.screen.setSizes(
          { rows: dims.defaultRows, cols: dims.defaultCols }, alt);
        // `useDefaultSize()` ALONE IS NOT x3270's `ctlr_erase(false)`, and this is a real
        // divergence caught by reading ctlr.c rather than trusting the plan's sketch.
        // `ctlr_erase` calls `ctlr_clear(true)` -- the actual data-clearing memset --
        // UNCONDITIONALLY, at ctlr.c:552, BEFORE the `if (alt == screen_alt && ROWS ==
        // newROWS && COLS == newCOLS) return;` early-return at :565-567. That early
        // return only skips the RESIZE bookkeeping and the `screen_disp`/`ctlr_blanks`
        // repaint -- it does not un-clear a buffer already cleared three lines earlier.
        // `Screen.resize()` (which `useDefaultSize()` calls) conflates the two: it
        // returns false and skips its own allocate-and-blank whenever the new default
        // equals the CURRENT geometry, which would leave a BIND that keeps the default
        // size (changing only the alternate, the common case for a same-application
        // reconnect) painted over the operator's last screen instead of erased. `clear()`
        // is therefore called explicitly and unconditionally, matching `ctlr_clear`'s
        // placement ahead of the size check rather than behind it.
        //
        // AND `clear(true)`, NOT a bare `clear()`: x3270's `ctlr_erase` (which BIND calls
        // via `process_bind` -> `ctlr_erase(false)`, `Common/telnet.c:2559`) always runs
        // `ctlr_clear(true)` (`Common/ctlr.c:552`), and `ctlr_clear(true)` snaps the
        // screen when it has data (`Common/ctlr.c:2693-2700`) -- x3270's screen-trace rule
        // makes no exception for BIND. An earlier version of this code passed no argument
        // here, so a BIND that erased a screen with data on it lost that data unrecorded.
        // Ordered clear-THEN-resize, same as `execute.ts`'s EraseWrite case: resizing
        // first would let `useDefaultSize()`'s `allocate()` discard the data before
        // `clear(true)` ever saw it, exactly the bug that comment documents there.
        this.screen.clear(true);
        this.screen.useDefaultSize();
      } else {
        this.trace.note(`${verdict.why}; keeping our geometry`);
      }
    }
    this.bound = true;
    this.clearNoBindTimer();
    const held = this.pendingBindRecord;
    this.pendingBindRecord = undefined;
    if (held !== undefined) {
      this.executeRecord(held.body, held.wants);
    } else {
      // Only emitted when NOTHING was drained: `executeRecord` (line ~625) already
      // emits 'screen' once it finishes painting the retained record, and that repaint
      // reflects the geometry change made above -- a second emit here would fire twice
      // for one logical frame. But a BIND that resized/erased with no pre-BIND record
      // waiting has made a screen change nothing else will announce, so this path must
      // emit or a resize-only BIND is invisible to both renderers.
      this.emit('screen');
    }
  }

  /**
   * An UNBIND: teardown with the TCP connection still up.
   *
   * Reverts the BIND's sizing, erases, and closes the gate again to await another
   * BIND. BIND_FORTHCOMING says one IS coming -- the host handing us between
   * applications -- and treating that as a disconnection would drop a session the
   * host meant to keep. x3270 does exactly this at Common/telnet.c:2752-2764:
   * `tn3270e_bound = 0`, `defROWS`/`defCOLS` back to `MODEL_2_ROWS`/`MODEL_2_COLS`,
   * `altROWS`/`altCOLS` back to `maxROWS`/`maxCOLS` (the MODEL's fixed maximum, not
   * whatever a BIND last set it to), then `ctlr_erase(false)`.
   *
   * Reverts to `modelSize()` -- fixed at construction in legacy mode, and at each connect in
   * geometry mode, never by a BIND -- and NOT to
   * `this.screen.alternateSize`: see that field's own comment for why deriving it
   * from the screen would revert to the wrong geometry after two BINDs in a row.
   */
  private handleUnbind(body: Uint8Array): void {
    const info = parseUnbind(body);
    this.trace.note(
      `UNBIND reason ${info.reason ?? 'absent'}`
      + `${info.forthcoming ? ' (BIND forthcoming)' : ''}`);
    const model = this.modelSize();
    this.screen.setSizes({ rows: MODEL_2.rows, cols: MODEL_2.cols }, model);
    // Explicit, unconditional `clear()` for the same reason as `handleBind`: `ctlr_erase`
    // clears before it checks whether the size changed (ctlr.c:552 precedes the
    // early-return at :565-567), so an UNBIND reverting to a default size that happens to
    // match the current one must still erase.
    //
    // `clear(true)`, for the same reason as `handleBind`'s: UNBIND reaches `ctlr_erase(false)`
    // too (`Common/telnet.c:2762`), which always runs `ctlr_clear(true)` and so snaps a
    // screen that has data (`Common/ctlr.c:552`, :2693-2700). Clear before resize, same
    // ordering as `handleBind` and `execute.ts`'s EraseWrite, so `useDefaultSize()`'s
    // `allocate()` cannot discard the data ahead of the snapshot.
    this.screen.clear(true);
    this.screen.useDefaultSize();
    this.bound = false;
    this.pendingBindRecord = undefined;
    this.clearNoBindTimer();
    this.emit('screen');
  }

  /**
   * Start the no-BIND deadline, unless one is already running.
   *
   * NOT restarted per record: the deadline is "how long since the host should have
   * bound", and re-arming on every pre-BIND write would let a chatty host defer it
   * forever -- which is the hang, arrived at by a different route.
   *
   * NOT `.unref()`'d -- checked against every other timer in this repo
   * (`grep -rn 'setTimeout\|\.unref('`) and none of them call `.unref()` either: the
   * TUI's ESC timer (`app.ts:534,544`) and the web gateway's grace timer
   * (`web/src/sessions.ts:109`) both stay ref'd and instead rely on an explicit
   * `clearTimeout` reaching every teardown path, exactly the discipline
   * `forgetTn3270e` already applies here. That is precedent, not just a tie-breaker:
   * `app.ts:303`'s comment on the ESC timer names the same failure mode this task's
   * plan cites -- a ref'd timer holds the event loop open for its own duration after
   * `restore()` -- and that codebase's answer was `clearTimeout` on every exit path,
   * not `.unref()`.
   *
   * Ref'd is also the behaviorally correct choice on its own terms, not merely the
   * consistent one: this timer's whole job is to recover a frame the operator cannot
   * otherwise see once the host goes quiet. A CLI script whose only outstanding work
   * is this timeout is precisely the case where staying alive to paint that frame is
   * wanted, not a leak to suppress -- `.unref()` would let such a process exit right
   * out from under its own recovery. Nothing here holds the loop open longer than
   * `NO_BIND_TIMEOUT_MS`, and `forgetTn3270e()` clears it on every path that ends a
   * negotiation (a clean `disconnect()`, our own backoff, or the host withdrawing
   * option 40), so an interactive front end that tears down normally never waits out
   * the 5s regardless.
   */
  private armNoBindTimer(): void {
    if (this.noBindTimer !== undefined) return;
    this.noBindTimer = setTimeout(() => {
      this.noBindTimer = undefined;
      const held = this.pendingBindRecord;
      this.pendingBindRecord = undefined;
      // TRACED BEFORE EXECUTING, so the trace shows the cause ahead of its effect
      // even if executing throws.
      this.trace.note(
        `no BIND within ${NO_BIND_TIMEOUT_MS}ms; executing the retained record at our own geometry`);
      if (held !== undefined) this.executeRecord(held.body, held.wants);
    }, NO_BIND_TIMEOUT_MS);
  }

  /**
   * Send a TN3270E RESPONSE message (RFC 2355 §10.4.1).
   *
   * `seq` is COPIED from the message being answered rather than generated, and this
   * deliberately does not go through sendInbound(): a response must not consume one
   * of our outbound sequence numbers, or our numbering drifts out of step with what
   * the host is acknowledging.
   *
   * A no-op when RESPONSES was not agreed. A server asking for a response on such a
   * session is out of spec, and answering would put a message on the wire it has no
   * parser for.
   */
  private sendResponse(seq: number, positive: boolean, sense: number): void {
    if (!this.e?.agreed.includes(Tn3270eFunc.RESPONSES)) return;
    const header = encodeHeader({
      dataType: Tn3270eDataType.RESPONSE,
      requestFlag: 0,
      responseFlag: positive
        ? Tn3270eResponseFlag.POSITIVE_RESPONSE
        : Tn3270eResponseFlag.NEGATIVE_RESPONSE,
      seq,
    });
    const msg = new Uint8Array(header.length + 1);
    msg.set(header, 0);
    msg[header.length] = sense;
    this.telnet?.sendRecord(msg);
  }

  /**
   * Answer one DFT frame.
   *
   * A frame arriving with no transfer in flight is IGNORED, matching x3270's
   * `ft_state == FT_NONE` early return (`ft_dft.c:97-100`). It must not throw: a
   * host can send one at any time, and `handleRecord` rethrows non-protocol
   * errors as our own bug, which drops the connection. That would make an
   * unexpected frame a remotely-triggerable disconnect — the same shape as the
   * gateway kill the keypad branch's task ordering created.
   */
  private handleTransferData(payload: Uint8Array): void {
    const transfer = this.dft;
    if (transfer === undefined) {
      this.trace.note('SF_TRANSFER_DATA with no transfer in progress, ignored');
      return;
    }
    let step;
    try {
      step = transfer.handle(payload);
    } catch (err) {
      // A malformed frame ends the TRANSFER, never the session -- the rule CUT
      // already follows. Without this catch a DftFrameError would escape into
      // handleRecord and drop the connection.
      this.trace.note(`DFT frame rejected: ${err instanceof Error ? err.message : String(err)}`);
      this.dft = undefined;
      this.dftBuffer = undefined;
      this.emit('transferEnd');
      return;
    }
    // Trace BEFORE the reply, so the log reads in the order things happened.
    // Without this the `unsupported` field would be dead code and an
    // unimplemented request type would be an unexplainable stall with an empty
    // log -- x3270 logs `Unsupported(0x%04x)` for exactly this reason.
    if (step.unsupported !== undefined) {
      this.trace.note(
        `DFT request type 0x${step.unsupported.toString(16).padStart(4, '0')} not implemented`);
    }
    if (step.reply !== undefined) this.sendInbound(step.reply);
    if (step.done !== undefined) {
      this.dft = undefined;
      this.dftBuffer = undefined;
      this.emit('transferEnd');
      return;
    }
    // ONE PER ACCEPTED FRAME, and ONLY when the transfer is still running -- a `done` frame has
    // already emitted `transferEnd` above and returned, so a front end never sees progress after
    // the ending. See `SessionEvent` for why this event exists at all: without it a DFT transfer
    // is silent, and a silent transfer was being killed at 30 seconds by CUT's stall detector.
    this.emit('transferProgress');
  }

  /**
   * Send one inbound record, adding the TN3270E header when the session has one.
   *
   * THE HEADER IS PREPENDED AND THE WHOLE THING HANDED TO sendRecord, so it flows
   * through the existing doubleIac(). RFC 2355 §8.1.4 requires a 0xff inside
   * SEQ-NUMBER to be doubled, and doing it this way satisfies that by construction
   * rather than with a second escaping implementation that could drift out of step
   * with the first. Writing the header separately would put a bare 0xff on the wire
   * once the counter passes 255 and desynchronise the host's telnet parser
   * mid-record, which presents as a hang rather than an error.
   */
  private sendInbound(payload: Uint8Array): void {
    if (!this.inTn3270e()) {
      this.telnet?.sendRecord(payload);
      return;
    }
    const header = encodeHeader({
      dataType: Tn3270eDataType.DATA_3270,
      requestFlag: 0,
      responseFlag: Tn3270eResponseFlag.NO_RESPONSE,
      seq: this.eSeq,
    });
    const framed = new Uint8Array(header.length + payload.length);
    framed.set(header, 0);
    framed.set(payload, header.length);
    // Advance only when RESPONSES was agreed. §8.1.4: otherwise the field "should
    // always be set to 0x0000". x3270 gates the increment the same way
    // (telnet.c:3350), and masks to 15 bits.
    if (this.e?.agreed.includes(Tn3270eFunc.RESPONSES)) {
      this.eSeq = (this.eSeq + 1) & 0x7fff;
    }
    this.telnet?.sendRecord(framed);
  }

  private programCheck(code: number, why: string): void {
    this.oia.programCheck(code);
    this.oia.waitingForHost = false;
    this.trace.note(`program check ${code}: ${why}`);
    this.emit('screen');
  }

  /**
   * A host-initiated read. It carries the PENDING AID — the key the operator last pressed,
   * or 0x60 if none — which is how a host that polls with Read Modified learns about a
   * keypress on its own schedule. See `pendingAid`.
   */
  private answerRead(kind: 'ReadBuffer' | 'ReadModified' | 'ReadModifiedAll'): void {
    // DFT SHORT-CIRCUIT. x3270 does this at BOTH read sites -- ctlr.c:760 in
    // ctlr_read_modified and ctlr.c:986 in ctlr_read_buffer -- returning
    // immediately when the AID is AID_SF. (The design spec cites :761 and :987;
    // the actual lines are one lower, verified.) Ours is one function, so one guard
    // covers both, and the `all` variant comes free.
    //
    // Guarded on there being a RETAINED FRAME, not merely on a transfer being in
    // flight: a DOWNLOAD retains nothing and must still answer an ordinary read.
    //
    // The retained BYTES are replayed rather than asking the engine for a frame.
    // That is what makes a replay idempotent -- re-deriving would consume more
    // source and hand the host the NEXT chunk, corrupting the file while both reads
    // appeared to succeed.
    //
    // OMITTING THIS STALLS UPLOADS ONLY. A download never reaches here, so the
    // whole receive path passes with this missing -- which is exactly why it is
    // its own task, and why deleting it reddens only the two replay tests.
    const retained = this.dft?.retainedFrame;
    if (retained !== undefined) {
      this.trace.note('Read Modified during a DFT upload: replaying the retained frame');
      this.sendInbound(retained);
      return;
    }
    // THE PENDING AID, not a hardcoded 0x60: x3270 passes its `aid` global to all three
    // reads (ctlr.c:635, :641, :647). When no key has been pressed this IS 0x60, so the
    // no-keypress case is unchanged — what changes is that a poll after a keypress now
    // names the key, and that a short-read AID reaches buildReadModified's short-read
    // branch. NOT consumed by the read: a polling host may read repeatedly and must get
    // the same answer until it writes. See `pendingAid`.
    const payload = kind === 'ReadBuffer'
      ? buildReadBuffer(this.screen, this.pendingAid)
      : buildReadModified(this.screen, this.pendingAid, kind === 'ReadModifiedAll');
    this.sendInbound(payload);
  }

  /**
   * Answer a Read Partition (Query or Query List) with our capabilities, then
   * lock the keyboard.
   *
   * Deliberately does NOT touch the screen or the cursor: a Query is a question
   * about the device, not a write to it. That holds for a Query List too —
   * p. 5-53's step list (pages.txt:6413-6427) treats the two identically apart
   * from which replies go inbound, and nowhere among its seven steps is a buffer
   * change.
   *
   * It DOES touch the keyboard, which is step 1 of Read Partition processing,
   * GA23-0059 p. 5-53 (pages.txt:6413): "1. The enter-inhibit condition is
   * raised." The host has frozen the screen pending its own next write, and
   * until that arrives the operator must not type into it. x3270 raises it in
   * query_reply_end (Common/sf.c:926-930), which is the whole function:
   *
   *     net_output();
   *     kybd_inhibit(true);
   *
   * REPLY FIRST, THEN INHIBIT, matching that ordering exactly. The manual's own
   * step list is the other way round — the inhibit is step 1 and step 5 says
   * that for a Query "a / set of Query Replies is transmitted inbound"
   * (pages.txt:6420-6421, the slash marking the OCR line break) — but
   * the two are indistinguishable from outside, because sendRecord neither
   * consults the keyboard state nor yields, and x3270's concrete ordering is
   * the better guide for anyone diffing the two clients. What would be a real
   * bug is the reverse of what we do: raising it first through a path that
   * checked the lock before transmitting would swallow our own reply.
   *
   * `this.telnet?.` and not a throw, matching answerRead: both are reached only
   * from handleRecord, which the telnet layer itself calls, so a missing telnet
   * means the transport went away mid-record and there is nowhere to send. The
   * throwing convention belongs to the operator-initiated senders (sendAID,
   * sendAttn), where a caller is present to be told.
   *
   * Note the inhibit is raised even on that transport-gone path. That is
   * correct: the host asked and the screen is frozen whether or not our answer
   * reached it, and a session whose socket has just vanished is not one to
   * unlock a keyboard over.
   */
  private answerQuery(request: QueryRequest): void {
    // The DEFAULT size and the ALTERNATE size, NOT the current one. A host that
    // asks while we happen to be in alternate mode must still be told what the
    // default is, and `screen.rows` is whichever mode we are in right now --
    // reading it here would make the reply depend on the moment it was asked.
    const geometry = {
      rows: this.screen.defaultSize.rows,
      cols: this.screen.defaultSize.cols,
      alternate: this.screen.alternateSize,
    };
    // buildReply, not buildQueryReply: it applies the REQTYP rules and the
    // always-send-Summary rule in one place.
    //
    // It CAN throw a RangeError, on a reserved REQTYP (B'11'), and handleRecord
    // does not catch that — it rethrows non-protocol errors as "our own bug",
    // which drops the connection. A host must not be able to trigger that, so
    // the reserved value is screened out in stream/sf.ts queryListRequest before
    // it ever becomes an sfReply. The throw is an unreachable assertion, and
    // there are tests at both levels pinning that.
    // DDM is appended rather than living in DEFAULT_CAPABILITIES because it is a flag
    // the caller can turn OFF (`-ddm off`; see SessionOptions.ddm), not because it
    // defaults off -- it has defaulted on since 2026-09-29, below. Appending keeps the
    // list in ascending QCODE
    // order for every subset (0x95 < 0xa6 only by luck of where it lands, so
    // insert before Implicit Partition rather than at the end) -- wire order is
    // list order, and matching x3270's ascending order is what makes captures
    // comparable. buildReply then applies the REQTYP rules to whichever list it
    // is given, so no other code changes.
    // THE IN-FLIGHT TRANSFER'S SIZE WINS, falling back to the session default when no
    // transfer is running -- x3270's own precedence, `do_qr_ddm` reading
    // `ftc->dft_buffersize` or `set_dft_buffersize(0)` (`sf.c:890-897`). This is the read
    // half of what makes the advertised and chunked sizes one number; see `dftBuffer`.
    // `!== false`, NOT truthiness: the default is ON as of 2026-09-29 and absent must mean
    // on, while `-ddm off` must mean off. Written the same way in `ddmAdvertised`, and the
    // two MUST agree -- a front end tells the operator "DDM was not advertised" from that
    // getter, so a polarity mismatch would produce advice that contradicts the wire.
    const base = withCharacterSets(DEFAULT_CAPABILITIES, this.codePage.cgcsgid);
    const capabilities = this.opts.ddm !== false
      ? withDdm(base, this.dftBuffer ?? this.opts.dftBufferSize)
      : base;
    this.sendInbound(buildReply(request, capabilities, geometry));
    // enterInhibit, not inhibit(EnterInhibit): it yields to a stronger inhibit
    // already in force. Before the host's first write that is
    // AwaitingFirstWrite — the case TSO produces, since it queries before
    // writing — and demoting it there would narrow the release rule from "any
    // write, or a WCC keyboard-restore" to "any write". See Oia.enterInhibit.
    this.oia.enterInhibit();
  }

  /**
   * The one route by which an OPERATOR action -- a key, a keypad button, or a CLI keyboard
   * action -- reaches the keyboard or the host. Everything else (`sendAID`, `sendAttn`,
   * `sysreq`, `Keyboard`'s own methods) stays directly callable for INTERNAL callers, chiefly
   * a CUT transfer driver's AIDs, which x3270 tests separately for the keyboard lock and which
   * must never sit behind an operator's typeahead queue.
   *
   * x3270's `enq_xta` (Common/kybd.c:270-330) in order, AMENDED 2026-11-19 after the final
   * review (steps 2a and 4a are new; everything else is unchanged):
   *
   *  1. Explicit Reset is handled FIRST, before every lock test and even before the
   *     not-connected check -- x3270's `Reset_action` calls `do_reset(true)`
   *     unconditionally, with no `kybdlock` test anywhere in it: Reset is how an operator
   *     ESCAPES a lock, not an action a lock can defer or drop. `do_reset` (kybd.c
   *     ~2010-2060), in order: a non-empty typeahead queue is flushed and nothing else
   *     happens -- the "half reset"; a SECOND Reset, with the queue now empty, does the
   *     rest. Otherwise, not connected: insert mode off, nothing else (there is no lock to
   *     clear). Otherwise: insert mode off (the `alwaysInsert` default) and the lock
   *     cleared, as `Keyboard.reset()` already did before this task.
   *
   *     NOT EXTENDED TO CLEAR `transferring` (final review #3), even though an explicit
   *     Reset with the queue already empty mirrors `do_reset`'s `kybdlock_clr(~KL_BID)`,
   *     which clears KL_FT along with every other bit (kybd.c ~2053-2055). `transferring`
   *     here is not a kybdlock bit at all -- it is a flag a CUT transfer DRIVER owns
   *     (`cli/src/runner.ts`, `frontend/src/transferRun.ts`), set and cleared on ITS OWN
   *     schedule, independent of `oia.keyboard`. Clearing it from here would desynchronize
   *     Session from that driver: the driver would still be mid-transfer, expecting more
   *     CUT frames, while `run` now let operator keys straight through again -- reopening
   *     exactly the corruption final review #3 exists to close, this time via Reset instead
   *     of an ordinary keystroke between frames. An operator who wants out of a stuck
   *     transfer cancels it (which clears `transferring` through the driver's own path);
   *     Reset here only ever flushes the queue and clears `oia.keyboard`, as before.
   *  2. Not connected (every other action): drop. (The reconnect-on-Enter divergence
   *     lives in `applyAction`, above this.)
   *  2a. (final review #2) `attn`, and `sysreq` on a session that completed TN3270E
   *      negotiation, perform IMMEDIATELY from here on, bypassing every rule below --
   *      the typeahead queue, the operator-error drop, the transfer drop and the
   *      connection-mode gate alike. `Attn_action` (kybd.c:978-1002) never tests
   *      `kybdlock` at all ("Sends IP, regardless"), and `SysReq_action`'s `IN_E` arm
   *      (kybd.c:2849-2870) calls `net_abort()` with no lock test either -- only the
   *      classic (non-E) arm goes through `key_AID` and is subject to every rule below,
   *      which is why the bypass only names `sysreq` when `inTn3270e()`. `perform`
   *      itself is unconditional for `sysreq` too (it never consults `isInhibited()`),
   *      and `sendAttn`/`sysreq` already carry their OWN E/bound and function-negotiated
   *      checks -- this is only about which keys skip `run`'s OWN lock bookkeeping, not
   *      about what ends up on the wire.
   *  2b. (final review #4) Mirrors x3270's `!IN_3270 && !IN_NVT && !IN_SSCP` test
   *      (kybd.c:276-279): drop rather than queue unless the session is far enough into
   *      negotiation to be a session at all. `isConnected()` alone is not that test --
   *      it is true from the moment the socket opens, which is x3270's `TELNET_PENDING`,
   *      a HALF-connected state neither `IN_3270` nor `IN_NVT` nor `IN_SSCP` covers
   *      (`cPCONNECTED`/`cIN_3270`/etc., include/globals.h:279-296) -- and stays true
   *      through a TN3270E session that completed DEVICE-TYPE/FUNCTIONS but never saw a
   *      BIND, x3270's `CONNECTED_UNBOUND`, which `cIN_3270` also excludes (it names only
   *      `CONNECTED_3270`, `CONNECTED_TN3270E` and `CONNECTED_SSCP`). `isTypingAllowed()`
   *      (below) encodes the surviving half of that OR for this codebase: it implements
   *      no NVT mode (`telnet.ts`'s `is3270Mode` comment, "Stage 1 implements no NVT-mode
   *      local echo") and no SSCP-LU mode (`handleRecord` traces SSCP-LU-DATA as "not
   *      implemented, dropped" -- there is no SSCP state to be IN), so only the 3270 half
   *      is real: `is3270Mode()` once BINARY+EOR are agreed (classic) or negotiation
   *      completes (TN3270E), AND -- the part `is3270Mode()` alone does not cover --
   *      `bound` once the session is TN3270E AND negotiated the BIND-IMAGE function,
   *      since `is3270Mode()` returns true the moment negotiation finishes, which is
   *      `CONNECTED_UNBOUND` rather than `CONNECTED_TN3270E` only on THAT combination
   *      (`check_in3270`, Common/telnet.c:3038-3055; see `isTypingAllowed`'s own
   *      comment for the other half, where BIND-IMAGE was never agreed at all).
   *  3. No lock: perform now.
   *  4. Operator-error lock (`oia.isOperatorError()`): `KYBDLOCK_IS_OERR` is checked
   *     before the host-lock branch below -- an OERR bit present alongside a host lock
   *     drops rather than queues (`enq_xta`'s own first test). `OERR_CLEARS` members
   *     (`tab`, the arrows, `home`, `eraseEOF`, `eraseInput`) clear the error and run as
   *     `perform` would on an unlocked keyboard (`OERR_CLEAR_OR_ENQ`, kybd.c:146-157);
   *     everything else -- typed characters, `backspace`, `delete`, `newline`, `dup`,
   *     `fieldMark`, the AIDs, `sysreq` (classic), `insert` -- is dropped with the alarm,
   *     because x3270's `key_Character` tests `kybdlock` unconditionally and is not
   *     wrapped in `OERR_CLEAR_OR_ENQ` (kybd.c:1200-1208 vs :146-157): an operator error
   *     is the operator's to clear with a cursor move or Reset, not with another
   *     keystroke of the same kind that caused it. (`attn` and an E `sysreq` never reach
   *     this branch at all any more -- see 2a.)
   *
   *     OUR OIA HOLDS ONE KEYBOARD STATE, so x3270's "operator error raised while a host
   *     lock is also up" (two bits at once) cannot arise here -- `isOperatorError()` is
   *     only ever true when `isInhibited()` is true for THAT reason, never alongside a
   *     host lock. `oia.reset()` below is therefore safe to call unconditionally in this
   *     branch: it cannot un-lock a host lock that coexists with the OERR state, because
   *     none ever does. Modeled as a comment rather than a second bit, which is why.
   *
   *     A QUEUED ACTION RAISING A NEW OPERATOR ERROR IS `drainTypeahead`'s OWN CONCERN,
   *     not this branch's: see that method's doc comment (final review #1).
   *  5. Host lock: during a transfer, drop with the alarm (`KL_FT`); otherwise queue.
   *     MOVED AHEAD OF STEP 3 (final review #3): in x3270, `KL_FT` is a kybdlock bit like
   *     any other, so a transfer locks the keyboard for EVERY operator key reaching
   *     `enq_xta`, including one pressed while `oia.keyboard` itself reads Unlocked
   *     between two CUT frames (the frames restore the keyboard with their own WCC, same
   *     as any other write) -- testing `!isInhibited()` first let such a key take the
   *     fast path at step 3 and run immediately, corrupting the transfer. Checking
   *     `transferring` before step 3 closes that: every operator key drops with the
   *     alarm for the whole transfer, locked or not, except the two that bypassed
   *     everything already at 2a.
   */
  run(action: KeyAction): RunResult {
    if (action.kind === 'reset') {
      // THE HALF RESET, checked whether or not we are connected: a disconnect already
      // empties the queue (`handleClose`), so the two can never both be true, but the
      // ORDER mirrors `do_reset`'s own (flush first, unconditionally) rather than
      // asserting that they are mutually exclusive.
      if (this.typeahead.length > 0) {
        this.typeahead.length = 0;
        this.oia.typeahead = false;
        return 'done';
      }
      this.keyboard.setInsertMode(false);
      if (this.isConnected()) this.keyboard.reset();
      return 'done';
    }
    if (!this.isConnected()) return 'dropped';
    if (action.kind === 'attn' || (action.kind === 'sysreq' && this.inTn3270e())) {
      return this.perform(action);
    }
    if (!this.isTypingAllowed()) return 'dropped';
    if (this.transferring) {
      this.emit('alarm');
      return 'dropped';
    }
    if (!this.oia.isInhibited()) return this.perform(action);
    if (this.oia.isOperatorError()) {
      if (!OERR_CLEARS.has(action.kind)) {
        this.emit('alarm');
        return 'dropped';
      }
      this.oia.reset();
      return this.perform(action);
    }
    this.typeahead.push(action);
    this.oia.typeahead = true;
    return 'queued';
  }

  /**
   * Mirrors x3270's `!IN_3270 && !IN_NVT && !IN_SSCP` test in `enq_xta` (kybd.c:276-279):
   * drop rather than queue unless the session is far enough into negotiation to be a
   * session at all. See `run`'s doc comment, step 2b, for why `isConnected()` alone is
   * not this test and why NVT/SSCP do not need their own branch here.
   */
  private isTypingAllowed(): boolean {
    if (!this.is3270Mode()) return false;
    // `is3270Mode()` is true the moment TN3270E negotiation completes, which is x3270's
    // `CONNECTED_UNBOUND` ONLY when the host also agreed the BIND-IMAGE function
    // (`bindImageGranted()`) -- `check_in3270` (Common/telnet.c:3038-3055): a host that
    // never agreed BIND-IMAGE makes `tn3270e_submode` jump straight to `E_3270` the
    // moment negotiation completes ("If the host does not support BIND_IMAGE, then we
    // must go straight to 3270 mode", telnet.c:2334-2339), landing on `CONNECTED_TN3270E`
    // -- `IN_3270` -- with no BIND wait at all, exactly as `handleRecord`'s own
    // `bindImageGranted() && !this.bound` gate already treats it (a session that never
    // negotiated the function skips the pending-BIND branch entirely). Only when the
    // function WAS agreed does `CONNECTED_UNBOUND` -- not yet `IN_3270` -- persist until
    // an actual BIND arrives.
    if (this.inTn3270e() && this.bindImageGranted() && !this.bound) return false;
    return true;
  }

  /**
   * The immediate operation: `Keyboard`'s methods and the AID senders, with NO lock logic of
   * its own. `run` calls this once a lock has already been found absent (or, for a drained
   * action, just lifted); `drainTypeahead` calls it directly for the same reason.
   *
   * Every kind maps to the method `applyAction` uses today, so this task changes no front-end
   * behavior -- only where the call comes from.
   */
  private perform(action: KeyAction): RunResult {
    const k = this.keyboard;
    switch (action.kind) {
      case 'type': return k.typeString(action.text) ? 'done' : 'refused';
      case 'enter': this.sendAID(AID.ENTER); return 'done';
      case 'clear': this.sendAID(AID.CLEAR); return 'done';
      case 'pf': this.sendAID(pfAID(action.n)); return 'done';
      case 'pa': this.sendAID(paAID(action.n)); return 'done';
      // UNREACHABLE THROUGH `run`/`drainTypeahead`: Reset is handled at the very top of
      // `run`, before anything that could call `perform` with it, and is therefore never
      // queued either. Kept so the switch stays exhaustive over every `KeyAction['kind']`
      // and so a DIRECT `perform` caller (there are none today) still gets Reset's plain
      // effect rather than a silent no-op.
      case 'reset': k.reset(); return 'done';
      case 'up': k.up(); return 'done';
      case 'down': k.down(); return 'done';
      case 'left': k.left(); return 'done';
      case 'right': k.right(); return 'done';
      case 'home': k.home(); return 'done';
      case 'tab': k.tab(); return 'done';
      case 'backTab': k.backTab(); return 'done';
      case 'newline': k.newline(); return 'done';
      case 'backspace': k.backspace(); return 'done';
      case 'delete': k.deleteChar(); return 'done';
      case 'eraseEOF': k.eraseEOF(); return 'done';
      case 'eraseInput': k.eraseInput(); return 'done';
      case 'dup': return k.dup() ? 'done' : 'refused';
      case 'fieldMark': return k.fieldMark() ? 'done' : 'refused';
      case 'insert': k.setInsertMode(true); return 'done';
      case 'toggleInsert': k.setInsertMode(!k.insertMode); return 'done';
      case 'attn': this.sendAttn(); return 'done';
      case 'sysreq': this.sysreq(); return 'done';
      // ADDED (Task 10): the CLI's `BackSpace()`, s3270's non-destructive cursor-left
      // (`BackSpace_action`, kybd.c:2285) -- see `KeyAction`'s own comment on this kind for
      // why it is not simply `{ kind: 'left' }`. The physical motion is identical to Left's
      // (`k.left()`); only the lock classification in `run` differs, via `OERR_CLEARS`.
      case 'backSpaceLeft': k.left(); return 'done';
      // x3270's `CursorSelect_action` (kybd.c:2988-3003) once `run` has dealt with the lock.
      // Its outcome is discarded: CursorSelect returns true whatever lightpen_select did.
      case 'cursorSelect': this.lightpenAt(this.screen.cursor); return 'done';
      default: return action satisfies never;
    }
  }

  /**
   * x3270's `while (run_ta())`, called from `ps_process()` at the end of `ctlr_write`
   * (Common/ctlr.c:2189, the loop itself at :2654) -- i.e. after a 3270 DATA WRITE ONLY.
   * Called from `executeRecord`, the one place in `handleRecord` that parses and applies a
   * write; the SSCP-LU-DATA, NVT-DATA, RESPONSE and PRINT-EOJ paths return before reaching
   * it, and BIND/UNBIND (which are not writes either) do not call it directly -- a BIND that
   * released a retained pre-BIND record reaches it THROUGH that record's own `executeRecord`
   * call, exactly as a live write would.
   *
   * Runs queued actions oldest-first through `perform` -- the same immediate path an unlocked
   * `run` takes -- for as long as the keyboard stays unlocked and the queue is non-empty. A
   * drained AID locks the keyboard again (`sendAID`'s `SystemWait`), so the loop stops there
   * and whatever follows waits for the next unlock, exactly as `run`'s own queueing would have
   * left it.
   *
   * ONE trailing `'screen'` event for however many actions ran, not one per action: a front
   * end repaints on 'screen' and a burst of drained keystrokes is one user-visible update, not
   * several. `executeRecord` emits its OWN 'screen' for the write itself regardless of whether
   * anything drains, so a write that unlocks and drains something fires 'screen' twice --
   * once for the host's write, once for the drain -- which is the same two-events-for-two-
   * causes shape as `sendAID(AID.CLEAR)`'s separate screen clear.
   *
   * AN OPERATOR ERROR RAISED BY A DRAINED ACTION FLUSHES WHATEVER IS STILL QUEUED BEHIND IT
   * (final review #1): x3270's `operator_error` calls `flush_ta()` UNCONDITIONALLY, the same
   * call it uses to set the OERR lock itself (`kybdlock_set`, `flush_ta`, Common/kybd.c:
   * 750-755) -- an operator error is not merely a reason to stop THIS iteration, it is a
   * reason to abandon the rest of the queue, because whatever is behind it was typed against
   * a screen state the operator has not seen corrected yet. Without this, a queued Enter
   * behind a queued `type` that lands on a protected field would sit in the queue past the
   * error, and fire as a stale AID the next time something unlocks the keyboard -- which
   * could be an unrelated later write, long after the operator moved on.
   *
   * THIS IS THE ONE PLACE THAT NEEDS IT, not `run`'s own OERR branch too: that branch only
   * ever runs with the queue already empty, because the OERR state cannot arise while
   * something sits queued except by passing through here first -- `run`'s fast and queueing
   * paths never raise an OERR while leaving items behind. (That once rested on "the fast path
   * requires the queue already empty to be unlocked at all", which the delayed drain made false:
   * for `TYPEAHEAD_DRAIN_MS` after a restoring write the keyboard reads unlocked with the queue
   * still full, and a key `run` gets in that window takes the fast path ahead of the queue --
   * and, if it raises an OERR, the drain finds the lock and leaves the queue standing behind
   * it. A known gap, not fixed; `lightpenSelect` refuses in that window.) So checking once,
   * right after the action that could have raised it, covers every path -- not an Oia-level hook,
   * because the queue (`this.typeahead`) lives on Session, not Oia; `Oia.isOperatorError()` is
   * read here, not duplicated.
   */
  private drainTypeahead(): void {
    let ran = false;
    while (this.typeahead.length > 0 && !this.oia.isInhibited()) {
      const next = this.typeahead.shift()!;
      this.oia.typeahead = this.typeahead.length > 0;
      try {
        this.perform(next);
      } catch {
        // As applyAction's own catch-all: a throwing key (an out-of-range `pf`/`pa`, the
        // only `perform` case that can throw) does nothing rather than crashing the drain
        // and stranding the rest of the queue undrained.
      }
      ran = true;
      if (this.oia.isOperatorError() && this.typeahead.length > 0) {
        this.typeahead.length = 0;
        this.oia.typeahead = false;
      }
    }
    if (ran) this.emit('screen');
  }

  /**
   * Operator pressed a key that generates an AID.
   *
   * THE BYTE IS CHECKED, and that check is the backstop for a defect that reached a live host: an
   * out-of-range `PF_AIDS[n - 1]!` is `undefined`, and `buildReadModified`'s `Uint8Array.from`
   * coerces that to **0**, so a bogus `0x00` AID went to a mainframe and locked the keyboard.
   * `pfAID`/`paAID` fix the callers; this makes the bad byte unsendable by any caller written later.
   *
   * Checked BEFORE the connected test, so the diagnosis does not depend on whether a socket happens
   * to be open: a caller passing a nonsense AID has a bug either way, and hearing 'not connected'
   * first would send them looking at the transport.
   */
  sendAID(aid: number): void {
    if (!VALID_AIDS.has(aid)) {
      throw new RangeError(`${aid} is not an AID byte; use AID, pfAID(n) or paAID(n)`);
    }
    if (this.telnet === undefined) throw new Error('not connected');

    // EVERY AID TURNS INSERT MODE OFF (the `alwaysInsert` default, off), not only Enter
    // and not only an operator one: `key_AID` -- the function this method IS -- calls
    // `insert_mode(toggled(ALWAYS_INSERT))` before anything else it does (kybd.c:920,
    // ahead of the `aid = aid_code` two lines below). That includes a CUT transfer
    // driver's own AIDs (`sendAID` stays directly callable for them; see `run`'s doc
    // comment), because x3270 draws no such exception either -- `key_AID` has none.
    this.keyboard.setInsertMode(false);

    // RECORDED BEFORE IT IS SENT, and it OUTLIVES this record. x3270 does both in two
    // adjacent lines -- `aid = aid_code; ctlr_read_modified(aid, false);` (kybd.c:922-923)
    // -- so the byte is not merely an argument to this transmission: it is the answer to
    // any host-initiated read that arrives before the host's next write. See `pendingAid`.
    this.pendingAid = aid;

    const payload = buildReadModified(this.screen, aid, false);
    this.sendInbound(payload);

    // The Clear key blanks the buffer locally as well as telling the host.
    if (aid === AID.CLEAR) {
      // `snap = true`: the Clear key is one of x3270's screen-trace triggers, `ctlr_clear(true)`
      // called from `Clear_action` (Common/kybd.c:2894) before `key_AID(AID_CLEAR)` three lines
      // later. A screen already blank (e.g. a second Clear in a row) records nothing -- `clear`'s
      // own `snap && this.hasData()` guard.
      this.screen.clear(true);
      this.emit('screen');
    }

    // Any AID locks the keyboard until the host restores it. A short read is no
    // exception: the host still owns the next move, and buildReadModified
    // already decides what a short read puts on the wire.
    this.oia.waitingForHost = true;
    this.oia.inhibit(KeyboardState.SystemWait);
  }

  /**
   * THE MOUSE'S LIGHT PEN, x3270's `MouseSelect` (x3270/xkybd.c:106-124): refused while the
   * keyboard is locked, then `lightpen_select` at `addr`. `MouseSelect` itself tests only
   * `kybdlock` and `IN_NVT`; "not connected" and "not in 3270 mode" are how that reads here,
   * because x3270's `KL_NOT_CONNECTED` and `KL_AWAITING_FIRST` are kybdlock bits
   * (include/kybd.h:40-41) while our OIA has no such state, and this codebase has no NVT or
   * SSCP mode (see `run`'s doc, step 2b), so `isTypingAllowed()` is the whole mode test.
   *
   * A TRANSFER COUNTS AS LOCKED: in x3270 `KL_FT` is a kybdlock bit (include/kybd.h:48), and
   * our OIA can read Unlocked between two CUT frames (see `run`'s doc, step 5). Refused, not
   * queued, as `MouseSelect` refuses: a click is aimed at what the screen shows now.
   *
   * SO DOES A NON-EMPTY TYPEAHEAD QUEUE. x3270's queue is non-empty only while `kybdlock` is set:
   * its actions call `enq_ta` only under a lock (`CursorSelect_action`'s, Common/kybd.c:
   * 2994-2996), and `ps_process` drains the queue as the lock lifts (Common/ctlr.c:2652-2655),
   * so `MouseSelect`'s kybdlock test covers it. Ours drains `TYPEAHEAD_DRAIN_MS` after the unlock (see `drainTimer`), and a press in
   * that window would otherwise send its AID ahead of keys the operator typed first.
   *
   * The keyboard's Cursor Select does NOT come here: it goes through `run`, which queues it as
   * x3270's `CursorSelect` does.
   *
   * NO 'screen' EVENT for the `?`/`>` rewrite, by the codebase's own rule for local edits: a
   * typed character emits none either, and each front end repaints unconditionally after it
   * applies an operator action (web/src/main.ts's `applyAction` handler says why). A caller
   * of this method owes the same repaint.
   */
  lightpenSelect(addr: number): LightpenOutcome {
    if (!this.isConnected()) return { kind: 'refused', reason: 'not connected' };
    if (!this.isTypingAllowed()) return { kind: 'refused', reason: 'not in 3270 mode' };
    if (this.transferring || this.oia.isInhibited() || this.typeahead.length > 0) {
      return { kind: 'refused', reason: 'keyboard locked' };
    }
    return this.lightpenAt(addr);
  }

  /**
   * `lightpen_select` (Common/kybd.c:2906-2982), without its DBCS branch. No lock logic: the
   * caller has already decided the keyboard is free.
   */
  private lightpenAt(addr: number): LightpenOutcome {
    const s = this.screen;
    const field = s.fieldAt(addr);
    // FA_IS_SELECTABLE (include/3270ds.h:219-224): the two detectable intensities. An unformatted
    // screen is never selectable: x3270's `find_field_attribute` returns -1 there, and
    // `ea_buf[-1]` is a dummy `FA_PRINTABLE | FA_MODIFY`, intensity 00 (Common/ctlr.c:219).
    const intensity = field === null ? -1 : field.attr & FA.INTENSITY;
    if (field === null || (intensity !== FA.INT_NORM_SEL && intensity !== FA.INT_HIGH_SEL)) {
      this.emit('alarm');
      return { kind: 'bell', reason: 'not selectable' };
    }
    // The cell after the attribute, EVEN WHEN IT IS THE NEXT ATTRIBUTE (a zero-length field), as
    // x3270's `INC_BA(designator)` does. An attribute cell's character is always 0x00
    // (`setFieldAttribute`, as x3270's `ctlr_add_fa`), so such a field reaches only the Select
    // arm, which writes no character: nothing can overwrite the next attribute.
    const designator = field.start;
    switch (s.cellAt(designator).ebcdic) {
      case EBCDIC_GREATER:
        s.setChar(designator, EBCDIC_QUESTION);
        s.clearMDT(field.attrAddr);
        return { kind: 'toggled', designator: '?' };
      case EBCDIC_QUESTION:
        s.setChar(designator, EBCDIC_GREATER);
        s.setMDT(field.attrAddr);
        return { kind: 'toggled', designator: '>' };
      case EBCDIC_SPACE:
      case 0x00:
        s.setMDT(field.attrAddr);
        this.sendAID(AID.SELECT);
        return { kind: 'sent', aid: 'select' };
      case EBCDIC_AMPERSAND:
        s.setMDT(field.attrAddr);
        this.sendAID(AID.ENTER);
        return { kind: 'sent', aid: 'enter' };
      default:
        this.emit('alarm');
        return { kind: 'bell', reason: 'bad designator' };
    }
  }

  /**
   * x3270's Cut (x3270/select.c:1044-1104), the blanking half: every selected cell that is not a
   * field attribute, and that is either in an unprotected field or the session reads NVT mode,
   * becomes a space, and its field's MDT is set (when there is a field) -- even when the cell was
   * already blank, as x3270's is. x3270's own test is `IN_NVT || !FA_IS_PROTECTED(fa)`
   * (select.c:1067): NVT MODE DOES NOT MEAN AN UNFORMATTED SCREEN -- a session that negotiated
   * out of 3270 mode can still carry whatever the host last painted, formatted fields included
   * (see the `isNvtMode()` test below, and the cut.test.ts case built on a live WONT/DONT BINARY
   * sequence) -- it means every protected field is treated as if it were not, same as x3270 does.
   * An unformatted screen (`fieldAt` returns `null`) is the separate, ordinary case where there
   * is no field to protect anything in the first place. The copy to the clipboard is the
   * caller's, done before this: this method only blanks.
   *
   * DELIBERATE DEPARTURE: x3270 never tests `kybdlock`. Ours refuses while the keyboard is locked
   * in `lightpenSelect`'s sense (a transfer, an inhibited OIA, or pending type-ahead), because our
   * core queues edits under a host lock and an immediate blank would land ahead of keystrokes
   * typed before it. A METHOD, NOT A `run()` ACTION: `run` would queue it rather than refuse it,
   * which is the one thing a lock refusal here must not do.
   *
   * The GE mark is cleared with the character (`setChar`'s default `ge = false`), and extended
   * attributes stay -- `setChar` never touches `fgs`/`bgs`/`grs` (see its own doc comment: SFE
   * calls `setExtended` right after it for exactly this reason). DBCS is not modeled here, so
   * x3270's SO/SI and DBCS-half handling has nothing to apply to. The cursor does not move.
   *
   * NO 'screen' EVENT, by the same codebase rule `lightpenSelect` cites: a local edit emits none,
   * and each front end repaints unconditionally after it applies an operator action. A caller of
   * this method owes the same repaint.
   */
  cut(rect: { top: number; left: number; bottom: number; right: number }): CutOutcome {
    if (!this.isConnected()) return { kind: 'refused', reason: 'not connected' };
    if (this.transferring || this.oia.isInhibited() || this.typeahead.length > 0) {
      this.emit('alarm');
      return { kind: 'refused', reason: 'keyboard locked' };
    }
    const s = this.screen;
    const nvt = this.isNvtMode();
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
        if (field !== null && field.protected && !nvt) continue;
        s.setChar(addr, EBCDIC_SPACE);
        if (field !== null) s.setMDT(field.attrAddr);
        blanked += 1;
      }
    }
    return { kind: 'cut', blanked };
  }

  /**
   * The Sys Req key. TWO COMPLETELY DIFFERENT THINGS ON THE WIRE, chosen by whether the
   * session is TN3270E.
   *
   * x3270's `SysReq_action` splits on `IN_E`, and nothing else (`Common/kybd.c:2849-2870`):
   *
   *   if (IN_E) net_abort();
   *   else { ...; key_AID(AID_SYSREQ); }
   *
   * TN3270E: Telnet IAC AO, via `sendSysreq()`. `net_abort()` then checks the SYSREQ
   * function bit itself (`Common/telnet.c:3632-3648`), which is what the guard below
   * mirrors. An E session that declined the function sends NOTHING — and specifically not
   * the classic form as a fallback, because x3270 never reaches the `else` arm on an E
   * session. A host that negotiated TN3270E and refused SYSREQ has said what it wants.
   * Not a data message, so it spends no sequence number.
   *
   * CLASSIC: a TEST REQUEST READ — the four bytes SOH `%` `/` STX, then the modified field
   * data, and NO AID BYTE AT ALL. `key_AID(AID_SYSREQ)` looks like it transmits 0xf0 and
   * does not; `ctlr_read_modified` intercepts that AID and substitutes the heading
   * (`Common/ctlr.c:770-777`). `buildReadModified` carries the same branch and the
   * citations. THIS IS THE PATH BOTH OF THIS PROJECT'S LIVE HOSTS TAKE: VM/370 CE and MVS
   * 3.8j TK5 each answer `IAC WILL TN3270E` with DONT, measured three times.
   *
   * Routed through `sendAID` because that is this codebase's `key_AID`: the keyboard lock it
   * sets is not incidental, it is what x3270 does for every AID including this one
   * (`kybd.c:918-923`). `sendAID` validates 0xf0 against `VALID_AIDS`, where `AID.SYSREQ`
   * already sits, and hands the record to `sendInbound`, so the framing question is answered
   * the same way as for Enter.
   *
   * SILENT, NEVER THROWING, on every refusal. The key exists on the keyboard whatever the
   * host granted or the transport is doing, so pressing it is not the operator's mistake;
   * `applyAction` swallows refusals into the OIA and the CLI's `SysReq()` reports none.
   * That is why the not-connected check is here rather than left to `sendAID`, which throws.
   *
   * REFUSES ON AN INHIBITED KEYBOARD, WHERE x3270 WOULD QUEUE. It refuses outright on
   * `KL_OIA_MINUS` and calls `enq_ta` on any other lock (`kybd.c:2858-2864`). At the time this
   * was written there was no action queue and one was not worth inventing for a single key, so
   * both became a refusal: the press is declined rather than deferred, nothing goes on the wire
   * out of turn, and the OIA already shows the operator why.
   *
   * STALE AS OF Task 10: there IS a queue now (`Session.run`'s typeahead), and the OPERATOR'S
   * `SysReq()` (CLI) and a keypad/menu SysReq button both reach it through `run`, which queues
   * a locked `sysreq` kind exactly like every other action (matching `SysReq_action`'s own
   * `enq_ta` for the non-`KL_OIA_MINUS` case, kybd.c:2858-2864, more closely than this method
   * ever did alone). The inhibited-keyboard refusal right below is therefore unreachable from
   * that route -- `run`/`drainTypeahead` only ever call this method once the keyboard is
   * already unlocked -- and stays live only for a DIRECT caller (a CUT transfer's own AID path,
   * which `run`'s doc comment says must bypass the queue).
   */
  sysreq(): void {
    if (this.telnet === undefined) {
      this.trace.note('SYSREQ ignored: not connected');
      return;
    }
    if (this.inTn3270e()) {
      if (!this.e?.agreed.includes(Tn3270eFunc.SYSREQ)) {
        this.trace.note('SYSREQ ignored: function not negotiated');
        return;
      }
      this.telnet.sendSysreq();
      return;
    }
    if (this.oia.isInhibited()) {
      this.trace.note(`SYSREQ refused: input inhibited (${this.oia.toText()})`);
      return;
    }
    this.sendAID(AID.SYSREQ);
  }

  /**
   * `Attn_action` (kybd.c:982-1002), not an AID:
   *
   *  - TN3270E, bound (`net_bound()`, i.e. `inTn3270e() && this.bound`): Telnet IP
   *    (`net_interrupt`, telnet.c:3608-3622).
   *  - TN3270E, unbound: nothing goes on the wire. x3270 shows the OIA minus-function
   *    indicator and locks the keyboard (`vstatus_minus()` +
   *    `kybdlock_set(KL_OIA_MINUS, AnAttn)`); `KeyboardState.MinusFunction` is the
   *    mirror (it renders `X -f`, `Oia.toText`). KL_OIA_MINUS sits outside
   *    `KL_OERR_MASK` (include/kybd.h:35-49), so it is a HOST lock, not an operator
   *    error -- `Oia.isOperatorError()` already excludes it, and `run`'s typeahead
   *    queue (not the alarm-and-drop path) is what a key typed under it would hit.
   *    Cleared by Reset like any other lock bit: `do_reset`'s `kybdlock_clr` mask
   *    includes it (kybd.c:2062), matching `Keyboard.reset()`/`Oia.reset()` here.
   *  - Classic 3270: Telnet BREAK, as before this task (`net_break`, telnet.c:3589-3603).
   */
  sendAttn(): void {
    if (this.telnet === undefined) throw new Error('not connected');
    if (this.inTn3270e()) {
      if (this.bound) {
        this.telnet.sendInterrupt();
      } else {
        this.oia.inhibit(KeyboardState.MinusFunction);
      }
      return;
    }
    this.telnet.sendAttn();
  }

  /**
   * Drive the screen from a recorded trace, with no socket. Only host-to-
   * terminal bytes are replayed; what we sent last time is not re-sent.
   */
  replay(traceText: string): void {
    if (this.conn !== undefined) {
      // Refuse rather than transmit. A recorded trace contains the host's
      // negotiation AND its read commands; replaying it on a live session makes
      // handleRecord answer those reads through this.telnet, i.e. down the real
      // socket. Verified: a trace ending in a Read Buffer sent 60 40 40 ... to
      // the live host.
      throw new Error('replay() requires a disconnected session; disconnect first');
    }
    const events = parseTrace(traceText);
    // Same helper `connect()` uses, and for the same reason: a replayed trace that
    // refused option 39 a live connection would have accepted (or vice versa) would
    // silently exercise different negotiation code than a live session ever does --
    // exactly the hole Task 8's playback oracle depends on being closed here.
    const environ = this.buildEnviron();
    const telnet: TelnetLayer = new TelnetLayer({
      write: () => { /* discard: replay is one-directional */ },
      onRecord: (r) => this.handleRecord(r),
      // Wired so a replayed negotiation is OBSERVABLE the same way a live one is: without
      // this, `this.trace` never learns what replay()'s own TelnetLayer decided to send in
      // reply to a DO/SEND, and the only two consumers that could ever prove `environ` was
      // (or was not) wired into replay() -- a human reading a trace, and this file's own
      // "replay() answers option 39 the same way connect() would" test -- would both be
      // looking at an always-empty trace regardless of what replay() actually did. `write`
      // stays a discard sink -- this does not put anything back on a socket, since replay()
      // opens none -- but the trace is exactly the introspection connect() already gets.
      trace: this.trace,
      tn3270eEnabled: this.opts.tn3270e ?? true,
      // Wired even though writes are discarded: replaying a TN3270E trace still has
      // to advance the state machine, or handleRecord never learns to strip the
      // 5-byte header and every replayed record is parsed one command byte early.
      // `telnet` rather than `this.telnet`, which replay leaves undefined.
      onTn3270eSubneg: (body) => { this.handleTn3270eSubneg(body, telnet); },
      // Wired here too, and for the same reason the subnegotiation callback is: a
      // recorded trace can contain the host's `IAC DONT TN3270E`, and a replay that kept
      // `e` past it would strip a header from every later record that has none.
      onTn3270eDisabled: () => { this.tn3270eDisabled(); },
      ...(environ !== undefined ? { environ } : {}),
    });
    for (const ev of events) {
      if (ev.dir === 'recv') telnet.receive(ev.bytes);
    }
    this.emit('screen');
  }
}
