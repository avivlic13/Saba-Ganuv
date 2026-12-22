// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../app/logic.js";
const g = (o) => ({ power: null, mode: null, temp: null, feel: null, ...o });
const r = (mode, temperature) => ({ mode, temperature, buttons: [] });

test("16 Dec failure: remote on heat, user asks for cold, Ezra must not say it is on cold", () => {
  const s = L.nextAc(g({ mode: "cool" }), r("heat", 28));
  assert.equal(s.role, "mode"); assert.equal(s.until.mode, "cool");
});
test("order: power, then mode, then temperature", () => {
  const goal = g({ mode: "cool", temp: 22 });
  assert.equal(L.nextAc(goal, r("off", null)).role, "power");
  assert.equal(L.nextAc(goal, r("heat", 28)).role, "mode");
  assert.deepEqual(L.nextAc(goal, r("cool", 28)), { role: "temp_down", until: { temp: 22 } });
  assert.equal(L.nextAc(goal, r("cool", 20)).role, "temp_up");
  assert.ok(L.nextAc(goal, r("cool", 22)).done);
});
test("a temperature that cannot be read is never a success", () => {
  assert.ok(L.nextAc(g({ mode: "cool", temp: 22 }), r("cool", null)).unreadable);
});
test("switching off", () => {
  assert.equal(L.nextAc(g({ power: "off" }), r("cool", 24)).role, "power");
  assert.ok(L.nextAc(g({ power: "off" }), r("off", null)).done);
});
test("colder: lowers the number on cooling, asks one question on heating", () => {
  assert.equal(L.settleGoal(g({ feel: "colder" }), r("cool", 26)).goal.temp, 24);
  const q = L.settleGoal(g({ feel: "colder" }), r("heat", 28));
  assert.equal(q.ask.choices.length, 2); assert.equal(q.ask.choices[0].goal.mode, "cool");
  assert.equal(L.settleGoal(g({ feel: "warmer" }), r("off", null)).goal.mode, "heat");
  assert.equal(L.settleGoal(g({ feel: "colder" }), r("cool", 16)).goal.temp, 16);
});
test("two readings must agree", () => {
  assert.equal(L.agree([r("auto", 23), r("heat", 23)]), null);
  assert.equal(L.agree([r("auto", 23), r("heat", 23), r("heat", 23)]).mode, "heat");
  assert.equal(L.agree([r("unclear", 23), r("unclear", 23)]), null);
});
test("every sentence Ezra builds is Hebrew only, with no colours", () => {
  const all = [...Object.values(L.PROBLEMS).flatMap((p) => [...p.steps, p.end])];
  for (const role of Object.keys(L.BUTTON)) all.push(L.pressSentence({ role }, "באמצע השלט"));
  for (const m of Object.keys(L.MODE)) all.push(L.pressSentence({ role: "mode", until: { mode: m } }, ""), L.describeAc(r(m, 24)));
  all.push(L.pressSentence({ role: "temp_up", until: { temp: 24 } }, ""));
  for (const s of all) { assert.doesNotMatch(s, /[A-Za-z]|כחול|אדום|ירוק|undefined|null/); assert.match(s, /[\u05d0-\u05ea]/); }
});
test("English and colours are removed from sentences the AI writes", () => {
  assert.equal(L.cleanHebrew("לחצו על הכפתור הכחול"), "לחצו על הכפתור");
  assert.equal(L.cleanHebrew('הסימון נמצא על "Netflix" עכשיו.'), 'הסימון נמצא על "נטפליקס" עכשיו.');
  assert.doesNotMatch(L.cleanHebrew("פתחו את Settings (Display & Sound) בבקשה."), /[A-Za-z()]/);
  assert.equal(L.cleanHebrew("Press the button"), "");
});
test("where the button is", () => {
  const all = [[100, 400, 200, 600], [300, 400, 350, 450], [300, 550, 350, 600], [800, 480, 850, 520]];
  assert.equal(L.whereOnRemote(all[2], all), "בחלק העליון של השלט, בצד ימין");
  assert.equal(L.whereOnRemote(all[3], all), "בחלק התחתון של השלט");
  assert.equal(L.whereOnRemote([1, 2], all), "");
});
