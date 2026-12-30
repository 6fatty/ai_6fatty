// 合併和細分的面板：講師先選，下面馬上寫出會改變什麼，按了確定才執行。規則都在檢查核心（checker/）。
// draft 記下選到一半的東西，由 concepts.mjs 保管，所以清單重畫後還在。redraw 會重做整個面板。

import { button, element } from "./elements.mjs";

const quoted = names => names.map(name => `「${name}」`).join("、");
const taughtWord = taught => taught ? "已經教過" : "還沒教過";

export function mergePanel({ concept, concepts, draft, id, redraw, cancel, save }) {
  const others = concepts.filter(other => other.conceptId !== concept.conceptId);
  const other = others.find(one => one.conceptId === draft.other);
  const pick = choice("和哪一個概念合併？", `${id}-merge-with`, others.map(one => [one.conceptId, one.name]), other?.conceptId, value => {
    Object.assign(draft, { other: value, keep: concept.conceptId, taught: undefined });
    redraw();
  });
  const parts = [pick];
  if (other) {
    const both = [concept, other], keep = both.find(one => one.conceptId === draft.keep), gone = both.find(one => one !== keep);
    const mustDecide = keep.taught !== gone.taught, taught = mustDecide ? draft.taught : keep.taught;
    parts.push(radios("留下哪一個名稱？", `${id}-keep`, both.map(one => [one.conceptId, one.name]), draft.keep, value => {
      draft.keep = value;
      redraw();
    }));
    if (mustDecide) {
      const known = both.find(one => one.taught), unknown = both.find(one => !one.taught);
      parts.push(radios(`「${known.name}」教過，「${unknown.name}」還沒教過。合併後算不算教過？`, `${id}-merged-taught`,
        [[true, taughtWord(true)], [false, taughtWord(false)]], draft.taught, value => {
          draft.taught = value;
          redraw();
        }));
    }
    parts.push(effects([
      `「${gone.name}」不再是一個概念，會變成「${keep.name}」的別名。`,
      ...(gone.aliases.length ? [`它的別名也會變成「${keep.name}」的別名：${gone.aliases.join("、")}。`] : []),
      taught === undefined ? "還沒決定合併後算不算教過。" : `合併後，「${keep.name}」${taught ? "是已教概念" : "還沒教過"}。`,
      "合併後不能復原。講義的內容不會改變。",
    ]), confirm("確定合併", id, cancel, () => save(keep, gone, mustDecide ? draft.taught : undefined)));
  } else {
    parts.push(element("div", "buttons", button("取消", `${id}-cancel`, cancel)));
  }
  return panel(`合併「${concept.name}」`, ...parts);
}

export function splitPanel({ concept, draft, id, redraw, cancel, save }) {
  draft.parts ??= [newPart(), newPart()];
  draft.aliases ??= {};   // 別名 → 新的概念的 key，不要保留時是 null，還沒決定時沒有
  const { parts } = draft;
  const called = part => part.name.trim() || `第 ${parts.indexOf(part) + 1} 個新的概念`;
  const summary = effects([]), options = [];

  // 打字時只改有關的文字，不重做輸入框，才不會打斷注音輸入
  function update() {
    for (const [option, part] of options) option.textContent = called(part);
    const undecided = concept.aliases.filter(alias => draft.aliases[alias] === undefined);
    const dropped = concept.aliases.filter(alias => draft.aliases[alias] === null);
    summary.replaceChildren(...[
      `「${concept.name}」會從清單移除，換成這 ${parts.length} 個新的概念。`,
      ...parts.map(part => {
        const given = concept.aliases.filter(alias => draft.aliases[alias] === part.key);
        return `「${called(part)}」：${part.taught === undefined ? "還沒決定教過沒有" : taughtWord(part.taught)}${given.length ? `，別名是${quoted(given)}` : ""}。`;
      }),
      ...(dropped.length ? [`不保留的別名：${quoted(dropped)}。`] : []),
      ...(undecided.length ? [`還沒決定要給誰的別名：${quoted(undecided)}。`] : []),
      "細分後不能復原。講義的內容不會改變。",
    ].map(text => element("li", "", text)));
  }

  const rows = parts.map((part, index) => {
    const key = `${id}-part-${part.key}`, input = element("input");
    input.type = "text";
    input.id = input.dataset.key = key;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = part.name;
    input.addEventListener("input", () => {
      part.name = input.value;
      update();
    });
    const label = element("label", "", `第 ${index + 1} 個新的概念`);
    label.htmlFor = key;
    const row = element("div", "row", input);
    if (parts.length > 2) {
      const remove = button("移除", `${key}-remove`, () => {
        parts.splice(index, 1);
        for (const alias of concept.aliases) if (draft.aliases[alias] === part.key) delete draft.aliases[alias];
        redraw();
      });
      remove.setAttribute("aria-label", `移除第 ${index + 1} 個新的概念`);
      row.append(remove);
    }
    return element("div", "part", label, row, radios(`第 ${index + 1} 個教過了嗎？`, `${key}-taught`,
      [[true, taughtWord(true)], [false, taughtWord(false)]], part.taught, value => {
        part.taught = value;
        update();
      }));
  });
  const more = button("再加一個", `${id}-more`, () => {
    parts.push(newPart());
    redraw();
  });
  const aliases = concept.aliases.map((alias, index) => {
    const made = choice(`別名「${alias}」要給誰？`, `${id}-give-${index}`,
      [...parts.map(part => [part.key, called(part)]), [null, "不要保留"]], draft.aliases[alias], value => {
        draft.aliases[alias] = value;
        update();
      });
    options.push(...parts.map((part, at) => [made.querySelectorAll("option")[at + 1], part]));
    return made;
  });
  update();
  return panel(`細分「${concept.name}」`,
    element("p", "hint", "用幾個更小的概念取代它。每一個都由你決定教過沒有，不會自動算教過。"),
    ...rows, element("div", "buttons more", more), ...aliases, summary,
    confirm("確定細分", id, cancel, () => save({
      parts: parts.map(({ name, taught }) => ({ name, taught })),
      aliases: Object.fromEntries(concept.aliases.filter(alias => draft.aliases[alias] !== undefined)
        .map(alias => [alias, draft.aliases[alias] === null ? null : parts.findIndex(part => part.key === draft.aliases[alias])])),
    })));
}

let lastKey = 0;
const newPart = () => ({ key: ++lastKey, name: "", taught: undefined });

function panel(title, ...children) {
  const made = element("div", "panel", element("p", "question", title), ...children);
  made.setAttribute("role", "group");
  made.setAttribute("aria-label", title);
  return made;
}

const effects = lines => element("ul", "effects", ...lines.map(line => element("li", "", line)));

function confirm(text, id, cancel, press) {
  const sure = button(text, `${id}-sure`, press);
  sure.className = "";
  return element("div", "buttons", button("取消", `${id}-cancel`, cancel), sure);
}

// 下拉選單。choices 是 [值, 文字]。chosen 是 undefined 時，還沒選
function choice(text, key, choices, chosen, pick) {
  const select = element("select"), label = element("label", "", text);
  select.id = select.dataset.key = label.htmlFor = key;
  const none = element("option", "", "請選擇");
  none.disabled = true;
  select.append(none, ...choices.map(([, name]) => element("option", "", name)));
  select.selectedIndex = choices.findIndex(([value]) => value === chosen) + 1;
  select.addEventListener("change", () => pick(choices[select.selectedIndex - 1][0]));
  return element("div", "field", label, select);
}

function radios(text, key, choices, chosen, pick) {
  const made = element("fieldset", "choices", element("legend", "", text));
  choices.forEach(([value, name], index) => {
    const input = element("input");
    input.type = "radio";
    input.name = key;
    input.dataset.key = `${key}-${index}`;
    input.checked = value === chosen;
    input.addEventListener("change", () => pick(value));
    made.append(element("label", "check", input, element("span", "", name)));
  });
  return made;
}
