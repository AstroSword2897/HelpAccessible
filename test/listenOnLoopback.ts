import type { Server } from "node:http";

/**
 * Listen on 127.0.0.1 on a free port and wait until the socket is bound. `app.listen(0)` binds every interface
 * (IPv6 "::"), while tests connect to 127.0.0.1: on macOS another test's server can hold 127.0.0.1 on the same port
 * at the same time and receive the request (seen as a TLS alert in a full parallel run).
 */
export function listenOnLoopback(app: { listen(port: number, host: string, cb: () => void): Server }): Promise<Server> {
  return new Promise((resolve, reject) => {
    const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
    srv.once("error", reject);
  });
}
