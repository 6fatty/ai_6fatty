// 從公開的 HackMD 筆記讀 Markdown 原文。

import { CheckerError } from "./error.mjs";

const LONGEST_WAIT = 20_000;   // 毫秒

// 筆記的連結。同一份筆記的不同寫法（?view、#標題、/edit）都變成同一個，這樣再匯入時才認得出來。
export function noteLink(text) {
  const typed = text.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  const parts = url ? url.pathname.split("/").filter(Boolean) : [];
  if (parts.length > 1 && ["edit", "download"].includes(parts.at(-1))) parts.pop();
  const onHackmd = url && ["http:", "https:"].includes(url.protocol) && ["hackmd.io", "www.hackmd.io"].includes(url.hostname);
  const aNote = parts.length > 1 || parts.length === 1 && !parts[0].startsWith("@");   // 只有 @名字 是個人頁
  if (!onHackmd || !aNote) {
    throw new CheckerError("not_hackmd", "這不是 HackMD 筆記的連結。請打開筆記，複製瀏覽器網址列的整個網址，"
      + "例如 https://hackmd.io/@名字/筆記，再貼一次。");
  }
  return `https://hackmd.io/${parts.join("/")}`;
}

// 筆記不存在或不公開時，HackMD 的回答不讓別的網站讀，所以瀏覽器只說讀不到，分不出是哪一種。訊息因此把原因都寫出來。
export async function readNote(link, fetch) {
  try {
    const response = await fetch(`${link}/download`, { cache: "no-store", signal: AbortSignal.timeout(LONGEST_WAIT) });
    const aPage = (response.headers.get("Content-Type") || "").includes("text/html");   // 登入頁或錯誤頁，不是原文
    if (response.ok && !aPage) return await response.text();
  } catch { /* 沒有網路、等太久，或 HackMD 不讓網頁讀 */ }
  throw new CheckerError("unreadable", "讀不到這份筆記。可能是筆記不公開、連結打錯，或現在沒有網路。"
    + "請在 HackMD 按「分享」，把閱讀權限改成「所有人」，確認連結打得開，再匯入一次。");
}
