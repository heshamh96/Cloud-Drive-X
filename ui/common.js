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

// One file on its way, or one that arrived. twin: another account has the same provider, so name this one. where: also show its folder.
export function transfer(t, a, { twin, where } = {}) {
  const name = t.path.split("/").pop(), cloud = PROVIDERS[a.provider] + (twin ? ` (${a.email})` : ""), over = !!t.ended;
  const amount = t.size > 0 ? `${Math.min(100, Math.floor((100 * t.done) / t.size))}%` : size(t.done);
  const whole = !over && t.size > 0 && h("span", { class: "whole" }, ` of ${size(t.size)}`);
  return h("div", { class: "transfer", title: t.path }, picture(name, false),
    h("div", {}, h("h3", {}, name),
      h("p", { class: t.error ? "state error" : "state dim" }, logo(a.provider, "tiny"),
        h("span", {}, t.error ? `Not ${DID[t.direction].toLowerCase()} ${cloud}: ${t.error}` : `${(over ? DID : DOING)[t.direction]} ${cloud} · ${over ? ago(t.ended) : amount}`, !t.error && whole)),
      where && h("p", { class: "state dim path" }, sign("folder"), h("span", {}, [PROVIDERS[a.provider], ...t.path.split("/").slice(0, -1)].join(" › "))),
      !over && t.size > 0 && h("progress", { max: t.size, value: t.done, "aria-label": name })),
    h("span", { class: `way ${t.error ? "bad" : over ? "done" : ""}` }, sign(t.error ? "problem" : over ? "done" : t.direction)));
}
