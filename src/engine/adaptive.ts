/**
 * Adaptive returning-player engine, strain guardrails, Kreutzer/Polo workout selector,
 * and longitudinal LLM memory distiller.
 *
 * Implements docs/pedagogy-spec.md §3 and docs/architecture-spec.md §1.3:
 *   - Continuous 1.0..10.0 mastery updates with novelty/rustiness gain & streak escape
 *   - Friction EMA (alpha = 0.35) & decoupled micro-adaptations
 *   - Hard returning-player strain guardrails:
 *       * No back-to-back lhStrain >= 4 in Auto Mix
 *       * Rolling 3-etude LH & RH strain budget <= 10
 *       * Automatic left_hand_recovery on hand_tension tag
 *   - SessionSteer TTL countdown
 *   - Concise ~250-350 token longitudinal memory brief including steerLog
 */

import {
  ALL_FRICTION_TAGS,
  ALL_SKILL_IDS,
  type ComfortLevel,
  type Etude,
  type EtudeStyle,
  type FeedbackEntry,
  type FeedbackRating,
  type FrictionTag,
  type GenerationRequest,
  type PhysicalState,
  type PlayerProfile,
  type SessionState,
  type SessionSteer,
  type SkillId,
  type SkillMastery,
  type SteerLogEntry,
  type SteerProfileAdjustment,
  type StrainLevel,
  type TimeSignature,
  type ViewportDensityPreset,
  type WorkoutFocusMode,
  type WorkoutPlan,
} from '../types/etude';

/* ============================================================================
 * 1. Kreutzer & Enrico Polo Skill & Archetype Metadata
 * ========================================================================== */

export interface ArchetypeCatalogEntry {
  id: string;
  label: string;
  minLevel: number;
  style: EtudeStyle;
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  directive: string;
}

export interface SkillMeta {
  id: SkillId;
  label: string;
  shortLabel: string;
  repertoire: string;
  defaultStyle: EtudeStyle;
  defaultWeight: number;
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  description: string;
  archetypes: readonly ArchetypeCatalogEntry[];
}

export interface BowingPatternMeta {
  id: string;
  label: string;
  minLevel: number;
  rhStrain: StrainLevel;
  directive: string;
}

export const KREUTZER_BOWING_PATTERNS: readonly BowingPatternMeta[] = [
  { id: 'k2_detache', label: 'Broad Détaché', minLevel: 1, rhStrain: 3, directive: 'Even, resonant détaché tone across beats' },
  { id: 'k2_slur_2_2', label: '2+2 Legato Slurs', minLevel: 1, rhStrain: 2, directive: 'Balanced 2+2 bow division with smooth legato' },
  { id: 'k2_slur_4', label: '4-Note Slurs', minLevel: 2, rhStrain: 3, directive: 'Even 4-note slur distribution per beat' },
  { id: 'k2_slur_3_1', label: '3+1 Asymmetric Slurs', minLevel: 3, rhStrain: 3, directive: 'Asymmetric 3+1 slur with agile bow-speed recovery' },
  { id: 'k2_slur_1_3', label: '1+3 Upbeat Slurs', minLevel: 3, rhStrain: 3, directive: 'Detached downbeat into 3-note legato slur' },
  { id: 'k2_slur_1_2_1', label: '1+2+1 Syncopated Slurs', minLevel: 4, rhStrain: 4, directive: 'Syncopated 1+2+1 Kreutzer #2 slur pattern' },
  { id: 'k2_slur_2_det_2', label: '2 Slurred + 2 Crisp', minLevel: 4, rhStrain: 4, directive: 'Mixed 2-note legato paired with crisp martelé/spiccato' },
  { id: 'k2_hooked_3_1', label: 'Hooked Dotted 3+1', minLevel: 4, rhStrain: 4, directive: 'Buoyant hooked dotted rhythm with crisp release' },
  { id: 'k2_slur_8', label: '8-Note Long Slurs', minLevel: 5, rhStrain: 3, directive: 'Long-line 8-note bow conservation' },
  { id: 'k2_uneven_accents', label: 'Rotating Accents', minLevel: 5, rhStrain: 4, directive: 'Index pronation with rotating beat accents' },
  { id: 'k2_slurred_stacc_4', label: '4-Note Slurred Staccato', minLevel: 6, rhStrain: 5, directive: 'Crisp articulated 4-note slurred staccato' },
  { id: 'k2_cross_accent_slur', label: 'Cross-Beat Syncopated Slurs', minLevel: 6, rhStrain: 5, directive: 'Syncopated cross-beat 2+2 slurs' },
] as const;

export const SKILL_META: Record<SkillId, SkillMeta> = {
  shifting: {
    id: 'shifting',
    label: 'Shifting & Positions',
    shortLabel: 'Shifting',
    repertoire: 'Kreutzer #8, #11, #12, #27',
    defaultStyle: 'kreutzer',
    defaultWeight: 0.2,
    lhStrain: 3,
    rhStrain: 2,
    description: 'Vocal Kreutzer position shifts across 1st–7th positions with resonance anchors.',
    archetypes: [
      { id: 'shift_same_finger', label: 'Same-Finger Cantabile Shift', minLevel: 1, style: 'kreutzer', lhStrain: 2, rhStrain: 2, directive: 'Lyrical Kreutzer #11 same-finger glide with released thumb' },
      { id: 'shift_old_finger', label: 'Classical Old-Finger Shift', minLevel: 2, style: 'kreutzer', lhStrain: 3, rhStrain: 2, directive: 'Guide-finger shift landing cleanly on resonance anchors' },
      { id: 'shift_half_whole', label: 'Adjacent-Position Sequences', minLevel: 3, style: 'kreutzer', lhStrain: 3, rhStrain: 2, directive: 'Sequential 1st–2nd–3rd–4th position climbs (Kreutzer #10)' },
      { id: 'shift_string_cross', label: 'String-Crossing Shifts', minLevel: 3, style: 'kreutzer', lhStrain: 3, rhStrain: 3, directive: 'Coordinated adjacent-string crossings during position changes' },
      { id: 'shift_new_finger', label: 'Expressive New-Finger Shift', minLevel: 4, style: 'kreutzer', lhStrain: 3, rhStrain: 2, directive: 'Expressive incoming-finger vocal shifts in cantabile phrases' },
      { id: 'shift_leap', label: 'Expressive Interval Leaps', minLevel: 5, style: 'kreutzer', lhStrain: 4, rhStrain: 2, directive: 'Kreutzer #27 melodic leaps resolving to resonant harmonic targets' },
    ],
  },
  arpeggios: {
    id: 'arpeggios',
    label: 'Arpeggios & Broken Chords',
    shortLabel: 'Arpeggios',
    repertoire: 'Kreutzer #12, #13, #29',
    defaultStyle: 'kreutzer',
    defaultWeight: 0.16,
    lhStrain: 2,
    rhStrain: 3,
    description: 'Flowing Kreutzer broken chords, 7th chains, and undulating string waves.',
    archetypes: [
      { id: 'arp_triad_2str', label: '2-String Broken Triads', minLevel: 1, style: 'kreutzer', lhStrain: 2, rhStrain: 2, directive: 'Warm-up melodic broken triads across I–IV–V–I' },
      { id: 'arp_triad_3_4str', label: '3- & 4-String Undulating Waves', minLevel: 3, style: 'kreutzer', lhStrain: 2, rhStrain: 3, directive: 'Smooth Kreutzer #13/#29 arpeggio waves with fluid right-elbow planes' },
      { id: 'arp_dom7_dim7', label: 'Dom7 & Dim7 Harmonic Chains', minLevel: 4, style: 'kreutzer', lhStrain: 3, rhStrain: 3, directive: 'Dramatic Kreutzer #12 dominant & diminished 7th sequences' },
      { id: 'arp_harmonic_cycle', label: 'Shifting Arpeggio Cycle', minLevel: 5, style: 'kreutzer', lhStrain: 3, rhStrain: 3, directive: 'Melodic 2-octave shifting arpeggio progression' },
      { id: 'arp_kreutzer_12', label: 'Kreutzer #12 Brisk Arpeggios', minLevel: 6, style: 'kreutzer', lhStrain: 4, rhStrain: 4, directive: 'Energetic 16th-note Kreutzer #12 broken chords climbing 1st–5th pos' },
    ],
  },
  double_stops: {
    id: 'double_stops',
    label: 'Polo & Kreutzer Double Stops',
    shortLabel: 'Double Stops',
    repertoire: 'Polo Op. 30 #1–20; Kreutzer #25, #33–36',
    defaultStyle: 'polo',
    defaultWeight: 0.18,
    lhStrain: 4,
    rhStrain: 3,
    description: 'Singing Enrico Polo 3rds, 6ths, drones, and Kreutzer melodic octaves.',
    archetypes: [
      { id: 'polo_drone_melody', label: 'Polo Open-String Drone & Melody', minLevel: 1, style: 'polo', lhStrain: 2, rhStrain: 2, directive: 'Enrico Polo Book 1 resonant open-string drone supporting a singing melody' },
      { id: 'polo_cantabile_thirds', label: 'Polo Singing Thirds', minLevel: 4, style: 'polo', lhStrain: 4, rhStrain: 3, directive: 'Enrico Polo cantabile parallel and broken 3rds with balanced bow weight' },
      { id: 'polo_cantabile_sixths', label: 'Polo Lyrical Sixths', minLevel: 4, style: 'polo', lhStrain: 4, rhStrain: 3, directive: 'Enrico Polo Italian song-form 6ths with smooth, tension-free shifts' },
      { id: 'ds_octaves_1_4', label: 'Melodic 1–4 Octaves', minLevel: 5, style: 'kreutzer_polo', lhStrain: 5, rhStrain: 3, directive: 'Gliding 1–4 octave frame anchored by open-string resonance checks' },
      { id: 'ds_unisons', label: 'Resonant Unisons', minLevel: 5, style: 'polo', lhStrain: 4, rhStrain: 3, directive: 'Pitch-matching resonant unisons woven into lyrical phrases' },
      { id: 'ds_tenths', label: 'Expressive Tenths', minLevel: 8, style: 'polo', lhStrain: 5, rhStrain: 3, directive: 'Expressive Polo #28–30 tenths introduced cleanly in upper positions' },
      { id: 'ds_fingered_octaves', label: 'Fingered Octaves', minLevel: 9, style: 'kreutzer_polo', lhStrain: 5, rhStrain: 3, directive: 'Alternating 1–3 / 2–4 fingered octave phrases' },
    ],
  },
  crossed_double_stops: {
    id: 'crossed_double_stops',
    label: 'Crossed-Finger Double Stops',
    shortLabel: 'Crossed DS',
    repertoire: 'Polo Op. 30 #12–30; Kreutzer #32, #35, #38–42',
    defaultStyle: 'polo',
    defaultWeight: 0.16,
    lhStrain: 5,
    rhStrain: 3,
    description: 'Enrico Polo crossed-finger 3rds, shared-finger 6th swaps, and 2-voice polyphony.',
    archetypes: [
      { id: 'cds_anchor_crossing', label: 'Polo Anchor-Finger Crossing', minLevel: 1, style: 'polo', lhStrain: 4, rhStrain: 3, directive: 'Hold sustained anchor finger while adjacent voice crosses smoothly' },
      { id: 'cds_thirds_interlock', label: 'Interlocked Thirds Crossing', minLevel: 5, style: 'polo', lhStrain: 5, rhStrain: 3, directive: 'Scissor-prepare 1–3 underneath 2–4 for seamless Polo interlocked 3rds' },
      { id: 'cds_sixths_swap', label: 'Polo Shared-Finger Sixth Swaps', minLevel: 5, style: 'polo', lhStrain: 5, rhStrain: 3, directive: 'Pivot shared finger cleanly across adjacent strings in singing 6ths (1,2 -> 2,3 -> 3,4)' },
      { id: 'cds_polo_two_voice', label: 'Polo 2-Voice Polyphonic Study', minLevel: 7, style: 'polo', lhStrain: 5, rhStrain: 3, directive: 'Contrapuntal 2-voice Polo study with oblique suspensions and expressive cadence' },
    ],
  },
  bowing: {
    id: 'bowing',
    label: 'Kreutzer Bowing Circuit',
    shortLabel: 'Bowing',
    repertoire: 'Kreutzer #2, #4–7, #13',
    defaultStyle: 'kreutzer',
    defaultWeight: 0.18,
    lhStrain: 2,
    rhStrain: 4,
    description: 'Melodic Kreutzer #2 bowing permutations, martelé, spiccato, and bariolage.',
    archetypes: [
      { id: 'bow_detache_martele', label: 'Broad Détaché & Martelé', minLevel: 1, style: 'kreutzer', lhStrain: 1, rhStrain: 3, directive: 'Energetic Kreutzer #6/#7 détaché and crisp martelé releases' },
      { id: 'bow_kreutzer2_perms', label: 'Kreutzer #2 Bowing Permutations', minLevel: 2, style: 'kreutzer', lhStrain: 2, rhStrain: 4, directive: 'Lively Kreutzer #2 melodic perpetuum mobile with canonical slur groupings' },
      { id: 'bow_string_cross_slurs', label: 'Flowing String-Crossing Slurs', minLevel: 2, style: 'kreutzer', lhStrain: 2, rhStrain: 3, directive: 'Fluid adjacent-string oscillation inside smooth legato slurs' },
      { id: 'bow_hooked_staccato', label: 'Hooked & Slurred Staccato', minLevel: 4, style: 'kreutzer', lhStrain: 2, rhStrain: 4, directive: 'Buoyant Kreutzer #4/#5 hooked dotted and slurred staccato vitality' },
      { id: 'bow_bariolage', label: 'Bariolage Waves', minLevel: 4, style: 'kreutzer', lhStrain: 2, rhStrain: 4, directive: 'Shimmering Kreutzer #13 stopped-vs-open bariolage waves' },
      { id: 'bow_spiccato', label: 'Playful Spiccato & Sautillé', minLevel: 5, style: 'kreutzer', lhStrain: 2, rhStrain: 4, directive: 'Balance-point spiccato bounce with buoyant wrist flexibility' },
    ],
  },
  agility: {
    id: 'agility',
    label: 'Agility, Trills & Chromaticism',
    shortLabel: 'Agility',
    repertoire: 'Kreutzer #9, #15–22, #26',
    defaultStyle: 'kreutzer',
    defaultWeight: 0.12,
    lhStrain: 4,
    rhStrain: 2,
    description: 'Graceful Kreutzer finger-frame velocity, measured trills, extensions, and chromaticism.',
    archetypes: [
      { id: 'agil_melodic_frames', label: 'Melodic Tetrachord Velocity', minLevel: 1, style: 'kreutzer', lhStrain: 3, rhStrain: 2, directive: 'Lively Kreutzer #3/#9 finger-frame agility over clear chord changes' },
      { id: 'agil_trill_etude', label: 'Kreutzer Melodic Trills', minLevel: 3, style: 'kreutzer', lhStrain: 4, rhStrain: 2, directive: 'Measured Kreutzer #15–22 trill cells with light, lifted fingers' },
      { id: 'agil_chromatic', label: 'Melodic Chromatic Lines', minLevel: 4, style: 'kreutzer', lhStrain: 4, rhStrain: 2, directive: 'Flowing Kreutzer #26 chromatic neighbor & passing lines into diatonic cadences' },
      { id: 'agil_extensions', label: 'Forward & Backward Extensions', minLevel: 5, style: 'kreutzer', lhStrain: 4, rhStrain: 2, directive: 'Musical high-4 and low-1 extensions without palm tension' },
      { id: 'agil_ds_trills', label: 'Double-Stop Trills', minLevel: 8, style: 'kreutzer_polo', lhStrain: 5, rhStrain: 3, directive: 'Sustained anchor voice paired with light adjacent-finger trills' },
    ],
  },
};

const VALID_VEX_KEYS = new Set<string>([
  'C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab',
  'Am', 'Em', 'Bm', 'F#m', 'C#m', 'Dm', 'Gm', 'Cm', 'Fm',
]);

const KEYS_BY_ACCIDENTAL_TIER: readonly (readonly string[])[] = [
  ['C', 'G', 'D', 'F', 'Am', 'Dm', 'Em'],                         // 0–2 acc (L1–2, reading friendly)
  ['G', 'D', 'A', 'F', 'Bb', 'Em', 'Bm', 'Dm', 'Gm'],             // 0–3 acc (L3–4)
  ['G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Am', 'Em', 'Bm', 'Dm', 'Gm', 'Cm'], // 0–4 acc (L5–6)
  ['C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'Dm', 'Gm', 'Cm', 'Fm'], // All 19 (L7–10)
];

const RESONANCE_FRIENDLY_KEYS = ['G', 'D', 'A', 'C', 'Em', 'Dm'];

const BASE_DELTA: Record<FeedbackRating, number> = {
  too_easy: 0.45,
  just_right: 0.12,
  stretch: -0.05,
  too_hard: -0.55,
};

const FRICTION_EMA_ALPHA = 0.35;
const MAX_HISTORY_ENTRIES = 200;
const MAX_STEER_LOG_ENTRIES = 40;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Number(val.toFixed(2));
}

function round3(val: number): number {
  return Number(val.toFixed(3));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function seededUnit(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function cloneProfile(profile: PlayerProfile): PlayerProfile {
  const mastery = {} as Record<SkillId, SkillMastery>;
  for (const skillId of ALL_SKILL_IDS) {
    const m = profile.mastery[skillId];
    mastery[skillId] = {
      ...m,
      recentRatings: [...m.recentRatings],
      frictionTallies: { ...m.frictionTallies },
      recentArchetypes: [...m.recentArchetypes],
    };
  }
  return {
    ...profile,
    mastery,
    history: [...profile.history],
    steerLog: [...profile.steerLog],
    bookmarks: [...profile.bookmarks],
    preferences: { ...profile.preferences },
  };
}

function cloneSession(session: SessionState): SessionState {
  return {
    ...session,
    activeSteer: session.activeSteer
      ? {
          ...session.activeSteer,
          avoidSkills: [...session.activeSteer.avoidSkills],
          preferSkills: [...session.activeSteer.preferSkills],
          preferredArchetypes: [...session.activeSteer.preferredArchetypes],
          techniqueHints: [...session.activeSteer.techniqueHints],
        }
      : null,
    recentSkills: [...session.recentSkills],
    recentKeys: [...session.recentKeys],
    recentMeters: [...session.recentMeters],
    recentLhStrains: [...session.recentLhStrains],
    recentRhStrains: [...session.recentRhStrains],
    sessionLevelOffset: { ...session.sessionLevelOffset },
  };
}

function buildPresetSteerForPhysicalState(state: PhysicalState): SessionSteer | null {
  const now = new Date().toISOString();
  switch (state) {
    case 'fresh':
      return null;
    case 'warming_up':
      return {
        physicalState: 'warming_up',
        avoidSkills: ['double_stops', 'crossed_double_stops', 'agility'],
        preferSkills: ['bowing', 'arpeggios', 'shifting'],
        preferredArchetypes: ['bow_detache_martele', 'arp_triad_2str', 'polo_drone_melody'],
        maxPosition: 3,
        difficultyDelta: -0.75,
        techniqueHints: ['warm-up', 'resonant'],
        remainingEtudes: 2,
        summaryLabel: 'Warm-Up · Gentle Start',
        updatedAt: now,
      };
    case 'left_hand_recovery':
      return {
        physicalState: 'left_hand_recovery',
        avoidSkills: ['double_stops', 'crossed_double_stops', 'agility'],
        preferSkills: ['bowing', 'arpeggios'],
        preferredArchetypes: ['bow_detache_martele', 'bow_string_cross_slurs', 'arp_triad_2str'],
        maxPosition: 3,
        spanScale: 0.85,
        difficultyDelta: -0.5,
        techniqueHints: ['light-left-hand', 'bow-focused'],
        remainingEtudes: 3,
        summaryLabel: 'LH Recovery · Bow-Focused',
        updatedAt: now,
      };
    case 'bow_arm_recovery':
      return {
        physicalState: 'bow_arm_recovery',
        avoidSkills: ['bowing'],
        preferSkills: ['shifting', 'double_stops'],
        preferredArchetypes: ['shift_same_finger', 'shift_old_finger', 'polo_cantabile_sixths', 'polo_drone_melody'],
        tempoScale: 0.82,
        difficultyDelta: -0.35,
        techniqueHints: ['cantabile', 'legato'],
        remainingEtudes: 3,
        summaryLabel: 'Bow Recovery · Cantabile',
        updatedAt: now,
      };
    case 'gentle_cooldown':
      return {
        physicalState: 'gentle_cooldown',
        avoidSkills: ['crossed_double_stops', 'agility'],
        preferSkills: ['bowing', 'shifting'],
        preferredArchetypes: ['polo_drone_melody', 'shift_same_finger', 'bow_string_cross_slurs'],
        maxPosition: 3,
        tempoScale: 0.85,
        difficultyDelta: -1.0,
        techniqueHints: ['cantabile', 'cooldown'],
        remainingEtudes: 2,
        summaryLabel: 'Gentle Cooldown',
        updatedAt: now,
      };
  }
}

/* ============================================================================
 * 2. Session Lifecycle & Feedback Loop
 * ========================================================================== */

export function createInitialSession(): SessionState {
  return {
    sessionId: makeId('sess'),
    startedAt: new Date().toISOString(),
    etudesCompleted: 0,
    physicalState: 'warming_up',
    activeSteer: null,
    focusMode: 'auto_mix',
    recentSkills: [],
    recentKeys: [],
    recentMeters: [],
    recentLhStrains: [],
    recentRhStrains: [],
    sessionLevelOffset: {},
  };
}

export interface FeedbackUpdateResult {
  profile: PlayerProfile;
  session: SessionState;
  entry: FeedbackEntry;
  previousProfile: PlayerProfile;
  previousSession: SessionState;
}

export function recordFeedback(
  profile: PlayerProfile,
  session: SessionState,
  etude: Etude,
  rating: FeedbackRating,
  frictionTags: FrictionTag[] = [],
  now: Date = new Date(),
): FeedbackUpdateResult {
  const previousProfile = cloneProfile(profile);
  const previousSession = cloneSession(session);

  const nextProfile = cloneProfile(profile);
  const nextSession = cloneSession(session);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  const skillId = etude.skillId;
  const mastery = nextProfile.mastery[skillId];

  // 1. Calibration / rustiness gain K in [1.0, 1.8]
  const daysSince =
    mastery.lastPracticedAt !== null
      ? Math.max(0, (nowMs - Date.parse(mastery.lastPracticedAt)) / 86_400_000)
      : 14;
  const noveltyGain = 0.65 * Math.exp(-mastery.attempts / 4);
  const rustGain = daysSince > 7 ? Math.min(0.25, (daysSince - 7) * 0.025) : 0;
  const K = Math.min(1.8, 1.0 + noveltyGain + rustGain);

  // 2. Consecutive streak escape multiplier
  const prevRating = mastery.recentRatings[mastery.recentRatings.length - 1];
  const streakMult =
    (rating === 'too_easy' && prevRating === 'too_easy') ||
    (rating === 'too_hard' && prevRating === 'too_hard')
      ? 1.35
      : 1.0;

  let delta = BASE_DELTA[rating] * K * streakMult;

  // 3. Decrement existing activeSteer TTL before applying any new hand_tension override
  if (nextSession.activeSteer) {
    const rem = nextSession.activeSteer.remainingEtudes;
    if (typeof rem === 'number' && rem > 0) {
      const nextRem = rem - 1;
      if (nextRem <= 0) {
        nextSession.activeSteer = null;
        nextSession.physicalState = 'fresh';
      } else {
        nextSession.activeSteer = {
          ...nextSession.activeSteer,
          remainingEtudes: nextRem,
        };
      }
    }
  }

  // 4. Friction-tag decoupling & hand-tension rehab guardrail
  const uniqueTags = Array.from(new Set(frictionTags));
  if (uniqueTags.includes('hand_tension')) {
    delta = Math.min(delta, -0.35);
    nextSession.physicalState = 'left_hand_recovery';
    nextSession.activeSteer = {
      physicalState: 'left_hand_recovery',
      avoidSkills: ['double_stops', 'crossed_double_stops', 'agility'],
      preferSkills: ['bowing', 'arpeggios'],
      preferredArchetypes: ['bow_detache_martele', 'bow_string_cross_slurs', 'arp_triad_2str'],
      maxPosition: 3,
      spanScale: 0.85,
      difficultyDelta: -0.5,
      techniqueHints: ['light-left-hand', 'bow-focused'],
      remainingEtudes: 2,
      summaryLabel: 'LH Recovery · Bow-Focused',
      updatedAt: nowIso,
    };
    nextSession.sessionLevelOffset[skillId] = Math.min(
      nextSession.sessionLevelOffset[skillId] ?? 0,
      -0.5,
    );
  }

  if (
    (uniqueTags.includes('intonation') ||
      uniqueTags.includes('shifting') ||
      uniqueTags.includes('cross_finger')) &&
    delta > 0
  ) {
    delta = 0;
  }

  // 5. Commit clamped continuous rating [1.0, 10.0] & uncertainty decay
  const prevStreak = mastery.streak;
  mastery.rating = clamp(round2(mastery.rating + delta), 1.0, 10.0);
  if (rating === 'too_hard' && prevStreak >= 2) {
    mastery.uncertainty = clamp(round3(mastery.uncertainty + 0.15), 0.35, 1.6);
  } else {
    mastery.uncertainty = clamp(round3(mastery.uncertainty * 0.88), 0.35, 1.6);
  }

  mastery.attempts += 1;
  mastery.streak = rating === 'just_right' || rating === 'too_easy' ? mastery.streak + 1 : 0;
  mastery.lastPracticedAt = nowIso;
  mastery.etudesSincePracticed = 0;
  mastery.recentRatings = [...mastery.recentRatings.slice(-4), rating];
  if (etude.archetypeId) {
    mastery.recentArchetypes = [...mastery.recentArchetypes.slice(-2), etude.archetypeId];
  }

  // Increment etudesSincePracticed for all other skills
  for (const otherId of ALL_SKILL_IDS) {
    if (otherId !== skillId) {
      nextProfile.mastery[otherId].etudesSincePracticed += 1;
    }
  }

  // 6. Update friction EMA across all 6 tags
  for (const tag of ALL_FRICTION_TAGS) {
    const observed = uniqueTags.includes(tag) ? 1 : 0;
    const prevEma = mastery.frictionTallies[tag] ?? 0;
    mastery.frictionTallies[tag] = round3(
      FRICTION_EMA_ALPHA * observed + (1 - FRICTION_EMA_ALPHA) * prevEma,
    );
  }

  // 7. Record FeedbackEntry & update session rolling telemetry
  const entry: FeedbackEntry = {
    id: makeId('fb'),
    etudeId: etude.id,
    etudeTitle: etude.title,
    skillId,
    ...(etude.archetypeId ? { archetypeId: etude.archetypeId } : {}),
    difficulty: etude.difficulty,
    keySignature: etude.keySignature,
    rating,
    frictionTags: uniqueTags,
    source: etude.source,
    physicalLoad: etude.physicalLoad,
    lhStrain: etude.lhStrain,
    rhStrain: etude.rhStrain,
    timestamp: nowIso,
  };

  nextProfile.history = [...nextProfile.history, entry].slice(-MAX_HISTORY_ENTRIES);
  nextProfile.totalEtudesCompleted += 1;
  nextProfile.updatedAt = nowIso;

  nextSession.etudesCompleted += 1;
  nextSession.recentSkills = [...nextSession.recentSkills, skillId].slice(-4);
  nextSession.recentKeys = [...nextSession.recentKeys, etude.keySignature].slice(-3);
  const meterStr = `${etude.timeSignature.beats}/${etude.timeSignature.beatValue}`;
  nextSession.recentMeters = [...nextSession.recentMeters, meterStr].slice(-2);
  nextSession.recentLhStrains = [...nextSession.recentLhStrains, etude.lhStrain].slice(-3);
  nextSession.recentRhStrains = [...nextSession.recentRhStrains, etude.rhStrain].slice(-3);

  // Automatic transition out of initial warm-up after 2 completed etudes
  if (
    nextSession.physicalState === 'warming_up' &&
    nextSession.activeSteer === null &&
    nextSession.etudesCompleted >= 2
  ) {
    nextSession.physicalState = 'fresh';
  }

  return {
    profile: nextProfile,
    session: nextSession,
    entry,
    previousProfile,
    previousSession,
  };
}

/**
 * Reverts the most recent feedback submission.
 * When `previousProfile` and `previousSession` snapshots from `recordFeedback()` are provided,
 * restores the exact pre-rating state; otherwise performs a best-effort rollback on the last entry.
 */
export function undoLastFeedback(
  profile: PlayerProfile,
  session: SessionState,
  previousProfile?: PlayerProfile,
  previousSession?: SessionState,
): { profile: PlayerProfile; session: SessionState } {
  if (previousProfile && previousSession) {
    return {
      profile: cloneProfile(previousProfile),
      session: cloneSession(previousSession),
    };
  }

  const nextProfile = cloneProfile(profile);
  const nextSession = cloneSession(session);
  const popped = nextProfile.history.pop();
  if (!popped) {
    return { profile: nextProfile, session: nextSession };
  }

  const m = nextProfile.mastery[popped.skillId];
  m.attempts = Math.max(0, m.attempts - 1);
  m.recentRatings = m.recentRatings.slice(0, -1);
  if (popped.archetypeId && m.recentArchetypes[m.recentArchetypes.length - 1] === popped.archetypeId) {
    m.recentArchetypes = m.recentArchetypes.slice(0, -1);
  }

  nextProfile.totalEtudesCompleted = Math.max(0, nextProfile.totalEtudesCompleted - 1);
  nextProfile.updatedAt = new Date().toISOString();

  nextSession.etudesCompleted = Math.max(0, nextSession.etudesCompleted - 1);
  nextSession.recentSkills = nextSession.recentSkills.slice(0, -1);
  nextSession.recentKeys = nextSession.recentKeys.slice(0, -1);
  nextSession.recentMeters = nextSession.recentMeters.slice(0, -1);
  nextSession.recentLhStrains = nextSession.recentLhStrains.slice(0, -1);
  nextSession.recentRhStrains = nextSession.recentRhStrains.slice(0, -1);

  return { profile: nextProfile, session: nextSession };
}

export function applyManualPhysicalState(
  session: SessionState,
  state: PhysicalState,
): SessionState {
  const next = cloneSession(session);
  next.physicalState = state;
  next.activeSteer = buildPresetSteerForPhysicalState(state);
  return next;
}

export function applyManualFocusMode(
  session: SessionState,
  mode: WorkoutFocusMode,
): SessionState {
  const next = cloneSession(session);
  next.focusMode = mode;
  return next;
}

export function applySteerToSession(
  session: SessionState,
  steer: SessionSteer | null,
): SessionState {
  const next = cloneSession(session);
  if (!steer) {
    next.activeSteer = null;
    next.physicalState = 'fresh';
    return next;
  }
  next.activeSteer = {
    ...steer,
    avoidSkills: [...steer.avoidSkills],
    preferSkills: [...steer.preferSkills],
    preferredArchetypes: [...steer.preferredArchetypes],
    techniqueHints: [...steer.techniqueHints],
  };
  next.physicalState = steer.physicalState;
  return next;
}

export function applySteerProfileAdjustments(
  profile: PlayerProfile,
  adjustments: SteerProfileAdjustment[] = [],
): PlayerProfile {
  if (!adjustments.length) return profile;
  const next = cloneProfile(profile);
  const nowIso = new Date().toISOString();

  for (const adj of adjustments) {
    const mastery = next.mastery[adj.skillId];
    if (!mastery || typeof adj.ratingDelta !== 'number' || !Number.isFinite(adj.ratingDelta)) {
      continue;
    }
    const clampedDelta = clamp(adj.ratingDelta, -1.0, 1.0);
    mastery.rating = clamp(round2(mastery.rating + clampedDelta), 1.0, 10.0);
  }

  next.updatedAt = nowIso;
  return next;
}

export function appendSteerLog(profile: PlayerProfile, entry: SteerLogEntry): PlayerProfile {
  const next = cloneProfile(profile);
  next.steerLog = [...next.steerLog, entry].slice(-MAX_STEER_LOG_ENTRIES);
  next.updatedAt = new Date().toISOString();
  return next;
}

export const COMFORT_LEVEL_META: Record<
  ComfortLevel,
  { label: string; subtitle: string; ratings: Record<SkillId, number> }
> = {
  gentle_warmup: {
    label: 'Gentle Warm-Up',
    subtitle: 'First–third position, open resonances & easy hand flow',
    ratings: {
      shifting: 3.0,
      arpeggios: 3.0,
      double_stops: 2.8,
      crossed_double_stops: 2.5,
      bowing: 3.0,
      agility: 3.0,
    },
  },
  returning_flow: {
    label: 'Returning Flow',
    subtitle: 'Balanced Kreutzer & Polo phrases with comfortable shifts',
    ratings: {
      shifting: 5.0,
      arpeggios: 5.0,
      double_stops: 4.2,
      crossed_double_stops: 4.0,
      bowing: 5.0,
      agility: 5.0,
    },
  },
  athletic_conditioning: {
    label: 'Athletic Conditioning',
    subtitle: 'Brisk Kreutzer bowings, 5th position & crossed double stops',
    ratings: {
      shifting: 6.8,
      arpeggios: 6.8,
      double_stops: 6.4,
      crossed_double_stops: 6.0,
      bowing: 6.8,
      agility: 6.6,
    },
  },
  virtuoso_stretch: {
    label: 'Virtuoso Stretch',
    subtitle: 'Upper positions, tenths, fingered octaves & caprice agility',
    ratings: {
      shifting: 8.5,
      arpeggios: 8.5,
      double_stops: 8.2,
      crossed_double_stops: 7.8,
      bowing: 8.5,
      agility: 8.4,
    },
  },
};

/**
 * Updates the player's comfort band without numeric difficulty-grading pills.
 */
export function applyComfortLevel(
  profile: PlayerProfile,
  comfortLevel: ComfortLevel,
): PlayerProfile {
  const next = cloneProfile(profile);
  const ratings = COMFORT_LEVEL_META[comfortLevel].ratings;
  for (const skillId of ALL_SKILL_IDS) {
    next.mastery[skillId].rating = ratings[skillId];
  }
  next.preferences.comfortLevel = comfortLevel;
  next.updatedAt = new Date().toISOString();
  return next;
}

/**
 * Advances session telemetry, spaced-skill recency, Auto Mix strain rolling window,
 * and SessionSteer TTL whenever an etude is completed/advanced on the stand.
 */
export function recordEtudeServed(
  profile: PlayerProfile,
  session: SessionState,
  etude: Etude,
  now: Date = new Date(),
): { profile: PlayerProfile; session: SessionState } {
  const nextProfile = cloneProfile(profile);
  const nextSession = cloneSession(session);
  const nowIso = now.toISOString();
  const skillId = etude.skillId;

  const mastery = nextProfile.mastery[skillId];
  mastery.attempts += 1;
  mastery.lastPracticedAt = nowIso;
  mastery.etudesSincePracticed = 0;
  if (etude.archetypeId) {
    mastery.recentArchetypes = [...mastery.recentArchetypes.slice(-2), etude.archetypeId];
  }

  for (const otherId of ALL_SKILL_IDS) {
    if (otherId !== skillId) {
      nextProfile.mastery[otherId].etudesSincePracticed += 1;
    }
  }

  nextProfile.totalEtudesCompleted += 1;
  nextProfile.updatedAt = nowIso;

  if (nextSession.activeSteer) {
    const rem = nextSession.activeSteer.remainingEtudes;
    if (typeof rem === 'number' && rem > 0) {
      const nextRem = rem - 1;
      if (nextRem <= 0) {
        nextSession.activeSteer = null;
        nextSession.physicalState = 'fresh';
      } else {
        nextSession.activeSteer = {
          ...nextSession.activeSteer,
          remainingEtudes: nextRem,
        };
      }
    }
  }

  nextSession.etudesCompleted += 1;
  nextSession.recentSkills = [...nextSession.recentSkills, skillId].slice(-4);
  nextSession.recentKeys = [...nextSession.recentKeys, etude.keySignature].slice(-3);
  const meterStr = `${etude.timeSignature.beats}/${etude.timeSignature.beatValue}`;
  nextSession.recentMeters = [...nextSession.recentMeters, meterStr].slice(-2);
  nextSession.recentLhStrains = [...nextSession.recentLhStrains, etude.lhStrain].slice(-3);
  nextSession.recentRhStrains = [...nextSession.recentRhStrains, etude.rhStrain].slice(-3);

  if (
    nextSession.physicalState === 'warming_up' &&
    nextSession.activeSteer === null &&
    nextSession.etudesCompleted >= 2
  ) {
    nextSession.physicalState = 'fresh';
  }

  return { profile: nextProfile, session: nextSession };
}

/* ============================================================================
 * 3. Adaptive Workout Plan Selector (Strain-Safe & Anti-Repetition)
 * ========================================================================== */

function getLevelMaxPosition(level: number): number {
  const rounded = Math.round(clamp(level, 1, 10));
  if (rounded <= 1) return 1;
  if (rounded <= 3) return 3;
  return Math.min(10, rounded);
}

function getMedianRating(profile: PlayerProfile): number {
  const sorted = ALL_SKILL_IDS.map((id) => profile.mastery[id].rating).sort((a, b) => a - b);
  return (sorted[2] + sorted[3]) / 2;
}

function getSkillLhStrain(skillId: SkillId, level: number): StrainLevel {
  if (skillId === 'double_stops' && level < 3.5) {
    return 2; // Polo Book 1 open-string drone melody
  }
  return SKILL_META[skillId].lhStrain;
}

function getSkillRhStrain(skillId: SkillId): StrainLevel {
  return SKILL_META[skillId].rhStrain;
}

function pickKeySignature(
  level: number,
  recentKeys: string[],
  activeFrictionTags: FrictionTag[],
  preferredKey: string | undefined,
  seed: number,
): string {
  if (preferredKey && VALID_VEX_KEYS.has(preferredKey)) {
    return preferredKey;
  }

  let pool: readonly string[];
  if (activeFrictionTags.includes('reading')) {
    pool = KEYS_BY_ACCIDENTAL_TIER[0];
  } else if (activeFrictionTags.includes('intonation')) {
    pool = RESONANCE_FRIENDLY_KEYS;
  } else if (level < 2.8) {
    pool = KEYS_BY_ACCIDENTAL_TIER[0];
  } else if (level < 4.8) {
    pool = KEYS_BY_ACCIDENTAL_TIER[1];
  } else if (level < 6.8) {
    pool = KEYS_BY_ACCIDENTAL_TIER[2];
  } else {
    pool = KEYS_BY_ACCIDENTAL_TIER[3];
  }

  const nonRecent = pool.filter((k) => !recentKeys.includes(k));
  const candidates = nonRecent.length > 0 ? nonRecent : pool;
  const idx = Math.floor(seededUnit(seed + 17) * candidates.length) % candidates.length;
  return candidates[idx];
}

function pickTimeSignature(
  skillId: SkillId,
  level: number,
  recentMeters: string[],
  activeFrictionTags: FrictionTag[],
  seed: number,
): TimeSignature {
  let options: TimeSignature[];
  if (activeFrictionTags.includes('reading')) {
    options = [
      { beats: 4, beatValue: 4 },
      { beats: 3, beatValue: 4 },
    ];
  } else if (skillId === 'double_stops' || skillId === 'crossed_double_stops') {
    options =
      level >= 4.5
        ? [
            { beats: 3, beatValue: 4 },
            { beats: 4, beatValue: 4 },
            { beats: 6, beatValue: 8 },
          ]
        : [
            { beats: 4, beatValue: 4 },
            { beats: 3, beatValue: 4 },
          ];
  } else if (skillId === 'arpeggios') {
    options = [
      { beats: 4, beatValue: 4 },
      { beats: 6, beatValue: 8 },
      { beats: 3, beatValue: 4 },
    ];
  } else {
    options = [
      { beats: 4, beatValue: 4 },
      { beats: 3, beatValue: 4 },
      { beats: 2, beatValue: 4 },
      ...(level >= 4 ? [{ beats: 6, beatValue: 8 }] : []),
    ];
  }

  const lastMeter = recentMeters[recentMeters.length - 1];
  const varied = options.filter((ts) => `${ts.beats}/${ts.beatValue}` !== lastMeter);
  const pool = varied.length > 0 ? varied : options;
  const idx = Math.floor(seededUnit(seed + 31) * pool.length) % pool.length;
  return pool[idx];
}

function pickArchetype(
  skillId: SkillId,
  effectiveLevel: number,
  recentArchetypes: string[],
  physicalState: PhysicalState,
  preferredArchetypes: string[],
  explicitArchetypeId: string | undefined,
  seed: number,
): ArchetypeCatalogEntry {
  const catalog = SKILL_META[skillId].archetypes;

  if (explicitArchetypeId) {
    const exact = catalog.find((a) => a.id === explicitArchetypeId);
    if (exact) return exact;
  }

  // Filter by level & physical state constraints
  let eligible = catalog.filter((a) => a.minLevel <= Math.max(1, Math.round(effectiveLevel)));
  if (eligible.length === 0) {
    eligible = [catalog[0]];
  }

  if (physicalState === 'warming_up' || physicalState === 'left_hand_recovery') {
    const lowLh = eligible.filter((a) => a.lhStrain <= 3);
    if (lowLh.length > 0) eligible = lowLh;
  }

  if (physicalState === 'bow_arm_recovery') {
    const lowRh = eligible.filter(
      (a) =>
        a.rhStrain <= 3 &&
        a.id !== 'bow_spiccato' &&
        a.id !== 'bow_detache_martele' &&
        a.id !== 'bow_hooked_staccato' &&
        a.id !== 'bow_bariolage' &&
        a.id !== 'arp_kreutzer_12',
    );
    if (lowRh.length > 0) eligible = lowRh;
  }

  // Prefer requested archetypes if eligible
  if (preferredArchetypes.length > 0) {
    const preferredMatch = eligible.find((a) => preferredArchetypes.includes(a.id));
    if (preferredMatch) return preferredMatch;
  }

  // Anti-repetition weighting (0.15x penalty for last 3 archetypes)
  const weighted = eligible.map((a, idx) => {
    const isRecent = recentArchetypes.includes(a.id);
    const levelProximity = 1 / (1 + Math.abs(effectiveLevel - a.minLevel) * 0.2);
    const weight = (isRecent ? 0.15 : 1.0) * levelProximity + seededUnit(seed + 53 + idx) * 0.18;
    return { archetype: a, weight };
  });

  weighted.sort((a, b) => b.weight - a.weight);
  return weighted[0].archetype;
}

function pickBowingPattern(
  effectiveLevel: number,
  physicalState: PhysicalState,
  activeFrictionTags: FrictionTag[],
  seed: number,
): BowingPatternMeta {
  let maxLvl = Math.max(1, Math.round(effectiveLevel));
  if (activeFrictionTags.includes('bowing') || physicalState === 'bow_arm_recovery') {
    maxLvl = Math.min(maxLvl, 2);
  }
  const eligible = KREUTZER_BOWING_PATTERNS.filter((p) => p.minLevel <= maxLvl);
  const pool = eligible.length > 0 ? eligible : [KREUTZER_BOWING_PATTERNS[0]];
  const idx = Math.floor(seededUnit(seed + 71) * pool.length) % pool.length;
  return pool[idx];
}

function computeTempoBpm(
  skillId: SkillId,
  effectiveLevel: number,
  physicalState: PhysicalState,
  activeSteer: SessionSteer | null,
  activeFrictionTags: FrictionTag[],
): number {
  const baseBySkill: Record<SkillId, number> = {
    shifting: 72,
    arpeggios: 84,
    double_stops: 66,
    crossed_double_stops: 62,
    bowing: 88,
    agility: 84,
  };
  const perLevelStep: Record<SkillId, number> = {
    shifting: 5,
    arpeggios: 7,
    double_stops: 4,
    crossed_double_stops: 4,
    bowing: 7,
    agility: 7,
  };

  let bpm = baseBySkill[skillId] + (effectiveLevel - 1) * perLevelStep[skillId];

  if (physicalState === 'warming_up') bpm *= 0.9;
  if (physicalState === 'bow_arm_recovery') bpm *= 0.82;
  if (physicalState === 'gentle_cooldown') bpm *= 0.85;
  if (typeof activeSteer?.tempoScale === 'number' && Number.isFinite(activeSteer.tempoScale)) {
    bpm *= clamp(activeSteer.tempoScale, 0.65, 1.25);
  }
  if (activeFrictionTags.includes('intonation')) {
    bpm *= 0.9;
  }

  return Math.round(clamp(bpm, 52, 160));
}

function resolveFocusCandidateSkills(
  focusMode: WorkoutFocusMode,
  recentSkills: SkillId[],
  physicalState: PhysicalState,
): { skills: SkillId[]; styleOverride?: EtudeStyle; difficultyBias: number } {
  if (focusMode === 'auto_mix') {
    return { skills: [...ALL_SKILL_IDS], difficultyBias: 0 };
  }
  if (focusMode === 'polo_crossed') {
    return { skills: ['crossed_double_stops'], styleOverride: 'polo', difficultyBias: 0 };
  }
  if (focusMode === 'polo_double_stops') {
    return { skills: ['double_stops'], styleOverride: 'polo', difficultyBias: 0 };
  }
  if (focusMode === 'kreutzer_bowing') {
    return { skills: ['bowing'], styleOverride: 'kreutzer', difficultyBias: 0 };
  }
  if (focusMode === 'shifting_arpeggios') {
    const last = recentSkills[recentSkills.length - 1];
    return {
      skills: last === 'shifting' ? ['arpeggios', 'shifting'] : ['shifting', 'arpeggios'],
      styleOverride: 'kreutzer',
      difficultyBias: 0,
    };
  }
  if (focusMode === 'gentle_warmup') {
    return {
      skills: ['bowing', 'arpeggios', 'shifting'],
      difficultyBias: physicalState === 'warming_up' ? 0 : -0.75,
    };
  }
  // Direct SkillId focus
  return { skills: [focusMode], difficultyBias: 0 };
}

type PageFitDensityTier = 'dense16' | 'medium8' | 'spacious';

function estimatePageFitDensity(
  skill: SkillId,
  archetypeId: string,
  timeSignature: TimeSignature,
): {
  tier: PageFitDensityTier;
  eventsPerBar: number;
  baseBarWidth: number;
  baseSystemHeight: number;
} {
  const beats =
    Number.isFinite(timeSignature?.beats) && timeSignature.beats > 0 ? timeSignature.beats : 4;
  const beatValue =
    Number.isFinite(timeSignature?.beatValue) && timeSignature.beatValue > 0
      ? timeSignature.beatValue
      : 4;
  const capacity = clamp((beats * 16) / beatValue, 8, 24);
  const meterScale = capacity / 16; // 1.0 in 4/4, 0.75 in 3/4 or 6/8, 0.5 in 2/4

  let tier: PageFitDensityTier;
  if (skill === 'double_stops' || skill === 'crossed_double_stops') {
    tier = 'spacious';
  } else if (
    archetypeId === 'bow_kreutzer2_perms' ||
    archetypeId === 'bow_bariolage' ||
    archetypeId === 'bow_spiccato' ||
    archetypeId === 'bow_detache' ||
    archetypeId === 'arp_kreutzer_12' ||
    (skill === 'agility' && archetypeId !== 'agil_extensions') ||
    (skill === 'bowing' &&
      archetypeId !== 'bow_detache_martele' &&
      archetypeId !== 'bow_martele' &&
      archetypeId !== 'bow_string_cross_slurs' &&
      archetypeId !== 'bow_hooked_staccato')
  ) {
    tier = 'dense16';
  } else {
    tier = 'medium8';
  }

  if (tier === 'dense16') {
    const eventsPerBar = Math.max(
      8,
      Math.round(capacity * (archetypeId === 'agil_trill_etude' ? 0.75 : 0.95)),
    );
    const baseBarWidth = Math.round(310 * (0.85 + 0.15 * meterScale));
    return { tier, eventsPerBar, baseBarWidth, baseSystemHeight: 236 };
  }

  if (tier === 'spacious') {
    const eventsPerBar = Math.max(2, Math.round(capacity * 0.25));
    const baseBarWidth = Math.round(170 * (0.88 + 0.12 * meterScale));
    return { tier, eventsPerBar, baseBarWidth, baseSystemHeight: 208 };
  }

  const eventsPerBar = Math.max(4, Math.round(capacity * 0.5));
  const baseBarWidth = Math.round(215 * (0.86 + 0.14 * meterScale));
  return { tier, eventsPerBar, baseBarWidth, baseSystemHeight: 202 };
}

function resolvePageFitViewport(viewport?: {
  width: number;
  height: number;
  preset?: ViewportDensityPreset;
  notationScale?: number;
}): {
  preset: Exclude<ViewportDensityPreset, 'auto'>;
  usableWidth: number;
  usableHeight: number;
  scaleFactor: number;
} {
  const rawW =
    viewport && Number.isFinite(viewport.width) && viewport.width > 40 ? viewport.width : 1024;
  const rawH =
    viewport && Number.isFinite(viewport.height) && viewport.height > 40 ? viewport.height : 1366;
  const requestedPreset = viewport?.preset ?? 'auto';

  let preset: Exclude<ViewportDensityPreset, 'auto'>;
  if (requestedPreset !== 'auto') {
    preset = requestedPreset;
  } else if (rawW < 700) {
    preset = 'compact';
  } else if (rawH > rawW * 1.05) {
    preset = 'ipad13-portrait';
  } else if (rawW >= 1220 && rawW / Math.max(rawH, 1) >= 1.52) {
    preset = 'desktop-wide';
  } else {
    preset = 'ipad13-landscape';
  }

  let effW = rawW;
  let effH = rawH;
  if (preset === 'compact') {
    effW = Math.min(rawW, 412);
    effH = Math.min(rawH, 860);
  } else if (preset === 'ipad13-portrait' && rawW > rawH) {
    effW = Math.min(rawW, 1024);
    effH = Math.max(rawH, 1280);
  }

  const usableWidth = Math.max(300, effW - (preset === 'compact' ? 24 : 48));
  const usableHeight = Math.max(360, effH - (preset === 'compact' ? 160 : 184));
  const scaleFactor = clamp(viewport?.notationScale ?? 100, 80, 130) / 100;

  return { preset, usableWidth, usableHeight, scaleFactor };
}

/**
 * Computes a full-page dynamic bar count (snapped to clean 4-bar musical phrases in [12, 32])
 * from note density (skill + archetype + meter) and viewport dimensions / notation scale.
 *
 * Full 13" conservatory sheet targets (never 8-bar snippets on tablet/desktop):
 * - Dense 16th-note runs: 16 bars (Landscape/Desktop), 16–20 bars (13" iPad Portrait), 12 (Compact).
 * - Medium 8th-note studies: 20 bars (Landscape/Desktop), 24 bars (13" iPad Portrait), 12–16 (Compact).
 * - Spacious Polo double stops: 24 bars (Landscape/Desktop), 28–32 bars (13" iPad Portrait), 16 (Compact).
 */
export function computePageFitMeasureCount(
  skill: SkillId,
  archetypeId: string,
  timeSignature: TimeSignature,
  viewport?: {
    width: number;
    height: number;
    preset?: ViewportDensityPreset;
    notationScale?: number;
  },
): number {
  const density = estimatePageFitDensity(skill, archetypeId, timeSignature);
  const { preset, usableWidth, usableHeight, scaleFactor } = resolvePageFitViewport(viewport);

  if (preset === 'compact') {
    const baseCompact =
      density.tier === 'dense16'
        ? 12
        : density.tier === 'spacious'
          ? 16
          : scaleFactor <= 0.96
            ? 16
            : 12;
    return clamp(baseCompact, 12, 16);
  }

  const isLandscape = preset === 'ipad13-landscape' || preset === 'desktop-wide';
  const barWidth = density.baseBarWidth * scaleFactor;
  const clefOverhead = barWidth * 0.32;

  const effectiveWidthBudget = usableWidth / 0.9;
  const rawBps = Math.floor((effectiveWidthBudget - clefOverhead + 32) / barWidth);
  const maxBps =
    density.tier === 'spacious'
      ? isLandscape
        ? 6
        : 4
      : density.tier === 'medium8'
        ? isLandscape
          ? 5
          : 4
        : 3;
  const barsPerSystem = clamp(rawBps, 3, maxBps);

  const targetSystemHeight =
    density.tier === 'dense16'
      ? 206
      : density.tier === 'spacious'
        ? 155
        : 172;
  const maxSysCap =
    density.tier === 'dense16'
      ? isLandscape
        ? 5
        : 6
      : isLandscape
        ? 5
        : 7;

  const rawSys = Math.floor(usableHeight / Math.max(96, targetSystemHeight * scaleFactor));
  const maxSystems = clamp(rawSys, 4, maxSysCap);

  const rawBars = barsPerSystem * maxSystems;
  const snapped = Math.round(rawBars / 4) * 4;

  const minAllowed =
    density.tier === 'dense16'
      ? 12
      : density.tier === 'medium8'
        ? 16
        : 20;
  const maxAllowed =
    density.tier === 'dense16'
      ? 16
      : density.tier === 'medium8'
        ? 20
        : 24;

  return clamp(snapped, minAllowed, maxAllowed);
}

export function selectNextWorkoutPlan(
  profile: PlayerProfile,
  session: SessionState,
  request?: Partial<GenerationRequest>,
): WorkoutPlan {
  const seed =
    typeof request?.seed === 'number' && Number.isFinite(request.seed)
      ? Math.floor(request.seed)
      : Math.floor(Date.now() % 2_147_483_647) + session.etudesCompleted * 97 + 1;

  const activeSteer =
    request?.activeSteer !== undefined ? request.activeSteer : session.activeSteer;
  const physicalState: PhysicalState = activeSteer?.physicalState ?? session.physicalState;
  const focusMode: WorkoutFocusMode = request?.focusMode ?? session.focusMode;

  const lastLhStrain = session.recentLhStrains[session.recentLhStrains.length - 1] ?? 0;
  const sumLast2Lh = session.recentLhStrains.slice(-2).reduce((acc, v) => acc + v, 0);
  const sumLast2Rh = session.recentRhStrains.slice(-2).reduce((acc, v) => acc + v, 0);
  const lastSkill = session.recentSkills[session.recentSkills.length - 1];

  let selectedSkill: SkillId;
  let focusStyleOverride: EtudeStyle | undefined;
  let focusDifficultyBias = 0;

  if (request?.skillId) {
    selectedSkill = request.skillId;
  } else {
    const focusResolved = resolveFocusCandidateSkills(focusMode, session.recentSkills, physicalState);
    focusStyleOverride = focusResolved.styleOverride;
    focusDifficultyBias = focusResolved.difficultyBias;

    let candidates = [...focusResolved.skills];

    // Hard left_hand_recovery / bow_arm_recovery override even if focus mode was heavy LH
    if (physicalState === 'left_hand_recovery') {
      const safeRecovery: SkillId[] = ['bowing', 'arpeggios', 'shifting'];
      const intersected = candidates.filter((s) => safeRecovery.includes(s));
      candidates = intersected.length > 0 ? intersected : ['bowing', 'arpeggios'];
    }

    // Remove explicitly avoided skills from activeSteer
    if (activeSteer && activeSteer.avoidSkills.length > 0) {
      const filtered = candidates.filter((s) => !activeSteer.avoidSkills.includes(s));
      if (filtered.length > 0) candidates = filtered;
    }

    // Auto Mix hard strain guardrails
    if (focusMode === 'auto_mix') {
      // 1. Warm-up guardrail: LH strain <= 3
      if (physicalState === 'warming_up') {
        const warmupSafe = candidates.filter(
          (s) => getSkillLhStrain(s, profile.mastery[s].rating) <= 3,
        );
        if (warmupSafe.length > 0) candidates = warmupSafe;
      }

      // 2. No back-to-back lhStrain >= 4 in Auto Mix
      if (lastLhStrain >= 4) {
        const noBackToBack = candidates.filter(
          (s) => getSkillLhStrain(s, profile.mastery[s].rating) < 4,
        );
        if (noBackToBack.length > 0) candidates = noBackToBack;
      }

      // 3. Rolling 3-etude LH strain cap <= 10
      const underLhCap = candidates.filter(
        (s) => sumLast2Lh + getSkillLhStrain(s, profile.mastery[s].rating) <= 10,
      );
      if (underLhCap.length > 0) {
        candidates = underLhCap;
      } else {
        // Fallback to lowest LH strain candidates
        const minLh = Math.min(
          ...candidates.map((s) => getSkillLhStrain(s, profile.mastery[s].rating)),
        );
        candidates = candidates.filter(
          (s) => getSkillLhStrain(s, profile.mastery[s].rating) === minLh,
        );
      }

      // 4. Rolling 3-etude RH strain cap <= 10
      const underRhCap = candidates.filter((s) => sumLast2Rh + getSkillRhStrain(s) <= 10);
      if (underRhCap.length > 0) {
        candidates = underRhCap;
      }

      // 5. Avoid immediate skill repeat when multiple safe options exist
      if (lastSkill && candidates.length > 1) {
        const nonRepeat = candidates.filter((s) => s !== lastSkill);
        if (nonRepeat.length > 0) candidates = nonRepeat;
      }
    }

    // Multi-factor scoring across remaining candidates
    const medianRating = getMedianRating(profile);
    const nowMs = Date.now();

    const scored = candidates.map((skillId, idx) => {
      const m = profile.mastery[skillId];
      const daysSince =
        m.lastPracticedAt !== null
          ? Math.max(0, (nowMs - Date.parse(m.lastPracticedAt)) / 86_400_000)
          : 5;
      const spacedUrgency =
        Math.min(1, m.etudesSincePracticed / 6) * 0.6 + Math.min(1, daysSince / 5) * 0.4;
      const curriculumWeight = SKILL_META[skillId].defaultWeight / 0.2; // normalized ~0.6..1.0
      const lagPull = clamp((medianRating - m.rating) / 3.0, 0, 1);
      const calibrationNeed = Math.exp(-m.attempts / 4);
      const steerBonus = activeSteer?.preferSkills.includes(skillId) ? 0.55 : 0;
      const lh = getSkillLhStrain(skillId, m.rating);
      const rh = getSkillRhStrain(skillId);
      const strainPenalty =
        sumLast2Lh + lh > 10 || sumLast2Rh + rh > 10 ? 0.5 : 0;

      const jitter = seededUnit(seed + idx * 13) * 0.08;
      const score =
        0.4 * spacedUrgency +
        0.25 * curriculumWeight +
        0.2 * lagPull +
        0.15 * calibrationNeed +
        steerBonus -
        strainPenalty +
        jitter;

      return { skillId, score };
    });

    scored.sort((a, b) => b.score - a.score);
    selectedSkill = scored[0].skillId;
  }

  // Compute effective target level
  const mastery = profile.mastery[selectedSkill];
  const stateOffset =
    physicalState === 'warming_up'
      ? -0.75
      : physicalState === 'gentle_cooldown'
        ? -1.0
        : physicalState === 'left_hand_recovery'
          ? -0.5
          : 0;
  const sessionOffset = session.sessionLevelOffset[selectedSkill] ?? 0;
  const steerDelta = activeSteer?.difficultyDelta ?? 0;

  const targetLevel =
    typeof request?.difficultyOverride === 'number' && Number.isFinite(request.difficultyOverride)
      ? clamp(round2(request.difficultyOverride), 1.0, 10.0)
      : clamp(
          round2(mastery.rating + stateOffset + sessionOffset + steerDelta + focusDifficultyBias),
          1.0,
          10.0,
        );

  // Active friction tags (EMA >= 0.40)
  const activeFrictionTags = ALL_FRICTION_TAGS.filter(
    (tag) => (mastery.frictionTallies[tag] ?? 0) >= 0.4,
  );

  // Archetype & bowing selection
  const archetype = pickArchetype(
    selectedSkill,
    targetLevel,
    mastery.recentArchetypes,
    physicalState,
    activeSteer?.preferredArchetypes ?? [],
    request?.archetypeId,
    seed,
  );

  const bowingPattern =
    selectedSkill === 'bowing' || archetype.id === 'bow_kreutzer2_perms'
      ? pickBowingPattern(targetLevel, physicalState, activeFrictionTags, seed)
      : undefined;

  // Position & span caps
  let maxPosition = getLevelMaxPosition(targetLevel);
  if (physicalState === 'warming_up' || physicalState === 'left_hand_recovery' || physicalState === 'gentle_cooldown') {
    maxPosition = Math.min(maxPosition, 3);
  }
  if (typeof activeSteer?.maxPosition === 'number' && Number.isFinite(activeSteer.maxPosition)) {
    maxPosition = Math.min(maxPosition, clamp(Math.round(activeSteer.maxPosition), 1, 10));
  }
  if (activeFrictionTags.includes('hand_tension')) {
    maxPosition = Math.min(maxPosition, 3);
  }

  let spanScale = 1.0;
  if (physicalState === 'left_hand_recovery' || activeFrictionTags.includes('hand_tension')) {
    spanScale = Math.min(spanScale, 0.85);
  }
  if (typeof activeSteer?.spanScale === 'number' && Number.isFinite(activeSteer.spanScale)) {
    spanScale = Math.min(spanScale, clamp(activeSteer.spanScale, 0.75, 1.05));
  }

  // Key, meter, tempo, barCount, style
  const keySignature = pickKeySignature(
    targetLevel,
    session.recentKeys,
    activeFrictionTags,
    request?.keySignature ?? activeSteer?.preferredKey,
    seed,
  );
  const timeSignature = pickTimeSignature(
    selectedSkill,
    targetLevel,
    session.recentMeters,
    activeFrictionTags,
    seed,
  );
  const tempoBpm = computeTempoBpm(
    selectedSkill,
    targetLevel,
    physicalState,
    activeSteer,
    activeFrictionTags,
  );

  const prefBarCount = profile.preferences.preferredBarCount;
  const forcedBarCount =
    request?.barCount ??
    request?.measureCount ??
    (typeof prefBarCount === 'number' ? prefBarCount : undefined);
  const effectiveViewport = request?.viewport
    ? {
        width: request.viewport.width,
        height: request.viewport.height,
        preset: request.viewport.preset ?? profile.preferences.densityPreset,
        notationScale: request.viewport.notationScale ?? profile.preferences.notationScale,
      }
    : {
        width: 1024,
        height: 1366,
        preset: profile.preferences.densityPreset,
        notationScale: profile.preferences.notationScale,
      };

  const barCount: number =
    typeof forcedBarCount === 'number' && Number.isFinite(forcedBarCount)
      ? clamp(Math.round(forcedBarCount), 4, 32)
      : physicalState === 'gentle_cooldown'
        ? 16
        : computePageFitMeasureCount(
            selectedSkill,
            archetype.id,
            timeSignature,
            effectiveViewport,
          );

  const effectiveFocusStyle =
    focusStyleOverride &&
    (physicalState === 'left_hand_recovery' ||
      (archetype.style && archetype.style !== focusStyleOverride && SKILL_META[selectedSkill].defaultStyle !== focusStyleOverride))
      ? undefined
      : focusStyleOverride;

  const style: EtudeStyle =
    request?.style ??
    activeSteer?.preferredStyle ??
    effectiveFocusStyle ??
    archetype.style ??
    SKILL_META[selectedSkill].defaultStyle;

  // Compute concrete LH/RH strain for this plan
  let lhStrain: StrainLevel = archetype.lhStrain;
  let rhStrain: StrainLevel = bowingPattern ? bowingPattern.rhStrain : archetype.rhStrain;
  if (physicalState === 'left_hand_recovery' && lhStrain > 3) {
    lhStrain = 2;
  }
  if (physicalState === 'bow_arm_recovery' && rhStrain > 2) {
    rhStrain = 2;
  }

  // Assemble pedagogical directives
  const pedagogicalDirectives: string[] = [archetype.directive];
  if (bowingPattern) {
    pedagogicalDirectives.push(bowingPattern.directive);
  }
  if (activeFrictionTags.includes('intonation')) {
    pedagogicalDirectives.push('Include open-string resonance check points and calm tempo');
  }
  if (activeFrictionTags.includes('shifting')) {
    pedagogicalDirectives.push('Favor same-finger and old-finger glides landing on P4/P5/P8 anchors');
  }
  if (activeFrictionTags.includes('cross_finger')) {
    pedagogicalDirectives.push('Keep crossed-finger 6ths/3rds lyrical in 2-bar phrases with silent finger prep');
  }
  if (activeFrictionTags.includes('hand_tension') || physicalState === 'left_hand_recovery') {
    pedagogicalDirectives.push('Keep left-hand frame relaxed in positions I–III with zero wide stretches');
  }
  if (activeSteer?.techniqueHints && activeSteer.techniqueHints.length > 0) {
    pedagogicalDirectives.push(`Steer hints: ${activeSteer.techniqueHints.join(', ')}`);
  }

  const userSteerNote = request?.freeformPrompt?.trim() || activeSteer?.freeformNote?.trim() || undefined;

  return {
    skillId: selectedSkill,
    archetypeId: archetype.id,
    ...(bowingPattern ? { bowingPatternId: bowingPattern.id } : {}),
    style,
    targetLevel,
    barCount,
    keySignature,
    timeSignature,
    tempoBpm,
    physicalState,
    lhStrain,
    rhStrain,
    maxPosition,
    spanScale,
    pedagogicalDirectives,
    recentFrictionTags: activeFrictionTags,
    ...(userSteerNote ? { userSteerNote } : {}),
    seed,
  };
}

/* ============================================================================
 * 4. Longitudinal LLM Memory Distiller (~250–350 tokens)
 * ========================================================================== */

export function buildPlayerMemoryBrief(
  profile: PlayerProfile,
  session?: SessionState,
): string {
  const masterySummary = ALL_SKILL_IDS.map(
    (id) => `${SKILL_META[id].shortLabel} ${profile.mastery[id].rating.toFixed(1)} (${profile.mastery[id].attempts})`,
  ).join(', ');

  // Aggregate friction tags across all skills
  const frictionScores: Array<{ tag: FrictionTag; score: number; topSkill: SkillId }> = [];
  for (const tag of ALL_FRICTION_TAGS) {
    let maxScore = 0;
    let topSkill: SkillId = 'shifting';
    for (const skillId of ALL_SKILL_IDS) {
      const val = profile.mastery[skillId].frictionTallies[tag] ?? 0;
      if (val > maxScore) {
        maxScore = val;
        topSkill = skillId;
      }
    }
    if (maxScore >= 0.2) {
      frictionScores.push({ tag, score: maxScore, topSkill });
    }
  }
  frictionScores.sort((a, b) => b.score - a.score);

  const frictionSummary =
    frictionScores.length > 0
      ? frictionScores
          .slice(0, 4)
          .map((f) => `${f.tag} on ${SKILL_META[f.topSkill].shortLabel} (${f.score >= 0.5 ? 'high' : 'moderate'})`)
          .join('; ')
      : 'none flagged yet';

  // Recent 5 etudes
  const recent5 = profile.history.slice(-5);
  const recentSummary =
    recent5.length > 0
      ? recent5
          .map((e) => {
            const tags = e.frictionTags.length > 0 ? ` [${e.frictionTags.join(',')}]` : '';
            return `${SKILL_META[e.skillId].shortLabel} L${e.difficulty.toFixed(1)} (${e.keySignature}): ${e.rating}${tags}`;
          })
          .join(' -> ')
      : 'no completed etudes yet';

  // Longitudinal voice/text steer log distillation
  const recentSteers = profile.steerLog.slice(-6);
  const steerLines =
    recentSteers.length > 0
      ? recentSteers
          .map((s) => `"${s.transcript.slice(0, 70)}" -> ${s.summary} (${s.physicalState})`)
          .join(' | ')
      : 'no recent spoken/typed steers';

  const lhRecoveryCount = profile.steerLog.filter((s) => s.physicalState === 'left_hand_recovery').length;
  const fatiguePattern =
    lhRecoveryCount >= 2
      ? ` Recurring pattern: player reported left-hand fatigue ${lhRecoveryCount} times; keep double-stop sets concise and alternate with Kreutzer bowing.`
      : '';

  // Session snapshot
  let sessionLine = 'Session: fresh start.';
  if (session) {
    const recentLhSum = session.recentLhStrains.slice(-2).reduce((a, b) => a + b, 0);
    const recentRhSum = session.recentRhStrains.slice(-2).reduce((a, b) => a + b, 0);
    const steerLabel = session.activeSteer?.summaryLabel
      ? `, active steer="${session.activeSteer.summaryLabel}"`
      : '';
    const steerNote = session.activeSteer?.freeformNote
      ? `, note="${session.activeSteer.freeformNote.slice(0, 80)}"`
      : '';
    sessionLine = `Session: ${session.etudesCompleted} completed today, state=${session.physicalState}, focus=${session.focusMode}, rolling2Strain=(LH ${recentLhSum}, RH ${recentRhSum})${steerLabel}${steerNote}.`;
  }

  const comfortLabel = COMFORT_LEVEL_META[profile.preferences.comfortLevel ?? 'returning_flow'].label;

  return [
    `PLAYER MEMORY BRIEF (Returning Violinist — ${profile.totalSessions} sessions, ${profile.totalEtudesCompleted} studies, comfort=${comfortLabel}):`,
    `- Technical Focus Balance: ${masterySummary}`,
    `- Active Hand/Reading Sensitivities: ${frictionSummary}`,
    `- Recent Studies: ${recentSummary}`,
    `- Recent Steer Log: ${steerLines}${fatiguePattern}`,
    `- ${sessionLine}`,
    `- Style Mandate: Melodic, harmonically driven Kreutzer (42 Etudes) & Enrico Polo (Op. 30 Double Stops) conditioning miniature with chord changes every 1–2 bars, expressive phrasing, and a clear V(7)->I/i cadence. NEVER mechanical Sevcik permutation drills.`,
  ].join('\n');
}
