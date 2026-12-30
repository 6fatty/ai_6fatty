-- Migration 004: the original PDF files of the 講義. shell/handout_pdf.py writes and reads handout_files.
-- They have a table of their own, so that a look at handout_versions does not bring whole files.
-- To make room, delete a row of handout_files: the 講義 and its text stay, without the original.

CREATE TABLE handout_files (
    id       INTEGER PRIMARY KEY,
    sha256   TEXT NOT NULL UNIQUE,   -- of content, so the same file is here one time
    content  BLOB NOT NULL,
    added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- NULL: a 講義 from HackMD, or a PDF whose file was deleted
ALTER TABLE handout_versions ADD COLUMN file_id INTEGER REFERENCES handout_files (id) ON DELETE SET NULL;
