import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { parseHostsFile, summarizeProblems } from '../src/hostsFile.js';
import {
  hostsFilePath, nodeHostsFs, loadHostsFile, hostsSeamLine, hostsMessage, absoluteForSave,
  type HostsFs,
} from '../src/hostsFileIo.js';
import * as barrel from '../src/index.js';

/**
 * Spec 2026-12-02-host-list-design.md items 3, 5, 17 and 18. Paths in expectations go through
 * `node:path`'s `resolve`/`join` because vitest also runs on windows-latest, where `/work` resolves
 * to a drive-letter path such as `C:\work`; the RULE under test (what is expanded, what is
 * relative) is in the input strings.
 */
const CWD = resolve('/work');
const HOME = resolve('/home/u');
const DEFAULT_DIR = resolve('/config/tn3270');
const ENV = { HOME: resolve('/env/home'), D_1: resolve('/d1'), T: '~', EMPTY: '', H: 'hv' };

function pathOf(explicit: string | undefined): string {
  return hostsFilePath({ explicit, defaultDir: DEFAULT_DIR, env: ENV, home: HOME, cwd: CWD }).path;
}

describe('hostsFilePath (item 3)', () => {
  it('with no -hostsfile is ibm_hosts in the default directory, not explicit', () => {
    expect(hostsFilePath({ defaultDir: DEFAULT_DIR, env: ENV, home: HOME, cwd: CWD }))
      .toEqual({ path: join(DEFAULT_DIR, 'ibm_hosts'), explicit: false });
    expect(hostsFilePath({ explicit: undefined, defaultDir: DEFAULT_DIR, env: ENV, home: HOME, cwd: CWD }))
      .toEqual({ path: join(DEFAULT_DIR, 'ibm_hosts'), explicit: false });
  });

  it('with -hostsfile is explicit; an absolute path is kept, a relative one taken from cwd', () => {
    expect(hostsFilePath({ explicit: '/etc/x3270/ibm_hosts', defaultDir: DEFAULT_DIR, env: ENV, home: HOME, cwd: CWD }))
      .toEqual({ path: resolve('/etc/x3270/ibm_hosts'), explicit: true });
    expect(pathOf('conf/ibm_hosts')).toBe(resolve(CWD, 'conf/ibm_hosts'));
    expect(pathOf('../ibm_hosts')).toBe(resolve(CWD, '../ibm_hosts'));
  });

  it('expands a leading ~ and ~/ from home, not from $HOME', () => {
    expect(pathOf('~')).toBe(HOME);
    expect(pathOf('~/hosts/ibm_hosts')).toBe(resolve(HOME, 'hosts/ibm_hosts'));
  });

  it('does not expand ~user or a ~ that is not leading', () => {
    expect(pathOf('~user/ibm_hosts')).toBe(resolve(CWD, '~user/ibm_hosts'));
    expect(pathOf('a/~/ibm_hosts')).toBe(resolve(CWD, 'a/~/ibm_hosts'));
  });

  it.runIf(sep === '\\')('accepts ~\\ on Windows, as x3270 does there', () => {
    expect(pathOf('~\\ibm_hosts')).toBe(resolve(HOME, 'ibm_hosts'));
  });

  it.runIf(sep === '/')('does not treat ~\\ as home off Windows (x3270 Unix splits at / only)', () => {
    expect(pathOf('~\\ibm_hosts')).toBe(resolve(CWD, '~\\ibm_hosts'));
  });

  it('expands $NAME and ${NAME}, names taking digits and underscores', () => {
    expect(pathOf('$HOME/ibm_hosts')).toBe(resolve(ENV.HOME, 'ibm_hosts'));
    expect(pathOf('${HOME}/ibm_hosts')).toBe(resolve(ENV.HOME, 'ibm_hosts'));
    expect(pathOf('$D_1/ibm_hosts')).toBe(resolve(ENV.D_1, 'ibm_hosts'));
    expect(pathOf('${D_1}x')).toBe(resolve(`${ENV.D_1}x`));
  });

  it('expands an unset variable to nothing', () => {
    expect(pathOf('$NOPE/ibm_hosts')).toBe(resolve('/ibm_hosts'));
    expect(pathOf('${NOPE}ibm_hosts')).toBe(resolve(CWD, 'ibm_hosts'));
    expect(pathOf('a$EMPTY/ibm_hosts')).toBe(resolve(CWD, 'a/ibm_hosts'));
  });

  it('leaves a $ that starts no name as typed, and an unclosed ${', () => {
    expect(pathOf('$1/ibm_hosts')).toBe(resolve(CWD, '$1/ibm_hosts'));
    expect(pathOf('${HOME/ibm_hosts')).toBe(resolve(CWD, '${HOME/ibm_hosts'));
    expect(pathOf('a$/ibm_hosts')).toBe(resolve(CWD, 'a$/ibm_hosts'));
  });

  // x3270's `var_subst` (`Common/util.c:442-598`) is a left-to-right scan: a `$` (or `${`) that
  // does not start a name is copied WITH the character after it, so that character never starts
  // another variable. A regex that matches `$NAME` anywhere expands the second `$H` of `$$H`.
  it('copies a $ that starts no name together with the next character, as var_subst does', () => {
    expect(pathOf('/a/$$H')).toBe(resolve('/a/$$H'));
    expect(pathOf('/a/$${H}')).toBe(resolve('/a/$${H}'));
    expect(pathOf('/a/${$H')).toBe(resolve('/a/${$H'));
    expect(pathOf('/a/$-$H')).toBe(resolve('/a/$-hv'));
    expect(pathOf('/a/${}$H')).toBe(resolve('/a/${}hv'));
  });

  it('rescans the character that ends an unclosed ${NAME, so it can start a variable', () => {
    expect(pathOf('/a/${H$H')).toBe(resolve('/a/${Hhv'));
    expect(pathOf('/a/${H')).toBe(resolve('/a/${H'));
  });

  it('keeps a trailing $ or ${ as typed', () => {
    expect(pathOf('/a/b$')).toBe(resolve('/a/b$'));
    expect(pathOf('/a/b${')).toBe(resolve('/a/b${'));
  });

  it('does not support the \\$ escape (item 3): the backslash is ordinary and $H expands', () => {
    expect(pathOf('/a/x\\$H')).toBe(resolve('/a/x\\hv'));
  });

  it('expands variables before ~, as x3270 does, so a variable holding ~ is a home path', () => {
    expect(pathOf('$T/ibm_hosts')).toBe(resolve(HOME, 'ibm_hosts'));
  });

  it('an empty -hostsfile is still explicit and names cwd, never the default', () => {
    expect(hostsFilePath({ explicit: '', defaultDir: DEFAULT_DIR, env: ENV, home: HOME, cwd: CWD }))
      .toEqual({ path: CWD, explicit: true });
  });
});

/** Built as Node builds them: `EACCES: permission denied, open '/x'`, with code, syscall and path. */
function errnoError(code: string, text: string, path: string): Error {
  return Object.assign(new Error(`${code}: ${text}, open '${path}'`), { code, syscall: 'open', path });
}

function memFs(files: Record<string, string>, fail: Record<string, unknown> = {}): HostsFs & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    readFile(path) {
      reads.push(path);
      if (path in fail) throw fail[path];
      const text = files[path];
      if (text === undefined) throw errnoError('ENOENT', 'no such file or directory', path);
      return text;
    },
  };
}

const P = '/c/ibm_hosts';
const DEFAULT = { path: P, explicit: false };
const NAMED = { path: P, explicit: true };

describe('loadHostsFile (items 4-5)', () => {
  it('reads the file once and returns the parser\'s entries and problems', () => {
    const text = 'tso primary L:tso.example.com:992\nvm alias vm.example.com\nbad\n';
    const fs = memFs({ [P]: text });
    const load = loadHostsFile(fs, DEFAULT);
    expect(fs.reads).toEqual([P]);
    const parsed = parseHostsFile(text);
    expect(load).toEqual({ state: 'read', path: P, entries: parsed.entries, problems: parsed.problems });
    expect(load.entries.map((e) => e.name)).toEqual(['tso', 'vm']);
    expect(load.problems.map((q) => q.line)).toEqual([3]);
  });

  it('a default that does not exist (ENOENT, ENOTDIR) is none, silently', () => {
    expect(loadHostsFile(memFs({}), DEFAULT)).toEqual({ state: 'none', path: P, entries: [], problems: [] });
    const notDir = memFs({}, { [P]: errnoError('ENOTDIR', 'not a directory', P) });
    expect(loadHostsFile(notDir, DEFAULT)).toEqual({ state: 'none', path: P, entries: [], problems: [] });
  });

  it('a named file that does not exist is an error', () => {
    expect(loadHostsFile(memFs({}), NAMED)).toEqual({
      state: 'error', path: P, entries: [], problems: [],
      error: `cannot read hosts file ${P}: ENOENT no such file or directory`,
    });
    const notDir = memFs({}, { [P]: errnoError('ENOTDIR', 'not a directory', P) });
    expect(loadHostsFile(notDir, NAMED)).toMatchObject({
      state: 'error', error: `cannot read hosts file ${P}: ENOTDIR not a directory`,
    });
  });

  it('a default that exists but cannot be read is an error (item 1.4: x3270 is silent)', () => {
    const denied = memFs({}, { [P]: errnoError('EACCES', 'permission denied', P) });
    expect(loadHostsFile(denied, DEFAULT)).toMatchObject({
      state: 'error', error: `cannot read hosts file ${P}: EACCES permission denied`,
    });
    const dir = memFs({}, { [P]: Object.assign(new Error('EISDIR: illegal operation on a directory, read'),
      { code: 'EISDIR', syscall: 'read' }) });
    expect(loadHostsFile(dir, DEFAULT)).toMatchObject({
      state: 'error', error: `cannot read hosts file ${P}: EISDIR illegal operation on a directory`,
    });
  });

  it('appends the sandbox note for EPERM and EACCES only, and only when sandboxed', () => {
    const eperm = memFs({}, { [P]: errnoError('EPERM', 'operation not permitted', P) });
    const eacces = memFs({}, { [P]: errnoError('EACCES', 'permission denied', P) });
    const enoent = memFs({});
    const eisdir = memFs({}, { [P]: errnoError('EISDIR', 'illegal operation on a directory', P) });
    const sandboxed = { sandboxed: true };
    expect(loadHostsFile(eperm, NAMED, sandboxed)).toMatchObject({
      error: `cannot read hosts file ${P}: EPERM operation not permitted (outside the app's sandbox)`,
    });
    expect(loadHostsFile(eacces, DEFAULT, sandboxed)).toMatchObject({
      error: `cannot read hosts file ${P}: EACCES permission denied (outside the app's sandbox)`,
    });
    expect(loadHostsFile(enoent, NAMED, sandboxed)).toMatchObject({
      error: `cannot read hosts file ${P}: ENOENT no such file or directory`,
    });
    expect(loadHostsFile(eisdir, NAMED, sandboxed)).toMatchObject({
      error: `cannot read hosts file ${P}: EISDIR illegal operation on a directory`,
    });
    expect(loadHostsFile(eperm, NAMED)).toMatchObject({
      error: `cannot read hosts file ${P}: EPERM operation not permitted`,
    });
    expect(loadHostsFile(eperm, NAMED, { sandboxed: false })).toMatchObject({
      error: `cannot read hosts file ${P}: EPERM operation not permitted`,
    });
  });

  it('an error with no code is an error even for the default, its message whole', () => {
    expect(loadHostsFile(memFs({}, { [P]: new Error('boom') }), DEFAULT)).toMatchObject({
      state: 'error', error: `cannot read hosts file ${P}: boom`,
    });
    expect(loadHostsFile(memFs({}, { [P]: 'thrown string' }), DEFAULT)).toMatchObject({
      state: 'error', error: `cannot read hosts file ${P}: thrown string`,
    });
  });
});

describe('nodeHostsFs, through loadHostsFile on the real filesystem', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hostsfileio-'));

  it('reads a real file as UTF-8', () => {
    const path = join(dir, 'ibm_hosts');
    writeFileSync(path, 'caf\u00e9 primary cafe.example.com\n');
    const load = loadHostsFile(nodeHostsFs, { path, explicit: true });
    expect(load.state).toBe('read');
    expect(load.entries.map((e) => e.name)).toEqual(['caf\u00e9']);
  });

  it('throws Node\'s own errors, so a missing default is none and a missing named file says ENOENT', () => {
    const path = join(dir, 'missing');
    expect(loadHostsFile(nodeHostsFs, { path, explicit: false }).state).toBe('none');
    expect(loadHostsFile(nodeHostsFs, { path, explicit: true })).toMatchObject({
      state: 'error', error: `cannot read hosts file ${path}: ENOENT no such file or directory`,
    });
  });

  it('a directory where the default should be is an error, not none', () => {
    expect(loadHostsFile(nodeHostsFs, { path: dir, explicit: false })).toMatchObject({
      state: 'error', error: `cannot read hosts file ${dir}: EISDIR illegal operation on a directory`,
    });
  });
});

describe('hostsSeamLine (item 17)', () => {
  it('prints the three forms exactly, counts always and never singularised', () => {
    expect(hostsSeamLine(loadHostsFile(memFs({ [P]: 'a primary h1\nb alias h2\n' }), DEFAULT)))
      .toBe(`hosts: 2 entries from ${P} (0 problems)`);
    expect(hostsSeamLine(loadHostsFile(memFs({ [P]: 'x\ny\nz\n' }), DEFAULT)))
      .toBe(`hosts: 0 entries from ${P} (3 problems)`);
    expect(hostsSeamLine(loadHostsFile(memFs({ [P]: 'a primary h1\nbad\n' }), DEFAULT)))
      .toBe(`hosts: 1 entries from ${P} (1 problems)`);
    expect(hostsSeamLine(loadHostsFile(memFs({}), DEFAULT))).toBe(`hosts: none (${P})`);
    expect(hostsSeamLine(loadHostsFile(memFs({}), NAMED))).toBe(`hosts: error (${P})`);
  });
});

describe('hostsMessage (items 16, 19)', () => {
  it('is nothing for no file and for a clean file', () => {
    expect(hostsMessage(loadHostsFile(memFs({}), DEFAULT))).toBeUndefined();
    expect(hostsMessage(loadHostsFile(memFs({ [P]: 'a primary h1\n' }), DEFAULT))).toBeUndefined();
  });

  it('is the read error for an error', () => {
    expect(hostsMessage(loadHostsFile(memFs({}), NAMED)))
      .toBe(`cannot read hosts file ${P}: ENOENT no such file or directory`);
  });

  it('is the bad-lines summary for a file with problems', () => {
    const load = loadHostsFile(memFs({ [P]: 'a primary h1\nbad\n' }), DEFAULT);
    const message = hostsMessage(load);
    expect(message).toBe(summarizeProblems(load.problems));
    expect(message).toMatch(/^ibm_hosts: /);
  });
});

describe('absoluteForSave (item 18)', () => {
  const W = { cwd: CWD, env: ENV, home: HOME };
  it('makes a relative value absolute against the saving cwd', () => {
    expect(absoluteForSave('ibm_hosts', W)).toBe(resolve(CWD, 'ibm_hosts'));
    expect(absoluteForSave('./conf/ibm_hosts', W)).toBe(resolve(CWD, 'conf/ibm_hosts'));
    expect(absoluteForSave('../ibm_hosts', W)).toBe(resolve(CWD, '../ibm_hosts'));
    expect(absoluteForSave('conf/$USER/ibm_hosts', W)).toBe(resolve(CWD, 'conf/$USER/ibm_hosts'));
  });

  it('keeps a value whose expansion is absolute, and an empty one, exactly as typed', () => {
    for (const v of ['~', '~/ibm_hosts', '$HOME/ibm_hosts', '${HOME}/ibm_hosts', '$T/ibm_hosts',
      '$NOPE/ibm_hosts', '/etc/x3270/ibm_hosts', '']) {
      expect(absoluteForSave(v, W)).toBe(v);
    }
  });

  // hostsFilePath reads these from cwd, so a later launch elsewhere would read another file.
  it('resolves a ~ or $ value that hostsFilePath reads as relative: ~user, $1, a relative variable', () => {
    for (const v of ['~bob/x', '~user/ibm_hosts', '$1x', '$H/ibm_hosts', '${H}', '$NOPE', '$$H/x']) {
      const saved = absoluteForSave(v, W);
      expect(saved).toBe(resolve(CWD, v));
      expect(pathOf(saved)).toBe(pathOf(v));
    }
  });

  // resolve() normalises `..` before the variable is expanded: '$R/../x' would lose '$R' and name
  // CWD/x, where today's read is CWD/sub/x. The variable keeps its segments instead.
  it('keeps a relative variable\'s segments when the value climbs out of it with ..', () => {
    const where = { cwd: CWD, env: { R: 'sub/dir', U: '..', H: 'hv' }, home: HOME };
    const read = (v: string) => hostsFilePath({ explicit: v, defaultDir: DEFAULT_DIR, env: where.env, home: HOME, cwd: CWD }).path;
    const elsewhere = (v: string) => hostsFilePath({ explicit: v, defaultDir: DEFAULT_DIR, env: where.env, home: HOME, cwd: resolve('/other/deep/er') }).path;
    for (const v of ['$R/../x', '${R}/../../x', '$U/x', 'a/$U/../x', '$H/x', 'a/../$R/x', '$R/..']) {
      const saved = absoluteForSave(v, where);
      expect(read(v)).not.toBe(elsewhere(v));
      expect(elsewhere(saved)).toBe(read(v));
      expect(saved).toContain('$');
    }
    expect(read('$R/../x')).toBe(resolve(CWD, 'sub/x'));
    expect(absoluteForSave('$R/../x', where)).toBe(`${CWD}${sep}$R/../x`);
    const root = resolve('/');
    expect(absoluteForSave('$R/../x', { ...where, cwd: root })).toBe(`${root}$R/../x`);
  });

  it('decides by the expansion it is given, not the process\'s', () => {
    expect(absoluteForSave('$H/x', { cwd: CWD, env: { H: resolve('/abs') }, home: HOME })).toBe('$H/x');
    expect(absoluteForSave('$H/x', { cwd: CWD, env: { H: 'rel' }, home: HOME })).toBe(resolve(CWD, '$H/x'));
  });
});

describe('the barrel', () => {
  it('exports the file half for the front ends', () => {
    expect(barrel.hostsFilePath).toBe(hostsFilePath);
    expect(barrel.loadHostsFile).toBe(loadHostsFile);
    expect(barrel.nodeHostsFs).toBe(nodeHostsFs);
    expect(barrel.hostsSeamLine).toBe(hostsSeamLine);
    expect(barrel.hostsMessage).toBe(hostsMessage);
    expect(barrel.absoluteForSave).toBe(absoluteForSave);
  });
});
