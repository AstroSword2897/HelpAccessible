CREATE TABLE IF NOT EXISTS email_deliveries (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'mailgun',
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  failure_reason TEXT,
  accepted JSONB NOT NULL DEFAULT '[]'::jsonb,
  rejected JSONB NOT NULL DEFAULT '[]'::jsonb,
  detail TEXT,
  latest_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_deliveries_user_id
  ON email_deliveries(user_id);
CREATE INDEX IF NOT EXISTS idx_email_deliveries_provider_message_id
  ON email_deliveries(provider_message_id);
CREATE INDEX IF NOT EXISTS idx_email_deliveries_created_at
  ON email_deliveries(created_at);

CREATE TABLE IF NOT EXISTS email_delivery_events (
  id SERIAL PRIMARY KEY,
  delivery_id INTEGER REFERENCES email_deliveries(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'mailgun',
  provider_event_id TEXT NOT NULL,
  provider_message_id TEXT,
  event_type TEXT NOT NULL,
  recipient TEXT,
  severity TEXT,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_delivery_events_provider_event_unique
  ON email_delivery_events(provider_event_id);
CREATE INDEX IF NOT EXISTS idx_email_delivery_events_delivery_id
  ON email_delivery_events(delivery_id);
CREATE INDEX IF NOT EXISTS idx_email_delivery_events_provider_message_id
  ON email_delivery_events(provider_message_id);
CREATE INDEX IF NOT EXISTS idx_email_delivery_events_occurred_at
  ON email_delivery_events(occurred_at);

CREATE TABLE IF NOT EXISTS email_inbox_messages (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'mailgun',
  recipient TEXT NOT NULL,
  sender TEXT,
  from_header TEXT,
  subject TEXT,
  body_plain TEXT,
  body_html TEXT,
  stripped_text TEXT,
  provider_message_id TEXT,
  stored_event_id TEXT,
  message_url TEXT NOT NULL,
  headers JSONB,
  attachments JSONB,
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_inbox_messages_message_url_unique
  ON email_inbox_messages(message_url);
CREATE INDEX IF NOT EXISTS idx_email_inbox_messages_stored_event_id
  ON email_inbox_messages(stored_event_id);
CREATE INDEX IF NOT EXISTS idx_email_inbox_messages_recipient
  ON email_inbox_messages(recipient);
CREATE INDEX IF NOT EXISTS idx_email_inbox_messages_received_at
  ON email_inbox_messages(received_at);
