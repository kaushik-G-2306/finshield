# FinShield — Gemini 4 Fraud & Risk Triage Dashboard

> **Demo Video (YouTube):** https://youtu.be/WMftlJoPR5s  
> *(Note: the original buildathon Google Cloud Run demo URL has been retired after the event account was removed.)*

Built for the **Finance** track (*Automated risk modeling, fraud detection, and autonomous banking agents*).

## Architecture (Free-Tier Default + Opt-In Paid Gemini 4 Stack)
1. **Stage 1 — Gemini Decisions API (`gemini-decision-1`, `v1beta`):** Calibrated multimodal triage on payment proofs/invoices + context notes with zero output tokens (free-tier eligible via Google AI Studio).
2. **Stage 2 — Deterministic Local Ledger Audit (default, `$0`, instant):** Runs exact velocity-burst, structuring (`$9,000–$9,999.99`), duplicate-UTR, beneficiary account-change, and Exposure-at-Risk math directly in `server/localAudit.mjs`. Set `USE_REMOTE_SANDBOX=true` (paid key required) to run the Antigravity Managed Agent (`antigravity-preview-09-2026`) in a remote Google-hosted Linux sandbox instead.
3. **Stage 3 — Analyst Risk Brief (`gemini-4-hydrogen` → `gemini-3.5-flash-lite` by default):** Synthesizes calibrated probabilities + verified ledger math into an executive Analyst Risk Brief and SQL/Python guardrail rule using free-tier-eligible models first. Set `USE_PAID_MODELS=true` to prioritize `gemini-4-neon` (`thinking_level="high"`).
4. **Stage 4 — Human-in-the-Loop Financial Gate:** Decision controls stay locked while audits run; explicit analyst sign-off (`HOLD_AND_ESCALATE`, `REQUEST_VERIFICATION`, `APPROVE_PAYMENT`) is persisted in SQLite.

## Quickstart (Requires Node.js v22.5+ / v24+)

### 1. Clone & Configure API Key
```bash
git clone https://github.com/kaushik-G-2306/finshield.git
cd finshield
cp backend/.env.example backend/.env
```
Open `backend/.env` and replace `GEMINI_API_KEY` with your **personal** Google AI Studio key from https://aistudio.google.com/apikey. (The server loads `backend/.env` and falls back to root `.env`.)

> **Privacy note:** On the Google AI Studio Free Tier, uploaded content may be used by Google to improve its models. Use synthetic/sample files from `sample_data/` for testing.

### 2. Run the API Server (Terminal 1)
```bash
cd server
npm install
npm start
```

### 3. Run the React Dashboard (Terminal 2)
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** and upload any receipt + CSV pair from [`sample_data/`](./sample_data/SAMPLE_GUIDE.md) (or your own payment files) to run a live risk audit.

## Deploy to Render (Free Tier, Docker + Rate Limits)
1. Push this repo to GitHub (already includes [`render.yaml`](./render.yaml) and [`Dockerfile`](./Dockerfile)).
2. In Render, click **New + → Blueprint**, connect `kaushik-G-2306/finshield`, and review the `finshield` service.
3. When prompted, paste your personal `GEMINI_API_KEY` (marked `sync: false`, never stored in git).
4. Click **Apply**. Render builds the single Docker container, checks `/api/health`, and enforces per-IP (`4` AI requests / `15` min = `2` full reviews) and global daily (`20` AI requests / `24h` = `10` full reviews) rate limits plus a `5 MB` per-file upload cap.

*(Note: Render's free tier sleeps after 15 minutes of inactivity and `/tmp/finshield_audit.db` resets on restarts.)*

## Deploy to Google Cloud Run (Single Container)
```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com --quiet
gcloud run deploy finshield \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --timeout 300 \
  --set-env-vars GEMINI_API_KEY="YOUR_GEMINI_API_KEY" \
  --quiet
```
