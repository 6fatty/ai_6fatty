-- Migration 009: names that may be the same as a 概念, and what the 講師 answered.
-- Both tables point to the id of the 概念, so a 改名 changes nothing. After a 合併 the id is a 別名 row: read COALESCE(alias_of, id).
-- After a 細分 or 刪除 the row goes away, because the 概念 that it was about is gone.

-- One row is one question of one 檢查: is this name the same as that 概念? Rows stay after the answer.
-- A question is open while the name is not in concept_names, and different_concepts does not have the pair.
CREATE TABLE check_questions (
    check_id   INTEGER NOT NULL REFERENCES checks (id) ON DELETE CASCADE,
    name       TEXT    NOT NULL COLLATE NOCASE,
    concept_id INTEGER NOT NULL REFERENCES concept_names (id) ON DELETE CASCADE,
    PRIMARY KEY (check_id, name, concept_id)
);

CREATE INDEX check_questions_by_concept ON check_questions (concept_id);

-- One row is one answer "not the same". It is for all 講義. The answer "the same" is a 別名 in concept_names.
CREATE TABLE different_concepts (
    name        TEXT    NOT NULL COLLATE NOCASE,
    concept_id  INTEGER NOT NULL REFERENCES concept_names (id) ON DELETE CASCADE,
    answered_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (name, concept_id)
);

CREATE INDEX different_concepts_by_concept ON different_concepts (concept_id);
