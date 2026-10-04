-- Assessment psychometrics Phase 1: versioned item bank, responses, shadow_scores.
-- Invariant B: assessment_responses has NO child-identifying columns.
-- ADR 010.

DO $$
BEGIN
  IF to_regclass('public.skill_assessments') IS NOT NULL
     OR to_regclass('public.skill_targets') IS NOT NULL
     OR to_regclass('public.skill_session_logs') IS NOT NULL THEN
    RAISE EXCEPTION '064 preflight: assessment tables still in public; apply 060 first';
  END IF;
END
$$;

ALTER TABLE assessment.item_bank
  ADD COLUMN IF NOT EXISTS item_code TEXT,
  ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS subdomain TEXT,
  ADD COLUMN IF NOT EXISTS content_version TEXT,
  ADD COLUMN IF NOT EXISTS model TEXT NOT NULL DEFAULT 'rasch_pcm',
  ADD COLUMN IF NOT EXISTS step_thresholds NUMERIC(6,4)[],
  ADD COLUMN IF NOT EXISTS active_from TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS retired_at TIMESTAMPTZ;

-- Existing 3PL seeds: keep model=3pl so Rasch CHECK does not rewrite a/c.
UPDATE assessment.item_bank
SET item_code = COALESCE(item_code, item_key),
    model = '3pl'
WHERE item_key IN ('comm_request_help_v1', 'social_joint_attention_v1');

-- Drop old status check and recreate with provisional.
ALTER TABLE assessment.item_bank DROP CONSTRAINT IF EXISTS item_bank_status_check;
ALTER TABLE assessment.item_bank
  ADD CONSTRAINT item_bank_status_check
  CHECK (status IN ('draft', 'calibrated', 'retired', 'provisional'));

ALTER TABLE assessment.item_bank DROP CONSTRAINT IF EXISTS item_bank_rasch_pcm_params_check;
ALTER TABLE assessment.item_bank
  ADD CONSTRAINT item_bank_rasch_pcm_params_check
  CHECK (model <> 'rasch_pcm' OR (discrimination_a = 1 AND guessing_c = 0));

CREATE UNIQUE INDEX IF NOT EXISTS uq_item_bank_code_version
  ON assessment.item_bank (item_code, version);

-- Invariant B: no child_id / PII — only skill_assessment_id + item refs + response.
CREATE TABLE IF NOT EXISTS assessment.assessment_responses (
  id SERIAL PRIMARY KEY,
  skill_assessment_id INTEGER NOT NULL
    REFERENCES assessment.skill_assessments(id) ON DELETE CASCADE,
  item_bank_id INTEGER NOT NULL
    REFERENCES assessment.item_bank(id) ON DELETE RESTRICT,
  item_code TEXT NOT NULL,
  item_version INT NOT NULL,
  response SMALLINT NOT NULL CHECK (response BETWEEN 1 AND 3),
  responded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (skill_assessment_id, item_bank_id)
);
COMMENT ON TABLE assessment.assessment_responses IS
  'Invariant B: no child-identifying columns; item_code + response only (plus bank FKs).';

CREATE INDEX IF NOT EXISTS idx_assessment_responses_sa
  ON assessment.assessment_responses(skill_assessment_id);

-- Shadow table — never serialized on skill-assessment HTTP routes (Invariant A).
CREATE TABLE IF NOT EXISTS assessment.shadow_scores (
  id SERIAL PRIMARY KEY,
  skill_assessment_id INTEGER NOT NULL
    REFERENCES assessment.skill_assessments(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  estimator_version TEXT NOT NULL,
  cutpoint_version TEXT NOT NULL,
  theta DOUBLE PRECISION,
  standard_error DOUBLE PRECISION,
  items_used INT NOT NULL DEFAULT 0,
  provisional_items_used INT NOT NULL DEFAULT 0,
  estimator_status TEXT NOT NULL,
  shadow_support_level INT,
  deterministic_support_level INT,
  deterministic_recomputed_support_level INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE assessment.shadow_scores IS
  'Invariant A: never returned on skill-assessment GET/POST; operator/parity only.';

CREATE INDEX IF NOT EXISTS idx_shadow_scores_sa
  ON assessment.shadow_scores(skill_assessment_id);

CREATE OR REPLACE FUNCTION assessment.item_bank_protect_fn()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM assessment.assessment_responses r WHERE r.item_bank_id = OLD.id) THEN
      RAISE EXCEPTION 'cannot delete item_bank id=% referenced by assessment_responses', OLD.id;
    END IF;
    RETURN OLD;
  END IF;

  IF EXISTS (SELECT 1 FROM assessment.assessment_responses r WHERE r.item_bank_id = NEW.id) THEN
    IF NEW.item_text IS DISTINCT FROM OLD.item_text
       OR NEW.difficulty_b IS DISTINCT FROM OLD.difficulty_b
       OR NEW.step_thresholds IS DISTINCT FROM OLD.step_thresholds
       OR NEW.discrimination_a IS DISTINCT FROM OLD.discrimination_a
       OR NEW.guessing_c IS DISTINCT FROM OLD.guessing_c
       OR NEW.item_code IS DISTINCT FROM OLD.item_code
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'cannot mutate item_bank id=% while referenced by assessment_responses; create a new version', NEW.id;
    END IF;
  END IF;

  IF OLD.status = 'calibrated' AND (
       NEW.difficulty_b IS DISTINCT FROM OLD.difficulty_b
       OR NEW.step_thresholds IS DISTINCT FROM OLD.step_thresholds
     ) THEN
    RAISE EXCEPTION 'calibrated item_bank id=% params immutable; create a new version', NEW.id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_item_bank_protect ON assessment.item_bank;
CREATE TRIGGER trg_item_bank_protect
  BEFORE UPDATE OR DELETE ON assessment.item_bank
  FOR EACH ROW EXECUTE FUNCTION assessment.item_bank_protect_fn();

INSERT INTO assessment.item_bank (
  item_key, item_text, domain, item_code, version, model, step_thresholds,
  discrimination_a, difficulty_b, guessing_c, status, calibration_ref, active_from, retired_at
) VALUES
  (
    'communication_01_v1',
    'Initiates requests for preferred items or activities (e.g., points, reaches, uses a word or device)?',
    'communication',
    'communication.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_02_v1',
    'Responds consistently when name is called (e.g., looks, orients, or vocalizes)?',
    'communication',
    'communication.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_03_v1',
    'Follows simple one-step directions (e.g., ''Come here'', ''Give me the cup'')?',
    'communication',
    'communication.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_04_v1',
    'Follows two-step or multi-step directions when given in order?',
    'communication',
    'communication.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_05_v1',
    'Uses single words, signs, or pictures to communicate wants and needs?',
    'communication',
    'communication.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_06_v1',
    'Uses two-word combinations or short phrases (e.g., ''more juice'', ''want toy'')?',
    'communication',
    'communication.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_07_v1',
    'Asks questions to get information (e.g., ''What''s that?'', ''Where going?'')?',
    'communication',
    'communication.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_08_v1',
    'Uses or understands nonverbal communication (e.g., pointing, nodding, shaking head)?',
    'communication',
    'communication.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_09_v1',
    'Expresses emotions or discomfort using words, sounds, or gestures?',
    'communication',
    'communication.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_10_v1',
    'Requests help when stuck or when something is wrong?',
    'communication',
    'communication.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_11_v1',
    'Makes comments or shares information without being prompted (e.g., ''Big truck'', ''Hot'')?',
    'communication',
    'communication.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'communication_12_v1',
    'Understands simple questions (e.g., ''Where is…?'', ''What do you want?'') and responds appropriately?',
    'communication',
    'communication.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_01_v1',
    'Shows joint attention (e.g., looks at what you point to, or shows you something)?',
    'social',
    'social.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_02_v1',
    'Makes or maintains eye contact during interactions when comfortable?',
    'social',
    'social.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_03_v1',
    'Takes turns in simple games, conversations, or back-and-forth exchanges?',
    'social',
    'social.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_04_v1',
    'Responds to others’ emotions (e.g., checks on someone who is upset, or matches affect)?',
    'social',
    'social.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_05_v1',
    'Initiates social interaction (e.g., waves, says hi, approaches a familiar person)?',
    'social',
    'social.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_06_v1',
    'Plays or works alongside peers with some awareness of them (parallel or simple cooperative play)?',
    'social',
    'social.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_07_v1',
    'Imitates actions or words from others in social contexts?',
    'social',
    'social.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_08_v1',
    'Understands or respects personal space in typical situations?',
    'social',
    'social.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_09_v1',
    'Responds to greetings or farewells (e.g., hi, bye) appropriately?',
    'social',
    'social.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_10_v1',
    'Shares or offers items to others when prompted or in structured situations?',
    'social',
    'social.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_11_v1',
    'Engages in a short back-and-forth exchange (e.g., 2–3 turns) with a partner?',
    'social',
    'social.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'social_12_v1',
    'Recognizes familiar people and shows different behavior with strangers vs. familiar adults?',
    'social',
    'social.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_01_v1',
    'Follows familiar daily routines (e.g., wash hands, get dressed, brush teeth) with minimal prompting?',
    'adaptive',
    'adaptive.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_02_v1',
    'Tolerates transitions between activities (e.g., from play to table work) with preparation?',
    'adaptive',
    'adaptive.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_03_v1',
    'Waits for a short period when asked (e.g., ''Wait'', ''One minute'') without major distress?',
    'adaptive',
    'adaptive.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_04_v1',
    'Accepts ''no'' or denied access to a preferred item without prolonged meltdown?',
    'adaptive',
    'adaptive.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_05_v1',
    'Uses the toilet or communicates need to use the toilet with consistency?',
    'adaptive',
    'adaptive.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_06_v1',
    'Feeds self with utensils or fingers with minimal mess or support?',
    'adaptive',
    'adaptive.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_07_v1',
    'Dresses or undresses with minimal help (e.g., pulls on shirt, takes off shoes)?',
    'adaptive',
    'adaptive.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_08_v1',
    'Seeks or accepts comfort from a caregiver when upset or hurt?',
    'adaptive',
    'adaptive.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_09_v1',
    'Uses simple self-regulation strategies when prompted (e.g., deep breath, break, squeeze ball)?',
    'adaptive',
    'adaptive.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_10_v1',
    'Shows awareness of common dangers (e.g., hot, street) and avoids when reminded?',
    'adaptive',
    'adaptive.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_11_v1',
    'Completes a short non-preferred task when asked (e.g., put one toy away)?',
    'adaptive',
    'adaptive.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'adaptive_12_v1',
    'Handles small changes in routine (e.g., different seat, different order) with support?',
    'adaptive',
    'adaptive.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_01_v1',
    'Explores new toys or materials (e.g., touches, mouths, or tries to use them)?',
    'play',
    'play.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_02_v1',
    'Uses toys in a functional way (e.g., rolls a car, stacks blocks, pushes a button)?',
    'play',
    'play.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_03_v1',
    'Engages in pretend or symbolic play (e.g., feeds a doll, talks on a toy phone)?',
    'play',
    'play.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_04_v1',
    'Sustains play with one activity for several minutes with or without support?',
    'play',
    'play.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_05_v1',
    'Plays alongside another person (parallel play) without leaving immediately?',
    'play',
    'play.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_06_v1',
    'Participates in simple turn-taking play (e.g., rolling a ball back and forth)?',
    'play',
    'play.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_07_v1',
    'Imitates a play action shown by an adult or peer?',
    'play',
    'play.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_08_v1',
    'Shows variety in play (e.g., more than one type of toy or activity in a session)?',
    'play',
    'play.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_09_v1',
    'Accepts or chooses new activities when offered (e.g., new game, new toy)?',
    'play',
    'play.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_10_v1',
    'Uses play to express ideas or reenact experiences (e.g., replaying a trip)?',
    'play',
    'play.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_11_v1',
    'Engages in cause-and-effect play (e.g., pop-up, switch toys) with interest?',
    'play',
    'play.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'play_12_v1',
    'Shows preference for certain toys or activities and returns to them across sessions?',
    'play',
    'play.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_01_v1',
    'Uses hands for fine motor tasks (e.g., stacking, drawing, pointing) with coordination?',
    'physical',
    'physical.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_02_v1',
    'Tolerates or seeks movement (e.g., swinging, running, climbing) without excessive distress or seeking?',
    'physical',
    'physical.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_03_v1',
    'Responds to touch (e.g., hugs, textures) in a way that is manageable with support?',
    'physical',
    'physical.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_04_v1',
    'Tolerates typical sounds (e.g., vacuum, crowd) without prolonged meltdown or shutdown?',
    'physical',
    'physical.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_05_v1',
    'Shows awareness of body position and balance in everyday activities?',
    'physical',
    'physical.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_06_v1',
    'Can imitate gross motor actions (e.g., clap, stomp, jump) when modeled?',
    'physical',
    'physical.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_07_v1',
    'Uses utensils or tools (e.g., spoon, crayon) with emerging or consistent grasp?',
    'physical',
    'physical.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_08_v1',
    'Tolerates transitions that involve physical movement (e.g., leaving the house) with preparation?',
    'physical',
    'physical.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_09_v1',
    'Shows regulated response to bright lights or visual stimuli in typical environments?',
    'physical',
    'physical.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_10_v1',
    'Engages in physical play (e.g., ball, chase) with some reciprocity?',
    'physical',
    'physical.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_11_v1',
    'Seeks or avoids sensory input in ways that caregivers can predict and support?',
    'physical',
    'physical.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'physical_12_v1',
    'Completes multi-step physical routines (e.g., wash hands, get coat) with minimal prompting?',
    'physical',
    'physical.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_01_v1',
    'Sustains attention to a preferred or non-preferred task for a few minutes with support?',
    'advanced',
    'advanced.01',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_02_v1',
    'Switches between activities when given a clear cue or transition warning?',
    'advanced',
    'advanced.02',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_03_v1',
    'Remembers and follows a short sequence (e.g., first X, then Y) when rehearsed?',
    'advanced',
    'advanced.03',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_04_v1',
    'Tolerates small changes in a familiar activity (e.g., different order, new step)?',
    'advanced',
    'advanced.04',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_05_v1',
    'Shows interest in letters, numbers, or early academic concepts when presented?',
    'advanced',
    'advanced.05',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_06_v1',
    'Uses or benefits from visual supports (e.g., schedule, first-then) when introduced?',
    'advanced',
    'advanced.06',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_07_v1',
    'Initiates or completes a simple plan (e.g., get a snack, put shoes on) with prompts?',
    'advanced',
    'advanced.07',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_08_v1',
    'Waits or delays gratification for a short time when prepared (e.g., timer, countdown)?',
    'advanced',
    'advanced.08',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_09_v1',
    'Organizes or puts items in a designated place when asked?',
    'advanced',
    'advanced.09',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_10_v1',
    'Shows awareness of cause and effect in daily situations (e.g., if I do X, Y happens)?',
    'advanced',
    'advanced.10',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_11_v1',
    'Engages in a non-preferred task for a set duration when reinforced?',
    'advanced',
    'advanced.11',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  ),
  (
    'advanced_12_v1',
    'Uses a communication device or AAC for at least one function (request, comment, refuse)?',
    'advanced',
    'advanced.12',
    1,
    'rasch_pcm',
    ARRAY[(-0.5000)::numeric, (0.5000)::numeric],
    1.0000,
    0.0000,
    0.0000,
    'provisional',
    'uninformative-prior',
    NOW(),
    NULL
  )
ON CONFLICT (item_key) DO NOTHING;

ALTER TABLE assessment.assessment_responses OWNER TO auxel_assessment;
ALTER TABLE assessment.shadow_scores OWNER TO auxel_assessment;

-- The monolith app role (owner of public.child_profiles) writes both tables. 060's grant only covers
-- tables that existed when it ran, and the down migration drops these two, so this up migration
-- grants them itself; 071 repeats the grant for databases that applied 064 before it did (AUX-AUD-12).
-- RFC: docs/adr/009-assessment-schema-extraction.md (decision 5: monolith app role USAGE + DML on assessment)
DO $$
DECLARE
  app_role TEXT;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;

  IF app_role IS NOT NULL THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON assessment.assessment_responses, assessment.shadow_scores TO %I', app_role);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE assessment.assessment_responses_id_seq, assessment.shadow_scores_id_seq TO %I', app_role);
  END IF;
END $$;
