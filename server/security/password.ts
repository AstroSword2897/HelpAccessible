/**
 * Argon2id password hashing — gold standard; resistant to GPU/ASIC attacks.
 * Falls back to scrypt only during the transition window when verifying
 * passwords hashed by the old system.
 */
import argon2 from "argon2";
import { scryptSync, timingSafeEqual } from "crypto";

const ARGON2_OPTIONS: argon2.Options & { raw: false } = {
  type: argon2.argon2id,
  memoryCost: 65536,   // 64 MiB
  timeCost: 3,
  parallelism: 1,
  raw: false,
};

const SCRYPT_SALT_LEN = 16;
const SCRYPT_KEY_LEN = 64;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/** Verifies against argon2 or the legacy scrypt format. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  // Argon2 hashes start with $argon2
  if (stored.startsWith("$argon2")) {
    return argon2.verify(stored, password, ARGON2_OPTIONS);
  }
  // Legacy scrypt: "<saltHex>.<hashHex>"
  const parts = stored.split(".");
  if (parts.length === 2) {
    try {
      const [saltHex, hashHex] = parts;
      const salt = Buffer.from(saltHex, "hex");
      const hash = scryptSync(password, salt, SCRYPT_KEY_LEN);
      const storedHash = Buffer.from(hashHex, "hex");
      return hash.length === storedHash.length && timingSafeEqual(hash, storedHash);
    } catch {
      return false;
    }
  }
  return false;
}
