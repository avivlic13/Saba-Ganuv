// Talks to Google's free Gemini API straight from the phone. No server in between.
import { MODE } from "./logic.js";

const API = "https://generativelanguage.googleapis.com/v1beta/models/";
// Order matters: measured on test photos, see README. Each model has its own free quota.
const FAST = "gemini-3.1-flash-lite", SECOND = "gemini-robotics-er-2-preview", THIRD = "gemini-3-flash-preview",
  STRONG = "gemini-4-hydrogen", SPARE = "gemini-3.5-flash-lite";
// FAST appears twice: when Google is loaded, a second try often answers before the first one.
export const ORDER = {
  read: [FAST, SECOND, FAST, THIRD, STRONG, SPARE],
  confirm: [FAST, SECOND, FAST, THIRD, STRONG],
  third: [STRONG, SECOND, THIRD],
  understand: [FAST, SECOND, FAST, THIRD, STRONG, SPARE],
  plan: [SECOND, STRONG, THIRD, FAST, FAST],
};
const HEDGE_MS = 2800, LIMIT_MS = 25000;

export class AiError extends Error { constructor(kind) { super(kind); this.kind = kind; } }

const str = (...e) => (e.length ? { type: "STRING", enum: e } : { type: "STRING" });
const box = { type: "ARRAY", items: { type: "INTEGER" } };
const obj = (properties, optional = []) => ({ type: "OBJECT", properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) });
const maybe = (t) => ({ ...t, nullable: true });

// ---------- 1. read the photo, without knowing what the user wants ----------
export const READ_PROMPT = `You read photos of home devices. Report ONLY what is visible in this photo. You are not told what the user wants, so do not guess.
LCD displays often show every symbol faintly all the time. Only symbols that are clearly DARK (as dark as the digits) are active. Compare the darkness of all the mode symbols with each other before you answer. If you cannot tell, answer "unclear".
Mode symbols: snowflake = cool, sun = heat, drop = dry, fan blades = fan, letter A or circle of arrows = auto. If the digits are not dark either, the unit is off.
"temperature" is the large set temperature, not the clock and not a timer.
"visible_problem": only if the photo itself shows one, else "none".
Return JSON. Boxes are [ymin, xmin, ymax, xmax], 0-1000. Give the box of the physical button itself, not its label.`;
export const READ_SCHEMA = obj({
  device: str("ac_remote", "ac_wall_panel", "ac_unit", "tv_screen", "tv_remote", "other", "none"),
  sharp: { type: "BOOLEAN" },
  display_box: box,
  mode_evidence: str(),
  mode: str("cool", "heat", "dry", "fan", "auto", "off", "unclear"),
  temperature: maybe({ type: "INTEGER" }),
  visible_problem: str("none", "tv_no_signal", "tv_no_internet", "low_battery", "error_code"),
  buttons: { type: "ARRAY", items: obj({
    role: str("temp_up", "temp_down", "mode", "power", "up", "down", "left", "right", "ok", "back", "home", "input", "menu", "settings",
      "volume_up", "volume_down", "mute", "subtitles", "other"),
    printed: str(), box }) },
});

const CONFIRM_PROMPT = `This is the display of an air conditioner controller, enlarged. ` + READ_PROMPT.split("\n").slice(1, 4).join("\n") + "\nReturn JSON.";
const CONFIRM_SCHEMA = obj({ mode_evidence: str(), mode: READ_SCHEMA.properties.mode, temperature: READ_SCHEMA.properties.temperature });

// ---------- 2. understand what the user said ----------
const PROBLEM_IDS = ["ac_not_cooling", "ac_not_heating", "ac_wont_start", "ac_leak", "ac_noise_smell", "remote_dead", "tv_no_signal", "tv_no_sound", "tv_wont_start", "tv_no_internet"];
const UNDERSTAND_PROMPT = `An older adult in Israel is talking to Ezra, a helper for home devices (air conditioner, television and others). They speak everyday Hebrew, sometimes Russian, Arabic or English, sometimes with pauses, corrections or background noise.
Listen to the recording and work out what they want. If they correct themselves, the last thing they said counts.
"heard": exactly what they said, in the language they spoke. Empty if there is no clear speech. Never invent words.
"kind":
- "ac": they want to change the air conditioner.
- "problem": something is broken or not working. Set "problem".
- "screen": they want something on a television, or on another device.
- "thanks": they only thank Ezra or say goodbye.
- "yes" / "no": they only answer yes or no.
- "unclear": you did not understand.
For "ac": fill only what they asked for. "power" on/off. "mode": קור, קירור, מיזוג, פתית = cool. חום, חימום = heat. "temp": the degrees they named. "feel": "colder" when they say things like "קר יותר", "חם לי", "תוריד מעלות" and name no number and no mode. "warmer" for "חם יותר", "קר לי", "תעלה מעלות".
"אני רוצה קר" or "תשים על קור" means mode cool. A number together with a mode means both. "תדליק מזגן" is power on.
"המזגן לא מקרר" is a problem (ac_not_cooling), not a request to change the mode.
"goal_he": the goal in simple Hebrew, a few words, Hebrew letters only.`;
const UNDERSTAND_SCHEMA = obj({
  heard: str(), kind: str("ac", "problem", "screen", "thanks", "yes", "no", "unclear"),
  power: maybe(str("on", "off")), mode: maybe(str(...Object.keys(MODE))), temp: maybe({ type: "INTEGER" }),
  feel: maybe(str("colder", "warmer")), problem: maybe(str(...PROBLEM_IDS, "other")), goal_he: str(),
}, ["power", "mode", "temp", "feel", "problem"]);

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
    "volume_up", "volume_down", "mute", "subtitles"),
  box, say_he: str(),
});

// ---------- calling Gemini ----------
let keys = [];
const resting = new Map();        // "key|model" -> time it can be used again
export function setKeys(list) { keys = list; resting.clear(); }

function midnightPacific() {      // the free daily quota renews at midnight in California
  const p = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const m = new Date(p); m.setHours(24, 0, 0, 0);
  return Date.now() + (m - p);
}

async function once(key, model, parts, schema, signal) {
  const generationConfig = { responseMimeType: "application/json", responseSchema: schema, temperature: 0,
    thinkingConfig: { thinkingLevel: model === FAST || model === SPARE ? "minimal" : "low" } };
  const r = await fetch(API + model + ":generateContent", { method: "POST", signal,
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }) });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    const slot = key + "|" + model;
    if (r.status === 429) { resting.set(slot, /PerDay/i.test(text) ? midnightPacific() : Date.now() + 60000); throw new AiError("quota"); }
    if (r.status === 404) { resting.set(slot, Infinity); throw new AiError("busy"); }
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /API.?KEY/i.test(text))) throw new AiError("badkey");
    if (r.status === 503 || r.status === 500) resting.set(slot, Date.now() + 8000);
    throw new AiError("busy");
  }
  const d = await r.json();
  const text = (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  try { return JSON.parse(text); } catch (_) { throw new AiError("busy"); }
}

// Start with the first model. If it fails, move on at once. If it is only slow,
// start the next one beside it and take whichever answers first.
export async function ask(order, parts, schema) {
  if (!keys.length) throw new AiError("nokey");
  const queue = [], fill = () => { for (const m of order) for (const k of keys) if ((resting.get(k + "|" + m) || 0) <= Date.now()) queue.push([k, m]); };
  fill();
  if (!queue.length) throw new AiError([...resting.values()].some((t) => t < Date.now() + 90000) ? "busy" : "quota");
  return new Promise((resolve, reject) => {
    const running = new Set(); let over = false, timer = null, secondRound = false; const kinds = [];
    const finish = (f, v) => { if (over) return; over = true; clearTimeout(timer); clearTimeout(limit); running.forEach((c) => c.abort()); f(v); };
    const limit = setTimeout(() => finish(reject, new AiError(navigator.onLine === false ? "offline" : "slow")), LIMIT_MS);
    const start = () => {
      clearTimeout(timer);
      if (over) return;
      if (!queue.length) {
        if (running.size) return;
        // Everything was overloaded: these spikes are short, so wait a moment and go round once more.
        if (!secondRound && kinds.includes("busy")) { secondRound = true; timer = setTimeout(() => { for (const [s, t] of resting) if (t < Date.now() + 8000) resting.delete(s); fill(); start(); }, 3000); return; }
        finish(reject, new AiError(["badkey", "quota", "busy", "offline"].find((k) => kinds.includes(k)) || "busy"));
        return;
      }
      const [k, m] = queue.shift();
      if ((resting.get(k + "|" + m) || 0) > Date.now()) return start();
      const ctl = new AbortController();
      running.add(ctl);
      once(k, m, parts, schema, ctl.signal).then((v) => finish(resolve, v), (e) => {
        running.delete(ctl);
        if (over) return;
        kinds.push(e.kind || "offline");
        start();
      });
      timer = setTimeout(start, HEDGE_MS);
    };
    start();
  });
}

const img = (b64) => ({ inline_data: { mime_type: "image/jpeg", data: b64 } });
export const readPhoto = (photo) => ask(ORDER.read, [img(photo), { text: READ_PROMPT }], READ_SCHEMA);
export const confirmDisplay = (crop, order = ORDER.confirm) => ask(order, [img(crop), { text: CONFIRM_PROMPT }], CONFIRM_SCHEMA);

export function understand({ wav, text, question }) {
  const parts = [{ text: UNDERSTAND_PROMPT + (question ? `\nEzra had just said to them: "${question}"` : "") }];
  parts.push(wav ? { inline_data: { mime_type: "audio/wav", data: wav } } : { text: `They typed: "${text}"` });
  return ask(ORDER.understand, parts, UNDERSTAND_SCHEMA);
}

export function plan(photo, goal, trail) {
  const past = trail.length ? "Earlier presses, oldest first:\n" + trail.slice(-8).join("\n") : "This is the first photo.";
  return ask(ORDER.plan, [img(photo), { text: `${PLAN_PROMPT}\n\nThe user's goal: "${goal}"\n${past}` }], PLAN_SCHEMA);
}

// Is there internet, does this network let us reach Google, and does the key work?
export async function checkConnection() {
  if (!keys.length) return "nokey";
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(API.slice(0, -1) + "?pageSize=1", { headers: { "x-goog-api-key": keys[0] }, signal: ctl.signal });
    return r.ok ? "ok" : [400, 401, 403].includes(r.status) ? "badkey" : "busy";
  } catch (_) { return "offline"; } finally { clearTimeout(t); }
}
