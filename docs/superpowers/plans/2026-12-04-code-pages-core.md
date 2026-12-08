# 15c Part 1: Code Pages — Core — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** All 32 of x3270's single-byte code pages, selectable by name or alias, with the host told the right CGCSGID: in NEW-ENVIRON (`CODEPAGE`, `CHARSET`, `KBDTYPE`) and in a new Character Sets query reply. Also `-sbcscgcsgid`, `-codepage help`, and a live `Session.setCodePage`.

**Architecture:** x3270's `Common/unicode.c` and `x3270/fb-x3270` are vendored unmodified into `packages/core/tools/x3270/`. A committed generator (`tools/gen-codepages.mjs`) turns them into one table module per page, plus a generated `codepages/index.ts` holding the pages' metadata, the aliases and the menu list. A freshness test re-runs the generator in memory and compares its output with the committed files, so the tables can never drift from the source. `codepage.ts` builds its registry from the generated index. The CGCSGID rule (`set_cgcsgid`) lives on `CodePage`. The session reads its page from one mutable field, so `setCodePage` reaches the keyboard, the screen, NEW-ENVIRON and the query reply together.

**Tech Stack:** TypeScript 7 (`tsc --build`), vitest 3, Node ≥ 20.19 `.mjs` tools with `.d.mts` type files.

**Spec:** `docs/superpowers/specs/2026-12-04-code-pages-design.md`, sections 1 and 3 ("Everywhere"), and the *Build order* entry for part 1.

**THE SOURCE BEATS THIS PLAN.** Every code block below was drafted against the repo at `109de1f`. Before each task, re-read the files it names and check the line numbers, names and signatures. If the repo disagrees with the plan, the repo wins: adapt the step and note the difference in your report. Two of the plan's facts were *measured*, not read. Adding a Character Sets unit to `DEFAULT_CAPABILITIES` fails exactly 5 tests, listed in Task 8. Adding `CHARSET` and `KBDTYPE` to NEW-ENVIRON fails none, so Task 7's tests are new.

**Run commands from the repo root** (`~/git/tn3270`). The tests: `npx vitest run <path>`. The full gate: `npm run build && npm run typecheck && npx vitest run`. `vitest` does not typecheck, so `npm run typecheck` must pass too.

**Commits** end with:

```
Generated with AI

Co-Authored-By: SLAC AI
```

**Branch:** `code-pages-core`, from `main` at or after `109de1f`:

```bash
git switch main && git pull --ff-only && git switch -c code-pages-core
```

---

## File structure

| file | status | responsibility |
|---|---|---|
| `packages/core/tools/x3270/unicode.c` | new, vendored | x3270's EBCDIC tables, CGCSGIDs and aliases (suite3270 4.5ga6) |
| `packages/core/tools/x3270/fb-x3270` | new, vendored | x3270's `charsetList` (menu labels) |
| `packages/core/tools/x3270/README.md` | new | provenance: version, SHA-256s, BSD licence pointer |
| `packages/core/tools/x3270-tables.mjs` (+ `.d.mts`) | new | pure parsers for `uni[]`, `cpaliases[]`, `charsetList` |
| `packages/core/tools/gen-codepages.mjs` (+ `.d.mts`) | new | pure `generate()`; the CLI writes `src/codepages/` |
| `packages/core/src/codepages/*.ts` | generated | one `NAME_TO_UNICODE` table per page; `cp037.ts` stays Python-generated |
| `packages/core/src/codepages/index.ts` | generated | `PAGES`, `ALIASES`, `MENU` |
| `packages/core/src/codepage.ts` | modified | registry, CGCSGID rule, `withCgcsgid`, `parseCgcsgid`, messages |
| `packages/core/src/queryreply.ts` | modified | `characterSetsCapability`, `withCharacterSets` |
| `packages/core/src/session.ts` | modified | `codePage` field, `setCodePage`, NEW-ENVIRON, capabilities |
| `packages/core/src/screen.ts`, `keyboard.ts` | modified | `setCodePage` |
| `packages/frontend/src/codepageFlag.ts` | modified | messages, `sbcsCgcsgidFlag`, `withSbcsCgcsgid`, `codePageListing` |
| `packages/frontend/src/identity.ts` | modified | `-codepage help`, version line |
| `packages/frontend/src/prefs.ts` | modified | `sbcscgcsgid` key |
| `packages/{cli,gui,tui,web}/src/…args` | modified | `-sbcscgcsgid` |
| `packages/gui/src/about.ts`, `main.ts` | modified | About in x3270's format |
| tests under `packages/*/test/` | new and modified | as each task says |

---

### Task 1: Amend the spec to what the source says

Six facts found while planning contradict the spec as committed. They're fixed first, so later tasks cite a spec that is right.

**Files:**
- Modify: `docs/superpowers/specs/2026-12-04-code-pages-design.md`

- [ ] **Step 1: Make these edits**

1. **"34" becomes "32" everywhere** (Decision 1, *Measurements*, Section 3 *Web gateway*). Measured from `unicode.c`'s `uni[]`: 41 entries, 9 flagged DBCS, 32 single-byte. In *Measurements*, "No glyphs missing (22 pages): … and `bracket`" lists 23 names, so make it "(23 pages, counting `bracket`)". 23 + 9 = 32.
2. **Control bytes.** Section 1 *Tables* says the generator fills controls "as `unicode.c` does". It doesn't: x3270 maps them programmatically (`unicode.c:525-560`: FM, DUP, EO, SUB special, others undefined). Replace that bullet with:
   > The generator takes bytes 0x00–0x40 and 0xFF from `cp037.ts` (Python's codec), as `bracket.ts` already does. An x3270 entry of 0 (undefined: 95 in cp275, 102 in cp803) decodes to U+0020, which is what x3270 displays (`EUO_BLANK_UNDEF`, `screen.c:2497`). It stays a space when typed, because `fromUnicode` gives the lowest byte, 0x40.
3. **cp037.ts is not regenerated.** It stays Python-generated, as the source of the control bytes. The generator checks that its 0x41–0xFE rows equal x3270's, and fails otherwise.
4. **Vendored sources.** Replace the "skipped when the x3270 source is absent" sentence in *Tables* with:
   > `unicode.c` and `fb-x3270` are vendored unmodified in `packages/core/tools/x3270/`, under BSD-3 with their notices. A freshness test re-runs the generator and compares its output with the committed files, so the check always runs.

   The generator is `packages/core/tools/gen-codepages.mjs`, beside `tools/gen-cp037.mjs`, not `scripts/`.
5. **KBDTYPE.** In *What the host is told*, item 1, add:
   > **`KBDTYPE` = the page's `kybdtype`** (`USB` for cp037 and bracket), sent after `CHARSET`. x3270 sends it whenever the page defines one, and every single-byte page does (`codepage.c:151`, `telnet_new_environ.c:266-269`). The `session.ts` comment saying x3270 sends it only when configured is wrong too.

   Add to *Out of scope*: "x3270's environment overrides for these variables (`getenv("CODEPAGE")`, `NO_CODEPAGE`)".
6. **`-sbcscgcsgid` is a page variant.** Replace "The session's effective CGCSGID is the override if there is one" with:
   > `-sbcscgcsgid` produces a variant of the chosen page: same name and table, the override's CGCSGID (`CodePage.withCgcsgid`). Every consumer reads `page.cgcsgid`. The GUI keeps the parsed override, so a page picked from the menu in part 3 gets it too.

   Also: the CGCSGID 16-bit rule is applied in the `CodePage` constructor, so every page, including one a test builds, carries a full 32-bit value.
7. **About moves to part 1.** Its CGCSGID number changes in part 1 (37 becomes `0x02b90025`), so its format changes with it. In *Build order*, move "About" from part 3 to part 1.
8. **`-codepage help` output:** one line per canonical page: the name, then its menu labels joined by `; `, or `(no menu entry)` (cp803 has none). The version block's `Code pages:` line becomes `Code pages: 32 (default bracket; -codepage help lists them)`.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-12-04-code-pages-design.md
git commit -m "docs: 15c spec amended to the source -- 32 pages, controls, vendored x3270, KBDTYPE, About in part 1

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 2: Vendor the x3270 sources, and parse them

**Files:**
- Create: `packages/core/tools/x3270/unicode.c`, `packages/core/tools/x3270/fb-x3270` (copies)
- Create: `packages/core/tools/x3270/README.md`
- Create: `packages/core/tools/x3270-tables.mjs`, `packages/core/tools/x3270-tables.d.mts`
- Test: `packages/core/test/x3270Tables.test.ts`

- [ ] **Step 1: Copy the sources and check them**

```bash
mkdir -p packages/core/tools/x3270
cp ~/src/suite3270-4.5/Common/unicode.c ~/src/suite3270-4.5/x3270/fb-x3270 packages/core/tools/x3270/
sha256sum packages/core/tools/x3270/unicode.c packages/core/tools/x3270/fb-x3270
```

Expected:

```
a7e9ec8a63ed1276ae811f3581c75c3f7471e577a1c89e44b3ee7315d9ac3900  packages/core/tools/x3270/unicode.c
f1390ecf4b483f8accc983e825364645fb1f9a3654983e325ad34b658c027e3d  packages/core/tools/x3270/fb-x3270
```

If `~/src/suite3270-4.5` is missing, unpack `~/src/suite3270-4.5ga6-src.tgz` into a new empty directory and copy from there.

- [ ] **Step 2: Write `packages/core/tools/x3270/README.md`**

```markdown
# Vendored x3270 sources

Unmodified copies from suite3270 4.5ga6 (`suite3270-4.5ga6-src.tgz`), read by
`../gen-codepages.mjs`. Nothing here is compiled or shipped (`files` in
`packages/core/package.json` is `dist` only).

| file | upstream path | SHA-256 |
|---|---|---|
| `unicode.c` | `Common/unicode.c` | `a7e9ec8a63ed1276ae811f3581c75c3f7471e577a1c89e44b3ee7315d9ac3900` |
| `fb-x3270` | `x3270/fb-x3270` | `f1390ecf4b483f8accc983e825364645fb1f9a3654983e325ad34b658c027e3d` |

Both are Copyright (c) Paul Mattes and contributors, under the BSD-3-clause licence
printed at the top of `unicode.c`, which applies to `fb-x3270` as part of the same
distribution. Do not edit them. To move to a newer x3270, replace both files, update
this table, and run `node packages/core/tools/gen-codepages.mjs`.
```

- [ ] **Step 3: Write the failing parser test** `packages/core/test/x3270Tables.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnicodeC, parseCharsetList } from '../tools/x3270-tables.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'x3270');
const unicodeC = readFileSync(join(dir, 'unicode.c'), 'utf8');
const fbX3270 = readFileSync(join(dir, 'fb-x3270'), 'utf8');

describe('parseUnicodeC (the vendored unicode.c)', () => {
  const { pages, aliases } = parseUnicodeC(unicodeC);

  it('finds all 41 uni[] entries, 32 of them single-byte', () => {
    expect(pages).toHaveLength(41);
    expect(pages.filter((p) => !p.dbcs).map((p) => p.name)).toEqual([
      'cp037', 'cp273', 'cp275', 'cp277', 'cp278', 'cp280', 'cp284', 'cp285', 'cp297', 'cp424',
      'cp500', 'cp803', 'cp870', 'cp871', 'cp875', 'cp880', 'cp1026', 'cp1047', 'cp1123',
      'cp1140', 'cp1141', 'cp1142', 'cp1143', 'cp1144', 'cp1145', 'cp1146', 'cp1147', 'cp1148',
      'cp1149', 'cp1158', 'cp1160', 'bracket',
    ]);
  });

  it('reads each entry\'s metadata, comments inside it ignored', () => {
    const by = (n: string) => pages.find((p) => p.name === n)!;
    expect(by('cp037')).toMatchObject({ hostCodePage: '37', cgcsgid: '37', dbcs: false, kybdtype: 'USB' });
    expect(by('cp1140')).toMatchObject({ hostCodePage: '1140', cgcsgid: '0x02b70474', kybdtype: 'USB' });
    // `"0x04940122" /* 1172, 0290 */` in the source: the comment must not leak into the value.
    expect(by('cp930')).toMatchObject({ cgcsgid: '0x04940122', dbcs: true, kybdtype: 'KAB' });
    expect(by('bracket')).toMatchObject({ hostCodePage: '37', cgcsgid: '37', kybdtype: 'USB' });
  });

  it('reads 190 codes per entry, 0x41 first (unicode.c:103 cp037 starts 0x00a0, 0x00e2)', () => {
    for (const p of pages) expect(p.codes).toHaveLength(190);
    const cp037 = pages.find((p) => p.name === 'cp037')!;
    expect(cp037.codes.slice(0, 2)).toEqual([0x00a0, 0x00e2]);
    expect(cp037.codes[0xc1 - 0x41]).toBe(0x41); // 'A'
  });

  it('keeps undefined entries as 0 (cp275 has 95)', () => {
    expect(pages.find((p) => p.name === 'cp275')!.codes.filter((c) => c === 0)).toHaveLength(95);
  });

  it('reads all 46 aliases', () => {
    expect(aliases).toHaveLength(46);
    expect(aliases[0]).toEqual({ alias: 'belgian', canon: 'cp500' });
    expect(aliases).toContainEqual({ alias: 'oldibm', canon: 'bracket' });
    expect(aliases.at(-1)).toEqual({ alias: 'us-intl', canon: 'cp037' });
  });

  it('rejects an entry it cannot read, rather than skipping it', () => {
    const broken = unicodeC.replace('"cp273", {', '"cp273", { 0xzz,');
    expect(() => parseUnicodeC(broken)).toThrow(/cp273/);
  });
});

describe('parseCharsetList (the vendored fb-x3270)', () => {
  const list = parseCharsetList(fbX3270);

  it('reads the 32 single-byte menu lines in order, the #ifdef X3270_DBCS ones dropped', () => {
    expect(list).toHaveLength(32);
    expect(list[0]).toEqual({ label: 'U.S. English (CP 037)', name: 'us-intl' });
    expect(list[1]).toEqual({ label: 'Bracket (CP 037, modified)', name: 'bracket' });
    expect(list[2]).toEqual({ label: 'Euro>U.S. English (CP 1140)', name: 'us-euro' });
    expect(list.at(-1)).toEqual({ label: 'United Kingdom (CP 285)', name: 'uk' });
    expect(list.map((l) => l.name)).not.toContain('japanese-kana');
  });

  it('rejects a malformed line', () => {
    expect(() => parseCharsetList(fbX3270.replace('German (CP 273): german', 'German (CP 273) german')))
      .toThrow(/German/);
  });
});
```

- [ ] **Step 4: Run it to see it fail**

Run: `npx vitest run packages/core/test/x3270Tables.test.ts`
Expected: FAIL, cannot resolve `../tools/x3270-tables.mjs`.

- [ ] **Step 5: Write `packages/core/tools/x3270-tables.mjs`**

```js
/**
 * Pure parsers for the vendored x3270 sources (tools/x3270/README.md). No I/O: callers pass text.
 * Prototyped and checked against suite3270 4.5ga6 on 2026-12-04 (41 pages, 46 aliases, 32 menu lines).
 */

/** C comments blanked to spaces, so offsets and line structure survive. */
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/** The text inside the `{` that ends `marker` and its matching `}`. */
function block(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error(`unicode.c: no '${marker}'`);
  const open = src.indexOf('{', at + marker.length - 1);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error(`unicode.c: '${marker}' is not closed`);
}

/** The top-level `{ ... }` groups of a block, without their braces. */
function groups(body) {
  const out = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '{') { if (depth++ === 0) start = i + 1; }
    else if (body[i] === '}' && --depth === 0) out.push(body.slice(start, i));
  }
  return out;
}

/** `uni[]` (unicode.c:93-295) and `cpaliases[]` (:376-424). */
export function parseUnicodeC(text) {
  const src = stripComments(text);
  const pages = groups(block(src, 'static uni_t uni[] = {'))
    .filter((g) => !/^\s*NULL\s*$/.test(g))
    .map((g) => {
      const name = /^\s*"([^"]+)"/.exec(g)?.[1];
      if (name === undefined) throw new Error(`unicode.c: entry without a name: ${JSON.stringify(g.slice(0, 40))}`);
      const codes = block(g, '{').split(',').map((t) => t.trim()).filter((t) => t !== '').map((t) => {
        if (!/^0x[0-9a-fA-F]+$/.test(t)) throw new Error(`unicode.c: ${name}: bad code '${t}'`);
        return parseInt(t, 16);
      });
      if (codes.length !== 190) throw new Error(`unicode.c: ${name}: ${codes.length} codes, expected 190`);
      const m = /^\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*(true|false)\s*,\s*"([^"]*)"\s*$/
        .exec(g.slice(g.indexOf('}') + 1));
      if (!m) throw new Error(`unicode.c: ${name}: cannot read host page, CGCSGID, DBCS flag and keyboard type`);
      return { name, codes, hostCodePage: m[1], cgcsgid: m[2], dbcs: m[3] === 'true', kybdtype: m[4] };
    });
  const aliases = groups(block(src, 'cpalias_t cpaliases[] = {')).flatMap((g) => {
    if (/^\s*NULL/.test(g)) return [];
    const m = /^\s*"([^"]+)"\s*,\s*"([^"]+)"\s*$/.exec(g);
    if (!m) throw new Error(`unicode.c: bad alias ${JSON.stringify(g)}`);
    return [{ alias: m[1], canon: m[2] }];
  });
  return { pages, aliases };
}

/**
 * x3270's `charsetList` resource (fb-x3270:107-149): `{ label, name }` per line, in order. Lines
 * between `#ifdef X3270_DBCS` and `#endif` are dropped; their pages are DBCS.
 */
export function parseCharsetList(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('x3270.charsetList:'));
  if (start < 0) throw new Error('fb-x3270: no x3270.charsetList');
  const out = [];
  let dbcs = false;
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.startsWith('#ifdef X3270_DBCS')) { dbcs = true; continue; }
    if (raw.startsWith('#endif')) { dbcs = false; continue; }
    const body = (i === start ? raw.slice('x3270.charsetList:'.length) : raw).trim();
    const continued = body.endsWith('\\');
    const item = body.replace(/\\$/, '').replace(/\\n$/, '').trim();
    if (item !== '' && !dbcs) {
      const m = /^(.*):\s*([A-Za-z0-9-]+)$/.exec(item);
      if (!m) throw new Error(`fb-x3270: bad charsetList line ${JSON.stringify(item)}`);
      out.push({ label: m[1].trim(), name: m[2] });
    }
    if (!continued) break;
  }
  return out;
}
```

- [ ] **Step 6: Write `packages/core/tools/x3270-tables.d.mts`**

```ts
/** Types for `x3270-tables.mjs`, so the tests that import it are typechecked. */
export interface UniEntry {
  name: string;
  /** EBCDIC 0x41..0xFE, 190 entries; 0 means undefined. */
  codes: number[];
  hostCodePage: string;
  cgcsgid: string;
  dbcs: boolean;
  kybdtype: string;
}
export interface Alias { alias: string; canon: string }
export function parseUnicodeC(text: string): { pages: UniEntry[]; aliases: Alias[] };
export interface MenuLine { label: string; name: string }
export function parseCharsetList(text: string): MenuLine[];
```

- [ ] **Step 7: Run the test and the test typecheck**

Run: `npx vitest run packages/core/test/x3270Tables.test.ts && npx tsc -p packages/core/tsconfig.test.json`
Expected: 8 tests PASS. tsc prints nothing. If tsc can't resolve the `.mjs` import, check how `packages/core/test/parityExtract.test.ts` imports `scripts/parity-extract.mjs` and copy its pattern.

- [ ] **Step 8: Commit**

```bash
git add packages/core/tools/x3270 packages/core/tools/x3270-tables.mjs packages/core/tools/x3270-tables.d.mts packages/core/test/x3270Tables.test.ts
git commit -m "core: vendor x3270's unicode.c and fb-x3270, with parsers for their code page tables

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 3: Generate the tables

**Files:**
- Create: `packages/core/tools/gen-codepages.mjs`, `packages/core/tools/gen-codepages.d.mts`
- Create (generated): `packages/core/src/codepages/{cp273,…,cp1160}.ts`, `packages/core/src/codepages/index.ts`
- Modify (regenerated): `packages/core/src/codepages/bracket.ts`
- Test: `packages/core/test/codepagesGenerated.test.ts`

- [ ] **Step 1: Write the failing freshness test** `packages/core/test/codepagesGenerated.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, readCp037 } from '../tools/gen-codepages.mjs';

const core = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(join(core, p), 'utf8');

describe('the generated code pages', () => {
  const cp037 = readCp037(read('src/codepages/cp037.ts'));
  const { files } = generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'), cp037);

  it('are fresh: every committed file equals the generator\'s output (run tools/gen-codepages.mjs)', () => {
    for (const [name, text] of files) expect(read(`src/codepages/${name}`), name).toBe(text);
  });

  it('are all there is: no table file the generator does not write, besides cp037.ts', () => {
    const committed = readdirSync(join(core, 'src/codepages')).sort();
    expect(committed).toEqual([...files.keys(), 'cp037.ts'].sort());
  });

  it('write 31 tables (cp037.ts excepted) and the index', () => {
    expect([...files.keys()].filter((n) => n !== 'index.ts')).toHaveLength(31);
  });

  it('refuse a cp037.ts whose 0x41-0xFE rows disagree with x3270\'s', () => {
    const bad = cp037.slice();
    bad[0xc1] = 0x5a;
    expect(() => generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'), bad)).toThrow(/cp037/);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run packages/core/test/codepagesGenerated.test.ts`
Expected: FAIL, cannot resolve `../tools/gen-codepages.mjs`.

- [ ] **Step 3: Write `packages/core/tools/gen-codepages.mjs`**

```js
/**
 * Regenerates src/codepages/ from the vendored x3270 sources (tools/x3270/).
 * Run from the repo root: node packages/core/tools/gen-codepages.mjs
 *
 * cp037.ts is NOT written: it stays Python-generated (tools/gen-cp037.mjs) and is the source of
 * every table's control bytes, 0x00-0x40 and 0xFF, as bracket.ts's always were. x3270 maps those
 * programmatically (unicode.c:525-560) rather than from its tables. x3270's 0x41-0xFE rows for
 * cp037 must equal cp037.ts's, or this refuses to write anything.
 *
 * An x3270 entry of 0 (undefined) becomes U+0020: x3270 displays it as a blank
 * (EUO_BLANK_UNDEF, x3270/screen.c:2497), and fromUnicode(' ') still gives 0x40, the lowest byte.
 *
 * `generate` is pure so the freshness test (test/codepagesGenerated.test.ts) can run it in memory.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnicodeC, parseCharsetList } from './x3270-tables.mjs';

const hex = (n) => `0x${n.toString(16).padStart(4, '0')}`;

/** `cp273` -> `CP273_TO_UNICODE`. */
export const constName = (name) => `${name.toUpperCase().replace(/-/g, '_')}_TO_UNICODE`;

/** The 256 code points in cp037.ts's exported array. */
export function readCp037(text) {
  const at = text.indexOf('= [');
  if (at < 0) throw new Error('cp037.ts: no table');
  const t = [...text.slice(at).matchAll(/0x([0-9a-fA-F]+)/g)].map((m) => parseInt(m[1], 16));
  if (t.length !== 256) throw new Error(`cp037.ts: ${t.length} entries, expected 256`);
  return t;
}

function fullTable(codes, cp037) {
  const t = cp037.slice();
  for (let i = 0; i < 190; i++) t[0x41 + i] = codes[i] === 0 ? 0x0020 : codes[i];
  return t;
}

function renderTable(page, table) {
  const rows = [];
  for (let r = 0; r < 256; r += 8) rows.push(`  ${table.slice(r, r + 8).map(hex).join(', ')},`);
  return [
    '/**',
    ` * x3270's '${page.name}' to Unicode: host code page ${page.hostCodePage}, CGCSGID ${page.cgcsgid}.`,
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs',
    ' * Bytes 0x41-0xFE are x3270\'s (tools/x3270/unicode.c), an undefined entry as a space; the',
    ' * controls and 0x40 are cp037.ts\'s.',
    ' */',
    '',
    '/** EBCDIC byte -> Unicode code point. */',
    `export const ${constName(page.name)}: readonly number[] = [`,
    ...rows,
    '];',
    '',
  ].join('\n');
}

/** Returns file name -> text, for every file under src/codepages/ except cp037.ts. */
export function generate(unicodeC, fbX3270, cp037) {
  const { pages, aliases } = parseUnicodeC(unicodeC);
  const sbcs = pages.filter((p) => !p.dbcs);
  const x037 = sbcs.find((p) => p.name === 'cp037');
  const bad = x037.codes.findIndex((c, i) => (c === 0 ? 0x20 : c) !== cp037[0x41 + i]);
  if (bad >= 0) {
    throw new Error(`cp037.ts disagrees with x3270's cp037 at byte 0x${(0x41 + bad).toString(16)}`);
  }
  const names = new Set(sbcs.map((p) => p.name));
  const ordered = [sbcs.find((p) => p.name === 'bracket'), ...sbcs.filter((p) => p.name !== 'bracket')];
  const kept = aliases.filter((a) => names.has(a.canon));
  const canon = (n) => (names.has(n) ? n : kept.find((a) => a.alias === n)?.canon);
  const menu = parseCharsetList(fbX3270).map((m) => {
    const c = canon(m.name);
    if (c === undefined) throw new Error(`fb-x3270: charsetList names unknown page ${m.name}`);
    return { label: m.label, name: c };
  });
  const files = new Map();
  for (const p of ordered) {
    if (p.name !== 'cp037') files.set(`${p.name}.ts`, renderTable(p, fullTable(p.codes, cp037)));
  }
  files.set('index.ts', [
    '/**',
    ' * Every single-byte x3270 code page, with x3270\'s metadata, its aliases and its Options ->',
    ' * Code Page menu.',
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs',
    ' * Sources: tools/x3270/unicode.c (uni[], cpaliases[]) and tools/x3270/fb-x3270 (charsetList).',
    ' */',
    ...ordered.map((p) => `import { ${constName(p.name)} } from './${p.name}.js';`),
    '',
    'export interface PageData {',
    '  readonly name: string;',
    '  readonly table: readonly number[];',
    '  /** x3270\'s host code page number (uni_t.host_codepage): About shows it. */',
    '  readonly hostCodePage: string;',
    '  /** x3270\'s CGCSGID, unparsed: `37` or `0x02b70474` (`parseCgcsgid` in codepage.ts). */',
    '  readonly cgcsgid: string;',
    '  /** NEW-ENVIRON KBDTYPE (uni_t.kybdtype). */',
    '  readonly kybdtype: string;',
    '}',
    '',
    '/** bracket (the default) first, then x3270\'s table order. */',
    'export const PAGES: readonly PageData[] = [',
    ...ordered.map((p) => `  { name: '${p.name}', table: ${constName(p.name)}, hostCodePage: '${p.hostCodePage}', cgcsgid: '${p.cgcsgid}', kybdtype: '${p.kybdtype}' },`),
    '];',
    '',
    '/** x3270\'s aliases for the single-byte pages: alias -> canonical name. */',
    'export const ALIASES: ReadonlyMap<string, string> = new Map([',
    ...kept.map((a) => `  ['${a.alias}', '${a.canon}'],`),
    ']);',
    '',
    '/** x3270\'s charsetList, single-byte lines, in order. `Euro>` in a label is a submenu. */',
    'export const MENU: readonly { readonly label: string; readonly name: string }[] = [',
    ...menu.map((m) => `  { label: ${JSON.stringify(m.label)}, name: '${m.name}' },`),
    '];',
    '',
  ].join('\n'));
  return { files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const core = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p) => readFileSync(join(core, p), 'utf8');
  const { files } = generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'),
    readCp037(read('src/codepages/cp037.ts')));
  for (const [name, text] of files) writeFileSync(join(core, 'src/codepages', name), text);
  console.log(`gen-codepages: wrote ${files.size} files to packages/core/src/codepages/`);
}
```

- [ ] **Step 4: Write `packages/core/tools/gen-codepages.d.mts`**

```ts
/** Types for `gen-codepages.mjs`, so the freshness test is typechecked. */
export function constName(name: string): string;
export function readCp037(text: string): number[];
export function generate(unicodeC: string, fbX3270: string, cp037: readonly number[]): { files: Map<string, string> };
```

- [ ] **Step 5: Generate, and look at what changed**

```bash
node packages/core/tools/gen-codepages.mjs
git status --short packages/core/src/codepages
git diff --stat packages/core/src/codepages/bracket.ts
```

Expected: `wrote 32 files`, with 30 new table files plus `index.ts`, and `bracket.ts` modified. In bracket's diff, ONLY the doc comment may change; the 256 numbers must not. Check:

```bash
git diff packages/core/src/codepages/bracket.ts | command grep '^[-+] *0x' | wc -l
```

Expected: `0`. If it isn't 0, stop: the generator's controls or 0x41–0xFE handling is wrong.

- [ ] **Step 6: Run the freshness test, then the whole core suite**

Run: `npx vitest run packages/core/test/codepagesGenerated.test.ts packages/core/test/codepage.test.ts`
Expected: PASS. `codepage.test.ts`'s existing 0x41–0xFE checks for bracket still pass, which is the independent check on bracket's regeneration.

- [ ] **Step 7: Commit**

```bash
git add packages/core/tools/gen-codepages.mjs packages/core/tools/gen-codepages.d.mts packages/core/src/codepages packages/core/test/codepagesGenerated.test.ts
git commit -m "core: generate x3270's 32 single-byte code pages from the vendored unicode.c

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 4: The registry, the CGCSGID rule, aliases and messages

**Files:**
- Modify: `packages/core/src/codepage.ts`
- Modify: `packages/core/test/codepage.test.ts`

- [ ] **Step 1: Write the failing tests.** In `packages/core/test/codepage.test.ts`:

Replace the `'declares CGCSGID 37, as does cp037'` test with:

```ts
  it('declares CGCSGID 0x02b90025, as does cp037: x3270 ORs DEFAULT_CGEN onto a 16-bit 37 (codepage.c:72, :181-182)', () => {
    expect(bracket.cgcsgid).toBe(0x02b90025);
    expect(cp037.cgcsgid).toBe(0x02b90025);
  });
```

Replace the whole `describe('resolveCodePage', …)` block with:

```ts
describe('resolveCodePage', () => {
  it.each([
    ['cp037', 'cp037'], ['cp37', 'cp037'], ['037', 'cp037'], ['37', 'cp037'], ['us', 'cp037'],
    ['us-intl', 'cp037'], ['CP037', 'cp037'], ['bracket', 'bracket'], ['oldibm', 'bracket'],
    ['bracket437', 'bracket'], ['Bracket', 'bracket'],
    ['german', 'cp273'], ['273', 'cp273'], ['uk-euro', 'cp1146'], ['slovenian', 'cp870'],
    ['swedish', 'cp278'], ['finnish', 'cp278'], ['thai', 'cp1160'], ['hebrew-old', 'cp803'],
    ['1047', 'cp1047'], ['GREEK', 'cp875'],
  ])('%s resolves to %s', (alias, canonical) => {
    expect(resolveCodePage(alias).name).toBe(canonical);
  });

  it('rejects an unknown name with the remedy first', () => {
    expect(() => resolveCodePage('cp9999')).toThrow("use -codepage help to list code pages (got 'cp9999')");
  });

  it('rejects a DBCS page by name and by alias: out of scope, not silently single-byte', () => {
    expect(() => resolveCodePage('cp930')).toThrow(/got 'cp930'/);
    expect(() => resolveCodePage('japanese-kana')).toThrow(/got 'japanese-kana'/);
  });

  it('lists the 32 canonical names, default first', () => {
    expect(CODE_PAGE_NAMES).toHaveLength(32);
    expect(CODE_PAGE_NAMES[0]).toBe('bracket');
    expect(CODE_PAGE_NAMES).toContain('cp1160');
  });
});

describe('the registry against x3270\'s metadata', () => {
  it.each([
    ['cp037', 0x02b90025, '37', 'USB'],
    ['cp273', 0x02b90111, '273', 'AGB'],
    ['cp1047', 0x02b90417, '1047', 'USB'],
    ['cp1140', 0x02b70474, '1140', 'USB'],
    ['cp424', 0x054501a8, '424', 'NCB'],
    ['cp1160', 0x05730488, '1160', 'THB'],
  ])('%s: CGCSGID 0x%s, host page %s, KBDTYPE %s', (name, cgcsgid, host, kbd) => {
    const p = CODE_PAGES.get(name)!;
    expect(p.cgcsgid).toBe(cgcsgid);
    expect(p.hostCodePage).toBe(host);
    expect(p.kybdtype).toBe(kbd);
  });

  it('decodes cp273\'s moved characters (unicode.c cp273: 0x4A is Ä, 0xC0 is ä)', () => {
    const p = resolveCodePage('german');
    expect(p.toUnicode(0x4a)).toBe('Ä');
    expect(p.toUnicode(0xc0)).toBe('ä');
    expect(p.fromUnicode('ß')).toBe(0xa1);
  });

  it('decodes cp1140\'s euro at 0x9F, where cp037 has ¤', () => {
    expect(resolveCodePage('us-euro').toUnicode(0x9f)).toBe('€');
    expect(cp037.toUnicode(0x9f)).toBe('¤');
  });

  it('an undefined byte decodes as a space and a space still encodes as 0x40 (cp275 0x41)', () => {
    const p = resolveCodePage('brazilian');
    expect(p.toUnicode(0x41)).toBe(' ');
    expect(p.fromUnicode(' ')).toBe(0x40);
  });
});

describe('parseCgcsgid (set_cgcsgid, codepage.c:172-190)', () => {
  it.each([
    ['37', 0x02b90025], ['0x25', 0x02b90025], ['1140', 0x02b90474],
    ['0x02b70474', 0x02b70474], ['045', 0x02b90025 /* base-0 octal, as strtoul */],
  ])('%s -> 0x%s', (spec, want) => {
    expect(parseCgcsgid(spec)).toBe(want);
  });

  it.each(['', '0', 'abc', '37x', '-1', '0x1ffffffff'])('rejects %j', (spec) => {
    expect(parseCgcsgid(spec)).toBeUndefined();
  });
});

describe('CodePage.withCgcsgid', () => {
  it('keeps the name and table, replaces the CGCSGID, leaves the original alone', () => {
    const v = cp037.withCgcsgid(0x02b70474);
    expect(v.name).toBe('cp037');
    expect(v.toUnicode(0xc1)).toBe('A');
    expect(v.cgcsgid).toBe(0x02b70474);
    expect(cp037.cgcsgid).toBe(0x02b90025);
  });
});
```

Add `CODE_PAGES, parseCgcsgid` to the file's import from `'../src/codepage.js'`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run packages/core/test/codepage.test.ts`
Expected: FAIL. `parseCgcsgid` is not exported, `cgcsgid` is 37, and `german` is unknown.

- [ ] **Step 3: Rewrite `packages/core/src/codepage.ts`'s class and registry**

Keep `EBCDIC_SUB`, `toUnicode`, `fromUnicode`, `decode` and `encode` exactly as they are. The changes:

```ts
import { PAGES, ALIASES } from './codepages/index.js';

/** EBCDIC substitute character — used for anything we cannot map. */
const EBCDIC_SUB = 0x3f;

/** x3270's DEFAULT_CGEN (Common/codepage.c:72): the GCSGID half a 16-bit CGCSGID gets. */
export const DEFAULT_CGEN = 0x02b90000;

/** x3270's rule for a CGCSGID that fits in 16 bits: OR in DEFAULT_CGEN (codepage.c:181-185). */
function withDefaultCgen(cgcsgid: number): number {
  return (cgcsgid & ~0xffff) === 0 ? (DEFAULT_CGEN | cgcsgid) >>> 0 : cgcsgid;
}

/**
 * A CGCSGID as x3270's `set_cgcsgid` reads one (codepage.c:172-190): `strtoul(spec, &ptr, 0)`, so
 * decimal, `0x` hex or leading-0 octal, the whole string consumed, nonzero, and 32 bits; then the
 * 16-bit rule. Undefined for anything x3270 would refuse. Shared by the page table and
 * `-sbcscgcsgid`.
 */
export function parseCgcsgid(spec: string): number | undefined {
  let n: number;
  if (/^0[xX][0-9a-fA-F]+$/.test(spec)) n = parseInt(spec.slice(2), 16);
  else if (/^0[0-7]+$/.test(spec)) n = parseInt(spec.slice(1), 8);
  else if (/^[1-9][0-9]*$/.test(spec)) n = parseInt(spec, 10);
  else return undefined;
  if (n === 0 || n > 0xffffffff) return undefined;
  return withDefaultCgen(n);
}

export interface CodePageMeta {
  /** x3270's host code page number (`uni_t.host_codepage`); About prints it. */
  readonly hostCodePage?: string;
  /** NEW-ENVIRON KBDTYPE; absent means the variable is not sent. */
  readonly kybdtype?: string;
}

export class CodePage {
  readonly name: string;
  /**
   * The full 32-bit CGCSGID: GCSGID in the high half, CPGID in the low. A 16-bit value given to the
   * constructor gets DEFAULT_CGEN, as x3270 gives every page (codepage.c:181-182), so cp037's 37 is
   * 0x02b90025. NEW-ENVIRON sends both halves and the Character Sets query reply all four bytes.
   */
  readonly cgcsgid: number;
  readonly hostCodePage: string;
  readonly kybdtype: string | undefined;
  private readonly table: readonly number[];
  private readonly toUni: readonly number[];
  private readonly fromUni: Map<number, number>;

  constructor(name: string, toUnicodeTable: readonly number[], cgcsgid: number, meta: CodePageMeta = {}) {
    // ... the existing three validation checks, unchanged ...
    this.name = name;
    this.cgcsgid = withDefaultCgen(cgcsgid);
    this.hostCodePage = meta.hostCodePage ?? String(cgcsgid & 0xffff);
    this.kybdtype = meta.kybdtype;
    this.table = toUnicodeTable;
    this.toUni = toUnicodeTable;
    // ... the existing fromUni build, unchanged ...
  }

  /** The same page reporting another CGCSGID: `-sbcscgcsgid` (x3270's sbcsCgcsgid, codepage.c:152-154). */
  withCgcsgid(cgcsgid: number): CodePage {
    return new CodePage(this.name, this.table, cgcsgid, {
      hostCodePage: this.hostCodePage, ...(this.kybdtype !== undefined ? { kybdtype: this.kybdtype } : {}),
    });
  }

  // toUnicode, fromUnicode, decode, encode: unchanged.
}

/** Registry, every x3270 single-byte page by canonical name, the default first (codepages/index.ts). */
export const CODE_PAGES: ReadonlyMap<string, CodePage> = new Map(PAGES.map((p) => [p.name, new CodePage(
  p.name, p.table, parseCgcsgidOrThrow(p.name, p.cgcsgid), { hostCodePage: p.hostCodePage, kybdtype: p.kybdtype },
)]));

function parseCgcsgidOrThrow(name: string, spec: string): number {
  const n = parseCgcsgid(spec);
  if (n === undefined) throw new Error(`code page ${name}: x3270's CGCSGID '${spec}' does not parse`);
  return n;
}

export const cp037 = CODE_PAGES.get('cp037')!;

/** x3270's default (`Common/codepage.c:358`). */
export const bracket = CODE_PAGES.get('bracket')!;

/** The page a session uses when none is chosen: x3270's default. */
export const DEFAULT_CODE_PAGE = bracket;

/** Canonical names, default first: what `-codepage` accepts besides the aliases. */
export const CODE_PAGE_NAMES: readonly string[] = [...CODE_PAGES.keys()];

/** A page by canonical name or x3270 alias, ignoring case. Throws, remedy first, if unknown. */
export function resolveCodePage(name: string): CodePage {
  // All digits gets a 'cp' prefix first, so '037' -> 'cp037' and '37' -> 'cp37' -> alias
  // (x3270 canonical_codepage, Common/unicode.c:791-793; set_uni :685-687). Case is ignored
  // as set_uni's strcasecmp ignores it (:691, :702).
  const lower = name.toLowerCase();
  const key = /^[0-9]+$/.test(lower) ? `cp${lower}` : lower;
  const cp = CODE_PAGES.get(ALIASES.get(key) ?? key);
  if (!cp) throw new Error(`use -codepage help to list code pages (got '${name}')`);
  return cp;
}
```

Notes for the implementer:
- `CODE_PAGES` was a `Map`. If anything in the repo calls `.set` on it, keep the type as `Map` (`command grep -rn "CODE_PAGES.set" packages`); otherwise `ReadonlyMap` is right.
- The old `import { CP037_TO_UNICODE }` and `import { BRACKET_TO_UNICODE }` lines and the hand-written `ALIASES` map go; the generated index replaces them.
- `toUni` and `table` are the same array. Keep one field if the existing code makes that cleaner.

- [ ] **Step 4: Run the core suite**

Run: `npx vitest run packages/core`
Expected: `codepage.test.ts` PASS. Three tests elsewhere will now fail, and that is expected:
- `session.test.ts`: `'formats a CGCSGID of 100 or more with no padding (%d)'` still passes (the low half is 1047), so it should NOT fail; if it does, investigate.
- `packages/frontend/test/codepageFlag.test.ts`, the missing-value and unknown-name messages. Task 5 fixes them.
- `packages/gui/test/about.test.ts`, which still passes the literal `cgcsgid: 37`. Task 10 fixes it.

Fix anything else that fails before going on, and say so in your report.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/codepage.ts packages/core/test/codepage.test.ts
git commit -m "core: the code page registry from x3270's tables -- 32 pages, its aliases, 32-bit CGCSGIDs, withCgcsgid

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 5: `-codepage help`, and the flag's messages

**Files:**
- Modify: `packages/frontend/src/codepageFlag.ts`, `packages/frontend/src/identity.ts`, `packages/frontend/src/index.ts`
- Modify: `packages/frontend/test/codepageFlag.test.ts`, `packages/frontend/test/identity.test.ts`

- [ ] **Step 1: Write the failing tests.** In `packages/frontend/test/codepageFlag.test.ts`, replace the two message tests with:

```ts
  it('a missing value puts the remedy first', () => {
    expect(() => codePageFlag('-codepage', undefined, err))
      .toThrow('usage: -codepage needs a value; -codepage help lists them');
  });

  it('an unknown name puts the remedy first, through the caller\'s error type', () => {
    expect(() => codePageFlag('-charset', 'cp9999', err))
      .toThrow("usage: -charset: use -codepage help to list code pages (got 'cp9999')");
  });

  it('resolves the new pages and their aliases', () => {
    expect(codePageFlag('-codepage', 'german', err).name).toBe('cp273');
    expect(codePageFlag('-codepage', '1047', err).name).toBe('cp1047');
  });
});

describe('codePageListing', () => {
  const lines = codePageListing().split('\n');
  it('is one line per page, default first, with x3270\'s menu labels', () => {
    expect(lines).toHaveLength(32);
    expect(lines[0]).toBe('bracket  Bracket (CP 037, modified) (default)');
    expect(lines).toContain('cp037  U.S. English (CP 037)');
    expect(lines).toContain('cp870  Polish (CP 870); Slovenian (CP 870)');
    expect(lines).toContain('cp1140  Euro>U.S. English (CP 1140)');
    expect(lines).toContain('cp803  (no menu entry)');
  });
```

Add `codePageListing` to the import from `'../src/codepageFlag.js'`.

In `packages/frontend/test/identity.test.ts`, change the line-24 expectation to:

```ts
    expect(t).toContain('Code pages: 32 (default bracket; -codepage help lists them)');
```

And add a test beside the existing `answerInfoFlag` tests in that file:

```ts
  it('answers -codepage help (and -charset help) anywhere in argv with the listing, exit 0', () => {
    for (const argv of [['-codepage', 'help'], ['host', '-charset', 'help'], ['-model', '3', '-codepage', 'HELP']]) {
      let out = '';
      expect(answerInfoFlag(argv, 'cli', 'USAGE', (s) => { out += s; })).toBe(0);
      expect(out.split('\n')[0]).toBe('bracket  Bracket (CP 037, modified) (default)');
    }
    expect(answerInfoFlag(['-codepage', 'german'], 'cli', 'USAGE', () => {})).toBeUndefined();
  });
```

Make sure `answerInfoFlag` is imported in that file (it may import only `infoFlag` and `versionText`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run packages/frontend/test/codepageFlag.test.ts packages/frontend/test/identity.test.ts`
Expected: FAIL, because `codePageListing` is missing and the messages are old.

- [ ] **Step 3: Implement.** In `packages/frontend/src/codepageFlag.ts`:

```ts
import { resolveCodePage, CODE_PAGES, CODE_PAGE_MENU, DEFAULT_CODE_PAGE, type CodePage } from '@tn3270/core';

/**
 * `-codepage NAME` / `-charset NAME` (x3270.c:156, :159), shared by every front end. The error
 * factory is injected because each front end has its own `UsageError`, as `takeTlsFlag` does.
 * The message puts the remedy first, so a truncated line still says what to type. With 32 pages
 * the remedy is `-codepage help`, not the list itself.
 */
export function codePageFlag(
  flag: string, value: string | undefined, usageError: (m: string) => Error,
): CodePage {
  if (value === undefined) throw usageError(`${flag} needs a value; -codepage help lists them`);
  try {
    return resolveCodePage(value);
  } catch (e) {
    throw usageError(`${flag}: ${(e as Error).message}`);
  }
}

/** `-codepage help`'s output: each canonical page with x3270's menu labels, the default first. */
export function codePageListing(): string {
  return [...CODE_PAGES.keys()].map((name) => {
    const labels = CODE_PAGE_MENU.filter((m) => m.name === name).map((m) => m.label);
    const shown = labels.length > 0 ? labels.join('; ') : '(no menu entry)';
    return `${name}  ${shown}${name === DEFAULT_CODE_PAGE.name ? ' (default)' : ''}`;
  }).join('\n');
}
```

In `packages/core/src/codepage.ts`, re-export the menu:

```ts
export { MENU as CODE_PAGE_MENU } from './codepages/index.js';
```

In `packages/frontend/src/identity.ts`:
- Replace the `pages` line and the `Code pages:` line in `versionText` with
  ``const pages = `${CODE_PAGE_NAMES.length} (default ${DEFAULT_CODE_PAGE.name}; -codepage help lists them)`;``
  and `` `Code pages: ${pages}` ``.
- In `answerInfoFlag`, before the existing `infoFlag(argv)` call, add:

```ts
  // `-codepage help` / `-charset help`, anywhere in argv: with 32 pages a usage error cannot list
  // them, so the remedy it names is this. Answered before parsing, like --help.
  const i = argv.findIndex((a, k) => (a === '-codepage' || a === '-charset') && argv[k + 1]?.toLowerCase() === 'help');
  if (i >= 0) {
    write(`${codePageListing()}\n`);
    return 0;
  }
```

with `import { codePageListing } from './codepageFlag.js';`. Export `codePageListing` from `packages/frontend/src/index.ts`, next to `codePageFlag`.

- [ ] **Step 4: Run the frontend tests**

Run: `npx vitest run packages/frontend`
Expected: PASS.

- [ ] **Step 5: Check every front end answers it.** All four call `answerInfoFlag` first, at `cli/src/main.ts:239`, `gui/src/main.ts:519`, `tui/src/main.ts:375` and in `web/src/main.ts`. Confirm the web one with `command grep -n answerInfoFlag packages/web/src/main.ts`. If any front end does not call it before parsing, wire it the way the others do and add a test in that package. Then:

```bash
npm run build >/dev/null && node packages/cli/dist/main.js -codepage help | head -3; echo "exit $?"
```

Expected: three listing lines, the first `bracket  Bracket (CP 037, modified) (default)`, then `exit 0`.

- [ ] **Step 6: Commit**

```bash
git add packages/frontend packages/core/src/codepage.ts
git commit -m "frontend: -codepage help lists the 32 pages with x3270's labels; the flag's messages point to it

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 6: `-sbcscgcsgid`

**Files:**
- Modify: `packages/frontend/src/codepageFlag.ts`, `packages/frontend/src/index.ts`, `packages/frontend/src/prefs.ts`
- Modify: `packages/cli/src/main.ts`, `packages/gui/src/args.ts`, `packages/tui/src/args.ts`, `packages/web/src/args.ts`
- Test: `packages/frontend/test/codepageFlag.test.ts`, and each front end's args test file (find it with `ls packages/<fe>/test | command grep -i args`; the CLI's parser tests are in `packages/cli/test/main.test.ts`)

- [ ] **Step 1: Write the failing frontend tests** (append to `codepageFlag.test.ts`):

```ts
describe('-sbcscgcsgid', () => {
  it('parses as x3270\'s set_cgcsgid does', () => {
    expect(sbcsCgcsgidFlag('-sbcscgcsgid', '1140', err)).toBe(0x02b90474);
    expect(sbcsCgcsgidFlag('-sbcscgcsgid', '0x02b70474', err)).toBe(0x02b70474);
  });

  it('refuses a missing or bad value, remedy first', () => {
    expect(() => sbcsCgcsgidFlag('-sbcscgcsgid', undefined, err))
      .toThrow('usage: -sbcscgcsgid needs a number, e.g. -sbcscgcsgid 1140 or 0x02b70474');
    expect(() => sbcsCgcsgidFlag('-sbcscgcsgid', '0', err))
      .toThrow("usage: -sbcscgcsgid takes a nonzero number up to 0xffffffff, e.g. 1140 or 0x02b70474 (got '0')");
  });

  it('withSbcsCgcsgid: the override applies to the chosen page, or to the default', () => {
    expect(withSbcsCgcsgid(undefined, undefined)).toBeUndefined();
    expect(withSbcsCgcsgid(cp037, undefined)).toBe(cp037);
    const v = withSbcsCgcsgid(cp037, 0x02b70474)!;
    expect([v.name, v.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    const d = withSbcsCgcsgid(undefined, 0x02b70474)!;
    expect([d.name, d.cgcsgid]).toEqual(['bracket', 0x02b70474]);
  });
});
```

Import `sbcsCgcsgidFlag, withSbcsCgcsgid`.

- [ ] **Step 2: Run to see it fail**, then implement in `codepageFlag.ts`:

```ts
/** `-sbcscgcsgid N`: x3270's sbcsCgcsgid resource (codepage.c:152-154), parsed as set_cgcsgid does. */
export function sbcsCgcsgidFlag(
  flag: string, value: string | undefined, usageError: (m: string) => Error,
): number {
  if (value === undefined) throw usageError(`${flag} needs a number, e.g. ${flag} 1140 or 0x02b70474`);
  const n = parseCgcsgid(value);
  if (n === undefined) {
    throw usageError(`${flag} takes a nonzero number up to 0xffffffff, e.g. 1140 or 0x02b70474 (got '${value}')`);
  }
  return n;
}

/**
 * The page a session gets: the chosen one (or the default) with the override's CGCSGID. Undefined
 * when neither was given, so callers keep passing "absent" as they do today.
 */
export function withSbcsCgcsgid(page: CodePage | undefined, override: number | undefined): CodePage | undefined {
  if (override === undefined) return page;
  return (page ?? DEFAULT_CODE_PAGE).withCgcsgid(override);
}
```

(`parseCgcsgid` is from `@tn3270/core`.) Export both from `frontend/src/index.ts`. Run: `npx vitest run packages/frontend/test/codepageFlag.test.ts`, expected PASS.

- [ ] **Step 3: The preference key.** In `packages/frontend/src/prefs.ts`, add to `COMMON` after `codepage`:

```ts
  { key: 'sbcscgcsgid', flag: '-sbcscgcsgid', type: 'string' },
```

and add `'-sbcscgcsgid'` to `VALUE_FLAGS`. If `packages/frontend/test/prefs.test.ts` pins the key list, update it there and say so.

- [ ] **Step 4: Each front end's parser.** For each of the CLI, GUI and TUI:
  1. Add `sbcsCgcsgid?: number;` to the args interface, documented as `/** -sbcscgcsgid N: x3270's sbcsCgcsgid; folded into codePage by withSbcsCgcsgid at the end of parsing. */`.
  2. Add a case beside `-codepage`:

     ```ts
           case '-sbcscgcsgid':
             args.sbcsCgcsgid = sbcsCgcsgidFlag(flag, value, (m) => new UsageError(m));
             i++;
             break;
     ```

     (Use whatever the surrounding cases use for the flag and value variable names and the index step; the web parser's style is `codePage = codePageFlag(a, args[i + 1], …); i += 1; continue;`.)
  3. Just before the parser's `return args;` (CLI `main.ts:183`, GUI `args.ts:344`, TUI `args.ts:309`), fold the override in:

     ```ts
       const page = withSbcsCgcsgid(args.codePage, args.sbcsCgcsgid);
       if (page !== undefined) args.codePage = page;
     ```

  4. Add `[-sbcscgcsgid N]` after `[-codepage|-charset NAME]` in the usage string.

  For the web gateway (`web/src/args.ts`): a local `let sbcsCgcsgid: number | undefined;`, the case, and in the returned object `...(codePage === undefined && sbcsCgcsgid === undefined ? {} : { codePage: withSbcsCgcsgid(codePage, sbcsCgcsgid)! })` in place of the existing `codePage` spread. Add the usage text too.

  The GUI keeps `args.sbcsCgcsgid` after folding: part 3's menu needs it.

- [ ] **Step 5: One parser test per front end.** In each front end's args test file, beside its existing `-codepage` test, add (adapting the parse function's name):

```ts
  it('-sbcscgcsgid overrides the page\'s CGCSGID, before or after -codepage', () => {
    for (const argv of [['-sbcscgcsgid', '0x02b70474', '-codepage', 'cp037', 'h'], ['-codepage', 'cp037', '-sbcscgcsgid', '0x02b70474', 'h']]) {
      const a = parseArgs(argv);
      expect([a.codePage?.name, a.codePage?.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    }
    expect(parseArgs(['-sbcscgcsgid', '1140', 'h']).codePage?.name).toBe('bracket');
    expect(() => parseArgs(['-sbcscgcsgid', 'x', 'h'])).toThrow(/-sbcscgcsgid takes/);
  });
```

Use the file's own host argument and parse function. The web parser may need `-port` or other required flags; copy them from its existing `-codepage` test.

- [ ] **Step 6: Run all four packages' tests and the typecheck**

Run: `npx vitest run packages/frontend packages/cli packages/gui packages/tui packages/web && npm run typecheck`
Expected: PASS, except `gui/test/about.test.ts` if it already failed in Task 4.

- [ ] **Step 7: Commit**

```bash
git add packages/frontend packages/cli packages/gui packages/tui packages/web
git commit -m "-sbcscgcsgid in all four front ends and the preferences: x3270's sbcsCgcsgid override

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 7: NEW-ENVIRON `CHARSET` and `KBDTYPE`

**Files:**
- Modify: `packages/core/src/session.ts` (around lines 875-892, the `CODEPAGE` block)
- Test: `packages/core/test/session.test.ts` (the `describe('NEW-ENVIRON CODEPAGE', …)` block, line ~1600)

- [ ] **Step 1: Write the failing tests.** In `session.test.ts`, rename the describe to `'NEW-ENVIRON CODEPAGE, CHARSET and KBDTYPE'`. Generalise its helper so it reads any variable, and so it can tell whether a variable is absent:

```ts
  /** The value the session sends for `name` when a host asks for every variable; undefined if not sent. */
  async function varSent(name: string, opts: Partial<SessionOptions>): Promise<string | undefined> {
    const { session, conn } = newSession({ devname: 'foo===', ...opts });
    await session.connect('localhost', 3270);
    conn.host(T.IAC, T.DO, O.NEW_ENVIRON);
    // An empty SEND means "every variable" (parseEnvironSend), as four real traces send.
    conn.host(T.IAC, T.SB, O.NEW_ENVIRON, 1 /* SEND */, T.IAC, T.SE);
    const sent = conn.sent;
    const key = [...a(name), 1 /* VALUE */];
    for (let i = 0; i + key.length <= sent.length; i++) {
      if (key.every((b, k) => sent[i + k] === b)) {
        let v = '';
        for (let j = i + key.length; sent[j]! >= 0x20 && sent[j]! < 0x7f; j++) v += String.fromCharCode(sent[j]!);
        return v;
      }
    }
    return undefined;
  }
  const codepageSent = (opts: Partial<SessionOptions>) => varSent('CODEPAGE', opts);
```

Keep the three existing tests on `codepageSent`. Add:

```ts
  it('sends CHARSET 697 and KBDTYPE USB at the default (telnet_new_environ.c:263-269)', async () => {
    expect(await varSent('CHARSET', {})).toBe('697');
    expect(await varSent('KBDTYPE', {})).toBe('USB');
  });

  it('sends cp1140\'s GCSGID 695 and CPGID 1140, and cp273\'s KBDTYPE AGB', async () => {
    expect(await varSent('CHARSET', { codePage: resolveCodePage('cp1140') })).toBe('695');
    expect(await varSent('CODEPAGE', { codePage: resolveCodePage('cp1140') })).toBe('1140');
    expect(await varSent('KBDTYPE', { codePage: resolveCodePage('german') })).toBe('AGB');
  });

  it('follows -sbcscgcsgid (a withCgcsgid variant)', async () => {
    const v = cp037.withCgcsgid(0x02b70474);
    expect([await varSent('CHARSET', { codePage: v }), await varSent('CODEPAGE', { codePage: v })]).toEqual(['695', '1140']);
  });

  it('omits KBDTYPE for a page without one', async () => {
    expect(await varSent('KBDTYPE', { codePage: new CodePage('x', CP037_TO_UNICODE, 37) })).toBeUndefined();
  });

  it('sends them in x3270\'s order, CODEPAGE, CHARSET, KBDTYPE, after IBMAPPLID', async () => {
    const { session, conn } = newSession({ devname: 'foo===' });
    await session.connect('localhost', 3270);
    conn.host(T.IAC, T.DO, O.NEW_ENVIRON);
    conn.host(T.IAC, T.SB, O.NEW_ENVIRON, 1, T.IAC, T.SE);
    const text = String.fromCharCode(...conn.sent);
    const at = ['IBMAPPLID', 'CODEPAGE', 'CHARSET', 'KBDTYPE'].map((n) => text.indexOf(n));
    expect(at.every((p) => p >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
  });
```

Add `resolveCodePage` to the `'../src/codepage.js'` import.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run packages/core/test/session.test.ts -t "NEW-ENVIRON CODEPAGE, CHARSET"`
Expected: the new tests FAIL; the old three pass.

- [ ] **Step 3: Implement.** In `session.ts`, replace the `CHARSET` and `KBDTYPE` comment paragraphs and the `cpgid` lines with:

```ts
        // CODEPAGE, CHARSET and KBDTYPE, in x3270's order (telnet_new_environ.c:248-279):
        // CODEPAGE is the CGCSGID's low half, `%03d` under 100 else `%d`; CHARSET its high half
        // (GCSGID), which x3270 always has because a 16-bit CGCSGID gets DEFAULT_CGEN 0x02b9
        // (codepage.c:72) -- so the default sends CHARSET=697. KBDTYPE is the page's keyboard
        // type from x3270's table (codepage.c:151), `USB` at the default. x3270's environment
        // overrides for all three (getenv, NO_CODEPAGE) are not copied: nothing here reads them.
        const page = this.codePage;
        const cpgid = page.cgcsgid & 0xffff;
        m.set('CODEPAGE', cpgid < 100 ? String(cpgid).padStart(3, '0') : String(cpgid));
        m.set('CHARSET', String((page.cgcsgid >>> 16) & 0xffff));
        if (page.kybdtype !== undefined) m.set('KBDTYPE', page.kybdtype);
```

`this.codePage` is the field Task 9 introduces. Add it now so this compiles:

```ts
  /** The session's code page: the screen's, the keyboard's and the host's. `setCodePage` replaces it (Task 9). */
  private codePage: CodePage;
```

assigned in the constructor before the `Screen` is built, as `this.codePage = opts.codePage ?? DEFAULT_CODE_PAGE;`.

Also correct the parity row: in `docs/parity/checklist.yaml`, row `new-environ`, change the gap's last clause `CHARSET and KBDTYPE are never sent` to `x3270's getenv overrides of CODEPAGE, CHARSET and KBDTYPE are not copied`. Then run `node scripts/parity.mjs render` and check that `docs/parity.md` changed only in that row.

- [ ] **Step 4: Run**

Run: `npx vitest run packages/core/test/session.test.ts packages/core/test/newenviron.test.ts packages/core/test/parity.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/session.ts packages/core/test/session.test.ts docs/parity/checklist.yaml docs/parity.md
git commit -m "core: NEW-ENVIRON sends CHARSET and KBDTYPE as x3270 does -- 697 and USB at the default

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 8: The Character Sets query reply

**Files:**
- Modify: `packages/core/src/constants.ts` (`Qcode`), `packages/core/src/queryreply.ts`, `packages/core/src/session.ts` (~line 2001)
- Test: `packages/core/test/queryreply.test.ts`, `packages/core/test/dftSession.test.ts`

The 5 tests this breaks (measured 2026-12-04, with a 0x85 unit added to `DEFAULT_CAPABILITIES`):
- `query reply > sends exactly the five units we honor`
- `query reply > declares unit lengths that walk exactly to the end of the record`
- `query reply > derives the Summary QCODE list from the capability list itself`
- `Query List selection > returns all five units a plain Query asks for`
- `the DDM advertisement through a Session > adds DDM as its own unit AND to the summary, changing nothing else`

- [ ] **Step 1: The QCODE.** In `constants.ts`'s `Qcode`, between `USABLE_AREA` and `COLOR`:

```ts
  /**
   * Character Sets. Table 6-1 lists it as returned for a Query; x3270's 3270ds.h QR_CHARSETS 0x85,
   * built by do_qr_charsets (Common/sf.c:822-897).
   */
  CHARACTER_SETS: 0x85,
```

Before writing "Table 6-1", check the manual text the repo cites (`pages.txt`; `command grep -rn "pages.txt" packages/core/src/constants.ts | head -2` shows where it lives). Find the Character Sets row and cite its line, as the neighbouring entries do. If you can't find it, cite x3270 only and say so in your report.

- [ ] **Step 2: Update the five tests to the new truth, and add the unit's own tests.** In `queryreply.test.ts`:
  - `'sends exactly the five units we honor'` becomes `'sends exactly the six units we honor'`: `toHaveLength(6)`, `new Array(6)`, and the QCODE list `[SUMMARY, USABLE_AREA, CHARACTER_SETS, COLOR, HIGHLIGHTING, IMPLICIT_PARTITION]`. Add a line to its comment: `SIX since 15c: Character Sets, which x3270 always sends (sf.c:85).`
  - `'declares unit lengths…'`: lengths `[10, 23, 27, 38, 15, 17]`, since Summary grows by one byte and Character Sets is 4 + 23. The Color and Highlighting index checks move from `[2]`/`[3]` to `[3]`/`[4]`. Update the comment's size list.
  - `'derives the Summary QCODE list…'`: add `Qcode.CHARACTER_SETS` after `USABLE_AREA` in the expected list.
  - `'returns all five units a plain Query asks for'` becomes `'…all six…'`, with `CHARACTER_SETS` added.

  Then add:

```ts
describe('the Character Sets unit (do_qr_charsets, sf.c:822-897, single-byte case)', () => {
  it('is x3270\'s bytes for the default page, CGCSGID 0x02b90025', () => {
    expect(unitBody(buildQueryReply(DEFAULT_CAPABILITIES, GEOMETRY), Qcode.CHARACTER_SETS)).toEqual([
      0x82, 0x00,             // flags: GE, CGCSGID present; more flags
      0x09, 0x0c,             // SDW, SDH: canned 3279-2 (sf.c:54-55)
      0x00, 0x00, 0x00, 0x00, // no load PS
      0x07,                   // DL
      0x00, 0x10, 0x00,       // SET 0: non-loadable, single-plane, single-byte, no compare; LCID 0
      0x02, 0xb9, 0x00, 0x25, // CGCSGID
      0x01, 0x00, 0xf1,       // SET 1, flags, LCID 0xf1
      0x03, 0xc3, 0x01, 0x36, // CGCSGID: 3179-style APL2
    ]);
  });

  it('withCharacterSets replaces the unit\'s CGCSGID, in place', () => {
    const caps = withCharacterSets(DEFAULT_CAPABILITIES, 0x02b70474);
    expect(caps.map((c) => c.qcode)).toEqual(DEFAULT_CAPABILITIES.map((c) => c.qcode));
    expect(unitBody(buildQueryReply(caps, GEOMETRY), Qcode.CHARACTER_SETS).slice(12, 16))
      .toEqual([0x02, 0xb7, 0x04, 0x74]);
  });

  it('withCharacterSets inserts it in ascending position when the base lacks it', () => {
    const base = DEFAULT_CAPABILITIES.filter((c) => c.qcode !== Qcode.CHARACTER_SETS);
    expect(withCharacterSets(base, 0x02b90025).map((c) => c.qcode))
      .toEqual(DEFAULT_CAPABILITIES.map((c) => c.qcode));
  });
});
```

Import `withCharacterSets` from `'../src/queryreply.js'`.

  In `dftSession.test.ts`, the DDM test's expected lists become `[0x80, 0x81, 0x85, 0x86, 0x87, 0xa6]` and `[0x80, 0x81, 0x85, 0x86, 0x87, 0x95, 0xa6]`. Update the measured numbers in its comment: Summary 10 and 11, plus `0x85(27)`. Then move `queryReplyBytes` from inside its `describe` to module scope, unchanged, and add a new describe at the end of the file:

```ts
describe('the Character Sets unit through a Session', () => {
  const cgcsgidIn = async (opts: Partial<SessionOptions>): Promise<number[]> =>
    replyUnits(await queryReplyBytes(opts)).find((u) => u.qcode === Qcode.CHARACTER_SETS)!.body.slice(12, 16);

  it('carries the session page\'s CGCSGID', async () => {
    expect(await cgcsgidIn({})).toEqual([0x02, 0xb9, 0x00, 0x25]);
    expect(await cgcsgidIn({ codePage: resolveCodePage('cp1140') })).toEqual([0x02, 0xb7, 0x04, 0x74]);
    expect(await cgcsgidIn({ codePage: resolveCodePage('german') })).toEqual([0x02, 0xb9, 0x01, 0x11]);
  });
});
```

`replyUnits` already undoubles IAC. Import `resolveCodePage` from `'../src/codepage.js'`.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run packages/core/test/queryreply.test.ts packages/core/test/dftSession.test.ts`
Expected: FAIL. The unit doesn't exist yet and `withCharacterSets` is missing.

- [ ] **Step 4: Implement in `queryreply.ts`**, after `ddmCapability`/`withDdm`:

```ts
/**
 * Character Sets (QCODE 0x85): the single-byte form of x3270's do_qr_charsets (Common/sf.c:822-897).
 * x3270 always sends it; we did not until 15c, so a host had no CGCSGID from us at all. SET 0 is
 * the session page's CGCSGID; SET 1 is the APL set our Graphic Escape draws (CGCSGID X'03C30136',
 * "3179-style APL2", sf.c:878-881). SDW/SDH are x3270's canned 3279-2 cell, 9x12 (sf.c:54-55).
 * The DBCS form (flags 0x8e, DL 11, SET 0x80) is out of scope with DBCS.
 */
export function characterSetsCapability(cgcsgid: number): Capability {
  return {
    qcode: Qcode.CHARACTER_SETS,
    returnedForQuery: true,
    params: () => [
      0x82, 0x00,                       // flags: GE, CGCSGID present; more flags
      0x09, 0x0c,                       // SDW, SDH
      0x00, 0x00, 0x00, 0x00,           // no load PS
      0x07,                             // DL: 7-byte descriptors
      0x00, 0x10, 0x00,                 // SET 0, flags, LCID 0
      (cgcsgid >>> 24) & 0xff, (cgcsgid >>> 16) & 0xff, (cgcsgid >>> 8) & 0xff, cgcsgid & 0xff,
      0x01, 0x00, 0xf1,                 // SET 1, flags, LCID 0xf1
      0x03, 0xc3, 0x01, 0x36,           // CGCSGID: APL2
    ],
  };
}

/**
 * `base` with its Character Sets unit carrying `cgcsgid`: replaced in place, or inserted in
 * ascending-QCODE position as withDdm does. The session calls it on every reply, so a page changed
 * with setCodePage reaches the host at its next Query.
 */
export function withCharacterSets(base: readonly Capability[], cgcsgid: number): readonly Capability[] {
  const unit = characterSetsCapability(cgcsgid);
  const have = base.findIndex((c) => c.qcode === unit.qcode);
  if (have >= 0) return [...base.slice(0, have), unit, ...base.slice(have + 1)];
  const at = base.findIndex((c) => c.qcode > unit.qcode);
  return at < 0 ? [...base, unit] : [...base.slice(0, at), unit, ...base.slice(at)];
}
```

`DEFAULT_CAPABILITIES` becomes:

```ts
export const DEFAULT_CAPABILITIES: readonly Capability[] = [
  summary, usableArea, characterSetsCapability(DEFAULT_CODE_PAGE.cgcsgid), color, highlighting, implicitPartition,
];
```

with `import { DEFAULT_CODE_PAGE } from './codepage.js';`. `DEFAULT_CAPABILITIES` is a `const` initialised at module load, so check that `codepage.js` does not import `queryreply.js` (it doesn't), and that `packages/core/test/module-cycles.test.ts`, if it exists, still passes. Update the module's top comment (`x3270 sends ten units; we still send five`) to say six, and name Character Sets as the one added in 15c.

In `session.ts` (~line 2001), wrap the capability list:

```ts
    const base = withCharacterSets(DEFAULT_CAPABILITIES, this.codePage.cgcsgid);
    const capabilities = this.opts.ddm !== false
      ? withDdm(base, this.dftBuffer ?? this.opts.dftBufferSize)
      : base;
```

- [ ] **Step 5: Run the core suite**

Run: `npx vitest run packages/core`
Expected: PASS. If a trace or golden test fails because it pins our query reply bytes, it pins exactly what changed. Update it to the new bytes, and list each file you updated in your report. The 2026-12-04 measurement found no such test, so one appearing means the tree has moved.

- [ ] **Step 6: Commit**

```bash
git add packages/core
git commit -m "core: the Character Sets query reply, x3270's bytes, carrying the session page's CGCSGID

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 9: `Session.setCodePage`

**Files:**
- Modify: `packages/core/src/screen.ts` (field at ~189, constructor ~202), `packages/core/src/keyboard.ts` (~33), `packages/core/src/session.ts`
- Test: `packages/core/test/session.test.ts`

- [ ] **Step 1: Write the failing test** (new describe in `session.test.ts`):

```ts
describe('setCodePage, live (x3270 changes the page without reconnecting)', () => {
  it('moves the screen\'s reading, the keyboard, the snapshot and the query reply together', async () => {
    const { session, conn } = newSession({});
    await session.connect('localhost', 3270);
    conn.negotiate();
    const german = resolveCodePage('german');
    let screens = 0;
    session.on('screen', () => { screens++; });
    session.setCodePage(german);
    expect(screens).toBe(1);
    expect(session.screen.snapshot().codePage).toBe('cp273');
    // The screen keeps its bytes; only the reading changes. 0x4A is ¢ in bracket, Ä in cp273.
    session.screen.setChar(0, 0x4a);
    expect(session.screen.snapshot().codePage).toBe('cp273');
    expect(resolve(session.screen.snapshot()).rows[0]!.text[0]).toBe('Ä');
    // The keyboard encodes through it.
    session.screen.setFieldAttribute(1, 0x00);
    session.screen.cursor = 2;
    session.keyboard.type('Ä');
    expect(session.screen.cellAt(2).ebcdic).toBe(0x4a);
  });
});
```

Every API in this test is a guess: `session.on`, `session.screen`, `session.keyboard`, `setChar`, `resolve(...).rows[0].text` and `setFieldAttribute`. Before running it, read `session.test.ts` and `default-codepage.test.ts` for how they reach the screen, keyboard and resolved text, and use those exact forms. The four assertions are what matter. Add a fifth assertion that the next Query reply carries `0x02b90111`, reusing Task 8's `cgcsgidIn` pattern; if that helper lives in `dftSession.test.ts`, put this test there instead.

- [ ] **Step 2: Run to see it fail**, expecting `setCodePage is not a function`.

- [ ] **Step 3: Implement**
  - `screen.ts`: `private codePage: CodePage;` (drop `readonly`), and

    ```ts
      /** Read every cell through another page from now on; the bytes are unchanged (x3270 keeps ea_buf). */
      setCodePage(page: CodePage): void { this.codePage = page; }
    ```

  - `keyboard.ts`: change the constructor parameter `private readonly codePage` to `private codePage`, and add the same `setCodePage` method.
  - `session.ts`: the constructor passes `this.codePage` to `Screen`, in place of `opts.codePage`, in both branches (lines ~551 and ~561), and to `Keyboard` (~570). Then add:

    ```ts
      /**
       * Change the host code page now, connected or not (x3270's Options -> Code Page). The screen
       * re-reads its bytes, typing encodes through the new page, and the next Query reply carries its
       * CGCSGID. NEW-ENVIRON is not re-sent: x3270 answers it once, at negotiation.
       */
      setCodePage(page: CodePage): void {
        this.codePage = page;
        this.screen.setCodePage(page);
        this.keyboard.setCodePage(page);
        this.emit('screen');
      }
    ```

  - `command grep -n "opts.codePage" packages/core/src/session.ts` must now print nothing: every read goes through `this.codePage`.

- [ ] **Step 4: Run** `npx vitest run packages/core`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "core: Session.setCodePage -- screen, keyboard, snapshot and query reply move together

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 10: About in x3270's format

**Files:**
- Modify: `packages/gui/src/about.ts` (lines 8, 40), `packages/gui/src/main.ts` (~1424)
- Test: `packages/gui/test/about.test.ts`

- [ ] **Step 1: Write the failing test.** In `about.test.ts`, change the fixture's `codePage` to `{ name: 'bracket', hostCodePage: '37', cgcsgid: 0x02b90025 }`, and the assertion at line 20 to:

```ts
    expect(t).toContain('Code page: bracket (37)');
    expect(t).toContain('SBCS CGCSGID: GCSGID 697, CPGID 37');
```

with the test renamed `'has the configuration, with the code page and its CGCSGID as x3270 prints them (about.c:389-399)'`.

- [ ] **Step 2: Run to see it fail.** Then implement. `about.ts`: the type becomes `{ readonly name: string; readonly hostCodePage: string; readonly cgcsgid: number }`, and the one line becomes two:

```ts
    `  Code page: ${config.codePage.name} (${config.codePage.hostCodePage})`,
    `  SBCS CGCSGID: GCSGID ${(config.codePage.cgcsgid >>> 16) & 0xffff}, CPGID ${config.codePage.cgcsgid & 0xffff}`,
```

In `main.ts` (~1424): `codePage: { name: page.name, hostCodePage: page.hostCodePage, cgcsgid: page.cgcsgid },`.

- [ ] **Step 3: Run** `npx vitest run packages/gui`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/gui
git commit -m "gui: About shows the code page and SBCS CGCSGID as x3270's About does

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 11: Docs, and the full gate

**Files:**
- Modify: `README.md` (flag table row ~1098, usage line ~633, the flags lists ~228 and ~1416, *Staging* 15c ~1612)
- Modify: `docs/parity/checklist.yaml` (row `code-page`), then render `docs/parity.md`
- Modify: `docs/HANDOFF.md` (header and a new START HERE entry)

- [ ] **Step 1: README.**
  - The `-codepage NAME` row (~1098) becomes: "the host code page (alias `-charset`): any of x3270's 32 single-byte pages by name or alias (`german`, `uk-euro`, `1047`, …); `-codepage help` lists them. `bracket`, x3270's default and ours, has `[` `]` at 0xAD/0xBD; pick `cp037` if a host shows Ý and ¨ where you typed brackets."
  - Add a row: "`-sbcscgcsgid N` | the CGCSGID reported to the host (NEW-ENVIRON and the Character Sets query reply) in place of the page's own: decimal or `0x` hex; a 16-bit value gets x3270's `0x02b9` high half."
  - Add `[-sbcscgcsgid N]` to the usage line (~633), and `-sbcscgcsgid` to the two flag lists.
  - *Staging* 15c (~1612): after the existing text, add "**Part 1 (core) done:** all 32 pages, `-codepage help`, `-sbcscgcsgid`, the Character Sets query reply, and NEW-ENVIRON's `CHARSET` and `KBDTYPE`. The canvas still draws only `3270cg-1a`'s characters correctly (part 2); the TUI already shows every page."

- [ ] **Step 2: Parity.** In `checklist.yaml`'s `code-page` row:
  - **`gui`:** replace the "picks bracket or cp037 … for them" clause with "picks any of x3270's 32 single-byte pages and takes all of its aliases (Common/unicode.c:376-424, generated from the vendored source by packages/core/tools/gen-codepages.mjs), the all-digits cp prefix (:791-793); an unknown name is a usage error naming -codepage help". Replace the NEW-ENVIRON sentence with "NEW-ENVIRON sends CODEPAGE, CHARSET and KBDTYPE, and the Character Sets query reply the full CGCSGID; -sbcscgcsgid overrides it".
  - **`gap`:** "no Options → Code Page menu (15c part 3); the canvas draws only 3270cg-1a's characters, so 870, 875, 880, 1026, 1123, 1158, 1160, 424 and 803 show solid boxes (15c part 2); the ascii transfer remap (15c part 4)". Keep the live-witness sentence.
  - **`evidence.code`:** add `packages/core/tools/gen-codepages.mjs` and `packages/core/src/queryreply.ts`. **`evidence.tests`:** add `packages/core/test/codepagesGenerated.test.ts` and `packages/core/test/x3270Tables.test.ts`.
  - `status` stays `partial`.

  Then run `node scripts/parity.mjs render && node scripts/parity.mjs check && node scripts/parity.mjs gate`. Expected: render and check succeed, and the gate prints `FAIL, 96 blocking`, unchanged, since the row stays partial. Copy the gate's exact output line into your report.

- [ ] **Step 3: HANDOFF.** Fix the stale header: host-list was merged (`f287b93`). Add a START HERE entry: "15c code pages, part 1 (core), built on `code-pages-core`". Name the spec and this plan, the suite count, the gate, the two defects found (no Character Sets reply; `CHARSET`/`KBDTYPE` never sent), and next: review, live checks 1-2, merge, then part 2's plan.

- [ ] **Step 4: The full gate**

```bash
npm run build && npm run typecheck && npx vitest run
```

Expected: build and typecheck clean, and every test passing. The suite was 4835 passed and 1 skipped before this branch. Record the new count in HANDOFF.

- [ ] **Step 5: Commit**

```bash
git add README.md docs
git commit -m "docs: 15c part 1 -- README flags, parity row, HANDOFF

Generated with AI

Co-Authored-By: SLAC AI"
```

---

### Task 12: Mutation pass

ONE agent in the checkout. **Commit everything before starting.** Each mutation is reverted with `git checkout -- <file>`, which would also wipe uncommitted work.

- [ ] **Step 1: Apply each mutation alone, run the named tests, and record whether a test failed. Then revert.**

| # | mutation | must fail |
|---|---|---|
| 1 | `withDefaultCgen`: `DEFAULT_CGEN \| cgcsgid` → `cgcsgid` | `codepage.test.ts`, `session.test.ts` (CHARSET) |
| 2 | `parseCgcsgid`: drop the octal branch | `codepage.test.ts` (`045`) |
| 3 | `resolveCodePage`: drop the `ALIASES.get` lookup | `codepage.test.ts` |
| 4 | `gen-codepages.mjs` `fullTable`: `0x0020` → `0x0000` | `codepagesGenerated.test.ts` |
| 5 | `gen-codepages.mjs`: skip the cp037 agreement check | `codepagesGenerated.test.ts` (the refusal test) |
| 6 | `x3270-tables.mjs` `parseCharsetList`: ignore `#ifdef X3270_DBCS` | `x3270Tables.test.ts` |
| 7 | `session.ts`: `>>> 16` → `>>> 8` for CHARSET | `session.test.ts` |
| 8 | `session.ts`: drop the KBDTYPE line | `session.test.ts` |
| 9 | `characterSetsCapability`: `0x82` → `0x80` | `queryreply.test.ts` |
| 10 | `session.ts` capabilities: `this.codePage.cgcsgid` → `DEFAULT_CODE_PAGE.cgcsgid` | `dftSession.test.ts` (Character Sets through a Session) |
| 11 | `setCodePage`: drop `this.keyboard.setCodePage(page)` | the setCodePage test |
| 12 | `setCodePage`: drop `this.emit('screen')` | the setCodePage test |
| 13 | `withSbcsCgcsgid`: return `page` always | `codepageFlag.test.ts` |
| 14 | `answerInfoFlag`: `argv[k + 1]?.toLowerCase()` → `argv[k + 1]` | `identity.test.ts` (`HELP`) |
| 15 | One front end's parser: drop the fold before `return args` | that front end's `-sbcscgcsgid` test |

- [ ] **Step 2: For any mutation that SURVIVES,** write the missing test, check it fails under the mutation, revert the mutation, and commit the test. Record all 15 results in HANDOFF's entry: `mutation, test that killed it`.

---

### Task 13: Live checks (with the user; hosts must be up)

These run against hosts the user brings up. Ask before starting. Record each in `docs/live-testing.md`, under a new heading `15c part 1: code pages (core) against VM/370, TK5 and pubvm.org — <date>`.

- [ ] **Step 1: Logon check.** With the CLI and a trace (`-trace` or the repo's usual tracing; see `docs/live-testing.md`), log on to VM/370, TK5 and pubvm.org with `-devname foo===` so NEW-ENVIRON is negotiated. For each host, record:
  1. It logs on, and CMS / ISPF / the pubvm banner work as before.
  2. The trace shows the Query reply's 0x85 unit with `02 b9 00 25`.
  3. If the host sends NEW-ENVIRON SEND: `CODEPAGE 037`, `CHARSET 697`, `KBDTYPE USB` in the answer.

  If any host now refuses or misbehaves, stop. Report it to the user before going on, since the Character Sets reply is the likeliest cause.
- [ ] **Step 2: VM/370, `-codepage german`, binary.** With the CLI:
  1. Type `ÄÖÜß[]{}` into a new CMS file (`XEDIT` does not exist here; use `EDIT`, per the vm370-editors note).
  2. Fetch the file with a **binary** receive and hexdump it.
  3. Expected bytes, from cp273's table: `4a e0 5a a1 63 fc 43 dc`. Derive each from `packages/core/src/codepages/cp273.ts` before running, and write down your derivation, so the comparison is against the table, not against memory.
- [ ] **Step 3: Commit the live-testing entry and the parity row's live note.** The row stays partial until parts 2-4.

---

## Self-review (done while writing)

- **Spec coverage, section 1:**
  - Tables: Tasks 2-3. Names: Tasks 4-5. CGCSGID and `-sbcscgcsgid`: Tasks 4 and 6.
  - NEW-ENVIRON: Task 7. Character Sets: Task 8. Live change: Task 9.
  - "Everywhere": Task 5 (help, messages) and Task 6 (usage text); README in Task 11.
  - About: Task 10, moved here by amendment 7.
  - Live checks 1 and 2's binary steps: Task 13.
  - Parts 2-4 are out of this plan.
- **Placeholders:** Task 9's test names APIs the plan could not confirm. It says so and tells the implementer how to find the real ones. Every other code step is complete code.
- **Names used across tasks:** `parseCgcsgid`, `withCgcsgid`, `DEFAULT_CGEN`, `CODE_PAGE_MENU`, `codePageListing`, `sbcsCgcsgidFlag`, `withSbcsCgcsgid`, `characterSetsCapability`, `withCharacterSets`, `Qcode.CHARACTER_SETS`, `this.codePage`, `setCodePage`, `hostCodePage` and `kybdtype` are the same in every task.
