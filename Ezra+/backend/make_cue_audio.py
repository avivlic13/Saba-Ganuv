"""Record the fixed voice cues the app plays for button presses.

The app, not the live model, speaks press instructions, so what the user hears always matches
the checked press (see step_validator.py). Clips are recorded once with Gemini TTS in the
same voice as the live model (VOICE) and saved to frontend/audio/*.wav.

Run:  cd backend && ../.venv/bin/python make_cue_audio.py
Re-run with --force to re-record existing clips.
"""
import os
import sys
import time
import wave
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv(Path(__file__).parent / ".env")

VOICE = "Kore"  # keep in sync with LIVE_VOICE in gemini_session.py
TTS_MODEL = os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts")
OUT = Path(__file__).resolve().parent.parent / "frontend" / "audio"
STYLE = ""  # plain text: style prefixes were partly read aloud

CUES = {
    # Presses (keys match next_press values)
    "up": "Press up.",
    "down": "Press down.",
    "left": "Press left.",
    "right": "Press right.",
    "ok": "Press OK. That's the round button in the middle.",
    "back": "Press back. That's the curved arrow.",
    "home": "Press home. That's the little house.",
    # Short lead-ins, chosen from what happened after the previous press
    "pre_good": "Good.",
    "pre_again": "Nothing changed yet. Let's try again.",
    "pre_sorry": "No problem.",
}


def record(client, text: str, path: Path) -> None:
    resp = client.models.generate_content(
        model=TTS_MODEL,
        contents=f"{STYLE} {text}".strip(),
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE)
                )
            ),
        ),
    )
    pcm = resp.candidates[0].content.parts[0].inline_data.data
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(pcm)


def main() -> None:
    force = "--force" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    for name, text in CUES.items():
        path = OUT / f"{name}.wav"
        if path.exists() and not force:
            print(f"skip   {path.name}")
            continue
        for attempt in range(5):
            try:
                record(client, text, path)
                break
            except genai.errors.ClientError as e:
                if e.code != 429:
                    raise
                print("  rate limited (free tier: 3 requests/min), waiting 25s...")
                time.sleep(25)
        time.sleep(21)  # stay under the free tier's 3 requests/minute
        with wave.open(str(path)) as w:
            print(f"wrote  {path.name}  ({w.getnframes() / w.getframerate():.1f}s)  {text}")


if __name__ == "__main__":
    main()
