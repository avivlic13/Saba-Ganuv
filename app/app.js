import * as L from "./logic.js";
import * as AI from "./ai.js";
import { SETS, setFor } from "./knowledge/index.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k) || ""; } catch (_) { return ""; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SAY = {
  hello: "שלום, אני עזרא. כוונו את הטלפון אל השלט או אל הטלוויזיה, לחצו על הכפתור הגדול, ואמרו מה תרצו.",
  notHeard: "לא שמעתי. לחצו שוב על הכפתור הגדול, ודברו אחרי הצפצוף.",
  notUnderstood: "לא הבנתי. אפשר לומר שוב, במשפט קצר?",
  ready: "אין לחץ. כשתהיו מוכנים, אמרו: מוכן.",
  aimRemote: "כוונו את הטלפון אל השלט של המזגן, מקרוב, כך שרואים את המסך שלו ואת כל הכפתורים.",
  aimTvRemote: "כוונו את הטלפון אל השלט של הטלוויזיה, כך שרואים את כל הכפתורים.",
  aimTv: "כוונו את הטלפון אל מסך הטלוויזיה.",
  notSeen: "עדיין לא ראיתי את השלט.",
  notSeenTv: "עדיין לא ראיתי את הטלוויזיה.",
  aimAgain: "יופי. עכשיו כוונו שוב את הטלפון אל השלט.",
  aimTvAgain: "יופי. עכשיו כוונו שוב את הטלפון אל הטלוויזיה.",
  blurry: "ראיתי את השלט, אבל המסך שלו לא היה ברור. קרבו אליו את הטלפון, והחזיקו אותו יציב.",
  giveUp: "עדיין קשה לי לקרוא את השלט. נסו להדליק אור בחדר, או להזיז את השלט כך שלא יהיה עליו ברק.",
  noButton: "לא ראיתי את הכפתור הנכון. התרחקו קצת, כך שרואים את כל השלט.",
  noTvButton: "בשלט הזה לא מצאתי כפתור כזה. אם יש עוד שלט בבית, כוונו אליו. אם לא, כוונו אל מסך הטלוויזיה, ונעשה את זה יחד.",
  several: "ראיתי כמה שלטים. כוונו את הטלפון רק אל שלט אחד.",
  cover: "לא ראיתי את הכפתור הנכון. ייתכן שהוא מתחת למכסה. פתחו בעדינות את המכסה של השלט, וכוונו אליו שוב.",
  same: "התצוגה לא השתנתה. ננסה שוב.",
  sameTv: "נראה שהמסך לא זז. ננסה שוב.",
  scam: "עצרו רגע. המסך מבקש פרטים אישיים או כסף. אל תכתבו כלום, ודברו קודם עם מישהו שאתם סומכים עליו.",
  bye: "בשמחה! להתראות.",
  fixed: "מצוין! שמח שזה הסתדר.",
  otherProblem: "ספרו לי במשפט קצר מה קורה במכשיר, ומה הייתם רוצים שיקרה.",
  isOn: "לפי השלט, המזגן כבר דולק. האם המזגן עובד?",
  done: "הגענו! סיימנו.",
  offline: "אין חיבור לאינטרנט, או שהרשת הזאת חוסמת אותנו. נסו לעבור לאינטרנט של הטלפון.",
  busy: "השירות עמוס כרגע, וזו לא טעות שלכם. חכו דקה, ולחצו שוב על הכפתור.",
  slowly: "זה לוקח קצת יותר זמן מהרגיל. אני ממשיך לנסות.",
  sayAgain: "לא הצלחתי לשמוע היטב. אפשר לומר שוב?",
  quota: "הגענו למכסה החינמית של היום, וזו לא טעות שלכם. אפשר להמשיך מחר בבוקר.",
  badkey: "המפתח בהגדרות לא עובד. בקשו מבן משפחה לבדוק אותו.",
  nokey: "חסר מפתח בהגדרות. בקשו מבן משפחה להוסיף אותו.",
  camera: "אין גישה למצלמה או למיקרופון. לחצו שוב על התחילו, ואשרו את שניהם.",
};
SAY.slow = SAY.busy;

// ---------- voice ----------
let heVoice = null;
function findVoice() {
  if (!window.speechSynthesis) return null;
  const v = speechSynthesis.getVoices().filter((x) => /^(he|iw)/i.test(x.lang));
  heVoice = v.find((x) => x.localService) || v[0] || null;
  return heVoice;
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = findVoice;
let lastSaid = "", speakTurn = 0, quietFrom = 0;     // quietFrom: when Ezra stops talking, as far as we know
function hush() { speakTurn++; quietFrom = 0; if (window.speechSynthesis) speechSynthesis.cancel(); }
function speak(text) {
  hush();
  if (!window.speechSynthesis || !text) return;
  const turn = speakTurn;
  findVoice();
  // Sentence by sentence: Chrome cuts off long ones, and the pauses help the listener.
  const pieces = text.match(/[^.!?]+[.!?]*/g) || [text];
  // The end event does not always come, so there is also a limit by length.
  quietFrom = Date.now() + 2000 + text.length * 120;
  const next = (i) => {
    if (turn !== speakTurn) return;
    if (i >= pieces.length) { quietFrom = Date.now() + 300; return; }
    const u = new SpeechSynthesisUtterance(pieces[i].trim());
    u.lang = "he-IL"; u.rate = 0.88; if (heVoice) u.voice = heVoice;
    u.onend = () => setTimeout(() => next(i + 1), 180);
    speechSynthesis.speak(u);
  };
  next(0);
}
function say(text) { lastSaid = text; $("say").textContent = text; $("again").hidden = !text; speak(text); }
function status(text) { $("status").textContent = text; $("status").classList.toggle("on", !!text); }

// ---------- camera ----------
const SOUND = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
let stream = null, audioCtx = null, micNode = null;
const video = $("video");
async function openCamera() {
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    audio: SOUND });
  video.srcObject = stream;
  await video.play();
  stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
}
function grab(maxSide = 1600) {
  const s = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(video.videoWidth * s); c.height = Math.round(video.videoHeight * s);
  c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
  return c;
}
const jpeg = (c, q = 0.85) => c.toDataURL("image/jpeg", q).split(",")[1];

// Sharpness and movement, from a small grey copy of the picture.
const small = document.createElement("canvas"); small.width = 192; small.height = 144;
const sctx = small.getContext("2d", { willReadFrequently: true });
let prevGrey = null;
function measure() {
  sctx.drawImage(video, 0, 0, 192, 144);
  const d = sctx.getImageData(0, 0, 192, 144).data, g = new Uint8Array(192 * 144);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  let edge = 0, move = 0;
  for (let y = 1; y < 143; y++) for (let x = 1; x < 191; x++) {
    const i = y * 192 + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - 192] - g[i + 192];
    edge += l * l;
  }
  if (prevGrey) for (let i = 0; i < g.length; i += 4) move += Math.abs(g[i] - prevGrey[i]);
  prevGrey = g;
  return { sharp: edge / g.length, move: move / (g.length / 4) };
}
// Watches the camera and keeps the sharpest full picture.
// Ends when the phone is held still, when `until` settles, or after maxMs.
async function bestPhoto({ maxMs, minMs = 0, until = null, alive }) {
  prevGrey = null;
  let best = null, score = -1, still = 0, ended = false; const t0 = Date.now();
  if (until) until.then(() => { ended = true; }, () => { ended = true; });
  while (alive()) {
    if (video.videoWidth) {
      const m = measure();
      const sc = m.sharp / (1 + m.move / 4);
      if (sc > score * 1.05) { score = sc; best = grab(); }
      still = m.move < 4 && sc > score * 0.8 ? still + 1 : 0;
    }
    const t = Date.now() - t0;
    if (best && (ended || t > maxMs || (!until && t > minMs && still >= 4))) break;
    await wait(170);
  }
  return best;
}

// ---------- microphone: 16 kHz WAV, stops by itself after a pause ----------
let stopRecording = null, micOpening = false;
async function record() {
  micOpening = true;
  try { await openMic(); beep(); await wait(220); } finally { micOpening = false; }
  return listen();
}
async function openMic() {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  await audioCtx.resume();
  if (micNode) return;
  await audioCtx.audioWorklet.addModule("mic-worklet.js");
  if (micNode || !stream) return;
  if (!stream.getAudioTracks().some((t) => t.readyState === "live")) {       // it was lent to the phone's own dictation
    stream.getAudioTracks().forEach((t) => stream.removeTrack(t));
    stream.addTrack((await navigator.mediaDevices.getUserMedia({ audio: SOUND })).getAudioTracks()[0]);
  }
  micNode = new AudioWorkletNode(audioCtx, "mic");
  audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(micNode);
}
// patient = wait for speech without any time limit, for a short answer such as "ready".
function listen(patient = false) {
  return new Promise((resolve) => {
    let chunks = [], heard = 0, quiet = 0, noise = 0.004, t0 = Date.now(); const rate = audioCtx.sampleRate;
    const end = () => {
      micNode.port.onmessage = null; if (!patient) stopRecording = null;
      resolve(heard > 0.25 ? toWav(chunks, rate) : null);
    };
    if (!patient) stopRecording = end;
    micNode.port.onmessage = ({ data }) => {
      if (patient && Date.now() < quietFrom) { chunks = []; heard = 0; return; }        // Ezra itself is talking
      chunks.push(data);
      let e = 0; for (const v of data) e += v * v;
      const rms = Math.sqrt(e / data.length), sec = data.length / rate;
      if (rms > Math.max(0.008, noise * 2.5)) { heard += sec; quiet = 0; } else { quiet += sec; noise = noise * 0.95 + rms * 0.05; }
      if (patient) {
        if (heard <= 0.25) { if (quiet > 0.8) { heard = 0; chunks = chunks.slice(-Math.ceil(0.4 / sec)); } t0 = Date.now(); }
        else if (quiet > 0.8 || Date.now() - t0 > 6000) end();
        return;
      }
      const t = (Date.now() - t0) / 1000;
      $("level").style.transform = `scale(${1 + Math.min(1, rms * 9)})`;
      // Older people pause in the middle of a sentence, so wait 1.7 s before ending. Nobody is hurried to start.
      if ((heard > 0.25 && quiet > 1.7) || (heard <= 0.25 && t > 20) || t > 40) end();
    };
  });
}
// Waits until the person says that they are ready. Other talk in the room is ignored.
// Only a few recordings are sent, so a television in the background cannot use up the free quota.
async function hearReady(alive) {
  await openMic();
  for (let i = 0; i < 6 && alive(); i++) {
    const wav = await listen(true);
    if (!alive()) break;
    const was = $("status").textContent; status("שומע…");
    const r = wav && await AI.heardReady(wav).catch(() => null);
    if (!alive()) break;
    status(was);
    if (r?.answer === "ready") return true;
    if (r?.answer === "not_yet") say("אין בעיה, אני מחכה. כשתהיו מוכנים, אמרו: מוכן.");
  }
  return new Promise(() => {});                                     // the button is still there
}
// The phone's own dictation: a second way to hear, when the AI that listens to recordings is overloaded.
function dictate() {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) return Promise.resolve("");
  micNode?.disconnect(); micNode = null; stream?.getAudioTracks().forEach((t) => t.stop());
  return new Promise((resolve) => {
    const r = new Rec(); let text = "";
    r.lang = "he-IL"; r.onresult = (e) => { text = e.results[0][0].transcript; };
    r.onerror = r.onend = () => { stopRecording = null; resolve(text); };
    stopRecording = () => r.stop();
    try { r.start(); } catch (_) { stopRecording = null; resolve(""); }
  });
}
async function understand(wav, question, alive) {
  try { return await AI.understand({ wav, question }); } catch (e) {
    if (!["busy", "quota"].includes(e.kind) || !(window.SpeechRecognition || window.webkitSpeechRecognition) || !alive()) throw e;
    status(""); say(SAY.sayAgain); while (alive() && Date.now() < quietFrom) await wait(150);
    if (!alive()) throw e;
    status("מקשיב… דברו עכשיו"); document.body.classList.add("rec");
    const text = await dictate().finally(() => document.body.classList.remove("rec"));
    if (!text) throw e;
    status("חושב…");
    return AI.understand({ text, question });
  }
}
function beep() {
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.frequency.value = 880; g.gain.value = 0.12; o.connect(g).connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + 0.14);
}
function toWav(chunks, rate) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const step = rate / 16000, n = Math.floor(all.length / step), v = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (p, s) => [...s].forEach((ch, i) => v.setUint8(p + i, ch.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)); let s = 0;
    for (let j = a; j < b; j++) s += all[j];
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / (b - a))) * 32767, true);
  }
  const u = new Uint8Array(v.buffer); let s = "";
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
}

// ---------- the frozen photo, with the button marked ----------
const cv = $("photo");
let shown = null;
function live() { shown = null; cv.hidden = true; video.hidden = false; $("target").hidden = true; $("pad").hidden = true; }
// soft = only a dashed frame: the place on the TV we are heading to, not something to press.
function freeze(photo, mark = null, around = [], soft = false) { shown = { photo, mark, around, soft }; draw(); }
function draw() {
  if (!shown) return;
  cv.hidden = false; video.hidden = true;
  const { photo, mark, around, soft } = shown, dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.width = Math.round(cv.clientWidth * dpr), H = cv.height = Math.round(cv.clientHeight * dpr), g = cv.getContext("2d");
  g.fillStyle = "#10181b"; g.fillRect(0, 0, W, H);
  // Zoom to the device, so the button is large on a small phone.
  const bs = [mark, ...around].filter(L.goodBox);
  let x0 = 0, y0 = 0, x1 = photo.width, y1 = photo.height;
  if (mark && bs.length > 1) {
    const px = (n) => n / 1000 * photo.width, py = (n) => n / 1000 * photo.height;
    const pad = 0.09 * Math.max(photo.width, photo.height);
    x0 = Math.max(0, px(Math.min(...bs.map((b) => b[1]))) - pad); x1 = Math.min(photo.width, px(Math.max(...bs.map((b) => b[3]))) + pad);
    y0 = Math.max(0, py(Math.min(...bs.map((b) => b[0]))) - pad); y1 = Math.min(photo.height, py(Math.max(...bs.map((b) => b[2]))) + pad);
  }
  const s = Math.min(W / (x1 - x0), H / (y1 - y0)), ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
  g.drawImage(photo, x0, y0, x1 - x0, y1 - y0, ox, oy, (x1 - x0) * s, (y1 - y0) * s);
  if (!L.goodBox(mark)) return;
  const X = (n) => ox + (n / 1000 * photo.width - x0) * s, Y = (n) => oy + (n / 1000 * photo.height - y0) * s;
  const m = 9 * dpr, x = X(mark[1]) - m, y = Y(mark[0]) - m, w = X(mark[3]) - X(mark[1]) + 2 * m, h = Y(mark[2]) - Y(mark[0]) + 2 * m;
  $("target").classList.toggle("top", y + h / 2 > H * 0.6);      // never cover the marked button
  const shape = () => g.roundRect(x, y, w, h, Math.min(w, h, 60 * dpr) * 0.3);
  if (soft) { g.setLineDash([12 * dpr, 8 * dpr]); g.strokeStyle = "#fff"; g.lineWidth = 4 * dpr; g.beginPath(); shape(); g.stroke(); return; }
  g.fillStyle = "rgba(8,14,16,.62)"; g.beginPath(); g.rect(0, 0, W, H); shape(); g.fill("evenodd");
  for (const [c, lw] of [["#10181b", 12], ["#ffd23f", 7]]) { g.strokeStyle = c; g.lineWidth = lw * dpr; g.beginPath(); shape(); g.stroke(); }
  // An arrow from the side with more room.
  const fromLeft = x + w / 2 > W / 2, dir = fromLeft ? 1 : -1, tip = fromLeft ? x - 8 * dpr : x + w + 8 * dpr, cy = y + h / 2;
  g.beginPath();
  [[0, 0], [-26, -24], [-26, -9], [-70, -9], [-70, 9], [-26, 9], [-26, 24]].forEach(([a, b], i) => g[i ? "lineTo" : "moveTo"](tip + a * dir * dpr, cy + b * dpr));
  g.closePath(); g.lineJoin = "round"; g.strokeStyle = "#10181b"; g.lineWidth = 6 * dpr; g.stroke(); g.fillStyle = "#ffd23f"; g.fill();
}
new ResizeObserver(draw).observe($("view"));

function showTarget(until, word = "", both = false) {
  const el = $("target"), u = until || {}, sign = $("targetSign");
  el.hidden = !(u.mode || u.temp);
  sign.textContent = u.mode ? "" : u.temp || "";
  if (u.mode && (!word || both)) sign.innerHTML = `<svg viewBox="0 0 24 24"><use href="#i-${u.mode}"/></svg>`;
  // The word exactly as the display writes it, also in English: here it is a picture to compare with, not an instruction.
  if (u.mode && (word || both)) { const w = document.createElement("bdi"); w.className = "word"; w.textContent = word || L.MODE[u.mode].word; sign.append(w); }
}
function showPad(role) {
  $("pad").hidden = false;
  for (const b of $("pad").querySelectorAll("[data-k]")) b.classList.toggle("hit", b.dataset.k === role);
  const extra = !["up", "down", "left", "right", "ok"].includes(role);
  $("padExtra").hidden = !extra; $("padCross").hidden = extra;
  if (extra) $("padExtra").innerHTML = `<svg viewBox="0 0 24 24"><use href="#k-${role}"/></svg>`;
}

// ---------- bottom buttons ----------
function buttons({ pressed = false, shoot = false, choices = null } = {}) {
  $("choices").innerHTML = ""; $("choices").hidden = !choices;
  for (const c of choices || []) { const b = document.createElement("button"); b.className = "choice"; b.textContent = c.label; b.onclick = c.go; $("choices").append(b); }
  $("pressed").hidden = !pressed; $("shoot").hidden = !shoot;
}

// ---------- the conversation ----------
let turn = 0;                      // a new turn cancels whatever the old one was doing
let S = {};
const fresh = () => ({ job: null, goal: null, goalHe: "", step: null, before: null, same: 0, misses: 0, trail: [], problem: null, remote: null });
const begin = () => { const id = ++turn; hush(); if (stopRecording) stopRecording(); return () => id === turn; };

async function guard(alive, work) {
  try { await work(); } catch (e) {
    if (!alive()) return;
    console.warn(e);
    status(""); say(SAY[e.kind] || SAY.busy); buttons({ shoot: !!S.job }); $("shoot").onclick = () => again("");
  }
}

function talk() {
  if (micOpening) return;
  if (stopRecording) { stopRecording(); return; }
  const question = lastSaid, alive = begin();
  guard(alive, async () => {
    live(); buttons(); $("say").textContent = ""; $("heard").textContent = ""; $("again").hidden = true;
    status("מקשיב… דברו עכשיו"); document.body.classList.add("rec");
    const rec = record().finally(() => document.body.classList.remove("rec"));
    const [wav, photo] = await Promise.all([rec, bestPhoto({ maxMs: 45000, until: rec, alive })]);
    if (!alive()) return;
    if (!wav) { status(""); say(SAY.notHeard); return; }
    status("חושב…");                                                 // the camera stays live: nobody was asked to aim yet
    const reading = AI.readPhoto(jpeg(photo)).then(L.withWord); reading.catch(() => {});
    const u = await understand(wav, question, alive);
    if (!alive()) return;
    $("heard").textContent = u.heard ? `שמעתי: ${L.noVowels(u.heard)}` : "";
    await route(u, photo, reading, alive);
  });
}

async function route(u, photo, reading, alive) {
  if ((u.kind === "yes" || u.kind === "no") && S.problem) return answerProblem(u.kind === "yes");
  if (!u.heard && u.kind === "unclear") { status(""); return say(SAY.notHeard); }
  if (u.kind === "thanks") { status(""); say(SAY.bye); S = fresh(); buttons(); await wait(2600); if (alive()) live(); return; }
  if (u.kind === "problem") {
    if (L.PROBLEMS[u.problem]) return startProblem(u.problem, photo, reading, alive);
    const r = await reading; if (!alive()) return;
    if (L.PROBLEMS[r.visible_problem]) return startProblem(r.visible_problem, photo, reading, alive);
    S = { ...fresh(), job: "screen", device: u.device || null, goalHe: u.goal_he || u.heard };
    return onPhoto(photo, reading, alive);
  }
  if (u.kind === "ac") {
    const goal = { power: u.power || null, mode: u.mode || null, temp: Number.isFinite(u.temp) ? L.clampTemp(u.temp) : null, feel: u.feel || null };
    if (!goal.power && !goal.mode && goal.temp === null && !goal.feel) { status(""); return say(SAY.notUnderstood); }
    S = { ...fresh(), job: "ac", goal };
    return onPhoto(photo, reading, alive);
  }
  if (u.kind === "tv_button" && L.TV_ACTION[u.tv_action]) {
    S = { ...fresh(), remote: S.remote, job: "tv_button", action: u.tv_action, goalHe: u.goal_he || u.heard };
    if (S.remote) return tvButton(S.remote.photo, S.remote, alive);     // this remote was already seen
    return onPhoto(photo, reading, alive);
  }
  if (u.kind === "screen" || u.kind === "tv_button") { S = { ...fresh(), remote: S.remote, job: "screen", device: u.device || null, goalHe: u.goal_he || u.heard }; return onPhoto(photo, reading, alive); }
  status(""); say(SAY.notUnderstood);
}

// Live camera, and no hurry: the picture is taken when the person says "ready" or taps, however long it takes.
async function aim(text, alive) {
  live(); status("מחכה לכם. אמרו ״מוכן״"); say(`${text} ${SAY.ready}`.trim()); buttons({ shoot: true });
  const tapped = new Promise((r) => { $("shoot").onclick = r; });
  await Promise.race([tapped, hearReady(alive).catch(() => new Promise(() => {}))]);
  if (!alive()) return;
  if (micNode) micNode.port.onmessage = null;
  hush(); buttons(); status("מצלם. החזיקו רגע…");
  const photo = await bestPhoto({ maxMs: 2500, minMs: 500, alive });
  if (!alive() || !photo) return;
  status("בודק מה רואים…");
  await onPhoto(photo, AI.readPhoto(jpeg(photo)).then(L.withWord), alive);
}
const again = (text) => { const alive = begin(); return guard(alive, () => aim(text, alive)); };
// After "press this button": the person taps, or says that they pressed.
function awaitPress(alive) {
  buttons({ pressed: true });
  hearReady(alive).then(() => { if (alive()) $("pressed").click(); }, () => {});
}

async function onPhoto(photo, reading, alive) {
  const r = await reading;
  if (!alive()) return;
  if (r.device === "tv_remote" && L.hasController(r, ["tv_remote"])) S.remote = { ...r, photo };
  return S.job === "ac" ? acTurn(photo, r, alive) : S.job === "tv_button" ? tvButton(photo, r, alive) : screenTurn(photo, r, alive);
}

// ---------- air conditioner ----------
function cropDisplay(photo, b) {
  const h = b[2] - b[0], w = b[3] - b[1];
  const x0 = Math.max(0, b[1] - w * 0.12) / 1000 * photo.width, x1 = Math.min(1000, b[3] + w * 0.12) / 1000 * photo.width;
  const y0 = Math.max(0, b[0] - h * 0.12) / 1000 * photo.height, y1 = Math.min(1000, b[2] + h * 0.12) / 1000 * photo.height;
  const c = document.createElement("canvas"), s = 900 / Math.max(x1 - x0, y1 - y0);
  c.width = (x1 - x0) * s; c.height = (y1 - y0) * s;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(photo, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  // Stretch the contrast: active symbols get dark, resting ones stay pale.
  const d = g.getImageData(0, 0, c.width, c.height), hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.data.length; i += 16) { hist[(d.data[i] + d.data[i + 1] * 2 + d.data[i + 2]) >> 2]++; n++; }
  let lo = 0, hi = 255; for (let a = 0; a < n * 0.01; lo++) a += hist[lo]; for (let a = 0; a < n * 0.01; hi--) a += hist[hi];
  if (hi - lo > 30) { const k = 255 / (hi - lo); for (let i = 0; i < d.data.length; i++) if (i % 4 !== 3) d.data[i] = (d.data[i] - lo) * k; g.putImageData(d, 0, 0); }
  return c;
}

function cropButtons(photo, bs) {
  const m = 50, area = [Math.max(0, Math.min(...bs.map((b) => b[0])) - m), Math.max(0, Math.min(...bs.map((b) => b[1])) - m),
    Math.min(1000, Math.max(...bs.map((b) => b[2])) + m), Math.min(1000, Math.max(...bs.map((b) => b[3])) + m)];
  const x = area[1] / 1000 * photo.width, y = area[0] / 1000 * photo.height, w = (area[3] - area[1]) / 1000 * photo.width, h = (area[2] - area[0]) / 1000 * photo.height;
  const c = document.createElement("canvas"), s = 1100 / Math.max(w, h);
  c.width = w * s; c.height = h * s; c.getContext("2d").drawImage(photo, x, y, w, h, 0, 0, c.width, c.height);
  return { crop: jpeg(c), area };
}

async function acTurn(photo, r, alive) {
  if (r.device === "several") return aim(SAY.several, alive);
  // No controller in the photo: it is dropped, never shown.
  if (!L.hasController(r)) return aim(`${S.misses++ && !S.step ? SAY.notSeen + " " : ""}${SAY.aimRemote}`, alive);
  freeze(photo); status("קורא את השלט. אפשר להוריד את הטלפון.");
  // The display is read a second time, enlarged. If the two readings differ, a stronger model decides.
  let sure = { mode: "unclear", temperature: null }, seenWord = "";
  // At the same time, an enlarged look at the buttons, so the mark sits exactly on the right one.
  const bs = r.buttons.map((b) => b.box).filter(L.goodBox);
  let located = null;
  if (bs.length && !L.nextAc(S.goal, r).done) {
    const { crop, area } = cropButtons(photo, bs);
    located = AI.locateButtons(crop, "ac", ["mode", "power", "temp_up", "temp_down"]).then((b) => L.mergeButtons(r.buttons, b, area)).catch(() => r.buttons);
  }
  if (L.goodBox(r.display_box)) {
    const crop = jpeg(cropDisplay(photo, r.display_box), 0.9), seen = [r];
    const more = async (order) => { seen.push(await AI.confirmDisplay(crop, order).then(L.withWord).catch((e) => { if (seen.length < 2) throw e; return { mode: "unclear", temperature: null }; })); sure = L.agree(seen); seenWord = seen.map((x) => x.mode_text).find(L.wordMode) || ""; };
    await more(); if (!alive()) return;
    if (seen[0].mode !== seen[1].mode || (seen[0].temperature ?? null) !== (seen[1].temperature ?? null)) { await more(AI.ORDER.third); if (!alive()) return; }
  }
  if (!L.acReadable(sure, S.goal)) return aim(S.misses++ < 2 ? SAY.blurry : SAY.giveUp, alive);
  r = { ...r, mode_text: r.mode_text || seenWord, mode: sure.mode, temperature: sure.temperature, buttons: located ? await located : r.buttons };
  if (!alive()) return;

  let note = "";
  // The mode cannot be read from the photo, so the user is asked to look.
  if (S.step?.until?.mode && !L.known(r)) {
    const m = S.step.until.mode; status(""); freeze(photo, r.display_box, r.buttons.map((b) => b.box)); showTarget({ mode: m }, "", true);
    say(`האם רואים על השלט סימן של ${L.MODE[m].sign}, או את המילה שמופיעה כאן בטלפון?`);
    const go = (yes) => { const a = begin(); S.step = null; guard(a, () => acStep(photo, yes ? { ...r, mode: m } : r, "", a)); };
    return buttons({ choices: [{ label: "כן", go: () => go(true) }, { label: "לא", go: () => go(false) }] });
  }
  if (S.step && L.sameDisplay(S.before, r)) {
    if (++S.same >= 2) return startProblem("remote_dead", photo, Promise.resolve(r), alive);
    note = SAY.same + " ";
  } else S.same = 0;

  const settled = L.settleGoal(S.goal, r); S.goal = settled.goal;
  status("");
  if (settled.ask) {
    freeze(photo); say(settled.ask.say);
    return buttons({ choices: settled.ask.choices.map((c) => ({ label: c.label, go: () => {
      const a = begin(); S.goal = c.goal; guard(a, () => acStep(photo, r, "", a)); } })) });
  }
  return acStep(photo, r, note, alive);
}

function acStep(photo, r, note, alive) {
  const step = L.nextAc(S.goal, r);
  if (step.unreadable) return aim(S.misses++ < 2 ? SAY.blurry : SAY.giveUp, alive);
  if (step.done) {
    freeze(photo, r.display_box, r.buttons.map((b) => b.box));
    if (S.problem) { S.job = null; return askProblem(`${L.describeAc(r)}, וזה בסדר. `); }
    if (!S.step && S.goal.power === "on" && !S.goal.mode && !S.goal.temp) {
      say(SAY.isOn);
      return buttons({ choices: [{ label: "כן, עובד", go: () => finish(L.acDoneSentence(S.goal, r)) },
        { label: "לא", go: () => { const a = begin(); guard(a, () => startProblem("ac_wont_start", photo, null, a)); } }] });
    }
    return finish(L.acDoneSentence(S.goal, r));
  }
  const b = L.findButton(r, step.role), boxes = r.buttons.map((x) => x.box);
  if (!b) return aim(S.misses++ < 1 ? SAY.noButton : SAY.cover, alive);
  if (step.until?.mode) { step.word = L.targetWord(step.until.mode, r); step.either = L.eitherSign(r); }
  S.step = step; S.before = r; S.misses = 0;
  freeze(photo, b.box, [...boxes, r.display_box]);
  showTarget(step.until, step.word, step.either);
  say(note + L.pressSentence(step, L.whereOnRemote(b.box, [...boxes, r.display_box], r.device_box)));
  awaitPress(alive);
}
function finish(text) { status(""); $("target").hidden = true; $("pad").hidden = true; say(text); S = { ...fresh(), remote: S.remote }; buttons(); }

// ---------- television: one button on the remote ----------
const PARTNER = { up: "down", down: "up" };
async function tvButton(photo, r, alive) {
  if (r.device === "several") return aim(SAY.several, alive);
  if (r.device === "tv_screen" && S.misses > 1) { S.job = "screen"; return screenTurn(photo, r, alive); }     // no such button on the remote: use the menu
  if (!L.hasController(r, ["tv_remote"])) return aim(`${S.misses++ ? SAY.notSeen + " " : ""}${SAY.aimTvRemote}`, alive);
  freeze(photo); status("מחפש את הכפתור. אפשר להוריד את הטלפון.");
  const [name, way] = S.action.split("_"), roles = way ? [S.action, `${name}_${PARTNER[way]}`] : [S.action], brand = (r.brand || "").toLowerCase();
  const other = SETS.tv.instead.find((x) => x.action === S.action && x.brands.some((b) => brand.includes(b)));
  if (other) roles.push(other.role, other.with);
  if (!r.exact?.[S.action]) {                                       // look again, enlarged, and remember it for next time
    const { crop, area } = cropButtons(photo, r.buttons.map((b) => b.box).filter(L.goodBox));
    r = { ...r, exact: { ...r.exact, [S.action]: true }, buttons: await AI.locateButtons(crop, "tv", roles).then((b) => L.mergeButtons(r.buttons, b, area, roles)).catch(() => r.buttons) };
    if (!alive()) return;
    S.remote = { ...r, photo };
  }
  status("");
  let b = L.findButton(r, S.action), text = "";
  if (!b && other) {
    const x = L.findButton(r, other.role), y = L.findButton(r, other.with);
    if (x && y) { b = { box: [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(x.box[i], y.box[i])) }; text = other.say; }
  }
  if (!b) { S.remote = null; S.misses = 2; return aim(SAY.noTvButton, alive); }
  const boxes = r.buttons.map((x) => x.box), act = L.TV_ACTION[S.action];
  freeze(photo, b.box, boxes);
  say(`${text || L.tvSentence(S.action, L.whereOnRemote(b.box, boxes, r.device_box))} ${act.ask}`);
  const goal = act.goal || S.goalHe, remote = S.remote;
  buttons({ choices: [{ label: "כן", go: () => { begin(); finish(SAY.fixed); } }, { label: "לא", go: () => {
    const a = begin();
    guard(a, () => { if (act.problem) return startProblem(act.problem, null, null, a); S = { ...fresh(), remote, job: "screen", goalHe: goal }; return aim(SAY.aimTv, a); });
  } }] });
}

// ---------- television and other devices: menus on the screen ----------
async function screenTurn(photo, r, alive) {
  const isTv = S.device === "tv" || !S.device;
  if (["none", "several"].includes(r.device) || (isTv && /remote|^ac_/.test(r.device)))
    return aim(`${S.misses++ && r.device !== "tv_remote" ? SAY.notSeenTv + " " : ""}${isTv ? SAY.aimTv : "כוונו את הטלפון אל המכשיר."}`, alive);
  freeze(photo); status("חושב…");
  if (r.visible_problem === "tv_no_signal" && !S.problem) return startProblem("tv_no_signal", photo, null, alive);
  const p = await AI.plan(jpeg(photo), S.goalHe, S.trail, setFor(S.device || r.device) || "tv", S.remote?.brand || r.brand);
  if (!alive()) return;
  status(""); S.misses = 0;
  if (p.scam_risk) { freeze(photo); return finish(SAY.scam); }
  if (p.goal_reached) { freeze(photo); return finish(SAY.done); }
  const text = L.cleanHebrew(p.say_he);
  if (p.press === "none") { freeze(photo); say(text || SAY.notUnderstood); return buttons({ shoot: true }), void ($("shoot").onclick = () => again(SAY.aimTv)); }
  const stuckHere = S.lastLight && S.lastLight === p.highlighted && S.step?.role === p.press;
  S.lastLight = p.highlighted; S.step = { role: p.press };
  S.trail.push(`pressed ${p.press}; highlighted before the press: "${p.highlighted}"`);
  if (p.press === "device_button") {
    freeze(photo, p.box, r.buttons.map((b) => b.box)); say(`${text} לחצו פעם אחת על הכפתור המסומן בתמונה.`.trim());
  } else {
    const b = S.remote && L.findButton(S.remote, p.press);
    if (b) freeze(S.remote.photo, b.box, S.remote.buttons.map((x) => x.box));
    else { freeze(photo, p.box, r.display_box?.length ? [r.display_box] : [], true); showPad(p.press); }
    say(`${stuckHere ? SAY.sameTv + " " : ""}לחצו פעם אחת בשלט על ${L.BUTTON[p.press]}.`);
  }
  awaitPress(alive);
}

// ---------- something is broken ----------
async function startProblem(id, photo, reading, alive) {
  const check = L.PROBLEMS[id].check;
  S = { ...fresh(), problem: { id, i: 0 } };
  if (check) {
    S.job = "ac"; S.goal = { power: null, mode: check === "ac_cool" ? "cool" : "heat", temp: check === "ac_cool" ? 23 : 26, feel: null };
    return onPhoto(photo, reading, alive);
  }
  live(); askProblem("");
}
function askProblem(before) {
  status(""); $("target").hidden = true;
  const st = L.problemStep(S.problem.id, S.problem.i);
  if (st.last) return finish(before + st.say);
  say(before + st.say);
  buttons({ choices: [{ label: "כן, הסתדר", go: () => answerProblem(true) }, { label: "עדיין לא", go: () => answerProblem(false) }] });
}
function answerProblem(ok) {
  begin();
  if (ok) return finish(SAY.fixed);
  S.problem.i++; askProblem("");
}

// ---------- start, settings ----------
const readKeys = () => store.get("ezra_keys").split(/[\s,]+/).filter((k) => k.length > 20);
function takeKeyFromLink() {          // family setup link: .../app/#k=KEY. The part after # never leaves the phone.
  const m = location.hash.match(/k=([^&]+)/);
  if (m) { store.set("ezra_keys", decodeURIComponent(m[1]).split(",").join("\n")); history.replaceState(null, "", location.pathname); }
}
function refreshWelcome() {
  AI.setKeys({ google: readKeys(), openrouter: [store.get("ezra_key_backup")].filter(Boolean) });
  $("backup").textContent = store.get("ezra_key_backup") ? "הגיבוי מחובר" : "חיבור גיבוי לשעת עומס";
  $("needKey").hidden = readKeys().length > 0;
  $("needVoice").hidden = !window.speechSynthesis || !speechSynthesis.getVoices().length || !!findVoice();
  $("needChrome").hidden = !!(window.speechSynthesis && navigator.mediaDevices?.getUserMedia);
}
async function start() {
  if (!readKeys().length) return openSettings();
  $("startErr").textContent = ""; $("start").disabled = true;
  if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); }
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume();
  try { await openCamera(); } catch (e) { console.warn(e); $("startErr").textContent = SAY.camera; $("start").disabled = false; return; }
  $("start").disabled = false; $("welcome").hidden = true; $("guide").hidden = false;
  navigator.wakeLock?.request("screen").catch(() => {});
  S = fresh(); live(); buttons(); $("heard").textContent = ""; say(SAY.hello);
  const net = await AI.checkConnection();
  if (["offline", "badkey"].includes(net) && !S.job) say(SAY[net]);
}
function stop() {
  begin(); stream?.getTracks().forEach((t) => t.stop()); stream = null; micNode?.disconnect(); micNode = null; audioCtx?.close(); audioCtx = null;
  status(""); $("guide").hidden = true; $("welcome").hidden = false; refreshWelcome();
}
function openSettings() { $("keys").value = store.get("ezra_keys"); $("test").textContent = ""; $("settings").showModal(); }

$("start").onclick = start; $("stop").onclick = stop; $("talk").onclick = talk;
$("pressed").onclick = () => again(S.job === "ac" ? SAY.aimAgain : SAY.aimTvAgain);
$("again").onclick = () => speak(lastSaid);
$("gear").onclick = openSettings; $("needKey").onclick = openSettings;
$("save").onclick = async () => {
  store.set("ezra_keys", $("keys").value.trim()); refreshWelcome();
  $("test").textContent = "בודק…";
  const r = await AI.checkConnection();
  $("test").textContent = r === "ok" ? "הכול עובד. אפשר לסגור." : SAY[r];
};
$("close").onclick = () => $("settings").close();
$("voice").onclick = () => { speak("שלום, אני עזרא. האם שומעים אותי?"); $("test").textContent = findVoice() ? "" : "אין בטלפון קול בעברית. ראו הסבר למטה."; };
$("link").onclick = async () => {
  const url = location.origin + location.pathname + "#k=" + encodeURIComponent(readKeys().join(","));
  try { await navigator.clipboard.writeText(url); $("test").textContent = "הקישור הועתק. שלחו אותו רק לבני משפחה: המפתח שלכם נמצא בתוכו."; } catch (_) { $("test").textContent = url; }
};
if (window.speechSynthesis) speechSynthesis.addEventListener("voiceschanged", refreshWelcome);
// Backup service: sign in on its page, come back with a code, and the key is made without anyone seeing it.
$("backup").onclick = async () => {
  const { verifier, url } = await AI.backupSignIn(location.origin + location.pathname);
  store.set("ezra_backup_wait", verifier); location.href = url;
};
async function finishBackup() {
  const code = new URLSearchParams(location.search).get("code"), verifier = store.get("ezra_backup_wait");
  if (!code || !verifier) return;
  store.set("ezra_backup_wait", ""); history.replaceState(null, "", location.pathname);
  openSettings();
  try { store.set("ezra_key_backup", await AI.backupKey(code, verifier)); refreshWelcome(); $("test").textContent = "הגיבוי מחובר."; } catch (_) { $("test").textContent = "חיבור הגיבוי לא הצליח. אפשר לנסות שוב."; }
}
AI.whenSlow(() => { if (S.job || $("status").textContent) status(SAY.slowly); });
takeKeyFromLink(); refreshWelcome(); finishBackup();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
