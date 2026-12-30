import assert from "node:assert/strict";
import { test } from "node:test";
import { newChecker, temporaryDatabase } from "./helpers.mjs";

// 只留下畫面看得到的：名稱、教過沒有、別名
const shown = async checker => (await checker.listConcepts()).map(({ name, taught, aliases }) => ({ name, taught, aliases }));

test("一次輸入幾個概念，馬上是已教概念，重新打開後還在", async () => {
  const sql = temporaryDatabase();
  const checker = newChecker({ sql });
  assert.deepEqual(await checker.listConcepts(), []);
  const added = await checker.addConcepts("迴圈\n  binary   search \n\n變數、輸入輸出，條件判斷\n迴圈", { taught: true });
  assert.deepEqual(added.map(concept => concept.name), ["迴圈", "binary search", "變數", "輸入輸出", "條件判斷"]);

  const concepts = await newChecker({ sql }).listConcepts();
  assert.deepEqual(new Set(concepts.map(concept => concept.name)), new Set(["迴圈", "binary search", "變數", "輸入輸出", "條件判斷"]));
  for (const concept of concepts) {
    assert.equal(concept.taught, true);
    assert.match(concept.taughtAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    assert.deepEqual(concept.aliases, []);
  }
});

const idOf = async (checker, name) => (await checker.listConcepts()).find(concept => concept.name === name).conceptId;

test("一個概念可以有幾個別名，也可以拿掉", async () => {
  const checker = newChecker();
  const [{ conceptId }] = await checker.addConcepts(["二分搜", "迴圈"], { taught: false });
  await checker.addAlias(conceptId, " binary  search ");
  await checker.addAlias(conceptId, "二分搜尋");
  const named = async name => (await shown(checker)).find(concept => concept.name === name);
  assert.deepEqual((await named("二分搜")).aliases, ["binary search", "二分搜尋"]);
  assert.deepEqual((await named("迴圈")).aliases, []);
  assert.equal((await checker.listConcepts()).length, 2);

  await checker.removeAlias(conceptId, "binary search");
  assert.deepEqual((await named("二分搜")).aliases, ["二分搜尋"]);
  await checker.addConcepts(["binary search"], { taught: false });   // 名稱空出來了
});

async function assertRefused(checker, work, code, ...said) {
  const before = await checker.listConcepts();
  await assert.rejects(work, error => {
    assert.equal(error.name, "CheckerError");
    assert.equal(error.code, code);
    for (const text of [...said, "請"]) assert.ok(error.message.includes(text), `「${error.message}」要說「${text}」`);
    return true;
  });
  assert.deepEqual(await checker.listConcepts(), before, "清單要和原本一樣");
}

test("名稱重複時，說明已經屬於誰，而且什麼都不改", async () => {
  const checker = newChecker();
  const [search, loop] = await checker.addConcepts(["二分搜", "迴圈"], { taught: true });
  await checker.addAlias(search.conceptId, "Binary Search");

  // 新增：和主要名稱、別名重複。一次輸入幾個時，其他的也不新增
  await assertRefused(checker, checker.addConcepts("陣列\n迴圈\nbinary search", { taught: true }), "name_taken",
    "「迴圈」已經是一個概念", "「Binary Search」已經是「二分搜」的別名");
  // 別名：和別的概念、別的別名、自己重複
  await assertRefused(checker, checker.addAlias(loop.conceptId, "二分搜"), "name_taken", "「二分搜」已經是一個概念");
  await assertRefused(checker, checker.addAlias(loop.conceptId, "BINARY SEARCH"), "name_taken", "「二分搜」的別名");
  await assertRefused(checker, checker.addAlias(loop.conceptId, "迴圈"), "name_taken", "「迴圈」已經是一個概念");
});

test("改名後還是同一個概念：別名和教過的時間都留著", async () => {
  const checker = newChecker();
  const [{ conceptId }] = await checker.addConcepts(["vector", "迴圈"], { taught: true });
  await checker.addAlias(conceptId, "動態陣列");
  const { taughtAt } = (await checker.listConcepts()).find(concept => concept.conceptId === conceptId);

  await checker.renameConcept(conceptId, " Vector ");   // 只改大小寫
  await checker.renameConcept(conceptId, "可變長度陣列");
  assert.deepEqual((await checker.listConcepts()).find(concept => concept.conceptId === conceptId),
    { conceptId, name: "可變長度陣列", taught: true, taughtAt, aliases: ["動態陣列"] });

  await assertRefused(checker, checker.renameConcept(conceptId, "迴圈"), "name_taken", "「迴圈」已經是一個概念");
  await assertRefused(checker, checker.renameConcept(conceptId, "動態陣列"), "name_taken", "「可變長度陣列」的別名");
});

test("講師決定概念教過沒有，可以改回來", async () => {
  const checker = newChecker();
  const [{ conceptId }] = await checker.addConcepts(["遞迴"], { taught: false });
  const only = async () => (await checker.listConcepts())[0];
  assert.equal((await only()).taught, false);
  assert.equal((await only()).taughtAt, null);
  await checker.setTaught(conceptId, true);
  assert.equal((await only()).taught, true);
  assert.match((await only()).taughtAt, /^\d{4}-/);
  await checker.setTaught(conceptId, false);
  assert.equal((await only()).taught, false);
});

test("刪除概念時，它的別名也一起刪除，其他的概念不變", async () => {
  const checker = newChecker();
  const [search] = await checker.addConcepts(["二分搜", "迴圈"], { taught: true });
  await checker.addAlias(search.conceptId, "binary search");
  await checker.deleteConcept(search.conceptId);
  assert.deepEqual(await shown(checker), [{ name: "迴圈", taught: true, aliases: [] }]);
  await checker.addConcepts(["二分搜", "binary search"], { taught: false });   // 兩個名稱都空出來了
});

test("沒有名稱時，說明要輸入什麼", async () => {
  const checker = newChecker();
  const [{ conceptId }] = await checker.addConcepts(["迴圈"], { taught: true });
  await assertRefused(checker, checker.addConcepts(" \n、", { taught: true }), "no_name");
  await assertRefused(checker, checker.renameConcept(conceptId, " "), "no_name");
  await assertRefused(checker, checker.addAlias(conceptId, ""), "no_name");
});

test("概念在別的分頁刪掉了：說明找不到，不當成已經改好", async () => {
  const checker = newChecker();
  const [{ conceptId }] = await checker.addConcepts(["迴圈", "陣列"], { taught: true });
  await checker.deleteConcept(conceptId);
  await assertRefused(checker, checker.renameConcept(conceptId, "for 迴圈"), "no_concept");
  await assertRefused(checker, checker.setTaught(conceptId, false), "no_concept");
  await assertRefused(checker, checker.addAlias(conceptId, "for 迴圈"), "no_concept");
  await assertRefused(checker, checker.deleteConcept(conceptId), "no_concept");
});

test("匯入講義不會讓任何概念變成已教概念", async () => {
  const checker = newChecker({ notes: { "https://hackmd.io/abc123/download": "# 遞迴\n\n函式呼叫自己。也會用到迴圈。" } });
  await checker.addConcepts(["遞迴"], { taught: false });
  await checker.importHackmd("https://hackmd.io/abc123");
  assert.deepEqual(await shown(checker), [{ name: "遞迴", taught: false, aliases: [] }]);
});
