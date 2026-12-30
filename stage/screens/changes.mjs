// 一份講義的修改清單：接受的建議，一條一條複製，由講師自己貼到原始講義。這裡不改講義。

import { KINDS } from "./decision.mjs";
import { button, element } from "./elements.mjs";

export function changesScreen(root, checker, handoutId) {
  root.innerHTML = `
    <header class="bar">
      <a class="back">← 回到講義</a>
      <a class="original" target="_blank" rel="noopener noreferrer" hidden>打開原始講義</a>
    </header>
    <div class="page changes-page">
      <h1>修改清單</h1>
      <p class="lead"></p>
      <ol class="changes"></ol>
      <p class="message" role="status"></p>
    </div>`;
  const original = root.querySelector(".original"), lead = root.querySelector(".lead");
  const list = root.querySelector(".changes"), message = root.querySelector(".message");
  root.querySelector(".back").href = `#/handout/${handoutId}`;
  let drawn = null, latest = 0;

  const say = (text, bad = false) => {
    message.textContent = text;
    message.classList.toggle("error", bad);
  };

  async function show() {
    const mine = ++latest;
    try {
      const handout = await checker.getHandout(handoutId);
      const changes = await checker.getChangeList(handout.versionId);
      if (mine !== latest) return;
      const now = JSON.stringify([handout.versionId, changes]);
      if (now === drawn) return;   // 沒有改變時不重畫，游標才留在原來的按鈕
      drawn = now;
      original.hidden = !handout.sourceUrl;
      if (handout.sourceUrl) original.href = handout.sourceUrl;
      lead.textContent = `「${handout.title}」接受的建議。複製文字，再自己改原始講義。系統不會改你的講義。`;
      const key = document.activeElement?.dataset.key;
      list.replaceChildren(...(changes.length ? changes.map(item)
        : [element("li", "empty", "還沒有接受的建議。回到講義，在建議下面按「接受」或「修改後接受」。")]));
      if (key) [...list.querySelectorAll("button")].find(made => made.dataset.key === key)?.focus({ preventScroll: true });
      say("");
    } catch (problem) {
      if (mine === latest) say(problem.message, true);
    }
  }

  function item(change) {
    const id = `change-${change.suggestionId}`, place = `第 ${change.line} 行`;
    const before = element("div", "text", change.original), after = change.text === null ? null : element("div", "text", change.text);
    const copying = (what, box) => {
      const made = button(`複製${what}`, `${id}-${what}`, () => copy(`${place}${what}`, box));
      made.setAttribute("aria-label", `複製${place}${what}：${change.concept}`);
      return made;
    };
    const again = after && copying("改寫的文字", after);
    again?.classList.replace("quiet", "copy");
    return element("li", "card change",
      element("strong", "", `${place}・${KINDS[change.kind]}：${change.concept}`),
      element("p", "label", "原文"), before,
      element("p", "label", "改寫的文字"),
      after ?? element("p", "none", `還沒有寫文字。建議：${change.advice}`),
      element("div", "choices", ...(again ? [again] : []), copying("原文", before)));
  }

  // clipboard 不能用時，例如用別的電腦打開，改成選好文字再複製。還是不行時，請講師自己按
  async function copy(what, box) {
    try {
      await navigator.clipboard.writeText(box.textContent);
      say(`已複製${what}。`);
    } catch {
      getSelection().selectAllChildren(box);
      if (document.execCommand("copy")) return say(`已複製${what}。`);
      say(`瀏覽器不讓這一頁複製。已經選好${what}，請按 Ctrl+C（Mac 是 ⌘C）。`, true);
    }
  }

  show();
  return { refresh: show };
}
