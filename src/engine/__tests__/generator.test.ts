import { describe, expect, it } from 'vitest';
import {
  ALL_SKILL_IDS,
  type PhysicalState,
  type SkillId,
  type TimeSignature,
  type WorkoutPlan,
} from '../../types/etude';
import { generateAlgorithmicEtude, mulberry32 } from '../generator';
import { KREUTZER2_PATTERNS, getKeySpec } from '../patterns';
import { validateEtude } from '../validator';
import { durationToTicks, measureCapacityTicks } from '../violinTheory';

function makePlan(overrides: Partial<WorkoutPlan> = {}): WorkoutPlan {
  const skillId: SkillId = overrides.skillId ?? 'bowing';
  const defaultArchetypeBySkill: Record<SkillId, string> = {
    shifting: 'shift_old_finger',
    arpeggios: 'arp_triad_3_4str',
    double_stops: 'polo_cantabile_sixths',
    crossed_double_stops: 'cds_sixths_swap',
    bowing: 'bow_kreutzer2_perms',
    agility: 'agil_melodic_frames',
  };
  const defaultMeterBySkill: Record<SkillId, TimeSignature> = {
    shifting: { beats: 4, beatValue: 4 },
    arpeggios: { beats: 6, beatValue: 8 },
    double_stops: { beats: 3, beatValue: 4 },
    crossed_double_stops: { beats: 3, beatValue: 4 },
    bowing: { beats: 4, beatValue: 4 },
    agility: { beats: 4, beatValue: 4 },
  };
  const level = overrides.targetLevel ?? 5;
  return {
    skillId,
    archetypeId: overrides.archetypeId ?? defaultArchetypeBySkill[skillId],
    bowingPatternId: overrides.bowingPatternId,
    style:
      overrides.style ??
      (skillId === 'double_stops' || skillId === 'crossed_double_stops' ? 'polo' : 'kreutzer'),
    targetLevel: level,
    barCount: overrides.barCount ?? 12,
    keySignature: overrides.keySignature ?? 'G',
    timeSignature: overrides.timeSignature ?? defaultMeterBySkill[skillId],
    tempoBpm: overrides.tempoBpm ?? (skillId.includes('double_stops') ? 74 : 96),
    physicalState: overrides.physicalState ?? 'fresh',
    lhStrain: overrides.lhStrain ?? 3,
    rhStrain: overrides.rhStrain ?? 3,
    maxPosition: overrides.maxPosition ?? Math.min(10, Math.max(1, Math.round(level))),
    spanScale: overrides.spanScale ?? 1.0,
    pedagogicalDirectives: overrides.pedagogicalDirectives ?? ['Melodic Kreutzer/Polo workout'],
    recentFrictionTags: overrides.recentFrictionTags ?? [],
    seed: overrides.seed ?? 42,
  };
}

describe('mulberry32 deterministic PRNG', () => {
  it('produces identical sequences for identical seeds and distinct sequences for different seeds', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const c = mulberry32(99999);

    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    const seqC = Array.from({ length: 10 }, () => c());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('Full 6 Skills × 5 Levels × 3 Bar Counts Matrix (90 Etudes)', () => {
  const levels = [1, 3, 5, 7, 10] as const;
  const barCounts = [8, 12, 16] as const;
  const keys = ['G', 'D', 'A', 'C', 'Dm', 'Em', 'Bb', 'F', 'Gm', 'E'] as const;

  it('passes validateEtude() with ZERO errors, exact tick sums, harmonic motion, tonic cadences, and <15ms avg speed', () => {
    let seed = 100;
    let totalGenerated = 0;
    const t0 = performance.now();

    for (const skillId of ALL_SKILL_IDS) {
      for (const level of levels) {
        for (const barCount of barCounts) {
          seed += 17;
          const keySignature = keys[(seed + level) % keys.length];
          const plan = makePlan({
            skillId,
            targetLevel: level,
            barCount,
            keySignature,
            seed,
          });

          const etude = generateAlgorithmicEtude(plan);
          totalGenerated++;

          // 1. Zero validation errors
          const report = validateEtude(etude);
          const errors = report.issues.filter((i) => i.severity === 'error');
          expect(
            errors,
            `Failed for ${skillId} L${level} ${barCount}m in ${keySignature}: ${errors.map((e) => `${e.code}: ${e.message}`).join('; ')}`,
          ).toHaveLength(0);
          expect(report.valid).toBe(true);

          // 2. Exact measure count & exact 16th-note tick sum per measure
          expect(etude.measures).toHaveLength(barCount);
          const expectedCap = measureCapacityTicks(etude.timeSignature);
          for (const m of etude.measures) {
            const sum = m.events.reduce(
              (acc, ev) => acc + durationToTicks(ev.duration, ev.dotted),
              0,
            );
            expect(sum).toBe(expectedCap);
          }

          // 3. Harmonic progression variety (Gate M0 Anti-Ševčík: active chord motion!)
          const harmonies = etude.measures.map((m) => m.harmony).filter(Boolean);
          expect(harmonies).toHaveLength(barCount);
          expect(new Set(harmonies).size).toBeGreaterThanOrEqual(4);

          // 4. Clean tonic cadence on final measure Beat 1
          const finalEv = etude.measures[barCount - 1].events[0];
          expect(finalEv.isRest).not.toBe(true);
          expect(finalEv.pitches.length).toBeGreaterThanOrEqual(1);
          const tonicPc = getKeySpec(etude.keySignature).tonicPc;
          const hasTonic = finalEv.pitches.some((p) => ((p.midi % 12) + 12) % 12 === tonicPc);
          expect(hasTonic).toBe(true);

          // 5. Musical phrasing: opening dynamic, opening down-bow, >=2 expression/dynamic marks
          expect(etude.measures[0].events[0].dynamic).toBeDefined();
          expect(etude.measures[0].events[0].bowing).toBe('down');
          const dynamicCount = etude.measures.reduce(
            (acc, m) => acc + m.events.filter((ev) => Boolean(ev.dynamic)).length,
            0,
          );
          expect(dynamicCount + etude.hairpins.length).toBeGreaterThanOrEqual(3);

          // 6. Anti-Ševčík check: never repeat an identical pitch sequence verbatim for 3+ consecutive bars
          const barSignatures = etude.measures.slice(0, barCount - 1).map((m) =>
            m.events
              .flatMap((ev) => ev.pitches.map((p) => p.midi))
              .join(','),
          );
          let maxConsecutiveIdentical = 1;
          let run = 1;
          for (let i = 1; i < barSignatures.length; i++) {
            if (barSignatures[i] === barSignatures[i - 1]) {
              run++;
              maxConsecutiveIdentical = Math.max(maxConsecutiveIdentical, run);
            } else {
              run = 1;
            }
          }
          expect(
            maxConsecutiveIdentical,
            `Anti-Sevcik repeat in ${skillId} L${level} ${barCount}m ${keySignature}: ${barSignatures.join(' | ')}`,
          ).toBeLessThanOrEqual(2);
        }
      }
    }

    const elapsedMs = performance.now() - t0;
    const avgMs = elapsedMs / totalGenerated;
    expect(totalGenerated).toBe(90);
    expect(avgMs).toBeLessThan(15);
  });
});

describe('Deterministic Seeded Reproducibility', () => {
  it('generates identical notation for identical seed and distinct variations for different seeds', () => {
    const planA = makePlan({ skillId: 'shifting', targetLevel: 5, keySignature: 'D', seed: 777 });
    const planB = makePlan({ skillId: 'shifting', targetLevel: 5, keySignature: 'D', seed: 777 });
    const planC = makePlan({ skillId: 'shifting', targetLevel: 5, keySignature: 'D', seed: 888 });

    const a = generateAlgorithmicEtude(planA);
    const b = generateAlgorithmicEtude(planB);
    const c = generateAlgorithmicEtude(planC);

    expect(a.measures).toEqual(b.measures);
    expect(a.slurs).toEqual(b.slurs);
    expect(a.hairpins).toEqual(b.hairpins);
    expect(a.tempoMarking).toBe(b.tempoMarking);
    expect(a.id).toBe(b.id);
    expect(a.id).not.toBe(c.id);
  });
});

describe('Kreutzer #2 Bowing Permutations & Bariolage', () => {
  it('generates all 12 canonical Kreutzer #2 bowing permutations cleanly', () => {
    for (let i = 0; i < KREUTZER2_PATTERNS.length; i++) {
      const pattern = KREUTZER2_PATTERNS[i];
      const plan = makePlan({
        skillId: 'bowing',
        archetypeId: 'bow_kreutzer2_perms',
        bowingPatternId: pattern.id,
        targetLevel: Math.max(pattern.minLevel, 6),
        keySignature: i % 2 === 0 ? 'G' : 'D',
        barCount: 12,
        seed: 500 + i,
      });

      const etude = generateAlgorithmicEtude(plan);
      const report = validateEtude(etude);
      expect(report.valid, `Pattern ${pattern.id} invalid`).toBe(true);
      expect(etude.bowingPatternId).toBe(pattern.id);
      if (pattern.slurGroups.some((g) => g >= 2)) {
        expect(etude.slurs.length).toBeGreaterThan(0);
      }
    }
  });

  it('generates authentic Kreutzer #13 bariolage alternating stopped 4th finger and open string', () => {
    const plan = makePlan({
      skillId: 'bowing',
      archetypeId: 'bow_bariolage',
      targetLevel: 5,
      keySignature: 'D',
      barCount: 12,
      seed: 613,
    });
    const etude = generateAlgorithmicEtude(plan);
    const report = validateEtude(etude);
    expect(report.valid).toBe(true);

    const allPitches = etude.measures.flatMap((m) => m.events.flatMap((ev) => ev.pitches));
    const hasOpen = allPitches.some((p) => p.finger === 0);
    const hasStopped4 = allPitches.some((p) => p.finger === 4);
    expect(hasOpen).toBe(true);
    expect(hasStopped4).toBe(true);
    expect(etude.title).toContain('Bariolage');
  });

  it('produces a lush, melodic low-LH-strain bowing study when physicalState === left_hand_recovery', () => {
    const plan = makePlan({
      skillId: 'bowing',
      archetypeId: 'bow_string_cross_slurs',
      targetLevel: 6,
      keySignature: 'G',
      physicalState: 'left_hand_recovery' as PhysicalState,
      maxPosition: 3,
      spanScale: 0.85,
      lhStrain: 4,
      rhStrain: 3,
      seed: 911,
    });
    const etude = generateAlgorithmicEtude(plan);
    const report = validateEtude(etude);
    expect(report.valid).toBe(true);
    expect(etude.lhStrain).toBeLessThanOrEqual(2);
    expect(etude.subtitle).toContain('LH Recovery');

    for (const m of etude.measures) {
      for (const ev of m.events) {
        if (ev.position !== undefined) {
          expect(ev.position).toBeLessThanOrEqual(3);
        }
        // Single-note relaxed melody (no heavy double stops during LH recovery)
        expect(ev.pitches.length).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('Enrico Polo Crossed-Finger Double Stops', () => {
  const cases: Array<{ archetypeId: string; level: number; expectedType: string }> = [
    { archetypeId: 'cds_anchor_crossing', level: 4, expectedType: 'anchor_crossing' },
    { archetypeId: 'cds_thirds_interlock', level: 6, expectedType: 'interlock_3rds' },
    { archetypeId: 'cds_sixths_swap', level: 6, expectedType: 'shared_finger_swap' },
    { archetypeId: 'cds_polo_two_voice', level: 8, expectedType: 'shared_finger_swap' },
  ];

  for (const tc of cases) {
    it(`generates authentic Polo ${tc.archetypeId} at L${tc.level} with crossed metadata & zero errors`, () => {
      const plan = makePlan({
        skillId: 'crossed_double_stops',
        archetypeId: tc.archetypeId,
        targetLevel: tc.level,
        keySignature: 'G',
        timeSignature: { beats: 3, beatValue: 4 },
        barCount: 12,
        tempoBpm: 72,
        seed: 2025 + tc.level,
      });

      const etude = generateAlgorithmicEtude(plan);
      const report = validateEtude(etude);
      expect(report.valid).toBe(true);
      expect(report.issues.filter((i) => i.severity === 'error')).toHaveLength(0);

      const doubleStopEvents = etude.measures.flatMap((m) =>
        m.events.filter((ev) => ev.pitches.length === 2),
      );
      expect(doubleStopEvents.length).toBeGreaterThanOrEqual(20);

      const crossedPitches = doubleStopEvents.flatMap((ev) =>
        ev.pitches.filter((p) => p.crossed === true),
      );
      expect(crossedPitches.length).toBeGreaterThan(0);

      const hasExpectedCrossingType = doubleStopEvents.some(
        (ev) => ev.crossingType === tc.expectedType,
      );
      expect(hasExpectedCrossingType).toBe(true);
    });
  }

  it('gracefully adapts crossed_double_stops at Level 1 to Polo Book 1 open-string oblique crossings', () => {
    const plan = makePlan({
      skillId: 'crossed_double_stops',
      archetypeId: 'cds_anchor_crossing',
      targetLevel: 1,
      keySignature: 'G',
      barCount: 8,
      seed: 101,
    });
    const etude = generateAlgorithmicEtude(plan);
    const report = validateEtude(etude);
    expect(report.valid).toBe(true);

    // Every L1 double stop has at least one open string (finger === 0)
    for (const m of etude.measures) {
      for (const ev of m.events) {
        if (ev.pitches.length === 2) {
          expect(ev.pitches.some((p) => p.finger === 0)).toBe(true);
        }
      }
    }
  });
});

describe('All Remaining Archetypes, Minor Leading Tones & All Meters', () => {
  const archetypeMatrix: Array<{ skillId: SkillId; archetypeId: string; level: number; key: string }> = [
    { skillId: 'shifting', archetypeId: 'shift_same_finger', level: 4, key: 'D' },
    { skillId: 'shifting', archetypeId: 'shift_new_finger', level: 5, key: 'A' },
    { skillId: 'shifting', archetypeId: 'shift_half_whole', level: 4, key: 'F' },
    { skillId: 'shifting', archetypeId: 'shift_leap', level: 7, key: 'Dm' },
    { skillId: 'shifting', archetypeId: 'shift_string_cross', level: 5, key: 'Em' },
    { skillId: 'arpeggios', archetypeId: 'arp_triad_2str', level: 2, key: 'C' },
    { skillId: 'arpeggios', archetypeId: 'arp_dom7_dim7', level: 6, key: 'Gm' },
    { skillId: 'arpeggios', archetypeId: 'arp_harmonic_cycle', level: 7, key: 'Am' },
    { skillId: 'arpeggios', archetypeId: 'arp_kreutzer_12', level: 8, key: 'D' },
    { skillId: 'double_stops', archetypeId: 'polo_drone_melody', level: 2, key: 'G' },
    { skillId: 'double_stops', archetypeId: 'polo_cantabile_thirds', level: 5, key: 'D' },
    { skillId: 'double_stops', archetypeId: 'ds_octaves_1_4', level: 7, key: 'A' },
    { skillId: 'double_stops', archetypeId: 'ds_unisons', level: 7, key: 'G' },
    { skillId: 'double_stops', archetypeId: 'ds_tenths', level: 9, key: 'D' },
    { skillId: 'double_stops', archetypeId: 'ds_fingered_octaves', level: 10, key: 'G' },
    { skillId: 'bowing', archetypeId: 'bow_detache_martele', level: 4, key: 'C' },
    { skillId: 'bowing', archetypeId: 'bow_hooked_staccato', level: 5, key: 'Bb' },
    { skillId: 'bowing', archetypeId: 'bow_spiccato', level: 6, key: 'A' },
    { skillId: 'agility', archetypeId: 'agil_melodic_frames', level: 4, key: 'G' },
    { skillId: 'agility', archetypeId: 'agil_trill_etude', level: 5, key: 'D' },
    { skillId: 'agility', archetypeId: 'agil_chromatic', level: 6, key: 'Em' },
    { skillId: 'agility', archetypeId: 'agil_extensions', level: 6, key: 'A' },
    { skillId: 'agility', archetypeId: 'agil_ds_trills', level: 9, key: 'G' },
  ];

  it('validates every Kreutzer & Polo archetype cleanly across keys', () => {
    for (let i = 0; i < archetypeMatrix.length; i++) {
      const tc = archetypeMatrix[i];
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: tc.skillId,
          archetypeId: tc.archetypeId,
          targetLevel: tc.level,
          keySignature: tc.key,
          seed: 3000 + i,
        }),
      );
      const report = validateEtude(etude);
      expect(
        report.valid,
        `Archetype ${tc.archetypeId} (${tc.key} L${tc.level}) failed: ${report.issues
          .filter((x) => x.severity === 'error')
          .map((x) => x.message)
          .join('; ')}`,
      ).toBe(true);
    }
  });

  it('spells raised harmonic-minor leading tones cleanly on dominant cadence bars (e.g. C# in Dm)', () => {
    const etude = generateAlgorithmicEtude(
      makePlan({
        skillId: 'arpeggios',
        archetypeId: 'arp_triad_3_4str',
        targetLevel: 5,
        keySignature: 'Dm',
        barCount: 12,
        seed: 444,
      }),
    );
    const penult = etude.measures[etude.measures.length - 2];
    expect(penult.harmony).toBe('V7');
    const vexKeys = penult.events.flatMap((ev) => ev.pitches.map((p) => p.vexKey));
    // Leading tone in Dm is C# (never Db!)
    expect(vexKeys.some((k) => k.startsWith('c#/'))).toBe(true);
    expect(vexKeys.some((k) => k.startsWith('db/'))).toBe(false);
  });

  it('supports all canonical meters (4/4, 3/4, 6/8, 2/4) across all 6 skills', () => {
    const meters: TimeSignature[] = [
      { beats: 4, beatValue: 4 },
      { beats: 3, beatValue: 4 },
      { beats: 6, beatValue: 8 },
      { beats: 2, beatValue: 4 },
    ];
    let seed = 8000;
    for (const skillId of ALL_SKILL_IDS) {
      for (const ts of meters) {
        seed++;
        const etude = generateAlgorithmicEtude(
          makePlan({
            skillId,
            targetLevel: 5,
            timeSignature: ts,
            barCount: 8,
            seed,
          }),
        );
        const report = validateEtude(etude);
        expect(report.valid, `${skillId} in ${ts.beats}/${ts.beatValue}`).toBe(true);
        const cap = measureCapacityTicks(ts);
        for (const m of etude.measures) {
          const ticks = m.events.reduce(
            (acc, ev) => acc + durationToTicks(ev.duration, ev.dotted),
            0,
          );
          expect(ticks).toBe(cap);
        }
      }
    }
  });
});

describe('Adaptive WorkoutPlan -> Generator Integration', () => {
  it('generates valid, varied etudes directly from adaptive selectNextWorkoutPlan() across focus modes and LH recovery', async () => {
    const { createDefaultProfile } = await import('../storage');
    const {
      applyManualFocusMode,
      applyManualPhysicalState,
      createInitialSession,
      recordFeedback,
      selectNextWorkoutPlan,
    } = await import('../adaptive');

    let profile = createDefaultProfile('solid_returning');
    let session = createInitialSession();

    // 6 Auto Mix turns
    for (let i = 0; i < 6; i++) {
      const plan = selectNextWorkoutPlan(profile, session, { seed: 9000 + i });
      const etude = generateAlgorithmicEtude(plan);
      const report = validateEtude(etude);
      expect(report.valid, `Auto Mix turn ${i} (${plan.skillId}/${plan.archetypeId})`).toBe(true);
      const updated = recordFeedback(profile, session, etude, 'just_right', []);
      profile = updated.profile;
      session = updated.session;
    }

    // Polo Crossed-Finger focus
    session = applyManualFocusMode(session, 'polo_crossed');
    const poloPlan = selectNextWorkoutPlan(profile, session, { seed: 9100 });
    const poloEtude = generateAlgorithmicEtude(poloPlan);
    expect(validateEtude(poloEtude).valid).toBe(true);
    expect(poloEtude.skillId).toBe('crossed_double_stops');

    // Left-hand recovery override
    session = applyManualPhysicalState(session, 'left_hand_recovery');
    const recPlan = selectNextWorkoutPlan(profile, session, { seed: 9200 });
    const recEtude = generateAlgorithmicEtude(recPlan);
    expect(validateEtude(recEtude).valid).toBe(true);
    expect(recEtude.lhStrain).toBeLessThanOrEqual(2);
  });
});

describe('Wave 3 Musicality Audit Regression Suite', () => {
  it('verifies every pitch in the final cadence measure belongs to the tonic triad across major & minor keys', () => {
    const keys = ['Bb', 'F', 'Eb', 'G', 'D', 'A', 'C', 'Gm', 'Dm', 'Am', 'Em', 'Cm'] as const;
    const skills: SkillId[] = ['double_stops', 'crossed_double_stops', 'bowing', 'shifting', 'arpeggios', 'agility'];
    let seed = 11000;

    for (const keySig of keys) {
      const key = getKeySpec(keySig);
      const tonicTriad = new Set([
        key.tonicPc,
        (key.tonicPc + (key.isMinor ? 3 : 4)) % 12,
        (key.tonicPc + 7) % 12,
      ]);

      for (const skillId of skills) {
        seed += 7;
        const etude = generateAlgorithmicEtude(
          makePlan({ skillId, keySignature: keySig, targetLevel: 5, barCount: 12, seed }),
        );
        const finalBar = etude.measures[etude.measures.length - 1];
        const finalPitches = finalBar.events.flatMap((ev) => ev.pitches);
        expect(finalPitches.length).toBeGreaterThanOrEqual(1);
        for (const p of finalPitches) {
          const pc = ((p.midi % 12) + 12) % 12;
          expect(
            tonicTriad.has(pc),
            `${skillId} in ${keySig}: final pitch ${p.vexKey} (pc ${pc}) is not in tonic triad [${[...tonicTriad].join(',')}]`,
          ).toBe(true);
        }
      }
    }
  });

  it('produces ZERO unshifted same-string finger reversals across agility, bowing, arpeggios, and shifting', () => {
    const cases: Array<{ skillId: SkillId; archetypeId: string; level: number; key: string }> = [
      { skillId: 'agility', archetypeId: 'agil_melodic_frames', level: 5, key: 'A' },
      { skillId: 'agility', archetypeId: 'agil_melodic_frames', level: 8, key: 'D' },
      { skillId: 'agility', archetypeId: 'agil_chromatic', level: 6, key: 'G' },
      { skillId: 'agility', archetypeId: 'agil_trill_etude', level: 6, key: 'E' },
      { skillId: 'agility', archetypeId: 'agil_extensions', level: 6, key: 'A' },
      { skillId: 'bowing', archetypeId: 'bow_spiccato', level: 6, key: 'A' },
      { skillId: 'bowing', archetypeId: 'bow_spiccato', level: 8, key: 'D' },
      { skillId: 'bowing', archetypeId: 'bow_kreutzer2_perms', level: 7, key: 'G' },
      { skillId: 'bowing', archetypeId: 'bow_detache_martele', level: 5, key: 'E' },
      { skillId: 'arpeggios', archetypeId: 'arp_kreutzer_12', level: 7, key: 'A' },
      { skillId: 'shifting', archetypeId: 'shift_old_finger', level: 6, key: 'D' },
    ];

    for (let i = 0; i < cases.length; i++) {
      const tc = cases[i];
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: tc.skillId,
          archetypeId: tc.archetypeId,
          targetLevel: tc.level,
          keySignature: tc.key,
          barCount: 12,
          seed: 12000 + i * 19,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);

      let prevStr: string | null = null;
      let prevMidi = -1;
      let prevFinger = 0;
      for (const m of etude.measures) {
        for (const ev of m.events) {
          if (ev.isRest || ev.pitches.length !== 1) {
            prevStr = null;
            prevMidi = -1;
            prevFinger = 0;
            continue;
          }
          const explicitShift = ev.position !== undefined || ev.shift !== undefined;
          const p = ev.pitches[0];
          if (!explicitShift && prevStr === p.string && prevFinger > 0 && p.finger > 0) {
            const reversed =
              (p.midi > prevMidi && p.finger < prevFinger) ||
              (p.midi < prevMidi && p.finger > prevFinger);
            expect(
              reversed,
              `Unshifted finger reversal in ${tc.archetypeId} L${tc.level} ${tc.key} M${m.index + 1}:E${ev.index}: midi ${prevMidi}(f${prevFinger}) -> ${p.midi}(f${p.finger}) on ${p.string}`,
            ).toBe(false);
          }
          prevStr = p.string;
          prevMidi = p.midi;
          prevFinger = p.finger;
        }
      }
    }
  });

  it('keeps Polo double-stop voices diatonic on tonic bars (no stray C-natural in A Major) and moving across beats in Bb Major', () => {
    // 1. A Major tonic bars must not introduce stray C-natural (pc 0)
    const aMajEtude = generateAlgorithmicEtude(
      makePlan({
        skillId: 'crossed_double_stops',
        archetypeId: 'cds_anchor_crossing',
        targetLevel: 4,
        keySignature: 'A',
        timeSignature: { beats: 4, beatValue: 4 },
        barCount: 12,
        seed: 13001,
      }),
    );
    expect(validateEtude(aMajEtude).valid).toBe(true);
    for (const m of aMajEtude.measures) {
      if (m.harmony === 'I' || m.harmony === 'I6') {
        for (const ev of m.events) {
          for (const p of ev.pitches) {
            expect(
              ((p.midi % 12) + 12) % 12,
              `Stray C-natural (${p.vexKey}) on tonic bar ${m.index + 1} in A Major`,
            ).not.toBe(0);
          }
        }
      }
    }

    // 2. Bb Major cds_anchor_crossing & polo_drone_melody must move melodically across beats 1-4 (never 4x identical dyad)
    for (const cfg of [
      { skillId: 'crossed_double_stops' as SkillId, archetypeId: 'cds_anchor_crossing', level: 4 },
      { skillId: 'double_stops' as SkillId, archetypeId: 'polo_drone_melody', level: 2 },
    ]) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: cfg.skillId,
          archetypeId: cfg.archetypeId,
          targetLevel: cfg.level,
          keySignature: 'Bb',
          timeSignature: { beats: 4, beatValue: 4 },
          barCount: 12,
          seed: 13055 + cfg.level,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      for (const m of etude.measures.slice(0, -1)) {
        const dsEvents = m.events.filter((ev) => ev.pitches.length === 2);
        if (dsEvents.length >= 3) {
          const uniqueDyads = new Set(
            dsEvents.map((ev) => `${ev.pitches[0].midi}-${ev.pitches[1].midi}`),
          );
          expect(
            uniqueDyads.size,
            `${cfg.archetypeId} Bb M${m.index + 1} repeated identical dyad across all beats`,
          ).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('spells raised secondary-dominant leading tones in flat keys (F, Bb, Eb) as sharps rather than flats', () => {
    const flatKeys = ['F', 'Bb', 'Eb'] as const;
    for (let i = 0; i < flatKeys.length; i++) {
      const keySig = flatKeys[i];
      const key = getKeySpec(keySig);
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'arpeggios',
          archetypeId: 'arp_dom7_dim7',
          targetLevel: 6,
          keySignature: keySig,
          barCount: 12,
          seed: 14000 + i,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);

      for (const m of etude.measures) {
        if (!m.harmony || !m.harmony.includes('/')) continue;
        // Check secondary-dominant leading tones are never flat-spelled (gb/db/ab)
        for (const ev of m.events) {
          for (const p of ev.pitches) {
            const pc = ((p.midi % 12) + 12) % 12;
            if (m.harmony.includes('/ii') && keySig === 'F' && pc === 6) {
              expect(p.vexKey.startsWith('f#/')).toBe(true);
            }
            if (m.harmony.includes('/vi') && keySig === 'Bb' && pc === 6) {
              expect(p.vexKey.startsWith('f#/')).toBe(true);
            }
            if (m.harmony.includes('/iii') && (keySig === 'F' || keySig === 'Bb' || keySig === 'Eb')) {
              const expectedLtPc = (key.tonicPc + 3) % 12;
              if (pc === expectedLtPc && (pc === 1 || pc === 6 || pc === 8)) {
                expect(p.vexKey.includes('#/')).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  it('uses crisp staccato dots (not heavy wedges) on rapid 16th-note spiccato/bowing runs and never emits >2 consecutive open-string 0 fingerings', () => {
    const testKeys = ['Bb', 'G', 'D', 'A', 'F', 'C', 'Dm', 'Gm'] as const;
    const archetypes: Array<{ archetypeId: string; bowingPatternId?: string; level: number }> = [
      { archetypeId: 'bow_spiccato', level: 5 },
      { archetypeId: 'bow_spiccato', level: 7 },
      { archetypeId: 'bow_kreutzer2_perms', bowingPatternId: 'k2_slur_2_det_2', level: 6 },
      { archetypeId: 'bow_kreutzer2_perms', bowingPatternId: 'k2_detache_16', level: 5 },
    ];

    let seed = 15000;
    for (const keySig of testKeys) {
      for (const cfg of archetypes) {
        seed += 13;
        const etude = generateAlgorithmicEtude(
          makePlan({
            skillId: 'bowing',
            archetypeId: cfg.archetypeId,
            bowingPatternId: cfg.bowingPatternId,
            targetLevel: cfg.level,
            keySignature: keySig,
            timeSignature: { beats: 4, beatValue: 4 },
            barCount: 12,
            seed,
          }),
        );
        expect(validateEtude(etude).valid).toBe(true);

        let staccato16thCount = 0;
        let consecutiveOpen = 0;

        for (const m of etude.measures.slice(0, -1)) {
          if (m.events.length < 12) {
            consecutiveOpen = 0;
            continue;
          }
          for (const ev of m.events) {
            if (ev.isRest || ev.pitches.length !== 1) {
              consecutiveOpen = 0;
              continue;
            }
            if (ev.duration === '16') {
              expect(
                ev.articulation,
                `Heavy wedge '${ev.articulation}' found on 16th note in ${cfg.archetypeId} (${keySig}) M${m.index + 1}:E${ev.index}`,
              ).not.toBe('spiccato');
              expect(
                ev.articulation,
                `Heavy martele wedge found on 16th note in ${cfg.archetypeId} (${keySig}) M${m.index + 1}:E${ev.index}`,
              ).not.toBe('martele');
              if (ev.articulation === 'staccato') staccato16thCount++;
            }

            if (ev.pitches[0].finger === 0) {
              consecutiveOpen++;
              expect(
                consecutiveOpen,
                `Excessive consecutive open-string 0 fingerings (${consecutiveOpen}) in ${cfg.archetypeId} (${keySig}) M${m.index + 1}:E${ev.index}`,
              ).toBeLessThanOrEqual(2);
            } else {
              consecutiveOpen = 0;
            }
          }
        }

        if (cfg.archetypeId === 'bow_spiccato') {
          expect(staccato16thCount).toBeGreaterThanOrEqual(64);
        }
      }
    }
  });

  it('supports 20-bar and 24-bar page-fill etudes across all 6 skills with developing harmony and clean tonic cadences', () => {
    const longBarCounts = [20, 24] as const;
    const keys = ['G', 'D', 'Bb', 'Dm', 'A', 'Em'] as const;
    let seed = 16000;

    for (const barCount of longBarCounts) {
      for (let i = 0; i < ALL_SKILL_IDS.length; i++) {
        const skillId = ALL_SKILL_IDS[i];
        const keySig = keys[i % keys.length];
        seed += 11;
        const etude = generateAlgorithmicEtude(
          makePlan({
            skillId,
            targetLevel: 5,
            keySignature: keySig,
            barCount: barCount as unknown as WorkoutPlan['barCount'],
            seed,
          }),
        );

        const report = validateEtude(etude);
        expect(
          report.valid,
          `Failed ${skillId} ${barCount}m in ${keySig}: ${report.issues.filter((x) => x.severity === 'error').map((x) => x.message).join('; ')}`,
        ).toBe(true);
        expect(etude.measures).toHaveLength(barCount);

        // Rich developing harmony (>= 5 distinct chords, never repeating identical 4-bar pitch block)
        const harmonies = etude.measures.map((m) => m.harmony).filter(Boolean);
        expect(harmonies).toHaveLength(barCount);
        expect(new Set(harmonies).size).toBeGreaterThanOrEqual(5);

        // Authentic V(7) -> I/i tonic cadence on final measure
        const penult = etude.measures[barCount - 2];
        const finalBar = etude.measures[barCount - 1];
        expect(penult.harmony).toMatch(/^V/);
        const tonicPc = getKeySpec(etude.keySignature).tonicPc;
        expect(finalBar.events[0].pitches.some((p) => ((p.midi % 12) + 12) % 12 === tonicPc)).toBe(true);
      }
    }
  });
});




