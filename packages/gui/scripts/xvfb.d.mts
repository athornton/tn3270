/** Types for `xvfb.mjs`, so the tests that import it are typechecked too. */
export const electron: string;
export function ensureDisplay(): string;
export function guiEnv(extra?: Record<string, string | undefined>): Record<string, string | undefined>;
/** A private Xvfb started by `privateDisplay`. */
export interface PrivateDisplay {
  /** `:N`, the free number the server chose. */
  readonly display: string;
  readonly pid: number | undefined;
  /** SIGKILL by PID; true once it has exited, false if it is still there 5 s later. */
  stop(): Promise<boolean>;
}
export function privateDisplay(screen: string): Promise<PrivateDisplay>;
export function guiMain(): string;
export function guiMainLabel(): string;
export interface StalenessProblem {
  why: string;
  fix: string;
}
export function staleness(
  main: string,
  pkgs: readonly string[],
  packagesRoot?: string,
): StalenessProblem | undefined;
