#!/bin/bash
# Starts Ezra on this Mac and prints a public https link for phones.
# Usage (from the Ezra+ folder):  ./start.sh
# Stop with Ctrl+C. The link changes every time you start.
set -e
cd "$(dirname "$0")"

# 1. Python environment
if [ ! -x .venv/bin/python ]; then
  echo "Setting up Python (first run only)..."
  python3 -m venv .venv
fi
.venv/bin/pip install -q -r backend/requirements.txt qrcode

# 2. Gemini key
if [ ! -f backend/.env ]; then cp backend/.env.example backend/.env; fi
if grep -q "your-key-here" backend/.env; then
  echo ""
  echo ">>> Put your Gemini API key in backend/.env (GEMINI_API_KEY=...), save, and run ./start.sh again."
  echo ">>> Get a free key at https://aistudio.google.com/apikey"
  open -e backend/.env 2>/dev/null || true
  exit 1
fi

# 3. cloudflared (gives the https link that phones need for the camera)
if ! command -v cloudflared >/dev/null && [ ! -x bin/cloudflared ]; then
  echo "Downloading cloudflared (first run only)..."
  mkdir -p bin
  ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && ARCH=amd64
  curl -fsSL -o bin/cf.tgz "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-${ARCH}.tgz"
  tar -xzf bin/cf.tgz -C bin && rm bin/cf.tgz && chmod +x bin/cloudflared
fi
CF=$(command -v cloudflared || echo bin/cloudflared)

# 4. Server + tunnel
mkdir -p logs
# Debug pages (/api/log, /api/probe ...) need this key; a new one each run.
export DEBUG_TOKEN=$(LC_ALL=C tr -dc 'a-z0-9' < /dev/urandom | head -c 10)
(cd backend && ../.venv/bin/uvicorn main:app --port 8000 > ../logs/uvicorn.out 2>&1) &
SERVER=$!
trap 'kill $SERVER $TUNNEL 2>/dev/null' EXIT
sleep 3
"$CF" tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:8000 > logs/tunnel.out 2>&1 &
TUNNEL=$!
for i in $(seq 1 30); do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' logs/tunnel.out | head -1)
  [ -n "$URL" ] && break
  sleep 1
done
echo ""
echo "=============================================="
echo " Ezra is running."
echo " On this Mac:     http://localhost:8000"
echo " Phone / friends: ${URL:-(tunnel failed - see logs/tunnel.out)}"
echo " Live TV help:    ${URL:-...}/tv/"
echo " Keep this window open. Ctrl+C to stop."
echo " Debug key:       $DEBUG_TOKEN"
echo "=============================================="
if [ -n "$URL" ]; then
  echo " Scan with the phone camera to open Ezra+:"
  .venv/bin/python -c "import qrcode,sys; q=qrcode.QRCode(border=1); q.add_data(sys.argv[1]); q.print_ascii(invert=True)" "$URL" 2>/dev/null || true
fi
wait $SERVER
