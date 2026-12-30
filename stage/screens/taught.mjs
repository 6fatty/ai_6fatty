// 上完課更新已教概念的畫面：列出這份講義解釋過的概念，講師拿掉沒教到的，再確認。規則都在檢查核心（checker/）。
// 還沒拆解過的講義，講師按了按鈕才拆解，因為那會問 agent。

import { element } from "./elements.mjs";
import { questionsPanel } from "./questions.mjs";

export function taughtScreen(root, checker, handoutId) {
  root.innerHTML = `
    <header class="bar"><a class="back">← 回到講義</a></header>
    <div class="page concepts-page taught-page">
      <h1 tabindex="-1">更新已教概念</h1>
      <p class="lead"></p>
      <div class="asked"></div>
      <div class="found"></div>
      <p class="status" role="status" tabindex="-1"></p>
    </div>`;
  root.querySelector(".back").href = `#/handout/${handoutId}`;
  const title = root.querySelector("h1"), lead = root.querySelector(".lead"), page = root.querySelector(".found"), status = root.querySelector(".status");
  const off = new Set();   // 講師拿掉的概念。預設全部勾選，所以只記拿掉的
  const questions = questionsPanel({ answer: checker.answerQuestion, after: show });   // 拆解員不確定是不是同一個概念的
  root.querySelector(".asked").append(questions.element);
  let handout = null, drawn = null, busy = false, latest = 0;

  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle("error", bad);
  };

  async function show() {
    const mine = ++latest;   // 幾個 show() 同時在等資料庫時，只有最後一個可以畫
    try {
      const read = await checker.getHandout(handoutId);
      const explained = await checker.listExplained(read.versionId);
      const check = await checker.getCheck(read.versionId);
      if (mine !== latest) return;
      handout = read;
      questions.show(explained && check);
      const now = JSON.stringify([handout.versionId, explained, explained ? null : [check?.status, check?.error], busy]);
      if (now === drawn) return;   // 沒有改變時不重畫，游標才留在原來的地方
      drawn = now;
      lead.textContent = `「${handout.title}」`;
      const focused = page.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      page.replaceChildren(...(explained ? choices(explained) : [notYet(check)]));
      if (focused) [...page.querySelectorAll("[data-key]")].find(one => one.dataset.key === focused)?.focus({ preventScroll: true });
    } catch (problem) {
      if (mine === latest) say(problem.message, true);
    }
  }

  // 做一件事，再重畫。做的時候按鈕不能按
  async function work(run) {
    if (busy) return;
    busy = true;
    say("");
    let said, bad = false;
    try {
      const doing = run();
      await show();
      said = await doing;
    } catch (problem) {
      [said, bad] = [problem.message, true];
    }
    busy = false;
    await show();
    if (said) say(said, bad);
    if (document.activeElement !== document.body) return;
    // 按過的按鈕不見了，或剛剛不能按。用鍵盤的人要從這裡接著做
    (said ? status : page.querySelector("[data-key]") ?? title).focus({ preventScroll: true });
  }

  // 還沒拆解過
  function notYet(check) {
    const running = busy || check?.status === "running", failed = !running && check?.status === "failed";
    const text = running ? "正在找這份講義解釋過的概念，可能要等幾分鐘。請不要關掉或重新整理這一頁。"
      : failed ? check.error
      : check?.status === "interrupted" ? "上次沒有做完，可能是網頁關掉了。如果另一個分頁正在做，請等它做完。"
      : "AI 還沒讀過這個版本。按下面的按鈕，AI 會找出它解釋過哪些概念，可能要等幾分鐘。這不是完整的檢查，也不會改變已教概念。";
    const start = action(running ? "正在找…" : check ? "再試一次" : "找出概念", "start", () => work(async () => {
      await checker.breakDown(handout.versionId);
    }));
    start.disabled = running;
    const says = element("p", failed ? "error" : "", text);
    says.setAttribute("role", "status");
    return element("section", "card ask", says, start);
  }

  function choices(explained) {
    if (!explained.length) {
      const link = element("a", "", "已教概念");
      link.href = "#/concepts";
      return [element("p", "card none", "這份講義沒有解釋概念，所以沒有可以更新的。要自己新增時，請到", link, "。")];
    }
    const open = explained.filter(one => !one.taught), done = explained.filter(one => one.taught), made = [];
    if (open.length) {
      const save = action("", "save", null), count = () => { save.textContent = `確認教過 ${open.filter(one => !off.has(one.name)).length} 個`; };
      save.type = "submit";
      save.disabled = busy;
      count();
      const form = element("form", "", element("h2", "", "這次教了哪些？"),
        element("p", "hint", "這些是講義解釋過、還沒教過的概念。拿掉沒教到的，再按「確認教過」。按下去以前，什麼都不會改變。"),
        element("ul", "concepts", ...open.map(one => element("li", "card concept", choice(one, count)))), save);
      form.addEventListener("submit", event => {
        event.preventDefault();
        const chosen = open.filter(one => !off.has(one.name));
        work(async () => {
          await checker.confirmTaught(chosen);
          return `已更新。${chosen.map(one => `「${one.name}」`).join("、")}現在是已教概念。`;
        });
      });
      made.push(form);
    }
    if (done.length) {
      made.push(element("section", "before", element("h2", "", "已經教過"),
        element("p", "hint", `${open.length ? "" : "這份講義解釋過的概念都教過了。"}這些已經是已教概念，不會因為這次的更新改變。`),
        element("ul", "concepts", ...done.map(one => element("li", "card concept", element("div", "row", about(one), element("span", "badge", "已經教過")))))));
    }
    return made;
  }

  function choice(one, changed) {
    const box = element("input");
    box.type = "checkbox";
    box.checked = !off.has(one.name);
    box.dataset.key = `box-${one.name}`;
    box.addEventListener("change", () => {
      if (box.checked) off.delete(one.name); else off.add(one.name);
      say("");
      changed();
    });
    return element("label", "pick", box, about(one));
  }

  // 名稱，和講義開始解釋它的那一行
  function about({ name, taught, explainedLine, maybeSameAs }) {
    const made = element("span", "about", element("strong", "", name),
      element("span", "", `第 ${explainedLine} 行：${short(handout.lines[explainedLine - 1])}`));
    if (maybeSameAs && !taught) {
      made.append(element("span", "maybe", `還不確定它和「${maybeSameAs}」是不是同一個概念。現在確認的話，會分開記。`));
    }
    return made;
  }

  show();
  return { refresh: show };
}

const short = line => line.trim().length > 60 ? `${line.trim().slice(0, 60)}…` : line.trim();

function action(text, key, press) {
  const made = element("button", "", text);
  made.type = "button";
  made.dataset.key = key;
  if (press) made.addEventListener("click", press);
  return made;
}
