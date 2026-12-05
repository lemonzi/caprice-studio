# Caprice Studio — Product & UX Specification

> **Document Owner:** Principal Product & UX Designer (`ux-designer`)  
> **Target Product:** Generative Violin Etudes Web App (VexFlow 4 + Adaptive Engine + Hands-Free Voice Steering + Optional BYOK LLM)  
> **Primary Hardware Target:** **13" iPad on a Music Stand** (Portrait `1024×1366` & Landscape `1366×1024`), with first-class support for 11" iPad, Desktop, and Compact/Mobile viewports.  
> **Audio Policy:** **ZERO Audio Output** (no violin synth, no metronome, no drone — the player knows how to play). **YES Audio Input** (hands-free Voice Steering via microphone Speech-to-Intent, with instant typed & 1-tap chip fallback).

---

## 1. Product Philosophy, Tone & Emotional Direction

### 1.1 The Returning Violinist's Experience
This app is built for a returning violinist rebuilding physical shape and musical ease through **Kreutzer (42 Études)** and **Enrico Polo (30 Studies in Double Stops)** idioms—shifting, singing arpeggios, double stops, crossed-finger double stops, and nuanced bowing.

- **Melodic & Joyful, Never Sterile:** This is a **musical conservatory salon**, *not* a mechanical Ševčík exercise spreadsheet or a gamified XP grind. Every generated study should look, read, and feel like a fresh miniature page from a warm Henle Urtext or Ricordi edition.
- **Zero Mental Load:** The hardest part of returning to practice is deciding *what* to play next. Opening the app immediately presents a fresh, playable, single-page etude calibrated to the player's current level. One tap (or one spoken word / pedal press) advances to the next.
- **Conversational, Body-Aware Practice:** Because a violinist's hands are occupied by the instrument and bow, steering the session should feel like talking to a perceptive teacher across the room—say *"left hand is cramping!"* and the stand immediately shifts to bow-focused Kreutzer conditioning in comfortable lower positions until you're ready to return.
- **Pure Sheet-Music Stand Discipline:** With zero audio-output clutter, every pixel of the screen serves the engraved score, effortless rating/advancing, and calm voice/touch steering.

### 1.2 Editorial Microcopy & Naming Guidelines
All user-facing titles, focus modes, steer confirmations, and cues must sound musical, human, and encouraging—never clinical or robotic.

| Avoid (Sterile / Ševčík-like) | Use (Kreutzer / Polo Conservatory Tone) |
| --- | --- |
| `Drill #42 · POLO_DS_CF_L5` | `Etude in D Major · Cantabile Double Stops (Polo Style)` |
| `Workout Module: Bowing Permutation 3` | `Etude in G Major · Flowing Détaché & String Crossings (Kreutzer Style)` |
| `Difficulty Score: 5.4 / 10` | `Level 5` (compact badge; decimal precision stays inside Skill Radar) |
| `Constraint Applied: LH_STRAIN_CAP=0.2` | `LH Recovery · Bow-Focused Conditioning` |
| `Error: LLM Timeout` | `AI composer didn't respond — served a fresh local Kreutzer study instead.` |

---

## 2. 13" iPad Music-Stand Ergonomics & Responsive Geometry

### 2.1 Viewport Budget (≥80% Sheet Music, Zero Vertical Scrolling)
The main Stand View is strictly locked to the visual viewport (`height: 100dvh; overflow: hidden; overscroll-behavior: none;`) with **zero vertical scrolling** on the score stage. Safe-area insets (`env(safe-area-inset-*)`) protect against iPadOS home indicators, rounded corners, and Split View edges.

| Target Viewport | Logical CSS Size | Top Bar | Bottom Dock (+ Safe Area) | Score Stage Container | Pure VexFlow Score Area | Default Systems & Bars |
| --- | --- | --- | --- | --- | --- | --- |
| **13" iPad Portrait (Primary)** | `1024 × 1366` | `56px` (4.1%) | `84px` + `20px` = `104px` (7.6%) | `1206px` (**88.3%**) | `1124px` (**82.3%**) | **3–4 systems** (12–16 bars) |
| **13" iPad Landscape (Primary)** | `1366 × 1024` | `52px` (5.1%) | `78px` + `16px` = `94px` (9.2%) | `878px` (**85.7%**) | `824px` (**80.5%**) | **2–3 systems** (8–12 bars) |
| **13" iPad Stand Mode (Zen)** | `1024 × 1366` / `1366 × 1024` | `0px` (hidden) | `0px` (floating corner pill only) | **≥95.5%** | **≥91%** | Same as orientation |
| **11" iPad Portrait** | `834 × 1194` | `52px` (4.4%) | `80px` + `20px` = `100px` (8.4%) | `1042px` (**87.3%**) | `966px` (**80.9%**) | **3 systems** (12 bars) |
| **11" iPad Landscape** | `1194 × 834` | `48px` (5.8%) | `72px` + `16px` = `88px` (10.6%) | `698px` (**83.7%**) | `652px` (**78.2%–80%**) | **2 systems** (8 bars) |
| **Desktop / Studio Wide** | `1440 × 900` (min `1280×800`) | `52px` (5.8%) | `76px` (8.4%) | `772px` (**85.8%**) | `720px` (**80.0%–82%**) | **2–3 systems** (8–12 bars), max-width `1240px` |
| **Compact / Mobile / Split View** | `< 768px` (e.g. `390×844`) | `48px` | `72px` + safe area | `≥80%` | Scaled cleanly via `viewBox` | **2 systems** (8 bars) or user preset |

> **Engineering Invariant:** The VexFlow container is measured via `ResizeObserver`. The renderer computes `svgWidth`, `svgHeight`, `barsPerSystem`, and `staveSpacing` dynamically from the live container rect so that **all systems fit 100% inside the Score Stage without vertical clipping, horizontal overflow, or scrollbar appearance**.

### 2.2 HTML Viewport, Touch & Anti-Zoom Rules
Required in `index.html` and global `src/index.css`:

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="default" />
<meta name="theme-color" content="#F2EDE2" />
```

```css
html, body, #root {
  height: 100dvh;
  width: 100%;
  overflow: hidden;
  overscroll-behavior: none;
  -webkit-text-size-adjust: 100%;
  touch-action: manipulation; /* Eliminates 300ms delay & accidental double-tap zoom */
}

.stand-shell {
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
  padding-left: env(safe-area-inset-left);
  padding-right: env(safe-area-inset-right);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

/* Re-enable selection inside drawers/bars with editable prompts or JSON */
.selectable-text, input, textarea {
  user-select: text;
  -webkit-user-select: text;
}
```

- **Zero Hover-Only Controls:** Every control must be discoverable and operable by touch alone. Hover styles must be wrapped in `@media (hover: hover)` so iPadOS never produces sticky hover artifacts.
- **Touch Target Floors:**
  - Secondary icon buttons (top bar, quick-steer popover trigger): **minimum `44 × 44px`** (prefer `48 × 48px` on iPad).
  - Adaptive rating pills (`Easy / Solid / Stretch / Rough`): **minimum `52px` tall × `76–88px` wide**, separated by `8px` gap.
  - **Tap-to-Speak Mic Button (`Speak`):** **`56px` tall** (`min-width: 112px` pill on iPad/Desktop; `56 × 56px` circular pill on Compact), placed directly beside `Next Etude →` in the bottom-right bow-hand reach zone.
  - Primary CTA (**`Next Etude →`**): **`56–60px` tall × `≥160px` wide**, anchored at the **bottom-right** corner.

### 2.3 Bow-Hand Reach Ergonomics & Clean Dock Geometry
A violinist holds the instrument with the left hand/shoulder while the right (bow) hand naturally drops to the **bottom-right quadrant** of the music stand between etudes. Dropping Web Audio output leaves the dock serenely uncluttered, placing Rating, **Tap-to-Speak Voice Steer**, and **`Next Etude →`** together in the bow-hand reach zone.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ [C] Polo Style · Double Stops · Lv 5   [LH Recovery ×]   ••••  [★][⚙][✦][◷][Aa] │ 56px Top Bar
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│   Andante cantabile  ♩ = 72        Etude in D Major — Singing Thirds       │
│   "Keep 1st finger anchored on D as 3 crosses to 2 for singing legato."    │
│                                                                            │
│   ══════════════════════════════════════════════════════════════════════   │
│   ══════════════════════════════════════════════════════════════════════   │ ≥80% Viewport
│   ══════════════════════════════════════════════════════════════════════   │ Engraved VexFlow
│   ══════════════════════════════════════════════════════════════════════   │ Score Sheet
│                                                                            │
│         (floating Voice Transcript / Steer Confirmation / Undo Toast)      │
├────────────────────────────────────────────────────────────────────────────┤
│ [←] [⌨ Quick Steer]   │  [Easy][Solid][Stretch][Rough]  [🎙 Speak] [Next Etude →] │ 84px Bottom Dock
└────────────────────────────────────────────────────────────────────────────┘
  └─ Quiet Fallback ───┘   └─────────────── Bow-Hand Reach Zone ──────────────┘
```

- **Left-Hand Mirror Option:** Inside Stand Display Settings, a single toggle (`Mirror Dock for Left Hand`) swaps the Left and Right dock clusters for players who prefer tapping with their left hand.

### 2.4 1-Tap Adaptive Rating & Advance Flow
- **Default Mode — Instant 1-Tap Rate & Advance:**
  - Tapping `Easy`, `Solid`, `Stretch`, or `Rough` **immediately** logs the rating, updates the adaptive skill engine, and crossfades to the next freshly generated etude in `<150ms`.
  - A sleek, non-blocking **Post-Rate Toast** floats `12px` above the bottom dock for `5.0s` (auto-dismissing silently if ignored):
    - Copy: `Saved as "Stretch" · Note friction:` + 1-tap optional chips (`Intonation`, `Shift`, `Cross-Finger`, `Bowing`, `Tension`) + **`Undo`** button.
    - Tapping any friction chip attaches it retroactively to the just-completed etude and gently extends the toast timer by `2.5s`.
    - Tapping **`Undo`** reverts the adaptive rating update and restores the previous etude on the stand.
- **Optional Setting — Rate Only (Explicit Next):**
  - Toggleable in Stand Display Settings for players who want to rate, attach friction tags, or replay the same study before manually tapping **`Next Etude →`**.
- **Standalone `Next Etude →` CTA:** Always available at bottom-right. Tapping it without selecting a rating advances smoothly without distorting mastery scores.

### 2.5 Between-Etude Voice Steering (Tap-to-Speak Speech-to-Intent)
The player speaks to the stand **between etudes**—never while playing, so violin sound never triggers or pollutes speech recognition.

#### A. Strict Between-Etude Capture Model
- **Mic Completely OFF While Playing:** **Do NOT use always-on / continuous listening.** The microphone stays completely inactive during play (zero distraction, zero false triggers from violin resonance).
- **Single-Utterance Capture (`continuous = false`, `interimResults = true`):**
  1. Between etudes, the player taps the prominent **`[🎙 Speak]`** button beside `Next Etude →` (or presses `V` / `M`).
  2. Speak naturally—e.g. *"left hand is cramping!"* or *"that felt solid, give me Polo crossed-finger sixths next"*.
  3. Live interim transcript streams in real time inside a calm floating pill above the dock.
  4. On natural pause/silence, speech recognition **auto-stops**, the two-tier Steer Interpreter (`src/engine/steer.ts`) parses physical constraints / rating / musical focus, displays the instant steer confirmation pill, and **automatically applies the steer + generates the next etude** in one seamless turn!

#### B. Dock Controls for Voice & Quiet-Room Fallback
1. **Tap-to-Speak Pill (`[🎙 Speak]`, `56px` tall, directly beside `Next Etude →`):**
   - **Idle:** Warm elevated archival button with crisp mic icon (`strokeWidth={1.75}`) and clear `Speak` label (`56×56px` circular pill on Compact).
   - **Listening:** Soft pulsing terracotta halo (`--mic-listening-glow`), icon swaps to active waveform/stop, tapping again cancels cleanly without changing the current etude.
2. **Quiet-Room Quick-Steer Popover (`[⌨ Quick Steer]`, bottom-left, `48px` tall):**
   - Compact anchored popover for quiet spaces or browsers lacking Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
   - Contains:
     - Single-line text input: `Tell the stand what you need… e.g. "left hand cramping" or "lyrical Polo 6ths"` + `Apply →` submit.
     - **6 One-Tap Physical & Musical Steer Chips** (100% offline, zero API key required):
       - `Left hand tired → Bowing`
       - `Bow arm tired → Lyrical`
       - `More Polo double stops`
       - `More shifting`
       - `Gentle warm-up`
       - `Push harder`

#### C. Floating Live Transcript & Steer Confirmation Pill
Floats centered `12px` above the bottom dock (`z-index: 25`), translucent elevated glass, **zero layout shift**:

| State | Visual Treatment | Content Example |
| --- | --- | --- |
| **Listening (Ready)** | Warm terracotta mic pulse ring + subtle acoustic bars | `🎙 Listening… Say e.g. "left hand is cramping", "more Polo sixths", or "that felt solid"` · `[Cancel]` |
| **Interim Transcript** | Crisp italic live text updating as words arrive (`interimResults = true`) | `🎙 "that felt solid, give me Polo crossed-finger…"` |
| **Steer Applied (Confirmed)** | Soft sage/terracotta accent border, auto-dismisses after `5.5s` | `Heard: "left hand is cramping!" → Switching to Bow-Focused Conditioning (LH Recovery)` · `[Undo]` |
| **Command Applied (Nav/Rate)** | Compact pill, `3.0s` | `Heard: "next" → Fresh Kreutzer Etude` (or `Saved as "Solid" · Next Etude`) |
| **Mic Unavailable / Denied** | Calm amber notice, auto-opens Quick-Steer popover | `Voice capture unavailable in this browser — type or tap a quick steer below.` |

#### D. Active Steer Constraint Chip (Top Bar)
Whenever a physical recovery mode or voiced session constraint is active (e.g., `LH Recovery · Bow-Focused`, `Bow Arm Recovery · Cantabile`, `Polo Crossed-Finger Focus`), a refined, clearly legible **Active Steer Pill** appears in the Top Bar:
- Example: `LH Recovery · Bow-Focused [×]`
- Confirms the app remembers your physical state across subsequent `Next Etude →` taps.
- Tapping `[×]` (or speaking *"back to normal"* / *"clear steer"*) immediately restores `Auto Musical Mix`.

#### E. Supported Spoken Steer Intents (Offline Instant Parser + LLM Semantic Layer)
- **Physical / Ergonomic State:** *"left hand is cramping / tired / tense"* → `LH Recovery` (suppresses crossed-finger double stops, octaves, high shifts; serves Kreutzer bowing/string-crossing studies in 1st–3rd position); *"bow arm / right arm tired"* → `Bow Arm Recovery` (slow singing cantabile intonation/shifting); *"warm up / gentle"* → lowers difficulty & strain.
- **Combined Rating + Next-Study Request:** *"that felt solid, give me Polo crossed-finger sixths next"*, *"too hard, something gentler in G major"*.
- **Technique & Character:** *"more shifting"*, *"arpeggios"*, *"Polo double stops"*, *"crossed fingers"*, *"Kreutzer bowing"*, *"bariolage"*, *"D minor"*, *"something melodic / lyrical / playful"*.
- **Stand Actions:** *"next"*, *"previous"*, *"bookmark"*, *"back to auto"*.
- When a BYOK LLM (Gemini / OpenAI / Ollama) is connected, conversational or nuanced requests automatically route through the LLM Semantic Steer layer and update longitudinal player memory.

### 2.6 Bluetooth Page-Turner Pedals, Keyboard Shortcuts & Stand Mode

#### Bluetooth Foot-Pedal & Keyboard Bindings
Standard iPad page-turner pedals (AirTurn Duo/Quad, PageFlip Butterfly/Firefly, Donner) emit HID keyboard events. Global shortcuts are **strictly suppressed whenever focus is inside `<input>`, `<textarea>`, or `<select>`**:

| Action | Primary Key / Pedal | Alternate Keys | Visual Confirmation |
| --- | --- | --- | --- |
| **Next Etude** | `ArrowRight` / `PageDown` | `Space`, `Enter` | Smooth `160ms` page crossfade |
| **Previous Etude** (session back) | `ArrowLeft` / `PageUp` | `Backspace` | Subtle reverse crossfade from history |
| **Tap-to-Speak Voice Steer** | `v` | `m` | Starts/cancels single-utterance capture |
| **Quick-Steer Popover** | `/` | `k` | Opens & focuses text/chip steer popover |
| **Quick Rate (+ Advance)** | `1` Easy · `2` Solid · `3` Stretch · `4` Rough | — | Triggers floating Undo/Friction toast |
| **Toggle Full-Screen Stand Mode** | `f` | `Escape` (exits Stand Mode or closes drawer/popover) | Collapses/restores top & bottom chrome |

#### Full-Screen "Stand Mode" (Zen Page)
- Entered via the Stand Mode button in Display Settings, top-bar expand icon, or `f` key. Attempts `document.documentElement.requestFullscreen()` where supported, falling back smoothly to CSS chrome-collapse on iPadOS Safari.
- **Layout:** Top bar and full bottom dock smoothly collapse; Score Card expands to **≥95% of the viewport**.
- **Controls in Stand Mode:**
  - **Edge Tap Zones:** Right `10%` screen edge advances to Next Etude; Left `8%` edge returns to Previous Etude (subtle edge ripple on tap only).
  - **Compact Floating Corner Pill** (bottom-right, frosted glass, auto-dims to `0.45` opacity after `4s` of inactivity and brightens to `1.0` on tap or while mic is listening): `[🎙] [Rate ▾] [Next →] [Exit]`.

### 2.7 Viewport & Layout Density Presets ("Other Options Available")
Selectable in 1 tap inside the Stand Display Popover, persisted in `localStorage`:

| Preset ID | Label | Target Behavior |
| --- | --- | --- |
| `auto` | **Auto (Recommended)** | Selects optimal geometry from live viewport dimensions (`ipad13-portrait` if `h > w && w >= 768`, `ipad13-landscape` if `w >= h && w >= 1024`, `desktop-wide` if `w >= 1280 && hover`, `compact` if `w < 768`). |
| `ipad13-portrait` | **13" iPad Portrait** | 3–4 systems (12–16 bars), generous `120–136px` system spacing, `4` bars/system in 4/4 & 3/4 (`3` bars/system for dense 16th-note Kreutzer runs). |
| `ipad13-landscape` | **13" iPad Landscape** | 2–3 wide systems (8–12 bars), `4` bars/system, generous horizontal beat spacing for fast sight-reading at `1m` distance. |
| `desktop-wide` | **Desktop Wide** | Centered score canvas (`max-width: 1240px`), 2–3 balanced systems, subtle desktop shortcut tooltips on hover. |
| `compact` | **Compact / 11" & Mobile** | 2 systems (8 bars) or higher stave zoom, compact mic icon button so Rating Strip and `Next Etude →` remain full-height and collision-free. |

Plus **Notation Scale**: `Comfort (92%)` · `Standard (100%)` · `Large Print (112%)` — always bounded against the live `ResizeObserver` rect so zero scrolling ever occurs.

---

## 3. Information Architecture & Progressive Disclosure

### 3.1 Main Stand View (Always Calm, Zero Clutter)

#### A. Ultra-Slim Top Bar (`52–56px`)
- **Left Group (Identity & Context):**
  - Minimalist brand emblem (editorial serif `C` / subtle f-hole mark).
  - **Skill & Style Context Pill:** e.g. `Polo Style · Double Stops` (tappable to open Workout Mix drawer) + `D Major · Lv 5` (`tabular-nums`).
  - **Active Steer Pill** (only visible when a physical recovery or voice steer constraint is active, e.g. `LH Recovery · Bow-Focused [×]`).
  - **AI Provenance Chip** (only when LLM-composed): `✦ AI Composed`.
- **Center-Right Group (Quiet Session Rhythm — hidden `<768px`):**
  - **Session Progress Dots:** 6–8 subtle `6px` dots representing today's completed studies + elapsed session time (`14m`). Clicking opens History.
- **Right Group (Clean Tactile Icon Triggers, each `≥44×44px`):**
  1. **Bookmark Current Etude** (`Bookmark` icon — 1-tap toggle, fills warm terracotta when saved).
  2. **Workout Mix & Skill Radar** (`Compass` / `SlidersHorizontal` icon — subtle active dot when a manual Focus mode is selected).
  3. **AI Composer & Learning** (`Sparkles` icon — subtle sage dot when BYOK LLM provider is configured).
  4. **History & Favorites** (`Clock` / `Library` icon).
  5. **Stand Display Settings** (`Sun` / `Type` icon — opens anchored live-preview popover).

#### B. Center Hero — Engraved Archival Score Card
- Occupies the full remaining flex region (`flex: 1; min-height: 0;`) with balanced outer frame padding (`12px` on 13" iPad, `16px` on Desktop, `6px` on Mobile).
- **In-Paper Urtext Header** (`42–50px` single clean band inside top of the score sheet):
  - **Left:** Expressive tempo & character mark in italic editorial serif + metronome indication: e.g., *Andante cantabile* `♩ = 72`.
  - **Center:** Musical Etude Title in editorial serif (`22–24px`, semibold): e.g., `Etude in D Major — Singing Thirds`.
  - **Right:** Clean open conservatory margin (or subtle `Prev ←` ghost trigger on hover/touch when session history exists).
- **Optional 1-Line Musical & Technical Focus Cue** (`24–28px`, directly beneath the Urtext header, toggleable in Display Settings):
  - Warm muted italic serif: e.g., *"Keep 1st finger anchored on the D string as 3 crosses to 2 — listen for ringing sympathy on open A."*
  - When composed by the LLM (or shaped by a voice steer), the concise 1-sentence coaching note displays cleanly here.
- **VexFlow SVG Canvas:**
  - Crisp engraving margins (`24–36px` horizontal, `12–20px` vertical).
  - **Instant Overlay Toggles** (live re-render without regenerating the study): `Fingerings`, `Bowings`, `Position Hints`, `Musical Cue`.
- **AI Composing Loading State:**
  - Local algorithmic etudes render in `<15ms` (instant crossfade).
  - During an on-demand AI generation call (`1–4s`), the previous score softly dims (`opacity: 0.55`) with a refined floating conservatory pill centered over the sheet (`✦ Composing a lyrical Polo study in A minor…` + `Cancel`)—never a jarring blank screen.

#### C. Bottom Tactile Action Dock (`78–84px` + safe area)
- **Left Cluster — Navigation & Quiet-Room Steer Fallback:**
  1. **Previous Etude Button (`48×48px`, subtle ghost):** `[←]` returns to prior study in session history (hidden on `<768px` where swipe/History suffices).
  2. **Quick-Steer Popover Button (`48px` tall):** `[⌨ Quick Steer]` opens the compact popover with text input + 6 one-tap physical/musical steer chips.
- **Right Cluster — Bow-Hand Between-Etude Flow:**
  1. **4-State Adaptive Rating Strip** (`52px` tall segmented pills): `Easy` · `Solid` · `Stretch` · `Rough`.
  2. **Tap-to-Speak Voice Steer Button (`56px` tall, `min-width: 112px`):** `[🎙 Speak]` — single-utterance between-etude capture (`continuous = false`, `interimResults = true`); mic stays completely OFF while playing.
  3. **Primary CTA Button (`56–60px` tall, `min-width: 160px`):** **`Next Etude →`** in rich Luthier Burgundy (`var(--accent-primary)`).

---

### 3.2 Secondary Drawers & Popovers (Progressive Disclosure)

All drawers slide smoothly from the right (`440px` wide on 13" iPad & Desktop, full-width sheet on Mobile) over a soft dimmed backdrop (`rgba(20, 18, 16, 0.32)` + `backdrop-filter: blur(4px)`). Dismiss via backdrop tap, `Esc`, or `×`.

#### Drawer 1: Workout Mix & Skill Radar
- **Header:** `Practice Focus & Progress`
- **Section A — Auto Musical Mix (Default Hero Card):**
  - Prominent active card: **Auto Musical Mix (Recommended)** — *"Balances Kreutzer bowing & agility with Polo double stops and shifting, weaving in left-hand recovery automatically."*
- **Section B — Physical State & Active Steer Override:**
  - 3 tactile state pills mirrored with Voice Steering: `Fresh (Full Mix)` · `LH Recovery (Bow-Focused)` · `Bow Arm Recovery (Lyrical)`.
  - Shows any active voice-steered constraint with a 1-tap `Reset to Auto` button.
- **Section C — Quick Musical Focus Presets (2-column grid):**
  1. `Auto Musical Mix` — *Balanced Kreutzer & Polo rotation*
  2. `Polo Cantabile Double Stops` — *Singing 3rds, 6ths, octaves & voice leading*
  3. `Polo Crossed-Finger Mastery` — *3→2 & 2→1 finger crossings, anchor prep*
  4. `Kreutzer Bowing & Crossings` — *Détaché, martelé, bariolage & slur patterns*
  5. `Fluid Shifting & Arpeggios` — *Positions I–V, guide shifts & broken chords*
  6. `Gentle Returning Warm-Up` — *Open resonances, friendly keys, low hand strain*
- **Section D — Adaptive Skill Radar & Mastery Bars:**
  - Clean **6-axis SVG Skill Radar** + horizontal mastery bars across the Kreutzer & Polo domains (`Shifting`, `Arpeggios`, `Double Stops`, `Crossed-Finger DS`, `Bowing & Crossings`, `Left-Hand Agility`), showing adaptive Level (`1.0–10.0`), recent trajectory arrow (`↗` / `→` / `↘`), and a gentle **Level Comfort Nudge** (`Auto` · `Ease −1` · `Push +1` or direct `Lv 1–10` slider).

#### Drawer 2: AI Composer & Learning
- **Header:** `AI Composer & Adaptive Memory`
- **Tabs:** `Compose` · `Provider & Keys` · `Copy / Paste (No Key)`
- **Tab 1 — Compose & Live Player Memory:**
  - **Natural-Language Request Box:** *"Ask for a specific musical feel, key, or physical note — e.g., 'A lyrical Polo-style study in E minor with smooth 3rds and gentle 3rd-position shifts'..."* (also includes a mic button inside the textarea to dictate a longer request).
  - **1-Tap Inspiration Chips:** `Lyrical Polo 6ths in G`, `Kreutzer #2 Martelé Spark`, `Expressive Shifting Aria`, `Warm-Up Arpeggio Flow`, `Playful Bariolage in D`.
  - **Primary CTA:** **`✦ Compose Etude`** (with helpful link to Provider setup or Copy/Paste tab if no key is configured).
  - **How the App Learns About You (Transparent Memory Card):**
    - Plain-English summary of longitudinal adaptation: current level sweet spot, recurring friction tags, recent voice-steered physical patterns (e.g., *"Noted left-hand fatigue during extended 6ths; pacing double-stop streaks gently"*), and recent streak.
    - Expandable **`View Live Distilled Profile sent to AI`** preview showing the exact compact JSON/context sent to the model.
- **Tab 2 — Provider & Keys (BYOK, Local-First):**
  - Provider picker: `Gemini` · `OpenAI` · `Local Ollama`
  - Fields: API Key (masked + toggle), Model name (`gemini-2.5-flash`, `gpt-4o-mini`, `llama3.1`), Base URL for Ollama/OpenAI-compatible endpoints (`http://localhost:11434/v1`).
  - Privacy badge: *"Keys stay strictly in this browser's localStorage. Requests go directly from your device to your chosen provider."*
  - Actions: `Test Connection` + `Save Settings`.
- **Tab 3 — Copy Prompt / Paste JSON (Zero-API-Key Mode):**
  - **Step 1:** **`Copy Complete Prompt`** (copies pedagogical rules + live distilled Player Profile + optional musical request; confirms `Copied ✓`).
  - **Step 2:** Monospace textarea (`Paste returned Etude JSON here…`) + **`Validate & Place on Stand`** (runs through the Violin Biomechanical Validator + Auto-Repairer and renders immediately).
- **Footer — Data Portability:** `Export Profile JSON` · `Import Backup` · `Reset Memory` (2-step confirmation).

#### Drawer 3: History & Saved Favorites
- **Header:** `Session & Saved Etudes`
- **Segmented Tabs:** `Recent` · `Saved ★`
- **List Cards:** Etude title, style badge (`Kreutzer` / `Polo` / `AI`), key, level, rating badge, friction tags, 1-tap bookmark toggle, and 1-tap `Open on Stand`.

#### Popover 4: Stand Display & Ergonomics (Anchored to Top-Right Trigger)
Compact `316px` frosted popover allowing live preview against the visible score:
1. **Reading Theme** (3 swatch tiles): `Sheet` (Cream) · `Stage` (Dark) · `Crisp` (White)
2. **Layout Preset:** `Auto` · `13" Portrait` · `13" Landscape` · `Desktop` · `Compact`
3. **Notation Scale:** `92%` · `100%` · `112%`
4. **Notation Overlays** (toggles): `Fingerings`, `Bowings`, `Position Hints`, `Musical Cue`
5. **Stand Ergonomics:**
   - `1-Tap Rate & Advance` toggle (On by default)
   - `Mirror Dock (Left Hand)` toggle (Off by default)
   - Full-width button: **`Enter Full-Screen Stand Mode`** (`f`)
   - Footer cheat-sheet: `Pedal / Keys: ← Prev · → / Space Next · V/M Speak · 1–4 Rate`

---

## 4. Visual Design System & Token Specification

### 4.1 Color Tokens (CSS Custom Properties)
Set via `data-theme="sheet" | "stage" | "crisp"` on `<html>` (default: `sheet`). All score ink pairings achieve **≥15:1 contrast** for crisp stand-distance reading (`80–100cm`).

| Token | `sheet` (Default Warm Archival) | `stage` (Low-Light Dark) | `crisp` (Print High-Contrast) | Usage |
| --- | --- | --- | --- | --- |
| `--bg-shell` | `#F2EDE2` | `#1C1A17` | `#F3F3F1` | Top bar, bottom dock, outer margin |
| `--bg-paper` | `#FAF7F0` | `#141311` | `#FFFFFF` | Engraved VexFlow score surface |
| `--bg-elevated` | `#FFFDF8` | `#24211D` | `#FFFFFF` | Drawers, popovers, pills, toasts |
| `--bg-subtle` | `#E9E2D3` | `#2C2823` | `#E8E8E5` | Segmented tracks, inactive chips |
| `--ink-primary` | `#1A1816` | `#EFEAE0` | `#0A0A0A` | VexFlow notation ink, titles |
| `--ink-secondary` | `#575148` | `#B5ACA0` | `#3D3D3A` | Subtitles, tempo cues, labels |
| `--ink-muted` | `#847B6E` | `#857C70` | `#6B6B66` | Captions, placeholders, dots |
| `--border-subtle` | `rgba(26, 24, 22, 0.10)` | `rgba(239, 234, 224, 0.11)` | `rgba(10, 10, 10, 0.14)` | Card hairlines, dividers |
| `--border-strong` | `rgba(26, 24, 22, 0.20)` | `rgba(239, 234, 224, 0.22)` | `rgba(10, 10, 10, 0.28)` | Button outlines, focused inputs |
| `--accent-primary` | `#8C3B2B` | `#D48063` | `#7A281A` | Primary CTA (`Next Etude`), active states (Luthier Varnish) |
| `--accent-primary-hover` | `#732E20` | `#E09175` | `#5F1D12` | Hover/active state |
| `--accent-primary-ink` | `#FAF7F0` | `#141311` | `#FFFFFF` | Text on primary CTA |
| `--accent-soft` | `rgba(140, 59, 43, 0.11)` | `rgba(212, 128, 99, 0.16)` | `rgba(122, 40, 26, 0.10)` | Active focus badge, steer chip bg |
| `--mic-listening` | `#B83B2A` | `#E87161` | `#A82414` | Active microphone listening ring & live dot |
| `--mic-listening-glow` | `rgba(184, 59, 42, 0.22)` | `rgba(232, 113, 97, 0.26)` | `rgba(168, 36, 20, 0.20)` | Soft acoustic pulse ring while listening |
| `--steer-confirm` | `#2F6F4E` | `#6BB58B` | `#235C3E` | Confirmed voice-steer pill accent |
| `--rate-easy` | `#2F6F4E` | `#6BB58B` | `#235C3E` | `Easy` pill accent |
| `--rate-solid` | `#3B627E` | `#7AA8C9` | `#2A4E69` | `Solid` pill accent |
| `--rate-stretch` | `#A6681F` | `#DBA159` | `#8F5612` | `Stretch` pill accent |
| `--rate-rough` | `#A33B3B` | `#DC7878` | `#8F2929` | `Rough` pill accent |
| `--shadow-paper` | `0 1px 3px rgba(26,24,22,0.06), 0 8px 24px rgba(26,24,22,0.05)` | `0 1px 2px rgba(0,0,0,0.4), 0 12px 28px rgba(0,0,0,0.35)` | `0 1px 3px rgba(0,0,0,0.08)` | Score sheet elevation |

> **VexFlow Ink Sync:** On theme switch, the VexFlow SVG renderer inherits `--ink-primary` so all staves, stems, noteheads, slurs, bowings, and fingerings invert cleanly with zero flicker.

### 4.2 Typography Pairing & Scale
Google Fonts load progressively with carefully matched system fallbacks so offline `vite-plugin-singlefile` usage remains editorial and crisp:

- **Editorial Serif (`--font-serif`):** `'Cormorant Garamond', 'Baskerville', 'Georgia', serif` — Etude Titles, Expressive Tempo Marks (*Andante cantabile*), Musical Focus Cues.
- **UI Geometric Sans (`--font-sans`):** `'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif` — Controls, rating pills, steer feedback, drawer UI.
- **Tabular Monospace (`--font-mono`):** `'JetBrains Mono', ui-monospace, 'SF Mono', monospace` with `font-variant-numeric: tabular-nums` — Level numbers, BPM tempo marks, session timer, JSON paste box.

| Role | Font | Size (13" iPad / Desktop) | Weight | Line Height / Tracking |
| --- | --- | --- | --- | --- |
| Engraved Etude Title | Serif | `22–24px` (`18px` compact) | `600` | `1.15` / `-0.01em` |
| Tempo & Character Mark | Serif Italic | `15–16px` | `500` | `1.2` |
| Musical Focus Cue | Serif Italic | `14–15px` | `400` | `1.3` |
| Top Bar Metadata Chips | Sans | `13px` | `500` | `1.2` / `0.01em` |
| Dock Primary CTA (`Next Etude →`) | Sans | `16px` | `600` | `1.0` |
| Dock Rating & Mic Pills | Sans | `14–15px` | `500` | `1.0` |
| Voice Live Transcript | Serif Italic | `15–16px` | `500` | `1.25` |
| Level / Timer Numerals | Mono | `14px` | `500` | `tabular-nums` |
| Drawer Section Heading | Sans | `12px` uppercase | `600` | `0.08em` tracking |

### 4.3 Spacing, Radii, Elevation & Iconography
- **Spacing Scale:** `4 / 8 / 12 / 16 / 20 / 24 / 32px` (4px base grid).
- **Border Radii:**
  - Score Paper Card: `14px` (`0px` in Full-Screen Stand Mode).
  - Primary CTA & Rating Dock Group: `12px` (inner pills `10px`).
  - Voice Steer Pill & Quick-Steer Input: `12px` (or full pill `9999px` for floating toasts & status chips).
  - Slide-Over Drawers: `16px` left corners (`0px` flush right).
- **Icons:** `lucide-react` at `18–20px`, `strokeWidth={1.75}`.
- **Z-Index Layers:**
  - `0`: Engraved VexFlow SVG
  - `10`: Top bar & Bottom dock
  - `20`: Floating Post-Rate Undo/Friction Toast & Stand Mode corner pill
  - `25`: Floating Voice Transcript / Steer Confirmation Pill & Quick-Steer Bar
  - `30`: Anchored Display Settings Popover
  - `40`: Slide-over Drawers + backdrop blur

### 4.4 Micro-Interaction & Motion Specifications
Respect `@media (prefers-reduced-motion: reduce)` by replacing translations/pulses with calm static or opacity transitions.

- **Page-Turn Etude Crossfade:** `160ms cubic-bezier(0.22, 1, 0.36, 1)` — outgoing score fades (`opacity 1 → 0.3`, `translateX(-8px)`), incoming score settles (`opacity 0 → 1`, `translateX(8px → 0)`).
- **Tactile Button Press:** `80ms ease-out`, `transform: scale(0.97)` on `:active`.
- **Voice Listening Ring:** Calm, slow `1.6s ease-in-out infinite` outer halo pulse (`--mic-listening-glow`, `scale 1.0 → 1.18`, `opacity 0.7 → 0`)—reassuring and organic, never frantic.
- **Drawer Entrance:** `240ms cubic-bezier(0.22, 1, 0.36, 1)` slide from right; backdrop fades `180ms`.
- **Floating Toast / Steer Pill:** Springs up `180ms` from `8px` below anchor, auto-dismisses cleanly (`5.0s` for Undo toast, `5.5s` for Steer confirmation), pauses timer while user interacts.

---

## 5. UX Audit & Verification Checklist

Run this audit across real rendered viewports (Playwright headless browser / device emulation) before release.

### 5.1 13" iPad Portrait (`1024 × 1366`) — Primary Target
- [ ] **Zero Vertical Scroll:** `document.documentElement.scrollHeight <= window.innerHeight` and Score Card has `scrollHeight <= clientHeight`.
- [ ] **≥80% Score Budget:** Score Stage container occupies `≥86%` of viewport height; pure VexFlow engraved SVG area occupies `≥80%` of viewport height.
- [ ] **3–4 Clean Systems:** A 12-bar or 16-bar etude renders in 3–4 systems with zero clipped accidentals, double-stop stacked fingerings, slurs, or bowings.
- [ ] **Bow-Hand & Tap-to-Speak Ergonomics:** `Next Etude →` (`≥56px` tall, `≥160px` wide) and `[🎙 Speak]` (`≥56px` tall) sit together in the bottom-right bow-hand reach zone; rating pills are `≥52px` tall with `≥8px` gap.
- [ ] **Zero Audio Output Clutter:** No Play, Metronome, Drone, or synth playback buttons appear anywhere in the UI.
- [ ] **No Accidental Zoom / Selection:** `touch-action: manipulation` applied; double-tapping controls or score does not zoom or highlight SVG text.

### 5.2 13" iPad Landscape (`1366 × 1024`) — Primary Target
- [ ] **Zero Vertical Scroll:** `scrollHeight <= innerHeight`, zero horizontal overflow.
- [ ] **≥80% Score Budget:** Compact top bar (`≤52px`) and bottom dock (`≤80px` excl. safe area) leave `≥85%` for the Score Stage.
- [ ] **2–3 Wide Systems:** Systems expand cleanly to full paper width without cramped 16th-note beams or colliding annotations.
- [ ] **Stand Mode:** Pressing `f` or tapping Stand Mode collapses top/bottom chrome, expanding score to `≥95%` height with floating `[🎙] [Rate ▾] [Next →] [Exit]` corner pill functional.

### 5.3 11" iPad (`834 × 1194`), Desktop (`1440 × 900`), & Compact (`390 × 844`)
- [ ] **Desktop (`1440 × 900`):** Score centers cleanly (`max-width: 1240px`), single-row dock alignment, keyboard shortcuts (`ArrowRight`, `ArrowLeft`, `Space`, `v`, `m`, `/`, `1–4`, `f`, `Esc`) work reliably.
- [ ] **11" iPad (`834 × 1194`):** Zero wrapping collision in the bottom dock; Quick-Steer, Rating Strip, `Speak`, and `Next Etude →` fit harmoniously with all targets `≥44px`.
- [ ] **Compact (`390 × 844`):** `Speak` gracefully compacts to a `56×56px` circular mic button beside `Next Etude →`, while Quick-Steer and Rating Strip remain accessible and VexFlow score stays legible with zero horizontal clip.
- [ ] **Preset Switcher:** Switching between `Auto`, `13" Portrait`, `13" Landscape`, `Desktop Wide`, and `Compact` reflows layout cleanly without breaking SVG bounds.

### 5.4 Between-Etude Voice Steering, Themes, Foot-Pedals & Conservatory Vibe
- [ ] **Tap-to-Speak (`continuous = false`, `interimResults = true`) + Fallback:** Mic stays completely OFF by default while playing. Tapping `[🎙 Speak]` (or pressing `V`/`M`) captures a single utterance when Web Speech API exists, OR cleanly opens the Quick-Steer popover with a helpful notice when mic/API is unavailable in headless/unsupported browsers.
- [ ] **Physical Constraint End-to-End Flow:** Entering or speaking `"left hand is cramping!"` displays the Steer Confirmation Pill (`Heard: "left hand is cramping!" → Switching to Bow-Focused Conditioning (LH Recovery)`), shows the dismissible `LH Recovery` chip in the top bar, and immediately generates a low-LH-strain Kreutzer bow-focused study!
- [ ] **Active Steer Clear & Undo:** Clicking `[×]` on the active steer chip (or `Undo` on the confirmation pill) cleanly reverts to `Auto Musical Mix`.
- [ ] **3 Reading Themes:** `Sheet` (`#FAF7F0` / `#1A1816`), `Stage Dark` (`#141311` / `#EFEAE0`), and `Print Crisp` (`#FFFFFF` / `#0A0A0A`) switch instantaneously, re-coloring both UI chrome and VexFlow SVG ink with zero invisible elements.
- [ ] **1-Tap Rate & Advance + Undo:** Tapping `Stretch` immediately loads a fresh etude AND shows the floating Undo + Friction Tag toast; clicking a friction tag attaches it; clicking `Undo` restores the prior etude cleanly.
- [ ] **Foot-Pedal Input Safety:** `ArrowRight`, `PageDown`, `Space`, `v`, and `m` work on the stand and are **completely suppressed** while typing inside Quick-Steer, AI Composer prompt, or API key fields.
- [ ] **Drawers & Zero-Key AI Flow:** Workout Mix drawer shows Kreutzer/Polo focus modes, Physical State pills & 6-axis Skill Radar; AI Composer drawer shows transparent distilled player profile, BYOK provider config, and working Copy Prompt / Paste JSON workflow.
- [ ] **Conservatory Copy Audit:** Zero sterile Ševčík/telemetry jargon on the stand; etude titles and cues read warmly in melodic Kreutzer & Polo conservatory style.
