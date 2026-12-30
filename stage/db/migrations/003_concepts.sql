-- Migration 003: the 概念 and their 別名. One row is one name, so UNIQUE lets a name belong to only one 概念.
-- alias_of NULL: the main name of a 概念. The id of this row is the id of the 概念, and it stays when the name changes.
-- alias_of set: a 別名 of that 概念. It goes away together with the 概念.
-- There is one table, because db.sql runs one statement at a time: one UPDATE can turn a 概念 and its 別名 into 別名 of another.

CREATE TABLE concept_names (
    id        INTEGER PRIMARY KEY,
    name      TEXT    NOT NULL COLLATE NOCASE UNIQUE CHECK (name <> '' AND name = trim(name)),
    alias_of  INTEGER,
    taught_at TEXT,   -- when the 講師 confirmed it as 已教概念. NULL: not taught yet. Only on a main name

    -- These two only let the FOREIGN KEY say: alias_of is a main name, never a 別名. SQLite checks it when a statement ends.
    is_alias  INTEGER NOT NULL GENERATED ALWAYS AS (alias_of IS NOT NULL) STORED,
    of_main   INTEGER NOT NULL GENERATED ALWAYS AS (0) STORED,

    UNIQUE (id, is_alias),
    FOREIGN KEY (alias_of, of_main) REFERENCES concept_names (id, is_alias) ON DELETE CASCADE,
    CHECK (alias_of IS NULL OR taught_at IS NULL)
);

CREATE INDEX concept_names_by_concept ON concept_names (alias_of);
