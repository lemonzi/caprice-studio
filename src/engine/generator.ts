/**
 * Melodic Kreutzer & Enrico Polo Algorithmic Etude Composer (Engine A).
 *
 * Enforces Gate M0 (Anti-Ševčík):
 *  - Every generated etude across all 6 SkillIds (`shifting`, `arpeggios`, `double_stops`,
 *    `crossed_double_stops`, `bowing`, `agility`), Levels 1–10, and {8, 12, 16} bars is a
 *    genuine, singable, harmonically active Kreutzer or Enrico Polo miniature study.
 *  - Real tonal chord progression changing every bar (`measure.harmony`), melodic/compound-melody
 *    contour peaking at 65–78%, expressive dynamics & hairpins, authentic Polo crossed-finger
 *    double stops (`crossed: true`, `crossingType`, `isAnchorHeld`), all 12 Kreutzer #2 bowing
 *    permutations, lush low-LH-strain recovery studies, and clean `V(7) → I/i` tonic cadences.
 *  - Every output runs through `validateAndRepairEtude()` and exits with ZERO validation errors.
 */

import type {
  ArticulationType,
  BaseDuration,
  BowDirection,
  CrossingType,
  DynamicMark,
  Etude,
  FingerNumber,
  HairpinSpan,
  Measure,
  PhysicalLoad,
  PitchSpec,
  ShiftType,
  SlurSpan,
  TimeSignature,
  ViolinString,
  VoiceEvent,
  WorkoutPlan,
} from '../types/etude';
import {
  buildChordMidiPool,
  buildEtudeTitleAndCue,
  buildScaleMidiPool,
  getBariolageOpenString,
  getChordCharacteristicPc,
  getHarmonicProgression,
  getKeySpec,
  getPhraseContourTarget,
  nearestMidiInPool,
  pickTempoMarking,
  selectKreutzer2Pattern,
  selectProgressionId,
  type BowingPatternSpec,
  type ChordSpec,
  type ProgressionId,
} from './patterns';
import { validateAndRepairEtude } from './validator';
import {
  INDEX_TO_STRING,
  MAX_OFFSET_BY_STRING,
  MIN_VIOLIN_MIDI,
  OPEN_MIDI_BY_STRING,
  STRING_TO_INDEX,
  durationToTicks,
  findBestStringAndFinger,
  getLevelRange,
  getMaxPairSpanMm,
  getPositionBounds,
  isValidKeySignature,
  measureCapacityTicks,
  midiToVexKey,
  normalizeKeySignature,
  spanMm,
  ticksToDurationSequence,
  type LevelRange,
} from './violinTheory';

/* ============================================================================
 * 1. Deterministic Seeded PRNG (`mulberry32`)
 * ========================================================================== */

/**
 * Fast, deterministic 32-bit PRNG returning values uniformly in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================================
 * 2. Shared Musical, Biomechanical & Voice-Leading Utilities
 * ========================================================================== */

interface ComposerContext {
  plan: WorkoutPlan;
  keySig: string;
  level: number;
  lvlInt: number;
  levelRange: LevelRange;
  maxAllowedPos: number;
  spanScale: number;
  tempoBpm: number;
  capacity: number;
  barCount: number;
  progression: ChordSpec[];
  rng: () => number;
  effectiveMinMidi: number;
  effectiveMaxMidi: number;
}

interface ShiftTracker {
  currentPos: number;
  prevTicks: number;
  prevWasOpen: boolean;
  shiftsInBar: number;
}

const ADJACENT_PAIRS: ReadonlyArray<readonly [ViolinString, ViolinString]> = [
  ['G', 'D'],
  ['D', 'A'],
  ['A', 'E'],
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ticksToSec(ticks: number, bpm: number): number {
  return (ticks / 4) * (60 / Math.max(40, bpm));
}

function minSwapDurationSec(lvlInt: number): number {
  if (lvlInt <= 5) return 0.3;
  if (lvlInt <= 7) return 0.2;
  return 0.13;
}

function getEffectiveMaxPosForString(
  s: ViolinString,
  levelRange: LevelRange,
  maxAllowedPos: number,
): number {
  return Math.max(1, Math.min(levelRange.maxPosByString[s], maxAllowedPos));
}

function getEffectiveMaxOffsetForString(
  s: ViolinString,
  levelRange: LevelRange,
  maxAllowedPos: number,
): number {
  const effPos = getEffectiveMaxPosForString(s, levelRange, maxAllowedPos);
  return Math.min(MAX_OFFSET_BY_STRING[s], getPositionBounds(effPos).maxOffset);
}

function computeEffectiveMaxMidi(levelRange: LevelRange, maxAllowedPos: number): number {
  const eMaxOff = getEffectiveMaxOffsetForString('E', levelRange, maxAllowedPos);
  return Math.min(levelRange.maxMidi, OPEN_MIDI_BY_STRING.E + eMaxOff);
}

/**
 * Fold a MIDI pitch by octaves into [minMidi, maxMidi] while preserving pitch class.
 */
function foldIntoRange(midi: number, minMidi: number, maxMidi: number): number {
  let m = Math.round(midi);
  while (m < minMidi) m += 12;
  while (m > maxMidi) m -= 12;
  return clamp(m, minMidi, maxMidi);
}

/**
 * Checks whether shifting from `fromPos` to `toPos` is legal under levelRange shift distance,
 * velocity, and bar density limits.
 */
function canShiftTo(
  tracker: ShiftTracker,
  toPos: number,
  ctx: ComposerContext,
): boolean {
  if (toPos === tracker.currentPos) return true;
  if (toPos > ctx.maxAllowedPos) return false;
  if (!ctx.levelRange.allowedPositions.includes(toPos)) return false;
  const shiftSt = Math.abs(
    getPositionBounds(toPos).canonicalF1 - getPositionBounds(tracker.currentPos).canonicalF1,
  );
  if (shiftSt === 0) return true;
  if (ctx.levelRange.maxShiftsPerBar === 0 || tracker.shiftsInBar >= ctx.levelRange.maxShiftsPerBar) {
    return false;
  }
  const maxShift =
    ctx.lvlInt === 2 && tracker.prevWasOpen
      ? Math.max(ctx.levelRange.maxShiftSemitones, 5)
      : ctx.levelRange.maxShiftSemitones;
  if (shiftSt > maxShift) return false;

  const prevSec = ticksToSec(tracker.prevTicks, ctx.tempoBpm);
  const vel = shiftSt / Math.max(prevSec, 0.08);
  const maxVel = tracker.prevWasOpen
    ? ctx.levelRange.maxShiftVelocityStPerSec * 1.5
    : ctx.levelRange.maxShiftVelocityStPerSec;
  return vel <= maxVel - 0.5;
}

/**
 * Realizes a single MIDI pitch strictly within playable string/position bounds.
 */
function realizeSinglePitch(
  rawMidi: number,
  targetPos: number,
  ctx: ComposerContext,
  preferString?: ViolinString,
  allowOpen = true,
): { pitch: PitchSpec; position: number } {
  const midi = foldIntoRange(rawMidi, ctx.effectiveMinMidi, ctx.effectiveMaxMidi);
  const boundedPos = clamp(targetPos, 0.5, ctx.maxAllowedPos);

  // Try preferred placement via violinTheory helper first
  const candidate = findBestStringAndFinger(midi, boundedPos, preferString);
  const candMaxOff = getEffectiveMaxOffsetForString(
    candidate.string,
    ctx.levelRange,
    ctx.maxAllowedPos,
  );
  const candOffset = midi - OPEN_MIDI_BY_STRING[candidate.string];
  if (
    candOffset >= 0 &&
    candOffset <= candMaxOff &&
    (allowOpen || candOffset > 0) &&
    candidate.position <= ctx.maxAllowedPos
  ) {
    const pitch: PitchSpec = {
      vexKey: midiToVexKey(midi, ctx.keySig),
      midi,
      string: candidate.string,
      finger: candOffset === 0 ? 0 : candidate.finger,
      ...(candidate.extension && ctx.plan.physicalState !== 'left_hand_recovery'
        ? { extension: candidate.extension }
        : {}),
    };
    return { pitch, position: candidate.position };
  }

  // Fallback scan across all strings honoring exact maxAllowedPos & string ceilings
  let best: { pitch: PitchSpec; position: number; score: number } | null = null;
  const positionsToTry = ctx.levelRange.allowedPositions.filter((p) => p <= ctx.maxAllowedPos);
  const posPool = positionsToTry.length > 0 ? positionsToTry : [1];

  for (const s of INDEX_TO_STRING) {
    const off = midi - OPEN_MIDI_BY_STRING[s];
    const maxOff = getEffectiveMaxOffsetForString(s, ctx.levelRange, ctx.maxAllowedPos);
    if (off < 0 || off > maxOff) continue;
    if (off === 0 && allowOpen) {
      const score = (preferString === s ? 0 : 1) + (boundedPos <= 1 ? 0 : 1.5);
      if (!best || score < best.score) {
        best = {
          pitch: { vexKey: midiToVexKey(midi, ctx.keySig), midi, string: s, finger: 0 },
          position: boundedPos,
          score,
        };
      }
      continue;
    }
    if (off === 0) continue;
    for (const p of posPool) {
      if (p > ctx.levelRange.maxPosByString[s]) continue;
      const b = getPositionBounds(p);
      const rel = off - b.canonicalF1;
      if (rel < -1 || rel > 6 || off < b.minOffset || off > b.maxOffset) continue;
      const finger: FingerNumber =
        rel <= 0 ? 1 : rel <= 2 ? 2 : rel <= 4 ? 3 : 4;
      const ext =
        rel === -1 && p >= 2 ? ('low' as const) : rel === 6 ? ('high' as const) : undefined;
      if (ext && ctx.plan.physicalState === 'left_hand_recovery') continue;
      const score =
        Math.abs(p - boundedPos) * 2 +
        (preferString === s ? -0.8 : 0.4) +
        (ext ? 1.0 : 0);
      if (!best || score < best.score) {
        best = {
          pitch: {
            vexKey: midiToVexKey(midi, ctx.keySig),
            midi,
            string: s,
            finger,
            ...(ext ? { extension: ext } : {}),
          },
          position: p,
          score,
        };
      }
    }
  }

  if (best) {
    return { pitch: best.pitch, position: best.position };
  }

  // Ultimate safe fallback on D/A string in 1st position
  const safeMidi = foldIntoRange(midi, 62, 76);
  const fb = findBestStringAndFinger(safeMidi, 1);
  return {
    pitch: {
      vexKey: midiToVexKey(safeMidi, ctx.keySig),
      midi: safeMidi,
      string: fb.string,
      finger: safeMidi === OPEN_MIDI_BY_STRING[fb.string] ? 0 : fb.finger,
    },
    position: 1,
  };
}

/**
 * Helper to check if two pitched events are string-adjacent for valid slurs.
 */
function eventsStringAdjacent(a: VoiceEvent, b: VoiceEvent): boolean {
  if (a.isRest || b.isRest || a.pitches.length === 0 || b.pitches.length === 0) return false;
  if (a.pitches.length >= 2 && b.pitches.length >= 2) {
    const aLow = Math.min(...a.pitches.map((p) => STRING_TO_INDEX[p.string]));
    const bLow = Math.min(...b.pitches.map((p) => STRING_TO_INDEX[p.string]));
    return Math.abs(bLow - aLow) <= 1;
  }
  for (const pa of a.pitches) {
    for (const pb of b.pitches) {
      if (Math.abs(STRING_TO_INDEX[pb.string] - STRING_TO_INDEX[pa.string]) <= 1) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Safely appends a slur span after verifying string adjacency, no rests, and duration budget.
 */
function tryAddSlur(
  slurs: SlurSpan[],
  measures: Measure[],
  startMeasure: number,
  startEvent: number,
  endMeasure: number,
  endEvent: number,
  ctx: ComposerContext,
): boolean {
  if (startMeasure < 0 || endMeasure >= measures.length) return false;
  if (startMeasure > endMeasure || (startMeasure === endMeasure && startEvent >= endEvent)) {
    return false;
  }

  // Collect events in span
  const spanEvents: VoiceEvent[] = [];
  for (let m = startMeasure; m <= endMeasure; m++) {
    const evs = measures[m]?.events ?? [];
    const eStart = m === startMeasure ? startEvent : 0;
    const eEnd = m === endMeasure ? endEvent : evs.length - 1;
    if (eStart < 0 || eEnd >= evs.length) return false;
    for (let e = eStart; e <= eEnd; e++) {
      spanEvents.push(evs[e]);
    }
  }
  if (spanEvents.length < 2) return false;

  let totalTicks = 0;
  let prev: VoiceEvent | null = null;
  for (const ev of spanEvents) {
    if (ev.isRest || ev.pitches.length === 0) return false;
    totalTicks += durationToTicks(ev.duration, ev.dotted);
    if (prev && !eventsStringAdjacent(prev, ev)) return false;
    prev = ev;
  }

  const durSec = ticksToSec(totalTicks, ctx.tempoBpm);
  if (durSec > ctx.levelRange.maxSlurDurationSec - 0.05) return false;

  slurs.push({ startMeasure, startEvent, endMeasure, endEvent });
  return true;
}

/* ============================================================================
 * 3. Biomechanical Double-Stop & Polo Crossed-Finger Realizer
 * ========================================================================== */

interface PrevDsState {
  low: PitchSpec;
  high: PitchSpec;
  durSec: number;
  slurred: boolean;
}

interface DoubleStopSearchOpts {
  targetPos: number;
  preferPair?: readonly [ViolinString, ViolinString];
  preferFingers?: readonly [FingerNumber, FingerNumber];
  requireOpen?: boolean;
  anchorLow?: { midi: number; string: ViolinString; finger: FingerNumber };
  anchorHigh?: { midi: number; string: ViolinString; finger: FingerNumber };
  preferSharedSwap?: boolean;
  prevDs?: PrevDsState;
}

function isDoubleStopValid(
  low: PitchSpec,
  high: PitchSpec,
  ctx: ComposerContext,
  prevDs?: PrevDsState,
): boolean {
  const sLow = STRING_TO_INDEX[low.string];
  const sHigh = STRING_TO_INDEX[high.string];
  if (sHigh - sLow !== 1) return false;
  if (high.midi < low.midi) return false;

  const interval = high.midi - low.midi;
  if (!ctx.levelRange.allowedDoubleStopIntervals.includes(interval)) return false;

  const xLow = low.midi - OPEN_MIDI_BY_STRING[low.string];
  const xHigh = high.midi - OPEN_MIDI_BY_STRING[high.string];
  const maxLow = getEffectiveMaxOffsetForString(low.string, ctx.levelRange, ctx.maxAllowedPos);
  const maxHigh = getEffectiveMaxOffsetForString(high.string, ctx.levelRange, ctx.maxAllowedPos);
  if (xLow < 0 || xHigh < 0 || xLow > maxLow || xHigh > maxHigh) return false;
  if (low.midi < MIN_VIOLIN_MIDI || high.midi > ctx.effectiveMaxMidi) return false;

  if ((xLow === 0) !== (low.finger === 0)) return false;
  if ((xHigh === 0) !== (high.finger === 0)) return false;

  const bothStopped = low.finger > 0 && high.finger > 0;
  if (ctx.lvlInt <= 2 && bothStopped) return false;

  if (interval === 0 && bothStopped) {
    if (ctx.lvlInt < 7) return false;
    if (ctx.lvlInt <= 8 && Math.min(xLow, xHigh) < 5) return false;
  }

  // Open-string contact-point guardrail (avoid warning)
  if ((xLow === 0) !== (xHigh === 0)) {
    const xStopped = xLow === 0 ? xHigh : xLow;
    if (xStopped > ctx.levelRange.maxOpenContactOffset) return false;
  }

  if (bothStopped) {
    const dx = xHigh - xLow;
    const df = high.finger - low.finger;

    if (df === 0) {
      if (dx !== 0) return false;
      if (ctx.lvlInt < 3 || (low.finger === 4 && ctx.lvlInt < 5)) return false;
    } else {
      if ((dx > 0 && df < 0) || (dx < 0 && df > 0)) return false;
      if (dx === 0) {
        if (Math.abs(df) > 1 || ctx.lvlInt < 8) return false;
      } else {
        const absDf = Math.abs(df);
        const absDx = Math.abs(dx);
        if (absDf === 1 && (absDx > 3 || (absDx === 3 && ctx.lvlInt < 6 && Math.min(xLow, xHigh) < 6))) {
          return false;
        }
        if (
          absDf === 2 &&
          (absDx < 2 || absDx > 5 || (absDx === 5 && dx > 0 && ctx.lvlInt < 9) || (absDx === 5 && dx < 0 && ctx.lvlInt < 8))
        ) {
          return false;
        }
        if (absDf === 3 && ((dx > 0 && (dx < 3 || dx > 9)) || (dx < 0 && (dx > -3 || dx < -7)))) {
          return false;
        }
      }
      const maxMm = getMaxPairSpanMm(ctx.lvlInt, low.finger, high.finger) * ctx.spanScale;
      if (spanMm(xLow, xHigh) > maxMm - 0.5) return false;
      // Avoid high-position crowding
      if (Math.abs(df) === 1 && Math.abs(xHigh - xLow) === 1 && Math.min(xLow, xHigh) >= 16) {
        return false;
      }
    }
  }

  // Transition check against previous double stop on the same string pair
  if (prevDs && prevDs.low.string === low.string && prevDs.high.string === high.string) {
    const pLF = prevDs.low.finger;
    const pHF = prevDs.high.finger;
    const nLF = low.finger;
    const nHF = high.finger;

    // Forbid simultaneous double swap unless L8+, detached, and slow
    if (pLF > 0 && pHF > 0 && pLF !== pHF && pHF === nLF && pLF === nHF) {
      if (ctx.lvlInt < 8 || prevDs.durSec < 0.36 || prevDs.slurred) return false;
    }

    // Shared-finger string swap check
    const swapU2L = pHF > 0 && pHF === nLF && pLF !== nLF;
    const swapL2U = pLF > 0 && pLF === nHF && pHF !== nHF;
    if (swapU2L || swapL2U) {
      const xPrev = swapU2L
        ? prevDs.high.midi - OPEN_MIDI_BY_STRING[prevDs.high.string]
        : prevDs.low.midi - OPEN_MIDI_BY_STRING[prevDs.low.string];
      const xNext = swapU2L
        ? low.midi - OPEN_MIDI_BY_STRING[low.string]
        : high.midi - OPEN_MIDI_BY_STRING[high.string];
      if (Math.abs(xNext - xPrev) > 2) return false;
      if (prevDs.durSec < minSwapDurationSec(ctx.lvlInt) + 0.01) return false;
    }
  }

  return true;
}

/**
 * Finds the most musical & biomechanically sound adjacent-string double stop for `(lowMidi, highMidi)`.
 */
function findMusicalDoubleStop(
  lowMidi: number,
  highMidi: number,
  ctx: ComposerContext,
  opts: DoubleStopSearchOpts,
): [PitchSpec, PitchSpec] | null {
  const mLow = Math.min(lowMidi, highMidi);
  const mHigh = Math.max(lowMidi, highMidi);
  const targetF1 = getPositionBounds(opts.targetPos).canonicalF1;

  let best: { pair: [PitchSpec, PitchSpec]; score: number } | null = null;

  for (const [sLow, sHigh] of ADJACENT_PAIRS) {
    if (opts.anchorLow && opts.anchorLow.string !== sLow) continue;
    if (opts.anchorHigh && opts.anchorHigh.string !== sHigh) continue;

    const xLow = mLow - OPEN_MIDI_BY_STRING[sLow];
    const xHigh = mHigh - OPEN_MIDI_BY_STRING[sHigh];
    if (xLow < 0 || xHigh < 0) continue;
    if (opts.requireOpen && xLow !== 0 && xHigh !== 0) continue;

    const lowFingers: readonly FingerNumber[] =
      opts.anchorLow
        ? [opts.anchorLow.finger]
        : xLow === 0
          ? [0]
          : [1, 2, 3, 4];
    const highFingers: readonly FingerNumber[] =
      opts.anchorHigh
        ? [opts.anchorHigh.finger]
        : xHigh === 0
          ? [0]
          : [1, 2, 3, 4];

    for (const fLow of lowFingers) {
      for (const fHigh of highFingers) {
        const lowSpec: PitchSpec = {
          vexKey: midiToVexKey(mLow, ctx.keySig),
          midi: mLow,
          string: sLow,
          finger: fLow,
        };
        const highSpec: PitchSpec = {
          vexKey: midiToVexKey(mHigh, ctx.keySig),
          midi: mHigh,
          string: sHigh,
          finger: fHigh,
        };

        if (!isDoubleStopValid(lowSpec, highSpec, ctx, opts.prevDs)) continue;

        let score = 0;
        const anchorLow = xLow === 0 ? targetF1 : xLow - (fLow - 1) * 1.5;
        const anchorHigh = xHigh === 0 ? targetF1 : xHigh - (fHigh - 1) * 1.5;
        score += Math.abs(anchorLow - targetF1) + Math.abs(anchorHigh - targetF1);
        if (xLow > 0 && xHigh > 0) score += spanMm(xLow, xHigh) * 0.04;

        if (opts.preferPair && opts.preferPair[0] === sLow && opts.preferPair[1] === sHigh) {
          score -= 2.5;
        }
        if (opts.preferFingers && opts.preferFingers[0] === fLow && opts.preferFingers[1] === fHigh) {
          score -= 4.0;
        }
        if (opts.preferSharedSwap && opts.prevDs && opts.prevDs.low.string === sLow) {
          const isSwap =
            (opts.prevDs.high.finger > 0 && opts.prevDs.high.finger === fLow) ||
            (opts.prevDs.low.finger > 0 && opts.prevDs.low.finger === fHigh);
          if (isSwap) score -= 5.0;
        }

        if (!best || score < best.score) {
          best = { pair: [lowSpec, highSpec], score };
        }
      }
    }
  }

  return best ? best.pair : null;
}

/* ============================================================================
 * 4. Cadential Final Measure Builder (Resonant Tonic Arrival)
 * ========================================================================== */

/**
 * Builds a playable 3-note resonant violin tonic chord on 3 adjacent strings (L4+).
 */
function buildResonantTonicTripleStop(ctx: ComposerContext): PitchSpec[] | null {
  if (ctx.lvlInt < 4 || ctx.plan.physicalState === 'left_hand_recovery') return null;

  const key = getKeySpec(ctx.keySig);
  const tonicPc = key.tonicPc;
  const thirdPc = (tonicPc + (key.isMinor ? 3 : 4)) % 12;
  const fifthPc = (tonicPc + 7) % 12;

  const tripleSets: ReadonlyArray<readonly [ViolinString, ViolinString, ViolinString]> = [
    ['G', 'D', 'A'],
    ['D', 'A', 'E'],
  ];

  // Try idiomatic violin chord voicings: root on lowest string (or 5th on open G/D), 5th/root on middle, 3rd/root on top
  for (const [s0, s1, s2] of tripleSets) {
    const o0 = OPEN_MIDI_BY_STRING[s0];
    const o1 = OPEN_MIDI_BY_STRING[s1];
    const o2 = OPEN_MIDI_BY_STRING[s2];

    const cands0: number[] = [];
    const cands1: number[] = [];
    const cands2: number[] = [];

    for (let x = 0; x <= 7; x++) {
      if ((o0 + x) % 12 === tonicPc) cands0.push(o0 + x);
      if ((o1 + x) % 12 === fifthPc || (o1 + x) % 12 === tonicPc || (o1 + x) % 12 === thirdPc) {
        cands1.push(o1 + x);
      }
      if ((o2 + x) % 12 === thirdPc || (o2 + x) % 12 === tonicPc || (o2 + x) % 12 === fifthPc) {
        cands2.push(o2 + x);
      }
    }

    for (const m0 of cands0) {
      for (const m1 of cands1) {
        if (m1 <= m0) continue;
        for (const m2 of cands2) {
          if (m2 <= m1) continue;
          const pcs = new Set([m0 % 12, m1 % 12, m2 % 12]);
          if (!pcs.has(tonicPc) || !pcs.has(thirdPc)) continue;

          // Realize in 1st position so every note has a distinct clean finger (or open string)
          const r0 = realizeSinglePitch(m0, 1, ctx, s0, true);
          const r1 = realizeSinglePitch(m1, 1, ctx, s1, true);
          const r2 = realizeSinglePitch(m2, 1, ctx, s2, true);
          if (r0.pitch.string !== s0 || r1.pitch.string !== s1 || r2.pitch.string !== s2) continue;
          // Ensure stopped fingers don't illegally collide on non-P5 intervals
          const pair01Ok = isDoubleStopValid(r0.pitch, r1.pitch, ctx);
          const pair12Ok = isDoubleStopValid(r1.pitch, r2.pitch, ctx);
          if (pair01Ok && pair12Ok) {
            return [r0.pitch, r1.pitch, r2.pitch];
          }
        }
      }
    }
  }
  return null;
}

/**
 * Builds the closing tonic measure (`barCount - 1`), resolving cleanly from the penultimate V(7)
 * into a resonant sustained tonic, double-stop tonic, triple-stop chord, or crisp Kreutzer tag.
 */
function buildCadenceFinalMeasure(
  measureIndex: number,
  ctx: ComposerContext,
  lastMidi: number,
  preferDoubleStop: boolean,
  cantabile: boolean,
  prevDs?: PrevDsState,
): Measure {
  const key = getKeySpec(ctx.keySig);
  const tonicChord = ctx.progression[measureIndex];
  const tonicPool: number[] = [];
  for (let m = Math.max(55, ctx.effectiveMinMidi); m <= Math.min(ctx.effectiveMaxMidi, 83); m++) {
    if (((m % 12) + 12) % 12 === key.tonicPc) tonicPool.push(m);
  }
  const targetTonic = nearestMidiInPool(clamp(lastMidi, 60, 76), tonicPool);

  let finalPitches: PitchSpec[] = [];
  let finalPos = 1;

  // 1. For double-stop studies, resolve to a lush tonic double stop (or resonant 3-note chord at L5+)
  if (preferDoubleStop) {
    const thirdIv = key.isMinor ? 3 : 4;
    // Below upper tonic: major 3rd below tonic = minor 6th (8 st); minor 3rd below tonic = major 6th (9 st)
    const sixthIv = key.isMinor ? 9 : 8;
    const candidates: Array<[number, number]> = [
      [targetTonic, targetTonic + 12],
      [targetTonic - sixthIv, targetTonic],
      [targetTonic, targetTonic + thirdIv],
      [targetTonic - 5, targetTonic],
      [targetTonic, targetTonic + 7],
    ];
    for (const [lo, hi] of candidates) {
      const ds = findMusicalDoubleStop(lo, hi, ctx, {
        targetPos: 1,
        requireOpen: ctx.lvlInt <= 2,
        prevDs,
      });
      if (ds) {
        finalPitches = [ds[0], ds[1]];
        break;
      }
    }
  } else if (!cantabile && ctx.lvlInt >= 4 && ctx.rng() < 0.45) {
    // 2. Brisk Kreutzer L4+ resonant 3-note final tonic chord
    const triple = buildResonantTonicTripleStop(ctx);
    if (triple) {
      finalPitches = triple;
    }
  }

  // 3. Clean single-note tonic arrival fallback
  if (finalPitches.length === 0) {
    const realized = realizeSinglePitch(targetTonic, 1, ctx, undefined, true);
    finalPitches = [realized.pitch];
    finalPos = realized.position;
  }

  const events: VoiceEvent[] = [];
  const cap = ctx.capacity;

  if (cantabile || preferDoubleStop) {
    // Sustained full-bar tonic (whole in 4/4, dotted half in 3/4 & 6/8, half in 2/4)
    const seq = ticksToDurationSequence(cap);
    const firstDur = seq[0] ?? { duration: 'h' as BaseDuration };
    const firstTicks = durationToTicks(firstDur.duration, firstDur.dotted);
    events.push({
      index: 0,
      pitches: finalPitches,
      duration: firstDur.duration,
      ...(firstDur.dotted ? { dotted: true } : {}),
      bowing: 'down',
      ...(cantabile && cap >= 12 ? { articulation: 'fermata' as ArticulationType } : {}),
      ...(finalPos === 1 && !preferDoubleStop ? {} : {}),
    });
    const rem = cap - firstTicks;
    if (rem > 0) {
      for (const d of ticksToDurationSequence(rem)) {
        events.push({
          index: events.length,
          isRest: true,
          pitches: [],
          duration: d.duration,
          ...(d.dotted ? { dotted: true } : {}),
        });
      }
    }
  } else {
    // Energetic Kreutzer arrival: half note or quarter note + clean rests
    const hitTicks = cap >= 12 ? (finalPitches.length === 3 ? 4 : 8) : 4;
    const hitDur: BaseDuration = hitTicks === 8 ? 'h' : 'q';
    events.push({
      index: 0,
      pitches: finalPitches,
      duration: hitDur,
      bowing: 'down',
      articulation: finalPitches.length >= 2 ? 'accent' : 'tenuto',
    });
    const rem = cap - hitTicks;
    for (const d of ticksToDurationSequence(rem)) {
      events.push({
        index: events.length,
        isRest: true,
        pitches: [],
        duration: d.duration,
        ...(d.dotted ? { dotted: true } : {}),
      });
    }
  }

  return {
    index: measureIndex,
    harmony: tonicChord.roman,
    events,
  };
}

/* ============================================================================
 * 5. Expressive Musical Dynamics, Hairpins & Bowing Polish
 * ========================================================================== */

function applyMusicalExpression(
  measures: Measure[],
  hairpins: HairpinSpan[],
  ctx: ComposerContext,
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto',
): void {
  if (measures.length < 4) return;
  const n = measures.length;

  const isGentle =
    ctx.plan.physicalState === 'left_hand_recovery' ||
    ctx.plan.physicalState === 'bow_arm_recovery' ||
    ctx.plan.physicalState === 'gentle_cooldown';

  const openDyn: DynamicMark = isGentle
    ? 'mp'
    : character === 'cantabile'
      ? 'p'
      : character === 'leggiero'
        ? 'mp'
        : 'mf';
  const openExpr =
    character === 'cantabile'
      ? 'cantabile'
      : character === 'leggiero'
        ? 'leggiero'
        : character === 'risoluto'
          ? 'risoluto'
          : 'espressivo';

  // Bar 1 Beat 1: opening dynamic, expression text, and down-bow
  const firstEv = measures[0].events[0];
  if (firstEv && !firstEv.isRest) {
    firstEv.dynamic = openDyn;
    firstEv.expressionText = openExpr;
    if (!firstEv.bowing) firstEv.bowing = 'down';
  }

  // Mid-phrase contrast (around 38–50%)
  const midBar = Math.floor(n * 0.5);
  const climaxBar = Math.min(n - 3, Math.max(midBar, Math.round(n * 0.68)));
  const cadencePrepBar = n - 2;
  const finalBar = n - 1;

  // Crescendo hairpin leading into climax
  const crescStartBar = Math.max(1, climaxBar - 2);
  const crescStartEv = measures[crescStartBar]?.events[0];
  const climaxEndEvIdx = Math.max(0, (measures[climaxBar]?.events.length ?? 1) - 1);
  if (crescStartEv && !crescStartEv.isRest && climaxBar > crescStartBar) {
    hairpins.push({
      type: 'cresc',
      startMeasure: crescStartBar,
      startEvent: 0,
      endMeasure: climaxBar,
      endEvent: 0,
    });
  }

  // Climax dynamic peak
  const climaxEv = measures[climaxBar]?.events[0];
  if (climaxEv && !climaxEv.isRest) {
    climaxEv.dynamic = isGentle ? 'mf' : 'f';
    if (character === 'cantabile' && climaxBar !== 0) {
      climaxEv.expressionText = 'espress.';
    }
  }

  // Cadential shaping: either lyrical decrescendo to mp/p or triumphant f arrival
  if (character === 'cantabile' || isGentle) {
    const decrescStart = Math.min(cadencePrepBar, climaxBar + 1);
    const prepLastIdx = Math.max(0, (measures[cadencePrepBar]?.events.length ?? 1) - 1);
    if (decrescStart < cadencePrepBar || prepLastIdx > 0) {
      hairpins.push({
        type: 'decresc',
        startMeasure: decrescStart,
        startEvent: 0,
        endMeasure: cadencePrepBar,
        endEvent: prepLastIdx,
      });
    }
    const finalEv = measures[finalBar]?.events[0];
    if (finalEv && !finalEv.isRest) {
      finalEv.dynamic = 'p';
    }
  } else {
    // Kreutzer lively contrast: brief mp breath at phrase 2 if 12–16 bars, bright f cadence
    if (n >= 12) {
      const p2Bar = Math.floor(n / 3);
      const p2Ev = measures[p2Bar]?.events[0];
      if (p2Ev && !p2Ev.isRest && !p2Ev.dynamic) {
        p2Ev.dynamic = 'mp';
      }
    }
    if (climaxEndEvIdx > 0 && cadencePrepBar > climaxBar) {
      const prepEv = measures[cadencePrepBar]?.events[0];
      if (prepEv && !prepEv.isRest && !prepEv.dynamic) {
        prepEv.expressionText = 'cresc.';
      }
    }
    const finalEv = measures[finalBar]?.events[0];
    if (finalEv && !finalEv.isRest) {
      finalEv.dynamic = 'f';
    }
  }
}

/* ============================================================================
 * 6. Skill Composer #1: SHIFTING (Kreutzer #8, #11, #12, #27)
 * ========================================================================== */

function composeShiftingEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
} {
  const { progression, barCount, capacity } = ctx;
  const archetypeId = ctx.plan.archetypeId;

  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  // Build position arc across bars honoring level & maxAllowedPos
  const allowedPos = ctx.levelRange.allowedPositions.filter(
    (p) => p >= 1 && p <= ctx.maxAllowedPos,
  );
  const topPos = allowedPos.length > 0 ? allowedPos[allowedPos.length - 1] : 1;
  const midPos =
    allowedPos.includes(3)
      ? 3
      : allowedPos.length > 1
        ? allowedPos[Math.floor(allowedPos.length / 2)]
        : 1;

  // Fiorillo/Gaviniès singing rhythmic variety (4+ distinct bar rhythms across phrases)
  const makeBarDurations = (barIdx: number): Array<{ duration: BaseDuration; dotted?: boolean }> => {
    const isHalfCadence = barIdx === Math.floor(barCount / 2) - 1;
    if (capacity === 16) {
      if (isHalfCadence) {
        return [{ duration: 'q' }, { duration: '8' }, { duration: '8' }, { duration: 'h' }];
      }
      const mod = barIdx % 4;
      if (mod === 0) return [{ duration: 'q', dotted: true }, { duration: '8' }, { duration: 'q' }, { duration: 'q' }];
      if (mod === 1) return [{ duration: 'q' }, { duration: '8' }, { duration: '8' }, { duration: 'q' }, { duration: 'q' }];
      if (mod === 2) return [{ duration: 'h' }, { duration: 'q' }, { duration: '8' }, { duration: '8' }];
      return [{ duration: 'q' }, { duration: 'q', dotted: true }, { duration: '8' }, { duration: 'q' }];
    }
    if (capacity === 12) {
      if (ctx.plan.timeSignature.beats === 6) {
        const mod = barIdx % 4;
        if (mod === 0) return [{ duration: 'q', dotted: true }, { duration: '8' }, { duration: '8' }, { duration: '8' }];
        if (mod === 1) return [{ duration: '8' }, { duration: '8' }, { duration: '8' }, { duration: 'q' }, { duration: '8' }];
        if (mod === 2) return [{ duration: 'q' }, { duration: '8' }, { duration: 'q', dotted: true }];
        return [{ duration: 'q', dotted: true }, { duration: 'q' }, { duration: '8' }];
      }
      const mod = barIdx % 4;
      if (mod === 0) return [{ duration: 'q', dotted: true }, { duration: '8' }, { duration: 'q' }];
      if (mod === 1) return [{ duration: 'q' }, { duration: '8' }, { duration: '8' }, { duration: 'q' }];
      if (mod === 2) return [{ duration: 'h' }, { duration: '8' }, { duration: '8' }];
      return [{ duration: 'q' }, { duration: 'q', dotted: true }, { duration: '8' }];
    }
    // 2/4
    return barIdx % 2 === 0
      ? [{ duration: 'q' }, { duration: '8' }, { duration: '8' }]
      : [{ duration: '8' }, { duration: '8' }, { duration: 'q' }];
  };

  // Pick primary singing string for Fiorillo/Gaviniès cantabile cohesion
  const homeString: ViolinString =
    archetypeId === 'shift_new_finger' && ctx.lvlInt >= 5
      ? 'G'
      : ctx.rng() < 0.55
        ? 'A'
        : 'D';
  const upperString: ViolinString =
    homeString === 'G' ? 'D' : homeString === 'A' ? 'E' : 'A';

  const tracker: ShiftTracker = {
    currentPos: 1,
    prevTicks: 4,
    prevWasOpen: false,
    shiftsInBar: 0,
  };

  let lastMidi = nearestMidiInPool(
    OPEN_MIDI_BY_STRING[homeString] + 4,
    buildChordMidiPool(ctx.keySig, progression[0], 57, 81),
  );
  let prevPrevMidi = -1;
  let lastFinger: FingerNumber = 2;
  let melodicDir: 1 | -1 = 1;

  for (let b = 0; b < barCount - 1; b++) {
    tracker.shiftsInBar = 0;
    const chord = progression[b];
    const durs = makeBarDurations(b);
    const charPc = getChordCharacteristicPc(ctx.keySig, chord);
    const contourTarget = getPhraseContourTarget(
      b,
      barCount,
      Math.max(58, ctx.effectiveMinMidi + 3),
      Math.min(ctx.effectiveMaxMidi - 1, OPEN_MIDI_BY_STRING[upperString] + getPositionBounds(topPos).normalF4),
    );

    const chordPool = buildChordMidiPool(ctx.keySig, chord, 57, ctx.effectiveMaxMidi);
    const scalePool = buildScaleMidiPool(ctx.keySig, chord, 57, ctx.effectiveMaxMidi, b < barCount * 0.72);

    // Expressive 2-bar phrase position wave so shifting etudes actively shift across positions!
    const progress = b / Math.max(1, barCount - 1);
    let desiredPos = 1;
    if (ctx.lvlInt >= 2 && topPos > 1) {
      if (progress >= 0.55 && progress <= 0.80) {
        desiredPos = b % 2 === 0 ? topPos : midPos;
      } else if (progress >= 0.15 && progress < 0.90) {
        desiredPos = b % 3 === 1 || b % 3 === 2 ? midPos : 1;
      } else {
        desiredPos = 1;
      }
    }

    // Set bar-level melodic momentum toward contourTarget (never flipping note-by-note!)
    melodicDir = contourTarget >= lastMidi ? 1 : -1;

    // Stepwise position stepping so shiftSt never exceeds maxShiftSemitones
    const stepPosToward = (cur: number, dest: number): number => {
      if (cur === dest) return cur;
      const curF1 = getPositionBounds(cur).canonicalF1;
      const maxStep =
        ctx.lvlInt === 2 && tracker.prevWasOpen
          ? Math.max(ctx.levelRange.maxShiftSemitones, 5)
          : ctx.levelRange.maxShiftSemitones;
      if (maxStep === 0) return 1;
      const cands = allowedPos.filter((p) => {
        const diff = Math.abs(getPositionBounds(p).canonicalF1 - curF1);
        const movingToward = dest > cur ? p > cur && p <= dest : p < cur && p >= dest;
        return movingToward && diff <= maxStep;
      });
      if (cands.length === 0) return cur;
      return dest > cur ? cands[cands.length - 1] : cands[0];
    };

    const events: VoiceEvent[] = [];
    const shiftBeatIdx = Math.min(durs.length >= 4 ? 2 : 1, durs.length - 1);
    let placedCharTone = charPc === null;

    for (let e = 0; e < durs.length; e++) {
      const durSpec = durs[e];
      const ticks = durationToTicks(durSpec.duration, durSpec.dotted);

      let targetMidi: number;
      if (e === 0) {
        // Strong beat: enforce characteristic tendency tone on secondary dominants / chromatic chords
        const charCands =
          charPc !== null ? chordPool.filter((m) => ((m % 12) + 12) % 12 === charPc) : [];
        if (charCands.length > 0) {
          targetMidi = nearestMidiInPool((lastMidi + contourTarget) / 2, charCands);
          placedCharTone = true;
        } else {
          targetMidi = nearestMidiInPool((lastMidi + contourTarget) / 2, chordPool, lastMidi);
        }
      } else if (b === barCount - 2 && e === durs.length - 1) {
        // Penultimate note: leading tone preparing tonic cadence
        const key = getKeySpec(ctx.keySig);
        const ltPc = (key.tonicPc + 11) % 12;
        const ltCands = scalePool.filter((m) => ((m % 12) + 12) % 12 === ltPc);
        targetMidi = ltCands.length > 0 ? nearestMidiInPool(lastMidi, ltCands) : nearestMidiInPool(lastMidi, chordPool);
      } else if (!placedCharTone && e === 1 && charPc !== null) {
        const charCands = scalePool.filter((m) => ((m % 12) + 12) % 12 === charPc);
        targetMidi =
          charCands.length > 0
            ? nearestMidiInPool(lastMidi + melodicDir * 2, charCands)
            : nearestMidiInPool(lastMidi + melodicDir * 2, scalePool, lastMidi);
        placedCharTone = true;
      } else if (e === shiftBeatIdx && desiredPos !== tracker.currentPos) {
        // Expressive melodic leap / shift arrival
        const nextPosCand = stepPosToward(tracker.currentPos, desiredPos);
        const shiftString: ViolinString =
          archetypeId === 'shift_string_cross'
            ? upperString
            : contourTarget >= OPEN_MIDI_BY_STRING.E + 2
              ? 'E'
              : homeString;
        const posAnchorMidi = OPEN_MIDI_BY_STRING[shiftString] + getPositionBounds(nextPosCand).canonicalF1;
        const leapBias = archetypeId === 'shift_leap' ? 5 : 3;
        targetMidi = nearestMidiInPool(posAnchorMidi + leapBias, chordPool, lastMidi);
      } else {
        // Singing Fiorillo trajectory: continue along melodicDir without A4-B4-A4-B4 ping-ponging!
        const curIdx = scalePool.indexOf(lastMidi);
        if (curIdx >= 0) {
          const stepSize = e === durs.length - 1 ? 2 : 1;
          let nextIdx = curIdx + melodicDir * stepSize;
          if (nextIdx < 0 || nextIdx >= scalePool.length) {
            melodicDir = (melodicDir === 1 ? -1 : 1) as 1 | -1;
            nextIdx = clamp(curIdx + melodicDir, 0, scalePool.length - 1);
          }
          let cand = scalePool[nextIdx];
          // Anti-ping-pong guard: never bounce directly back to prevPrevMidi!
          if (cand === prevPrevMidi && scalePool.length > 2) {
            const altIdx = clamp(curIdx + melodicDir * (stepSize + 1), 0, scalePool.length - 1);
            if (scalePool[altIdx] !== lastMidi && scalePool[altIdx] !== prevPrevMidi) {
              cand = scalePool[altIdx];
            }
          }
          targetMidi = cand;
        } else {
          const stepGoal = lastMidi + melodicDir * 2;
          targetMidi = nearestMidiInPool(stepGoal, scalePool, lastMidi);
        }
      }

      // Decide if we shift here
      let usePos = tracker.currentPos;
      let shiftType: ShiftType | undefined;
      const preferStr: ViolinString | undefined =
        archetypeId === 'shift_same_finger' || archetypeId === 'shift_leap' || archetypeId === 'shift_new_finger'
          ? (targetMidi >= OPEN_MIDI_BY_STRING.E + 1 ? 'E' : homeString)
          : undefined;

      if (e === shiftBeatIdx && desiredPos !== tracker.currentPos) {
        const nextPosCand = stepPosToward(tracker.currentPos, desiredPos);
        if (nextPosCand !== tracker.currentPos && canShiftTo(tracker, nextPosCand, ctx)) {
          usePos = nextPosCand;
          if (archetypeId === 'shift_same_finger') shiftType = 'same_finger';
          else if (archetypeId === 'shift_new_finger') shiftType = 'new_finger';
          else if (archetypeId === 'shift_leap') shiftType = 'leap';
          else if (tracker.prevWasOpen) shiftType = 'open_bridge';
          else shiftType = 'old_finger';
        }
      }

      // Realize pitch in `usePos` (avoid accidental unintended position jumps)
      let realized = realizeSinglePitch(targetMidi, usePos, ctx, preferStr, usePos <= 1);
      if (realized.position !== tracker.currentPos && !canShiftTo(tracker, realized.position, ctx)) {
        const bounds = getPositionBounds(tracker.currentPos);
        const stayStr: ViolinString =
          targetMidi >= OPEN_MIDI_BY_STRING.E + bounds.minOffset
            ? 'E'
            : targetMidi >= OPEN_MIDI_BY_STRING.A + bounds.minOffset
              ? 'A'
              : 'D';
        const stayLow = OPEN_MIDI_BY_STRING[stayStr] + bounds.minOffset;
        const stayHigh = Math.min(
          ctx.effectiveMaxMidi,
          OPEN_MIDI_BY_STRING[stayStr] + bounds.normalF4,
        );
        const stayPool = scalePool.filter((m) => m >= stayLow && m <= stayHigh && m !== prevPrevMidi);
        const fallbackStayPool = scalePool.filter((m) => m >= stayLow && m <= stayHigh);
        const activePool = stayPool.length > 0 ? stayPool : fallbackStayPool;
        const safeMidi =
          activePool.length > 0
            ? nearestMidiInPool(targetMidi, activePool, lastMidi)
            : clamp(targetMidi, stayLow, stayHigh);
        realized = realizeSinglePitch(safeMidi, tracker.currentPos, ctx, stayStr, tracker.currentPos <= 1);
      }

      const didShift = realized.position !== tracker.currentPos;
      if (didShift) {
        if (!shiftType) shiftType = tracker.prevWasOpen ? 'open_bridge' : 'old_finger';
        if (realized.pitch.finger > 0 && lastFinger > 0) {
          realized.pitch.shiftFromFinger =
            shiftType === 'same_finger' ? realized.pitch.finger : lastFinger;
        }
        tracker.currentPos = realized.position;
        tracker.shiftsInBar++;
      }

      const ev: VoiceEvent = {
        index: e,
        pitches: [realized.pitch],
        duration: durSpec.duration,
        ...(durSpec.dotted ? { dotted: true } : {}),
        ...(b === 0 && e === 0 ? { position: realized.position, bowing: 'down' as BowDirection } : {}),
        ...(didShift
          ? {
              position: realized.position,
              shift: {
                toPosition: realized.position,
                type: shiftType!,
                guideVexKey: midiToVexKey(
                  Math.max(
                    MIN_VIOLIN_MIDI,
                    OPEN_MIDI_BY_STRING[realized.pitch.string] +
                      getPositionBounds(realized.position).canonicalF1,
                  ),
                  ctx.keySig,
                ),
              },
              ...(realized.position >= 3 && (realized.pitch.string === 'A' || realized.pitch.string === 'D' || realized.pitch.string === 'G')
                ? { stringDirective: `sul ${realized.pitch.string}` }
                : {}),
            }
          : {}),
      };

      events.push(ev);
      prevPrevMidi = lastMidi;
      lastMidi = realized.pitch.midi;
      if (realized.pitch.finger > 0) lastFinger = realized.pitch.finger;
      tracker.prevTicks = ticks;
      tracker.prevWasOpen = realized.pitch.finger === 0;
    }

    measures.push({ index: b, harmony: chord.roman, events });

    // Expressive cantabile slurs (2- or 3-note legato groups, never across non-adjacent strings)
    if (events.length >= 4) {
      tryAddSlur(slurs, measures, b, 0, b, 1, ctx);
      tryAddSlur(slurs, measures, b, 2, b, events.length - 1, ctx);
    } else if (events.length >= 2) {
      tryAddSlur(slurs, measures, b, 0, b, events.length - 1, ctx);
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastMidi, false, true));
  applyMusicalExpression(measures, hairpins, ctx, 'cantabile');

  return { measures, slurs, hairpins, character: 'cantabile' };
}

/* ============================================================================
 * 7. Skill Composer #2: ARPEGGIOS & BROKEN CHORDS (Kreutzer #8, #12, #13, #29)
 * ========================================================================== */

function composeArpeggiosEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
} {
  const { progression, barCount, capacity } = ctx;
  const archetypeId = ctx.plan.archetypeId;
  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  const isKreutzer12 = archetypeId === 'arp_kreutzer_12' && ctx.lvlInt >= 5;
  const isRecovery =
    ctx.plan.physicalState === 'left_hand_recovery' ||
    ctx.plan.physicalState === 'bow_arm_recovery';

  // Choose note subdivision per bar (8ths for warm-up/6-8/recovery, crisp 16ths for Kreutzer #12 L5+)
  const useSixteenths =
    isKreutzer12 && !isRecovery && (capacity === 16 || capacity === 8);
  const noteDur: BaseDuration = useSixteenths ? '16' : '8';
  const noteTicks = durationToTicks(noteDur);
  const notesPerBar = Math.max(4, Math.floor(capacity / noteTicks));

  // String range: 2 strings for L1-2 / arp_triad_2str, 3-4 strings for undulating waves
  const lowBound =
    archetypeId === 'arp_triad_2str' || ctx.lvlInt <= 2 ? 62 : 55;
  const highBound = Math.min(
    ctx.effectiveMaxMidi,
    archetypeId === 'arp_triad_2str' ? 81 : 76 + getPositionBounds(Math.min(ctx.maxAllowedPos, 5)).normalF4,
  );

  // Clean non-repeating wave index generator: guaranteed NEVER to repeat adjacent indices or stutter at clamped peaks!
  const makeNonStutterWave = (
    count: number,
    poolLen: number,
    barIdx: number,
    twoBarArch: boolean,
  ): number[] => {
    if (poolLen <= 1) return Array(count).fill(0);
    const maxI = poolLen - 1;
    const out: number[] = [];

    if (twoBarArch && count === 16) {
      // Sweeping Kreutzer #12 2-bar arch across 3-4 strings:
      // Even bar: launches from low G/D string climbing in broken waves up to upper-mid register
      // Odd bar: crests at the bar's apex and cascades gracefully back down!
      const isClimbBar = barIdx % 2 === 0;
      let cursor = isClimbBar ? 0 : Math.min(maxI, Math.max(2, Math.floor(maxI * 0.55)));
      let dir: 1 | -1 = isClimbBar ? 1 : 1;
      for (let i = 0; i < count; i++) {
        out.push(cursor);
        // Sculpted Kreutzer #12 contour: beat-level wave with clear directional drive
        if (isClimbBar) {
          // Climb 3, dip 1, climb 3, dip 1... reaching near top on beat 4
          const step = i % 4 === 3 ? -1 : 1;
          let next = cursor + step;
          if (next > maxI) next = Math.max(0, maxI - 1);
          if (next < 0) next = Math.min(maxI, 1);
          if (next === cursor) next = cursor > 0 ? cursor - 1 : Math.min(maxI, 1);
          cursor = next;
        } else {
          // Crest at maxI around beat 1–2, then cascade down across 3–4 strings
          if (i < 4) {
            let next = cursor + dir;
            if (next > maxI) {
              dir = -1;
              next = Math.max(0, maxI - 1);
            }
            if (next === cursor) next = Math.max(0, cursor - 1);
            cursor = next;
          } else {
            const step = i % 4 === 2 ? 1 : -1;
            let next = cursor + step;
            if (next < 0) next = Math.min(maxI, 1);
            if (next > maxI) next = Math.max(0, maxI - 1);
            if (next === cursor) next = cursor > 0 ? cursor - 1 : Math.min(maxI, 1);
            cursor = next;
          }
        }
      }
      return out;
    }

    // General smooth undulating arch (6/8, 3/4, 4/4, 2/4) that bounces cleanly off 0 and maxI
    const startLow = barIdx % 2 === 0 ? Math.max(0, maxI - Math.min(maxI, Math.ceil(count / 2))) : Math.min(maxI, 1);
    let cursor = startLow;
    let dir: 1 | -1 = barIdx % 2 === 0 ? 1 : -1;
    if (cursor === 0) dir = 1;
    if (cursor === maxI) dir = -1;

    for (let i = 0; i < count; i++) {
      out.push(cursor);
      // Reverse gently near midpoint for arch shape
      if (i === Math.floor(count / 2)) {
        dir = (dir === 1 ? -1 : 1) as 1 | -1;
      }
      let next = cursor + dir;
      if (next > maxI) {
        dir = -1;
        next = Math.max(0, maxI - 1);
      } else if (next < 0) {
        dir = 1;
        next = Math.min(maxI, 1);
      }
      cursor = next;
    }
    return out;
  };

  const tracker: ShiftTracker = {
    currentPos: 1,
    prevTicks: noteTicks,
    prevWasOpen: false,
    shiftsInBar: 0,
  };

  let lastMidi = 67;

  for (let b = 0; b < barCount - 1; b++) {
    tracker.shiftsInBar = 0;
    const chord = progression[b];
    const charPc = getChordCharacteristicPc(ctx.keySig, chord);
    const barPeakTarget = getPhraseContourTarget(b, barCount, Math.max(lowBound + 11, 74), highBound);

    // Build chord MIDI pool capped near barPeakTarget so top voice traces the melodic climax arc!
    let chordPool = buildChordMidiPool(ctx.keySig, chord, lowBound, barPeakTarget + 2);
    if (chordPool.length < 6) {
      chordPool = buildChordMidiPool(ctx.keySig, chord, 55, ctx.effectiveMaxMidi);
    }

    // Decide gentle position for climax bars on shifting arpeggios
    let targetPos = 1;
    if (
      (archetypeId === 'arp_harmonic_cycle' || isKreutzer12) &&
      ctx.lvlInt >= 5 &&
      !isRecovery &&
      b >= Math.floor(barCount * 0.5) &&
      b <= Math.floor(barCount * 0.78)
    ) {
      targetPos = Math.min(ctx.maxAllowedPos, 3);
    }

    // Kreutzer #12 phrase-boundary breath: on the midpoint odd bar, land on a resonant half-note apex!
    const isKreutzer12ApexBreath =
      isKreutzer12 &&
      useSixteenths &&
      capacity === 16 &&
      b === Math.floor(barCount / 2) - 1;

    const barEventDurs: BaseDuration[] = isKreutzer12ApexBreath
      ? ['16', '16', '16', '16', '16', '16', '16', '16', 'h']
      : Array.from({ length: notesPerBar }, () => noteDur);

    const indices = makeNonStutterWave(barEventDurs.length, chordPool.length, b, isKreutzer12);
    const events: VoiceEvent[] = [];
    let barPrevMidi = -1;
    let placedCharTone = charPc === null;

    for (let e = 0; e < barEventDurs.length; e++) {
      const evDur = barEventDurs[e];
      const evTicks = durationToTicks(evDur);
      let rawMidi = isKreutzer12ApexBreath && e === barEventDurs.length - 1
        ? chordPool[chordPool.length - 1]
        : chordPool[indices[e]];

      // Enforce characteristic tone within beats 1–2 on chromatic/secondary-dominant bars
      if (!placedCharTone && e === 1 && charPc !== null) {
        const charCands = chordPool.filter((m) => ((m % 12) + 12) % 12 === charPc && m !== barPrevMidi);
        if (charCands.length > 0) {
          rawMidi = nearestMidiInPool(rawMidi, charCands);
          placedCharTone = true;
        }
      } else if (charPc !== null && ((rawMidi % 12) + 12) % 12 === charPc) {
        placedCharTone = true;
      }

      // Prevent adjacent identical MIDI pitch in arpeggio wave
      if (rawMidi === barPrevMidi && chordPool.length > 1) {
        rawMidi = nearestMidiInPool(rawMidi + 3, chordPool, barPrevMidi);
      }

      const usePos = canShiftTo(tracker, targetPos, ctx) ? targetPos : tracker.currentPos;
      let realized = realizeSinglePitch(rawMidi, usePos, ctx, undefined, true);
      if (realized.position !== tracker.currentPos && !canShiftTo(tracker, realized.position, ctx)) {
        realized = realizeSinglePitch(rawMidi, tracker.currentPos, ctx, undefined, true);
        if (realized.position !== tracker.currentPos) {
          const safe = foldIntoRange(rawMidi, 55, 81);
          realized = realizeSinglePitch(safe, tracker.currentPos, ctx, undefined, true);
        }
      }

      const didShift = realized.position !== tracker.currentPos;
      if (didShift) {
        tracker.currentPos = realized.position;
        tracker.shiftsInBar++;
      }

      const ev: VoiceEvent = {
        index: e,
        pitches: [realized.pitch],
        duration: evDur,
        ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection, position: realized.position } : {}),
        ...(didShift
          ? {
              position: realized.position,
              shift: { toPosition: realized.position, type: tracker.prevWasOpen ? 'open_bridge' : 'old_finger' },
            }
          : {}),
        ...(isKreutzer12 && evDur === 'h'
          ? { articulation: 'tenuto' as ArticulationType }
          : isKreutzer12 && e % 4 === 0
            ? { articulation: 'accent' as ArticulationType }
            : {}),
      };
      events.push(ev);
      barPrevMidi = realized.pitch.midi;
      lastMidi = realized.pitch.midi;
      tracker.prevTicks = evTicks;
      tracker.prevWasOpen = realized.pitch.finger === 0;
    }

    measures.push({ index: b, harmony: chord.roman, events });

    // Smooth string-crossing slurs matching Kreutzer #13/#29 waves
    if (!isKreutzer12) {
      const grp = capacity === 12 && ctx.plan.timeSignature.beats === 6 ? 3 : notesPerBar >= 8 ? 4 : 2;
      for (let start = 0; start + grp - 1 < events.length; start += grp) {
        if (!tryAddSlur(slurs, measures, b, start, b, start + grp - 1, ctx)) {
          for (let sub = start; sub + 1 <= start + grp - 1; sub += 2) {
            tryAddSlur(slurs, measures, b, sub, b, sub + 1, ctx);
          }
        }
      }
    } else if (ctx.lvlInt >= 6) {
      const grp = 4;
      for (let start = 0; start + grp - 1 < events.length; start += grp) {
        if (events[start + grp - 1]?.duration === '16') {
          tryAddSlur(slurs, measures, b, start, b, start + grp - 1, ctx);
        }
      }
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastMidi, false, isRecovery));
  applyMusicalExpression(measures, hairpins, ctx, isKreutzer12 ? 'brillante' : 'cantabile');

  return {
    measures,
    slurs,
    hairpins,
    character: isKreutzer12 ? 'brillante' : 'cantabile',
  };
}

/* ============================================================================
 * 8. Skill Composer #3: DOUBLE STOPS (Enrico Polo Book 1–2 & Kreutzer)
 * ========================================================================== */

function composeDoubleStopsEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
} {
  const { progression, barCount, capacity } = ctx;
  const archetypeId = ctx.lvlInt <= 2 ? 'polo_drone_melody' : ctx.plan.archetypeId;
  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];
  const key = getKeySpec(ctx.keySig);

  // Cantabile Italianate rhythm with 4 distinct bar signatures across phrases
  const makeDsDurations = (b: number): Array<{ duration: BaseDuration; dotted?: boolean }> => {
    const mod = b % 4;
    if (capacity === 16) {
      if (mod === 0) return [{ duration: 'h' }, { duration: 'q' }, { duration: 'q' }];
      if (mod === 1) return [{ duration: 'q' }, { duration: 'q' }, { duration: 'q' }, { duration: 'q' }];
      if (mod === 2) return [{ duration: 'q', dotted: true }, { duration: '8' }, { duration: 'h' }];
      return [{ duration: 'q' }, { duration: 'h' }, { duration: 'q' }];
    }
    if (capacity === 12) {
      if (ctx.plan.timeSignature.beats === 6) {
        if (mod === 0) return [{ duration: 'q', dotted: true }, { duration: 'q' }, { duration: '8' }];
        if (mod === 1) return [{ duration: 'q' }, { duration: '8' }, { duration: 'q', dotted: true }];
        if (mod === 2) return [{ duration: 'q', dotted: true }, { duration: 'q', dotted: true }];
        return [{ duration: 'q' }, { duration: '8' }, { duration: 'q' }, { duration: '8' }];
      }
      if (mod === 0) return [{ duration: 'h' }, { duration: 'q' }];
      if (mod === 1) return [{ duration: 'q' }, { duration: 'q' }, { duration: 'q' }];
      if (mod === 2) return [{ duration: 'q', dotted: true }, { duration: '8' }, { duration: 'q' }];
      return [{ duration: 'q' }, { duration: 'h' }];
    }
    // 2/4
    return b % 2 === 0
      ? [{ duration: 'q' }, { duration: 'q' }]
      : [{ duration: 'q', dotted: true }, { duration: '8' }];
  };

  const isPureOctaveArchetype =
    archetypeId === 'ds_octaves_1_4' || (archetypeId === 'ds_fingered_octaves' && ctx.lvlInt >= 9);

  // Desired target interval set per archetype
  const getTargetIntervals = (): number[] => {
    if (archetypeId === 'polo_cantabile_thirds') return [3, 4, 5, 7, 8, 9];
    if (archetypeId === 'polo_cantabile_sixths') return [8, 9, 7, 5, 4, 3];
    if (archetypeId === 'ds_octaves_1_4') return [12];
    if (archetypeId === 'ds_fingered_octaves' && ctx.lvlInt >= 9) return [12];
    if (archetypeId === 'ds_tenths' && ctx.lvlInt >= 8) return [15, 16, 12, 9, 8];
    if (archetypeId === 'ds_unisons' && ctx.lvlInt >= 5) return [0, 3, 4, 8, 9];
    return [3, 4, 5, 7, 8, 9, 12];
  };

  const primaryIntervals: ReadonlySet<number> =
    archetypeId === 'polo_cantabile_thirds'
      ? new Set([3, 4])
      : archetypeId === 'polo_cantabile_sixths'
        ? new Set([8, 9])
        : archetypeId === 'ds_tenths'
          ? new Set([15, 16])
          : archetypeId === 'ds_unisons'
            ? new Set([0])
            : new Set([3, 4, 8, 9]);

  const targetIntervals = getTargetIntervals();
  const requireOpen = ctx.lvlInt <= 2 || archetypeId === 'polo_drone_melody';
  const highRangeMax =
    archetypeId === 'ds_tenths' || archetypeId === 'ds_fingered_octaves'
      ? Math.min(ctx.effectiveMaxMidi, 92)
      : Math.min(ctx.effectiveMaxMidi, 76 + getPositionBounds(Math.min(ctx.maxAllowedPos, 4)).normalF4);

  let prevHighMidi = 74;
  let prevDs: PrevDsState | undefined;
  let fingeredOctToggle = false;
  let consecutiveParallel = 0;

  for (let b = 0; b < barCount - 1; b++) {
    const chord = progression[b];
    const durs = makeDsDurations(b);
    const charPc = getChordCharacteristicPc(ctx.keySig, chord);
    const barTarget = getPhraseContourTarget(b, barCount, 67, highRangeMax);

    const chordPool = buildChordMidiPool(ctx.keySig, chord, 55, highRangeMax);
    const chordSet = new Set(chordPool.map((m) => ((m % 12) + 12) % 12));
    const scalePool = buildScaleMidiPool(ctx.keySig, chord, 55, highRangeMax, b < barCount * 0.72);
    const scaleSet = new Set(scalePool.map((m) => ((m % 12) + 12) % 12));

    const events: VoiceEvent[] = [];
    let placedCharTone = charPc === null;
    // Track prepared 4-3 / 7-6 suspension from chord.suspensionOffset to resolve downward on beat 2!
    let pendingSuspension: { voice: 'high' | 'low'; heldMidi: number } | null = null;

    for (let e = 0; e < durs.length; e++) {
      const durSpec = durs[e];
      const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
      const durSec = ticksToSec(ticks, ctx.tempoBpm);

      // Shape upper singing melody voice
      const goal =
        e === 0
          ? nearestMidiInPool((prevHighMidi + barTarget) / 2, chordPool)
          : nearestMidiInPool(prevHighMidi + (barTarget >= prevHighMidi ? 2 : -2), scalePool, prevHighMidi);

      const isSameAsPrev = (lo: number, hi: number): boolean =>
        prevDs !== undefined && prevDs.low.midi === lo && prevDs.high.midi === hi;

      let chosen: [PitchSpec, PitchSpec] | null = null;

      // Special handling for Polo open-string drone + melody (L1-L2 or polo_drone_melody)
      if (requireOpen) {
        const openDrones: Array<{ str: ViolinString; midi: number; adj: ViolinString; isLow: boolean }> = [
          { str: 'D', midi: 62, adj: 'A', isLow: true },
          { str: 'A', midi: 69, adj: 'E', isLow: true },
          { str: 'A', midi: 69, adj: 'D', isLow: false },
          { str: 'E', midi: 76, adj: 'A', isLow: false },
          { str: 'G', midi: 55, adj: 'D', isLow: true },
        ];
        const sortedDrones = [...openDrones].sort((a, bDrone) => {
          const aInChord = chordPool.some((m) => m % 12 === a.midi % 12) ? 0 : 2;
          const bInChord = chordPool.some((m) => m % 12 === bDrone.midi % 12) ? 0 : 2;
          const aDist = Math.abs((a.isLow ? a.midi + 7 : a.midi) - goal);
          const bDist = Math.abs((bDrone.isLow ? bDrone.midi + 7 : bDrone.midi) - goal);
          return aInChord + aDist * 0.1 - (bInChord + bDist * 0.1);
        });

        for (const allowRepeat of [false, true]) {
          for (const drone of sortedDrones) {
            const melodyPool = (e === 0 ? chordPool : scalePool).filter((m) => {
              const iv = drone.isLow ? m - drone.midi : drone.midi - m;
              return targetIntervals.includes(iv);
            });
            if (melodyPool.length === 0) continue;
            const orderedMel = [...melodyPool].sort((a, c) => {
              const aChar = !placedCharTone && charPc !== null && ((a % 12) + 12) % 12 === charPc ? -20 : 0;
              const cChar = !placedCharTone && charPc !== null && ((c % 12) + 12) % 12 === charPc ? -20 : 0;
              return aChar + Math.abs(a - goal) - (cChar + Math.abs(c - goal));
            });
            for (const melMidi of orderedMel) {
              const lo = drone.isLow ? drone.midi : melMidi;
              const hi = drone.isLow ? melMidi : drone.midi;
              if (!allowRepeat && isSameAsPrev(lo, hi)) continue;
              const ds = findMusicalDoubleStop(lo, hi, ctx, {
                targetPos: 1,
                preferPair: drone.isLow ? [drone.str, drone.adj] : [drone.adj, drone.str],
                requireOpen: true,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break;
              }
            }
            if (chosen) break;
          }
          if (chosen) break;
        }
      } else {
        // Stopped Polo/Kreutzer double stops with genuine 4-3 / 7-6 suspensions & contrary/oblique scoring!
        const preferPos =
          archetypeId === 'ds_tenths'
            ? clamp(Math.min(ctx.maxAllowedPos, 4), 3, ctx.maxAllowedPos)
            : isPureOctaveArchetype
              ? clamp(Math.round((goal - 69) / 2.2), 1, ctx.maxAllowedPos)
              : clamp(Math.round((goal - 72) / 3) + 1, 1, Math.min(ctx.maxAllowedPos, 5));

        const preferFingers: readonly [FingerNumber, FingerNumber] | undefined =
          archetypeId === 'ds_octaves_1_4'
            ? [1, 4]
            : archetypeId === 'ds_fingered_octaves' && ctx.lvlInt >= 9
              ? fingeredOctToggle
                ? [2, 4]
                : [1, 3]
              : archetypeId === 'ds_tenths'
                ? [1, 4]
                : undefined;

        // 1. Prepared 4-3 or 7-6 Suspension on Beat 1 using `chord.suspensionOffset`!
        if (
          e === 0 &&
          !isPureOctaveArchetype &&
          prevDs !== undefined &&
          chord.suspensionOffset !== undefined &&
          durs.length >= 2 &&
          ctx.lvlInt >= 3
        ) {
          const suspPc = (key.tonicPc + chord.suspensionOffset + 12) % 12;
          const suspIntervals = ctx.lvlInt >= 5 ? [5, 10, 11] : [5]; // 4-3 (5 st) and 7-6 (10/11 st)
          // Prefer holding the upper voice obliquely if it matches suspPc (or lies in scalePool)
          const holdHigh = ((prevDs.high.midi % 12) + 12) % 12 === suspPc;
          const holdLow = !holdHigh && ((prevDs.low.midi % 12) + 12) % 12 === suspPc;
          if (holdHigh || holdLow) {
            for (const sIv of suspIntervals) {
              if (!ctx.levelRange.allowedDoubleStopIntervals.includes(sIv)) continue;
              const loCand = holdHigh ? prevDs.high.midi - sIv : prevDs.low.midi;
              const hiCand = holdHigh ? prevDs.high.midi : prevDs.low.midi + sIv;
              if (loCand < MIN_VIOLIN_MIDI || hiCand > highRangeMax) continue;
              const movingMidi = holdHigh ? loCand : hiCand;
              if (!chordSet.has(((movingMidi % 12) + 12) % 12)) continue;
              if (isSameAsPrev(loCand, hiCand)) continue;
              const ds = findMusicalDoubleStop(loCand, hiCand, ctx, {
                targetPos: preferPos,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                pendingSuspension = {
                  voice: holdHigh ? 'high' : 'low',
                  heldMidi: holdHigh ? hiCand : loCand,
                };
                break;
              }
            }
          }
        }

        // 2. Smooth downward step resolution on Beat 2 when a suspension was prepared on Beat 1!
        if (!chosen && e === 1 && pendingSuspension !== null) {
          const resStepCandidates = [1, 2]; // Resolve down by half-step or whole-step into chord tone
          for (const stepDown of resStepCandidates) {
            const resolvedMidi = pendingSuspension.heldMidi - stepDown;
            if (!chordSet.has(((resolvedMidi % 12) + 12) % 12)) continue;
            for (const iv of [3, 4, 8, 9, 7]) {
              const loCand = pendingSuspension.voice === 'high' ? resolvedMidi - iv : resolvedMidi;
              const hiCand = pendingSuspension.voice === 'high' ? resolvedMidi : resolvedMidi + iv;
              if (loCand < MIN_VIOLIN_MIDI || hiCand > highRangeMax) continue;
              const otherMidi = pendingSuspension.voice === 'high' ? loCand : hiCand;
              if (!scaleSet.has(((otherMidi % 12) + 12) % 12)) continue;
              const ds = findMusicalDoubleStop(loCand, hiCand, ctx, {
                targetPos: preferPos,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break;
              }
            }
            if (chosen) break;
          }
          pendingSuspension = null;
        }

        // 3. Musical voice-leading candidate scorer: rewards contrary/oblique motion & characteristic tones!
        if (!chosen) {
          const melCandidates = Array.from(
            new Set([goal, ...scalePool.filter((m) => Math.abs(m - goal) <= 7)]),
          ).sort((a, c) => Math.abs(a - goal) - Math.abs(c - goal));

          let bestDs: [PitchSpec, PitchSpec] | null = null;
          let bestScore = Infinity;
          const needCharNow = !placedCharTone && charPc !== null && e <= 1;

          for (const allowRepeat of [false, true]) {
            for (const hiMidi of melCandidates) {
              for (const iv of targetIntervals) {
                const loMidi = hiMidi - iv;
                if (loMidi < MIN_VIOLIN_MIDI) continue;
                if (!allowRepeat && isSameAsPrev(loMidi, hiMidi)) continue;
                if (iv !== 12 && iv !== 0 && !scaleSet.has(((loMidi % 12) + 12) % 12)) continue;

                const ds = findMusicalDoubleStop(loMidi, hiMidi, ctx, {
                  targetPos: preferPos,
                  preferFingers,
                  prevDs,
                });
                if (!ds) continue;

                let score = Math.abs(hiMidi - goal) * 0.45;
                const loPc = ((loMidi % 12) + 12) % 12;
                const hiPc = ((hiMidi % 12) + 12) % 12;

                // Enforce characteristic tendency tone on beats 1–2 (e.g. F# on V6/5/ii in F major!)
                if (needCharNow && (loPc === charPc || hiPc === charPc)) {
                  score -= 12.0;
                }
                // Chord-tone harmonic clarity on strong beats
                const loInChord = chordSet.has(loPc);
                const hiInChord = chordSet.has(hiPc);
                if (e === 0) {
                  if (loInChord && hiInChord) score -= 3.5;
                  else if (loInChord || hiInChord) score -= 1.2;
                  else score += 4.0;
                } else if (loInChord && hiInChord) {
                  score -= 1.2;
                }

                // Archetype interval affinity
                if (primaryIntervals.has(iv)) {
                  score -= 1.6;
                }

                // Voice-leading motion scoring (strongly reward contrary & oblique motion!)
                if (prevDs && !isPureOctaveArchetype) {
                  const dLo = loMidi - prevDs.low.midi;
                  const dHi = hiMidi - prevDs.high.midi;
                  if (dLo * dHi < 0) {
                    // Genuine contrary motion!
                    score -= 6.5;
                  } else if ((dLo === 0 && dHi !== 0) || (dHi === 0 && dLo !== 0)) {
                    // Genuine oblique motion!
                    score -= 4.2;
                  } else if (dLo * dHi > 0) {
                    // Parallel / similar motion — penalize consecutive lockstep!
                    score += 2.6 + consecutiveParallel * 2.4;
                  }
                  // Smooth voice-leading proximity
                  score += Math.abs(dLo) * 0.35 + Math.abs(dHi) * 0.3;
                }

                if (score < bestScore) {
                  bestScore = score;
                  bestDs = ds;
                }
              }
            }
            if (bestDs) break;
          }

          if (bestDs) {
            chosen = bestDs;
            if (archetypeId === 'ds_fingered_octaves') {
              fingeredOctToggle = !fingeredOctToggle;
            }
          }
        }
      }

      // Guaranteed diatonic consonant fallback
      if (!chosen) {
        const fallbackGoals = [goal, ...scalePool.filter((m) => Math.abs(m - goal) <= 7)].sort(
          (a, c) => Math.abs(a - goal) - Math.abs(c - goal),
        );
        fbOuter: for (const requireDiatonic of [true, false]) {
          for (const hiCand of fallbackGoals) {
            for (const iv of [9, 8, 4, 3, 7, 5, 12]) {
              const loCand = hiCand - iv;
              if (loCand < MIN_VIOLIN_MIDI) continue;
              if (requireDiatonic && !scaleSet.has(((loCand % 12) + 12) % 12)) continue;
              if (requireDiatonic && isSameAsPrev(loCand, hiCand)) continue;
              const ds = findMusicalDoubleStop(loCand, hiCand, ctx, {
                targetPos: 1,
                requireOpen: ctx.lvlInt <= 2,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break fbOuter;
              }
            }
          }
        }
      }
      if (!chosen) {
        chosen = [
          { vexKey: midiToVexKey(62, ctx.keySig), midi: 62, string: 'D', finger: 0 },
          { vexKey: midiToVexKey(69, ctx.keySig), midi: 69, string: 'A', finger: 0 },
        ];
      }

      if (charPc !== null) {
        const cLo = ((chosen[0].midi % 12) + 12) % 12;
        const cHi = ((chosen[1].midi % 12) + 12) % 12;
        if (cLo === charPc || cHi === charPc) placedCharTone = true;
      }

      if (prevDs) {
        const dLo = chosen[0].midi - prevDs.low.midi;
        const dHi = chosen[1].midi - prevDs.high.midi;
        if (dLo * dHi > 0) consecutiveParallel++;
        else consecutiveParallel = 0;
      }

      const ev: VoiceEvent = {
        index: e,
        pitches: [chosen[0], chosen[1]],
        duration: durSpec.duration,
        ...(durSpec.dotted ? { dotted: true } : {}),
        ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
        ...(archetypeId === 'ds_octaves_1_4' && e === 0 && b > 0 && b % 2 === 0
          ? { articulation: 'tenuto' as ArticulationType }
          : {}),
      };
      events.push(ev);

      prevHighMidi = chosen[1].midi;
      prevDs = {
        low: chosen[0],
        high: chosen[1],
        durSec,
        slurred: e + 1 < durs.length && durs.length >= 2,
      };
    }

    measures.push({ index: b, harmony: chord.roman, events });

    // Singing Polo legato slurs (pair of dyads per bow)
    if (events.length >= 2) {
      tryAddSlur(slurs, measures, b, 0, b, 1, ctx);
      if (events.length >= 4) {
        tryAddSlur(slurs, measures, b, 2, b, 3, ctx);
      }
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, prevHighMidi, true, true, prevDs));
  const char = isPureOctaveArchetype ? 'risoluto' : 'cantabile';
  applyMusicalExpression(measures, hairpins, ctx, char);

  return { measures, slurs, hairpins, character: char };
}

/* ============================================================================
 * 9. Skill Composer #4: CROSSED-FINGER DOUBLE STOPS (Enrico Polo Op. 30 #12–30)
 * ========================================================================== */

function composeCrossedDoubleStopsEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
  crossingSummary: string;
} {
  const { progression, barCount, capacity } = ctx;
  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  // Select authentic Polo crossing archetype adapted cleanly to player level
  const requested = ctx.plan.archetypeId;
  const mode: 'open_anchor' | 'anchor_crossing' | 'thirds_interlock' | 'sixths_swap' | 'polo_two_voice' =
    ctx.lvlInt <= 2
      ? 'open_anchor'
      : ctx.lvlInt <= 4
        ? 'anchor_crossing'
        : requested === 'cds_thirds_interlock'
          ? 'thirds_interlock'
          : requested === 'cds_sixths_swap'
            ? 'sixths_swap'
            : requested === 'cds_polo_two_voice' && ctx.lvlInt >= 7
              ? 'polo_two_voice'
              : requested === 'cds_anchor_crossing'
                ? 'anchor_crossing'
                : 'sixths_swap';

  // Ensure every beat has >= minSwapDurationSec(lvlInt) so Polo crossings are 100% ergonomic
  const makeCrossDurations = (): Array<{ duration: BaseDuration; dotted?: boolean }> => {
    if (capacity === 16) {
      return [{ duration: 'q' }, { duration: 'q' }, { duration: 'q' }, { duration: 'q' }];
    }
    if (capacity === 12) {
      if (ctx.plan.timeSignature.beats === 6) {
        return [{ duration: 'q', dotted: true }, { duration: 'q', dotted: true }];
      }
      return [{ duration: 'q' }, { duration: 'q' }, { duration: 'q' }];
    }
    return [{ duration: 'q' }, { duration: 'q' }];
  };

  let prevDs: PrevDsState | undefined;
  let lastHighMidi = 74;
  let prevBarStartHi = -1;
  let lastAnchorMidi = -1;
  let crossingCount = 0;

  // Choose warm singing Polo string pair ('D'/'A' or 'A'/'E')
  const primaryPair: readonly [ViolinString, ViolinString] = ctx.rng() < 0.65 ? ['D', 'A'] : ['A', 'E'];
  const secondaryPair: readonly [ViolinString, ViolinString] =
    primaryPair[0] === 'D' ? ['A', 'E'] : ['D', 'A'];

  for (let b = 0; b < barCount - 1; b++) {
    const chord = progression[b];
    const durs = makeCrossDurations();
    const scalePool = buildScaleMidiPool(ctx.keySig, chord, 57, ctx.effectiveMaxMidi, b < barCount * 0.72);
    const scaleSet = new Set(scalePool.map((m) => ((m % 12) + 12) % 12));
    const chordPool = buildChordMidiPool(ctx.keySig, chord, 57, ctx.effectiveMaxMidi);
    const chordSet = new Set(chordPool.map((m) => ((m % 12) + 12) % 12));
    const barTarget = getPhraseContourTarget(b, barCount, 68, Math.min(ctx.effectiveMaxMidi - 1, 84));

    const barPair =
      b >= Math.floor(barCount * 0.45) && b <= Math.floor(barCount * 0.78)
        ? secondaryPair
        : primaryPair;

    const events: VoiceEvent[] = [];

    // -----------------------------------------------------------------------
    // Mode A: L1–L2 Polo Book 1 Open-String Oblique Anchor Crossing
    // -----------------------------------------------------------------------
    if (mode === 'open_anchor') {
      const holdLow = b % 2 === 0;
      const openStr = holdLow ? barPair[0] : barPair[1];
      const openMidi = OPEN_MIDI_BY_STRING[openStr];
      const moveStr = holdLow ? barPair[1] : barPair[0];
      const moveBase = OPEN_MIDI_BY_STRING[moveStr];
      const allowedMove = scalePool.filter((m) => {
        const x = m - moveBase;
        const iv = holdLow ? m - openMidi : openMidi - m;
        return x >= 1 && x <= 7 && ctx.levelRange.allowedDoubleStopIntervals.includes(iv);
      });
      const chordMove = allowedMove.filter((m) => chordSet.has(((m % 12) + 12) % 12));
      const beat1Note =
        chordMove.length > 0
          ? nearestMidiInPool(barTarget, chordMove, lastHighMidi)
          : nearestMidiInPool(barTarget, allowedMove, lastHighMidi);
      let stepIdx = Math.max(0, allowedMove.indexOf(beat1Note));

      for (let e = 0; e < durs.length; e++) {
        const durSpec = durs[e];
        const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
        const durSec = ticksToSec(ticks, ctx.tempoBpm);
        const movMidi =
          allowedMove.length > 0
            ? allowedMove[clamp(stepIdx, 0, allowedMove.length - 1)]
            : holdLow
              ? openMidi + 7
              : openMidi - 5;
        stepIdx = clamp(stepIdx + (b % 2 === 0 ? 1 : -1), 0, Math.max(0, allowedMove.length - 1));

        const lo = holdLow ? openMidi : movMidi;
        const hi = holdLow ? movMidi : openMidi;
        const ds =
          findMusicalDoubleStop(lo, hi, ctx, {
            targetPos: 1,
            preferPair: barPair,
            requireOpen: true,
            prevDs,
          }) ?? [
            { vexKey: midiToVexKey(OPEN_MIDI_BY_STRING[barPair[0]], ctx.keySig), midi: OPEN_MIDI_BY_STRING[barPair[0]], string: barPair[0], finger: 0 },
            { vexKey: midiToVexKey(OPEN_MIDI_BY_STRING[barPair[1]], ctx.keySig), midi: OPEN_MIDI_BY_STRING[barPair[1]], string: barPair[1], finger: 0 },
          ];

        const isPivot = e > 0;
        if (isPivot) {
          ds[holdLow ? 1 : 0].crossed = true;
          crossingCount++;
        }

        events.push({
          index: e,
          pitches: [ds[0], ds[1]],
          duration: durSpec.duration,
          ...(durSpec.dotted ? { dotted: true } : {}),
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
          isAnchorHeld: holdLow ? 'low' : 'high',
          ...(isPivot ? { crossingType: 'anchor_crossing' as CrossingType } : {}),
        });
        lastHighMidi = ds[1].midi;
        prevDs = { low: ds[0], high: ds[1], durSec, slurred: false };
      }
    }

    // -----------------------------------------------------------------------
    // Mode B: Polo Shared-Finger String-Swap 6ths (`(1,2) -> (2,3) -> (3,4)`)
    // -----------------------------------------------------------------------
    else if (mode === 'sixths_swap' || (mode === 'polo_two_voice' && b % 2 === 0)) {
      // Question-and-answer Polo phrasing: rising arch on even bars, lyrical answer on odd bars
      const ascending = b % 2 === 0;
      const sixthSeq: ReadonlyArray<readonly [FingerNumber, FingerNumber]> = ascending
        ? [
            [1, 2],
            [2, 3],
            [3, 4],
            [2, 3],
          ]
        : [
            [3, 4],
            [2, 3],
            [1, 2],
            [2, 3],
          ];

      const [sLow, sHigh] = barPair;
      const oLow = OPEN_MIDI_BY_STRING[sLow];
      const oHigh = OPEN_MIDI_BY_STRING[sHigh];
      const basePos = clamp(
        b >= Math.floor(barCount * 0.5) && b <= Math.floor(barCount * 0.78) ? 3 : 1,
        1,
        Math.min(ctx.maxAllowedPos, 4),
      );
      const baseF1 = getPositionBounds(basePos).canonicalF1;

      // Build diatonic 6ths along the chosen string pair starting near basePos
      const diatonicSixths: Array<{ lo: number; hi: number; inChord: boolean }> = [];
      for (let xLo = Math.max(1, baseF1 - 1); xLo <= Math.min(12, baseF1 + 7); xLo++) {
        const lo = oLow + xLo;
        if (!scaleSet.has(((lo % 12) + 12) % 12)) continue;
        for (const iv of [9, 8]) {
          const hi = lo + iv;
          if (hi <= ctx.effectiveMaxMidi && scaleSet.has(((hi % 12) + 12) % 12)) {
            if (hi - oHigh >= 1 && hi - oHigh <= getEffectiveMaxOffsetForString(sHigh, ctx.levelRange, ctx.maxAllowedPos)) {
              const inChord =
                chordSet.has(((lo % 12) + 12) % 12) || chordSet.has(((hi % 12) + 12) % 12);
              diatonicSixths.push({ lo, hi, inChord });
              break;
            }
          }
        }
      }

      // Start each bar on a chord-aligned 6th near barTarget so every bar expresses its harmony
      let baseIdx = 0;
      let bestStartScore = Infinity;
      for (let i = 0; i < diatonicSixths.length; i++) {
        const d = diatonicSixths[i];
        const roomPenalty = ascending
          ? i > diatonicSixths.length - 3
            ? 5
            : 0
          : i < 2
            ? 5
            : 0;
        const score =
          Math.abs(d.hi - barTarget) +
          (d.inChord ? 0 : 4) +
          (d.hi === prevBarStartHi ? 6 : 0) +
          roomPenalty;
        if (score < bestStartScore) {
          bestStartScore = score;
          baseIdx = i;
        }
      }

      let prevPairFingers: [FingerNumber, FingerNumber] | null = null;
      for (let e = 0; e < durs.length; e++) {
        const durSpec = durs[e];
        const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
        const durSec = ticksToSec(ticks, ctx.tempoBpm);
        const targetFingers = sixthSeq[e % sixthSeq.length];

        let chosen: [PitchSpec, PitchSpec] | null = null;
        const step = ascending ? e : -e;
        const idxOrder = [
          clamp(baseIdx + step, 0, Math.max(0, diatonicSixths.length - 1)),
          clamp(baseIdx + step + (ascending ? -1 : 1), 0, Math.max(0, diatonicSixths.length - 1)),
          clamp(baseIdx, 0, Math.max(0, diatonicSixths.length - 1)),
          0,
        ];

        for (const idx of idxOrder) {
          const cand = diatonicSixths[idx];
          if (!cand) continue;
          const ds = findMusicalDoubleStop(cand.lo, cand.hi, ctx, {
            targetPos: basePos,
            preferPair: barPair,
            preferFingers: targetFingers,
            preferSharedSwap: e > 0,
            prevDs,
          });
          if (ds) {
            chosen = ds;
            break;
          }
        }

        if (!chosen) {
          const mel = nearestMidiInPool(barTarget, chordPool);
          for (const requireDiatonic of [true, false]) {
            for (const iv of [9, 8, 4, 3, 5, 7]) {
              const loCand = mel - iv;
              if (loCand < MIN_VIOLIN_MIDI) continue;
              if (requireDiatonic && !scaleSet.has(((loCand % 12) + 12) % 12)) continue;
              if (requireDiatonic && prevDs && prevDs.low.midi === loCand && prevDs.high.midi === mel) continue;
              const ds = findMusicalDoubleStop(loCand, mel, ctx, {
                targetPos: basePos,
                preferPair: barPair,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break;
              }
            }
            if (chosen) break;
          }
        }

        if (!chosen) {
          chosen = [
            { vexKey: midiToVexKey(oLow, ctx.keySig), midi: oLow, string: sLow, finger: 0 },
            { vexKey: midiToVexKey(oHigh, ctx.keySig), midi: oHigh, string: sHigh, finger: 0 },
          ];
        }

        // Detect genuine shared-finger string swap!
        let isSwap = false;
        if (prevPairFingers && prevDs && prevDs.low.string === chosen[0].string) {
          const swapU2L = prevPairFingers[1] > 0 && prevPairFingers[1] === chosen[0].finger;
          const swapL2U = prevPairFingers[0] > 0 && prevPairFingers[0] === chosen[1].finger;
          if (swapU2L) {
            chosen[0].crossed = true;
            isSwap = true;
            crossingCount++;
          } else if (swapL2U) {
            chosen[1].crossed = true;
            isSwap = true;
            crossingCount++;
          }
        }

        events.push({
          index: e,
          pitches: [chosen[0], chosen[1]],
          duration: durSpec.duration,
          ...(durSpec.dotted ? { dotted: true } : {}),
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
          ...(isSwap ? { crossingType: 'shared_finger_swap' as CrossingType } : {}),
        });
        if (e === 0) prevBarStartHi = chosen[1].midi;
        prevPairFingers = [chosen[0].finger, chosen[1].finger];
        lastHighMidi = chosen[1].midi;
        prevDs = { low: chosen[0], high: chosen[1], durSec, slurred: false };
      }
    }

    // -----------------------------------------------------------------------
    // Mode C: Polo Interlocked 3rds (`(2,0) -> (3,1) -> (4,2) -> (3,1)`)
    // -----------------------------------------------------------------------
    else if (mode === 'thirds_interlock') {
      const [sLow, sHigh] = barPair;
      const oLow = OPEN_MIDI_BY_STRING[sLow];
      const oHigh = OPEN_MIDI_BY_STRING[sHigh];
      const basePos = clamp(
        b >= Math.floor(barCount * 0.5) && b <= Math.floor(barCount * 0.78) ? 3 : 1,
        1,
        Math.min(ctx.maxAllowedPos, 4),
      );

      // Build playable diatonic 3rds on barPair
      const diatonicThirds: Array<{ lo: number; hi: number; inChord: boolean }> = [];
      for (let xHi = 0; xHi <= 9; xHi++) {
        const hi = oHigh + xHi;
        if (hi > ctx.effectiveMaxMidi || !scaleSet.has(((hi % 12) + 12) % 12)) continue;
        for (const iv of [3, 4]) {
          const lo = hi - iv;
          if (lo >= oLow && lo - oLow <= getEffectiveMaxOffsetForString(sLow, ctx.levelRange, ctx.maxAllowedPos)) {
            if (scaleSet.has(((lo % 12) + 12) % 12)) {
              const inChord =
                chordSet.has(((lo % 12) + 12) % 12) || chordSet.has(((hi % 12) + 12) % 12);
              diatonicThirds.push({ lo, hi, inChord });
              break;
            }
          }
        }
      }

      const dir = b % 2 === 0 ? 1 : -1;
      let baseIdx = 0;
      let bestScore = Infinity;
      for (let i = 0; i < diatonicThirds.length; i++) {
        const d = diatonicThirds[i];
        const roomPenalty = dir > 0 ? (i > diatonicThirds.length - 3 ? 5 : 0) : (i < 2 ? 5 : 0);
        const score =
          Math.abs(d.hi - barTarget) +
          (d.inChord ? 0 : 4) +
          (d.hi === prevBarStartHi ? 6 : 0) +
          roomPenalty;
        if (score < bestScore) {
          bestScore = score;
          baseIdx = i;
        }
      }

      const fingerPattern: ReadonlyArray<readonly [FingerNumber, FingerNumber]> = [
        [3, 1],
        [4, 2],
        [3, 1],
        [2, 0],
      ];

      let prevFingers: [FingerNumber, FingerNumber] | null = null;
      for (let e = 0; e < durs.length; e++) {
        const durSpec = durs[e];
        const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
        const durSec = ticksToSec(ticks, ctx.tempoBpm);
        const prefF = fingerPattern[(e + b) % fingerPattern.length];

        let chosen: [PitchSpec, PitchSpec] | null = null;
        const startIdx = clamp(baseIdx + dir * e, 0, Math.max(0, diatonicThirds.length - 1));
        const tryOrder = [
          startIdx,
          clamp(startIdx + dir, 0, Math.max(0, diatonicThirds.length - 1)),
          clamp(startIdx - dir, 0, Math.max(0, diatonicThirds.length - 1)),
          0,
          Math.max(0, diatonicThirds.length - 1),
        ];

        for (const idx of tryOrder) {
          const cand = diatonicThirds[idx];
          if (!cand) continue;
          const ds = findMusicalDoubleStop(cand.lo, cand.hi, ctx, {
            targetPos: basePos,
            preferPair: barPair,
            preferFingers: prefF,
            prevDs,
          });
          if (ds) {
            chosen = ds;
            break;
          }
        }

        if (!chosen) {
          const mel = nearestMidiInPool(barTarget, chordPool);
          for (const requireDiatonic of [true, false]) {
            for (const iv of [3, 4, 8, 9, 5, 7]) {
              const loCand = mel - iv;
              if (loCand < MIN_VIOLIN_MIDI) continue;
              if (requireDiatonic && !scaleSet.has(((loCand % 12) + 12) % 12)) continue;
              if (requireDiatonic && prevDs && prevDs.low.midi === loCand && prevDs.high.midi === mel) continue;
              const ds = findMusicalDoubleStop(loCand, mel, ctx, {
                targetPos: basePos,
                preferPair: barPair,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break;
              }
            }
            if (chosen) break;
          }
        }
        if (!chosen) {
          chosen = [
            { vexKey: midiToVexKey(oLow, ctx.keySig), midi: oLow, string: sLow, finger: 0 },
            { vexKey: midiToVexKey(oHigh, ctx.keySig), midi: oHigh, string: sHigh, finger: 0 },
          ];
        }

        // Tag genuine scissor-interlocked 3rd transitions ((3,1) <-> (4,2))
        const isInterlock =
          prevFingers !== null &&
          chosen[0].finger > 0 &&
          chosen[1].finger > 0 &&
          chosen[0].finger > chosen[1].finger &&
          ((prevFingers[0] === 3 && prevFingers[1] === 1 && chosen[0].finger === 4 && chosen[1].finger === 2) ||
            (prevFingers[0] === 4 && prevFingers[1] === 2 && chosen[0].finger === 3 && chosen[1].finger === 1));

        if (isInterlock) {
          chosen[0].crossed = true;
          chosen[1].crossed = true;
          crossingCount++;
        }

        events.push({
          index: e,
          pitches: [chosen[0], chosen[1]],
          duration: durSpec.duration,
          ...(durSpec.dotted ? { dotted: true } : {}),
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
          ...(isInterlock ? { crossingType: 'interlock_3rds' as CrossingType } : {}),
        });
        if (e === 0) prevBarStartHi = chosen[1].midi;
        prevFingers = [chosen[0].finger, chosen[1].finger];
        lastHighMidi = chosen[1].midi;
        prevDs = { low: chosen[0], high: chosen[1], durSec, slurred: false };
      }
    }

    // -----------------------------------------------------------------------
    // Mode D: Polo Oblique Anchor-Finger Crossing (verified diatonic anchor + active crossing melody!)
    // -----------------------------------------------------------------------
    else {
      const candidatePairs: ReadonlyArray<readonly [ViolinString, ViolinString]> = [
        barPair,
        barPair[0] === 'D' ? ['A', 'E'] : ['D', 'A'],
        ['G', 'D'],
      ];

      interface AnchorPlan {
        pair: readonly [ViolinString, ViolinString];
        anchorMidi: number;
        anchorFinger: FingerNumber;
        validLower: number[];
        validUpper: number[];
        score: number;
      }

      // Honor maxAllowedPos in Mode D so L5+ anchor-crossing & polo_two_voice studies climb at climax bars!
      const modeDPos =
        ctx.lvlInt >= 5 &&
        ctx.maxAllowedPos >= 3 &&
        b >= Math.floor(barCount * 0.5) &&
        b <= Math.floor(barCount * 0.78)
          ? Math.min(ctx.maxAllowedPos, 3)
          : 1;
      const modeDF1 = getPositionBounds(modeDPos).canonicalF1;
      const charPc = getChordCharacteristicPc(ctx.keySig, chord);

      let bestAnchor: AnchorPlan | null = null;
      for (let pIdx = 0; pIdx < candidatePairs.length; pIdx++) {
        const pair = candidatePairs[pIdx];
        const oLo = OPEN_MIDI_BY_STRING[pair[0]];
        const oHi = OPEN_MIDI_BY_STRING[pair[1]];
        const scaleAnchors = scalePool.filter(
          (m) => m - oLo >= Math.max(2, modeDF1) && m - oLo <= Math.min(10, modeDF1 + 5),
        );

        for (const aMidi of scaleAnchors) {
          const xA = aMidi - oLo;
          const relA = xA - modeDF1;
          const aFinger: FingerNumber = relA <= 0 ? 1 : relA <= 2 ? 2 : 3;

          const validLower: number[] = [];
          const validUpper: number[] = [];
          for (const hi of scalePool) {
            const xHi = hi - oHi;
            if (xHi < Math.max(1, modeDF1 - 1) || xHi > Math.min(12, modeDF1 + 7)) continue;
            const iv = hi - aMidi;
            if (!ctx.levelRange.allowedDoubleStopIntervals.includes(iv)) continue;
            const ok = findMusicalDoubleStop(aMidi, hi, ctx, {
              targetPos: modeDPos,
              preferPair: pair,
              anchorLow: { midi: aMidi, string: pair[0], finger: aFinger },
            });
            if (!ok) continue;
            if (xHi < xA) validLower.push(hi);
            else if (xHi > xA) validUpper.push(hi);
          }

          const totalMoves = validLower.length + validUpper.length;
          if (totalMoves < 2) continue;
          const hasCrossing = validLower.length >= 1 && validUpper.length >= 1;
          const inChord = chordSet.has(((aMidi % 12) + 12) % 12);
          const hasCharTone =
            charPc !== null &&
            (((aMidi % 12) + 12) % 12 === charPc ||
              validLower.some((m) => ((m % 12) + 12) % 12 === charPc) ||
              validUpper.some((m) => ((m % 12) + 12) % 12 === charPc));
          const sameAsLast = aMidi === lastAnchorMidi;

          const score =
            (hasCrossing ? 0 : 12) +
            (totalMoves >= 3 ? 0 : 6) +
            (inChord ? 0 : 4) +
            (hasCharTone ? -6 : 0) +
            (sameAsLast ? 5 : 0) +
            pIdx * 2 +
            Math.abs(aMidi + 6 - barTarget) * 0.25;

          if (!bestAnchor || score < bestAnchor.score) {
            bestAnchor = {
              pair,
              anchorMidi: aMidi,
              anchorFinger: aFinger,
              validLower,
              validUpper,
              score,
            };
          }
        }
      }

      const activePair = bestAnchor?.pair ?? barPair;
      const [sLow, sHigh] = activePair;
      const oLow = OPEN_MIDI_BY_STRING[sLow];
      const oHigh = OPEN_MIDI_BY_STRING[sHigh];
      const anchorMidi = bestAnchor?.anchorMidi ?? nearestMidiInPool(oLow + 4, scalePool);
      const anchorFinger: FingerNumber = bestAnchor?.anchorFinger ?? 2;
      lastAnchorMidi = anchorMidi;

      const validLower = bestAnchor?.validLower ?? [];
      const validUpper = bestAnchor?.validUpper ?? [];
      const allValid = [...validLower, ...validUpper];

      // Build active melodic sequence weaving cleanly across lower & upper sides of the anchor!
      const melodyTargets: number[] = [];
      if (charPc !== null) {
        const charMove = allValid.find((m) => ((m % 12) + 12) % 12 === charPc);
        if (charMove !== undefined) melodyTargets.push(charMove);
      }
      if (b % 2 === 0) {
        if (validLower.length > 0) melodyTargets.push(validLower[validLower.length - 1]);
        if (validUpper.length > 0) melodyTargets.push(validUpper[0]);
        if (validUpper.length > 1) melodyTargets.push(validUpper[validUpper.length - 1]);
        if (validLower.length > 1) melodyTargets.push(validLower[0]);
        else if (validLower.length > 0) melodyTargets.push(validLower[0]);
      } else {
        if (validUpper.length > 0) melodyTargets.push(validUpper[validUpper.length - 1]);
        if (validLower.length > 0) melodyTargets.push(validLower[validLower.length - 1]);
        if (validUpper.length > 0) melodyTargets.push(validUpper[0]);
        if (validLower.length > 1) melodyTargets.push(validLower[0]);
      }

      let prevSign = 0;
      for (let e = 0; e < durs.length; e++) {
        const durSpec = durs[e];
        const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
        const durSec = ticksToSec(ticks, ctx.tempoBpm);

        // Try planned target first, then other verified valid targets avoiding exact repeat
        const primaryTarget = melodyTargets[e % Math.max(1, melodyTargets.length)];
        const tryTargets = [
          ...(primaryTarget !== undefined ? [primaryTarget] : []),
          ...allValid.filter((m) => m !== primaryTarget),
        ];

        let chosen: [PitchSpec, PitchSpec] | null = null;
        for (const allowRepeat of [false, true]) {
          for (const hiTarget of tryTargets) {
            if (!allowRepeat && prevDs && prevDs.low.midi === anchorMidi && prevDs.high.midi === hiTarget) {
              continue;
            }
            const ds = findMusicalDoubleStop(anchorMidi, hiTarget, ctx, {
              targetPos: modeDPos,
              preferPair: activePair,
              anchorLow: { midi: anchorMidi, string: sLow, finger: anchorFinger },
              prevDs,
            });
            if (ds) {
              chosen = ds;
              break;
            }
          }
          if (chosen) break;
        }

        // Diatonic-first fallback (never non-scale accidentals!)
        if (!chosen) {
          for (const requireDiatonic of [true, false]) {
            for (const iv of [8, 9, 5, 4, 3, 7]) {
              const hiCand = anchorMidi + iv;
              if (requireDiatonic && !scaleSet.has(((hiCand % 12) + 12) % 12)) continue;
              if (requireDiatonic && prevDs && prevDs.low.midi === anchorMidi && prevDs.high.midi === hiCand) {
                continue;
              }
              const ds = findMusicalDoubleStop(anchorMidi, hiCand, ctx, {
                targetPos: 1,
                preferPair: activePair,
                prevDs,
              });
              if (ds) {
                chosen = ds;
                break;
              }
            }
            if (chosen) break;
          }
        }
        if (!chosen) {
          chosen = [
            { vexKey: midiToVexKey(oLow, ctx.keySig), midi: oLow, string: sLow, finger: 0 },
            { vexKey: midiToVexKey(oHigh, ctx.keySig), midi: oHigh, string: sHigh, finger: 0 },
          ];
        }

        const curSign = Math.sign(chosen[1].finger - chosen[0].finger);
        const flippedSign = prevSign !== 0 && curSign !== 0 && curSign !== prevSign;
        if (flippedSign) {
          chosen[1].crossed = true;
          crossingCount++;
        }
        if (curSign !== 0) prevSign = curSign;

        events.push({
          index: e,
          pitches: [chosen[0], chosen[1]],
          duration: durSpec.duration,
          ...(durSpec.dotted ? { dotted: true } : {}),
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
          isAnchorHeld: 'low',
          ...(flippedSign ? { crossingType: 'anchor_crossing' as CrossingType } : {}),
        });
        lastHighMidi = chosen[1].midi;
        prevDs = { low: chosen[0], high: chosen[1], durSec, slurred: false };
      }
    }

    measures.push({ index: b, harmony: chord.roman, events });

    // Expressive Polo 2-note slurs (carefully avoiding slurring across double swaps)
    if (events.length >= 2) {
      tryAddSlur(slurs, measures, b, 0, b, 1, ctx);
      if (events.length >= 4) {
        tryAddSlur(slurs, measures, b, 2, b, 3, ctx);
      }
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastHighMidi, true, true, prevDs));
  applyMusicalExpression(measures, hairpins, ctx, 'cantabile');

  const crossingSummary =
    mode === 'sixths_swap'
      ? `Roll the shared finger smoothly across strings across ${crossingCount} 6th-swap crossings without lifting high.`
      : mode === 'thirds_interlock'
        ? `Prepare 1–3 cleanly beneath 2–4 across ${crossingCount} interlocked 3rd crossings for singing Polo legato.`
        : mode === 'polo_two_voice'
          ? `Balance both cantabile voices through ${crossingCount} crossed-finger pivots and expressive harmonic suspensions.`
          : `Keep the anchor voice poised while the adjacent voice crosses cleanly (${crossingCount} voice-crossing pivots).`;

  return { measures, slurs, hairpins, character: 'cantabile', crossingSummary };
}

/* ============================================================================
 * 10. Skill Composer #5: KREUTZER BOWING CIRCUIT (Kreutzer #2, #4–7, #13)
 * ========================================================================== */

function composeBowingEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
  bowingPattern?: BowingPatternSpec;
} {
  const { progression, barCount, capacity } = ctx;
  const archetypeId = ctx.plan.archetypeId;
  const isLhRecovery = ctx.plan.physicalState === 'left_hand_recovery';
  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  // Select Kreutzer #2 bowing permutation when applicable
  const bowingPattern =
    archetypeId === 'bow_kreutzer2_perms' || archetypeId === 'bow_hooked_staccato'
      ? selectKreutzer2Pattern(
          ctx.level,
          archetypeId === 'bow_hooked_staccato' ? 'k2_hooked_3_1' : ctx.plan.bowingPatternId,
          ctx.rng,
        )
      : undefined;

  // -------------------------------------------------------------------------
  // Special Archetype: Kreutzer #13 / Bach BWV 1006 / Fiorillo 3-Voice Bariolage
  // -------------------------------------------------------------------------
  if (archetypeId === 'bow_bariolage') {
    const pair = getBariolageOpenString(ctx.keySig);
    const key = getKeySpec(ctx.keySig);
    const noteDur: BaseDuration = ctx.lvlInt >= 4 && !isLhRecovery && capacity >= 12 ? '16' : '8';
    const noteTicks = durationToTicks(noteDur);
    const notesPerBar = Math.max(4, Math.floor(capacity / noteTicks));

    // 3 adjacent strings for true 3-voice compound melody (walking bass + inner pedal + singing soprano)
    const lowStr: ViolinString = pair.openString === 'E' ? 'D' : 'G';
    const midStr: ViolinString = pair.openString === 'E' ? 'A' : 'D';
    const hiStr: ViolinString = pair.openString === 'E' ? 'E' : 'A';
    const lowBase = OPEN_MIDI_BY_STRING[lowStr];
    const hiBase = OPEN_MIDI_BY_STRING[hiStr];
    const innerPedalMidi = OPEN_MIDI_BY_STRING[midStr];

    // Climax window (at least 2 bars even on 8-bar studies) for signature open-vs-4th bariolage shimmer!
    const climaxStart = Math.max(2, Math.floor((barCount - 1) * 0.55));
    const climaxEnd = Math.min(barCount - 2, Math.max(climaxStart + 1, Math.floor((barCount - 1) * 0.78)));

    let lastMidi = pair.openMidi;

    for (let b = 0; b < barCount - 1; b++) {
      const chord = progression[b];
      const charPc = getChordCharacteristicPc(ctx.keySig, chord);
      const inShimmerClimax = b >= climaxStart && b <= climaxEnd;

      const lowPool = buildChordMidiPool(ctx.keySig, chord, lowBase, lowBase + 9);
      const fullChordPool = buildChordMidiPool(ctx.keySig, chord, lowBase, Math.min(ctx.effectiveMaxMidi, hiBase + 7));
      const fullScalePool = buildScaleMidiPool(ctx.keySig, chord, lowBase, Math.min(ctx.effectiveMaxMidi, hiBase + 7), b < barCount * 0.72);

      // Walking bass pitch from chord.bassOffset on lowStr (or midStr if out of range)
      const bassPc = (key.tonicPc + chord.bassOffset + 12) % 12;
      const bassCands = fullScalePool.filter((m) => m >= lowBase && m <= lowBase + 9 && ((m % 12) + 12) % 12 === bassPc);
      const bassMain =
        bassCands.length > 0
          ? bassCands[0]
          : nearestMidiInPool(lowBase + 2, lowPool.length > 0 ? lowPool : fullScalePool);
      const bassAlt = nearestMidiInPool(bassMain + (b % 2 === 0 ? 2 : -2), fullScalePool.filter((m) => m >= lowBase && m <= lowBase + 10), bassMain);

      // Singing soprano arc across upper register
      const barPeak = getPhraseContourTarget(b, barCount, hiBase - 2, Math.min(ctx.effectiveMaxMidi, hiBase + 7));
      const hiChordPool = fullChordPool.filter((m) => m >= midStr.charCodeAt(0) ? m >= innerPedalMidi + 2 : true);
      const sop1 = nearestMidiInPool(barPeak, hiChordPool.length > 0 ? hiChordPool : fullChordPool);
      const sop2 = nearestMidiInPool(sop1 + (b % 2 === 0 ? 2 : -2), fullScalePool.filter((m) => m >= innerPedalMidi + 2), sop1);
      const sop3 = nearestMidiInPool(sop2 + (b % 2 === 0 ? -2 : 2), fullScalePool.filter((m) => m >= innerPedalMidi + 1), sop2);
      const sop4 = nearestMidiInPool(sop3 + (b % 2 === 0 ? 1 : -1), fullScalePool.filter((m) => m >= innerPedalMidi + 1), sop3);

      // Characteristic tone (e.g. raised leading tone on V/V, V/ii, V7 in minor) for beats 1–2
      const charCands =
        charPc !== null
          ? fullScalePool.filter((m) => ((m % 12) + 12) % 12 === charPc && m >= innerPedalMidi - 2 && m <= hiBase + 5)
          : [];
      const charMidi = charCands.length > 0 ? nearestMidiInPool(barPeak - 2, charCands) : null;

      // Stopped-string melody pool for climax shimmer bars
      const stoppedBase = OPEN_MIDI_BY_STRING[pair.stoppedString];
      const stoppedMax = stoppedBase + 7;
      const stoppedChordPool = buildChordMidiPool(ctx.keySig, chord, stoppedBase + 1, stoppedMax);
      const stoppedScalePool = buildScaleMidiPool(ctx.keySig, chord, stoppedBase + 1, stoppedMax, true);
      const shim1 = nearestMidiInPool(stoppedBase + 4, stoppedChordPool.length > 0 ? stoppedChordPool : stoppedScalePool);
      const shim2 = nearestMidiInPool(shim1 + 2, stoppedScalePool, shim1);
      const shim3 = nearestMidiInPool(shim1 - 2, stoppedScalePool, shim2);
      const shim4 = nearestMidiInPool(shim3 + 1, stoppedScalePool, shim3);

      const events: VoiceEvent[] = [];
      for (let e = 0; e < notesPerBar; e++) {
        let pitch: PitchSpec;
        const beat = Math.floor(e / 4);
        const mod4 = e % 4;

        if (inShimmerClimax) {
          // Dominant-pedal / climax bars: signature Kreutzer #13 open-string vs. 4th-finger bariolage shimmer!
          // Even beats open with [unison4(4), open(0), mel, open(0)] (2-note 4-vs-0 shimmer, zero 3x MIDI stutters!);
          // Odd beats answer with [melA, open(0), melB, open(0)] so consecutive beats are NEVER verbatim duplicates.
          const shimLine = [
            charMidi !== null && charMidi >= stoppedBase + 1 && charMidi <= stoppedMax ? charMidi : shim1,
            shim2,
            shim3,
            shim4,
          ];
          if (mod4 === 1 || mod4 === 3) {
            pitch = {
              vexKey: midiToVexKey(pair.openMidi, ctx.keySig),
              midi: pair.openMidi,
              string: pair.openString,
              finger: 0,
            };
          } else if (mod4 === 0 && !isLhRecovery && beat % 2 === 0) {
            // Signature stopped 4th-finger unison matching open string pitch!
            pitch = {
              vexKey: midiToVexKey(pair.openMidi, ctx.keySig),
              midi: pair.openMidi,
              string: pair.stoppedString,
              finger: 4,
            };
          } else {
            const rawM = mod4 === 0 ? shimLine[beat % 4] : shimLine[(beat + 2) % 4];
            const nonUnisonM =
              rawM === pair.openMidi
                ? nearestMidiInPool(rawM - 2, stoppedScalePool, pair.openMidi)
                : rawM;
            pitch = realizeSinglePitch(nonUnisonM, 1, ctx, pair.stoppedString, false).pitch;
          }
        } else {
          // Opening, Development & Return: true 3-voice Bach BWV 1006 / Kreutzer #13 compound melody!
          // Every 4-note group weaves [bass/inner, mid-pedal bridge, singing soprano, mid-pedal/passing]
          // with string-adjacent crossings (lowStr <-> midStr <-> hiStr) and distinct contour per beat!
          const midBridgePitch = (): PitchSpec => {
            const innerTone =
              beat % 2 === 0
                ? innerPedalMidi
                : nearestMidiInPool(innerPedalMidi + 3, fullChordPool.filter((m) => m >= innerPedalMidi && m <= innerPedalMidi + 5));
            return realizeSinglePitch(innerTone, 1, ctx, midStr, true).pitch;
          };

          if (beat === 0) {
            if (mod4 === 0) pitch = realizeSinglePitch(bassMain, 1, ctx, lowStr, true).pitch;
            else if (mod4 === 1) pitch = midBridgePitch();
            else if (mod4 === 2) pitch = realizeSinglePitch(charMidi ?? sop1, 1, ctx, undefined, true).pitch;
            else pitch = midBridgePitch();
          } else if (beat === 1) {
            if (mod4 === 0) pitch = realizeSinglePitch(sop2, 1, ctx, undefined, true).pitch;
            else if (mod4 === 1) pitch = midBridgePitch();
            else if (mod4 === 2) pitch = realizeSinglePitch(nearestMidiInPool(innerPedalMidi + 4, fullScalePool, sop2), 1, ctx, midStr, true).pitch;
            else pitch = realizeSinglePitch(nearestMidiInPool(sop1 - 2, fullScalePool, sop2), 1, ctx, undefined, true).pitch;
          } else if (beat === 2) {
            if (mod4 === 0) pitch = realizeSinglePitch(bassAlt, 1, ctx, lowStr, true).pitch;
            else if (mod4 === 1) pitch = midBridgePitch();
            else if (mod4 === 2) pitch = realizeSinglePitch(sop3, 1, ctx, undefined, true).pitch;
            else pitch = realizeSinglePitch(nearestMidiInPool(sop3 - 3, fullScalePool, sop3), 1, ctx, midStr, true).pitch;
          } else {
            if (mod4 === 0) pitch = realizeSinglePitch(sop4, 1, ctx, undefined, true).pitch;
            else if (mod4 === 1) pitch = midBridgePitch();
            else if (mod4 === 2) pitch = realizeSinglePitch(nearestMidiInPool(sop4 - 2, fullScalePool, sop4), 1, ctx, undefined, true).pitch;
            else pitch = realizeSinglePitch(nearestMidiInPool(bassMain + 2, fullScalePool, bassMain), 1, ctx, midStr, true).pitch;
          }
        }

        const ev: VoiceEvent = {
          index: e,
          pitches: [pitch],
          duration: noteDur,
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection, position: 1 } : {}),
          ...(b === climaxStart && e === 0 ? { stringDirective: pair.romanStopped } : {}),
          ...(b === climaxStart && e === 1 ? { stringDirective: pair.romanOpen } : {}),
        };
        events.push(ev);
        lastMidi = pitch.midi;
      }

      measures.push({ index: b, harmony: chord.roman, events });

      // Flowing 4-note bariolage legato waves (fallback to 2-note slurs if a crossing spans >1 string)
      for (let start = 0; start + 3 < events.length; start += 4) {
        if (!tryAddSlur(slurs, measures, b, start, b, start + 3, ctx)) {
          tryAddSlur(slurs, measures, b, start, b, start + 1, ctx);
          tryAddSlur(slurs, measures, b, start + 2, b, start + 3, ctx);
        }
      }
    }

    measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastMidi, false, isLhRecovery));
    applyMusicalExpression(measures, hairpins, ctx, 'brillante');
    return { measures, slurs, hairpins, character: 'brillante' };
  }

  // -------------------------------------------------------------------------
  // Kreutzer #2 Permutations, Martelé, Spiccato, Hooked & String-Cross Slurs
  // -------------------------------------------------------------------------
  const isHooked =
    archetypeId === 'bow_hooked_staccato' || Boolean(bowingPattern?.isHookedDotted);
  const isSpiccato = archetypeId === 'bow_spiccato';
  const isMartele = archetypeId === 'bow_detache_martele';
  const isStringCross = archetypeId === 'bow_string_cross_slurs';

  // Comfortable range: during left_hand_recovery, strictly 1st pos with ringing open strings
  const lowMidi = isLhRecovery ? 62 : 57;

  // Rhythmic engine per bar
  const use16ths =
    !isHooked &&
    !isMartele &&
    !isLhRecovery &&
    ctx.lvlInt >= 3 &&
    (archetypeId === 'bow_kreutzer2_perms' || isSpiccato) &&
    (capacity === 16 || capacity === 8);

  const buildBarRhythm = (): Array<{ duration: BaseDuration; dotted?: boolean }> => {
    if (isHooked) {
      // Dotted-8th (3 ticks) + 16th (1 tick) = 4 ticks per beat!
      const beats = Math.floor(capacity / 4);
      const seq: Array<{ duration: BaseDuration; dotted?: boolean }> = [];
      for (let i = 0; i < beats; i++) {
        seq.push({ duration: '8', dotted: true }, { duration: '16' });
      }
      const rem = capacity - beats * 4;
      if (rem > 0) seq.push(...ticksToDurationSequence(rem));
      return seq;
    }
    if (isMartele) {
      // Energetic Kreutzer #6/#7: mix of bold quarters and brisk 8ths
      if (capacity === 16) {
        return [
          { duration: 'q' }, { duration: '8' }, { duration: '8' },
          { duration: 'q' }, { duration: '8' }, { duration: '8' },
        ];
      }
      if (capacity === 12) {
        return [
          { duration: 'q' }, { duration: '8' }, { duration: '8' }, { duration: 'q' },
        ];
      }
      return [{ duration: 'q' }, { duration: '8' }, { duration: '8' }];
    }
    const unitDur: BaseDuration = use16ths ? '16' : '8';
    const count = Math.floor(capacity / durationToTicks(unitDur));
    return Array.from({ length: count }, () => ({ duration: unitDur }));
  };

  const tracker: ShiftTracker = {
    currentPos: 1,
    prevTicks: 4,
    prevWasOpen: false,
    shiftsInBar: 0,
  };

  let lastMidi = 69;
  let bowToggle: BowDirection = 'down';
  let beatCounter = 0;

  for (let b = 0; b < barCount - 1; b++) {
    tracker.shiftsInBar = 0;
    const chord = progression[b];
    const charPc = getChordCharacteristicPc(ctx.keySig, chord);
    const durs = buildBarRhythm();

    // Clean bar-level position plan: shift to III pos. on L4+ climax bars if velocity allows, else stay strictly in I pos.
    const inClimax =
      !isLhRecovery &&
      ctx.lvlInt >= 4 &&
      ctx.maxAllowedPos >= 3 &&
      b >= Math.floor(barCount * 0.55) &&
      b <= Math.floor(barCount * 0.78);
    const desiredBarPos = inClimax ? 3 : 1;
    let barPos = tracker.currentPos;
    let shiftedAtBarStart = false;
    if (desiredBarPos !== tracker.currentPos && canShiftTo(tracker, desiredBarPos, ctx)) {
      barPos = desiredBarPos;
      shiftedAtBarStart = true;
    }

    const barLow = barPos === 3 ? 60 : lowMidi;
    const barHigh =
      barPos === 3
        ? Math.min(ctx.effectiveMaxMidi, 86)
        : Math.min(ctx.effectiveMaxMidi, isLhRecovery ? 81 : 83);

    const barPeak = getPhraseContourTarget(b, barCount, barLow + 5, barHigh);
    const chordPool = buildChordMidiPool(ctx.keySig, chord, barLow, barHigh);
    const scalePool = buildScaleMidiPool(ctx.keySig, chord, barLow, barHigh, b < barCount * 0.72);
    const nextBarChord = progression[Math.min(barCount - 1, b + 1)];
    const nextPool = buildChordMidiPool(ctx.keySig, nextBarChord, barLow, barHigh);

    // Compound melody anchor notes for this bar (varied across beats 1, 2, 3, 4 — NEVER verbatim looping!)
    const charCands =
      charPc !== null ? scalePool.filter((m) => ((m % 12) + 12) % 12 === charPc) : [];
    const beat1Peak =
      charCands.length > 0 && b % 2 === 1
        ? nearestMidiInPool(barPeak, charCands)
        : nearestMidiInPool(barPeak, chordPool);
    const beat2Peak =
      charCands.length > 0 && ((beat1Peak % 12) + 12) % 12 !== charPc
        ? nearestMidiInPool(beat1Peak + 2, charCands)
        : nearestMidiInPool(beat1Peak + (b % 2 === 0 ? 2 : -2), scalePool, beat1Peak);
    const beat3Peak = nearestMidiInPool(
      beat1Peak + (b % 2 === 0 ? 3 : -3),
      chordPool.length > 1 ? chordPool : scalePool,
      beat1Peak,
    );
    const chordLower = nearestMidiInPool(beat1Peak - 5, chordPool, beat1Peak);
    const chordLowerAlt = nearestMidiInPool(beat3Peak - 7, chordPool, chordLower);
    const midChordCandidates = chordPool.filter((m) => m !== beat1Peak && m !== chordLower);
    const chordMid =
      midChordCandidates.length > 0
        ? nearestMidiInPool(Math.round((beat1Peak + chordLower) / 2), midChordCandidates)
        : nearestMidiInPool(Math.round((beat1Peak + chordLower) / 2), scalePool, chordLower);
    const chordMidAlt = nearestMidiInPool(chordMid + (b % 2 === 0 ? 2 : -2), scalePool, chordMid);
    const nextDownbeatGoal = nearestMidiInPool(beat3Peak, nextPool);

    const events: VoiceEvent[] = [];

    for (let e = 0; e < durs.length; e++) {
      const durSpec = durs[e];
      const ticks = durationToTicks(durSpec.duration, durSpec.dotted);
      let targetMidi: number;

      if (isStringCross) {
        // Undulating 2-string legato oscillation: upper melody shifts on every beat (no half-bar clones!)
        const isTop = e % 2 === 0;
        const beatIdx = Math.floor(e / 2);
        const topLine = [beat1Peak, beat2Peak, beat3Peak, nearestMidiInPool(nextDownbeatGoal, scalePool, beat3Peak)];
        const melAnchor = topLine[beatIdx % topLine.length];
        targetMidi = isTop
          ? melAnchor
          : nearestMidiInPool(melAnchor - (beatIdx % 2 === 0 ? 7 : 5), chordPool, melAnchor);
      } else if (isHooked) {
        // Buoyant dotted-8th chord anchor -> upbeat 16th leading stepwise into next beat
        const beatIdx = Math.floor(e / 2);
        const anchors = [beat1Peak, beat2Peak, beat3Peak, nearestMidiInPool(beat3Peak - 2, chordPool, beat3Peak)];
        targetMidi =
          e % 2 === 0
            ? anchors[beatIdx % anchors.length]
            : nearestMidiInPool(lastMidi + (beatIdx % 2 === 0 ? 2 : -1), scalePool, lastMidi);
      } else {
        // Kreutzer #2 motivic compound melody: 4 distinct beat contours (opening -> inversion -> harmonic shift -> scalar lead-in!)
        const beat = Math.floor(e / 4);
        const slot = e % 4;
        const phraseVariant = b % 3;

        if (beat === 0) {
          // Beat 1: Opening broken-chord cell
          const cell =
            phraseVariant === 0
              ? [beat1Peak, chordLower, chordMid, beat2Peak]
              : phraseVariant === 1
                ? [chordLower, chordMid, beat1Peak, beat2Peak]
                : [beat1Peak, chordMid, chordLower, beat2Peak];
          targetMidi = cell[slot];
        } else if (beat === 1) {
          // Beat 2: Inverted / answering contour (guaranteed distinct from Beat 1!)
          const upperNbr = nearestMidiInPool(beat2Peak + 2, scalePool, beat2Peak);
          const cell =
            phraseVariant === 0
              ? [chordMid, beat2Peak, upperNbr, chordLowerAlt]
              : phraseVariant === 1
                ? [beat2Peak, upperNbr, chordMid, chordLowerAlt]
                : [chordMidAlt, chordLowerAlt, beat2Peak, upperNbr];
          targetMidi = cell[slot];
        } else if (beat === 2) {
          // Beat 3: Soprano shifts to beat3Peak with fresh inner voice
          const cell =
            phraseVariant === 0
              ? [beat3Peak, chordLowerAlt, chordMidAlt, nearestMidiInPool(beat3Peak + 2, scalePool, beat3Peak)]
              : phraseVariant === 1
                ? [chordLowerAlt, beat3Peak, chordMidAlt, nearestMidiInPool(beat3Peak - 2, scalePool, beat3Peak)]
                : [beat3Peak, chordMidAlt, beat2Peak, chordLower];
          targetMidi = cell[slot];
        } else {
          // Beat 4: Directional scalar / arpeggio lead-in driving into the next bar's downbeat!
          const stepIdx0 = Math.max(0, scalePool.indexOf(beat3Peak));
          const goalIdx = Math.max(0, scalePool.indexOf(nearestMidiInPool(nextDownbeatGoal, scalePool)));
          const dir = goalIdx >= stepIdx0 ? 1 : -1;
          const leadIdx = clamp(stepIdx0 + dir * (slot + 1), 0, Math.max(0, scalePool.length - 1));
          targetMidi = scalePool[leadIdx] ?? nextDownbeatGoal;
        }
      }

      // Clamp strictly within active barPos bounds so fingerings never invert without a shift
      const boundedMidi = clamp(targetMidi, barLow, barHigh);
      const realized = realizeSinglePitch(boundedMidi, barPos, ctx, undefined, barPos <= 1);
      const didShiftHere = e === 0 && shiftedAtBarStart;
      if (didShiftHere) {
        tracker.currentPos = barPos;
        tracker.shiftsInBar++;
      }

      // Articulation assignment: standard Urtext uses crisp staccato dots ('a.') on rapid 16th-note
      // spiccato/leggiero runs, reserving heavy wedges ('av'/'a^') for deliberate 8th/quarter strokes.
      let articulation: ArticulationType | undefined;
      if (isSpiccato) {
        articulation = durSpec.duration === '16' ? 'staccato' : 'spiccato';
      } else if (isMartele) {
        articulation = durSpec.duration === 'q' ? 'martele' : e % 2 === 0 ? 'accent' : undefined;
      } else if (bowingPattern?.rotatingAccent && e % 4 === beatCounter % 4) {
        articulation = 'accent';
      }

      const ev: VoiceEvent = {
        index: e,
        pitches: [realized.pitch],
        duration: durSpec.duration,
        ...(durSpec.dotted ? { dotted: true } : {}),
        ...(b === 0 && e === 0 ? { position: barPos, bowing: 'down' as BowDirection } : {}),
        ...(didShiftHere
          ? {
              position: barPos,
              shift: {
                toPosition: barPos,
                type: tracker.prevWasOpen ? ('open_bridge' as ShiftType) : ('old_finger' as ShiftType),
              },
            }
          : {}),
        ...(articulation ? { articulation } : {}),
      };
      events.push(ev);
      lastMidi = realized.pitch.midi;
      tracker.prevTicks = ticks;
      tracker.prevWasOpen = realized.pitch.finger === 0;
      if (e % 4 === 3) beatCounter++;
    }

    measures.push({ index: b, harmony: chord.roman, events });

    // Apply canonical Kreutzer #2 slur groupings & articulations
    if (isHooked) {
      for (let i = 0; i + 1 < events.length; i += 2) {
        events[i].articulation = 'tenuto';
        events[i + 1].articulation = 'staccato';
        if (b < 2) events[i].bowing = bowToggle;
        tryAddSlur(slurs, measures, b, i, b, i + 1, ctx);
        bowToggle = bowToggle === 'down' ? 'up' : 'down';
      }
    } else if (bowingPattern) {
      let cursor = 0;
      let grpIdx = 0;
      while (cursor < events.length) {
        const gSize = bowingPattern.slurGroups[grpIdx % bowingPattern.slurGroups.length];
        const end = Math.min(events.length - 1, cursor + gSize - 1);
        const actualSize = end - cursor + 1;

        if (b < 2 && cursor < 6) {
          events[cursor].bowing = bowToggle;
        }
        if (actualSize >= 2) {
          const slurred = tryAddSlur(slurs, measures, b, cursor, b, end, ctx);
          if (slurred && bowingPattern.articulateInsideSlur && bowingPattern.articulation) {
            for (let k = cursor; k <= end; k++) {
              events[k].articulation =
                events[k].duration === '16' &&
                (bowingPattern.articulation === 'spiccato' || bowingPattern.articulation === 'martele')
                  ? 'staccato'
                  : bowingPattern.articulation;
            }
          }
        } else if (bowingPattern.articulation && !bowingPattern.articulateInsideSlur) {
          events[cursor].articulation =
            events[cursor].duration === '16' &&
            (bowingPattern.articulation === 'spiccato' || bowingPattern.articulation === 'martele')
              ? 'staccato'
              : bowingPattern.articulation;
        }
        if (cursor > 0 && actualSize >= 2 && gSize % 2 === 1) {
          events[cursor].breakBeam = true;
        }

        bowToggle = bowToggle === 'down' ? 'up' : 'down';
        cursor = end + 1;
        grpIdx++;
      }
    } else if (isStringCross) {
      const grp = capacity === 12 && ctx.plan.timeSignature.beats === 6 ? 3 : 4;
      for (let start = 0; start + grp - 1 < events.length; start += grp) {
        if (!tryAddSlur(slurs, measures, b, start, b, start + grp - 1, ctx)) {
          tryAddSlur(slurs, measures, b, start, b, start + 1, ctx);
        }
      }
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastMidi, false, isLhRecovery));
  const char = isSpiccato
    ? 'leggiero'
    : isMartele
      ? 'risoluto'
      : isStringCross || isLhRecovery
        ? 'cantabile'
        : 'brillante';
  applyMusicalExpression(measures, hairpins, ctx, char);

  return { measures, slurs, hairpins, character: char, bowingPattern };
}

/* ============================================================================
 * 11. Skill Composer #6: AGILITY, TRILLS & CHROMATICISM (Kreutzer #3, #9, #15–22, #26)
 * ========================================================================== */

function composeAgilityEtude(ctx: ComposerContext): {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  character: 'cantabile' | 'brillante' | 'leggiero' | 'risoluto';
} {
  const { progression, barCount, capacity } = ctx;
  const archetypeId = ctx.plan.archetypeId;
  const measures: Measure[] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  // Special case: Double-Stop Trills (L8+ Kreutzer #40 / Polo #27)
  if (archetypeId === 'agil_ds_trills' && ctx.lvlInt >= 8) {
    let prevDs: PrevDsState | undefined;
    let lastHighMidi = 76;
    const trillsPerBar = Math.max(4, Math.floor(capacity / 2)); // 8th-note measured DS trills

    for (let b = 0; b < barCount - 1; b++) {
      const chord = progression[b];
      const scalePool = buildScaleMidiPool(ctx.keySig, chord, 62, Math.min(ctx.effectiveMaxMidi, 86), true);
      const barTarget = getPhraseContourTarget(b, barCount, 71, Math.min(ctx.effectiveMaxMidi - 2, 84));
      const mainUpper = nearestMidiInPool(barTarget, scalePool);
      const upperIdx = scalePool.indexOf(mainUpper);
      const trillUpper = scalePool[Math.min(scalePool.length - 1, Math.max(0, upperIdx + 1))] ?? mainUpper + 2;
      const anchorLow = nearestMidiInPool(mainUpper - 8, scalePool);

      const events: VoiceEvent[] = [];
      for (let e = 0; e < trillsPerBar; e++) {
        const hi = e % 2 === 0 ? mainUpper : trillUpper;
        const ds =
          findMusicalDoubleStop(anchorLow, hi, ctx, {
            targetPos: clamp(Math.min(ctx.maxAllowedPos, 3), 1, ctx.maxAllowedPos),
            prevDs,
          }) ??
          findMusicalDoubleStop(69, Math.max(72, hi), ctx, {
            targetPos: 1,
            prevDs,
          }) ?? [
            { vexKey: midiToVexKey(62, ctx.keySig), midi: 62, string: 'D', finger: 0 },
            { vexKey: midiToVexKey(69, ctx.keySig), midi: 69, string: 'A', finger: 0 },
          ];
        events.push({
          index: e,
          pitches: [ds[0], ds[1]],
          duration: '8',
          ...(b === 0 && e === 0 ? { bowing: 'down' as BowDirection } : {}),
          isAnchorHeld: 'low',
        });
        lastHighMidi = ds[1].midi;
        prevDs = { low: ds[0], high: ds[1], durSec: ticksToSec(2, ctx.tempoBpm), slurred: true };
      }

      measures.push({ index: b, harmony: chord.roman, events });
      if (events.length >= 4) {
        tryAddSlur(slurs, measures, b, 0, b, 3, ctx);
        if (events.length >= 8) tryAddSlur(slurs, measures, b, 4, b, 7, ctx);
      }
    }

    measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastHighMidi, true, true, prevDs));
    applyMusicalExpression(measures, hairpins, ctx, 'cantabile');
    return { measures, slurs, hairpins, character: 'cantabile' };
  }

  // Standard melodic Kreutzer agility archetypes (frames, trills, chromatic, extensions)
  const isTrill = archetypeId === 'agil_trill_etude' || archetypeId === 'agil_ds_trills';
  const isChromatic = archetypeId === 'agil_chromatic';
  const isExtension = archetypeId === 'agil_extensions' && ctx.lvlInt >= 4;

  const lowMidi = 60;
  const tracker: ShiftTracker = {
    currentPos: 1,
    prevTicks: 4,
    prevWasOpen: false,
    shiftsInBar: 0,
  };
  let lastMidi = 69;
  const seenBarSignatures = new Set<string>();

  // 6 distinct motivic shapes for agil_melodic_frames (never cloning Bar 1 verbatim on a new chord!)
  const AGILITY_MOTIFS: ReadonlyArray<readonly number[]> = [
    [0, 1, 2, 3, 2, 3, 4, 2],
    [4, 3, 2, 1, 2, 3, 1, 0],
    [0, 2, 1, 3, 2, 4, 3, 5],
    [3, 1, 2, 0, 1, 3, 2, 4],
    [0, 1, 3, 2, 4, 3, 2, 1],
    [2, 4, 3, 1, 2, 0, 1, 3],
  ];

  for (let b = 0; b < barCount - 1; b++) {
    tracker.shiftsInBar = 0;
    const chord = progression[b];
    const charPc = getChordCharacteristicPc(ctx.keySig, chord);

    // Clean bar-level position plan: shift cleanly to III pos. on L4+ climax bars (never for 1st-pos extension studies)
    const inClimax =
      !isExtension &&
      ctx.lvlInt >= 4 &&
      ctx.maxAllowedPos >= 3 &&
      b >= Math.floor(barCount * 0.55) &&
      b <= Math.floor(barCount * 0.78);
    const desiredBarPos = inClimax ? 3 : 1;
    let barPos = tracker.currentPos;
    let shiftedAtBarStart = false;
    if (desiredBarPos !== tracker.currentPos && canShiftTo(tracker, desiredBarPos, ctx)) {
      barPos = desiredBarPos;
      shiftedAtBarStart = true;
    }

    const barLow = barPos === 3 ? 60 : lowMidi;
    const barHigh =
      barPos === 3 ? Math.min(ctx.effectiveMaxMidi, 86) : Math.min(ctx.effectiveMaxMidi, 83);

    const chordPool = buildChordMidiPool(ctx.keySig, chord, barLow, barHigh);
    const scalePool = buildScaleMidiPool(ctx.keySig, chord, barLow, barHigh, b < barCount * 0.72);
    const barPeak = getPhraseContourTarget(b, barCount, barLow + 4, barHigh);

    const events: VoiceEvent[] = [];

    const pushAgilityEvent = (
      eIdx: number,
      midi: number,
      dur: BaseDuration,
      allowOpen: boolean,
      preferStr?: ViolinString,
      forceExt?: 'high' | 'low',
    ): void => {
      const clampedMidi = forceExt ? midi : clamp(midi, barLow, barHigh);
      const realized = realizeSinglePitch(clampedMidi, barPos, ctx, preferStr, allowOpen && barPos <= 1);
      if (forceExt && realized.pitch.finger === 4) {
        realized.pitch.extension = forceExt;
      }
      const didShiftHere = eIdx === 0 && shiftedAtBarStart;
      if (didShiftHere) {
        tracker.currentPos = barPos;
        tracker.shiftsInBar++;
      }
      events.push({
        index: eIdx,
        pitches: [realized.pitch],
        duration: dur,
        ...(b === 0 && eIdx === 0 ? { bowing: 'down' as BowDirection, position: barPos } : {}),
        ...(didShiftHere
          ? {
              position: barPos,
              shift: {
                toPosition: barPos,
                type: tracker.prevWasOpen ? ('open_bridge' as ShiftType) : ('old_finger' as ShiftType),
              },
            }
          : {}),
      });
      lastMidi = realized.pitch.midi;
      tracker.prevTicks = durationToTicks(dur);
      tracker.prevWasOpen = realized.pitch.finger === 0;
    };

    if (isTrill) {
      // Kreutzer #15-22 / Mazas measured melodic trill + graceful turn inside a lyrical bar!
      const charCands = charPc !== null ? chordPool.filter((m) => ((m % 12) + 12) % 12 === charPc) : [];
      const mainNote =
        charCands.length > 0
          ? nearestMidiInPool(Math.min(barPeak, barHigh - 2), charCands)
          : nearestMidiInPool(Math.min(barPeak, barHigh - 2), chordPool);
      const mainIdx = Math.max(1, scalePool.indexOf(mainNote));
      const upperNbr = scalePool[Math.min(scalePool.length - 1, mainIdx + 1)] ?? Math.min(barHigh, mainNote + 2);
      const lowerNbr = scalePool[Math.max(0, mainIdx - 1)] ?? Math.max(barLow, mainNote - 2);
      const resolveNote = nearestMidiInPool(mainNote + (b % 2 === 0 ? 2 : -2), chordPool, mainNote);

      const pattern: Array<{ midi: number; dur: BaseDuration; trill?: boolean }> =
        capacity === 16
          ? [
              { midi: mainNote, dur: 'q' },
              { midi: upperNbr, dur: '16', trill: true },
              { midi: mainNote, dur: '16', trill: true },
              { midi: upperNbr, dur: '16', trill: true },
              { midi: mainNote, dur: '16', trill: true },
              { midi: lowerNbr, dur: '8' },
              { midi: mainNote, dur: '8' },
              { midi: resolveNote, dur: 'q' },
            ]
          : capacity === 12
            ? [
                { midi: mainNote, dur: 'q' },
                { midi: upperNbr, dur: '16', trill: true },
                { midi: mainNote, dur: '16', trill: true },
                { midi: upperNbr, dur: '16', trill: true },
                { midi: lowerNbr, dur: '16', trill: true },
                { midi: mainNote, dur: '8' },
                { midi: resolveNote, dur: '8' },
              ]
            : [
                { midi: mainNote, dur: '16', trill: true },
                { midi: upperNbr, dur: '16', trill: true },
                { midi: mainNote, dur: '16', trill: true },
                { midi: lowerNbr, dur: '16', trill: true },
                { midi: mainNote, dur: '8' },
                { midi: resolveNote, dur: '8' },
              ];

      for (let e = 0; e < pattern.length; e++) {
        const item = pattern[e];
        pushAgilityEvent(e, item.midi, item.dur, !item.trill);
      }

      measures.push({ index: b, harmony: chord.roman, events });
      const trillStart = capacity >= 12 ? 1 : 0;
      tryAddSlur(slurs, measures, b, trillStart, b, Math.min(events.length - 1, trillStart + 4), ctx);
    } else if (isChromatic) {
      // Dont / Kreutzer #26 melodic chromatic passing & neighbor lines landing on chord tones
      const unitDur: BaseDuration = ctx.lvlInt >= 5 && capacity <= 12 ? '16' : '8';
      const count = Math.floor(capacity / durationToTicks(unitDur));
      const charCands = charPc !== null ? chordPool.filter((m) => ((m % 12) + 12) % 12 === charPc) : [];
      const startChordMidi =
        charCands.length > 0
          ? nearestMidiInPool(barPeak - 2, charCands)
          : nearestMidiInPool(barPeak - 2, chordPool);
      const endChordMidi = nearestMidiInPool(barPeak + (b % 2 === 0 ? 3 : -3), chordPool, startChordMidi);
      const dir = endChordMidi >= startChordMidi ? 1 : -1;

      for (let e = 0; e < count; e++) {
        let m: number;
        if (e === 0) m = startChordMidi;
        else if (e === count - 1) m = endChordMidi;
        else if (e <= 3) m = clamp(startChordMidi + dir * e, barLow, barHigh);
        else {
          m = clamp(endChordMidi - dir * (count - 1 - e), barLow, barHigh);
        }
        pushAgilityEvent(e, m, unitDur, true);
      }

      measures.push({ index: b, harmony: chord.roman, events });
      const grp = 4;
      for (let start = 0; start + grp - 1 < events.length; start += grp) {
        tryAddSlur(slurs, measures, b, start, b, start + grp - 1, ctx);
      }
    } else {
      // Melodic tetrachord frames (`agil_melodic_frames`) OR Melodic extensions (`agil_extensions`)
      // Phrase-aware rhythmic variety across bars (4/4 mixes brisk 8ths, 16th-turn bursts, and half-cadence breath)
      const buildAgilityBarDurs = (): BaseDuration[] => {
        if (isExtension) {
          const unitDur: BaseDuration = '8';
          return Array.from({ length: Math.floor(capacity / 2) }, () => unitDur);
        }
        if (capacity === 16) {
          const mod = b % 4;
          if (b === Math.floor(barCount / 2) - 1) {
            return ['8', '8', '8', '8', '8', '8', 'q'];
          }
          if (mod === 0) return ['8', '8', '8', '8', '8', '8', '8', '8'];
          if (mod === 1 && ctx.lvlInt >= 4) return ['8', '8', '16', '16', '16', '16', '8', '8', '8', '8'];
          if (mod === 2) return ['q', '8', '8', '8', '8', '8', '8'];
          if (ctx.lvlInt >= 4) return ['8', '8', '8', '8', '16', '16', '16', '16', 'q'];
          return ['8', '8', '8', '8', 'q', '8', '8'];
        }
        if (capacity === 12) {
          if (ctx.plan.timeSignature.beats === 6) {
            return b % 3 === 2 ? ['8', '8', '8', 'q', '8'] : ['8', '8', '8', '8', '8', '8'];
          }
          return b % 3 === 1 ? ['q', '8', '8', '8', '8'] : ['8', '8', '8', '8', '8', '8'];
        }
        const unitDur: BaseDuration = ctx.lvlInt >= 4 ? '16' : '8';
        return Array.from({ length: Math.floor(capacity / durationToTicks(unitDur)) }, () => unitDur);
      };

      const barDurs = buildAgilityBarDurs();
      const count = barDurs.length;
      const charCands = charPc !== null ? chordPool.filter((m) => ((m % 12) + 12) % 12 === charPc) : [];

      // Choose a motif + starting chord tone that NEVER clones an earlier bar verbatim!
      const baseStartMidi =
        charCands.length > 0
          ? nearestMidiInPool(barPeak - 3, charCands)
          : nearestMidiInPool(barPeak - 3, chordPool);
      const baseStartIdx = Math.max(0, scalePool.indexOf(baseStartMidi));

      let plannedMidis: number[] = [];
      for (let attempt = 0; attempt < AGILITY_MOTIFS.length; attempt++) {
        const motif = AGILITY_MOTIFS[(b + attempt) % AGILITY_MOTIFS.length];
        const idxShift = attempt === 0 ? 0 : attempt % 2 === 1 ? 1 : -1;
        const startIdx = clamp(baseStartIdx + idxShift, 0, Math.max(0, scalePool.length - 1));
        const candMidis: number[] = [];
        for (let e = 0; e < count; e++) {
          const offset = motif[e % motif.length];
          const idx = clamp(startIdx + offset, 0, Math.max(0, scalePool.length - 1));
          candMidis.push(scalePool[idx] ?? baseStartMidi);
        }
        // Guarantee characteristic tone on beat 1–2 if present
        if (charCands.length > 0 && !candMidis.slice(0, 2).some((m) => ((m % 12) + 12) % 12 === charPc)) {
          candMidis[0] = nearestMidiInPool(candMidis[0], charCands);
        }
        const sig = candMidis.join(',');
        if (!seenBarSignatures.has(sig) || attempt === AGILITY_MOTIFS.length - 1) {
          plannedMidis = candMidis;
          seenBarSignatures.add(sig);
          break;
        }
      }

      for (let e = 0; e < count; e++) {
        let m = plannedMidis[e] ?? baseStartMidi;
        let forceExt: 'high' | 'low' | undefined;
        let preferStr: ViolinString | undefined;

        if (isExtension && e === Math.floor(count / 2)) {
          // Expressive high-4 extension on E string (C6 = 84) or A string (F5 = 77) in 1st pos!
          const extTarget = b % 2 === 0 ? 84 : 77;
          if (extTarget <= ctx.effectiveMaxMidi) {
            m = extTarget;
            preferStr = extTarget === 84 ? 'E' : 'A';
            forceExt = 'high';
          }
        }

        pushAgilityEvent(e, m, barDurs[e], !forceExt, preferStr, forceExt);
      }

      measures.push({ index: b, harmony: chord.roman, events });
      const grp = capacity === 12 && ctx.plan.timeSignature.beats === 6 ? 3 : 4;
      for (let start = 0; start + grp - 1 < events.length; start += grp) {
        tryAddSlur(slurs, measures, b, start, b, start + grp - 1, ctx);
      }
    }
  }

  measures.push(buildCadenceFinalMeasure(barCount - 1, ctx, lastMidi, false, false));
  const char = isTrill ? 'cantabile' : isChromatic ? 'brillante' : 'leggiero';
  applyMusicalExpression(measures, hairpins, ctx, char);

  return { measures, slurs, hairpins, character: char };
}

/* ============================================================================
 * 11b. Harmonic Sharp-Leading-Tone Spelling & Position-Consistency Polish
 * ========================================================================== */

const RAISED_SHARP_SPELLING: Readonly<Record<number, string>> = {
  1: 'c#',
  3: 'd#',
  6: 'f#',
  8: 'g#',
};

/**
 * Ensures raised leading tones of secondary dominants and minor dominants in flat keys
 * (e.g. F# in Bb/F/Eb/Gm, C# in F/Bb/Dm, G# in F/Dm) are spelled as sharps rather than flats.
 */
function applyHarmonySpelling(measures: Measure[], ctx: ComposerContext): void {
  const key = getKeySpec(ctx.keySig);
  if (!key.prefersFlats) return;

  for (let b = 0; b < measures.length; b++) {
    const chord = ctx.progression[b];
    if (!chord || !chord.isDominant) continue;

    // Leading tone of V/... is chord 3rd (+4); leading tone of vii°7/... is chord root (+0)
    const ltPc = chord.roman.includes('°')
      ? (key.tonicPc + chord.rootOffset) % 12
      : (key.tonicPc + chord.rootOffset + 4) % 12;

    const sharpName = RAISED_SHARP_SPELLING[ltPc];
    if (!sharpName) continue;

    for (const ev of measures[b].events) {
      if (ev.isRest) continue;
      for (const p of ev.pitches) {
        const pc = ((p.midi % 12) + 12) % 12;
        if (pc === ltPc) {
          const octave = Math.floor(p.midi / 12) - 1;
          p.vexKey = `${sharpName}/${octave}`;
        }
      }
    }
  }
}

/**
 * Verifies that consecutive single-note events on the same string without an explicit
 * position/shift marker never reverse finger order (e.g. f4 -> f3 ascending without shifting).
 */
function enforceConsistentPositionFingerings(measures: Measure[], ctx: ComposerContext): void {
  let activePos = 1;
  let prevStr: ViolinString | null = null;
  let prevMidi = -1;
  let prevFinger: FingerNumber = 0;

  for (const m of measures) {
    for (const ev of m.events) {
      if (ev.isRest || ev.pitches.length !== 1) {
        prevStr = null;
        prevMidi = -1;
        prevFinger = 0;
        if (ev.position !== undefined) activePos = ev.position;
        continue;
      }

      const explicitShift = ev.position !== undefined || ev.shift !== undefined;
      if (ev.position !== undefined) {
        activePos = ev.position;
      } else if (ev.shift !== undefined) {
        activePos = ev.shift.toPosition;
      }

      const p = ev.pitches[0];
      const reversed =
        !explicitShift &&
        prevStr === p.string &&
        prevFinger > 0 &&
        p.finger > 0 &&
        ((p.midi > prevMidi && p.finger < prevFinger) ||
          (p.midi < prevMidi && p.finger > prevFinger));

      if (reversed) {
        // Re-realize strictly inside activePos on any string, or map finger inside activePos
        const realized = realizeSinglePitch(p.midi, activePos, ctx, undefined, activePos <= 1);
        const stillReversed =
          realized.pitch.string === prevStr &&
          realized.pitch.finger > 0 &&
          ((realized.pitch.midi > prevMidi && realized.pitch.finger < prevFinger) ||
            (realized.pitch.midi < prevMidi && realized.pitch.finger > prevFinger));

        if (!stillReversed && realized.position === activePos) {
          ev.pitches[0] = realized.pitch;
        } else {
          // Keep pitch within activePos on current string cleanly
          const bounds = getPositionBounds(activePos);
          const openMidi = OPEN_MIDI_BY_STRING[p.string];
          const clampedMidi = clamp(
            p.midi,
            openMidi + bounds.minOffset,
            Math.min(ctx.effectiveMaxMidi, openMidi + bounds.normalF4),
          );
          const fixed = realizeSinglePitch(clampedMidi, activePos, ctx, p.string, activePos <= 1);
          ev.pitches[0] = fixed.pitch;
        }
      }

      const finalP = ev.pitches[0];
      prevStr = finalP.string;
      prevMidi = finalP.midi;
      prevFinger = finalP.finger;
    }
  }
}

const LOWER_ADJACENT_STRING: Readonly<Partial<Record<ViolinString, ViolinString>>> = {
  D: 'G',
  A: 'D',
  E: 'A',
};

function causesSameStringReversal(
  candidate: PitchSpec,
  neighbor: VoiceEvent | undefined,
  candidateIsAfter: boolean,
): boolean {
  if (!neighbor || neighbor.isRest || neighbor.pitches.length !== 1) return false;
  const np = neighbor.pitches[0];
  if (np.string !== candidate.string || np.finger === 0 || candidate.finger === 0) return false;
  if (candidateIsAfter) {
    return (
      (candidate.midi > np.midi && candidate.finger < np.finger) ||
      (candidate.midi < np.midi && candidate.finger > np.finger)
    );
  }
  return (
    (np.midi > candidate.midi && np.finger < candidate.finger) ||
    (np.midi < candidate.midi && np.finger > candidate.finger)
  );
}

/**
 * Urtext notation declutter pass for dense single-line 16th-note bars (`events.length >= 12`):
 *  - Ensures rapid 16th-note spiccato runs use crisp `staccato` dots rather than heavy wedges.
 *  - Prevents runs of >2 consecutive open-string (`finger === 0`) notes by preferring an idiomatic
 *    stopped 4th finger on the adjacent lower string (or a diatonic neighbor if on G3), while
 *    strictly preserving double stops, shifts, crossed fingers, extensions, bariolage, and cadences.
 */
function declutterDenseSixteenthPassages(measures: Measure[], ctx: ComposerContext): void {
  if (ctx.plan.archetypeId === 'bow_bariolage') return;

  let activePos = 1;
  let consecutiveOpen = 0;

  for (let mIdx = 0; mIdx < measures.length; mIdx++) {
    const m = measures[mIdx];
    const isFinalCadence = mIdx === measures.length - 1;
    const isDenseSingleLineBar = !isFinalCadence && m.events.length >= 12;

    if (!isDenseSingleLineBar) {
      consecutiveOpen = 0;
      for (const ev of m.events) {
        if (ev.position !== undefined) activePos = ev.position;
        else if (ev.shift !== undefined) activePos = ev.shift.toPosition;
      }
      continue;
    }

    const chord = ctx.progression[mIdx];
    for (let eIdx = 0; eIdx < m.events.length; eIdx++) {
      const ev = m.events[eIdx];
      if (ev.position !== undefined) activePos = ev.position;
      else if (ev.shift !== undefined) activePos = ev.shift.toPosition;

      if (ev.isRest || ev.pitches.length !== 1) {
        consecutiveOpen = 0;
        continue;
      }

      if (ev.duration === '16' && ev.articulation === 'spiccato') {
        ev.articulation = 'staccato';
      }

      const p = ev.pitches[0];
      const isProtected =
        ev.shift !== undefined ||
        ev.position !== undefined ||
        p.shiftFromFinger !== undefined ||
        p.extension !== undefined ||
        p.crossed === true;

      if (p.finger !== 0) {
        consecutiveOpen = 0;
        continue;
      }

      consecutiveOpen++;
      if (consecutiveOpen <= 2 || isProtected) continue;

      const prevEv = eIdx > 0 ? m.events[eIdx - 1] : undefined;
      const nextEv = eIdx + 1 < m.events.length ? m.events[eIdx + 1] : undefined;

      // 1. Prefer idiomatic stopped finger on the adjacent lower string (same exact pitch!)
      const lowerStr = LOWER_ADJACENT_STRING[p.string];
      let replaced = false;
      if (lowerStr) {
        const stopped = realizeSinglePitch(p.midi, activePos, ctx, lowerStr, false);
        if (
          stopped.pitch.string === lowerStr &&
          stopped.pitch.finger > 0 &&
          stopped.position === activePos &&
          !causesSameStringReversal(stopped.pitch, prevEv, true) &&
          !causesSameStringReversal(stopped.pitch, nextEv, false)
        ) {
          ev.pitches[0] = stopped.pitch;
          consecutiveOpen = 0;
          replaced = true;
        }
      }

      // 2. Fallback: step to a nearby non-open diatonic tone in activePos
      if (!replaced && chord) {
        const pool = buildScaleMidiPool(
          ctx.keySig,
          chord,
          Math.max(MIN_VIOLIN_MIDI + 1, p.midi - 3),
          Math.min(ctx.effectiveMaxMidi, p.midi + 4),
          true,
        ).filter((mVal) => mVal !== p.midi && mVal !== 55 && mVal !== 62 && mVal !== 69 && mVal !== 76);

        for (const candMidi of pool) {
          const realized = realizeSinglePitch(candMidi, activePos, ctx, undefined, false);
          if (
            realized.pitch.finger > 0 &&
            realized.position === activePos &&
            !causesSameStringReversal(realized.pitch, prevEv, true) &&
            !causesSameStringReversal(realized.pitch, nextEv, false)
          ) {
            ev.pitches[0] = realized.pitch;
            consecutiveOpen = 0;
            break;
          }
        }
      }
    }
  }
}

/**
 * Anti-stutter musicality guard: prevents any single-line passage from emitting >= 3
 * consecutive identical MIDI pitches (e.g. clamped peaks `f/5 f/5 f/5`), turning the
 * third note gracefully by a diatonic/chord step within the active position.
 */
function preventPitchStutters(measures: Measure[], ctx: ComposerContext): void {
  let activePos = 1;
  let prev1Midi = -1;
  let prev2Midi = -1;

  for (let mIdx = 0; mIdx < measures.length - 1; mIdx++) {
    const m = measures[mIdx];
    const chord = ctx.progression[mIdx];
    const pool = chord
      ? buildScaleMidiPool(ctx.keySig, chord, ctx.effectiveMinMidi, ctx.effectiveMaxMidi, true)
      : [];

    for (let eIdx = 0; eIdx < m.events.length; eIdx++) {
      const ev = m.events[eIdx];
      if (ev.position !== undefined) activePos = ev.position;
      else if (ev.shift !== undefined) activePos = ev.shift.toPosition;

      if (ev.isRest || ev.pitches.length !== 1) {
        prev1Midi = -1;
        prev2Midi = -1;
        continue;
      }

      const p = ev.pitches[0];
      const isProtected =
        ev.shift !== undefined ||
        ev.position !== undefined ||
        p.shiftFromFinger !== undefined ||
        p.extension !== undefined;

      if (!isProtected && p.midi === prev1Midi && p.midi === prev2Midi && pool.length > 1) {
        const bounds = getPositionBounds(activePos);
        const lowLim = Math.max(ctx.effectiveMinMidi, OPEN_MIDI_BY_STRING[p.string] + bounds.minOffset);
        const highLim = Math.min(ctx.effectiveMaxMidi, OPEN_MIDI_BY_STRING[p.string] + bounds.normalF4);
        const stepCandidates = pool
          .filter((cand) => cand !== p.midi && cand >= lowLim && cand <= highLim)
          .sort((a, c) => Math.abs(a - p.midi) - Math.abs(c - p.midi));
        const fallbackCandidates = pool
          .filter((cand) => cand !== p.midi)
          .sort((a, c) => Math.abs(a - p.midi) - Math.abs(c - p.midi));

        const prevEv = eIdx > 0 ? m.events[eIdx - 1] : undefined;
        const nextEv = eIdx + 1 < m.events.length ? m.events[eIdx + 1] : undefined;

        for (const candMidi of [...stepCandidates, ...fallbackCandidates]) {
          const realized = realizeSinglePitch(candMidi, activePos, ctx, p.string, activePos <= 1);
          if (
            realized.position === activePos &&
            realized.pitch.midi !== p.midi &&
            !causesSameStringReversal(realized.pitch, prevEv, true) &&
            !causesSameStringReversal(realized.pitch, nextEv, false)
          ) {
            ev.pitches[0] = realized.pitch;
            break;
          }
        }
      }

      prev2Midi = prev1Midi;
      prev1Midi = ev.pitches[0].midi;
    }
  }
}

/* ============================================================================
 * 12. Public Entry Point: `generateAlgorithmicEtude(plan: WorkoutPlan)`
 * ========================================================================== */

function computePhysicalLoad(lhStrain: number, rhStrain: number): PhysicalLoad {
  const peak = Math.max(lhStrain, rhStrain);
  if (peak >= 4) return 'high';
  if (peak >= 3) return 'medium';
  return 'low';
}

function normalizeBarCount(raw: number): number {
  if (!Number.isFinite(raw)) return 16;
  return clamp(Math.round(raw), 8, 32);
}

const CONTRAST_DEV_PROGRESSION: Readonly<Record<ProgressionId, ProgressionId>> = {
  classical_drive: 'modulating_to_dominant',
  circle_of_fifths: 'chromatic_ladder',
  polo_cantabile: 'modal_mixture_lyric',
  chromatic_ladder: 'neapolitan_dramatic',
  bariolage_pedal: 'dominant_pedal_climax',
  modulating_to_dominant: 'bach_circle_sequence',
  neapolitan_dramatic: 'dominant_pedal_climax',
  dominant_pedal_climax: 'modulating_to_dominant',
  modal_mixture_lyric: 'polo_cantabile',
  bach_circle_sequence: 'chromatic_ladder',
};

/**
 * Builds a developing tonal harmonic progression of exact length `barCount` (8..24),
 * delegating 8/12/16 directly to `patterns.ts` and weaving a contrasting interior
 * development section for longer page-fill etudes (e.g. 20 or 24 bars) while always
 * closing with an authentic `V(7) -> I/i` cadence.
 */
function buildHarmonicProgressionForBarCount(
  progId: ProgressionId,
  keySig: string,
  barCount: number,
): ChordSpec[] {
  if (barCount === 8 || barCount === 12 || barCount === 16) {
    return getHarmonicProgression(progId, keySig, barCount);
  }

  const base16 = getHarmonicProgression(progId, keySig, 16);
  const cadence2 = base16.slice(14, 16); // Authentic V(7) -> I/i closing cadence

  if (barCount < 16) {
    const body = base16.slice(0, Math.max(6, barCount - 2));
    return [...body, ...cadence2];
  }

  // barCount in 17..24: opening 10 bars + contrasting development bridge + pre-cadential 4 bars + V7->I
  const extraBars = barCount - 16;
  const devId = CONTRAST_DEV_PROGRESSION[progId];
  const devPool = getHarmonicProgression(devId, keySig, 16).slice(2, 14);
  const opening = base16.slice(0, 10);
  const preCadence = base16.slice(10, 14);

  const bridge: ChordSpec[] = [];
  let prevRoman = opening[opening.length - 1]?.roman ?? '';
  let cursor = 0;
  while (bridge.length < extraBars) {
    const cand = devPool[cursor % devPool.length];
    cursor++;
    if (cand.roman === prevRoman && devPool.length > 1) {
      const alt = devPool[cursor % devPool.length];
      cursor++;
      bridge.push(alt);
      prevRoman = alt.roman;
    } else {
      bridge.push(cand);
      prevRoman = cand.roman;
    }
  }

  // Avoid identical chord across bridge -> preCadence seam
  if (
    bridge.length > 0 &&
    preCadence.length > 0 &&
    bridge[bridge.length - 1].roman === preCadence[0].roman
  ) {
    const swap = devPool.find(
      (c) => c.roman !== preCadence[0].roman && (bridge.length < 2 || c.roman !== bridge[bridge.length - 2].roman),
    );
    if (swap) bridge[bridge.length - 1] = swap;
  }

  return [...opening, ...bridge, ...preCadence, ...cadence2];
}

function normalizeTimeSignature(ts: TimeSignature | undefined): TimeSignature {
  if (
    ts &&
    [2, 3, 4, 6].includes(ts.beats) &&
    [4, 8].includes(ts.beatValue)
  ) {
    return { beats: ts.beats, beatValue: ts.beatValue };
  }
  return { beats: 4, beatValue: 4 };
}

/**
 * Composes a complete, melodic Kreutzer / Enrico Polo workout etude from a `WorkoutPlan`,
 * runs it through `validateAndRepairEtude()` to guarantee zero biomechanical or rhythmic errors,
 * and returns the canonical `Etude` IR ready for VexFlow engraving.
 */
export function generateAlgorithmicEtude(plan: WorkoutPlan): Etude {
  const seed = Number.isFinite(plan.seed) ? Math.floor(plan.seed) : 1337;
  const rng = mulberry32(seed);

  const keySig = isValidKeySignature(plan.keySignature)
    ? plan.keySignature
    : (normalizeKeySignature(plan.keySignature) ?? 'G');

  const level = Number(clamp(Number.isFinite(plan.targetLevel) ? plan.targetLevel : 4, 1, 10).toFixed(2));
  const lvlInt = Math.max(1, Math.min(10, Math.round(level)));
  const levelRange = getLevelRange(level);

  const barCount = normalizeBarCount(plan.barCount);
  const timeSignature = normalizeTimeSignature(plan.timeSignature);
  const capacity = measureCapacityTicks(timeSignature);

  // Enforce physicalState guardrails (e.g. left_hand_recovery caps position <= 3 and spanScale <= 0.85)
  const rawMaxPos = Number.isFinite(plan.maxPosition) ? Math.round(plan.maxPosition) : 10;
  const maxAllowedPos = clamp(
    plan.physicalState === 'left_hand_recovery' || plan.physicalState === 'gentle_cooldown'
      ? Math.min(rawMaxPos, 3)
      : rawMaxPos,
    1,
    levelRange.allowedPositions[levelRange.allowedPositions.length - 1] ?? 1,
  );
  const spanScale = clamp(
    Number.isFinite(plan.spanScale) ? plan.spanScale : 1.0,
    0.75,
    1.05,
  );

  // Ensure tempo stays comfortable for crossed double stops (shared-finger swap prep duration)
  let tempoBpm = clamp(Math.round(Number.isFinite(plan.tempoBpm) ? plan.tempoBpm : 88), 48, 176);
  if (plan.skillId === 'crossed_double_stops') {
    tempoBpm = Math.min(tempoBpm, lvlInt <= 5 ? 84 : 104);
  }

  const progId = selectProgressionId(plan.skillId, plan.archetypeId, level, rng);
  const progression = buildHarmonicProgressionForBarCount(progId, keySig, barCount);

  const ctx: ComposerContext = {
    plan: {
      ...plan,
      keySignature: keySig,
      timeSignature,
      tempoBpm,
      targetLevel: level,
      maxPosition: maxAllowedPos,
      spanScale,
    },
    keySig,
    level,
    lvlInt,
    levelRange,
    maxAllowedPos,
    spanScale,
    tempoBpm,
    capacity,
    barCount,
    progression,
    rng,
    effectiveMinMidi: MIN_VIOLIN_MIDI,
    effectiveMaxMidi: computeEffectiveMaxMidi(levelRange, maxAllowedPos),
  };

  let measures: Measure[];
  let slurs: SlurSpan[];
  let hairpins: HairpinSpan[];
  let bowingPattern: BowingPatternSpec | undefined;
  let customCoachingOverride: string | undefined;

  switch (plan.skillId) {
    case 'shifting': {
      const res = composeShiftingEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      break;
    }
    case 'arpeggios': {
      const res = composeArpeggiosEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      break;
    }
    case 'double_stops': {
      const res = composeDoubleStopsEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      break;
    }
    case 'crossed_double_stops': {
      const res = composeCrossedDoubleStopsEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      customCoachingOverride = res.crossingSummary;
      break;
    }
    case 'agility': {
      const res = composeAgilityEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      break;
    }
    case 'bowing':
    default: {
      const res = composeBowingEtude(ctx);
      measures = res.measures;
      slurs = res.slurs;
      hairpins = res.hairpins;
      bowingPattern = res.bowingPattern;
      break;
    }
  }

  // Final musicality, anti-stutter, Urtext 16th-note declutter & fingerboard-consistency polish before validator firewall
  preventPitchStutters(measures, ctx);
  declutterDenseSixteenthPassages(measures, ctx);
  enforceConsistentPositionFingerings(measures, ctx);
  applyHarmonySpelling(measures, ctx);

  const titleAndCue = buildEtudeTitleAndCue(
    plan.skillId,
    plan.archetypeId,
    keySig,
    bowingPattern,
    plan.physicalState,
  );
  const tempoMarking = pickTempoMarking(
    plan.skillId,
    plan.archetypeId,
    tempoBpm,
    plan.physicalState,
    rng,
  );

  const lhStrain =
    plan.physicalState === 'left_hand_recovery'
      ? (Math.min(plan.lhStrain, 2) as WorkoutPlan['lhStrain'])
      : plan.lhStrain;
  const rhStrain =
    plan.physicalState === 'bow_arm_recovery'
      ? (Math.min(plan.rhStrain, 2) as WorkoutPlan['rhStrain'])
      : plan.rhStrain;

  const rawEtude: Etude = {
    id: `etude_${plan.skillId}_${seed.toString(36)}`,
    title: titleAndCue.title,
    subtitle: titleAndCue.subtitle,
    style: plan.style,
    skillId: plan.skillId,
    archetypeId: plan.archetypeId,
    ...(bowingPattern ? { bowingPatternId: bowingPattern.id } : plan.bowingPatternId ? { bowingPatternId: plan.bowingPatternId } : {}),
    difficulty: level,
    keySignature: keySig,
    timeSignature,
    tempoBpm,
    tempoMarking,
    measures,
    slurs,
    hairpins,
    physicalLoad: computePhysicalLoad(lhStrain, rhStrain),
    lhStrain,
    rhStrain,
    coachingNote: customCoachingOverride ?? titleAndCue.coachingNote,
    practiceFocus: titleAndCue.practiceFocus,
    source: 'algorithmic',
    seed,
    createdAt: new Date().toISOString(),
  };

  // Safety firewall: guarantee zero validation errors on every returned etude
  const validated = validateAndRepairEtude(rawEtude);
  return validated.etude;
}
