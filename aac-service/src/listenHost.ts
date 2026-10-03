/**
 * Interface to bind. Loopback by default so a bare local run is never reachable off-host; the
 * container image sets LISTEN_HOST=0.0.0.0 because Docker port publishing (and the monolith on
 * the compose network) cannot reach a process bound to the container's own loopback.
 */
export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.LISTEN_HOST?.trim();
  return raw ? raw : "127.0.0.1";
}
