// 重新檢查時，不再列出講師忽略過的建議：同一份講義、同一種問題、同一個概念，而且那一行的原文沒變。行號不算。
// 不再列出的也存成一筆建議（left_out），所以講師看得到少了哪幾條，也可以再列出來。

import { sameName } from "./concepts.mjs";
import { CheckerError } from "./error.mjs";
import { conceptNamed } from "./untaught.mjs";

export function ignored({ sql, listConcepts }) {
  // suggestions 是這次檢查找到的建議（untaught.mjs 的 findUntaught）。names 是它的概念的全部說法，沒有概念的那一種問題不用給。
  // 回傳要存的建議。忽略過的多了 ignored_by：講師忽略的是哪一條。
  async function noteIgnored(versionId, suggestions) {
    // 決定的時間和「再列出來」的時間，哪一個比較晚就看哪一個
    const rows = await sql(
      `SELECT s.*, c.version_id, d.choice, COALESCE(d.decided_at, s.reopened_at) AS said_at, COALESCE(n.alias_of, n.id) AS now_id
       FROM suggestions s JOIN checks c ON c.id = s.check_id JOIN handout_versions v ON v.id = c.version_id
            LEFT JOIN decisions d ON d.suggestion_id = s.id LEFT JOIN concept_names n ON n.id = s.concept_id
       WHERE v.handout_id = (SELECT handout_id FROM handout_versions WHERE id = ?)
       ORDER BY said_at DESC, s.check_id DESC, s.line, s.id`, [versionId]);
    const known = await listConcepts(), lines = await linesOf([versionId, ...rows.map(row => row.version_id)]);
    // 那時候清單裡還沒有的概念，現在可能有了
    const before = rows.map(row => ({ ...row, now_id: row.now_id ?? (row.concept && conceptNamed(known, row.concept)?.conceptId) ?? null }));
    return suggestions.map(({ names = [], ...one }) => {
      const mine = place(lines.get(versionId), one.line);
      const same = before.map(row => ({ ...row, ...place(lines.get(row.version_id), row.line) }))
        .filter(row => row.kind === one.kind && row.text === mine.text && sameConcept(row, one, names));
      return { ...one, ignored_by: ignoredBy(same, mine) };
    });
  }

  async function linesOf(versionIds) {
    const rows = await sql("SELECT id, content FROM handout_versions WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(versionIds)]);
    return new Map(rows.map(row => [row.id, row.content.split("\n").map(line => line.trimEnd())]));   // 行尾的空格看不見，不算改過
  }

  // 把一條不再列出的建議再列出來，變成還沒決定。以前的檢查和決定都不變，以後的檢查也會列出它，直到講師再忽略一次。
  async function reopenSuggestion(suggestionId) {
    const { changes } = await sql(
      "UPDATE suggestions SET reopened_at = COALESCE(reopened_at, datetime('now', 'localtime')) WHERE id = ? AND ignored_by IS NOT NULL", [suggestionId]);
    if (!changes) throw new CheckerError("no_suggestion", "找不到這條建議，所以沒有再列出來。請重新整理這一頁，再試一次。");
  }

  return { noteIgnored, reopenSuggestion };
}

// 這一行的原文，和原文一樣的幾行裡它是第幾個（nth）、一共有幾個（count）
function place(lines, line) {
  const text = lines[line - 1], same = lines.flatMap((other, index) => other === text ? [index + 1] : []);
  return { text, nth: same.indexOf(line), count: same.length };
}

// 改名和合併以後，用 id 看還是同一個。有一邊不在清單裡時，比那時候的名稱
function sameConcept(row, one, names) {
  if (row.now_id !== null && one.concept_id !== null) return row.now_id === one.concept_id;
  if (row.concept === null) return one.concept === null;
  return names.some(name => sameName(name, row.concept));
}

// same 是以前一樣的建議，最近決定的在前面。回傳講師忽略的那一條的 id，不是忽略過的時候是 null。
// 只看最近決定的那一次檢查。那一次有幾條一樣、講師只忽略其中幾條時，要在同一個位置才算，看不出是哪一條時就再列出來。
function ignoredBy(same, mine) {
  const latest = same.find(row => row.said_at !== null);
  if (!latest) return null;
  const then = same.filter(row => row.check_id === latest.check_id), all = rows => rows.length && rows.every(isIgnored);
  const here = then.filter(row => row.nth === mine.nth && row.count === mine.count);
  const [found] = all(here) ? here : all(then) ? then : [];
  if (!found) return null;
  return found.left_out ? found.ignored_by : found.id;
}

const isIgnored = row => row.choice === "ignored" || Boolean(row.left_out);
