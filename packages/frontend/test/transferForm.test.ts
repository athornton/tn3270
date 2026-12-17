import { describe, it, expect } from 'vitest';
import {
  TRANSFER_FIELDS, newTransferForm, cycleField, setFieldText, applicable, formKeywords,
  directionLabel, defaultLocalName, FALLBACK_LOCAL_NAME,
  type TransferFormState,
} from '../src/transferForm.js';
import { parseTransferKeywords, transferCommand } from '../src/transfer.js';

describe('TRANSFER_FIELDS', () => {
  it('gives every field a label no wider than the widest, so a column can be computed', () => {
    for (const f of TRANSFER_FIELDS) expect(f.label.length).toBeGreaterThan(0);
  });
});

describe('newTransferForm', () => {
  it('starts at SEND, tso, binary, replace, with Cr and Recfm UNSET', () => {
    // `send` RATHER THAN `receive`, changed 2026-10-22 and this test renamed with it: until VM
    // has a TCP/IP stack this client is mostly used to get software ONTO these systems, so upload
    // is the common case. `newTransferForm`'s docstring carries the full reasoning.
    //
    // NOTE WHAT THIS DOES *NOT* SAY. `parseTransferKeywords` still defaults to `receive`, which
    // is x3270's own default and serves SCRIPTS -- see the test pinning that asymmetry in
    // `transfer.test.ts`. The two defaults disagree on purpose.
    const s = newTransferForm();
    expect(s.values.direction).toBe('send');
    expect(s.values.host).toBe('tso');
    expect(s.values.mode).toBe('binary');
    // `replace`, NOT `keep`, since 2026-11-13: the form opens on a send, and a send never did
    // anything with `keep` -- only `append` reaches the host, and IND$FILE replaced the file.
    expect(s.values.exist).toBe('replace');
    // UNSET is a distinct intention from any value: it emits no keyword at all and
    // lets the host choose, which is the CLI behavior that works on both hosts.
    expect(s.values.cr).toBe('');
    expect(s.values.recfm).toBe('');
    expect(s.values.localFile).toBe('');
    expect(s.values.hostFile).toBe('');
    expect(s.values.lrecl).toBe('');
    expect(s.values.blksize).toBe('');
  });

  it('starts with the first field selected and no error', () => {
    const s = newTransferForm();
    expect(s.selected).toBe(0);
    expect(s.error).toBeUndefined();
  });
});

describe('cycleField', () => {
  it('cycles direction both ways and WRAPS', () => {
    // STARTS AT `send` NOW (the form's default), so the first step wraps to `receive`. The
    // table order is still ['receive', 'send'] -- only the starting point moved.
    let s = newTransferForm();
    expect(s.values.direction).toBe('send');
    s = cycleField(s, 'direction', 1);
    expect(s.values.direction).toBe('receive');   // wrapped forwards
    s = cycleField(s, 'direction', 1);
    expect(s.values.direction).toBe('send');
    s = cycleField(s, 'direction', -1);
    expect(s.values.direction).toBe('receive');   // wraps backwards too
  });

  it('cycles Recfm through THREE states, unset included', () => {
    // Not an F/V toggle: unset emits no RECFM and lets the host choose, which is a
    // different wire command from RECFM V. Starting at unset preserves "I did not ask
    // for record attributes" as an intention.
    // NO DIRECTION CYCLE NEEDED: the form now OPENS on send, which is what makes Recfm
    // applicable. Cycling here would move to `receive` and clear it.
    let s = newTransferForm();
    const seen: string[] = [s.values.recfm];
    for (let i = 0; i < 3; i++) { s = cycleField(s, 'recfm', 1); seen.push(s.values.recfm); }
    expect(seen).toEqual(['', 'fixed', 'variable', 'undefined']);
    s = cycleField(s, 'recfm', 1);
    expect(s.values.recfm).toBe('');            // wrapped back to unset
  });

  it("omits Recfm's U when Host is vm, because CMS has only fixed and variable", () => {
    // Opens on send already, so only Host is cycled.
    let s = newTransferForm();
    s = cycleField(s, 'host', 1);
    expect(s.values.host).toBe('vm');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { s = cycleField(s, 'recfm', 1); seen.push(s.values.recfm); }
    expect(seen).toEqual(['fixed', 'variable', '']);   // no 'undefined'
  });

  it('is a no-op on a text field', () => {
    const s = newTransferForm();
    expect(cycleField(s, 'localFile', 1).values.localFile).toBe('');
  });
});

describe('setFieldText', () => {
  it('appends to a text field', () => {
    let s = newTransferForm();
    s = setFieldText(s, 'localFile', 'a.bin');
    expect(s.values.localFile).toBe('a.bin');
  });

  it('is a no-op on a cycle field', () => {
    // Typing into a cycle field must not invent a value the validator has never seen:
    // the form collects strings but it does not get to make them up.
    const s = newTransferForm();
    expect(setFieldText(s, 'direction', 'sideways').values.direction).toBe('send');
  });

  it('accepts only digits in a numeric field', () => {
    let s = newTransferForm();
    s = setFieldText(s, 'lrecl', '80');
    expect(s.values.lrecl).toBe('80');
    s = setFieldText(s, 'lrecl', '80x');
    expect(s.values.lrecl).toBe('80');   // the x is refused, not appended
  });

  it('allows Lrecl up to five digits, because TSO datasets reach 32760', () => {
    // 5 wide, not 3: positiveInt has no upper bound and a narrow field would
    // silently prevent valid transfers.
    let s = newTransferForm();
    s = setFieldText(s, 'lrecl', '32760');
    expect(s.values.lrecl).toBe('32760');
  });
});

describe('applicable', () => {
  const v = (over: Partial<TransferFormState['values']> = {}) =>
    ({ ...newTransferForm().values, ...over });

  it('hides Recfm on a receive, because the dataset already exists', () => {
    expect(applicable('recfm', v({ direction: 'receive' }))).toBe(false);
    expect(applicable('recfm', v({ direction: 'send' }))).toBe(true);
  });

  it('disables Lrecl while Recfm is unset, because it would emit nothing', () => {
    expect(applicable('lrecl', v({ direction: 'send', recfm: '' }))).toBe(false);
    expect(applicable('lrecl', v({ direction: 'send', recfm: 'fixed' }))).toBe(true);
  });

  it('KEEPS Lrecl for Recfm=V, because TSO honors it as the MAXIMUM record length', () => {
    // MEASURED LIVE ON BOTH HOSTS 2026-09-22, and they disagree. TSO: `RECFM V LRECL 80`
    // stored VB 80 against VB 255 without it. VM/CMS: both V cases stored V 80, so CMS
    // ignores it -- but disabling the field would make a real TSO attribute unexpressible
    // to satisfy a VM quirk. x3270 agrees: both its branches gate LRECL on
    // `recfm != DEFAULT_RECFM` only, with no V check (ft.c:721-726, ft.c:763-766).
    expect(applicable('lrecl', v({ direction: 'send', recfm: 'variable' }))).toBe(true);
  });

  it('hides Blksize on VM, because CMS files have no block size', () => {
    expect(applicable('blksize', v({ direction: 'send', recfm: 'fixed', host: 'vm' }))).toBe(false);
    expect(applicable('blksize', v({ direction: 'send', recfm: 'fixed', host: 'tso' }))).toBe(true);
  });

  it('hides Cr unless the mode is ascii', () => {
    expect(applicable('cr', v({ mode: 'binary' }))).toBe(false);
    expect(applicable('cr', v({ mode: 'ascii' }))).toBe(true);
  });
});

describe('clearing on transition', () => {
  it('CLEARS Lrecl when Recfm returns to unset, rather than retaining it invisibly', () => {
    // A hidden value that breaks a later submit is the worse failure: the user cannot see
    // the field and gets an error naming a keyword they never typed.
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);         // send
    s = cycleField(s, 'recfm', 1);             // fixed
    s = setFieldText(s, 'lrecl', '80');
    expect(s.values.lrecl).toBe('80');
    s = cycleField(s, 'recfm', -1);            // back to unset
    expect(s.values.lrecl).toBe('');
  });

  it('CLEARS Blksize when Host flips to vm', () => {
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);
    s = cycleField(s, 'recfm', 1);
    s = setFieldText(s, 'blksize', '6160');
    s = cycleField(s, 'host', 1);              // vm
    expect(s.values.blksize).toBe('');
  });

  it('REPAIRS Recfm=U when Host flips to vm, since CMS cannot express it', () => {
    // `applicable` does not catch this -- U stays legal for a send -- so it is a separate
    // repair. Without it the form would submit `Recfm=undefined` to the VM dialect.
    // Opens on send, so Recfm is already applicable and no direction cycle is wanted.
    let s = newTransferForm();
    s = cycleField(s, 'recfm', 3);             // undefined
    expect(s.values.recfm).toBe('undefined');
    s = cycleField(s, 'host', 1);
    expect(s.values.recfm).toBe('');
  });

  it('CLEARS Cr when the mode returns to binary', () => {
    let s = newTransferForm();
    s = cycleField(s, 'mode', 1);              // ascii
    s = cycleField(s, 'cr', 1);                // auto
    expect(s.values.cr).toBe('auto');
    s = cycleField(s, 'mode', 1);              // binary
    expect(s.values.cr).toBe('');
  });

  it('CASCADES: flipping to receive clears Recfm AND the Lrecl that depended on it', () => {
    // NOT IN THE PLAN. This case passes even single-pass, and MEASURED WHY, because the
    // reason is luck rather than design: `recfm` sits at tab index 7 and `lrecl` at 8,
    // so one pass clears `recfm` from the copy it is iterating BEFORE it tests `lrecl`.
    // Reorder the table and it breaks. The next test is the one that fails outright.
    // Left unfixed either way, a receive could submit `Lrecl=80` and meet the
    // validator's "applies to Direction=send only".
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);         // send
    s = cycleField(s, 'recfm', 1);             // fixed
    s = setFieldText(s, 'lrecl', '80');
    s = setFieldText(s, 'blksize', '6160');
    s = cycleField(s, 'direction', 1);         // back to receive
    expect(s.values.recfm).toBe('');
    expect(s.values.lrecl).toBe('');
    expect(s.values.blksize).toBe('');
    // And the whole point: what is left must be something the validator accepts.
    expect(() => parseTransferKeywords([...formKeywords(s), 'LocalFile=/tmp/a', 'HostFile=A'])).not.toThrow();
  });

  it('CASCADES the VM repair too: Recfm=U on VM clears the Lrecl it licensed', () => {
    // The `recfm = ''` repair is not `applicable`'s doing, so it must also be able to
    // cascade -- which it can only do if it runs inside the fixed-point loop.
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);
    s = cycleField(s, 'recfm', 3);             // undefined
    s = setFieldText(s, 'lrecl', '80');
    expect(s.values.lrecl).toBe('80');
    s = cycleField(s, 'host', 1);              // vm: U is unexpressible
    expect(s.values.recfm).toBe('');
    expect(s.values.lrecl).toBe('');
  });
});

/**
 * `Exist` per direction (spec 2026-11-13). A send offers Replace or Append, because only `append`
 * reaches the host (`transfer.ts`'s APPEND) and `keep` behaved as `replace`. A receive keeps all
 * three, because the GUI's and TUI's `keep` really refuses to overwrite a local file.
 */
describe('Exist per direction', () => {
  /** Every value `exist` visits when cycled forwards from `s`, starting with the current one. */
  const visits = (s: TransferFormState): string[] => {
    const seen: string[] = [];
    let probe = s;
    for (let i = 0; i < 6; i++) {
      if (seen.includes(probe.values.exist)) break;
      seen.push(probe.values.exist);
      probe = cycleField(probe, 'exist', 1);
    }
    return seen;
  };

  it('a send cycles through exactly replace and append', () => {
    const s = newTransferForm();
    expect(s.values.direction).toBe('send');
    expect(visits(s)).toEqual(['replace', 'append']);
    // Backwards too, and it wraps.
    expect(cycleField(s, 'exist', -1).values.exist).toBe('append');
    expect(cycleField(cycleField(s, 'exist', -1), 'exist', -1).values.exist).toBe('replace');
  });

  it('a receive cycles through keep, replace and append', () => {
    let s = cycleField(newTransferForm(), 'direction', 1);
    expect(s.values.direction).toBe('receive');
    // A receive's own default is `keep`; reach it the way an operator would.
    while (s.values.exist !== 'keep') s = cycleField(s, 'exist', 1);
    expect(visits(s)).toEqual(['keep', 'replace', 'append']);
  });

  // EVERY DIRECTION CHANGE RESETS `exist` TO THE NEW DIRECTION'S DEFAULT (amended 2026-11-13).
  // Carrying `replace` across made a fresh form's receive overwrite a local file that `keep`
  // would have refused, so nothing is carried, not even `append`.
  const toReceive = (s: TransferFormState): TransferFormState => {
    expect(s.values.direction).toBe('send');
    return cycleField(s, 'direction', 1);
  };
  const receiveWith = (exist: string): TransferFormState => {
    let s = cycleField(newTransferForm(), 'direction', 1);
    while (s.values.exist !== exist) s = cycleField(s, 'exist', 1);
    return s;
  };

  it('send with replace, switched to receive, becomes keep', () => {
    const s = toReceive(newTransferForm());
    expect(s.values.direction).toBe('receive');
    expect(s.values.exist).toBe('keep');
  });

  it('send with append, switched to receive, becomes keep', () => {
    const send = cycleField(newTransferForm(), 'exist', 1);
    expect(send.values.exist).toBe('append');
    const s = toReceive(send);
    expect(s.values.direction).toBe('receive');
    expect(s.values.exist).toBe('keep');
  });

  it('receive with keep, switched to send, becomes replace', () => {
    const s = cycleField(receiveWith('keep'), 'direction', 1);
    expect(s.values.direction).toBe('send');
    expect(s.values.exist).toBe('replace');
  });

  it('receive with append, switched to send, becomes replace', () => {
    const s = cycleField(receiveWith('append'), 'direction', 1);
    expect(s.values.direction).toBe('send');
    expect(s.values.exist).toBe('replace');
  });

  it('receive with replace, switched to send, becomes replace', () => {
    const s = cycleField(receiveWith('replace'), 'direction', 1);
    expect(s.values.direction).toBe('send');
    expect(s.values.exist).toBe('replace');
  });

  it('a move that leaves the direction alone leaves exist alone', () => {
    // The reset is for a direction CHANGE, not for any cycle: an operator's `append` must survive
    // a change of host or mode.
    let s = cycleField(newTransferForm(), 'exist', 1);          // append, on a send
    s = cycleField(s, 'host', 1);
    s = cycleField(s, 'mode', 1);
    expect(s.values.exist).toBe('append');
    s = cycleField(receiveWith('append'), 'host', 1);
    expect(s.values.exist).toBe('append');
  });

  it('no reachable send ever emits Exist=keep', () => {
    // DRIVEN, NOT CONSTRUCTED: a breadth-first walk over every state reachable from a new form
    // by cycling any cycle field either way, plus the text fields typed. A hand-built state could
    // hold `keep` on a send, but no operator could reach it.
    const key = (s: TransferFormState): string => JSON.stringify(s.values);
    const start = setFieldText(setFieldText(newTransferForm(), 'localFile', '/tmp/a'), 'hostFile', 'A');
    const seen = new Map<string, TransferFormState>([[key(start), start]]);
    const queue = [start];
    while (queue.length > 0) {
      const s = queue.shift() as TransferFormState;
      const next = [setFieldText(s, 'lrecl', '80'), setFieldText(s, 'blksize', '6160')];
      for (const f of TRANSFER_FIELDS) {
        if (f.kind !== 'cycle') continue;
        next.push(cycleField(s, f.id, 1), cycleField(s, f.id, -1));
      }
      for (const n of next) {
        if (seen.has(key(n))) continue;
        seen.set(key(n), n);
        queue.push(n);
      }
    }
    const sends = [...seen.values()].filter((s) => s.values.direction === 'send');
    // A walk that never reached a send, or reached only a handful, would prove nothing.
    expect(sends.length).toBeGreaterThan(50);
    expect([...seen.values()].some((s) => s.values.direction === 'receive' && s.values.exist === 'keep')).toBe(true);
    for (const s of sends) {
      expect(formKeywords(s)).not.toContain('Exist=keep');
      expect(formKeywords(s).some((k) => k.startsWith('Exist='))).toBe(true);
    }
  });
});

describe('formKeywords', () => {
  it('emits nothing for an unset optional field, so the host chooses', () => {
    const s = newTransferForm();
    const kw = formKeywords(s);
    expect(kw.join(' ')).not.toMatch(/Recfm|Lrecl|Blksize|Cr=/);
  });

  it('produces keywords the validator accepts', () => {
    // The CENTRAL RULE in one assertion: whatever this form emits, the one authority on
    // what is legal must accept. If these ever disagree the validator wins.
    let s = newTransferForm();
    s = setFieldText(s, 'localFile', '/tmp/a.bin');
    s = setFieldText(s, 'hostFile', 'A.BIN');
    expect(() => parseTransferKeywords(formKeywords(s))).not.toThrow();
  });

  it('produces a valid send with record attributes', () => {
    // Opens on send already -- the direction this case is about -- so nothing is cycled to
    // reach it. THAT IS THE POINT OF THIS TEST NOW: the keywords must carry `Direction=send`,
    // the STORED value, and never `directionLabel`'s display text.
    let s = newTransferForm();
    s = setFieldText(s, 'localFile', '/tmp/a.bin');
    s = setFieldText(s, 'hostFile', 'A.BIN');
    s = cycleField(s, 'recfm', 1);
    s = setFieldText(s, 'lrecl', '80');
    const { request, command } = transferCommand(formKeywords(s));
    expect(request.direction).toBe('send');
    expect(request.recfm).toBe('fixed');
    expect(request.lrecl).toBe(80);
    expect(command).toContain('IND$FILE PUT');
    // THE LABEL MUST NOT REACH THE WIRE. This is the assertion that distinguishes a display
    // mapping from a value change: `Direction=send: local to host` would be refused by our own
    // validator, and `IND$FILE` would never see it.
    expect(formKeywords(s)).toContain('Direction=send');
    expect(formKeywords(s).join(' ')).not.toContain('local to host');
  });
});

describe('directionLabel', () => {
  it('names both endpoints, so a direction cannot be read as a bare verb', () => {
    expect(directionLabel('send')).toBe('send: local to host');
    expect(directionLabel('receive')).toBe('receive: host to local');
  });

  it('returns any other value UNCHANGED, so a new direction cannot vanish from a menu', () => {
    // Every renderer maps the values it offers through this. A `switch` with no default arm
    // would return undefined and draw a BLANK menu entry rather than failing loudly.
    expect(directionLabel('')).toBe('');
    expect(directionLabel('sideways')).toBe('sideways');
  });

  it('SAYS LOCAL, NOT BROWSER: the TUI and the Electron GUI have no browser', () => {
    // `local` is true in all three front ends and matches the `Local file` field label directly
    // above it. Pinned because the first phrasing proposed was "this browser", which is right
    // for the web gateway and WRONG for the other two, where local is this machine's filesystem.
    expect(directionLabel('send')).not.toContain('browser');
    expect(directionLabel('receive')).not.toContain('browser');
  });

  it('USES NO LIGATING PUNCTUATION AND NO NON-ASCII, because the TUI draws ASCII only', () => {
    // Fira Code and friends ligate `->`, `<-` and `...`; `tui/src/app.ts` accepts printable
    // ASCII only, so a real arrow would force per-front-end text and defeat the shared mapping.
    for (const v of ['send', 'receive']) {
      const text = directionLabel(v);
      expect(text).not.toContain('->');
      expect(text).not.toContain('<-');
      expect(text).not.toContain('...');
      expect(text).toMatch(/^[\x20-\x7e]*$/);
    }
  });

  it('FITS the TUI value column, which is what stops the box growing past 80 columns', () => {
    // `VALUE_WIDTH` there is 40, set by the two 40-wide text fields. Asserted here as well as in
    // the TUI's own suite so a future rewording is caught in the module that OWNS the text.
    expect(directionLabel('receive').length).toBeLessThanOrEqual(40);
    expect(directionLabel('send').length).toBeLessThanOrEqual(40);
  });
});

describe('defaultLocalName', () => {
  // The web receive spec's table (2026-11-12), plus lowercase input, extra blanks, quotes that
  // are not balanced, and blank-only input.
  it.each([
    ['vm', 'NAP H A2', 'nap.h'],
    ['vm', 'PROFILE EXEC', 'profile.exec'],
    ['vm', 'NAP', 'nap'],
    ['vm', '  nap   h   a2  ', 'nap.h'],
    ['vm', 'Nap H', 'nap.h'],
    ['tso', "'SYS1.PROCLIB(ASMHC)'", 'sys1.proclib(asmhc)'],
    ['tso', "'HERC01.NAP.H'", 'herc01.nap.h'],
    ['tso', 'NAP.H', 'nap.h'],
    ['tso', "'HERC01.LOG(0)'", 'herc01.log(0)'],
    ['tso', "'NAP.H", "'nap.h"],
    ['tso', "  'HERC01.X'  ", 'herc01.x'],
    ['vm', '', 'download.bin'],
    ['tso', '   ', 'download.bin'],
    ['tso', "''", 'download.bin'],
  ])('%s %j -> %j', (host, input, want) => {
    expect(defaultLocalName(input, host)).toBe(want);
  });

  it('falls back to the name the web gateway already used', () => {
    expect(FALLBACK_LOCAL_NAME).toBe('download.bin');
  });
});

describe('the remap toggle', () => {
  // Cycling `mode` by +1 from the fresh form's `binary` gives `ascii` (values ['binary','ascii']).
  const ascii = (): TransferFormState => cycleField(newTransferForm(), 'mode', 1);
  it('sits after Cr in tab order', () => {
    expect(TRANSFER_FIELDS.map((f) => f.id)).toEqual([
      'direction', 'host', 'localFile', 'hostFile', 'mode',
      'exist', 'cr', 'remap', 'recfm', 'lrecl', 'blksize',
    ]);
    expect(TRANSFER_FIELDS.find((f) => f.id === 'remap')).toMatchObject({
      kind: 'toggle', label: 'Remap characters', values: ['', 'no'],
    });
  });
  it('is applicable only in ascii mode', () => {
    expect(ascii().values.mode).toBe('ascii');
    expect(applicable('remap', newTransferForm().values)).toBe(false);
    expect(applicable('remap', ascii().values)).toBe(true);
  });
  it('is on by default and emits no keyword when on', () => {
    expect(newTransferForm().values.remap).toBe('');
    expect(ascii().values.remap).toBe('');
    expect(formKeywords(ascii())).not.toContainEqual(expect.stringMatching(/^Remap=/));
  });
  it('emits Remap=no when toggled off, and cycles back on', () => {
    const off = cycleField(ascii(), 'remap', 1);
    expect(off.values.remap).toBe('no');
    expect(formKeywords(off)).toContain('Remap=no');
    expect(cycleField(off, 'remap', 1).values.remap).toBe('');
    expect(cycleField(ascii(), 'remap', -1).values.remap).toBe('no');
  });
  it('turns back on when Mode leaves ascii and returns, as x3270 resets it', () => {
    const off = cycleField(ascii(), 'remap', 1);
    const binary = cycleField(off, 'mode', 1);
    expect(binary.values.mode).toBe('binary');
    expect(binary.values.remap).toBe('');
    expect(formKeywords(binary)).not.toContainEqual(expect.stringMatching(/^Remap=/));
    const back = cycleField(binary, 'mode', 1);
    expect(back.values.mode).toBe('ascii');
    expect(back.values.remap).toBe('');
  });
  it('ignores typed text', () => {
    expect(setFieldText(ascii(), 'remap', 'no')).toEqual(ascii());
  });
  it("the form's keywords parse, both ways", () => {
    // A form needs both file names before its keywords are a valid request.
    const named = (st: TransferFormState): TransferFormState =>
      setFieldText(setFieldText(st, 'localFile', '/l'), 'hostFile', 'A B A');
    expect(parseTransferKeywords(formKeywords(named(ascii()))).remap).toBe(true);
    expect(parseTransferKeywords(formKeywords(named(cycleField(ascii(), 'remap', 1)))).remap).toBe(false);
  });
});
