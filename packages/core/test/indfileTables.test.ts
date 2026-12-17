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
