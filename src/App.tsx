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
  fetchAvailableModels,
  GEMINI_DEFAULT_MODEL,
  generateLlmEtude,
  isLlmConfigured,
  pickClassicWithGemini,
  testLlmConnection,
} from './engine/llmClient';
import {
  REFERENCE_COMPOSERS,
  REFERENCE_EXCERPTS,
  getReferenceEtude,
  isReferenceEtude,
  selectRandomReferenceEtude,
} from './engine/referenceLibrary';
import { executeSemanticSteer } from './engine/steer';
import {
  exportProfileJson,
  importProfileJson,
  loadLlmConfig,
  loadProfile,
  resetProfile,
  saveLlmConfig,
  saveProfile,
  toggleBookmark,
} from './engine/storage';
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

function buildOpeningEtude(initialProfile: PlayerProfile): Etude {
  return selectRandomReferenceEtude(
    [],
    initialProfile.preferences.selectedClassicComposers,
  );
}

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [llmConfig, setLlmConfig] = useState<LlmProviderConfig>(() => loadLlmConfig());
  const [practiceNotes, setPracticeNotes] = useState<PracticeNotes>(() => loadPracticeNotes());
  const [session, setSession] = useState<SessionState>(() => createInitialSession());

  const [sessionEtudes, setSessionEtudes] = useState<Etude[]>(() => [
    buildOpeningEtude(profile),
  ]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [referenceBowingVariant, setReferenceBowingVariant] = useState('detache');
  const recentReferenceIdsRef = useRef<string[]>([]);
  const connectReasonRef = useRef<'voice' | 'stage'>('stage');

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
  const steerUndoRef = useRef<SteerUndoSnapshot | null>(null);

  // Latest state refs for async callbacks
  const profileRef = useRef(profile);
  const sessionRef = useRef(session);
  const llmConfigRef = useRef(llmConfig);
  const practiceNotesRef = useRef(practiceNotes);
  const sessionEtudesRef = useRef(sessionEtudes);
  const currentIndexRef = useRef(currentIndex);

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
    practiceNotesRef.current = practiceNotes;
  }, [practiceNotes]);

  useEffect(() => {
    sessionEtudesRef.current = sessionEtudes;
  }, [sessionEtudes]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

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

  const currentEtude = sessionEtudes[currentIndex] ?? sessionEtudes[0];
  const canGoPrevious = currentIndex > 0;
  const isAiConnected = isLlmConfigured(llmConfig);

  const isBookmarked = useMemo(
    () => profile.bookmarks.some((b) => b.etude.id === currentEtude.id),
    [profile.bookmarks, currentEtude.id],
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

      if (effectiveSource === 'classics') {
        const allowedComposers =
          activeProfile.preferences.selectedClassicComposers &&
          activeProfile.preferences.selectedClassicComposers.length > 0
            ? activeProfile.preferences.selectedClassicComposers
            : [...REFERENCE_COMPOSERS];
        const candidates = REFERENCE_EXCERPTS.filter((e) =>
          allowedComposers.includes(e.composer),
        );
        const activeCandidates = candidates.length > 0 ? candidates : REFERENCE_EXCERPTS;
        const currentId = sessionEtudesRef.current[currentIndexRef.current]?.id;

        if (isLlmConfigured(activeConfig)) {
          const token = ++composeTokenRef.current;
          setIsComposingAi(true);
          setComposingStatusText('Selecting next Classic with Gemini…');
          setClassicsAiNotice(null);

          try {
            const picked = await pickClassicWithGemini(
              activeCandidates,
              recentReferenceIdsRef.current,
              practiceNotesRef.current,
              activeSession.activeSteer,
              activeConfig,
            );
            if (composeTokenRef.current !== token) return;
            const nextVariant = picked.bowingVariant ?? referenceBowingVariant;
            if (picked.bowingVariant) {
              setReferenceBowingVariant(picked.bowingVariant);
            }
            const nextRef = getReferenceEtude(picked.excerptId, nextVariant);
            const refSlug = nextRef.id.replace(/^ref_/, '').split('__')[0];
            recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), refSlug];
            if (options?.replaceCurrent) {
              setSessionEtudes((prev) => {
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
            return;
          } catch (err) {
            if (composeTokenRef.current !== token) return;
            setIsComposingAi(false);
            setComposingStatusText(undefined);
            const msg =
              err instanceof Error ? err.message : 'Gemini request failed';
            setClassicsAiNotice(
              `AI steering unavailable (${msg}) — shuffling randomly within selected Classics`,
            );
          }
        } else {
          setClassicsAiNotice(null);
        }

        const randomRef = selectRandomReferenceEtude(
          recentReferenceIdsRef.current,
          allowedComposers,
          referenceBowingVariant,
          currentId,
        );
        const refSlug = randomRef.id.replace(/^ref_/, '').split('__')[0];
        recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), refSlug];
        if (options?.replaceCurrent) {
          setSessionEtudes((prev) => {
            const next = [...prev];
            next[currentIndexRef.current] = randomRef;
            return next;
          });
        } else {
          appendAndSelectEtude(randomRef);
        }
        return;
      }

      // Studio = Pure AI-Composed ONLY (never silently fall back to local algorithmic generation)
      if (!isLlmConfigured(activeConfig)) {
        setStudioError(null);
        return;
      }

      const plan = selectNextWorkoutPlan(activeProfile, activeSession, {
        ...options?.request,
        viewport: options?.request?.viewport ?? getRequestViewport(activeProfile.preferences),
      });

      const token = ++composeTokenRef.current;
      setStudioError(null);
      setIsComposingAi(true);
      setComposingStatusText(
        options?.freeformPrompt
          ? `Composing ${plan.style === 'polo' ? 'Polo' : 'Violin'} study in ${plan.keySignature}…`
          : `Composing Gemini ${plan.skillId.replace(/_/g, ' ')} study…`,
      );

      try {
        const composed = await generateLlmEtude(
          plan,
          activeProfile,
          activeConfig,
          options?.freeformPrompt,
          activeSession,
          practiceNotesRef.current,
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
      } catch (err) {
        if (composeTokenRef.current !== token) return;
        setIsComposingAi(false);
        setComposingStatusText(undefined);
        const message =
          err instanceof Error ? err.message : 'Gemini composition failed.';
        setStudioError(message);
      }
    },
    [appendAndSelectEtude, referenceBowingVariant],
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
    setIsComposingAi(false);
    setComposingStatusText(undefined);
  }, []);

  const handleUpdatePreferences = useCallback((patch: Partial<PlayerPreferences>) => {
    setProfile((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      preferences: {
        ...prev.preferences,
        ...patch,
      },
    }));
  }, []);

  const handleToggleBookmark = useCallback(
    (targetEtude: Etude = currentEtude) => {
      setProfile((prev) => toggleBookmark(prev, targetEtude));
    },
    [currentEtude],
  );

  const handleSelectPhysicalState = useCallback(
    (state: PhysicalState) => {
      const nextSession = applyManualPhysicalState(sessionRef.current, state);
      setSession(nextSession);
      if (
        profileRef.current.preferences.repertoireSource === 'studio' &&
        isLlmConfigured(llmConfigRef.current)
      ) {
        void serveNextEtude({
          sessionOverride: nextSession,
        });
      }
    },
    [serveNextEtude],
  );

  const handleSelectFocusMode = useCallback(
    (mode: WorkoutFocusMode) => {
      const nextSession = applyManualFocusMode(sessionRef.current, mode);
      setSession(nextSession);
      if (
        profileRef.current.preferences.repertoireSource === 'studio' &&
        isLlmConfigured(llmConfigRef.current)
      ) {
        void serveNextEtude({
          sessionOverride: nextSession,
        });
      }
    },
    [serveNextEtude],
  );

  const handleSelectComfortLevel = useCallback(
    (level: ComfortLevel) => {
      const nextProfile = applyComfortLevel(profileRef.current, level);
      setProfile(nextProfile);
      if (
        nextProfile.preferences.repertoireSource === 'studio' &&
        isLlmConfigured(llmConfigRef.current)
      ) {
        void serveNextEtude({
          profileOverride: nextProfile,
        });
      }
    },
    [serveNextEtude],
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
      if (mode === 'classics') {
        const current = sessionEtudesRef.current[currentIndexRef.current];
        if (!current || !isReferenceEtude(current)) {
          void serveNextEtude({
            profileOverride: nextProfile,
            replaceCurrent: Boolean(current && current.source !== 'llm'),
          });
        }
      } else if (isLlmConfigured(llmConfigRef.current)) {
        const current = sessionEtudesRef.current[currentIndexRef.current];
        if (!current || current.source !== 'llm') {
          void serveNextEtude({
            profileOverride: nextProfile,
          });
        }
      }
    },
    [serveNextEtude],
  );

  const handleToggleClassicComposer = useCallback((composer: string) => {
    setProfile((prev) => {
      const current =
        prev.preferences.selectedClassicComposers &&
        prev.preferences.selectedClassicComposers.length > 0
          ? prev.preferences.selectedClassicComposers
          : [...REFERENCE_COMPOSERS];
      const exists = current.includes(composer);
      if (exists && current.length <= 1) {
        return prev;
      }
      const nextComposers = exists
        ? current.filter((c) => c !== composer)
        : [...current, composer];
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        preferences: {
          ...prev.preferences,
          selectedClassicComposers: nextComposers,
        },
      };
    });
  }, []);

  const handleSelectReferenceExcerpt = useCallback(
    (excerptId: string, bowingVariant?: string) => {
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
      const refEtude = getReferenceEtude(excerptId, variant);
      recentReferenceIdsRef.current = [...recentReferenceIdsRef.current.slice(-10), excerptId];
      appendAndSelectEtude(refEtude);
    },
    [appendAndSelectEtude, referenceBowingVariant],
  );

  const handleSelectReferenceBowing = useCallback(
    (bowingVariant: string) => {
      setReferenceBowingVariant(bowingVariant);
      const active = sessionEtudesRef.current[currentIndexRef.current];
      if (active && isReferenceEtude(active)) {
        const refSlug = active.id.replace(/^ref_/, '').split('__')[0];
        const updated = getReferenceEtude(refSlug, bowingVariant);
        setSessionEtudes((prev) => {
          const next = [...prev];
          next[currentIndexRef.current] = updated;
          return next;
        });
      }
    },
    [],
  );

  const handleClearSteer = useCallback(() => {
    setSession((prev) => applySteerToSession(prev, null));
    setSteerConfirmation(null);
  }, []);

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

      if (!isLlmConfigured(activeConfig)) {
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
    [handlePrevious, serveNextEtude],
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
  }, []);

  const voiceSteer = useVoiceSteer({
    mode: llmConfig.audioInputMode,
    maxDurationSec: 12,
    onCapture: (input, source) => {
      void runSemanticSteer(input, source);
    },
  });

  const handleToggleVoiceSteer = useCallback(() => {
    if (voiceSteer.isListening) {
      voiceSteer.stopAndSubmit();
      return;
    }
    if (!isLlmConfigured(llmConfigRef.current)) {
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
    const opening = buildOpeningEtude(fresh);
    setStudioError(null);
    setClassicsAiNotice(null);
    setProfile(fresh);
    setSession(freshSession);
    setSessionEtudes([opening]);
    setCurrentIndex(0);
    setSteerConfirmation(null);
  }, []);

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
  const selectedClassicComposers =
    profile.preferences.selectedClassicComposers &&
    profile.preferences.selectedClassicComposers.length > 0
      ? profile.preferences.selectedClassicComposers
      : [...REFERENCE_COMPOSERS];
  const activeReferenceId = isReferenceEtude(currentEtude)
    ? currentEtude.id.replace(/^ref_/, '').split('__')[0]
    : null;

  return (
    <div className="stand-shell flex h-[100dvh] w-full flex-col overflow-hidden">
      {!standMode && (
        <TopBar
          etude={currentEtude}
          repertoireSource={repertoireSource}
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
        studioError={studioError}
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
        activeReferenceId={activeReferenceId}
        referenceBowingVariant={referenceBowingVariant}
        focusMode={session.focusMode}
        physicalState={session.physicalState}
        activeSteer={session.activeSteer}
        onSelectRepertoireSource={handleSelectRepertoireSource}
        onToggleClassicComposer={handleToggleClassicComposer}
        onSelectReferenceExcerpt={handleSelectReferenceExcerpt}
        onSelectReferenceBowing={handleSelectReferenceBowing}
        onSelectFocusMode={handleSelectFocusMode}
        onSelectPhysicalState={handleSelectPhysicalState}
        onSelectComfortLevel={handleSelectComfortLevel}
        onClearSteer={handleClearSteer}
        onClose={() => setWorkoutMixOpen(false)}
      />

      {/* Journal & Gemini AI Drawer (Coach Notes, Compose, Gemini RAM Auth) */}
      <AiComposerDrawer
        open={aiDrawerOpen}
        initialTab={aiDrawerTab}
        profile={profile}
        practiceNotes={practiceNotes}
        llmConfig={llmConfig}
        isComposing={isComposingAi}
        onUpdatePracticeNotes={handleUpdatePracticeNotes}
        onClearShortTermNotes={handleClearShortTermNotes}
        onDownloadPracticeNotesMd={handleDownloadPracticeNotesMd}
        onImportPracticeNotesMd={handleImportPracticeNotesMd}
        onResetPracticeNotes={handleResetPracticeNotes}
        onSaveLlmConfig={(nextCfg) => {
          llmConfigRef.current = nextCfg;
          setLlmConfig(nextCfg);
          saveLlmConfig(nextCfg);
          setClassicsAiNotice(null);
          setStudioError(null);
          if (
            isLlmConfigured(nextCfg) &&
            profileRef.current.preferences.repertoireSource === 'studio' &&
            sessionEtudesRef.current[currentIndexRef.current]?.source !== 'llm'
          ) {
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
        currentEtudeId={currentEtude.id}
        sessionEtudes={sessionEtudes}
        bookmarks={profile.bookmarks}
        onOpenEtude={(openedEtude) => {
          const existingIdx = sessionEtudesRef.current.findIndex((e) => e.id === openedEtude.id);
          if (existingIdx !== -1) {
            setCurrentIndex(existingIdx);
          } else {
            appendAndSelectEtude(openedEtude);
          }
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
