import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE_PAGES } from '@tn3270/core';
import { parseBdf } from '../src/bdf.js';
import { unicodeToCg } from '../src/uni2cg.js';
import { THAI_HI, THAI_LO } from '../tools/subset-unifont.mjs';

/**
 * The seven donor BDFs (spec section 2, "Donor glyphs"; plan Task 3): Terminus 4.49.1's six
 * files, vendored unmodified, and a generated Thai-block subset of GNU Unifont 18.0.02. These are
 * never read by FONT_NAMES/the seven x3270 fonts' own tests (bake.test.ts, fontLicence.test.ts's
 * VENDORED table) -- this file is the one place their own shapes are checked.
 */
const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const read = (file: string) => readFileSync(join(assets, file), 'utf8');

/**
 * Recorded 2026-12-09 from Terminus Font 4.49.1 (terminus-font-4.49.1.tar.gz, sha256
 * d961c1b781627bf417f9b340693d64fc219e0113ad3a3af1a3424c7aa373ef79), copied byte for byte.
 */
const TERMINUS: readonly { file: string; width: number; height: number; bytes: number; sha256: string }[] = [
  { file: 'ter-u12n.bdf', width: 6, height: 12, bytes: 164741, sha256: '9e942cad8173fddf34fc8a784e9ec6d2d4cfb8b82363faf65f43b236fe2f5a99' },
  { file: 'ter-u14n.bdf', width: 8, height: 14, bytes: 172877, sha256: 'fb6aaad8bebe5ee824e914635b3f4e17a82f1673dea37f083e9adde285d7de32' },
  { file: 'ter-u16n.bdf', width: 8, height: 16, bytes: 181013, sha256: '5197662b22bf9f3e68d4af9f969a7fefa3edae40dd82ae969a147381130fb4ae' },
  { file: 'ter-u20b.bdf', width: 10, height: 20, bytes: 254237, sha256: '3051598391e5f7f59f09dc5aa26a97700fcbbe57ac315495878c52fc74aba500' },
  { file: 'ter-u24b.bdf', width: 12, height: 24, bytes: 281357, sha256: '759e0dbbd137d0132cee5d83b681cea1c8a656f161e04f83e121525ea4eb1824' },
  { file: 'ter-u32n.bdf', width: 16, height: 32, bytes: 335601, sha256: '5ad01972d58adfee75077e2c65ba5947e260043031664cb8ad8f98b5473b23a4' },
];

describe('the Terminus donor BDFs', () => {
  it.each(TERMINUS)('$file is the terminus-font-4.49.1 file, byte for byte (size and sha256)', ({ file, bytes, sha256 }) => {
    const data = readFileSync(join(assets, file));
    expect(data.length).toBe(bytes);
    expect(createHash('sha256').update(data).digest('hex')).toBe(sha256);
  });

  it.each(TERMINUS)("$file's cell is $width x $height, matching its ter-uNN name", ({ file, width, height }) => {
    const font = parseBdf(read(file));
    expect([font.width, font.height]).toEqual([width, height]);
  });

  it.each(TERMINUS)('$file parses with parseBdf and has glyphs', ({ file }) => {
    const font = parseBdf(read(file));
    expect(font.glyphs.size).toBeGreaterThan(0);
  });
});

describe('unifont-thai.bdf', () => {
  const font = () => parseBdf(read('unifont-thai.bdf'));

  it('parses with parseBdf', () => {
    expect(font().glyphs.size).toBeGreaterThan(0);
  });

  it('keeps the Thai block, U+0E00-U+0E7F, exactly, and nothing else', () => {
    const codes = [...font().glyphs.keys()];
    expect(codes.length).toBeGreaterThan(0);
    for (const c of codes) expect(c, `U+${c.toString(16)}`).toBeGreaterThanOrEqual(THAI_LO);
    for (const c of codes) expect(c, `U+${c.toString(16)}`).toBeLessThanOrEqual(THAI_HI);
    // The full Thai block as Unicode defines it (U+0E00-U+0E7F) is 128 code points; Unifont draws
    // a glyph -- real or a placeholder box for an unassigned one -- at every one of them.
    expect(codes).toHaveLength(THAI_HI - THAI_LO + 1);
  });

  it('keeps the source COPYRIGHT property and names the subset, source and script in a COMMENT', () => {
    const text = read('unifont-thai.bdf');
    expect(text).toContain('COPYRIGHT "Copyright (C) 1998-2026 Roman Czyborra');
    expect(text).toContain('tools/subset-unifont.mjs');
    expect(text).toContain('3a57d60d5824ee760dcfb6d3c3b0927454633addd144f1815e5eaddad6c162c2');
  });

  /**
   * Measured by the controller on 2026-12-09 (plan Task 3's header): the donor set needs 87 Thai
   * code points. Computed here, independently of any number pinned in the plan: every one of
   * @tn3270/core's registered code pages, decoding bytes 0x41-0xFE, filtered to the Thai block and
   * to what `unicodeToCg` (the 3270 font's own Unicode map) does NOT already draw -- those are the
   * ones that would actually need a donor glyph. A font added later that needs a Thai code point
   * this file lacks would be a bake-time error (Task 4/5), not caught here; this test only pins
   * what the registered pages need TODAY.
   */
  it("has every Thai code point today's code pages need and uni2cg lacks (87, measured 2026-12-09)", () => {
    const needed = new Set<number>();
    for (const page of CODE_PAGES.values()) {
      for (let b = 0x41; b <= 0xfe; b++) {
        const u = page.toUnicode(b).codePointAt(0);
        if (u !== undefined && u >= THAI_LO && u <= THAI_HI && unicodeToCg(u) === undefined) needed.add(u);
      }
    }
    expect(needed.size).toBe(87);
    const have = new Set(font().glyphs.keys());
    const missing = [...needed].filter((u) => !have.has(u)).map((u) => `U+${u.toString(16).toUpperCase()}`);
    expect(missing, 'Thai code points unifont-thai.bdf lacks').toEqual([]);
  });
});
