"""Voice smoke test: does the running server hear speech and answer out loud?

Makes a spoken question with macOS `say`, streams it to the server exactly like the phone's
microphone (16 kHz Int16 PCM in 40 ms chunks, then silence so voice detection ends the turn),
and prints what Gemini heard and what it said back.

Requires: the server running on localhost:8000, and macOS (`say`, `afconvert`).

Usage (from clearguide-ai/):
    .venv/bin/python tests/voice_smoke.py
Expected output:
    heard: Hello, can you hear me? What is 2 + 2?
    said:  Yes, I can hear you. Two plus two is four.
"""
import asyncio
import json
import subprocess
import tempfile
import wave
from pathlib import Path

import websockets

QUESTION = "Hello. Can you hear me? What is two plus two?"


def make_speech() -> bytes:
    tmp = Path(tempfile.mkdtemp())
    subprocess.run(["say", "-o", str(tmp / "q.aiff"), QUESTION], check=True)
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1",
                    str(tmp / "q.aiff"), str(tmp / "q.wav")], check=True)
    with wave.open(str(tmp / "q.wav")) as w:
        return w.readframes(w.getnframes())


async def main() -> None:
    pcm = make_speech()
    async with websockets.connect("ws://localhost:8000/ws") as ws:
        await ws.recv()  # ready

        async def sender():
            for i in range(0, len(pcm), 1280):  # 40 ms chunks, real time
                await ws.send(b"\x01" + pcm[i:i + 1280])
                await asyncio.sleep(0.04)
            for _ in range(75):  # 3 s of silence so voice detection ends the turn
                await ws.send(b"\x01" + b"\0" * 1280)
                await asyncio.sleep(0.04)

        task = asyncio.create_task(sender())
        heard = said = ""
        try:
            while True:
                m = await asyncio.wait_for(ws.recv(), 20)
                if isinstance(m, bytes):
                    continue
                d = json.loads(m)
                if d["type"] == "transcript":
                    if d["role"] == "user":
                        heard += d["text"]
                    else:
                        said += d["text"]
                elif d["type"] == "error":
                    print("ERROR:", d["message"])
                    break
                elif d["type"] == "turn_complete":
                    break
        except asyncio.TimeoutError:
            print("timeout: no reply within 20 s")
        task.cancel()
        print("heard:", heard.strip())
        print("said: ", said.strip())


if __name__ == "__main__":
    asyncio.run(main())
