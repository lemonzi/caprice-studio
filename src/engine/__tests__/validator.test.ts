import { describe, expect, it } from 'vitest';
import type { Etude, PitchSpec } from '../../types/etude';
import {
  evaluateMusicalQuality,
  stripHistoricalComposerNames,
  validateAndRepairEtude,
  validateEtude,
} from '../validator';
import {
  durationToTicks,
  findBestStringAndFinger,
  getKeyInfo,
  getLevelRange,
  getMaxPairSpanMm,
  getPositionBounds,
  INDEX_TO_STRING,
  isValidKeySignature,
  measureCapacityTicks,
  midiToVexKey,
  neckPosMm,
  normalizeKeySignature,
  OPEN_MIDI_BY_INDEX,
  OPEN_MIDI_BY_STRING,
  spanMm,
  STRING_TO_INDEX,
  ticksToDurationSequence,
  VALID_KEY_SIGNATURES,
  vexKeyToMidi,
  VIBRATING_STRING_LENGTH_MM,
} from '../violinTheory';

/* ============================================================================
 * Test Helpers
 * ========================================================================== */

function p(
  vexKey: string,
  string: PitchSpec['string'],
  finger: PitchSpec['finger'],
  extra: Partial<PitchSpec> = {},
): PitchSpec {
  return {
    vexKey,
    midi: vexKeyToMidi(vexKey),
    string,
    finger,
    ...extra,
  };
}

function makeEtude(overrides: Partial<Etude> = {}): Etude {
  return {
    id: 'test_etude_1',
    title: 'Test Study',
    style: 'kreutzer',
    skillId: 'bowing',
    difficulty: 5,
    keySignature: 'G',
    timeSignature: { beats: 4, beatValue: 4 },
    tempoBpm: 88,
    tempoMarking: 'Moderato',
    measures: overrides.measures ?? [
      {
        index: 0,
        harmony: 'I',
        events: [
          { index: 0, duration: 'q', pitches: [p('g/4', 'D', 3)], bowing: 'down', dynamic: 'mf' },
          { index: 1, duration: 'q', pitches: [p('a/4', 'A', 0)], bowing: 'up' },
          { index: 2, duration: 'q', pitches: [p('b/4', 'A', 1)], bowing: 'down' },
          { index: 3, duration: 'q', pitches: [p('d/5', 'A', 3)], bowing: 'up' },
        ],
      },
      {
        index: 1,
        harmony: 'I',
        events: [
          { index: 0, duration: 'h', pitches: [p('b/4', 'A', 1)], bowing: 'down' },
          { index: 1, duration: 'h', pitches: [p('g/4', 'D', 3)], bowing: 'up' },
        ],
      },
    ],
    slurs: overrides.slurs ?? [],
    hairpins: overrides.hairpins ?? [],
    physicalLoad: 'medium',
    lhStrain: 2,
    rhStrain: 2,
    coachingNote: 'Balanced bow contact.',
    practiceFocus: ['Tone'],
    source: 'algorithmic',
    createdAt: '2026-05-01T12:00:00.000Z',
    ...overrides,
  };
}

/* ============================================================================
 * 1. violinTheory.ts — Fingerboard Geometry, Pitch Conversion & Tick Math
 * ========================================================================== */

describe('violinTheory.ts — open strings, 328mm logarithmic geometry, pitch & tick helpers', () => {
  it('defines canonical 4/4 violin open-string MIDI and string indices', () => {
    expect(OPEN_MIDI_BY_STRING).toEqual({ G: 55, D: 62, A: 69, E: 76 });
    expect(OPEN_MIDI_BY_INDEX).toEqual({ 0: 55, 1: 62, 2: 69, 3: 76 });
    expect(STRING_TO_INDEX).toEqual({ G: 0, D: 1, A: 2, E: 3 });
    expect(INDEX_TO_STRING).toEqual(['G', 'D', 'A', 'E']);
    expect(VIBRATING_STRING_LENGTH_MM).toBe(328);
  });

  it('computes 328mm logarithmic neckPosMm and spanMm accurately', () => {
    expect(neckPosMm(0)).toBe(0);
    expect(neckPosMm(-3)).toBe(0);
    // Exact octave (12 semitones) is half the 328mm vibrating string length
    expect(neckPosMm(12)).toBeCloseTo(164, 6);
    // Perfect fifth (7 semitones): 328 * (1 - 2^(-7/12)) ~= 109.10 mm
    expect(neckPosMm(7)).toBeCloseTo(328 * (1 - Math.pow(2, -7 / 12)), 6);

    // Semitone spacing compresses exponentially toward the bridge
    const semitoneNut = spanMm(0, 1);
    const semitoneMid = spanMm(7, 8);
    const semitoneHigh = spanMm(14, 15);
    expect(semitoneNut).toBeGreaterThan(semitoneMid);
    expect(semitoneMid).toBeGreaterThan(semitoneHigh);

    // Same 7-semitone stopped unison span shrinks from ~97.2mm in 1st pos to ~72.8mm in 4th pos
    expect(spanMm(2, 9)).toBeCloseTo(97.2, 1);
    expect(spanMm(7, 14)).toBeCloseTo(72.8, 1);
  });

  it('converts vexKeyToMidi and midiToVexKey with exact round-trip across all keys & violin range', () => {
    expect(vexKeyToMidi('g/3')).toBe(55);
    expect(vexKeyToMidi('d/4')).toBe(62);
    expect(vexKeyToMidi('a/4')).toBe(69);
    expect(vexKeyToMidi('e/5')).toBe(76);
    expect(vexKeyToMidi('f#/4')).toBe(66);
    expect(vexKeyToMidi('bb/5')).toBe(82);
    expect(vexKeyToMidi('fn/4')).toBe(65);
    expect(vexKeyToMidi('c##/4')).toBe(62);
    expect(vexKeyToMidi('dbb/4')).toBe(60);
    expect(vexKeyToMidi('invalid')).toBeNaN();

    // Key-appropriate spelling
    expect(midiToVexKey(66, 'G')).toBe('f#/4');
    expect(midiToVexKey(70, 'F')).toBe('bb/4');
    expect(midiToVexKey(61, 'Dm')).toBe('c#/4'); // harmonic minor leading tone
    expect(midiToVexKey(68, 'Am')).toBe('g#/4');

    // Exact round-trip across all valid keys and full violin MIDI range (55..100)
    for (const keySig of VALID_KEY_SIGNATURES) {
      expect(isValidKeySignature(keySig)).toBe(true);
      for (let midi = 55; midi <= 100; midi++) {
        const vex = midiToVexKey(midi, keySig);
        expect(vexKeyToMidi(vex)).toBe(midi);
      }
    }

    expect(normalizeKeySignature('D minor')).toBe('Dm');
    expect(normalizeKeySignature('B-flat major')).toBe('Bb');
    expect(normalizeKeySignature('f#m')).toBe('F#m');
    expect(normalizeKeySignature('not_a_key')).toBeNull();
    expect(getKeyInfo('G').alteredNotes).toEqual({ f: '#' });
  });

  it('computes exact 16th-tick durations, measure capacities, and greedy decompositions', () => {
    expect(durationToTicks('16')).toBe(1);
    expect(durationToTicks('16', true)).toBe(1); // dotted 16th disallowed -> 1
    expect(durationToTicks('8')).toBe(2);
    expect(durationToTicks('8', true)).toBe(3);
    expect(durationToTicks('q')).toBe(4);
    expect(durationToTicks('q', true)).toBe(6);
    expect(durationToTicks('h')).toBe(8);
    expect(durationToTicks('h', true)).toBe(12);
    expect(durationToTicks('w')).toBe(16);
    expect(durationToTicks('w', true)).toBe(24);

    expect(measureCapacityTicks({ beats: 4, beatValue: 4 })).toBe(16);
    expect(measureCapacityTicks({ beats: 3, beatValue: 4 })).toBe(12);
    expect(measureCapacityTicks({ beats: 6, beatValue: 8 })).toBe(12);
    expect(measureCapacityTicks({ beats: 2, beatValue: 4 })).toBe(8);
    expect(measureCapacityTicks({ beats: 9, beatValue: 8 })).toBe(18);

    for (let ticks = 1; ticks <= 24; ticks++) {
      const seq = ticksToDurationSequence(ticks);
      const sum = seq.reduce((acc, item) => acc + durationToTicks(item.duration, item.dotted), 0);
      expect(sum).toBe(ticks);
    }
    expect(ticksToDurationSequence(0)).toEqual([]);
  });

  it('provides consistent position bounds, level ceilings, span limits, and string/finger lookup', () => {
    expect(getPositionBounds(0.5).canonicalF1).toBe(1);
    expect(getPositionBounds(1).canonicalF1).toBe(2);
    expect(getPositionBounds(3).canonicalF1).toBe(5);
    expect(getPositionBounds(7).canonicalF1).toBe(12);

    const l1 = getLevelRange(1);
    expect(l1.allowedPositions).toEqual([1]);
    expect(l1.maxMidi).toBe(83);
    expect(l1.maxShiftSemitones).toBe(0);

    const l10 = getLevelRange(10);
    expect(l10.maxPosByString).toEqual({ G: 7, D: 8, A: 9, E: 10 });
    expect(l10.maxMidi).toBe(100);

    expect(getMaxPairSpanMm(3, 0, 2)).toBe(Infinity);
    expect(getMaxPairSpanMm(5, 2, 2)).toBe(0);
    expect(getMaxPairSpanMm(3, 1, 2)).toBe(38);
    expect(getMaxPairSpanMm(9, 1, 4)).toBe(120);

    const placedOpenA = findBestStringAndFinger(69, 1);
    expect(placedOpenA.string).toBe('A');
    expect(placedOpenA.finger).toBe(0);

    const placedD5Pos3 = findBestStringAndFinger(74, 3, 'A');
    expect(placedD5Pos3.string).toBe('A');
    expect(placedD5Pos3.finger).toBe(1);
  });
});

/* ============================================================================
 * 2. Pass 1 — Structural Normalization & Aliases
 * ========================================================================== */

describe('validator.ts Pass 1 — structural normalization & aliases', () => {
  it('normalizes double_stops_crossed -> crossed_double_stops and human-formatted metadata', () => {
    const raw = {
      ...makeEtude(),
      skillId: 'double_stops_crossed',
      secondarySkills: ['double_stops_crossed', 'bowing'],
      keySignature: 'D minor',
      difficulty: 12.4,
      tempoBpm: 300,
    };

    const res = validateAndRepairEtude(raw);
    expect(res.valid).toBe(true);
    expect(res.repaired).toBe(true);
    expect(res.etude.skillId).toBe('crossed_double_stops');
    expect(res.etude.secondarySkills).toEqual(['crossed_double_stops', 'bowing']);
    expect(res.etude.keySignature).toBe('Dm');
    expect(res.etude.difficulty).toBe(10);
    expect(res.etude.tempoBpm).toBe(208);
    expect(res.issues.some((i) => i.code === 'NORMALIZE_SKILL_ID' && i.severity === 'repaired')).toBe(true);
  });

  it('syncs mismatched MIDI/vexKey, strips illegal dotted 16ths, and sorts inverted chord pitches', () => {
    const raw = makeEtude({
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            {
              index: 0,
              duration: 'h',
              pitches: [
                { vexKey: 'd/5', midi: 999, string: 'A', finger: 3 },
                { vexKey: 'f#/4', midi: 66, string: 'D', finger: 2 },
              ],
            },
            {
              index: 1,
              duration: '16',
              dotted: true,
              pitches: [{ vexKey: 'g/4', midi: 67, string: 'D', finger: 3 }],
            },
            { index: 2, duration: 'q', pitches: [{ vexKey: 'a/4', midi: 69, string: 'A', finger: 0 }] },
            { index: 3, duration: '8', pitches: [{ vexKey: 'b/4', midi: 71, string: 'A', finger: 1 }] },
            { index: 4, duration: '16', pitches: [{ vexKey: 'a/4', midi: 69, string: 'A', finger: 0 }] },
          ],
        },
      ],
    });

    const res = validateAndRepairEtude(raw);
    expect(res.valid).toBe(true);
    expect(res.repaired).toBe(true);
    // Double stop sorted low-to-high and MIDI synced from vexKey
    expect(res.etude.measures[0].events[0].pitches.map((x) => x.vexKey)).toEqual(['f#/4', 'd/5']);
    expect(res.etude.measures[0].events[0].pitches[1].midi).toBe(74);
    // Dotted 16th stripped
    expect(res.etude.measures[0].events[1].dotted).toBeUndefined();
  });

  it('rejects null/empty etudes with ERR_EMPTY_ETUDE', () => {
    const emptyRes = validateAndRepairEtude({ measures: [] });
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.issues[0].code).toBe('ERR_EMPTY_ETUDE');

    const pureCheck = validateEtude(makeEtude({ measures: [] }));
    expect(pureCheck.valid).toBe(false);
    expect(pureCheck.issues[0].code).toBe('ERR_EMPTY_ETUDE');
  });
});

/* ============================================================================
 * 3. Pass 2 — Exact 16th-Tick Bar Accounting & Deterministic Auto-Repair
 * ========================================================================== */

describe('validator.ts Pass 2 — exact 16th-tick bar accounting & auto-repair', () => {
  it('flags underfull and overfull bars with ERR_MEASURE_TICKS in validateEtude', () => {
    const bad = makeEtude({
      timeSignature: { beats: 4, beatValue: 4 },
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'q', pitches: [p('g/4', 'D', 3)] },
            { index: 1, duration: 'q', pitches: [p('a/4', 'A', 0)] },
          ], // 8 ticks != 16
        },
        {
          index: 1,
          events: [
            { index: 0, duration: 'h', pitches: [p('b/4', 'A', 1)] },
            { index: 1, duration: 'h', pitches: [p('a/4', 'A', 0)] },
            { index: 2, duration: 'q', pitches: [p('g/4', 'D', 3)] },
          ], // 20 ticks != 16
        },
      ],
    });

    const report = validateEtude(bad);
    expect(report.valid).toBe(false);
    const tickErrors = report.issues.filter((i) => i.code === 'ERR_MEASURE_TICKS');
    expect(tickErrors).toHaveLength(2);
    expect(tickErrors[0].measureIndex).toBe(0);
    expect(tickErrors[1].measureIndex).toBe(1);
  });

  it('deterministically pads underfull bars (extending final tonic cadence) and trims overfull bars', () => {
    const broken = makeEtude({
      timeSignature: { beats: 3, beatValue: 4 }, // 12 ticks per bar
      measures: [
        // Measure 0 (underfull middle bar: 6 ticks -> pad with 6-tick dotted quarter rest)
        {
          index: 0,
          events: [
            { index: 0, duration: 'q', pitches: [p('g/4', 'D', 3)] },
            { index: 1, duration: '8', pitches: [p('a/4', 'A', 0)] },
          ],
        },
        // Measure 1 (overfull bar: 18 ticks -> trim to 12 ticks)
        {
          index: 1,
          events: [
            { index: 0, duration: 'q', pitches: [p('b/4', 'A', 1)] },
            { index: 1, duration: 'q', pitches: [p('c/5', 'A', 2)] },
            { index: 2, duration: 'h', dotted: true, pitches: [p('d/5', 'A', 3)] },
          ],
        },
        // Measure 2 (underfull final bar: 8 ticks -> extend final q to h -> 12 ticks)
        {
          index: 2,
          events: [
            { index: 0, duration: 'q', pitches: [p('f#/4', 'D', 2)] },
            { index: 1, duration: 'q', pitches: [p('g/4', 'D', 3)] },
          ],
        },
      ],
    });

    const res = validateAndRepairEtude(broken);
    expect(res.valid).toBe(true);
    expect(res.repaired).toBe(true);

    const cap = measureCapacityTicks(res.etude.timeSignature);
    expect(cap).toBe(12);
    for (const m of res.etude.measures) {
      const sum = m.events.reduce((acc, ev) => acc + durationToTicks(ev.duration, ev.dotted), 0);
      expect(sum).toBe(12);
    }
    // Middle bar got a rest
    expect(res.etude.measures[0].events.some((ev) => ev.isRest)).toBe(true);
    // Final bar extended last tonic note from q (4) to h (8)
    expect(res.etude.measures[2].events[1].duration).toBe('h');
    expect(res.issues.some((i) => i.code === 'WARN_CADENCE_REPAIRED')).toBe(true);
  });
});

/* ============================================================================
 * 4. Pass 3 — Fingerboard Range, Open-String Bijection & Position Ceilings
 * ========================================================================== */

describe('validator.ts Pass 3 — fingerboard range, open-string bijection & position ceilings', () => {
  it('catches and repairs out-of-range MIDI, per-string position ceilings, and illegal positions', () => {
    const etude = makeEtude({
      difficulty: 1, // Level 1: allowedPositions = [1], maxMidi = 83 (B5), maxPosByString = 1
      measures: [
        {
          index: 0,
          events: [
            // Position 5 is disallowed at L1; pitch d/6 (86) exceeds L1 maxMidi 83; open string with finger 1
            { index: 0, duration: 'h', position: 5, pitches: [p('d/6', 'E', 4)] },
            { index: 1, duration: 'h', pitches: [p('a/4', 'A', 1)] },
          ],
        },
      ],
    });

    const check = validateEtude(etude);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_OUT_OF_RANGE')).toBe(true);
    expect(check.issues.some((i) => i.code === 'ERR_OPEN_FINGER_MISMATCH')).toBe(true);

    const repaired = validateAndRepairEtude(etude);
    expect(repaired.valid).toBe(true);
    expect(repaired.etude.measures[0].events[0].position).toBe(1);
    expect(repaired.etude.measures[0].events[0].pitches[0].midi).toBeLessThanOrEqual(83);
    expect(repaired.etude.measures[0].events[1].pitches[0].finger).toBe(0);
    expect(validateEtude(repaired.etude).valid).toBe(true);
  });

  it('enforces shift distance and shift velocity limits (with 1.5x open-string bridge allowance)', () => {
    const tooFarAndFast = makeEtude({
      difficulty: 2, // maxShiftSemitones = 3 (5 after open string), maxVel = 12 st/s
      tempoBpm: 120, // 16th note = 0.125s
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: '16', position: 1, pitches: [p('b/4', 'A', 1)] },
            // Shift 1->3 (3 st) over 0.125s = 24 st/s > 12 st/s
            { index: 1, duration: '16', position: 3, shift: { toPosition: 3, type: 'old_finger' }, pitches: [p('d/5', 'A', 1)] },
            { index: 2, duration: '8', pitches: [p('e/5', 'A', 2)] },
            { index: 3, duration: 'h', pitches: [p('d/5', 'A', 1)] },
            { index: 4, duration: 'q', pitches: [p('b/4', 'A', 1)] },
          ],
        },
      ],
    });

    const check = validateEtude(tooFarAndFast);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_SHIFT_TOO_FAST')).toBe(true);

    const repaired = validateAndRepairEtude(tooFarAndFast);
    expect(repaired.valid).toBe(true);
    expect(validateEtude(repaired.etude).valid).toBe(true);
  });
});

/* ============================================================================
 * 5. Pass 4 — Enrico Polo Double-Stop & Crossed-Finger Legality
 * ========================================================================== */

describe('validator.ts Pass 4 — Enrico Polo double-stop & crossed-finger legality', () => {
  it('rejects and repairs same-string simultaneous double stops (ERR_SAME_STRING_DS)', () => {
    const sameString = makeEtude({
      skillId: 'double_stops',
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            {
              index: 0,
              duration: 'w',
              pitches: [p('f#/4', 'D', 2), p('a/4', 'D', 4)],
            },
          ],
        },
      ],
    });

    const check = validateEtude(sameString);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_SAME_STRING_DS')).toBe(true);

    const repaired = validateAndRepairEtude(sameString);
    expect(repaired.valid).toBe(true);
    const repairedPitches = repaired.etude.measures[0].events[0].pitches;
    expect(repairedPitches).toHaveLength(2);
    expect(repairedPitches[0].string).not.toBe(repairedPitches[1].string);
    expect(Math.abs(STRING_TO_INDEX[repairedPitches[1].string] - STRING_TO_INDEX[repairedPitches[0].string])).toBe(1);
  });

  it('rejects and repairs non-adjacent string pair double stops (ERR_NON_ADJACENT_DS)', () => {
    const nonAdj = makeEtude({
      skillId: 'double_stops',
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            {
              index: 0,
              duration: 'w',
              pitches: [p('g/3', 'G', 0), p('a/4', 'A', 0)], // G + A skips D
            },
          ],
        },
      ],
    });

    const check = validateEtude(nonAdj);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_NON_ADJACENT_DS')).toBe(true);

    const repaired = validateAndRepairEtude(nonAdj);
    expect(repaired.valid).toBe(true);
    const [r0, r1] = repaired.etude.measures[0].events[0].pitches;
    expect(Math.abs(STRING_TO_INDEX[r1.string] - STRING_TO_INDEX[r0.string])).toBe(1);
  });

  it('enforces universal (df, dx) sign-consistency law and P5 barre rule', () => {
    // Violates sign consistency: dx = +2 (xLow=3, xHigh=5 -> M6), but df = -2 (fLow=3, fHigh=1)
    const badOrder = makeEtude({
      skillId: 'double_stops',
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            {
              index: 0,
              duration: 'w',
              pitches: [p('f/4', 'D', 3), p('d/5', 'A', 1)],
            },
          ],
        },
      ],
    });
    const orderCheck = validateEtude(badOrder);
    expect(orderCheck.valid).toBe(false);
    expect(orderCheck.issues.some((i) => i.code === 'ERR_IMPOSSIBLE_FINGER_ORDER')).toBe(true);

    // Duplicate finger for non-P5 (df=0, dx=-2 -> P4 with finger 2-2) -> ERR_DUPLICATE_FINGER
    const dupFinger = makeEtude({
      skillId: 'double_stops',
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            {
              index: 0,
              duration: 'w',
              pitches: [p('f#/4', 'D', 2), p('b/4', 'A', 2)],
            },
          ],
        },
      ],
    });
    const dupCheck = validateEtude(dupFinger);
    expect(dupCheck.valid).toBe(false);
    expect(dupCheck.issues.some((i) => i.code === 'ERR_DUPLICATE_FINGER')).toBe(true);

    // Intentional P5 barre (df=0, dx=0): rejected at L2, legal at L3 (fingers 1-3) and L5 (finger 4)
    const p5BarreL2 = makeEtude({
      skillId: 'double_stops',
      difficulty: 2,
      measures: [
        {
          index: 0,
          events: [{ index: 0, duration: 'w', pitches: [p('e/4', 'D', 1), p('b/4', 'A', 1)] }],
        },
      ],
    });
    expect(validateEtude(p5BarreL2).valid).toBe(false);

    const p5BarreL3 = makeEtude({
      skillId: 'double_stops',
      difficulty: 3,
      measures: [
        {
          index: 0,
          events: [{ index: 0, duration: 'w', pitches: [p('e/4', 'D', 1), p('b/4', 'A', 1)] }],
        },
      ],
    });
    expect(validateEtude(p5BarreL3).valid).toBe(true);

    // Finger 4 barre requires L5+
    const p5Finger4L4 = makeEtude({
      skillId: 'double_stops',
      difficulty: 4,
      measures: [
        {
          index: 0,
          events: [{ index: 0, duration: 'w', pitches: [p('a/4', 'D', 4), p('e/5', 'A', 4)] }],
        },
      ],
    });
    expect(validateEtude(p5Finger4L4).valid).toBe(false);
    expect(validateEtude({ ...p5Finger4L4, difficulty: 5 }).valid).toBe(true);

    // Repair fixes bad finger order deterministically
    const repairedOrder = validateAndRepairEtude(badOrder);
    expect(repairedOrder.valid).toBe(true);
    expect(validateEtude(repairedOrder.etude).valid).toBe(true);
  });

  it('enforces logarithmic 328mm millimeter span bounds (low pos rejected, higher pos accepted)', () => {
    // At L6, finger pair 2-3 has maxMm = 40mm.
    // dx = +3 (ext m7) is valid in matrix at L6, but:
    // - In 1st pos (xLow=2, xHigh=5 on D/A -> e/4 + d/5): spanMm(2,5) = 46.36mm > 40mm -> ERR_SPAN_EXCEEDED
    const tooWideLowPos = makeEtude({
      skillId: 'double_stops',
      difficulty: 6,
      measures: [
        {
          index: 0,
          events: [{ index: 0, duration: 'w', pitches: [p('e/4', 'D', 2), p('d/5', 'A', 3)] }],
        },
      ],
    });
    const wideCheck = validateEtude(tooWideLowPos);
    expect(wideCheck.valid).toBe(false);
    expect(wideCheck.issues.some((i) => i.code === 'ERR_SPAN_EXCEEDED')).toBe(true);

    // - In 4th pos (xLow=6, xHigh=9 on D/A -> g#/4 + f#/5): spanMm(6,9) = 36.89mm <= 40mm -> VALID!
    const validHighPos = makeEtude({
      skillId: 'double_stops',
      difficulty: 6,
      keySignature: 'A',
      measures: [
        {
          index: 0,
          events: [{ index: 0, duration: 'w', position: 4, pitches: [p('g#/4', 'D', 2), p('f#/5', 'A', 3)] }],
        },
      ],
    });
    expect(validateEtude(validHighPos).valid).toBe(true);
  });

  it('validates crossed-finger transitions: simultaneous double swap, shared-finger swap & anchor crossing', () => {
    // 1. Simultaneous double swap (1,2) -> (2,1): forbidden at L6, allowed at L8 when detached & >= 0.35s
    const doubleSwapEtude = makeEtude({
      skillId: 'crossed_double_stops',
      style: 'polo',
      difficulty: 6,
      tempoBpm: 80, // quarter = 0.75s >= 0.35s
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'h', pitches: [p('e/4', 'D', 1), p('c#/5', 'A', 2)] },
            { index: 1, duration: 'h', pitches: [p('f#/4', 'D', 2), p('b/4', 'A', 1)] },
          ],
        },
      ],
    });
    const l6Check = validateEtude(doubleSwapEtude);
    expect(l6Check.valid).toBe(false);
    expect(l6Check.issues.some((i) => i.code === 'ERR_DOUBLE_SWAP')).toBe(true);

    // Allowed at L8 detached with 0.75s prep, but forbidden if slurred together
    expect(validateEtude({ ...doubleSwapEtude, difficulty: 8 }).valid).toBe(true);
    const slurredSwap = validateEtude({
      ...doubleSwapEtude,
      difficulty: 8,
      slurs: [{ startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 1 }],
    });
    expect(slurredSwap.valid).toBe(false);
    expect(slurredSwap.issues.some((i) => i.code === 'ERR_DOUBLE_SWAP')).toBe(true);

    // 2. Shared-finger string swap (1,2) -> (2,3) -> (3,4)
    // Legal Polo 6ths: swapDist <= 2, quarter = 0.75s >= 0.30s at L5
    const validPoloSixths = makeEtude({
      skillId: 'crossed_double_stops',
      style: 'polo',
      difficulty: 5,
      tempoBpm: 80,
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'q', pitches: [p('e/4', 'D', 1), p('c/5', 'A', 2, { crossed: true })] },
            { index: 1, duration: 'q', pitches: [p('f#/4', 'D', 2, { crossed: true }), p('d/5', 'A', 3)] },
            { index: 2, duration: 'h', pitches: [p('g/4', 'D', 3, { crossed: true }), p('e/5', 'A', 4)] },
          ],
        },
      ],
    });
    expect(validateEtude(validPoloSixths).valid).toBe(true);

    // Swap too far (swapDist > 2): A:2 at x=3 -> D:2 at x=7 (4 st)
    const swapTooFar = makeEtude({
      skillId: 'crossed_double_stops',
      difficulty: 5,
      tempoBpm: 80,
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'h', pitches: [p('e/4', 'D', 1), p('c/5', 'A', 2)] },
            { index: 1, duration: 'h', pitches: [p('a/4', 'D', 2), p('f#/5', 'A', 3)] },
          ],
        },
      ],
    });
    const farCheck = validateEtude(swapTooFar);
    expect(farCheck.valid).toBe(false);
    expect(farCheck.issues.some((i) => i.code === 'ERR_SWAP_TOO_FAR')).toBe(true);

    // Swap too fast at L5 (16th note at 100 BPM = 0.15s < 0.30s)
    const swapTooFast = makeEtude({
      skillId: 'crossed_double_stops',
      difficulty: 5,
      tempoBpm: 100,
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: '16', pitches: [p('e/4', 'D', 1), p('c/5', 'A', 2)] },
            { index: 1, duration: '16', pitches: [p('f#/4', 'D', 2), p('d/5', 'A', 3)] },
            { index: 2, duration: '8', pitches: [p('g/4', 'D', 3), p('e/5', 'A', 4)] },
            { index: 3, duration: 'h', dotted: true, pitches: [p('g/4', 'D', 3), p('e/5', 'A', 4)] },
          ],
        },
      ],
    });
    const fastCheck = validateEtude(swapTooFast);
    expect(fastCheck.valid).toBe(false);
    expect(fastCheck.issues.some((i) => i.code === 'ERR_SWAP_TOO_FAST')).toBe(true);

    // 3. Anchor-finger crossing: lower finger 2 held at D4+4 (f#/4), upper voice crosses below then above
    const anchorCrossing = makeEtude({
      skillId: 'crossed_double_stops',
      style: 'polo',
      difficulty: 5,
      measures: [
        {
          index: 0,
          events: [
            // xLow=4 (f2), xHigh=2 (f1) -> dx=-2, df=-1 (P4)
            { index: 0, duration: 'q', crossingType: 'anchor_crossing', isAnchorHeld: 'low', pitches: [p('f#/4', 'D', 2), p('b/4', 'A', 1)] },
            // xLow=4 (f2), xHigh=5 (f3) -> dx=+1, df=+1 (m6)
            { index: 1, duration: 'q', crossingType: 'anchor_crossing', isAnchorHeld: 'low', pitches: [p('f#/4', 'D', 2), p('d/5', 'A', 3)] },
            // xLow=4 (f2), xHigh=7 (f4) -> dx=+3? wait: at L5 dx=+3 with f=2,4 is df=+2 -> legal! (f#/4 + e/5 = m7)
            { index: 2, duration: 'h', crossingType: 'anchor_crossing', isAnchorHeld: 'low', pitches: [p('f#/4', 'D', 2), p('e/5', 'A', 4)] },
          ],
        },
      ],
    });
    expect(validateEtude(anchorCrossing).valid).toBe(true);
  });
});

/* ============================================================================
 * 6. Pass 5 — Non-Adjacent Slurs, Bounds & Duration Budget
 * ========================================================================== */

describe('validator.ts Pass 5 — slur adjacency, index bounds & duration budget', () => {
  it('rejects ERR_NON_ADJACENT_SLUR and repairs by splitting at string skip', () => {
    const badSlur = makeEtude({
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'q', pitches: [p('g/3', 'G', 0)] },
            { index: 1, duration: 'q', pitches: [p('a/4', 'A', 0)] }, // G -> A skips D!
            { index: 2, duration: 'q', pitches: [p('b/4', 'A', 1)] },
            { index: 3, duration: 'q', pitches: [p('e/5', 'E', 0)] },
          ],
        },
      ],
      slurs: [{ startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 3 }],
    });

    const check = validateEtude(badSlur);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_NON_ADJACENT_SLUR')).toBe(true);

    const repaired = validateAndRepairEtude(badSlur);
    expect(repaired.valid).toBe(true);
    expect(repaired.issues.some((i) => i.code === 'ERR_NON_ADJACENT_SLUR' && i.severity === 'repaired')).toBe(true);
    // Split drops single-note prefix (0..0) and keeps valid adjacent segment (1..3)
    expect(repaired.etude.slurs).toEqual([
      { startMeasure: 0, startEvent: 1, endMeasure: 0, endEvent: 3 },
    ]);
    expect(validateEtude(repaired.etude).valid).toBe(true);
  });

  it('catches and repairs out-of-bounds, reversed, and over-budget slurs', () => {
    const etude = makeEtude({
      difficulty: 2, // maxSlurDurationSec = 2.5s
      tempoBpm: 60, // 1 quarter = 1.0s
      measures: [
        {
          index: 0,
          events: [
            { index: 0, duration: 'q', pitches: [p('g/4', 'D', 3)] },
            { index: 1, duration: 'q', pitches: [p('a/4', 'A', 0)] },
            { index: 2, duration: 'q', pitches: [p('b/4', 'A', 1)] },
            { index: 3, duration: 'q', pitches: [p('c/5', 'A', 2)] },
          ],
        },
      ],
      slurs: [
        // 4s > 2.5s budget + endEvent out of bounds (99)
        { startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 99 },
        // Reversed / zero-length after clamping
        { startMeasure: 3, startEvent: 0, endMeasure: 0, endEvent: 0 },
      ],
    });

    const check = validateEtude(etude);
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_SLUR_OUT_OF_BOUNDS')).toBe(true);

    const repaired = validateAndRepairEtude(etude);
    expect(repaired.valid).toBe(true);
    expect(repaired.issues.some((i) => i.code === 'ERR_SLUR_OUT_OF_BOUNDS')).toBe(true);
    expect(repaired.issues.some((i) => i.code === 'ERR_SLUR_BUDGET')).toBe(true);
    expect(validateEtude(repaired.etude).valid).toBe(true);
  });
});

/* ============================================================================
 * 7. End-to-End Clean Kreutzer & Enrico Polo Etudes (Zero Errors)
 * ========================================================================== */

describe('validator.ts — authentic Kreutzer & Enrico Polo etudes pass with zero errors', () => {
  it('validates a complete 4-bar Kreutzer shifting & bowing etude with zero errors and zero repairs', () => {
    const kreutzerEtude = makeEtude({
      id: 'kreutzer_shift_sample',
      title: 'Cantabile Shifting Study in G Major (after Kreutzer #11)',
      style: 'kreutzer',
      skillId: 'shifting',
      archetypeId: 'shift_old_finger',
      difficulty: 4,
      keySignature: 'G',
      timeSignature: { beats: 4, beatValue: 4 },
      tempoBpm: 84,
      tempoMarking: 'Andante cantabile',
      measures: [
        {
          index: 0,
          harmony: 'I',
          events: [
            { index: 0, duration: 'q', position: 1, pitches: [p('g/4', 'D', 3)], bowing: 'down', dynamic: 'mf' },
            { index: 1, duration: 'q', pitches: [p('b/4', 'A', 1)], bowing: 'up' },
            {
              index: 2,
              duration: 'q',
              position: 3,
              shift: { toPosition: 3, type: 'old_finger', guideVexKey: 'c/5' },
              pitches: [p('d/5', 'A', 1, { shiftFromFinger: 1 })],
              bowing: 'down',
            },
            { index: 3, duration: 'q', pitches: [p('g/5', 'A', 4)], bowing: 'up' },
          ],
        },
        {
          index: 1,
          harmony: 'IV',
          events: [
            { index: 0, duration: 'q', pitches: [p('e/5', 'A', 2)], bowing: 'down' },
            { index: 1, duration: 'q', pitches: [p('c/5', 'E', 1)] /* wait: c/5 is A string! Let's stay on A string */, bowing: 'up' },
            { index: 2, duration: 'q', position: 1, shift: { toPosition: 1, type: 'old_finger' }, pitches: [p('b/4', 'A', 1)], bowing: 'down' },
            { index: 3, duration: 'q', pitches: [p('a/4', 'A', 0)], bowing: 'up' },
          ],
        },
        {
          index: 2,
          harmony: 'V7',
          events: [
            { index: 0, duration: '8', pitches: [p('f#/4', 'D', 2)], bowing: 'down' },
            { index: 1, duration: '8', pitches: [p('a/4', 'A', 0)], bowing: 'down' },
            { index: 2, duration: '8', pitches: [p('d/5', 'A', 3)], bowing: 'up' },
            { index: 3, duration: '8', pitches: [p('c/5', 'A', 2)], bowing: 'up' },
            { index: 4, duration: 'q', pitches: [p('b/4', 'A', 1)], bowing: 'down' },
            { index: 5, duration: 'q', pitches: [p('a/4', 'A', 0)], bowing: 'up' },
          ],
        },
        {
          index: 3,
          harmony: 'I',
          events: [
            { index: 0, duration: 'h', pitches: [p('g/4', 'D', 3)], bowing: 'down', dynamic: 'p' },
            { index: 1, duration: 'h', pitches: [p('g/3', 'G', 0)], bowing: 'up', articulation: 'tenuto' },
          ],
        },
      ],
      slurs: [
        { startMeasure: 0, startEvent: 1, endMeasure: 0, endEvent: 2 },
        { startMeasure: 2, startEvent: 0, endMeasure: 2, endEvent: 1 },
        { startMeasure: 2, startEvent: 2, endMeasure: 2, endEvent: 3 },
      ],
      hairpins: [{ type: 'cresc', startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 3 }],
    });

    // Fix measure 1 event 1 c/5 -> A string finger 2? Wait: in pos 3 on A string, A4(69)+5=D5(74) is f1, so E5(76) is f2, and c/5 (72) on D string is x=10 (f4 in pos 3!). Let's place c/5 on D string finger 4!
    kreutzerEtude.measures[1].events[1].pitches = [p('c/5', 'D', 4)];

    const check = validateEtude(kreutzerEtude);
    expect(check.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(check.valid).toBe(true);

    const repairCheck = validateAndRepairEtude(kreutzerEtude);
    expect(repairCheck.valid).toBe(true);
    expect(repairCheck.repaired).toBe(false);
  });

  it('validates a complete 4-bar Enrico Polo double-stop & crossed-finger etude with zero errors', () => {
    const poloEtude = makeEtude({
      id: 'polo_crossed_sample',
      title: 'Cantabile Sixths & Crossed Voices in G Major (after Polo Op. 30)',
      style: 'polo',
      skillId: 'crossed_double_stops',
      archetypeId: 'cds_sixths_swap',
      difficulty: 6,
      keySignature: 'G',
      timeSignature: { beats: 3, beatValue: 4 },
      tempoBpm: 72,
      tempoMarking: 'Andante espressivo',
      measures: [
        {
          index: 0,
          harmony: 'I',
          events: [
            {
              index: 0,
              duration: 'q',
              crossingType: 'shared_finger_swap',
              pitches: [p('e/4', 'D', 1), p('c/5', 'A', 2, { crossed: true })],
              bowing: 'down',
              dynamic: 'mp',
            },
            {
              index: 1,
              duration: 'q',
              crossingType: 'shared_finger_swap',
              pitches: [p('f#/4', 'D', 2, { crossed: true }), p('d/5', 'A', 3)],
              bowing: 'up',
            },
            {
              index: 2,
              duration: 'q',
              crossingType: 'shared_finger_swap',
              pitches: [p('g/4', 'D', 3, { crossed: true }), p('e/5', 'A', 4)],
              bowing: 'down',
            },
          ],
        },
        {
          index: 1,
          harmony: 'IV',
          events: [
            // P5 barre with finger 3 (c/5 on D x=10? no, g/4(D:3,x=5)+d/5(A:3,x=5)!)
            { index: 0, duration: 'q', pitches: [p('g/4', 'D', 3), p('d/5', 'A', 3)], bowing: 'up' },
            // Anchor crossing with D:2 (f#/4) held while A string crosses
            {
              index: 1,
              duration: 'q',
              crossingType: 'anchor_crossing',
              isAnchorHeld: 'low',
              pitches: [p('f#/4', 'D', 2), p('b/4', 'A', 1)],
              bowing: 'down',
            },
            {
              index: 2,
              duration: 'q',
              crossingType: 'anchor_crossing',
              isAnchorHeld: 'low',
              pitches: [p('f#/4', 'D', 2), p('d/5', 'A', 3)],
              bowing: 'up',
            },
          ],
        },
        {
          index: 2,
          harmony: 'V7',
          events: [
            // Interlocked 3rds: (3,1) -> (4,2) -> (2,0)
            { index: 0, duration: 'q', crossingType: 'interlock_3rds', pitches: [p('a/4', 'D', 4), p('c/5', 'A', 2)], bowing: 'down' },
            { index: 1, duration: 'q', crossingType: 'interlock_3rds', pitches: [p('g/4', 'D', 3), p('b/4', 'A', 1)], bowing: 'up' },
            { index: 2, duration: 'q', crossingType: 'interlock_3rds', pitches: [p('f#/4', 'D', 2), p('a/4', 'A', 0)], bowing: 'down' },
          ],
        },
        {
          index: 3,
          harmony: 'I',
          events: [
            // Final resonant 3-note tonic chord across G-D-A
            {
              index: 0,
              duration: 'h',
              dotted: true,
              pitches: [p('g/3', 'G', 0), p('d/4', 'D', 0), p('b/4', 'A', 1)],
              bowing: 'down',
              dynamic: 'mf',
            },
          ],
        },
      ],
      slurs: [
        { startMeasure: 0, startEvent: 0, endMeasure: 0, endEvent: 1 },
        { startMeasure: 2, startEvent: 0, endMeasure: 2, endEvent: 1 },
      ],
      hairpins: [{ type: 'decresc', startMeasure: 2, startEvent: 0, endMeasure: 2, endEvent: 2 }],
    });

    const check = validateEtude(poloEtude);
    expect(check.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(check.valid).toBe(true);

    const repairCheck = validateAndRepairEtude(poloEtude);
    expect(repairCheck.valid).toBe(true);
    expect(repairCheck.repaired).toBe(false);
    expect(repairCheck.destructiveRepairCount).toBe(0);
  });
});

/* ============================================================================
 * 8. Plan-Aware Constraints, Destructive Repair Classification & Pass-6 Quality
 * ========================================================================== */

describe('validator.ts — plan constraints, destructiveRepairCount, composer stripping & Pass-6 quality', () => {
  it('enforces maxPosition, spanScale, forbidDoubleStops, and strips historical composer names', () => {
    const etude = makeEtude({
      title: 'Cantabile Bowing (after Kreutzer #2)',
      subtitle: 'In the style of Enrico Polo',
      skillId: 'bowing',
      difficulty: 6,
      measures: [
        {
          index: 0,
          harmony: 'I',
          events: [
            // Double stop forbidden during left_hand_recovery
            { index: 0, duration: 'h', pitches: [p('d/4', 'D', 0), p('b/4', 'A', 1)] },
            // Position 5 exceeds plan maxPosition: 3
            { index: 1, duration: 'h', position: 5, pitches: [p('e/6', 'E', 4)] },
          ],
        },
      ],
    });

    const check = validateEtude(etude, {
      maxPosition: 3,
      forbidDoubleStops: true,
      forbidHistoricalComposerNames: true,
    });
    expect(check.valid).toBe(false);
    expect(check.issues.some((i) => i.code === 'ERR_FORBIDDEN_DOUBLE_STOP')).toBe(true);
    expect(check.issues.some((i) => i.code === 'ERR_OUT_OF_RANGE')).toBe(true);

    const repaired = validateAndRepairEtude(etude, {
      maxPosition: 3,
      forbidDoubleStops: true,
      forbidHistoricalComposerNames: true,
    });
    expect(repaired.valid).toBe(true);
    expect(repaired.destructiveRepairCount).toBeGreaterThanOrEqual(2);
    expect(repaired.etude.measures[0].events[0].pitches).toHaveLength(1);
    expect(repaired.etude.title).not.toMatch(/kreutzer/i);
    expect(repaired.etude.subtitle ?? '').not.toMatch(/polo/i);
    expect(stripHistoricalComposerNames('Study after Paganini & Mazas')).not.toMatch(/paganini|mazas/i);
  });

  it('distinguishes benign SYNC_MIDI repairs (destructiveRepairCount=0) from destructive note mutations', () => {
    const benignMidiMismatch = makeEtude({
      measures: [
        {
          index: 0,
          harmony: 'I',
          events: [
            {
              index: 0,
              duration: 'w',
              // Wrong midi number for d/4 (should be 62), benignly synced without changing pitch/rhythm
              pitches: [{ vexKey: 'd/4', midi: 99, string: 'D', finger: 0 }],
            },
          ],
        },
      ],
    });

    const repaired = validateAndRepairEtude(benignMidiMismatch);
    expect(repaired.valid).toBe(true);
    expect(repaired.repaired).toBe(true);
    expect(repaired.destructiveRepairCount).toBe(0);
    expect(repaired.etude.measures[0].events[0].pitches[0].midi).toBe(62);
  });

  it('evaluates Pass-6 musical quality: catches barCount mismatch, monotony, missing cadence, and bow-parity retakes', () => {
    // 4 identical bars in D major ending on A4 (dominant, not tonic) with fast 16th bow retake
    const flatBar = (idx: number) => ({
      index: idx,
      events: [
        { index: 0, duration: '16' as const, pitches: [p('a/4', 'A', 0)], bowing: 'down' as const },
        { index: 1, duration: '16' as const, pitches: [p('a/4', 'A', 0)], bowing: 'down' as const }, // impossible fast 16th retake
        { index: 2, duration: '8' as const, pitches: [p('a/4', 'A', 0)] },
        { index: 3, duration: 'h' as const, dotted: true, pitches: [p('a/4', 'A', 0)] },
      ],
    });

    const weakEtude = makeEtude({
      keySignature: 'D',
      tempoBpm: 100,
      measures: [flatBar(0), flatBar(1), flatBar(2), flatBar(3)],
    });

    const quality = evaluateMusicalQuality(weakEtude, {
      expectedBarCount: 8,
      expectedKeySignature: 'D',
      expectedTimeSignature: { beats: 4, beatValue: 4 },
    });

    expect(quality.passed).toBe(false);
    expect(quality.hardFailures.some((f) => /expected 8 bars/i.test(f))).toBe(true);
    expect(quality.metrics.cadenceResolvesToTonic).toBe(false);
    expect(quality.metrics.bowParityViolations).toBeGreaterThanOrEqual(1);
    expect(quality.metrics.uniqueBarPatterns).toBe(1);
  });
});

