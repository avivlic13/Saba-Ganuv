// One knowledge set per kind of device. The AI gets only the set of the device in front of it,
// and from that set only the facts that fit the brand and the request.
//
// A set has:
//   name       Hebrew name, for the user
//   ready      false = an empty place, still to be written
//   expect     what comes in and what must come out, in words
//   display    how to read its display (air conditioners)
//   locate     how to find its buttons on an enlarged photo
//   facts      [{ brands: [], topics: [], text }]   no brands / no topics = always given
//   examples   [{ in, out }]   expected input and output
import ac from "./ac.js";
import tv from "./tv.js";
import computer from "./computer.js";
import phone from "./phone.js";

export const SETS = { ac, tv, computer, phone };

// Which set belongs to what the camera sees.
const BY_PHOTO = { ac_remote: "ac", ac_wall_panel: "ac", ac_unit: "ac", tv_screen: "tv", tv_remote: "tv", computer: "computer", mobile_phone: "phone" };
export const setFor = (device) => BY_PHOTO[device] || (SETS[device] ? device : null);

const TOPICS = {
  subtitles: /כתובי|תרגום|subtitle|caption/i, input: /מקור|ממיר|hdmi|input|source|אות/i, sound: /קול|ווליום|שומע|רמקול|sound|volume/i,
  apps: /נטפליקס|יוטיוב|סרט|סדרה|אפליקצי|netflix|youtube/i, language: /שפה|עברית|רוסית|ערבית|אנגלית|language/i,
  channel: /ערוץ|תוכני|חדשות|channel/i, picture: /תמונה|בהיר|חשוך|צבע|picture/i,
};
export const topicsIn = (text) => Object.keys(TOPICS).filter((t) => TOPICS[t].test(text || ""));

// The facts that fit. Facts of other brands are left out, so the AI does not mix them up.
export function pickFacts(id, { brand = "", query = "" } = {}) {
  const set = SETS[id]; if (!set) return [];
  const b = brand.toLowerCase(), topics = topicsIn(query);
  return set.facts.filter((f) => (!f.brands || (b ? f.brands.some((x) => b.includes(x)) : f.unknownBrand)) && (!f.topics || f.topics.some((t) => topics.includes(t)))).map((f) => f.text);
}

export function contextFor(id, about = {}) {
  const set = SETS[id]; if (!set || !set.ready) return "";
  const facts = pickFacts(id, about);
  return [`KNOWLEDGE about this kind of device (${id}). Use it, but what you see in the photo always wins.`,
    set.expect, ...facts.map((f) => "- " + f),
    ...(set.examples || []).map((e) => `Example. In: ${e.in}\nOut: ${typeof e.out === "string" ? e.out : JSON.stringify(e.out)}`)].filter(Boolean).join("\n");
}
