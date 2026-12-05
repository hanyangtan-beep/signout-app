# Han Bridge Protocol v2 — Shared Spec for Han Slide, Han Sign-out & PathExam

> **Status:** v2.1 (5 December 2026) — shared design contract across `hanyangtan-beep/han-slide`, `hanyangtan-beep/signout-app` and `hanyangtan-beep/pathexam`.
> **Privacy rule:** All examples in this document use made-up accessions (`26ZZ012345`) and made-up clinical stems (`F42`). Never add real accessions, lab numbers, patient details, secrets, pairing codes or private Tailscale hostnames to this file or any copy of it.

---

## 1. Plain-English Overview

All three apps stay independent in their own repositories, each doing what it does best:

- **Han Slide** (native macOS app) is the **120 Hz Metal microscope, calibrated quantitative scorer, local bridge host and Teaching Transfer Airlock**.
- **Han Sign-out** (GitHub Pages web app) is the **clinical synoptic reporting desk** (140 CAP/WHO/QMH templates, 120 with illustrated reference galleries, and Google Drive storage).
- **PathExam** (Python + web app on the Mac mini over private Tailscale HTTPS) is the **2027 Dual-Fellowship Exam coach** for **FRCPath Histopathology** (Part 1 SBA/EMQ in March 2027 + Part 2 six-component practical in Autumn 2027) and **HKCPath Anatomical Pathology** (Essays in July, Practical in August, Viva in September 2027) — combining timed mocks, medical biopsy drills, viva simulator, essay bank, unified mastery score, 130-entity Wish List and remote tile server.

**Han Bridge v2** extends Han Slide's existing local loopback listener (`127.0.0.1:47321`, built in Batch 2.15 for proofreading) so the three apps can work in real time on the same Mac, while **intelligent exam grading and live viva interrogation** run on the **Gemini 4 family (`gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`, `gemini-4-live`)** via your existing Vertex AI Cloud Run proxy (`signout-vertex-proxy`) — working both through the bridge on Mac and directly from PathExam on iPad/Tailscale, with local PPLX 27B kept as an automatic offline fallback.

---

## 2. Architecture & Security Rules

### 2.1 Transport & Backwards Compatibility
- **Address:** `http://127.0.0.1:47321` only (never binds to `0.0.0.0` or any network interface). Off by default until switched on in **Han Slide › Settings › Han Bridge** (formerly Proofreading).
- **Backwards compatible:** Existing `v1` endpoints (`GET /v1/status`, `POST /v1/proofread`) keep their exact request and response shapes so older builds of Han Sign-out continue working unchanged.
- **Host header guard:** Must be `127.0.0.1:47321` or `localhost:47321`. Any other `Host` returns `403` with no CORS headers.
- **Origin allowlist (browser calls):**
  - `https://hanyangtan-beep.github.io` (Han Sign-out)
  - `http://127.0.0.1:8765`, `http://localhost:8765` (live PathExam on Mac mini)
  - `http://127.0.0.1:8766`, `http://localhost:8766` (PathExam dev copy)
  - Optional: one user-configured private Tailscale HTTPS origin for PathExam, saved locally in macOS Settings/Keychain on that Mac only (and configured via Cloud Run `EXTRA_ALLOWED_ORIGINS` env var on `signout-vertex-proxy`, never committed to GitHub).
  - Responses echo **only** the verified allowed `Origin` in `Access-Control-Allow-Origin`, with `Vary: Origin`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `Access-Control-Allow-Private-Network: true`. Refused origins receive `403` with **no** CORS headers.
- **Pairing code:** Every non-`OPTIONS` request carries `Authorization: Bearer <XXXX-XXXX-XXXX-XXXX>`, checked in constant time against this Mac's 80-bit pairing code (`ProofreadLink.codesMatch`).
- **One AI request at a time locally:** Local PPLX 27B requests still serialise through Han Slide's single helper gate (`429` if busy). Vertex AI cloud proxy requests run asynchronously with explicit timeouts and rate-limit handling.

### 2.2 Three-Tier Privacy Boundary (Clinical · Local Teaching Bank · Cloud / GitHub)
- **Tier 1 — Clinical Zone (`/v1/proofread`, `/v2/clinical/*`):** Diagnostic reports, block keys, part focus, scores and completeness checks stay strictly in memory, in Han Slide's local encrypted SSD library, or in your private Han Sign-out Drive. **PathExam origins are refused (`403`) on all `/v2/clinical/*` and `/v1/proofread` routes.**
- **Tier 2 — Private Local Teaching Bank (`/v2/viewer/*`, `/v2/teaching/export` on your Macs / LaCie BD):**
  - **Keeps `accession`, exact `age`, `sex` and `site`** — matching PathExam's `<accession> <age><sex> <site> <diagnosis>` convention and Han Slide Decision 16 (Teaching cases keep an accession). These stay strictly local on your encrypted Macs and LaCie BD so PathExam can build realistic clinical stems, group multi-slide cases (H&E + IHC), detect duplicates and link back to your glass archive when needed.
  - **Excludes** patient names, HKIDs, dates of birth, phone numbers and full clinical report prose.
  - **Hidden during Blind Exams:** While `/v2/viewer/open-blind` is active, Han Slide hides the accession, filename, folder name and slide label on screen, showing only the clinical stem (`age`, `sex`, `site`) until you click Reveal.
  - **Explicit transfer preview:** Moving a diagnostic case into your local PathExam bank via **Capture for PathExam** or **Send Pearl** always shows an on-screen preview confirming the exact fields (`accession`, `age`, `sex`, `site`, `diagnosis`, crops/slide link and whether to keep or exclude the label/macro image locally) before anything is written.
- **Tier 3 — Cloud AI, GitHub & Diagnostics:**
  - **Cloud AI (`signout-vertex-proxy` / Gemini 4):** Sends `age`, `sex` and `site` (essential clinical context for pathology reasoning) alongside the study prompt, but **never sends `accession` (`S26-12345` or `26ZZ012345`), filenames, patient names, HKIDs, DOBs or phone numbers** (enforced by `scrubPHI` client-side and `checkPhi` server-side).
  - **GitHub repositories, Diagnostics & logs:** Strictly **zero real case data** — never real accessions, never real age/sex/site tied to real cases, never real labels, never report text, audio or prompts. Diagnostics record **counts and timings only**.

---

## 3. Intelligent AI Routing — Gemini 4 Family (Carbon · Neon · Hydrogen · Live)

PathExam's fellowship exam tasks route through `signout-vertex-proxy` to the **Gemini 4 lineup** — **`gemini-4-carbon`** (`"highest"`) for highest-stakes grading, **`gemini-4-neon`** (`"neon"`) for fast deep tutoring/diffs, **`gemini-4-hydrogen`** (`"fast"`, alias `"flash"`) for bulk/batch generation, **`gemini-4-live`** (`"live"`) for real-time voice vivas, **`gemini-3.8-flash-tts`** for multi-speaker audio, and **`gemini-embedding-2`** for multimodal visual+text mimic search — while keeping local PPLX 27B as an automatic offline fallback on Mac.

### 3.1 Model Tiers by Task

| Task ID | Purpose | Default Backend & Model Tier | Thinking Level | Transport & Limit | Offline Fallback (Mac only) |
| --- | --- | --- | --- | --- | --- |
| `exam_viva_live` | Real-time spoken viva interrogation (HKCPath Viva + FRCPath Part 2 Macro, Frozen & OSPE 1) with sub-second turn-taking, mid-sentence barge-in, prompt ladder pacing and optional live slide viewport frames | Vertex AI proxy → **`gemini-4-live`** (`modelTier: "live"`) | `LOW` or `MEDIUM` *(background reasoning while speaking)* | Bidirectional WebSocket (`wss://<proxy>/v1/live/viva`), hard station timer (default 8 min, ceiling 15 min) | Static 60 s audio recorder + prompt ladder |
| `exam_viva_debrief` | Post-bell structured audit of the full viva transcript against the station's 10 anchors, pressure test and WHO/ICCR/RCPath rules | Vertex AI proxy → **`gemini-4-carbon`** (`modelTier: "highest"`) | `HIGH` | REST `POST /v1/ai`, `maxOutputTokens >= 4096` (default 8192) | Local PPLX 27B *(labelled "Offline draft")* |
| `exam_essay` | Grade a timed HKCPath essay dump against a topic's must-mention fact skeleton (with Context Caching on rubrics) | Vertex AI proxy → **`gemini-4-carbon`** (`modelTier: "highest"`) | `HIGH` | REST `POST /v1/ai`, `maxOutputTokens >= 8192` (default 12000) | Local PPLX 27B *(labelled "Offline draft")* |
| `exam_mcq_emq` | Generate FRCPath Part 1 Single-Best-Answer MCQs, image-SBAs and Extended Matching Questions targeting weakest unified mastery topics | Vertex AI proxy → **`gemini-4-carbon`** (`"highest"`) or **`gemini-4-hydrogen`** (`"fast"`) | `HIGH` / `MEDIUM` | REST `POST /v1/ai` or Batch API *(50% cheaper)* | Cached question bank |
| `exam_answer_diff` | Compare a mock slide answer against `HISTOLOGY / IHC / DDx / EXAM PEARL` notes (handling pathology synonyms) | Vertex AI proxy → **`gemini-4-neon`** (`modelTier: "neon"`) | `MEDIUM` | REST `POST /v1/ai`, `maxOutputTokens >= 4096` | Local PPLX 27B *(labelled "Offline draft")* |
| `exam_note_draft` | Draft structured `HISTOLOGY / IHC/MOLECULAR / EXAM PEARL / DDx` text for a teaching export | Vertex AI proxy → **`gemini-4-neon`** (`modelTier: "neon"`) | `MEDIUM` | REST `POST /v1/ai`, `maxOutputTokens >= 4096` | Local PPLX 27B *(labelled "Offline draft")* |
| `exam_audio_digest` | Generate a personalised 5-minute two-speaker commute podcast (or narrated slide walkthrough) covering today's missed stations/anchors | Vertex AI proxy → **`gemini-3.8-flash-tts`** *(multi-speaker)* | — | REST `POST /v1/tts`, returns audio base64 + MIME type | Pre-generated MP3 library |
| `exam_multimodal_embed` | Index tissue viewport crops, structured notes and lessons into one shared visual+text look-alike search space | Vertex AI proxy → **`gemini-embedding-2`** | — | REST `POST /v1/embed`, 768–3072 dims | Text keyword search |
| `proofread` *(existing v1)* | Full clinical report proofreading for Han Sign-out | Local PPLX 27B *(or Vertex proxy when chosen in Settings)* | — | Local loopback, `maxOutputTokens: 1400` | — |

> **Abstract tier vocabulary:** Clients send `"highest"`, `"neon"`, `"fast"` (backwards-compatible alias `"flash"`), or `"live"` rather than hardcoded model snapshots, so upgrading `signout-vertex-proxy` env vars (`MODEL_CARBON`, `MODEL_NEON`, `MODEL_HYDROGEN`, `MODEL_LIVE`, `MODEL_TTS`, `MODEL_EMBED`) upgrades all three apps at once.

### 3.2 Two Ways PathExam Reaches the Examiner AI
1. **Direct to `signout-vertex-proxy` (recommended for iPad / iPhone / remote Tailscale use):** PathExam connects to `POST <vertexProxyURL>/v1/ai` (REST grading), `POST <vertexProxyURL>/v1/tts`, `POST <vertexProxyURL>/v1/embed`, and `wss://<vertexProxyURL>/v1/live/viva` (real-time Gemini Live voice WebSocket) using a Google OAuth Bearer token, running `scrubPHI` first so `age`, `sex` and `site` pass cleanly while accessions and patient identifiers are stripped.
2. **Through Han Bridge (`POST http://127.0.0.1:47321/v2/exam/grade` on Mac):** Routes REST grading through Han Bridge, reusing Han Slide's refreshed Google OAuth Keychain token with automatic fallback to local PPLX 27B offline.

### 3.3 Privacy Guard Before Cloud Calls
Before any `exam_*` text or viewport image leaves the Mac or Mac mini for Vertex AI (REST or Live WebSocket), clients and `signout-vertex-proxy` keep medically relevant stems (`age`, `sex`, `site`, e.g. `"F42, thyroid nodule"`) and strip/block every direct identifier (`accession` in both `S26-12345` and `26ZZ012345` formats, HKID patterns, honorific + surname, HK phone numbers, DOB mentions, and slide label/macro photos). Any forbidden pattern is rejected with `400` (`phi_blocked`) before Vertex AI is called.

---

## 4. Endpoint Specification

### 4.1 Discovery & Status (`GET /v1/status`)
Backwards compatible with `api: 1`, extended with `api: 2` and capability flags:

```json
{
  "app": "Han Slide",
  "version": "1.19.0",
  "api": 2,
  "paired": true,
  "model": "PPLX 27B",
  "ready": true,
  "why": "",
  "capabilities": [
    "proofread",
    "clinical_scores",
    "clinical_part_sync",
    "clinical_completeness",
    "blind_viewer",
    "exam_grader",
    "teaching_export"
  ],
  "ai": {
    "vertexReady": true,
    "vertexTiers": ["fast", "neon", "highest", "live"],
    "localReady": true,
    "localModel": "PPLX 27B"
  }
}
```

### 4.2 Han Slide ↔ Han Sign-out (Clinical Zone — `signout-app` origin only)
- **`GET /v2/clinical/context`** — Returns active case/part in Han Slide (normalised accession, part letter, block label, stain, slide ID; memory-only).
- **`POST /v2/clinical/focus`** — Highlights a part's slides in Han Slide without stealing focus unless `"activate": true`.
- **`GET /v2/clinical/scores?accession=26ZZ012345`** — Returns saved calibrated scores (`mitoses`, `er`, `pr`, `her2_ihc`, `ki67`, `her2_dual_ish`, `pdl1`, `lymph_nodes`) with evidence bookmarks. Han Sign-out never silently overwrites fields: it presents an **"Apply from Han Slide"** bar for one-tap confirmation.
- **`GET /v2/clinical/completeness?accession=26ZZ012345`** — Returns non-identifying pre-sign-out counts (`slidesTotal`, `slidesReviewed`, `unreviewedParts`, `missingFromBlockKeyCount`, `missingRequestedStains`, `unresolvedFlagAnnotations`, `scoreKindsPresent`), surfaced as advisory items in Han Sign-out's **Checks** panel (0 pt Readiness impact so Mac and PC Readiness scores remain identical).
- **`POST /v2/clinical/jump`** — Navigates Han Slide to a saved `{ accession, slideID, x, y, zoom, angle }` evidence bookmark.

### 4.3 PathExam ↔ Han Slide (Native 120 Hz Blind Microscope)
- **`POST /v2/viewer/open-blind`**, **`POST /v2/viewer/unlock-stain`**, **`POST /v2/viewer/reveal`**, and **`GET /v2/viewer/snapshot`** (tissue-only JPEG, never the slide label).

### 4.4 Intelligent Fellowship Examiner (`POST /v1/ai`, `POST /v2/exam/grade`, `wss://<proxy>/v1/live/viva`)
- **REST exam grading** sends `{ task, modelTier, prompt, system, responseSchema, maxOutputTokens, thinkingLevel, image? }` to `POST /v1/ai` (or via Han Bridge `POST /v2/exam/grade`). Example response for `exam_essay`:
  ```json
  {
    "task": "exam_essay",
    "backend": "vertex",
    "model": "gemini-4-carbon",
    "thinkingLevel": "HIGH",
    "offlineFallbackUsed": false,
    "seconds": 6.4,
    "scorePercent": 82,
    "coveredPoints": [],
    "missedPoints": [],
    "factualCorrections": [],
    "nextVivaProbe": "…",
    "examinerSummary": "…"
  }
  ```
- **Real-time Viva WebSocket (`wss://<proxy>/v1/live/viva`)**:
  - **Authentication:** Supports `Authorization: Bearer <oauth-token>` on HTTP Upgrade (native/server clients) **or** a mandatory first WebSocket JSON frame `{ "type": "auth", "token": "<oauth-token>" }` within 5 s (browser WebSockets, which cannot set custom Upgrade headers). Query-string tokens (`?token=...`) are explicitly rejected so OAuth tokens never appear in Cloud Run HTTP access logs.
  - **Setup frame (`{ "type": "setup", ... }`):** Validates `stationTitle`, `stem`, `promptLadder`, `anchors`, `pressureTest` against `checkPhi` (`allowAccession: false`), enforces `maxSessionSeconds` (default `480`, ceiling `900`), and opens an upstream Vertex AI `gemini-4-live` session (`AUDIO` response modality + input/output transcriptions).
  - **Streaming frames:** Client sends `{ "type": "audio", "mimeType": "audio/pcm;rate=16000", "data": "<b64>" }`, `{ "type": "audio_end" }`, optional `{ "type": "viewport", "image": { "mimeType": "image/jpeg", "data": "<b64>" } }` (only when `allowSlideViewportFrames: true`), `{ "type": "text", "text": "..." }`, or `{ "type": "end" }`. Server streams back `{ "type": "ready" }`, `{ "type": "audio" }`, `{ "type": "transcript", "role": "user"|"model", "text": "..." }`, `{ "type": "turn_complete" }`, `{ "type": "interrupted" }`, and `{ "type": "bell", "reason": "time_limit" }` on hard timeout.
  - **Post-bell debrief:** Client hands the completed transcript to `POST /v1/ai` (`task: "exam_viva_debrief"`, `modelTier: "highest"`, `gemini-4-carbon`, `HIGH` thinking).
- **Audio digest (`POST /v1/tts`)** and **Multimodal embedding (`POST /v1/embed`)**: Authenticated by the same Google OAuth allowlist and `checkPhi` (`allowAccession: false`).

### 4.5 One-Way Local Teaching Transfer (`POST /v2/teaching/export`, `han-teaching-export/v1`)
Triggered only after an explicit on-screen confirmation preview in Han Slide or Han Sign-out (**Send Pearl**). Exports strictly to the local Mac / Mac mini PathExam bank (`destination: "local_pathexam_only"`), excluding patient names, HKIDs, DOBs, phone numbers, and clinical report prose.

---

## 5. Shared Read-Only Data Packs (Single Source of Truth)

| Pack | Master Owner | Consumed By | What It Synchronises |
| --- | --- | --- | --- |
| `assets/shared/design-tokens.v1.json` | `signout-app` (`styles.css`, `src/organicons.js`) | `han-slide`, `pathexam` | `cool paper`, `slate ink`, `haematoxylin`, `eosin`, Switzer, JetBrains Mono, organ glyphs |
| `assets/shared/criteria.v1.json` | `signout-app` (`schemas/*.json`, `generators/`) | `han-slide`, `pathexam` | Exact CAP/WHO/ICCR cut-offs (mitotic thresholds, Allred bands, HER2 14 patterns, dual ISH groups, PD-L1, NET Ki-67, nodal rules) |
| `assets/shared/wishlist.v1.json` | `pathexam` (`SLIDE_BANK_WISHLIST.md`) | `signout-app` (Wish-List Radar), `han-slide` | The 130 missing/thin exam entities (zero case or patient data) |
