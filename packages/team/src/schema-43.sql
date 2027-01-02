UPDATE preferences SET data = data || jsonb_build_object('own_issues', data->'new_issues') WHERE data ? 'new_issues';
UPDATE preferences SET data = data || jsonb_build_object('reactions', data->'comments') WHERE data ? 'comments';
ALTER TABLE mcp_log ADD COLUMN reason text;
