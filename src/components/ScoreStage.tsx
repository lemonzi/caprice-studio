import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Loader2, Sparkles, X } from 'lucide-react';
import { getReferenceExcerptMeta, isReferenceEtude } from '../engine/referenceLibrary';
import { renderEtudeSvg } from '../notation/vexRenderer';
import type { Etude, RenderOptions, RepertoireSourceMode } from '../types/etude';

export interface ScoreStageProps {
  etude: Etude | null;
  renderOptions: RenderOptions;
  repertoireSource: RepertoireSourceMode;
  isAiConnected: boolean;
  aiProviderLabel?: string;
  studioError?: string | null;
  repertoireError?: string | null;
  classicsAiNotice?: string | null;
  standMode: boolean;
  isComposingAi: boolean;
  composingStatusText?: string;
  canGoPrevious: boolean;
  onRegenerate: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCancelComposing?: () => void;
  onConnectGemini?: () => void;
  onSwitchToClassics?: () => void;
  onRetryStudio?: () => void;
  onRetryRepertoire?: () => void;
  onDismissClassicsNotice?: () => void;
}

/**
 * Center hero archival sheet-music stage.
 * Guarantees >=80% viewport height for pure engraved VexFlow sheet music (>=95% in Stand Mode),
 * zero vertical scrolling, debounced ResizeObserver reflow, and instant overlay/theme re-rendering.
 */
export const ScoreStage: React.FC<ScoreStageProps> = ({
  etude,
  renderOptions,
  repertoireSource,
  isAiConnected,
  aiProviderLabel = 'Gemini',
  studioError,
  repertoireError,
  classicsAiNotice,
  standMode,
  isComposingAi,
  composingStatusText,
  canGoPrevious,
  onRegenerate,
  onPrevious,
  onNext,
  onCancelComposing,
  onConnectGemini,
  onSwitchToClassics,
  onRetryStudio,
  onRetryRepertoire,
  onDismissClassicsNotice,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    locked: 'horizontal' | 'vertical' | null;
    lastDx: number;
  } | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [sizeTick, setSizeTick] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [noKeyNoticeDismissed, setNoKeyNoticeDismissed] = useState(false);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!shouldRenderScore || isComposingAi || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select')) return;
    const touch = e.touches[0];
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      locked: null,
      lastDx: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = swipeRef.current;
    if (!state || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.locked) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        state.locked = 'horizontal';
      } else if (Math.abs(dy) > 14) {
        state.locked = 'vertical';
        return;
      } else {
        return;
      }
    }
    if (state.locked !== 'horizontal') return;
    state.lastDx = dx;
    // Resist right-swipe slightly more if there is no previous etude
    const damp = dx > 0 && !canGoPrevious ? 0.08 : 0.26;
    setSwipeOffsetX(Math.max(-44, Math.min(44, dx * damp)));
  };

  const handleTouchEnd = () => {
    const state = swipeRef.current;
    swipeRef.current = null;
    setSwipeOffsetX(0);
    if (!state || state.locked !== 'horizontal' || isComposingAi) return;
    if (state.lastDx <= -56) {
      onNext();
    } else if (state.lastDx >= 56 && canGoPrevious) {
      onPrevious();
    }
  };

  useEffect(() => {
    if (isAiConnected) {
      setNoKeyNoticeDismissed(false);
    }
  }, [isAiConnected]);

  const showStudioGate = repertoireSource === 'studio' && !isAiConnected;
  const isStudioWaitingForFirstAiScore =
    repertoireSource === 'studio' && isAiConnected && etude?.source !== 'llm';
  const showStudioErrorOverlay =
    repertoireSource === 'studio' && isAiConnected && Boolean(studioError);
  const shouldRenderScore =
    Boolean(etude) && !showStudioGate && !isStudioWaitingForFirstAiScore;

  const referenceMeta = useMemo(
    () =>
      etude && repertoireSource === 'classics' && isReferenceEtude(etude)
        ? getReferenceExcerptMeta(etude.id)
        : undefined,
    [etude, repertoireSource],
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

  // Debounced ResizeObserver + iPadOS Safari orientationchange / visualViewport reflow (100ms & 350ms)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !shouldRenderScore) return;

    let timer: number | null = null;
    let rotationTimerA: number | null = null;
    let rotationTimerB: number | null = null;
    let lastW = Math.round(el.clientWidth);
    let lastH = Math.round(el.clientHeight);

    const scheduleDebouncedReflow = (delayMs: number) => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        setSizeTick((n) => n + 1);
      }, delayMs);
    };

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            const nextW = Math.round(rect.width);
            const nextH = Math.round(rect.height);
            if (Math.abs(nextW - lastW) < 2 && Math.abs(nextH - lastH) < 2) return;
            lastW = nextW;
            lastH = nextH;
            scheduleDebouncedReflow(80);
          })
        : null;

    observer?.observe(el);

    const handleOrientationOrViewportChange = () => {
      if (rotationTimerA !== null) window.clearTimeout(rotationTimerA);
      if (rotationTimerB !== null) window.clearTimeout(rotationTimerB);
      // Schedule two re-measures (100ms and 350ms) to outlast iPadOS Safari's ~300ms rotation animation
      rotationTimerA = window.setTimeout(() => {
        setSizeTick((n) => n + 1);
      }, 100);
      rotationTimerB = window.setTimeout(() => {
        setSizeTick((n) => n + 1);
      }, 350);
    };

    window.addEventListener('resize', handleOrientationOrViewportChange);
    window.addEventListener('orientationchange', handleOrientationOrViewportChange);
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    vv?.addEventListener('resize', handleOrientationOrViewportChange);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', handleOrientationOrViewportChange);
      window.removeEventListener('orientationchange', handleOrientationOrViewportChange);
      vv?.removeEventListener('resize', handleOrientationOrViewportChange);
      if (timer !== null) window.clearTimeout(timer);
      if (rotationTimerA !== null) window.clearTimeout(rotationTimerA);
      if (rotationTimerB !== null) window.clearTimeout(rotationTimerB);
    };
  }, [etude?.id, shouldRenderScore]);

  // Render engraved VexFlow SVG synchronously when etude, overlays, theme, or container size change
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !etude || !shouldRenderScore) {
      if (el) el.innerHTML = '';
      return;
    }

    try {
      renderEtudeSvg(el, etude, stableOptions);
      setRenderError(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to engrave this study.';
      setRenderError(message);
    }
  }, [etude, shouldRenderScore, stableOptions, sizeTick]);

  const useDesktopMaxWidth =
    !standMode &&
    (renderOptions.densityPreset === 'desktop-wide' ||
      renderOptions.densityPreset === 'auto');

  const showClassicsApiError =
    repertoireSource === 'classics' &&
    !standMode &&
    isAiConnected &&
    Boolean(classicsAiNotice);

  const showClassicsNoKeyCaption =
    shouldRenderScore &&
    repertoireSource === 'classics' &&
    !standMode &&
    !isAiConnected &&
    !noKeyNoticeDismissed;

  return (
    <main
      className={`relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden ${
        standMode ? 'p-0' : 'px-2 py-1.5 sm:px-3 sm:py-2'
      }`}
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`relative flex h-full w-full flex-col overflow-hidden transition-colors duration-150 ${
          standMode ? 'rounded-none' : 'rounded-[14px]'
        } ${useDesktopMaxWidth ? '2xl:max-w-[1320px]' : ''}`}
        style={{
          backgroundColor: 'var(--bg-paper)',
          boxShadow: standMode ? 'none' : 'var(--shadow-paper)',
          border: standMode ? 'none' : '1px solid var(--border-subtle)',
          touchAction: 'pan-y',
          transform: swipeOffsetX !== 0 ? `translateX(${swipeOffsetX}px)` : undefined,
          transition: swipeOffsetX === 0 ? 'transform 160ms ease-out, background-color 150ms' : 'none',
        }}
      >
        {showStudioGate ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center sm:p-10">
            <div
              className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-primary)',
                border: '1px solid var(--accent-primary)',
              }}
            >
              <Sparkles className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <h1
              className="font-serif text-[26px] font-semibold leading-tight sm:text-[30px]"
              style={{ color: 'var(--ink-primary)' }}
            >
              Studio
            </h1>
            <p
              className="mt-2.5 max-w-md text-[14.5px] leading-relaxed sm:text-[15.5px]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              Custom violin etudes written for your practice session.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onConnectGemini}
                className="flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-[14px] font-semibold transition-transform active:scale-95"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-ink)',
                }}
              >
                <Sparkles className="h-4 w-4" />
                <span>Connect AI</span>
              </button>
              <button
                type="button"
                onClick={onSwitchToClassics}
                className="flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-[14px] font-medium transition-transform active:scale-95"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                <BookOpen className="h-4 w-4" />
                <span>Switch to Classics</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* In-Paper Urtext Header — kept ultra-compact so >=80% viewport is pure engraved score */}
            {shouldRenderScore && etude && (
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

                {/* Right: Symmetric spacer to keep the Urtext title centered */}
                <div className="hidden shrink-0 sm:block sm:min-w-[92px]" aria-hidden="true" />
              </div>
            )}

            {/* Classic Urtext Composer Attribution (Classics mode ONLY; never shown for Studio AI etudes) */}
            {referenceMeta && etude && (
              <div className="shrink-0 px-4 pb-0.5 text-center sm:px-6">
                <p
                  className="truncate font-serif text-[13px] italic leading-tight sm:text-[14px]"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  {etude.subtitle || `${referenceMeta.composer} · ${referenceMeta.barRange}`}
                </p>
              </div>
            )}

            {/* Dismissible inline warning when Gemini is connected but Classics steering API fails */}
            {showClassicsApiError && (
              <div className="no-print shrink-0 px-3 pb-1 sm:px-6">
                <div
                  role="status"
                  className="mx-auto flex max-w-2xl items-center justify-center gap-2 rounded-full px-3 py-1 text-[11.5px]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--rate-rough)' }}
                  />
                  <span className="truncate">{classicsAiNotice}</span>
                  {onDismissClassicsNotice && (
                    <button
                      type="button"
                      onClick={onDismissClassicsNotice}
                      className="shrink-0 rounded-full p-0.5"
                      aria-label="Dismiss notice"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Pure VexFlow SVG Engraved Sheet Music Canvas */}
            <div
              key={etude?.id ?? 'loading-score'}
              className={`animate-etude-enter relative min-h-0 flex-1 w-full overflow-hidden px-2 pb-2 sm:px-4 sm:pb-3 ${
                isComposingAi ? 'opacity-50 transition-opacity duration-200' : ''
              }`}
            >
              <div
                ref={containerRef}
                className="vf-score-container h-full w-full"
                data-testid="vexflow-score-container"
                aria-label={
                  etude ? `Engraved violin score for ${etude.title}` : 'Loading engraved violin score'
                }
              />

              {!etude && !isStudioWaitingForFirstAiScore && !showStudioErrorOverlay && (
                <div
                  role={repertoireError ? 'alert' : 'status'}
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center"
                  style={{ backgroundColor: 'var(--bg-paper)' }}
                >
                  {repertoireError ? (
                    <>
                      <AlertCircle className="h-6 w-6" style={{ color: 'var(--rate-rough)' }} />
                      <p className="font-serif text-[20px] font-semibold">
                        Could not load Classic repertoire
                      </p>
                      <p className="max-w-md text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                        {repertoireError}
                      </p>
                      {onRetryRepertoire && (
                        <button
                          type="button"
                          onClick={onRetryRepertoire}
                          className="mt-1 min-h-[44px] rounded-xl px-4 text-[13.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary-ink)',
                          }}
                        >
                          Retry Loading Classics
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center gap-2.5" style={{ color: 'var(--ink-secondary)' }}>
                      <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent-primary)' }} />
                      <span className="font-serif text-[16px] italic">
                        Opening Classic repertoire…
                      </span>
                    </div>
                  )}
                </div>
              )}

              {showStudioErrorOverlay && (
                <div
                  role="alert"
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center"
                  style={{ backgroundColor: 'var(--bg-paper)' }}
                >
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--rate-rough)',
                    }}
                  >
                    <AlertCircle className="h-6 w-6" />
                  </div>
                  <p className="font-serif text-[20px] font-semibold">
                    {aiProviderLabel} could not compose this Studio study
                  </p>
                  <p className="max-w-md text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                    {studioError}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                    {onRetryStudio && (
                      <button
                        type="button"
                        onClick={onRetryStudio}
                        className="min-h-[44px] rounded-xl px-4 text-[13.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent-primary)',
                          color: 'var(--accent-primary-ink)',
                        }}
                      >
                        Retry with {aiProviderLabel}
                      </button>
                    )}
                    {onConnectGemini && (
                      <button
                        type="button"
                        onClick={onConnectGemini}
                        className="min-h-[44px] rounded-xl px-4 text-[13.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--ink-primary)',
                          border: '1px solid var(--border-strong)',
                        }}
                      >
                        {aiProviderLabel === 'AGY' ? 'Check AI Settings' : 'Check Gemini Key'}
                      </button>
                    )}
                    {onSwitchToClassics && (
                      <button
                        type="button"
                        onClick={onSwitchToClassics}
                        className="min-h-[44px] rounded-xl px-4 text-[13.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        Switch to Classics
                      </button>
                    )}
                  </div>
                </div>
              )}

              {renderError && shouldRenderScore && !showStudioErrorOverlay && (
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
          </>
        )}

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
                {composingStatusText || 'Composing a fresh violin etude…'}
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

        {/* Whisper-quiet no-key Classics caption (steals zero vertical space from sheet music) */}
        {showClassicsNoKeyCaption && (
          <div
            role="status"
            className="no-print absolute bottom-1.5 right-3 z-10 flex items-center gap-1.5 text-[11px] leading-none text-[var(--ink-faint)] sm:bottom-2 sm:right-5"
          >
            <span>Random shuffle</span>
            {onConnectGemini && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onConnectGemini}
                  className="underline decoration-current/40 underline-offset-2 transition-colors hover:text-[var(--ink-secondary)]"
                >
                  Connect AI
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setNoKeyNoticeDismissed(true)}
              className="ml-0.5 rounded p-0.5 transition-colors hover:text-[var(--ink-secondary)]"
              aria-label="Dismiss notice"
              title="Dismiss"
            >
              <X className="h-3 w-3" />
            </button>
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
