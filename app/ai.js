// Every call to an AI service is in this file, and only here. The phone calls them directly, with no server in between.
// Two free services, both outside China: Google Gemini (main) and OpenRouter (backup, only if the phone is connected to it).
import { MODE, TV_ACTION } from "./logic.js";
import { SETS, contextFor } from "./knowledge/index.js";

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/models/", OPENROUTER = "https://openrouter.ai/api/v1/";
// Order matters: measured on test photos, see README. Each model has its own free quota.
const FAST = "gemini-3.1-flash-lite", SECOND = "gemini-robotics-er-2-preview", THIRD = "gemini-3-flash-preview",
  STRONG = "gemini-4-hydrogen", SPARE = "gemini-3.5-flash-lite", OPEN = "gemma-4-26b-a4b-it"      /* slower, with a separate and much larger quota */;
// Models at OpenRouter start with "or:". Only makers from the USA: no Qwen, GLM, DeepSeek or Kimi.
const OR_GEMMA = "or:google/gemma-4-31b-it:free", OR_NVIDIA = "or:nvidia/nemotron-3.5-super-vl:free";
// FAST appears twice: when Google is loaded, a second try often answers before the first one.
export const ORDER = {
  read: [FAST, SECOND, OR_GEMMA, OPEN, FAST, THIRD, STRONG, SPARE],
  confirm: [FAST, SECOND, OR_GEMMA, OPEN, FAST, THIRD, STRONG, OR_NVIDIA, SPARE],
  third: [STRONG, SECOND, THIRD, OR_GEMMA, OPEN, FAST, SPARE],
  understand: [FAST, SECOND, FAST, THIRD, STRONG, SPARE],              // only these can listen to a recording
  written: [FAST, OR_GEMMA, OPEN, SECOND, OR_NVIDIA, SPARE],
  ready: [SPARE, FAST, SECOND],
  plan: [SECOND, STRONG, THIRD, FAST, OR_GEMMA, OPEN, FAST, SPARE],
};
const HEDGE_MS = 2800, LIMIT_MS = 40000, SLOW_MS = 11000;

export class AiError extends Error { constructor(kind) { super(kind); this.kind = kind; } }

const str = (...e) => (e.length ? { type: "STRING", enum: e } : { type: "STRING" });
const box = { type: "ARRAY", items: { type: "INTEGER" }, minItems: 4, maxItems: 4 };
const obj = (properties, optional = []) => ({ type: "OBJECT", properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) });
const maybe = (t) => ({ ...t, nullable: true });

// ---------- 1. read the photo, without knowing what the user wants ----------
export const READ_PROMPT = `You read photos of home devices. Report ONLY what is visible in this photo. You are not told what the user wants, so do not guess.
"device": the control or screen that fills a clear part of the photo. If the photo shows a person, a room, a floor, a wall or a table and no such device, answer "none". Never call something a remote because one was expected.
AIR CONDITIONER DISPLAYS
${SETS.ac.display}
"temperature" is the large set temperature, not the clock and not a timer.
"family": only for a television or box remote, its type, else "none". Choose by the look, also when the name on it is different. "other" if none fits.
${Object.entries(SETS.tv.families).map(([id, f]) => `${id}: ${f.look}.`).join("\n")}
"brand": the maker's name if it is printed or shown, else "".
"visible_problem": only if the photo itself shows one, else "none".
Return JSON. Boxes are [ymin, xmin, ymax, xmax], 0-1000. Give the box of the physical button itself, not its label. With "none", the boxes and buttons are [].
One long button may raise and lower the temperature (printed TEMP, or with arrows at its two ends). Return it as two buttons: temp_up with the box of the upper half, temp_down with the box of the lower half. On an air conditioner, arrows or + and - in the main ring are temp_up and temp_down. The same for a volume or channel rocker on a television remote.
If the photo shows more than one remote control, "device" is "several".`;
export const READ_SCHEMA = obj({
  device: str("ac_remote", "ac_wall_panel", "ac_unit", "tv_screen", "tv_remote", "computer", "mobile_phone", "several", "other", "none"),
  brand: str(),
  family: str(...Object.keys(SETS.tv.families), "other", "none"),
  sharp: { type: "BOOLEAN" },
  device_box: { ...box, minItems: 0 },
  display_box: { ...box, minItems: 0 },
  mode_evidence: str(),
  mode_text: str(),
  mode: str("cool", "heat", "dry", "fan", "auto", "off", "not_shown", "unclear"),
  temperature: maybe({ type: "INTEGER" }),
  visible_problem: str("none", "tv_no_signal", "tv_no_internet", "low_battery", "error_code"),
  buttons: { type: "ARRAY", items: obj({
    role: str("temp_up", "temp_down", "mode", "power", "up", "down", "left", "right", "ok", "back", "home", "input", "menu", "settings",
      "volume_up", "volume_down", "channel_up", "channel_down", "mute", "subtitles", "other"),
    printed: str(), box }) },
});

const CONFIRM_PROMPT = `This is the display of an air conditioner controller, enlarged.
${SETS.ac.display}
"temperature" is the large set temperature, not the clock and not a timer.
"symbols": first list every symbol and every word on the display with its exact shape and whether it is dark or faint. For anything sun-like, say whether it has a base (a light bulb) or is a plain circle with rays all the way round.
${contextFor("ac")}
Return JSON.`;
const CONFIRM_SCHEMA = obj({ symbols: str(), mode_evidence: str(), mode_text: str(), mode: READ_SCHEMA.properties.mode, temperature: READ_SCHEMA.properties.temperature });

// The buttons again, enlarged, for an exact place to mark.
const locatePrompt = (set, roles, family) => `${SETS[set].locate}${SETS[set].families?.[family] ? "\nThis type of remote: " + SETS[set].families[family].buttons : ""}
Find only these buttons: ${roles.join(", ")}. Leave out a button that is not visible. Boxes are [ymin, xmin, ymax, xmax], 0-1000. Return JSON.`;
const locateSchema = (roles) => ({ type: "ARRAY", items: obj({ role: str(...roles), printed: str(), box }) });

// ---------- 2. understand what the user said ----------
const PROBLEM_IDS = ["ac_not_cooling", "ac_not_heating", "ac_wont_start", "ac_leak", "ac_noise_smell", "remote_dead", "tv_no_signal", "tv_no_sound", "tv_wont_start", "tv_no_internet"];
const UNDERSTAND_PROMPT = `An older adult in Israel is talking to Ezra, a helper for home devices (air conditioner, television and others). They speak everyday Hebrew, sometimes Russian, Arabic or English, sometimes with pauses, corrections or background noise.
Listen to the recording and work out what they want. If they correct themselves, the last thing they said counts.
"heard": exactly what they said, in the language they spoke. Empty if there is no clear speech. Never invent words.
"kind":
- "ac": they want to change the air conditioner.
- "problem": something is broken or not working. Set "problem".
- "tv_button": they want one simple thing that a single button on the television remote does. Set "tv_action".
- "screen": they want anything else on a television, or something on another device. Set "device".
- "thanks": they only thank Ezra or say goodbye.
- "yes" / "no": they only answer yes or no.
- "unclear": you did not understand.
For "ac": fill only what they asked for. "power" on/off. "mode": קור, קירור, מיזוג, פתית = cool. חום, חימום = heat. "temp": the degrees they named. "feel": "colder" when they say things like "קר יותר", "חם לי", "תוריד מעלות" and name no number and no mode. "warmer" for "חם יותר", "קר לי", "תעלה מעלות".
"אני רוצה קר" or "תשים על קור" means mode cool. A number together with a mode means both. "תדליק מזגן" is power on.
"המזגן לא מקרר" is a problem (ac_not_cooling), not a request to change the mode.
"tv_action": louder = volume_up. quieter = volume_down. silence, or sound back after silence = mute. next channel = channel_up. previous channel = channel_down. switch the television on or off = power. change the source, move to the box = input. "תעביר לממיר", "תחליף מקור", "תעביר ל-HDMI" are always "tv_button" with input.
"תגביר" and "תנמיך" are about the sound. A named channel, a named programme, an app or subtitles is "screen", not "tv_button". "אין קול" and "לא שומעים" is a problem (tv_no_sound).
"device": tv, computer, phone or other.
"goal_he": the goal in simple Hebrew, a few words, Hebrew letters only.`;
const UNDERSTAND_SCHEMA = obj({
  heard: str(), kind: str("ac", "problem", "tv_button", "screen", "thanks", "yes", "no", "unclear"),
  power: maybe(str("on", "off")), mode: maybe(str(...Object.keys(MODE))), temp: maybe({ type: "INTEGER" }),
  feel: maybe(str("colder", "warmer")), problem: maybe(str(...PROBLEM_IDS, "other")),
  tv_action: maybe(str(...Object.keys(TV_ACTION))), device: maybe(str("tv", "computer", "phone", "other")), goal_he: str(),
}, ["power", "mode", "temp", "feel", "problem", "tv_action", "device"]);

// While Ezra waits, it listens only for this. Nothing else that is heard in the room counts.
const READY_PROMPT = `A helper asked an older adult to point the phone at a device, or to press a button on it, and to say when they are ready. This is what the microphone caught. It may be the person, somebody else in the room, or a television.
"heard": the words, or empty.
"answer":
- "ready": they say that they are ready, in place, or have done it, in any language. For example: מוכן, מוכנה, אני מוכן, אפשר, הנה, זהו, לחצתי, עשיתי, כן, קדימה, готов, جاهز, ready.
- "not_yet": they ask to wait, or say that they are not ready. For example: רגע, חכה, לא מוכן, עוד לא, אני מחפש.
- "other": anything else, noise, or silence.`;
const READY_SCHEMA = obj({ heard: str(), answer: str("ready", "not_yet", "other") });

// ---------- 3. next press on a TV or another device ----------
const PLAN_PROMPT = `You guide an older adult who holds a remote control. You get a photo and their goal. Choose the ONE next button press.
- On a TV screen one item is highlighted (brighter, larger or framed). One arrow press moves it one step. Find the highlighted item, find the target, and choose the arrow that brings it one step closer. When the highlight is already on the target, press "ok".
- The app tells you the last press and what was highlighted before it. If nothing moved, give the same press again. Never assume a press worked.
- "goal_reached" only if you can see in the photo that the goal is done.
- If the photo does not show enough, press "none" and ask for what you need in "say_he".
- For a device without these buttons use press "device_button" and give "box" of that button.
- Settings are usually at the top right of a TV home screen. In a playing video, "ok" shows the controls.
- Never ask for passwords, codes, card or ID numbers. If the screen asks for them, or for money, or urges quick action, set "scam_risk" true.
- Never suggest opening a device, touching wires or anything with gas.
"box": the item on the screen to reach, or the device button. [ymin, xmin, ymax, xmax] 0-1000, or [].
"highlighted": the text of the item highlighted now. "target_text": the text printed on the target, exactly as on the screen.
"say_he": one or two short sentences in simple spoken Hebrew, plural form (לחצו, כוונו). Hebrew letters only, no English words, no colours. Only a question, or a short explanation of what is on the screen. Do not name the button here, the app does that.`;
const PLAN_SCHEMA = obj({
  highlighted: str(), target_text: str(), goal_reached: { type: "BOOLEAN" }, scam_risk: { type: "BOOLEAN" },
  press: str("none", "device_button", "up", "down", "left", "right", "ok", "back", "home", "input", "menu", "settings", "power",
    "volume_up", "volume_down", "channel_up", "channel_down", "mute", "subtitles"),
  box: { ...box, minItems: 0 }, say_he: str(),
});

// ---------- calling the services ----------
let keys = { google: [], openrouter: [] };
const resting = new Map();        // "key|model" -> time it can be used again
export function setKeys(list) { keys = Array.isArray(list) ? { google: list, openrouter: [] } : { google: [], openrouter: [], ...list }; resting.clear(); }
const keysFor = (model) => (model.startsWith("or:") ? keys.openrouter : keys.google);

const nextMidnight = (timeZone) => {
  const p = new Date(new Date().toLocaleString("en-US", { timeZone })), m = new Date(p); m.setHours(24, 0, 0, 0);
  return Date.now() + (m - p);
};

const thinkingLevel = (model, careful) => (careful ? "high" : [FAST, SPARE].includes(model) || model.startsWith("gemma") ? "minimal" : "low");
function googleRequest(key, model, parts, schema, careful) {
  return [GOOGLE + model + ":generateContent", { "Content-Type": "application/json", "x-goog-api-key": key },
    { contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0,
      thinkingConfig: { thinkingLevel: thinkingLevel(model, careful) } } }];
}
// Free models there do not all accept a schema, so it is also written in the request, and `fits` checks the answer.
function openRouterRequest(key, model, parts, schema) {
  const content = parts.map((p) => (p.inline_data ? { type: "image_url", image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } } : { type: "text", text: p.text }));
  content.push({ type: "text", text: "Answer with one JSON value only, that fits this schema. No other text.\n" + JSON.stringify(plainSchema(schema)) });
  return [OPENROUTER + "chat/completions", { "Content-Type": "application/json", Authorization: "Bearer " + key },
    { model: model.slice(3), temperature: 0, messages: [{ role: "user", content }] }];
}
export function plainSchema(s) {
  const o = { type: s.nullable ? [s.type.toLowerCase(), "null"] : s.type.toLowerCase() };
  if (s.enum) o.enum = s.nullable ? [...s.enum, null] : s.enum;
  if (s.items) o.items = plainSchema(s.items);
  if (s.properties) { o.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, plainSchema(v)])); o.required = s.required; }
  return o;
}
// Is the answer what we expect? A wrong shape counts as a failure, and the next model is asked.
export function fits(v, s) {
  if (v === null || v === undefined) return !!s.nullable;
  if (s.type === "STRING") return typeof v === "string" && (!s.enum || s.enum.includes(v));
  if (s.type === "INTEGER") return Number.isFinite(v);
  if (s.type === "BOOLEAN") return typeof v === "boolean";
  if (s.type === "ARRAY") return Array.isArray(v) && v.every((x) => fits(x, s.items));
  return typeof v === "object" && !Array.isArray(v) && s.required.every((k) => k in v) && Object.entries(v).every(([k, x]) => !s.properties[k] || fits(x, s.properties[k]));
}
export function readJson(text) {
  const t = String(text || ""), a = t.search(/[[{]/), z = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (a < 0 || z < a) throw new AiError("busy");
  try { return JSON.parse(t.slice(a, z + 1)); } catch (_) { throw new AiError("busy"); }
}

async function once(key, model, parts, schema, signal, careful) {
  const backup = model.startsWith("or:"), slot = key + "|" + model;
  const [url, headers, body] = (backup ? openRouterRequest : googleRequest)(key, model, parts, schema, careful);
  const r = await window.fetch(url, { method: "POST", signal, headers, body: JSON.stringify(body) });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    if (r.status === 429) {
      const day = /PerDay|per-day/i.test(text);
      resting.set(slot, day ? nextMidnight(backup ? "UTC" : "America/Los_Angeles") : Date.now() + Math.min(60, Number(text.match(/"retryDelay":\s*"([\d.]+)s/)?.[1]) || 30) * 1000);
      throw new AiError(day ? "quota" : "busy");
    }
    if (backup && r.status !== 503 && r.status !== 502) { resting.set(slot, r.status < 500 ? Infinity : Date.now() + 60000); throw new AiError("busy"); }   // the backup must never cause a message of its own
    if (r.status === 404 || (r.status === 400 && !/API.?KEY/i.test(text))) { resting.set(slot, r.status === 404 ? Infinity : Date.now() + 60000); throw new AiError("busy"); }
    if ([400, 401, 403].includes(r.status)) throw new AiError("badkey");
    resting.set(slot, Date.now() + 2500);
    throw new AiError("busy");
  }
  const d = await r.json();
  const v = readJson(backup ? d.choices?.[0]?.message?.content : (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join(""));
  if (!fits(v, schema)) throw new AiError("busy");
  return v;
}

// Start with the first model. If it fails, move on at once. If it is only slow,
// start the next one beside it and take whichever answers first.
let onSlow = () => {};
export function whenSlow(f) { onSlow = f; }       // called when an answer takes long, so the user is not left in silence
export async function ask(order, parts, schema, careful = false) {
  order = order.filter((m) => keysFor(m).length);
  if (!order.length) throw new AiError("nokey");
  const queue = [], fill = () => { for (const m of order) for (const k of keysFor(m)) if ((resting.get(k + "|" + m) || 0) <= Date.now()) queue.push([k, m]); };
  fill();
  // Only when every model is out for a long time is the free quota really finished.
  const spent = () => order.every((m) => keysFor(m).every((k) => (resting.get(k + "|" + m) || 0) > Date.now() + 600000));
  if (spent()) throw new AiError("quota");
  return new Promise((resolve, reject) => {
    const running = new Set(); let over = false, timer = null, rounds = 0; const kinds = [];
    const finish = (f, v) => { if (over) return; over = true; clearTimeout(timer); clearTimeout(limit); clearTimeout(slow); running.forEach((c) => c.abort()); f(v); };
    const limit = setTimeout(() => finish(reject, new AiError(navigator.onLine === false || (kinds.length && kinds.every((k) => k === "offline")) ? "offline" : "busy")), LIMIT_MS);
    const slow = setTimeout(() => onSlow(), SLOW_MS);
    const start = () => {
      clearTimeout(timer);
      if (over) return;
      if (!queue.length) {
        if (running.size) {               // still waiting: a hung request must not block the rest, so keep trying beside it
          if (running.size < 4 && rounds++ < 12) timer = setTimeout(() => { fill(); start(); }, HEDGE_MS);
          return;
        }
        // Overload spikes and per-minute limits are short: wait for the first model to be free again, until the time limit.
        if (!kinds.includes("badkey") && !spent() && rounds++ < 12) {
          const next = Math.min(...order.flatMap((m) => keysFor(m).map((k) => resting.get(k + "|" + m) || 0)));
          timer = setTimeout(() => { fill(); start(); }, Math.max(1500, next - Date.now() + 50));
          return;
        }
        finish(reject, new AiError(kinds.includes("badkey") ? "badkey" : spent() ? "quota" : kinds.includes("busy") ? "busy" : "offline"));
        return;
      }
      const [k, m] = queue.shift();
      if ((resting.get(k + "|" + m) || 0) > Date.now()) return start();
      const ctl = new AbortController();
      running.add(ctl);
      once(k, m, parts, schema, ctl.signal, careful).then((v) => finish(resolve, v), (e) => {
        running.delete(ctl);
        if (over) return;
        kinds.push(e.kind || "offline");
        start();
      });
      timer = setTimeout(start, careful ? HEDGE_MS * 2.2 : HEDGE_MS);
    };
    start();
  });
}

const sound = (wav) => ({ inline_data: { mime_type: "audio/wav", data: wav } });
const img = (b64) => ({ inline_data: { mime_type: "image/jpeg", data: b64 } });
export const readPhoto = (photo) => ask(ORDER.read, [img(photo), { text: READ_PROMPT }], READ_SCHEMA);
export const confirmDisplay = (crop, order = ORDER.confirm) => ask(order, [img(crop), { text: CONFIRM_PROMPT }], CONFIRM_SCHEMA, true);

export const locateButtons = (crop, set, roles, family) => ask(ORDER.confirm, [img(crop), { text: locatePrompt(set, roles, family) }], locateSchema(roles));

export function understand({ wav, text, question }) {
  const parts = [{ text: UNDERSTAND_PROMPT + (question ? `\nEzra had just said to them: "${question}"` : "") }];
  parts.push(wav ? sound(wav) : { text: `They said, as written by the phone, perhaps with mistakes: "${text}"` });
  return ask(wav ? ORDER.understand : ORDER.written, parts, UNDERSTAND_SCHEMA);
}
export const heardReady = (wav) => ask(ORDER.ready, [{ text: READY_PROMPT }, sound(wav)], READY_SCHEMA);

export function plan(photo, goal, trail, set, brand) {
  const past = trail.length ? "Earlier presses, oldest first:\n" + trail.slice(-8).join("\n") : "This is the first photo.";
  return ask(ORDER.plan, [img(photo), { text: `${PLAN_PROMPT}\n\n${contextFor(set, { brand, query: goal })}\n\nThe user's goal: "${goal}"\n${past}` }], PLAN_SCHEMA);
}

// ---------- connecting the backup: one sign-in page, no key to copy ----------
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function backupSignIn(returnTo) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return { verifier, url: `https://openrouter.ai/auth?callback_url=${encodeURIComponent(returnTo)}&code_challenge=${challenge}&code_challenge_method=S256` };
}
export async function backupKey(code, verifier) {
  const r = await window.fetch(OPENROUTER + "auth/keys", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }) });
  if (!r.ok) throw new AiError("backup");
  return (await r.json()).key;
}

// Is there internet, does this network let us reach Google, and does the key work?
export async function checkConnection() {
  if (!keys.google.length) return "nokey";
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await window.fetch(GOOGLE.slice(0, -1) + "?pageSize=1", { headers: { "x-goog-api-key": keys.google[0] }, signal: ctl.signal });
    return r.ok ? "ok" : [400, 401, 403].includes(r.status) ? "badkey" : "busy";
  } catch (_) { return "offline"; } finally { clearTimeout(t); }
}
