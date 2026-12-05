// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import {
  REFERENCE_BOWING_VARIANTS,
  getBookmarkedReferenceIds,
  getReferenceComposers,
  getReferenceExcerptMeta,
  getReferenceExcerpts,
  initReferenceLibrary,
  isReferenceEtude,
  loadReferenceEtude,
  resolveClassicCandidates,
  selectNextReferenceEtudeAsync,
  selectRandomReferenceEtudeAsync,
} from '../referenceLibrary';
import {
  PROFILE_STORAGE_KEY,
  createDefaultPreferences,
  createDefaultProfile,
  importProfileJson,
  loadProfile,
  saveProfile,
} from '../storage';
import { renderEtudeSvg } from '../../notation/vexRenderer';
import { validateEtude } from '../validator';
import { durationToTicks, measureCapacityTicks } from '../violinTheory';
import type { RenderOptions, SkillId } from '../../types/etude';

describe('Public-Domain Verbatim Reference Library', () => {
  beforeAll(async () => {
    await initReferenceLibrary();
  });

  it('contains at least 10 curated, legible (11–16 bar) public-domain excerpts with complete attribution', () => {
    const excerpts = getReferenceExcerpts();
    const composers = getReferenceComposers();

    expect(excerpts.length).toBeGreaterThanOrEqual(10);
    for (const expectedComposer of [
      'J.S. Bach',
      'Niccolò Paganini',
      'Hans Sitt',
      'Franz Wohlfahrt',
      'Heinrich Ernst Kayser',
      'Jacques Féréol Mazas',
      'Henry Schradieck',
      'Rodolphe Kreutzer',
      'Enrico Polo',
      'Jakob Dont',
    ]) {
      expect(composers).toContain(expectedComposer);
    }
    expect(new Set(composers).size).toBe(composers.length);

    const seenIds = new Set<string>();
    for (const meta of excerpts) {
      expect(seenIds.has(meta.id)).toBe(false);
      seenIds.add(meta.id);

      expect(meta.bookId.trim().length).toBeGreaterThan(0);
      expect(meta.composer.trim().length).toBeGreaterThan(0);
      expect(meta.composer).not.toMatch(/\(\d{4}/);
      expect(meta.workTitle.trim().length).toBeGreaterThan(0);
      expect(meta.sectionLabel.trim().length).toBeGreaterThan(0);
      expect(meta.barRange.trim().length).toBeGreaterThan(0);
      expect(meta.sourceAttribution.trim().length).toBeGreaterThan(10);
      expect(meta.publicDomainNote.toLowerCase()).toContain('public domain');
      expect(meta.coachingCue.trim().length).toBeGreaterThan(10);
      expect(meta.coachingCue).not.toContain('Verbatim Public Domain');
      expect(meta.targetStrings.length).toBeGreaterThanOrEqual(2);

      // Legible stand-distance density (no cramped 20-24 bar 16th-note pages)
      expect(meta.barCount).toBeGreaterThanOrEqual(11);
      expect(meta.barCount).toBeLessThanOrEqual(16);
    }
  });

  it('compiles every single excerpt into a valid Etude with 0 validation errors and exact bar tick sums', async () => {
    for (const meta of getReferenceExcerpts()) {
      const etude = await loadReferenceEtude(meta.id);
      const report = validateEtude(etude);
      const errors = report.issues.filter((i) => i.severity === 'error');

      expect(errors, `${meta.id} had validation errors: ${JSON.stringify(errors)}`).toEqual([]);
      expect(report.valid, `${meta.id} should be valid`).toBe(true);
      expect(etude.id).toBe(`ref_${meta.id}`);
      expect(isReferenceEtude(etude)).toBe(true);
      expect(etude.subtitle).toBe(`${meta.composer} · ${meta.barRange}`);
      expect(etude.subtitle).not.toContain('Verbatim Public Domain');
      expect(etude.measures.length).toBeGreaterThanOrEqual(meta.barCount);
      expect(etude.measures.length).toBeLessThanOrEqual(meta.barCount + 1);

      const expectedTicks = measureCapacityTicks(etude.timeSignature);
      for (const m of etude.measures) {
        const sumTicks = m.events.reduce(
          (acc, ev) => acc + durationToTicks(ev.duration, ev.dotted),
          0,
        );
        expect(sumTicks, `${meta.id} measure ${m.index + 1} tick sum`).toBe(expectedTicks);
      }

      // Metadata round-trip lookup works with both raw and ref_-prefixed IDs
      expect(getReferenceExcerptMeta(meta.id)?.id).toBe(meta.id);
      expect(getReferenceExcerptMeta(etude.id)?.id).toBe(meta.id);
    }
  });

  it('supports all bowing variants cleanly with 0 validation errors on compatible studies', async () => {
    const compatible = getReferenceExcerpts().filter((e) => e.supportsBowingVariants);
    expect(compatible.length).toBeGreaterThanOrEqual(3);

    const target = compatible[0];
    for (const variant of REFERENCE_BOWING_VARIANTS) {
      const etude = await loadReferenceEtude(target.id, variant.id);
      const report = validateEtude(etude);
      const errors = report.issues.filter((i) => i.severity === 'error');
      expect(errors, `${target.id} (${variant.id}) errors`).toEqual([]);
      expect(report.valid).toBe(true);

      if (variant.id.startsWith('slur_')) {
        expect(etude.slurs.length).toBeGreaterThan(0);
      }
      if (variant.id === 'martele') {
        const hasMartele = etude.measures.some((m) =>
          m.events.some((ev) => ev.articulation === 'martele'),
        );
        expect(hasMartele).toBe(true);
      }
    }
  });

  it('preserves verbatim canonical pitches and fermata metadata on signature public-domain openings', async () => {
    // Bach BWV 1006 Preludio Bar 1: R(8) E6(16) D#6(16) E6(8) B5(8) G#5(8) B5(8)
    const bach1006 = await loadReferenceEtude('bach_1006_opening');
    const b1006m1 = bach1006.measures[0].events.map((e) => (e.isRest ? 'R' : e.pitches[0].vexKey));
    expect(b1006m1).toEqual(['R', 'e/6', 'd#/6', 'e/6', 'b/5', 'g#/5', 'b/5']);

    // Bach BWV 1006 Bariolage Bar 1 (score M13) alternates open E5 (E0) and stopped E5 (A4)
    const bariolage = await loadReferenceEtude('bach_1006_bariolage_ae');
    const e5Strings = bariolage.measures[0].events
      .filter((e) => !e.isRest && e.pitches[0].midi === 76)
      .map((e) => `${e.pitches[0].string}${e.pitches[0].finger}`);
    expect(e5Strings).toContain('E0');
    expect(e5Strings).toContain('A4');

    // Bach BWV 1001 Presto Bar 1: G5 Bb5 G5 D5 G5 D5
    const bach1001 = await loadReferenceEtude('bach_1001_presto_cascade');
    const b1001m1 = bach1001.measures[0].events.map((e) => e.pitches[0].vexKey);
    expect(b1001m1).toEqual(['g/5', 'bb/5', 'g/5', 'd/5', 'g/5', 'd/5']);

    // Paganini Caprice No. 24 Tema Bar 1: A4 R A4 A4 C5 B4 A4
    const pag24 = await loadReferenceEtude('paganini_24_theme');
    const p24m1 = pag24.measures[0].events.map((e) => (e.isRest ? 'R' : e.pitches[0].vexKey));
    expect(p24m1).toEqual(['a/4', 'R', 'a/4', 'a/4', 'c/5', 'b/4', 'a/4']);

    // Paganini Caprice No. 2 Development bar 3 event 0 carries fermata via JSON metadata
    const pag2Dev = await loadReferenceEtude('paganini_2_development');
    expect(pag2Dev.measures[2].events[0].articulation).toBe('fermata');
  });

  it('cycles through selectNextReferenceEtudeAsync() without repeating and honors skill & composer filters', async () => {
    const excerpts = getReferenceExcerpts();
    const visited: string[] = [];
    for (let i = 0; i < excerpts.length; i++) {
      const next = await selectNextReferenceEtudeAsync(visited);
      expect(visited).not.toContain(next.id);
      visited.push(next.id);
    }
    expect(new Set(visited).size).toBe(excerpts.length);

    // Next call after exhausting the catalog picks the least-recently-played excerpt
    const wrapped = await selectNextReferenceEtudeAsync(visited);
    expect(wrapped.id).toBe(visited[0]);

    // Skill filtering returns only excerpts matching that skill when available
    const skills: SkillId[] = ['bowing', 'arpeggios', 'agility', 'shifting'];
    for (const skill of skills) {
      const filtered = await selectNextReferenceEtudeAsync([], skill);
      expect(filtered.skillId).toBe(skill);
    }

    // Composer filtering restricts cycling strictly to allowedComposers (falling back to all if empty)
    const paganiniIds = excerpts
      .filter((e) => e.composer === 'Niccolò Paganini')
      .map((e) => `ref_${e.id}`);
    const seenPaganini: string[] = [];
    for (let i = 0; i < paganiniIds.length; i++) {
      const pick = await selectNextReferenceEtudeAsync(seenPaganini, undefined, undefined, [
        'Niccolò Paganini',
      ]);
      expect(paganiniIds).toContain(pick.id);
      expect(seenPaganini).not.toContain(pick.id);
      seenPaganini.push(pick.id);
    }

    const fallbackPick = await selectNextReferenceEtudeAsync([], undefined, undefined, []);
    expect(isReferenceEtude(fallbackPick)).toBe(true);

    const randomPag = await selectRandomReferenceEtudeAsync(
      [],
      ['Niccolò Paganini'],
      undefined,
      fallbackPick.id,
    );
    expect(paganiniIds).toContain(randomPag.id);
  });

  it('guarantees >=32px staff height for every Classics excerpt on real 13" iPad Portrait (966x1103) and Landscape (1308x761) SVG viewports', async () => {
    const opts: RenderOptions = {
      showFingerings: true,
      showBowings: true,
      showHints: true,
      standTheme: 'sheet',
      densityPreset: 'auto',
      notationScale: 100,
    };

    const makeBox = (w: number, h: number): HTMLDivElement => {
      const div = document.createElement('div');
      Object.defineProperty(div, 'clientWidth', { value: w });
      Object.defineProperty(div, 'clientHeight', { value: h });
      return div;
    };

    // Sample representatively per book, per (book, timeSignature), and highest-density / max-barCount excerpts
    const allExcerpts = getReferenceExcerpts();
    const sampledIds = new Set<string>();
    const byBook = new Map<string, typeof allExcerpts[number][]>();
    for (const meta of allExcerpts) {
      const list = byBook.get(meta.bookId) ?? [];
      list.push(meta);
      byBook.set(meta.bookId, list);
    }

    for (const [, list] of byBook) {
      // First excerpt of each book
      sampledIds.add(list[0].id);
      // Max barCount excerpt
      const maxBars = [...list].sort((a, b) => b.barCount - a.barCount)[0];
      if (maxBars) sampledIds.add(maxBars.id);
      // One per unique timeSignature in this book (preferring highest barCount & difficulty)
      const byTs = new Map<string, typeof list[number]>();
      for (const m of list) {
        const tsKey = `${m.timeSignature.beats}/${m.timeSignature.beatValue}`;
        const prev = byTs.get(tsKey);
        if (!prev || m.barCount > prev.barCount || (m.barCount === prev.barCount && m.difficulty > prev.difficulty)) {
          byTs.set(tsKey, m);
        }
      }
      for (const m of byTs.values()) {
        sampledIds.add(m.id);
      }
      // One agility/arpeggios excerpt (typically highest 16th-note density)
      const dense = list.find((m) => m.skill === 'agility' || m.skill === 'arpeggios');
      if (dense) sampledIds.add(dense.id);
    }

    const sampled = allExcerpts.filter((m) => sampledIds.has(m.id));
    expect(sampled.length).toBeGreaterThanOrEqual(byBook.size);

    for (const meta of sampled) {
      const etude = await loadReferenceEtude(meta.id);

      const pBox = makeBox(966, 1103);
      const pLayout = renderEtudeSvg(pBox, etude, opts);
      const pSvg = pBox.querySelector('svg')!;
      const [, , pVbW, pVbH] = (pSvg.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number);
      const pStaffPx = Math.min(966 / pVbW, 1103 / pVbH) * 40;
      expect(
        pStaffPx,
        `${meta.id} Portrait (${pLayout.systemCount}x${pLayout.barsPerSystem}, vb=${pVbW}x${pVbH})`,
      ).toBeGreaterThanOrEqual(32);

      const lBox = makeBox(1308, 761);
      const lLayout = renderEtudeSvg(lBox, etude, opts);
      const lSvg = lBox.querySelector('svg')!;
      const [, , lVbW, lVbH] = (lSvg.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number);
      const lStaffPx = Math.min(1308 / lVbW, 761 / lVbH) * 40;
      expect(
        lStaffPx,
        `${meta.id} Landscape (${lLayout.systemCount}x${lLayout.barsPerSystem}, vb=${lVbW}x${lVbH})`,
      ).toBeGreaterThanOrEqual(32);
    }
  });

  it('persists and sanitizes classicsFavoritesOnly cleanly in storage.ts', () => {
    expect(createDefaultPreferences().classicsFavoritesOnly).toBe(false);

    const profile = createDefaultProfile('solid_returning');
    profile.preferences.classicsFavoritesOnly = true;
    profile.preferences.selectedClassicComposers = ['J.S. Bach', 'Niccolò Paganini'];
    saveProfile(profile);

    const reloaded = loadProfile();
    expect(reloaded.preferences.classicsFavoritesOnly).toBe(true);
    expect(reloaded.preferences.selectedClassicComposers).toEqual([
      'J.S. Bach',
      'Niccolò Paganini',
    ]);

    // Legacy / corrupted preference values sanitize safely to false
    const legacyJson = JSON.stringify({
      ...profile,
      preferences: {
        ...profile.preferences,
        classicsFavoritesOnly: 'invalid_string',
      },
    });
    const imported = importProfileJson(legacyJson);
    expect(imported.preferences.classicsFavoritesOnly).toBe(false);

    // Missing classicsFavoritesOnly migrates cleanly on loadProfile()
    const withoutField = {
      ...profile,
      preferences: { ...profile.preferences },
    };
    delete withoutField.preferences.classicsFavoritesOnly;
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(withoutField));
    const migrated = loadProfile();
    expect(migrated.preferences.classicsFavoritesOnly).toBe(false);
  });

  it('extracts bookmarked Classics IDs and resolves author + Favorites-only candidates accurately', async () => {
    const bachEtude = await loadReferenceEtude('bach_1006_opening');
    const pagEtude = await loadReferenceEtude('paganini_24_theme');
    const fakeStudioEtude = { ...bachEtude, id: 'llm_custom_123', source: 'llm' as const };
    const staleRefEtude = { ...bachEtude, id: 'ref_nonexistent_excerpt_xyz' };

    const favoriteIds = getBookmarkedReferenceIds([
      { etude: fakeStudioEtude },
      { etude: bachEtude },
      { etude: staleRefEtude },
      { etude: pagEtude },
      { etude: bachEtude }, // duplicate
    ]);
    expect(favoriteIds).toEqual(['bach_1006_opening', 'paganini_24_theme']);

    // 1. Favorites-only OFF strictly respects author filter
    const authorOnly = resolveClassicCandidates({
      selectedComposers: ['Niccolò Paganini'],
      favoritesOnly: false,
      favoriteIds,
    });
    expect(authorOnly.usingFavoritesPool).toBe(false);
    expect(authorOnly.fallbackReason).toBeNull();
    expect(authorOnly.candidates.length).toBeGreaterThan(0);
    expect(authorOnly.candidates.every((c) => c.composer === 'Niccolò Paganini')).toBe(true);

    // 2. Favorites-only ON with 0 favorites falls back safely to selected authors with no_favorites reason
    const noFavs = resolveClassicCandidates({
      selectedComposers: ['J.S. Bach'],
      favoritesOnly: true,
      favoriteIds: [],
    });
    expect(noFavs.usingFavoritesPool).toBe(false);
    expect(noFavs.fallbackReason).toBe('no_favorites');
    expect(noFavs.candidates.every((c) => c.composer === 'J.S. Bach')).toBe(true);

    // 3. Favorites-only ON with matching authors returns strictly the intersection
    const matched = resolveClassicCandidates({
      selectedComposers: ['J.S. Bach'],
      favoritesOnly: true,
      favoriteIds,
    });
    expect(matched.usingFavoritesPool).toBe(true);
    expect(matched.fallbackReason).toBeNull();
    expect(matched.candidates.map((c) => c.id)).toEqual(['bach_1006_opening']);

    // 4. Favorites-only ON with 0 favorites matching active authors flags fallbackReason and keeps all favorites
    const authorMismatch = resolveClassicCandidates({
      selectedComposers: ['Hans Sitt'],
      favoritesOnly: true,
      favoriteIds,
    });
    expect(authorMismatch.usingFavoritesPool).toBe(true);
    expect(authorMismatch.fallbackReason).toBe('no_favorites_for_authors');
    expect(authorMismatch.candidates.map((c) => c.id).sort()).toEqual([
      'bach_1006_opening',
      'paganini_24_theme',
    ]);
  });

  it('selectRandomReferenceEtudeAsync respects allowedIds and avoids immediate repeat when >= 2 favorites exist', async () => {
    const twoFavs = ['bach_1006_opening', 'paganini_24_theme'];

    // Even when recentIds contains both, excludeId must NOT be immediately repeated
    for (let i = 0; i < 6; i++) {
      const pick = await selectRandomReferenceEtudeAsync(
        twoFavs,
        undefined,
        undefined,
        'ref_bach_1006_opening',
        twoFavs,
      );
      expect(pick.id).toBe('ref_paganini_24_theme');
    }

    // With 1 favorite, still returns that favorite safely without throwing
    const sole = await selectRandomReferenceEtudeAsync(
      ['bach_1006_opening'],
      undefined,
      undefined,
      'ref_bach_1006_opening',
      ['bach_1006_opening'],
    );
    expect(sole.id).toBe('ref_bach_1006_opening');
  });
});
