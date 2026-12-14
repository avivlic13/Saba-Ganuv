"""Bridges one browser WebSocket to one Gemini Live session.

Browser -> server
  binary frame, first byte = kind:
    0x01 + 16 kHz mono Int16 PCM   (microphone, ~40 ms chunks)
    0x02 + JPEG bytes              (camera frame, ~1 per second + one right after a screen change)
  text frame JSON:
    {"type": "text", "text": "..."}   typed message to the model (debug / tests)
    {"type": "screen_changed"}         phone saw the TV picture change and settle after an instruction
    {"type": "no_change"}              phone saw no change for 12 s after an instruction

Server -> browser
  binary frame: 24 kHz mono Int16 PCM (model voice; dropped while mute_model is set)
  text frame JSON:
    {"type": "status", "status": "ready" | "server_going_away"}
    {"type": "step", "step": {...report_step args, after NavTracker correction...}}
    {"type": "cue", "press": "left", "lead": "pre_good" | "pre_again" | "pre_sorry" | null}
        -> the phone plays frontend/audio/<lead>.wav then <press>.wav
    {"type": "transcript", "role": "user" | "assistant", "text": "..."}
    {"type": "interrupt"}       user barged in: stop playback
    {"type": "turn_complete"}
    {"type": "error", "message": "..."}
"""
import asyncio
import json
import re
import logging
import os
import time

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

import appliances
import lang as languages
from ai import api_keys
from prompts import build_system_instruction
from step_validator import PHRASES, NavTracker
from tools import TOOLS

log = logging.getLogger("clearguide")

KIND_AUDIO = 0x01
KIND_VIDEO = 0x02

DEFAULT_MODEL = "gemini-4-live"
# Languages that use the Live API. Others go straight to turn mode (turn_mode.py), which
# works with free keys and speaks with the phone's own voice. Hebrew is not in the default:
# Google's forum reports Live misunderstanding Hebrew and switching language mid-call, and
# many free keys have no Live access at all. To try Live in Hebrew: LIVE_LANGS=en,he
LIVE_LANGS = [x.strip() for x in os.environ.get("LIVE_LANGS", "en").split(",") if x.strip()]
LIVE_VOICE = "Kore"  # keep in sync with make_cue_audio.py VOICE


def build_config(lang: str = "en", appliance: str = appliances.DEFAULT) -> types.LiveConnectConfig:
    system = build_system_instruction(appliance, lang)
    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=types.Content(parts=[types.Part(text=system)]),
        tools=TOOLS,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        speech_config=types.SpeechConfig(
            # Native-audio Live models take the language from the system instruction only.
            language_code="en-US" if lang == "en" else None,
            # Same voice as the recorded press cues (make_cue_audio.py VOICE).
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=LIVE_VOICE)
            ),
        ),
        # Voice activity detection. Echo/noise false barge-ins are handled by the browser's
        # mic gate (frontend/app.js gateMic). Note: START_SENSITIVITY_LOW was tested and made
        # Gemini miss even loud, clear speech entirely, so start sensitivity stays HIGH.
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                start_of_speech_sensitivity=types.StartSensitivity.START_SENSITIVITY_HIGH,
                end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_LOW,
                # Speech must last this long before it counts as the user talking.
                prefix_padding_ms=int(os.environ.get("VAD_PREFIX_PADDING_MS", "300")),
                # Older users pause mid-sentence; wait longer before ending their turn.
                silence_duration_ms=int(os.environ.get("VAD_SILENCE_MS", "1000")),
            )
        ),
    )


_live_models_cache = None
_live_unavailable = False  # set once every Live model name was refused
_all_models = []
_list_error = ""
# Tried after the configured model and any listed ones, if Google says a name is not found.
LIVE_FALLBACKS = ["gemini-4-live", "gemini-3.8-live", "gemini-live-latest"]


def _not_found(exc) -> bool:
    t = str(exc)
    return "404" in t or "NOT_FOUND" in t or "not found" in t.lower() or "not supported" in t.lower()


async def live_models(client) -> list:
    """Model names this key may use with the Live API (bidiGenerateContent), best first."""
    global _live_models_cache
    if _live_models_cache is None:
        global _list_error
        names = []
        try:
            async for m in await client.aio.models.list():
                name = (m.name or "").replace("models/", "")
                actions = getattr(m, "supported_actions", None) or []
                _all_models.append({"name": name, "actions": list(actions)})
                if "bidiGenerateContent" in actions or "live" in name:
                    names.append(name)
        except Exception as exc:
            _list_error = str(exc)[:300]
            log.warning("Could not list Gemini models: %s", exc)

        # Prefer "live" models over native-audio previews (those crashed with tools in testing),
        # then the highest version number.
        def rank(n):
            kind = 0 if "live" in n and "native-audio" not in n else 1 if "live" in n else 2
            nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", n.split("preview")[0])]
            return (kind, -(max(nums) if nums else 0), n)
        _live_models_cache = sorted(names, key=rank)
    return _live_models_cache


async def pick_live_model(client, wanted: str) -> str:
    """Use the configured model if this key can use it; otherwise the best available one."""
    available = await live_models(client)
    if not available or wanted in available:
        return wanted
    log.warning("Live model %s is not available for this key; using %s", wanted, available[0])
    return available[0]


class GuideSession:
    def __init__(self, ws: WebSocket, lang: str = "en", appliance: str = appliances.DEFAULT,
                 autoclose: bool = False):
        self.ws = ws
        self.autoclose = autoclose
        self.lang = languages.get(lang)
        self.appliance = appliance
        self.client = genai.Client(api_key=api_keys()[0])
        self.model = os.environ.get("GEMINI_LIVE_MODEL", DEFAULT_MODEL)
        self.opened = False  # True once a Live session connected (then errors are not "model not found")
        self.started = time.monotonic()
        self.frames_sent = 0
        self.audio_chunks = 0
        self.nav = NavTracker()  # server-side press counting (see step_validator.py)
        # After a press cue, the app speaks the instruction itself (fixed recorded clips), so
        # the model's own speech for the rest of that turn is dropped: it can't contradict it.
        self.mute_model = False
        # Watchdog: after telling the model the screen changed, expect a reply within a few
        # seconds; the model occasionally stays silent, which would stall the whole loop.
        self.pending_nudge = None  # (text, sent_at, retries)

    async def send_json(self, payload: dict) -> None:
        await self.ws.send_text(json.dumps(payload))

    async def run(self) -> None:
        global _live_unavailable
        # Try the configured model, then models this key lists for Live, then known names.
        # Live mode knows only the TV loop; auto-detect and other appliances use turn mode.
        if _live_unavailable or self.lang not in LIVE_LANGS or self.appliance != "tv":
            from turn_mode import TurnGuide
            await TurnGuide(self.ws, self.nav, self.lang, self.appliance, self.autoclose).run()
            return
        listed = await live_models(self.client)
        candidates = []
        for m in [self.model] + listed + LIVE_FALLBACKS:
            if m and m not in candidates:
                candidates.append(m)
        last_exc = None
        for model in candidates:
            try:
                await self._run_with(model)
                return
            except Exception as exc:
                if self.opened or not _not_found(exc):
                    raise
                log.warning("Live model %s refused (%s); trying the next one", model, str(exc)[:120])
                last_exc = exc
        # No Live model for this key: keep the phone's live camera and mic, answer in turns.
        _live_unavailable = True
        log.warning("No Gemini Live model for this key (%s): switching to turn mode", str(last_exc)[:200])
        from turn_mode import TurnGuide
        await TurnGuide(self.ws, self.nav, self.lang, self.appliance, self.autoclose).run()

    async def _run_with(self, model: str) -> None:
        self.model = model
        async with self.client.aio.live.connect(model=self.model, config=build_config(self.lang, self.appliance)) as session:
            self.opened = True
            log.info("Gemini Live session open (model=%s)", self.model)
            await self.send_json({"type": "status", "status": "ready"})
            up = asyncio.create_task(self._upstream(session))
            down = asyncio.create_task(self._downstream(session))
            dog = asyncio.create_task(self._watchdog(session))
            done, pending = await asyncio.wait({up, down, dog}, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            for t in done:
                exc = t.exception()
                if exc and not isinstance(exc, WebSocketDisconnect):
                    raise exc
        log.info(
            "Session closed after %.1fs, %d frames, %d mic chunks",
            time.monotonic() - self.started,
            self.frames_sent,
            self.audio_chunks,
        )

    async def _nudge(self, session, text: str) -> None:
        self.pending_nudge = (text, time.monotonic(), 0)
        await session.send_realtime_input(text=text)

    async def _watchdog(self, session) -> None:
        while True:
            await asyncio.sleep(1)
            if not self.pending_nudge:
                continue
            text, sent_at, retries = self.pending_nudge
            if time.monotonic() - sent_at < 6:
                continue
            if retries >= 2:
                log.warning("model did not respond after %d retries", retries)
                self.pending_nudge = None
                continue
            log.info("model silent after nudge, retrying (%d)", retries + 1)
            self.pending_nudge = (text, time.monotonic(), retries + 1)
            await session.send_realtime_input(text=text + " Please respond now.")

    async def _upstream(self, session) -> None:
        while True:
            msg = await self.ws.receive()
            if msg["type"] == "websocket.disconnect":
                raise WebSocketDisconnect()
            data = msg.get("bytes")
            if data:
                kind, body = data[0], data[1:]
                if kind == KIND_AUDIO:
                    self.audio_chunks += 1
                    if self.audio_chunks == 1:
                        log.info("First mic audio received from browser (%d bytes)", len(body))
                    await session.send_realtime_input(
                        audio=types.Blob(data=body, mime_type="audio/pcm;rate=16000")
                    )
                elif kind == KIND_VIDEO:
                    self.frames_sent += 1
                    await session.send_realtime_input(
                        video=types.Blob(data=body, mime_type="image/jpeg")
                    )
                continue
            text = msg.get("text")
            if text:
                payload = json.loads(text)
                kind = payload.get("type")
                if kind == "text" and payload.get("text"):
                    await session.send_realtime_input(text=payload["text"])
                elif kind == "screen_changed":
                    self.nav.mark_user_acted("screen_changed")
                    # Sent by the browser when the TV image changed after an instruction
                    # (PRD §5.3 step handshake). The fresh frame was sent just before this.
                    log.info("screen changed -> asking model to re-check")
                    await self._nudge(
                        session,
                        "[screen changed] The user pressed a button. Look at the new image, "
                        "check where the highlight is now, and call report_step for the next press.",
                    )
                elif kind == "no_change":
                    self.nav.mark_user_acted("no_change")
                    log.info("no change -> nudging model")
                    await self._nudge(
                        session, "[no change] The screen has not changed since your last instruction."
                    )

    async def _downstream(self, session) -> None:
        # session.receive() yields until a turn completes, so loop forever.
        while True:
            async for msg in session.receive():
                if msg.data or msg.tool_call:
                    self.pending_nudge = None  # the model responded
                if msg.data and not self.mute_model:
                    await self.ws.send_bytes(msg.data)

                sc = msg.server_content
                if sc:
                    if sc.interrupted:
                        await self.send_json({"type": "interrupt"})
                    if sc.input_transcription and sc.input_transcription.text:
                        if self.nav.event is None or not self.nav.user_acted:
                            self.nav.mark_user_acted("speech")  # e.g. "I pressed it" / "done"
                        await self.send_json(
                            {"type": "transcript", "role": "user", "text": sc.input_transcription.text}
                        )
                    if sc.output_transcription and sc.output_transcription.text and not self.mute_model:
                        await self.send_json(
                            {"type": "transcript", "role": "assistant", "text": sc.output_transcription.text}
                        )
                    if sc.turn_complete:
                        self.mute_model = False
                        await self.send_json({"type": "turn_complete"})

                if msg.tool_call:
                    responses = []
                    for fc in msg.tool_call.function_calls or []:
                        result = {"result": "ok"}
                        if fc.name == "report_step":
                            step = dict(fc.args or {})
                            press, note = self.nav.check(step)
                            if note:
                                log.info("corrected press %s -> %s (%s)", step.get("next_press"), press, note)
                                step["next_press"] = press
                                step["corrected"] = note
                                if press != "none" and step.get("target_type") == "none":
                                    step["target_type"] = "tv_ui_element"  # not done yet
                            log.info("step: %s", step)
                            await self.send_json({"type": "step", "step": step})
                            result = {"next_press": press}
                            if press in PHRASES:
                                # The app plays the recorded cue; mute the model for this turn.
                                seen = self.nav.effective_result
                                lead = (
                                    "pre_again" if seen == "did_not_move"
                                    else "pre_sorry" if seen == "moved_wrong_way"
                                    else "pre_good" if seen == "moved_as_expected"
                                    else None
                                )
                                self.mute_model = True
                                await self.send_json({"type": "cue", "press": press, "lead": lead})
                                result["status"] = (
                                    f"The app has already told the user: '{PHRASES[press]}' "
                                    "Do NOT say any button press yourself. Say nothing now and wait "
                                    "for the screen to change or for the user to speak."
                                )
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                    if responses:
                        await session.send_tool_response(function_responses=responses)

                if msg.usage_metadata:
                    log.debug("usage: %s", msg.usage_metadata)

                if msg.go_away:
                    await self.send_json({"type": "status", "status": "server_going_away"})
