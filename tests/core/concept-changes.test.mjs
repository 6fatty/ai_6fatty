// 合併和細分。每一個測試都跑兩次：一次用 Node 的資料庫，一次用真的 shell/db.py，因為網頁的 SQL 會經過它的規則。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { newChecker, shellDatabase, temporaryDatabase } from "./helpers.mjs";

for (const [where, database] of [["Node 的資料庫", temporaryDatabase], ["shell/db.py", shellDatabase]]) {
  describe(where, () => {
    // 建立概念。wanted 是「名稱 → { taught, aliases }」，回傳「名稱 → 概念的 id」
    async function start(t, wanted, options) {
      const checker = newChecker({ sql: database(t, options) }), ids = {};
      for (const [name, { taught = false, aliases = [] }] of Object.entries(wanted)) {
        const [{ conceptId }] = await checker.addConcepts([name], { taught });
        ids[name] = conceptId;
        for (const alias of aliases) await checker.addAlias(conceptId, alias);
      }
      return { checker, ids };
    }

    test("合併後，被合併的名稱和它的別名都變成留下的概念的別名", async t => {
      const { checker, ids } = await start(t, {
        "二分搜": { taught: true, aliases: ["二分搜尋"] },
        "binary search": { taught: true, aliases: ["bisection", "折半搜尋"] },
        "迴圈": {},
      });
      const before = await checker.listConcepts();
      await checker.mergeConcepts(ids["二分搜"], ids["binary search"]);
      const kept = before.find(concept => concept.name === "二分搜");
      const after = await checker.listConcepts();
      assert.deepEqual(after.map(concept => concept.name).sort(), ["二分搜", "迴圈"].sort());
      const merged = after.find(concept => concept.name === "二分搜");
      assert.deepEqual({ ...merged, aliases: new Set(merged.aliases) },
        { ...kept, aliases: new Set(["二分搜尋", "binary search", "bisection", "折半搜尋"]) });
      assert.deepEqual(after.find(concept => concept.name === "迴圈"), before.find(concept => concept.name === "迴圈"));
    });

    for (const [keep, gone] of [["教過的", "沒教過的"], ["沒教過的", "教過的"]]) {
      test(`只有一個教過時，由講師決定合併後算不算教過（留下${keep}）`, async t => {
        for (const taught of [true, false]) {
          const { checker, ids } = await start(t, { "教過的": { taught: true }, "沒教過的": {} });
          const { taughtAt } = (await checker.listConcepts()).find(concept => concept.name === "教過的");
          await assertRefused(checker, () => checker.mergeConcepts(ids[keep], ids[gone]), "undecided", "教過");
          await checker.mergeConcepts(ids[keep], ids[gone], { taught });
          assert.deepEqual(await checker.listConcepts(),
            [{ conceptId: ids[keep], name: keep, taught, taughtAt: taught ? taughtAt : null, aliases: [gone] }]);
        }
      });
    }

    test("合併到一半失敗時，清單和原本一樣", async t => {
      const { checker, ids } = await start(t, { "甲": { taught: true }, "乙": { aliases: ["乙一", "乙二"] } }, {
        // 已經有兩個名稱變成甲的別名時才失敗，所以真的是做到一半
        broken: `CREATE TRIGGER broken AFTER UPDATE ON concept_names
          WHEN (SELECT COUNT(*) FROM concept_names WHERE alias_of = (SELECT id FROM concept_names WHERE name = '甲')) = 2
          BEGIN SELECT RAISE(ABORT, 'broken'); END;`,
      });
      const before = await checker.listConcepts();
      await assert.rejects(checker.mergeConcepts(ids["甲"], ids["乙"], { taught: true }), /broken/);
      assert.deepEqual(await checker.listConcepts(), before);
    });

    test("不能合併已經不在的概念，也不能和自己合併", async t => {
      const { checker, ids } = await start(t, { "甲": {}, "乙": {}, "丙": {} });
      await checker.deleteConcept(ids["丙"]);
      await assertRefused(checker, () => checker.mergeConcepts(ids["甲"], ids["丙"]), "no_concept");
      await assertRefused(checker, () => checker.mergeConcepts(ids["丙"], ids["甲"]), "no_concept");
      await assertRefused(checker, () => checker.mergeConcepts(ids["甲"], ids["甲"]), "same_concept");
    });

    const shown = async checker => Object.fromEntries((await checker.listConcepts())
      .map(({ name, taught, aliases }) => [name, { taught, aliases }]));

    test("細分後，新的概念取代原本的，教過沒有和別名都照講師的決定", async t => {
      const { checker, ids } = await start(t, {
        "二分搜": { taught: true, aliases: ["binary search", "lower_bound", "折半搜尋"] },
        "迴圈": { taught: true, aliases: ["loop"] },
      });
      const added = await checker.splitConcept(ids["二分搜"], {
        parts: [{ name: " 基本  寫法 ", taught: true }, { name: "邊界處理", taught: false }],
        aliases: { "binary search": 0, "lower_bound": 1, "折半搜尋": null },
      });
      assert.deepEqual(await shown(checker), {
        "基本 寫法": { taught: true, aliases: ["binary search"] },
        "邊界處理": { taught: false, aliases: ["lower_bound"] },
        "迴圈": { taught: true, aliases: ["loop"] },
      });
      const concepts = await checker.listConcepts();
      assert.deepEqual(added, ["基本 寫法", "邊界處理"].map(name =>
        ({ conceptId: concepts.find(concept => concept.name === name).conceptId, name })));
      assert.match(concepts.find(concept => concept.name === "基本 寫法").taughtAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
      await checker.addConcepts(["二分搜", "折半搜尋"], { taught: false });   // 沒有留下的名稱都空出來了
    });

    test("細分後，原本的 id 和沒有保留的別名的 id 不會變成另一個概念", async t => {
      const { checker, ids } = await start(t, { "迴圈": {}, "二分搜": {}, "binary search": {} });
      await checker.mergeConcepts(ids["二分搜"], ids["binary search"]);
      const added = await checker.splitConcept(ids["二分搜"], {
        parts: [{ name: "基本寫法", taught: false }, { name: "邊界處理", taught: false }], aliases: { "binary search": null },
      });
      for (const { conceptId } of added) assert.ok(!Object.values(ids).includes(conceptId));
    });

    test("新的概念可以用原本的名稱，或沒有保留的別名", async t => {
      const { checker, ids } = await start(t, { "二分搜": { taught: true, aliases: ["binary search"] } });
      await checker.splitConcept(ids["二分搜"], {
        parts: [{ name: "二分搜", taught: false }, { name: "Binary Search", taught: true }], aliases: { "binary search": null },
      });
      assert.deepEqual(await shown(checker), { "二分搜": { taught: false, aliases: [] }, "Binary Search": { taught: true, aliases: [] } });
    });

    test("細分到一半失敗時，清單和原本一樣", async t => {
      const { checker, ids } = await start(t, { "二分搜": { taught: true, aliases: ["binary search"] }, "迴圈": { aliases: ["loop"] } });
      // 第二個新的概念才重複，那時原本的概念已經刪了，第一個也加好了
      await assertRefused(checker, () => checker.splitConcept(ids["二分搜"], {
        parts: [{ name: "二分搜", taught: true }, { name: "LOOP", taught: true }], aliases: { "binary search": 0 },
      }), "name_taken", "「loop」已經是「迴圈」的別名");
    });

    test("細分時還沒決定好的，說明少了什麼，什麼都不改", async t => {
      const { checker, ids } = await start(t, { "二分搜": { taught: true, aliases: ["binary search"] } });
      const parts = [{ name: "基本寫法", taught: true }, { name: "邊界處理", taught: false }], aliases = { "binary search": 0 };
      const refused = (choices, code, ...said) =>
        assertRefused(checker, () => checker.splitConcept(ids["二分搜"], { parts, aliases, ...choices }), code, ...said);
      await refused({ parts: [parts[0], { name: "邊界處理" }] }, "undecided", "「邊界處理」", "教過");
      await refused({ aliases: {} }, "undecided", "「binary search」");
      await refused({ aliases: { "binary search": 2 } }, "undecided", "「binary search」");
      await refused({ parts: [parts[0]] }, "too_few_parts", "兩個");
      await refused({ parts: [...parts, { name: " ", taught: true }] }, "no_name");
      await refused({ parts: [parts[0], { ...parts[0] }] }, "name_repeated", "「基本寫法」");
      await refused({ parts: [parts[0], { name: "BINARY search", taught: true }] }, "name_repeated", "「BINARY search」");
      await checker.deleteConcept(ids["二分搜"]);
      await refused({}, "no_concept");
    });
  });
}

test("按下細分時，別的分頁剛好加了別名：不細分，也不弄丟那個別名", async () => {
  const sql = temporaryDatabase(), other = newChecker({ sql });
  const [{ conceptId }] = await other.addConcepts(["二分搜"], { taught: true });
  const checker = newChecker({ sql: async (statement, params) => {
    if (!statement.startsWith("SELECT")) await other.addAlias(conceptId, "binary search");
    return sql(statement, params);
  } });
  await assert.rejects(checker.splitConcept(conceptId, { parts: [{ name: "基本寫法", taught: true }, { name: "邊界處理", taught: true }] }),
    { name: "CheckerError", code: "concept_changed" });
  assert.deepEqual((await other.listConcepts()).map(({ name, aliases }) => ({ name, aliases })), [{ name: "二分搜", aliases: ["binary search"] }]);
});

async function assertRefused(checker, work, code, ...said) {
  const before = await checker.listConcepts();
  await assert.rejects(work, error => {
    assert.equal(error.name, "CheckerError", error.stack);
    assert.equal(error.code, code);
    for (const text of [...said, "請"]) assert.ok(error.message.includes(text), `「${error.message}」要說「${text}」`);
    return true;
  });
  assert.deepEqual(await checker.listConcepts(), before, "清單要和原本一樣");
}
