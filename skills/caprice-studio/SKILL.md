---
name: caprice-studio
description: Run Caprice Studio in AGY Harness Mode (zero API key) so AGY subagents compose, validate, steer, and push violin etudes directly onto the live music stand via the Vite bridge.
---

# Caprice Studio — AGY Harness Mode

Use this skill when driving **Caprice Studio** inside an AGY session without requiring a Google AI Studio API key. The Vite dev/preview server exposes a local bridge under `/__agy/*` backed by `.agy-bridge/` (gitignored), allowing AGY agents to respond to UI requests and push scores directly onto the live `ScoreStage`.

## 1. Build & Start the Bridge Server

From the repository root:

```bash
npm run build
npm run preview
```

Start `npm run preview` as a background daemon (`IsDaemon: true`) on port `4173` (or `npm run dev` during active development).

Verify the bridge is live:

```bash
curl -s http://localhost:4173/__agy/health
# -> {"ok":true,"mode":"agy-harness"}
```

In the Caprice Studio UI, open **Journal & AI → AI Backend** and select **AGY Harness (No API Key)** (status pill shows `Connected`).

## 2. Watch for Incoming UI Requests

Launch the reactive watcher in the background:

```bash
node scripts/agy_bridge_watch.mjs
```

When the violinist taps **Next**, **Compose**, or **Steer**, the UI posts to `POST ./__agy/request`, which writes `.agy-bridge/pending/<id>.json`. The watcher prints `{ path, request }` to stdout and exits `0`, waking your agent immediately.

Each request envelope has:

```json
{
  "id": "agy_...",
  "kind": "compose_etude | pick_classic | semantic_steer | prefetch_refill | json",
  "steerKey": "studio_auto_a1b2c3d4",
  "createdAt": "2026-...",
  "payload": { ... }
}
```

## 3. Recommended Fast Models (Low-Latency Subagents)

To keep steering, Classic picks, and background prefetching snappy without burning heavy reasoning quota, pin worker subagents to lightweight fast models:

| Request Kind | Recommended Model | Why |
| --- | --- | --- |
| `semantic_steer` | **`gemini-4-hydrogen-low`** | Sub-second structured JSON steering & holistic note updates |
| `pick_classic` | **`gemini-4-hydrogen-low`** | Fast candidate selection + bowing variant + 1-line coaching reply |
| `compose_etude` / `prefetch_refill` | **`gemini-4-hydrogen-low`** or **`gemini-3-flash`** | Fast musical etude generation validated by `validateAndRepairEtude` |

## 4. Handle Each Request Kind

Delegate musical composition or steering to a fast subagent (or handle directly), then write the JSON result to `.agy-bridge/responses/<id>.json` atomically and delete `.agy-bridge/pending/<id>.json`:

1. **`compose_etude`**:
   - Read `payload.systemPrompt`, `payload.userPrompt`, `payload.plan`, and `steerKey`.
   - Prefer the **plan-first Compact Violin Bar DSL** JSON shape (`blueprint` → `keySignature` / `timeSignature` / `tempoBpm` / `tempoMarking` → `bars: string[]` → `title` / `subtitle` / `coachingNote` / `practiceFocus` written *after* `bars`). Legacy full `measures` JSON is also accepted for backward compatibility.
   - Use compact bar syntax (e.g. `I | !mf dn (D4:2 A4:2) B4:2@A1 A4:2@A0`, Polo double stops `D4+B4:4@D0+A1`, oblique ties `B4~:4+D5:4@3+1x`, explicit pedagogical fingerings `@A4`, `@E0`, `@1-3`, `@+4`, `[III]`, `{sul G}`, inline `[cresc]..[/cresc]`). Explicit `@string`/`@finger` anchors are preserved verbatim by the pedagogy-first compiler while unmarked routine notes are solved smoothly around them.
   - Match the exact `barCount`, `keySignature`, `timeSignature`, `maxPosition`, tonal chord progression, V(7)→I/i cadence, and zero historical composer names in `title`/`subtitle`.
   - Validate before writing using `hydrateRawEtude` (`src/engine/llmClient.ts`) + `validateAndRepairEtude` (`src/engine/validator.ts`, with plan constraints) so `report.valid === true`, `report.destructiveRepairCount <= 2`, and `report.quality?.passed === true`.
   - Write the JSON object (compact DSL or validated `Etude`) to `.agy-bridge/responses/<id>.json`.
   - After serving the immediate response, proactively pre-generate up to **`N = 3`** follow-up etudes for the same `steerKey` via `POST /__agy/prefetch` so the next 3 **Next** taps resolve in **<5 ms (0 ms perceived latency)**!

2. **`pick_classic`**:
   - Read `payload.candidates`, `payload.recentIds`, `payload.activeSteer`, `payload.userPrompt`, and `steerKey`.
   - Choose an `excerptId` strictly from `payload.candidates` (and optional `bowingVariant` if `supportsBowingVariants === true`: `"detache" | "slur_2_2" | "slur_3_1" | "slur_1_3" | "slur_4" | "martele"`) plus a concise 1-sentence `coachingReply`.
   - Write `{ "excerptId": "...", "bowingVariant": "...", "coachingReply": "..." }` to `.agy-bridge/responses/<id>.json`.

3. **`semantic_steer`**:
   - Read `payload.input`, `payload.contextText`, `payload.systemPrompt`, and `payload.userParts`.
   - Return the structured steer JSON (`transcript`, `coachingReply`, `sessionSteer`, `inferredFrictionTags`, `updatedShortTermNotes`, `updatedLongTermNotes`, `nextRequestOverrides`, `commands`, `shouldAdvance`) to `.agy-bridge/responses/<id>.json`.
   - Note: the UI automatically calls `POST /__agy/prefetch/clear` whenever the violinist re-steers, clears steer, switches Classics/Studio, or toggles authors/favorites.

4. **`prefetch_refill`** (Background Top-Up Signal — no response file needed):
   - Triggered automatically in two ways:
     1. **Eager Warm (`POST /__agy/prefetch/warm`)**: On mount, after every Next tap, and immediately after any steer or filter change, the UI calls `POST ./__agy/prefetch/warm` for **both** `kind: "pick_classic"` AND `kind: "compose_etude"` so Next Classic and Next Studio are always pre-computed ahead of time.
     2. **Instant Cache Hit (`POST /__agy/request`)**: Whenever a request hits `.agy-bridge/prefetch/` for `(kind, steerKey)`, the bridge returns `{ id, status: "ready", response }` in 1 round-trip and enqueues a refill if `buffered < 3`.
   - Both paths write an idempotent `.agy-bridge/pending/refill_<kind>_<safeSteerKey>.json` file (never duplicating an existing pending refill for the same `(kind, steerKey)`) with `kind: "prefetch_refill"` and:
     ```json
     {
       "targetKind": "compose_etude | pick_classic",
       "steerKey": "studio_auto_a1b2c3d4",
       "buffered": 0,
       "target": 3,
       "payload": { ... }
     }
     ```
   - Read `payload.targetKind` (`"compose_etude"` or `"pick_classic"`), `payload.steerKey`, `payload.buffered`, `payload.target`, and `payload.payload`.
   - Delete `.agy-bridge/pending/refill_<kind>_<safeSteerKey>.json`, then generate `target - buffered` fresh validated responses (using `gemini-4-hydrogen-low` or `gemini-3-flash`) and store each one via `POST /__agy/prefetch` so 3 Studio etudes AND 3 Classic picks stay buffered ahead until the violinist re-steers.

After responding, remove `.agy-bridge/pending/<id>.json` and restart `node scripts/agy_bridge_watch.mjs` in the background to await the next request.

## 5. Prefetch Queue API (`N = 3` Dual Instant Next)

The bridge maintains isolated per-`(kind, steerKey)` FIFO queues under `.agy-bridge/prefetch/<kind>__<safeSteerKey>__<ts>_<rand>.json` (capped at 3 items per `(kind, steerKey)` so Studio `compose_etude` and Classic `pick_classic` buffers never collide):

```bash
# 1. Eagerly warm a (kind, steerKey) buffer (idempotent: queues refill_<kind>_<safeSteerKey>.json if buffered < target)
curl -s -X POST http://localhost:4173/__agy/prefetch/warm \
  -H "Content-Type: application/json" \
  -d '{"steerKey":"studio_auto_a1b2c3d4","kind":"compose_etude","target":3,"payload":{...}}'
# -> {"ok":true,"buffered":0,"target":3,"queued":true}

# 2. Buffer a pre-generated etude (or classic pick) for instant Next delivery
curl -s -X POST http://localhost:4173/__agy/prefetch \
  -H "Content-Type: application/json" \
  -d '{"steerKey":"studio_auto_a1b2c3d4","kind":"compose_etude","response":{...validated Etude JSON...}}'
# -> {"ok":true,"steerKey":"studio_auto_a1b2c3d4","kind":"compose_etude","buffered":1,"target":3}

# 3. Check how many items are currently buffered for a (kind, steerKey)
curl -s "http://localhost:4173/__agy/prefetch/status?steerKey=studio_auto_a1b2c3d4&kind=compose_etude"
# -> {"steerKey":"studio_auto_a1b2c3d4","kind":"compose_etude","buffered":3,"target":3}

# 4. Clear stale prefetched items (optional keepSteerKey or keepSteerKeys preserves matching items)
curl -s -X POST http://localhost:4173/__agy/prefetch/clear \
  -H "Content-Type: application/json" \
  -d '{"keepSteerKeys":["studio_auto_a1b2c3d4","classics_auto_e5f60718"]}'
# -> {"ok":true,"cleared":2,"kept":6,"target":3}
```

## 6. Push Directly onto the Live Music Stand

You can also push an etude or Classic selection proactively (without waiting for the user to click Next) via `POST /__agy/push`:

```bash
# Push a composed Etude directly onto the ScoreStage
curl -s -X POST http://localhost:4173/__agy/push \
  -H "Content-Type: application/json" \
  -d '{"type":"etude","etude":{...},"coachingReply":"Fresh G minor Polo sixths study ready on your stand."}'

# Push a Classic repertoire excerpt directly onto the ScoreStage
curl -s -X POST http://localhost:4173/__agy/push \
  -H "Content-Type: application/json" \
  -d '{"type":"classic","excerptId":"kreutzer_2","bowingVariant":"slur_2_2","coachingReply":"Kreutzer #2 with 2+2 slurs."}'
```

The browser subscribes to `GET ./__agy/events` (`EventSource`), validates any pushed etude through `validateAndRepairEtude`, and renders it immediately on the stand.
