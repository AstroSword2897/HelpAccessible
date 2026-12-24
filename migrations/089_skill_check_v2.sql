-- Skill check v2 (docs/assessment/SKILL_CHECK_V2.md): new item texts as version 2 of the same item codes,
-- v1 retired, and the child's age in months saved with each check.
-- v1 rows are retired, never edited or removed: rows referenced by assessment_responses must keep their text
-- (064 trigger trg_item_bank_protect), so a v1 answer always shows the question that was asked.

ALTER TABLE assessment.skill_assessments
  ADD COLUMN IF NOT EXISTS age_months SMALLINT
  CHECK (age_months IS NULL OR age_months BETWEEN 0 AND 300);
COMMENT ON COLUMN assessment.skill_assessments.age_months IS
  'Child age in whole months when saved, derived by the server from child_profiles.date_of_birth; NULL when unknown.';

INSERT INTO assessment.item_bank (
  item_key, item_text, domain, item_code, version, model, step_thresholds,
  discrimination_a, difficulty_b, guessing_c, status, calibration_ref, active_from, retired_at
) VALUES
  ('communication_01_v2', 'ask for something they want?', 'communication', 'communication.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_02_v2', 'respond when you call their name?', 'communication', 'communication.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_03_v2', 'follow a one-step direction?', 'communication', 'communication.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_04_v2', 'follow a two-step direction?', 'communication', 'communication.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_05_v2', 'let you know "no" or "stop"?', 'communication', 'communication.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_06_v2', 'put two words or symbols together?', 'communication', 'communication.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_07_v2', 'ask for help when they are stuck?', 'communication', 'communication.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_08_v2', 'tell you how they feel or that something hurts?', 'communication', 'communication.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_09_v2', 'comment on things without being asked?', 'communication', 'communication.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_10_v2', 'point to a picture you name in a book?', 'communication', 'communication.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_11_v2', 'ask who, what, where, or why questions?', 'communication', 'communication.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('communication_12_v2', 'tell you about something that happened during their day?', 'communication', 'communication.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_01_v2', 'show you something just to share it?', 'social', 'social.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_02_v2', 'take turns with you in a simple game?', 'social', 'social.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_03_v2', 'wave or say "bye" when someone leaves?', 'social', 'social.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_04_v2', 'notice when someone is hurt or upset?', 'social', 'social.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_05_v2', 'start playing or doing something with you?', 'social', 'social.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_06_v2', 'play near other children?', 'social', 'social.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_07_v2', 'copy what other people do?', 'social', 'social.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_08_v2', 'join other children who are playing?', 'social', 'social.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_09_v2', 'go back and forth with you in a conversation for at least two turns?', 'social', 'social.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_10_v2', 'comfort someone who is hurt or sad?', 'social', 'social.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_11_v2', 'let another child have a turn with a toy?', 'social', 'social.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('social_12_v2', 'show they know the difference between familiar people and new people?', 'social', 'social.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_01_v2', 'do a step of a daily routine they know?', 'adaptive', 'adaptive.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_02_v2', 'eat with a spoon?', 'adaptive', 'adaptive.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_03_v2', 'drink from a cup without a lid?', 'adaptive', 'adaptive.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_04_v2', 'take off some of their clothes?', 'adaptive', 'adaptive.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_05_v2', 'put on some of their clothes?', 'adaptive', 'adaptive.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_06_v2', 'use the toilet during the day?', 'adaptive', 'adaptive.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_07_v2', 'wash their hands?', 'adaptive', 'adaptive.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_08_v2', 'move to the next activity when it''s time?', 'adaptive', 'adaptive.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_09_v2', 'wait a short time for something they want?', 'adaptive', 'adaptive.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_10_v2', 'settle again after being told "not now"?', 'adaptive', 'adaptive.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_11_v2', 'use something that helps them calm down when upset?', 'adaptive', 'adaptive.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('adaptive_12_v2', 'stay away from something dangerous when you warn them?', 'adaptive', 'adaptive.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_01_v2', 'explore new toys or objects?', 'play', 'play.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_02_v2', 'use toys the way they work?', 'play', 'play.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_03_v2', 'use things to pretend?', 'play', 'play.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_04_v2', 'stay with one activity for a few minutes?', 'play', 'play.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_05_v2', 'copy a play action you show them?', 'play', 'play.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_06_v2', 'play with two toys together?', 'play', 'play.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_07_v2', 'try a new activity when you offer one?', 'play', 'play.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_08_v2', 'work switches, knobs, or buttons on toys to make something happen?', 'play', 'play.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_09_v2', 'stack or build things?', 'play', 'play.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_10_v2', 'pretend to be someone or something else?', 'play', 'play.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_11_v2', 'follow the rules or take turns in a game with other children?', 'play', 'play.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('play_12_v2', 'come up with their own play ideas?', 'play', 'play.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_01_v2', 'pick up small things between thumb and finger?', 'physical', 'physical.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_02_v2', 'scribble with a crayon?', 'physical', 'physical.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_03_v2', 'walk up a few stairs?', 'physical', 'physical.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_04_v2', 'run?', 'physical', 'physical.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_05_v2', 'kick a ball?', 'physical', 'physical.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_06_v2', 'jump with both feet off the ground?', 'physical', 'physical.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_07_v2', 'copy a movement you show them?', 'physical', 'physical.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_08_v2', 'twist things open?', 'physical', 'physical.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_09_v2', 'catch a large ball?', 'physical', 'physical.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_10_v2', 'hold a crayon between fingers and thumb?', 'physical', 'physical.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_11_v2', 'let you know when a sound is too loud for them?', 'physical', 'physical.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('physical_12_v2', 'use something that helps in loud or busy places?', 'physical', 'physical.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_01_v2', 'stay with something you do together for a few minutes?', 'advanced', 'advanced.01', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_02_v2', 'use a "first–then" or picture schedule?', 'advanced', 'advanced.02', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_03_v2', 'look for a toy they saw you hide?', 'advanced', 'advanced.03', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_04_v2', 'sort things by colour or shape?', 'advanced', 'advanced.04', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_05_v2', 'count out loud to 10?', 'advanced', 'advanced.05', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_06_v2', 'name some letters when you point to them?', 'advanced', 'advanced.06', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_07_v2', 'finish a short task from start to end?', 'advanced', 'advanced.07', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_08_v2', 'choose between two things you offer?', 'advanced', 'advanced.08', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_09_v2', 'try another way when something doesn''t work?', 'advanced', 'advanced.09', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_10_v2', 'cope with a small change to the plan?', 'advanced', 'advanced.10', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_11_v2', 'tell what comes next in a story they know well?', 'advanced', 'advanced.11', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL),
  ('advanced_12_v2', 'get the things they need for an activity?', 'advanced', 'advanced.12', 2, 'rasch_pcm', ARRAY[(-0.5000)::numeric, (0.5000)::numeric], 1.0000, 0.0000, 0.0000, 'provisional', 'uninformative-prior', NOW(), NULL)
ON CONFLICT (item_key) DO NOTHING;

-- Re-applying after a rollback: v2 rows kept by the down migration (they had answers) were retired; make them
-- current again so every item code has one active version. Status only; the text is never changed.
UPDATE assessment.item_bank
SET status = 'provisional', retired_at = NULL
WHERE version = 2 AND item_key ~ '_v2$' AND retired_at IS NOT NULL;

UPDATE assessment.item_bank
SET status = 'retired', retired_at = NOW()
WHERE version = 1
  AND model = 'rasch_pcm'
  AND item_code ~ '^(communication|social|adaptive|play|physical|advanced)\.[0-9]{2}$'
  AND retired_at IS NULL;
