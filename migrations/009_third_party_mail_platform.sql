CREATE TABLE IF NOT EXISTS mail_provider_connections (
  id serial PRIMARY KEY,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'mailgun',
  display_name text NOT NULL,
  external_id text,
  mailbox_address text,
  inbound_webhook_path text,
  status text NOT NULL DEFAULT 'active',
  visibility_scope text NOT NULL DEFAULT 'global',
  config jsonb,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_provider_connections_provider_mailbox_unique
  ON mail_provider_connections(provider, mailbox_address);
CREATE INDEX IF NOT EXISTS idx_mail_provider_connections_user_id
  ON mail_provider_connections(user_id);
CREATE INDEX IF NOT EXISTS idx_mail_provider_connections_status
  ON mail_provider_connections(status);

CREATE TABLE IF NOT EXISTS mailboxes (
  id serial PRIMARY KEY,
  connection_id integer NOT NULL REFERENCES mail_provider_connections(id) ON DELETE CASCADE,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'test_inbox',
  provider_mailbox_id text,
  address text NOT NULL,
  display_name text,
  visibility_scope text NOT NULL DEFAULT 'global',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mailboxes_connection_address_unique
  ON mailboxes(connection_id, address);
CREATE INDEX IF NOT EXISTS idx_mailboxes_user_id
  ON mailboxes(user_id);
CREATE INDEX IF NOT EXISTS idx_mailboxes_role
  ON mailboxes(role);

CREATE TABLE IF NOT EXISTS mail_sync_cursors (
  id serial PRIMARY KEY,
  connection_id integer NOT NULL REFERENCES mail_provider_connections(id) ON DELETE CASCADE,
  mailbox_id integer REFERENCES mailboxes(id) ON DELETE CASCADE,
  cursor_type text NOT NULL,
  cursor_value text,
  sync_status text NOT NULL DEFAULT 'idle',
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_sync_cursors_connection_type_unique
  ON mail_sync_cursors(connection_id, cursor_type);
CREATE INDEX IF NOT EXISTS idx_mail_sync_cursors_mailbox_id
  ON mail_sync_cursors(mailbox_id);

CREATE TABLE IF NOT EXISTS mail_messages (
  id serial PRIMARY KEY,
  connection_id integer NOT NULL REFERENCES mail_provider_connections(id) ON DELETE CASCADE,
  mailbox_id integer NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'mailgun',
  direction text NOT NULL DEFAULT 'inbound',
  provider_event_id text,
  provider_message_id text,
  source_message_url text,
  subject text,
  sender text,
  from_header text,
  recipient text NOT NULL,
  headers jsonb,
  body_plain text,
  body_html text,
  stripped_text text,
  raw_blob_key text,
  normalized_blob_key text,
  metadata jsonb,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_messages_provider_event_unique
  ON mail_messages(provider_event_id);
CREATE UNIQUE INDEX IF NOT EXISTS mail_messages_source_url_unique
  ON mail_messages(source_message_url);
CREATE INDEX IF NOT EXISTS idx_mail_messages_mailbox_id
  ON mail_messages(mailbox_id);
CREATE INDEX IF NOT EXISTS idx_mail_messages_provider_message_id
  ON mail_messages(provider_message_id);
CREATE INDEX IF NOT EXISTS idx_mail_messages_received_at
  ON mail_messages(received_at);

CREATE TABLE IF NOT EXISTS mail_attachments (
  id serial PRIMARY KEY,
  message_id integer NOT NULL REFERENCES mail_messages(id) ON DELETE CASCADE,
  file_name text,
  content_type text,
  size_bytes integer,
  content_id text,
  blob_key text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mail_attachments_message_id
  ON mail_attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_mail_attachments_content_id
  ON mail_attachments(content_id);
