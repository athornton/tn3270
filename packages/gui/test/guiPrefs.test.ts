import { describe, it, expect } from 'vitest';
import { guiEffectiveArgv, guiPrefsToSave, startupAppearance, startupModel } from '../src/guiPrefs.js';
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
    expect(() => guiEffectiveArgv([], '/u/preferences.json', mem({ '/u/preferences.json': '{"codepage":"cp273"}' }), () => {}))
      .toThrow(/^preferences\.json: -codepage: use one of/);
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
