/**
 * TEST-1: under NODE_ENV=test every file's in-memory storage numbers users from 1, while sessions, rate limits and
 * the pipeline cache share one Redis. With the shared "auxel" prefix, a file revoking its user 1's sessions wiped
 * another file's live session. Each test file therefore gets a fresh prefix; a test that needs a particular one
 * stubs it for itself (vi.stubEnv).
 */
import { randomBytes } from "node:crypto";

export function newRedisPrefix(): string {
  return `auxel-test-${randomBytes(6).toString("hex")}`;
}
