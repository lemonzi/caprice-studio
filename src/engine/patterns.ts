/**
 * Kreutzer & Enrico Polo Musical Pattern Library, Harmonic Blueprints & Bowing Catalog.
 *
 * Enforces Gate M0 (Anti-Ševčík):
 *  - Every etude (8, 12, or 16 bars) follows a real tonal chord progression changing every bar.
 *  - Minor keys strictly raise the leading tone (#7) on V/V7/vii° and use melodic minor ascending.
 *  - Includes all 12 canonical Kreutzer #2 bowing permutations, phrase climax contour curves
 *    (peaking around 65–78%), and conservatory titles & coaching cues.
 */

import type {
  ArticulationType,
  PhysicalState,
  SkillId,
  ViolinString,
} from '../types/etude';

/* ============================================================================
 * 1. Key Signatures & Tonal Scale Spelling
 * ========================================================================== */

export interface KeySpec {
  keySig: string;
  displayName: string;
  tonicPc: number; // 0 = C .. 11 = B
  isMinor: boolean;
  prefersFlats: boolean;
  accidentals: number;
}

export const KEY_SPECS: Record<string, KeySpec> = {
  C: { keySig: 'C', displayName: 'C Major', tonicPc: 0, isMinor: false, prefersFlats: false, accidentals: 0 },
  G: { keySig: 'G', displayName: 'G Major', tonicPc: 7, isMinor: false, prefersFlats: false, accidentals: 1 },
  D: { keySig: 'D', displayName: 'D Major', tonicPc: 2, isMinor: false, prefersFlats: false, accidentals: 2 },
  A: { keySig: 'A', displayName: 'A Major', tonicPc: 9, isMinor: false, prefersFlats: false, accidentals: 3 },
  E: { keySig: 'E', displayName: 'E Major', tonicPc: 4, isMinor: false, prefersFlats: false, accidentals: 4 },
  B: { keySig: 'B', displayName: 'B Major', tonicPc: 11, isMinor: false, prefersFlats: false, accidentals: 5 },
  F: { keySig: 'F', displayName: 'F Major', tonicPc: 5, isMinor: false, prefersFlats: true, accidentals: 1 },
  Bb: { keySig: 'Bb', displayName: 'B♭ Major', tonicPc: 10, isMinor: false, prefersFlats: true, accidentals: 2 },
  Eb: { keySig: 'Eb', displayName: 'E♭ Major', tonicPc: 3, isMinor: false, prefersFlats: true, accidentals: 3 },
  Ab: { keySig: 'Ab', displayName: 'A♭ Major', tonicPc: 8, isMinor: false, prefersFlats: true, accidentals: 4 },
  Am: { keySig: 'Am', displayName: 'A Minor', tonicPc: 9, isMinor: true, prefersFlats: false, accidentals: 0 },
  Em: { keySig: 'Em', displayName: 'E Minor', tonicPc: 4, isMinor: true, prefersFlats: false, accidentals: 1 },
  Bm: { keySig: 'Bm', displayName: 'B Minor', tonicPc: 11, isMinor: true, prefersFlats: false, accidentals: 2 },
  'F#m': { keySig: 'F#m', displayName: 'F♯ Minor', tonicPc: 6, isMinor: true, prefersFlats: false, accidentals: 3 },
  'C#m': { keySig: 'C#m', displayName: 'C♯ Minor', tonicPc: 1, isMinor: true, prefersFlats: false, accidentals: 4 },
  Dm: { keySig: 'Dm', displayName: 'D Minor', tonicPc: 2, isMinor: true, prefersFlats: true, accidentals: 1 },
  Gm: { keySig: 'Gm', displayName: 'G Minor', tonicPc: 7, isMinor: true, prefersFlats: true, accidentals: 2 },
  Cm: { keySig: 'Cm', displayName: 'C Minor', tonicPc: 0, isMinor: true, prefersFlats: true, accidentals: 3 },
  Fm: { keySig: 'Fm', displayName: 'F Minor', tonicPc: 5, isMinor: true, prefersFlats: true, accidentals: 4 },
};

export function getKeySpec(keySig: string): KeySpec {
  return KEY_SPECS[keySig] ?? KEY_SPECS.G;
}

/* ============================================================================
 * 2. Harmonic Progression Blueprints (Kreutzer & Enrico Polo)
 * ========================================================================== */

export type ProgressionId =
  | 'classical_drive'
  | 'circle_of_fifths'
  | 'polo_cantabile'
  | 'chromatic_ladder'
  | 'bariolage_pedal'
  | 'modulating_to_dominant'
  | 'neapolitan_dramatic'
  | 'dominant_pedal_climax'
  | 'modal_mixture_lyric'
  | 'bach_circle_sequence';

export interface ChordSpec {
  roman: string;
  /** Chord root in semitones above key tonic (0..11). */
  rootOffset: number;
  /** Chord tone intervals in semitones above chord root (e.g. [0,4,7] or [0,4,7,10]). */
  intervals: readonly number[];
  /** Bass pitch offset in semitones above key tonic (for inversions & Polo bass voice leading). */
  bassOffset: number;
  /** Compatible scale pitch-class offsets above key tonic (0..11) for passing/neighbor tones. */
  scaleOffsets: readonly number[];
  /** Melodic/harmonic tension 0..1. */
  tension: number;
  isDominant?: boolean;
  isTonic?: boolean;
  /** True when the bass holds a dominant pedal point under shifting upper harmonies. */
  isPedal?: boolean;
  /** Characteristic altered/tendency tone (semitones above tonic) enforced on beats 1–2 (e.g. raised leading tone of V/ii, b2 of bII6). */
  characteristicOffset?: number;
  /** Optional suspended upper-voice tendency tone (semitones above tonic) for Polo 4–3 / 7–6 suspensions. */
  suspensionOffset?: number;
}

const MAJ_SCALE = [0, 2, 4, 5, 7, 9, 11] as const;
const NAT_MIN_SCALE = [0, 2, 3, 5, 7, 8, 10] as const;
const HARM_MIN_SCALE = [0, 2, 3, 5, 7, 8, 11] as const;
const MEL_MIN_ASC_SCALE = [0, 2, 3, 5, 7, 9, 11] as const;
const NEAPOLITAN_SCALE = [0, 1, 3, 5, 7, 8, 10] as const;
const MIXTURE_SCALE = [0, 2, 4, 5, 7, 8, 10] as const;

/** Major-mode chord dictionary keyed by Roman numeral token. */
const MAJOR_CHORDS: Record<string, ChordSpec> = {
  I: { roman: 'I', rootOffset: 0, intervals: [0, 4, 7], bassOffset: 0, scaleOffsets: MAJ_SCALE, tension: 0.1, isTonic: true },
  I6: { roman: 'I6', rootOffset: 0, intervals: [0, 4, 7], bassOffset: 4, scaleOffsets: MAJ_SCALE, tension: 0.2, isTonic: true },
  'I6/4': { roman: 'I6/4', rootOffset: 0, intervals: [0, 4, 7], bassOffset: 7, scaleOffsets: MAJ_SCALE, tension: 0.65, suspensionOffset: 0 },
  ii: { roman: 'ii', rootOffset: 2, intervals: [0, 3, 7], bassOffset: 2, scaleOffsets: MAJ_SCALE, tension: 0.45, suspensionOffset: 7 },
  ii6: { roman: 'ii6', rootOffset: 2, intervals: [0, 3, 7], bassOffset: 5, scaleOffsets: MAJ_SCALE, tension: 0.55, suspensionOffset: 0 },
  iii: { roman: 'iii', rootOffset: 4, intervals: [0, 3, 7], bassOffset: 4, scaleOffsets: MAJ_SCALE, tension: 0.4 },
  IV: { roman: 'IV', rootOffset: 5, intervals: [0, 4, 7], bassOffset: 5, scaleOffsets: MAJ_SCALE, tension: 0.45, suspensionOffset: 4 },
  iv: { roman: 'iv', rootOffset: 5, intervals: [0, 3, 7], bassOffset: 5, scaleOffsets: MIXTURE_SCALE, tension: 0.58, characteristicOffset: 8, suspensionOffset: 4 },
  bVI: { roman: 'bVI', rootOffset: 8, intervals: [0, 4, 7], bassOffset: 8, scaleOffsets: [0, 2, 3, 5, 7, 8, 10], tension: 0.56, characteristicOffset: 8 },
  bVII: { roman: 'bVII', rootOffset: 10, intervals: [0, 4, 7], bassOffset: 10, scaleOffsets: [0, 2, 4, 5, 7, 9, 10], tension: 0.52, characteristicOffset: 10 },
  bII6: { roman: 'bII6', rootOffset: 1, intervals: [0, 4, 7], bassOffset: 5, scaleOffsets: NEAPOLITAN_SCALE, tension: 0.76, characteristicOffset: 1, suspensionOffset: 0 },
  V: { roman: 'V', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 7, scaleOffsets: MAJ_SCALE, tension: 0.7, isDominant: true, suspensionOffset: 0 },
  V6: { roman: 'V6', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 11, scaleOffsets: MAJ_SCALE, tension: 0.6, isDominant: true },
  'V6/4': { roman: 'V6/4', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 2, scaleOffsets: MAJ_SCALE, tension: 0.55, isDominant: true },
  V7: { roman: 'V7', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 7, scaleOffsets: MAJ_SCALE, tension: 0.9, isDominant: true, suspensionOffset: 0 },
  'V6/5': { roman: 'V6/5', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 11, scaleOffsets: MAJ_SCALE, tension: 0.75, isDominant: true, suspensionOffset: 0 },
  'V4/2': { roman: 'V4/2', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 5, scaleOffsets: MAJ_SCALE, tension: 0.7, isDominant: true },
  'V(ped)': { roman: 'V(ped)', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 7, scaleOffsets: MAJ_SCALE, tension: 0.78, isDominant: true, isPedal: true, suspensionOffset: 0 },
  vi: { roman: 'vi', rootOffset: 9, intervals: [0, 3, 7], bassOffset: 9, scaleOffsets: MAJ_SCALE, tension: 0.35, suspensionOffset: 7 },
  vi6: { roman: 'vi6', rootOffset: 9, intervals: [0, 3, 7], bassOffset: 0, scaleOffsets: MAJ_SCALE, tension: 0.4 },
  'vii°': { roman: 'vii°', rootOffset: 11, intervals: [0, 3, 6], bassOffset: 2, scaleOffsets: MAJ_SCALE, tension: 0.75, isDominant: true },
  'V/V': { roman: 'V/V', rootOffset: 2, intervals: [0, 4, 7, 10], bassOffset: 2, scaleOffsets: [0, 2, 4, 6, 7, 9, 11], tension: 0.75, isDominant: true, characteristicOffset: 6 },
  'V6/5/V': { roman: 'V6/5/V', rootOffset: 2, intervals: [0, 4, 7, 10], bassOffset: 6, scaleOffsets: [0, 2, 4, 6, 7, 9, 11], tension: 0.78, isDominant: true, characteristicOffset: 6 },
  'V/ii': { roman: 'V/ii', rootOffset: 9, intervals: [0, 4, 7, 10], bassOffset: 9, scaleOffsets: [1, 2, 4, 5, 7, 9, 11], tension: 0.7, isDominant: true, characteristicOffset: 1 },
  'V6/5/ii': { roman: 'V6/5/ii', rootOffset: 9, intervals: [0, 4, 7, 10], bassOffset: 1, scaleOffsets: [1, 2, 4, 5, 7, 9, 11], tension: 0.72, isDominant: true, characteristicOffset: 1 },
  'V6/5/iii': { roman: 'V6/5/iii', rootOffset: 11, intervals: [0, 4, 7, 10], bassOffset: 3, scaleOffsets: [0, 2, 3, 4, 6, 9, 11], tension: 0.78, isDominant: true, characteristicOffset: 3 },
  'V/vi': { roman: 'V/vi', rootOffset: 4, intervals: [0, 4, 7, 10], bassOffset: 4, scaleOffsets: [0, 2, 4, 5, 8, 9, 11], tension: 0.72, isDominant: true, characteristicOffset: 8 },
  'V6/5/vi': { roman: 'V6/5/vi', rootOffset: 4, intervals: [0, 4, 7, 10], bassOffset: 8, scaleOffsets: [0, 2, 4, 5, 8, 9, 11], tension: 0.74, isDominant: true, characteristicOffset: 8 },
  'vii°7/V': { roman: 'vii°7/V', rootOffset: 6, intervals: [0, 3, 6, 9], bassOffset: 6, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.88, isDominant: true, characteristicOffset: 6 },
  'vii°7/V(ped)': { roman: 'vii°7/V', rootOffset: 6, intervals: [0, 3, 6, 9], bassOffset: 7, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.88, isDominant: true, isPedal: true, characteristicOffset: 6 },
};

/** Minor-mode chord dictionary with strict harmonic/melodic minor leading-tone spelling. */
const MINOR_CHORDS: Record<string, ChordSpec> = {
  i: { roman: 'i', rootOffset: 0, intervals: [0, 3, 7], bassOffset: 0, scaleOffsets: NAT_MIN_SCALE, tension: 0.12, isTonic: true },
  i6: { roman: 'i6', rootOffset: 0, intervals: [0, 3, 7], bassOffset: 3, scaleOffsets: NAT_MIN_SCALE, tension: 0.25, isTonic: true },
  'i6/4': { roman: 'i6/4', rootOffset: 0, intervals: [0, 3, 7], bassOffset: 7, scaleOffsets: HARM_MIN_SCALE, tension: 0.68, suspensionOffset: 0 },
  'ii°6': { roman: 'ii°6', rootOffset: 2, intervals: [0, 3, 6], bassOffset: 5, scaleOffsets: HARM_MIN_SCALE, tension: 0.6, suspensionOffset: 0 },
  bII6: { roman: 'bII6', rootOffset: 1, intervals: [0, 4, 7], bassOffset: 5, scaleOffsets: NEAPOLITAN_SCALE, tension: 0.78, characteristicOffset: 1, suspensionOffset: 0 },
  III: { roman: 'III', rootOffset: 3, intervals: [0, 4, 7], bassOffset: 3, scaleOffsets: NAT_MIN_SCALE, tension: 0.3 },
  iv: { roman: 'iv', rootOffset: 5, intervals: [0, 3, 7], bassOffset: 5, scaleOffsets: NAT_MIN_SCALE, tension: 0.5, suspensionOffset: 3 },
  IV: { roman: 'IV', rootOffset: 5, intervals: [0, 4, 7], bassOffset: 5, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.56, characteristicOffset: 9 },
  V: { roman: 'V', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 7, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.75, isDominant: true, characteristicOffset: 11, suspensionOffset: 0 },
  V6: { roman: 'V6', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 11, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.68, isDominant: true, characteristicOffset: 11 },
  'V6/4': { roman: 'V6/4', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 2, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.62, isDominant: true, characteristicOffset: 11 },
  V7: { roman: 'V7', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 7, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.92, isDominant: true, characteristicOffset: 11, suspensionOffset: 0 },
  'V6/5': { roman: 'V6/5', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 11, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.8, isDominant: true, characteristicOffset: 11, suspensionOffset: 0 },
  'V4/2': { roman: 'V4/2', rootOffset: 7, intervals: [0, 4, 7, 10], bassOffset: 5, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.75, isDominant: true, characteristicOffset: 11 },
  'V(ped)': { roman: 'V(ped)', rootOffset: 7, intervals: [0, 4, 7], bassOffset: 7, scaleOffsets: MEL_MIN_ASC_SCALE, tension: 0.8, isDominant: true, isPedal: true, characteristicOffset: 11, suspensionOffset: 0 },
  VI: { roman: 'VI', rootOffset: 8, intervals: [0, 4, 7], bassOffset: 8, scaleOffsets: NAT_MIN_SCALE, tension: 0.42, suspensionOffset: 7 },
  VI6: { roman: 'VI6', rootOffset: 8, intervals: [0, 4, 7], bassOffset: 0, scaleOffsets: NAT_MIN_SCALE, tension: 0.45 },
  VII: { roman: 'VII', rootOffset: 10, intervals: [0, 4, 7], bassOffset: 10, scaleOffsets: NAT_MIN_SCALE, tension: 0.48 },
  'V/III': { roman: 'V/III', rootOffset: 10, intervals: [0, 4, 7, 10], bassOffset: 10, scaleOffsets: NAT_MIN_SCALE, tension: 0.62, isDominant: true },
  'V/iv': { roman: 'V/iv', rootOffset: 0, intervals: [0, 4, 7, 10], bassOffset: 0, scaleOffsets: [0, 2, 4, 5, 7, 8, 10], tension: 0.7, isDominant: true, characteristicOffset: 4 },
  'V6/5/iv': { roman: 'V6/5/iv', rootOffset: 0, intervals: [0, 4, 7, 10], bassOffset: 4, scaleOffsets: [0, 2, 4, 5, 7, 8, 10], tension: 0.72, isDominant: true, characteristicOffset: 4 },
  'V/V': { roman: 'V/V', rootOffset: 2, intervals: [0, 4, 7, 10], bassOffset: 2, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.8, isDominant: true, characteristicOffset: 6 },
  'V6/5/V': { roman: 'V6/5/V', rootOffset: 2, intervals: [0, 4, 7, 10], bassOffset: 6, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.8, isDominant: true, characteristicOffset: 6 },
  'vii°7/V': { roman: 'vii°7/V', rootOffset: 6, intervals: [0, 3, 6, 9], bassOffset: 6, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.88, isDominant: true, characteristicOffset: 6 },
  'vii°7/V(ped)': { roman: 'vii°7/V', rootOffset: 6, intervals: [0, 3, 6, 9], bassOffset: 7, scaleOffsets: [0, 2, 3, 6, 7, 9, 11], tension: 0.9, isDominant: true, isPedal: true, characteristicOffset: 6 },
};

const MAJOR_BLUEPRINTS: Record<ProgressionId, Record<8 | 12 | 16, readonly string[]>> = {
  classical_drive: {
    8: ['I', 'V6', 'vi', 'V/V', 'V', 'IV', 'V7', 'I'],
    12: ['I', 'I6', 'IV', 'V/V', 'V', 'vi', 'ii6', 'V', 'I6', 'IV', 'V7', 'I'],
    16: ['I', 'V6', 'vi', 'iii', 'IV', 'I6', 'V/V', 'V', 'I', 'V/ii', 'ii', 'V/V', 'V', 'vi', 'V7', 'I'],
  },
  circle_of_fifths: {
    8: ['I', 'IV', 'vii°', 'iii', 'vi', 'ii', 'V7', 'I'],
    12: ['I', 'IV', 'vii°', 'iii', 'vi', 'ii', 'V/V', 'V', 'I6', 'ii6', 'V7', 'I'],
    16: ['I', 'vi', 'IV', 'V', 'I', 'IV', 'vii°', 'iii', 'vi', 'ii', 'V/V', 'V', 'I6', 'ii6', 'V7', 'I'],
  },
  polo_cantabile: {
    8: ['I', 'V6/5', 'I6', 'IV', 'ii6', 'vi', 'V7', 'I'],
    12: ['I', 'V6/5', 'I6', 'IV', 'ii6', 'V/vi', 'vi', 'V/V', 'V', 'ii6', 'V7', 'I'],
    16: ['I', 'V6/5', 'I6', 'IV', 'ii6', 'V7', 'I', 'V', 'I', 'V/ii', 'ii', 'V/vi', 'vi', 'ii6', 'V7', 'I'],
  },
  chromatic_ladder: {
    8: ['I', 'V6/5/ii', 'ii', 'V6/5/iii', 'IV', 'vii°7/V', 'V7', 'I'],
    12: ['I', 'V6/5/ii', 'ii', 'V6/5/iii', 'iii', 'IV', 'vii°7/V', 'V', 'I6', 'ii6', 'V7', 'I'],
    16: ['I', 'V6/5/ii', 'ii', 'V7', 'I', 'V6/5/vi', 'vi', 'V/V', 'V', 'I6', 'IV', 'vii°7/V', 'V', 'ii6', 'V7', 'I'],
  },
  bariolage_pedal: {
    8: ['I', 'V6/4', 'vi6', 'V/V', 'V(ped)', 'IV', 'V7', 'I'],
    12: ['I', 'V6/4', 'vi6', 'V4/2', 'I6', 'V/V', 'V(ped)', 'vii°7/V(ped)', 'I6/4', 'ii6', 'V7', 'I'],
    16: ['I', 'V6/4', 'vi6', 'V4/2', 'I6', 'IV', 'V/V', 'V', 'vi', 'V/ii', 'ii', 'V(ped)', 'vii°7/V(ped)', 'I6/4', 'V7', 'I'],
  },
  modulating_to_dominant: {
    8: ['I', 'I6', 'V/V', 'V', 'V6/5/V', 'V', 'V7', 'I'],
    12: ['I', 'V6', 'I6', 'V/V', 'V', 'V6/5/V', 'V', 'vi', 'ii6', 'bII6', 'V7', 'I'],
    16: ['I', 'V6', 'I6', 'IV', 'V/V', 'V', 'V6/5/V', 'V', 'vi', 'V6/5/ii', 'ii', 'bII6', 'I6/4', 'ii6', 'V7', 'I'],
  },
  neapolitan_dramatic: {
    8: ['I', 'vi', 'iv', 'bII6', 'I6/4', 'vii°7/V', 'V7', 'I'],
    12: ['I', 'V6/5', 'vi', 'V/ii', 'ii', 'iv', 'bII6', 'I6/4', 'vii°7/V', 'V', 'V7', 'I'],
    16: ['I', 'V6/5', 'I6', 'V6/5/ii', 'ii', 'V/V', 'V', 'vi', 'iv', 'bVI', 'bII6', 'vii°7/V', 'I6/4', 'ii6', 'V7', 'I'],
  },
  dominant_pedal_climax: {
    8: ['I', 'I6', 'IV', 'V(ped)', 'vii°7/V(ped)', 'I6/4', 'V7', 'I'],
    12: ['I', 'V6', 'vi', 'IV', 'ii6', 'V/V', 'V(ped)', 'vii°7/V(ped)', 'I6/4', 'ii6', 'V7', 'I'],
    16: ['I', 'V6', 'I6', 'IV', 'ii6', 'V6/5', 'I', 'V/V', 'V(ped)', 'vii°7/V(ped)', 'I6/4', 'V(ped)', 'vi', 'ii6', 'V7', 'I'],
  },
  modal_mixture_lyric: {
    8: ['I', 'IV', 'iv', 'I6', 'bVI', 'ii6', 'V7', 'I'],
    12: ['I', 'I6', 'IV', 'iv', 'I6', 'V/vi', 'vi', 'bVI', 'bVII', 'ii6', 'V7', 'I'],
    16: ['I', 'V6/5', 'I6', 'IV', 'iv', 'I6', 'V/V', 'V', 'bVI', 'bVII', 'I6', 'iv', 'bII6', 'I6/4', 'V7', 'I'],
  },
  bach_circle_sequence: {
    8: ['I', 'IV', 'vii°', 'iii', 'vi', 'ii6', 'V7', 'I'],
    12: ['I', 'IV', 'vii°', 'iii', 'vi', 'V/ii', 'ii', 'V/V', 'V', 'ii6', 'V7', 'I'],
    16: ['I', 'IV', 'vii°', 'iii', 'vi', 'ii', 'V/V', 'V', 'I6', 'V6/5/ii', 'ii', 'bII6', 'I6/4', 'ii6', 'V7', 'I'],
  },
};

const MINOR_BLUEPRINTS: Record<ProgressionId, Record<8 | 12 | 16, readonly string[]>> = {
  classical_drive: {
    8: ['i', 'V6', 'VI', 'V', 'i6', 'iv', 'V7', 'i'],
    12: ['i', 'i6', 'iv', 'V', 'i', 'VI', 'ii°6', 'V', 'iv', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6', 'VI', 'III', 'iv', 'i6', 'ii°6', 'V', 'i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V7', 'i'],
  },
  circle_of_fifths: {
    8: ['i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V7', 'i'],
    12: ['i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V7', 'i', 'iv', 'ii°6', 'V7', 'i'],
    16: ['i', 'VI', 'iv', 'V', 'i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V7', 'i', 'iv', 'ii°6', 'V7', 'i'],
  },
  polo_cantabile: {
    8: ['i', 'V6/5', 'i6', 'iv', 'VII', 'III', 'V7', 'i'],
    12: ['i', 'V6/5', 'i6', 'iv', 'VII', 'III', 'VI', 'ii°6', 'i6/4', 'iv', 'V7', 'i'],
    16: ['i', 'V6/5', 'i6', 'iv', 'VII', 'III', 'ii°6', 'V', 'i', 'iv', 'VI', 'ii°6', 'i6/4', 'iv', 'V7', 'i'],
  },
  chromatic_ladder: {
    8: ['i', 'V6/5/iv', 'iv', 'V6/5/V', 'VI', 'ii°6', 'V7', 'i'],
    12: ['i', 'V6/5/iv', 'iv', 'VII', 'III', 'VI', 'vii°7/V', 'V', 'i6', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6/5/iv', 'iv', 'V', 'i', 'VII', 'III', 'V/iv', 'iv', 'VI', 'vii°7/V', 'V', 'i6', 'ii°6', 'V7', 'i'],
  },
  bariolage_pedal: {
    8: ['i', 'V6/4', 'VI6', 'V/V', 'V(ped)', 'iv', 'V7', 'i'],
    12: ['i', 'V6/4', 'VI6', 'V4/2', 'i6', 'bII6', 'V(ped)', 'vii°7/V(ped)', 'i6/4', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6/4', 'VI6', 'V4/2', 'i6', 'iv', 'V/III', 'III', 'VI', 'bII6', 'vii°7/V', 'V(ped)', 'vii°7/V(ped)', 'i6/4', 'V7', 'i'],
  },
  modulating_to_dominant: {
    8: ['i', 'i6', 'V/III', 'III', 'V6/5/V', 'V', 'V7', 'i'],
    12: ['i', 'V6', 'i6', 'V/III', 'III', 'V6/5/V', 'V', 'VI', 'bII6', 'i6/4', 'V7', 'i'],
    16: ['i', 'V6', 'i6', 'iv', 'V/III', 'III', 'V6/5/V', 'V', 'VI', 'V6/5/iv', 'iv', 'bII6', 'i6/4', 'ii°6', 'V7', 'i'],
  },
  neapolitan_dramatic: {
    8: ['i', 'V6/5', 'iv', 'bII6', 'vii°7/V', 'i6/4', 'V7', 'i'],
    12: ['i', 'V6/5', 'i6', 'V6/5/iv', 'iv', 'VI', 'bII6', 'vii°7/V', 'i6/4', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6/5', 'i6', 'V6/5/iv', 'iv', 'VII', 'III', 'VI', 'V/V', 'V', 'bII6', 'vii°7/V', 'i6/4', 'ii°6', 'V7', 'i'],
  },
  dominant_pedal_climax: {
    8: ['i', 'i6', 'iv', 'V(ped)', 'vii°7/V(ped)', 'i6/4', 'V7', 'i'],
    12: ['i', 'V6', 'VI', 'iv', 'ii°6', 'V/V', 'V(ped)', 'vii°7/V(ped)', 'i6/4', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6', 'i6', 'iv', 'ii°6', 'V6/5', 'i', 'V/V', 'V(ped)', 'vii°7/V(ped)', 'i6/4', 'V(ped)', 'bII6', 'ii°6', 'V7', 'i'],
  },
  modal_mixture_lyric: {
    8: ['i', 'IV', 'iv', 'i6', 'bII6', 'ii°6', 'V7', 'i'],
    12: ['i', 'i6', 'IV', 'iv', 'V/III', 'III', 'VI', 'bII6', 'i6/4', 'ii°6', 'V7', 'i'],
    16: ['i', 'V6/5', 'i6', 'IV', 'iv', 'i6', 'V/III', 'III', 'VI', 'iv', 'bII6', 'vii°7/V', 'i6/4', 'ii°6', 'V7', 'i'],
  },
  bach_circle_sequence: {
    8: ['i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V7', 'i'],
    12: ['i', 'iv', 'VII', 'III', 'VI', 'bII6', 'vii°7/V', 'V', 'i6', 'ii°6', 'V7', 'i'],
    16: ['i', 'iv', 'VII', 'III', 'VI', 'ii°6', 'V/V', 'V', 'i6', 'V6/5/iv', 'iv', 'bII6', 'i6/4', 'ii°6', 'V7', 'i'],
  },
};

export function selectProgressionId(
  skillId: SkillId,
  archetypeId: string,
  level: number,
  rng: () => number,
): ProgressionId {
  if (archetypeId === 'bow_bariolage') return 'bariolage_pedal';
  const r = rng();
  if (skillId === 'double_stops' || skillId === 'crossed_double_stops') {
    if (level >= 6 && r < 0.25) return 'chromatic_ladder';
    if (level >= 5 && r < 0.48) return 'modal_mixture_lyric';
    if (level >= 4 && r < 0.65) return 'modulating_to_dominant';
    return r < 0.85 ? 'polo_cantabile' : 'classical_drive';
  }
  if (skillId === 'arpeggios') {
    if (archetypeId === 'arp_dom7_dim7') return r < 0.55 ? 'chromatic_ladder' : 'neapolitan_dramatic';
    if (archetypeId === 'arp_kreutzer_12') return r < 0.55 ? 'neapolitan_dramatic' : 'dominant_pedal_climax';
    if (level >= 5 && r < 0.35) return 'modulating_to_dominant';
    if (r < 0.65) return 'bach_circle_sequence';
    return 'circle_of_fifths';
  }
  if (skillId === 'shifting') {
    if (level >= 5 && r < 0.32) return 'modal_mixture_lyric';
    if (level >= 4 && r < 0.6) return 'modulating_to_dominant';
    return r < 0.8 ? 'polo_cantabile' : 'classical_drive';
  }
  if (skillId === 'agility') {
    if (archetypeId === 'agil_chromatic' && level >= 4) {
      return r < 0.5 ? 'chromatic_ladder' : 'neapolitan_dramatic';
    }
    if (level >= 5 && r < 0.35) return 'dominant_pedal_climax';
    if (r < 0.65) return 'modulating_to_dominant';
    return 'bach_circle_sequence';
  }
  // bowing
  if (level >= 5 && r < 0.32) return 'modulating_to_dominant';
  if (level >= 4 && r < 0.55) return 'dominant_pedal_climax';
  return r < 0.78 ? 'bach_circle_sequence' : 'classical_drive';
}

export function getHarmonicProgression(
  id: ProgressionId,
  keySig: string,
  barCount: 8 | 12 | 16,
): ChordSpec[] {
  const key = getKeySpec(keySig);
  const dict = key.isMinor ? MINOR_CHORDS : MAJOR_CHORDS;
  const fallbackTonic = key.isMinor ? MINOR_CHORDS.i : MAJOR_CHORDS.I;
  const blueprint = (key.isMinor ? MINOR_BLUEPRINTS : MAJOR_BLUEPRINTS)[id][barCount];
  return blueprint.map((roman) => dict[roman] ?? fallbackTonic);
}

/**
 * Returns the characteristic pitch class (0..11) that defines a secondary dominant,
 * diminished-7th, Neapolitan, or modal-mixture chord (e.g. F# on V6/5/ii in F major,
 * Bb on bII6 in A minor), or null for plain diatonic triads.
 */
export function getChordCharacteristicPc(keySig: string, chord: ChordSpec): number | null {
  if (chord.characteristicOffset === undefined) return null;
  const key = getKeySpec(keySig);
  return (key.tonicPc + chord.characteristicOffset + 12) % 12;
}

/* ============================================================================
 * 3. Pitch Pool & Phrase Climax Contour Helpers
 * ========================================================================== */

export function buildChordMidiPool(
  keySig: string,
  chord: ChordSpec,
  minMidi: number,
  maxMidi: number,
): number[] {
  const key = getKeySpec(keySig);
  const allowedPcs = new Set(
    chord.intervals.map((iv) => (key.tonicPc + chord.rootOffset + iv) % 12),
  );
  const pool: number[] = [];
  for (let m = Math.max(55, minMidi); m <= Math.min(100, maxMidi); m++) {
    if (allowedPcs.has(((m % 12) + 12) % 12)) {
      pool.push(m);
    }
  }
  return pool;
}

export function buildScaleMidiPool(
  keySig: string,
  chord: ChordSpec,
  minMidi: number,
  maxMidi: number,
  ascending = true,
): number[] {
  const key = getKeySpec(keySig);
  let offsets = chord.scaleOffsets;
  // Enforce melodic minor descending (natural minor b7, b6) on non-dominant minor chords
  if (key.isMinor && !ascending && !chord.isDominant && chord.roman !== 'i6/4') {
    offsets = NAT_MIN_SCALE;
  }
  const allowedPcs = new Set(offsets.map((off) => (key.tonicPc + off) % 12));
  const pool: number[] = [];
  for (let m = Math.max(55, minMidi); m <= Math.min(100, maxMidi); m++) {
    if (allowedPcs.has(((m % 12) + 12) % 12)) {
      pool.push(m);
    }
  }
  return pool;
}

export function nearestMidiInPool(target: number, pool: readonly number[], exclude?: number): number {
  if (pool.length === 0) return Math.round(target);
  let best = pool[0];
  let bestDist = Infinity;
  for (const m of pool) {
    if (exclude !== undefined && m === exclude && pool.length > 1) continue;
    const d = Math.abs(m - target);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

/**
 * Returns a musically shaped target MIDI pitch for a given bar index so every study
 * exhibits a rising lyrical arc with a clear climax at 65%–78% of the piece and a
 * balanced descent into the V7 -> I/i cadence.
 */
export function getPhraseContourTarget(
  barIndex: number,
  barCount: number,
  lowMidi: number,
  highMidi: number,
): number {
  const progress = barCount <= 1 ? 0 : barIndex / (barCount - 1);
  // Climax sits at ~0.70 (bar 5 of 8, bars 8-9 of 12, bars 10-12 of 16)
  let norm: number;
  if (progress <= 0.35) {
    // Opening phrase: warm mid-low rise with half-cadence lift
    norm = 0.25 + (progress / 0.35) * 0.32;
  } else if (progress <= 0.72) {
    // Sequential climb to expressive climax
    norm = 0.48 + ((progress - 0.35) / 0.37) * 0.52;
  } else if (progress < 0.92) {
    // Expressive dominant preparation
    norm = 0.85 - ((progress - 0.72) / 0.2) * 0.35;
  } else {
    // Final tonic arrival in resonant mid register
    norm = 0.35;
  }
  return Math.round(lowMidi + norm * (highMidi - lowMidi));
}

/* ============================================================================
 * 4. Canonical Kreutzer #2 Bowing Permutation Catalog (12 Variants)
 * ========================================================================== */

export type BowingPatternId =
  | 'k2_detache'
  | 'k2_slur_2_2'
  | 'k2_slur_4'
  | 'k2_slur_3_1'
  | 'k2_slur_1_3'
  | 'k2_slur_1_2_1'
  | 'k2_slur_2_det_2'
  | 'k2_hooked_3_1'
  | 'k2_slur_8'
  | 'k2_slurred_stacc_4'
  | 'k2_uneven_accents'
  | 'k2_cross_accent_slur';

export interface BowingPatternSpec {
  id: BowingPatternId;
  label: string;
  minLevel: number;
  /** Group sizes summing to 4 (per beat) or 8 (per 2 beats). */
  slurGroups: readonly number[];
  /** Articulation applied to detached or all notes in the pattern. */
  articulation?: ArticulationType;
  /** If true, apply articulation to notes inside slurs (slurred staccato / hooked). */
  articulateInsideSlur?: boolean;
  /** If true, use dotted-8th + 16th hooked rhythm instead of straight 16ths. */
  isHookedDotted?: boolean;
  /** If true, rotate accent across 16th positions 0..3 across beats. */
  rotatingAccent?: boolean;
  coachingCue: string;
}

export const KREUTZER2_PATTERNS: readonly BowingPatternSpec[] = [
  {
    id: 'k2_detache',
    label: 'Broad Détaché',
    minLevel: 1,
    slurGroups: [1, 1, 1, 1],
    coachingCue: 'Keep the bow broad and singing in the middle; shape the top notes as a melody.',
  },
  {
    id: 'k2_slur_2_2',
    label: 'Slurs 2+2',
    minLevel: 1,
    slurGroups: [2, 2],
    coachingCue: 'Balance bow division evenly across each 2-note slur with relaxed string crossings.',
  },
  {
    id: 'k2_slur_4',
    label: '4-Note Legato Slurs',
    minLevel: 2,
    slurGroups: [4],
    coachingCue: 'Save bow on beats 1 and 3 so every 4-note slur finishes with warm core resonance.',
  },
  {
    id: 'k2_slur_3_1',
    label: 'Asymmetric 3+1 Slurs',
    minLevel: 3,
    slurGroups: [3, 1],
    articulation: 'staccato',
    coachingCue: 'Use a swift, relaxed bow recovery on the single detached 16th to reset the bow plane.',
  },
  {
    id: 'k2_slur_1_3',
    label: 'Upbeat 1+3 Slurs',
    minLevel: 3,
    slurGroups: [1, 3],
    articulation: 'accent',
    coachingCue: 'Release weight after the crisp first note so the 3-note slur floats effortlessly.',
  },
  {
    id: 'k2_slur_1_2_1',
    label: 'Syncopated 1+2+1 Slurs',
    minLevel: 4,
    slurGroups: [1, 2, 1],
    coachingCue: 'Keep bow changes supple on off-beats; let the harmonic peaks breathe naturally.',
  },
  {
    id: 'k2_slur_2_det_2',
    label: 'Slur 2 + Crisp Martelé 2',
    minLevel: 4,
    slurGroups: [2, 1, 1],
    articulation: 'martele',
    coachingCue: 'Contrast velvety 2-note slurs with clean index-finger bites on the two detached notes.',
  },
  {
    id: 'k2_hooked_3_1',
    label: 'Hooked Dotted Bowing',
    minLevel: 4,
    slurGroups: [2, 2],
    articulation: 'staccato',
    articulateInsideSlur: true,
    isHookedDotted: true,
    coachingCue: 'Stop the bow crisply before each hooked 16th so the dotted pulse dances lightly.',
  },
  {
    id: 'k2_slur_8',
    label: '8-Note Long-Line Slurs',
    minLevel: 5,
    slurGroups: [8],
    coachingCue: 'Conserve bow speed near the frog and glide the right elbow smoothly across strings.',
  },
  {
    id: 'k2_slurred_stacc_4',
    label: 'Slurred Staccato (4)',
    minLevel: 6,
    slurGroups: [4],
    articulation: 'staccato',
    articulateInsideSlur: true,
    coachingCue: 'Bite and release lightly from the index finger in the upper half without wrist tension.',
  },
  {
    id: 'k2_uneven_accents',
    label: 'Rotating Accents',
    minLevel: 5,
    slurGroups: [1, 1, 1, 1],
    rotatingAccent: true,
    coachingCue: 'Pronate cleanly on each marked accent while keeping the surrounding notes buoyant.',
  },
  {
    id: 'k2_cross_accent_slur',
    label: 'Cross-Beat Syncopated Slurs',
    minLevel: 6,
    slurGroups: [1, 2, 2, 2, 1],
    coachingCue: 'Lean gently into each cross-beat slur while keeping the left hand calm and even.',
  },
];

export function selectKreutzer2Pattern(
  level: number,
  preferredId: string | undefined,
  rng: () => number,
): BowingPatternSpec {
  if (preferredId) {
    const exact = KREUTZER2_PATTERNS.find((p) => p.id === preferredId);
    if (exact && exact.minLevel <= Math.ceil(level)) {
      return exact;
    }
  }
  const eligible = KREUTZER2_PATTERNS.filter((p) => p.minLevel <= Math.ceil(level));
  const pool = eligible.length > 0 ? eligible : [KREUTZER2_PATTERNS[0]];
  // Prefer richer patterns near the player's current level rather than always L1 détaché
  const upperHalf = pool.filter((p) => p.minLevel >= Math.max(1, Math.floor(level) - 3));
  const pickFrom = upperHalf.length > 0 ? upperHalf : pool;
  return pickFrom[Math.floor(rng() * pickFrom.length)];
}

/* ============================================================================
 * 5. Bariolage Open-String Pairing Helper
 * ========================================================================== */

export interface BariolagePair {
  openString: ViolinString;
  stoppedString: ViolinString;
  openMidi: number;
  romanOpen: string;
  romanStopped: string;
}

export function getBariolageOpenString(keySig: string): BariolagePair {
  const key = getKeySpec(keySig);
  // Choose an open string that is a strong scale degree (tonic, dominant, or mediant) in the key
  const eDegree = (4 - key.tonicPc + 12) % 12; // E = 4
  const aDegree = (9 - key.tonicPc + 12) % 12; // A = 9
  const dDegree = (2 - key.tonicPc + 12) % 12; // D = 2
  const strong = new Set([0, 7, 4, 3, 5]);
  if (strong.has(eDegree)) {
    return { openString: 'E', stoppedString: 'A', openMidi: 76, romanOpen: 'I', romanStopped: 'II' };
  }
  if (strong.has(aDegree)) {
    return { openString: 'A', stoppedString: 'D', openMidi: 69, romanOpen: 'II', romanStopped: 'III' };
  }
  if (strong.has(dDegree)) {
    return { openString: 'D', stoppedString: 'G', openMidi: 62, romanOpen: 'III', romanStopped: 'IV' };
  }
  return { openString: 'A', stoppedString: 'D', openMidi: 69, romanOpen: 'II', romanStopped: 'III' };
}

/* ============================================================================
 * 6. Expressive Titles, Tempo Markings & Conservatory Coaching Cues
 * ========================================================================== */

export function pickTempoMarking(
  skillId: SkillId,
  archetypeId: string,
  tempoBpm: number,
  physicalState: PhysicalState,
  rng: () => number,
): string {
  if (physicalState === 'gentle_cooldown') return 'Andante cantabile';
  if (physicalState === 'bow_arm_recovery') return 'Adagio espressivo';

  if (skillId === 'double_stops' || skillId === 'crossed_double_stops') {
    if (archetypeId === 'ds_octaves_1_4' || archetypeId === 'ds_fingered_octaves') {
      return tempoBpm >= 100 ? 'Allegro risoluto' : 'Moderato maestoso';
    }
    const marks = ['Andante cantabile', 'Moderato espressivo', 'Con moto cantabile', 'Andantino grazioso'];
    return marks[Math.floor(rng() * marks.length)];
  }
  if (skillId === 'shifting') {
    if (archetypeId === 'shift_leap') return 'Moderato espressivo';
    return tempoBpm >= 96 ? 'Allegretto cantabile' : 'Andante cantabile';
  }
  if (skillId === 'arpeggios') {
    if (archetypeId === 'arp_kreutzer_12') return 'Allegro brillante';
    return tempoBpm >= 100 ? 'Allegro scorrevole' : 'Allegretto grazioso';
  }
  if (skillId === 'agility') {
    if (archetypeId === 'agil_trill_etude') return 'Moderato grazioso';
    return tempoBpm >= 112 ? 'Allegro brillante' : 'Allegretto leggiero';
  }
  // bowing
  if (archetypeId === 'bow_spiccato') return 'Allegro leggiero';
  if (archetypeId === 'bow_bariolage') return 'Allegretto brillante';
  if (archetypeId === 'bow_detache_martele') return 'Allegro risoluto';
  return tempoBpm >= 108 ? 'Allegro vivo' : 'Allegro moderato';
}

export interface TitleAndCue {
  title: string;
  subtitle: string;
  coachingNote: string;
  practiceFocus: string[];
}

export function buildEtudeTitleAndCue(
  skillId: SkillId,
  archetypeId: string,
  keySig: string,
  bowingPattern: BowingPatternSpec | undefined,
  physicalState: PhysicalState,
): TitleAndCue {
  const key = getKeySpec(keySig);
  const recoverySuffix =
    physicalState === 'left_hand_recovery'
      ? ' — Relaxed LH Recovery'
      : physicalState === 'bow_arm_recovery'
        ? ' — Gentle Bow Recovery'
        : '';

  if (skillId === 'shifting') {
    const map: Record<string, TitleAndCue> = {
      shift_same_finger: {
        title: `Fiorillo & Kreutzer Cantabile in ${key.displayName}`,
        subtitle: `Same-Finger Singing Shifts${recoverySuffix}`,
        coachingNote: 'Release finger pressure slightly into the glide; sing across the shift with Fiorillo-style cantabile elasticity.',
        practiceFocus: ['Same-finger legato shift', 'Thumb moves with the hand', 'Fiorillo singing phrase arc'],
      },
      shift_old_finger: {
        title: `Fiorillo Melodic Study in ${key.displayName}`,
        subtitle: `Guide-Finger Cantabile Shifts${recoverySuffix}`,
        coachingNote: 'Let the departing finger lead quietly along the string before dropping the target finger into a resonant arrival.',
        practiceFocus: ['Old-finger guide shift', 'Clean arrival intonation', 'Smooth bow speed across shift'],
      },
      shift_new_finger: {
        title: `Gaviniès Lyrical Study in ${key.displayName}`,
        subtitle: `Expressive Sul A / Sul G New-Finger Shifts${recoverySuffix}`,
        coachingNote: 'Keep the bow flowing smoothly across each expressive shift and balance into the upper-position singing peak.',
        practiceFocus: ['New-finger expressive shift', 'Gaviniès cantabile tone', 'Upper-position balance'],
      },
      shift_half_whole: {
        title: `Dont & Kreutzer Position Study in ${key.displayName}`,
        subtitle: `Chromatic & Adjacent-Position Shifts${recoverySuffix}`,
        coachingNote: 'Keep the left elbow supple as the hand climbs smoothly through adjacent positions with Dont-style clarity.',
        practiceFocus: ['Adjacent-position clarity', 'Relaxed hand frame', 'Sequential harmonic phrasing'],
      },
      shift_leap: {
        title: `Gaviniès Expressive Study in ${key.displayName}`,
        subtitle: `Wide Lyrical Interval Leaps${recoverySuffix}`,
        coachingNote: 'Hear the target pitch before moving; let the arm swing cleanly under the violin into wide cantabile leaps.',
        practiceFocus: ['Accurate wide interval leaps', 'Arm-led shifting', 'Resonant Gaviniès landings'],
      },
      shift_string_cross: {
        title: `Dont Flowing Study in ${key.displayName}`,
        subtitle: `String-Crossing Position Shifts${recoverySuffix}`,
        coachingNote: 'Coordinate left-hand position changes smoothly with the right elbow’s string level across chromatic harmonies.',
        practiceFocus: ['Coordinated string-cross shifts', 'Even legato tone', 'Chromatic voice leading'],
      },
    };
    return map[archetypeId] ?? map.shift_old_finger;
  }

  if (skillId === 'arpeggios') {
    const map: Record<string, TitleAndCue> = {
      arp_triad_2str: {
        title: `Bach & Kreutzer Prelude in ${key.displayName}`,
        subtitle: `2-String Melodic Broken Triads${recoverySuffix}`,
        coachingNote: 'Shape the top pitch of each broken triad like a vocal line; keep the bow arm fluid and singing.',
        practiceFocus: ['Compound melody phrasing', 'Fluid string crossings', 'Clean triad intonation'],
      },
      arp_triad_3_4str: {
        title: `Bach-Style Compound Prelude in ${key.displayName}`,
        subtitle: `3- & 4-String Arpeggio Waves${recoverySuffix}`,
        coachingNote: 'Keep the right elbow tracking smoothly across all four string planes while projecting bass and soprano voices.',
        practiceFocus: ['4-string plane fluidity', '3-voice compound melody', 'Dynamic wave arc'],
      },
      arp_dom7_dim7: {
        title: `Dont & Mazas Harmonic Study in ${key.displayName}`,
        subtitle: `Chromatic 7th & Neapolitan Arpeggios${recoverySuffix}`,
        coachingNote: 'Lean expressively into the diminished-7th and Neapolitan tensions before releasing into each resolution.',
        practiceFocus: ['Dominant & dim7 hand frames', 'Expressive chromatic tension', 'Clean string crossings'],
      },
      arp_harmonic_cycle: {
        title: `Mazas Concert Arpeggio Study in ${key.displayName}`,
        subtitle: `Shifting Broken-Chord Cycle${recoverySuffix}`,
        coachingNote: 'Prepare each position shift on the lower string so the upper arpeggio peak blooms with Mazas-style brilliance.',
        practiceFocus: ['Shifting arpeggio frames', 'High-register clarity', 'Modulatory harmonic drive'],
      },
      arp_kreutzer_12: {
        title: `Kreutzer #12 & Paganini-Style Study in ${key.displayName}`,
        subtitle: `Sweeping 2-Bar 4-String Arpeggio Arches${recoverySuffix}`,
        coachingNote: 'Use compact circular bow motion in the middle of the bow and let every 2-bar arch soar cleanly to its apex.',
        practiceFocus: ['Kreutzer #12 sweeping arches', 'Left-hand chord blocking', 'Paganini-style agility'],
      },
    };
    return map[archetypeId] ?? map.arp_triad_3_4str;
  }

  if (skillId === 'double_stops') {
    const map: Record<string, TitleAndCue> = {
      polo_drone_melody: {
        title: `Enrico Polo Study in ${key.displayName}`,
        subtitle: `Open-String Drone & Singing Melody${recoverySuffix}`,
        coachingNote: 'Balance equal bow weight on both strings and tune every stopped interval cleanly against the ringing drone.',
        practiceFocus: ['Equal 2-string bow weight', 'Resonant drone intonation', 'Cantabile phrasing'],
      },
      polo_cantabile_thirds: {
        title: `Enrico Polo Cantabile in ${key.displayName}`,
        subtitle: `Italianate 3rds, Suspensions & Counterpoint${recoverySuffix}`,
        coachingNote: 'Let the upper voice sing warmly while preparing each lower finger cleanly; lean into every 4–3 and 7–6 suspension.',
        practiceFocus: ['Italianate cantabile 3rds', 'Contrary & oblique motion', 'Two-string bow balance'],
      },
      polo_cantabile_sixths: {
        title: `Enrico Polo Lyrical Study in ${key.displayName}`,
        subtitle: `Expressive Melodic 6ths & Voice Leading${recoverySuffix}`,
        coachingNote: 'Draw a warm, unhurried bow across both strings; listen for the sweet overtone ring and contrary resolutions.',
        practiceFocus: ['Resonant major/minor 6ths', 'Smooth contrary voice leading', 'Relaxed thumb balance'],
      },
      ds_octaves_1_4: {
        title: `Kreutzer & Gaviniès Octave Study in ${key.displayName}`,
        subtitle: `Melodic 1–4 Octaves${recoverySuffix}`,
        coachingNote: 'Keep the 1–4 frame poised and proportional as you climb; listen for the ringing octave overtone.',
        practiceFocus: ['Consistent 1–4 octave frame', 'Smooth gliding shifts', 'Pure octave tuning'],
      },
      ds_unisons: {
        title: `Polo Intonation Study in ${key.displayName}`,
        subtitle: `Resonant Unisons & Double Stops${recoverySuffix}`,
        coachingNote: 'Blend both strings into one pure singing pitch on each unison; keep the hand completely relaxed.',
        practiceFocus: ['Beat-free unison tuning', 'Balanced bow contact', 'Lyrical phrasing'],
      },
      ds_tenths: {
        title: `Paganini & Polo Study in ${key.displayName}`,
        subtitle: `Expressive 10ths & Upper-Position Frame${recoverySuffix}`,
        coachingNote: 'Open the hand from the base knuckles in upper positions without locking the thumb or wrist.',
        practiceFocus: ['Relaxed 1–4 tenth reach', 'Upper-position resonance', 'Warm cantabile tone'],
      },
      ds_fingered_octaves: {
        title: `Dont & Polo Virtuoso Study in ${key.displayName}`,
        subtitle: `Melodic Fingered Octaves${recoverySuffix}`,
        coachingNote: 'Alternate the 1–3 and 2–4 frames smoothly with minimal finger lift for seamless legato.',
        practiceFocus: ['1–3 / 2–4 octave alternation', 'Compact finger action', 'Pure octave intonation'],
      },
    };
    return map[archetypeId] ?? map.polo_cantabile_thirds;
  }

  if (skillId === 'crossed_double_stops') {
    const map: Record<string, TitleAndCue> = {
      cds_anchor_crossing: {
        title: `Enrico Polo Crossed-Finger Study in ${key.displayName}`,
        subtitle: `Oblique Anchor-Finger Crossings${recoverySuffix}`,
        coachingNote: 'Keep the anchor finger planted lightly while the moving voice crosses cleanly above and below it.',
        practiceFocus: ['Sustained anchor finger', 'Clean voice crossing', 'Two-voice Italianate phrasing'],
      },
      cds_thirds_interlock: {
        title: `Enrico Polo Study in ${key.displayName}`,
        subtitle: `Interlocked Crossed-Finger 3rds${recoverySuffix}`,
        coachingNote: 'Prepare fingers 1–3 cleanly beneath 2–4 so every 3rd connects in true cantabile legato.',
        practiceFocus: ['Scissor preparation (1–3 / 2–4)', 'Connected legato 3rds', 'Relaxed knuckle release'],
      },
      cds_sixths_swap: {
        title: `Enrico Polo Study in ${key.displayName}`,
        subtitle: `Shared-Finger String-Swap 6ths${recoverySuffix}`,
        coachingNote: 'Roll the shared finger smoothly across the adjacent string without lifting high; keep the upper melody singing.',
        practiceFocus: ['Shared-finger string pivot', 'Minimal finger lift', 'Warm Polo 6ths'],
      },
      cds_polo_two_voice: {
        title: `Enrico Polo & Bach Polyphonic Study in ${key.displayName}`,
        subtitle: `2-Voice Cantabile & Suspensions${recoverySuffix}`,
        coachingNote: 'Lean expressively into each 4–3 and 7–6 suspension before resolving; keep both independent voices clear.',
        practiceFocus: ['Bach/Polo contrapuntal balance', 'Expressive suspensions', 'Fluent crossed-finger pivots'],
      },
    };
    return map[archetypeId] ?? map.cds_sixths_swap;
  }

  if (skillId === 'agility') {
    const map: Record<string, TitleAndCue> = {
      agil_melodic_frames: {
        title: `Kreutzer & Mazas Agility Study in ${key.displayName}`,
        subtitle: `Brisk Melodic Finger Frames${recoverySuffix}`,
        coachingNote: 'Drop fingertips crisply from the base knuckles while shaping each changing motivic cell with buoyancy.',
        practiceFocus: ['Crisp finger articulation', 'Half-step frame awareness', 'Motivic Classical phrasing'],
      },
      agil_trill_etude: {
        title: `Mazas & Fiorillo Ornament Study in ${key.displayName}`,
        subtitle: `Measured Melodic Trills & Turns${recoverySuffix}`,
        coachingNote: 'Lift the trilling finger briskly for clarity and let the melody breathe across every harmonic change.',
        practiceFocus: ['Elastic trill release', '3rd–4th finger independence', 'Graceful cadential turns'],
      },
      agil_chromatic: {
        title: `Dont Chromatic Agility Study in ${key.displayName}`,
        subtitle: `Chromatic Voice Leading & Finger Independence${recoverySuffix}`,
        coachingNote: 'Glide smoothly through chromatic half steps with close finger spacing and clear harmonic arrival points.',
        practiceFocus: ['Even chromatic half steps', 'Dont finger independence', 'Directional phrasing'],
      },
      agil_extensions: {
        title: `Dont & Kreutzer Extension Study in ${key.displayName}`,
        subtitle: `Melodic High-4 & Low-1 Reaches${recoverySuffix}`,
        coachingNote: 'Reach cleanly for each marked extension without pulling the whole hand out of its home frame.',
        practiceFocus: ['Anchored hand frame', 'Accurate high-4 / low-1 reach', 'Clean intonation'],
      },
      agil_ds_trills: {
        title: `Kreutzer & Polo Study in ${key.displayName}`,
        subtitle: `Double-Stop Measured Trills${recoverySuffix}`,
        coachingNote: 'Keep the sustained harmonic voice rock-steady and light while the upper finger trills briskly.',
        practiceFocus: ['Independent finger agility', 'Steady double-stop bow', 'Relaxed left hand'],
      },
    };
    return map[archetypeId] ?? map.agil_melodic_frames;
  }

  // bowing
  if (archetypeId === 'bow_kreutzer2_perms' && bowingPattern) {
    return {
      title: `Kreutzer #2-Style Study in ${key.displayName}`,
      subtitle: `${bowingPattern.label}${recoverySuffix}`,
      coachingNote: bowingPattern.coachingCue,
      practiceFocus: [bowingPattern.label, 'Singable compound melody', 'Clean bow division'],
    };
  }
  const bowMap: Record<string, TitleAndCue> = {
    bow_detache_martele: {
      title: `Kreutzer & Mazas Martelé Study in ${key.displayName}`,
      subtitle: `Broad Détaché & Crisp Martelé${recoverySuffix}`,
      coachingNote: 'Catch the string cleanly before each martelé stroke and release immediately for ringing resonance.',
      practiceFocus: ['Crisp martelé bite & release', 'Upper-half bow control', 'Energetic phrasing'],
    },
    bow_string_cross_slurs: {
      title: `Fiorillo Legato Study in ${key.displayName}`,
      subtitle: `Elastic String-Crossing Slurs${recoverySuffix}`,
      coachingNote: 'Guide string crossings from a supple right elbow and wrist; sing the upper harmonic line with Fiorillo elasticity.',
      practiceFocus: ['Smooth adjacent-string slurs', 'Supple right elbow', 'Fiorillo singing legato'],
    },
    bow_hooked_staccato: {
      title: `Mazas Hooked-Bowing Study in ${key.displayName}`,
      subtitle: `Buoyant Hooked & Dotted Rhythms${recoverySuffix}`,
      coachingNote: 'Leave a crisp breath before each hooked upbeat while keeping the left hand completely relaxed.',
      practiceFocus: ['Crisp hooked staccato', 'Mazas rhythmic buoyancy', 'Balanced bow recovery'],
    },
    bow_spiccato: {
      title: `Mazas & Paganini-Style Spiccato in ${key.displayName}`,
      subtitle: `Playful Sautillé & Balance-Point Bounce${recoverySuffix}`,
      coachingNote: 'Find the bow’s natural balance point in the lower-middle and let the wrist stay light and elastic.',
      practiceFocus: ['Natural balance-point bounce', 'Light elastic right hand', 'Sparkling Mazas articulation'],
    },
    bow_bariolage: {
      title: `Bach & Fiorillo 3-Voice Bariolage in ${key.displayName}`,
      subtitle: `Compound-Melody Wave & Open-String Shimmer${recoverySuffix}`,
      coachingNote: 'Project the walking bass and singing top voice across 3 strings, then unleash the 4th-finger vs. open-string shimmer at the climax.',
      practiceFocus: ['3-voice compound melody', 'Bariolage color contrast (4 vs 0)', 'Supple wrist string waves'],
    },
  };
  return bowMap[archetypeId] ?? {
    title: `Kreutzer Bowing Study in ${key.displayName}`,
    subtitle: `Melodic Bowing Circuit${recoverySuffix}`,
    coachingNote: 'Keep the left hand effortless while shaping every phrase with resonant, singing bow speed.',
    practiceFocus: ['Resonant tone production', 'Balanced bow division', 'Musical phrasing'],
  };
}
