# Runs the real Linux app on a hidden X11 screen with an old-style tray, a
# made-up drive, and clicks. Usage: panel.sh <folder with cloud-drive-x and cdx> <folder for pictures>
set -u; BAD=0; no() { echo "FAIL $*"; BAD=1; }; B=$1; O=$2; mkdir -p "$O"; export DISPLAY=:7 HOME=/tmp/cdx-panel; export CDX_HOME=$HOME/.config/cdx CDX_DEV=1 LIBGL_ALWAYS_SOFTWARE=1 NO_AT_BRIDGE=1
mkdir -p $HOME /tmp/cloud; export XDG_RUNTIME_DIR=/tmp/cdx-panel-run; mkdir -m 700 -p $XDG_RUNTIME_DIR
Xvfb :7 -screen 0 1280x800x24 >/dev/null 2>&1 & sleep 1; openbox >/dev/null 2>&1 &
[ "${TRAY:-1}" = 1 ] && { stalonetray --geometry 1x1-20+4 --icon-size 22 --background '#222222' --window-type dock --window-strut top >/dev/null 2>&1 & }
xmessage -geometry 200x100+100+300 other >/dev/null 2>&1 & # openbox gives no focus on an empty desktop
sleep 1; $B/cdx login local --name d --root /tmp/cloud | head -1
$B/cloud-drive-x --hidden >$O/app.log 2>&1 & A=$!
n() { pgrep -fc "^$B/cloud-drive-x --panel"; }
for i in $(seq 80); do sleep .5; I=$(xdotool search --class stalonetray 2>/dev/null | head -1); T=$(xwininfo -root -tree | grep -E '"(cloud-drive-x|Cloud-Drive-X)".*(22x22|24x24)' | head -1); [ -n "$T" ] && break; done
echo "icon: $T"; echo "panel processes: $(n)"
vis() { xdotool search --onlyvisible --name "$1" 2>/dev/null | head -1; }
click() { xdotool mousemove 1249 15 click ${1:-1}; sleep ${2:-1.5}; }
click; P=$(vis 'Cloud-Drive-X activity'); [ -n "$P" ] && echo "ok opens $(xdotool getwindowgeometry $P | tail -2 | tr '\n' ' ')" || no "no panel"
import -window root $O/panel1.png
# The window can be open and still show nothing, so look at the picture itself.
drawn() { local g; eval "$(xdotool getwindowgeometry --shell "$(vis 'Cloud-Drive-X activity')")"; g=$(convert "$1" -crop 360x460+$X+$Y +repage -fuzz 2% -fill black +opaque '#fafafa' -fill white -opaque '#fafafa' -format '%[fx:int(100*mean)]' info:); 
  local t; t=$(convert "$1" -crop 360x420+$X+$((Y+20)) +repage -colorspace gray -threshold 55% -negate -format '%[fx:int(w*h*mean)]' info:) # the writing on it
  [ "${g:-0}" -ge 60 ] && [ "${t:-0}" -ge 400 ] && echo "ok $2 is drawn ($g% background, $t points of writing)" || no "$2 is not drawn: $g% background, $t points of writing"; }
drawn $O/panel1.png "the panel"; sleep 3; import -window root $O/panel1b.png; drawn $O/panel1b.png "the panel after some changes"
click 1 .8; [ -z "$(vis 'Cloud-Drive-X activity')" ] && echo "ok second click closes" || no "still open"
click 3; [ -n "$(vis 'Cloud-Drive-X activity')" ] && echo "ok right click opens" || no "right click"
click 1 .8; click
echo "focus: $(xdotool getwindowname "$(xdotool getwindowfocus)" 2>/dev/null)"; xdotool key Escape; sleep .8; [ -z "$(vis 'Cloud-Drive-X activity')" ] && echo "ok Escape closes" || no "Escape"
X=914; Y=54
click
xdotool mousemove 150 330 click 1; sleep 1; [ -z "$(vis 'Cloud-Drive-X activity')" ] && echo "ok a click elsewhere closes" || no "stays open after a click elsewhere"
click; xdotool mousemove $((X+180)) $((Y+415)) click 1; sleep 2; W=$(vis '^Cloud-Drive-X$'); [ -n "$W" ] && echo "ok Open app" || no "Open app"; import -window root $O/panel2.png
pkill -f "^$B/cloud-drive-x --panel"; sleep 1; for i in $(seq 20); do [ "$(n)" = 1 ] && break; sleep .5; done; [ "$(n)" = 1 ] && echo "ok comes back after a crash" || no "gone after a crash"
for i in $(seq 30); do xwininfo -root -tree | grep -qE '"(cloud-drive-x|Cloud-Drive-X)".*(22x22|24x24)' && break; sleep .5; done; sleep 1
click; import -window root $O/panel3.png; xdotool mousemove $((X+337)) $((Y+24)) click 1; sleep .8; import -window root $O/panel4.png; xdotool key Up; sleep .3; xdotool key Return; sleep 2 # Quit is last in the menu
kill -0 $A 2>/dev/null && no "Quit" || echo "ok Quit"; [ "$(n)" = 0 ] && echo "ok nothing left" || no "left running"; grep -v 'libEGL\|MESA\|dconf' $O/app.log | tail -5
exit $BAD
