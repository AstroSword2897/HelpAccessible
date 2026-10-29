#!/usr/bin/env bash
# Installs otelcol-contrib into the current directory from the linux-amd64 release tarball, only if the tarball
# matches the SHA-256 the caller pins (OTELCOL_SHA256). The checksum is never read from the release, for the same
# reason as scripts/ci-install-promtool.sh: whoever could replace the tarball could replace its checksum file.
#
# Env: OTELCOL_VERSION and OTELCOL_SHA256 (both required).
set -euo pipefail

: "${OTELCOL_VERSION:?set OTELCOL_VERSION}"
: "${OTELCOL_SHA256:?set OTELCOL_SHA256 to the sha256 of the linux_amd64 tarball}"

tarball="otelcol-contrib_${OTELCOL_VERSION}_linux_amd64.tar.gz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl -sSfL -o "$tmp/$tarball" \
  "https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${OTELCOL_VERSION}/${tarball}"

if command -v sha256sum >/dev/null; then
  actual="$(sha256sum "$tmp/$tarball" | cut -d' ' -f1)"
else
  actual="$(shasum -a 256 "$tmp/$tarball" | cut -d' ' -f1)"
fi
if [ "$actual" != "$OTELCOL_SHA256" ]; then
  echo "otelcol: checksum mismatch for $tarball (pinned $OTELCOL_SHA256, downloaded $actual)" >&2
  exit 1
fi

tar -xzf "$tmp/$tarball" -C "$tmp" otelcol-contrib
mv "$tmp/otelcol-contrib" ./otelcol-contrib
chmod +x ./otelcol-contrib
./otelcol-contrib --version
