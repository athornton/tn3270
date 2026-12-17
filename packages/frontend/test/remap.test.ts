import { describe, it, expect } from 'vitest';
import { CODE_PAGES, CodePage, I_ASC2FT, I_FT2ASC } from '@tn3270/core';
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

  it(
    "maps 0xFF to U+009F even on a page whose own table disagrees -- host 0xFF is x3270's one " +
      "page-independent byte, not looked up through I_ASC2FT/page.toUnicode at all. Every " +
      "REGISTERED page's 0xFF already happens to answer U+009F that way too (so the test above " +
      "cannot tell the explicit rule from the general fallback it would otherwise take), so this " +
      "needs a page built to disagree, the way `render.test.ts`'s `always-Z` toy page does.",
    () => {
      const rogue = new CodePage('rogue-ff', new Array<number>(256).fill(0x5a /* 'Z' */), 37);
      expect(text(remapFromHost(b(0xff), rogue))).toBe('\u009f');
    },
  );

  it("writes DEL as a space: EBCDIC 0x07 is undefined to x3270's base table", () => {
    expect(text(remapFromHost(b(0x7f), cp037))).toBe(' ');
  });

  it('writes UTF-8', () => {
    expect([...remapFromHost(b(asc(0x4a)), cp273)]).toEqual([0xc3, 0x84]); // Ä
  });

  it(
    'departs from x3270 on SO/SI: no DBCS state machine, so 0x0E/0x0F pass through and the ' +
      "bytes around them map normally, where x3270's cp037 turns this into \"A C\" (ft_dft.c:319-352)",
    () => {
      expect(text(remapFromHost(b(0x41, 0x0e, 0x41, 0x42, 0x0f, 0x43), cp037))).toBe('A\u000eAB\u000fC');
    },
  );

  it(
    "every registered page's characters are in the BMP, so remapFromHost's per-byte UTF-8 cache " +
      '(`hostUtf8Table`) never needs more than 3 bytes for any host byte',
    () => {
      for (const p of CODE_PAGES.values()) {
        for (let byte = 0; byte < 0x100; byte++) {
          expect(p.toUnicode(byte).codePointAt(0)!, `${p.name} byte 0x${byte.toString(16)}`)
            .toBeLessThanOrEqual(0xffff);
        }
      }
    },
  );

  it(
    "no page maps 0x41-0xFE to a control character, which is what makes the receive's layer order " +
      "irrelevant (remap.ts, ORDER WITH LINE ENDS): only host CR and SUB can produce 0x0D or 0x1A",
    () => {
      for (const p of CODE_PAGES.values()) {
        for (let e = 0x41; e <= 0xfe; e++) {
          const u = p.toUnicode(e).codePointAt(0)!;
          expect(u < 0x20 || (u >= 0x7f && u < 0xa0), `${p.name} byte 0x${e.toString(16)}`).toBe(false);
        }
      }
    },
  );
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
    expect([...remapToHost(utf8('e\u0301'), cp037)]).toEqual([0x65, 0x3f]);
  });

  it('sends a character outside the BMP as one ?', () => {
    expect([...remapToHost(utf8('😀'), cp037)]).toEqual([0x3f]);
  });
});

/**
 * Should `remapToHost(remapFromHost([c]), page)` return `[c]`? Not for every byte: a control
 * (0x00-0x1F, 0x80-0x9E except 0x8E) round-trips through the fixed table alone, independent of
 * the page (measured: `i_ft2asc[i_asc2ft[c]] === c` for every byte but 0x8E). A page byte (the
 * rest) round-trips only if `c` is the LOWEST host byte whose character is the one IND$FILE's
 * table says `c` means -- `CodePage.fromUnicode` resolves a duplicate to the lowest EBCDIC byte,
 * by construction, so `c` loses the race unless it already was that byte. Space is a page byte
 * like any other here: `c = 0x20` maps to EBCDIC 0x40, which IS the lowest (space's own byte), so
 * it round-trips; a page's blank-undefined bytes (also space, by `EUO_BLANK_UNDEF`) are higher
 * than 0x40 and so never win that race, and so never round-trip.
 */
function skipsRoundTrip(c: number, page: CodePage): boolean {
  if (c === 0x8e) return true; // the one exception even the fixed table does not round-trip
  if (c < 0x20 || (c >= 0x80 && c <= 0x9e)) return false; // controls: page-independent, always hold
  const e = I_ASC2FT[c]!;
  const ch = e < 0x41 && e !== 0x40 ? ' ' : page.toUnicode(e);
  return page.fromUnicode(ch) !== e;
}

describe('both directions', () => {
  it('round-trips every host byte that is the lowest byte of its character, on every page', () => {
    const pagesCovered = new Set<string>();
    let bytesCovered = 0;
    for (const p of CODE_PAGES.values()) {
      for (let c = 0; c < 0x100; c++) {
        if (skipsRoundTrip(c, p)) continue;
        expect([...remapToHost(remapFromHost(b(c), p), p)], `${p.name} 0x${c.toString(16)}`).toEqual([c]);
        pagesCovered.add(p.name);
        bytesCovered++;
      }
    }
    // Every registered page has at least one covered byte -- the guard is not vacuous for any of
    // them, unlike the old page-level filter it replaced (which skipped a whole page for one bad
    // byte). The exact count pins the guard so it cannot quietly widen: measured 2026-12-17, 32
    // pages, 7872 (page, byte) pairs covered of 8192 possible.
    expect(pagesCovered.size).toBe(CODE_PAGES.size);
    expect(bytesCovered).toBe(7872);
  });
});

describe('lowest-wins', () => {
  it("cp1160's U+0E48 is at both 0x51 and 0xED; a send must use the lower byte, 0x51", () => {
    expect(page('cp1160').toUnicode(0x51)).toBe('\u0e48');
    expect(page('cp1160').toUnicode(0xed)).toBe('\u0e48');
    expect([...remapToHost(utf8('\u0e48'), page('cp1160'))]).toEqual([asc(0x51)]);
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
