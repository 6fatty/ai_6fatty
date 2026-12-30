// 講義上面的檢查狀態：做到哪一步、失敗的原因，或結果。button 是上方列的按鈕。
// 講師按了它，或回答完全部的問題（start），才會呼叫 run（檢查）。做完或失敗以後呼叫 after（重新讀資料，再呼叫 show）。

import { element } from "./elements.mjs";

const BUTTON = { none: "檢查", running: "檢查中…", failed: "再試一次", interrupted: "繼續檢查", done: "再檢查一次" };
const STEP = { waiting: "還沒開始", running: "正在做", done: "完成", failed: "失敗" };

export function checkCard(button, { run, after }) {
  const says = element("p", "says"), steps = element("ol", "steps"), card = element("section", "card check", says, steps);
  says.setAttribute("role", "status");
  card.setAttribute("aria-label", "檢查");
  let started = false;   // 剛按下去，資料庫還沒有這次檢查

  function draw(status, text, list = []) {
    const said = { ...STEP, ...(status === "interrupted" && { running: "停在這裡" }) };
    card.dataset.status = status;
    button.hidden = status === "asking";   // 要先回答問題（questions.mjs），才能繼續
    button.disabled = status === "running";
    button.textContent = BUTTON[status];
    if (says.textContent !== text) says.textContent = text;   // 一樣的話不重說，才不會一直念
    says.classList.toggle("error", status === "failed");
    steps.replaceChildren(...list.map(step => element("li", step.status, `${step.name}：${said[step.status]}`)));
    steps.hidden = !list.length;
  }

  // 不給 versionId 時，檢查畫面上的版本
  async function start(versionId) {
    if (started) return;
    started = true;
    draw("running", "正在開始檢查…");
    let problem = null;
    try {
      await run(versionId);
    } catch (caught) {   // 這一步沒有存下來的失敗，例如資料庫鎖住了
      problem = caught;
    }
    started = false;
    await after();
    if (problem) draw("failed", problem.message);
  }
  button.addEventListener("click", () => start());

  return {
    element: card,
    start,
    // check 是 getCheck 的結果
    show(check) {
      if (!check) return started ? undefined : draw("none", "還沒檢查過這個版本。按上方的「檢查」，AI 會用新生的程度讀一遍，可能要等幾分鐘。");
      if (started && check.status !== "running") return;   // 上一次的結果。做完以後會再呼叫一次
      draw(check.status, words(check), check.status === "done" ? [] : check.steps);
    },
    hide() {
      button.hidden = true;
    },
  };
}

function words({ status, steps, step, error, questions, suggestions, leftOut }) {
  if (status === "running") {
    const at = steps.indexOf(step) + 1;
    return `正在檢查，第 ${at} 步，共 ${steps.length} 步：${step.name}。可能要等幾分鐘，請不要關掉或重新整理這一頁。`;
  }
  if (status === "asking") {
    return `檢查先停下來，等你回答下面的 ${questions.length} 個問題。全部回答完，就會從這裡繼續，不用重新拆解講義。`;
  }
  if (status === "failed") return `檢查停在「${step.name}」。${error}`;
  if (status === "interrupted" && step.status === "waiting") {
    return `前面的步驟做好了，還沒做「${step.name}」。按上方的「繼續檢查」，會從這一步接著做。`;
  }
  if (status === "interrupted") {
    return `上次檢查停在「${step.name}」，可能是網頁關掉了。按上方的「繼續檢查」，會從這一步接著做。`
      + "如果另一個分頁正在檢查，請等它做完。";
  }
  const others = leftOut.length ? `另外有 ${leftOut.length} 條以前忽略過，那一行的原文也沒變，所以沒有再列出。` : "";
  if (!suggestions.length) return others ? `檢查完成，沒有新的建議。${others}` : "檢查完成，沒有找到「沒教過」的地方。";
  return `檢查完成，有 ${suggestions.length} 個「沒教過」的地方。點標色的句子，就會在下面看到理由和建議。${others}`;
}
