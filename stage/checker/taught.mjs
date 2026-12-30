// 上完課更新已教概念：列出一個版本解釋過的概念，講師確認以後才存。

import { clean, sameName } from "./concepts.mjs";
import { CheckerError } from "./error.mjs";
import { conceptNamed, groupUses } from "./untaught.mjs";

export function taught({ sql, breakdown, listDifferent, listConcepts }) {
  // 這個版本解釋過的概念，照解釋的行號排。還沒拆解過時是 null。它不會問 agent，也不改資料。
  //   conceptId    清單裡的概念，還沒有時是 null
  //   name         清單裡的主要名稱，還沒有時是講義的說法
  //   taught       已經是已教概念
  //   maybeSameAs  拆解員不確定它是不是清單裡的這個概念，講師也還沒回答。其他時候是 null。程式不合併，由講師決定
  async function listExplained(versionId) {
    const found = await breakdown(versionId);
    if (!found) return null;
    const known = await listConcepts(), different = await listDifferent();
    return groupUses(found, known, different).filter(group => group.explainedLine !== null).map(({ uses, first, concept, explainedLine }) => {
      const maybe = uses.filter(one => one.maybeSameAs !== null).map(one => ({ name: clean(one.name), concept: conceptNamed(known, clean(one.maybeSameAs)) }))
        .find(one => one.concept && one.concept !== concept
          && !different.some(said => said.conceptId === one.concept.conceptId && sameName(said.name, one.name)));
      return {
        conceptId: concept?.conceptId ?? null,
        name: concept?.name ?? first.names[0],
        taught: concept?.taught ?? false,
        explainedLine,
        maybeSameAs: maybe?.concept.name ?? null,
      };
    }).sort((one, other) => one.explainedLine - other.explainedLine);
  }

  // 講師確認教過的概念。chosen 是 listExplained 裡講師勾選的那幾筆。沒有勾選的不會改變，以前教過的也還是教過。
  // 全部在一句 SQL 裡，不會只存一半。看過清單以後，有一個名稱剛剛在別的地方改過（新增、改名、合併或刪除）時，全部都不存。
  async function confirmTaught(chosen) {
    if (!chosen.length) throw new CheckerError("none_chosen", "還沒有勾選概念，所以沒有更新。請勾選這次教過的，再試一次。");
    // RETURNING：shell/db.py 數不出 WITH 開頭的句子改了幾筆
    const saved = await sql(
      `WITH chosen AS (SELECT key, json_extract(value, '$.name') AS name, json_extract(value, '$.conceptId') AS id FROM json_each(?))
       INSERT INTO concept_names (name, taught_at)
       SELECT name, datetime('now', 'localtime') FROM chosen
       WHERE NOT EXISTS (SELECT 1 FROM chosen c LEFT JOIN concept_names now ON now.name = c.name
                         WHERE now.id IS NOT c.id OR now.alias_of IS NOT NULL)
       ORDER BY key
       ON CONFLICT (name) DO UPDATE SET taught_at = COALESCE(taught_at, excluded.taught_at)
       RETURNING id`,
      [JSON.stringify(chosen.map(({ name, conceptId }) => ({ name, conceptId })))]);
    if (!saved.length) throw new CheckerError("concept_changed", "這些概念剛剛在別的地方改過，所以沒有更新。請再看一次清單，再試一次。");
  }

  return { listExplained, confirmTaught };
}
