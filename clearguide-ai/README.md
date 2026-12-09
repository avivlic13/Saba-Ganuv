# ClearGuide AI: guide for agents working on this folder

ClearGuide helps an older adult operate their TV. They point a phone at the TV, say what they
want ("open YouTube", "turn on subtitles") and hear one remote-button press at a time
("Press down.", "Press OK."). The phone watches the TV after every press and the next
instruction is based on what actually changed on screen.

This folder is a working prototype: Python server plus a plain web page, using the Gemini Live
API. It covers the PRD's "Weeks 1–2 core loop" and part of the "step state machine" milestone.
**Read the whole "Design decisions" section before you change behaviour.** Most of the code
exists to work around specific model failures that were measured in testing.

---

## 1. Run it

Python 3.9+ on macOS. The test tools use macOS-only commands.

```bash
cd clearguide-ai
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt websockets
cp backend/.env.example backend/.env        # then put a real GEMINI_API_KEY in it
cd backend && ../.venv/bin/uvicorn main:app --reload --port 8000
```

- Open http://localhost:8000 and tap **Start Help**.
- **On a phone:** the camera only works over HTTPS. Run
  `cloudflared tunnel --url http://localhost:8000` and open the `https://…trycloudflare.com` link.
- **Logs:** the server writes to the terminal and to `logs/server.log`. Each step the model
  reports and each correction the server makes is logged there, so read it first when debugging.
- **Code changes:** `--reload` restarts the server when a `.py` file changes. After a frontend
  change, reload the page. On a phone, close the tab and reopen the link, because Safari caches
  aggressively.

## 2. How it works

```
phone browser (frontend/)                    server (backend/)                    Gemini
──────────────────────────                   ─────────────────                    ──────
mic 16 kHz PCM ─────────────── WS /ws ────▶  gemini_session.py ─── Live API ───▶  gemini-4-live
camera JPEG 1/s ──────────────────────────▶   (relay)                              (hears, sees,
screen-change detector ─ screen_changed ──▶   NavTracker (step_validator.py)        calls report_step)
                                                │ checks/corrects the press
plays cue clip  ◀─────── {"type":"cue"} ───────┘
shows big key   ◀─────── {"type":"step"} ──────
plays model voice ◀───── PCM 24 kHz ─────────── (muted after a cue in the same turn)
```

### The guidance loop (one press at a time)

1. The user states a goal. The model splits it into **subtasks**, each reaching one item on
   the current screen ("highlight the gear", "open it", "highlight Subtitles").
2. The model looks at the frame and calls **`report_step`** (`backend/tools.py`). The call
   includes the goal, the subtask, the highlighted item and its box, the target and its box,
   what happened after the last press, and **one** `next_press`.
3. **`NavTracker.check()`** (`backend/step_validator.py`) decides the press that is
   actually used:
   - At the start of a subtask, it measures how many rows and columns the target is from the
     highlight, using the two boxes.
   - After each press the phone confirmed, it subtracts one move.
   - It corrects a wrong arrow, an "OK" pressed too early, a missing OK, and a goal declared
     done before OK was pressed.
4. The server sends `{"type":"cue"}`. The phone plays a **recorded clip**
   (`frontend/audio/<press>.wav`), optionally after a lead-in such as "Good.". The model's own
   audio is **muted** for the rest of that turn, so it can't say something different.
5. The phone compares small grayscale snapshots 4 times a second (`watchTick` in
   `frontend/app.js`). When the TV picture changes and then holds still, it sends a fresh
   frame and then `screen_changed`. After 12 s with no change, it sends `no_change`.
6. The server passes this on to the model ("[screen changed] … call report_step for the next
   press") and tells the tracker. A **watchdog** repeats the request if the model stays silent
   for 6 s, up to 2 times. Then the loop goes back to step 2.

The model still speaks for everything else: greeting, clarifying the goal, reassurance,
explaining a screen, and announcing that the goal is done.

## 3. File map: where to make a change

| File | What it owns | Change it when… |
|---|---|---|
| `backend/main.py` | FastAPI app, `/ws` endpoint, static files, logging setup | adding endpoints or changing how errors reach the client |
| `backend/gemini_session.py` | One browser ↔ one Gemini Live session: relay, tool-call handling, cue/mute logic, watchdog, voice-activity settings. **The module docstring is the WebSocket protocol spec.** | changing the protocol, model config or tool-call flow |
| `backend/prompts.py` | System instruction: persona, the one-press rule, the loop, Android TV hints | changing behaviour that the model controls |
| `backend/tools.py` | `report_step` schema (fields, enums, `property_ordering`) | adding or removing step fields |
| `backend/step_validator.py` | `NavTracker` (press counting and correction), `PHRASES` | changing how presses are checked |
| `backend/make_cue_audio.py` | Records `frontend/audio/*.wav` with Gemini TTS (`CUES` dict, `VOICE`) | adding or rewording a spoken cue |
| `frontend/index.html` | Layout and CSS (high contrast, big type) | visual changes |
| `frontend/app.js` | Camera and mic capture, audio playback, mic gate (`gateMic`), overlay boxes, cue playback (`playCue`), screen-change detector (`watchTick`), message handling | anything on the phone side |
| `frontend/audio-worklet.js` | Mic → 16 kHz Int16 chunks of 40 ms | only for audio-format changes |
| `frontend/audio/*.wav` | Recorded press cues (24 kHz mono, voice "Kore") | regenerate with `make_cue_audio.py`; don't hand-edit |
| `tests/` | Offline unit tests plus two live test tools (see §5) | add a test with every tracker change |

**Changes that must happen together:**
- **New `report_step` field:** `tools.py` (schema and `property_ordering`), then `prompts.py`
  (tell the model), then `step_validator.py` (if it affects presses), then `onStep()` in
  `app.js` (if it's displayed).
- **New press value:** the `PRESSES` enum in `tools.py`, `PHRASES` in `step_validator.py`,
  `CUES` in `make_cue_audio.py` (then record the clip), and `CUE_FALLBACK_TEXT` and
  `PRESS_LABELS` in `app.js`.
- **Voice:** `LIVE_VOICE` in `gemini_session.py` must equal `VOICE` in `make_cue_audio.py`.
  If you change it, re-record all clips with `--force`.

## 4. Design decisions: don't undo these without new evidence

Each item below was measured. If you change one, re-run the tests in §5 and compare results.

1. **Model: `gemini-4-live`.** `gemini-2.5-flash-native-audio-preview-09-2025` closed the
   session with **1011 internal error** in 4 of 6 runs whenever tools were enabled (0 of 4 without
   tools). `gemini-4-live` and `gemini-3.8-live` had 0 of 3 crashes. `gemini-4-live` starts
   replying about 0.45 s after voice detection ends the turn. The model is set by
   `GEMINI_LIVE_MODEL` in `.env`.
2. **Voice detection: keep `START_SENSITIVITY_HIGH`.** With `START_SENSITIVITY_LOW`, Gemini
   didn't hear even loud, clear speech at all. False interruptions from the speakerphone echo
   are handled in the browser instead: `gateMic()` sends silence while the app is speaking,
   unless the mic stays loud (`BARGE_IN_RMS`) for 160 ms. `silence_duration_ms=1000`, because
   older users pause mid-sentence.
3. **One press per instruction.** When asked for whole routes ("left, down, down, OK"), the
   model miscounted, and it was never checked against the screen. The user asked for small
   verified steps, and the PRD (FR-04/FR-06) asks for the same.
4. **The server counts presses; the model doesn't.** The model's boxes on its first look at a
   screen are accurate, but on later steps it:
   - assumed its press worked and copied the target box as the highlight box;
   - said "did not move" after the highlight had moved;
   - called `report_step` twice in one turn to override a correction;
   - declared the goal done while an item was only highlighted.

   `NavTracker` handles each of these, and there's a test for each in
   `tests/test_step_validator.py`.
5. **The phone's change signal beats the model's judgement.** `screen_changed` means the press
   happened, even if the model says it didn't. `no_change` means it didn't, even if the model
   says it did. A press counts only once per user action (`mark_user_acted`).
6. **The app speaks the presses, not the model.** The model often spoke a press before the
   server's correction arrived, so the user heard one press while the screen showed another.
   Now the presses come from fixed clips and the model is muted for that turn. The PRD has the
   same idea (§5.3, local directional cues).
7. **Watchdog.** The model sometimes doesn't reply to "[screen changed]" at all, which stalls
   the loop.

## 5. Testing your change

| Test | Command (from `clearguide-ai/`) | Needs | Cost |
|---|---|---|---|
| Tracker unit tests | `.venv/bin/python tests/test_step_validator.py` | nothing | free, instant |
| Voice smoke test | `.venv/bin/python tests/voice_smoke.py` | server running | 1 Live session |
| Simulated TV loop | `.venv/bin/python tests/sim_tv_loop.py 0,1 Spotify` | server running, macOS | 1 Live session |

- **Voice smoke test:** it should print `heard: Hello, can you hear me? What is 2 + 2?` and a
  spoken answer.
- **Simulated TV loop:**
  - It draws a fake Google TV grid. Row 0 is NETFLIX, YouTube, Prime Video, Disney+; row 1 is
    Spotify, Plex, Kan 11. It acts on each press and prints `RESULT: SUCCESS / WRONG / did not
    finish`.
  - Run several routes, because the model isn't deterministic. A good set:
    `0,1 Spotify`, `1,2 Netflix`, `0,0 Kan 11`, `1,0 Disney+`, `1,1 Prime Video`, `0,3 Spotify`.
  - The latest result was 6 of 8 routes successful. The misses were at the final OK, where the
    model spoke "press the middle button" itself instead of calling the tool.
  - `!! CUE MISMATCH` must never appear.
- **Shell:** the macOS shell is zsh. To pass a variable holding several words as separate
  arguments, write `${=var}`; plain `$var` stays one argument.

## 6. Constraints and pitfalls

- **Python 3.9** (macOS system Python). No `match`, no `X | Y` type hints, and no nested
  double quotes inside f-strings.
- **No build step and no Node.js.** The frontend is plain JS served as static files.
  - There's no Node to syntax-check JS on this machine. Use macOS's built-in engine instead:
    `osascript -l JavaScript -e 'ObjC.import("Foundation"); new Function($.NSString.stringWithContentsOfFileEncodingError("frontend/app.js", $.NSUTF8StringEncoding, null).js); "ok"'`
- **Free-tier Gemini key.** Text-to-speech allows 3 requests a minute and **10 a day**.
  `make_cue_audio.py` waits between requests and skips clips that already exist. Live sessions
  have quotas too, so don't loop the live tests needlessly.
- **Missing clips:** `home.wav`, `pre_good.wav`, `pre_again.wav` and `pre_sorry.wav` haven't
  been recorded yet because of that daily limit. Run `cd backend && ../.venv/bin/python
  make_cue_audio.py` to record them. Until then the app skips lead-ins and uses the phone's
  built-in voice for "home".
- **Secrets:** never commit `backend/.env` (it holds the API key). `.gitignore` covers it.
  Check before every commit.
- **iPhone audio:**
  - Create both `AudioContext`s synchronously inside the tap handler, before any `await`,
    or iOS keeps them suspended.
  - Don't force `sampleRate` on the playback context; that breaks on some iOS versions.
  - Errors before a session starts are shown *on* the yellow start button (`showStartError`),
    because phones have no console.
- **Screen-change detector:** the thresholds (`CHANGE_FRAC`, `STABLE_FRAC`) were never tuned
  on a real camera. A shaky hand can cause a false `screen_changed`. Look for `[watch]` lines
  in the browser console.
- **English only for now.** Hebrew (FR-02) needs prompt changes, `language_code`, Hebrew cue
  clips and RTL layout.

## 7. Status against the PRD and what's next

**Done:**
- Voice and camera loop
- One-press guidance with visual verification
- Server-side press correction
- Recorded cues
- Barge-in (the user can interrupt)
- On-screen boxes and a large key display

**Next, in order:**
1. Test on a real TV and tune the screen-change thresholds.
2. Record the missing clips.
3. Navigation graphs for the 3 hero tasks (PRD §5.2).
4. Reconnect after Gemini drops a session (PRD §6, tier 4).
5. Hebrew.
6. PWA polish and the caregiver setup screen (FR-08).

**Known weak spots:**
- Rows of different lengths make the count off by one, which costs an extra press.
- Mixed layouts, such as moving from the top tabs down to the tiles, aren't counted
  geometrically. There the tracker relies on the model's arrow choice.
