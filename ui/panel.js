import { cdx, h, move, PROVIDERS, remember, shape, transfer } from "./common.js";
import { logo, sign } from "./icons.js";

const { core, event } = window.__TAURI__, $ = (id) => document.getElementById(id);
document.documentElement.classList.toggle("linux", navigator.userAgent.includes("Linux"));
const hide = () => core.invoke("panel", { action: "hide" });

let shown = "", built = 0;
function show(accounts) {
  remember(accounts);
  const now = shape(accounts);
  if (now === shown && Date.now() - built < 30000) return; // only the bars move; the times are renewed now and then
  shown = now; built = Date.now();
  const twin = (a) => accounts.some((b) => b !== a && b.provider === a.provider);
  const all = (key) => accounts.flatMap((a) => a[key].map((t) => [t, a]));
  const moving = all("transfers"), recent = all("recent").sort(([x], [y]) => new Date(y.ended) - new Date(x.ended)).slice(0, 20);
  const n = (d) => moving.filter(([t]) => t.direction === d).length, waiting = accounts.reduce((s, a) => s + a.waiting, 0);
  const moves = accounts.flatMap((a) => a.moves ?? []).filter((j) => j.state !== "done");
  const problem = accounts.find((a) => a.error)?.error;
  $("summary").textContent = [n("up") && `Uploading ${n("up")}`, n("down") && `Downloading ${n("down")}`].filter(Boolean).join(", ")
    || (!accounts.length ? "No account yet" : !accounts.some((a) => a.running) ? "Drives are stopped" : problem ? "Something needs attention" : waiting ? "Syncing" : "Up to date");
  const rows = (list) => list.map(([t, a]) => transfer(t, a, { twin: twin(a) }));
  $("files").replaceChildren(...[
    problem && h("p", { class: "error" }, problem.split("\n")[0]),
    ...moves.map((j) => move(j)),
    ...rows(moving), moving.length && waiting ? h("p", { class: "dim" }, `and ${waiting} more waiting`) : null,
    recent.length && h("h2", {}, "Recently"), ...rows(recent),
    !moving.length && !moves.length && !recent.length && !problem && h("div", { class: "none" }, sign("activity"), "Files show here while they upload and download."),
  ].filter(Boolean));
  $("buttons").replaceChildren(
    ...accounts.map((a) => h("button", { type: "button", disabled: !a.running, title: `Open the folder of ${a.email}`, onclick: () => { hide(); cdx("open", a.name); } },
      logo(a.provider), h("span", {}, twin(a) ? a.name : PROVIDERS[a.provider]))),
    h("button", { type: "button", title: "Open Cloud-Drive-X", onclick: () => core.invoke("panel", { action: "open" }) }, h("img", { src: "icon.svg", alt: "" }), h("span", {}, "Open app")));
}

$("quit").append(sign("power"));
$("quit").onclick = () => core.invoke("panel", { action: "quit" });
addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
const load = () => cdx("activity").then(show, () => {});
addEventListener("focus", () => { shown = ""; load(); });
event.listen("activity", (e) => show(e.payload));
load();
