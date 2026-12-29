# Cloud-Drive-X

Google Drive and OneDrive in your file manager, on Linux and macOS.

Your online files appear as a normal folder such as `cdx-you@gmail.com-Gdrive` and download when you open them. Save a file there, and the change uploads by itself. Free up space while files stay online, keep chosen folders on this device, and copy between drives.

> **First release.** Keep a backup of important files. Until Google has finished its review, it shows a warning page when you sign in, and only a limited number of people can.

## Install

- **Linux:** `flatpak install https://meta-thinking.github.io/flatpak/Cloud-Drive-X.flatpakref`. Updates arrive with those of your other apps.
- **Mac** (macOS 13 or later): `brew install --cask meta-thinking/tap/cloud-drive-x`, or the `.dmg` from [Releases](https://github.com/heshamh96/Cloud-Drive-X/releases/latest).

Everything the window does goes through [cdx](https://github.com/heshamh96/cdx-cli), the command line tool bundled inside, so both always offer the same actions. A test enforces this.

On macOS 13 or later, drives appear in Finder under *Locations*, as `CDX - you@gmail.com-Gdrive`, with markers and right-click actions, like the official apps. On Linux, markers need a small add-on for your file manager, which the app offers to install; see [cdx](https://github.com/heshamh96/cdx-cli#markers).

## The icon in the bar

An icon in the menu bar (macOS) or top bar (Linux) shows how many files are uploading or downloading. Click it to see each file, its progress and which cloud it goes to or comes from, and what finished last. Closing the window leaves the icon; quit from there to end the app. The drives keep running either way. *Settings* can show the icon at login. GNOME needs the [AppIndicator extension](https://extensions.gnome.org/extension/615/appindicator-support/), which Ubuntu includes.

## Downloads, history and trash

- A download that breaks off goes on by itself where it was, after the internet is back, after a restart and after a crash. Each finished file is compared with the one online, and a damaged one is downloaded again.
- Every running download has a pause button, which turns into a play button. Another file takes its place meanwhile.
- *Activity* keeps the last 3 days. *Settings* can change that, up to 30 days.
- *Trash* lists deleted files and restores them. Google Drive shows its whole trash, a personal OneDrive what was deleted with this app on this device. Microsoft lets no app restore files in work and school accounts, so a button opens its recycle bin.

## Build

Clone with `--recurse-submodules` to build the Flatpak. Needs Rust, Go and Node, with [cdx-cli](https://github.com/heshamh96/cdx-cli) checked out next to this folder (or set `CDX_SRC`).

```sh
npm install
npm run dev
npm test
```

On macOS, drives only appear under *Locations* in an app signed with a real identity: set `SIGN` when building. Otherwise they are mounted as folders. `test/native.sh` tests the installed app.

## Permissions of the Flatpak

A sandboxed app cannot mount a drive, so Cloud-Drive-X asks the host system to do it. This needs the `org.freedesktop.Flatpak` permission, which is broad: it lets the app run commands outside the sandbox. It is used for mounting, starting drives at login, and the right-click actions.

## License

GPL-3.0. Not affiliated with Google or Microsoft.
