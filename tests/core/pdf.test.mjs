import assert from "node:assert/strict";
import { test } from "node:test";
import { createChecker } from "../../stage/checker/core.mjs";
import { fakePdfReader, temporaryDatabase } from "./helpers.mjs";

function pdfChecker(answers) {
  const sql = temporaryDatabase();
  return createChecker({ sql, fetch: fakePdfReader(sql, answers) });
}

test("上傳 PDF 後，講義在清單裡，讀得到每一頁的文字，也打得開原始的檔案", async () => {
  const checker = pdfChecker({ "檔案一": ["迴圈入門\n重複做同一件事。", "第二頁"] });
  const imported = await checker.importPdf(new File(["檔案一"], "迴圈入門.PDF"));
  assert.equal(imported.status, "new");

  const [handout, ...others] = await checker.listHandouts();
  assert.deepEqual(others, []);
  assert.equal(handout.title, "迴圈入門");
  assert.equal(handout.sourceKind, "pdf");
  assert.equal(handout.sourceUrl, `/api/handouts/pdf/${imported.versionId}`);

  const opened = await checker.getHandout(imported.handoutId);
  assert.deepEqual(opened.lines, ["迴圈入門", "重複做同一件事。", "", "第二頁"]);
  assert.equal(opened.sourceUrl, handout.sourceUrl);
});

test("同一個檔名再上傳一次，是同一份講義的新版本；只有圖片改變時也是", async () => {
  const checker = pdfChecker({ "第一版": ["迴圈"], "只改圖片": ["迴圈"], "別份": ["迴圈"] });
  const first = await checker.importPdf(new File(["第一版"], "迴圈.pdf"));
  const again = await checker.importPdf(new File(["第一版"], "迴圈.pdf"));
  assert.deepEqual(again, { ...first, status: "same" });

  const second = await checker.importPdf(new File(["只改圖片"], "迴圈.pdf"));
  assert.equal(second.status, "updated");
  assert.equal(second.handoutId, first.handoutId);
  const before = await checker.getHandout(first.handoutId, first.versionId);
  assert.equal(before.sourceUrl, `/api/handouts/pdf/${first.versionId}`, "以前的版本打開以前的檔案");

  const other = await checker.importPdf(new File(["別份"], "陣列.pdf"));
  assert.equal(other.status, "new");
  assert.equal((await checker.listHandouts()).length, 2);
});

test("後端說檔案不能用時，顯示它的原因，清單裡沒有多出講義", async () => {
  const checker = pdfChecker({ "掃描": { status: 422, error: "這份 PDF 不能匯入：裡面沒有文字。", code: "no_text" } });
  await assert.rejects(checker.importPdf(new File(["掃描"], "掃描.pdf")),
    { name: "CheckerError", code: "no_text", message: "這份 PDF 不能匯入：裡面沒有文字。" });
  assert.deepEqual(await checker.listHandouts(), []);
});

test("別的電腦不能上傳：說明要用哪一台電腦", async () => {
  const refused = { status: 403, error: "只有開這個專案的電腦可以聊天。", code: "not_this_computer", url: "http://127.0.0.1:8790/" };
  await assert.rejects(pdfChecker({ "檔案": refused }).importPdf(new File(["檔案"], "迴圈.pdf")),
    { code: "not_this_computer", message: "只有開這個專案的電腦可以上傳 PDF。如果這就是那台電腦，請改開 http://127.0.0.1:8790/。" });
});

test("後端沒有回答，或回答看不懂時，說明原因", async () => {
  await assert.rejects(pdfChecker({}).importPdf(new File(["檔案"], "迴圈.pdf")), { name: "CheckerError", code: "no_answer" });
  const old = createChecker({ sql: temporaryDatabase(), fetch: async () => new Response("Not Found", { status: 404 }) });
  await assert.rejects(old.importPdf(new File(["檔案"], "迴圈.pdf")), { name: "CheckerError", code: "no_answer" });
});
