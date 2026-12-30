// 已教概念的畫面：新增、改名、別名、教過沒有、合併、細分和刪除。規則都在檢查核心（checker/）。
// 一次只打開一個概念：mode 是 "edit"（改名和別名）、"merge"（合併）、"split"（細分）或 "delete"（刪除前的確認）。

import { mergePanel, splitPanel } from "./concept-changes.mjs";
import { button, element } from "./elements.mjs";

export function conceptsScreen(root, checker) {
  root.innerHTML = `
    <header class="bar"><a class="back" href="#/">← 講義清單</a></header>
    <div class="page concepts-page">
      <h1>已教概念</h1>
      <p class="lead">記下社團教過什麼。檢查講義時，用到沒教過的概念就會提醒。匯入講義不會改變這份清單，只有你能決定教過沒有。</p>
      <form class="card add">
        <label for="names">新增概念</label>
        <textarea id="names" rows="3" autocomplete="off" spellcheck="false" aria-describedby="names-hint" placeholder="例如：變數、條件判斷、迴圈"></textarea>
        <p class="hint" id="names-hint">可以一次輸入幾個，用換行或頓號隔開。也可以打開以前上過的講義，按「更新已教概念」。</p>
        <div class="row">
          <label class="check"><input type="checkbox" checked>這些已經教過</label>
          <button type="submit">新增</button>
        </div>
      </form>
      <p class="count"></p>
      <ul class="concepts"></ul>
      <p class="status" role="status"></p>
    </div>`;
  const form = root.querySelector("form"), names = root.querySelector("textarea"), allTaught = form.querySelector("[type=checkbox]");
  const count = root.querySelector(".count"), list = root.querySelector(".concepts"), status = root.querySelector(".status");
  let concepts = [], opened = null, mode = "edit", draft = {}, drawn = null, busy = false;

  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle("error", bad);
  };

  // 做一件會改資料的事，再重畫。失敗時說明原因，打的字留在輸入框，可以直接改。
  async function change(work, done) {
    if (busy) return;
    busy = true;
    try {
      const said = await work();
      done?.();
      await show();
      say(said);
    } catch (problem) {
      await show();   // 勾選框要回到存著的樣子
      say(problem.message, true);
    } finally {
      busy = false;
    }
  }

  list.addEventListener("change", () => say(""));   // 講師正在改選擇，上一次的訊息不用再擋著

  form.addEventListener("submit", event => {
    event.preventDefault();
    change(async () => {
      const added = await checker.addConcepts(names.value, { taught: allTaught.checked });
      return `已新增 ${added.length} 個${allTaught.checked ? "已教概念" : "還沒教過的概念"}。`;
    }, () => { names.value = ""; });
  });

  async function show() {
    try {
      concepts = await checker.listConcepts();
      draw();
    } catch (problem) {
      say(problem.message, true);
    }
  }

  // 存好的字不用再留著。照名字找，因為等資料庫的時候可能已經重畫過
  function forget(key) {
    const input = find(list, key);
    if (input) input.value = input.defaultValue;
  }

  function open(conceptId, how = "edit") {
    opened = conceptId;
    mode = how;
    draft = {};   // 合併或細分選到一半的東西
    say("");
    draw();
  }

  function draw() {
    if (!concepts.some(concept => concept.conceptId === opened)) opened = null;
    const now = JSON.stringify([concepts, opened, mode]);
    if (now === drawn) {   // 沒有改變時不重畫，才不會打斷正在打的字
      for (const box of list.querySelectorAll(".taught input")) box.checked = box.defaultChecked;
      return;
    }
    drawn = now;
    const taught = concepts.filter(concept => concept.taught).length;
    count.textContent = concepts.length ? `共 ${concepts.length} 個概念，已經教過 ${taught} 個。` : "";
    keepTyping(list, () => list.replaceChildren(...(concepts.length ? concepts.map(item) : [empty()])));
  }

  function item(concept) {
    const { conceptId, name, taught, aliases } = concept;
    const li = element("li", "card concept"), id = `concept-${conceptId}`;
    const box = element("input");
    box.type = "checkbox";
    box.checked = box.defaultChecked = taught;
    box.dataset.key = `${id}-taught`;
    box.setAttribute("aria-label", `「${name}」已經教過`);
    box.addEventListener("change", () => change(async () => {
      await checker.setTaught(conceptId, box.checked);
      return box.checked ? `「${name}」現在是已教概念。` : `「${name}」改成還沒教過。`;
    }));
    const edit = button("編輯", `${id}-edit`, () => open(opened === conceptId && mode === "edit" ? null : conceptId));
    edit.setAttribute("aria-label", `編輯「${name}」`);
    edit.setAttribute("aria-expanded", opened === conceptId && mode === "edit");
    const remove = button("刪除", `${id}-delete`, () => {
      open(conceptId, "delete");
      list.querySelector(".panel .cancel")?.focus();
    });
    remove.setAttribute("aria-label", `刪除「${name}」`);

    const about = element("div", "about", element("strong", "", name));
    if (aliases.length) about.append(element("span", "", `別名：${aliases.join("、")}`));
    li.append(element("div", "row", about, element("label", "check taught", box, "教過"), element("div", "buttons", edit, remove)));
    if (opened === conceptId) li.append(PANELS[mode](concept, id));
    return li;
  }

  function editPanel({ conceptId, name, aliases }, id) {
    const rename = field("名稱", `${id}-name`, name, "改名", wanted => change(async () => {
      await checker.renameConcept(conceptId, wanted);
      return "已改名。";
    }, () => forget(`${id}-name`)));
    const chips = element("ul", "aliases", ...aliases.map(alias => {
      const remove = button("拿掉", `${id}-alias-${alias}`, () => change(async () => {
        await checker.removeAlias(conceptId, alias);
        return `已拿掉別名「${alias}」。`;
      }));
      remove.setAttribute("aria-label", `拿掉別名「${alias}」`);
      return element("li", "", element("span", "", alias), remove);
    }));
    const add = field("新增別名", `${id}-alias`, "", "新增", wanted => change(async () => {
      await checker.addAlias(conceptId, wanted);
      return "已新增別名。";
    }, () => forget(`${id}-alias`)));
    add.append(element("p", "hint", "別名是同一個概念的另一個說法，例如「二分搜」和「binary search」。檢查時算同一個概念。"));
    const start = (text, how, first) => {
      const made = button(text, `${id}-${how}`, () => {
        open(conceptId, how);
        list.querySelector(first)?.focus();
      });
      made.setAttribute("aria-label", `${text}「${name}」`);
      return made;
    };
    const others = element("div", "buttons", ...(concepts.length > 1 ? [start("合併", "merge", ".panel select")] : []),
      start("細分", "split", ".panel input"));
    return element("div", "panel", rename, ...(aliases.length ? [chips] : []), add, others,
      element("p", "hint", "合併：和另一個一樣的概念變成一個。細分：換成幾個更小的概念。"));
  }

  // 合併和細分共用的：選到一半的東西、重做面板，和取消後回到編輯
  const choosing = (concept, id) => ({
    concept, concepts, draft, id,
    redraw() {
      drawn = null;
      draw();
    },
    cancel() {
      const from = mode;
      open(concept.conceptId);
      find(list, `${id}-${from}`)?.focus();
    },
  });

  const merging = (concept, id) => mergePanel({
    ...choosing(concept, id),
    save: (keep, gone, taught) => change(async () => {
      await checker.mergeConcepts(keep.conceptId, gone.conceptId, { taught });
      return `已把「${gone.name}」合併到「${keep.name}」。`;
    }, () => { opened = null; }),
  });

  const splitting = (concept, id) => splitPanel({
    ...choosing(concept, id),
    save: choices => change(async () => {
      const added = await checker.splitConcept(concept.conceptId, choices);
      return `已把「${concept.name}」細分成${added.map(one => `「${one.name}」`).join("、")}。`;
    }, () => { opened = null; }),
  });

  function deletePanel({ conceptId, name, taught, aliases }, id) {
    const effects = [
      ...(aliases.length ? [`它的別名也會一起刪除：${aliases.join("、")}。`] : []),
      taught ? "它現在是已教概念。刪除後，講義用到它就可能被提醒「沒教過」。" : "它還沒教過，所以已教概念不會變少。",
      "刪除後不能復原。講義的內容不會改變。",
    ];
    const cancel = button("取消", `${id}-cancel`, () => {
      open(null);
      find(list, `${id}-delete`)?.focus();
    });
    cancel.classList.add("cancel");
    const sure = button("確定刪除", `${id}-sure`, () => change(async () => {
      await checker.deleteConcept(conceptId);
      return `已刪除「${name}」。`;
    }));
    sure.className = "danger";
    const panel = element("div", "panel", element("p", "question", `要刪除「${name}」嗎？`),
      element("ul", "effects", ...effects.map(effect => element("li", "", effect))), element("div", "buttons", cancel, sure));
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", `刪除「${name}」前的確認`);
    return panel;
  }

  const PANELS = { edit: editPanel, merge: merging, split: splitting, delete: deletePanel };
  show();
  return { refresh: show };
}

function empty() {
  return element("li", "empty",
    element("strong", "", "還沒有概念"),
    element("span", "", "先想想新生上過哪些課，在上面輸入教過的概念，再按「新增」。之後隨時可以改。"));
}

// 一個輸入框和它的按鈕。沒改過的輸入框，重畫後會換成新的值
function field(label, key, value, action, save) {
  const input = element("input");
  input.type = "text";
  input.id = input.dataset.key = key;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("value", value);
  const name = element("label", "", label);
  name.htmlFor = key;
  const submit = element("button", "quiet", action);
  submit.type = "submit";
  submit.dataset.key = `${key}-save`;
  const form = element("form", "field", name, element("div", "row", input, submit));
  form.addEventListener("submit", event => {
    event.preventDefault();
    save(input.value);
  });
  return form;
}

const find = (list, key) => [...list.querySelectorAll("[data-key]")].find(made => made.dataset.key === key);

// 重畫以後，打到一半的字和游標的位置還在。
function keepTyping(list, redraw) {
  const typed = [...list.querySelectorAll("input[type=text]")].filter(input => input.value !== input.defaultValue)
    .map(input => [input.dataset.key, input.value]);
  const here = list.contains(document.activeElement) ? document.activeElement : null;
  const key = here?.dataset.key, from = here?.selectionStart, to = here?.selectionEnd;
  redraw();
  for (const [name, value] of typed) {
    const input = find(list, name);
    if (input) input.value = value;
  }
  const focused = key && find(list, key);
  if (!focused) return;
  focused.focus({ preventScroll: true });
  if (focused.type === "text") focused.setSelectionRange(from, to);
}
