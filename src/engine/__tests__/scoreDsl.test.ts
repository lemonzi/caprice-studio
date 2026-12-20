import { describe, expect, it } from 'vitest';
import { compileCompactBars } from '../scoreDsl';
import { validateAndRepairEtude, validateEtude } from '../validator';
import type { Etude, WorkoutPlan } from '../../types/etude';

function makePlan(overrides: Partial<WorkoutPlan> = {}): WorkoutPlan {
  return {
    skillId: 'bowing',
    archetypeId: 'bow_detache_martele',
    style: 'kreutzer',
    targetLevel: 5,
    barCount: 4,
    keySignature: 'D',
    timeSignature: { beats: 4, beatValue: 4 },
    tempoBpm: 92,
    physicalState: 'fresh',
    lhStrain: 2,
    rhStrain: 3,
    maxPosition: 4,
    spanScale: 1.0,
    pedagogicalDirectives: ['Clean détaché tone'],
    recentFrictionTags: [],
    seed: 101,
    ...overrides,
  };
}

function wrapCompiledAsEtude(
  plan: WorkoutPlan,
  bars: string[],
  overrides: Partial<Etude> = {},
): Etude {
  const compiled = compileCompactBars(bars, {
    keySignature: plan.keySignature,
    timeSignature: plan.timeSignature,
    skillId: plan.skillId,
    archetypeId: plan.archetypeId,
    level: plan.targetLevel,
    maxPosition: plan.maxPosition,
    spanScale: plan.spanScale,
    tempoBpm: plan.tempoBpm,
    physicalState: plan.physicalState,
  });

  return {
    id: 'dsl_test_etude',
    title: 'Sunlight Study in D Major',
    style: plan.style,
    skillId: plan.skillId,
    archetypeId: plan.archetypeId,
    difficulty: plan.targetLevel,
    keySignature: plan.keySignature,
    timeSignature: plan.timeSignature,
    tempoBpm: plan.tempoBpm,
    tempoMarking: 'Allegro moderato',
    measures: compiled.measures,
    slurs: compiled.slurs,
    hairpins: compiled.hairpins,
    physicalLoad: 'medium',
    lhStrain: plan.lhStrain,
    rhStrain: plan.rhStrain,
    coachingNote: 'Keep the bow poised near the middle.',
    practiceFocus: ['Resonant tone'],
    source: 'llm',
    createdAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('scoreDsl.ts — Compact Violin Bar DSL & Pedagogy-First Fingering Compiler', () => {
  it('parses harmonies, inline slurs (including cross-bar), hairpins, dynamics, bowings, articulations, and rests', () => {
    const compiled = compileCompactBars(
      [
        'I | !mf {cantabile} dn (D4:2 F#4:2) [cresc] A4:2. B4:2\' / (A4:4 G4:4',
        'V7 | F#4:4) [/cresc] !f up E4:4> R:4 [dim] A4:4- [/dim]',
      ],
      {
        keySignature: 'D',
        timeSignature: { beats: 4, beatValue: 4 },
        level: 4,
        tempoBpm: 92,
      },
    );

    expect(compiled.parseWarnings).toEqual([]);
    expect(compiled.measures).toHaveLength(2);
    expect(compiled.measures[0].harmony).toBe('I');
    expect(compiled.measures[1].harmony).toBe('V7');

    const m0 = compiled.measures[0].events;
    expect(m0).toHaveLength(6);
    expect(m0[0].dynamic).toBe('mf');
    expect(m0[0].expressionText).toBe('cantabile');
    expect(m0[0].bowing).toBe('down');
    expect(m0[2].articulation).toBe('staccato');
    expect(m0[3].articulation).toBe('spiccato');
    expect(m0[4].breakBeam).toBe(true);

    const m1 = compiled.measures[1].events;
    expect(m1).toHaveLength(4);
    expect(m1[1].dynamic).toBe('f');
    expect(m1[1].bowing).toBe('up');
    expect(m1[1].articulation).toBe('accent');
    expect(m1[2].isRest).toBe(true);
    expect(m1[2].pitches).toEqual([]);
    expect(m1[3].articulation).toBe('tenuto');

    // Slurs: intra-bar (0:0..0:1) AND cross-bar (0:4..1:0)
    expect(compiled.slurs).toEqual([
      { startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 1 },
      { startMeasure: 0, startEvent: 4, endMeasure: 1, endEvent: 0 },
    ]);

    // Hairpins: cross-bar cresc (0:2..1:0)
    expect(
      compiled.hairpins.some((h) => h.type === 'cresc' && h.startMeasure === 0 && h.endMeasure === 1),
    ).toBe(true);
  });

  it('preserves explicit composer pedagogical fingerings verbatim (bariolage @A4 vs @E0, shifts @1-3, extensions @+4, {sul G})', () => {
    const compiled = compileCompactBars(
      [
        // Bariolage E5 alternating A4 and open E0 must NEVER be overwritten!
        'I | !mf dn E5:2@A4 E5:2@E0 E5:2@A4 E5:2@E0 [III] F#5:4@A1-3 G#5:4@A+4',
        // Explicit {sul G} forces G-string realization for higher pitches (D4/E4/F4/G4)
        'IV | {sul G} D4:4 E4:4 F4:4 G4:4',
      ],
      {
        keySignature: 'A',
        timeSignature: { beats: 4, beatValue: 4 },
        skillId: 'bowing',
        archetypeId: 'bow_bariolage',
        level: 6,
        tempoBpm: 96,
        maxPosition: 4,
      },
    );

    const m0 = compiled.measures[0].events;
    // Bariolage E5 pairs: A:4, E:0, A:4, E:0
    expect(m0[0].pitches[0].string).toBe('A');
    expect(m0[0].pitches[0].finger).toBe(4);
    expect(m0[1].pitches[0].string).toBe('E');
    expect(m0[1].pitches[0].finger).toBe(0);
    expect(m0[2].pitches[0].string).toBe('A');
    expect(m0[2].pitches[0].finger).toBe(4);
    expect(m0[3].pitches[0].string).toBe('E');
    expect(m0[3].pitches[0].finger).toBe(0);

    // Explicit guide-finger shift @1-3 and high-4 extension @+4
    expect(m0[4].position).toBe(3);
    expect(m0[4].pitches[0].finger).toBe(3);
    expect(m0[4].pitches[0].shiftFromFinger).toBe(1);
    expect(m0[5].pitches[0].finger).toBe(4);
    expect(m0[5].pitches[0].extension).toBe('high');

    // {sul G} directive puts all notes in bar 2 on the G string
    const m1 = compiled.measures[1].events;
    expect(m1[0].stringDirective).toBe('sul G');
    for (const ev of m1) {
      expect(ev.pitches[0].string).toBe('G');
    }
  });

  it('fills unmarked notes smoothly around explicit position/finger anchors without snapping back to 1st position', () => {
    const compiled = compileCompactBars(
      [
        // Anchor D5 on A string with finger 1 in 3rd position; following unmarked E5, F#5, G5 should stay smoothly in pos 3 on A string!
        'I | [III] D5:4@A1 E5:4 F#5:4 G5:4',
      ],
      {
        keySignature: 'D',
        timeSignature: { beats: 4, beatValue: 4 },
        skillId: 'shifting',
        level: 5,
        tempoBpm: 84,
        maxPosition: 4,
      },
    );

    const events = compiled.measures[0].events;
    expect(events[0].pitches[0]).toMatchObject({ string: 'A', finger: 1 });
    expect(events[1].pitches[0]).toMatchObject({ string: 'A', finger: 2 });
    expect(events[2].pitches[0]).toMatchObject({ string: 'A', finger: 3 });
    expect(events[3].pitches[0]).toMatchObject({ string: 'A', finger: 4 });
  });

  it('supports per-pitch oblique ties (~), marks isAnchorHeld, preserves tied (string, finger) continuity, and normalizes unisons', () => {
    const plan = makePlan({
      skillId: 'crossed_double_stops',
      archetypeId: 'cds_anchor_crossing',
      style: 'polo',
      targetLevel: 6,
      keySignature: 'G',
      timeSignature: { beats: 3, beatValue: 4 },
      tempoBpm: 72,
      barCount: 2,
    });

    const etude = wrapCompiledAsEtude(plan, [
      // Oblique anchor crossing: D4+4 (F#4) held across beats 1->2 while A string moves B4(1) -> D5(3)
      'I | !mp dn F#4~:4+B4:4@D2+A1 F#4:4+D5:4@D2+A3 G4:4+B4:4@D3+A1x',
      // Unison A4+A4 with @4+0 and @0+4 both normalize cleanly to D:4 + A:0
      'I | A4+A4:4@4+0 A4+A4:4@0+4 G3+D4+B4:4@G0+D0+A1',
    ]);

    const m0 = etude.measures[0].events;
    expect(m0[0].pitches[0].tieToNext).toBe(true);
    expect(m0[0].pitches[1].tieToNext).toBeUndefined();
    expect(m0[0].isAnchorHeld).toBe('low');
    expect(m0[0].pitches[0]).toMatchObject({ string: 'D', finger: 2 });
    expect(m0[1].pitches[0]).toMatchObject({ string: 'D', finger: 2 });
    expect(m0[2].pitches[0].crossed).toBe(true);
    expect(m0[2].pitches[1].crossed).toBe(true);

    // Unison normalization: D string finger 4 + A string open 0
    const m1 = etude.measures[1].events;
    expect(m1[0].pitches).toEqual([
      expect.objectContaining({ string: 'D', finger: 4 }),
      expect.objectContaining({ string: 'A', finger: 0 }),
    ]);
    expect(m1[1].pitches).toEqual([
      expect.objectContaining({ string: 'D', finger: 4 }),
      expect.objectContaining({ string: 'A', finger: 0 }),
    ]);

    // Compiled Polo study passes full biomechanical validation with zero errors and zero destructive repairs
    const check = validateEtude(etude);
    expect(check.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(check.valid).toBe(true);

    const repaired = validateAndRepairEtude(etude);
    expect(repaired.valid).toBe(true);
    expect(repaired.destructiveRepairCount).toBe(0);
  });

  it('respects maxPosition constraints when filling unspecified notes', () => {
    const compiled = compileCompactBars(
      ['I | A4:4 B4:4 C#5:4 D5:4', 'V7 | E5:4 F#5:4 G#5:4 A5:4'],
      {
        keySignature: 'A',
        timeSignature: { beats: 4, beatValue: 4 },
        level: 4,
        tempoBpm: 84,
        maxPosition: 3,
        physicalState: 'left_hand_recovery',
      },
    );

    const etude = wrapCompiledAsEtude(
      makePlan({ keySignature: 'A', barCount: 2, maxPosition: 3, targetLevel: 4 }),
      ['I | A4:4 B4:4 C#5:4 D5:4', 'V7 | E5:4 F#5:4 G#5:4 A5:4'],
    );
    const report = validateEtude(etude, { maxPosition: 3, forbidDoubleStops: true });
    expect(report.valid).toBe(true);
    expect(compiled.measures[1].events[3].pitches[0].string).toBe('E');
  });
});
