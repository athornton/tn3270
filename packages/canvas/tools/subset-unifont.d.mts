/** Types for `subset-unifont.mjs`, so the donor asset tests are typechecked. */
export const UNIFONT_SHA256: string;
export const THAI_LO: number;
export const THAI_HI: number;
export function subsetBdf(text: string, range: { lo: number; hi: number; comment: string }): string;
