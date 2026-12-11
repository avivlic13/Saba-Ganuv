"""POST /api/ai: the AI behind Ezra's topics (scams, phone, health fund, bank, rights).

Ezra was first built as a Claude artifact and asks for help through `sample.json(messages, opts)`.
frontend/ezra-bridge.js provides that same function in a normal browser and sends the request
here; this module forwards it to Gemini and returns the JSON answer.

Request:  {"messages": [{"role": "user"|"assistant", "content": str}, ...],
           "images": [{"mime": "image/jpeg", "data": "<base64>"}]}   (images optional)
Response: {"value": <parsed JSON>} or {"text": str} when the model did not return JSON.
"""
import base64
import re
import json
import logging
import os
from typing import List, Optional

from fastapi import APIRouter, HTTPException
from google import genai
from google.genai import types
from pydantic import BaseModel

log = logging.getLogger("clearguide")
router = APIRouter()

# Any Gemini text+vision model. Override with GEMINI_TEXT_MODEL in backend/.env.
DEFAULT_TEXT_MODEL = "gemini-3.8-flash"
# Tried in order if the model above is not available for this key.
FALLBACK_MODELS = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash",
                   "gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-2.5-flash"]
# A model that answered 503/504 is skipped for this long, so the next turn goes straight
# to one that works instead of waiting on the busy one again.
COOLDOWN_S = 120
_busy_until = {}
MAX_IMAGE_BYTES = 6 * 1024 * 1024

_client = None


def client():
    global _client
    if _client is None:
        key = os.environ.get("GEMINI_API_KEY", "")
        if not key or key == "your-key-here":
            raise HTTPException(503, "GEMINI_API_KEY is missing in backend/.env")
        # Fail fast: the SDK would otherwise retry an overloaded model for a minute or more,
        # and the user hears nothing. We move to the next model ourselves instead.
        _client = genai.Client(api_key=key, http_options=types.HttpOptions(
            timeout=int(os.environ.get("GEMINI_TIMEOUT_MS", "25000")),
            retry_options=types.HttpRetryOptions(attempts=1),
        ))
    return _client


class Msg(BaseModel):
    role: str
    content: str


class Img(BaseModel):
    mime: str = "image/jpeg"
    data: str


class AiRequest(BaseModel):
    messages: List[Msg]
    images: Optional[List[Img]] = None
    json_mode: bool = True


def _parse(text: str):
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    try:
        return json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except ValueError:
                pass
    return None


class GeminiError(Exception):
    def __init__(self, msg, rate_limited=False):
        super().__init__(msg)
        self.rate_limited = rate_limited


async def generate(contents, config):
    """generate_content with the first model that works for this key.

    Moves on when a model is not found (404) or overloaded (503); Google's 404 text often
    names the replacement model, which is tried next.
    """
    import time
    first = os.environ.get("GEMINI_TEXT_MODEL", DEFAULT_TEXT_MODEL)
    models = [first] + [m for m in FALLBACK_MODELS if m != first]
    now = time.monotonic()
    ready = [m for m in models if _busy_until.get(m, 0) <= now]
    models = ready + [m for m in models if m not in ready]  # busy ones last, not dropped
    last_error, tried = "", []
    while models:
        model = models.pop(0)
        if model in tried:
            continue
        tried.append(model)
        try:
            return await client().aio.models.generate_content(model=model, contents=contents, config=config)
        except HTTPException:
            raise
        except Exception as exc:
            last_error = str(exc)
            log.warning("Gemini call failed with %s: %s", model, last_error[:200])
            if "429" in last_error or "RESOURCE_EXHAUSTED" in last_error:
                raise GeminiError(last_error, rate_limited=True)
            if "thinking" in last_error.lower() and getattr(config, "thinking_config", None) is not None:
                # Some models do not accept a thinking setting: drop it and try this model again.
                config = config.model_copy(update={"thinking_config": None})
                tried.remove(model)
                models.insert(0, model)
                continue
            if "404" in last_error or "NOT_FOUND" in last_error:
                hint = re.search(r"use models/([\w.-]+)", last_error)
                if hint:
                    models.insert(0, hint.group(1))
                continue
            if any(code in last_error for code in ("503", "504", "500", "UNAVAILABLE", "DEADLINE_EXCEEDED")):
                _busy_until[model] = time.monotonic() + COOLDOWN_S
                continue
            if "timed out" in last_error.lower() or "timeout" in type(exc).__name__.lower():
                _busy_until[model] = time.monotonic() + COOLDOWN_S
                continue
            break
    raise GeminiError(last_error)


@router.post("/api/ai")
async def ai(req: AiRequest):
    if not req.messages or req.messages[-1].role != "user":
        raise HTTPException(400, "messages must end with a user message")
    contents = []
    for i, m in enumerate(req.messages):
        parts = [types.Part(text=m.content)]
        if i == len(req.messages) - 1:
            for img in req.images or []:
                raw = base64.b64decode(img.data)
                if len(raw) > MAX_IMAGE_BYTES:
                    raise HTTPException(413, "image too large")
                parts.append(types.Part.from_bytes(data=raw, mime_type=img.mime))
        contents.append(types.Content(role="model" if m.role == "assistant" else "user", parts=parts))
    config = types.GenerateContentConfig(
        response_mime_type="application/json" if req.json_mode else "text/plain",
        temperature=0.4,
    )
    try:
        resp = await generate(contents, config)
    except GeminiError as exc:
        if exc.rate_limited:
            raise HTTPException(429, "rate_limited")
        # 424, not 502: the tunnel replaces 502 answers with its own page and hides the reason.
        raise HTTPException(424, "Gemini error: " + str(exc)[:400])
    text = resp.text or ""
    value = _parse(text) if req.json_mode else None
    return {"value": value} if value is not None else {"text": text}


@router.get("/api/ai-check")
async def ai_check():
    """Open /api/ai-check in a browser to see whether the Gemini key and model work."""
    try:
        r = await ai(AiRequest(messages=[Msg(role="user", content='Reply with the JSON {"ok": true}')]))
        result = {"ok": True, "answer": r}
    except HTTPException as exc:
        result = {"ok": False, "status": exc.status_code, "error": exc.detail}
    try:
        from gemini_session import live_models
        result["live_models"] = await live_models(client())
        result["live_model_setting"] = os.environ.get("GEMINI_LIVE_MODEL", "")
        import gemini_session as gs
        result["models_seen"] = [m["name"] for m in gs._all_models][:80]
        if gs._list_error:
            result["list_error"] = gs._list_error
    except Exception as exc:
        result["live_models_error"] = str(exc)[:300]
    return result


@router.get("/api/log")
async def log_tail(lines: int = 80):
    """Last lines of logs/server.log, for debugging from a phone or browser."""
    from pathlib import Path
    path = Path(__file__).resolve().parent.parent / "logs" / "server.log"
    try:
        text = path.read_text(errors="replace").splitlines()[-max(1, min(lines, 400)):]
    except OSError as exc:
        return {"error": str(exc)}
    key = os.environ.get("GEMINI_API_KEY", "")
    out = "\n".join(text)
    if key and len(key) > 8:
        out = out.replace(key, "[key]")
    from fastapi.responses import PlainTextResponse
    return PlainTextResponse(out)
