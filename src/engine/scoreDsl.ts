/**
 * Compact Violin Bar DSL Parser + Pedagogy-First Anchor-Pinned Fingering Compiler.
 *
 * Designed specifically for AI etude composition (5x-8x fewer tokens than nested JSON,
 * zero slur index drift, full support for explicit pedagogical fingerings/strings/shifts/
 * crossings/ties) while honoring the core violinistic principle:
 *
 *   Explicit composer fingerings, strings, positions, shifts, and crossings are treated
 *   as HARD PEDAGOGICAL ANCHORS (never overwritten when physically playable).
 *   Only unspecified routine notes are filled in by a lightweight anchor-pinned Viterbi DP
 *   solver that respects surrounding anchors, active position, tie continuity, and exercise
 *   ergonomics.
 *
 * Compact Bar DSL Grammar (extends public/repertoire/books/*.json bar format):
 *   Optional harmony prefix:
 *     "V6/5 | ..."
 *   Inline phrasing & directives (apply to the immediately following pitched note):
 *     ( ... )                Inline slur (supports cross-bar slurs cleanly!)
 *     [cresc] ... [/cresc]   Inline crescendo hairpin (cross-bar supported)
 *     [dim] ... [/dim]       Inline decrescendo hairpin (cross-bar supported)
 *     [I]..[X] | [1/2]       Position change (also [pos:3])
 *     {sul G}..{sul E}       String directive (also {IV}..{I}; other {text} -> expressionText)
 *     !pp !p !mp !mf !f !ff !sfz  Dynamic mark
 *     dn | up                Bow direction (or prefix dn: / up:)
 *     /                      Beam break before next note
 *   Rests:
 *     R:<ticks>              e.g. R:4 (quarter), R:8 (half), R:2 (eighth), R:6 (dotted q)
 *   Notes & Double/Triple Stops:
 *     <pitch>[~][+<pitch>[~]]:<ticks>[@<fingerSpec>][<articulation>]
 *     - ticks (16th-note units): 1=16th, 2=8th, 3=dotted 8th, 4=q, 6=dotted q, 8=h, 12=dotted h, 16=w
 *     - ~ suffix on a pitch marks `tieToNext: true` (e.g. Polo oblique held anchor `d/4~+b/4:4`)
 *     - @<fingerSpec>:
 *         Single: @3, @A4, @E0, @1-3 (guide/shift from 1->3), @+4 or @4h (high 4), @-1 or @1l (low 1)
 *         Double: @3+1, @D4+A1, @3+1x (crossed-finger Polo stop), @1+4h
 *     - Articulation suffix: . (staccato), ' (spiccato), ^ (martele), > (accent),
 *                            - (tenuto), ; (fermata), o (harmonic)
 */

import type {
  ArticulationType,
  BaseDuration,
  BowDirection,
  CrossingType,
  DynamicMark,
  EtudeStyle,
  FingerNumber,
  HairpinSpan,
  Measure,
  PhysicalState,
  PitchSpec,
  ShiftType,
  SkillId,
  SlurSpan,
  TimeSignature,
  ViolinString,
  VoiceEvent,
} from '../types/etude';
import {
  INDEX_TO_STRING,
  MAX_OFFSET_BY_STRING,
  MIN_VIOLIN_MIDI,
  OPEN_MIDI_BY_STRING,
  STRING_TO_INDEX,
  findBestStringAndFinger,
  getLevelRange,
  getMaxPairSpanMm,
  getPositionBounds,
  midiToVexKey,
  spanMm,
  vexKeyToMidi,
} from './violinTheory';

/* ============================================================================
 * 1. Public Compiler Types
 * ========================================================================== */

export interface CompileBarsOptions {
  keySignature: string;
  timeSignature: TimeSignature;
  level: number;
  tempoBpm: number;
  maxPosition?: number;
  spanScale?: number;
  skillId?: SkillId;
  archetypeId?: string;
  style?: EtudeStyle;
  physicalState?: PhysicalState;
  /** Optional bar-indexed Roman numeral harmonies (used when bar string omits `H | ` prefix). */
  harmonies?: readonly string[];
  /** Optional explicit extra slurs (e.g. from top-level JSON `slurs`). */
  extraSlurs?: readonly SlurSpan[];
  /** Optional explicit extra hairpins (e.g. from top-level JSON `hairpins`). */
  extraHairpins?: readonly HairpinSpan[];
}

export interface CompiledBarsResult {
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  parseWarnings: string[];
}

/* ============================================================================
 * 2. Tokenizer & DSL Primitives
 * ========================================================================== */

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

const NON_NUMERIC_DURATION_FALLBACK: Readonly<
  Record<string, { duration: BaseDuration; dotted?: boolean }>
> = {
  w: { duration: 'w' },
  'h.': { duration: 'h', dotted: true },
  h: { duration: 'h' },
  'q.': { duration: 'q', dotted: true },
  q: { duration: 'q' },
  '8.': { duration: '8', dotted: true },
};

const VALID_DYNAMICS: ReadonlySet<string> = new Set<DynamicMark>([
  'pp',
  'p',
  'mp',
  'mf',
  'f',
  'ff',
  'sfz',
]);

const ARTICULATION_CHAR_MAP: Readonly<Record<string, ArticulationType>> = {
  '.': 'staccato',
  "'": 'spiccato',
  '^': 'martele',
  '>': 'accent',
  '-': 'tenuto',
  ';': 'fermata',
  o: 'harmonic',
};

const ROMAN_TO_POSITION: Readonly<Record<string, number>> = {
  '1/2': 0.5,
  '0.5': 0.5,
  half: 0.5,
  '½': 0.5,
  i: 1,
  '1': 1,
  ii: 2,
  '2': 2,
  iii: 3,
  '3': 3,
  iv: 4,
  '4': 4,
  v: 5,
  '5': 5,
  vi: 6,
  '6': 6,
  vii: 7,
  '7': 7,
  viii: 8,
  '8': 8,
  ix: 9,
  '9': 9,
  x: 10,
  '10': 10,
};

const STRING_DIRECTIVE_TO_STRING: Readonly<Record<string, { label: string; string: ViolinString }>> = {
  'sul g': { label: 'sul G', string: 'G' },
  'sul_g': { label: 'sul G', string: 'G' },
  iv: { label: 'IV', string: 'G' },
  'sul d': { label: 'sul D', string: 'D' },
  'sul_d': { label: 'sul D', string: 'D' },
  iii: { label: 'III', string: 'D' },
  'sul a': { label: 'sul A', string: 'A' },
  'sul_a': { label: 'sul A', string: 'A' },
  ii: { label: 'II', string: 'A' },
  'sul e': { label: 'sul E', string: 'E' },
  'sul_e': { label: 'sul E', string: 'E' },
  i: { label: 'I', string: 'E' },
};

const ADJACENT_STRING_PAIRS: ReadonlyArray<readonly [ViolinString, ViolinString]> = [
  ['G', 'D'],
  ['D', 'A'],
  ['A', 'E'],
];

/**
 * Splits a bar body into tokens while preserving bracketed `[...]` and braced `{...}`
 * directives containing spaces (e.g. `{sul G}`, `[III pos.]`) and peeling attached
 * leading `(` / trailing `)` slur markers into standalone tokens.
 */
function tokenizeBarBody(body: string): string[] {
  const rawTokens: string[] = [];
  let cur = '';
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '[') {
      if (cur && bracketDepth === 0 && braceDepth === 0) {
        rawTokens.push(cur);
        cur = '';
      }
      bracketDepth += 1;
      cur += ch;
    } else if (ch === ']') {
      cur += ch;
      if (bracketDepth > 0) bracketDepth -= 1;
      if (bracketDepth === 0 && braceDepth === 0) {
        rawTokens.push(cur);
        cur = '';
      }
    } else if (ch === '{') {
      if (cur && bracketDepth === 0 && braceDepth === 0) {
        rawTokens.push(cur);
        cur = '';
      }
      braceDepth += 1;
      cur += ch;
    } else if (ch === '}') {
      cur += ch;
      if (braceDepth > 0) braceDepth -= 1;
      if (bracketDepth === 0 && braceDepth === 0) {
        rawTokens.push(cur);
        cur = '';
      }
    } else if (/\s/.test(ch) && bracketDepth === 0 && braceDepth === 0) {
      if (cur) {
        rawTokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) rawTokens.push(cur);

  // Peel leading '(' and trailing ')' off note tokens so both `(d/4:2 e/4:2)` and `( d/4:2 e/4:2 )` work
  const out: string[] = [];
  for (const tok of rawTokens) {
    if (tok.startsWith('[') || tok.startsWith('{')) {
      out.push(tok);
      continue;
    }
    let work = tok;
    const trailingParens: string[] = [];
    while (work.startsWith('(') && work.length > 1) {
      out.push('(');
      work = work.slice(1);
    }
    while (work.endsWith(')') && work.length > 1) {
      trailingParens.push(')');
      work = work.slice(0, -1);
    }
    if (work) out.push(work);
    for (const p of trailingParens) out.push(p);
  }
  return out;
}

interface ParsedExplicitPitchHint {
  string?: ViolinString;
  finger?: FingerNumber;
  shiftFromFinger?: FingerNumber;
  extension?: 'high' | 'low';
  crossed?: boolean;
}

function parseSingleFingerPart(partRaw: string): ParsedExplicitPitchHint {
  let s = partRaw.trim();
  const hint: ParsedExplicitPitchHint = {};
  if (!s) return hint;

  if (s.endsWith('x') || s.endsWith('X')) {
    hint.crossed = true;
    s = s.slice(0, -1);
  }

  // Optional leading string letter G/D/A/E
  if (s.length > 0 && /^[GDAE]/i.test(s[0])) {
    hint.string = s[0].toUpperCase() as ViolinString;
    s = s.slice(1);
  }

  if (!s) return hint;

  // Guide/shift finger pair like "1-3" or "2-4" (also en-dash)
  const shiftMatch = /^([0-4])[-–]([0-4])([hl])?$/i.exec(s);
  if (shiftMatch) {
    hint.shiftFromFinger = Number(shiftMatch[1]) as FingerNumber;
    hint.finger = Number(shiftMatch[2]) as FingerNumber;
    if (shiftMatch[3]?.toLowerCase() === 'h') hint.extension = 'high';
    if (shiftMatch[3]?.toLowerCase() === 'l') hint.extension = 'low';
    return hint;
  }

  // High/low extension prefix/suffix: "+4", "4h", "-1", "1l"
  if (s.startsWith('+')) {
    hint.extension = 'high';
    s = s.slice(1);
  } else if (s.startsWith('-') || s.startsWith('−')) {
    hint.extension = 'low';
    s = s.slice(1);
  }

  if (s.endsWith('h') || s.endsWith('H')) {
    hint.extension = 'high';
    s = s.slice(0, -1);
  } else if (s.endsWith('l') || s.endsWith('L')) {
    hint.extension = 'low';
    s = s.slice(0, -1);
  }

  if (/^[0-4]$/.test(s)) {
    hint.finger = Number(s) as FingerNumber;
  }
  return hint;
}

function parseFingerSpecBlock(
  specRaw: string,
  pitchCount: number,
): { hints: ParsedExplicitPitchHint[]; crossedEvent: boolean } {
  let clean = specRaw.trim();
  let crossedEvent = false;
  if (clean.endsWith('x') || clean.endsWith('X')) {
    crossedEvent = true;
    clean = clean.slice(0, -1);
  }
  if (!clean) {
    return { hints: [], crossedEvent };
  }

  if (pitchCount <= 1) {
    const parsed = parseSingleFingerPart(clean);
    if (crossedEvent) parsed.crossed = true;
    return { hints: [parsed], crossedEvent: crossedEvent || Boolean(parsed.crossed) };
  }

  // Multi-pitch chord: split on '+' (or '/' fallback)
  const parts = clean.includes('+') ? clean.split('+') : clean.split('/');
  const hints = parts.map((p) => {
    const h = parseSingleFingerPart(p);
    if (crossedEvent) h.crossed = true;
    return h;
  });
  return {
    hints,
    crossedEvent: crossedEvent || hints.some((h) => Boolean(h.crossed)),
  };
}

interface ParsedPitchDraft {
  vexKey: string;
  midi: number;
  tieToNext?: boolean;
  hint: ParsedExplicitPitchHint;
}

interface ParsedEventDraft {
  measureIndex: number;
  eventIndex: number;
  isRest: boolean;
  pitches: ParsedPitchDraft[];
  duration: BaseDuration;
  dotted?: boolean;
  ticks: number;
  bowing?: BowDirection;
  articulation?: ArticulationType;
  explicitPosition?: number;
  stringDirective?: string;
  activeSulString?: ViolinString;
  dynamic?: DynamicMark;
  breakBeam?: boolean;
  expressionText?: string;
  crossedEvent?: boolean;
}

function parseDurationToken(raw: string): { duration: BaseDuration; dotted?: boolean; ticks: number } | null {
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const ticks = Number(trimmed);
    const spec = TICKS_TO_DURATION[ticks];
    if (spec) return { ...spec, ticks };
    return null;
  }
  const fallback = NON_NUMERIC_DURATION_FALLBACK[trimmed];
  if (fallback) {
    const baseTicks =
      fallback.duration === 'w'
        ? 16
        : fallback.duration === 'h'
          ? 8
          : fallback.duration === 'q'
            ? 4
            : 2;
    const ticks = fallback.dotted ? Math.round(baseTicks * 1.5) : baseTicks;
    return { ...fallback, ticks };
  }
  return null;
}

function extractArticulationSuffix(raw: string): { core: string; articulation?: ArticulationType } {
  let core = raw;
  let articulation: ArticulationType | undefined;
  while (core.length > 1) {
    const last = core[core.length - 1];
    const mapped = ARTICULATION_CHAR_MAP[last];
    if (mapped) {
      if (!articulation) articulation = mapped;
      core = core.slice(0, -1);
    } else {
      break;
    }
  }
  return { core, articulation };
}

function parsePositionBracket(innerRaw: string): number | null {
  const cleaned = innerRaw
    .trim()
    .toLowerCase()
    .replace(/^pos[:\s]*/i, '')
    .replace(/\s*pos\.?$/i, '')
    .trim();
  const mapped = ROMAN_TO_POSITION[cleaned];
  return mapped !== undefined ? mapped : null;
}

/* ============================================================================
 * 3. Pedagogy-First Anchor-Pinned Viterbi Fingering & String Solver
 * ========================================================================== */

interface SolverState {
  position: number;
  pitches: PitchSpec[];
  localCost: number;
}

function isBiomechanicalDoubleStopValid(
  lowMidi: number,
  highMidi: number,
  sLow: ViolinString,
  sHigh: ViolinString,
  fLow: FingerNumber,
  fHigh: FingerNumber,
  level: number,
  spanScale: number,
): boolean {
  if (highMidi < lowMidi) return false;
  const xLow = lowMidi - OPEN_MIDI_BY_STRING[sLow];
  const xHigh = highMidi - OPEN_MIDI_BY_STRING[sHigh];
  if (xLow < 0 || xHigh < 0) return false;
  if (xLow > MAX_OFFSET_BY_STRING[sLow] || xHigh > MAX_OFFSET_BY_STRING[sHigh]) return false;
  if ((xLow === 0) !== (fLow === 0)) return false;
  if ((xHigh === 0) !== (fHigh === 0)) return false;

  const levelRange = getLevelRange(level);
  const interval = highMidi - lowMidi;
  if (!levelRange.allowedDoubleStopIntervals.includes(interval)) return false;

  const bothStopped = fLow > 0 && fHigh > 0;
  if (Math.round(level) <= 2 && bothStopped) return false;

  if (interval === 0 && bothStopped) {
    if (Math.round(level) < 7) return false;
    if (Math.round(level) <= 8 && Math.min(xLow, xHigh) < 5) return false;
  }

  if (bothStopped) {
    const dx = xHigh - xLow;
    const df = fHigh - fLow;
    if (df === 0) {
      if (dx !== 0) return false;
      if (Math.round(level) < 3 || (fLow === 4 && Math.round(level) < 5)) return false;
    } else {
      if ((dx > 0 && df < 0) || (dx < 0 && df > 0)) return false;
      if (dx === 0 && (Math.abs(df) > 1 || Math.round(level) < 8)) return false;

      const absDf = Math.abs(df);
      const absDx = Math.abs(dx);
      if (absDf === 1) {
        if (absDx > 3 || (absDx === 3 && Math.round(level) < 6 && Math.min(xLow, xHigh) < 6)) {
          return false;
        }
      } else if (absDf === 2) {
        if (
          absDx < 2 ||
          absDx > 5 ||
          (absDx === 5 && dx > 0 && Math.round(level) < 9) ||
          (absDx === 5 && dx < 0 && Math.round(level) < 8)
        ) {
          return false;
        }
      } else if (absDf === 3) {
        if (dx > 0 && (dx < 3 || dx > 9)) return false;
        if (dx < 0 && (dx > -3 || dx < -7)) return false;
      }

      const maxMm = getMaxPairSpanMm(level, fLow, fHigh) * spanScale;
      if (spanMm(xLow, xHigh) > maxMm + 1e-6) return false;
    }
  }

  return true;
}

function fingerMatchesOffsetInPosition(
  offset: number,
  finger: FingerNumber,
  position: number,
  explicitExt?: 'high' | 'low',
): { ok: boolean; extension?: 'high' | 'low'; extPenalty: number } {
  if (offset === 0) {
    return finger === 0 ? { ok: true, extPenalty: 0 } : { ok: false, extPenalty: 99 };
  }
  if (finger === 0) return { ok: false, extPenalty: 99 };

  const bounds = getPositionBounds(position);
  const rel = offset - bounds.canonicalF1;

  if (finger === 1) {
    if (rel === 0) return { ok: true, extension: explicitExt, extPenalty: 0 };
    if (rel === -1 && offset >= bounds.minOffset) {
      const ext = explicitExt ?? (position >= 2 ? 'low' : undefined);
      return { ok: true, extension: ext, extPenalty: ext ? 0.9 : 0.1 };
    }
    return { ok: false, extPenalty: 99 };
  }
  if (finger === 2) {
    if (rel === 1 || rel === 2) return { ok: true, extension: explicitExt, extPenalty: 0 };
    return { ok: false, extPenalty: 99 };
  }
  if (finger === 3) {
    if (rel === 3 || rel === 4) return { ok: true, extension: explicitExt, extPenalty: 0 };
    return { ok: false, extPenalty: 99 };
  }
  // finger === 4
  if (rel === 5) return { ok: true, extension: explicitExt, extPenalty: 0 };
  if (rel === 6 && offset <= bounds.maxOffset) {
    return { ok: true, extension: explicitExt ?? 'high', extPenalty: explicitExt === 'high' ? 0 : 1.4 };
  }
  return { ok: false, extPenalty: 99 };
}

function buildSingleNoteStates(
  draft: ParsedEventDraft,
  options: CompileBarsOptions,
  allowedPositions: readonly number[],
  effectiveMaxPos: number,
): SolverState[] {
  const p = draft.pitches[0];
  const hint = p.hint;
  const hasExplicitFinger = hint.finger !== undefined;
  const hasExplicitString = hint.string !== undefined;
  const isRecovery =
    options.physicalState === 'left_hand_recovery' ||
    options.physicalState === 'warming_up' ||
    options.physicalState === 'gentle_cooldown';
  const isBariolage = options.archetypeId === 'bow_bariolage';
  const isCantabile =
    options.style === 'polo' ||
    options.skillId === 'shifting' ||
    options.archetypeId === 'shift_same_finger';

  const levelRange = getLevelRange(options.level);
  const allPositions = Array.from(
    new Set([
      ...allowedPositions,
      ...(draft.explicitPosition !== undefined ? [draft.explicitPosition] : []),
    ]),
  ).sort((a, b) => a - b);

  const enumerate = (strictExplicit: boolean, respectPositionCap: boolean): SolverState[] => {
    const states: SolverState[] = [];
    const candidateStrings: readonly ViolinString[] =
      strictExplicit && hasExplicitString ? [hint.string!] : INDEX_TO_STRING;
    const candidatePositions: readonly number[] =
      strictExplicit && draft.explicitPosition !== undefined
        ? [draft.explicitPosition]
        : respectPositionCap
          ? allowedPositions
          : allPositions;

    for (const s of candidateStrings) {
      const offset = p.midi - OPEN_MIDI_BY_STRING[s];
      const maxPosOffset = getPositionBounds(
        Math.min(levelRange.maxPosByString[s], respectPositionCap ? effectiveMaxPos : 10),
      ).maxOffset;
      const hardMax = Math.min(MAX_OFFSET_BY_STRING[s], respectPositionCap ? maxPosOffset : MAX_OFFSET_BY_STRING[s]);
      if (offset < 0 || offset > hardMax) continue;

      if (offset === 0) {
        if (strictExplicit && hasExplicitFinger && hint.finger !== 0) continue;
        // Open string can sound in any current hand position without forcing a shift
        const openPosList =
          strictExplicit && draft.explicitPosition !== undefined
            ? [draft.explicitPosition]
            : candidatePositions.filter((pos) => pos <= Math.max(3, effectiveMaxPos));
        const usedPosList = openPosList.length > 0 ? openPosList : [1];
        for (const pos of usedPosList) {
          let cost = (pos - 1) * 0.15;
          if (!hasExplicitFinger) {
            if (isRecovery) cost -= 0.7;
            else if (isBariolage) cost -= 0.1;
            else if (isCantabile && pos > 1) cost += 0.7;
          }
          if (draft.activeSulString && draft.activeSulString !== s && !hasExplicitString) {
            cost += 5.0;
          }
          states.push({
            position: pos,
            localCost: cost,
            pitches: [
              {
                vexKey: p.vexKey,
                midi: p.midi,
                string: s,
                finger: 0,
                ...(hasExplicitFinger || hasExplicitString ? { explicitFingering: true } : {}),
                ...(p.tieToNext ? { tieToNext: true } : {}),
              },
            ],
          });
        }
        continue;
      }

      const candidateFingers: readonly FingerNumber[] =
        strictExplicit && hasExplicitFinger ? [hint.finger!] : ([1, 2, 3, 4] as const);

      for (const pos of candidatePositions) {
        for (const f of candidateFingers) {
          if (f === 0) continue;
          const fit = fingerMatchesOffsetInPosition(offset, f, pos, hint.extension);
          if (!fit.ok) continue;

          let cost = fit.extPenalty + (pos - 1) * 0.18;
          if (!hasExplicitFinger) {
            if (isRecovery && f === 4) cost += 1.3;
            if (pos === 1 && f === 4 && offset === 7 && s !== 'E' && !isCantabile) {
              cost += 0.35;
            }
          }
          if (draft.activeSulString && !hasExplicitString) {
            cost += draft.activeSulString === s ? -1.5 : 4.5;
          }
          if (s === 'G' && offset > 12) cost += 0.8;
          if (s === 'D' && offset > 14) cost += 0.6;
          if (p.midi >= 84 && s === 'E') cost -= 0.4;

          states.push({
            position: pos,
            localCost: cost,
            pitches: [
              {
                vexKey: p.vexKey,
                midi: p.midi,
                string: s,
                finger: f,
                ...(fit.extension ? { extension: fit.extension } : {}),
                ...(hint.crossed ? { crossed: true } : {}),
                ...(hint.shiftFromFinger !== undefined ? { shiftFromFinger: hint.shiftFromFinger } : {}),
                ...(hasExplicitFinger || hasExplicitString ? { explicitFingering: true } : {}),
                ...(p.tieToNext ? { tieToNext: true } : {}),
              },
            ],
          });
        }
      }
    }
    return states;
  };

  // Priority 1: Honor explicit pedagogical anchors within level/plan position bounds
  let states = enumerate(true, true);
  // Priority 2: Honor explicit anchors even if position exceeds plan cap (e.g. intentional explicit shift)
  if (states.length === 0 && (hasExplicitFinger || hasExplicitString || draft.explicitPosition !== undefined)) {
    states = enumerate(true, false);
  }
  // Priority 3: Relax impossible explicit anchor but respect level/plan bounds
  if (states.length === 0) {
    states = enumerate(false, true);
  }
  // Priority 4: Ultimate fallback across full fingerboard
  if (states.length === 0) {
    const fb = findBestStringAndFinger(p.midi, draft.explicitPosition ?? 1, hint.string);
    states = [
      {
        position: fb.position,
        localCost: 0,
        pitches: [
          {
            vexKey: p.vexKey,
            midi: p.midi,
            string: fb.string,
            finger: fb.finger,
            ...(fb.extension ? { extension: fb.extension } : {}),
            ...(p.tieToNext ? { tieToNext: true } : {}),
          },
        ],
      },
    ];
  }

  return states;
}

function buildDoubleStopStates(
  draft: ParsedEventDraft,
  options: CompileBarsOptions,
  allowedPositions: readonly number[],
  effectiveMaxPos: number,
): SolverState[] {
  const sorted = [...draft.pitches].sort((a, b) => a.midi - b.midi);
  if (
    sorted.length === 2 &&
    sorted[0].midi === sorted[1].midi &&
    sorted[0].hint.finger === 0 &&
    sorted[1].hint.finger !== undefined &&
    sorted[1].hint.finger > 0
  ) {
    sorted.reverse();
  }
  const [pLow, pHigh] = sorted;
  const levelRange = getLevelRange(options.level);
  const spanScale = options.spanScale ?? 1.0;

  const enumerate = (strictExplicit: boolean, respectPositionCap: boolean): SolverState[] => {
    const states: SolverState[] = [];
    const candidatePositions =
      strictExplicit && draft.explicitPosition !== undefined
        ? [draft.explicitPosition]
        : respectPositionCap
          ? allowedPositions
          : [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    for (const [sLow, sHigh] of ADJACENT_STRING_PAIRS) {
      if (strictExplicit && pLow.hint.string && pLow.hint.string !== sLow) continue;
      if (strictExplicit && pHigh.hint.string && pHigh.hint.string !== sHigh) continue;

      const xLow = pLow.midi - OPEN_MIDI_BY_STRING[sLow];
      const xHigh = pHigh.midi - OPEN_MIDI_BY_STRING[sHigh];
      const capLow = respectPositionCap
        ? Math.min(
            MAX_OFFSET_BY_STRING[sLow],
            getPositionBounds(Math.min(levelRange.maxPosByString[sLow], effectiveMaxPos)).maxOffset,
          )
        : MAX_OFFSET_BY_STRING[sLow];
      const capHigh = respectPositionCap
        ? Math.min(
            MAX_OFFSET_BY_STRING[sHigh],
            getPositionBounds(Math.min(levelRange.maxPosByString[sHigh], effectiveMaxPos)).maxOffset,
          )
        : MAX_OFFSET_BY_STRING[sHigh];
      if (xLow < 0 || xHigh < 0 || xLow > capLow || xHigh > capHigh) continue;

      const lowFingers: readonly FingerNumber[] =
        strictExplicit && pLow.hint.finger !== undefined
          ? [pLow.hint.finger]
          : xLow === 0
            ? ([0] as const)
            : ([1, 2, 3, 4] as const);
      const highFingers: readonly FingerNumber[] =
        strictExplicit && pHigh.hint.finger !== undefined
          ? [pHigh.hint.finger]
          : xHigh === 0
            ? ([0] as const)
            : ([1, 2, 3, 4] as const);

      for (const fLow of lowFingers) {
        for (const fHigh of highFingers) {
          if (
            !isBiomechanicalDoubleStopValid(
              pLow.midi,
              pHigh.midi,
              sLow,
              sHigh,
              fLow,
              fHigh,
              options.level,
              spanScale,
            )
          ) {
            continue;
          }

          // Determine best matching hand position(s) for this finger pair
          let bestPos = candidatePositions[0] ?? 1;
          let bestPosDist = Infinity;
          for (const pos of candidatePositions) {
            const f1 = getPositionBounds(pos).canonicalF1;
            const dLow = xLow === 0 ? 0 : Math.abs(xLow - (f1 + (fLow - 1) * 1.65));
            const dHigh = xHigh === 0 ? 0 : Math.abs(xHigh - (f1 + (fHigh - 1) * 1.65));
            const d = dLow + dHigh;
            if (d < bestPosDist) {
              bestPosDist = d;
              bestPos = pos;
            }
          }

          const spanPenalty = xLow > 0 && xHigh > 0 ? spanMm(xLow, xHigh) * 0.025 : 0;
          const isExplicitLow = pLow.hint.finger !== undefined || pLow.hint.string !== undefined;
          const isExplicitHigh = pHigh.hint.finger !== undefined || pHigh.hint.string !== undefined;
          const isCrossed = Boolean(draft.crossedEvent || pLow.hint.crossed || pHigh.hint.crossed);
          // Slight preference for classic 1-4 octaves when unspecified
          const interval = pHigh.midi - pLow.midi;
          const octavePenalty =
            interval === 12 && xLow > 0 && !isExplicitLow && !isExplicitHigh && (fLow !== 1 || fHigh !== 4)
              ? 3.0
              : 0;

          states.push({
            position: bestPos,
            localCost: (bestPos - 1) * 0.25 + spanPenalty + bestPosDist * 0.15 + octavePenalty,
            pitches: [
              {
                vexKey: pLow.vexKey,
                midi: pLow.midi,
                string: sLow,
                finger: fLow,
                ...(pLow.hint.extension ? { extension: pLow.hint.extension } : {}),
                ...(isCrossed ? { crossed: true } : {}),
                ...(pLow.hint.shiftFromFinger !== undefined
                  ? { shiftFromFinger: pLow.hint.shiftFromFinger }
                  : {}),
                ...(isExplicitLow ? { explicitFingering: true } : {}),
                ...(pLow.tieToNext ? { tieToNext: true } : {}),
              },
              {
                vexKey: pHigh.vexKey,
                midi: pHigh.midi,
                string: sHigh,
                finger: fHigh,
                ...(pHigh.hint.extension ? { extension: pHigh.hint.extension } : {}),
                ...(isCrossed ? { crossed: true } : {}),
                ...(pHigh.hint.shiftFromFinger !== undefined
                  ? { shiftFromFinger: pHigh.hint.shiftFromFinger }
                  : {}),
                ...(isExplicitHigh ? { explicitFingering: true } : {}),
                ...(pHigh.tieToNext ? { tieToNext: true } : {}),
              },
            ],
          });
        }
      }
    }
    return states;
  };

  let states = enumerate(true, true);
  if (states.length === 0) states = enumerate(true, false);
  if (states.length === 0) states = enumerate(false, true);
  if (states.length === 0) {
    // Pass raw pitches through so validateAndRepairEtude can flag/repair cleanly
    const f0 = findBestStringAndFinger(pLow.midi, draft.explicitPosition ?? 1, pLow.hint.string);
    const f1 = findBestStringAndFinger(pHigh.midi, draft.explicitPosition ?? 1, pHigh.hint.string);
    states = [
      {
        position: f0.position,
        localCost: 0,
        pitches: [
          {
            vexKey: pLow.vexKey,
            midi: pLow.midi,
            string: pLow.hint.string ?? f0.string,
            finger: pLow.hint.finger ?? f0.finger,
            ...(pLow.tieToNext ? { tieToNext: true } : {}),
          },
          {
            vexKey: pHigh.vexKey,
            midi: pHigh.midi,
            string: pHigh.hint.string ?? f1.string,
            finger: pHigh.hint.finger ?? f1.finger,
            ...(pHigh.tieToNext ? { tieToNext: true } : {}),
          },
        ],
      },
    ];
  }

  return states;
}

function buildTripleStopStates(draft: ParsedEventDraft): SolverState[] {
  const sorted = [...draft.pitches].sort((a, b) => a.midi - b.midi);
  const triples: readonly [ViolinString, ViolinString, ViolinString][] = [
    ['G', 'D', 'A'],
    ['D', 'A', 'E'],
  ];

  for (const [s0, s1, s2] of triples) {
    const x0 = sorted[0].midi - OPEN_MIDI_BY_STRING[s0];
    const x1 = sorted[1].midi - OPEN_MIDI_BY_STRING[s1];
    const x2 = sorted[2].midi - OPEN_MIDI_BY_STRING[s2];
    if (
      x0 >= 0 &&
      x0 <= MAX_OFFSET_BY_STRING[s0] &&
      x1 >= 0 &&
      x1 <= MAX_OFFSET_BY_STRING[s1] &&
      x2 >= 0 &&
      x2 <= MAX_OFFSET_BY_STRING[s2]
    ) {
      const f0 = sorted[0].hint.finger ?? findBestStringAndFinger(sorted[0].midi, 1, s0).finger;
      const f1 = sorted[1].hint.finger ?? findBestStringAndFinger(sorted[1].midi, 1, s1).finger;
      const f2 = sorted[2].hint.finger ?? findBestStringAndFinger(sorted[2].midi, 1, s2).finger;
      return [
        {
          position: draft.explicitPosition ?? 1,
          localCost: 0,
          pitches: [
            { vexKey: sorted[0].vexKey, midi: sorted[0].midi, string: s0, finger: x0 === 0 ? 0 : f0 },
            { vexKey: sorted[1].vexKey, midi: sorted[1].midi, string: s1, finger: x1 === 0 ? 0 : f1 },
            { vexKey: sorted[2].vexKey, midi: sorted[2].midi, string: s2, finger: x2 === 0 ? 0 : f2 },
          ],
        },
      ];
    }
  }

  // Fallback to individual placement
  const pitches = sorted.map((p) => {
    const fit = findBestStringAndFinger(p.midi, 1, p.hint.string);
    return {
      vexKey: p.vexKey,
      midi: p.midi,
      string: fit.string,
      finger: fit.finger,
    };
  });
  return [{ position: 1, localCost: 0, pitches }];
}

function transitionCost(
  prev: SolverState,
  cur: SolverState,
  prevTicks: number,
  tempoBpm: number,
  isSlurredTogether: boolean,
  level: number,
): number {
  let cost = Math.abs(cur.position - prev.position) * 2.1;

  // String adjacency cost
  if (prev.pitches.length === 1 && cur.pitches.length === 1) {
    const sDist = Math.abs(
      STRING_TO_INDEX[cur.pitches[0].string] - STRING_TO_INDEX[prev.pitches[0].string],
    );
    if (sDist === 1) cost += 0.35;
    else if (sDist >= 2) cost += isSlurredTogether ? 14.0 : 2.6;
  }

  // Tie continuity: tied pitches MUST stay on the exact same string & finger
  for (const pp of prev.pitches) {
    if (!pp.tieToNext) continue;
    const match = cur.pitches.find((cp) => cp.midi === pp.midi);
    if (match) {
      if (match.string === pp.string && match.finger === pp.finger) {
        cost -= 18.0;
      } else {
        cost += 40.0;
      }
    }
  }

  // Consecutive double-stop voice-leading & Polo swap legality
  if (prev.pitches.length === 2 && cur.pitches.length === 2) {
    const prevLowStr = STRING_TO_INDEX[prev.pitches[0].string];
    const curLowStr = STRING_TO_INDEX[cur.pitches[0].string];
    const stringPairShift = Math.abs(curLowStr - prevLowStr);
    if (stringPairShift === 1) cost += 0.8;
    else if (stringPairShift >= 2) cost += isSlurredTogether ? 20.0 : 5.0;

    if (prevLowStr === curLowStr) {
      const pLF = prev.pitches[0].finger;
      const pHF = prev.pitches[1].finger;
      const nLF = cur.pitches[0].finger;
      const nHF = cur.pitches[1].finger;
      const prevDurSec = (prevTicks / 4) * (60 / Math.max(40, tempoBpm));

      // Simultaneous double swap (a,b) -> (b,a)
      if (pLF > 0 && pHF > 0 && pLF !== pHF && pHF === nLF && pLF === nHF) {
        if (Math.round(level) < 8 || prevDurSec < 0.35 || isSlurredTogether) {
          cost += 120.0;
        }
      }

      // Shared-finger string swap distance > 2 semitones or too fast
      const swapUpToLow = pHF > 0 && pHF === nLF && pLF !== nLF;
      const swapLowToUp = pLF > 0 && pLF === nHF && pHF !== nHF;
      if (swapUpToLow || swapLowToUp) {
        const xPrev = swapUpToLow
          ? prev.pitches[1].midi - OPEN_MIDI_BY_STRING[prev.pitches[1].string]
          : prev.pitches[0].midi - OPEN_MIDI_BY_STRING[prev.pitches[0].string];
        const xNext = swapUpToLow
          ? cur.pitches[0].midi - OPEN_MIDI_BY_STRING[cur.pitches[0].string]
          : cur.pitches[1].midi - OPEN_MIDI_BY_STRING[cur.pitches[1].string];
        if (Math.abs(xNext - xPrev) > 2) {
          cost += 90.0;
        }
        const minSwapSec = Math.round(level) <= 5 ? 0.3 : Math.round(level) <= 7 ? 0.2 : 0.13;
        if (prevDurSec < minSwapSec - 1e-6) {
          cost += 75.0;
        }
      }

      // Reward holding an identical anchor pitch/finger on the same string
      if (
        (prev.pitches[0].midi === cur.pitches[0].midi && pLF === nLF) ||
        (prev.pitches[1].midi === cur.pitches[1].midi && pHF === nHF)
      ) {
        cost -= 0.9;
      }
    }
  }

  return cost;
}

function isFlatPairSlurred(
  slurs: readonly SlurSpan[],
  mA: number,
  eA: number,
  mB: number,
  eB: number,
): boolean {
  for (const s of slurs) {
    const afterStartA = mA > s.startMeasure || (mA === s.startMeasure && eA >= s.startEvent);
    const beforeEndB = mB < s.endMeasure || (mB === s.endMeasure && eB <= s.endEvent);
    if (afterStartA && beforeEndB) return true;
  }
  return false;
}

/* ============================================================================
 * 4. Main Public Compiler (`compileCompactBars`)
 * ========================================================================== */

/**
 * Compiles compact bar DSL strings (`bars: string[]`) into canonical `Measure[]`,
 * `SlurSpan[]`, and `HairpinSpan[]`, preserving all explicit pedagogical fingerings,
 * strings, shifts, crossings, and ties while filling omitted positions/strings via
 * an anchor-pinned Viterbi solver.
 */
export function compileCompactBars(
  barStrings: readonly string[],
  options: CompileBarsOptions,
): CompiledBarsResult {
  const parseWarnings: string[] = [];
  const levelRange = getLevelRange(options.level);
  const effectiveMaxPos = Math.min(
    options.maxPosition ?? Math.max(...levelRange.allowedPositions),
    Math.max(...levelRange.allowedPositions),
  );
  const allowedPositions = levelRange.allowedPositions.filter((p) => p <= effectiveMaxPos);
  const safeAllowedPositions = allowedPositions.length > 0 ? allowedPositions : [1];

  const barHarmonies: Array<string | undefined> = [];
  const barDrafts: ParsedEventDraft[][] = [];
  const slurs: SlurSpan[] = [];
  const hairpins: HairpinSpan[] = [];

  // Cross-bar inline slur & hairpin state
  let openSlurStart: { measure: number; event: number } | null = null;
  let pendingSlurOpen = false;
  let openHairpin: { type: 'cresc' | 'decresc'; measure: number; event: number } | null = null;
  let pendingHairpinOpen: 'cresc' | 'decresc' | null = null;

  // Persistent directives carried into the next pitched event
  let pendingPosition: number | undefined;
  let pendingStringDirective: string | undefined;
  let activeSulString: ViolinString | undefined;
  let pendingDynamic: DynamicMark | undefined;
  let pendingBowing: BowDirection | undefined;
  let pendingBreakBeam = false;
  let pendingExpression: string | undefined;

  let lastPitchedCoord: { measure: number; event: number } | null = null;

  for (let mIdx = 0; mIdx < barStrings.length; mIdx += 1) {
    const rawBar = String(barStrings[mIdx] ?? '').trim();
    let harmony: string | undefined = options.harmonies?.[mIdx]?.trim() || undefined;
    let body = rawBar;

    // Optional inline harmony prefix: "V6/5 | d/4:4 ..."
    const pipeIdx = rawBar.indexOf('|');
    if (pipeIdx > 0 && pipeIdx < 24) {
      const prefix = rawBar.slice(0, pipeIdx).trim();
      const rest = rawBar.slice(pipeIdx + 1).trim();
      if (prefix && rest && !prefix.includes(':')) {
        harmony = prefix;
        body = rest;
      }
    }
    // Strip trailing decorative barline '|'
    body = body.replace(/\|\s*$/, '').replace(/^\|\s*/, '').trim();

    barHarmonies.push(harmony);
    const drafts: ParsedEventDraft[] = [];
    const tokens = tokenizeBarBody(body);

    for (const rawTok of tokens) {
      const tok = rawTok.trim();
      if (!tok || tok === '|') continue;

      if (tok === '(') {
        pendingSlurOpen = true;
        continue;
      }
      if (tok === ')') {
        if (openSlurStart && lastPitchedCoord) {
          if (
            lastPitchedCoord.measure > openSlurStart.measure ||
            (lastPitchedCoord.measure === openSlurStart.measure &&
              lastPitchedCoord.event > openSlurStart.event)
          ) {
            slurs.push({
              startMeasure: openSlurStart.measure,
              startEvent: openSlurStart.event,
              endMeasure: lastPitchedCoord.measure,
              endEvent: lastPitchedCoord.event,
            });
          }
        }
        openSlurStart = null;
        pendingSlurOpen = false;
        continue;
      }
      if (tok === '/') {
        pendingBreakBeam = true;
        continue;
      }

      // Bow direction standalone tokens
      const lowerTok = tok.toLowerCase();
      if (lowerTok === 'dn' || lowerTok === 'down' || tok === '⊓') {
        pendingBowing = 'down';
        continue;
      }
      if (lowerTok === 'up' || tok === '∨') {
        pendingBowing = 'up';
        continue;
      }

      // Inline dynamics: !mf, !p, !f, !sfz...
      if (tok.startsWith('!')) {
        const dyn = tok.slice(1).toLowerCase();
        if (VALID_DYNAMICS.has(dyn)) {
          pendingDynamic = dyn as DynamicMark;
          continue;
        }
      }

      // Bracketed directives: [III], [1/2], [pos:3], [cresc], [/cresc], [dim], [/dim]
      if (tok.startsWith('[') && tok.endsWith(']')) {
        const inner = tok.slice(1, -1).trim();
        const innerLower = inner.toLowerCase();
        if (innerLower === 'cresc' || innerLower === '<') {
          pendingHairpinOpen = 'cresc';
          continue;
        }
        if (innerLower === 'dim' || innerLower === 'decresc' || innerLower === '>') {
          pendingHairpinOpen = 'decresc';
          continue;
        }
        if (
          innerLower === '/cresc' ||
          innerLower === '/dim' ||
          innerLower === '/decresc' ||
          innerLower === '/<' ||
          innerLower === '/>'
        ) {
          if (openHairpin && lastPitchedCoord) {
            if (
              lastPitchedCoord.measure > openHairpin.measure ||
              (lastPitchedCoord.measure === openHairpin.measure &&
                lastPitchedCoord.event > openHairpin.event)
            ) {
              hairpins.push({
                type: openHairpin.type,
                startMeasure: openHairpin.measure,
                startEvent: openHairpin.event,
                endMeasure: lastPitchedCoord.measure,
                endEvent: lastPitchedCoord.event,
              });
            }
          }
          openHairpin = null;
          pendingHairpinOpen = null;
          continue;
        }
        if (VALID_DYNAMICS.has(innerLower)) {
          pendingDynamic = innerLower as DynamicMark;
          continue;
        }
        const parsedPos = parsePositionBracket(inner);
        if (parsedPos !== null) {
          pendingPosition = parsedPos;
          continue;
        }
        parseWarnings.push(`M${mIdx + 1}: unrecognized bracket directive "${tok}".`);
        continue;
      }

      // Braced directives: {sul G}, {IV}, {cantabile}, {nat}
      if (tok.startsWith('{') && tok.endsWith('}')) {
        const inner = tok.slice(1, -1).trim();
        const innerLower = inner.toLowerCase();
        if (innerLower === 'nat' || innerLower === 'loco' || innerLower === '/sul') {
          activeSulString = undefined;
          continue;
        }
        const sul = STRING_DIRECTIVE_TO_STRING[innerLower];
        if (sul) {
          pendingStringDirective = sul.label;
          activeSulString = sul.string;
          continue;
        }
        if (inner) {
          pendingExpression = inner;
        }
        continue;
      }

      // Handle attached bow prefix dn: or up:
      let noteWork = tok;
      let attachedBowing: BowDirection | undefined;
      if (/^dn:/i.test(noteWork)) {
        attachedBowing = 'down';
        noteWork = noteWork.slice(3);
      } else if (/^up:/i.test(noteWork)) {
        attachedBowing = 'up';
        noteWork = noteWork.slice(3);
      }

      // Split optional @fingering block and articulations (either before or after @)
      const atIdx = noteWork.indexOf('@');
      let corePart = atIdx >= 0 ? noteWork.slice(0, atIdx) : noteWork;
      let fingerPart = atIdx >= 0 ? noteWork.slice(atIdx + 1) : '';
      let articulation: ArticulationType | undefined;

      if (fingerPart) {
        const afterArt = extractArticulationSuffix(fingerPart);
        fingerPart = afterArt.core;
        articulation = afterArt.articulation;
      }
      const beforeArt = extractArticulationSuffix(corePart);
      corePart = beforeArt.core;
      if (!articulation) articulation = beforeArt.articulation;

      // Split <pitchPart>:<ticks>
      const colonIdx = corePart.lastIndexOf(':');
      if (colonIdx <= 0) {
        parseWarnings.push(`M${mIdx + 1}: skipped malformed note token "${tok}".`);
        continue;
      }

      const pitchPart = corePart.slice(0, colonIdx).trim();
      const durPart = corePart.slice(colonIdx + 1).trim();
      const durParsed = parseDurationToken(durPart);
      if (!durParsed) {
        parseWarnings.push(`M${mIdx + 1}: invalid duration "${durPart}" in "${tok}".`);
        continue;
      }

      const eventIndex = drafts.length;

      // Rest token
      if (pitchPart.toUpperCase() === 'R') {
        drafts.push({
          measureIndex: mIdx,
          eventIndex,
          isRest: true,
          pitches: [],
          duration: durParsed.duration,
          ...(durParsed.dotted ? { dotted: true } : {}),
          ticks: durParsed.ticks,
          ...(pendingBreakBeam ? { breakBeam: true } : {}),
        });
        pendingBreakBeam = false;
        continue;
      }

      // Pitched note / double-stop / triple-stop
      const rawPitchChunks = pitchPart.split('+').filter(Boolean);
      const { hints, crossedEvent } = fingerPart
        ? parseFingerSpecBlock(fingerPart, rawPitchChunks.length)
        : { hints: [], crossedEvent: false };

      const normalizePitchAtom = (rawAtom: string): { vexKey: string; tieToNext: boolean } | null => {
        let s = rawAtom.trim();
        // Tolerate optional redundant per-voice duration like "F#4~:4+B4:4"
        s = s.replace(/:\d+$/, '');
        let tieToNext = false;
        if (s.endsWith('~')) {
          tieToNext = true;
          s = s.slice(0, -1).trim();
        }
        // Accept both VexFlow ("f#/4", "bb/4") and scientific ("F#4", "Bb4", "C#5") pitch notation
        const m = /^([a-gA-G])(#{1,2}|b{1,2}|n)?\/?([0-8])$/.exec(s);
        if (!m) return null;
        const letter = m[1].toLowerCase();
        const acc = m[2] && m[2].toLowerCase() !== 'n' ? m[2].toLowerCase() : '';
        const octave = m[3];
        return { vexKey: `${letter}${acc}/${octave}`, tieToNext };
      };

      const pitches: ParsedPitchDraft[] = [];
      for (let k = 0; k < rawPitchChunks.length; k += 1) {
        const parsedAtom = normalizePitchAtom(rawPitchChunks[k]);
        if (!parsedAtom) {
          parseWarnings.push(`M${mIdx + 1}: invalid pitch "${rawPitchChunks[k].trim()}" in "${tok}".`);
          continue;
        }
        const midi = vexKeyToMidi(parsedAtom.vexKey);
        if (!Number.isFinite(midi)) {
          parseWarnings.push(`M${mIdx + 1}: invalid pitch "${rawPitchChunks[k].trim()}" in "${tok}".`);
          continue;
        }
        const clampedMidi = Math.max(MIN_VIOLIN_MIDI, Math.min(100, midi));
        const normalizedKey =
          clampedMidi === midi ? parsedAtom.vexKey : midiToVexKey(clampedMidi, options.keySignature);

        pitches.push({
          vexKey: normalizedKey,
          midi: clampedMidi,
          ...(parsedAtom.tieToNext ? { tieToNext: true } : {}),
          hint: hints[k] ?? {},
        });
      }

      if (pitches.length === 0) {
        continue;
      }

      const evDraft: ParsedEventDraft = {
        measureIndex: mIdx,
        eventIndex,
        isRest: false,
        pitches,
        duration: durParsed.duration,
        ...(durParsed.dotted ? { dotted: true } : {}),
        ticks: durParsed.ticks,
        ...(attachedBowing ?? pendingBowing ? { bowing: attachedBowing ?? pendingBowing } : {}),
        ...(articulation ? { articulation } : {}),
        ...(pendingPosition !== undefined ? { explicitPosition: pendingPosition } : {}),
        ...(pendingStringDirective ? { stringDirective: pendingStringDirective } : {}),
        ...(activeSulString ? { activeSulString } : {}),
        ...(pendingDynamic ? { dynamic: pendingDynamic } : {}),
        ...(pendingBreakBeam ? { breakBeam: true } : {}),
        ...(pendingExpression ? { expressionText: pendingExpression } : {}),
        ...(crossedEvent ? { crossedEvent: true } : {}),
      };

      drafts.push(evDraft);

      // Update inline slur / hairpin anchors
      if (pendingSlurOpen) {
        openSlurStart = { measure: mIdx, event: eventIndex };
        pendingSlurOpen = false;
      }
      if (pendingHairpinOpen) {
        openHairpin = { type: pendingHairpinOpen, measure: mIdx, event: eventIndex };
        pendingHairpinOpen = null;
      }
      lastPitchedCoord = { measure: mIdx, event: eventIndex };

      // Clear one-shot note-attached directives (activeSulString persists until reset)
      pendingPosition = undefined;
      pendingStringDirective = undefined;
      pendingDynamic = undefined;
      pendingBowing = undefined;
      pendingBreakBeam = false;
      pendingExpression = undefined;
    }

    barDrafts.push(drafts);
  }

  // Close any unclosed trailing slur/hairpin gracefully
  if (openSlurStart && lastPitchedCoord) {
    if (
      lastPitchedCoord.measure > openSlurStart.measure ||
      (lastPitchedCoord.measure === openSlurStart.measure &&
        lastPitchedCoord.event > openSlurStart.event)
    ) {
      slurs.push({
        startMeasure: openSlurStart.measure,
        startEvent: openSlurStart.event,
        endMeasure: lastPitchedCoord.measure,
        endEvent: lastPitchedCoord.event,
      });
    }
  }
  if (openHairpin && lastPitchedCoord) {
    if (
      lastPitchedCoord.measure > openHairpin.measure ||
      (lastPitchedCoord.measure === openHairpin.measure &&
        lastPitchedCoord.event > openHairpin.event)
    ) {
      hairpins.push({
        type: openHairpin.type,
        startMeasure: openHairpin.measure,
        startEvent: openHairpin.event,
        endMeasure: lastPitchedCoord.measure,
        endEvent: lastPitchedCoord.event,
      });
    }
  }

  // Merge optional top-level extra slurs/hairpins (deduplicated)
  if (options.extraSlurs) {
    const seen = new Set(
      slurs.map((s) => `${s.startMeasure}:${s.startEvent}-${s.endMeasure}:${s.endEvent}`),
    );
    for (const s of options.extraSlurs) {
      const k = `${s.startMeasure}:${s.startEvent}-${s.endMeasure}:${s.endEvent}`;
      if (!seen.has(k)) {
        seen.add(k);
        slurs.push({ ...s });
      }
    }
  }
  if (options.extraHairpins) {
    const seen = new Set(
      hairpins.map((h) => `${h.type}:${h.startMeasure}:${h.startEvent}-${h.endMeasure}:${h.endEvent}`),
    );
    for (const h of options.extraHairpins) {
      const k = `${h.type}:${h.startMeasure}:${h.startEvent}-${h.endMeasure}:${h.endEvent}`;
      if (!seen.has(k)) {
        seen.add(k);
        hairpins.push({ ...h });
      }
    }
  }

  // Flatten pitched drafts for global anchor-pinned Viterbi DP
  const pitchedFlat: ParsedEventDraft[] = [];
  for (const bar of barDrafts) {
    for (const d of bar) {
      if (!d.isRest && d.pitches.length > 0) {
        pitchedFlat.push(d);
      }
    }
  }

  // Build candidate state lattices per pitched event
  const lattice: SolverState[][] = pitchedFlat.map((d) => {
    if (d.pitches.length === 1) {
      return buildSingleNoteStates(d, options, safeAllowedPositions, effectiveMaxPos);
    }
    if (d.pitches.length === 2) {
      return buildDoubleStopStates(d, options, safeAllowedPositions, effectiveMaxPos);
    }
    return buildTripleStopStates(d);
  });

  // Forward Viterbi DP
  const chosenStates = new Map<ParsedEventDraft, SolverState>();
  if (pitchedFlat.length > 0) {
    const dpCosts: number[][] = [];
    const backPtr: number[][] = [];

    dpCosts.push(lattice[0].map((st) => st.localCost + Math.abs(st.position - 1) * 0.4));
    backPtr.push(lattice[0].map(() => -1));

    for (let i = 1; i < pitchedFlat.length; i += 1) {
      const prevDraft = pitchedFlat[i - 1];
      const curDraft = pitchedFlat[i];
      const prevStates = lattice[i - 1];
      const curStates = lattice[i];
      const slurred = isFlatPairSlurred(
        slurs,
        prevDraft.measureIndex,
        prevDraft.eventIndex,
        curDraft.measureIndex,
        curDraft.eventIndex,
      );

      const curRowCost: number[] = new Array(curStates.length).fill(Infinity);
      const curRowBack: number[] = new Array(curStates.length).fill(0);

      for (let c = 0; c < curStates.length; c += 1) {
        let bestScore = Infinity;
        let bestP = 0;
        for (let p = 0; p < prevStates.length; p += 1) {
          const score =
            dpCosts[i - 1][p] +
            curStates[c].localCost +
            transitionCost(
              prevStates[p],
              curStates[c],
              prevDraft.ticks,
              options.tempoBpm,
              slurred,
              options.level,
            );
          if (score < bestScore) {
            bestScore = score;
            bestP = p;
          }
        }
        curRowCost[c] = bestScore;
        curRowBack[c] = bestP;
      }

      dpCosts.push(curRowCost);
      backPtr.push(curRowBack);
    }

    // Backtrace optimal state sequence
    const lastRow = dpCosts[dpCosts.length - 1];
    let bestIdx = 0;
    for (let j = 1; j < lastRow.length; j += 1) {
      if (lastRow[j] < lastRow[bestIdx]) bestIdx = j;
    }

    const path: SolverState[] = new Array(pitchedFlat.length);
    for (let i = pitchedFlat.length - 1; i >= 0; i -= 1) {
      path[i] = lattice[i][bestIdx];
      bestIdx = backPtr[i][bestIdx];
    }

    for (let i = 0; i < pitchedFlat.length; i += 1) {
      chosenStates.set(pitchedFlat[i], path[i]);
    }
  }

  // Assemble canonical Measure[] with clean shift & held-anchor metadata
  let prevResolvedPos: number | null = null;
  let prevResolvedFinger: FingerNumber | null = null;
  let prevDsPitches: PitchSpec[] | null = null;

  const measures: Measure[] = barDrafts.map((drafts, mIdx) => {
    const events: VoiceEvent[] = drafts.map((d, eIdx) => {
      if (d.isRest || d.pitches.length === 0) {
        prevDsPitches = null;
        return {
          index: eIdx,
          isRest: true,
          pitches: [],
          duration: d.duration,
          ...(d.dotted ? { dotted: true } : {}),
          ...(d.breakBeam ? { breakBeam: true } : {}),
        };
      }

      const st = chosenStates.get(d)!;
      const pitches = st.pitches.map((p) => ({ ...p }));
      const allOpen = pitches.every((p) => p.finger === 0);
      const posChanged = prevResolvedPos !== null && !allOpen && st.position !== prevResolvedPos;

      // Determine shift marker when position changes or shiftFromFinger was explicitly written
      let shiftMarker: VoiceEvent['shift'];
      const hasExplicitShiftFinger = pitches.some((p) => p.shiftFromFinger !== undefined);
      if (posChanged || hasExplicitShiftFinger) {
        let shiftType: ShiftType = 'old_finger';
        if (pitches.length === 1 && prevResolvedFinger !== null) {
          if (pitches[0].finger === prevResolvedFinger && prevResolvedFinger > 0) {
            shiftType = 'same_finger';
          } else if (prevResolvedFinger === 0) {
            shiftType = 'open_bridge';
          } else if (pitches[0].shiftFromFinger !== undefined) {
            shiftType = 'old_finger';
          } else {
            shiftType = 'new_finger';
          }
        }
        shiftMarker = { toPosition: st.position, type: shiftType };
      }

      // Detect oblique held anchor (`isAnchorHeld`) from per-pitch ties
      let isAnchorHeld: VoiceEvent['isAnchorHeld'];
      if (pitches.length === 2) {
        if (pitches[0].tieToNext && !pitches[1].tieToNext) isAnchorHeld = 'low';
        else if (pitches[1].tieToNext && !pitches[0].tieToNext) isAnchorHeld = 'high';
      }

      // Infer crossingType for crossed double stops
      let crossingType: CrossingType | undefined;
      if (pitches.length === 2 && (d.crossedEvent || pitches.some((p) => p.crossed))) {
        const lowP = pitches[0];
        const highP = pitches[1];
        const interval = highP.midi - lowP.midi;
        if (isAnchorHeld) {
          crossingType = 'anchor_crossing';
        } else if (
          prevDsPitches &&
          prevDsPitches.length === 2 &&
          (prevDsPitches[0].finger === highP.finger || prevDsPitches[1].finger === lowP.finger)
        ) {
          crossingType = 'shared_finger_swap';
        } else if (interval === 3 || interval === 4) {
          crossingType = 'interlock_3rds';
        } else {
          crossingType = 'shared_finger_swap';
        }
      }

      const ev: VoiceEvent = {
        index: eIdx,
        pitches,
        duration: d.duration,
        ...(d.dotted ? { dotted: true } : {}),
        ...(d.bowing ? { bowing: d.bowing } : {}),
        ...(d.articulation ? { articulation: d.articulation } : {}),
        ...(d.explicitPosition !== undefined || posChanged || st.position > 1
          ? { position: st.position }
          : {}),
        ...(shiftMarker ? { shift: shiftMarker } : {}),
        ...(crossingType ? { crossingType } : {}),
        ...(isAnchorHeld ? { isAnchorHeld } : {}),
        ...(d.dynamic ? { dynamic: d.dynamic } : {}),
        ...(d.stringDirective ? { stringDirective: d.stringDirective } : {}),
        ...(d.breakBeam ? { breakBeam: true } : {}),
        ...(d.expressionText ? { expressionText: d.expressionText } : {}),
      };

      if (!allOpen) {
        prevResolvedPos = st.position;
      }
      prevResolvedFinger = pitches[0]?.finger ?? null;
      prevDsPitches = pitches.length === 2 ? pitches : null;

      return ev;
    });

    return {
      index: mIdx,
      events,
      ...(barHarmonies[mIdx] ? { harmony: barHarmonies[mIdx] } : {}),
    };
  });

  return { measures, slurs, hairpins, parseWarnings };
}
