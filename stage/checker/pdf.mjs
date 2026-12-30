// 請後端讀 PDF 的文字。後端也會留下原始的檔案。後端的程式在 shell/handout_pdf.py。

import { CheckerError } from "./error.mjs";

const ENTRY = "/api/handouts/pdf";

export const originalPdf = versionId => `${ENTRY}/${versionId}`;

// 回傳 {pages, fileId}：每一頁的文字，和檔案在 handout_files 的編號。
export async function readPdf(file, fetch) {
  let answer;
  try {
    const response = await fetch(ENTRY, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file });
    answer = await response.json();
  } catch { /* VCStage 關了，或檔案在選好以後搬走了 */ }
  if (answer?.code === "not_this_computer") {   // 後端的訊息說的是聊天和設定
    throw new CheckerError(answer.code, `只有開這個專案的電腦可以上傳 PDF。如果這就是那台電腦，請改開 ${answer.url}。`);
  }
  if (answer?.error) throw new CheckerError(answer.code, answer.error);
  if (!Array.isArray(answer?.pages)) {
    throw new CheckerError("no_answer", "VCStage 沒有讀這份 PDF。請確認檔案還在，把 VCStage 重新啟動，再匯入一次。");
  }
  return answer;
}
