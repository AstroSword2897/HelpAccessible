import type { SyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import type { SyntheticPersona } from "../../../shared/synthetics/scenario";
import { syntheticSignupEmail } from "../../../shared/synthetics/email";

export type Lease = {
  publicId: string;
  email: string;
  password: string;
  persona: SyntheticPersona;
};

function headers(env: SyntheticsRunnerEnv): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Synthetic-Secret": env.sharedSecret,
  };
}

export async function provisionPool(env: SyntheticsRunnerEnv = loadSyntheticsRunnerEnv()): Promise<void> {
  const res = await fetch(`${env.baseUrl}/internal/synthetics/provision`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ password: env.password }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`synthetics provision failed: ${res.status} ${body.slice(0, 300)}`);
  }
}

/**
 * SYN-2: pool personas are leased; a disposable account is provisioned for this run; a fresh_signup run gets a
 * reserved address (from its 24-hex run id) and no account.
 */
export async function leaseAccount(
  env: SyntheticsRunnerEnv,
  persona: SyntheticPersona,
  runId: string,
): Promise<Lease> {
  if (persona === "fresh_signup") {
    return { publicId: "fresh_signup", email: syntheticSignupEmail(runId), password: env.password, persona };
  }
  if (persona === "disposable") {
    const made = await fetch(`${env.baseUrl}/internal/synthetics/provision`, {
      method: "POST",
      headers: headers(env),
      body: JSON.stringify({ password: env.password, disposable: true }),
    });
    if (made.status !== 201) {
      throw new Error(`synthetics disposable provision failed: ${made.status} ${(await made.text()).slice(0, 300)}`);
    }
    const body = (await made.json()) as { publicId: string; email: string };
    return { publicId: body.publicId, email: body.email, password: env.password, persona };
  }
  const res = await fetch(`${env.baseUrl}/internal/synthetics/lease`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ persona }),
  });
  if (res.status === 409) {
    throw new Error(`no idle synthetic account for persona ${persona}`);
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`synthetics lease failed: ${res.status} ${body.slice(0, 300)}`);
  }
  const body = (await res.json()) as { publicId: string; email: string; persona: SyntheticPersona };
  return { ...body, password: env.password };
}

export async function releaseAccount(env: SyntheticsRunnerEnv, publicId: string): Promise<void> {
  const res = await fetch(`${env.baseUrl}/internal/synthetics/release`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ publicId }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`synthetics release failed: ${res.status} ${body.slice(0, 300)}`);
  }
}

/**
 * Ends a run's hold on its account. A disposable account is released and swept at once, so it is deleted even when
 * the journey stopped before deleting it; a fresh_signup account is swept once it is an hour old.
 */
export async function endLease(env: SyntheticsRunnerEnv, lease: Lease): Promise<void> {
  if (lease.persona === "fresh_signup") return;
  await releaseAccount(env, lease.publicId);
  if (lease.persona === "disposable") await sweepAccounts(env);
}

/** SYN-2: deletes disposable accounts no journey holds and per-run signup accounts older than an hour. */
export async function sweepAccounts(env: SyntheticsRunnerEnv = loadSyntheticsRunnerEnv()): Promise<{ deleted: number; failed: number }> {
  const res = await fetch(`${env.baseUrl}/internal/synthetics/sweep`, { method: "POST", headers: headers(env) });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`synthetics sweep failed: ${res.status} ${body.slice(0, 300)}`);
  }
  return (await res.json()) as { deleted: number; failed: number };
}

export async function resetNewCaregiverAccounts(env: SyntheticsRunnerEnv = loadSyntheticsRunnerEnv()): Promise<void> {
  const res = await fetch(`${env.baseUrl}/internal/synthetics/reset-new-caregivers`, {
    method: "POST",
    headers: headers(env),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`synthetics reset failed: ${res.status} ${body.slice(0, 300)}`);
  }
}
