-- Down for 094. Refuses while reminder records exist: dropping them would erase the record that a reminder was sent
-- (or failed), and the two-value check could not be restored with them present.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM crisis_alert_deliveries WHERE channel = 'email_reminder') THEN
    RAISE EXCEPTION USING
      MESSAGE = '094 down: crisis_alert_deliveries has email_reminder rows; nothing was changed',
      HINT = 'These record crisis reminder emails. Export them (SELECT * FROM crisis_alert_deliveries WHERE channel = ''email_reminder'') and decide with the safety owner before removing them.';
  END IF;
END
$$;

DROP INDEX IF EXISTS crisis_alert_deliveries_event_recipient_channel_uq;

ALTER TABLE crisis_alert_deliveries DROP CONSTRAINT IF EXISTS crisis_alert_deliveries_channel_check;
ALTER TABLE crisis_alert_deliveries
  ADD CONSTRAINT crisis_alert_deliveries_channel_check
  CHECK (channel IN ('in_app', 'email'));
