/**
 * Local-first persistence for Caprice Studio player profiles, bookmarks,
 * backups, and non-secret LLM provider preferences.
 *
 * Security invariant (Strict RAM-Only Keys):
 *   API keys live strictly in React/JS RAM for the active session and evaporate
 *   on tab/app close. They are NEVER written to localStorage, sessionStorage,
 *   cookies, or exported profile JSON backups.
 */

import {
  ALL_FRICTION_TAGS,
  ALL_SKILL_IDS,
  type AiGenerationMode,
  type AudioInputMode,
  type BookmarkedEtude,
  type ComfortLevel,
  type Etude,
  type FeedbackEntry,
  type FeedbackRating,
  type FrictionTag,
  type LlmProviderConfig,
  type NotationScale,
  type OnboardingPreset,
  type PlayerPreferences,
  type PlayerProfile,
  type RepertoireSourceMode,
  type SkillId,
  type SkillMastery,
  type StandTheme,
  type SteerLogEntry,
  type ViewportDensityPreset,
} from '../types/etude';

export const PROFILE_STORAGE_KEY = 'generative_etudes_profile_v1';
export const LLM_CONFIG_STORAGE_KEY = 'generative_etudes_llm_config_v1';

const MAX_HISTORY_ENTRIES = 200;
const MAX_STEER_LOG_ENTRIES = 40;
const MAX_BOOKMARKS = 100;

const VALID_THEMES = new Set<StandTheme>(['sheet', 'stage', 'crisp']);
const VALID_DENSITIES = new Set<ViewportDensityPreset>([
  'auto',
  'ipad13-portrait',
  'ipad13-landscape',
  'desktop-wide',
  'compact',
]);
const VALID_SCALES = new Set<NotationScale>([92, 100, 112]);
const VALID_COMFORT_LEVELS = new Set<ComfortLevel>([
  'gentle_warmup',
  'returning_flow',
  'athletic_conditioning',
  'virtuoso_stretch',
]);
const VALID_REPERTOIRE_SOURCES = new Set<RepertoireSourceMode>([
  'studio',
  'classics',
]);
const VALID_GEN_MODES = new Set<AiGenerationMode>(['steer_local', 'full_ai']);
const VALID_AUDIO_MODES = new Set<AudioInputMode>(['gemini_native_audio', 'web_speech']);
const VALID_RATINGS = new Set<FeedbackRating>(['too_easy', 'just_right', 'stretch', 'too_hard']);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Private browsing or restricted environment
  }
  return null;
}

export function createEmptyFrictionTallies(): Record<FrictionTag, number> {
  return {
    intonation: 0,
    shifting: 0,
    cross_finger: 0,
    bowing: 0,
    hand_tension: 0,
    reading: 0,
  };
}

export function createDefaultPreferences(): PlayerPreferences {
  return {
    showFingerings: true,
    showBowings: true,
    showHints: true,
    showCue: true,
    standTheme: 'sheet',
    densityPreset: 'auto',
    notationScale: 100,
    comfortLevel: 'returning_flow',
    repertoireSource: 'studio',
    mirrorDock: false,
    preferredBarCount: 12,
  };
}

function getPresetStartingRatings(preset: OnboardingPreset): Record<SkillId, number> {
  switch (preset) {
    case 'getting_back':
      return {
        shifting: 3.0,
        arpeggios: 3.0,
        double_stops: 3.0,
        crossed_double_stops: 2.5,
        bowing: 3.0,
        agility: 3.0,
      };
    case 'strong_returning':
      return {
        shifting: 7.0,
        arpeggios: 7.0,
        double_stops: 7.0,
        crossed_double_stops: 6.0,
        bowing: 7.0,
        agility: 7.0,
      };
    case 'solid_returning':
    default:
      return {
        shifting: 5.0,
        arpeggios: 5.0,
        double_stops: 4.0,
        crossed_double_stops: 4.0,
        bowing: 5.0,
        agility: 5.0,
      };
  }
}

export function createDefaultSkillMastery(skillId: SkillId, rating: number): SkillMastery {
  return {
    skillId,
    rating: clamp(Number(rating.toFixed(2)), 1.0, 10.0),
    uncertainty: 1.4,
    attempts: 0,
    streak: 0,
    etudesSincePracticed: 0,
    lastPracticedAt: null,
    recentRatings: [],
    frictionTallies: createEmptyFrictionTallies(),
    recentArchetypes: [],
  };
}

export function createDefaultProfile(preset: OnboardingPreset = 'solid_returning'): PlayerProfile {
  const now = new Date().toISOString();
  const ratings = getPresetStartingRatings(preset);

  const mastery = {} as Record<SkillId, SkillMastery>;
  for (const skillId of ALL_SKILL_IDS) {
    mastery[skillId] = createDefaultSkillMastery(skillId, ratings[skillId]);
  }

  return {
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    mastery,
    history: [],
    steerLog: [],
    bookmarks: [],
    totalEtudesCompleted: 0,
    totalSessions: 1,
    preferences: createDefaultPreferences(),
  };
}

export function createDefaultLlmConfig(): LlmProviderConfig {
  return {
    enabled: false,
    provider: 'gemini',
    apiKey: '',
    model: 'gemini-2.5-flash',
    generationMode: 'steer_local',
    audioInputMode: 'gemini_native_audio',
    autoComposeOnNext: false,
    fallbackToAlgorithmic: true,
  };
}

function sanitizeSkillMastery(skillId: SkillId, raw: unknown, fallbackRating: number): SkillMastery {
  const base = createDefaultSkillMastery(skillId, fallbackRating);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const rating =
    typeof obj.rating === 'number' && Number.isFinite(obj.rating)
      ? clamp(Number(obj.rating.toFixed(2)), 1.0, 10.0)
      : base.rating;
  const uncertainty =
    typeof obj.uncertainty === 'number' && Number.isFinite(obj.uncertainty)
      ? clamp(Number(obj.uncertainty.toFixed(3)), 0.35, 1.6)
      : base.uncertainty;
  const attempts =
    typeof obj.attempts === 'number' && Number.isFinite(obj.attempts) && obj.attempts >= 0
      ? Math.floor(obj.attempts)
      : 0;
  const streak =
    typeof obj.streak === 'number' && Number.isFinite(obj.streak) && obj.streak >= 0
      ? Math.floor(obj.streak)
      : 0;
  const etudesSincePracticed =
    typeof obj.etudesSincePracticed === 'number' &&
    Number.isFinite(obj.etudesSincePracticed) &&
    obj.etudesSincePracticed >= 0
      ? Math.floor(obj.etudesSincePracticed)
      : 0;
  const lastPracticedAt =
    typeof obj.lastPracticedAt === 'string' && obj.lastPracticedAt.length > 0
      ? obj.lastPracticedAt
      : null;

  const recentRatings: FeedbackRating[] = Array.isArray(obj.recentRatings)
    ? obj.recentRatings
        .filter((r): r is FeedbackRating => typeof r === 'string' && VALID_RATINGS.has(r as FeedbackRating))
        .slice(-5)
    : [];

  const frictionTallies = createEmptyFrictionTallies();
  if (obj.frictionTallies && typeof obj.frictionTallies === 'object') {
    const rawTallies = obj.frictionTallies as Record<string, unknown>;
    for (const tag of ALL_FRICTION_TAGS) {
      const val = rawTallies[tag];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        frictionTallies[tag] = clamp(Number(val.toFixed(3)), 0, 5);
      }
    }
  }

  const recentArchetypes: string[] = Array.isArray(obj.recentArchetypes)
    ? obj.recentArchetypes.filter((a): a is string => typeof a === 'string' && a.length > 0).slice(-3)
    : [];

  return {
    skillId,
    rating,
    uncertainty,
    attempts,
    streak,
    etudesSincePracticed,
    lastPracticedAt,
    recentRatings,
    frictionTallies,
    recentArchetypes,
  };
}

function sanitizePreferences(raw: unknown): PlayerPreferences {
  const defaults = createDefaultPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const barCount = obj.preferredBarCount;
  const preferredBarCount: 8 | 12 | 16 =
    barCount === 8 || barCount === 12 || barCount === 16 ? barCount : defaults.preferredBarCount;

  return {
    showFingerings: typeof obj.showFingerings === 'boolean' ? obj.showFingerings : defaults.showFingerings,
    showBowings: typeof obj.showBowings === 'boolean' ? obj.showBowings : defaults.showBowings,
    showHints: typeof obj.showHints === 'boolean' ? obj.showHints : defaults.showHints,
    showCue: typeof obj.showCue === 'boolean' ? obj.showCue : defaults.showCue,
    standTheme:
      typeof obj.standTheme === 'string' && VALID_THEMES.has(obj.standTheme as StandTheme)
        ? (obj.standTheme as StandTheme)
        : defaults.standTheme,
    densityPreset:
      typeof obj.densityPreset === 'string' && VALID_DENSITIES.has(obj.densityPreset as ViewportDensityPreset)
        ? (obj.densityPreset as ViewportDensityPreset)
        : defaults.densityPreset,
    notationScale:
      typeof obj.notationScale === 'number' && VALID_SCALES.has(obj.notationScale as NotationScale)
        ? (obj.notationScale as NotationScale)
        : defaults.notationScale,
    comfortLevel:
      typeof obj.comfortLevel === 'string' && VALID_COMFORT_LEVELS.has(obj.comfortLevel as ComfortLevel)
        ? (obj.comfortLevel as ComfortLevel)
        : defaults.comfortLevel,
    repertoireSource:
      typeof obj.repertoireSource === 'string' &&
      VALID_REPERTOIRE_SOURCES.has(obj.repertoireSource as RepertoireSourceMode)
        ? (obj.repertoireSource as RepertoireSourceMode)
        : defaults.repertoireSource,
    mirrorDock: typeof obj.mirrorDock === 'boolean' ? obj.mirrorDock : defaults.mirrorDock,
    preferredBarCount,
  };
}

function sanitizeProfile(raw: unknown): PlayerProfile {
  const defaults = createDefaultProfile('solid_returning');
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const rawMastery =
    obj.mastery && typeof obj.mastery === 'object' ? (obj.mastery as Record<string, unknown>) : {};
  const mastery = {} as Record<SkillId, SkillMastery>;

  for (const skillId of ALL_SKILL_IDS) {
    // Support legacy alias 'double_stops_crossed' if imported from older drafts
    const sourceEntry =
      rawMastery[skillId] ??
      (skillId === 'crossed_double_stops' ? rawMastery['double_stops_crossed'] : undefined);
    mastery[skillId] = sanitizeSkillMastery(skillId, sourceEntry, defaults.mastery[skillId].rating);
  }

  const history: FeedbackEntry[] = Array.isArray(obj.history)
    ? (obj.history.filter(
        (entry): entry is FeedbackEntry =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as FeedbackEntry).etudeId === 'string' &&
          typeof (entry as FeedbackEntry).rating === 'string',
      ) as FeedbackEntry[]).slice(-MAX_HISTORY_ENTRIES)
    : [];

  const steerLog: SteerLogEntry[] = Array.isArray(obj.steerLog)
    ? (obj.steerLog.filter(
        (entry): entry is SteerLogEntry =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as SteerLogEntry).transcript === 'string',
      ) as SteerLogEntry[]).slice(-MAX_STEER_LOG_ENTRIES)
    : [];

  const bookmarks: BookmarkedEtude[] = Array.isArray(obj.bookmarks)
    ? (obj.bookmarks.filter(
        (bm): bm is BookmarkedEtude =>
          Boolean(bm) &&
          typeof bm === 'object' &&
          Boolean((bm as BookmarkedEtude).etude) &&
          typeof (bm as BookmarkedEtude).etude.id === 'string' &&
          Array.isArray((bm as BookmarkedEtude).etude.measures),
      ) as BookmarkedEtude[]).slice(0, MAX_BOOKMARKS)
    : [];

  return {
    schemaVersion: 1,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : defaults.createdAt,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : new Date().toISOString(),
    mastery,
    history,
    steerLog,
    bookmarks,
    totalEtudesCompleted:
      typeof obj.totalEtudesCompleted === 'number' && Number.isFinite(obj.totalEtudesCompleted)
        ? Math.max(0, Math.floor(obj.totalEtudesCompleted))
        : history.length,
    totalSessions:
      typeof obj.totalSessions === 'number' && Number.isFinite(obj.totalSessions)
        ? Math.max(1, Math.floor(obj.totalSessions))
        : 1,
    preferences: sanitizePreferences(obj.preferences),
  };
}

/**
 * Strips any unexpected fields (especially credentials) so backups ONLY contain PlayerProfile data.
 */
function pickSafeProfilePayload(profile: PlayerProfile): PlayerProfile {
  return sanitizeProfile({
    schemaVersion: 1,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    mastery: profile.mastery,
    history: profile.history.slice(-MAX_HISTORY_ENTRIES),
    steerLog: profile.steerLog.slice(-MAX_STEER_LOG_ENTRIES),
    bookmarks: profile.bookmarks.slice(0, MAX_BOOKMARKS),
    totalEtudesCompleted: profile.totalEtudesCompleted,
    totalSessions: profile.totalSessions,
    preferences: profile.preferences,
  });
}

export function loadProfile(): PlayerProfile {
  const storage = getStorage();
  if (!storage) return createDefaultProfile('solid_returning');

  try {
    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultProfile('solid_returning');
      saveProfile(initial);
      return initial;
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizeProfile(parsed);
  } catch {
    return createDefaultProfile('solid_returning');
  }
}

export function saveProfile(profile: PlayerProfile): void {
  const storage = getStorage();
  if (!storage) return;

  const safePayload = pickSafeProfilePayload({
    ...profile,
    updatedAt: new Date().toISOString(),
  });

  try {
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(safePayload));
  } catch {
    // Handle QuotaExceededError gracefully by trimming older history & bookmarks
    try {
      const trimmed: PlayerProfile = {
        ...safePayload,
        history: safePayload.history.slice(-60),
        steerLog: safePayload.steerLog.slice(-20),
        bookmarks: safePayload.bookmarks.slice(0, 25),
      };
      storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore unrecoverable storage failure (e.g. disabled storage)
    }
  }
}

export function loadLlmConfig(): LlmProviderConfig {
  const defaults = createDefaultLlmConfig();
  const storage = getStorage();
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(LLM_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return defaults;

    const hasLegacyFields =
      Object.prototype.hasOwnProperty.call(parsed, 'apiKey') ||
      Object.prototype.hasOwnProperty.call(parsed, 'baseUrl') ||
      (typeof parsed.provider === 'string' && parsed.provider !== 'gemini');

    const rawModel = typeof parsed.model === 'string' ? parsed.model.trim() : '';
    const isGeminiModel =
      rawModel.length > 0 &&
      !rawModel.includes('/') &&
      !rawModel.startsWith('gpt-') &&
      !rawModel.startsWith('claude-') &&
      !rawModel.startsWith('llama');

    const loaded: LlmProviderConfig = {
      enabled: false,
      provider: 'gemini',
      apiKey: '',
      model: isGeminiModel ? rawModel : defaults.model,
      generationMode:
        typeof parsed.generationMode === 'string' &&
        VALID_GEN_MODES.has(parsed.generationMode as AiGenerationMode)
          ? (parsed.generationMode as AiGenerationMode)
          : defaults.generationMode,
      audioInputMode:
        typeof parsed.audioInputMode === 'string' &&
        VALID_AUDIO_MODES.has(parsed.audioInputMode as AudioInputMode)
          ? (parsed.audioInputMode as AudioInputMode)
          : defaults.audioInputMode,
      autoComposeOnNext:
        typeof parsed.autoComposeOnNext === 'boolean'
          ? parsed.autoComposeOnNext
          : defaults.autoComposeOnNext,
      fallbackToAlgorithmic:
        typeof parsed.fallbackToAlgorithmic === 'boolean'
          ? parsed.fallbackToAlgorithmic
          : defaults.fallbackToAlgorithmic,
    };

    if (hasLegacyFields) {
      saveLlmConfig(loaded);
    }

    return loaded;
  } catch {
    return defaults;
  }
}

export function saveLlmConfig(config: LlmProviderConfig): void {
  const storage = getStorage();
  if (!storage) return;

  // Strict RAM-only security invariant: strip apiKey before persisting non-secret Gemini preferences.
  const nonSecretPrefs: Omit<LlmProviderConfig, 'apiKey'> = {
    enabled: false,
    provider: 'gemini',
    model: typeof config.model === 'string' && config.model.trim() ? config.model.trim() : 'gemini-2.5-flash',
    generationMode: VALID_GEN_MODES.has(config.generationMode) ? config.generationMode : 'steer_local',
    audioInputMode: VALID_AUDIO_MODES.has(config.audioInputMode)
      ? config.audioInputMode
      : 'gemini_native_audio',
    autoComposeOnNext: Boolean(config.autoComposeOnNext),
    fallbackToAlgorithmic: config.fallbackToAlgorithmic !== false,
  };

  try {
    storage.setItem(LLM_CONFIG_STORAGE_KEY, JSON.stringify(nonSecretPrefs));
  } catch {
    // Ignore restricted storage failure
  }
}

/**
 * Exports the player profile as formatted JSON.
 * Strictly excludes API keys and LLM provider configuration.
 */
export function exportProfileJson(profile?: PlayerProfile): string {
  const source = profile ?? loadProfile();
  const safePayload = pickSafeProfilePayload(source);
  return JSON.stringify(safePayload, null, 2);
}

/**
 * Parses, validates, sanitizes, and persists an imported player profile backup.
 */
export function importProfileJson(rawJson: string): PlayerProfile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Please choose a valid Caprice Studio profile backup.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Profile backup must be a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (!obj.mastery || typeof obj.mastery !== 'object') {
    throw new Error('Profile backup is missing mastery data.');
  }

  const sanitized = sanitizeProfile(obj);
  saveProfile(sanitized);
  return sanitized;
}

/**
 * Toggles an etude in the user's bookmarks list (immutable; persists automatically).
 */
export function toggleBookmark(profile: PlayerProfile, etude: Etude, note?: string): PlayerProfile {
  const exists = profile.bookmarks.some((bm) => bm.etude.id === etude.id);
  const bookmarks: BookmarkedEtude[] = exists
    ? profile.bookmarks.filter((bm) => bm.etude.id !== etude.id)
    : [
        {
          etude,
          savedAt: new Date().toISOString(),
          ...(note ? { note } : {}),
        },
        ...profile.bookmarks,
      ].slice(0, MAX_BOOKMARKS);

  const updated: PlayerProfile = {
    ...profile,
    bookmarks,
    updatedAt: new Date().toISOString(),
  };
  saveProfile(updated);
  return updated;
}

/**
 * Resets the player profile to a fresh onboarding preset without deleting LLM provider preferences.
 */
export function resetProfile(preset: OnboardingPreset = 'solid_returning'): PlayerProfile {
  const fresh = createDefaultProfile(preset);
  saveProfile(fresh);
  return fresh;
}

/**
 * Resets all skill ratings, adaptive history, friction EMAs, steer log, and completed count
 * back to default starting levels while preserving bookmarks, stand preferences, and LLM provider preferences.
 */
export function resetRatingsOnly(profile: PlayerProfile): PlayerProfile {
  const fresh = createDefaultProfile('solid_returning');
  const cleared: PlayerProfile = {
    ...profile,
    updatedAt: fresh.updatedAt,
    mastery: fresh.mastery,
    history: [],
    steerLog: [],
    totalEtudesCompleted: 0,
    bookmarks: profile.bookmarks,
    preferences: profile.preferences,
  };
  saveProfile(cleared);
  return cleared;
}
