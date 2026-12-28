import { applyGeometryChoice, type GeometryChoice } from '@tn3270/frontend';
import type { GeometrySetting } from '@tn3270/core';

/**
 * THE PURE HALVES OF TWO KINDS OF MENU HANDLER, out of main.ts for `mouseActions.ts`'s reason:
 * vitest cannot load main.ts, which imports Electron. Everything Electron-shaped is injected.
 */

/** What `callRenderer` needs of main.ts. */
export interface RendererCallDeps {
  /** main: `win.webContents.executeJavaScript`. */
  readonly run: (code: string) => Promise<unknown>;
  /** Show the failure on the status line (main: the `status-notice` send, a notice, not an error). */
  readonly warn: (message: string) => void;
  readonly report: (line: string) => void;
  readonly explain: (err: unknown) => string;
}

/**
 * RUN ONE OF THE EDIT MENU'S RENDERER CALLS -- Copy, Cut, Select All, Unselect -- AND CATCH IT
 * (2026-12-28). They went through `void win.webContents.executeJavaScript(...)`, and `void` on a
 * rejecting promise is what CREATES an unhandled rejection (measured on the transfer window; see
 * `onKeypad`'s note in main.ts): a renderer-side exception became one in main.
 *
 * A FAILURE IS SHOWN AND LOGGED, `openUrl`'s pattern: `<what> failed` on the status line, where
 * the screen and the selection stay as they were (nothing was lost, and the operator can try
 * again), and `edit: <what> failed: <reason>` on stdout. NEITHER CARRIES SELECTION TEXT: `code` is
 * a constant naming a renderer global, never logged, and the reason is the exception's own
 * message. A synchronous throw from `run` (a destroyed `webContents`) is handled the same way.
 * NEVER THROWS OR REJECTS, given deps that do not throw.
 */
export function callRenderer(what: string, code: string, deps: RendererCallDeps): void {
  let p: Promise<unknown>;
  try {
    p = deps.run(code);
  } catch (err) {
    p = Promise.reject(err);
  }
  p.catch((err: unknown) => {
    deps.warn(`${what} failed`);
    deps.report(`edit: ${what} failed: ${deps.explain(err)}`);
  });
}

/** What `applyMenuGeometry` needs of main.ts. */
export interface MenuGeometryDeps {
  /** main: `session.setGeometry`, which throws core's refusals. */
  readonly setGeometry: (next: GeometrySetting) => void;
  /** A NOTICE for the status line (main: stderr and the `status-notice` send). */
  readonly notice: (message: string) => void;
  /** A REFUSAL (main: `fail`, the full-screen message), already worded. */
  readonly fail: (message: string) => void;
  readonly explain: (err: unknown) => string;
  /**
   * The model's mono notice (main: `monoModelNotice`, which answers once per run), or omitted
   * where the operator chose mono and there is nothing to warn about (Options -> Color Mode).
   */
  readonly modelNotice?: (model: string) => string | undefined;
}

/**
 * ONE MODEL-MENU OR COLOR-MODE CHOICE, THE NOTICES ROUTED APART FROM THE REFUSALS (2026-12-28).
 *
 * `applyGeometryChoice` (`@tn3270/frontend`) owns the rule: a model the current oversize refuses is
 * applied with oversize None and the returned notice says so; every other refusal THROWS. The
 * reset notice and the mono notice are NOT FAILURES -- the choice was applied -- so they go to
 * `notice`, the status line, which keeps them across frames until the next key or click. Through
 * `fail()` until today, the red painter blacked the screen out for them and the next frame wiped
 * them. A throw still goes to `fail`, as every other failure in the window does.
 *
 * BOTH NOTICES AT ONCE (a non `-E` mono model picked under an oversize, the first `3278-` of the
 * run) are ONE notice, reset first: a new notice replaces the old on the status line, and the
 * reset changed a setting the operator did not touch, so it is the half the truncation must keep.
 */
export function applyMenuGeometry(
  current: GeometrySetting, choice: GeometryChoice, deps: MenuGeometryDeps,
): void {
  let reset: string | undefined;
  try {
    reset = applyGeometryChoice(current, choice, deps.setGeometry);
  } catch (err) {
    deps.fail(deps.explain(err));
    return;
  }
  const mono = 'model' in choice ? deps.modelNotice?.(choice.model) : undefined;
  const parts = [reset, mono].filter((m): m is string => m !== undefined);
  if (parts.length > 0) deps.notice(parts.join(' -- '));
}
