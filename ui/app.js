const cdx = (...args) => window.__TAURI__.core.invoke("cdx", { args });
const pickFolder = () => window.__TAURI__.dialog.open({ directory: true, title: "Choose an empty folder" });
const $ = (id) => document.getElementById(id);

// Builds elements without innerHTML, so a file name can never become markup.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) e[k] = v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
const btn = (text, onclick, cls, extra = {}) => h("button", { class: cls, onclick, type: "button", ...extra }, text);

let atLogin = false, activity = [], menuOn = false, menuHint = "", accounts = [], current = null, tab = "files", dir = "", entries = null, listError = "", pending = "", toastTimer;
const account = () => accounts.find((a) => a.name === current);
const PROVIDERS = { google: "Google Drive", onedrive: "OneDrive", local: "Test drive" };
const STATUS = { online: "Online only", partial: "Partly on device", local: "On this device", uploading: "Uploading", folder: "" };

function size(n) {
  if (n == null || n < 0) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}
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
  const crumbs = h("div", { class: "crumbs" }, btn(PROVIDERS[a.provider], () => go("")),
    parts.map((p, i) => btn(`/ ${p}`, () => go(parts.slice(0, i + 1).join("/")))));
  if (listError) return h("div", {}, crumbs, h("p", { class: "error" }, listError));
  if (!entries) return h("div", {}, crumbs, h("p", { class: "dim" }, "Loading files…"));
  if (!entries.length) return h("div", {}, crumbs, h("p", { class: "dim" }, "This folder is empty."));
  const rows = entries.map((e) => {
    const at = `${a.name}:${e.path}`, name = e.path.split("/").pop(), own = a.kept.includes(e.path);
    return h("tr", {},
      h("td", {}, e.dir ? h("button", { class: "name", onclick: () => go(e.path) }, name) : name),
      h("td", {}, e.kept ? "Always on this device" : STATUS[e.status]),
      h("td", { class: "num" }, e.dir ? "" : size(e.size)),
      h("td", { class: "num date" }, new Date(e.modTime).toLocaleDateString()),
      h("td", { class: "act" },
        own ? btn("Stop keeping", () => act("Updating…", ["unkeep", at], `${name} can be freed again`), "", { "aria-label": `Stop keeping ${name}` })
          : !e.kept && btn("Keep", () => act("Updating…", ["keep", at], `${name} will stay on this device`), "", { "aria-label": `Always keep ${name} on this device` }), " ",
        (e.dir || e.status === "local" || e.status === "partial") &&
          btn("Free up space", () => act("Freeing up space…", ["free", at], freed), "", { "aria-label": `Free up space from ${name}` }), " ",
        btn("Copy to…", () => copyTo(at, name, e.dir), "", { "aria-label": `Copy ${name} to another place` }), " ",
        !e.dir && btn("Share", () => share(at, name), "", { "aria-label": `Share ${name}` })));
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
    a.mirrors.map((m) => h("div", { class: "row" },
      h("div", {}, h("h3", {}, m.local), h("p", { class: "dim" }, `Synced with ${m.remote || "the whole drive"}${m.ready ? "" : ", first sync not finished"}`)),
      btn("Stop syncing", () => act("Stopping sync…", ["mirror", "rm", m.local], "Stopped. The files stay in both places.")))),
    h("div", { class: "bar row" }, btn("Add synced folder", () => addMirror(a), "primary")));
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
  const v = activity.find((x) => x.name === a.name), name = (t) => t.path.split("/").pop();
  if (!v?.running) return h("p", { class: "dim" }, "Start this drive to see what it is doing.");
  const row = (t, state, extra) => h("div", { class: "row" }, h("div", {}, h("h3", {}, name(t)), h("p", { class: t.error ? "error" : "dim" }, state)), extra);
  const live = v.transfers.map((t) => row(t, `${t.direction === "up" ? "Uploading" : "Downloading"}, ${size(t.done)}${t.size > 0 ? ` of ${size(t.size)}` : ""}`,
    t.size > 0 && h("progress", { max: t.size, value: t.done, "aria-label": name(t) })));
  const past = v.recent.map((t) => row(t, t.error || `${t.direction === "up" ? "Uploaded" : "Downloaded"} at ${new Date(t.ended).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`));
  return h("div", {}, live.length ? live : h("p", { class: "dim" }, "Nothing is on its way."), v.waiting ? h("p", { class: "dim" }, `${v.waiting} more waiting`) : "",
    past.length ? h("h3", { class: "past" }, "Recently") : "", past);
}

function settingsView(a) {
  const G = 2 ** 30, options = [5, 10, 20, 50, 100, 200].map((g) => [g * G, `${g} GB`]);
  if (a.cacheLimit && !options.some(([v]) => v === a.cacheLimit)) options.push([a.cacheLimit, size(a.cacheLimit)]);
  options.sort((x, y) => x[0] - y[0]).push([0, "No limit"]);
  const sel = h("select", { "aria-label": "Space limit", onchange: (e) => act("Saving…", ["limit", a.name, e.target.value === "0" ? "off" : `${e.target.value}B`], "Space limit saved") },
    options.map(([v, t]) => h("option", { value: v, selected: v === a.cacheLimit }, t)));
  const auto = h("input", { type: "checkbox", "aria-label": "Start at login", onchange: (e) => act("Saving…", ["autostart", a.name, e.target.checked ? "on" : "off"], e.target.checked ? "Starts when you log in" : "No longer starts at login") });
  auto.checked = a.autostart;
  const menu = h("input", { type: "checkbox", "aria-label": "Right-click actions", onchange: async (e) => { const r = await act("Saving…", ["menu", e.target.checked ? "on" : "off"], "Right-click actions updated"); if (r) menuOn = r.menu; menuHint = r.hint || ""; render(); } });
  menu.checked = menuOn;
  const icon = h("input", { type: "checkbox", "aria-label": "Show the icon at login", onchange: async (e) => {
    try { atLogin = await window.__TAURI__.core.invoke("at_login", { on: e.target.checked }); toast("Saved"); } catch (x) { toast(String(x)); }
    render();
  } });
  icon.checked = atLogin;
  const row = (t, d, c) => h("div", { class: "row" }, h("div", {}, h("h3", {}, t), h("p", { class: "dim" }, d)), c);
  return h("div", {},
    row("Space on this device", "Above this, the least recently used files go back to online only. Kept files always stay.", sel),
    row("Start at login", "The drive appears without opening this app.", auto),
    row("Show the icon at login", "Opens this app at login with only its icon in the menu bar or top bar. Applies to all accounts.", icon),
    row("Right-click actions", "Free up space, keep, share and copy from your file manager. Applies to all accounts." + (menuHint ? " " + menuHint : ""), menu),
    row("Folder", a.mountpoint, btn("Open", () => act("Opening…", ["open", a.name], "Opened"), "", { disabled: !a.running })),
    row("Sign out", "Removes the drive from this device. Your online files are not changed.", btn("Sign out", () => signOut(a), "bad")));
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
      menuOn = true; // sign-in adds it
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
    PROVIDERS[a.provider], h("small", {}, a.email), h("small", {}, stateText(a)))));
  const a = account();
  if (!a) {
    $("main").replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Your cloud files, in your file manager"),
      h("p", {}, "Sign in to Google Drive or OneDrive. All your files appear as a normal folder and download when you open them."),
      h("div", {}, btn("Add account", login, "primary"))));
    return;
  }
  const views = { files: ["Files", filesView], activity: ["Activity", activityView], synced: ["Synced folders", syncedView], settings: ["Settings", settingsView] };
  const l = a.live;
  $("main").replaceChildren(
    h("div", { class: "bar" },
      h("div", { class: "grow" }, h("h2", {}, a.mountpoint.split("/").pop()),
        h("p", { class: "dim" }, pending || (a.running ? `${stateText(a)}. ${size(l.localUsed)} on this device${l.cloudTotal > 0 ? `, ${size(l.cloudUsed)} of ${size(l.cloudTotal)} used online` : ""}.` : "Stopped"))),
      a.running && btn("Open folder", () => act("Opening…", ["open", a.name], "Opened"), "primary"),
      a.running && btn("Check now", () => act("Checking…", ["sync", a.name], "Checking for changes")),
      a.running ? btn("Stop", () => act("Finishing uploads and stopping…", ["down", a.name], "Drive stopped"), "", { disabled: !!pending })
        : btn("Start", () => act("Starting…", ["up", a.name], "Drive started"), "primary", { disabled: !!pending })),
    copies.size ? h("p", { class: "dim" }, `Copying ${[...copies].join(", ")}. Keep this app open.`) : "",
    l?.error ? h("p", { class: "error" }, l.error) : "",
    h("div", { class: "tabs", role: "tablist" }, Object.entries(views).map(([k, [t]]) => btn(t, () => { tab = k; entries = null; render(); list(); }, "", { role: "tab", "aria-selected": String(tab === k) }))),
    views[tab][1](a));
}

$("add").onclick = login;
cdx("menu", "status").then((r) => { menuOn = r.menu; render(); }, () => {});
window.__TAURI__.core.invoke("at_login", { on: null }).then((v) => { atLogin = v; render(); }, () => {});
refresh();
setInterval(() => { if (!pending && !document.hidden && !$("dialog").open) refresh(); }, 5000);
setInterval(async () => { if (tab === "activity" && !pending && !document.hidden) { activity = await cdx("activity"); render(); } }, 1500);
