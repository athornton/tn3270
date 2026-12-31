import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHECKS, GOLDEN, HOSTS_ENTRIES, HOSTS_FILE, HOSTS_TEXT, NO_SEAMS, SCREEN_ARGS, SCREEN_FILE, SCREEN_GOLDEN, SCREEN_KEYS, TRACE,
  defaultStage, dialogConnects, drawsGolden, exitedWithin, hostsErrorLine, hostsOutsideSandbox, hostsReadLine, hostsSeen,
  outsideNoticeRe, probeSeen, routeDefaults, saveOutsideSandbox, savesScreen, screenRefusedRe, screenSaveEnv, stageHostsFile,
  start, switches, type Route,
} from '../../../scripts/package-checks.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const bare: Route = { exe: 'x', prefix: [], env: {} };

describe('package-checks route defaults (package-smoke\'s behavior)', () => {
  it('the default stage is the repository trace, and shot.png and user-data in the launch dir', () => {
    const dir = join(tmpdir(), 'launch-1');
    expect(defaultStage(dir)).toEqual({
      trace: join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace'),
      shot: join(dir, 'shot.png'),
      userData: join(dir, 'user-data'),
    });
    expect(existsSync(defaultStage(dir).trace)).toBe(true);
  });
  it('a route with no optional fields gets the default stage, no probe, and processDir = installDir', () => {
    expect(routeDefaults(bare)).toEqual({ stage: defaultStage, probe: false, processDir: undefined });
    expect(routeDefaults({ ...bare, installDir: 'C:\\x\\install dir' }).processDir).toBe('C:\\x\\install dir');
  });
  it('a route\'s own fields win', () => {
    const stage = (d: string) => ({ trace: 't', shot: join(d, 's'), userData: 'u' });
    expect(routeDefaults({ ...bare, installDir: 'C:\\i', processDir: 'C:\\Program Files\\WindowsApps\\P', stage, probe: true }))
      .toEqual({ stage, probe: true, processDir: 'C:\\Program Files\\WindowsApps\\P' });
  });
  it('NO_SEAMS clears every TN3270_GUI_* variable main.ts reads from process.env', () => {
    const main = readFileSync(join(repo, 'packages', 'gui', 'src', 'main.ts'), 'utf8');
    const read = new Set([...main.matchAll(/process\.env(?:\[\s*['"](TN3270_GUI_[A-Z_]+)['"]\s*\]|\.(TN3270_GUI_[A-Z_]+))/g)]
      .map((m) => m[1] ?? m[2]!));
    // The scan must find something, or an empty set would pass vacuously. 21 when written.
    expect(read.size).toBeGreaterThanOrEqual(21);
    // NONE IS EXEMPT. The checks set REPLAY, SHOT, SHOT_MS, KEYS, WAIT_MS, SCREEN_PATH, CONNECT
    // and PROBE themselves, through `extraEnv` (and the probe route), which `start` applies AFTER
    // NO_SEAMS, so clearing them here costs nothing; a variable the checks need left over from the
    // caller's shell is exactly what this list exists to stop.
    const EXEMPT: string[] = [];
    const missing = [...read].filter((v) => !EXEMPT.includes(v) && !Object.hasOwn(NO_SEAMS, v));
    expect(missing).toEqual([]);
    // The numeric knobs are removed (undefined), the rest emptied: Number('') would be 0, not the default.
    const NUMERIC = ['TN3270_GUI_SHOT_MS', 'TN3270_GUI_KEYS_MS', 'TN3270_GUI_WAIT_MS'];
    for (const [k, v] of Object.entries(NO_SEAMS)) expect(v, k).toBe(NUMERIC.includes(k) ? undefined : '');
    for (const k of NUMERIC) expect(main, k).toMatch(new RegExp(`Number\\(process\\.env\\['${k}'\\] \\?\\? '\\d+'\\)`));
  });
  it('switches end with the given userData, and add --no-sandbox only on a Linux host', () => {
    const s = switches('/u d');
    expect(s.at(-1)).toBe('--user-data-dir=/u d');
    expect(s).toEqual(expect.arrayContaining(['--disable-gpu', '--force-device-scale-factor=1', '--force-color-profile=srgb']));
    expect(s.includes('--no-sandbox')).toBe(process.platform === 'linux');
  });
  it('probeSeen takes the LAST line-start probe: line, or null', () => {
    expect(probeSeen('a\nprobe: sandbox=none windowsStore=false\r\nb\nprobe: sandbox=x windowsStore=true\n'))
      .toBe('probe: sandbox=x windowsStore=true');
    expect(probeSeen('noise probe: sandbox=x windowsStore=true\n')).toBeNull();
    expect(probeSeen('')).toBeNull();
  });
  it('the check names are package-smoke\'s ok lines', () => {
    expect(CHECKS.map(([n]) => n)).toEqual([
      'replays a trace and draws the synthetic-ispf golden',
      'with no host, opens the Connect dialog and connects',
      'saves a replayed screen through the save-dialog seam, into its own data',
    ]);
    expect(CHECKS.map(([, fn]) => fn)).toEqual([drawsGolden, dialogConnects, savesScreen]);
  });
  it('a screen-save launch: the user arguments, the replay, the keys ending in menu:save-screen, and the seam path', () => {
    expect(SCREEN_ARGS).toEqual(['-model', '3278-2-E', '-insecure', '127.0.0.1:1']);
    expect(SCREEN_FILE).toBe('screen.txt');
    expect(SCREEN_KEYS).toBe('wait:OPTION ===>,menu:save-screen');
    expect(screenSaveEnv('/t/in.trace', '/u/screen.txt')).toEqual({
      TN3270_GUI_REPLAY: '/t/in.trace', TN3270_GUI_KEYS: SCREEN_KEYS, TN3270_GUI_SCREEN_PATH: '/u/screen.txt', TN3270_GUI_WAIT_MS: '10000',
    });
    expect(SCREEN_GOLDEN).toBe(join(repo, 'packages', 'fixtures', 'print', 'synthetic-ispf-like.txt'));
  });
  it('screenRefusedRe: an EPERM or EACCES refusal naming the path, on its own line; nothing else', () => {
    const re = screenRefusedRe('/o.x/screen.txt');
    expect("a\nscreen save failed: EPERM: operation not permitted, open '/o.x/screen.txt'\r\nb").toMatch(re);
    expect("screen save failed: EACCES: permission denied, open '/o.x/screen.txt'\n").toMatch(re);
    expect("screen save failed: ENOENT: no such file or directory, open '/o.x/screen.txt'\n").not.toMatch(re);
    expect("screen save failed: EPERM: operation not permitted, open '/elsewhere/screen.txt'\n").not.toMatch(re);
    expect("screen save failed: EPERM: operation not permitted, open '/oAx/screen.txt'\n").not.toMatch(re); // `.` is literal
    expect("noise screen save failed: EPERM: operation not permitted, open '/o.x/screen.txt'\n").not.toMatch(re);
  });
  it('hostsSeen takes the LAST line-start hosts: line, or null', () => {
    expect(hostsSeen('a\nhosts: none (/x/ibm_hosts)\r\nb\nhosts: error (/y)\n')).toBe('hosts: error (/y)');
    expect(hostsSeen('noise hosts: error (/y)\n')).toBeNull();
    expect(hostsSeen('')).toBeNull();
  });
  it('the expected lines: N entries and 0 problems, error (PATH), and the sandbox notice', () => {
    expect(HOSTS_ENTRIES).toBe(2);
    expect(hostsReadLine('/u d/ibm_hosts')).toBe('hosts: 2 entries from /u d/ibm_hosts (0 problems)');
    expect(hostsErrorLine('/o/ibm_hosts')).toBe('hosts: error (/o/ibm_hosts)');
    const re = outsideNoticeRe('/o.x/ibm_hosts');
    expect("x\nconnect: dialog notice cannot read hosts file /o.x/ibm_hosts: EPERM: operation not permitted (outside the app's sandbox)\r\n")
      .toMatch(re);
    expect("connect: dialog notice cannot read hosts file /o.x/ibm_hosts: EPERM: operation not permitted\n").not.toMatch(re);
    expect("connect: dialog notice cannot read hosts file /oAx/ibm_hosts: EPERM (outside the app's sandbox)\n").not.toMatch(re); // `.` is literal
  });
  it('stageHostsFile writes HOSTS_TEXT to <userData>/ibm_hosts, creating userData, and returns the path', () => {
    const ud = join(mkdtempSync(join(tmpdir(), 'pkgchecks-hosts-')), 'not yet', 'user-data');
    try {
      expect(stageHostsFile(ud)).toBe(join(ud, HOSTS_FILE));
      expect(readFileSync(join(ud, HOSTS_FILE), 'utf8')).toBe(HOSTS_TEXT);
    } finally { rmSync(join(ud, '..', '..'), { recursive: true, force: true }); }
  });
});

/**
 * The checks run against a FAKE app (node + a script): it records the env and argv it was given,
 * and plays the app's part -- the shot line and its .sha256 for a replay, the telnet reply and
 * `connect: submitted` for the dialog -- so the staging and probe wiring is driven, not read.
 */
const FAKE = `
import { appendFileSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import net from 'node:net';
const e = process.env;
appendFileSync(e.FAKE_OUT, JSON.stringify({ argv: process.argv.slice(2), REPLAY: e.TN3270_GUI_REPLAY, SHOT: e.TN3270_GUI_SHOT,
  PROBE: e.TN3270_GUI_PROBE, CONNECT: e.TN3270_GUI_CONNECT, KEYS: e.TN3270_GUI_KEYS, SCREEN: e.TN3270_GUI_SCREEN_PATH }) + '\\n');
if (e.TN3270_GUI_PROBE === '1') process.stdout.write('probe: sandbox=fake.id windowsStore=false\\n');
if (e.TN3270_GUI_REPLAY && e.TN3270_GUI_KEYS.endsWith('menu:save-screen')) {
  // Save Screen Contents' part. FAKE_SAVE picks the outcome:
  //   write   the replayed screen's text (FAKE_SCREEN_TEXT) to the seam's path, as the app does;
  //   wrong   some other text there;
  //   denied  the sandbox's refusal on stderr, nothing written (main.ts notify);
  //   enoent  a refusal that is not the sandbox's;
  //   crash   the refusal, then exit 1.
  readFileSync(e.TN3270_GUI_REPLAY);
  const mode = e.FAKE_SAVE || 'write';
  const p = e.TN3270_GUI_SCREEN_PATH;
  if (mode === 'write') writeFileSync(p, e.FAKE_SCREEN_TEXT);
  else if (mode === 'wrong') writeFileSync(p, 'not the screen\\n');
  else if (mode === 'enoent') process.stderr.write("screen save failed: ENOENT: no such file or directory, open '" + p + "'\\n");
  else process.stderr.write("screen save failed: EPERM: operation not permitted, open '" + p + "'\\n");
  if (mode === 'crash') process.exitCode = 1;
} else if (e.TN3270_GUI_REPLAY) {
  readFileSync(e.TN3270_GUI_REPLAY);
  writeFileSync(e.TN3270_GUI_SHOT + '.sha256', e.FAKE_HASH + '\\n');
  process.stdout.write('shot: ' + e.TN3270_GUI_SHOT + ' 720x350\\n');
} else {
  // The host list's part (host-list spec items 5, 16, 17): the seam line, then, at a launch with no
  // host, the file's message as the dialog driver reports it. FAKE_HOSTS picks the outcome:
  //   read    the default with no -hostsfile;
  //   none    the file is not there;
  //   denied  the default with -hostsfile: the sandbox's EPERM, with the suffix;
  //   error   a refusal without the suffix.
  const ud = process.argv.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
  const hf = process.argv.indexOf('-hostsfile');
  const file = hf >= 0 ? process.argv[hf + 1] : join(ud, 'ibm_hosts');
  const mode = e.FAKE_HOSTS || (hf >= 0 ? 'denied' : 'read');
  if (mode === 'read') {
    const n = readFileSync(file, 'utf8').split('\\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#')).length;
    process.stdout.write('hosts: ' + n + ' entries from ' + file + ' (0 problems)\\n');
  } else if (mode === 'none') {
    process.stdout.write('hosts: none (' + file + ')\\n');
  } else {
    process.stdout.write('hosts: error (' + file + ')\\n');
  }
  const [host, port] = JSON.parse(e.TN3270_GUI_CONNECT).host.split(':');
  process.stdout.write('connect: dialog shown\\n');
  if (mode === 'denied') process.stdout.write("connect: dialog notice cannot read hosts file " + file + ": EPERM: operation not permitted, open '" + file + "' (outside the app's sandbox)\\n");
  if (mode === 'error') process.stdout.write('connect: dialog notice cannot read hosts file ' + file + ': EACCES: permission denied\\n');
  const s = net.connect(Number(port), host, () => process.stdout.write('connect: submitted\\n'));
  s.on('data', () => s.write(Buffer.from([255, 251, 24])));
  s.on('error', () => {});
  setInterval(() => {}, 1000); // stays up, as the app does, until the check kills it
}
`;

describe('package-checks drive the route\'s stage and probe', () => {
  let tmp: string;
  let out: string;
  let fake: string;
  const savedDisplay = process.env.DISPLAY;
  beforeAll(() => {
    // displayEnv passes a set DISPLAY through; unset, it would start this box's Xvfb for a fake.
    process.env.DISPLAY = savedDisplay ?? ':fake';
    tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'pkgchecks-')));
    fake = join(tmp, 'fake-app.mjs');
    writeFileSync(fake, FAKE);
    out = join(tmp, 'seen.jsonl');
  });
  afterAll(() => {
    if (savedDisplay === undefined) delete process.env.DISPLAY; else process.env.DISPLAY = savedDisplay;
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const route = (extra: Partial<Route> = {}): Route => ({
    exe: process.execPath, prefix: [fake], installDir: tmp,
    env: { FAKE_OUT: out, FAKE_HASH: readFileSync(GOLDEN, 'utf8').trim(), FAKE_SCREEN_TEXT: readFileSync(SCREEN_GOLDEN, 'utf8') }, ...extra,
  });
  const lastSeen = () => {
    const lines = readFileSync(out, 'utf8').trim().split('\n');
    return JSON.parse(lines[lines.length - 1] ?? '{}') as {
      argv: string[]; REPLAY?: string; SHOT?: string; PROBE?: string; CONNECT?: string; KEYS?: string; SCREEN?: string;
    };
  };
  const userDataOf = (argv: string[]) => argv.find((a) => a.startsWith('--user-data-dir='))!.slice('--user-data-dir='.length);

  it('default route: the repository trace, a shot in work/shot-*, no probe', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    expect(await drawsGolden(route(), work)).toEqual({ note: '', probe: null });
    const s = lastSeen();
    expect(s.REPLAY).toBe(TRACE);
    expect(s.SHOT).toMatch(new RegExp(`^${work.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}[\\\\/]shot-[^\\\\/]+[\\\\/]shot\\.png$`));
    expect(s.argv).toContain(`--user-data-dir=${join(s.SHOT!, '..', 'user-data')}`);
    // The user's arguments FIRST and `-model` leading: a packaged app that drops its first
    // argument then fails this check ("more than one host given"); see drawsGolden's comment.
    expect(s.argv.slice(0, 4)).toEqual(['-model', '3279-2-E', '-insecure', '127.0.0.1:1']);
    expect(s.PROBE).toBe('');
  }, 30_000);

  it('a staged route: every path the app gets is the stage\'s, and the probe line comes back', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const box = join(tmp, 'container', 'Data');
    let n = 0;
    const stage = () => {
      const d = join(box, `probe-${++n}`);
      mkdirSync(d, { recursive: true });
      copyFileSync(TRACE, join(d, 'in.trace'));
      return { trace: join(d, 'in.trace'), shot: join(d, 'cap.png'), userData: join(d, 'ud') };
    };
    expect(await drawsGolden(route({ stage, probe: true }), work))
      .toEqual({ note: '', probe: 'probe: sandbox=fake.id windowsStore=false' });
    const s = lastSeen();
    expect(s).toMatchObject({ REPLAY: join(box, 'probe-1', 'in.trace'), SHOT: join(box, 'probe-1', 'cap.png'), PROBE: '1' });
    expect(s.argv).toContain(`--user-data-dir=${join(box, 'probe-1', 'ud')}`);

    // A probe route: ibm_hosts staged in the stage's userData, and the app's read line required
    // and carried on the ok line (host-list spec, Testing "Store probe").
    expect(await dialogConnects(route({ stage, probe: true }), work))
      .toEqual({ note: hostsReadLine(join(box, 'probe-2', 'ud', HOSTS_FILE)), probe: 'probe: sandbox=fake.id windowsStore=false' });
    expect(lastSeen().argv).toContain(`--user-data-dir=${join(box, 'probe-2', 'ud')}`);
    expect(readFileSync(join(box, 'probe-2', 'ud', HOSTS_FILE), 'utf8')).toBe(HOSTS_TEXT);
  }, 60_000);

  it('a staged trace the app cannot read fails the check (no pre-check hides it)', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const stage = (d: string) => ({ ...defaultStage(d), trace: join(tmp, 'nowhere.trace') });
    await expect(drawsGolden(route({ stage }), work)).rejects.toThrow(/expected exit 0/);
  }, 30_000);
  it('dialogConnects stages ibm_hosts on every route, but only a probe route requires it read', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const none = { ...route().env, FAKE_HOSTS: 'none' };
    // package-smoke's route: staged, NOT required (the AppImage runtime holds the app's stdout).
    expect(await dialogConnects(route({ env: none }), work)).toEqual({ note: '', probe: null });
    expect(readFileSync(join(userDataOf(lastSeen().argv), HOSTS_FILE), 'utf8')).toBe(HOSTS_TEXT);
    // A probe route whose app did not read it: FAIL, naming the line it wanted.
    await expect(dialogConnects(route({ probe: true, env: none }), work))
      .rejects.toThrow(/missing: "hosts: 2 entries from .*ibm_hosts \(0 problems\)" on stdout/);
  }, 60_000);

  it('hostsOutsideSandbox: -hostsfile names a copy in work, the stage gives userData, and the refusal passes', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const box = join(tmp, 'container-hosts', 'Data');
    const stage = () => {
      mkdirSync(join(box, 'p'), { recursive: true });
      return { trace: TRACE, shot: join(box, 'p', 's.png'), userData: join(box, 'p', 'ud') };
    };
    const res = await hostsOutsideSandbox(route({ stage, probe: true }), work);
    const s = lastSeen();
    // The user's arguments first, as drawsGolden's comment requires.
    expect(s.argv[0]).toBe('-hostsfile');
    const outside = s.argv[1]!;
    expect(outside.startsWith(join(work, 'hosts-outside-'))).toBe(true);
    expect(outside.endsWith(`${sep}${HOSTS_FILE}`)).toBe(true);
    expect(outside.startsWith(box)).toBe(false);
    expect(readFileSync(outside, 'utf8')).toBe(HOSTS_TEXT);
    expect(s.argv).toContain(`--user-data-dir=${join(box, 'p', 'ud')}`);
    expect(JSON.parse(s.CONNECT!)).toMatchObject({ tls: false });
    expect(res).toEqual({ note: hostsErrorLine(outside), probe: 'probe: sandbox=fake.id windowsStore=false' });
  }, 30_000);

  it.each([
    // The sandbox did not confine: the app READ the file outside the container.
    ['read', /missing: "hosts: error \(.*ibm_hosts\)" on stdout/],
    // Refused, but without the sandbox remedy.
    ['error', /missing: a "connect: dialog notice cannot read hosts file .+\(outside the app's sandbox\)" line/],
  ])('hostsOutsideSandbox FAILs when the app reports %s', async (mode, why) => {
    const work = mkdtempSync(join(tmp, 'w-'));
    await expect(hostsOutsideSandbox(route({ probe: true, env: { ...route().env, FAKE_HOSTS: mode } }), work)).rejects.toThrow(why);
  }, 30_000);
  it('savesScreen: the stage\'s trace and userData, the seam path in that userData, and the golden passes', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const box = join(tmp, 'container-screen', 'Data');
    const stage = () => {
      mkdirSync(join(box, 'p'), { recursive: true });
      return { trace: TRACE, shot: join(box, 'p', 's.png'), userData: join(box, 'p', 'ud') };
    };
    expect(await savesScreen(route({ stage, probe: true }), work)).toEqual({ note: '', probe: 'probe: sandbox=fake.id windowsStore=false' });
    const s = lastSeen();
    expect(s.argv.slice(0, SCREEN_ARGS.length)).toEqual([...SCREEN_ARGS]);
    expect(s.argv).toContain(`--user-data-dir=${join(box, 'p', 'ud')}`);
    expect(s).toMatchObject({ REPLAY: TRACE, KEYS: SCREEN_KEYS, SCREEN: join(box, 'p', 'ud', SCREEN_FILE), SHOT: '' });
    // package-smoke's route: the default stage, the file in the launch's fresh userData.
    expect(await savesScreen(route(), work)).toEqual({ note: '', probe: null });
    const d = lastSeen();
    expect(d.SCREEN).toBe(join(userDataOf(d.argv), SCREEN_FILE));
    expect(d.SCREEN!.startsWith(join(work, 'screen-'))).toBe(true);
  }, 30_000);

  it.each([
    ['wrong', /is not .*synthetic-ispf-like\.txt: got "not the screen\\n"/],
    ['denied', /no .*screen\.txt was written/],
    ['crash', /expected exit 0 after the save; got exit 1/],
  ])('savesScreen FAILs when the app %s', async (mode, why) => {
    const work = mkdtempSync(join(tmp, 'w-'));
    await expect(savesScreen(route({ env: { ...route().env, FAKE_SAVE: mode } }), work)).rejects.toThrow(why);
  }, 30_000);

  it('saveOutsideSandbox: the seam names a file in work, the stage gives the rest, and the refusal passes', async () => {
    const work = mkdtempSync(join(tmp, 'w-'));
    const box = join(tmp, 'container-screen-out', 'Data');
    const stage = () => {
      mkdirSync(join(box, 'p'), { recursive: true });
      return { trace: join(box, 'p', 'in.trace'), shot: join(box, 'p', 's.png'), userData: join(box, 'p', 'ud') };
    };
    mkdirSync(join(box, 'p'), { recursive: true });
    copyFileSync(TRACE, join(box, 'p', 'in.trace'));
    const res = await saveOutsideSandbox(route({ stage, probe: true, env: { ...route().env, FAKE_SAVE: 'denied' } }), work);
    const s = lastSeen();
    const outside = s.SCREEN!;
    expect(outside.startsWith(join(work, 'screen-outside-'))).toBe(true);
    expect(outside.endsWith(`${sep}${SCREEN_FILE}`)).toBe(true);
    expect(outside.startsWith(box)).toBe(false);
    expect(s).toMatchObject({ REPLAY: join(box, 'p', 'in.trace'), KEYS: SCREEN_KEYS });
    expect(s.argv).toContain(`--user-data-dir=${join(box, 'p', 'ud')}`);
    expect(res).toEqual({
      note: `screen save failed: EPERM: operation not permitted, open '${outside}'`,
      probe: 'probe: sandbox=fake.id windowsStore=false',
    });
  }, 30_000);

  it.each([
    // The sandbox did not confine: the app wrote outside the container.
    ['write', /missing: no .*screen\.txt \(the sandbox let the app write outside its container\); a "screen save failed: EPERM/],
    // Refused, but not by the sandbox.
    ['enoent', /missing: a "screen save failed: EPERM: \.\.\. .*screen\.txt" line;/],
    ['crash', /missing: exit 0 \(the app carried on after the refusal\)/],
  ])('saveOutsideSandbox FAILs when the app reports %s', async (mode, why) => {
    const work = mkdtempSync(join(tmp, 'w-'));
    await expect(saveOutsideSandbox(route({ probe: true, env: { ...route().env, FAKE_SAVE: mode } }), work)).rejects.toThrow(why);
  }, 30_000);
});

describe('start: no inherited APP_SANDBOX_CONTAINER_ID (it would fake the probe line)', () => {
  it('drops it from the inherited env, the route env and the extra env alike', async () => {
    const saved = { id: process.env.APP_SANDBOX_CONTAINER_ID, display: process.env.DISPLAY };
    process.env.APP_SANDBOX_CONTAINER_ID = 'io.github.athornton.tn3270';
    process.env.DISPLAY = saved.display ?? ':fake';
    const tmp = mkdtempSync(join(tmpdir(), 'pkgchecks-env-'));
    try {
      const r: Route = { exe: process.execPath, prefix: ['-e', 'process.stdout.write("id=" + (process.env.APP_SANDBOX_CONTAINER_ID ?? "unset") + " probe=" + process.env.TN3270_GUI_PROBE)'],
        env: { APP_SANDBOX_CONTAINER_ID: 'from.route' }, probe: true };
      const p = await start(r, [], { APP_SANDBOX_CONTAINER_ID: 'from.extra' }, tmp);
      p.child.stdin.end();
      await p.closed;
      expect(p.stdout).toBe('id=unset probe=1');
    } finally {
      if (saved.id === undefined) delete process.env.APP_SANDBOX_CONTAINER_ID; else process.env.APP_SANDBOX_CONTAINER_ID = saved.id;
      if (saved.display === undefined) delete process.env.DISPLAY; else process.env.DISPLAY = saved.display;
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('start: NO_SEAMS applied, the numeric knobs deleted, a check\'s own seams kept', () => {
  it('an inherited seam is emptied, an inherited numeric knob is unset, and extraEnv wins', async () => {
    const keys = ['TN3270_GUI_SELX', 'TN3270_GUI_KEYS_MS', 'TN3270_GUI_WAIT_MS'] as const;
    const saved = Object.fromEntries([...keys, 'DISPLAY'].map((k) => [k, process.env[k]]));
    process.env.TN3270_GUI_SELX = 'drag:0:0:0:1';
    process.env.TN3270_GUI_KEYS_MS = '1';
    process.env.TN3270_GUI_WAIT_MS = '1';
    process.env.DISPLAY = saved.DISPLAY ?? ':fake';
    const tmp = mkdtempSync(join(tmpdir(), 'pkgchecks-env-'));
    try {
      const show = keys.map((k) => `"${k}=" + (process.env.${k} ?? "unset")`).join(' + " " + ');
      const r: Route = { exe: process.execPath, prefix: ['-e', `process.stdout.write(${show})`], env: {} };
      const p = await start(r, [], { TN3270_GUI_WAIT_MS: '10000' }, tmp);
      p.child.stdin.end();
      await p.closed;
      expect(p.stdout).toBe('TN3270_GUI_SELX= TN3270_GUI_KEYS_MS=unset TN3270_GUI_WAIT_MS=10000');
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('exitedWithin leaves no timer pending (the ~2 minute exit tail, CI runs 43065643116 and 43142211500)', () => {
  it('when the launch exits first, the LAUNCH_MS timer is cleared', async () => {
    vi.useFakeTimers();
    try {
      expect(await exitedWithin({ closed: Promise.resolve({ code: 0, signal: null }) }, 120_000)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('when the time runs out first, it says false and leaves nothing either', async () => {
    vi.useFakeTimers();
    try {
      const r = exitedWithin({ closed: new Promise(() => {}) }, 1_000);
      expect(vi.getTimerCount()).toBe(1); // the wait itself holds a real timer while it waits
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await r).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('a node process whose launch exited first exits at once, not LAUNCH_MS later', () => {
    const url = new URL('../../../scripts/package-checks.mjs', import.meta.url).href;
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `const { exitedWithin } = await import(${JSON.stringify(url)}); console.log(await exitedWithin({ closed: Promise.resolve() }, 60000));`],
    { encoding: 'utf8', timeout: 50_000 });
    expect(r.stdout.trim()).toBe('true');
    expect(r.status).toBe(0);
    expect(Date.now() - t0).toBeLessThan(15_000);
  }, 60_000);
  it('no bare Promise.race against a sleep is left in the launch scripts', () => {
    for (const f of ['package-checks.mjs', 'install-smoke.mjs', 'smoke-lib.mjs', 'store-probe.mjs', 'package-smoke.mjs']) {
      const src = readFileSync(fileURLToPath(new URL(`../../../scripts/${f}`, import.meta.url)), 'utf8');
      expect(src, f).not.toMatch(/Promise\.race\(\[[^\]]*(sleep\(|setTimeout\()/);
    }
  });
});
