import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Etude,
  LlmProviderConfig,
  PlayerProfile,
  SteerContext,
} from '../../types/etude';
import {
  appendSteerLog,
  applyComfortLevel,
  applyManualFocusMode,
  applyManualPhysicalState,
  applySteerFrictionTags,
  applySteerProfileAdjustments,
  buildPlayerMemoryBrief,
  computePageFitMeasureCount,
  createInitialSession,
  recordEtudeServed,
  selectNextWorkoutPlan,
  SKILL_META,
} from '../adaptive';
import {
  applyHolisticNoteUpdates,
  buildJournalContextForLlm,
  clearShortTermSessionNotes,
  createDefaultPracticeNotes,
  importPracticeNotesMd,
  JOURNAL_STORAGE_KEY,
  loadPracticeNotes,
  MAX_LONG_TERM_BULLETS,
  MAX_SHORT_TERM_BULLETS,
  parsePracticeNotesMd,
  serializePracticeNotesMd,
} from '../journal';
import {
  callLlmJson,
  clearAgyPrefetch,
  computeSteerKey,
  fetchAvailableModels,
  generateLlmEtude,
  isLlmReady,
  pickClassicWithGemini,
  probeAgyHarness,
  testLlmConnection,
  warmAgyPrefetch,
} from '../llmClient';
import { executeSemanticSteer, parseSemanticSteerResponse } from '../steer';
import {
  createDefaultLlmConfig,
  createDefaultProfile,
  exportProfileJson,
  importProfileJson,
  LLM_CONFIG_STORAGE_KEY,
  loadLlmConfig,
  loadProfile,
  PROFILE_STORAGE_KEY,
  resetProfile,
  saveLlmConfig,
  saveProfile,
  toggleBookmark,
} from '../storage';

/* ============================================================================
 * Helpers & Mock LocalStorage / Fixtures
 * ========================================================================== */

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

function makeSampleEtude(overrides: Partial<Etude> = {}): Etude {
  return {
    id: overrides.id ?? 'etude_test_1',
    title: overrides.title ?? 'Polo Singing Sixths in G Major',
    style: overrides.style ?? 'polo',
    skillId: overrides.skillId ?? 'crossed_double_stops',
    archetypeId: overrides.archetypeId ?? 'cds_sixths_swap',
    difficulty: overrides.difficulty ?? 5.0,
    keySignature: overrides.keySignature ?? 'G',
    timeSignature: overrides.timeSignature ?? { beats: 4, beatValue: 4 },
    tempoBpm: overrides.tempoBpm ?? 76,
    tempoMarking: overrides.tempoMarking ?? 'Andante cantabile',
    measures: overrides.measures ?? [
      {
        index: 0,
        harmony: 'I',
        events: [
          {
            index: 0,
            duration: 'h',
            pitches: [{ vexKey: 'g/4', midi: 67, string: 'D', finger: 3 }],
            bowing: 'down',
            dynamic: 'mf',
          },
          {
            index: 1,
            duration: 'h',
            pitches: [{ vexKey: 'b/4', midi: 71, string: 'A', finger: 1 }],
            bowing: 'up',
          },
        ],
      },
      {
        index: 1,
        harmony: 'V7',
        events: [
          {
            index: 0,
            duration: 'h',
            pitches: [{ vexKey: 'a/4', midi: 69, string: 'A', finger: 0 }],
            bowing: 'down',
          },
          {
            index: 1,
            duration: 'h',
            pitches: [{ vexKey: 'g/4', midi: 67, string: 'D', finger: 3 }],
            bowing: 'up',
          },
        ],
      },
    ],
    slurs: overrides.slurs ?? [],
    hairpins: overrides.hairpins ?? [],
    physicalLoad: overrides.physicalLoad ?? 'high',
    lhStrain: overrides.lhStrain ?? 5,
    rhStrain: overrides.rhStrain ?? 3,
    coachingNote: overrides.coachingNote ?? 'Prepare finger 2 early before crossing strings.',
    practiceFocus: overrides.practiceFocus ?? ['Shared-finger 6th swaps'],
    source: overrides.source ?? 'algorithmic',
    createdAt: overrides.createdAt ?? '2026-01-01T12:00:00.000Z',
  };
}

function mockFetchJson(body: unknown, status = 200) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

/* ============================================================================
 * 1. Storage Tests (Gemini-Only, RAM Key Isolation, Backup Security, Comfort)
 * ========================================================================== */

describe('storage.ts — persistence, backup export & Gemini-only RAM key isolation', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('creates onboarding presets and defaults comfortLevel to returning_flow', () => {
    const gettingBack = createDefaultProfile('getting_back');
    expect(gettingBack.mastery.shifting.rating).toBe(3.0);
    expect(gettingBack.mastery.crossed_double_stops.rating).toBe(2.5);
    expect(gettingBack.preferences.comfortLevel).toBe('returning_flow');

    const solid = createDefaultProfile('solid_returning');
    expect(solid.mastery.bowing.rating).toBe(5.0);
    expect(solid.mastery.double_stops.rating).toBe(4.0);
    expect(solid.mastery.crossed_double_stops.rating).toBe(4.0);

    const strong = createDefaultProfile('strong_returning');
    expect(strong.mastery.shifting.rating).toBe(7.0);
    expect(strong.mastery.crossed_double_stops.rating).toBe(6.0);
  });

  it('keeps API keys strictly in RAM, enforces Gemini-only config, purges legacy fields, and excludes secrets from backups', () => {
    const profile = createDefaultProfile('solid_returning');
    saveProfile(profile);

    const llmCfg: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      enabled: true,
      provider: 'gemini',
      apiKey: 'AIza-SUPER-SECRET-KEY-999',
      model: 'gemini-2.5-flash',
      generationMode: 'full_ai',
      autoComposeOnNext: true,
    };
    saveLlmConfig(llmCfg);

    const rawSaved = localStorage.getItem(LLM_CONFIG_STORAGE_KEY) ?? '';
    expect(rawSaved).not.toContain('AIza-SUPER-SECRET-KEY-999');
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(rawSaved), 'apiKey')).toBe(false);
    expect(localStorage.getItem(PROFILE_STORAGE_KEY)).not.toContain('AIza-SUPER-SECRET-KEY-999');

    // Non-secret preferences are persisted
    const loadedCfg = loadLlmConfig();
    expect(loadedCfg.apiKey).toBe('');
    expect(loadedCfg.provider).toBe('gemini');
    expect(loadedCfg.model).toBe('gemini-2.5-flash');
    expect(loadedCfg.generationMode).toBe('full_ai');
    expect(loadedCfg.autoComposeOnNext).toBe(true);

    // Actively purges legacy 3rd-party provider, baseUrl, and apiKey fields found in localStorage
    localStorage.setItem(
      LLM_CONFIG_STORAGE_KEY,
      JSON.stringify({
        provider: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'google/gemini-2.5-flash',
        apiKey: 'sk-or-legacy-secret-123',
      }),
    );
    const purgedCfg = loadLlmConfig();
    expect(purgedCfg.apiKey).toBe('');
    expect(purgedCfg.provider).toBe('gemini');
    expect(purgedCfg.model).toBe('gemini-2.5-flash');
    const afterPurgeRaw = localStorage.getItem(LLM_CONFIG_STORAGE_KEY) ?? '';
    expect(afterPurgeRaw).not.toContain('sk-or-legacy-secret-123');
    expect(afterPurgeRaw).not.toContain('openrouter');
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(afterPurgeRaw), 'apiKey')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(afterPurgeRaw), 'baseUrl')).toBe(false);

    // Exported profile JSON never leaks unexpected secrets
    const polluted = Object.assign({}, profile, { apiKey: 'LEAK_TEST', llmConfig: llmCfg });
    const exported = exportProfileJson(polluted as PlayerProfile);
    expect(exported).not.toContain('AIza-SUPER-SECRET-KEY-999');
    expect(exported).not.toContain('LEAK_TEST');
    expect(exported).not.toContain('llmConfig');
  });

  it('round-trips export/import and normalizes legacy double_stops_crossed alias', () => {
    const legacyBackup = JSON.stringify({
      schemaVersion: 1,
      mastery: {
        shifting: { rating: 6.4, attempts: 5 },
        double_stops_crossed: { rating: 5.2, attempts: 3 },
      },
      history: [],
      steerLog: [],
      bookmarks: [],
      totalEtudesCompleted: 8,
      totalSessions: 3,
    });

    const imported = importProfileJson(legacyBackup);
    expect(imported.mastery.shifting.rating).toBe(6.4);
    expect(imported.mastery.crossed_double_stops.rating).toBe(5.2);
    expect(imported.mastery.crossed_double_stops.attempts).toBe(3);
    expect(loadProfile().mastery.crossed_double_stops.rating).toBe(5.2);

    expect(() => importProfileJson('not json')).toThrow(/Invalid JSON/);
    expect(() => importProfileJson('{}')).toThrow(/missing mastery/);
  });

  it('toggles bookmarks immutably and resets profile without wiping non-secret Gemini preferences', () => {
    const llmCfg: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      enabled: true,
      provider: 'gemini',
      apiKey: 'AIza-keep-in-ram-only',
      model: 'gemini-2.5-pro',
    };
    saveLlmConfig(llmCfg);

    let profile = createDefaultProfile('solid_returning');
    const etude = makeSampleEtude({ id: 'bm_1' });

    profile = toggleBookmark(profile, etude, 'Great Polo sixths');
    expect(profile.bookmarks).toHaveLength(1);
    expect(profile.bookmarks[0].note).toBe('Great Polo sixths');

    profile = toggleBookmark(profile, etude);
    expect(profile.bookmarks).toHaveLength(0);

    const reset = resetProfile('getting_back');
    expect(reset.mastery.shifting.rating).toBe(3.0);
    const loaded = loadLlmConfig();
    expect(loaded.provider).toBe('gemini');
    expect(loaded.model).toBe('gemini-2.5-pro');
    expect(loaded.apiKey).toBe('');
  });

  it('deeply migrates stale Wave 2/3 localStorage profiles, partial history/bookmarks, and JSON journals', () => {
    localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        mastery: {
          shifting: { rating: 6.1, attempts: 3 },
          double_stops_crossed: { rating: 4.5, attempts: 2 },
        },
        history: [
          { etudeId: 'et_old_1', rating: 'just_right', skillId: 'double_stops_crossed' },
          { invalid: true },
        ],
        steerLog: [{ transcript: 'gentler bowing' }],
        bookmarks: [
          { etude: { id: 'bm_empty', measures: [] } },
          {
            etude: {
              id: 'bm_valid',
              skillId: 'double_stops_crossed',
              measures: makeSampleEtude().measures,
            },
          },
        ],
        preferences: {
          showFingerings: false,
          standTheme: 'stage',
          autoAdvanceOnRate: true,
        },
      }),
    );
    localStorage.setItem(
      LLM_CONFIG_STORAGE_KEY,
      JSON.stringify({
        enabled: true,
        provider: 'openrouter',
        apiKey: 'old-key',
        model: 'openai/gpt-4o',
      }),
    );
    localStorage.setItem(JOURNAL_STORAGE_KEY, '{"legacy": true}');

    const migratedProfile = loadProfile();
    expect(migratedProfile.preferences.repertoireSource).toBe('classics');
    expect(migratedProfile.preferences.comfortLevel).toBe('returning_flow');
    expect(migratedProfile.preferences.showFingerings).toBe(false);
    expect(migratedProfile.preferences.standTheme).toBe('stage');
    expect(migratedProfile.mastery.crossed_double_stops.rating).toBe(4.5);
    expect(migratedProfile.history).toHaveLength(1);
    expect(migratedProfile.history[0].skillId).toBe('crossed_double_stops');
    expect(migratedProfile.history[0].frictionTags).toEqual([]);
    expect(migratedProfile.steerLog).toHaveLength(1);
    expect(migratedProfile.bookmarks).toHaveLength(1);
    expect(migratedProfile.bookmarks[0].etude.skillId).toBe('crossed_double_stops');
    expect(migratedProfile.bookmarks[0].etude.timeSignature).toEqual({ beats: 4, beatValue: 4 });

    // buildPlayerMemoryBrief must never throw on migrated entries
    expect(() => buildPlayerMemoryBrief(migratedProfile, createInitialSession())).not.toThrow();

    const migratedLlm = loadLlmConfig();
    expect(migratedLlm.provider).toBe('gemini');
    expect(migratedLlm.apiKey).toBe('');
    expect(migratedLlm.enabled).toBe(false);

    const migratedNotes = loadPracticeNotes();
    expect(migratedNotes.shortTermSession).toContain('Warming up cleanly');
  });
});

/* ============================================================================
 * 2. Holistic Practice Notes Tests (Bounded Short-Term & Long-Term Markdown)
 * ========================================================================== */

describe('journal.ts — bounded holistic Practice Notes (caprice-practice-notes.md)', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('serializes and parses Short-Term, Recent Sessions (max 3), & Long-Term Playing Style cleanly', () => {
    const initial = loadPracticeNotes();
    expect(initial.shortTermSession).toContain('Warming up cleanly');
    expect(initial.recentSessions).toEqual([]);
    expect(initial.longTermStyle).toContain('Kreutzer & Enrico Polo');

    const md = serializePracticeNotesMd({
      shortTermSession: '- Resting left thumb in 1st-3rd pos\n- Kreutzer bowings only',
      recentSessions: ['2026-12-04: Kreutzer martele in A major'],
      longTermStyle: '- Loves lyrical Enrico Polo sixths\n- Prefers G and D major',
      updatedAt: '2026-12-05T07:20:00Z',
    });
    expect(md).toContain('# Caprice Studio — Practice Notes');
    expect(md).toContain("## Today's Session Focus (Short-Term)");
    expect(md).toContain('## Recent Sessions (Last 3)');
    expect(md).toContain('## Long-Term Playing Style');

    const parsed = parsePracticeNotesMd(md);
    expect(parsed.shortTermSession).toBe(
      '- Resting left thumb in 1st-3rd pos\n- Kreutzer bowings only',
    );
    expect(parsed.recentSessions).toEqual(['2026-12-04: Kreutzer martele in A major']);
    expect(parsed.longTermStyle).toBe(
      '- Loves lyrical Enrico Polo sixths\n- Prefers G and D major',
    );
  });

  it('enforces strict bullet caps, 3-line recentSessions ring buffer, and holistic rewrites without unbounded growth', () => {
    const base = createDefaultPracticeNotes();
    const manyBullets = Array.from({ length: 15 }, (_, i) => `- Bullet ${i + 1}`).join('\n');

    const updated = applyHolisticNoteUpdates(base, {
      updatedShortTermNotes: manyBullets,
      updatedLongTermNotes: manyBullets,
    });

    expect(updated.shortTermSession.split('\n')).toHaveLength(MAX_SHORT_TERM_BULLETS);
    expect(updated.longTermStyle.split('\n')).toHaveLength(MAX_LONG_TERM_BULLETS);

    // Clear Session archives 1 line onto max-3 recentSessions ring buffer & resets shortTermSession
    let state = applyHolisticNoteUpdates(updated, {
      updatedShortTermNotes: '- Session A: Polo sixths',
    });
    state = clearShortTermSessionNotes(state, new Date('2026-12-01T10:00:00Z'));
    state = applyHolisticNoteUpdates(state, { updatedShortTermNotes: '- Session B: Kreutzer #2' });
    state = clearShortTermSessionNotes(state, new Date('2026-12-02T10:00:00Z'));
    state = applyHolisticNoteUpdates(state, { updatedShortTermNotes: '- Session C: Bariolage' });
    state = clearShortTermSessionNotes(state, new Date('2026-12-03T10:00:00Z'));
    state = applyHolisticNoteUpdates(state, { updatedShortTermNotes: '- Session D: Shifting' });
    state = clearShortTermSessionNotes(state, new Date('2026-12-04T10:00:00Z'));

    expect(state.recentSessions).toHaveLength(3);
    expect(state.recentSessions[0]).toContain('2026-12-04: Session D: Shifting');
    expect(state.recentSessions[2]).toContain('2026-12-02: Session B: Kreutzer #2');
    expect(state.shortTermSession).toContain('Warming up cleanly');
    expect(state.longTermStyle).toBe(updated.longTermStyle);
  });

  it('imports valid .md files, rejects JSON, and builds exact LLM context', () => {
    expect(() => importPracticeNotesMd('')).toThrow(/empty/);
    expect(() => importPracticeNotesMd('{"foo": 1}')).toThrow(/not JSON/);

    const imported = importPracticeNotesMd(
      "# Caprice Studio — Practice Notes\n\n## Today's Session Focus (Short-Term)\n- Light bow arm recovery\n\n## Recent Sessions (Last 3)\n- 2026-12-04: Polo thirds in G\n\n## Long-Term Playing Style\n- Prefers cantabile D minor studies\n",
    );
    expect(imported.shortTermSession).toBe('- Light bow arm recovery');
    expect(imported.recentSessions).toEqual(['2026-12-04: Polo thirds in G']);
    expect(imported.longTermStyle).toBe('- Prefers cantabile D minor studies');
    expect(localStorage.getItem(JOURNAL_STORAGE_KEY)).toContain('Light bow arm recovery');

    const ctx = buildJournalContextForLlm(imported);
    expect(ctx).toContain("## Today's Session Focus");
    expect(ctx).not.toContain('PRACTICE NOTES (human-edited');
    expect(ctx).toContain('- Light bow arm recovery');
    expect(ctx).toContain('- 2026-12-04: Polo thirds in G');
    expect(ctx).toContain('- Prefers cantabile D minor studies');
  });
});

/* ============================================================================
 * 3. Adaptive Engine Tests (Comfort Level, Served Telemetry, Strain Guardrails)
 * ========================================================================== */

describe('adaptive.ts — comfort levels, telemetry, strain guardrails & memory distillation', () => {
  it('applies ComfortLevel cleanly without numeric grading controls', () => {
    let profile = createDefaultProfile('solid_returning');
    profile = applyComfortLevel(profile, 'gentle_warmup');
    expect(profile.preferences.comfortLevel).toBe('gentle_warmup');
    expect(profile.mastery.bowing.rating).toBe(3.0);

    profile = applyComfortLevel(profile, 'virtuoso_stretch');
    expect(profile.preferences.comfortLevel).toBe('virtuoso_stretch');
    expect(profile.mastery.shifting.rating).toBe(8.5);
  });

  it('advances session telemetry, Auto Mix strain window, and SessionSteer TTL via recordEtudeServed', () => {
    const profile = createDefaultProfile('solid_returning');
    let session = createInitialSession();
    session = applyManualPhysicalState(session, 'left_hand_recovery');
    expect(session.activeSteer?.remainingEtudes).toBe(3);

    const bowEtude = makeSampleEtude({ skillId: 'bowing', lhStrain: 2, rhStrain: 3 });
    const s1 = recordEtudeServed(profile, session, bowEtude);
    expect(s1.profile.totalEtudesCompleted).toBe(1);
    expect(s1.session.etudesCompleted).toBe(1);
    expect(s1.session.activeSteer?.remainingEtudes).toBe(2);

    const s2 = recordEtudeServed(s1.profile, s1.session, bowEtude);
    expect(s2.session.activeSteer?.remainingEtudes).toBe(1);

    const s3 = recordEtudeServed(s2.profile, s2.session, bowEtude);
    expect(s3.session.activeSteer).toBeNull();
    expect(s3.session.physicalState).toBe('fresh');
  });

  it('enforces Auto Mix strain guardrails: no back-to-back lhStrain >= 4 and rolling 3-etude LH cap <= 10', () => {
    const profile = createDefaultProfile('solid_returning');
    profile.mastery.crossed_double_stops.etudesSincePracticed = 20;
    profile.mastery.double_stops.etudesSincePracticed = 20;
    profile.mastery.agility.etudesSincePracticed = 20;

    let session = createInitialSession();
    session.physicalState = 'fresh';
    session.recentLhStrains = [3, 5];
    session.recentSkills = ['shifting', 'crossed_double_stops'];

    for (let seed = 1; seed <= 10; seed++) {
      const plan = selectNextWorkoutPlan(profile, session, { seed });
      expect(plan.lhStrain).toBeLessThan(4);
      expect(5 + plan.lhStrain).toBeLessThanOrEqual(10);
      expect(SKILL_META[plan.skillId].lhStrain).toBeLessThan(4);
    }

    session = {
      ...session,
      recentLhStrains: [5, 3],
      recentSkills: ['crossed_double_stops', 'shifting'],
    };
    const cappedPlan = selectNextWorkoutPlan(profile, session, { seed: 99 });
    expect(8 + cappedPlan.lhStrain).toBeLessThanOrEqual(10);
  });

  it('applies manual physical state, focus mode, clamped steer profile adjustments, and distills memory brief', () => {
    let profile = createDefaultProfile('solid_returning');
    profile = applySteerProfileAdjustments(profile, [
      { skillId: 'bowing', ratingDelta: 2.5, reason: 'clamped to +1.0' },
      { skillId: 'crossed_double_stops', ratingDelta: -3.0, reason: 'clamped to -1.0' },
    ]);
    expect(profile.mastery.bowing.rating).toBe(6.0);
    expect(profile.mastery.crossed_double_stops.rating).toBe(3.0);

    profile = appendSteerLog(profile, {
      id: 'sl_1',
      transcript: 'Left hand is cramping after those sixths',
      summary: 'Switched to LH recovery bowing',
      physicalState: 'left_hand_recovery',
      inferredFrictionTags: ['hand_tension'],
      source: 'voice_audio',
      timestamp: '2026-05-01T10:00:00Z',
    });
    profile = appendSteerLog(profile, {
      id: 'sl_2',
      transcript: 'Still feeling thumb tightness',
      summary: 'Kept LH recovery',
      physicalState: 'left_hand_recovery',
      inferredFrictionTags: ['hand_tension'],
      source: 'text',
      timestamp: '2026-05-02T10:00:00Z',
    });

    let session = createInitialSession();
    session = applyManualPhysicalState(session, 'bow_arm_recovery');
    expect(session.physicalState).toBe('bow_arm_recovery');
    expect(session.activeSteer?.tempoScale).toBe(0.82);

    session = applyManualFocusMode(session, 'polo_crossed');
    expect(session.focusMode).toBe('polo_crossed');

    const brief = buildPlayerMemoryBrief(profile, session);
    expect(brief).toContain('PLAYER MEMORY BRIEF');
    expect(brief).toContain('Left hand is cramping');
    expect(brief).toContain('Recurring pattern: player reported left-hand fatigue 2 times');
    expect(brief).toContain('NEVER mechanical Sevcik');
    expect(brief.length).toBeLessThan(2200);
  });
});

/* ============================================================================
 * 4. Gemini-Only LLM Client Tests (Discovery, Header Auth, Audio, Retry)
 * ========================================================================== */

describe('llmClient.ts — Google Gemini only, live model discovery, native audio & validator retry', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    installMockLocalStorage();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('fetches and sorts Gemini models (generateContent only, newest first) using header-only x-goog-api-key', async () => {
    const fetchSpy = mockFetchJson({
      models: [
        { name: 'models/embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-1.5-pro', displayName: 'Gemini 1.5 Pro', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.0-flash', displayName: 'Gemini 3.0 Flash', supportedGenerationMethods: ['generateContent'] },
      ],
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const models = await fetchAvailableModels({
      ...createDefaultLlmConfig(),
      provider: 'gemini',
      apiKey: 'AIza-test',
    });

    expect(models.map((m) => m.id)).toEqual(['gemini-3.0-flash', 'gemini-2.5-flash', 'gemini-1.5-pro']);
    expect(models.every((m) => m.supportsAudio)).toBe(true);

    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    const calledHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(calledUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(calledUrl).not.toContain('?key=');
    expect(calledHeaders['x-goog-api-key']).toBe('AIza-test');
  });

  it('sends Gemini native audio inlineData & header-only auth, and tests connection', async () => {
    const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true,"heard":"Kreutzer"}' }] } }],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const gemRes = await callLlmJson<{ ok: boolean; heard: string }>(
      { ...createDefaultLlmConfig(), provider: 'gemini', apiKey: 'AIza-key', model: 'gemini-2.5-flash' },
      'System',
      [
        { type: 'text', text: 'Transcribe' },
        { type: 'audio', mimeType: 'audio/mp4', data: 'QUJDRA==' },
      ],
    );
    expect(gemRes.ok).toBe(true);

    const gemUrl = String(fetchSpy.mock.calls[0][0]);
    const gemHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(gemUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(gemUrl).not.toContain('?key=');
    expect(gemHeaders['x-goog-api-key']).toBe('AIza-key');
    const gemBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(gemBody.contents[0].parts[1]).toEqual({
      inlineData: { mimeType: 'audio/mp4', data: 'QUJDRA==' },
    });
    expect(gemBody.generationConfig.responseMimeType).toBe('application/json');

    const conn = await testLlmConnection({
      ...createDefaultLlmConfig(),
      provider: 'gemini',
      apiKey: 'AIza-key',
      model: 'gemini-2.5-flash',
    });
    expect(conn.ok).toBe(true);
    expect(conn.latencyMs).toBeGreaterThanOrEqual(1);
  });

  it('injects Practice Notes, retries once on invalid Gemini etude output, and validates playability', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const plan = selectNextWorkoutPlan(profile, session, { skillId: 'bowing', seed: 7 });
    const notes = {
      shortTermSession: '- Protect left thumb today',
      recentSessions: [],
      longTermStyle: '- Loves warm G major Kreutzer bowings',
      updatedAt: '2026-12-05T07:20:00Z',
    };

    let attempt = 0;
    const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      attempt += 1;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ title: 'Broken Draft', measures: [] }) }] } }],
          }),
          { status: 200 },
        );
      }
      const validRaw = {
        title: 'Kreutzer Study in G Major',
        style: 'kreutzer',
        skillId: 'bowing',
        difficulty: 4.5,
        keySignature: 'G',
        timeSignature: { beats: 4, beatValue: 4 },
        tempoBpm: 96,
        tempoMarking: 'Allegro moderato',
        coachingNote: 'Keep whole-bow contact centered between bridge and fingerboard.',
        measures: [
          {
            harmony: 'I',
            events: [
              { duration: 'q', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'down' },
              { duration: 'q', pitches: [{ vexKey: 'b/4', string: 'A', finger: 1 }], bowing: 'up' },
              { duration: 'q', pitches: [{ vexKey: 'd/5', string: 'A', finger: 3 }], bowing: 'down' },
              { duration: 'q', pitches: [{ vexKey: 'b/4', string: 'A', finger: 1 }], bowing: 'up' },
            ],
          },
          {
            harmony: 'V7',
            events: [
              { duration: 'q', pitches: [{ vexKey: 'a/4', string: 'A', finger: 0 }], bowing: 'down' },
              { duration: 'q', pitches: [{ vexKey: 'f#/4', string: 'D', finger: 2 }], bowing: 'up' },
              { duration: 'h', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'down' },
            ],
          },
        ],
        slurs: [],
        hairpins: [],
      };
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(validRaw) }] } }],
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const etude = await generateLlmEtude(
      plan,
      profile,
      { ...createDefaultLlmConfig(), enabled: true, provider: 'gemini', apiKey: 'AIza-test', model: 'gemini-2.5-flash' },
      'Give me buoyant Kreutzer bowing',
      session,
      notes,
    );

    expect(attempt).toBe(2);
    expect(etude.source).toBe('llm');
    expect(etude.llmMeta?.provider).toBe('gemini');
    expect(etude.measures).toHaveLength(2);
    expect(etude.measures[0].events[0].pitches[0].midi).toBe(67);

    const firstPromptBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(firstPromptBody.contents[0].parts[0].text).toContain('Protect left thumb today');
    expect(firstPromptBody.contents[0].parts[0].text).toContain('Loves warm G major Kreutzer bowings');
  });
});

/* ============================================================================
 * 5. Semantic Steer Tests (Gemini-Only, Holistic Notes, full_ai)
 * ========================================================================== */

describe('steer.ts — Gemini-only semantic steer & holistic Coach Notes', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    installMockLocalStorage();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function makeCtx(): SteerContext {
    return {
      currentEtude: makeSampleEtude(),
      activeSteer: null,
      profile: createDefaultProfile('solid_returning'),
    };
  }

  it('returns status: needs_llm cleanly when no Gemini API key is in RAM', async () => {
    const res = await executeSemanticSteer(
      { kind: 'text', transcript: 'My left hand is cramping, give me light bowing' },
      makeCtx(),
      createDefaultLlmConfig(),
    );

    expect(res.status).toBe('needs_llm');
    expect(res.shouldAdvance).toBe(false);
    expect(res.transcript).toBe('My left hand is cramping, give me light bowing');
  });

  it('routes Gemini native audio clip inlineData, injects Practice Notes, and parses holistic rewrites', async () => {
    const fetchSpy = mockFetchJson({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  transcript: 'My left hand is cramping after those Polo sixths',
                  coachingReply: 'Resting your left hand now — switching to light Kreutzer bowing in 1st–3rd position.',
                  sessionSteer: {
                    physicalState: 'left_hand_recovery',
                    avoidSkills: ['double_stops', 'double_stops_crossed', 'agility'],
                    preferSkills: ['bowing', 'arpeggios'],
                    preferredArchetypes: ['bow_detache_martele'],
                    maxPosition: 3,
                    spanScale: 0.85,
                    difficultyDelta: -0.5,
                    techniqueHints: ['light-thumb', 'bow-focused'],
                    remainingEtudes: 3,
                    summaryLabel: 'LH Recovery · Bow-Focused',
                  },
                  inferredFrictionTags: ['hand_tension'],
                  updatedShortTermNotes: '- Resting left hand after Polo sixths\n- Bow-focused Kreutzer in 1st–3rd position',
                  updatedLongTermNotes: '- Keep Polo double-stop sets concise to avoid thumb fatigue',
                  commands: ['next_etude'],
                  shouldAdvance: true,
                }),
              },
            ],
          },
        },
      ],
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const customNotes = {
      shortTermSession: '- Warming up in G major',
      recentSessions: [],
      longTermStyle: '- Enjoys Enrico Polo cantabile',
      updatedAt: '2026-12-05T07:20:00Z',
    };

    const res = await executeSemanticSteer(
      { kind: 'audio', audioBase64: 'TUVESUFfQVVESU8=', mimeType: 'audio/mp4' },
      makeCtx(),
      {
        ...createDefaultLlmConfig(),
        enabled: true,
        provider: 'gemini',
        apiKey: 'AIza-audio-key',
        model: 'gemini-2.5-flash',
        generationMode: 'steer_local',
      },
      undefined,
      customNotes,
    );

    expect(res.status).toBe('applied');
    expect(res.transcript).toContain('Polo sixths');
    expect(res.sessionSteer?.physicalState).toBe('left_hand_recovery');
    expect(res.sessionSteer?.avoidSkills).toContain('crossed_double_stops');
    expect(res.sessionSteer?.maxPosition).toBe(3);
    expect(res.inferredFrictionTags).toEqual(['hand_tension']);
    expect(res.updatedShortTermNotes).toContain('Resting left hand');
    expect(res.updatedLongTermNotes).toContain('avoid thumb fatigue');
    expect(res.shouldAdvance).toBe(true);
    expect(res.generatedEtude).toBeUndefined();

    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    const calledHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(calledUrl).not.toContain('?key=');
    expect(calledHeaders['x-goog-api-key']).toBe('AIza-audio-key');

    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sentBody.contents[0].parts[0].text).toContain('Warming up in G major');
    expect(sentBody.contents[0].parts[0].text).toContain('Enjoys Enrico Polo cantabile');
    expect(sentBody.contents[0].parts[1].inlineData).toEqual({
      mimeType: 'audio/mp4',
      data: 'TUVESUFfQVVESU8=',
    });
  });

  it('supports full_ai mode with Gemini by composing a validated Etude after semantic steer', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        transcript: 'Give me lyrical Kreutzer shifting in D major',
                        coachingReply: 'Composing a cantabile D major Kreutzer shifting miniature for you.',
                        sessionSteer: {
                          physicalState: 'fresh',
                          avoidSkills: [],
                          preferSkills: ['shifting'],
                          preferredArchetypes: ['shift_same_finger'],
                          difficultyDelta: 0,
                          preferredStyle: 'kreutzer',
                          preferredKey: 'D',
                          techniqueHints: ['cantabile'],
                          remainingEtudes: 2,
                          summaryLabel: 'Kreutzer Shifting · D',
                        },
                        nextRequestOverrides: {
                          skillId: 'shifting',
                          keySignature: 'D',
                          style: 'kreutzer',
                        },
                        inferredFrictionTags: [],
                        commands: ['next_etude'],
                        shouldAdvance: true,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      title: 'Cantabile Shifting Study in D',
                      style: 'kreutzer',
                      skillId: 'shifting',
                      difficulty: 5.0,
                      keySignature: 'D',
                      timeSignature: { beats: 4, beatValue: 4 },
                      tempoBpm: 80,
                      tempoMarking: 'Andante espressivo',
                      coachingNote: 'Release thumb lightly on the 1st-to-3rd position glide.',
                      measures: [
                        {
                          harmony: 'I',
                          events: [
                            { duration: 'h', pitches: [{ vexKey: 'd/4', string: 'D', finger: 0 }], bowing: 'down' },
                            { duration: 'h', pitches: [{ vexKey: 'f#/4', string: 'D', finger: 2 }], bowing: 'up' },
                          ],
                        },
                        {
                          harmony: 'I',
                          events: [
                            { duration: 'h', pitches: [{ vexKey: 'a/4', string: 'A', finger: 0 }], bowing: 'down' },
                            { duration: 'h', pitches: [{ vexKey: 'd/5', string: 'A', finger: 3 }], bowing: 'up' },
                          ],
                        },
                      ],
                      slurs: [],
                      hairpins: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const res = await executeSemanticSteer(
      { kind: 'text', transcript: 'Give me lyrical Kreutzer shifting in D major' },
      makeCtx(),
      {
        ...createDefaultLlmConfig(),
        enabled: true,
        provider: 'gemini',
        apiKey: 'AIza-test',
        model: 'gemini-2.5-flash',
        generationMode: 'full_ai',
      },
    );

    expect(callCount).toBe(2);
    expect(res.status).toBe('applied');
    expect(res.generatedEtude).toBeDefined();
    expect(res.generatedEtude?.source).toBe('llm');
    expect(res.generatedEtude?.llmMeta?.provider).toBe('gemini');
    expect(res.generatedEtude?.keySignature).toBe('D');
  });

  it('sanitizes clear_steer and clamps profileAdjustments in parseSemanticSteerResponse', () => {
    const res = parseSemanticSteerResponse(
      {
        transcript: 'I feel fresh again, clear restrictions',
        coachingReply: 'Cleared active constraints — back to Auto Musical Mix.',
        clearSteer: true,
        sessionSteer: null,
        profileAdjustments: [{ skillId: 'double_stops', ratingDelta: 4.5, reason: 'huge jump' }],
        commands: ['clear_steer'],
        shouldAdvance: false,
      },
      'fallback',
      makeCtx(),
    );

    expect(res.status).toBe('applied');
    expect(res.sessionSteer).toBeNull();
    expect(res.commands).toContain('clear_steer');
    expect(res.profileAdjustments?.[0].ratingDelta).toBe(1.0);
  });
});

/* ============================================================================
 * 6. Dynamic Full-Page 13" Bar Count Tests (16–32 bars on tablet/desktop)
 * ========================================================================== */

describe('adaptive.ts — computePageFitMeasureCount & full 13" page density', () => {
  const ipadPortrait = { width: 1024, height: 1366, preset: 'ipad13-portrait' as const, notationScale: 100 };
  const ipadLandscape = { width: 1366, height: 1024, preset: 'ipad13-landscape' as const, notationScale: 100 };
  const desktopWide = { width: 1440, height: 900, preset: 'desktop-wide' as const, notationScale: 100 };
  const compactPhone = { width: 390, height: 844, preset: 'compact' as const, notationScale: 100 };
  const meter44 = { beats: 4, beatValue: 4 };

  it('gives legible stand-distance page counts: dense 16ths 12–16 bars, medium 8ths 16–20, spacious Polo 20–24 on 13" iPad', () => {
    const densePortrait = computePageFitMeasureCount('bowing', 'bow_kreutzer2_perms', meter44, ipadPortrait);
    const poloPortrait = computePageFitMeasureCount('double_stops', 'polo_cantabile_sixths', meter44, ipadPortrait);
    const crossedPortrait = computePageFitMeasureCount('crossed_double_stops', 'cds_sixths_swap', meter44, ipadPortrait);

    expect(densePortrait).toBeGreaterThanOrEqual(12);
    expect(densePortrait).toBeLessThanOrEqual(16);
    expect(poloPortrait).toBeGreaterThanOrEqual(20);
    expect(poloPortrait).toBeLessThanOrEqual(24);
    expect(crossedPortrait).toBeGreaterThanOrEqual(20);
    expect(poloPortrait).toBeGreaterThan(densePortrait);

    const denseLandscape = computePageFitMeasureCount('bowing', 'bow_spiccato', meter44, ipadLandscape);
    const poloLandscape = computePageFitMeasureCount('double_stops', 'polo_cantabile_thirds', meter44, ipadLandscape);
    expect(denseLandscape).toBeGreaterThanOrEqual(12);
    expect(denseLandscape).toBeLessThanOrEqual(16);
    expect(poloLandscape).toBeGreaterThanOrEqual(20);
    expect(poloLandscape).toBeLessThanOrEqual(24);
    expect(poloLandscape).toBeGreaterThan(denseLandscape);
  });

  it('never returns 8-bar snippets on tablet/desktop and produces equal or more bars on 13" iPad Portrait than Compact', () => {
    const cases: Array<[Parameters<typeof computePageFitMeasureCount>[0], string]> = [
      ['bowing', 'bow_kreutzer2_perms'],
      ['agility', 'agil_chromatic'],
      ['arpeggios', 'arp_kreutzer_12'],
      ['shifting', 'shift_same_finger'],
      ['bowing', 'bow_detache_martele'],
      ['arpeggios', 'arp_triad_3_4str'],
      ['double_stops', 'polo_cantabile_sixths'],
      ['crossed_double_stops', 'cds_thirds_interlock'],
    ];

    for (const [skill, archetypeId] of cases) {
      const portraitBars = computePageFitMeasureCount(skill, archetypeId, meter44, ipadPortrait);
      const landscapeBars = computePageFitMeasureCount(skill, archetypeId, meter44, ipadLandscape);
      const compactBars = computePageFitMeasureCount(skill, archetypeId, meter44, compactPhone);
      expect(portraitBars).toBeGreaterThanOrEqual(compactBars);
      expect(portraitBars).toBeGreaterThanOrEqual(12);
      expect(landscapeBars).toBeGreaterThanOrEqual(12);
      expect(portraitBars % 4).toBe(0);
      expect(compactBars % 4).toBe(0);
      expect(compactBars).toBeGreaterThanOrEqual(12);
      expect(portraitBars).toBeLessThanOrEqual(24);
    }
  });

  it('caps medium 8ths at 16–20 bars and respects notationScale', () => {
    const dense92 = computePageFitMeasureCount('bowing', 'bow_bariolage', meter44, {
      ...ipadPortrait,
      notationScale: 92,
    });
    const dense112 = computePageFitMeasureCount('bowing', 'bow_bariolage', meter44, {
      ...ipadPortrait,
      notationScale: 112,
    });
    expect(dense92).toBeLessThanOrEqual(16);
    expect(dense112).toBeLessThanOrEqual(dense92);

    const shiftingLandscape = computePageFitMeasureCount('shifting', 'shift_old_finger', meter44, desktopWide);
    const shiftingPortrait = computePageFitMeasureCount('shifting', 'shift_old_finger', meter44, ipadPortrait);
    const shiftingCompact = computePageFitMeasureCount('shifting', 'shift_old_finger', meter44, compactPhone);
    expect(shiftingLandscape).toBeGreaterThanOrEqual(16);
    expect(shiftingLandscape).toBeLessThanOrEqual(20);
    expect(shiftingPortrait).toBeGreaterThanOrEqual(16);
    expect(shiftingPortrait).toBeLessThanOrEqual(20);
    expect(shiftingCompact).toBe(12);

    const polo92 = computePageFitMeasureCount('crossed_double_stops', 'cds_sixths_swap', meter44, {
      ...ipadLandscape,
      notationScale: 92,
    });
    const polo112 = computePageFitMeasureCount('crossed_double_stops', 'cds_sixths_swap', meter44, {
      ...ipadLandscape,
      notationScale: 112,
    });
    expect(polo112).toBeLessThanOrEqual(polo92);
  });

  it('wires computePageFitMeasureCount into selectNextWorkoutPlan unless barCount is explicitly forced', () => {
    const profile = createDefaultProfile('solid_returning');
    const session = { ...createInitialSession(), physicalState: 'fresh' as const };

    const poloPlan = selectNextWorkoutPlan(profile, session, {
      skillId: 'crossed_double_stops',
      archetypeId: 'cds_sixths_swap',
      viewport: ipadPortrait,
      seed: 101,
    });
    expect(poloPlan.barCount).toBeGreaterThanOrEqual(20);
    expect(poloPlan.barCount).toBeLessThanOrEqual(24);

    const densePlan = selectNextWorkoutPlan(profile, session, {
      skillId: 'bowing',
      archetypeId: 'bow_kreutzer2_perms',
      viewport: ipadPortrait,
      seed: 101,
    });
    expect(densePlan.barCount).toBeGreaterThanOrEqual(12);
    expect(densePlan.barCount).toBeLessThanOrEqual(16);
    expect(poloPlan.barCount).toBeGreaterThan(densePlan.barCount);

    const forcedPlan = selectNextWorkoutPlan(profile, session, {
      skillId: 'crossed_double_stops',
      archetypeId: 'cds_sixths_swap',
      viewport: ipadPortrait,
      barCount: 8,
      seed: 101,
    });
    expect(forcedPlan.barCount).toBe(8);
  });
});

/* ============================================================================
 * 7. AGY Harness Mode (Zero API Key) Persistence, Sanitization & Bridge Tests
 * ========================================================================== */

describe('AGY Harness Mode (Zero API Key) — persistence, sanitization & bridge routing', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    installMockLocalStorage();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('persists provider: agy_harness cleanly, strips apiKey, and enables zero-key readiness', () => {
    const geminiDefault = createDefaultLlmConfig();
    expect(geminiDefault.provider).toBe('gemini');
    expect(isLlmReady(geminiDefault)).toBe(false);

    const agyCfg: LlmProviderConfig = {
      ...geminiDefault,
      provider: 'agy_harness',
      enabled: true,
      apiKey: 'should-never-persist',
    };
    saveLlmConfig(agyCfg);

    const rawSaved = localStorage.getItem(LLM_CONFIG_STORAGE_KEY) ?? '';
    expect(rawSaved).toContain('"provider":"agy_harness"');
    expect(rawSaved).not.toContain('should-never-persist');
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(rawSaved), 'apiKey')).toBe(false);

    const loaded = loadLlmConfig();
    expect(loaded.provider).toBe('agy_harness');
    expect(loaded.enabled).toBe(true);
    expect(loaded.apiKey).toBe('');
    expect(isLlmReady(loaded)).toBe(true);

    // Invalid providers still sanitize back to gemini
    localStorage.setItem(
      LLM_CONFIG_STORAGE_KEY,
      JSON.stringify({ provider: 'unknown_provider', enabled: true, apiKey: 'leak' }),
    );
    const sanitized = loadLlmConfig();
    expect(sanitized.provider).toBe('gemini');
    expect(sanitized.enabled).toBe(false);
    expect(sanitized.apiKey).toBe('');
    expect(isLlmReady(sanitized)).toBe(false);
  });

  it('probes ./__agy/health accurately (true when bridge is live, false on 404/network error)', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === './__agy/health') {
        return new Response(JSON.stringify({ ok: true, mode: 'agy-harness' }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    expect(await probeAgyHarness(1500)).toBe(true);

    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch;
    expect(await probeAgyHarness(1500)).toBe(false);

    globalThis.fetch = vi.fn(async () => {
      throw new Error('Network error');
    }) as unknown as typeof fetch;
    expect(await probeAgyHarness(1500)).toBe(false);
  });

  it('routes generateLlmEtude, pickClassicWithGemini, and executeSemanticSteer through ./__agy/request + polling with zero API key', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const agyConfig: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      provider: 'agy_harness',
      enabled: true,
      apiKey: '',
    };

    const requests: Array<{ kind: string; id: string }> = [];
    const pollCounts = new Map<string, number>();

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === './__agy/request') {
        const body = JSON.parse(String(init?.body)) as { kind: string };
        const id = `req_${requests.length + 1}`;
        requests.push({ kind: body.kind, id });
        return new Response(JSON.stringify({ id, status: 'pending' }), { status: 200 });
      }
      if (url.startsWith('./__agy/response/')) {
        const id = url.slice('./__agy/response/'.length);
        const seen = (pollCounts.get(id) ?? 0) + 1;
        pollCounts.set(id, seen);
        if (seen === 1) {
          return new Response(JSON.stringify({ status: 'pending' }), { status: 202 });
        }
        const entry = requests.find((r) => r.id === id);
        if (entry?.kind === 'compose_etude') {
          return new Response(
            JSON.stringify({
              title: 'Lyrical Study in G Major',
              style: 'kreutzer',
              skillId: 'bowing',
              difficulty: 5.0,
              keySignature: 'G',
              timeSignature: { beats: 4, beatValue: 4 },
              tempoBpm: 92,
              tempoMarking: 'Moderato',
              coachingNote: 'Draw a supple whole bow with relaxed right wrist.',
              measures: [
                {
                  harmony: 'I',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'b/4', string: 'A', finger: 1 }], bowing: 'up' },
                  ],
                },
                {
                  harmony: 'V7',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'a/4', string: 'A', finger: 0 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'up' },
                  ],
                },
              ],
              slurs: [],
              hairpins: [],
            }),
            { status: 200 },
          );
        }
        if (entry?.kind === 'pick_classic') {
          return new Response(
            JSON.stringify({
              excerptId: 'kreutzer_02',
              bowingVariant: 'slur_2_2',
              coachingReply: 'Try Kreutzer #2 with smooth 2+2 slurs.',
            }),
            { status: 200 },
          );
        }
        if (entry?.kind === 'semantic_steer') {
          return new Response(
            JSON.stringify({
              transcript: 'Gentle bow arm warm-up',
              coachingReply: 'Easing into a relaxed bow-focused warm-up.',
              sessionSteer: {
                physicalState: 'warming_up',
                avoidSkills: [],
                preferSkills: ['bowing'],
                preferredArchetypes: [],
                difficultyDelta: -0.5,
                techniqueHints: ['detache'],
                remainingEtudes: 2,
                summaryLabel: 'Warm-Up · Bowing',
              },
              inferredFrictionTags: [],
              commands: [],
              shouldAdvance: true,
            }),
            { status: 200 },
          );
        }
      }
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    // 1. Compose Etude with zero API key
    const plan = selectNextWorkoutPlan(profile, session, { skillId: 'bowing', seed: 11 });
    const etude = await generateLlmEtude(plan, profile, agyConfig);
    expect(etude.source).toBe('llm');
    expect(etude.llmMeta?.provider).toBe('agy_harness');
    expect(etude.measures).toHaveLength(2);

    // 2. Pick Classic with zero API key
    const picked = await pickClassicWithGemini(
      [
        {
          id: 'kreutzer_02',
          composer: 'Rodolphe Kreutzer',
          workTitle: 'Etude No. 2 in C Major',
          sectionLabel: 'mm. 1-16',
          keySignature: 'C',
          skill: 'bowing',
          difficulty: 5,
          targetStrings: ['G', 'D', 'A', 'E'],
          supportsBowingVariants: true,
          barCount: 16,
          filePath: 'books/kreutzer.json',
        } as unknown as import('../referenceLibrary').ReferenceExcerptMeta,
      ],
      [],
      '',
      null,
      agyConfig,
    );
    expect(picked.excerptId).toBe('kreutzer_02');
    expect(picked.bowingVariant).toBe('slur_2_2');

    // 3. Semantic Steer with zero API key
    const steer = await executeSemanticSteer(
      { kind: 'text', transcript: 'Gentle bow arm warm-up' },
      { currentEtude: etude, activeSteer: null, profile },
      agyConfig,
      session,
    );
    expect(steer.status).toBe('applied');
    expect(steer.sessionSteer?.physicalState).toBe('warming_up');
    expect(requests.map((r) => r.kind)).toEqual(['compose_etude', 'pick_classic', 'semantic_steer']);
  });

  it('returns immediately on instant AGY prefetch status:"ready" hit without polling and sends steerKey', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const agyConfig: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      provider: 'agy_harness',
      enabled: true,
      apiKey: '',
    };
    const steerKey = computeSteerKey({
      repertoireSource: 'studio',
      focusMode: session.focusMode,
      physicalState: session.physicalState,
      comfortLevel: profile.preferences.comfortLevel,
      activeSteer: session.activeSteer,
    });
    expect(steerKey).toMatch(/^studio_auto_mix_[0-9a-f]{8}$/);

    // Steer key changes deterministically when mode, steer, or filters change
    const classicsKey = computeSteerKey({
      repertoireSource: 'classics',
      selectedClassicComposers: ['Rodolphe Kreutzer'],
      classicsFavoritesOnly: true,
    });
    expect(classicsKey).not.toBe(steerKey);

    const calledUrls: string[] = [];
    let receivedSteerKey: string | undefined;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(url);
      if (url === './__agy/request') {
        const body = JSON.parse(String(init?.body)) as { kind: string; steerKey?: string };
        receivedSteerKey = body.steerKey;
        return new Response(
          JSON.stringify({
            id: 'req_instant_1',
            status: 'ready',
            buffered: 2,
            target: 3,
            response: {
              title: 'Instant Prefetched Study in D Major',
              style: 'kreutzer',
              skillId: 'bowing',
              difficulty: 5.0,
              keySignature: 'D',
              timeSignature: { beats: 4, beatValue: 4 },
              tempoBpm: 96,
              tempoMarking: 'Allegretto',
              coachingNote: 'Keep the bow hair flat and supple across string crossings.',
              measures: [
                {
                  harmony: 'I',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'd/4', string: 'D', finger: 0 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'f#/4', string: 'D', finger: 2 }], bowing: 'up' },
                  ],
                },
                {
                  harmony: 'V7',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'a/4', string: 'A', finger: 0 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'd/4', string: 'D', finger: 0 }], bowing: 'up' },
                  ],
                },
              ],
              slurs: [],
              hairpins: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Unexpected poll', { status: 500 });
    }) as unknown as typeof fetch;

    const plan = selectNextWorkoutPlan(profile, session, { skillId: 'bowing', seed: 42 });
    const etude = await generateLlmEtude(
      plan,
      profile,
      agyConfig,
      undefined,
      session,
      '',
      undefined,
      steerKey,
    );

    expect(receivedSteerKey).toBe(steerKey);
    expect(calledUrls).toEqual(['./__agy/request']);
    expect(etude.title).toBe('Instant Prefetched Study in D Major');
    expect(etude.source).toBe('llm');
    expect(etude.measures).toHaveLength(2);
  });

  it('clearAgyPrefetch posts to ./__agy/prefetch/clear in agy_harness mode and is a no-op for Gemini BYOK', async () => {
    const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ ok: true, cleared: 3, kept: 0, target: 3 }), { status: 200 }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    // No-op in Gemini BYOK mode
    await clearAgyPrefetch('studio_auto_12345678', {
      ...createDefaultLlmConfig(),
      provider: 'gemini',
      enabled: true,
      apiKey: 'AIza-test',
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Calls bridge in AGY Harness mode
    await clearAgyPrefetch('studio_auto_12345678', {
      ...createDefaultLlmConfig(),
      provider: 'agy_harness',
      enabled: true,
      apiKey: '',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe('./__agy/prefetch/clear');
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      keepSteerKey: 'studio_auto_12345678',
    });
  });

  it('warmAgyPrefetch is a no-op outside agy_harness and posts to ./__agy/prefetch/warm in agy_harness mode', async () => {
    const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ ok: true, buffered: 0, target: 3, queued: true }), {
        status: 200,
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    // No-op in Gemini BYOK mode
    const skippedGemini = await warmAgyPrefetch(
      'compose_etude',
      'studio_auto_12345678',
      { plan: { skillId: 'bowing' } },
      { ...createDefaultLlmConfig(), provider: 'gemini', enabled: true, apiKey: 'AIza-test' },
    );
    expect(skippedGemini).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // No-op when config is null
    expect(await warmAgyPrefetch('pick_classic', 'classics_auto_12345678', {}, null)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Calls ./__agy/prefetch/warm in AGY Harness mode
    const warmed = await warmAgyPrefetch(
      'pick_classic',
      'classics_auto_12345678',
      { candidates: [{ id: 'kreutzer_02' }] },
      { ...createDefaultLlmConfig(), provider: 'agy_harness', enabled: true, apiKey: '' },
      3,
    );
    expect(warmed).toEqual({ ok: true, buffered: 0, target: 3, queued: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe('./__agy/prefetch/warm');
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      kind: 'pick_classic',
      steerKey: 'classics_auto_12345678',
      target: 3,
      payload: { candidates: [{ id: 'kreutzer_02' }] },
    });
  });

  it('computeSteerKey isolates studio vs classics and keeps studio key stable when classic-only filters change', () => {
    const studioAll = computeSteerKey({
      repertoireSource: 'studio',
      focusMode: 'auto_mix',
      physicalState: 'fresh',
      selectedClassicComposers: ['Rodolphe Kreutzer'],
      classicsFavoritesOnly: false,
    });
    const studioFiltered = computeSteerKey({
      repertoireSource: 'studio',
      focusMode: 'auto_mix',
      physicalState: 'fresh',
      selectedClassicComposers: ['Enrico Polo'],
      classicsFavoritesOnly: true,
    });
    const classicAll = computeSteerKey({
      repertoireSource: 'classics',
      focusMode: 'auto_mix',
      physicalState: 'fresh',
      selectedClassicComposers: ['Rodolphe Kreutzer'],
      classicsFavoritesOnly: false,
    });
    const classicFavs = computeSteerKey({
      repertoireSource: 'classics',
      focusMode: 'auto_mix',
      physicalState: 'fresh',
      selectedClassicComposers: ['Rodolphe Kreutzer'],
      classicsFavoritesOnly: true,
    });

    expect(studioAll).toBe(studioFiltered);
    expect(studioAll).not.toBe(classicAll);
    expect(classicAll).not.toBe(classicFavs);
  });

  it('clearAgyPrefetch supports keepSteerKeys array and preserves (kind, steerKey) isolation across studio & classics requests', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const agyConfig: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      provider: 'agy_harness',
      enabled: true,
      apiKey: '',
    };

    const studioKey = computeSteerKey({ repertoireSource: 'studio', focusMode: session.focusMode });
    const classicKey = computeSteerKey({ repertoireSource: 'classics', focusMode: session.focusMode });

    const seenClearBodies: unknown[] = [];
    const seenRequestPairs: Array<{ kind: string; steerKey?: string }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url === './__agy/prefetch/clear') {
        seenClearBodies.push(body);
        return new Response(JSON.stringify({ ok: true, cleared: 1, kept: 4, target: 3 }), {
          status: 200,
        });
      }
      if (url === './__agy/request') {
        const kind = String(body.kind);
        const steerKey = typeof body.steerKey === 'string' ? body.steerKey : undefined;
        seenRequestPairs.push({ kind, steerKey });
        if (kind === 'pick_classic') {
          return new Response(
            JSON.stringify({
              id: 'instant_classic_1',
              status: 'ready',
              buffered: 2,
              target: 3,
              response: {
                excerptId: 'kreutzer_02',
                bowingVariant: 'slur_2_2',
                coachingReply: 'Instant prefetched Kreutzer #2.',
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            id: 'instant_studio_1',
            status: 'ready',
            buffered: 2,
            target: 3,
            response: {
              title: 'Instant Prefetched Studio Study',
              style: 'kreutzer',
              skillId: 'bowing',
              difficulty: 5.0,
              keySignature: 'G',
              timeSignature: { beats: 4, beatValue: 4 },
              tempoBpm: 92,
              tempoMarking: 'Moderato',
              coachingNote: 'Smooth bow distribution.',
              measures: [
                {
                  harmony: 'I',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'b/4', string: 'A', finger: 1 }], bowing: 'up' },
                  ],
                },
                {
                  harmony: 'V7',
                  events: [
                    { duration: 'h', pitches: [{ vexKey: 'a/4', string: 'A', finger: 0 }], bowing: 'down' },
                    { duration: 'h', pitches: [{ vexKey: 'g/4', string: 'D', finger: 3 }], bowing: 'up' },
                  ],
                },
              ],
              slurs: [],
              hairpins: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    await clearAgyPrefetch([studioKey, classicKey], agyConfig);
    expect(seenClearBodies).toEqual([{ keepSteerKeys: [studioKey, classicKey] }]);

    const classicPick = await pickClassicWithGemini(
      [
        {
          id: 'kreutzer_02',
          composer: 'Rodolphe Kreutzer',
          workTitle: 'Etude No. 2 in C Major',
          sectionLabel: 'mm. 1-16',
          keySignature: 'C',
          skill: 'bowing',
          difficulty: 5,
          targetStrings: ['G', 'D', 'A', 'E'],
          supportsBowingVariants: true,
          barCount: 16,
          filePath: 'books/kreutzer.json',
        } as unknown as import('../referenceLibrary').ReferenceExcerptMeta,
      ],
      [],
      '',
      null,
      agyConfig,
      { steerKey: classicKey },
    );
    expect(classicPick.excerptId).toBe('kreutzer_02');

    const plan = selectNextWorkoutPlan(profile, session, { skillId: 'bowing', seed: 7 });
    const studioEtude = await generateLlmEtude(
      plan,
      profile,
      agyConfig,
      undefined,
      session,
      '',
      undefined,
      studioKey,
    );
    expect(studioEtude.title).toBe('Instant Prefetched Studio Study');
    expect(seenRequestPairs).toEqual([
      { kind: 'pick_classic', steerKey: classicKey },
      { kind: 'compose_etude', steerKey: studioKey },
    ]);
  });
});

describe('Prompt Hillclimb Regressions (Steer Preservation & Validator-Aligned Composer Bounds)', () => {
  it('preserves existing activeSteer when clearSteer is false and sessionSteer is null on UI-only commands', () => {
    const profile = createDefaultProfile('solid_returning');
    const existingSteer = {
      physicalState: 'left_hand_recovery' as const,
      avoidSkills: ['double_stops', 'crossed_double_stops'] as import('../../types/etude').SkillId[],
      preferSkills: ['bowing'] as import('../../types/etude').SkillId[],
      preferredArchetypes: [],
      maxPosition: 3,
      spanScale: 0.85,
      difficultyDelta: -1.5,
      techniqueHints: ['light-thumb'],
      remainingEtudes: 2,
      summaryLabel: 'LH Recovery · Bow-Focused',
      updatedAt: '2026-12-07T00:00:00Z',
    };

    const uiOnly = parseSemanticSteerResponse(
      {
        transcript: 'Hide the fingerings please',
        coachingReply: 'Fingerings hidden — keep that relaxed thumb!',
        clearSteer: false,
        sessionSteer: null,
        commands: ['hide_fingerings'],
        shouldAdvance: false,
      },
      'Hide the fingerings please',
      { currentEtude: null, profile, activeSteer: existingSteer },
    );
    expect(uiOnly.status).toBe('applied');
    expect(uiOnly.shouldAdvance).toBe(false);
    expect(uiOnly.commands).toEqual(['hide_fingerings']);
    expect(uiOnly.sessionSteer?.physicalState).toBe('left_hand_recovery');
    expect(uiOnly.sessionSteer?.maxPosition).toBe(3);

    const explicitClear = parseSemanticSteerResponse(
      {
        transcript: 'Hand feels fresh again',
        coachingReply: 'Cleared recovery mode — back to full Auto Mix.',
        clearSteer: true,
        sessionSteer: null,
        commands: ['clear_steer'],
        shouldAdvance: true,
      },
      'Hand feels fresh again',
      { currentEtude: null, profile, activeSteer: existingSteer },
    );
    expect(explicitClear.sessionSteer).toBeNull();
    expect(explicitClear.commands).toContain('clear_steer');
  });

  it('injects exact validator-aligned max position, double-stop intervals, and slur budget into composer prompts', async () => {
    const { buildComposeEtudeAgyPayload } = await import('../llmClient');
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const plan = selectNextWorkoutPlan(profile, session, {
      skillId: 'shifting',
      keySignature: 'A',
      barCount: 8,
    });
    plan.targetLevel = 4.25;
    plan.maxPosition = 5; // Higher than L4 validator cap of 4

    const payload = buildComposeEtudeAgyPayload(plan, profile, 'Smooth shifts', session, '');
    const userPrompt = String(payload.userPrompt);
    const systemPrompt = String(payload.systemPrompt);

    expect(userPrompt).toContain('Hard Max Position: 4');
    expect(userPrompt).toContain('Bow Slur Budget:');
    expect(userPrompt).toContain('Double-Stop Rule:');
    expect(systemPrompt).toContain('POLO VOICE-LEADING LAW');
    expect(systemPrompt).toContain('DOUBLE-STOP FINGER SPAN & SIGN LAW');
  });

  it('gates AGY readiness on agyHarnessAvailable, honors preferredBarCount, hashes favoriteIds, and compacts Classic bookmarks', async () => {
    const { computeSteerKey } = await import('../llmClient');
    const { isSameBookmarkTarget } = await import('../storage');

    const agyCfg: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      provider: 'agy_harness',
      enabled: true,
    };
    expect(isLlmReady(agyCfg)).toBe(true);
    expect(isLlmReady(agyCfg, { agyHarnessAvailable: false })).toBe(false);
    expect(isLlmReady(agyCfg, { agyHarnessAvailable: true })).toBe(true);

    let profile = createDefaultProfile('solid_returning');
    expect(profile.preferences.preferredBarCount).toBe('auto');
    const session = createInitialSession();
    const overrideProfile = {
      ...profile,
      preferences: { ...profile.preferences, preferredBarCount: 8 as const },
    };
    const plan = selectNextWorkoutPlan(overrideProfile, session, {
      viewport: { width: 1024, height: 1366 },
    });
    expect(plan.barCount).toBe(8);

    const keyA = computeSteerKey({
      repertoireSource: 'classics',
      classicsFavoritesOnly: true,
      favoriteIds: ['kreutzer_02'],
    });
    const keyB = computeSteerKey({
      repertoireSource: 'classics',
      classicsFavoritesOnly: true,
      favoriteIds: ['kreutzer_02', 'polo_01'],
    });
    expect(keyA).not.toBe(keyB);

    const keyStudioAuto = computeSteerKey({
      repertoireSource: 'studio',
      preferredBarCount: 'auto',
    });
    const keyStudio8 = computeSteerKey({
      repertoireSource: 'studio',
      preferredBarCount: 8,
    });
    expect(keyStudioAuto).not.toBe(keyStudio8);

    // Classic bookmarks match across slice offsets and persist compactly with empty measures
    const refSlice = makeSampleEtude({ id: 'ref_kreutzer_02@16', source: 'reference' });
    expect(isSameBookmarkTarget('ref_kreutzer_02@16', 'ref_kreutzer_02')).toBe(true);
    profile = toggleBookmark(profile, refSlice);
    expect(profile.bookmarks).toHaveLength(1);

    const reloaded = loadProfile();
    expect(reloaded.bookmarks).toHaveLength(1);
    expect(reloaded.bookmarks[0].etude.id).toBe('ref_kreutzer_02@16');
    expect(reloaded.bookmarks[0].etude.source).toBe('reference');
    expect(reloaded.bookmarks[0].etude.measures).toEqual([]);

    // Toggling the bar-0 slice unbookmarks the same work
    profile = toggleBookmark(reloaded, makeSampleEtude({ id: 'ref_kreutzer_02', source: 'reference' }));
    expect(profile.bookmarks).toHaveLength(0);
  });
});

describe('Studio Generator Overhaul — Compact Bar DSL, Gemini Controls, Retry Gate & Adaptive Memory Loop', () => {
  it('feeds semantic steer inferredFrictionTags into mastery tallies, decays on completion, and logs served history for buildPlayerMemoryBrief', () => {
    let profile = createDefaultProfile('solid_returning');
    let session = createInitialSession();

    // Before any activity, brief reports no completed studies and no sensitivities
    const initialBrief = buildPlayerMemoryBrief(profile, session);
    expect(initialBrief).toContain('no completed etudes yet');
    expect(initialBrief).toContain('none flagged yet');

    // Steer reports hand_tension while on bowing -> boosts bowing AND propagates to double_stops / crossed_double_stops
    profile = applySteerFrictionTags(profile, 'bowing', ['hand_tension', 'intonation']);
    expect(profile.mastery.bowing.frictionTallies.hand_tension).toBeGreaterThanOrEqual(0.45);
    expect(profile.mastery.double_stops.frictionTallies.hand_tension).toBeGreaterThanOrEqual(0.45);
    expect(profile.mastery.crossed_double_stops.frictionTallies.hand_tension).toBeGreaterThanOrEqual(0.45);

    const planWithTension = selectNextWorkoutPlan(profile, session, { skillId: 'double_stops', seed: 11 });
    expect(planWithTension.recentFrictionTags).toContain('hand_tension');
    expect(planWithTension.maxPosition).toBeLessThanOrEqual(3);
    expect(planWithTension.spanScale).toBeLessThanOrEqual(0.85);

    // Completing distinct studies appends compact history and gently decays practiced-skill tallies
    const prevTension = profile.mastery.bowing.frictionTallies.hand_tension;
    const etude1 = makeSampleEtude({ id: 'studio_1', title: 'Crisp Bowing in G', skillId: 'bowing', keySignature: 'G' });
    const step1 = recordEtudeServed(profile, session, etude1);
    profile = step1.profile;
    session = step1.session;

    expect(profile.history).toHaveLength(1);
    expect(profile.history[0].etudeId).toBe('studio_1');
    expect(profile.mastery.bowing.frictionTallies.hand_tension).toBeLessThan(prevTension);

    const updatedBrief = buildPlayerMemoryBrief(profile, session);
    expect(updatedBrief).not.toContain('no completed etudes yet');
    expect(updatedBrief).not.toContain('none flagged yet');
    expect(updatedBrief).toContain('hand_tension');
    expect(updatedBrief).toContain('Bowing');
  });

  it('composes via plan-first Compact Bar DSL with Gemini responseSchema, thinkingBudget, thought-part filtering, and Classics exemplars', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const plan = selectNextWorkoutPlan(profile, session, {
      skillId: 'bowing',
      keySignature: 'D',
      barCount: 8,
      seed: 42,
    });
    plan.timeSignature = { beats: 4, beatValue: 4 };
    const config: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      enabled: true,
      provider: 'gemini',
      apiKey: 'AIza-test-key',
      model: 'gemini-2.5-flash',
    };

    const capturedBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedBodies.push(body);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Planning an 8-bar D major bowing study with I-IV-V7-I...' },
                  {
                    text: JSON.stringify({
                      blueprint: {
                        form: '8-bar sentence (4+4)',
                        chordProgression: ['I', 'V6/5', 'I', 'IV', 'ii6', 'I6/4', 'V7', 'I'],
                        motif: '2-slurred + 2-detached eighth-note wave',
                        climaxBar: 6,
                        shiftPlan: 'I -> III in bar 5 -> I in bar 7',
                      },
                      keySignature: 'D',
                      timeSignature: { beats: 4, beatValue: 4 },
                      tempoBpm: 92,
                      tempoMarking: 'Allegro moderato',
                      bars: [
                        'I | !mf dn (D4:2 F#4:2) A4:2. D5:2. (C#5:2 B4:2) A4:2. G4:2.',
                        'V6/5 | (F#4:2 E4:2) G4:2. B4:2. (A4:2 G4:2) F#4:2. E4:2.',
                        'I | (D4:2 A4:2) F#4:2. D5:2. (B4:2 A4:2) G4:2. F#4:2.',
                        'IV | [cresc] (G4:2 B4:2) D5:2. G5:2. (F#5:2 E5:2) D5:2. B4:2.',
                        'ii6 | [III] (E5:2@A2 D5:2@A1) C#5:2. B4:2. (A4:2 G4:2) F#4:2. E4:2.',
                        'I6/4 | !f (D5:2 F#5:2) A5:2. G5:2. [/cresc] (F#5:2 E5:2) D5:2. C#5:2.',
                        'V7 | [dim] (B4:2 A4:2) G4:2. E4:2. (F#4:2 G4:2) A4:2. C#5:2. [/dim]',
                        'I | !mf (D5:4 A4:4) D4:8-',
                      ],
                      title: 'Morning Bowing Wave in D Major',
                      subtitle: 'Balanced 2+2 legato and crisp détaché',
                      coachingNote: 'Keep the elbow level anticipating each D-to-A string crossing.',
                      practiceFocus: ['2+2 bow division', 'Clean string crossings'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const etude = await generateLlmEtude(
      plan,
      profile,
      config,
      'Crisp morning warm-up',
      session,
      '',
      undefined,
      undefined,
      { recentStudioNotes: ['"Velvet Arpeggio in G Major" (arpeggios, G, 4/4)'] },
    );

    expect(capturedBodies).toHaveLength(1);
    const genCfg = capturedBodies[0].generationConfig as Record<string, unknown>;
    expect(genCfg.responseSchema).toBeDefined();
    expect(genCfg.thinkingConfig).toEqual({ thinkingBudget: 1024 });
    expect(genCfg.maxOutputTokens).toBe(10_240);

    // User prompt includes Classics exemplar section + recent studio anti-repetition notes
    const userText = String(
      (((capturedBodies[0].contents as Array<Record<string, unknown>>)[0].parts as Array<Record<string, unknown>>)[0].text),
    );
    expect(userText).toContain('IDIOMATIC VIOLIN TEXTURE REFERENCE');
    expect(userText).toContain('Velvet Arpeggio in G Major');

    // Hydrated etude preserves explicit DSL fingerings, blueprint, and metadata
    expect(etude.measures).toHaveLength(8);
    expect(etude.blueprint?.form).toBe('8-bar sentence (4+4)');
    expect(etude.llmMeta?.format).toBe('compact_dsl');
    expect(etude.llmMeta?.destructiveRepairCount).toBe(0);
    expect(etude.measures[4].events[0].pitches[0]).toMatchObject({ string: 'A', finger: 2 });
  });

  it('retries cleanly when Attempt 1 fails Pass-6 bar-count gate and falls back if Gemini returns HTTP 400 for thinkingConfig', async () => {
    const profile = createDefaultProfile('solid_returning');
    const session = createInitialSession();
    const plan = selectNextWorkoutPlan(profile, session, {
      skillId: 'bowing',
      keySignature: 'G',
      barCount: 8,
      seed: 99,
    });
    plan.timeSignature = { beats: 4, beatValue: 4 };
    const config: LlmProviderConfig = {
      ...createDefaultLlmConfig(),
      enabled: true,
      provider: 'gemini',
      apiKey: 'AIza-test-key',
      model: 'gemini-2.5-flash',
    };

    const good8Bars = [
      'I | !mf dn G4:4 B4:4 D5:4 B4:4',
      'V6/5 | F#4:4 A4:4 C5:4 A4:4',
      'I | G4:4 D5:4 B4:4 G4:4',
      'IV | C5:4 E5:4 D5:4 C5:4',
      'ii | A4:4 C5:4 E5:4 C5:4',
      'I6/4 | !f B4:4 D5:4 G5:4 D5:4',
      'V7 | C5:4 A4:4 F#4:4 A4:4',
      'I | !mf G4:8 G3:8-',
    ];

    let fetchCount = 0;
    globalThis.fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      fetchCount += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const genCfg = body.generationConfig as Record<string, unknown>;

      // Call 1: Simulate HTTP 400 when thinkingConfig is rejected by a model -> client retries without it
      if (fetchCount === 1 && genCfg.thinkingConfig) {
        return new Response(
          JSON.stringify({ error: { message: 'Unknown name "thinkingConfig"' } }),
          { status: 400 },
        );
      }

      // Call 2 (Attempt 1 fallback): Return wrong bar count (only 4 bars instead of 8) -> triggers corrective Attempt 2
      if (fetchCount === 2) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        keySignature: 'G',
                        timeSignature: { beats: 4, beatValue: 4 },
                        tempoBpm: 92,
                        bars: good8Bars.slice(0, 4),
                        title: 'Too Short Draft',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      // Call 3 (Attempt 2 corrective retry): Return full clean 8 bars
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      keySignature: 'G',
                      timeSignature: { beats: 4, beatValue: 4 },
                      tempoBpm: 92,
                      bars: good8Bars,
                      title: 'Complete Eight-Bar Study in G Major',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const etude = await generateLlmEtude(plan, profile, config, undefined, session, '', undefined, undefined, {
      skipExemplars: true,
    });

    expect(fetchCount).toBe(3);
    expect(etude.measures).toHaveLength(8);
    expect(etude.title).toBe('Complete Eight-Bar Study in G Major');
  });
});




