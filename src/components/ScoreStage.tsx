import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { getReferenceExcerptMeta, isReferenceEtude } from '../engine/referenceLibrary';
import { renderEtudeSvg } from '../notation/vexRenderer';
import type { Etude, RenderOptions } from '../types/etude';

export interface ScoreStageProps {
  etude: Etude;
  renderOptions: RenderOptions;
  standMode: boolean;
  isComposingAi: boolean;
  composingStatusText?: string;
  canGoPrevious: boolean;
  onRegenerate: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCancelComposing?: () => void;
}

/**
 * Center hero archival sheet-music stage.
 * Guarantees >=80% viewport height for pure engraved VexFlow sheet music (>=95% in Stand Mode),
 * zero vertical scrolling, debounced ResizeObserver reflow, and instant overlay/theme re-rendering.
 */
export const ScoreStage: React.FC<ScoreStageProps> = ({
  etude,
  renderOptions,
  standMode,
  isComposingAi,
  composingStatusText,
  canGoPrevious,
  onRegenerate,
  onPrevious,
  onNext,
  onCancelComposing,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sizeTick, setSizeTick] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  const referenceMeta = useMemo(
    () =>
      isReferenceEtude(etude)
        ? getReferenceExcerptMeta(etude.id.replace(/^ref_/, ''))
        : undefined,
    [etude],
  );

  const stableOptions = useMemo<RenderOptions>(
    () => ({
      showFingerings: renderOptions.showFingerings,
      showBowings: renderOptions.showBowings,
      showHints: renderOptions.showHints,
      standTheme: renderOptions.standTheme,
      densityPreset: renderOptions.densityPreset,
      notationScale: renderOptions.notationScale,
    }),
    [
      renderOptions.showFingerings,
      renderOptions.showBowings,
      renderOptions.showHints,
      renderOptions.standTheme,
      renderOptions.densityPreset,
      renderOptions.notationScale,
    ],
  );

  // Debounced ResizeObserver (80ms) for smooth 13" iPad Portrait <-> Landscape & Split View reflow
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let timer: number | null = null;
    let lastW = Math.round(el.clientWidth);
    let lastH = Math.round(el.clientHeight);

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (Math.abs(nextW - lastW) < 2 && Math.abs(nextH - lastH) < 2) return;
      lastW = nextW;
      lastH = nextH;

      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        setSizeTick((n) => n + 1);
      }, 80);
    });

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [etude.id]);

  // Render engraved VexFlow SVG synchronously when etude, overlays, theme, or container size change
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    try {
      renderEtudeSvg(el, etude, stableOptions);
      setRenderError(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to engrave this study.';
      setRenderError(message);
    }
  }, [etude, stableOptions, sizeTick]);

  const useDesktopMaxWidth =
    !standMode &&
    (renderOptions.densityPreset === 'desktop-wide' ||
      renderOptions.densityPreset === 'auto');

  return (
    <main
      className={`relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden ${
        standMode ? 'p-0' : 'px-2 py-1.5 sm:px-3 sm:py-2'
      }`}
    >
      <div
        className={`relative flex h-full w-full flex-col overflow-hidden transition-colors duration-150 ${
          standMode ? 'rounded-none' : 'rounded-[14px]'
        } ${useDesktopMaxWidth ? '2xl:max-w-[1320px]' : ''}`}
        style={{
          backgroundColor: 'var(--bg-paper)',
          boxShadow: standMode ? 'none' : 'var(--shadow-paper)',
          border: standMode ? 'none' : '1px solid var(--border-subtle)',
        }}
      >
        {/* In-Paper Urtext Header — kept ultra-compact so >=80% viewport is pure engraved score */}
        <div
          className={`flex shrink-0 items-baseline justify-between gap-3 px-4 sm:px-6 ${
            standMode ? 'pb-0.5 pt-2' : 'pb-0.5 pt-2.5'
          }`}
        >
          {/* Left: Tempo & Character Marking */}
          <div className="flex min-w-0 shrink-0 items-baseline gap-1.5">
            <span
              className="font-serif text-[14px] font-medium italic sm:text-[16px]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              {etude.tempoMarking}
            </span>
            <span
              className="font-mono text-[12px] font-medium tabular-nums sm:text-[13px]"
              style={{ color: 'var(--ink-muted)' }}
            >
              ♩={etude.tempoBpm}
            </span>
          </div>

          {/* Center: Conservatory Etude Title */}
          <h1
            className="min-w-0 flex-1 truncate text-center font-serif text-[18px] font-semibold leading-tight tracking-[-0.01em] sm:text-[22px]"
            style={{ color: 'var(--ink-primary)' }}
          >
            {etude.title}
          </h1>

          {/* Right: Regenerate Variation Button (hidden in Stand Mode for pure Urtext margin) */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 sm:min-w-[92px]">
            {!standMode && (
              <button
                type="button"
                onClick={onRegenerate}
                className="no-print flex h-8 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium transition-opacity active:scale-95"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="Regenerate fresh variation"
                title="Fresh variation (R)"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden md:inline">New Var.</span>
              </button>
            )}
          </div>
        </div>

        {/* Classic Urtext Composer Attribution (Classics mode only; zero directions or PD clutter) */}
        {referenceMeta && (
          <div className="shrink-0 px-4 pb-0.5 text-center sm:px-6">
            <p
              className="truncate font-serif text-[13px] italic leading-tight sm:text-[14px]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              {referenceMeta.composer} · {referenceMeta.barRange}
            </p>
          </div>
        )}

        {/* Pure VexFlow SVG Engraved Sheet Music Canvas */}
        <div
          key={etude.id}
          className={`animate-etude-enter relative min-h-0 flex-1 w-full overflow-hidden px-2 pb-2 sm:px-4 sm:pb-3 ${
            isComposingAi ? 'opacity-50 transition-opacity duration-200' : ''
          }`}
        >
          <div
            ref={containerRef}
            className="vf-score-container h-full w-full"
            data-testid="vexflow-score-container"
            aria-label={`Engraved violin score for ${etude.title}`}
          />

          {renderError && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center"
              style={{ backgroundColor: 'var(--bg-paper)' }}
            >
              <p className="font-serif text-[18px] font-semibold">
                Could not engrave this study cleanly.
              </p>
              <p className="max-w-md text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                {renderError}
              </p>
              <button
                type="button"
                onClick={onRegenerate}
                className="mt-2 min-h-[44px] rounded-xl px-4 text-[13.5px] font-semibold"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-ink)',
                }}
              >
                Serve Fresh Etude
              </button>
            </div>
          )}
        </div>

        {/* Calm AI Composing Shimmer Pill (never blanks out the current score) */}
        {isComposingAi && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
            <div
              role="status"
              aria-live="polite"
              className="animate-toast-rise pointer-events-auto flex items-center gap-3 rounded-full px-5 py-3 shadow-xl backdrop-blur-md"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1.5px solid var(--accent-primary)',
                color: 'var(--ink-primary)',
              }}
            >
              <Loader2
                className="h-4 w-4 animate-spin"
                style={{ color: 'var(--accent-primary)' }}
              />
              <Sparkles
                className="h-4 w-4"
                style={{ color: 'var(--accent-primary)' }}
              />
              <span className="font-serif text-[16px] font-medium italic">
                {composingStatusText || 'Composing a fresh Kreutzer / Polo etude…'}
              </span>
              {onCancelComposing && (
                <button
                  type="button"
                  onClick={onCancelComposing}
                  className="ml-1 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {/* Full-Screen Stand Mode Edge Tap Zones (Left 12% Prev, Right 12% Next) */}
        {standMode && (
          <>
            {canGoPrevious && (
              <button
                type="button"
                onClick={onPrevious}
                className="absolute inset-y-0 left-0 z-10 w-[12%] cursor-pointer bg-transparent focus:outline-none active:bg-black/[0.04]"
                aria-label="Previous Etude (left edge tap zone)"
              />
            )}
            <button
              type="button"
              onClick={onNext}
              className="absolute inset-y-0 right-0 z-10 w-[12%] cursor-pointer bg-transparent focus:outline-none active:bg-black/[0.04]"
              aria-label="Next Etude (right edge tap zone)"
            />
          </>
        )}
      </div>
    </main>
  );
};
