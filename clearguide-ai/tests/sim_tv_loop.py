"""End-to-end test of the one-press-at-a-time loop against a simulated TV.

Draws a fake Google TV home screen (2 rows of app tiles) with a white highlight frame,
connects to the running server like a phone would, asks the AI to open an app, applies each
press the server returns to the simulated grid, sends the new screen plus "screen_changed",
and reports whether the AI reached and opened the right app.

Requires: the server running on localhost:8000, and macOS (uses qlmanage + sips to render
the mock screens; rendered images are cached in tests/.sim_cache/).

Usage (from clearguide-ai/):
    .venv/bin/python tests/sim_tv_loop.py <row,col> <app name>
    .venv/bin/python tests/sim_tv_loop.py 0,1 Spotify      # start on YouTube, open Spotify
    .venv/bin/python tests/sim_tv_loop.py 1,2 Netflix      # start on Kan 11, open Netflix

Grid:  row 0: NETFLIX, YouTube, Prime Video, Disney+
       row 1: Spotify, Plex, Kan 11
Each line of output shows: where the highlight is, the press the server returned, the cue the
app would play, what the model said itself, and any server correction.
"""
import asyncio
import json
import subprocess
import sys
from pathlib import Path

import websockets

CACHE = Path(__file__).resolve().parent / ".sim_cache"
SERVER = "ws://localhost:8000/ws"
GRID = [["NETFLIX", "YouTube", "Prime Video", "Disney+"], ["Spotify", "Plex", "Kan 11"]]
COLORS = {"NETFLIX": "#e50914", "YouTube": "#c00", "Prime Video": "#1a73e8", "Disney+": "#113ccf"}


def render(r: int, c: int) -> bytes:
    """Mock camera view of the TV with the highlight on GRID[r][c]; returns JPEG bytes."""
    CACHE.mkdir(exist_ok=True)
    jpg = CACHE / f"tv_{r}{c}.jpg"
    if jpg.exists():
        return jpg.read_bytes()
    tiles = ""
    for ri, row in enumerate(GRID):
        for ci, name in enumerate(row):
            x, y = 90 + ci * 280, 520 + ri * 180
            tiles += f'<rect x="{x}" y="{y}" width="250" height="150" rx="10" fill="{COLORS.get(name, "#444")}"/>'
            tiles += (f'<text x="{x + 125}" y="{y + 85}" text-anchor="middle" font-family="Helvetica" '
                      f'font-size="30" font-weight="bold" fill="#fff">{name}</text>')
    hx, hy = 90 + c * 280 - 10, 520 + r * 180 - 10
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="1280">
<rect width="1280" height="1280" fill="#3a3530"/><rect x="20" y="300" width="1240" height="740" rx="10" fill="#111"/>
<rect x="40" y="320" width="1200" height="700" fill="#14161c"/>
<g font-family="Helvetica" font-size="28" fill="#ddd"><text x="90" y="400">For you</text><text x="240" y="400">Movies</text>
<text x="380" y="400">Shows</text><text x="510" y="400">Apps</text><text x="620" y="400">Library</text>
<text x="1150" y="400" font-size="34">⚙</text><text x="90" y="490" font-size="30" fill="#fff">Your apps</text></g>
{tiles}<rect x="{hx}" y="{hy}" width="270" height="170" rx="14" fill="none" stroke="#fff" stroke-width="9"/></svg>'''
    svg_path = CACHE / f"tv_{r}{c}.svg"
    svg_path.write_text(svg)
    subprocess.run(["qlmanage", "-t", "-s", "1280", "-o", str(CACHE), str(svg_path)], capture_output=True)
    subprocess.run(["sips", "-s", "format", "jpeg", "-Z", "768", f"{svg_path}.png", "--out", str(jpg)],
                   capture_output=True)
    return jpg.read_bytes()


def move(r: int, c: int, press: str):
    """Apply a press like a real TV grid: clamp at edges, shorter rows clamp the column."""
    if press == "up":
        r = max(0, r - 1)
    elif press == "down":
        r = min(len(GRID) - 1, r + 1)
    elif press == "left":
        c = max(0, c - 1)
    elif press == "right":
        c += 1
    return r, min(c, len(GRID[r]) - 1)


async def main(start, target: str) -> None:
    r, c = start
    async with websockets.connect(SERVER, max_size=None) as ws:
        await ws.recv()  # {"type": "status", "status": "ready"}
        state = {"frame": render(r, c)}

        async def frames():  # like the phone: 1 frame/s plus continuous (silent) audio
            while True:
                await ws.send(b"\x02" + state["frame"])
                await ws.send(b"\x01" + b"\0" * 32000)
                await asyncio.sleep(1)

        ft = asyncio.create_task(frames())
        await asyncio.sleep(1.5)
        await ws.send(json.dumps({"type": "text", "text": f"Please open {target} for me."}))
        for _ in range(8):
            said, step, cue = "", None, None
            try:
                while True:
                    m = await asyncio.wait_for(ws.recv(), 25)
                    if isinstance(m, bytes):
                        continue
                    d = json.loads(m)
                    if d["type"] == "transcript" and d["role"] == "assistant":
                        said += d["text"]
                    elif d["type"] == "step":
                        step = d["step"]
                    elif d["type"] == "cue":
                        cue = d
                    elif d["type"] == "error":
                        print("ERROR", d["message"][:150])
                        ft.cancel()
                        return
                    elif d["type"] == "turn_complete" and (said.strip() or step):
                        break
            except asyncio.TimeoutError:
                print(f"  (timeout: step={step and step.get('next_press')} said={said.strip()!r})")
                break
            press = step and step.get("next_press")
            fix = f"  [server fixed: {step.get('corrected')}]" if step and step.get("corrected") else ""
            lead = (cue.get("lead") + " ") if cue and cue.get("lead") else ""
            heard = f"app says: {lead}{cue['press']}" if cue else "no cue"
            mismatch = "" if not cue or cue["press"] == press else "  !! CUE MISMATCH"
            print(f"  at {GRID[r][c]:12} -> press {press!s:6} {heard:26} model said: {said.strip()!r}{fix}{mismatch}")
            if not press or press == "none":
                break
            if press == "ok":
                ok = GRID[r][c].lower() == target.lower()
                print("  RESULT:", "SUCCESS" if ok else f"WRONG, opened {GRID[r][c]}")
                ft.cancel()
                return
            r, c = move(r, c, press)
            state["frame"] = render(r, c)
            await ws.send(b"\x02" + state["frame"])
            await asyncio.sleep(0.3)
            await ws.send(json.dumps({"type": "screen_changed"}))
        print("  RESULT: did not finish")
        ft.cancel()


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    start = tuple(int(x) for x in sys.argv[1].split(","))
    goal = " ".join(sys.argv[2:])
    print(f"Start on {GRID[start[0]][start[1]]}, goal: {goal}")
    asyncio.run(main(start, goal))
