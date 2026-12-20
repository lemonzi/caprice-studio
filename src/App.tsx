import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Mic,
  Minimize2,
  Square,
} from 'lucide-react';
import { ActionDock } from './components/ActionDock';
import {
  AiComposerDrawer,
  type AiDrawerTab,
} from './components/AiComposerDrawer';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ScoreStage } from './components/ScoreStage';
import { StandDisplayPopover } from './components/StandDisplayPopover';
import { TopBar } from './components/TopBar';
import {
  type SteerConfirmationBanner,
  VoiceSteerOverlay,
} from './components/VoiceSteerOverlay';
import { WorkoutMixDrawer } from './components/WorkoutMixDrawer';
import {
  appendSteerLog,
  applyComfortLevel,
  applyManualFocusMode,
  applyManualPhysicalState,
  applySteerFrictionTags,
  applySteerProfileAdjustments,
  applySteerToSession,
  createInitialSession,
  recordEtudeServed,
  selectNextWorkoutPlan,
} from './engine/adaptive';
import {
  applyHolisticNoteUpdates,
  clearShortTermSessionNotes,
  importPracticeNotesMd,
  JOURNAL_FILENAME,
  loadPracticeNotes,
  type PracticeNotes,
  resetPracticeNotes,
  savePracticeNotes,
  serializePracticeNotesMd,
} from './engine/journal';
import {
  buildComposeEtudeAgyPayload,
  buildPickClassicAgyPayload,
  clearAgyPrefetch,
  computeSteerKey,
  fetchAvailableModels,
  GEMINI_DEFAULT_MODEL,
  generateLlmEtude,
  isLlmReady,
  pickClassicWithGemini,
  PREFETCH_TARGET,
  probeAgyHarness,
  testLlmConnection,
  warmAgyPrefetch,
} from './engine/llmClient';
import {
  getBookmarkedReferenceIds,
  getReferenceComposers,
  getReferenceExcerpts,
  initReferenceLibrary,
  isReferenceEtude,
  loadReferenceEtude,
  normalizeReferenceId,
  parseReferenceId,
  resolveClassicCandidates,
  selectRandomReferenceEtudeAsync,
  type ViewportDimensions,
} from './engine/referenceLibrary';
import { executeSemanticSteer } from './engine/steer';
import {
  exportProfileJson,
  importProfileJson,
  isSameBookmarkTarget,
  loadLlmConfig,
  loadProfile,
  resetProfile,
  saveLlmConfig,
  saveProfile,
  toggleBookmark,
} from './engine/storage';
import { validateAndRepairEtude } from './engine/validator';
import { useVoiceSteer } from './hooks/useVoiceSteer';
import type {
  ComfortLevel,
  Etude,
  GenerationRequest,
  LlmProviderConfig,
  PhysicalState,
  PlayerPreferences,
  PlayerProfile,
  RenderOptions,
  RepertoireSourceMode,
  SessionState,
  StandTheme,
  SteerInput,
  SteerLogEntry,
  WorkoutFocusMode,
} from './types/etude';

const THEME_META_COLOR: Record<StandTheme, string> = {
  sheet: '#F2EDE2',
  stage: '#1C1A17',
  crisp: '#F3F3F1',
};

function getCurrentViewport(): ViewportDimensions {
  if (typeof window === 'undefined') {
    return { width: 1308, height: 761 };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

function getViewportLayoutBucket(vp: ViewportDimensions): 'compact' | 'portrait' | 'landscape' {
  if (vp.width < 700 || vp.height < 650) return 'compact';
  return vp.height > vp.width ? 'portrait' : 'landscape';
}

interface PendingSteerState {
  input: SteerInput;
  source: 'voice_audio' | 'voice_speech_api' | 'text';
  previewText: string;
}

interface SteerUndoSnapshot {
  profile: PlayerProfile;
  session: SessionState;
  practiceNotes: PracticeNotes;
  currentIndex: number;
  sessionEtudes: Etude[];
}

type PrefetchBackendKind = string;

interface PrefetchedStudioEntry {
  steerKey: string;
  provider: PrefetchBackendKind;
  etude: Etude;
}

interface PrefetchedClassicEntry {
  steerKey: string;
  provider: PrefetchBackendKind;
  etude: Etude;
  coachingReply?: string;
  excerptId: string;
  bowingVariant?: string;
}

const GEMINI_BYOK_PREFETCH_TARGET = 2;

function getPrefetchBackendKind(
  config: LlmProviderConfig,
  agyAvailable: boolean,
): PrefetchBackendKind {
  if (!isLlmReady(config, { agyHarnessAvailable: agyAvailable })) return 'offline';
  if (config.provider === 'agy_harness') return 'agy_harness';
  return `gemini:${config.model?.trim() || GEMINI_DEFAULT_MODEL}`;
}

function getRequestViewport(preferences: PlayerPreferences): GenerationRequest['viewport'] {
  if (typeof window === 'undefined') {
    return {
      width: 1024,
      height: 1366,
      preset: preferences.densityPreset,
      notationScale: preferences.notationScale,
    };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    preset: preferences.densityPreset,
    notationScale: preferences.notationScale,
  };
}

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [llmConfig, setLlmConfig] = useState<LlmProviderConfig>(() => loadLlmConfig());
  const [practiceNotes, setPracticeNotes] = useState<PracticeNotes>(() => loadPracticeNotes());
  const [session, setSession] = useState<SessionState>(() => createInitialSession());

  const [sessionEtudes, setSessionEtudes] = useState<Etude[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [referenceBowingVariant, setReferenceBowingVariant] = useState('detache');
  const [, setRepertoireCatalogTick] = useState(0);
  const [repertoireError, setRepertoireError] = useState<string | null>(null);
  const recentReferenceIdsRef = useRef<string[]>([]);
  const connectReasonRef = useRef<'voice' | 'stage'>('stage');
  const catalogReadyRef = useRef(false);

  // UI Overlays & Drawers
  const [standMode, setStandMode] = useState(false);
  const [displayPopoverOpen, setDisplayPopoverOpen] = useState(false);
  const [workoutMixOpen, setWorkoutMixOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiDrawerTab, setAiDrawerTab] = useState<AiDrawerTab>('notes');
  const [typedSteerOpen, setTypedSteerOpen] = useState(false);
  const [connectAiModalOpen, setConnectAiModalOpen] = useState(false);

  // Async AI & Steer States
  const [agyHarnessAvailable, setAgyHarnessAvailable] = useState(false);
  const agyHarnessAvailableRef = useRef(false);
  const [isComposingAi, setIsComposingAi] = useState(false);
  const [composingStatusText, setComposingStatusText] = useState<string | undefined>(undefined);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [classicsAiNotice, setClassicsAiNotice] = useState<string | null>(null);
  const [isSteerBusy, setIsSteerBusy] = useState(false);
  const [manualVoiceError, setManualVoiceError] = useState<string | null>(null);
  const [steerConfirmation, setSteerConfirmation] = useState<SteerConfirmationBanner | null>(null);
  const [pendingSteer, setPendingSteer] = useState<PendingSteerState | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Session Elapsed Minutes
  const sessionStartedMsRef = useRef<number>(Date.now());
  const [sessionElapsedMinutes, setSessionElapsedMinutes] = useState(0);
  const composeTokenRef = useRef(0);
  const composeAbortRef = useRef<AbortController | null>(null);
  const steerUndoRef = useRef<SteerUndoSnapshot | null>(null);

  // Dual independent prefetch queues: Next Studio + Next Classic (always pre-computed eagerly)
  const studioPrefetchQueueRef = useRef<PrefetchedStudioEntry[]>([]);
  const studioPrefetchInFlightRef = useRef(0);
  const studioPrefetchAbortRef = useRef<AbortController | null>(null);
  const studioSteerKeyRef = useRef('');

  const classicPrefetchQueueRef = useRef<PrefetchedClassicEntry[]>([]);
  const classicPrefetchInFlightRef = useRef(0);
  const classicPrefetchAbortRef = useRef<AbortController | null>(null);
  const classicSteerKeyRef = useRef('');

  // Latest state refs for async callbacks
  const profileRef = useRef(profile);
  const sessionRef = useRef(session);
  const llmConfigRef = useRef(llmConfig);
  const practiceNotesRef = useRef(practiceNotes);
  const sessionEtudesRef = useRef(sessionEtudes);
  const currentIndexRef = useRef(currentIndex);
  const referenceBowingVariantRef = useRef(referenceBowingVariant);

  useEffect(() => {
    profileRef.current = profile;
    saveProfile(profile);
  }, [profile]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    llmConfigRef.current = llmConfig;
    saveLlmConfig(llmConfig);
  }, [llmConfig]);

  useEffect(() => {
    agyHarnessAvailableRef.current = agyHarnessAvailable;
  }, [agyHarnessAvailable]);

  useEffect(() => {
    practiceNotesRef.current = practiceNotes;
  }, [practiceNotes]);

  useEffect(() => {
    sessionEtudesRef.current = sessionEtudes;
  }, [sessionEtudes]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    referenceBowingVariantRef.current = referenceBowingVariant;
  }, [referenceBowingVariant]);

  // Sync reading theme on <html> and <meta name="theme-color">
  useEffect(() => {
    const theme = profile.preferences.standTheme;
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META_COLOR[theme]);
    }
  }, [profile.preferences.standTheme]);

  // Session elapsed timer
  useEffect(() => {
    const interval = window.setInterval(() => {
      setSessionElapsedMinutes(
        Math.floor((Date.now() - sessionStartedMsRef.current) / 60_000),
      );
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  // Auto-dismiss Steer Confirmation banner (5.5s)
  useEffect(() => {
    if (!steerConfirmation) return;
    const timer = window.setTimeout(() => {
      setSteerConfirmation(null);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [steerConfirmation]);

  // Auto-dismiss Status toast (3.2s)
  useEffect(() => {
    if (!statusToast) return;
    const timer = window.setTimeout(() => {
      setStatusToast(null);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [statusToast]);

  const getModeSteerKey = useCallback(
    (
      mode: RepertoireSourceMode,
      targetProfile: PlayerProfile = profileRef.current,
      targetSession: SessionState = sessionRef.current,
    ) =>
      computeSteerKey({
        repertoireSource: mode,
        activeSteer: targetSession.activeSteer,
        focusMode: targetSession.focusMode,
        physicalState: targetSession.physicalState,
        comfortLevel: targetProfile.preferences.comfortLevel,
        selectedClassicComposers: targetProfile.preferences.selectedClassicComposers,
        classicsFavoritesOnly: Boolean(targetProfile.preferences.classicsFavoritesOnly),
        favoriteIds: getBookmarkedReferenceIds(targetProfile.bookmarks),
        preferredBarCount: targetProfile.preferences.preferredBarCount,
      }),
    [],
  );

  const topUpClassicPrefetch = useCallback(
    (
      targetProfile: PlayerProfile = profileRef.current,
      targetSession: SessionState = sessionRef.current,
      targetConfig: LlmProviderConfig = llmConfigRef.current,
    ) => {
      if (!catalogReadyRef.current) return;
      const allExcerpts = getReferenceExcerpts();
      if (allExcerpts.length === 0) return;

      const classicSteerKey = getModeSteerKey('classics', targetProfile, targetSession);
      const backend = getPrefetchBackendKind(targetConfig, agyHarnessAvailableRef.current);
      classicSteerKeyRef.current = classicSteerKey;
      classicPrefetchQueueRef.current = classicPrefetchQueueRef.current.filter(
        (e) => e.steerKey === classicSteerKey && e.provider === backend,
      );

      const allComposers = getReferenceComposers();
      const favoriteIds = getBookmarkedReferenceIds(targetProfile.bookmarks);
      const resolved = resolveClassicCandidates({
        selectedComposers: targetProfile.preferences.selectedClassicComposers,
        favoritesOnly: Boolean(targetProfile.preferences.classicsFavoritesOnly),
        favoriteIds,
        allExcerpts,
        allComposers,
      });
      const activeCandidates = resolved.candidates;
      if (activeCandidates.length === 0) return;

      const allowedComposers = resolved.activeComposers;
      const allowedFavoriteIds = resolved.usingFavoritesPool
        ? activeCandidates.map((c) => c.id)
        : undefined;
      const currentEtudeId = sessionEtudesRef.current[currentIndexRef.current]?.id;
      const queuedIds = classicPrefetchQueueRef.current.map((e) => e.excerptId);
      const recentPlusQueued = [...recentReferenceIdsRef.current, ...queuedIds];
      const lastQueuedOrCurrentId =
        queuedIds[queuedIds.length - 1] ?? currentEtudeId;

      if (backend === 'agy_harness') {
        const { payload } = buildPickClassicAgyPayload(
          activeCandidates,
          recentPlusQueued,
          practiceNotesRef.current,
          targetSession.activeSteer,
          {
            favoritesOnly: resolved.usingFavoritesPool,
            excludeId: lastQueuedOrCurrentId,
          },
        );
        void warmAgyPrefetch('pick_classic', classicSteerKey, payload, targetConfig, PREFETCH_TARGET).then(
          (warm) => {
            if (!warm || warm.buffered <= 0) return;
            if (classicSteerKeyRef.current !== classicSteerKey) return;
            if (getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) !== 'agy_harness') return;
            if (classicPrefetchQueueRef.current.length > 0 || classicPrefetchInFlightRef.current > 0) {
              return;
            }
            const controller = new AbortController();
            classicPrefetchAbortRef.current = controller;
            classicPrefetchInFlightRef.current += 1;
            void pickClassicWithGemini(
              activeCandidates,
              recentPlusQueued,
              practiceNotesRef.current,
              targetSession.activeSteer,
              targetConfig,
              {
                favoritesOnly: resolved.usingFavoritesPool,
                excludeId: currentEtudeId,
                signal: controller.signal,
                steerKey: classicSteerKey,
              },
            )
              .then(async (picked) => {
                if (controller.signal.aborted) return;
                if (classicSteerKeyRef.current !== classicSteerKey) return;
                const variant = picked.bowingVariant ?? referenceBowingVariantRef.current;
                const loaded = await loadReferenceEtude(picked.excerptId, variant, {
                  viewport: getCurrentViewport(),
                  ...(picked.startBar !== undefined
                    ? { startBar: picked.startBar }
                    : { randomizeStart: true }),
                });
                if (controller.signal.aborted) return;
                if (classicSteerKeyRef.current !== classicSteerKey) return;
                if (classicPrefetchQueueRef.current.length < PREFETCH_TARGET) {
                  classicPrefetchQueueRef.current = [
                    ...classicPrefetchQueueRef.current,
                    {
                      steerKey: classicSteerKey,
                      provider: 'agy_harness',
                      etude: loaded,
                      coachingReply: picked.coachingReply,
                      excerptId: picked.excerptId,
                      bowingVariant: picked.bowingVariant,
                    },
                  ];
                }
              })
              .catch(() => {
                // Silent background prefetch failure
              })
              .finally(() => {
                classicPrefetchInFlightRef.current = Math.max(0, classicPrefetchInFlightRef.current - 1);
                if (classicPrefetchAbortRef.current === controller) {
                  classicPrefetchAbortRef.current = null;
                }
              });
          },
        );
        return;
      }

      const isGeminiBackend = backend.startsWith('gemini:');
      const maxTarget =
        isGeminiBackend
          ? Math.min(PREFETCH_TARGET, GEMINI_BYOK_PREFETCH_TARGET)
          : PREFETCH_TARGET;
      const targetBuffer = Math.min(maxTarget, Math.max(1, activeCandidates.length));
      if (classicPrefetchQueueRef.current.length + classicPrefetchInFlightRef.current >= targetBuffer) {
        return;
      }

      const controller = new AbortController();
      classicPrefetchAbortRef.current = controller;
      classicPrefetchInFlightRef.current += 1;

      if (backend === 'offline') {
        void selectRandomReferenceEtudeAsync(
          recentPlusQueued,
          allowedComposers,
          referenceBowingVariantRef.current,
          lastQueuedOrCurrentId,
          allowedFavoriteIds,
          { viewport: getCurrentViewport() },
        )
          .then((etude) => {
            if (controller.signal.aborted) return;
            if (classicSteerKeyRef.current !== classicSteerKey) return;
            if (getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) !== 'offline') return;
            const refSlug = normalizeReferenceId(etude.id);
            if (classicPrefetchQueueRef.current.length < targetBuffer) {
              classicPrefetchQueueRef.current = [
                ...classicPrefetchQueueRef.current,
                {
                  steerKey: classicSteerKey,
                  provider: 'offline',
                  etude,
                  excerptId: refSlug,
                },
              ];
            }
          })
          .catch(() => {
            // Silent background prefetch failure
          })
          .finally(() => {
            classicPrefetchInFlightRef.current = Math.max(0, classicPrefetchInFlightRef.current - 1);
            if (classicPrefetchAbortRef.current === controller) {
              classicPrefetchAbortRef.current = null;
            }
            if (
              !controller.signal.aborted &&
              classicSteerKeyRef.current === classicSteerKey &&
              getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) === 'offline' &&
              classicPrefetchQueueRef.current.length < targetBuffer
            ) {
              topUpClassicPrefetch(profileRef.current, sessionRef.current, llmConfigRef.current);
            }
          });
        return;
      }

      // Gemini BYOK mode: quietly prefetch AI-picked Classics avoiding duplicates/recentIds
      void pickClassicWithGemini(
        activeCandidates,
        recentPlusQueued,
        practiceNotesRef.current,
        targetSession.activeSteer,
        targetConfig,
        {
          favoritesOnly: resolved.usingFavoritesPool,
          excludeId: lastQueuedOrCurrentId,
          signal: controller.signal,
          steerKey: classicSteerKey,
        },
      )
        .then(async (picked) => {
          if (controller.signal.aborted) return;
          if (classicSteerKeyRef.current !== classicSteerKey) return;
          const variant = picked.bowingVariant ?? referenceBowingVariantRef.current;
          const loaded = await loadReferenceEtude(picked.excerptId, variant, {
            viewport: getCurrentViewport(),
            ...(picked.startBar !== undefined
              ? { startBar: picked.startBar }
              : { randomizeStart: true }),
          });
          if (controller.signal.aborted) return;
          if (classicSteerKeyRef.current !== classicSteerKey) return;
          if (getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) !== backend) return;
          if (classicPrefetchQueueRef.current.length < targetBuffer) {
            classicPrefetchQueueRef.current = [
              ...classicPrefetchQueueRef.current,
              {
                steerKey: classicSteerKey,
                provider: backend,
                etude: loaded,
                coachingReply: picked.coachingReply,
                excerptId: picked.excerptId,
                bowingVariant: picked.bowingVariant,
              },
            ];
          }
        })
        .catch(() => {
          // Silent background prefetch failure
        })
        .finally(() => {
          classicPrefetchInFlightRef.current = Math.max(0, classicPrefetchInFlightRef.current - 1);
          if (classicPrefetchAbortRef.current === controller) {
            classicPrefetchAbortRef.current = null;
          }
          if (
            !controller.signal.aborted &&
            classicSteerKeyRef.current === classicSteerKey &&
            getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) === backend &&
            classicPrefetchQueueRef.current.length < targetBuffer
          ) {
            topUpClassicPrefetch(profileRef.current, sessionRef.current, llmConfigRef.current);
          }
        });
    },
    [getModeSteerKey],
  );

  const getRecentStudioNotes = useCallback((extraEtudes: readonly Etude[] = []): string[] => {
    const seen = new Set<string>();
    const notes: string[] = [];
    const combined: Etude[] = [
      ...sessionEtudesRef.current.filter((e) => e.source === 'llm'),
      ...studioPrefetchQueueRef.current.map((q) => q.etude),
      ...extraEtudes,
    ];
    for (let i = combined.length - 1; i >= 0 && notes.length < 5; i -= 1) {
      const e = combined[i];
      if (!e || seen.has(e.id)) continue;
      seen.add(e.id);
      const meter = `${e.timeSignature.beats}/${e.timeSignature.beatValue}`;
      notes.push(
        `"${e.title}" (${e.skillId}, ${e.keySignature}, ${meter}${e.archetypeId ? `, ${e.archetypeId}` : ''})`,
      );
    }
    return notes.reverse();
  }, []);

  const topUpStudioPrefetch = useCallback(
    (
      targetProfile: PlayerProfile = profileRef.current,
      targetSession: SessionState = sessionRef.current,
      targetConfig: LlmProviderConfig = llmConfigRef.current,
    ) => {
      if (!isLlmReady(targetConfig, { agyHarnessAvailable: agyHarnessAvailableRef.current })) return;

      const studioSteerKey = getModeSteerKey('studio', targetProfile, targetSession);
      const backend = getPrefetchBackendKind(targetConfig, agyHarnessAvailableRef.current);
      studioSteerKeyRef.current = studioSteerKey;
      studioPrefetchQueueRef.current = studioPrefetchQueueRef.current.filter(
        (e) => e.steerKey === studioSteerKey && e.provider === backend,
      );

      // Advance a virtual shadow profile/session through the currently displayed study (if not
      // yet recorded in history) AND any already-buffered Studio entries so each prefetched
      // Studio etude genuinely rotates skill, key, meter, archetype, and Auto Mix strain.
      let shadowProfile = targetProfile;
      let shadowSession = targetSession;
      const displayed = sessionEtudesRef.current[currentIndexRef.current];
      const lastRecordedId = shadowProfile.history[shadowProfile.history.length - 1]?.etudeId;
      if (displayed && displayed.id !== lastRecordedId) {
        const stepped = recordEtudeServed(shadowProfile, shadowSession, displayed);
        shadowProfile = stepped.profile;
        shadowSession = stepped.session;
      }
      for (const queued of studioPrefetchQueueRef.current) {
        const stepped = recordEtudeServed(shadowProfile, shadowSession, queued.etude);
        shadowProfile = stepped.profile;
        shadowSession = stepped.session;
      }

      const recentStudioNotes = getRecentStudioNotes();
      const bufferedCount = studioPrefetchQueueRef.current.length;
      const seed =
        Math.floor(Date.now() % 2_147_483_647) +
        (bufferedCount + 1) * 97 +
        shadowSession.etudesCompleted * 13;
      const plan = selectNextWorkoutPlan(shadowProfile, shadowSession, {
        seed,
        viewport: getRequestViewport(shadowProfile.preferences),
      });

      if (backend === 'agy_harness') {
        const warmPayload = buildComposeEtudeAgyPayload(
          plan,
          shadowProfile,
          undefined,
          shadowSession,
          practiceNotesRef.current,
          { recentStudioNotes },
        );
        void warmAgyPrefetch('compose_etude', studioSteerKey, warmPayload, targetConfig, PREFETCH_TARGET).then(
          (warm) => {
            if (!warm || warm.buffered <= 0) return;
            if (studioSteerKeyRef.current !== studioSteerKey) return;
            if (getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) !== 'agy_harness') return;
            if (studioPrefetchQueueRef.current.length > 0 || studioPrefetchInFlightRef.current > 0) {
              return;
            }
            const controller = new AbortController();
            studioPrefetchAbortRef.current = controller;
            studioPrefetchInFlightRef.current += 1;
            void generateLlmEtude(
              plan,
              shadowProfile,
              targetConfig,
              undefined,
              shadowSession,
              practiceNotesRef.current,
              controller.signal,
              studioSteerKey,
              { recentStudioNotes },
            )
              .then((etude) => {
                if (controller.signal.aborted) return;
                if (studioSteerKeyRef.current !== studioSteerKey) return;
                if (studioPrefetchQueueRef.current.length < PREFETCH_TARGET) {
                  studioPrefetchQueueRef.current = [
                    ...studioPrefetchQueueRef.current,
                    { steerKey: studioSteerKey, provider: 'agy_harness', etude },
                  ];
                }
              })
              .catch(() => {
                // Silent background prefetch failure
              })
              .finally(() => {
                studioPrefetchInFlightRef.current = Math.max(0, studioPrefetchInFlightRef.current - 1);
                if (studioPrefetchAbortRef.current === controller) {
                  studioPrefetchAbortRef.current = null;
                }
              });
          },
        );
        return;
      }

      // Gemini BYOK mode: quietly prefetch 1-2 Studio etudes in background
      const targetBuffer = Math.min(PREFETCH_TARGET, GEMINI_BYOK_PREFETCH_TARGET);
      if (bufferedCount + studioPrefetchInFlightRef.current >= targetBuffer) {
        return;
      }

      const controller = new AbortController();
      studioPrefetchAbortRef.current = controller;
      studioPrefetchInFlightRef.current += 1;

      void generateLlmEtude(
        plan,
        shadowProfile,
        targetConfig,
        undefined,
        shadowSession,
        practiceNotesRef.current,
        controller.signal,
        studioSteerKey,
        { recentStudioNotes },
      )
        .then((etude) => {
          if (controller.signal.aborted) return;
          if (studioSteerKeyRef.current !== studioSteerKey) return;
          if (getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) !== backend) return;
          if (studioPrefetchQueueRef.current.length < PREFETCH_TARGET) {
            studioPrefetchQueueRef.current = [
              ...studioPrefetchQueueRef.current,
              { steerKey: studioSteerKey, provider: backend, etude },
            ];
          }
        })
        .catch(() => {
          // Background prefetch failures are silent and never interrupt the music stand
        })
        .finally(() => {
          studioPrefetchInFlightRef.current = Math.max(0, studioPrefetchInFlightRef.current - 1);
          if (studioPrefetchAbortRef.current === controller) {
            studioPrefetchAbortRef.current = null;
          }
          if (
            !controller.signal.aborted &&
            studioSteerKeyRef.current === studioSteerKey &&
            getPrefetchBackendKind(llmConfigRef.current, agyHarnessAvailableRef.current) === backend &&
            studioPrefetchQueueRef.current.length < targetBuffer
          ) {
            topUpStudioPrefetch(profileRef.current, sessionRef.current, llmConfigRef.current);
          }
        });
    },
    [getModeSteerKey, getRecentStudioNotes],
  );

  const ensureDualPrefetch = useCallback(
    (
      targetProfile: PlayerProfile = profileRef.current,
      targetSession: SessionState = sessionRef.current,
      targetConfig: LlmProviderConfig = llmConfigRef.current,
    ) => {
      topUpClassicPrefetch(targetProfile, targetSession, targetConfig);
      topUpStudioPrefetch(targetProfile, targetSession, targetConfig);
    },
    [topUpClassicPrefetch, topUpStudioPrefetch],
  );

  const invalidatePrefetch = useCallback(
    (
      nextProfile: PlayerProfile = profileRef.current,
      nextSession: SessionState = sessionRef.current,
      configOverride?: LlmProviderConfig,
      options?: { forceClear?: boolean; warmAfter?: boolean },
    ) => {
      const activeConfig = configOverride ?? llmConfigRef.current;
      const backend = getPrefetchBackendKind(activeConfig, agyHarnessAvailableRef.current);
      const nextStudioKey = getModeSteerKey('studio', nextProfile, nextSession);
      const nextClassicKey = getModeSteerKey('classics', nextProfile, nextSession);

      const studioChanged =
        Boolean(options?.forceClear) || studioSteerKeyRef.current !== nextStudioKey;
      const classicChanged =
        Boolean(options?.forceClear) || classicSteerKeyRef.current !== nextClassicKey;

      if (studioChanged) {
        studioPrefetchAbortRef.current?.abort();
        studioPrefetchAbortRef.current = null;
        studioPrefetchInFlightRef.current = 0;
        studioSteerKeyRef.current = nextStudioKey;
      }
      studioPrefetchQueueRef.current = options?.forceClear
        ? []
        : studioPrefetchQueueRef.current.filter(
            (e) => e.steerKey === nextStudioKey && e.provider === backend,
          );

      if (classicChanged) {
        classicPrefetchAbortRef.current?.abort();
        classicPrefetchAbortRef.current = null;
        classicPrefetchInFlightRef.current = 0;
        classicSteerKeyRef.current = nextClassicKey;
      }
      classicPrefetchQueueRef.current = options?.forceClear
        ? []
        : classicPrefetchQueueRef.current.filter(
            (e) => e.steerKey === nextClassicKey && e.provider === backend,
          );

      const shouldWarm = options?.warmAfter !== false;
      if (
        (studioChanged || classicChanged) &&
        activeConfig.provider === 'agy_harness' &&
        agyHarnessAvailableRef.current
      ) {
        void clearAgyPrefetch([nextStudioKey, nextClassicKey], activeConfig).finally(() => {
          if (shouldWarm) {
            ensureDualPrefetch(nextProfile, nextSession, activeConfig);
          }
        });
      } else if (shouldWarm) {
        ensureDualPrefetch(nextProfile, nextSession, activeConfig);
      }
    },
    [ensureDualPrefetch, getModeSteerKey],
  );

  // Clean up any in-flight background prefetches on unmount
  useEffect(() => {
    return () => {
      studioPrefetchAbortRef.current?.abort();
      studioPrefetchAbortRef.current = null;
      classicPrefetchAbortRef.current?.abort();
      classicPrefetchAbortRef.current = null;
    };
  }, []);

  const loadOpeningClassicEtude = useCallback(
    async (targetProfile: PlayerProfile) => {
      setRepertoireError(null);
      try {
        await initReferenceLibrary();
        catalogReadyRef.current = true;
        setRepertoireCatalogTick((n) => n + 1);
        const favoriteIds = getBookmarkedReferenceIds(targetProfile.bookmarks);
        const resolved = resolveClassicCandidates({
          selectedComposers: targetProfile.preferences.selectedClassicComposers,
          favoritesOnly: Boolean(targetProfile.preferences.classicsFavoritesOnly),
          favoriteIds,
        });
        const opening = await selectRandomReferenceEtudeAsync(
          [],
          resolved.activeComposers,
          undefined,
          undefined,
          resolved.usingFavoritesPool ? resolved.candidates.map((c) => c.id) : undefined,
          { viewport: getCurrentViewport() },
        );
        const refSlug = normalizeReferenceId(opening.id);
        recentReferenceIdsRef.current = [refSlug];
        setSessionEtudes((prev) => (prev.length === 0 ? [opening] : prev));
        ensureDualPrefetch(targetProfile, sessionRef.current, llmConfigRef.current);
      } catch (err) {
        setRepertoireError(
          err instanceof Error ? err.message : 'Unable to load Classic repertoire library.',
        );
      }
    },
    [ensureDualPrefetch],
  );

  useEffect(() => {
    void loadOpeningClassicEtude(profileRef.current);
  }, [loadOpeningClassicEtude]);

  // Re-slice active Classic work cleanly when rotating Portrait <-> Landscape <-> Compact
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastBucket = getViewportLayoutBucket(getCurrentViewport());
    let timer: number | null = null;
    let active = true;

    const handleViewportBucketChange = () => {
      const nextVp = getCurrentViewport();
      const nextBucket = getViewportLayoutBucket(nextVp);
      if (nextBucket === lastBucket) return;
      lastBucket = nextBucket;

      // Drop prefetched Classics sliced for the previous orientation
      classicPrefetchQueueRef.current = [];

      const targetIndex = currentIndexRef.current;
      const current = sessionEtudesRef.current[targetIndex];
      if (!current || !isReferenceEtude(current) || !catalogReadyRef.current) return;

      const { id: workId, startBar } = parseReferenceId(current.id);
      const variant = current.bowingPatternId ?? referenceBowingVariantRef.current;
      void loadReferenceEtude(workId, variant, {
        startBar: startBar ?? 0,
        viewport: nextVp,
      })
        .then((resliced) => {
          if (!active) return;
          setSessionEtudes((prev) => {
            const existing = prev[targetIndex];
            if (!existing || normalizeReferenceId(existing.id) !== workId) return prev;
            if (
              existing.measures.length === resliced.measures.length &&
              existing.subtitle === resliced.subtitle
            ) {
              return prev;
            }
            const next = [...prev];
            next[targetIndex] = resliced;
            return next;
          });
        })
        .catch(() => {
          // Non-fatal: keep current slice if reflow load fails
        });
    };

    const scheduleCheck = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(handleViewportBucketChange, 160);
    };

    window.addEventListener('resize', scheduleCheck);
    window.addEventListener('orientationchange', scheduleCheck);
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('resize', scheduleCheck);
      window.removeEventListener('orientationchange', scheduleCheck);
    };
  }, []);

  // Probe local AGY Harness bridge once on mount (fast 1.5s timeout; false on GitHub Pages)
  useEffect(() => {
    let active = true;
    void probeAgyHarness(1500).then((available) => {
      if (active) {
        agyHarnessAvailableRef.current = available;
        setAgyHarnessAvailable(available);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Re-warm both Classic & Studio prefetch queues whenever AI readiness or AGY bridge availability changes
  useEffect(() => {
    ensureDualPrefetch(profileRef.current, sessionRef.current, llmConfig);
  }, [agyHarnessAvailable, ensureDualPrefetch, llmConfig]);

  const currentEtude: Etude | null = sessionEtudes[currentIndex] ?? sessionEtudes[0] ?? null;
  const canGoPrevious = currentIndex > 0;
  const isAiConnected = isLlmReady(llmConfig, { agyHarnessAvailable });
  const aiProviderLabel = llmConfig.provider === 'agy_harness' ? 'AGY' : 'Gemini';

  const isBookmarked = useMemo(
    () =>
      currentEtude
        ? profile.bookmarks.some((b) => isSameBookmarkTarget(b.etude.id, currentEtude.id))
        : false,
    [profile.bookmarks, currentEtude],
  );

  const renderOptions = useMemo<RenderOptions>(
    () => ({
      showFingerings: profile.preferences.showFingerings,
      showBowings: profile.preferences.showBowings,
      showHints: profile.preferences.showHints,
      standTheme: profile.preferences.standTheme,
      densityPreset: profile.preferences.densityPreset,
      notationScale: profile.preferences.notationScale,
    }),
    [
      profile.preferences.showFingerings,
      profile.preferences.showBowings,
      profile.preferences.showHints,
      profile.preferences.standTheme,
      profile.preferences.densityPreset,
      profile.preferences.notationScale,
    ],
  );

  const appendAndSelectEtude = useCallback((etude: Etude) => {
    setSessionEtudes((prev) => {
      const idx = currentIndexRef.current;
      const base = prev.slice(0, idx + 1);
      const next = [...base, etude];
      setCurrentIndex(next.length - 1);
      return next;
    });
  }, []);

  const serveNextEtude = useCallback(
    async (options?: {
      request?: Partial<GenerationRequest>;
      sessionOverride?: SessionState;
      profileOverride?: PlayerProfile;
      configOverride?: LlmProviderConfig;
      freeformPrompt?: string;
      etudeOverride?: Etude;
      replaceCurrent?: boolean;
      recordCurrentCompleted?: boolean;
    }) => {
      if (options?.etudeOverride) {
        setStudioError(null);
        appendAndSelectEtude(options.etudeOverride);
        ensureDualPrefetch(
          options.profileOverride ?? profileRef.current,
          options.sessionOverride ?? sessionRef.current,
          options.configOverride ?? llmConfigRef.current,
        );
        return;
      }

      let activeProfile = options?.profileOverride ?? profileRef.current;
      let activeSession = options?.sessionOverride ?? sessionRef.current;
      const activeConfig = options?.configOverride ?? llmConfigRef.current;

      // Step forward in existing session history when simply tapping Next without custom overrides
      if (
        !options?.request &&
        !options?.freeformPrompt &&
        !options?.replaceCurrent &&
        currentIndexRef.current < sessionEtudesRef.current.length - 1
      ) {
        setCurrentIndex((i) => Math.min(sessionEtudesRef.current.length - 1, i + 1));
        return;
      }

      // Advance rolling strain & steer TTL telemetry when progressing from the current study
      if (options?.recordCurrentCompleted) {
        const finished = sessionEtudesRef.current[currentIndexRef.current];
        if (finished) {
          const telemetry = recordEtudeServed(activeProfile, activeSession, finished);
          activeProfile = telemetry.profile;
          activeSession = telemetry.session;
          setProfile(activeProfile);
          setSession(activeSession);
        }
      }

      const activeSource = activeProfile.preferences.repertoireSource ?? 'classics';
      const isExplicitStudioRequest =
        Boolean(options?.freeformPrompt) ||
        options?.request?.enginePreference === 'llm' ||
        Boolean(options?.request?.skillId) ||
        Boolean(options?.request?.archetypeId);

      const effectiveSource: RepertoireSourceMode = isExplicitStudioRequest
        ? 'studio'
        : activeSource;

      if (effectiveSource === 'studio' && !isLlmReady(activeConfig, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
        setStudioError(null);
        return;
      }

      if (effectiveSource === 'studio' && activeSource !== 'studio') {
        const switchedProfile: PlayerProfile = {
          ...activeProfile,
          updatedAt: new Date().toISOString(),
          preferences: {
            ...activeProfile.preferences,
            repertoireSource: 'studio',
          },
        };
        activeProfile = switchedProfile;
        setProfile(switchedProfile);
      }

      const backend = getPrefetchBackendKind(activeConfig, agyHarnessAvailableRef.current);

      if (effectiveSource === 'classics') {
        const classicSteerKey = getModeSteerKey('classics', activeProfile, activeSession);
        classicSteerKeyRef.current = classicSteerKey;

        try {
          await initReferenceLibrary();
          catalogReadyRef.current = true;
          setRepertoireCatalogTick((n) => n + 1);
          setRepertoireError(null);
        } catch (err) {
          setRepertoireError(
            err instanceof Error ? err.message : 'Unable to load Classic repertoire library.',
          );
          return;
        }

        const allComposers = getReferenceComposers();
        const allExcerpts = getReferenceExcerpts();
        const favoriteIds = getBookmarkedReferenceIds(activeProfile.bookmarks);
        const classicsFavoritesOnly = Boolean(activeProfile.preferences.classicsFavoritesOnly);
        const resolved = resolveClassicCandidates({
          selectedComposers: activeProfile.preferences.selectedClassicComposers,
          favoritesOnly: classicsFavoritesOnly,
          favoriteIds,
          allExcerpts,
          allComposers,
        });
        const allowedComposers = resolved.activeComposers;
        const activeCandidates = resolved.candidates;
        const allowedFavoriteIds = resolved.usingFavoritesPool
          ? activeCandidates.map((c) => c.id)
          : undefined;
        const currentId = sessionEtudesRef.current[currentIndexRef.current]?.id;
        const currentSlug = currentId ? normalizeReferenceId(currentId) : null;

        if (resolved.fallbackReason === 'no_favorites') {
          setStatusToast('Bookmark a Classics etude with ★ in the top bar first');
        } else if (resolved.fallbackReason === 'no_favorites_for_authors') {
          setStatusToast('No favorites match selected authors — playing from all ★ Favorites');
        }

        // Instant 0ms hit from in-memory Classic prefetch queue
        const classicHitIdx = classicPrefetchQueueRef.current.findIndex(
          (entry) =>
            entry.steerKey === classicSteerKey &&
            entry.provider === backend &&
            (activeCandidates.length < 2 || entry.excerptId !== currentSlug),
        );
        if (classicHitIdx !== -1) {
          const [hit] = classicPrefetchQueueRef.current.splice(classicHitIdx, 1);
          if (hit.bowingVariant) {
            setReferenceBowingVariant(hit.bowingVariant);
          }
          setClassicsAiNotice(null);
          recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), hit.excerptId];
          if (options?.replaceCurrent) {
            setSessionEtudes((prev) => {
              if (prev.length === 0) return [hit.etude];
              const next = [...prev];
              next[currentIndexRef.current] = hit.etude;
              return next;
            });
          } else {
            appendAndSelectEtude(hit.etude);
          }
          if (hit.coachingReply) {
            setStatusToast(hit.coachingReply);
          }
          ensureDualPrefetch(activeProfile, activeSession, activeConfig);
          return;
        }

        if (isLlmReady(activeConfig, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
          composeAbortRef.current?.abort();
          const controller = new AbortController();
          composeAbortRef.current = controller;
          const token = ++composeTokenRef.current;
          const backendLabel = activeConfig.provider === 'agy_harness' ? 'AGY' : 'Gemini';
          setIsComposingAi(true);
          setComposingStatusText(
            resolved.usingFavoritesPool
              ? `Selecting next ★ Favorite Classic with ${backendLabel}…`
              : `Selecting next Classic with ${backendLabel}…`,
          );
          setClassicsAiNotice(null);

          try {
            const picked = await pickClassicWithGemini(
              activeCandidates,
              recentReferenceIdsRef.current,
              practiceNotesRef.current,
              activeSession.activeSteer,
              activeConfig,
              {
                favoritesOnly: resolved.usingFavoritesPool,
                excludeId: currentId,
                signal: controller.signal,
                steerKey: classicSteerKey,
              },
            );
            if (composeTokenRef.current !== token) return;
            const nextVariant = picked.bowingVariant ?? referenceBowingVariantRef.current;
            if (picked.bowingVariant) {
              setReferenceBowingVariant(picked.bowingVariant);
            }
            const nextRef = await loadReferenceEtude(picked.excerptId, nextVariant, {
              viewport: getCurrentViewport(),
              ...(picked.startBar !== undefined
                ? { startBar: picked.startBar }
                : { randomizeStart: true }),
            });
            if (composeTokenRef.current !== token) return;
            const refSlug = normalizeReferenceId(nextRef.id);
            recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), refSlug];
            if (options?.replaceCurrent) {
              setSessionEtudes((prev) => {
                if (prev.length === 0) return [nextRef];
                const next = [...prev];
                next[currentIndexRef.current] = nextRef;
                return next;
              });
            } else {
              appendAndSelectEtude(nextRef);
            }
            if (picked.coachingReply) {
              setStatusToast(picked.coachingReply);
            }
            setIsComposingAi(false);
            setComposingStatusText(undefined);
            ensureDualPrefetch(activeProfile, activeSession, activeConfig);
            return;
          } catch (err) {
            if (composeTokenRef.current !== token) return;
            setIsComposingAi(false);
            setComposingStatusText(undefined);
            const msg =
              err instanceof Error ? err.message : `${backendLabel} request failed`;
            setClassicsAiNotice(
              resolved.usingFavoritesPool
                ? `AI steering unavailable (${msg}) — shuffling randomly within ★ Favorites`
                : `AI steering unavailable (${msg}) — shuffling randomly within selected Classics`,
            );
          }
        } else {
          setClassicsAiNotice(null);
        }

        try {
          const randomRef = await selectRandomReferenceEtudeAsync(
            recentReferenceIdsRef.current,
            allowedComposers,
            referenceBowingVariantRef.current,
            currentId,
            allowedFavoriteIds,
            { viewport: getCurrentViewport() },
          );
          const refSlug = normalizeReferenceId(randomRef.id);
          recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), refSlug];
          if (options?.replaceCurrent) {
            setSessionEtudes((prev) => {
              if (prev.length === 0) return [randomRef];
              const next = [...prev];
              next[currentIndexRef.current] = randomRef;
              return next;
            });
          } else {
            appendAndSelectEtude(randomRef);
          }
          ensureDualPrefetch(activeProfile, activeSession, activeConfig);
        } catch (err) {
          setRepertoireError(
            err instanceof Error ? err.message : 'Unable to load Classic repertoire excerpt.',
          );
        }
        return;
      }

      // Studio = Pure AI-Composed ONLY (never silently fall back to local algorithmic generation)
      if (!isLlmReady(activeConfig, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
        setStudioError(null);
        return;
      }

      const studioSteerKey = getModeSteerKey('studio', activeProfile, activeSession);
      studioSteerKeyRef.current = studioSteerKey;

      // Instant 0ms hit from in-memory Studio prefetch queue when advancing normally in Studio mode
      const canUsePrefetch =
        !options?.freeformPrompt &&
        !options?.request?.skillId &&
        !options?.request?.archetypeId &&
        !options?.replaceCurrent;

      if (canUsePrefetch) {
        const hitIdx = studioPrefetchQueueRef.current.findIndex(
          (entry) => entry.steerKey === studioSteerKey && entry.provider === backend,
        );
        if (hitIdx !== -1) {
          const [hit] = studioPrefetchQueueRef.current.splice(hitIdx, 1);
          setStudioError(null);
          const currentIsLlm = sessionEtudesRef.current[currentIndexRef.current]?.source === 'llm';
          if (!currentIsLlm) {
            setSessionEtudes((prev) => {
              const next = [...prev];
              next[currentIndexRef.current] = hit.etude;
              return next;
            });
          } else {
            appendAndSelectEtude(hit.etude);
          }
          ensureDualPrefetch(activeProfile, activeSession, activeConfig);
          return;
        }
      }

      const plan = selectNextWorkoutPlan(activeProfile, activeSession, {
        ...options?.request,
        viewport: options?.request?.viewport ?? getRequestViewport(activeProfile.preferences),
      });

      composeAbortRef.current?.abort();
      const controller = new AbortController();
      composeAbortRef.current = controller;
      const token = ++composeTokenRef.current;
      const backendLabel = activeConfig.provider === 'agy_harness' ? 'AGY' : 'Gemini';
      setStudioError(null);
      setIsComposingAi(true);
      setComposingStatusText(
        options?.freeformPrompt
          ? `Composing ${plan.style === 'polo' ? 'Polo' : 'Violin'} study in ${plan.keySignature}…`
          : `Composing ${backendLabel} ${plan.skillId.replace(/_/g, ' ')} study…`,
      );

      try {
        const composed = await generateLlmEtude(
          plan,
          activeProfile,
          activeConfig,
          options?.freeformPrompt,
          activeSession,
          practiceNotesRef.current,
          controller.signal,
          canUsePrefetch ? studioSteerKey : undefined,
          { recentStudioNotes: getRecentStudioNotes() },
        );
        if (composeTokenRef.current !== token) return;
        const currentIsLlm = sessionEtudesRef.current[currentIndexRef.current]?.source === 'llm';
        if (options?.replaceCurrent || !currentIsLlm) {
          setSessionEtudes((prev) => {
            const next = [...prev];
            next[currentIndexRef.current] = composed;
            return next;
          });
        } else {
          appendAndSelectEtude(composed);
        }
        setIsComposingAi(false);
        setComposingStatusText(undefined);
        ensureDualPrefetch(activeProfile, activeSession, activeConfig);
      } catch (err) {
        if (composeTokenRef.current !== token) return;
        setIsComposingAi(false);
        setComposingStatusText(undefined);
        const message =
          err instanceof Error ? err.message : `${backendLabel} composition failed.`;
        setStudioError(message);
      }
    },
    [appendAndSelectEtude, ensureDualPrefetch, getModeSteerKey, getRecentStudioNotes],
  );

  const handlePrevious = useCallback(() => {
    setCurrentIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleNext = useCallback(() => {
    void serveNextEtude({ recordCurrentCompleted: true });
  }, [serveNextEtude]);

  const handleRegenerate = useCallback(() => {
    const etude = sessionEtudesRef.current[currentIndexRef.current];
    if (!etude) return;
    if (profileRef.current.preferences.repertoireSource === 'classics' || isReferenceEtude(etude)) {
      void serveNextEtude({ replaceCurrent: true });
      return;
    }
    void serveNextEtude({
      replaceCurrent: true,
      request: {
        skillId: etude.skillId,
        style: etude.style,
        seed: Math.floor(Date.now() % 2_147_483_647) + currentIndexRef.current * 37 + 19,
      },
    });
  }, [serveNextEtude]);

  const handleCancelComposing = useCallback(() => {
    composeTokenRef.current += 1;
    composeAbortRef.current?.abort();
    composeAbortRef.current = null;
    setIsComposingAi(false);
    setComposingStatusText(undefined);
  }, []);

  const handleUpdatePreferences = useCallback(
    (patch: Partial<PlayerPreferences>) => {
      const nextProfile: PlayerProfile = {
        ...profileRef.current,
        updatedAt: new Date().toISOString(),
        preferences: {
          ...profileRef.current.preferences,
          ...patch,
        },
      };
      setProfile(nextProfile);
      if ('preferredBarCount' in patch) {
        invalidatePrefetch(nextProfile, sessionRef.current);
      }
    },
    [invalidatePrefetch],
  );

  const handleToggleBookmark = useCallback(
    (targetEtude: Etude | null = currentEtude) => {
      if (!targetEtude) return;
      const nextProfile = toggleBookmark(profileRef.current, targetEtude);
      setProfile(nextProfile);
      if (nextProfile.preferences.classicsFavoritesOnly) {
        invalidatePrefetch(nextProfile, sessionRef.current);
      }
    },
    [currentEtude, invalidatePrefetch],
  );

  const handleSelectPhysicalState = useCallback(
    (state: PhysicalState) => {
      const nextSession = applyManualPhysicalState(sessionRef.current, state);
      const studioAiReady =
        profileRef.current.preferences.repertoireSource === 'studio' &&
        isLlmReady(llmConfigRef.current, { agyHarnessAvailable: agyHarnessAvailableRef.current });
      setSession(nextSession);
      invalidatePrefetch(profileRef.current, nextSession, undefined, {
        warmAfter: !studioAiReady,
      });
      if (studioAiReady) {
        void serveNextEtude({
          sessionOverride: nextSession,
        });
      }
    },
    [invalidatePrefetch, serveNextEtude],
  );

  const handleSelectFocusMode = useCallback(
    (mode: WorkoutFocusMode) => {
      const nextSession = applyManualFocusMode(sessionRef.current, mode);
      const studioAiReady =
        profileRef.current.preferences.repertoireSource === 'studio' &&
        isLlmReady(llmConfigRef.current, { agyHarnessAvailable: agyHarnessAvailableRef.current });
      setSession(nextSession);
      invalidatePrefetch(profileRef.current, nextSession, undefined, {
        warmAfter: !studioAiReady,
      });
      if (studioAiReady) {
        void serveNextEtude({
          sessionOverride: nextSession,
        });
      }
    },
    [invalidatePrefetch, serveNextEtude],
  );

  const handleSelectComfortLevel = useCallback(
    (level: ComfortLevel) => {
      const nextProfile = applyComfortLevel(profileRef.current, level);
      const studioAiReady =
        nextProfile.preferences.repertoireSource === 'studio' &&
        isLlmReady(llmConfigRef.current, { agyHarnessAvailable: agyHarnessAvailableRef.current });
      setProfile(nextProfile);
      invalidatePrefetch(nextProfile, sessionRef.current, undefined, {
        warmAfter: !studioAiReady,
      });
      if (studioAiReady) {
        void serveNextEtude({
          profileOverride: nextProfile,
        });
      }
    },
    [invalidatePrefetch, serveNextEtude],
  );

  const handleSelectRepertoireSource = useCallback(
    (mode: RepertoireSourceMode) => {
      setStudioError(null);
      const nextProfile: PlayerProfile = {
        ...profileRef.current,
        updatedAt: new Date().toISOString(),
        preferences: {
          ...profileRef.current.preferences,
          repertoireSource: mode,
        },
      };
      setProfile(nextProfile);
      invalidatePrefetch(nextProfile, sessionRef.current);
      if (mode === 'classics') {
        const current = sessionEtudesRef.current[currentIndexRef.current];
        if (!current || !isReferenceEtude(current)) {
          void serveNextEtude({
            profileOverride: nextProfile,
            replaceCurrent: Boolean(current && current.source !== 'llm'),
          });
        }
      } else if (isLlmReady(llmConfigRef.current, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
        const current = sessionEtudesRef.current[currentIndexRef.current];
        if (!current || current.source !== 'llm') {
          void serveNextEtude({
            profileOverride: nextProfile,
          });
        } else {
          ensureDualPrefetch(nextProfile, sessionRef.current, llmConfigRef.current);
        }
      }
    },
    [ensureDualPrefetch, invalidatePrefetch, serveNextEtude],
  );

  const handleToggleClassicComposer = useCallback(
    (composer: string) => {
      const prev = profileRef.current;
      const allComposers = getReferenceComposers();
      const validSaved = (prev.preferences.selectedClassicComposers ?? []).filter((c) =>
        allComposers.includes(c),
      );
      const current = validSaved.length > 0 ? validSaved : [...allComposers];
      const exists = current.includes(composer);
      if (exists && current.length <= 1) {
        return;
      }
      const nextComposers = exists
        ? current.filter((c) => c !== composer)
        : [...current, composer];
      const nextProfile: PlayerProfile = {
        ...prev,
        updatedAt: new Date().toISOString(),
        preferences: {
          ...prev.preferences,
          selectedClassicComposers: nextComposers,
        },
      };
      setProfile(nextProfile);
      invalidatePrefetch(nextProfile, sessionRef.current);
    },
    [invalidatePrefetch],
  );

  const handleResetClassicComposers = useCallback(() => {
    const nextProfile: PlayerProfile = {
      ...profileRef.current,
      updatedAt: new Date().toISOString(),
      preferences: {
        ...profileRef.current.preferences,
        selectedClassicComposers: [],
      },
    };
    setProfile(nextProfile);
    invalidatePrefetch(nextProfile, sessionRef.current);
  }, [invalidatePrefetch]);

  const handleToggleClassicsFavoritesOnly = useCallback(() => {
    const nextValue = !profileRef.current.preferences.classicsFavoritesOnly;
    const nextProfile: PlayerProfile = {
      ...profileRef.current,
      updatedAt: new Date().toISOString(),
      preferences: {
        ...profileRef.current.preferences,
        classicsFavoritesOnly: nextValue,
      },
    };
    setProfile(nextProfile);
    invalidatePrefetch(nextProfile, sessionRef.current);
    if (nextValue) {
      const favIds = getBookmarkedReferenceIds(profileRef.current.bookmarks);
      if (favIds.length === 0) {
        setStatusToast('Bookmark a Classics etude with ★ in the top bar first');
      }
    }
  }, [invalidatePrefetch]);

  const handleSelectReferenceExcerpt = useCallback(
    (excerptId: string, bowingVariant?: string, onLoadedToast?: string) => {
      const variant = bowingVariant ?? referenceBowingVariant;
      if (bowingVariant) setReferenceBowingVariant(bowingVariant);
      const nextProfile: PlayerProfile = {
        ...profileRef.current,
        updatedAt: new Date().toISOString(),
        preferences: {
          ...profileRef.current.preferences,
          repertoireSource: 'classics',
        },
      };
      setProfile(nextProfile);
      void (async () => {
        try {
          const refEtude = await loadReferenceEtude(excerptId, variant, {
            viewport: getCurrentViewport(),
          });
          setRepertoireCatalogTick((n) => n + 1);
          setRepertoireError(null);
          recentReferenceIdsRef.current = [
            ...recentReferenceIdsRef.current.slice(-10),
            normalizeReferenceId(excerptId),
          ];
          appendAndSelectEtude(refEtude);
          if (onLoadedToast) {
            setStatusToast(onLoadedToast);
          }
        } catch (err) {
          setRepertoireError(
            err instanceof Error ? err.message : 'Unable to load Classic repertoire excerpt.',
          );
        }
      })();
    },
    [appendAndSelectEtude, referenceBowingVariant],
  );

  const handleSelectReferenceBowing = useCallback((bowingVariant: string) => {
    setReferenceBowingVariant(bowingVariant);
    const active = sessionEtudesRef.current[currentIndexRef.current];
    if (active && isReferenceEtude(active)) {
      const { id: workId, startBar } = parseReferenceId(active.id);
      const targetIndex = currentIndexRef.current;
      void (async () => {
        try {
          const updated = await loadReferenceEtude(workId, bowingVariant, {
            viewport: getCurrentViewport(),
            ...(startBar !== undefined ? { startBar } : {}),
          });
          setSessionEtudes((prev) => {
            if (!prev[targetIndex]) return prev;
            const next = [...prev];
            next[targetIndex] = updated;
            return next;
          });
        } catch (err) {
          setStatusToast(
            err instanceof Error ? err.message : 'Could not apply bowing variant.',
          );
        }
      })();
    }
  }, []);

  const handleClearSteer = useCallback(() => {
    const nextSession = applySteerToSession(sessionRef.current, null);
    setSession(nextSession);
    setSteerConfirmation(null);
    invalidatePrefetch(profileRef.current, nextSession);
  }, [invalidatePrefetch]);

  // Holistic Coach Notes handlers
  const handleUpdatePracticeNotes = useCallback((patch: Partial<PracticeNotes>) => {
    const merged: PracticeNotes = {
      ...practiceNotesRef.current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const nextRawState: PracticeNotes = {
      shortTermSession: merged.shortTermSession,
      recentSessions: merged.recentSessions ?? [],
      longTermStyle: merged.longTermStyle,
      updatedAt: merged.updatedAt,
    };
    setPracticeNotes(nextRawState);
    savePracticeNotes(nextRawState);
  }, []);

  const handleClearShortTermNotes = useCallback(() => {
    const cleared = clearShortTermSessionNotes(practiceNotesRef.current);
    setPracticeNotes(cleared);
    setStatusToast('New session started — archived previous focus');
  }, []);

  const handleDownloadPracticeNotesMd = useCallback(() => {
    const md = serializePracticeNotesMd(practiceNotesRef.current);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = JOURNAL_FILENAME;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleImportPracticeNotesMd = useCallback((markdownText: string) => {
    try {
      const imported = importPracticeNotesMd(markdownText);
      setPracticeNotes(imported);
      return { ok: true, message: `Loaded ${JOURNAL_FILENAME} cleanly.` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid Markdown file.',
      };
    }
  }, []);

  const handleResetPracticeNotes = useCallback(() => {
    const fresh = resetPracticeNotes();
    setPracticeNotes(fresh);
  }, []);

  // Execute Gemini Semantic Steer (Native Audio OR Spoken/Typed Text — zero regex NLU!)
  const runSemanticSteer = useCallback(
    async (
      input: SteerInput,
      source: 'voice_audio' | 'voice_speech_api' | 'text',
      configOverride?: LlmProviderConfig,
    ) => {
      const activeConfig = configOverride ?? llmConfigRef.current;
      const activeProfile = profileRef.current;
      const activeSession = sessionRef.current;
      const activeNotes = practiceNotesRef.current;
      const activeEtude = sessionEtudesRef.current[currentIndexRef.current] ?? null;

      if (!isLlmReady(activeConfig, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
        setPendingSteer({
          input,
          source,
          previewText:
            input.kind === 'text'
              ? input.transcript
              : 'Voice steer clip ready to send once AI is connected',
        });
        setConnectAiModalOpen(true);
        return;
      }

      setManualVoiceError(null);
      setIsSteerBusy(true);

      const undoSnapshot: SteerUndoSnapshot = {
        profile: activeProfile,
        session: activeSession,
        practiceNotes: activeNotes,
        currentIndex: currentIndexRef.current,
        sessionEtudes: sessionEtudesRef.current,
      };

      try {
        const result = await executeSemanticSteer(
          input,
          {
            currentEtude: activeEtude,
            activeSteer: activeSession.activeSteer,
            profile: activeProfile,
          },
          activeConfig,
          activeSession,
          activeNotes,
        );

        if (result.status === 'needs_llm') {
          setPendingSteer({
            input,
            source,
            previewText:
              input.kind === 'text'
                ? input.transcript
                : 'Voice steer clip ready to send once Gemini is connected',
          });
          setConnectAiModalOpen(true);
          return;
        }

        if (result.status === 'error') {
          setManualVoiceError(result.errorMessage || result.coachingReply);
          return;
        }

        steerUndoRef.current = undoSnapshot;

        let nextProfile = activeProfile;
        let nextSession = applySteerToSession(activeSession, result.sessionSteer);

        if (result.profileAdjustments && result.profileAdjustments.length > 0) {
          nextProfile = applySteerProfileAdjustments(nextProfile, result.profileAdjustments);
        }

        if (result.inferredFrictionTags.length > 0) {
          const frictionSkill =
            activeEtude?.skillId ??
            nextSession.recentSkills[nextSession.recentSkills.length - 1] ??
            'bowing';
          nextProfile = applySteerFrictionTags(
            nextProfile,
            frictionSkill,
            result.inferredFrictionTags,
          );
        }

        const logEntry: SteerLogEntry = {
          id: `steer_${Date.now().toString(36)}`,
          transcript: result.transcript,
          summary: result.sessionSteer?.summaryLabel || result.coachingReply,
          physicalState: result.sessionSteer?.physicalState ?? nextSession.physicalState,
          inferredFrictionTags: result.inferredFrictionTags,
          source,
          timestamp: new Date().toISOString(),
        };
        nextProfile = appendSteerLog(nextProfile, logEntry);

        // Holistically rewrite bounded Short-Term & Long-Term Practice Notes (never append raw log!)
        const nextNotes = applyHolisticNoteUpdates(activeNotes, {
          updatedShortTermNotes:
            result.updatedShortTermNotes ??
            (result.sessionSteer?.summaryLabel || result.transcript
              ? `- ${result.sessionSteer?.summaryLabel ? `${result.sessionSteer.summaryLabel}: ` : ''}${result.coachingReply}`
              : undefined),
          updatedLongTermNotes: result.updatedLongTermNotes,
        });
        setPracticeNotes(nextNotes);

        // Apply UI commands if requested
        const prefPatch: Partial<PlayerPreferences> = {};
        let shouldGoPrev = false;
        for (const cmd of result.commands) {
          if (cmd === 'bookmark_current' && activeEtude) {
            nextProfile = toggleBookmark(nextProfile, activeEtude);
          } else if (cmd === 'clear_steer') {
            nextSession = applySteerToSession(nextSession, null);
          } else if (cmd === 'show_fingerings') {
            prefPatch.showFingerings = true;
          } else if (cmd === 'hide_fingerings') {
            prefPatch.showFingerings = false;
          } else if (cmd === 'show_bowings') {
            prefPatch.showBowings = true;
          } else if (cmd === 'hide_bowings') {
            prefPatch.showBowings = false;
          } else if (cmd === 'show_hints') {
            prefPatch.showHints = true;
          } else if (cmd === 'hide_hints') {
            prefPatch.showHints = false;
          } else if (cmd === 'previous_etude') {
            shouldGoPrev = true;
          }
        }

        if (Object.keys(prefPatch).length > 0) {
          nextProfile = {
            ...nextProfile,
            preferences: {
              ...nextProfile.preferences,
              ...prefPatch,
            },
          };
        }

        setProfile(nextProfile);
        setSession(nextSession);
        invalidatePrefetch(nextProfile, nextSession, activeConfig);
        setSteerConfirmation({
          id: logEntry.id,
          transcript: result.transcript,
          coachingReply: result.coachingReply,
          summaryLabel: result.sessionSteer?.summaryLabel,
          canUndo: true,
        });

        if (shouldGoPrev) {
          handlePrevious();
        } else if (result.shouldAdvance || result.generatedEtude) {
          await serveNextEtude({
            etudeOverride: result.generatedEtude,
            request: result.nextRequestOverrides,
            profileOverride: nextProfile,
            sessionOverride: nextSession,
          });
        }
      } finally {
        setIsSteerBusy(false);
      }
    },
    [handlePrevious, invalidatePrefetch, serveNextEtude],
  );

  const handleUndoSteer = useCallback(() => {
    const snap = steerUndoRef.current;
    if (!snap) return;
    setProfile(snap.profile);
    setSession(snap.session);
    setPracticeNotes(savePracticeNotes(snap.practiceNotes));
    setSessionEtudes(snap.sessionEtudes);
    setCurrentIndex(snap.currentIndex);
    steerUndoRef.current = null;
    setSteerConfirmation(null);
    invalidatePrefetch(snap.profile, snap.session);
  }, [invalidatePrefetch]);

  const voiceSteer = useVoiceSteer({
    mode: llmConfig.audioInputMode,
    maxDurationSec: 12,
    onCapture: (input, source) => {
      void runSemanticSteer(input, source);
    },
  });

  // Subscribe to live AGY push events (etude or classic pushed directly onto the ScoreStage)
  useEffect(() => {
    if (!agyHarnessAvailable || typeof EventSource === 'undefined') return;
    const es = new EventSource('./__agy/events');
    const handlePush = (ev: MessageEvent<string>) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>;
        if (data.type === 'etude' && data.etude && typeof data.etude === 'object') {
          const report = validateAndRepairEtude(data.etude as Etude);
          const pushedEtude: Etude = {
            ...report.etude,
            source: 'llm',
            llmMeta: report.etude.llmMeta ?? {
              provider: 'agy_harness',
              model: 'agy-subagent',
              repairedCount: report.issues.filter((i) => i.severity === 'repaired').length,
            },
          };
          setStudioError(null);
          setProfile((prev) =>
            prev.preferences.repertoireSource === 'studio'
              ? prev
              : {
                  ...prev,
                  updatedAt: new Date().toISOString(),
                  preferences: { ...prev.preferences, repertoireSource: 'studio' },
                },
          );
          appendAndSelectEtude(pushedEtude);
          const reply =
            typeof data.coachingReply === 'string' && data.coachingReply.trim()
              ? data.coachingReply.trim()
              : `Loaded "${pushedEtude.title}" from AGY`;
          setStatusToast(reply);
        } else if (data.type === 'classic' && typeof data.excerptId === 'string') {
          const variant =
            typeof data.bowingVariant === 'string' && data.bowingVariant.trim()
              ? data.bowingVariant.trim()
              : undefined;
          const reply =
            typeof data.coachingReply === 'string' && data.coachingReply.trim()
              ? data.coachingReply.trim()
              : undefined;
          handleSelectReferenceExcerpt(data.excerptId, variant, reply);
        }
      } catch {
        // Ignore malformed push payloads
      }
    };
    es.addEventListener('push', handlePush as EventListener);
    return () => {
      es.removeEventListener('push', handlePush as EventListener);
      es.close();
    };
  }, [agyHarnessAvailable, appendAndSelectEtude, handleSelectReferenceExcerpt]);

  const handleToggleVoiceSteer = useCallback(() => {
    if (voiceSteer.isListening) {
      voiceSteer.stopAndSubmit();
      return;
    }
    if (!isLlmReady(llmConfigRef.current, { agyHarnessAvailable: agyHarnessAvailableRef.current })) {
      connectReasonRef.current = 'voice';
      setPendingSteer(null);
      setConnectAiModalOpen(true);
      return;
    }
    setManualVoiceError(null);
    voiceSteer.startListening();
  }, [voiceSteer]);

  const handleQuickConnectGemini = useCallback(
    (apiKey: string) => {
      const nextConfig: LlmProviderConfig = {
        ...llmConfigRef.current,
        enabled: true,
        provider: 'gemini',
        apiKey: apiKey.trim(),
        model: llmConfigRef.current.model || GEMINI_DEFAULT_MODEL,
      };
      llmConfigRef.current = nextConfig;
      setLlmConfig(nextConfig);
      saveLlmConfig(nextConfig);
      setConnectAiModalOpen(false);
      setClassicsAiNotice(null);
      setStudioError(null);

      const pending = pendingSteer;
      setPendingSteer(null);
      if (pending) {
        void runSemanticSteer(pending.input, pending.source, nextConfig);
      } else if (connectReasonRef.current === 'voice') {
        connectReasonRef.current = 'stage';
        voiceSteer.startListening();
      } else if (
        profileRef.current.preferences.repertoireSource === 'studio' &&
        sessionEtudesRef.current[currentIndexRef.current]?.source !== 'llm'
      ) {
        void serveNextEtude({
          configOverride: nextConfig,
          profileOverride: profileRef.current,
        });
      }
    },
    [pendingSteer, runSemanticSteer, serveNextEtude, voiceSteer],
  );

  const handleQuickConnectAgyHarness = useCallback(() => {
    const nextConfig: LlmProviderConfig = {
      ...llmConfigRef.current,
      enabled: true,
      provider: 'agy_harness',
      apiKey: '',
    };
    llmConfigRef.current = nextConfig;
    setLlmConfig(nextConfig);
    saveLlmConfig(nextConfig);
    setConnectAiModalOpen(false);
    setClassicsAiNotice(null);
    setStudioError(null);

    const pending = pendingSteer;
    setPendingSteer(null);
    if (pending) {
      void runSemanticSteer(pending.input, pending.source, nextConfig);
    } else if (connectReasonRef.current === 'voice') {
      connectReasonRef.current = 'stage';
      voiceSteer.startListening();
    } else if (
      profileRef.current.preferences.repertoireSource === 'studio' &&
      sessionEtudesRef.current[currentIndexRef.current]?.source !== 'llm'
    ) {
      void serveNextEtude({
        configOverride: nextConfig,
        profileOverride: profileRef.current,
      });
    }
  }, [pendingSteer, runSemanticSteer, serveNextEtude, voiceSteer]);

  const handleComposeWithAi = useCallback(
    (freeformPrompt: string) => {
      setAiDrawerOpen(false);
      void serveNextEtude({
        freeformPrompt,
        request: {
          enginePreference: 'llm',
          freeformPrompt,
        },
      });
    },
    [serveNextEtude],
  );

  const handleExportProfile = useCallback(() => {
    const json = exportProfileJson(profileRef.current);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caprice-studio-profile-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleImportProfile = useCallback((jsonText: string) => {
    try {
      const imported = importProfileJson(jsonText);
      setProfile(imported);
      saveProfile(imported);
      return { ok: true, message: 'Backup restored cleanly.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid backup JSON.',
      };
    }
  }, []);

  const handleResetProfile = useCallback(() => {
    const fresh = resetProfile('solid_returning');
    const freshSession = createInitialSession();
    setStudioError(null);
    setClassicsAiNotice(null);
    setProfile(fresh);
    setSession(freshSession);
    setSessionEtudes([]);
    setCurrentIndex(0);
    setSteerConfirmation(null);
    invalidatePrefetch(fresh, freshSession);
    void loadOpeningClassicEtude(fresh);
  }, [invalidatePrefetch, loadOpeningClassicEtude]);

  // Input-safe Bluetooth foot-pedal & keyboard shortcuts (ZERO 1-4 rating keys!)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? '';
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        if (e.key === 'Escape') {
          setTypedSteerOpen(false);
          setConnectAiModalOpen(false);
          setAiDrawerOpen(false);
          setWorkoutMixOpen(false);
          setHistoryOpen(false);
          setDisplayPopoverOpen(false);
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (connectAiModalOpen) setConnectAiModalOpen(false);
        else if (typedSteerOpen) setTypedSteerOpen(false);
        else if (displayPopoverOpen) setDisplayPopoverOpen(false);
        else if (workoutMixOpen) setWorkoutMixOpen(false);
        else if (aiDrawerOpen) setAiDrawerOpen(false);
        else if (historyOpen) setHistoryOpen(false);
        else if (voiceSteer.isListening) voiceSteer.cancelListening();
        else if (standMode) setStandMode(false);
        return;
      }

      // Suppress stand navigation shortcuts while a modal/drawer is open
      const modalOrDrawerOpen =
        connectAiModalOpen || workoutMixOpen || aiDrawerOpen || historyOpen || typedSteerOpen;
      if (modalOrDrawerOpen) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        handleNext();
        return;
      }
      if (e.key === ' ') {
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        handleNext();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrevious();
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'v' || lower === 'm') {
        e.preventDefault();
        handleToggleVoiceSteer();
      } else if (e.key === '/') {
        e.preventDefault();
        setTypedSteerOpen((o) => !o);
      } else if (lower === 'f') {
        e.preventDefault();
        setDisplayPopoverOpen(false);
        setStandMode((s) => !s);
      } else if (lower === 'g') {
        e.preventDefault();
        handleUpdatePreferences({ showFingerings: !profileRef.current.preferences.showFingerings });
      } else if (lower === 'b') {
        e.preventDefault();
        handleUpdatePreferences({ showBowings: !profileRef.current.preferences.showBowings });
      } else if (lower === 'h') {
        e.preventDefault();
        handleUpdatePreferences({ showHints: !profileRef.current.preferences.showHints });
      } else if (lower === 'r') {
        e.preventDefault();
        handleRegenerate();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    aiDrawerOpen,
    connectAiModalOpen,
    displayPopoverOpen,
    handleNext,
    handlePrevious,
    handleRegenerate,
    handleToggleVoiceSteer,
    handleUpdatePreferences,
    historyOpen,
    standMode,
    typedSteerOpen,
    voiceSteer,
    workoutMixOpen,
  ]);

  const combinedVoiceError = manualVoiceError || voiceSteer.error;
  const repertoireSource = profile.preferences.repertoireSource ?? 'classics';
  const classicsFavoritesOnly = Boolean(profile.preferences.classicsFavoritesOnly);
  const availableClassicComposers = getReferenceComposers();
  const validSelectedComposers = (profile.preferences.selectedClassicComposers ?? []).filter((c) =>
    availableClassicComposers.includes(c),
  );
  const selectedClassicComposers =
    validSelectedComposers.length > 0 ? validSelectedComposers : [...availableClassicComposers];
  const hasCustomClassicsFilter =
    availableClassicComposers.length > 0 &&
    selectedClassicComposers.length < availableClassicComposers.length;
  const favoriteClassicsCount = getBookmarkedReferenceIds(profile.bookmarks).length;
  const activeReferenceId =
    currentEtude && isReferenceEtude(currentEtude)
      ? normalizeReferenceId(currentEtude.id)
      : null;

  return (
    <div className="stand-shell flex h-[100dvh] w-full flex-col overflow-hidden">
      {!standMode && (
        <TopBar
          etude={currentEtude}
          repertoireSource={repertoireSource}
          classicsFavoritesOnly={classicsFavoritesOnly}
          favoriteClassicsCount={favoriteClassicsCount}
          hasCustomClassicsFilter={hasCustomClassicsFilter}
          activeSteer={session.activeSteer}
          physicalState={session.physicalState}
          focusMode={session.focusMode}
          sessionCompletedCount={session.etudesCompleted}
          sessionElapsedMinutes={sessionElapsedMinutes}
          isBookmarked={isBookmarked}
          isAiConnected={isAiConnected}
          displayPopoverOpen={displayPopoverOpen}
          onSelectRepertoireSource={handleSelectRepertoireSource}
          onClearSteer={handleClearSteer}
          onToggleBookmark={() => handleToggleBookmark(currentEtude)}
          onOpenWorkoutMix={() => {
            setDisplayPopoverOpen(false);
            setWorkoutMixOpen(true);
          }}
          onOpenAiDrawer={() => {
            setDisplayPopoverOpen(false);
            setAiDrawerTab('notes');
            setAiDrawerOpen(true);
          }}
          onOpenHistory={() => {
            setDisplayPopoverOpen(false);
            setHistoryOpen(true);
          }}
          onToggleDisplayPopover={() => setDisplayPopoverOpen((o) => !o)}
        />
      )}

      <ScoreStage
        etude={currentEtude}
        renderOptions={renderOptions}
        repertoireSource={repertoireSource}
        isAiConnected={isAiConnected}
        aiProviderLabel={aiProviderLabel}
        studioError={studioError}
        repertoireError={repertoireError}
        classicsAiNotice={classicsAiNotice}
        standMode={standMode}
        isComposingAi={isComposingAi}
        composingStatusText={composingStatusText}
        canGoPrevious={canGoPrevious}
        onRegenerate={handleRegenerate}
        onPrevious={handlePrevious}
        onNext={handleNext}
        onCancelComposing={handleCancelComposing}
        onConnectGemini={() => {
          connectReasonRef.current = 'stage';
          setAiDrawerTab('gemini');
          setAiDrawerOpen(true);
        }}
        onSwitchToClassics={() => handleSelectRepertoireSource('classics')}
        onRetryStudio={() => void serveNextEtude({ replaceCurrent: true })}
        onRetryRepertoire={() => void loadOpeningClassicEtude(profileRef.current)}
        onDismissClassicsNotice={() => setClassicsAiNotice(null)}
      />

      {!standMode && (
        <ActionDock
          canGoPrevious={canGoPrevious}
          mirrorDock={profile.preferences.mirrorDock}
          isListening={voiceSteer.isListening}
          isSteerBusy={isSteerBusy}
          isGenerating={isComposingAi}
          typedSteerOpen={typedSteerOpen}
          recordingSeconds={voiceSteer.recordingSeconds}
          onPrevious={handlePrevious}
          onToggleTypedSteer={() => setTypedSteerOpen((o) => !o)}
          onToggleVoiceSteer={handleToggleVoiceSteer}
          onNext={handleNext}
        />
      )}

      {/* Full-Screen Stand Mode Floating Corner Pill (ultra-clean, zero rating clutter) */}
      {standMode && (
        <div className="no-print fixed bottom-4 right-4 z-20 flex flex-col items-end gap-2">
          <div
            className="flex items-center gap-1.5 rounded-full p-1.5 shadow-xl backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink-primary)',
            }}
          >
            <button
              type="button"
              onClick={handleToggleVoiceSteer}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-95 ${
                voiceSteer.isListening ? 'animate-mic-pulse' : ''
              }`}
              style={{
                backgroundColor: voiceSteer.isListening
                  ? 'var(--mic-listening)'
                  : 'var(--bg-subtle)',
                color: voiceSteer.isListening ? '#FFFFFF' : 'var(--accent-primary)',
              }}
              aria-label="Speak steer"
            >
              {voiceSteer.isListening ? (
                <Square className="h-4 w-4 fill-current" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleNext}
              className="flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-primary-ink)',
              }}
              aria-label="Next Etude"
            >
              <span>Next</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setStandMode(false)}
              className="flex h-10 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium"
              style={{ color: 'var(--ink-secondary)' }}
              aria-label="Exit Full-Screen Stand Mode"
              title="Exit Stand Mode (Esc / F)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      )}

      {/* Between-Etude Voice / Typed Steer + 1-Field Connect Gemini Sheet */}
      <VoiceSteerOverlay
        isListening={voiceSteer.isListening}
        isSteerBusy={isSteerBusy}
        activeCaptureMode={voiceSteer.activeMode}
        interimTranscript={voiceSteer.interimTranscript}
        recordingSeconds={voiceSteer.recordingSeconds}
        maxDurationSec={voiceSteer.maxDurationSec}
        voiceError={combinedVoiceError}
        confirmation={steerConfirmation}
        typedSteerOpen={typedSteerOpen}
        mirrorDock={profile.preferences.mirrorDock}
        connectAiModalOpen={connectAiModalOpen}
        pendingSteerText={pendingSteer?.previewText ?? null}
        agyHarnessAvailable={agyHarnessAvailable}
        aiProviderLabel={aiProviderLabel}
        onStopAndSubmitVoice={voiceSteer.stopAndSubmit}
        onCancelVoice={voiceSteer.cancelListening}
        onDismissVoiceError={() => {
          setManualVoiceError(null);
          voiceSteer.clearError();
        }}
        onOpenTypedSteer={() => setTypedSteerOpen(true)}
        onCloseTypedSteer={() => setTypedSteerOpen(false)}
        onSubmitTypedSteer={(text) => {
          void runSemanticSteer({ kind: 'text', transcript: text }, 'text');
        }}
        onDismissConfirmation={() => setSteerConfirmation(null)}
        onUndoSteer={handleUndoSteer}
        onCloseConnectAiModal={() => {
          setConnectAiModalOpen(false);
          setPendingSteer(null);
        }}
        onQuickConnectGemini={handleQuickConnectGemini}
        onQuickConnectAgyHarness={handleQuickConnectAgyHarness}
        onOpenFullAiSettings={() => {
          setAiDrawerTab('gemini');
          setAiDrawerOpen(true);
        }}
      />

      {/* Stand Display & Ergonomics Popover */}
      <StandDisplayPopover
        open={displayPopoverOpen}
        preferences={profile.preferences}
        onUpdatePreferences={handleUpdatePreferences}
        onEnterStandMode={() => setStandMode(true)}
        onClose={() => setDisplayPopoverOpen(false)}
      />

      {/* Practice Focus, Physical State, Comfort Level & Classics Library Drawer */}
      <WorkoutMixDrawer
        open={workoutMixOpen}
        profile={profile}
        repertoireSource={repertoireSource}
        selectedClassicComposers={selectedClassicComposers}
        classicsFavoritesOnly={classicsFavoritesOnly}
        activeReferenceId={activeReferenceId}
        referenceBowingVariant={referenceBowingVariant}
        focusMode={session.focusMode}
        physicalState={session.physicalState}
        activeSteer={session.activeSteer}
        onSelectRepertoireSource={handleSelectRepertoireSource}
        onToggleClassicComposer={handleToggleClassicComposer}
        onResetClassicComposers={handleResetClassicComposers}
        onToggleClassicsFavoritesOnly={handleToggleClassicsFavoritesOnly}
        onSelectReferenceExcerpt={handleSelectReferenceExcerpt}
        onSelectReferenceBowing={handleSelectReferenceBowing}
        onSelectFocusMode={handleSelectFocusMode}
        onSelectPhysicalState={handleSelectPhysicalState}
        onSelectComfortLevel={handleSelectComfortLevel}
        onClearSteer={handleClearSteer}
        onClose={() => setWorkoutMixOpen(false)}
      />

      {/* Journal & AI Drawer (Coach Notes, Compose, Gemini BYOK / AGY Harness) */}
      <AiComposerDrawer
        open={aiDrawerOpen}
        initialTab={aiDrawerTab}
        profile={profile}
        practiceNotes={practiceNotes}
        llmConfig={llmConfig}
        agyHarnessAvailable={agyHarnessAvailable}
        isComposing={isComposingAi}
        onUpdatePracticeNotes={handleUpdatePracticeNotes}
        onClearShortTermNotes={handleClearShortTermNotes}
        onDownloadPracticeNotesMd={handleDownloadPracticeNotesMd}
        onImportPracticeNotesMd={handleImportPracticeNotesMd}
        onResetPracticeNotes={handleResetPracticeNotes}
        onSaveLlmConfig={(nextCfg) => {
          const prevBackend = getPrefetchBackendKind(
            llmConfigRef.current,
            agyHarnessAvailableRef.current,
          );
          const nextBackend = getPrefetchBackendKind(
            nextCfg,
            agyHarnessAvailableRef.current,
          );
          llmConfigRef.current = nextCfg;
          setLlmConfig(nextCfg);
          saveLlmConfig(nextCfg);
          setClassicsAiNotice(null);
          setStudioError(null);
          const needsFreshStudioEtude =
            isLlmReady(nextCfg, { agyHarnessAvailable: agyHarnessAvailableRef.current }) &&
            profileRef.current.preferences.repertoireSource === 'studio' &&
            sessionEtudesRef.current[currentIndexRef.current]?.source !== 'llm';
          if (prevBackend !== nextBackend) {
            invalidatePrefetch(profileRef.current, sessionRef.current, nextCfg, {
              warmAfter: !needsFreshStudioEtude,
            });
          }
          if (needsFreshStudioEtude) {
            setAiDrawerOpen(false);
            void serveNextEtude({
              configOverride: nextCfg,
              profileOverride: profileRef.current,
            });
          }
        }}
        onFetchModels={fetchAvailableModels}
        onTestConnection={testLlmConnection}
        onComposeWithAi={handleComposeWithAi}
        onExportProfile={handleExportProfile}
        onImportProfile={handleImportProfile}
        onResetProfile={handleResetProfile}
        onClose={() => setAiDrawerOpen(false)}
      />

      {/* Session History & Bookmarked Favorites Drawer */}
      <HistoryDrawer
        open={historyOpen}
        currentEtudeId={currentEtude?.id ?? ''}
        sessionEtudes={sessionEtudes}
        bookmarks={profile.bookmarks}
        onOpenEtude={(openedEtude) => {
          const existingIdx = sessionEtudesRef.current.findIndex((e) => e.id === openedEtude.id);
          if (existingIdx !== -1 && sessionEtudesRef.current[existingIdx].measures.length > 0) {
            setCurrentIndex(existingIdx);
            setHistoryOpen(false);
            return;
          }
          if (isReferenceEtude(openedEtude) && openedEtude.measures.length === 0) {
            const { id: workId, startBar } = parseReferenceId(openedEtude.id);
            const variant = openedEtude.bowingPatternId ?? referenceBowingVariantRef.current;
            setHistoryOpen(false);
            void loadReferenceEtude(workId, variant, {
              viewport: getCurrentViewport(),
              ...(startBar !== undefined ? { startBar } : {}),
            })
              .then((reloaded) => {
                setRepertoireError(null);
                appendAndSelectEtude(reloaded);
              })
              .catch((err) => {
                setRepertoireError(
                  err instanceof Error ? err.message : 'Unable to reopen bookmarked Classic study.',
                );
              });
            return;
          }
          appendAndSelectEtude(openedEtude);
          setHistoryOpen(false);
        }}
        onToggleBookmark={handleToggleBookmark}
        onClose={() => setHistoryOpen(false)}
      />

      {/* Brief Status Toast */}
      {statusToast && (
        <div className="no-print pointer-events-none fixed inset-x-3 bottom-6 z-50 flex justify-center sm:bottom-8">
          <div
            role="status"
            aria-live="polite"
            className="animate-toast-rise pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium shadow-xl backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--steer-confirm)',
              color: 'var(--ink-primary)',
            }}
          >
            <CheckCircle2
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--steer-confirm)' }}
            />
            <span>{statusToast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
