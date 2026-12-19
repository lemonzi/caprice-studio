import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import {
  buildJournalContextForLlm,
  JOURNAL_DRIVE_PATH,
  JOURNAL_FILENAME,
  type PracticeNotes,
} from '../engine/journal';
import {
  GEMINI_API_KEY_URL,
  GEMINI_DEFAULT_MODEL,
  isLlmReady,
} from '../engine/llmClient';
import type {
  AudioInputMode,
  LlmModelInfo,
  LlmProviderConfig,
  PlayerProfile,
} from '../types/etude';

export type AiDrawerTab = 'notes' | 'compose' | 'gemini';

export interface AiComposerDrawerProps {
  open: boolean;
  initialTab?: AiDrawerTab;
  profile: PlayerProfile;
  practiceNotes: PracticeNotes;
  llmConfig: LlmProviderConfig;
  agyHarnessAvailable: boolean;
  isComposing: boolean;
  onUpdatePracticeNotes: (patch: Partial<PracticeNotes>) => void;
  onClearShortTermNotes: () => void;
  onDownloadPracticeNotesMd: () => void;
  onImportPracticeNotesMd: (markdownText: string) => { ok: boolean; message: string };
  onResetPracticeNotes: () => void;
  onSaveLlmConfig: (config: LlmProviderConfig) => void;
  onFetchModels: (config: LlmProviderConfig) => Promise<LlmModelInfo[]>;
  onTestConnection: (
    config: LlmProviderConfig,
  ) => Promise<{ ok: boolean; latencyMs?: number; message: string }>;
  onComposeWithAi: (freeformPrompt: string) => void;
  onExportProfile: () => void;
  onImportProfile: (jsonText: string) => { ok: boolean; message: string };
  onResetProfile: () => void;
  onClose: () => void;
}

const INSPIRATION_CHIPS: readonly { label: string; prompt: string }[] = [
  {
    label: 'Lyrical Polo 6ths in G',
    prompt:
      'Compose a lyrical Enrico Polo style study in G major with singing sixths, gentle crossed-finger prep, and warm cantabile phrasing.',
  },
  {
    label: 'Kreutzer #2 Martelé Spark',
    prompt:
      'Create an energetic Kreutzer #2 inspired study in A major focusing on crisp martelé, string crossings, and hooked slurs.',
  },
  {
    label: 'Expressive Shifting Aria',
    prompt:
      'Write a singing D minor Kreutzer shifting study moving gracefully between 1st, 3rd, and 5th positions with guide-finger shifts.',
  },
  {
    label: 'Warm-Up Arpeggio Flow',
    prompt:
      'Gentle returning-violinist arpeggio study in D major across all four strings with open resonances and relaxed left hand.',
  },
  {
    label: 'Playful Bariolage in D',
    prompt:
      'Bright Kreutzer bariolage study in D major alternating stopped notes with ringing open A and E strings.',
  },
];

function renderBulletLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((l) => l.trim().replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);
}

export const AiComposerDrawer: React.FC<AiComposerDrawerProps> = ({
  open,
  initialTab = 'notes',
  profile,
  practiceNotes,
  llmConfig,
  agyHarnessAvailable,
  isComposing,
  onUpdatePracticeNotes,
  onClearShortTermNotes,
  onDownloadPracticeNotesMd,
  onImportPracticeNotesMd,
  onResetPracticeNotes,
  onSaveLlmConfig,
  onFetchModels,
  onTestConnection,
  onComposeWithAi,
  onExportProfile,
  onImportProfile,
  onResetProfile,
  onClose,
}) => {
  const [tab, setTab] = useState<AiDrawerTab>(initialTab);
  const [draft, setDraft] = useState<LlmProviderConfig>(llmConfig);
  const [showKey, setShowKey] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [notesMode, setNotesMode] = useState<'read' | 'edit'>('edit');
  const [journalContextExpanded, setJournalContextExpanded] = useState(false);

  const [fetchedModels, setFetchedModels] = useState<LlmModelInfo[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs?: number;
    message: string;
  } | null>(null);

  const [savedFeedback, setSavedFeedback] = useState(false);
  const [journalNotice, setJournalNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmResetJournal, setConfirmResetJournal] = useState(false);
  const [importNotice, setImportNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const journalFileInputRef = useRef<HTMLInputElement | null>(null);
  const profileFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setDraft(llmConfig);
      setTestResult(null);
      setFetchError(null);
      setSavedFeedback(false);
      setConfirmReset(false);
      setConfirmResetJournal(false);
      setImportNotice(null);
      setJournalNotice(null);
    }
  }, [open, initialTab, llmConfig]);

  if (!open) return null;

  const isAgyMode = draft.provider === 'agy_harness';
  const isConfigured = isLlmReady(draft, { agyHarnessAvailable });
  const journalContextPreview = buildJournalContextForLlm(practiceNotes);
  const shortTermBullets = renderBulletLines(practiceNotes.shortTermSession);
  const longTermBullets = renderBulletLines(practiceNotes.longTermStyle);

  const handleFetchModels = async () => {
    setIsFetchingModels(true);
    setFetchError(null);
    try {
      const models = await onFetchModels(draft);
      setFetchedModels(models);
      if (models.length === 0) {
        setFetchError('No models returned. You can still enter any Gemini Model ID manually.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not fetch live Gemini models.';
      setFetchError(msg);
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await onTestConnection(draft);
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = () => {
    const nextConfig: LlmProviderConfig =
      draft.provider === 'agy_harness'
        ? {
            ...draft,
            provider: 'agy_harness',
            enabled: true,
            apiKey: '',
          }
        : {
            ...draft,
            provider: 'gemini',
            enabled: Boolean(draft.apiKey.trim()),
            apiKey: draft.apiKey.trim(),
            model: draft.model.trim() || GEMINI_DEFAULT_MODEL,
          };
    onSaveLlmConfig(nextConfig);
    setDraft(nextConfig);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2200);
  };

  const handleSelectProvider = (provider: 'gemini' | 'agy_harness') => {
    setTestResult(null);
    setFetchError(null);
    const updated: LlmProviderConfig =
      provider === 'agy_harness'
        ? {
            ...draft,
            provider: 'agy_harness',
            enabled: true,
          }
        : {
            ...draft,
            provider: 'gemini',
            enabled: Boolean(draft.apiKey.trim()),
          };
    setDraft(updated);
    if (provider === 'agy_harness' && agyHarnessAvailable) {
      onSaveLlmConfig({ ...updated, apiKey: '' });
    }
  };

  const handleComposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      setTab('gemini');
      return;
    }
    onComposeWithAi(promptText.trim());
    onClose();
  };

  const handleImportJournalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportPracticeNotesMd(text);
      setJournalNotice(res);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportProfileFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportProfile(text);
      setImportNotice(res);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      style={{
        backgroundColor: 'rgba(20, 18, 16, 0.36)',
        backdropFilter: 'blur(4px)',
      }}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Journal and Gemini AI"
        className="flex h-full w-full flex-col sm:w-[480px] sm:rounded-l-2xl"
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
              Journal &amp; AI
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Holistic Coach Notes ({JOURNAL_FILENAME}) &amp; AI Backend
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ color: 'var(--ink-secondary)' }}
            aria-label="Close Journal and AI drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clean 3-Tab Navigation */}
        <div className="shrink-0 px-5 pt-3">
          <div
            className="grid grid-cols-3 gap-1 rounded-xl p-1"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setTab('notes')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold"
              style={{
                backgroundColor: tab === 'notes' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'notes' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              }}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Coach Notes</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('compose')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold"
              style={{
                backgroundColor: tab === 'compose' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'compose' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Compose</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('gemini')}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold"
              style={{
                backgroundColor: tab === 'gemini' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'gemini' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              }}
            >
              <Wifi className="h-3.5 w-3.5" />
              <span>AI Backend</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {tab === 'notes' && (
            <>
              {/* Transparency Banner + Read / Edit Mode Toggle */}
              <div
                className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[12px]"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <div className="min-w-0">
                  <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    Sent verbatim to {isAgyMode ? 'AGY Harness' : 'Gemini'} ({profile.totalEtudesCompleted} studies)
                  </div>
                  <div className="mt-0.5 text-[11px]">
                    Holistically updated — compact &amp; bounded, never a raw append log.
                  </div>
                </div>
                <div
                  className="flex shrink-0 rounded-lg p-0.5"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => setNotesMode('read')}
                    className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-semibold"
                    style={{
                      backgroundColor: notesMode === 'read' ? 'var(--bg-elevated)' : 'transparent',
                      color: notesMode === 'read' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    }}
                    aria-pressed={notesMode === 'read'}
                  >
                    <Eye className="h-3 w-3" />
                    <span>Read</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotesMode('edit')}
                    className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-semibold"
                    style={{
                      backgroundColor: notesMode === 'edit' ? 'var(--bg-elevated)' : 'transparent',
                      color: notesMode === 'edit' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    }}
                    aria-pressed={notesMode === 'edit'}
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                </div>
              </div>

              {/* Card 1: Today's Session Focus (Short-Term) */}
              <section
                className="rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="short-term-notes-editor"
                      className="text-[12.5px] font-semibold"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      Today&apos;s Session Focus (Short-Term)
                    </label>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Current hand feel, active steer &amp; temporary guardrails (max 6 bullets)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClearShortTermNotes();
                      setJournalNotice({
                        ok: true,
                        message: 'Archived today into Recent Sessions & started fresh.',
                      });
                    }}
                    className="shrink-0 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    New Session / Clear Today
                  </button>
                </div>

                {notesMode === 'edit' ? (
                  <textarea
                    id="short-term-notes-editor"
                    aria-label="Today's Session Focus Markdown"
                    rows={4}
                    value={practiceNotes.shortTermSession}
                    onChange={(e) =>
                      onUpdatePracticeNotes({ shortTermSession: e.target.value })
                    }
                    spellCheck={false}
                    className="selectable-text w-full rounded-xl p-2.5 font-mono text-[12px] leading-relaxed outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                ) : (
                  <ul className="space-y-1.5 text-[12.5px] leading-relaxed">
                    {shortTermBullets.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span style={{ color: 'var(--accent-primary)' }}>•</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Card 2: Recent Sessions (Max 3 Ring Buffer) */}
              <section
                className="rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="recent-sessions-editor"
                      className="text-[12.5px] font-semibold"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      Recent Sessions (Last 3)
                    </label>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Auto-distilled 1-line summary when you start a New Session (max 3 lines)
                    </div>
                  </div>
                </div>

                {notesMode === 'edit' ? (
                  <textarea
                    id="recent-sessions-editor"
                    aria-label="Recent Sessions (Last 3)"
                    rows={3}
                    value={(practiceNotes.recentSessions ?? []).join('\n')}
                    onChange={(e) =>
                      onUpdatePracticeNotes({
                        recentSessions: e.target.value
                          .split('\n')
                          .map((l) => l.replace(/^[-*•]\s*/, '').trim())
                          .filter(Boolean)
                          .slice(0, 3),
                      })
                    }
                    placeholder="Archived automatically when you tap New Session / Clear Today…"
                    spellCheck={false}
                    className="selectable-text w-full rounded-xl p-2.5 font-mono text-[11.5px] leading-relaxed outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                ) : (practiceNotes.recentSessions ?? []).length > 0 ? (
                  <ul className="space-y-1.5 text-[12px] leading-relaxed">
                    {practiceNotes.recentSessions.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span style={{ color: 'var(--accent-primary)' }}>•</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] italic" style={{ color: 'var(--ink-muted)' }}>
                    No prior sessions archived yet. Tap &ldquo;New Session / Clear Today&rdquo; after
                    practicing to keep a 3-line memory bridge.
                  </p>
                )}
              </section>

              {/* Card 3: Long-Term Playing Style */}
              <section
                className="rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="mb-2">
                  <label
                    htmlFor="long-term-notes-editor"
                    className="text-[12.5px] font-semibold"
                    style={{ color: 'var(--ink-primary)' }}
                  >
                    Long-Term Playing Style
                  </label>
                  <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    Enduring preferences, physical tendencies &amp; repertoire goals (max 8 bullets)
                  </div>
                </div>

                {notesMode === 'edit' ? (
                  <textarea
                    id="long-term-notes-editor"
                    aria-label="Long-Term Playing Style Markdown"
                    rows={5}
                    value={practiceNotes.longTermStyle}
                    onChange={(e) =>
                      onUpdatePracticeNotes({ longTermStyle: e.target.value })
                    }
                    spellCheck={false}
                    className="selectable-text w-full rounded-xl p-2.5 font-mono text-[12px] leading-relaxed outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                ) : (
                  <ul className="space-y-1.5 text-[12.5px] leading-relaxed">
                    {longTermBullets.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span style={{ color: 'var(--accent-primary)' }}>•</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* 1-Tap Download / Load / Reset .md */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={onDownloadPracticeNotesMd}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-semibold transition-transform active:scale-95"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-ink)',
                  }}
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Download .md</span>
                </button>

                <button
                  type="button"
                  onClick={() => journalFileInputRef.current?.click()}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium transition-transform active:scale-95"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>Load .md</span>
                </button>

                {!confirmResetJournal ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetJournal(true)}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--rate-rough)',
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>Reset</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onResetPracticeNotes();
                      setConfirmResetJournal(false);
                      setJournalNotice({ ok: true, message: 'Practice notes reset to defaults.' });
                    }}
                    className="flex min-h-[42px] items-center justify-center rounded-xl px-2 text-[12px] font-semibold text-white"
                    style={{ backgroundColor: 'var(--rate-rough)' }}
                  >
                    Confirm?
                  </button>
                )}
              </div>

              <input
                ref={journalFileInputRef}
                type="file"
                accept=".md,text/markdown,text/plain"
                className="hidden"
                onChange={handleImportJournalFile}
              />

              {journalNotice && (
                <div
                  className="rounded-xl px-3 py-2 text-[12px]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: journalNotice.ok ? 'var(--steer-confirm)' : 'var(--rate-rough)',
                  }}
                >
                  {journalNotice.message}
                </div>
              )}

              {/* Google Drive Sync Note */}
              <div
                className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11.5px] leading-snug"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <Cloud className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                <span>
                  This exact <code className="font-mono text-[11px]">{JOURNAL_FILENAME}</code> file
                  is what syncs to{' '}
                  <strong style={{ color: 'var(--ink-primary)' }}>{JOURNAL_DRIVE_PATH}</strong> when
                  Drive sync is enabled.
                </span>
              </div>

              {/* Preview Exact Context Sent to Gemini */}
              <section
                className="rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setJournalContextExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-[12px] font-semibold"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <span>View exact Markdown context sent to {isAgyMode ? 'AGY Harness' : 'Gemini'}</span>
                  {journalContextExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {journalContextExpanded && (
                  <pre
                    className="selectable-text mt-2.5 max-h-[200px] overflow-auto whitespace-pre-wrap rounded-xl p-3 font-mono text-[11px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {journalContextPreview}
                  </pre>
                )}
              </section>
            </>
          )}

          {tab === 'compose' && (
            <>
              {/* Active AI Backend Status Banner */}
              <div
                className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor:
                          isAgyMode
                            ? agyHarnessAvailable
                              ? 'var(--steer-confirm)'
                              : 'var(--rate-stretch)'
                            : isConfigured
                              ? 'var(--steer-confirm)'
                              : 'var(--ink-muted)',
                      }}
                    />
                    <span className="truncate">
                      {isAgyMode
                        ? agyHarnessAvailable
                          ? 'AGY Harness · Connected (No API Key)'
                          : 'AGY Harness · Only available inside AGY'
                        : isConfigured
                          ? `Google Gemini · ${draft.model}`
                          : 'AI Backend not connected yet'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {isAgyMode
                      ? 'AGY subagents compose & steer etudes directly + 5-pass playability validator'
                      : isConfigured
                        ? 'Pure Gemini Etude Composer + 5-pass violin playability validator'
                        : 'Connect a Google AI Studio key or enable AGY Harness to compose Studio etudes and steer Classics.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('gemini')}
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {isConfigured ? 'Switch' : 'Connect'}
                </button>
              </div>

              {/* Natural-Language Compose Request */}
              <form onSubmit={handleComposeSubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="ai-compose-prompt"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    Ask {isAgyMode ? 'AGY' : 'Gemini'} for a Custom Kreutzer or Polo Etude
                  </label>
                  <textarea
                    id="ai-compose-prompt"
                    rows={3}
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder="e.g. A lyrical Polo-style study in E minor with singing thirds and gentle 3rd-position shifts…"
                    className="selectable-text w-full rounded-xl p-3 text-[13.5px] leading-relaxed outline-none"
                    style={{
                      backgroundColor: 'var(--bg-paper)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>

                {/* 1-Tap Musical Inspiration Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {INSPIRATION_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => setPromptText(chip.prompt)}
                      className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-transform active:scale-95"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={isComposing}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-semibold transition-transform active:scale-[0.98] disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-ink)',
                  }}
                >
                  {isComposing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Composing…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>
                        {isAgyMode
                          ? 'Compose on Stand with AGY'
                          : isConfigured
                            ? 'Compose on Stand with Gemini'
                            : 'Connect AI Backend to Compose'}
                      </span>
                    </>
                  )}
                </button>
              </form>

              {/* Profile Portability & Reset */}
              <section
                className="space-y-2.5 border-t pt-4"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  Saved Bookmarks &amp; Session Backup (API Keys Excluded)
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={onExportProfile}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => profileFileInputRef.current?.click()}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import</span>
                  </button>

                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--rate-rough)',
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onResetProfile();
                        setConfirmReset(false);
                      }}
                      className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-2 text-[12px] font-semibold text-white"
                      style={{ backgroundColor: 'var(--rate-rough)' }}
                    >
                      <span>Confirm?</span>
                    </button>
                  )}
                </div>

                <input
                  ref={profileFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleImportProfileFile}
                />

                {importNotice && (
                  <div
                    className="rounded-xl px-3 py-2 text-[12px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: importNotice.ok ? 'var(--steer-confirm)' : 'var(--rate-rough)',
                    }}
                  >
                    {importNotice.message}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'gemini' && (
            /* TAB 3: DUAL AI BACKEND — GEMINI API KEY (BYOK) OR AGY HARNESS (NO API KEY) */
            <div className="space-y-4">
              {/* 2-Option AI Backend Toggle */}
              <section className="space-y-2">
                <div
                  className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  AI Backend
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {/* Option 1: Gemini API Key (BYOK) */}
                  <button
                    type="button"
                    onClick={() => handleSelectProvider('gemini')}
                    aria-pressed={!isAgyMode}
                    className="rounded-xl p-3 text-left transition-colors"
                    style={{
                      backgroundColor: !isAgyMode ? 'var(--accent-soft)' : 'var(--bg-paper)',
                      border: !isAgyMode
                        ? '1.5px solid var(--accent-primary)'
                        : '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                        <Wifi className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
                        <span>Gemini API Key (BYOK)</span>
                      </div>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        Standalone
                      </span>
                    </div>
                    <p
                      className="mt-1 text-[11.5px] leading-snug"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      Works standalone anywhere (GitHub Pages, iPad Safari) via Google AI Studio
                      with strict RAM-only key handling.
                    </p>
                  </button>

                  {/* Option 2: AGY Harness (No API Key) */}
                  <button
                    type="button"
                    onClick={() => handleSelectProvider('agy_harness')}
                    aria-pressed={isAgyMode}
                    className="rounded-xl p-3 text-left transition-colors"
                    style={{
                      backgroundColor: isAgyMode ? 'var(--accent-soft)' : 'var(--bg-paper)',
                      border: isAgyMode
                        ? '1.5px solid var(--accent-primary)'
                        : '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                        <Cpu className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
                        <span>AGY Harness (No API Key)</span>
                      </div>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          backgroundColor: agyHarnessAvailable
                            ? 'rgba(46, 125, 50, 0.14)'
                            : 'var(--bg-subtle)',
                          color: agyHarnessAvailable
                            ? 'var(--steer-confirm)'
                            : 'var(--ink-muted)',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: agyHarnessAvailable
                              ? 'var(--steer-confirm)'
                              : 'var(--ink-muted)',
                          }}
                        />
                        {agyHarnessAvailable ? 'Connected' : 'Only available inside AGY'}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-[11.5px] leading-snug"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      Zero API key required — AGY subagents compose, steer, and push violin etudes
                      directly onto your music stand.
                    </p>
                  </button>
                </div>
              </section>

              {/* Backend-Specific Form */}
              <form
                autoComplete="on"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSave();
                }}
                className="space-y-4"
              >
                {isAgyMode ? (
                  <section
                    className="space-y-2.5 rounded-xl p-3.5 text-[12px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-paper)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      How AGY Harness Mode Works
                    </div>
                    <p>
                      When you tap <strong>Next</strong>, <strong>Compose</strong>, or{' '}
                      <strong>Steer</strong>, Caprice Studio queues the request through the local
                      AGY bridge (<code className="font-mono text-[11px]">/__agy/*</code>). An AGY
                      subagent composes or selects your next study, validates playability, and
                      delivers it straight to the stand — no Google AI Studio key needed.
                    </p>
                    {!agyHarnessAvailable && (
                      <p style={{ color: 'var(--rate-stretch)' }}>
                        The local AGY bridge is not reachable in this browser tab. Switch back to{' '}
                        <strong>Gemini API Key (BYOK)</strong> when practicing standalone on GitHub
                        Pages or iPad Safari.
                      </p>
                    )}
                  </section>
                ) : (
                  <section className="space-y-3">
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
                      <div className="mb-1 flex items-center justify-between text-[12px]">
                        <label htmlFor="provider-api-key" className="font-medium">
                          Google AI Studio API Key
                        </label>
                        <a
                          href={GEMINI_API_KEY_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium underline"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          Get key
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <div className="relative">
                        <input
                          id="provider-api-key"
                          name="password"
                          type={showKey ? 'text' : 'password'}
                          autoComplete="current-password"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={draft.apiKey}
                          onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                          placeholder="AIza…"
                          className="selectable-text min-h-[44px] w-full rounded-xl pl-3 pr-10 font-mono text-[12.5px] outline-none"
                          style={{
                            backgroundColor: 'var(--bg-paper)',
                            border: '1px solid var(--border-strong)',
                            color: 'var(--ink-primary)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((s) => !s)}
                          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
                          style={{ color: 'var(--ink-muted)' }}
                          aria-label={showKey ? 'Hide API key' : 'Show API key'}
                        >
                          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Live Model Discovery + Editable Gemini Model ID */}
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label htmlFor="provider-model-id" className="text-[12px] font-medium">
                          Gemini Model ID (Live Discovery or Custom)
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleFetchModels()}
                          disabled={isFetchingModels}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold transition-transform active:scale-95 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${isFetchingModels ? 'animate-spin' : ''}`}
                          />
                          <span>Fetch Models</span>
                        </button>
                      </div>

                      <input
                        id="provider-model-id"
                        type="text"
                        value={draft.model}
                        onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                        placeholder={GEMINI_DEFAULT_MODEL}
                        className="selectable-text min-h-[44px] w-full rounded-xl px-3 font-mono text-[12.5px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-paper)',
                          border: '1px solid var(--border-strong)',
                          color: 'var(--ink-primary)',
                        }}
                      />

                      {fetchedModels.length > 0 && (
                        <select
                          aria-label="Pick a live discovered Gemini model"
                          value={
                            fetchedModels.some((m) => m.id === draft.model) ? draft.model : ''
                          }
                          onChange={(e) => {
                            if (e.target.value) {
                              setDraft({ ...draft, model: e.target.value });
                            }
                          }}
                          className="mt-2 min-h-[40px] w-full rounded-xl px-3 text-[12.5px] outline-none"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          <option value="">
                            Select from {fetchedModels.length} live Gemini models…
                          </option>
                          {fetchedModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      )}

                      {fetchError && (
                        <p className="mt-1.5 text-[11.5px]" style={{ color: 'var(--rate-stretch)' }}>
                          {fetchError}
                        </p>
                      )}
                    </div>
                  </section>
                )}

                {/* Voice Capture Preference */}
                <section
                  className="space-y-3 border-t pt-3.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div>
                    <div
                      className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      Between-Etude Voice Capture
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          {
                            id: 'gemini_native_audio',
                            title: 'Native Audio (MediaRecorder)',
                            desc: 'Best for violin terms',
                          },
                          {
                            id: 'web_speech',
                            title: 'Browser Speech',
                            desc: 'Live SpeechRecognition transcript',
                          },
                        ] as ReadonlyArray<{ id: AudioInputMode; title: string; desc: string }>
                      ).map((cap) => {
                        const active = draft.audioInputMode === cap.id;
                        return (
                          <button
                            key={cap.id}
                            type="button"
                            onClick={() => setDraft({ ...draft, audioInputMode: cap.id })}
                            className="rounded-xl p-2.5 text-left"
                            style={{
                              backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-paper)',
                              border: active
                                ? '1.5px solid var(--accent-primary)'
                                : '1px solid var(--border-subtle)',
                            }}
                            aria-pressed={active}
                          >
                            <div className="text-[12px] font-semibold">{cap.title}</div>
                            <div
                              className="mt-0.5 text-[10.5px]"
                              style={{ color: 'var(--ink-secondary)' }}
                            >
                              {cap.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Privacy Badge */}
                {!isAgyMode && (
                  <div
                    className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: 'var(--steer-confirm)' }}
                    />
                    <span>
                      Strict RAM-only · Never saved to localStorage or cookies · Autofill once per
                      session with Face ID / Passwords
                    </span>
                  </div>
                )}

                {testResult && (
                  <div
                    className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[12.5px]"
                    style={{
                      backgroundColor: 'var(--bg-paper)',
                      border: `1px solid ${
                        testResult.ok ? 'var(--steer-confirm)' : 'var(--rate-rough)'
                      }`,
                      color: testResult.ok ? 'var(--steer-confirm)' : 'var(--rate-rough)',
                    }}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{testResult.message}</span>
                  </div>
                )}

                <div className="flex items-center gap-2 pb-2">
                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    disabled={isTesting}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold transition-transform active:scale-95 disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {isTesting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wifi className="h-4 w-4" />
                    )}
                    <span>Test Connection</span>
                  </button>

                  <button
                    type="submit"
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-[13.5px] font-semibold transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary-ink)',
                    }}
                  >
                    {savedFeedback ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <span>Save Settings</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
