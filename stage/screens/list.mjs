// 講義清單的畫面：匯入講義，和選一份來看。規則都在檢查核心（checker/）。

const DONE = { new: "已匯入", updated: "已更新，以前的版本也留著", same: "內容和上次一樣" };

export function listScreen(root, checker) {
  root.innerHTML = `
    <div class="page">
      <h1>講義清單</h1>
      <p class="lead">匯入講義，發下去以前先用新生的程度檢查。<a href="#/concepts">管理已教概念</a></p>
      <form class="card import">
        <label for="link">公開的 HackMD 連結</label>
        <div class="row">
          <input id="link" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://hackmd.io/…">
          <button type="submit">匯入</button>
        </div>
        <p class="hint">這個專案的資料是公開的，所以只匯入可以公開的講義。</p>
        <p class="status" role="status"></p>
      </form>
      <ul class="handouts"></ul>
      <p class="error" role="alert"></p>
    </div>`;
  const form = root.querySelector("form"), input = root.querySelector("input"), button = root.querySelector("button");
  const status = root.querySelector(".status"), list = root.querySelector(".handouts"), error = root.querySelector(".error");

  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle("error", bad);
  };

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    say("正在讀 HackMD…");
    try {
      const { status: result, handoutId } = await checker.importHackmd(input.value);
      const { title } = await checker.getHandout(handoutId);
      input.value = "";
      say(`「${title}」${DONE[result]}。`);
      await show();
    } catch (problem) {
      say(problem.message, true);   // 連結留在輸入框，可以直接改
    } finally {
      button.disabled = false;
    }
  });

  async function show() {
    try {
      const handouts = await checker.listHandouts();
      error.textContent = "";
      list.replaceChildren(...handouts.map(item));
      if (!handouts.length) {
        const empty = document.createElement("li");
        empty.className = "empty";
        empty.textContent = "還沒有講義。在上面貼一個連結，再按「匯入」。";
        list.append(empty);
      }
    } catch (problem) {
      error.textContent = problem.message;
    }
  }

  show();
  return { refresh: show };
}

function item(handout) {
  const li = document.createElement("li"), link = document.createElement("a");
  const title = document.createElement("strong"), about = document.createElement("span");
  title.textContent = handout.title;
  about.textContent = `${{ hackmd: "HackMD", pdf: "PDF" }[handout.sourceKind]}・${shortTime(handout.importedAt)} 匯入`;
  link.className = "card";
  link.href = `#/handout/${handout.handoutId}`;
  link.append(title, about);
  li.append(link);
  return li;
}

// "2026-12-07 15:57:53" → "2026/12/7 15:57"
function shortTime(time) {
  const [, year, month, day, clock] = time.match(/^(\d+)-(\d+)-(\d+) (\d+:\d+)/);
  return `${year}/${Number(month)}/${Number(day)} ${clock}`;
}
