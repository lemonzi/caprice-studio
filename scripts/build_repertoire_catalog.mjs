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
const VALID_DYNAMICS = new Set(['pp', 'p', 'mp', 'mf', 'f', 'ff', 'sfz']);
const VALID_HAIRPIN_TYPES = new Set(['cresc', 'decresc']);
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

function getBarEventCounts(bars) {
  return bars.map((b) => b.trim().split(/\s+/).length);
}

function validateSlurs(slurs, bars, context) {
  if (slurs === undefined) return;
  if (!Array.isArray(slurs)) {
    fail(`${context}: slurs must be an array when provided`);
  }
  const counts = getBarEventCounts(bars);
  for (let i = 0; i < slurs.length; i++) {
    const item = slurs[i];
    if (!Array.isArray(item) || item.length !== 4) {
      fail(`${context}: slurs[${i}] must be a 4-tuple [startMeasure, startEvent, endMeasure, endEvent]`);
    }
    const [sm, se, em, ee] = item;
    if (
      !Number.isInteger(sm) ||
      !Number.isInteger(se) ||
      !Number.isInteger(em) ||
      !Number.isInteger(ee)
    ) {
      fail(`${context}: slurs[${i}] indices must be integers`);
    }
    if (sm < 0 || sm >= bars.length || em < 0 || em >= bars.length) {
      fail(`${context}: slurs[${i}] measure out of range [0, ${bars.length - 1}]`);
    }
    if (se < 0 || se >= counts[sm] || ee < 0 || ee >= counts[em]) {
      fail(`${context}: slurs[${i}] event out of range`);
    }
    if (sm > em || (sm === em && se >= ee)) {
      fail(`${context}: slurs[${i}] end must strictly follow start`);
    }
  }
}

function validateDynamics(dynamics, bars, context) {
  if (dynamics === undefined) return;
  if (!Array.isArray(dynamics)) {
    fail(`${context}: dynamics must be an array when provided`);
  }
  const counts = getBarEventCounts(bars);
  for (let i = 0; i < dynamics.length; i++) {
    const item = dynamics[i];
    if (!Array.isArray(item) || item.length !== 3) {
      fail(`${context}: dynamics[${i}] must be a 3-tuple [measure, event, dynamic]`);
    }
    const [m, e, dyn] = item;
    if (!Number.isInteger(m) || !Number.isInteger(e)) {
      fail(`${context}: dynamics[${i}] indices must be integers`);
    }
    if (m < 0 || m >= bars.length || e < 0 || e >= counts[m]) {
      fail(`${context}: dynamics[${i}] position (${m}:${e}) out of range`);
    }
    if (typeof dyn !== 'string' || !VALID_DYNAMICS.has(dyn)) {
      fail(`${context}: dynamics[${i}] invalid dynamic "${String(dyn)}"`);
    }
  }
}

function validateHairpins(hairpins, bars, context) {
  if (hairpins === undefined) return;
  if (!Array.isArray(hairpins)) {
    fail(`${context}: hairpins must be an array when provided`);
  }
  const counts = getBarEventCounts(bars);
  for (let i = 0; i < hairpins.length; i++) {
    const item = hairpins[i];
    if (!Array.isArray(item) || item.length !== 5) {
      fail(`${context}: hairpins[${i}] must be a 5-tuple [type, startMeasure, startEvent, endMeasure, endEvent]`);
    }
    const [type, sm, se, em, ee] = item;
    if (typeof type !== 'string' || !VALID_HAIRPIN_TYPES.has(type)) {
      fail(`${context}: hairpins[${i}] invalid type "${String(type)}"`);
    }
    if (
      !Number.isInteger(sm) ||
      !Number.isInteger(se) ||
      !Number.isInteger(em) ||
      !Number.isInteger(ee)
    ) {
      fail(`${context}: hairpins[${i}] indices must be integers`);
    }
    if (sm < 0 || sm >= bars.length || em < 0 || em >= bars.length) {
      fail(`${context}: hairpins[${i}] measure out of range [0, ${bars.length - 1}]`);
    }
    if (se < 0 || se >= counts[sm] || ee < 0 || ee >= counts[em]) {
      fail(`${context}: hairpins[${i}] event out of range`);
    }
    if (sm > em || (sm === em && se >= ee)) {
      fail(`${context}: hairpins[${i}] end must strictly follow start`);
    }
  }
}

function validateCutPoints(cutPoints, totalBars, context) {
  if (!Array.isArray(cutPoints) || cutPoints.length === 0) {
    fail(`${context}: cutPoints must be a non-empty array of 0-based bar indices`);
  }
  if (cutPoints[0] !== 0) {
    fail(`${context}: cutPoints must start with 0 (got ${String(cutPoints[0])})`);
  }
  for (let i = 0; i < cutPoints.length; i++) {
    const pt = cutPoints[i];
    if (!Number.isInteger(pt) || pt < 0 || pt >= totalBars) {
      fail(`${context}: cutPoints[${i}] (${String(pt)}) out of range [0, ${totalBars - 1}]`);
    }
    if (i > 0 && pt <= cutPoints[i - 1]) {
      fail(`${context}: cutPoints must be strictly ascending and unique`);
    }
  }
}

function validateLegacySections(legacySections, totalBars, seenLegacyIds, context) {
  if (legacySections === undefined) return;
  if (!Array.isArray(legacySections)) {
    fail(`${context}: legacySections must be an array when provided`);
  }
  for (let i = 0; i < legacySections.length; i++) {
    const sec = legacySections[i];
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) {
      fail(`${context}: legacySections[${i}] must be an object`);
    }
    assertNonEmptyString(sec.id, `${context}.legacySections[${i}].id`);
    if (seenLegacyIds.has(sec.id)) {
      fail(`Duplicate legacySection id "${sec.id}" across repertoire books`);
    }
    seenLegacyIds.add(sec.id);
    if (!Number.isInteger(sec.startBar) || sec.startBar < 0 || sec.startBar >= totalBars) {
      fail(
        `${context}.legacySections[${i}].startBar (${String(sec.startBar)}) out of range [0, ${totalBars - 1}]`,
      );
    }
    if (!Number.isInteger(sec.barCount) || sec.barCount <= 0 || sec.barCount > totalBars) {
      fail(
        `${context}.legacySections[${i}].barCount (${String(sec.barCount)}) must be an integer in [1, ${totalBars}]`,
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
  const seenLegacyIds = new Set();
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
      assertFiniteNumber(ex.barCount, `${ctx}.barCount`, 1, 512);
      if (!Number.isInteger(ex.barCount)) {
        fail(`${ctx}.barCount must be an integer`);
      }
      assertFiniteNumber(ex.totalBars, `${ctx}.totalBars`, 1, 512);
      if (!Number.isInteger(ex.totalBars) || ex.totalBars !== ex.barCount) {
        fail(`${ctx}.totalBars (${String(ex.totalBars)}) must equal barCount (${ex.barCount})`);
      }
      if (ex.startBarNumber !== undefined) {
        assertFiniteNumber(ex.startBarNumber, `${ctx}.startBarNumber`, 1, 2000);
        if (!Number.isInteger(ex.startBarNumber)) {
          fail(`${ctx}.startBarNumber must be an integer`);
        }
      }
      assertFiniteNumber(ex.avgEventsPerBar, `${ctx}.avgEventsPerBar`, 1, 64);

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
      validateCutPoints(ex.cutPoints, ex.totalBars, ctx);
      validateLegacySections(ex.legacySections, ex.totalBars, seenLegacyIds, ctx);
      validateFermataAt(ex.fermataAt, ex.bars, ctx);
      validateSlurs(ex.slurs, ex.bars, ctx);
      validateDynamics(ex.dynamics, ex.bars, ctx);
      validateHairpins(ex.hairpins, ex.bars, ctx);

      composerSet.add(ex.composer);

      const {
        bars: _bars,
        slurs: _slurs,
        dynamics: _dynamics,
        hairpins: _hairpins,
        ...metaWithoutBars
      } = ex;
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
    version: 2,
    composers,
    excerpts: catalogExcerpts,
  };

  await fs.writeFile(CATALOG_PATH, JSON.stringify(catalog, null, 2) + '\n', 'utf-8');
  console.log(
    `[repertoire:build] Built catalog.json: ${bookFiles.length} books, ${composers.length} composers, ${catalogExcerpts.length} whole works.`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
