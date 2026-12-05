# Caprice Studio — Violin Repertoire Research, Quality Audit & Expansion Blueprint

> **Author:** `etude-researcher` (Violin Repertoire Researcher & Musical Quality Critic)  
> **Scope:** Public-domain symbolic & engraved score harvest, empirical side-by-side audit of Caprice Studio's algorithmic (`src/engine/generator.ts`, `src/engine/patterns.ts`) and AI (`src/engine/llmClient.ts`) composers against canonical violin etudes, and a bigger-picture Repertoire & Technique Expansion Plan beyond Kreutzer & Enrico Polo.

---

## 1. Public-Domain Score Harvest & Reachability Inventory

We verified direct network reachability and harvested real public-domain violin scores into `research-scratch/` to ground this audit in actual notes rather than impressions.

| Source | Reachable? | Formats Available | Real Public-Domain Violin Works Verified / Downloaded | License / Notes |
| --- | --- | --- | --- | --- |
| **IMSLP** (`imslp.org`, `s9.imslp.org`, `ks15.imslp.org`) | Yes (`HTTP 200`) | Engraved PDFs (Urtext / Schirmer / David / Peters) | Kreutzer *42 Études* (`IMSLP888013`), Fiorillo *36 Caprices* (`IMSLP23369`), Mazas *Op. 36* (3 books), Dont *Op. 35/37*, Rode *24 Caprices*, Gaviniès *24 Matinées* | Public Domain (scanned PDFs; ideal for visual/harmonic DNA extraction, not directly machine-parseable without OMR) |
| **ViolinSheetMusic.org** (`violinsheetmusic.org`) | Yes (`HTTP 200`) | Clean per-etude PDFs (109–293 KB) | **Downloaded & inspected:** Kreutzer **#2, #8, #12, #13, #32, #42** | Public Domain; fast, crisp individual study plates |
| **El-Atril** (`el-atril.com`) | Yes (`HTTP 200`) | Complete PDF books | **Verified:** Enrico Polo *30 Estudios en Cuerdas Dobles* (Ricordi), Kreutzer *42 Études* | Public Domain / archive mirror |
| **Mutopia Project** (`mutopiaproject.org`) | Yes (`HTTP 200`) | **Symbolic LilyPond `.ly`** + MIDI | **Downloaded & unpacked:** Paganini *Caprices Op. 1* **#1, #2** (`Caprice_1_notes.ly`, `Caprice_2_notes.ly`), Bach *Partita I* **BWV 1002** (`partita-1-lys.zip`); also hosts Paganini #3, #23, #24 | Creative Commons / Public Domain; directly parseable symbolic notation with fingerings, bowings, articulations |
| **GitHub — Bach Violin Dataset** (`salu133445/bach-violin-dataset`) | Yes (`HTTP 200`) | **Symbolic MusicXML `.mxl`** + note CSVs | **Downloaded & analyzed:** Bach **BWV 1006 Preludio** (bariolage/compound melody), **BWV 1001 Fuga** (polyphonic double/triple stops); full BWV 1001–1006 available | Public Domain reference scores (MIT code); cleanest machine-readable solo violin polyphony corpus |
| **MuseScore / OpenScore** | Partial (web search only) | Community `.mscz`/`.mxl` | User transcriptions of Kreutzer #2–#42 and Enrico Polo #1–#30 exist, but downloads are auth-gated | Use only as metadata reference; rely on Mutopia + GitHub MusicXML + IMSLP for open ingestion |

**Key takeaway for future corpus ingestion:** Symbolic MusicXML/LilyPond coverage is rich for **Bach Solo Violin** and **Paganini Caprices**, while **Kreutzer, Polo, Fiorillo, Mazas, and Dont** live primarily as public-domain PDFs on IMSLP. Rather than scraping/OMR-ing full PDFs at runtime, the highest-leverage architecture is to distill **12–20 compact, copyright-free structural & harmonic blueprints** (exact Roman-numeral modulatory graphs, motivic cell grammar, voice-leading templates, and bowing matrices) directly into `patterns.ts` and the AI composer prompt.

---

## 2. Real Musical DNA Extracted from Canonical Works

Visual inspection of the downloaded Kreutzer plates (#2, #8, #12, #13, #32, #42) and symbolic parsing of Bach (BWV 1006, BWV 1001) and Paganini (Caprice #1) reveal **six defining musical traits** that separate a beloved conservatory etude from a mechanical drill:

1. **Kreutzer #2 (C Major, *Allegro moderato*, 4/4 — Bowing & Compound Melody):**
   - **25 canonical bowing variants** (including whole-bow/point/nut distribution, firm staccato, and *saltato* triplets).
   - **2-chord-per-bar harmonic rhythm** right from bar 1 (`I → V7/I` unfolding inside the bar), modulating cleanly to **V (G major, F♯)** by bar 5, then **vi/ii (A minor / D minor, G♯/C♯)** in the development, before a sweeping dominant-pedal sequence and scalar climax to `C6`.
   - **Never repeats the exact 4-note cell verbatim back-to-back** — every beat transforms the contour (turn, widening leap, scalar lead-in) to drive forward.
2. **Kreutzer #8 (E Major, *Allegro non troppo*, 6/8 — Arpeggios & String Crossings):**
   - **2-bar call-and-response phrase architecture**: bar 1 sweeps up a 3-string broken E-major triad and cascades down a diatonic scale; bar 2 answers on `V7`.
   - **Dramatic modal & key excursion** on page 2: modulates through **E minor → G major → C major** (natural signs everywhere) via diminished-7th pivots, culminating in a soaring `ossia` climax to `E6`.
3. **Kreutzer #12 (A Minor, *Allegro moderato*, 4/4 — 4-String Shifting Arpeggios):**
   - **2-bar registral arch** climbing 3 octaves (`A3` on G string → `A6` on E string across 1st → 3rd → 5th → 7th positions) and **landing on a sustained half-note apex** on beats 3–4 of every second bar — giving the violinist's ear and arm a real melodic arrival!
   - **Rich chromatic harmony**: `i → V6/5 → i → V4/2/iv → iv → vii°7 → III → V → vii°7/V → bII (Neapolitan B♭ major!) → vii°7 → i`.
4. **Kreutzer #13 (A Major, *Moderato*, 4/4 — Bariolage & 3-Voice Implied Polyphony):**
   - **Three independent implied voices** from bar 1: walking **bass** on beats 1 & 3 (`A3 → G♯3 → F♯3 → E3`), ringing **inner pedal** (`E4`) on off-16ths, and singing **soprano** (`A4 → B4 → C♯5 → D5 → E5`).
   - **Modal mixture & Neapolitan color** (shifts to A minor with `C♮/G♮/F♮` and `B♭` Neapolitan), reserving the signature open-E / 4th-finger-E **bariolage shimmer** for the **dominant pedal climax** rather than looping it for 16 straight bars.
5. **Kreutzer #32 (F Major, *Andante*, 4/4) & #42 (D Minor, *Moderato*, 6/8) — Polyphonic Double Stops:**
   - **True heterorhythmic 2-voice counterpoint**: in #32, the soprano sings dotted-quarter + eighth melodies (`C5. – D5 | C5. – B♭4`) while the lower voice weaves continuous 8th-note scales underneath, generating genuine **`4–3`, `7–6`, and `9–8` suspensions**, contrary motion, oblique holds, and 3-note cadential chords.
   - **#42 is a miniature solo-violin fugue** (subject in Dm → answer in Am + countersubject → sequential episodes → dominant pedal `allargando` → Picardy-third `D–F♯–A` finale).
6. **Enrico Polo *30 Studies in Double Stops* (Op. 30, Ricordi 1922) & Bach BWV 1001/1006:**
   - Polo's genius is **Italianate vocal voice-leading inside ergonomic 1st–3rd position frames**: every study uses oblique anchor tones, smooth **contrary motion** (expanding `3rd → 5th → 6th` or contracting `6th → 5th → 3rd`), prepared suspensions, and **shared-finger string pivots** (`1–2 → 2–3`) timed to genuine harmonic resolutions — never arbitrary dyad ping-ponging.
   - Paganini *Caprice #1* (E major, 2/4) shifts harmony **every 8th-note beat**, modulates abruptly to the chromatic mediant **G major** at bar 16, and punctuates 32nd-note ricochet waves with crisp staccato 16th double-note landings and 3-note chords.

---

## 3. Side-by-Side Audit: Caprice Studio vs. Canonical Repertoire

We ran a diagnostic harness (`research-scratch/analyze_ours.ts`) generating 7 representative Level 5–7, 16-bar etudes from [`generateAlgorithmicEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L3238) and compared their quantitative metrics against Bach BWV 1006 & BWV 1001 (`research-scratch/analyze_bach.py`) and the Kreutzer plates.

### 3.1 Quantitative Benchmark Table

| Study / Benchmark | Unique PCs (/12) | Pitch Range (st) | Unique Bar Rhythms | Heterorhythmic Bars | Top-Line Intervals (`uni / step / 3rd / 4-5th / 6+`) | DS Voice Motion (`par / sim / obl / con`) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Bach BWV 1006 Preludio** (32 bars) | 8 | 29 | 5 / 32 | **16 / 32 (50%)** | `23% / 30% / 14% / 16% / 16%` | — (compound melody) |
| **Bach BWV 1001 Fuga** (32 bars) | **12** | **32** | **29 / 32** | **27 / 32 (84%)** | `18% / 47% / 10% / 12% / 13%` | Rich oblique + contrary + 3/4-note chords |
| **Ours: `bow_kreutzer2_perms` L5** (G maj, 16 bars) | 8 | 27 | 2 / 16 | 0 / 16 | `6% / 20% / 30% / 31% / 13%` | — |
| **Ours: `bow_bariolage` L6** (A maj, 16 bars) | **5** ⚠️ | **10** ⚠️ | 2 / 16 | 0 / 16 | **`58%` uni** ⚠️ `/ 17% / 10% / 15% / 0%` | — |
| **Ours: `arp_kreutzer_12` L6** (Am, 16 bars) | 11 | 35 | 2 / 16 | 0 / 16 | `2% / 6% / 65% / 27% / 1%` | — |
| **Ours: `shift_old_finger` L6** (D maj, 16 bars) | 9 | 26 | 3 / 16 | 0 / 16 | `6% / 79% / 9% / 4% / 1%` | — |
| **Ours: `polo_cantabile_thirds` L6** (F maj, 16 bars) | 9 | 25 | 3 / 16 | **0 / 16** ⚠️ | `12% / 81% / 6% / 0% / 2%` | `35% / 50% / 12% /` **`4%`** ⚠️ |
| **Ours: `cds_polo_two_voice` L7** (Dm, 16 bars) | 11 | 20 | 2 / 16 | **0 / 16** ⚠️ | `5% / 50% / 30% / 12% / 3%` | `17% / 38% / 38% /` **`5%`** ⚠️ |
| **Ours: `agil_melodic_frames` L6** (C maj, 16 bars) | 9 | 26 | 2 / 16 | 0 / 16 | `2% / 68% / 25% / 4% / 2%` | — |

### 3.2 Six Concrete Musical Deficits Identified in the Current Codebase

#### Deficit 1: Verbatim Beat/Bar Looping & Zero Motivic Development
- **Evidence in our output (`bow_kreutzer2_perms`, G Major):**
  ```text
  B1[I]:  g/4 d/4 b/3 a/4 | g/4 d/4 b/3 a/4 | a/4 d/4 b/3 g/4 | a/4 d/4 b/3 g/4
  B2[V6]: a/4 d/4 f#/4 g/4 | a/4 d/4 f#/4 g/4 | g/4 d/4 f#/4 a/4 | g/4 d/4 f#/4 a/4
  ```
  Every beat in [`composeBowingEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L2482-L2499) uses the exact same 4-note formula `[anchor, chordLower, chordMid, passing]` repeated **verbatim twice per half-bar**.
- **Evidence in `agil_melodic_frames` (C Major):**
  ```text
  B1[I]:   g/4 a/4 b/4 c/5 b/4 c/5 d/5 b/4
  B4[iii]: g/4 a/4 b/4 c/5 b/4 c/5 d/5 b/4   <-- Note-for-note identical to Bar 1 despite I -> iii!
  ```
  Because [`contourPattern`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L2845-L2850) cycles `b % 3` and `startMidi` snaps to `g/4` again, Bar 4 clones Bar 1 verbatim.
- **Evidence in `shift_old_finger` (D Major):**
  ```text
  B4[iii]: a/4 b/4 a/4 b/4 a/4   <-- Ping-pong oscillation!
  ```
  When `contourTarget` sits between `A4` and `B4`, [`stepGoal`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L1030-L1032) oscillates endlessly, and the 16-bar *Shifting* etude contains only **4 shifts total** (with 79% stepwise motion and 1% leaps ≥ 6th).
- **Evidence in `arp_kreutzer_12` (A Minor):**
  ```text
  B3[iv]: ... d/5 f/5 | f/5 f/5 d/5 a/4 ...  <-- Triple repeated f/5 peak!
  ```
  [`makeWaveIndices()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L1203-L1213) clamps `lo + 5` onto `maxI` when `chordPool` is small, causing awkward stuttering peaks instead of Kreutzer #12's clean 2-bar arch + half-note arrival.

#### Deficit 2: Bariolage & Compound Melody Poverty
- **Evidence in `bow_bariolage` (A Major, L6):**
  ```text
  B1[I]:   c#/5 e/5 e/5 e/5 | c#/5 e/5 e/5 e/5 | b/4 e/5 e/5 e/5 | b/4 e/5 e/5 e/5
  B3[vi6]: c#/5 e/5 e/5 e/5 | c#/5 e/5 e/5 e/5 | b/4 e/5 e/5 e/5 | b/4 e/5 e/5 e/5
  B4[V4/2]: d/5 e/5 e/5 e/5 | d/5 e/5 e/5 e/5 | e/5 e/5 e/5 e/5 | e/5 e/5 e/5 e/5
  ```
  Only **5 pitch classes**, a **10-semitone range**, **58% unisons**, and **0 shifts** across 16 bars! In [`composeBowingEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L2281-L2346), `bow_bariolage` locks onto 2 strings in 1st position and repeats `[melody, open, 4th-unison, open]` nonstop. Compare with Bach BWV 1006 (29-semitone range, 23% unisons) and Kreutzer #13 (3-voice bass + inner pedal + soprano counterpoint across 3–4 strings, saving the unison shimmer for the dominant climax).

#### Deficit 3: 1-Chord-Per-Bar Harmonic Rhythm & Missing Real Modulations
- [`patterns.ts`](file:///home/antigravity/generative-etudes/src/engine/patterns.ts#L141-L195) has 5 solid progressions (`classical_drive`, `circle_of_fifths`, `polo_cantabile`, `chromatic_ladder`, `bariolage_pedal`), which is a great foundation, **but**:
  - **Harmonic rhythm is locked to 1 chord per bar** (`measure.harmony` is a single string). Real Kreutzer #2, #8, #13, and Paganini #1 accelerate to **2 chords per bar** approaching cadences and sequences!
  - **Zero true modulations or key-area excursions** — there is no tonicization of V (with a half-cadence / authentic cadence in V at bar 8 of a 16-bar study), no relative major/minor excursion, no **Neapolitan (`bII6`)**, no **augmented-6th (`It+6`/`Ger+6`)**, no **modal mixture** (`iv` / `bVI` in major, Picardy `I` in minor), and no **dominant pedal point** (`V` bass held for 2–3 bars under shifting upper-voice harmonies).

#### Deficit 4: 100% Homorhythmic Double Stops & Weak Voice Leading
- Both [`composeDoubleStopsEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L1334) and [`composeCrossedDoubleStopsEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L1595) move both voices on **every single beat simultaneously** (`0%` heterorhythmic bars vs. Bach BWV 1001's `84%` and Kreutzer #32's signature dotted-quarter soprano over running 8th-note bass).
- **Contrary motion is almost absent (`4–5%`)** while parallel/similar motion dominates (`85%` in `polo_cantabile_thirds`).
- **Missing suspensions (`4–3`, `7–6`, `9–8`)**: `ChordSpec` in `patterns.ts` already defines `suspensionOffset` (lines 83, 99, 103, 125, 129), **but `generator.ts` never reads `chord.suspensionOffset` anywhere!**
- **Secondary-dominant chord tones dropped in double stops**: In `polo_cantabile_thirds` (F Major), Bar 2 `[V6/5/ii]` (= `D7/F♯`) rendered `e/4+c/5`, `bb/4+d/5`, `c/5+e/5`, `bb/4+d/5` — completely omitting `F♯`, because [`composeDoubleStopsEtude()`](file:///home/antigravity/generative-etudes/src/engine/generator.ts#L1487-L1503) searches `scalePool` without enforcing the chord's characteristic tendency tone (3rd/leading tone) on beats 1–2!
- **Position ceiling under-used in `crossed_double_stops`**: Even at Level 7 (`maxPosition: 4`), `cds_polo_two_voice` stayed at `MaxPos: 1, Shifts: 0` because Mode D hardcodes `targetPos: 1`.

#### Deficit 5: Rhythmic Monotony & Boxy Phrase Boundaries
- Across all 7 generated 16-bar studies, `Unique Bar Rhythms` was **2 or 3 out of 16** (15 identical bars + 1 final cadence bar).
- Real etudes breathe: they feature **anacrusis (pickup) starts**, **2-bar or 4-bar phrase cadences** (brief half-note or quarter+rest breath at bar 8 of a 16-bar study, like Kreutzer #13's rest on beat 4 before the new section!), **accelerating harmonic/rhythmic drive into the climax**, and **written-out cadential flourishes**.

#### Deficit 6: AI Composer Prompt (`src/engine/llmClient.ts`) Under-Specifies Musical Craft
- [`buildEtudeComposerSystemPrompt()`](file:///home/antigravity/generative-etudes/src/engine/llmClient.ts#L888-L901) is only 10 lines long: it enforces violin biomechanics well, **but gives the LLM zero concrete repertoire blueprints, zero motivic-development rules, zero few-shot JSON measure examples, and only 3 styles (`kreutzer | polo | kreutzer_polo`)**. Without structural blueprints, LLMs default to safe, generic diatonic scales/arpeggios.

---

## 4. Thinking Bigger: The Expanded Violin Etude Universe

Right now Caprice Studio frames everything through just **2 lineages** (`Kreutzer` + `Enrico Polo`) and **6 skills** (`shifting`, `arpeggios`, `double_stops`, `crossed_double_stops`, `bowing`, `agility`). Violin pedagogy has a **300-year living canon** of concert-grade studies that unlocks dramatically richer music, character, and technical conditioning — all while keeping the exact same 1-screenful (8/12/16-bar) ergonomic format.

### 4.1 Seven Master Lineages (Expanded `EtudeStyle` / Repertoire Personas)

| Lineage | Canonical Touchstones | Musical Character & Harmonic Signature | Signature Violin Techniques Unlocked | Ideal Difficulty Band |
| --- | --- | --- | --- | :---: |
| **1. Kreutzer** *(Athletic Classical Foundation)* | *42 Études* (#2, #7, #8, #11–13, #27, #32, #42) | Crisp Classical drive, circle-of-fifths, Neapolitan/dim7 arpeggios, clear V-key modulations | 25 bowing permutations, martelé, string-crossing arpeggios, guide-finger shifts, classical trills, 2-voice fugato | L1 – L8 |
| **2. Enrico Polo** *(Italianate Double Stops)* | *30 Studies in Double Stops* (Op. 30) | Warm *bel canto* vocalism, `4–3`/`7–6` suspensions, smooth contrary/oblique voice leading | Open-string drones, interlocked 3rds, shared-finger 6th swaps, oblique anchor crossings, cantabile octaves/10ths | L1 – L10 |
| **3. Federigo Fiorillo** *(Cantabile Elasticity & Bariolage)* | *36 Caprices, Op. 3* (#8, #13, #22, #28, #36) | Operatic *Adagio* recitative + sparkling *Allegro* caprice; singing upper-position phrasing | Expressive high-position shifts (`sul A`/`sul G`), 3-string bariolage, long-bow slurred staccato, rhythmic elasticity & ornaments | L4 – L9 |
| **4. Jacques Féréol Mazas** *(Melodic Concert Studies)* | *Op. 36* Bk 1 (*Spéciales*) & Bk 2 (*Brillantes*) | Salon-concerto charm, dance meters (6/8, 3/4, 2/4), bold dynamic contrasts (`p` ↔ `sfz`/`f`) | **Sautillé, ricochet (jeté), collé**, syncopated accents, undulating 3- & 4-note rolled chords, playful spiccato melodies | L2 – L8 |
| **5. Jacob Dont** *(Chromatic Polyphony & Intricate Crossings)* | *Op. 37* (Prep) & *Op. 35* (*24 Études & Caprices*) | Dense Romantic chromaticism, enharmonic dim7 pivots, relentless contrapuntal weave | Intricate multi-string crossings, chromatic double stops, finger independence under sustained chords, asymmetrical accents | L5 – L10 |
| **6. Pierre Rode & Pierre Gaviniès** *(High-Position Virtuoso Cantabile)* | Rode *24 Caprices* (all 24 keys); Gaviniès *24 Matinées* | Dramatic operatic declamation, wide registral leaps, noble *Maestoso* & *Siciliano* forms | **High-position cantabile** (4th–7th pos), wide interval leaps (10ths/12ths), 3- & 4-note chordal voicings, left-hand extensions | L6 – L10 |
| **7. Bach / Paganini-Lite** *(Polyphonic Architecture & Virtuoso Color)* | Bach *BWV 1001–1006*; Paganini *Caprices #1, #2, #9, #13, #16* | Baroque 3-voice compound melody & fugato; Romantic *perpetuum mobile* & chromatic mediant shifts | **3-voice compound melody** (bass + pedal + soprano), **natural & artificial harmonics**, left-hand pizzicato / ricochet arpeggios, **fingered octaves & broken 10ths** | L5 – L10 |

### 4.2 Expanded Technique Taxonomy (New Archetypes Plugging Directly Into Existing + New Skills)

Even before adding brand-new `SkillId`s, we can immediately enrich our existing 6 skills AND introduce 2 optional high-value skills (`polyphony_chords`, `color_ornaments`):

| Skill Domain | Existing Archetypes | High-Impact New Archetypes (Beyond Kreutzer/Polo) |
| --- | --- | --- |
| **`bowing`** | Kreutzer #2 perms, martelé, string-cross slurs, hooked, spiccato, bariolage | **`bow_mazas_ricochet`** (3–4 note thrown *jeté* on broken triads), **`bow_sautille_perpetuum`** (Paganini/Mazas rapid middle-bow *sautillé*), **`bow_colle_pinch`** (crisp frog/lower-half *collé* + recovery), **`bow_fiorillo_3str_bariolage`** (true 3-string bass+pedal+soprano wave), **`bow_syncopated_offbeat`** (Mazas/Dont cross-barline & off-beat `sfz` accents) |
| **`arpeggios`** | 2-string, 3/4-string, dom7/dim7, harmonic cycle, Kreutzer #12 | **`arp_bach_compound_3voice`** (Bach BWV 1006 / Kreutzer #13 3-voice implied polyphony), **`arp_paganini_ricochet_chords`** (Caprice #1-style 4-string undulating chord waves), **`arp_mazas_rolled_chords`** (3- & 4-note broken/arpeggiated concert chords) |
| **`shifting`** | same-finger, old-finger, new-finger, half/whole, leap, string-cross | **`shift_fiorillo_cantabile_sul_g`** (singing 1-string *sul G* / *sul D* vocal line across pos 1–5), **`shift_gavinies_wide_leap`** (6th/octave/10th expressive leaps with silent guide tones), **`shift_chromatic_gliss_frame`** (Dont chromatic position climbing) |
| **`double_stops` & `crossed_double_stops`** | Polo drones, 3rds, 6ths, octaves, unisons, 10ths, fingered octaves, anchor/interlock/swap/2-voice | **`ds_bach_fugato_2voice`** (Kreutzer #42 / Bach heterorhythmic 2-voice imitation & suspensions), **`ds_kreutzer32_cantabile_counterpoint`** (dotted soprano over flowing 8th-note bass), **`ds_dont_chromatic_thirds`** (chromatic 3rds/6ths with dim7 enharmonic pivots), **`ds_chordal_chorale`** (Bach/Mazas 3- & 4-note broken chords resolving into 2-voice polyphony) |
| **`agility`** | melodic frames, trills, chromatic, extensions, DS trills | **`agil_ornaments_turns_mordents`** (Fiorillo/Rode Baroque-Classical turns, appoggiaturas, and mordents), **`agil_natural_harmonics`** (Mazas/Paganini ringing natural harmonics woven into melodic peaks — `articulation: 'harmonic'` is ALREADY in `src/types/etude.ts`!), **`agil_dont_finger_independence`** (holding a stopped finger down while adjacent fingers articulate fast figures) |

---

## 5. Prioritized, Concrete Upgrade Plan

### Part A: Local Algorithmic Composer Upgrades (`src/engine/patterns.ts` & `src/engine/generator.ts`)

#### P0 — Immediate Musicality Leap (High Impact, Zero Schema Breaking Changes)
1. **Upgrade Harmonic Engine (`patterns.ts`) — Modulations, Half-Bar Harmonic Rhythm & Chromatic Color:**
   - Add **5 new `ProgressionId`s**:
     - `modulating_to_dominant`: bars 1–4 in `I`, bars 5–8 tonicize `V` (`V/V → V` half-cadence / authentic arrival in V!), bars 9–12 sequence back through `vi → ii` (or `bII6` Neapolitan!), bars 13–16 `I6/4 → V7 → I`.
     - `neapolitan_dramatic` (Kreutzer #12 / Dont minor): includes `bII6` (Neapolitan sixth), `vii°7/V`, `V7/iv`, and optional **Picardy third** ending!
     - `dominant_pedal_climax` (Kreutzer #13 / Bach): holds `V` in the bass for bars 10–13 while upper harmonies shift `V → vii°7/V → I6/4 → V7`.
     - `modal_mixture_lyric` (Fiorillo / Mazas): borrows `iv`, `bVI`, and `bVII` in major keys for Romantic warmth.
     - `bach_circle_sequence`: 2-chord-per-bar sequential chains (`I → IV7 → vii°7 → iii7 → vi7 → ii7 → V7 → I`).
   - Support **split-bar harmony** (`chordA` on beats 1–2, `chordB` on beats 3–4, displayed as `"I – V6"` in `measure.harmony`) on pre-cadential bars (`barCount - 2`) and energetic Kreutzer/Mazas bars.

2. **Motivic Cell & Transformation Engine (`generator.ts`) — Kill Verbatim Looping Forever:**
   - Replace the static 4-note formula in `composeBowingEtude`, `composeAgilityEtude`, and `composeShiftingEtude` with a **2-bar Motivic Cell Engine**:
     - Define 6 idiomatic violin **Motif Shapes** (e.g., `arch_climb`, `turn_leap`, `broken_scale_cascade`, `compound_bass_soprano`, `sighing_appoggiatura`, `sequential_step`).
     - In a 16-bar etude, structure **4 × 4-bar phrases** (`A [1–4] → A' [5–8, modulating/half-cadence] → B [9–12, fragmentation & sequence to climax] → A'' [13–16, return + cadential flourish]`).
     - **Anti-repetition guard**: never emit the exact same 4-note pitch tuple on consecutive beats, never repeat two consecutive identical bars (like Bar 1 = Bar 4 in `agil_melodic_frames`), and prevent clamped peak stutters (`f/5 f/5 f/5` in `arp_kreutzer_12`).

3. **Rewrite `bow_bariolage` as True 3-Voice Kreutzer #13 / Bach BWV 1006 Compound Melody:**
   - Instead of `[mel, open, 4th, open]` for 15 bars:
     - **Bars 1–8**: 3-voice arpeggiated compound melody across 3 strings (`[bass, inner-pedal, soprano, inner-pedal]`) with a walking bass line (`A3 → G♯3 → F♯3 → E3`) and rising soprano.
     - **Bars 9–12 (Climax on Dominant Pedal)**: unleash the signature **open-E vs. 4th-finger-E bariolage shimmer** over moving chord tones!
     - **Bars 13–16**: sweeping return + crisp scale flourish into the tonic arrival.
   - This immediately lifts `bow_bariolage` from 5 PCs / 10 st / 58% unisons to ~9 PCs / 24+ st / ~22% unisons.

4. **Upgrade Double-Stop Voice Leading (`composeDoubleStopsEtude` & `composeCrossedDoubleStopsEtude`):**
   - **Activate `chord.suspensionOffset`** (already defined in `patterns.ts`!): on beat 1 of `IV`, `V7`, and `ii6` bars, hold the previous bar's common tone as a **prepared `4–3` or `7–6` suspension** and resolve it downward by step on beat 2!
   - **Enforce characteristic chord tones** (leading tone / 3rd / 7th of secondary dominants like `V6/5/ii`) on beat 1 of every bar so `V6/5/ii` actually *sounds* like a secondary dominant.
   - **Score contrary & oblique motion positively** inside `findMusicalDoubleStop` / dyad selection (bonus `-3.0` for contrary motion, `-2.0` for oblique motion, penalty `+2.5` for >2 consecutive parallel moves unless `polo_cantabile_thirds` or `ds_octaves_1_4`). Target: **≥ 25% contrary + ≥ 25% oblique motion**.
   - **Honor `maxAllowedPos` in `crossed_double_stops`**: allow Mode D (anchor crossings) to climb to 2nd/3rd position in bars 9–13 at L5+ instead of hardcoding `targetPos: 1`.

#### P1 — Structural & Expressive Upgrades (Small, Clean IR Extension)
5. **Heterorhythmic 2-Voice Polyphony (Kreutzer #32 / #42 & Bach Fuga Support):**
   - Extend `Measure` with an optional `secondaryVoice?: VoiceEvent[]` (or VexFlow 2-voice overlay on the same staff: stems up = Voice 1, stems down = Voice 2).
   - Enables **sustained half/dotted-quarter melody in Voice 1 while Voice 2 moves in 8th notes** — unlocking authentic Kreutzer #32, Enrico Polo #15–30, and Bach polyphonic studies!
6. **Phrase-Aware Rhythm & Breath Architecture:**
   - Add **mid-point half-cadence breaths** at bar 8 of 16-bar studies (e.g. a quarter note + 8th rest or sustained half-note dominant arrival before bar 9 launches the development), **Kreutzer #12 2-bar half-note apexes**, and **Mazas/Fiorillo 3-note rolled chords** on strong structural downbeats (`pitches.length === 3` allowed on climaxes, not just the final bar!).
   - Activate `articulation: 'harmonic'` (already in `src/types/etude.ts`!) for ringing natural harmonics at phrase peaks in Mazas/Fiorillo/Paganini-lite studies.

---

### Part B: AI Composer Prompt & Few-Shot Blueprint Upgrades (`src/engine/llmClient.ts`)

Currently [`buildEtudeComposerSystemPrompt()`](file:///home/antigravity/generative-etudes/src/engine/llmClient.ts#L888-L901) asks the model to "be melodic like Kreutzer and Polo" without showing *how*. Upgrading the prompt will produce an immediate, dramatic jump in AI-composed etude quality:

1. **Lineage Persona Injection (`style` → Composer Persona):**
   - Expand `EtudeStyle` (or map via `archetypeId` / user steer) to inject a concise **3-line composer persona** for **Kreutzer, Enrico Polo, Fiorillo, Mazas, Dont, Rode/Gaviniès, and Bach/Paganini-lite** (specifying typical meter, harmonic vocabulary, bowing color, and phrase form).
2. **Mandatory Musical Architecture Rules in System Prompt:**
   - **4-Phrase Form (`A – A' – B – A''`)**: require a recognizable 1- or 2-bar motivic cell in bars 1–2, sequential/modulatory development (to V, vi, or relative major/minor) in bars 5–8, climax at 65–78% of bars (with chromatic tension like `vii°7/V`, `V/V`, or `bII6`), and a cadential flourish into `V7 → I/i`.
   - **Anti-Stutter & Anti-Ping-Pong Law**: forbid verbatim beat-to-beat pitch repetition, forbid identical non-adjacent bars under different harmonies, and require ≥ 25% contrary/oblique motion in double-stop studies.
   - **Compound Melody & Voice Independence**: for 16th-note single-line studies (Kreutzer #2/#13, Bach), instruct the model to weave **2–3 implied voices** (bass anchor + inner pedal + moving soprano) rather than aimless scalar noodling.
3. **Skill-Specific Compact Few-Shot Blueprints (2–4 Bars of Validated JSON / Symbolic Sketch):**
   - Inject **one 2-bar structural exemplar** matched to `plan.skillId` into the user prompt (cost: ~250 tokens, massive quality ROI):
     - `bowing`: Kreutzer #2-style 2-chord-per-bar compound-melody opening (`I → V6/5`) with asymmetric slurs.
     - `arpeggios`: Kreutzer #12-style 2-bar 3-octave sweeping arch landing on a high half-note peak.
     - `double_stops` / `crossed_double_stops`: Enrico Polo-style 2-bar contrary/oblique progression with a `4–3` suspension and shared-finger pivot (`(1,2) → (2,3)`).
     - `shifting`: Fiorillo/Kreutzer #11-style singing *cantabile* leap into 3rd position with guide finger (`shiftFromFinger`) and expressive hairpin.
     - `agility`: Kreutzer #15/Mazas-style melodic trill + turn resolving into a harmonic peak.
4. **Slightly Higher Creative Temperature + Musical Critic Self-Check:**
   - Raise composition temperature from `0.45` to `0.55–0.65` (the biomechanical validator firewall + corrective retry already guarantees 100% playability!), and add a 1-line instruction: *"Before finalizing JSON, verify that bar 1–2 establish a memorable motif, bars 5–8 modulate or sequence, and no two consecutive beats repeat the exact same 4-note cell."*

---

### Part C: Automated Musical Quality Gate (Gate M1 — "Anti-Boxiness" Vitest Assertions)

Just as Caprice Studio enforces **Gate M0 (Playability & Anti-Ševčík)** in `validator.ts`, we recommend adding a lightweight **Musical Quality Audit suite** (`src/engine/__tests__/musicalQuality.test.ts`) that asserts across every skill & level:

1. **No Verbatim Beat/Bar Stuttering:** No two consecutive beats in a 16th-note bar have identical 4-note pitch sequences (outside explicit pedal/trill archetypes); no two bars with different `harmony` labels have identical pitch sequences.
2. **No Clamped Peak Stutters:** Single-line arpeggios never emit ≥ 3 consecutive identical MIDI pitches (`f/5 f/5 f/5`).
3. **Pitch-Class & Range Floors:** 16-bar L4+ studies span ≥ 16 semitones (≥ 18 st for bariolage/arpeggios) and use ≥ 7 unique pitch classes (≥ 8 for L5+ chromatic/modulatory blueprints).
4. **Harmonic Fidelity on Strong Beats:** On secondary-dominant bars (`V/V`, `V/ii`, `V6/5/iv`, `vii°7/V`), the characteristic altered tone (leading tone / chromatic 3rd) MUST appear within beats 1–2.
5. **Double-Stop Voice-Leading Balance:** Non-octave double-stop studies achieve **≥ 20% contrary motion** and **≥ 15% oblique motion** (preventing pure parallel-dyad lockstep).
6. **Rhythmic Variety:** 12- and 16-bar `shifting`, `double_stops`, and `agility` studies use ≥ 4 distinct bar rhythm signatures (preventing 15 identical-rhythm bars).
