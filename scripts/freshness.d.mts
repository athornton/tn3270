/** Types for `freshness.mjs`, so the tests that import it are typechecked too. */
export interface DistProblem {
  why: string;
  forceHint: string;
}
export function newest(dir: string, ...suffixes: string[]): number;
export function distStaleness(packagesRoot: string, pkgs: readonly string[]): DistProblem | undefined;
export function bakeImports(text: string): string[];
export function bakeStaleness(packagesRoot: string): DistProblem | undefined;
