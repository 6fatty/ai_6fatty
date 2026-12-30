// 一條建議的內容和講師的決定：理由、建議，和「接受、修改後接受、忽略」。
// 做一次以後一直留著，只更新決定，所以打到一半的字和游標不會不見。
// 講義、agent 和講師寫的文字都只放進 textContent 和輸入框。

import { button, element } from "./elements.mjs";

export const KINDS = { untaught: "沒教過" };
const CHOICES = { accepted: "已接受", ignored: "已忽略" };

export function decisionWord(decision) {
  if (!decision) return "";
  return decision.text !== null ? "已修改後接受" : CHOICES[decision.choice];
}

// one 是 getCheck 的一條建議，original 是那一行的原文，checker 是檢查核心。
// after 在存好決定以後呼叫（重新讀資料，再呼叫 show），next 到下一條。
export function decisionCard(one, { original, checker, after, next }) {
  const id = `suggestion-${one.suggestionId}`;
  let busy = false;

  const state = element("p", "state"), error = element("p", "error");
  state.setAttribute("role", "status");
  error.setAttribute("role", "alert");

  const accept = button("接受", `${id}-accept`, () => save(() => checker.acceptSuggestion(one.suggestionId)));
  const edit = button("修改後接受", `${id}-edit`, () => writing.hidden ? open(writing) : close(writing));
  const ignore = button("忽略", `${id}-ignore`, () => save(() => checker.ignoreSuggestion(one.suggestionId)));
  const undo = button("取消決定", `${id}-undo`, () => save(async () => {
    await checker.undecideSuggestion(one.suggestionId);
    accept.focus({ preventScroll: true });   // 這個按鈕會不見
  }));
  const onward = button("下一條", `${id}-next`, next);
  accept.classList.replace("quiet", "accept");

  const writing = form("textarea", "要換上的文字", "接受這段文字", "這裡先放原文，改成你要的樣子。它只會放進修改清單，不會改到講義。",
    text => checker.acceptSuggestion(one.suggestionId, { text }), edit);
  const why = form("input", "忽略的原因（可以不填）", "存原因", "",
    reason => checker.ignoreSuggestion(one.suggestionId, { reason }), ignore);

  const card = element("div", "suggestion",
    element("strong", "", `${KINDS[one.kind]}：${one.concept}`),
    element("p", "", element("b", "", "理由"), one.reason),
    element("p", "", element("b", "", "建議"), one.advice),
    state, element("div", "choices", accept, edit, ignore, undo, onward), writing, why, error);
  card.tabIndex = -1;   // 「下一條」把游標放在這裡，再按 Tab 就是「接受」
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", `第 ${one.line} 行，${KINDS[one.kind]}：${one.concept}`);

  function form(tag, label, action, hint, work, opener) {
    const input = element(tag), name = element("label", "", label), submit = element("button", "quiet", action);
    input.id = name.htmlFor = `${id}-${tag}`;
    input.autocomplete = "off";
    input.spellcheck = false;
    if (tag === "textarea") input.rows = Math.min(8, original.split("\n").length + 2);
    else input.type = "text";
    input.defaultValue = tag === "textarea" ? original : "";
    submit.type = "submit";
    const made = element("form", "words", name, input, ...(hint ? [element("p", "hint", hint)] : []), submit);
    made.hidden = true;
    made.addEventListener("submit", event => {
      event.preventDefault();
      save(async () => {
        await work(input.value);
        if (made === writing) close(made);
        opener.focus({ preventScroll: true });
      });
    });
    made.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.isComposing) return;   // 正在選字時，Esc 是取消選字
      close(made);
      opener.focus({ preventScroll: true });
    });
    return made;
  }

  function open(panel) {
    panel.hidden = false;
    panel.querySelector("textarea, input").focus();
    if (panel === writing) edit.setAttribute("aria-expanded", "true");
  }

  function close(panel) {
    panel.hidden = true;
    if (panel === writing) edit.setAttribute("aria-expanded", "false");
  }

  async function save(work) {
    if (busy) return;
    busy = true;
    error.textContent = "";
    try {
      await work();
      await after();
    } catch (problem) {
      error.textContent = problem.message;   // 打的字留著，可以再按一次
    } finally {
      busy = false;
    }
  }

  function show(decision) {
    const said = !decision ? "還沒決定" : `${decisionWord(decision)}${decision.reason ? `。原因：${decision.reason}` : ""}`;
    if (state.textContent !== said) state.textContent = said;   // 一樣的話不重說
    accept.setAttribute("aria-pressed", String(decision?.choice === "accepted" && decision.text === null));
    ignore.setAttribute("aria-pressed", String(decision?.choice === "ignored"));
    undo.hidden = !decision;
    why.hidden = decision?.choice !== "ignored";
    fill(writing.querySelector("textarea"), decision?.text);
    fill(why.querySelector("input"), decision?.reason);
  }

  // 換成存著的文字。打到一半的字不換掉。決定改掉以後，以前寫的字也留在輸入框，改回來時不用重寫。
  function fill(input, saved) {
    if (!saved) return;
    if (input.value === input.defaultValue) input.value = saved;
    input.defaultValue = saved;
  }

  close(writing);
  show(one.decision);
  return { element: card, show };
}
