import { describe, it, expect } from 'vitest';
import { Screen, Keyboard, Oia, cp037, type CutOutcome, type LightpenOutcome } from '@tn3270/core';
import {
  DEFAULT_CHAR_CLASS, newClickState, parseCharClass, type ClickSession, type LightpenSession,
} from '@tn3270/frontend';
import { handleCut, handleMouseAction, openUrl, type MouseDeps, type OpenUrlDeps } from '../src/mouseActions.js';

/**
 * 24x80, "OPTION ===>" at 1..11 on row 0, the cursor at 500, 3270 mode switchable. Its
 * `lightpenSelect` records each address and returns `pen.outcome`: the rules behind it are core's
 * and tested there, so what this file pins is only what the arm does with each outcome.
 */
type Stub = ClickSession & LightpenSession & {
  screen: Screen;
  mode: { in3270: boolean };
  pen: { lightpens: number[]; outcome: LightpenOutcome };
};
function stub(): Stub {
  const screen = new Screen({ rows: 24, cols: 80 });
  screen.setFieldAttribute(0, 0x00);
  [...cp037.encode('OPTION ===>')].forEach((b, i) => { screen.setChar(1 + i, b); });
  screen.cursor = 500;
  const keyboard = new Keyboard(screen, new Oia());
  const mode = { in3270: true };
  const pen: Stub['pen'] = { lightpens: [], outcome: { kind: 'sent', aid: 'select' } };
  return {
    screen, keyboard, mode, pen, is3270Mode: () => mode.in3270,
    lightpenSelect: (addr) => { pen.lightpens.push(addr); return pen.outcome; },
  };
}

/** Deps that record every call, IN ORDER, in one list: the order is half of what is asserted. */
function deps(over: Partial<MouseDeps> = {}): MouseDeps & { calls: string[]; session: Stub } {
  const calls: string[] = [];
  const session = stub();
  return {
    session,
    clickState: newClickState(),
    charClasses: DEFAULT_CHAR_CLASS,
    send: () => { calls.push('send'); },
    select: (r, gen) => { calls.push(`select ${r.top},${r.left}-${r.bottom},${r.right} gen=${gen}`); },
    primary: (t) => { calls.push(`primary ${JSON.stringify(t)}`); },
    report: (l) => { calls.push(`log ${l}`); },
    selectUrl: () => false,
    open: (url) => { calls.push(`open ${url}`); },
    calls,
    ...over,
  } as MouseDeps & { calls: string[]; session: Stub };
}

const click = (row: number, col: number, clicks: 1 | 2 | 3, gen = 7) => ({ kind: 'click', row, col, clicks, gen });

describe('handleMouseAction', () => {
  it('leaves every other kind to main', () => {
    const d = deps();
    expect(handleMouseAction({ kind: 'enter' }, d)).toBe(false);
    expect(handleMouseAction({ kind: 'copy' }, d)).toBe(false);
    expect(d.calls).toEqual([]);
  });

  it('click 1 moves the cursor, logs, and repaints, with no select', () => {
    const d = deps();
    expect(handleMouseAction(click(2, 20, 1), d)).toBe(true);
    expect(d.session.screen.cursor).toBe(180);
    expect(d.calls).toEqual(['log click 1 at (2,20): moved cursor=180', 'send']);
  });

  it('a double-click REPAINTS FIRST, THEN answers select with the click\'s gen (onFrame clears the selection)', () => {
    const d = deps();
    handleMouseAction(click(0, 3, 2, 41), d);
    expect(d.calls).toEqual(['log click 2 at (0,3): selected 0,1-0,6', 'send', 'select 0,1-0,6 gen=41']);
  });

  it('a triple-click selects the line, in the same order', () => {
    const d = deps();
    handleMouseAction(click(5, 9, 3, 2), d);
    expect(d.calls).toEqual(['log click 3 at (5,9): selected 5,0-5,79', 'send', 'select 5,0-5,79 gen=2']);
  });

  it('a dropped click only logs: off the screen, or click 1 outside 3270 mode', () => {
    const d = deps();
    handleMouseAction(click(24, 0, 1), d);
    d.session.mode.in3270 = false;
    handleMouseAction(click(1, 1, 1), d);
    expect(d.calls).toEqual([
      'log click 1 at (24,0): dropped, off the screen (24x80)',
      'log click 1 at (1,1): dropped, not in 3270 mode',
    ]);
    expect(d.session.screen.cursor).toBe(500);
  });

  it('words an off-screen drop with the CURRENT screen size, not a 24x80 assumption', () => {
    const session = stub();
    const big = new Screen({ rows: 32, cols: 80 });
    const d = deps({ session: { ...session, screen: big, keyboard: new Keyboard(big, new Oia()) } });
    handleMouseAction(click(32, 0, 1), d);
    expect(d.calls).toEqual(['log click 1 at (32,0): dropped, off the screen (32x80)']);
  });

  it('uses the charClasses it is given (-cc)', () => {
    // `===>` at 8..11: by default `===` is a word and `>` is not; `-cc 61-62:48` joins them.
    const plain = deps();
    handleMouseAction(click(0, 9, 2), plain);
    expect(plain.calls[0]).toBe('log click 2 at (0,9): selected 0,8-0,10');
    const d = deps({ charClasses: parseCharClass('61-62:48') });
    handleMouseAction(click(0, 9, 2), d);
    expect(d.calls[0]).toBe('log click 2 at (0,9): selected 0,8-0,11');
  });

  it('keeps ONE ClickState across clicks: click 2 puts back the cursor click 1 moved', () => {
    const d = deps();
    handleMouseAction(click(0, 3, 1), d);
    expect(d.session.screen.cursor).toBe(3);
    handleMouseAction(click(0, 3, 2), d);
    expect(d.session.screen.cursor).toBe(500);
  });

  it.each([
    [{ row: 1.5, col: 0, clicks: 1, gen: 1 }, 'click row must be a non-negative integer'],
    [{ row: 0, col: '3', clicks: 1, gen: 1 }, 'click col must be a non-negative integer'],
    [{ row: 0, col: 0, clicks: 4, gen: 1 }, 'click clicks must be 1, 2 or 3'],
    [{ row: 0, col: 0, clicks: 1 }, 'click gen must be a non-negative integer'],
  ])('DROPS a malformed click %j with a line, and never throws or touches the session', (fields, msg) => {
    const d = deps();
    expect(handleMouseAction({ kind: 'click', ...fields }, d)).toBe(true);
    expect(d.calls).toEqual([`log action dropped: click: ${msg}`]);
    expect(d.session.screen.cursor).toBe(500);
  });

  it('lightpen selects the cell\'s address, logs the outcome, and repaints', () => {
    const d = deps();
    expect(handleMouseAction({ kind: 'lightpen', row: 2, col: 1 } as never, d)).toBe(true);
    expect(d.session.pen.lightpens).toEqual([161]);
    expect(d.calls).toEqual(['log lightpen at (2,1): sent select', 'send']);
  });

  it('a toggled lightpen repaints: the designator changed, and core emits no screen event', () => {
    const d = deps();
    d.session.pen.outcome = { kind: 'toggled', designator: '?' };
    handleMouseAction({ kind: 'lightpen', row: 0, col: 5 } as never, d);
    expect(d.calls).toEqual(['log lightpen at (0,5): toggled to ?', 'send']);
  });

  it('a bell lightpen repaints too: it reached the screen, as sent and toggled did', () => {
    const d = deps();
    d.session.pen.outcome = { kind: 'bell', reason: 'not selectable' };
    handleMouseAction({ kind: 'lightpen', row: 0, col: 5 } as never, d);
    expect(d.calls).toEqual(['log lightpen at (0,5): bell, not selectable', 'send']);
  });

  it('a refused lightpen only logs, with no repaint', () => {
    const d = deps();
    d.session.pen.outcome = { kind: 'refused', reason: 'keyboard locked' };
    handleMouseAction({ kind: 'lightpen', row: 0, col: 5 } as never, d);
    expect(d.session.pen.lightpens).toEqual([5]);
    expect(d.calls).toEqual(['log lightpen at (0,5): refused, keyboard locked']);
  });

  it('an off-screen lightpen is dropped with the screen size, unselected, unrepainted', () => {
    const d = deps();
    handleMouseAction({ kind: 'lightpen', row: 24, col: 0 } as never, d);
    expect(d.session.pen.lightpens).toEqual([]);
    expect(d.calls).toEqual(['log lightpen at (24,0): dropped, off the screen (24x80)']);
  });

  it('DROPS a malformed lightpen with a line, and never selects', () => {
    const d = deps();
    expect(handleMouseAction({ kind: 'lightpen', row: -1, col: 0 } as never, d)).toBe(true);
    expect(d.session.pen.lightpens).toEqual([]);
    expect(d.calls)
      .toEqual(['log action dropped: lightpen: lightpen row must be a non-negative integer']);
  });

  it('selected writes PRIMARY with the rect\'s text and logs only the length', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } } as never, d);
    expect(d.calls).toEqual(['primary "OPTION"', 'log primary: 6 chars']);
  });

  it('selected over blanks leaves PRIMARY alone and logs 0', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 3, left: 0, bottom: 3, right: 0 } } as never, d);
    expect(d.calls).toEqual(['log primary: 0 chars']);
  });

  it('PRIMARY NEVER CARRIES HIDDEN TEXT: a whole row over a password field writes nothing', () => {
    const d = deps();
    // 0x0C: a non-display (hidden) field attribute at 0, "SECRET" typed into it from 1.
    d.session.screen.setFieldAttribute(0, 0x0c);
    [...cp037.encode('SECRET')].forEach((b, i) => { d.session.screen.setChar(1 + i, b); });
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 79 } } as never, d);
    expect(d.calls).toEqual(['log primary: 0 chars']);
  });

  it('selected with no PRIMARY (not Linux) is ignored silently', () => {
    const d = deps({ primary: undefined });
    expect(handleMouseAction({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } } as never, d)).toBe(true);
    expect(d.calls).toEqual([]);
  });

  it('DROPS a selected with a malformed rect', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 4.5 } } as never, d);
    handleMouseAction({ kind: 'selected' }, d);
    expect(d.calls).toEqual([
      'log action dropped: selected: selected rect right must be an integer',
      'log action dropped: selected: selected needs a rect object',
    ]);
  });
});

describe('handleMouseAction: Select URL (15d piece C2)', () => {
  /** `https://example.com/x` on row 2 from col 1 (addresses 161..181), in the stub's one field. */
  function withUrl(over: Partial<MouseDeps> = {}) {
    const d = deps(over);
    [...cp037.encode('https://example.com/x')].forEach((b, i) => { d.session.screen.setChar(161 + i, b); });
    return d;
  }

  it('with selectUrl on, a double click on the URL answers select and then calls open ONCE with that url', () => {
    const d = withUrl({ selectUrl: () => true });
    handleMouseAction(click(2, 12, 2, 5), d);
    expect(d.calls).toEqual([
      'log click 2 at (2,12): selected 2,1-2,21', 'send', 'select 2,1-2,21 gen=5', 'open https://example.com/x',
    ]);
  });

  it('with selectUrl off, the same click selects a word and never calls open', () => {
    const d = withUrl();
    handleMouseAction(click(2, 12, 2, 5), d);
    // Just `example`, the word under the pointer, and no open.
    expect(d.calls).toEqual(['log click 2 at (2,12): selected 2,9-2,15', 'send', 'select 2,9-2,15 gen=5']);
  });

  it('a selected outcome with no url (a plain word, selectUrl on) never calls open', () => {
    const d = withUrl({ selectUrl: () => true });
    handleMouseAction(click(0, 3, 2), d);
    expect(d.calls).toEqual(['log click 2 at (0,3): selected 0,1-0,6', 'send', 'select 0,1-0,6 gen=7']);
  });

  it('reads the getter on EVERY click, so the Options toggle takes effect at once', () => {
    let on = false;
    const d = withUrl({ selectUrl: () => on });
    handleMouseAction(click(2, 12, 2, 1), d);
    on = true;
    handleMouseAction(click(2, 12, 2, 2), d);
    on = false;
    handleMouseAction(click(2, 12, 2, 3), d);
    expect(d.calls.filter((c) => c.startsWith('open'))).toEqual(['open https://example.com/x']);
  });

  it('a click 1 or 3 on the URL never opens it, even with selectUrl on', () => {
    const d = withUrl({ selectUrl: () => true });
    handleMouseAction(click(2, 12, 1), d);
    handleMouseAction(click(2, 12, 3), d);
    expect(d.calls.filter((c) => c.startsWith('open'))).toEqual([]);
  });
});

describe('openUrl (15d piece C2): main\'s open dep', () => {
  function od(over: Partial<OpenUrlDeps> = {}) {
    const calls: string[] = [];
    const d: OpenUrlDeps = {
      openLog: false,
      openExternal: (u) => { calls.push(`external ${u}`); return Promise.resolve(); },
      warn: (m) => { calls.push(`warn ${m}`); },
      report: (l) => { calls.push(`log ${l}`); },
      explain: (err) => String(err instanceof Error ? err.message : err),
      ...over,
    };
    return { d, calls };
  }

  it('opens an http(s) URL and logs its LENGTH, never its text', () => {
    const { d, calls } = od();
    openUrl('https://example.com/secret', d);
    expect(calls).toEqual(['log open: 26 chars', 'external https://example.com/secret']);
    const { d: d2, calls: c2 } = od();
    openUrl('HTTP://EXAMPLE.COM/', d2);
    expect(c2).toEqual(['log open: 19 chars', 'external HTTP://EXAMPLE.COM/']);
  });

  it('RE-CHECKS THE SCHEME: anything but http:// or https:// is never opened, nor logged', () => {
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ftp://x.example/', 'mailto:a@b', ' https://x/', 'https:/x']) {
      const { d, calls } = od({ openLog: true });
      openUrl(url, d);
      expect(calls, url).toEqual([]);
      const { d: d2, calls: c2 } = od();
      openUrl(url, d2);
      expect(c2, url).toEqual([]);
    }
  });

  it('the seam prints the URL in full and opens nothing', () => {
    const { d, calls } = od({ openLog: true });
    openUrl('https://example.com/x', d);
    expect(calls).toEqual(['log open-seam: https://example.com/x']);
  });

  it('a failed open is shown and reported, never rejected', async () => {
    const { d, calls } = od({ openExternal: () => Promise.reject(new Error('no handler')) });
    openUrl('https://example.com/x', d);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(['log open: 21 chars', 'warn could not open URL', 'log open: failed: no handler']);
  });
});

describe('handleCut (15d piece C2): the GUI\'s cut arm', () => {
  function cd(outcome: CutOutcome) {
    const calls: string[] = [];
    const deps = {
      session: { cut: (r: { top: number; left: number; bottom: number; right: number }) => {
        calls.push(`cut ${r.top},${r.left}-${r.bottom},${r.right}`); return outcome;
      } },
      warn: (m: string) => { calls.push(`warn ${m}`); },
      send: () => { calls.push('send'); },
      report: (l: string) => { calls.push(`log ${l}`); },
      // By default main copied this rect as 'TEXT' and the screen still says it.
      lastCopy: (): { rect: typeof rect; text: string } | undefined => ({ rect: { ...rect }, text: 'TEXT' }),
      copyNow: (_r: typeof rect): string => 'TEXT',
    };
    return { deps, calls };
  }
  const rect = { top: 1, left: 2, bottom: 3, right: 4 };

  it('leaves every other kind to main', () => {
    const { deps, calls } = cd({ kind: 'cut', blanked: 0 });
    expect(handleCut({ kind: 'copy' }, deps)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('a cut that blanked: Session.cut over the rect, the repaint, and `cut: blanked`, no warning', () => {
    const { deps, calls } = cd({ kind: 'cut', blanked: 12 });
    expect(handleCut({ kind: 'cut', rect } as { kind: string }, deps)).toBe(true);
    expect(calls).toEqual(['cut 1,2-3,4', 'send', 'log cut: blanked']);
  });

  it('a refused cut: the warning FIRST, then the frame, then `cut: refused`', () => {
    const { deps, calls } = cd({ kind: 'refused', reason: 'keyboard locked' });
    handleCut({ kind: 'cut', rect } as { kind: string }, deps);
    expect(calls).toEqual(['cut 1,2-3,4', 'warn copied, not cut: keyboard locked', 'send', 'log cut: refused']);
  });

  it('a malformed rect is reported and dropped, never thrown, and Session.cut never runs', () => {
    for (const bad of [{ kind: 'cut' }, { kind: 'cut', rect: { top: 0.5, left: 0, bottom: 1, right: 1 } }]) {
      const { deps, calls } = cd({ kind: 'cut', blanked: 0 });
      expect(handleCut(bad, deps)).toBe(true);
      expect(calls.length).toBe(1);
      expect(calls[0]).toMatch(/^log action dropped: cut: /);
    }
  });

  describe('the screen check (15d C2 review)', () => {
    it('compares main\'s last copy of this rect with a copy of it now', () => {
      const { deps, calls } = cd({ kind: 'cut', blanked: 4 });
      const asked: unknown[] = [];
      deps.copyNow = (r) => { asked.push(r); return 'TEXT'; };
      handleCut({ kind: 'cut', rect } as { kind: string }, deps);
      expect(asked).toEqual([rect]);
      expect(calls).toEqual(['cut 1,2-3,4', 'send', 'log cut: blanked']);
    });

    it('host data between the copy and the cut: refused, nothing blanked, the frame still sent', () => {
      const { deps, calls } = cd({ kind: 'cut', blanked: 4 });
      deps.copyNow = () => 'NEW HOST TEXT';
      handleCut({ kind: 'cut', rect } as { kind: string }, deps);
      expect(calls).toEqual(['warn copied, not cut: screen changed', 'send', 'log cut: refused']);
    });

    it.each([
      ['no copy at all', undefined],
      ['a copy of another rect', { rect: { top: 0, left: 2, bottom: 3, right: 4 }, text: 'TEXT' }],
    ])('refuses when main remembers no copy of this rect: %s', (_what, last) => {
      const { deps, calls } = cd({ kind: 'cut', blanked: 4 });
      deps.lastCopy = () => last;
      handleCut({ kind: 'cut', rect } as { kind: string }, deps);
      expect(calls).toEqual(['warn copied, not cut: screen changed', 'send', 'log cut: refused']);
    });

    it('an empty copy that is still empty is cut (a blank or hidden selection)', () => {
      const { deps, calls } = cd({ kind: 'cut', blanked: 4 });
      deps.lastCopy = () => ({ rect: { ...rect }, text: '' });
      deps.copyNow = () => '';
      handleCut({ kind: 'cut', rect } as { kind: string }, deps);
      expect(calls).toEqual(['cut 1,2-3,4', 'send', 'log cut: blanked']);
    });
  });
});
