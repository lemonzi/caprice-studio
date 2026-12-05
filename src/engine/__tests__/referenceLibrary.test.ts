// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  REFERENCE_BOWING_VARIANTS,
  REFERENCE_COMPOSERS,
  REFERENCE_EXCERPTS,
  getReferenceEtude,
  getReferenceExcerptMeta,
  isReferenceEtude,
  selectNextReferenceEtude,
  selectRandomReferenceEtude,
} from '../referenceLibrary';
import { renderEtudeSvg } from '../../notation/vexRenderer';
import { validateEtude } from '../validator';
import { durationToTicks, measureCapacityTicks } from '../violinTheory';
import type { RenderOptions, SkillId } from '../../types/etude';

describe('Public-Domain Verbatim Reference Library', () => {
  it('contains at least 10 curated, legible (11–16 bar) public-domain excerpts with complete attribution', () => {
    expect(REFERENCE_EXCERPTS.length).toBeGreaterThanOrEqual(10);
    expect(REFERENCE_COMPOSERS).toEqual(['J.S. Bach', 'Niccolò Paganini', 'Hans Sitt']);

    const seenIds = new Set<string>();
    for (const meta of REFERENCE_EXCERPTS) {
      expect(seenIds.has(meta.id)).toBe(false);
      seenIds.add(meta.id);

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

  it('compiles every single excerpt into a valid Etude with 0 validation errors and exact bar tick sums', () => {
    for (const meta of REFERENCE_EXCERPTS) {
      const etude = getReferenceEtude(meta.id);
      const report = validateEtude(etude);
      const errors = report.issues.filter((i) => i.severity === 'error');

      expect(errors, `${meta.id} had validation errors: ${JSON.stringify(errors)}`).toEqual([]);
      expect(report.valid, `${meta.id} should be valid`).toBe(true);
      expect(etude.id).toBe(`ref_${meta.id}`);
      expect(isReferenceEtude(etude)).toBe(true);
      expect(etude.subtitle).toBe(`${meta.composer} · ${meta.barRange}`);
      expect(etude.subtitle).not.toContain('Verbatim Public Domain');
      expect(etude.measures.length).toBe(meta.barCount);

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

  it('supports all bowing variants cleanly with 0 validation errors on compatible studies', () => {
    const compatible = REFERENCE_EXCERPTS.filter((e) => e.supportsBowingVariants);
    expect(compatible.length).toBeGreaterThanOrEqual(3);

    const target = compatible[0]; // sitt_32_5_detache
    for (const variant of REFERENCE_BOWING_VARIANTS) {
      const etude = getReferenceEtude(target.id, variant.id);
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

  it('preserves verbatim canonical pitches on signature public-domain openings', () => {
    // Bach BWV 1006 Preludio Bar 1: R(8) E6(16) D#6(16) E6(8) B5(8) G#5(8) B5(8)
    const bach1006 = getReferenceEtude('bach_1006_opening');
    const b1006m1 = bach1006.measures[0].events.map((e) => (e.isRest ? 'R' : e.pitches[0].vexKey));
    expect(b1006m1).toEqual(['R', 'e/6', 'd#/6', 'e/6', 'b/5', 'g#/5', 'b/5']);

    // Bach BWV 1006 Bariolage Bar 1 (score M13) alternates open E5 (E0) and stopped E5 (A4)
    const bariolage = getReferenceEtude('bach_1006_bariolage_ae');
    const e5Strings = bariolage.measures[0].events
      .filter((e) => !e.isRest && e.pitches[0].midi === 76)
      .map((e) => `${e.pitches[0].string}${e.pitches[0].finger}`);
    expect(e5Strings).toContain('E0');
    expect(e5Strings).toContain('A4');

    // Bach BWV 1001 Presto Bar 1: G5 Bb5 G5 D5 G5 D5
    const bach1001 = getReferenceEtude('bach_1001_presto_cascade');
    const b1001m1 = bach1001.measures[0].events.map((e) => e.pitches[0].vexKey);
    expect(b1001m1).toEqual(['g/5', 'bb/5', 'g/5', 'd/5', 'g/5', 'd/5']);

    // Paganini Caprice No. 24 Tema Bar 1: A4 R A4 A4 C5 B4 A4
    const pag24 = getReferenceEtude('paganini_24_theme');
    const p24m1 = pag24.measures[0].events.map((e) => (e.isRest ? 'R' : e.pitches[0].vexKey));
    expect(p24m1).toEqual(['a/4', 'R', 'a/4', 'a/4', 'c/5', 'b/4', 'a/4']);
  });

  it('cycles through selectNextReferenceEtude() without repeating and honors skill & composer filters', () => {
    const visited: string[] = [];
    for (let i = 0; i < REFERENCE_EXCERPTS.length; i++) {
      const next = selectNextReferenceEtude(visited);
      expect(visited).not.toContain(next.id);
      visited.push(next.id);
    }
    expect(new Set(visited).size).toBe(REFERENCE_EXCERPTS.length);

    // Next call after exhausting the catalog picks the least-recently-played excerpt
    const wrapped = selectNextReferenceEtude(visited);
    expect(wrapped.id).toBe(visited[0]);

    // Skill filtering returns only excerpts matching that skill when available
    const skills: SkillId[] = ['bowing', 'arpeggios', 'agility', 'shifting'];
    for (const skill of skills) {
      const filtered = selectNextReferenceEtude([], skill);
      expect(filtered.skillId).toBe(skill);
    }

    // Composer filtering restricts cycling strictly to allowedComposers (falling back to all if empty)
    const paganiniIds = REFERENCE_EXCERPTS.filter((e) => e.composer === 'Niccolò Paganini').map(
      (e) => `ref_${e.id}`,
    );
    const seenPaganini: string[] = [];
    for (let i = 0; i < paganiniIds.length; i++) {
      const pick = selectNextReferenceEtude(seenPaganini, undefined, undefined, ['Niccolò Paganini']);
      expect(paganiniIds).toContain(pick.id);
      expect(seenPaganini).not.toContain(pick.id);
      seenPaganini.push(pick.id);
    }

    const fallbackPick = selectNextReferenceEtude([], undefined, undefined, []);
    expect(isReferenceEtude(fallbackPick)).toBe(true);

    const randomPag = selectRandomReferenceEtude([], ['Niccolò Paganini'], undefined, fallbackPick.id);
    expect(paganiniIds).toContain(randomPag.id);
  });

  it('guarantees >=32px staff height for every Classics excerpt on real 13" iPad Portrait (966x1103) and Landscape (1308x761) SVG viewports', () => {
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

    for (const meta of REFERENCE_EXCERPTS) {
      const etude = getReferenceEtude(meta.id);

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
});
