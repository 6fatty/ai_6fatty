// 和拆解員的約定：怎麼問，和回答的樣子。回答的格式改了，只要改這個檔案。
// 格式寫在 agents/handout_analyst.md，兩邊要一樣。

import { CheckerError } from "./error.mjs";

const ANALYST = "拆解員";

// 任務：拆解概念。lines[0] 是第 1 行，known 是 listConcepts 的結果。
// 回傳 [{name, aliases, maybeSameAs, firstUseLine, explainedLine, quote, importance}]，照拆解員的順序。
// explainedLine 是 null：講義沒有解釋。importance 是 "main" 或 "side"。
export async function askConcepts(ask, { lines, known }) {
  const answer = await ask(`任務：拆解概念\n\n概念清單：\n${conceptList(known)}\n\n講義：\n${numbered(lines)}`, { agent: ANALYST });
  return listIn(answer, "concepts").map((one, index) => {
    const place = `第 ${index + 1} 個概念`;
    const need = (good, what) => { if (!good) throw unusable(`${place}${what}`); };
    const aLine = line => Number.isInteger(line) && Boolean(lines[line - 1]?.trim());   // 空白的行沒有送出去
    need(one && typeof one === "object", "不是可以用的資料");
    need(isText(one.name) && one.name.trim(), "沒有名稱");
    need(Array.isArray(one.aliases) && one.aliases.every(isText), "的別名看不懂");
    need(one.maybe_same_as === null || isText(one.maybe_same_as), "沒有說是不是和清單裡的一樣");
    need(aLine(one.first_use_line), "第一次使用的行號不在講義裡");
    need(one.explained_line === null || aLine(one.explained_line), "開始解釋的行號不在講義裡");
    need(isText(one.quote), "沒有引用原文");
    need(["main", "side"].includes(one.importance), "沒有說是主要還是補充");
    return {
      name: one.name,
      aliases: one.aliases,
      maybeSameAs: one.maybe_same_as,
      firstUseLine: one.first_use_line,
      explainedLine: one.explained_line,
      quote: one.quote,
      importance: one.importance,
    };
  });
}

// 回答是一個 JSON 物件，field 是裡面的清單
function listIn(answer, field) {
  let list;
  try {
    list = JSON.parse(answer)?.[field];
  } catch {
    throw unusable("回答不是 JSON");
  }
  if (!Array.isArray(list)) throw unusable(`回答裡沒有 ${field} 的清單`);
  return list;
}

const isText = value => typeof value === "string";

const unusable = why => new CheckerError("bad_answer",
  `拆解員的回答不能用：${why}。這一步沒有完成，請按「再試一次」。一直失敗時，請檢查拆解員的設定。`);

// 不說哪些教過，因為由程式比對
const conceptList = known => known.map(({ name, aliases }) =>
  `- ${name}${aliases.length ? `（別名：${aliases.join("、")}）` : ""}`).join("\n") || "（還沒有概念）";

// 每一行前面都有行號，所以講義裡的文字不會看起來像另一個任務的開頭。空白的行不送，行號不變。
const numbered = lines => lines.map((text, index) => `${index + 1}| ${text}`).filter((_, index) => lines[index].trim()).join("\n");
