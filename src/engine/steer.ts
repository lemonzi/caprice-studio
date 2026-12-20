/**
 * Semantic Between-Etude Steer Engine (100% Gemini-Driven — ZERO Rule-Based / Regex NLU).
 *
 * Accepts either:
 *   - Native audio clip ({ kind: 'audio', audioBase64, mimeType }) sent directly to Google Gemini
 *     for accurate transcription of musical vocabulary (Kreutzer, Enrico Polo, spiccato, martelé,
 *     bariolage, crossed fingers, left-hand cramping).
 *   - Spoken transcript (Web Speech API) or typed text ({ kind: 'text', transcript }) routed to Gemini.
 *
 * Injects the user's directly editable Markdown Practice Journal (`buildJournalContextForLlm`)
 * so Gemini reads the exact human-readable Coach Notes and recent steers.
 *
 * When no Gemini API key is connected in RAM, cleanly returns `{ status: 'needs_llm', ... }`
 * so the UI opens the calm 1-field Face ID / Passwords Connect Gemini sheet.
 */

import {
  ALL_FRICTION_TAGS,
  ALL_SKILL_IDS,
  type Etude,
  type EtudeStyle,
  type FrictionTag,
  type GenerationRequest,
  type LlmProviderConfig,
  type PhysicalState,
  type SessionState,
  type SessionSteer,
  type SkillId,
  type SteerContext,
  type SteerInput,
  type SteerProfileAdjustment,
  type SteerResult,
  type SteerUiCommand,
  type WorkoutFocusMode,
} from '../types/etude';
import {
  applySteerToSession,
  buildPlayerMemoryBrief,
  createInitialSession,
  selectNextWorkoutPlan,
  SKILL_META,
} from './adaptive';
import { buildJournalContextForLlm, loadPracticeJournal } from './journal';
import {
  callAgyHarness,
  callLlmJson,
  generateLlmEtude,
  isLlmReady,
  type LlmContentPart,
} from './llmClient';
import { validateAndRepairEtude } from './validator';

const VALID_SKILLS = new Set<string>(ALL_SKILL_IDS);
const VALID_FRICTION = new Set<string>(ALL_FRICTION_TAGS);
const VALID_PHYSICAL_STATES = new Set<PhysicalState>([
  'fresh',
  'warming_up',
  'left_hand_recovery',
  'bow_arm_recovery',
  'gentle_cooldown',
]);
const VALID_STYLES = new Set<EtudeStyle>(['kreutzer', 'polo', 'kreutzer_polo', 'custom']);
const VALID_COMMANDS = new Set<SteerUiCommand>([
  'next_etude',
  'previous_etude',
  'bookmark_current',
  'clear_steer',
  'show_fingerings',
  'hide_fingerings',
  'show_bowings',
  'hide_bowings',
  'show_hints',
  'hide_hints',
]);
const VALID_FOCUS_MODES = new Set<WorkoutFocusMode>([
  'auto_mix',
  'polo_crossed',
  'polo_double_stops',
  'kreutzer_bowing',
  'shifting_arpeggios',
  'gentle_warmup',
  ...ALL_SKILL_IDS,
]);
const VALID_VEX_KEYS = new Set<string>([
  'C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab',
  'Am', 'Em', 'Bm', 'F#m', 'C#m', 'Dm', 'Gm', 'Cm', 'Fm',
]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeSkill(raw: unknown): SkillId | null {
  if (raw === 'double_stops_crossed') return 'crossed_double_stops';
  if (typeof raw === 'string' && VALID_SKILLS.has(raw)) return raw as SkillId;
  return null;
}

function normalizeSkillList(raw: unknown): SkillId[] {
  if (!Array.isArray(raw)) return [];
  const out: SkillId[] = [];
  for (const item of raw) {
    const normalized = normalizeSkill(item);
    if (normalized && !out.includes(normalized)) {
      out.push(normalized);
    }
  }
  return out;
}

function normalizeStringList(raw: unknown, maxLen = 8): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, maxLen);
}

export function buildSemanticSteerSystemPrompt(): string {
  return [
    'You are a warm, perceptive conservatory violin professor coaching live between etudes inside Caprice Studio (sight-readable Classics — Kreutzer, Enrico Polo, Dont, Sitt, Mazas, Wohlfahrt, Kayser, Schradieck, Bach, Paganini — plus bespoke Studio etudes).',
    'The violinist speaks or types to you between etudes. If an audio clip is attached, first transcribe it accurately (preserving violin vocabulary such as Kreutzer, Enrico Polo, Dont, Sitt, Mazas, Wohlfahrt, Kayser, Schradieck, spiccato, martele, detache, sautille, bariolage, cantabile, crossed fingers, double stops, thirds, sixths, octaves, shifting, thumb tension, cramping).',
    'Read `Current Etude on Stand`, `Existing Active Steer`, and all three sections of the Practice Journal (`Today\'s Session Focus`, `Long-Term Player Profile`, `Recent Sessions`) carefully so you connect recurring patterns and never blindly repeat the exact archetype already on the stand when the player asks for contrast or a step back.',
    'Interpret the violinist\'s intent semantically and return ONLY a single valid JSON object with this exact schema:',
    '{',
    '  "transcript": "string (accurate transcription of audio, or echoed user text)",',
    '  "coachingReply": "string (strictly 1 natural, warm conservatory-mentor sentence <= 140 chars with a concrete physical or musical cue — NEVER robotic UI/chatbot phrasing like \'Coming right up\', \'I\'ve saved your preference long-term\', or \'Fingerings hidden — bringing up...\')",',
    '  "clearSteer": false,',
    '  "sessionSteer": {',
    '    "physicalState": "fresh" | "warming_up" | "left_hand_recovery" | "bow_arm_recovery" | "gentle_cooldown",',
    '    "avoidSkills": ["shifting"|"arpeggios"|"double_stops"|"crossed_double_stops"|"bowing"|"agility"],',
    '    "preferSkills": ["..."],',
    '    "preferredArchetypes": ["e.g. cds_sixths_swap, polo_cantabile_thirds, bow_kreutzer2_perms, bow_bariolage, bow_spiccato, shift_same_finger, arp_kreutzer_12"],',
    '    "maxPosition": 1..10 (optional),',
    '    "spanScale": 0.75..1.05 (optional),',
    '    "tempoScale": 0.7..1.2 (optional),',
    '    "difficultyDelta": -2.0..+2.0,',
    '    "preferredStyle": "kreutzer" | "polo" | "kreutzer_polo" (optional),',
    '    "preferredKey": "C"|"G"|"D"|"A"|"E"|"B"|"F"|"Bb"|"Eb"|"Ab"|"Am"|"Em"|"Bm"|"F#m"|"C#m"|"Dm"|"Gm"|"Cm"|"Fm" (optional),',
    '    "techniqueHints": ["e.g. 6ths, martele, spiccato, cantabile, light-thumb, mid-study-start, composer name if requested"],',
    '    "freeformNote": "concise summary of player request including any section/startBar preference (e.g. start mid-study)",',
    '    "remainingEtudes": 1..6 (or -1 until cleared),',
    '    "summaryLabel": "short stand badge, e.g. LH Recovery · Bow-Focused or Polo Crossed 6ths · Dm"',
    '  } | null,',
    '  "inferredFrictionTags": ["intonation"|"shifting"|"cross_finger"|"bowing"|"hand_tension"|"reading"],',
    '  "profileAdjustments": [{ "skillId": "...", "ratingDelta": -1.0..+1.0, "reason": "..." }],',
    '  "updatedShortTermNotes": "string (HOLISTICALLY REWRITTEN 2-6 concise `- ...` Markdown bullets summarizing Today\'s Session Focus right now — synthesize physical feel, active focus, and guardrails rather than parroting raw transcripts!)",',
    '  "updatedLongTermNotes": "string | null (ONLY non-null when the player gives explicit lasting feedback like \\"you always...\\", \\"I prefer...\\", \\"never give me...\\", OR when today\'s message reinforces a clear recurring pattern from Recent Sessions / Long-Term Profile; otherwise MUST be null!)",',
    '  "nextRequestOverrides": {',
    '    "focusMode": "auto_mix"|"polo_crossed"|"polo_double_stops"|"kreutzer_bowing"|"shifting_arpeggios"|"gentle_warmup"|SkillId (optional),',
    '    "skillId": SkillId (optional),',
    '    "archetypeId": "string" (optional),',
    '    "keySignature": "valid VexFlow key" (optional),',
    '    "style": "kreutzer"|"polo"|"kreutzer_polo" (optional),',
    '    "barCount": 8|12|16 (optional),',
    '    "difficultyOverride": 1.0..10.0 (optional),',
    '    "freeformPrompt": "string" (optional)',
    '  },',
    '  "commands": ["next_etude"|"previous_etude"|"bookmark_current"|"clear_steer"|"show_fingerings"|"hide_fingerings"|"show_bowings"|"hide_bowings"|"show_hints"|"hide_hints"],',
    '  "shouldAdvance": true|false',
    '}',
    'CONSERVATORY COACHING & STATE RULES:',
    '- VOICE: Speak naturally like a warm, observant violin teacher beside the stand—acknowledge frustration with brief empathy, give one fresh, situation-specific physical or musical cue, vary sentence rhythm naturally (avoid repeating formulaic em-dash templates or generic praise like "Great self-awareness"), and never invent claims about an unseen previous study. NEVER use robotic UI/chatbot phrasing.',
    '- ANATOMICAL RECOVERY (reason from the exact complaint — never apply blind defaults!):',
    '  * Left thumb / general LH fatigue -> `physicalState: "left_hand_recovery"`, avoid `double_stops`/`crossed_double_stops`/`agility`, `maxPosition: 3`, `spanScale: 0.85`, `inferredFrictionTags` includes `"hand_tension"`, `remainingEtudes: 3`. If the 4th finger / pinky is specifically sore from stretching, ALSO avoid wide `arpeggios`, keep `tempoScale <= 1.0`, and stick to narrow 1st-pos `bowing` (deliver "fiery/energetic" feel via crisp bow bite/martelé and open-string substitutions rather than fast 16th-note LH speed!).',
    '  * Bow arm / right forearm / shoulder fatigue or bouncing bow -> `physicalState: "bow_arm_recovery"`, avoid `bowing`, heavy sustained `double_stops`, and rapid string-crossing `arpeggios`; prefer relaxed single-line `shifting` with `tempoScale: 0.80..0.85` and warm full-arm weight release (not tense "light" hovering!), `remainingEtudes: 3`.',
    '  * Partial recovery step-up ("hand feels a bit better, try one gentle 3rd-pos shift study, still no double stops") -> honor explicit counts (`"one"` -> `remainingEtudes: 1`), keep `double_stops`/`crossed_double_stops` in `avoidSkills`, set `preferSkills: ["shifting"]`, `maxPosition: 3`, and moderate `difficultyDelta`.',
    '- STAND, ARCHETYPE & OVERRIDE CONSISTENCY: Ensure `nextRequestOverrides` (`focusMode`/`skillId`/`archetypeId`) strictly agrees with `sessionSteer.preferSkills` and `avoidSkills`. Omit `archetypeId` / `preferredArchetypes` whenever no listed archetype cleanly matches the prescribed bow stroke or physical guardrail (e.g., never lock `bow_kreutzer2_perms` 16ths for a sore-pinky martelé study). Inspect `Current Etude on Stand` so you never blindly repeat the exact archetype already on the stand when asked for contrast or a step back. Connect today\'s complaint to `Recent Sessions` / `Long-Term Player Profile` when relevant.',
    '- UI / NAVIGATION / ADVANCE CONTRACT:',
    '  * NEVER emit `"next_etude"` in `commands` when `shouldAdvance: true` (that causes a double-advance!). Use `shouldAdvance: true` alone to load the next study.',
    '  * UI-only or replay requests ("hide fingerings", "bookmark this", "replay the last one / previous_etude") with NO new forward study: set `clearSteer: false`, `sessionSteer: null` (PRESERVES existing active steer!), `shouldAdvance: false`, and emit the exact `commands`.',
    '  * UI toggles + "on the next one, keep the same focus": emit the UI commands, set `clearSteer: false`, `sessionSteer: null` (PRESERVES existing active steer!), and `shouldAdvance: true` (without `"next_etude"` in `commands`).',
    '  * Clear/reset ("feel fresh again", "back to normal auto mix"): set `clearSteer: true`, `sessionSteer: null`, `commands: ["clear_steer"]`.',
    '- SKILL CALIBRATION: When a player struggles with a skill without wanting to abandon it (e.g., "bombing crossed sixths, step back without giving up on double stops"), keep `double_stops` in `preferSkills`, avoid `crossed_double_stops`, lower `difficultyDelta` (e.g. `-1.0`), add friction tag + gentle negative `profileAdjustments` (`-0.3` to `-0.5`).',
  ].join('\n');
}

export function buildSemanticSteerContextText(
  ctx: SteerContext,
  session?: SessionState,
  notesOrMd?: import('./journal').PracticeNotes | string,
): string {
  const brief = buildPlayerMemoryBrief(ctx.profile, session);
  const journalContext = buildJournalContextForLlm(notesOrMd ?? loadPracticeJournal());
  const currentLine = ctx.currentEtude
    ? `Current Etude on Stand: "${ctx.currentEtude.title}" (${SKILL_META[ctx.currentEtude.skillId].label}, key=${ctx.currentEtude.keySignature}, style=${ctx.currentEtude.style}, archetype=${ctx.currentEtude.archetypeId ?? 'none'}).`
    : 'Current Etude on Stand: none.';
  const activeSteerLine = ctx.activeSteer
    ? `Existing Active Steer: state=${ctx.activeSteer.physicalState}, label="${ctx.activeSteer.summaryLabel ?? ''}", prefer=[${ctx.activeSteer.preferSkills.join(',')}], avoid=[${ctx.activeSteer.avoidSkills.join(',')}], maxPos=${ctx.activeSteer.maxPosition ?? 'auto'}, tempoScale=${ctx.activeSteer.tempoScale ?? 1}, remaining=${ctx.activeSteer.remainingEtudes ?? 'until cleared'}.`
    : 'Existing Active Steer: none (fresh Auto Mix).';

  return [brief, '', journalContext, '', currentLine, activeSteerLine].join('\n');
}

/**
 * Pure structural parser & sanitizer for the structured JSON returned by Gemini semantic steer.
 * Performs ZERO regex/keyword NLU parsing.
 */
export function parseSemanticSteerResponse(
  rawJson: unknown,
  fallbackTranscript: string,
  ctx: SteerContext,
): SteerResult {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    return {
      status: 'error',
      transcript: fallbackTranscript,
      coachingReply: 'Could not interpret the Gemini coach response. Please try again.',
      sessionSteer: ctx.activeSteer,
      inferredFrictionTags: [],
      commands: [],
      shouldAdvance: false,
      errorMessage: 'Malformed semantic steer response.',
    };
  }

  const obj = rawJson as Record<string, unknown>;
  const nowIso = new Date().toISOString();

  const transcript =
    typeof obj.transcript === 'string' && obj.transcript.trim().length > 0
      ? obj.transcript.trim()
      : fallbackTranscript.trim();

  const coachingReply =
    typeof obj.coachingReply === 'string' && obj.coachingReply.trim().length > 0
      ? obj.coachingReply.trim()
      : 'Got it — tailoring your next study.';

  const commands: SteerUiCommand[] = Array.isArray(obj.commands)
    ? Array.from(
        new Set(
          obj.commands.filter(
            (c): c is SteerUiCommand =>
              typeof c === 'string' && VALID_COMMANDS.has(c as SteerUiCommand),
          ),
        ),
      )
    : [];

  const inferredFrictionTags: FrictionTag[] = Array.isArray(obj.inferredFrictionTags)
    ? Array.from(
        new Set(
          obj.inferredFrictionTags.filter(
            (t): t is FrictionTag => typeof t === 'string' && VALID_FRICTION.has(t),
          ),
        ),
      )
    : [];

  const profileAdjustments: SteerProfileAdjustment[] = [];
  if (Array.isArray(obj.profileAdjustments)) {
    for (const item of obj.profileAdjustments) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const skillId = normalizeSkill(rec.skillId);
      const rawDelta = rec.ratingDelta;
      if (skillId && typeof rawDelta === 'number' && Number.isFinite(rawDelta)) {
        profileAdjustments.push({
          skillId,
          ratingDelta: Number(clamp(rawDelta, -1.0, 1.0).toFixed(2)),
          ...(typeof rec.reason === 'string' && rec.reason.trim()
            ? { reason: rec.reason.trim() }
            : {}),
        });
      }
    }
  }

  // Sanitize nextRequestOverrides
  let nextRequestOverrides: Partial<GenerationRequest> | undefined;
  if (obj.nextRequestOverrides && typeof obj.nextRequestOverrides === 'object') {
    const rawOv = obj.nextRequestOverrides as Record<string, unknown>;
    const ov: Partial<GenerationRequest> = {};

    if (
      typeof rawOv.focusMode === 'string' &&
      VALID_FOCUS_MODES.has(rawOv.focusMode as WorkoutFocusMode)
    ) {
      ov.focusMode = rawOv.focusMode as WorkoutFocusMode;
    }
    const ovSkill = normalizeSkill(rawOv.skillId);
    if (ovSkill) ov.skillId = ovSkill;
    if (typeof rawOv.archetypeId === 'string' && rawOv.archetypeId.trim()) {
      ov.archetypeId = rawOv.archetypeId.trim();
    }
    if (typeof rawOv.keySignature === 'string' && VALID_VEX_KEYS.has(rawOv.keySignature.trim())) {
      ov.keySignature = rawOv.keySignature.trim();
    }
    if (typeof rawOv.style === 'string' && VALID_STYLES.has(rawOv.style as EtudeStyle)) {
      ov.style = rawOv.style as EtudeStyle;
    }
    if (rawOv.barCount === 8 || rawOv.barCount === 12 || rawOv.barCount === 16) {
      ov.barCount = rawOv.barCount;
    }
    if (typeof rawOv.difficultyOverride === 'number' && Number.isFinite(rawOv.difficultyOverride)) {
      ov.difficultyOverride = Number(clamp(rawOv.difficultyOverride, 1.0, 10.0).toFixed(1));
    }
    if (typeof rawOv.freeformPrompt === 'string' && rawOv.freeformPrompt.trim()) {
      ov.freeformPrompt = rawOv.freeformPrompt.trim();
    }

    if (Object.keys(ov).length > 0) {
      nextRequestOverrides = ov;
    }
  }

  // Sanitize SessionSteer (null sessionSteer with clearSteer=false preserves ctx.activeSteer!)
  let sessionSteer: SessionSteer | null = ctx.activeSteer;
  const shouldClear =
    obj.clearSteer === true ||
    commands.includes('clear_steer');

  if (shouldClear) {
    sessionSteer = null;
  } else if (obj.sessionSteer && typeof obj.sessionSteer === 'object') {
    const rawSteer = obj.sessionSteer as Record<string, unknown>;
    const physicalState: PhysicalState =
      typeof rawSteer.physicalState === 'string' &&
      VALID_PHYSICAL_STATES.has(rawSteer.physicalState as PhysicalState)
        ? (rawSteer.physicalState as PhysicalState)
        : ctx.activeSteer?.physicalState ?? 'fresh';

    const preferredKey =
      typeof rawSteer.preferredKey === 'string' && VALID_VEX_KEYS.has(rawSteer.preferredKey.trim())
        ? rawSteer.preferredKey.trim()
        : undefined;

    const preferredStyle =
      typeof rawSteer.preferredStyle === 'string' &&
      VALID_STYLES.has(rawSteer.preferredStyle as EtudeStyle)
        ? (rawSteer.preferredStyle as EtudeStyle)
        : undefined;

    const remainingEtudes =
      typeof rawSteer.remainingEtudes === 'number' && Number.isFinite(rawSteer.remainingEtudes)
        ? rawSteer.remainingEtudes < 0
          ? -1
          : Math.max(1, Math.min(12, Math.round(rawSteer.remainingEtudes)))
        : undefined;

    sessionSteer = {
      physicalState,
      avoidSkills: normalizeSkillList(rawSteer.avoidSkills),
      preferSkills: normalizeSkillList(rawSteer.preferSkills),
      preferredArchetypes: normalizeStringList(rawSteer.preferredArchetypes, 6),
      ...(typeof rawSteer.maxPosition === 'number' && Number.isFinite(rawSteer.maxPosition)
        ? { maxPosition: clamp(Math.round(rawSteer.maxPosition), 1, 10) }
        : {}),
      ...(typeof rawSteer.spanScale === 'number' && Number.isFinite(rawSteer.spanScale)
        ? { spanScale: Number(clamp(rawSteer.spanScale, 0.7, 1.1).toFixed(2)) }
        : {}),
      ...(typeof rawSteer.tempoScale === 'number' && Number.isFinite(rawSteer.tempoScale)
        ? { tempoScale: Number(clamp(rawSteer.tempoScale, 0.65, 1.25).toFixed(2)) }
        : {}),
      difficultyDelta:
        typeof rawSteer.difficultyDelta === 'number' && Number.isFinite(rawSteer.difficultyDelta)
          ? Number(clamp(rawSteer.difficultyDelta, -3.0, 3.0).toFixed(2))
          : 0,
      ...(preferredStyle ? { preferredStyle } : {}),
      ...(preferredKey ? { preferredKey } : {}),
      techniqueHints: normalizeStringList(rawSteer.techniqueHints, 8),
      ...(typeof rawSteer.freeformNote === 'string' && rawSteer.freeformNote.trim()
        ? { freeformNote: rawSteer.freeformNote.trim() }
        : transcript
          ? { freeformNote: transcript }
          : {}),
      ...(remainingEtudes !== undefined ? { remainingEtudes } : {}),
      ...(typeof rawSteer.summaryLabel === 'string' && rawSteer.summaryLabel.trim()
        ? { summaryLabel: rawSteer.summaryLabel.trim() }
        : {}),
      updatedAt: nowIso,
    };
  }

  // Optional single-shot generated etude (validated & repaired via biomechanical firewall)
  let generatedEtude: Etude | undefined;
  if (obj.generatedEtude && typeof obj.generatedEtude === 'object') {
    const report = validateAndRepairEtude(obj.generatedEtude as Etude);
    if (report.valid && report.etude.measures.length > 0) {
      generatedEtude = report.etude;
    }
  }

  const updatedShortTermNotes =
    typeof obj.updatedShortTermNotes === 'string' && obj.updatedShortTermNotes.trim().length > 0
      ? obj.updatedShortTermNotes.trim()
      : undefined;

  const updatedLongTermNotes =
    typeof obj.updatedLongTermNotes === 'string' && obj.updatedLongTermNotes.trim().length > 0
      ? obj.updatedLongTermNotes.trim()
      : undefined;

  const shouldAdvance =
    typeof obj.shouldAdvance === 'boolean'
      ? obj.shouldAdvance
      : commands.includes('next_etude') || Boolean(nextRequestOverrides);

  return {
    status: 'applied',
    transcript,
    coachingReply,
    sessionSteer,
    inferredFrictionTags,
    ...(profileAdjustments.length > 0 ? { profileAdjustments } : {}),
    ...(nextRequestOverrides ? { nextRequestOverrides } : {}),
    commands,
    shouldAdvance,
    ...(generatedEtude ? { generatedEtude } : {}),
    ...(updatedShortTermNotes ? { updatedShortTermNotes } : {}),
    ...(updatedLongTermNotes ? { updatedLongTermNotes } : {}),
  };
}

/**
 * Executes semantic voice or text steer against Google Gemini.
 * - Returns `{ status: 'needs_llm' }` cleanly when no Gemini API key is in RAM.
 * - Routes native audio clips (`MediaRecorder` audio/mp4 or audio/webm) AND text transcripts to Gemini.
 * - Injects the user's editable Short-Term & Long-Term Practice Notes (`journalMd`).
 * - Respects `config.generationMode` (`'steer_local'` vs `'full_ai'`).
 */
export async function executeSemanticSteer(
  input: SteerInput,
  ctx: SteerContext,
  config: LlmProviderConfig,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
  signal?: AbortSignal,
): Promise<SteerResult> {
  const fallbackTranscript = input.kind === 'text' ? input.transcript.trim() : '';

  if (!isLlmReady(config)) {
    return {
      status: 'needs_llm',
      transcript: fallbackTranscript,
      coachingReply:
        'Connect your Google AI Studio (Gemini) key or enable AGY Harness for semantic voice & text steering.',
      sessionSteer: ctx.activeSteer,
      inferredFrictionTags: [],
      commands: [],
      shouldAdvance: false,
    };
  }

  if (input.kind === 'text' && !fallbackTranscript) {
    return {
      status: 'error',
      transcript: '',
      coachingReply: 'Say or type what you would like to work on next.',
      sessionSteer: ctx.activeSteer,
      inferredFrictionTags: [],
      commands: [],
      shouldAdvance: false,
      errorMessage: 'Empty steer input.',
    };
  }

  const effectiveJournal = journalMd ?? loadPracticeJournal();
  const systemPrompt = buildSemanticSteerSystemPrompt();
  const contextText = buildSemanticSteerContextText(ctx, session, effectiveJournal);

  const userParts: LlmContentPart[] =
    input.kind === 'audio'
      ? [
          {
            type: 'text',
            text: `${contextText}\n\nListen to the attached voice message from the violinist between etudes, transcribe it accurately, and return the semantic steer JSON.`,
          },
          {
            type: 'audio',
            mimeType: input.mimeType,
            data: input.audioBase64,
          },
        ]
      : [
          {
            type: 'text',
            text: `${contextText}\n\nViolinist's Steer Message: "${fallbackTranscript}"\n\nInterpret semantically and return the JSON steer response.`,
          },
        ];

  try {
    const rawJson =
      config.provider === 'agy_harness'
        ? await callAgyHarness<unknown>(
            'semantic_steer',
            {
              input,
              contextText,
              systemPrompt,
              userParts,
            },
            { timeoutMs: 60_000, signal },
          )
        : await callLlmJson<unknown>(config, systemPrompt, userParts, {
            temperature: 0.25,
            maxTokens: 1536,
            timeoutMs: 22_000,
            signal,
            thinkingBudget: 256,
          });

    const parsed = parseSemanticSteerResponse(rawJson, fallbackTranscript, ctx);

    // In 'full_ai' mode, compose the next AI etude directly when advancing
    if (
      parsed.status === 'applied' &&
      config.generationMode === 'full_ai' &&
      parsed.shouldAdvance &&
      !parsed.generatedEtude &&
      !parsed.commands.includes('previous_etude')
    ) {
      const baseSession = applySteerToSession(
        session ?? createInitialSession(),
        parsed.sessionSteer,
      );
      const plan = selectNextWorkoutPlan(ctx.profile, baseSession, {
        ...parsed.nextRequestOverrides,
        activeSteer: parsed.sessionSteer,
        freeformPrompt:
          parsed.nextRequestOverrides?.freeformPrompt ?? parsed.transcript,
      });

      try {
        const composed = await generateLlmEtude(
          plan,
          ctx.profile,
          config,
          parsed.nextRequestOverrides?.freeformPrompt ?? parsed.transcript,
          baseSession,
          effectiveJournal,
          signal,
        );
        return {
          ...parsed,
          generatedEtude: composed,
        };
      } catch {
        // Graceful fallback: steer remains applied if caller opts into algorithmic fallback
        if (config.fallbackToAlgorithmic) {
          return parsed;
        }
        return {
          ...parsed,
          status: 'error',
          errorMessage: 'Steer understood, but Full AI composition failed validation.',
        };
      }
    }

    return parsed;
  } catch (err) {
    const providerLabel = config.provider === 'agy_harness' ? 'AGY Harness' : 'Gemini';
    return {
      status: 'error',
      transcript: fallbackTranscript,
      coachingReply: `Could not reach ${providerLabel} right now — you can retry or tap Next Etude.`,
      sessionSteer: ctx.activeSteer,
      inferredFrictionTags: [],
      commands: [],
      shouldAdvance: false,
      errorMessage: err instanceof Error ? err.message : 'Semantic steer request failed.',
    };
  }
}

export const interpretSteerWithLlm = executeSemanticSteer;
