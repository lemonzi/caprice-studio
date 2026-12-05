/**
 * Direct-browser Google AI Studio (Gemini) client for Caprice Studio.
 *
 * Security & Ergonomics:
 *   - Google Gemini ONLY (`https://generativelanguage.googleapis.com/v1beta`)
 *   - Header-only `'x-goog-api-key'` authentication (never `?key=` in URLs)
 *   - Strict RAM-only API key (never written to localStorage, sessionStorage, or cookies)
 *   - Live `GET /v1beta/models` discovery + native multimodal audio (`inlineData`)
 *   - Injects the user's directly editable Markdown Practice Journal (`buildJournalContextForLlm`)
 *     into every composition request.
 *   - Every AI-composed etude passes through `validateAndRepairEtude()` with 1 corrective retry.
 */

import {
  ALL_SKILL_IDS,
  type Etude,
  type EtudeStyle,
  type LlmModelInfo,
  type LlmProviderConfig,
  type Measure,
  type PhysicalLoad,
  type PitchSpec,
  type PlayerProfile,
  type SessionState,
  type SessionSteer,
  type SkillId,
  type StrainLevel,
  type ViolinString,
  type VoiceEvent,
  type WorkoutPlan,
} from '../types/etude';
import { buildPlayerMemoryBrief, SKILL_META } from './adaptive';
import { buildJournalContextForLlm, loadPracticeJournal } from './journal';
import { validateAndRepairEtude } from './validator';

/* ============================================================================
 * 1. Google AI Studio (Gemini) Preset & Metadata
 * ========================================================================== */

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_API_KEY_URL = 'https://aistudio.google.com/app/apikey';
export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';

export const GEMINI_CURATED_MODELS: readonly LlmModelInfo[] = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', supportsAudio: true },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', supportsAudio: true },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', supportsAudio: true },
] as const;

export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'audio'; mimeType: string; data: string };

export interface LlmCallOptions {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LlmConnectionResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
  model?: string;
}

/* ============================================================================
 * 2. Helpers & JSON Extraction
 * ========================================================================== */

function getEffectiveModel(config: LlmProviderConfig): string {
  const trimmed = config.model?.trim();
  return trimmed || GEMINI_DEFAULT_MODEL;
}

export function isLlmConfigured(config: LlmProviderConfig | null | undefined): boolean {
  return Boolean(config && config.apiKey?.trim());
}

function parseVersionScore(modelId: string): number {
  const lower = modelId.toLowerCase();
  const match = lower.match(/(\d+)(?:\.(\d+))?/);
  const major = match ? Number(match[1]) : 0;
  const minor = match && match[2] ? Number(match[2]) : 0;
  let score = major * 100 + minor * 10;
  if (lower.includes('pro')) score += 4;
  if (lower.includes('flash') && !lower.includes('lite')) score += 3;
  if (lower.includes('preview') || lower.includes('exp')) score -= 1;
  if (lower.includes('deprecated') || lower.includes('legacy')) score -= 50;
  return score;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function readErrorBody(resp: Response): Promise<string> {
  try {
    const text = await resp.text();
    if (!text) return `HTTP ${resp.status} ${resp.statusText}`;
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const nested = parsed.error as Record<string, unknown> | string | undefined;
      if (typeof nested === 'string') return `HTTP ${resp.status}: ${nested}`;
      if (nested && typeof nested === 'object' && typeof nested.message === 'string') {
        return `HTTP ${resp.status}: ${nested.message}`;
      }
      if (typeof parsed.message === 'string') return `HTTP ${resp.status}: ${parsed.message}`;
    } catch {
      // Not JSON
    }
    return `HTTP ${resp.status}: ${text.slice(0, 220)}`;
  } catch {
    return `HTTP ${resp.status} ${resp.statusText}`;
  }
}

export function extractJsonFromText<T = unknown>(rawText: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Gemini returned an empty response.');
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip markdown code fences if present
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = candidate.slice(firstBrace, lastBrace + 1);
      return JSON.parse(slice) as T;
    }
    throw new Error('Gemini response did not contain valid JSON.');
  }
}

/* ============================================================================
 * 3. Live Google Gemini Model Discovery (Header-Only x-goog-api-key)
 * ========================================================================== */

export async function fetchAvailableModels(
  config: LlmProviderConfig,
): Promise<LlmModelInfo[]> {
  if (!config.apiKey.trim()) {
    throw new Error('Enter your Google AI Studio API key to fetch available Gemini models.');
  }

  const resp = await fetchWithTimeout(
    `${GEMINI_API_BASE}/models`,
    {
      method: 'GET',
      headers: { 'x-goog-api-key': config.apiKey.trim() },
    },
    15_000,
  );
  if (!resp.ok) {
    throw new Error(await readErrorBody(resp));
  }

  const payload = (await resp.json()) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };

  const rawModels = Array.isArray(payload.models) ? payload.models : [];
  const filtered = rawModels
    .filter((m) => {
      const methods = m.supportedGenerationMethods ?? [];
      if (!methods.includes('generateContent')) return false;
      const name = (m.name ?? '').toLowerCase();
      if (name.includes('embedding') || name.includes('aqa') || name.includes('imagen')) {
        return false;
      }
      return name.includes('gemini');
    })
    .map((m) => {
      const id = (m.name ?? '').replace(/^models\//, '');
      return {
        id,
        label: m.displayName ? `${m.displayName} (${id})` : id,
        supportsAudio: true,
      };
    });

  filtered.sort((a, b) => parseVersionScore(b.id) - parseVersionScore(a.id));
  return filtered.length > 0 ? filtered : [...GEMINI_CURATED_MODELS];
}

/* ============================================================================
 * 4. Structured Gemini JSON Calls (Text + Native Audio) & Connection Test
 * ========================================================================== */

export async function callLlmJson<T = unknown>(
  config: LlmProviderConfig,
  systemPrompt: string,
  userParts: LlmContentPart[] | string,
  options: LlmCallOptions = {},
): Promise<T> {
  if (!isLlmConfigured(config)) {
    throw new Error('Google AI Studio API key is not connected yet.');
  }

  const parts: LlmContentPart[] =
    typeof userParts === 'string' ? [{ type: 'text', text: userParts }] : userParts;

  const model = getEffectiveModel(config);
  const temperature = options.temperature ?? 0.35;
  const maxTokens = options.maxTokens ?? 4096;
  const timeoutMs = options.timeoutMs ?? 25_000;

  const geminiParts = parts.map((p) =>
    p.type === 'audio'
      ? { inlineData: { mimeType: p.mimeType, data: p.data } }
      : { text: p.text },
  );

  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const resp = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey.trim(),
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: geminiParts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature,
          maxOutputTokens: maxTokens,
        },
      }),
    },
    timeoutMs,
  );

  if (!resp.ok) {
    throw new Error(await readErrorBody(resp));
  }

  const data = (await resp.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim() ?? '';

  return extractJsonFromText<T>(text);
}

export async function testLlmConnection(
  config: LlmProviderConfig,
): Promise<LlmConnectionResult> {
  if (!isLlmConfigured(config)) {
    return {
      ok: false,
      message: 'Enter your Google AI Studio API key before testing connection.',
    };
  }

  const startMs = Date.now();
  const model = getEffectiveModel(config);

  try {
    const res = await callLlmJson<Record<string, unknown>>(
      config,
      'Return valid JSON only.',
      'Return {"ok":true}',
      { temperature: 0, maxTokens: 32, timeoutMs: 15_000 },
    );
    const latencyMs = Math.max(1, Date.now() - startMs);
    if (res && typeof res === 'object') {
      return {
        ok: true,
        latencyMs,
        model,
        message: `Connected to ${model} (${latencyMs} ms)`,
      };
    }
    return {
      ok: false,
      latencyMs,
      model,
      message: 'Received unexpected non-object response.',
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startMs);
    return {
      ok: false,
      latencyMs,
      model,
      message: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

/* ============================================================================
 * 5. Full AI Etude Composer (with Validator Firewall + 1 Corrective Retry)
 * ========================================================================== */

const VALID_SKILL_SET = new Set<string>(ALL_SKILL_IDS);
const VALID_STYLE_SET = new Set<EtudeStyle>(['kreutzer', 'polo', 'kreutzer_polo', 'custom']);

function normalizeSkillId(raw: unknown, fallback: SkillId): SkillId {
  if (raw === 'double_stops_crossed') return 'crossed_double_stops';
  if (typeof raw === 'string' && VALID_SKILL_SET.has(raw)) return raw as SkillId;
  return fallback;
}

function hydrateRawEtude(
  raw: Record<string, unknown>,
  plan: WorkoutPlan,
  config: LlmProviderConfig,
): Etude {
  const skillId = normalizeSkillId(raw.skillId, plan.skillId);
  const style: EtudeStyle =
    typeof raw.style === 'string' && VALID_STYLE_SET.has(raw.style as EtudeStyle)
      ? (raw.style as EtudeStyle)
      : plan.style;

  const rawMeasures = Array.isArray(raw.measures) ? raw.measures : [];
  const measures: Measure[] = rawMeasures.map((m, mIdx) => {
    const mObj = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
    const rawEvents = Array.isArray(mObj.events) ? mObj.events : [];
    const events: VoiceEvent[] = rawEvents.map((ev, eIdx) => {
      const eObj = (ev && typeof ev === 'object' ? ev : {}) as Record<string, unknown>;
      const rawPitches = Array.isArray(eObj.pitches) ? eObj.pitches : [];
      const pitches: PitchSpec[] = rawPitches
        .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object')
        .map((p): PitchSpec => {
          const str: ViolinString =
            p.string === 'G' || p.string === 'D' || p.string === 'A' || p.string === 'E'
              ? p.string
              : 'A';
          const finger =
            p.finger === 0 || p.finger === 1 || p.finger === 2 || p.finger === 3 || p.finger === 4
              ? p.finger
              : 0;
          return {
            vexKey: typeof p.vexKey === 'string' ? p.vexKey : 'a/4',
            midi: typeof p.midi === 'number' && Number.isFinite(p.midi) ? Math.round(p.midi) : 69,
            string: str,
            finger,
            ...(p.extension === 'high' || p.extension === 'low' ? { extension: p.extension } : {}),
            ...(typeof p.crossed === 'boolean' ? { crossed: p.crossed } : {}),
            ...(p.shiftFromFinger === 0 ||
            p.shiftFromFinger === 1 ||
            p.shiftFromFinger === 2 ||
            p.shiftFromFinger === 3 ||
            p.shiftFromFinger === 4
              ? { shiftFromFinger: p.shiftFromFinger }
              : {}),
          };
        });
      return {
        index: eIdx,
        isRest: Boolean(eObj.isRest) || rawPitches.length === 0,
        pitches,
        duration:
          eObj.duration === 'w' ||
          eObj.duration === 'h' ||
          eObj.duration === 'q' ||
          eObj.duration === '8' ||
          eObj.duration === '16'
            ? eObj.duration
            : 'q',
        ...(typeof eObj.dotted === 'boolean' ? { dotted: eObj.dotted } : {}),
        ...(eObj.bowing === 'down' || eObj.bowing === 'up' ? { bowing: eObj.bowing } : {}),
        ...(typeof eObj.articulation === 'string'
          ? { articulation: eObj.articulation as Etude['measures'][0]['events'][0]['articulation'] }
          : {}),
        ...(typeof eObj.position === 'number' && Number.isFinite(eObj.position)
          ? { position: eObj.position }
          : {}),
        ...(eObj.shift && typeof eObj.shift === 'object'
          ? { shift: eObj.shift as Etude['measures'][0]['events'][0]['shift'] }
          : {}),
        ...(eObj.crossingType === 'interlock_3rds' ||
        eObj.crossingType === 'shared_finger_swap' ||
        eObj.crossingType === 'anchor_crossing'
          ? { crossingType: eObj.crossingType }
          : {}),
        ...(eObj.isAnchorHeld === 'low' || eObj.isAnchorHeld === 'high'
          ? { isAnchorHeld: eObj.isAnchorHeld }
          : {}),
        ...(typeof eObj.dynamic === 'string'
          ? { dynamic: eObj.dynamic as Etude['measures'][0]['events'][0]['dynamic'] }
          : {}),
        ...(typeof eObj.stringDirective === 'string' ? { stringDirective: eObj.stringDirective } : {}),
        ...(typeof eObj.breakBeam === 'boolean' ? { breakBeam: eObj.breakBeam } : {}),
        ...(typeof eObj.expressionText === 'string' ? { expressionText: eObj.expressionText } : {}),
      };
    });

    return {
      index: mIdx,
      events,
      ...(typeof mObj.harmony === 'string' ? { harmony: mObj.harmony } : {}),
    };
  });

  const tsObj =
    raw.timeSignature && typeof raw.timeSignature === 'object'
      ? (raw.timeSignature as Record<string, unknown>)
      : null;
  const timeSignature =
    tsObj && typeof tsObj.beats === 'number' && typeof tsObj.beatValue === 'number'
      ? { beats: tsObj.beats, beatValue: tsObj.beatValue }
      : plan.timeSignature;

  const lhStrain: StrainLevel =
    raw.lhStrain === 1 || raw.lhStrain === 2 || raw.lhStrain === 3 || raw.lhStrain === 4 || raw.lhStrain === 5
      ? raw.lhStrain
      : plan.lhStrain;
  const rhStrain: StrainLevel =
    raw.rhStrain === 1 || raw.rhStrain === 2 || raw.rhStrain === 3 || raw.rhStrain === 4 || raw.rhStrain === 5
      ? raw.rhStrain
      : plan.rhStrain;
  const physicalLoad: PhysicalLoad =
    raw.physicalLoad === 'low' || raw.physicalLoad === 'medium' || raw.physicalLoad === 'high'
      ? raw.physicalLoad
      : lhStrain >= 4
        ? 'high'
        : lhStrain >= 3
          ? 'medium'
          : 'low';

  return {
    id: `llm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : `${SKILL_META[skillId].shortLabel} Study in ${plan.keySignature}`,
    ...(typeof raw.subtitle === 'string' && raw.subtitle.trim() ? { subtitle: raw.subtitle.trim() } : {}),
    style,
    skillId,
    archetypeId: typeof raw.archetypeId === 'string' ? raw.archetypeId : plan.archetypeId,
    ...(typeof raw.bowingPatternId === 'string'
      ? { bowingPatternId: raw.bowingPatternId }
      : plan.bowingPatternId
        ? { bowingPatternId: plan.bowingPatternId }
        : {}),
    difficulty:
      typeof raw.difficulty === 'number' && Number.isFinite(raw.difficulty)
        ? Math.max(1, Math.min(10, Number(raw.difficulty.toFixed(1))))
        : plan.targetLevel,
    keySignature: typeof raw.keySignature === 'string' && raw.keySignature.trim() ? raw.keySignature.trim() : plan.keySignature,
    timeSignature,
    tempoBpm:
      typeof raw.tempoBpm === 'number' && Number.isFinite(raw.tempoBpm)
        ? Math.max(48, Math.min(176, Math.round(raw.tempoBpm)))
        : plan.tempoBpm,
    tempoMarking:
      typeof raw.tempoMarking === 'string' && raw.tempoMarking.trim()
        ? raw.tempoMarking.trim()
        : 'Moderato cantabile',
    measures,
    slurs: Array.isArray(raw.slurs) ? (raw.slurs as Etude['slurs']) : [],
    hairpins: Array.isArray(raw.hairpins) ? (raw.hairpins as Etude['hairpins']) : [],
    physicalLoad,
    lhStrain,
    rhStrain,
    coachingNote:
      typeof raw.coachingNote === 'string' && raw.coachingNote.trim()
        ? raw.coachingNote.trim()
        : plan.pedagogicalDirectives[0] ?? 'Keep the left thumb light and let every chord ring cleanly.',
    practiceFocus: Array.isArray(raw.practiceFocus)
      ? raw.practiceFocus.filter((x): x is string => typeof x === 'string').slice(0, 4)
      : plan.pedagogicalDirectives.slice(0, 3),
    source: 'llm',
    llmMeta: {
      provider: 'gemini',
      model: getEffectiveModel(config),
      repairedCount: 0,
    },
    createdAt: new Date().toISOString(),
  };
}

function buildEtudeComposerSystemPrompt(): string {
  return [
    'You are a master conservatory violin pedagogue composing bespoke 1-screenful conditioning etudes in the melodic, harmonically rewarding spirit of Rodolphe Kreutzer (42 Etudes) and Enrico Polo (30 Studies in Double Stops, Op. 30).',
    'STRICT TITLE & SUBTITLE RULE: You are the composer. NEVER include historical composer names (Kreutzer, Polo, Fiorillo, Mazas, Dont, Gaviniès, Bach, Paganini, Sitt) in the etude `title` or `subtitle`, even when writing in their style. Use clean musical titles such as "Étude in G Minor — Crossed-Finger Sixths", "Bariolage Study in D Major", or "Lyrical Shifting Study in A Major".',
    'STRICT ANTI-SEVCIK LAW: NEVER write dry mechanical finger-treadmill permutations. Every study MUST have real tonal chord changes every 1–2 bars (`harmony` field), a singable melodic contour or cantabile 2-voice Polo voice-leading, expressive dynamics/hairpins, and a clean V(7)->I/i tonic cadence on the final measure.',
    'HARD VIOLIN BIOMECHANICS:',
    '- Open strings: G=55 (g/3), D=62 (d/4), A=69 (a/4), E=76 (e/5).',
    '- Double stops MUST use adjacent strings only: (G,D), (D,A), or (A,E), sorted low-to-high MIDI.',
    '- finger=0 ONLY on open string; stopped double stops must satisfy sign consistency (higher pitch on upper string uses higher finger when dx>0, lower finger when dx<0; same finger ONLY on perfect 5th barre dx=0).',
    '- Exact 16th-note tick sums per bar: 4/4=16, 3/4=12, 6/8=12, 2/4=8 (w=16, h=8, q=4, 8=2, 16=1; dotted multiplies by 1.5; no dotted 16ths).',
    '- Slurs MUST stay within adjacent strings.',
    'OUTPUT SCHEMA: Return ONLY a JSON object with keys:',
    '{ title, subtitle?, style ("kreutzer"|"polo"|"kreutzer_polo"), skillId, archetypeId, difficulty, keySignature, timeSignature: { beats, beatValue }, tempoBpm, tempoMarking, coachingNote, practiceFocus: string[], measures: [{ harmony, events: [{ duration ("w"|"h"|"q"|"8"|"16"), dotted?, isRest?, pitches: [{ vexKey (e.g. "f#/4"), string ("G"|"D"|"A"|"E"), finger (0..4), crossed?, shiftFromFinger? }], bowing? ("down"|"up"), articulation?, position?, dynamic?, breakBeam?, crossingType? }] }], slurs: [{ startMeasure, startEvent, endMeasure, endEvent }], hairpins: [{ type ("cresc"|"decresc"), startMeasure, startEvent, endMeasure, endEvent }] }.',
  ].join('\n');
}

function buildEtudeComposerUserPrompt(
  plan: WorkoutPlan,
  profile: PlayerProfile,
  freeformPrompt?: string,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
): string {
  const brief = buildPlayerMemoryBrief(profile, session);
  const journalContext = buildJournalContextForLlm(journalMd ?? loadPracticeJournal());
  const ticksPerBar = Math.round(plan.timeSignature.beats * (16 / plan.timeSignature.beatValue));
  const lines = [
    brief,
    '',
    journalContext,
    '',
    'WORKOUT PLAN:',
    `- Skill: ${plan.skillId} (${SKILL_META[plan.skillId].label})`,
    `- Archetype: ${plan.archetypeId}${plan.bowingPatternId ? ` | Bowing: ${plan.bowingPatternId}` : ''}`,
    `- Style: ${plan.style} | Target Comfort: ${plan.targetLevel}/10 | Max Position: ${plan.maxPosition} | Span Scale: ${plan.spanScale}`,
    `- Key: ${plan.keySignature} | Time: ${plan.timeSignature.beats}/${plan.timeSignature.beatValue} (${ticksPerBar} sixteenth-ticks per bar) | Exact Bars: ${plan.barCount} | Tempo: ${plan.tempoBpm} BPM`,
    `- Physical State: ${plan.physicalState} (target LH strain <= ${plan.lhStrain}, RH strain <= ${plan.rhStrain})`,
    `- Directives: ${plan.pedagogicalDirectives.join('; ')}`,
  ];

  const extraNote = freeformPrompt?.trim() || plan.userSteerNote?.trim();
  if (extraNote) {
    lines.push(`- Violinist's Request: "${extraNote}"`);
  }

  lines.push(
    '',
    `Compose a complete, playable, musically rewarding ${plan.barCount}-measure etude matching every constraint above. Return valid JSON only.`,
  );
  return lines.join('\n');
}

export async function generateLlmEtude(
  plan: WorkoutPlan,
  profile: PlayerProfile,
  config: LlmProviderConfig,
  freeformPrompt?: string,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
): Promise<Etude> {
  const systemPrompt = buildEtudeComposerSystemPrompt();
  const userPrompt = buildEtudeComposerUserPrompt(plan, profile, freeformPrompt, session, journalMd);

  const attemptCompose = async (promptText: string) => {
    const raw = await callLlmJson<Record<string, unknown>>(config, systemPrompt, promptText, {
      temperature: 0.45,
      maxTokens: 6144,
      timeoutMs: 28_000,
    });
    const hydrated = hydrateRawEtude(raw, plan, config);
    const report = validateAndRepairEtude(hydrated);
    const repairedCount = report.issues.filter((i) => i.severity === 'repaired').length;
    const finalized: Etude = {
      ...report.etude,
      source: 'llm',
      llmMeta: {
        provider: 'gemini',
        model: getEffectiveModel(config),
        repairedCount,
      },
    };
    return { report, etude: finalized };
  };

  // Attempt 1
  const first = await attemptCompose(userPrompt);
  if (first.report.valid && first.etude.measures.length > 0) {
    return first.etude;
  }

  // Attempt 2: Single corrective retry with exact validator errors
  const errorSummary = first.report.issues
    .filter((i) => i.severity === 'error')
    .slice(0, 8)
    .map((i) => `[bar ${(i.measureIndex ?? 0) + 1}] ${i.code}: ${i.message}`)
    .join('\n');

  const retryPrompt = [
    userPrompt,
    '',
    'CORRECTION REQUIRED: Your previous draft failed violin playability validation with these errors:',
    errorSummary || 'Empty or malformed measures array.',
    'Please regenerate a clean, valid, playable JSON etude fixing every error above.',
  ].join('\n');

  const second = await attemptCompose(retryPrompt);
  if (second.report.valid && second.etude.measures.length > 0) {
    return second.etude;
  }

  throw new Error(
    `Gemini composition could not pass biomechanical validation after retry (${second.report.issues.filter((i) => i.severity === 'error').length} errors).`,
  );
}

const VALID_BOWING_VARIANT_IDS = new Set([
  'detache',
  'slur_2_2',
  'slur_3_1',
  'slur_1_3',
  'slur_4',
  'martele',
]);

export async function pickClassicWithGemini(
  candidates: readonly import('./referenceLibrary').ReferenceExcerptMeta[],
  recentIds: string[],
  journalMd: import('./journal').PracticeNotes | string,
  activeSteer: SessionSteer | null,
  config: LlmProviderConfig,
): Promise<{ excerptId: string; bowingVariant?: string; coachingReply?: string }> {
  if (!isLlmConfigured(config)) {
    throw new Error('Gemini API key is not configured.');
  }
  if (candidates.length === 0) {
    throw new Error('No classic repertoire candidates available.');
  }

  const journalContext = buildJournalContextForLlm(journalMd);
  const candidateLines = candidates.map(
    (c) =>
      `- id="${c.id}" | composer="${c.composer}" | title="${c.workTitle}" | section="${c.sectionLabel}" | key=${c.keySignature} | skill=${c.skill} | difficulty=${c.difficulty}/10 | strings=${c.targetStrings.join(',')} | supportsBowingVariants=${c.supportsBowingVariants}`,
  );

  const steerLine = activeSteer
    ? `Active Steer: state=${activeSteer.physicalState}, label="${activeSteer.summaryLabel ?? ''}", prefer=[${activeSteer.preferSkills.join(',')}], avoid=[${activeSteer.avoidSkills.join(',')}], hints=[${activeSteer.techniqueHints.join(',')}], note="${activeSteer.freeformNote ?? ''}"`
    : 'Active Steer: none.';

  const systemPrompt = [
    'You are a thoughtful conservatory violin mentor choosing the next classic repertoire excerpt strictly from the provided candidate list.',
    'Honor the violinist’s Coach Notes and active steer while avoiding recently played IDs unless only one candidate fits.',
    'If the chosen excerpt has supportsBowingVariants=true, you may choose an appropriate `bowingVariant` from: "detache", "slur_2_2", "slur_3_1", "slur_1_3", "slur_4", "martele".',
    'Return ONLY valid JSON: { "excerptId": string, "bowingVariant"?: string, "coachingReply": string }.',
  ].join('\n');

  const userPrompt = [
    journalContext,
    '',
    steerLine,
    `Recently played excerpt IDs (avoid if alternatives exist): ${recentIds.join(', ') || 'none'}`,
    '',
    'CANDIDATES:',
    ...candidateLines,
  ].join('\n');

  const raw = await callLlmJson<Record<string, unknown>>(config, systemPrompt, userPrompt, {
    temperature: 0.3,
    maxTokens: 512,
    timeoutMs: 14_000,
  });

  const rawId = typeof raw.excerptId === 'string' ? raw.excerptId.replace(/^ref_/, '').trim() : '';
  const matched = candidates.find((c) => c.id === rawId);
  if (!matched) {
    throw new Error(`Gemini returned an invalid classic excerptId ("${rawId || 'empty'}").`);
  }

  const rawVariant =
    typeof raw.bowingVariant === 'string' ? raw.bowingVariant.trim() : undefined;
  const bowingVariant =
    matched.supportsBowingVariants && rawVariant && VALID_BOWING_VARIANT_IDS.has(rawVariant)
      ? rawVariant
      : undefined;

  const coachingReply =
    typeof raw.coachingReply === 'string' && raw.coachingReply.trim()
      ? raw.coachingReply.trim()
      : undefined;

  return {
    excerptId: matched.id,
    ...(bowingVariant ? { bowingVariant } : {}),
    ...(coachingReply ? { coachingReply } : {}),
  };
}
