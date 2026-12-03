import { dirname } from 'node:path';
import type { PrefsFs } from '@tn3270/frontend';

/**
 * The recently used hosts (15b C, spec docs/superpowers/specs/2026-11-30-connect-from-running-window-design.md,
 * "The behaviour" 6-7): File -> Recent and the Connect dialog's host suggestions.
 *
 * HERE AND NOT IN main.ts, which imports electron and so cannot be loaded by vitest.
 *
 * x3270's model (`save_recent`, `Common/host.c:910`): newest first, de-duplicated by the host string
 * compared exactly (`strcmp`), trimmed to `maxRecent` (5), and the file RE-READ before every write
 * so other running instances' entries survive. Two deliberate differences: an entry is recorded
 * when a connect SUCCEEDS (x3270 records at the start, so a typo enters its list), and it carries
 * the TLS choice, which x3270 spells as an `L:` prefix in the host string itself.
 */
export interface RecentHost {
  /** The host spec as the user typed it: prefixes, LUs and port included. */
  readonly host: string;
  /** Whether TLS was on for it (`TlsOptions.kind !== 'plaintext'`). */
  readonly tls: boolean;
  /** When it last connected, in epoch milliseconds. */
  readonly time: number;
}

/** x3270's `maxRecent` default (`Common/glue.c:461`, `x3270/resources.c:110`). */
export const MAX_RECENT = 5;
/** In userData, beside `preferences.json`, which only Save Changed Options writes. */
export const RECENT_FILE = 'recent-hosts.json';

function isEntry(e: unknown): e is RecentHost {
  if (typeof e !== 'object' || e === null) return false;
  const r = e as Record<string, unknown>;
  return typeof r['host'] === 'string' && r['host'].trim() !== '' && typeof r['tls'] === 'boolean'
    && typeof r['time'] === 'number' && Number.isFinite(r['time']);
}

/**
 * The file's entries, or none. NEVER THROWS: an unreadable, malformed or future-version file reads
 * as empty and is overwritten by the next success -- a recent list is never worth a failure. One
 * bad entry in a good file is dropped on its own.
 */
export function parseRecent(text: string | undefined): RecentHost[] {
  if (text === undefined) return [];
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof v !== 'object' || v === null) return [];
  const o = v as Record<string, unknown>;
  const recent = o['recent'];
  if (o['version'] !== 1 || !Array.isArray(recent)) return [];
  return recent.filter(isEntry).map((e) => ({ host: e.host, tls: e.tls, time: e.time }));
}

/** `entry` merged into `existing`: one per host string (the newest wins), newest first, `max` kept. */
export function mergeRecent(existing: readonly RecentHost[], entry: RecentHost, max = MAX_RECENT): RecentHost[] {
  const byHost = new Map<string, RecentHost>();
  // `entry` FIRST and `>` strict, so on an equal time the new entry (and its TLS choice) wins.
  for (const e of [entry, ...existing]) {
    const had = byHost.get(e.host);
    if (had === undefined || e.time > had.time) byHost.set(e.host, e);
  }
  return [...byHost.values()].sort((a, b) => b.time - a.time).slice(0, max);
}

export function readRecent(path: string, fs: PrefsFs): RecentHost[] {
  try {
    return parseRecent(fs.readFile(path));
  } catch {
    return [];
  }
}

/**
 * Record one success: re-read the file (another instance may have written it), merge, write
 * atomically. NEVER THROWS: a failed write is returned as `error` for the caller to print, with the
 * merged list, which is what this instance shows either way.
 *
 * The temporary file carries the pid, unlike `savePrefs`'s: two instances can record at once here,
 * where a save is one user's click.
 */
export function recordRecent(path: string, entry: RecentHost, fs: PrefsFs, pid: number = process.pid):
  { readonly recent: RecentHost[]; readonly error?: string } {
  const recent = mergeRecent(readRecent(path, fs), entry);
  try {
    fs.mkdir(dirname(path));
    const tmp = `${path}.${pid}.tmp`;
    fs.writeFile(tmp, `${JSON.stringify({ version: 1, recent }, null, 2)}\n`);
    fs.rename(tmp, path);
    return { recent };
  } catch (err) {
    return { recent, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * A File -> Recent label. TLS on is the default and goes unsaid; off is said.
 *
 * `tls`, WHEN GIVEN, IS WHAT A PICK WILL REALLY DO (15b host list, item 12): a recent whose host is
 * an ibm_hosts entry's name connects with the entry's TLS, not its stored one, so the menu passes
 * the entry's. Absent means no entry matched, and the stored choice is what a pick uses.
 */
export function recentLabel(e: Pick<RecentHost, 'host' | 'tls'>, tls?: boolean): string {
  return (tls ?? e.tls) ? e.host : `${e.host} (no TLS)`;
}
