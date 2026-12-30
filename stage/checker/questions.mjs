// 拆解員不確定講義的名稱和清單裡的概念是不是同一個時，問講師。AI 不會自己合併。
// 「是」存成別名，「不是」存進 different_concepts，所以兩種回答對全部的講義都有用，以後不再問。
// 問題記的是概念的 id，所以停下來的時候改名或合併，還是在問同一個概念。細分或刪除以後，那個概念不在了，就不問。

import { clean, found, sameName } from "./concepts.mjs";
import { CheckerError } from "./error.mjs";
import { quoteIn } from "./untaught.mjs";

export function questions({ sql, listConcepts, addAlias }) {
  // 記下這次檢查要問的。uses 是拆解員找到的概念（analyst.mjs）。
  // 拆解員寫的名稱不在清單裡時，沒有概念可以比，所以不問，當成不同的概念。
  async function noteQuestions(checkId, uses) {
    const unsure = uses.filter(one => one.maybeSameAs !== null).map(one => [clean(one.name), clean(one.maybeSameAs)]);
    if (!unsure.length) return;
    await sql(
      `INSERT INTO check_questions (check_id, name, concept_id)
       SELECT ?, json_extract(pair.value, '$[0]'), COALESCE(n.alias_of, n.id)
       FROM json_each(?) pair JOIN concept_names n ON n.name = json_extract(pair.value, '$[1]')
       WHERE true ON CONFLICT DO NOTHING`, [checkId, JSON.stringify(unsure)]);
  }

  // 還沒回答的問題，照講義的順序。lines[0] 是第 1 行。
  // 回傳 [{name, conceptId, concept, aliases, sentences: [{line, text, quote}]}]：name 和 concept（別名是 aliases）是不是同一個
  async function openQuestions(checkId, uses, lines) {
    if (uses.every(one => one.maybeSameAs === null)) return [];
    const rows = await sql(
      `SELECT DISTINCT q.name, COALESCE(n.alias_of, n.id) AS concept_id
       FROM check_questions q JOIN concept_names n ON n.id = q.concept_id
       WHERE q.check_id = ? AND NOT EXISTS (SELECT 1 FROM concept_names WHERE name = q.name)
         AND NOT EXISTS (SELECT 1 FROM different_concepts d JOIN concept_names other ON other.id = d.concept_id
                         WHERE d.name = q.name AND COALESCE(other.alias_of, other.id) = COALESCE(n.alias_of, n.id))`, [checkId]);
    if (!rows.length) return [];
    const known = await listConcepts();
    return rows.flatMap(({ name, concept_id: conceptId }) => {
      const concept = known.find(one => one.conceptId === conceptId);
      return concept ? [{ name, conceptId, concept: concept.name, aliases: concept.aliases, sentences: sentences(name, uses, lines) }] : [];
    }).sort((one, other) => one.sentences[0].line - other.sentences[0].line);
  }

  // 講師的回答，馬上存好。按錯時，在已教概念加上或拿掉別名就能改，因為清單說是同一個時，永遠以清單為準。
  async function answerQuestion({ name, conceptId, same }) {
    const isAlias = async () => (await listConcepts())
      .some(one => one.conceptId === conceptId && [one.name, ...one.aliases].some(other => sameName(other, clean(name))));
    if (same) {
      try {
        await addAlias(conceptId, name);
      } catch (problem) {
        if (problem.code !== "name_taken" || !await isAlias()) throw problem;   // 另一個分頁已經回答「是」
      }
      return;
    }
    const { changes } = await sql(
      `INSERT INTO different_concepts (name, concept_id)
       SELECT ?1, id FROM concept_names WHERE id = ?2 AND alias_of IS NULL
         AND NOT EXISTS (SELECT 1 FROM concept_names WHERE name = ?1 AND COALESCE(alias_of, id) = ?2)
       ON CONFLICT DO UPDATE SET name = excluded.name`, [clean(name), conceptId]);
    if (changes) return;
    if (await isAlias()) {
      throw new CheckerError("already_same", `「${clean(name)}」剛剛在別的地方變成這個概念的別名，所以沒有存「不是」。要改的話，請到「已教概念」拿掉別名。`);
    }
    found({ changes });
  }

  // 講師說過不一樣的 [{name, conceptId}]。合併以後，conceptId 是留下的那個概念
  async function listDifferent() {
    const rows = await sql(`SELECT DISTINCT d.name, COALESCE(n.alias_of, n.id) AS concept_id
      FROM different_concepts d JOIN concept_names n ON n.id = d.concept_id`);
    return rows.map(row => ({ name: row.name, conceptId: row.concept_id }));
  }

  return { noteQuestions, openQuestions, answerQuestion, listDifferent };
}

// 用到這個名稱的句子，一行只列一次
function sentences(name, uses, lines) {
  const byLine = new Map(uses.filter(one => sameName(clean(one.name), name)).map(one => [one.firstUseLine, one]));
  return [...byLine.values()].sort((one, other) => one.firstUseLine - other.firstUseLine).map(({ firstUseLine: line, quote }) =>
    ({ line, text: lines[line - 1].trim(), quote: quoteIn(lines[line - 1], quote) }));
}
