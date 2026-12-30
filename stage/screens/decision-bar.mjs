// 講義上方的第二列：上一條、下一條、還有幾條沒決定，和修改清單的連結。檢查完成而且有建議時才顯示。

import { button, element } from "./elements.mjs";

// go(建議的編號) 展開那一條，把游標移過去。
export function decisionBar(handoutId, go) {
  let suggestions = [], current = null;   // current：現在在哪一條。還沒開始時是 null

  const previous = button("上一條", "previous", () => move(-1)), onward = button("下一條", "next", () => move(1));
  const where = element("span", "where"), changes = element("a", "", "修改清單");
  where.setAttribute("role", "status");
  changes.href = `#/handout/${handoutId}/changes`;
  const bar = element("nav", "decide", previous, onward, where, changes);
  bar.setAttribute("aria-label", "建議");
  bar.hidden = true;

  // 還沒開始時，「下一條」從第一條沒決定的開始，因為前面的可能上次就決定了
  function move(by) {
    const at = suggestions.findIndex(one => one.suggestionId === current);
    const begin = Math.max(0, suggestions.findIndex(one => !one.decision));
    to(at < 0 ? begin : at + by);
  }

  // 走到最後一條以後回到第一條，兩個方向都一樣
  function to(index) {
    const one = suggestions.at(index % suggestions.length);
    current = one.suggestionId;
    draw();
    go(current);
  }

  function draw() {
    const at = suggestions.findIndex(one => one.suggestionId === current), left = suggestions.filter(one => !one.decision).length;
    const accepted = suggestions.filter(one => one.decision?.choice === "accepted").length;
    const place = at < 0 ? `共 ${suggestions.length} 條` : `第 ${at + 1} 條，共 ${suggestions.length} 條`;
    const text = `${place}，${left ? `還有 ${left} 條沒處理` : "都處理好了"}`;
    if (where.textContent !== text) where.textContent = text;
    changes.textContent = `修改清單（${accepted}）`;
    bar.hidden = !suggestions.length;
  }

  return {
    element: bar,
    // 從某一條到它的下一條
    after(suggestionId) {
      current = suggestionId;
      move(1);
    },
    // check 是 getCheck 的結果
    show(check) {
      suggestions = check?.suggestions ?? [];
      draw();
    },
  };
}
