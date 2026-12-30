-- Migration 006: the 檢查 and their 建議.
-- db.sql runs one statement at a time, so the trigger finish_check does the end of a 檢查 in one statement.

-- One row is one 檢查 of one version of a 講義. finished_at NULL: not finished, so the 講師 can continue it.
CREATE TABLE checks (
    id          INTEGER PRIMARY KEY,
    version_id  INTEGER NOT NULL REFERENCES handout_versions (id) ON DELETE CASCADE,
    started_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    finished_at TEXT
);

CREATE INDEX checks_by_version ON checks (version_id, id);

-- One row is one step that began. The names and the order of the steps are in stage/checker/checks.mjs, so a new step needs no Migration.
-- status 'running' stays when the page closes: only the page that runs the step knows that it still runs.
CREATE TABLE check_steps (
    check_id   INTEGER NOT NULL REFERENCES checks (id) ON DELETE CASCADE,
    step       TEXT    NOT NULL,
    status     TEXT    NOT NULL,              -- running, done or failed
    attempt    INTEGER NOT NULL DEFAULT 1,    -- goes up each time the step begins again
    result     TEXT,                          -- JSON, when it is done
    error      TEXT,                          -- the text for the 講師, when it failed
    PRIMARY KEY (check_id, step)
);

-- One row is one 建議. A row is about one line of the version that the 檢查 belongs to.
CREATE TABLE suggestions (
    id             INTEGER PRIMARY KEY,
    check_id       INTEGER NOT NULL REFERENCES checks (id) ON DELETE CASCADE,
    kind           TEXT    NOT NULL,          -- untaught: 沒教過
    line           INTEGER NOT NULL,          -- from 1
    quote          TEXT,                      -- a part of that line. NULL: the whole line
    concept        TEXT,                      -- the name of the 概念 at the time of the 檢查
    concept_id     INTEGER REFERENCES concept_names (id) ON DELETE SET NULL,   -- NULL: not in the list of 概念
    explained_line INTEGER,                   -- where the 講義 explains it, too late. NULL: nowhere
    importance     TEXT    NOT NULL           -- main or side
);

CREATE INDEX suggestions_by_check ON suggestions (check_id, id);

-- The last step of a 檢查 is 'suggest'. Its result is {"suggestions": [...]}, with the names of the columns above.
CREATE TRIGGER finish_check AFTER UPDATE OF status ON check_steps
WHEN NEW.step = 'suggest' AND NEW.status = 'done' AND OLD.status <> 'done'
BEGIN
    INSERT INTO suggestions (check_id, kind, line, quote, concept, concept_id, explained_line, importance)
    SELECT NEW.check_id, json_extract(value, '$.kind'), json_extract(value, '$.line'), json_extract(value, '$.quote'),
           json_extract(value, '$.concept'), (SELECT id FROM concept_names WHERE id = json_extract(value, '$.concept_id')),
           json_extract(value, '$.explained_line'), json_extract(value, '$.importance')
    FROM json_each(NEW.result, '$.suggestions') ORDER BY key;

    UPDATE checks SET finished_at = datetime('now', 'localtime') WHERE id = NEW.check_id;
END;
