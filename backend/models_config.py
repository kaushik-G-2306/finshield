"""Central verified Gemini 4 model registry (per Build with Gemini 4 Builder Guide)."""

from __future__ import annotations

import os
from google import genai

MODEL_IDS = {
    # Gemini 4 reasoning and coding models (1M unified context + long decode)
    "frontier_deep": "gemini-4-carbon",
    "frontier_fast": "gemini-4-neon",
    "fast_workhorse": "gemini-4-hydrogen",
    "frontier_argon": "gemini-4-argon",
    "text_fast_lite": "gemini-3.5-flash-lite",
    # Calibrated multimodal routing, gating, and rubric scoring (v1beta)
    "decisions": "gemini-decision-1",
    # Managed agents (v1beta)
    "antigravity_agent": "antigravity-preview-09-2026",
}


def has_api_key() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY", "").strip())


def get_client() -> genai.Client:
    """Stable v1 client for Interactions API model calls."""
    if not has_api_key():
        raise ValueError(
            "GEMINI_API_KEY is not set. Add your Google AI Studio key to finshield/backend/.env"
        )
    return genai.Client()


def get_beta_client() -> genai.Client:
    """v1beta client for Managed Agents, Environments, and the Decisions API."""
    if not has_api_key():
        raise ValueError(
            "GEMINI_API_KEY is not set. Add your Google AI Studio key to finshield/backend/.env"
        )
    return genai.Client(http_options={"api_version": "v1beta"})
