ALTER TABLE crisis_alert_deliveries
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE crisis_alert_deliveries
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;

ALTER TABLE crisis_alert_deliveries DROP CONSTRAINT IF EXISTS crisis_alert_deliveries_status_check;
ALTER TABLE crisis_alert_deliveries
  ADD CONSTRAINT crisis_alert_deliveries_status_check
  CHECK (status IN ('pending', 'delivered', 'failed', 'failed_permanent'));
