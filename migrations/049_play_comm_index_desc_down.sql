-- Rollback 049: restore ASC index shape matching pre-049 drizzle.

DROP INDEX CONCURRENTLY IF EXISTS idx_communication_messages_child_session;
CREATE INDEX CONCURRENTLY idx_communication_messages_child_session
  ON communication_messages (child_id, session_id, created_at);

DROP INDEX CONCURRENTLY IF EXISTS idx_functional_support_events_child_occurred;
CREATE INDEX CONCURRENTLY idx_functional_support_events_child_occurred
  ON functional_support_events (child_id, occurred_at);

DROP INDEX CONCURRENTLY IF EXISTS idx_partner_response_events_support_event;
CREATE INDEX CONCURRENTLY idx_partner_response_events_support_event
  ON partner_response_events (functional_support_event_id, occurred_at);

DROP INDEX CONCURRENTLY IF EXISTS idx_repair_events_child_occurred;
CREATE INDEX CONCURRENTLY idx_repair_events_child_occurred
  ON repair_events (child_id, occurred_at);
