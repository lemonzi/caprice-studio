// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  ARTICULATION_CODE_MAP,
  BOWING_CODE_MAP,
  THEME_INK_PALETTE,
  computeScoreLayout,
  renderEtudeSvg,
} from '../vexRenderer';
import type {
  Etude,
  Measure,
  PitchSpec,
  RenderOptions,
  SkillId,
  StandTheme,
  ViewportDensityPreset,
  VoiceEvent,
} from '../../types/etude';

/* ============================================================================
 * Test Fixtures (Representative Kreutzer & Polo Etudes across all 6 skills)
 * ========================================================================== */

const DEFAULT_OPTIONS: RenderOptions = {
  showFingerings: true,
  showBowings: true,
  showHints: true,
  standTheme: 'sheet',
  densityPreset: 'auto',
  notationScale: 100,
};

function makePitch(
  vexKey: string,
  midi: number,
  string: PitchSpec['string'],
  finger: PitchSpec['finger'],
  extra: Partial<PitchSpec> = {},
): PitchSpec {
  return { vexKey, midi, string, finger, ...extra };
}

function makeStandardEtude(overrides: Partial<Etude> = {}): Etude {
  const barCount = overrides.measures?.length ?? 12;
  const measures: Measure[] =
    overrides.measures ??
    Array.from({ length: barCount }, (_, mIdx): Measure => {
      const isLast = mIdx === barCount - 1;
      if (isLast) {
        return {
          index: mIdx,
          harmony: 'I',
          events: [
            {
              index: 0,
              pitches: [
                makePitch('d/4', 62, 'D', 0),
                makePitch('a/4', 69, 'A', 0),
                makePitch('f#/5', 78, 'E', 1),
              ],
              duration: 'h',
              bowing: 'down',
              articulation: 'fermata',
              dynamic: 'f',
            },
            {
              index: 1,
              isRest: true,
              pitches: [],
              duration: 'h',
            },
          ],
        };
      }
      return {
        index: mIdx,
        harmony: mIdx % 2 === 0 ? 'I' : 'V7',
        events: [
          {
            index: 0,
            pitches: [makePitch('d/4', 62, 'D', 0)],
            duration: '8',
            bowing: mIdx === 0 ? 'down' : undefined,
            dynamic: mIdx === 0 ? 'mf' : undefined,
            articulation: 'staccato',
          },
          {
            index: 1,
            pitches: [makePitch('f#/4', 66, 'D', 2)],
            duration: '8',
            articulation: 'staccato',
          },
          {
            index: 2,
            pitches: [makePitch('a/4', 69, 'A', 0)],
            duration: '8',
            bowing: mIdx === 0 ? 'up' : undefined,
          },
          {
            index: 3,
            pitches: [makePitch('d/5', 74, 'A', 3)],
            duration: '8',
            breakBeam: true,
          },
          {
            index: 4,
            pitches: [makePitch('c#/5', 73, 'A', 2)],
            duration: '8',
            articulation: 'tenuto',
          },
          {
            index: 5,
            pitches: [makePitch('b/4', 71, 'A', 1)],
            duration: '8',
          },
          {
            index: 6,
            pitches: [makePitch('a/4', 69, 'A', 0)],
            duration: '8',
          },
          {
            index: 7,
            pitches: [makePitch('g/4', 67, 'D', 3)],
            duration: '8',
            articulation: 'accent',
          },
        ],
      };
    });

  return {
    id: 'test-etude-1',
    title: 'Kreutzer Study in D Major',
    style: 'kreutzer',
    skillId: 'bowing',
    difficulty: 5.0,
    keySignature: 'D',
    timeSignature: { beats: 4, beatValue: 4 },
    tempoBpm: 96,
    tempoMarking: 'Allegro moderato',
    measures,
    slurs: [
      { startMeasure: 0, startEvent: 2, endMeasure: 0, endEvent: 3 },
      { startMeasure: 1, startEvent: 0, endMeasure: 1, endEvent: 3 },
    ],
    hairpins: [
      { type: 'cresc', startMeasure: 0, startEvent: 0, endMeasure: 1, endEvent: 7 },
    ],
    physicalLoad: 'medium',
    lhStrain: 2,
    rhStrain: 3,
    coachingNote: 'Keep the bow hair poised in the middle third for crisp string crossings.',
    practiceFocus: ['String crossings', 'Clean détaché'],
    source: 'algorithmic',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeDense16thEtude(barCount: 8 | 12 | 16): Etude {
  const measures: Measure[] = Array.from({ length: barCount }, (_, mIdx) => {
    const events: VoiceEvent[] = Array.from({ length: 16 }, (_, eIdx) => ({
      index: eIdx,
      pitches: [
        makePitch(
          eIdx % 2 === 0 ? 'a/4' : 'b/4',
          eIdx % 2 === 0 ? 69 : 71,
          'A',
          eIdx % 2 === 0 ? 0 : 1,
        ),
      ],
      duration: '16',
      bowing: mIdx === 0 && eIdx === 0 ? 'down' : mIdx === 0 && eIdx === 1 ? 'up' : undefined,
      articulation: eIdx % 4 === 0 ? 'martele' : 'spiccato',
      breakBeam: eIdx === 1 || eIdx === 5 || eIdx === 9 || eIdx === 13,
      dynamic: mIdx === 0 && eIdx === 0 ? 'mf' : undefined,
    }));
    return { index: mIdx, events, harmony: 'I' };
  });

  return makeStandardEtude({
    id: `dense16-${barCount}`,
    title: 'Kreutzer #2 Bowing Motor',
    skillId: 'bowing',
    keySignature: 'A',
    measures,
    slurs: [
      { startMeasure: 0, startEvent: 1, endMeasure: 0, endEvent: 3 },
      { startMeasure: 2, startEvent: 12, endMeasure: 3, endEvent: 3 }, // crosses barline & possibly system!
    ],
    hairpins: [
      { type: 'cresc', startMeasure: 1, startEvent: 0, endMeasure: 4, endEvent: 8 }, // crosses system break!
      { type: 'decresc', startMeasure: 5, startEvent: 0, endMeasure: barCount - 1, endEvent: 12 },
    ],
  });
}

function makePoloDoubleStopEtude(): Etude {
  const measures: Measure[] = Array.from({ length: 8 }, (_, mIdx) => ({
    index: mIdx,
    harmony: mIdx % 2 === 0 ? 'I' : 'V6/5',
    events: [
      {
        index: 0,
        pitches: [
          makePitch('d/4', 62, 'D', 1),
          makePitch('f#/4', 66, 'A', 3),
        ],
        duration: 'q',
        bowing: mIdx === 0 ? 'down' : undefined,
        position: mIdx === 0 ? 1 : mIdx === 2 ? 3 : undefined,
        dynamic: mIdx === 0 ? 'p' : undefined,
        expressionText: mIdx === 0 ? 'cantabile' : undefined,
      },
      {
        index: 1,
        pitches: [
          makePitch('e/4', 64, 'D', 2, { crossed: true }),
          makePitch('g/4', 67, 'A', 4, { crossed: true }),
        ],
        duration: 'q',
        crossingType: 'interlock_3rds',
      },
      {
        index: 2,
        pitches: [
          makePitch('f#/4', 66, 'D', 1, { shiftFromFinger: 2 }),
          makePitch('a/4', 69, 'A', 3),
        ],
        duration: 'q',
        position: 3,
        shift: { toPosition: 3, type: 'old_finger' },
        stringDirective: mIdx === 0 ? 'III–II' : undefined,
      },
      {
        index: 3,
        pitches: [
          makePitch('g/4', 67, 'D', 2),
          makePitch('b/4', 71, 'A', 4, { extension: 'high' }),
        ],
        duration: 'q',
        bowing: 'up',
      },
    ],
  }));

  return makeStandardEtude({
    id: 'polo-crossed-ds',
    title: 'Polo-Style Study in G Major — Crossed Thirds',
    style: 'polo',
    skillId: 'crossed_double_stops',
    keySignature: 'G',
    measures,
    slurs: [
      { startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 1 },
      { startMeasure: 3, startEvent: 2, endMeasure: 4, endEvent: 1 }, // cross-system slur on 2x4 or 4x2!
    ],
    hairpins: [
      { type: 'cresc', startMeasure: 0, startEvent: 0, endMeasure: 2, endEvent: 3 },
      { type: 'decresc', startMeasure: 3, startEvent: 0, endMeasure: 5, endEvent: 2 },
    ],
  });
}

function makeSizedContainer(width: number, height: number): HTMLDivElement {
  const div = document.createElement('div');
  Object.defineProperty(div, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(div, 'clientHeight', { configurable: true, value: height });
  div.getBoundingClientRect = () =>
    ({
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return div;
}

/* ============================================================================
 * 1. Verified VexFlow 4.2.5 SMuFL Articulation & Bowing Codes
 * ========================================================================== */

describe('VexFlow 4.2.5 verified articulation & bowing code constants', () => {
  it('maps down-bow to am and up-bow to a| (NEVER av)', () => {
    expect(BOWING_CODE_MAP.down).toBe('am');
    expect(BOWING_CODE_MAP.up).toBe('a|');
    expect(BOWING_CODE_MAP.up).not.toBe('av');
  });

  it('maps all violin articulations to verified SMuFL codes', () => {
    expect(ARTICULATION_CODE_MAP.staccato).toBe('a.');
    expect(ARTICULATION_CODE_MAP.spiccato).toBe('av');
    expect(ARTICULATION_CODE_MAP.accent).toBe('a>');
    expect(ARTICULATION_CODE_MAP.tenuto).toBe('a-');
    expect(ARTICULATION_CODE_MAP.martele).toBe('a^');
    expect(ARTICULATION_CODE_MAP.harmonic).toBe('ah');
    expect(ARTICULATION_CODE_MAP.fermata).toBe('a@a');
  });
});

/* ============================================================================
 * 2. Responsive Zero-Scroll Layout Solver (`computeScoreLayout`)
 * ========================================================================== */

describe('computeScoreLayout across target viewports, presets & scales', () => {
  it('computes 4x3 layout for 12 bars on 13" iPad Portrait (1024x1366) with >=38px staff height', () => {
    const etude = makeStandardEtude();
    const layout = computeScoreLayout(etude, 976, 1120, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-portrait',
    });

    expect(layout.systemCount).toBe(4);
    expect(layout.barsPerSystem).toBe(3);
    expect(layout.systems).toEqual([
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
      [9, 10, 11],
    ]);
    expect(layout.estimatedStaffHeightPx).toBeGreaterThanOrEqual(38);
    expect(layout.systemPitch).toBeGreaterThanOrEqual(190);
  });

  it('computes 4x4 layout for 16 standard bars and avoids cramming 4 dense 16th-note bars on 13" iPad Portrait', () => {
    const standard16 = makeStandardEtude({
      measures: Array.from({ length: 16 }, (_, mIdx) => ({
        ...makeStandardEtude().measures[mIdx % 11],
        index: mIdx,
      })),
    });
    const stdLayout = computeScoreLayout(standard16, 1024, 1366, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-portrait',
    });
    expect(stdLayout.systemCount).toBe(4);
    expect(stdLayout.barsPerSystem).toBe(4);
    expect(stdLayout.systems.flat()).toHaveLength(16);
    expect(stdLayout.estimatedStaffHeightPx).toBeGreaterThanOrEqual(34);

    // Dense 16-event 4/4 bars must NOT be crammed 4-across on Portrait
    const dense16 = makeDense16thEtude(16);
    const denseLayout = computeScoreLayout(dense16, 1024, 1366, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-portrait',
    });
    expect(denseLayout.barsPerSystem).toBeLessThanOrEqual(3);
    expect(denseLayout.systems.flat()).toHaveLength(16);
    expect(Math.min(...denseLayout.systems.map((r) => r.length))).toBeGreaterThanOrEqual(2);
  });

  it('computes 3x4 layout for 12 bars on 13" iPad Landscape (1366x1024) with >=38px staff height', () => {
    const etude = makeStandardEtude();
    const layout = computeScoreLayout(etude, 1318, 820, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
    });

    expect(layout.systemCount).toBe(3);
    expect(layout.barsPerSystem).toBe(4);
    expect(layout.systems).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9, 10, 11],
    ]);
    expect(layout.estimatedStaffHeightPx).toBeGreaterThanOrEqual(38);
  });

  it('computes 2x4 layout for 8-bar Polo study on 13" iPad Landscape & Desktop (1440x900)', () => {
    const polo = makePoloDoubleStopEtude();

    const ipadLandscape = computeScoreLayout(polo, 1318, 820, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
    });
    expect(ipadLandscape.systemCount).toBe(2);
    expect(ipadLandscape.barsPerSystem).toBe(4);
    expect(ipadLandscape.estimatedStaffHeightPx).toBeGreaterThanOrEqual(38);

    const desktop = computeScoreLayout(polo, 1260, 710, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'desktop-wide',
    });
    expect(desktop.systemCount).toBe(2);
    expect(desktop.barsPerSystem).toBe(4);
    expect(desktop.estimatedStaffHeightPx).toBeGreaterThanOrEqual(34);
  });

  it('handles Compact mobile viewport (390x844) cleanly without orphan bars', () => {
    const etude = makeStandardEtude();
    const layout = computeScoreLayout(etude, 360, 650, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'compact',
    });

    expect(layout.systemCount).toBeGreaterThanOrEqual(3);
    expect(layout.systemCount).toBeLessThanOrEqual(4);
    expect(layout.systems.flat()).toHaveLength(12);
    expect(Math.min(...layout.systems.map((r) => r.length))).toBeGreaterThanOrEqual(2);
    expect(layout.virtualWidth).toBeGreaterThan(0);
    expect(layout.virtualHeight).toBeGreaterThan(0);
  });

  it('supports all 5 densityPreset values and all 3 notationScale values (92, 100, 112)', () => {
    const etude = makeStandardEtude();
    const presets: ViewportDensityPreset[] = [
      'auto',
      'ipad13-portrait',
      'ipad13-landscape',
      'desktop-wide',
      'compact',
    ];
    for (const preset of presets) {
      const layout = computeScoreLayout(etude, 1024, 1120, {
        ...DEFAULT_OPTIONS,
        densityPreset: preset,
      });
      expect(layout.systems.flat()).toHaveLength(12);
      expect(layout.estimatedStaffHeightPx).toBeGreaterThan(15);
    }

    const s92 = computeScoreLayout(etude, 1318, 820, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
      notationScale: 92,
    });
    const s100 = computeScoreLayout(etude, 1318, 820, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
      notationScale: 100,
    });
    const s112 = computeScoreLayout(etude, 1318, 820, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
      notationScale: 112,
    });

    expect(s92.estimatedStaffHeightPx).toBeLessThanOrEqual(s100.estimatedStaffHeightPx);
    expect(s100.estimatedStaffHeightPx).toBeLessThanOrEqual(s112.estimatedStaffHeightPx);
  });
});

/* ============================================================================
 * 3. VexFlow SVG Engraving, Stacking, Overlays, Themes & Reflow Safety
 * ========================================================================== */

describe('renderEtudeSvg VexFlow 4.2.5 SVG engraving', () => {
  it('renders responsive zero-scroll SVG with clef+key per system, time sig on bar 1 only, and measure numbers on systems 2..N', () => {
    const container = makeSizedContainer(976, 1120);
    const etude = makeStandardEtude();

    const layout = renderEtudeSvg(container, etude, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-portrait',
    });

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe(
      `0 0 ${layout.virtualWidth} ${layout.virtualHeight}`,
    );
    expect(svg?.getAttribute('width')).toBe('100%');
    expect(svg?.getAttribute('height')).toBe('100%');
    expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');

    // Clef & Key signature appear on EVERY system; Time signature on Bar 1 ONLY
    expect(svg?.querySelectorAll('.vf-clef').length).toBe(layout.systemCount);
    expect(svg?.querySelectorAll('.vf-keysignature').length).toBe(layout.systemCount);
    expect(svg?.querySelectorAll('.vf-timesignature').length).toBe(1);

    // Measure numbers on Systems 2..N only (e.g., 4, 7, 10 for 4x3)
    const measureNums = Array.from(svg?.querySelectorAll('.vf-measure-number') ?? []).map(
      (el) => el.textContent,
    );
    expect(measureNums).toEqual(['4', '7', '10']);

    // Staves rendered for every measure
    expect(svg?.querySelectorAll('.vf-stave').length).toBe(12);

    // Final bar renders Barline.type.END (has thick rect width >= 3)
    const barlineRects = Array.from(
      svg?.querySelectorAll('.vf-stavebarline rect') ?? [],
    );
    const hasThickFinalBarline = barlineRects.some(
      (r) => Number(r.getAttribute('width') ?? 0) >= 3,
    );
    expect(hasThickFinalBarline).toBe(true);
  });

  it('renders Polo double-stop fingerings VERTICALLY stacked (upper pitch above lower pitch, NEVER horizontal 3/1) + crossed-finger × badge', () => {
    const container = makeSizedContainer(1318, 820);
    const polo = makePoloDoubleStopEtude();

    renderEtudeSvg(container, polo, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
    });

    const svg = container.querySelector('svg')!;
    const allTexts = Array.from(svg.querySelectorAll('text')).map((el) => ({
      text: (el.textContent ?? '').trim(),
      x: Number(el.getAttribute('x') ?? 0),
      y: Number(el.getAttribute('y') ?? 0),
      fill: el.getAttribute('fill') ?? '',
    }));

    // NEVER render horizontal slash-joined double-stop fingerings like "3/1" or "4/2"
    expect(allTexts.some((t) => /\d\/\d/.test(t.text))).toBe(false);

    // On beat 1 (D4 finger '1', F#4 finger '3'): upper finger '3' MUST sit higher (smaller y) than lower finger '1'
    const beat1Lower = allTexts.find((t) => t.text === '1');
    const beat1Upper = allTexts.find(
      (t) => t.text === '3' && beat1Lower && Math.abs(t.x - beat1Lower.x) < 12,
    );
    expect(beat1Lower).toBeDefined();
    expect(beat1Upper).toBeDefined();
    expect(beat1Upper!.y).toBeLessThan(beat1Lower!.y);

    // Shift guide finger ("2–1"), extension ("+4"), position label ("III pos."), string directive ("III–II"), and crossed-finger "×" hint badge present
    expect(allTexts.some((t) => t.text === '2–1')).toBe(true);
    expect(allTexts.some((t) => t.text === '+4')).toBe(true);
    expect(allTexts.some((t) => t.text.includes('III pos.'))).toBe(true);
    expect(allTexts.some((t) => t.text === '×')).toBe(true);
  });

  it('respects showFingerings, showBowings, and showHints live toggles without regenerating', () => {
    const container = makeSizedContainer(1318, 820);
    const polo = makePoloDoubleStopEtude();

    renderEtudeSvg(container, polo, {
      ...DEFAULT_OPTIONS,
      showFingerings: true,
      showBowings: true,
      showHints: true,
    });
    const fullTexts = Array.from(container.querySelectorAll('svg text')).map(
      (el) => (el.textContent ?? '').trim(),
    );
    const fullBowingGroups = container.querySelectorAll('svg .vf-bowing').length;
    expect(fullTexts).toContain('×');
    expect(fullTexts.some((t) => t.includes('III pos.'))).toBe(true);
    expect(fullTexts).toContain('3');
    expect(fullBowingGroups).toBeGreaterThan(0);

    // Toggle all overlays OFF
    renderEtudeSvg(container, polo, {
      ...DEFAULT_OPTIONS,
      showFingerings: false,
      showBowings: false,
      showHints: false,
    });
    const cleanTexts = Array.from(container.querySelectorAll('svg text')).map(
      (el) => (el.textContent ?? '').trim(),
    );
    const cleanBowingGroups = container.querySelectorAll('svg .vf-bowing').length;

    expect(cleanTexts).not.toContain('×');
    expect(cleanTexts.some((t) => t.includes('III pos.'))).toBe(false);
    expect(cleanTexts).not.toContain('3');
    // Dynamics ("p") and expression ("cantabile") still remain even when overlays are hidden
    expect(cleanTexts).toContain('p');
    expect(cleanTexts).toContain('cantabile');
    // All bowing groups removed when showBowings is false
    expect(cleanBowingGroups).toBe(0);
  });

  it('applies exact theme ink colors for sheet, stage (dark), and crisp with zero leftover black/#999999 in stage mode', () => {
    const etude = makeStandardEtude();
    const themes: StandTheme[] = ['sheet', 'stage', 'crisp'];

    for (const theme of themes) {
      const container = makeSizedContainer(1024, 1120);
      renderEtudeSvg(container, etude, {
        ...DEFAULT_OPTIONS,
        standTheme: theme,
      });

      const svg = container.querySelector('svg')!;
      const expectedInk = THEME_INK_PALETTE[theme].primary;
      expect(svg.getAttribute('data-theme')).toBe(theme);
      expect(svg.getAttribute('fill')).toBe(expectedInk);
      expect(svg.getAttribute('stroke')).toBe(expectedInk);

      if (theme === 'stage') {
        const elems = Array.from(svg.querySelectorAll('*'));
        const hasBlackOrDefaultGrey = elems.some((el) => {
          const f = (el.getAttribute('fill') ?? '').toLowerCase();
          const s = (el.getAttribute('stroke') ?? '').toLowerCase();
          return (
            f === 'black' ||
            f === '#000000' ||
            f === '#999999' ||
            s === 'black' ||
            s === '#000000' ||
            s === '#999999'
          );
        });
        expect(hasBlackOrDefaultGrey).toBe(false);
      }
    }
  });

  it('renders cross-system slurs, cross-system hairpins, breakBeam 16ths, 6/8 meter, and courtesy accidentals with zero exceptions', () => {
    // 1. Dense 16ths with cross-system slurs & hairpins + breakBeam
    const container16 = makeSizedContainer(976, 1120);
    const dense16 = makeDense16thEtude(12);
    const layout16 = renderEtudeSvg(container16, dense16, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-portrait',
    });
    expect(layout16.systemCount).toBe(4);
    expect(container16.querySelector('svg')).not.toBeNull();
    expect(container16.querySelectorAll('svg .vf-beam').length).toBeGreaterThan(0);

    // 2. 6/8 compound meter + chromatic alteration in bar 1 reverting in bar 2 (courtesy accidental) + low G3 & high E6 extremes
    const compoundEtude = makeStandardEtude({
      id: 'compound-courtesy',
      keySignature: 'Dm',
      timeSignature: { beats: 6, beatValue: 8 },
      measures: [
        {
          index: 0,
          harmony: 'i',
          events: [
            { index: 0, pitches: [makePitch('g/3', 55, 'G', 0)], duration: '8', bowing: 'down', dynamic: 'p' },
            { index: 1, pitches: [makePitch('c#/5', 73, 'A', 2)], duration: '8' },
            { index: 2, pitches: [makePitch('d/5', 74, 'A', 3)], duration: '8' },
            { index: 3, pitches: [makePitch('e/6', 88, 'E', 4)], duration: '8', position: 7, shift: { toPosition: 7, type: 'leap' } },
            { index: 4, pitches: [makePitch('d/6', 86, 'E', 3)], duration: '8' },
            { index: 5, pitches: [makePitch('c/5', 72, 'A', 2)], duration: '8' },
          ],
        },
        {
          index: 1,
          harmony: 'i',
          events: [
            // c/5 reverts to Dm key signature (natural) -> triggers courtesy natural
            { index: 0, pitches: [makePitch('c/5', 72, 'A', 2)], duration: 'q', dotted: true, bowing: 'up' },
            { index: 1, pitches: [makePitch('d/4', 62, 'D', 0)], duration: 'q', dotted: true, articulation: 'harmonic' },
          ],
        },
      ],
      slurs: [{ startMeasure: 0, startEvent: 0, endMeasure: 1, endEvent: 1 }],
      hairpins: [{ type: 'cresc', startMeasure: 0, startEvent: 0, endMeasure: 1, endEvent: 1 }],
    });

    const container68 = makeSizedContainer(1024, 900);
    renderEtudeSvg(container68, compoundEtude, DEFAULT_OPTIONS);
    expect(container68.querySelector('svg')).not.toBeNull();
    // 6/8 beams in two dotted-quarter groups of 3 eighths on bar 1
    expect(container68.querySelectorAll('svg .vf-beam').length).toBe(2);
    // Bar 1 has 6 notes + Bar 2 has 2 dotted quarters = 8 stavenotes with accidentals + courtesy natural
    expect(container68.querySelectorAll('svg .vf-stavenote').length).toBe(8);
    expect(container68.querySelectorAll('svg .vf-stavenote path').length).toBeGreaterThan(10);
  });

  it('places fermata strictly above high whole-note chords and bowings strictly above stacked fingerings', () => {
    const container = makeSizedContainer(1024, 900);
    const etude = makeStandardEtude({
      id: 'fermata-bowing-order',
      keySignature: 'A',
      measures: [
        {
          index: 0,
          harmony: 'I',
          events: [
            {
              index: 0,
              pitches: [
                makePitch('e/4', 64, 'D', 1),
                makePitch('a/5', 81, 'E', 3),
              ],
              duration: 'w',
              bowing: 'up',
              articulation: 'fermata',
              position: 3,
              dynamic: 'p',
            },
          ],
        },
      ],
      slurs: [],
      hairpins: [],
    });

    const layout = renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
    const svg = container.querySelector('svg')!;

    // Extract rendered Y bounds from fermata path, fingerings, and bowing path
    const getPathMaxY = (el: Element | null): number => {
      const d = el?.getAttribute('d') ?? '';
      const ys = [...d.matchAll(/[MLQC]\s*[-\d.]+\s+([-\d.]+)/g)].map((m) => Number(m[1]));
      return Math.max(...ys);
    };

    const fermataPath = svg.querySelector('.vf-fermata path');
    const bowingPath = svg.querySelector('.vf-bowing path');
    const fingeringEls = Array.from(svg.querySelectorAll('.vf-fingering')).map((el) => ({
      text: (el.textContent ?? '').trim(),
      y: Number(el.getAttribute('y') ?? 0),
    }));
    const posEl = svg.querySelector('.vf-position-hint');

    expect(fermataPath).not.toBeNull();
    expect(bowingPath).not.toBeNull();
    expect(posEl).not.toBeNull();

    // Top staff line F5 is at topMargin + 40; A5 whole note sits 10px above F5 (topMargin + 30)
    const a5CenterY = layout.topMargin + 30;
    const fermataBottomY = getPathMaxY(fermataPath);
    const lowerFingerY = fingeringEls.find((f) => f.text === '1')!.y;
    const upperFingerY = fingeringEls.find((f) => f.text === '3')!.y;
    const bowingBottomY = getPathMaxY(bowingPath);
    const posY = Number(posEl!.getAttribute('y') ?? 0);

    // Strict inside-out vertical stacking (smaller Y = higher on screen):
    // Pos (A5) < Bowing (A4) < Upper Finger (A3) < Lower Finger (A3) < Fermata (A1) < A5 notehead
    expect(fermataBottomY).toBeLessThan(a5CenterY - 8);
    expect(lowerFingerY).toBeLessThan(fermataBottomY);
    expect(upperFingerY).toBeLessThan(lowerFingerY);
    expect(bowingBottomY).toBeLessThan(upperFingerY);
    expect(posY).toBeLessThan(bowingBottomY);
  });

  it('keeps fingerings strictly above upward-stemmed 8th-note beams', () => {
    const container = makeSizedContainer(976, 1120);
    const etude = makeStandardEtude({
      id: 'beam-clearance',
      keySignature: 'Gm',
      measures: [
        {
          index: 0,
          harmony: 'i',
          events: [
            { index: 0, pitches: [makePitch('g/4', 67, 'D', 3)], duration: 'q', bowing: 'down' },
            { index: 1, pitches: [makePitch('f/4', 65, 'D', 2)], duration: '8', position: 3 },
            { index: 2, pitches: [makePitch('g/4', 67, 'D', 3)], duration: '8' },
            { index: 3, pitches: [makePitch('bb/4', 70, 'A', 1)], duration: 'q' },
            { index: 4, pitches: [makePitch('a/4', 69, 'A', 0)], duration: '8', position: 1 },
            { index: 5, pitches: [makePitch('f/4', 65, 'D', 2)], duration: '8' },
          ],
        },
      ],
      slurs: [],
      hairpins: [],
    });

    renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
    const svg = container.querySelector('svg')!;
    const beamPaths = Array.from(svg.querySelectorAll('.vf-beam path'));
    expect(beamPaths.length).toBeGreaterThan(0);

    const fingeringCoords = Array.from(svg.querySelectorAll('.vf-fingering')).map((el) => ({
      x: Number(el.getAttribute('x') ?? 0),
      y: Number(el.getAttribute('y') ?? 0),
    }));
    expect(fingeringCoords.length).toBeGreaterThan(0);

    let checkedBeamedFingeringCount = 0;
    for (const bp of beamPaths) {
      const pts = [...(bp.getAttribute('d') ?? '').matchAll(/[ML]\s*([-\d.]+)\s+([-\d.]+)/g)].map(
        (m) => ({ x: Number(m[1]), y: Number(m[2]) }),
      );
      const minX = Math.min(...pts.map((p) => p.x));
      const maxX = Math.max(...pts.map((p) => p.x));
      const minY = Math.min(...pts.map((p) => p.y));

      for (const f of fingeringCoords) {
        if (f.x >= minX - 8 && f.x <= maxX + 8) {
          expect(f.y).toBeLessThan(minY - 4);
          checkedBeamedFingeringCount++;
        }
      }
    }
    expect(checkedBeamedFingeringCount).toBeGreaterThan(0);
  });

  it('expands 12-bar Polo Landscape & Desktop layouts wide (~85%+ width) and uses 4x3 on Compact portrait', () => {
    const base8 = makePoloDoubleStopEtude();
    const polo12 = makeStandardEtude({
      ...base8,
      id: 'polo-12-wide',
      measures: [
        ...base8.measures,
        ...base8.measures.slice(0, 4).map((m, idx) => ({ ...m, index: 8 + idx })),
      ],
    });

    // 13" iPad Landscape (1308x788): 3x4 spanning >= 82% of width
    const landscape = computeScoreLayout(polo12, 1308, 788, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'auto',
    });
    expect(landscape.systemCount).toBe(3);
    expect(landscape.barsPerSystem).toBe(4);
    const landscapeScale = Math.min(
      1308 / landscape.virtualWidth,
      788 / landscape.virtualHeight,
    );
    expect((landscape.virtualWidth * landscapeScale) / 1308).toBeGreaterThanOrEqual(0.82);

    // Desktop Wide (1382x664): 3x4 spanning >= 82% of width
    const desktop = computeScoreLayout(polo12, 1382, 664, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'auto',
    });
    expect(desktop.systemCount).toBe(3);
    expect(desktop.barsPerSystem).toBe(4);
    const desktopScale = Math.min(
      1382 / desktop.virtualWidth,
      664 / desktop.virtualHeight,
    );
    expect((desktop.virtualWidth * desktopScale) / 1382).toBeGreaterThanOrEqual(0.82);

    // Compact Portrait (356x627): 4x3 filling the portrait screen cleanly
    const compact = computeScoreLayout(polo12, 356, 627, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'auto',
    });
    expect(compact.systemCount).toBe(4);
    expect(compact.barsPerSystem).toBe(3);
  });

  it('omits 1-note stub hairpins when a cross-system hairpin ends on Beat 1 of the next system', () => {
    const container = makeSizedContainer(1308, 788);
    const etude = makeStandardEtude({
      id: 'hairpin-no-stub',
      hairpins: [
        // On 3x4 layout, System 2 = bars 4..7, System 3 = bars 8..11.
        // Ending at measure 8 event 0 (Beat 1 of System 3) should terminate cleanly on System 2 with NO stub on System 3!
        { type: 'cresc', startMeasure: 6, startEvent: 0, endMeasure: 8, endEvent: 0 },
      ],
    });

    const layout = renderEtudeSvg(container, etude, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'ipad13-landscape',
    });
    expect(layout.systemCount).toBe(3);

    const svg = container.querySelector('svg')!;
    const sys3TopY = layout.topMargin + 2 * layout.systemPitch;
    // Count hairpin paths rendered below System 3 (none should exist!)
    const allPaths = Array.from(svg.querySelectorAll('svg > path'));
    const stubOnSys3 = allPaths.some((p) => {
      const d = p.getAttribute('d') ?? '';
      // Hairpin paths are simple 3-point M..L..L polylines
      if (!/^M[\d.\s]+L[\d.\s]+L[\d.\s]+$/.test(d.trim())) return false;
      const ys = [...d.matchAll(/[ML]\s*[-\d.]+\s+([-\d.]+)/g)].map((m) => Number(m[1]));
      return ys.some((y) => y > sys3TopY);
    });
    expect(stubOnSys3).toBe(false);
  });

  it('smoke-renders cleanly across all 6 SkillIds and gracefully handles empty measures', () => {
    const skills: SkillId[] = [
      'shifting',
      'arpeggios',
      'double_stops',
      'crossed_double_stops',
      'bowing',
      'agility',
    ];

    for (const skillId of skills) {
      const container = makeSizedContainer(1024, 1120);
      const etude =
        skillId === 'double_stops' || skillId === 'crossed_double_stops'
          ? { ...makePoloDoubleStopEtude(), skillId }
          : makeStandardEtude({ skillId });

      const layout = renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
      expect(layout.systemCount).toBeGreaterThanOrEqual(2);
      expect(container.querySelector('svg')).not.toBeNull();
    }

    // Defensive check: empty measures does not throw
    const emptyContainer = makeSizedContainer(1024, 800);
    const emptyLayout = renderEtudeSvg(
      emptyContainer,
      makeStandardEtude({ measures: [] }),
      DEFAULT_OPTIONS,
    );
    expect(emptyLayout.systemCount).toBe(0);
    expect(emptyContainer.innerHTML).toBe('');
  });

  /* ============================================================================
   * 4. Regression Suite: Dense 16th Overflow, Above-Wedge Fingerings, Low cresc. & 8..24 Bars
   * ========================================================================== */

  it('prevents Bar 1 barline overflow on dense 16-event 4/4 bars across Portrait (1024x1366), Landscape (1366x1024), and Desktop (1440x900)', () => {
    // Mirrors the exact screenshot scenario: 12-bar Bb major 4/4, 16 sixteenths/bar with spiccato wedges,
    // explicit accidentals, fingerings, mp/leggiero, and low F#4 with cresc.
    const measures: Measure[] = Array.from({ length: 12 }, (_, mIdx) => {
      if (mIdx === 11) {
        return {
          index: mIdx,
          harmony: 'I',
          events: [
            {
              index: 0,
              pitches: [makePitch('g/5', 79, 'E', 2)],
              duration: 'h',
              bowing: 'down',
              articulation: 'tenuto',
              dynamic: 'f',
            },
            { index: 1, isRest: true, pitches: [], duration: 'h' },
          ],
        };
      }
      const events: VoiceEvent[] = Array.from({ length: 16 }, (_, eIdx) => {
        const isHighBar = mIdx >= 6 && mIdx <= 8;
        const isCrescBar = mIdx === 10;
        const keySpec = isHighBar
          ? eIdx % 4 === 0
            ? makePitch('a/5', 81, 'E', 3)
            : eIdx % 4 === 1
              ? makePitch('f#/5', 78, 'E', 1)
              : eIdx % 4 === 2
                ? makePitch('g/5', 79, 'E', 2)
                : makePitch('e/5', 76, 'E', 0)
          : isCrescBar && eIdx === 1
            ? makePitch('f#/4', 66, 'D', 2)
            : eIdx % 2 === 0
              ? makePitch('a/4', 69, 'A', 0)
              : makePitch('g/4', 67, 'D', 3);

        return {
          index: eIdx,
          pitches: [keySpec],
          duration: '16',
          bowing: mIdx === 0 && eIdx === 0 ? 'down' : undefined,
          articulation: 'spiccato',
          dynamic: mIdx === 0 && eIdx === 0 ? 'mp' : mIdx === 8 && eIdx === 0 ? 'f' : undefined,
          expressionText:
            mIdx === 0 && eIdx === 0
              ? 'leggiero'
              : isCrescBar && eIdx === 0
                ? 'cresc.'
                : undefined,
        };
      });
      return { index: mIdx, harmony: 'I', events };
    });

    const denseBbEtude = makeStandardEtude({
      id: 'dense-16th-bb-regression',
      keySignature: 'Bb',
      measures,
      slurs: [],
      hairpins: [{ type: 'cresc', startMeasure: 6, startEvent: 0, endMeasure: 7, endEvent: 15 }],
    });

    const getPathBounds = (el: Element): { minX: number; maxX: number; minY: number; maxY: number } => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      const paths = el.tagName.toLowerCase() === 'path' ? [el] : Array.from(el.querySelectorAll('path'));
      for (const p of paths) {
        const d = p.getAttribute('d') ?? '';
        const nums = [...d.matchAll(/[MLCQ]\s*([-\d.]+)\s+([-\d.]+)/g)];
        for (const m of nums) {
          const x = Number(m[1]);
          const y = Number(m[2]);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      return { minX, maxX, minY, maxY };
    };

    const viewports: Array<{ name: string; w: number; h: number }> = [
      { name: 'Portrait 1024x1366', w: 1024, h: 1366 },
      { name: 'Landscape 1366x1024', w: 1366, h: 1024 },
      { name: 'Desktop 1440x900', w: 1440, h: 900 },
    ];

    for (const vp of viewports) {
      const container = makeSizedContainer(vp.w, vp.h);
      const layout = renderEtudeSvg(container, denseBbEtude, {
        ...DEFAULT_OPTIONS,
        densityPreset: 'auto',
      });

      // Never cram 4 dense 16th-note bars into one system
      expect(layout.barsPerSystem, vp.name).toBeLessThanOrEqual(3);

      const svg = container.querySelector('svg')!;
      const staves = Array.from(svg.querySelectorAll('.vf-stave'));
      const staveNotes = Array.from(svg.querySelectorAll('.vf-stavenote'));
      expect(staves.length, vp.name).toBe(12);

      // Bar 1 (index 0) right barline X from its stave lines
      const bar1Bounds = getPathBounds(staves[0]);
      const bar1LastNote = staveNotes[15]; // 16th event of Bar 1
      const bar1LastNoteBounds = getPathBounds(bar1LastNote);

      // Bar 1's 16th note MUST sit strictly left of Bar 1's right barline (ZERO overflow into Bar 2!)
      expect(bar1LastNoteBounds.maxX, `${vp.name} Bar 1 overflow`).toBeLessThan(bar1Bounds.maxX - 2);

      // Also verify Bar 2's first note starts strictly right of Bar 1's last note
      const bar2FirstNoteBounds = getPathBounds(staveNotes[16]);
      expect(bar2FirstNoteBounds.minX, `${vp.name} Bar 1->2 gap`).toBeGreaterThan(
        bar1LastNoteBounds.maxX + 4,
      );
    }
  });

  it('places fingerings strictly above above-note spiccato wedges with smooth beat-group alignment and zero horizontal grazing', () => {
    const events: VoiceEvent[] = Array.from({ length: 16 }, (_, eIdx) => ({
      index: eIdx,
      pitches: [
        eIdx % 2 === 0
          ? makePitch('a/5', 81, 'E', 3)
          : makePitch('f/5', 77, 'E', 1),
      ],
      duration: '16',
      articulation: 'spiccato',
      bowing: eIdx === 0 ? 'down' : undefined,
      ...(eIdx % 4 === 0 ? { position: 3 } : eIdx % 4 === 1 ? { position: 1 } : {}),
    }));

    const etude = makeStandardEtude({
      id: 'above-wedge-fingering-clearance',
      keySignature: 'Bb',
      measures: [{ index: 0, harmony: 'I', events }],
      slurs: [],
      hairpins: [],
    });

    const container = makeSizedContainer(1366, 1024);
    renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
    const svg = container.querySelector('svg')!;

    const noteEls = Array.from(svg.querySelectorAll('.vf-stavenote'));
    const fingeringEls = Array.from(svg.querySelectorAll('.vf-fingering')).map((el) => ({
      text: (el.textContent ?? '').trim(),
      x: Number(el.getAttribute('x') ?? 0),
      y: Number(el.getAttribute('y') ?? 0),
    }));
    expect(fingeringEls.length).toBeGreaterThan(0);

    // Every fingering must sit strictly ABOVE the visual top (including spiccato wedge!) of its note
    for (const f of fingeringEls) {
      let matchedNoteMinY = Infinity;
      for (const nEl of noteEls) {
        const paths = Array.from(nEl.querySelectorAll('path'));
        let nMinX = Infinity;
        let nMaxX = -Infinity;
        let nMinY = Infinity;
        for (const p of paths) {
          for (const m of (p.getAttribute('d') ?? '').matchAll(/[MLCQ]\s*([-\d.]+)\s+([-\d.]+)/g)) {
            const x = Number(m[1]);
            const y = Number(m[2]);
            if (x < nMinX) nMinX = x;
            if (x > nMaxX) nMaxX = x;
            if (y < nMinY) nMinY = y;
          }
        }
        if (f.x >= nMinX - 6 && f.x <= nMaxX + 6) {
          matchedNoteMinY = Math.min(matchedNoteMinY, nMinY);
        }
      }
      expect(matchedNoteMinY).toBeLessThan(Infinity);
      // Fingering baseline must sit strictly above the spiccato wedge top!
      expect(f.y).toBeLessThan(matchedNoteMinY - 4);
    }

    // No two adjacent fingerings should overlap horizontally at the same Y
    for (let i = 1; i < fingeringEls.length; i++) {
      const prev = fingeringEls[i - 1];
      const curr = fingeringEls[i];
      const sameRow = Math.abs(curr.y - prev.y) < 10;
      if (sameRow) {
        expect(curr.x - prev.x).toBeGreaterThan(7);
      }
    }
  });

  it('places below-staff cresc., mp, and leggiero strictly below low F#4 noteheads, accidentals, and downward wedges', () => {
    const events: VoiceEvent[] = [
      {
        index: 0,
        pitches: [makePitch('a/4', 69, 'A', 0)],
        duration: '16',
        articulation: 'spiccato',
        dynamic: 'mp',
        expressionText: 'leggiero',
      },
      {
        index: 1,
        pitches: [makePitch('f#/4', 66, 'D', 2)],
        duration: '16',
        articulation: 'spiccato',
      },
      {
        index: 2,
        pitches: [makePitch('g/4', 67, 'D', 3)],
        duration: '16',
        articulation: 'spiccato',
      },
      {
        index: 3,
        pitches: [makePitch('a/4', 69, 'A', 0)],
        duration: '16',
        articulation: 'spiccato',
      },
      {
        index: 4,
        pitches: [makePitch('a/4', 69, 'A', 0)],
        duration: '16',
        articulation: 'spiccato',
        expressionText: 'cresc.',
      },
      {
        index: 5,
        pitches: [makePitch('f#/4', 66, 'D', 2)],
        duration: '16',
        articulation: 'spiccato',
      },
      {
        index: 6,
        pitches: [makePitch('d/4', 62, 'D', 0)],
        duration: '16',
        articulation: 'spiccato',
      },
      {
        index: 7,
        pitches: [makePitch('a/4', 69, 'A', 0)],
        duration: '16',
        articulation: 'spiccato',
      },
      ...Array.from({ length: 8 }, (_, k): VoiceEvent => ({
        index: 8 + k,
        pitches: [makePitch('a/4', 69, 'A', 0)],
        duration: '16',
        articulation: 'spiccato',
      })),
    ];

    const etude = makeStandardEtude({
      id: 'low-cresc-clearance',
      keySignature: 'Bb',
      measures: [{ index: 0, harmony: 'I', events }],
      slurs: [],
      hairpins: [],
    });

    const container = makeSizedContainer(1366, 1024);
    renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
    const svg = container.querySelector('svg')!;

    // Measure lowest rendered Y of Event 1 (F#4 + wedge) and Event 6 (D4 + wedge)
    const noteEls = Array.from(svg.querySelectorAll('.vf-stavenote'));
    const maxNoteY = (el: Element): number => {
      let maxY = -Infinity;
      for (const p of el.querySelectorAll('path')) {
        for (const m of (p.getAttribute('d') ?? '').matchAll(/[MLCQ]\s*[-\d.]+\s+([-\d.]+)/g)) {
          const y = Number(m[1]);
          if (y > maxY) maxY = y;
        }
      }
      return maxY;
    };

    const fSharp4Bottom = maxNoteY(noteEls[1]);
    const d4Bottom = maxNoteY(noteEls[6]);

    const mpEl = svg.querySelector('.vf-dynamic');
    const exprEls = Array.from(svg.querySelectorAll('.vf-expression'));
    const leggieroEl = exprEls.find((e) => (e.textContent ?? '').trim() === 'leggiero');
    const crescEl = exprEls.find((e) => (e.textContent ?? '').trim() === 'cresc.');

    expect(mpEl).not.toBeNull();
    expect(leggieroEl).not.toBeNull();
    expect(crescEl).not.toBeNull();

    const mpY = Number(mpEl!.getAttribute('y') ?? 0);
    const leggieroY = Number(leggieroEl!.getAttribute('y') ?? 0);
    const crescY = Number(crescEl!.getAttribute('y') ?? 0);

    // Text baselines sit >= 12px below the lowest notehead/accidental/wedge in their horizontal span
    expect(mpY).toBeGreaterThanOrEqual(fSharp4Bottom + 12);
    expect(leggieroY).toBeGreaterThanOrEqual(mpY + 12);
    expect(crescY).toBeGreaterThanOrEqual(d4Bottom + 12);
  });

  it('supports page-fit 8..24 bar counts cleanly across Portrait, Landscape, and Desktop with zero orphan bars', () => {
    const barCounts = [8, 12, 16, 20, 24];
    const baseMeasures = makePoloDoubleStopEtude().measures;

    for (const count of barCounts) {
      const measures: Measure[] = Array.from({ length: count }, (_, idx) => ({
        ...baseMeasures[idx % baseMeasures.length],
        index: idx,
      }));
      const etude = makeStandardEtude({
        id: `page-fit-${count}`,
        style: 'polo',
        skillId: 'double_stops',
        measures,
        slurs: [],
        hairpins: [],
      });

      for (const [w, h] of [
        [1024, 1366],
        [1366, 1024],
        [1440, 900],
      ]) {
        const container = makeSizedContainer(w, h);
        const layout = renderEtudeSvg(container, etude, {
          ...DEFAULT_OPTIONS,
          densityPreset: 'auto',
        });
        expect(layout.systems.flat()).toHaveLength(count);
        expect(Math.min(...layout.systems.map((r) => r.length))).toBeGreaterThanOrEqual(2);
        expect(container.querySelectorAll('svg .vf-stave').length).toBe(count);
      }
    }
  });

  it('clears below-staff slurs when placing dynamics below stems-up phrases', () => {
    const events: VoiceEvent[] = [
      { index: 0, pitches: [makePitch('g/4', 67, 'D', 3)], duration: 'q', dynamic: 'p' },
      { index: 1, pitches: [makePitch('e/4', 64, 'D', 1)], duration: 'q' },
      { index: 2, pitches: [makePitch('d/4', 62, 'D', 0)], duration: 'q' },
      { index: 3, pitches: [makePitch('g/4', 67, 'D', 3)], duration: 'q' },
    ];
    const etude = makeStandardEtude({
      id: 'below-slur-dynamic-clearance',
      keySignature: 'G',
      measures: [{ index: 0, harmony: 'I', events }],
      slurs: [{ startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 3 }],
      hairpins: [],
    });

    const container = makeSizedContainer(1024, 768);
    renderEtudeSvg(container, etude, DEFAULT_OPTIONS);
    const svg = container.querySelector('svg')!;
    const slurPath = svg.querySelector('path.vf-slur-curve');
    const dynEl = svg.querySelector('.vf-dynamic');
    expect(slurPath).not.toBeNull();
    expect(dynEl).not.toBeNull();

    const coords = Array.from(
      (slurPath!.getAttribute('d') ?? '').matchAll(/[-\d.]+\s+([-\d.]+)/g),
    ).map((m) => Number(m[1]));
    const slurMaxY = Math.max(...coords);
    const dynBaselineY = Number(dynEl!.getAttribute('y') ?? 0);
    // Dynamic baseline sits strictly below the downward slur control points
    expect(dynBaselineY).toBeGreaterThan(slurMaxY - 4);
  });

  it('engraves tapered per-pitch ties (.vf-pitch-tie) for oblique double-stop anchors and cross-system ties', () => {
    const measures: Measure[] = [
      {
        index: 0,
        harmony: 'I',
        events: [
          {
            index: 0,
            duration: 'h',
            bowing: 'down',
            isAnchorHeld: 'low',
            pitches: [
              makePitch('f#/4', 66, 'D', 2, { tieToNext: true }),
              makePitch('b/4', 71, 'A', 1),
            ],
          },
          {
            index: 1,
            duration: 'h',
            bowing: 'up',
            pitches: [
              makePitch('f#/4', 66, 'D', 2),
              makePitch('d/5', 74, 'A', 3, { tieToNext: true }),
            ],
          },
        ],
      },
      {
        index: 1,
        harmony: 'V7',
        events: [
          {
            index: 0,
            duration: 'h',
            pitches: [
              makePitch('g/4', 67, 'D', 3),
              makePitch('d/5', 74, 'A', 3),
            ],
          },
          {
            index: 1,
            duration: 'h',
            pitches: [
              makePitch('f#/4', 66, 'D', 2),
              makePitch('c#/5', 73, 'A', 2, { tieToNext: true }),
            ],
          },
        ],
      },
      {
        index: 2,
        harmony: 'I',
        events: [
          {
            index: 0,
            duration: 'w',
            pitches: [
              makePitch('d/4', 62, 'D', 0),
              makePitch('c#/5', 73, 'A', 2),
            ],
          },
        ],
      },
      {
        index: 3,
        harmony: 'I',
        events: [
          {
            index: 0,
            duration: 'w',
            pitches: [makePitch('d/4', 62, 'D', 0), makePitch('a/4', 69, 'A', 0)],
          },
        ],
      },
    ];

    const etude = makeStandardEtude({
      id: 'oblique-and-cross-system-ties',
      style: 'polo',
      skillId: 'crossed_double_stops',
      keySignature: 'D',
      measures,
      slurs: [],
      hairpins: [],
    });

    // Compact width forces 2 bars per system so bar 1 -> bar 2 crosses a system break!
    const container = makeSizedContainer(420, 800);
    const layout = renderEtudeSvg(container, etude, {
      ...DEFAULT_OPTIONS,
      densityPreset: 'compact',
    });

    const svg = container.querySelector('svg')!;
    const tieGroups = svg.querySelectorAll('g.vf-pitch-tie');
    const tiePaths = svg.querySelectorAll('path.vf-tie-curve');
    // At least: 1 intra-bar tie (m0:0->m0:1), 1 cross-bar tie (m0:1->m1:0), and 2 cross-system stubs (m1:1 -> m2:0) if 2 bars/sys
    expect(tieGroups.length).toBeGreaterThanOrEqual(3);
    expect(tiePaths.length).toBe(tieGroups.length);
    if (layout.systems.length >= 2 && layout.systems[0].length === 2) {
      // Cross-system tie splits into outgoing stub + incoming stub -> 4 total paths
      expect(tiePaths.length).toBe(4);
    }
  });
});

