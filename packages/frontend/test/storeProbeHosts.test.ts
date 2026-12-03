/**
 * The store probe's host-list expectations (scripts/package-checks.mjs) against the app's OWN
 * code (host-list spec items 3, 5 and 17, Testing "Store probe"):
 *   - the staged file parses clean;
 *   - the app's default path is where stageHostsFile writes;
 *   - an absolute -hostsfile comes back as given;
 *   - the lines the checks wait for are exactly what hostsSeamLine and hostsMessage produce.
 * A check that waited for a line or path the app never prints would fail only on CI, after a
 * whole package run.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseHostsFile } from '../src/hostsFile.js';
import { hostsFilePath, hostsMessage, hostsSeamLine, loadHostsFile, type HostsFs } from '../src/hostsFileIo.js';
import {
  HOSTS_ENTRIES, HOSTS_FILE, HOSTS_TEXT, hostsErrorLine, hostsReadLine, outsideNoticeRe, stageHostsFile,
} from '../../../scripts/package-checks.mjs';

/** A staged default, as macRoute's stage puts it (inside the container). */
const P = '/Users/runner/Library/Containers/io.github.athornton.tn3270/Data/probe-2/user-data/ibm_hosts';
/** hostsOutsideSandbox's file: in the probe's scratch under RUNNER_TEMP, outside the container. */
const OUT = '/Users/runner/work/_temp/tn3270-store-probe-AbC123/hosts-outside-XyZ789/ibm_hosts';

describe('the store probe waits for the lines the app really prints', () => {
  it('the staged file parses to HOSTS_ENTRIES entries and no problems', () => {
    const parsed = parseHostsFile(HOSTS_TEXT);
    expect(parsed.problems).toEqual([]);
    expect(parsed.entries.map((e) => [e.name, e.type])).toEqual([['probe', 'primary'], ['probe-tls', 'alias']]);
    expect(parsed.entries).toHaveLength(HOSTS_ENTRIES);
    expect(HOSTS_FILE).toBe('ibm_hosts');
  });
  it('the paths: the app\'s default is where stageHostsFile writes; an absolute -hostsfile is kept as given', () => {
    // Host-native paths (the unit tests run on windows-latest and macos-latest too).
    const root = mkdtempSync(join(tmpdir(), 'probe-hosts-'));
    try {
      const ud = join(root, 'user-data');
      const o = { env: {}, home: root, cwd: root };
      expect(hostsFilePath({ defaultDir: ud, ...o })).toEqual({ path: stageHostsFile(ud), explicit: false });
      expect(stageHostsFile(ud)).toBe(join(ud, HOSTS_FILE));
      const out = join(root, 'hosts-outside-x', HOSTS_FILE);
      expect(hostsFilePath({ explicit: out, defaultDir: ud, ...o })).toEqual({ path: out, explicit: true });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('dialogConnects: the seam line of a default file read in a sandboxed build', () => {
    const fs: HostsFs = { readFile: (p) => { expect(p).toBe(P); return HOSTS_TEXT; } };
    const load = loadHostsFile(fs, { path: P, explicit: false }, { sandboxed: true });
    expect(load.state).toBe('read');
    expect(hostsSeamLine(load)).toBe(hostsReadLine(P));
    expect(hostsMessage(load)).toBeUndefined();
  });
  it('hostsOutsideSandbox: the seam line and the dialog notice when the sandbox refuses -hostsfile', () => {
    for (const code of ['EPERM', 'EACCES']) {
      const fs: HostsFs = {
        readFile: (p) => { throw Object.assign(new Error(`${code}: operation not permitted, open '${p}'`), { code }); },
      };
      const load = loadHostsFile(fs, { path: OUT, explicit: true }, { sandboxed: true });
      expect(load.state, code).toBe('error');
      expect(hostsSeamLine(load)).toBe(hostsErrorLine(OUT));
      expect(`connect: dialog notice ${hostsMessage(load)}`).toMatch(outsideNoticeRe(OUT));
      // Not sandboxed (MSIX, an ordinary build): no suffix, so the mac check would FAIL it.
      const plain = loadHostsFile(fs, { path: OUT, explicit: true }, { sandboxed: false });
      expect(`connect: dialog notice ${hostsMessage(plain)}`).not.toMatch(outsideNoticeRe(OUT));
    }
  });
});
