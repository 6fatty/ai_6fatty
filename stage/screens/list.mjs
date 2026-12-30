// 講義清單的畫面：匯入講義，和選一份來看。規則都在檢查核心（checker/）。

const DONE = { new: "已匯入", updated: "已更新，以前的版本也留著", same: "內容和上次一樣" };

export function listScreen(root, checker) {
  root.innerHTML = `
    <div class="page">
      <h1>講義清單</h1>
      <p class="lead">匯入講義，發下去以前先用新生的程度檢查。<a href="#/concepts">管理已教概念</a></p>
      <div class="card import">
      <form class="hackmd">
        <label for="link">公開的 HackMD 連結</label>
        <div class="row">
          <input id="link" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://hackmd.io/…">
          <button type="submit">匯入</button>
        </div>
        <p class="status" role="status"></p>
      </form>
      <form class="pdf">
        <label for="file">或 PDF 檔案</label>
        <div class="row">
          <input id="file" type="file" accept=".pdf,application/pdf" required>
          <button type="submit">上傳</button>
        </div>
        <p class="hint">一份最多 5 MB。檔名一樣時，會當成同一份講義的新版本。只會讀出文字，不會顯示圖片和原本的排版，公式和程式碼可能讀錯。</p>
        <p class="status" role="status"></p>
      </form>
      <p class="hint">這個專案的資料是公開的，所以只匯入可以公開的講義。PDF 的原始檔案也會存進來。</p>
      </div>
      <ul class="handouts"></ul>
      <p class="error" role="alert"></p>
    </div>`;
  const list = root.querySelector(".handouts"), error = root.querySelector(".error");

  importForm(root.querySelector(".hackmd"), "正在讀 HackMD…", input => checker.importHackmd(input.value));
  importForm(root.querySelector(".pdf"), "正在讀 PDF…", input => checker.importPdf(input.files[0]));

  function importForm(form, waiting, run) {
    const input = form.querySelector("input"), button = form.querySelector("button"), status = form.querySelector(".status");
    const say = (text, bad = false) => {
      status.textContent = text;
      status.classList.toggle("error", bad);
    };
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      say(waiting);
      try {
        const { status: result, handoutId } = await run(input);
        const { title } = await checker.getHandout(handoutId);
        input.value = "";
        say(`「${title}」${DONE[result]}。`);
        await show();
      } catch (problem) {
        say(problem.message, true);   // 連結或檔案留著，可以直接改
      } finally {
        button.disabled = false;
      }
    });
  }

  async function show() {
    try {
      const [handouts, checks] = await Promise.all([checker.listHandouts(), checker.listCheckStates()]);
      error.textContent = "";
      list.replaceChildren(...handouts.map(handout => item(handout, checks.find(one => one.versionId === handout.versionId))));
      if (!handouts.length) {
        const empty = document.createElement("li");
        empty.className = "empty";
        empty.textContent = "還沒有講義。在上面貼一個連結，或選一個 PDF。";
        list.append(empty);
      }
    } catch (problem) {
      error.textContent = problem.message;
    }
  }

  show();
  return { refresh: show };
}

// check 是 listCheckStates 的一個。剛好有新的版本、還沒讀到時，當成還沒檢查
function checkWords(check) {
  if (check?.status === "done") {
    const others = check.leftOut ? `，另外 ${check.leftOut} 條以前忽略過` : "";
    if (!check.suggestions) return others ? `檢查完成，沒有新的建議${others}` : "檢查完成，沒有建議";
    return (check.undecided ? `檢查完成，還有 ${check.undecided} 條建議沒處理` : "檢查完成，建議都處理好了") + others;
  }
  return { running: "檢查中", asking: "檢查停下來，等你回答問題", failed: "檢查失敗", interrupted: "檢查停在一半", ready: "拆解過了，還沒檢查完" }[check?.status] ?? "還沒檢查";
}

function item(handout, check) {
  const li = document.createElement("li"), link = document.createElement("a");
  const title = document.createElement("strong"), about = document.createElement("span");
  const state = document.createElement("span");
  state.className = "check-state";
  state.textContent = checkWords(check);
  title.textContent = handout.title;
  about.textContent = `${{ hackmd: "HackMD", pdf: "PDF" }[handout.sourceKind]}・${shortTime(handout.importedAt)} 匯入`;
  link.className = "card";
  link.href = `#/handout/${handout.handoutId}`;
  link.append(title, about, state);
  li.append(link);
  return li;
}

// "2026-12-07 15:57:53" → "2026/12/7 15:57"
function shortTime(time) {
  const [, year, month, day, clock] = time.match(/^(\d+)-(\d+)-(\d+) (\d+:\d+)/);
  return `${year}/${Number(month)}/${Number(day)} ${clock}`;
}
