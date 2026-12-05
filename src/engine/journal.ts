/**
 * Bounded, Holistic Practice Notes (`caprice-practice-notes.md`).
 *
 * Replaces unbounded raw append-only transcript logs with three compact, holistically
 * maintained Markdown sections persisted in `localStorage` (`caprice_studio_journal_md_v1`):
 *   1. `shortTermSession` ("Today's Session Focus", max 6 bullets — resets per session / 1-tap New Session)
 *   2. `recentSessions` ("Recent Sessions (Last 3)", max 3 one-line summaries — ring buffer distilled on New Session / Clear Today)
 *   3. `longTermStyle` ("Long-Term Playing Style", max 8 bullets — persists across sessions)
 *
 * `serializePracticeNotesMd()` and `parsePracticeNotesMd()` round-trip all 3 sections cleanly
 * to/from a single human-readable `caprice-practice-notes.md` file (for 1-tap `.md` download/load
 * and future Google Drive sync).
 *
 * Both `steer.ts` and `llmClient.ts` inject `buildJournalContextForLlm(...)` directly so Gemini
 * reads the exact same text the violinist reads and edits in-app.
 */

export const JOURNAL_STORAGE_KEY = 'caprice_studio_journal_md_v1';
export const JOURNAL_FILENAME = 'caprice-practice-notes.md';
export const JOURNAL_DRIVE_PATH = 'Google Drive / Caprice Studio / caprice-practice-notes.md';

export const SHORT_TERM_HEADING = "## Today's Session Focus (Short-Term)";
export const RECENT_SESSIONS_HEADING = '## Recent Sessions (Last 3)';
export const LONG_TERM_HEADING = '## Long-Term Playing Style';

export const MAX_SHORT_TERM_BULLETS = 6;
export const MAX_RECENT_SESSIONS = 3;
export const MAX_LONG_TERM_BULLETS = 8;

const RECENT_PLACEHOLDER = '- _No prior sessions archived yet._';

export interface PracticeNotes {
  shortTermSession: string;
  recentSessions: string[];
  longTermStyle: string;
  updatedAt: string;
}

const DEFAULT_SHORT_TERM_BULLETS = [
  '- Warming up cleanly; fresh hands and open-string resonance.',
  '- Balanced Kreutzer & Enrico Polo Auto Mix.',
].join('\n');

const DEFAULT_LONG_TERM_BULLETS = [
  '- Returning violinist building comfort, endurance, and joyful fluency across Kreutzer & Enrico Polo.',
  '- Balance double-stop studies with relaxed Kreutzer bowing to protect left-hand ease.',
  '- Prefers expressive, harmonically driven phrases over mechanical drills.',
].join('\n');

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

export function normalizeMarkdownLineEndings(raw: string): string {
  return raw.replace(/\r\n?/g, '\n');
}

/**
 * Normalizes a section's Markdown text into clean, bounded `- ...` bullets.
 */
export function normalizeBullets(raw: string, maxBullets: number, fallback: string): string {
  const lines = normalizeMarkdownLineEndings(raw)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const bullets: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/^[-*•]\s*/, '').trim();
    if (!cleaned) continue;
    bullets.push(`- ${cleaned}`);
    if (bullets.length >= maxBullets) break;
  }

  return bullets.length > 0 ? bullets.join('\n') : fallback;
}

/**
 * Normalizes the bounded 3-line Recent Sessions ring buffer.
 */
export function normalizeRecentSessions(raw: string[] | string): string[] {
  const lines = Array.isArray(raw)
    ? raw
    : normalizeMarkdownLineEndings(raw).split('\n');

  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === RECENT_PLACEHOLDER) continue;
    const cleaned = trimmed.replace(/^[-*•]\s*/, '').trim();
    if (!cleaned || /^_?No prior sessions/i.test(cleaned)) continue;
    out.push(cleaned);
    if (out.length >= MAX_RECENT_SESSIONS) break;
  }
  return out;
}

export function createDefaultPracticeNotes(): PracticeNotes {
  return {
    shortTermSession: DEFAULT_SHORT_TERM_BULLETS,
    recentSessions: [],
    longTermStyle: DEFAULT_LONG_TERM_BULLETS,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultPracticeJournal(): string {
  return serializePracticeNotesMd(createDefaultPracticeNotes());
}

/**
 * Serializes `PracticeNotes` into a compact, human-readable Markdown document (`caprice-practice-notes.md`).
 */
export function serializePracticeNotesMd(notes: PracticeNotes): string {
  const shortTerm = normalizeBullets(
    notes.shortTermSession,
    MAX_SHORT_TERM_BULLETS,
    DEFAULT_SHORT_TERM_BULLETS,
  );
  const recent = normalizeRecentSessions(notes.recentSessions ?? []);
  const recentBlock =
    recent.length > 0
      ? recent.map((entry) => `- ${entry}`).join('\n')
      : RECENT_PLACEHOLDER;
  const longTerm = normalizeBullets(
    notes.longTermStyle,
    MAX_LONG_TERM_BULLETS,
    DEFAULT_LONG_TERM_BULLETS,
  );

  return [
    '# Caprice Studio — Practice Notes',
    '',
    SHORT_TERM_HEADING,
    shortTerm,
    '',
    RECENT_SESSIONS_HEADING,
    recentBlock,
    '',
    LONG_TERM_HEADING,
    longTerm,
    '',
  ].join('\n');
}

/**
 * Parses a human-edited `caprice-practice-notes.md` file back into bounded `PracticeNotes`.
 */
export function parsePracticeNotesMd(md: string): PracticeNotes {
  const normalized = normalizeMarkdownLineEndings(md || '');
  const lines = normalized.split('\n');

  let mode: 'none' | 'short' | 'recent' | 'long' = 'none';
  const shortLines: string[] = [];
  const recentLines: string[] = [];
  const longLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^##\s+Today'?s Session Focus/i.test(trimmed) || /^##\s+Short-?Term/i.test(trimmed)) {
      mode = 'short';
      continue;
    }
    if (/^##\s+Recent Sessions/i.test(trimmed)) {
      mode = 'recent';
      continue;
    }
    if (/^##\s+Long-?Term/i.test(trimmed) || /^##\s+Coach Notes/i.test(trimmed)) {
      mode = 'long';
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      mode = 'none';
      continue;
    }
    if (trimmed.startsWith('# ')) {
      continue;
    }
    if (mode === 'short') {
      shortLines.push(rawLine);
    } else if (mode === 'recent') {
      recentLines.push(rawLine);
    } else if (mode === 'long') {
      longLines.push(rawLine);
    }
  }

  return {
    shortTermSession: normalizeBullets(
      shortLines.join('\n'),
      MAX_SHORT_TERM_BULLETS,
      DEFAULT_SHORT_TERM_BULLETS,
    ),
    recentSessions: normalizeRecentSessions(recentLines),
    longTermStyle: normalizeBullets(
      longLines.join('\n'),
      MAX_LONG_TERM_BULLETS,
      DEFAULT_LONG_TERM_BULLETS,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function loadPracticeNotes(): PracticeNotes {
  const storage = getStorage();
  if (!storage) return createDefaultPracticeNotes();

  try {
    const raw = storage.getItem(JOURNAL_STORAGE_KEY);
    if (!raw || !raw.trim()) {
      const initial = createDefaultPracticeNotes();
      savePracticeNotes(initial);
      return initial;
    }
    const trimmed = raw.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const initial = createDefaultPracticeNotes();
      savePracticeNotes(initial);
      return initial;
    }
    return parsePracticeNotesMd(raw);
  } catch {
    return createDefaultPracticeNotes();
  }
}

export function savePracticeNotes(notes: PracticeNotes): PracticeNotes {
  const sanitized: PracticeNotes = {
    shortTermSession: normalizeBullets(
      notes.shortTermSession,
      MAX_SHORT_TERM_BULLETS,
      DEFAULT_SHORT_TERM_BULLETS,
    ),
    recentSessions: normalizeRecentSessions(notes.recentSessions ?? []),
    longTermStyle: normalizeBullets(
      notes.longTermStyle,
      MAX_LONG_TERM_BULLETS,
      DEFAULT_LONG_TERM_BULLETS,
    ),
    updatedAt: new Date().toISOString(),
  };
  const serialized = serializePracticeNotesMd(sanitized);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(JOURNAL_STORAGE_KEY, serialized);
    } catch {
      // Ignore quota errors
    }
  }
  return sanitized;
}

export function loadPracticeJournal(): string {
  return serializePracticeNotesMd(loadPracticeNotes());
}

export function savePracticeJournal(markdown: string): string {
  const parsed = parsePracticeNotesMd(markdown);
  const saved = savePracticeNotes(parsed);
  return serializePracticeNotesMd(saved);
}

/**
 * Distills today's short-term session bullets into a compact 1-line summary
 * for the 3-line Recent Sessions ring buffer.
 */
export function distillShortTermToOneLine(shortTermSession: string, date: Date = new Date()): string {
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const bullets = normalizeMarkdownLineEndings(shortTermSession || '')
    .split('\n')
    .map((l) => l.trim().replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);

  if (bullets.length === 0) {
    return `${stamp}: Balanced Kreutzer & Enrico Polo session`;
  }

  const joined = bullets.slice(0, 2).join('; ').replace(/\s+/g, ' ');
  const clipped = joined.length > 110 ? `${joined.slice(0, 107).trimEnd()}…` : joined;
  return `${stamp}: ${clipped}`;
}

/**
 * Archives today's short-term bullets as 1 compact line onto the max-3 `recentSessions`
 * ring buffer, then resets `shortTermSession` cleanly for a fresh session.
 */
export function clearShortTermSessionNotes(
  current: PracticeNotes,
  date: Date = new Date(),
): PracticeNotes {
  const summaryLine = distillShortTermToOneLine(current.shortTermSession, date);
  const nextRecent = [summaryLine, ...normalizeRecentSessions(current.recentSessions ?? [])].slice(
    0,
    MAX_RECENT_SESSIONS,
  );

  return savePracticeNotes({
    shortTermSession: DEFAULT_SHORT_TERM_BULLETS,
    recentSessions: nextRecent,
    longTermStyle: current.longTermStyle,
    updatedAt: date.toISOString(),
  });
}

export function resetPracticeNotes(): PracticeNotes {
  return savePracticeNotes(createDefaultPracticeNotes());
}

/**
 * Holistically applies rewritten short-term and/or long-term Markdown bullets returned by Gemini
 * (never appending an unbounded raw transcript log).
 */
export function applyHolisticNoteUpdates(
  current: PracticeNotes,
  updates: {
    updatedShortTermNotes?: string;
    updatedLongTermNotes?: string;
  },
): PracticeNotes {
  const nextShort =
    typeof updates.updatedShortTermNotes === 'string' && updates.updatedShortTermNotes.trim()
      ? normalizeBullets(
          updates.updatedShortTermNotes,
          MAX_SHORT_TERM_BULLETS,
          current.shortTermSession,
        )
      : current.shortTermSession;

  const nextLong =
    typeof updates.updatedLongTermNotes === 'string' && updates.updatedLongTermNotes.trim()
      ? normalizeBullets(
          updates.updatedLongTermNotes,
          MAX_LONG_TERM_BULLETS,
          current.longTermStyle,
        )
      : current.longTermStyle;

  return savePracticeNotes({
    shortTermSession: nextShort,
    recentSessions: current.recentSessions ?? [],
    longTermStyle: nextLong,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Validates and imports an uploaded `caprice-practice-notes.md` file.
 */
export function importPracticeNotesMd(rawMd: string): PracticeNotes {
  if (typeof rawMd !== 'string' || !rawMd.trim()) {
    throw new Error('The selected Markdown file is empty.');
  }
  const trimmed = rawMd.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    throw new Error('Expected a Markdown (.md) practice notes file, not JSON.');
  }
  const parsed = parsePracticeNotesMd(rawMd);
  return savePracticeNotes(parsed);
}

/**
 * Builds the exact bounded coaching context injected into `steer.ts` and `llmClient.ts`
 * so Gemini reads all 3 sections (`Today's Session Focus`, `Recent Sessions`, `Long-Term Playing Style`).
 */
export function buildJournalContextForLlm(notesOrMd: PracticeNotes | string): string {
  const md =
    typeof notesOrMd === 'string'
      ? serializePracticeNotesMd(parsePracticeNotesMd(notesOrMd))
      : serializePracticeNotesMd(notesOrMd);

  return `PRACTICE NOTES (human-edited ${JOURNAL_FILENAME} — sent verbatim to Gemini):\n${md.trim()}`;
}
