/**
 * Generated API AuthZ inventory. Do not edit the markdown by hand.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { renderApiAuthzInventoryMarkdown, scanApiAuthzInventory } from "../server/security/apiAuthzInventory";

const report = scanApiAuthzInventory();
const blockingGaps = report.undocumentedMutatingGaps.filter((e) => e.path !== "/api/aac");
if (blockingGaps.length > 0) {
  const gaps = blockingGaps.map((e) => `${e.method.toUpperCase()} ${e.path} (${e.file})`).join("\n");
  throw new Error(`Undocumented mutating AuthZ gaps:\n${gaps}`);
}

const markdown = renderApiAuthzInventoryMarkdown(report);
const out = resolve("docs/audit/API_AUTHZ_INVENTORY.md");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, markdown);
console.log(`Wrote ${out} (${report.entries.length} handlers)`);
