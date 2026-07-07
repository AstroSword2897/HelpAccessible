UPDATE tablet_events
SET payload = payload || '{"promptLevel":"full"}'::jsonb
WHERE event_type = 'communication_tap'
  AND NOT (payload ? 'promptLevel');
