# Caprice Studio — Master Implementation Plan (Wave 2 & Wave 3)

**Owner:** Technical Program Manager (`tpm`)  
**Status:** Finalized Wave 1 Synthesis — Ready for Wave 2 Parallel Execution  
**Source Specs:**
- [pedagogy-spec.md](./pedagogy-spec.md) — Violin Pedagogy, Biomechanics & Adaptive Conditioning
- [musician-spec.md](./musician-spec.md) — Kreutzer/Polo Musicality, VexFlow Engraving & QA Rubric
- [architecture-spec.md](./architecture-spec.md) — Hybrid IR Pipeline, LLM Integration, Voice Steer & Reflow Architecture
- [ux-spec.md](./ux-spec.md) — 13" iPad Music-Stand UX, Themes, Progressive Disclosure & Audit Checklist
- **Shared Contract (Read-Only in Wave 2):** `src/types/etude.ts`

---

## 1. Product Vision & Non-Negotiable User Calibration

Caprice Studio is a **zero-server, client-side Generative Violin Etudes web app** designed for a returning violinist rebuilding physical conditioning and musical ease on a **13" iPad music stand** (with full support for 11" iPad, Desktop, and Compact/Mobile viewports).

### Non-Negotiable Guardrails
1. **Melodic, Fun Kreutzer & Enrico Polo Conditioning (Anti-Ševčík Law):**
   - Strictly modeled on **Rodolphe Kreutzer (*42 Études*)** and **Enrico Polo (*30 Studies in Double Stops, Op. 30*)** — shifting, singing arpeggios, double stops, crossed-finger double stops, and nuanced bowing.
   - **NO dry, mechanical Ševčík permutation drills** and **NO sprawling multi-page Rode concert caprices**.
   - Every generated etude (8, 12, or 16 bars) MUST have a real harmonic progression changing every 1–2 bars, singable contour or 2-voice Polo lyricism, phrasing dynamics, and a clean `V(7) → I/i` cadential resolution.
2. **Impeccable 13" iPad Music-Stand UX (+ Other Options):**
   - Locked `100dvh`, safe-area insets, `touch-action: manipulation`, **zero vertical scrolling**, **≥80% pure engraved VexFlow sheet music** on 13" iPad Portrait (`1024×1366`) and Landscape (`1366×1024`).
   - 1-tap `Next Etude →` (`≥56×160px`), 1-tap `Easy / Solid / Stretch / Rough` rating + auto-advance with non-blocking Undo & Friction Tag toast, Full-Screen Stand Mode, Bluetooth page-turner pedal support (`ArrowRight`, `PageDown`, `Space`, `ArrowLeft`, `PageUp`), 3 archival themes (`Sheet`, `Stage`, `Crisp`), and viewport/density presets (`Auto`, `13" Portrait`, `13" Landscape`, `Desktop Wide`, `Compact`).
   - Full iPadOS Safari PWA setup (`index.html`, `public/manifest.webmanifest`, `public/icon.svg`) for **Add to Home Screen** with **zero Apple Developer account** and **zero backend server**.
3. **Zero Audio Output, First-Class Between-Etude Voice Input (100% Seamless Semantic Steer — NO Copy/Paste, NO Regex NLU):**
   - **ZERO audio output** (no violin synth, no metronome, no drone, no playhead, no `src/audio/`, zero `AudioContext`). The player knows how to play.
   - **Tap-to-Speak Between Etudes:** Mic stays **completely OFF while playing**. Between etudes, tapping `[🎙 Speak]` (or `V`/`M`) captures a single natural utterance:
     - **Native Multimodal Audio Mode (`gemini_native_audio`):** Uses `MediaRecorder` (`audio/mp4` on iPadOS Safari Home Screen PWAs, `audio/webm` on Chrome) and sends the audio clip directly as `inlineData` to Gemini (recognizing musical terms like *"Kreutzer"*, *"Enrico Polo"*, *"spiccato"*, *"martelé"*, *"bariolage"*, *"crossed fingers"*, *"left hand is cramping"* with far higher fidelity than browser STT!).
     - **Web Speech API Mode (`web_speech`):** Single-utterance `SpeechRecognition` / `webkitSpeechRecognition` (`continuous = false`, `interimResults = true`) for OpenRouter / OpenAI / Anthropic / Custom providers, plus clean typed text steer fallback in quiet rooms.
   - **SEMANTIC STEER ONLY (NO Fixed Rule-Based / Regex Offline Parser, NO Clunky Copy/Paste Prompt Box):**
     - Do **NOT** write regex/keyword matching rules to fake conversational understanding!
     - Do **NOT** build a clunky Copy Prompt / Paste JSON UI!
     - If no API key is configured when the user taps the mic, smoothly open the clean, calm 1-field **Connect AI** setup sheet (with live model discovery + quick links for Gemini or OpenRouter) while keeping the full app working 100% seamlessly out of the box via instant local Engine A + manual Workout Mix / Physical State UI buttons!
4. **Multi-Alternative Seamless AI Architecture (Live Model Discovery — Never Hardcoded to Old Models):**
   - **5 Provider Alternatives** in one sleek AI Drawer, ALL featuring an **editable custom model ID** AND a live **"Fetch Available Models"** button (where API-supported):
     1. **OpenRouter (Unified Multi-Model Gateway)** — 1 key unlocks ALL latest frontier models (Claude, GPT, Gemini, etc.), live `GET https://openrouter.ai/api/v1/models` discovery.
     2. **Google Gemini (Direct Browser CORS + Native Audio)** — live `GET /v1beta/models` discovery (supports latest Gemini Flash/Pro/3.x), native `MediaRecorder` audio steering, direct browser CORS.
     3. **Anthropic (Direct Browser CORS)** — `anthropic-dangerous-direct-browser-access: true`, editable model ID + curated latest presets.
     4. **OpenAI (Direct Browser CORS)** — live `GET /v1/models` discovery + editable model ID.
     5. **Local / LAN / Custom Edge Proxy (OpenAI-Compatible)** — Ollama / LM Studio / MLX on Mac over home Wi-Fi (`http://mac.local:11434/v1`) or an optional zero-cost Cloudflare Worker (`edge-proxy/worker.ts` included in repo).
   - **2 User-Selectable AI Generation Modes (`generationMode`):**
     - **`steer_local` (AI Steer + Local Melodic Composer — Fast & 100% Playable):** Voice/text -> LLM returns semantic `SessionSteer` + warm coaching reply + exact Kreutzer/Polo recipe -> local melodic composer renders instantly.
     - **`full_ai` (Full AI Etude Composer):** Chosen LLM composes the full `Etude` IR JSON directly -> passes through our 5-pass deterministic biomechanical violin validator & auto-repairer -> renders in VexFlow.
   - **Optional `autoComposeOnNext` Toggle:** Default Hybrid mode keeps `Next Etude →` instantaneous (`<15ms` offline Engine A) while Voice Steer & `✦ Compose with AI` invoke the LLM; toggling `Auto-compose on Next` invokes AI automatically on every turn with graceful fallback to Engine A.
   - **Dual Build Targets:** Standard static bundle (`npm run build` → `dist/` with `base: './'` for GitHub Pages / Cloudflare Pages / Netlify) AND self-contained single-file HTML bundle (`npm run build:single` → `dist-single/index.html`).

---

## 2. Reconciled Cross-Spec Decisions (Locked in `src/types/etude.ts`)

| Topic | Reconciled Canonical Standard | Notes for Wave 2 |
| --- | --- | --- |
| **`SkillId`** | `'shifting' \| 'arpeggios' \| 'double_stops' \| 'crossed_double_stops' \| 'bowing' \| 'agility'` | `validator.ts` / `llmClient.ts` also alias `'double_stops_crossed'` → `'crossed_double_stops'` for LLM tolerance. |
| **`FrictionTag`** | `'intonation' \| 'shifting' \| 'cross_finger' \| 'bowing' \| 'hand_tension' \| 'reading'` | Post-rate toast exposes top 5 (`Intonation`, `Shift`, `Cross-Finger`, `Bowing`, `Tension`); all 6 tracked in mastery & LLM memory. |
| **`ViolinString` & `StringIndex`** | Canonical IR uses `'G' \| 'D' \| 'A' \| 'E'`; `violinTheory.ts` exports `STRING_TO_INDEX` (`0..3`) & `OPEN_MIDI_BY_STRING` (`55, 62, 69, 76`). | Clear JSON for LLMs + fast integer math in biomechanics. |
| **Measure / Event IR** | `Etude.measures: Measure[]` → `events: VoiceEvent[]` → `pitches: PitchSpec[]` | Layout-independent (enables live 13" iPad Portrait ↔ Landscape reflow). Supports `0` (rest), `1` (single), `2` (double stop), and `3` (final tonic resonant chord only). |
| **`PhysicalState`** | `'fresh' \| 'warming_up' \| 'left_hand_recovery' \| 'bow_arm_recovery' \| 'gentle_cooldown'` | Drives strain guardrails, position/span caps, manual UI pills, and LLM Semantic Steer. |
| **Steer Architecture** | **100% Seamless LLM Semantic Steer (`src/engine/steer.ts`)** | **NO fixed regex/keyword parser. NO copy/paste prompt box.** Supports `SteerInput` (`audio` via Gemini `MediaRecorder` OR `text` via Web Speech API / typed input). Returns `status: 'applied' \| 'needs_llm' \| 'error'`. |
| **Providers & Modes** | `provider: 'gemini' \| 'openrouter' \| 'openai' \| 'anthropic' \| 'custom'`, `generationMode: 'steer_local' \| 'full_ai'`, `audioInputMode: 'gemini_native_audio' \| 'web_speech'`, `autoComposeOnNext: boolean` | Live model discovery (`fetchAvailableModels`) + editable custom model ID so user is NEVER stuck on old models. |
| **`StandTheme`** | `'sheet' \| 'stage' \| 'crisp'` (maps to `<html data-theme="...">`) | CSS tokens already configured in `src/index.css`. |
| **`ViewportDensityPreset`** | `'auto' \| 'ipad13-portrait' \| 'ipad13-landscape' \| 'desktop-wide' \| 'compact'` | Paired with `notationScale: 92 \| 100 \| 112`. |
| **Rating Button Copy** | Enum: `too_easy \| just_right \| stretch \| too_hard` → Labels: **`Easy` · `Solid` · `Stretch` · `Rough`** | Warm conservatory phrasing; compact 52px pills on 13" iPad dock. |
| **Keyboard & Pedal Map** | `→`/`PageDown`/`Space` Next · `←`/`PageUp` Prev · `v`/`m` Tap-to-Speak · `/` Typed Steer · `1–4` Rate · `f` Full-Screen Stand Mode · `g` Fingerings · `b` Bowings · `h` Hints · `r` Regenerate · `Esc` Exit/Close | Zero key conflicts; all shortcuts strictly suppressed when focus is inside `input`/`textarea`/`select`. |

---

## 3. Verified VexFlow 4.2.5 ESM API Reference (Node-Tested on This VM)

Installed version: **`vexflow@4.2.5`** (verified via Node 22 ESM import on this VM).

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
  Barline,
  Dot,
  Fraction,
  Modifier,
  StaveHairpin,
  KeySignature,
} from 'vexflow';
```

### Verified Enum Values & Critical Gotchas
- **Backend:** `Renderer.Backends.SVG` (`2`)
- **Voice Mode:** `Voice.Mode.STRICT` (`1`), `Voice.Mode.SOFT` (`2`), `Voice.Mode.FULL` (`3`)
- **Barlines:** `Barline.type.SINGLE` (`1`), `Barline.type.DOUBLE` (`2`), `Barline.type.END` (`3`), `Barline.type.NONE` (`7`)
- **Modifier Positions:** `Modifier.Position.ABOVE` (`3`), `Modifier.Position.BELOW` (`4`)
- **Annotation Justification:** `Annotation.VerticalJustify.TOP` (`1`), `Annotation.VerticalJustify.BOTTOM` (`3`); `Annotation.HorizontalJustify.CENTER` (`2`), `Annotation.HorizontalJustify.LEFT` (`1`)
- **Hairpins:** `StaveHairpin.type.CRESC` (`1`), `StaveHairpin.type.DECRESC` (`2`)
- **Curve Position:** `Curve.Position.NEAR_HEAD` (`1`), `Curve.Position.NEAR_TOP` (`2`)
- **StaveNote modifier signature:** `note.addModifier(modifier, index = 0)`
- **Stave methods verified:** `addClef('treble')`, `addKeySignature(key)`, `addTimeSignature('4/4')`, `setBegBarType(...)`, `setEndBarType(Barline.type.END)`, `setMeasure(n)`
- **Static helpers verified:** `Beam.generateBeams(notes, config)`, `Accidental.applyAccidentals([voice], keySig)`, `Dot.buildAndAttach(notes, { all: true })`
- **All 19 Key Signatures Verified:** `'C'`, `'G'`, `'D'`, `'A'`, `'E'`, `'B'`, `'F'`, `'Bb'`, `'Eb'`, `'Ab'`, `'Am'`, `'Em'`, `'Bm'`, `'F#m'`, `'C#m'`, `'Dm'`, `'Gm'`, `'Cm'`, `'Fm'`

### CRITICAL Verified Articulation Codes (`new Articulation(code)`)
> **WARNING:** `'av'` is **staccatissimo**, NOT up-bow! Up-bow is **`'a|'`**! Verified directly against `vexflow@4.2.5`:

| Musical Mark | Verified Code | VexFlow SMuFL Glyph | Placement |
| --- | :---: | --- | --- |
| **Down-bow (`⊓`)** | `'am'` | `stringsDownBow` | Above (`Modifier.Position.ABOVE`) |
| **Up-bow (`∨`)** | `'a\|'` | `stringsUpBow` | Above (`Modifier.Position.ABOVE`) |
| **Staccato (`.`)** | `'a.'` | `augmentationDot` | Notehead side |
| **Spiccato / Wedge (`▾`)** | `'av'` | `articStaccatissimoAbove/Below` | Notehead side |
| **Accent (`>`)** | `'a>'` | `articAccentAbove/Below` | Above / notehead side |
| **Tenuto (`—`)** | `'a-'` | `articTenutoAbove/Below` | Above / notehead side |
| **Martelé / Marcato (`^`)** | `'a^'` | `articMarcatoAbove/Below` | Above |
| **Harmonic (`o`)** | `'ah'` | `stringsHarmonic` | Above |
| **Fermata (`𝄐`)** | `'a@a'` | `fermataAbove` | Above |

---

## 4. Wave 2 Work-Package Breakdown (Zero-Collision File Ownership)

Five parallel engineers build cleanly against `src/types/etude.ts` (read-only in Wave 2). **Zero overlapping files.**

| WP | Worker Name | Exclusively Owned Files | Primary Deliverables & Required Exports |
| :---: | --- | --- | --- |
| **WP1** | `eng-theory` | `src/engine/violinTheory.ts`<br>`src/engine/validator.ts`<br>`src/engine/__tests__/validator.test.ts` | • `violinTheory.ts`: `OPEN_MIDI_BY_STRING`, `STRING_TO_INDEX`, `INDEX_TO_STRING`, `VIBRATING_STRING_LENGTH_MM`, `neckPosMm(x)`, `spanMm(xA, xB)`, `vexKeyToMidi(key)`, `midiToVexKey(midi, keySig)`, `getKeyInfo(keySig)`, `isValidKeySignature(k)`, `getPositionBounds(pos)`, `getLevelRange(level)`, `getMaxPairSpanMm(level, fLow, fHigh)`, `findBestStringAndFinger(midi, pos, preferString?)`, `durationToTicks(dur, dotted?)`, `measureCapacityTicks(ts)`, `ticksToDurationSequence(ticks)`.<br>• `validator.ts`: `validateEtude(etude)` & `validateAndRepairEtude(rawEtude)` implementing all 5 passes (structural/pitch normalization, exact 16th-tick bar accounting & auto-repair, violin fingerboard/position feasibility, Polo adjacent-string double-stop & `(df, dx)` sign-consistency / millimeter span / crossed-finger transition legality, non-adjacent slur & bounds checks, `double_stops_crossed` alias normalization).<br>• Comprehensive Vitest suite proving valid Kreutzer/Polo studies pass cleanly and malformed/impossible inputs (same-string DS, non-adjacent DS, impossible finger order, bad beat sums, non-adjacent slurs) are deterministically caught & repaired. |
| **WP2** | `eng-composer` | `src/engine/patterns.ts`<br>`src/engine/generator.ts`<br>`src/engine/__tests__/generator.test.ts` | • `patterns.ts`: Kreutzer & Polo harmonic progressions (Classical drive, circle-of-fifths, Polo cantabile with suspensions, chromatic shifting ladder, bariolage pedal), 12 Kreutzer #2 bowing permutations (`k2_detache` .. `k2_cross_accent_slur`), scale/chord spellers with proper harmonic/melodic minor leading tones, and musical title/character/coaching-cue templates.<br>• `generator.ts`: `generateAlgorithmicEtude(plan: WorkoutPlan): Etude` (plus seeded PRNG `mulberry32`). Covers ALL 6 `SkillId`s (`shifting`, `arpeggios`, `double_stops`, `crossed_double_stops`, `bowing`, `agility`) across Levels 1–10 and 8/12/16 bars. Enforces **Gate M0 (Anti-Ševčík)**: real chord changes every 1–2 bars, singable melodic/compound-melody contour, climax around 65–78%, expressive dynamics/hairpins, authentic Polo crossed-finger mechanics (`interlock_3rds`, `shared_finger_swap`, `anchor_crossing`), Kreutzer shifting/arpeggios/bowing/bariolage, and satisfying `V(7)→I/i` tonic cadences. Every output passes `validateAndRepairEtude()` with zero remaining `error`s.<br>• Vitest suite generating across all 6 skills × Levels 1, 3, 5, 7, 10 × 8/12/16 bars verifying zero validation errors, exact bar sums, harmonic variety, and `<15ms` average generation speed. |
| **WP3** | `eng-adaptive` | `src/engine/storage.ts`<br>`src/engine/adaptive.ts`<br>`src/engine/steer.ts`<br>`src/engine/llmClient.ts`<br>`edge-proxy/worker.ts`<br>`src/engine/__tests__/adaptive.test.ts` | • `storage.ts`: `loadProfile()`, `saveProfile()`, `createDefaultProfile(preset?)`, `loadLlmConfig()`, `saveLlmConfig()`, `exportProfileJson()`, `importProfileJson()`, `toggleBookmark()`, `resetProfile()`. Keys stay strictly separate (`generative_etudes_llm_config_v1`) and NEVER leak into exported backups.<br>• `adaptive.ts`: `createInitialSession()`, `recordFeedback(profile, session, etude, rating, tags)`, `undoLastFeedback(...)`, `applyManualPhysicalState(session, state)`, `applyManualFocusMode(session, mode)`, `applySteerProfileAdjustments(profile, adjustments)`, `selectNextWorkoutPlan(profile, session, request?)`, `buildPlayerMemoryBrief(profile, session)` (~250–350 token distilled longitudinal profile including `steerLog`), `SKILL_META` display metadata. Implements continuous `1.0–10.0` updates, friction EMA + micro-adaptations, no back-to-back `lhStrain >= 4` in Auto Mix, rolling 3-etude strain cap `<= 10`, and `SessionSteer` TTL countdown.<br>• `llmClient.ts`: Seamless multi-provider direct-browser BYOK client (`gemini`, `openrouter`, `openai`, `anthropic`, `custom`) with:<br>  - `fetchAvailableModels(config): Promise<LlmModelInfo[]>` (live `GET /v1beta/models` for Gemini, `GET /api/v1/models` for OpenRouter, `GET /v1/models` for OpenAI/Custom, curated latest presets + editable model ID for Anthropic — NEVER locked to old models!)<br>  - `testLlmConnection(config): Promise<{ ok: boolean; latencyMs?: number; message: string }>`<br>  - `callLlmJson(config, systemPrompt, userParts)` supporting BOTH text parts AND Gemini native audio `inlineData: { mimeType, data }`!<br>  - `generateLlmEtude(plan, profile, config, freeformPrompt?): Promise<Etude>` with 1 corrective retry + `validateAndRepairEtude()` safety firewall.<br>• `steer.ts`: **100% LLM Semantic Steer ONLY (ZERO fixed rule-based/regex offline NLU parser, ZERO copy/paste prompt UI!)**: `executeSemanticSteer(input: SteerInput, ctx: SteerContext, config: LlmProviderConfig): Promise<SteerResult>` and `parseSemanticSteerResponse(rawJson, fallbackTranscript, ctx)`. Routes native audio clips (`MediaRecorder` `audio/mp4` / `audio/webm`) directly to Gemini multimodal `generateContent`, or spoken/typed text to ANY of the 5 providers. Respects `generationMode: 'steer_local' | 'full_ai'`. Returns `{ status: 'needs_llm', ... }` cleanly when no key is saved.<br>• `edge-proxy/worker.ts`: Optional tiny zero-cost Cloudflare Worker CORS/key-proxy template for users who ever want a personal edge endpoint.<br>• Vitest suite testing mastery rating updates, strain guardrails, memory distillation, `needs_llm` handling, mocked Gemini native-audio & OpenRouter structured JSON steer responses, model list normalization, and storage round-trip. |
| **WP4** | `eng-engraver` | `src/notation/vexRenderer.ts`<br>`src/notation/__tests__/vexRenderer.test.ts` | • `vexRenderer.ts`: `computeScoreLayout(etude, width, height, options): ScoreLayout` and `renderEtudeSvg(container, etude, options): ScoreLayout`.<br>• Uses ONLY verified `vexflow@4.2.5` ESM imports and verified articulation codes (`'am'` down-bow, `'a\|'` up-bow, `'a.'` staccato, `'av'` spiccato, `'a>'` accent, `'a-'` tenuto, `'a^'` martelé, `'ah'` harmonic, `'a@a'` fermata).<br>• Enforces **13" iPad Portrait** (`4×3` / `4×4`), **13" iPad Landscape** (`3×4` / `2×4`), **Desktop**, and **Compact** zero-scroll viewBox scaling (`preserveAspectRatio="xMidYMid meet"`), `1.30×` / `1.15×` first-bar width compensation, treble clef + key sig on EVERY system, time sig on Bar 1 only, final `Barline.type.END`, beat-aligned beaming (`breakBeam` respected), key-aware `Accidental.applyAccidentals` + courtesy accidentals, strict inside-out vertical stacking (Dynamics/Hairpins below; Articulations → Slurs → **Vertically Stacked Double-Stop Fingerings** + shift dash `–3` + crossed-finger `×` hint → Bowings → Position/String indicators above), reflow-safe cross-system slur/hairpin splitting, and instant theme ink recoloring (`sheet` `#1A1816`, `stage` `#EFEAE0`, `crisp` `#0A0A0A`).<br>• Vitest + `jsdom` suite testing `computeScoreLayout` across 13" iPad Portrait (`1024×1366`), 13" iPad Landscape (`1366×1024`), Desktop (`1440×900`), and Compact (`390×844`) + SVG DOM smoke render verifying zero VexFlow exceptions across all 6 skills and double stops. |
| **WP5** | `eng-ui` | `src/hooks/useVoiceSteer.ts`<br>`src/components/ScoreStage.tsx`<br>`src/components/TopBar.tsx`<br>`src/components/ActionDock.tsx`<br>`src/components/VoiceSteerOverlay.tsx`<br>`src/components/WorkoutMixDrawer.tsx`<br>`src/components/AiComposerDrawer.tsx`<br>`src/components/HistoryDrawer.tsx`<br>`src/components/StandDisplayPopover.tsx`<br>`src/App.tsx` | • `useVoiceSteer.ts`: Dual-capture between-etude voice hook (mic strictly OFF during play!):<br>  - When `audioInputMode === 'gemini_native_audio'` (default for Gemini): captures a crisp single utterance via `MediaRecorder` (`audio/mp4` on iPadOS Safari, `audio/webm` on Chrome, tap to start / tap to stop or auto-stop on silence/max 12s) -> encodes base64 `{ kind: 'audio', audioBase64, mimeType }`!<br>  - When `audioInputMode === 'web_speech'` (OpenRouter/OpenAI/Anthropic/Custom or fallback): single-utterance `SpeechRecognition` / `webkitSpeechRecognition` (`continuous = false`, `interimResults = true`) -> `{ kind: 'text', transcript }`.<br>• `ScoreStage.tsx`: Full-bleed archival paper card (≥80% viewport height), Urtext header (*Tempo* + serif Title), toggleable 1-line musical cue, `ResizeObserver` (debounced 80ms) calling `renderEtudeSvg`, calm AI composing shimmer pill, zero scroll.<br>• `TopBar.tsx`: Ultra-slim `52–56px` conservatory bar with brand monogram, skill/style/key/level chip, dismissible Active Steer badge (`LH Recovery · Bow-Focused [×]`), session dots, and 5 crisp icon triggers (Bookmark, Workout Mix, AI Settings/Composer, History, Stand Display).<br>• `ActionDock.tsx`: Tactile `78–84px` + safe-area dock — **ZERO audio output buttons**! Left: Previous `[←]` + `[⌨ Steer]` typed-steer popover trigger. Right (bow-hand zone, mirrorable): `Easy · Solid · Stretch · Rough` (`52px` pills), **`[🎙 Speak]` (`56px` tap-to-speak pill)**, and **`Next Etude →` (`56×160px+` Luthier Burgundy CTA)**.<br>• `VoiceSteerOverlay.tsx`: Calm listening pill (audio waveform / live interim transcript), semantic steer confirmation pill (`coachingReply` + Undo), compact typed-steer popover for quiet rooms, and **frictionless 1-field Connect AI sheet** when tapping mic without a key (NO clunky copy/paste prompt UI!).<br>• `WorkoutMixDrawer.tsx`: Auto Musical Mix hero card, manual Physical State buttons (`Fresh`, `LH Recovery`, `Bow Arm Recovery`), 6 Kreutzer/Polo focus presets, clean **6-axis SVG Skill Radar** + mastery bars + onboarding/level comfort controls.<br>• `AiComposerDrawer.tsx`: Clean 2-tab seamless drawer (`Compose & Memory` + `AI Providers & Models` — NO clunky copy/paste tab!):<br>  - Provider cards for **OpenRouter**, **Google Gemini (Native Audio)**, **Anthropic**, **OpenAI**, and **Local / LAN / Edge Proxy**, each with API Key input, **live `Fetch Models` button** + editable model ID, **live `Test Connection`** ping with green checkmark, `Generation Mode` toggle (`AI Steer + Local Melodic` vs `Full AI Etude Composer`), `Voice Capture` toggle (`Gemini Native Audio` vs `Browser Speech`), and `Auto-compose on Next` toggle.<br>  - Transparent **Distilled Player Memory** viewer + Export/Import/Reset profile.<br>• `HistoryDrawer.tsx`: `Recent` & `Saved ★` tabs with 1-tap `Open on Stand`.<br>• `StandDisplayPopover.tsx`: 3 Reading Theme tiles (`Sheet`/`Stage`/`Crisp`), 5 Layout Presets, `92%/100%/112%` Scale, live `Fingerings`/`Bowings`/`Hints`/`Cue` toggles, `1-Tap Rate & Advance`, `Mirror Dock`, `Enter Full-Screen Stand Mode`, pedal cheat-sheet.<br>• `App.tsx`: Wires `storage`, `adaptive`, `generator`, `steer`, `llmClient`, `ScoreStage`, 1-tap Rate & Advance with 5s floating Undo + Friction Tag toast, Full-Screen Stand Mode (edge tap zones + floating corner pill), and input-safe Bluetooth foot-pedal / keyboard shortcuts. |

---

## 5. Acceptance Criteria & Multi-Layer Verification Plan (Wave 3)

Before declaring victory, every single gate below MUST pass:

### Gate 1 — Static & Build Integrity
- `npx tsc --noEmit` exits `0` with zero errors (`strict: true`, `noUnusedLocals`, `noUnusedParameters`).
- `npm run build` produces clean `dist/` static bundle (ready for GitHub Pages / Cloudflare Pages / Netlify + iPad Safari Add to Home Screen).
- `npm run build:single` produces clean self-contained `dist-single/index.html`.
- Codebase grep confirms **zero** `AudioContext`, `webkitAudioContext`, or audio-output synth/metronome/drone files.
- Codebase grep confirms **zero** regex/keyword offline steer parser in `src/engine/steer.ts` and **zero** clunky Copy Prompt / Paste JSON UI.

### Gate 2 — Automated Vitest Suite (`npm test`)
1. **Biomechanical Validator Tests (`validator.test.ts`):** Adjacent-string double stops, `(df, dx)` sign consistency, millimeter span bounds, Polo crossed-finger rules, exact 16th-tick repair, non-adjacent slur rejection.
2. **Melodic Composer Matrix (`generator.test.ts`):** All 6 `SkillId`s × Levels `{1, 3, 5, 7, 10}` × `{8, 12, 16}` bars → 100% pass `validateEtude()` with zero errors, `<15ms` average generation, active harmonic progressions, and tonic cadences.
3. **Adaptive, Storage, Multi-Provider LLM & Semantic Steer Tests (`adaptive.test.ts`):** Mastery updates, strain guardrails, memory distillation, `needs_llm` clean handling, Gemini native-audio payload construction, OpenRouter/OpenAI/Anthropic request formatting, live model list parsing, and storage export/import excluding API keys.
4. **VexFlow SVG Layout & Engraving Tests (`vexRenderer.test.ts`):** Zero-scroll `computeScoreLayout()` across 13" iPad Portrait (`1024×1366`), 13" iPad Landscape (`1366×1024`), Desktop (`1440×900`), and Compact (`390×844`) + SVG DOM smoke render with zero VexFlow exceptions.

### Gate 3 — Musicality & Engraving Audit (`musician` + `ux-designer` Review)
- **Gate M0 (Anti-Ševčík):** Generated scores across all 6 skills read as genuine, singable, fun Kreutzer/Polo miniature studies.
- **Engraving Audit:** Vertically stacked double-stop fingerings (never `3/1`), `'am'` down-bow & `'a|'` up-bow glyphs, clef+key on every system, time sig on bar 1 only, final double barline, zero modifier collisions.

### Gate 4 — Live Headless Browser E2E & Multi-Viewport Visual Inspection (Playwright + Chrome)
Run a live Vite preview server and inspect real Playwright screenshots + DOM geometry across:
1. **13" iPad Portrait (`1024 × 1366`):** `scrollHeight <= innerHeight`, Score Stage ≥85% height, pure SVG ≥80% height, zero console errors, 3–4 crisp systems, bow-hand dock alignment (`Next Etude →` ≥56px, `[🎙 Speak]` ≥56px).
2. **13" iPad Landscape (`1366 × 1024`):** `scrollHeight <= innerHeight`, 2–3 wide systems, Full-Screen Stand Mode (`f`) expands score ≥95% with working corner pill.
3. **Desktop (`1440 × 900`) & Compact (`390 × 844`):** Clean centered layout, zero dock wrap collisions, zero overflow.
4. **Interactive Flows:**
   - 1-tap `Next Etude →` & 1-tap `Stretch` rating (advances + shows Undo/Friction toast; Undo restores previous etude).
   - Theme switching (`Sheet` → `Stage` → `Crisp`) cleanly recolors both UI and VexFlow SVG ink.
   - Live overlay toggles (`Fingerings`, `Bowings`, `Hints`) re-render the same score without regenerating notes.
   - Tapping `[🎙 Speak]` without an API key opens the calm 1-field **Connect AI** setup sheet (zero clunky copy/paste!).
   - Workout Mix Drawer (6-axis Skill Radar + manual `LH Recovery` / `Polo Crossed-Finger` controls) and AI Settings Drawer (5 provider alternatives, live Fetch Models, Generation Mode toggle, Distilled Memory) work cleanly end-to-end.
