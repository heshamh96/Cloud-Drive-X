#!/bin/sh
# Builds the Mac downloads for Apple and Intel chips, signed and checked by Apple.
# Usage: SIGN="Developer ID Application: ..." CDX_LDFLAGS="-X main.googleID=..." scripts/release-mac.sh <out folder>
# NOTARY is the name of a login saved with "xcrun notarytool store-credentials";
# without it the downloads are signed only.
set -eu
out=$(mkdir -p "$1" && cd "$1" && pwd)
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)
export SIGN APPLE_SIGNING_IDENTITY="$SIGN" CDX_LDFLAGS="-X main.version=$version $CDX_LDFLAGS"
# An Intel Node on an Apple chip would start Apple's tools in the wrong mode.
native=; [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && native="arch -arm64"
notarize() { [ -z "${NOTARY:-}" ] || xcrun notarytool submit "$1" --keychain-profile "$NOTARY" --no-s3-acceleration --wait --timeout 30m; }
for arch in arm64 x64; do
  case $arch in arm64) target=aarch64-apple-darwin mach=arm64 ;; *) target=x86_64-apple-darwin mach=x86_64 ;; esac
  sh scripts/build-finder.sh $target
  sh scripts/build-cdx.sh $target
  (cd src-tauri && $native cargo build --release --features tauri/custom-protocol --target $target)
  npx tauri bundle --target $target
  bundle=$PWD/src-tauri/target/$target/release/bundle app=$PWD/src-tauri/target/$target/release/bundle/macos/Cloud-Drive-X.app
  for f in MacOS/cloud-drive-x MacOS/cdx MacOS/cdx-files PlugIns/CdxFiles.appex/Contents/MacOS/CdxFiles; do
    [ "$(lipo -archs "$app/Contents/$f")" = $mach ] || { echo "$f is not for $mach" >&2; exit 1; }
    codesign -d --verbose=2 "$app/Contents/$f" 2>&1 | grep -q "flags=.*runtime" || { echo "$f is not hardened" >&2; exit 1; }
  done
  codesign --verify --deep --strict "$app"
  zip=$out/Cloud-Drive-X-$version-mac-$arch.zip
  ditto -c -k --keepParent "$app" "$zip"
  notarize "$zip"
  # The app carries Apple's answer, so it also opens without internet.
  if [ -n "${NOTARY:-}" ]; then xcrun stapler staple "$app"; ditto -c -k --keepParent "$app" "$zip"; fi
  # The same app as a disk image, for people who click to download.
  dmg=$out/Cloud-Drive-X-$version-mac-$arch.dmg
  rm -f "$dmg"
  $native uvx --from dmgbuild==2.0.0 dmgbuild -s scripts/dmg.py -D app="$app" Cloud-Drive-X "$dmg"
  codesign --timestamp -s "$SIGN" "$dmg"
  notarize "$dmg"
  [ -z "${NOTARY:-}" ] || xcrun stapler staple "$dmg"
  tool=$(mktemp -d); cp "$app/Contents/MacOS/cdx" LICENSE "$tool/"
  ditto -c -k "$tool" "$out/cdx-$version-mac-$arch.zip"
  notarize "$out/cdx-$version-mac-$arch.zip"
  # Finder must not find a second copy of the app on this Mac.
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$app" || true
  rm -rf "${bundle:?}" "${tool:?}"
done
ls -l "$out"
