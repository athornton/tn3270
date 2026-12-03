import { describe, it, expect } from 'vitest';
import type { PrefsFs } from '@tn3270/frontend';
import {
  MAX_RECENT, mergeRecent, parseRecent, readRecent, recentLabel, recordRecent, type RecentHost,
} from '../src/recentHosts.js';

const h = (host: string, time: number, tls = true): RecentHost => ({ host, tls, time });
const file = (recent: unknown[]): string => JSON.stringify({ version: 1, recent });

/** An in-memory fs that records what was written and renamed. */
function memFs(files: Record<string, string> = {}, failWrite = false): PrefsFs & { files: Record<string, string>; ops: string[] } {
  const ops: string[] = [];
  return {
    files, ops,
    readFile: (p) => files[p],
    writeFile: (p, t) => { ops.push(`write ${p}`); if (failWrite) throw new Error('EACCES: read-only'); files[p] = t; },
    rename: (a, b) => { ops.push(`rename ${a} ${b}`); files[b] = files[a]!; delete files[a]; },
    mkdir: (p) => { ops.push(`mkdir ${p}`); },
  };
}

describe('parseRecent', () => {
  it('reads a good file', () => {
    expect(parseRecent(file([h('vm:3270', 2, false), h('tk5:3271', 1)])))
      .toEqual([h('vm:3270', 2, false), h('tk5:3271', 1)]);
  });
  it.each([
    ['absent', undefined], ['empty', ''], ['not JSON', '{'], ['an array', '[]'], ['null', 'null'],
    ['a future version', JSON.stringify({ version: 2, recent: [h('vm', 1)] })],
    ['no version', JSON.stringify({ recent: [h('vm', 1)] })],
    ['recent not a list', JSON.stringify({ version: 1, recent: {} })],
  ])('%s reads as empty', (_n, text) => {
    expect(parseRecent(text)).toEqual([]);
  });
  it('drops a bad entry and keeps the rest', () => {
    expect(parseRecent(file([
      h('vm:3270', 3), { host: 'x', tls: 'yes', time: 1 }, { host: '', tls: true, time: 1 },
      { host: 'y', tls: true, time: Number.NaN }, { host: 'z', tls: true }, null, 'vm', h('tk5', 2),
    ]))).toEqual([h('vm:3270', 3), h('tk5', 2)]);
  });
  it('keeps only the three fields', () => {
    expect(parseRecent(file([{ ...h('vm', 1), extra: 1 }]))).toEqual([h('vm', 1)]);
  });
});

describe('mergeRecent', () => {
  it('puts the new entry first', () => {
    expect(mergeRecent([h('a', 1)], h('b', 2))).toEqual([h('b', 2), h('a', 1)]);
  });
  it('replaces the same host, moving it to the top with its new TLS choice', () => {
    expect(mergeRecent([h('b', 2), h('a', 1, true)], h('a', 3, false)))
      .toEqual([h('a', 3, false), h('b', 2)]);
  });
  it('on an equal time the new entry wins', () => {
    expect(mergeRecent([h('a', 5, true)], h('a', 5, false))).toEqual([h('a', 5, false)]);
  });
  it('an older duplicate in the file does not displace a newer one', () => {
    expect(mergeRecent([h('a', 9), h('a', 1)], h('b', 5))).toEqual([h('a', 9), h('b', 5)]);
  });
  it('compares host strings exactly, as x3270 does', () => {
    expect(mergeRecent([h('VM:3270', 1)], h('vm:3270', 2))).toHaveLength(2);
  });
  it('sorts newest first whatever order the file had', () => {
    expect(mergeRecent([h('a', 1), h('c', 3), h('b', 2)], h('d', 0)).map((e) => e.host))
      .toEqual(['c', 'b', 'a', 'd']);
  });
  it(`keeps ${MAX_RECENT}, dropping the oldest`, () => {
    const old = [1, 2, 3, 4, 5].map((t) => h(`h${t}`, t));
    expect(MAX_RECENT).toBe(5);
    expect(mergeRecent(old, h('new', 10)).map((e) => e.host)).toEqual(['new', 'h5', 'h4', 'h3', 'h2']);
    expect(mergeRecent(old, h('new', 10), 2)).toHaveLength(2);
  });
});

describe('readRecent and recordRecent', () => {
  const path = '/u/recent-hosts.json';

  it('readRecent of a missing file is empty, and of a throwing fs too', () => {
    expect(readRecent(path, memFs())).toEqual([]);
    expect(readRecent(path, { ...memFs(), readFile: () => { throw new Error('EIO'); } })).toEqual([]);
  });

  it('writes atomically through a pid-named temporary file', () => {
    const fs = memFs();
    const r = recordRecent(path, h('vm', 1), fs, 42);
    expect(r).toEqual({ recent: [h('vm', 1)] });
    expect(fs.ops).toEqual(['mkdir /u', `write ${path}.42.tmp`, `rename ${path}.42.tmp ${path}`]);
    expect(parseRecent(fs.files[path])).toEqual([h('vm', 1)]);
    expect(fs.files[path]!.endsWith('\n')).toBe(true);
  });

  it('RE-READS the file, so another instance\'s entries survive', () => {
    const fs = memFs({ [path]: file([h('mine', 1)]) });
    recordRecent(path, h('a', 2), fs, 1);
    fs.files[path] = file([...parseRecent(fs.files[path]), h('theirs', 3)]);   // the other instance
    const r = recordRecent(path, h('b', 4), fs, 1);
    expect(r.recent.map((e) => e.host)).toEqual(['b', 'theirs', 'a', 'mine']);
  });

  it('replaces a malformed file', () => {
    const fs = memFs({ [path]: '{ not json' });
    expect(recordRecent(path, h('vm', 1), fs, 1).recent).toEqual([h('vm', 1)]);
    expect(parseRecent(fs.files[path])).toEqual([h('vm', 1)]);
  });

  it('a failed write is returned, not thrown, with the merged list', () => {
    const fs = memFs({ [path]: file([h('old', 1)]) }, true);
    const r = recordRecent(path, h('vm', 2), fs, 1);
    expect(r.error).toBe('EACCES: read-only');
    expect(r.recent).toEqual([h('vm', 2), h('old', 1)]);
    expect(fs.files[path]).toBe(file([h('old', 1)]));   // the old file untouched
  });
});

describe('recentLabel', () => {
  it('says only when TLS is off', () => {
    expect(recentLabel({ host: 'vm:3270', tls: false })).toBe('vm:3270 (no TLS)');
    expect(recentLabel({ host: 'L:pubvm.org:623', tls: true })).toBe('L:pubvm.org:623');
  });

  it('says the resolved TLS over the stored one when given (15b host list, item 12)', () => {
    expect(recentLabel({ host: 'tso', tls: false }, true)).toBe('tso');
    expect(recentLabel({ host: 'tso', tls: true }, false)).toBe('tso (no TLS)');
    expect(recentLabel({ host: 'tso', tls: false }, undefined)).toBe('tso (no TLS)');
  });
});
