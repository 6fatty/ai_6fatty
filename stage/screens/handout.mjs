// 一份講義的畫面：整個畫面都是講義。上方的列可以回到清單，也可以打開原始講義。

import { renderHandout, renderText } from "./markdown.mjs";

export function handoutScreen(root, checker, handoutId) {
  root.innerHTML = `
    <header class="bar">
      <a class="back" href="#/">← 講義清單</a>
      <span class="name"></span>
      <a class="original" target="_blank" rel="noopener noreferrer" hidden>打開原始講義</a>
    </header>
    <div class="page reading"></div>`;
  const name = root.querySelector(".name"), original = root.querySelector(".original"), page = root.querySelector(".reading");
  let shown = null;   // 畫面上的版本。沒有新的版本時不重畫，才不會跳回最上面

  async function show() {
    try {
      const handout = await checker.getHandout(handoutId);
      if (handout.versionId === shown) return;
      name.textContent = handout.title;
      original.hidden = !handout.sourceUrl;
      if (handout.sourceUrl) original.href = handout.sourceUrl;
      page.replaceChildren(...(handout.sourceKind === "pdf" ? [pdfNote(), renderText(handout.lines)] : [renderHandout(handout.lines)]));
      shown = handout.versionId;
    } catch (problem) {
      const error = document.createElement("p");
      error.className = "error";
      error.setAttribute("role", "alert");
      error.textContent = problem.message;
      page.replaceChildren(error);
      shown = null;
    }
  }

  show();
  return { refresh: show };
}

function pdfNote() {
  const note = document.createElement("p");
  note.className = "card pdf-note";
  note.textContent = "這是從 PDF 讀出來的文字，沒有圖片和原本的排版，公式和程式碼可能讀錯。要看原本的樣子，請按「打開原始講義」。";
  return note;
}
