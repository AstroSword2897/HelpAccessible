-- F-24: restore constraints the migrations define but databases built by `db:push` then `db:migrate` lack.
-- See docs/backlog/F-24-restore-migration-constraints.md.
--
-- Push creates these tables from shared/schema.ts first, so the migrations' CREATE TABLE IF NOT EXISTS did nothing
-- and their constraints never existed. This restores 55 of them (24 CHECKs as written, 2 CHECKs widened to the values
-- the app writes today, 29 foreign keys), plus UNIQUE (therapist_id, child_id) on public.therapist_child_links (owner
-- decision D2: a re-invite re-activates the one link). Held: the three care_plan_item_id keys (D1) and one UNIQUE (D3).
--
-- Safe on existing data:
--   * a constraint whose definition is already on the table is skipped, whatever its name;
--   * each is added NOT VALID (enforced for new writes, existing rows not checked), then validated; if existing rows
--     violate it, it stays NOT VALID with a NOTICE. No row is changed or deleted (scripts/f24-preflight.sql counts them);
--   * a narrow crisis CHECK (databases built from migrations) is replaced by the wide one, its old text kept in the
--     comment; any other same-named constraint with another definition stops the migration;
--   * every constraint added or widened is commented 'F-24 090: ...', which is what the down migration reads.
DO $f24$
DECLARE
  r record;
  existing_def text;
  note text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.behavior_events', 'behavior_events_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.care_plan_items', 'care_plan_items_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.caregiver_outcome_reports', 'caregiver_outcome_reports_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.communication_messages', 'communication_messages_output_mode_check', 'CHECK ((output_mode = ANY (ARRAY[''visual''::text, ''speech_output''::text, ''both''::text, ''none''::text])))', NULL),
    ('public.communication_messages', 'communication_messages_segments_array_check', 'CHECK ((jsonb_typeof(segments) = ''array''::text))', NULL),
    ('public.communication_messages', 'communication_messages_status_check', 'CHECK ((status = ANY (ARRAY[''draft''::text, ''sent''::text])))', NULL),
    ('public.crisis_alert_deliveries', 'crisis_alert_deliveries_channel_check', 'CHECK ((channel = ANY (ARRAY[''in_app''::text, ''email''::text])))', NULL),
    ('public.crisis_alert_deliveries', 'crisis_alert_deliveries_crisis_event_id_fkey', 'FOREIGN KEY (crisis_event_id) REFERENCES crisis_events(id) ON DELETE CASCADE', NULL),
    ('public.crisis_alert_deliveries', 'crisis_alert_deliveries_recipient_id_fkey', 'FOREIGN KEY (recipient_id) REFERENCES users(id)', NULL),
    ('public.crisis_events', 'crisis_events_severity_check', 'CHECK ((severity = ANY (ARRAY[''warning''::text, ''urgent''::text, ''critical''::text])))', NULL),
    ('public.crisis_events', 'crisis_events_status_check', 'CHECK ((status = ANY (ARRAY[''open''::text, ''acknowledged''::text, ''escalated''::text, ''resolved''::text])))', NULL),
    ('public.crisis_events', 'crisis_events_trigger_type_check', 'CHECK ((trigger_type = ANY (ARRAY[''pattern_threshold''::text, ''caregiver_sos''::text, ''recommendation_neglect''::text, ''child_safety_signal''::text])))', 'CHECK ((trigger_type = ANY (ARRAY[''pattern_threshold''::text, ''caregiver_sos''::text, ''recommendation_neglect''::text])))'),
    ('public.crisis_events', 'crisis_events_acknowledged_by_fkey', 'FOREIGN KEY (acknowledged_by) REFERENCES users(id)', NULL),
    ('public.crisis_events', 'crisis_events_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.crisis_events', 'crisis_events_escalated_by_fkey', 'FOREIGN KEY (escalated_by) REFERENCES users(id)', NULL),
    ('public.crisis_events', 'crisis_events_resolved_by_fkey', 'FOREIGN KEY (resolved_by) REFERENCES users(id)', NULL),
    ('public.crisis_signal_snapshots', 'crisis_signal_snapshots_source_check', 'CHECK ((source = ANY (ARRAY[''abc_ingest''::text, ''tablet_ingest''::text, ''sweep''::text, ''manual_sos''::text, ''child_safety_signal''::text])))', 'CHECK ((source = ANY (ARRAY[''abc_ingest''::text, ''tablet_ingest''::text, ''sweep''::text, ''manual_sos''::text])))'),
    ('public.crisis_signal_snapshots', 'crisis_signal_snapshots_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.crisis_suppression_rules', 'crisis_suppression_rules_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.crisis_suppression_rules', 'crisis_suppression_rules_created_by_event_fkey', 'FOREIGN KEY (created_by_event) REFERENCES crisis_events(id)', NULL),
    ('public.functional_support_events', 'functional_support_events_initiated_by_check', 'CHECK ((initiated_by = ANY (ARRAY[''child''::text, ''partner_assisted''::text])))', NULL),
    ('public.functional_support_plans', 'functional_support_plans_context_check', 'CHECK ((context = ANY (ARRAY[''transition''::text, ''work_demand''::text, ''waiting''::text, ''sensory_environment''::text, ''peer_interaction''::text, ''hygiene''::text, ''meal''::text, ''community''::text, ''custom''::text])))', NULL),
    ('public.functional_support_plans', 'functional_support_plans_responses_array_check', 'CHECK ((jsonb_typeof(approved_responses) = ''array''::text))', NULL),
    ('public.functional_support_plans', 'functional_support_plans_selected_by_check', 'CHECK ((selected_by = ANY (ARRAY[''child''::text, ''caregiver''::text, ''teacher''::text, ''partner''::text])))', NULL),
    ('public.intervention_completions', 'intervention_completions_source_check', 'CHECK ((source = ANY (ARRAY[''manual''::text, ''inferred''::text])))', NULL),
    ('public.intervention_completions', 'intervention_completions_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.lap_star_ledger', 'lap_star_ledger_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.lap_theme_pref_audit', 'lap_theme_pref_audit_actor_role_check', 'CHECK ((actor_role = ''caregiver''::text))', NULL),
    ('public.lap_theme_preference', 'lap_theme_preference_override_check', 'CHECK ((override = ANY (ARRAY[''auto''::text, ''train_station''::text, ''dino_dig''::text])))', NULL),
    ('public.learner_profile', 'learner_profile_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.outcome_snapshots', 'outcome_snapshots_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.partner_response_events', 'partner_response_events_recorded_by_check', 'CHECK ((recorded_by = ANY (ARRAY[''caregiver''::text, ''teacher''::text, ''clinician''::text])))', NULL),
    ('public.pronunciation_overrides', 'pronunciation_overrides_category_check', 'CHECK ((category = ANY (ARRAY[''medical''::text, ''aac''::text, ''medication''::text, ''name''::text, ''location''::text, ''general''::text])))', NULL),
    ('public.pronunciation_overrides', 'pronunciation_overrides_source_check', 'CHECK ((source = ANY (ARRAY[''seed''::text, ''caregiver''::text, ''g2p_cache''::text])))', NULL),
    ('public.rag_evidence_claims', 'rag_evidence_claims_age_groups_array', 'CHECK ((jsonb_typeof(age_groups) = ''array''::text))', NULL),
    ('public.rag_evidence_claims', 'rag_evidence_claims_claim_text', 'CHECK ((length(TRIM(BOTH FROM claim_text)) > 0))', NULL),
    ('public.rag_evidence_claims', 'rag_evidence_claims_communication_methods_array', 'CHECK ((jsonb_typeof(communication_methods) = ''array''::text))', NULL),
    ('public.rag_evidence_claims', 'rag_evidence_claims_safety_considerations_array', 'CHECK ((jsonb_typeof(safety_considerations) = ''array''::text))', NULL),
    ('public.synthetic_accounts', 'synthetic_accounts_public_id_check', 'CHECK ((public_id ~ ''^SU-[0-9]{3}$''::text))', NULL),
    ('public.synthetic_accounts', 'synthetic_accounts_status_check', 'CHECK ((status = ANY (ARRAY[''idle''::text, ''leased''::text, ''failed''::text, ''quarantine''::text])))', NULL),
    ('public.tablet_events', 'tablet_events_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.therapist_access_log', 'therapist_access_log_therapist_id_fkey', 'FOREIGN KEY (therapist_id) REFERENCES users(id) ON DELETE CASCADE', NULL),
    ('public.therapist_child_links', 'therapist_child_links_status_check', 'CHECK ((status = ANY (ARRAY[''active''::text, ''revoked''::text])))', NULL),
    ('public.therapist_child_links', 'therapist_child_links_caregiver_id_fkey', 'FOREIGN KEY (caregiver_id) REFERENCES users(id) ON DELETE CASCADE', NULL),
    ('public.therapist_child_links', 'therapist_child_links_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.therapist_child_links', 'therapist_child_links_invite_id_fkey', 'FOREIGN KEY (invite_id) REFERENCES therapist_invites(id)', NULL),
    ('public.therapist_child_links', 'therapist_child_links_revoked_by_fkey', 'FOREIGN KEY (revoked_by) REFERENCES users(id)', NULL),
    ('public.therapist_child_links', 'therapist_child_links_therapist_id_fkey', 'FOREIGN KEY (therapist_id) REFERENCES users(id) ON DELETE CASCADE', NULL),
    ('public.therapist_invites', 'therapist_invites_status_check', 'CHECK ((status = ANY (ARRAY[''pending''::text, ''accepted''::text, ''revoked''::text, ''expired''::text])))', NULL),
    ('public.therapist_invites', 'therapist_invites_caregiver_id_fkey', 'FOREIGN KEY (caregiver_id) REFERENCES users(id) ON DELETE CASCADE', NULL),
    ('public.therapist_invites', 'therapist_invites_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.therapist_invites', 'therapist_invites_revoked_by_fkey', 'FOREIGN KEY (revoked_by) REFERENCES users(id)', NULL),
    ('public.therapist_invites', 'therapist_invites_therapist_id_fkey', 'FOREIGN KEY (therapist_id) REFERENCES users(id) ON DELETE SET NULL', NULL),
    ('public.therapist_reviews', 'therapist_reviews_child_id_fkey', 'FOREIGN KEY (child_id) REFERENCES child_profiles(id) ON DELETE CASCADE', NULL),
    ('public.therapist_reviews', 'therapist_reviews_therapist_id_fkey', 'FOREIGN KEY (therapist_id) REFERENCES users(id) ON DELETE SET NULL', NULL)
  ) AS t(tbl, conname, def, narrow_def)
  LOOP
    IF to_regclass(r.tbl) IS NULL THEN
      RAISE EXCEPTION 'F-24 090: table % does not exist', r.tbl;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_constraint c
      WHERE c.conrelid = to_regclass(r.tbl) AND regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') = r.def
    ) THEN
      CONTINUE;
    END IF;
    SELECT regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') INTO existing_def
    FROM pg_constraint c WHERE c.conrelid = to_regclass(r.tbl) AND c.conname = r.conname;
    IF existing_def IS NULL THEN
      note := 'F-24 090: added';
    ELSIF r.narrow_def IS NOT NULL AND existing_def = r.narrow_def THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
      note := 'F-24 090: widened from ' || r.narrow_def;
    ELSE
      RAISE EXCEPTION 'F-24 090: %.% exists with an unexpected definition: %', r.tbl, r.conname, existing_def;
    END IF;
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s NOT VALID', r.tbl, r.conname, r.def);
    EXECUTE format('COMMENT ON CONSTRAINT %I ON %s IS %L', r.conname, r.tbl, note);
    BEGIN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', r.tbl, r.conname);
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN
      RAISE NOTICE 'F-24 090: %.% left NOT VALID: existing rows violate it (scripts/f24-preflight.sql)', r.tbl, r.conname;
    END;
  END LOOP;
END
$f24$;

-- D2: one link per therapist and child. A UNIQUE cannot be NOT VALID, so where duplicate pairs already exist it is
-- skipped with a NOTICE (scripts/f24-preflight.sql counts them) and no row is changed.
DO $f24d2$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = 'public.therapist_child_links'::regclass AND c.contype = 'u'
      AND pg_get_constraintdef(c.oid) = 'UNIQUE (therapist_id, child_id)'
  ) THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.therapist_child_links GROUP BY therapist_id, child_id HAVING count(*) > 1) THEN
    RAISE NOTICE 'F-24 090: public.therapist_child_links UNIQUE (therapist_id, child_id) skipped: duplicate pairs exist (scripts/f24-preflight.sql)';
    RETURN;
  END IF;
  ALTER TABLE public.therapist_child_links
    ADD CONSTRAINT therapist_child_links_therapist_id_child_id_key UNIQUE (therapist_id, child_id);
  COMMENT ON CONSTRAINT therapist_child_links_therapist_id_child_id_key ON public.therapist_child_links IS 'F-24 090: added';
END
$f24d2$;
