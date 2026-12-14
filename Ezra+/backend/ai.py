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

from fastapi import APIRouter, HTTPException, Request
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
QUOTA_COOLDOWN_S = 90  # after "quota exceeded" (429) on one model
# Order for TV turns, where speed matters most. Measured with /api/speedtest; override with
# TURN_MODELS in backend/.env.
# Measured 2026-12-11 with /api/probe: 3.5-flash-lite 1-2 s, 3.6-flash ~10 s, 3.5-flash ~22 s,
# 3.8-flash and Gemma 4 overloaded (503).
# Other "lite" models come before the slow ones: when Google is overloaded (503) on one, the
# next lite model usually answers in 1-3 s instead of 20+ s on a full model, and on the free
# tier each model has its own quota. Names this key does not have (404) are skipped.
FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest",
               "gemini-2.5-flash-lite", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.8-flash"]
_busy_until = {}  # model -> time: overloaded at Google (503/timeout), for every key
_key_busy = {}    # (key index, model) -> time: that key's free quota for that model ran out (429)
_dead = set()     # (key index, model) this key cannot use at all (404): until restart
MAX_IMAGE_BYTES = 6 * 1024 * 1024

_clients = {}


def api_keys() -> list:
    """Every Gemini key in backend/.env, in order: GEMINI_API_KEY, GEMINI_API_KEY_2 ...
    GEMINI_API_KEY_9, then any in GEMINI_API_KEYS (comma separated). Empty slots and the
    "your-key-here" placeholder are skipped, and a key listed twice counts once.

    Free-tier quotas are counted per Google Cloud project and per model. With several keys,
    when one key's quota for a model runs out (429) the next key is used for that model.
    Each key must come from a DIFFERENT project (aistudio.google.com/apikey > Create key in
    a new project); two keys of the same project share one quota."""
    raw = [os.environ.get("GEMINI_API_KEY", "")]
    raw += [os.environ.get(f"GEMINI_API_KEY_{i}", "") for i in range(2, 10)]
    raw += os.environ.get("GEMINI_API_KEYS", "").split(",")
    keys = []
    for k in raw:
        k = k.strip().strip('"').strip("'")
        if k and k != "your-key-here" and not k.startswith("your-") and k not in keys:
            keys.append(k)
    if not keys:
        raise HTTPException(503, "GEMINI_API_KEY is missing in backend/.env")
    return keys


def client(index: int = 0):
    keys = api_keys()
    index = index % len(keys)
    if index not in _clients:
        # Fail fast: the SDK would otherwise retry an overloaded model for a minute or more,
        # and the user hears nothing. We move to the next model ourselves instead.
        _clients[index] = genai.Client(api_key=keys[index], http_options=types.HttpOptions(
            timeout=int(os.environ.get("GEMINI_TIMEOUT_MS", "25000")),
            retry_options=types.HttpRetryOptions(attempts=1),
        ))
    return _clients[index]


def _debug_allowed(request: Request) -> None:
    """Debug pages show transcripts and use the API key: only with ?debug=<DEBUG_TOKEN>.
    start.sh makes a new token each run and prints it in the Terminal."""
    token = os.environ.get("DEBUG_TOKEN", "")
    if not token or request.query_params.get("debug") != token:
        raise HTTPException(404, "Not found")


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


def turn_models():
    """Model order for TV turns: TURN_MODELS in backend/.env (comma separated), else FAST_MODELS."""
    env = os.environ.get("TURN_MODELS", "").strip()
    return [m.strip() for m in env.split(",") if m.strip()] or FAST_MODELS


async def generate(contents, config, models=None):
    """generate_content with the first (model, key) pair that works.

    Models are tried in order; for each model every key is tried before the next model, so
    the fastest model is kept as long as any key still has quota for it. Moves on when a
    model is not found (404), overloaded (503) or out of quota for a key (429); Google's
    404 text often names the replacement model, which is tried next.
    """
    import time
    if models:
        models = list(models) + [m for m in FALLBACK_MODELS if m not in models]
    else:
        first = os.environ.get("GEMINI_TEXT_MODEL", DEFAULT_TEXT_MODEL)
        models = [first] + [m for m in FALLBACK_MODELS if m != first]
    nkeys = len(api_keys())
    now = time.monotonic()

    def rest_ends(m, k):
        return max(_busy_until.get(m, 0), _key_busy.get((k, m), 0))

    slots = [(m, k) for m in models for k in range(nkeys) if (k, m) not in _dead]
    ready = [sl for sl in slots if rest_ends(*sl) <= now]
    # Resting slots are skipped (each call on them spends quota); if all rest, try the
    # one whose rest ends first.
    slots = ready or sorted(slots, key=lambda sl: rest_ends(*sl))[:1]
    last_error, tried, saw_quota = "", [], False
    while slots:
        model, k = slots.pop(0)
        if (model, k) in tried or _busy_until.get(model, 0) > time.monotonic() and ready:
            continue
        tried.append((model, k))
        try:
            return await client(k).aio.models.generate_content(model=model, contents=contents, config=config)
        except HTTPException:
            raise
        except Exception as exc:
            last_error = str(exc)
            log.warning("Gemini call failed with %s (key %d): %s", model, k + 1, last_error[:200])
            if "429" in last_error or "RESOURCE_EXHAUSTED" in last_error:
                # Free-tier quotas are per project and model: rest this pair, try the next key.
                _key_busy[(k, model)] = time.monotonic() + QUOTA_COOLDOWN_S
                saw_quota = True
                continue
            bad_setting = "thinking" in last_error.lower() or "INVALID_ARGUMENT" in last_error
            if bad_setting and getattr(config, "thinking_config", None) is not None:
                # Some models do not accept a thinking setting: drop it and try this model again.
                config = config.model_copy(update={"thinking_config": None})
                tried.remove((model, k))
                slots.insert(0, (model, k))
                continue
            if "404" in last_error or "NOT_FOUND" in last_error:
                _dead.add((k, model))
                hint = re.search(r"use models/([\w.-]+)", last_error)
                if hint:
                    slots.insert(0, (hint.group(1), k))
                continue
            if any(code in last_error for code in ("503", "504", "500", "UNAVAILABLE", "DEADLINE_EXCEEDED")):
                _busy_until[model] = time.monotonic() + COOLDOWN_S
                continue
            if "timed out" in last_error.lower() or "timeout" in type(exc).__name__.lower():
                _busy_until[model] = time.monotonic() + COOLDOWN_S
                continue
            break
    raise GeminiError(last_error, rate_limited=saw_quota)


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
async def ai_check(request: Request):
    _debug_allowed(request)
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
async def log_tail(request: Request, lines: int = 80):
    _debug_allowed(request)
    """Last lines of logs/server.log, for debugging from a phone or browser."""
    from pathlib import Path
    path = Path(__file__).resolve().parent.parent / "logs" / "server.log"
    try:
        text = path.read_text(errors="replace").splitlines()[-max(1, min(lines, 400)):]
    except OSError as exc:
        return {"error": str(exc)}
    out = "\n".join(text)
    for key in api_keys():
        if len(key) > 8:
            out = out.replace(key, "[key]")
    from fastapi.responses import PlainTextResponse
    return PlainTextResponse(out)


@router.get("/api/speedtest")
async def speedtest(request: Request):
    _debug_allowed(request)
    """Time one small request per model (thinking off, 20 s limit). Open in a browser."""
    import asyncio
    import time
    names = []
    for m in turn_models() + FALLBACK_MODELS:
        if m not in names:
            names.append(m)
    config = types.GenerateContentConfig(
        response_mime_type="application/json", temperature=0,
        thinking_config=types.ThinkingConfig(thinking_level="low"))
    prompt = [types.Content(role="user", parts=[types.Part(
        text='A TV menu shows Home, Movies, Settings; Movies is highlighted. To reach Settings, '
             'which one arrow? Reply JSON {"press": "..."}')])]

    async def one(model):
        t0 = time.monotonic()
        cfg = config
        for _ in range(2):
            try:
                r = await asyncio.wait_for(
                    client().aio.models.generate_content(model=model, contents=prompt, config=cfg), 20)
                return {"model": model, "seconds": round(time.monotonic() - t0, 1), "answer": (r.text or "")[:60]}
            except Exception as exc:
                msg = str(exc)
                if "thinking" in msg.lower() and cfg.thinking_config is not None:
                    cfg = cfg.model_copy(update={"thinking_config": None})
                    continue
                return {"model": model, "seconds": round(time.monotonic() - t0, 1),
                        "error": (msg or type(exc).__name__)[:120]}

    results = await asyncio.gather(*(one(m) for m in names))
    ok = sorted([r for r in results if "error" not in r], key=lambda r: r["seconds"])
    return {"fastest_first": ok, "failed": [r for r in results if "error" in r]}


@router.get("/api/probe")
async def probe(request: Request, model: str, thinking: str = "0", json_mode: int = 1, image: int = 0,
                timeout: int = 30):
    _debug_allowed(request)
    """One timed test call. thinking: "0" (off), "none" (model default), "low"/"high" (level).
    Lets us find a working model and setting without restarting the server."""
    import asyncio
    import time
    cfg = {"temperature": 0}
    if json_mode:
        cfg["response_mime_type"] = "application/json"
    if thinking == "0":
        cfg["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
    elif thinking in ("low", "medium", "high", "minimal"):
        cfg["thinking_config"] = types.ThinkingConfig(thinking_level=thinking)
    parts = [types.Part(text='A TV menu shows Home, Movies, Settings; Movies is highlighted. '
                             'To reach Settings, which one arrow? Reply JSON {"press": "..."}')]
    if image:
        import base64 as b64
        # 1x1 grey JPEG, to check that image input is accepted.
        parts.insert(0, types.Part.from_bytes(data=b64.b64decode(
            "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////"
            "////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAB"
            "PxA="), mime_type="image/jpeg"))
    t0 = time.monotonic()
    try:
        r = await asyncio.wait_for(client().aio.models.generate_content(
            model=model, contents=[types.Content(role="user", parts=parts)],
            config=types.GenerateContentConfig(**cfg)), timeout)
        return {"model": model, "thinking": thinking, "ok": True,
                "seconds": round(time.monotonic() - t0, 1), "answer": (r.text or "")[:80]}
    except Exception as exc:
        return {"model": model, "thinking": thinking, "ok": False,
                "seconds": round(time.monotonic() - t0, 1), "error": (str(exc) or type(exc).__name__)[:300]}
