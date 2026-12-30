-- Migration 005: 細分 in one statement. The view concept_splits holds no rows: an INSERT into it replaces a 概念 with new ones.
-- db.sql runs one statement at a time, and a statement with its trigger changes everything or nothing.
-- concept_id: the 概念 to replace. parts: a JSON array of {"name", "taught": true or false, "aliases": [the 別名 it gets]}.
-- last_id: the highest id in concept_names now. The new 概念 get the ids after it, in the order of parts, so no old id
-- gets a new meaning. A 別名 that moves keeps its row and its id. All the other names of the old 概念 go away.

CREATE VIEW concept_splits AS SELECT NULL AS concept_id, NULL AS parts, NULL AS last_id WHERE 0;

CREATE TRIGGER split_concept INSTEAD OF INSERT ON concept_splits
BEGIN
    -- First the 別名, so the DELETE does not take them along. SQLite checks the FOREIGN KEY when the whole statement ends.
    UPDATE concept_names
    SET alias_of = (SELECT NEW.last_id + 1 + part.key FROM json_each(NEW.parts) part, json_each(part.value, '$.aliases') alias
                    WHERE concept_names.name = alias.value)
    WHERE alias_of = NEW.concept_id
      AND name IN (SELECT alias.value FROM json_each(NEW.parts) part, json_each(part.value, '$.aliases') alias);

    DELETE FROM concept_names WHERE id = NEW.concept_id;

    INSERT INTO concept_names (id, name, taught_at)
    SELECT NEW.last_id + 1 + key, json_extract(value, '$.name'),
           CASE WHEN json_extract(value, '$.taught') THEN datetime('now', 'localtime') END
    FROM json_each(NEW.parts);
END;
