# FinShield — Gemini 4 Fraud & Risk Triage Dashboard

Built for the **Finance** track (*Automated risk modeling, fraud detection, and autonomous banking agents*).

## Architecture (Gemini 4 Stack)
1. **Stage 1 — Gemini Decisions API (`gemini-decision-1`, `v1beta`):** Calibrated ~200ms multimodal triage on payment proofs/invoices + context notes with zero output tokens.
2. **Stage 2 — Antigravity Managed Agent (`antigravity-preview-09-2026`):** Runs real Python anomaly, velocity-burst, structuring, and duplicate-UTR math inside a remote Google-hosted Linux sandbox.
3. **Stage 3 — Gemini 4 Neon (`gemini-4-neon`, `thinking_level="high"`):** Synthesizes calibrated probabilities + verified sandbox math into an executive Analyst Risk Brief and SQL/Python guardrail rule.
4. **Stage 4 — Human-in-the-Loop Financial Gate:** Explicit analyst sign-off (`HOLD_AND_ESCALATE`, `REQUEST_VERIFICATION`, `APPROVE_PAYMENT`) persisted in SQLite.

## Quickstart (Node v24 + `@google/genai@latest`)

### 1. Run the API Server (Terminal 1)
```bash
cd "/Users/kaushik/Personal/Projects/Startup Buildathon/finshield/server"
npm start
```

### 2. Run the React Dashboard (Terminal 2)
```bash
cd "/Users/kaushik/Personal/Projects/Startup Buildathon/finshield/frontend"
npm run dev
```

Open **http://localhost:5173**.
