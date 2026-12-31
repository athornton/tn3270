/** Types for `package-checks.mjs`, so the tests (and store-probe's) that import it are typechecked too. */
export interface Staged { trace: string; shot: string; userData: string }
/** A route the checks launch; see "THE ROUTE" in package-checks.mjs. */
export interface Route {
  exe: string;
  prefix: string[];
  env: Record<string, string>;
  installDir?: string;
  /** Windows: where the survivor check looks (by ExecutablePath). Default `installDir`. */
  processDir?: string;
  /** Where a launch's trace, capture and userData live; `dir` is its fresh directory. Default `defaultStage`. */
  stage?: (dir: string) => Staged;
  /** Adds TN3270_GUI_PROBE=1 and returns the `probe:` line seen. Default false. */
  probe?: boolean;
}
/** A check's result: `note` for the ok line, `probe` the last `probe:` line (null unless `route.probe`). */
export interface CheckResult { note: string; probe: string | null }
export type Check = (route: Route, work: string) => Promise<CheckResult>;
export const TRACE: string;
export const GOLDEN: string;
export const GOLDEN_PNG: string;
export const LAUNCH_MS: number;
/** Every TN3270_GUI_* variable main.ts reads: '' (absent), or undefined for a numeric knob (`start` deletes it). */
export const NO_SEAMS: Readonly<Record<string, string | undefined>>;
export function defaultStage(dir: string): Staged;
export function routeDefaults(route: Route): {
  stage: (dir: string) => Staged; probe: boolean; processDir: string | undefined;
};
export function switches(userData: string): string[];
/** Waits for the launch to exit by itself, up to `ms`: true when it did. Leaves no timer pending. */
export function exitedWithin(p: { closed: Promise<unknown> }, ms: number): Promise<boolean>;
/** A started launch (smoke-lib's `launch`): output growing as it runs. */
export interface Started {
  child: import('node:child_process').ChildProcessWithoutNullStreams; stdout: string; stderr: string; exited: boolean;
  closed: Promise<{ code: number | null; signal: string | null }>;
}
/** Starts the route's app (NO_SEAMS, the probe seam, TN3270_GUI_MAIN and APP_SANDBOX_CONTAINER_ID removed). */
export function start(route: Route, args: string[], extraEnv: Record<string, string>, cwd: string,
  opts?: { display?: (env: Record<string, string | undefined>) => Promise<Record<string, string | undefined>> }): Promise<Started>;
export function probeSeen(stdout: string): string | null;
export function winProcessesUnder(dir: string): string[];
export const drawsGolden: Check;
export const dialogConnects: Check;
/** The GUI's default hosts file name in its userData (host-list spec item 3). */
export const HOSTS_FILE: string;
/** The staged file: HOSTS_ENTRIES entries, no problems. */
export const HOSTS_TEXT: string;
export const HOSTS_ENTRIES: number;
/** `hosts: <HOSTS_ENTRIES> entries from <path> (0 problems)`. */
export function hostsReadLine(path: string): string;
/** `hosts: error (<path>)`. */
export function hostsErrorLine(path: string): string;
/** The driver's `connect: dialog notice cannot read hosts file <path>: ... (outside the app's sandbox)` line. */
export function outsideNoticeRe(path: string): RegExp;
/** Writes HOSTS_TEXT to `<userData>/ibm_hosts` (creating userData) and returns that path. */
export function stageHostsFile(userData: string): string;
/** The last line-start `hosts: ` line, or null. */
export function hostsSeen(stdout: string): string | null;
/** A mac-route-only check (store-probe MAC_CHECKS): a -hostsfile outside the container, refused. */
export const hostsOutsideSandbox: Check;
/** Task 10's text golden for TRACE: what `savesScreen`'s file must hold. */
export const SCREEN_GOLDEN: string;
/** The save's file name (`.txt`, so the app writes text). */
export const SCREEN_FILE: string;
/** The keys seam's steps: a `wait:` on the trace's last screen, then `menu:save-screen`. */
export const SCREEN_KEYS: string;
/** A screen-save launch's user arguments, before the switches. */
export const SCREEN_ARGS: readonly string[];
/** The seams a screen-save launch sets: replay, keys, the save dialog's stand-in, and the wait bound. */
export function screenSaveEnv(trace: string, screenPath: string): Record<string, string>;
/** main.ts `notify`'s `screen save failed: EPERM|EACCES ... <path>` line. */
export function screenRefusedRe(path: string): RegExp;
/** In CHECKS: Save Screen Contents through the seam into the stage's userData, matching SCREEN_GOLDEN. */
export const savesScreen: Check;
/** A mac-route-only check (store-probe MAC_CHECKS): a screen save outside the container, refused. */
export const saveOutsideSandbox: Check;
export const CHECKS: ReadonlyArray<readonly [string, Check]>;
