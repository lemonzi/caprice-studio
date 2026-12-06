import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Keyboard,
  Loader2,
  Mic,
  Square,
} from 'lucide-react';

export interface ActionDockProps {
  canGoPrevious: boolean;
  mirrorDock: boolean;
  isListening: boolean;
  isSteerBusy: boolean;
  isGenerating: boolean;
  typedSteerOpen: boolean;
  recordingSeconds: number;
  onPrevious: () => void;
  onToggleTypedSteer: () => void;
  onToggleVoiceSteer: () => void;
  onNext: () => void;
}

/**
 * Ultra-clean single-row music-stand Action Dock (fits cleanly even on 390px compact mobile).
 * Left: [←] [⌨ Steer] · Right: [🎙 Speak] [Next Etude →]
 * Strictly ZERO audio-output controls and ZERO difficulty-grading buttons.
 */
export const ActionDock: React.FC<ActionDockProps> = ({
  canGoPrevious,
  mirrorDock,
  isListening,
  isSteerBusy,
  isGenerating,
  typedSteerOpen,
  recordingSeconds,
  onPrevious,
  onToggleTypedSteer,
  onToggleVoiceSteer,
  onNext,
}) => {
  const leftCluster = (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      <button
        type="button"
        onClick={onPrevious}
        disabled={!canGoPrevious}
        className="flex h-[48px] w-[44px] items-center justify-center rounded-xl transition-transform active:scale-95 disabled:opacity-35 sm:w-[48px]"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--ink-primary)',
        }}
        aria-label="Previous Etude"
        title="Previous Etude (← / PageUp)"
      >
        <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
      </button>

      <button
        type="button"
        onClick={onToggleTypedSteer}
        className="flex h-[48px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-[14px] font-medium transition-transform active:scale-95 sm:gap-2 sm:px-3.5"
        style={{
          backgroundColor: typedSteerOpen ? 'var(--accent-soft)' : 'var(--bg-elevated)',
          border: typedSteerOpen
            ? '1px solid var(--accent-primary)'
            : '1px solid var(--border-subtle)',
          color: typedSteerOpen ? 'var(--accent-primary)' : 'var(--ink-primary)',
        }}
        aria-label="Type a session steer"
        aria-expanded={typedSteerOpen}
        title="Typed Steer for quiet rooms (/)"
      >
        <Keyboard className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
        <span>Steer</span>
      </button>
    </div>
  );

  const speakButton = (
    <button
      type="button"
      onClick={onToggleVoiceSteer}
      disabled={isSteerBusy}
      className={`flex h-[52px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[14px] font-medium transition-transform active:scale-[0.97] sm:h-[56px] sm:min-w-[112px] sm:gap-2 sm:px-4 sm:text-[15px] ${
        isListening ? 'animate-mic-pulse' : ''
      }`}
      style={{
        backgroundColor: isListening ? 'var(--mic-listening)' : 'var(--bg-elevated)',
        color: isListening ? '#FFFFFF' : 'var(--ink-primary)',
        border: isListening
          ? '1px solid var(--mic-listening)'
          : '1px solid var(--border-strong)',
      }}
      aria-label={isListening ? 'Stop speaking and apply steer' : 'Tap to speak between etudes'}
      aria-pressed={isListening}
      title="Tap to Speak between etudes (V / M)"
    >
      {isSteerBusy ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.9} />
          <span className="hidden sm:inline">Tuning…</span>
        </>
      ) : isListening ? (
        <>
          <Square className="h-4 w-4 fill-current" strokeWidth={2} />
          <span className="font-mono text-[13px] tabular-nums sm:text-[14px]">
            {recordingSeconds > 0 ? `${recordingSeconds}s` : 'Listening'}
          </span>
        </>
      ) : (
        <>
          <Mic
            className="h-[18px] w-[18px] sm:h-5 sm:w-5"
            strokeWidth={1.85}
            style={{ color: 'var(--accent-primary)' }}
          />
          <span>Speak</span>
        </>
      )}
    </button>
  );

  const nextButton = (
    <button
      type="button"
      onClick={onNext}
      disabled={isGenerating}
      className="flex h-[52px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[14.5px] font-semibold shadow-sm transition-transform active:scale-[0.97] disabled:opacity-65 sm:h-[56px] sm:min-w-[164px] sm:flex-initial sm:gap-2 sm:px-5 sm:text-[16px]"
      style={{
        backgroundColor: 'var(--accent-primary)',
        color: 'var(--accent-primary-ink)',
      }}
      aria-label="Next Etude"
      title="Next Etude (→ / PageDown / Space)"
    >
      {isGenerating ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} />
          <span className="truncate">Composing…</span>
        </>
      ) : (
        <>
          <span className="truncate">Next Etude</span>
          <ArrowRight className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5" strokeWidth={2} />
        </>
      )}
    </button>
  );

  const bowHandCluster = (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:flex-initial sm:gap-2.5">
      {speakButton}
      {nextButton}
    </div>
  );

  return (
    <footer
      className="no-print relative z-10 flex shrink-0 items-center justify-between gap-2 px-2.5 pt-2 sm:px-4 sm:pt-2.5"
      style={{
        backgroundColor: 'var(--bg-shell)',
        borderTop: '1px solid var(--border-subtle)',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
      }}
    >
      {mirrorDock ? (
        <>
          {bowHandCluster}
          {leftCluster}
        </>
      ) : (
        <>
          {leftCluster}
          {bowHandCluster}
        </>
      )}
    </footer>
  );
};
