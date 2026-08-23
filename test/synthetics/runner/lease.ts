import type { SyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import type { SyntheticPersona } from "../../../shared/synthetics/scenario";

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

export async function leaseAccount(
  env: SyntheticsRunnerEnv,
  persona: SyntheticPersona,
): Promise<Lease> {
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
