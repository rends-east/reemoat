-- The wish a sign-in answers: finishing it lets that wish's agent use the account.
ALTER TABLE app_signins ADD COLUMN request_id text;
