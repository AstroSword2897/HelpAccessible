/**
 * SYN-2 (plan 1.3b): a minimal SMTP catcher for local and CI synthetic runs. It accepts every message on loopback and
 * writes it to `<dir>/<time>-<n>.eml` with an `X-Sink-Rcpt` header per recipient, so the code reader
 * (test/synthetics/actions/readOtp.ts) can find a verification code without a real mailbox.
 *
 * Test tooling only: never part of the app. Point the app at it with SMTP_URL=smtp://127.0.0.1:<port> (development;
 * production requires STARTTLS and refuses this, B4-T).
 *
 * Usage: npx tsx test/synthetics/support/smtpSink.ts --port 2525 --dir /tmp/auxel-mail
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_MESSAGE_BYTES = 1024 * 1024;

export type SmtpSink = { port: number; dir: string; close: () => Promise<void> };

function handle(socket: Socket, dir: string, nextId: () => number): void {
  let buffer = "";
  let inData = false;
  let rcpt: string[] = [];
  const reply = (line: string): void => {
    socket.write(`${line}\r\n`);
  };
  reply("220 auxel-smtp-sink");

  const onLine = (line: string): void => {
    const verb = line.slice(0, 4).toUpperCase();
    if (verb === "EHLO" || verb === "HELO") return reply("250 auxel-smtp-sink");
    if (verb === "MAIL") {
      rcpt = [];
      return reply("250 OK");
    }
    if (verb === "RCPT") {
      const m = /<([^>]*)>/.exec(line);
      if (m) rcpt.push(m[1].toLowerCase());
      return reply("250 OK");
    }
    if (verb === "DATA") {
      inData = true;
      return reply("354 End data with <CR><LF>.<CR><LF>");
    }
    if (verb === "RSET") {
      rcpt = [];
      return reply("250 OK");
    }
    if (verb === "NOOP") return reply("250 OK");
    if (verb === "QUIT") {
      reply("221 Bye");
      socket.end();
      return;
    }
    reply("502 Command not implemented");
  };

  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    if (buffer.length > MAX_MESSAGE_BYTES) {
      reply("552 Message too large");
      socket.destroy();
      return;
    }
    for (;;) {
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        const body = buffer.slice(0, end).replace(/^\.\./gm, ".");
        buffer = buffer.slice(end + 5);
        inData = false;
        const headers = rcpt.map((r) => `X-Sink-Rcpt: ${r}`).join("\r\n");
        writeFileSync(path.join(dir, `${Date.now()}-${nextId()}.eml`), `${headers}\r\n${body}\r\n`, { mode: 0o600 });
        reply("250 OK: queued");
        continue;
      }
      const eol = buffer.indexOf("\r\n");
      if (eol < 0) return;
      const line = buffer.slice(0, eol);
      buffer = buffer.slice(eol + 2);
      onLine(line);
    }
  });
  socket.on("error", () => socket.destroy());
}

export function startSmtpSink(opts: { dir: string; port?: number }): Promise<SmtpSink> {
  mkdirSync(opts.dir, { recursive: true, mode: 0o700 });
  let n = 0;
  const server: Server = createServer((socket) => handle(socket, opts.dir, () => ++n));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, dir: opts.dir, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const dir = arg("--dir");
  if (!dir) {
    console.error("usage: smtpSink.ts --dir <directory> [--port <port>]");
    process.exit(2);
  }
  startSmtpSink({ dir, port: Number(arg("--port") ?? 2525) }).then((sink) => {
    console.log(`smtp sink listening on 127.0.0.1:${sink.port}, writing to ${sink.dir}`);
  });
}
