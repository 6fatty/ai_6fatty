// 檢查停下來時要講師回答的問題：講義的名稱和清單裡的概念是不是同一個。
// 每按一次就存好，所以離開或重新整理以後，只剩下還沒回答的。answer 存一個回答，after 重新讀資料，再呼叫 show。
// 名稱和句子來自講義和 agent，所以只放進 textContent。

import { button, element } from "./elements.mjs";

export function questionsPanel({ answer, after }) {
  const list = element("div", "list"), problem = element("p", "error");
  const more = element("a", "", "已教概念"), hint = element("p", "hint",
    "回答會馬上存好，以後的檢查不會再問。「是」：這個名稱變成那個概念的別名。「不是」：當成不同的概念。按錯時，可以到「", more, "」加上或拿掉別名。");
  more.href = "#/concepts";
  problem.setAttribute("role", "alert");
  const panel = element("section", "card questions", element("h2", "", "是不是同一個概念？"), hint, list, problem);
  panel.setAttribute("aria-label", "要你確認的名稱");
  panel.hidden = true;
  let drawn = "[]", busy = false;

  async function press(question, same) {
    if (busy) return;
    busy = true;
    problem.textContent = "";
    try {
      await answer({ name: question.name, conceptId: question.conceptId, same });
    } catch (caught) {
      problem.textContent = caught.message;
    }
    busy = false;
    await after();
  }

  function draw(questions) {
    // 回答完一題，游標移到下一題的題目，不是按鈕，所以多按一次 Enter 不會答錯下一題
    const key = panel.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const at = [...list.children].findIndex(one => one.contains(document.activeElement));
    list.replaceChildren(...questions.map(question => one(question, press)));
    if (at < 0 || !questions.length) return;
    const same = [...list.querySelectorAll("[data-key]")].find(made => made.dataset.key === key);
    (same ?? list.children[Math.min(at, questions.length - 1)]).focus();
  }

  return {
    element: panel,
    // check 是 getCheck 的結果
    show(check) {
      const questions = check?.questions ?? [], now = JSON.stringify(questions);
      if (now !== drawn) draw(questions);   // 沒有改變時不重畫，游標才不會跑掉
      drawn = now;
      panel.hidden = !questions.length && !problem.textContent;
    },
  };
}

function one(question, press) {
  const { name, conceptId, concept, aliases, sentences } = question, key = JSON.stringify([name, conceptId]);
  const title = `「${name}」和「${concept}」是同一個概念嗎？`;
  const made = element("div", "one", element("p", "ask", title),
    ...(aliases.length ? [element("p", "known", `「${concept}」的別名：${aliases.join("、")}`)] : []),
    element("ul", "sentences", ...sentences.map(({ line, text, quote }) =>
      element("li", "", element("span", "where", `第 ${line} 行`), element("span", "text", ...marked(text, quote))))),
    element("div", "buttons",
      button("是，同一個", `${key}-yes`, () => press(question, true)),
      button("不是", `${key}-no`, () => press(question, false))));
  made.setAttribute("role", "group");
  made.setAttribute("aria-label", title);
  made.tabIndex = -1;
  return made;
}

function marked(text, quote) {
  const start = quote ? text.indexOf(quote) : -1;
  return start < 0 ? [text] : [text.slice(0, start), element("mark", "", quote), text.slice(start + quote.length)];
}
