"""Real Gemini 4 multi-stage fraud & risk triage pipeline.

Stage 1: Gemini Decisions API (`gemini-decision-1`, v1beta) — calibrated multimodal gating
Stage 2: Antigravity Managed Agent (`antigravity-preview-09-2026`, remote Linux sandbox)
Stage 3: Gemini 4 Neon (`gemini-4-neon`, thinking_level="high") — structured analyst brief
"""

from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from models_config import MODEL_IDS, get_beta_client, get_client


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        return round(float(val), 4)
    except (TypeError, ValueError):
        return default


def run_decisions_triage(
    context_note: str,
    image_bytes: Optional[bytes] = None,
    image_mime_type: Optional[str] = None,
    image_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """Stage 1: Sub-second calibrated multimodal triage via Gemini Decisions API."""
    client = get_client()
    beta_client = get_beta_client()

    t0 = time.perf_counter()
    decision_inputs: List[Dict[str, Any]] = []

    if image_bytes and image_mime_type:
        suffix = Path(image_filename or "evidence.png").suffix or ".png"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(image_bytes)
            tmp_path = tmp.name
        try:
            uploaded = client.files.upload(file=tmp_path)
            decision_inputs.append(
                {
                    "type": "image",
                    "uri": uploaded.uri,
                    "mime_type": image_mime_type,
                }
            )
        finally:
            Path(tmp_path).unlink(missing_ok=True)

    decision_inputs.append(
        {
            "type": "text",
            "text": f"Payment operations fraud triage submission:\n{context_note}",
        }
    )

    decision = beta_client.decisions.create(
        model=MODEL_IDS["decisions"],
        input=decision_inputs,
        questions={
            "is_fraud_or_tampered": {
                "type": "noul",
                "instructions": (
                    "Does this payment proof, invoice, or message show signs of "
                    "tampering, spoofing, social engineering, or payment fraud?"
                ),
            },
            "fraud_pattern": {
                "type": "choice",
                "instructions": "Which primary fraud or risk pattern best describes this submission?",
                "criteria": {
                    "clean_legitimate": "Consistent metadata, normal vendor details, and no tampering or pressure tactics.",
                    "invoice_spoofing": "Changed bank details, mismatched vendor domain, or forged invoice layout.",
                    "receipt_tampering": "Altered payment amount, mismatched font/alignment, duplicate or fabricated UTR/reference ID.",
                    "urgency_social_engineering": "Artificial urgency, bypass-approval pressure, or spoofed executive request.",
                    "other": "Unreadable, unrelated, or ambiguous evidence requiring human review.",
                },
            },
            "risk_severity": {
                "type": "score",
                "instructions": "Rate the operational financial risk of releasing funds based on this evidence.",
                "criteria": [
                    "Low risk: consistent payment evidence safe for standard processing.",
                    "Elevated risk: anomalies detected; run quantitative ledger audit in sandbox before release.",
                    "Critical fraud risk: high likelihood of tampering or scam; hold funds immediately pending human review.",
                ],
            },
            "route_to": {
                "type": "choice",
                "instructions": "Which operational workflow should handle this case next?",
                "criteria": {
                    "auto_clear": "High confidence legitimate transaction with zero red flags.",
                    "sandbox_audit": "Needs quantitative Python ledger verification (velocity, structuring, duplicates).",
                    "immediate_hold": "Strong fraud indicators; hold payout and escalate to fraud analyst immediately.",
                    "other": "Insufficient or unclear evidence; route to human analyst.",
                },
            },
        },
    )

    latency_ms = round((time.perf_counter() - t0) * 1000)

    is_fraud = decision.answers["is_fraud_or_tampered"]
    pattern = decision.answers["fraud_pattern"]
    severity = decision.answers["risk_severity"]
    route = decision.answers["route_to"]

    fraud_prob = _safe_float(getattr(is_fraud, "noul", 0.0))
    route_conf = _safe_float(getattr(route, "confidence", 0.0))
    route_choice = str(getattr(route, "choice", "other"))
    pattern_choice = str(getattr(pattern, "choice", "other"))
    severity_score = _safe_float(getattr(severity, "score", 0.0))

    # Escalate whenever confidence is low, fraud probability is elevated, or route isn't auto_clear
    needs_escalation = (
        route_conf < 0.80 or fraud_prob > 0.40 or route_choice != "auto_clear"
    )

    pattern_probs = getattr(pattern, "probabilities", None)
    route_probs = getattr(route, "probabilities", None)

    return {
        "model": MODEL_IDS["decisions"],
        "latency_ms": latency_ms,
        "is_fraud_or_tampered": {
            "probability": fraud_prob,
            "confidence": _safe_float(getattr(is_fraud, "confidence", 0.0)),
        },
        "fraud_pattern": {
            "choice": pattern_choice,
            "confidence": _safe_float(getattr(pattern, "confidence", 0.0)),
            "probabilities": dict(pattern_probs) if pattern_probs else {},
        },
        "risk_severity": {
            "score": severity_score,
            "confidence": _safe_float(getattr(severity, "confidence", 0.0)),
        },
        "route_to": {
            "choice": route_choice,
            "confidence": route_conf,
            "probabilities": dict(route_probs) if route_probs else {},
        },
        "needs_escalation": needs_escalation,
    }


def run_sandbox_risk_audit(
    case_title: str,
    context_note: str,
    csv_content: str,
    triage_summary: Dict[str, Any],
) -> Dict[str, Any]:
    """Stage 2: Execute deterministic Python quantitative risk modeling in Google's Linux sandbox."""
    beta_client = get_beta_client()
    t0 = time.perf_counter()

    prompt = (
        f"You are executing a quantitative financial fraud & risk audit for case '{case_title}'.\n"
        f"Context note: {context_note}\n"
        f"Stage 1 Decisions API triage summary: {json.dumps(triage_summary)}\n\n"
        "Save the following transaction ledger CSV to `ledger.csv`, write and run a Python script "
        "inside the sandbox to compute exact deterministic fraud metrics (do NOT estimate math in prose):\n"
        "1. Total transactions and total volume.\n"
        "2. Velocity bursts (transactions occurring within 10 minutes of each other on the same account).\n"
        "3. Structuring / split-payment flags (multiple transfers just below $10,000 or ₹50,000 thresholds).\n"
        "4. Duplicate reference/UTR IDs or identical repeated amounts to the same beneficiary.\n"
        "5. Exact Exposure-at-Risk (sum of all flagged suspicious transactions) and Z-score of the max burst.\n\n"
        "Print a clean summary table and final JSON block of the verified numbers.\n\n"
        f"--- BEGIN ledger.csv ---\n{csv_content}\n--- END ledger.csv ---"
    )

    run = beta_client.interactions.create(
        agent=MODEL_IDS["antigravity_agent"],
        environment="remote",
        agent_config={
            "type": "antigravity",
            "model": MODEL_IDS["fast_workhorse"],
            "max_total_tokens": 100000,
        },
        input=prompt,
    )

    latency_ms = round((time.perf_counter() - t0) * 1000)

    return {
        "agent": MODEL_IDS["antigravity_agent"],
        "model": MODEL_IDS["fast_workhorse"],
        "environment_id": getattr(run, "environment_id", None),
        "interaction_id": getattr(run, "id", None),
        "latency_ms": latency_ms,
        "output_text": getattr(run, "output_text", "") or "",
    }


def run_neon_risk_brief(
    case_title: str,
    context_note: str,
    triage_summary: Dict[str, Any],
    sandbox_output: str,
) -> str:
    """Stage 3: Synthesize calibrated triage + verified sandbox math into an executive analyst brief."""
    client = get_client()

    prompt = (
        "You are a senior financial fraud operations analyst.\n"
        f"Case: {case_title}\n"
        f"Submission Note: {context_note}\n"
        f"Calibrated Decisions API Output: {json.dumps(triage_summary)}\n"
        f"Verified Linux Sandbox Python Audit Output:\n{sandbox_output}\n\n"
        "Write a concise, decision-ready Analyst Risk Brief in Markdown with exactly 4 short sections:\n"
        "1. **Verdict & Recommended Human Action** (Hold & Escalate vs. Approve vs. Request Docs — remind the analyst that human sign-off is required before any funds move).\n"
        "2. **Verified Quantitative Red Flags** (cite ONLY exact numbers computed by the Python sandbox).\n"
        "3. **Visual / Behavioral Signals** (tie back to the Decisions API rubric scores).\n"
        "4. **Proposed Automated Guardrail Rule** (a 5-line SQL or Python velocity/structuring rule the ops team can deploy)."
    )

    response = client.interactions.create(
        model=MODEL_IDS["frontier_fast"],
        input=prompt,
        generation_config={
            "thinking_level": "high",
        },
    )
    return getattr(response, "output_text", "") or ""
