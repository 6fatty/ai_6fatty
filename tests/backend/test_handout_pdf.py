"""匯入 PDF 講義: the entries of shell/handout_pdf.py, from outside. The database is a temporary one with the real Migrations.

httpx is what TestClient uses. The real app answers, with the check which computer asks.
"""

import shutil

import pytest
from starlette.testclient import TestClient

from pdfs import pdf, with_password
from shell import server

UPLOAD = "/api/handouts/pdf"


@pytest.fixture
def stage(tmp_path, monkeypatch):
    shutil.copytree(server.STAGE / "db" / "migrations", tmp_path / "stage" / "db" / "migrations")
    monkeypatch.setattr(server, "STAGE", tmp_path / "stage")


@pytest.fixture
def here(stage):
    """The computer that runs VCStage."""
    return TestClient(server.app, base_url="http://127.0.0.1:8790", client=("127.0.0.1", 50000))


def upload(client, content: bytes, **more):
    return client.post(UPLOAD, content=content, headers={"Content-Type": "application/pdf"}, **more)


def test_the_text_of_each_page_comes_back(here):
    answer = upload(here, pdf("迴圈入門\nfor (int i = 0; i < 3; i++)", "第二頁"))
    assert answer.status_code == 200
    assert answer.json()["pages"] == ["迴圈入門\nfor (int i = 0; i < 3; i++)", "第二頁"]


def assert_refused(answer, status: int, code: str, says: str):
    assert answer.status_code == status
    assert answer.json()["code"] == code
    assert says in answer.json()["error"]


@pytest.mark.parametrize("content, status, code, says", [
    (pdf("", ""), 422, "no_text", "掃描"),
    (with_password(pdf("迴圈")), 422, "password", "有密碼"),
    (b"%PDF-1.7\nthe rest of this file is gone", 422, "broken", "打不開"),
    (b"PK\x03\x04 a Word file with the name of a PDF", 415, "not_pdf", "不是 PDF"),
    (b"", 415, "not_pdf", "不是 PDF"),
    (pdf("迴圈") + b"\0" * 5 * 1024 * 1024, 413, "too_large", "5 MB"),
], ids=["scan", "password", "broken", "not a PDF", "empty", "too large"])
def test_a_file_that_nobody_can_use_gives_the_reason(here, content, status, code, says):
    assert_refused(upload(here, content), status, code, says)


def keep(client, file_id: int, name: str = "迴圈.pdf") -> str:
    """What the page does after an upload: one row in handout_versions. The answer is the address of the original."""
    added = client.post("/api/db/sql", json={
        "sql": "INSERT INTO handout_versions (handout_id, source_kind, source, title, content, file_id)"
               " VALUES (1, 'pdf', ?, '迴圈', '迴圈', ?)", "params": [name, file_id]})
    assert added.status_code == 200, added.text
    return f"{UPLOAD}/{added.json()['lastId']}"


def test_the_original_opens_as_a_pdf_and_never_as_a_page(here):
    content = pdf("<script>alert(1)</script>")
    original = here.get(keep(here, upload(here, content).json()["fileId"]))
    assert original.status_code == 200
    assert original.content == content
    assert original.headers["content-type"] == "application/pdf"
    assert original.headers["x-content-type-options"] == "nosniff"
    assert original.headers["content-disposition"] == "inline; filename*=UTF-8''%E8%BF%B4%E5%9C%88.pdf"


def test_a_page_that_somebody_put_in_the_table_is_not_sent(here):
    """Other computers can write rows with /api/db/sql, but not upload."""
    added = here.post("/api/db/sql", json={
        "sql": "INSERT INTO handout_files (sha256, content) VALUES ('x', CAST('<script>alert(1)</script>' AS BLOB))"})
    assert_refused(here.get(keep(here, added.json()["lastId"])), 404, "no_original", "找不到")


def test_no_original(here):
    assert_refused(here.get(f"{UPLOAD}/99"), 404, "no_original", "找不到")


@pytest.mark.parametrize("host, client, headers", [
    ("http://192.168.1.5:8790", ("192.168.1.9", 50000), {}),
    ("http://127.0.0.1:8790", ("192.168.1.9", 50000), {}),   # a Host that is not true
    ("http://127.0.0.1:8790", ("127.0.0.1", 50000), {"Origin": "https://example.com"}),
], ids=["another computer", "another computer with this name", "another web site"])
def test_only_this_computer(here, host, client, headers):
    address = keep(here, upload(here, pdf("迴圈")).json()["fileId"])
    other = TestClient(server.app, base_url=host, client=client, headers=headers)
    for answer in (upload(other, pdf("別人的")), other.get(address)):
        assert answer.status_code == 403
        assert answer.json()["code"] == "not_this_computer"


def files(client) -> int:
    return client.post("/api/db/sql", json={"sql": "SELECT COUNT(*) AS n FROM handout_files"}).json()["rows"][0]["n"]


def test_a_refused_file_is_not_kept_and_the_same_file_is_kept_one_time(here):
    upload(here, pdf(""))
    assert files(here) == 0
    first, again = upload(here, pdf("迴圈")).json(), upload(here, pdf("迴圈")).json()
    assert first == again
    assert files(here) == 1


def test_a_file_that_no_handout_uses_goes_away_later(here):
    left, used = upload(here, pdf("甲")).json()["fileId"], upload(here, pdf("乙")).json()["fileId"]
    address = keep(here, used)
    here.post("/api/db/sql", json={"sql": "UPDATE handout_files SET added_at = '2026-01-01 00:00:00'"})
    upload(here, pdf("丙"))
    assert files(here) == 2
    assert here.get(address).status_code == 200


def test_app_db_does_not_grow_without_end(here):
    here.post("/api/db/sql", json={"sql": "INSERT INTO handout_files (sha256, content) VALUES ('x', zeroblob(52428800))"})
    assert_refused(upload(here, pdf("迴圈")), 507, "full", "50 MB")
