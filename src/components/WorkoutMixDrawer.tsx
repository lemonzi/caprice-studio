import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  Compass,
  PlayCircle,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  REFERENCE_BOWING_VARIANTS,
  getBookmarkedReferenceIds,
  getReferenceComposers,
  getReferenceExcerpts,
  normalizeReferenceId,
  resolveClassicCandidates,
} from '../engine/referenceLibrary';
import {
  ALL_SKILL_IDS,
  type ComfortLevel,
  type PhysicalState,
  type PlayerProfile,
  type RepertoireSourceMode,
  type SessionSteer,
  type SkillId,
  type WorkoutFocusMode,
} from '../types/etude';

export interface WorkoutMixDrawerProps {
  open: boolean;
  profile: PlayerProfile;
  repertoireSource: RepertoireSourceMode;
  selectedClassicComposers: readonly string[];
  classicsFavoritesOnly: boolean;
  activeReferenceId: string | null;
  referenceBowingVariant: string;
  focusMode: WorkoutFocusMode;
  physicalState: PhysicalState;
  activeSteer: SessionSteer | null;
  onSelectRepertoireSource: (mode: RepertoireSourceMode) => void;
  onToggleClassicComposer: (composer: string) => void;
  onResetClassicComposers: () => void;
  onToggleClassicsFavoritesOnly: () => void;
  onSelectReferenceExcerpt: (excerptId: string, bowingVariant?: string) => void;
  onSelectReferenceBowing: (bowingVariant: string) => void;
  onSelectFocusMode: (mode: WorkoutFocusMode) => void;
  onSelectPhysicalState: (state: PhysicalState) => void;
  onSelectComfortLevel: (level: ComfortLevel) => void;
  onClearSteer: () => void;
  onClose: () => void;
}

const SKILL_DISPLAY: Record<SkillId, { name: string; short: string }> = {
  shifting: { name: 'Shifting', short: 'Shifting' },
  arpeggios: { name: 'Arpeggios', short: 'Arpeggios' },
  double_stops: { name: 'Polo Double Stops', short: 'Double Stops' },
  crossed_double_stops: { name: 'Crossed-Finger DS', short: 'Crossed DS' },
  bowing: { name: 'Kreutzer Bowing', short: 'Bowing' },
  agility: { name: 'Agility & Trills', short: 'Agility' },
};

const FOCUS_PRESETS: ReadonlyArray<{
  id: WorkoutFocusMode;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'polo_crossed',
    title: 'Polo Crossed-Finger',
    subtitle: '3→2 & 2→1 crossings, anchor prep',
  },
  {
    id: 'polo_double_stops',
    title: 'Polo Double Stops',
    subtitle: 'Singing 3rds, 6ths & octaves',
  },
  {
    id: 'kreutzer_bowing',
    title: 'Kreutzer Bowing',
    subtitle: 'Détaché, martelé, bariolage & slurs',
  },
  {
    id: 'shifting_arpeggios',
    title: 'Shifting & Arpeggios',
    subtitle: 'Positions I–V & broken chords',
  },
  {
    id: 'agility',
    title: 'Agility & Trills',
    subtitle: 'Clean finger action & ornaments',
  },
  {
    id: 'gentle_warmup',
    title: 'Gentle Warm-Up',
    subtitle: 'Open resonances, low hand strain',
  },
];

const PHYSICAL_STATE_PILLS: ReadonlyArray<{
  id: PhysicalState;
  label: string;
  hint: string;
}> = [
  { id: 'fresh', label: 'Fresh', hint: 'Full Kreutzer & Polo mix' },
  { id: 'left_hand_recovery', label: 'LH Recovery', hint: 'Bow-focused, 1st–3rd pos' },
  { id: 'bow_arm_recovery', label: 'Bow Arm Recovery', hint: 'Slow singing cantabile' },
];

const COMFORT_LEVEL_OPTIONS: ReadonlyArray<{
  id: ComfortLevel;
  label: string;
  description: string;
}> = [
  {
    id: 'gentle_warmup',
    label: 'Gentle Warm-Up',
    description: '1st–3rd position, open resonances & easy flow',
  },
  {
    id: 'returning_flow',
    label: 'Returning Flow',
    description: 'Balanced Kreutzer & Polo cantabile conditioning',
  },
  {
    id: 'athletic_conditioning',
    label: 'Athletic Conditioning',
    description: 'Brisk bowings, 5th position & crossed double stops',
  },
  {
    id: 'virtuoso_stretch',
    label: 'Virtuoso Stretch',
    description: 'Upper positions, tenths, octaves & concert agility',
  },
];

export const WorkoutMixDrawer: React.FC<WorkoutMixDrawerProps> = ({
  open,
  profile,
  repertoireSource,
  selectedClassicComposers,
  classicsFavoritesOnly,
  activeReferenceId,
  referenceBowingVariant,
  focusMode,
  physicalState,
  activeSteer,
  onSelectRepertoireSource,
  onToggleClassicComposer,
  onResetClassicComposers,
  onToggleClassicsFavoritesOnly,
  onSelectReferenceExcerpt,
  onSelectReferenceBowing,
  onSelectFocusMode,
  onSelectPhysicalState,
  onSelectComfortLevel,
  onClearSteer,
  onClose,
}) => {
  const [classicsQuery, setClassicsQuery] = useState('');
  const [classicsSkillFilter, setClassicsSkillFilter] = useState<'all' | SkillId>('all');

  const referenceComposers = getReferenceComposers();
  const referenceExcerpts = getReferenceExcerpts();
  const activeComfort = profile.preferences.comfortLevel ?? 'returning_flow';
  const favoriteIds = getBookmarkedReferenceIds(profile.bookmarks);
  const favoriteIdSet = new Set(favoriteIds);
  const resolved = resolveClassicCandidates({
    selectedComposers: selectedClassicComposers,
    favoritesOnly: classicsFavoritesOnly,
    favoriteIds,
    allExcerpts: referenceExcerpts,
    allComposers: referenceComposers,
  });
  const activeComposers = resolved.activeComposers;
  const favoritesCount = resolved.favoriteExcerpts.length;
  const isAllComposersSelected = activeComposers.length >= referenceComposers.length;

  const filteredExcerpts = useMemo(() => {
    const q = classicsQuery.trim().toLowerCase();
    return resolved.candidates.filter((excerpt) => {
      if (classicsSkillFilter !== 'all' && excerpt.skill !== classicsSkillFilter) {
        return false;
      }
      if (!q) return true;
      return (
        excerpt.workTitle.toLowerCase().includes(q) ||
        excerpt.composer.toLowerCase().includes(q) ||
        excerpt.sectionLabel.toLowerCase().includes(q) ||
        excerpt.keySignature.toLowerCase().includes(q) ||
        excerpt.skill.replace(/_/g, ' ').toLowerCase().includes(q)
      );
    });
  }, [classicsQuery, classicsSkillFilter, resolved.candidates]);

  if (!open) return null;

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
        aria-label="Practice Focus and Skill Radar"
        className="flex h-full w-full flex-col sm:w-[464px] sm:rounded-l-2xl"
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
              Practice Focus &amp; Repertoire
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Switch between Studio generative studies &amp; Classic violin repertoire
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ color: 'var(--ink-secondary)' }}
            aria-label="Close practice focus drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Synced 2-Way Studio / Classics Toggle */}
        <div className="shrink-0 px-5 pt-3">
          <div
            className="grid grid-cols-2 gap-1 rounded-xl p-1"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
            role="group"
            aria-label="Repertoire Mode"
          >
            <button
              type="button"
              onClick={() => onSelectRepertoireSource('studio')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold"
              style={{
                backgroundColor: repertoireSource === 'studio' ? 'var(--bg-elevated)' : 'transparent',
                color: repertoireSource === 'studio' ? 'var(--accent-primary)' : 'var(--ink-secondary)',
              }}
              aria-pressed={repertoireSource === 'studio'}
            >
              <Sparkles className="h-4 w-4" />
              <span>Studio (Generative)</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectRepertoireSource('classics')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold"
              style={{
                backgroundColor: repertoireSource === 'classics' ? 'var(--bg-elevated)' : 'transparent',
                color: repertoireSource === 'classics' ? 'var(--accent-primary)' : 'var(--ink-secondary)',
              }}
              aria-pressed={repertoireSource === 'classics'}
            >
              <BookOpen className="h-4 w-4" />
              <span>Classics</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {repertoireSource === 'classics' ? (
            <>
              {/* Favorites Only Toggle */}
              <section>
                <button
                  type="button"
                  role="switch"
                  aria-checked={classicsFavoritesOnly}
                  onClick={onToggleClassicsFavoritesOnly}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors"
                  style={{
                    backgroundColor: classicsFavoritesOnly ? 'var(--accent-soft)' : 'var(--bg-paper)',
                    border: classicsFavoritesOnly
                      ? '1.5px solid var(--accent-primary)'
                      : '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <div
                      className="flex items-center gap-1.5 text-[13.5px] font-semibold"
                      style={{
                        color: classicsFavoritesOnly ? 'var(--accent-primary)' : 'var(--ink-primary)',
                      }}
                    >
                      <Star
                        className="h-4 w-4 shrink-0"
                        fill={classicsFavoritesOnly ? 'currentColor' : 'none'}
                        strokeWidth={2}
                      />
                      <span>Favorites Only</span>
                      <span className="font-mono text-[12px] opacity-80 tabular-nums">
                        (★ {favoritesCount})
                      </span>
                    </div>
                    <p
                      className="mt-0.5 text-[11.5px] leading-snug"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {favoritesCount === 0
                        ? 'Bookmark a Classics etude with ★ in the top bar first'
                        : classicsFavoritesOnly
                          ? resolved.fallbackReason === 'no_favorites_for_authors'
                            ? `0 favorites match selected authors — playing from all ★ ${favoritesCount} favorites`
                            : `AI & Shuffle strictly pick from your ★ ${resolved.matchingFavorites.length} bookmarked Classics`
                          : 'Practice only your bookmarked Classics in AI & Shuffle modes'}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
                    style={{
                      backgroundColor: classicsFavoritesOnly
                        ? 'var(--accent-primary)'
                        : 'var(--border-strong)',
                    }}
                  >
                    <span
                      className="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform"
                      style={{
                        transform: classicsFavoritesOnly ? 'translateX(22px)' : 'translateX(4px)',
                      }}
                    />
                  </span>
                </button>

                {classicsFavoritesOnly && resolved.fallbackReason === 'no_favorites_for_authors' && (
                  <div
                    className="mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <span>No favorites under the active authors below.</span>
                    <button
                      type="button"
                      onClick={onResetClassicComposers}
                      className="shrink-0 font-semibold underline-offset-2 hover:underline"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      Show all authors
                    </button>
                  </div>
                )}
              </section>

              {/* Composer / Author Mix Checkboxes */}
              <section>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    Authors to Mix (Next Etude →)
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                      {activeComposers.length}/{referenceComposers.length} active
                    </span>
                    {!isAllComposersSelected && (
                      <button
                        type="button"
                        onClick={onResetClassicComposers}
                        className="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-primary)',
                        }}
                        title="Select all Classic authors"
                      >
                        All
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className="grid max-h-[216px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5"
                  role="group"
                  aria-label="Classic authors to mix"
                >
                  {referenceComposers.map((composer) => {
                    const checked = activeComposers.includes(composer);
                    const totalCount = referenceExcerpts.filter((e) => e.composer === composer).length;
                    const favCount = resolved.favoriteExcerpts.filter((e) => e.composer === composer).length;
                    const isLastChecked = checked && activeComposers.length <= 1;
                    return (
                      <button
                        key={composer}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-disabled={isLastChecked}
                        onClick={() => {
                          if (!isLastChecked) onToggleClassicComposer(composer);
                        }}
                        title={
                          isLastChecked
                            ? 'Keep at least one author selected'
                            : `Toggle ${composer} in Classics mix (${totalCount} excerpts${favCount > 0 ? `, ★ ${favCount} favorited` : ''})`
                        }
                        className="flex min-h-[36px] min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors"
                        style={{
                          backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: checked ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                          border: checked
                            ? '1px solid var(--accent-primary)'
                            : '1px solid var(--border-subtle)',
                        }}
                      >
                        <span
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded"
                          style={{
                            backgroundColor: checked ? 'var(--accent-primary)' : 'var(--bg-elevated)',
                            color: checked ? 'var(--accent-primary-ink)' : 'transparent',
                            border: checked ? 'none' : '1px solid var(--border-strong)',
                          }}
                        >
                          <Check className="h-3 w-3" strokeWidth={2.5} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{composer}</span>
                        <span className="shrink-0 font-mono text-[10.5px] opacity-75 tabular-nums">
                          {classicsFavoritesOnly && favoritesCount > 0
                            ? `★${favCount}`
                            : `(${totalCount})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Bowing Variants for Classics */}
              <section>
                <div
                  className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  Bowing Practice Variant (where supported)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {REFERENCE_BOWING_VARIANTS.map((variant) => {
                    const active = referenceBowingVariant === variant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => onSelectReferenceBowing(variant.id)}
                        className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent-primary-ink)' : 'var(--ink-primary)',
                        }}
                        aria-pressed={active}
                        title={variant.description}
                      >
                        {variant.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Classic Master Excerpts Catalog */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {resolved.usingFavoritesPool
                      ? `Favorited Classics (${filteredExcerpts.length})`
                      : `Classic Master Excerpts (${filteredExcerpts.length})`}
                  </div>
                  <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    Whole works · adaptive pages
                  </span>
                </div>

                {/* Search & Skill Filter */}
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                      style={{ color: 'var(--ink-muted)' }}
                    />
                    <input
                      type="search"
                      value={classicsQuery}
                      onChange={(e) => setClassicsQuery(e.target.value)}
                      placeholder="Search title, composer, key (e.g. Gm, thirds)…"
                      aria-label="Search classic excerpts"
                      className="selectable-text min-h-[38px] w-full rounded-xl pl-8 pr-8 text-[12.5px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-paper)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                    {classicsQuery && (
                      <button
                        type="button"
                        onClick={() => setClassicsQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setClassicsSkillFilter('all')}
                      aria-pressed={classicsSkillFilter === 'all'}
                      className="rounded-lg px-2 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor:
                          classicsSkillFilter === 'all' ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                        color:
                          classicsSkillFilter === 'all'
                            ? 'var(--accent-primary-ink)'
                            : 'var(--ink-secondary)',
                      }}
                    >
                      All Skills
                    </button>
                    {ALL_SKILL_IDS.map((skillId) => {
                      const active = classicsSkillFilter === skillId;
                      return (
                        <button
                          key={skillId}
                          type="button"
                          onClick={() => setClassicsSkillFilter(active ? 'all' : skillId)}
                          aria-pressed={active}
                          className="rounded-lg px-2 py-1 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                            color: active ? 'var(--accent-primary-ink)' : 'var(--ink-secondary)',
                          }}
                        >
                          {SKILL_DISPLAY[skillId].short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredExcerpts.length === 0 ? (
                  <div
                    className="rounded-xl p-4 text-center text-[12.5px]"
                    style={{
                      backgroundColor: 'var(--bg-paper)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    No classic works match that filter.
                  </div>
                ) : (
                <div className="space-y-2">
                  {filteredExcerpts.map((excerpt) => {
                    const isActive = activeReferenceId
                      ? normalizeReferenceId(activeReferenceId) === excerpt.id
                      : false;
                    const isFav = favoriteIdSet.has(excerpt.id);
                    return (
                      <button
                        key={excerpt.id}
                        type="button"
                        onClick={() => {
                          onSelectReferenceExcerpt(excerpt.id, referenceBowingVariant);
                          onClose();
                        }}
                        className="flex w-full items-start justify-between gap-3 rounded-xl p-3 text-left transition-transform active:scale-[0.99]"
                        style={{
                          backgroundColor: isActive ? 'var(--accent-soft)' : 'var(--bg-paper)',
                          border: isActive
                            ? '1.5px solid var(--accent-primary)'
                            : '1px solid var(--border-subtle)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--accent-primary)' }}>
                            <span>{excerpt.composer}</span>
                            {isFav && (
                              <Star
                                className="h-3 w-3 shrink-0"
                                fill="currentColor"
                                aria-label="Bookmarked favorite"
                              />
                            )}
                          </div>
                          <div className="mt-0.5 font-serif text-[16px] font-semibold leading-snug">
                            {excerpt.workTitle}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                            {excerpt.sectionLabel}
                          </div>
                          <div
                            className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            <span>{excerpt.barCount} bars</span>
                            <span>·</span>
                            <span>{excerpt.keySignature}</span>
                            <span>·</span>
                            <span>Strings: {excerpt.targetStrings.join('·')}</span>
                            {excerpt.supportsBowingVariants && (
                              <>
                                <span>·</span>
                                <span>Bowing variants</span>
                              </>
                            )}
                          </div>
                        </div>
                        <PlayCircle
                          className="mt-1 h-5 w-5 shrink-0"
                          style={{ color: isActive ? 'var(--accent-primary)' : 'var(--ink-muted)' }}
                        />
                      </button>
                    );
                  })}
                </div>
                )}
              </section>
            </>
          ) : (
            <>
              {/* Section A: Auto Musical Mix Hero Card */}
              <section>
                <button
                  type="button"
                  onClick={() => onSelectFocusMode('auto_mix')}
                  className="w-full rounded-2xl p-4 text-left transition-transform active:scale-[0.99]"
                  style={{
                    backgroundColor:
                      focusMode === 'auto_mix' ? 'var(--accent-soft)' : 'var(--bg-paper)',
                    border:
                      focusMode === 'auto_mix'
                        ? '1.5px solid var(--accent-primary)'
                        : '1px solid var(--border-subtle)',
                  }}
                  aria-pressed={focusMode === 'auto_mix'}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Compass
                        className="h-4 w-4"
                        style={{ color: 'var(--accent-primary)' }}
                        strokeWidth={2}
                      />
                      <span className="text-[14px] font-semibold">
                        Auto Musical Mix
                      </span>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor:
                          focusMode === 'auto_mix' ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                        color:
                          focusMode === 'auto_mix'
                            ? 'var(--accent-primary-ink)'
                            : 'var(--ink-secondary)',
                      }}
                    >
                      {focusMode === 'auto_mix' ? 'Active' : 'Recommended'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                    Balances Kreutzer bowing &amp; agility with Polo double stops and shifting, weaving
                    in left-hand recovery automatically.
                  </p>
                </button>
              </section>

              {/* Section B: Manual Physical State & Active Steer */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <div
                    className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    <Activity className="h-3.5 w-3.5" />
                    <span>Physical State</span>
                  </div>
                  {(activeSteer || physicalState !== 'fresh') && (
                    <button
                      type="button"
                      onClick={onClearSteer}
                      className="inline-flex items-center gap-1 text-[11.5px] font-semibold"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset to Fresh
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {PHYSICAL_STATE_PILLS.map((pill) => {
                    const active = physicalState === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => onSelectPhysicalState(pill.id)}
                        className="flex min-h-[60px] flex-col justify-between rounded-xl p-2.5 text-left transition-transform active:scale-95"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-paper)',
                          color: active ? 'var(--accent-primary-ink)' : 'var(--ink-primary)',
                          border: active
                            ? '1px solid var(--accent-primary)'
                            : '1px solid var(--border-subtle)',
                        }}
                        aria-pressed={active}
                      >
                        <span className="text-[12.5px] font-semibold leading-tight">{pill.label}</span>
                        <span
                          className="text-[10.5px] leading-tight"
                          style={{ opacity: active ? 0.88 : 0.7 }}
                        >
                          {pill.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeSteer?.summaryLabel && (
                  <div
                    className="mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <span className="truncate">
                      Active steer:{' '}
                      <strong style={{ color: 'var(--ink-primary)' }}>{activeSteer.summaryLabel}</strong>
                    </span>
                    {activeSteer.remainingEtudes !== undefined && activeSteer.remainingEtudes > 0 && (
                      <span className="shrink-0 font-mono text-[11px] tabular-nums">
                        {activeSteer.remainingEtudes} left
                      </span>
                    )}
                  </div>
                )}
              </section>

              {/* Section C: Comfort Level Selector (NO numeric difficulty grading pills) */}
              <section>
                <div
                  className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Comfort Level</span>
                </div>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Comfort Level">
                  {COMFORT_LEVEL_OPTIONS.map((opt) => {
                    const active = activeComfort === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSelectComfortLevel(opt.id)}
                        className="rounded-xl p-3 text-left transition-transform active:scale-[0.98]"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-paper)',
                          border: active
                            ? '1.5px solid var(--accent-primary)'
                            : '1px solid var(--border-subtle)',
                        }}
                        aria-pressed={active}
                      >
                        <div
                          className="text-[13px] font-semibold leading-snug"
                          style={{ color: active ? 'var(--accent-primary)' : 'var(--ink-primary)' }}
                        >
                          {opt.label}
                        </div>
                        <div
                          className="mt-0.5 text-[11px] leading-snug"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          {opt.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section D: Kreutzer & Polo Focus Presets */}
              <section>
                <div
                  className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  Style &amp; Focus Presets
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {FOCUS_PRESETS.map((preset) => {
                    const active = focusMode === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectFocusMode(preset.id)}
                        className="rounded-xl p-3 text-left transition-transform active:scale-[0.98]"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-paper)',
                          border: active
                            ? '1.5px solid var(--accent-primary)'
                            : '1px solid var(--border-subtle)',
                        }}
                        aria-pressed={active}
                      >
                        <div className="text-[13px] font-semibold leading-snug">{preset.title}</div>
                        <div
                          className="mt-0.5 text-[11px] leading-snug"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          {preset.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section E: 6-Axis SVG Technical Balance Radar */}
              <section className="pb-2">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    6-Axis Technical Balance
                  </div>
                  <span
                    className="font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {profile.totalEtudesCompleted} studies played
                  </span>
                </div>

                <div
                  className="rounded-2xl p-3"
                  style={{
                    backgroundColor: 'var(--bg-paper)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <SkillRadarSvg mastery={profile.mastery} />

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {ALL_SKILL_IDS.map((skillId) => {
                      const isFocused = focusMode === skillId;
                      return (
                        <button
                          key={skillId}
                          type="button"
                          onClick={() => onSelectFocusMode(isFocused ? 'auto_mix' : skillId)}
                          className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                          style={{
                            backgroundColor: isFocused ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                            color: isFocused ? 'var(--accent-primary-ink)' : 'var(--ink-primary)',
                          }}
                          aria-pressed={isFocused}
                          title="Tap to focus on this technique"
                        >
                          {SKILL_DISPLAY[skillId].name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};

interface SkillRadarSvgProps {
  mastery: PlayerProfile['mastery'];
}

const SkillRadarSvg: React.FC<SkillRadarSvgProps> = ({ mastery }) => {
  const cx = 150;
  const cy = 112;
  const maxR = 76;
  const count = ALL_SKILL_IDS.length;

  const pointAt = (index: number, radius: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  };

  const rings = [0.33, 0.66, 1.0];

  const dataPoints = ALL_SKILL_IDS.map((skillId, idx) => {
    const normalized = Math.max(0.15, Math.min(1, mastery[skillId].rating / 10));
    return pointAt(idx, normalized * maxR);
  });

  const polygonPath = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox="0 0 300 226"
      className="mx-auto h-[190px] w-full max-w-[300px]"
      role="img"
      aria-label="6-axis violin skill mastery radar chart"
    >
      {/* Concentric Hexagonal Webs */}
      {rings.map((ratio) => {
        const pts = ALL_SKILL_IDS.map((_, idx) => {
          const p = pointAt(idx, ratio * maxR);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }).join(' ');
        return (
          <polygon
            key={ratio}
            points={pts}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth={ratio === 1 ? 1.1 : 0.8}
            strokeDasharray={ratio === 1 ? undefined : '2 3'}
          />
        );
      })}

      {/* Radial Axis Spokes */}
      {ALL_SKILL_IDS.map((skillId, idx) => {
        const outer = pointAt(idx, maxR);
        return (
          <line
            key={skillId}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke="var(--border-subtle)"
            strokeWidth={1}
          />
        );
      })}

      {/* Filled Balance Polygon */}
      <polygon
        points={polygonPath}
        fill="var(--accent-primary)"
        fillOpacity={0.22}
        stroke="var(--accent-primary)"
        strokeWidth={2}
        strokeLinejoin="round"
      />

      {/* Vertex Dots */}
      {dataPoints.map((p, idx) => (
        <circle
          key={ALL_SKILL_IDS[idx]}
          cx={p.x}
          cy={p.y}
          r={3.8}
          fill="var(--accent-primary)"
          stroke="var(--bg-paper)"
          strokeWidth={1.5}
        />
      ))}

      {/* Axis Labels */}
      {ALL_SKILL_IDS.map((skillId, idx) => {
        const labelPos = pointAt(idx, maxR + 22);
        const anchor =
          Math.abs(labelPos.x - cx) < 10 ? 'middle' : labelPos.x > cx ? 'start' : 'end';
        const dy = idx === 0 ? -2 : idx === 3 ? 6 : 3;
        return (
          <text
            key={skillId}
            x={labelPos.x}
            y={labelPos.y + dy}
            textAnchor={anchor}
            fill="var(--ink-secondary)"
            fontSize="10.5"
            fontWeight="500"
            fontFamily="var(--font-sans)"
          >
            {SKILL_DISPLAY[skillId].short}
          </text>
        );
      })}
    </svg>
  );
};
