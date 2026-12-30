// 檢查核心：全部的規則都在這裡，不碰畫面。畫面只呼叫 createChecker 給的函式。
//
//   const checker = createChecker({ sql: db.sql, ask });
//   sql(sql, params)         執行一句 SQL，和 db.js 的 db.sql 一樣
//   ask(question, { agent })  問 agent，回傳文字，和 agent.js 的 agent.ask 一樣。
//                             每個 agent 的名字要直接寫在網頁的 agent.ask( 裡，VCStage 才看得出這一頁用到誰
//   fetch                    讀 HackMD 和上傳 PDF 用的。不給時用瀏覽器的 fetch
//
// 要加新的規則時：在這個資料夾新增一個檔案，匯出一個拿 { sql, ask } 的函式，再在下面加一行。
// 可以預期的失敗都丟出 CheckerError：message 是可以直接顯示的中文，code 給程式分辨。
//
// 檔名用 .mjs，因為有些 Windows 電腦會把 .js 當成純文字送出，import 就會失敗。

import { checks } from "./checks.mjs";
import { concepts } from "./concepts.mjs";
import { decisions } from "./decisions.mjs";
import { handouts } from "./handouts.mjs";
import { taught } from "./taught.mjs";

export { CheckerError } from "./error.mjs";

export function createChecker({ sql, ask, fetch = (...args) => globalThis.fetch(...args) }) {
  const known = concepts({ sql });
  const { breakdown, listDifferent, ...checking } = checks({ sql, ask, listConcepts: known.listConcepts, addAlias: known.addAlias });
  return {
    ...handouts({ sql, fetch }),
    ...known,
    ...checking,
    ...taught({ sql, breakdown, listDifferent, listConcepts: known.listConcepts }),
    ...decisions({ sql, getCheck: checking.getCheck }),
  };
}
