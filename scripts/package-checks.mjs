/**
 * The checks every packaged-app route gets, and their launch plumbing: MOVED here from
 * `package-smoke.mjs`, not copied, so `store-probe.mjs` runs the very same checks on its routes.
 *
 *   1. `drawsGolden`: it replays `synthetic-ispf-like.trace` with shot.mjs case 1's argv and draws
 *      the synthetic-ispf golden (see "THE GOLDEN, ON EVERY OS" below);
 *   2. `dialogConnects`: launched with NO host -- the double-click route -- it opens the Connect
 *      dialog, and the dialog's submit reaches a throwaway telnet server in plaintext
 *      (`IAC WILL TERMINAL-TYPE` comes back to the server's `IAC DO TERMINAL-TYPE`). It stages
 *      `ibm_hosts` in the stage's userData first, and a probe route must also say it read it
 *      (see "THE HOST LIST" at `HOSTS_FILE`);
 *   3. `savesScreen`: it replays the same trace and clicks File -> Save Screen Contents, with the
 *      save dialog's seam naming a file in the stage's userData, which must then hold the trace's
 *      text golden (see "SAVE SCREEN CONTENTS" at `SCREEN_GOLDEN`).
 *
 * `hostsOutsideSandbox` and `saveOutsideSandbox` are NOT in CHECKS. Only store-probe's mac route
 * runs them (store-probe.mjs MAC_CHECKS), because only the App Sandbox refuses a path.
 *
 * Each check is `fn(route, work)` and resolves `{ note, probe }` (`note` is '' or text for the ok
 * line; `probe` below), or throws `CheckFailed`. `work` is the route's scratch directory; each
 * launch makes its own fresh mkdtemp directory under it.
 *
 * ## THE ROUTE
 *
 * `{ exe, prefix, env, installDir?, processDir?, stage?, probe? }`. `exe` is started with
 * `[...prefix, ...args]` and `env` over the inherited environment. The optional fields, with
 * the defaults that are package-smoke's behavior (`routeDefaults`):
 *   - `stage(dir) -> { trace, shot, userData }`: where a launch's input trace, its capture and
 *     its Electron userData live. `dir` is the launch's fresh directory. Default `defaultStage`:
 *     the repository's trace, and `shot.png` and `user-data` in `dir`. A route whose app cannot
 *     see `dir` (macOS App Sandbox) puts them somewhere it can, copying the trace there itself.
 *     EVERY path the checks pass to the app comes from here. The repository trace is still
 *     required to exist, but the STAGED trace is not pre-checked: the app reporting that it cannot
 *     read it is the honest failure (`replay: cannot read ...`, exit 1).
 *   - `probe`: true adds `TN3270_GUI_PROBE=1` to the launch, and the check's `probe` is the last
 *     `probe:` line the app printed (null when it printed none). Default false, and then `probe`
 *     is null.
 *   - `processDir`: Windows only, the directory the survivor check looks under (by
 *     ExecutablePath). Default `installDir`. A route that starts the app through something outside
 *     its install (an MSIX app execution alias) names the package's directory here.
 *
 * Host flags (`linux`, `win`, from process.platform) still decide `--no-sandbox`, the Linux
 * XDG_CONFIG_HOME, the /proc descendant record and the Windows survivor check, as in
 * package-smoke.
 *
 * Every launch on every OS gets `--user-data-dir=<stage's userData>` (Electron's userData;
 * main.ts strips it before parsing, electronSwitches.ts), so a run never reads or writes the real
 * `TN3270` app-data directory -- XDG_CONFIG_HOME alone would cover only Linux.
 *
 * ## THE GOLDEN, ON EVERY OS
 *
 * `synthetic-ispf.sha256` was recorded on Linux under Xvfb at scale factor 1 in sRGB, and the hash
 * is of the raw bitmap. Every launch passes `CAPTURE_SWITCHES` (smoke-lib.mjs) to ask Chromium for
 * exactly that, and the hash must then match on every OS. Measured before that rule (CI runs 2 and
 * 3, 2026-11-06): macOS arm64, Windows and both Linux runners matched byte for byte; macos-26-intel
 * captured 1440x700 (scale 2) with greens shifted by the display profile, and the same geometry.
 *
 * ## EVERY LAUNCH IS BOUNDED AND KILLED BY PID
 *
 * 120 s per launch. POSIX: each launch leads its own process group and the group is SIGKILLed;
 * Windows: `taskkill /T /F /PID`. Then the check asserts no survivor: the process group is empty
 * (POSIX; on Linux also every descendant recorded from /proc before the kill), or no process runs
 * from the route's `processDir` (Windows, by ExecutablePath). Never by name -- `pkill -f electron`
 * kills other people's sessions on a shared box.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAPTURE_SWITCHES, descendants, displayEnv, fail, gone, groupEmpty, judgeShot, killTree, launch, said,
  startServer, until, within,
} from './smoke-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const TRACE = join(root, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace');
/** shot.mjs case 1's golden; read at check time, never copied here. */
export const GOLDEN = join(root, 'packages', 'gui', 'test', 'golden', 'synthetic-ispf.sha256');
export const GOLDEN_PNG = join(root, 'packages', 'gui', 'test', 'golden', 'synthetic-ispf.png');
const linux = process.platform === 'linux';
const win = process.platform === 'win32';
export const LAUNCH_MS = 120_000;

/**
 * EVERY `TN3270_GUI_*` VARIABLE main.ts READS, cleared, so one inherited from the caller's shell
 * cannot replay, type, click, photograph or retime a launch. A check sets the ones it uses in
 * `extraEnv`, which `start` applies after this. packageChecks.test.ts reads main.ts and fails if
 * a variable it reads is missing here.
 *
 * '' is "absent" for the string seams (main.ts: EMPTY STRING MEANS ABSENT). The three NUMERIC
 * knobs are `undefined` instead, which `start` turns into a deleted variable: main.ts reads them
 * as `Number(env ?? default)`, and `Number('')` is 0, not the default -- a 0 ms keys delay and a
 * 0 ms `wait:` deadline.
 */
export const NO_SEAMS = Object.freeze({
  TN3270_GUI_REPLAY: '', TN3270_GUI_SHOT: '', TN3270_GUI_KEYS: '', TN3270_GUI_CLICKS: '',
  TN3270_GUI_SELECT: '', TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
  TN3270_GUI_PROBE: '', TN3270_GUI_CLICK: '', TN3270_GUI_SCREEN_PATH: '', TN3270_GUI_PRINT_CAPTURE: '',
  TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '', TN3270_GUI_SIZE: '', TN3270_GUI_TRANSFER_PATH: '',
  TN3270_GUI_OPEN_LOG: '', TN3270_GUI_CHORD_PLATFORM: '',
  TN3270_GUI_SHOT_MS: undefined, TN3270_GUI_KEYS_MS: undefined, TN3270_GUI_WAIT_MS: undefined,
});

/** package-smoke's staging: the repository trace, and the capture and userData in `dir`. */
export const defaultStage = (dir) => ({
  trace: TRACE, shot: join(dir, 'shot.png'), userData: join(dir, 'user-data'),
});

/** The route's optional fields, with their defaults filled in (see "THE ROUTE"). */
export const routeDefaults = (r) => ({
  stage: r.stage ?? defaultStage,
  probe: r.probe === true,
  processDir: r.processDir ?? r.installDir,
});

/**
 * The Chromium switches every launch gets; main.ts strips them (electronSwitches.ts). `userData`
 * is the stage's: the app's userData, on every OS.
 */
export const switches = (userData) => ['--disable-gpu', ...CAPTURE_SWITCHES, ...(linux ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`];

/**
 * Starts the route's app with `args` and `extraEnv`; see `launch` in smoke-lib.mjs. A probe
 * route also gets `TN3270_GUI_PROBE=1`, after NO_SEAMS so the clearing does not undo it.
 * `display`: smoke-lib's displayEnv (on Linux with no DISPLAY it starts Xvfb); injectable so a
 * test launching a fake, display-less app does not depend on the host having an X server.
 */
export async function start(r, args, extraEnv, cwd, { display = displayEnv } = {}) {
  const probe = routeDefaults(r).probe ? { TN3270_GUI_PROBE: '1' } : {};
  const env = await display({ ...process.env, ...r.env, ...NO_SEAMS, ...probe, ...extraEnv });
  // NO_SEAMS' `undefined` knobs, unless a check set them: deleted, so main.ts takes its default.
  // Belt and braces: Node's spawn also skips an `undefined` env value (normalizeSpawnArguments),
  // so removing this loop was MEASURED to change nothing (the start test still passes); it is
  // kept so the env this function returns says what the child gets, whatever spawn does.
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  delete env.TN3270_GUI_MAIN;
  // macOS sets APP_SANDBOX_CONTAINER_ID itself in a sandboxed process (probe.ts reports it): an
  // inherited one would let an UNSANDBOXED launch print `sandbox=<id>` and pass the probe.
  delete env.APP_SANDBOX_CONTAINER_ID;
  // windowsHide OFF (unmeasured caution): it puts SW_HIDE in STARTUPINFO, which Windows applies
  // to a process's first ShowWindow -- possibly the very window being captured.
  return launch(r.exe, [...r.prefix, ...args], env, { group: true, spawnOptions: { cwd, windowsHide: false } });
}

/** Windows: PIDs of every process whose executable lives under `dir` (PowerShell CIM). */
export function winProcessesUnder(dir) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith('${dir.replace(/'/g, "''")}', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { $_.ProcessId }`;
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  if (r.status !== 0) return [`(powershell failed: ${r.error?.message ?? r.stderr})`];
  return r.stdout.split(/\s+/).filter((s) => s !== '');
}

/**
 * Kills the launch's whole tree and returns whatever survived (empty: nothing did). The tree is
 * recorded BEFORE the kill on Linux, because a reparented orphan is no longer anyone's
 * descendant afterwards. Windows looks under the route's `processDir`; a route with none cannot
 * be checked, and that is reported as a survivor rather than passed.
 */
export async function stop(r, p) {
  const pid = p.child.pid;
  if (pid === undefined) return [];
  const tree = linux ? [pid, ...descendants(pid)] : [pid];
  killTree(p.child);
  await within(p.closed, 10_000);
  if (win) {
    const { processDir } = routeDefaults(r);
    if (processDir === undefined) return ['(the route has no processDir or installDir to look under)'];
    let left = [];
    await until(() => (left = winProcessesUnder(processDir)).length === 0, 10_000);
    return left;
  }
  for (const q of tree) { try { process.kill(q, 'SIGKILL'); } catch { /* gone */ } }
  await until(() => groupEmpty(pid) && tree.every(gone), 10_000);
  return [...(groupEmpty(pid) ? [] : [`process group ${pid}`]), ...tree.filter((q) => !gone(q))];
}

/** Waits for the launch to exit by itself, up to `ms`; true when it did. */
export const exitedWithin = (p, ms) => within(p.closed, ms);

/**
 * The last `probe:` line on `stdout`, or null. Anchored at a line start: probe.ts prints it as
 * its own line, and the probe routes are not the AppImage, whose runtime interleaves its stdout
 * (see `drawsGolden`).
 */
export function probeSeen(stdout) {
  const lines = stdout.split(/\r?\n/).filter((l) => l.startsWith('probe: '));
  return lines.length > 0 ? lines[lines.length - 1] : null;
}

/** drawsGolden (in CHECKS): shot.mjs case 1's argv and env, and the synthetic-ispf golden. */
export async function drawsGolden(r, work) {
  if (!existsSync(TRACE)) fail(`the input trace ${TRACE} is missing from the repository`);
  if (!existsSync(GOLDEN)) fail(`the golden ${GOLDEN} is missing from the repository`);
  const want = readFileSync(GOLDEN, 'utf8').trim();
  const d = routeDefaults(r);
  // A fresh directory each run, so a capture left by an earlier run cannot be what passes.
  const dir = mkdtempSync(join(work, 'shot-'));
  const { trace, shot, userData } = d.stage(dir);
  // THE USER'S ARGUMENTS COME FIRST, AND `-model` LEADS, ON PURPOSE. A packaged app's argv is
  // [exe, ...args], and main.ts once sliced at 2 regardless, dropping the first argument. With a
  // Chromium switch first, the switch was the casualty and this check passed. With `-model` first,
  // losing it makes `3279-2-E` the host and `127.0.0.1:1` a second one, and the launch fails.
  // (gui/src/electronSwitches.ts, userArgv.) A 3279, COLOR, model: the golden is a color drawing,
  // and since 15b B2 Part 1 a 3278 draws mono -- with 3278-2-E here every golden check failed on
  // every OS from 2026-11-25, unread (shot.mjs's note).
  const p = await start(r, ['-model', '3279-2-E', '-insecure', '127.0.0.1:1', ...switches(userData)],
    { TN3270_GUI_REPLAY: trace, TN3270_GUI_SHOT: shot, TN3270_GUI_SHOT_MS: '2500' }, dir);
  p.child.stdin.end();
  const exited = await exitedWithin(p, LAUNCH_MS);
  const survivors = await stop(r, p);
  const { code, signal } = await p.closed;
  const res = { code, signal, stdout: p.stdout, stderr: `${p.stderr}${p.error?.message ?? ''}`, timedOut: !exited };
  if (survivors.length > 0) fail(`survived the kill: ${survivors.join(' ')}`);
  // NOT anchored at the start of a line. MEASURED 2026-11-06: the AppImage runtime prints each
  // extracted file's name to a buffered stdout and the tail of that buffer lands in the middle of
  // the app's own output -- `/tmp/ebsmshot: /tmp/.../shot.png 720x350`. The path is this run's
  // fresh mkdtemp, so finding it anywhere, followed by `WxH` at the end of the line, is still
  // this run's capture and nothing else.
  const escaped = shot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const size = new RegExp(`shot: ${escaped} (\\d+)x(\\d+)\\r?$`, 'm').exec(res.stdout);
  if (code !== 0 || size === null) {
    fail(`expected exit 0 and "shot: ${shot} WxH" on stdout; got ${said(res)}`);
  }
  // A renderer exception draws a blank window and still captures it (see shot.mjs).
  const thrown = res.stdout.split(/\r?\n/).filter((l) => l.startsWith('renderer[3]'));
  if (thrown.length > 0) fail(`the renderer threw: ${thrown.join(' | ')}`);
  if (!existsSync(`${shot}.sha256`)) fail(`no ${shot}.sha256 was written; got ${said(res)}`);
  const got = readFileSync(`${shot}.sha256`, 'utf8').trim();
  const note = judgeShot({ got, want, shot, goldenPng: GOLDEN_PNG });
  return { note, probe: d.probe ? probeSeen(res.stdout) : null };
}

/**
 * dialogConnects (in CHECKS): no host, so the Connect dialog. Its submit must reach a plaintext telnet server.
 *
 * The stage's userData gets `ibm_hosts` first (stageHostsFile). A PROBE route must also print
 * `hosts: 2 entries from <that path> (0 problems)`, which shows the packaged app reads its default
 * hosts file (host-list spec item 3); that line is then the ok line's note. Other routes do not
 * require it: package-smoke's AppImage runtime holds the app's stdout (see below), so a missing
 * line there would prove nothing.
 */
export async function dialogConnects(r, work) {
  const d = routeDefaults(r);
  // Stage BEFORE the server starts. A staging throw (an EPERM writing into the container, say)
  // must not leave a listener holding the process open, because store-probe only sets exitCode.
  const dir = mkdtempSync(join(work, 'connect-'));
  const { userData } = d.stage(dir);
  const hostsWant = hostsReadLine(stageHostsFile(userData));
  const srv = await startServer();
  const p = await start(r, switches(userData), {
    TN3270_GUI_CONNECT: JSON.stringify({ host: `127.0.0.1:${srv.port}`, model: '3278-2-E', tls: false }),
    // Linux: a fresh config directory as well, for anything that reads XDG rather than userData.
    ...(linux ? { XDG_CONFIG_HOME: join(dir, 'config') } : {}),
  }, dir);
  p.child.stdin.end();
  let survivors = [];
  let checks;
  try {
    // THE SERVER IS THE WITNESS, NOT STDOUT. The first CI run (2026-11-06, ubuntu-latest) had the
    // AppImage's `connect: submitted` line never reach this pipe -- the AppImage runtime holds the
    // app's stdout -- while the server HAD received WILL TERMINAL-TYPE: the submit worked and the
    // check waited out LAUNCH_MS for a line, then killed a working app. So wait for either, and
    // decide on the bytes. With NO host argument, a telnet reply can only come from the dialog's
    // submit; one `connect:` line is still required, so a launch that dialled by some other route
    // cannot pass.
    // From launch to submit: cold start, and on the AppImage its extraction too.
    await until(() => p.stdout.includes('connect: submitted') || srv.willTtype() || p.exited, LAUNCH_MS);
    // ~10 s from the SUBMIT for the handshake reply.
    await until(() => srv.willTtype(), 10_000);
    checks = [
      ['a connect: line (dialog shown or submitted)',
        p.stdout.includes('connect: dialog shown') || p.stdout.includes('connect: submitted')],
      ['IAC WILL TERMINAL-TYPE within 10 s of the submit', srv.willTtype()],
      ...(d.probe ? [[`"${hostsWant}" on stdout (the default hosts file, in the stage's userData)`, hostsSeen(p.stdout) === hostsWant]] : []),
    ];
  } finally {
    survivors = await stop(r, p);
    await srv.close();
  }
  if (survivors.length > 0) checks.push([`no survivors (left: ${survivors.join(' ')})`, false]);
  const missing = checks.filter(([, ok]) => !ok).map(([what]) => what);
  if (missing.length > 0) {
    const { code, signal } = await p.closed;
    fail(`missing: ${missing.join('; ')}; server saw ${srv.seen.connections} connection(s), bytes ${srv.seen.bytes.toString('hex').slice(0, 40) || '(none)'}; `
      + said({ code, signal, stdout: p.stdout.split('\n').filter((l) => l.startsWith('connect') || l.startsWith('hosts: ')).join('\n'), stderr: p.stderr, timedOut: !p.exited && !p.stdout.includes('connect: submitted') }));
  }
  return { note: d.probe ? hostsWant : '', probe: d.probe ? probeSeen(p.stdout) : null };
}

/*
 * THE HOST LIST, ON THE PACKAGED ROUTES (host-list spec 2026-12-02, Testing "Store probe").
 *   - `dialogConnects` stages HOSTS_TEXT as `ibm_hosts` in the stage's userData. That is the GUI's
 *     default hosts file (item 3), and on macOS it is inside the container. On a probe route the
 *     check requires the seam line (item 17) to say the file was read.
 *   - `hostsOutsideSandbox` (store-probe's mac route only) names a copy OUTSIDE the container with
 *     -hostsfile, and requires the sandbox refusal (item 5).
 * Two entries and no problems, so N is never 1 and M is always 0.
 * packages/frontend/test/storeProbeHosts.test.ts pins every expected line and path here against
 * the app's own hostsFilePath / hostsSeamLine / hostsMessage.
 */
export const HOSTS_FILE = 'ibm_hosts';
export const HOSTS_TEXT = [
  "# tn3270 package check: the default hosts file, staged in the launch's userData",
  'probe primary 127.0.0.1:1',
  'probe-tls alias L:probe.invalid:992',
  '',
].join('\n');
export const HOSTS_ENTRIES = 2;
/** Item 17's line for a file read with HOSTS_TEXT's entries. */
export const hostsReadLine = (path) => `hosts: ${HOSTS_ENTRIES} entries from ${path} (0 problems)`;
/** Item 17's line when item 5's error applies. */
export const hostsErrorLine = (path) => `hosts: error (${path})`;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The dialog driver's notice line for item 5's error with the MAS suffix (items 5 and 16). */
export const outsideNoticeRe = (path) =>
  new RegExp(`^connect: dialog notice cannot read hosts file ${escapeRe(path)}: .+ \\(outside the app's sandbox\\)\\r?$`, 'm');

/** Writes HOSTS_TEXT to `<userData>/ibm_hosts`, creating userData, and returns that path. */
export function stageHostsFile(userData) {
  mkdirSync(userData, { recursive: true });
  const path = join(userData, HOSTS_FILE);
  writeFileSync(path, HOSTS_TEXT);
  return path;
}

/** The last line-start `hosts: ` line on `stdout`, or null (main prints exactly one per launch). */
export function hostsSeen(stdout) {
  const lines = stdout.split(/\r?\n/).filter((l) => l.startsWith('hosts: '));
  return lines.length > 0 ? lines[lines.length - 1] : null;
}

/**
 * hostsOutsideSandbox, run only on the macOS App Sandbox route (store-probe.mjs MAC_CHECKS). It launches with
 * `-hostsfile` naming a file OUTSIDE the container and with no host, so the Connect dialog opens.
 *
 * The sandbox denies the read. The app must say so with the sandbox remedy, and carry on:
 *   - `hosts: error (<path>)` on stdout;
 *   - the dialog's notice `cannot read hosts file <path>: <reason> (outside the app's sandbox)`
 *     (a launch with no host puts the file's message on the dialog's error line, item 16);
 *   - the dialog's submit still reaching a plaintext server.
 *
 * The file exists, and this unconfined script can read it. So `hosts: 2 entries from ...` would
 * mean a sandbox that did not confine: a FAIL. `work` must lie outside the container, and
 * store-probe's scratch does (RUNNER_TEMP or the OS temp dir). Everything is staged before the
 * server starts, as in dialogConnects.
 */
export async function hostsOutsideSandbox(r, work) {
  const d = routeDefaults(r);
  const dir = mkdtempSync(join(work, 'hosts-outside-'));
  const outside = join(dir, HOSTS_FILE);
  writeFileSync(outside, HOSTS_TEXT);
  const { userData } = d.stage(dir);
  const want = hostsErrorLine(outside);
  const srv = await startServer();
  // The user's arguments first (see drawsGolden's comment), then the switches.
  const p = await start(r, ['-hostsfile', outside, ...switches(userData)], {
    TN3270_GUI_CONNECT: JSON.stringify({ host: `127.0.0.1:${srv.port}`, model: '3278-2-E', tls: false }),
  }, dir);
  p.child.stdin.end();
  let survivors = [];
  let checks;
  try {
    await until(() => p.stdout.includes('connect: submitted') || srv.willTtype() || p.exited, LAUNCH_MS);
    await until(() => srv.willTtype(), 10_000);
    checks = [
      [`"${want}" on stdout`, hostsSeen(p.stdout) === want],
      [`a "connect: dialog notice cannot read hosts file ${outside}: ... (outside the app's sandbox)" line`, outsideNoticeRe(outside).test(p.stdout)],
      ['IAC WILL TERMINAL-TYPE within 10 s of the submit (the app went on without the file)', srv.willTtype()],
    ];
  } finally {
    survivors = await stop(r, p);
    await srv.close();
  }
  if (survivors.length > 0) checks.push([`no survivors (left: ${survivors.join(' ')})`, false]);
  const missing = checks.filter(([, ok]) => !ok).map(([what]) => what);
  if (missing.length > 0) {
    const { code, signal } = await p.closed;
    fail(`missing: ${missing.join('; ')}; server saw ${srv.seen.connections} connection(s); `
      + said({ code, signal, stdout: p.stdout.split('\n').filter((l) => l.startsWith('connect') || l.startsWith('hosts: ')).join('\n'), stderr: p.stderr, timedOut: !p.exited && !p.stdout.includes('connect: submitted') }));
  }
  return { note: want, probe: d.probe ? probeSeen(p.stdout) : null };
}

/*
 * SAVE SCREEN CONTENTS, ON THE PACKAGED ROUTES (print-screen plan Task 11b; docs/releasing.md,
 * "The rule"). The probe cannot click a save dialog, so both checks use main.ts's
 * `TN3270_GUI_SCREEN_PATH` seam, which returns a path INSTEAD OF showing the dialog. They prove
 * that the save path (the menu item, ScreenSaver.saveOnce, nodePrintIo's write) runs in the
 * packaged, and on the probe routes the confined, app, and that a refusal is reported. They do
 * NOT prove `com.apple.security.files.user-selected.read-write`: that grant is what lets a
 * sandboxed app write where the user picked in a REAL dialog, and no dialog is shown here. Nor do
 * they prove Print Screen or `com.apple.security.print`: nothing here prints.
 *
 *   - `savesScreen` (in CHECKS, so every package-smoke route and both probe routes): the file
 *     named is in the stage's userData, the app's own data, and it must hold SCREEN_GOLDEN.
 *   - `saveOutsideSandbox` (store-probe's mac route only, MAC_CHECKS): the file named is OUTSIDE
 *     the container; it must not be created, and the app must say `screen save failed: ...`.
 *
 * THE ORDER IS main.ts's, NOT A WAIT. `TN3270_GUI_REPLAY` paints the whole trace synchronously
 * (`session.replay`) and only then runs `maybeSendKeys`, so `menu:save-screen` cannot precede the
 * last frame. The `wait:` step is a guard on that ordering, not a delay: it matches on its first
 * poll, and a timeout exits non-zero (main.ts, SEAM.waitMs). After its keys the app quits by
 * itself (`quitIfKeysOnly`, exit 0); the check still waits for that, then kills by PID and asserts
 * no survivor, as drawsGolden does.
 *
 * THE FILE IS THE WITNESS, NOT STDOUT, for package-smoke's AppImage (see drawsGolden). Its exit
 * code is reliable there, and drawsGolden already requires it.
 */
/** Task 10's text golden for TRACE (packages/frontend/test/printScreen.test.ts regenerates it). */
export const SCREEN_GOLDEN = join(root, 'packages', 'fixtures', 'print', 'synthetic-ispf-like.txt');
/** The save's file name: `.txt`, so ScreenSaver writes text (screenSave.ts formatOfPath). */
export const SCREEN_FILE = 'screen.txt';
/** TRACE's last screen shows ` OPTION ===>` (SCREEN_GOLDEN's second line). */
export const SCREEN_KEYS = 'wait:OPTION ===>,menu:save-screen';
/** The user's arguments, first (drawsGolden's comment); the host is never dialed under the replay seam. */
export const SCREEN_ARGS = Object.freeze(['-model', '3278-2-E', '-insecure', '127.0.0.1:1']);
/** The seams a screen-save launch sets: the replay, the keys, and the dialog's stand-in. */
export const screenSaveEnv = (trace, screenPath) => ({
  TN3270_GUI_REPLAY: trace, TN3270_GUI_KEYS: SCREEN_KEYS, TN3270_GUI_SCREEN_PATH: screenPath, TN3270_GUI_WAIT_MS: '10000',
});
/** main.ts `notify`'s stderr line when the save is refused for want of permission. */
export const screenRefusedRe = (path) =>
  new RegExp(`^screen save failed: (EPERM|EACCES)\\b.*${escapeRe(path)}.*\\r?$`, 'm');

/**
 * One screen-save launch: the stage's trace and userData, `pathOf(userData, dir)` as the seam's
 * path. Bounded, killed by PID, survivors a FAIL. Resolves the launch's result and its path.
 */
async function screenSaveLaunch(r, dir, pathOf) {
  if (!existsSync(TRACE)) fail(`the input trace ${TRACE} is missing from the repository`);
  const d = routeDefaults(r);
  const { trace, userData } = d.stage(dir);
  const screen = pathOf(userData, dir);
  const p = await start(r, [...SCREEN_ARGS, ...switches(userData)], screenSaveEnv(trace, screen), dir);
  p.child.stdin.end();
  const exited = await exitedWithin(p, LAUNCH_MS);
  const survivors = await stop(r, p);
  const { code, signal } = await p.closed;
  const res = { code, signal, stdout: p.stdout, stderr: `${p.stderr}${p.error?.message ?? ''}`, timedOut: !exited };
  if (survivors.length > 0) fail(`survived the kill: ${survivors.join(' ')}`);
  return { res, screen, probe: d.probe ? probeSeen(res.stdout) : null };
}

/**
 * savesScreen (in CHECKS): Save Screen Contents over a replay, through the dialog seam, into the
 * stage's userData. The file must hold SCREEN_GOLDEN byte for byte. On macOS's probe route the
 * userData is inside the container; on win-msix it is in the launch's directory under the probe's
 * scratch, where drawsGolden's capture and dialogConnects' ibm_hosts already are (a full-trust
 * MSIX writes there unvirtualized; the precedent is drawsGolden reading back the app's .sha256).
 * See "SAVE SCREEN CONTENTS" above for what this does not prove.
 */
export async function savesScreen(r, work) {
  if (!existsSync(SCREEN_GOLDEN)) fail(`the golden ${SCREEN_GOLDEN} is missing from the repository`);
  const want = readFileSync(SCREEN_GOLDEN, 'utf8');
  // A fresh directory each run, so a file left by an earlier run cannot be what passes.
  const dir = mkdtempSync(join(work, 'screen-'));
  const { res, screen, probe } = await screenSaveLaunch(r, dir, (userData) => {
    mkdirSync(userData, { recursive: true });
    return join(userData, SCREEN_FILE);
  });
  if (res.code !== 0) fail(`expected exit 0 after the save; got ${said(res)}`);
  if (!existsSync(screen)) fail(`no ${screen} was written (the save path did not run, or failed); got ${said(res)}`);
  const got = readFileSync(screen, 'utf8');
  if (got !== want) fail(`${screen} is not ${SCREEN_GOLDEN}: got ${JSON.stringify(got.slice(0, 200))}`);
  return { note: '', probe };
}

/**
 * saveOutsideSandbox, run only on the macOS App Sandbox route (store-probe.mjs MAC_CHECKS), as
 * hostsOutsideSandbox: the seam names a file in `work`, OUTSIDE the container (store-probe's
 * scratch is under RUNNER_TEMP or the OS temp dir), while the trace and userData stay inside. The
 * sandbox must refuse the write: the file is not created, and the app says
 * `screen save failed: EPERM: ...` naming the path (EACCES accepted too, as the host list's test
 * does; anything else, ENOENT say, is not a sandbox refusal). The directory exists, made by this
 * unconfined script, so an unconfined app would have written the file: that is a FAIL. The app
 * then quits normally: exit 0 is required, so a refusal that crashed it fails too.
 */
export async function saveOutsideSandbox(r, work) {
  const dir = mkdtempSync(join(work, 'screen-outside-'));
  const outside = join(dir, SCREEN_FILE);
  const { res, probe } = await screenSaveLaunch(r, dir, () => outside);
  const out = `${res.stdout}\n${res.stderr}`;
  const checks = [
    [`no ${outside} (the sandbox let the app write outside its container)`, !existsSync(outside)],
    [`a "screen save failed: EPERM: ... ${outside}" line`, screenRefusedRe(outside).test(out)],
    ['exit 0 (the app carried on after the refusal)', res.code === 0],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([what]) => what);
  if (missing.length > 0) fail(`missing: ${missing.join('; ')}; ${said(res)}`);
  return { note: screenRefusedRe(outside).exec(out)[0].replace(/\r$/, ''), probe };
}

export const CHECKS = Object.freeze([
  ['replays a trace and draws the synthetic-ispf golden', drawsGolden],
  ['with no host, opens the Connect dialog and connects', dialogConnects],
  ['saves a replayed screen through the save-dialog seam, into its own data', savesScreen],
]);
