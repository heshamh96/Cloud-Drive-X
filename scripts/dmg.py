# How the disk image looks: the app, an arrow, and the Applications folder.
app = defines["app"]  # noqa: F821 (dmgbuild provides it)
format = "ULFO"
files = [app]
symlinks = {"Applications": "/Applications"}
icon = app + "/Contents/Resources/icon.icns"
background = "builtin-arrow"
window_rect = ((200, 160), (640, 280))
default_view = "icon-view"
icon_size = 128
text_size = 14
icon_locations = {"Cloud-Drive-X.app": (140, 120), "Applications": (500, 120)}
