#!/bin/bash
# Double-click this file on a Mac to download the latest Ezra (branch Aviv) and start it.
# It keeps your Gemini key, Python packages and cloudflared in ~/Ezra between runs.
set -e
APP="$HOME/Ezra"
mkdir -p "$APP/bin"
cd "$APP"

echo "Downloading the latest Ezra from GitHub..."
curl -fsSL -o ezra.zip "https://codeload.github.com/avivlic13/Saba-Ganuv/zip/refs/heads/Aviv"
rm -rf src && mkdir src && unzip -q ezra.zip -d src && rm ezra.zip
SRC="$(ls -d "$APP"/src/*/ezra-app | head -1)"

# Keep the key, the Python environment and cloudflared outside the downloaded copy.
[ -f "$APP/.env" ] || cp "$SRC/backend/.env.example" "$APP/.env"
ln -sf "$APP/.env" "$SRC/backend/.env"
[ -x "$APP/.venv/bin/python" ] || python3 -m venv "$APP/.venv"
ln -sfn "$APP/.venv" "$SRC/.venv"
ln -sfn "$APP/bin" "$SRC/bin"

chmod +x "$SRC/start.sh"
exec "$SRC/start.sh"
