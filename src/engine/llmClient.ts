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
  type ComfortLevel,
  type Etude,
  type EtudeBlueprint,
  type EtudeStyle,
  type HairpinSpan,
  type LlmModelInfo,
  type LlmProviderConfig,
  type Measure,
  type PhysicalLoad,
  type PhysicalState,
  type PitchSpec,
  type PlayerProfile,
  type RepertoireSourceMode,
  type SessionState,
  type SessionSteer,
  type SkillId,
  type SlurSpan,
  type StrainLevel,
  type ValidationConstraints,
  type ViolinString,
  type VoiceEvent,
  type WorkoutFocusMode,
  type WorkoutPlan,
} from '../types/etude';
import { buildPlayerMemoryBrief, SKILL_META } from './adaptive';
import { buildJournalContextForLlm, loadPracticeJournal } from './journal';
import { getClassicExemplarsForPlan, type ClassicExemplarSnippet } from './referenceLibrary';
import { compileCompactBars } from './scoreDsl';
import { DESTRUCTIVE_REPAIR_CODES, validateAndRepairEtude } from './validator';
import { getLevelRange } from './violinTheory';

/* ============================================================================
 * 1. Google AI Studio (Gemini) Preset & Metadata
 * ========================================================================== */

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_API_KEY_URL = 'https://aistudio.google.com/app/apikey';
export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';
export const PREFETCH_TARGET = 3;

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
  signal?: AbortSignal;
  /** Optional Gemini OpenAPI-subset JSON Schema enforced at decoding time. */
  responseSchema?: Record<string, unknown>;
  /** Optional thinking token budget for Gemini 2.5+ / 3+ models (0 disables thinking for ultra-fast tasks). */
  thinkingBudget?: number;
}

export type AgyRequestKind = 'compose_etude' | 'pick_classic' | 'semantic_steer' | 'json';

export interface AgyCallOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  steerKey?: string;
}

export interface SteerKeyContext {
  repertoireSource: RepertoireSourceMode;
  activeSteer?: SessionSteer | null;
  focusMode?: WorkoutFocusMode;
  physicalState?: PhysicalState;
  comfortLevel?: ComfortLevel;
  selectedClassicComposers?: readonly string[];
  classicsFavoritesOnly?: boolean;
  favoriteIds?: readonly string[];
  preferredBarCount?: 'auto' | 8 | 12 | 16;
}

export interface LlmConnectionResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
  model?: string;
}

/* ============================================================================
 * 2. Helpers, AGY Bridge Client & JSON Extraction
 * ========================================================================== */

function getEffectiveModel(config: LlmProviderConfig): string {
  if (config.provider === 'agy_harness') {
    return 'agy-subagent';
  }
  const trimmed = config.model?.trim();
  return trimmed || GEMINI_DEFAULT_MODEL;
}

export function isLlmReady(
  config: LlmProviderConfig | null | undefined,
  options?: { agyHarnessAvailable?: boolean },
): boolean {
  if (!config) return false;
  if (config.provider === 'agy_harness') {
    return options?.agyHarnessAvailable !== undefined
      ? Boolean(options.agyHarnessAvailable)
      : true;
  }
  return Boolean(config.apiKey?.trim());
}

export const isLlmConfigured = isLlmReady;

/**
 * Probes `./__agy/health` with a fast timeout to detect whether Caprice Studio
 * is running behind the local AGY Vite dev/preview bridge.
 * Always resolves to `false` on GitHub Pages / standalone static hosts.
 */
export async function probeAgyHarness(timeoutMs = 1500): Promise<boolean> {
  try {
    const resp = await fetchWithTimeout(
      './__agy/health',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      timeoutMs,
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as Record<string, unknown>;
    return data?.ok === true && data?.mode === 'agy-harness';
  } catch {
    return false;
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function hashFnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export type AgyPrefetchKind = 'compose_etude' | 'pick_classic';

export interface AgyPrefetchWarmResult {
  ok: boolean;
  buffered: number;
  target: number;
  queued: boolean;
}

/**
 * Computes a deterministic, filename-safe `steerKey` from the active session context
 * so prefetched etudes / classic picks stay valid until the violinist re-steers or
 * switches mode/filters.
 */
export function computeSteerKey(ctx: SteerKeyContext): string {
  const mode = ctx.repertoireSource ?? 'classics';
  const steer = ctx.activeSteer;
  const composers =
    mode === 'classics'
      ? [...(ctx.selectedClassicComposers ?? [])]
          .map((c) => c.trim())
          .filter(Boolean)
          .sort()
          .join(',')
      : '';

  const favoriteIds =
    mode === 'classics' && ctx.classicsFavoritesOnly
      ? [...(ctx.favoriteIds ?? [])]
          .map((id) => id.trim())
          .filter(Boolean)
          .sort()
          .join(',')
      : '';

  const canonical = JSON.stringify({
    mode,
    focusMode: ctx.focusMode ?? 'auto',
    physicalState: ctx.physicalState ?? 'fresh',
    comfortLevel: ctx.comfortLevel ?? 'returning_flow',
    composers,
    favoritesOnly: mode === 'classics' ? Boolean(ctx.classicsFavoritesOnly) : false,
    favoriteIds,
    preferredBarCount: mode === 'studio' ? (ctx.preferredBarCount ?? 'auto') : 'auto',
    steer: steer
      ? {
          summary: steer.summaryLabel?.trim() ?? '',
          note: steer.freeformNote?.trim() ?? '',
          physicalState: steer.physicalState,
          prefer: [...(steer.preferSkills ?? [])].sort(),
          avoid: [...(steer.avoidSkills ?? [])].sort(),
          hints: [...(steer.techniqueHints ?? [])].sort(),
          difficultyDelta: steer.difficultyDelta ?? 0,
        }
      : null,
  });

  const focusSlug = (ctx.focusMode ?? 'auto').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${mode}_${focusSlug}_${hashFnv1a32(canonical)}`;
}

function unwrapAgyPayload<T>(data: unknown): T {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    if (typeof record.error === 'string' && record.error) {
      throw new Error(record.error);
    }
    if ('result' in record) {
      return record.result as T;
    }
  }
  return data as T;
}

/**
 * Clears stale prefetched items on the local AGY bridge (`POST ./__agy/prefetch/clear`).
 * Safe no-op when not in `agy_harness` mode or when running on a static host.
 */
export async function clearAgyPrefetch(
  keepSteerKey?: string | readonly string[],
  config?: LlmProviderConfig | null,
): Promise<void> {
  if (config && config.provider !== 'agy_harness') {
    return;
  }
  const body =
    Array.isArray(keepSteerKey)
      ? { keepSteerKeys: [...keepSteerKey] }
      : typeof keepSteerKey === 'string' && keepSteerKey.trim()
        ? { keepSteerKey }
        : {};
  try {
    await fetchWithTimeout(
      './__agy/prefetch/clear',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      2500,
    );
  } catch {
    // Non-fatal on static hosts or transient bridge disconnects
  }
}

/**
 * Eagerly warms the local AGY bridge prefetch buffer (`POST ./__agy/prefetch/warm`)
 * for a given `(kind, steerKey)` pair so the AGY harness pre-generates up to `target`
 * items in the background without blocking the music stand.
 * Safe no-op when not in `agy_harness` mode or when running on a static host.
 */
export async function warmAgyPrefetch(
  kind: AgyPrefetchKind,
  steerKey: string,
  payload: Record<string, unknown>,
  config?: LlmProviderConfig | null,
  target = PREFETCH_TARGET,
): Promise<AgyPrefetchWarmResult | null> {
  if (!config || config.provider !== 'agy_harness') {
    return null;
  }
  const trimmedKey = steerKey.trim();
  if (!trimmedKey) {
    return null;
  }
  try {
    const resp = await fetchWithTimeout(
      './__agy/prefetch/warm',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          steerKey: trimmedKey,
          target,
          payload,
        }),
      },
      2500,
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as Partial<AgyPrefetchWarmResult>;
    if (typeof data.ok === 'boolean' && typeof data.buffered === 'number') {
      return {
        ok: data.ok,
        buffered: data.buffered,
        target: typeof data.target === 'number' ? data.target : target,
        queued: Boolean(data.queued),
      };
    }
    return null;
  } catch {
    // Non-fatal on static hosts or transient bridge disconnects
    return null;
  }
}

/**
 * Sends a structured request to the Vite AGY Bridge (`POST ./__agy/request`)
 * and polls `GET ./__agy/response/:id` until an AGY subagent responds.
 *
 * When a matching prefetched response is already buffered for `options.steerKey`,
 * the bridge returns `{ id, status: "ready", response }` in a single round-trip
 * and we return immediately without polling.
 */
async function callAgyHarnessWithMeta<T = unknown>(
  kind: AgyRequestKind,
  payload: Record<string, unknown>,
  options: AgyCallOptions = {},
): Promise<{ data: T; fromPrefetch: boolean }> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 400;
  const deadline = Date.now() + timeoutMs;

  const enqueueResp = await fetchWithTimeout(
    './__agy/request',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        payload,
        ...(options.steerKey ? { steerKey: options.steerKey } : {}),
      }),
    },
    Math.min(10_000, timeoutMs),
    options.signal,
  );

  if (!enqueueResp.ok) {
    throw new Error(await readErrorBody(enqueueResp));
  }

  const enqueueData = (await enqueueResp.json()) as {
    id?: string;
    status?: string;
    response?: unknown;
    error?: string;
  };

  if (enqueueData?.status === 'ready' && 'response' in enqueueData) {
    return { data: unwrapAgyPayload<T>(enqueueData.response), fromPrefetch: true };
  }

  if (!enqueueData?.id) {
    throw new Error(enqueueData?.error || 'AGY bridge did not return a request ID.');
  }

  const requestId = enqueueData.id;
  const responseUrl = `./__agy/response/${encodeURIComponent(requestId)}`;
  const cancelPendingRequest = () => {
    void fetch(`./__agy/request/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    }).catch(() => {
      // Best-effort cleanup on abort/timeout
    });
  };

  try {
    while (Date.now() < deadline) {
      if (options.signal?.aborted) {
        cancelPendingRequest();
        throw new DOMException('Aborted', 'AbortError');
      }

      const remaining = Math.max(1000, deadline - Date.now());
      const pollResp = await fetchWithTimeout(
        responseUrl,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
        Math.min(10_000, remaining),
        options.signal,
      );

      if (pollResp.status === 200) {
        const data = (await pollResp.json()) as unknown;
        return { data: unwrapAgyPayload<T>(data), fromPrefetch: false };
      }

      if (pollResp.status !== 202) {
        throw new Error(await readErrorBody(pollResp));
      }

      const waitMs = Math.min(pollIntervalMs, Math.max(0, deadline - Date.now()));
      if (waitMs > 0) {
        await sleepAbortable(waitMs, options.signal);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      cancelPendingRequest();
    }
    throw err;
  }

  cancelPendingRequest();
  throw new Error(
    `AGY Harness timed out after ${Math.round(timeoutMs / 1000)}s waiting for subagent response.`,
  );
}

export async function callAgyHarness<T = unknown>(
  kind: AgyRequestKind,
  payload: Record<string, unknown>,
  options: AgyCallOptions = {},
): Promise<T> {
  const { data } = await callAgyHarnessWithMeta<T>(kind, payload, options);
  return data;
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
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (externalSignal?.aborted) {
        throw err;
      }
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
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

function modelSupportsThinkingConfig(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return /gemini-(?:2\.5|3(?:\.\d+)?)/.test(lower) && !lower.includes('image') && !lower.includes('tts');
}

export async function callLlmJson<T = unknown>(
  config: LlmProviderConfig,
  systemPrompt: string,
  userParts: LlmContentPart[] | string,
  options: LlmCallOptions = {},
): Promise<T> {
  if (!isLlmReady(config)) {
    throw new Error('Google AI Studio API key is not connected yet.');
  }

  const parts: LlmContentPart[] =
    typeof userParts === 'string' ? [{ type: 'text', text: userParts }] : userParts;

  if (config.provider === 'agy_harness') {
    return callAgyHarness<T>(
      'json',
      {
        systemPrompt,
        userParts: parts,
        temperature: options.temperature ?? 0.35,
        maxTokens: options.maxTokens ?? 4096,
      },
      {
        timeoutMs: options.timeoutMs ?? 60_000,
        signal: options.signal,
      },
    );
  }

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
  const includeThinking =
    typeof options.thinkingBudget === 'number' &&
    Number.isFinite(options.thinkingBudget) &&
    modelSupportsThinkingConfig(model);
  const includeSchema = Boolean(options.responseSchema);

  const sendRequest = async (useSchema: boolean, useThinking: boolean): Promise<Response> => {
    const generationConfig: Record<string, unknown> = {
      responseMimeType: 'application/json',
      temperature,
      maxOutputTokens: maxTokens,
    };
    if (useSchema && options.responseSchema) {
      generationConfig.responseSchema = options.responseSchema;
    }
    if (useThinking && typeof options.thinkingBudget === 'number') {
      generationConfig.thinkingConfig = {
        thinkingBudget: Math.max(0, Math.round(options.thinkingBudget)),
      };
    }

    return fetchWithTimeout(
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
          generationConfig,
        }),
      },
      timeoutMs,
      options.signal,
    );
  };

  let resp = await sendRequest(includeSchema, includeThinking);

  // Graceful fallback if a custom/older Gemini model rejects thinkingConfig or responseSchema
  if (!resp.ok && resp.status === 400 && (includeSchema || includeThinking)) {
    const errMsg = await readErrorBody(resp);
    const mentionsConfig = /thinking|response_?schema|generation_?config/i.test(errMsg);
    if (mentionsConfig) {
      resp = await sendRequest(false, false);
      if (!resp.ok) {
        throw new Error(await readErrorBody(resp));
      }
    } else {
      throw new Error(errMsg);
    }
  } else if (!resp.ok) {
    throw new Error(await readErrorBody(resp));
  }

  const data = (await resp.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };
  const text =
    data.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('')
      .trim() ?? '';

  return extractJsonFromText<T>(text);
}

export async function testLlmConnection(
  config: LlmProviderConfig,
): Promise<LlmConnectionResult> {
  if (config.provider === 'agy_harness') {
    const startMs = Date.now();
    const ok = await probeAgyHarness(2000);
    const latencyMs = Math.max(1, Date.now() - startMs);
    if (ok) {
      return {
        ok: true,
        latencyMs,
        model: 'agy-subagent',
        message: `Connected to AGY Harness bridge (${latencyMs} ms · no API key needed)`,
      };
    }
    return {
      ok: false,
      latencyMs,
      model: 'agy-subagent',
      message:
        'AGY Harness bridge not detected — switch to Gemini API Key (BYOK) when running standalone.',
    };
  }

  if (!isLlmReady(config)) {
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
 * 5. Full AI Etude Composer (Plan-First Compact Bar DSL + Validator Firewall)
 * ========================================================================== */

const VALID_SKILL_SET = new Set<string>(ALL_SKILL_IDS);
const VALID_STYLE_SET = new Set<EtudeStyle>(['kreutzer', 'polo', 'kreutzer_polo', 'custom']);

/**
 * Plan-first Gemini JSON Schema enforcing exact field emission order:
 *   1. `blueprint` (musical form, harmony, motif, climax, shift plan)
 *   2. metadata (`keySignature`, `timeSignature`, `tempoBpm`, `tempoMarking`, ...)
 *   3. `bars` (compact Violin Bar DSL — 5x-8x fewer tokens than nested JSON)
 *   4. `title`, `coachingNote`, `practiceFocus` LAST (genuinely verified against `bars`!)
 */
export const ETUDE_COMPOSER_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'OBJECT',
  propertyOrdering: [
    'blueprint',
    'style',
    'skillId',
    'archetypeId',
    'difficulty',
    'keySignature',
    'timeSignature',
    'tempoBpm',
    'tempoMarking',
    'lhStrain',
    'rhStrain',
    'physicalLoad',
    'bars',
    'slurs',
    'hairpins',
    'title',
    'subtitle',
    'coachingNote',
    'practiceFocus',
  ],
  properties: {
    blueprint: {
      type: 'OBJECT',
      properties: {
        form: { type: 'STRING' },
        chordProgression: { type: 'ARRAY', items: { type: 'STRING' } },
        motif: { type: 'STRING' },
        climaxBar: { type: 'INTEGER' },
        shiftPlan: { type: 'STRING' },
      },
      required: ['form', 'chordProgression', 'motif'],
    },
    style: { type: 'STRING', enum: ['kreutzer', 'polo', 'kreutzer_polo', 'custom'] },
    skillId: { type: 'STRING', enum: [...ALL_SKILL_IDS] },
    archetypeId: { type: 'STRING' },
    difficulty: { type: 'NUMBER' },
    keySignature: { type: 'STRING' },
    timeSignature: {
      type: 'OBJECT',
      properties: {
        beats: { type: 'INTEGER' },
        beatValue: { type: 'INTEGER' },
      },
      required: ['beats', 'beatValue'],
    },
    tempoBpm: { type: 'INTEGER' },
    tempoMarking: { type: 'STRING' },
    lhStrain: { type: 'INTEGER' },
    rhStrain: { type: 'INTEGER' },
    physicalLoad: { type: 'STRING', enum: ['low', 'medium', 'high'] },
    bars: { type: 'ARRAY', items: { type: 'STRING' } },
    slurs: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          startMeasure: { type: 'INTEGER' },
          startEvent: { type: 'INTEGER' },
          endMeasure: { type: 'INTEGER' },
          endEvent: { type: 'INTEGER' },
        },
        required: ['startMeasure', 'startEvent', 'endMeasure', 'endEvent'],
      },
    },
    hairpins: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING', enum: ['cresc', 'decresc'] },
          startMeasure: { type: 'INTEGER' },
          startEvent: { type: 'INTEGER' },
          endMeasure: { type: 'INTEGER' },
          endEvent: { type: 'INTEGER' },
        },
        required: ['type', 'startMeasure', 'startEvent', 'endMeasure', 'endEvent'],
      },
    },
    title: { type: 'STRING' },
    subtitle: { type: 'STRING' },
    coachingNote: { type: 'STRING' },
    practiceFocus: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: [
    'blueprint',
    'keySignature',
    'timeSignature',
    'tempoBpm',
    'tempoMarking',
    'bars',
    'title',
    'coachingNote',
    'practiceFocus',
  ],
};

function normalizeSkillId(raw: unknown, fallback: SkillId): SkillId {
  if (raw === 'double_stops_crossed') return 'crossed_double_stops';
  if (typeof raw === 'string' && VALID_SKILL_SET.has(raw)) return raw as SkillId;
  return fallback;
}

function parseRawBlueprint(raw: unknown): EtudeBlueprint | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const bp: EtudeBlueprint = {};
  if (typeof obj.form === 'string' && obj.form.trim()) bp.form = obj.form.trim();
  if (Array.isArray(obj.chordProgression)) {
    const chords = obj.chordProgression
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .map((c) => c.trim());
    if (chords.length > 0) bp.chordProgression = chords;
  }
  if (typeof obj.motif === 'string' && obj.motif.trim()) bp.motif = obj.motif.trim();
  if (typeof obj.climaxBar === 'number' && Number.isFinite(obj.climaxBar)) {
    bp.climaxBar = Math.round(obj.climaxBar);
  }
  if (typeof obj.shiftPlan === 'string' && obj.shiftPlan.trim()) {
    bp.shiftPlan = obj.shiftPlan.trim();
  }
  return Object.keys(bp).length > 0 ? bp : undefined;
}

function parseRawSlurs(raw: unknown): SlurSpan[] {
  if (!Array.isArray(raw)) return [];
  const out: SlurSpan[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 4 && item.slice(0, 4).every((n) => typeof n === 'number')) {
      out.push({
        startMeasure: item[0] as number,
        startEvent: item[1] as number,
        endMeasure: item[2] as number,
        endEvent: item[3] as number,
      });
    } else if (item && typeof item === 'object') {
      const s = item as Record<string, unknown>;
      if (
        typeof s.startMeasure === 'number' &&
        typeof s.startEvent === 'number' &&
        typeof s.endMeasure === 'number' &&
        typeof s.endEvent === 'number'
      ) {
        out.push({
          startMeasure: s.startMeasure,
          startEvent: s.startEvent,
          endMeasure: s.endMeasure,
          endEvent: s.endEvent,
          ...(typeof s.invert === 'boolean' ? { invert: s.invert } : {}),
        });
      }
    }
  }
  return out;
}

function parseRawHairpins(raw: unknown): HairpinSpan[] {
  if (!Array.isArray(raw)) return [];
  const out: HairpinSpan[] = [];
  for (const item of raw) {
    if (
      Array.isArray(item) &&
      item.length >= 5 &&
      (item[0] === 'cresc' || item[0] === 'decresc') &&
      item.slice(1, 5).every((n) => typeof n === 'number')
    ) {
      out.push({
        type: item[0],
        startMeasure: item[1] as number,
        startEvent: item[2] as number,
        endMeasure: item[3] as number,
        endEvent: item[4] as number,
      });
    } else if (item && typeof item === 'object') {
      const h = item as Record<string, unknown>;
      if (
        (h.type === 'cresc' || h.type === 'decresc') &&
        typeof h.startMeasure === 'number' &&
        typeof h.startEvent === 'number' &&
        typeof h.endMeasure === 'number' &&
        typeof h.endEvent === 'number'
      ) {
        out.push({
          type: h.type,
          startMeasure: h.startMeasure,
          startEvent: h.startEvent,
          endMeasure: h.endMeasure,
          endEvent: h.endEvent,
        });
      }
    }
  }
  return out;
}

function hydrateRawEtude(
  raw: Record<string, unknown>,
  plan: WorkoutPlan,
  config: LlmProviderConfig,
): { etude: Etude; format: 'compact_dsl' | 'legacy_json'; parseWarnings: string[] } {
  const skillId = normalizeSkillId(raw.skillId, plan.skillId);
  const style: EtudeStyle =
    typeof raw.style === 'string' && VALID_STYLE_SET.has(raw.style as EtudeStyle)
      ? (raw.style as EtudeStyle)
      : plan.style;

  const tsObj =
    raw.timeSignature && typeof raw.timeSignature === 'object'
      ? (raw.timeSignature as Record<string, unknown>)
      : null;
  const timeSignature =
    tsObj && typeof tsObj.beats === 'number' && typeof tsObj.beatValue === 'number'
      ? { beats: tsObj.beats, beatValue: tsObj.beatValue }
      : plan.timeSignature;

  const keySignature =
    typeof raw.keySignature === 'string' && raw.keySignature.trim()
      ? raw.keySignature.trim()
      : plan.keySignature;
  const difficulty =
    typeof raw.difficulty === 'number' && Number.isFinite(raw.difficulty)
      ? Math.max(1, Math.min(10, Number(raw.difficulty.toFixed(1))))
      : plan.targetLevel;
  const tempoBpm =
    typeof raw.tempoBpm === 'number' && Number.isFinite(raw.tempoBpm)
      ? Math.max(48, Math.min(176, Math.round(raw.tempoBpm)))
      : plan.tempoBpm;

  const blueprint = parseRawBlueprint(raw.blueprint);
  const rawSlurs = parseRawSlurs(raw.slurs);
  const rawHairpins = parseRawHairpins(raw.hairpins);
  const rawBars = Array.isArray(raw.bars)
    ? raw.bars.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
    : [];

  let measures: Measure[];
  let slurs: SlurSpan[];
  let hairpins: HairpinSpan[];
  let format: 'compact_dsl' | 'legacy_json' = 'legacy_json';
  let parseWarnings: string[] = [];

  if (rawBars.length > 0) {
    format = 'compact_dsl';
    const compiled = compileCompactBars(rawBars, {
      keySignature,
      timeSignature,
      level: difficulty,
      tempoBpm,
      maxPosition: plan.maxPosition,
      spanScale: plan.spanScale,
      skillId,
      archetypeId: typeof raw.archetypeId === 'string' ? raw.archetypeId : plan.archetypeId,
      style,
      physicalState: plan.physicalState,
      harmonies: blueprint?.chordProgression,
      extraSlurs: rawSlurs,
      extraHairpins: rawHairpins,
    });
    measures = compiled.measures;
    slurs = compiled.slurs;
    hairpins = compiled.hairpins;
    parseWarnings = compiled.parseWarnings;
  } else {
    const rawMeasures = Array.isArray(raw.measures) ? raw.measures : [];
    measures = rawMeasures.map((m, mIdx) => {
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
              ...(typeof p.explicitFingering === 'boolean'
                ? { explicitFingering: p.explicitFingering }
                : {}),
              ...(typeof p.tieToNext === 'boolean' ? { tieToNext: p.tieToNext } : {}),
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
        ...(typeof mObj.harmony === 'string'
          ? { harmony: mObj.harmony }
          : blueprint?.chordProgression?.[mIdx]
            ? { harmony: blueprint.chordProgression[mIdx] }
            : {}),
      };
    });
    slurs = rawSlurs;
    hairpins = rawHairpins;
  }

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

  const etude: Etude = {
    id: `llm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : `${SKILL_META[skillId].shortLabel} Study in ${keySignature}`,
    ...(typeof raw.subtitle === 'string' && raw.subtitle.trim() ? { subtitle: raw.subtitle.trim() } : {}),
    style,
    skillId,
    archetypeId: typeof raw.archetypeId === 'string' ? raw.archetypeId : plan.archetypeId,
    ...(typeof raw.bowingPatternId === 'string'
      ? { bowingPatternId: raw.bowingPatternId }
      : plan.bowingPatternId
        ? { bowingPatternId: plan.bowingPatternId }
        : {}),
    difficulty,
    keySignature,
    timeSignature,
    tempoBpm,
    tempoMarking:
      typeof raw.tempoMarking === 'string' && raw.tempoMarking.trim()
        ? raw.tempoMarking.trim()
        : 'Moderato cantabile',
    measures,
    slurs,
    hairpins,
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
    ...(blueprint ? { blueprint } : {}),
    source: 'llm',
    llmMeta: {
      provider: config.provider,
      model: getEffectiveModel(config),
      repairedCount: 0,
      format,
    },
    createdAt: new Date().toISOString(),
  };

  return { etude, format, parseWarnings };
}

const INTERVAL_NAMES: Readonly<Record<number, string>> = {
  0: 'P1',
  3: 'm3',
  4: 'M3',
  5: 'P4',
  7: 'P5',
  8: 'm6',
  9: 'M6',
  12: 'P8',
};

function formatAllowedIntervals(intervals: readonly number[]): string {
  return intervals
    .map((st) => `${INTERVAL_NAMES[st] ?? `${st}st`}(${st})`)
    .join(', ');
}

function buildPlanValidationConstraints(plan: WorkoutPlan): ValidationConstraints {
  const levelRange = getLevelRange(plan.targetLevel);
  const effectiveMaxPos = Math.min(
    plan.maxPosition,
    Math.max(...levelRange.allowedPositions),
  );
  const isNoDoubleStops =
    plan.physicalState === 'left_hand_recovery' ||
    (plan.skillId !== 'double_stops' &&
      plan.skillId !== 'crossed_double_stops' &&
      plan.lhStrain <= 1);

  return {
    expectedBarCount: plan.barCount,
    expectedKeySignature: plan.keySignature,
    expectedTimeSignature: plan.timeSignature,
    maxPosition: effectiveMaxPos,
    spanScale: plan.spanScale,
    forbidDoubleStops: isNoDoubleStops,
    skillId: plan.skillId,
    archetypeId: plan.archetypeId,
    physicalState: plan.physicalState,
    forbidHistoricalComposerNames: true,
  };
}

export function buildEtudeComposerSystemPrompt(): string {
  return [
    'You are a master conservatory violin pedagogue composing bespoke 1-screenful conditioning etudes in the melodic, harmonically rewarding spirit of Rodolphe Kreutzer (42 Etudes) and Enrico Polo (30 Studies in Double Stops, Op. 30).',
    'STRICT TITLE & SUBTITLE RULE: You are the composer. NEVER include historical composer names (Kreutzer, Polo, Fiorillo, Mazas, Dont, Gaviniès, Bach, Paganini, Sitt, Wohlfahrt, Kayser, Schradieck, Rode) in `title` or `subtitle`, even when writing in their style. Use clean musical titles such as "Cantabile Crossed-Sixths Study in D Minor" or "Bariolage Study in D Major".',
    'PHRASE ARCHITECTURE & RHYTHMIC LIFE (ANTI-MONOTONY LAW):',
    '- NEVER stamp an identical 1-bar rhythm or identical slur grouping (e.g. 2+2 slurs or `q-q-q`) across every measure, and NEVER pad melodic studies with generic broken-chord arpeggio filler—weave stepwise passing tones, neighbor notes, suspensions, and rhythmic variety (dotted figures, pickups, phrase-end long notes). For bariolage, alternate a true open-string pedal against a moving melody on the adjacent string (including open-vs-stopped unisons/thirds) rather than plain arpeggios.',
    '- Shape every study as a complete classical form matching EXACTLY `Exact Bars`:',
    '  * 8 bars = 4-bar antecedent ending on a midpoint half-cadence (`V` or `V/V` at bar 4) + 4-bar consequent climbing to a climax in bars 5–7 and resolving on a beat-1 tonic downbeat in bar 8.',
    '  * 12 bars = 4-bar theme → 4-bar modulatory sequence/development → 4-bar recapitulation & V(7)->I cadence.',
    '  * 16 bars = 4-bar theme → 4-bar half-cadence continuation → 4-bar sequential climb/climax (bars 9–12) → 4-bar recapitulation & cadence.',
    '  * 20–24 bars = binary/ternary etude (A 8 bars to V/III → B 8 bars modulatory development & register climax → A\' 4–8 bars return & resonant beat-1 tonic cadence).',
    '- Maintain idiomatic bow-direction parity & even bow distribution across barlines (in fast 16th-note bars, keep an even number of bow strokes per bar so barlines NEVER force an impossible down-down retake after a 16th note). Honor Practice Journal ergonomic notes. When `Hard Max Position >= 3` and NOT in `left_hand_recovery`, visit 2nd or 3rd position cleanly for at least one expressive phrase or climax rather than staying 100% in 1st position.',
    'HARMONY-TO-PITCH FIDELITY & TWO-VOICE COUNTERPOINT:',
    '- Real tonal chord changes every 1–2 bars (`>= 4` distinct chords in `blueprint.chordProgression` and bar prefixes) including at least one coloristic harmony (secondary dominant `V/V`/`V/ii`/`V/vi`, diminished 7th, or chromatic pre-dominant). Pitches MUST genuinely realize each harmony label: include defining 3rds/7ths on V7 chords and resolve raised leading tones up by half-step.',
    '- For double-stop studies: write genuine **two-voice counterpoint**—use per-pitch ties (`~`, e.g. `d/4~+b/4:4 d/4+a/4:4`) for oblique held-anchor tones and prepared suspensions, contrary motion, and singing upper voices rather than clunky parallel block chords. Avoid stopped P5 barres (`2+2`/`3+3`) below L5, and never leap 2 strings between consecutive double stops.',
    '- For `crossed_double_stops`: include at least 3–4 genuine crossed-finger stops tagged with `x` (e.g. `@3+1x` / `@4+2x` thirds or interlocking swaps where lower string uses a higher finger than upper string)—NEVER tag ordinary sixths (`@1+2`/`@2+3`) or P5 barres as crossed.',
    '- Include purposeful dynamics (`>= 2`), hairpins (`>= 1`), and varied phrasing slurs. Write `title`, `coachingNote`, and `practiceFocus` LAST in your JSON object AFTER `bars`, and SELF-VERIFY every bar number, dynamic contrast, and technical cue directly against the exact `bars` you just wrote!',
    'COMPACT VIOLIN BAR DSL (EMIT `bars: string[]` — 1 STRING PER MEASURE):',
    '- Syntax per bar: `"<Harmony> | <tokens...>"` (exact 16th-note tick sum per bar: 4/4=16, 3/4=12, 6/8=12, 2/4=8).',
    '- Note/chord token: `<pitch>[~][+<pitch>[~]]:<ticks>[@<fingerSpec>][<artic>]` | Rest: `R:<ticks>`.',
    '- `<ticks>` in 16ths: `1`=16th, `2`=8th, `3`=dotted 8th, `4`=quarter, `6`=dotted quarter, `8`=half, `12`=dotted half, `16`=whole (NEVER use `q`/`h` or dotted 16ths).',
    '- Inline phrasing & directives (zero index drift!):',
    '  * Slurs: `( ... )` around slurred notes (works across barlines too!).',
    '  * Hairpins: `[cresc] ... [/cresc]` and `[dim] ... [/dim]` (cross-bar supported).',
    '  * Dynamics: `!pp`, `!p`, `!mp`, `!mf`, `!f`, `!ff`, `!sfz` before the target note.',
    '  * Position & string: `[I]`..`[X]` or `[1/2]` before a shift; `{sul G}`, `{sul D}`, `{sul A}`, `{sul E}` (reset with `{nat}`); expression `{cantabile}`.',
    '  * Bowing & beam break: `dn` / `up` before a note; `/` to break beam; articulations `.` (staccato), `\'` (spiccato), `^` (martele), `>` (accent), `-` (tenuto), `;` (fermata), `o` (harmonic).',
    '  * Per-pitch tie (oblique anchor / suspension): append `~` to the held pitch, e.g. `d/4~+b/4:4 d/4+a/4:4`.',
    '- PEDAGOGY-FIRST EXPLICIT FINGERING RULE (`@<fingerSpec>`):',
    '  * You control the pedagogical fingering! Explicitly mark `@...` wherever the technical goal depends on it: shifts (`@1-3`, `[III] a/5:4@3`), open-vs-4th bariolage (`e/5:1@A4 e/5:1@E0`), extensions (`@4h` high-4, `@1l` low-1), `sul G` phrases, and every crossed/anchor double stop (`@D4+A1`, `@3+1x`, `@D0+A1`).',
    '  * For routine stepwise notes in an established hand frame, you may omit `@...` — our anchor-pinned solver preserves ALL your explicit `@...` choices verbatim and fills unspecified notes cleanly around your anchors.',
    '- Micro-examples:',
    '  * Single-line bariolage/shift (4/4=16 ticks): `"I | !mf dn (e/5:1@E0 d/5:1 e/5:1@A4 c#/5:1) (e/5:1@E0 b/4:1 e/5:1@A4 a/4:1) [III] [cresc] (d/5:2@1 e/5:2 f#/5:2 g/5:2) [/cresc]"`',
    '  * Crossed double stops + held oblique anchor (3/4=12 ticks): `"i | !p {cantabile} (d/4~+a/4:4@D0+A0 d/4+bb/4:4@D0+A1) g/4+bb/4:4@D4+A1x"`',
    'HARD VIOLIN BIOMECHANICS (ZERO-REPAIR COMPLIANCE):',
    '- Open strings: G=55 (g/3), D=62 (d/4), A=69 (a/4), E=76 (e/5).',
    '- Double stops MUST use adjacent strings only: (G,D), (D,A), or (A,E), sorted low-to-high pitch.',
    '- `finger=0` ONLY on an open string; stopped notes use `finger` 1..4.',
    '- DOUBLE-STOP FINGER SPAN & SIGN LAW: On adjacent strings (5th apart), let xLow = midiLow - openLow and xHigh = midiHigh - openHigh. If xLow > xHigh (thirds/fourths), fLow > fHigh; if xLow < xHigh (sixths/octaves), fLow < fHigh; same finger ONLY on P5 barre (xLow === xHigh). Avoid over-stretched 1st-pos gaps: e.g., minor 3rd g/4+bb/4 (xLow=5, xHigh=1, gap=4st) MUST use `@D4+A1` (NOT `@D3+A1`); major 3rd f#/4+a/4 uses `@D2+A0`; sixths use `@2+1`, `@3+2`, or `@4+3`.',
    '- POLO VOICE-LEADING LAW: Between consecutive stopped double stops, prefer holding one shared anchor finger (or tying `~`) or moving stepwise at quarter/half-note speed; NEVER reverse a stopped finger pair across strings in one step (e.g. `(2,1)->(1,2)` or `(3,2)->(2,3)` is illegal below L8).',
    '- RESPECT THE EXACT BAR COUNT, KEY, METER, MAX POSITION, ALLOWED DOUBLE-STOP INTERVALS, AND MAX SLUR BEAT BUDGET listed in WORKOUT PLAN.',
    'OUTPUT JSON KEY ORDER (PLAN-FIRST -> BARS -> SELF-VERIFIED COACHING):',
    '{ blueprint: { form, chordProgression: string[], motif, climaxBar, shiftPlan }, style, skillId, archetypeId, difficulty, keySignature, timeSignature: { beats, beatValue }, tempoBpm, tempoMarking, lhStrain, rhStrain, physicalLoad, bars: string[], title, subtitle?, coachingNote, practiceFocus: string[] }.',
  ].join('\n');
}

export interface ComposePromptExtras {
  exemplars?: readonly ClassicExemplarSnippet[];
  recentStudioNotes?: readonly string[];
}

export function buildEtudeComposerUserPrompt(
  plan: WorkoutPlan,
  profile: PlayerProfile,
  freeformPrompt?: string,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
  extras?: ComposePromptExtras,
): string {
  const brief = buildPlayerMemoryBrief(profile, session);
  const journalContext = buildJournalContextForLlm(journalMd ?? loadPracticeJournal());
  const ticksPerBar = Math.round(plan.timeSignature.beats * (16 / plan.timeSignature.beatValue));
  const levelRange = getLevelRange(plan.targetLevel);
  const effectiveMaxPos = Math.min(
    plan.maxPosition,
    Math.max(...levelRange.allowedPositions),
  );
  const maxSlurQuarterBeats = Math.max(
    1,
    Math.floor((levelRange.maxSlurDurationSec * plan.tempoBpm) / 60),
  );
  const isNoDoubleStops =
    plan.physicalState === 'left_hand_recovery' ||
    (plan.skillId !== 'double_stops' &&
      plan.skillId !== 'crossed_double_stops' &&
      plan.lhStrain <= 1);
  const dsRule = isNoDoubleStops
    ? 'NO double stops (single-line melody only — protect left hand)'
    : `Allowed double-stop intervals at L${Math.round(plan.targetLevel)}: ${formatAllowedIntervals(levelRange.allowedDoubleStopIntervals)} (do NOT use other intervals like 2nds/7ths!)`;

  const lines = [
    brief,
    '',
    journalContext,
    '',
    'WORKOUT PLAN (STRICT CONSTRAINTS):',
    `- Skill: ${plan.skillId} (${SKILL_META[plan.skillId].label})`,
    `- Archetype: ${plan.archetypeId}${plan.bowingPatternId ? ` | Bowing: ${plan.bowingPatternId}` : ''}`,
    `- Style: ${plan.style} | Target Level: ${plan.targetLevel}/10 | Hard Max Position: ${effectiveMaxPos} (positions allowed: [${levelRange.allowedPositions.filter((p) => p <= effectiveMaxPos).join(', ')}]) | Span Scale: ${plan.spanScale}`,
    `- Key: ${plan.keySignature} | Time: ${plan.timeSignature.beats}/${plan.timeSignature.beatValue} (${ticksPerBar} sixteenth-ticks per bar) | Exact Bars: ${plan.barCount} | Tempo: ${plan.tempoBpm} BPM`,
    `- Double-Stop Rule: ${dsRule}`,
    `- Bow Slur Budget: Keep every slur <= ${maxSlurQuarterBeats} quarter-note beat(s) (${maxSlurQuarterBeats * 4} sixteenth-ticks, max ${levelRange.maxSlurDurationSec}s at ${plan.tempoBpm} BPM).`,
    `- Physical State: ${plan.physicalState} (target LH strain <= ${plan.lhStrain}, RH strain <= ${plan.rhStrain})`,
    `- Directives: ${plan.pedagogicalDirectives.join('; ')}`,
  ];

  const extraNote = freeformPrompt?.trim() || plan.userSteerNote?.trim();
  if (extraNote) {
    lines.push(`- Violinist's Request: "${extraNote}"`);
  }

  if (extras?.recentStudioNotes && extras.recentStudioNotes.length > 0) {
    lines.push(
      `- Recently composed in this session (create a distinctly fresh motif, contour & title): ${extras.recentStudioNotes.slice(-4).join(' | ')}`,
    );
  }

  if (extras?.exemplars && extras.exemplars.length > 0) {
    lines.push(
      '',
      'IDIOMATIC VIOLIN TEXTURE REFERENCE (borrow rhythmic density, string-crossing ergonomics & phrasing craft ONLY — compose 100% original pitches, harmony, and title):',
    );
    extras.exemplars.forEach((ex, idx) => {
      lines.push(
        `Reference #${idx + 1} (${ex.keySignature}, ${ex.timeSignature.beats}/${ex.timeSignature.beatValue}, ${ex.tempoMarking}, L${ex.difficulty}):`,
      );
      ex.bars.forEach((b, bIdx) => {
        lines.push(`  m${bIdx + 1}: ${b}`);
      });
    });
  }

  lines.push(
    '',
    `First plan \`blueprint\`, then compose EXACTLY ${plan.barCount} bars in the compact Violin Bar DSL (\`bars: string[]\`) with ZERO biomechanical violations, then write \`title\`, \`coachingNote\`, and \`practiceFocus\` verified against your exact bars. Return valid JSON only.`,
  );
  return lines.join('\n');
}

export function buildComposeEtudeAgyPayload(
  plan: WorkoutPlan,
  profile: PlayerProfile,
  freeformPrompt?: string,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
  extras?: ComposePromptExtras,
): Record<string, unknown> {
  const systemPrompt = buildEtudeComposerSystemPrompt();
  const userPrompt = buildEtudeComposerUserPrompt(
    plan,
    profile,
    freeformPrompt,
    session,
    journalMd,
    extras,
  );
  return {
    attempt: 1,
    plan,
    freeformPrompt: freeformPrompt?.trim() || undefined,
    systemPrompt,
    userPrompt,
  };
}

export interface GenerateLlmEtudeOptions {
  recentStudioNotes?: readonly string[];
  skipExemplars?: boolean;
}

function scoreComposeCandidate(candidate: {
  valid: boolean;
  etude: Etude;
  destructiveRepairCount: number;
  qualityScore: number;
}): number {
  if (candidate.etude.measures.length === 0) return -10_000;
  return (
    (candidate.valid ? 1000 : 0) +
    candidate.qualityScore -
    candidate.destructiveRepairCount * 12
  );
}

export async function generateLlmEtude(
  plan: WorkoutPlan,
  profile: PlayerProfile,
  config: LlmProviderConfig,
  freeformPrompt?: string,
  session?: SessionState,
  journalMd?: import('./journal').PracticeNotes | string,
  signal?: AbortSignal,
  steerKey?: string,
  extraOptions?: GenerateLlmEtudeOptions,
): Promise<Etude> {
  const exemplars = extraOptions?.skipExemplars
    ? []
    : await getClassicExemplarsForPlan(plan, { maxExemplars: 1, barsPerExemplar: 4 });

  const systemPrompt = buildEtudeComposerSystemPrompt();
  const userPrompt = buildEtudeComposerUserPrompt(
    plan,
    profile,
    freeformPrompt,
    session,
    journalMd,
    {
      exemplars,
      recentStudioNotes: extraOptions?.recentStudioNotes,
    },
  );
  const constraints = buildPlanValidationConstraints(plan);

  const attemptCompose = async (promptText: string, attemptNumber: number) => {
    let raw: Record<string, unknown>;
    let fromPrefetch = false;

    if (config.provider === 'agy_harness') {
      const agyRes = await callAgyHarnessWithMeta<Record<string, unknown>>(
        'compose_etude',
        {
          attempt: attemptNumber,
          plan,
          freeformPrompt: freeformPrompt?.trim() || undefined,
          systemPrompt,
          userPrompt: promptText,
        },
        {
          timeoutMs: 60_000,
          signal,
          steerKey: attemptNumber === 1 ? steerKey : undefined,
        },
      );
      raw = agyRes.data;
      fromPrefetch = agyRes.fromPrefetch;
    } else {
      raw = await callLlmJson<Record<string, unknown>>(config, systemPrompt, promptText, {
        temperature: attemptNumber === 1 ? 0.5 : 0.35,
        maxTokens: 10_240,
        timeoutMs: 35_000,
        signal,
        responseSchema: ETUDE_COMPOSER_RESPONSE_SCHEMA,
        thinkingBudget: 1024,
      });
    }

    const { etude: hydrated, format, parseWarnings } = hydrateRawEtude(raw, plan, config);
    const report = validateAndRepairEtude(hydrated, constraints);
    const repairedCount = report.issues.filter((i) => i.severity === 'repaired').length;
    const destructiveRepairCount = report.destructiveRepairCount;
    const quality = report.quality;

    const finalized: Etude = {
      ...report.etude,
      source: 'llm',
      llmMeta: {
        provider: config.provider,
        model: getEffectiveModel(config),
        repairedCount,
        destructiveRepairCount,
        ...(quality ? { qualityScore: quality.score } : {}),
        format,
      },
    };
    return {
      report,
      etude: finalized,
      format,
      parseWarnings,
      fromPrefetch,
      destructiveRepairCount,
      quality,
    };
  };

  // Attempt 1
  const first = await attemptCompose(userPrompt, 1);

  // Determine whether Attempt 1 is immediately ready to serve:
  // - Always accept valid instant AGY prefetch cache hits (0ms perceived latency)
  // - Enforce full plan-compliance, destructive-repair ceiling (<=2), and Pass-6 quality gate on
  //   all compact_dsl outputs and full-length (>=4 bar) compositions.
  const isTinyCleanLegacyFixture =
    first.format === 'legacy_json' &&
    first.etude.measures.length > 0 &&
    first.etude.measures.length < 4 &&
    first.report.valid &&
    first.destructiveRepairCount === 0;

  const firstMeetsQualityGate =
    first.report.valid &&
    first.etude.measures.length > 0 &&
    (first.fromPrefetch ||
      isTinyCleanLegacyFixture ||
      (first.destructiveRepairCount <= 2 &&
        (first.quality ? first.quality.passed && first.quality.hardFailures.length === 0 : true)));

  if (firstMeetsQualityGate) {
    return first.etude;
  }

  // Attempt 2: Surgical corrective retry citing biomechanical errors, destructive repairs & musical critiques
  const errorLines = first.report.issues
    .filter((i) => i.severity === 'error')
    .slice(0, 6)
    .map((i) => `[bar ${(i.measureIndex ?? 0) + 1}] ${i.code}: ${i.message}`);

  const destructiveRepairLines = first.report.issues
    .filter((i) => i.severity === 'repaired' && DESTRUCTIVE_REPAIR_CODES.has(i.code))
    .slice(0, 6)
    .map((i) => `[bar ${(i.measureIndex ?? 0) + 1}] REPAIRED ${i.code}: ${i.message}`);

  const qualityLines = [
    ...(first.quality?.hardFailures ?? []).map((f) => `[PLAN FAIL] ${f}`),
    ...(first.quality?.critiques ?? []).slice(0, 4).map((c) => `[MUSICALITY] ${c}`),
    ...first.parseWarnings.slice(0, 3).map((w) => `[DSL PARSE] ${w}`),
  ];

  const feedbackSummary = [...errorLines, ...destructiveRepairLines, ...qualityLines].join('\n');

  const retryPrompt = [
    userPrompt,
    '',
    'CORRECTION REQUIRED: Your previous draft failed playability, plan-compliance, or musicality checks:',
    feedbackSummary || 'Empty or malformed bars array.',
    `Please compose a fresh, clean ${plan.barCount}-measure etude in the compact Violin Bar DSL fixing every item above with zero destructive repairs.`,
  ].join('\n');

  let second: Awaited<ReturnType<typeof attemptCompose>> | null = null;
  try {
    second = await attemptCompose(retryPrompt, 2);
  } catch (retryErr) {
    // If Attempt 1 was biomechanically playable (only failed a soft musicality critique) and Attempt 2 errored, keep Attempt 1!
    if (first.report.valid && first.etude.measures.length > 0) {
      return first.etude;
    }
    throw retryErr;
  }

  // Best-of-2 selection: return whichever valid candidate scored higher so retry can never regress quality
  const candidates = [first, second].filter((c) => c.report.valid && c.etude.measures.length > 0);
  if (candidates.length > 0) {
    candidates.sort(
      (a, b) =>
        scoreComposeCandidate({
          valid: b.report.valid,
          etude: b.etude,
          destructiveRepairCount: b.destructiveRepairCount,
          qualityScore: b.quality?.score ?? 70,
        }) -
        scoreComposeCandidate({
          valid: a.report.valid,
          etude: a.etude,
          destructiveRepairCount: a.destructiveRepairCount,
          qualityScore: a.quality?.score ?? 70,
        }),
    );
    return candidates[0].etude;
  }

  const providerLabel = config.provider === 'agy_harness' ? 'AGY Harness' : 'Gemini';
  throw new Error(
    `${providerLabel} composition could not pass biomechanical validation after retry (${second.report.issues.filter((i) => i.severity === 'error').length} errors).`,
  );
}

export const generateEtudeWithLlm = generateLlmEtude;

const VALID_BOWING_VARIANT_IDS = new Set([
  'detache',
  'slur_2_2',
  'slur_3_1',
  'slur_1_3',
  'slur_4',
  'martele',
]);

type ReferenceExcerptMeta = import('./referenceLibrary').ReferenceExcerptMeta;

const CLASSIC_COMPOSER_KEYWORDS = [
  'paganini',
  'polo',
  'kreutzer',
  'mazas',
  'dont',
  'sitt',
  'wohlfahrt',
  'kayser',
  'schradieck',
  'bach',
] as const;

function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function normalizeClassicId(rawId: string): string {
  return rawId.replace(/^ref_/, '').split('__')[0].split('@')[0];
}

function getExcerptPartNumber(meta: ReferenceExcerptMeta): number | null {
  const labelMatch = meta.sectionLabel.match(/\bPart\s+(\d+)\b/i);
  if (labelMatch) return Number(labelMatch[1]);
  const idMatch = meta.id.match(/_p(\d+)$/i);
  if (idMatch) return Number(idMatch[1]);
  return null;
}

function isLaterPartExcerpt(meta: ReferenceExcerptMeta): boolean {
  const partNum = getExcerptPartNumber(meta);
  if (partNum !== null) return partNum > 1;
  if (Array.isArray(meta.cutPoints) && meta.cutPoints.length > 1) return true;
  if ((meta.startBarNumber ?? 1) > 1) return true;
  const barMatch = meta.barRange.match(/\bBars?\s+(\d+)/i);
  if (barMatch) return Number(barMatch[1]) > 1;
  return false;
}

function stratifiedPickByComposerAndPart(
  shuffledSource: readonly ReferenceExcerptMeta[],
  limit: number,
): ReferenceExcerptMeta[] {
  if (limit <= 0 || shuffledSource.length === 0) return [];
  if (shuffledSource.length <= limit) return [...shuffledSource];

  const buckets = new Map<
    string,
    { later: ReferenceExcerptMeta[]; part1: ReferenceExcerptMeta[] }
  >();
  for (const item of shuffledSource) {
    let bucket = buckets.get(item.composer);
    if (!bucket) {
      bucket = { later: [], part1: [] };
      buckets.set(item.composer, bucket);
    }
    if (isLaterPartExcerpt(item)) {
      bucket.later.push(item);
    } else {
      bucket.part1.push(item);
    }
  }

  const composers = fisherYatesShuffle([...buckets.keys()]);
  const picked: ReferenceExcerptMeta[] = [];
  let round = 0;

  while (picked.length < limit) {
    let progressed = false;
    const preferLater = round % 2 === 0;
    for (const composer of composers) {
      if (picked.length >= limit) break;
      const bucket = buckets.get(composer);
      if (!bucket) continue;
      const primary = preferLater ? bucket.later : bucket.part1;
      const secondary = preferLater ? bucket.part1 : bucket.later;
      const next = primary.shift() ?? secondary.shift();
      if (next) {
        picked.push(next);
        progressed = true;
      }
    }
    if (!progressed) break;
    round += 1;
  }

  return picked;
}

/**
 * Samples a compact, genuinely randomized cross-section of classic repertoire candidates
 * across all composers and multi-part etude excerpts (`Part 1`, `Part 2`, `Part 3`, `Part 4+`),
 * excluding `recentIds` when alternatives exist and prioritizing `activeSteer` matches in the
 * first half of the sample.
 */
export function sampleDiverseClassicCandidates(
  candidates: readonly ReferenceExcerptMeta[],
  recentIds: readonly string[],
  activeSteer: SessionSteer | null,
  maxCount = 48,
): ReferenceExcerptMeta[] {
  if (candidates.length === 0 || maxCount <= 0) return [];

  const recentSet = new Set(recentIds.map(normalizeClassicId));
  const nonRecent = candidates.filter((c) => !recentSet.has(c.id));
  const basePool = nonRecent.length > 0 ? nonRecent : candidates;
  const shuffledPool = fisherYatesShuffle(basePool);

  if (!activeSteer) {
    const sampled = stratifiedPickByComposerAndPart(shuffledPool, maxCount);
    return fisherYatesShuffle(sampled);
  }

  const steerText = [
    activeSteer.preferredStyle ?? '',
    activeSteer.summaryLabel ?? '',
    activeSteer.freeformNote ?? '',
    ...(activeSteer.techniqueHints ?? []),
  ]
    .join(' ')
    .replace(/_/g, ' ')
    .toLowerCase();

  const matchedComposerKeywords = CLASSIC_COMPOSER_KEYWORDS.filter((kw) =>
    new RegExp(`\\b${kw}\\b`, 'i').test(steerText),
  );
  const preferSkillSet = new Set(activeSteer.preferSkills ?? []);
  const avoidSkillSet = new Set(activeSteer.avoidSkills ?? []);
  const preferredKey = activeSteer.preferredKey?.trim().toLowerCase() || null;

  const scoreCandidate = (c: ReferenceExcerptMeta): number => {
    let score = 0;
    if (matchedComposerKeywords.length > 0) {
      const composerLower = c.composer.toLowerCase();
      if (matchedComposerKeywords.some((kw) => composerLower.includes(kw))) {
        score += 4;
      }
    }
    if (preferSkillSet.has(c.skill)) {
      score += 2;
    }
    if (preferredKey && c.keySignature.toLowerCase() === preferredKey) {
      score += 2;
    }
    if (avoidSkillSet.has(c.skill)) {
      score -= 2;
    }
    return score;
  };

  const priorityBudget = Math.max(1, Math.ceil(maxCount / 2));
  const scoredMatches = shuffledPool
    .map((item) => ({ item, score: scoreCandidate(item) }))
    .filter((entry) => entry.score > 0);

  // Group matching candidates by descending score tier, stratified across composers & parts
  const priorityPicks: ReferenceExcerptMeta[] = [];
  if (scoredMatches.length > 0) {
    const distinctScores = [...new Set(scoredMatches.map((e) => e.score))].sort((a, b) => b - a);
    for (const tier of distinctScores) {
      if (priorityPicks.length >= priorityBudget) break;
      const tierItems = scoredMatches.filter((e) => e.score === tier).map((e) => e.item);
      const needed = priorityBudget - priorityPicks.length;
      priorityPicks.push(...fisherYatesShuffle(stratifiedPickByComposerAndPart(tierItems, needed)));
    }
  }

  const pickedIds = new Set(priorityPicks.map((c) => c.id));
  const remainingCount = maxCount - priorityPicks.length;
  if (remainingCount <= 0) {
    return priorityPicks.slice(0, maxCount);
  }

  const remainingPool = shuffledPool.filter((c) => !pickedIds.has(c.id));
  const nonAvoidedRemaining =
    avoidSkillSet.size > 0
      ? remainingPool.filter((c) => !avoidSkillSet.has(c.skill))
      : remainingPool;
  const preferredRemainder = stratifiedPickByComposerAndPart(nonAvoidedRemaining, remainingCount);

  const remainder = [...preferredRemainder];
  if (remainder.length < remainingCount && nonAvoidedRemaining.length < remainingPool.length) {
    const usedRemainder = new Set(remainder.map((c) => c.id));
    const avoidedRemaining = remainingPool.filter((c) => !usedRemainder.has(c.id));
    remainder.push(
      ...stratifiedPickByComposerAndPart(avoidedRemaining, remainingCount - remainder.length),
    );
  }

  return [...priorityPicks, ...fisherYatesShuffle(remainder)];
}

export function buildPickClassicAgyPayload(
  candidates: readonly ReferenceExcerptMeta[],
  recentIds: string[],
  journalMd: import('./journal').PracticeNotes | string,
  activeSteer: SessionSteer | null,
  options?: { favoritesOnly?: boolean; excludeId?: string },
): {
  effectiveCandidates: readonly ReferenceExcerptMeta[];
  systemPrompt: string;
  userPrompt: string;
  payload: Record<string, unknown>;
} {
  const cleanExclude = options?.excludeId ? normalizeClassicId(options.excludeId) : null;
  const nonCurrentCandidates =
    cleanExclude && candidates.length >= 2
      ? candidates.filter((c) => c.id !== cleanExclude)
      : candidates;
  const effectiveCandidates =
    nonCurrentCandidates.length > 0 ? nonCurrentCandidates : candidates;

  const sampledCandidates = sampleDiverseClassicCandidates(
    effectiveCandidates,
    recentIds,
    activeSteer,
  );

  const journalContext = buildJournalContextForLlm(journalMd);
  const candidateLines = sampledCandidates.map((c) => {
    const bars = c.totalBars ?? c.barCount;
    const cuts = Array.isArray(c.cutPoints) && c.cutPoints.length > 0 ? c.cutPoints : [0];
    const cutsPreview = cuts.length > 8 ? `${cuts.slice(0, 8).join(',')},...` : cuts.join(',');
    return `- id="${c.id}" | composer="${c.composer}" | title="${c.workTitle}" | bars=${bars} | cutPoints=[${cutsPreview}] | key=${c.keySignature} | skill=${c.skill} | difficulty=${c.difficulty}/10 | strings=${c.targetStrings.join(',')} | supportsBowingVariants=${c.supportsBowingVariants}`;
  });

  const steerLine = activeSteer
    ? `Active Steer: state=${activeSteer.physicalState}, label="${activeSteer.summaryLabel ?? ''}", prefer=[${activeSteer.preferSkills.join(',')}], avoid=[${activeSteer.avoidSkills.join(',')}], hints=[${activeSteer.techniqueHints.join(',')}], note="${activeSteer.freeformNote ?? ''}"`
    : 'Active Steer: none.';

  const systemPrompt = [
    'You are a thoughtful conservatory violin mentor choosing the next classic repertoire work strictly from the provided CANDIDATES list.',
    'SELECTION RULES:',
    '- Strictly choose an `excerptId` that appears verbatim in CANDIDATES and avoid `recentIds` unless no other candidate fits.',
    '- Honor the violinist’s Coach Notes and Active Steer: during `left_hand_recovery`, NEVER pick `double_stops` or `crossed_double_stops` if single-line bowing/arpeggio candidates exist; during `bow_arm_recovery`, prefer lyrical cantabile/left-hand studies over rapid bowing drills.',
    '- Honor requested composers, keys, or skills from the Active Steer or Coach Notes.',
    '- Works store complete etudes with musical `cutPoints` (0-based bar indices). Actively vary across works, keys, and sections; for multi-section works, choose `startBar` strictly from that work’s `cutPoints` (and frequently pick a non-zero cutPoint for mid-study variety).',
    '- ONLY set `bowingVariant` if the chosen work has `supportsBowingVariants=true` (one of: "detache", "slur_2_2", "slur_3_1", "slur_1_3", "slur_4", "martele"); otherwise omit `bowingVariant`.',
    '- Write a warm, specific 1-sentence `coachingReply` (<= 140 chars) explaining why this study/section fits right now.',
    'Return ONLY valid JSON: { "excerptId": string, "startBar"?: number, "bowingVariant"?: string, "coachingReply": string }.',
  ].join('\n');

  const userPrompt = [
    journalContext,
    '',
    steerLine,
    ...(options?.favoritesOnly
      ? ['Selection Mode: Favorites Only (strictly choose from the violinist’s bookmarked Classics listed below).']
      : []),
    `Recently played work IDs (avoid if alternatives exist): ${recentIds.join(', ') || 'none'}`,
    '',
    'CANDIDATES:',
    ...candidateLines,
  ].join('\n');

  return {
    effectiveCandidates,
    systemPrompt,
    userPrompt,
    payload: {
      candidates: sampledCandidates,
      recentIds,
      activeSteer,
      favoritesOnly: Boolean(options?.favoritesOnly),
      excludeId: cleanExclude ?? undefined,
      systemPrompt,
      userPrompt,
    },
  };
}

const PICK_CLASSIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'OBJECT',
  properties: {
    excerptId: { type: 'STRING' },
    startBar: { type: 'INTEGER' },
    bowingVariant: { type: 'STRING' },
    coachingReply: { type: 'STRING' },
  },
  required: ['excerptId', 'coachingReply'],
  propertyOrdering: ['excerptId', 'startBar', 'bowingVariant', 'coachingReply'],
};

export async function pickClassicWithGemini(
  candidates: readonly import('./referenceLibrary').ReferenceExcerptMeta[],
  recentIds: string[],
  journalMd: import('./journal').PracticeNotes | string,
  activeSteer: SessionSteer | null,
  config: LlmProviderConfig,
  options?: { favoritesOnly?: boolean; excludeId?: string; signal?: AbortSignal; steerKey?: string },
): Promise<{ excerptId: string; startBar?: number; bowingVariant?: string; coachingReply?: string }> {
  if (!isLlmReady(config)) {
    throw new Error('AI backend is not configured.');
  }
  if (candidates.length === 0) {
    throw new Error('No classic repertoire candidates available.');
  }

  const { effectiveCandidates, systemPrompt, userPrompt, payload } = buildPickClassicAgyPayload(
    candidates,
    recentIds,
    journalMd,
    activeSteer,
    options,
  );

  const raw =
    config.provider === 'agy_harness'
      ? await callAgyHarness<Record<string, unknown>>(
          'pick_classic',
          payload,
          { timeoutMs: 60_000, signal: options?.signal, steerKey: options?.steerKey },
        )
      : await callLlmJson<Record<string, unknown>>(config, systemPrompt, userPrompt, {
          temperature: 0.3,
          maxTokens: 512,
          timeoutMs: 14_000,
          signal: options?.signal,
          responseSchema: PICK_CLASSIC_RESPONSE_SCHEMA,
          thinkingBudget: 0,
        });

  const rawId = typeof raw.excerptId === 'string' ? normalizeClassicId(raw.excerptId.trim()) : '';
  const matched =
    effectiveCandidates.find((c) => c.id === rawId) ??
    effectiveCandidates.find((c) => c.legacySections?.some((sec) => sec.id === rawId));
  if (!matched) {
    const providerLabel = config.provider === 'agy_harness' ? 'AGY Harness' : 'Gemini';
    throw new Error(`${providerLabel} returned an invalid classic excerptId ("${rawId || 'empty'}").`);
  }

  const totalBars = matched.totalBars ?? matched.barCount;
  const rawStartBar =
    typeof raw.startBar === 'number' &&
    Number.isInteger(raw.startBar) &&
    raw.startBar >= 0 &&
    raw.startBar < totalBars
      ? raw.startBar
      : undefined;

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
    ...(rawStartBar !== undefined ? { startBar: rawStartBar } : {}),
    ...(bowingVariant ? { bowingVariant } : {}),
    ...(coachingReply ? { coachingReply } : {}),
  };
}

export const selectReferenceEtudeWithLlm = pickClassicWithGemini;
