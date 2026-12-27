import { describe, it, expect } from 'vitest';
import {
  GUI_PREF_KEYS, TUI_PREF_KEYS, prefsToArgv, argvToPrefs, parsePrefsJson, oversizeFlagValue,
  loadPrefs, savePrefs, type PrefsFs,
} from '../src/prefs.js';

describe('prefsToArgv', () => {
  it('maps each type to its flag form', () => {
    const r = prefsToArgv({ model: '3278-4-E', visualbell: true, ddm: false, colors: 256, cafile: '/ca.pem' }, TUI_PREF_KEYS);
    expect(r.argv).toEqual(['-model', '3278-4-E', '-visualbell', '-ddm', 'off', '--colors', '256', '-cafile', '/ca.pem']);
    expect(r.warnings).toEqual([]);
  });
  it('visualbell false emits nothing', () => {
    expect(prefsToArgv({ visualbell: false }, GUI_PREF_KEYS).argv).toEqual([]);
  });
  it('nomouse is a TUI bare key, and the GUI does not know it', () => {
    expect(prefsToArgv({ nomouse: true }, TUI_PREF_KEYS).argv).toEqual(['-nomouse']);
    expect(prefsToArgv({ nomouse: false }, TUI_PREF_KEYS).argv).toEqual([]);
    expect(argvToPrefs(['-nomouse', 'vm'], TUI_PREF_KEYS)).toEqual({ nomouse: true });
    expect(prefsToArgv({ nomouse: true }, GUI_PREF_KEYS).warnings).toEqual(['ignoring unknown key "nomouse"']);
  });
  it('an unknown key is a warning and skipped', () => {
    const r = prefsToArgv({ color: 'red', model: '3278-2' }, GUI_PREF_KEYS);
    expect(r.argv).toEqual(['-model', '3278-2']);
    expect(r.warnings).toEqual(['ignoring unknown key "color"']);
  });
  it('a refused key is a warning saying why, and skipped', () => {
    const r = prefsToArgv({ insecure: true, host: 'vm' }, GUI_PREF_KEYS);
    expect(r.argv).toEqual([]);
    expect(r.warnings[0]).toMatch(/^ignoring "insecure": .*TLS/);
    expect(r.warnings[1]).toMatch(/^ignoring "host": /);
  });
  it('colors is TUI only', () => {
    expect(prefsToArgv({ colors: 16 }, GUI_PREF_KEYS).warnings).toEqual(['ignoring unknown key "colors"']);
  });
  it('a value of the wrong type throws, naming the key', () => {
    expect(() => prefsToArgv({ model: 4 }, GUI_PREF_KEYS)).toThrow('"model" must be a string');
    expect(() => prefsToArgv({ ddm: 'off' }, GUI_PREF_KEYS)).toThrow('"ddm" must be true or false');
  });
});

describe('parsePrefsJson', () => {
  it('accepts an object, refuses anything else', () => {
    expect(parsePrefsJson('{"model":"3278-2"}')).toEqual({ model: '3278-2' });
    expect(() => parsePrefsJson('[1]')).toThrow('must be a JSON object');
    expect(() => parsePrefsJson('{nope')).toThrow(/not valid JSON/);
  });
});

describe('argvToPrefs, the inverse', () => {
  it('collects stored flags, last one winning, and skips everything else', () => {
    const p = argvToPrefs(['-model', '3278-2', '-insecure', '-model', '3278-4-E', '-ddm', 'off',
      '-visualbell', '-scheme', 'green', 'vm.example:3270', '-devname', 'x==='], GUI_PREF_KEYS);
    expect(p).toEqual({ model: '3278-4-E', ddm: false, visualbell: true, scheme: 'green' });
  });
  it('skips a non-stored flag\'s value, even one that looks like a stored flag', () => {
    expect(argvToPrefs(['-devname', '-visualbell', '--terminal-type', '-model'], GUI_PREF_KEYS)).toEqual({});
  });
  it('reads an alias as its key', () => {
    expect(argvToPrefs(['-charset', 'cp037'], GUI_PREF_KEYS)).toEqual({ codepage: 'cp037' });
  });
  it('round-trips with prefsToArgv', () => {
    const prefs = { model: '3278-4-E', oversize: 'auto', codepage: 'cp037', tn3270e: true, cafile: '/c' };
    expect(argvToPrefs(prefsToArgv(prefs, GUI_PREF_KEYS).argv, GUI_PREF_KEYS)).toEqual(prefs);
  });
  it('round-trips cc, stored as the string -cc takes', () => {
    expect(prefsToArgv({ cc: '46:48' }, GUI_PREF_KEYS).argv).toEqual(['-cc', '46:48']);
    expect(argvToPrefs(['-cc', '46:48', 'vm'], GUI_PREF_KEYS)).toEqual({ cc: '46:48' });
  });
  it('skips -cc\'s value where cc is not stored (the TUI\'s keys)', () => {
    expect(argvToPrefs(['-cc', '-model', 'vm'], TUI_PREF_KEYS)).toEqual({});
  });
  it('round-trips sbcscgcsgid, stored as the string the flag takes', () => {
    const prefs = { codepage: 'cp037', sbcscgcsgid: '0x02b70474' };
    expect(argvToPrefs(prefsToArgv(prefs, GUI_PREF_KEYS).argv, GUI_PREF_KEYS)).toEqual(prefs);
  });
});

describe('oversizeFlagValue', () => {
  it.each([[{ kind: 'none' }, 'none'], [{ kind: 'auto' }, 'auto'], [{ kind: 'fixed', rows: 62, cols: 160 }, '160x62']] as const)(
    '%o is %s', (o, s) => { expect(oversizeFlagValue(o)).toBe(s); });
});

function memFs(files: Record<string, string> = {}): PrefsFs & { files: Record<string, string>; ops: string[] } {
  const ops: string[] = [];
  return {
    files, ops,
    readFile: (p) => files[p],
    writeFile: (p, t) => { ops.push(`write ${p}`); files[p] = t; },
    rename: (a, b) => { ops.push(`rename ${a} ${b}`); files[b] = files[a]!; delete files[a]; },
    mkdir: (p) => { ops.push(`mkdir ${p}`); },
  };
}

describe('loadPrefs and savePrefs', () => {
  it('a missing file is no preferences', () => {
    expect(loadPrefs('/c/tui.json', TUI_PREF_KEYS, memFs())).toEqual({ argv: [], warnings: [] });
  });
  it('errors and warnings name the file', () => {
    expect(() => loadPrefs('/c/tui.json', TUI_PREF_KEYS, memFs({ '/c/tui.json': '{x' }))).toThrow(/^tui\.json: not valid JSON/);
    expect(loadPrefs('/c/tui.json', TUI_PREF_KEYS, memFs({ '/c/tui.json': '{"zz":1}' })).warnings)
      .toEqual(['tui.json: ignoring unknown key "zz"']);
  });
  it('saves atomically, creating the directory', () => {
    const fs = memFs();
    expect(savePrefs('/c/d/p.json', { model: '3278-2' }, GUI_PREF_KEYS, fs)).toBe(1);
    expect(fs.ops).toEqual(['mkdir /c/d', 'write /c/d/p.json.tmp', 'rename /c/d/p.json.tmp /c/d/p.json']);
    expect(JSON.parse(fs.files['/c/d/p.json']!)).toEqual({ model: '3278-2' });
  });
  it('keeps keys this version does not store, and replaces the ones it does', () => {
    const fs = memFs({ '/p.json': '{"future":42,"model":"3278-2","scheme":"green"}' });
    savePrefs('/p.json', { model: '3278-4-E' }, GUI_PREF_KEYS, fs);
    expect(JSON.parse(fs.files['/p.json']!)).toEqual({ future: 42, model: '3278-4-E' });
  });
});

describe('the mono key', () => {
  it('is stored, bare, in both front ends, and round-trips', () => {
    expect(prefsToArgv({ mono: true }, GUI_PREF_KEYS).argv).toEqual(['-mono']);
    expect(argvToPrefs(['-mono', 'vm'], TUI_PREF_KEYS)).toEqual({ mono: true });
  });
});

describe('B2 Part 2a keys', () => {
  const key = (keys: typeof GUI_PREF_KEYS, k: string) => keys.find((d) => d.key === k);
  it('highlightbold is a bare key for the GUI and the TUI', () => {
    for (const keys of [GUI_PREF_KEYS, TUI_PREF_KEYS]) {
      expect(key(keys, 'highlightbold')).toEqual({ key: 'highlightbold', flag: '-highlightbold', type: 'bare' });
    }
  });
  it('cursorcolor is a bare key for the GUI only: a terminal draws its own cursor', () => {
    expect(key(GUI_PREF_KEYS, 'cursorcolor')).toEqual({ key: 'cursorcolor', flag: '-cursorcolor', type: 'bare' });
    expect(key(TUI_PREF_KEYS, 'cursorcolor')).toBeUndefined();
  });
  it('nooverlaypaste and marginedpaste are bare keys for the GUI only (15d piece C1)', () => {
    expect(key(GUI_PREF_KEYS, 'nooverlaypaste')).toEqual({ key: 'nooverlaypaste', flag: '-nooverlaypaste', type: 'bare' });
    expect(key(GUI_PREF_KEYS, 'marginedpaste')).toEqual({ key: 'marginedpaste', flag: '-marginedpaste', type: 'bare' });
    expect(key(TUI_PREF_KEYS, 'nooverlaypaste')).toBeUndefined();
    expect(key(TUI_PREF_KEYS, 'marginedpaste')).toBeUndefined();
    const argv = prefsToArgv({ nooverlaypaste: true, marginedpaste: true }, GUI_PREF_KEYS).argv;
    expect(argv).toEqual(['-nooverlaypaste', '-marginedpaste']);
    expect(argvToPrefs(argv, GUI_PREF_KEYS)).toEqual({ nooverlaypaste: true, marginedpaste: true });
  });
  it('selecturl is a bare key for the GUI only (15d piece C2)', () => {
    expect(key(GUI_PREF_KEYS, 'selecturl')).toEqual({ key: 'selecturl', flag: '-selecturl', type: 'bare' });
    expect(key(TUI_PREF_KEYS, 'selecturl')).toBeUndefined();
    const argv = prefsToArgv({ selecturl: true }, GUI_PREF_KEYS).argv;
    expect(argv).toEqual(['-selecturl']);
    expect(argvToPrefs(argv, GUI_PREF_KEYS)).toEqual({ selecturl: true });
  });
  it('scale and appearance are the GUI\'s alone (B2 Part 2b): a terminal has no window to size', () => {
    expect(key(GUI_PREF_KEYS, 'scale')).toEqual({ key: 'scale', flag: '-scale', type: 'number' });
    expect(key(GUI_PREF_KEYS, 'appearance')).toEqual({ key: 'appearance', flag: '-appearance', type: 'string' });
    expect(key(TUI_PREF_KEYS, 'scale')).toBeUndefined();
    expect(key(TUI_PREF_KEYS, 'appearance')).toBeUndefined();
  });
  it('both round-trip', () => {
    const argv = prefsToArgv({ highlightbold: true, cursorcolor: true }, GUI_PREF_KEYS).argv;
    expect(argv).toEqual(['-highlightbold', '-cursorcolor']);
    expect(argvToPrefs(argv, GUI_PREF_KEYS)).toEqual({ highlightbold: true, cursorcolor: true });
  });
});

describe('the efont key (B3)', () => {
  const key = (keys: typeof GUI_PREF_KEYS, k: string) => keys.find((d) => d.key === k);
  it('is a string key for the GUI only: a terminal draws in its own font', () => {
    expect(key(GUI_PREF_KEYS, 'efont')).toEqual({ key: 'efont', flag: '-efont', type: 'string' });
    expect(key(TUI_PREF_KEYS, 'efont')).toBeUndefined();
  });
  it('round-trips', () => {
    expect(prefsToArgv({ efont: '3270gt16' }, GUI_PREF_KEYS)).toEqual({ argv: ['-efont', '3270gt16'], warnings: [] });
    expect(argvToPrefs(['-efont', '3270gt16', 'vm'], GUI_PREF_KEYS)).toEqual({ efont: '3270gt16' });
  });
  it('the TUI warns about it and skips it', () => {
    expect(prefsToArgv({ efont: '3270gt16' }, TUI_PREF_KEYS))
      .toEqual({ argv: [], warnings: ['ignoring unknown key "efont"'] });
  });
  it('a non-string value is refused with the key named', () => {
    expect(() => prefsToArgv({ efont: 16 }, GUI_PREF_KEYS)).toThrow('"efont" must be a string');
  });
});

describe('the host-list keys (15b, spec items 18-19)', () => {
  const key = (keys: typeof GUI_PREF_KEYS, k: string) => keys.find((d) => d.key === k);
  it('hostsfile is a string key for both front ends: c3270 reads the file too', () => {
    for (const keys of [GUI_PREF_KEYS, TUI_PREF_KEYS]) {
      expect(key(keys, 'hostsfile')).toEqual({ key: 'hostsfile', flag: '-hostsfile', type: 'string' });
    }
  });
  it('noother is an on/off key for the GUI only: c3270 has no menu to hide', () => {
    expect(key(GUI_PREF_KEYS, 'noother')).toEqual({ key: 'noother', flag: '-noother', type: 'onoff' });
  });
  it('both round-trip, off included', () => {
    const argv = prefsToArgv({ hostsfile: '/h/ibm_hosts', noother: false }, GUI_PREF_KEYS).argv;
    expect(argv).toEqual(['-hostsfile', '/h/ibm_hosts', '-noother', 'off']);
    expect(argvToPrefs([...argv, 'vm'], GUI_PREF_KEYS)).toEqual({ hostsfile: '/h/ibm_hosts', noother: false });
    expect(argvToPrefs(['-hostsfile', '~/ibm_hosts', 'vm'], TUI_PREF_KEYS)).toEqual({ hostsfile: '~/ibm_hosts' });
  });
  it('the TUI warns about noother and skips it', () => {
    expect(key(TUI_PREF_KEYS, 'noother')).toBeUndefined();
    expect(prefsToArgv({ noother: true }, TUI_PREF_KEYS))
      .toEqual({ argv: [], warnings: ['ignoring unknown key "noother"'] });
  });
  it('a value of the wrong type is refused with the key named', () => {
    expect(() => prefsToArgv({ hostsfile: true }, TUI_PREF_KEYS)).toThrow('"hostsfile" must be a string');
    expect(() => prefsToArgv({ noother: 'on' }, GUI_PREF_KEYS)).toThrow('"noother" must be true or false');
  });
});
