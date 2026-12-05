import React from 'react';
import {
  Bookmark,
  Clock,
  Compass,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  Etude,
  PhysicalState,
  RepertoireSourceMode,
  SessionSteer,
  SkillId,
  WorkoutFocusMode,
} from '../types/etude';

const SKILL_SHORT_LABELS: Record<SkillId, string> = {
  shifting: 'Shifting',
  arpeggios: 'Arpeggios',
  double_stops: 'Double Stops',
  crossed_double_stops: 'Crossed-Finger DS',
  bowing: 'Bowing & Crossings',
  agility: 'Agility & Trills',
};

const SKILL_COMPACT_LABELS: Record<SkillId, string> = {
  shifting: 'Shifting',
  arpeggios: 'Arpeggios',
  double_stops: 'Dbl Stops',
  crossed_double_stops: 'Crossed DS',
  bowing: 'Bowing',
  agility: 'Agility',
};

const STYLE_LABELS: Record<Etude['style'], string> = {
  kreutzer: 'Kreutzer Style',
  polo: 'Polo Style',
  kreutzer_polo: 'Kreutzer · Polo',
  custom: 'Custom Study',
};

const PHYSICAL_STATE_LABELS: Record<PhysicalState, string> = {
  fresh: 'Fresh',
  warming_up: 'Warming Up',
  left_hand_recovery: 'LH Recovery · Bow-Focused',
  bow_arm_recovery: 'Bow Arm Recovery · Lyrical',
  gentle_cooldown: 'Gentle Cooldown',
};

function formatKeySignature(keySig: string): string {
  if (!keySig) return 'C Major';
  if (keySig.endsWith('m')) {
    const root = keySig.slice(0, -1).replace('b', '♭').replace('#', '♯');
    return `${root} Minor`;
  }
  const root = keySig.replace('b', '♭').replace('#', '♯');
  return `${root} Major`;
}

function formatCompactKey(keySig: string): string {
  if (!keySig) return 'C';
  if (keySig.endsWith('m')) {
    return `${keySig.slice(0, -1).replace('b', '♭').replace('#', '♯')}m`;
  }
  return keySig.replace('b', '♭').replace('#', '♯');
}

export interface TopBarProps {
  etude: Etude;
  repertoireSource: RepertoireSourceMode;
  activeSteer: SessionSteer | null;
  physicalState: PhysicalState;
  focusMode: WorkoutFocusMode;
  sessionCompletedCount: number;
  sessionElapsedMinutes: number;
  isBookmarked: boolean;
  isAiConnected: boolean;
  displayPopoverOpen: boolean;
  onSelectRepertoireSource: (mode: RepertoireSourceMode) => void;
  onClearSteer: () => void;
  onToggleBookmark: () => void;
  onOpenWorkoutMix: () => void;
  onOpenAiDrawer: () => void;
  onOpenHistory: () => void;
  onToggleDisplayPopover: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  etude,
  repertoireSource,
  activeSteer,
  physicalState,
  focusMode,
  sessionCompletedCount,
  sessionElapsedMinutes,
  isBookmarked,
  isAiConnected,
  displayPopoverOpen,
  onSelectRepertoireSource,
  onClearSteer,
  onToggleBookmark,
  onOpenWorkoutMix,
  onOpenAiDrawer,
  onOpenHistory,
  onToggleDisplayPopover,
}) => {
  const steerBadgeText =
    activeSteer?.summaryLabel ||
    (physicalState !== 'fresh' ? PHYSICAL_STATE_LABELS[physicalState] : null);

  const hasCustomFocus = focusMode !== 'auto_mix' || physicalState !== 'fresh';
  const dotCount = Math.min(8, Math.max(6, sessionCompletedCount));

  return (
    <header
      className="no-print relative z-10 flex h-[52px] shrink-0 items-center justify-between gap-1.5 px-2 sm:gap-2 sm:px-4 md:h-[56px]"
      style={{
        backgroundColor: 'var(--bg-shell)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {/* Left Cluster: Brand + 2-Way Studio/Classics Toggle + Musical Context + Steer */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <div
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:flex"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--accent-primary)',
            border: '1px solid var(--border-subtle)',
          }}
          aria-label="Caprice Studio"
          title="Caprice Studio"
        >
          <svg
            viewBox="0 0 32 32"
            className="h-[22px] w-[22px]"
            fill="none"
            aria-hidden="true"
          >
            {/* Sweeping Violin Bow Arc */}
            <path
              d="M4.5 21.4 Q16.2 16.0 27.6 9.8"
              stroke="var(--ink-secondary)"
              strokeOpacity="0.6"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
            <line
              x1="5.6"
              y1="22.8"
              x2="27.3"
              y2="10.4"
              stroke="var(--ink-secondary)"
              strokeOpacity="0.4"
              strokeWidth="0.9"
              strokeLinecap="round"
            />
            <path
              d="M4.6 21.6 L6.8 20.4 L7.5 21.8 L5.3 23.0 Z"
              fill="var(--ink-secondary)"
              fillOpacity="0.65"
            />
            {/* Luthier Violin f-hole with upper/lower circular eyes and central bridge nicks */}
            <path
              d="M19.3 5.2 C16.3 5.3 15.2 9.2 14.8 14.9 L13.4 15.5 L14.7 16.2 C14.3 21.4 13.4 25.0 11.4 25.3 C10.4 25.5 9.8 24.8 9.8 23.8 C9.8 25.6 11.2 27.0 13.0 26.8 C16.0 26.6 17.0 22.5 17.3 17.0 L18.7 16.4 L17.4 15.7 C17.8 10.6 18.6 6.9 20.6 6.6 C21.6 6.5 22.2 7.2 22.2 8.2 C22.2 6.4 20.9 5.1 19.3 5.2 Z"
              fill="currentColor"
            />
            <circle cx="20.6" cy="8.2" r="1.85" fill="currentColor" />
            <circle cx="11.4" cy="23.8" r="2.15" fill="currentColor" />
          </svg>
        </div>

        {/* Sleek 2-Way Segmented Toggle: Studio (Generative/AI) vs Classics */}
        <div
          className="flex shrink-0 items-center rounded-full p-0.5"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
          }}
          role="group"
          aria-label="Repertoire Source"
        >
          {(
            [
              { id: 'studio', label: 'Studio', title: 'Generative & Gemini AI Etudes' },
              { id: 'classics', label: 'Classics', title: 'Classic Violin Masterworks (Bach, Paganini, Sitt)' },
            ] as const
          ).map((item) => {
            const active = repertoireSource === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRepertoireSource(item.id)}
                className="min-h-[30px] rounded-full px-2 text-[11.5px] font-semibold transition-colors sm:min-h-[32px] sm:px-3 sm:text-[12px]"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
                aria-pressed={active}
                title={item.title}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenWorkoutMix}
          className="flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-full px-2 py-1 text-left transition-transform active:scale-[0.98] sm:min-h-[38px] sm:px-3"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--ink-primary)',
          }}
          title="Open Practice Focus & Comfort"
        >
          <span className="truncate text-[12px] font-medium sm:text-[13px]">
            <span className="hidden md:inline">
              {repertoireSource === 'classics' ? 'Classics · ' : `${STYLE_LABELS[etude.style]} · `}
            </span>
            <span className="sm:hidden">
              {SKILL_COMPACT_LABELS[etude.skillId]} · {formatCompactKey(etude.keySignature)}
            </span>
            <span className="hidden sm:inline">{SKILL_SHORT_LABELS[etude.skillId]}</span>
          </span>
          <span
            className="hidden h-3 w-px shrink-0 sm:inline-block"
            style={{ backgroundColor: 'var(--border-strong)' }}
          />
          <span
            className="hidden shrink-0 text-[12px] sm:inline"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {formatKeySignature(etude.keySignature)}
          </span>
        </button>

        {repertoireSource === 'studio' && steerBadgeText && (
          <div
            className="hidden max-w-[140px] items-center gap-1 rounded-full pl-2 pr-1 text-[11.5px] font-medium sm:flex sm:max-w-[260px] sm:pl-2.5 sm:text-[12px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
              border: '1px solid var(--accent-primary)',
            }}
          >
            <span className="truncate py-1">{steerBadgeText}</span>
            {activeSteer?.remainingEtudes !== undefined && activeSteer.remainingEtudes > 0 && (
              <span className="shrink-0 font-mono text-[11px] opacity-80 tabular-nums">
                ({activeSteer.remainingEtudes})
              </span>
            )}
            <button
              type="button"
              onClick={onClearSteer}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-opacity active:scale-95"
              aria-label="Clear active steer and return to Auto Musical Mix"
              title="Clear steer & return to Auto Musical Mix"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        )}
      </div>

      {/* Right Cluster: Quiet Session Rhythm + 5 Tactile Icon Triggers */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {/* Session Progress Dots (hidden on compact mobile) */}
        <button
          type="button"
          onClick={onOpenHistory}
          className="mr-1 hidden min-h-[40px] items-center gap-2 rounded-full px-2.5 py-1 transition-opacity lg:flex"
          style={{ color: 'var(--ink-muted)' }}
          title={`${sessionCompletedCount} etudes played this session (${sessionElapsedMinutes}m)`}
          aria-label={`Session progress: ${sessionCompletedCount} etudes completed in ${sessionElapsedMinutes} minutes`}
        >
          <span className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: dotCount }).map((_, idx) => {
              const filled = idx < sessionCompletedCount;
              return (
                <span
                  key={idx}
                  className="h-1.5 w-1.5 rounded-full transition-colors"
                  style={{
                    backgroundColor: filled ? 'var(--accent-primary)' : 'var(--border-strong)',
                  }}
                />
              );
            })}
          </span>
          <span className="font-mono text-[12px] tabular-nums">
            {sessionElapsedMinutes}m
          </span>
        </button>

        {/* 1. Bookmark Current Etude */}
        <button
          type="button"
          onClick={onToggleBookmark}
          className="flex h-[38px] w-[32px] items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-[44px] sm:w-[42px]"
          style={{
            backgroundColor: isBookmarked ? 'var(--accent-soft)' : 'transparent',
            color: isBookmarked ? 'var(--accent-primary)' : 'var(--ink-secondary)',
          }}
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this etude'}
          aria-pressed={isBookmarked}
          title={isBookmarked ? 'Bookmarked' : 'Bookmark this etude'}
        >
          <Bookmark
            className="h-[17px] w-[17px] sm:h-[19px] sm:w-[19px]"
            strokeWidth={1.75}
            fill={isBookmarked ? 'currentColor' : 'none'}
          />
        </button>

        {/* 2. Workout Mix & Classics Excerpts */}
        <button
          type="button"
          onClick={onOpenWorkoutMix}
          className="relative flex h-[38px] w-[32px] items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-[44px] sm:w-[42px]"
          style={{ color: 'var(--ink-secondary)' }}
          aria-label="Practice Focus & Skill Radar"
          title="Practice Focus, Comfort & Classics"
        >
          <Compass className="h-[17px] w-[17px] sm:h-[19px] sm:w-[19px]" strokeWidth={1.75} />
          {hasCustomFocus && (
            <span
              className="absolute right-1 top-1.5 h-2 w-2 rounded-full sm:right-2 sm:top-2"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            />
          )}
        </button>

        {/* 3. Journal & Gemini AI */}
        <button
          type="button"
          onClick={onOpenAiDrawer}
          className="relative flex h-[38px] w-[32px] items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-[44px] sm:w-[42px]"
          style={{ color: 'var(--ink-secondary)' }}
          aria-label="Journal & AI"
          title="Coach Notes (.md) & Gemini AI"
        >
          <Sparkles className="h-[17px] w-[17px] sm:h-[19px] sm:w-[19px]" strokeWidth={1.75} />
          {isAiConnected && (
            <span
              className="absolute right-1 top-1.5 h-2 w-2 rounded-full sm:right-2 sm:top-2"
              style={{ backgroundColor: 'var(--steer-confirm)' }}
            />
          )}
        </button>

        {/* 4. Session History & Saved */}
        <button
          type="button"
          onClick={onOpenHistory}
          className="flex h-[38px] w-[32px] items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-[44px] sm:w-[42px]"
          style={{ color: 'var(--ink-secondary)' }}
          aria-label="History & Saved Etudes"
          title="History & Saved Etudes"
        >
          <Clock className="h-[17px] w-[17px] sm:h-[19px] sm:w-[19px]" strokeWidth={1.75} />
        </button>

        {/* 5. Stand Display & Ergonomics */}
        <button
          type="button"
          onClick={onToggleDisplayPopover}
          className="flex h-[38px] w-[32px] items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-[44px] sm:w-[42px]"
          style={{
            backgroundColor: displayPopoverOpen ? 'var(--bg-elevated)' : 'transparent',
            color: displayPopoverOpen ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            border: displayPopoverOpen ? '1px solid var(--border-strong)' : '1px solid transparent',
          }}
          aria-label="Stand Display Settings"
          aria-expanded={displayPopoverOpen}
          title="Stand Display & Ergonomics"
        >
          <Sun className="h-[17px] w-[17px] sm:h-[19px] sm:w-[19px]" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
};
