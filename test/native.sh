#!/bin/bash
# Tests the drive under Locations with the app installed in /Applications.
# It uses a throwaway account, "cdxtest", whose cloud is a local folder.
X=${CDX:-/Applications/Cloud-Drive-X.app/Contents/MacOS/cdx}
BASE=$(mktemp -d); C=$BASE/cloud; D=$HOME/cdx-native-test; bad=0
wait_for() { for _ in $(seq $(($1 * 5))); do eval "$2" >/dev/null 2>&1 && return 0; sleep 0.2; done; return 1; }
check() { if wait_for "$2" "$3"; then echo "ok    $1"; else echo "FAIL  $1"; bad=1; fi; }
st() { "$X" ls "cdxtest:$1" | awk '{print $1}'; }
clean() { "$X" logout cdxtest >/dev/null 2>&1; rm -rf "$BASE"; }
"$X" status 2>/dev/null | grep -q '^cdxtest ' && { echo "sign out of cdxtest first"; exit 1; }
trap clean EXIT
mkdir -p "$C/docs/deep" "$C/many"; echo hello > "$C/hello.txt"; echo deep > "$C/docs/deep/d.txt"; echo in > "$C/docs/in.txt"; head -c 20000000 /dev/urandom > "$C/big.bin"
for i in $(seq 300); do echo $i > "$C/many/$i.txt"; done
CDX_DEV=1 "$X" login local --name cdxtest --root "$C" --folder "$D" >/dev/null || exit 1
"$X" up cdxtest || exit 1

check "is under Locations" 5 '[ -L "$D" ] && case "$(readlink "$D")" in */Library/CloudStorage/*) ;; *) false;; esac'
check "lists online files" 10 '[ -f "$D/hello.txt" ] && [ -d "$D/docs/deep" ]'
check "300 files in a folder" 15 '[ "$(ls "$D/many" | wc -l)" -eq 300 ]'
check "starts online only" 5 '[ "$(st big.bin)" = online ]'
check "opens a 20 MB file intact" 30 'cmp "$D/big.bin" "$C/big.bin"'
check "is then on this Mac" 15 '[ "$(st big.bin)" = local ]'
"$X" free cdxtest:big.bin
check "free up space: online copy stays" 10 '[ "$(st big.bin)" = online ] && [ -s "$C/big.bin" ] && ls -lO "$D/big.bin" | grep -q dataless'
check "comes back intact" 30 'cmp "$D/big.bin" "$C/big.bin"'

echo mine > "$D/new.txt"; check "new file uploads" 15 'grep -q mine "$C/new.txt"'
mkdir -p "$D/a/b/c"; echo x > "$D/a/b/c/ملف عربي + é & 100%.txt"
check "new folders and odd names upload" 20 'grep -q x "$C/a/b/c/ملف عربي + é & 100%.txt"'
echo edited > "$D/new.txt"; check "edit uploads" 15 'grep -q edited "$C/new.txt"'
mv "$D/new.txt" "$D/a/renamed.txt"; check "move and rename" 15 'grep -q edited "$C/a/renamed.txt" && [ ! -e "$C/new.txt" ]'
mv "$D/a" "$D/z"; check "rename a folder" 15 'grep -q edited "$C/z/renamed.txt" && [ ! -e "$C/a" ]'
rm "$D/z/renamed.txt"; check "delete goes online" 15 '[ ! -e "$C/z/renamed.txt" ]'
rm -r "$D/z"; check "delete a folder" 15 '[ ! -e "$C/z" ]'
mkdir -p "$C/bin/sub"; echo t1 > "$C/bin/online.txt"; echo t2 > "$C/bin/here.txt"; echo t3 > "$C/bin/sub/in.txt"
check "files to delete in Finder appear" 20 'grep -q t2 "$D/bin/here.txt" && [ -d "$D/bin/sub" ]'
for f in here.txt online.txt sub; do
  osascript -e "tell application \"Finder\" to delete (POSIX file \"$(readlink "$D")/bin/$f\" as alias)" >/dev/null; check "deleting $f in Finder deletes it online" 20 '[ ! -e "$D/bin/$f" ] && [ ! -e "$C/bin/$f" ]'
done
head -c 30000000 /dev/urandom > "$BASE/up.bin"; cp "$BASE/up.bin" "$D/up.bin"; check "30 MB upload intact" 30 'cmp "$BASE/up.bin" "$C/up.bin"'

echo online > "$C/docs/added.txt"; ls "$D/docs" >/dev/null; check "file added online appears" 20 'grep -q online "$D/docs/added.txt"'
echo "changed online" > "$C/docs/added.txt"; check "online edit appears" 20 'grep -q "changed online" "$D/docs/added.txt"'
rm "$C/docs/added.txt"; check "online delete appears" 20 '[ ! -e "$D/docs/added.txt" ]'

"$X" keep cdxtest:docs; check "always keep downloads by itself" 30 '[ "$(st docs/deep)" = local ]'
"$X" free cdxtest:docs/deep; check "free up space works inside a kept folder" 5 '[ "$(st docs/deep/d.txt)" = online ] && [ "$(st docs/in.txt)" = local ]'
sleep 8; check "and it does not come back by itself" 1 '[ "$(st docs/deep/d.txt)" = online ]'
"$X" keep cdxtest:docs; check "keeping it again downloads it again" 30 '[ "$(st docs/deep/d.txt)" = local ]'
echo later > "$C/docs/later.txt"; check "new files in a kept folder download" 40 '[ "$(st docs | sort -u)" = local ]'
mv "$D/docs" "$D/papers"; check "rename keeps the mark" 20 '"$X" ls cdxtest: | grep papers | grep -q kept'
echo bye > "$D/bye.txt"; check "a file to delete is online" 20 '[ -f "$C/bye.txt" ]'
"$X" delete --yes cdxtest:bye.txt >/dev/null; check "delete removes it online and in Finder" 20 '[ ! -e "$C/bye.txt" ] && [ ! -e "$D/bye.txt" ]'
"$X" free cdxtest:papers; check "free removes the mark" 15 '[ "$(st papers/deep)" = online ] && grep -q deep "$C/papers/deep/d.txt"'

"$X" down cdxtest; echo offline > "$D/offline.txt"; echo while-off > "$C/while.txt"; "$X" up cdxtest
check "changes made while stopped go up" 40 'grep -q offline "$C/offline.txt"'
check "and online ones come down" 30 'grep -q while-off "$D/while.txt"'
wait_for 30 '"$X" logout cdxtest' # it refuses while files are uploading
check "sign-out removes it, files stay online" 10 '[ ! -e "$D" ] && [ ! -L "$D" ] && [ -s "$C/hello.txt" ] && ! ls "$HOME/Library/CloudStorage" | grep -q cdx-native-test'

# macOS can know a drive that cdx never saw start, such as after a start that was cut off.
CDX_DEV=1 "$X" login local --name cdxtest --root "$C" --folder "$D" >/dev/null
"$(dirname "$X")/cdx-files" add cdxtest cdx-half-started >/dev/null
check "half-started drive is in Finder" 10 'ls "$HOME/Library/CloudStorage" | grep -q cdx-half-started'
"$X" logout cdxtest; check "sign-out removes that too" 10 '! ls "$HOME/Library/CloudStorage" | grep -q cdx-half-started'
exit $bad
