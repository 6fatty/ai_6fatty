// 改好原始講義以後，按一次就重新匯入並檢查。內容沒有改變時先停下來，由講師決定要不要再檢查。
// HackMD 用原本的連結。PDF 要再選一次檔案。

import { button, element } from "./elements.mjs";

// reimport(選項) 是檢查核心的 reimport。check(版本的編號) 重新讀資料並開始檢查，做完才回來。
export function reimportPanel({ reimport, check }) {
  const input = element("input"), label = element("label", "", "改好的 PDF"), hint = element("p", "hint");
  input.type = "file";
  input.accept = ".pdf,application/pdf";
  input.id = label.htmlFor = "new-file";
  const begin = element("button", "", "重新匯入並檢查"), says = element("p", "says"), error = element("p", "error");
  begin.type = "submit";
  says.setAttribute("role", "status");
  error.setAttribute("role", "alert");
  const yes = button("還是再檢查一次", "check-anyway", () => run(anyway)), no = button("不用", "no-check", () => {
    ask(null);
    says.textContent = "";
    begin.focus({ preventScroll: true });
  });
  const choices = element("div", "choices", yes, no);
  const form = element("form", "", element("h2", "", "改好原始講義了？"), hint, label, element("div", "row", input, begin), says, choices, error);
  const panel = element("section", "card reimport", form);
  panel.setAttribute("aria-label", "重新匯入");
  let handout = null, finished = false, busy = false, anyway = null;   // anyway：講師說還是要檢查時做的事

  function ask(work) {
    anyway = work;
    choices.hidden = !work;
  }

  async function run(work) {
    if (busy || !work) return;
    busy = true;
    ask(null);
    error.textContent = "";
    try {
      await work();
    } catch (problem) {
      says.textContent = "";
      error.textContent = problem.message;   // 選好的檔案留著，可以再按一次
    } finally {
      busy = false;
    }
  }

  async function start(versionId, text) {
    says.textContent = text;
    form.reset();
    await check(versionId);
    says.textContent = "";
  }

  async function again() {
    const file = input.files[0] ?? null, updated = "已匯入新的版本，開始檢查。以前的版本也留著。";
    says.textContent = handout.sourceKind === "pdf" ? "正在讀 PDF…" : "正在讀 HackMD…";
    const { status, versionId } = await reimport({ file });
    if (status === "updated") return start(versionId, updated);
    says.textContent = `${status === "same_text" ? "檔案不同，但是文字和上次一樣，而檢查只看文字" : "內容和上次匯入的一樣"}，所以還沒有開始檢查。`
      + (finished ? "再檢查一次時，除了忽略過的，其他的建議都要重新決定。" : "這個版本還沒檢查完。") + "要檢查嗎？";
    ask(async () => {
      const now = status === "same_text" ? await reimport({ file, evenSameText: true }) : { versionId };
      await start(now.versionId, status === "same_text" ? updated : "開始檢查。");
    });
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    run(again);
  });
  input.addEventListener("change", () => {
    const other = input.files[0] && input.files[0].name !== handout.fileName;
    ask(null);
    error.textContent = "";
    says.textContent = other ? `檔名和原本的「${handout.fileName}」不一樣。按「重新匯入並檢查」，還是會當成這份講義的新版本。` : "";
  });
  ask(null);

  return {
    element: panel,
    // now 是 getHandout 的結果，checked 是 getCheck 的結果
    show(now, checked) {
      const pdf = now.sourceKind === "pdf";
      if (now.versionId !== handout?.versionId && !busy) {   // 別的分頁匯入了新的版本
        ask(null);
        says.textContent = "";
      }
      handout = now;
      finished = checked?.status === "done";
      label.hidden = input.hidden = !pdf;
      hint.textContent = `${pdf ? "選改好的檔案" : "會從同一個連結讀新的內容"}，內容有改就直接開始檢查。忽略過、那一行原文也沒變的建議不會再列出來。`;
      begin.disabled = yes.disabled = checked?.status === "running";
    },
  };
}
