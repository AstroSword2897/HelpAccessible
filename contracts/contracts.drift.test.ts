/**
 * Contract drift guard: committed JSON under contracts/ must match regenerate.
 * Run: npm run contracts:check
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildContractArtifacts,
  serializeContract,
} from "../scripts/generate-contracts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

describe("contracts drift", () => {
  it("committed JSON Schema matches Zod regenerate", () => {
    const generated = buildContractArtifacts();
    expect(generated.length).toBeGreaterThan(0);

    for (const file of generated) {
      const abs = path.join(root, file.relPath);
      expect(fs.existsSync(abs), `missing ${file.relPath} — run npm run contracts:generate`).toBe(
        true,
      );
      const onDisk = fs.readFileSync(abs, "utf8");
      const expected = serializeContract(file.contents);
      expect(onDisk, `drift in ${file.relPath} — run npm run contracts:generate`).toBe(
        expected,
      );
    }
  });
});
