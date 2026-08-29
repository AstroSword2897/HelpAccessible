import { describe, expect, it } from "vitest";
import pg from "pg";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { verifyAuthSchemaSession } from "../src/session/verifyAuthSchema";
import { hashToken } from "../src/security/token";
import { createApp } from "../src/app";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());

describe.skipIf(!hasDb)("auth-schema session verify (integration)", () => {
  it("returns claims for a live auth.sessions row and 401 when expired or unknown", async () => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const email = `verify-${randomBytes(6).toString("hex")}@example.com`;
    const token = randomBytes(32).toString("hex");
    const expiredToken = randomBytes(32).toString("hex");

    try {
      const userRes = await client.query<{ id: number }>(
        `INSERT INTO auth.users (email, password_hash, name, role)
         VALUES ($1, 'x', 'Verify User', 'caregiver')
         RETURNING id`,
        [email],
      );
      const userId = userRes.rows[0].id;
      await client.query(
        `INSERT INTO auth.sessions (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [userId, hashToken(token)],
      );
      await client.query(
        `INSERT INTO auth.sessions (user_id, token, expires_at) VALUES ($1, $2, NOW() - INTERVAL '1 second')`,
        [userId, hashToken(expiredToken)],
      );

      const live = await verifyAuthSchemaSession(client, token);
      expect(live).toEqual({ userId, email, role: "caregiver" });
      expect(await verifyAuthSchemaSession(client, expiredToken)).toBeNull();
      expect(await verifyAuthSchemaSession(client, "unknown-token")).toBeNull();

      const app = createApp({ lookup: (t) => verifyAuthSchemaSession(client, t) });
      const ok = await request(app).post("/v1/session/verify").set("Cookie", `auxel_session=${token}`);
      expect(ok.status).toBe(200);
      expect(ok.body.userId).toBe(userId);
      expect(ok.body.email).toBe(email);

      const expired = await request(app).post("/v1/session/verify").set("Cookie", `auxel_session=${expiredToken}`);
      expect(expired.status).toBe(401);
    } finally {
      await client.query("DELETE FROM auth.sessions WHERE user_id IN (SELECT id FROM auth.users WHERE email = $1)", [
        email,
      ]);
      await client.query("DELETE FROM auth.users WHERE email = $1", [email]);
      await client.end();
    }
  });
});
