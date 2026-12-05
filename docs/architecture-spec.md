# Generative Violin Etudes — Technical Architecture Specification

**Owner:** AI Systems & VexFlow Technical Architect  
**Status:** Wave 1 Spec (Updated: Kreutzer & Polo Melodic Workouts, 13" iPad Responsive Engraving, Zero Audio Output, Between-Etude Voice Steering)  
**Target Stack:** React 18+ · TypeScript · Vite · Tailwind CSS · VexFlow 4.x · Web Speech API (Input Only) · Vitest · `vite-plugin-singlefile`

---

## 1. On-Demand LLM Generation, Voice Steering & Long-Term Adaptation

This section directly answers the user's core question—*Can the app connect to an LLM on demand, take conversational voice steer between etudes, learn from practice, and adapt over time?*—and specifies the exact architecture we will build.

### 1.1 Why Pure-LLM Raw VexFlow Fails (and the Hybrid Solution)

Asking an LLM to emit raw VexFlow JavaScript, MusicXML, or ABC notation directly breaks reliably in practice for four reasons:

1. **API & Syntax Drift:** Models routinely confuse VexFlow 3 vs. VexFlow 4 APIs (e.g., deprecated `addAccidental()` vs. `addModifier(new Accidental(...))`) or emit invalid duration tokens.
2. **Rhythmic Tick Crashes:** VexFlow's `Voice` strictly enforces exact measure tick totals. One missing dot or extra sixteenth note throws a fatal `IncompleteVoice` / `TooManyTicks` exception.
3. **Violin Biomechanical Hallucinations:** LLMs do not simulate a 4-string violin fingerboard natively. Left unconstrained, they generate unplayable double stops (two simultaneous notes on the same string, non-adjacent strings like G+A, duplicate non-barre fingers, impossible hand stretches, or incoherent crossed-finger leaps).
4. **Viewport Overflow & Broken Reflow:** LLMs cannot compute engraving widths or reflow systems across 13" iPad Portrait vs. Landscape viewports without clipping or vertical scrolling.

#### The Hybrid Solution: Three-Layer Pipeline + Voice Steering Loop

We separate **melodic musical composition** from **biomechanical safety** and **responsive engraving**, with a dedicated **between-etude voice steering loop**:

```mermaid
flowchart LR
    VS["Tap-to-Speak Between Etudes (Web Speech API / Text)"] --> ST["Two-Tier Steer Interpreter (Offline NLU + LLM)"]
    ST --> SC["Active SessionSteer + Feedback Update"]
    SC --> P["Player Profile + Distilled Memory + Request"]
    P --> E{"Generation Engine"}
    E -- "Instant Offline (<15ms)" --> A["Engine A: Melodic Kreutzer & Polo Composer"]
    E -- "BYOK Live API or Copy/Paste" --> B["Engine B: On-Demand LLM Composer & Coach"]
    A --> IR["Canonical Violin Etude IR (JSON)"]
    B --> IR
    IR --> V["Deterministic Violin Validator & Auto-Repairer"]
    V -- "Guaranteed Playable + Exact Beats" --> R["VexFlow 4.x Viewport-Aware SVG Engraver"]
    R --> FB["1-Tap Rating & Friction Tags"]
    FB --> M["Local Mastery Store & Memory Distiller"]
    M --> P
```

- **Canonical Violin Etude IR (JSON):** Typed intermediate representation capturing pitch, string, finger, position, shift type, bowing, slurs, articulations, dynamics, harmonic progression, and coaching cues—completely decoupled from system/line layout.
- **Deterministic Validator & Auto-Repairer:** Verifies and repairs measure beat sums, violin string/range constraints, adjacent-string double stops, finger-span limits, crossed-finger legality, and slur indices before rendering.
- **VexFlow 4.x Viewport-Aware SVG Engraver:** Pure deterministic engraving engine that dynamically reflows measures into optimal systems for **13" iPad Portrait**, **13" iPad Landscape**, **Desktop**, and **Compact** screens with zero scrolling.

> **Zero Audio Output, First-Class Between-Etude Voice Input:** By explicit user preference (*"No web audio btw, I know how to play"* and *"I will talk to it between etudes"*), the app has **zero audio output** (no violin synth, no metronome, no drone, no playhead) and keeps the microphone **completely OFF while playing**. Between etudes, a single tap on the calm mic button captures one natural spoken steer utterance, auto-stops on silence, updates session constraints, and serves the next tailored etude.

---

### 1.2 Two-Engine Generation Architecture (Melodic Kreutzer & Polo DNA)

Both engines follow a strict musical rule: **every etude is a melodic, harmonically driven, fun miniature workout in the spirit of Rodolphe Kreutzer (*42 Études*) and Enrico Polo (*30 Studies in Double Stops, Op. 30*)—NEVER dry, mechanical Ševčík finger-treadmill patterns and NEVER sprawling multi-page Rode concert caprices.**

#### Engine A: Instant Local Algorithmic Composer (`<15 ms`, Offline, Zero Cost)

Engine A makes the 1-tap **"Next Etude"** loop instantaneous on an iPad music stand offline with zero API cost:

- **Seeded PRNG (`mulberry32`):** Every study has a deterministic `seed` so favorite workouts can be bookmarked and reproduced identically.
- **Harmonic-First Architecture:** Every etude is built on a genuine 8-, 12-, or 16-bar tonal chord progression appropriate to the key and level (e.g., baroque/classical Kreutzer sequences `I–vi–ii6–V7–I`, circle-of-fifths chains, minor-key `i–iv–VII–III–VI–ii°6–V7–i`, expressive Neapolitan/diminished-7th color shifts) ending on a satisfying authentic cadence with rhythmic resolution.
- **Melodic Motivic Development (No Mechanical Treadmills):** A 1–2 bar melodic/bowing motif is transformed across the harmonic trajectory via diatonic sequences, inversion, contour arching (clear phrase climax around bar 60–75%), and cadential rounding:
  - **Kreutzer Shifting Workouts:** Expressive melodic lines bridging positions I–VII with purposeful same-finger, old-finger, new-finger, and leap shifts plus guide-finger cues.
  - **Kreutzer Arpeggio & Broken-Chord Studies:** Sweeping harmonic arpeggios (triads, dominant 7ths, diminished 7ths across 2–4 strings) with clear upper-voice melodic contour (à la Kreutzer #7/#13).
  - **Enrico Polo Double-Stop Workouts:** Cantabile, melodically voiced 3rds, 6ths, octaves, and 10ths where both upper and lower lines exhibit genuine two-part voice leading.
  - **Enrico Polo Crossed-Finger Double-Stop Drills:** Musical contrapuntal passages specifically exercising smooth finger crossings (`1-3 -> 2-4 -> 1-3`, anchor-finger preparation, adjacent-string finger swaps) embedded inside real tonal cadences rather than sterile chromatic blocks.
  - **Kreutzer Bowing Workouts:** Melodic 8th/16th-note cells (à la Kreutzer #2/#8) paired with engaging bowing patterns (détaché, martelé, spiccato, hooked staccato, `2+2`, `3+1`, `1+3`, `4`-note slurs, bariolage) and dynamic phrasing.
  - **Melodic Agility & Trill Conditioning:** Graceful neighbor-tone, trill, and extension studies shaped into lyrical phrases.

#### Engine B: On-Demand LLM Composer & Coach (Live BYOK Plug-in + Zero-Key Workflow)

Engine B connects directly to frontier or local models whenever the violinist wants extra melodic freshness, custom thematic workouts (e.g., *"Melodic Polo-style G minor study combining singing 6ths with crossed-finger transitions in 1st–3rd position"*), or personalized musical coaching notes.

##### Supported Providers (Direct Browser BYOK)

| Provider | Endpoint & Wire Format | Structured Output Mechanism | Browser / iPad CORS Notes |
| --- | --- | --- | --- |
| **Google Gemini** | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={apiKey}` (default `gemini-2.5-flash`, optional `gemini-2.5-pro`) | `generationConfig: { responseMimeType: "application/json", responseSchema }` | Direct browser/Safari/iPad CORS works natively with zero proxy. |
| **OpenAI & OpenAI-Compatible** (incl. **Ollama** & **LM Studio**) | `POST {baseUrl}/chat/completions` (`https://api.openai.com/v1`, `http://localhost:11434/v1`, `http://localhost:1234/v1`) | `response_format: { type: "json_object" }` + strict IR schema in system prompt | OpenAI works directly; local Ollama requires `OLLAMA_ORIGINS="*"` (documented in AI Drawer). |
| **Anthropic Claude** | `POST https://api.anthropic.com/v1/messages` (e.g., `claude-sonnet-4-20250514`) | Strict JSON system prompt + assistant prefill `"{"` | Sends `anthropic-dangerous-direct-browser-access: true`; optional custom proxy URL field supported. |

##### Live LLM Pipeline & Musicality Prompting

1. **Context Assembly:** Calls `buildPlayerMemoryBrief(profile)` (~250–350 tokens of distilled mastery, recurring friction tags, recent trajectory, and current session fatigue) combined with the `GenerationRequest` (skill focus, target level, key/style, bar count `8|12|16`, optional freeform prompt).
2. **Kreutzer/Polo Musicality System Prompt:** Explicitly instructs the model to:
   - Compose in the **melodic, harmonically driven style of Kreutzer (42 Études) and Enrico Polo (Op. 30 Double Stops)**—strictly forbidding repetitive Ševčík-style mechanical drills or random meandering notes.
   - Include a coherent harmonic progression (`harmony` labels per bar), a recurring melodic/bowing motif developed across bars, expressive dynamics/hairpins, and a clean tonic cadence on the final measure.
   - Respect violin string MIDI roots (`G3=55, D4=62, A4=69, E5=76`), adjacent-string double stops only, and exact bar tick counts.
   - Return a crisp 1–2 sentence `coachingNote` focused on left-hand release, anchor preparation, or bow distribution.
3. **Parse, Validate & Auto-Repair:** Strips any markdown fences, hydrates defaults, and passes the result through `validateAndRepairEtude()`.
   - Minor rhythmic/fingering/stretch glitches are deterministically repaired in `<5 ms` and logged transparently.
   - If structurally invalid (e.g., malformed JSON or zero valid measures), runs **at most 1 corrective retry** containing the exact validator errors; if that fails or times out (`25 s`), seamlessly falls back to Engine A with a non-blocking status notice.

##### Zero-Key "Copy Prompt / Paste JSON" Workflow

Built directly into the AI Composer Drawer so users can leverage any chat model (Gemini, Claude, ChatGPT) with **zero API key setup**:
- **Copy Adaptive Prompt:** Copies the complete self-contained prompt (system rules + live distilled Player Memory Brief + requested workout focus + compact JSON schema).
- **Paste & Render Etude JSON:** Accepts pasted raw or markdown-fenced JSON, runs the exact same 5-pass Validator/Auto-Repairer, renders immediately on the 13" iPad score stage, and records subsequent feedback into the adaptive learning profile.

---

### 1.3 How the App Learns & Adapts Over Time

#### Local-First Persistence (`src/engine/storage.ts`)

- Stored in `localStorage` under versioned key `generative_etudes_profile_v1` (with graceful schema migration and quota checks).
- **API keys live in a separate key** (`generative_etudes_llm_config_v1`) and are **never** included in exported practice profile backups.
- **Portable JSON Export / Import:** 1-tap backup/restore so the violinist can move their learned mastery profile between a 13" iPad and a laptop effortlessly.

#### Per-Skill Mastery Vector

Each `SkillId` tracks continuous proficiency and physical-conditioning state:

- `rating` (`1.0`–`10.0`): Continuous difficulty rating aligned with the Kreutzer/Polo 1–10 workout ladder.
- `uncertainty` (`sigma`, `0.35`–`1.6`): Starts high (`1.4`) for a returning player so the first 5–8 etudes rapidly calibrate their current physical shape, then stabilizes smoothly.
- `lastPracticedAt`: ISO timestamp driving spaced interleaving.
- `attempts`, `streak`, `recentRatings`: Short-term momentum and consistency signals.
- `frictionTallies`: Exponentially decaying counts (`×0.92` per rating) across `FrictionTag`s (`intonation`, `shifting`, `cross_finger`, `bowing`, `hand_tension`, `reading`) so resolved weaknesses fade while chronic bottlenecks guide future generation.

#### Rating Update Math (1-Tap Feedback)

After playing an etude of difficulty $d$ targeting skill $s$:

- Feedback step $\Delta$:
  - `too_easy`: $+0.55$
  - `just_right`: $+0.15$ (steady upward conditioning)
  - `stretch`: $-0.05$ (hold current zone for consolidation)
  - `too_hard`: $-0.55$
- Uncertainty-weighted update:
  $$r_s' = \text{clamp}\big(1.0,\ 10.0,\ r_s + \Delta \cdot \max(0.5,\ \sigma_s) \cdot \exp(-0.25\,|d - r_s|)\big)$$
- Uncertainty decay: $\sigma_s' = \max(0.35,\ \sigma_s \cdot 0.88)$ (nudged $+0.15$ on unexpected `too_hard` after a positive streak).
- **Hand-Tension Rehab Guardrail:** Logging `hand_tension` applies an immediate $-0.25$ difficulty dampener on skill $s$ and increments session `leftHandStrain += 2`, biasing the next etude toward a lower-strain Kreutzer bowing or open-hand arpeggio recovery study.

#### Adaptive Workout Policy (`src/engine/adaptive.ts`)

When tapping **Next Etude** in **Auto Workout Mix** (default, zero mental load):

1. **Multi-Factor Skill Scoring:**
   $$\text{score}(s) = w_{\text{space}} \cdot \text{recencyBonus}(s) + w_{\text{friction}} \cdot \text{frictionPressure}(s) + w_{\text{explore}} \cdot \sigma_s + \epsilon_{\text{Thompson}}$$
   where $\epsilon_{\text{Thompson}} \sim \mathcal{N}(0,\ 0.25\,\sigma_s)$ keeps workouts varied and prevents consecutive monotony.
2. **Physical-Load Balancing:**
   - High-strain skills (`double_stops_crossed`, high-level `double_stops` ≥ 6, high-position `shifting` ≥ 7) are automatically interleaved with low/medium-strain recovery workouts (`bowing`, melodic `arpeggios`, moderate `agility`) whenever recent strain spikes.
3. **Session Arc:** Slightly gentler difficulty ($r_s - 0.35$) on the first workout of a new session for physical warm-up, ramping smoothly to $r_s$ .. $r_s + 0.35$ during the core workout.
4. **Focus Mode Override:** Allows 1-tap locking to a specific workout circuit (e.g., *"Polo Crossed-Finger Focus"*, *"Kreutzer Bowing Circuit"*, *"Shifting & Arpeggios"*, *"Gentle Warm-Up"*) while retaining adaptive level control.

#### LLM Memory Distillation (`buildPlayerMemoryBrief`)

A deterministic distiller compresses weeks/months of practice history into a concise ~250–350 token **Longitudinal Player Brief** injected into every Engine B prompt:

```text
PLAYER PROFILE (Returning Violinist — 18 sessions, 114 workouts completed):
- Mastery (1–10): Shifting 5.8, Arpeggios 6.2, Bowing 6.6, Double Stops (Polo) 4.9, Crossed-Finger DS (Polo) 4.1, Agility 5.4
- Persistent Friction (30-day weighted): intonation on 3rd->5th shifts (high), cross_finger tension on descending 6ths (moderate)
- Recent 5 Etudes: [Kreutzer Bowing L6.5: just_right] -> [Shifting L5.8: stretch (intonation)] -> [Arpeggios L6.2: too_easy] -> [Polo Crossed DS L4.2: just_right] -> [Kreutzer Bowing L6.8: just_right]
- Session Load: 4 etudes today, left-hand strain = low -> ready for medium/high melodic Polo or Kreutzer workout.
- Composition Directive: Compose a melodic, expressive miniature etude (Kreutzer/Polo style, NEVER Ševčík-like). Reinforce 3rd-to-5th shifts with guide-finger anchors; keep crossed-finger 6ths lyrical in 2-bar phrases with clear cadential resolution.
```

#### Optional Future Evolution (Post-MVP)

- **MusicXML & Print-Ready PDF Export:** Save standout AI-generated Kreutzer/Polo studies directly to ForScore or print.
- **Cross-Device Sync:** Optional encrypted cloud/Drive sync so an iPad music stand and desktop share the same mastery profile.
- **Opt-In Acoustic Intonation Telemetry (Research):** Optional microphone-only pitch analysis (YIN/MPM via `AudioWorklet`) that silently measures shift-landing cents accuracy without playing any audio back, if ever desired later.

---

### 1.4 Between-Etude Voice Steering & Two-Tier Steer Architecture

The violinist explicitly wants natural spoken coaching steer **between etudes** (e.g., *"left hand is cramping!"*, *"that felt solid, give me Polo crossed-finger sixths in D minor next"*) without the microphone listening while they play.

#### Capture Model: Tap-to-Speak Between Etudes (`src/hooks/useVoiceSteer.ts`)

- **Microphone OFF During Play:** Never defaults to always-on continuous listening (violin resonance would pollute speech recognition and drain iPad battery).
- **Single-Utterance Web Speech Capture:**
  - Uses `window.SpeechRecognition || window.webkitSpeechRecognition` (natively supported on **iPadOS Safari** and **Chrome/Edge**).
  - Configured strictly as `continuous = false`, `interimResults = true`, `maxAlternatives = 1`, `lang = 'en-US'`.
  - Triggered by a single prominent, calm **Tap-to-Speak** button in the bottom dock (56px+ touch target) or keyboard/pedal shortcut (`V` / `M`).
  - Streams live interim transcript into a subtle floating pill above the bottom dock, auto-stops on end-of-speech silence (`onspeechend` / `onresult` with `isFinal`), immediately dispatches to `interpretSteer()`, displays a clear **Steer Confirmation Pill** (e.g., `Heard: "left hand is cramping!" → Bow-Focused Conditioning · LH Recovery (next 3 etudes)`), and automatically generates the next tailored etude!
  - **Graceful Fallback:** Exposes `isSupported` and typed error states (`not-allowed`, `no-speech`, `network`, `unsupported`). In quiet rooms or unsupported browsers, a compact popover provides a 1-tap text steer input + instant **Quick-Steer Chips** (*"LH Cramping → Bow Focus"*, *"Bow Arm Tired → Gentle Shifting"*, *"Polo Crossed 6ths"*, *"Kreutzer Bowing"*, *"Easier"*, *"Harder"*).

#### Two-Tier Steer Interpreter (`src/engine/steer.ts`)

```ts
interpretSteer(transcript: string, context: SteerContext, llmConfig?: LlmProviderConfig): Promise<SteerResult>
```

1. **Tier 1 — Instant Offline NLU / Intent Parser (`<2 ms`, Zero API Key):**
   Always runs first (and serves as the complete engine offline or without an API key). Uses normalized phrase matching + compositional rules to extract multiple intents from a single natural utterance:
   - **Physical / Ergonomic Overrides (Session Constraint with TTL):**
     - *"left hand cramping / tired / tight / sore / hurting / finger tension"* → sets `recoveryMode: 'left_hand_recovery'`, blocks high-LH-strain skills (`double_stops_crossed`, high `double_stops`, high-pos `shifting`), caps `maxPosition: 3`, boosts `bowing` (Kreutzer bowing/arpeggio recovery), logs `hand_tension` friction, sets `expiresAfterEtudes: 3`.
     - *"bow arm / right arm / right shoulder / wrist tired / sore"* → sets `recoveryMode: 'bow_arm_recovery'`, suppresses fast spiccato/martelé/bariolage, favors slow cantabile shifting or sustained melodic intonation drills, sets `expiresAfterEtudes: 3`.
     - *"warm up / gentle / take it easy / cool down"* → sets `recoveryMode: 'gentle_warmup'`, applies `difficultyDelta: -1.5`, `maxPosition: 3`, `expiresAfterEtudes: 2`.
     - *"hand feels better / back to normal / clear / reset"* → resets `recoveryMode: 'fresh'` and clears active temporary overrides.
   - **Technique & Style Requests:**
     - *"Polo" / "crossed finger" / "cross finger" / "sixths" / "thirds" / "octaves" / "double stops"* → maps to `double_stops_crossed` or `double_stops` with `style: 'polo'` and interval hint (`3rds`, `6ths`, `octaves`).
     - *"Kreutzer" / "bowing" / "martelé" / "spiccato" / "bariolage" / "slurs"* → maps to `bowing` with `style: 'kreutzer'`.
     - *"shifting" / "3rd position" / "5th position" / "arpeggios" / "trills" / "agility"* → maps to `shifting`, `arpeggios`, or `agility` + position preference.
   - **Implicit Rating & Difficulty Adjustments:**
     - *"too hard / rough / brutal / dial it back / easier"* → logs `too_hard` (or `difficultyDelta: -0.8`).
     - *"too easy / boring / harder / push me / challenge"* → logs `too_easy` (or `difficultyDelta: +0.8`).
     - *"that felt solid / good / just right"* → logs `just_right`.
     - *"stretch / tricky / almost"* → logs `stretch`.
   - **Key, Character & Utility Commands:**
     - Musical keys (*"D minor"*, *"G major"*, *"A minor"*, *"E flat"*, etc.) → `preferredKey`.
     - Character cues (*"lyrical"*, *"melodic"*, *"cantabile"*, *"playful"*, *"energetic"*) → `characterCue`.
     - Direct actions: *"next"*, *"bookmark / save this"*, *"hide/show fingerings"*, *"hide/show bowings"*.

2. **Tier 2 — LLM Semantic Steer (When BYOK Gemini / OpenAI / Ollama / Anthropic is Enabled):**
   - For nuanced conversational steer (or whenever live LLM mode is active), passes the spoken transcript + current `SessionSteer` + distilled `PlayerProfile` to the configured LLM:
     - **Single-Shot Efficiency:** When the utterance requests a next etude (the 95% case), `llmClient.ts` can either run a lightweight JSON steer-extraction pass OR pass the transcript directly alongside the Tier-1 parsed `SessionSteer` into the etude composer so there is **only one LLM round-trip** between etudes!
     - **Longitudinal Fatigue & Preference Memory:** Every meaningful physical or stylistic steer is appended to `profile.steerLog` (rolling last 40 entries) and distilled into `buildPlayerMemoryBrief(profile)` (e.g., *"User frequently reports left-hand cramping after 2+ Polo crossed-finger studies; keep double-stop sets concise and alternate with Kreutzer bowing"*), so spoken feedback shapes adaptation not just in the current session, but across weeks and months.

---

## 2. Canonical Etude IR (TypeScript Interfaces)

Proposed contract for `src/types/etude.ts` (finalized by TPM after reconciling Pedagogy, Musician, and UX specs):

```ts
export type SkillId =
  | 'shifting'
  | 'arpeggios'
  | 'double_stops'
  | 'double_stops_crossed'
  | 'bowing'
  | 'agility';

export type ViolinString = 'G' | 'D' | 'A' | 'E';

export type FingerNumber = 0 | 1 | 2 | 3 | 4;

/** Base VexFlow duration token; dotted rhythms use `dotted: true`. */
export type BaseDuration = 'w' | 'h' | 'q' | '8' | '16';

export type BowDirection = 'down' | 'up';

export type ArticulationType =
  | 'staccato'
  | 'martele'
  | 'tenuto'
  | 'accent'
  | 'fermata';

export type DynamicMark = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'sfz';

export type ShiftType =
  | 'same_finger'
  | 'old_finger'
  | 'new_finger'
  | 'extension'
  | 'leap';

export type EtudeStyle =
  | 'kreutzer'
  | 'polo'
  | 'kreutzer_polo'
  | 'custom';

export type PhysicalLoad = 'low' | 'medium' | 'high';

export type FeedbackRating = 'too_easy' | 'just_right' | 'stretch' | 'too_hard';

export type FrictionTag =
  | 'intonation'
  | 'shifting'
  | 'cross_finger'
  | 'bowing'
  | 'hand_tension'
  | 'reading';

export type StandTheme = 'paper' | 'dark' | 'crisp';

export type ViewportDensityPreset =
  | 'auto'
  | 'ipad-portrait'
  | 'ipad-landscape'
  | 'desktop-wide'
  | 'compact';

/** A single pitched note inside a VoiceEvent (1 for monophonic, 2 for double stop). */
export interface PitchSpec {
  /** VexFlow key format: lowercase letter + optional '#'/'b' + '/' + octave, e.g. 'f#/4', 'bb/5', 'g/3'. */
  vexKey: string;
  /** Canonical MIDI pitch number (G3 = 55 .. E7 = 100). Derived/verified by validator. */
  midi: number;
  /** Assigned violin string. */
  string: ViolinString;
  /** Left-hand finger (0 = open string). */
  finger: FingerNumber;
  /** Optional finger extension indicator ('+4' high or '-1' low). */
  extension?: 'high' | 'low';
  /** True when participating in a Polo crossed-finger double-stop transition. */
  crossed?: boolean;
  /** Optional origin finger for shift display, e.g. '1–3'. */
  shiftFromFinger?: FingerNumber;
}

export interface ShiftMarker {
  toPosition: number; // 1..7
  type: ShiftType;
  guideVexKey?: string;
}

/** One rhythmic slot in a measure: rest, single note, or double-stop dyad. */
export interface VoiceEvent {
  index: number; // 0-based within measure
  isRest?: boolean;
  /** Sorted lowest-to-highest MIDI pitch. Empty iff isRest === true. Max length 2. */
  pitches: PitchSpec[];
  duration: BaseDuration;
  dotted?: boolean;
  bowing?: BowDirection;
  articulation?: ArticulationType;
  /** Left-hand position (1..7). Rendered when position changes. */
  position?: number;
  shift?: ShiftMarker;
  dynamic?: DynamicMark;
  /** Explicit string directive rendered above staff, e.g. 'sul G', 'IV', 'II'. */
  stringDirective?: string;
  /** Force a beam break before this event (useful for Kreutzer bowing groupings). */
  breakBeam?: boolean;
}

export interface SlurSpan {
  startMeasure: number; // 0-based
  startEvent: number;   // 0-based within startMeasure
  endMeasure: number;   // 0-based
  endEvent: number;     // 0-based within endMeasure
  invert?: boolean;
}

export interface HairpinSpan {
  type: 'cresc' | 'decresc';
  startMeasure: number;
  startEvent: number;
  endMeasure: number;
  endEvent: number;
}

export interface Measure {
  index: number; // 0-based
  events: VoiceEvent[];
  /** Optional Roman numeral harmonic label (e.g. 'I', 'V6/5', 'vi', 'ii°6'). */
  harmony?: string;
}

export interface TimeSignature {
  beats: number;     // 2, 3, 4, 6
  beatValue: number; // 4, 8
}

export interface Etude {
  id: string;
  title: string;
  subtitle?: string;
  style: EtudeStyle;
  skillId: SkillId;
  secondarySkills?: SkillId[];
  /** Continuous difficulty 1.0..10.0. */
  difficulty: number;
  /** VexFlow key signature string: 'C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Am', 'Em', 'Bm', 'Dm', 'Gm', 'Cm'. */
  keySignature: string;
  timeSignature: TimeSignature;
  /** Written editorial tempo marking (visual reference only; no audio). */
  tempoBpm: number;
  tempoMarking: string; // e.g. 'Allegro moderato', 'Andante cantabile'
  measures: Measure[];
  slurs: SlurSpan[];
  hairpins: HairpinSpan[];
  physicalLoad: PhysicalLoad;
  coachingNote: string;
  practiceFocus: string[];
  source: 'algorithmic' | 'llm' | 'pasted';
  seed?: number;
  llmMeta?: {
    provider: LlmProviderId;
    model: string;
    repairedCount: number;
  };
  createdAt: string;
}

/* ---------- Adaptive Player Model & Session History ---------- */

export interface SkillMastery {
  skillId: SkillId;
  rating: number;         // 1.0 .. 10.0
  uncertainty: number;    // 0.35 .. 1.6
  attempts: number;
  streak: number;
  lastPracticedAt: string | null;
  recentRatings: FeedbackRating[];
  frictionTallies: Record<FrictionTag, number>;
}

export interface FeedbackEntry {
  id: string;
  etudeId: string;
  etudeTitle: string;
  skillId: SkillId;
  difficulty: number;
  keySignature: string;
  rating: FeedbackRating;
  frictionTags: FrictionTag[];
  source: Etude['source'];
  physicalLoad: PhysicalLoad;
  timestamp: string;
}

export interface BookmarkedEtude {
  etude: Etude;
  savedAt: string;
  note?: string;
}

export interface PlayerPreferences {
  showFingerings: boolean;
  showBowings: boolean;
  showPositions: boolean;
  standTheme: StandTheme;
  densityPreset: ViewportDensityPreset;
  autoAdvanceOnRate: boolean;
  preferredBarCount: 8 | 12 | 16;
}

export interface PlayerProfile {
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  mastery: Record<SkillId, SkillMastery>;
  history: FeedbackEntry[]; // bounded rolling window (max 200)
  steerLog: SteerLogEntry[]; // rolling last 40 voice/text steer events for longitudinal memory
  bookmarks: BookmarkedEtude[];
  totalEtudesCompleted: number;
  totalSessions: number;
  preferences: PlayerPreferences;
}

/* ---------- Voice / Text Steer & Physical Recovery Constraints ---------- */

export type PhysicalRecoveryMode =
  | 'fresh'
  | 'left_hand_recovery'
  | 'bow_arm_recovery'
  | 'gentle_warmup';

export interface SessionSteer {
  recoveryMode: PhysicalRecoveryMode;
  /** Skills temporarily suppressed (e.g. double_stops_crossed during left_hand_recovery). */
  avoidSkills: SkillId[];
  /** Skills temporarily boosted (e.g. bowing during left_hand_recovery). */
  preferSkills: SkillId[];
  /** Temporary left-hand position ceiling (e.g. 3 during recovery). */
  maxPosition?: number;
  /** Temporary relative difficulty shift (e.g. -1.0 for gentle recovery, +0.6 for push). */
  difficultyDelta: number;
  preferredStyle?: EtudeStyle;
  preferredKey?: string;
  /** e.g. '3rds', '6ths', 'octaves', 'martele', 'spiccato', 'bariolage', 'cantabile' */
  techniqueHints: string[];
  /** Raw user steer note carried forward into LLM prompts. */
  freeformNote?: string;
  /** Auto-clears after N generated etudes (undefined = until cleared). */
  remainingEtudes?: number;
  /** Concise stand-visible badge label, e.g. "LH Recovery · Bow Focus (3 left)". */
  summaryLabel?: string;
  updatedAt: string;
}

export interface SteerLogEntry {
  id: string;
  transcript: string;
  summary: string;
  recoveryMode: PhysicalRecoveryMode;
  inferredRating?: FeedbackRating;
  inferredFrictionTags: FrictionTag[];
  source: 'voice' | 'text' | 'quick_chip';
  timestamp: string;
}

export type SteerUiCommand =
  | 'next_etude'
  | 'bookmark_current'
  | 'clear_steer'
  | 'show_fingerings'
  | 'hide_fingerings'
  | 'show_bowings'
  | 'hide_bowings';

export interface SteerResult {
  transcript: string;
  /** Human-readable confirmation pill shown immediately on the stand. */
  confirmationText: string;
  /** Updated active session constraints. */
  sessionSteer: SessionSteer;
  /** Optional implicit rating for the etude just played. */
  inferredRating?: FeedbackRating;
  inferredFrictionTags: FrictionTag[];
  /** Specific one-shot generation overrides inferred from the utterance. */
  nextRequestOverrides?: Partial<GenerationRequest>;
  /** Direct UI command(s) if requested. */
  commands: SteerUiCommand[];
  /** Whether the app should immediately generate & advance to the next etude. */
  shouldAdvance: boolean;
  interpreterTier: 'offline_nlu' | 'llm_semantic';
}

/* ---------- Generation & LLM Configuration ---------- */

export type LlmProviderId = 'gemini' | 'openai' | 'anthropic' | 'ollama';

export interface LlmProviderConfig {
  enabled: boolean;
  provider: LlmProviderId;
  apiKey: string;
  baseUrl?: string; // e.g. http://localhost:11434/v1 for Ollama
  model: string;
  fallbackToAlgorithmic: boolean;
}

export type WorkoutFocusMode =
  | 'auto_mix'
  | 'polo_crossed'
  | 'polo_double_stops'
  | 'kreutzer_bowing'
  | 'shifting_arpeggios'
  | 'gentle_warmup'
  | SkillId;

export interface GenerationRequest {
  focusMode?: WorkoutFocusMode;
  skillId?: SkillId;
  difficultyOverride?: number;
  keySignature?: string;
  style?: EtudeStyle;
  barCount?: 8 | 12 | 16;
  freeformPrompt?: string;
  activeSteer?: SessionSteer;
  enginePreference: 'auto' | 'algorithmic' | 'llm';
  seed?: number;
}

export interface ValidationIssue {
  severity: 'error' | 'repaired' | 'warning';
  measureIndex?: number;
  eventIndex?: number;
  code: string;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  repaired: boolean;
  etude: Etude;
  issues: ValidationIssue[];
}
```

### 2.1 Compact LLM Output Subset

In Engine B prompts, the LLM omits client-derived fields (`id`, `source`, `createdAt`, `llmMeta`, `midi`, `index`). `llmClient.ts` hydrates defaults and forwards directly into `validateAndRepairEtude()`, cutting token latency by ~30% and eliminating pitch/MIDI mismatch errors.

---

## 3. Deterministic Violin Playability & Beat Validator (`src/engine/validator.ts`)

Both Engine A (invariant verification) and Engine B / Pasted JSON (safety firewall) execute a 5-pass pipeline:

1. **Pass 1 — Structural & Pitch Normalization:**
   - Validate `keySignature` against VexFlow's supported key signatures; fallback to `'G'` or `'D'` if malformed.
   - Normalize `vexKey` strings, compute exact `midi` via `vexKeyToMidi()`, and clamp out-of-range pitches within `G3` (`55`) .. level-appropriate ceiling (up to `E7 = 100`).
   - Sort `pitches` low-to-high by `midi`; collapse any `>2`-note accidental chords into a clean 2-note adjacent-string double stop.
2. **Pass 2 — Exact Measure-Beat Accounting (16th-Note Tick Math):**
   - Capacity: $T_{\text{bar}} = \text{beats} \times \frac{16}{\text{beatValue}}$ (`4/4` = 16, `3/4` = 12, `6/8` = 12, `2/4` = 8).
   - Durations: `w=16, h=8, q=4, 8=2, 16=1`, multiplied by `1.5` when `dotted: true` (rejecting dotted `16`).
   - **Auto-repair under-filled bars:** Extend final tonic note on the last measure, or pad intermediate bars cleanly with decomposed rests.
   - **Auto-repair over-filled bars:** Truncate trailing overflow and snap final event to exact remaining ticks.
   - Guarantees **0% VexFlow `IncompleteVoice` / `TooManyTicks` crashes**.
3. **Pass 3 — Violin Fingerboard & Position Feasibility:**
   - Open strings: `G3=55`, `D4=62`, `A4=69`, `E5=76`.
   - Ensure `midi >= openMidi(string)` and within realistic reach for `position` and `difficulty`. Reassign incompatible strings to the best playable string within the hand frame, and enforce `finger === 0` iff open string.
4. **Pass 4 — Polo Double-Stop & Crossed-Finger Biomechanics:**
   - **Adjacent Strings Only:** Strictly `(G, D)`, `(D, A)`, `(A, E)`. If two simultaneous notes share a string or skip a string, find the closest playable adjacent-string realization (or re-voice upper note by octave / diatonic 3rd/6th) and record a `repaired` issue.
   - **Hand-Span & Finger-Collision Guard:** Enforce realistic semitone span by position and difficulty; forbid duplicate non-zero fingers except intentional perfect-5th (`7`-semitone) barres.
   - **Crossed-Finger Integrity:** Verify `crossed: true` transitions maintain valid adjacent-string voice leading without impossible simultaneous leaps.
5. **Pass 5 — Slurs & Hairpins Integrity:**
   - Clamp/drop out-of-range `SlurSpan` and `HairpinSpan` indices and zero-length spans.
   - Note: Cross-system slur splitting is handled dynamically inside `vexRenderer.ts` so portrait/landscape reflows never draw diagonal slurs across systems!

---

## 4. VexFlow 4.x Viewport-Aware 1-Screenful Engraving (`src/notation/vexRenderer.ts`)

### 4.1 Verified VexFlow 4.x ESM Primitives

```ts
import {
  Renderer,
  Stave,
  StaveNote,
  Voice,
  Formatter,
  Beam,
  Curve,
  Articulation,
  Annotation,
  Accidental,
  BarlineType,
  Dot,
  Fraction,
  StaveHairpin,
} from 'vexflow';
```

*(TPM will verify exact `vexflow@4.2.5` exports and SMuFL articulation codes during Wave 1 setup.)*

#### Violin Articulation & Bowing Map

| IR Property | VexFlow Modifier | Placement |
| --- | --- | --- |
| `bowing: 'down'` | `new Articulation('am')` *(fallback `Annotation('⊓')` if needed)* | Above staff |
| `bowing: 'up'` | `new Articulation('a|')` *(fallback `Annotation('∨')`)* | Above staff |
| `articulation: 'staccato'` | `new Articulation('a.')` | Notehead side |
| `articulation: 'tenuto'` | `new Articulation('a-')` | Above / stem side |
| `articulation: 'accent'` | `new Articulation('a>')` | Above |
| `articulation: 'martele'` | `new Articulation('a^')` | Above |
| `articulation: 'fermata'` | `new Articulation('a@a')` | Above |

### 4.2 Responsive Multi-Viewport Reflow (13" iPad First + Desktop & Compact)

Because the IR decouples musical measures from visual line breaks, `vexRenderer.ts` uses `ResizeObserver` measurements (`containerWidth`, `containerHeight`) plus the user's `ViewportDensityPreset` to compute an optimal **zero-scroll** SVG layout on every device and orientation:

#### Layout Reflow Table

| Viewport / Preset | Typical Container Aspect ($W/H$) | 8-Bar Grid | 12-Bar Grid | 16-Bar Grid | Virtual Canvas Width | Engraving Feel |
| --- | --- | --- | --- | --- | --- | --- |
| **13" iPad Portrait** (`1024×1366`) | `~0.80` – `0.95` (score stage is ≥80% of `100dvh`) | **`4 systems × 2 bars`** *(dense 16ths)* or **`2 × 4`** *(lyrical)* | **`4 systems × 3 bars`** | **`4 systems × 4 bars`** | `880` – `960` px | **Large, effortless reading from 3–4 ft away on a music stand** |
| **13" iPad Landscape** (`1366×1024`) | `~1.55` – `1.75` | **`2 systems × 4 bars`** | **`3 systems × 4 bars`** | **`4 systems × 4 bars`** | `1240` – `1320` px | Wide breathing room for 16th-note Kreutzer runs & Polo chords |
| **Desktop Wide** (`≥1440×900`) | `~1.7` – `2.1` | **`2 systems × 4 bars`** | **`3 systems × 4 bars`** | **`4 systems × 4 bars`** | `1280` – `1380` px | Balanced conservatory page margins |
| **11" iPad / Compact / Mobile** | Any small viewport | **`4 systems × 2 bars`** (portrait) / `2 × 4` (landscape) | **`4 systems × 3 bars`** | **`4 systems × 4 bars`** | `760` – `920` px | Crisp proportional SVG scaling, never clips |

#### Dynamic Layout Solver (`computeScoreLayout`)

Given `(measureCount, avgEventsPerBar, containerWidth, containerHeight, densityPreset)`:

1. Choose `barsPerSystem` (`2`, `3`, or `4`) to maximize rendered stave scale (`Math.min(containerWidth / virtualWidth, containerHeight / virtualHeight)`) while respecting a **minimum horizontal pixel budget per event** (`>= 24 px` per 16th-note slot, `>= 36 px` per double-stop quarter/eighth) so notes and accidentals NEVER collide:
   - On **13" iPad Portrait** with 12 bars: `4 systems × 3 bars` at `virtualWidth = 920`, `virtualHeight = 660` yields aspect `1.39` -> fills nearly 100% of width at massive, ultra-legible notation scale with generous line spacing!
   - On **13" iPad Landscape** with 12 bars: `3 systems × 4 bars` at `virtualWidth = 1280`, `virtualHeight = 510` yields aspect `2.51` -> fills the landscape stand cleanly with zero wasted margins and zero vertical scrolling!
   - When the user rotates their iPad, `ResizeObserver` (debounced `80 ms`) recomputes `computeScoreLayout()` and re-renders VexFlow in `<15 ms`.
2. **Exact Measure Width Allocation per System:**
   - First bar of system 0 adds `HEADER_EXTRA_FIRST = 76 + keyAccidentalCount * 10` px (treble clef + key signature + time signature).
   - First bar of systems $r \ge 1$ adds `HEADER_EXTRA_CONT = 48 + keyAccidentalCount * 10` px (treble clef + key signature).
   - Remaining usable width $W - \text{extra}_r$ is divided proportionally across bars on that system (slightly weighting denser bars if event density varies, capped within `±15%` for clean visual alignment).
   - Exact note formatting width is computed via `stave.getNoteEndX() - stave.getNoteStartX() - 16` so `Formatter` never crowds the right barline.
3. **System Pitch & Vertical Clearance:**
   - `TOP_MARGIN = 24` px (etude title, Kreutzer/Polo badge, tempo marking, and 1-line focus cue live in crisp React typography above the SVG stage).
   - `SYSTEM_PITCH`: `156` px for 3–4 systems (`172` px for 2 systems), providing `~58` px headroom above each 5-line stave (articulations, stacked Polo fingerings, bowings, position/string markers) and `~44` px below (dynamics, hairpins).
4. **Notation Engraving Pipeline (Per Measure):**
   - Build `StaveNote`s (`clef: 'treble'`, `keys: isRest ? ['b/4'] : pitches.map(p => p.vexKey)`, `auto_stem: true`).
   - Attach dots via `Dot.buildAndAttach(dottedNotes, { all: true })`.
   - Apply key-aware accidentals automatically via `Accidental.applyAccidentals([voice], etude.keySignature)`.
   - Generate beams via `Beam.generateBeams(beamableNotes, { groups: getBeamGroups(timeSignature), beam_rests: false })`, respecting `breakBeam` flags for Kreutzer bowing groups.
   - Format via `new Formatter().joinVoices([voice]).format([voice], usableNoteWidth)`.
   - **Collision-Free Vertical Annotation Lanes:**
     - *Toggleable overlays (`showFingerings`, `showBowings`, `showPositions`):*
       - Fingerings: single notes (`1`, `2`, `1–3`, `+4`); double stops stacked cleanly (`upper\nlower` via vertically ordered `Annotation` modifiers so upper finger is always on top).
       - Bowings: down-bow / up-bow above fingerings.
       - Positions & string cues (`III pos.`, `sul G`): italic serif in top lane only on position changes or directives.
       - Dynamics (`p`, `mf`, `f`) & `StaveHairpin`: below staff (`VerticalJustify.BOTTOM`).
   - **Reflow-Safe Slurs & Hairpins:** Before drawing `Curve` / `StaveHairpin`, check whether `startMeasure` and `endMeasure` sit on the same computed system row. If a viewport reflow places them across a system boundary, split cleanly into end-of-row / start-of-row segments rather than drawing a diagonal line across the page.
5. **Stand Theme SVG Styling & Crisp Scaling:**
   - Apply ink color directly to VexFlow's `SVGContext` (`setFillStyle` / `setStrokeStyle`) according to `standTheme`:
     - `paper`: `#1A1816` ink on `#FAF7F0` archival cream
     - `dark`: `#EFEAE0` warm ivory ink on `#141311` stage dark
     - `crisp`: `#000000` ink on `#FFFFFF` high-contrast paper
   - Stamp SVG viewBox attributes for razor-sharp Retina/iPad scaling:
     ```ts
     svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
     svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
     svg.style.width = '100%';
     svg.style.height = '100%';
     ```

---

## 5. Clean Modular Codebase Structure (Zero-Collision Wave 2 Ownership)

All Wave 2 engineers work in strictly disjoint files against the shared `src/types/etude.ts` contract finalized by TPM (zero audio output; between-etude voice input only):

```text
generative-etudes/
├── docs/
│   ├── pedagogy-spec.md            # Wave 1: pedagogy
│   ├── musician-spec.md            # Wave 1: musician
│   ├── architecture-spec.md        # Wave 1: ai-architect (this doc)
│   ├── ux-spec.md                  # Wave 1: ux-designer
│   └── plan.md                     # Wave 1: tpm
├── index.html                      # TPM scaffold
├── package.json                    # TPM scaffold
├── tsconfig.json                   # TPM scaffold
├── vite.config.ts                  # TPM scaffold (standard + singlefile dual target)
└── src/
    ├── main.tsx                    # TPM scaffold
    ├── index.css                   # TPM scaffold (Tailwind + theme tokens + 100dvh iPad safe areas)
    ├── types/
    │   └── etude.ts                # TPM finalized shared contract (read-only in Wave 2)
    ├── engine/
    │   ├── violinTheory.ts         # [WP1: Theory & Validator] MIDI/vexKey, strings, positions, scales, keys
    │   ├── validator.ts            # [WP1: Theory & Validator] 5-pass playability & beat validator/repairer
    │   ├── patterns.ts             # [WP2: Melodic Composer] Kreutzer & Polo harmonic/melodic cells
    │   ├── generator.ts            # [WP2: Melodic Composer] Engine A melodic workout composer
    │   ├── storage.ts              # [WP3: Adaptive, Steer & LLM] localStorage persistence, bookmarks, backup
    │   ├── adaptive.ts             # [WP3: Adaptive, Steer & LLM] Mastery model, load balancing, memory distiller
    │   ├── steer.ts                # [WP3: Adaptive, Steer & LLM] Two-tier Steer Interpreter (Offline NLU + LLM)
    │   └── llmClient.ts            # [WP3: Adaptive, Steer & LLM] Gemini/OpenAI/Ollama/Anthropic BYOK + Copy/Paste
    ├── notation/
    │   └── vexRenderer.ts          # [WP4: VexFlow Engraving] Viewport-aware responsive SVG engraver (iPad/Desktop)
    ├── hooks/
    │   └── useVoiceSteer.ts        # [WP5: iPad Stand UI] Tap-to-speak Web Speech API hook (continuous=false)
    ├── components/
    │   ├── ScoreStage.tsx          # [WP5: iPad Stand UI] Full-bleed responsive score card + ResizeObserver reflow
    │   ├── TopBar.tsx              # [WP5: iPad Stand UI] Ultra-slim title/level/key/steer badge + drawer triggers
    │   ├── ActionDock.tsx          # [WP5: iPad Stand UI] 1-tap Rating, Tap-to-Speak mic, prominent "Next Etude"
    │   ├── VoiceSteerPopover.tsx   # [WP5: iPad Stand UI] Live transcript pill + text/quick-chip steer fallback
    │   ├── WorkoutMixDrawer.tsx    # [WP5: iPad Stand UI] Auto Mix vs Kreutzer/Polo Focus + Skill Radar
    │   ├── AiComposerDrawer.tsx    # [WP5: iPad Stand UI] BYOK LLM settings, distilled memory view, Copy/Paste JSON
    │   └── StandSettingsDrawer.tsx # [WP5: iPad Stand UI] Theme, overlays, viewport density, bookmarks, backup
    └── App.tsx                     # [WP5: iPad Stand UI] Root state, Bluetooth pedal/keyboard shortcuts, Stand Mode
```

*(Note: WP4 `vexRenderer.ts` also owns a dedicated Vitest suite `src/notation/__tests__/vexRenderer.test.ts` validating SVG layout geometry across 13" iPad Portrait, 13" iPad Landscape, and Desktop dimensions; WP3 owns unit tests for `steer.ts` and `adaptive.ts`.)*

### 5.1 Dual Build Target (Live Web App + Self-Contained Single-File HTML)

Configure `vite.config.ts` with conditional `vite-plugin-singlefile`:

- `npm run dev` — Local Vite dev server with HMR.
- `npm run build` — Standard production web bundle (`dist/`).
- `npm run build:singlefile` (`SINGLEFILE=1 vite build`) — Produces a single self-contained `dist/index.html` with all JS, CSS, and VexFlow SVG engraving inlined for offline iPad/preview usage.

### 5.2 Key Contracts for TPM Synthesis

1. **Zero Audio Output, First-Class Between-Etude Voice Input:** Confirmed zero Web Audio playback/metronome/drone. Added `useVoiceSteer.ts` (`continuous = false`, `interimResults = true`, mic OFF during play) and two-tier `steer.ts` (instant offline NLU + BYOK LLM semantic steer + `SessionSteer` TTL constraints + longitudinal `steerLog` memory).
2. **Kreutzer & Polo Melodic Style:** `EtudeStyle = 'kreutzer' | 'polo' | 'kreutzer_polo' | 'custom'`. Both Engine A and Engine B enforce tonal harmonic progressions, motivic melodic contour, and cadential endings—never Ševčík mechanical drills.
3. **Responsive Reflow on 13" iPad:** `Etude` stores `measures[]` without hardcoding screen-specific line breaks; `vexRenderer.ts` dynamically reflows 8/12/16 bars across `1024×1366` (Portrait), `1366×1024` (Landscape), Desktop, and Compact viewports with zero vertical scrolling.
4. **VexFlow 4.2.5 Verification:** TPM verifies exact named ESM exports and articulation glyph codes before Wave 2 begins.
