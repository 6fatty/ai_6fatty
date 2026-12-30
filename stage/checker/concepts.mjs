// 概念和別名。一個名稱是 concept_names 的一筆，資料庫不讓同一個名稱有兩筆（大小寫不同也算同一個）。
// 匯入講義不會動到這裡：只有講師自己新增或確認的，才是已教概念。

import { CheckerError } from "./error.mjs";

export function concepts({ sql }) {
  // 全部的概念，照名稱排。taughtAt 是講師確認教過的時間，還沒教過時是 null。
  async function listConcepts() {
    const rows = await sql("SELECT id, name, alias_of, taught_at FROM concept_names ORDER BY name");
    return rows.filter(row => row.alias_of === null).map(row => ({
      conceptId: row.id,
      name: row.name,
      taught: row.taught_at !== null,
      taughtAt: row.taught_at,
      aliases: rows.filter(other => other.alias_of === row.id).map(other => other.name),
    }));
  }

  // 一次新增幾個概念。names 是名稱的陣列，或講師打的文字（換行、頓號、逗號或分號隔開）。
  // 全部在一句 SQL 裡。回傳新增的 [{conceptId, name}]。
  async function addConcepts(names, { taught }) {
    const wanted = different((typeof names === "string" ? names.split(/[\n、，；]/) : names).map(clean).filter(Boolean));
    if (!wanted.length) throw noName();
    const rows = await saveNames(wanted,
      `INSERT INTO concept_names (name, taught_at)
       SELECT value, CASE WHEN ? THEN datetime('now', 'localtime') END FROM json_each(?) ORDER BY key
       RETURNING id, name`, [taught ? 1 : 0, JSON.stringify(wanted)]);
    return rows.map(row => ({ conceptId: row.id, name: row.name }));
  }

  // conceptId 不變，所以別名和教過的時間都留著。
  async function renameConcept(conceptId, name) {
    const wanted = oneName(name);
    found(await saveNames([wanted], "UPDATE concept_names SET name = ? WHERE id = ? AND alias_of IS NULL", [wanted, conceptId]));
  }

  async function setTaught(conceptId, taught) {
    found(await sql(
      `UPDATE concept_names SET taught_at = CASE WHEN ? THEN COALESCE(taught_at, datetime('now', 'localtime')) END
       WHERE id = ? AND alias_of IS NULL`, [taught ? 1 : 0, conceptId]));
  }

  // 別名也一起刪除（ON DELETE CASCADE）。畫面要先說會影響什麼，講師確認後才呼叫。
  async function deleteConcept(conceptId) {
    found(await sql("DELETE FROM concept_names WHERE id = ? AND alias_of IS NULL", [conceptId]));
  }

  async function addAlias(conceptId, name) {
    const wanted = oneName(name);
    found(await saveNames([wanted],
      "INSERT INTO concept_names (name, alias_of) SELECT ?, id FROM concept_names WHERE id = ? AND alias_of IS NULL", [wanted, conceptId]));
  }

  async function removeAlias(conceptId, name) {
    await sql("DELETE FROM concept_names WHERE alias_of = ? AND name = ?", [conceptId, name]);
  }

  // 合併：gone 的名稱和別名都變成 keep 的別名。只有一個教過時，要給講師決定的 taught；其他時候不用給，也不會看它。
  // gone 的 id 留在 concept_names，變成別名的 id，它的 alias_of 就是留下的概念。
  async function mergeConcepts(keep, gone, { taught } = {}) {
    if (keep === gone) throw new CheckerError("same_concept", "不能和自己合併。請選另一個概念，再試一次。");
    const decided = typeof taught === "boolean" ? Number(taught) : null;
    const { changes } = await sql(
      `UPDATE concept_names
       SET alias_of = CASE WHEN id <> pair.keep THEN pair.keep END, taught_at = CASE WHEN id = pair.keep THEN pair.taught_at END
       FROM (SELECT keep.id AS keep, gone.id AS gone,
                    CASE WHEN (keep.taught_at IS NULL) = (gone.taught_at IS NULL) THEN keep.taught_at
                         WHEN ?1 THEN COALESCE(keep.taught_at, gone.taught_at) END AS taught_at
             FROM concept_names keep JOIN concept_names gone
             WHERE keep.id = ?2 AND gone.id = ?3 AND keep.alias_of IS NULL AND gone.alias_of IS NULL
               AND (?1 IS NOT NULL OR (keep.taught_at IS NULL) = (gone.taught_at IS NULL))) AS pair
       WHERE id IN (pair.keep, pair.gone) OR alias_of = pair.gone`, [decided, keep, gone]);
    if (changes) return;
    const concepts = await listConcepts();
    found({ changes: [keep, gone].every(id => concepts.some(concept => concept.conceptId === id)) });
    throw new CheckerError("undecided", "這兩個概念只有一個教過。請決定合併後算不算教過，再試一次。");
  }

  // 細分：parts 的新概念取代原本的概念。parts 是 [{name, taught}]，每一個都要說教過沒有。
  // aliases 是「原本的別名 → 給 parts 的第幾個（從 0 算）」，不要保留時是 null。每一個別名都要決定。
  // 回傳新的 [{conceptId, name}]。原本的 id 不再有概念，也不會給新的概念用。
  async function splitConcept(conceptId, { parts, aliases = {} }) {
    const wanted = parts.map(({ name, taught }) => ({ name: oneName(name), taught, aliases: [] }));
    if (wanted.length < 2) throw new CheckerError("too_few_parts", "細分至少要有兩個新的概念。請再加一個。只想換名稱時，請用改名。");
    for (const { name, taught } of wanted) {
      if (typeof taught !== "boolean") throw new CheckerError("undecided", `還沒決定「${name}」教過沒有。請選一個，再試一次。`);
    }
    const concept = (await listConcepts()).find(one => one.conceptId === conceptId);
    found({ changes: concept });
    for (const alias of concept.aliases) {
      const to = aliases[alias];
      if (to !== null && !wanted[to]) throw new CheckerError("undecided", `還沒決定別名「${alias}」要給誰。請選一個新的概念，或選不要保留，再試一次。`);
      if (to !== null) wanted[to].aliases.push(alias);
    }
    const names = wanted.flatMap(part => [part.name, ...part.aliases]);
    const repeated = names.find((name, index) => names.findIndex(other => sameName(other, name)) !== index);
    if (repeated) throw new CheckerError("name_repeated", `「${repeated}」用了兩次。同一個名稱只能屬於一個概念，請改掉其中一個，再試一次。`);

    // 剛剛讀過以後才多出來的別名，講師還沒決定，所以有的話就不做
    const [split] = await saveNames(wanted.map(part => part.name),
      `INSERT INTO concept_splits (concept_id, parts, last_id)
       SELECT id, ?, (SELECT MAX(id) FROM concept_names) FROM concept_names main
       WHERE id = ? AND alias_of IS NULL AND NOT EXISTS (
         SELECT 1 FROM concept_names WHERE alias_of = main.id AND name NOT IN (SELECT value FROM json_each(?)))
       RETURNING last_id`, [JSON.stringify(wanted), conceptId, JSON.stringify(concept.aliases)], conceptId);
    if (!split) throw new CheckerError("concept_changed", "這個概念剛剛在別的地方改過，所以沒有細分。請再看一次它的別名，再試一次。");
    return wanted.map(({ name }, index) => ({ conceptId: split.last_id + 1 + index, name }));
  }

  // 執行一句會存名稱的 SQL。資料庫因為名稱重複而擋下時，說明那些名稱屬於誰。
  // 先存、失敗才查，所以兩個分頁同時存同一個名稱時，也不會兩個都成功。
  // replaced 是會被取代的概念：它的名稱會空出來，所以不算重複。
  async function saveNames(names, statement, params, replaced = null) {
    try {
      return await sql(statement, params);
    } catch (problem) {
      const owners = await sql(
        `SELECT n.name, main.name AS alias_of FROM concept_names n LEFT JOIN concept_names main ON main.id = n.alias_of
         WHERE n.name IN (SELECT value FROM json_each(?1)) AND COALESCE(n.alias_of, n.id) IS NOT ?2
         ORDER BY n.name`, [JSON.stringify(names), replaced]);
      if (!owners.length) throw problem;
      const said = owners.map(owner => `「${owner.name}」已經是${owner.alias_of === null ? "一個概念" : `「${owner.alias_of}」的別名`}。`);
      throw new CheckerError("name_taken", `${said.join("")}同一個名稱只能屬於一個概念，所以沒有存。請換一個名稱，或拿掉重複的，再試一次。`);
    }
  }

  return { listConcepts, addConcepts, renameConcept, setTaught, deleteConcept, addAlias, removeAlias, mergeConcepts, splitConcept };
}

export function found({ changes }) {
  if (!changes) throw new CheckerError("no_concept", "找不到這個概念，可能已經刪除了。請重新整理，再看一次清單。");
}

const noName = () => new CheckerError("no_name", "還沒有名稱。請輸入概念的名稱，再試一次。");

function oneName(name) {
  const wanted = clean(name);
  if (!wanted) throw noName();
  return wanted;
}

export const clean = name => name.normalize("NFC").trim().replace(/\s+/g, " ");

// 同一次輸入裡重複的名稱只留第一個。和資料庫的 NOCASE 一樣，只有英文字母不分大小寫。
function different(names) {
  return names.filter((name, index) => names.findIndex(other => sameName(other, name)) === index);
}

export function sameName(one, other) {
  const key = name => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
  return key(one) === key(other);
}
