// 講義：匯入、清單和讀取。一份講義可以有很多版本，每一個版本是 handout_versions 的一筆，不會再改。

import { CheckerError } from "./error.mjs";
import { noteLink, readNote } from "./hackmd.mjs";
import { titleOf, visibleText } from "./markdown.mjs";
import { originalPdf, readPdf } from "./pdf.mjs";

export function handouts({ sql, fetch }) {
  // 貼上公開的 HackMD 連結。回傳 {status, handoutId, versionId}，status 是：
  // "new" 新的講義、"updated" 同一份講義的新版本、"same" 內容和上次一樣，沒有存新的版本。
  async function importHackmd(link) {
    const source = noteLink(link);
    const markdown = await readNote(source, fetch);
    // 註解連存都不存：檢查時不會讀到，app.db 公開時也不會跟著公開
    return importHandout({ sourceKind: "hackmd", source, title: titleOf(markdown), content: visibleText(markdown) });
  }

  // 上傳一個 PDF（網頁的 File）。回傳的和 importHackmd 一樣。檔名一樣，就是同一份講義。
  async function importPdf(file) {
    const { pages, fileId } = await readPdf(file, fetch);
    return importHandout({
      sourceKind: "pdf", source: file.name, title: file.name.replace(/\.pdf$/i, "").trim() || "沒有標題的講義",
      content: textOf(pages), fileId,
    });
  }

  // 從同一個來源再匯入一份講義，它不會開始檢查。HackMD 用原本的連結。PDF 要講師再選一次檔案（file），檔名不同也當成這一份講義。
  // 回傳的和 importHackmd 一樣，再加一種 status："same_text"，PDF 的檔案不同，但是文字和上次一樣。
  // 這時候還沒有存，因為新的版本會從還沒檢查開始。講師說還是要時，再用 evenSameText 呼叫一次。
  async function reimport(handoutId, { file = null, evenSameText = false } = {}) {
    const [last] = await sql("SELECT * FROM handout_versions WHERE handout_id = ? ORDER BY id DESC LIMIT 1", [handoutId]);
    if (!last) throw notFound();
    if (last.source_kind === "hackmd") return importHackmd(last.source);
    if (!file) throw new CheckerError("no_file", "還沒有選檔案。請先選改好的 PDF，再試一次。");
    const { pages, fileId } = await readPdf(file, fetch), content = textOf(pages);
    if (content === last.content && fileId !== last.file_id && !evenSameText) {
      return { status: "same_text", handoutId, versionId: last.id };
    }
    return importHandout({ sourceKind: "pdf", source: last.source, title: last.title, content, fileId });
  }

  // 存一個版本。同一種來源、同一個 source，就是同一份講義。
  // 全部在一句 SQL 裡，所以不會只存一半，兩個分頁同時匯入也不會變成兩份。
  async function importHandout({ sourceKind, source, title, content, fileId = null }) {
    if (!content.trim()) throw new CheckerError("empty", "這份講義沒有文字，所以沒有匯入。請確認原始講義有內容，再匯入一次。");
    const [added] = await sql(
      `WITH incoming (source_kind, source, title, content, file_id) AS (VALUES (?, ?, ?, ?, ?)),
            known AS (SELECT v.handout_id, v.content, v.file_id FROM handout_versions v
                      JOIN incoming i ON v.source_kind = i.source_kind AND v.source = i.source
                      ORDER BY v.id DESC LIMIT 1)
       INSERT INTO handout_versions (handout_id, source_kind, source, title, content, file_id)
       SELECT COALESCE((SELECT handout_id FROM known),
                       (SELECT COALESCE(MAX(handout_id), 0) + 1 FROM handout_versions)),
              source_kind, source, title, content, file_id
       FROM incoming WHERE content IS NOT (SELECT content FROM known) OR file_id IS NOT (SELECT file_id FROM known)
       RETURNING id, handout_id`, [sourceKind, source, title, content, fileId]);
    const [latest, before] = await sql(
      `SELECT id, handout_id FROM handout_versions WHERE source_kind = ? AND source = ? ORDER BY id DESC LIMIT 2`,
      [sourceKind, source]);
    const status = !added ? "same" : before ? "updated" : "new";
    return { status, handoutId: latest.handout_id, versionId: (added || latest).id };
  }

  // 每一份講義最新的版本，最近匯入的在前面。
  async function listHandouts() {
    const rows = await sql(
      `SELECT id, handout_id, source_kind, source, title, file_id, imported_at FROM handout_versions
       WHERE id IN (SELECT MAX(id) FROM handout_versions GROUP BY handout_id) ORDER BY id DESC`);
    return rows.map(handout);
  }

  // 一份講義的一個版本，沒有給 versionId 時是最新的。lines[0] 是第 1 行。versions 是全部的版本，新的在前面。
  async function getHandout(handoutId, versionId = null) {
    const versions = await sql(
      "SELECT id, imported_at FROM handout_versions WHERE handout_id = ? ORDER BY id DESC", [handoutId]);
    const [row] = await sql(
      "SELECT * FROM handout_versions WHERE handout_id = ? AND id = ?", [handoutId, versionId ?? versions[0]?.id ?? null]);
    if (!row) throw notFound();
    return {
      ...handout(row),
      lines: row.content.split("\n"),
      versions: versions.map(version => ({ versionId: version.id, importedAt: version.imported_at })),
    };
  }

  return { importHackmd, importPdf, reimport, importHandout, listHandouts, getHandout };
}

const textOf = pages => pages.join("\n\n");   // 兩頁中間空一行

const notFound = () => new CheckerError("no_handout", "找不到這份講義。請回到講義清單，再選一次。");

function handout(row) {
  return {
    handoutId: row.handout_id,
    versionId: row.id,
    title: row.title,
    sourceKind: row.source_kind,
    sourceUrl: row.source_kind === "hackmd" ? row.source : row.file_id ? originalPdf(row.id) : null,   // null：PDF 的檔案刪掉了
    fileName: row.source_kind === "pdf" ? row.source : null,
    importedAt: row.imported_at,
  };
}
