/**
 * B4-T: in production, every route that carries child data or a credential uses verified TLS; same-machine
 * sidecars and local drills are explicit, bounded exceptions; shared secrets are never reused across services.
 */
import { describe, expect, it } from "vitest";
import {
  AAC_SERVICE_ROUTES,
  AUTH_SERVICE_ROUTES,
  evaluateTransportPolicy,
  MONOLITH_ROUTES,
  TransportPolicyError,
} from "./transportPolicy";

const SECRET = "fixture-route-secret-123";
const run = (env: Record<string, string>, production = true, routes = MONOLITH_ROUTES) =>
  evaluateTransportPolicy({ production, env, routes });
function refusal(env: Record<string, string>, routes = MONOLITH_ROUTES): TransportPolicyError {
  try {
    run(env, true, routes);
  } catch (err) {
    expect(err).toBeInstanceOf(TransportPolicyError);
    return err as TransportPolicyError;
  }
  throw new Error("expected the transport policy to refuse");
}

describe("transport policy (B4-T)", () => {
  it("does nothing outside production", () => {
    expect(run({ AAC_SERVICE_URL: "http://aac.internal:4002", NODE_TLS_REJECT_UNAUTHORIZED: "0" }, false)).toEqual([]);
  });

  it("accepts verified TLS on every route", () => {
    expect(
      run({
        REDIS_URL: `rediss://:${SECRET}@cache.internal:6380`,
        AUTH_SERVICE_URL: "https://auth.internal",
        AAC_SERVICE_URL: "https://aac.internal",
        ASSESSMENT_SERVICE_URL: "https://assessment.internal",
        VOICE_TTS_SERVICE_URL: "https://voice.internal",
        OBJECT_STORE_ENDPOINT: "https://s3.example",
        OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.example",
        MAILGUN_API_BASE_URL: "https://api.eu.mailgun.net",
        SMTP_URL: `smtps://user:${SECRET}@smtp.example:465`,
      }),
    ).toEqual([]);
  });

  it.each([
    ["REDIS_URL", `redis://:${SECRET}@cache.internal:6379`],
    ["AUTH_SERVICE_URL", "http://auth.internal:4001"],
    ["AAC_SERVICE_URL", "http://aac.internal:4002"],
    ["VOICE_TTS_SERVICE_URL", "http://voice.internal:8000"],
    ["OBJECT_STORE_ENDPOINT", "http://minio.internal:9000"],
    ["SMTP_URL", `smtp://user:${SECRET}@smtp.example:587`],
  ])("refuses an unencrypted remote route: %s", (name, url) => {
    const err = refusal({ [name]: url });
    expect(err.message).toContain(name);
    expect(err.message).not.toContain(SECRET);
    expect(err.message).not.toMatch(/internal|example/);
  });

  it.each([["AAC_SERVICE_URL", "ftp://aac.internal"], ["REDIS_URL", "https://cache.internal"], ["SMTP_URL", "not a url"]])(
    "refuses an unsupported scheme or unreadable URL: %s",
    (name, url) => {
      expect(refusal({ [name]: url }).message).toContain(name);
    },
  );

  it("refuses NODE_TLS_REJECT_UNAUTHORIZED=0", () => {
    expect(refusal({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }).message).toMatch(/NODE_TLS_REJECT_UNAUTHORIZED/);
  });

  describe("same-machine exceptions", () => {
    it("are not assumed: a loopback sidecar over http is refused without an opt-in", () => {
      expect(refusal({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318" }).message).toMatch(/local-proxy/);
    });

    it("TRANSPORT_TLS_POLICY=local-proxy allows a loopback sidecar, even when deployed, and reports it", () => {
      expect(
        run({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318", TRANSPORT_TLS_POLICY: "local-proxy", AUXEL_ENV: "production" }),
      ).toEqual([{ route: "telemetry", mode: "local-proxy", target: "loopback" }]);
    });

    it("local-proxy never excuses a remote route", () => {
      expect(refusal({ AAC_SERVICE_URL: "http://aac.internal:4002", TRANSPORT_TLS_POLICY: "local-proxy" }).message).toContain("AAC_SERVICE_URL");
    });

    it("allow-plaintext allows local drill routes when no marker names a deployment", () => {
      expect(run({ REDIS_URL: "redis://127.0.0.1:6379", TRANSPORT_TLS_POLICY: "allow-plaintext" })).toEqual([
        { route: "redis", mode: "allow-plaintext", target: "loopback" },
      ]);
    });

    it.each([["AUXEL_ENV", "production"], ["DEPLOYMENT_ENVIRONMENT", "staging"]])("allow-plaintext is refused when %s=%s", (name, value) => {
      expect(refusal({ REDIS_URL: "redis://127.0.0.1:6379", TRANSPORT_TLS_POLICY: "allow-plaintext", [name]: value }).message).toMatch(
        /marked as a deployment/,
      );
    });

    it("allow-plaintext never reaches a host off this machine", () => {
      expect(refusal({ REDIS_URL: "redis://host.docker.internal:6379", TRANSPORT_TLS_POLICY: "allow-plaintext" }).message).toContain("REDIS_URL");
    });
  });

  describe("shared secrets", () => {
    it("refuses one value used as two services' secrets, naming the variables and never the value", () => {
      const err = refusal({ AAC_SERVICE_TOKEN: SECRET, VOICE_SERVICE_TOKEN: SECRET });
      expect(err.message).toMatch(/AAC_SERVICE_TOKEN and VOICE_SERVICE_TOKEN/);
      expect(err.message).not.toContain(SECRET);
    });

    it("accepts distinct secrets", () => {
      expect(run({ AAC_SERVICE_TOKEN: `${SECRET}-aac`, VOICE_SERVICE_TOKEN: `${SECRET}-voice`, OPERATOR_API_TOKEN: `${SECRET}-op` })).toEqual([]);
    });
  });

  it("each service checks its own routes: auth-service Redis, aac-service inference", () => {
    expect(refusal({ REDIS_URL: "redis://cache.internal:6379" }, AUTH_SERVICE_ROUTES).message).toContain("REDIS_URL");
    expect(refusal({ INFERENCE_SERVICE_URL: "http://inference.internal:8001" }, AAC_SERVICE_ROUTES).message).toContain("INFERENCE_SERVICE_URL");
    expect(run({ INFERENCE_SERVICE_URL: "https://inference.internal" }, true, AAC_SERVICE_ROUTES)).toEqual([]);
  });
});
