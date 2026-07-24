import { describe, expect, it } from "vitest";
import {
  hashPassword,
  hashPasswordScryptLegacy,
  isLegacyScryptPasswordHash,
  needsPasswordRehash,
  verifyPassword,
} from "./password";
import { MemoryStorage, resetStorageForTests } from "../storage";

describe("password hashing", () => {
  it("hashes with argon2id and verifies", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash.startsWith("$argon2")).toBe(true);
    expect(isLegacyScryptPasswordHash(hash)).toBe(false);
    expect(needsPasswordRehash(hash)).toBe(false);
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("detects and verifies legacy scrypt hashes", async () => {
    const legacy = hashPasswordScryptLegacy("legacy-pass-Word1!");
    expect(isLegacyScryptPasswordHash(legacy)).toBe(true);
    expect(needsPasswordRehash(legacy)).toBe(true);
    expect(await verifyPassword("legacy-pass-Word1!", legacy)).toBe(true);
    expect(await verifyPassword("nope", legacy)).toBe(false);
  });

  it("rejects malformed legacy-looking strings", () => {
    expect(isLegacyScryptPasswordHash("not.hex!")).toBe(false);
    expect(isLegacyScryptPasswordHash("abc")).toBe(false);
    expect(isLegacyScryptPasswordHash("$argon2id$v=19$m=65536,t=3,p=1$x")).toBe(false);
  });
});

describe("password rehash on storage login path", () => {
  it("upgrades legacy scrypt hash to argon2 after successful verify", async () => {
    resetStorageForTests();
    const storage = new MemoryStorage();
    const password = "MigrateMe123!ab";
    const user = await storage.createUser({
      email: `rehash-${Date.now()}@example.com`,
      passwordHash: hashPasswordScryptLegacy(password),
      name: "Rehash User",
      role: "caregiver",
    });
    expect(isLegacyScryptPasswordHash(user.passwordHash)).toBe(true);
    expect(await verifyPassword(password, user.passwordHash)).toBe(true);

    const upgraded = await hashPassword(password);
    await storage.updateUser(user.id, { passwordHash: upgraded });
    const after = await storage.getUserById(user.id);
    expect(after?.passwordHash.startsWith("$argon2")).toBe(true);
    expect(await verifyPassword(password, after!.passwordHash)).toBe(true);
    expect(needsPasswordRehash(after!.passwordHash)).toBe(false);
  });
});
