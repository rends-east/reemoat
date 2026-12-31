ALTER TABLE workspaces ADD COLUMN child_done_instruction text NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN child_done boolean, ADD COLUMN child_done_instruction text NOT NULL DEFAULT '';
