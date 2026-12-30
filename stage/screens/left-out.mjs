// 忽略過、原文也沒變，所以這次檢查沒有列出來的建議。平常收起來，只看得到有幾條；打開後可以把一條再列出來。
// 名稱和原文來自講義和 agent，所以只放進 textContent。

import { KINDS } from "./decision.mjs";
import { button, element } from "./elements.mjs";

// reopen(建議的編號) 把它再列出來，after(建議的編號) 重新讀資料，再到那一條。
export function leftOutPanel({ reopen, after }) {
  const count = element("summary"), list = element("ul"), error = element("p", "error");
  const panel = element("details", "card left-out", count, list, error);
  error.setAttribute("role", "alert");
  panel.hidden = true;
  let drawn = null, busy = false;

  async function press(suggestionId) {
    if (busy) return;
    busy = true;
    error.textContent = "";
    try {
      await reopen(suggestionId);
      await after(suggestionId);
    } catch (problem) {
      error.textContent = problem.message;
    } finally {
      busy = false;
    }
  }

  function item(one, lines) {
    const again = button("再列出來", `reopen-${one.suggestionId}`, () => press(one.suggestionId));
    again.setAttribute("aria-label", `再列出來：第 ${one.line} 行，${KINDS[one.kind]}：${one.concept}`);
    return element("li", "",
      element("div", "what", element("strong", "", `第 ${one.line} 行・${KINDS[one.kind]}：${one.concept}`), element("p", "", lines[one.line - 1].trim()),
        ...(one.ignoredReason ? [element("p", "why", `忽略的原因：${one.ignoredReason}`)] : [])), again);
  }

  return {
    element: panel,
    // check 是 getCheck 的結果，lines 是講義的每一行
    show(check, lines) {
      const leftOut = check?.leftOut ?? [], now = JSON.stringify(leftOut);
      if (now === drawn) return;   // 沒有改變時不重畫，游標才留在原來的按鈕
      drawn = now;
      panel.hidden = !leftOut.length;
      count.textContent = `以前忽略過，這次沒有列出的建議（${leftOut.length}）`;
      list.replaceChildren(...leftOut.map(one => item(one, lines)));
    },
  };
}
