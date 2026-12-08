/** Types for `gen-codepages.mjs`, so the freshness test is typechecked. */
export function constName(name: string): string;
export function readCp037(text: string): number[];
export function generate(unicodeC: string, fbX3270: string, cp037: readonly number[]): { files: Map<string, string> };
