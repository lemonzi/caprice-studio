#!/usr/bin/env node
/**
 * Builds and validates `public/repertoire/catalog.json` from `public/repertoire/books/*.json`.
 *
 * Validation checks:
 * - Deterministic filename ordering
 * - Book & excerpt schema completeness and types
 * - Globally unique excerpt IDs
 * - Non-empty verbatim bar strings matching `barCount`
 * - Valid pitch/rest token syntax and exact measure tick sums against `timeSignature`
 *   (16 ticks = whole note, 8 = half, 4 = quarter, 2 = eighth, 1 = sixteenth)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const REPERTOIRE_DIR = path.join(REPO_ROOT, 'public', 'repertoire');
const BOOKS_DIR = path.join(REPERTOIRE_DIR, 'books');
const CATALOG_PATH = path.join(REPERTOIRE_DIR, 'catalog.json');

const VALID_STRINGS = new Set(['G', 'D', 'A', 'E']);
const VALID_SKILLS = new Set([
  'shifting',
  'arpeggios',
  'double_stops',
  'crossed_double_stops',
  'bowing',
  'agility',
]);
const VALID_LOADS = new Set(['low', 'medium', 'high']);
const VALID_TICKS = new Set([1, 2, 3, 4, 6, 8, 12, 16]);
const VEX_KEY_RE = /^[a-g](?:##|bb|#|b)?\/[3-7]$/i;

const COMPOSER_DISPLAY_ORDER = [
  'J.S. Bach',
  'Niccolò Paganini',
  'Rodolphe Kreutzer',
  'Enrico Polo',
  'Hans Sitt',
];

function fail(message) {
  throw new Error(`[repertoire:build] ${message}`);
}

function assertNonEmptyString(val, label) {
  if (typeof val !== 'string' || val.trim().length === 0) {
    fail(`${label} must be a non-empty string`);
  }
}

function assertFiniteNumber(val, label, min, max) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    fail(`${label} must be a finite number between ${min} and ${max} (got ${String(val)})`);
  }
}

function validateBars(excerpt, context) {
  const { timeSignature, barCount, bars } = excerpt;
  if (
    !timeSignature ||
    typeof timeSignature !== 'object' ||
    !Number.isInteger(timeSignature.beats) ||
    timeSignature.beats <= 0 ||
    !Number.isInteger(timeSignature.beatValue) ||
    timeSignature.beatValue <= 0
  ) {
    fail(`${context}: invalid timeSignature`);
  }

  const expectedTicks = (timeSignature.beats * 16) / timeSignature.beatValue;
  if (!Number.isInteger(expectedTicks) || expectedTicks <= 0) {
    fail(
      `${context}: timeSignature ${timeSignature.beats}/${timeSignature.beatValue} does not map to integer 16th-note ticks`,
    );
  }

  if (!Array.isArray(bars) || bars.length === 0) {
    fail(`${context}: bars must be a non-empty array of bar strings`);
  }
  if (bars.length !== barCount) {
    fail(`${context}: barCount (${barCount}) does not match bars.length (${bars.length})`);
  }

  for (let mIdx = 0; mIdx < bars.length; mIdx++) {
    const barStr = bars[mIdx];
    if (typeof barStr !== 'string' || barStr.trim().length === 0) {
      fail(`${context} measure ${mIdx + 1}: bar string is empty`);
    }
    const tokens = barStr.trim().split(/\s+/);
    let tickSum = 0;

    for (let eIdx = 0; eIdx < tokens.length; eIdx++) {
      const tok = tokens[eIdx];
      const [coreTok, fingerSpec] = tok.split('@');
      if (fingerSpec !== undefined && !/^[0-4](?:\+[0-4])?$/.test(fingerSpec)) {
        fail(`${context} measure ${mIdx + 1} event ${eIdx + 1}: invalid fingering suffix "${tok}"`);
      }
      const parts = coreTok.split(':');
      if (parts.length !== 2) {
        fail(`${context} measure ${mIdx + 1} event ${eIdx + 1}: invalid token "${tok}"`);
      }
      const [pitchPart, tickStr] = parts;
      const ticks = Number(tickStr);
      if (!Number.isInteger(ticks) || !VALID_TICKS.has(ticks)) {
        fail(
          `${context} measure ${mIdx + 1} event ${eIdx + 1}: unsupported tick duration "${tickStr}" in "${tok}"`,
        );
      }

      if (pitchPart !== 'R') {
        const keys = pitchPart.split('+');
        if (keys.length < 1 || keys.length > 2) {
          fail(
            `${context} measure ${mIdx + 1} event ${eIdx + 1}: expected 1 or 2 pitches in "${tok}"`,
          );
        }
        for (const k of keys) {
          if (!VEX_KEY_RE.test(k)) {
            fail(
              `${context} measure ${mIdx + 1} event ${eIdx + 1}: invalid pitch key "${k}" in "${tok}"`,
            );
          }
        }
      }

      tickSum += ticks;
    }

    if (tickSum !== expectedTicks) {
      fail(
        `${context} measure ${mIdx + 1}: tick sum is ${tickSum}, expected ${expectedTicks} for ${timeSignature.beats}/${timeSignature.beatValue}`,
      );
    }
  }
}

function validateFermataAt(fermataAt, bars, context) {
  if (fermataAt === undefined) return;
  if (!Array.isArray(fermataAt)) {
    fail(`${context}: fermataAt must be an array when provided`);
  }
  for (let i = 0; i < fermataAt.length; i++) {
    const item = fermataAt[i];
    if (
      !item ||
      typeof item !== 'object' ||
      !Number.isInteger(item.measure) ||
      !Number.isInteger(item.event) ||
      item.measure < 0 ||
      item.measure >= bars.length ||
      item.event < 0
    ) {
      fail(`${context}: invalid fermataAt[${i}] entry`);
    }
    const eventCount = bars[item.measure].trim().split(/\s+/).length;
    if (item.event >= eventCount) {
      fail(
        `${context}: fermataAt[${i}] event ${item.event} out of range for measure ${item.measure} (${eventCount} events)`,
      );
    }
  }
}

async function main() {
  const entries = await fs.readdir(BOOKS_DIR, { withFileTypes: true });
  const bookFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  if (bookFiles.length === 0) {
    fail(`No book JSON files found in ${BOOKS_DIR}`);
  }

  const seenBookIds = new Set();
  const seenExcerptIds = new Set();
  const catalogExcerpts = [];
  const composerSet = new Set();

  for (const filename of bookFiles) {
    const filePath = path.join(BOOKS_DIR, filename);
    const expectedBookId = filename.slice(0, -'.json'.length);
    let book;
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      book = JSON.parse(raw);
    } catch (err) {
      fail(`Failed to parse ${filename}: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (!book || typeof book !== 'object' || Array.isArray(book)) {
      fail(`${filename}: root must be a JSON object`);
    }

    assertNonEmptyString(book.bookId, `${filename}: bookId`);
    if (book.bookId !== expectedBookId) {
      fail(`${filename}: bookId "${book.bookId}" must match filename stem "${expectedBookId}"`);
    }
    if (seenBookIds.has(book.bookId)) {
      fail(`Duplicate bookId "${book.bookId}"`);
    }
    seenBookIds.add(book.bookId);

    assertNonEmptyString(book.composer, `${filename}: composer`);
    assertNonEmptyString(book.collectionTitle, `${filename}: collectionTitle`);
    if (!Array.isArray(book.excerpts) || book.excerpts.length === 0) {
      fail(`${filename}: excerpts must be a non-empty array`);
    }

    for (let i = 0; i < book.excerpts.length; i++) {
      const ex = book.excerpts[i];
      const ctx = `${filename} excerpt[${i}] (${ex?.id ?? 'unknown'})`;
      if (!ex || typeof ex !== 'object' || Array.isArray(ex)) {
        fail(`${ctx}: excerpt must be an object`);
      }

      assertNonEmptyString(ex.id, `${ctx}.id`);
      if (seenExcerptIds.has(ex.id)) {
        fail(`Duplicate excerpt id "${ex.id}" across repertoire books`);
      }
      seenExcerptIds.add(ex.id);

      assertNonEmptyString(ex.composer, `${ctx}.composer`);
      assertNonEmptyString(ex.workTitle, `${ctx}.workTitle`);
      assertNonEmptyString(ex.sectionLabel, `${ctx}.sectionLabel`);
      assertNonEmptyString(ex.barRange, `${ctx}.barRange`);
      assertFiniteNumber(ex.barCount, `${ctx}.barCount`, 1, 256);
      if (!Number.isInteger(ex.barCount)) {
        fail(`${ctx}.barCount must be an integer`);
      }

      if (
        !Array.isArray(ex.targetStrings) ||
        ex.targetStrings.length === 0 ||
        !ex.targetStrings.every((s) => VALID_STRINGS.has(s))
      ) {
        fail(`${ctx}.targetStrings must be a non-empty array of G/D/A/E`);
      }

      if (typeof ex.skill !== 'string' || !VALID_SKILLS.has(ex.skill)) {
        fail(`${ctx}.skill "${String(ex.skill)}" is not a valid SkillId`);
      }

      assertNonEmptyString(ex.keySignature, `${ctx}.keySignature`);
      assertFiniteNumber(ex.tempoBpm, `${ctx}.tempoBpm`, 20, 260);
      assertNonEmptyString(ex.tempoMarking, `${ctx}.tempoMarking`);
      assertFiniteNumber(ex.difficulty, `${ctx}.difficulty`, 1, 10);
      assertFiniteNumber(ex.lhStrain, `${ctx}.lhStrain`, 1, 5);
      assertFiniteNumber(ex.rhStrain, `${ctx}.rhStrain`, 1, 5);
      if (typeof ex.physicalLoad !== 'string' || !VALID_LOADS.has(ex.physicalLoad)) {
        fail(`${ctx}.physicalLoad must be low, medium, or high`);
      }
      if (typeof ex.supportsBowingVariants !== 'boolean') {
        fail(`${ctx}.supportsBowingVariants must be a boolean`);
      }
      assertNonEmptyString(ex.sourceAttribution, `${ctx}.sourceAttribution`);
      assertNonEmptyString(ex.publicDomainNote, `${ctx}.publicDomainNote`);
      assertNonEmptyString(ex.coachingCue, `${ctx}.coachingCue`);

      validateBars(ex, ctx);
      validateFermataAt(ex.fermataAt, ex.bars, ctx);

      composerSet.add(ex.composer);

      const { bars: _bars, ...metaWithoutBars } = ex;
      catalogExcerpts.push({
        bookId: book.bookId,
        ...metaWithoutBars,
      });
    }
  }

  const composers = Array.from(composerSet).sort((a, b) => {
    const idxA = COMPOSER_DISPLAY_ORDER.indexOf(a);
    const idxB = COMPOSER_DISPLAY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  const catalog = {
    version: 1,
    composers,
    excerpts: catalogExcerpts,
  };

  await fs.writeFile(CATALOG_PATH, JSON.stringify(catalog, null, 2) + '\n', 'utf-8');
  console.log(
    `[repertoire:build] Built catalog.json: ${bookFiles.length} books, ${composers.length} composers, ${catalogExcerpts.length} excerpts.`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
