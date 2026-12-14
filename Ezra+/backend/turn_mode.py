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
import os
import wave

from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types

from ai import GeminiError, generate, turn_models
import appliances
import lang as languages
from prompts import build_system_instruction
from remotes import BY_ID, catalog_text, layout_text
from step_validator import MOVE, PHRASES, NavTracker

log = logging.getLogger("clearguide")

KIND_AUDIO = 0x01
KIND_VIDEO = 0x02
RATE = 16000

# The remote is shown only when the user asks where a button is (REMOTE_HELP=always: every press).
REMOTE_HELP = os.environ.get("REMOTE_HELP", "ask")
RETRIES = 3
RETRY_WAIT_S = [3.0, 8.0]
MAX_REPEAT = 6  # "press left 3 times": at most this many in one instruction
SPEECH_RMS = 0.03          # loudness (0-1) that counts as speech
SPEECH_START_CHUNKS = 3    # 3 x 40 ms of speech starts an utterance
SILENCE_END_S = 1.0        # older users pause mid-sentence
MAX_UTTERANCE_S = 15.0

# After deciding a press from the TV picture, ask the user to show the remote and box the
# exact button on it (when the user asks where a button is).
REMOTE_LOOK_EVERY_S = 2.0
REMOTE_LOOK_FOR_S = 30.0
TV_CHECK_AFTER_S = 12.0
# Button descriptions for finding a press on the remote: appliances/tv.py "locate_words".
LOCATE_PROMPT = """This photo should show a TV remote control held up to a phone camera.
Find {button}.
{remote_hint}
Reply with ONLY JSON:
{{"remote_visible": true|false, "remote_id": one of the ids below or "unknown",
  "button_found": true|false,
  "bbox": [ymin, xmin, ymax, xmax] of that one button, each 0-1000 relative to the photo, or []}}
Remote ids:
{catalog}"""

TURN_ADDENDUM = """
HOW THIS SESSION WORKS (overrides anything above about tools or speaking):
You do not speak and you have no tools. Each turn you get the CURRENT camera image, and
sometimes the user's speech as audio or an event like "[screen changed]". Reply with ONLY a
JSON object:
{"heard": "what the user said, or empty",
 "say": "what to tell the user in 1-2 short sentences, or empty",
 "show_on_remote": true only when the user asks where a button is on the remote,
 "step": null or an object with these fields: detected_platform, goal, subtask,
   subtask_number, total_subtasks, previous_press_result (first_step | moved_as_expected |
   did_not_move | moved_wrong_way | new_screen), target_type (tv_ui_element | remote_button |
   none), target_label, focus_label, focus_bbox_norm [ymin,xmin,ymax,xmax] 0-1000,
   target_bbox_norm, target_direction, next_press (up|down|left|right|ok|back|home|none)}
Rules: give a step whenever you know the goal and can see the TV. The app speaks the button
press itself and then asks the user to show the remote, so when there is no question to answer,
keep "say" empty or very short ("Let's open the settings.").
If the user ASKS something ("what do you mean?", "where is it?", "I don't understand"), answer
it in "say" first, plainly and kindly, in one or two short sentences. Buttons like Home, Back,
OK and the arrows are always on the REMOTE CONTROL, never on the TV screen; say so when it helps
("The Home button is on your remote: the little house.").
Use "say" also for greetings, questions about the goal, asking to point the phone at the TV,
and "All done!" (with next_press "none" and target_type "none").
target_type is "tv_ui_element" for something on the TV screen; never draw a box on the TV for a
remote button.
THE LOOP: the camera looks at the TV. You choose the next press; the user presses it; you see
the TV again and choose the next one. If the same arrow is needed several times in a row (the
target is 3 items to the left), the app tells the user how many times to press it.
If the user asks WHERE a button is on the remote ("where is the home button?", "which one?"),
set "show_on_remote": true; the app then asks them to point the camera at the remote and
circles the button. Do not set it otherwise.
Always judge progress from what the TV shows NOW. The goal is reached only when you can SEE the
result on the TV (for "open YouTube": YouTube's own home screen with its logo and video rows is
open). Only then set next_press "none", target_type "none" and say "All done! <what is now on
the screen>." If the image shows the remote or the room instead of the TV, set next_press
"none" and ask the user to point the camera at the TV.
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


BLIND_READ_PROMPT = """This photo shows a remote control, a wall control panel, or an appliance.
Read its small display exactly as it is now. Reply with ONLY JSON:
{"readable": true|false, "display_value": the main (largest) number on the display, or null,
 "display_reading": everything written on the display, short}
If the display is blurry, cut off or not in the photo, set "readable": false."""


def _value(step: dict):
    """The main number on the controller's display (e.g. 29), from the model's step."""
    v = step.get("display_value")
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(v) if float(v).is_integer() else v
    import re
    m = re.search(r"-?\d+(?:\.\d+)?", str(v if v is not None else ""))
    if not m:
        return None
    f = float(m.group())
    return int(f) if f.is_integer() else f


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
    def __init__(self, ws: WebSocket, nav: NavTracker, lang: str = "en", appliance: str = appliances.DEFAULT,
                 autoclose: bool = False):
        self.ws = ws
        self.nav = nav
        self.lang = languages.get(lang)
        self.texts = languages.LANGS[self.lang]["say"]
        self.candidate = None       # appliance the model reported once, not yet switched to
        self.autoclose = autoclose  # "thank you" after success ends the session (phone setting)
        self.goal_done = False      # the last step said the goal is reached
        # What the controller's display showed, as TEXT only (no images are kept anywhere):
        # at the start, and just before the press we asked for. Used to catch a "success"
        # that is really the camera moving (the number did not change).
        self.start_value = None
        self.asked = None           # {"label", "before"} of the last press we asked for
        self._use_profile(appliance)
        self.frame = None
        self.frame_t = 0.0
        self.history = []          # short text log of earlier turns, for context
        self.goal_known = False
        self.speech = bytearray()
        self.loud = 0
        self.in_speech = False
        self.last_loud = 0.0
        self.started_speech = 0.0
        self.lock = asyncio.Lock()
        self.pending = None        # (event_text, audio) waiting while a turn runs
        self.phase = "tv"          # "tv", or "find_remote" while waiting for the remote in view
        self.remote_id = None      # which remote (remotes.py) the user has, once recognised
        self.remote_task = None
        self.last_told = None      # (step, press, count) of the latest instruction
        self.tv_check_task = None  # backup: look at the TV even if the phone misses the change
        self.noise = 0.01          # background loudness (TV sound, room): low percentile of recent levels
        self.levels = []

    def _use_profile(self, appliance_id: str) -> None:
        """Load one appliance profile: its instructions, JSON format and fixed sentences."""
        self.profile = appliances.get(appliance_id)
        self.phrases = self.profile["phrases"].get(self.lang) or self.profile["phrases"]["en"]
        turn = TURN_ADDENDUM if self.profile.get("tracks_presses") else self.profile["turn"]
        self.system = (build_system_instruction(self.profile["id"], self.lang) + turn
                       + appliances.DETECT_RULE)

    def _should_switch(self, reported) -> str:
        """Profile to switch to, from the model's "appliance" field, or "".

        From the general profile one clear answer is enough. Away from a specific profile
        (e.g. TV -> air conditioner) the model must say so twice in a row, so one odd frame
        (the camera passing over something else) does not throw the user out of a task."""
        target = appliances.DETECT.get(reported or "")
        if not target or target == self.profile["id"]:
            self.candidate = None
            return ""
        if self.profile["id"] == appliances.DEFAULT or self.candidate == target:
            self.candidate = None
            return target
        self.candidate = target
        return ""

    async def send_json(self, obj) -> None:
        await self.ws.send_text(json.dumps(obj))

    async def say(self, text: str) -> None:
        if text:
            await self.send_json({"type": "say", "text": text})
            await self.send_json({"type": "transcript", "role": "assistant", "text": text})

    async def run(self) -> None:
        log.info("Turn mode (lang=%s, appliance=%s)", self.lang, self.profile["id"])
        await self.send_json({"type": "status", "status": "ready"})
        await self.say(self.texts["hello"])
        while True:
            msg = await self.ws.receive()
            if msg["type"] == "websocket.disconnect":
                raise WebSocketDisconnect()
            data = msg.get("bytes")
            if data:
                kind, body = data[0], data[1:]
                if kind == KIND_VIDEO:
                    self.frame = bytes(body)
                    self.frame_t = time.monotonic()
                elif kind == KIND_AUDIO:
                    await self._audio(bytes(body))
                continue
            text = msg.get("text")
            if not text:
                continue
            payload = json.loads(text)
            kind = payload.get("type")
            if self.phase == "find_remote" and kind in ("screen_changed", "no_change"):
                continue  # the camera is moving to the remote, not the TV changing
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
        if audio and self.phase == "find_remote":
            self._stop_remote_search()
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

    async def _ask(self, event: str, audio, switched: bool = False) -> None:
        if self.tv_check_task and not self.tv_check_task.done():
            self.tv_check_task.cancel()  # a real turn is happening: the backup is not needed
        parts = []
        if self.history:
            parts.append(types.Part(text="Earlier in this session:\n" + "\n".join(self.history[-10:])))
        frame, frame_t = self.frame, self.frame_t  # the image this turn looks at
        if frame:
            parts.append(types.Part.from_bytes(data=frame, mime_type="image/jpeg"))
        else:
            parts.append(types.Part(text="(No camera image yet.)"))
        if audio:
            parts.append(types.Part.from_bytes(data=_wav(audio), mime_type="audio/wav"))
        if not self.profile.get("tracks_presses") and (self.start_value is not None or self.asked):
            memo = ["Display readings remembered by the app (trust these, they do not change):"]
            if self.start_value is not None:
                memo.append("- at the start: %s" % self.start_value)
            if self.asked:
                memo.append("- just BEFORE the last press (%s): %s" % (self.asked["label"], self.asked["before"]))
            parts.append(types.Part(text="\n".join(memo)))
        parts.append(types.Part(text=event))
        config = types.GenerateContentConfig(
            system_instruction=self.system,
            response_mime_type="application/json",
            temperature=0.3,
            # A remote-control step needs speed more than deep reasoning. (thinking_budget=0 is
            # refused by gemini-3.5-flash-lite with 400; thinking_level="low" works.)
            thinking_config=types.ThinkingConfig(thinking_level="low"),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        t0 = time.monotonic()
        if audio:
            await self.send_json({"type": "thinking"})
        resp = None
        for attempt in range(RETRIES):
            try:
                resp = await generate([types.Content(role="user", parts=parts)], config, models=turn_models())
                break
            except GeminiError as exc:
                # Never tell the user the service is busy: keep "thinking" and try again quietly.
                log.warning("turn: Gemini error (attempt %d): %s", attempt + 1, str(exc)[:200])
                if attempt == RETRIES - 1:
                    break
                await self.send_json({"type": "thinking"})
                await asyncio.sleep(RETRY_WAIT_S[min(attempt, len(RETRY_WAIT_S) - 1)])
        if resp is None:
            if audio:  # only after all retries; sounds like a normal conversation
                await self.say(self.texts["again"])
            return
        out = _parse(resp.text) or {}
        log.info("turn answered in %.1fs: %s", time.monotonic() - t0, str(out)[:300])
        heard = (out.get("heard") or "").strip()
        if heard and not switched:  # after a switch the same words were already logged
            self.history.append("User: " + heard)
            await self.send_json({"type": "transcript", "role": "user", "text": heard})
        if out.get("thanks") and self.goal_done and self.autoclose and heard:
            # The task is done and the user said thank you: say goodbye and close, as if they
            # had tapped "סיום" (the phone setting "auto-close" is on).
            log.info("user thanked after success: closing")
            await self.say(self.texts["bye"])
            await self.send_json({"type": "end"})
            return
        new = "" if switched else self._should_switch(out.get("appliance"))
        first_step = isinstance(out.get("step"), dict)
        if new and first_step and not appliances.get(new).get("tracks_presses") \
                and not self.profile.get("tracks_presses"):
            # Same answer format (both are button-on-a-controller profiles): keep this answer,
            # use the new profile from the next turn on. Saves one request and ~1.5 s.
            log.info("appliance: %s -> %s (answer kept)", self.profile["id"], new)
            self._use_profile(new)
            self.history.append("(The device is: %s)" % self.profile["name"]["en"])
            await self.send_json({"type": "appliance", "id": new})
            new = ""
        if new:
            # The camera shows a TV / air conditioner: answer this same turn again with that
            # appliance's own instructions (one extra request, once per switch).
            log.info("appliance: %s -> %s", self.profile["id"], new)
            self._use_profile(new)
            self.nav._reset()
            self.history.append("(The device is: %s)" % self.profile["name"]["en"])
            await self.send_json({"type": "appliance", "id": new})
            await self._ask(event, audio, switched=True)
            return
        step = out.get("step") if isinstance(out.get("step"), dict) else None
        say = (out.get("say") or "").strip()
        if not step:
            if say:
                self.history.append("You said: " + say)
            await self.say(say)
            return
        if not self.profile.get("tracks_presses"):
            await self._control_step(step, say, frame, frame_t)
            return
        press, note = self.nav.check(step)
        if note:
            log.info("corrected press %s -> %s (%s)", step.get("next_press"), press, note)
            step["next_press"] = press
            step["corrected"] = note
            if press != "none" and step.get("target_type") == "none":
                step["target_type"] = "tv_ui_element"
        if step.get("target_type") == "remote_button":
            # A remote button is boxed later, on the camera view of the remote itself.
            step["target_bbox_norm"] = []
            step["focus_bbox_norm"] = []
        # How old the analysed frame is: the phone hides the boxes if the camera moved since.
        step["frame_age_ms"] = int((time.monotonic() - frame_t) * 1000) if frame else 0
        await self.send_json({"type": "step", "step": step})
        self.history.append("Step: %s; highlighted %s; told the user to press %s"
                            % (step.get("subtask"), step.get("focus_label"), press))
        if press in PHRASES and say and heard:
            # The user said something: speak the answer before the press. (Live mode keeps the
            # model quiet during presses; here an unanswered question left users stuck.)
            self.history.append("You said: " + say)
            await self.say(say)
        self.goal_done = press == "none" and step.get("target_type") == "none"
        if press in PHRASES:
            seen = self.nav.effective_result
            lead = ("pre_again" if seen == "did_not_move" else "pre_sorry" if seen == "moved_wrong_way"
                    else "pre_good" if seen == "moved_as_expected" else None)
            count = self._repeat_count(press)
            self.last_told = (step, press, count)
            want_remote = REMOTE_HELP == "always" or (bool(out.get("show_on_remote")) and heard)
            if want_remote:
                self._start_remote_search(step, press, lead, count)
            else:
                await self._tell_press(press, lead, count)
        else:
            await self.say(say)

    async def _blind_read(self, frame):
        """Read the display's main number from the image ALONE: no goal, no history.

        In testing the guiding model, knowing the user wanted 29, "saw" 29 on a display that
        still showed 28. A separate call that does not know what we hope for is not biased."""
        if not frame:
            return None
        config = types.GenerateContentConfig(
            response_mime_type="application/json", temperature=0,
            thinking_config=types.ThinkingConfig(thinking_level="low"),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True))
        try:
            resp = await generate([types.Content(role="user", parts=[
                types.Part.from_bytes(data=frame, mime_type="image/jpeg"),
                types.Part(text=BLIND_READ_PROMPT)])], config, models=turn_models())
        except GeminiError as exc:
            log.warning("blind read failed: %s", str(exc)[:150])
            return None
        out = _parse(resp.text) or {}
        log.info("blind read: %s", out)
        return _value(out) if out.get("readable") else None

    async def _control_step(self, step: dict, say: str, frame, frame_t: float) -> None:
        """A step on a remote / wall panel / appliance button (no TV highlight, no counting).
        The phone boxes the button and shows its label; the model's sentence is spoken."""
        done = step.get("target_type") == "none" or step.get("next_press") == "none"
        label = str(step.get("target_label") or "").strip()[:14]
        value = _value(step)
        if self.start_value is None and value is not None:
            self.start_value = value
        claimed = done or step.get("previous_press_result") == "moved_as_expected"
        if self.asked and self.asked.get("before") is not None and claimed:
            # Progress is claimed after a press: check the number with an unbiased reading.
            blind = await self._blind_read(frame)
            if blind is not None:
                value = blind
                step["display_value"] = blind
        if self.asked and value is not None and value == self.asked["before"] and claimed:
            # The model says it worked, but the number is the same as before the press: the
            # camera moved, or the press was not received. Ask for the same press again.
            log.info("display still %s after %s: not a success", value, self.asked["label"])
            step.update(previous_press_result="did_not_move", target_type="device_control",
                        target_label=self.asked["label"], next_press="press", corrected="display_unchanged")
            if done:
                step["target_bbox_norm"] = []  # the model gave no box for a finished task
            done, label = False, self.asked["label"]
            say = self.texts["still"].format(value=value, label=label)
        if done or not label:
            step["target_type"], step["next_press"] = "none", "none"
        else:
            step["target_type"] = "device_control"
            step["next_press"] = label  # the phone shows it in the big key, e.g. "MODE"
        step["focus_bbox_norm"] = []
        step["frame_age_ms"] = int((time.monotonic() - frame_t) * 1000) if frame else 0
        await self.send_json({"type": "step", "step": step})
        self.goal_done = done
        if not done:
            # Remember the number BEFORE this press (keep the older one if this is a repeat
            # of the same press and the display could not be read now).
            before = value if value is not None else (self.asked or {}).get("before")
            self.asked = {"label": label, "before": before}
        else:
            self.asked = None
        # No fixed lead-in ("Good.") here: the model writes the whole sentence for these
        # appliances, and it already says whether the last press worked.
        lead = None
        self.history.append("Step: %s; display shows %s; told the user to press %s"
                            % (step.get("subtask"), step.get("display_reading"), step["next_press"]))
        if say:
            self.history.append("You said: " + say)
        await self.say((self._lead_text(lead) if not done else "") + say)

    def _repeat_count(self, press: str) -> int:
        """How many times to press this arrow, from the tracker's measured distance."""
        rem = self.nav.remaining
        if press not in MOVE or not rem:
            return 1
        rows, cols = rem
        n = abs(rows) if press in ("up", "down") else abs(cols)
        n = max(1, min(n, MAX_REPEAT))
        if n > 1:
            # The phone will see the result of all n presses at once; let the tracker measure
            # afresh next time instead of counting one press.
            self.nav._reset()
        return n

    def _lead_text(self, lead) -> str:
        return (self.phrases.get(lead, "") + " ") if lead else ""

    async def _tell_press(self, press: str, lead, count: int) -> None:
        if count <= 1:
            await self.send_json({"type": "cue", "press": press, "lead": lead})
            return
        words = self.profile["press_words"].get(self.lang, self.profile["press_words"]["en"])
        await self.send_json({"type": "presses", "press": press, "count": count})
        await self.say(self._lead_text(lead) + self.texts["press_n"].format(press=words.get(press, press), n=count))

    # ---------- show the button on the remote ----------
    def _start_remote_search(self, step: dict, press: str, lead, count: int = 1) -> None:
        self._stop_remote_search()
        self.phase = "find_remote"
        self.remote_task = asyncio.create_task(self._find_remote(step, press, lead, count))

    def _stop_remote_search(self) -> None:
        self.phase = "tv"
        if self.remote_task and not self.remote_task.done():
            self.remote_task.cancel()
        self.remote_task = None

    async def _find_remote(self, step: dict, press: str, lead, count: int = 1) -> None:
        await self.say(self._lead_text(lead) + self.texts["point_remote"])
        await asyncio.sleep(2.5)  # time to turn the phone
        deadline = time.monotonic() + REMOTE_LOOK_FOR_S
        config = types.GenerateContentConfig(
            response_mime_type="application/json", temperature=0,
            thinking_config=types.ThinkingConfig(thinking_level="low"),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True))
        hint = ("The user's remote was recognised before as: " + layout_text(self.remote_id)
                if self.remote_id else "First recognise which remote this is, then use its layout.")
        prompt = LOCATE_PROMPT.format(button=self.profile["locate_words"].get(press, press), remote_hint=hint,
                                      catalog=catalog_text())
        found = None
        sent_at = 0.0
        try:
            while time.monotonic() < deadline and self.phase == "find_remote":
                frame, frame_t = self.frame, self.frame_t
                if frame:
                    try:
                        resp = await generate([types.Content(role="user", parts=[
                            types.Part.from_bytes(data=frame, mime_type="image/jpeg"),
                            types.Part(text=prompt)])], config, models=turn_models())
                        out = _parse(resp.text) or {}
                        box = out.get("bbox")
                        log.info("remote look: %s", str(out)[:200])
                        rid = out.get("remote_id")
                        if out.get("remote_visible") and rid in BY_ID and rid != self.remote_id:
                            first_time = self.remote_id is None
                            self.remote_id = rid
                            self.history.append("The user's remote: " + BY_ID[rid]["name"])
                            if first_time and rid != "generic_tv":
                                short = BY_ID[rid]["name"].split(" (")[0].split(" / ")[0]
                                await self.say("I see your " + short + "." if self.lang == "en"
                                               else self.texts["see_remote"])
                        if out.get("button_found") and isinstance(box, list) and len(box) == 4:
                            found = (frame_t, box)
                            break
                    except GeminiError as exc:
                        log.warning("remote look failed: %s", str(exc)[:150])
                await asyncio.sleep(REMOTE_LOOK_EVERY_S)
            if self.phase != "find_remote":
                return
            self.phase = "tv"
            if found:
                frame_t, box = found
                await self.send_json({"type": "step", "step": dict(
                    step, target_type="remote_button", target_label=press.upper(),
                    target_bbox_norm=box, focus_bbox_norm=[],
                    frame_age_ms=int((time.monotonic() - frame_t) * 1000))})
                await self._tell_press(press, None, count)
            else:
                await self.say(self.texts["no_remote"])
                await self._tell_press(press, None, count)
            self.remote_task = None  # done searching: the reminder below must not be cancelled
            asyncio.create_task(self._back_to_tv_reminder())
        except asyncio.CancelledError:
            pass

    async def _back_to_tv_reminder(self) -> None:
        await asyncio.sleep(4.0)  # let the press phrase play first
        if self.phase == "tv":
            try:
                await self.say(self.texts["back_to_tv"])
            except Exception:
                return
            # Usually the phone notices the camera turning back to the TV and sends
            # "screen_changed". If it does not within TV_CHECK_AFTER_S, look anyway.
            self.tv_check_task = asyncio.create_task(self._tv_check_later())

    async def _tv_check_later(self) -> None:
        try:
            await asyncio.sleep(TV_CHECK_AFTER_S)
        except asyncio.CancelledError:
            return
        if self.phase == "tv" and not self.lock.locked():
            log.info("no screen change reported: checking the TV anyway")
            self.nav.mark_user_acted("screen_changed")
            self._schedule("[check] The user pressed the button and should be pointing the camera "
                           "back at the TV. Judge the result and give the next step.")
