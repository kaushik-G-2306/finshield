# FinShield — Gemini 4 Fraud & Risk Triage Dashboard

> **Live Demo (Google Cloud Run):** https://finshield-959087761074.us-central1.run.app  
> **Demo Video (YouTube):** https://youtu.be/WMftlJoPR5s

Built for the **Finance** track (*Automated risk modeling, fraud detection, and autonomous banking agents*).

## Architecture (Gemini 4 Stack)
1. **Stage 1 — Gemini Decisions API (`gemini-decision-1`, `v1beta`):** Calibrated ~200ms multimodal triage on payment proofs/invoices + context notes with zero output tokens.
2. **Stage 2 — Antigravity Managed Agent (`antigravity-preview-09-2026`):** Runs real Python anomaly, velocity-burst, structuring, and duplicate-UTR math inside a remote Google-hosted Linux sandbox.
3. **Stage 3 — Gemini 4 Neon (`gemini-4-neon`, `thinking_level="high"`):** Synthesizes calibrated probabilities + verified sandbox math into an executive Analyst Risk Brief and SQL/Python guardrail rule (with automatic fallback on quota/demand spikes).
4. **Stage 4 — Human-in-the-Loop Financial Gate:** Decision controls stay locked while audits run; explicit analyst sign-off (`HOLD_AND_ESCALATE`, `REQUEST_VERIFICATION`, `APPROVE_PAYMENT`) is persisted in SQLite.

## Quickstart (Requires Node.js v22.5+ / v24+)

### 1. Clone & Configure API Key
```bash
git clone https://github.com/kaushik-G-2306/finshield.git
cd finshield
cp backend/.env.example backend/.env
```
Open `backend/.env` and add your Google AI Studio key (`GEMINI_API_KEY=...` from https://aistudio.google.com/apikey).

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
