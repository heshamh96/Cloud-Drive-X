// Uses every control of every screen once, and compares the exact command it
// sends. test/commands.sh of cdx-cli shows that each of these commands does what
// it says. At the end, no control that was ever visible may be left out.
const bad = [], used = new Set(), seen = new Map();
const POLLS = /^(cdx (status|activity|migrate status|ls .*|trash [go]|history( [go])?|parallel|speed|menu status)|newer \{\}|at_login \{"on":null\})$/;
const plain = (n) => n.replace(/\b(Films|Kept|old\.txt|[\w-]+\.(txt|mp4))/g, "*").trim();
const named = (e) => e.classList.contains("account") ? "an account" : plain(e.getAttribute("aria-label") || (e.tagName === "BUTTON" ? e.textContent : e.closest("label")?.querySelector("b")?.textContent || e.closest("label")?.firstChild?.textContent || e.tagName));
const top_ = () => (document.querySelector("dialog")?.open ? document.querySelector("dialog") : document);
setInterval(() => { for (const e of top_().querySelectorAll("button, select, input[type=checkbox], input[type=radio]")) if (!e.disabled && e.offsetParent !== null && !seen.has(named(e))) seen.set(named(e), 1); }, 40);
async function check(what, from, want) {
  await sleep(60);
  const got = calls.slice(from), acts = got.filter((c) => !POLLS.test(c));
  const ok = Array.isArray(want) ? want.every((c) => got.includes(c)) : want === undefined ? !acts.length : POLLS.test(want) ? got.includes(want) : acts.length === 1 && acts[0] === want;
  if (!ok) bad.push(`${what} sent ${JSON.stringify(acts)}, not ${want ?? "nothing"}`);
}
// Presses a button. want: the command, or nothing for one that only changes the page.
async function use(name, want, { root = top_(), after = 330 } = {}) {
  const b = await (async () => { for (let i = 0; i < 40; i++) { const b = find(name, root); if (b && !b.disabled) return b; await sleep(50); } })();
  if (!b) return bad.push(`${name}: ${find(name, root) ? "greyed out" : "missing"}`);
  used.add(named(b));
  const from = calls.length, r = await press(name, 120, root);
  if (["LOST", "missing", "greyed out"].includes(r)) return bad.push(`${name}: ${r}`);
  await check(name, from, want); await sleep(after);
}
async function set(label, value, want, root = top_()) {
  const e = [...root.querySelectorAll("select, input[type=checkbox], input[type=radio]")].find((e) => named(e) === label);
  if (!e) return bad.push(`${label}: missing`);
  used.add(label); const from = calls.length;
  if (e.tagName === "SELECT") { if (![...e.options].some((o) => o.value === String(value))) bad.push(`${label} has no ${value}`); e.value = value; } else e.checked = value;
  e.dispatchEvent(new Event("change", { bubbles: true })); e.blur();
  await check(`${label} ${value}`, from, want); await sleep(330);
}
const type = (label, text) => { const l = [...top_().querySelectorAll("label")].find((l) => l.firstChild.textContent === label); l ? (l.querySelector("input").value = text) : bad.push(`no field ${label}`); };
const says = (text, root = document.body) => root.innerText.includes(text) || bad.push(`"${text}" is not shown`);
const $$ = (s) => document.querySelector(s);

const tab = (n) => use(n, { Files: "cdx ls g:", Activity: "cdx history g", Trash: "cdx trash g" }[n], { root: $$("[role=tablist]") });
async function files_() {
  st.more = [{ path: "d.mp4", dir: false, status: "downloading", size: 1000, modTime: new Date().toISOString(), kept: false, wanted: true }]; await use("Check now", "cdx sync g");
  await use("Open folder", "cdx open g"); await use("Open a.txt", "cdx open g:a.txt"); await use("Open Films", "cdx open g:Films");
  await use("Make a.txt available offline", "cdx download g:a.txt"); await use("Always keep Films on this device", "cdx keep g:Films"); await use("Stop keeping Kept", "cdx unkeep g:Kept");
  await use("Free up space from Films", "cdx free g:Films"); says("Freed"); await use("Cancel the download of d.mp4", "cdx cancel g:d.mp4");
  await use("Share a.txt"); await use("Cancel"); await use("Share a.txt"); await use("Create link", "cdx link g:a.txt"); if ($$("dialog input").value !== "https://example.com/x") bad.push("the link is not shown"); await use("Done");
  await use("Delete Films"); await use("Cancel"); await use("Delete Films"); await use("Delete", "cdx delete --yes g:Films");
  await use("Films", "cdx ls g:Films"); await use("/ Films", "cdx ls g:Films"); await use("Google Drive", "cdx ls g:", { root: $$("main") });
  // Copy to
  await use("Copy Films to another place"); await use("Copy", "cdx migrate g:Films o: --recursive"); await tab("Files");
  await use("Copy Films to another place"); await set("Right now", true); type("Folder", "In/Work"); await set("Replace different files with the same name", true); await use("Copy", "cdx copy g:Films o:In/Work --recursive --overwrite");
  await use("Copy a.txt to another place"); await set("In the background", true); await use("Copy", "cdx migrate g:a.txt o:"); await tab("Files");
  await use("Copy a.txt to another place"); await set("Copy to", ""); await use("Copy", "cdx copy g:a.txt /tmp/x");
  await use("Copy a.txt to another place"); await set("Copy to", "g"); type("Folder", "B"); await use("Copy", "cdx copy g:a.txt g:B");
  // Pause, stop and start
  for (const [n, t] of [["2 hours", " --for 2h"], ["8 hours", " --for 8h"], ["24 hours", " --for 24h"], ["Until I resume", ""]]) { await use("Pause"); await use(n, `cdx pause g${t}`); await use("Resume", "cdx resume g"); }
  await use("Pause"); await set("Pause all my drives", true); await use("2 hours", "cdx pause --for 2h"); await use("Resume", "cdx resume g"); await use("Pause"); await use("Cancel");
  await use("Stop", "cdx down g"); says("Start this drive to see its files"); await use("Start", "cdx up g");
}
async function moves_() { // and the trash
  const J = { id: "J1", from: "g:Films", to: "o:In", state: "moving", files: 9, filesDone: 2, bytes: 900, bytesDone: 200, failed: 0, unchecked: 0, problems: [] };
  await tab("Activity"); await use("Pause the download of a.mp4", "cdx pause g:Films/a.mp4"); await use("Resume the download of a.mp4", "cdx resume g:Films/a.mp4"); await use("Cancel the download of a.mp4", "cdx cancel g:Films/a.mp4");
  const moves = async (j) => { st.moves = [{ ...J, ...j }]; await sleep(700); }, row = () => ({ root: $$(".move") });
  await moves({}); await use("Pause", "cdx migrate pause J1", row()); await moves({ state: "paused" }); await use("Continue", "cdx migrate continue J1", row());
  await use("End this move", undefined, row()); await use("Cancel"); await use("End this move", undefined, row()); await use("End move", "cdx migrate cancel J1");
  await moves({ state: "done", filesDone: 8, failed: 1, problems: [{ path: "x", error: "y" }] }); await use("Try the rest again", "cdx migrate continue J1", row());
  await moves({ state: "done", filesDone: 9 }); await use("Clear from the list", "cdx migrate cancel J1", row()); st.moves = [];
  // Trash
  await tab("Trash"); await use("Restore old.txt", "cdx trash restore g:T1"); await use("Open in Google Drive", 'open_trash {"url":"https://drive.google.com/drive/trash"}');
}
async function settings_() {
  await use("Settings", undefined, { root: $$("[role=tablist]") });
  await set("Space limit for me@example.com", 20 * 2 ** 30, `cdx limit g ${20 * 2 ** 30}B`); await set("Space limit for me@example.com", 0, "cdx limit g off");
  await set("Start this drive at login", false, "cdx autostart g off"); await set("Start this drive at login", true, "cdx autostart g on"); await use("Open", "cdx open g");
  await use("Sign out"); await use("Cancel"); await use("Sign out"); await use("Sign out", "cdx logout g");
  st.full = false; await sleep(5200); $$("#accounts button:nth-child(2)").click(); used.add("an account"); await sleep(400);
  answer.login = () => ({ name: "o", email: "you@example.com", mountpoint: "/home/me/cdx-you-onedrive" }); await use("Settings", undefined, { root: $$("[role=tablist]") }); await use("Allow…", ["cdx login onedrive --again o"]); st.full = true;
  answer.trash = () => [{ name: "o", restores: false, all: false, web: "https://onedrive.live.com/?id=recycle", items: [] }]; await use("Trash", "cdx trash o", { root: $$("[role=tablist]") }); await use("Open the recycle bin", 'open_trash {"url":"https://onedrive.live.com/?id=recycle"}');
}
async function app() {
  native = { ...window.native, at_login: () => "blocked" }; answer.menu = (a) => ({ menu: a[1] !== "off", setup: a[1] !== "setup" }); dispatchEvent(new Event("focus")); await use("Settings", undefined, { root: $$("nav") });
  await use("Open System Settings", "login_settings {}"); await set("Right-click actions", false, "cdx menu off"); await set("Right-click actions", true, "cdx menu on"); await use("Install", "cdx menu setup", { root: $$("main") }); says("Internet use");
  // On a Mac the actions are part of the drive: no switch that can't be used.
  const menu = answer.menu; answer.menu = () => ({ menu: true, setup: false, fixed: true }); await set("Right-click actions", true, "cdx menu on"); if ([...document.querySelectorAll("input[type=checkbox]")].some((e) => named(e) === "Right-click actions")) bad.push("a switch that can't be used is shown"); answer.menu = menu;
  native.at_login = (x) => (x.on === false ? "off" : "on"); const from = calls.length, box = [...document.querySelectorAll("input")].find((e) => named(e) === "Start at login"); used.add("Start at login"); box.checked = false; box.dispatchEvent(new Event("change")); await sleep(500);
  for (const c of ['at_login {"on":false}', "cdx autostart g off", "cdx autostart o off"]) if (!calls.slice(from).includes(c)) bad.push(`Start at login did not send ${c}`);
  await set("Files downloaded at the same time", 7, "cdx parallel 7"); await set("Download speed limit", 2 * 2 ** 20, `cdx speed --down ${2 * 2 ** 20}B`); await set("Download speed limit", 0, "cdx speed --down off"); await set("Upload speed limit", 500 * 1024, "cdx speed --up 512000B"); await set("Upload speed limit", 0, "cdx speed --up off");
  await set("Keep the history for", 7, "cdx history --days 7"); await set("Space limit for you@example.com", 10 * 2 ** 30, `cdx limit o ${10 * 2 ** 30}B`); await use("Privacy policy", "privacy {}");
  // Updates
  const bar = $$("#newer"); await use("What's new", "news {}", { root: bar }); await use("Hide this until the app starts again", undefined, { root: bar }); if (!bar.hidden) bad.push("the banner stays");
  native.look_for_update = () => ({ available: false, how: "flatpak", latest: "0.1.6", current: "0.1.6" }); listeners.update.forEach((f) => f({ payload: native.look_for_update() })); await use("Check for updates", 'look_for_update {"now":true}'); says("is the newest");
  const until = async (f) => { for (let i = 0; i < 260 && !f(); i++) await sleep(50); }; // it looks every 10 seconds
  native.newer = () => true; await until(() => find("Restart")); await use("Restart", "restart {}", { root: bar }); calls.length = 0; native.newer = () => false; await until(() => bar.hidden);
  const U = { available: true, how: "flatpak", latest: "9.9.9", current: "0.1.6" }; native.look_for_update = () => U; answer.update = () => { throw "no internet"; }; listeners.update.forEach((f) => f({ payload: U })); await use("Update", "cdx update", { root: $$("main") }); says("no internet");
  answer.update = () => ({ ok: true }); await use("Update", ["cdx update"], { root: bar, after: 700 }); if (!calls.includes("restart {}")) bad.push("the app does not restart after an update");
}
async function signIn() {
  answer.login = () => ({ name: "g", email: "me@example.com", mountpoint: "/home/me/cdx-me-Gdrive" });
  await use("Install the add-on", "cdx menu setup");
  await use("Add account"); await use("Cancel"); await use("Add account"); await use("Privacy policy", "privacy {}"); document.querySelector("dialog details").open = true; type("Account name", "work"); type("Your own client ID", "i"); type("Your own client secret", "s");
  await use("Google Drive", ["cdx login google --name=work --client-id=i --client-secret=s"], { after: 900 }); says("Google Drive is ready"); if (!calls.includes("cdx up g")) bad.push("the new drive is not started"); await use("Open folder", ["cdx open g"]);
  await use("Add account"); await use("OneDrive", ["cdx login onedrive"], { after: 900 }); await use("Done", "login_cancel {}");
  stuck.add("cdx login"); await use("Add account"); await use("OneDrive", "cdx login onedrive"); await use("Open the page again", "login_again {}"); await use("Continue with my own files only", "cdx login onedrive --limited"); await use("Get it approved", "work_help {}"); await use("Cancel", "login_cancel {}"); stuck.clear();
  answer.login = () => { throw "access denied"; }; await use("Add account"); await use("Google Drive", "cdx login google"); says("declined", document.querySelector("dialog")); await use("Try again", "cdx login google"); await use("Close", "login_cancel {}");
  await use("Add account"); await use("OneDrive", "cdx login onedrive"); await use("Continue with my own files only", "cdx login onedrive --limited"); await use("Get it approved", "work_help {}"); await use("Close", "login_cancel {}");
  answer.login = () => ({ name: "g", email: "me@example.com", mountpoint: "/x" }); const up = answer.up; answer.up = () => { throw "it did not start"; }; await use("Add account"); await use("Google Drive", ["cdx login google"], { after: 900 }); says("didn't start", document.querySelector("dialog")); answer.up = up; await use("Try again", ["cdx up g"]);
  // Nobody is signed in
  st.none = true; await sleep(5400); says("Your cloud files, in your file manager"); await use("Google Drive", ["cdx login google"], { root: $$("main") }); document.querySelector("dialog").close(); await sleep(300); await use("OneDrive", ["cdx login onedrive"], { root: $$("main") }); document.querySelector("dialog").close();
}
async function panel() {
  for (const [n, t] of [["2 hours", " --for 2h"], ["8 hours", " --for 8h"], ["24 hours", " --for 24h"], ["Until I resume", ""]]) { await use("Pause syncing and more"); await use(n, `cdx pause${t}`); if (n === "2 hours") await use("Resume", "cdx resume"); else { st.all = true; answer.activity = () => [{ name: "g", provider: "google", email: "me@example.com", running: true, paused: true, waiting: 0, moves: [], recent: [], transfers: [] }]; await sleep(250); dispatchEvent(new Event("focus")); await sleep(300); stopReports = true; await use("Pause syncing and more"); await use("Resume syncing", "cdx resume"); delete answer.activity; answer.activity = act; stopReports = false; await sleep(400); } }
  await use("Pause syncing and more"); await use("Quit", 'panel {"action":"quit"}'); document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await sleep(200);
  await use("Pause the download of a.mp4", "cdx pause g:Films/a.mp4"); await use("Resume the download of a.mp4", "cdx resume g:Films/a.mp4"); await use("Cancel the download of a.mp4", "cdx cancel g:Films/a.mp4");
  for (const [n, a] of [["Google Drive", "g"], ["OneDrive", "o"]]) { await use(n, ['panel {"action":"hide"}', `cdx open ${a}`]); }
  await use("Open app", 'panel {"action":"open"}'); await use("Update", 'panel {"action":"update"}');
}
window.native = {}; if (location.search === "?signin") answer.menu = (a) => ({ menu: true, setup: a[1] === "status" }); window.stopReports = false;
addEventListener("load", async () => {
  delay = 60; await sleep(900);
  try { await { files: files_, moves: moves_, settings: settings_, app, signin: signIn, panel }[location.search.slice(1)](); } catch (e) { bad.push(`the test broke: ${e.stack ?? e}`); }
  await fetch("/result", { method: "POST", body: JSON.stringify({ bad, seen: [...seen.keys()].filter(Boolean), used: [...used] }) });
});
