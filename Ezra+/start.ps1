# Starts Ezra on this Windows PC and prints a public https link for phones.
# Same steps as start.sh (Mac). Easiest: double-click Start-Ezra-Windows.bat
# Stop with Ctrl+C or by closing the window. The link changes every time you start.
# Needs Python 3.10+. If it is missing, the script offers to install it (winget) or says where to get it.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$root = (Get-Location).Path

# 1. Python environment
# Windows ships a fake "python" (WindowsApps) that only opens the Microsoft Store, so check
# that a real Python 3.10+ answers before using it.
function Find-Python {
    foreach ($cand in @(@("py", "-3"), @("python"), @("python3"))) {
        $exe = $cand[0]; $pre = @($cand | Select-Object -Skip 1)
        if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) { continue }
        try {
            $v = & $exe @pre -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
            if ($LASTEXITCODE -eq 0 -and $v -and [version]$v -ge [version]"3.10") { return ,$cand }
        } catch { }
    }
    return $null
}
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    $found = Find-Python
    if (-not $found) {
        Write-Host ""
        Write-Host ">>> Python 3.10 or newer is not installed on this PC."
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            $ans = Read-Host "Install Python 3.12 now with winget? (Y/N)"
            if ($ans -match "^[Yy]") {
                winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
                Write-Host ""
                Write-Host ">>> Python installed. Close this window and double-click Start-Ezra-Windows.bat again."
                exit 1
            }
        }
        Write-Host ">>> Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH'),"
        Write-Host ">>> then close this window and double-click Start-Ezra-Windows.bat again."
        exit 1
    }
    Write-Host "Setting up Python (first run only)..."
    $exe = $found[0]; $pre = @($found | Select-Object -Skip 1)
    & $exe @pre -m venv .venv
    if (-not (Test-Path ".venv\Scripts\python.exe")) { Write-Host ">>> Could not create .venv"; exit 1 }
}
$python = Join-Path $root ".venv\Scripts\python.exe"
& $python -m pip install -q -r backend\requirements.txt qrcode

# 2. Gemini key(s)
if (-not (Test-Path "backend\.env")) { Copy-Item "backend\.env.example" "backend\.env" }
if (Select-String -Path "backend\.env" -Pattern "your-key-here" -Quiet) {
    Write-Host ""
    Write-Host ">>> Put your Gemini API key in backend\.env (GEMINI_API_KEY=...), save, and run this again."
    Write-Host ">>> Get a free key at https://aistudio.google.com/apikey"
    Start-Process notepad "backend\.env"
    exit 1
}

# 3. cloudflared (gives the https link that phones need for the camera)
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($cf) { $cf = $cf.Source } else {
    $cf = Join-Path $root "bin\cloudflared.exe"
    if (-not (Test-Path $cf)) {
        Write-Host "Downloading cloudflared (first run only)..."
        New-Item -ItemType Directory -Force "bin" | Out-Null
        Invoke-WebRequest -UseBasicParsing -OutFile $cf `
            -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
    }
}

# 4. Server + tunnel
New-Item -ItemType Directory -Force "logs" | Out-Null
$logs = Join-Path $root "logs"
# Debug pages (/api/log, /api/probe ...) need this key; a new one each run.
$env:DEBUG_TOKEN = -join ((48..57) + (97..122) | Get-Random -Count 10 | ForEach-Object { [char]$_ })
$server = Start-Process -FilePath $python -ArgumentList "-m", "uvicorn", "main:app", "--port", "8000" `
    -WorkingDirectory (Join-Path $root "backend") -NoNewWindow -PassThru `
    -RedirectStandardOutput "$logs\uvicorn.out" -RedirectStandardError "$logs\uvicorn.err"
Start-Sleep -Seconds 3
# Public https link for the phone. First choice: a Cloudflare quick tunnel. Quick tunnels
# have no account and are rate limited: after many restarts in a day Cloudflare answers
# "429 Tunnelstore request failed" for a while. Then: wait and retry, and finally fall back
# to localhost.run (Windows' built-in ssh, also free and without an account).
function Wait-Link($pattern, $files, $proc, $seconds) {
    for ($i = 0; $i -lt $seconds; $i++) {
        Start-Sleep -Seconds 1
        foreach ($f in $files) {
            if (Test-Path $f) {
                $m = Select-String -Path $f -Pattern $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($m) { return $m.Matches[0].Value }
            }
        }
        if ($proc.HasExited) { return $null }
    }
    return $null
}
function Test-Link($link) {
    # Our /health answers {"ok":true}; any other page (an ad, a service's home page) does not.
    try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Uri "$link/health").Content -match '"ok"\s*:\s*true' }
    catch { return $false }
}

$url = $null; $ready = $false; $tunnel = $null
$cfFiles = @("$logs\tunnel.err", "$logs\tunnel.out")
foreach ($attempt in 1..3) {
    Write-Host "Starting the Cloudflare tunnel (attempt $attempt of 3)..."
    Remove-Item $cfFiles -ErrorAction SilentlyContinue
    # 127.0.0.1, not "localhost": on Windows "localhost" can mean the IPv6 address, where the
    # server does not listen. http2: QUIC (UDP) timed out on this network.
    $tunnel = Start-Process -FilePath $cf -ArgumentList "tunnel", "--no-autoupdate", "--protocol", "http2", "--url", "http://127.0.0.1:8000" `
        -NoNewWindow -PassThru -RedirectStandardOutput "$logs\tunnel.out" -RedirectStandardError "$logs\tunnel.err"
    $url = Wait-Link "https://[a-z0-9-]+\.trycloudflare\.com" $cfFiles $tunnel 40
    if ($url) {
        # The link appears ~30 s BEFORE it works; a phone that opens it too early may remember
        # the failure for minutes. So wait until it really answers.
        for ($i = 0; $i -lt 45 -and -not $ready; $i++) {
            if (Select-String -Path $cfFiles -Pattern "Registered tunnel connection" -Quiet -ErrorAction SilentlyContinue) { $ready = Test-Link $url }
            if (-not $ready) { Start-Sleep -Seconds 2 }
        }
        if ($ready) { break }
    }
    Stop-Process -Id $tunnel.Id -ErrorAction SilentlyContinue
    $url = $null
    if (Select-String -Path $cfFiles -Pattern "429" -Quiet -ErrorAction SilentlyContinue) {
        # Rate limited for this internet connection: retrying now only spends more time.
        Write-Host "  Cloudflare says: too many tunnels from this connection today (429). Skipping to the next option."
        break
    }
    if ($attempt -lt 3) { Write-Host "  Waiting $(20 * $attempt) s before trying again..."; Start-Sleep -Seconds (20 * $attempt) }
}

# Fallbacks over ssh (built into Windows 10/11). Pinggy first: it listens on port 443, which
# networks rarely block (the university/office network here blocked Cloudflare's port 7844
# and ssh's port 22). Free pinggy tunnels close after about an hour: just start again.
if (-not $ready -and (Get-Command ssh -ErrorAction SilentlyContinue)) {
    # A throwaway ssh key, so the services do not ask for a password (they accept any key).
    $key = Join-Path $root "bin\tunnel_key"
    if (-not (Test-Path $key)) {
        New-Item -ItemType Directory -Force (Join-Path $root "bin") | Out-Null
        Start-Process -FilePath "ssh-keygen" -ArgumentList "-q", "-t", "ed25519", "-f", "`"$key`"", "-N", '""' -NoNewWindow -Wait
    }
    $common = @("-T", "-i", "`"$key`"", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new",
                "-o", "ServerAliveInterval=30", "-o", "ConnectTimeout=15")
    $fallbacks = @(
        # Pinggy listens on port 443, which networks rarely block. Free links last 60 minutes.
        @{ name = "Pinggy"; log = "pinggy"; pattern = "https://[a-z0-9-]+\.run\.pinggy-free\.link|https://[a-z0-9-]+\.free\.pinggy\.net";
           args = $common + @("-p", "443", "-R0:127.0.0.1:8000", "free.pinggy.io") },
        # localhost.run: port 22; its free tier is often slowed down, so it is the last resort.
        @{ name = "localhost.run"; log = "lhr"; pattern = "https://[a-z0-9-]+(\.app)?\.lhr\.life";
           args = $common + @("-R", "80:127.0.0.1:8000", "nokey@localhost.run") }
    )
    foreach ($fb in $fallbacks) {
        if ($ready) { break }
        Write-Host "Trying $($fb.name)..."
        $out = "$logs\$($fb.log).out"
        Remove-Item $out, "$logs\$($fb.log).err" -ErrorAction SilentlyContinue
        $tunnel = Start-Process -FilePath "ssh" -ArgumentList $fb.args -NoNewWindow -PassThru `
            -RedirectStandardOutput $out -RedirectStandardError "$logs\$($fb.log).err"
        # The link is printed on standard output only (the .err file holds other addresses).
        $url = Wait-Link $fb.pattern @($out) $tunnel 30
        if ($url) {
            for ($i = 0; $i -lt 15 -and -not $ready; $i++) { $ready = Test-Link $url; if (-not $ready) { Start-Sleep -Seconds 2 } }
        }
        if (-not $ready) { Stop-Process -Id $tunnel.Id -ErrorAction SilentlyContinue; $url = $null }
    }
}
if (-not $ready) {
    Write-Host ""
    Write-Host ">>> No tunnel could start on this network. Connect this PC to your phone's hotspot"
    Write-Host ">>> (mobile data does not block these services) and run this again."
}
if (-not $url) { $url = "(tunnel failed - see the logs folder)" }
Write-Host ""
Write-Host "=============================================="
Write-Host " Ezra is running."
Write-Host " On this PC:      http://localhost:8000"
Write-Host " Phone / friends: $url"
Write-Host " Live TV help:    $url/tv/"
Write-Host " Keep this window open. Ctrl+C to stop."
Write-Host " Debug key:       $env:DEBUG_TOKEN"
Write-Host "=============================================="
if ($url -like "https://*" -and -not $ready) {
    Write-Host " WARNING: the link does not answer yet from this PC. Wait a minute before opening it."
    Write-Host " If the phone says the site can't be reached: wait 30 s, then turn the phone's Wi-Fi off and on."
}
if ($url -like "https://*") {
    Write-Host " Scan with the phone camera to open Ezra+:"
    & $python -c "import qrcode,sys; q=qrcode.QRCode(border=1); q.add_data(sys.argv[1]); q.print_ascii(invert=True)" "$url/tv/"
}
try { Wait-Process -Id $server.Id }
finally {
    if ($tunnel) { Stop-Process -Id $tunnel.Id -ErrorAction SilentlyContinue }
    Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
}
