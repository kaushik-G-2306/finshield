"""SQLite persistence for FinShield cases and human-in-the-loop audit decisions."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

DB_PATH = Path(__file__).parent / "finshield_audit.db"


def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS cases (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                case_title TEXT NOT NULL,
                context_note TEXT NOT NULL,
                image_filename TEXT,
                csv_filename TEXT,
                csv_content TEXT,
                triage_json TEXT,
                sandbox_json TEXT,
                neon_brief TEXT,
                status TEXT NOT NULL DEFAULT 'PENDING_HUMAN_REVIEW',
                human_decision TEXT,
                analyst_name TEXT,
                analyst_rationale TEXT,
                decided_at TEXT
            )
            """
        )
        conn.commit()


def create_case(
    case_id: str,
    case_title: str,
    context_note: str,
    image_filename: Optional[str],
    csv_filename: Optional[str],
    csv_content: Optional[str],
    triage_result: Dict[str, Any],
) -> Dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            INSERT INTO cases (
                id, created_at, case_title, context_note, image_filename,
                csv_filename, csv_content, triage_json, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                case_id,
                now,
                case_title,
                context_note,
                image_filename,
                csv_filename,
                csv_content,
                json.dumps(triage_result),
                "TRIAGED_PENDING_AUDIT" if triage_result.get("needs_escalation") else "PENDING_HUMAN_REVIEW",
            ),
        )
        conn.commit()
    return get_case(case_id)  # type: ignore[return-value]


def update_sandbox_and_brief(
    case_id: str,
    sandbox_result: Dict[str, Any],
    neon_brief: str,
) -> Optional[Dict[str, Any]]:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            UPDATE cases
            SET sandbox_json = ?, neon_brief = ?, status = 'PENDING_HUMAN_REVIEW'
            WHERE id = ?
            """,
            (json.dumps(sandbox_result), neon_brief, case_id),
        )
        conn.commit()
    return get_case(case_id)


def record_human_decision(
    case_id: str,
    decision: str,
    analyst_name: str,
    rationale: str,
) -> Optional[Dict[str, Any]]:
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            UPDATE cases
            SET status = ?, human_decision = ?, analyst_name = ?,
                analyst_rationale = ?, decided_at = ?
            WHERE id = ?
            """,
            (f"DECIDED_{decision}", decision, analyst_name, rationale, now, case_id),
        )
        conn.commit()
    return get_case(case_id)


def _row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "case_title": row["case_title"],
        "context_note": row["context_note"],
        "image_filename": row["image_filename"],
        "csv_filename": row["csv_filename"],
        "triage": json.loads(row["triage_json"]) if row["triage_json"] else None,
        "sandbox": json.loads(row["sandbox_json"]) if row["sandbox_json"] else None,
        "neon_brief": row["neon_brief"],
        "status": row["status"],
        "human_decision": row["human_decision"],
        "analyst_name": row["analyst_name"],
        "analyst_rationale": row["analyst_rationale"],
        "decided_at": row["decided_at"],
    }


def get_case(case_id: str) -> Optional[Dict[str, Any]]:
    with sqlite3.connect(DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone()
        return _row_to_dict(row) if row else None


def get_case_csv(case_id: str) -> Optional[str]:
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute("SELECT csv_content FROM cases WHERE id = ?", (case_id,)).fetchone()
        return row[0] if row else None


def list_cases(limit: int = 25) -> List[Dict[str, Any]]:
    with sqlite3.connect(DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT * FROM cases ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
        return [_row_to_dict(r) for r in rows]
