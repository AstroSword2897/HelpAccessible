-- Rollback for 048_play_comm.sql.
-- Drop order respects partner_response_events -> functional_support_events FK.

DROP TABLE IF EXISTS partner_response_events;
DROP TABLE IF EXISTS functional_support_events;
DROP TABLE IF EXISTS repair_events;
DROP TABLE IF EXISTS functional_support_plans;
DROP TABLE IF EXISTS communication_messages;

DELETE FROM data_retention_policies
WHERE domain IN (
  'communication_messages',
  'functional_support_plans',
  'functional_support_events',
  'partner_response_events',
  'repair_events'
);
