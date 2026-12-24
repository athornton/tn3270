#!/usr/bin/env node
/**
 * The paste rules (15d piece C1), ours against x3270's own code. Run by hand after
 * `npm run build`: s3270 and b3270 are not on CI. `S3270=` and `B3270=` override the binaries.
 *
 * Each case starts a `startHost({ screen: PASTE_SCREEN })` fake host per client -- the layout of
 * `formScreen` in packages/frontend/test/paste.test.ts -- moves the cursor, runs
 * `PasteString(hex)`, reads the whole screen with `Ascii()`, and sends `Enter()`, so the host's
 * inbound record carries the cursor and every modified field. The SCREEN TEXT (which shows what
 * overlay left alone on protected cells, which no record carries) and EVERY RECORD are compared
 * with the reference client's. Driven a command at a time, as `lightpen-s3270.mjs` is.
 *
 * ## WHICH MODES x3270'S OWN CLIENTS CAN EXPRESS (read in suite3270-4.5, not assumed)
 *
 * Neither paste toggle is registered in s3270 -- `s3270_register` registers MONOCASE only
 * (Common/s3270.c:333-335), and no Common module registers either -- so `-set marginedPaste` and
 * `-clear overlayPaste` are refused there ("Unknown resource name", Common/glue.c:1144-1149 skips
 * unsupported toggles), and `glue.c:482` turns overlayPaste ON for every client. s3270 is
 * therefore always overlay on; marginedPaste is moot then, since overlay implies it
 * (`MarginedPaste()`, Common/kybd.c:80).
 *
 * b3270 registers OVERLAY_PASTE (Common/b3270/b3270.c:149), so `b3270 -clear overlayPaste` is the
 * reference for both modes off. MARGINED_PASTE is registered only by x3270 and wc3270
 * (x3270/screen.c:7120, wc3270/screen.c:3782), neither built here, so margined-without-overlay
 * (paste.test.ts cases 9 and 10, and the remargin that loops forever in x3270) has NO reference
 * here and is not run.
 *
 * So each case has a mode: `overlay` runs s3270 against ours twice, with no flag and with
 * `-marginedpaste` (both must equal s3270, since overlay implies margined); `plain` runs
 * `b3270 -clear overlayPaste` against ours `-nooverlaypaste`.
 *
 * Exit 0 when every case is SAME, 1 on any DIFFERENT (or a client failure), 2 when a reference
 * binary is missing.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTE_SCREEN, killTree, launch, sleep, startHost } from './smoke-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OBJ = join(process.env.HOME, 'src/suite3270-4.5/obj/x86_64-conda-linux-gnu');
const S3270 = process.env.S3270 ?? join(OBJ, 's3270/s3270');
const B3270 = process.env.B3270 ?? join(OBJ, 'b3270/b3270');
const CLI = join(ROOT, 'packages/cli/dist/main.js');

/** How long the host must see no new record before a case's records are final. */
const QUIET_MS = 1000;
/** How long one command may take to answer. */
const REPLY_MS = 15_000;

const hexOf = (s) => Buffer.from(s, 'utf8').toString('hex');
const hex = (b) => b.toString('hex').replace(/(..)/g, '$1 ').trim();

/**
 * The core keyboard's two DOCUMENTED differences from x3270's `key_Character`, which no paste rule
 * causes and no paste fix can remove. A case that meets one prints KNOWN while it still differs,
 * and counts as a failure the moment it stops differing (NOW SAME), so the note cannot outlive
 * the difference.
 */
const AUTO_SKIP = 'core auto-skip: x3270 steps off a full field\'s end onto the next cell (kybd.c:1436-1442), '
  + 'here protected (3,32), and the next character raises X Protected; core Tabs to the next input '
  + 'field instead (packages/core/src/keyboard.ts advanceAfterType says so)';
const BLANK_FILL = 'blank fill: x3270 turns the NULs before a typed character into spaces (kybd.c:1393-1426, '
  + 'BLANK_FILL on by default: Common/glue.c:481, x3270/resources.c:383-384); core does not model it';

/**
 * `at` is 0-origin (row, col), as MoveCursor takes it in every client and as paste.test.ts's `rc`
 * is. The numbers are paste.test.ts's cases; the rest are its unnumbered tests on this screen.
 * Every typed run starts at a field's first cell, so blank fill has no NULs to fill, except
 * where a case is about it.
 */
const CASES = [
  { name: 'case 1: a region pasted back over its labels', at: [3, 1], text: 'NAME ===> ABC\nADDR ===> DEF', modes: ['overlay'] },
  { name: 'case 2: the same paste, refused at the protected label', at: [3, 1], text: 'NAME ===> ABC\nADDR ===> DEF', modes: ['plain'] },
  { name: 'case 3: a full field, then the overflow', at: [3, 11], text: 'ABCDEFGHIJKLMNOPQRSTUVWXY', modes: ['overlay', 'plain'], known: { plain: AUTO_SKIP } },
  { name: 'case 4: \\n to the next row, then the margin', at: [3, 11], text: 'AB\nCD', modes: ['overlay', 'plain'] },
  { name: 'case 5: -nomargin', at: [3, 11], text: 'AB\nCD', nomargin: true, modes: ['overlay'] },
  { name: 'case 6: a trailing \\n', at: [3, 11], text: 'ABC\n', modes: ['overlay', 'plain'] },
  { name: 'case 7: \\n on the last row', at: [23, 1], text: 'X\nY', modes: ['overlay', 'plain'] },
  { name: 'case 8: \\n right after a wrap', at: [3, 11], text: `${'A'.repeat(69)}\nZ`, modes: ['overlay', 'plain'], known: { plain: AUTO_SKIP } },
  { name: 'case 12: \\f on a protected cell, from (3,30)', at: [3, 30], text: 'AB\f', modes: ['overlay', 'plain'], known: { overlay: BLANK_FILL, plain: AUTO_SKIP } },
  { name: 'case 12 from the field\'s first cell: \\f on a protected cell', at: [3, 11], text: 'ABCDEFGHIJKLMNOPQRSTU\f', modes: ['overlay'] },
  { name: 'final remargin after a wrapping last character', at: [3, 11], text: 'A'.repeat(69), modes: ['overlay'] },
  { name: 'a blank line', at: [3, 11], text: 'A\n\nB', modes: ['overlay', 'plain'] },
  { name: 'control characters dropped', at: [3, 11], text: 'A\u0001\u000b\u001bB', modes: ['overlay', 'plain'] },
  { name: 'control characters on a protected cell', at: [3, 5], text: '\u0007\u0007', modes: ['overlay'] },
  { name: '\\b and \\t', at: [3, 11], text: 'AB\bC\tD', modes: ['overlay', 'plain'] },
  { name: 'CRLF line ends', at: [3, 11], text: 'AB\r\nCD', modes: ['overlay', 'plain'] },
  { name: 'last row, only line ends left', at: [23, 1], text: 'X\n\r\n', modes: ['overlay'] },
  { name: 'last row, a printable after the line ends', at: [23, 1], text: 'X\n\nY', modes: ['overlay'] },
  // packages/gui/scripts/paste.mjs's records: main.ts's MIDDLE_PRIMARY and MIDDLE_CLIPBOARD, the
  // texts its TN3270_GUI_MIDDLE seam seeds, pasted at PASTE_SCREEN's IC with and without -nomargin.
  { name: 'gui harness: PRIMARY\'s seed at the IC', at: [3, 11], text: 'PRIMARY\nSELECTION', modes: ['overlay'] },
  { name: 'gui harness: PRIMARY\'s seed at the IC, -nomargin', at: [3, 11], text: 'PRIMARY\nSELECTION', nomargin: true, modes: ['overlay'] },
  { name: 'gui harness: CLIPBOARD\'s seed at the IC', at: [3, 11], text: 'CLIPBOARD\nTEXT', modes: ['overlay'] },
  { name: 'gui harness: CLIPBOARD\'s seed at the IC, -nomargin', at: [3, 11], text: 'CLIPBOARD\nTEXT', nomargin: true, modes: ['overlay'] },
];

/** s3270's line protocol, which our CLI speaks too: data lines, a status line, `ok`/`error`. */
function lineClient(name, cmd, args, wait) {
  return {
    name,
    start: () => launch(cmd, args, process.env),
    wait,
    /** Sends `line`; resolves with its `data:` lines once its `ok` or `error` arrives. */
    async command(p, line) {
      const from = p.stdout.length;
      p.child.stdin.write(`${line}\n`);
      const deadline = Date.now() + REPLY_MS;
      for (;;) {
        const lines = p.stdout.slice(from).split('\n');
        const end = lines.findIndex((l) => l === 'ok' || l === 'error');
        if (end >= 0) {
          const data = lines.slice(0, end).filter((l) => l.startsWith('data: ')).map((l) => l.slice(6));
          if (lines[end] === 'error') throw new Error(`${line}: error: ${data.join(' | ')}`);
          return data;
        }
        if (p.exited) throw new Error(`${line}: client exited; stderr ${JSON.stringify(p.stderr)}`);
        if (Date.now() > deadline) throw new Error(`${line}: no reply in ${REPLY_MS} ms`);
        await sleep(20);
      }
    },
    send: (p, line) => p.child.stdin.write(`${line}\n`),
  };
}

/**
 * b3270's JSON protocol (Common/b3270/b3270.c): one `{"run":{"actions":...,"r-tag":...}}` per
 * line in; out, one JSON object per line, the answer being the `run-result` with our r-tag, whose
 * `text` is what s3270 would print as `data:` lines.
 */
function jsonClient(name, cmd, args) {
  let tag = 0;
  const run = (p, line) => {
    const t = `t${++tag}`;
    p.child.stdin.write(`${JSON.stringify({ run: { actions: line, 'r-tag': t } })}\n`);
    return t;
  };
  return {
    name,
    start: () => launch(cmd, args, process.env),
    wait: (c, s) => `Wait(${s},${c})`,
    async command(p, line) {
      const t = run(p, line);
      const deadline = Date.now() + REPLY_MS;
      for (;;) {
        for (const l of p.stdout.split('\n')) {
          if (!l.includes(`"r-tag":"${t}"`)) continue;
          const r = JSON.parse(l)['run-result'];
          if (!r.success) throw new Error(`${line}: error: ${(r.text ?? []).join(' | ')}`);
          return r.text ?? [];
        }
        if (p.exited) throw new Error(`${line}: client exited; stderr ${JSON.stringify(p.stderr)}`);
        if (Date.now() > deadline) throw new Error(`${line}: no reply in ${REPLY_MS} ms`);
        await sleep(20);
      }
    },
    send: (p, line) => { run(p, line); },
  };
}

// -model 3278-2: the terminal our CLI defaults to (IBM-3278-2-E). -insecure: our CLI defaults to
// TLS and the fake host speaks plaintext. Wait's argument order differs: s3270 and b3270
// `Wait(timeout,cond)` (Common/task.c:294-312), ours `Wait(cond,timeout)`.
const S3270_CLIENT = lineClient('s3270', S3270, ['-model', '3278-2'], (c, s) => `Wait(${s},${c})`);
const B3270_CLIENT = jsonClient('b3270 -clear overlayPaste', B3270, ['-json', '-model', '3278-2', '-clear', 'overlayPaste']);
const ours = (flags) => lineClient(['ours', ...flags].join(' '), process.execPath, [CLI, '-insecure', ...flags], (c, s) => `Wait(${c},${s})`);

/** The reference first, then ours in every flag set that means the same mode. */
const MODES = {
  overlay: [S3270_CLIENT, ours([]), ours(['-marginedpaste'])],
  plain: [B3270_CLIENT, ours(['-nooverlaypaste'])],
};

/** One client through one case: the screen text after the paste, and the host's records. */
async function drive(client, steps) {
  const host = await startHost({ screen: PASTE_SCREEN });
  const p = client.start();
  try {
    await client.command(p, `Connect(127.0.0.1:${host.port})`);
    await client.command(p, client.wait('3270Mode', 10));
    await client.command(p, client.wait('InputField', 10));
    let screen = [];
    let paste;
    for (const s of steps.slice(0, -1)) {
      if (s.startsWith('PasteString(')) {
        // A paste that induces an operator error FAILS in x3270 (Common/stringscript.c:166-170),
        // and what follows still runs: the outcome is part of what is compared, not a crash.
        paste = await client.command(p, s).then(
          (data) => ({ ok: true, said: data.join(' | ') }),
          (e) => ({ ok: false, said: e.message.replace(/^.*?: error: /, '') }));
      } else if (s === 'Ascii()') {
        screen = await client.command(p, s);
      } else {
        await client.command(p, s);
      }
    }
    // The AID is sent without waiting: an AID action's answer waits for an unlock this host never
    // sends (see lightpen-s3270.mjs).
    client.send(p, steps.at(-1));
    let n = -1, since = Date.now();
    const start = Date.now();
    for (;;) {
      const now = host.records().length;
      if (now !== n) { n = now; since = Date.now(); }
      if (Date.now() - since >= QUIET_MS && (n > 0 || Date.now() - start > 5000)) break;
      await sleep(50);
    }
    return { screen, paste, records: host.records().map(hex) };
  } finally {
    killTree(p.child);
    await host.close();
  }
}

/** The rows that differ between two screens, for a DIFFERENT's report. */
function screenDiff(a, b) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) out.push(`row ${i}: ${JSON.stringify(a[i])} vs ${JSON.stringify(b[i])}`);
  }
  return out;
}

async function main() {
  for (const [bin, env] of [[S3270, 'S3270'], [B3270, 'B3270']]) {
    if (!existsSync(bin)) {
      console.error(`${bin} not found (set ${env})`);
      process.exit(2);
    }
  }
  if (!existsSync(CLI)) {
    console.error(`${CLI} missing: run npm run build`);
    process.exit(1);
  }
  let bad = 0;
  for (const c of CASES) {
    const paste = `PasteString(${c.nomargin ? '-nomargin,' : ''}${hexOf(c.text)})`;
    const steps = [`MoveCursor(${c.at[0]},${c.at[1]})`, paste, 'Ascii()', 'Enter()'];
    for (const mode of c.modes) {
      const [ref, ...mine] = MODES[mode];
      const got = new Map();
      for (const client of [ref, ...mine]) {
        try {
          got.set(client, await drive(client, steps));
        } catch (e) {
          got.set(client, { failed: e.message });
        }
      }
      const want = got.get(ref);
      for (const client of mine) {
        const r = got.get(client);
        const failed = want.failed ?? r.failed;
        // 24 rows read back: the screen comparison cannot pass vacuously. Zero records is a real
        // answer (an Enter refused by a locked keyboard), so the records only have to match.
        const same = failed === undefined && want.screen.length === 24
          && JSON.stringify(want.records) === JSON.stringify(r.records)
          && JSON.stringify(want.screen) === JSON.stringify(r.screen)
          && want.paste.ok === r.paste.ok;
        const known = c.known?.[mode];
        // A known difference that has gone away is a finding too: its note must go.
        if (same === (known !== undefined)) bad++;
        const verdict = known === undefined ? (same ? 'SAME     ' : 'DIFFERENT') : (same ? 'NOW SAME ' : 'KNOWN    ');
        console.log(`${verdict} [${mode}] ${c.name}: ${client.name} vs ${ref.name}: ${steps.join(' ')}`);
        if (known !== undefined) console.log(`  known: ${known}`);
        if (failed !== undefined) {
          console.log(`  FAILED: ${want.failed !== undefined ? ref.name : client.name}: ${failed}`);
          continue;
        }
        for (const [who, rec] of [[ref.name, want], [client.name, r]]) {
          console.log(`  ${who}: PasteString ${rec.paste.ok ? 'ok' : 'error'}${rec.paste.said ? `: ${rec.paste.said}` : ''}`);
        }
        for (const d of screenDiff(want.screen, r.screen)) console.log(`  screen ${d}`);
        for (const [who, rec] of [[ref.name, want], [client.name, r]]) {
          console.log(`  ${who}: ${rec.records.length} record(s)`);
          for (const x of rec.records) console.log(`    ${x}`);
        }
      }
    }
  }
  process.exit(bad > 0 ? 1 : 0);
}

await main();
