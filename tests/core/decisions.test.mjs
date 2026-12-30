// 講師的決定：接受、修改後接受、忽略、改變決定，和修改清單。

import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeAgent, newChecker, shellDatabase, temporaryDatabase } from "./helpers.mjs";

const found = (name, line) =>
  ({ name, aliases: [], maybe_same_as: null, first_use_line: line, explained_line: null, quote: name, importance: "main" });

const LINES = ["# 區間和", "", "    用前綴和算出來。", "再寫一個迴圈。", "最後用陣列存答案。"];
const ANSWER = { concepts: [found("前綴和", 3), found("迴圈", 4), found("陣列", 5)] };

// 匯入一份講義並檢查完，有三條建議
async function checked({ sql = temporaryDatabase(), answers = [ANSWER] } = {}) {
  const checker = newChecker({ sql, ask: fakeAgent(...answers) });
  const { handoutId, versionId } = await checker.importHandout(
    { sourceKind: "hackmd", source: "https://hackmd.io/test", title: "測試", content: LINES.join("\n") });
  const { suggestions } = await checker.runCheck(versionId);
  return { sql, checker, handoutId, versionId, ids: suggestions.map(one => one.suggestionId) };
}

// 重新整理網頁以後看到的決定
const decisions = async ({ sql, versionId }) =>
  (await newChecker({ sql }).getCheck(versionId)).suggestions.map(one => one.decision);

test("檢查完，每一條建議都還沒決定，修改清單是空的", async () => {
  const start = await checked();
  assert.deepEqual(await decisions(start), [null, null, null]);
  assert.equal((await start.checker.getCheck(start.versionId)).undecided, 3);
  assert.deepEqual(await start.checker.getChangeList(start.versionId), []);
});

test("接受：沒有改寫文字的建議也可以，修改清單有原文和位置", async () => {
  const start = await checked();
  await start.checker.acceptSuggestion(start.ids[1]);
  assert.deepEqual(await decisions(start), [null, { choice: "accepted", text: null, reason: null }, null]);
  assert.equal((await start.checker.getCheck(start.versionId)).undecided, 2);
  const [change, ...others] = await newChecker({ sql: start.sql }).getChangeList(start.versionId);
  assert.equal(others.length, 0);
  assert.deepEqual([change.suggestionId, change.kind, change.concept, change.line, change.original, change.text],
    [start.ids[1], "untaught", "迴圈", 4, "再寫一個迴圈。", null]);
});

test("修改後接受：修改清單裡是講師寫的文字，開頭的空格留著", async () => {
  const start = await checked(), text = "    把前面的數字先加起來（前綴和），\n    再用減法算出答案。";
  await start.checker.acceptSuggestion(start.ids[0], { text: `\n${text}\n\n` });
  assert.deepEqual((await decisions(start))[0], { choice: "accepted", text, reason: null });
  const [change] = await start.checker.getChangeList(start.versionId);
  assert.deepEqual([change.original, change.text], ["    用前綴和算出來。", text]);
});

test("忽略：原因可以不填，忽略的不在修改清單", async () => {
  const start = await checked();
  await start.checker.ignoreSuggestion(start.ids[0]);
  await start.checker.ignoreSuggestion(start.ids[1], { reason: " 上課會講 " });
  await start.checker.ignoreSuggestion(start.ids[2], { reason: "  " });
  const ignored = reason => ({ choice: "ignored", text: null, reason });
  assert.deepEqual(await decisions(start), [ignored(null), ignored("上課會講"), ignored(null)]);
  assert.equal((await start.checker.getCheck(start.versionId)).undecided, 0);
  assert.deepEqual(await start.checker.getChangeList(start.versionId), []);
});

test("改變決定：只留下最後的決定，修改清單跟著更新，也可以改回還沒決定", async () => {
  const start = await checked(), { checker, versionId, ids: [first, second] } = start;
  const list = async () => (await checker.getChangeList(versionId)).map(({ concept, text }) => [concept, text]);
  await checker.acceptSuggestion(second);
  await checker.acceptSuggestion(first, { text: "先教前綴和。" });
  assert.deepEqual(await list(), [["前綴和", "先教前綴和。"], ["迴圈", null]]);

  await checker.ignoreSuggestion(first, { reason: "教過了" });
  assert.deepEqual(await list(), [["迴圈", null]]);
  assert.deepEqual((await decisions(start))[0], { choice: "ignored", text: null, reason: "教過了" });

  await checker.acceptSuggestion(first);
  assert.deepEqual(await list(), [["前綴和", null], ["迴圈", null]]);
  assert.deepEqual((await decisions(start))[0], { choice: "accepted", text: null, reason: null });

  await checker.undecideSuggestion(first);
  assert.deepEqual(await list(), [["迴圈", null]]);
  assert.equal((await checker.getCheck(versionId)).undecided, 2);
});

test("改寫的文字是空白，或找不到那條建議時，說明原因，原本的決定不變", async () => {
  const start = await checked(), { checker, ids } = start;
  await checker.acceptSuggestion(ids[0], { text: "先教前綴和。" });
  const before = await decisions(start);
  const refused = code => problem => problem.name === "CheckerError" && problem.code === code && problem.message.includes("請");
  await assert.rejects(checker.acceptSuggestion(ids[0], { text: " \n " }), refused("no_text"));
  await assert.rejects(checker.acceptSuggestion(999), refused("no_suggestion"));
  await assert.rejects(checker.ignoreSuggestion(999), refused("no_suggestion"));
  assert.deepEqual(await decisions(start), before);
});

test("做決定不會改變講義；講義有新的版本或再檢查一次以後，以前的檢查和決定都還在", async () => {
  const start = await checked({ answers: [ANSWER, ANSWER] }), { sql, checker, handoutId, versionId, ids } = start;
  const before = await checker.getHandout(handoutId);
  await checker.acceptSuggestion(ids[0], { text: "'); DELETE FROM handout_versions; --" });
  await checker.ignoreSuggestion(ids[1], { reason: "教過了" });
  await checker.undecideSuggestion(ids[1]);
  await checker.ignoreSuggestion(ids[1], { reason: "教過了" });
  assert.deepEqual(await checker.getHandout(handoutId), before);

  const decided = await checker.getCheck(versionId);
  const next = await checker.importHandout(
    { sourceKind: "hackmd", source: "https://hackmd.io/test", title: "測試", content: `${LINES.join("\n")}\n新的一行` });
  const after = await checker.runCheck(next.versionId);
  assert.deepEqual([after.suggestions.map(one => one.decision), after.leftOut.length], [[null, null], 1]);   // 忽略過的不再列出
  assert.deepEqual(await newChecker({ sql }).getCheck(versionId), decided);
});

test("講義清單的檢查狀態：還沒檢查、做到一半、失敗，和完成後還有幾條沒決定", async () => {
  const sql = temporaryDatabase();
  const states = async (checker = newChecker({ sql })) =>
    (await checker.listCheckStates()).map(({ handoutId, status, suggestions, undecided }) => [handoutId, status, suggestions, undecided]);
  assert.deepEqual(await states(), []);

  const { checker, handoutId, ids } = await checked({ sql, answers: [ANSWER, new Error("agent 沒有回覆文字。")] });
  assert.deepEqual(await states(), [[handoutId, "done", 3, 3]]);
  await checker.acceptSuggestion(ids[0]);
  await checker.ignoreSuggestion(ids[1]);
  assert.deepEqual(await states(), [[handoutId, "done", 3, 1]]);

  const other = await checker.importHandout({ sourceKind: "pdf", source: "b.pdf", title: "b", content: "用前綴和。" });
  assert.deepEqual((await states()).find(([id]) => id === other.handoutId), [other.handoutId, "none", 0, 0]);
  await checker.runCheck(other.versionId);
  assert.deepEqual((await states()).find(([id]) => id === other.handoutId), [other.handoutId, "failed", 0, 0]);

  // 正在檢查的那一頁看到檢查中，別的分頁看到停在一半
  let answer;
  const busy = newChecker({ sql, ask: () => new Promise(resolve => { answer = resolve; }) });
  const running = busy.runCheck(other.versionId);
  while (!answer) await new Promise(setImmediate);
  assert.equal((await states(busy)).find(([id]) => id === other.handoutId)[1], "running");
  assert.equal((await states()).find(([id]) => id === other.handoutId)[1], "interrupted");
  answer(JSON.stringify({ concepts: [] }));
  await running;
  assert.deepEqual((await states()).find(([id]) => id === other.handoutId), [other.handoutId, "done", 0, 0]);

  // 有新的版本時，看的是新的版本
  await checker.importHandout({ sourceKind: "pdf", source: "b.pdf", title: "b", content: "改過了。" });
  assert.deepEqual((await states()).find(([id]) => id === other.handoutId), [other.handoutId, "none", 0, 0]);
});

test("檢查停下來等講師回答問題時，講義清單的狀態也是這樣", async () => {
  const checker = newChecker({ ask: fakeAgent({ concepts: [{ ...found("累加表", 1), maybe_same_as: "前綴和" }] }) });
  await checker.addConcepts(["前綴和"], { taught: true });
  const { versionId } = await checker.importHandout({ sourceKind: "pdf", source: "a.pdf", title: "a", content: "用累加表。" });
  assert.equal((await checker.runCheck(versionId)).status, "asking");
  assert.equal((await checker.listCheckStates())[0].status, "asking");
});

test("講義清單的檢查狀態：只拆解過、還沒檢查完的，不是停在一半", async () => {
  const checker = newChecker({ ask: fakeAgent({ concepts: [] }) });
  const { versionId } = await checker.importHandout({ sourceKind: "pdf", source: "a.pdf", title: "a", content: "用前綴和。" });
  await checker.breakDown(versionId);
  assert.equal((await checker.listCheckStates())[0].status, "ready");
  await checker.runCheck(versionId);
  assert.equal((await checker.listCheckStates())[0].status, "done");
});

test("真的 shell/db.py 也可以做決定、改變決定，和讀檢查狀態", async t => {
  const start = await checked({ sql: shellDatabase(t) }), { checker, versionId, ids } = start;
  await checker.acceptSuggestion(ids[0], { text: "先教前綴和。" });
  await checker.ignoreSuggestion(ids[0], { reason: "教過了" });
  await checker.acceptSuggestion(ids[1]);
  await checker.acceptSuggestion(ids[2]);
  await checker.undecideSuggestion(ids[2]);
  assert.deepEqual((await decisions(start)).map(one => one?.choice ?? null), ["ignored", "accepted", null]);
  assert.equal((await checker.getChangeList(versionId)).length, 1);
  assert.equal((await checker.listCheckStates())[0].undecided, 1);
});
