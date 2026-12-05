/**
 * Public-Domain Verbatim Violin Etude & Solo Repertoire Reference Library.
 *
 * STRICT PUBLIC-DOMAIN & VERBATIM ACCURACY POLICY:
 * - Every composer included here is strictly pre-1900 / >100 years public domain:
 *   J.S. Bach (1685–1750), Niccolò Paganini (1782–1840), Hans Sitt (1850–1922, Op. 32 pub. 1888).
 * - Every single pitch and rhythm in `VERBATIM_BARS` was extracted programmatically from verified
 *   public-domain symbolic scores (Bach Violin Dataset MusicXML & Mutopia Project LilyPond `.ly`)
 *   and checked for exact measure tick sums and violin range before embedding.
 * - Long works are split into musical, full 13" conservatory page chunks (16–24 bars) organized
 *   by target string / technical focus.
 */

import type {
  ArticulationType,
  BaseDuration,
  Etude,
  FingerNumber,
  Measure,
  PhysicalLoad,
  PitchSpec,
  SkillId,
  SlurSpan,
  StrainLevel,
  TimeSignature,
  ViolinString,
  VoiceEvent,
} from '../types/etude';
import {
  OPEN_MIDI_BY_STRING,
  STRING_TO_INDEX,
  findBestStringAndFinger,
  vexKeyToMidi,
} from './violinTheory';
import { validateAndRepairEtude } from './validator';

export interface ReferenceExcerptMeta {
  id: string;
  composer: string;
  workTitle: string;
  sectionLabel: string;
  barRange: string;
  barCount: number;
  targetStrings: ViolinString[];
  skill: SkillId;
  keySignature: string;
  timeSignature: TimeSignature;
  tempoBpm: number;
  tempoMarking: string;
  difficulty: number;
  supportsBowingVariants: boolean;
  sourceAttribution: string;
  publicDomainNote: string;
  coachingCue: string;
}

export interface ReferenceBowingVariant {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const REFERENCE_BOWING_VARIANTS: readonly ReferenceBowingVariant[] = [
  {
    id: 'detache',
    label: 'Original / Détaché',
    shortLabel: 'Détaché',
    description: 'Clean separate strokes in the middle-upper bow.',
  },
  {
    id: 'slur_2_2',
    label: '2 + 2 Slurs',
    shortLabel: '2+2 Slur',
    description: 'Two notes slurred per bow stroke across each beat.',
  },
  {
    id: 'slur_3_1',
    label: 'Kreutzer 3 + 1',
    shortLabel: '3+1 Slur',
    description: 'Three notes slurred + one crisp detached note.',
  },
  {
    id: 'slur_1_3',
    label: 'Kreutzer 1 + 3',
    shortLabel: '1+3 Slur',
    description: 'One detached note + three notes slurred.',
  },
  {
    id: 'slur_4',
    label: '4-Note Legato',
    shortLabel: '4 Slur',
    description: 'Smooth four-note legato bowings across string crossings.',
  },
  {
    id: 'martele',
    label: 'Martelé / Crisp',
    shortLabel: 'Martelé',
    description: 'Crisp stopped martelé bites on every stroke.',
  },
] as const;

interface InternalMeta extends ReferenceExcerptMeta {
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  physicalLoad: PhysicalLoad;
}

const INTERNAL_EXCERPTS: readonly InternalMeta[] = [
  {
    "id": "sitt_32_5_detache",
    "composer": "Hans Sitt",
    "workTitle": "100 Etudes, Op. 32 — No. 5 in C Major",
    "sectionLabel": "Détaché & Bowing Variants (Bars 1–20)",
    "barRange": "Bars 1–20",
    "barCount": 20,
    "targetStrings": [
      "D",
      "A",
      "E"
    ],
    "skill": "bowing",
    "keySignature": "C",
    "timeSignature": {
      "beats": 4,
      "beatValue": 4
    },
    "tempoBpm": 108,
    "tempoMarking": "Allegro moderato",
    "difficulty": 4,
    "lhStrain": 2,
    "rhStrain": 3,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "Hans Sitt, 100 Etudes Op. 32, Book 1 (1888) — Mutopia Project LilyPond (Mutopia #929)",
    "publicDomainNote": "Public Domain worldwide (published 1888; composer died 1922).",
    "coachingCue": "Keep right elbow level across D–A–E crossings; try Kreutzer-style 2+2, 3+1, or martelé bowing variants."
  },
  {
    "id": "sitt_32_18_broken_thirds",
    "composer": "Hans Sitt",
    "workTitle": "100 Etudes, Op. 32 — No. 18 in D Major",
    "sectionLabel": "Broken Thirds & String Agility (Bars 1–16)",
    "barRange": "Bars 1–16",
    "barCount": 16,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "agility",
    "keySignature": "D",
    "timeSignature": {
      "beats": 4,
      "beatValue": 4
    },
    "tempoBpm": 88,
    "tempoMarking": "Moderato",
    "difficulty": 5,
    "lhStrain": 3,
    "rhStrain": 3,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "Hans Sitt, 100 Etudes Op. 32, Book 1 (1888) — Mutopia Project LilyPond (Mutopia #929)",
    "publicDomainNote": "Public Domain worldwide (published 1888; composer died 1922).",
    "coachingCue": "Keep fingers hovering close to the string in broken-third frames; prepare 4th finger cleanly on string crossings."
  },
  {
    "id": "sitt_32_20_arpeggios",
    "composer": "Hans Sitt",
    "workTitle": "100 Etudes, Op. 32 — No. 20 in D Major",
    "sectionLabel": "6/8 Sweeping Arpeggios (Bars 1–16)",
    "barRange": "Bars 1–16",
    "barCount": 16,
    "targetStrings": [
      "D",
      "A",
      "E"
    ],
    "skill": "arpeggios",
    "keySignature": "D",
    "timeSignature": {
      "beats": 6,
      "beatValue": 8
    },
    "tempoBpm": 84,
    "tempoMarking": "Moderato",
    "difficulty": 5,
    "lhStrain": 2,
    "rhStrain": 3,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "Hans Sitt, 100 Etudes Op. 32, Book 1 (1888) — Mutopia Project LilyPond (Mutopia #929)",
    "publicDomainNote": "Public Domain worldwide (published 1888; composer died 1922).",
    "coachingCue": "Sculpt 6-note arpeggio waves with a fluid circular right-arm plane across D, A, and E strings."
  },
  {
    "id": "bach_1006_opening",
    "composer": "J.S. Bach",
    "workTitle": "Partita No. 3 in E Major, BWV 1006 — Preludio",
    "sectionLabel": "Opening Exposition & First Bariolage (Bars 1–16)",
    "barRange": "Bars 1–16",
    "barCount": 16,
    "targetStrings": [
      "D",
      "A",
      "E"
    ],
    "skill": "bowing",
    "keySignature": "E",
    "timeSignature": {
      "beats": 3,
      "beatValue": 4
    },
    "tempoBpm": 112,
    "tempoMarking": "Allegro",
    "difficulty": 7,
    "lhStrain": 3,
    "rhStrain": 4,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1006 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Match open E with 4th-finger E on the A string starting in bar 13; keep wrist supple in upper-middle détaché."
  },
  {
    "id": "bach_1006_bariolage_ae",
    "composer": "J.S. Bach",
    "workTitle": "Partita No. 3 in E Major, BWV 1006 — Preludio",
    "sectionLabel": "Open-E & A-String Bariolage Descent (Bars 13–28)",
    "barRange": "Bars 13–28",
    "barCount": 16,
    "targetStrings": [
      "A",
      "E"
    ],
    "skill": "bowing",
    "keySignature": "E",
    "timeSignature": {
      "beats": 3,
      "beatValue": 4
    },
    "tempoBpm": 112,
    "tempoMarking": "Allegro",
    "difficulty": 7,
    "lhStrain": 3,
    "rhStrain": 4,
    "physicalLoad": "medium",
    "supportsBowingVariants": false,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1006 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Iconic A/E-string bariolage: keep the bow hair close to both strings so the shimmering E5 pedal rings effortlessly."
  },
  {
    "id": "bach_1006_low_strings",
    "composer": "J.S. Bach",
    "workTitle": "Partita No. 3 in E Major, BWV 1006 — Preludio",
    "sectionLabel": "Low-String Compound Sequence (Bars 29–46)",
    "barRange": "Bars 29–46",
    "barCount": 18,
    "targetStrings": [
      "G",
      "D",
      "A"
    ],
    "skill": "arpeggios",
    "keySignature": "E",
    "timeSignature": {
      "beats": 3,
      "beatValue": 4
    },
    "tempoBpm": 108,
    "tempoMarking": "Allegro",
    "difficulty": 7,
    "lhStrain": 3,
    "rhStrain": 3,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1006 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Bring out the rising bass line on G and D strings as the harmony sequences into C# minor."
  },
  {
    "id": "bach_1006_mid_sequence",
    "composer": "J.S. Bach",
    "workTitle": "Partita No. 3 in E Major, BWV 1006 — Preludio",
    "sectionLabel": "Mid-Movement Dominant Sequence (Bars 67–86)",
    "barRange": "Bars 67–86",
    "barCount": 20,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "arpeggios",
    "keySignature": "E",
    "timeSignature": {
      "beats": 3,
      "beatValue": 4
    },
    "tempoBpm": 110,
    "tempoMarking": "Allegro",
    "difficulty": 8,
    "lhStrain": 4,
    "rhStrain": 4,
    "physicalLoad": "high",
    "supportsBowingVariants": false,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1006 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Voice the implied 2-part counterpoint across all four strings with steady middle-bow articulation."
  },
  {
    "id": "bach_1001_presto_cascade",
    "composer": "J.S. Bach",
    "workTitle": "Sonata No. 1 in G Minor, BWV 1001 — Presto",
    "sectionLabel": "Opening 4-String Arpeggio Cascade (Bars 1–24)",
    "barRange": "Bars 1–24",
    "barCount": 24,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "arpeggios",
    "keySignature": "Gm",
    "timeSignature": {
      "beats": 3,
      "beatValue": 8
    },
    "tempoBpm": 76,
    "tempoMarking": "Presto",
    "difficulty": 7,
    "lhStrain": 3,
    "rhStrain": 4,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1001 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Feel each 3/8 bar in one buoyant pulse; block left-hand triad frames ahead of string crossings."
  },
  {
    "id": "bach_1001_presto_crossings",
    "composer": "J.S. Bach",
    "workTitle": "Sonata No. 1 in G Minor, BWV 1001 — Presto",
    "sectionLabel": "Sequential String-Crossing Waves (Bars 25–48)",
    "barRange": "Bars 25–48",
    "barCount": 24,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "bowing",
    "keySignature": "Gm",
    "timeSignature": {
      "beats": 3,
      "beatValue": 8
    },
    "tempoBpm": 76,
    "tempoMarking": "Presto",
    "difficulty": 7,
    "lhStrain": 3,
    "rhStrain": 4,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1001 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Keep bow strokes compact at the balance point; lean gently into each harmonic sequence downbeat."
  },
  {
    "id": "bach_1002_corrente_double",
    "composer": "J.S. Bach",
    "workTitle": "Partita No. 1 in B Minor, BWV 1002 — Corrente Double",
    "sectionLabel": "Continuous Scalar & Crossing Agility (Bars 1–20)",
    "barRange": "Bars 1–20",
    "barCount": 20,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "agility",
    "keySignature": "Bm",
    "timeSignature": {
      "beats": 3,
      "beatValue": 4
    },
    "tempoBpm": 96,
    "tempoMarking": "Presto (Double)",
    "difficulty": 7,
    "lhStrain": 4,
    "rhStrain": 3,
    "physicalLoad": "medium",
    "supportsBowingVariants": true,
    "sourceAttribution": "J.S. Bach, Sei Solo BWV 1002 (1720) — Bach Violin Dataset MusicXML (Public Domain)",
    "publicDomainNote": "Public Domain worldwide (composed 1720; composer died 1750).",
    "coachingCue": "Crisp left-hand articulation through B-minor melodic scales; keep 1st-finger anchor relaxed across 3-string sweeps."
  },
  {
    "id": "paganini_2_exposition",
    "composer": "Niccolò Paganini",
    "workTitle": "24 Caprices, Op. 1 — No. 2 in B Minor",
    "sectionLabel": "String-Crossing Exposition & D-Major Episode (Bars 1–23)",
    "barRange": "Bars 1–23",
    "barCount": 23,
    "targetStrings": [
      "G",
      "D",
      "A",
      "E"
    ],
    "skill": "shifting",
    "keySignature": "Bm",
    "timeSignature": {
      "beats": 6,
      "beatValue": 8
    },
    "tempoBpm": 72,
    "tempoMarking": "Moderato",
    "difficulty": 9,
    "lhStrain": 4,
    "rhStrain": 5,
    "physicalLoad": "high",
    "supportsBowingVariants": false,
    "sourceAttribution": "Niccolò Paganini, 24 Caprices Op. 1 (1820, Ricordi 1836) — Mutopia Project LilyPond (Mutopia #996)",
    "publicDomainNote": "Public Domain worldwide (published 1820; composer died 1840).",
    "coachingCue": "Keep the upper pivot note resonant while leaping across non-adjacent strings; relax the bow wrist on wide crossings."
  },
  {
    "id": "paganini_24_theme",
    "composer": "Niccolò Paganini",
    "workTitle": "24 Caprices, Op. 1 — No. 24 in A Minor",
    "sectionLabel": "Tema (16 Bars, Repeat Written Out)",
    "barRange": "Tema (16 bars)",
    "barCount": 16,
    "targetStrings": [
      "D",
      "A",
      "E"
    ],
    "skill": "bowing",
    "keySignature": "Am",
    "timeSignature": {
      "beats": 2,
      "beatValue": 4
    },
    "tempoBpm": 108,
    "tempoMarking": "Tema: Quasi Presto",
    "difficulty": 6,
    "lhStrain": 2,
    "rhStrain": 4,
    "physicalLoad": "medium",
    "supportsBowingVariants": false,
    "sourceAttribution": "Niccolò Paganini, 24 Caprices Op. 1 (1820, Ricordi 1836) — Mutopia Project LilyPond (Mutopia #2000)",
    "publicDomainNote": "Public Domain worldwide (published 1820; composer died 1840).",
    "coachingCue": "Crisp off-the-string pickup into each slurred 16th turn; keep the 2/4 dance pulse light and taut."
  },
  {
    "id": "paganini_24_var2",
    "composer": "Niccolò Paganini",
    "workTitle": "24 Caprices, Op. 1 — No. 24 in A Minor",
    "sectionLabel": "Variation II: Chromatic Agility (16 Bars)",
    "barRange": "Var. II (16 bars)",
    "barCount": 16,
    "targetStrings": [
      "D",
      "A",
      "E"
    ],
    "skill": "agility",
    "keySignature": "Am",
    "timeSignature": {
      "beats": 2,
      "beatValue": 4
    },
    "tempoBpm": 96,
    "tempoMarking": "Var. II: Quasi Presto",
    "difficulty": 8,
    "lhStrain": 4,
    "rhStrain": 3,
    "physicalLoad": "high",
    "supportsBowingVariants": true,
    "sourceAttribution": "Niccolò Paganini, 24 Caprices Op. 1 (1820, Ricordi 1836) — Mutopia Project LilyPond (Mutopia #2000)",
    "publicDomainNote": "Public Domain worldwide (published 1820; composer died 1840).",
    "coachingCue": "Keep half-step chromatic lower-neighbor oscillations light and even; avoid pressing the left thumb."
  }
] as const;

export const REFERENCE_EXCERPTS: readonly ReferenceExcerptMeta[] = INTERNAL_EXCERPTS.map(
  ({ lhStrain: _lh, rhStrain: _rh, physicalLoad: _pl, ...meta }) => meta,
);

const COMPOSER_DISPLAY_ORDER = ['J.S. Bach', 'Niccolò Paganini', 'Hans Sitt'];

export const REFERENCE_COMPOSERS: readonly string[] = Array.from(
  new Set(REFERENCE_EXCERPTS.map((e) => e.composer)),
).sort((a, b) => {
  const idxA = COMPOSER_DISPLAY_ORDER.indexOf(a);
  const idxB = COMPOSER_DISPLAY_ORDER.indexOf(b);
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return a.localeCompare(b);
});

/**
 * Compact verbatim bar notation extracted directly from verified public-domain symbolic scores.
 * Token format: `<vexKey>[+<vexKey>]:<ticks16>` or `R:<ticks16>` (1 tick = 1 sixteenth note).
 */
const VERBATIM_BARS: Readonly<Record<string, readonly string[]>> = {
  "bach_1006_opening": [
    "R:2 e/6:1 d#/6:1 e/6:2 b/5:2 g#/5:2 b/5:2",
    "e/5:1 f#/5:1 e/5:1 d#/5:1 e/5:2 b/4:2 g#/4:2 b/4:2",
    "e/4:1 b/4:1 f#/4:1 b/4:1 g#/4:1 b/4:1 a/4:1 b/4:1 g#/4:1 b/4:1 f#/4:1 b/4:1",
    "e/4:1 e/5:1 d#/5:1 c#/5:1 b/4:1 e/5:1 d#/5:1 c#/5:1 b/4:1 a/4:1 g#/4:1 f#/4:1",
    "e/4:1 b/4:1 f#/4:1 b/4:1 g#/4:1 b/4:1 a/4:1 b/4:1 g#/4:1 b/4:1 f#/4:1 b/4:1",
    "e/4:1 e/5:1 d#/5:1 c#/5:1 b/4:1 e/5:1 d#/5:1 c#/5:1 b/4:1 a/4:1 g#/4:1 f#/4:1",
    "e/4:1 f#/4:1 g#/4:1 a/4:1 b/4:1 c#/5:1 d#/5:1 e/5:1 f#/5:1 g#/5:1 a/5:1 f#/5:1",
    "g#/5:1 b/5:1 e/5:1 f#/5:1 g#/5:1 a/5:1 b/5:1 c#/6:1 d#/6:1 e/6:1 c#/6:1 d#/6:1",
    "e/6:1 b/5:1 a/5:1 b/5:1 g#/5:1 b/5:1 a/5:1 b/5:1 g#/5:1 b/5:1 f#/5:1 b/5:1",
    "e/5:1 e/6:1 d#/6:1 c#/6:1 b/5:1 e/5:1 c#/6:1 e/5:1 b/5:1 e/5:1 a/5:1 e/5:1",
    "g#/5:1 b/5:1 f#/5:1 b/5:1 g#/5:1 b/5:1 a/5:1 b/5:1 g#/5:1 b/5:1 f#/5:1 b/5:1",
    "e/5:1 e/6:1 d#/6:1 c#/6:1 b/5:1 e/5:1 c#/6:1 e/5:1 b/5:1 e/5:1 a/5:1 e/5:1",
    "g#/5:1 e/5:1 e/5:1 e/5:1 d#/5:1 e/5:1 e/5:1 e/5:1 f#/5:1 e/5:1 d#/5:1 e/5:1",
    "e/5:1 e/5:1 g#/5:1 e/5:1 f#/5:1 e/5:1 g#/5:1 e/5:1 a/5:1 e/5:1 f#/5:1 e/5:1",
    "g#/5:1 e/5:1 e/5:1 e/5:1 d#/5:1 e/5:1 e/5:1 e/5:1 f#/5:1 e/5:1 d#/5:1 e/5:1",
    "e/5:1 e/5:1 g#/5:1 e/5:1 f#/5:1 e/5:1 g#/5:1 e/5:1 a/5:1 e/5:1 f#/5:1 e/5:1"
  ],
  "bach_1006_bariolage_ae": [
    "g#/5:1 e/5:1 e/5:1 e/5:1 d#/5:1 e/5:1 e/5:1 e/5:1 f#/5:1 e/5:1 d#/5:1 e/5:1",
    "e/5:1 e/5:1 g#/5:1 e/5:1 f#/5:1 e/5:1 g#/5:1 e/5:1 a/5:1 e/5:1 f#/5:1 e/5:1",
    "g#/5:1 e/5:1 e/5:1 e/5:1 d#/5:1 e/5:1 e/5:1 e/5:1 f#/5:1 e/5:1 d#/5:1 e/5:1",
    "e/5:1 e/5:1 g#/5:1 e/5:1 f#/5:1 e/5:1 g#/5:1 e/5:1 a/5:1 e/5:1 f#/5:1 e/5:1",
    "g#/5:1 e/5:1 g#/5:1 e/5:1 g#/5:1 e/5:1 g#/5:1 e/5:1 g#/5:1 e/5:1 g#/5:1 e/5:1",
    "g#/5:1 e/5:1 g#/5:1 d#/5:1 g#/5:1 e/5:1 g#/5:1 d#/5:1 g#/5:1 e/5:1 g#/5:1 d#/5:1",
    "g#/5:1 e/5:1 g#/5:1 d/5:1 g#/5:1 e/5:1 g#/5:1 d/5:1 g#/5:1 e/5:1 g#/5:1 d/5:1",
    "a/5:1 e/5:1 a/5:1 c#/5:1 a/5:1 e/5:1 a/5:1 c#/5:1 a/5:1 e/5:1 a/5:1 c#/5:1",
    "a/5:1 e/5:1 a/5:1 b/4:1 a/5:1 e/5:1 a/5:1 b/4:1 a/5:1 e/5:1 a/5:1 b/4:1",
    "g#/5:1 e/5:1 g#/5:1 b/4:1 g#/5:1 e/5:1 g#/5:1 b/4:1 g#/5:1 e/5:1 g#/5:1 b/4:1",
    "g#/5:1 e/5:1 g#/5:1 a/4:1 g#/5:1 e/5:1 g#/5:1 a/4:1 g#/5:1 e/5:1 g#/5:1 a/4:1",
    "f#/5:1 e/5:1 f#/5:1 a/4:1 f#/5:1 e/5:1 f#/5:1 a/4:1 f#/5:1 e/5:1 f#/5:1 a/4:1",
    "f#/5:1 e/5:1 f#/5:1 g#/4:1 f#/5:1 e/5:1 f#/5:1 g#/4:1 f#/5:1 e/5:1 f#/5:1 g#/4:1",
    "e/5:1 e/5:1 e/5:1 g#/4:1 e/5:1 e/5:1 e/5:1 g#/4:1 e/5:1 e/5:1 e/5:1 g#/4:1",
    "e/5:1 e/5:1 e/5:1 f#/4:1 e/5:1 e/5:1 e/5:1 f#/4:1 e/5:1 e/5:1 e/5:1 f#/4:1",
    "d#/5:1 e/5:1 d#/5:1 f#/4:1 d#/5:1 e/5:1 d#/5:1 f#/4:1 d#/5:1 e/5:1 d#/5:1 f#/4:1"
  ],
  "bach_1006_low_strings": [
    "e/4:1 f#/4:1 e/4:1 f#/4:1 g#/4:1 b/4:1 e/4:1 f#/4:1 g#/4:1 b/4:1 e/4:1 f#/4:1",
    "g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 e/5:1 g#/4:1 a/4:1 b/4:1 e/5:1 g#/4:1 a/4:1",
    "b/4:1 c#/5:1 b/4:1 c#/5:1 d/5:1 g#/5:1 b/4:1 c#/5:1 d/5:1 g#/5:1 b/4:1 c#/5:1",
    "d/5:1 b/5:1 g#/5:1 e/5:1 d/5:1 b/4:1 g#/4:1 e/4:1 d/4:1 c#/4:1 d/4:1 b/3:1",
    "c#/4:1 d#/4:1 c#/4:1 d#/4:1 e#/4:1 g#/4:1 c#/4:1 d#/4:1 e#/4:1 g#/4:1 c#/4:1 d#/4:1",
    "e#/4:1 f#/4:1 e#/4:1 f#/4:1 g#/4:1 c#/5:1 e#/4:1 f#/4:1 g#/4:1 c#/5:1 e#/4:1 f#/4:1",
    "g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 e#/5:1 g#/4:1 a/4:1 b/4:1 e#/5:1 g#/4:1 a/4:1",
    "b/4:1 g#/5:1 e#/5:1 c#/5:1 b/5:1 g#/5:1 a/5:1 f#/5:1 e#/5:1 g#/5:1 c#/5:1 b/4:1",
    "a/4:1 c#/5:1 a/4:1 f#/4:1 f#/5:1 d#/5:1 e/5:1 c#/5:1 b#/4:1 d#/5:1 g#/4:1 f#/4:1",
    "e/4:1 g#/4:1 e/4:1 c#/4:1 e/4:1 g#/4:1 c#/5:1 g#/4:1 e/5:1 c#/5:1 g#/5:1 c#/5:1",
    "b#/4:1 d#/5:1 b#/4:1 g#/4:1 g#/5:1 f/5:1 g#/5:1 f/5:1 g#/5:1 d#/5:1 e/5:1 c#/5:1",
    "b#/4:1 d#/5:1 b#/4:1 g#/4:1 f#/5:1 e#/5:1 f#/5:1 e#/5:1 f#/5:1 d#/5:1 e/5:1 c#/5:1",
    "b#/4:1 d#/5:1 b#/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 d#/4:1 e/4:1 c#/4:1",
    "b#/3:1 f#/4:1 c#/4:1 f#/4:1 d#/4:1 f#/4:1 c#/4:1 f#/4:1 b#/3:1 f#/4:1 d#/4:1 f#/4:1",
    "g#/3:1 f#/4:1 d#/5:1 f#/4:1 b#/4:1 f#/4:1 d#/5:1 f#/4:1 b#/4:1 f#/4:1 d#/5:1 f#/4:1",
    "g#/3:1 e/4:1 c#/5:1 e/4:1 e/5:1 e/4:1 c#/5:1 e/4:1 e/5:1 e/4:1 c#/5:1 e/4:1",
    "g#/3:1 f#/4:1 d#/5:1 f#/4:1 b#/4:1 f#/4:1 d#/5:1 f#/4:1 b#/4:1 f#/4:1 d#/5:1 f#/4:1",
    "g#/3:1 e/4:1 c#/5:1 e/4:1 e/5:1 e/4:1 c#/5:1 e/4:1 e/5:1 e/4:1 c#/5:1 e/4:1"
  ],
  "bach_1006_mid_sequence": [
    "c#/5:1 a/4:1 c#/5:1 a/4:1 c#/5:1 a/4:1 c#/5:1 a/4:1 c#/5:1 a/4:1 c#/5:1 a/4:1",
    "c#/5:1 a/4:1 c#/5:1 g#/4:1 c#/5:1 a/4:1 c#/5:1 g#/4:1 c#/5:1 a/4:1 c#/5:1 g#/4:1",
    "c#/5:1 a/4:1 c#/5:1 g/4:1 c#/5:1 a/4:1 c#/5:1 g/4:1 c#/5:1 a/4:1 c#/5:1 g/4:1",
    "d/5:1 a/4:1 d/5:1 f#/4:1 d/5:1 a/4:1 d/5:1 f#/4:1 d/5:1 a/4:1 d/5:1 f#/4:1",
    "d/5:1 a/4:1 d/5:1 e/4:1 d/5:1 a/4:1 d/5:1 e/4:1 d/5:1 a/4:1 d/5:1 e/4:1",
    "c#/5:1 a/4:1 c#/5:1 e/4:1 c#/5:1 a/4:1 c#/5:1 e/4:1 c#/5:1 a/4:1 c#/5:1 e/4:1",
    "c#/5:1 a/4:1 c#/5:1 d/4:1 c#/5:1 a/4:1 c#/5:1 d/4:1 c#/5:1 a/4:1 c#/5:1 d/4:1",
    "b/4:1 a/4:1 b/4:1 d/4:1 b/4:1 a/4:1 b/4:1 d/4:1 b/4:1 a/4:1 b/4:1 d/4:1",
    "b/4:1 a/4:1 b/4:1 c#/4:1 b/4:1 a/4:1 b/4:1 c#/4:1 b/4:1 a/4:1 b/4:1 c#/4:1",
    "a/4:1 a/4:1 a/4:1 c#/4:1 a/4:1 a/4:1 a/4:1 c#/4:1 a/4:1 a/4:1 a/4:1 c#/4:1",
    "a/4:1 a/4:1 a/4:1 b/3:1 a/4:1 a/4:1 a/4:1 b/3:1 a/4:1 a/4:1 a/4:1 b/3:1",
    "g#/4:1 a/4:1 g#/4:1 b/3:1 g#/4:1 a/4:1 g#/4:1 b/3:1 g#/4:1 a/4:1 g#/4:1 b/3:1",
    "a/3:1 b/3:1 a/3:1 b/3:1 c#/4:1 e/4:1 a/3:1 b/3:1 c#/4:1 e/4:1 a/3:1 b/3:1",
    "c#/4:1 d/4:1 c#/4:1 d/4:1 e/4:1 a/4:1 c#/4:1 d/4:1 e/4:1 a/4:1 c#/4:1 d/4:1",
    "e/4:1 f#/4:1 e/4:1 f#/4:1 g/4:1 c#/5:1 e/4:1 f#/4:1 g/4:1 c#/5:1 e/4:1 f#/4:1",
    "g/4:1 e/5:1 c#/5:1 d/5:1 e/5:1 c#/5:1 a#/4:1 b/4:1 c#/5:1 a#/4:1 f#/4:1 e/4:1",
    "d/4:1 c#/4:1 b/3:1 c#/4:1 d/4:1 f#/4:1 b/3:1 c#/4:1 d/4:1 f#/4:1 b/3:1 c#/4:1",
    "d/4:1 e/4:1 d/4:1 e/4:1 f#/4:1 b/4:1 d/4:1 e/4:1 f#/4:1 b/4:1 d/4:1 e/4:1",
    "f#/4:1 g#/4:1 f#/4:1 g#/4:1 a/4:1 d#/5:1 f#/4:1 g#/4:1 a/4:1 d#/5:1 f#/4:1 g#/4:1",
    "a/4:1 f#/5:1 d#/5:1 e/5:1 f#/5:1 d#/5:1 b#/4:1 c#/5:1 d#/5:1 b#/4:1 g#/4:1 f#/4:1"
  ],
  "bach_1001_presto_cascade": [
    "g/5:1 bb/5:1 g/5:1 d/5:1 g/5:1 d/5:1",
    "bb/4:1 d/5:1 bb/4:1 g/4:1 bb/4:1 g/4:1",
    "d/4:1 g/4:1 d/4:1 bb/3:1 d/4:1 bb/3:1",
    "g/3:1 bb/3:1 d/4:1 g/4:1 bb/4:1 d/5:1",
    "g/5:1 d/5:1 c/5:1 bb/4:1 a/4:1 g/4:1",
    "f#/4:1 d/4:1 f#/4:1 a/4:1 d/5:1 f#/5:1",
    "a/5:1 eb/5:1 d/5:1 c/5:1 bb/4:1 a/4:1",
    "g/4:1 d/4:1 g/4:1 bb/4:1 d/5:1 g/5:1",
    "bb/5:1 g/5:1 eb/5:1 c/5:1 eb/5:1 g/5:1",
    "a/5:1 f/5:1 d/5:1 bb/4:1 d/5:1 f/5:1",
    "g/5:1 eb/5:1 c/5:1 a/4:1 c/5:1 eb/5:1",
    "d/4:1 g/5:1 f#/5:1 g/5:1 a/5:1 c/5:1",
    "g/4:1 c/5:1 bb/4:1 c/5:1 d/5:1 f/4:1",
    "c/4:1 f/5:1 e/5:1 f/5:1 g/5:1 bb/4:1",
    "f/4:1 bb/4:1 a/4:1 bb/4:1 c/5:1 eb/4:1",
    "bb/3:1 eb/5:1 d/5:1 eb/5:1 f/5:1 ab/4:1",
    "eb/4:1 bb/3:1 eb/4:1 g/4:1 eb/4:1 g/4:1",
    "c/5:1 g/4:1 c/5:1 eb/5:1 c/5:1 eb/5:1",
    "f/4:1 c/4:1 f/4:1 a/4:1 f/4:1 a/4:1",
    "d/5:1 a/4:1 d/5:1 f/5:1 d/5:1 f/5:1",
    "g/4:1 d/4:1 g/4:1 bb/4:1 g/4:1 bb/4:1",
    "eb/5:1 bb/4:1 eb/5:1 g/5:1 eb/5:1 g/5:1",
    "a/4:1 f/4:1 a/4:1 c/5:1 a/4:1 c/5:1",
    "f/5:1 c/5:1 f/5:1 a/5:1 f/5:1 a/5:1"
  ],
  "bach_1001_presto_crossings": [
    "bb/4:1 c/5:1 d/5:1 bb/5:1 a/5:1 bb/5:1",
    "c/5:1 d/5:1 eb/5:1 bb/5:1 a/5:1 bb/5:1",
    "d/5:1 eb/5:1 f/5:1 bb/5:1 a/5:1 bb/5:1",
    "eb/5:1 f/5:1 g/5:1 bb/5:1 a/5:1 bb/5:1",
    "a/4:1 c/5:1 eb/5:1 g/5:1 f/5:1 eb/5:1",
    "d/5:1 bb/4:1 eb/5:1 bb/4:1 f/5:1 ab/4:1",
    "g/4:1 a/4:1 bb/4:1 d/4:1 c/4:1 a/4:1",
    "bb/3:1 d/4:1 c/4:1 bb/3:1 a/3:1 g/3:1",
    "a/3:1 g/4:1 f#/4:1 e/4:1 d/4:1 c/5:1",
    "bb/4:1 a/4:1 g/4:1 f/5:1 e/5:1 d/5:1",
    "c#/5:1 bb/5:1 a/5:1 g/5:1 f/5:1 e/5:1",
    "f/5:1 d/5:1 g/5:1 d/5:1 a/5:1 c/5:1",
    "bb/4:1 a/5:1 g/5:1 f/5:1 e/5:1 d/5:1",
    "e/5:1 c/5:1 f/5:1 c/5:1 g/5:1 bb/4:1",
    "a/4:1 g/5:1 f/5:1 e/5:1 d/5:1 c#/5:1",
    "d/5:1 bb/4:1 e/5:1 bb/4:1 f/5:1 a/4:1",
    "g/4:1 f/5:1 e/5:1 d/5:1 c#/5:1 b/4:1",
    "c#/5:1 a/4:1 d/5:1 a/4:1 e/5:1 g/4:1",
    "f/4:1 d/5:1 bb/4:1 g/4:1 e/4:1 c/5:1",
    "d/4:1 bb/4:1 g/4:1 e/4:1 c/4:1 a/4:1",
    "bb/3:1 g/4:1 e/4:1 c#/4:1 a/3:1 f/4:1",
    "g/3:1 f/4:1 e/4:1 d/4:1 c#/4:1 b/3:1",
    "a/3:1 d/4:1 c#/4:1 e/4:1 d/4:1 f/4:1",
    "a/3:1 e/4:1 d/4:1 f/4:1 e/4:1 g/4:1"
  ],
  "bach_1002_corrente_double": [
    "b/4:2 a/4:1 g/4:1 f#/4:1 e/4:1 d/4:1 c#/4:1 b/3:1 d/4:1 c#/4:1 b/3:1",
    "a#/3:1 c#/4:1 d/4:1 e/4:1 f#/4:1 g#/4:1 a#/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 c#/5:1",
    "d/5:1 b/4:1 a/4:1 g/4:1 f#/4:1 e/4:1 d/4:1 c#/4:1 b/3:1 d/4:1 c#/4:1 b/3:1",
    "c#/4:1 e/4:1 f#/4:1 g/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g/5:1 e/5:1",
    "f#/5:1 d/5:1 c#/5:1 b/4:1 a/4:1 g/4:1 f#/4:1 e/4:1 d/4:1 f#/4:1 e/4:1 d/4:1",
    "e/4:1 g/4:1 a/4:1 b/4:1 c/5:1 d/5:1 e/5:1 f#/5:1 g/5:1 e/5:1 f#/5:1 g/5:1",
    "a#/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g/4:1 f#/4:1 e/4:1 d#/4:1 c/5:1 b/4:1 a/4:1",
    "g#/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/4:1 e/4:1 d/4:1 c#/4:1 d/5:1 c#/5:1 b/4:1",
    "a#/4:1 g/5:1 f#/5:1 e/5:1 d/5:1 f#/5:1 g#/5:1 a#/5:1 b/5:1 d/5:1 c#/5:1 b/4:1",
    "f#/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g#/5:1 a#/5:1 b/5:1 c#/6:1 d/6:1 e/6:1 c#/6:1",
    "d/6:1 b/5:1 a/5:1 g/5:1 f#/5:1 e/5:1 d/5:1 c#/5:1 b/4:1 a/4:1 g#/4:1 f#/4:1",
    "e/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g#/5:1 a/5:1 b/5:1 c#/6:1 d/6:1 b/5:1",
    "c#/6:1 a/5:1 g#/5:1 f#/5:1 e/5:1 d/5:1 c#/5:1 b/4:1 a/4:1 g/4:1 f#/4:1 e/4:1",
    "d/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g/5:1 a/5:1 b/5:1 c/6:1 a/5:1",
    "b/5:1 g/5:1 f#/5:1 e/5:1 d/5:1 c/5:1 b/4:1 a/4:1 g/4:1 f#/4:1 e/4:1 d/4:1",
    "c#/4:1 e/4:1 f#/4:1 g/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g/5:1 e/5:1",
    "f#/5:1 a/5:1 b/5:1 c#/6:1 d/6:1 f#/5:1 e/5:1 d/5:1 a/4:1 e/5:1 d/6:1 c#/6:1",
    "d/6:1 a/5:1 f#/5:1 d/6:1 a/5:1 f#/5:1 d/5:1 a/5:1 f#/5:1 d/5:1 c#/5:1 b/4:1",
    "a#/4:1 g/5:1 f#/5:1 e/5:1 c#/6:1 b/5:1 a#/5:1 g#/5:1 f#/5:1 e/5:1 d/5:1 c#/5:1",
    "d/5:1 b/4:1 d/5:1 f#/5:1 b/5:1 c#/6:1 d/6:1 c#/6:1 b/5:1 a/5:1 g#/5:1 f#/5:1"
  ],
  "paganini_2_exposition": [
    "b/4:1 b/5:1 a#/5:1 b/5:1 a/5:1 b/5:1 g/5:1 b/5:1 f#/5:1 b/5:1 e/5:1 b/5:1",
    "d/5:1 b/5:1 c#/5:1 b/5:1 b/4:1 b/5:1 a#/4:1 b/5:1 b/4:1 b/5:1 d/5:1 b/5:1",
    "c#/5:1 a#/5:1 g/5:1 a#/5:1 f#/5:1 a#/5:1 e/5:1 a#/5:1 d/5:1 a#/5:1 c#/5:1 a#/5:1",
    "b/4:1 a#/5:1 a#/4:1 a#/5:1 b/4:1 a#/5:1 c#/5:1 a#/5:1 d/5:1 a#/5:1 e/5:1 a#/5:1",
    "d/5:1 b/5:1 f#/4:1 b/5:1 e/4:1 b/5:1 d/4:1 b/5:1 c#/4:1 b/5:1 b/3:1 b/5:1",
    "g/4:1 d/6:1 b/4:1 d/6:1 a/4:1 d/6:1 g/4:1 d/6:1 f#/4:1 d/6:1 g/4:1 d/6:1",
    "f#/4:1 d/6:1 b/4:1 d/6:1 g/4:1 d/6:1 f#/4:1 d/6:1 e#/4:1 d/6:1 f#/4:1 d/6:1",
    "e#/4:1 d/6:1 d/5:1 d/6:1 c#/5:1 d/6:1 b/4:1 d/6:1 g/4:1 d/6:1 e#/4:1 d/6:1",
    "f#/4:1 c#/6:1 a#/4:1 c#/6:1 g/4:1 c#/6:1 f#/4:1 c#/6:1 f#/4:1 c#/6:1 f#/4:1 c#/6:1",
    "g/4:1 b/5:1 b/4:1 d/6:1 a/4:1 c#/6:1 g/4:1 b/5:1 f#/4:1 b/5:1 e#/4:1 b/5:1",
    "f#/4:1 a#/5:1 f#/5:1 f#/5:1 e#/5:1 g#/5:1 e/5:1 a#/5:1 d/5:1 b/5:1 a#/4:1 c#/6:1",
    "b/4:1 d/6:1 g/4:1 b/5:1 g/4:1 a/5:1 g/4:1 g/5:1 g/4:1 f#/5:1 g/4:1 e#/5:1",
    "f#/4:1 f#/5:1 f#/4:1 a#/5:1 g/4:1 e#/5:1 f#/4:1 f#/5:1 f#/4:1 a#/5:1 g/4:1 e#/5:1",
    "f#/4:1 f#/5:1 f#/4:1 a#/5:1 f#/4:1 c#/6:1 f#/4:1 f#/6:1 f#/4:1 c#/6:1 f#/4:1 a#/5:1",
    "f#/4+f#/5:6 R:4 R:2",
    "d/5:1 a/5:1 g#/5:1 a/5:1 g/5:1 a/5:1 e#/5:1 a/5:1 f#/5:1 a/5:1 e/5:1 a/5:1",
    "d/5:1 a/5:1 a/4:1 a/5:1 g/4:1 a/5:1 f#/4:1 a/5:1 e/4:1 a/5:1 d/4:1 a/5:1",
    "c#/4:1 a/5:1 g#/5:1 a/5:1 g/5:1 a/5:1 d#/5:1 a/5:1 e/5:1 a/5:1 d/5:1 a/5:1",
    "c#/5:1 a/5:1 g/4:1 a/5:1 f#/4:1 a/5:1 e/4:1 a/5:1 a/4:1 a/5:1 g/4:1 a/5:1",
    "f#/4:1 d/6:1 a/5:1 d/6:1 g#/5:1 d/6:1 a/5:1 d/6:1 f#/5:1 d/6:1 d/5:1 c#/6:1",
    "g/5:1 c#/6:1 g/5:1 b/5:1 g/4:1 b/5:1 e/4:1 b/5:1 c/4:1 b/5:1 d/5:1 b/5:1",
    "f#/5:1 b/5:1 f#/5:1 a/5:1 f#/4:1 a/5:1 d/4:1 a/5:1 b/3:1 a/5:1 b/4:1 a/5:1",
    "e/5:1 a/5:1 e/5:1 g/5:1 e/4:1 g/5:1 c#/4:1 g/5:1 a/3:1 g/5:1 a/4:1 g/5:1"
  ],
  "paganini_24_theme": [
    "a/4:2 R:1 a/4:1 a/4:1 c/5:1 b/4:1 a/4:1",
    "e/5:2 R:1 e/4:1 e/4:1 g#/4:1 f#/4:1 e/4:1",
    "a/4:2 R:1 a/4:1 a/4:1 c/5:1 b/4:1 a/4:1",
    "e/5:4 e/4:2 R:2",
    "a/4:2 R:1 a/4:1 a/4:1 c/5:1 b/4:1 a/4:1",
    "e/5:2 R:1 e/4:1 e/4:1 g#/4:1 f#/4:1 e/4:1",
    "a/4:2 R:1 a/4:1 a/4:1 c/5:1 b/4:1 a/4:1",
    "e/5:4 e/4:2 R:2",
    "a/5:2 R:1 a/5:1 a/5:1 bb/5:1 a/5:1 g/5:1",
    "f/5:2 R:1 d/5:1 d/5:1 f/5:1 e/5:1 d/5:1",
    "g/5:2 R:1 g/5:1 g/5:1 a/5:1 g/5:1 f/5:1",
    "e/5:2 R:1 c/5:1 c/5:1 e/5:1 d/5:1 c/5:1",
    "f/5:2 R:1 b/4:1 b/4:1 d/5:1 c/5:1 b/4:1",
    "e/5:2 R:1 a/4:1 a/4:1 c/5:1 b/4:1 a/4:1",
    "f/4:2 R:1 d#/5:1 e/4:1 e/5:1 d/5:1 b/4:1",
    "a/4:4 a/3:2 R:2"
  ],
  "paganini_24_var2": [
    "a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 c/5:1 d/5:1",
    "e/5:1 d#/5:1 e/5:1 d#/5:1 e/5:1 d/5:1 c/5:1 b/4:1",
    "a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 c/5:1 d/5:1",
    "e/5:1 d#/5:1 e/5:1 d#/5:1 e/5:2 e/4:2",
    "a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 c/5:1 d/5:1",
    "e/5:1 d#/5:1 e/5:1 d#/5:1 e/5:1 d/5:1 c/5:1 b/4:1",
    "a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:1 b/4:1 c/5:1 d/5:1",
    "e/5:1 d#/5:1 e/5:1 d#/5:1 e/5:2 e/4:2",
    "a/5:1 g#/5:1 a/5:1 g#/5:1 a/5:1 g/5:1 f/5:1 e/5:1",
    "d/5:1 c#/5:1 d/5:1 c#/5:1 d/5:1 e/5:1 f/5:1 d/5:1",
    "g/5:1 f#/5:1 g/5:1 f#/5:1 g/5:1 f/5:1 e/5:1 d/5:1",
    "c/5:1 b/4:1 c/5:1 b/4:1 c/5:1 d/5:1 e/5:1 c/5:1",
    "f/5:1 e/5:1 f/5:1 e/5:1 f/5:1 d/5:1 c/5:1 b/4:1",
    "e/5:1 d#/5:1 e/5:1 d#/5:1 e/5:1 c/5:1 b/4:1 a/4:1",
    "b/4:1 a#/4:1 b/4:1 a#/4:1 b/4:1 f/5:1 e/5:1 g#/4:1",
    "a/4:1 g#/4:1 a/4:1 g#/4:1 a/4:2 R:2"
  ],
  "sitt_32_5_detache": [
    "c/5:2 d/5:2 c/5:2 b/4:2 c/5:2 g/4:2 a/4:2 f/4:2",
    "e/4:2 f/4:2 g/4:2 a/4:2 b/4:2 c/5:2 d/5:2 c/5:2",
    "a/4:2 b/4:2 c/5:2 d/5:2 e/5:2 f/5:2 g/5:2 a/5:2",
    "g/5:2 a/5:2 g/5:2 f/5:2 g/5:2 e/5:2 f/5:2 g/5:2",
    "f/5:2 e/5:2 d/5:2 c/5:2 b/4:2 d/5:2 g/5:2 f/5:2",
    "e/5:2 d/5:2 c/5:2 b/4:2 a/4:2 c/5:2 e/5:2 d/5:2",
    "c/5:2 d/5:2 b/4:2 c/5:2 a/4:2 b/4:2 c/5:2 d/5:2",
    "b/4:2 c/5:2 a/4:2 b/4:2 g/4:2 a/4:2 b/4:2 d/5:2",
    "c/5:2 d/5:2 c/5:2 b/4:2 c/5:2 g/4:2 a/4:2 f/4:2",
    "e/4:2 f/4:2 g/4:2 a/4:2 b/4:2 c/5:2 d/5:2 c/5:2",
    "a/4:2 b/4:2 c/5:2 d/5:2 e/5:2 f/5:2 g/5:2 a/5:2",
    "g/5:2 a/5:2 g/5:2 f/5:2 g/5:2 e/5:2 f/5:2 g/5:2",
    "f#/5:2 g/5:2 e/5:2 f#/5:2 d/5:2 e/5:2 c/5:2 d/5:2",
    "b/4:2 d/5:2 g/5:2 f#/5:2 e/5:2 d/5:2 c/5:2 b/4:2",
    "a/4:2 e/5:2 d/5:2 c/5:2 b/4:2 a/4:2 g/4:2 f#/4:2",
    "g/4:2 d/4:2 e/4:2 f#/4:2 g/4:2 a/4:2 b/4:2 d/5:2",
    "f/5:2 d/5:2 e/5:2 f/5:2 e/5:2 c/5:2 d/5:2 e/5:2",
    "d/5:2 c/5:2 b/4:2 a/4:2 b/4:2 d/5:2 e/5:2 f/5:2",
    "g/5:2 e/5:2 f/5:2 g/5:2 f/5:2 d/5:2 e/5:2 f/5:2",
    "e/5:2 d/5:2 c/5:2 b/4:2 c/5:2 e/5:2 g/5:2 a/5:2"
  ],
  "sitt_32_18_broken_thirds": [
    "d/4:1 f#/4:1 e/4:1 g/4:1 f#/4:1 a/4:1 g/4:1 b/4:1 a/4:1 c#/5:1 b/4:1 d/5:1 c#/5:1 e/5:1 d/5:1 f#/5:1",
    "e/5:1 g/5:1 f#/5:1 a/5:1 g/5:1 b/5:1 a/5:1 g/5:1 f#/5:1 g/5:1 a/5:1 b/5:1 a/5:3 f#/5:1",
    "b/5:1 g/5:1 a/5:1 f#/5:1 g/5:1 e/5:1 f#/5:1 d/5:1 e/5:1 c#/5:1 d/5:1 b/4:1 c#/5:1 a/4:1 b/4:1 g/4:1",
    "a/4:1 f#/4:1 g/4:1 e/4:1 f#/4:1 d/4:1 e/4:1 c#/4:1 d/4:1 b/3:1 c#/4:1 d/4:1 c#/4:3 a/3:1",
    "a/3:1 c#/4:1 b/3:1 d/4:1 c#/4:1 e/4:1 d/4:1 f#/4:1 e/4:1 g#/4:1 f#/4:1 a/4:1 g#/4:1 b/4:1 a/4:1 c#/5:1",
    "b/4:1 d/5:1 c#/5:1 e/5:1 d/5:1 f#/5:1 e/5:1 g#/5:1 f#/5:1 a/5:1 g#/5:1 b/5:1 a/5:3 a/4:1",
    "g/5:1 b/5:1 a/5:1 f#/5:1 e/5:1 g/5:1 f#/5:1 d/5:1 c#/5:1 e/5:1 d/5:1 b/4:1 a/4:1 c#/5:1 b/4:1 g/4:1",
    "f#/4:1 a/4:1 g/4:1 e/4:1 d/4:1 f#/4:1 e/4:1 c#/4:1 d/4:1 a/3:1 b/3:1 c#/4:1 d/4:4",
    "d/4:1 f#/4:1 a/4:1 f#/4:1 a/4:1 f#/4:1 a/4:1 f#/4:1 d/4:1 f#/4:1 a/4:1 f#/4:1 d/4:1 f#/4:1 a/4:1 f#/4:1",
    "a/4:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 a/4:1 c#/5:1 e/5:1 c#/5:1 a/4:1 c#/5:1 e/5:1 c#/5:1",
    "d/4:1 f#/4:1 a/4:1 f#/4:1 a/4:1 f#/4:1 a/4:1 f#/4:1 e/4:1 f#/4:1 g#/4:1 a/4:1 b/4:1 c#/5:1 e/5:1 d/5:1",
    "c#/5:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1 g#/5:1 a/5:1 e/5:1 c#/5:1 b/4:1 a/4:4",
    "a/4:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 a/4:1 c#/5:1 e/5:1 c#/5:1 a/4:1 c#/5:1 e/5:1 c#/5:1",
    "e/5:1 g/5:1 b/5:1 g/5:1 b/5:1 g/5:1 b/5:1 g/5:1 e/5:1 g/5:1 b/5:1 g/5:1 e/5:1 g/5:1 b/5:1 g/5:1",
    "a/4:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 a/4:1 e/5:1 d/5:1 c#/5:1 b/4:1 a/4:1 g/4:1 e/4:1",
    "f#/4:1 d/4:1 e/4:1 f#/4:1 g/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 a/4:1 f#/4:1 e/4:1 d/4:4"
  ],
  "sitt_32_20_arpeggios": [
    "d/4:1 f#/4:1 a/4:1 b/4:1 a/4:1 f#/4:1 d/4:1 g/4:1 b/4:1 c#/5:1 b/4:1 g/4:1",
    "d/4:1 f#/4:1 a/4:1 b/4:1 a/4:1 f#/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1",
    "a/4:1 c#/5:1 e/5:1 f#/5:1 e/5:1 c#/5:1 a/4:1 d/5:1 f#/5:1 g/5:1 f#/5:1 d/5:1",
    "a/4:1 c#/5:1 e/5:1 g/5:1 b/5:1 a/5:1 g/5:1 f#/5:1 e/5:1 d/5:1 c#/5:1 b/4:1",
    "a/4:1 a/5:1 b/5:1 a/5:1 g/5:1 f#/5:1 e/5:1 f#/5:1 g/5:1 f#/5:1 e/5:1 d/5:1",
    "b/4:1 d/5:1 e/5:1 d/5:1 c#/5:1 b/4:1 a/4:1 b/4:1 c#/5:1 b/4:1 a/4:1 g/4:1",
    "f#/4:1 e/4:1 d/4:1 e/4:1 f#/4:1 g/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1",
    "g/5:1 a/5:1 g/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 e/5:1 c#/5:1 a/4:1 g/4:1 e/4:1",
    "d/4:1 f#/4:1 a/4:1 b/4:1 a/4:1 f#/4:1 d/4:1 g/4:1 b/4:1 c#/5:1 b/4:1 g/4:1",
    "d/4:1 f#/4:1 a/4:1 b/4:1 a/4:1 f#/4:1 a/4:1 b/4:1 c#/5:1 d/5:1 e/5:1 f#/5:1",
    "a/4:1 c#/5:1 e/5:1 f#/5:1 e/5:1 c#/5:1 a/4:1 d/5:1 f#/5:1 g/5:1 f#/5:1 d/5:1",
    "a/4:1 c#/5:1 e/5:1 g/5:1 b/5:1 a/5:1 g/5:1 f#/5:1 e/5:1 d/5:1 c#/5:1 b/4:1",
    "a/4:1 a/5:1 bb/5:1 a/5:1 g/5:1 f/5:1 e/5:1 f/5:1 g/5:1 f/5:1 e/5:1 d/5:1",
    "bb/4:1 d/5:1 e/5:1 d/5:1 c/5:1 bb/4:1 a/4:1 bb/4:1 c/5:1 bb/4:1 a/4:1 g/4:1",
    "a/4:1 g/4:1 f/4:1 g/4:1 a/4:1 bb/4:1 c/5:1 d/5:1 e/5:1 f/5:1 g/5:1 a/5:1",
    "g/5:1 a/5:1 bb/5:1 g/5:1 e/5:1 g/5:1 e/5:1 g/5:1 e/5:1 c/5:1 bb/4:1 g/4:1"
  ]
};

const TICKS_TO_DURATION: Readonly<Record<number, { duration: BaseDuration; dotted?: boolean }>> = {
  1: { duration: '16' },
  2: { duration: '8' },
  3: { duration: '8', dotted: true },
  4: { duration: 'q' },
  6: { duration: 'q', dotted: true },
  8: { duration: 'h' },
  12: { duration: 'h', dotted: true },
  16: { duration: 'w' },
};

function normalizeRefId(rawId: string): string {
  return rawId.startsWith('ref_') ? rawId.slice(4) : rawId;
}

export function isReferenceEtude(etude: Pick<Etude, 'id'> | null | undefined): boolean {
  return Boolean(etude?.id && etude.id.startsWith('ref_'));
}

export function getReferenceExcerptMeta(id: string): ReferenceExcerptMeta | undefined {
  const clean = normalizeRefId(id);
  return REFERENCE_EXCERPTS.find((e) => e.id === clean);
}

function assignDoubleStopPitches(vexKeys: string[]): PitchSpec[] {
  const midis = vexKeys.map((k) => ({ vexKey: k, midi: vexKeyToMidi(k) })).sort((a, b) => a.midi - b.midi);
  const pairs: readonly [ViolinString, ViolinString][] = [
    ['G', 'D'],
    ['D', 'A'],
    ['A', 'E'],
  ];
  for (const [lowStr, highStr] of pairs) {
    const lowOff = midis[0].midi - OPEN_MIDI_BY_STRING[lowStr];
    const highOff = midis[1].midi - OPEN_MIDI_BY_STRING[highStr];
    if (lowOff >= 0 && lowOff <= 14 && highOff >= 0 && highOff <= 16) {
      const lowFinger: FingerNumber = lowOff === 0 ? 0 : (Math.min(4, Math.max(1, lowOff <= 4 ? Math.ceil(lowOff / 2) : 1)) as FingerNumber);
      const highFinger: FingerNumber = highOff === 0 ? 0 : (Math.min(4, Math.max(1, highOff <= 4 ? Math.ceil(highOff / 2) : 4)) as FingerNumber);
      return [
        { vexKey: midis[0].vexKey, midi: midis[0].midi, string: lowStr, finger: lowFinger },
        { vexKey: midis[1].vexKey, midi: midis[1].midi, string: highStr, finger: highFinger },
      ];
    }
  }
  return midis.map((m) => {
    const fit = findBestStringAndFinger(m.midi, 1);
    return { vexKey: m.vexKey, midi: m.midi, string: fit.string, finger: fit.finger };
  });
}

function areAdjacentStrings(a: VoiceEvent, b: VoiceEvent): boolean {
  if (a.isRest || b.isRest || a.pitches.length === 0 || b.pitches.length === 0) return false;
  const sA = STRING_TO_INDEX[a.pitches[0].string];
  const sB = STRING_TO_INDEX[b.pitches[0].string];
  return Math.abs(sA - sB) <= 1;
}

function buildBowingSlursAndArticulations(
  measures: Measure[],
  variantId: string | undefined,
  meta: InternalMeta,
): SlurSpan[] {
  const slurs: SlurSpan[] = [];
  const variant = variantId && meta.supportsBowingVariants ? variantId : 'detache';

  if (variant === 'martele') {
    for (const m of measures) {
      for (const ev of m.events) {
        if (!ev.isRest) ev.articulation = 'martele';
      }
    }
    return slurs;
  }

  // Native default slurs for Paganini Caprice 24 Tema (slurred 4-note turns on beat 2)
  if (meta.id === 'paganini_24_theme') {
    for (const m of measures) {
      if (m.events.length >= 7) {
        m.events[0].articulation = 'staccato';
        slurs.push({ startMeasure: m.index, startEvent: 3, endMeasure: m.index, endEvent: 6 });
      } else if (m.events.length >= 2 && !m.events[0].isRest) {
        m.events[0].articulation = 'accent';
      }
    }
    return slurs;
  }

  // Native default slurs for Hans Sitt Op. 32 No. 20 (6-note 6/8 arpeggio waves when detache/default)
  if (meta.id === 'sitt_32_20_arpeggios' && variant === 'detache') {
    for (const m of measures) {
      if (m.events.length === 12) {
        slurs.push({ startMeasure: m.index, startEvent: 0, endMeasure: m.index, endEvent: 5 });
        slurs.push({ startMeasure: m.index, startEvent: 6, endMeasure: m.index, endEvent: 11 });
      }
    }
    return slurs;
  }

  if (variant === 'detache') {
    return slurs;
  }

  const pushSafeSlur = (mIdx: number, events: VoiceEvent[], startEv: number, endEv: number): void => {
    if (startEv < 0 || endEv >= events.length || endEv <= startEv) return;
    let segStart = startEv;
    for (let i = startEv + 1; i <= endEv; i++) {
      if (events[i].isRest || events[i - 1].isRest || !areAdjacentStrings(events[i - 1], events[i])) {
        if (i - 1 > segStart) {
          slurs.push({ startMeasure: mIdx, startEvent: segStart, endMeasure: mIdx, endEvent: i - 1 });
        }
        segStart = i;
      }
    }
    if (endEv > segStart) {
      slurs.push({ startMeasure: mIdx, startEvent: segStart, endMeasure: mIdx, endEvent: endEv });
    }
  };

  for (const m of measures) {
    const n = m.events.length;
    if (variant === 'slur_2_2') {
      for (let i = 0; i + 1 < n; i += 2) {
        pushSafeSlur(m.index, m.events, i, i + 1);
      }
    } else if (variant === 'slur_3_1') {
      for (let i = 0; i + 3 < n; i += 4) {
        pushSafeSlur(m.index, m.events, i, i + 2);
        if (!m.events[i + 3].isRest) m.events[i + 3].articulation = 'staccato';
      }
    } else if (variant === 'slur_1_3') {
      for (let i = 0; i + 3 < n; i += 4) {
        if (!m.events[i].isRest) m.events[i].articulation = 'staccato';
        pushSafeSlur(m.index, m.events, i + 1, i + 3);
      }
    } else if (variant === 'slur_4') {
      for (let i = 0; i + 3 < n; i += 4) {
        pushSafeSlur(m.index, m.events, i, i + 3);
      }
    }
  }

  return slurs;
}

/**
 * Compiles a verified verbatim public-domain reference excerpt into a validated `Etude` IR object.
 * Runs `validateAndRepairEtude()` and preserves all verbatim pitches & rhythms.
 */
export function getReferenceEtude(id: string, bowingVariant?: string): Etude {
  const cleanId = normalizeRefId(id);
  const meta = INTERNAL_EXCERPTS.find((e) => e.id === cleanId) ?? INTERNAL_EXCERPTS[0];
  const barStrings = VERBATIM_BARS[meta.id];
  if (!barStrings || barStrings.length === 0) {
    throw new Error(`Reference excerpt "${meta.id}" has no verbatim bar data.`);
  }

  const maxPos = meta.difficulty >= 8 ? 8 : meta.difficulty >= 6 ? 6 : 3;
  const isBariolage = meta.id === 'bach_1006_bariolage_ae' || meta.id === 'bach_1006_opening';
  let prevString: ViolinString | undefined;
  let prevPos = 1;
  let prevMidi: number | null = null;
  let lastE5WasOpen = false;

  const measures: Measure[] = barStrings.map((barStr, mIdx) => {
    const tokens = barStr.trim().split(/\s+/);
    const events: VoiceEvent[] = tokens.map((tok, eIdx) => {
      const [pitchPart, tickStr] = tok.split(':');
      const ticks = Number(tickStr);
      const durSpec = TICKS_TO_DURATION[ticks] ?? { duration: '16' as BaseDuration };

      if (pitchPart === 'R') {
        return {
          index: eIdx,
          isRest: true,
          pitches: [],
          duration: durSpec.duration,
          ...(durSpec.dotted ? { dotted: true } : {}),
        };
      }

      const rawKeys = pitchPart.split('+');
      let pitches: PitchSpec[];
      let position = prevPos;

      if (rawKeys.length === 2) {
        pitches = assignDoubleStopPitches(rawKeys);
        prevString = pitches[0].string;
        prevMidi = pitches[0].midi;
      } else {
        const vexKey = rawKeys[0];
        const midi = vexKeyToMidi(vexKey);

        // Authentic Bach BWV 1006 bariolage: alternate open E5 (0) and A-string 4th-finger E5 (4)
        if (isBariolage && midi === 76 && prevMidi === 76) {
          const useOpen = !lastE5WasOpen;
          lastE5WasOpen = useOpen;
          const str: ViolinString = useOpen ? 'E' : 'A';
          const finger: FingerNumber = useOpen ? 0 : 4;
          pitches = [{ vexKey, midi, string: str, finger }];
          prevString = str;
          position = 1;
        } else {
          const targetPos = Math.max(1, Math.min(maxPos, prevPos));
          const fit = findBestStringAndFinger(midi, targetPos, prevString);
          pitches = [{ vexKey, midi, string: fit.string, finger: fit.finger }];
          prevString = fit.string;
          position = fit.position;
          if (midi === 76) lastE5WasOpen = fit.string === 'E' && fit.finger === 0;
        }
        prevPos = position;
        prevMidi = midi;
      }

      const ev: VoiceEvent = {
        index: eIdx,
        pitches,
        duration: durSpec.duration,
        ...(durSpec.dotted ? { dotted: true } : {}),
        ...(mIdx === 0 && eIdx === 0 ? { bowing: 'down' } : {}),
        ...(mIdx === 0 && eIdx === 0 ? { dynamic: meta.id.startsWith('paganini') ? 'mf' : 'f' } : {}),
      };

      // Mark expressive fermata on Paganini Caprice 2 bar 15 cadence
      if (meta.id === 'paganini_2_exposition' && mIdx === 14 && eIdx === 0) {
        ev.articulation = 'fermata' as ArticulationType;
      }

      return ev;
    });

    return { index: mIdx, events };
  });

  const slurs = buildBowingSlursAndArticulations(measures, bowingVariant, meta);
  const variantObj =
    bowingVariant && meta.supportsBowingVariants
      ? REFERENCE_BOWING_VARIANTS.find((v) => v.id === bowingVariant)
      : undefined;

  const variantSuffix = variantObj && variantObj.id !== 'detache' ? ` · ${variantObj.shortLabel}` : '';

  const rawEtude: Etude = {
    id: `ref_${meta.id}`,
    title: `${meta.workTitle}`,
    subtitle: `${meta.composer} · ${meta.barRange}${variantSuffix}`,
    style: meta.composer.includes('Bach') || meta.composer.includes('Paganini') ? 'custom' : 'kreutzer',
    skillId: meta.skill,
    archetypeId: `ref_${meta.id}`,
    ...(variantObj ? { bowingPatternId: variantObj.id } : {}),
    difficulty: meta.difficulty,
    keySignature: meta.keySignature,
    timeSignature: { ...meta.timeSignature },
    tempoBpm: meta.tempoBpm,
    tempoMarking: meta.tempoMarking,
    measures,
    slurs,
    hairpins: [],
    physicalLoad: meta.physicalLoad,
    lhStrain: meta.lhStrain,
    rhStrain: meta.rhStrain,
    coachingNote: `${meta.coachingCue} (${meta.sourceAttribution})`,
    practiceFocus: [
      `Strings: ${meta.targetStrings.join(', ')}`,
      meta.barRange,
      meta.publicDomainNote,
    ],
    source: 'algorithmic',
    createdAt: new Date().toISOString(),
  };

  const { etude } = validateAndRepairEtude(rawEtude);
  return etude;
}

/**
 * Cycles cleanly through the verbatim Public-Domain Reference Library without repeating
 * recently played excerpts, optionally filtered by `SkillId` and `allowedComposers`.
 */
export function selectNextReferenceEtude(
  recentIds: string[],
  skillFilter?: SkillId,
  bowingVariant?: string,
  allowedComposers?: readonly string[],
): Etude {
  const composerSet =
    allowedComposers && allowedComposers.length > 0 ? new Set(allowedComposers) : null;
  const composerPool = composerSet
    ? REFERENCE_EXCERPTS.filter((e) => composerSet.has(e.composer))
    : REFERENCE_EXCERPTS;
  const basePool = composerPool.length > 0 ? composerPool : REFERENCE_EXCERPTS;

  const skillPool = skillFilter ? basePool.filter((e) => e.skill === skillFilter) : basePool;
  const activePool = skillPool.length > 0 ? skillPool : basePool;

  const normalizedRecent = recentIds.map(normalizeRefId);
  const recentSet = new Set(normalizedRecent);

  // First pick an unseen excerpt in catalog order
  const unseen = activePool.find((e) => !recentSet.has(e.id));
  if (unseen) {
    return getReferenceEtude(unseen.id, bowingVariant);
  }

  // All excerpts in the pool have been played: pick the least-recently-played one
  let chosen = activePool[0];
  let oldestRank = Infinity;
  for (const item of activePool) {
    const lastIdx = normalizedRecent.lastIndexOf(item.id);
    if (lastIdx < oldestRank) {
      oldestRank = lastIdx;
      chosen = item;
    }
  }

  return getReferenceEtude(chosen.id, bowingVariant);
}
