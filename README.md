# Cloud-Drive-X

Google Drive and OneDrive in your file manager, on Linux and macOS.

Your online files appear as a normal folder such as `cdx-you@gmail.com-Gdrive` and download when you open them. Free up space while files stay online, keep chosen folders on this device, sync folders for offline use, and copy between drives.

> **Status: early development.** Sign-in with real accounts is still being tested. Keep a backup of important files.

Everything the window does goes through [cdx](https://github.com/heshamh96/cdx-cli), the command line tool bundled inside, so both always offer the same actions. A test enforces this.

On macOS 13 or later, drives appear in Finder under *Locations*, with markers and right-click actions, like the official apps. On Linux, markers need your file manager's Python support; see [cdx](https://github.com/heshamh96/cdx-cli#markers).

## Build

Needs Rust, Go and Node, with [cdx-cli](https://github.com/heshamh96/cdx-cli) checked out next to this folder (or set `CDX_SRC`).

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
