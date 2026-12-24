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

// ---------- 24 Dec feedback ----------
import * as K from "../app/knowledge/index.js";
import * as AI from "../app/ai.js";
import tv from "../app/knowledge/tv.js";
const remote = (o) => ({ device: "ac_remote", device_box: [100, 300, 900, 700], display_box: [150, 350, 300, 650], buttons: [], ...o });

test("a photo without a controller is never accepted", () => {
  assert.ok(L.hasController(remote()));
  for (const device of ["none", "other", "ac_unit", "tv_screen", "several"]) assert.ok(!L.hasController(remote({ device })));
  assert.ok(!L.hasController(remote({ device_box: [] }))); assert.ok(!L.hasController(remote({ display_box: [] })));
  assert.ok(!L.hasController(null)); assert.ok(L.hasController(remote({ device: "tv_remote" }), ["tv_remote"]));
});
test("the mode written as a word, with no sun or snowflake", () => {
  for (const [w, m] of [["Heat", "heat"], ["HOT", "heat"], ["חימום", "heat"], ["Cool", "cool"], ["cold", "cool"], ["קירור", "cool"], ["Fan", "fan"], ["Dry", "dry"], ["Auto", "auto"]])
    assert.equal(L.withWord({ mode: "not_shown", mode_text: w }).mode, m);
  assert.equal(L.withWord({ mode: "cool", mode_text: "AUTO" }).mode, "cool");      // AUTO is the fan speed there
  assert.equal(L.withWord({ mode: "heat", mode_text: "" }).mode, "heat");
  assert.equal(L.targetWord("cool", { mode_text: "Heat" }), "Cool"); assert.equal(L.targetWord("cool", { mode_text: "HEAT" }), "COOL");
  assert.equal(L.targetWord("cool", { mode_text: "חימום" }), "קירור"); assert.equal(L.targetWord("cool", { mode_text: "" }), "");
  const s = L.pressSentence({ role: "mode", until: { mode: "cool" }, word: "Cool" }, "");
  assert.doesNotMatch(s, /[A-Za-z]|פתית/); assert.match(s, /קירור/);
  assert.match(L.pressSentence({ role: "mode", until: { mode: "cool" }, word: "Cool", either: true }, ""), /פתית שלג, או המילה/);
});
test("each device gets only its own knowledge, and only facts of its brand", () => {
  assert.equal(K.setFor("ac_wall_panel"), "ac"); assert.equal(K.setFor("tv_remote"), "tv"); assert.equal(K.setFor("none"), null);
  const t = K.contextFor("tv", { brand: "SAMSUNG", query: "אני רוצה כתוביות בעברית" });
  assert.match(t, /Samsung subtitles/); assert.doesNotMatch(t, /LG:|snowflake|yes box/);
  assert.equal(K.contextFor("computer"), ""); assert.equal(K.contextFor("phone"), "");
  assert.doesNotMatch(K.contextFor("ac"), /Netflix/);
});
test("television buttons: Hebrew sentences for every action", () => {
  for (const a of Object.keys(L.TV_ACTION)) { const s = L.tvSentence(a, "באמצע השלט") + L.TV_ACTION[a].ask; assert.doesNotMatch(s, /[A-Za-z]|undefined/); assert.ok(L.BUTTON[a]); }
  for (const f of Object.values(tv.instead)) for (const x of Object.values(f)) assert.doesNotMatch(x.say, /[A-Za-z]/);
  for (const f of Object.keys(tv.instead)) assert.ok(tv.families[f]);
  assert.deepEqual(L.wholeBar({ buttons: [{ role: "volume_up", box: [10, 10, 20, 90] }, { role: "volume_down", box: [20, 10, 30, 90] }] }, "volume").box, [10, 10, 30, 90]);
  assert.equal(L.wholeBar({ buttons: [] }, "volume"), null);
  assert.deepEqual(L.wholeBar({ buttons: [{ role: "volume_up", box: [10, 10, 20, 50] }, { role: "volume_down", box: [10, 60, 20, 90] }] }, "volume").box, [10, 10, 20, 50]);
});
test("a volume rocker returned twice whole is split into halves", () => {
  const two = [{ role: "volume_up", printed: "VOL", box: [100, 100, 500, 300] }, { role: "volume_down", printed: "VOL", box: [100, 100, 500, 300] }];
  const out = L.mergeButtons([], two, [0, 0, 1000, 1000], ["volume_up", "volume_down"]);
  assert.deepEqual(out.map((b) => b.box), [[100, 100, 300, 300], [300, 100, 500, 300]]);
});
test("answers with a wrong shape are refused", () => {
  assert.deepEqual(AI.readJson('Sure:\n```json\n{"a":1}\n```'), { a: 1 }); assert.throws(() => AI.readJson("no"));
  const S = { type: "OBJECT", properties: { m: { type: "STRING", enum: ["cool"] }, t: { type: "INTEGER", nullable: true } }, required: ["m"] };
  assert.ok(AI.fits({ m: "cool", t: null }, S)); assert.ok(!AI.fits({ m: "ice" }, S)); assert.ok(!AI.fits({}, S));
  assert.deepEqual(AI.plainSchema(S).properties.t, { type: ["integer", "null"] });
});
test("no model from a Chinese maker is used", () => {
  for (const m of Object.values(AI.ORDER).flat()) assert.doesNotMatch(m, /qwen|glm|z-ai|deepseek|kimi|moonshot|minimax|baidu|tencent|xiaomi|bytedance|stepfun/i);
});
