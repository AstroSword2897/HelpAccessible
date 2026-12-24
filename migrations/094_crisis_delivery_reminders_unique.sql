-- D-19 (docs/backlog/D19-crisis-delivery-remainder.md §3): reminders become delivery records, and each recipient has
-- at most one record per alert and channel.
--   * channel check widened to in_app | email | email_reminder (090 restores the two-value check first);
--   * unique index on (crisis_event_id, recipient_id, channel), which the repair pass and the first delivery rely on
--     so that only one caller creates a record and sends its email.
-- Additive and re-runnable. Never deletes data: if duplicates already exist it stops and says how to find them.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM crisis_alert_deliveries
    GROUP BY crisis_event_id, recipient_id, channel
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION USING
      MESSAGE = '094: crisis_alert_deliveries has duplicate (crisis_event_id, recipient_id, channel) rows; nothing was changed',
      HINT = 'Find them with: SELECT crisis_event_id, recipient_id, channel, COUNT(*) FROM crisis_alert_deliveries GROUP BY 1, 2, 3 HAVING COUNT(*) > 1; decide which row to keep, then re-run.';
  END IF;
  -- Some databases lost the original channel check (F-24); a value outside the three would make the new check fail
  -- after the old one was dropped. Stop first, with nothing changed.
  IF EXISTS (SELECT 1 FROM crisis_alert_deliveries WHERE channel NOT IN ('in_app', 'email', 'email_reminder')) THEN
    RAISE EXCEPTION USING
      MESSAGE = '094: crisis_alert_deliveries has rows with an unknown channel; nothing was changed',
      HINT = 'Find them with: SELECT id, channel FROM crisis_alert_deliveries WHERE channel NOT IN (''in_app'', ''email'', ''email_reminder'');';
  END IF;
END
$$;

ALTER TABLE crisis_alert_deliveries DROP CONSTRAINT IF EXISTS crisis_alert_deliveries_channel_check;
ALTER TABLE crisis_alert_deliveries
  ADD CONSTRAINT crisis_alert_deliveries_channel_check
  CHECK (channel IN ('in_app', 'email', 'email_reminder'));

CREATE UNIQUE INDEX IF NOT EXISTS crisis_alert_deliveries_event_recipient_channel_uq
  ON crisis_alert_deliveries (crisis_event_id, recipient_id, channel);
