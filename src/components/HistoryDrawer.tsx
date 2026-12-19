import React, { useState } from 'react';
import { Bookmark, Clock, PlayCircle, Sparkles, X } from 'lucide-react';
import { isSameBookmarkTarget } from '../engine/storage';
import type {
  BookmarkedEtude,
  Etude,
  SkillId,
} from '../types/etude';

export interface HistoryDrawerProps {
  open: boolean;
  currentEtudeId: string;
  sessionEtudes: Etude[];
  bookmarks: BookmarkedEtude[];
  onOpenEtude: (etude: Etude) => void;
  onToggleBookmark: (etude: Etude) => void;
  onClose: () => void;
}

const SKILL_LABELS: Record<SkillId, string> = {
  shifting: 'Shifting',
  arpeggios: 'Arpeggios',
  double_stops: 'Double Stops',
  crossed_double_stops: 'Crossed-Finger DS',
  bowing: 'Bowing',
  agility: 'Agility',
};

function formatTimeAgo(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  open,
  currentEtudeId,
  sessionEtudes,
  bookmarks,
  onOpenEtude,
  onToggleBookmark,
  onClose,
}) => {
  const [tab, setTab] = useState<'recent' | 'saved'>('recent');

  if (!open) return null;

  const isEtudeSaved = (id: string) =>
    bookmarks.some((b) => isSameBookmarkTarget(b.etude.id, id));

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      style={{
        backgroundColor: 'rgba(20, 18, 16, 0.34)',
        backdropFilter: 'blur(4px)',
      }}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Session and Saved Etudes"
        className="flex h-full w-full flex-col sm:w-[440px] sm:rounded-l-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderLeft: '1px solid var(--border-strong)',
          color: 'var(--ink-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="font-serif text-[22px] font-semibold leading-tight">
              Session &amp; Saved Etudes
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Reopen any study from today or your conservatory library
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ color: 'var(--ink-secondary)' }}
            aria-label="Close history drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="shrink-0 px-5 pt-3">
          <div
            className="grid grid-cols-2 gap-1 rounded-xl p-1"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setTab('recent')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold"
              style={{
                backgroundColor: tab === 'recent' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'recent' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              }}
            >
              <Clock className="h-4 w-4" />
              <span>Recent ({sessionEtudes.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('saved')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold"
              style={{
                backgroundColor: tab === 'saved' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'saved' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              }}
            >
              <Bookmark className="h-4 w-4" />
              <span>Saved ★ ({bookmarks.length})</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'recent' ? (
            <div className="space-y-3">
              {sessionEtudes.length > 0 ? (
                <div>
                  <div
                    className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    Today on the Stand
                  </div>
                  <div className="space-y-2">
                    {[...sessionEtudes].reverse().map((etude) => {
                      const isCurrent = etude.id === currentEtudeId;
                      const isSaved = isEtudeSaved(etude.id);
                      const providerLabel =
                        etude.llmMeta?.provider === 'agy_harness' ? 'AGY' : 'Gemini';
                      return (
                        <div
                          key={etude.id}
                          className="rounded-xl p-3"
                          style={{
                            backgroundColor: isCurrent ? 'var(--accent-soft)' : 'var(--bg-paper)',
                            border: isCurrent
                              ? '1px solid var(--accent-primary)'
                              : '1px solid var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-serif text-[16px] font-semibold leading-snug">
                                {etude.title}
                              </div>
                              <div
                                className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]"
                                style={{ color: 'var(--ink-secondary)' }}
                              >
                                <span>{SKILL_LABELS[etude.skillId]}</span>
                                <span>·</span>
                                <span>{etude.keySignature}</span>
                                <span>·</span>
                                <span>{etude.tempoMarking}</span>
                                {etude.source === 'llm' && (
                                  <span
                                    className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
                                    style={{
                                      backgroundColor: 'var(--bg-subtle)',
                                      color: 'var(--steer-confirm)',
                                    }}
                                  >
                                    <Sparkles className="h-2.5 w-2.5" />
                                    {providerLabel}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onToggleBookmark(etude)}
                                className="flex h-9 w-9 items-center justify-center rounded-lg"
                                style={{
                                  color: isSaved ? 'var(--accent-primary)' : 'var(--ink-muted)',
                                }}
                                aria-label={isSaved ? 'Remove bookmark' : 'Bookmark etude'}
                              >
                                <Bookmark
                                  className="h-4 w-4"
                                  fill={isSaved ? 'currentColor' : 'none'}
                                />
                              </button>
                              {!isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenEtude(etude);
                                    onClose();
                                  }}
                                  className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-primary)',
                                    color: 'var(--accent-primary-ink)',
                                  }}
                                >
                                  <PlayCircle className="h-3.5 w-3.5" />
                                  <span>Open</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div
                  className="rounded-2xl p-6 text-center text-[13.5px]"
                  style={{
                    backgroundColor: 'var(--bg-paper)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Your played etudes will appear here as you practice.
                </div>
              )}
            </div>
          ) : bookmarks.length === 0 ? (
            <div
              className="rounded-2xl p-6 text-center text-[13.5px]"
              style={{
                backgroundColor: 'var(--bg-paper)',
                color: 'var(--ink-muted)',
              }}
            >
              Tap the bookmark icon in the top bar whenever a Kreutzer or Polo etude feels worth
              revisiting.
            </div>
          ) : (
            <div className="space-y-2.5">
              {bookmarks.map((saved) => {
                const isCurrent = saved.etude.id === currentEtudeId;
                return (
                  <div
                    key={saved.etude.id}
                    className="rounded-xl p-3.5"
                    style={{
                      backgroundColor: isCurrent ? 'var(--accent-soft)' : 'var(--bg-paper)',
                      border: isCurrent
                        ? '1px solid var(--accent-primary)'
                        : '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-serif text-[17px] font-semibold leading-snug">
                          {saved.etude.title}
                        </div>
                        <div
                          className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          <span>{SKILL_LABELS[saved.etude.skillId]}</span>
                          <span>·</span>
                          <span>{saved.etude.keySignature}</span>
                          <span>·</span>
                          <span>Saved {formatTimeAgo(saved.savedAt)}</span>
                        </div>
                        {saved.etude.coachingNote && (
                          <p
                            className="mt-1.5 line-clamp-2 font-serif text-[13px] italic"
                            style={{ color: 'var(--ink-secondary)' }}
                          >
                            {saved.etude.coachingNote}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(saved.etude)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                        style={{ color: 'var(--accent-primary)' }}
                        aria-label="Remove bookmark"
                      >
                        <Bookmark className="h-4 w-4" fill="currentColor" />
                      </button>
                    </div>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenEtude(saved.etude);
                          onClose();
                        }}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-semibold transition-transform active:scale-95"
                        style={{
                          backgroundColor: 'var(--accent-primary)',
                          color: 'var(--accent-primary-ink)',
                        }}
                      >
                        <PlayCircle className="h-4 w-4" />
                        <span>Open on Stand</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
