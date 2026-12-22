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
test("two readings must agree, separately for mode and temperature", () => {
  assert.deepEqual(L.agree([r("auto", 23), r("heat", 23)]), { mode: "unclear", temperature: 23 });
  assert.equal(L.agree([r("auto", 23), r("heat", 23), r("heat", 23)]).mode, "heat");
  assert.equal(L.agree([r("cool", 88), r("cool", 25)]).temperature, null);
});
test("mode missing from the display: temperature still works, mode asks the user to look", () => {
  const x = r("not_shown", 25);
  assert.ok(L.acReadable(x, g({ temp: 22 }))); assert.ok(!L.acReadable(r("unclear", null), g({ temp: 22 })));
  assert.equal(L.nextAc(g({ temp: 22 }), x).role, "temp_down");
  const s = L.nextAc(g({ mode: "cool" }), x);
  assert.ok(s.look); assert.match(L.pressSentence(s, ""), /הסתכלו/);
  assert.doesNotMatch(L.describeAc(x), /undefined/);
});
test("ring arrows on an AC remote count as temperature buttons", () => {
  assert.ok(L.findButton({ buttons: [{ role: "up", box: [1, 1, 50, 50] }] }, "temp_up"));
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
test("enlarged look at the buttons", () => {
  const first = [{ role: "mode", box: [500, 500, 520, 520] }, { role: "up", box: [300, 450, 340, 500] }];
  const m = L.mergeButtons(first, [{ role: "mode", printed: "MODE", box: [0, 0, 100, 100] }, { role: "temp_up", printed: "TEMP", box: [400, 400, 800, 500] },
    { role: "temp_down", printed: "TEMP", box: [400, 400, 800, 500] }], [200, 200, 700, 700]);
  assert.deepEqual(L.findButton({ buttons: m }, "mode").box, [200, 200, 250, 250]);
  assert.deepEqual(L.findButton({ buttons: m }, "temp_up").box, [400, 400, 500, 450]);
  assert.deepEqual(L.findButton({ buttons: m }, "temp_down").box, [500, 400, 600, 450]);
  const f = L.mergeButtons([], [{ role: "mode", printed: "fan", box: [0, 0, 100, 100] }, { role: "power", printed: "", box: [0, 0, 100, 100] }], [0, 0, 1000, 1000]);
  assert.equal(L.findButton({ buttons: f }, "mode"), null);
});
