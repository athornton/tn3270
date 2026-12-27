import { describe, it, expect } from 'vitest';
import { isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { absoluteForSave } from '@tn3270/frontend';
import { resolveCodePage } from '@tn3270/core';
import {
  guiEffectiveArgv, guiPrefsToSave, menuPickPage, startupAppearance, startupHostsfile, startupModel, startupNoOther,
} from '../src/guiPrefs.js';
import { UsageError } from '../src/args.js';
import { connectModels, CONNECT_DEFAULT_MODEL } from '../src/connectDialog.js';

const mem = (files: Record<string, string>) => ({
  readFile: (p: string) => files[p], writeFile: () => {}, rename: () => {}, mkdir: () => {},
});

describe('guiEffectiveArgv', () => {
  it('puts the file first', () => {
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"model":"3278-4-E"}' }), () => {}))
      .toEqual(['-model', '3278-4-E', 'vm']);
  });
  it('a bad value names the file', () => {
    expect(() => guiEffectiveArgv([], '/u/preferences.json', mem({ '/u/preferences.json': '{"codepage":"cp9999"}' }), () => {}))
      .toThrow(/^preferences\.json: -codepage: use -codepage help to list code pages/);
  });
  it('a missing file is nothing', () => {
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({}), () => {})).toEqual(['vm']);
  });
  it('a saved font is read, and a bad one is reported against the file as every bad value is (B3)', () => {
    const warnings: string[] = [];
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":"3270gt16"}' }),
      (w) => warnings.push(w))).toEqual(['-efont', '3270gt16', 'vm']);
    expect(warnings).toEqual([]);
    let caught: unknown;
    try {
      guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":"3270gt14"}' }), () => {});
    } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect((caught as Error).message).toBe('preferences.json: -efont takes one of 3270, 3270gt8, 3270-12, '
      + '3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270gt14"');
    expect(() => guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":16}' }), () => {}))
      .toThrow(new UsageError('preferences.json: "efont" must be a string'));
  });
  it('a saved hostsfile and noother are read, and a bad one is reported against the file (15b)', () => {
    const warnings: string[] = [];
    expect(guiEffectiveArgv([], '/u/preferences.json',
      mem({ '/u/preferences.json': '{"hostsfile":"/h/ibm_hosts","noother":true}' }), (w) => warnings.push(w)))
      .toEqual(['-hostsfile', '/h/ibm_hosts', '-noother', 'on']);
    expect(warnings).toEqual([]);
    expect(() => guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"hostsfile":""}' }), () => {}))
      .toThrow(new UsageError('preferences.json: -hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts'));
  });
});

describe('guiPrefsToSave', () => {
  it('the startup settings, then the Model menu\'s choice', () => {
    expect(guiPrefsToSave(['-scheme', 'green', '-model', '3278-2', 'vm'],
      { model: '3278-4-E', oversize: { kind: 'none' } })).toEqual({ scheme: 'green', model: '3278-4-E' });
  });
  it('a non-default oversize from the menu is saved', () => {
    expect(guiPrefsToSave([], { oversize: { kind: 'auto' } })).toEqual({ oversize: 'auto' });
  });
  it('the host and TLS weakenings are never saved', () => {
    expect(guiPrefsToSave(['-insecure', '-devname', 'x===', 'vm'], undefined)).toEqual({});
  });
});

describe('the Connect dialog\'s default model', () => {
  it('is the startup argv\'s model when it is one of the dialog\'s', () => {
    expect(connectModels(startupModel(['-model', '3278-4-E'])).default).toBe('3278-4-E');
  });
  it('else the built-in default', () => {
    expect(connectModels(undefined).default).toBe(CONNECT_DEFAULT_MODEL);
    expect(connectModels('nonsense').default).toBe(CONNECT_DEFAULT_MODEL);
  });
});

describe('guiPrefsToSave with the Options menu settings (B2 Part 2a)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('saves a scheme chosen from the menu, and leaves the built-in default out', () => {
    expect(guiPrefsToSave([], undefined, { ...off, scheme: 'green' })).toEqual({ scheme: 'green' });
    expect(guiPrefsToSave([], undefined, off)).toEqual({});
  });
  it('saves the default when argv had chosen another, so the menu choice wins', () => {
    expect(guiPrefsToSave(['-scheme', 'green'], undefined, off)).toEqual({ scheme: 'default' });
  });
  it('saves the checkboxes when on', () => {
    expect(guiPrefsToSave([], undefined, { ...off, highlightBold: true, cursorColor: true }))
      .toEqual({ highlightbold: true, cursorcolor: true });
  });
  it('drops a flag the menu turned off, so it is not saved back on', () => {
    expect(guiPrefsToSave(['-highlightbold', '-cursorcolor'], undefined, off)).toEqual({});
  });
  it('without the settings, behaves as before', () => {
    expect(guiPrefsToSave(['-highlightbold', '-scheme', 'green'], undefined))
      .toEqual({ highlightbold: true, scheme: 'green' });
  });
});

describe('guiPrefsToSave with the View menu settings (B2 Part 2b)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('saves a chosen scale, and DELETES it when Fit cleared one argv had', () => {
    expect(guiPrefsToSave([], undefined, { ...off, scale: 3 })['scale']).toBe(3);
    expect('scale' in guiPrefsToSave(['-scale', '2'], undefined, { ...off, scale: undefined })).toBe(false);
    expect('scale' in guiPrefsToSave([], undefined, off)).toBe(false);
  });
  it('saves appearance when not system, or when argv had one (the scheme\'s rule)', () => {
    expect(guiPrefsToSave([], undefined, { ...off, appearance: 'dark' })['appearance']).toBe('dark');
    expect('appearance' in guiPrefsToSave([], undefined, { ...off, appearance: 'system' })).toBe(false);
    expect(guiPrefsToSave(['-appearance', 'dark'], undefined, { ...off, appearance: 'system' })['appearance'])
      .toBe('system');
  });
  it('without runtime settings, argv\'s scale and appearance are saved as they were', () => {
    expect(guiPrefsToSave(['-scale', '2', '-appearance', 'light'], undefined))
      .toEqual({ scale: 2, appearance: 'light' });
  });
});

describe('guiPrefsToSave with the paste modes (15d piece C1)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('writes nooverlaypaste only when the menu turned overlay off', () => {
    expect(guiPrefsToSave([], undefined, { ...off, overlayPaste: false })).toEqual({ nooverlaypaste: true });
    expect(guiPrefsToSave([], undefined, { ...off, overlayPaste: true })).toEqual({});
  });
  it('deletes a saved nooverlaypaste when the menu turned overlay back on', () => {
    expect(guiPrefsToSave(['-nooverlaypaste'], undefined, { ...off, overlayPaste: true })).toEqual({});
  });
  it('writes marginedpaste when on, and deletes a saved one the menu turned off', () => {
    expect(guiPrefsToSave([], undefined, { ...off, marginedPaste: true })).toEqual({ marginedpaste: true });
    expect(guiPrefsToSave(['-marginedpaste'], undefined, { ...off, marginedPaste: false })).toEqual({});
    expect(guiPrefsToSave([], undefined, { ...off, marginedPaste: false })).toEqual({});
  });
  it('absent from the menu settings, argv\'s flags are saved as they were', () => {
    expect(guiPrefsToSave(['-nooverlaypaste', '-marginedpaste'], undefined, off))
      .toEqual({ nooverlaypaste: true, marginedpaste: true });
  });
});

describe('guiPrefsToSave with Select URLs (15d piece C2)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('writes selecturl when on, and deletes a saved one the menu turned off', () => {
    expect(guiPrefsToSave([], undefined, { ...off, selectUrl: true })).toEqual({ selecturl: true });
    expect(guiPrefsToSave(['-selecturl'], undefined, { ...off, selectUrl: false })).toEqual({});
    expect(guiPrefsToSave([], undefined, { ...off, selectUrl: false })).toEqual({});
  });
  it('absent from the menu settings, argv\'s flag is saved as it was', () => {
    expect(guiPrefsToSave(['-selecturl'], undefined, off)).toEqual({ selecturl: true });
  });
});

describe('the Connect dialog\'s appearance', () => {
  it('reads -appearance from a hostless argv, and undefined when absent or bad', () => {
    expect(startupAppearance(['-appearance', 'dark'])).toBe('dark');
    expect(startupAppearance([])).toBeUndefined();
    expect(startupAppearance(['-appearance', 'mauve'])).toBeUndefined();
  });
});

describe('guiPrefsToSave with the font (B3)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('saves a font chosen from the menu, and leaves the built-in default out', () => {
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270gt16' })).toEqual({ efont: '3270gt16' });
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270' })).toEqual({});
  });
  it('saves the default when argv had chosen another, so the menu choice wins (the scheme\'s rule)', () => {
    expect(guiPrefsToSave(['-efont', '3270gt16'], undefined, { ...off, efont: '3270' })).toEqual({ efont: '3270' });
  });
  it('a menu choice replaces argv\'s', () => {
    expect(guiPrefsToSave(['-efont', '3270gt16', 'vm'], undefined, { ...off, efont: '3270gt32' }))
      .toEqual({ efont: '3270gt32' });
  });
  it('the font and the scale are saved side by side: the ladder position is never stored', () => {
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270-12', scale: 2 })).toEqual({ efont: '3270-12', scale: 2 });
  });
  it('without a runtime font, argv\'s is saved as it was', () => {
    expect(guiPrefsToSave(['-efont', '3270-20'], undefined)).toEqual({ efont: '3270-20' });
    expect(guiPrefsToSave(['-efont', '3270-20'], undefined, off)).toEqual({ efont: '3270-20' });
  });
});

describe('guiPrefsToSave with the code page (15c)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('no codepage key when the runtime page is the built-in default and argv set none', () => {
    expect('codepage' in guiPrefsToSave([], undefined, { ...off, codepage: 'bracket' })).toBe(false);
  });
  it('saves a non-default page chosen from the menu', () => {
    expect(guiPrefsToSave([], undefined, { ...off, codepage: 'cp273' })).toEqual({ codepage: 'cp273' });
  });
  it('a menu choice back to the default replaces a saved page, by the scheme\'s rule', () => {
    expect(guiPrefsToSave(['-codepage', 'german'], undefined, { ...off, codepage: 'bracket' }))
      .toEqual({ codepage: 'bracket' });
  });
  it('the -charset alias is folded into codepage the same way', () => {
    expect(guiPrefsToSave(['-charset', 'german'], undefined, { ...off, codepage: 'bracket' }))
      .toEqual({ codepage: 'bracket' });
  });
  it('a saved sbcscgcsgid from argv is kept exactly as argv had it, untouched by the menu', () => {
    expect(guiPrefsToSave(['-sbcscgcsgid', '0x25110025', '-codepage', 'cp273'], undefined, { ...off, codepage: 'bracket' }))
      .toEqual({ codepage: 'bracket', sbcscgcsgid: '0x25110025' });
  });
});

/**
 * `menuPickPage` (15c, Task 9 mutation 8): the Code Page menu's click handler, pulled out of
 * `main.ts`'s `onCodePage` so it can be unit-tested -- `main.ts` itself has none. Resolves the
 * clicked name against the registry, then folds in `-sbcscgcsgid`'s override the way
 * `withSbcsCgcsgid` always does.
 */
describe('menuPickPage (15c)', () => {
  it('a page with no sbcsCgcsgid override is the registry page, unchanged', () => {
    expect(menuPickPage('cp273', undefined)).toEqual(resolveCodePage('cp273'));
  });
  it('the sbcsCgcsgid override applies, overriding the resolved page\'s own CGCSGID', () => {
    const page = menuPickPage('cp273', 0x25110025);
    expect(page.name).toBe('cp273');
    expect(page.cgcsgid).toBe(0x25110025);
    expect(page.cgcsgid).not.toBe(resolveCodePage('cp273').cgcsgid);
  });
});

describe('guiPrefsToSave with the host list (15b, spec item 18)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('saves noother when set, on or off, and leaves it out when never set', () => {
    expect(guiPrefsToSave(['-noother', 'on', 'vm'], undefined)).toEqual({ noother: true });
    expect(guiPrefsToSave(['-noother', 'off'], undefined, off)).toEqual({ noother: false });
    expect('noother' in guiPrefsToSave([], undefined, off)).toBe(false);
  });
  const W = { cwd: '/w', env: { REL: 'rel' }, home: '/h' };
  it('a relative hostsfile is saved absolute, against the given working directory', () => {
    const saved = guiPrefsToSave(['-hostsfile', 'my_hosts', 'vm'], undefined, undefined, W)['hostsfile'];
    expect(saved).toBe(absoluteForSave('my_hosts', W));
    expect(saved).not.toBe('my_hosts');
    expect(isAbsolute(saved as string)).toBe(true);
  });
  it('so on the Save Changed Options path too, beside the menu settings', () => {
    expect(guiPrefsToSave(['-hostsfile', 'my_hosts'], undefined, { ...off, scheme: 'green' }, W))
      .toEqual({ scheme: 'green', hostsfile: absoluteForSave('my_hosts', W) });
  });
  it('without a place given, the process\'s own working directory, environment and home', () => {
    const own = { cwd: process.cwd(), env: process.env, home: homedir() };
    expect(guiPrefsToSave(['-hostsfile', 'my_hosts'], undefined)['hostsfile'])
      .toBe(absoluteForSave('my_hosts', own));
  });
  it('a value that expands to an absolute path is kept as typed, and an absolute one unchanged', () => {
    expect(guiPrefsToSave(['-hostsfile', '~/ibm_hosts'], undefined, undefined, W)['hostsfile']).toBe('~/ibm_hosts');
    expect(guiPrefsToSave(['-hostsfile', '$HOME/ibm_hosts'], undefined, undefined, W)['hostsfile'])
      .toBe('$HOME/ibm_hosts');
    const abs = absoluteForSave('ibm_hosts', { ...W, cwd: process.cwd() });
    expect(guiPrefsToSave(['-hostsfile', abs], undefined, undefined, { ...W, cwd: '/elsewhere' })['hostsfile']).toBe(abs);
  });
  it('a ~ or $ value read from the working directory is resolved, using the given env', () => {
    for (const v of ['~bob/x', '$1x', '$REL/x']) {
      expect(guiPrefsToSave(['-hostsfile', v], undefined, undefined, W)['hostsfile']).toBe(absoluteForSave(v, W));
      expect(isAbsolute(guiPrefsToSave(['-hostsfile', v], undefined, undefined, W)['hostsfile'] as string)).toBe(true);
    }
  });
});

describe('startupHostsfile (15b item 3)', () => {
  it('reads -hostsfile with a host and without one (a dialog launch has none)', () => {
    expect(startupHostsfile(['-hostsfile', '/h/ibm_hosts'])).toBe('/h/ibm_hosts');
    expect(startupHostsfile(['-hostsfile', '/h/ibm_hosts', 'vm'])).toBe('/h/ibm_hosts');
    expect(startupHostsfile(['vm'])).toBeUndefined();
    expect(startupHostsfile([])).toBeUndefined();
  });
  it('the typed flag beats the preferences file\'s, which comes first in the argv', () => {
    expect(startupHostsfile(['-hostsfile', '/saved', '-hostsfile', '/typed'])).toBe('/typed');
  });
  it('THROWS on a bad argv rather than answering undefined, which would read the default file', () => {
    expect(() => startupHostsfile(['--bogus'])).toThrow(UsageError);
  });
});

describe('startupNoOther (spec item 14)', () => {
  it('reads -noother from the startup argv, and is off when it is absent or the argv does not parse', () => {
    expect(startupNoOther(['-noother', 'on'])).toBe(true);
    expect(startupNoOther(['-noother', 'off'])).toBe(false);
    expect(startupNoOther([])).toBe(false);
    expect(startupNoOther(['--bogus'])).toBe(false);
  });
});
