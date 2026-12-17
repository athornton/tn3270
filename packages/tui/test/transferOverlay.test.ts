import { describe, it, expect } from 'vitest';
import { newTransferForm, cycleField, setFieldText } from '@tn3270/frontend';
import { transferLines, transferFits, TRANSFER_MIN } from '../src/transferOverlay.js';

describe('TRANSFER_MIN', () => {
  it('is at most 24x80, so it never refuses a terminal the session accepted', () => {
    // `tooSmall` (render.ts) already demands 24x80 before a session runs, and the
    // smallest 3270 screen IS 24x80. A minimum above that would be a refusal an
    // operator could provoke on a terminal the session itself was happy with.
    expect(TRANSFER_MIN.rows).toBeLessThanOrEqual(24);
    expect(TRANSFER_MIN.cols).toBeLessThanOrEqual(80);
  });

  it('is tall enough for every line the form can draw', () => {
    // Recomputed here rather than derived in the module, so the two can DISAGREE --
    // deriving it would make it correct by construction and unable to catch a change.
    //
    // A TSO SEND, NOT A RECEIVE. This used to cycle `direction` first, which was a send when the
    // form opened on receive; since the default became send (2026-10-22) that cycle turned it
    // INTO a receive, Recfm's cycle was then cleared, and the "most fields" case measured seven.
    let s = newTransferForm();
    expect(s.values.direction).toBe('send');   // send: the most fields
    s = cycleField(s, 'recfm', 1);          // reveals Lrecl and Blksize
    s = cycleField(s, 'mode', 1);           // ascii: reveals Cr and Remap characters
    const lines = transferLines(s, 'idle', undefined);
    // Title, all ELEVEN fields, a blank and the status line.
    expect(lines).toHaveLength(14);
    // Plus one cell of frame above and below, which `TRANSFER_MIN.rows` includes.
    expect(lines.length + 2).toBeLessThanOrEqual(TRANSFER_MIN.rows);
    for (const l of lines) expect(l.length + 2).toBeLessThanOrEqual(TRANSFER_MIN.cols);
  });
});

describe('transferFits', () => {
  it('accepts a terminal at the minimum and refuses one below it', () => {
    expect(transferFits({ rows: TRANSFER_MIN.rows, cols: TRANSFER_MIN.cols })).toBe(true);
    expect(transferFits({ rows: TRANSFER_MIN.rows - 1, cols: TRANSFER_MIN.cols })).toBe(false);
    expect(transferFits({ rows: TRANSFER_MIN.rows, cols: TRANSFER_MIN.cols - 1 })).toBe(false);
  });
});

describe('transferLines', () => {
  it('marks the selected field and no other', () => {
    const s = newTransferForm();
    const lines = transferLines(s, 'idle', undefined);
    expect(lines.filter((l) => l.startsWith('>'))).toHaveLength(1);
    expect(lines.find((l) => l.startsWith('>'))).toContain('Direction');
  });

  it('is OPAQUE: every line is the same width', () => {
    // The keypad overlay learned this the hard way -- a trimEnd() let host text through
    // into the chord column, inventing a chord for 22 keys that have none. Here the leak
    // would put host cells where a field value goes, which reads as a value the user did
    // not type.
    const s = newTransferForm();
    const lines = transferLines(s, 'idle', undefined);
    const widths = new Set(lines.map((l) => l.length));
    expect(widths.size).toBe(1);
  });

  it('stays opaque in EVERY phase and with an error, not just idle', () => {
    // NOT IN THE PLAN, and it is the case that matters: the status line is the ONLY
    // variable-length line, so if padding or truncation is wrong anywhere it is there --
    // and `idle` alone exercises one of its five branches.
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);
    s = cycleField(s, 'mode', 1);
    const states = [
      transferLines(s, 'idle', undefined),
      transferLines(s, 'running', '512 bytes'),
      transferLines(s, 'done', '4096 bytes transferred'),
      transferLines(s, 'failed', 'Transfer canceled by user'),
      transferLines({ ...s, error: 'x'.repeat(300) }, 'idle', undefined),
      transferLines({ ...s, error: 'short' }, 'idle', undefined),
    ];
    for (const lines of states) expect(new Set(lines.map((l) => l.length)).size).toBe(1);
  });

  it('omits an inapplicable field entirely rather than drawing it blank', () => {
    // A FRESH FORM IS SEND, BINARY since 2026-10-22, so Recfm is drawn and `Cr` is the one that
    // is not -- it needs ascii. `Lrecl` is the other, needing a Recfm first.
    const s = newTransferForm();
    const text = transferLines(s, 'idle', undefined).join('\n');
    expect(text).not.toContain('Cr');
    expect(text).not.toContain('Lrecl');
  });

  it('omits a field once it becomes INapplicable', () => {
    // Inverted with the default: the interesting transition is now the one that hides Recfm.
    // The rule is unchanged -- Recfm belongs to a send.
    let s = newTransferForm();
    expect(transferLines(s, 'idle', undefined).join('\n')).toContain('Recfm');
    s = cycleField(s, 'direction', 1);             // to receive
    expect(transferLines(s, 'idle', undefined).join('\n')).not.toContain('Recfm');
  });

  it('shows a text field value', () => {
    let s = newTransferForm();
    s = setFieldText(s, 'localFile', '/tmp/a.bin');
    expect(transferLines(s, 'idle', undefined).join('\n')).toContain('/tmp/a.bin');
  });

  it('shows the error when one is set, and the form stays drawn', () => {
    // A validation error keeps the form OPEN with the message shown, rather than closing
    // and discarding what was typed.
    const s = { ...newTransferForm(), error: 'Transfer(): missing LocalFile' };
    const text = transferLines(s, 'idle', undefined).join('\n');
    expect(text).toContain('missing LocalFile');
    expect(text).toContain('Direction');
  });

  it('shows progress while running', () => {
    const s = newTransferForm();
    const text = transferLines(s, 'running', '512 bytes').join('\n');
    expect(text).toContain('512 bytes');
  });

  it('shows the key help UNTRUNCATED, because it is the one line the user must read', () => {
    // NOT IN THE PLAN, WHICH SHIPPED A HELP STRING THAT DID NOT FIT: 59 characters
    // against a LINE_WIDTH of 54, so it rendered as `... Enter start  Esc >` and the key
    // that closes the form was the one cut off. The help text is a CONSTANT we choose,
    // unlike an error or a path, so it is the one status line that must fit rather than
    // truncate -- and the box must not widen to accommodate prose.
    //
    // ASSERTED ON THE LAST LINE, NOT ON THE JOINED TEXT. A first draft of this test
    // checked `not.toContain('>\n')` and PASSED against the plan's own oversized string,
    // because the status line is the LAST line and has no newline after it -- the
    // truncation marker it was looking for was the final character of the document.
    // Measured, not reasoned: the mutation put back the 59-character string and all 14
    // tests stayed green.
    const lines = transferLines(newTransferForm(), 'idle', undefined);
    const status = lines[lines.length - 1] ?? '';
    expect(status.trimEnd().endsWith('>')).toBe(false);
    expect(status).toMatch(/Tab/);
    expect(status).toMatch(/Enter/);
    // `Esc` alone is not enough: the oversized string was cut off mid-word AFTER `Esc`,
    // so the word that says what Esc does is what must be present.
    expect(status).toMatch(/Esc (close|cancel)/);
    // AND IT MUST NAME THE KEYS THAT CYCLE A FIELD. The help has to say all four
    // operations; `Tab`, `Enter` and `Esc` are checked above, and this is the fourth.
    expect(status).toMatch(/Left\/Right|arrows/);
  });

  it('spells the arrow keys as WORDS, because `<-` and `->` ligate', () => {
    // NOT COSMETIC, and the same class of defect as the truncation above -- it costs the
    // user the same information for a different reason. This line read `<-/-> change`, and
    // `<-`/`->` are among the most commonly ligated sequences in programming fonts (Fira
    // Code, JetBrains Mono, Cascadia, Iosevka all fuse them). When a font renders two
    // characters as one arrow glyph and the terminal still counts two cells -- or vice
    // versa -- everything after it on the line shifts, and what shifts out of view here is
    // how to submit and how to close the form.
    //
    // PINNED AS A PROPERTY, NOT AS A STRING. Asserting the exact help text would pass for
    // any rewording, including one that reintroduced an arrow; this forbids the character
    // pairs themselves, so the next person to shorten this line cannot reach for `->`
    // without a red test. The pairs listed are the ones that actually ligate in the fonts
    // above; a bare `-` or `<` is harmless and is not forbidden.
    const status = (() => {
      const lines = transferLines(newTransferForm(), 'idle', undefined);
      return lines[lines.length - 1] ?? '';
    })();
    for (const pair of ['->', '<-', '=>', '<=', '--', '==', '>=', '<>']) {
      expect(status, `help must not contain the ligature-prone pair ${pair}`)
        .not.toContain(pair);
    }
  });

  it('keeps ligature-prone pairs out of EVERY phase, not just the idle help', () => {
    // THE IDLE-ONLY VERSION OF THIS TEST MISSED A REAL ONE, which is why the sweep exists:
    // `transferring... ${bytes} (Esc cancels)` sat in the running phase through the commit
    // that fixed the arrows, because that test read only the idle line. Fira Code ligates
    // `..` and `...` as well as arrows, so the running status had exactly the defect the
    // neighboring test was written to prevent -- one phase away and therefore invisible to it.
    //
    // Swept over all four phases AND the error path, because each takes a different branch of
    // `statusLine` and the strings are unrelated. `--` is deliberately included: it is a
    // ligature in several fonts and it is also how this project writes an em dash in prose, so
    // it is the pair most likely to arrive by habit.
    const phases = ['idle', 'running', 'done', 'failed'] as const;
    for (const phase of phases) {
      const lines = transferLines(newTransferForm(), phase, '512 bytes');
      const status = lines[lines.length - 1] ?? '';
      for (const pair of ['->', '<-', '=>', '<=', '--', '==', '>=', '<>', '...', '..']) {
        expect(status, `the ${phase} status must not contain the ligature-prone pair ${pair}`)
          .not.toContain(pair);
      }
    }
    // The `progress` argument is host- or engine-supplied and may legitimately be absent, so
    // the undefined case takes a different path through the template literals.
    for (const phase of phases) {
      const lines = transferLines(newTransferForm(), phase, undefined);
      const status = lines[lines.length - 1] ?? '';
      for (const pair of ['...', '..', '->', '<-']) {
        expect(status, `the ${phase} status with no progress must not contain ${pair}`)
          .not.toContain(pair);
      }
    }
  });

  it('TRUNCATES a long value rather than widening the box', () => {
    // A 300-character path must not make the overlay wider than the terminal; the
    // alternative is a line that wraps and corrupts every row below it.
    let s = newTransferForm();
    s = setFieldText(s, 'localFile', '/x'.repeat(200));
    const lines = transferLines(s, 'idle', undefined);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(TRANSFER_MIN.cols);
  });

  it('TRUNCATES a long ERROR too, since the validator writes those and they are long', () => {
    // The real message for a repeated keyword runs past 54 characters, and a wrapped
    // status line would push the form's own rows off whatever window app.ts took.
    const s = { ...newTransferForm(), error: 'x'.repeat(300) };
    for (const l of transferLines(s, 'idle', undefined)) {
      expect(l.length).toBeLessThanOrEqual(TRANSFER_MIN.cols);
    }
  });
});

describe('the direction is drawn with both endpoints named', () => {
  it('draws the direction as more than a bare verb', () => {
    // THE DEFECT THIS CLOSES: the bare words cost the user their PROFILE EXEC A on 2026-10-07.
    // The text comes from `frontend`'s `directionLabel`, shared with both GUIs, so the three
    // front ends cannot drift into three wordings.
    const lines = transferLines(newTransferForm(), 'idle', undefined);
    const row = lines.find((l) => l.includes('Direction'));
    expect(row).toContain('send: local to host');
  });

  it('draws the receive direction the same way', () => {
    let s = newTransferForm();
    s = cycleField(s, 'direction', 1);          // from the send default
    const row = transferLines(s, 'idle', undefined).find((l) => l.includes('Direction'));
    expect(row).toContain('receive: host to local');
  });

  it('KEEPS THE WHOLE BOX INSIDE 24x80 with the longer direction text', () => {
    // NOT just the direction row: `TRANSFER_MIN.cols` derives from `LINE_WIDTH`, which derives
    // from `VALUE_WIDTH`. A direction label longer than the two 40-wide text fields would widen
    // EVERY row and could push the form past the 80-column floor `tooSmall` imposes on the
    // session -- which would make the form refuse a terminal the session itself accepted.
    expect(TRANSFER_MIN.cols).toBeLessThanOrEqual(80);
    expect(TRANSFER_MIN.rows).toBeLessThanOrEqual(24);
    for (const phase of ['idle', 'running', 'done', 'failed'] as const) {
      for (const line of transferLines(newTransferForm(), phase, undefined)) {
        expect(line.length).toBeLessThanOrEqual(80);
      }
    }
  });

  it('draws every line the SAME width, which the label must not break', () => {
    // The invariant this module's own header calls non-cosmetic: a short line lets the host
    // screen show through beside it. A longer value must pad, not ragged-edge.
    const lines = transferLines(newTransferForm(), 'idle', undefined);
    const widths = new Set(lines.map((l) => l.length));
    expect(widths.size, `ragged lines: ${[...widths].join(',')}`).toBe(1);
  });
});

describe('the Remap characters toggle', () => {
  const ascii = () => cycleField(newTransferForm(), 'mode', 1);   // binary -> ascii

  it('is drawn yes when on, which is its default', () => {
    const lines = transferLines(ascii(), 'idle', undefined);
    expect(lines.some((l) => /^  Remap characters  yes +$/.test(l))).toBe(true);
  });

  it('is drawn no after a cycle', () => {
    const lines = transferLines(cycleField(ascii(), 'remap', 1), 'idle', undefined);
    expect(lines.some((l) => /^  Remap characters  no +$/.test(l))).toBe(true);
  });

  it('is not drawn in binary mode', () => {
    const lines = transferLines(newTransferForm(), 'idle', undefined);
    expect(lines.some((l) => l.includes('Remap'))).toBe(false);
  });

  it('keeps every line the same width, inside 24x80, with every ascii-send field shown', () => {
    let s = cycleField(ascii(), 'recfm', 1);
    s = cycleField(s, 'remap', 1);
    const lines = transferLines(s, 'idle', undefined);
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[0]!.length + 2).toBeLessThanOrEqual(80);
    expect(lines.length + 2).toBeLessThanOrEqual(24);
  });
});
