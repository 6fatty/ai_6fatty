// Markdown 原文裡，新生看不到的部分和標題。畫面怎麼排在 stage/screens/markdown.mjs。

const FENCE = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)$/;   // 也包括清單和引用裡的

// 一行一行讀，記得現在是不是在程式碼區塊裡。呼叫 next(line)，回傳 true 表示這一行是程式碼（也包括 ``` 那兩行）。
export function codeBlocks() {
  let open = null;
  return line => {
    const [, marks, rest] = line.match(FENCE) || [];
    if (open) {
      if (marks && marks[0] === open[0] && marks.length >= open.length && !rest.trim()) open = null;
      return true;
    }
    if (!marks || marks[0] === "`" && rest.includes("`")) return false;   // ```這樣``` 是一行裡的程式碼
    open = marks;
    return true;
  };
}

// 拿掉新生看不到的部分：開頭的設定和隱藏的註解。留下空行，所以每一行的行號和原文一樣。
export function visibleText(markdown) {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const settings = settingsEnd(lines);
  const inCode = codeBlocks();
  let hidden = false;   // 在還沒結束的註解裡
  return lines.map((line, index) => {
    if (index < settings) return "";
    if (!hidden && inCode(line)) return line;
    if (!hidden && /^ {0,3}\[(\/\/|comment)\]:\s/i.test(line)) return "";   // [//]: # (註解)
    let shown = "", rest = line;
    while (rest) {
      if (hidden) {
        const end = rest.indexOf("-->");
        if (end < 0) break;
        rest = rest.slice(end + 3);
        hidden = false;
      }
      // 先遇到的是一行裡的程式碼，或註解的開頭
      const next = rest.match(/(`+)(?!`).*?(?<!`)\1(?!`)|<!--/);
      if (!next) { shown += rest; break; }
      const place = line.length - rest.length + next.index;
      const comment = next[0] === "<!--" && (!line.slice(0, place).trim() || closes(lines, index, place));
      shown += rest.slice(0, next.index) + (comment ? "" : next[0]);
      rest = rest.slice(next.index + next[0].length);
      hidden = comment;
    }
    return shown;
  }).join("\n");
}

// 註解在後面有沒有結束。HackMD 把句子中間沒有結束的 <!-- 當成文字，一行開頭的才會藏住後面全部。
function closes(lines, index, place) {
  return lines[index].includes("-->", place) || lines.slice(index + 1).some(line => line.includes("-->"));
}

export function titleOf(markdown) {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const setting = lines.slice(0, settingsEnd(lines)).map(line => line.match(/^title:\s*(.+)$/)).find(Boolean);
  if (setting) return setting[1].trim().replace(/^(["'])(.*)\1$/, "$2");
  const inCode = codeBlocks();
  const text = visibleText(markdown).split("\n").map(line => inCode(line) ? "" : line);
  for (const [index, line] of text.entries()) {
    const heading = line.match(/^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/);
    const title = plain(heading ? heading[1] : /^ {0,3}=+\s*$/.test(text[index + 1] ?? "") ? line : "");
    if (title) return title;
  }
  return "沒有標題的講義";
}

// 開頭的設定（--- 到 ---）有幾行。沒有設定時是 0。只有「名稱: 值」這種內容才算，不然是分隔線。
function settingsEnd(lines) {
  if (!/^---\s*$/.test(lines[0])) return 0;
  const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  return end > 1 && /^[\w-]+:(\s|$)/.test(lines[1]) ? end + 1 : 0;
}

function plain(text) {
  return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]*>/g, "").replace(/[*`~=]{1,3}|__/g, "").trim();
}
