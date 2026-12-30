import { describe, it, expect } from 'vitest';
import {
  KNOWN_MODELS, TERMINAL_TYPE, describeSize, CODE_PAGE_MENU, type Oversize,
} from '@tn3270/core';
import type { GeometryChoice, HostEntry } from '@tn3270/frontend';
import {
  buildMenuTemplate, modelMenuStates, applyChoiceStates, optionsMenuStates, viewMenuStates, fileMenuStates,
  codePageMenuStates, pasteChordRoute, printAccelerator,
  type FileMenu, type ScreenMenu,
  type MutableChoice, type GeometryMenu, type OptionsMenu, type MenuItemTemplate, type ViewMenu,
} from '../src/menu.js';
import { SCHEME_NAMES } from '@tn3270/frontend';

describe('the Edit menu accelerators are PLATFORM-SPLIT', () => {
  it('uses Cmd-C / Cmd-V on macOS, where Cmd is free', () => {
    const t = buildMenuTemplate('darwin');
    const edit = t.find((m) => m.label === 'Edit')!;
    const items = edit.submenu as { label: string; accelerator?: string }[];
    expect(items.find((i) => i.label === 'Copy')?.accelerator).toBe('Cmd+C');
    expect(items.find((i) => i.label === 'Paste')?.accelerator).toBe('Cmd+V');
  });

  it('uses Ctrl-Shift-C / Ctrl-Shift-V elsewhere, BECAUSE Ctrl-C IS CLEAR', () => {
    /**
     * `canvas/src/keys.ts:72` binds `c` to `{kind:'clear'}`, and its docstring explains why:
     * Clear is an AID a user needs constantly to dismiss VM's `MORE...` state, "so the usual
     * instinct for escaping cannot be the way out". Ctrl-Shift-C is what terminal users already
     * expect for exactly this conflict (gnome-terminal, VS Code's terminal).
     */
    const t = buildMenuTemplate('linux');
    const edit = t.find((m) => m.label === 'Edit')!;
    const items = edit.submenu as { label: string; accelerator?: string }[];
    expect(items.find((i) => i.label === 'Copy')?.accelerator).toBe('Ctrl+Shift+C');
    expect(items.find((i) => i.label === 'Paste')?.accelerator).toBe('Ctrl+Shift+V');
  });

  it('Edit holds Cut, Copy, Paste, a separator, Select All and Unselect, in order (15d piece C2)', () => {
    for (const platform of ['darwin', 'linux'] as const) {
      const items = buildMenuTemplate(platform).find((m) => m.label === 'Edit')!.submenu!;
      expect(items.map((i) => i.id ?? i.type)).toEqual(['cut', 'copy', 'paste', 'separator', 'select-all', 'unselect']);
      expect(items.map((i) => i.label ?? i.type)).toEqual(['Cut', 'Copy', 'Paste', 'separator', 'Select All', 'Unselect']);
    }
  });

  it('Cut and Select All are platform-split as Copy is; Unselect has none (Escape is the renderer\'s)', () => {
    const acc = (platform: 'darwin' | 'linux' | 'win32') => {
      const items = buildMenuTemplate(platform).find((m) => m.label === 'Edit')!.submenu!;
      return ['cut', 'select-all', 'unselect'].map((id) => items.find((i) => i.id === id)!.accelerator);
    };
    expect(acc('darwin')).toEqual(['Cmd+X', 'Cmd+A', undefined]);
    expect(acc('linux')).toEqual(['Ctrl+Shift+X', 'Ctrl+Shift+A', undefined]);
    expect(acc('win32')).toEqual(['Ctrl+Shift+X', 'Ctrl+Shift+A', undefined]);
    const unselect = buildMenuTemplate('linux').find((m) => m.label === 'Edit')!.submenu!.find((i) => i.id === 'unselect')!;
    expect(Object.prototype.hasOwnProperty.call(unselect, 'accelerator')).toBe(false);
  });

  it('wires Cut, Select All and Unselect each to its OWN handler, and omits click without one', () => {
    const got: string[] = [];
    const t = buildMenuTemplate('linux', {
      onCopy: () => { got.push('copy'); }, onPaste: () => { got.push('paste'); },
      onKeypad: () => {}, onKeyboard: () => {},
      onCut: () => { got.push('cut'); }, onSelectAll: () => { got.push('all'); }, onUnselect: () => { got.push('none'); },
    });
    const items = t.find((m) => m.label === 'Edit')!.submenu!;
    for (const id of ['cut', 'select-all', 'unselect']) items.find((i) => i.id === id)!.click!();
    expect(got).toEqual(['cut', 'all', 'none']);
    // The four required handlers alone: the three new items carry no click at all.
    const bare = buildMenuTemplate('linux', {
      onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {},
    }).find((m) => m.label === 'Edit')!.submenu!;
    for (const id of ['cut', 'select-all', 'unselect']) {
      expect(Object.prototype.hasOwnProperty.call(bare.find((i) => i.id === id)!, 'click'), id).toBe(false);
    }
  });

  it('NEVER binds a bare Ctrl-C anywhere in the template', () => {
    // A regression guard with teeth: binding Ctrl+C here would steal Clear from the 3270 keyboard
    // and the theft would be invisible until someone met a MORE... screen.
    //
    // THE QUOTES IN THE PATTERN ARE LOAD-BEARING. `"Ctrl+C"` as a JSON string value cannot match
    // inside `"Ctrl+Shift+C"`, so the legitimate Linux accelerator does not trip it; a bare
    // `Ctrl+C` substring check WOULD match it and this guard would be unfailable.
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const flat = JSON.stringify(buildMenuTemplate(platform));
      expect(flat, `${platform} bound a bare Ctrl+C, which is Clear`).not.toContain('"Ctrl+C"');
    }
  });

  it('includes an app menu on macOS, which the platform requires', () => {
    // Without one, a Mac window gets no menu bar at all -- not a cosmetic difference.
    expect(buildMenuTemplate('darwin')[0]!.role).toBe('appMenu');
    // Linux and Windows open with File (Quit, Ctrl+Q); see the File menu test below.
    expect(buildMenuTemplate('linux')[0]!.label).toBe('File');
  });

  it('wires the handlers it is given, and omits click entirely when given none', () => {
    // The shape tests above pass `undefined` handlers, so nothing there would notice a template
    // that dropped the clicks -- and a menu whose items do nothing is the whole feature failing
    // silently. `exactOptionalPropertyTypes` is on, so an absent `click` must be ABSENT and not
    // `undefined`: Electron treats a present-but-undefined click differently from no click.
    let copied = 0;
    let pasted = 0;
    let keypad = 0;
    let keyboard = 0;
    const t = buildMenuTemplate('linux', {
      onCopy: () => { copied++; },
      onPaste: () => { pasted++; },
      onKeypad: () => { keypad++; },
      onKeyboard: () => { keyboard++; },
    });
    const items = (t.find((m) => m.label === 'Edit')!.submenu) as
      { label: string; click?: () => void }[];
    items.find((i) => i.label === 'Copy')!.click!();
    items.find((i) => i.label === 'Paste')!.click!();
    // THE VIEW MENU'S HANDLER TOO, and each is checked to fire its OWN callback: three items
    // wired to one handler would satisfy a "something was called" assertion.
    const viewItems = (t.find((m) => m.label === 'View')!.submenu) as
      { label: string; click?: () => void }[];
    viewItems.find((i) => i.label === 'Keypad')!.click!();
    /*
      AND THE KEYBOARD'S, which is the one most likely to be wired to the keypad's handler by a
      copy-paste: the two items sit side by side and differ by one word. Each counter is separate
      precisely so that mistake fails here -- `[1, 1, 1, 1]` cannot be reached by one handler
      firing twice.
    */
    viewItems.find((i) => i.label === 'Keyboard')!.click!();
    expect([copied, pasted, keypad, keyboard]).toEqual([1, 1, 1, 1]);

    const bare = (buildMenuTemplate('linux').find((m) => m.label === 'Edit')!.submenu)!;
    expect(Object.prototype.hasOwnProperty.call(bare[0]!, 'click')).toBe(false);
    const bareView = (buildMenuTemplate('linux').find((m) => m.label === 'View')!.submenu)!;
    expect(Object.prototype.hasOwnProperty.call(bareView[0]!, 'click')).toBe(false);
  });

  /**
   * QUIT ON A MENU, ON EVERY PLATFORM, with a key every layout has. macOS's app menu carries Quit
   * (Cmd-Q); Linux and Windows had no Quit item at all, and Ctrl-] needs AltGr on German and French
   * layouts. The parity checklist's `exit` row records the gap this closes.
   */
  it('offers File -> Quit (Ctrl+Q) on Linux and Windows, and leaves Quit to the app menu on macOS', () => {
    for (const platform of ['linux', 'win32'] as const) {
      const file = buildMenuTemplate(platform)[0]!;
      expect(file.label, `${platform}'s first menu`).toBe('File');
      expect(file.submenu).toEqual([{ label: 'Quit', id: 'quit', role: 'quit', accelerator: 'Ctrl+Q' }]);
    }
    const mac = buildMenuTemplate('darwin');
    expect(mac[0]!.role).toBe('appMenu');
    expect(mac.find((m) => m.label === 'File')).toBeUndefined();
  });

  it('offers the keypad on a View menu, on every platform', () => {
    /**
     * `Ctrl-K` ALONE IS UNDISCOVERABLE -- nothing on screen says 49 keys exist behind it -- so the
     * menu item is what makes the keypad findable. x3270 uses a keyboard icon in its own toolbar
     * for the same purpose; a menu item is the Electron-native spelling.
     *
     * ASSERTED ON EVERY PLATFORM because this accelerator is NOT platform-split, unlike Copy and
     * Paste. That split exists only because `Ctrl-C` is the Clear AID; `Ctrl+K` collides with
     * nothing in the 3270 keyboard and is already c3270's and the TUI's binding.
     */
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const view = buildMenuTemplate(platform).find((m) => m.label === 'View');
      expect(view, `${platform} has no View menu`).toBeDefined();
      const items = view!.submenu as { label: string; accelerator?: string }[];
      expect(items.find((i) => i.label === 'Keypad')?.accelerator).toBe('Ctrl+K');
    }
  });

  it('does NOT give the keypad a platform-split accelerator', () => {
    // The inverse of the Copy/Paste rule, pinned so nobody "fixes" an inconsistency that is
    // deliberate: Cmd+K on macOS would diverge from c3270 and the TUI for no collision at all.
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const flat = JSON.stringify(buildMenuTemplate(platform));
      expect(flat, `${platform} bound Cmd+K`).not.toContain('"Cmd+K"');
    }
  });

  it('offers the full KEYBOARD on the same View menu, on every platform', () => {
    /**
     * THE SECOND SURFACE, `Ctrl-B`, undiscoverable for the same reason the keypad is: nothing on
     * screen says 118 caps exist behind a chord.
     *
     * `Ctrl+B` IS NOT PLATFORM-SPLIT EITHER, and the reason is the keypad's: the Copy/Paste split
     * exists ONLY because `Ctrl-C` is the Clear AID. `Ctrl-B` collides with nothing in the 3270
     * keyboard -- `canvas/src/keys.ts:85` is the only binding -- so `Cmd+B` on macOS would
     * diverge from the chord the README documents for no collision at all.
     */
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const view = buildMenuTemplate(platform).find((m) => m.label === 'View');
      expect(view, `${platform} has no View menu`).toBeDefined();
      const items = view!.submenu as { label: string; accelerator?: string }[];
      expect(items.find((i) => i.label === 'Keyboard')?.accelerator).toBe('Ctrl+B');
      expect(JSON.stringify(buildMenuTemplate(platform)), `${platform} bound Cmd+B`)
        .not.toContain('"Cmd+B"');
    }
  });

  /**
   * THE TWO ITEMS MUST BE DISTINGUISHABLE, which is a real hazard rather than a hypothetical one.
   *
   * "Keypad" and "Keyboard" differ by two letters and sit adjacent in one menu. An operator has to
   * be able to tell which is which, and the `id`s have to differ or a future `getMenuItemById`
   * would silently find the wrong one.
   */
  it('gives the two View items distinct labels, ids and accelerators', () => {
    const items = buildMenuTemplate('linux').find((m) => m.label === 'View')!
      .submenu as { label: string; id?: string; accelerator?: string }[];
    expect(items.map((i) => i.label)).toEqual(['Keypad', 'Keyboard']);
    expect(new Set(items.map((i) => i.id)).size, 'the two View items share an id').toBe(2);
    expect(new Set(items.map((i) => i.accelerator)).size,
      'the two View items share an accelerator').toBe(2);
  });
});

/**
 * THE MODEL MENU, 2026-11-04: model and oversize picked from lists while disconnected, applied at
 * the next connect (the spec's "Step 2"). The template is still pure, so all of it is asserted
 * here with no Electron runtime; `main.ts` only builds it and mutates `checked`/`enabled` by id.
 */
describe('the Model menu', () => {
  type Item = {
    label?: string; id?: string; type?: string; checked?: boolean; enabled?: boolean;
    click?: () => void; submenu?: Item[];
  };
  const MODELS = Object.keys(KNOWN_MODELS);
  const base = { models: MODELS, connected: false } as const;
  const none: Oversize = { kind: 'none' };
  const modelMenu = (t: readonly unknown[]): Item =>
    (t as Item[]).find((m) => m.id === 'model')!;
  const choices = (m: Item): Item[] => {
    const own = m.submenu!.filter((i) => i.type === 'radio');
    const os = m.submenu!.find((i) => i.id === 'oversize')!;
    return [...own, ...os.submenu!];
  };

  it('is absent without a geometry: File (not on macOS), Edit and View only', () => {
    // A LITERAL of the pre-Model-menu template, not buildMenuTemplate compared with itself.
    // Cut, the separator, Select All and Unselect since 15d piece C2.
    const edit = { label: 'Edit', submenu: [
      { label: 'Cut', id: 'cut', accelerator: 'Ctrl+Shift+X' },
      { label: 'Copy', id: 'copy', accelerator: 'Ctrl+Shift+C' },
      { label: 'Paste', id: 'paste', accelerator: 'Ctrl+Shift+V' },
      { type: 'separator' },
      { label: 'Select All', id: 'select-all', accelerator: 'Ctrl+Shift+A' },
      { label: 'Unselect', id: 'unselect' },
    ] };
    const view = { label: 'View', submenu: [
      { label: 'Keypad', id: 'keypad', accelerator: 'Ctrl+K' },
      { label: 'Keyboard', id: 'keyboard', accelerator: 'Ctrl+B' },
    ] };
    const file = { label: 'File', submenu: [{ label: 'Quit', id: 'quit', role: 'quit', accelerator: 'Ctrl+Q' }] };
    expect(buildMenuTemplate('linux')).toEqual([file, edit, view]);
    expect(buildMenuTemplate('win32', undefined, undefined)).toEqual([file, edit, view]);
    const mac = (a: string): string => a.replace('Ctrl+Shift+', 'Cmd+');
    expect(buildMenuTemplate('darwin')).toEqual([{ role: 'appMenu' },
      { ...edit, submenu: edit.submenu.map((i) => ('accelerator' in i ? { ...i, accelerator: mac(i.accelerator) } : i)) },
      view]);
  });

  it('lists the sixteen models (3279 color first, then 3278 mono), a separator, then an Oversize submenu', () => {
    const m = modelMenu(buildMenuTemplate('linux', undefined, { ...base, current: { oversize: none } }));
    expect(m.label).toBe('Model');
    // FIRST since 15b C moved Disconnect to the File menu (the case below pins its absence).
    const sub = m.submenu!;
    expect(sub.slice(0, 16).map((i) => [i.type, i.label, i.id])).toEqual(
      MODELS.map((k) => ['radio', `${k} (${describeSize(KNOWN_MODELS[k]!.alternate)})`, `model:${k}`]));
    expect(sub[6]!.label).toBe('3279-5 (27 rows by 132 columns)');
    expect(sub[14]!.label).toBe('3278-5 (27 rows by 132 columns)');
    expect(MODELS).toHaveLength(16);
    expect(sub[16]!.type).toBe('separator');
    expect(sub[17]!.label).toBe('Oversize');
    expect(sub[17]!.id).toBe('oversize');
    expect(sub).toHaveLength(18);
    expect(sub[17]!.submenu!.map((i) => [i.type, i.label, i.id])).toEqual([
      ['radio', 'None', 'oversize:none'],
      ['radio', 'Auto', 'oversize:auto'],
    ]);
  });

  it('comes after Edit and View (and File, off macOS), on every platform', () => {
    expect(buildMenuTemplate('linux', undefined, { ...base, current: { oversize: none } })
      .map((m) => m.label)).toEqual(['File', 'Edit', 'View', 'Model']);
    expect(buildMenuTemplate('darwin', undefined, { ...base, current: { oversize: none } })
      .map((m) => m.role ?? m.label)).toEqual(['appMenu', 'Edit', 'View', 'Model']);
  });

  it('offers the startup fixed size third, labeled cols x rows and then in words', () => {
    const m = modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { oversize: none }, startupFixed: { rows: 62, cols: 160 },
    }));
    const os = m.submenu!.find((i) => i.id === 'oversize')!.submenu!;
    expect(os.map((i) => [i.label, i.id])).toEqual([
      ['None', 'oversize:none'],
      ['Auto', 'oversize:auto'],
      ['160x62 (62 rows by 160 columns)', 'oversize:fixed'],
    ]);
  });

  it('checks the current model and oversize, and only those', () => {
    const m = modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { model: '3278-4-E', oversize: { kind: 'fixed', rows: 62, cols: 160 } },
      startupFixed: { rows: 62, cols: 160 },
    }));
    expect(choices(m).filter((i) => i.checked === true).map((i) => i.id))
      .toEqual(['model:3278-4-E', 'oversize:fixed']);
    const auto = modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { model: '3278-3', oversize: { kind: 'auto' } },
    }));
    expect(choices(auto).filter((i) => i.checked === true).map((i) => i.id))
      .toEqual(['model:3278-3', 'oversize:auto']);
  });

  it('does not check the startup size for a different fixed oversize', () => {
    // Only reachable from outside this menu (the menu can only set the startup size), but a
    // checked "160x62" while the session holds 100x30 would be a menu that lies.
    const m = modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { oversize: { kind: 'fixed', rows: 30, cols: 100 } },
      startupFixed: { rows: 62, cols: 160 },
    }));
    expect(choices(m).filter((i) => i.checked === true).map((i) => i.id)).toEqual(['model:3279-2-E']);
  });

  it('checks the product default, 3279-2-E, when no model was named', () => {
    // From core's TERMINAL_TYPE, not a literal in menu.ts.
    expect(TERMINAL_TYPE).toBe('IBM-3279-2-E');
    const m = modelMenu(buildMenuTemplate('linux', undefined, { ...base, current: { oversize: none } }));
    expect(choices(m).filter((i) => i.checked === true).map((i) => i.id))
      .toEqual(['model:3279-2-E', 'oversize:none']);
  });

  it('checks a model given in another spelling, as core would resolve it', () => {
    const m = modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { model: 'ibm-3278-5-e', oversize: none },
    }));
    expect(choices(m).filter((i) => i.checked === true).map((i) => i.id))
      .toEqual(['model:3278-5-E', 'oversize:none']);
  });

  it('enables every choice while disconnected and disables every one while connected', () => {
    const geom = { ...base, current: { oversize: none }, startupFixed: { rows: 62, cols: 160 } };
    const off = choices(modelMenu(buildMenuTemplate('linux', undefined, geom)));
    expect(off).toHaveLength(19);
    expect(off.every((i) => i.enabled === true)).toBe(true);
    const on = choices(modelMenu(buildMenuTemplate('linux', undefined, { ...geom, connected: true })));
    expect(on).toHaveLength(19);
    expect(on.every((i) => i.enabled === false)).toBe(true);
  });

  it('gives every item in the whole template a unique id', () => {
    const ids: string[] = [];
    const walk = (items: readonly Item[]): void => {
      for (const i of items) {
        if (i.id !== undefined) ids.push(i.id);
        if (i.submenu !== undefined) walk(i.submenu);
      }
    };
    walk(buildMenuTemplate('darwin', undefined, {
      ...base, current: { oversize: none }, startupFixed: { rows: 30, cols: 100 },
    }) as Item[]);
    expect(ids.length).toBeGreaterThan(11);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('hands the handler the choice each item names, and omits click with no handler', () => {
    const got: GeometryChoice[] = [];
    const t = buildMenuTemplate('linux', {
      onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {},
      onGeometry: (c) => { got.push(c); },
    }, { ...base, current: { oversize: none }, startupFixed: { rows: 62, cols: 160 } });
    for (const i of choices(modelMenu(t))) i.click!();
    expect(got).toEqual([
      ...MODELS.map((model) => ({ model })),
      { oversize: { kind: 'none' } },
      { oversize: { kind: 'auto' } },
      { oversize: { kind: 'fixed', rows: 62, cols: 160 } },
    ]);
    const bare = choices(modelMenu(buildMenuTemplate('linux', undefined, {
      ...base, current: { oversize: none },
    })));
    expect(bare.some((i) => Object.prototype.hasOwnProperty.call(i, 'click'))).toBe(false);
  });

  it('has NO Disconnect item since 15b C: it is File -> Disconnect, in every mode', () => {
    const sub = modelMenu(buildMenuTemplate('linux', undefined, { ...base, current: { oversize: none } })).submenu!;
    expect(sub.some((i) => i.label === 'Disconnect' || i.id === 'model-disconnect')).toBe(false);
    expect(sub[0]!.id).toBe('model:3279-2');
    expect(modelMenuStates({ ...base, current: { oversize: none } }).some((st) => st.id === 'model-disconnect')).toBe(false);
  });

  it('reports the same states through modelMenuStates, which main.ts mutates by id', () => {
    const geom = {
      ...base, connected: true, startupFixed: { rows: 62, cols: 160 },
      current: { model: '3278-4-E', oversize: { kind: 'fixed', rows: 62, cols: 160 } } as const,
    };
    const fromTemplate = choices(modelMenu(buildMenuTemplate('linux', undefined, geom)))
      .map((i) => ({ id: i.id, checked: i.checked, enabled: i.enabled }));
    expect(modelMenuStates(geom)).toEqual(fromTemplate);
  });
});

/**
 * THE BUILT MENU IS MUTATED, and Electron's radio items do not behave like booleans: MEASURED on
 * 44.3.0, ANY assignment to a radio item's `checked`, `false` included, selects it and clears its
 * group. The fake below models exactly that, so a loop that writes `checked = false` fails here.
 */
describe('applyChoiceStates', () => {
  const electronLikeRadios = (groups: string[][]): Map<string, MutableChoice> => {
    const items = new Map<string, MutableChoice>();
    for (const group of groups) {
      for (const id of group) {
        let checked = false;
        const item: MutableChoice = {
          enabled: true,
          get checked() { return checked; },
          set checked(_v: boolean) {
            for (const other of group) (items.get(other) as unknown as { _clear(): void })._clear();
            checked = true;
          },
        };
        Object.defineProperty(item, '_clear', { value: () => { checked = false; } });
        items.set(id, item);
      }
    }
    return items;
  };

  it('leaves exactly the session\'s choices checked, on radios where false means select', () => {
    const geom = {
      models: Object.keys(KNOWN_MODELS), connected: false, startupFixed: { rows: 62, cols: 160 },
      current: { model: '3278-2-E', oversize: { kind: 'none' } } as const,
    };
    const states = modelMenuStates(geom);
    const modelIds = states.filter((s) => s.id.startsWith('model:')).map((s) => s.id);
    const osIds = states.filter((s) => s.id.startsWith('oversize:')).map((s) => s.id);
    const items = electronLikeRadios([modelIds, osIds]);
    items.get('model:3278-5-E')!.checked = true;   // what a click on 3278-5-E leaves behind
    items.get('oversize:fixed')!.checked = true;
    applyChoiceStates(states, (id) => items.get(id) ?? null);
    expect([...items].filter(([, i]) => i.checked).map(([id]) => id))
      .toEqual(['model:3278-2-E', 'oversize:none']);
  });

  it('never writes checked on the File menu\'s items, which are normal items', () => {
    // The states carry no `checked` at all, so nothing can turn them into a radio-quirk write.
    const writes: string[] = [];
    const items = new Map<string, MutableChoice>();
    for (const id of ['file-connect', 'file-recent', 'file-recent:0', 'file-disconnect']) {
      items.set(id, {
        enabled: false,
        get checked() { return false; },
        set checked(_v: boolean) { writes.push(id); },
      });
    }
    applyChoiceStates(fileMenuStates({ connected: true, connecting: false }, 1), (id) => items.get(id) ?? null);
    expect(writes).toEqual([]);
    expect(items.get('file-disconnect')!.enabled).toBe(true);
    expect(items.get('file-recent:0')!.enabled).toBe(false);
  });

  it('writes enabled onto every item, and skips an id the menu does not have', () => {
    const a: MutableChoice = { checked: false, enabled: true };
    const b: MutableChoice = { checked: false, enabled: true };
    applyChoiceStates([
      { id: 'a', checked: false, enabled: false },
      { id: 'gone', checked: true, enabled: false },
      { id: 'b', checked: false, enabled: false },
    ], (id) => (id === 'a' ? a : id === 'b' ? b : null));
    expect([a.enabled, b.enabled]).toEqual([false, false]);
  });

  it('leaves exactly the current font and Appearance checked, on View radios where false means select', () => {
    // B3: View -> Font is a SECOND radio group in the View menu, refreshed by id like Appearance.
    // The ids are written out, not derived from FONT_NAMES, so a renamed or reordered id fails here.
    const fontIds = ['font:3270', 'font:3270gt8', 'font:3270-12', 'font:3270gt16', 'font:3270-20',
      'font:3270gt24', 'font:3270gt32'];
    const items = electronLikeRadios([fontIds, ['appearance-system', 'appearance-light', 'appearance-dark']]);
    items.get('font:3270gt32')!.checked = true;    // what a click on 32-point Font leaves behind
    items.get('appearance-dark')!.checked = true;
    applyChoiceStates(
      viewMenuStates({ canBigger: true, canSmaller: true, font: '3270-12', appearance: 'light' }),
      (id) => items.get(id) ?? null);
    expect([...items].filter(([, i]) => i.checked).map(([id]) => id))
      .toEqual(['font:3270-12', 'appearance-light']);
  });
});

describe('About TN3270', () => {
  const noop = (): void => {};
  const handlers = { onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop };
  it('linux and win32: a Help menu with About, calling onAbout', () => {
    for (const p of ['linux', 'win32'] as const) {
      let called = 0;
      const t = buildMenuTemplate(p, { ...handlers, onAbout: () => { called++; } });
      const help = t.at(-1)!;
      expect(help.label).toBe('Help');
      const about = help.submenu!.find((i) => i.id === 'about')!;
      expect(about.label).toBe('About TN3270');
      about.click!();
      expect(called).toBe(1);
    }
  });
  it('darwin: the app menu\'s first item is our About, and it keeps Hide and Quit', () => {
    let called = 0;
    const t = buildMenuTemplate('darwin', { ...handlers, onAbout: () => { called++; } });
    expect(t[0]!.role).toBeUndefined();
    const items = t[0]!.submenu!;
    expect(items[0]!.id).toBe('about');
    items[0]!.click!();
    expect(called).toBe(1);
    expect(items.map((i) => i.role).filter(Boolean)).toEqual(['services', 'hide', 'hideOthers', 'unhide', 'quit']);
  });
  it('without onAbout, darwin keeps the stock appMenu and there is no Help menu', () => {
    expect(buildMenuTemplate('darwin', handlers)[0]!.role).toBe('appMenu');
    expect(buildMenuTemplate('linux', handlers).some((m) => m.label === 'Help')).toBe(false);
  });
});

describe('Save Changed Options', () => {
  const noop = (): void => {};
  const base = { onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop, onAbout: noop };
  it('linux and win32: in File, before Quit', () => {
    for (const p of ['linux', 'win32'] as const) {
      let n = 0;
      const file = buildMenuTemplate(p, { ...base, onSaveOptions: () => { n++; } })[0]!;
      const ids = file.submenu!.map((i) => i.id ?? i.type);
      expect(ids.indexOf('save-options')).toBeLessThan(ids.indexOf('quit'));
      file.submenu!.find((i) => i.id === 'save-options')!.click!();
      expect(n).toBe(1);
    }
  });
  it('darwin: in the app menu', () => {
    const app = buildMenuTemplate('darwin', { ...base, onSaveOptions: noop })[0]!;
    expect(app.submenu!.some((i) => i.id === 'save-options')).toBe(true);
  });
  it('absent without the handler', () => {
    expect(buildMenuTemplate('linux', base)[0]!.submenu!.some((i) => i.id === 'save-options')).toBe(false);
  });
});

describe('the Options menu (B2 Part 2a; x3270 menubar.c)', () => {
  const opt: OptionsMenu = {
    schemes: SCHEME_NAMES, scheme: 'default', mode3279: true, colorModeChoice: true,
    connected: false, highlightBold: false, cursorColor: false, overlayPaste: true, marginedPaste: false, selectUrl: false, codePage: 'bracket',
  };
  const options = (o: OptionsMenu, platform = 'linux'): MenuItemTemplate =>
    buildMenuTemplate(platform, undefined, undefined, o).find((m) => m.label === 'Options')!;
  const sub = (m: MenuItemTemplate, label: string) => m.submenu!.find((i) => i.label === label)!;

  it('sits after View and before Model', () => {
    const geo: GeometryMenu = { models: ['3279-2-E'], current: { oversize: { kind: 'none' } }, connected: false };
    expect(buildMenuTemplate('linux', undefined, geo, opt).map((m) => m.label))
      .toEqual(['File', 'Edit', 'View', 'Options', 'Model']);
  });
  it('is absent without an OptionsMenu, leaving the old template', () => {
    expect(buildMenuTemplate('linux').map((m) => m.label)).toEqual(['File', 'Edit', 'View']);
  });
  it('holds Color Scheme, Color Mode, a separator, the five checkboxes, a separator and Code Page, in order', () => {
    const m = options(opt);
    expect(m.submenu!.map((i) => i.label ?? i.type)).toEqual([
      'Color Scheme', 'Color Mode', 'separator', 'Highlight Bold', 'Fixed Cursor Color',
      'Overlay Paste', 'Margined Paste', 'Select URLs', 'separator', 'Code Page',
    ]);
    expect(sub(m, 'Highlight Bold')).toMatchObject({ id: 'highlight-bold', type: 'checkbox' });
    expect(sub(m, 'Fixed Cursor Color')).toMatchObject({ id: 'cursor-color', type: 'checkbox' });
    expect(sub(m, 'Overlay Paste')).toMatchObject({ id: 'overlay-paste', type: 'checkbox', checked: true });
    expect(sub(m, 'Margined Paste')).toMatchObject({ id: 'margined-paste', type: 'checkbox', checked: false });
    expect(sub(m, 'Select URLs')).toMatchObject({ id: 'select-url', type: 'checkbox', checked: false });
    expect(sub(options({ ...opt, selectUrl: true }), 'Select URLs')).toMatchObject({ checked: true });
  });
  it('wires Select URLs to its own handler', () => {
    let n = 0;
    const handlers = {
      onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {},
      onMarginedPaste: () => { throw new Error('the wrong handler'); }, onSelectUrl: () => { n++; },
    };
    const m = buildMenuTemplate('linux', handlers, undefined, opt).find((x) => x.label === 'Options')!;
    sub(m, 'Select URLs').click!();
    expect(n).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(sub(options(opt), 'Select URLs'), 'click')).toBe(false);
  });
  it('lists a radio per scheme, from SCHEME_NAMES, labeled', () => {
    const items = sub(options(opt), 'Color Scheme').submenu!;
    expect(items.map((i) => i.id)).toEqual(SCHEME_NAMES.map((n) => `scheme:${n}`));
    expect(items.map((i) => i.label)).toEqual(['Default', '3279', 'x3270', 'Green']);
    expect(items.every((i) => i.type === 'radio')).toBe(true);
  });
  it('lists the two color modes as radios', () => {
    const items = sub(options(opt), 'Color Mode').submenu!;
    expect(items.map((i) => [i.id, i.label, i.type])).toEqual([
      ['colormode:3279', '3279 color', 'radio'], ['colormode:3278', '3278 mono', 'radio']]);
  });
  it('has no Color Mode at all when there is no prefix to swap (-mono, or --terminal-type)', () => {
    const { colorModeChoice: _, ...rest } = opt;
    const m = options({ ...rest, mode3279: false });
    expect(m.submenu!.map((i) => i.label ?? i.type)).toEqual(
      [
        'Color Scheme', 'separator', 'Highlight Bold', 'Fixed Cursor Color', 'Overlay Paste', 'Margined Paste',
        'Select URLs', 'separator', 'Code Page',
      ]);
    expect(optionsMenuStates({ ...rest, mode3279: false }).some((st) => st.id.startsWith('colormode:'))).toBe(false);
  });
  it('the template is built from the same states', () => {
    const o = { ...opt, scheme: 'green', connected: true, highlightBold: true };
    const states = new Map(optionsMenuStates(o).map((st) => [st.id, st]));
    const m = options(o);
    const all = [...sub(m, 'Color Scheme').submenu!, ...sub(m, 'Color Mode').submenu!,
      sub(m, 'Highlight Bold'), sub(m, 'Fixed Cursor Color')];
    for (const i of all) {
      const st = states.get(i.id!)!;
      expect([i.id, i.checked === true, i.enabled]).toEqual([i.id, st.checked === true, st.enabled]);
    }
  });
});

/**
 * 15c: Options -> Code Page, from x3270's `charsetList`. `codePageMenuStates` is a checkbox per
 * `CODE_PAGE_MENU` entry, `codepage:<index>` by POSITION -- labels and pages both repeat, so
 * neither can be an id -- checked when its page is the current one. Both cp870 entries (Polish
 * and Slovenian) are checked together, as x3270 marks by page name.
 */
describe('codePageMenuStates (15c; x3270 charsetList)', () => {
  it('gives one enabled checkbox per CODE_PAGE_MENU entry; cp037 current checks only index 0', () => {
    const states = codePageMenuStates({ codePage: 'cp037' });
    expect(states.map((st) => st.id)).toEqual(CODE_PAGE_MENU.map((_m, i) => `codepage:${i}`));
    expect(states.every((st) => st.enabled && st.checkbox === true)).toBe(true);
    expect(states.filter((st) => st.checked)).toEqual([
      { id: 'codepage:0', checked: true, enabled: true, checkbox: true },
    ]);
    expect(CODE_PAGE_MENU[0]).toMatchObject({ label: 'U.S. English (CP 037)', name: 'cp037' });
  });
  it('cp870 current checks exactly the two cp870 entries (Polish and Slovenian), found from CODE_PAGE_MENU', () => {
    const indices = CODE_PAGE_MENU.flatMap((m, i) => (m.name === 'cp870' ? [i] : []));
    expect(indices).toHaveLength(2);
    const checkedIds = codePageMenuStates({ codePage: 'cp870' }).filter((st) => st.checked).map((st) => st.id);
    expect(checkedIds).toEqual(indices.map((i) => `codepage:${i}`));
  });
  it('bracket current checks only Bracket; cp803, with no menu entry, checks none', () => {
    const bracketIndex = CODE_PAGE_MENU.findIndex((m) => m.name === 'bracket');
    expect(codePageMenuStates({ codePage: 'bracket' }).filter((st) => st.checked)).toEqual([
      { id: `codepage:${bracketIndex}`, checked: true, enabled: true, checkbox: true },
    ]);
    expect(codePageMenuStates({ codePage: 'cp803' }).some((st) => st.checked)).toBe(false);
  });
});

/**
 * The Code Page submenu itself: the last item in Options, after a separator (spec section 3
 * "GUI"), built by walking `CODE_PAGE_MENU` in order and splitting `Euro>` labels into a Euro
 * submenu at the position of their first entry, the general shape x3270's `add_menu_hier` builds.
 */
describe('the Code Page submenu (15c; last in Options, built from CODE_PAGE_MENU)', () => {
  const noop = (): void => {};
  const opt: OptionsMenu = {
    schemes: SCHEME_NAMES, scheme: 'default', mode3279: true, colorModeChoice: true,
    connected: false, highlightBold: false, cursorColor: false, overlayPaste: true, marginedPaste: false, selectUrl: false, codePage: 'cp037',
  };
  const leaves = (items: readonly MenuItemTemplate[]): MenuItemTemplate[] =>
    items.flatMap((i) => (i.submenu !== undefined ? leaves(i.submenu) : [i]));
  const codePageSubmenu = (o: OptionsMenu = opt, handlers?: Parameters<typeof buildMenuTemplate>[1]) =>
    buildMenuTemplate('linux', handlers, undefined, o).find((m) => m.label === 'Options')!
      .submenu!.find((i) => i.label === 'Code Page')!;

  it('is the last item in Options, after a separator', () => {
    const items = buildMenuTemplate('linux', undefined, undefined, opt)
      .find((m) => m.label === 'Options')!.submenu!;
    expect(items[items.length - 1]!.label).toBe('Code Page');
    expect(items[items.length - 2]!.type).toBe('separator');
  });

  it('top-level labels: the two CP 037 entries, Euro, then the non-Euro labels in CODE_PAGE_MENU order', () => {
    const nonEuro = CODE_PAGE_MENU.filter((m) => !m.label.startsWith('Euro>')).map((m) => m.label);
    expect(codePageSubmenu().submenu!.map((i) => i.label)).toEqual([
      nonEuro[0], nonEuro[1], 'With Euro Sign (€)', ...nonEuro.slice(2),
    ]);
  });

  it("Euro's submenu holds the 11 Euro> labels, prefix stripped, in CODE_PAGE_MENU order", () => {
    const euroLabels = CODE_PAGE_MENU.filter((m) => m.label.startsWith('Euro>')).map((m) => m.label.slice(5));
    expect(euroLabels).toHaveLength(11);
    const euro = codePageSubmenu().submenu!.find((i) => i.label === 'With Euro Sign (€)')!;
    expect(euro.submenu!.map((i) => i.label)).toEqual(euroLabels);
  });

  it('every leaf is a checkbox with id codepage:<index>, index = its CODE_PAGE_MENU position, Euro included', () => {
    const all = leaves(codePageSubmenu().submenu!);
    expect(all.map((i) => i.id)).toEqual(CODE_PAGE_MENU.map((_m, i) => `codepage:${i}`));
    expect(all.every((i) => i.type === 'checkbox')).toBe(true);
  });

  it("a leaf's click calls onCodePage(name) -- cp870 for both Polish and Slovenian; no handler, no click", () => {
    let got: string | undefined;
    const handlers = { onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop, onCodePage: (n: string) => { got = n; } };
    const withHandler = leaves(codePageSubmenu(opt, handlers).submenu!);
    const cp870Indices = CODE_PAGE_MENU.flatMap((m, i) => (m.name === 'cp870' ? [i] : []));
    for (const i of cp870Indices) {
      got = undefined;
      withHandler.find((leaf) => leaf.id === `codepage:${i}`)!.click!();
      expect(got).toBe('cp870');
    }
    expect(leaves(codePageSubmenu().submenu!).every((i) => i.click === undefined)).toBe(true);
  });

  it("every leaf checkbox's checked agrees with codePageMenuStates", () => {
    const o = { ...opt, codePage: 'cp870' };
    const states = new Map(codePageMenuStates(o).map((st) => [st.id, st]));
    for (const leaf of leaves(codePageSubmenu(o).submenu!)) {
      expect(leaf.checked === true).toBe(states.get(leaf.id!)!.checked === true);
    }
  });

  it('optionsMenuStates includes the code page states, present and in menu order', () => {
    const ids = optionsMenuStates(opt).map((st) => st.id).filter((id) => id.startsWith('codepage:'));
    expect(ids).toEqual(CODE_PAGE_MENU.map((_m, i) => `codepage:${i}`));
  });
});

describe('optionsMenuStates', () => {
  const opt: OptionsMenu = {
    schemes: SCHEME_NAMES, scheme: 'x3270', mode3279: true, colorModeChoice: true,
    connected: false, highlightBold: true, cursorColor: false, overlayPaste: true, marginedPaste: false, selectUrl: false, codePage: 'bracket',
  };
  const by = (o: OptionsMenu) => new Map(optionsMenuStates(o).map((st) => [st.id, st]));
  it('checks the current scheme, enabled only in 3279 mode (menubar.c:2496)', () => {
    expect(by(opt).get('scheme:x3270')).toMatchObject({ checked: true, enabled: true });
    expect(by(opt).get('scheme:default')).toMatchObject({ checked: false, enabled: true });
    const mono = by({ ...opt, mode3279: false, colorModeChoice: false });
    expect(SCHEME_NAMES.every((n) => mono.get(`scheme:${n}`)!.enabled === false)).toBe(true);
  });
  it('checks the current color mode, disabled while connected (menubar.c:2319)', () => {
    expect(by(opt).get('colormode:3279')).toMatchObject({ checked: true, enabled: true });
    expect(by({ ...opt, colorModeChoice: false }).get('colormode:3278')).toMatchObject({ checked: true });
    const conn = by({ ...opt, connected: true });
    expect([conn.get('colormode:3279')!.enabled, conn.get('colormode:3278')!.enabled]).toEqual([false, false]);
  });
  it('checkboxes are always enabled, checked per their values, and marked checkbox', () => {
    const m = by({ ...opt, connected: true, mode3279: false });
    expect(m.get('highlight-bold')).toEqual({ id: 'highlight-bold', checked: true, enabled: true, checkbox: true });
    expect(m.get('cursor-color')).toEqual({ id: 'cursor-color', checked: false, enabled: true, checkbox: true });
    expect(m.get('overlay-paste')).toEqual({ id: 'overlay-paste', checked: true, enabled: true, checkbox: true });
    expect(m.get('margined-paste')).toEqual({ id: 'margined-paste', checked: false, enabled: true, checkbox: true });
    const flipped = by({ ...opt, overlayPaste: false, marginedPaste: true });
    expect([flipped.get('overlay-paste')!.checked, flipped.get('margined-paste')!.checked]).toEqual([false, true]);
    expect(m.get('select-url')).toEqual({ id: 'select-url', checked: false, enabled: true, checkbox: true });
    expect(by({ ...opt, selectUrl: true }).get('select-url')!.checked).toBe(true);
  });
  it('lists the paste checkboxes and Select URLs after cursor-color, in menu order', () => {
    const ids = optionsMenuStates(opt).map((st) => st.id);
    const at = ids.indexOf('cursor-color');
    expect(ids.slice(at, at + 4)).toEqual(['cursor-color', 'overlay-paste', 'margined-paste', 'select-url']);
  });
  it('applyChoiceStates writes a checkbox both ways, and a radio only when true', () => {
    const items = new Map<string, MutableChoice>([
      ['highlight-bold', { checked: true, enabled: true }], ['scheme:default', { checked: true, enabled: true }],
    ]);
    applyChoiceStates([
      { id: 'highlight-bold', checked: false, enabled: true, checkbox: true },
      { id: 'scheme:default', checked: false, enabled: true },
    ], (id) => items.get(id) ?? null);
    expect(items.get('highlight-bold')!.checked).toBe(false);
    expect(items.get('scheme:default')!.checked).toBe(true);   // radios: never written false
  });
});

/**
 * B2 Part 2b: the View menu's scale items and Appearance, present only with a `ViewMenu`.
 * B3: the ladder's two answers drive Bigger and Smaller, and View -> Font sits after Snap Window.
 */
describe('the View menu scale, Font and Appearance items', () => {
  type Item = {
    label?: string; id?: string; type?: string; accelerator?: string; checked?: boolean;
    enabled?: boolean; click?: () => void; submenu?: Item[];
  };
  const view = (o: Partial<ViewMenu> = {}): ViewMenu =>
    ({ canBigger: true, canSmaller: true, font: '3270', appearance: 'system', ...o });
  const viewItems = (t: readonly MenuItemTemplate[]) => (t.find((m) => m.label === 'View')!.submenu as Item[]);

  it('lays out Keypad, Keyboard, the four scale items, Font, then Appearance', () => {
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view()));
    expect(items.map((i) => i.type === 'separator' ? '-' : i.label)).toEqual(
      ['Keypad', 'Keyboard', '-', 'Bigger', 'Smaller', 'Fit Window', 'Snap Window', 'Font', '-', 'Appearance']);
    expect(items.slice(3, 7).map((i) => [i.id, i.accelerator])).toEqual([
      ['view-bigger', 'Ctrl+='], ['view-smaller', 'Ctrl+-'], ['view-fit', 'Ctrl+0'], ['view-snap', undefined]]);
    expect(items[9]!.submenu!.map((i) => [i.label, i.id, i.type])).toEqual([
      ['System', 'appearance-system', 'radio'], ['Light', 'appearance-light', 'radio'],
      ['Dark', 'appearance-dark', 'radio']]);
  });

  it('View -> Font: x3270\'s seven fonts, its labels and its order (fb-x3270:151-158), one radio group', () => {
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view()));
    expect(items[7]!.label).toBe('Font');
    expect(items[7]!.submenu!.map((i) => [i.label, i.id, i.type, i.accelerator])).toEqual([
      ['3270 Font (14 point)', 'font:3270', 'radio', undefined],
      ['8-point Font', 'font:3270gt8', 'radio', undefined],
      ['12-point Font', 'font:3270-12', 'radio', undefined],
      ['16-point Font', 'font:3270gt16', 'radio', undefined],
      ['20-point Font', 'font:3270-20', 'radio', undefined],
      ['24-point Font', 'font:3270gt24', 'radio', undefined],
      ['32-point Font', 'font:3270gt32', 'radio', undefined],
    ]);
  });

  it('without a ViewMenu, View is exactly Keypad and Keyboard, as before', () => {
    expect(viewItems(buildMenuTemplate('linux')).map((i) => i.label)).toEqual(['Keypad', 'Keyboard']);
  });

  it('no accelerator in the whole template is used twice', () => {
    // `screenMenu` is passed (Task 8) so Print Screen's accelerator is in this walk too: a
    // collision between it and an existing chord would otherwise go unnoticed here.
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const accels: string[] = [];
      const walk = (items: readonly Item[]): void => {
        for (const i of items) {
          if (i.accelerator !== undefined) accels.push(i.accelerator);
          if (i.submenu !== undefined) walk(i.submenu);
        }
      };
      walk(buildMenuTemplate(platform, undefined, undefined, undefined, view(), undefined,
        { tracing: undefined }) as Item[]);
      expect(accels.length, platform).toBeGreaterThanOrEqual(4);
      expect(new Set(accels).size, `${platform}: ${accels.join(' ')}`).toBe(accels.length);
      expect(accels, platform).toContain(platform === 'darwin' ? 'Cmd+P' : 'Ctrl+Shift+P');
    }
  });

  it('Bigger and Smaller follow canBigger and canSmaller; Fit and Snap are always enabled', () => {
    const en = (canBigger: boolean, canSmaller: boolean) =>
      Object.fromEntries(viewMenuStates(view({ canBigger, canSmaller })).map((s) => [s.id, s.enabled]));
    // The two ASYMMETRIC rows are the ones a swapped wiring fails; the symmetric rows catch a constant.
    expect(en(true, false)).toMatchObject({ 'view-bigger': true, 'view-smaller': false, 'view-fit': true, 'view-snap': true });
    expect(en(false, true)).toMatchObject({ 'view-bigger': false, 'view-smaller': true, 'view-fit': true, 'view-snap': true });
    expect(en(true, true)).toMatchObject({ 'view-bigger': true, 'view-smaller': true });
    expect(en(false, false)).toMatchObject({ 'view-bigger': false, 'view-smaller': false, 'view-fit': true, 'view-snap': true });
    // And the template agrees (it reads the same states).
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined,
      view({ canBigger: false, canSmaller: true })));
    expect(items.slice(3, 7).map((i) => i.enabled)).toEqual([false, true, true, true]);
  });

  it('checks exactly the current font, keeps every font enabled, and the template agrees', () => {
    const cases = [
      ['3270', true, true, 'font:3270'],
      ['3270gt16', false, false, 'font:3270gt16'],
      ['3270gt32', false, true, 'font:3270gt32'],
    ] as const;
    for (const [font, canBigger, canSmaller, id] of cases) {
      const fonts = viewMenuStates(view({ font, canBigger, canSmaller })).filter((s) => s.id.startsWith('font:'));
      expect(fonts.length, font).toBe(7);
      expect(fonts.filter((s) => s.checked === true).map((s) => s.id), font).toEqual([id]);
      expect(fonts.every((s) => s.enabled), font).toBe(true);
      const sub = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined,
        view({ font, canBigger, canSmaller })))[7]!.submenu!;
      expect(sub.filter((i) => i.checked === true).map((i) => i.id), font).toEqual([id]);
    }
  });

  it('checks exactly the current Appearance, and the template agrees', () => {
    for (const a of ['system', 'light', 'dark'] as const) {
      const checked = viewMenuStates(view({ appearance: a })).filter((s) => s.checked === true).map((s) => s.id);
      expect(checked).toEqual(['font:3270', `appearance-${a}`]);
      const sub = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view({ appearance: a })))[9]!.submenu!;
      expect(sub.filter((i) => i.checked).map((i) => i.id)).toEqual([`appearance-${a}`]);
    }
  });

  it('wires each item to its handler', () => {
    const calls: string[] = [];
    const h = {
      onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {},
      onBigger: () => calls.push('bigger'), onSmaller: () => calls.push('smaller'),
      onFit: () => calls.push('fit'), onSnap: () => calls.push('snap'),
      onFont: (f: string) => calls.push(`font:${f}`),
      onAppearance: (a: string) => calls.push(`appearance:${a}`),
    };
    const items = viewItems(buildMenuTemplate('linux', h, undefined, undefined, view()));
    for (const i of items.slice(3, 7)) i.click!();
    for (const i of items[7]!.submenu!) i.click!();
    for (const i of items[9]!.submenu!) i.click!();
    expect(calls).toEqual(['bigger', 'smaller', 'fit', 'snap',
      'font:3270', 'font:3270gt8', 'font:3270-12', 'font:3270gt16', 'font:3270-20', 'font:3270gt24', 'font:3270gt32',
      'appearance:system', 'appearance:light', 'appearance:dark']);
  });

  it('omits the Font items\' click with no onFont, as every optional handler does', () => {
    // exactOptionalPropertyTypes: an absent handler leaves `click` ABSENT, not present-and-undefined.
    const noop = (): void => {};
    const items = viewItems(buildMenuTemplate('linux',
      { onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop }, undefined, undefined, view()));
    for (const i of items[7]!.submenu!) {
      expect(Object.prototype.hasOwnProperty.call(i, 'click'), i.id).toBe(false);
    }
  });
});

describe('the File menu (15b C; x3270 menubar.c:650, :668)', () => {
  const noop = (): void => {};
  const handlers = {
    onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop, onAbout: noop, onSaveOptions: noop,
  };
  const free: FileMenu = { connected: false, connecting: false, recent: [], hosts: [], noOther: false };
  const fileOf = (t: readonly MenuItemTemplate[], platform: string): MenuItemTemplate =>
    platform === 'darwin' ? t[1]! : t[0]!;
  const ids = (m: MenuItemTemplate): (string | undefined)[] => m.submenu!.map((i) => i.id ?? i.type);

  it('fileMenuStates: Connect and Recent only when free; Disconnect while connected OR connecting', () => {
    const at = (connected: boolean, connecting: boolean) =>
      Object.fromEntries(fileMenuStates({ connected, connecting }, 0).map((st) => [st.id, st.enabled]));
    expect(at(false, false)).toEqual({ 'file-connect': true, 'file-recent': true, 'file-disconnect': false });
    expect(at(false, true)).toEqual({ 'file-connect': false, 'file-recent': false, 'file-disconnect': true });
    expect(at(true, false)).toEqual({ 'file-connect': false, 'file-recent': false, 'file-disconnect': true });
    expect(at(true, true)).toEqual({ 'file-connect': false, 'file-recent': false, 'file-disconnect': true });
  });

  it('fileMenuStates covers each Recent entry with the parent\'s state (a disabled macOS parent still opens)', () => {
    const st = fileMenuStates({ connected: true, connecting: false }, 2);
    expect(st.filter((s) => s.id.startsWith('file-recent:'))).toEqual([
      { id: 'file-recent:0', enabled: false }, { id: 'file-recent:1', enabled: false },
    ]);
    expect(st.every((s) => !('checked' in s))).toBe(true);
  });

  it.each(['linux', 'win32'] as const)('%s: File starts Connect..., Recent, Disconnect, a separator; Save and Quit follow', (p) => {
    const file = buildMenuTemplate(p, handlers, undefined, undefined, undefined, free)[0]!;
    expect(file.label).toBe('File');
    expect(ids(file)).toEqual(['file-connect', 'file-recent', 'file-disconnect', 'separator', 'save-options', 'separator', 'quit']);
    expect(file.submenu![0]!.label).toBe('Connect…');
    expect(file.submenu![1]!.label).toBe('Recent');
    expect(file.submenu![2]!.label).toBe('Disconnect');
  });

  it('darwin: a File menu after the app menu, which keeps Save and Quit', () => {
    const t = buildMenuTemplate('darwin', handlers, undefined, undefined, undefined, free);
    expect(t[0]!.label).toBe('TN3270');
    expect(t[0]!.submenu!.some((i) => i.role === 'quit')).toBe(true);
    expect(t[1]!.label).toBe('File');
    expect(ids(t[1]!)).toEqual(['file-connect', 'file-recent', 'file-disconnect']);
  });

  it('the template\'s enabled states are fileMenuStates\'s', () => {
    for (const f of [free, { ...free, connected: true }, { ...free, connecting: true }]) {
      const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined,
        { ...f, recent: [{ host: 'vm', tls: true, time: 1 }] })[0]!;
      const sub = file.submenu!;
      const byId = new Map<string, boolean | undefined>();
      for (const i of sub) if (i.id !== undefined) byId.set(i.id, i.enabled);
      for (const i of sub[1]!.submenu!) byId.set(i.id!, i.enabled);
      for (const st of fileMenuStates(f, 1)) expect(byId.get(st.id), st.id).toBe(st.enabled);
    }
  });

  it('Recent lists the entries newest first as given, labeled, and a click passes the entry', () => {
    const got: string[] = [];
    const recent = [{ host: 'vm:3270', tls: false, time: 2 }, { host: 'L:tk5:3271', tls: true, time: 1 }];
    const file = buildMenuTemplate('linux', { ...handlers, onRecent: (e) => { got.push(e.host); } },
      undefined, undefined, undefined, { ...free, recent })[0]!;
    const sub = file.submenu![1]!.submenu!;
    expect(sub.map((i) => [i.id, i.label])).toEqual([['file-recent:0', 'vm:3270 (no TLS)'], ['file-recent:1', 'L:tk5:3271']]);
    sub[1]!.click!();
    expect(got).toEqual(['L:tk5:3271']);
  });

  it('an empty Recent shows one disabled (none)', () => {
    const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, free)[0]!;
    expect(file.submenu![1]!.submenu!).toEqual([{ label: '(none)', enabled: false }]);
  });

  it('calls onConnect and onDisconnect, and omits click with no handler', () => {
    let c = 0; let d = 0;
    const file = buildMenuTemplate('linux', { ...handlers, onConnect: () => { c++; }, onDisconnect: () => { d++; } },
      undefined, undefined, undefined, free)[0]!;
    file.submenu![0]!.click!();
    file.submenu![2]!.click!();
    expect([c, d]).toEqual([1, 1]);
    const bare = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, free)[0]!;
    expect('click' in bare.submenu![0]! || 'click' in bare.submenu![2]!).toBe(false);
  });

  it('a --terminal-type session (no geometry) still has File -> Disconnect', () => {
    const t = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, { ...free, connected: true });
    expect(t.some((m) => m.label === 'Model')).toBe(false);
    expect(t[0]!.submenu!.find((i) => i.id === 'file-disconnect')!.enabled).toBe(true);
  });

  it('without a FileMenu, the File menu is what it was', () => {
    expect(ids(buildMenuTemplate('linux', handlers)[0]!)).toEqual(['save-options', 'separator', 'quit']);
    expect(buildMenuTemplate('darwin', handlers).some((m) => m.label === 'File')).toBe(false);
  });
});

/**
 * File -> Print Screen, Save Screen Contents and its continuous checkbox (15e piece A). No small
 * Once/Continuously dialog any more: both saves go straight to the OS save dialog (spec,
 * 2026-12-30).
 */
describe('the screen items (15e piece A; File -> Print Screen / Save Screen Contents)', () => {
  const noop = (): void => {};
  const handlers = {
    onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop, onAbout: noop, onSaveOptions: noop,
    onPrintScreen: noop, onSaveScreen: noop, onSaveScreenTrace: noop,
  };
  const freeFile: FileMenu = { connected: false, connecting: false, recent: [], hosts: [], noOther: false };
  const ids = (m: MenuItemTemplate): (string | undefined)[] => m.submenu!.map((i) => i.id ?? i.type);

  it('printAccelerator: Cmd+P on macOS, Ctrl+Shift+P on Linux and Windows', () => {
    expect(printAccelerator('darwin')).toBe('Cmd+P');
    expect(printAccelerator('linux')).toBe('Ctrl+Shift+P');
    expect(printAccelerator('win32')).toBe('Ctrl+Shift+P');
  });

  it.each(['linux', 'win32'] as const)(
    '%s: holds print-screen, save-screen, save-screen-trace, in order, after connection and before save/quit', (p) => {
      const screenMenu: ScreenMenu = { tracing: undefined };
      const file = buildMenuTemplate(p, handlers, undefined, undefined, undefined, freeFile, screenMenu)[0]!;
      expect(ids(file)).toEqual([
        'file-connect', 'file-recent', 'file-disconnect', 'separator',
        'print-screen', 'save-screen', 'save-screen-trace', 'separator',
        'save-options', 'separator', 'quit',
      ]);
    },
  );

  it('linux: with a ScreenMenu and NO FileMenu, holds the three screen items before save/quit, with no leading separator', () => {
    const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, undefined, { tracing: undefined })[0]!;
    expect(ids(file)).toEqual([
      'print-screen', 'save-screen', 'save-screen-trace', 'separator',
      'save-options', 'separator', 'quit',
    ]);
  });

  it('linux: print-screen carries Ctrl+Shift+P', () => {
    const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, freeFile, { tracing: undefined })[0]!;
    expect(file.submenu!.find((i) => i.id === 'print-screen')!.accelerator).toBe('Ctrl+Shift+P');
  });

  it('save-screen-trace is an unchecked checkbox, labeled "Save Screen Contents Continuously…", while idle', () => {
    const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, freeFile, { tracing: undefined })[0]!;
    const item = file.submenu!.find((i) => i.id === 'save-screen-trace')!;
    expect(item).toMatchObject({ type: 'checkbox', checked: false, label: 'Save Screen Contents Continuously…' });
  });

  it('save-screen-trace is checked and names the file while tracing', () => {
    const file = buildMenuTemplate('linux', handlers, undefined, undefined, undefined, freeFile,
      { tracing: '/home/u/screens.txt' })[0]!;
    const item = file.submenu!.find((i) => i.id === 'save-screen-trace')!;
    expect(item).toMatchObject({
      type: 'checkbox', checked: true, label: 'Save Screen Contents Continuously (to screens.txt)',
    });
  });

  it('names the file by its basename on a Windows path, backslashes included, when platform is win32', () => {
    // Run on Linux, like every test here: `path.basename` alone is host-dependent and would leave
    // a backslash path whole. The implementation picks `path.win32.basename` exactly when
    // `platform === 'win32'`, which strips either separator regardless of the host.
    const file = buildMenuTemplate('win32', handlers, undefined, undefined, undefined, freeFile,
      { tracing: 'C:\\x\\t.txt' })[0]!;
    const item = file.submenu!.find((i) => i.id === 'save-screen-trace')!;
    expect(item.label).toBe('Save Screen Contents Continuously (to t.txt)');
  });

  it('keeps a backslash as PART OF THE NAME on linux and darwin, where it is a legal filename character', () => {
    // `\` is not a separator on Linux or macOS, so `win32.basename` unconditionally would be
    // WRONG here, the opposite mistake from the host-dependent one above: it would strip
    // everything up to the last `\` as if it were a directory, losing `a\b.txt`'s real name.
    for (const p of ['linux', 'darwin'] as const) {
      const t = buildMenuTemplate(p, handlers, undefined, undefined, undefined, freeFile, { tracing: '/home/u/a\\b.txt' });
      const file = t.find((m) => m.label === 'File')!;
      const item = file.submenu!.find((i) => i.id === 'save-screen-trace')!;
      expect(item.label, p).toBe('Save Screen Contents Continuously (to a\\b.txt)');
    }
  });

  it('wires each item to its own handler, and omits click without one', () => {
    const got: string[] = [];
    const wired = {
      ...handlers,
      onPrintScreen: () => { got.push('print'); },
      onSaveScreen: () => { got.push('save'); },
      onSaveScreenTrace: () => { got.push('trace'); },
    };
    const file = buildMenuTemplate('linux', wired, undefined, undefined, undefined, freeFile, { tracing: undefined })[0]!;
    for (const id of ['print-screen', 'save-screen', 'save-screen-trace']) file.submenu!.find((i) => i.id === id)!.click!();
    expect(got).toEqual(['print', 'save', 'trace']);
    const { onPrintScreen: _p, onSaveScreen: _s, onSaveScreenTrace: _t, ...bareHandlers } = handlers;
    const bare = buildMenuTemplate('linux', bareHandlers, undefined, undefined, undefined, freeFile,
      { tracing: undefined })[0]!;
    for (const id of ['print-screen', 'save-screen', 'save-screen-trace']) {
      expect(Object.prototype.hasOwnProperty.call(bare.submenu!.find((i) => i.id === id)!, 'click'), id).toBe(false);
    }
  });

  it('darwin: with handlers and a ScreenMenu but NO FileMenu, a File menu after the app menu holds the three items', () => {
    const t = buildMenuTemplate('darwin', handlers, undefined, undefined, undefined, undefined, { tracing: undefined });
    // `handlers` carries `onAbout`, so the app menu is the spelled-out 'TN3270' one and not
    // Electron's stock `appMenu` role -- see the "About TN3270" describe block above.
    expect(t[0]!.label).toBe('TN3270');
    expect(t[1]!.label).toBe('File');
    expect(ids(t[1]!)).toEqual(['print-screen', 'save-screen', 'save-screen-trace']);
    expect(t[1]!.submenu!.find((i) => i.id === 'print-screen')!.accelerator).toBe('Cmd+P');
  });

  it('darwin: connection and screen share one File menu, separated, when both are present', () => {
    const t = buildMenuTemplate('darwin', handlers, undefined, undefined, undefined, freeFile, { tracing: undefined });
    expect(t[1]!.label).toBe('File');
    expect(ids(t[1]!)).toEqual([
      'file-connect', 'file-recent', 'file-disconnect', 'separator',
      'print-screen', 'save-screen', 'save-screen-trace',
    ]);
  });

  it('without a ScreenMenu, the template is UNCHANGED -- every existing caller keeps its exact menu', () => {
    // NOT a comparison against a call with an explicit seventh argument of `undefined`: JS cannot
    // tell "omitted" from "passed as undefined" for an ordinary parameter, so that comparison
    // would hold even if the implementation read `screenMenu ?? someDefault` and always built the
    // screen items anyway -- caught by hand, see this commit's mutation log. The real baseline is
    // what the File menu's submenu held before this task touched the file, written out here as a
    // flat (id, type, label) array per item, so a stray separator or an unexpectedly non-empty
    // screen array shows up as a difference in both length and content.
    const flat = (m: MenuItemTemplate): unknown[] => m.submenu!.map((i) => [i.id, i.type, i.label]);
    const file = (t: readonly MenuItemTemplate[]): MenuItemTemplate | undefined => t.find((m) => m.label === 'File');

    for (const platform of ['linux', 'win32'] as const) {
      expect(flat(file(buildMenuTemplate(platform, handlers))!)).toEqual([
        ['save-options', undefined, 'Save Changed Options'], [undefined, 'separator', undefined],
        ['quit', undefined, 'Quit'],
      ]);
      expect(flat(file(buildMenuTemplate(platform, handlers, undefined, undefined, undefined, freeFile))!)).toEqual([
        ['file-connect', undefined, 'Connect…'], ['file-recent', undefined, 'Recent'],
        ['file-disconnect', undefined, 'Disconnect'], [undefined, 'separator', undefined],
        ['save-options', undefined, 'Save Changed Options'], [undefined, 'separator', undefined],
        ['quit', undefined, 'Quit'],
      ]);
    }
    // darwin has NO separate File menu at all without a FileMenu (Save and Quit live in the app
    // menu instead), and exactly the three connection items with one, neither touched by this task.
    expect(file(buildMenuTemplate('darwin', handlers))).toBeUndefined();
    expect(flat(file(buildMenuTemplate('darwin', handlers, undefined, undefined, undefined, freeFile))!)).toEqual([
      ['file-connect', undefined, 'Connect…'], ['file-recent', undefined, 'Recent'],
      ['file-disconnect', undefined, 'Disconnect'],
    ]);
  });
});

describe('the File menu host entries (15b host list; spec items 10-12, 14; x3270 menubar.c:302-333, :1338-1474)', () => {
  const noop = (): void => {};
  const handlers = {
    onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop, onAbout: noop, onSaveOptions: noop,
  };
  const e = (name: string, hostSpec: string, line: number, parents: string[] = [],
    type: 'primary' | 'alias' = 'primary'): HostEntry => ({ name, parents, type, hostSpec, line });
  // vm>a, tk5, an alias, vm>b (vm again, not contiguous), VM>c (case differs: its own submenu),
  // vm>x>d (two levels down). Indices 0-5 are the ids' <i>.
  const hosts: HostEntry[] = [
    e('a', 'a.example', 1, ['vm']),
    e('tk5', 'L:tk5.example:3271', 2),
    e('tso', 'mvs', 3, [], 'alias'),
    e('b', 'b.example', 4, ['vm']),
    e('c', 'c.example', 5, ['VM']),
    e('d', 'd.example', 6, ['vm', 'x']),
  ];
  const free: FileMenu = { connected: false, connecting: false, recent: [], hosts: [], noOther: false };
  const fileOf = (p: string, f: FileMenu, h: Parameters<typeof buildMenuTemplate>[1] = handlers): MenuItemTemplate => {
    const t = buildMenuTemplate(p, h, undefined, undefined, undefined, f);
    return p === 'darwin' ? t[1]! : t[0]!;
  };
  const shape = (items: readonly MenuItemTemplate[]): unknown[] => items.map((i) =>
    i.type === 'separator' ? '-'
      : i.submenu !== undefined ? { [`${i.id ?? '-'} ${i.label ?? ''}`]: shape(i.submenu) }
        : `${i.id ?? '-'} ${i.label ?? ''}`);
  const ids = (m: MenuItemTemplate): (string | undefined)[] => m.submenu!.map((i) => i.id ?? i.type);
  const tree = [
    { 'file-host-menu:vm vm': ['file-host:0 a', 'file-host:3 b', { 'file-host-menu:vm>x x': ['file-host:5 d'] }] },
    'file-host:1 tk5',
    { 'file-host-menu:VM VM': ['file-host:4 c'] },
    '-',
    'file-connect Connect…',
    { 'file-recent Recent': ['- (none)'] },
    'file-disconnect Disconnect',
  ];

  it.each(['linux', 'win32'] as const)('%s: primaries in file order, > merged by exact name, a separator, then today\'s items', (p) => {
    expect(shape(fileOf(p, { ...free, hosts }).submenu!)).toEqual(
      [...tree, '-', 'save-options Save Changed Options', '-', 'quit Quit']);
  });

  it('darwin: the separate File menu holds the same tree; Save and Quit stay in the app menu', () => {
    expect(shape(fileOf('darwin', { ...free, hosts }).submenu!)).toEqual(tree);
  });

  it('aliases are not listed, and with no primaries the menu is exactly today\'s (no separator)', () => {
    for (const h of [[], [hosts[2]!]]) {
      expect(ids(fileOf('linux', { ...free, hosts: h })))
        .toEqual(['file-connect', 'file-recent', 'file-disconnect', 'separator', 'save-options', 'separator', 'quit']);
    }
  });

  it('a click passes the entry\'s BASE NAME, as typed (item 11); no handler, no click', () => {
    const got: string[] = [];
    const file = fileOf('linux', { ...free, hosts }, { ...handlers, onHost: (n: string) => { got.push(n); } });
    const vm = file.submenu![0]!;
    vm.submenu![1]!.click!();                // vm>b
    vm.submenu![2]!.submenu![0]!.click!();   // vm>x>d
    file.submenu![1]!.click!();              // tk5
    expect(got).toEqual(['b', 'd', 'tk5']);
    expect('click' in fileOf('linux', { ...free, hosts }).submenu![1]!).toBe(false);
  });

  it('repeated base names under different parents both pass the same name (x3270 menubar.c:1413-1416)', () => {
    const got: string[] = [];
    const file = fileOf('linux', { ...free, hosts: [e('tso', 'x.example', 1, ['vm']), e('tso', 'y.example', 2, ['mvs'])] },
      { ...handlers, onHost: (n: string) => { got.push(n); } });
    file.submenu![0]!.submenu![0]!.click!();
    file.submenu![1]!.submenu![0]!.click!();
    expect(got).toEqual(['tso', 'tso']);
    expect(file.submenu![0]!.submenu![0]!.id).toBe('file-host:0');
    expect(file.submenu![1]!.submenu![0]!.id).toBe('file-host:1');
  });

  it('fileMenuStates lists every host item and submenu in menu order, enabled exactly as Recent (item 11)', () => {
    expect(fileMenuStates({ connected: false, connecting: false, hosts }, 0).map((s) => s.id)).toEqual([
      'file-host-menu:vm', 'file-host:0', 'file-host:3', 'file-host-menu:vm>x', 'file-host:5', 'file-host:1',
      'file-host-menu:VM', 'file-host:4', 'file-connect', 'file-recent', 'file-disconnect',
    ]);
    for (const [connected, connecting] of [[false, false], [true, false], [false, true]] as const) {
      const st = new Map(fileMenuStates({ connected, connecting, hosts }, 0).map((s) => [s.id, s.enabled]));
      expect(st.get('file-host:5')).toBe(st.get('file-recent'));
      expect(st.get('file-host-menu:vm>x')).toBe(st.get('file-recent'));
    }
  });

  it('the template\'s enabled states are fileMenuStates\'s, nested items included', () => {
    const walk = (items: readonly MenuItemTemplate[], out: Map<string, boolean | undefined>): void => {
      for (const i of items) {
        if (i.id !== undefined) out.set(i.id, i.enabled);
        if (i.submenu !== undefined) walk(i.submenu, out);
      }
    };
    for (const f of [{ ...free, hosts }, { ...free, hosts, connected: true }, { ...free, hosts, connecting: true }]) {
      const byId = new Map<string, boolean | undefined>();
      walk(fileOf('linux', f).submenu!, byId);
      expect(byId.has('file-host:5')).toBe(true);   // the nested item exists, so the comparison covers it
      const st = fileMenuStates(f, 0);
      expect(st.map((s) => s.id)).toEqual([...byId.keys()].filter((id) => id.startsWith('file-')));
      for (const s of st) expect(byId.get(s.id), s.id).toBe(s.enabled);
    }
  });

  it('-noother hides Connect… only when a primary or a recent is listed (item 14; menubar.c:1432)', () => {
    const recent = [{ host: 'vm', tls: true, time: 1 }];
    const hasConnect = (f: FileMenu): boolean => ids(fileOf('linux', f)).includes('file-connect');
    expect(hasConnect({ ...free, hosts, noOther: true })).toBe(false);
    expect(hasConnect({ ...free, recent, noOther: true })).toBe(false);
    expect(hasConnect({ ...free, noOther: true })).toBe(true);                  // nothing listed
    expect(hasConnect({ ...free, hosts: [hosts[2]!], noOther: true })).toBe(true); // an alias lists nothing
    expect(hasConnect({ ...free, hosts, noOther: false })).toBe(true);
    expect(fileMenuStates({ ...free, hosts, noOther: true }, 0).some((s) => s.id === 'file-connect')).toBe(false);
    expect(fileMenuStates({ ...free, noOther: true }, 0).some((s) => s.id === 'file-connect')).toBe(true);
    // The tree's three top-level nodes are vm, tk5 and VM, so slice(3) starts at the separator.
    expect(ids(fileOf('linux', { ...free, hosts, noOther: true })).slice(3))
      .toEqual(['separator', 'file-recent', 'file-disconnect', 'separator', 'save-options', 'separator', 'quit']);
  });

  it('leaves out a primary whose name no lookup reaches (finding tls-2): a pick would dial the name itself', () => {
    // `lu@mvs` is not bare and `tso\v` trims to `tso`, so a pick of either could not reach its own
    // entry; `tso\u00a0` is reachable (C isspace keeps U+00A0) and stays.
    const odd = [e('lu@mvs', 'L:mvs.example:992', 1), e('tso\v', 'L:t.example:992', 2, ['vm']),
      e('tso\u00a0', 'L:n.example:992', 3)];
    expect(shape(fileOf('linux', { ...free, hosts: odd }).submenu!).slice(0, 2))
      .toEqual(['file-host:2 tso\u00a0', '-']);
    expect(fileMenuStates({ ...free, hosts: odd }, 0).map((s) => s.id).filter((id) => id.startsWith('file-host')))
      .toEqual(['file-host:2']);
    // Only unreachable primaries: nothing is listed, so -noother leaves Connect… alone.
    const only = [odd[0]!, odd[1]!];
    expect(ids(fileOf('linux', { ...free, hosts: only, noOther: true })))
      .toEqual(['file-connect', 'file-recent', 'file-disconnect', 'separator', 'save-options', 'separator', 'quit']);
  });

  it('a Recent label says what a pick will do: an entry\'s TLS, else the stored one (item 12)', () => {
    const entries = [e('tso', 'L:tso.example:992', 1, [], 'alias'), e('vm', 'vm.example', 2)];
    const recent = [
      { host: 'tso', tls: false, time: 4 },    // stored plaintext; the entry is L:
      { host: 'VM', tls: true, time: 3 },      // case-insensitive match to a plaintext entry
      { host: 'vm:23', tls: true, time: 2 },   // not bare: never looked up
      { host: 'other', tls: false, time: 1 },  // no entry
    ];
    const got: { host: string; tls: boolean }[] = [];
    const file = fileOf('linux', { ...free, hosts: entries, recent },
      { ...handlers, onRecent: (r) => { got.push({ host: r.host, tls: r.tls }); } });
    const sub = file.submenu!.find((i) => i.id === 'file-recent')!.submenu!;
    expect(sub.map((i) => i.label)).toEqual(['tso', 'VM (no TLS)', 'vm:23', 'other (no TLS)']);
    sub[0]!.click!();
    expect(got).toEqual([{ host: 'tso', tls: false }]);   // the entry as stored; main re-resolves it
  });
});

describe('pasteChordRoute: Ctrl-Shift-V reaches Edit -> Paste\'s own handler, on macOS only (2026-12-27)', () => {
  const handlers = { onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {} };
  const pasteItem = (platform: string) => (buildMenuTemplate(platform, handlers)
    .find((m) => m.label === 'Edit')!.submenu as MenuItemTemplate[]).find((i) => i.id === 'paste')!;

  it('on darwin is the very function the Paste item clicks', () => {
    const route = pasteChordRoute('darwin', handlers);
    expect(route).toBe(handlers.onPaste);
    expect(route).toBe(pasteItem('darwin').click);
  });

  it('elsewhere is nothing, since the Paste accelerator already is Ctrl+Shift+V there', () => {
    for (const platform of ['linux', 'win32']) {
      expect(pasteChordRoute(platform, handlers), platform).toBeUndefined();
      expect(pasteItem(platform).accelerator).toBe('Ctrl+Shift+V');
    }
  });
});
