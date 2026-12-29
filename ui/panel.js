import { wait, moveText, cdx, h, cancelDownload, holdDownload, move, pause, pausedText, PAUSES, PROVIDERS, remember, resume, shape, transfer } from "./common.js";
import { logo, sign } from "./icons.js";

const { core, event } = window.__TAURI__, $ = (id) => document.getElementById(id);
document.documentElement.classList.toggle("linux", navigator.userAgent.includes("Linux"));
const hide = () => core.invoke("panel", { action: "hide" });

let shown = "", built = 0, state = { some: false, all: false }, newest = [], failed = "";
function show(accounts) {
  newest = accounts;
  if (wait(again)) return;
  remember(accounts);
  const now = shape(accounts);
  if (now === shown && Date.now() - built < 30000) return; // only the bars move; the times are renewed now and then
  shown = now; built = Date.now();
  const twin = (a) => accounts.some((b) => b !== a && b.provider === a.provider);
  const all = (key) => accounts.flatMap((a) => a[key].map((t) => [t, a]));
  const moving = all("transfers"), recent = all("recent").sort(([x], [y]) => new Date(y.ended) - new Date(x.ended)).slice(0, 20);
  const n = (d) => moving.filter(([t]) => t.direction === d && !t.paused && !t.waiting).length, waiting = accounts.reduce((s, a) => s + a.waiting, 0);
  const moves = accounts.flatMap((a) => a.moves ?? []).filter((j) => j.state !== "done");
  const running = accounts.filter((a) => a.running), held = running.filter((a) => a.paused), every = held.length > 0 && held.length === running.length;
  state = { some: running.length > 0, all: every };
  $("paused").hidden = !held.length;
  $("paused").replaceChildren(sign("pause"), h("span", {}, every && new Set(held.map(pausedText)).size === 1 ? pausedText(held[0])
    : held.map((a) => `${twin(a) ? a.name : PROVIDERS[a.provider]}: ${pausedText(a)}`).join(". ")), h("button", { type: "button", class: "primary", onclick: () => change(() => resume()) }, "Resume"));
  const offline = running.some((a) => a.offline && !a.paused);
  const problem = accounts.find((a) => a.error)?.error;
  $("summary").textContent = moveText(n("up"), n("down"))
    || (!accounts.length ? "No account yet" : !accounts.some((a) => a.running) ? "Drives are stopped" : every ? "Paused" : offline ? (waiting ? `No internet, ${waiting} waiting` : "No internet") : problem ? "Something needs attention" : waiting ? "Syncing" : "Up to date");
  const rows = (list) => list.map(([t, a]) => transfer(t, a, { twin: twin(a), cancel: (at) => change(() => cancelDownload(at)), hold: (at, on) => change(() => holdDownload(at, on)) }));
  $("files").replaceChildren(...[
    failed && h("p", { class: "error", role: "alert" }, failed),
    problem && h("p", { class: "error" }, problem.split("\n")[0]),
    ...moves.map((j) => move(j)),
    ...rows(moving), moving.length && waiting ? h("p", { class: "dim" }, `and ${waiting} more waiting`) : null,
    recent.length && h("h2", {}, "Recently"), ...rows(recent),
    !moving.length && !moves.length && !recent.length && !problem && h("div", { class: "none" }, sign("activity"), "Files show here while they upload and download."),
  ].filter(Boolean));
  $("buttons").replaceChildren(
    ...accounts.map((a) => h("button", { type: "button", disabled: !a.running, title: `Open the folder of ${a.email}`, onclick: () => { hide(); cdx("open", a.name).catch(() => core.invoke("panel", { action: "open" })); } },
      logo(a.provider), h("span", {}, twin(a) ? a.name : PROVIDERS[a.provider]))),
    h("button", { type: "button", title: "Open Cloud-Drive-X", onclick: () => core.invoke("panel", { action: "open" }) }, h("img", { src: "icon.svg", alt: "" }), h("span", {}, "Open app")));
}

const again = () => show(newest);
async function change(what) {
  menu(false);
  failed = "";
  try { await what(); } catch (e) {
    const mine = (failed = String(e));
    setTimeout(() => { if (failed === mine) { failed = ""; shown = ""; load(); } }, 8000);
  }
  shown = ""; // also gives the pressed button back
  load();
}
function menu(open) {
  const m = $("menu");
  m.hidden = !open;
  $("more").setAttribute("aria-expanded", String(open));
  if (!open) return;
  const item = (icon, text, onclick) => h("button", { type: "button", role: "menuitem", onclick }, icon ? sign(icon) : h("i", {}), text);
  m.replaceChildren(...[
    state.some && !state.all && h("p", { id: "pauses" }, "Pause syncing"),
    ...(state.some && !state.all ? PAUSES.map(([text, time], i) => item(i ? "" : "pause", text, () => change(() => pause(time)))) : []),
    state.some && state.all && item("play", "Resume syncing", () => change(() => resume())),
    state.some && h("hr"),
    item("power", "Quit", () => core.invoke("panel", { action: "quit" })),
  ].filter(Boolean));
  m.querySelector("button").focus();
}
$("more").append(sign("more"));
$("more").onclick = () => menu($("menu").hidden);
addEventListener("pointerdown", (e) => { if (!$("menu").hidden && !e.target.closest("#menu, #more")) menu(false); });
addEventListener("blur", () => menu(false));
addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if ($("menu").hidden) hide(); else { menu(false); $("more").focus(); } }
  if (!$("menu").hidden && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    const all = [...$("menu").querySelectorAll("button")], i = all.indexOf(document.activeElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
    e.preventDefault();
  }
});
const load = () => cdx("activity").then(show, () => {});
addEventListener("focus", () => { shown = ""; load(); });
event.listen("activity", (e) => show(e.payload));
function offer(u) {
  $("update").hidden = !(u?.available && ["app", "flatpak"].includes(u.how));
  $("update").replaceChildren(sign("download"), h("span", {}, `Version ${u?.latest} is ready`), h("button", { type: "button", class: "primary", onclick: () => core.invoke("panel", { action: "update" }) }, "Update"));
}
event.listen("update", (e) => offer(e.payload));
core.invoke("look_for_update", { now: false }).then(offer, () => {});
load();
