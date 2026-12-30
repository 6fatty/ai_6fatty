// 一份講義的畫面：整個畫面都是講義。上方的列可以回到清單、檢查，也可以打開原始講義。

import { checkCard } from "./check.mjs";
import { decisionBar } from "./decision-bar.mjs";
import { element } from "./elements.mjs";
import { leftOutPanel } from "./left-out.mjs";
import { renderHandout, renderText } from "./markdown.mjs";
import { questionsPanel } from "./questions.mjs";
import { reimportPanel } from "./reimport.mjs";
import { markSuggestions } from "./suggestions.mjs";

export function handoutScreen(root, checker, handoutId) {
  root.innerHTML = `
    <header class="top">
      <div class="bar">
        <a class="back" href="#/">← 講義清單</a>
        <span class="name"></span>
        <a class="original" target="_blank" rel="noopener noreferrer" hidden>打開原始講義</a>
        <button type="button" class="start" hidden>檢查</button>
      </div>
    </header>
    <div class="page reading"></div>`;
  const name = root.querySelector(".name"), original = root.querySelector(".original"), page = root.querySelector(".reading");
  const start = root.querySelector(".start");
  const card = checkCard(start, { run: (versionId = shown.versionId) => checker.runCheck(versionId), after: show });
  const questions = questionsPanel({ answer: checker.answerQuestion, after: answered });
  const again = reimportPanel({ reimport: options => checker.reimport(handoutId, options), check: async versionId => {
    await show();
    await checkVersion(versionId);
  } });
  const leftOut = leftOutPanel({ reopen: checker.reopenSuggestion, after: async suggestionId => {
    await show();
    marks.go(suggestionId);
  } });
  const decide = decisionBar(handoutId, suggestionId => marks.go(suggestionId));
  root.querySelector(".top").append(decide.element);
  let marks = null;    // 講義上的標色和建議
  let shown = null;    // 畫面上的講義。沒有新的版本時不重畫，才不會跳回最上面
  let drawn = null;    // 畫面上標出來的建議
  let latest = 0;      // 幾個 show() 同時在等資料庫時，只有最後一個可以畫

  async function show() {
    const mine = ++latest;
    try {
      const handout = await checker.getHandout(handoutId);
      const checked = await checker.getCheck(handout.versionId);
      if (mine !== latest) return;
      const suggestions = checked?.suggestions ?? [];
      // 決定改變時不重畫講義，才不會收起正在看的建議
      const now = JSON.stringify([handout.versionId, suggestions.map(one => ({ ...one, decision: null }))]);
      if (now !== drawn) {
        const article = handout.sourceKind === "pdf" ? renderText(handout.lines) : renderHandout(handout.lines);
        marks = markSuggestions(article, suggestions, { lines: handout.lines, checker, after: show, next: decide.after });
        name.textContent = handout.title;
        original.hidden = !handout.sourceUrl;
        if (handout.sourceUrl) original.href = handout.sourceUrl;
        page.replaceChildren(card.element, leftOut.element, questions.element, again.element, afterClass(handoutId),
          ...(handout.sourceKind === "pdf" ? [pdfNote()] : []), article);
        drawn = now;
      }
      marks.show(suggestions);
      decide.show(checked);
      shown = handout;
      card.show(checked);
      questions.show(checked);
      leftOut.show(checked, handout.lines);
      again.show(handout, checked);
    } catch (problem) {
      if (mine !== latest) return;
      const error = element("p", "error", problem.message);
      error.setAttribute("role", "alert");
      page.replaceChildren(error);
      card.hide();
      decide.show(null);
      drawn = null;
    }
  }

  // 講師回答了一個問題。全部回答完就繼續檢查
  async function answered() {
    await show();
    const checked = await checker.getCheck(shown.versionId);
    if (!["interrupted", "failed"].includes(checked.status)) return;
    await checkVersion();
  }

  // 不給 versionId 時，檢查畫面上的版本
  async function checkVersion(versionId) {
    await card.start(versionId);
    if (document.activeElement === document.body) start.focus({ preventScroll: true });   // 按過的按鈕不見了，游標不要跑回最上面
  }

  show();
  return { refresh: show };
}

function afterClass(handoutId) {
  const link = element("a", "", "上完課了？更新已教概念");
  link.href = `#/handout/${handoutId}/taught`;
  return element("p", "after-class", link);
}

function pdfNote() {
  return element("p", "card pdf-note",
    "這是從 PDF 讀出來的文字，沒有圖片和原本的排版，公式和程式碼可能讀錯。要看原本的樣子，請按「打開原始講義」。");
}
