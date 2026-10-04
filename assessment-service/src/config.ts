/** 4004: 4001 auth-service, 4002 aac-service and 4003 inference-service are taken. */
export const DEFAULT_PORT = 4004;

export function resolvePort(env: NodeJS.ProcessEnv = process.env): number {
  return parseInt(env.PORT || String(DEFAULT_PORT), 10);
}

/**
 * Interface to bind. Loopback by default so a bare local run is never reachable off-host; a
 * container sets LISTEN_HOST=0.0.0.0, which the service-token policy then requires a token for.
 */
export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.LISTEN_HOST?.trim();
  return raw ? raw : "127.0.0.1";
}
