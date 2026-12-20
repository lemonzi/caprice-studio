/**
 * Public-Domain Verbatim Violin Etude & Solo Repertoire Reference Library.
 *
 * STRICT PUBLIC-DOMAIN & VERBATIM ACCURACY POLICY:
 * - Every composer included here is strictly pre-1900 / >100 years public domain
 *   (e.g., J.S. Bach, Niccolò Paganini, Hans Sitt, Rodolphe Kreutzer, Enrico Polo).
 * - Repertoire data lives outside the JS bundle in `public/repertoire/catalog.json`
 *   and per-book JSON files under `public/repertoire/books/<bookId>.json`, loaded
 *   lazily on demand via `fetch` in browsers and via `node:fs/promises` in Node/Vitest.
 * - Long works are split into musical, full 13" conservatory page chunks (11–16 bars)
 *   organized by target string / technical focus.
 */

import type {
  ArticulationType,
  BaseDuration,
  BookmarkedEtude,
  DynamicMark,
  Etude,
  FingerNumber,
  HairpinSpan,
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
  INDEX_TO_STRING,
  MAX_OFFSET_BY_STRING,
  OPEN_MIDI_BY_STRING,
  STRING_TO_INDEX,
  findBestStringAndFinger,
  getPositionBounds,
  vexKeyToMidi,
} from './violinTheory';
import { validateAndRepairEtude } from './validator';

export interface FermataTarget {
  measure: number;
  event: number;
}

export interface LegacySectionRef {
  id: string;
  startBar: number;
  barCount: number;
}

export interface ViewportDimensions {
  width: number;
  height: number;
}

export interface ClassicSliceOptions {
  startBar?: number;
  randomizeStart?: boolean;
  viewport?: ViewportDimensions;
  maxBars?: number;
  maxEventsPerBar?: number;
}

export interface ClassicSlicePlan {
  startBar: number;
  endBar: number;
  barCount: number;
  barsPerSystem: number;
  systemCount: number;
  barRangeLabel: string;
  isPartial: boolean;
}

export interface ReferenceExcerptMeta {
  bookId: string;
  id: string;
  composer: string;
  workTitle: string;
  sectionLabel: string;
  barRange: string;
  barCount: number;
  totalBars: number;
  startBarNumber?: number;
  avgEventsPerBar: number;
  cutPoints: number[];
  legacySections?: LegacySectionRef[];
  targetStrings: ViolinString[];
  skill: SkillId;
  keySignature: string;
  timeSignature: TimeSignature;
  tempoBpm: number;
  tempoMarking: string;
  difficulty: number;
  lhStrain: StrainLevel;
  rhStrain: StrainLevel;
  physicalLoad: PhysicalLoad;
  supportsBowingVariants: boolean;
  sourceAttribution: string;
  publicDomainNote: string;
  coachingCue: string;
  fermataAt?: FermataTarget[];
  bariolage?: boolean;
}

export type BookSlurTuple = [number, number, number, number];
export type BookDynamicTuple = [number, number, DynamicMark];
export type BookHairpinTuple = ['cresc' | 'decresc', number, number, number, number];

export interface BookExcerpt extends Omit<ReferenceExcerptMeta, 'bookId'> {
  bookId?: string;
  bars: string[];
  /** Optional authentic printed slurs `[startMeasure, startEvent, endMeasure, endEvent]` (0-based whole-work indices). */
  slurs?: BookSlurTuple[];
  /** Optional authentic printed dynamics `[measure, event, dynamic]` (0-based whole-work indices). */
  dynamics?: BookDynamicTuple[];
  /** Optional authentic printed hairpins `['cresc' | 'decresc', startMeasure, startEvent, endMeasure, endEvent]` (0-based whole-work indices). */
  hairpins?: BookHairpinTuple[];
}

export type BookWork = BookExcerpt;

export interface RepertoireBook {
  bookId: string;
  composer: string;
  collectionTitle: string;
  excerpts: BookExcerpt[];
}

export interface RepertoireCatalog {
  version: number;
  composers: string[];
  excerpts: ReferenceExcerptMeta[];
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

const EMPTY_EXCERPTS: readonly ReferenceExcerptMeta[] = [];
const EMPTY_COMPOSERS: readonly string[] = [];

let catalogCache: RepertoireCatalog | null = null;
let catalogPromise: Promise<RepertoireCatalog> | null = null;
const bookCache = new Map<string, RepertoireBook>();
const bookPromises = new Map<string, Promise<RepertoireBook>>();

function isNodeRuntime(): boolean {
  if (typeof window === 'undefined') return true;
  const g = globalThis as { process?: { versions?: { node?: string } } };
  return Boolean(g.process?.versions?.node);
}

async function loadRepertoireJson<T>(relativePath: string): Promise<T> {
  if (isNodeRuntime()) {
    const fsSpec = 'node:fs/promises';
    const pathSpec = 'node:path';
    const urlSpec = 'node:url';
    const [fs, path, url] = await Promise.all([
      import(/* @vite-ignore */ fsSpec),
      import(/* @vite-ignore */ pathSpec),
      import(/* @vite-ignore */ urlSpec),
    ]);
    const currentDir = path.dirname(url.fileURLToPath(import.meta.url));
    const fullPath = path.resolve(currentDir, '../../public/repertoire', relativePath);
    const raw = await fs.readFile(fullPath, 'utf-8');
    return JSON.parse(raw) as T;
  }

  const response = await fetch(`./repertoire/${relativePath}`);
  if (!response.ok) {
    throw new Error(
      `Failed to load repertoire asset "./repertoire/${relativePath}" (HTTP ${response.status}).`,
    );
  }
  return (await response.json()) as T;
}

export function parseReferenceId(rawId: string): { id: string; startBar?: number } {
  const stripped = rawId.startsWith('ref_') ? rawId.slice(4) : rawId;
  const withoutVariant = stripped.split('__')[0];
  const atIdx = withoutVariant.indexOf('@');
  if (atIdx === -1) {
    return { id: withoutVariant };
  }
  const id = withoutVariant.slice(0, atIdx);
  const startRaw = Number(withoutVariant.slice(atIdx + 1));
  if (Number.isInteger(startRaw) && startRaw >= 0) {
    return { id, startBar: startRaw };
  }
  return { id };
}

export function normalizeReferenceId(rawId: string): string {
  return parseReferenceId(rawId).id;
}

function normalizeRefId(rawId: string): string {
  return normalizeReferenceId(rawId);
}

/**
 * Loads and caches `public/repertoire/catalog.json` as a singleton promise.
 * Safe to call multiple times concurrently; retries automatically if a previous load failed.
 */
export function initReferenceLibrary(): Promise<RepertoireCatalog> {
  if (catalogCache) {
    return Promise.resolve(catalogCache);
  }
  if (!catalogPromise) {
    catalogPromise = loadRepertoireJson<RepertoireCatalog>('catalog.json')
      .then((catalog) => {
        catalogCache = catalog;
        return catalog;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

export function isReferenceLibraryLoaded(): boolean {
  return catalogCache !== null;
}

export function getReferenceExcerpts(): readonly ReferenceExcerptMeta[] {
  return catalogCache ? catalogCache.excerpts : EMPTY_EXCERPTS;
}

export function getReferenceComposers(): readonly string[] {
  return catalogCache ? catalogCache.composers : EMPTY_COMPOSERS;
}

export function isReferenceEtude(etude: Pick<Etude, 'id'> | null | undefined): boolean {
  return Boolean(etude?.id && etude.id.startsWith('ref_'));
}

export function getReferenceExcerptMeta(id: string): ReferenceExcerptMeta | undefined {
  if (!catalogCache) return undefined;
  const clean = normalizeRefId(id);
  const direct = catalogCache.excerpts.find((e) => e.id === clean);
  if (direct) return direct;
  return catalogCache.excerpts.find((e) =>
    e.legacySections?.some((sec) => sec.id === clean),
  );
}

function resolveCatalogWork(
  catalog: RepertoireCatalog,
  rawId: string,
): { meta: ReferenceExcerptMeta; parsedStartBar?: number; legacySection?: LegacySectionRef } {
  const { id: clean, startBar: parsedStartBar } = parseReferenceId(rawId);
  const direct = catalog.excerpts.find((e) => e.id === clean);
  if (direct) {
    return { meta: direct, parsedStartBar };
  }
  for (const work of catalog.excerpts) {
    const legacy = work.legacySections?.find((sec) => sec.id === clean);
    if (legacy) {
      return { meta: work, parsedStartBar, legacySection: legacy };
    }
  }
  throw new Error(`Classic repertoire excerpt "${clean || rawId}" was not found in the catalog.`);
}

function getDefaultViewport(): ViewportDimensions {
  if (
    typeof window !== 'undefined' &&
    typeof window.innerWidth === 'number' &&
    typeof window.innerHeight === 'number' &&
    window.innerWidth > 40 &&
    window.innerHeight > 40
  ) {
    return { width: window.innerWidth, height: window.innerHeight };
  }
  return { width: 1308, height: 761 };
}

/**
 * Computes a viewport-adaptive slice plan for a whole-work repertoire entry:
 * - Portrait (e.g. 13" iPad 966x1103): 5 systems x 4 bars (20 bars) for normal/8th density,
 *   or 5x3 (15 bars) / 4x3 (12 bars for 9/8 & 12/8) for dense 16th-note works.
 * - Landscape (e.g. 13" iPad 1308x761): 4 systems x 4 bars (16 bars) for normal/8th density,
 *   or 4x3 (12 bars) for dense 16th-note works.
 * - Compact (<700px wide or <650px tall): 3 systems x 3-4 bars (9-12 bars).
 *
 * When `randomizeStart` is true on multi-page works, picks uniformly from `work.cutPoints`
 * that have enough remaining bars so every section/position of a long etude gets equal play.
 */
export function computeClassicSlicePlan(
  work: Pick<
    ReferenceExcerptMeta,
    'barCount' | 'barRange' | 'timeSignature' | 'totalBars' | 'avgEventsPerBar' | 'cutPoints' | 'startBarNumber' | 'skill'
  >,
  options?: ClassicSliceOptions,
): ClassicSlicePlan {
  const totalBars = Math.max(1, work.totalBars ?? work.barCount);
  const avgEvents = work.avgEventsPerBar ?? 8;
  const ts = work.timeSignature;
  const isCompoundLongMeter = ts.beatValue === 8 && ts.beats >= 9;
  const isDoubleStops =
    work.skill === 'double_stops' || work.skill === 'crossed_double_stops';
  const maxEvents = options?.maxEventsPerBar ?? avgEvents;
  // Align with vexRenderer.ts `isDense16ths` threshold (`maxEventsPerBar >= 12 || avgEventsPerBar >= 10`)
  // so Portrait never slices 20 bars for a work that vexRenderer will lay out at 3 bars/system (7x3).
  const isDense =
    avgEvents >= 10 || maxEvents >= 12 || (isCompoundLongMeter && avgEvents >= 9);

  const vp = options?.viewport ?? getDefaultViewport();
  const isCompact = vp.width < 700 || vp.height < 650;
  const isPortrait = !isCompact && vp.height > vp.width;

  let targetSystems: number;
  let barsPerSystem: number;
  if (isCompact) {
    targetSystems = 3;
    barsPerSystem = isDense ? 3 : 4;
  } else if (isPortrait) {
    if (isDense) {
      targetSystems =
        isCompoundLongMeter || avgEvents >= 15.5 || isDoubleStops ? 4 : 5;
      barsPerSystem = 3;
    } else {
      targetSystems = 5;
      barsPerSystem = 4;
    }
  } else {
    targetSystems = 4;
    barsPerSystem = isDense ? 3 : 4;
  }

  let targetBars = targetSystems * barsPerSystem;
  if (options?.maxBars !== undefined && options.maxBars > 0) {
    targetBars = Math.min(targetBars, options.maxBars);
  }

  const cutPoints =
    Array.isArray(work.cutPoints) && work.cutPoints.length > 0 ? work.cutPoints : [0];

  let startBar: number;
  if (options?.startBar !== undefined) {
    startBar = Math.max(0, Math.min(totalBars - 1, Math.floor(options.startBar)));
  } else if (options?.randomizeStart && totalBars > targetBars) {
    const minRemaining = Math.min(targetBars, 8);
    const eligible = cutPoints.filter((cp) => cp >= 0 && totalBars - cp >= minRemaining);
    const pool = eligible.length > 0 ? eligible : [0];
    startBar = pool[Math.floor(Math.random() * pool.length)];
  } else {
    startBar = 0;
  }

  const remaining = totalBars - startBar;
  let endBar: number;
  if (remaining <= targetBars) {
    endBar = totalBars;
  } else {
    const idealEnd = startBar + targetBars;
    // Prefer an exact cutPoint at idealEnd; otherwise keep idealEnd (exact targetSystems * barsPerSystem)
    // so every system fills evenly with zero wasted whitespace and zero orphan rows.
    if (cutPoints.includes(idealEnd)) {
      endBar = idealEnd;
    } else if (remaining <= targetBars + 2 && totalBars - startBar <= targetBars) {
      endBar = totalBars;
    } else {
      endBar = idealEnd;
    }
  }

  const barCount = Math.max(1, endBar - startBar);
  const systemCount = Math.ceil(barCount / barsPerSystem);
  const isPartial = startBar > 0 || endBar < totalBars;
  const scoreOffset = work.startBarNumber ?? 1;
  const barRangeLabel = !isPartial
    ? work.barRange
    : `Bars ${scoreOffset + startBar}–${scoreOffset + endBar - 1}`;

  return {
    startBar,
    endBar,
    barCount,
    barsPerSystem,
    systemCount,
    barRangeLabel,
    isPartial,
  };
}

/**
 * Extracts unique normalized Classics excerpt IDs from the player's bookmarks,
 * keeping only entries that correspond to valid excerpts in the loaded catalog.
 */
export function getBookmarkedReferenceIds(
  bookmarks: readonly Pick<BookmarkedEtude, 'etude'>[],
): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const bm of bookmarks) {
    if (!isReferenceEtude(bm.etude)) continue;
    const meta = getReferenceExcerptMeta(bm.etude.id);
    if (meta && !seen.has(meta.id)) {
      seen.add(meta.id);
      ids.push(meta.id);
    }
  }
  return ids;
}

export interface ClassicCandidateResolution {
  /** Effective candidates for both AI-steered and Random Shuffle Classics. */
  candidates: ReferenceExcerptMeta[];
  /** All bookmarked Classics excerpts present in the catalog. */
  favoriteExcerpts: ReferenceExcerptMeta[];
  /** Bookmarked Classics excerpts matching the active author filter. */
  matchingFavorites: ReferenceExcerptMeta[];
  /** Active composers after sanitizing against the catalog (defaults to all composers). */
  activeComposers: string[];
  /** True when `candidates` is actively restricted to bookmarked Classics. */
  usingFavoritesPool: boolean;
  /** Set when `favoritesOnly` was requested but could not be satisfied strictly within active authors. */
  fallbackReason: 'no_favorites' | 'no_favorites_for_authors' | null;
}

/**
 * Resolves the effective Classics candidate pool for both AI-steered and Random Shuffle modes,
 * strictly honoring active author toggles and optional Favorites-only filtering.
 */
export function resolveClassicCandidates(options: {
  selectedComposers?: readonly string[];
  favoritesOnly?: boolean;
  favoriteIds?: readonly string[];
  allExcerpts?: readonly ReferenceExcerptMeta[];
  allComposers?: readonly string[];
}): ClassicCandidateResolution {
  const allExcerpts = options.allExcerpts ?? getReferenceExcerpts();
  const allComposers = options.allComposers ?? getReferenceComposers();

  const validSelected = (options.selectedComposers ?? []).filter((c) => allComposers.includes(c));
  const activeComposers = validSelected.length > 0 ? validSelected : [...allComposers];
  const activeComposerSet = new Set(activeComposers);

  const authorFiltered = allExcerpts.filter((e) => activeComposerSet.has(e.composer));
  const baseAuthorPool = authorFiltered.length > 0 ? authorFiltered : [...allExcerpts];

  const favIdSet = new Set((options.favoriteIds ?? []).map(normalizeReferenceId));
  const favoriteExcerpts =
    favIdSet.size > 0
      ? allExcerpts.filter(
          (e) =>
            favIdSet.has(e.id) ||
            Boolean(e.legacySections?.some((sec) => favIdSet.has(sec.id))),
        )
      : [];
  const matchingFavorites = favoriteExcerpts.filter((e) => activeComposerSet.has(e.composer));

  if (!options.favoritesOnly) {
    return {
      candidates: baseAuthorPool,
      favoriteExcerpts,
      matchingFavorites,
      activeComposers,
      usingFavoritesPool: false,
      fallbackReason: null,
    };
  }

  if (favoriteExcerpts.length === 0) {
    return {
      candidates: baseAuthorPool,
      favoriteExcerpts,
      matchingFavorites,
      activeComposers,
      usingFavoritesPool: false,
      fallbackReason: 'no_favorites',
    };
  }

  if (matchingFavorites.length > 0) {
    return {
      candidates: matchingFavorites,
      favoriteExcerpts,
      matchingFavorites,
      activeComposers,
      usingFavoritesPool: true,
      fallbackReason: null,
    };
  }

  return {
    candidates: favoriteExcerpts,
    favoriteExcerpts,
    matchingFavorites,
    activeComposers,
    usingFavoritesPool: true,
    fallbackReason: 'no_favorites_for_authors',
  };
}

/**
 * Lazily loads and caches an individual repertoire book JSON (`public/repertoire/books/<bookId>.json`).
 */
export function loadReferenceBook(bookId: string): Promise<RepertoireBook> {
  const cached = bookCache.get(bookId);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = bookPromises.get(bookId);
  if (pending) {
    return pending;
  }
  const promise = loadRepertoireJson<RepertoireBook>(`books/${bookId}.json`)
    .then((book) => {
      bookCache.set(bookId, book);
      bookPromises.delete(bookId);
      return book;
    })
    .catch((err) => {
      bookPromises.delete(bookId);
      throw err;
    });
  bookPromises.set(bookId, promise);
  return promise;
}

function inferPositionFromOffsetAndFinger(offset: number, finger: FingerNumber): number | null {
  if (offset <= 0 || finger === 0) return null;
  let bestPos: number | null = null;
  let bestPenalty = Infinity;
  for (const pos of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const { canonicalF1 } = getPositionBounds(pos);
    const rel = offset - canonicalF1;
    let penalty = Infinity;
    if (finger === 1) {
      if (rel === 0) penalty = 0;
      else if (rel === -1) penalty = 0.5;
    } else if (finger === 2) {
      if (rel === 1 || rel === 2) penalty = 0;
    } else if (finger === 3) {
      if (rel === 3 || rel === 4) penalty = 0;
    } else if (finger === 4) {
      if (rel === 5) penalty = 0;
      else if (rel === 6) penalty = 0.6;
    }
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestPos = pos;
    }
  }
  return bestPos;
}

function inferStringAndPositionForExplicitFinger(
  midi: number,
  finger: FingerNumber,
  prevPos: number,
  prevString?: ViolinString,
): { string: ViolinString; position: number } {
  if (finger === 0) {
    for (const s of INDEX_TO_STRING) {
      if (OPEN_MIDI_BY_STRING[s] === midi) {
        const nextPos = midi <= 69 && prevPos > 3 ? 1 : prevPos;
        return { string: s, position: nextPos };
      }
    }
    const fb = findBestStringAndFinger(midi, prevPos, prevString);
    return { string: fb.string, position: fb.position };
  }

  let best: { string: ViolinString; position: number; score: number } | null = null;
  for (const s of INDEX_TO_STRING) {
    const offset = midi - OPEN_MIDI_BY_STRING[s];
    if (offset < 1 || offset > MAX_OFFSET_BY_STRING[s]) continue;
    for (const pos of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const { canonicalF1 } = getPositionBounds(pos);
      const rel = offset - canonicalF1;
      let extPenalty = Infinity;
      if (finger === 1) {
        if (rel === 0) extPenalty = 0;
        else if (rel === -1) extPenalty = 0.6;
      } else if (finger === 2) {
        if (rel === 1 || rel === 2) extPenalty = 0;
      } else if (finger === 3) {
        if (rel === 3 || rel === 4) extPenalty = 0;
      } else if (finger === 4) {
        if (rel === 5) extPenalty = 0;
        else if (rel === 6) extPenalty = 0.7;
      }
      if (!Number.isFinite(extPenalty)) continue;

      let score = extPenalty + Math.abs(pos - prevPos) * 0.8 + (pos > 1 ? (pos - 1) * 0.25 : 0);
      if (prevString && prevString === s) score -= 0.4;
      if (s === 'G' && offset > 12) score += 1.0;
      if (s === 'D' && offset > 14) score += 0.8;
      if (!best || score < best.score) {
        best = { string: s, position: pos, score };
      }
    }
  }

  if (best) {
    return { string: best.string, position: best.position };
  }
  const fb = findBestStringAndFinger(midi, prevPos, prevString);
  return { string: fb.string, position: fb.position };
}

function assignDoubleStopPitches(
  vexKeys: string[],
  prevPos = 1,
  explicitFingers?: FingerNumber[],
): { pitches: PitchSpec[]; position: number } {
  const midis = vexKeys
    .map((k, idx) => ({ vexKey: k, midi: vexKeyToMidi(k), explicitF: explicitFingers?.[idx] }))
    .sort((a, b) => a.midi - b.midi);
  const pairs: readonly [ViolinString, ViolinString][] = [
    ['G', 'D'],
    ['D', 'A'],
    ['A', 'E'],
  ];
  let best: {
    lowStr: ViolinString;
    highStr: ViolinString;
    lowOff: number;
    highOff: number;
    lowFinger: FingerNumber;
    highFinger: FingerNumber;
    position: number;
    score: number;
  } | null = null;

  for (const [lowStr, highStr] of pairs) {
    const lowOff = midis[0].midi - OPEN_MIDI_BY_STRING[lowStr];
    const highOff = midis[1].midi - OPEN_MIDI_BY_STRING[highStr];
    const maxHighOff = highStr === 'E' ? 19 : 15;
    if (lowOff < 0 || lowOff > 14 || highOff < 0 || highOff > maxHighOff) continue;

    // Determine best shared hand position for this string pair
    const candPositions = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const pos of candPositions) {
      const { canonicalF1, minOffset, maxOffset } = getPositionBounds(pos);
      const mapF = (off: number): FingerNumber | null => {
        if (off === 0) return 0;
        if (off < minOffset || off > maxOffset) return null;
        const rel = off - canonicalF1;
        if (rel <= 0) return 1;
        if (rel <= 2) return 2;
        if (rel <= 4) return 3;
        return 4;
      };
      const lowF = midis[0].explicitF !== undefined ? midis[0].explicitF : mapF(lowOff);
      const highF = midis[1].explicitF !== undefined ? midis[1].explicitF : mapF(highOff);
      if (lowF === null || highF === null) continue;
      // Avoid impossible open-string mismatch when explicit finger is provided
      if ((lowOff === 0) !== (lowF === 0)) continue;
      if ((highOff === 0) !== (highF === 0)) continue;
      // If explicit fingers are given, ensure the position matches the stopped notes
      if (midis[0].explicitF !== undefined && lowOff > 0) {
        const inferred = inferPositionFromOffsetAndFinger(lowOff, lowF);
        if (inferred !== null && inferred !== pos) continue;
      }
      if (midis[1].explicitF !== undefined && highOff > 0) {
        const inferred = inferPositionFromOffsetAndFinger(highOff, highF);
        if (inferred !== null && inferred !== pos) continue;
      }

      const stoppedPos = lowOff === 0 && highOff === 0 ? 1 : pos;
      const isStoppedOctave = midis[1].midi - midis[0].midi === 12 && lowOff > 0;
      const octavePenalty =
        isStoppedOctave && (lowF !== 1 || highF !== 4) ? 8 : 0;
      const score =
        Math.abs(stoppedPos - prevPos) * 2.5 +
        stoppedPos * 1.2 +
        Math.max(lowOff, highOff) * 0.5 +
        Math.abs(lowOff - highOff) * 0.4 +
        octavePenalty;
      if (!best || score < best.score) {
        best = {
          lowStr,
          highStr,
          lowOff,
          highOff,
          lowFinger: lowF,
          highFinger: highF,
          position: stoppedPos,
          score,
        };
      }
    }
  }

  if (best) {
    return {
      position: best.position,
      pitches: [
        {
          vexKey: midis[0].vexKey,
          midi: midis[0].midi,
          string: best.lowStr,
          finger: best.lowFinger,
          ...(midis[0].explicitF !== undefined ? { explicitFingering: true } : {}),
        },
        {
          vexKey: midis[1].vexKey,
          midi: midis[1].midi,
          string: best.highStr,
          finger: best.highFinger,
          ...(midis[1].explicitF !== undefined ? { explicitFingering: true } : {}),
        },
      ],
    };
  }

  const fallbackPitches = midis.map((m) => {
    const fit = findBestStringAndFinger(m.midi, 1);
    return {
      vexKey: m.vexKey,
      midi: m.midi,
      string: fit.string,
      finger: m.explicitF ?? fit.finger,
      ...(m.explicitF !== undefined ? { explicitFingering: true } : {}),
    };
  });
  return { pitches: fallbackPitches, position: 1 };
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
  meta: ReferenceExcerptMeta,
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

const KEY_TONIC_VEX: Readonly<Record<string, { letter: string; pc: number }>> = {
  C: { letter: 'c', pc: 0 },
  Am: { letter: 'a', pc: 9 },
  G: { letter: 'g', pc: 7 },
  Em: { letter: 'e', pc: 4 },
  D: { letter: 'd', pc: 2 },
  Bm: { letter: 'b', pc: 11 },
  A: { letter: 'a', pc: 9 },
  'F#m': { letter: 'f#', pc: 6 },
  E: { letter: 'e', pc: 4 },
  'C#m': { letter: 'c#', pc: 1 },
  B: { letter: 'b', pc: 11 },
  'G#m': { letter: 'g#', pc: 8 },
  F: { letter: 'f', pc: 5 },
  Dm: { letter: 'd', pc: 2 },
  Bb: { letter: 'bb', pc: 10 },
  Gm: { letter: 'g', pc: 7 },
  Eb: { letter: 'eb', pc: 3 },
  Cm: { letter: 'c', pc: 0 },
  Ab: { letter: 'ab', pc: 8 },
  Fm: { letter: 'f', pc: 5 },
  Db: { letter: 'db', pc: 1 },
  Bbm: { letter: 'bb', pc: 10 },
};

function splitTicksIntoRests(remainingTicks: number, startIndex: number): VoiceEvent[] {
  const allowed = [16, 12, 8, 6, 4, 3, 2, 1];
  const rests: VoiceEvent[] = [];
  let rem = remainingTicks;
  let idx = startIndex;
  while (rem > 0) {
    const pick = allowed.find((t) => t <= rem) ?? 1;
    const spec = TICKS_TO_DURATION[pick] ?? { duration: '16' as BaseDuration };
    rests.push({
      index: idx++,
      isRest: true,
      pitches: [],
      duration: spec.duration,
      ...(spec.dotted ? { dotted: true } : {}),
    });
    rem -= pick;
  }
  return rests;
}

function resolveLeadingToneUp(vexKey: string): string | null {
  const m = /^([a-g])(#)\/(\d)$/.exec(vexKey.trim().toLowerCase());
  if (!m) return null;
  const letter = m[1];
  const oct = Number(m[3]);
  const nextMap: Record<string, [string, number]> = {
    c: ['d', oct],
    d: ['e', oct],
    e: ['f', oct],
    f: ['g', oct],
    g: ['a', oct],
    a: ['b', oct],
    b: ['c', oct + 1],
  };
  const next = nextMap[letter];
  return next ? `${next[0]}/${next[1]}` : null;
}

function buildNaturalEndingMeasure(
  meta: ReferenceExcerptMeta,
  measureIndex: number,
  precedingEvent: VoiceEvent | undefined,
  prevString: ViolinString | undefined,
  prevPos: number,
  maxPos: number,
  nextDownbeatPitchPart?: string,
): Measure {
  const totalTicks = Math.round((meta.timeSignature.beats * 16) / meta.timeSignature.beatValue);
  const arrivalTicks =
    totalTicks === 4
      ? 2
      : totalTicks === 6
        ? 4
        : meta.timeSignature.beatValue === 8 && totalTicks >= 12
          ? 6
          : Math.min(4, totalTicks);

  const arrivalSpec = TICKS_TO_DURATION[arrivalTicks] ?? { duration: 'q' as BaseDuration };
  const prevPitch = precedingEvent && !precedingEvent.isRest ? precedingEvent.pitches[0] : undefined;
  const prevMidi = prevPitch?.midi ?? null;

  let pitches: PitchSpec[];
  let position = prevPos;

  // If the preceding note is a raised leading tone (e.g. G#4) and the candidate arrival pitch
  // would jump a tritone (e.g. G#4 -> D5) or fail to resolve smoothly, resolve up by half-step (G#4 -> A4).
  const leadingToneResolution =
    prevPitch && precedingEvent?.pitches.length === 1
      ? resolveLeadingToneUp(prevPitch.vexKey)
      : null;

  if (nextDownbeatPitchPart && nextDownbeatPitchPart !== 'R') {
    const rawKeys = nextDownbeatPitchPart.split('+');
    if (rawKeys.length === 2) {
      const ds = assignDoubleStopPitches(rawKeys, prevPos);
      pitches = ds.pitches;
      position = ds.position;
    } else {
      let vexKey = rawKeys[0];
      let midi = vexKeyToMidi(vexKey);
      if (prevMidi !== null) {
        const ivMod = Math.abs(midi - prevMidi) % 12;
        if (leadingToneResolution && (ivMod === 6 || ivMod === 10 || ivMod === 11)) {
          vexKey = leadingToneResolution;
          midi = vexKeyToMidi(vexKey);
        }
      }
      const fit = findBestStringAndFinger(midi, Math.max(1, Math.min(maxPos, prevPos)), prevString);
      pitches = [{ vexKey, midi, string: fit.string, finger: fit.finger }];
      position = fit.position;
    }
  } else if (leadingToneResolution) {
    const midi = vexKeyToMidi(leadingToneResolution);
    const fit = findBestStringAndFinger(midi, Math.max(1, Math.min(maxPos, prevPos)), prevString);
    pitches = [{ vexKey: leadingToneResolution, midi, string: fit.string, finger: fit.finger }];
    position = fit.position;
  } else {
    const tonic = KEY_TONIC_VEX[meta.keySignature] ?? { letter: 'g', pc: 7 };
    const refMidi = prevMidi ?? 69;
    let bestOctave = 4;
    let bestDist = Infinity;
    for (const oct of [3, 4, 5, 6]) {
      const m = (oct + 1) * 12 + tonic.pc;
      if (m < 55 || m > 96) continue;
      const d = Math.abs(m - refMidi);
      if (d < bestDist) {
        bestDist = d;
        bestOctave = oct;
      }
    }
    const vexKey = `${tonic.letter}/${bestOctave}`;
    const midi = vexKeyToMidi(vexKey);
    const fit = findBestStringAndFinger(midi, Math.max(1, Math.min(maxPos, prevPos)), prevString);
    pitches = [{ vexKey, midi, string: fit.string, finger: fit.finger }];
    position = fit.position;
  }

  const events: VoiceEvent[] = [
    {
      index: 0,
      pitches,
      duration: arrivalSpec.duration,
      position,
      ...(arrivalSpec.dotted ? { dotted: true } : {}),
    },
    ...splitTicksIntoRests(totalTicks - arrivalTicks, 1),
  ];

  return { index: measureIndex, events };
}

const VALID_DYNAMIC_MARKS: ReadonlySet<string> = new Set([
  'pp',
  'p',
  'mp',
  'mf',
  'f',
  'ff',
  'sfz',
]);

interface WorkExpressionData {
  slurs?: readonly BookSlurTuple[];
  dynamics?: readonly BookDynamicTuple[];
  hairpins?: readonly BookHairpinTuple[];
}

function compileReferenceEtude(
  meta: ReferenceExcerptMeta,
  barStrings: readonly string[],
  slicePlan: ClassicSlicePlan,
  bowingVariant?: string,
  nextDownbeatPitchPart?: string,
  expressions?: WorkExpressionData,
): Etude {
  if (!barStrings || barStrings.length === 0) {
    throw new Error(`Reference excerpt "${meta.id}" has no verbatim bar data.`);
  }

  const maxPos = meta.difficulty >= 8 ? 8 : meta.difficulty >= 6 ? 6 : 3;
  const isBariolage =
    Boolean(meta.bariolage) ||
    meta.id === 'bach_1006_bariolage_ae' ||
    meta.id === 'bach_1006_opening';
  const fermataSet = new Set(
    (meta.fermataAt ?? [])
      .filter((f) => f.measure >= slicePlan.startBar && f.measure < slicePlan.endBar)
      .map((f) => `${f.measure - slicePlan.startBar}:${f.event}`),
  );

  let prevString: ViolinString | undefined;
  let prevPos = 1;
  let prevMidi: number | null = null;
  let lastE5WasOpen = false;

  const measures: Measure[] = barStrings.map((barStr, mIdx) => {
    const tokens = barStr.trim().split(/\s+/);
    const events: VoiceEvent[] = tokens.map((tok, eIdx) => {
      const [coreTok, fingerSpec] = tok.split('@');
      const explicitFingers = fingerSpec
        ? fingerSpec.split('+').map((f) => Number(f) as FingerNumber)
        : undefined;
      const [pitchPart, tickStr] = coreTok.split(':');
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
        const ds = assignDoubleStopPitches(rawKeys, prevPos, explicitFingers);
        pitches = ds.pitches;
        position = ds.position;
        prevPos = position;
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
          pitches = [{ vexKey, midi, string: str, finger, explicitFingering: true }];
          prevString = str;
          position = 1;
        } else {
          const explicitF = explicitFingers?.[0];
          if (explicitF !== undefined) {
            const inferred = inferStringAndPositionForExplicitFinger(
              midi,
              explicitF,
              prevPos,
              prevString,
            );
            pitches = [
              {
                vexKey,
                midi,
                string: inferred.string,
                finger: explicitF,
                explicitFingering: true,
              },
            ];
            prevString = inferred.string;
            position = inferred.position;
            if (midi === 76) lastE5WasOpen = inferred.string === 'E' && explicitF === 0;
          } else {
            // Returning from high E-string positions down to low G/D strings naturally resets to 1st position
            const resetToFirst =
              midi <= 61 || (midi <= 66 && prevPos > 2 && prevString === 'E');
            const targetPos = resetToFirst ? 1 : Math.max(1, Math.min(maxPos, prevPos));
            const fit = findBestStringAndFinger(midi, targetPos, resetToFirst ? undefined : prevString);
            const resolvedPos =
              fit.finger === 0 && midi <= 69 && prevPos > 3 ? 1 : fit.position;
            pitches = [
              {
                vexKey,
                midi,
                string: fit.string,
                finger: fit.finger,
              },
            ];
            prevString = fit.string;
            position = resolvedPos;
            if (midi === 76) lastE5WasOpen = fit.string === 'E' && fit.finger === 0;
          }
        }
        prevPos = position;
        prevMidi = midi;
      }

      const ev: VoiceEvent = {
        index: eIdx,
        pitches,
        duration: durSpec.duration,
        position,
        ...(durSpec.dotted ? { dotted: true } : {}),
      };

      if (fermataSet.has(`${mIdx}:${eIdx}`)) {
        ev.articulation = 'fermata' as ArticulationType;
      }

      return ev;
    });

    return { index: mIdx, events };
  });

  // Avoid abrupt mid-stream endings on sliced Classics: if the final event is a running 8th/16th note,
  // end on a clean harmonic downbeat arrival bar (quarter/dotted-quarter on beat 1 + rests).
  const sliceBarCount = barStrings.length;
  let lastBarReplaced = false;
  let lastBarAppended = false;
  const lastMeasure = measures[measures.length - 1];
  const lastEvent = lastMeasure?.events[lastMeasure.events.length - 1];
  const endsAbruptly =
    Boolean(lastEvent) &&
    !lastEvent.isRest &&
    (lastEvent.duration === '16' || lastEvent.duration === '8');
  if (endsAbruptly) {
    const bps = Math.max(2, slicePlan.barsPerSystem);
    const canAppendCleanly =
      measures.length > 4 && measures.length % bps === bps - 1;
    if (canAppendCleanly) {
      lastBarAppended = true;
      measures.push(
        buildNaturalEndingMeasure(
          meta,
          measures.length,
          lastEvent,
          prevString,
          prevPos,
          maxPos,
          nextDownbeatPitchPart,
        ),
      );
    } else {
      lastBarReplaced = true;
      const prevBar = measures[measures.length - 2];
      const prevBarLastEvent = prevBar
        ? [...prevBar.events].reverse().find((e) => !e.isRest)
        : undefined;
      const lastBarFirstNonRest = barStrings[barStrings.length - 1]
        .trim()
        .split(/\s+/)
        .find((t) => !t.startsWith('R:'));
      const finalDownbeatPitch = lastBarFirstNonRest
        ? lastBarFirstNonRest.split('@')[0].split(':')[0]
        : nextDownbeatPitchPart;
      measures[measures.length - 1] = buildNaturalEndingMeasure(
        meta,
        measures.length - 1,
        prevBarLastEvent,
        prevString,
        prevPos,
        maxPos,
        finalDownbeatPitch,
      );
    }
  }

  // Offset & clip authentic work-level dynamics onto the active slice [startBar, endBar)
  let appliedAuthenticDynamic = false;
  if (expressions?.dynamics && expressions.dynamics.length > 0) {
    for (const [m, e, dyn] of expressions.dynamics) {
      if (m < slicePlan.startBar || m >= slicePlan.endBar) continue;
      if (!VALID_DYNAMIC_MARKS.has(dyn)) continue;
      const localM = m - slicePlan.startBar;
      if (lastBarReplaced && localM === sliceBarCount - 1) continue;
      const targetEv = measures[localM]?.events[e];
      if (!targetEv || targetEv.isRest) continue;
      targetEv.dynamic = dyn as DynamicMark;
      appliedAuthenticDynamic = true;
    }
  }
  if (!appliedAuthenticDynamic) {
    const firstEv = measures[0]?.events[0];
    if (firstEv && !firstEv.isRest) {
      firstEv.dynamic = meta.id.startsWith('paganini') ? 'mf' : 'f';
    }
  }

  const effectiveVariant =
    bowingVariant && meta.supportsBowingVariants ? bowingVariant : 'detache';

  // Use authentic printed work.slurs when bowingVariant is omitted or 'detache' (Original);
  // let non-default bowing variants (slur_2_2, slur_3_1, martele, etc.) override slurs.
  let slurs: SlurSpan[];
  if (
    effectiveVariant === 'detache' &&
    expressions?.slurs &&
    expressions.slurs.length > 0
  ) {
    slurs = [];
    for (const [sm, se, em, ee] of expressions.slurs) {
      if (
        sm < slicePlan.startBar ||
        em >= slicePlan.endBar ||
        sm > em ||
        (sm === em && se >= ee)
      ) {
        continue;
      }
      const lsm = sm - slicePlan.startBar;
      const lem = em - slicePlan.startBar;
      if (lastBarReplaced && (lsm === sliceBarCount - 1 || lem === sliceBarCount - 1)) continue;
      const startEv = measures[lsm]?.events[se];
      const endEv = measures[lem]?.events[ee];
      if (!startEv || startEv.isRest || !endEv || endEv.isRest) continue;
      slurs.push({
        startMeasure: lsm,
        startEvent: se,
        endMeasure: lem,
        endEvent: ee,
      });
    }
  } else {
    slurs = buildBowingSlursAndArticulations(measures, bowingVariant, meta);
  }

  // Offset & clip authentic work-level hairpins onto the active slice [startBar, endBar)
  const hairpins: HairpinSpan[] = [];
  if (expressions?.hairpins && expressions.hairpins.length > 0) {
    for (const [type, sm, se, em, ee] of expressions.hairpins) {
      if (type !== 'cresc' && type !== 'decresc') continue;
      if (
        sm < slicePlan.startBar ||
        em >= slicePlan.endBar ||
        sm > em ||
        (sm === em && se >= ee)
      ) {
        continue;
      }
      const lsm = sm - slicePlan.startBar;
      const lem = em - slicePlan.startBar;
      if (lastBarReplaced && (lsm === sliceBarCount - 1 || lem === sliceBarCount - 1)) continue;
      const startEv = measures[lsm]?.events[se];
      const endEv = measures[lem]?.events[ee];
      if (!startEv || startEv.isRest || !endEv || endEv.isRest) continue;
      hairpins.push({
        type,
        startMeasure: lsm,
        startEvent: se,
        endMeasure: lem,
        endEvent: ee,
      });
    }
  }

  const variantObj =
    bowingVariant && meta.supportsBowingVariants
      ? REFERENCE_BOWING_VARIANTS.find((v) => v.id === bowingVariant)
      : undefined;

  const variantSuffix =
    variantObj && variantObj.id !== 'detache' ? ` · ${variantObj.shortLabel}` : '';

  const etudeId =
    slicePlan.startBar > 0 ? `ref_${meta.id}@${slicePlan.startBar}` : `ref_${meta.id}`;
  const barRangeText = lastBarAppended
    ? `${slicePlan.barRangeLabel} + end`
    : slicePlan.barRangeLabel;

  const rawEtude: Etude = {
    id: etudeId,
    title: `${meta.workTitle}`,
    subtitle: `${meta.composer} · ${barRangeText}${variantSuffix}`,
    style:
      meta.composer.includes('Bach') || meta.composer.includes('Paganini')
        ? 'custom'
        : meta.composer.includes('Polo')
          ? 'polo'
          : 'kreutzer',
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
    hairpins,
    physicalLoad: meta.physicalLoad,
    lhStrain: meta.lhStrain,
    rhStrain: meta.rhStrain,
    coachingNote: `${meta.coachingCue} (${meta.sourceAttribution})`,
    practiceFocus: [
      `Strings: ${meta.targetStrings.join(', ')}`,
      barRangeText,
      meta.publicDomainNote,
    ],
    source: 'reference',
    createdAt: new Date().toISOString(),
  };

  const { etude } = validateAndRepairEtude(rawEtude);
  return etude;
}

/**
 * Loads the catalog & required book on demand and compiles a viewport-adaptive slice
 * of a verified verbatim public-domain reference work into a validated `Etude` IR object.
 */
export async function loadReferenceEtude(
  id: string,
  bowingVariant?: string,
  options?: ClassicSliceOptions,
): Promise<Etude> {
  const catalog = await initReferenceLibrary();
  if (catalog.excerpts.length === 0) {
    throw new Error('Reference repertoire catalog is empty.');
  }
  const { meta, parsedStartBar, legacySection } = resolveCatalogWork(catalog, id);
  const book = await loadReferenceBook(meta.bookId);
  const bookExcerpt = book.excerpts.find((e) => e.id === meta.id);
  if (!bookExcerpt || !Array.isArray(bookExcerpt.bars) || bookExcerpt.bars.length === 0) {
    throw new Error(
      `Reference excerpt "${meta.id}" is missing verbatim bar data in book "${meta.bookId}".`,
    );
  }

  const effectiveStartBar =
    options?.startBar !== undefined
      ? options.startBar
      : parsedStartBar !== undefined
        ? parsedStartBar
        : legacySection !== undefined
          ? legacySection.startBar
          : undefined;

  let slicePlan = computeClassicSlicePlan(meta, {
    ...options,
    ...(effectiveStartBar !== undefined ? { startBar: effectiveStartBar } : {}),
  });

  let slicedBars = bookExcerpt.bars.slice(slicePlan.startBar, slicePlan.endBar);
  const sliceMaxEvents = slicedBars.reduce(
    (max, bar) => Math.max(max, bar.trim().split(/\s+/).length),
    0,
  );
  if (sliceMaxEvents >= 12 && slicePlan.barsPerSystem >= 4) {
    slicePlan = computeClassicSlicePlan(meta, {
      ...options,
      startBar: slicePlan.startBar,
      maxEventsPerBar: sliceMaxEvents,
    });
    slicedBars = bookExcerpt.bars.slice(slicePlan.startBar, slicePlan.endBar);
  }
  let nextDownbeatPitchPart: string | undefined;
  if (slicePlan.endBar < bookExcerpt.bars.length) {
    const nextBarStr = bookExcerpt.bars[slicePlan.endBar];
    const firstTok = nextBarStr
      .trim()
      .split(/\s+/)
      .find((t) => !t.startsWith('R:'));
    if (firstTok) {
      nextDownbeatPitchPart = firstTok.split('@')[0].split(':')[0];
    }
  }

  return compileReferenceEtude(
    meta,
    slicedBars,
    slicePlan,
    bowingVariant,
    nextDownbeatPitchPart,
    {
      slurs: bookExcerpt.slurs,
      dynamics: bookExcerpt.dynamics,
      hairpins: bookExcerpt.hairpins,
    },
  );
}

/**
 * Cycles cleanly through the verbatim Public-Domain Reference Library without repeating
 * recently played works, optionally filtered by `SkillId` and `allowedComposers`.
 */
export async function selectNextReferenceEtudeAsync(
  recentIds: string[],
  skillFilter?: SkillId,
  bowingVariant?: string,
  allowedComposers?: readonly string[],
  options?: ClassicSliceOptions,
): Promise<Etude> {
  const catalog = await initReferenceLibrary();
  const allExcerpts = catalog.excerpts;

  const composerSet =
    allowedComposers && allowedComposers.length > 0 ? new Set(allowedComposers) : null;
  const composerPool = composerSet
    ? allExcerpts.filter((e) => composerSet.has(e.composer))
    : allExcerpts;
  const basePool = composerPool.length > 0 ? composerPool : allExcerpts;

  const skillPool = skillFilter ? basePool.filter((e) => e.skill === skillFilter) : basePool;
  const activePool = skillPool.length > 0 ? skillPool : basePool;

  const normalizedRecent = recentIds.map(normalizeRefId);
  const recentSet = new Set(normalizedRecent);

  // First pick an unseen work in catalog order
  const unseen = activePool.find((e) => !recentSet.has(e.id));
  if (unseen) {
    return loadReferenceEtude(unseen.id, bowingVariant, options);
  }

  // All works in the pool have been played: pick the least-recently-played one
  let chosen = activePool[0];
  let oldestRank = Infinity;
  for (const item of activePool) {
    const lastIdx = normalizedRecent.lastIndexOf(item.id);
    if (lastIdx < oldestRank) {
      oldestRank = lastIdx;
      chosen = item;
    }
  }

  return loadReferenceEtude(chosen.id, bowingVariant, options);
}

/**
 * Randomly selects a work within `allowedComposers` and optional `allowedIds` (e.g., bookmarked
 * Classics favorites), avoiding `excludeId` and recently played IDs when alternatives exist,
 * and randomizing the starting musical cut-point on multi-page works by default.
 */
export async function selectRandomReferenceEtudeAsync(
  recentIds: string[],
  allowedComposers?: readonly string[],
  bowingVariant?: string,
  excludeId?: string,
  allowedIds?: readonly string[],
  options?: ClassicSliceOptions,
): Promise<Etude> {
  const catalog = await initReferenceLibrary();
  const hasExplicitIds = Boolean(allowedIds && allowedIds.length > 0);
  const { candidates: basePool } = resolveClassicCandidates({
    selectedComposers: allowedComposers,
    favoritesOnly: hasExplicitIds,
    favoriteIds: allowedIds,
    allExcerpts: catalog.excerpts,
    allComposers: catalog.composers,
  });

  const cleanExclude = excludeId ? normalizeReferenceId(excludeId) : null;
  const recentSet = new Set(recentIds.map(normalizeReferenceId));

  const nonRecent = basePool.filter((e) => e.id !== cleanExclude && !recentSet.has(e.id));
  const nonCurrent = basePool.filter((e) => e.id !== cleanExclude);
  const pool =
    nonRecent.length > 0 ? nonRecent : nonCurrent.length > 0 ? nonCurrent : basePool;

  const picked = pool[Math.floor(Math.random() * pool.length)] ?? basePool[0];
  return loadReferenceEtude(picked.id, bowingVariant, {
    randomizeStart: true,
    ...options,
  });
}

/* ============================================================================
 * Few-Shot Musical DNA Exemplars for Studio AI Composer (Zero Composer-Name Leak)
 * ========================================================================== */

export interface ClassicExemplarSnippet {
  skill: SkillId;
  keySignature: string;
  timeSignature: TimeSignature;
  difficulty: number;
  tempoMarking: string;
  bars: string[];
}

function formatExemplarBarWithInlineExpressions(
  rawBar: string,
  localBarIdx: number,
  sliceStartBar: number,
  slurs?: readonly BookSlurTuple[],
  dynamics?: readonly BookDynamicTuple[],
): string {
  const tokens = rawBar.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return rawBar;
  const globalBar = sliceStartBar + localBarIdx;

  const dynAtEvent = new Map<number, DynamicMark>();
  if (dynamics) {
    for (const [m, e, dyn] of dynamics) {
      if (m === globalBar && e >= 0 && e < tokens.length) {
        dynAtEvent.set(e, dyn);
      }
    }
  }

  const slurStarts = new Set<number>();
  const slurEnds = new Set<number>();
  if (slurs) {
    for (const [sm, se, em, ee] of slurs) {
      if (sm === globalBar && em === globalBar && se >= 0 && ee < tokens.length && ee > se) {
        slurStarts.add(se);
        slurEnds.add(ee);
      }
    }
  }

  const parts: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const dyn = dynAtEvent.get(i);
    if (dyn) parts.push(`!${dyn}`);
    let tok = tokens[i];
    if (slurStarts.has(i)) tok = `(${tok}`;
    if (slurEnds.has(i)) tok = `${tok})`;
    parts.push(tok);
  }
  return parts.join(' ');
}

/**
 * Retrieves 1–2 concise 4-bar texture exemplars from the loaded public-domain repertoire
 * matching the target `skillId`, `style`, and difficulty band—rendered in the compact Bar DSL
 * with composer/work names intentionally omitted so Studio compositions borrow authentic violin
 * idiom without leaking composer names or copying melodies.
 */
export async function getClassicExemplarsForPlan(
  plan: {
    skillId: SkillId;
    style?: string;
    targetLevel: number;
    seed?: number;
  },
  options?: { maxExemplars?: number; barsPerExemplar?: number },
): Promise<ClassicExemplarSnippet[]> {
  try {
    // In browser environments, avoid triggering extra network fetches before catalog boot
    if (!catalogCache && !isNodeRuntime()) {
      return [];
    }
    const catalog = await initReferenceLibrary();
    const maxExemplars = Math.max(1, Math.min(2, options?.maxExemplars ?? 1));
    const barsPerExemplar = Math.max(2, Math.min(6, options?.barsPerExemplar ?? 4));

    const preferredBooks =
      plan.skillId === 'double_stops' ||
      plan.skillId === 'crossed_double_stops' ||
      plan.style === 'polo'
        ? new Set(['polo', 'kreutzer'])
        : new Set(['kreutzer', 'dont', 'mazas', 'sitt']);

    const skillMatches = catalog.excerpts.filter((e) => {
      if (plan.skillId === 'crossed_double_stops') {
        return e.skill === 'crossed_double_stops' || e.skill === 'double_stops';
      }
      return e.skill === plan.skillId;
    });
    if (skillMatches.length === 0) return [];

    const scored = skillMatches
      .map((meta) => {
        const diffDist = Math.abs(meta.difficulty - plan.targetLevel);
        const bookBonus = preferredBooks.has(meta.bookId) ? 0 : 1.8;
        const exactSkillBonus = meta.skill === plan.skillId ? 0 : 1.0;
        const exprBonus = meta.bookId === 'polo' || meta.bookId === 'kreutzer' || meta.bookId === 'dont' ? -0.4 : 0;
        return { meta, score: diffDist + bookBonus + exactSkillBonus + exprBonus };
      })
      .sort((a, b) => a.score - b.score);

    const topPool = scored.slice(0, Math.min(10, scored.length));
    const seed = Math.abs(Math.floor(plan.seed ?? 17));
    const chosenMetas: ReferenceExcerptMeta[] = [];
    for (let k = 0; k < maxExemplars && topPool.length > 0; k += 1) {
      const idx = (seed + k * 3) % topPool.length;
      const picked = topPool.splice(idx, 1)[0];
      if (picked) chosenMetas.push(picked.meta);
    }

    const snippets: ClassicExemplarSnippet[] = [];
    for (const meta of chosenMetas) {
      const book = await loadReferenceBook(meta.bookId);
      const work = book.excerpts.find((e) => e.id === meta.id);
      if (!work || !Array.isArray(work.bars) || work.bars.length < barsPerExemplar) continue;

      const eligibleCuts = (work.cutPoints ?? [0]).filter(
        (cp) => cp >= 0 && cp + barsPerExemplar <= work.bars.length,
      );
      const cutPool = eligibleCuts.length > 0 ? eligibleCuts : [0];
      const startBar = cutPool[seed % cutPool.length];
      const rawSlice = work.bars.slice(startBar, startBar + barsPerExemplar);

      const formattedBars = rawSlice.map((bar, idx) =>
        formatExemplarBarWithInlineExpressions(
          bar,
          idx,
          startBar,
          work.slurs,
          work.dynamics,
        ),
      );

      snippets.push({
        skill: meta.skill,
        keySignature: meta.keySignature,
        timeSignature: meta.timeSignature,
        difficulty: meta.difficulty,
        tempoMarking: meta.tempoMarking,
        bars: formattedBars,
      });
    }

    return snippets;
  } catch {
    return [];
  }
}

