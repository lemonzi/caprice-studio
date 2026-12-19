import React from 'react';
import { Check, Maximize2 } from 'lucide-react';
import type {
  NotationScale,
  PlayerPreferences,
  StandTheme,
  ViewportDensityPreset,
} from '../types/etude';

export interface StandDisplayPopoverProps {
  open: boolean;
  preferences: PlayerPreferences;
  onUpdatePreferences: (patch: Partial<PlayerPreferences>) => void;
  onEnterStandMode: () => void;
  onClose: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  id: StandTheme;
  label: string;
  paper: string;
  ink: string;
}> = [
  { id: 'sheet', label: 'Sheet', paper: '#FAF7F0', ink: '#1A1816' },
  { id: 'stage', label: 'Stage Dark', paper: '#141311', ink: '#EFEAE0' },
  { id: 'crisp', label: 'Print Crisp', paper: '#FFFFFF', ink: '#0A0A0A' },
];

const DENSITY_OPTIONS: ReadonlyArray<{
  id: ViewportDensityPreset;
  label: string;
}> = [
  { id: 'auto', label: 'Auto' },
  { id: 'ipad13-portrait', label: '13" Portrait' },
  { id: 'ipad13-landscape', label: '13" Landscape' },
  { id: 'desktop-wide', label: 'Desktop' },
  { id: 'compact', label: 'Compact' },
];

const SCALE_OPTIONS: readonly NotationScale[] = [92, 100, 112];
const BAR_COUNT_OPTIONS: readonly ('auto' | 8 | 12 | 16)[] = ['auto', 8, 12, 16];

export const StandDisplayPopover: React.FC<StandDisplayPopoverProps> = ({
  open,
  preferences,
  onUpdatePreferences,
  onEnterStandMode,
  onClose,
}) => {
  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-20"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label="Stand Display and Ergonomics Settings"
        className="animate-toast-rise fixed right-3 top-[60px] z-30 max-h-[calc(100dvh-76px)] w-[324px] overflow-y-auto rounded-2xl p-4 shadow-xl sm:right-4"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-strong)',
          color: 'var(--ink-primary)',
        }}
      >
        {/* 1. Reading Theme */}
        <section className="mb-4">
          <div
            className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--ink-muted)' }}
          >
            Reading Theme
          </div>
          <div className="grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map((t) => {
              const active = preferences.standTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ standTheme: t.id })}
                  className="flex flex-col items-center gap-1.5 rounded-xl p-2 text-[12px] font-medium transition-transform active:scale-95"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    border: active
                      ? '1.5px solid var(--accent-primary)'
                      : '1px solid var(--border-subtle)',
                  }}
                  aria-pressed={active}
                >
                  <span
                    className="flex h-7 w-full items-center justify-center rounded-md font-serif text-sm font-semibold"
                    style={{
                      backgroundColor: t.paper,
                      color: t.ink,
                      border: '1px solid rgba(128,128,128,0.22)',
                    }}
                  >
                    𝄞
                  </span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Layout Preset */}
        <section className="mb-4">
          <div
            className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--ink-muted)' }}
          >
            Stand Layout Preset
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DENSITY_OPTIONS.map((preset) => {
              const active = preferences.densityPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ densityPreset: preset.id })}
                  className="min-h-[34px] rounded-lg px-2.5 text-[12px] font-medium transition-transform active:scale-95"
                  style={{
                    backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                    color: active ? 'var(--accent-primary-ink)' : 'var(--ink-primary)',
                  }}
                  aria-pressed={active}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Notation Scale & Studio Etude Length */}
        <section className="mb-4 space-y-3">
          <div>
            <div
              className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              Scale
            </div>
            <div
              className="grid grid-cols-3 gap-1 rounded-xl p-1"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {SCALE_OPTIONS.map((scale) => {
                const active = preferences.notationScale === scale;
                return (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => onUpdatePreferences({ notationScale: scale })}
                    className="min-h-[32px] rounded-lg font-mono text-[11px] font-medium tabular-nums"
                    style={{
                      backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                    aria-pressed={active}
                  >
                    {scale}%
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div
              className="mb-1.5 flex items-baseline justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span>Studio Bars</span>
              <span className="text-[10px] font-normal normal-case tracking-normal opacity-80">
                Auto fits stand
              </span>
            </div>
            <div
              className="grid grid-cols-4 gap-1 rounded-xl p-1"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {BAR_COUNT_OPTIONS.map((bars) => {
                const active = preferences.preferredBarCount === bars;
                return (
                  <button
                    key={String(bars)}
                    type="button"
                    onClick={() => onUpdatePreferences({ preferredBarCount: bars })}
                    className="min-h-[32px] rounded-lg font-mono text-[11px] font-medium tabular-nums"
                    style={{
                      backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                    aria-pressed={active}
                    title={
                      bars === 'auto'
                        ? 'Fit Studio etude bar count automatically to this screen'
                        : `Request ${bars}-bar Studio etudes`
                    }
                  >
                    {bars === 'auto' ? 'Auto' : bars}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Live Notation Overlays */}
        <section className="mb-4">
          <div
            className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--ink-muted)' }}
          >
            Notation Overlays
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { key: 'showFingerings', label: 'Fingerings', shortcut: 'G', span2: false },
                { key: 'showBowings', label: 'Bowings', shortcut: 'B', span2: false },
                { key: 'showHints', label: 'Position Hints', shortcut: 'H', span2: true },
              ] as const
            ).map((item) => {
              const checked = preferences[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onUpdatePreferences({ [item.key]: !checked })}
                  className={`flex min-h-[38px] items-center justify-between rounded-xl px-2.5 text-[12px] font-medium transition-colors ${
                    item.span2 ? 'col-span-2' : ''
                  }`}
                  style={{
                    backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    color: checked ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                    border: checked
                      ? '1px solid var(--accent-primary)'
                      : '1px solid transparent',
                  }}
                  aria-pressed={checked}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded"
                      style={{
                        backgroundColor: checked ? 'var(--accent-primary)' : 'var(--bg-elevated)',
                        color: checked ? 'var(--accent-primary-ink)' : 'transparent',
                      }}
                    >
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                    </span>
                    {item.label}
                  </span>
                  {item.shortcut && (
                    <span className="font-mono text-[10px] opacity-65">{item.shortcut}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* 5. Stand Ergonomics */}
        <section
          className="mb-3 space-y-2 border-t pt-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <ToggleRow
            label="Mirror Dock (Left Hand)"
            description="Moves Next Etude & Speak to the left edge"
            checked={preferences.mirrorDock}
            onChange={(val) => onUpdatePreferences({ mirrorDock: val })}
          />
        </section>

        {/* Full-Screen Stand Mode CTA */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onEnterStandMode();
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-semibold transition-transform active:scale-[0.98]"
          style={{
            backgroundColor: 'var(--accent-primary)',
            color: 'var(--accent-primary-ink)',
          }}
        >
          <Maximize2 className="h-4 w-4" strokeWidth={2} />
          <span>Enter Full-Screen Stand Mode</span>
          <span className="ml-1 rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px]">F</span>
        </button>

        {/* Pedal & Keyboard Cheat-Sheet */}
        <div
          className="mt-3 rounded-xl px-2.5 py-2 text-center font-mono text-[10.5px] leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--ink-secondary)',
          }}
        >
          Pedal / Keys: ← Prev · → / Space Next · V Speak · / Type · F Stand · R Regen
        </div>
      </div>
    </>
  );
};

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, description, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition-colors"
  >
    <span className="min-w-0">
      <span className="block text-[13px] font-medium" style={{ color: 'var(--ink-primary)' }}>
        {label}
      </span>
      <span className="block text-[11px]" style={{ color: 'var(--ink-muted)' }}>
        {description}
      </span>
    </span>
    <span
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
      style={{
        backgroundColor: checked ? 'var(--accent-primary)' : 'var(--border-strong)',
      }}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </span>
  </button>
);
