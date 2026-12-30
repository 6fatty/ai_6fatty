// 可以預期的失敗。message 說原因和下一步，畫面直接顯示。

export class CheckerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CheckerError";
    this.code = code;
  }
}
