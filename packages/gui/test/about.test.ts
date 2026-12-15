import { describe, it, expect } from 'vitest';
import { resolveCodePage, type ConnectionInfo } from '@tn3270/core';
import { aboutCodePage, aboutFont, aboutModel, aboutText, type AboutConfig } from '../src/about.js';

const config: AboutConfig = {
  model: '3278-2-E', colorMode: '3279 color',
  codePage: { name: 'bracket', hostCodePage: '37', cgcsgid: 0x02b90025 },
  font: '3270 font (built in)', scheme: 'default', keymap: 'built in',
};
const on: ConnectionInfo = {
  connected: true, host: 'vm.example', port: 3270, lu: 'LU01', tn3270e: true,
  terminalType: 'IBM-3278-2-E', since: new Date('2026-11-24T21:00:00Z'),
  bytesIn: 1234, bytesOut: 56, recordsIn: 7,
};

describe('aboutText', () => {
  const t = aboutText('tn3270-gui 0.1.4', config, on, 'on (certificate verified)');
  it('starts with the version block', () => { expect(t.startsWith('tn3270-gui 0.1.4\n')).toBe(true); });
  it('has the configuration, with the code page and its CGCSGID as x3270 prints them (about.c:389-399)', () => {
    expect(t).toContain('Configuration');
    expect(t).toContain('Host EBCDIC code page: bracket (37)');
    expect(t).toContain('Host SBCS CGCSGID: GCSGID 697, CPGID 37');
    expect(t).toContain('Terminal type: IBM-3278-2-E');
  });
  it('has the connection: host, port, LU, TLS, TN3270E and the counters', () => {
    for (const s of ['Host: vm.example:3270', 'LU: LU01', 'TLS: on (certificate verified)', 'TN3270E: yes',
      'Connected since: 2026-11-24T21:00:00.000Z', 'Bytes in/out: 1234 / 56', 'Host records: 7']) {
      expect(t).toContain(s);
    }
  });
  it('disconnected: says so, and shows no counters', () => {
    const d = aboutText('v', config, { ...on, connected: false }, 'off');
    expect(d).toContain('not connected');
    expect(d).not.toContain('Bytes in/out');
    expect(d).not.toContain('LU01');
  });
});

/**
 * THE MODEL LINE FOLLOWS THE MENUS. It used to read argv's `-model`, so after the Model menu or
 * Options -> Color Mode changed the session's setting, About still showed the startup model.
 */
describe('aboutModel', () => {
  it('reads the session\'s current setting over the command line', () => {
    expect(aboutModel({ model: '3278-4-E' }, '3279-2-E')).toBe('3278-4-E');
    expect(aboutModel({ model: '3279-3-E' }, undefined)).toBe('3279-3-E');
  });
  it('falls back to the command line, then (default)', () => {
    expect(aboutModel({}, '3279-2-E')).toBe('3279-2-E');
    expect(aboutModel(undefined, '3278-2')).toBe('3278-2');   // a --terminal-type session has no setting
    expect(aboutModel(undefined, undefined)).toBe('(default)');
  });
});

/**
 * THE FONT LINE NAMES THE FONT IN USE (spec Amendment 8). It was the constant
 * '3270 font atlas (built in)', wrong after -efont or a View -> Font choice.
 */
describe('aboutFont', () => {
  it("names the font by x3270's menu label and by its -efont name", () => {
    expect(aboutFont('3270')).toBe('3270 Font (14 point), 3270 (built in)');
    expect(aboutFont('3270gt16')).toBe('16-point Font, 3270gt16 (built in)');
    expect(aboutFont('3270-20')).toBe('20-point Font, 3270-20 (built in)');
  });
});

/**
 * `aboutCodePage` (15c, Task 9 mutation 11): the three fields `AboutConfig.codePage` takes, off a
 * `CodePage`. `main.ts`'s `aboutNow` picks WHICH page to pass (`session.currentCodePage()`); that
 * call site has no unit test (main.ts has none) and is witnessed only by the Xvfb drive.
 */
describe('aboutCodePage', () => {
  it('reads name, hostCodePage and cgcsgid off the page', () => {
    expect(aboutCodePage(resolveCodePage('cp273'))).toEqual({
      name: 'cp273', hostCodePage: resolveCodePage('cp273').hostCodePage, cgcsgid: resolveCodePage('cp273').cgcsgid,
    });
  });
});
