-- Migration 007: the decisions of the 講師 about the 建議.
-- One row is the decision about one 建議. No row: not decided yet.
-- A decision belongs to a 建議 of one 檢查, so a new 檢查 never changes the decisions of before.
-- What a later 檢查 has to compare is reached from here: suggestions has the kind, the 概念 and the line,
-- and checks → handout_versions has the 講義 and the text of that line, which never changes.

CREATE TABLE decisions (
    suggestion_id INTEGER PRIMARY KEY REFERENCES suggestions (id) ON DELETE CASCADE,
    choice        TEXT NOT NULL CHECK (choice IN ('accepted', 'ignored')),
    text          TEXT CHECK (text IS NULL OR choice = 'accepted'),    -- the words of the 講師 (修改後接受). NULL: accepted as it is
    reason        TEXT CHECK (reason IS NULL OR choice = 'ignored'),   -- why it is ignored. NULL: not given
    decided_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
