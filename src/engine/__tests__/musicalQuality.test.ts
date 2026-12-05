/**
 * Gate M1 — Musical Quality & Anti-Boxiness Regression Suite
 *
 * Empirically verifies the 5 musicality upgrades from docs/repertoire-research.md
 * across all 6 skills:
 *  1. Pitch-class richness (>= 7 PCs on Bariolage, Bowing, Agility, etc.)
 *  2. Melodic range (>= 14 semitones on Bariolage & Arpeggios; >= 18 st on L6 16-bar)
 *  3. Zero 3x clamped-peak pitch stutters across single-line etudes
 *  4. Zero verbatim consecutive half-bar loops, zero cross-harmony bar clones, and zero A-B-A-B ping-ponging
 *  5. Healthy contrary + oblique voice-leading ratios (>= 25%+) on Enrico Polo double stops,
 *     characteristic leading-tone enforcement on secondary dominants (e.g. F# on V6/5/ii in F major),
 *     and rich modulatory / Neapolitan / modal-mixture / dominant-pedal harmonic progressions.
 */

import { describe, expect, it } from 'vitest';
import {
  ALL_SKILL_IDS,
  type Etude,
  type SkillId,
  type TimeSignature,
  type WorkoutPlan,
} from '../../types/etude';
import { generateAlgorithmicEtude } from '../generator';
import {
  getChordCharacteristicPc,
  getHarmonicProgression,
  type ProgressionId,
} from '../patterns';
import { validateEtude } from '../validator';

function makePlan(overrides: Partial<WorkoutPlan> = {}): WorkoutPlan {
  const skillId: SkillId = overrides.skillId ?? 'bowing';
  const defaultArchetype: Record<SkillId, string> = {
    shifting: 'shift_old_finger',
    arpeggios: 'arp_kreutzer_12',
    double_stops: 'polo_cantabile_thirds',
    crossed_double_stops: 'cds_polo_two_voice',
    bowing: 'bow_kreutzer2_perms',
    agility: 'agil_melodic_frames',
  };
  const level = overrides.targetLevel ?? 6;
  return {
    skillId,
    archetypeId: overrides.archetypeId ?? defaultArchetype[skillId],
    bowingPatternId: overrides.bowingPatternId,
    style:
      overrides.style ??
      (skillId === 'double_stops' || skillId === 'crossed_double_stops' ? 'polo' : 'kreutzer'),
    targetLevel: level,
    barCount: overrides.barCount ?? 16,
    keySignature: overrides.keySignature ?? 'G',
    timeSignature: overrides.timeSignature ?? ({ beats: 4, beatValue: 4 } as TimeSignature),
    tempoBpm: overrides.tempoBpm ?? (skillId.includes('double_stops') ? 74 : 100),
    physicalState: overrides.physicalState ?? 'fresh',
    lhStrain: overrides.lhStrain ?? 3,
    rhStrain: overrides.rhStrain ?? 3,
    maxPosition: overrides.maxPosition ?? Math.min(10, Math.max(1, Math.round(level))),
    spanScale: overrides.spanScale ?? 1.0,
    pedagogicalDirectives: ['Gate M1 musicality benchmark'],
    recentFrictionTags: [],
    seed: overrides.seed ?? 2026,
  };
}

function collectPitchMetrics(etude: Etude) {
  const allMidis: number[] = [];
  const topMidis: number[] = [];
  for (const m of etude.measures) {
    for (const ev of m.events) {
      if (ev.isRest || ev.pitches.length === 0) continue;
      for (const p of ev.pitches) allMidis.push(p.midi);
      topMidis.push(ev.pitches[ev.pitches.length - 1].midi);
    }
  }
  const uniquePcs = new Set(allMidis.map((m) => ((m % 12) + 12) % 12)).size;
  const minMidi = Math.min(...allMidis);
  const maxMidi = Math.max(...allMidis);
  const rangeSt = maxMidi - minMidi;

  let maxConsecutiveSameMidi = 1;
  let run = 1;
  for (let i = 1; i < topMidis.length; i++) {
    if (topMidis[i] === topMidis[i - 1]) {
      run++;
      maxConsecutiveSameMidi = Math.max(maxConsecutiveSameMidi, run);
    } else {
      run = 1;
    }
  }

  let unisonCount = 0;
  for (let i = 1; i < topMidis.length; i++) {
    if (topMidis[i] === topMidis[i - 1]) unisonCount++;
  }
  const unisonRatio = topMidis.length > 1 ? unisonCount / (topMidis.length - 1) : 0;

  return { uniquePcs, rangeSt, maxConsecutiveSameMidi, unisonRatio, topMidis };
}

function computeDoubleStopMotionRatios(etude: Etude) {
  let parallel = 0;
  let similar = 0;
  let oblique = 0;
  let contrary = 0;
  let prev: [number, number] | null = null;

  for (const m of etude.measures) {
    for (const ev of m.events) {
      if (ev.isRest || ev.pitches.length !== 2) continue;
      const cur: [number, number] = [ev.pitches[0].midi, ev.pitches[1].midi];
      if (prev) {
        const dLo = cur[0] - prev[0];
        const dHi = cur[1] - prev[1];
        if (dLo === 0 && dHi === 0) {
          // static repeat
        } else if (dLo * dHi < 0) {
          contrary++;
        } else if (dLo === 0 || dHi === 0) {
          oblique++;
        } else if (dLo === dHi) {
          parallel++;
        } else {
          similar++;
        }
      }
      prev = cur;
    }
  }
  const total = parallel + similar + oblique + contrary;
  return {
    total,
    contraryRatio: total > 0 ? contrary / total : 0,
    obliqueRatio: total > 0 ? oblique / total : 0,
    contraryPlusObliqueRatio: total > 0 ? (contrary + oblique) / total : 0,
    parallelRatio: total > 0 ? parallel / total : 0,
  };
}

describe('Gate M1: Rich Modulatory & Chromatic Harmonic Engine', () => {
  const newProgressions: readonly ProgressionId[] = [
    'modulating_to_dominant',
    'neapolitan_dramatic',
    'dominant_pedal_climax',
    'modal_mixture_lyric',
    'bach_circle_sequence',
  ];

  it('provides genuine modulation to V, Neapolitan bII6, modal mixture, and dominant pedal points across major and minor keys', () => {
    for (const id of newProgressions) {
      for (const keySig of ['C', 'F', 'A', 'Am', 'Dm']) {
        for (const barCount of [8, 12, 16] as const) {
          const prog = getHarmonicProgression(id, keySig, barCount);
          expect(prog).toHaveLength(barCount);
          expect(prog[barCount - 2].roman).toBe('V7');
          expect(prog[barCount - 1].isTonic).toBe(true);
          expect(new Set(prog.map((c) => c.roman)).size).toBeGreaterThanOrEqual(5);
        }
      }
    }

    const modV = getHarmonicProgression('modulating_to_dominant', 'C', 16).map((c) => c.roman);
    expect(modV).toContain('V/V');
    expect(modV).toContain('V6/5/V');

    const neap = getHarmonicProgression('neapolitan_dramatic', 'Am', 16).map((c) => c.roman);
    expect(neap).toContain('bII6');
    expect(neap).toContain('vii°7/V');

    const mix = getHarmonicProgression('modal_mixture_lyric', 'G', 16).map((c) => c.roman);
    expect(mix).toContain('iv');
    expect(mix).toContain('bVI');

    const ped = getHarmonicProgression('dominant_pedal_climax', 'D', 16);
    expect(ped.some((c) => c.isPedal)).toBe(true);
  });

  it('enforces characteristic raised leading tone (F#) on V6/5/ii in F Major double stops', () => {
    // Test across multiple seeds that hit chromatic_ladder in F major
    const prog = getHarmonicProgression('chromatic_ladder', 'F', 16);
    const v65ii = prog.find((c) => c.roman === 'V6/5/ii');
    expect(v65ii).toBeDefined();
    expect(getChordCharacteristicPc('F', v65ii!)).toBe(6); // F# = pc 6

    // Generate F Major double-stop studies at L6+ and verify every V6/5/ii bar sounds F# on beats 1–2!
    let checkedV65iiBars = 0;
    for (let seed = 100; seed < 140; seed++) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'double_stops',
          archetypeId: 'polo_cantabile_thirds',
          targetLevel: 6,
          keySignature: 'F',
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      for (const m of etude.measures) {
        if (m.harmony === 'V6/5/ii') {
          checkedV65iiBars++;
          const firstTwoBeats = m.events.slice(0, 2).flatMap((ev) => ev.pitches);
          const hasFSharp = firstTwoBeats.some((p) => ((p.midi % 12) + 12) % 12 === 6);
          expect(
            hasFSharp,
            `Seed ${seed} M${m.index + 1} [V6/5/ii] in F major dropped F# on beats 1-2: ${firstTwoBeats.map((p) => p.vexKey).join(', ')}`,
          ).toBe(true);
        }
      }
    }
    expect(checkedV65iiBars).toBeGreaterThan(0);
  });
});

describe('Gate M1: 3-Voice Compound-Melody Bariolage & Sweeping Kreutzer #12 Arpeggios', () => {
  it('lifts bow_bariolage to >= 7 PCs, >= 16 semitone range, < 35% unisons, and zero 3x MIDI stutters while preserving 4-vs-0 shimmer', () => {
    for (const [keySig, seed] of [
      ['A', 501],
      ['D', 502],
      ['G', 503],
      ['Am', 504],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'bowing',
          archetypeId: 'bow_bariolage',
          targetLevel: 6,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const metrics = collectPitchMetrics(etude);

      expect(metrics.uniquePcs, `Bariolage ${keySig} PCs`).toBeGreaterThanOrEqual(7);
      expect(metrics.rangeSt, `Bariolage ${keySig} range`).toBeGreaterThanOrEqual(16);
      expect(metrics.unisonRatio, `Bariolage ${keySig} unison ratio`).toBeLessThan(0.35);
      expect(metrics.maxConsecutiveSameMidi, `Bariolage ${keySig} max repeat`).toBeLessThanOrEqual(2);

      // Must still feature signature open-string (0) + stopped 4th-finger (4) bariolage shimmer
      const allPitches = etude.measures.flatMap((m) => m.events.flatMap((ev) => ev.pitches));
      expect(allPitches.some((p) => p.finger === 0)).toBe(true);
      expect(allPitches.some((p) => p.finger === 4)).toBe(true);
    }
  });

  it('produces sweeping Kreutzer #12 2-bar arches (>= 18 st range) with ZERO 3x clamped-peak stutters', () => {
    for (const [keySig, seed] of [
      ['Am', 601],
      ['Dm', 602],
      ['D', 603],
      ['G', 604],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'arpeggios',
          archetypeId: 'arp_kreutzer_12',
          targetLevel: 6,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const metrics = collectPitchMetrics(etude);

      expect(metrics.rangeSt, `Kreutzer #12 ${keySig} range`).toBeGreaterThanOrEqual(18);
      expect(metrics.uniquePcs, `Kreutzer #12 ${keySig} PCs`).toBeGreaterThanOrEqual(7);
      expect(metrics.maxConsecutiveSameMidi, `Kreutzer #12 ${keySig} clamped peak stutter`).toBeLessThanOrEqual(2);
    }
  });
});

describe('Gate M1: Zero Verbatim Cell Looping, Zero Cross-Harmony Clones & Zero Ping-Ponging', () => {
  it('eliminates verbatim consecutive half-bars and beat-to-beat clones in bow_kreutzer2_perms', () => {
    for (const [keySig, seed] of [
      ['G', 701],
      ['D', 702],
      ['C', 703],
      ['Em', 704],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'bowing',
          archetypeId: 'bow_kreutzer2_perms',
          targetLevel: 5,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const metrics = collectPitchMetrics(etude);
      expect(metrics.uniquePcs).toBeGreaterThanOrEqual(7);
      expect(metrics.maxConsecutiveSameMidi).toBeLessThanOrEqual(2);

      for (const m of etude.measures.slice(0, -1)) {
        const midis = m.events.flatMap((ev) => ev.pitches.map((p) => p.midi));
        if (midis.length >= 8) {
          const half = Math.floor(midis.length / 2);
          const firstHalf = midis.slice(0, half).join(',');
          const secondHalf = midis.slice(half, half * 2).join(',');
          expect(
            firstHalf,
            `Verbatim duplicate half-bar in bow_kreutzer2_perms (${keySig}) M${m.index + 1}`,
          ).not.toBe(secondHalf);
        }
        if (midis.length === 16) {
          const beat1 = midis.slice(0, 4).join(',');
          const beat2 = midis.slice(4, 8).join(',');
          expect(
            beat1,
            `Verbatim beat1===beat2 clone in bow_kreutzer2_perms (${keySig}) M${m.index + 1}`,
          ).not.toBe(beat2);
        }
      }
    }
  });

  it('never clones an earlier bar verbatim on a new chord in agil_melodic_frames and uses >= 4 bar rhythms', () => {
    for (const [keySig, seed] of [
      ['C', 801],
      ['G', 802],
      ['D', 803],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'agility',
          archetypeId: 'agil_melodic_frames',
          targetLevel: 6,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const metrics = collectPitchMetrics(etude);
      expect(metrics.uniquePcs).toBeGreaterThanOrEqual(7);
      expect(metrics.maxConsecutiveSameMidi).toBeLessThanOrEqual(2);

      const sigToHarmony = new Map<string, string>();
      const uniqueRhythms = new Set<string>();
      for (const m of etude.measures.slice(0, -1)) {
        const sig = m.events.flatMap((ev) => ev.pitches.map((p) => p.midi)).join(',');
        const prevHarmony = sigToHarmony.get(sig);
        if (prevHarmony !== undefined) {
          expect(
            m.harmony,
            `Bar ${m.index + 1} [${m.harmony}] cloned earlier bar [${prevHarmony}] verbatim in agil_melodic_frames (${keySig})`,
          ).toBe(prevHarmony);
        } else {
          sigToHarmony.set(sig, m.harmony ?? '');
        }
        uniqueRhythms.add(m.events.map((ev) => `${ev.duration}${ev.dotted ? '.' : ''}`).join('-'));
      }
      expect(uniqueRhythms.size).toBeGreaterThanOrEqual(4);
    }
  });

  it('eliminates A-B-A-B ping-pong oscillation in shift_old_finger and uses >= 4 bar rhythms', () => {
    for (const [keySig, seed] of [
      ['D', 901],
      ['A', 902],
      ['G', 903],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'shifting',
          archetypeId: 'shift_old_finger',
          targetLevel: 6,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const metrics = collectPitchMetrics(etude);
      expect(metrics.uniquePcs).toBeGreaterThanOrEqual(7);
      expect(metrics.maxConsecutiveSameMidi).toBeLessThanOrEqual(2);

      // Check for zero 5-note A-B-A-B-A ping-pong oscillation inside any bar
      const uniqueRhythms = new Set<string>();
      for (const m of etude.measures.slice(0, -1)) {
        const midis = m.events.flatMap((ev) => ev.pitches.map((p) => p.midi));
        for (let i = 0; i + 4 < midis.length; i++) {
          const isPingPong =
            midis[i] === midis[i + 2] &&
            midis[i + 2] === midis[i + 4] &&
            midis[i + 1] === midis[i + 3] &&
            midis[i] !== midis[i + 1];
          expect(
            isPingPong,
            `Ping-pong oscillation in shift_old_finger (${keySig}) M${m.index + 1}: ${midis.join(',')}`,
          ).toBe(false);
        }
        uniqueRhythms.add(m.events.map((ev) => `${ev.duration}${ev.dotted ? '.' : ''}`).join('-'));
      }
      expect(uniqueRhythms.size).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('Gate M1: Enrico Polo & Bach-Inspired Double-Stop Counterpoint', () => {
  it('achieves >= 25% contrary+oblique voice-leading ratio and >= 4 bar rhythms on Polo double stops', () => {
    for (const [archetypeId, keySig, seed] of [
      ['polo_cantabile_thirds', 'F', 1001],
      ['polo_cantabile_thirds', 'G', 1002],
      ['polo_cantabile_sixths', 'D', 1003],
      ['polo_cantabile_sixths', 'Dm', 1004],
    ] as const) {
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId: 'double_stops',
          archetypeId,
          targetLevel: 6,
          keySignature: keySig,
          barCount: 16,
          seed,
        }),
      );
      expect(validateEtude(etude).valid).toBe(true);
      const motion = computeDoubleStopMotionRatios(etude);

      expect(
        motion.contraryPlusObliqueRatio,
        `${archetypeId} (${keySig}) contrary+oblique ratio too low: ${(motion.contraryPlusObliqueRatio * 100).toFixed(1)}%`,
      ).toBeGreaterThanOrEqual(0.25);

      const uniqueRhythms = new Set(
        etude.measures.slice(0, -1).map((m) =>
          m.events.map((ev) => `${ev.duration}${ev.dotted ? '.' : ''}`).join('-'),
        ),
      );
      expect(uniqueRhythms.size).toBeGreaterThanOrEqual(4);
    }
  });

  it('honors position ceiling above 1st position in L7 cds_polo_two_voice and achieves >= 25% contrary+oblique motion', () => {
    const etude = generateAlgorithmicEtude(
      makePlan({
        skillId: 'crossed_double_stops',
        archetypeId: 'cds_polo_two_voice',
        targetLevel: 7,
        keySignature: 'Dm',
        barCount: 16,
        seed: 1101,
      }),
    );
    expect(validateEtude(etude).valid).toBe(true);
    const motion = computeDoubleStopMotionRatios(etude);
    expect(motion.contraryPlusObliqueRatio).toBeGreaterThanOrEqual(0.25);
  });
});

describe('Gate M1: Cross-Skill Zero-Stutter & Playability Matrix', () => {
  it('passes Gate M1 pitch richness, zero 3x stutters, and zero validation errors across all 6 skills', () => {
    let seed = 2200;
    for (const skillId of ALL_SKILL_IDS) {
      seed += 13;
      const etude = generateAlgorithmicEtude(
        makePlan({
          skillId,
          targetLevel: 6,
          keySignature: seed % 2 === 0 ? 'G' : 'Dm',
          barCount: 16,
          seed,
        }),
      );
      const report = validateEtude(etude);
      expect(report.valid, `${skillId} failed validation`).toBe(true);

      const metrics = collectPitchMetrics(etude);
      expect(metrics.uniquePcs, `${skillId} unique PCs`).toBeGreaterThanOrEqual(7);
      expect(metrics.rangeSt, `${skillId} range`).toBeGreaterThanOrEqual(14);
      if (skillId !== 'double_stops' && skillId !== 'crossed_double_stops') {
        expect(metrics.maxConsecutiveSameMidi, `${skillId} max consecutive pitch`).toBeLessThanOrEqual(2);
      }
    }
  });
});
