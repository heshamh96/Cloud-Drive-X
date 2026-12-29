#!/bin/bash
# The installed Mac app at the worst moments: can any of them lose, damage or
# double a file? Every case has a made-up cloud of its own. OneDrive is played
# by cdx-cli's test/onedrive.py. Needs an app without real accounts.
#   test/safe.sh            all cases at the same time
X=/Applications/Cloud-Drive-X.app/Contents/MacOS/cdx; HERE=$(cd "$(dirname "$0")" && pwd); F=$HERE/../../cdx-cli/test/onedrive.py; B=/tmp/cdxsafe; CFG=$HOME/.config/cdx
OD="kill cut stop pause bad ext upkill upcut upedit unsent mute frozen"; LO="clash gone edit"
if [ $# = 0 ]; then
  "$X" --json status | grep -q '"email": *"[^"]*@' && ! "$X" --json status | grep -q 'safe-' && { echo "sign out of the real accounts first"; exit 1; }
  rm -rf $B; mkdir -p $B $CFG; : > $CFG/accounts.conf; chmod 600 $CFG/accounts.conf; A=; P=8970
  for k in $OD; do P=$((P + 1)); mkdir -p $B/$k/cloud; echo $P > $B/$k/port
    printf '[safe-%s]\ntype = onedrive\ntenant_url = http://127.0.0.1:%s\ntenant_api_version = v1.0\ndrive_id = D\ndrive_type = personal\nclient_id = x\nclient_secret = y\ntoken = {"access_token":"t","token_type":"Bearer","refresh_token":"r","expiry":"2099-01-01T00:00:00Z"}\n' $k $P >> $CFG/accounts.conf
    A="$A{\"name\":\"safe-$k\",\"provider\":\"onedrive\",\"email\":\"$k@example.com\",\"mountpoint\":\"$HOME/cdxsafe-$k\",\"cacheLimit\":0,\"autostart\":false,\"kept\":[],\"full\":true},"; done
  echo "{\"accounts\":[${A%,}]}" > $CFG/state.json
  for k in $LO; do mkdir -p $B/$k/cloud; CDX_DEV=1 "$X" login local --name safe-$k --root $B/$k/cloud --folder "$HOME/cdxsafe-$k" >/dev/null || echo "FAIL $k: login"; done
  bad=0; for k in $OD $LO; do [ $k = ext ] || { bash "$0" $k > $B/$k/log 2>&1 & eval "p_$k=$!"; }; done
  for k in $OD $LO; do [ $k = ext ] || { eval "wait \$p_$k" || bad=1; cat $B/$k/log; }; done
  bash "$0" ext || bad=1   # alone: it ends the part in Finder for every drive
  [ "$(grep -c root_folder_id $CFG/accounts.conf)" = 12 ] && echo "ok   twelve drives that start together keep their settings" || { echo "FAIL settings lost: $(grep -c root_folder_id $CFG/accounts.conf) of 12"; bad=1; }
  # the same sign-in again must not leave anything behind
  for k in $OD $LO; do "$X" logout safe-$k >/dev/null || { echo "FAIL $k: sign-out"; bad=1; }; done; ls "$HOME/Library/CloudStorage" | grep cdxsafe && bad=1; exit $bad
fi
K=$1 N=safe-$1 H=$B/$1 C=$B/$1/cloud D=$HOME/cdxsafe-$1; case $1 in clash|gone|edit) D=$HOME/cdx-cdxsafe-$1;; esac; R=ok; no() { echo "  $K: FAIL $*"; R=bad; }
want() { local n=$1 m=$2; shift 2; for i in $(seq $((m * 5))); do eval "$*" 2>/dev/null && return 0; sleep .2; done; no "$n"; return 1; }
serve() { SLOW=${SLOW:-.05} UPSLOW=.03 python3 $F $C "$(cat $H/port)" >> $H/srv.log 2>&1 & SRV=$!; for i in $(seq 40); do nc -z 127.0.0.1 "$(cat $H/port)" >/dev/null 2>&1 && return; sleep .1; done; }
sent() { awk '/^SENT/{n+=$4} END{printf "%d", n/1e6}' $H/srv.log; }
worker() { pgrep -f "/cdx serve $N\$"; }
st() { "$X" ls "$N:" | awk -v f="$1" '$NF==f{print $1}'; }
online() { [ "$(ls -lO "$1" | grep -c dataless)" = 1 ]; }
[ -f $H/port ] && { head -c 60000000 /dev/urandom > $C/big.bin; echo one > $C/note.txt; serve; }
case $K in clash|gone|edit) echo one > $C/note.txt;; esac
"$X" up $N >/dev/null || no up; want listed 20 '[ -e "$D/note.txt" ]'
MAX=61
fetch() { [ "$K" = bad ] && echo once > $C.bad; (cat "$D/big.bin" > $H/read.bin) & READ=$!; sleep 6; }   # as an app that opens the file
arrive() { "$X" download $N:big.bin >/dev/null; want "the file arrives" 60 '[ "$(st big.bin)" = local ]'; cmp $C/big.bin "$D/big.bin" || no "the file differs"; }
put() { head -c 30000000 /dev/urandom > $H/up.bin; cp $H/up.bin "$D/up.bin"; sleep 3; [ -e $C/up.bin ] && no "the upload was already over"; }
landed() { want "the upload arrives" 80 'cmp -s $H/up.bin $C/up.bin'; cmp $H/up.bin "$D/up.bin" || no "the copy here differs"; }
case $K in
kill) fetch; kill -9 $(worker) || no "not killed"; sleep 1; "$X" up $N >/dev/null || no "up again"; arrive; MAX=82;;
cut) fetch; kill $SRV; sleep 6; serve; arrive;;
stop) fetch; "$X" down $N >/dev/null; "$X" up $N >/dev/null || no "up again"; arrive;;
pause) fetch; for i in 1 2 3; do "$X" pause $N:big.bin >/dev/null || no pause; sleep 1; "$X" resume $N:big.bin >/dev/null || no resume; sleep 1; done; arrive;;
bad) fetch; arrive; MAX=121;;
ext) fetch; pkill -9 -x CdxFiles; sleep 1; arrive; MAX=82;;   # macOS itself ends the part in Finder now and then
upkill) put; kill -9 $(worker); sleep 1; "$X" up $N >/dev/null || no "up again"; landed;;
upcut) put; kill $SRV; sleep 6; cmp $H/up.bin "$D/up.bin" || no "the copy here changed"; serve; landed;;
upedit) put; head -c 20000000 /dev/urandom > $H/up.bin; cp $H/up.bin "$D/up.bin"; landed; sleep 5; cmp $H/up.bin $C/up.bin || no "an older version won";;
unsent) # a change that is not online yet must survive every way of making room
  cat "$D/note.txt" >/dev/null; kill $SRV; sleep 1; echo mine > "$D/note.txt"; echo new > "$D/only-here.txt"; sleep 2
  "$X" free $N: 2>&1 | tail -1; "$X" free $N:note.txt >/dev/null 2>&1; sleep 2
  online "$D/note.txt" && no "the changed file was freed"; grep -q mine "$D/note.txt" || no "the change is gone"; grep -q new "$D/only-here.txt" || no "the new file is gone"
  "$X" down $N >/dev/null || no "stop without the cloud"; "$X" up $N >/dev/null || no "start without the cloud"; grep -q mine "$D/note.txt" || no "the change is gone after a restart"; serve; want "the change goes online" 90 'grep -q mine $C/note.txt && grep -q new $C/only-here.txt';;
mute) # the cloud takes every question and says nothing: each button still answers
  cat "$D/note.txt" >/dev/null; want "note is here" 10 '[ "$(st note.txt)" = local ]'; fetch; touch $C.stall $C.mute; sleep 2
  quick() { local m=$1 b e; shift; b=$(perl -MTime::HiRes=time -e 'print time'); "$X" "$@" >/dev/null 2>$H/err || no "$*: $(head -1 $H/err)"; e=$(perl -MTime::HiRes=time -e "printf '%.1f', time - $b"); echo "     $1: $e s"; [ "${e%.*}" -lt "$m" ] || no "$1 took $e s"; }
  quick 2 status $N; quick 2 activity $N; quick 2 ls $N:; quick 3 pause $N:big.bin; quick 3 resume $N:big.bin; quick 3 keep $N:note.txt; quick 3 unkeep $N:note.txt; quick 12 free $N:note.txt
  quick 3 pause $N; quick 3 resume $N; quick 4 cancel $N:big.bin; quick 20 down $N; quick 10 up $N; quick 2 status $N; rm $C.mute $C.stall; arrive; MAX=121;;
frozen) # a drive that hangs for good is started again, and can be stopped
  fetch; kill -STOP $(worker); "$X" up $N >/dev/null || no "did not recover"; "$X" activity >/dev/null || no activity; kill -STOP $(worker); "$X" down $N >/dev/null || no "did not stop"; [ -z "$(worker)" ] || no "still there"; "$X" up $N >/dev/null || no "up again"; arrive; MAX=82;;
clash) # changed here and online at the same time: both versions stay
  cat "$D/note.txt" >/dev/null; "$X" down $N >/dev/null; echo here > "$D/note.txt"; sleep 1; echo online-version > $C/note.txt; "$X" up $N >/dev/null
  want "both versions stay" 60 'grep -rqx here $C && grep -rqx online-version $C'; ls $C | sed 's/^/     /'; want "both are in Finder" 40 'grep -rqx here "$D/" && grep -rqx online-version "$D/"';;
gone) # deleted online while it is changed here
  cat "$D/note.txt" >/dev/null; "$X" down $N >/dev/null; echo here > "$D/note.txt"; sleep 1; rm $C/note.txt; "$X" up $N >/dev/null; want "the change is not lost" 60 'grep -rqx here $C';;
edit) # the ways programs save: over it, through a second file, and many times in a row
  echo two > "$D/note.txt"; want "saved over" 20 'grep -qx two $C/note.txt'; echo three > "$D/.tmp-save"; mv "$D/.tmp-save" "$D/note.txt"; want "saved through a second file" 30 'grep -qx three $C/note.txt'
  for i in $(seq 40); do echo "v$i" > "$D/note.txt"; sleep .1; done; want "the last of 40 saves" 40 'grep -qx v40 $C/note.txt'; sleep 4; grep -qx v40 $C/note.txt || no "an older save came back"; [ "$(ls $C | wc -l)" -eq 1 ] || no "extra files: $(ls $C)";;
esac
case $K in kill|cut|stop|pause|bad|ext|mute|frozen) sleep .5; [ "$(sent)" -le $MAX ] || no "sent $(sent) MB of 60, at most $MAX"; echo "  $K: sent $(sent) MB of 60";; esac
grep -iE 'panic|fatal' $CFG/run/$N.log | head -3; [ $R = bad ] && tail -4 $CFG/run/$N.log | cut -c1-220
[ -n "${SRV:-}" ] && kill $SRV; [ $R = ok ] && echo "ok   $K"; [ $R = ok ]
