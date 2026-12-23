#!/usr/bin/env node
/**
 * The light pen's wire bytes, ours against s3270's (15d piece B). Run by hand after
 * `npm run build`: s3270 is not on CI. `S3270=/path/to/s3270` overrides the default binary.
 *
 * For each case, a `startHost({ screen: LIGHTPEN_SCREEN })` fake host takes one client, the
 * client is driven a command at a time over stdin, and the host's `records()` -- EVERY inbound
 * 3270 record after the screen, not just the last -- is compared between s3270 and our CLI
 * (`packages/cli/dist/main.js`). The GUI and browser harnesses assert the same bytes; s3270 is the
 * reference they come from.
 *
 * Exit 0 when every case is SAME, 1 on any DIFFERENT (or a client failure), 2 when s3270 is
 * missing.
 *
 * Driven interactively, not with a script piped in whole: a command is sent only after the
 * previous one's `ok`/`error` line (all but the last, which sends the AID: see `drive`), so neither
 * client can read ahead of the screen, and the end of a case is "the host has had no new record
 * for QUIET_MS", not a sleep inside the client. Both
 * clients take the same steps; only Wait's argument order differs (s3270: `Wait(timeout,cond)`,
 * Common/task.c:294-312; ours: `Wait(cond,timeout)`, packages/cli/src/runner.ts `wait`).
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIGHTPEN_SCREEN, killTree, launch, sleep, startHost } from './smoke-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const S3270 = process.env.S3270
  ?? join(process.env.HOME, 'src/suite3270-4.5/obj/x86_64-conda-linux-gnu/s3270/s3270');
const CLI = join(ROOT, 'packages/cli/dist/main.js');

/** How long the host must see no new record before a case's records are final. */
const QUIET_MS = 1000;
/** How long one command may take to answer. */
const REPLY_MS = 15_000;

/** MoveCursor is 0-origin in both clients; (r,1) is each detectable field's designator. */
const CASES = [
  { name: 'select (space designator)', steps: ['MoveCursor(2,1)', 'CursorSelect()'] },
  { name: 'enter (& designator)', steps: ['MoveCursor(3,1)', 'CursorSelect()'] },
  {
    name: 'toggle (? designator), then Enter',
    steps: ['MoveCursor(4,1)', 'CursorSelect()', 'Enter()'],
  },
  // The GUI's light pen selects where the mouse is and leaves the cursor at the IC (6,1) = 481,
  // so its toggle-then-Enter AID carries 481, not 321. Moving back to the IC reproduces that.
  {
    name: 'toggle (? designator), cursor back at the IC, then Enter',
    steps: ['MoveCursor(4,1)', 'CursorSelect()', 'MoveCursor(6,1)', 'Enter()'],
  },
];

const CLIENTS = [
  // -model 3278-2: the same terminal type our CLI defaults to (IBM-3278-2-E), so nothing but the
  // light pen differs between the two runs. The fake host ignores the type either way.
  { name: 's3270', cmd: S3270, args: ['-model', '3278-2'], wait: (c, s) => `Wait(${s},${c})` },
  // -insecure: our CLI defaults to TLS, and the fake host speaks plaintext, as s3270 does.
  {
    name: 'ours', cmd: process.execPath, args: [CLI, '-insecure'], wait: (c, s) => `Wait(${c},${s})`,
  },
];

const hex = (b) => b.toString('hex').replace(/(..)/g, '$1 ').trim();

/** Sends `line` and resolves with the reply once its terminating `ok` or `error` line arrives. */
async function command(p, line) {
  const from = p.stdout.length;
  p.child.stdin.write(`${line}\n`);
  const deadline = Date.now() + REPLY_MS;
  for (;;) {
    const lines = p.stdout.slice(from).split('\n');
    const end = lines.findIndex((l) => l === 'ok' || l === 'error');
    if (end >= 0) {
      const said = lines.slice(0, end).join(' | ');
      if (lines[end] === 'error') throw new Error(`${line}: error: ${said}`);
      return lines.slice(0, end);
    }
    if (p.exited) throw new Error(`${line}: client exited; stderr ${JSON.stringify(p.stderr)}`);
    if (Date.now() > deadline) throw new Error(`${line}: no reply in ${REPLY_MS} ms`);
    await sleep(20);
  }
}

/** One client through one case: the host's inbound records, as hex strings. */
async function drive(client, steps) {
  const host = await startHost({ screen: LIGHTPEN_SCREEN });
  const p = launch(client.cmd, client.args, process.env);
  try {
    await command(p, `Connect(127.0.0.1:${host.port})`);
    await command(p, client.wait('3270Mode', 10));
    await command(p, client.wait('InputField', 10));
    // The LAST step sends the AID and is written without waiting for its reply: s3270 holds an
    // AID action's `ok` until the host unlocks the keyboard, and this host never answers.
    for (const s of steps.slice(0, -1)) await command(p, s);
    p.child.stdin.write(`${steps.at(-1)}\n`);
    // Done when no record has arrived for QUIET_MS (after at least one, or after 5 s with none).
    let n = -1, since = Date.now();
    const start = Date.now();
    for (;;) {
      const now = host.records().length;
      if (now !== n) { n = now; since = Date.now(); }
      if (Date.now() - since >= QUIET_MS && (n > 0 || Date.now() - start > 5000)) break;
      await sleep(50);
    }
    await command(p, 'Quit()').catch(() => {});   // Quit may close stdout before its `ok`
    return host.records().map(hex);
  } finally {
    killTree(p.child);
    await host.close();
  }
}

async function main() {
  if (!existsSync(S3270)) {
    console.error(`s3270 not found at ${S3270} (set S3270)`);
    process.exit(2);
  }
  if (!existsSync(CLI)) {
    console.error(`${CLI} missing: run npm run build`);
    process.exit(1);
  }
  let bad = 0;
  for (const c of CASES) {
    const got = {};
    for (const client of CLIENTS) {
      try {
        got[client.name] = await drive(client, c.steps);
      } catch (e) {
        got[client.name] = [`FAILED: ${e.message}`];
      }
    }
    const [a, b] = CLIENTS.map((cl) => got[cl.name]);
    const failed = a.some((r) => r.startsWith('FAILED'));
    const same = a.length > 0 && !failed && JSON.stringify(a) === JSON.stringify(b);
    if (!same) bad++;
    console.log(`${same ? 'SAME     ' : 'DIFFERENT'} ${c.name}: ${c.steps.join(' ')}`);
    for (const cl of CLIENTS) {
      const recs = got[cl.name];
      console.log(`  ${cl.name.padEnd(5)} ${recs.length} record(s)`);
      for (const r of recs) console.log(`    ${r}`);
    }
  }
  process.exit(bad > 0 ? 1 : 0);
}

await main();
