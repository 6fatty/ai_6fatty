// 上完課更新已教概念：列出講義解釋過的概念，講師確認以後才變成已教概念。agent 是假的。

import assert from "node:assert/strict";
import { test } from "node:test";
import { assertRefused, fakeAgent, newChecker, shellDatabase, temporaryDatabase } from "./helpers.mjs";

// 拆解員回答裡的一個概念。沒有寫的欄位用這裡的
const found = (name, first_use_line, explained_line, more = {}) =>
  ({ name, aliases: [], maybe_same_as: null, first_use_line, explained_line, quote: name, importance: "main", ...more });

const LINES = ["# 區間和", "前綴和是前面全部的和。", "差分是相鄰兩個的差。", "用迴圈做，再用二分搜找。", "二分搜是每次切一半。"];
const ANSWER = { concepts: [found("迴圈", 4, null), found("二分搜", 4, 5), found("前綴和", 2, 2), found("差分", 3, 3)] };

// 匯入一份以前的講義
async function start({ sql = temporaryDatabase(), answers = [ANSWER] } = {}) {
  const ask = fakeAgent(...answers), checker = newChecker({ sql, ask });
  const { versionId } = await checker.importHandout(
    { sourceKind: "hackmd", source: "https://hackmd.io/test", title: "測試", content: LINES.join("\n") });
  return { sql, ask, checker, versionId };
}

const names = list => list.map(one => one.name);
const taughtNames = async checker => names((await checker.listConcepts()).filter(one => one.taught)).sort();

test("以前的講義只要拆解，就列出解釋過的概念，照解釋的行號排；只用到、沒有解釋的不列入", async () => {
  const { checker, versionId, ask } = await start();
  assert.equal(await checker.listExplained(versionId), null);   // 還沒拆解，不是沒有概念
  assert.equal(ask.asked.length, 0);
  await checker.breakDown(versionId);
  const explained = await checker.listExplained(versionId);
  assert.deepEqual(explained.map(({ name, explainedLine, taught }) => [name, explainedLine, taught]),
    [["前綴和", 2, false], ["差分", 3, false], ["二分搜", 5, false]]);
  assert.equal(ask.asked.length, 1);
  assert.equal((await checker.getCheck(versionId)).finishedAt, null);   // 沒有做完整的檢查
});

// 列出來的概念裡，講師勾選的那幾個
const chosen = async (checker, versionId, ...wanted) => (await checker.listExplained(versionId)).filter(one => wanted.includes(one.name));

test("講師確認以後，只有勾選的變成已教概念；沒有確認時什麼都不變", async () => {
  const { checker, versionId } = await start();
  await checker.breakDown(versionId);
  const picked = await chosen(checker, versionId, "前綴和", "二分搜");
  assert.deepEqual(await checker.listConcepts(), []);

  await checker.confirmTaught(picked);
  assert.deepEqual(await taughtNames(checker), ["二分搜", "前綴和"]);
  assert.equal((await checker.listConcepts()).length, 2);   // 沒有勾選的「差分」沒有加進清單
  assert.deepEqual((await checker.listExplained(versionId)).map(({ name, taught }) => [name, taught]),
    [["前綴和", true], ["差分", false], ["二分搜", true]]);
});

test("已經教過的概念標示出來，沒勾選也還是教過，再確認一次也不改變確認的時間", async () => {
  const { checker, versionId, sql } = await start();
  const [{ conceptId }] = await checker.addConcepts(["前綴和", "二分搜"], { taught: true });
  await sql("UPDATE concept_names SET taught_at = '2026-09-01 18:00:00'");
  await checker.breakDown(versionId);
  const listed = await checker.listExplained(versionId);
  assert.deepEqual(listed.map(({ name, taught }) => [name, taught]), [["前綴和", true], ["差分", false], ["二分搜", true]]);
  assert.equal(listed[0].conceptId, conceptId);

  await checker.confirmTaught(listed.filter(one => one.name !== "二分搜"));
  const times = Object.fromEntries((await checker.listConcepts()).map(({ name, taughtAt }) => [name, taughtAt]));
  assert.deepEqual([times["前綴和"], times["二分搜"]], ["2026-09-01 18:00:00", "2026-09-01 18:00:00"]);
  assert.notEqual(times["差分"], null);
});

test("清單裡還沒教過的概念，確認後是同一個概念變成教過；講義用別名時，算那一個概念", async () => {
  const { checker, versionId } = await start({ answers: [{ concepts: [found("binary SEARCH", 4, 5)] }] });
  const [{ conceptId }] = await checker.addConcepts(["二分搜"], { taught: false });
  await checker.addAlias(conceptId, "Binary Search");
  await checker.breakDown(versionId);
  const listed = await checker.listExplained(versionId);
  assert.deepEqual(listed.map(one => [one.conceptId, one.name, one.taught]), [[conceptId, "二分搜", false]]);
  await checker.confirmTaught(listed);
  const [concept, ...others] = await checker.listConcepts();
  assert.deepEqual([concept.conceptId, concept.taught, concept.aliases, others], [conceptId, true, ["Binary Search"], []]);
});

test("拆解員不確定是不是同一個概念時，不合併：另外列出，並說它可能是哪一個", async () => {
  const { checker, versionId } = await start({
    answers: [{ concepts: [found("累加表", 2, 2, { maybe_same_as: "PREFIX sum", aliases: ["前綴和"] }), found("差分", 3, 3, { maybe_same_as: "沒有這個" })] }],
  });
  const [{ conceptId }] = await checker.addConcepts(["前綴和"], { taught: false });
  await checker.addAlias(conceptId, "prefix sum");
  await checker.breakDown(versionId);
  const listed = await checker.listExplained(versionId);
  assert.deepEqual(listed.map(one => [one.conceptId, one.name, one.maybeSameAs]), [[null, "累加表", "前綴和"], [null, "差分", null]]);
  await checker.confirmTaught(listed.slice(0, 1));
  assert.deepEqual(await taughtNames(checker), ["累加表"]);

  // 講師說是同一個以後，就不用再問
  const added = (await checker.listConcepts()).find(one => one.name === "累加表");
  await checker.mergeConcepts(conceptId, added.conceptId, { taught: true });
  const [now] = await checker.listExplained(versionId);
  assert.deepEqual([now.conceptId, now.name, now.taught, now.maybeSameAs], [conceptId, "前綴和", true, null]);
});

test("拆解過的版本不再問 agent：再拆解、以後檢查、檢查完再更新已教概念都一樣", async () => {
  const { checker, versionId, ask } = await start();
  await checker.breakDown(versionId);
  await checker.breakDown(versionId);
  const check = await checker.runCheck(versionId);
  assert.deepEqual([check.status, check.suggestions.map(one => one.concept).sort()], ["done", ["二分搜", "迴圈"]]);
  await checker.breakDown(versionId);
  assert.deepEqual(names(await checker.listExplained(versionId)), ["前綴和", "差分", "二分搜"]);
  assert.equal(ask.asked.length, 1);
  assert.equal((await checker.getCheck(versionId)).checkId, check.checkId);   // 沒有多一次檢查
});

test("更新以後，下一次檢查使用新的已教概念", async () => {
  const next = { concepts: [found("前綴和", 1, null), found("差分", 2, null)] };
  const { checker, versionId } = await start({ answers: [ANSWER, next] });
  await checker.breakDown(versionId);
  await checker.confirmTaught(await chosen(checker, versionId, "前綴和"));
  const later = await checker.importHandout({ sourceKind: "hackmd", source: "https://hackmd.io/next", title: "下一份", content: "用前綴和。\n用差分。" });
  assert.deepEqual((await checker.runCheck(later.versionId)).suggestions.map(one => one.concept), ["差分"]);
});

test("新的版本要重新拆解；新的檢查失敗時，還是列得出以前拆解的", async () => {
  const { checker, versionId } = await start({ answers: [ANSWER, new Error("agent 沒有回覆文字。")] });
  await checker.runCheck(versionId);
  assert.equal((await checker.runCheck(versionId)).status, "failed");
  assert.equal((await checker.listExplained(versionId)).length, 3);
  const next = await checker.importHandout({ sourceKind: "hackmd", source: "https://hackmd.io/test", title: "測試", content: "新的內容" });
  assert.equal(await checker.listExplained(next.versionId), null);
});

test("拆解失敗時說明原因，可以再試", async () => {
  const { checker, versionId, ask } = await start({ answers: ["不是 JSON", ANSWER] });
  const failed = await checker.breakDown(versionId);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /再試/);
  assert.equal(await checker.listExplained(versionId), null);
  await checker.breakDown(versionId);
  assert.equal((await checker.listExplained(versionId)).length, 3);
  assert.equal(ask.asked.length, 2);
});

test("沒有解釋任何概念時是空的清單，不是還沒拆解", async () => {
  const { checker, versionId } = await start({ answers: [{ concepts: [found("迴圈", 4, null)] }] });
  await checker.breakDown(versionId);
  assert.deepEqual(await checker.listExplained(versionId), []);
});

test("一個都沒勾選時不更新，並說明原因", async () => {
  const { checker } = await start();
  await assertRefused(checker, () => checker.confirmTaught([]), "none_chosen");
});

const CHANGES = {
  "改名": (checker, { old }) => checker.renameConcept(old, "累加"),
  "刪除": (checker, { old }) => checker.deleteConcept(old),
  "合併": (checker, { old, other }) => checker.mergeConcepts(other, old),
  "新增了同名的概念": checker => checker.addConcepts(["差分"], { taught: false }),
  "變成別人的別名": (checker, { other }) => checker.addAlias(other, "差分"),
};

for (const [where, database] of [["Node 的資料庫", temporaryDatabase], ["shell/db.py", shellDatabase]]) {
  for (const [what, work] of Object.entries(CHANGES)) {
    test(`看過清單以後，在別的地方改過（${what}）：全部都不存，再看一次就可以確認（${where}）`, async t => {
      const { checker, versionId } = await start({ sql: database(t) });
      const [old, other] = await checker.addConcepts(["前綴和", "動態規劃"], { taught: false });
      await checker.breakDown(versionId);
      const seen = await checker.listExplained(versionId);
      await work(checker, { old: old.conceptId, other: other.conceptId });
      await assertRefused(checker, () => checker.confirmTaught(seen), "concept_changed");
      await checker.confirmTaught(await checker.listExplained(versionId));
      assert.ok((await checker.listExplained(versionId)).every(one => one.taught));
    });
  }

  test(`確認到一半失敗時，全部都不變（${where}）`, async t => {
    const broken = `CREATE TRIGGER broken AFTER INSERT ON concept_names WHEN NEW.name = '二分搜'
      BEGIN SELECT RAISE(ABORT, 'broken'); END;`;
    const { checker, versionId } = await start({ sql: database(t, { broken }) });
    await checker.addConcepts(["前綴和"], { taught: false });
    await checker.breakDown(versionId);
    const before = await checker.listConcepts();
    await assert.rejects(checker.confirmTaught(await checker.listExplained(versionId)), /broken/);
    assert.deepEqual(await checker.listConcepts(), before);
  });
}

test("講師回答是不是同一個概念以後，照回答列出，不再說不確定", async () => {
  for (const same of [true, false]) {
    const { checker, versionId, ask } = await start({ answers: [{ concepts: [found("累加表", 2, 2, { maybe_same_as: "前綴和" })] }] });
    const [{ conceptId }] = await checker.addConcepts(["前綴和"], { taught: true });
    const check = await checker.breakDown(versionId);
    assert.deepEqual(check.questions.map(one => [one.name, one.concept]), [["累加表", "前綴和"]]);
    await checker.answerQuestion({ name: "累加表", conceptId, same });
    const listed = await checker.listExplained(versionId);
    assert.deepEqual(listed.map(one => [one.name, one.taught, one.maybeSameAs]), [same ? ["前綴和", true, null] : ["累加表", false, null]]);
    assert.equal((await checker.runCheck(versionId)).status, "done");
    assert.equal(ask.asked.length, 1);
  }
});
