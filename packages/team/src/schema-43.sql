-- "Tasks created in your name" and reactions take keys of their own; who muted the old one stays muted.
UPDATE preferences SET data = data || jsonb_build_object('own_issues', data->'new_issues') WHERE data ? 'new_issues';
UPDATE preferences SET data = data || jsonb_build_object('reactions', data->'comments') WHERE data ? 'comments';
-- Why a connected program's call failed or was refused.
ALTER TABLE mcp_log ADD COLUMN reason text;
