// 改好講義以後重新檢查：忽略過而且原文沒變的建議不再列出，改過的地方重新判斷。

import assert from "node:assert/strict";
import { test } from "node:test";
import { createChecker } from "../../stage/checker/core.mjs";
import { fakeAgent, fakePdfReader, newChecker, shellDatabase, temporaryDatabase } from "./helpers.mjs";

const found = (name, line, more = {}) =>
  ({ name, aliases: [], maybe_same_as: null, first_use_line: line, explained_line: null, quote: name, importance: "main", ...more });

const LINES = ["# 區間和", "用前綴和算出來。", "再寫一個迴圈。"];
const BOTH = [found("前綴和", 2), found("迴圈", 3)];

// 一份講義。check(每一行, 拆解員找到的概念) 匯入一個版本並檢查。內容一樣時，是同一個版本再檢查一次
function handout({ sql = temporaryDatabase(), source = "https://hackmd.io/test" } = {}) {
  const answers = [], checker = newChecker({ sql, ask: async (...asked) => fakeAgent(...answers.splice(0))(...asked) });
  const check = async (lines, concepts) => {
    const { versionId } = await checker.importHandout({ sourceKind: "hackmd", source, title: "測試", content: lines.join("\n") });
    answers.push({ concepts });
    return checker.runCheck(versionId);
  };
  return { sql, checker, check };
}

const names = list => list.map(one => one.concept);
const idOf = (check, concept) => check.suggestions.find(one => one.concept === concept).suggestionId;

test("忽略過的建議，原文沒變時不再列出，只有行號改變也一樣；看得到少列了哪幾條和以前寫的原因", async () => {
  const { sql, checker, check } = handout();
  const first = await check(LINES, BOTH);
  assert.deepEqual(first.leftOut, []);
  await checker.ignoreSuggestion(idOf(first, "前綴和"), { reason: "上課會講" });

  const second = await check(["# 區間和", "新的一段。", "", "用前綴和算出來。", "再寫一個迴圈。"], [found("前綴和", 4), found("迴圈", 5)]);
  assert.deepEqual([second.status, names(second.suggestions), second.undecided], ["done", ["迴圈"], 1]);
  assert.deepEqual(second.leftOut.map(({ kind, concept, line, ignoredReason }) => [kind, concept, line, ignoredReason]), [["untaught", "前綴和", 4, "上課會講"]]);
  assert.deepEqual(await newChecker({ sql }).getCheck(second.versionId), second, "重新整理以後一樣");
  const [state] = await checker.listCheckStates();
  assert.deepEqual([state.status, state.suggestions, state.undecided, state.leftOut], ["done", 1, 1, 1]);
});

// 忽略第一次檢查的「前綴和」，再用新的內容檢查一次
async function ignoredOnce({ first = LINES, concepts = BOTH, before = () => {}, ...options } = {}) {
  const start = handout(options);
  await before(start.checker);
  const old = await start.check(first, concepts);
  await start.checker.ignoreSuggestion(idOf(old, "前綴和"));
  return { ...start, old };
}

test("那一行的原文變了就重新判斷：還有問題時再列出，改好了就沒有", async () => {
  const { check } = await ignoredOnce();
  const worse = await check(["# 區間和", "用前綴和馬上算出來。", "再寫一個迴圈。"], BOTH);
  assert.deepEqual([names(worse.suggestions), worse.leftOut], [["前綴和", "迴圈"], []]);
  const fixed = await check(["# 區間和", "先把數字加起來。", "再寫一個迴圈。"], [found("迴圈", 3)]);
  assert.deepEqual([names(fixed.suggestions), fixed.leftOut], [["迴圈"], []]);
});

test("同一行的別的概念、別的講義、接受的和沒決定的，都還是列出", async () => {
  const sql = temporaryDatabase(), { checker, check, old } = await ignoredOnce({ sql, first: ["用前綴和和迴圈。"], concepts: [found("前綴和", 1), found("迴圈", 1)] });
  await checker.acceptSuggestion(idOf(old, "迴圈"));
  const again = await check(["用前綴和和迴圈。", "新的"], [found("前綴和", 1), found("迴圈", 1), found("陣列", 1)]);
  assert.deepEqual([names(again.suggestions), names(again.leftOut)], [["迴圈", "陣列"], ["前綴和"]]);
  const other = await handout({ sql, source: "https://hackmd.io/other" }).check(["用前綴和和迴圈。"], [found("前綴和", 1)]);
  assert.deepEqual([names(other.suggestions), other.leftOut], [["前綴和"], []]);
});

test("中間的檢查已經少列過，後面的檢查還是不列；改掉又改回來也一樣", async () => {
  const { check } = await ignoredOnce();
  for (const extra of ["一", "二"]) assert.deepEqual(names((await check([...LINES, extra], BOTH)).leftOut), ["前綴和"]);
  assert.deepEqual((await check(["# 區間和", "用前綴和。", "再寫一個迴圈。"], BOTH)).leftOut, []);
  assert.deepEqual(names((await check(LINES, BOTH)).leftOut), ["前綴和"]);
  assert.deepEqual(names((await check(LINES, BOTH)).leftOut), ["前綴和"], "同一個版本再檢查一次");
});

test("講師後來改變決定時，照最後的決定", async () => {
  for (const change of ["acceptSuggestion", "undecideSuggestion"]) {
    const { checker, check, old } = await ignoredOnce();
    await checker[change](idOf(old, "前綴和"));
    assert.deepEqual((await check([...LINES, "新的"], BOTH)).leftOut, [], change);
  }
});

test("忽略以後概念改名、合併或加進清單，還是同一個；細分成新的概念就重新判斷", async () => {
  const listed = async checker => { await checker.addConcepts(["前綴和"], { taught: false }); };
  const idNow = async (checker, name) => (await checker.listConcepts()).find(one => one.name === name).conceptId;
  const later = {
    "改名": [listed, async checker => checker.renameConcept(await idNow(checker, "前綴和"), "累加和"), ["前綴和"]],
    "改名，講義也換成新的名稱": [listed, async checker => checker.renameConcept(await idNow(checker, "前綴和"), "累加和"), ["累加和"], "累加和"],
    "合併到別的概念": [listed, async checker => {
      const [{ conceptId }] = await checker.addConcepts(["累加和"], { taught: false });
      await checker.mergeConcepts(conceptId, await idNow(checker, "前綴和"));
    }, ["累加和"]],
    "後來才加進清單": [() => {}, listed, ["前綴和"]],
    "後來變成別名": [() => {}, async checker => {
      const [{ conceptId }] = await checker.addConcepts(["累加和"], { taught: false });
      await checker.addAlias(conceptId, "前綴和");
    }, ["累加和"]],
    "從清單刪除": [listed, async checker => checker.deleteConcept(await idNow(checker, "前綴和")), ["前綴和"]],
    "細分": [listed, async checker => checker.splitConcept(await idNow(checker, "前綴和"),
      { parts: [{ name: "一維的", taught: false }, { name: "二維的", taught: false }] }), [], "一維的"],
  };
  for (const [what, [before, change, leftOut, name = "前綴和"]] of Object.entries(later)) {
    const { checker, check } = await ignoredOnce({ before });
    await change(checker);
    assert.deepEqual(names((await check([...LINES, "新的"], [found(name, 2)])).leftOut), leftOut, what);
  }
});

test("概念不在清單裡、拆解員換一個說法時，看它寫的別名；沒有寫就當成不同的概念", async () => {
  const { check } = await ignoredOnce();
  const same = await check([...LINES, "一"], [found("Prefix sum", 2, { aliases: ["前綴和"], quote: "" })]);
  assert.deepEqual(names(same.leftOut), ["Prefix sum"]);
  assert.deepEqual((await check([...LINES, "二"], [found("累加和", 2)])).leftOut, []);
});

test("一樣的一行有兩個地方：都忽略過才全部不列；只忽略一個時，只有那個位置不列", async () => {
  // 兩個概念在兩行一樣的原文，後來合併，所以以前有兩條一樣的建議
  const same = ["甲", "用這個。", "乙", "用這個。"];
  const merged = async (ignore, lines, line) => {
    const { checker, check } = handout();
    const [one, other] = await checker.addConcepts(["前綴和", "累加和"], { taught: false });
    const old = await check(same, [found("前綴和", 2), found("累加和", 4)]);
    for (const name of ignore) await checker.ignoreSuggestion(idOf(old, name));
    await checker.mergeConcepts(one.conceptId, other.conceptId);
    return (await check(lines, [found("前綴和", line)])).leftOut.length;
  };
  assert.equal(await merged(["前綴和", "累加和"], ["用這個。"], 1), 1);
  assert.equal(await merged(["前綴和"], ["新的", ...same], 3), 1);
  assert.equal(await merged(["前綴和"], ["新的", ...same], 5), 0);
  assert.equal(await merged(["前綴和"], ["用這個。"], 1), 0, "看不出是哪一個時，再列出來");
});

test("少列的建議可以再列出來，變成還沒決定；以後也會列，直到再忽略一次。以前的檢查和決定不變", async () => {
  const { sql, checker, check, old } = await ignoredOnce();
  const before = await checker.getCheck(old.versionId);
  const second = await check([...LINES, "一"], BOTH), [{ suggestionId }] = second.leftOut;
  await assert.rejects(checker.acceptSuggestion(suggestionId), { code: "no_suggestion" });
  await checker.reopenSuggestion(suggestionId);
  const reopened = await checker.getCheck(second.versionId);
  assert.deepEqual([names(reopened.suggestions), reopened.leftOut, reopened.undecided], [["前綴和", "迴圈"], [], 2]);
  assert.equal(reopened.suggestions[0].decision, null);

  assert.deepEqual((await check([...LINES, "二"], BOTH)).leftOut, []);
  await checker.ignoreSuggestion(suggestionId);
  assert.deepEqual(names((await check([...LINES, "三"], BOTH)).leftOut), ["前綴和"]);
  assert.deepEqual(await newChecker({ sql }).getCheck(old.versionId), before);
  for (const id of [999, idOf(old, "前綴和")]) await assert.rejects(checker.reopenSuggestion(id), { name: "CheckerError", code: "no_suggestion" });
});

test("真的 shell/db.py 也比對得出忽略過的，也可以再列出來", async t => {
  const { checker, check } = await ignoredOnce({ sql: shellDatabase(t) });
  const second = await check([...LINES, "一"], BOTH);
  assert.deepEqual(names(second.leftOut), ["前綴和"]);
  await checker.reopenSuggestion(second.leftOut[0].suggestionId);
  assert.equal((await checker.listCheckStates())[0].leftOut, 0);
});

const NOTE = "https://hackmd.io/@club/sums", DOWNLOAD = `${NOTE}/download`;

test("從講義重新匯入 HackMD：用原本的連結，有改就是新的版本，沒改就說沒改；不會自己問 agent", async () => {
  const notes = { [DOWNLOAD]: "# 區間和\n用前綴和。" }, ask = fakeAgent(), checker = newChecker({ ask, notes });
  const first = await checker.importHackmd(NOTE);
  assert.deepEqual(await checker.reimport(first.handoutId), { ...first, status: "same" });

  notes[DOWNLOAD] = "# 區間和\n先把數字加起來。";
  const second = await checker.reimport(first.handoutId);
  assert.deepEqual([second.status, second.handoutId], ["updated", first.handoutId]);
  assert.deepEqual((await checker.getHandout(first.handoutId)).lines, ["# 區間和", "先把數字加起來。"]);
  assert.equal((await checker.getHandout(first.handoutId)).versions.length, 2);
  assert.equal(ask.asked.length, 0);

  delete notes[DOWNLOAD];
  await assert.rejects(checker.reimport(first.handoutId), { name: "CheckerError", code: "unreadable" });
  await assert.rejects(checker.reimport(99), { name: "CheckerError", code: "no_handout" });
});

test("從講義重新上傳 PDF：檔名不同也是同一份講義，以後照原本的檔名也認得", async () => {
  const sql = temporaryDatabase();
  const checker = createChecker({ sql, fetch: fakePdfReader(sql, { "第一版": ["用前綴和。"], "第二版": ["先加起來。"], "第三版": ["再加起來。"] }) });
  const first = await checker.importPdf(new File(["第一版"], "區間和.pdf"));
  await assert.rejects(checker.reimport(first.handoutId), { name: "CheckerError", code: "no_file" });
  assert.equal((await checker.getHandout(first.handoutId)).fileName, "區間和.pdf");

  const second = await checker.reimport(first.handoutId, { file: new File(["第二版"], "區間和 改.pdf") });
  assert.deepEqual([second.status, second.handoutId], ["updated", first.handoutId]);
  const now = await checker.getHandout(first.handoutId);
  assert.deepEqual([now.title, now.lines, now.versions.length], ["區間和", ["先加起來。"], 2]);
  const third = await checker.importPdf(new File(["第三版"], "區間和.pdf"));
  assert.deepEqual([third.status, third.handoutId], ["updated", first.handoutId]);
});

test("重新上傳的 PDF 只有圖片或檔案不同、文字一樣時，先不存；講師說要才存成新的版本", async () => {
  const sql = temporaryDatabase();
  const checker = createChecker({ sql, fetch: fakePdfReader(sql, { "第一版": ["用前綴和。"], "換了圖片": ["用前綴和。"] }) });
  const first = await checker.importPdf(new File(["第一版"], "區間和.pdf"));
  assert.equal((await checker.reimport(first.handoutId, { file: new File(["第一版"], "區間和.pdf") })).status, "same");

  const file = new File(["換了圖片"], "區間和.pdf");
  assert.deepEqual(await checker.reimport(first.handoutId, { file }), { ...first, status: "same_text" });
  assert.equal((await checker.getHandout(first.handoutId)).versions.length, 1);
  const kept = await checker.reimport(first.handoutId, { file, evenSameText: true });
  assert.equal(kept.status, "updated");
  assert.equal((await checker.getHandout(first.handoutId)).versionId, kept.versionId);
});
