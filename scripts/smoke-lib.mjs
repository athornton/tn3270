/**
 * Helpers shared by the smoke scripts (`install-smoke.mjs`, `package-smoke.mjs`) and the GUI
 * harness `packages/gui/scripts/connect.mjs`: bounded spawns that kill their whole process tree,
 * failure reporting, the display an Electron needs, the throwaway telnet server whose reply is the
 * oracle for "the client connected in plaintext", and a fake host that reaches 3270 mode.
 *
 * Moved here, not copied, so the two smoke scripts share one copy of the kill and display rules.
 * NOT YET connect.mjs: it imports `descendants`, `sleep`, `startHost`, `startServer` and `until`
 * from here but keeps its own `alive`/`launch`/`kill` (repo Electron via `guiEnv`, no Windows
 * path), so those can still drift from `gone`/`launch`/`killTree` below. Nothing in this module
 * resolves Electron at load time (see `displayEnv`).
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import net from 'node:net';

const win = process.platform === 'win32';

// ---------------------------------------------------------------------------------------------
// Failures

export class CheckFailed extends Error {}
export const fail = (why) => { throw new CheckFailed(why); };

/** A run's result summarized for a failure message, so a FAIL line says what actually came back. */
export function said(r) {
  const clip = (s) => JSON.stringify(s.length > 300 ? `${s.slice(0, 300)}...` : s);
  return `exit ${r.code}${r.signal ? ` signal ${r.signal}` : ''}${r.timedOut ? ' (TIMED OUT)' : ''}, `
    + `stdout ${clip(r.stdout)}, stderr ${clip(r.stderr)}`;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits for `promise` to settle or `ms` to pass, whichever is first: true when the promise won.
 * The timer is ALWAYS cleared, win or lose. Racing a bare sleep against the promise leaves the
 * losing sleep's timer pending, and a pending timer keeps Node alive: package-smoke and the store
 * probe sat idle for ~2 minutes after their last `ok` (CI runs 43065643116, 43142211500;
 * measured here: 116 s), the LAUNCH_MS sleep of the last drawsGolden still counting down. NOT
 * unref'd: while it is being waited on, the wait must hold the process.
 */
export async function within(promise, ms) {
  let timer;
  const timeout = new Promise((r) => { timer = setTimeout(() => r(false), ms); });
  try {
    return await Promise.race([promise.then(() => true, () => true), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Polls `cond` until true or `ms` elapse; true when it held. */
export async function until(cond, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (cond()) return true;
    await sleep(100);
  }
  return cond();
}

// ---------------------------------------------------------------------------------------------
// Processes

/** Children started as their own process-group leader (`group: true`, POSIX). */
const GROUPED = new WeakSet();

/** True once `pid` no longer exists. `process.kill(pid, 0)` throws ESRCH for a dead process. */
export function gone(pid) {
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}

export function killTree(child) {
  const exited = child.exitCode !== null || child.signalCode !== null;
  if (win) {
    // Not after the root has exited: Windows reuses PIDs, and /T from a reused one would kill a
    // stranger's tree. A caller that must prove no child outlived it checks by other means.
    if (exited) return;
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 30_000 });
  } else if (GROUPED.has(child)) {
    // A detached child leads its own process group: SIGKILL the GROUP, which takes Electron and
    // its zygote/GPU/renderer children along with any launcher. Sent even when the leader has
    // exited, because its children can still be in the group. SIGKILL to a launcher alone could
    // not be forwarded, and would orphan Electron.
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group already empty */ }
  } else if (!exited) child.kill('SIGKILL');
}

/** True when no process is left in the process group `pgid` (POSIX). */
export function groupEmpty(pgid) {
  try { process.kill(-pgid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}

/**
 * Starts `cmd` with `env` and returns at once: `{ child, stdout, stderr, exited, closed }`, the
 * output fields growing as it runs. `group`: its own process group (POSIX), so `killTree` can
 * take the whole tree. `spawnOptions` is merged into spawn's options (e.g. `shell` on Windows).
 */
export function launch(cmd, args, env, { group = false, spawnOptions = {} } = {}) {
  const detached = group && !win;
  const child = spawn(cmd, args, { windowsHide: true, ...spawnOptions, env, stdio: ['pipe', 'pipe', 'pipe'], detached });
  if (detached) GROUPED.add(child);
  const p = { child, stdout: '', stderr: '', exited: false, error: undefined };
  child.stdout.on('data', (d) => { p.stdout += d; });
  child.stderr.on('data', (d) => { p.stderr += d; });
  child.stdin.on('error', () => {}); // a program that exits before reading stdin is its caller's business
  p.closed = new Promise((resolve) => {
    child.on('error', (err) => { p.error = err; p.exited = true; resolve({ code: null, signal: null }); });
    child.on('close', (code, signal) => { p.exited = true; resolve({ code, signal }); });
  });
  return p;
}

/**
 * Runs `cmd` with `env`, feeding `input`; resolves `{ code, signal, stdout, stderr, timedOut }`.
 * Killed after `timeoutMs`, and then `timedOut` is set: a hung program fails its check, never the run.
 */
export async function run(cmd, args, env, { input = '', timeoutMs = 30_000, group = false, spawnOptions = {} } = {}) {
  const p = launch(cmd, args, env, { group, spawnOptions });
  p.child.stdin.end(input);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; killTree(p.child); }, timeoutMs);
  const { code, signal } = await p.closed;
  clearTimeout(timer);
  return { code, signal, stdout: p.stdout, stderr: `${p.stderr}${p.error ? p.error.message : ''}`, timedOut, child: p.child };
}

/** Every descendant of `pid`, from /proc (Linux only) -- read before a kill, checked after it. */
export function descendants(pid) {
  const parent = new Map();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      // Field 4 (ppid) comes after the parenthesised comm, which may itself contain spaces.
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      parent.set(Number(name), ppid);
    } catch { /* gone already */ }
  }
  const out = [];
  const queue = [pid];
  while (queue.length > 0) {
    const p = queue.shift();
    for (const [child, pp] of parent) if (pp === p) { out.push(child); queue.push(child); }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Display

/**
 * The display an Electron needs. `DISPLAY` set (a desktop, or CI under `xvfb-run`) is used as it
 * is; so is any non-Linux host. On Linux without one, this dev box's userspace Xvfb from
 * `xvfb.mjs` -- and with it the micromamba GUI libraries and fontconfig, which an installed or
 * packaged Electron needs exactly as the repo's does. Imported lazily: `xvfb.mjs` resolves the
 * repo's own Electron at load time, which a cli/tui/web run has no business touching.
 */
export async function displayEnv(env) {
  if (process.platform !== 'linux' || process.env.DISPLAY) return env;
  const { guiEnv } = await import('../packages/gui/scripts/xvfb.mjs');
  const g = guiEnv();
  const pick = ['DISPLAY', 'LD_LIBRARY_PATH', 'FONTCONFIG_PATH', 'FONTCONFIG_FILE'];
  return { ...env, ...Object.fromEntries(pick.filter((k) => g[k] !== undefined).map((k) => [k, g[k]])) };
}

// ---------------------------------------------------------------------------------------------
// The throwaway telnet servers

const IAC = 255, DO = 253, WILL = 251, TTYPE = 24;
const SB = 250, SE = 240, EOR = 239, BINARY = 0, OPT_EOR = 25;
/** A TLS record header's first two bytes: content type handshake (22), legacy version major 3. */
const TLS_HANDSHAKE = 0x16, TLS_VERSION_MAJOR = 0x03;

/**
 * The core both servers share: listen on 127.0.0.1 port 0, count connections, append every byte
 * any client sends to `seen.bytes`, and close by destroying every open socket. `onConnect(sock)`
 * runs once per connection and may return a per-chunk handler, called AFTER the chunk is appended.
 */
function listen(onConnect) {
  return new Promise((resolve) => {
    const seen = { connections: 0, bytes: Buffer.alloc(0) };
    const sockets = new Set();
    const server = net.createServer((sock) => {
      seen.connections++;
      sockets.add(sock);
      const onData = onConnect(sock);
      sock.on('data', (b) => {
        seen.bytes = Buffer.concat([seen.bytes, b]);
        onData?.(b);
      });
      sock.on('error', () => {});
      sock.on('close', () => { sockets.delete(sock); });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        seen,
        close: () => new Promise((r) => {
          for (const s of sockets) s.destroy();
          server.close(() => r());
        }),
      });
    });
  });
}

/**
 * A throwaway server on port 0 that records connections and what each client sent first. Unless
 * `silent`, it opens with `IAC DO TERMINAL-TYPE`, so `willTtype()` -- `IAC WILL TERMINAL-TYPE`
 * came back -- proves a PLAINTEXT telnet client, which a TLS client (sending a ClientHello)
 * cannot fake.
 *
 * `sawClientHello()` is the TLS half (15b host list): some connection's FIRST TWO BYTES were a TLS
 * record header, `0x16 0x03`, which a telnet client (whose first bytes are IAC replies, 0xFF)
 * never sends. A TLS client sends its ClientHello as soon as TCP connects, so no TLS server and no
 * key are needed: the handshake never completes, and the proof is in before it fails. Kept PER
 * CONNECTION, not searched for in `seen.bytes`, which concatenates every connection's bytes and
 * would match the pair anywhere in a later stream.
 */
export async function startServer({ silent = false } = {}) {
  /** Each connection's first two bytes, once two have arrived. */
  const heads = [];
  const srv = await listen((sock) => {
    if (!silent) sock.write(Buffer.from([IAC, DO, TTYPE]));
    let head = Buffer.alloc(0);
    let recorded = false;
    return (b) => {
      if (recorded) return;
      head = Buffer.concat([head, b]);
      if (head.length >= 2) {
        heads.push(head.subarray(0, 2));
        recorded = true;
      }
    };
  });
  const { seen } = srv;
  return {
    ...srv,
    willTtype: () => seen.bytes.includes(Buffer.from([IAC, WILL, TTYPE])),
    sawClientHello: () => heads.some((h) => h[0] === TLS_HANDSHAKE && h[1] === TLS_VERSION_MAJOR),
  };
}

/**
 * A fake host that goes all the way into 3270 mode, for a harness that has to TYPE: `startServer`
 * stops at `IAC DO TERMINAL-TYPE`, so a client connected to it has no screen and a locked keyboard.
 *
 * PORTED FROM `packages/tui/scripts/pty-smoke.py`'s `FakeHost`, the repo's one existing fake host
 * that reaches 3270 mode, with the same negotiation: `IAC DO TERMINAL-TYPE`; TERMINAL-TYPE SEND
 * once the client says WILL; once its `IS` arrives, EOR and BINARY both ways and, 300 ms later --
 * pty-smoke.py's `time.sleep(0.3)`, kept so the two hosts behave alike: it lets the client's
 * replies to that negotiation land before the screen does -- one Erase/Write, its screen less the
 * red field: a protected `HELLO TN3270` and an unprotected field on row 3 with the cursor in it
 * (the IC -- without it the cursor sits in the protected field and every keystroke is refused).
 *
 * Both triggers are matched on the connection's ACCUMULATED inbound bytes and fire once each, so
 * a reply split across TCP chunks is still seen and a repeated one is not answered twice.
 *
 * `screen` is the record sent: HOST_SCREEN unless a harness needs another (LIGHTPEN_SCREEN).
 *
 * `records()` is the ORACLE: the most recent connection's inbound 3270 records after its screen
 * went out (see `inboundRecords`). `screenSentAt()` says when that screen was written, so a harness
 * can wait on it rather than sleep past the 300 ms. One client per host is the intended use.
 *
 * `replies`, added for `packages/gui/scripts/print.mjs`'s continuous-save case: each inbound
 * record after the screen went out gets the NEXT entry of `replies` written back, once each, in
 * order -- a host that answers Enter with a second screen, so a harness can prove a continuous
 * screen trace survives the host replacing the screen mid-run. Checked on every chunk against the
 * ACCUMULATED record count (`conn.replied`), the same accumulation `records()` itself reads, so a
 * record split across TCP chunks still triggers its reply exactly once.
 *
 * GATED ON `screenSentAt`, NOT ON `screenAt`. `screenAt` is set the moment IS arrives, before the
 * 300 ms delay below actually writes `screen` to the socket -- a window in which a client cannot
 * legitimately have typed anything (it has not seen a screen to type into yet), but parsing
 * `conn.bytes` as records before the screen even went out would count whatever telnet negotiation
 * bytes happen to follow IS as if they were 3270 records. `screenSentAt` is set at the one moment
 * that matters: after `sock.write(screen)` has actually run.
 *
 * SKIPPED ENTIRELY when `replies` is empty (every caller but `print.mjs`'s continuous case), so
 * `inboundRecords` is not re-parsed, on every chunk, of every connection, for nothing.
 */
export async function startHost({ screen = HOST_SCREEN, replies = [] } = {}) {
  let last;
  const srv = await listen((sock) => {
    const conn = {
      bytes: Buffer.alloc(0), ttypeSent: false, screenAt: -1, screenSentAt: undefined, replied: 0,
    };
    last = conn;
    sock.write(Buffer.from([IAC, DO, TTYPE]));
    return (b) => {
      conn.bytes = Buffer.concat([conn.bytes, b]);
      if (!conn.ttypeSent && conn.bytes.includes(Buffer.from([IAC, WILL, TTYPE]))) {
        conn.ttypeSent = true;
        sock.write(Buffer.from([IAC, SB, TTYPE, 1, IAC, SE]));   // SEND
      }
      if (conn.screenAt < 0 && conn.bytes.includes(Buffer.from([IAC, SB, TTYPE, 0]))) {   // IS
        conn.screenAt = conn.bytes.length;
        sock.write(Buffer.from([
          IAC, DO, OPT_EOR, IAC, WILL, OPT_EOR, IAC, DO, BINARY, IAC, WILL, BINARY,
        ]));
        setTimeout(() => {
          if (!sock.destroyed) { sock.write(screen); conn.screenSentAt = Date.now(); }
        }, 300);
      }
      if (replies.length > 0 && conn.screenSentAt !== undefined) {
        const n = inboundRecords(conn.bytes.subarray(conn.screenAt)).length;
        while (conn.replied < Math.min(n, replies.length)) sock.write(replies[conn.replied++]);
      }
    };
  });
  return {
    ...srv,
    /**
     * When the most recent connection's screen was WRITTEN to its socket, in `Date.now()` ms, or
     * undefined before then. A time and not a flag, so a harness on the same machine can compare it
     * with a client-side clock: "painted after this" holds however late the harness looked.
     */
    screenSentAt: () => last?.screenSentAt,
    records: () => (last === undefined || last.screenAt < 0
      ? []
      : inboundRecords(last.bytes.subarray(last.screenAt))),
  };
}

/** cp037 for `HELLO TN3270`: the letter runs are NOT contiguous (A-I C1, J-R D1, S-Z E2). */
const HELLO_EBCDIC = {
  H: 0xC8, E: 0xC5, L: 0xD3, O: 0xD6, ' ': 0x40, T: 0xE3, N: 0xD5, 2: 0xF2, 3: 0xF3, 7: 0xF7, 0: 0xF0,
};
/** The 12-bit buffer address, the 3270 manual's 64-entry table. */
const ADDR = [
  0x40, 0xC1, 0xC2, 0xC3, 0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9, 0x4A, 0x4B, 0x4C, 0x4D, 0x4E, 0x4F,
  0x50, 0xD1, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E, 0x5F,
  0x60, 0x61, 0xE2, 0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x6F,
  0xF0, 0xF1, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8, 0xF9, 0x7A, 0x7B, 0x7C, 0x7D, 0x7E, 0x7F,
];
const addr12 = (a) => [ADDR[(a >> 6) & 0x3F], ADDR[a & 0x3F]];
const HOST_SCREEN = Buffer.from([
  // Erase/Write; WCC 0xC3 = reset + restore keyboard + reset MDT (0xC0 is the graphic encoding).
  0xF5, 0xC3,
  // SBA row 1, SF protected, the text.
  0x11, ...addr12(0), 0x1D, 0xF0, ...[...'HELLO TN3270'].map((c) => HELLO_EBCDIC[c]),
  // SBA row 3, SF unprotected, IC.
  0x11, ...addr12(160), 0x1D, 0x40, 0x13,
  IAC, EOR,
]);

/**
 * THE LIGHT PEN'S SCREEN (15d piece B), for `startHost({ screen: LIGHTPEN_SCREEN })`. Row 1 is
 * HOST_SCREEN's protected `HELLO TN3270`, the harnesses' `wait:` text. Rows 3-5 (0-origin 2-4)
 * are three DETECTABLE fields, attribute 0x24 = FA_PROTECT 0x20 | FA_INT_NORM_SEL 0x04
 * (include/3270ds.h:190,194), each starting with the designator character that
 * `lightpen_select` switches on (Common/kybd.c:2960-2976): a SPACE (Select AID), `&` (Enter
 * AID), `?` (toggles to `>` and sets the MDT, sends nothing). The label after each is plain
 * text. Column 1 (0-origin) of each row is the designator, so (2,1), (3,1) and (4,1) are inside
 * the fields for a harness to click. Then an unprotected field on row 7 with the IC, so the
 * keyboard has somewhere to be and Wait(InputField) has something to find.
 *
 * The attribute byte, like an address byte, is sent through the 64-entry graphic table: 0x24
 * goes out as ADDR[0x24], 0xE4 (as HOST_SCREEN's 0xF0 is 0x30, protected + numeric).
 */
export const LIGHTPEN_SCREEN = Buffer.from([
  0xF5, 0xC3,
  0x11, ...addr12(0), 0x1D, 0xF0, ...[...'HELLO TN3270'].map((c) => HELLO_EBCDIC[c]),
  0x11, ...addr12(160), 0x1D, ADDR[0x24], 0x40, /* SELECT */ 0xE2, 0xC5, 0xD3, 0xC5, 0xC3, 0xE3,
  0x11, ...addr12(240), 0x1D, ADDR[0x24], 0x50, /* ENTER */ 0xC5, 0xD5, 0xE3, 0xC5, 0xD9,
  0x11, ...addr12(320), 0x1D, ADDR[0x24], 0x6F, /* TOGGLE */ 0xE3, 0xD6, 0xC7, 0xC7, 0xD3, 0xC5,
  0x11, ...addr12(480), 0x1D, 0x40, 0x13,
  IAC, EOR,
]);

/**
 * THE CUT SCREEN (15d piece C2), for `startHost({ screen: CUT_SCREEN })`: HOST_SCREEN's protected
 * `HELLO TN3270` at (0,0) -- the harnesses' wait text -- then, on the SAME row, an unprotected
 * field holding known text for a Cut to blank: its attribute at address 20, `CUTME` at 21-25
 * (cp037 C3 E4 E3 D4 C5), a protected attribute at 26, and the IC at 21. Row 0, so
 * `select.mjs`'s `selx:` line, which prints row 0, shows the blanking. A SEPARATE screen and not
 * an edit to HOST_SCREEN, whose bytes other harnesses' expected records depend on (`select.mjs`'s
 * `7d c2 f4`, `connect.mjs`).
 */
export const CUT_SCREEN = Buffer.from([
  0xF5, 0xC3,
  0x11, ...addr12(0), 0x1D, 0xF0, ...[...'HELLO TN3270'].map((c) => HELLO_EBCDIC[c]),
  0x11, ...addr12(20), 0x1D, ADDR[0x00], 0xC3, 0xE4, 0xE3, 0xD4, 0xC5,
  0x1D, ADDR[0x20],
  0x11, ...addr12(21), 0x13,
  IAC, EOR,
]);

/** cp037 for PASTE_SCREEN's labels, each byte checked against `core`'s `cp037` table. */
const LABEL_EBCDIC = {
  N: 0xD5, A: 0xC1, M: 0xD4, E: 0xC5, D: 0xC4, R: 0xD9, ' ': 0x40, '=': 0x7E, '>': 0x6E,
};
/** Protected (0x20) and unprotected (0x00) attributes, through the graphic table as SF sends them. */
const PROT = ADDR[0x20], UNPROT = ADDR[0x00];

/**
 * THE PASTE SCREEN (15d piece C1), for `startHost({ screen: PASTE_SCREEN })`: the layout of
 * `formScreen` in packages/frontend/test/paste.test.ts, 0-origin rows and columns as there, so a
 * case there and a case in `paste-s3270.mjs` start from the same buffer.
 *
 * - (0,0): HOST_SCREEN's protected `HELLO TN3270`, the harnesses' wait text (formScreen has no
 *   attribute there; rows 0-2 are protected in both, here by this one and there by (23,41)'s);
 * - rows 3 and 4: a protected attribute at col 0, the label `NAME ===>` / `ADDR ===>` at 1-9, an
 *   unprotected attribute at 10 (data 11-30) and a protected one at 31;
 * - row 23: an unprotected attribute at col 0 (data 1-40), a protected one at 41;
 * - the IC at (3,11).
 */
export const PASTE_SCREEN = Buffer.from([
  0xF5, 0xC3,
  0x11, ...addr12(0), 0x1D, 0xF0, ...[...'HELLO TN3270'].map((c) => HELLO_EBCDIC[c]),
  ...[[3, 'NAME ===>'], [4, 'ADDR ===>']].flatMap(([row, text]) => [
    0x11, ...addr12(row * 80), 0x1D, PROT, ...[...text].map((c) => LABEL_EBCDIC[c]),
    0x1D, UNPROT,
    0x11, ...addr12(row * 80 + 31), 0x1D, PROT,
  ]),
  0x11, ...addr12(23 * 80), 0x1D, UNPROT,
  0x11, ...addr12(23 * 80 + 41), 0x1D, PROT,
  0x11, ...addr12(3 * 80 + 11), 0x13,
  IAC, EOR,
]);

/**
 * A SECOND SCREEN, for `startHost({ replies: [TRACE_SCREEN_2] })`: `packages/gui/scripts/print.mjs`'s
 * continuous-save case, which types into HOST_SCREEN's field and presses Enter, needs the host to
 * answer with something ELSE so the trace file shows the screen it replaced as well as the one
 * showing at stop. Erase/Write, protected `SCREEN TWO` at row 1 -- no unprotected field and no IC,
 * since nothing in that case types again after this screen paints.
 *
 * EBCDIC (cp037): S=0xE2, C=0xC3, R=0xD9, E=0xC5, N=0xD5, space=0x40, T=0xE3, W=0xE6, O=0xD6,
 * spelling `SCREEN TWO`.
 */
export const TRACE_SCREEN_2 = Buffer.from([
  0xF5, 0xC3,
  0x11, ...addr12(0), 0x1D, 0xF0, 0xE2, 0xC3, 0xD9, 0xC5, 0xC5, 0xD5, 0x40, 0xE3, 0xE6, 0xD6,
  IAC, EOR,
]);

/**
 * A SECOND REPLY OF THE OTHER KIND, for `startHost({ replies: [TRACE_WRITE_2] })`:
 * `packages/gui/scripts/print.mjs`'s own checkLoss case. `TRACE_SCREEN_2` above is an Erase/Write,
 * which clears the WHOLE buffer first (`Screen.clear(true)`) and so exercises `clear`'s own loss
 * record, not `checkLoss`'s per-cell one. This is a plain WRITE (command 0xF1, no erase): it lands
 * straight on top of HOST_SCREEN's own `HELLO TN3270`, at row 0 columns 1-5, overwriting `HELLO`
 * with `WRITE` and leaving ` TN3270` (columns 6-12) and every other cell -- row 2's typed field
 * included -- untouched. `Screen.setChar`'s `checkLoss` is what notices that overwrite and fires
 * the loss record, once, for the whole write (it unprimes itself on the first changed, non-blank
 * cell: `W` over `H`).
 *
 * EBCDIC (cp037): W=0xE6, R=0xD9, I=0xC9, T=0xE3, E=0xC5, spelling `WRITE`.
 */
export const TRACE_WRITE_2 = Buffer.from([
  0xF1, 0xC3,
  0x11, ...addr12(1), 0xE6, 0xD9, 0xC9, 0xE3, 0xC5,
  IAC, EOR,
]);

/**
 * The 3270 records in a client's inbound bytes, telnet stripped: `IAC WILL/WONT/DO/DONT x` and
 * `IAC SB ... IAC SE` dropped, `IAC IAC` is one 0xFF data byte, `IAC EOR` ends a record. Written
 * here from RFC 854/885, NOT shared with the client's telnet code, because it is what judges that
 * code: a parser imported from the client would agree with the client's bugs.
 */
function inboundRecords(b) {
  const out = [];
  let rec = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== IAC) { rec.push(b[i]); continue; }
    const cmd = b[i + 1];
    if (cmd === IAC) {
      rec.push(IAC);
      i++;
    } else if (cmd === EOR) {
      out.push(Buffer.from(rec));
      rec = [];
      i++;
    } else if (cmd === SB) {
      while (i < b.length && !(b[i] === IAC && b[i + 1] === SE)) i++;
      i++;
    } else {
      i += cmd >= WILL ? 2 : 1;   // WILL/WONT/DO/DONT carry an option byte
    }
  }
  return out;
}

/**
 * Chromium switches every smoke GUI launch passes, so a capture is comparable on any display.
 *
 * KEPT, BUT NOT SUFFICIENT ON macOS. They make Linux and Windows captures independent of the
 * display. MEASURED, CI run 4 (2026-11-06): on macos-26-intel neither had any effect -- the
 * capture was byte-identical to run 3's without them (1440x700, greens shifted). Chromium on macOS
 * takes the backing scale factor from the screen. So `judgeShot` also accepts an exact integer
 * upscale of the golden with a consistent color remap; see there.
 */
export const CAPTURE_SWITCHES = Object.freeze(['--force-device-scale-factor=1', '--force-color-profile=srgb']);

/** A PNG decoded to `{ width, height, px }`, `px[y][x]` an `r,g,b` string. 8-bit RGB/RGBA only. */
export function decodePng(path) {
  const b = readFileSync(path);
  if (b.length < 29 || b.readUInt32BE(12) !== 0x49484452) fail(`${path} is not a PNG (no IHDR)`);
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  const bpp = { 2: 3, 6: 4 }[b[25]];
  if (b[24] !== 8 || bpp === undefined || b[28] !== 0) {
    fail(`${path}: PNG depth ${b[24]}, color type ${b[25]}, interlace ${b[28]} -- only 8-bit RGB/RGBA, not interlaced`);
  }
  const idat = [];
  for (let o = 8; o < b.length;) {
    const len = b.readUInt32BE(o);
    if (b.toString('latin1', o + 4, o + 8) === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  let prev = Buffer.alloc(stride);
  const px = [];
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0;
      const up = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let add = 0;
      if (f === 1) add = a;
      else if (f === 2) add = up;
      else if (f === 3) add = (a + up) >> 1;
      else if (f === 4) {
        const q = a + up - c;
        const pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      } else if (f !== 0) fail(`${path}: PNG row ${y} has filter type ${f}`);
      line[i] = (line[i] + add) & 0xff;
    }
    const row = [];
    for (let x = 0; x < width; x++) row.push(`${line[x * bpp]},${line[x * bpp + 1]},${line[x * bpp + 2]}`);
    px.push(row);
    prev = line;
  }
  return { width, height, px };
}

/** Largest per-channel difference between two `r,g,b` strings. */
const channelGap = (p, q) => {
  const a = p.split(',').map(Number), b = q.split(',').map(Number);
  return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
};

/**
 * Whether `shot` is the golden drawn at an integer scale `k` through a color remap: returns a
 * description, or fails naming the first rule broken.
 *
 * THE RULES, each derived from what the macos-26-intel capture actually was (CI runs 3 and 4):
 *  - size is exactly k times the golden's on both axes, k an integer >= 2;
 *  - at least 99.9% of k-by-k blocks are a single color (9 of 252000 were not: a few edge pixels);
 *  - every golden color maps to ONE capture color across all its uniform blocks, the mapping is
 *    one-to-one, and no channel moves more than 16 (measured: at most 7, 36,216,48 -> 43,215,51).
 * Together these say every glyph pixel landed exactly where the golden has it, and only the
 * display's color profile touched the values. A wrong screen, a missing glyph or a blurred
 * (filtered) upscale each break one of them.
 */
export function scaledMatch(shot, goldenPng) {
  const g = decodePng(goldenPng);
  const m = decodePng(shot);
  const k = m.width / g.width;
  if (!Number.isInteger(k) || k < 2 || m.height !== g.height * k) {
    fail(`capture ${m.width}x${m.height} is not an integer upscale of the golden's ${g.width}x${g.height}`);
  }
  const map = new Map();
  let mixed = 0;
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      const first = m.px[y * k][x * k];
      let uniform = true;
      for (let dy = 0; dy < k && uniform; dy++) {
        for (let dx = 0; dx < k; dx++) if (m.px[y * k + dy][x * k + dx] !== first) { uniform = false; break; }
      }
      if (!uniform) { mixed += 1; continue; }
      const want = g.px[y][x];
      const seen = map.get(want);
      if (seen === undefined) map.set(want, first);
      else if (seen !== first) fail(`golden color ${want} became both ${seen} and ${first} (block ${x},${y})`);
    }
  }
  const blocks = g.width * g.height;
  if (mixed > blocks / 1000) fail(`${mixed} of ${blocks} ${k}x${k} blocks are not one color: not a clean upscale`);
  const targets = [...map.values()];
  if (new Set(targets).size !== targets.length) fail(`two golden colors map to one capture color: ${[...map].join(' ')}`);
  for (const [from, to] of map) {
    if (channelGap(from, to) > 16) fail(`golden color ${from} became ${to}: more than a color-profile shift`);
  }
  const shifts = [...map].filter(([a, b]) => a !== b).map(([a, b]) => `${a}->${b}`);
  return `golden at ${k}x (${mixed} mixed blocks of ${blocks}${shifts.length > 0 ? `; color profile ${shifts.join(' ')}` : ''})`;
}

/** A PNG's IHDR size, for failure messages. */
function pngSize(path) {
  const b = readFileSync(path);
  return b.length >= 24 && b.readUInt32BE(12) === 0x49484452 ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : 'not a PNG';
}

/**
 * Judges a capture against the synthetic-ispf golden: returns '' or a note, or fails.
 *
 * ONE RULE FOR BOTH SMOKES (install-smoke's gui check and package-smoke's check 1). The hash must
 * match -- which it did on Linux x64 and arm64, macOS arm64 and Windows (CI runs 2-4) -- unless
 * the capture passes `scaledMatch`: the golden at an exact integer scale with a consistent color
 * remap, which is what a Retina display with a color profile produces (macos-26-intel) and which
 * CAPTURE_SWITCHES cannot prevent there. That note says so in the ok line. Under CI any
 * non-identical capture is copied into `artifacts/smoke-shots/` for upload.
 */
export function judgeShot({ got, want, shot, goldenPng }) {
  if (got === want) return '';
  let copied = '';
  if (process.env.CI === 'true') {
    const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'smoke-shots');
    mkdirSync(out, { recursive: true });
    const name = `${process.platform}-${process.arch}-${Date.now()}-${basename(shot)}`;
    copyFileSync(shot, join(out, name));
    copied = `; copied to artifacts/smoke-shots/${name}`;
  }
  try {
    return ` (${scaledMatch(shot, goldenPng)}${copied})`;
  } catch (e) {
    if (!(e instanceof CheckFailed)) throw e;
    return fail(`pixels differ from the synthetic-ispf golden: got ${got} (${pngSize(shot)}), want ${want} (${pngSize(goldenPng)}); not a scaled match either: ${e.message} -- capture ${shot}${copied}`);
  }
}
