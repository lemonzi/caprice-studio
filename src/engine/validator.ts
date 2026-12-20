import {
  ALL_SKILL_IDS,
  type ArticulationType,
  type BaseDuration,
  type BowDirection,
  type DynamicMark,
  type Etude,
  type EtudeStyle,
  type FingerNumber,
  type HairpinSpan,
  type Measure,
  type MusicalQualityReport,
  type PhysicalLoad,
  type PitchSpec,
  type SkillId,
  type SlurSpan,
  type StrainLevel,
  type TimeSignature,
  type ValidationConstraints,
  type ValidationIssue,
  type ValidationReport,
  type ViolationCode,
  type ViolinString,
  type VoiceEvent,
} from '../types/etude';
import {
  INDEX_TO_STRING,
  MAX_OFFSET_BY_STRING,
  MIN_VIOLIN_MIDI,
  OPEN_MIDI_BY_STRING,
  STRING_TO_INDEX,
  durationToTicks,
  findBestStringAndFinger,
  getKeyInfo,
  getLevelRange,
  getMaxPairSpanMm,
  getPositionBounds,
  isValidKeySignature,
  measureCapacityTicks,
  midiToVexKey,
  normalizeKeySignature,
  spanMm,
  ticksToDurationSequence,
  vexKeyToMidi,
  type LevelRange,
} from './violinTheory';

/* ============================================================================
 * Helpers & Constants
 * ========================================================================== */

const VALID_DURATIONS: ReadonlySet<string> = new Set<BaseDuration>(['w', 'h', 'q', '8', '16']);
const VALID_BOWINGS: ReadonlySet<string> = new Set<BowDirection>(['down', 'up']);
const VALID_ARTICULATIONS: ReadonlySet<string> = new Set<ArticulationType>([
  'staccato',
  'spiccato',
  'martele',
  'tenuto',
  'accent',
  'fermata',
  'harmonic',
]);
const VALID_DYNAMICS: ReadonlySet<string> = new Set<DynamicMark>([
  'pp',
  'p',
  'mp',
  'mf',
  'f',
  'ff',
  'sfz',
]);
const VALID_STYLES: ReadonlySet<string> = new Set<EtudeStyle>([
  'kreutzer',
  'polo',
  'kreutzer_polo',
  'custom',
]);
const VALID_LOADS: ReadonlySet<string> = new Set<PhysicalLoad>(['low', 'medium', 'high']);
const VALID_SKILL_SET: ReadonlySet<string> = new Set<SkillId>(ALL_SKILL_IDS);
const VALID_BEAT_VALUES: ReadonlySet<number> = new Set([2, 4, 8]);
const VALID_BEATS: ReadonlySet<number> = new Set([2, 3, 4, 6, 9, 12]);

/** Repair codes that materially alter written music/playability (vs benign metadata normalization). */
export const DESTRUCTIVE_REPAIR_CODES: ReadonlySet<string> = new Set([
  'ERR_MEASURE_TICKS',
  'ERR_OUT_OF_RANGE',
  'ERR_NON_ADJACENT_DS',
  'ERR_SAME_STRING_DS',
  'ERR_DS_INTERVAL_LEVEL',
  'ERR_DUPLICATE_FINGER',
  'ERR_IMPOSSIBLE_FINGER_ORDER',
  'ERR_SPAN_EXCEEDED',
  'ERR_DOUBLE_SWAP',
  'ERR_SWAP_TOO_FAR',
  'ERR_SWAP_TOO_FAST',
  'ERR_SHIFT_TOO_FAR',
  'ERR_SHIFT_TOO_FAST',
  'ERR_NON_ADJACENT_SLUR',
  'ERR_SLUR_BUDGET',
  'ERR_FORBIDDEN_DOUBLE_STOP',
]);

const HISTORICAL_COMPOSER_RE =
  /\b(?:rodolphe\s+kreutzer|kreutzer|enrico\s+polo|polo|fiorillo|mazas|jakob\s+dont|dont|gavini[eè]s|j\.?\s*s\.?\s*bach|bach|paganini|hans\s+sitt|sitt|wohlfahrt|kayser|schradieck|rode|[sš]ev[cč][ií]k)\b/gi;

export function hasHistoricalComposerName(text: string | undefined): boolean {
  if (!text) return false;
  HISTORICAL_COMPOSER_RE.lastIndex = 0;
  return HISTORICAL_COMPOSER_RE.test(text);
}

export function stripHistoricalComposerNames(text: string): string {
  HISTORICAL_COMPOSER_RE.lastIndex = 0;
  return text
    .replace(HISTORICAL_COMPOSER_RE, '')
    .replace(/\b(?:style|inspired|homage|in the style of)\b\s*(?=[-—:,]|$)/gi, '')
    .replace(/\s*[-–—]\s*[-–—]\s*/g, ' — ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—:,·]+|[\s\-–—:,·]+$/g, '')
    .trim();
}

function resolveEffectiveLevelRange(
  level: number,
  constraints?: ValidationConstraints,
): { levelRange: LevelRange; spanScale: number } {
  const base = getLevelRange(level);
  const rawSpan = constraints?.spanScale;
  const spanScale =
    typeof rawSpan === 'number' && Number.isFinite(rawSpan)
      ? Math.max(0.7, Math.min(1.15, rawSpan))
      : 1.0;

  const capPos = constraints?.maxPosition;
  if (typeof capPos !== 'number' || !Number.isFinite(capPos)) {
    return { levelRange: base, spanScale };
  }

  const maxAllowedPos = Math.max(0.5, Math.min(10, capPos));
  const filteredPos = base.allowedPositions.filter((p) => p <= maxAllowedPos);
  const allowedPositions = filteredPos.length > 0 ? filteredPos : [1];
  const maxPosByString: Record<ViolinString, number> = {
    G: Math.min(base.maxPosByString.G, maxAllowedPos),
    D: Math.min(base.maxPosByString.D, maxAllowedPos),
    A: Math.min(base.maxPosByString.A, maxAllowedPos),
    E: Math.min(base.maxPosByString.E, maxAllowedPos),
  };
  const maxEMidi = OPEN_MIDI_BY_STRING.E + getPositionBounds(maxPosByString.E).maxOffset;

  return {
    levelRange: {
      ...base,
      allowedPositions,
      maxPosByString,
      maxMidi: Math.min(base.maxMidi, maxEMidi),
    },
    spanScale,
  };
}

export function countDestructiveRepairs(issues: readonly ValidationIssue[]): number {
  return issues.filter(
    (i) => i.severity === 'repaired' && DESTRUCTIVE_REPAIR_CODES.has(i.code),
  ).length;
}

const ADJACENT_STRING_PAIRS: ReadonlyArray<readonly [ViolinString, ViolinString]> = [
  ['G', 'D'],
  ['D', 'A'],
  ['A', 'E'],
];

function cloneEtude(etude: Etude): Etude {
  return JSON.parse(JSON.stringify(etude)) as Etude;
}

function normalizeSkillId(raw: unknown): { skillId: SkillId; changed: boolean } {
  if (raw === 'double_stops_crossed') {
    return { skillId: 'crossed_double_stops', changed: true };
  }
  if (typeof raw === 'string' && VALID_SKILL_SET.has(raw)) {
    return { skillId: raw as SkillId, changed: false };
  }
  return { skillId: 'bowing', changed: true };
}

function normalizeViolinString(raw: unknown): ViolinString | null {
  if (raw === 'G' || raw === 'D' || raw === 'A' || raw === 'E') return raw;
  if (typeof raw === 'number' && raw >= 0 && raw <= 3) {
    return INDEX_TO_STRING[Math.round(raw)] ?? null;
  }
  if (typeof raw === 'string') {
    const up = raw.trim().toUpperCase();
    if (up === 'G' || up === 'IV' || up === '4') return 'G';
    if (up === 'D' || up === 'III' || up === '3') return 'D';
    if (up === 'A' || up === 'II' || up === '2') return 'A';
    if (up === 'E' || up === 'I' || up === '1') return 'E';
  }
  return null;
}

function normalizeFinger(raw: unknown): FingerNumber | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 4) {
    return raw as FingerNumber;
  }
  if (typeof raw === 'string' && /^[0-4]$/.test(raw.trim())) {
    return Number(raw.trim()) as FingerNumber;
  }
  return null;
}

function clampStrain(raw: unknown, fallback: StrainLevel = 2): StrainLevel {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : fallback;
  return Math.max(1, Math.min(5, n)) as StrainLevel;
}

function ticksToSec(ticks: number, tempoBpm: number): number {
  const bpm = Number.isFinite(tempoBpm) && tempoBpm > 0 ? tempoBpm : 88;
  // 4 sixteenth-note ticks = 1 quarter note
  return (ticks / 4) * (60 / bpm);
}

function minSwapDurationSec(level: number): number {
  const lvl = Math.round(level);
  if (lvl <= 5) return 0.3;
  if (lvl <= 7) return 0.2;
  return 0.13;
}

function exactSingleTokenForTicks(ticks: number): { duration: BaseDuration; dotted?: boolean } | null {
  const seq = ticksToDurationSequence(ticks);
  if (seq.length === 1 && durationToTicks(seq[0].duration, seq[0].dotted) === ticks) {
    return seq[0];
  }
  return null;
}

/* ============================================================================
 * Double-Stop Biomechanical Evaluation (Shared by Validate & Repair)
 * ========================================================================== */

interface DoubleStopCheckResult {
  errors: Array<{ code: ViolationCode; message: string }>;
  warnings: Array<{ code: ViolationCode; message: string }>;
}

/**
 * Evaluates a single 2-note double stop against all §2.4 biomechanical invariants:
 * adjacent strings, distinct strings, non-inverted pitch order, level interval bounds,
 * open-string contact guardrail, duplicate finger / P5 barre rule, universal (df, dx)
 * sign-consistency law, millimeter hand-span limit, and high-position crowding.
 */
function checkDoubleStopPair(
  p0: PitchSpec,
  p1: PitchSpec,
  level: number,
  levelRange: LevelRange,
  spanScale = 1.0,
): DoubleStopCheckResult {
  const errors: Array<{ code: ViolationCode; message: string }> = [];
  const warnings: Array<{ code: ViolationCode; message: string }> = [];

  const s0 = STRING_TO_INDEX[p0.string];
  const s1 = STRING_TO_INDEX[p1.string];

  if (s0 === s1) {
    errors.push({
      code: 'ERR_SAME_STRING_DS',
      message: `Simultaneous double-stop notes share the ${p0.string} string (${p0.vexKey}, ${p1.vexKey}).`,
    });
    return { errors, warnings };
  }

  if (Math.abs(s1 - s0) > 1) {
    errors.push({
      code: 'ERR_NON_ADJACENT_DS',
      message: `Double stop spans non-adjacent strings ${p0.string} and ${p1.string}.`,
    });
    return { errors, warnings };
  }

  // Identify lower-string voice and upper-string voice
  const low = s0 < s1 ? p0 : p1;
  const high = s0 < s1 ? p1 : p0;

  if (high.midi < low.midi || p0.midi > p1.midi) {
    errors.push({
      code: 'ERR_INVERTED_DS',
      message: `Inverted double stop: lower string ${low.string}(${low.midi}) exceeds upper string ${high.string}(${high.midi}).`,
    });
    return { errors, warnings };
  }

  const interval = high.midi - low.midi;
  const xLow = low.midi - OPEN_MIDI_BY_STRING[low.string];
  const xHigh = high.midi - OPEN_MIDI_BY_STRING[high.string];
  const lvl = Math.max(1, Math.min(10, Math.round(level)));

  if (xLow < 0 || xHigh < 0 || xLow > MAX_OFFSET_BY_STRING[low.string] || xHigh > MAX_OFFSET_BY_STRING[high.string]) {
    errors.push({
      code: 'ERR_OUT_OF_RANGE',
      message: `Double-stop note exceeds playable fingerboard range on ${low.string}/${high.string}.`,
    });
    return { errors, warnings };
  }

  // Open-string bijection check on both voices
  if ((xLow === 0) !== (low.finger === 0) || (xHigh === 0) !== (high.finger === 0)) {
    errors.push({
      code: 'ERR_OPEN_FINGER_MISMATCH',
      message: `Open-string / finger 0 mismatch inside double stop (${low.string}:${low.finger}, ${high.string}:${high.finger}).`,
    });
  }

  // Level interval rules
  if (!levelRange.allowedDoubleStopIntervals.includes(interval)) {
    errors.push({
      code: 'ERR_DS_INTERVAL_LEVEL',
      message: `Double-stop interval ${interval} st is not allowed at level ${lvl}.`,
    });
  }

  const bothStopped = low.finger > 0 && high.finger > 0;
  const oneOpen = (xLow === 0) !== (xHigh === 0);

  // L1-2: open-string drones only
  if (lvl <= 2 && bothStopped) {
    errors.push({
      code: 'ERR_DS_INTERVAL_LEVEL',
      message: `Stopped double stops require Level 3+ (Level ${lvl} permits open-string drones only).`,
    });
  }

  // Stopped unison level & position gate
  if (interval === 0 && bothStopped) {
    if (lvl < 7) {
      errors.push({
        code: 'ERR_DS_INTERVAL_LEVEL',
        message: `Stopped unison requires Level 7+ (open unison allowed at L4+).`,
      });
    } else if (lvl <= 8 && Math.min(xLow, xHigh) < 5) {
      errors.push({
        code: 'ERR_DS_INTERVAL_LEVEL',
        message: `Low-position stopped unison requires Level 9+ (use pos 3+ at L7-8).`,
      });
    }
  }

  // Open-string contact-point guardrail
  if (oneOpen) {
    const xStopped = xLow === 0 ? xHigh : xLow;
    if (xStopped > levelRange.maxOpenContactOffset) {
      warnings.push({
        code: 'WARN_OPEN_CONTACT_MISMATCH',
        message: `Open-string double stop has high stopped offset x=${xStopped} (max ${levelRange.maxOpenContactOffset} at L${lvl}).`,
      });
    }
  }

  if (bothStopped) {
    const dx = xHigh - xLow; // equals interval - 7
    const df = high.finger - low.finger;

    if (df === 0) {
      if (dx !== 0) {
        errors.push({
          code: 'ERR_DUPLICATE_FINGER',
          message: `Duplicate finger ${low.finger} across ${low.string}/${high.string} is illegal for non-P5 interval (dx=${dx}).`,
        });
      } else if (lvl < 3 || (low.finger === 4 && lvl < 5)) {
        errors.push({
          code: 'ERR_DS_INTERVAL_LEVEL',
          message: `P5 barre with finger ${low.finger} requires higher level (L3+ for 1-3, L5+ for 4).`,
        });
      }
    } else {
      // Universal Sign-Consistency Law
      if ((dx > 0 && df < 0) || (dx < 0 && df > 0)) {
        errors.push({
          code: 'ERR_IMPOSSIBLE_FINGER_ORDER',
          message: `Anatomically impossible finger order: dx=${dx} conflicts with df=${df} (${low.string}:f${low.finger}@x${xLow}, ${high.string}:f${high.finger}@x${xHigh}).`,
        });
      } else if (dx === 0) {
        if (Math.abs(df) > 1 || lvl < 8) {
          errors.push({
            code: 'ERR_IMPOSSIBLE_FINGER_ORDER',
            message: `Split P5 (dx=0, df=${df}) requires adjacent fingers at Level 8+.`,
          });
        }
      } else {
        // Check exact (df, dx) matrix bounds from pedagogy-spec §2.4
        const absDf = Math.abs(df);
        const absDx = Math.abs(dx);
        let matrixOk = true;
        if (absDf === 1) {
          if (absDx > 3 || (absDx === 3 && lvl < 6 && Math.min(xLow, xHigh) < 6)) {
            matrixOk = false;
          }
        } else if (absDf === 2) {
          if (absDx < 2 || absDx > 5 || (absDx === 5 && dx > 0 && lvl < 9) || (absDx === 5 && dx < 0 && lvl < 8)) {
            matrixOk = false;
          }
        } else if (absDf === 3) {
          if (dx > 0 && (dx < 3 || dx > 9)) matrixOk = false;
          if (dx < 0 && (dx > -3 || dx < -7)) matrixOk = false;
        }

        const maxMm = getMaxPairSpanMm(lvl, low.finger, high.finger) * spanScale;
        const actualMm = spanMm(xLow, xHigh);
        if (actualMm > maxMm + 1e-6) {
          errors.push({
            code: 'ERR_SPAN_EXCEEDED',
            message: `Finger pair ${low.finger}-${high.finger} span ${actualMm.toFixed(1)}mm exceeds L${lvl} limit ${maxMm.toFixed(1)}mm.`,
          });
        } else if (!matrixOk) {
          errors.push({
            code: 'ERR_IMPOSSIBLE_FINGER_ORDER',
            message: `Finger assignment (${low.finger}, ${high.finger}) is outside valid (df=${df}, dx=${dx}) frame at L${lvl}.`,
          });
        }
      }

      // High-position crowding warning (§2.3)
      if (Math.abs(df) === 1 && Math.abs(xHigh - xLow) === 1 && Math.min(xLow, xHigh) >= 16) {
        warnings.push({
          code: 'WARN_HIGH_POS_CROWDING',
          message: `Adjacent fingers ${low.finger}-${high.finger} at half-step in high position (x=${Math.min(xLow, xHigh)}).`,
        });
      }
    }
  }

  return { errors, warnings };
}

/**
 * Checks consecutive 2-note double-stop transition `prev -> next` for Polo crossed-finger rules:
 * simultaneous double swap, shared-finger string-swap locality (<= 2 st), and prep duration.
 */
function checkDoubleStopTransition(
  prevLow: PitchSpec,
  prevHigh: PitchSpec,
  nextLow: PitchSpec,
  nextHigh: PitchSpec,
  prevDurSec: number,
  isSlurredTogether: boolean,
  level: number,
): Array<{ code: ViolationCode; message: string }> {
  const errors: Array<{ code: ViolationCode; message: string }> = [];
  if (prevLow.string !== nextLow.string || prevHigh.string !== nextHigh.string) {
    return errors;
  }

  const lvl = Math.max(1, Math.min(10, Math.round(level)));
  const pLF = prevLow.finger;
  const pHF = prevHigh.finger;
  const nLF = nextLow.finger;
  const nHF = nextHigh.finger;

  // 1. Simultaneous double swap: (a, b) -> (b, a) with a != b, both > 0
  if (pLF > 0 && pHF > 0 && pLF !== pHF && pHF === nLF && pLF === nHF) {
    if (lvl < 8 || prevDurSec < 0.35 - 1e-6 || isSlurredTogether) {
      errors.push({
        code: 'ERR_DOUBLE_SWAP',
        message: `Simultaneous double-finger swap (${pLF},${pHF})->(${nLF},${nHF}) is illegal at L${lvl}${isSlurredTogether ? ' under a slur' : ''}.`,
      });
    }
    return errors;
  }

  // 2. Shared-finger string swap: prevHigh.finger === nextLow.finger OR prevLow.finger === nextHigh.finger
  const swapUpperToLower = pHF > 0 && pHF === nLF && pLF !== nLF;
  const swapLowerToUpper = pLF > 0 && pLF === nHF && pHF !== nHF;

  if (swapUpperToLower || swapLowerToUpper) {
    const xPrev = swapUpperToLower
      ? prevHigh.midi - OPEN_MIDI_BY_STRING[prevHigh.string]
      : prevLow.midi - OPEN_MIDI_BY_STRING[prevLow.string];
    const xNext = swapUpperToLower
      ? nextLow.midi - OPEN_MIDI_BY_STRING[nextLow.string]
      : nextHigh.midi - OPEN_MIDI_BY_STRING[nextHigh.string];
    const swapDist = Math.abs(xNext - xPrev);

    if (swapDist > 2) {
      errors.push({
        code: 'ERR_SWAP_TOO_FAR',
        message: `Shared-finger string swap moves ${swapDist} semitones (max 2 st).`,
      });
    }

    const minSec = minSwapDurationSec(lvl);
    if (prevDurSec < minSec - 1e-6) {
      errors.push({
        code: 'ERR_SWAP_TOO_FAST',
        message: `Shared-finger swap prep duration ${prevDurSec.toFixed(2)}s is faster than L${lvl} minimum ${minSec.toFixed(2)}s.`,
      });
    }
  }

  return errors;
}

/**
 * Searches for a biomechanically valid adjacent-string double-stop realization for `(midiA, midiB)`.
 * Tries exact pitches first, then octave-equivalent voicings, then consonant diatonic re-voicing.
 */
function findValidDoubleStopRealization(
  rawLowMidi: number,
  rawHighMidi: number,
  level: number,
  levelRange: LevelRange,
  targetPos: number,
  keySig: string,
  prevPair?: { low: PitchSpec; high: PitchSpec; prevDurSec: number; isSlurred: boolean },
  spanScale = 1.0,
): [PitchSpec, PitchSpec] | null {
  const targetF1 = getPositionBounds(targetPos).canonicalF1;
  const allFingers: readonly FingerNumber[] = [0, 1, 2, 3, 4];

  const tryExactPitches = (mLow: number, mHigh: number): [PitchSpec, PitchSpec] | null => {
    if (mLow < MIN_VIOLIN_MIDI || mHigh > levelRange.maxMidi || mHigh < mLow) return null;

    let best: { pair: [PitchSpec, PitchSpec]; score: number } | null = null;

    for (const [sLow, sHigh] of ADJACENT_STRING_PAIRS) {
      const xLow = mLow - OPEN_MIDI_BY_STRING[sLow];
      const xHigh = mHigh - OPEN_MIDI_BY_STRING[sHigh];
      const maxPosLow = getPositionBounds(levelRange.maxPosByString[sLow]).maxOffset;
      const maxPosHigh = getPositionBounds(levelRange.maxPosByString[sHigh]).maxOffset;
      if (xLow < 0 || xHigh < 0) continue;
      if (xLow > Math.min(MAX_OFFSET_BY_STRING[sLow], maxPosLow)) continue;
      if (xHigh > Math.min(MAX_OFFSET_BY_STRING[sHigh], maxPosHigh)) continue;

      const lowFingers = xLow === 0 ? ([0] as const) : ([1, 2, 3, 4] as const);
      const highFingers = xHigh === 0 ? ([0] as const) : ([1, 2, 3, 4] as const);

      for (const fLow of lowFingers) {
        for (const fHigh of highFingers) {
          const lowSpec: PitchSpec = {
            vexKey: midiToVexKey(mLow, keySig),
            midi: mLow,
            string: sLow,
            finger: fLow,
          };
          const highSpec: PitchSpec = {
            vexKey: midiToVexKey(mHigh, keySig),
            midi: mHigh,
            string: sHigh,
            finger: fHigh,
          };

          const check = checkDoubleStopPair(lowSpec, highSpec, level, levelRange, spanScale);
          if (check.errors.length > 0) continue;

          if (prevPair) {
            const transErrs = checkDoubleStopTransition(
              prevPair.low,
              prevPair.high,
              lowSpec,
              highSpec,
              prevPair.prevDurSec,
              prevPair.isSlurred,
              level,
            );
            if (transErrs.length > 0) continue;
          }

          // Score by proximity to target hand frame and physical ease
          const anchorLow = xLow === 0 ? targetF1 : xLow - (fLow - 1) * 1.5;
          const anchorHigh = xHigh === 0 ? targetF1 : xHigh - (fHigh - 1) * 1.5;
          const dist = Math.abs(anchorLow - targetF1) + Math.abs(anchorHigh - targetF1);
          const physSpan = xLow > 0 && xHigh > 0 ? spanMm(xLow, xHigh) * 0.05 : 0;
          const score = dist + physSpan + check.warnings.length * 2;
          if (!best || score < best.score) {
            best = { pair: [lowSpec, highSpec], score };
          }
        }
      }
    }

    return best ? best.pair : null;
  };

  // 1. Exact pitches
  const exact = tryExactPitches(Math.min(rawLowMidi, rawHighMidi), Math.max(rawLowMidi, rawHighMidi));
  if (exact) return exact;

  // 2. Octave-equivalent voicings (preserving pitch classes)
  const lowClamped = Math.max(MIN_VIOLIN_MIDI, Math.min(levelRange.maxMidi, rawLowMidi));
  const highClamped = Math.max(MIN_VIOLIN_MIDI, Math.min(levelRange.maxMidi, rawHighMidi));
  const octaveCandidates: Array<[number, number]> = [
    [lowClamped + 12, highClamped],
    [lowClamped, highClamped - 12],
    [highClamped - 12, lowClamped],
    [lowClamped + 12, highClamped - 12],
    [lowClamped - 12, highClamped],
    [lowClamped, highClamped + 12],
  ];
  for (const [a, b] of octaveCandidates) {
    if (a <= b) {
      const res = tryExactPitches(a, b);
      if (res) return res;
    }
  }

  // 3. Consonant diatonic re-voicing anchored near the upper melodic pitch (or lower if upper is out of range)
  const keyInfo = getKeyInfo(keySig);
  const scaleSet = new Set(keyInfo.scalePitchClasses);
  const preferredIntervals = level <= 2 ? [7, 4, 3, 9, 8, 5, 12] : [3, 4, 8, 9, 5, 7, 12];
  const anchor = Math.max(MIN_VIOLIN_MIDI + 3, Math.min(levelRange.maxMidi, highClamped));

  for (const iv of preferredIntervals) {
    if (!levelRange.allowedDoubleStopIntervals.includes(iv)) continue;
    const candLow = anchor - iv;
    if (scaleSet.has(((candLow % 12) + 12) % 12)) {
      const res = tryExactPitches(candLow, anchor);
      if (res) return res;
    }
  }
  for (const iv of preferredIntervals) {
    if (!levelRange.allowedDoubleStopIntervals.includes(iv)) continue;
    const res = tryExactPitches(anchor - iv, anchor);
    if (res) return res;
  }

  // 4. Open-string drone fallback (guaranteed valid at all levels L1-10)
  for (const [sLow, sHigh] of ADJACENT_STRING_PAIRS) {
    const openLow = OPEN_MIDI_BY_STRING[sLow];
    const openHigh = OPEN_MIDI_BY_STRING[sHigh];
    const res = tryExactPitches(openLow, openHigh);
    if (res && allFingers.length > 0) return res;
  }

  return null;
}

/* ============================================================================
 * Slur & Event Traversal Helpers
 * ========================================================================== */

interface FlatEventRef {
  measureIndex: number;
  eventIndex: number;
  event: VoiceEvent;
  flatIndex: number;
}

function flattenEvents(measures: Measure[]): FlatEventRef[] {
  const flat: FlatEventRef[] = [];
  for (let m = 0; m < measures.length; m++) {
    const evs = measures[m].events;
    for (let e = 0; e < evs.length; e++) {
      flat.push({
        measureIndex: m,
        eventIndex: e,
        event: evs[e],
        flatIndex: flat.length,
      });
    }
  }
  return flat;
}

function areEventsStringAdjacent(a: VoiceEvent, b: VoiceEvent): boolean {
  if (a.isRest || b.isRest || a.pitches.length === 0 || b.pitches.length === 0) return true;

  // Double stop to double stop: compare lowest strings per pedagogy-spec §2.7
  if (a.pitches.length >= 2 && b.pitches.length >= 2) {
    const aLow = Math.min(...a.pitches.map((p) => STRING_TO_INDEX[p.string]));
    const bLow = Math.min(...b.pitches.map((p) => STRING_TO_INDEX[p.string]));
    return Math.abs(bLow - aLow) <= 1;
  }

  // Single to single or single to double stop: check minimum string index distance <= 1
  let minDist = Infinity;
  for (const pa of a.pitches) {
    for (const pb of b.pitches) {
      const d = Math.abs(STRING_TO_INDEX[pb.string] - STRING_TO_INDEX[pa.string]);
      if (d < minDist) minDist = d;
    }
  }
  return minDist <= 1;
}

function isPairSlurred(
  slurs: SlurSpan[],
  mA: number,
  eA: number,
  mB: number,
  eB: number,
): boolean {
  for (const s of slurs) {
    const afterStartA = mA > s.startMeasure || (mA === s.startMeasure && eA >= s.startEvent);
    const beforeEndB = mB < s.endMeasure || (mB === s.endMeasure && eB <= s.endEvent);
    if (afterStartA && beforeEndB) return true;
  }
  return false;
}

/* ============================================================================
 * Core 5-Pass Validation (Pure, Non-Mutating)
 * ========================================================================== */

function runValidationChecks(
  etude: Etude,
  constraints?: ValidationConstraints,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Pass 1 — Structural & Pitch Checks
  if (!etude || !Array.isArray(etude.measures) || etude.measures.length === 0) {
    issues.push({
      severity: 'error',
      code: 'ERR_EMPTY_ETUDE',
      message: 'Etude has no measures.',
    });
    return issues;
  }

  if (!isValidKeySignature(etude.keySignature)) {
    issues.push({
      severity: 'error',
      code: 'ERR_INVALID_KEY_SIGNATURE',
      message: `Invalid VexFlow key signature: "${etude.keySignature}".`,
    });
  }

  const level = Number.isFinite(etude.difficulty) ? etude.difficulty : 4;
  const { levelRange, spanScale } = resolveEffectiveLevelRange(level, constraints);
  const capacity = measureCapacityTicks(etude.timeSignature ?? { beats: 4, beatValue: 4 });
  const tempoBpm = Number.isFinite(etude.tempoBpm) && etude.tempoBpm > 0 ? etude.tempoBpm : 88;

  // Check if any pitched notes exist
  let totalPitchedEvents = 0;

  // Track longitudinal state for Passes 3 & 4
  let hasSeenPitched = false;
  let currentPos = 1;
  let prevPitchedTicks = 4;
  let prevPitchedWasOpen = false;
  let prevDs: {
    low: PitchSpec;
    high: PitchSpec;
    measureIndex: number;
    eventIndex: number;
    durSec: number;
  } | null = null;

  for (let mIdx = 0; mIdx < etude.measures.length; mIdx++) {
    const measure = etude.measures[mIdx];
    const events = Array.isArray(measure?.events) ? measure.events : [];

    // Pass 2 — Exact 16th-Tick Bar Accounting
    let barTicks = 0;
    for (const ev of events) {
      barTicks += durationToTicks(ev.duration, ev.dotted);
    }
    if (barTicks !== capacity) {
      issues.push({
        severity: 'error',
        code: 'ERR_MEASURE_TICKS',
        measureIndex: mIdx,
        message: `Measure ${mIdx + 1} sums to ${barTicks} sixteenth-ticks (expected ${capacity}).`,
      });
    }

    let shiftsInBar = 0;

    for (let eIdx = 0; eIdx < events.length; eIdx++) {
      const ev = events[eIdx];
      const evTicks = durationToTicks(ev.duration, ev.dotted);

      if (ev.isRest || !Array.isArray(ev.pitches) || ev.pitches.length === 0) {
        prevDs = null;
        continue;
      }

      totalPitchedEvents++;

      // Pass 3 — Violin Fingerboard, Range & Position Checks
      const targetPos = ev.position ?? ev.shift?.toPosition;
      if (targetPos !== undefined && !levelRange.allowedPositions.includes(targetPos)) {
        issues.push({
          severity: 'error',
          code: 'ERR_OUT_OF_RANGE',
          measureIndex: mIdx,
          eventIndex: eIdx,
          message: `Position ${targetPos} is outside L${Math.round(level)} allowed positions [${levelRange.allowedPositions.join(', ')}].`,
        });
      }
      if (!hasSeenPitched) {
        currentPos = targetPos ?? 1;
        hasSeenPitched = true;
      } else if (targetPos !== undefined && targetPos !== currentPos) {
        const anchorPrev = getPositionBounds(currentPos).canonicalF1;
        const anchorNext = getPositionBounds(targetPos).canonicalF1;
        const shiftSt = Math.abs(anchorNext - anchorPrev);

        if (shiftSt > 0) {
          shiftsInBar++;
          const maxShift =
            Math.round(level) === 2 && prevPitchedWasOpen
              ? Math.max(levelRange.maxShiftSemitones, 5)
              : levelRange.maxShiftSemitones;

          if (shiftSt > maxShift) {
            issues.push({
              severity: 'error',
              code: 'ERR_SHIFT_TOO_FAR',
              measureIndex: mIdx,
              eventIndex: eIdx,
              message: `Shift of ${shiftSt} semitones (pos ${currentPos}->${targetPos}) exceeds L${Math.round(level)} max ${maxShift} st.`,
            });
          } else {
            const prevDurSec = ticksToSec(prevPitchedTicks, tempoBpm);
            const velocity = shiftSt / Math.max(prevDurSec, 0.08);
            const maxVel = prevPitchedWasOpen
              ? levelRange.maxShiftVelocityStPerSec * 1.5
              : levelRange.maxShiftVelocityStPerSec;
            if (velocity > maxVel + 1e-6) {
              issues.push({
                severity: 'error',
                code: 'ERR_SHIFT_TOO_FAST',
                measureIndex: mIdx,
                eventIndex: eIdx,
                message: `Shift velocity ${velocity.toFixed(1)} st/s exceeds L${Math.round(level)} max ${maxVel.toFixed(1)} st/s.`,
              });
            }
          }
        }
        currentPos = targetPos;
      }

      // Per-pitch range, string ceiling & open-string bijection
      for (const p of ev.pitches) {
        const parsedMidi = vexKeyToMidi(p.vexKey);
        const midi = Number.isFinite(parsedMidi) ? parsedMidi : p.midi;

        if (!Number.isFinite(midi) || midi < MIN_VIOLIN_MIDI || midi > levelRange.maxMidi) {
          issues.push({
            severity: 'error',
            code: 'ERR_OUT_OF_RANGE',
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: `Pitch ${p.vexKey} (MIDI ${midi}) is outside L${Math.round(level)} range [${MIN_VIOLIN_MIDI}..${levelRange.maxMidi}].`,
          });
          continue;
        }

        const openMidi = OPEN_MIDI_BY_STRING[p.string];
        if (openMidi === undefined) {
          issues.push({
            severity: 'error',
            code: 'ERR_OUT_OF_RANGE',
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: `Invalid violin string "${String(p.string)}".`,
          });
          continue;
        }

        const x = midi - openMidi;
        const maxPosOffset = getPositionBounds(levelRange.maxPosByString[p.string]).maxOffset;
        const hardStringMax = Math.min(MAX_OFFSET_BY_STRING[p.string], maxPosOffset);
        if (x < 0 || x > hardStringMax) {
          issues.push({
            severity: 'error',
            code: 'ERR_OUT_OF_RANGE',
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: `Pitch ${p.vexKey} (x=${x}) exceeds playable range [0..${hardStringMax}] on ${p.string} string.`,
          });
        }

        if ((x === 0) !== (p.finger === 0)) {
          issues.push({
            severity: 'error',
            code: 'ERR_OPEN_FINGER_MISMATCH',
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: `Pitch ${p.vexKey} on ${p.string} string has x=${x} with finger=${p.finger}.`,
          });
        }
      }

      // Pass 4 — Double-Stop & Crossed-Finger Legality
      if (constraints?.forbidDoubleStops && ev.pitches.length >= 2) {
        issues.push({
          severity: 'error',
          code: 'ERR_FORBIDDEN_DOUBLE_STOP',
          measureIndex: mIdx,
          eventIndex: eIdx,
          message: `Double stop is forbidden under active single-line / left-hand recovery guardrail.`,
        });
      }
      if (ev.pitches.length === 2) {
        const [p0, p1] = ev.pitches;
        const dsCheck = checkDoubleStopPair(p0, p1, level, levelRange, spanScale);
        for (const err of dsCheck.errors) {
          // Avoid duplicating ERR_OPEN_FINGER_MISMATCH / ERR_OUT_OF_RANGE already emitted above
          if (err.code === 'ERR_OPEN_FINGER_MISMATCH' || err.code === 'ERR_OUT_OF_RANGE') continue;
          issues.push({
            severity: 'error',
            code: err.code,
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: err.message,
          });
        }
        for (const warn of dsCheck.warnings) {
          issues.push({
            severity: 'warning',
            code: warn.code,
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: warn.message,
          });
        }

        // Consecutive double-stop crossed-finger transition check
        const s0 = STRING_TO_INDEX[p0.string];
        const s1 = STRING_TO_INDEX[p1.string];
        if (Math.abs(s1 - s0) === 1) {
          const curLow = s0 < s1 ? p0 : p1;
          const curHigh = s0 < s1 ? p1 : p0;

          if (prevDs) {
            const slurred = isPairSlurred(
              etude.slurs ?? [],
              prevDs.measureIndex,
              prevDs.eventIndex,
              mIdx,
              eIdx,
            );
            const transErrs = checkDoubleStopTransition(
              prevDs.low,
              prevDs.high,
              curLow,
              curHigh,
              prevDs.durSec,
              slurred,
              level,
            );
            for (const err of transErrs) {
              issues.push({
                severity: 'error',
                code: err.code,
                measureIndex: mIdx,
                eventIndex: eIdx,
                message: err.message,
              });
            }
          }

          prevDs = {
            low: curLow,
            high: curHigh,
            measureIndex: mIdx,
            eventIndex: eIdx,
            durSec: ticksToSec(evTicks, tempoBpm),
          };
        } else {
          prevDs = null;
        }
      } else if (ev.pitches.length === 3) {
        const isFinalMeasure = mIdx === etude.measures.length - 1;
        const isLastPitched = events
          .slice(eIdx + 1)
          .every((later) => later.isRest || later.pitches.length === 0);
        if (!isFinalMeasure || !isLastPitched) {
          issues.push({
            severity: 'error',
            code: 'ERR_NON_ADJACENT_DS',
            measureIndex: mIdx,
            eventIndex: eIdx,
            message: `3-note chords are only permitted on the final tonic cadence.`,
          });
        } else {
          // Validate adjacent string pairs (0,1) and (1,2)
          for (let k = 0; k < 2; k++) {
            const a = ev.pitches[k];
            const b = ev.pitches[k + 1];
            const sa = STRING_TO_INDEX[a.string];
            const sb = STRING_TO_INDEX[b.string];
            if (sa === sb) {
              issues.push({
                severity: 'error',
                code: 'ERR_SAME_STRING_DS',
                measureIndex: mIdx,
                eventIndex: eIdx,
                message: `Final chord places two notes on ${a.string} string.`,
              });
            } else if (Math.abs(sb - sa) !== 1) {
              issues.push({
                severity: 'error',
                code: 'ERR_NON_ADJACENT_DS',
                measureIndex: mIdx,
                eventIndex: eIdx,
                message: `Final chord skips a string between ${a.string} and ${b.string}.`,
              });
            } else if (b.midi < a.midi) {
              issues.push({
                severity: 'error',
                code: 'ERR_INVERTED_DS',
                measureIndex: mIdx,
                eventIndex: eIdx,
                message: `Final chord pitches are inverted.`,
              });
            }
          }
        }
        prevDs = null;
      } else if (ev.pitches.length > 3) {
        issues.push({
          severity: 'error',
          code: 'ERR_NON_ADJACENT_DS',
          measureIndex: mIdx,
          eventIndex: eIdx,
          message: `Event has ${ev.pitches.length} simultaneous notes (max 2, or 3 on final cadence).`,
        });
        prevDs = null;
      } else {
        prevDs = null;
      }

      prevPitchedTicks = evTicks;
      prevPitchedWasOpen = ev.pitches.every((p) => p.finger === 0);
    }

    if (levelRange.maxShiftsPerBar > 0 && shiftsInBar > levelRange.maxShiftsPerBar) {
      issues.push({
        severity: 'warning',
        code: 'WARN_SHIFT_DENSITY',
        measureIndex: mIdx,
        message: `Measure ${mIdx + 1} has ${shiftsInBar} shifts (recommended max ${levelRange.maxShiftsPerBar} at L${Math.round(level)}).`,
      });
    }
  }

  if (totalPitchedEvents === 0) {
    issues.push({
      severity: 'error',
      code: 'ERR_EMPTY_ETUDE',
      message: 'Etude contains no pitched notes.',
    });
  }

  // Pass 5 — Slur Bounds, Non-Adjacent String Slur & Slur Duration Budget
  const slurs = Array.isArray(etude.slurs) ? etude.slurs : [];
  const flat = flattenEvents(etude.measures);
  const indexLookup = new Map<string, number>();
  for (const ref of flat) {
    indexLookup.set(`${ref.measureIndex}:${ref.eventIndex}`, ref.flatIndex);
  }

  for (const slur of slurs) {
    const startFlat = indexLookup.get(`${slur.startMeasure}:${slur.startEvent}`);
    const endFlat = indexLookup.get(`${slur.endMeasure}:${slur.endEvent}`);

    if (startFlat === undefined || endFlat === undefined || endFlat <= startFlat) {
      issues.push({
        severity: 'error',
        code: 'ERR_SLUR_OUT_OF_BOUNDS',
        measureIndex: slur.startMeasure,
        eventIndex: slur.startEvent,
        message: `Slur (${slur.startMeasure}:${slur.startEvent} -> ${slur.endMeasure}:${slur.endEvent}) is out of bounds or zero-length.`,
      });
      continue;
    }

    let slurTicks = 0;
    let prevPitchedRef: FlatEventRef | null = null;
    for (let i = startFlat; i <= endFlat; i++) {
      const ref = flat[i];
      slurTicks += durationToTicks(ref.event.duration, ref.event.dotted);
      if (ref.event.isRest || ref.event.pitches.length === 0) continue;

      if (prevPitchedRef && !areEventsStringAdjacent(prevPitchedRef.event, ref.event)) {
        issues.push({
          severity: 'error',
          code: 'ERR_NON_ADJACENT_SLUR',
          measureIndex: ref.measureIndex,
          eventIndex: ref.eventIndex,
          message: `Slur jumps across non-adjacent strings between M${prevPitchedRef.measureIndex + 1}:${prevPitchedRef.eventIndex} and M${ref.measureIndex + 1}:${ref.eventIndex}.`,
        });
      }
      prevPitchedRef = ref;
    }

    const slurSec = ticksToSec(slurTicks, tempoBpm);
    if (slurSec > levelRange.maxSlurDurationSec + 1e-6) {
      issues.push({
        severity: 'error',
        code: 'ERR_SLUR_BUDGET',
        measureIndex: slur.startMeasure,
        eventIndex: slur.startEvent,
        message: `Slur duration ${slurSec.toFixed(2)}s exceeds L${Math.round(level)} budget ${levelRange.maxSlurDurationSec.toFixed(1)}s.`,
      });
    }
  }

  return issues;
}

/* ============================================================================
 * Pass 6 — Deterministic Musicality, Plan-Compliance & Bow-Parity Evaluator
 * ========================================================================== */

/**
 * Evaluates musicality, anti-monotony, plan compliance, skill fidelity, cadence closure,
 * and bow-parity ergonomics in <1 ms without any LLM call.
 */
export function evaluateMusicalQuality(
  etude: Etude,
  constraints?: ValidationConstraints,
): MusicalQualityReport {
  const hardFailures: string[] = [];
  const critiques: string[] = [];
  let score = 100;

  const measures = Array.isArray(etude.measures) ? etude.measures : [];
  const barCount = measures.length;

  // 1. Plan bar count, key & meter compliance
  const expectedBars = constraints?.expectedBarCount;
  const barCountMatch = expectedBars === undefined || barCount === expectedBars;
  if (!barCountMatch) {
    hardFailures.push(
      `Exact bar count mismatch: expected ${expectedBars} bars, received ${barCount}.`,
    );
    score -= 30;
  }

  if (
    constraints?.expectedKeySignature &&
    normalizeKeySignature(etude.keySignature) !==
      normalizeKeySignature(constraints.expectedKeySignature)
  ) {
    hardFailures.push(
      `Key signature mismatch: expected ${constraints.expectedKeySignature}, got ${etude.keySignature}.`,
    );
    score -= 18;
  }

  if (
    constraints?.expectedTimeSignature &&
    (etude.timeSignature.beats !== constraints.expectedTimeSignature.beats ||
      etude.timeSignature.beatValue !== constraints.expectedTimeSignature.beatValue)
  ) {
    hardFailures.push(
      `Time signature mismatch: expected ${constraints.expectedTimeSignature.beats}/${constraints.expectedTimeSignature.beatValue}, got ${etude.timeSignature.beats}/${etude.timeSignature.beatValue}.`,
    );
    score -= 15;
  }

  // 2. Harmony diversity & anti-monotony bar signatures
  const harmonySet = new Set<string>();
  const barSignatures: string[] = [];
  let maxConsecutiveIdenticalBars = 1;
  let currentIdenticalRun = 1;

  let doubleStopCount = 0;
  let crossedDoubleStopCount = 0;
  let shiftCount = 0;
  let dynamicCount = 0;

  let prevPos: number | null = null;
  let prevDsPair: [PitchSpec, PitchSpec] | null = null;

  for (let mIdx = 0; mIdx < barCount; mIdx += 1) {
    const m = measures[mIdx];
    if (m.harmony && m.harmony.trim()) {
      harmonySet.add(m.harmony.trim());
    }
    const sig = m.events
      .map((ev) =>
        ev.isRest
          ? `R:${ev.duration}${ev.dotted ? '.' : ''}`
          : `${ev.pitches.map((p) => p.midi).join('+')}:${ev.duration}${ev.dotted ? '.' : ''}`,
      )
      .join(' ');
    if (mIdx > 0 && sig === barSignatures[mIdx - 1]) {
      currentIdenticalRun += 1;
      if (currentIdenticalRun > maxConsecutiveIdenticalBars) {
        maxConsecutiveIdenticalBars = currentIdenticalRun;
      }
    } else {
      currentIdenticalRun = 1;
    }
    barSignatures.push(sig);

    for (const ev of m.events) {
      if (ev.dynamic) dynamicCount += 1;
      if (ev.isRest || ev.pitches.length === 0) {
        prevDsPair = null;
        continue;
      }

      const allOpen = ev.pitches.every((p) => p.finger === 0);
      const pos = ev.position ?? ev.shift?.toPosition;
      if (!allOpen && pos !== undefined) {
        if (prevPos !== null && pos !== prevPos) {
          shiftCount += 1;
        }
        prevPos = pos;
      } else if (ev.shift) {
        shiftCount += 1;
      }

      if (ev.pitches.length >= 2) {
        doubleStopCount += 1;
        if (ev.pitches.length === 2) {
          const [p0, p1] = ev.pitches;
          const x0 = p0.midi - OPEN_MIDI_BY_STRING[p0.string];
          const x1 = p1.midi - OPEN_MIDI_BY_STRING[p1.string];
          const isTrueCrossedFinger =
            (p0.finger > 0 && p1.finger > 0 && x0 > x1 && p0.finger > p1.finger) ||
            Boolean(ev.crossingType) ||
            Boolean(p0.crossed || p1.crossed) ||
            Boolean(
              prevDsPair &&
                ((prevDsPair[0].finger > 0 && prevDsPair[0].finger === p1.finger) ||
                  (prevDsPair[1].finger > 0 && prevDsPair[1].finger === p0.finger)),
            );
          if (isTrueCrossedFinger) {
            crossedDoubleStopCount += 1;
          }
          prevDsPair = [p0, p1];
        } else {
          prevDsPair = null;
        }
      } else {
        prevDsPair = null;
      }
    }
  }

  const distinctHarmonies = harmonySet.size;
  const uniqueBarPatterns = new Set(barSignatures).size;

  if (barCount >= 8) {
    if (distinctHarmonies > 0 && distinctHarmonies < 4) {
      critiques.push(
        `Harmonic motion is too static (${distinctHarmonies} distinct harmonies; aim for >= 4 chord changes across ${barCount} bars).`,
      );
      score -= 10;
    }
    if (maxConsecutiveIdenticalBars >= 3 || uniqueBarPatterns < Math.max(3, Math.floor(barCount * 0.45))) {
      critiques.push(
        `Anti-monotony warning: ${uniqueBarPatterns}/${barCount} unique bars (max ${maxConsecutiveIdenticalBars} identical in a row) — add phrase development and rhythmic variety.`,
      );
      score -= 15;
    }
    if (dynamicCount < 2) {
      critiques.push(`Add purposeful dynamic shaping (>= 2 dynamics; found ${dynamicCount}).`);
      score -= 6;
    }
  }

  // 3. Cadence resolution on final bar beat 1
  const keyInfo = getKeyInfo(etude.keySignature);
  let cadenceResolvesToTonic = true;
  if (barCount >= 4) {
    const finalBar = measures[barCount - 1];
    const firstPitchedFinal = finalBar?.events.find((ev) => !ev.isRest && ev.pitches.length > 0);
    const hasTonic = Boolean(
      firstPitchedFinal?.pitches.some((p) => ((p.midi % 12) + 12) % 12 === keyInfo.tonicPc),
    );
    cadenceResolvesToTonic = hasTonic;
    if (!hasTonic) {
      critiques.push(
        `Final measure beat 1 does not resolve to tonic ${keyInfo.keySignature} — close on a beat-1 tonic arrival.`,
      );
      score -= 14;
    }
  }

  // 4. Skill & recovery plan fidelity
  const effectiveSkill = constraints?.skillId ?? etude.skillId;
  const effectiveMaxPos = constraints?.maxPosition ?? Math.max(...getLevelRange(etude.difficulty).allowedPositions);

  if (constraints?.forbidDoubleStops && doubleStopCount > 0) {
    hardFailures.push(
      `Left-hand recovery / single-line plan forbids double stops, but found ${doubleStopCount}.`,
    );
    score -= 25;
  }

  if (barCount >= 4 && effectiveSkill === 'crossed_double_stops' && !constraints?.forbidDoubleStops) {
    if (crossedDoubleStopCount < 2) {
      hardFailures.push(
        `Crossed-finger double-stop study needs genuine crossed stops/swaps (found ${crossedDoubleStopCount}).`,
      );
      score -= 22;
    }
  } else if (
    barCount >= 4 &&
    effectiveSkill === 'double_stops' &&
    !constraints?.forbidDoubleStops &&
    etude.difficulty >= 3 &&
    doubleStopCount < Math.max(4, Math.floor(barCount * 0.5))
  ) {
    critiques.push(
      `Double-stop study has too few double stops (${doubleStopCount} across ${barCount} bars).`,
    );
    score -= 14;
  } else if (
    barCount >= 6 &&
    effectiveSkill === 'shifting' &&
    effectiveMaxPos >= 2 &&
    shiftCount === 0
  ) {
    critiques.push(
      `Shifting study stayed in 1st position throughout — weave clean expressive shifts up to position ${Math.min(effectiveMaxPos, 3)}+.`,
    );
    score -= 14;
  }

  // 5. Simulated bow-parity check (flags fast 16th-note same-direction forced retakes)
  let bowParityViolations = 0;
  const flat = flattenEvents(measures);
  const slurEndByStart = new Map<number, number>();
  const indexLookup = new Map<string, number>();
  for (const ref of flat) {
    indexLookup.set(`${ref.measureIndex}:${ref.eventIndex}`, ref.flatIndex);
  }
  for (const s of etude.slurs ?? []) {
    const sf = indexLookup.get(`${s.startMeasure}:${s.startEvent}`);
    const ef = indexLookup.get(`${s.endMeasure}:${s.endEvent}`);
    if (sf !== undefined && ef !== undefined && ef > sf) {
      slurEndByStart.set(sf, ef);
    }
  }

  let simulatedBow: BowDirection = 'down';
  let activeSlurEnd = -1;
  let prevWasFast16 = false;
  for (let i = 0; i < flat.length; i += 1) {
    const ev = flat[i].event;
    if (ev.isRest || ev.pitches.length === 0) {
      prevWasFast16 = false;
      activeSlurEnd = -1;
      continue;
    }
    const prevStrokeDir: BowDirection = simulatedBow;
    const insideSlur = i <= activeSlurEnd;
    if (!insideSlur) {
      if (i > 0) {
        simulatedBow = prevStrokeDir === 'down' ? 'up' : 'down';
      }
      const slurEnd = slurEndByStart.get(i);
      if (slurEnd !== undefined) {
        activeSlurEnd = slurEnd;
      }
    }
    if (ev.bowing && i === 0) {
      simulatedBow = ev.bowing;
    } else if (ev.bowing && i > 0 && !insideSlur) {
      if (ev.bowing === prevStrokeDir && prevWasFast16 && etude.tempoBpm >= 80) {
        bowParityViolations += 1;
      }
      simulatedBow = ev.bowing;
    }
    prevWasFast16 = ev.duration === '16' && !ev.dotted;
  }
  if (bowParityViolations > 0) {
    critiques.push(
      `Detected ${bowParityViolations} awkward fast 16th-note same-direction bow retake(s) — balance stroke counts per bar.`,
    );
    score -= Math.min(12, bowParityViolations * 4);
  }

  // 6. Composer name leak check
  const hasForbiddenComposerName = Boolean(
    constraints?.forbidHistoricalComposerNames &&
      (hasHistoricalComposerName(etude.title) || hasHistoricalComposerName(etude.subtitle)),
  );
  if (hasForbiddenComposerName) {
    critiques.push('Title/subtitle contained a historical composer name.');
    score -= 6;
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: clampedScore,
    passed: hardFailures.length === 0 && clampedScore >= 62,
    hardFailures,
    critiques,
    metrics: {
      barCountMatch,
      distinctHarmonies,
      cadenceResolvesToTonic,
      crossedDoubleStopCount,
      doubleStopCount,
      shiftCount,
      uniqueBarPatterns,
      bowParityViolations,
      hasForbiddenComposerName,
    },
  };
}

/* ============================================================================
 * Public API: `validateEtude` (Pure Inspection)
 * ========================================================================== */

/**
 * Validates a canonical `Etude` across all pedagogical & biomechanical passes
 * without mutating the input.
 */
export function validateEtude(
  etude: Etude,
  constraints?: ValidationConstraints,
): ValidationReport {
  const issues = runValidationChecks(etude, constraints);
  const valid = !issues.some((i) => i.severity === 'error');
  const quality = constraints ? evaluateMusicalQuality(etude, constraints) : undefined;
  return {
    valid,
    repaired: false,
    etude,
    issues,
    destructiveRepairCount: 0,
    ...(quality ? { quality } : {}),
  };
}

/* ============================================================================
 * Public API: `validateAndRepairEtude` (5-Pass Deterministic Repair Firewall)
 * ========================================================================== */

function createMinimalEmptyEtude(): Etude {
  return {
    id: `etude_${Date.now()}`,
    title: 'Untitled Study',
    style: 'kreutzer_polo',
    skillId: 'bowing',
    difficulty: 4,
    keySignature: 'G',
    timeSignature: { beats: 4, beatValue: 4 },
    tempoBpm: 88,
    tempoMarking: 'Moderato',
    measures: [],
    slurs: [],
    hairpins: [],
    physicalLoad: 'low',
    lhStrain: 2,
    rhStrain: 2,
    coachingNote: 'Focus on smooth bow contact and relaxed left-hand balance.',
    practiceFocus: [],
    source: 'llm',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Hydrates, validates, and deterministically repairs raw or LLM-generated etude JSON
 * across all 5 biomechanical passes plus optional Pass-6 plan & musicality evaluation.
 */
export function validateAndRepairEtude(
  rawEtude: unknown,
  constraints?: ValidationConstraints,
): {
  etude: Etude;
  report: ValidationReport;
  repaired: boolean;
  valid: boolean;
  issues: ValidationIssue[];
  destructiveRepairCount: number;
  quality?: MusicalQualityReport;
} {
  const repairIssues: ValidationIssue[] = [];
  let repaired = false;

  const markRepaired = (
    code: ViolationCode | string,
    message: string,
    measureIndex?: number,
    eventIndex?: number,
  ): void => {
    repaired = true;
    repairIssues.push({
      severity: 'repaired',
      code,
      measureIndex,
      eventIndex,
      message,
    });
  };

  // Guard against null / non-object / empty measures
  if (!rawEtude || typeof rawEtude !== 'object') {
    const empty = createMinimalEmptyEtude();
    const errIssue: ValidationIssue = {
      severity: 'error',
      code: 'ERR_EMPTY_ETUDE',
      message: 'Input etude payload is not a valid object.',
    };
    const report: ValidationReport = {
      valid: false,
      repaired: false,
      etude: empty,
      issues: [errIssue],
      destructiveRepairCount: 0,
    };
    return {
      etude: empty,
      report,
      repaired: false,
      valid: false,
      issues: report.issues,
      destructiveRepairCount: 0,
    };
  }

  const raw = rawEtude as Record<string, unknown>;
  if (!Array.isArray(raw.measures) || raw.measures.length === 0) {
    const empty = createMinimalEmptyEtude();
    const errIssue: ValidationIssue = {
      severity: 'error',
      code: 'ERR_EMPTY_ETUDE',
      message: 'Etude has zero measures.',
    };
    const report: ValidationReport = {
      valid: false,
      repaired: false,
      etude: empty,
      issues: [errIssue],
      destructiveRepairCount: 0,
    };
    return {
      etude: empty,
      report,
      repaired: false,
      valid: false,
      issues: report.issues,
      destructiveRepairCount: 0,
    };
  }

  // Deep clone to ensure caller object is never mutated
  const src = cloneEtude(raw as unknown as Etude);

  /* --------------------------------------------------------------------------
   * PASS 1: Structural & Pitch Normalization
   * ------------------------------------------------------------------------ */
  const { skillId, changed: skillChanged } = normalizeSkillId((raw as Record<string, unknown>).skillId);
  if (skillChanged) {
    markRepaired(
      'NORMALIZE_SKILL_ID',
      `Normalized skillId "${String(raw.skillId)}" -> "${skillId}".`,
    );
  }

  let secondarySkills: SkillId[] | undefined;
  if (Array.isArray(src.secondarySkills)) {
    const normalizedSec: SkillId[] = [];
    for (const s of src.secondarySkills) {
      const res = normalizeSkillId(s);
      if (res.changed) {
        markRepaired('NORMALIZE_SKILL_ID', `Normalized secondary skill "${String(s)}" -> "${res.skillId}".`);
      }
      if (!normalizedSec.includes(res.skillId)) normalizedSec.push(res.skillId);
    }
    secondarySkills = normalizedSec;
  }

  // Key signature normalization
  let keySignature = typeof src.keySignature === 'string' ? src.keySignature : '';
  if (!isValidKeySignature(keySignature)) {
    const normKey = normalizeKeySignature(keySignature);
    const fixedKey = normKey ?? 'G';
    markRepaired(
      'ERR_INVALID_KEY_SIGNATURE',
      `Normalized invalid keySignature "${String(src.keySignature)}" -> "${fixedKey}".`,
    );
    keySignature = fixedKey;
  }

  // Time signature normalization
  let timeSignature: TimeSignature = { beats: 4, beatValue: 4 };
  if (
    src.timeSignature &&
    typeof src.timeSignature === 'object' &&
    VALID_BEATS.has(src.timeSignature.beats) &&
    VALID_BEAT_VALUES.has(src.timeSignature.beatValue)
  ) {
    timeSignature = {
      beats: src.timeSignature.beats,
      beatValue: src.timeSignature.beatValue,
    };
  } else {
    markRepaired('NORMALIZE_TIME_SIG', 'Replaced invalid timeSignature with 4/4.');
  }

  const rawDiff = typeof src.difficulty === 'number' && Number.isFinite(src.difficulty) ? src.difficulty : 4;
  const difficulty = Math.max(1, Math.min(10, Number(rawDiff.toFixed(2))));
  if (difficulty !== src.difficulty) {
    markRepaired('NORMALIZE_DIFFICULTY', `Clamped difficulty to ${difficulty}.`);
  }

  const rawTempo = typeof src.tempoBpm === 'number' && Number.isFinite(src.tempoBpm) ? src.tempoBpm : 88;
  const tempoBpm = Math.max(40, Math.min(208, Math.round(rawTempo)));
  if (tempoBpm !== src.tempoBpm) {
    markRepaired('NORMALIZE_TEMPO', `Clamped tempoBpm to ${tempoBpm}.`);
  }

  const { levelRange, spanScale } = resolveEffectiveLevelRange(difficulty, constraints);
  const keyInfo = getKeyInfo(keySignature);
  const defaultTonicMidi = 60 + keyInfo.tonicPc; // Middle register tonic (e.g. G4=67, D4=62)

  const style: EtudeStyle =
    typeof src.style === 'string' && VALID_STYLES.has(src.style) ? src.style : 'kreutzer_polo';
  const physicalLoad: PhysicalLoad =
    typeof src.physicalLoad === 'string' && VALID_LOADS.has(src.physicalLoad)
      ? src.physicalLoad
      : skillId === 'crossed_double_stops' || skillId === 'double_stops'
        ? 'high'
        : 'medium';

  let cleanTitle =
    typeof src.title === 'string' && src.title.trim().length > 0
      ? src.title.trim()
      : `Conditioning Study in ${keySignature}`;
  let cleanSubtitle = typeof src.subtitle === 'string' && src.subtitle.trim().length > 0
    ? src.subtitle.trim()
    : undefined;

  if (constraints?.forbidHistoricalComposerNames) {
    if (hasHistoricalComposerName(cleanTitle)) {
      const stripped = stripHistoricalComposerNames(cleanTitle);
      cleanTitle = stripped || `Conditioning Study in ${keySignature}`;
      markRepaired(
        'WARN_COMPOSER_NAME_STRIPPED',
        `Removed historical composer name from Studio title -> "${cleanTitle}".`,
      );
    }
    if (cleanSubtitle && hasHistoricalComposerName(cleanSubtitle)) {
      const strippedSub = stripHistoricalComposerNames(cleanSubtitle);
      cleanSubtitle = strippedSub || undefined;
      markRepaired(
        'WARN_COMPOSER_NAME_STRIPPED',
        `Removed historical composer name from Studio subtitle.`,
      );
    }
  }

  const etude: Etude = {
    id: typeof src.id === 'string' && src.id.trim().length > 0 ? src.id : `etude_${Date.now()}`,
    title: cleanTitle,
    ...(cleanSubtitle ? { subtitle: cleanSubtitle } : {}),
    style,
    skillId,
    ...(secondarySkills ? { secondarySkills } : {}),
    ...(src.archetypeId ? { archetypeId: String(src.archetypeId) } : {}),
    ...(src.bowingPatternId ? { bowingPatternId: String(src.bowingPatternId) } : {}),
    difficulty,
    keySignature,
    timeSignature,
    tempoBpm,
    tempoMarking:
      typeof src.tempoMarking === 'string' && src.tempoMarking.trim().length > 0
        ? src.tempoMarking
        : 'Moderato',
    measures: [],
    slurs: Array.isArray(src.slurs) ? src.slurs.map((s) => ({ ...s })) : [],
    hairpins: Array.isArray(src.hairpins) ? src.hairpins.map((h) => ({ ...h })) : [],
    physicalLoad,
    lhStrain: clampStrain(src.lhStrain, physicalLoad === 'high' ? 4 : 2),
    rhStrain: clampStrain(src.rhStrain, 2),
    coachingNote:
      typeof src.coachingNote === 'string' && src.coachingNote.trim().length > 0
        ? src.coachingNote
        : 'Keep the left hand balanced and listen for resonant open-string overtones.',
    practiceFocus: Array.isArray(src.practiceFocus)
      ? src.practiceFocus.filter((x): x is string => typeof x === 'string')
      : [],
    ...(src.blueprint && typeof src.blueprint === 'object' ? { blueprint: { ...src.blueprint } } : {}),
    source:
      src.source === 'llm'
        ? 'llm'
        : src.source === 'reference'
          ? 'reference'
          : 'algorithmic',
    ...(typeof src.seed === 'number' ? { seed: src.seed } : {}),
    ...(src.llmMeta ? { llmMeta: { ...src.llmMeta } } : {}),
    createdAt:
      typeof src.createdAt === 'string' && src.createdAt.length > 0
        ? src.createdAt
        : new Date().toISOString(),
  };

  // Normalize measures and events
  const capacity = measureCapacityTicks(timeSignature);

  for (let mIdx = 0; mIdx < src.measures.length; mIdx++) {
    const rawM = src.measures[mIdx];
    const rawEvents = Array.isArray(rawM?.events) ? rawM.events : [];
    const normEvents: VoiceEvent[] = [];

    for (let eIdx = 0; eIdx < rawEvents.length; eIdx++) {
      const rawEv = rawEvents[eIdx];
      if (!rawEv || typeof rawEv !== 'object') continue;

      let dur: BaseDuration = 'q';
      if (typeof rawEv.duration === 'string' && VALID_DURATIONS.has(rawEv.duration)) {
        dur = rawEv.duration as BaseDuration;
      } else {
        markRepaired('NORMALIZE_DURATION', `Replaced invalid duration "${String(rawEv.duration)}" with "q".`, mIdx, eIdx);
      }

      let dotted = Boolean(rawEv.dotted);
      if (dur === '16' && dotted) {
        dotted = false;
        markRepaired('NORMALIZE_DURATION', 'Removed illegal dot from 16th note.', mIdx, eIdx);
      }

      const rawPitches = Array.isArray(rawEv.pitches) ? rawEv.pitches : [];
      const isRest = Boolean(rawEv.isRest) || rawPitches.length === 0;

      const normPitches: PitchSpec[] = [];
      if (!isRest) {
        for (const rawP of rawPitches) {
          if (!rawP || typeof rawP !== 'object') continue;

          const parsedFromVex = typeof rawP.vexKey === 'string' ? vexKeyToMidi(rawP.vexKey) : NaN;
          let midi: number;
          let vexKey: string;

          if (Number.isFinite(parsedFromVex)) {
            midi = parsedFromVex;
            vexKey = rawP.vexKey.trim().toLowerCase();
            if (rawP.midi !== midi) {
              markRepaired('SYNC_MIDI', `Synced MIDI ${rawP.midi} -> ${midi} from vexKey "${vexKey}".`, mIdx, eIdx);
            }
          } else if (typeof rawP.midi === 'number' && Number.isFinite(rawP.midi)) {
            midi = Math.round(rawP.midi);
            vexKey = midiToVexKey(midi, keySignature);
            markRepaired('SYNC_VEXKEY', `Derived vexKey "${vexKey}" from MIDI ${midi}.`, mIdx, eIdx);
          } else {
            midi = defaultTonicMidi;
            vexKey = midiToVexKey(midi, keySignature);
            markRepaired('ERR_OUT_OF_RANGE', `Replaced unreadable pitch with tonic ${vexKey}.`, mIdx, eIdx);
          }

          if (midi < MIN_VIOLIN_MIDI || midi > levelRange.maxMidi) {
            const clamped = Math.max(MIN_VIOLIN_MIDI, Math.min(levelRange.maxMidi, midi));
            // Preserve pitch class when folding octave if possible
            let folded = midi;
            while (folded < MIN_VIOLIN_MIDI) folded += 12;
            while (folded > levelRange.maxMidi) folded -= 12;
            const targetMidi =
              folded >= MIN_VIOLIN_MIDI && folded <= levelRange.maxMidi ? folded : clamped;
            markRepaired(
              'ERR_OUT_OF_RANGE',
              `Adjusted out-of-range pitch ${vexKey} (MIDI ${midi}) -> MIDI ${targetMidi}.`,
              mIdx,
              eIdx,
            );
            midi = targetMidi;
            vexKey = midiToVexKey(midi, keySignature);
          }

          let str = normalizeViolinString(rawP.string);
          let finger = normalizeFinger(rawP.finger);
          if (!str || finger === null) {
            const placement = findBestStringAndFinger(midi, rawEv.position ?? 1, str ?? undefined);
            if (!str) {
              str = placement.string;
              markRepaired('ASSIGN_STRING', `Assigned string ${str} for ${vexKey}.`, mIdx, eIdx);
            }
            if (finger === null) {
              finger = placement.finger;
              markRepaired('ASSIGN_FINGER', `Assigned finger ${finger} for ${vexKey}.`, mIdx, eIdx);
            }
          }

          const spec: PitchSpec = {
            vexKey,
            midi,
            string: str,
            finger,
            ...(rawP.extension === 'high' || rawP.extension === 'low' ? { extension: rawP.extension } : {}),
            ...(rawP.crossed ? { crossed: true } : {}),
            ...(rawP.explicitFingering ? { explicitFingering: true } : {}),
            ...(rawP.tieToNext ? { tieToNext: true } : {}),
            ...(rawP.shiftFromFinger !== undefined && normalizeFinger(rawP.shiftFromFinger) !== null
              ? { shiftFromFinger: normalizeFinger(rawP.shiftFromFinger)! }
              : {}),
          };
          normPitches.push(spec);
        }

        // Sort pitches low-to-high by MIDI, then by string index
        if (normPitches.length >= 2) {
          const wasUnsorted = normPitches.some((p, i) => {
            if (i === 0) return false;
            const prev = normPitches[i - 1];
            return (
              p.midi < prev.midi ||
              (p.midi === prev.midi && STRING_TO_INDEX[p.string] < STRING_TO_INDEX[prev.string])
            );
          });
          if (wasUnsorted) {
            normPitches.sort((a, b) =>
              a.midi !== b.midi ? a.midi - b.midi : STRING_TO_INDEX[a.string] - STRING_TO_INDEX[b.string],
            );
            markRepaired('ERR_INVERTED_DS', 'Sorted chord pitches lowest-to-highest.', mIdx, eIdx);
          }
        }

        // Collapse >2 simultaneous pitches (unless valid final tonic 3-note chord)
        const isFinalMeasure = mIdx === src.measures.length - 1;
        const isLastPitched = rawEvents
          .slice(eIdx + 1)
          .every((later) => !later || later.isRest || !Array.isArray(later.pitches) || later.pitches.length === 0);

        if (normPitches.length > 3 || (normPitches.length === 3 && (!isFinalMeasure || !isLastPitched))) {
          const reduced = [normPitches[0], normPitches[normPitches.length - 1]];
          normPitches.length = 0;
          normPitches.push(...reduced);
          markRepaired('ERR_NON_ADJACENT_DS', 'Collapsed multi-note chord to 2-note double stop.', mIdx, eIdx);
        }
      }

      const ev: VoiceEvent = {
        index: normEvents.length,
        ...(isRest ? { isRest: true } : {}),
        pitches: isRest ? [] : normPitches,
        duration: dur,
        ...(dotted ? { dotted: true } : {}),
        ...(typeof rawEv.bowing === 'string' && VALID_BOWINGS.has(rawEv.bowing)
          ? { bowing: rawEv.bowing as BowDirection }
          : {}),
        ...(typeof rawEv.articulation === 'string' && VALID_ARTICULATIONS.has(rawEv.articulation)
          ? { articulation: rawEv.articulation as ArticulationType }
          : {}),
        ...(typeof rawEv.position === 'number' && Number.isFinite(rawEv.position)
          ? { position: rawEv.position }
          : {}),
        ...(rawEv.shift && typeof rawEv.shift === 'object' ? { shift: { ...rawEv.shift } } : {}),
        ...(rawEv.crossingType ? { crossingType: rawEv.crossingType } : {}),
        ...(rawEv.isAnchorHeld ? { isAnchorHeld: rawEv.isAnchorHeld } : {}),
        ...(typeof rawEv.dynamic === 'string' && VALID_DYNAMICS.has(rawEv.dynamic)
          ? { dynamic: rawEv.dynamic as DynamicMark }
          : {}),
        ...(typeof rawEv.stringDirective === 'string' && rawEv.stringDirective.trim().length > 0
          ? { stringDirective: rawEv.stringDirective }
          : {}),
        ...(rawEv.breakBeam ? { breakBeam: true } : {}),
        ...(typeof rawEv.expressionText === 'string' && rawEv.expressionText.trim().length > 0
          ? { expressionText: rawEv.expressionText }
          : {}),
      };

      // Flag stripped invalid dynamic/bowing/articulation
      if (rawEv.dynamic !== undefined && ev.dynamic === undefined) {
        markRepaired('NORMALIZE_DYNAMIC', `Removed invalid dynamic "${String(rawEv.dynamic)}".`, mIdx, eIdx);
      }
      if (rawEv.bowing !== undefined && ev.bowing === undefined) {
        markRepaired('NORMALIZE_BOWING', `Removed invalid bowing "${String(rawEv.bowing)}".`, mIdx, eIdx);
      }
      if (rawEv.articulation !== undefined && ev.articulation === undefined) {
        markRepaired('NORMALIZE_ARTICULATION', `Removed invalid articulation "${String(rawEv.articulation)}".`, mIdx, eIdx);
      }

      normEvents.push(ev);
    }

    etude.measures.push({
      index: mIdx,
      events: normEvents,
      ...(typeof rawM?.harmony === 'string' && rawM.harmony.trim().length > 0
        ? { harmony: rawM.harmony }
        : {}),
    });
  }

  /* --------------------------------------------------------------------------
   * PASS 2: Exact 16th-Tick Bar Accounting & Deterministic Auto-Repair
   * ------------------------------------------------------------------------ */
  for (let mIdx = 0; mIdx < etude.measures.length; mIdx++) {
    const measure = etude.measures[mIdx];
    let totalTicks = measure.events.reduce(
      (sum, ev) => sum + durationToTicks(ev.duration, ev.dotted),
      0,
    );

    if (totalTicks === capacity) continue;

    if (totalTicks < capacity) {
      const deficit = capacity - totalTicks;
      const isFinalBar = mIdx === etude.measures.length - 1;
      const lastEv = measure.events[measure.events.length - 1];

      // On the final measure, prefer extending the final tonic note into a clean cadence duration
      if (isFinalBar && lastEv && !lastEv.isRest && lastEv.pitches.length > 0) {
        const lastTicks = durationToTicks(lastEv.duration, lastEv.dotted);
        const extendedToken = exactSingleTokenForTicks(lastTicks + deficit);
        if (extendedToken) {
          lastEv.duration = extendedToken.duration;
          if (extendedToken.dotted) lastEv.dotted = true;
          else delete lastEv.dotted;
          markRepaired(
            'WARN_CADENCE_REPAIRED',
            `Extended final measure tonic cadence from ${totalTicks} to ${capacity} ticks.`,
            mIdx,
            lastEv.index,
          );
          totalTicks = capacity;
        }
      }

      if (totalTicks < capacity) {
        const restTokens = ticksToDurationSequence(capacity - totalTicks);
        for (const tok of restTokens) {
          measure.events.push({
            index: measure.events.length,
            isRest: true,
            pitches: [],
            duration: tok.duration,
            ...(tok.dotted ? { dotted: true } : {}),
          });
        }
        markRepaired(
          'ERR_MEASURE_TICKS',
          `Padded under-filled measure ${mIdx + 1} (${totalTicks} -> ${capacity} ticks) with rests.`,
          mIdx,
        );
      }
    } else {
      // Over-filled measure: truncate overflow and snap boundary event to exact remaining ticks
      const trimmed: VoiceEvent[] = [];
      let acc = 0;
      for (const ev of measure.events) {
        const evTicks = durationToTicks(ev.duration, ev.dotted);
        if (acc + evTicks <= capacity) {
          trimmed.push(ev);
          acc += evTicks;
          if (acc === capacity) break;
        } else {
          const remaining = capacity - acc;
          if (remaining > 0) {
            const seq = ticksToDurationSequence(remaining);
            if (seq.length > 0) {
              const first = seq[0];
              ev.duration = first.duration;
              if (first.dotted) ev.dotted = true;
              else delete ev.dotted;
              trimmed.push(ev);
              acc += durationToTicks(first.duration, first.dotted);

              for (let k = 1; k < seq.length; k++) {
                const extra = seq[k];
                trimmed.push({
                  index: trimmed.length,
                  isRest: true,
                  pitches: [],
                  duration: extra.duration,
                  ...(extra.dotted ? { dotted: true } : {}),
                });
                acc += durationToTicks(extra.duration, extra.dotted);
              }
            }
          }
          break;
        }
      }
      measure.events = trimmed;
      markRepaired(
        'ERR_MEASURE_TICKS',
        `Trimmed over-filled measure ${mIdx + 1} (${totalTicks} -> ${capacity} ticks).`,
        mIdx,
      );
    }

    // Re-index measure events cleanly
    measure.events.forEach((ev, idx) => {
      ev.index = idx;
    });
  }

  /* --------------------------------------------------------------------------
   * PASS 3 & PASS 4: Violin Fingerboard, Shifts, Double Stops & Crossed Fingers
   * ------------------------------------------------------------------------ */
  let hasSeenPitched = false;
  let currentPos = 1;
  let prevPitchedTicks = 4;
  let prevPitchedWasOpen = false;
  let prevDs: {
    low: PitchSpec;
    high: PitchSpec;
    measureIndex: number;
    eventIndex: number;
    durSec: number;
  } | null = null;

  const allowedPosSet = new Set(levelRange.allowedPositions);
  const nearestAllowedPos = (pos: number): number => {
    let best = levelRange.allowedPositions[0] ?? 1;
    let bestDist = Infinity;
    for (const p of levelRange.allowedPositions) {
      const d = Math.abs(p - pos);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  };

  for (let mIdx = 0; mIdx < etude.measures.length; mIdx++) {
    const measure = etude.measures[mIdx];
    for (let eIdx = 0; eIdx < measure.events.length; eIdx++) {
      const ev = measure.events[eIdx];
      const evTicks = durationToTicks(ev.duration, ev.dotted);

      if (ev.isRest || ev.pitches.length === 0) {
        prevDs = null;
        continue;
      }

      // Clamp explicit position / shift to level-allowed position and safe shift velocity/distance
      const requestedPos = ev.position ?? ev.shift?.toPosition;
      if (requestedPos !== undefined) {
        let safePos = allowedPosSet.has(requestedPos) ? requestedPos : nearestAllowedPos(requestedPos);
        if (safePos !== requestedPos) {
          markRepaired(
            'ERR_OUT_OF_RANGE',
            `Clamped position ${requestedPos} -> ${safePos} for Level ${Math.round(difficulty)}.`,
            mIdx,
            eIdx,
          );
        }

        if (hasSeenPitched && safePos !== currentPos) {
          const anchorPrev = getPositionBounds(currentPos).canonicalF1;
          const anchorNext = getPositionBounds(safePos).canonicalF1;
          const shiftSt = Math.abs(anchorNext - anchorPrev);
          const maxShift =
            Math.round(difficulty) === 2 && prevPitchedWasOpen
              ? Math.max(levelRange.maxShiftSemitones, 5)
              : levelRange.maxShiftSemitones;
          const prevDurSec = ticksToSec(prevPitchedTicks, tempoBpm);
          const velocity = shiftSt / Math.max(prevDurSec, 0.08);
          const maxVel = prevPitchedWasOpen
            ? levelRange.maxShiftVelocityStPerSec * 1.5
            : levelRange.maxShiftVelocityStPerSec;

          if (shiftSt > maxShift || velocity > maxVel + 1e-6) {
            // Find closest allowed position that respects both distance and velocity
            let bestSafe = currentPos;
            let bestDistToTarget = Math.abs(currentPos - safePos);
            for (const candPos of levelRange.allowedPositions) {
              const candSt = Math.abs(getPositionBounds(candPos).canonicalF1 - anchorPrev);
              const candVel = candSt / Math.max(prevDurSec, 0.08);
              if (candSt <= maxShift && candVel <= maxVel + 1e-6) {
                const distToTarget = Math.abs(candPos - safePos);
                if (distToTarget < bestDistToTarget) {
                  bestDistToTarget = distToTarget;
                  bestSafe = candPos;
                }
              }
            }
            const errCode: ViolationCode = shiftSt > maxShift ? 'ERR_SHIFT_TOO_FAR' : 'ERR_SHIFT_TOO_FAST';
            markRepaired(
              errCode,
              `Adjusted shift target pos ${safePos} -> ${bestSafe} to respect L${Math.round(difficulty)} shift limit.`,
              mIdx,
              eIdx,
            );
            safePos = bestSafe;
          }
        }

        if (ev.position !== undefined) ev.position = safePos;
        if (ev.shift) {
          if (safePos === currentPos && hasSeenPitched) {
            delete ev.shift;
          } else {
            ev.shift.toPosition = safePos;
          }
        }
        currentPos = safePos;
        hasSeenPitched = true;
      } else if (!hasSeenPitched) {
        currentPos = 1;
        hasSeenPitched = true;
      }

      // Single-note Pass 3 repair
      if (ev.pitches.length === 1) {
        const p = ev.pitches[0];
        const openMidi = OPEN_MIDI_BY_STRING[p.string];
        const x = p.midi - openMidi;
        const maxPosOffset = getPositionBounds(levelRange.maxPosByString[p.string]).maxOffset;
        const hardStringMax = Math.min(MAX_OFFSET_BY_STRING[p.string], maxPosOffset);

        if (x < 0 || x > hardStringMax) {
          const placed = findBestStringAndFinger(p.midi, currentPos);
          p.string = placed.string;
          p.finger = placed.finger;
          if (placed.extension) p.extension = placed.extension;
          else delete p.extension;
          markRepaired(
            'ERR_OUT_OF_RANGE',
            `Reassigned ${p.vexKey} to playable ${p.string} string (finger ${p.finger}).`,
            mIdx,
            eIdx,
          );
        } else if ((x === 0) !== (p.finger === 0)) {
          if (x === 0) {
            p.finger = 0;
          } else {
            const placed = findBestStringAndFinger(p.midi, currentPos, p.string);
            p.string = placed.string;
            p.finger = placed.finger;
          }
          markRepaired(
            'ERR_OPEN_FINGER_MISMATCH',
            `Fixed open-string finger mismatch on ${p.vexKey} (${p.string} string, finger ${p.finger}).`,
            mIdx,
            eIdx,
          );
        }
        prevDs = null;
      } else if (constraints?.forbidDoubleStops && ev.pitches.length >= 2) {
        // Active left-hand recovery / single-line guardrail: collapse forbidden double stop to upper melodic voice
        const top = ev.pitches[ev.pitches.length - 1];
        const placed = findBestStringAndFinger(top.midi, currentPos);
        ev.pitches = [
          {
            vexKey: midiToVexKey(top.midi, keySignature),
            midi: top.midi,
            string: placed.string,
            finger: placed.finger,
            ...(top.tieToNext ? { tieToNext: true } : {}),
          },
        ];
        delete ev.crossingType;
        delete ev.isAnchorHeld;
        markRepaired(
          'ERR_FORBIDDEN_DOUBLE_STOP',
          `Collapsed forbidden double stop to single note ${ev.pitches[0].vexKey} under single-line recovery guardrail.`,
          mIdx,
          eIdx,
        );
        prevDs = null;
      } else if (ev.pitches.length === 2) {
        // Double-stop Pass 3 & Pass 4 validation + deterministic repair
        const [p0, p1] = ev.pitches;
        const dsCheck = checkDoubleStopPair(p0, p1, difficulty, levelRange, spanScale);
        let transitionErrs: Array<{ code: ViolationCode; message: string }> = [];

        if (dsCheck.errors.length === 0 && prevDs) {
          const s0 = STRING_TO_INDEX[p0.string];
          const s1 = STRING_TO_INDEX[p1.string];
          const curLow = s0 < s1 ? p0 : p1;
          const curHigh = s0 < s1 ? p1 : p0;
          const slurred = isPairSlurred(
            etude.slurs,
            prevDs.measureIndex,
            prevDs.eventIndex,
            mIdx,
            eIdx,
          );
          transitionErrs = checkDoubleStopTransition(
            prevDs.low,
            prevDs.high,
            curLow,
            curHigh,
            prevDs.durSec,
            slurred,
            difficulty,
          );
        }

        if (dsCheck.errors.length > 0 || transitionErrs.length > 0) {
          const primaryCode = (dsCheck.errors[0] ?? transitionErrs[0]).code;
          const slurredWithPrev = prevDs
            ? isPairSlurred(etude.slurs, prevDs.measureIndex, prevDs.eventIndex, mIdx, eIdx)
            : false;

          const repairedPair = findValidDoubleStopRealization(
            p0.midi,
            p1.midi,
            difficulty,
            levelRange,
            currentPos,
            keySignature,
            prevDs
              ? {
                  low: prevDs.low,
                  high: prevDs.high,
                  prevDurSec: prevDs.durSec,
                  isSlurred: slurredWithPrev,
                }
              : undefined,
            spanScale,
          );

          if (repairedPair) {
            // Preserve crossed, explicitFingering & tieToNext metadata when applicable
            if (p0.crossed) repairedPair[0].crossed = true;
            if (p1.crossed) repairedPair[1].crossed = true;
            if (p0.explicitFingering) repairedPair[0].explicitFingering = true;
            if (p1.explicitFingering) repairedPair[1].explicitFingering = true;
            if (p0.tieToNext && repairedPair[0].midi === p0.midi) repairedPair[0].tieToNext = true;
            if (p1.tieToNext && repairedPair[1].midi === p1.midi) repairedPair[1].tieToNext = true;
            ev.pitches = [repairedPair[0], repairedPair[1]];
            markRepaired(
              primaryCode,
              `Repaired double stop -> ${repairedPair[0].vexKey}(${repairedPair[0].string}:${repairedPair[0].finger}) + ${repairedPair[1].vexKey}(${repairedPair[1].string}:${repairedPair[1].finger}).`,
              mIdx,
              eIdx,
            );
          } else {
            // Fallback: keep upper melodic pitch as clean single note
            const upperMidi = Math.max(p0.midi, p1.midi);
            const placed = findBestStringAndFinger(upperMidi, currentPos);
            ev.pitches = [
              {
                vexKey: midiToVexKey(upperMidi, keySignature),
                midi: upperMidi,
                string: placed.string,
                finger: placed.finger,
              },
            ];
            markRepaired(
              primaryCode,
              `Reduced unplayable double stop to single note ${ev.pitches[0].vexKey}.`,
              mIdx,
              eIdx,
            );
          }
        }

        if (ev.pitches.length === 2) {
          const [rp0, rp1] = ev.pitches;
          const rs0 = STRING_TO_INDEX[rp0.string];
          const rs1 = STRING_TO_INDEX[rp1.string];
          prevDs = {
            low: rs0 < rs1 ? rp0 : rp1,
            high: rs0 < rs1 ? rp1 : rp0,
            measureIndex: mIdx,
            eventIndex: eIdx,
            durSec: ticksToSec(evTicks, tempoBpm),
          };
        } else {
          prevDs = null;
        }
      } else if (ev.pitches.length === 3) {
        // Validate 3-note final tonic chord: ensure 3 consecutive strings G-D-A or D-A-E
        const validTriple =
          STRING_TO_INDEX[ev.pitches[1].string] - STRING_TO_INDEX[ev.pitches[0].string] === 1 &&
          STRING_TO_INDEX[ev.pitches[2].string] - STRING_TO_INDEX[ev.pitches[1].string] === 1 &&
          ev.pitches.every((p) => {
            const x = p.midi - OPEN_MIDI_BY_STRING[p.string];
            return x >= 0 && x <= MAX_OFFSET_BY_STRING[p.string] && (x === 0) === (p.finger === 0);
          });

        if (!validTriple) {
          // Repair to clean adjacent double stop from outer pitches
          const repairedPair = findValidDoubleStopRealization(
            ev.pitches[0].midi,
            ev.pitches[2].midi,
            difficulty,
            levelRange,
            currentPos,
            keySignature,
            undefined,
            spanScale,
          );
          if (repairedPair) {
            ev.pitches = [repairedPair[0], repairedPair[1]];
          } else {
            const top = ev.pitches[2];
            const placed = findBestStringAndFinger(top.midi, currentPos);
            ev.pitches = [
              {
                vexKey: midiToVexKey(top.midi, keySignature),
                midi: top.midi,
                string: placed.string,
                finger: placed.finger,
              },
            ];
          }
          markRepaired('ERR_NON_ADJACENT_DS', 'Repaired invalid 3-note final chord to playable tonic voicing.', mIdx, eIdx);
        }
        prevDs = null;
      }

      prevPitchedTicks = evTicks;
      prevPitchedWasOpen = ev.pitches.every((p) => p.finger === 0);
    }
  }

  /* --------------------------------------------------------------------------
   * PASS 5: Slurs & Hairpins Integrity + Non-Adjacent String Slur Repair
   * ------------------------------------------------------------------------ */
  const flat = flattenEvents(etude.measures);
  const indexLookup = new Map<string, number>();
  for (const ref of flat) {
    indexLookup.set(`${ref.measureIndex}:${ref.eventIndex}`, ref.flatIndex);
  }

  const repairedSlurs: SlurSpan[] = [];
  for (const slur of etude.slurs) {
    if (!slur || typeof slur !== 'object') {
      markRepaired('ERR_SLUR_OUT_OF_BOUNDS', 'Dropped malformed slur entry.');
      continue;
    }

    const startM = Math.max(0, Math.min(etude.measures.length - 1, Math.round(slur.startMeasure)));
    const endM = Math.max(0, Math.min(etude.measures.length - 1, Math.round(slur.endMeasure)));
    const startE = Math.max(
      0,
      Math.min((etude.measures[startM]?.events.length ?? 1) - 1, Math.round(slur.startEvent)),
    );
    const endE = Math.max(
      0,
      Math.min((etude.measures[endM]?.events.length ?? 1) - 1, Math.round(slur.endEvent)),
    );

    const wasClamped =
      startM !== slur.startMeasure ||
      endM !== slur.endMeasure ||
      startE !== slur.startEvent ||
      endE !== slur.endEvent;

    const startFlat = indexLookup.get(`${startM}:${startE}`);
    const endFlat = indexLookup.get(`${endM}:${endE}`);

    if (startFlat === undefined || endFlat === undefined || endFlat <= startFlat) {
      markRepaired(
        'ERR_SLUR_OUT_OF_BOUNDS',
        `Dropped out-of-bounds or zero-length slur (${slur.startMeasure}:${slur.startEvent} -> ${slur.endMeasure}:${slur.endEvent}).`,
        slur.startMeasure,
        slur.startEvent,
      );
      continue;
    }

    if (wasClamped) {
      markRepaired(
        'ERR_SLUR_OUT_OF_BOUNDS',
        `Clamped slur bounds to (${startM}:${startE} -> ${endM}:${endE}).`,
        startM,
        startE,
      );
    }

    // Split slur wherever a non-adjacent string jump or duration budget overflow occurs
    let segStart = startFlat;
    let segTicks = durationToTicks(flat[startFlat].event.duration, flat[startFlat].event.dotted);
    let prevPitched: FlatEventRef | null =
      !flat[startFlat].event.isRest && flat[startFlat].event.pitches.length > 0
        ? flat[startFlat]
        : null;

    const pushSegment = (fromIdx: number, toIdx: number): void => {
      if (toIdx <= fromIdx) return;
      repairedSlurs.push({
        startMeasure: flat[fromIdx].measureIndex,
        startEvent: flat[fromIdx].eventIndex,
        endMeasure: flat[toIdx].measureIndex,
        endEvent: flat[toIdx].eventIndex,
        ...(slur.invert ? { invert: true } : {}),
      });
    };

    for (let i = startFlat + 1; i <= endFlat; i++) {
      const cur = flat[i];
      const curTicks = durationToTicks(cur.event.duration, cur.event.dotted);
      const isPitched = !cur.event.isRest && cur.event.pitches.length > 0;

      const nonAdjJump = isPitched && prevPitched !== null && !areEventsStringAdjacent(prevPitched.event, cur.event);
      const overBudget = ticksToSec(segTicks + curTicks, tempoBpm) > levelRange.maxSlurDurationSec + 1e-6;

      if (nonAdjJump || overBudget) {
        pushSegment(segStart, i - 1);
        markRepaired(
          nonAdjJump ? 'ERR_NON_ADJACENT_SLUR' : 'ERR_SLUR_BUDGET',
          nonAdjJump
            ? `Split slur at non-adjacent string jump M${cur.measureIndex + 1}:${cur.eventIndex}.`
            : `Split slur exceeding L${Math.round(difficulty)} duration budget (${levelRange.maxSlurDurationSec}s).`,
          cur.measureIndex,
          cur.eventIndex,
        );
        segStart = i;
        segTicks = curTicks;
        prevPitched = isPitched ? cur : null;
      } else {
        segTicks += curTicks;
        if (isPitched) prevPitched = cur;
      }
    }
    pushSegment(segStart, endFlat);
  }
  etude.slurs = repairedSlurs;

  // Validate / clean hairpins
  const repairedHairpins: HairpinSpan[] = [];
  for (const hp of etude.hairpins) {
    if (!hp || (hp.type !== 'cresc' && hp.type !== 'decresc')) {
      markRepaired('NORMALIZE_HAIRPIN', 'Dropped malformed hairpin.');
      continue;
    }
    const startFlat = indexLookup.get(`${hp.startMeasure}:${hp.startEvent}`);
    const endFlat = indexLookup.get(`${hp.endMeasure}:${hp.endEvent}`);
    if (startFlat === undefined || endFlat === undefined || endFlat <= startFlat) {
      markRepaired(
        'NORMALIZE_HAIRPIN',
        `Dropped out-of-bounds hairpin (${hp.startMeasure}:${hp.startEvent} -> ${hp.endMeasure}:${hp.endEvent}).`,
        hp.startMeasure,
        hp.startEvent,
      );
      continue;
    }
    repairedHairpins.push({ ...hp });
  }
  etude.hairpins = repairedHairpins;

  // Final verification pass on the repaired etude
  const postIssues = runValidationChecks(etude, constraints);
  const combinedIssues: ValidationIssue[] = [...repairIssues, ...postIssues];
  const valid = !postIssues.some((i) => i.severity === 'error');
  const destructiveRepairCount = countDestructiveRepairs(repairIssues);
  const quality = constraints ? evaluateMusicalQuality(etude, constraints) : undefined;

  const report: ValidationReport = {
    valid,
    repaired,
    etude,
    issues: combinedIssues,
    destructiveRepairCount,
    ...(quality ? { quality } : {}),
  };

  return {
    etude,
    report,
    repaired,
    valid,
    issues: combinedIssues,
    destructiveRepairCount,
    ...(quality ? { quality } : {}),
  };
}
