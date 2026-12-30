// 檢查核心的測試共用的東西：套用真的 Migration 的暫時資料庫、假的 agent，和假的 HackMD。
// 只用 Node 內建的工具。資料庫在記憶體裡，不會碰到 stage/db/app.db。

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createChecker } from "../../stage/checker/core.mjs";

const MIGRATIONS = new URL("../../stage/db/migrations/", import.meta.url);

// 和網頁的 db.sql 一樣：讀取或有 RETURNING 時回傳 rows，其他的回傳 {changes, lastId}。
export function temporaryDatabase() {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  const number = name => Number(name.match(/^\d+/)[0]);
  const files = readdirSync(MIGRATIONS).filter(name => /^\d+.*\.sql$/.test(name));
  for (const name of files.sort((a, b) => number(a) - number(b))) {
    database.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
  }
  return async (sql, params = []) => {
    const statement = database.prepare(sql);
    if (statement.columns().length) return statement.all(...params).map(row => ({ ...row }));
    const { changes, lastInsertRowid } = statement.run(...params);
    return { changes, lastId: lastInsertRowid };
  };
}

// 照順序回答的假 agent。answers 是文字、物件（會變成 JSON）或要丟出的 Error。asked 記下問過什麼。
export function fakeAgent(...answers) {
  const ask = async (question, options = {}) => {
    ask.asked.push({ question, ...options });
    if (!answers.length) throw new Error("測試沒有準備這個問題的回答");
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  };
  ask.asked = [];
  return ask;
}

// 假的 HackMD。notes 是「/download 的網址 → 內容」，可以在測試中改。
// 沒有的筆記和真的瀏覽器一樣丟出 TypeError，因為 HackMD 的錯誤頁不讓別的網站讀。
export function fakeHackmd(notes) {
  return async url => {
    if (!(url in notes)) throw new TypeError("Failed to fetch");
    const note = notes[url];
    return note instanceof Response ? note.clone() : new Response(note, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
  };
}

export function newChecker({ sql = temporaryDatabase(), ask = fakeAgent(), notes = {} } = {}) {
  return createChecker({ sql, ask, fetch: fakeHackmd(notes) });
}

// 假的後端入口 POST /api/handouts/pdf。answers 是「檔案的內容 → 每一頁的文字」，或要回傳的錯誤 {status, error, code}。
// 和真的一樣，讀得出文字時先把檔案存進 handout_files，再回傳它的編號。
export function fakePdfReader(sql, answers) {
  return async (url, { method, body }) => {
    assert.deepEqual([method, url], ["POST", "/api/handouts/pdf"]);
    const content = await body.text(), answer = answers[content];
    if (!answer) throw new TypeError("Failed to fetch");
    if (answer.error) return Response.json(answer, { status: answer.status });
    const [{ id }] = await sql(`INSERT INTO handout_files (sha256, content) VALUES (?, ?)
      ON CONFLICT (sha256) DO UPDATE SET sha256 = excluded.sha256 RETURNING id`, [`of ${content}`, content]);
    return Response.json({ pages: answer, fileId: id });
  };
}
