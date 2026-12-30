// 拆解員不確定是不是同一個概念時，先問講師。agent 是假的，測的是檢查什麼時候停、問什麼，和回答以後怎麼繼續。

import assert from "node:assert/strict";
import { test } from "node:test";
import { assertRefused, fakeAgent, newChecker, shellDatabase, temporaryDatabase } from "./helpers.mjs";

const LINES = ["# 區間和", "", "用累加表就可以算出來。", "先寫一個迴圈。", "再查一次累加表。"];

// 拆解員回答裡的一個概念，沒有解釋。maybe 是它覺得可能一樣的名稱
const found = (name, line, maybe = null, more = {}) =>
  ({ name, aliases: [], maybe_same_as: maybe, first_use_line: line, explained_line: null, quote: name, importance: "main", ...more });

const UNSURE = { concepts: [found("累加表", 3, "前綴和")] };

// 匯入一份講義，準備好已教概念。每個 answers 是一次「拆解概念」的回答
async function start({ taught = ["前綴和"], sql = temporaryDatabase(), answers = [UNSURE] } = {}) {
  const ask = fakeAgent(...answers), checker = newChecker({ sql, ask });
  for (const name of taught) await checker.addConcepts([name], { taught: true });
  const add = async source => (await checker.importHandout(
    { sourceKind: "hackmd", source: `https://hackmd.io/${source}`, title: source, content: LINES.join("\n") })).versionId;
  const idOf = async name => (await checker.listConcepts()).find(one => one.name === name).conceptId;
  return { sql, ask, checker, add, idOf, versionId: await add("one") };
}

const names = check => check.suggestions.map(one => one.concept);
const asked = check => check.questions.map(({ name, concept }) => [name, concept]);

test("不確定時停在比對以前，列出全部要確認的名稱和它們的句子；AI 不會自己合併", async () => {
  const { checker, versionId, idOf, ask } = await start({
    taught: ["前綴和", "迴圈"],
    answers: [{ concepts: [found("累加表", 3, "前綴和"), found("重複", 4, "迴圈", { quote: "沒有這段" }), found("累加表", 5, "前綴和")] }],
  });
  const before = await checker.listConcepts();
  const check = await checker.runCheck(versionId);
  assert.deepEqual([check.status, check.error, check.suggestions, check.finishedAt], ["asking", null, [], null]);
  assert.deepEqual(check.steps.map(step => step.status), ["done", "waiting"]);
  assert.deepEqual(check.questions, [
    { name: "累加表", conceptId: await idOf("前綴和"), concept: "前綴和", aliases: [], sentences: [
      { line: 3, text: "用累加表就可以算出來。", quote: "累加表" }, { line: 5, text: "再查一次累加表。", quote: "累加表" }] },
    { name: "重複", conceptId: await idOf("迴圈"), concept: "迴圈", aliases: [], sentences: [{ line: 4, text: "先寫一個迴圈。", quote: null }] },
  ]);
  assert.deepEqual(await checker.listConcepts(), before);
  assert.equal(ask.asked.length, 1);
});

test("回答「是」時變成別名，全部回答完才繼續，不用重新拆解", async () => {
  const { checker, versionId, idOf, ask } = await start({
    taught: ["前綴和", "迴圈"], answers: [{ concepts: [found("累加表", 3, "前綴和"), found("重複", 4, "迴圈")] }],
  });
  const { checkId } = await checker.runCheck(versionId);
  await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: true });
  assert.deepEqual((await checker.listConcepts()).find(one => one.name === "前綴和").aliases, ["累加表"]);
  const paused = await checker.runCheck(versionId);
  assert.deepEqual([paused.status, asked(paused)], ["asking", [["重複", "迴圈"]]]);

  await checker.answerQuestion({ name: "重複", conceptId: await idOf("迴圈"), same: true });
  const check = await checker.runCheck(versionId);
  assert.deepEqual([check.checkId, check.status, check.questions, names(check)], [checkId, "done", [], []]);
  assert.equal(ask.asked.length, 1);
});

test("回答「不是」時當成不同的概念，不會加進清單，也不改拆解的結果", async () => {
  const { checker, versionId, idOf, ask, sql } = await start({
    answers: [{ concepts: [found("累加表", 3, "前綴和", { aliases: ["前綴和"] })] }],
  });
  const stored = () => sql("SELECT result FROM check_steps WHERE step = 'concepts'");
  await checker.runCheck(versionId);
  const before = await checker.listConcepts(), result = await stored();
  await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
  const check = await checker.runCheck(versionId);
  assert.deepEqual([check.status, names(check)], ["done", ["累加表"]]);
  assert.deepEqual(await checker.listConcepts(), before);
  assert.deepEqual(await stored(), result);
  assert.equal(ask.asked.length, 1);
});

const SURE_SAME = { concepts: [found("前綴和", 3, null, { aliases: ["累加表"], quote: "累加表" }), found("累加表", 5)] };
const SURE_SAME_OTHER_WAY = { concepts: [found("累加表", 3, null, { aliases: ["前綴和"] })] };

test("回答過「不是」以後，拆解員在別的講義說它們一樣，也還是不同的概念", async () => {
  for (const answer of [SURE_SAME, SURE_SAME_OTHER_WAY]) {
    const { checker, versionId, idOf, add } = await start({ answers: [UNSURE, answer] });
    await checker.runCheck(versionId);
    await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
    assert.deepEqual(names(await checker.runCheck(await add("two"))), ["累加表"]);
  }
});

test("離開或重新整理後可以繼續回答，不會再問 agent", async () => {
  const { sql, checker, versionId, idOf } = await start();
  const paused = await checker.runCheck(versionId);
  const ask = fakeAgent(), reopened = newChecker({ sql, ask });
  assert.deepEqual(await reopened.getCheck(versionId), paused);
  await reopened.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
  // 回答完、還沒繼續時關掉網頁，也可以再繼續
  assert.equal((await newChecker({ sql, ask }).getCheck(versionId)).status, "interrupted");
  assert.deepEqual(names(await reopened.runCheck(versionId)), ["累加表"]);
  assert.equal(ask.asked.length, 0);
});

test("回答過的名稱，以後檢查任何講義都不再問；大小寫不同也一樣", async () => {
  for (const [same, expected] of [[true, []], [false, ["PREFIX table"]]]) {
    const { checker, versionId, idOf, add } = await start({
      answers: [{ concepts: [found("prefix table", 3, "前綴和")] }, { concepts: [found("PREFIX table", 3, "前綴和")] }, { concepts: [found("PREFIX table", 3, "前綴和")] }],
    });
    await checker.runCheck(versionId);
    await checker.answerQuestion({ name: "prefix table", conceptId: await idOf("前綴和"), same });
    await checker.runCheck(versionId);
    for (const version of [versionId, await add("two")]) {
      const check = await checker.runCheck(version);
      assert.deepEqual([check.status, names(check)], ["done", expected]);
    }
  }
});

test("「不是」只回答那一個概念：和另一個概念不確定時還是會問", async () => {
  const { checker, versionId, idOf, add } = await start({
    taught: ["前綴和", "差分"], answers: [UNSURE, { concepts: [found("累加表", 3, "差分")] }],
  });
  await checker.runCheck(versionId);
  await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
  assert.deepEqual(asked(await checker.runCheck(await add("two"))), [["累加表", "差分"]]);
});

test("同一個名稱可能是兩個概念時分開問；對其中一個說「是」，另一個就不用問", async () => {
  const { checker, versionId, idOf } = await start({
    taught: ["前綴和", "差分"], answers: [{ concepts: [found("累加表", 3, "前綴和"), found("累加表", 5, "差分")] }],
  });
  assert.equal((await checker.runCheck(versionId)).questions.length, 2);
  await checker.answerQuestion({ name: "累加表", conceptId: await idOf("差分"), same: true });
  assert.equal((await checker.runCheck(versionId)).status, "done");
});

test("沒有概念可以比，或清單已經說它是誰時不問", async () => {
  const answers = [found("累加表", 3, "沒有這個概念"), found("累加表", 3, ""), found("前綴和", 3, "差分"), found("前綴和", 3, "前綴和")];
  for (const [index, answer] of answers.entries()) {
    const { checker, versionId } = await start({ taught: ["前綴和", "差分"], answers: [{ concepts: [answer] }] });
    const check = await checker.runCheck(versionId);
    assert.deepEqual([check.status, names(check)], ["done", index < 2 ? ["累加表"] : []], String(index));
  }
});

test("拆解員寫的是別名時，問的是它屬於的概念", async () => {
  const { checker, versionId, idOf } = await start({ answers: [{ concepts: [found("累加表", 3, "Prefix Sum")] }] });
  await checker.addAlias(await idOf("前綴和"), "prefix sum");
  const [question] = (await checker.runCheck(versionId)).questions;
  assert.deepEqual([question.concept, question.aliases], ["前綴和", ["prefix sum"]]);
});

test("停下來時概念改名或合併，還是問同一個概念；細分或刪除以後不問", async () => {
  const changes = {
    改名: [async (checker, id) => checker.renameConcept(id, "區間加總"), [["累加表", "區間加總"]]],
    合併: [async (checker, id, other) => checker.mergeConcepts(other, id), [["累加表", "差分"]]],
    細分: [async (checker, id) => checker.splitConcept(id, { parts: [{ name: "一維", taught: true }, { name: "二維", taught: false }] }), []],
    刪除: [async (checker, id) => checker.deleteConcept(id), []],
  };
  for (const [what, [change, expected]] of Object.entries(changes)) {
    const { checker, versionId, idOf } = await start({ taught: ["前綴和", "差分"] });
    await checker.runCheck(versionId);
    await change(checker, await idOf("前綴和"), await idOf("差分"));
    assert.deepEqual(asked(await checker.getCheck(versionId)), expected, what);
    const check = await checker.runCheck(versionId);
    assert.deepEqual([check.status, asked(check)], [expected.length ? "asking" : "done", expected], what);
  }
});

test("「不是」以後概念改名或合併，不再問；細分或刪除以後是新的概念，會再問", async () => {
  const changes = {
    改名: [async (checker, id) => checker.renameConcept(id, "區間加總"), "區間加總", []],
    合併: [async (checker, id, other) => checker.mergeConcepts(other, id), "差分", []],
    細分: [async (checker, id) => checker.splitConcept(id, { parts: [{ name: "一維", taught: true }, { name: "二維", taught: false }] }), "一維", [["累加表", "一維"]]],
    刪除: [async (checker, id) => { await checker.deleteConcept(id); await checker.addConcepts(["前綴和"], { taught: true }); }, "前綴和", [["累加表", "前綴和"]]],
  };
  for (const [what, [change, maybe, expected]] of Object.entries(changes)) {
    const { checker, versionId, idOf, add } = await start({
      taught: ["差分", "前綴和"], answers: [UNSURE, { concepts: [found("累加表", 3, maybe)] }],
    });
    await checker.runCheck(versionId);
    await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
    await change(checker, await idOf("前綴和"), await idOf("差分"));
    assert.deepEqual(asked(await checker.runCheck(await add("two"))), expected, what);
  }
});

test("按錯時，在已教概念改別名就好：以清單為準", async () => {
  const { checker, versionId, idOf, add } = await start({ answers: [UNSURE, UNSURE, UNSURE] });
  const conceptId = await idOf("前綴和");
  await checker.runCheck(versionId);
  await checker.answerQuestion({ name: "累加表", conceptId, same: false });
  await checker.addAlias(conceptId, "累加表");
  assert.deepEqual(names(await checker.runCheck(await add("two"))), []);

  const other = await start();
  const id = await other.idOf("前綴和");
  await other.checker.runCheck(other.versionId);
  await other.checker.answerQuestion({ name: "累加表", conceptId: id, same: true });
  await other.checker.removeAlias(id, "累加表");
  assert.deepEqual(asked(await other.checker.getCheck(other.versionId)), [["累加表", "前綴和"]]);
});

test("兩個分頁都回答時，同樣的回答可以再按一次；已經是別名時不能說「不是」", async () => {
  const { checker, versionId, idOf } = await start({ taught: ["前綴和", "差分"] });
  await checker.runCheck(versionId);
  const conceptId = await idOf("前綴和"), answer = same => checker.answerQuestion({ name: "累加表", conceptId, same });
  await answer(false);
  await answer(false);
  await answer(true);
  await answer(true);
  await assertRefused(checker, answer(false), "already_same", "累加表");
  await assertRefused(checker, checker.answerQuestion({ name: "累加表", conceptId: await idOf("差分"), same: true }), "name_taken", "前綴和");
  await checker.deleteConcept(conceptId);
  for (const same of [true, false]) await assertRefused(checker, answer(same), "no_concept");
});

test("真的 shell/db.py 也能停下來、記住兩種回答，再繼續", async t => {
  const { checker, versionId, idOf, add } = await start({
    sql: shellDatabase(t), taught: ["前綴和", "迴圈"],
    answers: [{ concepts: [found("累加表", 3, "前綴和"), found("重複", 4, "迴圈")] }, UNSURE],
  });
  assert.equal((await checker.runCheck(versionId)).questions.length, 2);
  await checker.answerQuestion({ name: "重複", conceptId: await idOf("迴圈"), same: true });
  await checker.answerQuestion({ name: "累加表", conceptId: await idOf("前綴和"), same: false });
  assert.deepEqual(names(await checker.runCheck(versionId)), ["累加表"]);
  assert.deepEqual(names(await checker.runCheck(await add("two"))), ["累加表"]);
});
