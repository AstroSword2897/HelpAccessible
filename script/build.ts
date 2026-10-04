import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile } from "fs/promises";
import { execSync } from "child_process";

/** Commit this bundle is built from, served by /health (server/release.ts). "-dirty" marks uncommitted changes. */
function buildSha(): string {
  if (process.env.AUXEL_BUILD_SHA?.trim()) return process.env.AUXEL_BUILD_SHA.trim();
  try {
    const sha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
    const dirty = execSync("git status --porcelain --untracked-files=no", { encoding: "utf8" }).trim() !== "";
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    console.warn(
      'build: cannot determine the commit (no AUXEL_BUILD_SHA and no git): /health will report release "unknown". ' +
        "In Docker pass --build-arg AUXEL_BUILD_SHA=$(git rev-parse HEAD).",
    );
    return "unknown";
  }
}

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@google/generative-ai",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "pg",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  console.log("building client...");
  await viteBuild();

  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  const common = {
    platform: "node" as const,
    bundle: true,
    format: "cjs" as const,
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.AUXEL_BUILD_SHA": JSON.stringify(buildSha()),
    },
    minify: true,
    external: externals,
    logLevel: "info" as const,
  };

  await esbuild({
    ...common,
    entryPoints: ["server/index.ts"],
    outfile: "dist/index.cjs",
  });

  console.log("building instrumentation preload...");
  await esbuild({
    ...common,
    entryPoints: ["server/instrumentation.ts"],
    outfile: "dist/instrumentation.cjs",
  });
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
