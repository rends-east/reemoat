-- An inbox notice of somebody linked to a WeCom bot lines up to be told there; who may see it is judged when it is sent.
CREATE FUNCTION queue_bot_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO bot_outbox (bot_id, conversation, thread, what, body, state, at)
    SELECT b.id, l.address, '', 'notice', NEW.ord::text, 'queued', NEW.at
    FROM bot_links l JOIN bots b ON b.id = l.bot_id
    WHERE l.user_id = NEW.user_id AND b.workspace_id = NEW.workspace_id AND b.kind = 'wecom' AND b.status = 'active'
    ORDER BY (NEW.actor_type = 'agent' AND b.agent_id = NEW.actor_id) DESC, l.at DESC, l.id LIMIT 1;
  RETURN NULL;
END $$;

-- A snooze that ends is not told again.
CREATE TRIGGER notices_to_bots AFTER INSERT ON notices FOR EACH ROW WHEN (NEW.kind <> 'snoozed') EXECUTE FUNCTION queue_bot_notice();
