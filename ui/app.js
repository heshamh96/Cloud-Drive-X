import { cdx, h, PROVIDERS, size, transfer } from "./common.js";
import { logo, mark, picture, sign } from "./icons.js";

const pickFolder = () => window.__TAURI__.dialog.open({ directory: true, title: "Choose an empty folder" });
const $ = (id) => document.getElementById(id);

const btn = (text, onclick, cls, extra = {}) => h("button", { class: cls, onclick, type: "button", ...extra }, text);
const iconBtn = (icon, text, onclick, cls, extra = {}) => h("button", { class: cls, onclick, type: "button", ...extra }, sign(icon), text);
// A button of only a picture: its words show on hover and are read aloud.
const small = (icon, text, onclick, label) => h("button", { class: "small", type: "button", onclick, title: text, "aria-label": label }, sign(icon));
const space = () => h("span", { class: "space" }); // keeps the buttons of all rows in line
const meter = (used, total, label) => total > 0 && h("meter", { min: 0, max: total, value: used, high: total * 0.9, "aria-label": label });

let atLogin = false, activity = [], menuOn = false, needsAddOn = false, accounts = [], current = null, tab = "files", dir = "", entries = null, listError = "", pending = "", toastTimer;
const account = () => accounts.find((a) => a.name === current);
const STATUS = { online: "Online only", partial: "Partly on device", local: "On this device", uploading: "Uploading", folder: "" };

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 6000);
}

// Runs one action, shows what is happening, then refreshes.
async function act(label, args, done) {
  if (pending) return;
  pending = label;
  render();
  try {
    const r = await cdx(...args);
    toast(typeof done === "function" ? done(r) : done);
    return r;
  } catch (e) {
    toast(String(e));
  } finally {
    pending = "";
    await refresh();
  }
}

async function refresh() {
  try {
    [accounts, activity] = await Promise.all([cdx("status"), cdx("activity")]);
  } catch (e) {
    toast(String(e));
  }
  if (!account()) { current = accounts[0]?.name ?? null; dir = ""; entries = null; }
  await list();
}
async function list() {
  const a = account(), at = dir;
  if (a?.running && tab === "files") {
    let got = null, err = "";
    try { got = await cdx("ls", `${a.name}:${at}`); } catch (e) { err = String(e); }
    if (a.name !== current || at !== dir) return; // moved on while loading
    entries = got; listError = err;
  }
  render();
}
function go(path) { dir = path; entries = null; render(); list(); }

function filesView(a) {
  if (!a.running) return h("p", { class: "dim" }, "Start this drive to see its files.");
  const parts = dir ? dir.split("/") : [];
  const crumbs = h("div", { class: "crumbs" }, h("button", { type: "button", onclick: () => go("") }, logo(a.provider), PROVIDERS[a.provider]),
    parts.map((p, i) => btn(`/ ${p}`, () => go(parts.slice(0, i + 1).join("/")))));
  if (listError) return h("div", {}, crumbs, h("p", { class: "error" }, listError));
  if (!entries) return h("div", {}, crumbs, h("p", { class: "dim" }, "Loading files…"));
  if (!entries.length) return h("div", {}, crumbs, h("p", { class: "dim" }, "This folder is empty."));
  const rows = entries.map((e) => {
    const at = `${a.name}:${e.path}`, name = e.path.split("/").pop(), own = a.kept.includes(e.path);
    return h("tr", {},
      h("td", {}, h("div", { class: "file" }, picture(name, e.dir), e.dir ? h("button", { class: "name", onclick: () => go(e.path) }, name) : h("span", {}, name))),
      h("td", {}, h("div", { class: "where" }, mark(e.status), h("span", {}, STATUS[e.status]), e.kept && h("span", { class: "kept", title: "Always kept on this device" }, sign("pin")))),
      h("td", { class: "num" }, e.dir ? "" : size(e.size)),
      h("td", { class: "num date" }, new Date(e.modTime).toLocaleDateString()),
      h("td", { class: "act" },
        own ? small("unpin", "Stop keeping on this device", () => act("Updating…", ["unkeep", at], `${name} can be freed again`), `Stop keeping ${name}`)
          : e.kept ? space() : small("pin", "Always keep on this device", () => act("Updating…", ["keep", at], `${name} will stay on this device`), `Always keep ${name} on this device`),
        e.dir || e.status === "local" || e.status === "partial"
          ? small("free", "Free up space", () => act("Freeing up space…", ["free", at], freed), `Free up space from ${name}`) : space(),
        small("copy", "Copy to…", () => copyTo(at, name, e.dir), `Copy ${name} to another place`),
        e.dir ? space() : small("link", "Create a sharing link", () => share(at, name), `Share ${name}`)));
  });
  return h("div", {}, crumbs, h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Where"), h("th", {}, "Size"), h("th", { class: "date" }, "Changed"), h("th", {}, ""))),
    h("tbody", {}, rows)));
}
const freed = (r) => `Freed ${size(r.freed)}. The files are still online.` + (r.skipped.length ? ` ${r.skipped.length} in use, left alone.` : "");

// Copies can take hours, so they run beside everything else.
const copies = new Set();
function copyTo(at, name, isDir) {
  const HERE = "", others = [...accounts].sort((x, y) => (x.name === current) - (y.name === current));
  const where = h("select", { onchange: () => (folder.hidden = where.value === HERE) },
    others.map((a) => h("option", { value: a.name }, `${PROVIDERS[a.provider]} (${a.email})`)), h("option", { value: HERE }, "This computer"));
  const input = h("input", { placeholder: "Documents/Work" });
  const folder = h("label", {}, "Folder", input, h("small", {}, "Created if it does not exist. Leave empty for the top of the drive."));
  const over = h("input", { type: "checkbox" });
  modal(h("h2", {}, `Copy ${name}`), h("label", {}, "Copy to", where), folder,
    h("div", { class: "bar" }, over, h("span", {}, "Replace different files with the same name")),
    h("small", {}, "Google Docs, Sheets and Slides become Office files."),
    actions("Copy", async () => {
      const into = where.value === HERE ? await pickFolder() : `${where.value}:${input.value.trim()}`;
      if (!into) return false;
      const args = ["copy", at, into];
      if (isDir) args.push("--recursive");
      if (over.checked) args.push("--overwrite");
      copies.add(name);
      cdx(...args).then((r) => toast(`Copied ${r.files} files (${size(r.bytes)}) to ${r.target}`), (e) => toast(`${name}: ${e}`))
        .finally(() => { copies.delete(name); refresh(); });
    }));
  over.setAttribute("aria-label", "Replace different files with the same name");
}

function share(at, name) {
  modal(h("h2", {}, "Create a sharing link?"), h("p", {}, `Anyone with the link will be able to view ${name}.`),
    actions("Create link", async () => {
      const r = await cdx("link", at);
      modal(h("h2", {}, "Sharing link"), h("input", { readonly: true, value: r.url, "aria-label": "Sharing link", onfocus: (e) => e.target.select() }),
        h("div", { class: "bar end" }, btn("Done", close, "primary")));
      return false;
    }));
}

function syncedView(a) {
  return h("div", {},
    h("p", { class: "dim" }, "A synced folder is an ordinary folder that always works offline. Changes go both ways."),
    a.mirrors.map((m) => h("div", { class: "row" }, sign("sync"),
      h("div", {}, h("h3", {}, m.local), h("p", { class: "dim" }, `Synced with ${m.remote || "the whole drive"}${m.ready ? "" : ", first sync not finished"}`)),
      btn("Stop syncing", () => act("Stopping sync…", ["mirror", "rm", m.local], "Stopped. The files stay in both places.")))),
    h("div", { class: "bar row" }, iconBtn("plus", "Add synced folder", () => addMirror(a), "primary")));
}
function addMirror(a) {
  const remote = h("input", { name: "remote", value: dir, placeholder: "Documents/Work" });
  modal(h("h2", {}, "Add synced folder"),
    h("label", {}, `Folder in ${PROVIDERS[a.provider]}`, remote, h("small", {}, "Leave empty for the whole drive.")),
    actions("Choose local folder…", async () => {
      const local = await pickFolder();
      if (!local) return false;
      await cdx("mirror", "add", `${a.name}:${remote.value.trim()}`, local);
      toast(`Syncing with ${local}`);
    }));
}

function activityView(a) {
  const v = activity.find((x) => x.name === a.name);
  if (!v?.running) return h("p", { class: "dim" }, "Start this drive to see what it is doing.");
  const rows = (list) => list.map((t) => transfer(t, a, { where: true }));
  return h("div", {}, v.transfers.length ? rows(v.transfers) : h("p", { class: "dim" }, "Nothing is on its way."), v.waiting ? h("p", { class: "dim" }, `${v.waiting} more waiting`) : "",
    v.recent.length ? h("h3", { class: "past" }, "Recently") : "", rows(v.recent));
}

function menuState(r) { menuOn = r.menu; needsAddOn = !!r.setup; render(); }
async function setup() {
  const r = await act("Installing the add-on…", ["menu", "setup"], "Installed. Open Files again to see the markers.");
  if (r) menuState(r);
}

function settingsView(a) {
  const G = 2 ** 30, options = [5, 10, 20, 50, 100, 200].map((g) => [g * G, `${g} GB`]);
  if (a.cacheLimit && !options.some(([v]) => v === a.cacheLimit)) options.push([a.cacheLimit, size(a.cacheLimit)]);
  options.sort((x, y) => x[0] - y[0]).push([0, "No limit"]);
  const sel = h("select", { "aria-label": "Space limit", onchange: (e) => act("Saving…", ["limit", a.name, e.target.value === "0" ? "off" : `${e.target.value}B`], "Space limit saved") },
    options.map(([v, t]) => h("option", { value: v, selected: v === a.cacheLimit }, t)));
  const auto = h("input", { type: "checkbox", "aria-label": "Start at login", onchange: (e) => act("Saving…", ["autostart", a.name, e.target.checked ? "on" : "off"], e.target.checked ? "Starts when you log in" : "No longer starts at login") });
  auto.checked = a.autostart;
  const menu = h("input", { type: "checkbox", "aria-label": "Right-click actions", onchange: async (e) => { const r = await act("Saving…", ["menu", e.target.checked ? "on" : "off"], "Right-click actions updated"); if (r) menuState(r); } });
  menu.checked = menuOn;
  const icon = h("input", { type: "checkbox", "aria-label": "Show the icon at login", onchange: async (e) => {
    try { atLogin = await window.__TAURI__.core.invoke("at_login", { on: e.target.checked }); toast("Saved"); } catch (x) { toast(String(x)); }
    render();
  } });
  icon.checked = atLogin;
  const row = (i, t, d, c) => h("div", { class: "row" }, sign(i), h("div", {}, h("h3", {}, t), h("p", { class: "dim" }, d)), c);
  return h("div", {},
    row("disk", "Space on this device", "Above this, the least recently used files go back to online only. Kept files always stay.", sel),
    row("power", "Start at login", "The drive appears without opening this app.", auto),
    row("bar", "Show the icon at login", "Opens this app at login with only its icon in the menu bar or top bar. Applies to all accounts.", icon),
    row("menu", "Right-click actions", "Free up space, keep, share and copy from your file manager. Applies to all accounts.", menu),
    needsAddOn && row("menu", "Markers in Files", "Ubuntu and other GNOME systems need a small add-on to show which files are online. Your system asks for your password, then Files restarts.", iconBtn("down", "Install", setup, "primary", { disabled: !!pending })),
    row("folder", "Folder", a.mountpoint, btn("Open", () => act("Opening…", ["open", a.name], "Opened"), "", { disabled: !a.running })),
    row("leave", "Sign out", "Removes the drive from this device. Your online files are not changed.", btn("Sign out", () => signOut(a), "bad")));
}
function signOut(a) {
  modal(h("h2", {}, `Sign out of ${a.email}?`), h("p", {}, "The drive disappears from this device. Your online files are not changed."),
    actions("Sign out", async () => { await cdx("logout", a.name); toast(`Signed out of ${a.email}`); }));
}

function login() {
  const f = {};
  const field = (key, label, hint, type = "text") => h("label", {}, label, (f[key] = h("input", { type, autocomplete: "off" })), hint && h("small", {}, hint));
  f.kind = h("select", {}, h("option", { value: "google" }, "Google Drive"), h("option", { value: "onedrive" }, "OneDrive"));
  modal(h("h2", {}, "Add account"), h("label", {}, "Service", f.kind),
    h("details", {}, h("summary", {}, "More options"),
      field("name", "Account name", "A short name for the command line, for example work."),
      field("id", "Your own client ID"), field("secret", "Your own client secret", null, "password")),
    actions("Sign in", async () => {
      const args = ["login", f.kind.value];
      for (const [k, flag] of [["name", "--name"], ["id", "--client-id"], ["secret", "--client-secret"]])
        if (f[k].value.trim()) args.push(`${flag}=${f[k].value.trim()}`);
      const a = await cdx(...args);
      current = a.name; dir = ""; entries = null;
      await cdx("up", a.name);
      menuState(await cdx("menu", "status")); // sign-in adds it
      toast(`${a.email} is ready in ${a.mountpoint}`);
    }, "Finish signing in in your browser…"));
}

const close = () => $("dialog").close();
function modal(...kids) {
  $("dialog").replaceChildren(h("form", { onsubmit: (e) => e.preventDefault() }, kids));
  if (!$("dialog").open) $("dialog").showModal();
}
// The action's error stays in the dialog, beside what caused it.
function actions(label, run, waiting = "Working…") {
  const err = h("p", { class: "error", role: "alert", hidden: true }), ok = h("button", { class: "primary", type: "submit" }, label);
  ok.onclick = async () => {
    ok.disabled = true; ok.textContent = waiting; err.hidden = true;
    try {
      if ((await run()) !== false) close();
      await refresh();
    } catch (e) {
      err.textContent = String(e); err.hidden = false;
    }
    ok.disabled = false; ok.textContent = label;
  };
  return h("div", {}, err, h("div", { class: "bar end" }, btn("Cancel", close), ok));
}

function stateText(a) {
  if (!a.running) return "Stopped";
  const live = activity.find((x) => x.name === a.name)?.transfers ?? [], n = (d) => live.filter((t) => t.direction === d).length;
  const moving = [n("up") && `Uploading ${n("up")}`, n("down") && `Downloading ${n("down")}`].filter(Boolean).join(", ");
  if (moving) return moving;
  if (a.live.uploading) return "Syncing";
  return a.live.activity || "Up to date";
}
function render() {
  // Rebuilding would close an open menu under the user's cursor.
  if (document.activeElement?.tagName === "SELECT" && !pending && $("main").contains(document.activeElement)) return;
  $("accounts").replaceChildren(...accounts.map((a) => h("button", { class: "account", "aria-current": String(a.name === current), onclick: () => { current = a.name; go(""); } },
    logo(a.provider), h("span", {}, PROVIDERS[a.provider], h("small", {}, a.email), h("small", {}, stateText(a)),
      a.running && meter(a.live.cloudUsed, a.live.cloudTotal, `Space used in ${PROVIDERS[a.provider]}`)))));
  const a = account();
  if (!a) {
    $("main").replaceChildren(h("div", { class: "empty" }, h("div", { class: "logos" }, logo("google", "big"), logo("onedrive", "big")), h("h2", {}, "Your cloud files, in your file manager"),
      h("p", {}, "Sign in to Google Drive or OneDrive. All your files appear as a normal folder and download when you open them."),
      h("div", {}, iconBtn("plus", "Add account", login, "primary"))));
    return;
  }
  const views = { files: ["Files", filesView, "folder"], activity: ["Activity", activityView, "activity"], synced: ["Synced folders", syncedView, "sync"], settings: ["Settings", settingsView, "settings"] };
  const l = a.live;
  $("main").replaceChildren(
    h("div", { class: "bar" }, logo(a.provider, "big"),
      h("div", { class: "grow" }, h("h2", {}, a.mountpoint.split("/").pop()),
        h("p", { class: "dim" }, pending || (a.running ? `${stateText(a)}. ${size(l.localUsed)} on this device${l.cloudTotal > 0 ? `, ${size(l.cloudUsed)} of ${size(l.cloudTotal)} used online` : ""}.` : "Stopped"))),
      a.running && iconBtn("folder", "Open folder", () => act("Opening…", ["open", a.name], "Opened"), "primary"),
      a.running && iconBtn("sync", "Check now", () => act("Checking…", ["sync", a.name], "Checking for changes")),
      a.running ? iconBtn("stop", "Stop", () => act("Finishing uploads and stopping…", ["down", a.name], "Drive stopped"), "", { disabled: !!pending })
        : iconBtn("play", "Start", () => act("Starting…", ["up", a.name], "Drive started"), "primary", { disabled: !!pending })),
    copies.size ? h("p", { class: "dim" }, `Copying ${[...copies].join(", ")}. Keep this app open.`) : "",
    l?.error ? h("p", { class: "error" }, l.error) : "",
    needsAddOn && tab !== "settings" ? h("div", { class: "notice" }, sign("menu"), h("span", {}, "Files can't show which of your files are online yet."), btn("Install the add-on", setup, "", { disabled: !!pending })) : "",
    h("div", { class: "tabs", role: "tablist" }, Object.entries(views).map(([k, [t, , i]]) => iconBtn(i, t, () => { tab = k; entries = null; render(); list(); }, "", { role: "tab", "aria-selected": String(tab === k) }))),
    views[tab][1](a));
}

$("add").prepend(sign("plus"));
$("add").onclick = login;
cdx("menu", "status").then(menuState, () => {});
window.__TAURI__.core.invoke("at_login", { on: null }).then((v) => { atLogin = v; render(); }, () => {});
refresh();
setInterval(() => { if (!pending && !document.hidden && !$("dialog").open) refresh(); }, 5000);
setInterval(async () => { if (tab === "activity" && !pending && !document.hidden) { activity = await cdx("activity"); render(); } }, 1500);
