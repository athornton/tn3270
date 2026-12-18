import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../src/index.js';

const packagesDir = fileURLToPath(new URL('../../', import.meta.url)); // packages/
interface Manifest {
  name: string; version: string; private?: boolean; files?: string[];
  bin?: Record<string, string>; engines?: { node?: string };
  publishConfig?: { access?: string }; repository?: unknown; description?: string;
  dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string>;
}
const manifests = readdirSync(packagesDir)
  .filter((d) => existsSync(join(packagesDir, d, 'package.json')))
  .map((d) => ({ dir: d, m: JSON.parse(readFileSync(join(packagesDir, d, 'package.json'), 'utf8')) as Manifest }));
const published = manifests.filter(({ m }) => m.private !== true);
const root = JSON.parse(readFileSync(join(packagesDir, '..', 'package.json'), 'utf8')) as Manifest;

/**
 * The Node floor every manifest claims. Lowered from 22 on 2026-11-08 after 0.1.0 measured fine on
 * 20.19.2 (Debian 13's packaged Node): see the test below, which holds CI to testing it.
 */
const NODE_FLOOR = '20.19';

describe('package manifests', () => {
  it('CI tests the floor the manifests claim, and nothing older', () => {
    // A floor nobody runs is a guess. Every `node: 'X'` in the matrix of package.yml is a Node a
    // job really uses, so the oldest of them must BE the claimed floor.
    const wf = readFileSync(join(packagesDir, '..', '.github', 'workflows', 'package.yml'), 'utf8');
    const versions = [...wf.matchAll(/^\s+node: '([0-9.]+)'\s*$/gm)].map((v) => v[1]!);
    expect(versions.length, 'no `node:` entries in the package.yml matrix').toBeGreaterThan(1);
    const key = (v: string) => v.split('.').map(Number);
    const oldest = versions.sort((a, b) => { const [x, y] = [key(a), key(b)]; return x[0]! - y[0]! || (x[1] ?? 0) - (y[1] ?? 0); })[0];
    expect(oldest).toBe(NODE_FLOOR);
  });

  it('finds the eight published packages and the private fixtures', () => {
    expect(published.map(({ m }) => m.name).sort()).toEqual([
      '@tn3270/canvas', '@tn3270/cli', '@tn3270/core', '@tn3270/frontend',
      '@tn3270/gui', '@tn3270/node-files', '@tn3270/tui', '@tn3270/web',
    ].sort());
    expect(manifests.find(({ m }) => m.name === '@tn3270/fixtures')!.m.private).toBe(true);
  });

  it.each(published.map(({ dir, m }) => [m.name, dir, m] as const))(
    '%s has files, engines, publishConfig, repository and description', (_n, _d, m) => {
      expect(m.files?.length).toBeGreaterThan(0);
      expect(m.files).not.toContain('src');
      expect(m.engines?.node).toBe(`>=${NODE_FLOOR}`);
      expect(m.publishConfig?.access).toBe('public');
      expect(m.repository).toBeDefined();
      expect(m.description).toBeTruthy();
    });

  it('every package, and the root, is at ONE version, and internal deps pin exactly it', () => {
    const v = root.version;
    for (const { m } of manifests) {
      expect(m.version, m.name).toBe(v);
      for (const field of ['dependencies', 'devDependencies'] as const) {
        for (const [dep, range] of Object.entries(m[field] ?? {})) {
          if (dep.startsWith('@tn3270/')) expect(range, `${m.name} -> ${dep}`).toBe(v);
        }
      }
    }
  });

  // Task 4's bump script edits every manifest's version field; this line is the one thing that
  // is NOT a manifest field, so a bump that misses it would otherwise pass the test above.
  it('core/src/index.ts VERSION matches the root version', () => {
    expect(VERSION).toBe(root.version);
  });

  // electron-builder.cjs reads `electronVersion` from this field; a range there would hand the
  // builder a range, and the packaged Electron could differ from the one the harnesses test.
  it("gui's electron dependency is an exact version", () => {
    const gui = manifests.find(({ m }) => m.name === '@tn3270/gui')!.m;
    expect(gui.dependencies?.['electron']).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('no published package depends on @tn3270/fixtures', () => {
    for (const { m } of published) expect(m.dependencies?.['@tn3270/fixtures'], m.name).toBeUndefined();
  });

  it('every bin source starts with a shebang, and its target is under a shipped directory', () => {
    for (const { dir, m } of published) {
      for (const [name, target] of Object.entries(m.bin ?? {})) {
        const top = target.replace(/^\.\//, '').split('/')[0]!;
        expect(m.files, `${name}: ${target} is not shipped`).toContain(top);
        const source = top === 'dist'
          ? join(packagesDir, dir, target.replace(/^\.\/dist\//, 'src/').replace(/\.js$/, '.ts'))
          : join(packagesDir, dir, target);
        expect(readFileSync(source, 'utf8').startsWith('#!/usr/bin/env node'), `${name}: ${source}`).toBe(true);
      }
    }
  });

  it('every published package carries the root LICENSE, byte for byte (core may append to it)', () => {
    // npm packs a LICENSE only from the package's own directory -- the root one reached no tarball
    // (found 2026-11-08, before the first publish) -- and MIT requires the notice with every copy.
    // Tracked copies rather than a pack-time copy, so `npm publish` from a package directory gets
    // one too; this keeps them from drifting. pack.mjs separately checks each finished tarball.
    //
    // core's LICENSE was the first exception: it appends a third-party BSD-3 section for the
    // code-page tables derived from x3270's unicode.c (codepagesLicense.test.ts checks that
    // section, not this test), since npm packs a LICENSE from the package's own directory
    // regardless of `files`, and canvas's alternative -- a separate asset copied into dist/ --
    // would still need core's own LICENSE to carry the notice, there being no dist/-copy build
    // step for a file this small. So it must start with the root LICENSE, byte for byte, with
    // only an appendix after it; every OTHER published package's LICENSE must still equal the
    // root LICENSE exactly, with nothing appended.
    // frontend (transfer.ts, a port of ft.c) and gui (whose app/ inlines core and frontend) carry
    // ft.c's and core's notices the same way; codepagesLicense.test.ts checks all three appendices.
    const WITH_APPENDIX = new Set(['@tn3270/core', '@tn3270/frontend', '@tn3270/gui']);
    const license = readFileSync(join(packagesDir, '..', 'LICENSE'));
    for (const { dir, m } of published) {
      const p = join(packagesDir, dir, 'LICENSE');
      expect(existsSync(p), `packages/${dir}/LICENSE`).toBe(true);
      const text = readFileSync(p);
      if (WITH_APPENDIX.has(m.name)) {
        expect(text.subarray(0, license.length).equals(license), `packages/${dir}/LICENSE does not start with the root LICENSE`).toBe(true);
        expect(text.length, `packages/${dir}/LICENSE has nothing appended after the root LICENSE`).toBeGreaterThan(license.length);
      } else {
        expect(text.equals(license), `packages/${dir}/LICENSE differs from the root LICENSE`).toBe(true);
      }
    }
  });

  it('names the four executables', () => {
    const bins = Object.assign({}, ...published.map(({ m }) => m.bin ?? {}));
    expect(Object.keys(bins).sort()).toEqual(['tn3270', 'tn3270-cli', 'tn3270-gui', 'tn3270-web']);
  });
});
