import { describe, it, expect } from 'vitest';
import type { FontName } from '@tn3270/canvas';
import { atlasCells, fontLadder, stepFrom, viewStep, type Cell, type Drawn, type Step } from '../src/fontLadder.js';

// THE SEVEN CELLS, typed in from each BDF's FONTBOUNDINGBOX (suite3270-4.5 x3270/*.bdf), NOT read
// from the atlases: the ladder is tested against the fonts, not against our own bake.
//   3270 9x14, 3270gt8 5x8, 3270-12 7x12, 3270gt16 9x16, 3270-20 10x20, 3270gt24 14x24, 3270gt32 18x32
const CELLS: Readonly<Record<FontName, Cell>> = {
  '3270': { width: 9, height: 14 },
  '3270gt8': { width: 5, height: 8 },
  '3270-12': { width: 7, height: 12 },
  '3270gt16': { width: 9, height: 16 },
  '3270-20': { width: 10, height: 20 },
  '3270gt24': { width: 14, height: 24 },
  '3270gt32': { width: 18, height: 32 },
};

// Model 2 plus the OIA row: 80 columns, 24 + 1 = 25 rows, as drawList's height counts them.
const GRID = { cols: 80, rows: 25 };

/** `font@scale`, so a whole ladder reads as one line in a failure diff. */
const names = (ladder: readonly Step[]): string[] => ladder.map((s) => `${s.font}@${s.scale}`);

describe('fontLadder', () => {
  // 1920x1080. A step fits when 80*w*s <= 1920 (w*s <= 24) and 25*h*s <= 1080 (h*s <= 43.2).
  //   3270gt8  5x8:   s=4 20x32 -> 1600x800 fits;  s=5 25x40 -> 2000 > 1920 no.      -> 1..4
  //   3270-12  7x12:  s=3 21x36 -> 1680x900 fits;  s=4 28x48 -> 2240 > 1920 no.      -> 1..3
  //   3270     9x14:  s=2 18x28 -> 1440x700 fits;  s=3 27x42 -> 2160 > 1920 no.      -> 1..2
  //   3270gt16 9x16:  s=2 18x32 -> 1440x800 fits;  s=3 27x48 -> 2160 > 1920 no.      -> 1..2
  //   3270-20  10x20: s=2 20x40 -> 1600x1000 fits; s=3 30x60 -> 2400 > 1920 no.      -> 1..2
  //   3270gt24 14x24: s=1 14x24 -> 1120x600 fits;  s=2 28x48 -> 2240 > 1920 no.      -> 1
  //   3270gt32 18x32: s=1 18x32 -> 1440x800 fits;  s=2 36x64 -> 2880 > 1920 no.      -> 1
  // That is 4+3+2+2+2+1+1 = 15 pairs. Two collide: 14x24 (3270-12@2, 3270gt24@1) and 18x32
  // (3270gt16@2, 3270gt32@1); each keeps the lower scale, leaving 13 steps. By height, then width:
  //   h8 5x8 | h12 7x12 | h14 9x14 | h16 9x16, 10x16 | h20 10x20 | h24 14x24, 15x24 | h28 18x28 |
  //   h32 18x32, 20x32 | h36 21x36 | h40 20x40
  const LADDER_1920 = [
    '3270gt8@1', // 5x8
    '3270-12@1', // 7x12
    '3270@1', // 9x14
    '3270gt16@1', // 9x16
    '3270gt8@2', // 10x16
    '3270-20@1', // 10x20
    '3270gt24@1', // 14x24 (beats 3270-12@2)
    '3270gt8@3', // 15x24
    '3270@2', // 18x28
    '3270gt32@1', // 18x32 (beats 3270gt16@2)
    '3270gt8@4', // 20x32
    '3270-12@3', // 21x36
    '3270-20@2', // 20x40
  ];

  it('lists every fitting (font, scale) on a 1920x1080 work area, in cell order', () => {
    expect(names(fontLadder(CELLS, GRID, { width: 1920, height: 1080 }))).toEqual(LADDER_1920);
  });

  it('orders by height first: 21x36 before 20x40 although it is wider', () => {
    // A width-first order would put 20x40 (3270-20@2) before 21x36 (3270-12@3). The full-ladder
    // test above pins this too; this one names the rule a failure broke.
    const ladder = names(fontLadder(CELLS, GRID, { width: 1920, height: 1080 }));
    expect(ladder.indexOf('3270-12@3')).toBe(11);
    expect(ladder.indexOf('3270-20@2')).toBe(12);
  });

  it('orders by height, not by area: 35x56 and 36x56 before 30x60 on a 3840x2160 display', () => {
    // 3840x2160: w*s <= 48, h*s <= 86.4. The steps of height 56 to 60, each checked by hand:
    //   3270gt8@7 35x56 -> 2800x1400;  3270@4 36x56 -> 2880x1400;
    //   3270-20@3 30x60 -> 2400x1500;  3270-12@5 35x60 -> 2800x1500.  All fit.
    // Heights in 56..60: 8*7 = 56, 14*4 = 56, 20*3 = 60, 12*5 = 60; 16k, 24k and 32k skip the
    // range (48/64, 48/72, 32/64). Areas are 1960, 2016, 1800, 2100: an area order would put
    // 30x60 first, and so would a width-first one.
    const ladder = names(fontLadder(CELLS, GRID, { width: 3840, height: 2160 }));
    const i = ladder.indexOf('3270gt8@7');
    expect(i).toBeGreaterThan(-1);
    expect(ladder.slice(i, i + 4)).toEqual(['3270gt8@7', '3270@4', '3270-20@3', '3270-12@5']);
  });

  it('keeps the LOWER scale at each of the six exact collisions', () => {
    // 4320x2400 is exactly 3270gt16@6 / 3270gt32@3 (80*54 = 4320, 25*96 = 2400), so all six fit:
    //   14x24 = 3270-12@2 = 3270gt24@1    28x48 = 3270-12@4 = 3270gt24@2    42x72 = 3270-12@6 = 3270gt24@3
    //   18x32 = 3270gt16@2 = 3270gt32@1   36x64 = 3270gt16@4 = 3270gt32@2   54x96 = 3270gt16@6 = 3270gt32@3
    // (3270-12@6 is 42x72 -> 3360x1800, inside.) FONT_NAMES puts 3270-12 before 3270gt24 and
    // 3270gt16 before 3270gt32, so keeping the FIRST found would keep the higher scale.
    const ladder = names(fontLadder(CELLS, GRID, { width: 4320, height: 2400 }));
    for (const kept of ['3270gt24@1', '3270gt24@2', '3270gt24@3', '3270gt32@1', '3270gt32@2', '3270gt32@3']) {
      expect(ladder).toContain(kept);
    }
    for (const lost of ['3270-12@2', '3270-12@4', '3270-12@6', '3270gt16@2', '3270gt16@4', '3270gt16@6']) {
      expect(ladder).not.toContain(lost);
    }
    // Non-colliding multiples of the losing fonts stay: 3270-12@3 21x36, 3270gt16@3 27x48.
    expect(ladder).toContain('3270-12@3');
    expect(ladder).toContain('3270gt16@3');
  });

  it('includes a step whose screen exactly fills the area, and excludes it one pixel short', () => {
    // 1440x700 is exactly 3270@2 (80*18 = 1440, 25*28 = 700). w*s <= 18, h*s <= 28:
    //   3270gt8 s<=3 (15x24; s=4 20 > 18), 3270-12 s<=2 (14x24 collides, 3270gt24@1 keeps it),
    //   3270 s<=2, 3270gt16 s=1 (s=2 32 > 28), 3270-20 s=1, 3270gt24 s=1, 3270gt32 none (32 > 28).
    const exact = [
      '3270gt8@1', '3270-12@1', '3270@1', '3270gt16@1', '3270gt8@2',
      '3270-20@1', '3270gt24@1', '3270gt8@3', '3270@2',
    ];
    expect(names(fontLadder(CELLS, GRID, { width: 1440, height: 700 }))).toEqual(exact);
    // One pixel short in either direction drops exactly 3270@2: 1439 < 1440, and 699 < 700
    // (with 24 rows, forgetting the OIA, 24*28 = 672 <= 699 would wrongly keep it).
    expect(names(fontLadder(CELLS, GRID, { width: 1439, height: 700 }))).toEqual(exact.slice(0, -1));
    expect(names(fontLadder(CELLS, GRID, { width: 1440, height: 699 }))).toEqual(exact.slice(0, -1));
  });

  it('is empty when even 3270gt8 at 1x does not fit, and has one step when it just does', () => {
    // 3270gt8@1 is 80*5 x 25*8 = 400x200, the smallest screen of all seven fonts.
    expect(fontLadder(CELLS, GRID, { width: 399, height: 199 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 399, height: 200 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 400, height: 199 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 400, height: 200 })).toEqual([{ font: '3270gt8', scale: 1 }]);
  });

  it('lists the 1280x1024 Xvfb screen the harnesses use, without 3270gt32', () => {
    // 1280x1024: w*s <= 16, h*s <= 40.96.
    //   3270gt8 s<=3 (15x24 -> 1200x600; s=4 20 > 16), 3270-12 s<=2 (14x24 -> 1120x600, collides),
    //   3270 s=1 (s=2 18 > 16), 3270gt16 s=1, 3270-20 s=1 (s=2 20 > 16), 3270gt24 s=1 (1120x600),
    //   3270gt32 none (1440 > 1280).
    // So from 3270@1, Bigger is 3270gt16@1: a font switch at the very first step.
    expect(names(fontLadder(CELLS, GRID, { width: 1280, height: 1024 }))).toEqual([
      '3270gt8@1', '3270-12@1', '3270@1', '3270gt16@1', '3270gt8@2', '3270-20@1', '3270gt24@1', '3270gt8@3',
    ]);
  });
});

describe('stepFrom', () => {
  const ladder = fontLadder(CELLS, GRID, { width: 1920, height: 1080 }); // LADDER_1920 above
  const step = (font: FontName, scale: number): Step => ({ font, scale });

  it('is undefined past either end', () => {
    expect(stepFrom(ladder, CELLS, step('3270gt8', 1), -1)).toBeUndefined();
    expect(stepFrom(ladder, CELLS, step('3270-20', 2), 1)).toBeUndefined();
    expect(stepFrom([], CELLS, step('3270', 1), 1)).toBeUndefined();
    expect(stepFrom([], CELLS, step('3270', 1), -1)).toBeUndefined();
  });

  it('moves one step either way from a step in the ladder', () => {
    expect(stepFrom(ladder, CELLS, step('3270gt8', 1), 1)).toEqual(step('3270-12', 1));
    expect(stepFrom(ladder, CELLS, step('3270-20', 2), -1)).toEqual(step('3270-12', 3));
    // Same height, the width decides: 9x16 <-> 10x16.
    expect(stepFrom(ladder, CELLS, step('3270gt16', 1), 1)).toEqual(step('3270gt8', 2));
    expect(stepFrom(ladder, CELLS, step('3270gt8', 2), -1)).toEqual(step('3270gt16', 1));
    // The default 3270@1 (9x14) goes to 9x16 and to 7x12.
    expect(stepFrom(ladder, CELLS, step('3270', 1), 1)).toEqual(step('3270gt16', 1));
    expect(stepFrom(ladder, CELLS, step('3270', 1), -1)).toEqual(step('3270-12', 1));
  });

  it('from a collision loser, moves strictly past the cell it draws', () => {
    // 3270-12@2 draws 14x24, the cell 3270gt24@1 holds in the ladder. Strictly bigger than 14x24
    // is 15x24 (3270gt8@3); strictly smaller is 10x20 (3270-20@1). Never 3270gt24@1 itself: that
    // would be a step that changes the font and not the size.
    expect(stepFrom(ladder, CELLS, step('3270-12', 2), 1)).toEqual(step('3270gt8', 3));
    expect(stepFrom(ladder, CELLS, step('3270-12', 2), -1)).toEqual(step('3270-20', 1));
    // 3270gt16@2 draws 18x32 (3270gt32@1's): bigger is 20x32, smaller is 18x28.
    expect(stepFrom(ladder, CELLS, step('3270gt16', 2), 1)).toEqual(step('3270gt8', 4));
    expect(stepFrom(ladder, CELLS, step('3270gt16', 2), -1)).toEqual(step('3270', 2));
  });

  it('from a hand-resized window past the bound, Smaller lands inside and Bigger is undefined', () => {
    // A window dragged to 3270@3 (27x42, a 2160x1050 screen, wider than 1920) is off the ladder.
    // Smaller is the largest step below 27x42: 20x40 (3270-20@2), since 40 < 42. Nothing is bigger.
    expect(stepFrom(ladder, CELLS, step('3270', 3), -1)).toEqual(step('3270-20', 2));
    expect(stepFrom(ladder, CELLS, step('3270', 3), 1)).toBeUndefined();
  });
});

describe('atlasCells', () => {
  it("reads each font's cell from its own atlas geometry: width from cellWidth, height from cellHeight", () => {
    // What the bake writes into each atlas-<name>.json: cellWidth/cellHeight are the BDF's
    // FONTBOUNDINGBOX. Keyed by font, so asking for the wrong font gives the wrong cell.
    const geometry: Readonly<Record<FontName, { cellWidth: number; cellHeight: number }>> = {
      '3270': { cellWidth: 9, cellHeight: 14 },
      '3270gt8': { cellWidth: 5, cellHeight: 8 },
      '3270-12': { cellWidth: 7, cellHeight: 12 },
      '3270gt16': { cellWidth: 9, cellHeight: 16 },
      '3270-20': { cellWidth: 10, cellHeight: 20 },
      '3270gt24': { cellWidth: 14, cellHeight: 24 },
      '3270gt32': { cellWidth: 18, cellHeight: 32 },
    };
    expect(atlasCells((font) => geometry[font])).toEqual(CELLS);
  });
});

describe('viewStep: Bigger and Smaller from what the window draws', () => {
  // The harness screen, and Bigger's bound is the WHOLE work area (viewScale.ts's maxScale rule).
  // For an 80x25 list its ladder is the one worked by hand in "lists the 1280x1024 Xvfb screen":
  //   3270gt8@1 5x8, 3270-12@1 7x12, 3270@1 9x14, 3270gt16@1 9x16, 3270gt8@2 10x16,
  //   3270-20@1 10x20, 3270gt24@1 14x24, 3270gt8@3 15x24
  const AREA = { width: 1280, height: 1024 };
  const drawn = (font: FontName, list: { width: number; height: number },
    content: { width: number; height: number } = list): Drawn => ({ font, list, content });
  const step = (font: FontName, scale: number): Step => ({ font, scale });

  it('is undefined before the first frame, both ways', () => {
    expect(viewStep(CELLS, undefined, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, undefined, AREA, -1)).toBeUndefined();
  });

  it('from the default 3270@1 Model 2 window: Bigger is 3270gt16@1, Smaller is 3270-12@1', () => {
    // 3270's 80x25 list is 80*9 x 25*14 = 720x350, and Fit drew it at 1 (content 720x350).
    expect(viewStep(CELLS, drawn('3270', { width: 720, height: 350 }), AREA, 1)).toEqual(step('3270gt16', 1));
    expect(viewStep(CELLS, drawn('3270', { width: 720, height: 350 }), AREA, -1)).toEqual(step('3270-12', 1));
  });

  it('reads the scale off the window, floored as the renderer draws it', () => {
    // 3270gt8's list is 80*5 x 25*8 = 400x200. A window resized by hand to 1100x500 draws it at
    // min(floor(1100/400), floor(500/200)) = min(2, 2) = 2, so the cell drawn is 10x16 (3270gt8@2):
    // Bigger 10x20 (3270-20@1), Smaller 9x16 (3270gt16@1). Read as scale 1 (5x8) it would be
    // Bigger 3270-12@1 and Smaller nothing.
    const d = drawn('3270gt8', { width: 400, height: 200 }, { width: 1100, height: 500 });
    expect(viewStep(CELLS, d, AREA, 1)).toEqual(step('3270-20', 1));
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270gt16', 1));
  });

  it("takes the rows from the draw list: a Model 4's 3270-20@1 is the top of its ladder", () => {
    // Model 4: 43 rows + the OIA = 44. 3270-20's list is 80*10 x 44*20 = 800x880.
    // Bound: w*s <= 1280/80 = 16, h*s <= 1024/44 = 23.27.
    //   3270gt8 s<=2 (15x24: 24 > 23.27), 3270-12 s=1 (14x24 no), 3270 1, 3270gt16 1,
    //   3270-20 1 (800x880 fits), 3270gt24 none (44*24 = 1056 > 1024), 3270gt32 none.
    //   Ladder: 5x8, 7x12, 9x14, 9x16, 10x16, 10x20. From 10x20: Bigger none, Smaller 3270gt8@2.
    const model4 = drawn('3270-20', { width: 800, height: 880 });
    expect(viewStep(CELLS, model4, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, model4, AREA, -1)).toEqual(step('3270gt8', 2));
    // The same font at Model 2 (80*10 x 25*20 = 800x500) has 14x24 above it.
    const model2 = drawn('3270-20', { width: 800, height: 500 });
    expect(viewStep(CELLS, model2, AREA, 1)).toEqual(step('3270gt24', 1));
    expect(viewStep(CELLS, model2, AREA, -1)).toEqual(step('3270gt8', 2));
  });

  it("takes the columns from the draw list: a Model 5's 3270gt16@1 is the top of its ladder", () => {
    // Model 5: 132 columns, 27 rows + the OIA = 28. 3270gt16's list is 132*9 x 28*16 = 1188x448.
    // Bound: w*s <= 1280/132 = 9.69, h*s <= 1024/28 = 36.57.
    //   3270gt8 s=1 (s=2: 10 > 9.69), 3270-12 s=1, 3270 s=1, 3270gt16 s=1, 3270-20 none
    //   (10 > 9.69), 3270gt24 none, 3270gt32 none. Ladder: 5x8, 7x12, 9x14, 9x16.
    const model5 = drawn('3270gt16', { width: 1188, height: 448 });
    expect(viewStep(CELLS, model5, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, model5, AREA, -1)).toEqual(step('3270', 1));
    // At 80 columns (80*9 x 25*16 = 720x400) 10x16 is above it.
    expect(viewStep(CELLS, drawn('3270gt16', { width: 720, height: 400 }), AREA, 1)).toEqual(step('3270gt8', 2));
  });

  it("bounds Bigger by the WHOLE work area, not Fit's 80%", () => {
    // 3270gt24@1 is 80*14 x 25*24 = 1120x600. Bigger is 15x24 (3270gt8@3: 1200x600, inside
    // 1280x1024). Fit's 80% (1024x819) would hold neither 1120 nor 1200, so Bigger would be none.
    const d = drawn('3270gt24', { width: 1120, height: 600 });
    expect(viewStep(CELLS, d, AREA, 1)).toEqual(step('3270gt8', 3));
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270-20', 1));
  });

  it('from a font too wide for the screen at 1x: Bigger is none, Smaller lands on the ladder', () => {
    // -efont 3270gt32 on 1280x1024: 80*18 = 1440 > 1280, so it is not on the ladder, and Fit
    // still draws it at 1 (bestScale's floor), a 1440x800 window. Smaller is the largest step
    // below 18x32: 15x24 (3270gt8@3). Against 80% (1024x819) it would be 10x20 (3270-20@1).
    const d = drawn('3270gt32', { width: 1440, height: 800 });
    expect(viewStep(CELLS, d, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270gt8', 3));
  });
});
