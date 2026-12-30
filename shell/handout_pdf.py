"""匯入 PDF 講義: the backend part (ticket #12). stage/checker/pdf.mjs calls it.

POST /api/handouts/pdf              the body is the file. The answer is {"pages": the text of each page, "fileId"}
GET  /api/handouts/pdf/<version>    the original of this row of handout_versions

The upload keeps the file in handout_files, and then the page makes the 講義 with fileId. When it does not, a later upload
deletes the file. Both entries are only for this computer, because they are not on the open list of this_computer.py.

The 參考資料 already have a safe way to read a PDF: in another process, with limits (peas_docs_store.py). It is the same one here.
A file that nobody can use is {"error": the reason for the 講師, "code"}.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.requests import ClientDisconnect

from . import db, peas_docs, peas_docs_store
from .page_question import PageLeft

MOST_MB = 5            # of one file. Less than the 參考資料, because the file goes into app.db, and app.db is in git
MOST_MB_TOGETHER = 50  # of all files: GitHub warns about a file of 50 MB, and refuses one of 100 MB
CODES = {peas_docs.SCAN: "no_text", peas_docs.PASSWORD: "password"}   # the other reasons of peas_docs.py are "broken"


class Refused(Exception):
    """Nobody can use this file. The text is for the 講師."""

    def __init__(self, status: int, code: str, text: str):
        super().__init__(text)
        self.status, self.code = status, code

    def answer(self) -> JSONResponse:
        return JSONResponse({"error": str(self), "code": self.code}, status_code=self.status)


def router(stage: Callable[[], Path]) -> APIRouter:
    entries = APIRouter(prefix="/api/handouts/pdf")

    @entries.post("")
    async def upload(request: Request):
        try:
            content = await _received(request)
            return await run_in_threadpool(_import, stage(), content)
        except Refused as refused:
            return refused.answer()

    @entries.get("/{version}")
    def original(version: int):
        try:
            rows = _sql(stage(), "SELECT v.source, f.content FROM handout_versions v JOIN handout_files f ON f.id = v.file_id WHERE v.id = ?",
                        version)
        except Refused as refused:
            return refused.answer()
        if not rows or not _is_pdf(rows[0]["content"]):
            return Refused(404, "no_original", "找不到這份講義的原始 PDF。").answer()
        # Other computers can write rows (/api/db/sql). So it is always a PDF for the browser, and never a page of the stage
        return Response(rows[0]["content"], media_type="application/pdf", headers={
            "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(rows[0]['source'], safe='')}"})

    return entries


async def _received(request: Request) -> bytes:
    """It reads also the rest of a file that is too large, but does not keep it: a browser shows no answer before it sent all."""
    content, size = bytearray(), 0
    try:
        async for part in request.stream():
            size += len(part)
            if size <= MOST_MB * 1024 * 1024:
                content += part
    except ClientDisconnect:
        raise PageLeft from None
    if size > MOST_MB * 1024 * 1024:
        raise Refused(413, "too_large", f"這份 PDF 太大，一份最多 {MOST_MB} MB。請把圖片壓縮或分成幾份，再匯入一次。")
    return bytes(content)


def _import(stage: Path, content: bytes) -> dict:
    if not _is_pdf(content):
        raise Refused(415, "not_pdf", "這個檔案不是 PDF。請把講義存成 PDF，再匯入一次。")
    return {"pages": _pages(stage.parent, content), "fileId": _keep(stage, content)}


def _is_pdf(content) -> bool:
    return isinstance(content, bytes) and b"%PDF-" in content[:1024]   # some programs write a few bytes before it


def _pages(root: Path, content: bytes) -> list[str]:
    try:
        answer = peas_docs_store.Store(root, peas_docs.LASTING).read(".pdf", content)
    except peas_docs_store.NoAnswer as none:
        answer = {"reason": peas_docs.TOO_SLOW if none.slow else peas_docs.CANNOT_OPEN}
    if "reason" in answer:
        reason = answer["reason"]
        raise Refused(422, CODES.get(reason, "broken"), f"這份 PDF 不能匯入：{reason}。")
    return answer["pages"]


def _keep(stage: Path, content: bytes) -> int:
    """The id in handout_files. The same file is there one time."""
    _sql(stage, "DELETE FROM handout_files WHERE added_at < datetime('now', 'localtime', '-1 hour')"
                " AND id NOT IN (SELECT file_id FROM handout_versions WHERE file_id IS NOT NULL)")
    name = hashlib.sha256(content).hexdigest()
    rows = _sql(stage, """INSERT INTO handout_files (sha256, content) SELECT ?, ?
                          WHERE (SELECT COALESCE(SUM(length(content)), 0) FROM handout_files WHERE sha256 <> ?) + ? <= ?
                          ON CONFLICT (sha256) DO UPDATE SET added_at = excluded.added_at RETURNING id""",
                name, content, name, len(content), MOST_MB_TOGETHER * 1024 * 1024)
    if not rows:
        raise Refused(507, "full", f"原始的 PDF 加起來最多 {MOST_MB_TOGETHER} MB，已經放不下這一份。"
                                   "請你的 Agent 列出 handout_files 裡的檔案，刪掉不用的，再匯入一次。講義的文字會留著。")
    return rows[0]["id"]


def _sql(stage: Path, sql: str, *params) -> list[dict]:
    try:
        return db.run(sql, params, stage=stage).get("rows", [])
    except db.DbError as error:
        raise Refused(500, "database", str(error)) from None
