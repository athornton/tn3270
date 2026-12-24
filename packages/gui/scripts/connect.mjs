/**
 * The startup Connect dialog, under Xvfb: the window a double-clicked app opens when it has no host.
 *
 * Nothing in vitest reaches it. `connectDialog.test.ts` and `connectForm.test.ts` pin the decision
 * and the form-to-argv step, but the window, `connect.html`, `connectBoot.ts`, the preload, the two
 * `connect:` IPC handlers and the hand-off to `startSession` only run in a real Electron. This
 * drives them through `TN3270_GUI_CONNECT`, which fills the form THROUGH THE DOM and presses the
 * page's own Connect button (see `SEAM.connect` in main.ts).
 *
 * ## EACH CASE GETS ITS OWN THROWAWAY SERVER, AND THE SERVER IS THE ORACLE
 *
 * A fresh `net.createServer` on port 0 per case, recording every connection and the first bytes the
 * client sent. A TCP connection alone does NOT prove the form's TLS choice was honored -- a TLS
 * client connects too, then sends a ClientHello. So the server opens with `IAC DO TERMINAL-TYPE`
 * and the plaintext cases pass only on `IAC WILL TERMINAL-TYPE` coming back, which a TLS client
 * cannot send. MEASURED: with main.ts made to ignore the checkbox (always TLS), case 1 fails on
 * exactly that check and on no other.
 *
 * ## KILLED BY PID, NEVER BY NAME
 *
 * The client never exits on its own here -- a connected session or an open dialog just sits -- so
 * every case ends with a SIGKILL to the PROCESS GROUP this harness made for it (`detached: true`),
 * after recording the whole descendant tree from /proc. Then it asserts every one of those PIDs is
 * gone. `pkill -f electron` would kill other people's sessions on a shared box (memory note
 * *electron-harness-leaks-look-like-regressions*).
 *
 * ## THE HOST LIST (15b, spec 2026-12-02-host-list-design, Testing "Harness" 1-10)
 *
 * The `ibm_hosts:` cases seed the file in their own fresh user-data directory (the GUI's default
 * location, item 3) and assert item 17's seam line exactly; the loop asserts every launch, old
 * cases included, printed exactly one. PLAINTEXT is `willTtype()` AND no ClientHello; TLS is
 * `sawClientHello()` (smoke-lib): the client's first bytes were a TLS record header. No TLS server
 * or key: the handshake never completes, and the proof arrives before it fails.
 *
 *     node packages/gui/scripts/connect.mjs
 *     TN3270_GUI_MAIN=app node packages/gui/scripts/connect.mjs     # against the bundle
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { descendants, sleep, startHost, startServer, until } from '../../../scripts/smoke-lib.mjs';
import { electron, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/** dist/ or app/ is what runs and nothing here builds either; see keys.mjs for the argument. */
{
  const problem = staleness(main, ['gui', 'frontend', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}

/**
 * Electron's switches only: NO host and NO `-insecure`, because a launch with no host is what opens
 * the dialog, and the TLS choice is the FORM's. The command-line case adds both itself.
 */
const ARGV = ['--no-sandbox', '--disable-gpu'];

/**
 * `HANDSHAKE_TIMEOUT_MS` in packages/frontend/src/tls.ts is 10 s, and THREE cases wait past it: the
 * TLS remedy case, the retry case's first (TLS) attempt, and the `L:` entry's remedy (host list).
 */
const HANDSHAKE_BOUND_MS = 20_000;

/**
 * A THROWAWAY userData PER LAUNCH unless a case passes its own (15b C): every successful connect
 * now records the host in `recent-hosts.json` there, and a harness must not write the developer's
 * own list. A case that relaunches passes the same directory twice.
 */
function freshUserData() {
  return mkdtempSync(join(tmpdir(), 'tn3270-connect-'));
}

/** The recent list a run left, or `undefined` if it wrote none. */
function recentIn(userData) {
  try {
    return JSON.parse(readFileSync(join(userData, 'recent-hosts.json'), 'utf8')).recent.map((e) => e.host);
  } catch {
    return undefined;
  }
}

/**
 * An address that never answers a SYN, for the cancel cases. 10.255.255.1 hangs here (measured
 * 2026-11-30: no RST, no ICMP), but that is the network's choice, so each case checks the attempt
 * was still in flight when it canceled (no `cannot connect` before the cancel line).
 */
const BLACKHOLE = '10.255.255.1:3270';

/** A port with nothing listening: bound, read, released. */
async function deadPort() {
  const s = await startServer();
  await s.close();
  return s.port;
}

/** Every run the current case launched, so the loop below kills them even if the case throws. */
let launched = [];

/**
 * Every fake-host/server the current case opened, so the loop below closes them even if the case
 * throws AFTER opening one but before returning it as `srv` -- otherwise that server is never
 * closed: the old code only closed the `srv` a case's `run()` RETURNED, and a throw in between
 * means no `srv` ever reaches the loop at all. `deadPort()` is exempt: it closes its own server
 * before returning, so there is nothing left open to track.
 */
let servers = [];

/** Wraps a `startServer()`/`startHost()` call so its result is tracked for cleanup immediately,
 * not only once (and if) `run()` returns successfully. */
async function tracked(opening) {
  const srv = await opening;
  servers.push(srv);
  return srv;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/**
 * One client launch. `form` -- one form or a list of them -- goes to TN3270_GUI_CONNECT; `extra` is
 * appended to argv; `seams` overrides the cleared seams below, one at a time, for the case that
 * needs one.
 */
function launch(form, extra = [], seams = {}, userData = freshUserData()) {
  const child = spawn(electron, [main, ...ARGV, `--user-data-dir=${userData}`, ...extra], {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: guiEnv({
      TN3270_GUI_CONNECT: JSON.stringify(form),
      // Cleared, not merely unset by us: this env is inherited, and a stray seam in the caller's
      // shell would replay, type, click or photograph instead of connecting (shot.mjs's trap).
      TN3270_GUI_REPLAY: '', TN3270_GUI_SHOT: '', TN3270_GUI_KEYS: '', TN3270_GUI_CLICKS: '',
      TN3270_GUI_SELECT: '', TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '',
      ...seams,
    }),
  });
  const run = { child, stdout: '', stderr: '', exited: false };
  // DECODED AS A STREAM: `+= b` on a Buffer decodes each chunk alone, so a multi-byte character
  // split across two chunks (the hint's `→`, host list) became U+FFFD and failed an exact match.
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (b) => { run.stdout += b; });
  child.stderr.on('data', (b) => { run.stderr += b; });
  // On `close`, not `exit`: `exit` can fire before the last stdout chunk is read, and a wait that
  // ends on `|| r.exited` must not end before the line it is waiting for has arrived.
  child.on('close', () => { run.exited = true; });
  launched.push(run);
  return run;
}

/** Kills the whole tree by PID and reports any survivor. */
async function kill(run) {
  const tree = [run.child.pid, ...descendants(run.child.pid)];
  try { process.kill(-run.child.pid, 'SIGKILL'); } catch { /* group already gone */ }
  for (const pid of tree) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  await until(() => tree.every((p) => !alive(p)), 5000);
  return tree.filter(alive);
}

/**
 * A failed press's two dialog checks: the dialog is STILL OPEN (the driver's last line), and its
 * error line -- as `driveConnectDialog` reads it from the DOM -- carries the stderr text. stderr
 * alone was written before the retry too, so it proves nothing about the dialog.
 */
const dialogKept = (r, want) => [
  ['the dialog is STILL OPEN', r.stdout.includes('connect: dialog still open')],
  [`the dialog's error line says "${want}"`,
    r.stdout.split('\n').some((l) => l.startsWith('connect: error') && l.includes(want))],
];

/** Writes `lines` as `ibm_hosts` in `userData`, the GUI's default location (item 3); its path. */
function seedHosts(userData, lines) {
  writeFileSync(join(userData, 'ibm_hosts'), `${lines.join('\n')}\n`);
  return join(userData, 'ibm_hosts');
}

/** Item 17's seam lines a run printed: exactly one per launch. */
const hostsSeam = (r) => r.stdout.split('\n').filter((l) => l.startsWith('hosts: '));

/** The check that a run's one seam line is exactly `want`. */
const seamIs = (r, want) => [`exactly one seam line, "${want}"`,
  JSON.stringify(hostsSeam(r)) === JSON.stringify([want])];

/** A run's stdout lines starting with `prefix`, in order. */
const linesOf = (r, prefix) => r.stdout.split('\n').filter((l) => l.startsWith(prefix));

/** The `checked=` state on a run's first `connect: tls` line: 'true', 'false', or undefined. */
const tlsChecked = (r) => /\bchecked=(true|false)\b/.exec(linesOf(r, 'connect: tls ')[0] ?? '')?.[1];

/** The recent list a run left as `{ host, tls }`, or `undefined` if it wrote none (item 12). */
function recentEntriesIn(userData) {
  try {
    return JSON.parse(readFileSync(join(userData, 'recent-hosts.json'), 'utf8')).recent
      .map((e) => ({ host: e.host, tls: e.tls }));
  } catch {
    return undefined;
  }
}

/** `keys: menu path ID ...`'s components, e.g. `['File/0', 'vm/0', 'b/1']`, or undefined. */
function menuPath(r, id) {
  const line = r.stdout.split('\n').find((l) => l.startsWith(`keys: menu path ${id} `));
  return line?.slice(`keys: menu path ${id} `.length).split(' > ');
}

/** The one model every host-list case uses. */
const MODEL = '3278-2-E';

/** Item 15's notice for the entry `lg`, and how many stderr lines of a run carry it. */
const LOGIN_NOTICE_LG = 'ibm_hosts: login actions for lg not run (not supported yet)';
const loginNotices = (r) => r.stderr.split('\n').filter((l) => l.includes(LOGIN_NOTICE_LG)).length;

/** Item 9's remedy for the entry `sec`, which every finding-T2 case names. */
const REMOVE_L_SEC = 'Remove L: from sec in ibm_hosts';

/**
 * A `wait:` step for text no screen here ever paints, and its timeout: the keys seam QUITS after its
 * last step, so a menu pick's TLS failure -- 10 s away, at HANDSHAKE_TIMEOUT_MS -- would never be
 * written. The wait holds the run open for HOLD_MS (past HANDSHAKE_BOUND_MS); the kill ends it.
 */
const HOLD_OPEN = 'wait:NO_SCREEN_PAINTS_THIS';
const HOLD_MS = '30000';

/**
 * Finding T2's checks on a running window's attempt at `sec` (an L: entry at silent server `s`):
 * the attempt was TLS, and the failure -- the stderr line naming the server -- LEADS with the file's
 * remedy and names neither the box nor -insecure, which an entry ignores.
 */
async function runningRemedyChecks(r, s, file) {
  await until(() => r.stderr.includes(`127.0.0.1:${s.port} accepted`) || r.exited, HANDSHAKE_BOUND_MS + 10_000);
  const failure = r.stderr.split('\n').find((l) => l.includes(`127.0.0.1:${s.port}`)) ?? '';
  return [
    seamIs(r, `hosts: 1 entries from ${file} (0 problems)`),
    ['the attempt was TLS (its first bytes were a TLS record header)', s.sawClientHello()],
    [`the failure LEADS with "${REMOVE_L_SEC}" (got "${failure}")`, failure.startsWith(REMOVE_L_SEC)],
    ['it does not say to untick a box the entry ignores', !failure.includes('Untick TLS')],
    ['it does not say -insecure, which the entry ignores', !failure.includes('-insecure')],
    ['nothing on stderr says Untick TLS', !r.stderr.includes('Untick TLS')],
  ];
}

const CASES = [
  {
    name: 'connects',
    async run() {
      const srv = await tracked(startServer());
      const r = launch({ host: `127.0.0.1:${srv.port}`, model: '3278-2-E', tls: false });
      // 5 s from the SUBMIT, not from the launch: Electron's cold start is not the dialog's latency.
      await until(() => r.stdout.includes('connect: submitted\n') || r.exited, 15_000);
      const connected = await until(() => srv.seen.connections > 0, 5_000);
      await until(() => srv.willTtype(), 5_000);
      const checks = [
        ['connect: dialog shown', r.stdout.includes('connect: dialog shown\n')],
        ['connect: submitted', r.stdout.includes('connect: submitted\n')],
        ['the server saw a connection within 5 s of the submit', connected],
        ['it was PLAINTEXT telnet (IAC WILL TERMINAL-TYPE came back)', srv.willTtype()],
      ];
      return { r, srv, checks };
    },
  },
  {
    name: 'bad host stays open',
    async run() {
      const srv = await tracked(startServer());
      const r = launch({ host: '', model: '3278-2-E', tls: false });
      await until(() => r.stdout.includes('connect: error') || r.exited, 15_000);
      await sleep(1000);
      const line = r.stdout.split('\n').find((l) => l.startsWith('connect: error')) ?? '';
      const checks = [
        ['connect: error names the usage', line.includes('usage: tn3270-gui')],
        ['still alive 1 s later', !r.exited && alive(r.child.pid)],
        ['the server saw no connection', srv.seen.connections === 0],
      ];
      return { r, srv, checks };
    },
  },
  {
    name: 'TLS remedy names the checkbox',
    async run() {
      const srv = await tracked(startServer({ silent: true }));
      const r = launch({ host: `127.0.0.1:${srv.port}`, model: '3278-2-E', tls: true });
      const want = 'Untick TLS in the Connect dialog';
      await until(() => r.stderr.includes(want), HANDSHAKE_BOUND_MS);
      await until(() => /connect: dialog (still open|closed)/.test(r.stdout) || r.exited, 2_000);
      const checks = [
        ['the server saw a connection', srv.seen.connections > 0],
        [`stderr says "${want}"`, r.stderr.includes(want)],
        ...dialogKept(r, want),
      ];
      return { r, srv, checks };
    },
  },
  {
    name: 'retry with TLS unticked connects, on the same run',
    async run() {
      // NOT silent: it opens with IAC DO TERMINAL-TYPE, which the second (plaintext) attempt
      // answers. The first (TLS) attempt does not refuse those three bytes -- they are shorter than
      // a TLS record header, so it waits for more and fails by the handshake TIMEOUT (measured:
      // "never completed a TLS handshake"), which is why this case waits past HANDSHAKE_BOUND_MS.
      const srv = await tracked(startServer());
      const host = `127.0.0.1:${srv.port}`;
      const r = launch([
        { host, model: '3278-2-E', tls: true },
        { host, model: '3278-2-E', tls: false },
      ]);
      const ended = /connect: (dialog closed|dialog still open|submit never settled)/;
      await until(() => ended.test(r.stdout) || r.exited, HANDSHAKE_BOUND_MS + 15_000);
      await until(() => srv.willTtype(), 5_000);
      const lines = r.stdout.split('\n');
      const checks = [
        ['two presses', lines.filter((l) => l === 'connect: submitted').length === 2],
        ['the first said to untick TLS',
          lines.some((l) => l.startsWith('connect: error Untick TLS in the Connect dialog'))],
        ['the dialog closed after the second', r.stdout.includes('connect: dialog closed')],
        ['the second was PLAINTEXT telnet (IAC WILL TERMINAL-TYPE came back)', srv.willTtype()],
        ['two connections at the server, one per press', srv.seen.connections === 2],
      ];
      return { r, srv, checks };
    },
  },
  {
    name: 'refused connect is not called TLS',
    async run() {
      const port = await deadPort();
      const r = launch({ host: `127.0.0.1:${port}`, model: '3278-2-E', tls: false });
      const want = `cannot connect to 127.0.0.1:${port}: connection refused (ECONNREFUSED)`;
      await until(() => r.stderr.includes(want), 15_000);
      await until(() => /connect: dialog (still open|closed)/.test(r.stdout) || r.exited, 2_000);
      const checks = [
        [`stderr says "${want}"`, r.stderr.includes(want)],
        ['stderr does not say TLS', r.stderr !== '' && !r.stderr.includes('TLS')],
        ...dialogKept(r, want),
      ];
      return { r, checks };
    },
  },
  {
    /**
     * AFTER A DIALOG CONNECT THE SESSION IS LIVE -- both halves of `goLive`, which in dialog mode
     * runs at the start of `afterConnect` and nowhere else. Without it every key is dropped at the
     * `action` gate and the app menu is never installed, and no other case here would notice: they
     * all stop at the connect.
     *
     * (a) THE GATE: `TN3270_GUI_KEYS` types `hi` and Enter into the fake host's unprotected field,
     *     and the HOST is the oracle -- an inbound record with AID Enter (0x7D) carrying `hi`
     *     (cp037 0x88 0x89). (b) THE MENU: `Alt+M` pops the Model submenu, which `main.ts` finds
     *     through `Menu.getApplicationMenu()` -- before `goLive` that is Electron's default menu,
     *     with no `model` item -- and reports as `menu: popup model`, the line `keys.mjs` counts.
     *     `Alt+M` is intercepted in main past the same gate, so it is sent after Enter has locked
     *     the keyboard without being refused.
     *
     * THE SECOND `Alt+M` IS A THROWAWAY. A keys-only run quits as soon as `keys: sent` is out
     * (`quitIfKeysOnly`), and on a slow runner that quit could beat the last chord's IPC; the
     * extra chord puts ~300 ms between the counted one and the quit -- `maybeSendKeys` sleeps
     * 150 ms after EACH chord it sends, so the throwaway adds a second 150 ms gap, not one -- and
     * the wait below gives the line itself time to arrive.
     */
    name: 'a dialog connect goes live: keys reach the host, the menu is installed',
    async run() {
      const srv = await tracked(startHost());
      const r = launch({ host: `127.0.0.1:${srv.port}`, model: '3278-2-E', tls: false }, [], {
        TN3270_GUI_KEYS: 'wait:HELLO TN3270,h,i,Enter,Alt+M,Alt+M',
        TN3270_GUI_WAIT_MS: '10000',
      });
      const enter = () => srv.records().find((rec) => rec[0] === 0x7D);
      const popped = () => r.stdout.split('\n').includes('menu: popup model');
      await until(() => r.stdout.includes('keys: sent ') || r.exited, 30_000);
      await until(() => enter() !== undefined || r.exited, 2_000);
      await until(() => popped() || r.exited, 2_000);
      const rec = enter();
      const checks = [
        ['connect: dialog closed', r.stdout.includes('connect: dialog closed')],
        ['the keys seam waited for the screen and sent every key',
          r.stdout.includes('keys: saw "HELLO TN3270"') && r.stdout.includes('keys: sent ')],
        ['the host got an AID Enter (0x7D) record', rec !== undefined],
        ['carrying the typed "hi" (0x88 0x89)',
          rec !== undefined && rec.includes(Buffer.from([0x88, 0x89]))],
        ['the Model menu popped up (menu: popup model)', popped()],
      ];
      return { r, srv, checks };
    },
  },
  {
    name: 'a host on the command line skips the dialog',
    async run() {
      const srv = await tracked(startServer());
      const r = launch({ host: '127.0.0.1:1', model: '3278-2-E', tls: false },
        ['-insecure', `127.0.0.1:${srv.port}`]);
      await until(() => srv.willTtype(), 15_000);
      const checks = [
        ['the server saw a plaintext telnet connection', srv.willTtype()],
        // Not vacuous on an empty run: the check above needs a client that ran far enough to talk.
        ['no connect: dialog shown', !r.stdout.includes('connect: dialog shown')],
      ];
      return { r, srv, checks };
    },
  },
  /*
    15b C: CONNECTING FROM A RUNNING WINDOW (spec 2026-11-30-connect-from-running-window). The keys
    seam's `menu:ID` steps click File's items; the connect seam types into the first running dialog
    of a command-line launch. The servers and the recent file are the oracles.
  */
  {
    name: 'File: Disconnect, then Connect... to another host; both recorded, newest first',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer());
      const ud = freshUserData();
      const r = launch({ host: `127.0.0.1:${b.port}`, model: '3278-2-E', tls: false },
        ['-insecure', `127.0.0.1:${a.port}`],
        { TN3270_GUI_KEYS: 'menu:file-connect,menu:file-disconnect,menu:file-connect' }, ud);
      await until(() => r.stdout.includes('connect: dialog closed') || r.exited, 30_000);
      await until(() => b.willTtype(), 5_000);
      const clicks = r.stdout.split('\n').filter((l) => l.startsWith('keys: clicked menu'));
      const checks = [
        ['A connected first, plaintext', a.willTtype()],
        ['Connect... while connected is DISABLED and opens nothing',
          clicks[0] === 'keys: clicked menu file-connect (DISABLED)'
          && r.stdout.indexOf('connect: running dialog shown') > r.stdout.indexOf(clicks[1] ?? '\u0000')],
        ['Disconnect while connected is enabled', clicks[1] === 'keys: clicked menu file-disconnect'],
        ['Connect... after it is enabled', clicks[2] === 'keys: clicked menu file-connect'],
        ['the running dialog was shown and submitted',
          r.stdout.includes('connect: running dialog shown') && r.stdout.includes('connect: submitted')],
        ['B got a plaintext connection from the dialog', b.willTtype()],
        ['the dialog closed on success', r.stdout.includes('connect: dialog closed')],
        ['recent-hosts.json is B then A',
          JSON.stringify(recentIn(ud)) === JSON.stringify([`127.0.0.1:${b.port}`, `127.0.0.1:${a.port}`])],
      ];
      return { r, srv: a, checks };
    },
  },
  {
    name: 'Cancel in a running dialog ends an attempt in flight at once',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      const r = launch({ host: BLACKHOLE, model: '3278-2-E', tls: false, cancelAfterMs: 1500 },
        ['-insecure', `127.0.0.1:${a.port}`],
        { TN3270_GUI_KEYS: 'menu:file-disconnect,menu:file-connect' }, ud);
      await until(() => /connect: (closed \d+ ms after cancel|still open after cancel)/.test(r.stdout) || r.exited, 40_000);
      const closed = /connect: closed (\d+) ms after cancel/.exec(r.stdout);
      const cancelAt = r.stdout.indexOf('connect: cancel pressed');
      const checks = [
        ['the attempt was still in flight at the cancel (no connect failure before it)',
          cancelAt >= 0 && !r.stderr.includes('cannot connect')],
        ['the dialog closed within 2 s of Cancel', closed !== null && Number(closed[1]) < 2000],
        ['stderr says the attempt was canceled', r.stderr.includes('connection attempt canceled')],
        ['the blackhole was not recorded', JSON.stringify(recentIn(ud)) === JSON.stringify([`127.0.0.1:${a.port}`])],
      ];
      return { r, srv: a, checks };
    },
  },
  {
    name: 'File: Recent, from a relaunch, connects at once',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      // First run: connect to A (recorded), then quit. Second run, same userData, launched at a
      // dead port (refused at once, so the keys find it disconnected): Recent's first entry is A.
      const first = launch({ host: '127.0.0.1:1', model: '3278-2-E', tls: false },
        ['-insecure', `127.0.0.1:${a.port}`], { TN3270_GUI_KEYS: 'menu:file-disconnect' }, ud);
      await until(() => first.exited, 30_000);
      const recordedA = JSON.stringify(recentIn(ud)) === JSON.stringify([`127.0.0.1:${a.port}`]);
      const before = a.seen.connections;
      const dead = await deadPort();
      const second = launch({ host: '127.0.0.1:1', model: '3278-2-E', tls: false },
        ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-recent:0,menu:file-disconnect' }, ud);
      await until(() => second.exited, 30_000);
      const clicks = second.stdout.split('\n').filter((l) => l.startsWith('keys: clicked menu'));
      const checks = [
        ['the first run recorded A', recordedA],
        ['Recent while disconnected is enabled', clicks[0] === 'keys: clicked menu file-recent:0'],
        ['Recent connected to A again', a.seen.connections > before],
        ['Disconnect after it is enabled', clicks[1] === 'keys: clicked menu file-disconnect'],
        ['the list is still just A, now re-recorded',
          JSON.stringify(recentIn(ud)) === JSON.stringify([`127.0.0.1:${a.port}`])],
      ];
      return { r: second, srv: a, checks };
    },
  },
  ...[[], ['--terminal-type', 'IBM-3278-2']].map((mode) => ({
    // THE --terminal-type VARIANT is the review's finding (2026-11-30): that mode emits no
    // 'geometry', so before core's 'connecting' event Disconnect stayed disabled for the attempt.
    name: `File: Disconnect cancels a Recent attempt in flight${mode.length > 0 ? ' (--terminal-type)' : ''}`,
    async run() {
      const ud = freshUserData();
      // The only way a blackhole gets into the list is by hand: we record successes only.
      writeFileSync(join(ud, 'recent-hosts.json'),
        JSON.stringify({ version: 1, recent: [{ host: BLACKHOLE, tls: false, time: 1 }] }));
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: '3278-2-E', tls: false },
        [...mode, '-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-recent:0,menu:file-disconnect,menu:file-connect' }, ud);
      await until(() => r.exited, 30_000);
      const clicks = r.stdout.split('\n').filter((l) => l.startsWith('keys: clicked menu'));
      const checks = [
        ['Recent (the blackhole) was enabled', clicks[0] === 'keys: clicked menu file-recent:0'],
        ['Disconnect during the attempt was ENABLED', clicks[1] === 'keys: clicked menu file-disconnect'],
        ['the attempt ended as canceled, not by the 30 s deadline',
          r.stderr.includes('connection attempt canceled') && !r.stderr.includes('no answer within')],
        ['Connect... after the cancel is enabled again', clicks[2] === 'keys: clicked menu file-connect'],
        ['nothing new was recorded', JSON.stringify(recentIn(ud)) === JSON.stringify([BLACKHOLE])],
      ];
      return { r, srv: undefined, checks };
    },
  })),
  {
    name: 'a --terminal-type session can Disconnect and Connect... (it has no Model menu)',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer());
      const r = launch({ host: `127.0.0.1:${b.port}`, model: '3278-2-E', tls: false },
        ['--terminal-type', 'IBM-3278-2', '-insecure', `127.0.0.1:${a.port}`],
        { TN3270_GUI_KEYS: 'menu:file-disconnect,menu:file-connect' });
      await until(() => r.stdout.includes('connect: dialog closed') || r.exited, 30_000);
      await until(() => b.willTtype(), 5_000);
      const checks = [
        ['A connected first', a.willTtype()],
        ['Disconnect was there and enabled', r.stdout.includes('keys: clicked menu file-disconnect\n')],
        ['B got a connection from the running dialog', b.willTtype()],
        ['the dialog closed on success', r.stdout.includes('connect: dialog closed')],
      ];
      return { r, srv: a, checks };
    },
  },
  /*
    15b HOST LIST (spec 2026-12-02-host-list-design). Each case seeds ibm_hosts in its own fresh
    userData; the servers are the oracle (willTtype = plaintext, sawClientHello = TLS). A launch at
    a dead port with -insecure is a running window that is disconnected, so File's entries are
    enabled (item 11) and the keys seam can pick them.
  */
  {
    name: 'ibm_hosts: a plaintext and an L: File-menu entry each reach their server as themselves',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [`plain primary 127.0.0.1:${a.port}`, `secure primary L:127.0.0.1:${b.port}`]);
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-host:0,menu:file-disconnect,menu:file-host:1' }, ud);
      await until(() => b.sawClientHello() || r.exited, 30_000);
      const clicks = linesOf(r, 'keys: clicked menu');
      const checks = [
        seamIs(r, `hosts: 2 entries from ${file} (0 problems)`),
        ['plain was enabled while disconnected (item 11)', clicks[0] === 'keys: clicked menu file-host:0'],
        ['plain reached A as PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
        ['Disconnect, then secure, both enabled',
          clicks[1] === 'keys: clicked menu file-disconnect' && clicks[2] === 'keys: clicked menu file-host:1'],
        ['secure reached B as TLS (its first bytes were a TLS record header)', b.sawClientHello()],
        ['B never got telnet from it', !b.willTtype()],
        ['the recent is the entry NAME with the TLS it used (item 12)',
          JSON.stringify(recentEntriesIn(ud)) === JSON.stringify([{ host: 'plain', tls: false }])],
      ];
      return { r, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: a nested entry under a repeated, non-contiguous parent',
    async run() {
      const b = await tracked(startServer());
      const dead = await deadPort();
      const ud = freshUserData();
      // vm>a and tk5 go to a dead port: refused at once, so the next pick is enabled again.
      const file = seedHosts(ud, [
        `vm>a primary 127.0.0.1:${dead}`, `tk5 primary 127.0.0.1:${dead}`, `vm>b primary 127.0.0.1:${b.port}`,
      ]);
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-host:0,menu:file-host:1,menu:file-host:2' }, ud);
      await until(() => b.willTtype() || r.exited, 30_000);
      const pa = menuPath(r, 'file-host:0');
      const pt = menuPath(r, 'file-host:1');
      const pb = menuPath(r, 'file-host:2');
      const vm = pa?.at(-2) ?? '';
      const vmIndex = Number(vm.split('/')[1]);
      const checks = [
        seamIs(r, `hosts: 3 entries from ${file} (0 problems)`),
        ['a is the first item of a vm submenu', pa?.at(-1) === 'a/0' && /^vm\/\d+$/.test(vm)],
        ['b is the second item of the SAME vm submenu (item 10)',
          pb !== undefined && pa !== undefined && pb.length === pa.length && pb.at(-2) === vm && pb.at(-1) === 'b/1'],
        ['tk5 is the next item after the vm submenu, one level up',
          pt !== undefined && pa !== undefined && pt.length === pa.length - 1 && pt.at(-1) === `tk5/${vmIndex + 1}`],
        ['all three picks were enabled',
          JSON.stringify(linesOf(r, 'keys: clicked menu'))
          === JSON.stringify(['file-host:0', 'file-host:1', 'file-host:2'].map((id) => `keys: clicked menu ${id}`))],
        ['vm>b reached B as PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', b.willTtype() && !b.sawClientHello()],
      ];
      return { r, srv: b, checks };
    },
  },
  {
    name: 'ibm_hosts: an alias typed in the dialog takes the ENTRY\'s TLS, not the box\'s (item 8)',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer({ silent: true }));
      const hosts = [`p primary 127.0.0.1:${a.port}`, `pa alias 127.0.0.1:${a.port}`, `sa alias L:127.0.0.1:${b.port}`];
      // pa is plaintext and the seam TICKS TLS.
      const ud1 = freshUserData();
      const file1 = seedHosts(ud1, hosts);
      const r1 = launch({ host: 'pa', model: MODEL, tls: true }, [], {}, ud1);
      await until(() => /connect: (dialog closed|dialog still open|submit never settled)/.test(r1.stdout) || r1.exited, 20_000);
      await until(() => a.willTtype(), 5_000);
      // sa is L: and the seam UNTICKS TLS.
      const ud2 = freshUserData();
      const file2 = seedHosts(ud2, hosts);
      const r2 = launch({ host: 'sa', model: MODEL, tls: false }, [], {}, ud2);
      await until(() => b.sawClientHello() || r2.exited, 20_000);
      const hint1 = linesOf(r1, 'connect: hint ')[0] ?? '';
      const checks = [
        seamIs(r1, `hosts: 3 entries from ${file1} (0 problems)`),
        ['pa: the host control is a text input', linesOf(r1, 'connect: host control')[0] === 'connect: host control input'],
        ['pa: the TLS box was disabled (item 13)', (linesOf(r1, 'connect: tls ')[0] ?? '').startsWith('connect: tls disabled=true')],
        [`pa: the disabled box shows the entry's TLS, unticked (item 13; got checked=${tlsChecked(r1)})`,
          tlsChecked(r1) === 'false'],
        [`pa: the hint names its target, from ibm_hosts (got "${hint1}")`,
          hint1.startsWith(`connect: hint pa → 127.0.0.1:${a.port}`) && hint1.includes('from ibm_hosts')],
        ['pa reached A as PLAINTEXT though the seam ticked TLS (WILL TERMINAL-TYPE back, no ClientHello)',
          a.willTtype() && !a.sawClientHello()],
        ['pa: the dialog closed on success', r1.stdout.includes('connect: dialog closed')],
        ['pa: the recent is the alias with the TLS used, never the box\'s (item 12)',
          JSON.stringify(recentEntriesIn(ud1)) === JSON.stringify([{ host: 'pa', tls: false }])],
        seamIs(r2, `hosts: 3 entries from ${file2} (0 problems)`),
        ['sa: the hint is the spec\'s form',
          linesOf(r2, 'connect: hint ')[0] === `connect: hint sa → L:127.0.0.1:${b.port} (TLS, from ibm_hosts)`],
        ['sa: the TLS box was disabled', (linesOf(r2, 'connect: tls ')[0] ?? '').startsWith('connect: tls disabled=true')],
        [`sa: the disabled box shows the entry's TLS, ticked (item 13; got checked=${tlsChecked(r2)})`,
          tlsChecked(r2) === 'true'],
        ['sa reached B as TLS though the seam unticked it (its first bytes were a TLS record header)', b.sawClientHello()],
      ];
      return { r: r2, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: a saved cafile does not stop a plaintext entry (item 8)',
    async run() {
      const a = await tracked(startServer());
      const a2 = await tracked(startServer());
      // Never read: a plaintext entry drops -cafile. Text, not a key or a certificate.
      const ca = join(mkdtempSync(join(tmpdir(), 'tn3270-ca-')), 'ca.pem');
      writeFileSync(ca, 'not a certificate: a plaintext entry must never read this\n');
      const seed = (ud, port) => {
        writeFileSync(join(ud, 'preferences.json'), JSON.stringify({ cafile: ca }));
        return seedHosts(ud, [`p primary 127.0.0.1:${port}`, `q alias 127.0.0.1:${port}`]);
      };
      // The dialog. Form 1 is the CONTROL: a typed plaintext host under the saved cafile is refused
      // today, so the saved cafile is in force. Form 2 is the entry, with the box ticked.
      const ud1 = freshUserData();
      const file1 = seed(ud1, a.port);
      const r1 = launch([
        { host: `127.0.0.1:${a.port}`, model: MODEL, tls: false },
        { host: 'p', model: MODEL, tls: true },
      ], [], {}, ud1);
      await until(() => /connect: (dialog closed|submit never settled)/.test(r1.stdout) || r1.exited, 30_000);
      await until(() => a.willTtype(), 5_000);
      // The command line: `p` positional, no -insecure.
      const ud2 = freshUserData();
      const file2 = seed(ud2, a2.port);
      const r2 = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['p'], {}, ud2);
      await until(() => a2.willTtype() || r2.exited, 15_000);
      const checks = [
        seamIs(r1, `hosts: 2 entries from ${file1} (0 problems)`),
        ['control: a typed plaintext host under the saved cafile is refused by the parser',
          (linesOf(r1, 'connect: error ')[0] ?? '').includes('-insecure disables TLS')],
        ['p from the dialog reached A as PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)',
          a.willTtype() && !a.sawClientHello()],
        ['the dialog closed on the entry\'s connect', r1.stdout.includes('connect: dialog closed')],
        seamIs(r2, `hosts: 2 entries from ${file2} (0 problems)`),
        ['positional p reached A2 as PLAINTEXT without -insecure (WILL TERMINAL-TYPE back, no ClientHello)',
          a2.willTtype() && !a2.sawClientHello()],
        ['positional p opened no dialog', !r2.stdout.includes('connect: dialog shown')],
      ];
      return { r: r1, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: -noother hides Connect... and makes the host a select; with nothing listed it does nothing (item 14)',
    async run() {
      const a = await tracked(startServer());
      const dead = await deadPort();
      // (a) Two primaries and an alias: the select lists the primaries only (item 13). Disconnect
      // first is the CONTROL: it proves the app's File menu is installed, so a missing
      // file-connect is -noother's doing, not Electron's default menu (which has neither).
      const ud1 = freshUserData();
      const file1 = seedHosts(ud1, [
        `one primary 127.0.0.1:${a.port}`, `two primary 127.0.0.1:${dead}`, `al alias 127.0.0.1:${dead}`,
      ]);
      const r1 = launch({ host: 'one', model: MODEL, tls: true }, ['-noother', 'on'],
        { TN3270_GUI_KEYS: 'menu:file-disconnect,menu:file-connect' }, ud1);
      await until(() => linesOf(r1, 'keys: NO MENU ITEM').length > 0
        || linesOf(r1, 'keys: clicked menu file-connect').length > 0 || r1.exited, 30_000);
      // (b) No file, no recents: Connect... is shown until the first connect adds a recent.
      const h = await tracked(startHost());
      const dead2 = await deadPort();
      const ud2 = freshUserData();
      const r2 = launch({ host: `127.0.0.1:${h.port}`, model: MODEL, tls: false },
        ['-noother', 'on', '-insecure', `127.0.0.1:${dead2}`],
        {
          TN3270_GUI_KEYS: 'menu:file-connect,wait:HELLO TN3270,menu:file-disconnect,menu:file-connect',
          TN3270_GUI_WAIT_MS: '15000',
        }, ud2);
      await until(() => r2.stdout.includes('keys: NO MENU ITEM')
        || linesOf(r2, 'keys: clicked menu file-connect').length >= 2 || r2.exited, 45_000);
      const clicks2 = linesOf(r2, 'keys: clicked menu');
      const checks = [
        seamIs(r1, `hosts: 3 entries from ${file1} (0 problems)`),
        ['(a) the host control is a select of the two primaries',
          linesOf(r1, 'connect: host control')[0] === 'connect: host control select (2 options)'],
        ['(a) the TLS box was disabled', (linesOf(r1, 'connect: tls ')[0] ?? '').startsWith('connect: tls disabled=true')],
        ['(a) one reached A as PLAINTEXT through the select (WILL TERMINAL-TYPE back, no ClientHello)',
          a.willTtype() && !a.sawClientHello()],
        ['(a) the File menu is installed: Disconnect was there and enabled',
          linesOf(r1, 'keys: clicked menu')[0] === 'keys: clicked menu file-disconnect'],
        ['(a) File has no Connect... (keys: NO MENU ITEM "file-connect")',
          r1.stdout.includes('keys: NO MENU ITEM "file-connect"') && !r1.stdout.includes('keys: clicked menu file-connect')],
        seamIs(r2, `hosts: none (${join(ud2, 'ibm_hosts')})`),
        ['(b) with nothing listed, Connect... is shown and enabled', clicks2[0] === 'keys: clicked menu file-connect'],
        ['(b) its host control is a text input', linesOf(r2, 'connect: host control')[0] === 'connect: host control input'],
        ['(b) it connected and recorded the host',
          r2.stdout.includes('keys: saw "HELLO TN3270"') && r2.stdout.includes(`recent: 127.0.0.1:${h.port}\n`)],
        ['(b) after that recent, Connect... is gone',
          clicks2[1] === 'keys: clicked menu file-disconnect' && r2.stdout.includes('keys: NO MENU ITEM "file-connect"')],
      ];
      return { r: r2, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: an unreadable -hostsfile is reported, on the dialog and on stderr, and the app goes on (items 5, 16)',
    async run() {
      const a = await tracked(startServer());
      const a2 = await tracked(startServer());
      // A DIRECTORY: EISDIR whatever the uid. chmod 000 would read fine as root.
      const dir = mkdtempSync(join(tmpdir(), 'tn3270-hostsdir-'));
      const want = `cannot read hosts file ${dir}: `;
      const r1 = launch({ host: `127.0.0.1:${a.port}`, model: MODEL, tls: false }, ['-hostsfile', dir]);
      await until(() => /connect: (dialog closed|dialog still open|submit never settled)/.test(r1.stdout) || r1.exited, 20_000);
      await until(() => a.willTtype(), 5_000);
      const r2 = launch({ host: '127.0.0.1:1', model: MODEL, tls: false },
        ['-hostsfile', dir, '-insecure', `127.0.0.1:${a2.port}`]);
      await until(() => a2.willTtype() || r2.exited, 15_000);
      const checks = [
        seamIs(r1, `hosts: error (${dir})`),
        ['no host: the dialog\'s error line shows it at load',
          (linesOf(r1, 'connect: dialog notice ')[0] ?? '').startsWith(`connect: dialog notice ${want}`)],
        ['no host: the dialog still connects (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
        seamIs(r2, `hosts: error (${dir})`),
        [`a host: stderr says "${want}..."`, r2.stderr.includes(want)],
        ['a host: it still connects (WILL TERMINAL-TYPE back, no ClientHello)', a2.willTtype() && !a2.sawClientHello()],
        ['a host: no dialog', !r2.stdout.includes('connect: dialog shown')],
      ];
      return { r: r1, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: the bad-lines summary names the first, and the good lines still work (item 1.2)',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [
        '# two bad lines below',
        `good primary 127.0.0.1:${a.port}`,
        'short primary',                          // line 3: fewer than three items
        `vm>>x primary 127.0.0.1:${a.port}`,      // line 4: an empty > component
        `good2 alias 127.0.0.1:${a.port}`,
      ]);
      const r = launch({ host: 'good2', model: MODEL, tls: true }, [], {}, ud);
      await until(() => /connect: (dialog closed|dialog still open|submit never settled)/.test(r.stdout) || r.exited, 20_000);
      await until(() => a.willTtype(), 5_000);
      const notice = linesOf(r, 'connect: dialog notice ')[0] ?? '';
      const checks = [
        seamIs(r, `hosts: 2 entries from ${file} (2 problems)`),
        [`the dialog shows the summary at load (got "${notice}")`,
          notice.startsWith('connect: dialog notice ibm_hosts: 2 lines skipped (line 3: ')],
        ['good2 reached A as PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
      ];
      return { r, srv: a, checks };
    },
  },
  {
    // Whether the login string is NOT RUN is not tested here: startServer never reaches 3270 mode,
    // so a run login would look like none. The unit tests own that; this case owns the notice.
    name: 'ibm_hosts: a login string is reported once per entry, and the connect proceeds (item 15)',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [`lg primary 127.0.0.1:${a.port} hello`, `spare alias 127.0.0.1:${a.port}`]);
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-host:0,menu:file-disconnect,menu:file-host:0' }, ud);
      await until(() => a.seen.connections >= 2 || r.exited, 30_000);
      await until(() => r.exited, 5_000);   // a keys-only run quits after its last step
      const want = 'ibm_hosts: login actions for lg not run (not supported yet)';
      const clicks = linesOf(r, 'keys: clicked menu');
      const checks = [
        seamIs(r, `hosts: 2 entries from ${file} (0 problems)`),
        ['lg, Disconnect, lg: all enabled',
          JSON.stringify(clicks) === JSON.stringify([
            'keys: clicked menu file-host:0', 'keys: clicked menu file-disconnect', 'keys: clicked menu file-host:0'])],
        ['both picks connected, PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)',
          a.seen.connections === 2 && a.willTtype() && !a.sawClientHello()],
        [`stderr says "${want}" exactly ONCE`, r.stderr.split('\n').filter((l) => l.includes(want)).length === 1],
      ];
      return { r, srv: a, checks };
    },
  },
  /*
    FINDING T3: item 15's notice from the two DIALOG submits, which reach it by their own calls
    (`openConnectDialog`'s startup submit, the running dialog's submit), not by the File-menu path
    above. A connected run sits, so each waits a further second after the connection for a second
    notice before counting.
  */
  {
    name: 'ibm_hosts: a login string is reported once when the STARTUP dialog submits its entry (finding T3)',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [`lg primary 127.0.0.1:${a.port} hello`]);
      const r = launch({ host: 'lg', model: MODEL, tls: true }, [], {}, ud);
      await until(() => a.willTtype() || r.exited, 30_000);
      await until(() => r.stderr.includes(LOGIN_NOTICE_LG) || r.exited, 5_000);
      await sleep(1000);
      return { r, srv: a, checks: [
        seamIs(r, `hosts: 1 entries from ${file} (0 problems)`),
        ['the startup dialog was shown and submitted',
          r.stdout.includes('connect: dialog shown\n') && r.stdout.includes('connect: submitted\n')],
        ['lg connected PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
        [`stderr says "${LOGIN_NOTICE_LG}" exactly ONCE`, loginNotices(r) === 1],
      ] };
    },
  },
  {
    name: 'ibm_hosts: a login string is reported once when the RUNNING dialog submits its entry (finding T3)',
    async run() {
      const a = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [`lg primary 127.0.0.1:${a.port} hello`]);
      const dead = await deadPort();
      const r = launch({ host: 'lg', model: MODEL, tls: true }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-connect' }, ud);
      await until(() => a.willTtype() || r.exited, 30_000);
      await until(() => r.stderr.includes(LOGIN_NOTICE_LG) || r.exited, 5_000);
      await sleep(1000);
      return { r, srv: a, checks: [
        seamIs(r, `hosts: 1 entries from ${file} (0 problems)`),
        ['the running dialog was shown and submitted',
          r.stdout.includes('connect: running dialog shown') && r.stdout.includes('connect: submitted\n')],
        ['lg connected PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
        [`stderr says "${LOGIN_NOTICE_LG}" exactly ONCE`, loginNotices(r) === 1],
      ] };
    },
  },
  {
    name: 'ibm_hosts: a recent stored without TLS whose name is now an L: entry is labeled and connected as TLS (item 12)',
    async run() {
      const b = await tracked(startServer());
      const ud = freshUserData();
      const file = seedHosts(ud, [`sec primary L:127.0.0.1:${b.port}`, `spare alias L:127.0.0.1:${b.port}`]);
      writeFileSync(join(ud, 'recent-hosts.json'),
        JSON.stringify({ version: 1, recent: [{ host: 'sec', tls: false, time: 1 }] }));
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-recent:0' }, ud);
      await until(() => b.sawClientHello() || r.exited, 30_000);
      const p = menuPath(r, 'file-recent:0');
      const checks = [
        seamIs(r, `hosts: 2 entries from ${file} (0 problems)`),
        [`its label is "sec", not "sec (no TLS)" (got ${JSON.stringify(p)})`, p?.at(-1) === 'sec/0'],
        ['Recent was enabled', linesOf(r, 'keys: clicked menu')[0] === 'keys: clicked menu file-recent:0'],
        ['the pick reached B as TLS (its first bytes were a TLS record header)', b.sawClientHello()],
        ['B never got telnet from it', !b.willTtype()],
      ];
      return { r, srv: b, checks };
    },
  },
  {
    name: 'ibm_hosts: an L: entry at a plaintext server leads with "Remove L: from" (item 9)',
    async run() {
      const s = await tracked(startServer({ silent: true }));
      const ud = freshUserData();
      const file = seedHosts(ud, [`sec primary L:127.0.0.1:${s.port}`, `spare alias L:127.0.0.1:${s.port}`]);
      const r = launch({ host: 'sec', model: MODEL, tls: false }, [], {}, ud);
      const want = 'Remove L: from sec in ibm_hosts';
      await until(() => r.stderr.includes(want), HANDSHAKE_BOUND_MS);
      await until(() => /connect: dialog (still open|closed)/.test(r.stdout) || r.exited, 2_000);
      const checks = [
        seamIs(r, `hosts: 2 entries from ${file} (0 problems)`),
        ['the attempt was TLS (its first bytes were a TLS record header)', s.sawClientHello()],
        [`stderr says "${want}"`, r.stderr.includes(want)],
        ['the dialog\'s error line LEADS with it',
          (linesOf(r, 'connect: error ')[0] ?? '').startsWith(`connect: error ${want}`)],
        ['nothing says to untick a box the entry ignores', !r.stderr.includes('Untick TLS')],
        ...dialogKept(r, want),
      ];
      return { r, srv: s, checks };
    },
  },
  /*
    FINDING T2: item 9's remedy on the RUNNING window's three paths -- a File-menu entry, File:
    Recent, and the running Connect dialog -- which all go through `runningConnector`. Each is a
    COMMAND-LINE launch (-insecure at a dead port), because only then is `runningConnector` its
    own connector: after a startup dialog it IS `connector`, and the case above covers that one.
    MEASURED: with runningConnector's remedy hard-coded to 'dialog', all three fail (the failure
    says `Untick TLS in the Connect dialog`) and nothing else here does.

    A keys-only run quits after its last step, long before the 10 s handshake deadline, so the two
    menu cases end their keys with a `wait:` for text no screen paints (NO_SCREEN): it holds the
    run open for TN3270_GUI_WAIT_MS, past the deadline, and the kill ends it.
  */
  {
    name: 'ibm_hosts: an L: File-menu entry at a plaintext server leads with "Remove L: from" (finding T2)',
    async run() {
      const s = await tracked(startServer({ silent: true }));
      const ud = freshUserData();
      const file = seedHosts(ud, [`sec primary L:127.0.0.1:${s.port}`]);
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: `menu:file-host:0,${HOLD_OPEN}`, TN3270_GUI_WAIT_MS: HOLD_MS }, ud);
      const checks = await runningRemedyChecks(r, s, file);
      return { r, srv: s, checks: [
        ['sec was picked, enabled', linesOf(r, 'keys: clicked menu')[0] === 'keys: clicked menu file-host:0'],
        ...checks,
      ] };
    },
  },
  {
    name: 'ibm_hosts: an L: entry picked from File: Recent at a plaintext server leads with "Remove L: from" (finding T2)',
    async run() {
      const s = await tracked(startServer({ silent: true }));
      const ud = freshUserData();
      const file = seedHosts(ud, [`sec primary L:127.0.0.1:${s.port}`]);
      // Recorded without TLS, as a recent of the name before it was an L: entry would be: the
      // entry still decides, and so it is the entry, not the box, that the remedy names.
      writeFileSync(join(ud, 'recent-hosts.json'),
        JSON.stringify({ version: 1, recent: [{ host: 'sec', tls: false, time: 1 }] }));
      const dead = await deadPort();
      const r = launch({ host: '127.0.0.1:1', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: `menu:file-recent:0,${HOLD_OPEN}`, TN3270_GUI_WAIT_MS: HOLD_MS }, ud);
      const checks = await runningRemedyChecks(r, s, file);
      return { r, srv: s, checks: [
        [`Recent's item is sec (got ${JSON.stringify(menuPath(r, 'file-recent:0'))})`,
          menuPath(r, 'file-recent:0')?.at(-1) === 'sec/0'],
        ['Recent was picked, enabled', linesOf(r, 'keys: clicked menu')[0] === 'keys: clicked menu file-recent:0'],
        ...checks,
      ] };
    },
  },
  {
    name: 'ibm_hosts: an L: entry typed in the running Connect dialog at a plaintext server leads with "Remove L: from" (finding T2)',
    async run() {
      const s = await tracked(startServer({ silent: true }));
      const ud = freshUserData();
      const file = seedHosts(ud, [`sec primary L:127.0.0.1:${s.port}`]);
      const dead = await deadPort();
      // The form's tls:false is the box the entry ignores; the remedy must not name it either.
      const r = launch({ host: 'sec', model: MODEL, tls: false }, ['-insecure', `127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-connect' }, ud);
      const checks = await runningRemedyChecks(r, s, file);
      await until(() => /connect: dialog (still open|closed)/.test(r.stdout) || r.exited, 5_000);
      return { r, srv: s, checks: [
        ['the running dialog was shown', r.stdout.includes('connect: running dialog shown')],
        ...checks,
        ['the dialog\'s error line LEADS with it',
          (linesOf(r, 'connect: error ')[0] ?? '').startsWith(`connect: error ${REMOVE_L_SEC}`)],
        ...dialogKept(r, REMOVE_L_SEC),
      ] };
    },
  },
  /*
    FINDING tls-1: the running dialog's box and onHost's fallback are the USER's TLS default, never
    the last entry's. `tls: 'as-shown'` presses Connect with the box as the dialog set it, so the
    ClientHello at B is the default's doing, not the form's. MEASURED in both: with main.ts's
    DialogInit.tls read from `tlsChoice` again, the box shows checked=false and B gets telnet.
  */
  {
    name: 'ibm_hosts: after a plaintext POSITIONAL entry, File: Connect... starts TLS ticked (finding tls-1)',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer({ silent: true }));
      const ud = freshUserData();
      const file = seedHosts(ud, [`plain primary 127.0.0.1:${a.port}`]);
      const r = launch({ host: `127.0.0.1:${b.port}`, model: MODEL, tls: 'as-shown' }, ['plain'],
        { TN3270_GUI_KEYS: 'menu:file-disconnect,menu:file-connect' }, ud);
      await until(() => b.sawClientHello() || r.exited, 30_000);
      const shown = linesOf(r, 'connect: tls ')[0] ?? '';
      const checks = [
        seamIs(r, `hosts: 1 entries from ${file} (0 problems)`),
        ['plain reached A as PLAINTEXT (no ClientHello)', a.seen.connections >= 1 && !a.sawClientHello()],
        ['the running dialog was shown', r.stdout.includes('connect: running dialog shown')],
        [`its TLS box was enabled and TICKED (got "${shown}")`, shown === 'connect: tls disabled=false checked=true'],
        ['the typed non-entry host reached B as TLS (its first bytes were a TLS record header)', b.sawClientHello()],
      ];
      return { r, srv: a, checks };
    },
  },
  {
    name: 'ibm_hosts: after a plaintext File-menu entry, File: Connect... starts TLS ticked (finding tls-1)',
    async run() {
      const a = await tracked(startServer());
      const b = await tracked(startServer({ silent: true }));
      const dead = await deadPort();
      const ud = freshUserData();
      const file = seedHosts(ud, [`plain primary 127.0.0.1:${a.port}`]);
      // A TLS launch at a dead port: refused at once, so the entry is enabled and nothing else
      // touches the default but the command line (TLS) and the entry (plaintext, which must not).
      const r = launch({ host: `127.0.0.1:${b.port}`, model: MODEL, tls: 'as-shown' }, [`127.0.0.1:${dead}`],
        { TN3270_GUI_KEYS: 'menu:file-host:0,menu:file-disconnect,menu:file-connect' }, ud);
      await until(() => b.sawClientHello() || r.exited, 30_000);
      const shown = linesOf(r, 'connect: tls ')[0] ?? '';
      const clicks = linesOf(r, 'keys: clicked menu');
      const checks = [
        seamIs(r, `hosts: 1 entries from ${file} (0 problems)`),
        ['plain was picked, enabled', clicks[0] === 'keys: clicked menu file-host:0'],
        ['plain reached A as PLAINTEXT (WILL TERMINAL-TYPE back, no ClientHello)', a.willTtype() && !a.sawClientHello()],
        ['the running dialog was shown', r.stdout.includes('connect: running dialog shown')],
        [`its TLS box was enabled and TICKED (got "${shown}")`, shown === 'connect: tls disabled=false checked=true'],
        ['the typed non-entry host reached B as TLS (its first bytes were a TLS record header)', b.sawClientHello()],
      ];
      return { r, srv: a, checks };
    },
  },
];

let passed = 0;
for (const kase of CASES) {
  launched = [];
  servers = [];
  let r = { stdout: '', stderr: '' };
  let checks;
  const survivors = [];
  // A throw after `launch()` -- or after `startServer()`/`startHost()` -- must still kill the
  // client and close the server: `finally`, over everything the case opened, not over the `srv`
  // its `run()` happened to return. A throw between opening a server and returning never reaches
  // that return, which is exactly the leak this is for.
  try {
    ({ r, checks } = await kase.run());
  } catch (err) {
    checks = [[`the case threw: ${err?.stack ?? err}`, false]];
    if (launched.length > 0) r = launched[launched.length - 1];
  } finally {
    for (const run of launched) survivors.push(...await kill(run));
    for (const srv of servers) await srv.close();
  }
  // Item 17, over EVERY case, old ones included: a launch prints exactly one hosts: line.
  checks.push(['every launch printed exactly one hosts: line (item 17)', launched.every((x) => hostsSeam(x).length === 1)]);
  checks.push(['no process survived the kill', survivors.length === 0]);
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length === 0) {
    passed++;
    console.log(`ok       ${kase.name}`);
  } else {
    console.log(`FAIL     ${kase.name}`);
    for (const [what] of failed) console.log(`         ${what}`);
    if (survivors.length > 0) console.log(`         survivors: ${survivors.join(' ')}`);
    // EVERY RUN the case launched, not only the `r` it returned: the host-list cases launch twice
    // and decide on hosts:/keys:/recent: lines too, so a failure on the first run's seam line
    // must show the first run.
    const runs = launched.length > 0 ? launched : [r];
    for (const [n, run] of runs.entries()) {
      const tag = runs.length > 1 ? `run ${n + 1} ` : '';
      for (const l of run.stdout.split('\n').filter((x) => /^(connect|hosts: |keys: |recent: )/.test(x))) {
        console.log(`         ${tag}stdout| ${l}`);
      }
      for (const l of run.stderr.split('\n').filter((x) => x !== '').slice(-6)) console.log(`         ${tag}stderr| ${l}`);
    }
  }
}

console.log(`\n${passed}/${CASES.length}`);
process.exit(passed === CASES.length ? 0 : 1);
