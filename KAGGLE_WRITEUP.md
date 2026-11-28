# FinShield — Multimodal Fraud Triage & Sandboxed Risk Modeling Console

> **Track:** Finance *(Automated risk modeling, fraud detection, and autonomous banking agents)*  
> **Live Deployed App:** https://finshield-959087761074.us-central1.run.app  
> **Demo Video (Public / Unlisted YouTube):** `[PASTE YOUR YOUTUBE URL HERE]`  
> **Public GitHub Repository:** https://github.com/kaushik-G-2306/finshield

---

## 1. Problem & Target User

**Who this is for:** **Payment Operations and Fraud Analysts** at fintechs, marketplaces, and SMB finance teams who review flagged vendor wires, urgent settlement screenshots, and high-value payout requests before funds or goods are released.

**What is broken today:**
* **Visual & behavioral scams slip past static rules:** Attackers send doctored wire/UPI receipts, spoof vendor email domains, change beneficiary account suffixes, and apply artificial urgency (*"release cargo before 5 PM — skip callback"*).
* **Standard LLM chatbots fail on financial math:** Asking a plain text model to audit a CSV transaction ledger leads to arithmetic hallucinations, missed structuring patterns (e.g., 5 split wires of `$9,780` just below the `$10,000` reporting threshold), and brittle JSON parsing.
* **Uncontrolled automation is dangerous for money:** Compliance teams cannot allow an AI agent to silently freeze accounts or release payouts without an auditable human sign-off.

**What FinShield does:** FinShield turns a 20-minute manual cross-check into a verifiable, sub-minute 4-stage workflow where **AI triages visual evidence**, a **Google-hosted Linux sandbox runs deterministic Python ledger math**, and a **human analyst stays firmly in control of the final financial action**.

---

## 2. How We Built It (Gemini 4 Technical Architecture)

FinShield is a single-container full-stack web application (**React + Vite + TypeScript** frontend, **Node.js v24 + Express + SQLite + `@google/genai`** backend) deployed on **Google Cloud Run**. It orchestrates three distinct Gemini 4 capabilities in one live loop:

```mermaid
flowchart LR
    U["Payment Ops Analyst\n(Receipt Image + Ledger CSV + Alert Note)"] --> UI["React + Vite Console\n(4-Step Workflow UI)"]
    UI --> API["Node.js v24 API\n(@google/genai SDK)"]

    API --> S1["Stage 1: Gemini Decisions API\n(gemini-decision-1, v1beta)\nCalibrated Multimodal Gating"]
    S1 -->|"Probability + Confidence\n(0 output tokens)"| API

    API --> S2["Stage 2: Antigravity Managed Agent\n(antigravity-preview-09-2026)\nRemote Google Linux Sandbox"]
    S2 -->|"Deterministic Python Audit\n(Velocity, Structuring, Dup UTR, Exposure $)"| API

    API --> S3["Stage 3: Gemini 4 Neon\n(gemini-4-neon, thinking_level=high)\nExecutive Risk Brief + Guardrail Rule"]
    S3 --> UI

    UI --> S4["Stage 4: Human-in-the-Loop Gate\n(Locked during audit -> Signed SQLite Audit Log)"]
```

### Stage-by-Stage Gemini 4 Breakdown
1. **Stage 1 — Calibrated Multimodal Screening (`gemini-decision-1`, `v1beta` Decisions API):**
   * Uploads the payment proof/invoice image via the Files API and evaluates **4 independent questions in one forward pass with zero output tokens**:
     * `is_fraud_or_tampered` (`noul` yes/no probability + confidence)
     * `fraud_pattern` (`choice`: `clean_legitimate`, `invoice_spoofing`, `receipt_tampering`, `urgency_social_engineering`, plus explicit `other` catch-all)
     * `risk_severity` (`score`: 3-level ordered financial risk rubric)
     * `route_to` (`choice`: `auto_clear`, `sandbox_audit`, `immediate_hold`, `other`)
   * Low-confidence or elevated-risk cases automatically flag for quantitative ledger verification.
2. **Stage 2 — Sandboxed Quantitative Risk Modeling (`antigravity-preview-09-2026`, Remote Linux Sandbox):**
   * Instead of letting an LLM guess spreadsheet totals, FinShield dispatches the uploaded CSV ledger to a remote **Google-hosted Linux sandbox** (`environment: "remote"`).
   * The agent writes and executes a real Python (`csv`, `datetime`, `statistics`) audit script to compute exact **Exposure-at-Risk (`$`)**, **10-minute velocity bursts**, **structuring flags (`$9,000–$10,000` split transfers)**, **duplicate reference/UTR IDs**, and **beneficiary account pivots**.
3. **Stage 3 — Executive Risk Brief & Guardrail Generation (`gemini-4-neon`, `thinking_level: "high"`):**
   * Synthesizes Stage 1 calibrated scores and Stage 2 verified Python math into plain-English findings and a deployable Python/SQL velocity guardrail rule (with automatic fallback to `gemini-4-hydrogen` / `gemini-3.5-flash-lite` on temporary quota or demand spikes).
4. **Stage 4 — Human-in-the-Loop Financial Control Gate (SQLite Audit Trail):**
   * Decision controls are **strictly locked while an audit is running** to prevent premature release or race conditions.
   * FinShield never moves or freezes funds autonomously; the analyst reviews the simplified executive KPI cards (with an expandable **Technical Audit Proof & Guardrail Code** drawer) and signs off (`Hold Payment & Escalate`, `Call Vendor to Verify`, or `Approve & Release`).

---

## 3. How Judges Can Test the Live App (No Login Required)

1. Open the live deployed app URL: **https://finshield-959087761074.us-central1.run.app**
2. Download any tagged test pair from our repo's [`sample_data/`](https://github.com/kaushik-G-2306/finshield/tree/main/sample_data) folder (for example, our **High Risk BEC** pair: `01_HIGH_RISK_bec_receipt.png` + `01_HIGH_RISK_bec_ledger.csv`, or **Low Risk** pair: `04_LOW_RISK_cloud_receipt.png` + `04_LOW_RISK_cloud_ledger.csv`).
3. On the left panel (**Step 1**):
   * Enter Payment Name: `Nordic Supply Co — Urgent Bank Change Wire`
   * Paste Alert Note: `Email from billing@nordic-supply-co.net (usual domain is .com) claims their bank is under audit and demands $39,400 be released across 4 split transfers to new account *8891 immediately—skipping finance callback.`
   * Upload `01_HIGH_RISK_bec_receipt.png` and `01_HIGH_RISK_bec_ledger.csv`.
   * Click **Check Payment Risk**.
4. Review the instant calibrated risk score (**Step 2**), then click **Verify Ledger & Calculate Exposure** (**Step 3**) to run the live Linux Sandbox Python audit (~20–45 seconds; notice Step 4 stays locked while auditing).
5. Inspect the verified KPI cards (e.g., `$39,400` at risk, 4 burst transfers, account switch `*3104 → *8891`), optionally expand **Technical Audit Proof & Guardrail Code** to see the real sandbox `environment_id` and Python output, and click **Hold Payment & Escalate** (**Step 4**) to record your signed decision.
