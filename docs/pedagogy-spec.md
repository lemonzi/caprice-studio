# Violin Pedagogy, Biomechanics & Adaptive Conditioning Specification

**Target System:** Generative Violin Etudes Web App (VexFlow engraving + instant local composer + optional LLM composer + adaptive returning-player engine + between-etude voice steering)  
**Target User:** Returning violinist rebuilding physical conditioning on a 13" iPad music stand (with desktop/other viewport support) through **melodic, fun, bite-sized 1-screenful workouts** modeled strictly on **Rodolphe Kreutzer (*42 Études*)** and **Enrico Polo (*30 Studies in Double Stops*, Op. 30)** — **never** dry mechanical Ševčík permutation drills and **never** long concert caprices like Rode.  
**Audio Policy:** Zero audio output (no synth playback, no metronome, no drone — the player knows how to play). Mic input is used strictly between etudes for hands-free **Voice Steering** (e.g., *"left hand is cramping!"*).  
**Implementation Goal:** Every pedagogical, biomechanical, and adaptive rule is formalized with MIDI integers, neck coordinates, millimeter fingerboard geometry, finger tuples, and TypeScript-ready contracts so both the procedural composer and LLM validator enforce identical invariants.

---

## 1. Skill Taxonomy, Musicality Rules & Kreutzer / Polo Archetypes

### 1.1 The "Melodic Workout" Principle (Kreutzer & Polo Spirit — Zero Ševčík)

Physical conditioning happens *through* charming, harmonically rewarding miniature pieces — never dry mechanical finger-permutation exercises:

1. **Coherent Micro-Form (1 Screenful, Zero Scroll):**
   - **Length:** `8`, `12`, or `16` complete measures depending on viewport density (13" iPad Landscape: `8–12` bars across 2–3 systems; 13" iPad Portrait: `12–16` bars across 3–4 systems). Never cut off mid-phrase.
   - **Phrase Structure:**
     - `8` bars: `A (2m, Tonic) – A' (2m, Sequence/Dominant) – B (2m, Melodic Peak) – Cadence (2m, V7 → I)`
     - `12` bars: `A (4m, Theme) – A' (4m, Sequential Modulation/V or relative) – B (2m, Climax/Technique Focus) – Cadence (2m, ii6/IV – V7 – I)`
     - `16` bars: `A (4m) – A' (4m, Half Cadence) – B (4m, Circle-of-5ths / Chromatic Sequence) – A'' + Cadence (4m, Tonic Resolution)`
2. **Real Harmonic Progressions & Tonal Storytelling:**
   - Every measure is grounded in an explicit chord progression (`I – vi – ii – V7 – I`, `I – IV – V6/5 – I`, Baroque/Classical circle-of-fifths `vi – ii – V – I`, minor-key `i – iv – V7 – i`, or Polo-style lyrical secondary dominants `I – V/ii – ii – V7 – I`).
   - **Anti-Ševčík Rule:** Forbid repeating an identical mechanical 1-bar finger pattern verbatim > 2 consecutive times without harmonic transposition, melodic contour variation, or cadential phrasing.
   - **Singable Contour & Resolution:** Every etude MUST have an expressive dynamic arc (`p → mf → f → dim.` or `mf → cresc. → f`), an evocative character marking (e.g., *Allegro grazioso*, *Cantabile espressivo*, *Allegretto brillante*), and a resolute final tonic arrival (quarter/half note or tonic double stop on beat 1 of the final bar).
3. **Clean Violin Engraving Priority:**
   - Show fingerings (`0–4`) on position shifts, double stops, crossed-finger pivots, extensions, and phrase starts — omit redundant fingerings on obvious stepwise runs in an established position so the 13" iPad score stays readable from 3 feet away.
   - Always engrave: key signature, time signature, character/tempo header, bowings (`∏` / `V`), slurs, articulations, position markers (`I`, `III`, `V`), shift dashes/guide cues, and a 1-line technique focus cue.

---

### 1.2 Top-Level Skill Domains (`SkillId`)

Six core conditioning domains balance Kreutzer left/right-hand stamina with Enrico Polo's melodic double-stop progression:

```ts
export type SkillId =
  | 'shifting'
  | 'arpeggios'
  | 'double_stops'
  | 'crossed_double_stops'
  | 'bowing'
  | 'agility';
```

| `SkillId` | Display Name | Primary Repertoire Lineage | Default Mix Weight | LH Strain (1–5) | RH Strain (1–5) |
|---|---|---|---:|---:|---:|
| `shifting` | Shifting & Positions | Kreutzer #8, #11, #12, #27 | 0.20 | 3 | 2 |
| `arpeggios` | Arpeggios & Broken Chords | Kreutzer #12, #13, #29 | 0.16 | 2 | 3 |
| `double_stops` | Polo & Kreutzer Double Stops | Polo #1–20; Kreutzer #25, #33–36 | 0.18 | 4–5 | 3 |
| `crossed_double_stops` | Crossed-Finger & 2-Voice DS | Polo #12–30; Kreutzer #32, #35, #38–42 | 0.16 | 5 | 3 |
| `bowing` | Kreutzer Bowing Circuit | Kreutzer #2, #4–7, #13 | 0.18 | 1–2 | 4 |
| `agility` | Agility, Trills & Chromaticism | Kreutzer #9, #15–22, #26 | 0.12 | 4 | 2 |

---

### 1.3 Detailed Archetype Catalog (Kreutzer + Enrico Polo)

#### A. Shifting (`shifting`) — *Kreutzer Vocal & Structural Position Conditioning*
Covers 1st–7th positions (core conditioning) and 8th–9th positions (L9–10).

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Finger / Motion Signature | Musical Idiom |
|---|---|---:|---|---|
| `shift_same_finger` | **Same-finger cantabile shift** (single-string lyrical glide) | 2 | `f -> f` (`1->1`, `2->2`, `3->3`) on same string | Kreutzer #11 expressive legato melody |
| `shift_old_finger` | **Classical / Old-finger shift** (departing guide finger slides to target pos, new finger drops cleanly) | 2 | Ascending `f_out < f_in` (`1->3`, `1->2`, `2->4`); descending `f_out > f_in` (`3->1`, `4->2`) | Kreutzer #8, #11 melodic sequences |
| `shift_new_finger` | **Expressive / New-finger (B) shift** (incoming finger glides into target pitch) | 4 | Ascending `f_out > f_in` (`2->1`, `3->1`); descending `f_out < f_in` (`1->3`, `1->2`) | Kreutzer #11/#27 lyrical leaps |
| `shift_half_whole` | **Adjacent-position step shift** (1st↔2nd, 2nd↔3rd, 3rd↔4th) | 3 | `|ΔhandAnchor| ∈ {1, 2, 3}` semitones | Kreutzer #10 sequential harmonic climbs |
| `shift_leap` | **Expressive interval leaps** (P4, P5, M6, P8 leaps on 1 string with harmonic resolution) | 5 | `|ΔhandAnchor| ∈ [5, 12]` with resonance landing | Kreutzer #27 melodic leaps |
| `shift_string_cross` | **String-crossing shift** (position change coordinated across adjacent strings or open-string bridge) | 3 | `s_next = s_prev ± 1` AND `pos_next !== pos_prev` | Kreutzer #12 flowing arpeggiated line |

#### B. Arpeggios & Broken Chords (`arpeggios`) — *Kreutzer Flowing Harmony & Frames*

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Chord Formula (mod 12) | Musical Idiom |
|---|---|---:|---|---|
| `arp_triad_2str` | **2-string melodic broken triads** (1st–3rd pos) | 1 | Major `[0,4,7]`, Minor `[0,3,7]` across `I–IV–V–I` | Warm-up musical prelude |
| `arp_triad_3_4str` | **3- & 4-string undulating waves** (across G–D–A–E) | 3 | Triads + 6th inversions, wave cells `[0,1,2,3,2,1]` | Kreutzer #13, #29 |
| `arp_dom7_dim7` | **Dominant 7th & Diminished 7th harmonic chains** | 4 | Dom7 `[0,4,7,10]`, Dim7 `[0,3,6,9]`, Half-dim7 `[0,3,6,10]` | Kreutzer #12 dramatic sequences |
| `arp_harmonic_cycle` | **Melodic shifting arpeggio cycle** (2–3 octaves through tonic/subdominant/dim7/dom7) | 5 | Musical progression cycling `m → M → m6 → dim7 → dom7 → I` | Kreutzer #12 / concert-etude framing |
| `arp_kreutzer_12` | **Kreutzer #12 energetic string-crossing arpeggios** | 6 | Brisk 16th-note 4-note broken chords ascending 1st→5th→7th pos | Kreutzer #12 |

#### C. Double Stops (`double_stops`) — *Enrico Polo Book 1–2 & Kreutzer Harmonic Conditioning*

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Target Intervals (semitones) | Musical Idiom |
|---|---|---:|---|---|
| `polo_drone_melody` | **Polo open-string drone + singing melody** (Book 1 #1–4 intonation reset) | 1 | Open `0` + `{3, 4, 5, 7, 8, 9, 12}` | Enrico Polo #1–4; gentle warm-up |
| `polo_cantabile_thirds` | **Polo singing parallel & broken 3rds** (melodious legato 3rds in 1st–3rd/5th pos) | 4 | `{3, 4}` via `(2,0), (3,1), (4,2)` | Enrico Polo #5, #8, #16; Kreutzer #34 |
| `polo_cantabile_sixths` | **Polo lyrical 6ths** (expressive Italian song-form 6ths, gentle position shifts) | 4 | `{8, 9}` via `(0,1), (1,2), (2,3), (3,4)` | Enrico Polo #7, #11, #19; Kreutzer #33 |
| `ds_octaves_1_4` | **Melodic `1–4` octaves** (gliding frame in lyrical or brisk Kreutzer lines) | 5 | `12` via `(1,4)` (plus `(0,3)` anchors) | Kreutzer #25; Polo #24 |
| `ds_unisons` | **Resonant open & stopped unisons** (pitch-matching focal points inside melody) | 5 (open) / 8 (stopped) | `0` via `(4,0)` or `(4,1)` (pos ≥ 3 first) | Polo / Kreutzer intonation focus |
| `ds_tenths` | **Expressive minor & major 10ths** (`1–4` frame, introduced in pos 3–5 first) | 8 | `{15, 16}` via `(1,4)` | Polo #28–30; advanced conditioning |
| `ds_fingered_octaves` | **Fingered octaves** (`1–3` / `2–4` alternating frame in melodic phrases) | 9 | `12` via `(1,3) <-> (2,4)` | Upper-tier conditioning |

#### D. Double Stops with Crossed Fingers & Contrapuntal 2-Voice (`crossed_double_stops`) — *Polo Book 2 & Kreutzer #32–42*

Four explicit crossed-finger mechanics designed around musical voice leading:

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Exact Fingering / Crossing Mechanic | Repertoire Model |
|---|---|---:|---|---|
| `cds_thirds_interlock` | **Interlocked 3rds crossing** (scissor preparation of `1–3` underneath/over `2–4` + smooth shifts) | 5 | `(2,0) -> (3,1) -> (4,2) -> [shift] (3,1)` ascending; descending `(4,2) -> (3,1)` keeping `1–3` prepared underneath `2–4` | Polo #14, #21; Kreutzer #34, #36 |
| `cds_sixths_swap` | **Polo shared-finger string-swap 6ths & 4ths** (shared finger pivots cleanly across adjacent strings) | 5 | Ascending 6ths: `(1,2) -> (2,3) -> (3,4)` (finger 2 then 3 crosses upper→lower); Descending: `(3,4) -> (2,3) -> (1,2)` (finger 3 then 2 crosses lower→upper). Parallel 4ths: `(2,1) -> (3,2) -> (4,3)` | Polo #15, #22; Kreutzer #33, #35 |
| `cds_anchor_crossing` | **Polo/Kreutzer anchor-finger contrapuntal crossing** (sustained singing voice held while moving voice crosses past `x_anchor`) | 4 | Lower anchor `f=2` held at `x=4`: upper voice moves `x=2 (f=1)` [P4] → `x=5 (f=3)` [m6] → `x=7 (f=4)` [m7], flipping `sgn(f_high - f_low)` cleanly. Reverse (upper anchor held, lower voice moves `(1,2) -> (3,2) -> (4,2)`). | Polo #9, #13, #18; Kreutzer #32, #38, #42 |
| `cds_polo_two_voice` | **Polo/Kreutzer polyphonic 2-voice miniature** (cantabile oblique & contrary motion, suspensions `7–6`, `4–3`, `2–3`, chromatic voice crossings) | 7 | Mixed intervals `{2,3,4,5,6,7,8,9,10,11}` with tied suspensions, silent finger preparation, and expressive Italian Baroque/Romantic cadence | Polo #23–30; Kreutzer #41, #42 |

#### E. Bowing & Right-Hand Conditioning (`bowing`) — *Kreutzer Bowing Circuit*

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Stroke / Articulation Signature | Repertoire Model |
|---|---|---:|---|---|
| `bow_detache_martele` | **Broad détaché & crisp martelé** (whole-bow, upper-half, lower-half melodic energy) | 1 | Separate bows; martelé marked with `>` / wedge + crisp release | Kreutzer #2, #6, #7 |
| `bow_kreutzer2_perms` | **Kreutzer #2 melodic bowing permutations** over lively 16th-note perpetuum mobile | 2 | 12 canonical slur & accent templates over real harmonic progressions (see table below) | Kreutzer #2 |
| `bow_string_cross_slurs` | **Flowing string-crossing slurs** (`2+2`, `3+1`, `1+3`, 4-note undulating waves) | 2 | Adjacent-string oscillation inside smooth legato slurs (right-elbow plane fluidity) | Kreutzer #2, #13 |
| `bow_hooked_staccato` | **Hooked dotted & slurred staccato** (buoyant rhythmic vitality) | 4 | Slur + staccato dots (`[3+1]` hooked dotted, `4–8` notes on one bow) | Kreutzer #4, #5 |
| `bow_spiccato` | **Playful spiccato & sautillé** (balance-point bounce across 1–3 strings) | 5 | Staccato dots at `♩=104–144` (spiccato) or `♩=132–164` (sautillé) | Kreutzer #2 (bounced), #8 |
| `bow_bariolage` | **Bariolage waves** (shimmering oscillation of stopped note vs open string or 3-string arpeggio) | 4 | Repeated pitch alternating stopped vs open (`E5(A,4) – E5(E,0)`) or 3-string flowing slur | Kreutzer #13 |

**Canonical Kreutzer #2 Bowing Permutation Catalog (`BowingPatternId`):**

| ID | 4-Note / 8-Note Grouping (16ths) | Bow Directions (per beat) | Min Lvl | Conditioning Focus |
|---|---|---|---:|---|
| `k2_detache` | `1 + 1 + 1 + 1` | `∏ V ∏ V` | 1 | Even, resonant détaché tone |
| `k2_slur_2_2` | `(2) + (2)` | `∏(2) V(2)` | 1 | Balanced bow division & legato |
| `k2_slur_4` | `(4)` | `∏(4) \| V(4)` | 2 | Smooth bow distribution |
| `k2_slur_3_1` | `(3) + 1` | `∏(3) V(1) \| V(3) ∏(1)` | 3 | Asymmetric bow-speed recovery |
| `k2_slur_1_3` | `1 + (3)` | `∏(1) V(3) \| V(1) ∏(3)` | 3 | Agile upbeat bow recovery |
| `k2_slur_1_2_1` | `1 + (2) + 1` (syncopated) | `∏(1) V(2) ∏(1) \| V(1) ∏(2) V(1)` | 4 | Off-beat bow-change poise |
| `k2_slur_2_det_2` | `(2) + 1 + 1` (martelé/spiccato) | `∏(2) V(1) ∏(1) \| V(2) ∏(1) V(1)` | 4 | Mixed legato + crisp detached stroke |
| `k2_hooked_3_1` | Dotted `(1. + 0.5)` hooked | `∏(1.) ∏(0.5) V(1.) V(0.5)` | 4 | Crisp hooked bow control |
| `k2_slur_8` | `(8)` | `∏(8) \| V(8)` | 5 | Long-line bow conservation |
| `k2_slurred_stacc_4` | `(4 stacc)` | `∏(· · · ·) V(· · · ·)` | 6 | Articulated slurred staccato |
| `k2_uneven_accents` | `1+1+1+1` rotating accent | `> . . .` / `. > . .` / `. . > .` / `. . . >` | 5 | Index pronation & rhythmic vitality |
| `k2_cross_accent_slur` | `(2) + (2)` shifted across beats | `1 + (2) + (2) + (2) + 1` | 6 | Syncopated cross-beat fluidity |

#### F. Left-Hand Agility, Trills & Chromaticism (`agility`) — *Kreutzer Finger Velocity & Expressive Ornamentation*

| `ArchetypeId` | Pedagogical Mechanic | Min Lvl | Technical Signature | Repertoire Model |
|---|---|---:|---|---|
| `agil_melodic_frames` | **Melodic tetrachord velocity** (musical scalar/broken lines shifting cleanly across half-step finger frames) | 1 | Clean finger-frame changes (`H-W-W`, `W-H-W`, `W-W-H`) inside lively Kreutzer melodies | Kreutzer #3, #9 |
| `agil_trill_etude` | **Kreutzer melodic trill etude** (measured 2/3/4-note trill cells with graceful turns, 3rd–4th finger conditioning) | 3 | Expressive ornamented melody with crisp measured trills & cadential turns | Kreutzer #15–22 |
| `agil_chromatic` | **Melodic chromatic runs** (gliding `1-1-2-2-3-3` & fingered `0-1-2-3-4` chromatic voice leading) | 4 | Flowing chromatic neighbor & passing lines resolving into diatonic harmonies | Kreutzer #26 |
| `agil_extensions` | **Melodic forward (high-4) & backward (low-1) extensions** | 5 | Musical P5 (`7` st) or aug2 reach without full hand shift | Kreutzer #9, #24 |
| `agil_ds_trills` | **Polo/Kreutzer double-stop trills** (melodic trill in one voice over sustained adjacent harmony) | 8 | Anchor voice held while adjacent finger trills (`1–2`, `2–3`, or `3–4`) | Kreutzer #40; Polo #27 |

---

## 2. Violin Biomechanical & Playability Constraints

Every rule below is a **hard invariant** (unless labeled `warning`) enforced identically by both the instant local composer and the post-LLM validator (`validateEtude()`).

### 2.1 Open Strings & Physical Fingerboard Geometry

```ts
export type StringIndex = 0 | 1 | 2 | 3; // 0=G(IV), 1=D(III), 2=A(II), 3=E(I)
export type Finger = 0 | 1 | 2 | 3 | 4;  // 0 = open string

export const OPEN_MIDI: Record<StringIndex, number> = {
  0: 55, // G3 (String IV)
  1: 62, // D4 (String III)
  2: 69, // A4 (String II)
  3: 76, // E5 (String I)
};

export const STRING_GAP_SEMITONES = 7; // Perfect 5th between adjacent open strings
export const VIBRATING_STRING_LENGTH_MM = 328; // Standard 4/4 violin scale length
```

**Neck Coordinate `x` (semitones above open string):**
```ts
const x = midi - OPEN_MIDI[s]; // MUST satisfy x >= 0
```
- **Open-string bijection (Hard):** `(x === 0) === (finger === 0)` (`ERR_OPEN_FINGER_MISMATCH`).
- **Physical distance from nut to stopped pitch `x` (mm):**
```ts
export function neckPosMm(x: number): number {
  return VIBRATING_STRING_LENGTH_MM * (1 - Math.pow(2, -x / 12));
}

export function spanMm(xA: number, xB: number): number {
  return Math.abs(neckPosMm(xB) - neckPosMm(xA));
}
```
> **Why millimeters unify low & high positions:** Equal semitone spans shrink exponentially toward the bridge. A 7-semitone stopped unison `(4,1)` spans `97.2 mm` in 1st position (`x=2..9`, extreme stretch, L9–10) but only `72.8 mm` in 4th position (`x=7..14`, identical to a comfortable 1st-position octave). Validating both semitones and millimeters prevents false rejections in upper positions and physically impossible stretches in 1st position.

---

### 2.2 Position-to-MIDI Mapping & Practical Playable Ranges

A violin position defines the valid semitone offset range `[minF1, maxF1]` of the **1st finger** above the open string:

| Position (`pos`) | Canonical `f1Offset` | Valid `f1Offset` Range | Normal `f4Offset` (`f1 + 5`) | Resonance Anchor | G3 (`55`) 1st–4th | D4 (`62`) 1st–4th | A4 (`69`) 1st–4th | E5 (`76`) 1st–4th |
|---:|---:|:---:|---:|---|---|---|---|---|
| `0.5` (Half) | 1 | `[1, 1]` | 6 | Nut | 56–61 | 63–68 | 70–75 | 77–82 |
| `1` | 2 | `[1, 2]` | 7 | Open string below | 56–62 | 63–69 | 70–76 | 77–83 |
| `2` | 3 | `[3, 4]` | 8–9 | — | 58–64 | 65–71 | 72–78 | 79–85 |
| `3` | 5 | `[5, 6]` | 10–11 | **P4** (checks adjacent open) | 60–66 | 67–73 | 74–80 | 81–87 |
| `4` | 7 | `[7, 8]` | 12–13 | **P5** (unison w/ upper open) | 62–68 | 69–75 | 76–82 | 83–89 |
| `5` | 9 | `[8, 9]` | 13–14 | — | 63–69 | 70–76 | 77–83 | 84–90 |
| `6` | 10 | `[10, 11]` | 15–16 | — | 65–71 | 72–78 | 79–85 | 86–92 |
| `7` | 12 | `[12, 13]` | 17–18 | **P8** (octave harmonic) | 67–73 | 74–80 | 81–87 | 88–94 |
| `8` | 14 | `[14, 15]` | 19–20 | — | 69–75 | 76–82 | 83–89 | 90–96 |
| `9` | 16 | `[15, 16]` | 20–21 | — | — | 77–83 | 84–90 | 91–97 |
| `10` | 17 | `[17, 18]` | 22–23 | — | — | — | 86–92 | 93–99 |

**Per-Level Playable Range & Per-String Position Ceilings:**

| Level | Allowed Positions | Global MIDI Range | Note Range | Max Pos on G / D / A / E |
|---:|---|---:|---|---|
| **1** | `1` | `55..83` | G3–B5 | `1 / 1 / 1 / 1` |
| **2** | `1, 3` | `55..86` | G3–D6 | `3 / 3 / 3 / 3` |
| **3** | `0.5, 1, 2, 3` | `55..88` | G3–E6 | `3 / 3 / 3 / 3` (+ext) |
| **4** | `0.5, 1–4` | `55..89` | G3–F6 | `4 / 4 / 4 / 4` |
| **5** | `0.5, 1–5` | `55..91` | G3–G6 | `5 / 5 / 5 / 5` |
| **6** | `0.5, 1–6` | `55..92` | G3–G#6 | `5 / 5 / 6 / 6` |
| **7** | `0.5, 1–7` | `55..94` | G3–Bb6 | `6 / 6 / 7 / 7` |
| **8** | `0.5, 1–8` | `55..96` | G3–C7 | `7 / 7 / 8 / 8` |
| **9** | `0.5, 1–9` | `55..98` | G3–D7 | `7 / 8 / 9 / 9` |
| **10** | `0.5, 1–10` | `55..100` | G3–E7 | `7 / 8 / 9 / 10` |

*String Ceiling Rule:* Never place stopped notes above `pos 7` (`x > 18`) on G or above `pos 8` (`x > 20`) on D.

---

### 2.3 Hand-Frame & Finger-Span Limits

| Finger Pair | Normal Semitones | Extended Semitones | Max Span (mm) L1–3 | Max Span (mm) L4–6 | Max Span (mm) L7–8 | Max Span (mm) L9–10 |
|---|---:|---:|---:|---:|---:|---:|
| `1 – 2` | `1..2` | `3` (aug2) | `38 mm` | `46 mm` | `52 mm` | `56 mm` |
| `2 – 3` | `1..2` | `3` | `34 mm` | `40 mm` | `46 mm` | `50 mm` |
| `3 – 4` | `1..2` | `3` (pos ≥ 3) | `30 mm` | `36 mm` | `42 mm` | `46 mm` |
| `1 – 3` | `2..4` | `5` (fingered 8ve) | `56 mm` | `64 mm` | `72 mm` | `80 mm` |
| `2 – 4` | `2..4` | `5` (fingered 8ve) | `52 mm` | `60 mm` | `68 mm` | `76 mm` |
| `1 – 4` | `4..5` (P4) | `6–7` (aug4/P5), `8–9` (10ths) | `78 mm` | `92 mm` | `104 mm` | `120 mm` |

**High-Position Crowding Rule (`x >= 14`):** At `x >= 15`, a half step is `< 7.8 mm` (narrower than an adult fingertip). Never require two adjacent fingers to remain simultaneously depressed at `|x_a - x_b| === 1` when `min(x_a, x_b) >= 16`.

---

### 2.4 Valid Double-Stop Rules (Hard Invariants)

Represent any simultaneous double stop as `ds = { low: NoteVoice, high: NoteVoice }` where `low.string < high.string`.

#### Hard Structural Rules
1. **Adjacent Strings Only:** `high.string - low.string === 1`. Simultaneous `G+A`, `D+E`, or `G+E` dyads are **ILLEGAL** (`ERR_NON_ADJACENT_DS`).
2. **Distinct Strings:** `low.string !== high.string` (`ERR_SAME_STRING_DS`).
3. **Non-Inverted Pitch Order:** `high.midi >= low.midi` (`ERR_INVERTED_DS`). Let `interval = high.midi - low.midi`.
4. **Allowed Interval Bounds by Level:**
   - L1–2: Open-string drone only (`low.finger === 0 || high.finger === 0`), `interval ∈ {3, 4, 5, 7, 8, 9, 12}`.
   - L3–4: `interval ∈ {3, 4, 5, 6, 7, 8, 9, 12}` (open-string unisons `0` allowed at L4+ via `(4,0)`).
   - L5–6: `interval ∈ {2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}` (all Polo/Kreutzer 3rds, 6ths, 4ths, 5ths, 7ths, `1–4` octaves, open unisons).
   - L7–8: `interval ∈ {0, 2..15}` (adds stopped unisons in pos ≥ 3 and minor 10ths `15` in pos ≥ 3).
   - L9–10: `interval ∈ {0..16}` (adds minor 2nds `1`, 1st-pos stopped unisons `0`, major 10ths `16`, fingered octaves).
5. **Open-String Sounding-Point Guardrail:** If one voice is open (`x === 0`), the stopped voice on the adjacent string MUST satisfy `x_stopped <= 7` (L1–5) or `x_stopped <= 12` (L6–10) to avoid bow contact-point mismatch.

#### Exact `(df, dx)` Finger-Assignment Validity Matrix (Both Voices Stopped)

Let `x_low = low.midi - OPEN_MIDI[low.string]`, `x_high = high.midi - OPEN_MIDI[high.string]`, `dx = x_high - x_low = interval - 7`, and `df = high.finger - low.finger`:

| `df` (`f_high - f_low`) | Valid Finger Tuples `(f_low, f_high)` | Allowed `dx` (`interval - 7`) | Resulting Intervals | Biomechanical Notes & Min Level |
|---:|---|---:|---|---|
| `0` | `(1,1), (2,2), (3,3), (4,4)` | **`0` ONLY** | P5 (`7`) | **Intentional P5 barre.** Duplicate finger for ANY `dx !== 0` is **ILLEGAL** (`ERR_DUPLICATE_FINGER`). L3+ (`1,2,3`), L5+ (`4,4`). |
| `+1` | `(1,2), (2,3), (3,4)` | `1..2` (std), `3` (ext), `0` (split P5) | m6 (`8`), M6 (`9`), ext m7 (`10`), split P5 (`7`) | Standard Polo 6ths. `dx=3` requires `spanMm <= adjMax` (L6+). Split P5 `dx=0` is L8+. |
| `+2` | `(1,3), (2,4)` | `2..4` (std), `5` (fingered 8ve) | M6 (`9`), m7 (`10`), M7 (`11`), P8 (`12`) | `dx=2` tight (L6+ or pos ≥ 3). `dx=5` is fingered octave (L9+). |
| `+3` | `(1,4)` | `3..5` (std), `6..9` (ext/10ths) | m7 (`10`), M7 (`11`), P8 (`12`), 9ths (`13–14`), 10ths (`15–16`) | `dx=5` = standard octave (L5+). `dx=8` = m10 (L8+). `dx=9` = M10 (L9–10). |
| `-1` | `(2,1), (3,2), (4,3)` | `-2..-1` (std), `-3` (ext), `0` (split P5) | P4 (`5`), tritone (`6`), ext M3 (`4`), split P5 (`7`) | Standard 4ths/tritones. Stretched M3 `dx=-3` is L6+ (or pos ≥ 4). Split P5 `dx=0` is L8+. |
| `-2` | `(3,1), (4,2)` | `-4..-3` (std), `-2` (tight P4), `-5` (M2) | m3 (`3`), M3 (`4`), P4 (`5`), M2 (`2`) | Standard Polo/Kreutzer 3rds. `dx=-2` allowed L6+ (pos ≥ 3). `dx=-5` (M2) is L8+. |
| `-3` | `(4,1)` | `-6..-3` (std), `-7` (stopped unison) | M3 (`4`), m3 (`3`), M2 (`2`), m2 (`1`), Unison (`0`) | 2nds & wide 3rds. Stopped unison `dx=-7` requires `spanMm <= max_1_4` (L8+ in pos ≥ 3, L9–10 in pos 1–2). |

**Universal Sign-Consistency Law (Hard):**
Whenever both voices are stopped:
- `dx > 0` **REQUIRES** `df > 0`.
- `dx < 0` **REQUIRES** `df < 0`.
- `dx === 0` allows `df === 0` (barre) or `|df| === 1` (L8+ split P5).
- Any violation (e.g., finger 1 at `x=5` on A while finger 3 is at `x=2` on D) is anatomically impossible and **MUST BE REJECTED** (`ERR_IMPOSSIBLE_FINGER_ORDER`).
- Every stopped double stop MUST also pass `spanMm(x_low, x_high) <= MAX_PAIR_SPAN_MM[level][pairKey]`.

---

### 2.5 Crossed-Finger Double-Stop Transition Rules

Every consecutive double-stop transition `prev -> next` is validated by `validateDoubleStopTransition(prev, next, level, beatDurSec)`:

1. **Interlock Crossing (`interlock_3rds`):**
   - Pattern: `(3,1) <-> (4,2)` or `(2,0) <-> (3,1)` on the same string pair.
   - Without a shift, all active fingers must fit within one valid `1–4` hand frame. With a shift (e.g., ascending 3rds `(4,2) -> (3,1)`), `|ΔhandAnchor|` must satisfy the shift velocity law (§2.6).
2. **Shared-Finger String Swap (`shared_finger_swap` — Polo 6ths & 4ths):**
   - Triggered when `prev.high.finger === next.low.finger > 0` (e.g. `(1,2) -> (2,3) -> (3,4)`) OR `prev.low.finger === next.high.finger > 0` (e.g. `(3,4) -> (2,3) -> (1,2)`).
   - **Hard Locality Rule:** The crossing finger `f_swap` may move at most `2` semitones longitudinally during the cross-over: `|x_next(f_swap) - x_prev(f_swap)| <= 2` (prefer `<= 1` at L5–7).
   - **Minimum Prep Duration:** `prev.durationSec >= minSwapSec(level)`: L5 `>= 0.30 s`, L6–7 `>= 0.20 s`, L8–10 `>= 0.13 s`.
   - **No Simultaneous Double-Swap (`ERR_DOUBLE_SWAP`):** Exact exchange `(a,b) -> (b,a)` (e.g. `(1,2) -> (2,1)`) is **FORBIDDEN** below L8, and at L8+ requires `durationSec >= 0.35 s` + detached bow.
3. **Anchor-Finger Contrapuntal Crossing (`anchor_crossing` — Polo #9/#13/#18, Kreutzer #32/#38/#42):**
   - One voice remains fixed `(s_a, m_a, f_a)` (`f_a ∈ {1..4}`) across `2–4` events while the adjacent moving voice crosses above and below `x_a`, flipping `sgn(dx)` and `sgn(df)` cleanly.
   - **Hard Rule:** Moving voice MUST NOT assign `f_m === f_a` unless `x_m === x_a` (barre), and every event must independently satisfy §2.4.

---

### 2.6 Shift Feasibility Rules

Let `shiftSt = Math.abs(anchor_next - anchor_prev)` and `durSec` be the duration (seconds) of the note immediately preceding the shift:

1. **Maximum Shift Distance (`MAX_SHIFT_ST`):**
   - L1: `0` | L2: `3` (`5` allowed across open string) | L3: `5` | L4–5: `7` | L6–7: `10` | L8: `12` | L9–10: `15`.
2. **Shift Speed-Distance Law:**
   `shiftVelocity = shiftSt / Math.max(durSec, 0.08)` (semitones/sec; grant `1.5×` ceiling if preceding note is open string `0`):
   - L2–3: `<= 12 st/s` | L4–5: `<= 22 st/s` | L6–7: `<= 35 st/s` | L8–10: `<= 55 st/s`.
3. **Resonance Anchor & Density Rules:**
   - L2–4: `>= 70%` of shifts land on resonance anchors (`x ∈ {5, 7, 12}` or `anchor_next ∈ {5, 7, 12}`) or use `same_finger` / `old_finger` glides; forbid simultaneous large leap (`>= 4 st`) + string crossing + slur.
   - Max shifts per bar: L2–3 `<= 1`, L4–5 `<= 2`, L6–7 `<= 3`, L8–10 `<= 4`.

---

### 2.7 Bowing & String-Crossing Invariants

1. **No Non-Adjacent Slurs (`ERR_NON_ADJACENT_SLUR` — HARD):**
   Inside any continuous slur, consecutive events MUST satisfy `Math.abs(s_next - s_prev) <= 1` (double stops: `Math.abs(ds_next.low.string - ds_prev.low.string) <= 1`). The bow cannot silently hop over a middle string on a curved bridge.
2. **Detached String-Skip Guardrail:**
   Skipping 1 string (`|Δs| === 2`) on separate bows requires L4+ and `durSec >= 0.18 s` (L7+: `>= 0.12 s`). Skipping 2 strings (`G <-> E`, `|Δs| === 3`) requires L6+ and `durSec >= 0.25 s`.
3. **Slur Duration Budget:** Single slur total time `<= 2.5 s` (L1–3), `<= 3.5 s` (L4–6), `<= 5.0 s` (L7–10).
4. **Spiccato Tempo Window:** Only mark `spiccato` in `88–152 BPM` (quarter pulse for 16ths; relabel `sautillé` above `144 BPM` at L7+).

---

### 2.8 Shared TypeScript Validation Contract

```ts
export type Severity = 'error' | 'warning';

export type ViolationCode =
  | 'ERR_OUT_OF_RANGE'
  | 'ERR_OPEN_FINGER_MISMATCH'
  | 'ERR_NON_ADJACENT_DS'
  | 'ERR_SAME_STRING_DS'
  | 'ERR_INVERTED_DS'
  | 'ERR_DS_INTERVAL_LEVEL'
  | 'ERR_DUPLICATE_FINGER'
  | 'ERR_IMPOSSIBLE_FINGER_ORDER'
  | 'ERR_SPAN_EXCEEDED'
  | 'ERR_DOUBLE_SWAP'
  | 'ERR_SWAP_TOO_FAR'
  | 'ERR_SWAP_TOO_FAST'
  | 'ERR_SHIFT_TOO_FAR'
  | 'ERR_SHIFT_TOO_FAST'
  | 'ERR_NON_ADJACENT_SLUR'
  | 'ERR_SLUR_BUDGET'
  | 'WARN_HIGH_POS_CROWDING'
  | 'WARN_OPEN_CONTACT_MISMATCH'
  | 'WARN_SHIFT_DENSITY';

export interface NoteVoice {
  string: StringIndex;
  midi: number;
  finger: Finger;
  position: number;         // 0.5, 1..10
  handAnchorOffset: number; // semitones from nut for 1st finger
}

export interface EtudeEvent {
  id: string;
  measure: number;
  beat: number;
  durationBeats: number;    // e.g. 0.25 for 16th in 4/4
  voices: [NoteVoice] | [NoteVoice, NoteVoice];
  slurId?: string;
  bowDirection?: 'down' | 'up';
  articulation?: 'none' | 'staccato' | 'martele' | 'tenuto' | 'accent' | 'trill';
  shiftType?: 'same_finger' | 'old_finger' | 'new_finger' | 'open_bridge' | 'extension';
  crossingType?: 'interlock_3rds' | 'shared_finger_swap' | 'anchor_crossing';
  isAnchorHeld?: 'low' | 'high';
}

export interface ValidationViolation {
  code: ViolationCode;
  severity: Severity;
  eventIndex: number;
  message: string;
}
```

**LLM Repair & Fallback Policy:** Any `severity === 'error'` fails validation → run deterministic re-fingering repair (DP over valid `(string, finger, position)` states) or 1 LLM repair pass with the exact `ValidationViolation[]` list → if still invalid, fall back seamlessly to the local composer so the player NEVER sees an unplayable etude.

---

## 3. Adaptive Level, Physical-State Guardrails & Voice-Steered Workout Engine

### 3.1 Concrete Difficulty Ladder (Levels 1–10 — Kreutzer & Enrico Polo Conditioning)

| Lvl | Conditioning Tier | Positions | Keys (Max Acc.) | Tempo & Rhythms | Shifting | Polo & Kreutzer Double Stops | Kreutzer Bowing & Agility |
|---:|---|---|---:|---|---|---|---|
| **1** | **Warm-Up / Re-entry** | `1` | 0–2 (C, G, D, F, Bb) | Quarters, 8ths (`♩≤108`) | None | Polo Book 1 #1–2 open-string drones | Broad détaché, `2+2` slurs; melodic frames |
| **2** | **Early Kreutzer / Polo #1–4** | `1, 3` | 0–2 | 8ths, gentle 16ths (`♩≤76`) | Same/old-finger 1↔3 (`≤3–5 st` w/ anchor) | Polo open-string 3rds/6ths/5ths | Kreutzer #2 `2+2`, `4`, martelé |
| **3** | **Early Kreutzer (#1–8) / Polo #5–8** | `0.5, 1–3` | 0–3 | 16ths (`♩≤88`), triplets | 1↔2↔3, string-cross shifts (`≤5 st`) | Polo gentle sustained 3rds/6ths, P5 barre (`1–3`) | `3+1`, `1+3` slurs, melodic trill prep |
| **4** | **Core Kreutzer (#9–16) / Polo #9–13** | `0.5, 1–4` | 0–3 | 16ths (`♩≤100`), dotted | New-finger shifts (`≤7 st`) | Polo moving 3rds/6ths, anchor crossings, open unisons | Bariolage, hooked staccato, melodic chromaticism |
| **5** | **Core Kreutzer (#17–28) / Polo #14–18** | `0.5, 1–5` | 0–4 | 16ths (`♩≤112`), 6/8 | Leaps `≤7 st`, shifting arpeggios | Kreutzer `1–4` octaves, Polo interlocked 3rds & slow 6th swaps | Spiccato, `1+2+1`, uneven accents, extensions |
| **6** | **Upper Kreutzer (#29–35) / Polo #19–22** | `0.5, 1–6` | 0–4 | 16ths (`♩≤124`) | Leaps `≤10 st`, Kreutzer #12 arps | Fluent Polo 6th swaps, lyrical shifting 3rds/6ths, brisk octaves | Slurred staccato (4–6 notes), syncopated slurs |
| **7** | **Advanced Kreutzer (#36–40) / Polo #23–26** | `0.5, 1–7` | 0–5 | 16ths (`♩≤134`), sextuplets | Pos 1–7 leaps (`≤10 st`) | Polo 2-voice polyphony, fluent anchor crossings, m10ths (pos 3+) | Sautillé, rapid bariolage, 3-string spiccato |
| **8** | **Kreutzer Finale (#41–42) / Polo #27–29** | `0.5, 1–8` | 0–5 | 16ths (`♩≤144`) | Octave leaps (`≤12 st`), rapid cross-shifts | Stopped unisons (pos 3+), split P5, double-stop trills, m10ths | Up-bow staccato (6–8 notes), complex cross-beat slurs |
| **9** | **Peak Conditioning / Polo #30+** | `0.5, 1–9` | 0–6 | 16ths (`♩≤156`), 32nds | Rapid `≤14 st` leaps, 3-oct arpeggio cycles | Fingered octaves (`1–3/2–4`), M10ths (pos 3+), 1st-pos stopped unisons | High-speed sautillé, athletic Kreutzer permutations |
| **10** | **Virtuoso Workout Ceiling** | `0.5, 1–10` | All 24 keys | 16ths (`♩≤168`), 32nds | Full fingerboard leaps (`≤15 st`) | 1st-pos M10ths, rapid fingered octaves, dense Polo contrapuntal crossings | Virtuoso slurred staccato, extreme string-skipping waves |

---

### 3.2 Per-Skill Mastery State, `PhysicalState` & Voice-Steer Overrides

```ts
export type FeedbackRating = 'too_easy' | 'just_right' | 'stretch' | 'too_hard';
export type FrictionTag = 'intonation' | 'shifting' | 'bowing' | 'hand_tension' | 'reading';

/**
 * Ergonomic state updated automatically from strain budgets, friction tags,
 * OR directly via between-etude Voice Steering (e.g., "left hand is cramping!").
 */
export type PhysicalState =
  | 'fresh'              // Full Kreutzer + Polo conditioning mix available
  | 'warming_up'         // First 1–2 etudes of session: -0.75 lvl, LH strain <= 3
  | 'left_hand_recovery' // Suppresses heavy LH (DS, crossed DS, trills, high shifts); favors bow/arp in pos 1–3
  | 'bow_arm_recovery'   // Suppresses heavy RH (spiccato, martelé, fast bariolage); favors lyrical cantabile shifting/Polo legato
  | 'gentle_cooldown';   // End-of-workout / explicit "take it easy": -1.0 lvl, calm tempo, melodic legato

export interface ActiveSteerOverride {
  physicalState?: PhysicalState;
  remainingEtudes: number;        // Counts down per completed etude (e.g. 2–3); -1 = until cleared
  preferredSkills?: SkillId[];    // Boosted in selector (e.g. ['bowing', 'arpeggios'])
  suppressedSkills?: SkillId[];   // Hard-excluded while active (e.g. ['double_stops', 'crossed_double_stops'])
  preferredArchetypes?: string[]; // e.g. ['cds_sixths_swap']
  maxPositionOverride?: number;   // e.g. 3 during left_hand_recovery
  spanScaleOverride?: number;     // e.g. 0.85 during left_hand_recovery
  tempoScaleOverride?: number;    // e.g. 0.85 during bow_arm_recovery
  keyOverride?: string;           // e.g. 'D minor'
  characterHint?: string;         // e.g. 'lyrical', 'playful', 'waltz'
  sourceTranscript?: string;      // Shown in UI confirmation pill
}

export interface SkillState {
  skillId: SkillId;
  rating: number;                 // Continuous 1.00 .. 10.00
  practiceCount: number;
  lastPracticedAt: number;
  etudesSincePracticed: number;
  recentFeedback: FeedbackRating[]; // Last 5
  frictionEma: Record<FrictionTag, number>; // EMA in [0, 1]
  recentArchetypes: string[];     // Last 3 ArchetypeIds (anti-repetition)
}

export interface SessionState {
  sessionId: string;
  startedAt: number;
  etudesCompleted: number;
  physicalState: PhysicalState;
  activeSteer?: ActiveSteerOverride;
  recentSkills: SkillId[];        // Last 4 skills played
  recentKeys: string[];           // Last 3 keys played
  recentMeters: string[];         // Last 2 meters played
  recentLhStrains: number[];      // Last 3 etudes' LH strain (1..5)
  recentRhStrains: number[];      // Last 3 etudes' RH strain (1..5)
  sessionLevelOffset: Partial<Record<SkillId, number>>;
  focusOverride: SkillId | 'auto';
}
```

#### `PhysicalState` Preset Rules (Voice-Steer & Rehab Guardrail Mapping)

| `PhysicalState` | Trigger Examples (Voice or Automatic) | Allowed Skills | Suppressed Skills / Archetypes | Position & Biomechanical Cap | Duration |
|---|---|---|---|---|---|
| `warming_up` | Automatic on `etudesCompleted === 0`, or *"warm up"* | `bowing`, `arpeggios`, gentle `shifting`, `polo_drone_melody` | All `lhStrain >= 4` | `level - 0.75`, `pos <= min(3, lvlMax)`, `lhStrain <= 3` | 1–2 etudes |
| `left_hand_recovery` | Voice: *"left hand cramping / tired / thumb hurts"* OR tapping `hand_tension` | `bowing` (primary), `arpeggios` (1st–3rd pos), `polo_drone_melody` | `double_stops` (stopped), `crossed_double_stops`, `agility` (trills/ext), high `shifting` | `pos <= 3`, `spanMm × 0.85`, `measures = 8–12`, `sessionLevelOffset[prevSkill] -= 0.5` | 3 etudes (or until cleared) |
| `bow_arm_recovery` | Voice: *"bow arm tired / right shoulder tight / wrist tired"* | Lyrical `shifting` (`shift_same_finger`, `shift_old_finger`), cantabile `polo_cantabile_thirds`/`sixths`, `cds_anchor_crossing` | `bow_spiccato`, `bow_detache_martele`, `bow_hooked_staccato`, `bow_bariolage`, `arp_kreutzer_12` | `tempoScale = 0.82`, smooth legato slurs, `rhStrain <= 2` | 3 etudes (or until cleared) |
| `gentle_cooldown` | Voice: *"cool down / something chill / wrap up"* | Lyrical `bowing`, `polo_drone_melody`, cantabile `shifting` | High-velocity / high-strain archetypes | `level - 1.0`, `tempoScale = 0.85`, `measures = 8` | 2 etudes |
| `fresh` | Default after warm-up, or Voice: *"feeling good / back to normal"* | All 6 Kreutzer + Polo domains | Only back-to-back `lhStrain >= 4` veto | Standard level bounds | Persistent |

#### Automatic Returning-Player Strain Guardrails (Even Without Voice Input)
1. **No Back-to-Back Heavy LH Etudes (Auto Mode):** If the previous etude had `lhStrain >= 4` (`double_stops`, `crossed_double_stops`, trill/ext `agility`), automatically exclude `lhStrain >= 4` for the next etude so the left hand alternates with `bowing`, `arpeggios`, or moderate `shifting`.
2. **Rolling 3-Etude Strain Budget:** Keep `sum(recentLhStrains.slice(-2)) + candidate.lhStrain <= 10` and `sum(recentRhStrains.slice(-2)) + candidate.rhStrain <= 10`.
3. **Zero-Quiz Onboarding Presets:**
   - *Getting Back (Early Kreutzer / Polo Book 1)* → `3.0` (`crossed_double_stops`: `2.5`)
   - *Solid Returning (Core Kreutzer / Polo Book 1–2)* → `5.0` (`double_stops`/`crossed_double_stops`: `4.0`)
   - *Strong Returning (Late Kreutzer / Polo Book 2)* → `7.0` (`crossed_double_stops`: `6.0`)

---

### 3.3 Post-Etude 1-Tap Feedback Loop & Exact Update Math

Between etudes, the user can either tap **1 primary rating button** (optional friction chips), tap **Next** directly (neutral), or tap the **Voice Steer** mic button to speak naturally (*"that felt solid, give me Polo crossed-finger sixths next"* or *"left hand is cramping!"*).

- **Primary 1-Tap Buttons:** `Too Easy` (`too_easy`) | `Just Right` (`just_right`) | `Stretch` (`stretch`) | `Too Hard` (`too_hard`)
- **Optional Friction Chips:** `Intonation` | `Shifting` | `Bowing` | `Hand Tension` | `Reading`

```ts
const BASE_DELTA: Record<FeedbackRating, number> = {
  too_easy:   +0.45,
  just_right: +0.12, // Steady upward conditioning inside Zone of Proximal Development
  stretch:    -0.05, // Consolidate at current level for another rep
  too_hard:   -0.55,
};

export function updateSkillState(
  state: SkillState,
  session: SessionState,
  feedback: FeedbackRating,
  tags: FrictionTag[],
  nowMs: number,
): void {
  // 1. Calibration / rustiness gain K in [1.0, 1.8]
  const daysSince = state.lastPracticedAt > 0
    ? (nowMs - state.lastPracticedAt) / 86_400_000
    : 14;
  const noveltyGain = 0.65 * Math.exp(-state.practiceCount / 4);
  const rustGain = daysSince > 7 ? Math.min(0.25, (daysSince - 7) * 0.025) : 0;
  const K = Math.min(1.8, 1.0 + noveltyGain + rustGain);

  // 2. Consecutive streak multiplier (fast escape from miscalibrated levels)
  const prev = state.recentFeedback[state.recentFeedback.length - 1];
  const streakMult =
    (feedback === 'too_easy' && prev === 'too_easy') ||
    (feedback === 'too_hard' && prev === 'too_hard')
      ? 1.35
      : 1.0;

  let delta = BASE_DELTA[feedback] * K * streakMult;

  // 3. Friction-tag decoupling
  if (tags.includes('hand_tension')) {
    delta = Math.min(delta, -0.35);
    session.physicalState = 'left_hand_recovery';
    session.activeSteer = {
      physicalState: 'left_hand_recovery',
      remainingEtudes: 2,
      preferredSkills: ['bowing', 'arpeggios'],
      suppressedSkills: ['double_stops', 'crossed_double_stops', 'agility'],
      maxPositionOverride: 3,
      spanScaleOverride: 0.85,
    };
    session.sessionLevelOffset[state.skillId] =
      Math.min(session.sessionLevelOffset[state.skillId] ?? 0, -0.5);
  }
  if ((tags.includes('intonation') || tags.includes('shifting')) && delta > 0) {
    delta = Math.min(delta, 0.0);
  }

  // 4. Commit clamped continuous rating [1.0, 10.0]
  state.rating = Math.max(1.0, Math.min(10.0, +(state.rating + delta).toFixed(2)));
  state.practiceCount += 1;
  state.lastPracticedAt = nowMs;
  state.etudesSincePracticed = 0;
  state.recentFeedback = [...state.recentFeedback.slice(-4), feedback];

  // 5. Update friction EMA (alpha = 0.35)
  const ALPHA = 0.35;
  for (const tag of ['intonation', 'shifting', 'bowing', 'hand_tension', 'reading'] as FrictionTag[]) {
    const observed = tags.includes(tag) ? 1 : 0;
    state.frictionEma[tag] = +(ALPHA * observed + (1 - ALPHA) * state.frictionEma[tag]).toFixed(3);
  }
}
```

#### Friction-Driven Micro-Adaptations (Decoupled Knobs)
When `frictionEma[tag] >= 0.40` (or just tagged):
- **`intonation`:** Tempo `-10%`, resonance-friendly keys (`G, D, A, C`), favor open-string anchor checks.
- **`shifting`:** Cap `shiftVelocity` at `0.75×`, require resonance landings (`x ∈ {5, 7, 12}`), bias toward `same_finger` / `old_finger`.
- **`bowing`:** Step bowing complexity down 1 tier (`k2_slur_2_2` / `k2_detache`) without dropping left-hand level.
- **`reading`:** Cap key signature at `<= 2` accidentals and meter to `4/4` or `3/4` without dropping physical violin level.
- **`hand_tension`:** Activate `left_hand_recovery` (`pos <= 3`, `spanMm × 0.85`, 2-etude bow/arpeggio recovery).

---

### 3.4 Zero-Mental-Load Workout Mix & Session Selector

When the user taps **Next** (or gives a voice steer), `selectNextPlan(profile, session)` selects `(skillId, archetypeId, effectiveLevel, key, meter, tempo, bowingPattern)`:

1. **Apply Active Steer & `PhysicalState` Filters First:**
   - Decrement `activeSteer.remainingEtudes` on completion; when `0`, clear `activeSteer` and return `physicalState` to `'fresh'`.
   - Remove any skill in `activeSteer.suppressedSkills` (or disallowed by `physicalState`).
2. **Resolve Focus vs Auto Mix:**
   - **Auto Workout Mix (`focusOverride === 'auto'`):**
     - Apply hard safety filters (warm-up `lhStrain <= 3`; no back-to-back `lhStrain >= 4`; exclude immediately previous `skillId`).
     - Score each remaining candidate $s$:
       $$\text{Score}(s) = 0.40 \cdot \text{SpacedUrgency}(s) + 0.25 \cdot \text{CurriculumWeight}(s) + 0.20 \cdot \text{LagPull}(s) + 0.15 \cdot \text{CalibrationNeed}(s) + \text{SteerBonus}(s) - \text{StrainPenalty}(s)$$
       - `SpacedUrgency(s) = min(1, etudesSincePracticed / 6) * 0.6 + min(1, daysSincePracticed / 5) * 0.4`
       - `LagPull(s) = clamp((medianRating - s.rating) / 3.0, 0, 1)`
       - `CalibrationNeed(s) = exp(-s.practiceCount / 4)`
       - `SteerBonus(s) = activeSteer?.preferredSkills?.includes(s) ? 0.50 : 0`
       - `StrainPenalty(s) = (sumLast2LH + s.lhStrain > 10 || sumLast2RH + s.rhStrain > 10) ? 0.50 : 0`
     - Sample among top 2 candidates via softmax (`T = 0.15`) so workouts feel varied and engaging.
   - **Focus Override (`focusOverride !== 'auto'`):**
     - Honor user's chosen `skillId` unless an active `left_hand_recovery` / `bow_arm_recovery` voice steer explicitly overrides it.
     - After `>= 2` consecutive `lhStrain >= 4` focus etudes, bias toward the lowest-strain archetype in that skill (e.g. `polo_drone_melody` or 8-bar `cds_anchor_crossing`) and offer a subtle 1-tap *"Bow breather"* chip.
3. **Effective Level, Anti-Repetition & Musicality Selection:**
   - `effectiveLevel = clamp(skill.rating + stateOffset + sessionLevelOffset, 1.0, 10.0)`
   - Filter archetypes with `minLevel <= Math.round(effectiveLevel)` and apply `0.15×` penalty to `skill.recentArchetypes` (last 3).
   - Exclude `session.recentKeys` (last 3) unless `activeSteer.keyOverride` is set; vary meter (`4/4`, `3/4`, `6/8`, `2/4`) from previous etude `>= 50%` of the time.
   - Scale tempo smoothly by fractional `effectiveLevel`, `activeSteer.tempoScaleOverride`, and `intonation`/`bowing` friction flags.

---

### 3.5 LLM Etude Generation Context Payload (`AdaptivePromptContext`)

When routing composition to an LLM (Gemini / OpenAI / Ollama BYOK or Copy-Prompt mode), pass this compact structured payload derived directly from the adaptive engine and biomechanical validator:

```ts
export interface AdaptivePromptContext {
  skillId: SkillId;
  archetypeId: string;
  targetLevel: number;            // 1.0 .. 10.0
  measures: number;               // 8 | 12 | 16 (matched to viewport density)
  keySignature: string;           // e.g. "G major", "D minor"
  timeSignature: string;          // e.g. "4/4", "6/8", "3/4"
  tempoBpm: number;
  bowingPatternId?: string;
  physicalState: PhysicalState;
  userSteerNote?: string;         // e.g. "Left hand is cramping — keep it light and bow-focused"
  styleMandate: 'kreutzer_polo_melodic'; // Melodic, harmonically rewarding miniature; NEVER dry Ševčík drills
  constraints: {
    allowedPositions: number[];
    midiRange: [number, number];
    maxPosPerString: [number, number, number, number];
    maxShiftSemitones: number;
    maxShiftVelocityStPerSec: number;
    allowedDoubleStopIntervals: number[];
    maxPairSpanMm: Record<'1-2' | '2-3' | '3-4' | '1-3' | '2-4' | '1-4', number>;
    forbidNonAdjacentSlurs: true;
  };
  pedagogicalDirectives: string[]; // e.g. ["Polo-style cantabile 6ths with shared-finger swaps (1,2)->(2,3)->(3,4)"]
  recentFrictionTags: FrictionTag[];
  musicalForm: string;            // e.g. "A(4m tonic) - A'(4m sequence) - B(2m peak) - Cad(2m V7->I)"
}
```

The LLM emits structured `EtudeEvent[]` JSON (never raw VexFlow code), which is verified by `validateEtude()` (§2.8) before rendering on the 13" iPad stand.
