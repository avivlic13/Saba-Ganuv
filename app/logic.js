// Ezra's decisions and Hebrew sentences. Pure functions: no camera, no network.
// The AI only reads the photo and works out what the user asked for.
// Which button to press, and how to say it in Hebrew, is decided here.

export const MODE = {
  cool: { name: "קירור", sign: "פתית שלג", word: "Cool" },
  heat: { name: "חימום", sign: "שמש", word: "Heat" },
  dry: { name: "ייבוש", sign: "טיפה", word: "Dry" },
  fan: { name: "אוורור", sign: "מאוורר", word: "Fan" },
  auto: { name: "מצב אוטומטי", sign: "האות איי", word: "Auto" },
};
// Some controllers write the mode as a word and have no sun or snowflake.
const MODE_WORDS = [
  ["heat", /\b(heat(ing)?|hot|warm)\b|חימום|חום/i], ["cool", /\b(cool(ing)?|cold)\b|קירור|קור/i], ["dry", /\b(dry|dehumidify)\b|ייבוש|יבוש/i],
  ["fan", /\b(fan|vent(ilation)?)\b|אוורור|מאוורר/i], ["auto", /\bauto\b|אוטו/i],
];
export const wordMode = (text) => MODE_WORDS.find(([, re]) => re.test(text || ""))?.[0] || null;
// The written word is stronger than a guess about symbols. Only the word auto can also belong to the fan speed.
export function withWord(r) {
  const m = wordMode(r.mode_text);
  return !m || r.mode === m || (m === "auto" && MODE[r.mode]) ? r : { ...r, mode: m };
}
// What the user will see on the display when the mode is right: a word in the same style, or a symbol.
// Remotes with symbols also write the word AUTO, so after that word it can be either one.
export const eitherSign = (r) => wordMode(r?.mode_text) === "auto" || !known(r);
export function targetWord(mode, r) {
  const t = r?.mode_text || "";
  if (!wordMode(t)) return "";
  if (/[\u05d0-\u05ea]/.test(t)) return MODE[mode].name;
  return t === t.toUpperCase() ? MODE[mode].word.toUpperCase() : MODE[mode].word;
}

// Hebrew name of every button Ezra may ask for.
export const BUTTON = {
  temp_up: "כפתור העלאת הטמפרטורה",
  temp_down: "כפתור הורדת הטמפרטורה",
  mode: "כפתור המצב",
  power: "כפתור ההפעלה",
  up: "החץ למעלה",
  down: "החץ למטה",
  left: "החץ שמאלה",
  right: "החץ ימינה",
  ok: "כפתור האישור, באמצע בין החיצים",
  back: "כפתור החזרה, עם חץ מעוגל",
  home: "כפתור הבית, עם ציור של בית",
  input: "כפתור המקור, שמחליף בין הממיר לטלוויזיה",
  menu: "כפתור התפריט",
  settings: "כפתור ההגדרות, עם ציור של גלגל שיניים",
  channel_up: "כפתור הערוץ הבא",
  channel_down: "כפתור הערוץ הקודם",
  volume_up: "כפתור הגברת הקול",
  volume_down: "כפתור הנמכת הקול",
  mute: "כפתור ההשתקה",
  subtitles: "כפתור הכתוביות",
};

// One button on the television remote does it. ask = how to check with the user; plan = the goal if it did not help.
export const TV_ACTION = {
  volume_up: { how: "לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד שהקול חזק מספיק.", ask: "האם שומעים טוב?", problem: "tv_no_sound" },
  volume_down: { how: "לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד שהקול שקט מספיק.", ask: "האם הקול בסדר עכשיו?", goal: "להנמיך את הקול" },
  mute: { ask: "האם זה עזר?", problem: "tv_no_sound" },
  channel_up: { ask: "האם הערוץ התחלף?", goal: "לעבור לערוץ הבא" },
  channel_down: { ask: "האם הערוץ התחלף?", goal: "לעבור לערוץ הקודם" },
  power: { ask: "האם זה עבד?", problem: "tv_wont_start" },
  input: { ask: "האם רואים עכשיו את מה שרציתם?", goal: "לעבור למקור של הממיר" },
};
export const tvSentence = (action, place) => `${TV_ACTION[action].how || `לחצו פעם אחת על הכפתור המסומן בתמונה. זה ${BUTTON[action]}.`}${place ? ` הוא ${place}.` : ""}`;

const TEMP_MIN = 16, TEMP_MAX = 30;
export const clampTemp = (n) => Math.min(TEMP_MAX, Math.max(TEMP_MIN, Math.round(n)));

// ---------- boxes ----------
export function goodBox(b) {
  return Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) &&
    b[2] - b[0] >= 5 && b[3] - b[1] >= 5;
}

// Where the button is on the remote, in words. Colours are never used:
// on many remotes all the buttons have the same one.
export function whereOnRemote(box, all, body = null) {
  const boxes = goodBox(body) ? [body] : all.filter(goodBox);
  if (!goodBox(box) || (!goodBox(body) && boxes.length < 3)) return "";
  const top = Math.min(...boxes.map((b) => b[0])), bottom = Math.max(...boxes.map((b) => b[2]));
  const left = Math.min(...boxes.map((b) => b[1])), right = Math.max(...boxes.map((b) => b[3]));
  const y = ((box[0] + box[2]) / 2 - top) / (bottom - top || 1);
  const x = ((box[1] + box[3]) / 2 - left) / (right - left || 1);
  const v = y < 0.36 ? "בחלק העליון" : y > 0.7 ? "בחלק התחתון" : "באמצע השלט";
  const h = x < 0.36 ? "בצד שמאל" : x > 0.64 ? "בצד ימין" : "";
  if (v === "באמצע השלט") return h ? `${v}, ${h}` : v;
  return h ? `${v} של השלט, ${h}` : `${v} של השלט`;
}

// Is there really a controller in the photo? Only then may the photo be frozen and shown.
export function hasController(r, kinds = ["ac_remote", "ac_wall_panel"]) {
  if (!kinds.includes(r?.device)) return false;
  const [y0, x0, y1, x1] = goodBox(r.device_box) ? r.device_box : [0, 0, 0, 0];
  const large = (y1 - y0) * (x1 - x0) > 15000;                    // at least 1.5% of the picture
  return large && (goodBox(r.display_box) || (r.buttons || []).filter((b) => goodBox(b.box)).length >= 2);
}

export function findButton(reading, role) {
  const same = { temp_up: ["temp_up", "up"], temp_down: ["temp_down", "down"] }[role] || [role];
  for (const r of same) { const b = (reading.buttons || []).find((x) => x.role === r && goodBox(x.box)); if (b) return b; }
  return null;
}

// A bar that is pushed up or down: the mark goes round both halves.
export function wholeBar(reading, name) {
  const a = findButton(reading, name + "_up"), b = findButton(reading, name + "_down");
  if (!a || !b) return a || b;
  // The two bars are side by side. If the halves are not in one line, one of them is on the other bar: volume is the left one.
  const mid = (x) => (x.box[1] + x.box[3]) / 2;
  if (Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]) < (a.box[3] - a.box[1]) / 2) return (name === "volume") === (mid(a) < mid(b)) ? a : b;
  return { role: name, box: [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(a.box[i], b.box[i])) };
}

// Puts the second, enlarged look at the buttons together with the first one.
// `area` is the part of the photo that was enlarged, 0-1000: [ymin, xmin, ymax, xmax].
export function mergeButtons(first, located, area, asked = ["mode", "power", "temp_up", "temp_down", "up", "down"]) {
  const roles = new Set(asked), h = (area[2] - area[0]) / 1000, w = (area[3] - area[1]) / 1000;
  const out = [];
  for (const b of located || []) {
    if (!goodBox(b.box) || out.some((x) => x.role === b.role)) continue;
    if (b.role === "mode" && /fan|מאוורר/i.test(b.printed || "")) continue;
    let box = [area[0] + b.box[0] * h, area[1] + b.box[1] * w, area[0] + b.box[2] * h, area[1] + b.box[3] * w];
    // Arrows on a ring have no edge of their own, so keep both looks at them.
    const old = findButton({ buttons: first }, b.role);
    if (old && /[\^v∧∨˄˅▲▼]|arrow/i.test(b.printed || "") && Math.abs(old.box[0] - box[0]) < 60 && Math.abs(old.box[1] - box[1]) < 60)
      box = box.map((n, i) => (i < 2 ? Math.min : Math.max)(n, old.box[i]));
    out.push({ role: b.role, printed: b.printed, box });
  }
  // One long button for both directions, returned twice whole: use its halves.
  for (const pair of ["temp", "volume", "channel"]) {
    const up = out.find((b) => b.role === pair + "_up"), down = out.find((b) => b.role === pair + "_down");
    if (up && down && Math.abs(up.box[0] - down.box[0]) < 8 && Math.abs(up.box[2] - down.box[2]) < 8 && Math.abs(up.box[1] - down.box[1]) < 8) {
      const mid = (up.box[0] + up.box[2]) / 2;
      up.box = [up.box[0], up.box[1], mid, up.box[3]]; down.box = [mid, down.box[1], down.box[2], down.box[3]];
    }
  }
  const keep = first.filter((b) => !roles.has(b.role));
  // The enlarged look decides: a button it does not find is not marked.
  return out.length ? [...out, ...keep] : first;
}

// ---------- Hebrew safety net for the few sentences the AI writes itself ----------
const WORDS = [
  [/\b(ok|enter|select)\b/gi, "אישור"], [/\bhome\b/gi, "בית"], [/\bback\b/gi, "חזרה"],
  [/\bsettings?\b/gi, "הגדרות"], [/\bmenu\b/gi, "תפריט"], [/\bmode\b/gi, "מצב"], [/\bpower\b/gi, "הפעלה"],
  [/\b(input|source)\b/gi, "מקור"], [/\bbuttons?\b/gi, "כפתור"], [/\bremote\b/gi, "שלט"],
  [/\b(tv|television)\b/gi, "טלוויזיה"], [/\bnetflix\b/gi, "נטפליקס"], [/\byoutube\b/gi, "יוטיוב"],
  [/\bwi-?fi\b/gi, "אינטרנט אלחוטי"], [/\bhdmi\b/gi, "כבל המסך"], [/\bsubtitles?\b/gi, "כתוביות"],
  [/\bheat\b/gi, "חימום"], [/\bcool\b/gi, "קירור"], [/\bfan\b/gi, "מאוורר"], [/\bauto\b/gi, "אוטומטי"],
];
const COLOURS = /\s*(?:בצבע\s+)?\sה?(?:כחול|אדום|ירוק|צהוב|לבן|שחור|אפור|כתום|סגול|ורוד)(?:ה|ים|ות)?(?=[\s.,!?]|$)/g;

// Some models add vowel points, which are harder to read on screen.
export const noVowels = (t) => String(t || "").replace(/[\u0591-\u05c7]/g, "");

export function cleanHebrew(text) {
  let s = noVowels(text);
  if ((s.match(/[A-Za-z]/g) || []).length > (s.match(/[\u05d0-\u05ea]/g) || []).length) return "";   // an English answer
  for (const [re, he] of WORDS) s = s.replace(re, he);
  s = s.replace(COLOURS, "");
  s = s.replace(/[A-Za-z][A-Za-z0-9'’&+./-]*/g, "");             // any English left is dropped
  s = s.replace(/[(\[][^\u05d0-\u05ea\d]*[)\]]/g, "").replace(/(["“”'׳״])\s*(["“”'׳״])/g, "").replace(/\s+([.,!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
  return /[\u05d0-\u05ea]/.test(s) ? s : "";
}

// ---------- air conditioner ----------
// goal: { power: "on"|"off"|null, mode, temp, feel: "colder"|"warmer"|null }
// Is the reading good enough for this request? A temperature request does not need the mode.
export function acReadable(r, goal) {
  if (r.mode === "off") return true;
  if (goal.mode || goal.power === "off") return true;                      // an unknown mode is handled by asking the user to look
  if (Number.isFinite(goal.temp) || goal.feel) return Number.isFinite(r.temperature) || ["fan", "dry"].includes(r.mode);
  return known(r) || Number.isFinite(r.temperature);
}
export const known = (r) => r.mode === "off" || !!MODE[r.mode];

export function describeAc(r) {
  if (r.mode === "off") return "המזגן כבוי";
  if (!known(r)) return Number.isFinite(r.temperature) ? `על השלט כתוב ${r.temperature} מעלות` : "המזגן דולק";
  const t = Number.isFinite(r.temperature) ? `, על ${r.temperature} מעלות` : "";
  return `המזגן על ${MODE[r.mode].name}${t}`;
}

// Turn "colder"/"warmer" into a number once the display is known. May need one question.
export function settleGoal(goal, r) {
  const g = { ...goal };
  // Fan and dry often show no temperature, so a number needs a mode that has one.
  if (Number.isFinite(g.temp) && !g.mode && !Number.isFinite(r.temperature) && (r.mode === "fan" || r.mode === "dry")) {
    return { goal: g, ask: { say: `${describeAc(r)}. מה תרצו?`,
      choices: ["cool", "heat"].map((m) => ({ label: MODE[m].name, goal: { ...g, feel: null, mode: m } })) } };
  }
  if (!g.feel || g.mode || Number.isFinite(g.temp) || g.power === "off" || r.mode === "off") {
    if (g.feel && !g.mode && r.mode === "off") g.mode = g.feel === "colder" ? "cool" : "heat";
    if (g.feel) g.feel = null;
    return { goal: g };
  }
  const colder = g.feel === "colder", wrong = colder ? "heat" : "cool", right = colder ? "cool" : "heat";
  if (r.mode === wrong) {
    return { goal: g, ask: {
      say: `${describeAc(r)}. מה תרצו לעשות?`,
      choices: [
        { label: `להעביר ל${MODE[right].name}`, goal: { ...g, feel: null, mode: right } },
        { label: colder ? "רק להוריד מעלות" : "רק להעלות מעלות",
          goal: { ...g, feel: null, temp: clampTemp((r.temperature ?? 24) + (colder ? -2 : 2)) } },
      ] } };
  }
  g.feel = null;
  if (Number.isFinite(r.temperature)) g.temp = clampTemp(r.temperature + (colder ? -2 : 2));
  else if (r.mode !== right) g.mode = right;
  return { goal: g };
}

// The next thing to do, from what the display shows and what the user wants.
// Returns { done } or { role, until: {mode}|{temp}|{power}, why }.
export function nextAc(goal, r) {
  if (goal.power === "off") return r.mode === "off" ? { done: true } : { role: "power", until: { power: "off" } };
  if (r.mode === "off") return { role: "power", until: { power: "on" } };
  if (goal.mode && r.mode !== goal.mode) return { role: "mode", until: { mode: goal.mode }, look: !known(r) };
  if (Number.isFinite(goal.temp) && Number.isFinite(r.temperature)) {
    const want = clampTemp(goal.temp);
    if (r.temperature < want) return { role: "temp_up", until: { temp: want } };
    if (r.temperature > want) return { role: "temp_down", until: { temp: want } };
  }
  if (Number.isFinite(goal.temp) && !Number.isFinite(r.temperature)) return { unreadable: true };
  return { done: true };
}

// Two or three separate readings of the same display. For the mode and for the
// temperature, only a value that two readings agree on counts.
export function agree(readings) {
  const twice = (vals) => vals.find((v, i) => vals.indexOf(v) !== i);
  const mode = twice(readings.map((r) => r.mode).filter((m) => m && m !== "unclear"));
  const temperature = twice(readings.map((r) => r.temperature).filter((t) => t >= 10 && t <= 35));
  return { mode: mode || "unclear", temperature: temperature ?? null };
}

export function pressSentence(step, place) {
  const at = place ? ` הוא ${place}.` : "";
  const u = step.until || {}, wait = "לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד";
  // The word itself is shown on the screen, because it may be in English. The voice says what it means.
  if (u.mode && step.either && !step.look) return `${wait} שמופיע על השלט סימן של ${MODE[u.mode].sign}, או המילה שמופיעה כאן בטלפון.${at}`;
  if (u.mode && step.word && !step.look) return `${wait} שעל השלט כתובה המילה שמופיעה כאן בטלפון. פירוש המילה: ${MODE[u.mode].name}.${at}`;
  if (u.mode && step.look) return `הסתכלו על המסך של השלט. אם אין שם סימן של ${MODE[u.mode].sign}, או את המילה שמופיעה כאן בטלפון, לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד שזה מופיע.${at}`;
  if (u.mode) return `לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד שמופיע על השלט סימן של ${MODE[u.mode].sign}.${at}`;
  if (u.temp) return `לחצו על הכפתור המסומן בתמונה, לחיצה ועוד לחיצה, עד שכתוב על השלט ${u.temp}.${at}`;
  return `לחצו פעם אחת על הכפתור המסומן בתמונה. זה ${BUTTON[step.role]}.${at}`;
}

export const sameDisplay = (a, b) => !!a && !!b && a.mode === b.mode && a.temperature === b.temperature;

export function acDoneSentence(goal, r) {
  return goal.power === "off" ? "המזגן כבוי. סיימנו!" : `${describeAc(r)}. סיימנו!`;
}

// ---------- common problems ----------
// check: "ac_cool"/"ac_heat" = first look at the display and fix a wrong setting.
export const PROBLEMS = {
  ac_not_cooling: { check: "ac_cool", steps: [
    "סגרו את החלונות והדלתות, וחכו עשר דקות. האם יוצא עכשיו אוויר קר?",
    "ייתכן שהמסנן של המזגן מלא באבק. בקשו מבן משפחה לנקות אותו. האם זה עזר?"], end: "כדאי להזמין טכנאי מזגנים. ייתכן שחסר גז, וזה תיקון שרק טכנאי עושה." },
  ac_not_heating: { check: "ac_heat", steps: [
    "בחימום לוקח למזגן כמה דקות להתחיל. חכו חמש דקות. האם יוצא עכשיו אוויר חם?",
    "סגרו את החלונות והדלתות, וחכו עוד עשר דקות. האם נעשה חם יותר?"], end: "כדאי להזמין טכנאי מזגנים." },
  ac_wont_start: { steps: [
    "כוונו את השלט ישר אל המזגן, מקרוב, ולחצו פעם אחת על כפתור ההפעלה. האם המזגן נדלק?",
    "החליפו את הסוללות בשלט, ולחצו שוב על כפתור ההפעלה. האם המזגן נדלק?",
    "בדקו בארון החשמל אם אחד המתגים ירד. אל תיגעו אם הארון רטוב או אם יש ריח שרוף. האם המזגן נדלק?"], end: "כדאי להזמין טכנאי מזגנים." },
  ac_leak: { steps: [], end: "כבו את המזגן, והניחו כלי מתחת למים. אל תפתחו את המזגן ואל תיגעו בחוטים. כדאי להזמין טכנאי מזגנים." },
  ac_noise_smell: { steps: [], end: "כבו את המזגן. אם יש ריח שרוף, הורידו גם את המתג שלו בארון החשמל. אל תפתחו את המזגן. כדאי להזמין טכנאי מזגנים." },
  remote_dead: { steps: [
    "החליפו את הסוללות בשלט. שימו לב לסימני הפלוס והמינוס. האם השלט עובד עכשיו?",
    "כוונו את השלט ישר אל המכשיר, ובדקו ששום דבר לא מסתיר. האם זה עובד עכשיו?"], end: "נראה שהשלט התקלקל. אפשר לקנות שלט מתאים בחנות לחשמל. קחו איתכם את השלט הישן." },
  tv_no_signal: { steps: [
    "בדקו שהממיר דולק. זו הקופסה הקטנה ליד הטלוויזיה. האם חזרה התמונה?",
    "בשלט של הטלוויזיה, לחצו על כפתור המקור, ובחרו מקור אחר. האם חזרה התמונה?",
    "נתקו את הממיר מהחשמל, חכו חצי דקה, וחברו אותו שוב. חכו כמה דקות. האם חזרה התמונה?"], end: "כדאי להתקשר לחברת הטלוויזיה שלכם. המספר מופיע על החשבונית." },
  tv_no_sound: { steps: [
    "לחצו כמה פעמים על כפתור הגברת הקול בשלט. האם שומעים עכשיו?",
    "לחצו פעם אחת על כפתור ההשתקה, עם ציור של רמקול. האם שומעים עכשיו?",
    "כבו את הטלוויזיה, חכו רגע, והדליקו אותה שוב. האם שומעים עכשיו?"], end: "בקשו מבן משפחה לבדוק את הכבלים של הטלוויזיה ושל הרמקולים." },
  tv_wont_start: { steps: [
    "בדקו שהתקע של הטלוויזיה מחובר היטב לחשמל. האם הטלוויזיה נדלקת?",
    "החליפו את הסוללות בשלט, ולחצו על כפתור ההפעלה. האם הטלוויזיה נדלקת?",
    "לחצו על כפתור ההפעלה שעל הטלוויזיה עצמה. הוא בדרך כלל למטה או מאחור. האם היא נדלקת?"], end: "כדאי להזמין טכנאי טלוויזיות." },
  tv_no_internet: { steps: [
    "נתקו את הנתב מהחשמל, זו הקופסה של האינטרנט. חכו חצי דקה וחברו שוב. אחרי שלוש דקות, האם זה עובד?",
    "כבו את הטלוויזיה, חכו רגע, והדליקו אותה שוב. האם זה עובד עכשיו?"], end: "כדאי להתקשר לחברת האינטרנט שלכם. המספר מופיע על החשבונית." },
};

export function problemStep(id, i) {
  const p = PROBLEMS[id];
  if (!p) return null;
  return i < p.steps.length ? { say: p.steps[i], last: false } : { say: p.end, last: true };
}
