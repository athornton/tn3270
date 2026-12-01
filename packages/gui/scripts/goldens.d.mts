/** Types for `goldens.mjs`, so the tests that import it are typechecked too. */
export interface ShotCase {
  readonly name: string;
  readonly trace: string;
  readonly host: string;
  /** `WxH`, the capture size the case must produce. */
  readonly size: string;
  readonly extraArgv?: readonly string[];
  readonly keys?: string;
}
export const CASES: readonly ShotCase[];
export const GOLDEN_DIR: string;
export interface PngShape {
  readonly width: number;
  readonly height: number;
  readonly colours: number;
}
export function pngShape(path: string): PngShape;
/** Rows of `r,g,b` strings; throws if the rectangle is not wholly inside the image. */
export function pngCrop(path: string, x: number, y: number, width: number, height: number): string[][];
