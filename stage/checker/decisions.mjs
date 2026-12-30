// 講師對每一條建議的決定，和修改清單。這裡只記下決定，永遠不改講義。

import { CheckerError } from "./error.mjs";

export function decisions({ sql, getCheck }) {
  // 接受一條建議。給 text 時是修改後接受：text 是講師寫的文字，開頭的空格留著，因為可能是程式碼。
  async function acceptSuggestion(suggestionId, { text = null } = {}) {
    if (text !== null && !text.trim()) {
      throw new CheckerError("no_text", "還沒有寫文字。請先寫要換上的文字，或直接按「接受」。");
    }
    await decide(suggestionId, { choice: "accepted", text: text?.replace(/^(\s*\n)+/, "").trimEnd() });
  }

  // 忽略一條建議，原因可以不填。
  async function ignoreSuggestion(suggestionId, { reason = "" } = {}) {
    await decide(suggestionId, { choice: "ignored", reason: reason.trim() || null });
  }

  // 改回還沒決定。
  async function undecideSuggestion(suggestionId) {
    await sql("DELETE FROM decisions WHERE suggestion_id = ?", [suggestionId]);
  }

  // 一條建議只有一個決定，所以再決定一次就是改變決定。
  async function decide(suggestionId, { choice, text = null, reason = null }) {
    const [decided] = await sql(
      `INSERT INTO decisions (suggestion_id, choice, text, reason) SELECT id, ?, ?, ? FROM suggestions WHERE id = ? AND NOT left_out
       ON CONFLICT (suggestion_id) DO UPDATE SET choice = excluded.choice, text = excluded.text, reason = excluded.reason,
         decided_at = excluded.decided_at
       RETURNING suggestion_id`, [choice, text, reason, suggestionId]);
    if (!decided) throw new CheckerError("no_suggestion", "找不到這條建議，決定沒有存。請重新整理這一頁，再試一次。");
  }

  // 這個版本最近一次檢查的修改清單：接受的建議，照行號排。original 是那一行的原文，
  // text 是要換上的文字，沒有時是 null。其他的欄位和 getCheck 的建議一樣。
  async function getChangeList(versionId) {
    const accepted = (await getCheck(versionId))?.suggestions.filter(one => one.decision?.choice === "accepted") ?? [];
    if (!accepted.length) return [];
    const [{ content }] = await sql("SELECT content FROM handout_versions WHERE id = ?", [versionId]);
    const lines = content.split("\n");
    return accepted.sort((a, b) => a.line - b.line)
      .map(({ decision, ...one }) => ({ ...one, original: lines[one.line - 1], text: decision.text }));
  }

  return { acceptSuggestion, ignoreSuggestion, undecideSuggestion, getChangeList };
}
