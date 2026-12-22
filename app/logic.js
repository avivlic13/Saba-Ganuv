// Ezra's decisions and Hebrew sentences. Pure functions: no camera, no network.
// The AI only reads the photo and works out what the user asked for.
// Which button to press, and how to say it in Hebrew, is decided here.

export const MODE = {
  cool: { name: "קירור", sign: "פתית שלג" },
  heat: { name: "חימום", sign: "שמש" },
  dry: { name: "ייבוש", sign: "טיפה" },
  fan: { name: "אוורור", sign: "מאוורר" },
  auto: { name: "מצב אוטומטי", sign: "האות איי" },
};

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
  volume_up: "כפתור הגברת הקול",
  volume_down: "כפתור הנמכת הקול",
  mute: "כפתור ההשתקה",
  subtitles: "כפתור הכתוביות",
};

const TEMP_MIN = 16, TEMP_MAX = 30;
export const clampTemp = (n) => Math.min(TEMP_MAX, Math.max(TEMP_MIN, Math.round(n)));

// ---------- boxes ----------
export function goodBox(b) {
  return Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) &&
    b[2] - b[0] >= 5 && b[3] - b[1] >= 5;
}

// Where the button is on the remote, in words. Colours are never used:
// on many remotes all the buttons have the same one.
export function whereOnRemote(box, all) {
  const boxes = all.filter(goodBox);
  if (!goodBox(box) || boxes.length < 3) return "";
  const top = Math.min(...boxes.map((b) => b[0])), bottom = Math.max(...boxes.map((b) => b[2]));
  const left = Math.min(...boxes.map((b) => b[1])), right = Math.max(...boxes.map((b) => b[3]));
  const y = ((box[0] + box[2]) / 2 - top) / (bottom - top || 1);
  const x = ((box[1] + box[3]) / 2 - left) / (right - left || 1);
  const v = y < 0.36 ? "בחלק העליון" : y > 0.7 ? "בחלק התחתון" : "באמצע השלט";
  const h = x < 0.36 ? "בצד שמאל" : x > 0.64 ? "בצד ימין" : "";
  if (v === "באמצע השלט") return h ? `${v}, ${h}` : v;
  return h ? `${v} של השלט, ${h}` : `${v} של השלט`;
}

export function findButton(reading, role) {
  const hits = (reading.buttons || []).filter((b) => b.role === role && goodBox(b.box));
  return hits[0] || null;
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
export function acReadable(r) {
  return r.sharp !== false && r.mode !== "unclear" && (r.mode === "off" || Number.isFinite(r.temperature) || r.mode === "fan" || r.mode === "dry");
}

export function describeAc(r) {
  if (r.mode === "off") return "המזגן כבוי";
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
  else g.mode = right;
  return { goal: g };
}

// The next thing to do, from what the display shows and what the user wants.
// Returns { done } or { role, until: {mode}|{temp}|{power}, why }.
export function nextAc(goal, r) {
  if (goal.power === "off") return r.mode === "off" ? { done: true } : { role: "power", until: { power: "off" } };
  if (r.mode === "off") return { role: "power", until: { power: "on" } };
  if (goal.mode && r.mode !== goal.mode) return { role: "mode", until: { mode: goal.mode } };
  if (Number.isFinite(goal.temp) && Number.isFinite(r.temperature)) {
    const want = clampTemp(goal.temp);
    if (r.temperature < want) return { role: "temp_up", until: { temp: want } };
    if (r.temperature > want) return { role: "temp_down", until: { temp: want } };
  }
  if (Number.isFinite(goal.temp) && !Number.isFinite(r.temperature)) return { unreadable: true };
  return { done: true };
}

// Two or three separate readings of the same display. Only an agreement counts.
export function agree(readings) {
  for (let i = 0; i < readings.length; i++)
    for (let j = i + 1; j < readings.length; j++)
      if (readings[i].mode !== "unclear" && sameDisplay(readings[i], readings[j])) return readings[i];
  return null;
}

export function pressSentence(step, place) {
  const at = place ? ` הוא ${place}.` : "";
  const u = step.until || {};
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
