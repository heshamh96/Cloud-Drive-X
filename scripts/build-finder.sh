#!/bin/sh
# Builds what puts drives into Finder: CdxFiles, the extension behind Locations,
# badges and right-click actions, and cdx-files, which registers drives.
# Needs only the command line tools. SIGN is a signing identity; macOS only
# runs CdxFiles from a real one, and "-" (local use) mounts drives instead.
set -eu
[ "$(uname)" = Darwin ] || exit 0
cd "$(dirname "$0")/../finder"
target=${1:-$(rustc -vV | sed -n 's/^host: //p')}
case $target in aarch64* | arm64*) arch=arm64 ;; *) arch=x86_64 ;; esac
SIGN=${SIGN:--}
[ "$SIGN" = - ] && opts= || opts=--timestamp
out=../src-tauri/finder
rm -rf "$out" && mkdir -p "$out"
# An Intel Node on an Apple chip would start Apple's tools in the wrong mode.
native=; [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && native="arch -arm64"
compile() { $native swiftc -O -swift-version 5 -target "$arch-apple-macos13.0" "$@"; }
sign() { codesign --force --options runtime $opts --sign "$SIGN" "$@"; }

app=$out/CdxFiles.appex; mkdir -p "$app/Contents/MacOS"; cp Info.plist "$app/Contents/"
# Finder remembers icons and menus by version, so each build needs its own.
version=$(sed -n 's/^version = "\(.*\)"/\1/p' ../src-tauri/Cargo.toml | head -1)
plutil -replace CFBundleShortVersionString -string "$version" "$app/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$(date -u +%Y%m%d.%H%M%S)" "$app/Contents/Info.plist"
compile -parse-as-library -application-extension -module-name CdxFiles -framework FileProvider \
  -Xlinker -e -Xlinker _NSExtensionMain CdxFiles.swift Socket.swift -o "$app/Contents/MacOS/CdxFiles"
sign --entitlements entitlements.plist "$app"
compile -framework FileProvider -framework ServiceManagement cdx-files.swift -o "$out/cdx-files"
sign -i net.meta-thinking.cloud-drive-x.files-tool --entitlements tool-entitlements.plist "$out/cdx-files"
echo "built $out"
