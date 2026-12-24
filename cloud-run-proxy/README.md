# Han Sign-out — Vertex AI Cloud Run Proxy (`us-central1`)

Thin HTTPS + WebSocket proxy connecting **`https://hanyangtan-beep.github.io/signout-app/`** (and optional private PathExam origins via `EXTRA_ALLOWED_ORIGINS`) to Google Cloud Vertex AI on project `han-signout-app`.

## Security & Routing (v2.0 — Han Bridge Protocol v2)
- **CORS:** Allows `https://hanyangtan-beep.github.io`, optional comma-separated `EXTRA_ALLOWED_ORIGINS` (e.g. private PathExam Tailscale HTTPS origin set as a Cloud Run env var, never committed), and `localhost` when `ALLOW_LOCALHOST=true`.
- **Auth:** Verifies the Google OAuth Bearer token and checks its salted SHA-256 email digest against the 7 `BUILT_IN_ALLOWED` digests from `src/gate.js`. WebSocket connections on `/v1/live/viva` accept either an HTTP Upgrade `Authorization: Bearer` header or a mandatory first JSON frame `{ "type": "auth", "token": "..." }` within 5 s (query-string tokens are rejected).
- **PHI guard:** Rejects HKIDs, patient honorifics, phone numbers, DOB mentions, and accession numbers (both `S26-12345` and `26ZZ012345` formats) with HTTP 400 (or WS close `4400`) before calling Vertex AI. Clinical stems like `F42, thyroid nodule` pass cleanly.
- **Clinical & Exam routing (env-overridable `MODEL_CARBON`, `MODEL_NEON`, `MODEL_HELIUM`, `MODEL_FLASH_38`, `MODEL_FLASH_LITE`, `MODEL_LIVE`, `MODEL_TTS`, `MODEL_EMBED`):**
  - Clinical: cancer resections/biomarkers/audit → `gemini-4-neon` (`MEDIUM`) → `gemini-helium` (`MEDIUM`) → `gemini-3.8-flash` (`MEDIUM`), biopsies → `gemini-helium` (`LOW`) → `gemini-3.8-flash` (`LOW`), intake/macro/extract → `gemini-3.5-flash-lite` (`LOW`) → `gemini-helium` (`MINIMAL`), label vision → `gemini-helium` (`MINIMAL`) → `gemini-3.5-flash-lite` (`LOW`).
  - Exam REST (`POST /v1/ai`): `exam_essay` & `exam_viva_debrief` → `gemini-4-carbon` (`HIGH`) → `gemini-4-neon` (`HIGH`) → `gemini-helium` (`MEDIUM`); `exam_mcq_emq` → `gemini-4-carbon` (`HIGH`) or `gemini-helium` (`MEDIUM` via `modelTier: "fast"`); `exam_answer_diff` & `exam_note_draft` → `gemini-4-neon` (`MEDIUM`) → `gemini-helium` (`MEDIUM`).
  - Live Viva (`wss://…/v1/live/viva`): relays 16 kHz PCM audio and optional tissue-only JPEG viewport frames to `gemini-4-live` with a hard server-side station cutoff (`maxSessionSeconds`, default 480 s, ceiling 900 s).
  - Audio & Embeddings: `POST /v1/tts` (`gemini-3.8-flash-tts`) and `POST /v1/embed` (`gemini-embedding-2`, 256–3072 dims).
- **No static keys:** Cloud Run authenticates to Vertex AI using the attached `signout-ai-proxy` service account via ADC.

## Deploy via Google Cloud Shell (No local `gcloud` or Python 3.10+ required)

1. Open Google Cloud Console (`han-signout-app`) and click the **Cloud Shell** icon (`>_`) in the top-right bar.
2. Upload or clone the `cloud-run-proxy/` folder into Cloud Shell, then run:

```bash
gcloud config set project han-signout-app
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com aiplatform.googleapis.com

cd cloud-run-proxy
gcloud run deploy signout-vertex-proxy \
  --source . \
  --region us-central1 \
  --service-account signout-ai-proxy@han-signout-app.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --timeout 960 \
  --session-affinity \
  --set-env-vars GOOGLE_CLOUD_PROJECT=han-signout-app,VERTEX_LOCATION=global,ALLOWED_ORIGIN=https://hanyangtan-beep.github.io \
  --max-instances 3 \
  --memory 512Mi
```

*(To allow PathExam over private Tailscale HTTPS, append `,EXTRA_ALLOWED_ORIGINS=https://<your-private-tailscale-host>` in Cloud Shell without committing that hostname to GitHub.)*

3. Once deployed, delete any temporary local service-account key file and revoke it under **IAM & Admin → Service Accounts → `signout-ai-proxy` → Keys**.
