import type {
  BaseDuration,
  FingerNumber,
  StringIndex,
  TimeSignature,
  ViolinString,
} from '../types/etude';

/* ============================================================================
 * 1. Open Strings & Physical 4/4 Violin Fingerboard Geometry
 * ========================================================================== */

export const OPEN_MIDI_BY_STRING: Readonly<Record<ViolinString, number>> = {
  G: 55, // G3 (String IV)
  D: 62, // D4 (String III)
  A: 69, // A4 (String II)
  E: 76, // E5 (String I)
};

export const OPEN_MIDI_BY_INDEX: Readonly<Record<StringIndex, number>> = {
  0: 55,
  1: 62,
  2: 69,
  3: 76,
};

export const STRING_TO_INDEX: Readonly<Record<ViolinString, StringIndex>> = {
  G: 0,
  D: 1,
  A: 2,
  E: 3,
};

export const INDEX_TO_STRING: readonly [ViolinString, ViolinString, ViolinString, ViolinString] = [
  'G',
  'D',
  'A',
  'E',
] as const;

export const STRING_GAP_SEMITONES = 7; // Perfect 5th between adjacent open strings
export const VIBRATING_STRING_LENGTH_MM = 328; // Standard 4/4 violin scale length
export const MIN_VIOLIN_MIDI = 55; // G3
export const MAX_VIOLIN_MIDI = 100; // E7

/** Hard per-string semitone offset ceilings (pos 7 on G, pos 8 on D, pos 9 on A, pos 10 on E). */
export const MAX_OFFSET_BY_STRING: Readonly<Record<ViolinString, number>> = {
  G: 18,
  D: 20,
  A: 22,
  E: 24,
};

/**
 * Physical distance in millimeters from the nut to a stopped pitch `x` semitones above the open string.
 * Uses equal-temperament exponential string-length geometry on a 328 mm 4/4 violin.
 */
export function neckPosMm(x: number): number {
  if (!Number.isFinite(x) || x <= 0) return 0;
  return VIBRATING_STRING_LENGTH_MM * (1 - Math.pow(2, -x / 12));
}

/**
 * Physical longitudinal hand span in millimeters between two stopped coordinates `xA` and `xB`
 * (measured in semitones above their respective open strings).
 */
export function spanMm(xA: number, xB: number): number {
  return Math.abs(neckPosMm(xB) - neckPosMm(xA));
}

/* ============================================================================
 * 2. Pitch & Key Signature Utilities (VexFlow 4.2.5 Compatible)
 * ========================================================================== */

export interface KeyInfo {
  keySignature: string;
  tonicPc: number;
  mode: 'major' | 'minor';
  accidentals: number; // +sharps, -flats
  accidentalCount: number;
  preferFlats: boolean;
  scalePitchClasses: readonly number[];
  leadingTonePc: number;
  alteredNotes: Readonly<Record<string, '#' | 'b'>>;
  pcSpellings: readonly string[];
}

const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;
const NATURAL_MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;

const SHARP_ORDER = ['f', 'c', 'g', 'd', 'a', 'e', 'b'] as const;
const FLAT_ORDER = ['b', 'e', 'a', 'd', 'g', 'c', 'f'] as const;

const DEFAULT_SHARP_SPELLINGS: readonly string[] = [
  'c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b',
];

const DEFAULT_FLAT_SPELLINGS: readonly string[] = [
  'c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b',
];

interface KeySpecSeed {
  tonicPc: number;
  mode: 'major' | 'minor';
  accidentals: number;
  /** Optional pitch-class spelling overrides (e.g. harmonic minor leading tone). */
  overrides?: Partial<Record<number, string>>;
}

const KEY_SPEC_SEEDS: Readonly<Record<string, KeySpecSeed>> = {
  // Major keys (0–6 sharps / 1–6 flats)
  C: { tonicPc: 0, mode: 'major', accidentals: 0 },
  G: { tonicPc: 7, mode: 'major', accidentals: 1 },
  D: { tonicPc: 2, mode: 'major', accidentals: 2 },
  A: { tonicPc: 9, mode: 'major', accidentals: 3 },
  E: { tonicPc: 4, mode: 'major', accidentals: 4 },
  B: { tonicPc: 11, mode: 'major', accidentals: 5 },
  'F#': { tonicPc: 6, mode: 'major', accidentals: 6, overrides: { 5: 'e#' } },
  F: { tonicPc: 5, mode: 'major', accidentals: -1 },
  Bb: { tonicPc: 10, mode: 'major', accidentals: -2 },
  Eb: { tonicPc: 3, mode: 'major', accidentals: -3 },
  Ab: { tonicPc: 8, mode: 'major', accidentals: -4 },
  Db: { tonicPc: 1, mode: 'major', accidentals: -5 },
  Gb: { tonicPc: 6, mode: 'major', accidentals: -6 },
  // Minor keys (0–5 sharps / 1–6 flats)
  Am: { tonicPc: 9, mode: 'minor', accidentals: 0, overrides: { 8: 'g#' } },
  Em: { tonicPc: 4, mode: 'minor', accidentals: 1, overrides: { 3: 'd#' } },
  Bm: { tonicPc: 11, mode: 'minor', accidentals: 2, overrides: { 10: 'a#' } },
  'F#m': { tonicPc: 6, mode: 'minor', accidentals: 3, overrides: { 5: 'e#' } },
  'C#m': { tonicPc: 1, mode: 'minor', accidentals: 4 },
  'G#m': { tonicPc: 8, mode: 'minor', accidentals: 5 },
  Dm: { tonicPc: 2, mode: 'minor', accidentals: -1, overrides: { 1: 'c#', 6: 'f#' } },
  Gm: { tonicPc: 7, mode: 'minor', accidentals: -2, overrides: { 6: 'f#', 1: 'c#' } },
  Cm: { tonicPc: 0, mode: 'minor', accidentals: -3, overrides: { 6: 'f#' } },
  Fm: { tonicPc: 5, mode: 'minor', accidentals: -4 },
  Bbm: { tonicPc: 10, mode: 'minor', accidentals: -5 },
  Ebm: { tonicPc: 3, mode: 'minor', accidentals: -6 },
};

function buildKeyInfo(keySignature: string, seed: KeySpecSeed): KeyInfo {
  const preferFlats = seed.accidentals < 0;
  const alteredNotes: Record<string, '#' | 'b'> = {};
  if (seed.accidentals > 0) {
    for (let i = 0; i < seed.accidentals; i++) {
      alteredNotes[SHARP_ORDER[i]] = '#';
    }
  } else if (seed.accidentals < 0) {
    for (let i = 0; i < Math.abs(seed.accidentals); i++) {
      alteredNotes[FLAT_ORDER[i]] = 'b';
    }
  }

  const intervals = seed.mode === 'major' ? MAJOR_INTERVALS : NATURAL_MINOR_INTERVALS;
  const scalePitchClasses = intervals.map((iv) => (seed.tonicPc + iv) % 12);
  const leadingTonePc = (seed.tonicPc + 11) % 12;

  const baseSpellings = preferFlats ? [...DEFAULT_FLAT_SPELLINGS] : [...DEFAULT_SHARP_SPELLINGS];
  if (seed.overrides) {
    for (const [pcStr, spelling] of Object.entries(seed.overrides)) {
      const pc = Number(pcStr);
      if (spelling && Number.isInteger(pc) && pc >= 0 && pc < 12) {
        baseSpellings[pc] = spelling;
      }
    }
  }

  return {
    keySignature,
    tonicPc: seed.tonicPc,
    mode: seed.mode,
    accidentals: seed.accidentals,
    accidentalCount: Math.abs(seed.accidentals),
    preferFlats,
    scalePitchClasses,
    leadingTonePc,
    alteredNotes,
    pcSpellings: baseSpellings,
  };
}

const KEY_INFO_MAP: Readonly<Record<string, KeyInfo>> = Object.fromEntries(
  Object.entries(KEY_SPEC_SEEDS).map(([k, seed]) => [k, buildKeyInfo(k, seed)]),
);

export const VALID_KEY_SIGNATURES: readonly string[] = Object.keys(KEY_INFO_MAP);

export function isValidKeySignature(k: string): boolean {
  return typeof k === 'string' && Object.prototype.hasOwnProperty.call(KEY_INFO_MAP, k);
}

/**
 * Normalizes human- or LLM-formatted key signatures (e.g. "D minor", "B-flat major", "f#m")
 * into canonical VexFlow key signature strings. Returns null if unrecognized.
 */
export function normalizeKeySignature(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (isValidKeySignature(trimmed)) return trimmed;

  const m = trimmed.match(
    /^([a-gA-G])\s*(#|♯|sharp|b|♭|-?flat)?\s*(m|min|minor|maj|major)?$/i,
  );
  if (!m) return null;

  const letter = m[1].toUpperCase();
  const accRaw = (m[2] ?? '').toLowerCase();
  const modeRaw = (m[3] ?? '').toLowerCase();

  let acc = '';
  if (accRaw === '#' || accRaw === '♯' || accRaw === 'sharp') acc = '#';
  else if (accRaw === 'b' || accRaw === '♭' || accRaw === 'flat' || accRaw === '-flat') acc = 'b';

  const isMinor = modeRaw === 'm' || modeRaw === 'min' || modeRaw === 'minor';
  const candidate = `${letter}${acc}${isMinor ? 'm' : ''}`;
  if (isValidKeySignature(candidate)) return candidate;

  // Enharmonic fallbacks for uncommon spellings (e.g., A# -> Bb, D# -> Eb, G# -> Ab, Cb -> B)
  const enharmonicMap: Record<string, string> = {
    'A#': 'Bb',
    'D#': 'Eb',
    'G#': 'Ab',
    'C#': 'Db',
    Cb: 'B',
    Fb: 'E',
    'E#': 'F',
    'B#': 'C',
    'A#m': 'Bbm',
    'D#m': 'Ebm',
    Dbm: 'C#m',
    Gbm: 'F#m',
    Abm: 'G#m',
  };
  const mapped = enharmonicMap[candidate];
  return mapped && isValidKeySignature(mapped) ? mapped : null;
}

export function getKeyInfo(keySig: string): KeyInfo {
  if (isValidKeySignature(keySig)) {
    return KEY_INFO_MAP[keySig];
  }
  const normalized = normalizeKeySignature(keySig);
  if (normalized) {
    return KEY_INFO_MAP[normalized];
  }
  return KEY_INFO_MAP.C;
}

const LETTER_TO_PC: Readonly<Record<string, number>> = {
  c: 0,
  d: 2,
  e: 4,
  f: 5,
  g: 7,
  a: 9,
  b: 11,
};

/**
 * Converts a VexFlow key string (e.g. 'g/3', 'f#/4', 'bb/5', 'fn/4') to a MIDI note number.
 * Returns NaN if the string cannot be parsed.
 */
export function vexKeyToMidi(key: string): number {
  if (typeof key !== 'string') return NaN;
  const match = key.trim().match(/^([a-gA-G])(##|#|bb|b|n)?\/(-?\d+)$/);
  if (!match) return NaN;

  const letter = match[1].toLowerCase();
  const acc = match[2] ?? '';
  const octave = Number(match[3]);
  const basePc = LETTER_TO_PC[letter];
  if (basePc === undefined || !Number.isInteger(octave)) return NaN;

  let accOffset = 0;
  if (acc === '#') accOffset = 1;
  else if (acc === '##') accOffset = 2;
  else if (acc === 'b') accOffset = -1;
  else if (acc === 'bb') accOffset = -2;

  return (octave + 1) * 12 + basePc + accOffset;
}

/**
 * Converts a MIDI note number into a key-signature-appropriate VexFlow key string (e.g. 'f#/4').
 * Guarantees round-trip invariant: `vexKeyToMidi(midiToVexKey(midi, keySig)) === Math.round(midi)`.
 */
export function midiToVexKey(midi: number, keySig: string = 'C'): string {
  const m = Math.round(midi);
  const info = getKeyInfo(keySig);
  const pc = ((m % 12) + 12) % 12;
  const octave = Math.floor(m / 12) - 1;
  const spelling = info.pcSpellings[pc];
  return `${spelling}/${octave}`;
}

/* ============================================================================
 * 3. Position-to-MIDI Mapping, Level Ranges & Hand-Frame Span Limits
 * ========================================================================== */

export interface PositionBounds {
  position: number;
  canonicalF1: number;
  minF1: number;
  maxF1: number;
  normalF4: number;
  /** Minimum comfortable stopped semitone offset (allowing low-1 extension). */
  minOffset: number;
  /** Maximum comfortable stopped semitone offset (allowing high-4 extension). */
  maxOffset: number;
}

const POSITION_TABLE: readonly PositionBounds[] = [
  { position: 0.5, canonicalF1: 1, minF1: 1, maxF1: 1, normalF4: 6, minOffset: 1, maxOffset: 7 },
  { position: 1, canonicalF1: 2, minF1: 1, maxF1: 2, normalF4: 7, minOffset: 1, maxOffset: 8 },
  { position: 2, canonicalF1: 3, minF1: 3, maxF1: 4, normalF4: 8, minOffset: 2, maxOffset: 10 },
  { position: 3, canonicalF1: 5, minF1: 5, maxF1: 6, normalF4: 10, minOffset: 4, maxOffset: 12 },
  { position: 4, canonicalF1: 7, minF1: 7, maxF1: 8, normalF4: 12, minOffset: 6, maxOffset: 14 },
  { position: 5, canonicalF1: 9, minF1: 8, maxF1: 9, normalF4: 14, minOffset: 7, maxOffset: 15 },
  { position: 6, canonicalF1: 10, minF1: 10, maxF1: 11, normalF4: 15, minOffset: 9, maxOffset: 17 },
  { position: 7, canonicalF1: 12, minF1: 12, maxF1: 13, normalF4: 17, minOffset: 11, maxOffset: 19 },
  { position: 8, canonicalF1: 14, minF1: 14, maxF1: 15, normalF4: 19, minOffset: 13, maxOffset: 21 },
  { position: 9, canonicalF1: 16, minF1: 15, maxF1: 16, normalF4: 21, minOffset: 14, maxOffset: 22 },
  { position: 10, canonicalF1: 17, minF1: 17, maxF1: 18, normalF4: 22, minOffset: 16, maxOffset: 24 },
];

export function getPositionBounds(pos: number): PositionBounds {
  if (!Number.isFinite(pos) || pos <= 0.75) {
    return pos <= 0.75 && pos > 0 ? POSITION_TABLE[0] : POSITION_TABLE[1];
  }
  const clamped = Math.max(1, Math.min(10, Math.round(pos)));
  return POSITION_TABLE[clamped]; // index 1..10 matches position 1..10
}

export interface LevelRange {
  level: number;
  allowedPositions: readonly number[];
  minMidi: number;
  maxMidi: number;
  maxPosByString: Readonly<Record<ViolinString, number>>;
  maxShiftSemitones: number;
  maxShiftVelocityStPerSec: number;
  maxShiftsPerBar: number;
  maxSlurDurationSec: number;
  maxOpenContactOffset: number;
  allowedDoubleStopIntervals: readonly number[];
}

const LEVEL_RANGES: readonly LevelRange[] = [
  {
    level: 1,
    allowedPositions: [1],
    minMidi: 55,
    maxMidi: 83,
    maxPosByString: { G: 1, D: 1, A: 1, E: 1 },
    maxShiftSemitones: 0,
    maxShiftVelocityStPerSec: 12,
    maxShiftsPerBar: 0,
    maxSlurDurationSec: 2.5,
    maxOpenContactOffset: 7,
    allowedDoubleStopIntervals: [3, 4, 5, 7, 8, 9, 12],
  },
  {
    level: 2,
    allowedPositions: [1, 3],
    minMidi: 55,
    maxMidi: 86,
    maxPosByString: { G: 3, D: 3, A: 3, E: 3 },
    maxShiftSemitones: 3,
    maxShiftVelocityStPerSec: 12,
    maxShiftsPerBar: 1,
    maxSlurDurationSec: 2.5,
    maxOpenContactOffset: 7,
    allowedDoubleStopIntervals: [3, 4, 5, 7, 8, 9, 12],
  },
  {
    level: 3,
    allowedPositions: [0.5, 1, 2, 3],
    minMidi: 55,
    maxMidi: 88,
    maxPosByString: { G: 3, D: 3, A: 3, E: 3 },
    maxShiftSemitones: 5,
    maxShiftVelocityStPerSec: 12,
    maxShiftsPerBar: 1,
    maxSlurDurationSec: 2.5,
    maxOpenContactOffset: 7,
    allowedDoubleStopIntervals: [3, 4, 5, 6, 7, 8, 9, 12],
  },
  {
    level: 4,
    allowedPositions: [0.5, 1, 2, 3, 4],
    minMidi: 55,
    maxMidi: 89,
    maxPosByString: { G: 4, D: 4, A: 4, E: 4 },
    maxShiftSemitones: 7,
    maxShiftVelocityStPerSec: 22,
    maxShiftsPerBar: 2,
    maxSlurDurationSec: 3.5,
    maxOpenContactOffset: 7,
    allowedDoubleStopIntervals: [0, 3, 4, 5, 6, 7, 8, 9, 12],
  },
  {
    level: 5,
    allowedPositions: [0.5, 1, 2, 3, 4, 5],
    minMidi: 55,
    maxMidi: 91,
    maxPosByString: { G: 5, D: 5, A: 5, E: 5 },
    maxShiftSemitones: 7,
    maxShiftVelocityStPerSec: 22,
    maxShiftsPerBar: 2,
    maxSlurDurationSec: 3.5,
    maxOpenContactOffset: 7,
    allowedDoubleStopIntervals: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  },
  {
    level: 6,
    allowedPositions: [0.5, 1, 2, 3, 4, 5, 6],
    minMidi: 55,
    maxMidi: 92,
    maxPosByString: { G: 5, D: 5, A: 6, E: 6 },
    maxShiftSemitones: 10,
    maxShiftVelocityStPerSec: 35,
    maxShiftsPerBar: 3,
    maxSlurDurationSec: 3.5,
    maxOpenContactOffset: 12,
    allowedDoubleStopIntervals: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  },
  {
    level: 7,
    allowedPositions: [0.5, 1, 2, 3, 4, 5, 6, 7],
    minMidi: 55,
    maxMidi: 94,
    maxPosByString: { G: 6, D: 6, A: 7, E: 7 },
    maxShiftSemitones: 10,
    maxShiftVelocityStPerSec: 35,
    maxShiftsPerBar: 3,
    maxSlurDurationSec: 5.0,
    maxOpenContactOffset: 12,
    allowedDoubleStopIntervals: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  },
  {
    level: 8,
    allowedPositions: [0.5, 1, 2, 3, 4, 5, 6, 7, 8],
    minMidi: 55,
    maxMidi: 96,
    maxPosByString: { G: 7, D: 7, A: 8, E: 8 },
    maxShiftSemitones: 12,
    maxShiftVelocityStPerSec: 55,
    maxShiftsPerBar: 4,
    maxSlurDurationSec: 5.0,
    maxOpenContactOffset: 12,
    allowedDoubleStopIntervals: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  },
  {
    level: 9,
    allowedPositions: [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    minMidi: 55,
    maxMidi: 98,
    maxPosByString: { G: 7, D: 8, A: 9, E: 9 },
    maxShiftSemitones: 15,
    maxShiftVelocityStPerSec: 55,
    maxShiftsPerBar: 4,
    maxSlurDurationSec: 5.0,
    maxOpenContactOffset: 12,
    allowedDoubleStopIntervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  },
  {
    level: 10,
    allowedPositions: [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    minMidi: 55,
    maxMidi: 100,
    maxPosByString: { G: 7, D: 8, A: 9, E: 10 },
    maxShiftSemitones: 15,
    maxShiftVelocityStPerSec: 55,
    maxShiftsPerBar: 4,
    maxSlurDurationSec: 5.0,
    maxOpenContactOffset: 12,
    allowedDoubleStopIntervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  },
];

export function getLevelRange(level: number): LevelRange {
  const idx = Math.max(1, Math.min(10, Math.round(Number.isFinite(level) ? level : 4))) - 1;
  return LEVEL_RANGES[idx];
}

const MAX_PAIR_SPAN_TABLE: Readonly<Record<string, readonly [number, number, number, number]>> = {
  '1-2': [38, 46, 52, 56],
  '2-3': [34, 40, 46, 50],
  '3-4': [30, 36, 42, 46],
  '1-3': [56, 64, 72, 80],
  '2-4': [52, 60, 68, 76],
  '1-4': [78, 92, 104, 120],
};

/**
 * Maximum physical finger-pair span in millimeters for a given difficulty level (1..10)
 * and finger pair `(fLow, fHigh)`. Returns `Infinity` when either voice is an open string (`0`),
 * and `0` when both fingers are identical (P5 barre only).
 */
export function getMaxPairSpanMm(
  level: number,
  fLow: FingerNumber,
  fHigh: FingerNumber,
): number {
  if (fLow === 0 || fHigh === 0) return Infinity;
  if (fLow === fHigh) return 0;

  const a = Math.min(fLow, fHigh);
  const b = Math.max(fLow, fHigh);
  const key = `${a}-${b}`;
  const row = MAX_PAIR_SPAN_TABLE[key];
  if (!row) return 0;

  const lvl = Math.max(1, Math.min(10, Math.round(Number.isFinite(level) ? level : 4)));
  const tier = lvl <= 3 ? 0 : lvl <= 6 ? 1 : lvl <= 8 ? 2 : 3;
  return row[tier];
}

/* ============================================================================
 * 4. Fingerboard Realization Helper (`findBestStringAndFinger`)
 * ========================================================================== */

export interface StringFingerPlacement {
  string: ViolinString;
  finger: FingerNumber;
  position: number;
  offset: number;
  extension?: 'high' | 'low';
}

function mapOffsetToFingerInPosition(
  offset: number,
  bounds: PositionBounds,
): { finger: FingerNumber; extension?: 'high' | 'low'; inFrame: boolean; dist: number } {
  if (offset === 0) {
    return { finger: 0, inFrame: true, dist: 0 };
  }
  const rel = offset - bounds.canonicalF1;
  if (rel === -1 && offset >= bounds.minOffset) {
    const ext = bounds.position >= 2 ? 'low' : undefined;
    return { finger: 1, extension: ext, inFrame: true, dist: ext ? 0.5 : 0.1 };
  }
  if (rel === 0) return { finger: 1, inFrame: true, dist: 0 };
  if (rel === 1 || rel === 2) return { finger: 2, inFrame: true, dist: 0 };
  if (rel === 3 || rel === 4) return { finger: 3, inFrame: true, dist: 0 };
  if (rel === 5) return { finger: 4, inFrame: true, dist: 0 };
  if (rel === 6 && offset <= bounds.maxOffset) {
    return { finger: 4, extension: 'high', inFrame: true, dist: 0.6 };
  }
  const dist = rel < -1 ? -1 - rel : rel - 6;
  return {
    finger: rel < 0 ? 1 : 4,
    inFrame: false,
    dist,
  };
}

/**
 * Selects the most idiomatic `(string, finger, position)` realization for a target `midi` pitch
 * at or near left-hand `pos`, honoring an optional `preferString` hint when feasible.
 */
export function findBestStringAndFinger(
  midi: number,
  pos: number,
  preferString?: ViolinString,
): StringFingerPlacement {
  const clampedMidi = Math.max(MIN_VIOLIN_MIDI, Math.min(MAX_VIOLIN_MIDI, Math.round(midi)));
  const targetBounds = getPositionBounds(pos);

  let best: (StringFingerPlacement & { score: number }) | null = null;

  // Pass A: try to realize inside the requested position first.
  for (const s of INDEX_TO_STRING) {
    const offset = clampedMidi - OPEN_MIDI_BY_STRING[s];
    if (offset < 0 || offset > MAX_OFFSET_BY_STRING[s]) continue;

    if (offset === 0) {
      // Open string: ideal in 1st/half pos unless another string was explicitly requested.
      let score = targetBounds.position <= 1 ? 0.2 : 1.8;
      if (preferString && preferString === s) score -= 0.8;
      else if (preferString && preferString !== s) score += 1.4;
      const cand: StringFingerPlacement & { score: number } = {
        string: s,
        finger: 0,
        position: targetBounds.position,
        offset: 0,
        score,
      };
      if (!best || cand.score < best.score) best = cand;
      continue;
    }

    const mapped = mapOffsetToFingerInPosition(offset, targetBounds);
    if (!mapped.inFrame) continue;

    let score = mapped.dist;
    if (mapped.finger === 4 && targetBounds.position === 1 && clampedMidi === OPEN_MIDI_BY_STRING[s] + 7 && s !== 'E') {
      // Slightly prefer open upper string over 4th finger in 1st pos unless preferString says otherwise
      score += 0.35;
    }
    if (preferString && preferString === s) score -= 0.9;
    else if (preferString && preferString !== s) score += 0.6;
    // Slight preference against unnecessarily high offsets on lower strings
    if (s === 'G' && offset > 12) score += 0.8;
    if (s === 'D' && offset > 14) score += 0.6;

    const cand: StringFingerPlacement & { score: number } = {
      string: s,
      finger: mapped.finger,
      position: targetBounds.position,
      offset,
      extension: mapped.extension,
      score,
    };
    if (!best || cand.score < best.score) best = cand;
  }

  if (best) {
    const { score: _ignored, ...result } = best;
    return result;
  }

  // Pass B: pitch requires shifting to another position — pick nearest playable position & string.
  const candidatePositions = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  for (const candPos of candidatePositions) {
    const bounds = getPositionBounds(candPos);
    for (const s of INDEX_TO_STRING) {
      const offset = clampedMidi - OPEN_MIDI_BY_STRING[s];
      if (offset <= 0 || offset > MAX_OFFSET_BY_STRING[s]) continue;
      const mapped = mapOffsetToFingerInPosition(offset, bounds);
      if (!mapped.inFrame) continue;

      let score = Math.abs(candPos - targetBounds.position) * 2.0 + mapped.dist;
      if (preferString && preferString === s) score -= 0.7;
      if (s === 'G' && candPos > 7) score += 5;
      if (s === 'D' && candPos > 8) score += 5;
      // Prefer E string for very high pitches (A5+)
      if (clampedMidi >= 84 && s === 'E') score -= 0.5;

      const cand: StringFingerPlacement & { score: number } = {
        string: s,
        finger: mapped.finger,
        position: candPos,
        offset,
        extension: mapped.extension,
        score,
      };
      if (!best || cand.score < best.score) best = cand;
    }
  }

  if (best) {
    const { score: _ignored, ...result } = best;
    return result;
  }

  // Ultimate fallback (only reachable at extreme boundaries)
  return {
    string: 'E',
    finger: 4,
    position: 10,
    offset: Math.max(1, clampedMidi - OPEN_MIDI_BY_STRING.E),
  };
}

/* ============================================================================
 * 5. Rhythmic 16th-Note Tick Accounting
 * ========================================================================== */

const BASE_DURATION_TICKS: Readonly<Record<BaseDuration, number>> = {
  w: 16,
  h: 8,
  q: 4,
  '8': 2,
  '16': 1,
};

/**
 * Returns the exact duration in 16th-note ticks (`16` = 1, `8` = 2, `q` = 4, `h` = 8, `w` = 16).
 * Dotted values multiply by 1.5 (dotted `'16'` is disallowed and treated as 1 tick).
 */
export function durationToTicks(dur: BaseDuration, dotted?: boolean): number {
  const base = BASE_DURATION_TICKS[dur] ?? 4;
  if (dotted && dur !== '16') {
    return (base * 3) / 2;
  }
  return base;
}

/**
 * Returns the exact 16th-note tick capacity of one measure for the given time signature.
 * Examples: 4/4 -> 16, 3/4 -> 12, 6/8 -> 12, 2/4 -> 8.
 */
export function measureCapacityTicks(ts: TimeSignature): number {
  const beats = Number.isFinite(ts.beats) && ts.beats > 0 ? ts.beats : 4;
  const beatValue = Number.isFinite(ts.beatValue) && ts.beatValue > 0 ? ts.beatValue : 4;
  return Math.round(beats * (16 / beatValue));
}

const TICK_DENOMINATIONS: ReadonlyArray<{
  ticks: number;
  duration: BaseDuration;
  dotted?: boolean;
}> = [
  { ticks: 16, duration: 'w' },
  { ticks: 12, duration: 'h', dotted: true },
  { ticks: 8, duration: 'h' },
  { ticks: 6, duration: 'q', dotted: true },
  { ticks: 4, duration: 'q' },
  { ticks: 3, duration: '8', dotted: true },
  { ticks: 2, duration: '8' },
  { ticks: 1, duration: '16' },
];

/**
 * Greedily decomposes a positive integer 16th-note tick count into valid VexFlow durations
 * whose `durationToTicks()` sum equals `ticks` exactly.
 */
export function ticksToDurationSequence(
  ticks: number,
): Array<{ duration: BaseDuration; dotted?: boolean }> {
  let remaining = Math.round(ticks);
  if (!Number.isFinite(remaining) || remaining <= 0) return [];

  const result: Array<{ duration: BaseDuration; dotted?: boolean }> = [];
  while (remaining > 0) {
    let matched = false;
    for (const denom of TICK_DENOMINATIONS) {
      if (denom.ticks <= remaining) {
        result.push(denom.dotted ? { duration: denom.duration, dotted: true } : { duration: denom.duration });
        remaining -= denom.ticks;
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  return result;
}
