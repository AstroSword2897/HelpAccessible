import type { SyntheticSchedule } from "./scenario";

export type SyntheticsRunnerEnv = {
  baseUrl: string;
  sharedSecret: string;
  password: string;
  /** The PIN the server provisions synthetic accounts with (server: SYNTHETICS_CAREGIVER_PIN). */
  caregiverPin: string;
  otelEndpoint: string;
  otelServiceName: string;
  schedule?: SyntheticSchedule;
};

const SCHEDULES = new Set<SyntheticSchedule>(["every_15m", "hourly", "nightly", "on_deploy"]);

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required to run synthetics`);
  }
  return value;
}

function requirePin(name: string): string {
  const value = requireEnv(name);
  if (!/^\d{4,6}$/.test(value)) throw new Error(`${name} must be 4–6 digits`);
  return value;
}

export function loadSyntheticsRunnerEnv(): SyntheticsRunnerEnv {
  const scheduleRaw = process.env.SYNTHETICS_SCHEDULE?.trim();
  const schedule = scheduleRaw && SCHEDULES.has(scheduleRaw as SyntheticSchedule)
    ? (scheduleRaw as SyntheticSchedule)
    : undefined;

  return {
    baseUrl: requireEnv("SYNTHETICS_BASE_URL").replace(/\/$/, ""),
    sharedSecret: requireEnv("SYNTHETICS_SHARED_SECRET"),
    password: requireEnv("SYNTHETICS_PASSWORD"),
    caregiverPin: requirePin("SYNTHETICS_CAREGIVER_PIN"),
    otelEndpoint: requireEnv("OTEL_EXPORTER_OTLP_ENDPOINT").replace(/\/$/, ""),
    otelServiceName: process.env.OTEL_SERVICE_NAME?.trim() || "auxel-synthetics",
    schedule,
  };
}
