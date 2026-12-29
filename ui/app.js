import { wait as pressing, moveText, cdx, h, holdDownload, move, pause, pausedText, PAUSES, PROVIDERS, remember, resume, shape, size, transfer } from "./common.js";
import { logo, mark, picture, sign } from "./icons.js";

const pickFolder = () => window.__TAURI__.dialog.open({ directory: true, title: "Choose an empty folder" });
const $ = (id) => document.getElementById(id);

const btn = (text, onclick, cls, extra = {}) => h("button", { class: cls, onclick, type: "button", ...extra }, text);
const iconBtn = (icon, text, onclick, cls, extra = {}) => h("button", { class: cls, onclick, type: "button", ...extra }, sign(icon), text);
// A button of only a picture: its words show on hover and are read aloud.
const small = (icon, text, onclick, label, cls = "") => h("button", { class: `small ${cls}`, type: "button", onclick, title: text, "aria-label": label }, sign(icon));
// Always in its place. Without a copy on this device there is nothing to free.
// Asked for but not all here yet. A kept folder shows this on its files only.
const coming = (e) => e.status === "downloading" || (e.wanted && e.status !== "local") || (e.kept && !e.dir && (e.status === "online" || e.status === "partial"));
const freeBtn = (e, name, run, stop) => {
  if (coming(e)) return small("close", "Cancel the download", () => stop(), `Cancel the download of ${name}`);
  const why = e.status === "online" ? "Nothing to free up: it is online only" : e.status === "uploading" && !e.dir ? "It can be freed once it is uploaded" : "";
  const b = small("free", why || "Free up space", run, why ? `${name}: ${why}` : `Free up space from ${name}`);
  b.disabled = !!why;
  return b;
};
const openBtn = (e, a, name, run) => {
  const why = a.paused && !e.dir && !["local", "uploading"].includes(e.status) ? "Online only: resume syncing to open it" : "";
  const b = small("open", why || (e.dir ? "Open in your file manager" : "Open"), run, why ? `${name}: ${why}` : `Open ${name}`);
  b.disabled = !!why;
  return b;
};
const space = () => h("span", { class: "space" }); // keeps the buttons of all rows in line
const meter = (used, total, label) => total > 0 && h("meter", { min: 0, max: total, value: used, high: total * 0.9, "aria-label": label });

let shown = "", settings = false, atLogin = "off", update = null, activity = [], menuOn = false, needsAddOn = false, accounts = [], current = null, tab = "files", dir = "", entries = null, listError = "", looking = false, toastTimer;
const account = () => accounts.find((a) => a.name === current);
const STATUS = { online: "Online only", partial: "Partly on device", local: "On this device", uploading: "Uploading", downloading: "Downloading", folder: "" };
// A kept file that is not here yet is on its way, which "online only" hides.
const whereText = (e, a) => (coming(e) && e.status !== "downloading" ? (a.paused ? "Paused" : e.dir ? "Downloading" : "Waiting to download") : e.status === "uploading" && !e.dir && (a.paused || a.live.offline) ? "Waiting to upload" : STATUS[e.status]);

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 6000);
}

// Runs one action, shows what is happening, then refreshes.
// Actions run beside each other. Only the same one doesn't run twice.
const busy = new Map();
const doing = (a, ...verbs) => verbs.some((v) => busy.has([v, a.name].join("\n")));
async function act(label, args, done) {
  const key = args.join("\n");
  if (busy.has(key)) return;
  busy.set(key, label);
  render();
  try {
    const r = await cdx(...args);
    toast(typeof done === "function" ? done(r) : done);
    return r;
  } catch (e) {
    toast(String(e));
  } finally {
    busy.delete(key);
    render();
    refresh();
  }
}

// One at a time, and once more if something happened meanwhile, so an old
// answer never replaces a newer one.
function single(run) {
  let now = null, again = false;
  return () => {
    if (now) { again = true; return now; }
    now = (async () => { do { again = false; await run(); } while (again); })().finally(() => { now = null; });
    return now;
  };
}
const refresh = single(async () => {
  // One answer that doesn't come must not hide the others.
  const [s, v, m] = await Promise.allSettled([cdx("status"), cdx("activity"), cdx("migrate", "status")]);
  if (s.status === "fulfilled") accounts = s.value;
  if (m.status === "fulfilled") stoppedMoves = m.value;
  if (v.status === "fulfilled") { activity = v.value; remember(activity); remember([{ moves: stoppedMoves }]); shown = shape(activity); }
  const no = [s, v, m].find((r) => r.status === "rejected");
  if (no) toast(String(no.reason));
  if (!account()) { current = accounts[0]?.name ?? null; dir = ""; entries = null; }
  render();
  list(); // may have to ask online
  if (settings) {
    try {
      traffic = Object.assign({}, ...await Promise.all([cdx("parallel"), cdx("speed")]));
      days = (await cdx("history"))[0]?.days ?? days;
      render();
    } catch (e) { toast(String(e)); }
  }
});
let sizing;
const lists = new Map(); // by place, so a slow folder doesn't hold up the next one
function list() {
  const a = account(), what = tab, at = dir;
  if (!a) return;
  const key = [a.name, what, what === "files" ? at : ""].join("\n");
  if (!lists.has(key)) lists.set(key, single(() => load(a.name, what, at).finally(() => { if (a.name !== current || at !== dir) lists.delete(key); })));
  return lists.get(key)();
}
async function load(name, what, at) {
  const a = accounts.find((x) => x.name === name);
  const here = () => name === current && tab === what && at === dir; // or moved on while loading
  if (!a || !here()) return;
  if (a.running && what === "files") {
    let got = null, err = "";
    try { got = await cdx("ls", `${name}:${at}`); } catch (e) { err = String(e); }
    if (!here()) return;
    entries = got; listError = err;
    clearTimeout(sizing); // folders whose size the drive is still finding out
    if (got?.some((e) => e.dir && e.size < 0)) sizing = setTimeout(() => { if (!document.hidden) list(); }, 1200);
  }
  if (what === "activity") {
    try { const [v] = await cdx("history", name); if (name === current) past = v; } catch { past = null; }
  }
  if (a.running && what === "trash" && (!bin || bin.name !== name || Date.now() - binAt > 30000)) {
    const began = (binAt = Date.now());
    let got = null, err = "";
    try { [got] = await cdx("trash", name); } catch (e) { err = String(e); }
    if (name !== current) return;
    bin = got ?? { name, items: [], error: err };
    if (binAt !== began) return load(name, what, at); // something was deleted or restored
  }
  render();
}
let past = null, bin = null, binAt = 0;
function go(path) { settings = false; dir = path; entries = null; render(); list(); }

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
      h("td", {}, h("div", { class: "file" }, picture(name, e.dir), e.dir ? h("button", { class: "name", title: name, onclick: () => go(e.path) }, name) : h("span", { class: "cut", title: name }, name))),
      h("td", {}, h("div", { class: "where", title: whereText(e, a) }, mark(coming(e) && !a.paused ? "downloading" : e.status), h("span", { class: "words" }, whereText(e, a)), e.kept && h("span", { class: "kept", title: "Always kept on this device" }, sign("pin")))),
      h("td", { class: "num size" }, e.dir && !(e.size >= 0) ? h("span", { class: "dim", title: "Adding up what is inside" }, "…") : size(e.size)),
      h("td", { class: "num date" }, new Date(e.modTime).toLocaleDateString()),
      h("td", { class: "act" },
        openBtn(e, a, name, () => act("Opening…", ["open", at], e.dir || e.status === "local" || e.status === "uploading" ? `Opened ${name}` : `${name} opens once it is downloaded`)),
        coming(e) || e.kept || !["online", "partial"].includes(e.status) ? space()
          : small("download", "Make available offline", () => act("Starting the download…", ["download", at], a.paused ? `${name} will be downloaded when syncing goes on` : `Downloading ${name}`), `Make ${name} available offline`),
        own ? small("unpin", "Stop keeping on this device", () => act("Updating…", ["unkeep", at], `${name} can be freed again`), `Stop keeping ${name}`)
          : e.kept ? space() : small("pin", "Always keep on this device", () => act("Updating…", ["keep", at], a.paused ? `${name} will be downloaded when syncing goes on` : `${name} will stay on this device`), `Always keep ${name} on this device`),
        freeBtn(e, name, () => act("Freeing up space…", ["free", at], freed), () => act("Cancelling…", ["cancel", at], `${name} is online only`)),
        small("copy", "Copy to…", () => copyTo(at, name, e.dir), `Copy ${name} to another place`),
        e.dir ? space() : small("link", "Create a sharing link", () => share(at, name), `Share ${name}`),
        small("trash", "Delete from this device and the cloud", () => remove(a, at, name, e.dir), `Delete ${name}`, "bad")));
  });
  return h("div", {}, crumbs, h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Where"), h("th", { class: "size" }, "Size"), h("th", { class: "date" }, "Changed"), h("th", {}, ""))),
    h("tbody", {}, rows)));
}
const freed = (r) => (r.freed || r.skipped.length ? `Freed ${size(r.freed)}. The files are still online.` : "Nothing to free: it is online only already.") + (r.skipped.length ? ` ${r.skipped.length} in use now, freed as soon as possible.` : "");

// Copies can take hours, so they run beside everything else.
const copies = new Set();
function copyTo(at, name, isDir) {
  const HERE = "", others = [...accounts].sort((x, y) => (x.name === current) - (y.name === current));
  const where = h("select", {},
    others.map((a) => h("option", { value: a.name }, `${PROVIDERS[a.provider]} (${a.email})`)), h("option", { value: HERE }, "This computer"));
  const input = h("input", { placeholder: "Documents/Work" });
  const folder = h("label", {}, "Folder", input, h("small", {}, "Created if it does not exist. Leave empty for the top of the drive."));
  const over = h("input", { type: "checkbox", "aria-label": "Replace different files with the same name" });
  const gone = h("input", { type: "checkbox", "aria-label": "Delete the originals after their copies were checked" });
  // Between two drives, a move in the background is the better way for a folder.
  const way = (value, title, text) => h("label", { class: "choice" }, h("input", { type: "radio", name: "way", value, onchange: fit }), h("span", {}, h("b", {}, title), h("small", {}, text)));
  const ways = h("fieldset", { "aria-label": "How" },
    way("migrate", "In the background", "Best for large folders. Goes straight from drive to drive without filling this device, and continues after a break or a restart."),
    way("copy", "Right now", "Best for a few files. Keep this app open until it is finished."));
  ways.querySelector(`[value=${isDir ? "migrate" : "copy"}]`).checked = true;
  const drop = h("div", { class: "bar" }, gone, h("span", {}, "Delete the originals after their copies were checked"));
  const chosen = () => ways.querySelector(":checked").value;
  const moves = () => where.value !== HERE && where.value !== current && chosen() === "migrate";
  function fit() {
    folder.hidden = where.value === HERE;
    ways.hidden = where.value === HERE || where.value === current;
    drop.hidden = !moves();
  }
  where.onchange = fit;
  fit();
  modal(h("h2", {}, `Copy ${name}`), h("label", {}, "Copy to", where), folder, ways, drop,
    h("div", { class: "bar" }, over, h("span", {}, "Replace different files with the same name")),
    h("small", {}, "Google Docs, Sheets and Slides become Office files."),
    actions("Copy", async () => {
      const into = where.value === HERE ? await pickFolder() : `${where.value}:${input.value.trim()}`;
      if (!into) return false;
      const args = [moves() ? "migrate" : "copy", at, into];
      if (isDir) args.push("--recursive");
      if (over.checked) args.push("--overwrite");
      if (moves()) {
        if (gone.checked) args.push("--delete-source", "--yes");
        await cdx(...args);
        settings = false; tab = "activity";
        return;
      }
      copies.add(name);
      cdx(...args).then((r) => toast(`Copied ${r.files} files (${size(r.bytes)}) to ${r.target}`), (e) => toast(`${name}: ${e}`))
        .finally(() => { copies.delete(name); refresh(); });
    }, "Starting…"));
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

// Moves concern two drives, and show with both.
function movesOf(a) {
  const all = activity.flatMap((v) => (v.running ? v.moves ?? [] : stoppedMoves.filter((j) => j.to.startsWith(`${v.name}:`))));
  return all.filter((j) => j.from.startsWith(`${a.name}:`) || j.to.startsWith(`${a.name}:`)).map((j) => {
    const act1 = (icon, text, what, done) => small(icon, text, () => act(`${text}…`, ["migrate", what, j.id], done), text);
    const end = () => modal(h("h2", {}, "End this move?"), h("p", {}, "Files that arrived stay there. The rest stays where it is."),
      actions("End move", async () => { await cdx("migrate", "cancel", j.id); }, "Ending…", "danger"));
    const go = j.state === "paused" || j.state === "stopped" || (j.state === "done" && j.failed > 0);
    return move(j, h("div", { class: "bar" }, go ? act1("play", j.state === "done" ? "Try the rest again" : "Continue", "continue", "It goes on") : j.state !== "done" && act1("pause", "Pause", "pause", "Paused"),
      j.state === "done" ? act1("done", "Clear from the list", "cancel", "Cleared") : small("trash", "End this move", end, "End this move", "bad")));
  });
}
let days = 3, stoppedMoves = [], traffic = { parallel: 3, down: 0, up: 0 };

function activityView(a) {
  const v = activity.find((x) => x.name === a.name);
  const moves = movesOf(a);
  const rows = (list) => list.map((t) => transfer(t, a, { where: true, cancel: (at) => act("Cancelling…", ["cancel", at], `${t.path.split("/").pop()} is online only`),
    hold: (at, on) => act(on ? "Pausing…" : "Going on…", [on ? "pause" : "resume", at], `${t.path.split("/").pop()} ${on ? "is paused" : "goes on"}`) }));
  if (!v?.running) return h("div", {}, moves, h("p", { class: "dim" }, "Start this drive to see what it is doing."), history(rows));
  return h("div", {}, moves, v.transfers.length ? rows(v.transfers) : !moves.length && h("p", { class: "dim" }, "Nothing is on its way."), v.waiting ? h("p", { class: "dim" }, `${v.waiting} more waiting`) : "",
    history(rows, v.recent, v.transfers));
}
// What was done, by day. The newest come with the report of what happens now.
const sameDay = (x, y) => new Date(x).toDateString() === new Date(y).toDateString();
function history(rows, recent = [], now = []) {
  const busy = new Set(now.map((t) => t.direction + t.path)); // paused or still coming, so already in the list above
  const list = new Map([...(past?.name === current ? past.files : []), ...recent].map((t) => [t.direction + t.path, t]));
  const all = [...list.values()].filter((t) => !t.partial || !busy.has(t.direction + t.path)).sort((x, y) => new Date(y.ended) - new Date(x.ended)).slice(0, 300), out = [];
  all.forEach((t, i) => {
    if (!i || !sameDay(t.ended, all[i - 1].ended)) {
      const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
      out.push(h("h3", { class: "past" }, sameDay(t.ended, new Date()) ? "Today" : sameDay(t.ended, yesterday) ? "Yesterday" : new Date(t.ended).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })));
    }
    out.push(rows([t]));
  });
  return out.flat();
}

// Deleted files, as far as the cloud lets an app see them.
function trashView(a) {
  if (!a.running) return h("p", { class: "dim" }, "Start this drive to see its trash.");
  if (bin?.name !== a.name) return h("p", { class: "dim" }, "Loading the trash…");
  const web = bin.web && btn(a.provider === "google" ? "Open in Google Drive" : "Open the recycle bin", () => invoke("open_trash", { url: bin.web }).catch((e) => toast(String(e))));
  const note = bin.error || (!bin.restores ? "Microsoft lets no app restore files in work and school accounts. You can restore them in the recycle bin on its website."
    : !bin.all ? "These were deleted from this drive on this device. Files deleted elsewhere are in the recycle bin on the website." : "Restored files go back to where they were. Google deletes them for good after 30 days.");
  const back = async (t) => { await act(`Restoring ${t.name}…`, ["trash", "restore", `${a.name}:${t.id}`], `${t.name} is back in ${t.folder || PROVIDERS[a.provider]}`); binAt = 0; list(); };
  return h("div", {}, h("div", { class: "bar" }, h("p", { class: bin.error ? "error grow" : "dim grow" }, note), web),
    bin.items.length ? h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Was in"), h("th", { class: "size" }, "Size"), h("th", { class: "date" }, "Deleted"), h("th", {}, ""))),
      h("tbody", {}, bin.items.slice(0, 500).map((t) => h("tr", {},
        h("td", {}, h("div", { class: "file" }, picture(t.name, t.dir), h("span", { class: "cut", title: t.name }, t.name))),
        h("td", {}, h("span", { class: "words", title: t.folder }, t.folder || PROVIDERS[a.provider])),
        h("td", { class: "num size" }, size(t.size)),
        h("td", { class: "num date" }, t.deleted ? new Date(t.deleted).toLocaleDateString() : "–"),
        h("td", { class: "act" }, bin.restores && h("button", { type: "button", class: "restore", disabled: busy.has(["trash", "restore", `${a.name}:${t.id}`].join("\n")), "aria-label": `Restore ${t.name}`, onclick: () => back(t) }, sign("restore"), "Restore"))))))
      : !bin.error && bin.restores && h("p", { class: "dim" }, "Nothing was deleted lately."));
}

function menuState(r) { menuOn = r.menu; needsAddOn = !!r.setup; render(); }
async function setup() {
  const r = await act("Installing the add-on…", ["menu", "setup"], "Installed. Open Files again to see the markers.");
  if (r) menuState(r);
}

const invoke = (...a) => window.__TAURI__.core.invoke(...a);
// New versions. Nothing is installed before the user says so.
const offered = () => update?.available && ["app", "flatpak"].includes(update.how);
function gotUpdate(u) {
  update = u;
  showNewer();
  if (settings && !$("dialog").open) render();
}
async function lookNow() {
  if (looking) return;
  looking = true; render();
  try {
    gotUpdate(await invoke("look_for_update", { now: true }));
    if (!update.available) toast(`Version ${update.current} is the newest`);
  } catch (e) { toast(String(e)); }
  looking = false; dismissed = ""; showNewer(); render();
}
let restartOnly = false, updating = false, dismissed = "";
async function installUpdate() {
  if (updating || !offered()) return;
  if (copies.size) return toast(`Wait until ${[...copies].join(", ")} is copied. The update would stop it.`);
  updating = true; showNewer(); render();
  try {
    await cdx("update");
    await invoke("restart");
  } catch (e) {
    updating = false; showNewer(); render();
    toast(String(e));
  }
}
function showNewer() {
  const bar = $("newer"), go = (text, run) => h("button", { type: "button", class: "primary", onclick: run }, text);
  bar.hidden = !updating && !restartOnly && !(offered() && dismissed !== update.latest);
  if (bar.hidden) return bar.replaceChildren();
  const kids = updating ? [h("div", { class: "wait", "aria-hidden": "true" }), h("span", {}, h("b", {}, `Updating to version ${update.latest}…`), " This app opens again by itself.")]
    : restartOnly ? [sign("download"), h("span", {}, h("b", {}, "A new version was installed."), " Restart the app to use it."), go("Restart", () => invoke("restart"))]
    : [sign("download"), h("span", {}, h("b", {}, `Version ${update.latest} is ready.`), " Your drives keep working while it installs."),
      btn("What's new", () => invoke("news").catch((e) => toast(String(e))), "quiet"), go("Update", installUpdate),
      small("close", "Not now", () => { dismissed = update.latest; showNewer(); }, "Hide this until the app starts again")];
  // The same words again must not take the focus away or be read aloud again.
  const now = kids[1].textContent;
  if (bar.dataset.now === now && bar.children.length) return;
  bar.dataset.now = now;
  bar.replaceChildren(...kids);
}

const row = (i, t, d, c) => h("div", { class: "row" }, typeof i === "string" ? sign(i) : i, h("div", {}, h("h3", {}, t), h("p", { class: "dim" }, d)), c);
const check = (label, on, change) => {
  const c = h("input", { type: "checkbox", "aria-label": label, onchange: (e) => change(e.target.checked) });
  c.checked = on;
  return c;
};
function limit(a) {
  const G = 2 ** 30, options = [5, 10, 20, 50, 100, 200].map((g) => [g * G, `${g} GB`]);
  if (a.cacheLimit && !options.some(([v]) => v === a.cacheLimit)) options.push([a.cacheLimit, size(a.cacheLimit)]);
  options.sort((x, y) => x[0] - y[0]).push([0, "No limit"]);
  return h("select", { "aria-label": `Space limit for ${a.email}`, onchange: (e) => act("Saving…", ["limit", a.name, e.target.value === "0" ? "off" : `${e.target.value}B`], "Space limit saved") },
    options.map(([v, t]) => h("option", { value: v, selected: v === a.cacheLimit }, t)));
}

const atOnce = () => h("select", { "aria-label": "Files downloaded at the same time", onchange: (e) => act("Saving…", ["parallel", e.target.value], "Saved") },
  Array.from({ length: 10 }, (_, i) => h("option", { value: i + 1, selected: i + 1 === traffic.parallel }, `${i + 1}${i ? " files" : " file"}`)));
function speedLimit(way, label) {
  const now = traffic[way], K = 1024, M = K * K, options = [250 * K, 500 * K, M, 2 * M, 5 * M, 10 * M, 20 * M, 50 * M];
  if (now && !options.includes(now)) options.push(now);
  return h("select", { "aria-label": label, onchange: (e) => act("Saving…", ["speed", `--${way}`, e.target.value === "0" ? "off" : `${e.target.value}B`], "Speed limit saved") },
    [0, ...options.sort((x, y) => x - y)].map((v) => h("option", { value: v, selected: v === now }, v ? `${size(v)}/s` : "No limit")));
}

function settingsView(a) {
  return h("div", {},
    row("disk", "Space on this device", "Above this, the least recently used files go back to online only. Kept files always stay.", limit(a)),
    row("power", "Start this drive at login", "It appears without opening this app.",
      check("Start this drive at login", a.autostart, (on) => act("Saving…", ["autostart", a.name, on ? "on" : "off"], on ? "Starts when you log in" : "No longer starts at login"))),
    row("folder", "Folder", a.mountpoint, btn("Open", () => act("Opening…", ["open", a.name], "Opened"), "", { disabled: !a.running })),
    a.provider === "onedrive" && !a.full && row("shared", "Folders shared with you", "This account opens only your own files. Allow more to also open folders that others shared with you, if your company permits it.", btn("Allow…", () => signIn("onedrive", [], a))),
    row("leave", "Sign out", "Removes the drive from this device. Your online files are not changed.", btn("Sign out", () => signOut(a), "bad")));
}

/// What applies to the whole app, opened from the bottom left.
function appSettings() {
  const free = accounts.find((a) => a.live?.diskFree > 0)?.live.diskFree;
  const start = async (on) => {
    try {
      atLogin = await invoke("at_login", { on });
      for (const a of accounts) if (a.autostart !== on) await cdx("autostart", a.name, on ? "on" : "off");
      toast(on ? "Starts when you log in" : "No longer starts at login");
    } catch (x) { toast(String(x)); }
    refresh();
  };
  return h("div", {},
    h("div", { class: "bar" }, h("div", { class: "grow" }, h("h2", {}, "Settings"), busy.size ? h("p", { class: "dim" }, [...busy.values()].pop()) : "")),
    row("power", "Start at login", "Your drives and the icon in the bar come up by themselves.", check("Start at login", atLogin !== "off" && accounts.every((a) => a.autostart), start)),
    atLogin === "blocked" && h("div", { class: "notice" }, sign("problem"), h("span", {}, "Your Mac blocks this. In System Settings, under Login Items & Extensions, turn on Cloud-Drive-X."),
      btn("Open System Settings", () => invoke("login_settings").catch((e) => toast(String(e))), "primary")),
    row("menu", "Right-click actions", "Free up space, keep, share, copy and delete from your file manager.",
      check("Right-click actions", menuOn, async (on) => { const r = await act("Saving…", ["menu", on ? "on" : "off"], "Right-click actions updated"); if (r) menuState(r); })),
    needsAddOn && row("menu", "Markers in Files", "Ubuntu and other GNOME systems need a small add-on to show which files are online. Your system asks for your password, then Files restarts.", iconBtn("down", "Install", setup, "primary", { disabled: busy.has("menu\nsetup") })),
    h("h3", { class: "past" }, "Internet use"),
    h("p", { class: "dim" }, "These count for all your drives together."),
    row("sync", "Files at the same time", "How many files download at once. A file you open yourself never waits for the others.", atOnce()),
    row("down", "Download speed", "The most syncing may use, so your other apps stay fast.", speedLimit("down", "Download speed limit")),
    row("up", "Upload speed", "The most syncing may use to send your changes.", speedLimit("up", "Upload speed limit")),
    accounts.length > 0 && h("h3", { class: "past" }, "Activity"),
    accounts.length > 0 && row("clock", "Keep the history for", "How long finished uploads and downloads stay in the Activity tab.",
      h("select", { "aria-label": "Keep the history for", onchange: (e) => act("Saving…", ["history", "--days", e.target.value], "Saved") },
        [...new Set([1, 2, 3, 7, 14, 30, days])].sort((x, y) => x - y).map((n) => h("option", { value: n, selected: n === days }, n === 1 ? "1 day" : `${n} days`)))),
    accounts.length > 0 && h("h3", { class: "past" }, "Space on this device"),
    accounts.length > 0 && h("p", { class: "dim" }, `The most each drive may use here${free ? `. This device has ${size(free)} free` : ""}. Above the limit, files that are safely online and that you used least go back to online only.`),
    accounts.map((a) => row(logo(a.provider), PROVIDERS[a.provider], `${a.email}${a.running ? `, using ${size(a.live.localUsed)}` : ""}`, limit(a))),
    h("h3", { class: "past" }, "Updates"),
    row("download", update?.current ? `Version ${update.current}` : "This app", update?.how === "brew" ? "Installed with Homebrew, which also updates it." : offered() ? `Version ${update.latest} is ready.` : "It looks for a new version by itself and asks before it installs one.",
      update?.how === "brew" ? space() : offered() ? btn(updating ? "Updating…" : "Update", installUpdate, "primary", { disabled: updating }) : btn(looking ? "Looking…" : "Check for updates", lookNow, "", { disabled: looking })),
    h("h3", { class: "past" }, "Privacy"), privacy());
}
const BIN = { google: "the trash in Google Drive", onedrive: "the recycle bin in OneDrive" };
function remove(a, at, name, dir) {
  const cloud = PROVIDERS[a.provider];
  modal(h("h2", {}, `Delete ${name}?`), h("p", {}, `This deletes ${dir ? "the folder and everything in it" : "the file"} from this device and from ${cloud}. You can restore it in the Trash tab, or from ${BIN[a.provider] ?? "the trash online"}.`),
    h("p", { class: "dim" }, "To only remove the copy on this device, use Free up space."),
    actions("Delete", async () => { await cdx("delete", "--yes", at); binAt = 0; toast(`${name} was deleted`); }, "Deleting…", "danger"));
}
function signOut(a) {
  modal(h("h2", {}, `Sign out of ${a.email}?`), h("p", {}, "The drive disappears from this device. Your online files are not changed."),
    actions("Sign out", async () => { const r = await cdx("logout", a.name); toast(`Signed out of ${a.email}` + (r.left ? `. Files that may not be online yet were kept in ${r.left}` : "")); }));
}

// The two services, as large buttons.
const services = (pick) => h("div", { class: "services" }, ["google", "onedrive"].map((k) => h("button", { type: "button", onclick: () => pick(k) }, logo(k, "big"), h("b", {}, PROVIDERS[k]))));

// What the app does with their files, shown wherever people sign in.
const privacy = () => h("p", { class: "privacy" }, "Cloud-Drive-X can see, change and delete the files in the drive you add, so that they work as a folder. Files and sign-in go only between this device and Google or Microsoft, never to us. ",
  h("button", { type: "button", onclick: openPrivacy }, "Privacy policy"));
const openPrivacy = () => window.__TAURI__.core.invoke("privacy").catch((e) => toast(String(e)));

function login() {
  const f = {};
  const field = (key, label, hint, type = "text") => h("label", {}, label, (f[key] = h("input", { type, autocomplete: "off" })), hint && h("small", {}, hint));
  modal(h("h2", {}, "Add account"), h("p", { class: "dim" }, "Where are your files?"),
    services((kind) => signIn(kind, [["name", "--name"], ["id", "--client-id"], ["secret", "--client-secret"]].filter(([k]) => f[k].value.trim()).map(([k, flag]) => `${flag}=${f[k].value.trim()}`))),
    privacy(),
    h("details", {}, h("summary", {}, "Advanced"),
      field("name", "Account name", "A short name for the command line, for example work."),
      field("id", "Your own client ID"), field("secret", "Your own client secret", null, "password")),
    h("div", { class: "bar end" }, btn("Cancel", close)));
}

// Only the newest sign-in may change the dialog; closing it ends the wait.
let signing = 0;
async function signIn(kind, extra = [], again = null) {
  const me = ++signing, service = PROVIDERS[kind], live = () => me === signing;
  const step = (title, text, ...rest) => {
    modal(h("div", { class: "step" }, logo(kind, "big"), h("h2", {}, title), h("p", { class: "dim", role: "status" }, text)), ...rest);
    $("dialog").onclose = () => { signing++; $("dialog").onclose = null; window.__TAURI__.core.invoke("login_cancel"); };
  };
  const wait = () => h("div", { class: "wait", "aria-hidden": "true" });
  // Where a company lets only an admin allow full access, Microsoft's page is a dead end.
  const less = kind === "onedrive" && !again && !extra.includes("--limited");
  const limited = () => btn("Continue with my own files only", () => signIn(kind, [...extra, "--limited"]), "wide");
  const help = () => btn("Get it approved", () => invoke("work_help").catch((e) => toast(String(e))));
  const blocked = "Does Microsoft still say that an admin must approve? Then your company or school allows no new apps by itself. Its admin can approve Cloud-Drive-X once, for everyone. The page has a ready link to send.";
  step("Continue in your browser", `Sign in to ${service} in the page that just opened. This window continues by itself.`, wait(),
    less && h("div", { class: "aside" }, h("p", { class: "dim" }, "Does Microsoft say that an admin must approve? You can go on with less access: everything works, except folders that others shared with you."), limited()),
    kind === "onedrive" && !less && h("div", { class: "aside" }, h("p", { class: "dim" }, blocked), help()),
    h("div", { class: "bar end" }, btn("Open the page again", () => window.__TAURI__.core.invoke("login_again").catch((e) => toast(String(e)))), btn("Cancel", close)));
  let a;
  try {
    a = await cdx("login", kind, ...extra, ...(again ? ["--again", again.name] : []));
    if (!live()) return refresh();
    if (again) { close(); toast("Folders shared with you can open now"); return refresh(); }
    current = a.name; dir = ""; entries = null;
    step("Setting up your drive", `Signed in as ${a.email}.`, wait());
    await cdx("up", a.name);
    menuState(await cdx("menu", "status")); // sign-in adds it
    await refresh();
    if (!live()) return;
    step(`${service} is ready`, `Your files are in your file manager, in ${a.mountpoint.split("/").pop()}. They download when you open them.`,
      h("div", { class: "bar end" }, btn("Done", close), iconBtn("folder", "Open folder", () => { close(); act("Opening…", ["open", a.name], "Opened"); }, "primary")));
  } catch (e) {
    if (!live()) return;
    if (a) await refresh();
    const no = /denied|declined|consent|AADSTS(65|90)/i.test(String(e));
    step(a ? "Your drive didn't start" : "Sign-in didn't finish", again && no ? "Your company or you did not allow it. The drive keeps working with your own files." : plain(String(e), service),
      less && !a && no && h("div", { class: "aside" }, h("p", { class: "dim" }, "You can also go on with less access: everything works, except folders that others shared with you."), limited()),
      kind === "onedrive" && !less && !a && no && h("div", { class: "aside" }, h("p", { class: "dim" }, blocked), help()),
      h("div", { class: "bar end" }, btn("Close", close), btn("Try again", a ? () => { close(); act("Starting…", ["up", a.name], "Drive started"); } : () => signIn(kind, extra, again), "primary")));
  }
}
// What went wrong, for someone who has never seen a terminal.
function plain(e, service) {
  if (e.includes("own-keys")) return "This copy of Cloud-Drive-X was made for testing and can't sign in. Install the released version.";
  if (/denied|declined/i.test(e)) return "The sign-in was declined. Try again and allow access.";
  if (/address already in use|auth webserver/i.test(e)) return "Another sign-in is still waiting. Close it, then try again.";
  if (/is already used by/.test(e)) return "This account is already added.";
  if (/no such host|dial tcp|timeout|network|unreachable/i.test(e)) return `Can't reach ${service}. Check your internet connection and try again.`;
  if (/has no OneDrive/.test(e)) return "This Microsoft account has no OneDrive. Try another account.";
  return e;
}

const close = () => $("dialog").close();
function modal(...kids) {
  $("dialog").replaceChildren(h("form", { onsubmit: (e) => e.preventDefault() }, kids));
  if (!$("dialog").open) $("dialog").showModal();
}
// The action's error stays in the dialog, beside what caused it.
function actions(label, run, waiting = "Working…", cls = "primary") {
  const err = h("p", { class: "error", role: "alert", hidden: true }), ok = h("button", { class: cls, type: "submit" }, label);
  ok.onclick = async () => {
    ok.disabled = true; ok.textContent = waiting; err.hidden = true;
    try {
      if ((await run()) !== false) close();
      refresh();
    } catch (e) {
      err.textContent = String(e); err.hidden = false;
    }
    ok.disabled = false; ok.textContent = label;
  };
  return h("div", {}, err, h("div", { class: "bar end" }, btn("Cancel", close), ok));
}

// A pause of this drive, or of all of them.
async function setPause(what, done) {
  try { await what(); toast(done); } catch (e) { toast(String(e)); }
  refresh();
}
function pauseMenu(a) {
  const all = h("input", { type: "checkbox", "aria-label": "Pause all my drives" });
  const others = accounts.filter((b) => b.running).length > 1;
  modal(h("h2", {}, "Pause syncing"), h("p", { class: "dim" }, "Your changes stay on this device and are sent afterwards. Nothing downloads meanwhile, so files that are online only do not open."),
    h("div", { class: "pauses" }, PAUSES.map(([text, time]) => h("button", { type: "button", onclick: () => { $("dialog").close(); setPause(() => pause(time, all.checked ? "" : a.name), "Syncing is paused"); } }, text))),
    others && h("div", { class: "bar" }, all, h("span", {}, "Pause all my drives")),
    h("div", { class: "bar end" }, h("button", { type: "button", onclick: () => $("dialog").close() }, "Cancel")));
}
function stateText(a) {
  if (!a.running) return "Stopped";
  const live = activity.find((x) => x.name === a.name)?.transfers ?? [], n = (d) => live.filter((t) => t.direction === d && !t.paused && !t.waiting).length;
  const moving = moveText(n("up"), n("down"));
  if (moving) return moving;
  if (a.paused) return a.live.uploading ? `${pausedText(a)}, ${a.live.uploading} waiting` : pausedText(a);
  if (a.live.offline) return a.live.uploading ? `No internet, ${a.live.uploading} waiting` : "No internet";
  if (a.live.uploading) return "Syncing";
  return a.live.activity || "Up to date";
}
function render() {
  // Rebuilding would close an open menu under the user's cursor.
  if (document.activeElement?.tagName === "SELECT" && $("main").contains(document.activeElement)) return;
  if (pressing(render)) return;
  // The keyboard stays on its button.
  const at = document.activeElement, name = at?.tagName === "BUTTON" && $("main").contains(at) && nameOf(at);
  draw();
  if (name) [...$("main").querySelectorAll("button")].find((b) => nameOf(b) === name)?.focus({ preventScroll: true });
}
const nameOf = (b) => b.getAttribute("aria-label") || b.textContent;
function draw() {
  $("accounts").replaceChildren(...accounts.map((a) => h("button", { class: "account", "aria-current": String(!settings && a.name === current), onclick: () => { current = a.name; binAt = 0; go(""); } },
    logo(a.provider), h("span", {}, PROVIDERS[a.provider], h("small", { title: a.email }, a.email), h("small", {}, stateText(a)),
      a.running && a.live.cloudTotal > 0 && meter(a.live.cloudUsed, a.live.cloudTotal, `Space used in ${PROVIDERS[a.provider]}`)))));
  $("settings").setAttribute("aria-current", String(settings));
  if (settings) return $("main").replaceChildren(appSettings());
  const a = account();
  if (!a) {
    $("main").replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Your cloud files, in your file manager"),
      h("p", { class: "dim" }, "Choose where your files are and sign in. They appear as a normal folder and download when you open them."),
      services((k) => signIn(k)), privacy()));
    return;
  }
  const views = { files: ["Files", filesView, "folder"], activity: ["Activity", activityView, "activity"], trash: ["Trash", trashView, "trash"], settings: ["Settings", settingsView, "settings"] };
  const l = a.live;
  $("main").replaceChildren(
    h("div", { class: "bar top" }, logo(a.provider, "big"),
      h("div", { class: "grow" }, h("h2", {}, PROVIDERS[a.provider]), h("p", { class: "dim cut", title: a.email }, a.email)),
      a.running && iconBtn("folder", "Open folder", () => act("Opening…", ["open", a.name], "Opened"), "primary", { title: a.mountpoint.split("/").pop() }),
      a.running && !a.paused && small("sync", "Check for changes now", () => act("Checking…", ["sync", a.name], "Checking for changes"), "Check now"),
      a.running && !a.paused && iconBtn("pause", "Pause", () => pauseMenu(a)),
      a.running ? iconBtn("stop", "Stop", () => act("Finishing uploads and stopping…", ["down", a.name], "Drive stopped"), "", { disabled: doing(a, "down") })
        : iconBtn("play", "Start", () => act("Starting…", ["up", a.name], "Drive started"), "primary", { disabled: doing(a, "up", "down") })),
    h("p", { class: "dim now", role: "status" }, [...busy.values()].pop() || [stateText(a), a.running && l.localUsed > 0 && `${size(l.localUsed)} on this device`, a.running && l.cloudTotal > 0 && `${size(l.cloudUsed)} of ${size(l.cloudTotal)} used online`].filter(Boolean).join("  ·  ")),
    a.running && a.paused ? h("div", { class: "notice" }, sign("pause"), h("span", {}, `${pausedText(a)}. Changes stay on this device and are sent afterwards. Online only files open again when you resume.`),
      h("button", { type: "button", class: "primary", onclick: () => setPause(() => resume(a.name), "Syncing goes on") }, "Resume")) : "",
    a.running && !a.paused && l.offline ? h("div", { class: "notice" }, sign("offline"), h("span", {}, "No internet connection. Keep working: your changes stay on this device and are sent by themselves when it is back.")) : "",
    copies.size ? h("p", { class: "dim" }, `Copying ${[...copies].join(", ")}. Keep this app open.`) : "",
    l?.error ? h("p", { class: "error" }, l.error) : "",
    needsAddOn ? h("div", { class: "notice" }, sign("menu"), h("span", {}, "Files can't show which of your files are online yet."), btn("Install the add-on", setup, "", { disabled: busy.has("menu\nsetup") })) : "",
    h("div", { class: "tabs", role: "tablist" }, Object.entries(views).map(([k, [t, , i]]) => iconBtn(i, t, () => { tab = k; entries = null; render(); list(); }, "", { role: "tab", "aria-selected": String(tab === k) }))),
    views[tab][1](a));
}

$("add").prepend(sign("plus"));
$("add").onclick = login;
$("settings").prepend(sign("settings"));
$("settings").onclick = () => { settings = true; render(); refresh(); };
cdx("menu", "status").then(menuState, () => {});
invoke("at_login", { on: null }).then((v) => { atLogin = v; render(); }, () => {});
refresh();
setInterval(() => { if (!document.hidden && !$("dialog").open) refresh(); }, 5000);
// Reports come several times a second while files move. The page is built again
// only when something else than a number changed.
window.__TAURI__.event.listen("activity", ({ payload }) => {
  remember(payload);
  const now = shape(payload);
  activity = payload;
  for (const a of accounts) { // the panel may have paused it
    const v = payload.find((x) => x.name === a.name);
    if (v) [a.paused, a.pausedUntil] = [v.paused, v.pausedUntil];
  }
  if (now === shown) return;
  shown = now;
  if (!$("dialog").open) render();
});
const newer = async () => { restartOnly = await invoke("newer"); showNewer(); };
newer();
setInterval(newer, 10000);
invoke("look_for_update", { now: false }).then((u) => u && gotUpdate(u), () => {});
window.__TAURI__.event.listen("update", ({ payload }) => gotUpdate(payload));
window.__TAURI__.event.listen("ask-update", installUpdate);
// Coming back from System Settings.
addEventListener("focus", () => invoke("at_login", { on: null }).then((v) => { if (v !== atLogin) { atLogin = v; render(); } }, () => {}));
