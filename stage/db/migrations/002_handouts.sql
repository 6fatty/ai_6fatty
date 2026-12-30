-- Migration 002: the 講義. One row is one version of a 講義. Rows with the same handout_id are the same 講義.
-- Importing again adds a row, so the versions of before stay. A row is never changed.
-- There is one table, because db.sql runs one statement at a time: one INSERT cannot leave a 講義 without content.

CREATE TABLE handout_versions (
    id          INTEGER PRIMARY KEY,
    handout_id  INTEGER NOT NULL,
    source_kind TEXT    NOT NULL CHECK (source_kind IN ('hackmd', 'pdf')),
    source      TEXT    NOT NULL,                       -- hackmd: the link. pdf: the file name
    title       TEXT    NOT NULL,
    content     TEXT    NOT NULL CHECK (content <> ''), -- without the hidden comments: app.db is public
    imported_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX handout_versions_by_handout ON handout_versions (handout_id, id);
CREATE INDEX handout_versions_by_source  ON handout_versions (source_kind, source, id);
