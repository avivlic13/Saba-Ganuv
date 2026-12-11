// ClearGuide M1 client: streams mic + camera to backend, plays guidance audio, draws target box.
"use strict";

const FRAME_INTERVAL_MS = 1000; // camera frames per second sent to the model (1 FPS for M1)
const FRAME_WIDTH = 768;
const JPEG_QUALITY = 0.7;
const OUTPUT_SAMPLE_RATE = 24000;
const KIND_AUDIO = 0x01;
const KIND_VIDEO = 0x02;

const $ = (id) => document.getElementById(id);
const video = $("video");
const overlay = $("overlay");
const statusEl = $("status");
const instructionEl = $("instruction");
const startBtn = $("start");
// The welcome screen (Ezra+ home) holds the start button; tapping it opens the camera at once.
const welcomeEl = $("welcome");
const stopBtn = $("stop");

let ws = null;
let mediaStream = null;
let micCtx = null;
let micNode = null;
let playCtx = null;
let playHead = 0;
let activeSources = [];
let frameTimer = null;
let currentStep = null;
let micChunks = 0;
const frameCanvas = document.createElement("canvas");
const micBar = $("micbar");

function setStatus(text) { statusEl.textContent = text; }

// Mic level meter: lets the user (and us) see that audio is being captured.
function showMicLevel(buffer) {
  const pcm = new Int16Array(buffer);
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
  const rms = Math.sqrt(sum / pcm.length) / 0x8000;
  micBar.style.width = `${Math.min(100, rms * 400)}%`;
  return rms;
}

// ---------- barge-in gate ----------
// While the assistant is talking, the mic hears its own voice from the speaker plus TV/room
// noise, which Gemini mistakes for an interruption. During playback we send silence unless the
// mic is clearly loud for a sustained moment (a real "wait!"). Tune BARGE_IN_RMS if needed:
// raise it if it still cuts itself off, lower it if you can't interrupt.
const BARGE_IN_RMS = 0.06;
const BARGE_IN_CHUNKS = 4; // 4 x 40 ms = 160 ms of loud speech
let loudChunks = 0;
let bargeInOpen = false;

function assistantSpeaking() {
  // Turn mode speaks with the phone's own voice (speechSynthesis), so count that too.
  const synth = window.speechSynthesis && speechSynthesis.speaking;
  return synth || (playCtx && playHead > playCtx.currentTime);
}

function gateMic(buffer, rms) {
  if (!assistantSpeaking()) {
    loudChunks = 0;
    bargeInOpen = false;
    return buffer;
  }
  if (bargeInOpen) return buffer;
  loudChunks = rms > BARGE_IN_RMS ? loudChunks + 1 : 0;
  if (loudChunks >= BARGE_IN_CHUNKS) {
    bargeInOpen = true;
    console.log("[mic] barge-in detected");
    return buffer;
  }
  return new ArrayBuffer(buffer.byteLength); // silence keeps the stream continuous
}

// ---------- outgoing ----------
function sendTagged(kind, buffer) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const body = new Uint8Array(buffer);
  const out = new Uint8Array(body.length + 1);
  out[0] = kind;
  out.set(body, 1);
  ws.send(out);
}

function captureFrame() {
  return new Promise((resolve) => {
    if (!video.videoWidth) return resolve();
    const scale = FRAME_WIDTH / video.videoWidth;
    frameCanvas.width = FRAME_WIDTH;
    frameCanvas.height = Math.round(video.videoHeight * scale);
    frameCanvas.getContext("2d").drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
    frameCanvas.toBlob(async (blob) => {
      if (blob) sendTagged(KIND_VIDEO, await blob.arrayBuffer());
      resolve();
    }, "image/jpeg", JPEG_QUALITY);
  });
}

// ---------- screen change detection (PRD §5.3 "step handshake") ----------
// After each instruction we keep a small grayscale snapshot of the view. When the picture
// changes (the TV highlight moved) and then holds still, we send a fresh frame and tell the
// AI to look again, so it gives the NEXT single press based on the new state.
const THUMB_W = 96, THUMB_H = 54;
const CHANGE_FRAC = 0.006;  // fraction of pixels that must differ from the baseline
const STABLE_FRAC = 0.003;  // max difference between consecutive snapshots to count as "still"
const STABLE_TICKS = 2;     // still for this many ticks (x 250 ms) before reporting
const NO_CHANGE_MS = 12000; // nudge if nothing changed this long after the AI stopped speaking
const thumbCanvas = document.createElement("canvas");
thumbCanvas.width = THUMB_W; thumbCanvas.height = THUMB_H;
const watch = { armed: false, baseline: null, prev: null, stable: 0, quietSince: 0, nudged: false, timer: null };

function snapshot() {
  if (!video.videoWidth) return null;
  const c = thumbCanvas.getContext("2d", { willReadFrequently: true });
  c.drawImage(video, 0, 0, THUMB_W, THUMB_H);
  const px = c.getImageData(0, 0, THUMB_W, THUMB_H).data;
  const g = new Float32Array(THUMB_W * THUMB_H);
  let mean = 0;
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    mean += g[i];
  }
  mean /= g.length;
  for (let i = 0; i < g.length; i++) g[i] -= mean; // ignore overall brightness shifts (auto-exposure)
  return g;
}

// Fraction of pixels that differ, minimised over small shifts to ignore hand shake.
function diffFrac(a, b) {
  const S = 2, T = 28;
  let best = 1;
  for (let sy = -S; sy <= S; sy++) {
    for (let sx = -S; sx <= S; sx++) {
      let changed = 0, n = 0;
      for (let y = S; y < THUMB_H - S; y++) {
        const row = y * THUMB_W, rowB = (y + sy) * THUMB_W;
        for (let x = S; x < THUMB_W - S; x++) {
          if (Math.abs(a[row + x] - b[rowB + x + sx]) > T) changed++;
          n++;
        }
      }
      best = Math.min(best, changed / n);
    }
  }
  return best;
}

function armWatch() {
  watch.armed = false;
  watch.nudged = false;
  watch.quietSince = 0;
  // Take the baseline shortly after the instruction, once the view has settled.
  setTimeout(() => {
    watch.baseline = snapshot();
    watch.prev = watch.baseline;
    watch.stable = 0;
    watch.armed = !!watch.baseline;
  }, 300);
}

function disarmWatch() { watch.armed = false; }

async function watchTick() {
  if (!watch.armed || !ws || ws.readyState !== WebSocket.OPEN) return;
  const cur = snapshot();
  if (!cur) return;
  const fromBase = diffFrac(cur, watch.baseline);
  const fromPrev = diffFrac(cur, watch.prev);
  watch.prev = cur;
  watch.stable = fromPrev < STABLE_FRAC ? watch.stable + 1 : 0;

  if (assistantSpeaking()) { watch.quietSince = 0; return; }
  if (!watch.quietSince) watch.quietSince = performance.now();

  if (fromBase > CHANGE_FRAC && watch.stable >= STABLE_TICKS) {
    console.log(`[watch] screen changed (${(fromBase * 100).toFixed(1)}% differs)`);
    watch.armed = false; // re-armed when the next step arrives
    await captureFrame(); // fresh image first, so the AI sees the new state
    ws.send(JSON.stringify({ type: "screen_changed" }));
    setStatus("Checking the screen…");
    // If the AI replies without a new step, re-arm anyway so the loop never stalls.
    setTimeout(() => { if (!watch.armed) armWatch(); }, 8000);
  } else if (!watch.nudged && performance.now() - watch.quietSince > NO_CHANGE_MS) {
    watch.nudged = true;
    console.log("[watch] no change, nudging");
    await captureFrame();
    ws.send(JSON.stringify({ type: "no_change" }));
  }
}

// ---------- incoming audio ----------
function playPcm(arrayBuffer) {
  const pcm = new Int16Array(arrayBuffer);
  const buf = playCtx.createBuffer(1, pcm.length, OUTPUT_SAMPLE_RATE);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
  const src = playCtx.createBufferSource();
  src.buffer = buf;
  src.connect(playCtx.destination);
  const now = playCtx.currentTime;
  if (playHead < now) playHead = now + 0.05; // small jitter buffer
  src.start(playHead);
  playHead += buf.duration;
  activeSources.push(src);
  src.onended = () => { activeSources = activeSources.filter((s) => s !== src); };
}

// ---------- recorded voice cues ----------
// Press instructions are spoken by the app from fixed clips (frontend/audio/*.wav, recorded by
// backend/make_cue_audio.py), so what the user hears always matches the checked press.
const CUE_FALLBACK_TEXT = {
  up: "Press up.", down: "Press down.", left: "Press left.", right: "Press right.",
  ok: "Press OK. That's the round button in the middle.",
  back: "Press back. That's the curved arrow.", home: "Press home. That's the little house.",
  pre_good: "Good.", pre_again: "Nothing changed yet. Let's try again.", pre_sorry: "No problem.",
};
const cueCache = {};

async function loadCue(name) {
  if (!(name in cueCache)) {
    cueCache[name] = fetch(`audio/${name}.wav`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((buf) => playCtx.decodeAudioData(buf))
      .catch(() => null); // missing clip -> device voice fallback
  }
  return cueCache[name];
}

function scheduleBuffer(buf) {
  const src = playCtx.createBufferSource();
  src.buffer = buf;
  src.connect(playCtx.destination);
  const now = playCtx.currentTime;
  if (playHead < now) playHead = now + 0.05;
  src.start(playHead);
  playHead += buf.duration + 0.15;
  activeSources.push(src);
  src.onended = () => { activeSources = activeSources.filter((s) => s !== src); };
}

function speakFallback(text) {
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.9;
  u.lang = "en-US";
  speechSynthesis.speak(u);
}

async function playCue(press, lead) {
  stopPlayback(); // cut off any model speech so it can't contradict the cue
  for (const name of [lead, press].filter(Boolean)) {
    const buf = await loadCue(name);
    if (buf) scheduleBuffer(buf);
    // Lead-ins ("Good.") are optional: skip if not recorded rather than mixing voices.
    else if (name === press) speakFallback(CUE_FALLBACK_TEXT[name] || "");
  }
}

function preloadCues() {
  for (const name of Object.keys(CUE_FALLBACK_TEXT)) loadCue(name);
}

function stopPlayback() {
  for (const s of activeSources) { try { s.stop(); } catch (_) {} }
  activeSources = [];
  playHead = 0;
}

// ---------- overlay ----------
function resizeOverlay() {
  const dpr = window.devicePixelRatio || 1;
  overlay.width = overlay.clientWidth * dpr;
  overlay.height = overlay.clientHeight * dpr;
  drawStep();
}

// Map a normalized [ymin,xmin,ymax,xmax] (0-1000, relative to the full video frame)
// to overlay pixels, accounting for object-fit: cover cropping.
function bboxToOverlay(b) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const cw = overlay.width, ch = overlay.height;
  const scale = Math.max(cw / vw, ch / vh);
  const dw = vw * scale, dh = vh * scale;
  const ox = (cw - dw) / 2, oy = (ch - dh) / 2;
  const [ymin, xmin, ymax, xmax] = b.map((v) => v / 1000);
  return { x: ox + xmin * dw, y: oy + ymin * dh, w: (xmax - xmin) * dw, h: (ymax - ymin) * dh };
}

// Turn mode sends the frame the model analyzed (step.snapshot). The camera has moved on by
// the time the answer comes, so boxes go on that snapshot, in a small corner picture.
const snapEl = $("snap"), snapImg = snapEl.querySelector("img"), snapCanvas = snapEl.querySelector("canvas");
function drawBoxes(ctx, step, toPx) {
  const d = window.devicePixelRatio || 1;
  const f = step.focus_bbox_norm;
  if (Array.isArray(f) && f.length === 4 && step.target_type !== "none") {
    const fr = toPx(f);
    ctx.save(); ctx.setLineDash([8 * d, 6 * d]); ctx.lineWidth = 3 * d; ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(fr.x, fr.y, fr.w, fr.h); ctx.restore();
  }
  const b = step.target_bbox_norm;
  if (!Array.isArray(b) || b.length !== 4 || step.target_type === "none") return;
  const r = toPx(b);
  ctx.lineWidth = 6 * d; ctx.strokeStyle = "#000"; ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.lineWidth = 4 * d; ctx.strokeStyle = "#ffd60a"; ctx.strokeRect(r.x, r.y, r.w, r.h);
}
function drawSnapshot() {
  const step = currentStep;
  const d = window.devicePixelRatio || 1;
  snapCanvas.width = snapCanvas.clientWidth * d;
  snapCanvas.height = snapCanvas.clientHeight * d;
  const ctx = snapCanvas.getContext("2d");
  ctx.clearRect(0, 0, snapCanvas.width, snapCanvas.height);
  if (!step) return;
  const W = snapCanvas.width, H = snapCanvas.height;
  drawBoxes(ctx, step, (bb) => {
    const [ymin, xmin, ymax, xmax] = bb.map((v) => v / 1000);
    return { x: xmin * W, y: ymin * H, w: (xmax - xmin) * W, h: (ymax - ymin) * H };
  });
}
snapImg.addEventListener("load", drawSnapshot);

function drawStep() {
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const step = currentStep;
  if (step && step.snapshot) return drawSnapshot();
  if (!step || !video.videoWidth) return;
  // Dashed white box: what the AI thinks is currently highlighted on the TV.
  const f = step.focus_bbox_norm;
  if (Array.isArray(f) && f.length === 4 && step.target_type !== "none") {
    const fr = bboxToOverlay(f);
    const d = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setLineDash([10 * d, 8 * d]);
    ctx.lineWidth = 4 * d;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
    ctx.restore();
  }
  const b = step.target_bbox_norm;
  if (!Array.isArray(b) || b.length !== 4 || step.target_type === "none") return;
  const r = bboxToOverlay(b);
  const dpr = window.devicePixelRatio || 1;
  ctx.lineWidth = 8 * dpr;
  ctx.strokeStyle = "#000";
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.lineWidth = 5 * dpr;
  ctx.strokeStyle = "#ffd60a";
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  if (step.target_label) {
    const fs = 22 * dpr;
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    const tw = ctx.measureText(step.target_label).width;
    const ly = Math.max(fs + 8 * dpr, r.y - 8 * dpr);
    ctx.fillStyle = "#ffd60a";
    ctx.fillRect(r.x, ly - fs - 4 * dpr, tw + 16 * dpr, fs + 12 * dpr);
    ctx.fillStyle = "#000";
    ctx.fillText(step.target_label, r.x + 8 * dpr, ly);
  }
}

// Big button symbols for the exact presses in this step, e.g. ← ↓ ↓ OK
const PRESS_LABELS = { up: "↑", down: "↓", left: "←", right: "→", ok: "OK", back: "↩", home: "⌂" };
function renderPresses(presses) {
  const el = $("presses");
  el.textContent = "";
  for (const p of Array.isArray(presses) ? presses : []) {
    const key = document.createElement("span");
    key.className = "key" + (p === "ok" ? " ok" : "");
    key.textContent = PRESS_LABELS[p] || p;
    key.setAttribute("aria-label", p);
    el.appendChild(key);
  }
}

function onStep(step) {
  currentStep = step;
  if (step.snapshot) {
    snapEl.hidden = step.target_type === "none";
    snapImg.src = "data:image/jpeg;base64," + step.snapshot;
    delete step.snapshot;
    step.snapshot = true;  // keep the flag, drop the bytes
  } else {
    snapEl.hidden = true;
  }
  console.log("[step]", step);
  const press = step.next_press;
  const done = step.target_type === "none" || press === "none";
  instructionEl.textContent = step.subtask || "";
  renderPresses(done || !press ? [] : [press]);
  const n = step.subtask_number, t = step.total_subtasks;
  if (step.target_type === "none") setStatus("All done ✓");
  else if (n) setStatus(t ? `Part ${n} of ${t}` : `Part ${n}`);
  if (done) disarmWatch(); else armWatch();
  drawStep();
}

// ---------- session ----------
async function start() {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showStartError(
      `This page must be opened with an https:// link for the camera and microphone to work. ` +
      `You opened: ${location.origin}`
    );
    return;
  }
  startErrEl.textContent = "";
  welcomeEl.hidden = true;
  setStatus("Starting camera and microphone…");
  // Create audio contexts synchronously inside the tap, before any await, or browsers
  // (Safari especially) may leave them suspended and the mic never gets processed.
  const AC = window.AudioContext || window.webkitAudioContext;
  debugEl.textContent = "";
  // Use the device's native rate; 24 kHz buffers are resampled automatically on playback.
  // (Forcing sampleRate breaks on some iOS versions.)
  playCtx = new AC();
  micCtx = new AC();
  playCtx.resume();
  micCtx.resume();
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (err) {
    micCtx.close(); playCtx.close(); micCtx = playCtx = null;
    const hint = err.name === "NotAllowedError"
      ? "Camera or microphone permission is blocked for this site. Allow it in your browser's site settings " +
        "(iPhone: Settings > Safari > Camera / Microphone; Android Chrome: tap the lock icon by the address)."
      : err.name === "NotFoundError" ? "No camera or microphone was found."
      : err.name === "NotReadableError" ? "Another app is using the camera or microphone. Close it and try again."
      : "";
    showStartError(`Camera/mic failed: ${err.name}: ${err.message}. ${hint}`);
    return;
  }
  video.srcObject = mediaStream;
  await video.play().catch(() => {});

  const audioTrack = mediaStream.getAudioTracks()[0];
  console.log("[mic] track:", audioTrack && audioTrack.label, audioTrack && audioTrack.readyState);
  await micCtx.resume();
  console.log("[mic] context state:", micCtx.state, "rate:", micCtx.sampleRate);
  await micCtx.audioWorklet.addModule("audio-worklet.js");
  const micSource = micCtx.createMediaStreamSource(mediaStream);
  micNode = new AudioWorkletNode(micCtx, "mic-processor");
  micNode.port.onmessage = (e) => {
    const rms = showMicLevel(e.data);
    micChunks++;
    sendTagged(KIND_AUDIO, gateMic(e.data, rms));
  };
  setTimeout(() => {
    console.log(`[mic] chunks after 3s: ${micChunks}`);
    if (micChunks === 0) setStatus("My microphone isn't working. Tap Stop, then Start Help again.");
  }, 3000);
  micSource.connect(micNode);
  // Worklet must be pulled by the graph; route through a muted gain.
  const mute = micCtx.createGain();
  mute.gain.value = 0;
  micNode.connect(mute).connect(micCtx.destination);

  setStatus("Connecting…");
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.binaryType = "arraybuffer";
  ws.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) { playPcm(e.data); return; }
    const msg = JSON.parse(e.data);
    switch (msg.type) {
      case "status":
        if (msg.status === "ready") {
          setStatus("I'm listening. Tell me what you'd like to do.");
          preloadCues();
          frameTimer = setInterval(captureFrame, FRAME_INTERVAL_MS);
          watch.timer = setInterval(watchTick, 250);
          captureFrame();
        }
        break;
      case "step": onStep(msg.step); break;
      case "cue": playCue(msg.press, msg.lead); break;
      case "thinking": setStatus("רגע, אני חושב…"); break;
      case "say": speakFallback(msg.text || ""); if (msg.text) instructionEl.textContent = msg.text; break;
      case "interrupt": stopPlayback(); break;
      case "transcript": console.log(`[${msg.role}]`, msg.text); break;
      case "error": showDebug(`Server error: ${msg.message}`); setStatus("Something went wrong. Please tap Stop and try again."); break;
    }
  };
  ws.onerror = () => showDebug(`WebSocket error connecting to ${proto}://${location.host}/ws`);
  ws.onclose = (e) => {
    // Append rather than replace, so a preceding "Server error: ..." stays visible.
    const note = `Connection closed (code ${e.code}${e.reason ? ": " + e.reason : ""})`;
    showDebug(debugEl.textContent ? `${debugEl.textContent} | ${note}` : note);
    if (mediaStream) setStatus("Disconnected. Tap Stop, then start again.");
  };
  stopBtn.hidden = false;
}

function stop() {
  clearInterval(frameTimer);
  clearInterval(watch.timer);
  disarmWatch();
  frameTimer = null;
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  stopPlayback();
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  mediaStream = null;
  if (micCtx) micCtx.close();
  if (playCtx) playCtx.close();
  micCtx = playCtx = micNode = null;
  micChunks = 0;
  micBar.style.width = "0%";
  currentStep = null;
  drawStep();
  instructionEl.textContent = "";
  renderPresses([]);
  setStatus("");
  stopBtn.hidden = true;
  welcomeEl.hidden = false;
  snapEl.hidden = true;
}

// On-screen debug line: phones have no console, so show errors where the user can see them.
function showDebug(text) {
  console.warn(text);
  debugEl.textContent = text;
}
const debugEl = $("debug");
const startErrEl = $("starterr");
// Errors before the session starts are shown on the yellow start screen itself.
function showStartError(text) {
  console.warn(text);
  startErrEl.textContent = text;
  stopBtn.hidden = true;
  welcomeEl.hidden = false;
  snapEl.hidden = true;
}
window.addEventListener("error", (e) => showDebug(`JS error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) => showDebug(`Error: ${e.reason && (e.reason.message || e.reason)}`));

startBtn.addEventListener("click", () => {
  start().catch((err) => {
    showStartError(`Start failed: ${err && (err.name + ": " + err.message)}`);
  });
});
stopBtn.addEventListener("click", stop);
window.addEventListener("resize", resizeOverlay);
video.addEventListener("loadedmetadata", resizeOverlay);
resizeOverlay();

// Debug helper: window.sendText("what do you see?")
window.sendText = (text) => ws && ws.send(JSON.stringify({ type: "text", text }));
