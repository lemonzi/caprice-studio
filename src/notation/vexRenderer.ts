/**
 * Caprice Studio — VexFlow 4.2.5 Responsive Violin Engraving Engine.
 *
 * Pure deterministic layout solver + SVG engraver optimized for 13" iPad Portrait
 * (1024x1366) & Landscape (1366x1024) music-stand legibility with zero vertical scrolling,
 * plus Desktop Wide and Compact viewports.
 *
 * Verified VexFlow 4.2.5 SMuFL articulation codes:
 *   - Down-bow:     'am'  (stringsDownBow)
 *   - Up-bow:       'a|'  (stringsUpBow)   -- NEVER 'av'!
 *   - Staccato:     'a.'
 *   - Spiccato:     'av'  (staccatissimo wedge)
 *   - Accent:       'a>'
 *   - Tenuto:       'a-'
 *   - Martele:      'a^'  (marcato)
 *   - Harmonic:     'ah'
 *   - Fermata:      'a@a' (fermataAbove)
 *
 * Strict Inside-Out Above-Staff Engraving Order (docs/musician-spec.md §2.2):
 *   Layer A1: Note-side Articulations & Fermata (clears highest chord notehead + top staff line)
 *   Layer A2: Slurs / Phrasing Curves (clears interior high notes & accidentals)
 *   Layer A3: Fingerings (vertically stacked double stops, shifts, crossed-finger × badge)
 *   Layer A4: Bowing Marks (⊓ Down-bow 'am', ∨ Up-bow 'a|' — ALWAYS above fingerings)
 *   Layer A5: Position & String Indicators ("III pos.", "sul G" — outermost above)
 */

import {
  Accidental,
  Articulation,
  Barline,
  Beam,
  Dot,
  Flow,
  Formatter,
  Fraction,
  Glyph,
  Modifier,
  Renderer,
  Stave,
  StaveHairpin,
  StaveNote,
  Voice,
} from 'vexflow';
import type {
  ArticulationType,
  BowDirection,
  Etude,
  HairpinSpan,
  Measure,
  NotationScale,
  PitchSpec,
  RenderOptions,
  ScoreLayout,
  SlurSpan,
  StandTheme,
  TimeSignature,
  ViewportDensityPreset,
  VoiceEvent,
} from '../types/etude';

/* ============================================================================
 * 1. Verified Constants, Theme Palettes & VexFlow 4.2.5 Articulation Tables
 * ========================================================================== */

export interface ThemeInkPalette {
  primary: string;
  secondary: string;
  muted: string;
  accent: string;
  staveLine: string;
}

export const THEME_INK_PALETTE: Record<StandTheme, ThemeInkPalette> = {
  sheet: {
    primary: '#1A1816',
    secondary: '#575148',
    muted: '#847B6E',
    accent: '#8C3B2B',
    staveLine: '#2B2723',
  },
  stage: {
    primary: '#EFEAE0',
    secondary: '#B5ACA0',
    muted: '#857C70',
    accent: '#D48063',
    staveLine: '#C9C1B4',
  },
  crisp: {
    primary: '#0A0A0A',
    secondary: '#3D3D3A',
    muted: '#6B6B66',
    accent: '#7A281A',
    staveLine: '#1A1A1A',
  },
};

export const BOWING_CODE_MAP: Record<BowDirection, string> = {
  down: 'am',
  up: 'a|',
};

const BOWING_SMUFL_GLYPH_MAP: Record<BowDirection, string> = {
  down: 'stringsDownBow',
  up: 'stringsUpBow',
};

export const ARTICULATION_CODE_MAP: Record<ArticulationType, string> = {
  staccato: 'a.',
  spiccato: 'av',
  accent: 'a>',
  tenuto: 'a-',
  martele: 'a^',
  harmonic: 'ah',
  fermata: 'a@a',
};

const VALID_KEY_SIGNATURES = new Set<string>([
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F',
  'Bb',
  'Eb',
  'Ab',
  'Db',
  'Am',
  'Em',
  'Bm',
  'F#m',
  'C#m',
  'Dm',
  'Gm',
  'Cm',
  'Fm',
]);

/** Standard VexFlow 5-line treble stave vertical span in virtual SVG units (4 spaces * 10px). */
const VEX_STAVE_HEIGHT_UNITS = 40;
/** Built-in VexFlow offset from stave.getY() to top staff line (line 0, F5). */
const VEX_STAVE_TOP_LINE_OFFSET = 40;

const ROMAN_POSITIONS: Record<number, string> = {
  0.5: '½ pos.',
  1: 'I pos.',
  2: 'II pos.',
  3: 'III pos.',
  4: 'IV pos.',
  5: 'V pos.',
  6: 'VI pos.',
  7: 'VII pos.',
  8: 'VIII pos.',
  9: 'IX pos.',
  10: 'X pos.',
};

/* ============================================================================
 * 2. Music-Theory & Key-Signature Helpers (Self-Contained)
 * ========================================================================== */

function normalizeKeySignature(keySignature: string): string {
  if (VALID_KEY_SIGNATURES.has(keySignature)) {
    return keySignature;
  }
  return 'C';
}

function getKeyAccidentalMap(keySignature: string): Map<string, string> {
  const map = new Map<string, string>();
  const validKey = normalizeKeySignature(keySignature);
  try {
    const specs = Flow.keySignature(validKey) as Array<{
      type: string;
      line: number;
    }>;
    const sharpOrder = ['f', 'c', 'g', 'd', 'a', 'e', 'b'];
    const flatOrder = ['b', 'e', 'a', 'd', 'g', 'c', 'f'];
    if (specs.length > 0) {
      const firstType = specs[0].type;
      const letters = firstType === '#' ? sharpOrder : flatOrder;
      for (let i = 0; i < specs.length && i < letters.length; i++) {
        map.set(letters[i], firstType);
      }
    }
  } catch {
    // Fallback: C major (empty map)
  }
  return map;
}

function getKeyAccidentalCount(keySignature: string): number {
  const validKey = normalizeKeySignature(keySignature);
  try {
    return Flow.keySignature(validKey).length;
  } catch {
    return 0;
  }
}

interface ParsedVexKey {
  letter: string;
  accidental: string; // '', '#', 'b', '##', 'bb'
  octave: number;
  normalized: string;
  diatonicKey: string; // e.g. 'f/4'
}

function parseVexKey(raw: string): ParsedVexKey {
  const cleaned = (raw || 'a/4').trim().toLowerCase();
  const match = /^([a-g])(##|bb|#|b|n)?\/(\d)$/.exec(cleaned);
  if (!match) {
    return {
      letter: 'a',
      accidental: '',
      octave: 4,
      normalized: 'a/4',
      diatonicKey: 'a/4',
    };
  }
  const letter = match[1];
  const acc = match[2] === 'n' ? '' : (match[2] ?? '');
  const octave = Number(match[3]);
  return {
    letter,
    accidental: acc,
    octave,
    normalized: `${letter}${acc}/${octave}`,
    diatonicKey: `${letter}/${octave}`,
  };
}

function durationToSixteenthTicks(duration: string, dotted?: boolean): number {
  let base = 4;
  switch (duration) {
    case 'w':
      base = 16;
      break;
    case 'h':
      base = 8;
      break;
    case 'q':
      base = 4;
      break;
    case '8':
      base = 2;
      break;
    case '16':
      base = 1;
      break;
    default:
      base = 4;
  }
  return dotted ? Math.round(base * 1.5) : base;
}

function formatPositionLabel(pos: number): string {
  return ROMAN_POSITIONS[pos] ?? `${pos} pos.`;
}

function formatPitchFinger(
  pitch: PitchSpec,
  addLeadingShiftDash: boolean,
): string {
  let base = String(pitch.finger);
  if (pitch.extension === 'high') {
    base = `+${pitch.finger}`;
  } else if (pitch.extension === 'low') {
    base = `−${pitch.finger}`;
  }

  if (
    pitch.shiftFromFinger !== undefined &&
    pitch.shiftFromFinger !== pitch.finger
  ) {
    return `${pitch.shiftFromFinger}–${base}`;
  }

  if (addLeadingShiftDash) {
    return `–${base}`;
  }

  return base;
}

function noteCoordKey(measureIdx: number, eventIdx: number): string {
  return `${measureIdx}:${eventIdx}`;
}

/* ============================================================================
 * 3. Responsive Zero-Scroll Layout Solver (`computeScoreLayout`)
 * ========================================================================== */

interface EtudeMetrics {
  measureCount: number;
  avgEventsPerBar: number;
  maxEventsPerBar: number;
  maxAccidentalsInBar: number;
  perBarMinNoteWidth: number[];
  hasDoubleStops: boolean;
  hasArticulations: boolean;
  hasHighNotes: boolean;
  hasVeryHighNotes: boolean;
  hasLowNotes: boolean;
  hasDynamicsOrHairpins: boolean;
  keyAccidentalCount: number;
}

function estimateHeaderWidth(
  isFirstBarOfEtude: boolean,
  isFirstBarOfSystem: boolean,
  keyAccidentalCount: number,
): number {
  if (isFirstBarOfEtude) {
    // Clef (~35px) + Key Sig (~12px/acc) + Time Sig (~34px) + VexFlow modifier padding (~31px)
    return 100 + keyAccidentalCount * 12;
  }
  if (isFirstBarOfSystem) {
    // Clef (~35px) + Key Sig (~12px/acc) + padding (~27px)
    return 62 + keyAccidentalCount * 12;
  }
  return 6;
}

function analyzeEtudeMetrics(etude: Etude): EtudeMetrics {
  const measures = etude.measures ?? [];
  const measureCount = measures.length;
  const keyAccMap = getKeyAccidentalMap(etude.keySignature);
  let totalEvents = 0;
  let maxEventsPerBar = 0;
  let maxAccidentalsInBar = 0;
  let hasDoubleStops = false;
  let hasArticulations = false;
  let maxMidi = 69;
  let minMidi = 69;
  let hasDynamics = false;
  const perBarMinNoteWidth: number[] = [];

  for (const measure of measures) {
    const events = measure.events ?? [];
    const count = events.length;
    totalEvents += count;
    if (count > maxEventsPerBar) maxEventsPerBar = count;

    let barAccidentals = 0;
    let barDoubleStops = false;
    const barAccState = new Map<string, string>();

    for (const ev of events) {
      if (ev.dynamic || ev.expressionText) {
        hasDynamics = true;
      }
      if (ev.articulation) {
        hasArticulations = true;
      }
      if (!ev.isRest && ev.pitches.length > 0) {
        if (ev.pitches.length >= 2) {
          hasDoubleStops = true;
          barDoubleStops = true;
        }
        for (const p of ev.pitches) {
          if (typeof p.midi === 'number' && Number.isFinite(p.midi)) {
            if (p.midi > maxMidi) maxMidi = p.midi;
            if (p.midi < minMidi) minMidi = p.midi;
          }
          const parsed = parseVexKey(p.vexKey);
          const expectedAcc =
            barAccState.get(parsed.diatonicKey) ??
            keyAccMap.get(parsed.letter) ??
            '';
          if (parsed.accidental !== expectedAcc) {
            barAccidentals++;
            barAccState.set(parsed.diatonicKey, parsed.accidental);
          }
        }
      }
    }

    if (barAccidentals > maxAccidentalsInBar) {
      maxAccidentalsInBar = barAccidentals;
    }

    // Event-density-aware guaranteed minimum note-area width for this bar
    let barMinNoteW: number;
    if (count >= 12) {
      // Dense 16th-note bars: >= 20px per event + accidentals + right breathing room
      barMinNoteW =
        count * 20 +
        barAccidentals * 14 +
        (barDoubleStops ? 18 : 0) +
        20;
    } else if (count >= 6) {
      barMinNoteW = Math.max(
        176,
        count * 24 + barAccidentals * 12 + (barDoubleStops ? 18 : 0) + 16,
      );
    } else {
      barMinNoteW = Math.max(
        152,
        count * 34 + barAccidentals * 12 + (barDoubleStops ? 22 : 8) + 14,
      );
    }
    perBarMinNoteWidth.push(Math.round(barMinNoteW));
  }

  return {
    measureCount,
    avgEventsPerBar: measureCount > 0 ? totalEvents / measureCount : 4,
    maxEventsPerBar,
    maxAccidentalsInBar,
    perBarMinNoteWidth,
    hasDoubleStops,
    hasArticulations,
    hasHighNotes: maxMidi >= 82,
    hasVeryHighNotes: maxMidi >= 86,
    hasLowNotes: minMidi <= 60,
    hasDynamicsOrHairpins: hasDynamics || (etude.hairpins?.length ?? 0) > 0,
    keyAccidentalCount: getKeyAccidentalCount(etude.keySignature),
  };
}

function resolveEffectivePreset(
  preset: ViewportDensityPreset,
  width: number,
  height: number,
): Exclude<ViewportDensityPreset, 'auto'> {
  if (preset !== 'auto') return preset;
  if (width < 700) return 'compact';
  if (height > width) return 'ipad13-portrait';
  if (width >= 1220 && width / Math.max(height, 1) >= 1.52) {
    return 'desktop-wide';
  }
  return 'ipad13-landscape';
}

function getFallbackDimensions(preset: ViewportDensityPreset): {
  width: number;
  height: number;
} {
  switch (preset) {
    case 'ipad13-portrait':
      return { width: 976, height: 1120 };
    case 'ipad13-landscape':
      return { width: 1318, height: 820 };
    case 'desktop-wide':
      return { width: 1260, height: 710 };
    case 'compact':
      return { width: 360, height: 650 };
    case 'auto':
    default:
      return { width: 1024, height: 820 };
  }
}

/**
 * Partition `measureCount` bars evenly across `systemCount` rows so there is
 * never a lonely 1-bar orphan system at the bottom.
 */
function partitionMeasuresBalanced(
  measureCount: number,
  barsPerSystem: number,
): number[][] {
  if (measureCount <= 0) return [];
  const safeBps = Math.max(1, barsPerSystem);
  const systemCount = Math.ceil(measureCount / safeBps);
  const basePerRow = Math.floor(measureCount / systemCount);
  const remainder = measureCount % systemCount;

  const systems: number[][] = [];
  let cursor = 0;
  for (let row = 0; row < systemCount; row++) {
    const count = basePerRow + (row < remainder ? 1 : 0);
    const indices: number[] = [];
    for (let j = 0; j < count; j++) {
      indices.push(cursor++);
    }
    systems.push(indices);
  }
  return systems;
}

function computeMinimumSystemWidth(
  systems: number[][],
  metrics: EtudeMetrics,
  notationScale: NotationScale,
  preset: Exclude<ViewportDensityPreset, 'auto'>,
  leftMargin: number,
  rightMargin: number,
): number {
  const isDense16ths =
    metrics.maxEventsPerBar >= 12 || metrics.avgEventsPerBar >= 10;
  const isMedium8ths = metrics.avgEventsPerBar >= 6;

  // Apply notationScale inversely to virtual canvas width:
  // 112% (Large Print) -> tighter virtual width -> larger rendered notes on screen
  // 92%  (Comfort)     -> wider virtual width   -> airier spacing
  const scaleMultiplier = 100 / notationScale;
  const presetBarFloor =
    preset === 'ipad13-landscape' || preset === 'desktop-wide'
      ? isDense16ths
        ? 330
        : 215
      : preset === 'compact'
        ? isDense16ths
          ? 300
          : 150
        : isDense16ths
          ? 315
          : isMedium8ths
            ? 176
            : 152;

  let maxRowWidth = 400;

  for (let sysIdx = 0; sysIdx < systems.length; sysIdx++) {
    const row = systems[sysIdx];
    let rowW = leftMargin + rightMargin;
    for (let colIdx = 0; colIdx < row.length; colIdx++) {
      const mIdx = row[colIdx];
      const headerW = estimateHeaderWidth(
        sysIdx === 0 && colIdx === 0,
        colIdx === 0,
        metrics.keyAccidentalCount,
      );
      const rawNoteW = Math.max(
        presetBarFloor,
        metrics.perBarMinNoteWidth[mIdx] ?? presetBarFloor,
      );
      // Never compress dense 16th-note bars below their safe minimum note area
      const hardNoteFloor = isDense16ths
        ? Math.max(296, Math.round((metrics.perBarMinNoteWidth[mIdx] ?? 300) * 0.94))
        : 138;
      const scaledNoteW = Math.max(
        hardNoteFloor,
        Math.round(rawNoteW * scaleMultiplier),
      );
      rowW += headerW + scaledNoteW;
    }
    if (rowW > maxRowWidth) {
      maxRowWidth = rowW;
    }
  }

  return Math.round(maxRowWidth);
}

function computeBaseVerticalSpacing(
  systemCount: number,
  metrics: EtudeMetrics,
  options: RenderOptions,
): { topMargin: number; systemPitch: number; bottomPad: number } {
  const hasTopOverlays =
    options.showFingerings || options.showBowings || options.showHints;

  // Generous topMargin ensures Above Articulations + Slur + Stacked Fingerings + Bowing + Position NEVER clip top
  let topMargin = 36;
  if (hasTopOverlays) topMargin += 14;
  if (metrics.hasArticulations && hasTopOverlays) topMargin += 8;
  if (metrics.hasDoubleStops && options.showFingerings) topMargin += 12;
  if (metrics.hasHighNotes) topMargin += 8;
  if (metrics.hasVeryHighNotes) topMargin += 6;

  // Inter-system pitch keeps below-staff dynamics/hairpins clear of next row's above-staff overlays
  let systemPitch = 184;
  if (hasTopOverlays) systemPitch += 16;
  if (metrics.hasArticulations && hasTopOverlays) systemPitch += 8;
  if (metrics.hasDoubleStops && options.showFingerings) systemPitch += 16;
  if (metrics.hasHighNotes) systemPitch += 8;
  if (metrics.hasVeryHighNotes) systemPitch += 8;
  if (metrics.hasLowNotes) systemPitch += 10;
  if (metrics.hasDynamicsOrHairpins) systemPitch += 10;

  if (systemCount >= 4) {
    const stepReduction =
      systemCount >= 7 ? 32 : systemCount === 6 ? 26 : systemCount === 5 ? 20 : 12;
    systemPitch = Math.max(190, systemPitch - stepReduction);
  } else if (systemCount <= 2) {
    systemPitch = Math.max(systemPitch, 224);
  }

  let bottomPad = 48;
  if (metrics.hasLowNotes) bottomPad += 14;
  if (metrics.hasDynamicsOrHairpins) bottomPad += 12;

  return { topMargin, systemPitch, bottomPad };
}

/**
 * Computes a zero-scroll, aspect-aware multi-system VexFlow SVG layout for any
 * viewport (13" iPad Portrait, 13" iPad Landscape, Desktop Wide, Compact),
 * full-page bar counts (12..32 bars), and notation scale (92%, 100%, 112%).
 */
export function computeScoreLayout(
  etude: Etude,
  width: number,
  height: number,
  options: RenderOptions,
): ScoreLayout {
  const fallback = getFallbackDimensions(options.densityPreset);
  const containerW = width > 40 ? width : fallback.width;
  const containerH = height > 40 ? height : fallback.height;

  const effectivePreset = resolveEffectivePreset(
    options.densityPreset,
    containerW,
    containerH,
  );
  const metrics = analyzeEtudeMetrics(etude);

  const leftMargin = effectivePreset === 'compact' ? 10 : 20;
  const rightMargin = effectivePreset === 'compact' ? 10 : 20;

  if (metrics.measureCount === 0) {
    return {
      virtualWidth: 800,
      virtualHeight: 240,
      systemCount: 0,
      barsPerSystem: 0,
      systemPitch: 210,
      topMargin: 42,
      leftMargin,
      rightMargin,
      estimatedStaffHeightPx: 40,
      systems: [],
    };
  }

  const isDense16ths =
    metrics.maxEventsPerBar >= 12 || metrics.avgEventsPerBar >= 10;
  const isPortrait =
    effectivePreset === 'ipad13-portrait' ||
    (effectivePreset === 'compact' && containerH > containerW);
  const isWideLandscape =
    effectivePreset === 'ipad13-landscape' ||
    effectivePreset === 'desktop-wide';

  const candidates: number[] =
    metrics.measureCount <= 4
      ? [metrics.measureCount]
      : isDense16ths
        ? [2, 3, 4]
        : metrics.measureCount > 16
          ? [3, 4, 5, 6]
          : [2, 3, 4];

  // Allow up to 7 systems on 13" Portrait and 6 on Landscape for 16..32-bar full-page studies
  const maxAllowedSystems = isDense16ths
    ? Math.max(5, Math.ceil(metrics.measureCount / 2))
    : metrics.measureCount > 16
      ? isPortrait
        ? 7
        : 6
      : 4;

  let bestLayout: ScoreLayout | null = null;
  let bestScore = -Infinity;

  for (const bps of candidates) {
    const systems = partitionMeasuresBalanced(metrics.measureCount, bps);
    const systemCount = systems.length;
    const maxBarsInRow = Math.max(...systems.map((row) => row.length));
    const minBarsInRow = Math.min(...systems.map((row) => row.length));

    if (systemCount > maxAllowedSystems) {
      continue;
    }

    const minVirtualWidth = computeMinimumSystemWidth(
      systems,
      metrics,
      options.notationScale,
      effectivePreset,
      leftMargin,
      rightMargin,
    );

    const {
      topMargin,
      systemPitch: basePitch,
      bottomPad,
    } = computeBaseVerticalSpacing(systemCount, metrics, options);

    const baseHeight =
      topMargin +
      Math.max(0, systemCount - 1) * basePitch +
      VEX_STAVE_TOP_LINE_OFFSET +
      VEX_STAVE_HEIGHT_UNITS +
      bottomPad;

    const scaleX = containerW / minVirtualWidth;
    const scaleY = containerH / baseHeight;
    const scale = Math.min(scaleX, scaleY);
    const staffPx = VEX_STAVE_HEIGHT_UNITS * scale;

    // Expand surplus axis cleanly so systems span ~88–95% of paper width on Landscape/Desktop
    // and breathe gracefully down the full page on Portrait/Compact without shrinking staff height!
    let virtualWidth = minVirtualWidth;
    let systemPitch = basePitch;

    if (scaleY > scaleX && systemCount > 1) {
      const maxExpandRatio = effectivePreset === 'compact' ? 1.35 : 1.24;
      const targetHeight = Math.min(
        Math.round((containerH / scaleX) * 0.96),
        Math.round(baseHeight * maxExpandRatio),
      );
      const extraY = Math.max(0, targetHeight - baseHeight);
      const maxGapBonus = effectivePreset === 'compact' ? 56 : 38;
      const extraPerGap = Math.min(
        maxGapBonus,
        Math.floor(extraY / (systemCount - 1)),
      );
      systemPitch = basePitch + extraPerGap;
    } else if (scaleX > scaleY && effectivePreset !== 'compact') {
      // Allow up to 1.85x expansion on Landscape / Desktop Wide so systems fill ~88-95% of stand width!
      const maxWidthRatio = isWideLandscape ? 1.85 : 1.35;
      const targetWidth = Math.min(
        Math.round((containerW / scaleY) * 0.96),
        Math.round(minVirtualWidth * maxWidthRatio),
      );
      virtualWidth = Math.max(minVirtualWidth, targetWidth);
    }

    const virtualHeight =
      topMargin +
      Math.max(0, systemCount - 1) * systemPitch +
      VEX_STAVE_TOP_LINE_OFFSET +
      VEX_STAVE_HEIGHT_UNITS +
      bottomPad;

    const finalScale = Math.min(
      containerW / virtualWidth,
      containerH / virtualHeight,
    );
    const estimatedStaffHeightPx =
      Math.round(VEX_STAVE_HEIGHT_UNITS * finalScale * 10) / 10;

    // Score candidate: maximize stand readability (staffPx) + conservatory grid aesthetics
    let score = estimatedStaffHeightPx * 2.2;

    if (maxBarsInRow === minBarsInRow) {
      score += 8;
    } else if (minBarsInRow === 1) {
      score -= 25;
    }

    if (metrics.measureCount >= 6 && systemCount === 1) {
      score -= 40;
    }

    if (isDense16ths) {
      // Dense 16th-note bars (maxEventsPerBar >= 12): protect barline clearance while maximizing legible staff size!
      if (effectivePreset === 'compact') {
        if (bps === 2) score += 26;
        else if (bps === 3) score += 8;
        else if (bps >= 4) score -= 40;
      } else if (isPortrait) {
        if (bps === 3) score += 30;
        else if (bps === 2) score += 8;
        else if (bps >= 4) score -= 36;
      } else {
        // Landscape & Desktop Wide: allow 4 bars/system on 3/4 & 6/8 16ths (12-event bars) for crisp 4x4 layout,
        // and reserve 3 bars/system preference for full 16-event 4/4 bars.
        if (metrics.maxEventsPerBar < 16 && bps === 4) score += 18;
        else if (bps === 3) score += 20;
        else if (bps === 2) score += 4;
        else if (bps >= 4) score -= 28;
      }
    } else if (isPortrait) {
      // 13" iPad Portrait & Compact Portrait: 4x3 for 12 bars, 4x4 for 16 bars, 5x4 for 20, 6x4 for 24
      if (metrics.measureCount === 12 && bps === 3) score += 16;
      if (metrics.measureCount === 16 && bps === 4) score += 14;
      if (metrics.measureCount === 8 && bps === 2) score += 10;
      if (metrics.measureCount > 16 && bps === 4) score += 14;
      if (systemCount >= 3 && systemCount <= 6) score += 6;
    } else {
      // 13" iPad Landscape & Desktop Wide: strongly prefer 3x4 for 12 bars, 2x4 for 8 bars, 4x4 for 16 bars, 4x5/4x6 for 20-24
      if (metrics.measureCount <= 16 && bps === 4) score += 20;
      if (metrics.measureCount > 16 && (bps === 5 || bps === 6)) score += 16;
      if (metrics.measureCount === 8 && systemCount === 2) score += 12;
      if (metrics.measureCount === 12 && systemCount === 3) score += 16;
      if (metrics.measureCount === 12 && systemCount === 4) score -= 10;
    }

    const estNotesPerSystem = maxBarsInRow * metrics.avgEventsPerBar;
    if (estNotesPerSystem > 54) {
      score -= (estNotesPerSystem - 54) * 1.4;
    }

    if (staffPx < 32) {
      score -= 28 + (32 - staffPx) * 4;
    } else if (staffPx >= 38) {
      score += 4;
    }

    if (score > bestScore) {
      bestScore = score;
      bestLayout = {
        virtualWidth,
        virtualHeight,
        systemCount,
        barsPerSystem: maxBarsInRow,
        systemPitch,
        topMargin,
        leftMargin,
        rightMargin,
        estimatedStaffHeightPx,
        systems,
      };
    }
  }

  if (!bestLayout) {
    const fallbackBps = isDense16ths
      ? Math.min(3, Math.max(1, metrics.measureCount))
      : Math.min(4, Math.max(1, metrics.measureCount));
    const systems = partitionMeasuresBalanced(metrics.measureCount, fallbackBps);
    const systemCount = systems.length;
    const { topMargin, systemPitch, bottomPad } = computeBaseVerticalSpacing(
      systemCount,
      metrics,
      options,
    );
    const virtualWidth = computeMinimumSystemWidth(
      systems,
      metrics,
      options.notationScale,
      effectivePreset,
      leftMargin,
      rightMargin,
    );
    const virtualHeight =
      topMargin +
      Math.max(0, systemCount - 1) * systemPitch +
      VEX_STAVE_TOP_LINE_OFFSET +
      VEX_STAVE_HEIGHT_UNITS +
      bottomPad;
    const finalScale = Math.min(
      containerW / virtualWidth,
      containerH / virtualHeight,
    );
    return {
      virtualWidth,
      virtualHeight,
      systemCount,
      barsPerSystem: fallbackBps,
      systemPitch,
      topMargin,
      leftMargin,
      rightMargin,
      estimatedStaffHeightPx:
        Math.round(VEX_STAVE_HEIGHT_UNITS * finalScale * 10) / 10,
      systems,
    };
  }

  return bestLayout;
}

/* ============================================================================
 * 4. Per-System Bar Width Allocation & Beaming Helpers
 * ========================================================================== */

function computeSystemMeasureWidths(
  measures: Measure[],
  rowIndices: number[],
  usableWidth: number,
  maxBarsInLayout: number,
  headerWidths: number[],
  minNoteWidths: number[],
  totalMeasures: number,
): number[] {
  const count = rowIndices.length;
  if (count === 0) return [];

  // Exact additive minimum width for each bar: headerWidth + preCalculateMinTotalWidth + padding (>= 24px)
  const requiredWidths = rowIndices.map((measureIdx, colIdx) => {
    const isFinalBar = measureIdx === totalMeasures - 1;
    const pad = isFinalBar ? 30 : 24;
    return Math.ceil((headerWidths[colIdx] ?? 6) + (minNoteWidths[colIdx] ?? 60) + pad);
  });

  const sumRequired = requiredWidths.reduce((a, b) => a + b, 0);

  let targetRowWidth = usableWidth;
  if (count < maxBarsInLayout && maxBarsInLayout >= 3) {
    const ratio = (count + 0.35) / maxBarsInLayout;
    targetRowWidth = Math.min(usableWidth, Math.round(usableWidth * ratio));
  }
  targetRowWidth = Math.max(targetRowWidth, sumRequired);

  const surplus = Math.max(0, targetRowWidth - sumRequired);
  const densityWeights = rowIndices.map((measureIdx) =>
    Math.max(2, measures[measureIdx]?.events.length ?? 4),
  );
  const totalWeight = densityWeights.reduce((a, b) => a + b, 0);

  const widths = requiredWidths.map((reqW, colIdx) => {
    const share =
      totalWeight > 0 ? Math.floor((surplus * densityWeights[colIdx]) / totalWeight) : 0;
    return reqW + share;
  });

  const sumWidths = widths.reduce((a, b) => a + b, 0);
  widths[widths.length - 1] += targetRowWidth - sumWidths;

  return widths;
}

function getBeamGroupConfig(
  ts: TimeSignature,
  hasSixteenths: boolean,
): { groupTicks: number; vexGroups: Fraction[] } {
  if (ts.beatValue === 8 && ts.beats % 3 === 0) {
    return {
      groupTicks: 6,
      vexGroups: [new Fraction(3, 8)],
    };
  }
  if (ts.beats === 4 && ts.beatValue === 4 && !hasSixteenths) {
    return {
      groupTicks: 8,
      vexGroups: [new Fraction(2, 4)],
    };
  }
  return {
    groupTicks: 4,
    vexGroups: [new Fraction(1, 4)],
  };
}

/**
 * Generates beat-aligned VexFlow beams that strictly honor `event.breakBeam`
 * and never beam across beat-group boundaries (e.g., beats 2–3 in 4/4) or rests.
 */
function buildMeasureBeams(
  events: VoiceEvent[],
  notes: StaveNote[],
  timeSignature: TimeSignature,
): Beam[] {
  const hasSixteenths = events.some((e) => !e.isRest && e.duration === '16');
  const { groupTicks, vexGroups } = getBeamGroupConfig(
    timeSignature,
    hasSixteenths,
  );

  const beams: Beam[] = [];
  let currentRun: StaveNote[] = [];
  let currentGroupIdx = -1;
  let tickCursor = 0;

  const flushRun = () => {
    if (currentRun.length >= 2) {
      try {
        const generated = Beam.generateBeams(currentRun, {
          groups: vexGroups,
          beam_rests: false,
          maintain_stem_directions: false,
        });
        beams.push(...generated);
      } catch {
        // Fallback: safe un-beamed flags if VexFlow rejects an unusual run
      }
    }
    currentRun = [];
    currentGroupIdx = -1;
  };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const note = notes[i];
    const ticks = durationToSixteenthTicks(ev.duration, ev.dotted);
    const groupIdx = Math.floor(tickCursor / groupTicks);
    const isBeamable =
      !ev.isRest && (ev.duration === '8' || ev.duration === '16');

    if (!isBeamable) {
      flushRun();
      tickCursor += ticks;
      continue;
    }

    if (
      ev.breakBeam ||
      (currentGroupIdx !== -1 && groupIdx !== currentGroupIdx)
    ) {
      flushRun();
    }

    currentRun.push(note);
    currentGroupIdx = groupIdx;
    tickCursor += ticks;

    if (tickCursor % groupTicks === 0) {
      flushRun();
    }
  }

  flushRun();
  return beams;
}

/* ============================================================================
 * 5. Note-Side Articulations, Dynamics & Post-Layout Above-Staff Stacker
 * ========================================================================== */

interface FingeringTracker {
  prevString: string | null;
  prevMidi: number | null;
  currentPosition: number | null;
  hasSeenFirstNote: boolean;
}

function shouldDisplaySingleFingering(
  _etude: Etude,
  event: VoiceEvent,
  _measureIndex: number,
  _eventIndex: number,
  _isFirstOnSystem: boolean,
  _avgEventsPerBar: number,
  tracker: FingeringTracker,
): boolean {
  const pitch = event.pitches[0];
  if (!pitch) return false;

  // 1. Explicit printed fingering from original score / edition
  if (pitch.explicitFingering) {
    return true;
  }

  // 2. Explicit shift, extension, or crossed finger
  if (
    event.shift ||
    pitch.shiftFromFinger !== undefined ||
    pitch.extension !== undefined ||
    pitch.crossed
  ) {
    return true;
  }

  // 3. Position change (shifting up or down) or explicit string directive (e.g. sul G)
  const isPositionShift =
    event.position !== undefined &&
    ((tracker.currentPosition !== null && event.position !== tracker.currentPosition) ||
      (tracker.currentPosition === null && event.position > 1));
  if ((isPositionShift && pitch.finger !== 0) || Boolean(event.stringDirective)) {
    return true;
  }

  // 4. Opening note only when starting above 1st position
  if (!tracker.hasSeenFirstNote && event.position !== undefined && event.position > 1) {
    return true;
  }

  // 5. True bariolage 0/4 unison alternation on the exact same pitch across adjacent strings
  if (
    (pitch.finger === 0 || pitch.finger === 4) &&
    tracker.prevMidi === pitch.midi &&
    tracker.prevString !== null &&
    tracker.prevString !== pitch.string
  ) {
    return true;
  }

  return false;
}

function shouldDisplayDoubleStopFingering(
  etude: Etude,
  event: VoiceEvent,
  sortedPitches: PitchSpec[],
  tracker: FingeringTracker,
): boolean {
  if (
    event.shift ||
    Boolean(event.crossingType) ||
    Boolean(event.stringDirective) ||
    sortedPitches.some(
      (p) =>
        Boolean(p.explicitFingering) ||
        p.shiftFromFinger !== undefined ||
        p.extension !== undefined ||
        Boolean(p.crossed),
    )
  ) {
    return true;
  }

  const allOpen = sortedPitches.every((p) => p.finger === 0);
  const isPositionShift =
    event.position !== undefined &&
    ((tracker.currentPosition !== null && event.position !== tracker.currentPosition) ||
      (tracker.currentPosition === null && event.position > 1));
  if (isPositionShift && !allOpen) {
    return true;
  }

  if (!tracker.hasSeenFirstNote && !allOpen && !etude.id.startsWith('ref_')) {
    return true;
  }

  return false;
}

/**
 * Attaches note-side articulations (Layer A1/B1, excluding fermata which is drawn
 * collision-free post-layout above high chord pitches).
 *
 * Below-staff dynamics & expression text are drawn post-layout AFTER measuring
 * actual rendered note/accidental/stem/beam/articulation bounds so they NEVER
 * collide with low notes (e.g. F#4 + cresc.).
 *
 * Returns whether an ABOVE-staff VexFlow articulation was attached (so our post-layout
 * stacker reserves exact headroom above it even if SVG bounds are unavailable).
 */
function attachPreFormatModifiers(
  note: StaveNote,
  event: VoiceEvent,
  ink: ThemeInkPalette,
): { hasAboveArticulation: boolean; aboveArticulationHeight: number } {
  let hasAboveArticulation = false;
  let aboveArticulationHeight = 0;

  if (event.isRest || event.pitches.length === 0) {
    return { hasAboveArticulation, aboveArticulationHeight };
  }

  const stemDir = note.hasStem() ? note.getStemDirection() : 1; // 1 = UP, -1 = DOWN
  const topPitchIdx = Math.max(0, event.pitches.length - 1);

  const noteheadSide =
    event.duration === 'w'
      ? Modifier.Position.ABOVE
      : stemDir === 1
        ? Modifier.Position.BELOW
        : Modifier.Position.ABOVE;

  // Layer A1 / B1: Note-side Articulation (fermata is rendered post-layout so it never hits high chord noteheads)
  if (event.articulation && event.articulation !== 'fermata') {
    const code = ARTICULATION_CODE_MAP[event.articulation];
    if (code) {
      const art = new Articulation(code);
      const alwaysAbove =
        event.articulation === 'martele' || event.articulation === 'harmonic';
      const pos = alwaysAbove ? Modifier.Position.ABOVE : noteheadSide;
      art.setPosition(pos);
      art.setStyle({ fillStyle: ink.primary, strokeStyle: ink.primary });
      // Attach ABOVE articulations to topPitchIdx (highest notehead in a chord), BELOW to index 0
      note.addModifier(
        art,
        pos === Modifier.Position.ABOVE ? topPitchIdx : 0,
      );

      if (pos === Modifier.Position.ABOVE) {
        hasAboveArticulation = true;
        aboveArticulationHeight =
          event.articulation === 'martele' ||
          event.articulation === 'accent' ||
          event.articulation === 'harmonic' ||
          event.articulation === 'spiccato'
            ? 24
            : 18;
      }
    }
  }

  return { hasAboveArticulation, aboveArticulationHeight };
}

interface SvgBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Safely measures the exact rendered SVG bounding box of an element in viewBox
 * coordinates. Prefers native `getBBox()` in browsers and falls back to parsing
 * `<path>`, `<rect>`, and `<line>` geometry so `jsdom` tests get identical bounds.
 */
function measureSvgElementBounds(el: Element | null | undefined): SvgBounds | null {
  if (!el) return null;

  try {
    const gfx = el as SVGGraphicsElement;
    if (typeof gfx.getBBox === 'function') {
      const box = gfx.getBBox();
      if (
        Number.isFinite(box.x) &&
        Number.isFinite(box.y) &&
        (box.width > 0 || box.height > 0)
      ) {
        return {
          minX: box.x,
          maxX: box.x + box.width,
          minY: box.y,
          maxY: box.y + box.height,
        };
      }
    }
  } catch {
    // jsdom or detached SVG: fall back to geometry coordinate parser below
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const includePoint = (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };

  const visitElement = (node: Element) => {
    const tag = node.tagName.toLowerCase();
    if (tag === 'path') {
      const d = node.getAttribute('d') ?? '';
      const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
      if (tokens) {
        let cmd = '';
        let i = 0;
        let curX = 0;
        let curY = 0;
        while (i < tokens.length) {
          const tok = tokens[i];
          if (/^[A-Za-z]$/.test(tok)) {
            cmd = tok;
            i++;
            continue;
          }
          if (cmd === 'M' || cmd === 'L' || cmd === 'T') {
            curX = Number(tokens[i]);
            curY = Number(tokens[i + 1]);
            includePoint(curX, curY);
            i += 2;
          } else if (cmd === 'm' || cmd === 'l' || cmd === 't') {
            curX += Number(tokens[i]);
            curY += Number(tokens[i + 1]);
            includePoint(curX, curY);
            i += 2;
          } else if (cmd === 'H') {
            curX = Number(tokens[i]);
            includePoint(curX, curY);
            i += 1;
          } else if (cmd === 'h') {
            curX += Number(tokens[i]);
            includePoint(curX, curY);
            i += 1;
          } else if (cmd === 'V') {
            curY = Number(tokens[i]);
            includePoint(curX, curY);
            i += 1;
          } else if (cmd === 'v') {
            curY += Number(tokens[i]);
            includePoint(curX, curY);
            i += 1;
          } else if (cmd === 'C') {
            includePoint(Number(tokens[i]), Number(tokens[i + 1]));
            includePoint(Number(tokens[i + 2]), Number(tokens[i + 3]));
            curX = Number(tokens[i + 4]);
            curY = Number(tokens[i + 5]);
            includePoint(curX, curY);
            i += 6;
          } else if (cmd === 'c') {
            includePoint(curX + Number(tokens[i]), curY + Number(tokens[i + 1]));
            includePoint(curX + Number(tokens[i + 2]), curY + Number(tokens[i + 3]));
            curX += Number(tokens[i + 4]);
            curY += Number(tokens[i + 5]);
            includePoint(curX, curY);
            i += 6;
          } else if (cmd === 'Q' || cmd === 'S') {
            includePoint(Number(tokens[i]), Number(tokens[i + 1]));
            curX = Number(tokens[i + 2]);
            curY = Number(tokens[i + 3]);
            includePoint(curX, curY);
            i += 4;
          } else if (cmd === 'q' || cmd === 's') {
            includePoint(curX + Number(tokens[i]), curY + Number(tokens[i + 1]));
            curX += Number(tokens[i + 2]);
            curY += Number(tokens[i + 3]);
            includePoint(curX, curY);
            i += 4;
          } else {
            i++;
          }
        }
      }
    } else if (tag === 'rect') {
      const x = Number(node.getAttribute('x') ?? 0);
      const y = Number(node.getAttribute('y') ?? 0);
      const w = Number(node.getAttribute('width') ?? 0);
      const h = Number(node.getAttribute('height') ?? 0);
      includePoint(x, y);
      includePoint(x + w, y + h);
    } else if (tag === 'line') {
      includePoint(
        Number(node.getAttribute('x1') ?? 0),
        Number(node.getAttribute('y1') ?? 0),
      );
      includePoint(
        Number(node.getAttribute('x2') ?? 0),
        Number(node.getAttribute('y2') ?? 0),
      );
    }
  };

  visitElement(el);
  const descendants = el.querySelectorAll('path, rect, line');
  descendants.forEach(visitElement);

  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return null;
  return { minX, maxX, minY, maxY };
}

/**
 * Resolves a VexFlow element's rendered `<g>` inside `svg`, falling back to
 * `svg.querySelector('[id="vf-..."]')` when the container is detached from `document.body`
 * (e.g. offscreen React renders or jsdom unit tests where `document.getElementById` returns null).
 */
function resolveVexSvgElement(
  item: {
    getSVGElement?: () => Element | null | undefined;
    getAttribute?: (name: string) => unknown;
  },
  svg: SVGSVGElement,
): Element | null {
  try {
    const direct = item.getSVGElement?.();
    if (direct) return direct;
  } catch {
    // ignore
  }
  try {
    const rawId = item.getAttribute?.('id');
    if (typeof rawId === 'string' && rawId.length > 0) {
      const prefixed = rawId.startsWith('vf-') ? rawId : `vf-${rawId}`;
      return svg.querySelector(`[id="${prefixed}"]`);
    }
  } catch {
    // ignore
  }
  return null;
}

function getNoteCenterX(note: StaveNote, pitchIndex: number): number {
  try {
    return note.getModifierStartXY(Modifier.Position.ABOVE, pitchIndex).x;
  } catch {
    return note.getAbsoluteX() + 5;
  }
}

function noteHasAccidental(note: StaveNote): boolean {
  return note
    .getModifiers()
    .some((m) => m.getCategory() === Accidental.CATEGORY);
}

function appendSvgText(
  parent: SVGGElement,
  doc: Document,
  text: string,
  x: number,
  y: number,
  opts: {
    fill: string;
    fontFamily: string;
    fontSize: number;
    fontWeight?: string;
    fontStyle?: string;
    anchor?: 'start' | 'middle' | 'end';
    className?: string;
  },
): void {
  const el = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
  el.setAttribute('x', String(Math.round(x * 10) / 10));
  el.setAttribute('y', String(Math.round(y * 10) / 10));
  el.setAttribute('fill', opts.fill);
  el.setAttribute('stroke', 'none');
  el.setAttribute('font-family', opts.fontFamily);
  el.setAttribute('font-size', String(opts.fontSize));
  if (opts.fontWeight) el.setAttribute('font-weight', opts.fontWeight);
  if (opts.fontStyle) el.setAttribute('font-style', opts.fontStyle);
  el.setAttribute('text-anchor', opts.anchor ?? 'middle');
  if (opts.className) el.setAttribute('class', opts.className);
  el.textContent = text;
  parent.appendChild(el);
}

/* ============================================================================
 * 6. Reflow-Safe Cross-System Slurs & Hairpins (With Exact Slur Ceiling Map)
 * ========================================================================== */

interface RenderedMeasureNotes {
  systemIndex: number;
  stave: Stave;
  notes: StaveNote[];
  events: VoiceEvent[];
  aboveArtHeightByEvent: number[];
  beams: Beam[];
}

function findFirstNonRestNote(
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  measureIndices: number[],
  fromMeasureIdx: number,
  fromEventIdx: number,
): { note: StaveNote; measureIdx: number; eventIdx: number } | null {
  for (const mIdx of measureIndices) {
    if (mIdx < fromMeasureIdx) continue;
    const entry = renderedByMeasure.get(mIdx);
    if (!entry) continue;
    const startE = mIdx === fromMeasureIdx ? fromEventIdx : 0;
    for (let e = startE; e < entry.notes.length; e++) {
      if (!entry.events[e]?.isRest) {
        return { note: entry.notes[e], measureIdx: mIdx, eventIdx: e };
      }
    }
  }
  return null;
}

function findLastNonRestNote(
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  measureIndices: number[],
  toMeasureIdx: number,
  toEventIdx: number,
): { note: StaveNote; measureIdx: number; eventIdx: number } | null {
  for (let i = measureIndices.length - 1; i >= 0; i--) {
    const mIdx = measureIndices[i];
    if (mIdx > toMeasureIdx) continue;
    const entry = renderedByMeasure.get(mIdx);
    if (!entry) continue;
    const endE =
      mIdx === toMeasureIdx
        ? Math.min(toEventIdx, entry.notes.length - 1)
        : entry.notes.length - 1;
    for (let e = endE; e >= 0; e--) {
      if (!entry.events[e]?.isRest) {
        return { note: entry.notes[e], measureIdx: mIdx, eventIdx: e };
      }
    }
  }
  return null;
}

interface SlurSegmentNotes {
  measureIdx: number;
  eventIdx: number;
  note: StaveNote;
  event: VoiceEvent;
}

function collectSystemNotesInSpan(
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  rowMeasures: number[],
  startM: number,
  startE: number,
  endM: number,
  endE: number,
): SlurSegmentNotes[] {
  const result: SlurSegmentNotes[] = [];
  for (const mIdx of rowMeasures) {
    if (mIdx < startM || mIdx > endM) continue;
    const entry = renderedByMeasure.get(mIdx);
    if (!entry) continue;
    const eFrom = mIdx === startM ? startE : 0;
    const eTo = mIdx === endM ? Math.min(endE, entry.notes.length - 1) : entry.notes.length - 1;
    for (let e = eFrom; e <= eTo; e++) {
      if (!entry.events[e]?.isRest) {
        result.push({
          measureIdx: mIdx,
          eventIdx: e,
          note: entry.notes[e],
          event: entry.events[e],
        });
      }
    }
  }
  return result;
}

function drawSafeCurve(
  fromNote: StaveNote | undefined,
  toNote: StaveNote | undefined,
  coveredNotes: SlurSegmentNotes[],
  explicitInvert: boolean | undefined,
  slurCeilingByNote: Map<string, number>,
  belowSlurObstacles: SvgBounds[] | undefined,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  if (!fromNote && !toNote) return;

  try {
    // 1. Determine consistent slur side (-1 = ABOVE, +1 = BELOW)
    // Henle rule: all stems UP -> BELOW (notehead side); all stems DOWN -> ABOVE (notehead side);
    // mixed stems -> ABOVE cleanly over all stems/noteheads (never a diagonal ski-jump!).
    const stemDirs = coveredNotes.map((item) =>
      item.note.hasStem() ? item.note.getStemDirection() : 1,
    );
    const hasUp = stemDirs.includes(1);
    const hasDown = stemDirs.includes(-1);

    let side: -1 | 1;
    if (explicitInvert !== undefined) {
      const refStem = toNote
        ? toNote.getStemDirection()
        : fromNote!.getStemDirection();
      side = refStem * (explicitInvert ? -1 : 1) < 0 ? -1 : 1;
    } else if (hasUp && !hasDown) {
      side = 1; // all stems UP -> slur BELOW noteheads
    } else {
      side = -1; // all stems DOWN or mixed -> slur ABOVE
    }

    // 2. Compute clean horizontal anchors centered over/under noteheads (not tight tie edges!)
    const fromEvent = coveredNotes[0]?.event;
    const toEvent = coveredNotes[coveredNotes.length - 1]?.event;
    const fromPitchIdx =
      side < 0 ? Math.max(0, (fromEvent?.pitches.length ?? 1) - 1) : 0;
    const toPitchIdx =
      side < 0 ? Math.max(0, (toEvent?.pitches.length ?? 1) - 1) : 0;

    let x0 = fromNote
      ? getNoteCenterX(fromNote, fromPitchIdx)
      : toNote!.checkStave().getTieStartX();
    let x1 = toNote
      ? getNoteCenterX(toNote, toPitchIdx)
      : fromNote!.checkStave().getTieEndX();

    // Subtle inward inset on longer spans so tips sit gracefully near notehead centers
    const rawSpanX = x1 - x0;
    if (rawSpanX > 36) {
      if (fromNote) x0 += 2;
      if (toNote) x1 -= 2;
    }
    const spanX = Math.max(10, x1 - x0);
    if (x1 <= x0 + 4) {
      x1 = x0 + spanX;
    }

    // 3. Compute clean endpoint Y coordinates with strict slope capping
    const getEndpointY = (note: StaveNote): number => {
      const ys = note.getYs();
      const topHeadY = Math.min(...ys);
      const bottomHeadY = Math.max(...ys);
      if (side < 0) {
        const stemUp = note.hasStem() && note.getStemDirection() === 1;
        if (stemUp) {
          const stemTop = Math.min(note.getStemExtents().topY, topHeadY - 12);
          return stemTop - 5;
        }
        return topHeadY - 8;
      } else {
        const stemDown = note.hasStem() && note.getStemDirection() === -1;
        if (stemDown) {
          const stemBot = Math.max(note.getStemExtents().baseY, bottomHeadY + 12);
          return stemBot + 5;
        }
        return bottomHeadY + 8.5;
      }
    };

    let y0 = fromNote ? getEndpointY(fromNote) : getEndpointY(toNote!);
    let y1 = toNote ? getEndpointY(toNote) : getEndpointY(fromNote!);

    // Cap endpoint slope so slurs never become steep crooked hockey sticks
    const maxDeltaY = Math.min(20, spanX * 0.28);
    if (Math.abs(y1 - y0) > maxDeltaY) {
      if (side < 0) {
        // Above: lift the lower (larger Y) endpoint up toward the higher (smaller Y) endpoint
        if (y0 > y1) y0 = y1 + maxDeltaY;
        else y1 = y0 + maxDeltaY;
      } else {
        // Below: lower the higher (smaller Y) endpoint down toward the lower (larger Y) endpoint
        if (y0 < y1) y0 = y1 - maxDeltaY;
        else y1 = y0 - maxDeltaY;
      }
    }

    // 4. Proportional arch height (sleek, never ballooned!) & tapered half-thickness
    const halfThick = Math.min(1.35, Math.max(0.95, 0.92 + spanX * 0.003));
    let arch = Math.min(14.5, Math.max(5.5, 4.2 + spanX * 0.08));
    const maxArch = Math.min(18.5, Math.max(7.5, spanX * 0.22));

    // 5. Obstacle-aware clearance against the INNER curve edge (lift whole slur + gently deepen arch)
    if (coveredNotes.length >= 2) {
      let maxDeficit = 0;
      let interiorDeficit = 0;

      for (let i = 0; i < coveredNotes.length; i++) {
        const item = coveredNotes[i];
        const isInterior = i > 0 && i < coveredNotes.length - 1;
        const ys = item.note.getYs();
        const nx = getNoteCenterX(
          item.note,
          side < 0 ? Math.max(0, item.event.pitches.length - 1) : 0,
        );
        const t = Math.max(0, Math.min(1, (nx - x0) / spanX));
        const linearY = y0 * (1 - t) + y1 * t;
        // Cubic Bezier height contribution at parameter t (control points at 0.22 & 0.78)
        const bezierWeight = 3 * t * (1 - t);
        const innerOffset = Math.max(2.2, arch - halfThick);
        const curveY = linearY + side * bezierWeight * innerOffset;

        if (side < 0) {
          const stemUp =
            item.note.hasStem() && item.note.getStemDirection() === 1;
          const topHeadY = Math.min(...ys);
          let obstacleY = stemUp
            ? Math.min(item.note.getStemExtents().topY - 4, topHeadY - 8)
            : topHeadY - 7;
          if (noteHasAccidental(item.note) && isInterior) {
            obstacleY -= 6;
          }
          const deficit = curveY - obstacleY;
          if (deficit > 0) {
            maxDeficit = Math.max(maxDeficit, deficit);
            if (isInterior) interiorDeficit = Math.max(interiorDeficit, deficit);
          }
        } else {
          const stemDown =
            item.note.hasStem() && item.note.getStemDirection() === -1;
          const bottomHeadY = Math.max(...ys);
          const obstacleY = stemDown
            ? Math.max(item.note.getStemExtents().baseY + 4, bottomHeadY + 8)
            : bottomHeadY + 7.5;
          const deficit = obstacleY - curveY;
          if (deficit > 0) {
            maxDeficit = Math.max(maxDeficit, deficit);
            if (isInterior) interiorDeficit = Math.max(interiorDeficit, deficit);
          }
        }
      }

      if (maxDeficit > 0) {
        const archAdd = Math.min(maxArch - arch, interiorDeficit * 0.45);
        arch += Math.max(0, archAdd);
        const shiftLift = Math.min(18, Math.max(0, maxDeficit - archAdd * 0.75) + 1.5);
        y0 += side * shiftLift;
        y1 += side * shiftLift;
      }
    }

    // 6. Render calligraphic tapered cubic-Bezier lens directly as crisp SVG <path>
    const dx = x1 - x0;
    const dy = y1 - y0;
    const chordLen = Math.max(1, Math.hypot(dx, dy));
    // Unit normal pointing in `side` direction (-1 = upward/negative Y, +1 = downward/positive Y)
    const normX = side < 0 ? dy / chordLen : -dy / chordLen;
    const normY = side < 0 ? -dx / chordLen : dx / chordLen;

    const inset = spanX < 28 ? 0.24 : 0.21;
    const bx1 = x0 + dx * inset;
    const by1 = y0 + dy * inset;
    const bx2 = x0 + dx * (1 - inset);
    const by2 = y0 + dy * (1 - inset);

    // Tapered thickness: razor-thin tips swelling smoothly to 2.1–2.7px at center
    const outerArch = arch + halfThick;
    const innerArch = Math.max(2.2, arch - halfThick);

    const ox1 = bx1 + normX * outerArch;
    const oy1 = by1 + normY * outerArch;
    const ox2 = bx2 + normX * outerArch;
    const oy2 = by2 + normY * outerArch;

    const ix1 = bx1 + normX * innerArch;
    const iy1 = by1 + normY * innerArch;
    const ix2 = bx2 + normX * innerArch;
    const iy2 = by2 + normY * innerArch;

    const svgGroup = (context as unknown as { svg?: SVGSVGElement }).svg;
    if (svgGroup) {
      const pathEl = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'path',
      );
      const d = [
        `M ${x0.toFixed(2)} ${y0.toFixed(2)}`,
        `C ${ox1.toFixed(2)} ${oy1.toFixed(2)}, ${ox2.toFixed(2)} ${oy2.toFixed(2)}, ${x1.toFixed(2)} ${y1.toFixed(2)}`,
        `C ${ix2.toFixed(2)} ${iy2.toFixed(2)}, ${ix1.toFixed(2)} ${iy1.toFixed(2)}, ${x0.toFixed(2)} ${y0.toFixed(2)}`,
        'Z',
      ].join(' ');
      pathEl.setAttribute('d', d);
      pathEl.setAttribute('fill', ink.primary);
      pathEl.setAttribute('stroke', ink.primary);
      pathEl.setAttribute('stroke-width', '0.35');
      pathEl.setAttribute('stroke-linejoin', 'round');
      pathEl.setAttribute('class', 'vf-slur-curve');
      svgGroup.appendChild(pathEl);
    }

    // 7. Record exact slur ceiling Y above staff (fingerings) & floor bounds below staff (dynamics/hairpins)
    if (side < 0) {
      for (const item of coveredNotes) {
        const nx = getNoteCenterX(
          item.note,
          Math.max(0, item.event.pitches.length - 1),
        );
        const t = Math.max(0, Math.min(1, (nx - x0) / spanX));
        const oneMinusT = 1 - t;
        // Exact outer cubic Bezier Y at parameter t:
        const bezierY =
          oneMinusT * oneMinusT * oneMinusT * y0 +
          3 * oneMinusT * oneMinusT * t * oy1 +
          3 * oneMinusT * t * t * oy2 +
          t * t * t * y1;
        const ceilingY = bezierY - 5;

        const key = noteCoordKey(item.measureIdx, item.eventIdx);
        const prev = slurCeilingByNote.get(key);
        slurCeilingByNote.set(
          key,
          prev !== undefined ? Math.min(prev, ceilingY) : ceilingY,
        );
      }
    } else if (belowSlurObstacles) {
      let maxOuterY = Math.max(y0, y1);
      for (let i = 1; i < 10; i++) {
        const t = i / 10;
        const oneMinusT = 1 - t;
        const bezierY =
          oneMinusT * oneMinusT * oneMinusT * y0 +
          3 * oneMinusT * oneMinusT * t * oy1 +
          3 * oneMinusT * t * t * oy2 +
          t * t * t * y1;
        if (bezierY > maxOuterY) maxOuterY = bezierY;
      }
      belowSlurObstacles.push({
        minX: Math.min(x0, x1),
        maxX: Math.max(x0, x1),
        minY: Math.min(y0, y1),
        maxY: maxOuterY + 2,
      });
    }
  } catch {
    // Gracefully skip any malformed curve without crashing score render
  }
}

function drawReflowSafeSlurs(
  slurs: SlurSpan[],
  systems: number[][],
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  slurCeilingByNote: Map<string, number>,
  belowSlurObstaclesBySystem: Map<number, SvgBounds[]>,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  const getBelowBucket = (sysIdx: number): SvgBounds[] => {
    let bucket = belowSlurObstaclesBySystem.get(sysIdx);
    if (!bucket) {
      bucket = [];
      belowSlurObstaclesBySystem.set(sysIdx, bucket);
    }
    return bucket;
  };

  for (const slur of slurs) {
    const startEntry = renderedByMeasure.get(slur.startMeasure);
    const endEntry = renderedByMeasure.get(slur.endMeasure);
    if (!startEntry || !endEntry) continue;
    if (
      slur.startMeasure > slur.endMeasure ||
      (slur.startMeasure === slur.endMeasure &&
        slur.startEvent >= slur.endEvent)
    ) {
      continue;
    }

    const startNote = startEntry.notes[slur.startEvent];
    const endNote = endEntry.notes[slur.endEvent];
    if (!startNote || !endNote) continue;
    if (
      startEntry.events[slur.startEvent]?.isRest ||
      endEntry.events[slur.endEvent]?.isRest
    ) {
      continue;
    }

    const startSys = startEntry.systemIndex;
    const endSys = endEntry.systemIndex;

    if (startSys === endSys) {
      const covered = collectSystemNotesInSpan(
        renderedByMeasure,
        systems[startSys],
        slur.startMeasure,
        slur.startEvent,
        slur.endMeasure,
        slur.endEvent,
      );
      drawSafeCurve(
        startNote,
        endNote,
        covered,
        slur.invert,
        slurCeilingByNote,
        getBelowBucket(startSys),
        context,
        ink,
      );
      continue;
    }

    // Cross-system slur: split cleanly at system boundaries!
    for (let sys = startSys; sys <= endSys; sys++) {
      const rowMeasures = systems[sys];
      if (!rowMeasures || rowMeasures.length === 0) continue;

      if (sys === startSys) {
        const lastInRow = findLastNonRestNote(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[rowMeasures.length - 1],
          999,
        );
        const covered = collectSystemNotesInSpan(
          renderedByMeasure,
          rowMeasures,
          slur.startMeasure,
          slur.startEvent,
          rowMeasures[rowMeasures.length - 1],
          999,
        );
        if (lastInRow && lastInRow.note !== startNote) {
          drawSafeCurve(
            startNote,
            lastInRow.note,
            covered,
            slur.invert,
            slurCeilingByNote,
            getBelowBucket(sys),
            context,
            ink,
          );
        } else {
          drawSafeCurve(
            startNote,
            undefined,
            covered,
            slur.invert,
            slurCeilingByNote,
            getBelowBucket(sys),
            context,
            ink,
          );
        }
      } else if (sys === endSys) {
        const firstInRow = findFirstNonRestNote(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[0],
          0,
        );
        const covered = collectSystemNotesInSpan(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[0],
          0,
          slur.endMeasure,
          slur.endEvent,
        );
        if (firstInRow && firstInRow.note !== endNote) {
          drawSafeCurve(
            firstInRow.note,
            endNote,
            covered,
            slur.invert,
            slurCeilingByNote,
            getBelowBucket(sys),
            context,
            ink,
          );
        } else {
          drawSafeCurve(
            undefined,
            endNote,
            covered,
            slur.invert,
            slurCeilingByNote,
            getBelowBucket(sys),
            context,
            ink,
          );
        }
      } else {
        const firstInRow = findFirstNonRestNote(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[0],
          0,
        );
        const lastInRow = findLastNonRestNote(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[rowMeasures.length - 1],
          999,
        );
        const covered = collectSystemNotesInSpan(
          renderedByMeasure,
          rowMeasures,
          rowMeasures[0],
          0,
          rowMeasures[rowMeasures.length - 1],
          999,
        );
        if (firstInRow && lastInRow && firstInRow.note !== lastInRow.note) {
          drawSafeCurve(
            firstInRow.note,
            lastInRow.note,
            covered,
            slur.invert,
            slurCeilingByNote,
            getBelowBucket(sys),
            context,
            ink,
          );
        }
      }
    }
  }
}

function drawTaperedTieArc(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  side: -1 | 1,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  const svgGroup = (context as unknown as { svg?: SVGSVGElement }).svg;
  if (!svgGroup) return;

  const spanX = Math.max(8, x1 - x0);
  const arch = Math.min(11, Math.max(5.5, spanX * 0.16));
  const thickness = 1.65;

  const cp1x = x0 + spanX * 0.28;
  const cp2x = x0 + spanX * 0.72;
  const baseMidY = (y0 + y1) / 2;
  const oy = baseMidY + side * arch;
  const iy = oy - side * thickness;

  const gEl = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  gEl.setAttribute('class', 'vf-pitch-tie');

  const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const d = [
    `M ${x0.toFixed(2)} ${y0.toFixed(2)}`,
    `C ${cp1x.toFixed(2)} ${oy.toFixed(2)}, ${cp2x.toFixed(2)} ${oy.toFixed(2)}, ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `C ${cp2x.toFixed(2)} ${iy.toFixed(2)}, ${cp1x.toFixed(2)} ${iy.toFixed(2)}, ${x0.toFixed(2)} ${y0.toFixed(2)}`,
    'Z',
  ].join(' ');
  pathEl.setAttribute('d', d);
  pathEl.setAttribute('fill', ink.primary);
  pathEl.setAttribute('stroke', ink.primary);
  pathEl.setAttribute('stroke-width', '0.35');
  pathEl.setAttribute('stroke-linejoin', 'round');
  pathEl.setAttribute('class', 'vf-tie-curve');

  gEl.appendChild(pathEl);
  svgGroup.appendChild(gEl);
}

/**
 * Draws per-pitch ties (`PitchSpec.tieToNext`) across consecutive events, barlines,
 * and system breaks—enabling authentic Enrico Polo oblique held-anchor tones and
 * prepared suspensions inside clean single-voice engraving.
 */
function drawReflowSafeTies(
  etude: Etude,
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  slurCeilingByNote: Map<string, number>,
  belowSlurObstaclesBySystem: Map<number, SvgBounds[]>,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  const flat: Array<{
    measureIdx: number;
    eventIdx: number;
    entry: RenderedMeasureNotes;
    note: StaveNote;
    event: VoiceEvent;
    sortedPitches: PitchSpec[];
  }> = [];

  for (let mIdx = 0; mIdx < etude.measures.length; mIdx++) {
    const entry = renderedByMeasure.get(mIdx);
    if (!entry) continue;
    for (let eIdx = 0; eIdx < entry.events.length; eIdx++) {
      const ev = entry.events[eIdx];
      const note = entry.notes[eIdx];
      if (!ev || !note) continue;
      const sortedPitches =
        !ev.isRest && ev.pitches.length > 0
          ? [...ev.pitches].sort((a, b) => a.midi - b.midi)
          : [];
      flat.push({ measureIdx: mIdx, eventIdx: eIdx, entry, note, event: ev, sortedPitches });
    }
  }

  const recordTieBounds = (
    sysIdx: number,
    measureIdx: number,
    eventIdx: number,
    x0: number,
    x1: number,
    y: number,
    side: -1 | 1,
  ) => {
    if (side < 0) {
      const key = noteCoordKey(measureIdx, eventIdx);
      const prev = slurCeilingByNote.get(key);
      const ceilY = y - 10;
      slurCeilingByNote.set(key, prev !== undefined ? Math.min(prev, ceilY) : ceilY);
    } else {
      let bucket = belowSlurObstaclesBySystem.get(sysIdx);
      if (!bucket) {
        bucket = [];
        belowSlurObstaclesBySystem.set(sysIdx, bucket);
      }
      bucket.push({ minX: x0, maxX: x1, minY: y, maxY: y + 10 });
    }
  };

  for (let i = 0; i + 1 < flat.length; i++) {
    const cur = flat[i];
    const next = flat[i + 1];
    if (cur.event.isRest || next.event.isRest) continue;
    if (cur.sortedPitches.length === 0 || next.sortedPitches.length === 0) continue;

    const curYs = cur.note.getYs();
    const nextYs = next.note.getYs();

    for (let k = 0; k < cur.sortedPitches.length; k++) {
      const pitch = cur.sortedPitches[k];
      if (!pitch.tieToNext) continue;

      const nextK = next.sortedPitches.findIndex((np) => np.midi === pitch.midi);
      if (nextK === -1) continue;

      const startYBase = curYs[k] ?? curYs[0];
      const endYBase = nextYs[nextK] ?? nextYs[0];
      if (!Number.isFinite(startYBase) || !Number.isFinite(endYBase)) continue;

      // Gould standard: in 2-note dyads, lower pitch arches below (+1), upper pitch arches above (-1)
      let side: -1 | 1;
      if (cur.sortedPitches.length >= 2) {
        side = k === 0 ? 1 : -1;
      } else {
        const stemDir = cur.note.getStemDirection();
        side = stemDir === 1 ? 1 : -1;
      }

      const startX = getNoteCenterX(cur.note, k) + 6;
      const endX = getNoteCenterX(next.note, nextK) - 6;
      const y0 = startYBase + side * 4.5;
      const y1 = endYBase + side * 4.5;

      try {
        if (cur.entry.systemIndex === next.entry.systemIndex) {
          if (endX > startX + 4) {
            drawTaperedTieArc(startX, y0, endX, y1, side, context, ink);
            recordTieBounds(cur.entry.systemIndex, cur.measureIdx, cur.eventIdx, startX, endX, y0, side);
            recordTieBounds(next.entry.systemIndex, next.measureIdx, next.eventIdx, startX, endX, y1, side);
          }
        } else {
          // Cross-system tie: outgoing stub at end of line + incoming stub at start of next line
          const stubEndX = Math.max(startX + 14, cur.entry.stave.getX() + cur.entry.stave.getWidth() - 3);
          drawTaperedTieArc(startX, y0, stubEndX, y0, side, context, ink);
          recordTieBounds(cur.entry.systemIndex, cur.measureIdx, cur.eventIdx, startX, stubEndX, y0, side);

          const stubStartX = Math.min(endX - 14, next.entry.stave.getNoteStartX() - 4);
          drawTaperedTieArc(stubStartX, y1, endX, y1, side, context, ink);
          recordTieBounds(next.entry.systemIndex, next.measureIdx, next.eventIdx, stubStartX, endX, y1, side);
        }
      } catch {
        // Gracefully skip malformed tie without interrupting engraving
      }
    }
  }
}

function drawSafeHairpinSegment(
  firstNote: StaveNote,
  lastNote: StaveNote,
  type: 'cresc' | 'decresc',
  yShift: number,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  try {
    const startXY = firstNote.getModifierStartXY(Modifier.Position.BELOW, 0);
    const endXY = lastNote.getModifierStartXY(Modifier.Position.BELOW, 0);
    const spanPx = endXY.x - startXY.x;

    // Never draw a tiny degenerate 1-note stub
    if (firstNote === lastNote || spanPx < 22) {
      return;
    }

    const hairpin = new StaveHairpin(
      { first_note: firstNote, last_note: lastNote },
      type === 'cresc' ? StaveHairpin.type.CRESC : StaveHairpin.type.DECRESC,
    );
    hairpin.setPosition(Modifier.Position.BELOW);
    hairpin.setRenderOptions({
      height: 10,
      y_shift: yShift,
      left_shift_px: 4,
      right_shift_px: -2,
    });
    hairpin.setStyle({ fillStyle: ink.primary, strokeStyle: ink.primary });
    hairpin.setContext(context).draw();
  } catch {
    // Gracefully skip invalid hairpin without crashing
  }
}

function drawReflowSafeHairpins(
  hairpins: HairpinSpan[],
  systems: number[][],
  systemHairpinYShift: number[],
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  context: ReturnType<Renderer['getContext']>,
  ink: ThemeInkPalette,
): void {
  for (const hp of hairpins) {
    const startEntry = renderedByMeasure.get(hp.startMeasure);
    const endEntry = renderedByMeasure.get(hp.endMeasure);
    if (!startEntry || !endEntry) continue;
    if (
      hp.startMeasure > hp.endMeasure ||
      (hp.startMeasure === hp.endMeasure && hp.startEvent > hp.endEvent)
    ) {
      continue;
    }

    const startNote = startEntry.notes[hp.startEvent];
    const endNote = endEntry.notes[hp.endEvent];
    if (!startNote || !endNote) continue;

    const startSys = startEntry.systemIndex;
    const endSys = endEntry.systemIndex;

    if (startSys === endSys) {
      drawSafeHairpinSegment(
        startNote,
        endNote,
        hp.type,
        systemHairpinYShift[startSys] ?? 18,
        context,
        ink,
      );
      continue;
    }

    // Cross-system hairpin: split cleanly per system row, omitting any 1-note downbeat stub
    // when a hairpin terminates right on Beat 1 (endEvent === 0) of a new system's first bar!
    for (let sys = startSys; sys <= endSys; sys++) {
      const rowMeasures = systems[sys];
      if (!rowMeasures || rowMeasures.length === 0) continue;
      const yShift = systemHairpinYShift[sys] ?? 18;

      if (sys === startSys) {
        const lastBar = renderedByMeasure.get(
          rowMeasures[rowMeasures.length - 1],
        );
        const rowLastNote = lastBar?.notes[lastBar.notes.length - 1];
        if (rowLastNote && rowLastNote !== startNote) {
          drawSafeHairpinSegment(
            startNote,
            rowLastNote,
            hp.type,
            yShift,
            context,
            ink,
          );
        }
      } else if (sys === endSys) {
        // Elaine Gould rule: if cross-system hairpin resolves on Beat 1 of the new system's
        // first bar, stop it cleanly at the end of the prior system (never draw a tiny `<` stub!)
        if (hp.endMeasure === rowMeasures[0] && hp.endEvent === 0) {
          continue;
        }
        const firstBar = renderedByMeasure.get(rowMeasures[0]);
        const rowFirstNote = firstBar?.notes[0];
        if (rowFirstNote && rowFirstNote !== endNote) {
          drawSafeHairpinSegment(
            rowFirstNote,
            endNote,
            hp.type,
            yShift,
            context,
            ink,
          );
        }
      } else {
        const firstBar = renderedByMeasure.get(rowMeasures[0]);
        const lastBar = renderedByMeasure.get(
          rowMeasures[rowMeasures.length - 1],
        );
        const rowFirstNote = firstBar?.notes[0];
        const rowLastNote = lastBar?.notes[lastBar.notes.length - 1];
        if (rowFirstNote && rowLastNote && rowFirstNote !== rowLastNote) {
          drawSafeHairpinSegment(
            rowFirstNote,
            rowLastNote,
            hp.type,
            yShift,
            context,
            ink,
          );
        }
      }
    }
  }
}

/* ============================================================================
 * 7. Post-Layout Collision-Free Above-Staff Engraving (Fermata, A3, A4, A5)
 * ========================================================================== */

/**
 * Draws Layers A1 (Fermata), A3 (Vertically Stacked Fingerings + Crossed ×),
 * A4 (SMuFL Bowings ⊓/∨), and A5 (Position / String Indicators) in strict
 * inside-out order using FINALIZED post-beam stem extents and exact slur arcs!
 *
 * Guarantees:
 *   1. Fermatas float cleanly above high chord noteheads & top staff line.
 *   2. Fingerings NEVER collide with upward-stemmed beams or above-staff slurs.
 *   3. Double-stop fingerings stack vertically (upper pitch ABOVE lower pitch).
 *   4. Bowings (⊓ 'am' / ∨ 'a|') render strictly ABOVE fingerings (Layer A4).
 *   5. Position & String directives render outermost above bowings (Layer A5).
 */
function renderPostLayoutAboveStaffLayers(
  svg: SVGSVGElement,
  context: ReturnType<Renderer['getContext']>,
  etude: Etude,
  layout: ScoreLayout,
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  slurCeilingByNote: Map<string, number>,
  avgEventsPerBar: number,
  options: RenderOptions,
  ink: ThemeInkPalette,
): void {
  const doc = svg.ownerDocument;
  if (!doc) return;

  const textLayer = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
  textLayer.setAttribute('class', 'vf-above-annotations');
  svg.appendChild(textLayer);

  const tracker: FingeringTracker = {
    prevString: null,
    prevMidi: null,
    currentPosition: null,
    hasSeenFirstNote: false,
  };

  const minLabelX = layout.leftMargin + 8;
  const maxLabelX = layout.virtualWidth - layout.rightMargin - 8;

  for (let sysIdx = 0; sysIdx < layout.systems.length; sysIdx++) {
    const rowMeasureIndices = layout.systems[sysIdx];
    // Track last placed fingering and position hint on this system to prevent horizontal collisions
    let prevFingering: { x: number; y: number; halfW: number } | null = null;
    let prevPosHint: { rightX: number; y: number } | null = null;

    for (let colIdx = 0; colIdx < rowMeasureIndices.length; colIdx++) {
      const measureIdx = rowMeasureIndices[colIdx];
      const entry = renderedByMeasure.get(measureIdx);
      if (!entry) continue;

      const isFirstBarOfSystem = colIdx === 0;
      const topStaffY = entry.stave.getYForLine(0);
      const hasSixteenths = entry.events.some(
        (e) => !e.isRest && e.duration === '16',
      );
      const { groupTicks } = getBeamGroupConfig(
        etude.timeSignature,
        hasSixteenths,
      );

      // --- Pass A: Measure exact visual top Y of every note (including above-note articulations, stems, beams, slurs) ---
      interface MeasuredAboveNote {
        baseCeilingY: number;
        smoothedCeilingY: number;
        highestNoteY: number;
        groupIdx: number;
        hasFermata: boolean;
      }

      const measured: Array<MeasuredAboveNote | null> = [];
      let tickCursor = 0;

      for (let eIdx = 0; eIdx < entry.notes.length; eIdx++) {
        const note = entry.notes[eIdx];
        const rawEv = entry.events[eIdx];
        const ticks = rawEv
          ? durationToSixteenthTicks(rawEv.duration, rawEv.dotted)
          : 4;
        const groupIdx = Math.floor(tickCursor / groupTicks);
        tickCursor += ticks;

        if (
          !rawEv ||
          rawEv.isRest ||
          !rawEv.pitches ||
          rawEv.pitches.length === 0
        ) {
          measured.push(null);
          continue;
        }

        const highestNoteY = Math.min(...note.getYs());
        const aboveArtH = entry.aboveArtHeightByEvent[eIdx] ?? 0;

        // Measure actual rendered SVG bounding box of the note (includes noteheads, ledger lines,
        // stems, flags, accidentals, AND VexFlow above-note articulations like spiccato wedges!)
        const noteSvgBounds = measureSvgElementBounds(
          resolveVexSvgElement(note, svg),
        );
        let noteVisualTopY = highestNoteY - 7;
        if (noteSvgBounds) {
          noteVisualTopY = Math.min(noteVisualTopY, noteSvgBounds.minY);
        } else if (aboveArtH > 0) {
          noteVisualTopY = Math.min(topStaffY, highestNoteY) - aboveArtH;
        }

        // Account for finalized post-beam stem top (including upward beams!)
        if (note.hasStem()) {
          const stemExt = note.getStemExtents();
          const stemTop = Math.min(stemExt.topY, stemExt.baseY);
          const noteBeam = note.getBeam();
          if (noteBeam && note.getStemDirection() === 1) {
            let beamGroupMinTop = stemTop;
            for (const bn of noteBeam.getNotes()) {
              const bExt = bn.getStemExtents();
              beamGroupMinTop = Math.min(beamGroupMinTop, bExt.topY, bExt.baseY);
            }
            const beamBounds = measureSvgElementBounds(
              resolveVexSvgElement(
                noteBeam as unknown as {
                  getSVGElement?: () => Element | null;
                  getAttribute?: (name: string) => unknown;
                },
                svg,
              ),
            );
            if (beamBounds) {
              beamGroupMinTop = Math.min(beamGroupMinTop, beamBounds.minY);
            }
            noteVisualTopY = Math.min(noteVisualTopY, beamGroupMinTop);
          } else {
            noteVisualTopY = Math.min(noteVisualTopY, stemTop);
          }
        }

        // Clean baseline ceiling above staff line, rendered note/articulation/beam top, and slur arc
        let baseCeilingY = Math.min(topStaffY - 12, noteVisualTopY - 10);
        const slurCeil = slurCeilingByNote.get(noteCoordKey(measureIdx, eIdx));
        if (slurCeil !== undefined) {
          baseCeilingY = Math.min(baseCeilingY, slurCeil - 8);
        }

        measured.push({
          baseCeilingY,
          smoothedCeilingY: baseCeilingY,
          highestNoteY,
          groupIdx,
          hasFermata: rawEv.articulation === 'fermata',
        });
      }

      // --- Pass B: Gentle per-beat vertical smoothing so fingerings across a 4-note group sit in a clean line ---
      const groupMinMap = new Map<number, number>();
      for (const m of measured) {
        if (!m || m.hasFermata) continue;
        const prev = groupMinMap.get(m.groupIdx);
        if (prev === undefined || m.baseCeilingY < prev) {
          groupMinMap.set(m.groupIdx, m.baseCeilingY);
        }
      }
      for (const m of measured) {
        if (!m || m.hasFermata) continue;
        const groupMin = groupMinMap.get(m.groupIdx);
        if (groupMin !== undefined && m.baseCeilingY - groupMin <= 18) {
          m.smoothedCeilingY = groupMin;
        }
      }

      // --- Pass C: Draw A1 (Fermata), A3 (Fingerings), A3b (×), A4 (Bowings), A5 (Position/String) ---
      for (let eIdx = 0; eIdx < entry.notes.length; eIdx++) {
        const note = entry.notes[eIdx];
        const rawEv = entry.events[eIdx];
        const mInfo = measured[eIdx];
        if (
          !rawEv ||
          !mInfo ||
          rawEv.isRest ||
          !rawEv.pitches ||
          rawEv.pitches.length === 0
        ) {
          continue;
        }

        const sortedPitches = [...rawEv.pitches].sort((a, b) => a.midi - b.midi);
        const event: VoiceEvent = { ...rawEv, pitches: sortedPitches };
        const topPitchIdx = sortedPitches.length - 1;
        const noteX = getNoteCenterX(note, topPitchIdx);

        let cursorY = mInfo.smoothedCeilingY;

        // --- Layer A1 (Fermata `a@a` — floats cleanly above high chord noteheads & top staff line) ---
        if (event.articulation === 'fermata') {
          const fermataY = Math.min(
            topStaffY - 12,
            mInfo.highestNoteY - 14,
            mInfo.baseCeilingY - 2,
          );
          context.save();
          context.setFillStyle(ink.primary);
          context.setStrokeStyle(ink.primary);
          context.openGroup('fermata');
          const fermataGlyph = new Glyph('fermataAbove', 36);
          fermataGlyph.setOrigin(0.5, 1);
          fermataGlyph.render(context, noteX, fermataY);
          context.closeGroup();
          context.restore();
          cursorY = fermataY - 17;
        }

        // --- Layer A3: Fingerings (vertically stacked bottom-to-top) + Horizontal Separation ---
        if (options.showFingerings) {
          if (sortedPitches.length >= 2) {
            if (shouldDisplayDoubleStopFingering(etude, event, sortedPitches, tracker)) {
              // Polo double stop / triple stop: lower pitch closest to staff, upper pitch DIRECTLY ABOVE it!
              let baseFingerY = cursorY;
              const estHalfW = Math.max(
                4.2,
                Math.max(
                  ...sortedPitches.map(
                    (p) =>
                      formatPitchFinger(
                        p,
                        Boolean(event.shift) && p.shiftFromFinger === undefined,
                      ).length * 3.3,
                  ),
                ),
              );
              if (
                prevFingering &&
                noteX - estHalfW < prevFingering.x + prevFingering.halfW + 2.5 &&
                Math.abs(baseFingerY - prevFingering.y) < 12
              ) {
                baseFingerY = Math.min(baseFingerY, prevFingering.y - 12.5);
              }
              cursorY = baseFingerY;

              for (let pIdx = 0; pIdx < sortedPitches.length; pIdx++) {
                const pitch = sortedPitches[pIdx];
                const isShifted =
                  Boolean(event.shift) && pitch.shiftFromFinger === undefined;
                const text = formatPitchFinger(pitch, isShifted);
                appendSvgText(textLayer, doc, text, noteX, cursorY, {
                  fill: ink.primary,
                  fontFamily: 'Inter, -apple-system, sans-serif',
                  fontSize: 11,
                  fontWeight: '600',
                  className: 'vf-fingering',
                });
                cursorY -= 12.5;
              }
              prevFingering = { x: noteX, y: baseFingerY, halfW: estHalfW };
            }
          } else if (
            shouldDisplaySingleFingering(
              etude,
              event,
              measureIdx,
              eIdx,
              isFirstBarOfSystem,
              avgEventsPerBar,
              tracker,
            )
          ) {
            const pitch = sortedPitches[0];
            const addDash =
              Boolean(event.shift) && pitch.shiftFromFinger === undefined;
            const text = formatPitchFinger(pitch, addDash);
            const estHalfW = Math.max(4.0, text.length * 3.3);
            let fingerY = cursorY;

            // Prevent adjacent 16th-note fingerings from grazing horizontally (e.g. "30")
            if (
              prevFingering &&
              noteX - estHalfW < prevFingering.x + prevFingering.halfW + 2.5 &&
              Math.abs(fingerY - prevFingering.y) < 11
            ) {
              fingerY = Math.min(fingerY, prevFingering.y - 12);
            }

            appendSvgText(textLayer, doc, text, noteX, fingerY, {
              fill: ink.primary,
              fontFamily: 'Inter, -apple-system, sans-serif',
              fontSize: 11.5,
              fontWeight: '600',
              className: 'vf-fingering',
            });
            prevFingering = { x: noteX, y: fingerY, halfW: estHalfW };
            cursorY = fingerY - 13.5;
          }
        }

        // Crossed-finger `×` hint badge (Layer A3b, cleanly above finger stack)
        const isCrossedEvent =
          Boolean(event.crossingType) ||
          sortedPitches.some((p) => Boolean(p.crossed));
        if (options.showHints && isCrossedEvent) {
          appendSvgText(textLayer, doc, '×', noteX, cursorY - 1, {
            fill: ink.accent,
            fontFamily: 'Inter, -apple-system, sans-serif',
            fontSize: 11.5,
            fontWeight: '700',
            className: 'vf-cross-hint',
          });
          cursorY -= 12;
        }

        // --- Layer A4: Bowing Marks (⊓ Down-bow 'am', ∨ Up-bow 'a|' — ALWAYS ABOVE Fingerings!) ---
        // Starting down-bow on the first note is the default; only show an opening mark if starting up-bow.
        const isDefaultOpeningDownBow = !tracker.hasSeenFirstNote && event.bowing === 'down';
        if (options.showBowings && event.bowing && !isDefaultOpeningDownBow) {
          const glyphCode = BOWING_SMUFL_GLYPH_MAP[event.bowing];
          const bowY = cursorY - 2;
          context.save();
          context.setFillStyle(ink.primary);
          context.setStrokeStyle(ink.primary);
          context.openGroup('bowing');
          const bowGlyph = new Glyph(glyphCode, 34);
          bowGlyph.setOrigin(0.5, 1);
          bowGlyph.render(context, noteX, bowY);
          context.closeGroup();
          context.restore();
          cursorY = bowY - (event.bowing === 'up' ? 21 : 15);
        }

        // --- Layer A5: Position & String Indicators ("III pos.", "sul G" — outermost above) ---
        if (options.showHints) {
          const allOpen = sortedPitches.every((p) => p.finger === 0);
          const posChanged =
            !allOpen &&
            event.position !== undefined &&
            ((tracker.currentPosition !== null && event.position !== tracker.currentPosition) ||
              (tracker.currentPosition === null && event.position > 1) ||
              Boolean(event.shift));
          const showPos =
            posChanged &&
            event.position !== undefined &&
            (event.position !== 1 || tracker.currentPosition !== null);

          const isClassicsRef = etude.id.startsWith('ref_');
          const hintParts: string[] = [];
          if (!isClassicsRef && showPos && event.position !== undefined) {
            hintParts.push(formatPositionLabel(event.position));
          }
          if (event.stringDirective) {
            hintParts.push(event.stringDirective);
          }

          if (hintParts.length > 0) {
            const label = hintParts.join(' · ');
            const estHalfW = label.length * 3.1;
            let anchor: 'start' | 'middle' | 'end' = 'middle';
            let textX = noteX;
            if (noteX - estHalfW < minLabelX) {
              anchor = 'start';
              textX = Math.max(minLabelX, noteX - 6);
            } else if (noteX + estHalfW > maxLabelX) {
              anchor = 'end';
              textX = Math.min(maxLabelX, noteX + 6);
            }

            const leftX =
              anchor === 'start'
                ? textX
                : anchor === 'end'
                  ? textX - estHalfW * 2
                  : textX - estHalfW;
            const rightX = leftX + estHalfW * 2;
            let posY = cursorY - 2;
            if (
              prevPosHint &&
              leftX < prevPosHint.rightX + 4 &&
              Math.abs(posY - prevPosHint.y) < 12
            ) {
              posY = Math.min(posY, prevPosHint.y - 12);
            }

            appendSvgText(textLayer, doc, label, textX, posY, {
              fill: ink.secondary,
              fontFamily: 'Georgia, Baskerville, serif',
              fontSize: 10.5,
              fontStyle: 'italic',
              anchor,
              className: 'vf-position-hint',
            });
            prevPosHint = { rightX, y: posY };
          }
        }

        // Advance fingering/position tracker
        const topPitch = sortedPitches[topPitchIdx];
        tracker.prevString = topPitch.string;
        tracker.prevMidi = topPitch.midi;
        if (event.position !== undefined) {
          tracker.currentPosition = event.position;
        }
        tracker.hasSeenFirstNote = true;
      }
    }
  }
}

/* ============================================================================
 * 7b. Post-Layout Collision-Free Below-Staff Engraving (Dynamics, Expression, Hairpin Clearance)
 * ========================================================================== */

/**
 * Measures the actual lowest rendered Y of every note, accidental, downward stem/beam,
 * and below-note articulation on each system, then places below-staff dynamics (`mp`, `f`),
 * expression text (`leggiero`, `cresc.`), and returns exact `systemHairpinYShift` values
 * so below-staff text NEVER collides with low notes (like F#4 + cresc. in Bar 11)!
 */
function renderPostLayoutBelowStaffLayers(
  svg: SVGSVGElement,
  layout: ScoreLayout,
  renderedByMeasure: Map<number, RenderedMeasureNotes>,
  belowSlurObstaclesBySystem: Map<number, SvgBounds[]>,
  ink: ThemeInkPalette,
): number[] {
  const doc = svg.ownerDocument;
  const systemHairpinYShift: number[] = [];

  const belowLayer = doc
    ? doc.createElementNS('http://www.w3.org/2000/svg', 'g')
    : null;
  if (belowLayer) {
    belowLayer.setAttribute('class', 'vf-below-annotations');
    svg.appendChild(belowLayer);
  }

  const minLabelX = layout.leftMargin + 6;
  const maxLabelX = layout.virtualWidth - layout.rightMargin - 6;

  for (let sysIdx = 0; sysIdx < layout.systems.length; sysIdx++) {
    const rowMeasureIndices = layout.systems[sysIdx];
    const firstEntry =
      rowMeasureIndices.length > 0
        ? renderedByMeasure.get(rowMeasureIndices[0])
        : undefined;
    const bottomStaffY = firstEntry
      ? firstEntry.stave.getYForLine(4)
      : layout.topMargin +
        sysIdx * layout.systemPitch +
        VEX_STAVE_TOP_LINE_OFFSET +
        VEX_STAVE_HEIGHT_UNITS;

    // Collect rendered obstacle boxes across the entire system (notes + downward beams + below-staff slurs)
    const systemObstacles: SvgBounds[] = [];
    const measureBottomByIdx = new Map<number, number>();
    let systemMaxObstacleY = bottomStaffY;

    const belowSlurs = belowSlurObstaclesBySystem.get(sysIdx) ?? [];
    for (const slurBox of belowSlurs) {
      systemObstacles.push(slurBox);
      if (slurBox.maxY > systemMaxObstacleY) {
        systemMaxObstacleY = slurBox.maxY;
      }
    }

    for (const measureIdx of rowMeasureIndices) {
      const entry = renderedByMeasure.get(measureIdx);
      if (!entry) continue;
      let measureBottomY = bottomStaffY;

      for (let eIdx = 0; eIdx < entry.notes.length; eIdx++) {
        const note = entry.notes[eIdx];
        const bounds = measureSvgElementBounds(resolveVexSvgElement(note, svg));
        if (bounds) {
          systemObstacles.push(bounds);
          if (bounds.maxY > measureBottomY) measureBottomY = bounds.maxY;
        } else {
          const ys = note.getYs();
          const fallbackMaxY = Math.max(...ys, bottomStaffY) + 9;
          const nx = getNoteCenterX(note, 0);
          systemObstacles.push({
            minX: nx - 8,
            maxX: nx + 8,
            minY: fallbackMaxY - 12,
            maxY: fallbackMaxY,
          });
          if (fallbackMaxY > measureBottomY) measureBottomY = fallbackMaxY;
        }
      }

      for (const beam of entry.beams) {
        const beamBounds = measureSvgElementBounds(
          resolveVexSvgElement(
            beam as unknown as {
              getSVGElement?: () => Element | null;
              getAttribute?: (name: string) => unknown;
            },
            svg,
          ),
        );
        if (beamBounds) {
          systemObstacles.push(beamBounds);
          if (beamBounds.maxY > measureBottomY) measureBottomY = beamBounds.maxY;
        } else {
          for (const bn of beam.getNotes()) {
            const ext = bn.getStemExtents();
            const bMaxY = Math.max(ext.topY, ext.baseY) + 4;
            if (bMaxY > measureBottomY) measureBottomY = bMaxY;
          }
        }
      }

      measureBottomByIdx.set(measureIdx, measureBottomY);
      if (measureBottomY > systemMaxObstacleY) {
        systemMaxObstacleY = measureBottomY;
      }
    }

    let systemTextBottomY = systemMaxObstacleY;

    const findSpanObstacleBottom = (
      spanMinX: number,
      spanMaxX: number,
      fallbackBottom: number,
    ): number => {
      let maxY = bottomStaffY;
      let matched = false;
      for (const box of systemObstacles) {
        if (box.maxX >= spanMinX - 8 && box.minX <= spanMaxX + 8) {
          if (box.maxY > maxY) maxY = box.maxY;
          matched = true;
        }
      }
      return matched ? maxY : fallbackBottom;
    };

    if (doc && belowLayer) {
      for (const measureIdx of rowMeasureIndices) {
        const entry = renderedByMeasure.get(measureIdx);
        if (!entry) continue;
        const measureBottomY =
          measureBottomByIdx.get(measureIdx) ?? bottomStaffY;

        for (let eIdx = 0; eIdx < entry.notes.length; eIdx++) {
          const rawEv = entry.events[eIdx];
          if (!rawEv || (!rawEv.dynamic && !rawEv.expressionText)) continue;

          const note = entry.notes[eIdx];
          const anchorX = getNoteCenterX(note, 0);
          let dynBaselineY: number | null = null;

          if (rawEv.dynamic) {
            const dynText = rawEv.dynamic;
            const halfW = Math.max(12, dynText.length * 6.5);
            const textX = Math.max(
              minLabelX + halfW,
              Math.min(maxLabelX - halfW, anchorX),
            );
            const localBottom = Math.max(
              measureBottomY,
              findSpanObstacleBottom(
                textX - halfW,
                textX + halfW,
                measureBottomY,
              ),
            );
            // Baseline sits >= 18px below the lowest notehead/accidental/stem/articulation in the measure & span
            dynBaselineY = Math.max(bottomStaffY + 24, localBottom + 18);

            appendSvgText(belowLayer, doc, dynText, textX, dynBaselineY, {
              fill: ink.primary,
              fontFamily: 'Georgia, Baskerville, serif',
              fontSize: 18,
              fontWeight: 'bold',
              fontStyle: 'italic',
              anchor: 'middle',
              className: 'vf-dynamic',
            });

            if (dynBaselineY + 6 > systemTextBottomY) {
              systemTextBottomY = dynBaselineY + 6;
            }
          }

          if (rawEv.expressionText) {
            const exprText = rawEv.expressionText;
            const estW = Math.max(24, exprText.length * 6.4);
            let anchor: 'start' | 'end' = 'start';
            let textX = Math.max(minLabelX, anchorX - 4);
            let spanMinX = textX;
            let spanMaxX = textX + estW;
            if (spanMaxX > maxLabelX) {
              anchor = 'end';
              textX = maxLabelX;
              spanMinX = maxLabelX - estW;
              spanMaxX = maxLabelX;
            }

            const localBottom = Math.max(
              measureBottomY,
              findSpanObstacleBottom(
                spanMinX,
                spanMaxX,
                measureBottomY,
              ),
            );
            const baseExprY = Math.max(bottomStaffY + 20, localBottom + 14);
            const exprBaselineY =
              dynBaselineY !== null
                ? Math.max(baseExprY, dynBaselineY + 14)
                : baseExprY;

            appendSvgText(belowLayer, doc, exprText, textX, exprBaselineY, {
              fill: ink.secondary,
              fontFamily: 'Georgia, Baskerville, serif',
              fontSize: 11,
              fontStyle: 'italic',
              anchor,
              className: 'vf-expression',
            });

            if (exprBaselineY + 4 > systemTextBottomY) {
              systemTextBottomY = exprBaselineY + 4;
            }
          }
        }
      }
    }

    // VexFlow StaveHairpin with height=10 and y_shift=0 draws its top edge at bottomStaffY + 30.
    // Shift cleanly below the lowest note/beam/articulation/dynamic/expression on this system!
    const targetHairpinTopY = Math.max(
      bottomStaffY + 24,
      systemTextBottomY + 12,
    );
    const yShift = Math.max(
      4,
      Math.ceil(targetHairpinTopY - (bottomStaffY + 30)),
    );
    systemHairpinYShift.push(yShift);
  }

  return systemHairpinYShift;
}

/* ============================================================================
 * 8. SVG Theme Normalization & Measure Number Engraving
 * ========================================================================== */

function drawSystemMeasureNumber(
  svg: SVGSVGElement,
  x: number,
  y: number,
  measureNumber: number,
  ink: ThemeInkPalette,
): void {
  const doc = svg.ownerDocument;
  if (!doc) return;
  const textEl = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
  textEl.setAttribute('x', String(Math.round(x)));
  textEl.setAttribute('y', String(Math.round(y)));
  textEl.setAttribute('fill', ink.muted);
  textEl.setAttribute('stroke', 'none');
  textEl.setAttribute('font-family', 'Georgia, Baskerville, serif');
  textEl.setAttribute('font-size', '11');
  textEl.setAttribute('font-style', 'italic');
  textEl.setAttribute('class', 'vf-measure-number');
  textEl.textContent = String(measureNumber);
  svg.appendChild(textEl);
}

/**
 * Ensures every VexFlow SVG element conforms cleanly to the active StandTheme
 * (`sheet`, `stage`, `crisp`) — eliminating VexFlow's hardcoded `#999999` stave
 * lines or `black` default strokes that would look washed out or invisible on Stage Dark.
 */
function applyThemeInkToSvg(
  svg: SVGSVGElement,
  theme: StandTheme,
  ink: ThemeInkPalette,
): void {
  svg.setAttribute('data-theme', theme);
  svg.setAttribute('data-ink', ink.primary);
  svg.setAttribute('fill', ink.primary);
  svg.setAttribute('stroke', ink.primary);

  const preservedColors = new Set<string>([
    ink.secondary.toLowerCase(),
    ink.muted.toLowerCase(),
    ink.accent.toLowerCase(),
    ink.staveLine.toLowerCase(),
  ]);

  const defaultHardcoded = new Set<string>([
    'black',
    '#000',
    '#000000',
    '#999',
    '#999999',
    'rgb(0,0,0)',
    'rgb(0, 0, 0)',
  ]);

  const nodes = svg.querySelectorAll('*');
  nodes.forEach((node) => {
    const isStaveGroup = node.classList.contains('vf-stave');
    const targetColor = isStaveGroup ? ink.staveLine : ink.primary;

    const fill = node.getAttribute('fill');
    if (fill) {
      const lower = fill.trim().toLowerCase();
      if (
        lower !== 'none' &&
        !preservedColors.has(lower) &&
        defaultHardcoded.has(lower)
      ) {
        node.setAttribute('fill', targetColor);
      }
    }

    const stroke = node.getAttribute('stroke');
    if (stroke) {
      const lower = stroke.trim().toLowerCase();
      if (
        lower !== 'none' &&
        !preservedColors.has(lower) &&
        defaultHardcoded.has(lower)
      ) {
        node.setAttribute('stroke', targetColor);
      }
    }
  });
}

/* ============================================================================
 * 9. Main Public Engraver (`renderEtudeSvg`)
 * ========================================================================== */

interface PreparedMeasure {
  measureIdx: number;
  events: VoiceEvent[];
  staveNotes: StaveNote[];
  voice: Voice;
  beams: Beam[];
  aboveArtHeightByEvent: number[];
  formatter: Formatter | null;
  minTotalWidth: number;
}

/**
 * Renders a complete, zero-scroll, responsive multi-system VexFlow 4.2.5 SVG
 * score into `container`, returning the computed `ScoreLayout`.
 */
export function renderEtudeSvg(
  container: HTMLElement,
  etude: Etude,
  options: RenderOptions,
): ScoreLayout {
  const rect =
    typeof container.getBoundingClientRect === 'function'
      ? container.getBoundingClientRect()
      : { width: 0, height: 0 };

  const measuredW = container.clientWidth || Math.round(rect.width) || 0;
  const measuredH = container.clientHeight || Math.round(rect.height) || 0;

  const layout = computeScoreLayout(etude, measuredW, measuredH, options);

  container.innerHTML = '';

  if (layout.systems.length === 0 || etude.measures.length === 0) {
    return layout;
  }

  const ink = THEME_INK_PALETTE[options.standTheme] ?? THEME_INK_PALETTE.sheet;
  const validKey = normalizeKeySignature(etude.keySignature);
  const keyAccidentalMap = getKeyAccidentalMap(validKey);
  const timeSigStr = `${etude.timeSignature.beats}/${etude.timeSignature.beatValue}`;
  const metrics = analyzeEtudeMetrics(etude);
  const totalMeasures = etude.measures.length;

  // --- Pass 1: Build all voices, beams, accidentals & pre-calculate exact VexFlow minTotalWidth ---
  const preparedByMeasure = new Map<number, PreparedMeasure>();
  let prevBarAlteredPitches = new Set<string>();

  for (let measureIdx = 0; measureIdx < totalMeasures; measureIdx++) {
    const measure = etude.measures[measureIdx];
    const events = measure.events ?? [];
    const staveNotes: StaveNote[] = [];
    const dottedNotes: StaveNote[] = [];
    const parsedKeysByNote: ParsedVexKey[][] = [];

    for (const ev of events) {
      if (ev.isRest || !ev.pitches || ev.pitches.length === 0) {
        const restNote = new StaveNote({
          clef: 'treble',
          keys: ['b/4'],
          duration: `${ev.duration}r`,
          dots: ev.dotted ? 1 : 0,
        });
        restNote.setStyle({
          fillStyle: ink.primary,
          strokeStyle: ink.primary,
        });
        if (ev.dotted) {
          dottedNotes.push(restNote);
        }
        staveNotes.push(restNote);
        parsedKeysByNote.push([]);
        continue;
      }

      const sortedPitches = [...ev.pitches].sort((a, b) => a.midi - b.midi);
      const parsedKeys = sortedPitches.map((p) => parseVexKey(p.vexKey));

      const note = new StaveNote({
        clef: 'treble',
        keys: parsedKeys.map((k) => k.normalized),
        duration: ev.duration,
        dots: ev.dotted ? 1 : 0,
        auto_stem: true,
      });
      note.setStyle({
        fillStyle: ink.primary,
        strokeStyle: ink.primary,
      });
      note.setStemStyle({
        fillStyle: ink.primary,
        strokeStyle: ink.primary,
      });
      note.setFlagStyle({
        fillStyle: ink.primary,
        strokeStyle: ink.primary,
      });
      note.setLedgerLineStyle({
        fillStyle: ink.staveLine,
        strokeStyle: ink.staveLine,
      });

      if (ev.dotted) {
        dottedNotes.push(note);
      }
      staveNotes.push(note);
      parsedKeysByNote.push(parsedKeys);
    }

    if (dottedNotes.length > 0) {
      Dot.buildAndAttach(dottedNotes, { all: true });
    }

    const voice = new Voice({
      num_beats: etude.timeSignature.beats,
      beat_value: etude.timeSignature.beatValue,
    }).setMode(Voice.Mode.SOFT);

    if (staveNotes.length > 0) {
      voice.addTickables(staveNotes);
      try {
        Accidental.applyAccidentals([voice], validKey);
      } catch {
        // Safe guard if a non-standard key is passed
      }
    }

    // Courtesy accidentals when a pitch altered in bar n-1 reverts to key signature in bar n
    const currentBarAlteredPitches = new Set<string>();
    const courtesyAppliedThisBar = new Set<string>();

    for (let eIdx = 0; eIdx < staveNotes.length; eIdx++) {
      const note = staveNotes[eIdx];
      const parsedList = parsedKeysByNote[eIdx];
      if (!parsedList || parsedList.length === 0) continue;

      const existingAccidentalIndices = new Set<number>();
      for (const mod of note.getModifiers()) {
        if (mod.getCategory() === Accidental.CATEGORY) {
          const idx = mod.getIndex();
          if (typeof idx === 'number') {
            existingAccidentalIndices.add(idx);
          }
        }
      }

      for (let kIdx = 0; kIdx < parsedList.length; kIdx++) {
        const pk = parsedList[kIdx];
        const keyDefaultAcc = keyAccidentalMap.get(pk.letter) ?? '';
        if (pk.accidental !== keyDefaultAcc) {
          currentBarAlteredPitches.add(pk.diatonicKey);
        } else if (
          prevBarAlteredPitches.has(pk.diatonicKey) &&
          !courtesyAppliedThisBar.has(pk.diatonicKey) &&
          !existingAccidentalIndices.has(kIdx)
        ) {
          const courtesyType = keyDefaultAcc || 'n';
          try {
            const courtesyAcc = new Accidental(courtesyType)
              .setAsCautionary()
              .setStyle({
                fillStyle: ink.primary,
                strokeStyle: ink.primary,
              });
            note.addModifier(courtesyAcc, kIdx);
            courtesyAppliedThisBar.add(pk.diatonicKey);
          } catch {
            // Skip if VexFlow rejects accidental symbol
          }
        }
      }
    }

    prevBarAlteredPitches = currentBarAlteredPitches;

    // Generate beat-aligned beams (finalizing stem directions BEFORE attaching note-side articulations)
    const beams = buildMeasureBeams(events, staveNotes, etude.timeSignature);

    // Attach note-side articulations (Layers A1/B1)
    const aboveArtHeightByEvent: number[] = [];
    for (let eIdx = 0; eIdx < staveNotes.length; eIdx++) {
      const ev = events[eIdx];
      const normalizedEvent: VoiceEvent =
        ev.pitches && ev.pitches.length > 1
          ? {
              ...ev,
              pitches: [...ev.pitches].sort((a, b) => a.midi - b.midi),
            }
          : ev;
      const { aboveArticulationHeight } = attachPreFormatModifiers(
        staveNotes[eIdx],
        normalizedEvent,
        ink,
      );
      aboveArtHeightByEvent.push(aboveArticulationHeight);
    }

    let formatter: Formatter | null = null;
    let minTotalWidth = 48;
    if (staveNotes.length > 0) {
      formatter = new Formatter().joinVoices([voice]);
      try {
        minTotalWidth = Math.max(
          48,
          Math.ceil(formatter.preCalculateMinTotalWidth([voice])),
        );
      } catch {
        minTotalWidth = Math.max(48, staveNotes.length * 19);
      }
    }

    preparedByMeasure.set(measureIdx, {
      measureIdx,
      events,
      staveNotes,
      voice,
      beams,
      aboveArtHeightByEvent,
      formatter,
      minTotalWidth,
    });
  }

  // Measure exact VexFlow header widths (clef + key + time for Sys 1 Bar 1, clef + key for Sys 2..N Bar 1)
  const exactHeaderSys1 = Math.ceil(
    new Stave(0, 0, 400)
      .addClef('treble')
      .addKeySignature(validKey)
      .addTimeSignature(timeSigStr)
      .getNoteStartX(),
  );
  const exactHeaderSysN = Math.ceil(
    new Stave(0, 0, 400)
      .addClef('treble')
      .addKeySignature(validKey)
      .getNoteStartX(),
  );
  const exactHeaderOther = 6;

  // Guarantee virtualWidth >= max required system width across all systems (ZERO barline overflow!)
  let maxRequiredUsableWidth = 0;
  const headerWidthsBySys: number[][] = [];
  const minNoteWidthsBySys: number[][] = [];

  for (let sysIdx = 0; sysIdx < layout.systems.length; sysIdx++) {
    const rowMeasureIndices = layout.systems[sysIdx];
    const rowHeaders: number[] = [];
    const rowMinNotes: number[] = [];
    let rowRequired = 0;

    for (let colIdx = 0; colIdx < rowMeasureIndices.length; colIdx++) {
      const mIdx = rowMeasureIndices[colIdx];
      const prep = preparedByMeasure.get(mIdx);
      const headerW =
        mIdx === 0
          ? exactHeaderSys1
          : colIdx === 0
            ? exactHeaderSysN
            : exactHeaderOther;
      const minW = prep?.minTotalWidth ?? 48;
      const pad = mIdx === totalMeasures - 1 ? 30 : 24;
      rowHeaders.push(headerW);
      rowMinNotes.push(minW);
      rowRequired += Math.ceil(headerW + minW + pad);
    }

    headerWidthsBySys.push(rowHeaders);
    minNoteWidthsBySys.push(rowMinNotes);
    if (rowRequired > maxRequiredUsableWidth) {
      maxRequiredUsableWidth = rowRequired;
    }
  }

  const minSafeVirtualWidth =
    maxRequiredUsableWidth + layout.leftMargin + layout.rightMargin;
  if (minSafeVirtualWidth > layout.virtualWidth) {
    layout.virtualWidth = Math.ceil(minSafeVirtualWidth);
    const fallback = getFallbackDimensions(options.densityPreset);
    const effW = measuredW > 40 ? measuredW : fallback.width;
    const effH = measuredH > 40 ? measuredH : fallback.height;
    const updatedScale = Math.min(
      effW / layout.virtualWidth,
      effH / layout.virtualHeight,
    );
    layout.estimatedStaffHeightPx =
      Math.round(VEX_STAVE_HEIGHT_UNITS * updatedScale * 10) / 10;
  }

  // --- Pass 2: Draw Staves, Format Voices cleanly within note area, Draw Voices & Beams ---
  const renderer = new Renderer(
    container as HTMLDivElement,
    Renderer.Backends.SVG,
  );
  renderer.resize(layout.virtualWidth, layout.virtualHeight);
  const context = renderer.getContext();
  context.setFillStyle(ink.primary);
  context.setStrokeStyle(ink.primary);

  const usableWidth =
    layout.virtualWidth - layout.leftMargin - layout.rightMargin;
  const renderedByMeasure = new Map<number, RenderedMeasureNotes>();

  for (let sysIdx = 0; sysIdx < layout.systems.length; sysIdx++) {
    const rowMeasureIndices = layout.systems[sysIdx];
    const staveY = layout.topMargin + sysIdx * layout.systemPitch;
    const barWidths = computeSystemMeasureWidths(
      etude.measures,
      rowMeasureIndices,
      usableWidth,
      layout.barsPerSystem,
      headerWidthsBySys[sysIdx],
      minNoteWidthsBySys[sysIdx],
      totalMeasures,
    );

    let cursorX = layout.leftMargin;

    for (let colIdx = 0; colIdx < rowMeasureIndices.length; colIdx++) {
      const measureIdx = rowMeasureIndices[colIdx];
      const prep = preparedByMeasure.get(measureIdx)!;
      const barWidth = barWidths[colIdx];
      const isFirstBarOfEtude = measureIdx === 0;
      const isFirstBarOfSystem = colIdx === 0;
      const isFinalBar = measureIdx === totalMeasures - 1;

      const stave = new Stave(cursorX, staveY, barWidth);

      if (isFirstBarOfEtude) {
        stave
          .addClef('treble')
          .addKeySignature(validKey)
          .addTimeSignature(timeSigStr);
      } else if (isFirstBarOfSystem) {
        stave.addClef('treble').addKeySignature(validKey);
      }

      if (isFinalBar) {
        stave.setEndBarType(Barline.type.END);
      } else {
        stave.setEndBarType(Barline.type.SINGLE);
      }

      stave.setStyle({
        fillStyle: ink.staveLine,
        strokeStyle: ink.staveLine,
      });
      stave.setContext(context).draw();

      if (prep.staveNotes.length > 0 && prep.formatter) {
        const noteStartX = stave.getNoteStartX();
        const noteEndX = stave.getNoteEndX();
        const rightPad = isFinalBar ? 18 : 12;
        const usableNoteWidth = Math.max(40, noteEndX - noteStartX - rightPad);

        prep.formatter.format([prep.voice], usableNoteWidth);
        prep.voice.draw(context, stave);

        for (const beam of prep.beams) {
          beam.setStyle({ fillStyle: ink.primary, strokeStyle: ink.primary });
          beam.setContext(context).draw();
        }
      }

      renderedByMeasure.set(measureIdx, {
        systemIndex: sysIdx,
        stave,
        notes: prep.staveNotes,
        events: prep.events,
        aboveArtHeightByEvent: prep.aboveArtHeightByEvent,
        beams: prep.beams,
      });

      cursorX += barWidth;
    }
  }

  // --- Pass 3: Post-Layout Ties, Slurs, Below-Staff Dynamics/Expression, Hairpins, Above-Staff Overlays ---
  const slurCeilingByNote = new Map<string, number>();
  const belowSlurObstaclesBySystem = new Map<number, SvgBounds[]>();
  drawReflowSafeTies(
    etude,
    renderedByMeasure,
    slurCeilingByNote,
    belowSlurObstaclesBySystem,
    context,
    ink,
  );
  if (etude.slurs && etude.slurs.length > 0) {
    drawReflowSafeSlurs(
      etude.slurs,
      layout.systems,
      renderedByMeasure,
      slurCeilingByNote,
      belowSlurObstaclesBySystem,
      context,
      ink,
    );
  }

  const svg = container.querySelector('svg');
  if (svg) {
    // Layers B2/B3: Below-staff dynamics & expression text placed strictly below low notes/accidentals/beams/slurs
    const systemHairpinYShift = renderPostLayoutBelowStaffLayers(
      svg,
      layout,
      renderedByMeasure,
      belowSlurObstaclesBySystem,
      ink,
    );

    // Layer B3b: Reflow-safe hairpins cleanly below dynamics/expression/beams (no 1-note stubs)
    if (etude.hairpins && etude.hairpins.length > 0) {
      drawReflowSafeHairpins(
        etude.hairpins,
        layout.systems,
        systemHairpinYShift,
        renderedByMeasure,
        context,
        ink,
      );
    }

    // Layers A1 (Fermata), A3 (Stacked/Smoothed Fingerings + Crossed ×), A4 (Bowings ⊓/∨), A5 (Position/String)
    renderPostLayoutAboveStaffLayers(
      svg,
      context,
      etude,
      layout,
      renderedByMeasure,
      slurCeilingByNote,
      metrics.avgEventsPerBar,
      options,
      ink,
    );

    // Subtle italic measure numbers on Systems 2..N
    for (let sysIdx = 1; sysIdx < layout.systems.length; sysIdx++) {
      const firstMeasureIdx = layout.systems[sysIdx][0];
      const staveY = layout.topMargin + sysIdx * layout.systemPitch;
      drawSystemMeasureNumber(
        svg,
        layout.leftMargin + 2,
        staveY + VEX_STAVE_TOP_LINE_OFFSET - 12,
        firstMeasureIdx + 1,
        ink,
      );
    }

    svg.setAttribute(
      'viewBox',
      `0 0 ${layout.virtualWidth} ${layout.virtualHeight}`,
    );
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.display = 'block';

    applyThemeInkToSvg(svg, options.standTheme, ink);
  }

  return layout;
}
