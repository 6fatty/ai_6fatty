// 在講義上標出有建議的句子。點標色的地方或旁邊的按鈕，就在那一句下面展開建議。
// 按鈕寫著是哪一種問題，所以不用只靠顏色分辨，也可以用鍵盤打開。
// 建議裡有 agent 寫的文字，所以只放進 textContent。

import { decisionCard, decisionWord, KINDS } from "./decision.mjs";
import { element } from "./elements.mjs";
import { lineElement } from "./markdown.mjs";

// lines 是講義的每一行，checker 是檢查核心。after 在講師做了決定以後呼叫，next(建議的編號) 到它的下一條。
// 回傳 { show, go }：show(建議) 更新決定，不重畫講義；go(建議的編號) 展開那一條，把游標移過去。
export function markSuggestions(article, suggestions, { lines: original, checker, after, next }) {
  const marks = [];
  const cardOf = one => decisionCard(one, { original: original[one.line - 1], checker, after, next: () => next(one.suggestionId) });
  // 排版後看不到的行（例如 ``` 那一行），改標最近的一行
  const lines = [...article.querySelectorAll("[data-line]")].map(made => Number(made.dataset.line));
  const near = line => lines.reduce((best, one) => Math.abs(one - line) < Math.abs(best - line) ? one : best, lines[0]);
  const byLine = Map.groupBy(suggestions, one => lineElement(article, one.line) ? one.line : near(one.line));
  for (const [line, list] of byLine) {
    const target = lineElement(article, line);
    if (!target) continue;   // 整份講義都沒有顯示的行
    // 從後面標到前面，前面的位置才不會變
    const places = overlapping(list.map(one => ({ ...place(target, one, line), list: [one] })));
    places.reverse().forEach((found, index) => marks.push(mark(target, found, `${line}-${places.length - index}`, cardOf)));
  }
  const show = now => marks.forEach(made => made.show(new Map(now.map(one => [one.suggestionId, one.decision]))));
  show(suggestions);
  return { show, go: suggestionId => marks.find(made => made.has(suggestionId))?.go(suggestionId) };
}

// 引用的原文在排版後的哪裡。找不到，或沒有引用時，是整行。
function place(target, { quote, line }, shownLine) {
  const text = target.textContent, start = quote && line === shownLine ? text.indexOf(plain(quote, text)) : -1;
  return start < 0 ? { start: 0, end: text.length, whole: true } : { start, end: start + plain(quote, text).length, whole: false };
}

// 引用的是 Markdown 原文，排版後 ** 和 ` 這些記號不見了
function plain(quote, text) {
  return text.includes(quote) ? quote : quote.replace(/\*\*|__|~~|==|`/g, "");
}

// 重疊的地方合成一個，裡面有全部的建議
function overlapping(places) {
  const merged = [];
  for (const one of places.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = merged.at(-1);
    if (last && one.start < last.end) {
      last.end = Math.max(last.end, one.end);
      last.whole ||= one.whole;
      last.list.push(...one.list);
    } else merged.push(one);
  }
  return merged;
}

function mark(target, { start, end, whole, list }, key, cardOf) {
  const row = target.tagName === "TR";
  const kinds = [...new Set(list.map(one => KINDS[one.kind]))].join("、");
  const label = list.length > 1 ? `${kinds} ${list.length}` : kinds;
  const open = element("button", "mark-open", label);
  open.type = "button";
  open.dataset.key = key;
  open.setAttribute("aria-expanded", "false");

  const range = whole ? null : rangeOf(target, start, end);
  const cell = range && row && sameCell(range);
  let marked = target;
  if (range && (!row || cell)) {
    marked = element("mark", "marked");
    marked.append(range.extractContents());
    range.insertNode(marked);
    for (const beside of [marked.previousSibling, marked.nextSibling]) {   // 剛好從 `程式碼` 的開頭切開時，留下的空元件
      if (beside && !beside.textContent) beside.remove();
    }
    marked.after(open);
  } else {
    target.classList.add("marked");
    const last = row ? target.lastElementChild : target;
    if (last.lastChild?.textContent === "\n") last.lastChild.remove();
    last.append(open);
  }

  // 第一次展開時才做，之後收起來再展開還是同一個，所以打到一半的字還在
  let panel = null, cards = null, decided = new Map();
  const toggle = (wanted = !panel?.isConnected) => {
    if (wanted && !panel) {
      cards = new Map(list.map(one => [one.suggestionId, cardOf({ ...one, decision: decided.get(one.suggestionId) ?? null })]));
      panel = panelOf(target, [...cards.values()].map(card => card.element));
    }
    if (!wanted) panel?.remove();
    else if (!panel.isConnected) target.after(panel);
    open.setAttribute("aria-expanded", String(wanted));
    marked.classList.toggle("opened", wanted);
  };
  open.addEventListener("click", event => {
    event.stopPropagation();
    toggle();
  });
  marked.addEventListener("click", event => {
    if (!event.target.closest("a, .mark-open") && getSelection().isCollapsed) toggle();   // 選取文字來複製時不展開
  });

  return {
    has: suggestionId => list.some(one => one.suggestionId === suggestionId),
    go(suggestionId) {
      toggle(true);
      const card = cards.get(suggestionId).element;
      (card === panel.querySelector(".suggestion") ? open : card).scrollIntoView({ block: "start" });   // 標色的句子也看得到
      card.focus({ preventScroll: true });
    },
    // 決定也寫在按鈕上，所以不展開也看得到
    show(decisions) {
      decided = decisions;
      const each = list.map(one => decisionWord(decisions.get(one.suggestionId))), all = each.every(Boolean);
      const word = all ? (new Set(each).size === 1 ? each[0] : "都決定了") : "";
      open.textContent = word ? `${label}・${word}` : label;
      open.setAttribute("aria-label", list.map((one, index) => `${KINDS[one.kind]}：${one.concept}，${each[index] || "還沒決定"}`).join("；"));
      marked.classList.toggle("decided", all);
      cards?.forEach((card, suggestionId) => card.show(decisions.get(suggestionId) ?? null));
    },
  };
}

function panelOf(target, inside) {
  const row = target.tagName === "TR";
  const box = element("div", "suggestions", ...inside);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "建議");
  if (!row) return box;
  const cell = element("td", "", box);
  cell.colSpan = target.children.length;
  return element("tr", "suggestions-row", cell);
}

const sameCell = range => {
  const cellOf = node => (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest("td, th");
  return cellOf(range.startContainer) === cellOf(range.endContainer);
};

// 第 start 到第 end 個字的範圍
function rangeOf(target, start, end) {
  const range = document.createRange(), texts = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  let at = 0, begun = false;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (!begun && start < at + node.length) {
      range.setStart(node, start - at);
      begun = true;
    }
    if (end <= at + node.length) {
      range.setEnd(node, end - at);
      break;
    }
    at += node.length;
  }
  return range;
}
