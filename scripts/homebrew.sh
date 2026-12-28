#!/bin/sh
# homebrew.sh <downloads folder> <version> <tap folder>: writes both Homebrew recipes
set -eu; o=$1 v=$2 t=$3; h() { shasum -a 256 "$o/$1" | cut -d' ' -f1; }; mkdir -p $t/Casks $t/Formula
R=https://github.com/heshamh96
cat > $t/Casks/cloud-drive-x.rb <<END
cask "cloud-drive-x" do
  arch arm: "arm64", intel: "x64"

  version "$v"
  sha256 arm:   "$(h Cloud-Drive-X-$v-mac-arm64.zip)",
         intel: "$(h Cloud-Drive-X-$v-mac-x64.zip)"

  url "$R/Cloud-Drive-X/releases/download/v#{version}/Cloud-Drive-X-#{version}-mac-#{arch}.zip"
  name "Cloud-Drive-X"
  desc "Google Drive and OneDrive in Finder, with files that download on demand"
  homepage "https://cdx.meta-thinking.net/"

  depends_on macos: :ventura

  app "Cloud-Drive-X.app"

  uninstall quit: "net.meta-thinking.cloud-drive-x"

  zap trash: [
    "~/.cache/cdx",
    "~/.config/cdx",
    "~/Library/Caches/net.meta-thinking.cloud-drive-x",
    "~/Library/Preferences/net.meta-thinking.cloud-drive-x.plist",
    "~/Library/WebKit/net.meta-thinking.cloud-drive-x",
  ]
end
END
cat > $t/Formula/cdx.rb <<END
class Cdx < Formula
  desc "Google Drive and OneDrive as folders, from the terminal"
  homepage "https://cdx.meta-thinking.net/"
  version "$v"
  license "GPL-3.0-only"

  on_macos do
    on_arm do
      url "$R/cdx-cli/releases/download/v$v/cdx-$v-mac-arm64.zip"
      sha256 "$(h cdx-$v-mac-arm64.zip)"
    end
    on_intel do
      url "$R/cdx-cli/releases/download/v$v/cdx-$v-mac-x64.zip"
      sha256 "$(h cdx-$v-mac-x64.zip)"
    end
  end
  on_linux do
    on_arm do
      url "$R/cdx-cli/releases/download/v$v/cdx-$v-linux-arm64.tar.gz"
      sha256 "$(h cdx-$v-linux-arm64.tar.gz)"
    end
    on_intel do
      url "$R/cdx-cli/releases/download/v$v/cdx-$v-linux-amd64.tar.gz"
      sha256 "$(h cdx-$v-linux-amd64.tar.gz)"
    end
  end

  def install
    bin.install "cdx"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/cdx --version")
  end
end
END
