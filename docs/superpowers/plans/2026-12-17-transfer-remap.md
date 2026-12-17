# 15c part 4: the ascii transfer remap — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **THE SOURCE BEATS THIS TEXT.** Every code block below is a draft written against `main` at
> `c502cfb`. Before you write a line, read the file you are changing and the x3270 lines cited.
> If they disagree with this plan, follow them and report the disagreement.

**Goal:** An ascii `IND$FILE` transfer translates through the session's code page as x3270's does
(`Remap=yes`, the default). `Remap=no` gives today's raw bytes.

**Architecture:** IND$FILE's two fixed tables (x3270 `Common/ft.c:76-110`) go into core, beside the
code pages. A new pure module, `frontend/src/remap.ts`, wraps `TransferFiles` the way `lineEnds.ts`
already does. It is applied at the same two points (`startTransfer` and the CLI's
`Runner.transfer`), so both engines and all four front ends get it. The engines keep moving raw
bytes. The parser gains `Remap=yes|no`. The shared form model gains a `remap` field of a new
`toggle` kind, drawn as a checkbox in the GUI and the browser and as `yes`/`no` in the TUI.

**Tech Stack:** TypeScript (ESM, `exactOptionalPropertyTypes`), vitest, npm workspaces, Electron
under Xvfb for the GUI harness, Chromium over CDP for the browser harness.

**Spec:** `docs/superpowers/specs/2026-12-04-code-pages-design.md`, section 4, *Testing* (Remap),
*Live* check 2 (its last two steps), and *Build order* part 4.

**Branch:** `transfer-remap`, from `main` (`git switch -c transfer-remap main`). Main must be
`c502cfb` or later, with part 3 merged.

---

## Measured before planning (2026-12-17, on `c502cfb`)

- **Baseline:** build and typecheck clean. 5056 passed and 1 skipped (5057 tests, 192 files).
- **Adding a field to `TRANSFER_FIELDS`** (`remap`, label `Remap characters`, applicable on ascii
  only) broke exactly one test, `transferForm.test.ts` "lists the ten fields in tab order". The
  TUI's widths are all computed, so a 16-character label moved nothing else.
- **A prototype remap wired at both points, on for every ascii transfer:** 0 failures. When the
  prototype was made to throw, **5 tests** failed:
  - 3 in `tui/test/transferRun.test.ts`, *ascii line ends, end to end through startTransfer*;
  - 2 in `cli/test/runner.test.ts`, *ascii line ends (x3270 cr_flag), through Runner.transfer*.

  So those 5 are the only tests that reach the wiring, and their bytes (A, B, CR, LF, SUB) remap
  to themselves. The new end-to-end tests are modelled on them.
- **The tables (`i_asc2ft`, then `i_ft2asc`):** `i_ft2asc[i_asc2ft[c]] === c` holds for every
  byte except **0x8E**, which goes to EBCDIC 0x0A and comes back as 0x0A (LF). CR, LF and SUB
  round-trip. The spec's "every control byte" test is therefore wrong as written. Task 2 pins CR,
  LF and SUB, and pins 0x8E as the one exception.
- **Our tables have no undefined entries in 0x41–0xFE.** The part 1 generator turned x3270's
  zeros into U+0020 (`gen-codepages.mjs:10`). That matches x3270's receive-side
  `EUO_BLANK_UNDEF`: `ebcdic_to_multibyte` writes a space for an undefined character
  (`unicode.c:1113-1116`, `:999-1003`). No control code point appears in 0x41–0xFE on any page.
  Every page's 0x00–0x3F matches cp037's, and every page's 0xFF is U+009F.
- **Expected live bytes, from our tables:**
  - `ÄÖÜß[]{}` under cp273 (and cp1141) is `4a e0 5a a1 63 fc 43 dc`;
  - `€` is unmappable in cp273 and is 0x9F in cp1141;
  - `?` is 0x6F in both.

## x3270 behaviour, from the source, and where this plan departs from the spec

Each rule below was read from suite3270 4.5 (`~/src/suite3270-4.5`), not taken from the spec.

**Receive** (`ft_dft.c:353-372`, `ft_cut.c:238-259`). For each host byte `c`:

1. `c < 0x20`, or `0x80 ≤ c ≤ 0x9E`: code point `c`.
2. `c = 0xFF`: U+009F.
3. Otherwise `e = i_asc2ft[c]`, then `ebcdic_base_to_unicode(e)` (`unicode.c:525-563`):
   - `e = 0x40` is a space;
   - any other `e < 0x41` is 0, which `EUO_BLANK_UNDEF` writes as a space. **Only `c = 0x7F`
     (DEL, `e = 0x07`) reaches this case.** The spec missed it, and our `toUnicode(0x07)` would
     give U+007F instead;
   - otherwise the page's character.

**Send** (`ft_dft.c:471-560`, `ft_cut.c:340-380`). For each code point `u`:

1. `u < 0x20` or `0x80 ≤ u < 0x9F`: `e = i_asc2ft[u]`.
2. `u = 0x9F`: `e = 0xFF`.
3. Otherwise `e = unicode_to_ebcdic(u)` (`unicode.c:570-594`): a space is 0x40, and anything else
   is searched for in 0x41–0xFE only, or 0 if not found. **So U+007F is sent as `?`**, where our
   `fromUnicode` would find byte 0x07. The spec missed this as well.
4. `e = 0` is sent as ASCII `?`; otherwise `i_ft2asc[e]` is sent.

**Where we depart from x3270, deliberately (each is pinned by a test):**

- **NUL.** x3270's DFT send uses `e = 0` both for "unencodable" and for NUL, so a NUL goes out as
  `?` (`ft_dft.c:551`). Its CUT send handles NUL separately and sends a NUL (`ft_cut.c:320-334`).
  The two engines disagree, and our remap sits above both. **We send NUL as NUL**, the CUT
  behaviour and the evident intent of "controls map directly".
- **Invalid UTF-8.** x3270 replaces the bytes gathered so far with `?` and discards the byte that
  revealed the error (`ft_dft.c:483-489`). So `C3 41` sends `?` and loses the `A`; `C3 0A` loses
  the LF and still expands it to CRLF. **We use WHATWG decoding** (`TextDecoder`, not fatal):
  each maximal invalid subpart becomes U+FFFD, which is unencodable and so goes out as `?`, and
  the byte after it survives. A truncated sequence at end of file is likewise sent as `?`, where
  x3270 drops it silently.
- **No NFC.** `CodePage.encode` normalises to NFC (it exists for keyboard input). The remap goes
  code point by code point through `fromUnicode`, as x3270 does, so a decomposed `é` in a file
  is sent as `e` followed by `?`.
- **The BOM is kept.** `TextDecoder` strips a leading BOM by default. x3270 does not, and
  U+FEFF is unencodable, so `ignoreBOM: true` makes it a `?`, as in x3270.
- **The spec's "UTF-8 decoded across chunk boundaries" does not arise.** Both engines take the
  whole source file up front (`transferRun.ts`, `runner.ts`: "TAKES THE BYTES UP FRONT SO IT CAN
  ANSWER A RETRANSMIT"). So `remapToHost` decodes the whole file in one pass, and a receive's
  per-byte mapping keeps no state across frames.

**`Remap` in binary mode.** x3270 refuses an explicit `Remap` in binary mode, **even
`Remap=no`**: "'Remap' is only for ASCII transfers" (`ft.c:1022-1023`). So do we. This is
stricter than our `Cr` rule, which exempts `auto`.

**Layer order with line ends.** The remap wraps outside the line-end wrapper. On a send, x3270
expands a raw local `\n` before remapping (`ft_dft.c:505-520`), which is
`remapToHost(toHost(raw))`. That order matters in exactly one case: a local U+008E remaps to a
bare 0x0A, and x3270 sends it with no CR before it. On a receive, x3270 strips CR and SUB from
host bytes before remapping. The outer remap strips them after, from the UTF-8 instead. The two
are equivalent, because only host bytes 0x0D and 0x1A produce those bytes (no page has a control
code point in 0x41–0xFE, measured above). Task 4 pins the U+008E case end to end.

**The toggle resets when Mode changes.** x3270's dialog sets `remap_flag = ascii_flag` on every
ascii/binary toggle (`x3270/ft_gui.c:974`). Our model gets the same behaviour from its existing
`clearInapplicable`, because `remap`'s "on" value is `''` (Task 5).

**Hidden, not disabled, in binary mode.** The spec says the checkbox is "enabled only for
ascii". Every front end's form already hides inapplicable fields rather than disabling them
(`applicable`, `transferForm.ts`), and `Cr` is hidden the same way. So `remap` is hidden in binary
mode, for consistency.

**The label.** The spec says **Remap characters**, and that is what we use. x3270's label is
"Remap ASCII characters" (`x3270/fb-x3270:925`).

## File structure

| file | change | responsibility |
|---|---|---|
| `packages/core/tools/x3270/ft.c` | create (vendored, unmodified) | the tables' source |
| `packages/core/tools/x3270/README.md` | modify | the vendored-file table gets a row |
| `packages/core/src/ft/indfileTables.ts` | create | `I_ASC2FT`, `I_FT2ASC` |
| `packages/core/src/index.ts` | modify | export them |
| `packages/core/LICENSE` | modify | ft.c's notice |
| `packages/core/test/indfileTables.test.ts` | create | tables vs vendored ft.c |
| `packages/frontend/src/remap.ts` | create | `remapFromHost`, `remapToHost`, `withRemap` |
| `packages/frontend/src/index.ts` | modify | export remap |
| `packages/frontend/test/remap.test.ts` | create | unit tests |
| `packages/frontend/src/transfer.ts` | modify | `remap` on `TransferRequest`; `Remap=` keyword |
| `packages/frontend/test/transfer.test.ts` | modify | keyword tests |
| `packages/frontend/src/transferRun.ts` | modify | wrap `withRemap` |
| `packages/cli/src/runner.ts` | modify | wrap `withRemap` |
| `packages/tui/test/transferRun.test.ts`, `packages/cli/test/runner.test.ts` | modify | end-to-end tests |
| `packages/frontend/src/transferForm.ts` | modify | `toggle` kind, `remap` field |
| `packages/frontend/test/transferForm.test.ts` | modify | model tests |
| `packages/canvas/src/transferUi.ts` | modify | `UiField.kind` gains `toggle` |
| `packages/gui/src/transferBoot.ts`, `packages/web/src/transferBoot.ts` | modify | checkbox |
| `packages/tui/src/transferOverlay.ts`, `packages/tui/src/app.ts` | modify | draw and key-guard the toggle |
| `packages/core/src/ft/cut.ts`, `packages/frontend/src/lineEnds.ts` | modify | comments |
| README, web README, `changelog.d`, parity checklist, HANDOFF, live-testing | modify | docs |

---

### Task 1: IND$FILE's tables in core, checked against the vendored source

**Files:**
- Create: `packages/core/tools/x3270/ft.c` (copy of `~/src/suite3270-4.5/Common/ft.c`, SHA-256
  `51129a2e57988f7958492a7a2d5dd1c1e60e00f302415b7d773c03cd4169b102`)
- Create: `packages/core/src/ft/indfileTables.ts`
- Create: `packages/core/test/indfileTables.test.ts`
- Modify: `packages/core/tools/x3270/README.md`, `packages/core/src/index.ts`, `packages/core/LICENSE`

- [ ] **Step 1: Vendor ft.c, unmodified, and check its hash**

```bash
cp ~/src/suite3270-4.5/Common/ft.c packages/core/tools/x3270/ft.c
sha256sum packages/core/tools/x3270/ft.c
```
Expected: `51129a2e57988f7958492a7a2d5dd1c1e60e00f302415b7d773c03cd4169b102`. Confirm that
`packages/core/package.json` `files` is still `["dist", "README.md"]`, so `tools/` does not ship.

- [ ] **Step 2: Write the failing test**

`packages/core/test/indfileTables.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { I_ASC2FT, I_FT2ASC } from '../src/ft/indfileTables.js';

const core = join(dirname(fileURLToPath(import.meta.url)), '..');
const ftC = readFileSync(join(core, 'tools/x3270/ft.c'), 'utf8');

/** One of ft.c's `unsigned char NAME[256] = { ... };` tables, parsed. */
function table(name: string): number[] {
  const m = new RegExp(`unsigned char ${name}\\[256\\] = \\{([^}]*)\\};`).exec(ftC);
  if (m === null) throw new Error(`ft.c: no table ${name}`);
  return [...m[1]!.matchAll(/0x([0-9a-fA-F]{2})/g)].map((x) => parseInt(x[1]!, 16));
}

describe("IND$FILE's fixed tables (x3270 Common/ft.c:76-110)", () => {
  it('match the vendored source entry for entry', () => {
    expect(table('i_asc2ft')).toHaveLength(256);
    expect(table('i_ft2asc')).toHaveLength(256);
    expect([...I_ASC2FT]).toEqual(table('i_asc2ft'));
    expect([...I_FT2ASC]).toEqual(table('i_ft2asc'));
  });

  it('round-trip every byte but 0x8E, which IND$FILE folds onto LF', () => {
    const misses = [];
    for (let c = 0; c < 256; c++) if (I_FT2ASC[I_ASC2FT[c]!] !== c) misses.push(c);
    expect(misses).toEqual([0x8e]);
    expect(I_ASC2FT[0x8e]).toBe(0x0a);
    expect(I_FT2ASC[0x0a]).toBe(0x0a);
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx vitest run packages/core/test/indfileTables.test.ts`
Expected: FAIL, because `../src/ft/indfileTables.js` cannot be resolved.

- [ ] **Step 4: Write the tables**

Generate the body from the vendored file rather than retyping 512 numbers:

```bash
node -e '
const s = require("fs").readFileSync("packages/core/tools/x3270/ft.c", "utf8");
for (const [ts, c] of [["I_ASC2FT", "i_asc2ft"], ["I_FT2ASC", "i_ft2asc"]]) {
  const body = new RegExp(`unsigned char ${c}\\[256\\] = \\{([^}]*)\\};`).exec(s)[1];
  const v = [...body.matchAll(/0x([0-9a-f]{2})/g)].map((m) => "0x" + m[1]);
  const rows = []; for (let i = 0; i < 256; i += 16) rows.push("  " + v.slice(i, i + 16).join(", ") + ",");
  console.log(`export const ${ts}: readonly number[] = [\n${rows.join("\n")}\n];\n`);
}' > /tmp/indfile-body.ts
```

Then write `packages/core/src/ft/indfileTables.ts` as the header below followed by the contents
of `/tmp/indfile-body.ts`:

```ts
/**
 * IND$FILE's fixed "ASCII" <-> EBCDIC tables, as x3270 derived them empirically.
 *
 * Copied from x3270's `Common/ft.c:76-110` (vendored unmodified as `tools/x3270/ft.c`;
 * `indfileTables.test.ts` checks every entry against it). BSD-3-clause, Paul Mattes and Dick
 * Altenbern; the notice is in this package's LICENSE.
 *
 * In ascii mode the HOST converts between EBCDIC and ASCII with its own fixed table. The remap
 * (`frontend/src/remap.ts`) inverts that table and applies the session's code page instead:
 * `I_ASC2FT[c]` is the EBCDIC byte the host meant by ASCII byte `c`, and `I_FT2ASC[e]` is the
 * ASCII byte to send so that the host stores EBCDIC `e`.
 *
 * NOT A BIJECTION: 0x8E and 0x0A both map to EBCDIC 0x0A, which maps back to 0x0A.
 */
```

Add to `packages/core/src/index.ts`, next to the other `ft/` exports:

```ts
export * from './ft/indfileTables.js';
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run packages/core/test/indfileTables.test.ts`
Expected: 2 passed.

- [ ] **Step 6: Licence and vendoring notes**

- In `packages/core/tools/x3270/README.md`:
  - add a table row `` `ft.c` | `Common/ft.c` | `51129a2e…b102` `` (the full hash);
  - add `src/ft/indfileTables.ts` to the sentence naming what is derived from the vendored files;
  - extend "replace both files" to all three.
- In `packages/core/LICENSE`:
  - extend the derived-files paragraph to name `src/ft/indfileTables.ts` (from ft.c);
  - append ft.c's notice, copied from the head of `tools/x3270/ft.c`. **It has two copyright
    lines** (`Copyright (c) 1996-2025 Paul Mattes.` and `Copyright (c) 1995, Dick Altenbern.`), so
    copy its own text rather than reusing unicode.c's.

Core's `license` field (`MIT AND BSD-3-Clause`) already covers this, and frontend's stays `MIT`,
because frontend ships no x3270-derived code: it imports the tables from core.

- [ ] **Step 7: Build, typecheck, commit**

```bash
npm run build && npm run typecheck
git add packages/core/tools/x3270/ft.c packages/core/tools/x3270/README.md packages/core/src/ft/indfileTables.ts packages/core/src/index.ts packages/core/LICENSE packages/core/test/indfileTables.test.ts
git commit -m "core: IND\$FILE's fixed ascii/EBCDIC tables, vendored from x3270's ft.c and checked against it"
```

---

### Task 2: The remap module

**Files:**
- Create: `packages/frontend/src/remap.ts`
- Create: `packages/frontend/test/remap.test.ts`
- Modify: `packages/frontend/src/index.ts`

- [ ] **Step 1: Write the failing tests**

`packages/frontend/test/remap.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { CODE_PAGES, I_FT2ASC, type CodePage } from '@tn3270/core';
import { remapFromHost, remapToHost, withRemap, type TransferFiles } from '../src/index.js';

const page = (name: string): CodePage => CODE_PAGES.get(name)!;
const cp037 = page('cp037');
const cp273 = page('cp273');
const bracket = page('bracket');
const b = (...xs: number[]) => Uint8Array.from(xs);
const utf8 = (s: string) => new TextEncoder().encode(s);
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
/** The host-ASCII byte IND$FILE uses for EBCDIC `e`. */
const asc = (e: number) => I_FT2ASC[e]!;

describe('remapFromHost: a receive (ft_dft.c:353-372, ft_cut.c:238-259)', () => {
  it("decodes each byte through the host's table and then the session's page", () => {
    // cp273's bytes for ÄÖÜß[]{}, as the host's fixed table turns them into "ASCII".
    const host = b(...[0x4a, 0xe0, 0x5a, 0xa1, 0x63, 0xfc, 0x43, 0xdc].map(asc));
    expect(text(remapFromHost(host, cp273))).toBe('ÄÖÜß[]{}');
  });

  it("fixes the default page's brackets, which are 0xAD and 0xBD in bracket", () => {
    expect(text(remapFromHost(b(asc(0xad), asc(0xbd)), bracket))).toBe('[]');
  });

  it('passes the C0 controls and 0x80-0x9E through as code points', () => {
    expect(text(remapFromHost(b(0x00, 0x0a, 0x0d, 0x1a, 0x1f), cp037))).toBe('\u0000\n\r\u001a\u001f');
    expect(text(remapFromHost(b(0x80, 0x9e), cp037))).toBe('\u0080\u009e');
  });

  it("maps 0xFF to U+009F, and 0x9F through the page (IND$FILE's X'E1')", () => {
    expect(text(remapFromHost(b(0xff), cp037))).toBe('\u009f');
    expect(text(remapFromHost(b(0x9f), cp037))).toBe(cp037.toUnicode(0xe1));
  });

  it("writes DEL as a space: EBCDIC 0x07 is undefined to x3270's base table", () => {
    expect(text(remapFromHost(b(0x7f), cp037))).toBe(' ');
  });

  it('writes UTF-8', () => {
    expect([...remapFromHost(b(asc(0x4a)), cp273)]).toEqual([0xc3, 0x84]); // Ä
  });
});

describe('remapToHost: a send (ft_dft.c:471-560, ft_cut.c:340-380)', () => {
  it("encodes through the page and then the host's table", () => {
    expect([...remapToHost(utf8('ÄÖÜß[]{}'), cp273)])
      .toEqual([0x4a, 0xe0, 0x5a, 0xa1, 0x63, 0xfc, 0x43, 0xdc].map(asc));
  });

  it('sends a character the page cannot encode as ASCII ?, not as EBCDIC SUB', () => {
    expect([...remapToHost(utf8('€'), cp273)]).toEqual([0x3f]);
    expect([...remapToHost(utf8('€'), page('cp1141'))]).toEqual([asc(0x9f)]);
  });

  it('sends a space as 0x40 even on a page whose undefined bytes read as spaces', () => {
    expect([...remapToHost(utf8(' '), page('cp275'))]).toEqual([0x20]);
  });

  it("maps controls through IND$FILE's table, and U+009F to 0xFF", () => {
    expect([...remapToHost(utf8('\r\n\u001a'), cp037)]).toEqual([0x0d, 0x0a, 0x1a]);
    expect([...remapToHost(utf8('\u0080\u009e'), cp037)]).toEqual([0x80, 0x9e]);
    expect([...remapToHost(utf8('\u009f'), cp037)]).toEqual([0xff]);
  });

  it("folds U+008E onto LF, as IND$FILE's table does", () => {
    expect([...remapToHost(utf8('\u008e'), cp037)]).toEqual([0x0a]);
  });

  it('sends NUL as NUL (CUT\'s behaviour; x3270\'s DFT sends ?)', () => {
    expect([...remapToHost(b(0x00), cp037)]).toEqual([0x00]);
  });

  it('sends U+007F as ?, because x3270 only searches 0x41-0xFE', () => {
    expect([...remapToHost(b(0x7f), cp037)]).toEqual([0x3f]);
  });

  it('sends each invalid UTF-8 subpart as one ?, and keeps the byte after it', () => {
    expect([...remapToHost(b(0xc3, 0x41), cp037)]).toEqual([0x3f, 0x41]);
    expect([...remapToHost(b(0x80), cp037)]).toEqual([0x3f]);
    expect([...remapToHost(b(0x41, 0xe2, 0x82), cp037)]).toEqual([0x41, 0x3f]); // truncated at EOF
  });

  it('keeps a BOM, which is unencodable, so it goes as ?', () => {
    expect([...remapToHost(b(0xef, 0xbb, 0xbf, 0x41), cp037)]).toEqual([0x3f, 0x41]);
  });

  it('does not normalise: a decomposed é is e then ?', () => {
    expect([...remapToHost(utf8('é'), cp037)]).toEqual([0x65, 0x3f]);
  });

  it('sends a character outside the BMP as one ?', () => {
    expect([...remapToHost(utf8('😀'), cp037)]).toEqual([0x3f]);
  });
});

describe('both directions', () => {
  it('round-trip every printable host byte on every page whose 0x41-0xFE is one-to-one', () => {
    for (const p of CODE_PAGES.values()) {
      const seen = new Set<string>();
      let oneToOne = true;
      for (let e = 0x41; e <= 0xfe; e++) {
        const ch = p.toUnicode(e);
        if (seen.has(ch) || ch === ' ') { oneToOne = false; break; }
        seen.add(ch);
      }
      if (!oneToOne) continue;
      for (let c = 0x20; c < 0x100; c++) {
        if (c === 0x7f || (c >= 0x80 && c <= 0x9e) || c === 0x8e) continue;
        expect([...remapToHost(remapFromHost(b(c), p), p)], `${p.name} 0x${c.toString(16)}`).toEqual([c]);
      }
    }
  });
});

describe('withRemap', () => {
  it('remaps a read on the way out and a write or append on the way in', () => {
    const store = new Map<string, Uint8Array>([['/up', utf8('Ä')]]);
    const files: TransferFiles = {
      exists: (p) => store.has(p),
      read: (p) => store.get(p)!,
      write: (p, bytes) => { store.set(p, bytes); },
      append: (p, bytes) => { store.set(p, Uint8Array.from([...(store.get(p) ?? []), ...bytes])); },
    };
    const r = withRemap(files, cp273);
    expect([...r.read('/up')]).toEqual([asc(0x4a)]);
    r.write('/down', b(asc(0x4a)));
    r.append('/down', b(asc(0xe0)));
    expect(text(store.get('/down')!)).toBe('ÄÖ');
    expect(r.exists('/down')).toBe(true);
    expect(text(store.get('/up')!)).toBe('Ä'); // the source file is not rewritten
  });
});

```

Before Step 3, check the round-trip test's guards by hand: run it, and print which pages it
covered. If it skips every page, it proves nothing (it should cover at least `cp037`, `bracket`
and `cp273`). If a page fails it for a reason other than a remap bug, narrow the guard and say why
in a comment.

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npx vitest run packages/frontend/test/remap.test.ts`
Expected: FAIL, because `remapFromHost` is not exported.

- [ ] **Step 3: Write the module**

`packages/frontend/src/remap.ts`:

```ts
/**
 * The ascii transfer remap: x3270's `remap_flag`, applied at the local-file boundary.
 *
 * In ascii mode the HOST converts EBCDIC to ASCII with IND$FILE's own fixed table, which knows
 * nothing about the session's code page. x3270 inverts that table (`I_ASC2FT`/`I_FT2ASC`, core's
 * `ft/indfileTables.ts`) and applies the page instead, writing the local file as UTF-8. So does
 * this, beside `lineEnds.ts` and in the same shape: `withRemap` wraps `TransferFiles`, and
 * `startTransfer` and the CLI's `Runner.transfer` apply it, so both engines and every front end
 * get the same bytes. The engines still move raw bytes.
 *
 * THE RULES ARE x3270's, read from its source, including two the design missed: DEL received is
 * a space, and U+007F sent is `?` (`unicode.c:525-594`). FOUR DELIBERATE DEPARTURES, each pinned
 * by `remap.test.ts`: NUL is sent as NUL (x3270's DFT sends `?`, its CUT a NUL); invalid UTF-8 is
 * decoded WHATWG-style, so the byte after a bad sequence survives (x3270 discards it); no NFC;
 * the whole file is decoded at once, because both engines take it up front.
 *
 * ORDER WITH LINE ENDS: callers wrap this OUTSIDE `withLineEnds`. On a send that is x3270's order
 * (`\n` is expanded on the raw byte, then remapped), which matters for U+008E: it remaps to a bare
 * LF and gets no CR. On a receive the order makes no difference; see the plan,
 * `docs/superpowers/plans/2026-12-17-transfer-remap.md`.
 */
import { I_ASC2FT, I_FT2ASC, type CodePage } from '@tn3270/core';
import type { TransferFiles } from './transfer.js';

const QUESTION = 0x3f;
const ENCODER = new TextEncoder();

/** One host byte to its character (`ft_dft.c:353-372`). */
function hostChar(c: number, page: CodePage): string {
  if (c < 0x20 || (c >= 0x80 && c <= 0x9e)) return String.fromCodePoint(c);
  if (c === 0xff) return '\u009f';
  const e = I_ASC2FT[c]!;
  // x3270's base table answers 0 below 0x41 except for 0x40, and EUO_BLANK_UNDEF writes 0 as a
  // space (unicode.c:531-561, :999-1003). Only c = 0x7F, DEL, lands here (e = 0x07).
  if (e < 0x41 && e !== 0x40) return ' ';
  return page.toUnicode(e);
}

/** Received bytes, as the UTF-8 the local file gets. */
export function remapFromHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  let out = '';
  for (const c of bytes) out += hostChar(c, page);
  return ENCODER.encode(out);
}

/**
 * One character to the EBCDIC byte the host should store, or `undefined` if the page has none.
 * `undefined`, NOT x3270's 0, so that NUL stays NUL (see the module comment).
 */
function hostEbcdic(ch: string, page: CodePage): number | undefined {
  const u = ch.codePointAt(0)!;
  if (u < 0x20 || (u >= 0x80 && u < 0x9f)) return I_ASC2FT[u]!;
  if (u === 0x9f) return 0xff;
  // x3270's unicode_to_ebcdic: a space is 0x40; otherwise only 0x41-0xFE are searched
  // (unicode.c:570-594). `fromUnicode` also knows the control bytes below 0x40 (U+007F is 0x07)
  // and answers SUB for no match, so both are filtered by range here.
  const e = page.fromUnicode(ch);
  return e === 0x40 || (e >= 0x41 && e <= 0xfe) ? e : undefined;
}

/** A local file's bytes, as the host-ASCII bytes to send. */
export function remapToHost(bytes: Uint8Array, page: CodePage): Uint8Array {
  // A fresh decoder each call, so no state crosses files. `ignoreBOM`: x3270 does not strip one.
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  const out: number[] = [];
  for (const ch of text) {
    const e = hostEbcdic(ch, page);
    out.push(e === undefined ? QUESTION : I_FT2ASC[e]!);
  }
  return Uint8Array.from(out);
}

/** `files` with the remap applied: a read through `remapToHost`, a write or append through `remapFromHost`. */
export function withRemap(files: TransferFiles, page: CodePage): TransferFiles {
  return {
    exists: (path) => files.exists(path),
    read: (path) => remapToHost(files.read(path), page),
    write: (path, bytes) => { files.write(path, remapFromHost(bytes, page)); },
    append: (path, bytes) => { files.append(path, remapFromHost(bytes, page)); },
  };
}
```

Export from `packages/frontend/src/index.ts`, where the `lineEnds.js` exports are:

```ts
export { remapFromHost, remapToHost, withRemap } from './remap.js';
```

Check that frontend already depends on `@tn3270/core` (it does, through `transfer.ts`). Also check
that the browser can import `remap.js`: the web gateway serves frontend modules to the page
through an import map (`web/src/httpstatic.ts`). `remap.ts` runs only on the gateway (inside
`startTransfer`), so it needs no new served path. Confirm that by reading `httpstatic.ts`, and
don't add one.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run packages/frontend/test/remap.test.ts`
Expected: all pass.

- [ ] **Step 5: Build, typecheck, commit**

```bash
npm run build && npm run typecheck
git add packages/frontend/src/remap.ts packages/frontend/src/index.ts packages/frontend/test/remap.test.ts
git commit -m "frontend: remap.ts, x3270's ascii transfer remap through the session's code page"
```

---

### Task 3: The `Remap` keyword

**Files:**
- Modify: `packages/frontend/src/transfer.ts` (`TransferRequest`, `KEYWORDS` and its comment, `parseTransferKeywords`)
- Modify: `packages/frontend/test/transfer.test.ts`
- Modify: every hand-built `TransferRequest` (today: `frontend/test/lineEnds.test.ts`,
  `gui/test/transferWindow.test.ts`, `gui/test/transferSeamIpc.test.ts`,
  `tui/test/transferRun.test.ts`, `cli/test/runner.test.ts`; `grep -rn "cr: 'auto'" packages`
  finds them, and `npm run typecheck` finds any it missed)

- [ ] **Step 1: Write the failing tests** in `transfer.test.ts`, beside the `Cr` tests. Use that
  file's own `req(...)` helper and match its idiom.

```ts
describe('Remap, x3270 remap_flag (Common/ft.c:323, :953-954, :1022-1023)', () => {
  it('is on by default in ascii mode', () => {
    expect(req('Mode=ascii').remap).toBe(true);
  });
  it('Remap=no turns it off, and Remap=yes is accepted, case-insensitively', () => {
    expect(req('Mode=ascii', 'Remap=no').remap).toBe(false);
    expect(req('Mode=ascii', 'Remap=YES').remap).toBe(true);
  });
  it('is off in binary mode', () => {
    expect(req().remap).toBe(false);
  });
  it('refuses any explicit Remap in binary mode, even Remap=no, as x3270 does', () => {
    expect(() => req('Remap=no')).toThrow(/Remap=no needs Mode=ascii/);
    expect(() => req('Mode=binary', 'Remap=yes')).toThrow(TransferOptionError);
  });
  it('takes full spellings only', () => {
    expect(() => req('Mode=ascii', 'Remap=y')).toThrow(/invalid Remap value 'y' \(expected yes, no\)/);
  });
  it('never reaches the IND$FILE command', () => {
    // `cmd` is this file's helper: transferCommand(withRequired(extra)).command.
    expect(cmd('Mode=ascii', 'Remap=no')).toBe(cmd('Mode=ascii'));
    expect(cmd('Mode=ascii', 'Host=vm', 'Remap=no')).toBe(cmd('Mode=ascii', 'Host=vm'));
  });
});
```

(`req` and `cmd` are defined at `transfer.test.ts:70-74`. Check that `cmd` does what the comment
says before relying on it.) Then edit the existing test "rejects a keyword x3270 has but we
deliberately do not":
- delete its `Remap=yes` line;
- add `expect(() => req('WindowsCodePage=1252')).toThrow(/unknown option/);`, because the spec
  keeps `WindowsCodePage` refused;
- reword its comment, which says Remap is refused.

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npx vitest run packages/frontend/test/transfer.test.ts`
Expected: the new tests FAIL (`remap` undefined, `Remap=no` an unknown option).

- [ ] **Step 3: Implement**

In `TransferRequest`, after `cr`:

```ts
  /**
   * x3270's `remap_flag` (`ft.c:323`, `:953-954`): translate through the session's code page
   * (`remap.ts`). True in ascii mode unless `Remap=no`; always false in binary mode.
   */
  remap: boolean;
```

- In `KEYWORDS`: add `'remap'` after `'cr'`.
- In the comment above `KEYWORDS`: x3270 has eight keywords we lack, and seven are absent loudly.
  `Remap` leaves that list, so it becomes seven and six. Say that it is accepted now, the way the
  `BufferSize` paragraph does.
- In `parseTransferKeywords`, after the `Cr` block:

```ts
  // `Remap`, x3270's remap_flag. An explicit Remap in binary mode is an error EVEN `Remap=no`:
  // `if (tp[PARM_REMAP].value && !p->ascii_flag) popup_an_error(AnTransfer "(): 'Remap' is only
  // for ASCII transfers")` (ft.c:1022-1023). Stricter than Cr, which exempts `auto`.
  const remapText = get('remap');
  const remapValue = remapText === undefined
    ? undefined
    : enumValue('Remap', remapText, ['yes', 'no'] as const);
  if (remapText !== undefined && mode !== 'ascii') {
    throw new TransferOptionError(
      `Remap=${remapText} needs Mode=ascii; in binary mode no character translation happens`,
    );
  }
  const remap = mode === 'ascii' && remapValue !== 'no';
```

Then add `remap` to the returned request object. Add `remap: false` (or `remap: true` where the
request is ascii and the test means the default) to every hand-built `TransferRequest` that
typecheck flags. **Do not change any existing assertion's expected bytes.**

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm run build && npm run typecheck && npx vitest run packages/frontend packages/gui packages/tui packages/cli`
Expected: all pass. Any `toEqual` on a whole parsed request now needs `remap`: add it to the
expected object.

- [ ] **Step 5: Commit**

```bash
git add -A packages/frontend packages/gui/test packages/tui/test packages/cli/test
git commit -m "frontend: Transfer(Remap=yes|no), on by default in ascii mode, refused in binary as x3270 does"
```

---

### Task 4: Wire it in, at both points, and test end to end

**Files:**
- Modify: `packages/frontend/src/transferRun.ts:93` (the `withLineEnds` line)
- Modify: `packages/cli/src/runner.ts:608` (the same line)
- Modify: `packages/tui/test/transferRun.test.ts`, `packages/cli/test/runner.test.ts`
- Modify: comments in `packages/frontend/src/lineEnds.ts` (`withLineEnds`) and `packages/core/src/ft/cut.ts:29-39`

- [ ] **Step 1: Write the failing end-to-end tests**

In `tui/test/transferRun.test.ts`, add a `describe` after *ascii line ends, end to end through
startTransfer*. Reuse its helpers (`connected`, `fakeFiles`, `wholeDftDownload`, `wsfBytes`,
`openPayload`, `aReceive`, `aSend`). Set the page with `session.setCodePage(CODE_PAGES.get('cp273')!)`
after `connected()` returns. Cover:

1. **A DFT ascii receive under cp273.** The payload `[0x4a,0xe0,0x5a,0xa1,0x63,0xfc,0x43,0xdc].map((e) => I_FT2ASC[e]!)`
   followed by CR LF SUB writes `'ÄÖÜß[]{}\n'` as UTF-8.
2. **The same receive with `remap: false`** writes the host bytes with CR and SUB stripped. That
   is today's behaviour.
3. **A DFT ascii send of `utf8('Ä\n')` under cp273** puts `${hex(I_FT2ASC[0x4a])} 0d 0a` on the
   wire.
4. **A DFT ascii send of `utf8('\u008e')`** puts a bare `0a` on the wire, with no `0d` before it.
   That is the layer-order test. Assert the frame's data bytes exactly, not with `toContain`,
   because `toContain('0a')` would also pass on `0d 0a`.
5. **The page is read when the transfer starts.** Call `setCodePage(cp273)`, start a receive,
   then call `setCodePage(cp037)` before the data frame arrives. The file still decodes as cp273.

In `cli/test/runner.test.ts`, add tests 1 and 3 through `Runner.transfer` (the CUT receive and the
DFT send), modelled on *ascii line ends (x3270 cr_flag), through Runner.transfer*. Reach the
session with `runner`'s helper, or add a `codePage` option to `transferRunner`. Read the helper
first, and keep the change small. Add one more: `Remap=no` in the `Transfer(...)` string gives the
raw bytes.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run packages/tui/test/transferRun.test.ts packages/cli/test/runner.test.ts`
Expected: the new remap tests FAIL (raw bytes written). The five existing line-end tests still
pass.

- [ ] **Step 3: Wire**

`transferRun.ts`:

```ts
import { withRemap } from './remap.js';
...
  // Ascii line ends (lineEnds.ts), then the remap (remap.ts) OUTSIDE them: x3270's order on a
  // send, and equivalent on a receive. The page is read HERE, once, when the transfer starts.
  const lined = convertsLineEnds(request) ? withLineEnds(opts.files) : opts.files;
  const files = request.remap ? withRemap(lined, session.currentCodePage()) : lined;
```

`runner.ts`, the same two lines with `rawFiles` and `this.session`, and `withRemap` added to its
`@tn3270/frontend` import. Update both comments above these lines (each says "ONE wrap here"):
there are now two wraps, in a fixed order.

- [ ] **Step 4: Run to see them pass, then the whole suite**

```bash
npm run build && npm run typecheck && npx vitest run
```
Expected: all pass. The count is the baseline plus the tests added in Tasks 1-4.

- [ ] **Step 5: Correct the comments that say there is no remap**

- `core/src/ft/cut.ts:29-39` says "STILL NOT IMPLEMENTED: the remap ...". Say it is done outside
  the engine since 15c part 4 (`frontend/src/remap.ts`), like the line ends. DBCS stays not
  implemented.
- `lineEnds.ts`'s `withLineEnds` docstring says it is the one wrap. Name `withRemap` as the
  second and give the order.
- Run `grep -rn -i "remap" packages/*/src` and fix any other comment that says Remap is
  unbuilt or refused.

- [ ] **Step 6: Commit**

```bash
git add -A packages
git commit -m "frontend, cli: the remap applied to every ascii transfer, after the line ends, through the session's page"
```

---

### Task 5: The form model: a `toggle` kind and the `remap` field

**Files:**
- Modify: `packages/frontend/src/transferForm.ts`
- Modify: `packages/frontend/test/transferForm.test.ts`

The design: `remap` is a `toggle` field whose values are `['', 'no']`.
- **`''` means on.** It is the form's usual "I did not ask", and here that means the default,
  yes. So `formKeywords` emits nothing for it, and only `Remap=no` ever appears.
- **It is applicable only in ascii mode,** so `clearInapplicable` resets it to `''` (on) whenever
  Mode leaves ascii. That is x3270's reset (`ft_gui.c:974`), with no new code.
- **`toggle` is a new kind** so that renderers can draw a checkbox. The model cycles it exactly
  like a cycle field.

- [ ] **Step 1: Write the failing tests** in `transferForm.test.ts`:

```ts
describe('the remap toggle', () => {
  const ascii = () => cycleField(newTransferForm(), 'mode', 1);        // binary -> ascii
  it('sits after Cr in tab order', () => {
    expect(TRANSFER_FIELDS.map((f) => f.id)).toEqual([
      'direction', 'host', 'localFile', 'hostFile', 'mode',
      'exist', 'cr', 'remap', 'recfm', 'lrecl', 'blksize',
    ]);
    expect(TRANSFER_FIELDS.find((f) => f.id === 'remap')).toMatchObject({
      kind: 'toggle', label: 'Remap characters', values: ['', 'no'],
    });
  });
  it('is applicable only in ascii mode', () => {
    expect(applicable('remap', newTransferForm().values)).toBe(false);
    expect(applicable('remap', ascii().values)).toBe(true);
  });
  it('is on by default and emits no keyword when on', () => {
    expect(ascii().values.remap).toBe('');
    expect(formKeywords(ascii())).not.toContainEqual(expect.stringMatching(/^Remap=/));
  });
  it('emits Remap=no when toggled off', () => {
    expect(formKeywords(cycleField(ascii(), 'remap', 1))).toContain('Remap=no');
  });
  it('turns back on when Mode leaves ascii and returns, as x3270 resets it', () => {
    const off = cycleField(ascii(), 'remap', 1);
    const back = cycleField(cycleField(off, 'mode', 1), 'mode', 1);    // ascii -> binary -> ascii
    expect(back.values.mode).toBe('ascii');
    expect(back.values.remap).toBe('');
  });
  it('ignores typed text', () => {
    expect(setFieldText(ascii(), 'remap', 'no')).toEqual(ascii());
  });
  it("the form's keywords parse, both ways", () => {
    // A form needs both file names before its keywords are a valid request.
    const named = (st: TransferFormState) => setFieldText(setFieldText(st, 'localFile', '/l'), 'hostFile', 'A B A');
    expect(parseTransferKeywords(formKeywords(named(ascii()))).remap).toBe(true);
    expect(parseTransferKeywords(formKeywords(named(cycleField(ascii(), 'remap', 1)))).remap).toBe(false);
  });
});
```

Delete the old "lists the ten fields in tab order" test, which the first test above replaces.
`parseTransferKeywords(args: readonly string[])` is in `transfer.ts:444`. Import it and
`TransferFormState` alongside the file's existing imports. Also check `ascii()`: cycling `mode` by +1 from
`binary` gives `ascii` (the values are `['binary','ascii']`), but confirm it against the file.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run packages/frontend/test/transferForm.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `TransferFieldId`: add `'remap'` after `'cr'`.
- `TransferFieldKind`: `'cycle' | 'toggle' | 'text' | 'numeric'`. Document `toggle` as a two-value
  cycle that renderers may draw as a checkbox, where `''` is on (the default) and the other value
  is off.
- `TRANSFER_FIELDS`, after `cr`:
  `{ id: 'remap', label: 'Remap characters', kind: 'toggle', values: ['', 'no'], width: 0 },`
- `newTransferForm`: `remap: ''`.
- `applicable`: `case 'remap':` shares `cr`'s `return values.mode === 'ascii';`, with a comment
  citing `ft.c:323` and `ft_gui.c:974`.
- `cycleField`: the guard becomes `field.kind !== 'cycle' && field.kind !== 'toggle'`.
- `setFieldText`: the no-op guard becomes `field.kind === 'cycle' || field.kind === 'toggle'`.
- `formKeywords`: add `remap: 'Remap'` to the keyword map.
- `clearInapplicable`'s comment says only optional fields can ever be cleared. Name `remap`: its
  `''` is on, so clearing it is the reset.

- [ ] **Step 4: Run to see them pass, then frontend, canvas, gui, web, tui**

Run: `npm run build && npm run typecheck && npx vitest run packages/frontend packages/canvas packages/gui packages/web packages/tui`
Expected: all pass. **Typecheck is the real check here**: a `switch` or `Record` over
`TransferFieldKind` or `TransferFieldId` elsewhere fails until Task 6 handles `toggle`. If
typecheck flags one in canvas, gui, web or tui, leave it for Task 6 and note it, rather than
patching it here.

- [ ] **Step 5: Commit**

```bash
git add packages/frontend/src/transferForm.ts packages/frontend/test/transferForm.test.ts
git commit -m "frontend: the transfer form's Remap characters toggle, on by default, ascii only"
```

(If Step 4's typecheck fails outside frontend, do Task 6 before committing and make one commit.
Never commit a tree that fails typecheck.)

---

### Task 6: Draw the toggle in all four front ends

**Files:**
- Modify: `packages/canvas/src/transferUi.ts` (`UiField.kind`; `view()`)
- Modify: `packages/gui/src/transferBoot.ts` (`render`, `restoreFocus`, `__tn3270FieldKind`)
- Modify: `packages/web/src/transferBoot.ts` (`renderFields`, its focus restore)
- Modify: `packages/tui/src/transferOverlay.ts` (`shown`, `VALUE_WIDTH`), `packages/tui/src/app.ts` (`typeTransfer`)
- Test: the existing unit tests for each, plus `packages/gui/scripts/transfer.mjs` and
  `packages/web/scripts/browser-clicks.mjs` (Xvfb; see `docs/live-testing.md` for how each is run)

- [ ] **Step 1: canvas `transferUi.ts`.** `UiField.kind` becomes
  `'cycle' | 'toggle' | 'text' | 'numeric'`. In `view()`, `options` stays `[]` for a toggle. Add a
  unit test in canvas's transferUi tests: in an ascii form, the view has a `remap` entry of kind
  `toggle` with value `''`, and after `ui.cycle('remap', 1)` its value is `'no'`. Follow that
  file's existing test idiom.

- [ ] **Step 2: GUI `transferBoot.ts`**, a branch in `render` before the `else`:

```ts
      } else if (f.kind === 'toggle') {
        // A CHECKBOX for a two-state field. Checked is the toggle's '' (on, the default), so the
        // box reads the way the label does. A change is a cycle of 1, which flips '' and 'no'.
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.dataset['field'] = f.id;
        box.dataset['role'] = 'value';
        box.checked = f.value !== 'no';
        box.disabled = running;
        box.addEventListener('change', () => { ui.cycle(f.id, 1); });
        row.append(box);
      } else {
```

**TWO TRAPS IN THE SAME FILE, both found reading it, not by a test:**
- `restoreFocus` calls `el.setSelectionRange` on any `HTMLInputElement`. On a checkbox that throws
  `InvalidStateError`, and the throw is inside `render`, so the window would stop redrawing after
  the first click. Guard on `el.type === 'text'` before the caret work, and do the same in
  `rememberFocus` (a checkbox's `selectionStart` is `null`, so treat it like a `<select>`).
- `__tn3270FieldKind` returns `'text'` for any `HTMLInputElement`. Return `'toggle'` for
  `el.type === 'checkbox'`, checked first. Then update the harness that reads it.

Make the label clickable: the GUI's `<label>` has no `htmlFor` today. Give the checkbox an `id`
(`transfer-${f.id}`) and the label `htmlFor`, as the web form already does for every field.

- [ ] **Step 3: Web `transferBoot.ts`.** Make the same branch in `renderFields` (it uses `doc` and
  `on.cycle`, and its labels already set `htmlFor = transfer-${f.id}`, so give the box that `id`).
  Then guard its focus restore (`transferBoot.ts:196-228`) the same way.

- [ ] **Step 4: TUI.** In `transferOverlay.ts`:
  - `shown()` draws a toggle's `''` as `yes`, and its other value as-is;
  - `VALUE_WIDTH` treats `toggle` like `cycle`, with `''` drawn 3 wide.

  In `app.ts`, `typeTransfer`'s guard is `field.kind === 'cycle'`; make it also return on
  `toggle`. Left and right already cycle the selected field (`cycleTransfer`), so the toggle
  needs no new key. Add a TUI overlay test: an ascii form's lines include
  `Remap characters  yes`, then `no` after a cycle. The box still fits 24x80 with every ascii-send
  field shown; there is an existing test for that, so check that it covers an ascii send and
  extend it if it doesn't.

- [ ] **Step 5: Run the unit tests, then both harnesses**

```bash
npm run build && npm run typecheck && npx vitest run
```
Then run the GUI transfer harness and the browser-clicks harness, the way `docs/live-testing.md`
and each script's header say (Xvfb from `~/micromamba/envs/gui`). Both must pass with their
existing counts. **Add one check to each, in the script's own idiom:**
- in an ascii form the remap control is a checkbox (`__tn3270FieldKind('remap') === 'toggle'` in
  the GUI), checked;
- clicking it, then Start, sends `Remap=no`.

Read how each harness already checks the keywords that Start sends. If it can't observe them,
assert the form state after the click instead, and say so in the check's name.

- [ ] **Step 6: Commit**

```bash
git add -A packages/canvas packages/gui packages/web packages/tui
git commit -m "gui, web, tui: the Remap characters toggle, a checkbox in both windows and yes/no in the TUI"
```

---

### Task 7: Mutation pass

Only one agent may work in the checkout during this task. **Commit everything first**: a revert
with `git checkout -- file` eats uncommitted work.

Apply each mutation alone, run the named tests (and the full suite if they survive), record the
result, and revert with `git checkout -- <file>` before the next one.

| # | mutation | expected killer |
|---|---|---|
| 1 | `hostChar`: drop the `c === 0xff` branch | remap.test 0xFF → U+009F |
| 2 | `hostChar`: drop the DEL blank rule | remap.test DEL → space |
| 3 | `hostChar`: control range `c < 0xa0` (takes in 0x9F) | remap.test 0x9F through the page |
| 4 | `remapToHost`: unencodable → `I_FT2ASC[0x3f]` (SUB) instead of `?` | remap.test € under cp273 |
| 5 | `hostEbcdic`: drop the 0x41–0xFE range check | remap.test U+007F → ? |
| 6 | `hostEbcdic`: return `0` for no match and treat `0` as "none" | remap.test NUL |
| 7 | `remapToHost`: `ignoreBOM: false` | remap.test BOM |
| 8 | parser: `remap = mode === 'ascii' && remapValue === 'yes'` | transfer.test default on |
| 9 | parser: drop the binary refusal | transfer.test Remap=no in binary |
| 10 | `transferRun.ts`: wrap remap INSIDE line ends | tui end-to-end U+008E bare LF |
| 11 | `runner.ts`: `DEFAULT_CODE_PAGE` instead of `this.session.currentCodePage()` | cli end-to-end cp273 |
| 12 | `transferRun.ts`: read the page in the write callback instead of at start | tui test 5 (page read at start) |
| 13 | `applicable`: `remap` always true | transferForm tests |
| 14 | GUI checkbox: `checked = f.value === 'no'` | the GUI harness check (Xvfb), not vitest |

Record the table in `docs/HANDOFF.md` with the same columns as part 3's. If one survives, add the
missing test, or say why only a live or Xvfb witness can reach it.

---

### Task 8: Live check (spec *Live* check 2, last two steps), against VM/370

**Needs the user:** VM/370 CE on `127.0.0.1:3270` (local Hercules), brought up by the user. Ask
before starting. Work in `~/scratch/cp15c/part4/`, never in the repo. Part 1's scripts are in
`~/scratch/cp15c/live/`, and its procedure is in `docs/live-testing.md` *15c part 1*, item 2
(including `CP TERMINAL LINEDEL OFF CHARDEL OFF LINEND OFF ESCAPE OFF`, and the Clear before a
transfer).

From the CLI (`packages/cli/dist/main.js`), built at the branch head. Write each expectation
down before running.

1. **An ascii receive under `-codepage german`.** `T15C DATA A` holds `ÄÖÜß[]{}` from part 1;
   check it with `TYPE` first and re-create it as part 1 did if it is gone. Run
   `Transfer(Direction=receive,"HostFile=t15c data a",LocalFile=…,Mode=ascii,Host=vm)`.
   Expected: the local file starts with UTF-8 `ÄÖÜß[]{}` (`c3 84 c3 96 c3 9c c3 9f 5b 5d 7b 7d`).
   **Control:** the same with `Remap=no` gives the host's ASCII bytes instead (`I_FT2ASC` of
   `4a e0 5a a1 63 fc 43 dc`, which the test file computes).
2. **An ascii send of `€` under cp273, then under cp1141.** Send a one-line UTF-8 file holding
   `€` to `T15CE DATA A` with `-codepage german`, then receive it in binary. Expected: EBCDIC 0x6F
   (`?`). Repeat with `-codepage cp1141`. Expected: 0x9F, and an ascii receive under cp1141 gives
   back `€`.
3. LOGOFF clean.

Record it in `docs/live-testing.md` as a new section, *15c part 4: the ascii transfer remap
against VM/370 — 2026-12-NN*, in part 1's form: who ran it, the commit, the hosts, each
expectation and each result.

The spec's live list for part 4 is just these steps. The GUI and browser paths reach the same
wrapper through `startTransfer`, which Task 6's harnesses drive. Say so in the section rather than
claiming a live GUI pass.

---

### Task 9: Documentation, parity, and the final gate

- [ ] **README.md**, *File transfer (IND$FILE)*, after the line-ends paragraph: a paragraph on
  the remap. Cover:
  - it is on by default for `Mode=ascii`, as in x3270;
  - it goes through the session's code page, and the local file is UTF-8;
  - `Remap=no` gives the host's raw ascii bytes;
  - an explicit `Remap` in binary mode is refused;
  - an unencodable character is sent as `?`;
  - the "Remap characters" checkbox;
  - the departures from x3270 (NUL, invalid UTF-8, no NFC).

  Then update README *Staging*'s 15c lines (`README.md:1652-1653`, "Next: part 4").
- [ ] **packages/web/README.md**, *File transfer*: add `remap` to the field list, and note that the
  remap runs on the gateway, through the gateway's code page.
- [ ] **changelog.d**: add a part 4 entry under *New features* to
  `20261209_013500_athornton_code_pages.md`, the 15c fragment.
- [ ] **Parity** (`docs/parity/checklist.yaml`, then
  `node scripts/parity.mjs render && node scripts/parity.mjs check && node scripts/parity.mjs gate`;
  never edit `parity.md` by hand):
  - **`transfer-remap`:** `gui` describes what was built (with file citations), `status: ours`,
    `browser` says the gateway applies it, and `evidence.live` is Task 8's heading. Only do this
    once Task 8 has passed.
  - **`file-transfer`:** remove `Remap` from gap (2), and delete gap (3).
  - Expected gate: **FAIL, 94 blocking** (down from 95). If it differs, find out why before
    going on.
- [ ] **docs/HANDOFF.md**, a new LATEST entry with:
  - what was built, with commits;
  - the departures from the spec (the 0x8E round-trip, DEL both ways, `Remap=no` refused in
    binary, the toggle's `''`-is-on model);
  - the mutation table;
  - the live result;
  - the suite count and the gate.

  Then update the title line.
- [ ] **Final gate**, from a clean tree:

```bash
npm ci && npm run build && npm run typecheck && npx vitest run
node scripts/parity.mjs gate
```
Expected: build and typecheck clean; the baseline 5057 plus this plan's tests, all passing but
the 1 skip; gate 94. Then commit the docs:

```bash
git add -A README.md packages/web/README.md changelog.d docs
git commit -m "docs: 15c part 4 -- the ascii transfer remap: README, parity, HANDOFF, live-testing, changelog"
```

Then request the final review (superpowers:requesting-code-review). Merging, pushing and checking
CI are the user's call; afterwards run `/usr/bin/gh run list -L 3` on the push.
