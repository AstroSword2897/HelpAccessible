/**
 * Client-safe event contracts (schemas + stream key helpers).
 * Do NOT import `./publish` or `./consume` from the browser — those use ioredis (server-only).
 */
export * from "./schemas";
export * from "./keys";
