// 判斷「沒教過」：不是已教概念，而且講義沒有解釋，或在第一次使用以後才解釋。

import { clean, sameName } from "./concepts.mjs";

// found 是拆解員找到的概念（analyst.mjs），known 是 listConcepts 的結果，lines[0] 是第 1 行。
// 回傳要存的建議，欄位的名稱和資料表 suggestions 一樣。
export function findUntaught({ found, known, lines }) {
  return sameTogether(found, known).map(uses => {
    const first = uses.reduce((one, other) => other.firstUseLine < one.firstUseLine ? other : one);
    const explained = uses.map(one => one.explainedLine).filter(line => line !== null);
    return { uses, first, explainedLine: explained.length ? Math.min(...explained) : null };
  }).filter(({ uses, first, explainedLine }) =>
    !uses.some(one => one.concept?.taught) && (explainedLine === null || explainedLine > first.firstUseLine),
  ).map(({ uses, first, explainedLine }) => {
    const concept = uses.find(one => one.concept)?.concept;
    return {
      kind: "untaught",
      line: first.firstUseLine,
      quote: quoteIn(lines[first.firstUseLine - 1], first.quote),
      concept: concept?.name ?? clean(first.name),
      concept_id: concept?.conceptId ?? null,
      explained_line: explainedLine,
      importance: uses.some(one => one.importance === "main") ? "main" : "side",
    };
  });
}

// 拆解員可能用幾個名稱列出同一個概念，所以有一樣的名稱，或是清單裡的同一個概念時，放在同一組。
// 拆解員不確定是不是同一個（maybeSameAs）時，只看它自己的名稱，不看別名，所以不會因為這樣合併。
function sameTogether(found, known) {
  let groups = [];
  for (const one of found) {
    const names = one.maybeSameAs === null ? [one.name, ...one.aliases].map(clean) : [clean(one.name)];
    const concept = names.map(name => known.find(({ name: main, aliases }) => [main, ...aliases].some(other => sameName(other, name))))
      .find(Boolean);
    const use = { ...one, names, concept };
    const same = groups.filter(group => group.some(other => concept && other.concept ? other.concept === concept
      : other.names.some(name => names.some(mine => sameName(mine, name)))));
    groups = [...groups.filter(group => !same.includes(group)), [...same.flat(), use]];
  }
  return groups;
}

// 引用的原文真的在那一行時才用，不然是 null，畫面會標整行
function quoteIn(line, quote) {
  const wanted = quote.trim();
  return wanted && line.includes(wanted) ? wanted : null;
}
