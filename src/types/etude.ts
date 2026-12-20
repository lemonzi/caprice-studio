/**
 * Canonical shared TypeScript contract for Caprice Studio (Generative Violin Etudes).
 *
 * Reconciled from:
 *   - docs/pedagogy-spec.md (Kreutzer + Enrico Polo taxonomy, biomechanics, adaptive math)
 *   - docs/musician-spec.md (melodic anti-Sevcik rules, engraving standards, audit rubric)
 *   - docs/architecture-spec.md (hybrid 3-layer IR -> validator -> VexFlow pipeline, voice steer, LLM)
 *   - docs/ux-spec.md (13" iPad stand ergonomics, themes, presets, zero audio output)
 *
 * READ-ONLY in Wave 2 unless explicitly coordinated through @tpm / @coordinator.
 */

/* ============================================================================
 * 1. Core Musical, Violin & Pedagogical Domain Types
 * ========================================================================== */

export type SkillId =
  | 'shifting'
  | 'arpeggios'
  | 'double_stops'
  | 'crossed_double_stops'
  | 'bowing'
  | 'agility';

export const ALL_SKILL_IDS: readonly SkillId[] = [
  'shifting',
  'arpeggios',
  'double_stops',
  'crossed_double_stops',
  'bowing',
  'agility',
] as const;

export type ViolinString = 'G' | 'D' | 'A' | 'E';

/** Numeric string index for fast adjacent-string math: 0=G(IV), 1=D(III), 2=A(II), 3=E(I). */
export type StringIndex = 0 | 1 | 2 | 3;

export type FingerNumber = 0 | 1 | 2 | 3 | 4;

/** Base VexFlow duration token; dotted rhythms use `dotted: true`. */
export type BaseDuration = 'w' | 'h' | 'q' | '8' | '16';

export type BowDirection = 'down' | 'up';

export type ArticulationType =
  | 'staccato'
  | 'spiccato'
  | 'martele'
  | 'tenuto'
  | 'accent'
  | 'fermata'
  | 'harmonic';

export type DynamicMark = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'sfz';

export type ShiftType =
  | 'same_finger'
  | 'old_finger'
  | 'new_finger'
  | 'open_bridge'
  | 'extension'
  | 'leap';

export type CrossingType =
  | 'interlock_3rds'
  | 'shared_finger_swap'
  | 'anchor_crossing';

export type EtudeStyle =
  | 'kreutzer'
  | 'polo'
  | 'kreutzer_polo'
  | 'custom';

export type PhysicalLoad = 'low' | 'medium' | 'high';

export type StrainLevel = 1 | 2 | 3 | 4 | 5;

export type FeedbackRating = 'too_easy' | 'just_right' | 'stretch' | 'too_hard';

export type FrictionTag =
  | 'intonation'
  | 'shifting'
  | 'cross_finger'
  | 'bowing'
  | 'hand_tension'
  | 'reading';

export const ALL_FRICTION_TAGS: readonly FrictionTag[] = [
  'intonation',
  'shifting',
  'cross_finger',
  'bowing',
  'hand_tension',
  'reading',
] as const;

export type StandTheme = 'sheet' | 'stage' | 'crisp';

export type ViewportDensityPreset =
  | 'auto'
  | 'ipad13-portrait'
  | 'ipad13-landscape'
  | 'desktop-wide'
  | 'compact';

export type NotationScale = 92 | 100 | 112;

export type PhysicalState =
  | 'fresh'
  | 'warming_up'
  | 'left_hand_recovery'
  | 'bow_arm_recovery'
  | 'gentle_cooldown';

export type WorkoutFocusMode =
  | 'auto_mix'
  | 'polo_crossed'
  | 'polo_double_stops'
  | 'kreutzer_bowing'
  | 'shifting_arpeggios'
  | 'gentle_warmup'
  | SkillId;

export type OnboardingPreset = 'getting_back' | 'solid_returning' | 'strong_returning';

export type ComfortLevel =
  | 'gentle_warmup'
  | 'returning_flow'
  | 'athletic_conditioning'
  | 'virtuoso_stretch';

/* ============================================================================
 * 2. Canonical Violin Etude IR (Layout-Independent)
 * ========================================================================== */

/** A single pitched note inside a VoiceEvent (1 for single note, 2 for double stop). */
export interface PitchSpec {
  /** VexFlow key format: lowercase letter + optional '#'/'b'/'n' + '/' + octave, e.g. 'f#/4', 'bb/5', 'g/3'. */
  vexKey: string;
  /** Canonical MIDI pitch number (G3 = 55 .. E7 = 100). Derived & verified by validator. */
  midi: number;
  /** Assigned violin string ('G' | 'D' | 'A' | 'E'). */
  string: ViolinString;
  /** Left-hand finger (0 = open string). */
  finger: FingerNumber;
  /** Optional finger extension indicator ('high' = +4, 'low' = -1). */
  extension?: 'high' | 'low';
  /** True when participating in a Polo crossed-finger double-stop transition. */
  crossed?: boolean;
  /** Optional departing finger for shift display, e.g. '1–3'. */
  shiftFromFinger?: FingerNumber;
  /** True when the fingering was explicitly printed in the original score/edition or explicitly chosen by the composer. */
  explicitFingering?: boolean;
  /** True when this pitch ties across to the matching pitch in the immediately following event (e.g. Polo held anchor / suspension). */
  tieToNext?: boolean;
}

export interface ShiftMarker {
  /** Target violin position (0.5 for half pos, or 1..10). */
  toPosition: number;
  type: ShiftType;
  guideVexKey?: string;
}

/** One rhythmic slot in a measure: rest, single note, double-stop dyad, or final resonant tonic triple-stop. */
export interface VoiceEvent {
  /** 0-based index within the measure. */
  index: number;
  isRest?: boolean;
  /** Sorted lowest-to-highest MIDI pitch. Empty iff isRest === true. Length 1–2 (3 allowed only on final tonic cadence). */
  pitches: PitchSpec[];
  duration: BaseDuration;
  dotted?: boolean;
  bowing?: BowDirection;
  articulation?: ArticulationType;
  /** Left-hand position (0.5, 1..10). Rendered above staff on position change. */
  position?: number;
  shift?: ShiftMarker;
  /** Explicit Polo crossed-finger mechanic tag when this event is part of a crossing. */
  crossingType?: CrossingType;
  /** Indicates which voice is held as an oblique anchor finger across a crossing. */
  isAnchorHeld?: 'low' | 'high';
  dynamic?: DynamicMark;
  /** Explicit string directive rendered above staff, e.g. 'sul G', 'IV', 'II'. */
  stringDirective?: string;
  /** Force a beam break before this event (for Kreutzer bowing groupings). */
  breakBeam?: boolean;
  /** Optional brief expression text below staff, e.g. 'cantabile', 'cresc.', 'dim.'. */
  expressionText?: string;
}

export interface SlurSpan {
  startMeasure: number; // 0-based
  startEvent: number;   // 0-based within startMeasure
  endMeasure: number;   // 0-based
  endEvent: number;     // 0-based within endMeasure
  invert?: boolean;
}

export interface HairpinSpan {
  type: 'cresc' | 'decresc';
  startMeasure: number;
  startEvent: number;
  endMeasure: number;
  endEvent: number;
}

export interface Measure {
  index: number; // 0-based
  events: VoiceEvent[];
  /** Optional Roman numeral harmonic label (e.g. 'I', 'V6/5', 'vi', 'ii°6', 'V7'). */
  harmony?: string;
}

export interface TimeSignature {
  beats: number;     // 2, 3, 4, 6
  beatValue: number; // 4, 8
}

export interface EtudeBlueprint {
  form?: string;
  chordProgression?: string[];
  motif?: string;
  climaxBar?: number;
  shiftPlan?: string;
}

export interface Etude {
  id: string;
  title: string;
  subtitle?: string;
  style: EtudeStyle;
  skillId: SkillId;
  secondarySkills?: SkillId[];
  /** Pedagogical archetype ID (e.g. 'cds_sixths_swap', 'bow_kreutzer2_perms'). */
  archetypeId?: string;
  /** Kreutzer #2 bowing pattern ID when applicable (e.g. 'k2_slur_3_1'). */
  bowingPatternId?: string;
  /** Continuous difficulty 1.0..10.0. */
  difficulty: number;
  /** VexFlow key signature string: 'C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab', 'Am', 'Em', 'Bm', 'F#m', 'Dm', 'Gm', 'Cm', 'Fm'. */
  keySignature: string;
  timeSignature: TimeSignature;
  /** Written editorial tempo marking (visual reference only; zero audio output). */
  tempoBpm: number;
  /** Expressive Italian character marking, e.g. 'Allegro moderato', 'Andante cantabile'. */
  tempoMarking: string;
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  physicalLoad: PhysicalLoad;
  /** Left-hand ergonomic strain (1..5) for automatic load balancing & recovery guardrails. */
  lhStrain: StrainLevel;
  /** Right-hand (bow-arm) ergonomic strain (1..5). */
  rhStrain: StrainLevel;
  /** Concise 1-line musical/technical focus cue displayed cleanly on the stand. */
  coachingNote: string;
  practiceFocus: string[];
  /** Optional plan-first musical architecture emitted by the AI composer before realizing bars. */
  blueprint?: EtudeBlueprint;
  source: 'algorithmic' | 'llm' | 'reference';
  seed?: number;
  llmMeta?: {
    provider: LlmProviderId;
    model: string;
    repairedCount: number;
    destructiveRepairCount?: number;
    qualityScore?: number;
    format?: 'compact_dsl' | 'legacy_json';
  };
  createdAt: string;
}

/* ============================================================================
 * 3. Biomechanical, Plan-Compliance & Musicality Validation Types
 * ========================================================================== */

export type ViolationCode =
  | 'ERR_INVALID_KEY_SIGNATURE'
  | 'ERR_EMPTY_ETUDE'
  | 'ERR_MEASURE_TICKS'
  | 'ERR_OUT_OF_RANGE'
  | 'ERR_OPEN_FINGER_MISMATCH'
  | 'ERR_NON_ADJACENT_DS'
  | 'ERR_SAME_STRING_DS'
  | 'ERR_INVERTED_DS'
  | 'ERR_DS_INTERVAL_LEVEL'
  | 'ERR_DUPLICATE_FINGER'
  | 'ERR_IMPOSSIBLE_FINGER_ORDER'
  | 'ERR_SPAN_EXCEEDED'
  | 'ERR_DOUBLE_SWAP'
  | 'ERR_SWAP_TOO_FAR'
  | 'ERR_SWAP_TOO_FAST'
  | 'ERR_SHIFT_TOO_FAR'
  | 'ERR_SHIFT_TOO_FAST'
  | 'ERR_NON_ADJACENT_SLUR'
  | 'ERR_SLUR_BUDGET'
  | 'ERR_SLUR_OUT_OF_BOUNDS'
  | 'ERR_FORBIDDEN_DOUBLE_STOP'
  | 'ERR_PLAN_BAR_COUNT'
  | 'WARN_HIGH_POS_CROWDING'
  | 'WARN_OPEN_CONTACT_MISMATCH'
  | 'WARN_SHIFT_DENSITY'
  | 'WARN_CADENCE_REPAIRED'
  | 'WARN_COMPOSER_NAME_STRIPPED';

export interface ValidationConstraints {
  expectedBarCount?: number;
  expectedKeySignature?: string;
  expectedTimeSignature?: TimeSignature;
  /** Explicit hard left-hand position cap from WorkoutPlan / active recovery steer. */
  maxPosition?: number;
  /** Temporary hand-span scale multiplier (e.g. 0.85 during left_hand_recovery). */
  spanScale?: number;
  /** When true (e.g. left_hand_recovery), simultaneous double stops are forbidden. */
  forbidDoubleStops?: boolean;
  skillId?: SkillId;
  archetypeId?: string;
  physicalState?: PhysicalState;
  /** Strip/flag historical composer names in Studio etude titles/subtitles. */
  forbidHistoricalComposerNames?: boolean;
}

export interface MusicalQualityReport {
  score: number;
  passed: boolean;
  hardFailures: string[];
  critiques: string[];
  metrics: {
    barCountMatch: boolean;
    distinctHarmonies: number;
    cadenceResolvesToTonic: boolean;
    crossedDoubleStopCount: number;
    doubleStopCount: number;
    shiftCount: number;
    uniqueBarPatterns: number;
    bowParityViolations: number;
    hasForbiddenComposerName: boolean;
  };
}

export interface ValidationIssue {
  severity: 'error' | 'repaired' | 'warning';
  code: ViolationCode | string;
  measureIndex?: number;
  eventIndex?: number;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  repaired: boolean;
  etude: Etude;
  issues: ValidationIssue[];
  destructiveRepairCount?: number;
  quality?: MusicalQualityReport;
}

/* ============================================================================
 * 4. Between-Etude Voice / Text Steer & Physical State Types
 * ========================================================================== */

export interface SessionSteer {
  physicalState: PhysicalState;
  /** Skills temporarily suppressed (e.g. ['double_stops', 'crossed_double_stops'] during left_hand_recovery). */
  avoidSkills: SkillId[];
  /** Skills temporarily boosted (e.g. ['bowing', 'arpeggios'] during left_hand_recovery). */
  preferSkills: SkillId[];
  /** Specific archetype hints (e.g. ['cds_sixths_swap', 'bow_bariolage']). */
  preferredArchetypes: string[];
  /** Temporary left-hand position ceiling (e.g. 3 during left_hand_recovery). */
  maxPosition?: number;
  /** Temporary hand-span scale multiplier (e.g. 0.85 during left_hand_recovery). */
  spanScale?: number;
  /** Temporary tempo multiplier (e.g. 0.82 during bow_arm_recovery). */
  tempoScale?: number;
  /** Temporary relative difficulty shift (e.g. -1.0 for gentle recovery, +0.6 for push). */
  difficultyDelta: number;
  preferredStyle?: EtudeStyle;
  preferredKey?: string;
  /** e.g. '3rds', '6ths', 'octaves', 'martele', 'spiccato', 'bariolage', 'cantabile', 'playful' */
  techniqueHints: string[];
  /** Raw user steer note carried forward into LLM prompts & UI confirmation. */
  freeformNote?: string;
  /** Auto-clears after N generated etudes (undefined or -1 = until cleared). */
  remainingEtudes?: number;
  /** Concise stand-visible badge label, e.g. 'LH Recovery · Bow-Focused'. */
  summaryLabel?: string;
  updatedAt: string;
}

/**
 * Input captured between etudes for Semantic Steer:
 * - 'audio': Native MediaRecorder audio clip (audio/mp4 on iPadOS Safari, audio/webm on Chrome)
 *   sent directly as inlineData to Gemini for accurate musical vocabulary recognition.
 * - 'text': Spoken transcript from Web Speech API (OpenAI/Anthropic/fallback) or typed text.
 */
export type SteerInput =
  | { kind: 'audio'; audioBase64: string; mimeType: string }
  | { kind: 'text'; transcript: string };

export interface SteerLogEntry {
  id: string;
  transcript: string;
  summary: string;
  physicalState: PhysicalState;
  inferredRating?: FeedbackRating;
  inferredFrictionTags: FrictionTag[];
  source: 'voice_audio' | 'voice_speech_api' | 'text';
  timestamp: string;
}

export type SteerUiCommand =
  | 'next_etude'
  | 'previous_etude'
  | 'bookmark_current'
  | 'clear_steer'
  | 'show_fingerings'
  | 'hide_fingerings'
  | 'show_bowings'
  | 'hide_bowings'
  | 'show_hints'
  | 'hide_hints';

export interface SteerContext {
  currentEtude: Etude | null;
  activeSteer: SessionSteer | null;
  profile: PlayerProfile;
}

/** Optional skill-level adjustment returned by the LLM semantic steer model. */
export interface SteerProfileAdjustment {
  skillId: SkillId;
  ratingDelta: number; // clamped to [-1.0, +1.0]
  reason?: string;
}

/**
 * Result of LLM Semantic Steer (no fixed regex/keyword offline parser, no clunky copy/paste).
 * - 'applied': LLM returned structured semantic steer (and optionally a freshly composed etude).
 * - 'needs_llm': No LLM API key is configured yet; UI smoothly opens the 1-field Connect AI sheet.
 * - 'error': LLM call failed or timed out; UI displays a calm retryable error notice.
 */
export interface SteerResult {
  status: 'applied' | 'needs_llm' | 'error';
  /** Heard transcript (returned by Gemini native audio transcription or passed from text/STT). */
  transcript: string;
  /** Short, warm musical coaching reply / confirmation shown on the stand. */
  coachingReply: string;
  /** Updated active session constraints (null when reset back to fresh Auto Mix or when status !== 'applied'). */
  sessionSteer: SessionSteer | null;
  /** Optional implicit rating for the etude just played. */
  inferredRating?: FeedbackRating;
  inferredFrictionTags: FrictionTag[];
  /** Optional targeted profile rating adjustments from conversational steer. */
  profileAdjustments?: SteerProfileAdjustment[];
  /** Specific one-shot generation overrides inferred by the LLM. */
  nextRequestOverrides?: Partial<GenerationRequest>;
  /** Direct UI command(s) if requested. */
  commands: SteerUiCommand[];
  /** Whether the app should immediately generate & advance to the next etude. */
  shouldAdvance: boolean;
  /** Optional complete Etude returned directly in a single LLM round-trip. */
  generatedEtude?: Etude;
  /** Optional holistically rewritten Short-Term Session Focus bullets from Gemini. */
  updatedShortTermNotes?: string;
  /** Optional holistically rewritten Long-Term Playing Style bullets from Gemini. */
  updatedLongTermNotes?: string;
  errorMessage?: string;
}

/* ============================================================================
 * 5. Adaptive Player Model, Session State & Persistence Types
 * ========================================================================== */

export interface SkillMastery {
  skillId: SkillId;
  /** Continuous level 1.0..10.0 on the Kreutzer/Polo workout ladder. */
  rating: number;
  /** Calibration uncertainty sigma in [0.35, 1.60]. */
  uncertainty: number;
  attempts: number;
  streak: number;
  etudesSincePracticed: number;
  lastPracticedAt: string | null;
  recentRatings: FeedbackRating[];
  /** Exponentially decaying friction tallies in [0, 1+]. */
  frictionTallies: Record<FrictionTag, number>;
  /** Last 3 ArchetypeIds practiced for anti-repetition. */
  recentArchetypes: string[];
}

export interface FeedbackEntry {
  id: string;
  etudeId: string;
  etudeTitle: string;
  skillId: SkillId;
  archetypeId?: string;
  difficulty: number;
  keySignature: string;
  rating: FeedbackRating;
  frictionTags: FrictionTag[];
  source: Etude['source'];
  physicalLoad: PhysicalLoad;
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  timestamp: string;
}

export interface BookmarkedEtude {
  etude: Etude;
  savedAt: string;
  note?: string;
}

export type RepertoireSourceMode = 'studio' | 'classics';

export interface PlayerPreferences {
  showFingerings: boolean;
  showBowings: boolean;
  showHints: boolean;
  showCue: boolean;
  standTheme: StandTheme;
  densityPreset: ViewportDensityPreset;
  notationScale: NotationScale;
  comfortLevel: ComfortLevel;
  repertoireSource: RepertoireSourceMode;
  selectedClassicComposers?: string[];
  classicsFavoritesOnly?: boolean;
  mirrorDock: boolean;
  preferredBarCount: 'auto' | 8 | 12 | 16;
}

export interface SessionState {
  sessionId: string;
  startedAt: string;
  etudesCompleted: number;
  physicalState: PhysicalState;
  activeSteer: SessionSteer | null;
  focusMode: WorkoutFocusMode;
  recentSkills: SkillId[];
  recentKeys: string[];
  recentMeters: string[];
  recentLhStrains: StrainLevel[];
  recentRhStrains: StrainLevel[];
  sessionLevelOffset: Partial<Record<SkillId, number>>;
}

export interface PlayerProfile {
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  mastery: Record<SkillId, SkillMastery>;
  /** Bounded rolling history (max 200 entries). */
  history: FeedbackEntry[];
  /** Bounded rolling log of voice/text steers (max 40 entries) for longitudinal memory. */
  steerLog: SteerLogEntry[];
  bookmarks: BookmarkedEtude[];
  totalEtudesCompleted: number;
  totalSessions: number;
  preferences: PlayerPreferences;
}

/* ============================================================================
 * 6. Generation Request, Adaptive Plan & Gemini AI Configuration Types
 * ========================================================================== */

export type LlmProviderId = 'gemini' | 'agy_harness';

export type AiGenerationMode = 'steer_local' | 'full_ai';

export type AudioInputMode = 'gemini_native_audio' | 'web_speech';

export interface LlmModelInfo {
  id: string;
  label: string;
  supportsAudio?: boolean;
}

export interface LlmProviderConfig {
  enabled: boolean;
  provider: LlmProviderId;
  /** Strictly RAM-only API key (never persisted to localStorage, sessionStorage, or cookies). */
  apiKey: string;
  /** Editable Gemini model ID; populated dynamically via live GET /v1beta/models discovery. */
  model: string;
  /** 'steer_local' = steer updates session/journal then App advances via Classics or Studio; 'full_ai' = steer may also compose the next Studio etude inline. */
  generationMode: AiGenerationMode;
  /** 'gemini_native_audio' = MediaRecorder audio/mp4 or webm sent as inlineData; 'web_speech' = browser SpeechRecognition. */
  audioInputMode: AudioInputMode;
  /** Legacy hybrid flag persisted in config; Studio now always requires AI (Gemini BYOK or AGY Harness). */
  autoComposeOnNext: boolean;
  fallbackToAlgorithmic: boolean;
}

export interface GenerationRequest {
  focusMode?: WorkoutFocusMode;
  skillId?: SkillId;
  archetypeId?: string;
  difficultyOverride?: number;
  keySignature?: string;
  style?: EtudeStyle;
  /** Explicit bar count (supports 8..28, musical 4-bar multiples 8, 12, 16, 20, 24). */
  barCount?: number;
  /** Optional alias for barCount. */
  measureCount?: number;
  /** Viewport dimensions & display preset used to compute dynamic page-fit bar counts. */
  viewport?: {
    width: number;
    height: number;
    preset?: ViewportDensityPreset;
    notationScale?: number;
  };
  freeformPrompt?: string;
  activeSteer?: SessionSteer | null;
  enginePreference: 'auto' | 'algorithmic' | 'llm';
  seed?: number;
}

/** Concrete workout plan emitted by adaptive.ts and consumed by llmClient.ts. */
export interface WorkoutPlan {
  skillId: SkillId;
  archetypeId: string;
  bowingPatternId?: string;
  style: EtudeStyle;
  targetLevel: number;
  /** Target bar count (supports 8..28, musical 4-bar multiples 8, 12, 16, 20, 24). */
  barCount: number;
  keySignature: string;
  timeSignature: TimeSignature;
  tempoBpm: number;
  physicalState: PhysicalState;
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  maxPosition: number;
  spanScale: number;
  pedagogicalDirectives: string[];
  recentFrictionTags: FrictionTag[];
  userSteerNote?: string;
  seed: number;
}

/* ============================================================================
 * 7. VexFlow Responsive Engraving Layout Types
 * ========================================================================== */

export interface RenderOptions {
  showFingerings: boolean;
  showBowings: boolean;
  showHints: boolean;
  standTheme: StandTheme;
  densityPreset: ViewportDensityPreset;
  notationScale: NotationScale;
}

export interface ScoreLayout {
  virtualWidth: number;
  virtualHeight: number;
  systemCount: number;
  barsPerSystem: number;
  systemPitch: number;
  topMargin: number;
  leftMargin: number;
  rightMargin: number;
  estimatedStaffHeightPx: number;
  /** Measure index ranges per visual system row: e.g. [[0,1,2,3], [4,5,6,7], [8,9,10,11]]. */
  systems: number[][];
}
