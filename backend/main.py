"""FinShield FastAPI backend — Gemini 4 Fraud Detection & Risk Modeling Dashboard."""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

load_dotenv(Path(__file__).parent / ".env")

import db
import gemini_pipeline
from models_config import MODEL_IDS, has_api_key

app = FastAPI(title="FinShield — Gemini 4 Fraud & Risk Triage API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SAMPLE_DIR = Path(__file__).parent / "sample_data"

SAMPLES = [
    {
        "id": "tampered_wire_structuring",
        "title": "Urgent Vendor Wire — Suspected Receipt Tampering + Structuring",
        "risk_preview": "High Risk Demo",
        "context_note": (
            "URGENT: Vendor 'Apex Logistics LLC' emailed a new wire confirmation claiming "
            "$48,900 was already settled via split transfers and demanding immediate cargo release "
            "before 5 PM today. Bank account suffix changed from *4412 to *9908."
        ),
        "image_file": "tampered_receipt.png",
        "csv_file": "suspicious_ledger.csv",
    },
    {
        "id": "clean_saas_invoice",
        "title": "Routine Monthly Cloud Infrastructure Settlement",
        "risk_preview": "Low Risk Demo",
        "context_note": (
            "Scheduled monthly invoice #INV-2026-1142 from verified vendor 'CloudScale Systems Inc.' "
            "for $4,250.00 matching prior 6-month billing history and registered beneficiary account *7731."
        ),
        "image_file": "clean_receipt.png",
        "csv_file": "clean_ledger.csv",
    },
]


class HumanDecisionRequest(BaseModel):
    decision: str  # HOLD_AND_ESCALATE | APPROVE_PAYMENT | REQUEST_VERIFICATION
    analyst_name: str = "Kaushik G (Ops Analyst)"
    rationale: str


@app.on_event("startup")
def startup_event() -> None:
    db.init_db()


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "api_key_configured": has_api_key(),
        "models": MODEL_IDS,
    }


@app.get("/api/samples")
def get_samples() -> dict:
    return {"samples": SAMPLES}


@app.get("/api/samples/{sample_id}/image")
def get_sample_image(sample_id: str) -> FileResponse:
    sample = next((s for s in SAMPLES if s["id"] == sample_id), None)
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    img_path = SAMPLE_DIR / sample["image_file"]
    if not img_path.exists():
        raise HTTPException(status_code=404, detail="Sample image not generated")
    return FileResponse(img_path, media_type="image/png")


@app.post("/api/triage")
async def triage_case(
    case_title: str = Form(...),
    context_note: str = Form(...),
    sample_id: Optional[str] = Form(None),
    image: Optional[UploadFile] = File(None),
    ledger_csv: Optional[UploadFile] = File(None),
) -> dict:
    if not has_api_key():
        raise HTTPException(
            status_code=400,
            detail="GEMINI_API_KEY is missing. Create a key in Google AI Studio and add it to finshield/backend/.env",
        )

    image_bytes: Optional[bytes] = None
    image_mime: Optional[str] = None
    image_name: Optional[str] = None
    csv_content: Optional[str] = None
    csv_name: Optional[str] = None

    if sample_id:
        sample = next((s for s in SAMPLES if s["id"] == sample_id), None)
        if not sample:
            raise HTTPException(status_code=404, detail="Unknown sample_id")
        img_path = SAMPLE_DIR / sample["image_file"]
        csv_path = SAMPLE_DIR / sample["csv_file"]
        if img_path.exists():
            image_bytes = img_path.read_bytes()
            image_mime = "image/png"
            image_name = sample["image_file"]
        if csv_path.exists():
            csv_content = csv_path.read_text(encoding="utf-8")
            csv_name = sample["csv_file"]

    if image is not None:
        image_bytes = await image.read()
        image_mime = image.content_type or "image/png"
        image_name = image.filename

    if ledger_csv is not None:
        raw_csv = await ledger_csv.read()
        csv_content = raw_csv.decode("utf-8", errors="replace")
        csv_name = ledger_csv.filename

    try:
        triage_result = gemini_pipeline.run_decisions_triage(
            context_note=context_note,
            image_bytes=image_bytes,
            image_mime_type=image_mime,
            image_filename=image_name,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini Decisions API error: {exc}")

    case_id = f"FS-{uuid.uuid4().hex[:8].upper()}"
    case = db.create_case(
        case_id=case_id,
        case_title=case_title,
        context_note=context_note,
        image_filename=image_name,
        csv_filename=csv_name,
        csv_content=csv_content,
        triage_result=triage_result,
    )
    return {"case": case}


@app.post("/api/cases/{case_id}/sandbox-audit")
def run_sandbox_audit(case_id: str) -> dict:
    if not has_api_key():
        raise HTTPException(
            status_code=400,
            detail="GEMINI_API_KEY is missing. Add it to finshield/backend/.env",
        )

    case = db.get_case(case_id)
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")

    csv_content = db.get_case_csv(case_id)
    if not csv_content:
        raise HTTPException(
            status_code=400,
            detail="No transaction ledger CSV attached to this case for sandbox risk modeling.",
        )

    try:
        sandbox_res = gemini_pipeline.run_sandbox_risk_audit(
            case_title=case["case_title"],
            context_note=case["context_note"],
            csv_content=csv_content,
            triage_summary=case["triage"] or {},
        )
        neon_brief = gemini_pipeline.run_neon_risk_brief(
            case_title=case["case_title"],
            context_note=case["context_note"],
            triage_summary=case["triage"] or {},
            sandbox_output=sandbox_res["output_text"],
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini Sandbox/Neon error: {exc}")

    updated = db.update_sandbox_and_brief(case_id, sandbox_res, neon_brief)
    return {"case": updated}


@app.post("/api/cases/{case_id}/decide")
def decide_case(case_id: str, payload: HumanDecisionRequest) -> dict:
    allowed = {"HOLD_AND_ESCALATE", "APPROVE_PAYMENT", "REQUEST_VERIFICATION"}
    if payload.decision not in allowed:
        raise HTTPException(status_code=400, detail=f"Decision must be one of {sorted(allowed)}")

    updated = db.record_human_decision(
        case_id=case_id,
        decision=payload.decision,
        analyst_name=payload.analyst_name.strip() or "Ops Analyst",
        rationale=payload.rationale.strip() or "Reviewed AI triage and sandbox audit.",
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Case not found")
    return {"case": updated}


@app.get("/api/cases")
def get_cases() -> dict:
    return {"cases": db.list_cases()}
