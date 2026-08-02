import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../log", () => ({
  logger: {
    error: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("../../observability/metrics", () => ({
  recordAuthDualWriteAttempt: vi.fn(),
}));

import { recordAuthDualWriteAttempt } from "../../observability/metrics";
import {
  isAuthDualWriteEnabled,
  shadowDelete,
  shadowInsert,
  shadowUpdate,
  withAuthShadow,
} from "./authDualWrite";

describe("authDualWrite", () => {
  beforeEach(() => {
    delete process.env.AUTH_SCHEMA_DUAL_WRITE;
  });

  afterEach(() => {
    delete process.env.AUTH_SCHEMA_DUAL_WRITE;
    vi.clearAllMocks();
  });

  it("isAuthDualWriteEnabled is false by default", () => {
    expect(isAuthDualWriteEnabled()).toBe(false);
  });

  it("isAuthDualWriteEnabled accepts true/1/on", () => {
    process.env.AUTH_SCHEMA_DUAL_WRITE = "true";
    expect(isAuthDualWriteEnabled()).toBe(true);
    process.env.AUTH_SCHEMA_DUAL_WRITE = "1";
    expect(isAuthDualWriteEnabled()).toBe(true);
  });

  it("withAuthShadow no-ops when disabled", async () => {
    const fn = vi.fn(async () => {});
    await withAuthShadow("users", "insert", fn);
    expect(fn).not.toHaveBeenCalled();
    expect(recordAuthDualWriteAttempt).not.toHaveBeenCalled();
  });

  it("withAuthShadow runs and records success when enabled", async () => {
    process.env.AUTH_SCHEMA_DUAL_WRITE = "true";
    const fn = vi.fn(async () => {});
    await withAuthShadow("users", "insert", fn);
    expect(fn).toHaveBeenCalledOnce();
    expect(recordAuthDualWriteAttempt).toHaveBeenCalledWith({
      table: "users",
      operation: "insert",
      status: "success",
    });
  });

  it("withAuthShadow fail-closed: records failure and rethrows", async () => {
    process.env.AUTH_SCHEMA_DUAL_WRITE = "true";
    await expect(
      withAuthShadow("sessions", "delete", async () => {
        throw new Error("shadow boom");
      }),
    ).rejects.toThrow("shadow boom");
    expect(recordAuthDualWriteAttempt).toHaveBeenCalledWith({
      table: "sessions",
      operation: "delete",
      status: "failure",
    });
  });

  it("shadowInsert/Update/Delete call tx when enabled", async () => {
    process.env.AUTH_SCHEMA_DUAL_WRITE = "true";
    const values = vi.fn(async () => undefined);
    const setWhere = vi.fn(async () => undefined);
    const set = vi.fn(() => ({ where: setWhere }));
    const delWhere = vi.fn(async () => undefined);
    const tx = {
      insert: vi.fn(() => ({ values })),
      update: vi.fn(() => ({ set })),
      delete: vi.fn(() => ({ where: delWhere })),
    };
    const table = {} as never;

    await shadowInsert(tx, "users", table, { id: 1 });
    expect(tx.insert).toHaveBeenCalledWith(table);
    expect(values).toHaveBeenCalledWith({ id: 1 });

    await shadowUpdate(tx, "users", table, { name: "x" }, undefined);
    expect(tx.update).toHaveBeenCalledWith(table);
    expect(set).toHaveBeenCalledWith({ name: "x" });

    await shadowDelete(tx, "sessions", table, undefined);
    expect(tx.delete).toHaveBeenCalledWith(table);
    expect(delWhere).toHaveBeenCalled();
  });

  it("shadow helpers no-op when disabled", async () => {
    const tx = {
      insert: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    await shadowInsert(tx, "users", {} as never, { id: 1 });
    await shadowUpdate(tx, "users", {} as never, {}, undefined);
    await shadowDelete(tx, "users", {} as never, undefined);
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });
});
