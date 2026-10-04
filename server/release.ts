/**
 * Which build is running. script/build.ts stamps the commit SHA into the bundle
 * (process.env.AUXEL_BUILD_SHA via esbuild define); running from source reports "dev".
 * /health exposes it so a deploy or rollback can be verified against the expected release.
 */
export function releaseId(): string {
  return process.env.AUXEL_BUILD_SHA?.trim() || "dev";
}

export function healthBody(): { status: "ok"; release: string } {
  return { status: "ok", release: releaseId() };
}
