-- Caregiver "+15 more minutes" override. Previously a grant only raised the daily cap, so during
-- quiet time (outside the allowed window) the tablet stayed locked even after a verified grant.
-- override_until unlocks both lock reasons until the given instant. Additive + idempotent.
ALTER TABLE child_screen_time_usage ADD COLUMN IF NOT EXISTS override_until timestamptz;
