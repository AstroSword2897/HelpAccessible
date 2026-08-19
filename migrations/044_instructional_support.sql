-- Phase 2: per-child instructional support profile (not DSM/level).

ALTER TABLE child_profiles
  ADD COLUMN IF NOT EXISTS instructional_support JSONB NOT NULL DEFAULT '{
    "waitTimeMsBeforePrompt": 5000,
    "maxPromptsPerItem": 2,
    "promptModalities": ["visual", "text"],
    "workedExamplesAllowed": true,
    "promptFadeTarget": "independent",
    "promptsToAvoid": []
  }'::jsonb;
