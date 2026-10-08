#!/usr/bin/env bash
# Installs promtool into the current directory from the Prometheus linux-amd64 release tarball, only
# if the tarball matches the SHA-256 the caller pins (PROMETHEUS_SHA256). The checksum is never read
# from the release: sha256sums.txt is published next to the tarball, so whoever could replace one
# could replace both.
#
# Env: PROMETHEUS_VERSION and PROMETHEUS_SHA256 (both required).
set -euo pipefail

: "${PROMETHEUS_VERSION:?set PROMETHEUS_VERSION}"
: "${PROMETHEUS_SHA256:?set PROMETHEUS_SHA256 to the sha256 of the linux-amd64 tarball}"

name="prometheus-${PROMETHEUS_VERSION}.linux-amd64"
tarball="${name}.tar.gz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl -sSfL -o "$tmp/$tarball" \
  "https://github.com/prometheus/prometheus/releases/download/v${PROMETHEUS_VERSION}/${tarball}"

if command -v sha256sum >/dev/null; then
  actual="$(sha256sum "$tmp/$tarball" | cut -d' ' -f1)"
else
  actual="$(shasum -a 256 "$tmp/$tarball" | cut -d' ' -f1)"
fi
if [ "$actual" != "$PROMETHEUS_SHA256" ]; then
  echo "promtool: checksum mismatch for $tarball (pinned $PROMETHEUS_SHA256, downloaded $actual)" >&2
  exit 1
fi

tar xzf "$tmp/$tarball" -C "$tmp" "${name}/promtool"
mv "$tmp/${name}/promtool" ./promtool
echo "promtool ${PROMETHEUS_VERSION} installed (sha256 ${actual})"
