/**
 * Prints the release manifest for the current environment (S3-1; docs/v1_intel §13).
 * Server flags come from process.env as given. Client flags come from the same env's VITE_* values,
 * read as a production build reads them when the deployment is production (NODE_ENV or AUXEL_ENV) (that's what `vite build` embeds).
 *
 *   npm run release:manifest                                          # print
 *   npm run release:manifest -- --expect release/v1.0.features.json   # exit 1 on any difference
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import { buildReleaseManifest, compareWithExpected } from "../shared/releaseManifest";
import { isProductionEnv } from "../shared/service-auth/policy";

function currentCommit(): string {
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function readExpected(file: string): Record<string, boolean> {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(parsed)
      .filter(([key]) => !key.startsWith("$"))
      .map(([key, value]) => {
        if (typeof value !== "boolean") throw new Error(`${file}: "${key}" must be true or false`);
        return [key, value];
      }),
  );
}

const expectIndex = process.argv.indexOf("--expect");
const expectFile = expectIndex >= 0 ? process.argv[expectIndex + 1] : undefined;

const manifest = buildReleaseManifest({
  commit: currentCommit(),
  generatedAt: new Date().toISOString(),
  serverEnv: process.env,
  // D-12: a deployment marked production by NODE_ENV or AUXEL_ENV ships a production client build (vite build).
  clientEnv: { ...process.env, PROD: isProductionEnv(process.env) },
});
console.log(JSON.stringify(manifest, null, 2));

if (expectFile) {
  const problems = compareWithExpected(manifest, readExpected(expectFile));
  if (problems.length > 0) {
    console.error(`release-manifest: ${problems.length} problem(s) against ${expectFile}:`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.error(`release-manifest: matches ${expectFile}`);
}
