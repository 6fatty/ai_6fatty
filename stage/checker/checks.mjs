// 檢查：照順序做每一步，存下每一步的結果。一次檢查屬於講義的一個版本。
//
// 要加一步時，在 STEPS 加一項。run 拿到 { lines, results, ask, listConcepts, listDifferent, noteIgnored }，results 是前面每一步的結果（key → 結果），
// noteIgnored 標出講師忽略過的建議（ignored.mjs）。run 回傳這一步的結果，會存成 JSON。最後一步一定是 suggest：資料庫看到它做完，就把建議存好，檢查也算完成（Migration 006）。

import { askConcepts } from "./analyst.mjs";
import { CheckerError } from "./error.mjs";
import { ignored } from "./ignored.mjs";
import { questions } from "./questions.mjs";
import { findUntaught } from "./untaught.mjs";

const STEPS = [
  {
    key: "concepts", name: "拆解概念",
    run: async ({ lines, ask, listConcepts }) => ({ concepts: await askConcepts(ask, { lines, known: await listConcepts() }) }),
  },
  {
    key: "suggest", name: "比對已教概念",
    run: async ({ lines, results, listConcepts, listDifferent, noteIgnored }) => {
      const untaught = findUntaught({ found: results.concepts.concepts, known: await listConcepts(), different: await listDifferent(), lines });
      return { suggestions: await noteIgnored(untaught) };
    },
  },
];

export function checks({ sql, ask, listConcepts, addAlias }) {
  const { noteQuestions, openQuestions, answerQuestion, listDifferent } = questions({ sql, listConcepts, addAlias });
  const { noteIgnored, reopenSuggestion } = ignored({ sql, listConcepts });
  let running = null;   // 這一頁正在檢查的版本。agent 一次只能回答一個問題，所以一次只檢查一個

  // 檢查講義的一個版本，做完或失敗時回傳 getCheck 的結果。只有講師按了按鈕才可以呼叫，因為它會問 agent。
  // 上一次檢查還沒做完時，從停下來的那一步繼續，做好的步驟不再做。
  // 拆解概念以後，有名稱要問講師時就停下來（"asking"），全部回答完再呼叫一次才會往下做。
  async function runCheck(versionId) {
    return run(versionId, STEPS);
  }

  // 只拆解概念，不做完整的檢查。以前拆解過這個版本時，不再問 agent。以後檢查這個版本時，會接著它做。
  // 會問 agent，所以也只有講師按了按鈕才可以呼叫。失敗的原因在 getCheck 的結果裡。
  async function breakDown(versionId) {
    if (await breakdown(versionId)) return getCheck(versionId);
    return run(versionId, STEPS.slice(0, STEPS.findIndex(step => step.key === "concepts") + 1));
  }

  // 這個版本最近一次拆解出來的概念，樣子和 askConcepts 的一樣。還沒拆解過時是 null。
  async function breakdown(versionId) {
    const [row] = await sql(
      `SELECT result FROM check_steps JOIN checks ON checks.id = check_id
       WHERE version_id = ? AND step = 'concepts' AND status = 'done' ORDER BY check_id DESC LIMIT 1`, [versionId]);
    return row ? JSON.parse(row.result).concepts : null;
  }

  async function run(versionId, steps) {
    if (running !== null) throw new CheckerError("checking", "還有一次檢查沒做完，一次只能做一個。請等它完成，再試一次。");
    running = versionId;
    try {
      await runSteps(versionId, steps);
    } finally {
      running = null;
    }
    return getCheck(versionId);
  }

  async function runSteps(versionId, steps) {
    const [version] = await sql("SELECT content FROM handout_versions WHERE id = ?", [versionId]);
    if (!version) throw new CheckerError("no_handout", "找不到這份講義。請回到講義清單，再選一次。");
    await sql(`INSERT INTO checks (version_id) SELECT ?1
      WHERE NOT EXISTS (SELECT 1 FROM checks WHERE version_id = ?1 AND finished_at IS NULL)`, [versionId]);
    const [{ id }] = await sql("SELECT MAX(id) AS id FROM checks WHERE version_id = ?", [versionId]);
    const lines = version.content.split("\n"), results = {};
    const given = { lines, results, ask, listConcepts, listDifferent, noteIgnored: suggestions => noteIgnored(versionId, suggestions) };
    for (const step of steps) {
      results[step.key] = await runStep(id, step, given);
      if (!results[step.key]) return;
      if (step.key === "concepts") {
        const { concepts } = results.concepts;
        await noteQuestions(id, concepts);
        if ((await openQuestions(id, concepts, lines)).length) return;
      }
    }
  }

  // 回傳這一步的結果。以前做好的直接拿來用。失敗時存下原因，回傳 null。
  async function runStep(checkId, step, given) {
    const [begun] = await sql(
      `INSERT INTO check_steps (check_id, step, status) VALUES (?, ?, 'running')
       ON CONFLICT DO UPDATE SET status = 'running', attempt = attempt + 1, error = NULL WHERE status <> 'done'
       RETURNING attempt`, [checkId, step.key]);
    if (begun) {
      let result;
      try {
        result = await step.run(given);
      } catch (problem) {
        await sql("UPDATE check_steps SET status = 'failed', error = ? WHERE check_id = ? AND step = ? AND status = 'running' AND attempt = ?",
          [problem.message, checkId, step.key, begun.attempt]);
        return null;
      }
      await sql("UPDATE check_steps SET status = 'done', result = ?, error = NULL WHERE check_id = ? AND step = ? AND status <> 'done'",
        [JSON.stringify(result), checkId, step.key]);
    }
    // 兩個分頁做同一步時，先做完的算
    const [{ result }] = await sql("SELECT result FROM check_steps WHERE check_id = ? AND step = ?", [checkId, step.key]);
    return JSON.parse(result);
  }

  // 這個版本最近一次的檢查，還沒檢查過時是 null。它不會問 agent。
  //   status       "running" 這一頁正在檢查、"asking" 等講師回答 questions、"done" 完成、"failed" 有一步失敗，
  //                或 "interrupted" 停在一半，例如網頁關掉了，也可能是另一個分頁正在檢查
  //   steps        每一步的 { key, name, status, error }，status 也可能是 "waiting"（還沒開始）
  //   step         現在做到、或停在哪一步。完成時是 null
  //   error        失敗的原因，其他時候是 null
  //   questions    要問講師的名稱（questions.mjs 的 openQuestions），status 不是 "asking" 時是空的
  //   suggestions  建議，照行號排。decision 是講師的決定 { choice, text, reason }（decisions.mjs），還沒決定時是 null
  //   undecided    還有幾條建議沒決定
  //   leftOut      沒有列在 suggestions 的建議，因為講師忽略過，那一行的原文也沒變（ignored.mjs）。樣子一樣，
  //                多了 ignoredReason：以前寫的原因，沒有時是 null。reopenSuggestion 把它再列出來
  async function getCheck(versionId) {
    const [check] = await sql("SELECT * FROM checks WHERE version_id = ? ORDER BY id DESC LIMIT 1", [versionId]);
    if (!check) return null;
    const rows = await sql("SELECT step, status, error, CASE WHEN step = 'concepts' THEN result END AS result FROM check_steps WHERE check_id = ?", [check.id]);
    const all = await sql(`SELECT s.*, d.choice, d.text, d.reason, before.reason AS ignored_reason
      FROM suggestions s LEFT JOIN decisions d ON d.suggestion_id = s.id LEFT JOIN decisions before ON before.suggestion_id = s.ignored_by
      WHERE s.check_id = ? ORDER BY s.line, s.id`, [check.id]);
    const suggestions = all.filter(row => !row.left_out), leftOut = all.filter(row => row.left_out);
    const steps = STEPS.map(({ key, name }) => {
      const row = rows.find(one => one.step === key);
      return { key, name, status: row?.status ?? "waiting", error: row?.error ?? null };
    });
    const step = check.finished_at ? null : steps.find(one => one.status !== "done");
    const open = step && running !== versionId ? await questionsOf(check, rows) : [];
    const status = !step ? "done" : open.length ? "asking" : step.status === "failed" ? "failed" : running === versionId ? "running" : "interrupted";
    return {
      checkId: check.id, versionId, status, finishedAt: check.finished_at, steps, step, error: open.length ? null : step?.error ?? null,
      questions: open,
      suggestions: suggestions.map(suggestion), undecided: suggestions.filter(one => !one.choice).length,
      leftOut: leftOut.map(row => ({ ...suggestion(row), ignoredReason: row.ignored_reason })),
    };
  }

  async function questionsOf(check, rows) {
    const result = rows.find(one => one.step === "concepts")?.result;
    if (!result) return [];
    const [{ content }] = await sql("SELECT content FROM handout_versions WHERE id = ?", [check.version_id]);
    return openQuestions(check.id, JSON.parse(result).concepts, content.split("\n"));
  }

  // 每一份講義最新的版本檢查到哪裡，給講義清單用，最近匯入的在前面。它不會問 agent。
  // 每一個是 { handoutId, versionId, status, suggestions, undecided, leftOut }：status 和 getCheck 的一樣，還沒檢查過時是 "none"，
  // 前面的步驟做好了、下一步還沒開始時是 "ready"，例如只拆解過（breakDown）。suggestions 是有幾條建議，undecided 是其中幾條還沒決定，
  // leftOut 是另外有幾條忽略過、沒有列出來。
  async function listCheckStates() {
    const rows = await sql(
      `SELECT v.handout_id, v.id AS version_id, c.id AS check_id, c.finished_at,
              (SELECT COUNT(*) FROM suggestions WHERE check_id = c.id AND NOT left_out) AS suggestions,
              (SELECT COUNT(*) FROM suggestions WHERE check_id = c.id AND left_out) AS left_out,
              (SELECT COUNT(*) FROM suggestions s WHERE check_id = c.id AND NOT left_out
                 AND NOT EXISTS (SELECT 1 FROM decisions WHERE suggestion_id = s.id)) AS undecided
       FROM handout_versions v LEFT JOIN checks c ON c.id = (SELECT MAX(id) FROM checks WHERE version_id = v.id)
       WHERE v.id IN (SELECT MAX(id) FROM handout_versions GROUP BY handout_id) ORDER BY v.id DESC`);
    const unfinished = async versionId => {
      const { status, step } = await getCheck(versionId);
      return status === "interrupted" && step.status === "waiting" ? "ready" : status;
    };
    return Promise.all(rows.map(async row => ({
      handoutId: row.handout_id, versionId: row.version_id,
      status: row.check_id === null ? "none" : row.finished_at ? "done" : await unfinished(row.version_id),
      suggestions: row.suggestions, undecided: row.undecided, leftOut: row.left_out,
    })));
  }

  return { runCheck, breakDown, breakdown, getCheck, reopenSuggestion, listCheckStates, answerQuestion, listDifferent };
}

function suggestion(row) {
  return {
    suggestionId: row.id,
    kind: row.kind,
    line: row.line,
    quote: row.quote,
    concept: row.concept,
    conceptId: row.concept_id,
    explainedLine: row.explained_line,
    importance: row.importance,
    ...words(row),
    decision: row.choice && { choice: row.choice, text: row.text, reason: row.reason },
  };
}

// 給講師看的理由和建議
function words({ concept, line, explained_line: explained }) {
  if (explained === null) {
    return {
      reason: `「${concept}」不是已教概念，講義也沒有解釋它。`,
      advice: `在這裡以前先解釋「${concept}」，或換成新生學過的說法。`,
    };
  }
  return {
    reason: `「${concept}」不是已教概念。第 ${line} 行就用到它，第 ${explained} 行才開始解釋，所以解釋太晚出現。`,
    advice: `把第 ${explained} 行開始的解釋移到這裡以前，或在這裡先說明「${concept}」是什麼。`,
  };
}
