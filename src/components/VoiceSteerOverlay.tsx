import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { GEMINI_API_KEY_URL } from '../engine/llmClient';
import type { AudioInputMode } from '../types/etude';

export interface SteerConfirmationBanner {
  id: string;
  transcript: string;
  coachingReply: string;
  summaryLabel?: string;
  canUndo?: boolean;
}

export interface VoiceSteerOverlayProps {
  isListening: boolean;
  isSteerBusy: boolean;
  activeCaptureMode: AudioInputMode;
  interimTranscript: string;
  recordingSeconds: number;
  maxDurationSec: number;
  voiceError: string | null;
  confirmation: SteerConfirmationBanner | null;
  typedSteerOpen: boolean;
  mirrorDock: boolean;
  connectAiModalOpen: boolean;
  pendingSteerText: string | null;
  agyHarnessAvailable?: boolean;
  aiProviderLabel?: string;
  onStopAndSubmitVoice: () => void;
  onCancelVoice: () => void;
  onDismissVoiceError: () => void;
  onOpenTypedSteer: () => void;
  onCloseTypedSteer: () => void;
  onSubmitTypedSteer: (text: string) => void;
  onDismissConfirmation: () => void;
  onUndoSteer: () => void;
  onCloseConnectAiModal: () => void;
  onQuickConnectGemini: (apiKey: string) => void;
  onQuickConnectAgyHarness?: () => void;
  onOpenFullAiSettings: () => void;
}

const EXAMPLE_STEERS: readonly string[] = [
  'Left hand is cramping — give me bow-focused Kreutzer',
  'Lyrical Polo crossed-finger sixths in G major',
  'Warm up shifting into 3rd and 5th position',
  'Back to normal auto mix',
];

export const VoiceSteerOverlay: React.FC<VoiceSteerOverlayProps> = ({
  isListening,
  isSteerBusy,
  activeCaptureMode,
  interimTranscript,
  recordingSeconds,
  maxDurationSec,
  voiceError,
  confirmation,
  typedSteerOpen,
  mirrorDock,
  connectAiModalOpen,
  pendingSteerText,
  agyHarnessAvailable = false,
  aiProviderLabel = 'Gemini',
  onStopAndSubmitVoice,
  onCancelVoice,
  onDismissVoiceError,
  onOpenTypedSteer,
  onCloseTypedSteer,
  onSubmitTypedSteer,
  onDismissConfirmation,
  onUndoSteer,
  onCloseConnectAiModal,
  onQuickConnectGemini,
  onQuickConnectAgyHarness,
  onOpenFullAiSettings,
}) => {
  const [typedValue, setTypedValue] = useState('');
  const [quickKey, setQuickKey] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typedSteerOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [typedSteerOpen]);

  useEffect(() => {
    if (connectAiModalOpen) {
      setQuickKey('');
      window.setTimeout(() => keyInputRef.current?.focus(), 50);
    }
  }, [connectAiModalOpen]);

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = typedValue.trim();
    if (!trimmed) return;
    setTypedValue('');
    onCloseTypedSteer();
    onSubmitTypedSteer(trimmed);
  };

  const handleQuickConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickKey.trim();
    if (!trimmed) return;
    onQuickConnectGemini(trimmed);
    setQuickKey('');
  };

  return (
    <>
      {/* 1. Floating Listening / Processing / Error / Confirmation Pill above Dock */}
      {(isListening || isSteerBusy || voiceError || confirmation) && (
        <div className="pointer-events-none fixed inset-x-3 bottom-[80px] z-25 flex justify-center sm:bottom-[96px]">
          {/* Active Listening Pill */}
          {isListening && (
            <div
              role="status"
              aria-live="polite"
              className="animate-toast-rise pointer-events-auto flex w-full max-w-[660px] items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-lg backdrop-blur-md"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1.5px solid var(--mic-listening)',
                color: 'var(--ink-primary)',
              }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="animate-mic-pulse flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: 'var(--mic-listening)' }}
                >
                  <Mic className="h-4 w-4" strokeWidth={2} />
                </span>
                <div className="min-w-0">
                  {activeCaptureMode === 'gemini_native_audio' ? (
                    <>
                      <div className="flex items-center gap-2 text-[14px] font-medium">
                        <span>Listening for your steer…</span>
                        <span
                          className="font-mono text-[12px] tabular-nums"
                          style={{ color: 'var(--mic-listening)' }}
                        >
                          {recordingSeconds}s / {maxDurationSec}s
                        </span>
                      </div>
                      <p
                        className="truncate text-[12.5px]"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        Speak naturally (e.g. &ldquo;left hand is cramping&rdquo; or &ldquo;lyrical
                        Polo sixths&rdquo;), then tap Done.
                      </p>
                    </>
                  ) : (
                    <>
                      <div
                        className="truncate font-serif text-[16px] italic"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        {interimTranscript
                          ? `“${interimTranscript}”`
                          : 'Listening… Say e.g. “left hand is cramping” or “more Polo sixths”'}
                      </div>
                      <p className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                        Auto-stops when you pause
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onStopAndSubmitVoice}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold text-white transition-transform active:scale-95"
                  style={{ backgroundColor: 'var(--mic-listening)' }}
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Done</span>
                </button>
                <button
                  type="button"
                  onClick={onCancelVoice}
                  className="flex min-h-[40px] items-center justify-center rounded-xl px-2.5 text-[13px] font-medium transition-transform active:scale-95"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Processing Gemini Semantic Steer Pill */}
          {!isListening && isSteerBusy && (
            <div
              role="status"
              aria-live="polite"
              className="animate-toast-rise pointer-events-auto flex items-center gap-2.5 rounded-full px-4 py-2.5 shadow-lg backdrop-blur-md"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                color: 'var(--ink-primary)',
              }}
            >
              <Loader2
                className="h-4 w-4 animate-spin"
                style={{ color: 'var(--accent-primary)' }}
              />
              <span className="text-[13.5px] font-medium">
                Tuning next etude with {aiProviderLabel}…
              </span>
            </div>
          )}

          {/* Voice Error Notice */}
          {!isListening && !isSteerBusy && voiceError && (
            <div
              role="alert"
              className="animate-toast-rise pointer-events-auto flex w-full max-w-[600px] items-center justify-between gap-3 rounded-2xl px-4 py-2.5 shadow-lg"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--rate-stretch)',
                color: 'var(--ink-primary)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
                <AlertCircle
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--rate-stretch)' }}
                />
                <span className="truncate">{voiceError}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDismissVoiceError();
                    onOpenTypedSteer();
                  }}
                  className="min-h-[36px] rounded-lg px-2.5 text-[12px] font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  Type Steer
                </button>
                <button
                  type="button"
                  onClick={onDismissVoiceError}
                  className="flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-label="Dismiss voice notice"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Semantic Steer Confirmation Pill */}
          {!isListening && !isSteerBusy && !voiceError && confirmation && (
            <div
              role="status"
              aria-live="polite"
              className="animate-toast-rise pointer-events-auto flex w-full max-w-[680px] items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-lg backdrop-blur-md"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1.5px solid var(--steer-confirm)',
                color: 'var(--ink-primary)',
              }}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: 'var(--steer-confirm)' }}
                />
                <div className="min-w-0">
                  {confirmation.transcript && (
                    <div
                      className="truncate text-[12px] italic"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      Heard: &ldquo;{confirmation.transcript}&rdquo;
                    </div>
                  )}
                  <div className="text-[13.5px] font-medium leading-snug">
                    {confirmation.coachingReply}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {confirmation.canUndo && (
                  <button
                    type="button"
                    onClick={onUndoSteer}
                    className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Undo
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDismissConfirmation}
                  className="flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-label="Dismiss steer confirmation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Compact Typed-Steer Popover (Quiet Room Mode) */}
      {typedSteerOpen && (
        <>
          <div
            className="fixed inset-0 z-20"
            onClick={onCloseTypedSteer}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Typed Session Steer"
            className={`animate-toast-rise fixed bottom-[80px] z-30 w-[calc(100vw-24px)] max-w-[440px] rounded-2xl p-4 shadow-xl sm:bottom-[94px] ${
              mirrorDock ? 'right-3 sm:right-4' : 'left-3 sm:left-4'
            }`}
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink-primary)',
            }}
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                <span>Steer Your Practice</span>
              </div>
              <button
                type="button"
                onClick={onCloseTypedSteer}
                className="flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="Close typed steer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleTypedSubmit} className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={typedValue}
                onChange={(e) => setTypedValue(e.target.value)}
                placeholder='e.g. "left hand cramping" or "lyrical Polo 6ths"'
                className="selectable-text min-h-[44px] flex-1 rounded-xl px-3 text-[14px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink-primary)',
                }}
              />
              <button
                type="submit"
                disabled={!typedValue.trim()}
                className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[13.5px] font-semibold transition-transform active:scale-95 disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-ink)',
                }}
              >
                <Send className="h-3.5 w-3.5" />
                <span>Apply</span>
              </button>
            </form>

            <div className="mt-3">
              <div
                className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.07em]"
                style={{ color: 'var(--ink-muted)' }}
              >
                Try asking for…
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_STEERS.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      onCloseTypedSteer();
                      onSubmitTypedSteer(example);
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    &ldquo;{example}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 3. Calm 1-Step Connect Google Gemini Modal (Strict RAM-only + Face ID Autofill) */}
      {connectAiModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4"
          style={{
            backgroundColor: 'rgba(20, 18, 16, 0.42)',
            backdropFilter: 'blur(4px)',
          }}
          onClick={onCloseConnectAiModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Connect Google Gemini for Voice and Semantic Steering"
            className="animate-toast-rise w-full max-w-[460px] rounded-2xl p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  <Sparkles className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-serif text-[21px] font-semibold leading-tight">
                    Connect Google Gemini
                  </h2>
                  <p className="text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    Free AI Studio tier · Native audio steering &amp; Practice Journal memory
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseConnectAiModal}
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="Close Connect AI dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {pendingSteerText && (
              <div
                className="mb-3 rounded-xl px-3 py-2 text-[12.5px]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Ready to apply once connected:{' '}
                <span className="italic" style={{ color: 'var(--ink-primary)' }}>
                  &ldquo;{pendingSteerText}&rdquo;
                </span>
              </div>
            )}

            {agyHarnessAvailable && onQuickConnectAgyHarness && (
              <button
                type="button"
                onClick={onQuickConnectAgyHarness}
                className="mb-3 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[13.5px] font-semibold transition-transform active:scale-[0.98]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-primary)',
                  border: '1.5px solid var(--accent-primary)',
                }}
              >
                <Cpu className="h-4 w-4" />
                <span>Use AGY Harness (No API Key)</span>
              </button>
            )}

            <div
              className="mb-3 rounded-xl px-3 py-2.5 text-[12px] leading-snug"
              style={{
                backgroundColor: 'var(--bg-paper)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                30s Free Setup:
              </span>{' '}
              1.{' '}
              <a
                href={GEMINI_API_KEY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-medium underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                Create a free key in Google AI Studio
                <ExternalLink className="h-3 w-3" />
              </a>{' '}
              · 2. Paste below &amp; save to Face ID / Passwords for 1-tap session autofill.
            </div>

            <form autoComplete="on" onSubmit={handleQuickConnectSubmit} className="space-y-3">
              <input
                type="text"
                name="username"
                autoComplete="username"
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                value="caprice-studio-gemini"
                className="sr-only"
              />
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <label htmlFor="quick-ai-key" className="font-medium">
                    Google AI Studio API Key
                  </label>
                  <a
                    href={GEMINI_API_KEY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    Open AI Studio
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: 'var(--ink-muted)' }}
                  />
                  <input
                    id="quick-ai-key"
                    ref={keyInputRef}
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={quickKey}
                    onChange={(e) => setQuickKey(e.target.value)}
                    placeholder="AIza…"
                    className="selectable-text min-h-[46px] w-full rounded-xl pl-9 pr-3 font-mono text-[13px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-paper)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
                <div
                  className="mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-[11px] leading-snug"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <ShieldCheck
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--steer-confirm)' }}
                  />
                  <span>
                    Strict RAM-only · Never saved to localStorage or cookies · Autofill once per
                    session with Face ID / Passwords
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onCloseConnectAiModal();
                    onOpenFullAiSettings();
                  }}
                  className="text-[12.5px] font-medium underline"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  Gemini models &amp; audio settings →
                </button>
                <button
                  type="submit"
                  disabled={!quickKey.trim()}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-[13.5px] font-semibold transition-transform active:scale-95 disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-ink)',
                  }}
                >
                  <span>Connect Gemini</span>
                </button>
              </div>
            </form>

            <div
              className="mt-4 border-t pt-3 text-[12px]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-muted)',
              }}
            >
              Prefer practicing without an API key? Switch to{' '}
              <strong style={{ color: 'var(--ink-secondary)' }}>Classics</strong> for Bach,
              Paganini, and Hans Sitt repertoire anytime.
            </div>
          </div>
        </div>
      )}
    </>
  );
};
