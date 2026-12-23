/**
 * Does the SERVED page draw the same pixels as the Electron app?
 *
 * ## WHY THIS IS THE CHECK THAT PROVES REUSE
 *
 * The whole design claim for this branch is that `renderer.ts` is reused UNMODIFIED -- Electron
 * hands it a four-function bridge over IPC, the gateway hands it the same four functions over a
 * WebSocket, and nothing in between knows the difference. Every other test in `packages/web` could
 * pass with a SECOND renderer that merely behaved similarly. Identical pixels cannot.
 *
 * So identical pixels are the EXPECTED result, not a hoped-for one: same renderer, same atlas baked
 * from the same BDF, same scheme, same integer scale, smoothing off. The goldens compared against
 * are the GUI's own -- `packages/gui/test/golden/*.sha256` -- deliberately not second goldens of our
 * own, because two goldens can drift apart while both stay green.
 *
 * ## AND WHY THERE IS A SECOND CASE, IN ANOTHER FONT
 *
 * The gateway chooses the font (`-efont`), once, for every browser it serves; the page is told
 * nothing but the atlas. So the second case runs ITS OWN gateway with `-efont 3270-20` and compares
 * against the GUI's `synthetic-ispf-font-3270-20` golden, drawn by `shot.mjs` with the same font.
 * 3270-20's cell (10x20) differs from 3270's (9x14) on both axes, so a gateway that ignored the flag
 * would draw 720x350 inside an 800x500 window and fail. Its argv is the first case's plus `-efont`
 * and nothing else, so the comparison measures the font and nothing more.
 *
 * ## WHAT IS COMPARED
 *
 * The hash of the RAW BITMAP, exactly as `shot.mjs` does it and for the same reason: rendering is
 * deterministic, but the PNG encoder is not part of that promise and may change between Electron
 * versions. If this ever differs, DO NOT add a pixel tolerance -- that is how a golden stops being
 * evidence. Diagnose the content size, the integer scale, the scheme and the device pixel ratio, in
 * that order.
 *
 * The trace is replayed, so no host is dialled and no capture can contain a password. NOT IN CI:
 * run it by hand after any change to the renderer, the atlases or the gateway.
 *
 *     node packages/web/scripts/browser-shot.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electron, guiEnv } from '../../gui/scripts/xvfb.mjs';
import { pngShape } from '../../gui/scripts/goldens.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const guiMain = join(repo, 'packages', 'gui', 'dist', 'main.js');
const webMain = join(repo, 'packages', 'web', 'dist', 'main.js');
const trace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace');
const goldenDir = join(repo, 'packages', 'gui', 'test', 'golden');

/**
 * Each case names a GUI GOLDEN, the chords needed to reproduce it in a browser, and the flags ITS
 * gateway gets before the host.
 *
 * `keys` IS PART OF THE CASE, not of the harness: a golden that needs a chord to reach its state
 * (the old `synthetic-ispf-keypad` needed `Ctrl+K`) cannot be reproduced without it. Empty for
 * both cases, and empty is also the DEFAULT below, so no case picks up keys by accident.
 *
 * `serverArgv` IS PART OF THE CASE for the same reason: the font is the gateway's, chosen at its
 * startup, so a case in another font needs another gateway (`startGateway`, one per case).
 */
const CASES = [
  { golden: 'synthetic-ispf', keys: '', serverArgv: [] },
  { golden: 'synthetic-ispf-font-3270-20', keys: '', serverArgv: ['-efont', '3270-20'] },
];

/*
  A SECOND CASE, `synthetic-ispf-keypad`, WAS HERE AND IS GONE, 2026-10-06, with the canvas keypad
  it photographed. The GUI's `shot.mjs` lost the same case and the golden PNG was deleted.

  WHAT THIS HARNESS STILL PROVES, which is the thing worth being precise about: its cases
  compare the BROWSER's pixels against the GUI's OWN goldens, so `renderer.ts` is demonstrably
  shared rather than merely duplicated -- that was always the point.

  WHAT IT NO LONGER PROVES: that the two front ends agree about the KEYPAD. They cannot be
  compared in pixels any more, because they are no longer the same thing -- Electron opens a window
  of HTML controls and the browser shows an overlay. What covers the keypad instead is
  `browser-clicks.mjs`, which clicks nine of its buttons in a served page and reads the gateway's
  own action log back over the socket. Stronger for behavior, nothing for appearance.
*/

/**
 * `--no-proxy-server`: measured, Chromium routes even loopback through HTTP_PROXY. See browser-keys.mjs.
 *
 * No --user-data-dir: in TN3270_GUI_URL mode main.ts returns before argv parsing and never reads
 * preferences.json (main.ts's `SEAM.url` branch), so no saved preference can reach this capture;
 * the gateway's own flags choose scheme and font.
 */
const ELECTRON_ARGV = ['--no-sandbox', '--disable-gpu', '--no-proxy-server'];
/** Every gateway's argv before its case's `serverArgv`; the host goes last, as it always did. */
const SERVER_ARGV = ['--replay', trace, '--listen', '0'];
const GATEWAY_HOST = '127.0.0.1:3270';

/**
 * A refusal to even start. It exits, so it may only be used BEFORE any gateway is spawned:
 * `process.exit` does NOT run `finally` blocks -- measured -- so an exit after that point would
 * orphan a listening gateway however carefully the teardown were written. Everything that can go
 * wrong once a case is running counts a failure and returns instead.
 */
const refuse = (why, extra = '') => {
  console.log(`FAIL     ${why}`);
  if (extra !== '') console.log(extra);
  process.exit(1);
};

for (const f of [guiMain, webMain]) {
  if (!existsSync(f)) refuse(`there is no ${f}`, '         run: npm run build');
}
for (const kase of CASES) {
  for (const f of [join(goldenDir, `${kase.golden}.png`), join(goldenDir, `${kase.golden}.sha256`)]) {
    if (!existsSync(f)) refuse(`there is no ${f}`, '         run: node packages/gui/scripts/shot.mjs --update');
  }
}

let failed = 0;
/** Reports one case's failure and lets the run continue, so the next case still says something. */
const fail = (kase, why, extra = '') => {
  failed += 1;
  console.log(`FAIL     ${kase.golden}: ${why}`);
  if (extra !== '') console.log(extra);
};

/**
 * One case's gateway: its own process, its own output, and the URL it prints. `url` rejects if it
 * exits first or prints nothing for 20 s. The caller stops it in a `finally`.
 */
function startGateway(kase) {
  const server = spawn(process.execPath, [webMain, ...SERVER_ARGV, ...kase.serverArgv, GATEWAY_HOST]);
  const gateway = { server, out: '', url: undefined };
  server.stdout.setEncoding('utf8');
  server.stderr.setEncoding('utf8');
  server.stdout.on('data', (d) => { gateway.out += d; });
  server.stderr.on('data', (d) => { gateway.out += d; });
  gateway.url = new Promise((resolveP, rejectP) => {
    const timer = setTimeout(() => rejectP(new Error(`the gateway printed no URL:\n${gateway.out}`)), 20000);
    server.on('exit', (code) => {
      clearTimeout(timer);
      rejectP(new Error(`the gateway exited ${code} before serving:\n${gateway.out}`));
    });
    const check = () => {
      const m = /(https?:\/\/\S+)/.exec(gateway.out);
      if (m !== null) { clearTimeout(timer); resolveP(m[1]); }
    };
    server.stdout.on('data', check);
    check();
  });
  return gateway;
}

/**
 * One case: size the window from ITS golden, type ITS keys, compare against ITS hash.
 *
 * THE GOLDEN DEFINES THE GEOMETRY, read out of its own IHDR.
 *
 * The alternative was to recompute `bestScale` here, which would put a second copy of the sizing
 * rule in a harness -- and if that copy drifted, this check would compare two differently-sized
 * renderings and report a rendering change. Bytes 16..24 of a PNG are width and height. It is also
 * what sizes the font case: 800x500 rather than 720x350, from the file.
 */
async function runCase(kase, url, gateway) {
  const goldenPng = join(goldenDir, `${kase.golden}.png`);
  const goldenHash = join(goldenDir, `${kase.golden}.sha256`);
  const png = readFileSync(goldenPng);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width === 0 || height === 0) { fail(kase, `could not read a size out of ${goldenPng}`); return; }

  const shot = `/tmp/tn3270-browser-shot-${kase.golden}.png`;
  // DELETED FIRST, because the checks below ask whether a capture EXISTS: a run that captured
  // nothing would otherwise be compared against the file a previous run left at this path, and a
  // stale pass is the failure mode this whole harness exists to avoid.
  rmSync(shot, { force: true });
  rmSync(`${shot}.sha256`, { force: true });

  // ASYNC spawn, never spawnSync: it blocks the event loop, so this process would stop reading the
  // gateway's pipe while the browser ran. See the measurement in browser-keys.mjs.
  const result = await new Promise((resolveP) => {
    const child = spawn(electron, [guiMain, ...ELECTRON_ARGV], {
      env: guiEnv({
        TN3270_GUI_URL: url,
        TN3270_GUI_SHOT: shot,
        TN3270_GUI_SHOT_MS: '3000',
        TN3270_GUI_SIZE: `${width}x${height}`,
        // DEFAULTS TO CLEARED, not merely unset: a stray TN3270_GUI_KEYS in the caller's shell would
        // type into the capture, and a golden that depends on the operator's environment is not a
        // golden. A case may ASK for keys -- see CASES -- and `?? ''` is what keeps that from
        // becoming a hole for every case that does not.
        TN3270_GUI_KEYS: kase.keys ?? '',
      }),
    });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 120000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveP({ error, stdout: out, stderr: err, status: null, signal: null });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolveP({ stdout: out, stderr: err, status, signal });
    });
  });

  if (result.error !== undefined) { fail(kase, 'the browser never ran to completion', `         ${result.error.message}`); return; }
  if (result.signal !== null) { fail(kase, `the browser was killed by ${result.signal}`, result.stdout); return; }
  if (result.status !== 0) { fail(kase, `the browser exited ${result.status}`, result.stdout); return; }
  // A case that asks for keys and gets none would compare a capture without that state against a
  // golden with it -- a real failure, but reported as "pixels differ", which sends the reader to
  // the renderer instead of to the seam. `browser-keys.mjs` guards its own run the same way.
  // The seam prints a step COUNT, not the spec, so a password typed at a logon never reaches stdout.
  const sent = `keys: sent ${kase.keys.split(',').length} steps`;
  if (kase.keys !== '' && !result.stdout.includes(sent)) {
    fail(kase, `the keys seam never reported sending ${kase.keys} (wanted "${sent}")`, result.stdout);
    return;
  }

  // A renderer exception produces a BLANK window and a perfectly valid PNG, so the absence of
  // console errors is part of the pass condition rather than a nicety.
  const rendererErrors = result.stdout.split('\n').filter((l) => l.startsWith('renderer[3]'));
  if (rendererErrors.length > 0) { fail(kase, 'the renderer threw', rendererErrors.map((l) => `         ${l}`).join('\n')); return; }

  if (!existsSync(shot) || !existsSync(`${shot}.sha256`)) {
    fail(kase, 'no capture produced', `${result.stdout}\n--- the gateway said: ---\n${gateway.out}`);
    return;
  }
  // A uniformly one-color capture would match another forever. Judged by COLORS, as shot.mjs
  // does: MEASURED, a blank capture is 5,210 bytes at 1440x800, so a byte floor cannot tell.
  let shape;
  try {
    shape = pngShape(shot);
  } catch (e) {
    fail(kase, `the capture is not a PNG this harness can read: ${e.message}`);
    return;
  }
  if (shape.colors < 2) { fail(kase, `the capture looks blank (one color over ${shape.width}x${shape.height})`); return; }

  const got = readFileSync(`${shot}.sha256`, 'utf8').trim();
  const want = readFileSync(goldenHash, 'utf8').trim();
  if (got === want) {
    console.log(`ok       ${kase.golden}: the served page is pixel-identical to the GUI golden (${width}x${height})`);
    console.log(`         ${got.slice(0, 16)}  renderer.ts is genuinely shared, not merely duplicated`);
    return;
  }
  fail(kase, 'pixels differ from the GUI golden');
  console.log(`         golden ${want.slice(0, 16)}`);
  console.log(`         actual ${got.slice(0, 16)}`);
  console.log(`         look at ${shot} beside ${goldenPng}`);
  console.log('         DO NOT add a tolerance. Check, in order: the content size against the');
  console.log('         draw list; the integer scale bestScale chose; the -scheme (the golden is');
  console.log('         `default`); the -efont against the golden\'s; and the device pixel ratio.');
}

// SEQUENTIALLY, not in parallel: two browsers under one Xvfb would race for the display, and each
// case's Electron run also holds the whole 3s settle. ONE GATEWAY PER CASE, stopped in a `finally`
// before the next starts: the font is fixed at the gateway's startup, and nothing inside the loop
// calls `process.exit`, which would skip the `finally` -- measured -- and leave a gateway listening.
for (const kase of CASES) {
  const gateway = startGateway(kase);
  try {
    const url = await gateway.url;
    await runCase(kase, url, gateway);
  } catch (e) {
    fail(kase, e.message);
  } finally {
    gateway.server.kill();
  }
}

console.log(`\n${CASES.length - failed}/${CASES.length} cases matched the GUI's own goldens`);
process.exit(failed > 0 ? 1 : 0);
