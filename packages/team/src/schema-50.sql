ALTER TABLE chats ADD COLUMN opened_key text, ADD COLUMN opened_said text;
CREATE UNIQUE INDEX chats_opened ON chats (workspace_id, user_id, opened_key) WHERE opened_key IS NOT NULL;
