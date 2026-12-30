-- Migration 011: 建議 that a new 檢查 leaves out, because the 講師 ignored the same one before and its line did not change.
-- They are rows too, so the 講師 can see how many there are, and list one again. stage/checker/ignored.mjs compares them.

ALTER TABLE suggestions ADD COLUMN ignored_by  INTEGER REFERENCES suggestions (id) ON DELETE SET NULL;   -- the 建議 that the 講師 ignored
ALTER TABLE suggestions ADD COLUMN reopened_at TEXT;   -- when the 講師 listed it again
ALTER TABLE suggestions ADD COLUMN left_out    INTEGER GENERATED ALWAYS AS (ignored_by IS NOT NULL AND reopened_at IS NULL) VIRTUAL;

CREATE INDEX suggestions_by_ignored ON suggestions (ignored_by);

-- The same trigger as in Migration 006, and ignored_by
DROP TRIGGER finish_check;

CREATE TRIGGER finish_check AFTER UPDATE OF status ON check_steps
WHEN NEW.step = 'suggest' AND NEW.status = 'done' AND OLD.status <> 'done'
BEGIN
    INSERT INTO suggestions (check_id, kind, line, quote, concept, concept_id, explained_line, importance, ignored_by)
    SELECT NEW.check_id, json_extract(value, '$.kind'), json_extract(value, '$.line'), json_extract(value, '$.quote'),
           json_extract(value, '$.concept'), (SELECT id FROM concept_names WHERE id = json_extract(value, '$.concept_id')),
           json_extract(value, '$.explained_line'), json_extract(value, '$.importance'),
           (SELECT id FROM suggestions WHERE id = json_extract(value, '$.ignored_by'))
    FROM json_each(NEW.result, '$.suggestions') ORDER BY key;

    UPDATE checks SET finished_at = datetime('now', 'localtime') WHERE id = NEW.check_id;
END;
