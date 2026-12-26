/** @vitest-environment node */
/**
 * S3-3: account deletion on Postgres. See docs/backlog/S3-3-account-deletion.md §6.
 *
 * 1. Drift guard: every base table in the app's schemas is classified exactly once in
 *    server/accountDeletion/childDataTables.ts, and every listed table exists.
 * 2. Deletion: two families and a therapist, one row per child-keyed table for each child, plus the
 *    special-rule tables. Deleting family A leaves no row for A anywhere and every row of B intact.
 * Rows are seeded with session_replication_role = replica (foreign keys off for seeding only).
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";
import {
  CHILD_ID_TABLES,
  NON_ACCOUNT_TABLES,
  OPTIONAL_TABLES,
  SPECIAL_RULE_TABLES,
  qualifiedTableName,
} from "../../server/accountDeletion/childDataTables";
import { seedGenericRow } from "./support/seedGenericRow";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

/** CHECK constraints a generic value can't meet. */
const OVERRIDES: Record<string, () => Record<string, unknown>> = {
  adaptive_audit_events: () => ({ event_id: randomUUID() }),
  adaptive_events: () => ({ event_id: randomUUID() }),
  adaptive_state_current: () => ({ last_event_id: randomUUID() }),
  // V1-9: the check wants a real sha256 and at least 4 image bytes.
  child_tile_icons: () => ({ sha256: randomUUID().replace(/-/g, "").padEnd(64, "0"), image: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }),
  playtime_world_activity_ledger: () => ({ location_id: "train_station" }),
  password_reset_otps: () => ({ otp_hash: randomUUID().replace(/-/g, "").padEnd(64, "0") }),
  crisis_alert_deliveries: () => ({ status: "pending", channel: "in_app" }),
  // Migrations 087/088: CHECK constraints a generic text value cannot meet.
  caregiver_outcome_reports: () => ({ report: "tried" }),
  therapist_reviews: () => ({ opened_by: "caregiver", status: "requested" }),
  // VERIFY-2: the id is 64 lowercase hex characters, one per row.
  voice_enrollments: () => ({ enrollment_id: randomBytes(32).toString("hex") }),
  // F-24: CHECK constraints the migrations define and migration 090 restores on push-built databases.
  communication_messages: () => ({ segments: "[]", output_mode: "visual", status: "draft" }),
  // Resolved: a partial unique index allows one open event per child and trigger, and two are seeded.
  crisis_events: () => ({ severity: "warning", status: "resolved", trigger_type: "caregiver_sos" }),
  crisis_signal_snapshots: () => ({ source: "manual_sos" }),
  functional_support_events: () => ({ initiated_by: "child" }),
  functional_support_plans: () => ({ context: "custom", approved_responses: "[]", selected_by: "caregiver" }),
  intervention_completions: () => ({ source: "manual" }),
  lap_theme_pref_audit: () => ({ actor_role: "caregiver" }),
  lap_theme_preference: () => ({ override: "auto" }),
  partner_response_events: () => ({ recorded_by: "caregiver" }),
  pronunciation_overrides: () => ({ category: "general", source: "caregiver" }),
  therapist_child_links: () => ({ status: "active" }),
  therapist_invites: () => ({ status: "pending" }),
};

// S3-4: aac holds the copy of Talk taps (migration 053), so it is scanned too. A partition is covered
// by deleting from its parent table, so partitions are not listed. The catalog is read from pg_catalog,
// not information_schema: information_schema only shows tables the current role has privileges on, so
// under a less privileged role a table could be missing here and the guard would pass without it.
const SCANNED_SCHEMAS = "'public', 'assessment', 'aac'";
const TABLES = `
  SELECT n.nspname AS table_schema, c.relname AS table_name, c.oid
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND n.nspname IN (${SCANNED_SCHEMAS})`;
const NAME = `CASE WHEN t.table_schema = 'public' THEN t.table_name ELSE t.table_schema || '.' || t.table_name END`;

describeSystem("account deletion: every table is classified (S3-3 drift guard)", () => {
  it("scans every schema it names (a missing schema is not a pass)", async () => {
    const { rows } = await pool!.query<{ nspname: string }>(
      `SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname IN (${SCANNED_SCHEMAS}) ORDER BY nspname`,
    );
    expect(rows.map((r) => r.nspname)).toEqual(["aac", "assessment", "public"]);
  });

  it("lists each base table in public, assessment and aac exactly once, and nothing that doesn't exist", async () => {
    const { rows } = await pool!.query<{ name: string }>(`SELECT ${NAME} AS name FROM (${TABLES}) t`);
    const actual = new Set(rows.map((r) => r.name));
    const listed = [...CHILD_ID_TABLES.map(qualifiedTableName), ...SPECIAL_RULE_TABLES, ...NON_ACCOUNT_TABLES];

    expect(listed.length, "a table is listed twice").toBe(new Set(listed).size);
    expect([...actual].filter((t) => !listed.includes(t)), "unclassified tables").toEqual([]);
    expect(listed.filter((t) => !actual.has(t) && !OPTIONAL_TABLES.includes(t)), "listed but missing").toEqual([]);
  });

  it("every table with a child_id column is deleted by child", async () => {
    const { rows } = await pool!.query<{ name: string }>(
      `SELECT ${NAME} AS name FROM (${TABLES}) t
       JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid
       WHERE a.attname = 'child_id' AND a.attnum > 0 AND NOT a.attisdropped`,
    );
    const byChild = new Set([...CHILD_ID_TABLES.map(qualifiedTableName), "therapist_access_log", "therapist_child_links", "therapist_invites", "therapist_reviews"]);
    expect(rows.map((r) => r.name).filter((t) => !byChild.has(t))).toEqual([]);
  });
});

describeSystem("account deletion removes one family completely and leaves another intact (S3-3)", () => {
  const storage = new DatabaseStorage();
  const ids = {} as {
    userA: number; userB: number; therapist: number;
    a1: number; a2: number; b1: number;
    crisisA: number; crisisB: number;
  };
  let client: PoolClient;

  async function newUser(label: string, role: "caregiver" | "therapist" = "caregiver") {
    return storage.createUser({ email: `${label}-${randomUUID()}@example.com`, passwordHash: "h", name: label, role });
  }
  async function newChild(userId: number, name: string) {
    return storage.createChildProfile({ userId, name, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  }
  const seed = (schema: string, table: string, values: Record<string, unknown>) =>
    seedGenericRow(client, schema, table, { ...(OVERRIDES[table]?.() ?? {}), ...values });
  const childTables = () => CHILD_ID_TABLES;
  const objectKeysA = [`voice-samples/a1-${randomUUID()}.webm`, `mail/a-${randomUUID()}`];
  const hex64 = () => randomUUID().replace(/-/g, "").padEnd(64, "0");
  const voiceItemsA = [
    { kind: "enrollment" as const, itemId: hex64() },
    { kind: "reference" as const, itemId: hex64() },
  ];
  const count = async (sql: string, params: unknown[]) =>
    Number((await pool!.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${sql}`, params)).rows[0].n);

  beforeAll(async () => {
    const [a, b, t] = await Promise.all([newUser("famA"), newUser("famB"), newUser("ther", "therapist")]);
    ids.userA = a.id;
    ids.userB = b.id;
    ids.therapist = t.id;
    ids.a1 = (await newChild(a.id, "A1")).id;
    ids.a2 = (await newChild(a.id, "A2")).id;
    ids.b1 = (await newChild(b.id, "B1")).id;


    client = await pool!.connect();
    await client.query("SET session_replication_role = replica");
    try {
    // Each family's rows reference only that family. The generic seeder fills other integer
    // columns with 1, which on a fresh database is family A's caregiver (and A's first skill
    // target), so family B's rows would otherwise be tied to A and deleted with A.
    const sameFamily: Record<string, (owner: number, targetId: unknown) => Record<string, unknown>> = {
      "assessment.skill_session_logs": (_owner, targetId) => ({ skill_target_id: targetId }),
      child_mode_locks: (owner) => ({ user_id: owner }),
      care_plan_replace_audit: (owner) => ({ actor_user_id: owner }),
      lap_theme_pref_audit: (owner) => ({ actor_user_id: owner }),
      lap_theme_preference: (owner) => ({ updated_by_user_id: owner }),
    };
    for (const [childId, owner] of [[ids.a1, ids.userA], [ids.a2, ids.userA], [ids.b1, ids.userB]] as const) {
      const target = await seed("assessment", "skill_targets", { child_id: childId });
      for (const t of childTables()) {
        const name = qualifiedTableName(t);
        if (name === "assessment.skill_targets") continue;
        await seed(t.schema, t.table, { child_id: childId, ...(sameFamily[name]?.(owner, target.id) ?? {}) });
      }
    }
    ids.crisisA = Number((await seed("public", "crisis_events", { child_id: ids.a1 })).id);
    ids.crisisB = Number((await seed("public", "crisis_events", { child_id: ids.b1 })).id);
    for (const [childId, owner, crisis] of [[ids.a1, ids.userA, ids.crisisA], [ids.b1, ids.userB, ids.crisisB]] as const) {
      await seed("public", "outbox_events", { payload: { childId, payload: { antecedent: "secret" } } });
      await seed("public", "crisis_alert_deliveries", { crisis_event_id: crisis, recipient_id: owner });
      await seed("public", "therapist_child_links", { child_id: childId, caregiver_id: owner, therapist_id: ids.therapist });
      await seed("public", "therapist_invites", { child_id: childId, caregiver_id: owner, therapist_id: ids.therapist });
      await seed("public", "therapist_access_log", { child_id: childId, therapist_id: ids.therapist });
      await seed("public", "therapist_reviews", { child_id: childId, therapist_id: ids.therapist });
      const fse = await seed("public", "functional_support_events", { child_id: childId });
      await seed("public", "partner_response_events", { functional_support_event_id: fse.id });
      const sa = await seed("assessment", "skill_assessments", { child_id: childId });
      await seed("assessment", "assessment_responses", { skill_assessment_id: sa.id });
      await seed("assessment", "shadow_scores", { skill_assessment_id: sa.id });
      // Per-user rows.
      await seed("public", "sessions", { user_id: owner, token: randomUUID() });
      await seed("public", "password_reset_tokens", { user_id: owner, token_hash: randomUUID() });
      await seed("public", "password_reset_otps", { user_id: owner });
      await seed("public", "parental_controls", { user_id: owner });
      const delivery = await seed("public", "email_deliveries", { user_id: owner });
      await seed("public", "email_delivery_events", { delivery_id: delivery.id, provider_event_id: randomUUID() });
      const conn = await seed("public", "mail_provider_connections", { user_id: owner, external_id: randomUUID() });
      const box = await seed("public", "mailboxes", { user_id: owner, connection_id: conn.id, provider_mailbox_id: randomUUID() });
      const msg = await seed("public", "mail_messages", {
        mailbox_id: box.id, connection_id: conn.id, provider_event_id: randomUUID(), source_message_url: randomUUID(),
      });
      await seed("public", "mail_attachments", { message_id: msg.id });
      await seed("public", "mail_sync_cursors", { mailbox_id: box.id });
    }
    // Family A's caregiver once changed family B's child's theme: the row stays, the reference goes.
    await seed("public", "lap_theme_pref_audit", { child_id: ids.b1, actor_user_id: ids.userA });
    // F-24: the generic 1 in these reference columns points at family A. The app only ever writes a
    // reference within the family (a link's own invite, a rule's own child's event, the caregiver who
    // acted), so point them there; with the migrations' foreign keys, deletion order is then tested.
    await client.query(`UPDATE therapist_child_links l SET revoked_by = l.caregiver_id,
      invite_id = (SELECT i.id FROM therapist_invites i WHERE i.child_id = l.child_id ORDER BY i.id LIMIT 1)`);
    await client.query("UPDATE therapist_invites SET revoked_by = caregiver_id");
    await client.query(`UPDATE crisis_events e SET acknowledged_by = c.user_id, escalated_by = c.user_id, resolved_by = c.user_id
      FROM child_profiles c WHERE c.id = e.child_id`);
    await client.query(`UPDATE crisis_suppression_rules r SET created_by_event =
      (SELECT e.id FROM crisis_events e WHERE e.child_id = r.child_id ORDER BY e.id LIMIT 1)`);
    } finally {
      // Never hand a replica-mode connection back to the pool: triggers and FKs would be off for later tests.
      await client.query("RESET session_replication_role");
    }

    await storage.deleteAccountData(ids.userA, objectKeysA, { voiceItems: voiceItemsA });
  });

  afterAll(async () => {
    if (!client) return;
    client.release();
  });

  it("every object family A owned is on record for deletion (review of PR #228)", async () => {
    const { rows } = await pool!.query<{ object_key: string }>(
      "SELECT object_key FROM pending_object_deletions WHERE object_key = ANY($1) ORDER BY object_key",
      [objectKeysA],
    );
    expect(rows.map((r) => r.object_key)).toEqual([...objectKeysA].sort());
  });

  it("no child-keyed row of family A remains; family B's rows are all there", async () => {
    for (const t of childTables()) {
      const name = `"${t.schema}"."${t.table}"`;
      expect({ table: name, a: await count(`${name} WHERE child_id = ANY($1)`, [[ids.a1, ids.a2]]) }).toEqual({ table: name, a: 0 });
      expect({ table: name, b: (await count(`${name} WHERE child_id = $1`, [ids.b1])) >= 1 }).toEqual({ table: name, b: true });
    }
  });

  it("the special-rule tables lose family A's rows and keep family B's", async () => {
    const checks: [string, string, unknown[], unknown[]][] = [
      ["outbox_events", "payload->>'childId' = $1", [String(ids.a1)], [String(ids.b1)]],
      ["crisis_alert_deliveries", "crisis_event_id = $1", [ids.crisisA], [ids.crisisB]],
      ["therapist_child_links", "child_id = $1", [ids.a1], [ids.b1]],
      ["therapist_invites", "child_id = $1", [ids.a1], [ids.b1]],
      ["therapist_access_log", "child_id = $1", [ids.a1], [ids.b1]],
      ["therapist_reviews", "child_id = $1", [ids.a1], [ids.b1]],
      ["sessions", "user_id = $1", [ids.userA], [ids.userB]],
      ["password_reset_tokens", "user_id = $1", [ids.userA], [ids.userB]],
      ["password_reset_otps", "user_id = $1", [ids.userA], [ids.userB]],
      ["parental_controls", "user_id = $1", [ids.userA], [ids.userB]],
      ["email_deliveries", "user_id = $1", [ids.userA], [ids.userB]],
      ["mail_provider_connections", "user_id = $1", [ids.userA], [ids.userB]],
      ["mailboxes", "user_id = $1", [ids.userA], [ids.userB]],
      ["child_profiles", "user_id = $1", [ids.userA], [ids.userB]],
      ["users", "id = $1", [ids.userA], [ids.userB]],
    ];
    for (const [table, where, a, b] of checks) {
      expect({ table, a: await count(`${table} WHERE ${where}`, a) }).toEqual({ table, a: 0 });
      expect({ table, b: await count(`${table} WHERE ${where}`, b) }).toEqual({ table, b: 1 });
    }
  });

  it("rows that hang off deleted rows are gone too (no orphans)", async () => {
    // Every row whose parent no longer exists would be an orphan left by the deletion.
    expect(await count("partner_response_events p WHERE NOT EXISTS (SELECT 1 FROM functional_support_events f WHERE f.id = p.functional_support_event_id)", [])).toBe(0);
    expect(await count("assessment.assessment_responses r WHERE NOT EXISTS (SELECT 1 FROM assessment.skill_assessments s WHERE s.id = r.skill_assessment_id)", [])).toBe(0);
    expect(await count("assessment.shadow_scores r WHERE NOT EXISTS (SELECT 1 FROM assessment.skill_assessments s WHERE s.id = r.skill_assessment_id)", [])).toBe(0);
    expect(await count("email_delivery_events WHERE delivery_id IS NULL", [])).toBe(0);
    expect(await count("mail_messages m WHERE NOT EXISTS (SELECT 1 FROM mailboxes b WHERE b.id = m.mailbox_id)", [])).toBe(0);
    expect(await count("mail_attachments a WHERE NOT EXISTS (SELECT 1 FROM mail_messages m WHERE m.id = a.message_id)", [])).toBe(0);
    expect(await count("mail_sync_cursors c WHERE NOT EXISTS (SELECT 1 FROM mailboxes b WHERE b.id = c.mailbox_id)", [])).toBe(0);
  });

  it("the therapist and family B keep their accounts; A's edit on B's child keeps the row without A", async () => {
    expect(await count("users WHERE id = ANY($1)", [[ids.userB, ids.therapist]])).toBe(2);
    const { rows } = await pool!.query("SELECT actor_user_id FROM lap_theme_pref_audit WHERE child_id = $1 AND actor_user_id IS NULL", [ids.b1]);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(await count("lap_theme_pref_audit WHERE actor_user_id = $1", [ids.userA])).toBe(0);
  });

  it("every voice embedding family A had is on record for deletion, in the same transaction (S3-4)", async () => {
    const { rows } = await pool!.query<{ kind: string; item_id: string }>(
      "SELECT kind, item_id FROM pending_voice_deletions WHERE item_id = ANY($1) ORDER BY kind",
      [voiceItemsA.map((i) => i.itemId)],
    );
    expect(rows.map((r) => ({ kind: r.kind, itemId: r.item_id }))).toEqual(voiceItemsA);
  });

  it("records a tombstone naming the account and its children, and none for family B (S3-4)", async () => {
    const { rows } = await pool!.query<{ account_id: number; child_ids: number[]; reason: string }>(
      "SELECT account_id, child_ids, reason FROM account_deletions WHERE account_id = ANY($1)",
      [[ids.userA, ids.userB]],
    );
    expect(rows).toEqual([{ account_id: ids.userA, child_ids: [ids.a1, ids.a2].sort((x, y) => x - y), reason: "user_request" }]);
  });

  it("deleting again is a no-op (idempotent)", async () => {
    const before = await pool!.query("SELECT deleted_at, child_ids FROM account_deletions WHERE account_id = $1", [ids.userA]);
    await expect(storage.deleteAccountData(ids.userA, objectKeysA)).resolves.toBeUndefined();
    expect(await count("pending_object_deletions WHERE object_key = ANY($1)", [objectKeysA])).toBe(objectKeysA.length);
    const after = await pool!.query("SELECT deleted_at, child_ids FROM account_deletions WHERE account_id = $1", [ids.userA]);
    expect(after.rows).toEqual(before.rows);
  });

  it("deleting an account that never existed records no tombstone (S3-4)", async () => {
    const neverExisted = 2_000_000_000;
    await storage.deleteAccountData(neverExisted, []);
    expect(await count("account_deletions WHERE account_id = $1", [neverExisted])).toBe(0);
  });
});

describeSystem("a deleted therapist leaves no access-log rows behind (owner decision 2026-10-16)", () => {
  it("removes every therapist_access_log row naming the therapist, and keeps another therapist's rows", async () => {
    const storage = new DatabaseStorage();
    const count = async (sql: string, params: unknown[]) =>
      Number((await pool!.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${sql}`, params)).rows[0].n);
    const caregiver = await storage.createUser({ email: `cg-${randomUUID()}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: caregiver.id, name: "K", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    const leaving = await storage.createUser({ email: `th1-${randomUUID()}@example.com`, passwordHash: "h", name: "T1", role: "therapist" });
    const staying = await storage.createUser({ email: `th2-${randomUUID()}@example.com`, passwordHash: "h", name: "T2", role: "therapist" });
    for (const therapistId of [leaving.id, leaving.id, staying.id]) {
      await storage.logTherapistAccess({ therapistId, childId: child.id, route: "/api/behavior/journey", method: "GET", requestId: randomUUID() });
    }

    await storage.deleteAccountData(leaving.id, []);

    expect(await count("therapist_access_log WHERE therapist_id = $1", [leaving.id])).toBe(0);
    expect(await count("therapist_access_log WHERE therapist_id = $1", [staying.id])).toBe(1);
    expect(await count("child_profiles WHERE id = $1", [child.id])).toBe(1);
  });
});

describeSystem("account deletion is all or nothing (S3-3)", () => {
  it("a failure part-way leaves every row in place", async () => {
    const storage = new DatabaseStorage();
    const user = await storage.createUser({ email: `atomic-${randomUUID()}@example.com`, passwordHash: "h", name: "A", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: user.id, name: "C", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await storage.createSessionLog({ childId: child.id, eventType: "communication", details: "hi" } as never);
    // A trigger makes the final users delete fail, after the child rows were already deleted in the transaction.
    const fn = `s33_block_${randomUUID().replace(/-/g, "")}`;
    await pool!.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id = ${user.id} THEN RAISE EXCEPTION 'blocked for test'; END IF; RETURN OLD; END $$`);
    await pool!.query(`CREATE TRIGGER ${fn} BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
    const key = `atomic-${randomUUID()}`;
    try {
      const failure = await storage.deleteAccountData(user.id, [key]).then(
        () => null,
        (err: unknown) => err,
      );
      // drizzle 0.44+ wraps the driver error: the trigger's message is on the cause, not the wrapper.
      expect((failure as { cause?: { message?: string } } | null)?.cause?.message).toMatch(/blocked for test/);
    } finally {
      await pool!.query(`DROP TRIGGER ${fn} ON users`);
      await pool!.query(`DROP FUNCTION ${fn}()`);
    }
    expect(Number((await pool!.query("SELECT count(*) FROM child_profiles WHERE id = $1", [child.id])).rows[0].count)).toBe(1);
    expect(Number((await pool!.query("SELECT count(*) FROM session_logs WHERE child_id = $1", [child.id])).rows[0].count)).toBe(1);
    // The pending-deletion record rolls back with the rows: no object is deleted for a live account.
    expect(Number((await pool!.query("SELECT count(*) FROM pending_object_deletions WHERE object_key = $1", [key])).rows[0].count)).toBe(0);
  });
});

describeSystem("the sweep reaches every recorded object (S3-3, review round 3)", () => {
  it("lists never-tried records first and moves a record that keeps failing to the back", async () => {
    const storage = new DatabaseStorage();
    const tag = randomUUID();
    const [old1, old2, newer] = [`fair/${tag}/old1`, `fair/${tag}/old2`, `fair/${tag}/new`];
    await pool!.query(
      `INSERT INTO pending_object_deletions (object_key, requested_at) VALUES
         ($1, now() - interval '2 hours'), ($2, now() - interval '2 hours'), ($3, now() - interval '1 hour')`,
      [old1, old2, newer],
    );
    await storage.recordPendingObjectDeletionFailure(old1, "gone for good");
    await storage.recordPendingObjectDeletionFailure(old2, "gone for good");

    const order = (await storage.listPendingObjectDeletions(10_000)).map((r) => r.objectKey).filter((k) => k.startsWith(`fair/${tag}/`));
    expect(order).toEqual([newer, old1, old2]);
    const failed = (await storage.listPendingObjectDeletions(10_000)).find((r) => r.objectKey === old1);
    expect(failed?.lastAttemptAt).toBeInstanceOf(Date);

    await pool!.query("DELETE FROM pending_object_deletions WHERE object_key LIKE $1", [`fair/${tag}/%`]);
  });
});
