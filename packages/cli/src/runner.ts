import {
  Session, AID, PF_AIDS, PA_AIDS, KeyboardState,
  CutTransfer, DftTransfer, looksLikeCutFrame, type TransferResult, resolve,
  parseOversize, type GeometrySetting,
} from '@tn3270/core';
import {
  tcpConnect, DEFAULT_TLS, resolveHostSpec, transferCommand, describeNonStart, screenRows,
  convertsLineEnds, withLineEnds, withRemap, applyPaste, X3270_PASTE_MODES,
  ScreenTraceWriter, screenToHtml, screenToText,
  type PasteModes, type TlsOptions, type TransferFiles, type TransferRequest,
  type PrintIo, type PrintOptions, type TraceSink,
} from '@tn3270/frontend';
import { parseCommand } from './commands.js';
import { parsePrintText, parseScreenTrace, expandCaption, expandProgramName, expandTilde, type PrintTextOptions } from './print.js';
import { formatStatus } from './status.js';

/** The CLI's own bin name (packages/cli/package.json's `bin` key), for `%E%` substitution. */
const PROGRAM_NAME = 'tn3270-cli';

/**
 * Executes s3270 commands against a session.
 *
 * Separated from main.ts so the command semantics are testable without a
 * process or a socket. main.ts only does stdin/stdout.
 */

/** How long the record stream must be idle for Wait(Settle) to fire. */
const SETTLE_MS = 400;
/**
 * How long to keep waiting for a typable field before accepting a screen that has
 * none. Output-only panels are legitimate, so this cannot wait forever — but it
 * must outlast a host that settles on one screen and then sends another.
 */
const SETTLE_QUIET_MS = 2000;

/**
 * How long a whole `Transfer()` may take, and how long any one frame may take.
 *
 * BOTH ARE MANDATORY, for the reason Wait's own comment gives: without a timeout
 * a script against a host that stops answering hangs forever. A transfer needs
 * two of them because the two failures look different. A host that goes quiet
 * mid-file stalls one frame, and 30 s is generous for a round trip that has
 * already had a dozen predecessors; a host that keeps answering but never
 * finishes — the retransmit loop the design doc warns about — would refresh a
 * per-frame timer forever, so the overall cap is what bounds it.
 *
 * 600 s overall is sized off the protocol rather than picked: a download frame
 * carries at most 1909 bytes (MAX_DOWNLOAD_DATA) and each costs a round trip, so
 * a megabyte is around 550 frames. Both are overridable per Runner.
 */
const TRANSFER_TIMEOUT_MS = 600_000;
const TRANSFER_FRAME_TIMEOUT_MS = 30_000;

export interface RunnerOptions {
  clock?: () => number;
  /** Default Wait timeout in seconds. x3270 uses about 30. */
  defaultWaitSeconds?: number;
  /**
   * The file system, for `Transfer()`. Absent by default, and `Transfer()` then
   * fails the way `Replay()` does: this file deliberately imports no `node:fs`,
   * so that every command's semantics stay testable without a temp directory.
   * main.ts supplies the real one. See `TransferFiles`.
   */
  files?: TransferFiles;
  /**
   * The file system and `sh -c`, for `PrintText()` and `ScreenTrace()`. Absent by default, for
   * the reason `files` is: runner.ts imports no `node:` module. main.ts supplies `nodePrintIo`.
   */
  print?: PrintIo;
  /** Overall Transfer() timeout in seconds. See TRANSFER_TIMEOUT_MS. */
  transferSeconds?: number;
  /** Per-frame Transfer() timeout in seconds. See TRANSFER_FRAME_TIMEOUT_MS. */
  transferFrameSeconds?: number;
  /**
   * Whether the injected session's socket is TLS. Defaults to true, matching
   * `defaultSession`. Its only job is to let `Connect(L:host)` be refused on a
   * session built by `-insecure`: honoring that prefix is impossible after
   * construction, and connecting in the clear to a host the script explicitly
   * marked as TLS is a silent downgrade, which is the one outcome worth an error.
   */
  tlsEnabled?: boolean;
  /** x3270's two paste toggles, for `PasteString()`. Default `X3270_PASTE_MODES` (overlay on). */
  pasteModes?: PasteModes;
}

/**
 * `PasteString()`'s arguments to text and margin: `PasteString_action` (Common/kybd.c:3650-3698)
 * then `push_string`'s `hex_to_unicode` (Common/stringscript.c:257-298, :324-328). Returns
 * `undefined` for an empty paste, which x3270 answers with success and does nothing (:3680-3682).
 *
 * The hex rules are x3270's, including the odd ones: a `0x` prefix is stripped from EACH argument
 * (case-insensitive, :3674-3676), and the digit and even-length checks run on the CONCATENATION
 * (:270-276), so `PasteString(4,1)` is `A`. The bytes are UTF-8: `multibyte_to_unicode_string`
 * with `force_utf8` false reads the locale's encoding, which this client's stdin always is, and an
 * invalid sequence fails the whole paste (:284-289). Its loop also stops at a decoded NUL
 * (Common/unicode.c:1360-1362), so the text is cut there rather than the NUL dropped.
 */
export function pasteStringArgs(args: readonly string[]): { text: string; margin: boolean } | undefined {
  // check_argc(AnPasteString, argc, 1, 2), in its own words (Common/actions.c:162-165).
  if (args.length < 1 || args.length > 2) throw new Error('PasteString() requires 1 or 2 arguments');
  const margin = args[0]!.toLowerCase() !== '-nomargin';
  const hex = args.slice(margin ? 0 : 1)
    .map((a) => (a.slice(0, 2).toLowerCase() === '0x' ? a.slice(2) : a)).join('');
  if (hex === '') return undefined;
  const invalid = new Error('PasteString(): Invalid hexadecimal paste data');
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) throw invalid;
  const bytes = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw invalid;
  }
  const nul = text.indexOf('\0');
  return { text: nul < 0 ? text : text.slice(0, nul), margin };
}

export class Runner {
  shouldQuit = false;
  private host: string | undefined;
  /**
   * The last host `Connect()` named, kept for `Reconnect()` to put back in the status line.
   *
   * SEPARATE FROM `host` BECAUSE THE TWO HAVE DIFFERENT LIFETIMES, which is the same split
   * `Session` makes between `per` and its remembered target. `host` is what field 4 of the status
   * line reports and `Disconnect()` clears it, since `C(<host>)` while disconnected would be a
   * lie; this one is what the session is FOR, and it outlives the connection exactly as the
   * session's own target does. x3270 keeps one variable, `current_host`, and that is precisely
   * what makes its `Reconnect()` possible.
   */
  private lastHost: string | undefined;
  private readonly clock: () => number;
  private readonly defaultWait: number;
  private readonly files: TransferFiles | undefined;
  private readonly print: PrintIo | undefined;
  private readonly tlsEnabled: boolean;
  private readonly transferMs: number;
  private readonly transferFrameMs: number;
  private readonly pasteModes: PasteModes;
  /** Bumped whenever the host writes, so Wait(Output) can observe it. */
  private outputCount = 0;
  /** The running ScreenTrace, if any. */
  private trace: { writer: ScreenTraceWriter; target: 'file' | 'printer'; name: string } | undefined;
  /** Why the last trace stopped by itself; said once, by the next ScreenTrace() reply. */
  private traceStopped: string | undefined;
  /**
   * `close()`'s own in-flight call, if one is running. main.ts can call `close()` TWICE at once
   * -- once from the main loop's `finally` at end of input, and once (racing it) from the EPIPE
   * handler's best-effort shutdown -- and without this, the SECOND call would see `this.trace`
   * already claimed by the first and resolve with `undefined` at once, as if there were nothing
   * to close. A caller awaiting that bogus immediate result (the EPIPE handler's `Promise.race`)
   * would then call `process.exit()` while the FIRST call's `writer.stop()` is still running,
   * abandoning it mid-flight and orphaning its child process. Measured, not guessed: a real run
   * with `| head -1` left a `sleep 30` child running after the CLI process had already exited.
   */
  private closing: Promise<string | undefined> | undefined;
  /**
   * The trace entry `closing`'s promise is waiting on, for `kill()` below -- `close()` itself
   * clears `this.trace` synchronously, before `closing`'s promise settles, so `kill()` cannot
   * reach the sink through `this.trace` once `close()` is already in flight.
   */
  private closingTrace: { writer: ScreenTraceWriter; target: 'file' | 'printer'; name: string } | undefined;

  constructor(private readonly session: Session, opts: RunnerOptions = {}) {
    this.clock = opts.clock ?? (() => Date.now());
    this.defaultWait = opts.defaultWaitSeconds ?? 30;
    this.files = opts.files;
    this.print = opts.print;
    this.transferMs = opts.transferSeconds !== undefined
      ? opts.transferSeconds * 1000 : TRANSFER_TIMEOUT_MS;
    this.transferFrameMs = opts.transferFrameSeconds !== undefined
      ? opts.transferFrameSeconds * 1000 : TRANSFER_FRAME_TIMEOUT_MS;
    this.tlsEnabled = opts.tlsEnabled ?? true;
    this.pasteModes = opts.pasteModes ?? X3270_PASTE_MODES;
    this.session.on('screen', () => { this.outputCount++; });
  }

  /**
   * Stop a running trace as `ScreenTrace(off)` does, with no `data:`/status reply to produce --
   * there is no command left to answer. main.ts calls this at Quit and at end of input, so a
   * trace does not lose its final screen and so a command sink (a child process's pipes) does
   * not keep the event loop alive after the process should have exited.
   *
   * Returns the failure, if closing it failed (the final write, or the sink's own `close()` --
   * a printer command exiting non-zero, say), so a caller that still has somewhere to report
   * it (main.ts writes it to stderr) is not left silently swallowing a failed trace's last
   * moments. `undefined` either way if there was nothing running.
   *
   * UNBOUNDED, on purpose: a slow `lpr` is a legitimate reason for this to take a while, at
   * Quit or end of input, and there is no good timeout to pick for someone else's print queue.
   * The ONE caller with a reason to cut this short is main.ts's EPIPE handler, which is about to
   * exit regardless of whether printing ever finishes -- it bounds its own wait with a race, not
   * by bounding this method, and calls `kill()` below if that race's timeout wins.
   */
  async close(): Promise<string | undefined> {
    if (this.closing !== undefined) return this.closing;
    const t = this.trace;
    this.trace = undefined;
    if (t === undefined) return undefined;
    this.closingTrace = t;
    // Clears `closing`/`closingTrace` INSIDE the async body, not via a separate `p.finally(...)`
    // chained onto it: a `void p.finally(...)` with nothing to observe its own rejection is an
    // unhandled rejection waiting to happen if `writer.stop()` ever throws past its own internal
    // try/catch. Folding the clear into this body instead means there is only ever the one
    // promise (`p`, returned to every caller) for anything to reject.
    const p = (async () => {
      try {
        await t.writer.stop();
        return t.writer.error;
      } finally {
        this.closing = undefined;
        this.closingTrace = undefined;
      }
    })();
    this.closing = p;
    return p;
  }

  /**
   * Force-stop the sink a currently-running `close()` is waiting on, without waiting for it --
   * for main.ts's EPIPE handler, once its own 2-second bound on `close()` has already run out
   * and it is exiting regardless. `close()` itself stays unbounded (see its own doc): this is
   * what actually cuts a slow child process short, since the race alone only decides how long to
   * keep WAITING on a close that is still unbounded underneath it. A no-op if `close()` is not
   * running, or has nothing left to kill (a file sink, say -- `ScreenTraceWriter.kill()`).
   */
  kill(): void {
    this.closingTrace?.writer.kill();
  }

  private printIo(action: string): PrintIo {
    if (this.print === undefined) {
      throw new Error(`${action}() requires the file system; construct the Runner with a \`print\` option`);
    }
    return this.print;
  }

  private printOptions(o: PrintTextOptions): PrintOptions {
    return {
      ...(o.caption !== undefined ? { caption: expandCaption(o.caption, this.clock()) } : {}),
      ...(o.oia ? { oia: this.session.oia.toText() } : {}),
      ...(o.modifiedItalic ? { modifiedItalic: true } : {}),
    };
  }

  /** `ScreenTrace()`'s own reply with no arguments: the current state, or why it stopped. */
  private traceStatus(): string {
    if (this.trace !== undefined) {
      return `Screen tracing is enabled, ${this.trace.target === 'file' ? 'file' : 'with print command'}: ${this.trace.name}.`;
    }
    const why = this.traceStopped;
    this.traceStopped = undefined;
    return why === undefined ? 'Screen tracing is disabled.' : `Screen tracing is disabled (it stopped: ${why}).`;
  }

  /** Run one command line and return the complete s3270 reply. */
  async run(line: string): Promise<string> {
    const started = this.clock();
    const data: string[] = [];
    let ok = true;

    try {
      const cmd = parseCommand(line);
      if (cmd !== null) {
        await this.dispatch(cmd.name, cmd.args, data);
      }
    } catch (err) {
      ok = false;
      // SPLIT ON '\n': a command sink's close() can reject with "<cmd> exited N: <stderr>",
      // and captured stderr (node-files/src/print.ts's STDERR_CAP) can span several lines.
      // Without this, every line after the first loses its `data: ` prefix and reads as a
      // bare continuation of the status line rather than part of the reply.
      const message = err instanceof Error ? err.message : String(err);
      data.push(...message.split('\n'));
    }

    const elapsed = (this.clock() - started) / 1000;
    const out = data.map((d) => `data: ${d}`);
    out.push(formatStatus(this.session, this.host, elapsed));
    out.push(ok ? 'ok' : 'error');
    return out.join('\n');
  }

  /**
   * Format an out-of-band failure (e.g. Replay's file I/O, which main.ts owns)
   * as a proper s3270 reply: a data line, the status line, then error. Every
   * reply must carry a status line, even ones that never reached dispatch().
   */
  errorReply(message: string): string {
    return [...message.split('\n').map((l) => `data: ${l}`), formatStatus(this.session, this.host, undefined), 'error'].join('\n');
  }

  /** Replay trace text directly — used by Replay() and by tests. */
  async runReplayText(traceText: string): Promise<string> {
    const started = this.clock();
    this.session.replay(traceText);
    const elapsed = (this.clock() - started) / 1000;
    return [formatStatus(this.session, this.host, elapsed), 'ok'].join('\n');
  }

  private async dispatch(name: string, args: string[], data: string[]): Promise<void> {
    const s = this.session;
    const k = s.keyboard;

    switch (name) {
      case 'Connect': {
        // EXACTLY one argument, as s3270 requires (`check_argc(AnConnect, argc, 1, 1)`,
        // Common/host.c:1101), with its wording so a script's failure output is
        // comparable. This matters because the LU separator and the action-argument
        // separator are both commas: `Connect(LUA,LUB@host)` arrives here as two
        // arguments, and without the check we would connect to the host `LUA` on port
        // 23 -- a silently wrong target. The quoted form `Connect("LUA,LUB@host")` is
        // what carries an LU list, and splitArgs already honors the quotes. Both
        // behaviors measured against real s3270 4.5ga6, not inferred.
        if (args.length !== 1) throw new Error('Connect() requires 1 argument');
        const target = args[0]!;
        // The full `[prefix:][LU,LU@]host[:port]` shape, by the same rules the TUI
        // uses. This is the CLI's ONLY host argument, so it is the only place `N:` and
        // an LU list can be applied at all.
        const spec = resolveHostSpec(target, (m) => new Error(m));
        if (spec.tlsRequested && !this.tlsEnabled) {
          throw new Error(
            `${target} asks for TLS with the L: prefix, but this session was started with `
            + '-insecure. Connecting in the clear would be a silent downgrade.',
          );
        }
        // `N:` is HONORED here, where `L:` above is refused, and the difference is
        // whether it can be: TLS is decided when the socket is made, so a session built
        // by `-insecure` cannot become a TLS one and connecting anyway would be a silent
        // downgrade. TN3270E is negotiated per connection, so the more specific per-host
        // instruction can simply win over the process-wide `-tn3270e` flag — nothing is
        // silently wrong, and refusing would leave `Connect(N:host)` with no meaning.
        await s.connect(spec.host, spec.port, {
          ...(spec.tn3270e !== undefined ? { tn3270e: spec.tn3270e } : {}),
          ...(spec.lus.length > 0 ? { lus: spec.lus } : {}),
        });
        // Field 4 of the status line is C(<host>) with NO port: s3270 formats it
        // from current_host, which holds the hostname alone (task.c:3144).
        // Verified by running s3270 against the same host: it reports
        // C(127.0.0.1) where we were reporting C(127.0.0.1:3270).
        this.host = spec.host;
        this.lastHost = spec.host;
        return;
      }
      case 'Disconnect':
        s.disconnect();
        this.host = undefined;
        return;

      /**
       * Connect again to the last host, with NO argument at all.
       *
       * CONFORMANCE, exactly as `Dup`/`FieldMark`/`SysReq` are: s3270 has this action under
       * this name -- `Reconnect_action`, `AnReconnect` (Common/host.c) -- so a script written
       * for s3270 must not fail here. It is NOT the interactive front ends' Enter key: those
       * reconnect on Enter or Clear (`frontend/src/actions.ts`), and a SCRIPT's `Enter()`
       * deliberately does not, because a script that types Enter into a dead session must not
       * silently open a socket to a mainframe. This is the deliberate spelling.
       *
       * `check_argc(AnReconnect, argc, 0, 0)` is s3270's own rule, with check_argc's wording
       * as `Connect` above uses it. All THREE refusals come from `Session.reconnect()` and are
       * passed straight through: "Reconnect(): Already connected" and "Reconnect(): No
       * previous host to connect to" are x3270's two messages verbatim, which is why core spells
       * them with the action's capital R; "Reconnect(): a connection attempt is already in
       * progress" is core's own third one, for a connect (first or reconnect) still in flight --
       * x3270's `PCONNECTED` covers that case under the SAME message as a live connection, but
       * nothing here is actually connected yet, so it earns its own wording instead of borrowing
       * x3270's inaccurate one.
       *
       * `this.host` is restored for the status line's field 4 -- `C(<host>)`, hostname only,
       * as `Connect` sets it. Set AFTER the await, so a failed reconnect reports the
       * disconnected status rather than claiming a host we did not reach; and read back from
       * the SESSION rather than from a saved copy would be nicer still, except that the
       * session deliberately exposes no target (see `reconnect()`: no argument, and nothing to
       * read one from). A `Disconnect()` clears it and a later `Reconnect()` puts it back,
       * which is the only route by which it can be stale.
       */
      case 'Reconnect': {
        if (args.length !== 0) throw new Error('Reconnect() requires 0 arguments');
        await s.reconnect();
        this.host = this.lastHost;
        return;
      }

      case 'Quit':
        this.shouldQuit = true;
        return;

      /**
       * `Set(name,value[,name,value])` -- x3270's own action (`AnSet`, include/names.h:132;
       * `Set_action`, Common/toggles.c:637-641), restricted to the two names this CLI has:
       * model and oversize.
       *
       * ONE OR TWO PAIRS, NOT ONE, because a model and an oversize sometimes only FIT
       * together. x3270 registers both toggles under the same `done` callback
       * (`register_extended_toggle(..., toggle_model_done, ...)`, twice, Common/model.c:
       * 502-507) and validates them AS A PAIR for exactly this reason: `resolveGeometry` here
       * checks the oversize against the model's floor and the model's `-E` suffix together, so
       * taking one step at a time can refuse a perfectly good destination. From a `3278-2-E`
       * session oversized to 100x30, `Set(model,3278-5-E)` alone is refused ("use at least
       * 132x27", model 5's own floor) even though `Set(model,3278-5-E,oversize,160x62)` in one
       * call is fine -- and a model/oversize pair can be refused in BOTH single-step orders at
       * once: model first fails on the old oversize, oversize first fails on the old model,
       * while the pair together is valid. So every name in the call is collected, merged onto
       * the CURRENT setting, and handed to `setGeometry` in a SINGLE call: one validation of
       * the whole destination, not two validations of its invalid halves.
       *
       * A repeated name (`Set(model,A,model,B)`) is refused by name rather than letting the
       * second silently win -- there is no reason a script would mean that, and x3270's own
       * `toggle_common` has the identical rule for a repeated name within one call
       * (`Common/toggles.c`, `toggle_common`'s loop over the pairs). Anything that is not 2 or
       * 4 arguments gets the shape refusal; a lone argument gets its own two messages below,
       * because x3270 would read `Set(name=value)` as a value-less toggle NAME (using `=` is
       * this CLI's doing, not x3270's -- x3270 takes the value as a separate, comma-separated
       * argument) and a lone `Set(name)` as a QUERY -- x3270's `Set(toggleName)` sets a
       * boolean toggle `true` and reports its CURRENT value with no argument at all, and this
       * CLI has neither a boolean toggle nor a value to show.
       *
       * EVERY PAIR REPLACES `s.geometrySetting` WHOLESALE, via a spread onto the setting built
       * so far -- never a bare `{ model }` or `{ oversize }` literal, which would silently drop
       * whichever field no pair in THIS call named. `Session.setGeometry` itself replaces
       * wholesale (see its own comment), which is why the merge happens here, once per call.
       *
       * THE LEGACY CHECK RUNS BEFORE `setGeometry`, deliberately: `setGeometry` throws its own
       * "setGeometry needs a session built with the geometry option" message, written for a
       * library caller, not an operator typing a command. Checking `s.geometrySetting ===
       * undefined` here first lets this `case` report the CLI's own words instead.
       */
      case 'Set': {
        if (args.length === 1) {
          const only = args[0]!;
          if (only.includes('=')) {
            throw new Error('Set() takes name,value with a comma, not name=value');
          }
          throw new Error('Set() cannot show a value; give name,value');
        }
        if (args.length !== 2 && args.length !== 4) {
          throw new Error('Set() takes name,value pairs: model and/or oversize');
        }
        const seen = new Set<'model' | 'oversize'>();
        const pairs: Array<['model' | 'oversize', string]> = [];
        for (let i = 0; i < args.length; i += 2) {
          const rawName = args[i]!;
          const value = args[i + 1]!;
          const name = rawName.toLowerCase();
          if (name !== 'model' && name !== 'oversize') {
            throw new Error(`Set() knows model and oversize, not ${rawName}`);
          }
          if (seen.has(name)) throw new Error(`Set() was given ${name} twice`);
          seen.add(name);
          pairs.push([name, value]);
        }
        const current = s.geometrySetting;
        if (current === undefined) {
          throw new Error('Set() cannot change a session started with --terminal-type; '
            + 'restart without it');
        }
        let next: GeometrySetting = current;
        for (const [name, value] of pairs) {
          next = name === 'model'
            ? { ...next, model: value }
            : { ...next, oversize: parseOversize(value) };
        }
        s.setGeometry(next);
        return;
      }

      // CHANGED (keyboard-semantics Task 10): routed through `Session.run`, the one way in
      // (spec section A), rather than calling `Keyboard.typeString` directly. A host lock now
      // QUEUES it -- the text lands once the host restores the keyboard, same as a GUI/TUI
      // keystroke since Task 9 -- so this throws its unchanged message only on 'dropped' (not
      // connected, an operator error already up, or a transfer in progress) or 'refused'
      // (this very call raised the operator error, e.g. a protected field). 'queued' and
      // 'done' are both success from the script's point of view.
      case 'String': {
        const result = s.run({ kind: 'type', text: args[0] ?? '' });
        if (result === 'dropped' || result === 'refused') throw new Error('input inhibited');
        return;
      }

      // ENTER, CLEAR, PF, PA, ATTN, SYSREQ: NONE OF THEM THROW ON A LOCKED OR QUEUED RESULT.
      //
      // Checked against s3270's own sources rather than assumed, per the task's instruction:
      // `Enter_action`, `PF_action` (kybd.c:929-945), `PA_action`, `Clear_action` and
      // `SysReq_action` (kybd.c:2849-2870) each test `kybdlock` -- NOT CONNECTED, an operator
      // error, and a host lock are all just bits of it -- call `enq_ta`/`enq_xta` (which drops
      // with the bell or queues, depending which bit), and then `return true` UNCONDITIONALLY.
      // `Attn_action` (kybd.c:982-1002) does not even test `kybdlock` for a classic 3270
      // session. The ONE way any of the six fails in s3270 is `check_argc`'s argument-shape
      // check, which this runner already does its own way (the PF()/PA() range checks below,
      // and the N-argument checks on Dup/FieldMark/SysReq further down) -- never by way of the
      // KEY having been locked out. So `Session.run`'s result here is exactly as uninteresting
      // to the script as the GUI/TUI/browser already find it (`frontend/src/actions.ts`
      // discards it the same way), and is deliberately not even bound to a variable.
      case 'Enter': s.run({ kind: 'enter' }); return;
      case 'Clear': s.run({ kind: 'clear' }); return;

      // THE BOUNDS COME FROM CORE'S TABLES, not from the literals 24 and 3 that used to be here:
      // `pfAID`/`paAID` refuse an out-of-range number themselves. The explicit check remains only to
      // keep this action's own message shape, which scripts and `runner.test.ts` read -- the
      // accessor is what makes the unchecked index unreachable.
      case 'PF': {
        const n = Number(args[0]);
        if (!Number.isInteger(n) || n < 1 || n > PF_AIDS.length) {
          throw new Error(`PF number out of range: ${args[0]}`);
        }
        s.run({ kind: 'pf', n });
        return;
      }
      case 'PA': {
        const n = Number(args[0]);
        if (!Number.isInteger(n) || n < 1 || n > PA_AIDS.length) {
          throw new Error(`PA number out of range: ${args[0]}`);
        }
        s.run({ kind: 'pa', n });
        return;
      }
      case 'Attn': s.run({ kind: 'attn' }); return;

      // ALL THREE ARE CONFORMANCE, NOT SYMMETRY with the other front ends: s3270 has them
      // under exactly these names -- `{ AnDup, Dup_action, ACTION_KE }` (Common/kybd.c:223),
      // AnFieldMark (:230), AnSysReq (:254), spelled "Dup", "FieldMark" and "SysReq"
      // (include/names.h:62, :78, :140) -- so a script written for s3270 must not fail here.
      //
      // DUP AND FIELD MARK ARE TYPED CHARACTERS, so they go to the KEYBOARD and never to
      // sendAID: both x3270 actions end in `key_Character` (kybd.c:2789, :2825), and core's
      // dup()/fieldMark() write EBCDIC 0x1c/0x1e into the buffer directly. Their refusal is
      // reported the way `String()`'s is, with the OIA's reason appended -- "X Protected" and
      // "X Numeric" send a script author to different fixes, and Dup and Field Mark differ on
      // the second (a numeric field takes Dup and refuses Field Mark; see core's dup()).
      //
      // CHANGED (Task 10): routed through `Session.run` -- `{ kind: 'dup' }`/`{ kind:
      // 'fieldMark' }` -- rather than calling `Keyboard.dup()`/`fieldMark()` directly, so a
      // host lock queues them too. `String()`'s reasoning above applies identically: throw the
      // unchanged message on 'dropped' or 'refused', say nothing on 'queued' or 'done'.
      //
      // THE ARGUMENT RULE DIVERGES FROM s3270, deliberately and only in the safe direction.
      // SysReq really takes none (`check_argc(AnSysReq, argc, 0, 0)`, kybd.c:2852), but Dup
      // and FieldMark take `0, 1` (:2769, :2807) where the one optional argument is the
      // keyword FailOnError or NoFailOnError; anything else is refused by `action_args_are`
      // (:2776, :2814), so `Dup(1)` errors there exactly as it does here. We reject the two
      // keywords as well rather than accept and ignore them, because our behavior already IS
      // the one they choose between: `oerr_fail = !IA_IS_KEY(ia)` (:2766) is TRUE for anything
      // that did not come from a key press, i.e. for every scripted call, so failing on an
      // operator error is s3270's own default for this client. Accepting NoFailOnError while
      // still failing would answer `error` where s3270 answers `ok` -- silently wrong, where
      // refusing the word is loudly wrong. The wording is check_argc's own
      // ("%s%s requires %d argument%s", Common/actions.c:159-161), as `Connect` above uses.
      case 'Dup': {
        if (args.length !== 0) throw new Error('Dup() requires 0 arguments');
        const result = s.run({ kind: 'dup' });
        if (result === 'dropped' || result === 'refused') {
          throw new Error(`Dup(): input inhibited (${s.oia.toText()})`);
        }
        return;
      }
      case 'FieldMark': {
        if (args.length !== 0) throw new Error('FieldMark() requires 0 arguments');
        const result = s.run({ kind: 'fieldMark' });
        if (result === 'dropped' || result === 'refused') {
          throw new Error(`FieldMark(): input inhibited (${s.oia.toText()})`);
        }
        return;
      }
      // UNLIKE `Dup`/`FieldMark` ABOVE, NO REFUSAL IS EVER REPORTED, same as before Task 10:
      // `SysReq_action` (kybd.c:2849-2870) itself returns `true` under any lock, matching the
      // "ENTER, CLEAR, PF, PA, ATTN, SYSREQ" comment above -- `Session.run`'s result is
      // discarded here for the identical reason. `Session.sysreq()` ALSO returns void and is
      // silent on its own refusals (not connected, TN3270E negotiated without the SYSREQ
      // function) for callers that reach it directly; through `run` those are now subsumed by
      // 'dropped'/'queued', equally unreported. What it DOES send depends on the session: IAC
      // AO under TN3270E, a test request read (SOH `%` `/` STX) on a classic one.
      case 'SysReq':
        if (args.length !== 0) throw new Error('SysReq() requires 0 arguments');
        s.run({ kind: 'sysreq' });
        return;

      // s3270's CursorSelect (kybd.c:2988-3003): the light pen at the cursor. No arguments, and NO
      // REFUSAL IS EVER REPORTED, for SysReq's reason: `CursorSelect_action` returns true under any
      // `kybdlock` (it queues or drops via `enq_ta`, :2994-2996), and lightpen_select's bell on a
      // non-selectable field is not a failure either (:2915-2918). Its one `return false` past
      // check_argc is `IN_NVT` (:2998), a state this client never enters -- it has no NVT mode,
      // and our 'dropped' outside 3270 mode is s3270's KL_NOT_CONNECTED/KL_AWAITING_FIRST
      // `kybdlock` branch, which answers ok.
      case 'CursorSelect':
        if (args.length !== 0) throw new Error('CursorSelect() requires 0 arguments');
        s.run({ kind: 'cursorSelect' });
        return;

      case 'Tab': s.run({ kind: 'tab' }); return;
      case 'BackTab': s.run({ kind: 'backTab' }); return;
      case 'Home': s.run({ kind: 'home' }); return;
      case 'Newline': s.run({ kind: 'newline' }); return;
      case 'Left': s.run({ kind: 'left' }); return;
      case 'Right': s.run({ kind: 'right' }); return;
      case 'Up': s.run({ kind: 'up' }); return;
      case 'Down': s.run({ kind: 'down' }); return;
      // CHANGED (Task 10, spec section C): `BackSpace()` is now s3270's NON-DESTRUCTIVE
      // cursor-left (`BackSpace_action`, kybd.c:2285) -- `{ kind: 'backSpaceLeft' }`, NOT the
      // 'backspace' kind (which is the destructive Erase; see `keyAction.ts`'s comment on why
      // this needed its own kind rather than reusing `{ kind: 'left' }`). THIS BREAKS ANY
      // SCRIPT THAT USED `BackSpace()` TO ERASE -- the changelog fragment says so. `Erase()` is
      // the new destructive action, `{ kind: 'backspace' }` -- the kind's name did not change,
      // only what the CLI's OWN verb `BackSpace` maps to.
      case 'BackSpace': s.run({ kind: 'backSpaceLeft' }); return;
      case 'Erase': s.run({ kind: 'backspace' }); return;
      case 'Delete': s.run({ kind: 'delete' }); return;
      case 'EraseEOF': s.run({ kind: 'eraseEOF' }); return;
      case 'EraseInput': s.run({ kind: 'eraseInput' }); return;
      case 'Reset': s.run({ kind: 'reset' }); return;
      // CHANGED (Task 10, spec section B): `Insert()` now SETS insert mode on, as x3270's
      // `Insert_action` (kybd.c:3237) does, rather than toggling it -- `ToggleInsert()` is the
      // new verb for that (the Insert KEY keeps toggling; this is `Insert()` the SCRIPT ACTION).
      case 'Insert': s.run({ kind: 'insert' }); return;
      case 'ToggleInsert': s.run({ kind: 'toggleInsert' }); return;

      case 'MoveCursor': {
        // s3270 addresses are 0-based row/col.
        const row = Number(args[0]);
        const col = Number(args[1]);
        if (!Number.isInteger(row) || !Number.isInteger(col)) {
          throw new Error('MoveCursor needs a row and a column');
        }
        k.moveCursor(s.screen.fromRowCol(row + 1, col + 1));
        return;
      }

      case 'Ascii': {
        if (args.length === 0) {
          data.push(...s.screen.toText().split('\n'));
          return;
        }
        const row = Number(args[0]);
        const col = Number(args[1]);
        const len = Number(args[2]);
        if (![row, col, len].every(Number.isInteger)) {
          throw new Error('Ascii needs row, col and length');
        }
        const start = s.screen.fromRowCol(row + 1, col + 1);
        let text = '';
        let a = start;
        for (let i = 0; i < len; i++) {
          const { row: r, col: c } = s.screen.toRowCol(a);
          text += s.screen.rowText(r)[c - 1] ?? ' ';
          a = s.screen.inc(a);
        }
        data.push(text);
        return;
      }

      case 'ScreenText':
        data.push(...s.screen.toText().split('\n'));
        return;

      case 'Snap':
        data.push(...s.screen.toText().split('\n'));
        return;

      case 'ScreenJson': {
        const snap = s.screen.snapshot();
        data.push(JSON.stringify({
          rows: snap.rows,
          cols: snap.cols,
          cursor: snap.cursor,
          formatted: snap.formatted,
          oia: s.oia.toText(),
          fields: snap.fields,
          cells: snap.cells,
          // Resolved colors alongside the raw cells, not instead of them: a
          // conformance comparison needs the bytes, a human debugging color
          // needs the resolution, and dropping either would make one of those
          // impossible.
          resolved: resolve(snap),
        }));
        return;
      }

      case 'Trace': {
        const mode = (args[0] ?? '').toLowerCase();
        if (mode === 'on') s.trace.setEnabled(true);
        else if (mode === 'off') s.trace.setEnabled(false);
        else throw new Error(`Trace needs on or off, got ${args[0]}`);
        return;
      }

      case 'TraceText':
        // Emit what has been traced so far as data lines. Without this the trace
        // is enabled but unreachable: nothing writes it anywhere, so recording a
        // fixture would be impossible. Trace(on,file) is the eventual home for
        // streaming straight to disk; this makes the data available today through
        // the same channel as every other reply.
        data.push(...s.trace.lines());
        return;

      case 'Replay':
        throw new Error('Replay(file) requires the file system; use runReplayText in tests');

      case 'Transfer':
        await this.transfer(args, data);
        return;

      case 'PasteString':
        await this.pasteString(args, data);
        return;

      case 'Wait':
        await this.wait(args);
        return;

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
        let sink: TraceSink;
        if (req.mode === 'file') {
          try {
            sink = io.openFile(req.name, req.append ? 'append' : 'truncate');
          } catch (e) {
            throw new Error(`PrintText(): ${req.name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        } else {
          // THE ERROR NAMES THE UNEXPANDED COMMAND, s3270's own asymmetry
          // (print_screen.c:466-501): the open call itself runs on the %E%-expanded string
          // (`expanded_name`), but the one message this path can fail with --
          // `popup_an_errno(errno, AnPrintText "(): %s", name)` -- reads back `name`, the
          // argument (or the `lpr` default) as given, not what was actually opened.
          const command = expandProgramName(req.command, PROGRAM_NAME);
          try {
            sink = io.openCommand(command);
          } catch (e) {
            throw new Error(`PrintText(): ${req.command}: ${e instanceof Error ? e.message : String(e)}`);
          }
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
        if (req.kind === 'show') {
          data.push(this.traceStatus());
          return;
        }
        if (req.kind === 'off') {
          const t = this.trace;
          // s3270's own wording either way (screentrace.c:622-624): a self-stopped trace has
          // ALREADY been toggled off by the time anyone calls off() again, so this is not a
          // distinct case there, and it is not one here either -- the "why" is for the next
          // bare ScreenTrace() alone (below), once.
          if (t === undefined) throw new Error('Screen tracing is already disabled.');
          this.trace = undefined;
          await t.writer.stop();
          if (t.writer.error !== undefined) throw new Error(`${t.name}: ${t.writer.error}`);
          data.push(t.target === 'file'
            ? `Screen tracing complete. Trace file is ${t.name}.`
            : 'Screen tracing to printer complete.');
          return;
        }
        if (this.trace !== undefined) throw new Error('ScreenTrace(): Screen tracing is already enabled.');
        const io = this.printIo('ScreenTrace');
        let name = '';
        let sink: TraceSink;
        try {
          if (req.target === 'printer') {
            name = expandProgramName(req.name ?? 'lpr', PROGRAM_NAME);
            sink = io.openCommand(name);
          } else if (req.name !== undefined) {
            // `~/`-expansion only (`do_subst(DS_TILDE)`, screentrace.c:284) -- see the design
            // spec's CLI section for what x3270's fuller tilde and $VAR substitution this port
            // does not implement.
            name = expandTilde(req.name, io.homedir);
            sink = io.openFile(name, 'append');
          } else {
            // x3270's own default-name search (screentrace_default_file, screentrace.c:443-466,
            // and the $UNIQUE retry loop that actually finds a free name, util.c:566-594):
            // claim a name by creating it EXCLUSIVELY, retrying with -1, -2... on EEXIST, rather
            // than checking existence first and racing whatever else might create it between
            // the check and the open.
            const ext = req.format === 'html' ? 'html' : 'txt';
            for (let n = 0; ; n++) {
              name = n === 0 ? `${io.tmpdir}/x3scr.${io.pid}.${ext}` : `${io.tmpdir}/x3scr.${io.pid}-${n}.${ext}`;
              try {
                sink = io.openFile(name, 'exclusive');
                break;
              } catch (e) {
                if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
                throw e;
              }
            }
          }
        } catch (e) {
          // s3270's own wording (popup_an_errno(errno, "%s", xtfn), screentrace.c:340-343): the
          // NAME, then the reason, with NO "ScreenTrace():" prefix -- unlike PrintText's
          // equivalent, which embeds one (print_screen.c:501).
          throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
        }
        let entry: { writer: ScreenTraceWriter; target: 'file' | 'printer'; name: string } | undefined;
        const writer: ScreenTraceWriter = new ScreenTraceWriter(s, {
          format: req.format,
          sink,
          separator: req.target === 'printer' ? 'formfeed' : 'rule',
          onError: (reason) => {
            // ScreenTraceWriter's own contract (its class doc, frontend/src/screenTrace.ts) is
            // that `onError` is NEVER called during construction, only afterward, so `entry` is
            // always defined by the time this runs -- there is no constructor-time TDZ risk
            // here to guard against. The guard's real job is `off`'s reentrancy, above: `off`
            // clears `this.trace` BEFORE awaiting `stop()`, so a failure during THAT stop() call
            // must not re-report itself here as a self-inflicted abort, which is why this
            // checks `this.trace === entry` rather than just `entry !== undefined`.
            if (entry !== undefined && this.trace === entry) {
              this.trace = undefined;
              this.traceStopped = reason;
              void writer.stop();
            }
          },
        });
        if (writer.error !== undefined) {
          await writer.stop();
          // s3270's own wording, bare (popup_an_error("Screen trace start failed"),
          // screentrace.c:367-368); this port appends ": reason" to it, which s3270's literal
          // does not -- a kept deviation (design spec, CLI section), since the reason is the
          // only clue a script gets for why its trace never started.
          throw new Error(`Screen trace start failed: ${writer.error}`);
        }
        entry = { writer, target: req.target, name };
        this.trace = entry;
        this.traceStopped = undefined;
        data.push(this.traceStatus());
        return;
      }

      default:
        throw new Error(`unimplemented command: ${name}`);
    }
  }

  /**
   * `PasteString([-nomargin,] hex[, hex])`: s3270's scripted paste, through the same `applyPaste`
   * the GUI and the browser use, so s3270 can be the oracle for the paste rules.
   *
   * ## THE LOCK RULES ARE THE STRING SCRIPT'S, NOT `String()`'S
   *
   * `PasteString_action` only parses; the paste runs in the string script (Common/stringscript.c),
   * which tests the keyboard FIRST: an operator error fails ("Operator error", :115-120), a lock
   * that can clear on its own -- awaiting the host, `KBWAIT_MASK` -- waits (`task_kbwait`,
   * :125-128; `task_can_kbwait`, Common/task.c:5053-5056), and any other lock, not connected
   * among them, fails ("Canceled", :134-145). Only then does it call
   * `emulate_uinput(pdata, .., true, margin)` (:147-150), all at once. So this waits for the
   * unlock the way `Wait(Unlock)` does -- with our mandatory timeout, where s3270 has none -- and
   * ALSO for queued typeahead to drain, so a `String()` queued before this lands before it, as it
   * would in s3270's one task queue.
   *
   * ## A SHORT PASTE IS STILL `ok` -- UNLESS IT RAISED AN OPERATOR ERROR
   *
   * `PasteString_action` returns true unconditionally (Common/kybd.c:3697) and the script ignores
   * `emulate_uinput`'s return (stringscript.c:149), so a paste that merely stopped early is not
   * an error. `applyPaste`'s warning goes out as a `data:` line ahead of `ok`, prefixed with the
   * action's name, which is how `Transfer()` reports its own non-failures. But right after the
   * paste the script checks for an INDUCED operator error -- a character refused by a protected
   * or numeric field -- and fails with "Operator error" (stringscript.c:166-170). Measured:
   * b3270 -clear overlayPaste answers a paste onto a protected cell with "Keyboard locked" and
   * "Operator error" (scripts/paste-s3270.mjs). The warning is kept ahead of the error line.
   *
   * ## NVT MODE FAILS AT ONCE: A DELIBERATE DIFFERENCE
   *
   * Connected but not yet in 3270 mode is two states. Still negotiating is x3270's
   * `KL_AWAITING_FIRST`, a waitable lock (`KBWAIT_MASK`, Common/task.c:262), so that waits like a
   * host lock. Talking NVT -- the host has sent text outside 3270 mode (`Session.isNvtMode`) -- is
   * different: s3270's paste then SENDS THE TEXT TO THE HOST as NVT characters (`key_UCharacter`'s
   * `IN_NVT` branch, `net_sends`, Common/kybd.c:1877-1881). This client has no NVT mode and sends
   * nothing, so "not in 3270 mode", at once, is the honest answer -- `Transfer()`'s words -- and
   * not a wait that can only end in "timed out waiting for Unlock". A host that sends a banner
   * before negotiating 3270 fails here too, where s3270 would have typed into it.
   */
  private async pasteString(args: string[], data: string[]): Promise<void> {
    const parsed = pasteStringArgs(args);
    if (parsed === undefined) return;
    const s = this.session;
    const waitable = (): boolean => s.isConnected() && !s.oia.isOperatorError() && !s.isNvtMode()
      && (!s.is3270Mode() || s.oia.waitingForHost
        || s.oia.keyboard === KeyboardState.EnterInhibit || s.oia.typeahead);
    const deadline = Date.now() + this.defaultWait * 1000;
    while (waitable()) {
      if (Date.now() >= deadline) throw new Error('PasteString(): timed out waiting for Unlock');
      await new Promise((r) => setTimeout(r, 10));
    }
    if (!s.isConnected()) throw new Error('PasteString(): not connected');
    if (s.isNvtMode()) throw new Error('PasteString(): not in 3270 mode');
    if (s.oia.isInhibited()) throw new Error(`PasteString(): input inhibited (${s.oia.toText()})`);
    const outcome = applyPaste(s, parsed.text, this.pasteModes, { margin: parsed.margin });
    if (outcome.warning !== undefined) data.push(`PasteString(): ${outcome.warning}`);
    if (s.oia.isOperatorError()) throw new Error('PasteString(): Operator error');
  }

  // -------------------------------------------------------------------------
  // Transfer()
  // -------------------------------------------------------------------------

  /**
   * `Transfer(keyword=value,...)` — drive one IND$FILE transfer to completion.
   *
   * ## THE SHAPE OF THIS, AND WHY IT FITS `dispatch` RATHER THAN FIGHTING IT
   *
   * Every other command here is one screen action; this is a multi-round-trip
   * conversation. It nonetheless belongs in the same place, because `dispatch` is
   * already `async` and `Wait()` already owns the pattern this needs: poll a
   * predicate over the session's state against a real-time deadline
   * (`this.wait`'s loop, and the note there on why it uses `Date.now` and not the
   * injectable clock). A transfer is that loop, with a state machine's `step`
   * instead of a boolean predicate. No new timing mechanism is introduced and no
   * event-driven observer is registered — the design doc's "observer, not a
   * session feature" applies to `Session`, which is untouched, and the runner is
   * the only thing subscribing to anything.
   *
   * The alternative — an `ftState` field on the Runner, stepped from the `screen`
   * event, with `Transfer()` returning immediately — was rejected: the s3270 line
   * protocol has no way to report a completion that arrives after the `ok`, so
   * every script would need a `Wait(TransferComplete)` that does not exist, and a
   * half-finished transfer would survive into the next command.
   *
   * ## THE ORDER OF OPERATIONS IS THE ERROR-HANDLING RULE
   *
   * The design doc: "A local file error — unreadable source, or destination
   * existing without `Exist=replace` — fails BEFORE the host command is typed, so
   * the host is never left sitting in transfer mode waiting for a client that has
   * already given up." So everything that can be checked locally is checked
   * first: the keywords, the connection, the source file, the destination. Only
   * then does anything reach the host.
   *
   * ## GEOMETRY IS NO LONGER ONE OF THEM
   *
   * Under host-chooses-the-protocol we cannot know CUT was chosen until the host
   * answers — x3270's `ft_running` merely REPORTS which protocol arrived
   * (`ft.c:556`) and has no selection logic at all — so a 24x80 demand made before
   * the host is asked is a demand made on no evidence. Both engines are now built
   * and the first frame decides; see
   * `docs/superpowers/specs/2026-09-25-transfer-protocol-selection-design.md`.
   * The accepted cost is that a CUT-only host at 43x80 is primed before we find
   * out, measured on VM/370 as MECAFF refusing with its own text in about a second.
   */
  private async transfer(args: string[], data: string[]): Promise<void> {
    const { request, command } = transferCommand(args);

    // THE OPERATOR'S OWN REQUEST, ANSWERED FIRST. Currently only a clamped `BufferSize`,
    // and it is reported BEFORE anything else happens: the clamp changes both the frames
    // we put on the wire and the size we advertise to the host, so an operator who tuned
    // it deliberately may want to stop rather than discover it in a trace afterwards.
    // Same drain as `transfer.warnings` below, so the two read alike in a reply.
    for (const warning of request.warnings ?? []) data.push(`Transfer(): ${warning}`);

    // Ascii line ends (`frontend/src/lineEnds.ts`), then the remap (`frontend/src/remap.ts`)
    // OUTSIDE them, same order as `startTransfer`: x3270's order on a send, equivalent on a
    // receive. The page is read HERE, once, when the transfer starts. TWO wraps now, so the
    // send's read below and the receive's write/append both go through both. `startTransfer`
    // (`transferRun.ts`) wraps the same way; this method does not call `startTransfer` at all —
    // it builds its own engines and does its own file I/O, which is why the wiring had to be
    // duplicated here rather than inherited.
    const rawFiles = this.requireFiles();
    const lined = convertsLineEnds(request) ? withLineEnds(rawFiles) : rawFiles;
    const files = request.remap ? withRemap(lined, this.session.currentCodePage()) : lined;

    if (!this.session.is3270Mode()) {
      // x3270's `ftUnableNot3270`, "not in 3270 mode" (fb-common:47).
      throw new Error('Transfer(): not in 3270 mode');
    }

    // The local side. For a send this reads the whole file into memory, which is
    // what the state machine wants anyway: `CutTransfer` TAKES THE BYTES UP FRONT
    // SO IT CAN ANSWER A RETRANSMIT without re-reading. That, and not throughput,
    // is the reason this is not streamed.
    //
    // THIS SENTENCE USED TO END "a file big enough to matter would take hours over
    // CUT regardless", which is false. It is the FOURTH copy of that claim found --
    // the others were in `transferRun.ts:97`, this plan's own spec, and a Task 2
    // comment -- and the only one no audit had looked for, because nothing cited it.
    // Measured figures (`docs/live-testing.md:413`: ~15 ms/frame, 1.727x expansion)
    // put 10 MB at ~2.4 MINUTES over CUT and ~10 seconds over DFT. See
    // `transferRun.ts`, which carries the arithmetic and the frame-latency caveat.
    let source: Uint8Array | undefined;
    if (request.direction === 'send') {
      try {
        source = files.read(request.localFile);
      } catch (err) {
        throw new Error(
          `Transfer(): cannot read local file ${request.localFile}: ` +
            `${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else if (request.exist === 'keep' && files.exists(request.localFile)) {
      // `if (p->receive_flag && !p->append_flag && !p->allow_overwrite) { ...
      // popup_an_error(AnTransfer "(): File exists"); }` (ft.c:666-674). Same
      // message as x3270's, with the path added because a script that transfers
      // several files needs to know which one.
      throw new Error(`Transfer(): file exists: ${request.localFile} (use Exist=replace or append)`);
    }

    // BOTH ENGINES, over the SAME source buffer. The host chooses the protocol,
    // not us, so we cannot know which we need until the first frame lands. Both
    // want their bytes up front anyway — CUT to answer a retransmit, DFT to answer
    // a GET — so this costs one object over one Uint8Array, not a second copy.
    const transfer = new CutTransfer({
      direction: request.direction,
      ...(source !== undefined ? { data: source } : {}),
    });
    const dft = new DftTransfer({
      direction: request.direction,
      ...(source !== undefined ? { data: source } : {}),
      // `BufferSize=N` REACHES THE ENGINE, and this line is the one that closes a real bug
      // rather than adding a feature: without it the engine always took its 16384 default
      // while the DDM Query Reply advertised whatever the session was given, so the two
      // could differ by 32x -- promising the host one frame size and sending another.
      // `Session.startDftTransfer` now reads the size back OFF this engine for the
      // advertisement, so there is one number and both sides read it.
      ...(request.bufferSize === undefined ? {} : { bufferSize: request.bufferSize }),
    });

    // REGISTERED BEFORE THE HOST IS TOLD ANYTHING, and the order is load-bearing: a
    // fast host's first 0xd0 arrives from inside `handleRecord`, before any runner
    // code runs again, and `handleTransferData` needs a registered transfer at that
    // moment. Registering after `sendAID(ENTER)` would lose the first frame of a
    // fast transfer to a race. Putting NOTHING on the wire is what makes this safe
    // to do before the CUT path has been ruled out.
    this.session.startDftTransfer(dft);
    // SET HERE, where the transfer is REGISTERED -- the same point `transferRun.ts`'s
    // `startTransfer` sets it (Task 10, spec section A's `KL_FT`): a keystroke made from here
    // on must be dropped-with-alarm by `Session.run`, not queued to land on the host's
    // post-transfer READY screen. CLEARED IN THE `finally` BELOW, the ONE place every exit
    // from this method passes through -- success, a thrown failure (including the timeout
    // `runTransferFrames` reports as `!result.ok`, turned into a throw just below), and any
    // local error this function itself might throw after this line. `Session.handleClose` is
    // the separate backstop for a connection dropping mid-transfer, exactly as `transferRun.ts`
    // relies on it rather than clearing the flag itself on that path.
    this.session.transferring = true;
    try {
      // NOW the host is involved. Everything from here can leave it in transfer
      // mode, which is why nothing above could.
      this.primeAndType(command);
      // The screen just before Enter, after typing: a deadline that finds the transfer NEVER
      // STARTED quotes the rows the host changed since. See `frontend/src/transferStart.ts`.
      const before = screenRows(this.session.screen);
      this.session.sendAID(AID.ENTER);

      const result = await this.runTransferFrames(transfer, dft, before);

      for (const warning of transfer.warnings) data.push(`Transfer(): ${warning}`);

      if (!result.ok) {
        // The host's own text, which `CutTransfer` has already substituted
        // `ftHostCancel` into if the host sent none. Thrown rather than pushed, so
        // the reply's last line is `error`.
        throw new Error(`Transfer(): ${result.error}`);
      }

      if (request.direction === 'receive') {
        // `result.data` is always present for a successful receive (`CutTransfer.
        // success()`), but the type allows its absence, and an empty file is a
        // legitimate transfer.
        const bytes = result.data ?? new Uint8Array(0);
        if (request.exist === 'append') files.append(request.localFile, bytes);
        else files.write(request.localFile, bytes);
      }

      // `ftComplete: Transfer complete, %i bytes transferred` (fb-common:31).
      //
      // FROM WHICHEVER ENGINE RAN. The counters are per-engine and not
      // interchangeable — `bytesTransferred` on CUT, `transferred` on DFT — so
      // reporting CUT's unconditionally would tell a script that a successful DFT
      // transfer moved 0 bytes. That is the one number a caller checks against the
      // host's own listing, and a success line contradicting itself is worse than no
      // line. `dft.complete` is the discriminator: it is set only by the engine that
      // actually finished.
      const moved = dft.complete ? dft.transferred : transfer.bytesTransferred;
      data.push(`Transfer complete, ${moved} bytes transferred`);
    } finally {
      this.session.transferring = false;
    }
  }

  private requireFiles(): TransferFiles {
    if (this.files === undefined) {
      // The same division of labor as Replay(): this file imports no `node:fs`,
      // so main.ts injects the real implementation and a test injects an
      // in-memory one.
      throw new Error('Transfer() requires the file system; construct the Runner with a `files` option');
    }
    return this.files;
  }

  /**
   * Erase the input field and type the command into it. x3270's `kybd_prime`
   * (kybd.c:4367-4438), called from `ft_go` (ft.c:775).
   *
   * x3270 uses the return value as a capacity check — `if (flen <= 0 || flen <
   * vb_len(&r) - 1)` fails with `ftUnableTooSmall` (ft.c:776-801), the `- 1`
   * discounting the trailing newline it appends. We do the same test against the
   * command length, because a command truncated at the field boundary is a
   * command the host will reject in a way that looks like a protocol fault.
   *
   * ONE DIVERGENCE, stated because it is reachable. x3270 searches for the next
   * unprotected field starting AT THE CURSOR (`next_unprotected(cursor_addr)`,
   * kybd.c:4412); we fall back to the FIRST typable field on the screen
   * (`Keyboard.home`, which is `Screen.firstUnprotectedStart`). They differ only
   * when the cursor sits in a protected area of a screen with several input
   * fields, and on the panels that matter — a TSO READY prompt, a CMS command
   * line — there is exactly one. Going to the first field is also the safer of
   * the two guesses: it cannot wrap around into a field the operator was in the
   * middle of.
   */
  private primeAndType(command: string): void {
    const s = this.session.screen;
    const k = this.session.keyboard;

    if (this.session.oia.isInhibited()) {
      // x3270's `ftUnableLocked`, "keyboard locked" (fb-common:46). A script
      // should have reached a settled prompt with Wait(Settle) or
      // Wait(InputField) first.
      throw new Error('Transfer(): cannot begin transfer: keyboard locked');
    }

    // An unformatted screen has no fields to erase and no capacity to measure —
    // x3270 guesses at the run of nulls and spaces from the cursor
    // (kybd.c:4389-4403) and leaves it to the host to make sense of. We refuse
    // instead: IND$FILE is typed at a command prompt, every host that offers one
    // paints it as a field, and an unformatted screen at this point means the
    // script is somewhere it did not think it was — a VM/370 logon banner, say.
    // Failing here is recoverable; typing a transfer command into a logon screen
    // is not.
    if (!s.isFormatted()) {
      throw new Error('Transfer(): cannot begin transfer: no input field (screen is unformatted)');
    }

    const atCursor = s.fieldAt(s.cursor);
    const usable = atCursor !== null && !atCursor.protected && !s.isFieldAttribute(s.cursor)
      && atCursor.length > 0;
    if (usable) {
      k.moveCursor(atCursor.start);
    } else {
      k.home();
      const homed = s.fieldAt(s.cursor);
      if (homed === null || homed.protected) {
        // `ftUnableNoField`, "no input field" (fb-common:48).
        throw new Error('Transfer(): cannot begin transfer: no input field');
      }
    }

    const field = s.fieldAt(s.cursor);
    if (field === null || field.length < command.length) {
      // `ftUnableTooSmall`, "input field too small" (fb-common:49), with the two
      // numbers, because the operator's fix depends on which panel they are on.
      throw new Error(
        `Transfer(): cannot begin transfer: input field too small ` +
          `(${field?.length ?? 0} cells for a ${command.length}-character command)`,
      );
    }

    // "Erase it" (kybd.c:4430-4435): the whole field is nulled before typing, so
    // whatever the operator or the host left there does not become part of the
    // command. eraseEOF from the field start does exactly that, and sets MDT.
    k.eraseEOF();
    if (!k.typeString(command)) {
      // typeString stops at the first refusal and the OIA says why. Cannot
      // normally happen — the lock and the capacity are both checked above — but
      // a half-typed command must be reported, not sent.
      throw new Error(`Transfer(): input inhibited while typing the command (${this.session.oia.toText()})`);
    }
  }

  /**
   * The frame loop: wait for a CUT frame, step the machine, send its AID, repeat.
   *
   * `Date.now`, not `this.clock`, for the same reason `wait()` gives: the
   * injectable clock exists to make the status line deterministic, and driving a
   * real timeout from a frozen test clock would spin forever.
   *
   * TWO DEADLINES, because the two ways a transfer wedges look different — see
   * `TRANSFER_TIMEOUT_MS`. A timeout is reported as a failure rather than thrown,
   * so the caller's single "did it work" branch handles it. A transfer that NEVER
   * STARTED (no CUT frame, no DFT frame) gets the shared `describeNonStart` text,
   * x3270's "did not start" plus the host's changed rows; one that started says the
   * host may still be mid-transfer: we deliberately do NOT invent an abort
   * sequence here. x3270's abort writes the response area and presses PF2
   * (`cut_abort`, ft_cut.c:662-678), which is `CutTransfer`'s to do from a frame
   * it has parsed; synthesising one from the runner would put bytes on the wire
   * that no captured session contains, and the honest failure is better than an
   * untested guess. The operator's recovery is Attn or Clear, as it would be from
   * a real terminal.
   */
  private async runTransferFrames(
    transfer: CutTransfer, dft: DftTransfer, before: readonly string[],
  ): Promise<TransferResult> {
    const overallDeadline = Date.now() + this.transferMs;
    // The screen the host wrote most recently that we have already processed.
    // A frame is "new" only once the host has written again, otherwise the first
    // poll after an ack would re-process the frame still sitting in the buffer.
    let processedOutput = this.outputCount;
    // Did the host paint anything that was NOT a CUT frame? Only the timeout
    // message reads it: "nothing at all" and "screens, none of them a frame" want
    // different diagnoses and an operator cannot tell them apart from a deadline.
    let sawNonFrameScreen = false;
    // Has a CUT frame been processed? With `dft.started`, the "did the transfer start" test.
    let cutStarted = false;

    for (;;) {
      // NO SEPARATE "CHECK STATE BEFORE WAITING" LINE HERE, and its absence is
      // deliberate rather than an omission. A whole DFT transfer really can begin AND
      // FINISH inside `sendAID(ENTER)`'s record handling — the frames arrive from
      // `onRecord` and nothing yields to the runner in between — leaving no later
      // host write to wake a poll, so the plan asked for an `if (dft.complete)` here.
      // It was written and then DELETED as redundant: `!dft.complete` in the `while`
      // below exits the poll on its first evaluation and the check after the loop
      // returns the identical value. Measured — removing the extra line left the
      // whole suite green, INCLUDING the test written for exactly that synchronous
      // case ("a DFT transfer that finishes before the poll loop"), so it was
      // decoration. The spec's rule: "If nothing does, the call is decoration and
      // should be deleted rather than kept."
      const frameDeadline = Math.min(Date.now() + this.transferFrameMs, overallDeadline);
      // TWO WAKE CONDITIONS NOW, and the reason is not the obvious one. A DFT
      // transfer DOES bump `outputCount` — `emit('screen')` fires once per record
      // handled and a DFT frame arrives as a WriteStructuredField record — but it
      // never paints a CUT frame, so `looksLikeCutFrame` stays false and this inner
      // loop would never exit. A healthy DFT run would spin to `transferMs`.
      //
      // `looksLikeCutFrame`, NOT `isCutFrame`: with the geometry gate above gone
      // this loop runs at any geometry, and `isCutFrame` THROWS rather than
      // answering on anything but 24x80 (`frames.ts:314`).
      while (!dft.complete
        && (this.outputCount === processedOutput || !looksLikeCutFrame(this.session.screen))) {
        if (this.outputCount !== processedOutput) {
          // The host wrote, and it was not a CUT frame. Consume it so the next poll
          // is about the NEXT host write, and remember that it happened.
          sawNonFrameScreen = true;
          processedOutput = this.outputCount;
        }
        if (Date.now() >= frameDeadline) {
          const overall = Date.now() >= overallDeadline;
          if (!cutStarted && !dft.started) {
            // NEVER STARTED: no CUT frame and no DFT frame of any kind, so the host is not in
            // transfer mode and "may still be in transfer mode" would be false. x3270's words
            // and the host's own, from the function the event-driven driver also calls, so the
            // two cannot drift (owner's decision 2026-11-12).
            return {
              ok: false,
              error: describeNonStart({
                seconds: (overall ? this.transferMs : this.transferFrameMs) / 1000,
                before, after: screenRows(this.session.screen),
                keyboardLocked: this.session.oia.isInhibited(), sawHostWrite: sawNonFrameScreen,
                ddmAdvertised: this.session.ddmAdvertised,
                rows: this.session.screen.rows, cols: this.session.screen.cols,
              }),
            };
          }
          const why = overall
            ? `did not complete within ${this.transferMs / 1000}s`
            : `no CUT frame from the host within ${this.transferFrameMs / 1000}s`;
          // WHAT WAS OBSERVED, not what we guess, and the same two rows the
          // event-driven driver reports. Mutually exclusive by construction; when
          // neither applies the message stays bare, because a 24x80 host painting
          // non-frames has ignored the command and naming either would mislead.
          let extra = '';
          if (sawNonFrameScreen && this.session.screen.size !== 1920) {
            // FALLBACK ONLY. Measured on VM/370: MECAFF answers with its own text
            // and CMS recovers in about a second, so the host's wording beats ours
            // whenever it arrives. This row is for a host that goes quiet instead.
            extra = ` (host may want 24x80; this session is `
              + `${this.session.screen.rows}x${this.session.screen.cols})`;
          } else if (!sawNonFrameScreen && !this.session.ddmAdvertised) {
            // Earns its place: DDM has defaulted ON since 2026-09-29, so this fires only
            // when the operator passed `-ddm off` explicitly -- and a host that speaks
            // only DFT cannot choose DFT unless we advertised QCODE 0x95, so that operator
            // is exactly who needs telling.
            extra = ' (DDM was not advertised; a host that speaks only DFT needs -ddm on)';
          }
          return {
            ok: false,
            // FROM WHICHEVER ENGINE RAN, which this said `transfer.bytesTransferred` for -- the CUT
            // counter, ZERO BY CONSTRUCTION on a DFT transfer because the CUT engine never ran. A
            // DFT transfer that stalled after moving 150 KB reported `after 0 bytes`, and in the
            // event-driven driver that same zero was read as evidence that no frames were arriving
            // at all. A nonzero `dft.transferred` is proof DFT ran, since the CUT path releases the
            // DFT registration on its first frame. See `transferRun.ts`'s `bytesMoved`.
            error: `transfer ${why} after `
              + `${dft.transferred > 0 ? dft.transferred : transfer.bytesTransferred} bytes; `
              + `the host may still be in transfer mode (press Attn or Clear)${extra}`,
          };
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      // The loop may have exited because DFT finished rather than because a frame
      // arrived, so re-test before touching the screen: `transfer.step` would read
      // CUT offsets out of a screen no CUT frame was ever painted into.
      if (dft.complete) {
        return dft.result ?? { ok: false, error: 'DFT transfer ended without a result' };
      }
      processedOutput = this.outputCount;
      cutStarted = true;

      // CUT HAS WON. Release the DFT registration before stepping, so a stray
      // inbound read cannot replay a retained frame at a host now running CUT.
      this.session.cancelDftTransfer();

      // `step` may mutate the screen — an abort response, or a whole upload frame
      // — and the AID it returns is what sends those bytes, so the two must not
      // be separated.
      const step = transfer.step(this.session.screen);
      if (step.ack !== undefined) this.session.sendAID(step.ack);
      if (step.done !== undefined) return step.done;
    }
  }

  /**
   * Wait(Output|Unlock|3270Mode[,seconds]).
   *
   * A timeout is mandatory, not optional: without one, a script against a host
   * that never unlocks the keyboard hangs forever.
   *
   * Note this uses Date.now, NOT this.clock. The injectable clock exists to make
   * the status line's timing field deterministic in tests; a real timeout needs
   * real elapsed time, and driving it from a frozen test clock would spin
   * forever.
   */
  private async wait(args: string[]): Promise<void> {
    const what = (args[0] ?? 'Unlock').toLowerCase();
    const seconds = args[1] !== undefined ? Number(args[1]) : this.defaultWait;
    const deadline = Date.now() + seconds * 1000;

    const startingOutput = this.outputCount;
    let settleLast = -1;
    let settleSince = 0;
    const done = (): boolean => {
      switch (what) {
        case 'output': return this.outputCount > startingOutput;
        // Both halves are needed, and the second was added with enter-inhibit.
        //
        // waitingForHost alone was sufficient while every host-imposed lock set
        // it — AwaitingFirstWrite on connect and SystemWait on an AID both do.
        // EnterInhibit does not: it is raised by answering a Query, which sends
        // no AID and is not the host writing, so nothing sets that flag and
        // Wait(Unlock) would return over a keyboard that still refuses input.
        // The next String() would then fail as "input inhibited" — the exact
        // failure mode the Wait(Settle) comment below records from a live run.
        //
        // x3270 blocks Wait(Unlock) on enter-inhibit: TS_WAIT_UNLOCK's test is
        // `if (KBWAIT) { return any; }` (Common/task.c:2276-2279), and
        // KBWAIT_MASK lists the bit — `#define KBWAIT_MASK (KL_OIA_LOCKED|
        // KL_OIA_TWAIT|KL_DEFERRED_UNLOCK|KL_ENTER_INHIBIT|KL_AWAITING_FIRST|
        // KL_FT|KL_BID)` (task.c:262).
        //
        // Deliberately tests EnterInhibit BY NAME rather than isInhibited(),
        // narrow to the one state that was missing. The broad version would
        // also start blocking on ProgramCheck, which today returns immediately
        // because programCheck() clears waitingForHost (`Session.programCheck`) — and
        // blocking there would be wrong as well as out of scope, since only the
        // operator's Reset clears a program check, so the wait could do nothing
        // but burn its timeout. x3270's mask likewise omits the operator-error
        // bits (KL_OERR_MASK is absent from KBWAIT_MASK above) for that reason.
        case 'unlock':
          return !this.session.oia.waitingForHost
            && this.session.oia.keyboard !== KeyboardState.EnterInhibit;
        case '3270mode': return this.session.is3270Mode();
        case 'settle': {
          // Wait for the host to stop sending. Distinct from Output (which fires
          // on the FIRST record) and from Unlock (which can return before any
          // record arrives). tnz uses this technique: poll until the session's
          // byte count stops changing, then proceed (ati.py:1965-1976).
          //
          // Needed because VM/370 sends one logical screen as several records —
          // a banner, then the panel carrying the IC — so a predicate that is
          // briefly true between records fires too early.
          // Three conditions, all necessary:
          //  - at least one record has arrived (a session that has received
          //    nothing is not "settled", it is unstarted);
          //  - the record count has been stable for SETTLE_MS;
          //  - the keyboard is usable, because a settled screen we may not type
          //    into is not ready. Without this last check the wait returned with
          //    the keyboard still locked and the very next String() failed as
          //    "input inhibited" — observed live, and it is what made record 0 of
          //    the conformance comparison differ.
          const now = this.session.recordCount();
          if (now === 0) return false;
          if (settleLast !== now) {
            settleLast = now;
            settleSince = Date.now();
            return false;
          }
          if (Date.now() - settleSince < SETTLE_MS) return false;
          if (this.session.oia.isInhibited()) return false;

          // And there must be somewhere to type. An unlocked keyboard is not
          // enough: this host settles briefly on a status screen that has 28
          // fields, none of them typable, with the cursor on a protected cell —
          // then replaces it with the logon panel. Returning on the first quiet
          // moment therefore hands the script a screen it cannot type into, and
          // the next String() fails as "input inhibited". Intermittent, because
          // whether the panel has landed depends on timing.
          //
          // A screen with no typable field at all is a legitimate final state
          // (an output-only panel), so this cannot be an unconditional
          // requirement — it applies only while the host is still sending. Hence
          // the check is "typable OR the stream has been quiet a long time".
          const sc = this.session.screen;
          const typable = sc.typableFields().length > 0;
          if (typable) return true;
          return Date.now() - settleSince >= SETTLE_QUIET_MS;
        }
        case 'inputfield': {
          // Wait until the cursor is sitting somewhere typable. This is the
          // condition scripts actually want after Enter, and unlike
          // Wait(Output) it tests SCREEN STATE rather than an event, so it
          // cannot be missed by arriving too early. x3270 has the same
          // condition (TS_WAIT_IFIELD, task.c:135).
          //
          // Needed because a host may send several records for one logical
          // screen: VM/370 sends its banner and then the logon panel, and only
          // the second carries the IC that puts the cursor in a field. A script
          // that types after the first one lands on a protected cell.
          if (this.session.oia.isInhibited()) return false;
          const sc = this.session.screen;
          const f = sc.fieldAt(sc.cursor);
          return f !== null && !f.protected;
        }
        default: throw new Error(
          `Wait: unknown condition ${args[0]} (expected Output, Unlock, Settle, 3270Mode or InputField)`);
      }
    };

    if (done()) return;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
      if (done()) return;
    }
    throw new Error(`timed out waiting for ${args[0] ?? 'Unlock'}`);
  }
}
