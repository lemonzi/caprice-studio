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
  WorkoutFocusMode,
} from '../types/etude';

export interface TopBarProps {
  etude: Etude | null;
  repertoireSource: RepertoireSourceMode;
  classicsFavoritesOnly?: boolean;
  favoriteClassicsCount?: number;
  hasCustomClassicsFilter?: boolean;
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
  etude: _etude,
  repertoireSource,
  classicsFavoritesOnly = false,
  favoriteClassicsCount = 0,
  hasCustomClassicsFilter = false,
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
  const steerBadgeText = activeSteer?.summaryLabel ?? null;

  const hasCustomFocus =
    repertoireSource === 'classics'
      ? Boolean(classicsFavoritesOnly || hasCustomClassicsFilter)
      : focusMode !== 'auto_mix' || physicalState !== 'fresh';
  const dotCount = Math.min(8, Math.max(6, sessionCompletedCount));

  return (
    <header
      className="no-print relative z-10 flex min-h-[52px] shrink-0 items-center justify-between gap-1.5 px-2 py-1.5 sm:gap-2 sm:px-4 md:min-h-[56px]"
      style={{
        backgroundColor: 'var(--bg-shell)',
        borderBottom: '1px solid var(--border-subtle)',
        paddingTop: 'max(6px, env(safe-area-inset-top))',
      }}
    >
      {/* Left Cluster: Brand + 2-Way Studio/Classics Toggle + Active Filters */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <span
          className="hidden shrink-0 select-none pl-0.5 pr-1 font-serif text-[21px] font-semibold italic leading-none tracking-[-0.02em] sm:inline-block"
          style={{ color: 'var(--accent-primary)' }}
          aria-label="Caprice Studio"
          title="Caprice Studio"
        >
          Caprice
        </span>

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
              { id: 'studio', label: 'Studio', title: 'AI-Composed Violin Etudes' },
              { id: 'classics', label: 'Classics', title: 'Classic Violin Etude Books' },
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

        {repertoireSource === 'classics' && classicsFavoritesOnly && (
          <button
            type="button"
            onClick={onOpenWorkoutMix}
            className="flex min-h-[30px] shrink-0 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold transition-transform active:scale-95 sm:min-h-[32px] sm:text-[12px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
              border: '1px solid var(--accent-primary)',
            }}
            title={
              favoriteClassicsCount > 0
                ? `Practicing from ★ ${favoriteClassicsCount} bookmarked Classics — click to adjust`
                : 'Favorites Only is active — bookmark a Classics etude with ★ first'
            }
            aria-label="Classics Favorites Only mode active"
          >
            <span aria-hidden="true">★</span>
            <span className="hidden sm:inline">Favorites</span>
            {favoriteClassicsCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums">
                {favoriteClassicsCount}
              </span>
            )}
          </button>
        )}

        {repertoireSource === 'studio' && isAiConnected && steerBadgeText && (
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
