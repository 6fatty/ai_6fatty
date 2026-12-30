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

  // 執行一句會存名稱的 SQL。資料庫因為名稱重複而擋下時，說明那些名稱屬於誰。
  // 先存、失敗才查，所以兩個分頁同時存同一個名稱時，也不會兩個都成功。
  async function saveNames(names, statement, params) {
    try {
      return await sql(statement, params);
    } catch (problem) {
      const owners = await sql(
        `SELECT n.name, main.name AS alias_of FROM concept_names n LEFT JOIN concept_names main ON main.id = n.alias_of
         WHERE n.name IN (SELECT value FROM json_each(?)) ORDER BY n.name`, [JSON.stringify(names)]);
      if (!owners.length) throw problem;
      const said = owners.map(owner => `「${owner.name}」已經是${owner.alias_of === null ? "一個概念" : `「${owner.alias_of}」的別名`}。`);
      throw new CheckerError("name_taken", `${said.join("")}同一個名稱只能屬於一個概念，所以沒有存。請換一個名稱，或拿掉重複的，再試一次。`);
    }
  }

  return { listConcepts, addConcepts, renameConcept, setTaught, deleteConcept, addAlias, removeAlias };
}

function found({ changes }) {
  if (!changes) throw new CheckerError("no_concept", "找不到這個概念，可能已經刪除了。請重新整理，再看一次清單。");
}

const noName = () => new CheckerError("no_name", "還沒有名稱。請輸入概念的名稱，再試一次。");

function oneName(name) {
  const wanted = clean(name);
  if (!wanted) throw noName();
  return wanted;
}

const clean = name => name.normalize("NFC").trim().replace(/\s+/g, " ");

// 同一次輸入裡重複的名稱只留第一個。和資料庫的 NOCASE 一樣，只有英文字母不分大小寫。
function different(names) {
  const key = name => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
  return names.filter((name, index) => names.findIndex(other => key(other) === key(name)) === index);
}
