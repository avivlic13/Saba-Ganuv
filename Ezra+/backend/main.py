import logging
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

load_dotenv(Path(__file__).parent / ".env")

from ai import router as ai_router  # noqa: E402
from gemini_session import GuideSession  # noqa: E402  (needs env loaded first)

LOG_DIR = Path(__file__).resolve().parent.parent / "logs"
LOG_DIR.mkdir(exist_ok=True)
# Hebrew in the logs: Windows consoles and files default to a code page without Hebrew, and
# every Hebrew log line failed ("--- Logging error --- UnicodeEncodeError"). Force UTF-8.
import sys  # noqa: E402
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    handlers=[logging.StreamHandler(), logging.FileHandler(LOG_DIR / "server.log", encoding="utf-8")],
)
log = logging.getLogger("clearguide")

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

app = FastAPI(title="Ezra")
app.include_router(ai_router)  # POST /api/ai: Ezra topics (frontend/index.html)


@app.get("/health")
async def health():
    return {"ok": True}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    try:
        # /ws?lang=he&appliance=general&autoclose=1  (defaults: Hebrew; the AI finds the appliance itself)
        lang = ws.query_params.get("lang", "")
        appliance = ws.query_params.get("appliance", "general")
        autoclose = ws.query_params.get("autoclose", "0") == "1"  # phone setting
        await GuideSession(ws, lang=lang or "he", appliance=appliance, autoclose=autoclose).run()
    except WebSocketDisconnect:
        log.info("Browser disconnected")
    except Exception as exc:  # surface errors to the client for debugging
        log.exception("Session error")
        try:
            await ws.send_json({"type": "error", "message": str(exc)})
            await ws.close()
        except Exception:
            pass


# Mounted last so /ws, /api and /health take precedence.
# /      -> Ezra (frontend/index.html)
# /tv/   -> live TV guidance (frontend/tv/, uses /ws)
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
