// 把講義的 Markdown 排成網頁的元件。講義是別人寫的文字，所以：
// - 只用 createElement 和 textContent，不用 innerHTML。講義裡的 HTML 和程式只會變成字，不會執行。
// - 連結只接受 http 和 https。圖片不載入，只放連結。
// 每一行原文都在一個有 data-line（行號，從 1 開始）的元件裡，用 lineElement 找得到。

export function renderHandout(lines) {
  const article = element("article", "handout");
  article.append(...blocks(lines.map((text, index) => ({ text, line: index + 1 }))));
  return article;
}

// 從 PDF 讀出來的文字。它不是 Markdown，所以 # 和 * 這類記號照原文顯示。
export function renderText(lines) {
  const article = element("article", "handout plain");
  for (const [index, text] of lines.entries()) {
    const line = element("span", "line", text || "\n");
    line.dataset.line = index + 1;
    article.append(line);
  }
  return article;
}

// 顯示某一行原文的元件。空行和 ``` 這類沒有顯示的行是 null。
export const lineElement = (article, line) => article.querySelector(`[data-line="${line}"]`);

function element(tag, className = "", ...children) {
  const made = document.createElement(tag);
  if (className) made.className = className;
  made.append(...children);
  return made;
}

function lineOf(tag, row, text = row.text, className = "") {
  const made = element(tag, className, ...inline(text));
  made.dataset.line = row.line;
  return made;
}

// ---- 區塊：一次拿一組連在一起的行。清單和引用拿掉前面的記號以後，裡面再排一次。

const FENCE = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+|$)/;
const BOX = /^ {0,3}(:{3,})\s*(\w+)\s*(.*)$/;
const MATH = /^\s*\$\$/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const blank = row => !row.text.trim();
const tableAt = (rows, at) => rows[at].text.includes("|") && rows[at + 1]?.text.includes("|") && TABLE_LINE.test(rows[at + 1].text);
const startsBlock = (rows, at) => [FENCE, HEADING, RULE, QUOTE, ITEM, BOX, MATH].some(kind => kind.test(rows[at].text)) || tableAt(rows, at);

function blocks(rows) {
  const made = [];
  let at = 0;
  // 從 at 開始，拿到 stop(row, 位置) 是 true 為止
  const take = stop => {
    const from = at;
    while (at < rows.length && !stop(rows[at], at)) at++;
    return rows.slice(from, at);
  };
  while (at < rows.length) {
    const row = rows[at], text = row.text;
    let found;
    if (blank(row) || /^\s*\[TOC\]\s*$/i.test(text)) at++;
    else if (found = text.match(FENCE)) {
      at++;
      const end = new RegExp(`^\\s*${found[1][0]}{${found[1].length},}\\s*$`);
      made.push(code(take(next => end.test(next.text)), found[2], text.match(/^\s*/)[0].length));
      at++;
    } else if (MATH.test(text)) {
      const oneLine = /\$\$.*\$\$\s*$/.test(text);
      const first = at++;
      if (!oneLine) { take(next => next.text.includes("$$")); at++; }
      made.push(code(rows.slice(first, at), "", 0, "math"));
    } else if (found = text.match(HEADING)) {
      made.push(lineOf(`h${found[1].length}`, row, found[2]));
      at++;
    } else if (RULE.test(text)) {
      made.push(element("hr"));
      at++;
    } else if (QUOTE.test(text)) {
      const inside = take((next, i) => blank(next) || !QUOTE.test(next.text) && startsBlock(rows, i));
      made.push(element("blockquote", "", ...blocks(inside.map(next => ({ ...next, text: next.text.replace(QUOTE, "") })))));
    } else if (found = text.match(BOX)) {
      at++;
      made.push(box(row, found, take));
      at++;
    } else if (tableAt(rows, at)) {
      made.push(table(take(next => blank(next) || !next.text.includes("|"))));
    } else if (ITEM.test(text)) {
      made.push(list(rows, at, end => { at = end; }));
    } else {
      const first = at++;
      take((next, i) => blank(next) || UNDERLINE.test(next.text) || startsBlock(rows, i));
      const paragraph = rows.slice(first, at);
      const underline = rows[at]?.text.match(UNDERLINE);
      if (underline) at++;
      made.push(element(underline ? (underline[1] === "=" ? "h1" : "h2") : "p", "", ...paragraph.map(next => lineOf("span", next, next.text.trim(), "line"))));
    }
  }
  return made;
}

const UNDERLINE = /^ {0,3}([=-])\1+\s*$/;   // 下面一行是 === 或 --- 的標題

function code(rows, language, indent, className = "code") {
  const inside = element("code", "", ...rows.map(row => {
    const line = element("span", "line", row.text.replace(new RegExp(`^\\s{0,${indent}}`), "") || "\n");
    line.dataset.line = row.line;
    return line;
  }));
  const pre = element("pre", className, inside);
  pre.tabIndex = 0;   // 太寬時，用鍵盤也能左右捲
  const name = language.match(/^[\w+#-]+/);   // HackMD 的 cpp=1 只留下 cpp
  if (name) pre.dataset.language = name[0];
  return pre;
}

// HackMD 的 :::info 和 :::spoiler
function box(row, [, marks, kind, title], take) {
  const same = `^ {0,3}:{${marks.length}}\\s*`;
  let depth = 1;
  const inside = take(next => {
    if (new RegExp(same + "$").test(next.text)) depth--;
    else if (new RegExp(same + "\\w").test(next.text)) depth++;
    return depth === 0;
  });
  const known = ["info", "success", "warning", "danger"].includes(kind) ? ` ${kind}` : "";
  return element("section", "box" + known, ...(title ? [lineOf("p", row, title, "box-title")] : []), ...blocks(inside));
}

function table(rows) {
  const cells = text => text.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll("\\|", "|"));
  const line = (row, tag) => {
    const tr = element("tr", "", ...cells(row.text).map(cell => element(tag, "", ...inline(cell))));
    tr.dataset.line = row.line;
    return tr;
  };
  const [head, , ...body] = rows;
  const scroll = element("div", "table", element("table", "",
    element("thead", "", line(head, "th")), element("tbody", "", ...body.map(row => line(row, "td")))));
  scroll.tabIndex = 0;
  return scroll;
}

// 從 rows[at] 開始的一個清單。比第一項的記號縮得更多的行，都是那一項裡面的內容。
function list(rows, at, done) {
  const ordered = text => /\d/.test(text.match(ITEM)[2]);
  const first = rows[at].text, base = first.match(ITEM)[1].length;
  const made = element(ordered(first) ? "ol" : "ul");
  if (ordered(first)) made.start = parseInt(first.match(ITEM)[2], 10);
  while (at < rows.length) {
    const mark = rows[at].text.match(ITEM);
    if (!mark || mark[1].length > base + 1 || ordered(rows[at].text) !== ordered(first) || RULE.test(rows[at].text)) break;
    const width = mark[0].length, inside = [{ ...rows[at], text: rows[at].text.slice(width) }];
    let fence = inside[0].text.match(FENCE)?.[1] ?? null;
    for (at++; at < rows.length; at++) {
      const text = rows[at].text, indent = text.match(/^\s*/)[0].length;
      const marks = text.match(FENCE);
      if (!fence) {
        const next = blank(rows[at]) ? rows.slice(at).find(row => !blank(row)) : rows[at];
        const deeper = next && next.text.match(/^\s*/)[0].length > base + (ITEM.test(next.text) ? 1 : 0);
        const goesOn = !blank(rows[at]) && !blank(rows[at - 1]) && !startsBlock(rows, at);   // 同一段換行，沒有縮排
        if (!deeper && !goesOn) break;
      }
      if (marks && !fence) fence = marks[1];
      else if (marks && marks[1][0] === fence[0] && marks[1].length >= fence.length && !marks[2].trim()) fence = null;
      inside.push({ ...rows[at], text: text.slice(Math.min(indent, width)) });
    }
    const task = inside[0].text.match(/^\[([ xX])\]\s+/);
    if (task) inside[0].text = (task[1] === " " ? "☐ " : "☑ ") + inside[0].text.slice(task[0].length);
    made.append(element("li", task ? "task" : "", ...blocks(inside)));
    while (at < rows.length && blank(rows[at]) && rows.slice(at).find(row => !blank(row))?.text.match(ITEM)) at++;
  }
  done(at);
  return made;
}

// ---- 一行裡的樣子。最早出現的先處理，裡面再處理一次。

const TAGS = "a|abbr|b|big|br|center|del|details|div|em|font|h[1-6]|hr|i|img|ins|kbd|li|mark|ol|p|s|small|span|strong|sub|summary|sup|u|ul";
const INLINE = [
  [/\\([!-/:-@[-`{-~])/, found => [found[1]]],
  [/(`+)(?!`)(.*?)(?<!`)\1(?!`)/, found => [element("code", "", found[2].replace(/^ (.*\S.*) $/, "$1"))]],
  [/\$(?!\s)([^$]+?)(?<!\s)\$(?!\d)/, found => [element("span", "math", found[1])]],
  [/!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?[^)]*\)/, found => [link(found[2], [`圖片：${found[1] || "打開來看"}`])]],
  [/\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?([^\s)>]*)>?[^)]*\)/, found => [link(found[2], inline(found[1]))]],
  [/<?(https?:\/\/[^\s<>"'，。、；：！？（）「」]+[^\s<>"'，。、；：！？（）「」.,;:!?)\]*_~])>?/, found => [link(found[1], [found[1]])]],
  [/\*\*(?!\s)(.+?)(?<!\s)\*\*/, found => [element("strong", "", ...inline(found[1]))]],
  [/(?<!\w)__(?!\s)(.+?)(?<!\s)__(?!\w)/, found => [element("strong", "", ...inline(found[1]))]],
  [/~~(.+?)~~/, found => [element("del", "", ...inline(found[1]))]],
  [/==(?![\s=])(.+?)(?<![\s=])==/, found => [element("mark", "", ...inline(found[1]))]],
  [/\*(?![\s*])([^*]+?)(?<!\s)\*/, found => [element("em", "", ...inline(found[1]))]],
  [/(?<!\w)_(?![\s_])([^_]+?)(?<!\s)_(?!\w)/, found => [element("em", "", ...inline(found[1]))]],
  [/<img\s[^<>]*?src\s*=\s*["']?([^\s"'<>]+)[^<>]*>/i, found => [link(found[1], ["圖片：打開來看"])]],
  // 只用來排版的 HTML 不顯示。其他的 <…> 是內容，例如 vector<int>，照原文顯示
  [new RegExp(`</?(?:${TAGS})(?:\\s[^<>]*)?/?>`, "i"), found => /^<br/i.test(found[0]) ? [element("br")] : []],
];

function inline(text) {
  const made = [];
  while (text) {
    let first = null, make = null;
    for (const [pattern, maker] of INLINE) {
      const found = text.match(pattern);
      if (found && (!first || found.index < first.index)) [first, make] = [found, maker];
    }
    if (!first) break;
    if (first.index) made.push(text.slice(0, first.index));
    made.push(...make(first));
    text = text.slice(first.index + first[0].length);
  }
  if (text) made.push(text);
  return made;
}

// 只有 http 和 https 的網址變成連結，其他的只留下文字
function link(address, children) {
  if (!/^https?:\/\//i.test(address)) return element("span", "", ...children);
  const made = element("a", "", ...children);
  made.href = address;
  made.target = "_blank";
  made.rel = "noopener noreferrer";
  return made;
}
