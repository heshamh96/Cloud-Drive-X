import { picture, logo, sign } from "./icons.js";

export const cdx = (...args) => window.__TAURI__.core.invoke("cdx", { args });

// Builds elements without innerHTML, so a file name can never become markup.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) e[k] = v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
// A click counts only if its button is still there when the mouse goes up. So
// whatever draws the page again waits for that.
let pressed = false, timer;
const later = new Set();
const release = (after) => {
  clearTimeout(timer); // only the newest press counts
  timer = setTimeout(() => {
    pressed = false;
    const all = [...later];
    later.clear();
    for (const draw of all) draw();
  }, after);
};
addEventListener("pointerdown", () => { pressed = true; release(3000); }, true); // a menu may keep the end to itself
for (const e of ["pointerup", "pointercancel", "blur"]) addEventListener(e, () => { if (pressed) release(60); }, true); // after the click
// Whether draw has to wait. It is called again then.
export const wait = (draw) => pressed && !!later.add(draw);

export const PROVIDERS = { google: "Google Drive", onedrive: "OneDrive", local: "Test drive" };

export function size(n) {
  if (n == null || n < 0) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}

const DOING = { up: "Uploading to", down: "Downloading from" }, DID = { up: "Uploaded to", down: "Downloaded from" };
const units = [["day", 86400], ["hour", 3600], ["minute", 60]], words = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(time) {
  const s = (Date.now() - new Date(time)) / 1000, u = units.find(([, n]) => s >= n);
  return u ? words.format(-Math.floor(s / u[1]), u[0]) : "just now";
}

// Bars that move evenly. Reports arrive a few times a second; in between, each
// bar glides towards the last one, so nothing jumps.
const glides = new Map(), calm = matchMedia("(prefers-reduced-motion: reduce)");
let last = 0;
function glide(key, done, paint) {
  let g = glides.get(key);
  if (!g) glides.set(key, (g = { shown: done, target: done, since: performance.now(), from: done, speed: 0 }));
  aim(g, done);
  if (paint) { g.paint = paint; paint(g.shown, g.speed); }
}
function aim(g, done) {
  const now = performance.now(), took = (now - g.since) / 1000;
  if (done < g.target) Object.assign(g, { shown: Math.min(g.shown, done), from: done, since: now }); // sent again after a break
  else if (took >= 1) {
    const speed = (done - g.from) / took;
    Object.assign(g, { speed: g.speed ? g.speed * 0.7 + speed * 0.3 : speed, from: done, since: now });
  }
  g.target = done;
}
function step(now) {
  const dt = Math.min(1, (now - last) / 1000);
  last = now;
  for (const [key, g] of glides) {
    if (g.paint && !g.paint.alive()) { glides.delete(key); continue; }
    if (g.speed && now - g.since > 4000) { g.speed = 0; g.paint?.(g.shown, 0); } // no news
    if (g.shown === g.target) continue;
    g.shown += (g.target - g.shown) * (calm.matches ? 1 : 1 - Math.exp(-dt / 0.35));
    if (Math.abs(g.target - g.shown) < 1) g.shown = g.target;
    g.paint?.(g.shown, g.speed);
  }
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
const painter = (el, fn) => {
  let used = false; // it is painted once before it is in the page
  return Object.assign(fn, { alive: () => (used ||= el.isConnected) ? el.isConnected : true });
};

// What is on its way, in a few words. "" if nothing is.
const files = (n) => `${n} file${n > 1 ? "s" : ""}`;
export const moveText = (up, down) => up && down ? `Uploading ${up}, downloading ${files(down)}` : up ? `Uploading ${files(up)}` : down ? `Downloading ${files(down)}` : "";
export const cancelDownload = (at) => cdx("cancel", at);
export const holdDownload = (at, on) => cdx(on ? "pause" : "resume", at);
const keyOf = (t, a) => `${a.name}|${t.direction}|${t.path}|${t.size}`;
// A file keeps its place in the list while it is paused, waits or goes on.
// Otherwise another one would slip under the mouse, and get the next click.
const places = new Map();
let next = 0;
function settle(accounts) {
  const now = Date.now();
  for (const a of accounts) {
    for (const t of a.transfers) places.set(keyOf(t, a), { at: places.get(keyOf(t, a))?.at ?? next++, seen: now });
    a.transfers.sort((x, y) => places.get(keyOf(x, a)).at - places.get(keyOf(y, a)).at);
  }
  for (const [k, p] of places) if (now - p.seen > 60000) places.delete(k); // it may be missing for a moment
}

// Takes a new report into the bars. What is shown must be built again only if
// this returns another text than last time.
export function shape(accounts) {
  settle(accounts);
  for (const a of accounts) {
    for (const t of a.transfers) if (glides.has(keyOf(t, a))) glide(keyOf(t, a), t.done);
    for (const j of a.moves ?? []) if (glides.has(j.id)) glide(j.id, j.bytesDone);
  }
  return JSON.stringify(accounts, (k, v) => (["done", "speed", "bytesDone", "filesDone"].includes(k) ? undefined : v));
}

function left(seconds) {
  if (!(seconds < 1e8)) return "";
  const [n, u] = seconds >= 172800 ? [seconds / 86400, "day"] : seconds >= 5400 ? [seconds / 3600, "hour"] : seconds >= 90 ? [seconds / 60, "minute"] : [1, "minute"];
  return `, about ${Math.round(n)} ${u}${Math.round(n) > 1 ? "s" : ""} left`;
}

// One file on its way, or one that arrived. twin: another account has the same provider, so name this one. where: also show its folder.
// cancel: ends this download. hold: pauses it, or goes on with it.
export function transfer(t, a, { twin, where, cancel, hold } = {}) {
  const name = t.path.split("/").pop(), cloud = PROVIDERS[a.provider] + (twin ? ` (${a.email})` : ""), over = !!t.ended;
  const amount = h("span", {}), speedNow = h("span", {}), words = t.paused ? "Paused" : t.waiting ? "Waiting, goes on by itself" : `${(over ? DID : DOING)[t.direction]} ${cloud}`;
  const count = (done) => (amount.textContent = t.size > 0 ? `${size(Math.min(done, t.size))} of ${size(t.size)}` : size(done));
  const bar = !over && t.size > 0 && h("progress", { max: t.size, value: t.done, "aria-label": name, class: t.paused || t.waiting ? "still" : "" });
  const e = h("div", { class: "transfer", title: t.path }, picture(name, false),
    h("div", {}, h("h3", {}, name),
      h("p", { class: t.error ? "state error" : "state dim" }, logo(a.provider, "tiny"),
        h("span", {}, t.error ? `Not ${DID[t.direction].toLowerCase()} ${cloud}: ${t.error}` : over ? `${t.partial ? `Partly downloaded, ${size(t.done)} of ${size(t.size)}` : t.direction === "up" ? "Uploaded" : "Downloaded"}${twin ? ` · ${a.email}` : ""} · ${ago(t.ended)}` : words)),
      where && h("p", { class: "state dim path" }, sign("folder"), h("span", {}, [PROVIDERS[a.provider], ...t.path.split("/").slice(0, -1)].join(" › "))),
      bar, !over && !t.error && h("p", { class: "count dim" }, amount, speedNow)),
    !over && hold && t.direction === "down" && t.cancelable && (!t.paused || t.rested) ? h("button", { type: "button", class: "small hold", title: t.rested ? "Resume this download" : "Pause this download", "aria-label": `${t.rested ? "Resume" : "Pause"} the download of ${name}`,
      onclick: (ev) => { ev.currentTarget.disabled = true; hold(`${a.name}:${t.path}`, !t.rested); } }, sign(t.rested ? "play" : "pause"))
    : h("span", { class: `way ${t.error ? "bad" : over && !t.partial ? "done" : ""}` }, sign(t.error ? "problem" : over && !t.partial ? "done" : t.paused ? "pause" : t.direction)),
    !over && t.cancelable && cancel && h("button", { type: "button", class: "small stop", title: "Cancel the download", "aria-label": `Cancel the download of ${name}`,
      onclick: (ev) => { ev.currentTarget.disabled = true; cancel(`${a.name}:${t.path}`); } }, sign("close")));
  if (t.paused || t.waiting) count(t.done);
  else if (!over) glide(keyOf(t, a), t.done, painter(e, (done, speed) => {
    if (bar) bar.value = done;
    count(done);
    speedNow.textContent = speed > 0 ? `${size(speed)}/s` : "";
  }));
  return e;
}

const STATES = { held: "Waits until syncing goes on", looking: "Looking through the files…", stopped: "Waits until its drive is started", paused: "Paused" };
// A move between two drives. buttons: what can be done with it.
export function move(j, buttons) {
  const [from, to] = [j.from, j.to].map((s) => [s.slice(0, s.indexOf(":")), s.slice(s.indexOf(":") + 1)]);
  const what = from[1].split("/").pop() || "Whole drive", over = j.state === "done";
  const line = h("p", { class: "dim" });
  const bar = h("progress", { max: Math.max(1, j.bytes), "aria-label": `Move of ${what}` });
  const problems = j.problems ?? [];
  const e = h("div", { class: "move" }, h("div", { class: "top" }, sign("migrate"),
    h("div", {}, h("h3", {}, `${what}  →  ${[drives.get(to[0]) ?? to[0], to[1]].filter(Boolean).join(" › ")}`), line), buttons),
    !over && bar,
    j.message && h("p", { class: j.state === "paused" ? "error" : "dim" }, j.message),
    j.kept > 0 && h("p", { class: "dim" }, `${j.kept} originals were kept, because they changed or their copy could not be checked.`),
    j.unchecked > 0 && h("p", { class: "dim" }, `${j.unchecked} files arrived in full, but the cloud gave no checksum to compare.`),
    problems.length > 0 && h("details", {}, h("summary", {}, `${j.failed} did not arrive`), h("ul", {}, problems.map((p) => h("li", {}, `${p.path}: ${p.error}`)))));
  glide(j.id, over ? j.bytes : j.bytesDone, painter(e, (done, speed) => {
    bar.value = done;
    const now = latest.get(j.id) ?? j, amount = `${now.filesDone.toLocaleString()} of ${now.files.toLocaleString()} files · ${size(done)} of ${size(j.bytes)}`;
    line.textContent = over ? `Finished. ${amount}` : j.state === "looking" ? STATES.looking
      : (STATES[j.state] ? `${STATES[j.state]}. ` : "") + amount + (j.state === "moving" && speed > 0 ? ` · ${size(speed)}/s${left((j.bytes - done) / speed)}` : "");
  }));
  return e;
}
const latest = new Map(), drives = new Map(); // moves as last reported, and what each account is called
export function remember(accounts) { for (const a of accounts) if (a.name) drives.set(a.name, PROVIDERS[a.provider] + (accounts.some((b) => b !== a && b.provider === a.provider) ? ` (${a.email})` : "")); for (const a of accounts) for (const j of a.moves ?? []) latest.set(j.id, j); }

// Pausing. name: one account, or none for all of them.
export const PAUSES = [["2 hours", "2h"], ["8 hours", "8h"], ["24 hours", "24h"], ["Until I resume", ""]];
export const pause = (time, name) => cdx("pause", ...(name ? [name] : []), ...(time ? ["--for", time] : []));
export const resume = (name) => cdx("resume", ...(name ? [name] : []));
export function pausedText(a) {
  if (!a.pausedUntil) return "Paused until you resume";
  const t = new Date(a.pausedUntil), today = t.toDateString() === new Date().toDateString();
  return `Paused until ${t.toLocaleString([], today ? { timeStyle: "short" } : { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}
