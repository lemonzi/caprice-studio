# Generative Violin Etudes — Musician, Engraving & Musicality Specification

**Owner:** `musician` (Concert Violinist & Musicality/UX Critic)  
**Target Repertoire & Feel:** **Rodolphe Kreutzer (*42 Études*)** & **Enrico Polo (*30 Studies in Double Stops, Op. 30*)** — melodic, fun, physically conditioning sight-playable workouts (**explicitly NOT robotic Ševčík drills**, and **NOT multi-page Rode concert caprices**).  
**Primary Stand Target:** **13" iPad** (Portrait `1024×1366` & Landscape `1366×1024`), plus responsive support for 11" iPad, Desktop, and Compact viewports.  
**Scope Note:** **Zero audio output** — the player knows how to play (no synth playback, no drone, no metronome, no playhead). **Between-etude Voice Steer input** (tap-to-speak mic + typed/chip fallback) lets the violinist steer conditioning naturally between etudes (e.g., *"left hand is cramping!"* → relaxed-LH Kreutzer bowing workout). Every pixel serves pristine VexFlow sheet-music engraving and frictionless 1-tap practice flow.

---

## 1. What Makes a 1-Screenful Etude Feel Like Real Music (Kreutzer & Polo DNA)

A physical conditioning workout only stays addictive if it **sings under the bow**. Returning violinists dread opening Ševčík because repeating one mechanical finger permutation over a static chord feels like doing spreadsheet data entry on a fingerboard. By contrast, **Kreutzer** and **Enrico Polo** turn the exact same physical mechanics (shifting, arpeggios, double stops, crossed-finger double stops, martelé/détaché/bariolage bowings) into **genuine, joyous, immediately sight-playable miniature pieces**.

### 1.1 The "Anti-Ševčík" Musicality Law (Non-Negotiable)

Every generated etude (whether from Local Engine A or LLM Engine B) MUST feel **melodic and fun** — never a sterile mechanical treadmill:

| Robotic Ševčík Drill (FORBIDDEN) | Melodic Kreutzer / Polo Workout (REQUIRED) |
| :--- | :--- |
| Repeats an identical 1-beat or 2-beat mechanical cell on a static chord or aimless scale for 4+ bars. | Establishes a **1–2 bar rhythmic/bowing/double-stop motor** and drives it through a **real chord progression changing every 1–2 bars**. |
| Pure vertical/mechanical pitch patterns with no melodic line. | **Compound melody (Kreutzer)** — top notes or beat accents outline a singable stepwise tune — or **cantabile 2-voice polyphony (Polo)** where the upper voice sings warmly over moving harmonies. |
| Parallel lockstep double stops with zero contrapuntal interest. | **Polo-style voice leading** — contrary/oblique motion, expressive `4–3` / `7–6` suspensions inside double stops, crossed-finger voice exchanges, and warm Italianate phrasing. |
| Flat dynamic line, mechanical cutoff on the last beat. | **Musical narrative arc** — phrasing dynamics (`p → cresc. → f → dim.`), melodic climax around 65–78% of the study, and a **satisfying cadential resolution** (`V7 → I/i`). |
| Multi-page concert complexity requiring days of slow decoding (Rode). | **Immediate workout flow** — 100% playable at sight on the first pass, rewarding physical conditioning in 25–50 seconds. |

### 1.2 Exact Length & 13" iPad / Multi-Viewport Layout Budget (Zero Vertical Scroll)

Every etude MUST fit **100% on one screen with ZERO vertical scrolling** while keeping notes crisp and large enough to read effortlessly from **3 feet (90 cm)** on a music stand.

#### Viewport-Aware System Budgets (Coordinated with `ux-spec.md`)

| Viewport / Stand Preset | Available Score Aspect | Recommended Measures | System Grid | Max Noteheads / System | Min Staff Height (On-Screen) |
| :--- | :---: | :---: | :--- | :---: | :---: |
| **13" iPad Portrait** (`1024×1366`) *(Primary)* | Tall classical sheet (`~3:4`) | **12 or 16 bars** | **4 systems × 3 bars** (dense 16ths) **or** **4 systems × 4 bars** (8ths/triplets/Polo double stops) | **≤ 44–48** | **≥ 38px** (≥ 9.5px/space) |
| **13" iPad Landscape** (`1366×1024`) *(Primary)* | Wide orchestral stand (`~4:3`) | **12 bars** (8 for heavy double stops) | **3 systems × 4 bars** (default) **or** **2 systems × 4 bars** (8-bar sustained Polo study) | **≤ 52** | **≥ 38px** (≥ 9.5px/space) |
| **Desktop / Laptop** (`1280×720` – `1920×1080`) | Widescreen (`16:9` / `16:10`) | **8 or 12 bars** | **2 systems × 4 bars** (8) **or** **3 systems × 4 bars** (12) | **≤ 48–52** | **≥ 34px** (≥ 8.5px/space) |
| **11" iPad / Compact** (`834×1194` / `768×1024`) | Compact sheet | **8 or 12 bars** | **3 systems × 4 bars** (8ths/double stops) **or** **4 systems × 3 bars** (16ths) | **≤ 40–44** | **≥ 32px** (≥ 8.0px/space) |

**Hard Layout & Form Rules:**
1. **System count cap:** Strictly **2, 3, or 4 systems** (prefer **3–4 systems** in 13" iPad Portrait so it looks and feels like a real printed Henle/Ricordi conservatory page; **2–3 systems** in Landscape/Desktop). Never 1 lonely line and never ≥ 5 cramped lines.
2. **No horizontal crowding:** For dense 16th-note Kreutzer runs (`16 notes/bar` in 4/4), cap at **3 bars/system** in Portrait (`48 noteheads/system`) or **4 bars/system** in wide Landscape (`1366px` wide, giving ~300px/bar). For Polo double-stop studies (4–8 dyads/bar), **4 bars/system** gives luxurious breathing room for stacked fingerings and crossed-finger markers.
3. **Complete Miniature Form (Target Play Duration: 25–50 seconds):**
   - **8 bars (Compact Period — heavy double-stop conditioning or L1–L2 warm-up):** Bars 1–4 antecedent ending on half cadence (`V`), Bars 5–8 consequent resolving to authentic cadence (`V7 → I/i`).
   - **12 bars (Extended Sentence — Kreutzer & Polo sweet spot):** Bars 1–4 melodic-technical presentation, Bars 5–8 sequential harmonic climb toward peak, Bars 9–12 expressive cadential drive and tonic arrival.
   - **16 bars (Full Sheet-Page Workout — ideal for 13" iPad Portrait 4×4):** Bars 1–4 theme/motor, Bars 5–8 modulation or secondary-dominant sequence (`V`, `III`, or `iv`), Bars 9–12 heightened register return/climax, Bars 13–16 cadential rounding and closing tonic.

---

### 1.3 Kreutzer & Polo Musical Architecture

#### A. Violin-Idiomatic Tonal Centers by Level (1–10)
Sympathetic resonance with the four open strings (`G3`, `D4`, `A4`, `E5`) anchors returning-player intonation and unlocks bright, ringing workout keys early, expanding gracefully into richer harmonic colors as levels rise:

| Level Tier | Conditioning Role | Major Keys | Minor Keys | Musical & Technical Character |
| :--- | :--- | :--- | :--- | :--- |
| **L1–L3** (Warm-Up / Early Kreutzer & Polo) | Ringing resonance, relaxed hand frame | `G`, `D`, `A`, `C`, `F` | `a`, `d`, `e` | Clean 0–3♯ / 0–1♭ signatures; ringing open strings validate intonation immediately. |
| **L4–L6** (Core Kreutzer & Polo Op. 30) | Daily physical conditioning sweet spot | Add `Bb`, `Eb`, `E` | Add `g`, `c`, `b` | Classic Kreutzer/Polo keys; introduces low-1st-finger flat frames (`Bb`/`Eb`/`g`) and glowing sharp cantabile keys (`E`/`b`, cf. Kreutzer #11). |
| **L7–L10** (Peak Kreutzer / Virtuoso Polo) | High-position agility & dense double stops | Add `Ab`, `B`, `Db` | Add `f`, `f#`, `c#` | Non-open-string hand frames, rich enharmonic double-stop tuning, high-position shifting clarity. |

#### B. Expressive Harmonic Progressions (Kreutzer & Polo Blueprints)
Every etude is built on an explicit **chord-per-bar (or half-bar) harmonic blueprint** — never static diatonic noodling:

1. **Kreutzer Classical Drive (Major — 8 or 12 bars):**
   - 8-bar: `I | V6 | vi | V || I6 | IV | V7 | I`
   - 12-bar: `I | I6 | IV | V/V – V || vi | V6/5/ii – ii | V6/4 – V7 | I || IV | ii6 | V7 | I`
   - *Feel:* Joyful, forward-leaning Classical momentum (Kreutzer #2, #5, #7, #8 spirit).
2. **Kreutzer Circle-of-Fifths Motor (Major or Minor — 12 or 16 bars):**
   - Major: `I | IV | vii° | iii || vi | ii | V7 | I || IV | V/V | V7 | I`
   - Minor: `i | iv | VII | III || VI | ii°6 | V7 | i || iv | ii°6 | V7 | i`
   - *Feel:* Irresistible sequential flow where a 1-bar arpeggio, bowing, or shifting motif cascades cleanly down 5ths — deeply fun to play at tempo!
3. **Polo Italianate Cantabile Double-Stop Progression (Major or Minor — 8 or 12 bars):**
   - Major (e.g., `3/4` or `6/8` flowing 6ths & 3rds): `I | V6/5 | I6 | IV || ii6 | V/vi – vi | ii6 – V7 | I` (with melodic `4–3` or `7–6` suspension into the cadence!)
   - Minor (warm, singing Polo Op. 30 lyricism): `i | V6/5 | i6 | iv || VII | III | ii°6 – V7 | i` (or 12-bar adding `VI | bII6 (Neapolitan) | V6/4 – V7 | i`)
   - *Feel:* Singing Italian opera-duet warmth inside a double-stop / crossed-finger workout — lush harmonic resolutions that reward clean intonation.
4. **Chromatic / Secondary-Dominant Shifting Ladder (8, 12, or 16 bars, L5–L10):**
   - `I | V6/5/ii | ii | V6/5/iii || iii | IV | vii°7/V | V7 || I6 | ii6 | V7 | I`
   - *Feel:* Expressive upward chromatic pull that makes shifting up the fingerboard (`1st → 3rd → 5th`) and crossed-finger 3rds/6ths feel melodically inevitable rather than arbitrary.
5. **Kreutzer #13 Bariolage / Open-String Shimmer Progression (8 or 12 bars):**
   - Pedal on open `A4` or `E5` (keys of `D`, `A`, `G`, `E`, `a`, `e`) while the stopped voice sings a stepwise tune through: `I | V6/4 | vi6 | V4/2 || I6 | IV | V7 | I`.

**Strict Minor-Key Melodic Spelling Rule:**
- Always raise scale degree `7` (`#7`) on `V`, `V7`, and `vii°7` chords (harmonic minor).
- Use **melodic minor** (`#6`, `#7`) on ascending stepwise lines into the tonic and natural minor (`♭7`, `♭6`) descending — preventing awkward accidental augmented-2nd leaps (`♭6 → #7`) in melodic passages (reserve augmented 2nds only for explicit diminished-7th arpeggios).

#### C. Authentic Kreutzer & Polo Style Signatures by Workout Category
- **Bowing Workouts (Kreutzer #2, #5, #6, #7, #13):** Crisp 1-bar rhythmic/bowing motors — détaché bursts, hooked/slurred-staccato (`3+1`, `1+3`), string-crossing slurs (`2+2`), martelé bites, spiccato bounce, bariolage shimmer — always hiding a **singable compound melody** in the top voice or beat-1 accents.
- **Arpeggios & Broken Chords (Kreutzer #8, #12):** Sweeping 2–4 string triads, dominant 7ths, and diminished 7ths cascading through a circle-of-fifths or chromatic pivot sequence with exhilarating register arcs.
- **Shifting Workouts (Kreutzer #11, #12):** Cantabile melodic phrases (`Andante cantabile` / `Allegro moderato`) where every shift serves an expressive melodic leap or position climb (`I → III → V → III → I`) rather than sterile up-down jumps.
- **Double Stops & Crossed-Finger Double Stops (Polo Op. 30, Kreutzer #32–42):** Singing two-voice miniature duets! Parallel 3rds/6ths/octaves interleaved with **oblique anchor-finger passages** (one finger holds a singing tone while the other moves cleanly) and **idiomatic crossed-finger transitions** (`1–3 → 2–4 → 1–3` in 3rds; `2–1 → 3–2 → 4–3` or `1–2 → 2–3` in 6ths; finger-swap voice crossings) moving through warm tonal progressions.

#### D. Satisfying Cadential Endings (Mandatory Rule)
- **Never cut off mid-bar, mid-slur, or on an unstable scale degree** (`2`, `4`, `6`, `7`).
- **Penultimate bar (`N−1`):** Establishes clear dominant pull (`V` or `V7`, optionally `V6/4 → V7`) with leading tone resolving cleanly by half-step to the tonic on Beat 1 of Bar `N`.
- **Final bar (`N`):** Fills the exact meter with a rewarding closing gesture:
  - *Sustained Tonic:* Whole note (`4/4`), dotted half (`3/4` or `6/8`), or half note + half rest (optionally with fermata `𝄐` on singing Polo studies).
  - *Resonant Violin Final Chord (Levels ≥ 4):* Playable tonic double-stop (octave, 3rd, open-string 5th/6th) or resonant 3-note chord (`G3–D4–B4`, `D4–A4–F♯5`, `A3–E4–C♯5`) on Beat 1 followed by clean rests.
  - *Brisk Kreutzer Tag:* Crisp final tonic beat-1 quarter/eighth note (`f` or playful `p` release) + exact rests to complete the bar.
- **Beat-1 Start Default:** Begin on Beat 1 of Bar 1 for clean bar-sum validation and immediate sight-reading alignment.

---

## 2. Essential Violin Engraving Standards for VexFlow

Engraving adheres to **Elaine Gould (*Behind Bars*)** and modern conservatory violin editions (Henle / Ricordi Polo / Peters Kreutzer). Every rule is crafted for **zero visual collisions in VexFlow 4 SVG** and **crystal-clear 3-foot readability on a 13" iPad**.

### 2.1 Compact Score Header & System Framing
- **Header Budget (Above SVG, ≤ 54px total height so ≥ 82% of the iPad stays pure score):**
  - Classical serif title + subtle pedigree: e.g., *Polo-Style Study in G Major — Crossed-Finger 6ths* or *Kreutzer Bowing Study in D Minor — String-Crossing Slurs*.
  - Compact 1-line **Musical/Technical Focus Cue** (e.g., *"Let the upper voice sing; keep 1st finger anchored on D during the 3→2 crossing."* — optional/collapsible so it never steals score space).
- **Tempo & Character Mark (Anchored above System 1, Bar 1):**
  - Bold italic character + metronome mark using crisp musical glyphs: e.g., `Allegro vivo  ♩ = 108` (Kreutzer), `Andante cantabile  ♩. = 56` (Polo 6/8), `Allegro moderato  ♩ = 92` (Shifting). Never raw ASCII (`q=92`).
- **Clef, Key Signature, Time Signature, Barlines & Measure Numbers:**
  - **Treble clef + Key Signature** engraved at the start of **EVERY system** (Systems 1..N). Never omit key signature on subsequent systems.
  - **Time Signature** engraved on **System 1, Bar 1 ONLY**.
  - **First-Measure Width Compensation:**
    - System 1, Bar 1 width multiplier: **`1.30×`** of a standard bar (absorbs Clef + Key Sig + Time Sig cleanly).
    - Systems 2..N, Bar 1 width multiplier: **`1.15×`** of a standard bar (absorbs Clef + Key Sig).
  - **Barlines:** Standard single barlines between bars; **final double barline** (`Barline.type.END`) at the end of the final measure.
  - **Measure Numbers:** Small italic numerals (`10px`, warm muted ink `#78716C`) at top-left of **Systems 2..N** only (`5`, `9`, `13`).

### 2.2 Strict Vertical Stacking Order (Collision-Prevention Law)

All VexFlow modifiers MUST obey this inside-out vertical stacking order so nothing ever overlaps on high positions (`C6+`), low G-string notes (`G3–B3`), or stacked double stops:

```
  [Outermost Above]  Layer A5: Position & String Indicators ("III pos.", "sul G — —", "IV")
                     Layer A4: Bowing Marks (⊓ Down-bow, ∨ Up-bow)
                     Layer A3: Fingerings (0, 1, 2, 3, 4; vertical double-stop stacks; shift "–3"; cross "×")
                     Layer A2: Slurs / Phrasing Curves
  [Innermost Above]  Layer A1: Note-side Articulations (staccato, tenuto, martelé > / wedge)
  ═══════════════════════════  5-LINE TREBLE STAFF  ═══════════════════════════
  [Innermost Below]  Layer B1: Note-side Articulations (when stem is up)
                     Layer B2: Dynamics (pp, p, mp, mf, f, ff, sfz)
  [Outermost Below]  Layer B3: Hairpins (< >) & Expression / Bow-Zone Text (cresc., dim., cantabile, al tallone)
```

#### Specific Violin Engraving Standards:
1. **Bowing Marks (`⊓` Down-bow, `∨` Up-bow):**
   - Always above the staff (Layer A4, clearly above slurs and fingerings).
   - **Always mark Beat 1 of Bar 1**, plus deliberate bow resets (retakes after rests, hooked bowings, uneven slur resyncs). Do not spam `⊓ ∨ ⊓ ∨` on obvious alternating detached notes beyond establishing the opening pattern in bars 1–2.
2. **Articulations, Slurs & Bariolage:**
   - **Staccato** (`.`), **Tenuto** (`—`), **Martelé / Accent** (`>` or wedge `▼`): Cleanly placed on notehead side without touching staff lines or ledger lines.
   - **Slurs:** Smooth VexFlow `Curve` arcs connecting first and last notes of each slurred group; never draw slurs across rests or slicing through fingerings.
   - **Bariolage:** Explicitly mark alternating stopped (`4`) vs. open (`0`) same-pitch notes (plus Roman string numerals `II` / `I` on the first pattern) inside the bariolage slur so the color shift is unmistakable at sight.
3. **Fingerings (`0`, `1`, `2`, `3`, `4`):**
   - **ALWAYS above the staff** (Layer A3) in crisp upright semi-bold sans-serif (`11.5–13px`, deep ink) — consistent placement across the whole etude prevents vertical collisions with dynamics below.
   - **Idiomatic sparsity:** Mark fingerings at phrase opening, every **shift** arrival/guide, **extensions** (`+4`, `−1`), **open vs. 4th** choices (`0`/`4`), and **double stops** (especially every crossed-finger transition). Avoid cluttering obvious stepwise notes in a stationary position (except L1–L2 if helpful).
   - **Double-Stop Stacked Fingerings (Polo Standard):** ALWAYS stack **vertically** matching pitch height — upper string's finger directly above lower string's finger (e.g., `3` over `1`). **NEVER render side-by-side (`3/1`) on the score** — violinists read vertical pitch-to-finger correspondence instantaneously.
   - **Shift & Guide-Finger Markings:** Prefix shifted destination fingers with an en-dash (`–3`, `–1`) or guide-finger pair (`1–3` for old-finger shifts).
   - **Crossed-Finger Indicator:** On crossed-finger double-stop transitions (e.g., `1–3 → 2–4` in 3rds or `2–1 → 3–2` in 6ths), display the clean vertical finger stack; when the **Hints** overlay is ON, add a subtle warm-burgundy `×` micro-badge beside the crossing pair so the returning violinist anticipates the finger pivot before their hand arrives.
4. **Position & String Indicators:**
   - Position (`I pos.`, `II pos.`, `III pos.`, `IV pos.`, `V pos.`, `VI pos.`, `VII pos.`) and String (`sul G`, `sul D`, `sul A`, `sul E` or Roman `IV`, `III`, `II`, `I` with optional dashed continuation `— — —`) in italic serif (`10.5–11.5px`, warm muted charcoal `#57534E`) on Layer A5, shown at position/string changes only.
5. **Dynamics & Expression:**
   - Mandatory opening dynamic (`p`, `mp`, `mf`, `f`) under Bar 1 Beat 1, plus **≥ 2 phrasing/dynamic markings** (`cresc.`, `dim.`, hairpins `<`/`>`, `espressivo`, `cantabile`, `martelé`) to enforce real musical shaping.
   - Uniform baseline below staff (Layer B2/B3), dynamically shifted downward when a system has low G-string ledger lines (`G3–B3`, MIDI ≤ 59).
6. **Beaming, Voices, Accidentals & Ledger-Line Clearance:**
   - **Beat-aligned beaming:**
     - `4/4`: Beam 16ths in groups of 4 per beat; beam 8ths in groups of 4 (beats 1–2, 3–4) or pairs. **NEVER beam across the midpoint (beats 2–3).**
     - `3/4`: Beam 16ths in groups of 4 per beat; beam 8ths in pairs (or 6 in flowing slurred cantabile phrases).
     - `6/8` / `12/8`: Beam strictly in dotted-quarter groups (3 eighths or 6 sixteenths).
   - **Double-Stop Voices:**
     - Homophonic double stops (same rhythm): Single `StaveNote` chord with unified stem.
     - Contrapuntal 2-voice Polo double stops (sustained anchor voice vs. moving voice): Two `Voice`s — **Voice 1 stems UP**, **Voice 2 stems DOWN** — with clean horizontal offset for unisons/seconds.
   - **Accidental Hygiene:**
     - Zero redundant in-key or repeated in-bar accidentals.
     - **Mandatory Courtesy Accidentals:** Parenthesized `(♮)`, `(♯)`, `(♭)` (or explicit natural) in bar `n+1` whenever a chromatic alteration reverts to the key signature.
   - **Dynamic System Vertical Margins:** Auto-expand top padding whenever a system peaks at `C6+` (MIDI ≥ 84) and bottom padding whenever a system dips to `B3` or lower (MIDI ≤ 59), preventing any cross-system or SVG-edge clipping.

---

## 3. Music-Stand Readability & Ergonomic Priorities (Coordinated with `ux-spec.md`)

*(Full visual design system, touch geometry, drawers, and responsive breakpoints are owned by `ux-designer` in `docs/ux-spec.md`. This section establishes the non-negotiable musical & violinist-ergonomic requirements for the stand.)*

1. **13" iPad Music-Stand First, Other Options Ready:**
   - **13" iPad Portrait (`1024×1366`)** is the gold-standard conservatory stand experience: 4 airy systems filling ≥ 82% of the vertical screen with zero scroll, matching the proportions of a real 9"×12" Henle/Ricordi printed score.
   - **13" iPad Landscape (`1366×1024`)** and **Desktop / 11" iPad / Compact** smoothly adapt via clean **Viewport / Density Presets** (e.g., `Auto`, `13" iPad Portrait`, `13" iPad Landscape`, `Desktop`, `Compact`) without ever shrinking staff height below the **3-foot readability floor (≥ 32px staff height; ≥ 38px on 13" iPad)**.
2. **Pure Score, Zero Audio Output + Between-Etude Voice Steer:**
   - **Zero audio output** (no synth, no metronome, no drone, no playhead) keeps the bottom stand dock serene and dedicated to **Notation Overlays** (`Fingerings`, `Bowings`, `Position/Cross-Finger Hints`), **Tap-to-Speak Voice Steer** (between-etude single-utterance mic button, strictly OFF while playing), **1-Tap Adaptive Rating** (`Easy` / `Good` / `Stretch` / `Hard` — rate + advance in 1 tap, plus optional non-blocking friction tags), and a bold **`Next Etude →`** target reachable with a bow-hand tap.
   - **Musical Realism of Voice Steering:** When the player speaks a physical or musical steer between etudes (e.g., *"left hand is cramping!"* → relaxed 1st–3rd position melodic Kreutzer bowing/bariolage study with zero heavy double stops or extensions; *"bow arm tired"* → slow, lyrical cantabile shifting/intonation study; *"something playful in D minor"* → spirited D-minor Kreutzer/Polo workout), the resulting score MUST stay genuinely melodic and fun — never dropping into dry drills just because a recovery constraint is active.
3. **Hands-Free Foot-Pedal & Keyboard Support:**
   - `Space` / `ArrowRight` / `PageDown` → **Next Etude** (AirTurn / PageFlip Bluetooth pedal native support).
   - `ArrowLeft` / `PageUp` → **Previous Etude** (instant replay of the study you just loved).
   - `V` / `M` → **Tap-to-Speak Voice Steer** (single-utterance between etudes, auto-stops on silence).
   - `1` / `2` / `3` / `4` → 1-tap rate (`Easy` / `Good` / `Stretch` / `Hard`) + auto-advance.
   - `F` / `B` / `H` → Live toggle **Fingerings** / **Bowings** / **Position & Cross-Finger Hints** on the current score without regenerating notes (lets the player do pass 1 with hints, pass 2 clean!).
   - `R` → Regenerate fresh variation in the same skill & level.
   - *(All shortcuts disabled when typing inside inputs/textareas.)*
4. **Archival Paper & Stage Dark Readability:**
   - Default **Archival Cream Paper** (`#FAF7F0` / `#FCFBF6`) with deep warm carbon ink (`#1A1816`, **> 13:1 contrast**) eliminates harsh blue-white glare on a brightly lit 13" iPad screen.
   - Optional **Stage / Low-Light Dark Mode** (`#141311` background with `#EFEAE0` ivory engraving ink, **> 12:1 contrast**) for dim rehearsal rooms.

---

## 4. Musical & Visual Audit Rubric (Pre-Release QA Checklist)

Before release, `musician` will audit rendered etudes across **all Kreutzer & Polo skill categories** and **5 difficulty tiers (Levels 1, 3, 5, 7, 10)** — plus LLM-generated / pasted-JSON etudes — on **13" iPad Portrait (`1024×1366`)**, **13" iPad Landscape (`1366×1024`)**, and **Desktop (`1280×720`)**. Every **P0** item is a hard release gate.

### Gate 0 (Top-Level Release Gate): Melodic & Fun — Anti-Ševčík Check
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **M0** | **P0** | **Melodic & Fun (Anti-Ševčík)** | A concert violinist reading the etude aloud/mentally hears a **genuine, enjoyable Kreutzer or Enrico Polo miniature piece** with singable melodic contour (or singing compound melody / 2-voice Polo lyricism), active harmonic motion (chords changing every 1–2 bars — NEVER static mechanical cell repetition), musical phrasing, and immediate sight-playable workout energy. **Automatic FAIL if it reads like a robotic Ševčík drill or an unplayable multi-page Rode cadenza.** |

### A. Engraving & Visual Legibility (VexFlow SVG)
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **A1** | P0 | **Zero Vertical Scroll Fit** | Full score (header + all systems + final barline) fits inside `1024×1366` (13" iPad Portrait), `1366×1024` (13" iPad Landscape), and `1280×720` (Desktop) with `scrollHeight <= clientHeight` and zero clipped notes, ledger lines, or text. |
| **A2** | P0 | **Zero Modifier Collisions** | Zero overlapping fingerings, bowings (`⊓`/`∨`), slurs, accidentals, noteheads, position labels, or dynamics — verified on high positions (`C6+`), low G-string notes (`G3–B3`), and Polo stacked double stops. |
| **A3** | P0 | **Clef, Key, Time & Final Barline** | Treble clef + key signature appear on every system; time signature on System 1 Bar 1 only; final bar ends with `Barline.type.END`. |
| **A4** | P0 | **Exact Measure Rhythm & Beaming** | Every measure sums to exact meter duration; beaming respects beat boundaries (never crosses beats 2–3 in 4/4). |
| **A5** | P1 | **Accidental & Enharmonic Hygiene** | No redundant in-key or repeated in-bar accidentals; proper minor-key leading tones (`C♯` in d minor, never `D♭`); courtesy accidentals shown when chromatic pitch reverts in next bar. |
| **A6** | P0 | **3-Foot Stand Readability** | Rendered staff height ≥ 38px on 13" iPad (≥ 32px minimum on compact viewports); score ink-to-paper contrast ≥ 12:1 in both Archival Paper and Stage Dark modes. |

### B. Musicality, Phrasing & Kreutzer / Polo DNA
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **B1** | P0 | **Motivic Unity** | Bars 1–2 establish a recognizable Kreutzer/Polo rhythmic, bowing, or double-stop cell that drives ≥ 75% of the study through harmonic variation. |
| **B2** | P0 | **Harmonic Coherence** | Follows a real tonal progression (Classical period, circle-of-fifths, Polo cantabile progression, or chromatic shifting ladder) matching the declared key signature. |
| **B3** | P1 | **Voice-Leading & Climax Arc** | Smooth inter-bar transitions (step, common tone, or intentional arpeggio/shift); melodic or register peak lands in the 65–80% zone. |
| **B4** | P0 | **Satisfying Cadence** | Penultimate-to-final bar resolves `V(7) → I(i)` cleanly; final bar lands on tonic (sustained note, resonant tonic chord, or crisp tag + rests) and never cuts off mid-phrase. |
| **B5** | P1 | **Dynamic & Character Polish** | Displays authentic tempo/character (`Allegro moderato ♩ = 92`, `Andante cantabile ♩. = 56`), opening dynamic, and ≥ 2 phrasing/dynamic markings (`cresc.`, `dim.`, `f`, `p`). |

### C. Violin Idiom & Biomechanical Playability
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **C1** | P0 | **Playable Range & String Honesty** | All pitches lie within `G3 (55)` to level ceiling; every marked string (`sul G`, `IV`) and position (`III pos.`) physically contains the notated notes. |
| **C2** | P0 | **Valid Double Stops & Stacked Fingerings** | Every dyad uses **adjacent strings only**, fits reachable hand-frame span for its position/level, and renders **vertically stacked fingerings** (upper string finger over lower string finger — never `3/1` side-by-side). |
| **C3** | P0 | **Authentic Polo Crossed-Finger Mechanics** | Crossed-finger double-stop studies exhibit genuine playable transitions (`1–3 → 2–4 → 1–3` in 3rds; `2–1 → 3–2` or `1–2 → 2–3` in 6ths; oblique anchor swaps) with accurate stacked fingerings and clear `×` hint when Hints are ON. |
| **C4** | P0 | **Ergonomic Kreutzer Shifting** | Every shift has a clear target finger/position (and dash/guide where helpful); shift interval and speed match the difficulty level (L1–10) and serve melodic contour. |
| **C5** | P1 | **Idiomatic Bowing Ergonomics** | Opening `⊓`/`∨` present; slurs, staccato, martelé, spiccato, and bariolage markings feel natural under the bow at the marked tempo without awkward bow-distribution traps. |

### D. Stand Ergonomics, Overlays & Cleanliness
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **D1** | P0 | **Zero-Friction 1-Tap & Pedal Flow** | `Next Etude` works in 1 tap (`< 100ms` local) and via `Space` / `ArrowRight` / `PageDown`; 1-tap rating logs and advances smoothly; hotkeys ignore input fields. |
| **D2** | P0 | **Live Overlay Toggles** | Toggling Fingerings (`F`), Bowings (`B`), and Hints (`H`) updates the SVG immediately on the same etude without regenerating notes. |
| **D3** | P0 | **Zero Audio Output Cleanliness** | Zero synth/audio-output controls, zero `AudioContext` instantiation, zero metronome/drone/playhead clutter anywhere in UI or code. |
| **D4** | P0 | **Between-Etude Voice Steer Musicality** | Tap-to-speak mic stays OFF during play (`continuous = false`), and physical/musical steers (e.g. *"left hand is cramping!"*) produce a genuinely melodic, low-LH-strain Kreutzer bowing study with clear confirmation feedback. |

### E. LLM Composer & Safety-Net Quality
| ID | Priority | Criterion | Pass Condition |
| :---: | :---: | :--- | :--- |
| **E1** | P0 | **Validator / Auto-Repair Resilience** | Malformed or unplayable LLM JSON (bad beat sum, same-string double stop, missing cadence) is auto-repaired cleanly or safely falls back without broken VexFlow output. |
| **E2** | P1 | **Accurate Musical Focus Cue** | The 1-line musical/technical cue genuinely matches the actual phrasing, shift, bowing, or Polo finger crossing in the rendered score. |

---

## 5. Quick-Reference Musical Constants for Wave 2 Implementation

- **Repertoire DNA:** `Kreutzer` (42 Études) & `Polo` (30 Studies in Double Stops, Op. 30) — melodic, fun, immediate sight-playable physical workouts (**anti-Ševčík**, **no Rode**).
- **Audio Boundary:** **Zero audio output** (no `src/audio/`, no synth, no metronome, no drone, no playhead). **YES** between-etude tap-to-speak Voice Steer input (`continuous = false`, shortcut `V`/`M`, plus typed/quick-chip fallback).
- **Measure & System Budgets:**
  - `13" iPad Portrait`: `12` or `16` bars (`4×3` for dense 16ths, `4×4` for 8ths/triplets/Polo double stops).
  - `13" iPad Landscape` / `Desktop`: `8` or `12` bars (`2×4` for sustained double stops/warm-up, `3×4` default).
- **First-Bar Width Multipliers:** `1.30×` (System 1 Bar 1), `1.15×` (Systems 2..N Bar 1), `1.00×` (other bars).
- **Overlay Toggle Defaults:** `showFingerings: true`, `showBowings: true`, `showHints: true` (persisted in `localStorage`, live SVG re-render).
- **Theme Contrast Floor:** Archival Paper (`#FAF7F0` / `#1A1816`) & Stage Dark (`#141311` / `#EFEAE0`) — both ≥ 12:1 contrast, staff height ≥ 38px on 13" iPad (≥ 32px floor).
