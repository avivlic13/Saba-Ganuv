"""TV guidance without the Gemini Live API ("turn mode").

Some API keys (new free keys, for example) list no Live model. Then GuideSession falls back
to this class. It speaks the same WebSocket protocol as gemini_session.py, so the phone page
(frontend/tv/) needs only one extra message type:

  Server -> browser   {"type": "say", "text": "..."}   the phone speaks it with its own voice

How a turn works:
  - The phone streams mic audio and camera frames as usual. The server keeps the latest frame.
  - A simple loudness detector cuts the mic stream into utterances (1 s of quiet ends one).
  - After an utterance, a "screen_changed" or a "no_change" message, the server sends the
    latest frame (plus the utterance as audio) to a regular Gemini model and asks for one
    report_step in JSON. NavTracker checks the press exactly as in Live mode, and the phone
    plays the recorded cue.
"""
import array
import asyncio
import base64
import io
import json
import logging
import math
import time
import wave

from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types

from ai import GeminiError, generate, turn_models
from prompts import SYSTEM_INSTRUCTION
from step_validator import PHRASES, NavTracker

log = logging.getLogger("clearguide")

KIND_AUDIO = 0x01
KIND_VIDEO = 0x02
RATE = 16000

SPEECH_RMS = 0.03          # loudness (0-1) that counts as speech
SPEECH_START_CHUNKS = 3    # 3 x 40 ms of speech starts an utterance
SILENCE_END_S = 1.0        # older users pause mid-sentence
MAX_UTTERANCE_S = 15.0

TURN_ADDENDUM = """
HOW THIS SESSION WORKS (overrides anything above about tools or speaking):
You do not speak and you have no tools. Each turn you get the CURRENT camera image, and
sometimes the user's speech as audio or an event like "[screen changed]". Reply with ONLY a
JSON object:
{"heard": "what the user said, or empty",
 "say": "what to tell the user in 1-2 short sentences, or empty",
 "step": null or an object with these fields: detected_platform, goal, subtask,
   subtask_number, total_subtasks, previous_press_result (first_step | moved_as_expected |
   did_not_move | moved_wrong_way | new_screen), target_type (tv_ui_element | remote_button |
   none), target_label, focus_label, focus_bbox_norm [ymin,xmin,ymax,xmax] 0-1000,
   target_bbox_norm, target_direction, next_press (up|down|left|right|ok|back|home|none)}
Rules: give a step whenever you know the goal and can see the TV. The app speaks the button
press itself, so when step.next_press is a button, "say" must NOT mention any button (leave it
empty or say something short like "Let's open the settings."). Use "say" for greetings,
questions about the goal, asking to point the phone at the TV, and "All done!" (with
next_press "none" and target_type "none").
"""


def _rms(pcm: bytes) -> float:
    a = array.array("h", pcm)
    if not a:
        return 0.0
    return math.sqrt(sum(v * v for v in a) / len(a)) / 32768.0


def _wav(pcm: bytes) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    return buf.getvalue()


def _parse(text: str):
    text = (text or "").strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        return json.loads(text[start:end + 1])
    except ValueError:
        return None


class TurnGuide:
    def __init__(self, ws: WebSocket, nav: NavTracker):
        self.ws = ws
        self.nav = nav
        self.frame = None
        self.history = []          # short text log of earlier turns, for context
        self.goal_known = False
        self.speech = bytearray()
        self.loud = 0
        self.in_speech = False
        self.last_loud = 0.0
        self.started_speech = 0.0
        self.lock = asyncio.Lock()
        self.pending = None        # (event_text, audio) waiting while a turn runs
        self.noise = 0.01          # background loudness (TV sound, room): low percentile of recent levels
        self.levels = []

    async def send_json(self, obj) -> None:
        await self.ws.send_text(json.dumps(obj))

    async def say(self, text: str) -> None:
        if text:
            await self.send_json({"type": "say", "text": text})
            await self.send_json({"type": "transcript", "role": "assistant", "text": text})

    async def run(self) -> None:
        log.info("Turn mode: no Live model for this key, using regular Gemini calls")
        await self.send_json({"type": "status", "status": "ready"})
        await self.say("Hello! Point your phone at the TV, and tell me what you would like to do.")
        while True:
            msg = await self.ws.receive()
            if msg["type"] == "websocket.disconnect":
                raise WebSocketDisconnect()
            data = msg.get("bytes")
            if data:
                kind, body = data[0], data[1:]
                if kind == KIND_VIDEO:
                    self.frame = bytes(body)
                elif kind == KIND_AUDIO:
                    await self._audio(bytes(body))
                continue
            text = msg.get("text")
            if not text:
                continue
            payload = json.loads(text)
            kind = payload.get("type")
            if kind == "screen_changed":
                self.nav.mark_user_acted("screen_changed")
                self._schedule("[screen changed] The user pressed a button. Look at the new image, "
                               "check where the highlight is now, and give the next step.")
            elif kind == "no_change":
                self.nav.mark_user_acted("no_change")
                self._schedule("[no change] The screen has not changed since the last instruction.")
            elif kind == "text" and payload.get("text"):
                self._schedule("The user typed: " + payload["text"])

    async def _audio(self, pcm: bytes) -> None:
        now = time.monotonic()
        level = _rms(pcm)
        # Background = a low percentile of the last ~3 s, so a playing TV is not taken for speech.
        self.levels.append(level)
        del self.levels[:-75]
        if len(self.levels) >= 10:
            self.noise = sorted(self.levels)[len(self.levels) // 5]
        loud = level > max(SPEECH_RMS, self.noise * 2.5)
        if not self.in_speech:
            self.loud = self.loud + 1 if loud else 0
            self.speech.extend(pcm)
            del self.speech[:-RATE * 2 * 1]  # keep 1 s of lead-in
            if self.loud >= SPEECH_START_CHUNKS:
                self.in_speech, self.started_speech, self.last_loud = True, now, now
            return
        self.speech.extend(pcm)
        if loud:
            self.last_loud = now
        if now - self.last_loud > SILENCE_END_S or now - self.started_speech > MAX_UTTERANCE_S:
            audio = bytes(self.speech)
            self.speech.clear()
            self.in_speech, self.loud = False, 0
            if self.nav.event is None or not self.nav.user_acted:
                self.nav.mark_user_acted("speech")
            log.info("utterance: %.1fs of audio (background level %.3f)", len(audio) / (RATE * 2), self.noise)
            self._schedule("[the user spoke] Listen to the audio.", audio)

    def _schedule(self, event: str, audio: bytes = None) -> None:
        if self.lock.locked():
            self.pending = (event, audio)  # newest wins; it is handled after the running turn
            return
        asyncio.create_task(self._turn(event, audio))

    async def _turn(self, event: str, audio) -> None:
        async with self.lock:
            try:
                await self._ask(event, audio)
            except WebSocketDisconnect:
                return
            except Exception:
                log.exception("turn failed")
        if self.pending:
            event, audio = self.pending
            self.pending = None
            asyncio.create_task(self._turn(event, audio))

    async def _ask(self, event: str, audio) -> None:
        parts = []
        if self.history:
            parts.append(types.Part(text="Earlier in this session:\n" + "\n".join(self.history[-10:])))
        frame = self.frame  # the exact image this turn looks at; sent back with the step
        if frame:
            parts.append(types.Part.from_bytes(data=frame, mime_type="image/jpeg"))
        else:
            parts.append(types.Part(text="(No camera image yet.)"))
        if audio:
            parts.append(types.Part.from_bytes(data=_wav(audio), mime_type="audio/wav"))
        parts.append(types.Part(text=event))
        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION + TURN_ADDENDUM,
            response_mime_type="application/json",
            temperature=0.3,
            # A remote-control step needs speed more than deep reasoning.
            thinking_config=types.ThinkingConfig(thinking_budget=0),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        t0 = time.monotonic()
        if audio:
            await self.send_json({"type": "thinking"})
        try:
            resp = await generate([types.Content(role="user", parts=parts)], config, models=turn_models())
        except GeminiError as exc:
            log.warning("turn: Gemini error %s", str(exc)[:200])
            await self.say("Sorry, I am a bit busy. Please try again in a moment."
                           if exc.rate_limited else "Sorry, something went wrong. Please try again.")
            return
        out = _parse(resp.text) or {}
        log.info("turn answered in %.1fs: %s", time.monotonic() - t0, str(out)[:300])
        heard = (out.get("heard") or "").strip()
        if heard:
            self.history.append("User: " + heard)
            await self.send_json({"type": "transcript", "role": "user", "text": heard})
        step = out.get("step") if isinstance(out.get("step"), dict) else None
        say = (out.get("say") or "").strip()
        if not step:
            if say:
                self.history.append("You said: " + say)
            await self.say(say)
            return
        press, note = self.nav.check(step)
        if note:
            log.info("corrected press %s -> %s (%s)", step.get("next_press"), press, note)
            step["next_press"] = press
            step["corrected"] = note
            if press != "none" and step.get("target_type") == "none":
                step["target_type"] = "tv_ui_element"
        if frame:
            # The camera keeps moving while the model thinks, so boxes are drawn on this
            # snapshot (the image the model saw), not on the live video.
            step["snapshot"] = base64.b64encode(frame).decode()
        await self.send_json({"type": "step", "step": step})
        self.history.append("Step: %s; highlighted %s; told the user to press %s"
                            % (step.get("subtask"), step.get("focus_label"), press))
        if press in PHRASES:
            seen = self.nav.effective_result
            lead = ("pre_again" if seen == "did_not_move" else "pre_sorry" if seen == "moved_wrong_way"
                    else "pre_good" if seen == "moved_as_expected" else None)
            await self.send_json({"type": "cue", "press": press, "lead": lead})
        else:
            await self.say(say)
