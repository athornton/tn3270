import { describe, it, expect, vi } from 'vitest';
import { parseTransferKeywords } from '@tn3270/frontend';
import { caretAfterEdit, createTransferUi, type UiDeps, type UiField } from '../src/transferUi.js';

/**
 * A fake DOM, because vitest runs `environment: 'node'` and there is no `document`.
 *
 * The same shape as `packages/web/test/bridgecore.test.ts`'s fake socket and for the same
 * reason: the logic worth testing is which fields are shown, what values the model holds and
 * what gets submitted -- none of which needs a real element. jsdom is deliberately not a
 * dependency of this repo.
 */
function fakeDeps(): UiDeps & { readonly rendered: UiField[][]; readonly submitted: string[][] } {
  const rendered: UiField[][] = [];
  const submitted: string[][] = [];
  return {
    rendered,
    submitted,
    render: (fields) => { rendered.push([...fields]); },
    setStatus: vi.fn(),
    setRunning: vi.fn(),
    browse: vi.fn(async () => '/tmp/chosen.txt'),
    submit: vi.fn(async (keywords: readonly string[]) => {
      submitted.push([...keywords]);
      return { ok: true as const };
    }),
    cancel: vi.fn(),
  };
}

describe('createTransferUi', () => {
  it('renders every applicable field and no inapplicable one', () => {
    const deps = fakeDeps();
    createTransferUi(deps);
    const first = deps.rendered[0]!;
    const ids = first.map((f) => f.id);
    // A fresh form is Direction=SEND, Mode=binary (the default moved 2026-10-22), so `recfm`
    // IS applicable from the start; `lrecl`/`blksize` still need a Recfm and `cr` needs ascii.
    expect(ids).toContain('direction');
    expect(ids).toContain('localFile');
    expect(ids).toContain('hostFile');
    expect(ids).toContain('recfm');
    expect(ids).not.toContain('lrecl');
    expect(ids).not.toContain('cr');
  });

  it('HIDES Recfm once Direction is receive, via the SHARED model', () => {
    // Inverted 2026-10-22 with the default: the form now OPENS on send, so the interesting
    // transition is the one that makes Recfm inapplicable rather than the one that reveals it.
    // The rule under test is unchanged -- `applicable` still ties Recfm to a send.
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    expect(deps.rendered[0]!.map((f) => f.id)).toContain('recfm');
    ui.cycle('direction', 1);          // to receive
    const ids = deps.rendered[deps.rendered.length - 1]!.map((f) => f.id);
    expect(ids).not.toContain('recfm');
  });

  it('CLEARS an inapplicable value in the model, not merely hides it', () => {
    // The whole reason the model does the clearing: a value hidden but retained would be
    // submitted as a keyword the TUI would have wiped, so the two front ends would differ on
    // what they send to a live host.
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.cycle('recfm', 1);              // recfm = fixed (the form opens on send already)
    expect(ui.values().recfm).toBe('fixed');
    ui.cycle('direction', 1);          // to receive: recfm inapplicable
    expect(ui.values().recfm).toBe('');
  });

  it('offers the direction with DISPLAY TEXT alongside each value, both endpoints named', () => {
    const deps = fakeDeps();
    createTransferUi(deps);
    const dir = deps.rendered[0]!.find((f) => f.id === 'direction');
    // `options` is what gets SUBMITTED; `optionLabels` is what the operator READS. Both are
    // asserted, because the whole design rests on these being different for this one field --
    // the bare words cost the user a real file on 2026-10-07.
    expect(dir?.options).toEqual(['receive', 'send']);
    expect(dir?.optionLabels).toEqual(['receive: host to local', 'send: local to host']);
  });

  it('LABELS EVERY OPTION OF EVERY CYCLE FIELD, so a renderer can map positionally', () => {
    // The arrays must agree in length and order for EVERY cycle field, not only `direction`:
    // the renderers index one by the other, and a short array would draw `undefined` in a menu.
    const deps = fakeDeps();
    createTransferUi(deps);
    for (const f of deps.rendered[0]!) {
      if (f.kind !== 'cycle') continue;
      expect(f.optionLabels, `${f.id} labels`).toHaveLength(f.options.length);
    }
  });

  it('refuses a non-digit in a numeric field, through setFieldText', () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.cycle('recfm', 1);              // lrecl becomes applicable (already a send)
    ui.type('lrecl', '80');
    expect(ui.values().lrecl).toBe('80');
    ui.type('lrecl', '8x');
    expect(ui.values().lrecl, 'a non-digit must be refused, not accepted and failed at submit')
      .toBe('80');
  });

  it('puts a browsed path into the local file field', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    await ui.browseLocal();
    expect(ui.values().localFile).toBe('/tmp/chosen.txt');
  });

  it('leaves the field alone when the dialog is canceled', async () => {
    const deps = fakeDeps();
    deps.browse = vi.fn(async () => undefined);
    const ui = createTransferUi(deps);
    ui.type('localFile', '/typed/path');
    await ui.browseLocal();
    expect(ui.values().localFile, 'a canceled dialog must not erase a typed path')
      .toBe('/typed/path');
  });

  it('asks for an OPEN dialog on a send and a SAVE dialog on a receive', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    // The form opens on SEND, so the OPEN dialog is the first one asked for now.
    await ui.browseLocal();
    expect(deps.browse).toHaveBeenCalledWith('send', undefined);
    ui.cycle('direction', 1);
    await ui.browseLocal();
    expect(deps.browse).toHaveBeenLastCalledWith('receive', undefined);
  });

  it('submits the model keywords, not the DOM', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.type('localFile', '/tmp/a');
    ui.type('hostFile', 'MY.DATASET');
    await ui.start();
    const sent = deps.submitted[0]!;
    // THE STORED VALUE, NEVER `directionLabel`'s display text: `Direction=send: local to host`
    // would be refused by this project's own validator.
    expect(sent).toContain('Direction=send');
    expect(sent.join(' ')).not.toContain('local to host');
    expect(sent).toContain('LocalFile=/tmp/a');
    expect(sent).toContain('HostFile=MY.DATASET');
    // Unset optional fields contribute NOTHING, which is what lets the host choose.
    expect(sent.some((k) => k.startsWith('Recfm='))).toBe(false);
  });

  it('offers Remap characters as a TOGGLE in ascii mode only, and submits Remap=no when off', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    const last = (): UiField[] => deps.rendered[deps.rendered.length - 1]!;
    // Hidden, not disabled, in binary mode, like Cr.
    expect(last().map((f) => f.id)).not.toContain('remap');
    ui.cycle('mode', 1);               // binary -> ascii
    const on = last().find((f) => f.id === 'remap');
    // A checkbox has no menu, so a toggle offers no options.
    expect(on).toMatchObject({ kind: 'toggle', label: 'Remap characters', value: '', options: [], optionLabels: [] });
    ui.cycle('remap', 1);
    expect(last().find((f) => f.id === 'remap')!.value).toBe('no');
    ui.type('localFile', '/tmp/a');
    ui.type('hostFile', 'MY.DATASET');
    await ui.start();
    expect(deps.submitted[0]).toContain('Remap=no');
    expect(parseTransferKeywords(deps.submitted[0]!).remap).toBe(false);
  });

  /**
   * A LOCAL REFUSAL LEAVES THE FORM IDLE -- ASSERTED ON THE END STATE, NOT ON THE CALL HISTORY.
   *
   * This used to read `expect(deps.setRunning).not.toHaveBeenCalledWith(true)`, which encoded the
   * IMPLEMENTATION rather than the property: it was true only because `start()` armed the running
   * state AFTER awaiting the submit, and that ordering was a defect in its own right -- a completion
   * arriving during the await was overwritten by the submit that started it, leaving a SUCCESSFUL
   * transfer reporting as permanently in progress (see `transferUi.ts`'s `start`, and
   * `transferSeamIpc.test.ts` for the composed reproduction).
   *
   * `start()` now announces the transfer before the await, so a refusal legitimately passes through
   * `setRunning(true)` and back to `setRunning(false)`. The thing an operator can actually tell apart
   * is WHERE IT ENDS UP: nothing running, the controls re-enabled, and the refusal on the status
   * line. A transient `true` is invisible -- it is one synchronous turn with no paint between.
   */
  it('shows a local refusal on the form and ENDS UP not running', async () => {
    const deps = fakeDeps();
    deps.submit = vi.fn(async () => ({ ok: false as const, error: 'keyboard locked' }));
    const ui = createTransferUi(deps);
    await ui.start();
    expect(deps.setStatus).toHaveBeenCalledWith('keyboard locked');
    expect(ui.running(), 'a refused transfer is not running').toBe(false);
    // THE LAST WORD TO THE DOM must re-enable the form. A refusal that left the controls disabled
    // would freeze the window for its whole life, which is the failure the early arming exists to
    // prevent -- so this is the assertion that keeps the fix from moving the bug one path over.
    const said = vi.mocked(deps.setRunning).mock.calls.map((c) => c[0]);
    expect(said[said.length - 1], 'the controls must be re-enabled after a refusal').toBe(false);
  });

  it('IGNORES a second start while one is running', async () => {
    // Two submits would interleave two machines' frames on one screen; the TUI refuses a
    // second Enter for exactly this reason (`app.ts:submitTransfer`).
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    await ui.start();
    await ui.start();
    expect(deps.submitted.length).toBe(1);
  });

  it('accepts a start again once the transfer has finished', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    await ui.start();
    ui.finished({ ok: true, bytes: 10 });
    await ui.start();
    expect(deps.submitted.length).toBe(2);
  });

  /**
   * A REFUSAL'S MESSAGE DOES NOT OUTLIVE THE SUBMIT THAT SUCCEEDED.
   *
   * `show()` gives `state.error` precedence over the help, and only an ACCEPTED edit clears it
   * (`setFieldText`/`cycleField` write `error: undefined`). So a refused submit followed by a
   * successful one leaves the message in the state, and the first edit the model REJECTS
   * returns that state unchanged -- resurfacing a complaint about a transfer that has already
   * finished. A rejected edit is the trigger precisely because an accepted one would clear it
   * by accident, which is what would make this intermittent in the window.
   *
   * NOT a symptom during the transfer: `start()` calls `setStatus('transferring')` directly,
   * and `cycle`/`type`/`browseLocal` all return early while running, so no `show()` runs then.
   */
  it('does not resurface a stale refusal after a later submit succeeded', async () => {
    const deps = fakeDeps();
    let refuse = true;
    deps.submit = vi.fn(async (keywords: readonly string[]) => {
      deps.submitted.push([...keywords]);
      return refuse ? { ok: false as const, error: 'keyboard locked' } : { ok: true as const };
    });
    const ui = createTransferUi(deps);
    ui.cycle('direction', 1);                  // send
    ui.cycle('recfm', 1);                      // fixed, so lrecl is applicable
    await ui.start();                          // refused: error is set
    refuse = false;
    await ui.start();                          // accepted
    ui.finished({ ok: true, bytes: 10 });

    vi.mocked(deps.setStatus).mockClear();
    // REJECTED by `setFieldText`, so the state comes back identical -- the one edit that cannot
    // clear a stale error by accident.
    ui.type('lrecl', '8x');
    const said = vi.mocked(deps.setStatus).mock.calls.map((c) => c[0]);
    expect(said, 'a rejected edit after a successful transfer must not reprint the old refusal')
      .not.toContain('keyboard locked');
    expect(said).toContain('Choose a local file and name the host file, then Start.');
  });

  /**
   * A CYCLE FIELD'S OPTIONS KEEP THE MODEL'S TABLE ORDER WHATEVER THE CURRENT VALUE IS.
   *
   * Not in the plan's test list, and it caught a real defect in the plan's `offered`: the
   * options are collected by cycling the model from the CURRENT value, so a naive collector
   * returns the list ROTATED -- `['variable', 'undefined', '', 'fixed']` once Recfm is
   * variable. A `<select>` built from that reorders its own menu every time the user picks
   * something, which is the view misbehaving rather than the model. Cycling is still how the
   * values are discovered (the VM rule lives in the model's private `valuesFor`), but the
   * result is put back into `TRANSFER_FIELDS` order before the view sees it.
   */
  it('offers a cycle field its values in TABLE order, not rotated by the current value', () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    // Opens on send, so Recfm is applicable without cycling -- cycling would hide it and the
    // `find` below would return undefined.
    const optionsNow = (): readonly string[] => {
      const last = deps.rendered[deps.rendered.length - 1]!;
      return last.find((f) => f.id === 'recfm')!.options;
    };
    expect(optionsNow()).toEqual(['', 'fixed', 'variable', 'undefined']);
    ui.cycle('recfm', 1);                     // fixed
    ui.cycle('recfm', 1);                     // variable
    expect(ui.values().recfm).toBe('variable');
    expect(optionsNow(), 'the menu must not reorder itself as the user picks from it')
      .toEqual(['', 'fixed', 'variable', 'undefined']);
  });

  /**
   * THE VM ASYMMETRY REACHES THE VIEW, because the options are obtained by asking the model.
   *
   * `transferForm.ts`'s `valuesFor` is private and drops `Recfm=undefined` on VM, since
   * `transfer.ts` records that CMS supports only fixed and variable. Re-filtering the field
   * table here would be that rule's second home -- the exact drift the shared model exists to
   * prevent -- so this pins that the view never offers a value the model would refuse.
   */
  it('does not offer Recfm=undefined on VM, without re-stating the rule', () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.cycle('host', 1);                      // vm (the form opens on send already)
    expect(ui.values().host).toBe('vm');
    const last = deps.rendered[deps.rendered.length - 1]!;
    expect(last.find((f) => f.id === 'recfm')!.options)
      .toEqual(['', 'fixed', 'variable']);
  });

  /**
   * The interleaving a reviewer measured in real Electron: Start pressed while the native file
   * dialog is open, then the dialog resolves LATE, into a running transfer.
   *
   * The `await` in `browseLocal` is a suspension point, so the check before it proves nothing about
   * the state after it. Without the second check the late resolution did two visible wrongs: the
   * redraw's `show()` painted the idle help text over a live progress line, and `setFieldText`
   * mutated the form model while the host was mid-transfer.
   */
  it('IGNORES a dialog that resolves after a transfer has started', async () => {
    const deps = fakeDeps();
    // A browse that does not resolve until the test says so, which is what makes the window
    // between the two checks observable at all.
    let release: (path: string) => void = () => {};
    deps.browse = vi.fn(() => new Promise<string | undefined>((res) => { release = res; }));
    const ui = createTransferUi(deps);

    const browsing = ui.browseLocal();
    await ui.start();
    ui.progress('128 bytes');
    expect(ui.running()).toBe(true);

    release('/tmp/picked.txt');
    await browsing;

    // The live progress line must still be the last thing the status shows.
    const statuses = vi.mocked(deps.setStatus).mock.calls.map((c) => c[0]);
    expect(statuses[statuses.length - 1]).toBe('128 bytes');
    // And the model must be untouched: a path arriving mid-transfer is a path for the NEXT one.
    expect(ui.values().localFile).toBe('');
  });
});

/**
 * `browserReceive`: the web gateway's receive has no Local file field, and the name comes
 * from the host file (web receive spec, 2026-11-12). It has no Exist field either (spec
 * 2026-11-13). The GUI leaves it off and keeps both fields.
 */
describe('createTransferUi with browserReceive', () => {
  const lastIds = (deps: ReturnType<typeof fakeDeps>): string[] =>
    deps.rendered[deps.rendered.length - 1]!.map((f) => f.id);

  it('omits Local file on a receive and shows it on a send', () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    expect(lastIds(deps), 'the form opens on send').toContain('localFile');
    ui.cycle('direction', 1);                 // receive
    expect(ui.values().direction).toBe('receive');
    expect(lastIds(deps)).not.toContain('localFile');
    ui.cycle('direction', 1);                 // back to send
    expect(lastIds(deps)).toContain('localFile');
  });

  it('still shows Local file on a receive when the option is off, which is the GUI', () => {
    for (const opts of [undefined, {}, { browserReceive: false }]) {
      const deps = fakeDeps();
      const ui = createTransferUi(deps, opts);
      ui.cycle('direction', 1);               // receive
      expect(lastIds(deps), JSON.stringify(opts)).toContain('localFile');
    }
  });

  it('submits the derived LocalFile without writing it into the form', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.cycle('direction', 1);                 // receive
    ui.cycle('host', 1);                      // vm
    ui.type('hostFile', 'NAP H A2');
    await ui.start();
    expect(deps.submitted[0]).toContain('LocalFile=nap.h');
    expect(deps.submitted[0]).toContain('HostFile=NAP H A2');
    // A COPY, so a switch back to send shows what the operator had typed (here, nothing).
    expect(ui.values().localFile).toBe('');
  });

  it('derives over a Local file typed before the switch to receive, and keeps the typed one', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.type('localFile', 'mine.txt');         // on send
    ui.cycle('direction', 1);                 // receive: the field is hidden
    ui.type('hostFile', "'SYS1.PROCLIB(ASMHC)'");
    await ui.start();
    const sent = deps.submitted[0]!;
    expect(sent).toContain('LocalFile=sys1.proclib(asmhc)');
    expect(sent.filter((k) => k.startsWith('LocalFile='))).toHaveLength(1);
    expect(ui.values().localFile).toBe('mine.txt');
  });

  it('is not refused for a missing Local file, by the real validator', async () => {
    // The controller doesn't validate: `transferForm.ts` says the form never does, and the refusal
    // comes back from `submit`. So this fake submit runs `parseTransferKeywords` the way the GUI's
    // `transferWindow.ts` and the gateway do, and an empty LocalFile would be its
    // "missing 'LocalFile' option".
    const deps = fakeDeps();
    deps.submit = vi.fn(async (keywords: readonly string[]) => {
      deps.submitted.push([...keywords]);
      try { parseTransferKeywords(keywords); return { ok: true as const }; } catch (err) {
        return { ok: false as const, error: (err as Error).message };
      }
    });
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.cycle('direction', 1);                 // receive
    ui.type('hostFile', 'NAP.H');
    await ui.start();
    expect(ui.running(), 'a submit the validator accepted is running').toBe(true);
    const said = vi.mocked(deps.setStatus).mock.calls.map((c) => c[0]);
    expect(said.some((t) => /LocalFile/i.test(t))).toBe(false);
  });

  it('falls back to download.bin when the host file is empty', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.cycle('direction', 1);                 // receive
    await ui.start();
    expect(deps.submitted[0]).toContain('LocalFile=download.bin');
  });

  it('leaves a send alone: the typed Local file is what is submitted', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.type('localFile', 'up.txt');
    ui.type('hostFile', 'NAP H A2');
    await ui.start();
    expect(deps.submitted[0]).toContain('LocalFile=up.txt');
  });

  it('submits the typed Local file on a receive when the option is off', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.cycle('direction', 1);                 // receive
    ui.type('localFile', '/tmp/here');
    ui.type('hostFile', 'NAP H A2');
    await ui.start();
    expect(deps.submitted[0]).toContain('LocalFile=/tmp/here');
  });

  it('omits Exist on a receive, and offers exactly Replace and Append on a send', () => {
    // The browser's own download handling decides about a name clash (Firefox prompts, Chrome
    // appends ` (1)`), and the gateway ignores `Exist` on a receive, so the control was dead.
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    const exist = (): UiField | undefined =>
      deps.rendered[deps.rendered.length - 1]!.find((f) => f.id === 'exist');
    expect(exist()?.options, 'the form opens on send').toEqual(['replace', 'append']);
    expect(exist()?.value).toBe('replace');
    ui.cycle('direction', 1);                 // receive
    expect(ui.values().direction).toBe('receive');
    expect(lastIds(deps)).not.toContain('exist');
    ui.cycle('direction', 1);                 // back to send
    expect(exist()?.options).toEqual(['replace', 'append']);
  });

  it('offers all three Exist values on a receive when the option is off, as the GUI', () => {
    // The TUI draws its own view from the same model and shows Exist on a receive too; this is the
    // canvas view the GUI uses.
    for (const opts of [undefined, {}, { browserReceive: false }]) {
      const deps = fakeDeps();
      const ui = createTransferUi(deps, opts);
      ui.cycle('direction', 1);               // receive
      const exist = deps.rendered[deps.rendered.length - 1]!.find((f) => f.id === 'exist');
      expect(exist?.options, JSON.stringify(opts)).toEqual(['keep', 'replace', 'append']);
    }
  });

  it('does not ask for a local file in the help on a derived receive', () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps, { browserReceive: true });
    ui.cycle('direction', 1);                 // receive
    const said = vi.mocked(deps.setStatus).mock.calls.map((c) => c[0]);
    expect(said[said.length - 1]).toBe('Name the host file, then Start.');
  });
});

describe('browseLocal suggests a received file\'s name', () => {
  it('passes defaultLocalName on a receive, whatever the option', async () => {
    for (const opts of [undefined, { browserReceive: true }]) {
      const deps = fakeDeps();
      const ui = createTransferUi(deps, opts);
      ui.cycle('direction', 1);               // receive (host is tso)
      ui.type('hostFile', "'SYS1.PROCLIB(ASMHC)'");
      await ui.browseLocal();
      expect(deps.browse).toHaveBeenLastCalledWith('receive', 'sys1.proclib(asmhc)');
    }
  });

  it('passes no suggestion on a send', async () => {
    const deps = fakeDeps();
    const ui = createTransferUi(deps);
    ui.type('hostFile', 'NAP H A2');
    await ui.browseLocal();
    expect(deps.browse).toHaveBeenLastCalledWith('send', undefined);
  });

  it('passes no suggestion on a receive with an empty or blank host file', async () => {
    for (const hostFile of ['', '   ']) {
      const deps = fakeDeps();
      const ui = createTransferUi(deps);
      ui.cycle('direction', 1);               // receive
      ui.type('hostFile', hostFile);
      await ui.browseLocal();
      expect(deps.browse, JSON.stringify(hostFile)).toHaveBeenLastCalledWith('receive', undefined);
    }
  });
});

/**
 * The caret arithmetic, which was inline in `transferBoot.ts` and wrong there.
 *
 * Every case below is a pure computation, which is the point: the version this replaced could not
 * be reached by any test, because `transferBoot.ts` needs a `document` to import.
 */
describe('caretAfterEdit', () => {
  it('leaves the caret where the browser put it when the model ACCEPTED the edit', () => {
    // `80` with the caret after the `0`, type `0`: the model takes it, nothing was dropped.
    expect(caretAfterEdit({ start: 3, end: 3 }, '800', '800')).toEqual({ start: 3, end: 3 });
  });

  it('puts the caret BACK ONE when the model refused a keystroke MID-STRING', () => {
    // THE MEASURED BUG, in real Electron: `lrecl` holding `800`, caret at 1, type a non-digit.
    // The browser has already made the input read `8x00` with the caret at 2; the model refuses,
    // so the element will show `800` again and the caret belongs at 1, where the user left it.
    // The old code clamped to `value.length` only, so 2 was within range and survived untouched.
    expect(caretAfterEdit({ start: 2, end: 2 }, '8x00', '800')).toEqual({ start: 1, end: 1 });
  });

  it('puts the caret back one when the model refused a keystroke at the END', () => {
    // This case passed by LUCK under the old clamp: the caret was past `value.length`, so clamping
    // happened to land it in the right place. That is why the mid-string case above is the one
    // that proves the fix.
    expect(caretAfterEdit({ start: 4, end: 4 }, '800x', '800')).toEqual({ start: 3, end: 3 });
  });

  it('handles a refused PASTE, which drops more than one character', () => {
    // Why the contract is a length difference and not "back exactly one".
    expect(caretAfterEdit({ start: 6, end: 6 }, '80abc0', '800')).toEqual({ start: 3, end: 3 });
  });

  it('sends a null caret to the end of the text', () => {
    // A `<select>` or a `<button>`: no caret to preserve, and the end is the least surprising
    // place to leave one.
    expect(caretAfterEdit({ start: null, end: null }, '', 'variable'))
      .toEqual({ start: 8, end: 8 });
  });

  it('keeps a selection RANGE, shifted by what was dropped', () => {
    expect(caretAfterEdit({ start: 2, end: 5 }, '8x0000', '80000'))
      .toEqual({ start: 1, end: 4 });
  });

  it('clamps into range rather than returning a position the DOM would reject', () => {
    // Defensive: no caller produces this today, but a caret past the new text must not escape --
    // `setSelectionRange` would silently clamp, and a position below zero is simply meaningless.
    expect(caretAfterEdit({ start: 9, end: 9 }, '800', '800')).toEqual({ start: 3, end: 3 });
    expect(caretAfterEdit({ start: 0, end: 0 }, '800', '800')).toEqual({ start: 0, end: 0 });
  });

  it('never returns a NEGATIVE position when the model dropped more than the caret', () => {
    // `clearInapplicable` can empty a field outright, so `shown` may be shorter than the caret's
    // own offset -- here the model dropped two characters from under a caret at 1, which is -1
    // before clamping. `setSelectionRange(-1, ...)` is not an error the DOM reports; it silently
    // treats it as 0, so without the lower bound this would be a wrong caret nothing complains
    // about. Added because the lower bound survived mutation with only the test above.
    expect(caretAfterEdit({ start: 1, end: 1 }, '80', '')).toEqual({ start: 0, end: 0 });
  });
});
