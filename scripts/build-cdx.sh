#!/bin/sh
# Builds the cdx engine that ships inside the app. CDX_SRC may point at a
# local checkout; otherwise the pinned version is fetched.
set -eu
cd "$(dirname "$0")/.."
target=${1:-$(rustc -vV | sed -n 's/^host: //p')}
case $target in aarch64-*) arch=arm64 ;; x86_64-*) arch=amd64 ;; *) echo "unsupported $target" >&2; exit 1 ;; esac
case $target in *darwin*) os=darwin ;; *linux*) os=linux ;; *) echo "unsupported $target" >&2; exit 1 ;; esac
src=${CDX_SRC:-../cdx-cli}
[ -f "$src/go.mod" ] || { echo "cdx source not found at $src; set CDX_SRC" >&2; exit 1; }
out="$PWD/src-tauri/binaries/cdx-$target"
cd "$src"
CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags "-s -w ${CDX_LDFLAGS:-}" -o "$out" .
echo "built $out"
