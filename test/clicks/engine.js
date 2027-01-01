// A made-up engine: slow answers, a stuck one, and a report 5 times a second that changes the page.
const calls = (window.calls = []), listeners = (window.listeners = {}); window.stuck = new Set(); window.delay = 400;
const now = new Date().toISOString();
const st = (window.st = { paused: false, running: true, resting: false, full: true, none: false, moves: [], more: [] });
const acc = () => st.none ? [] : [{ name: "g", provider: "google", email: "me@example.com", mountpoint: "/home/me/cdx-me-Gdrive", kept: ["Kept"], autostart: true, cacheLimit: 0, paused: st.paused, running: st.running, live: { localUsed: 5e7, cloudTotal: 1e12, cloudUsed: 1e9, uploading: 0, diskFree: 1e11 } },
  { name: "o", provider: "onedrive", email: "you@example.com", mountpoint: "/home/me/cdx-you-onedrive", kept: [], autostart: true, cacheLimit: 0, paused: false, running: true, full: st.full, live: { localUsed: 5e7, cloudTotal: 1e12, cloudUsed: 1e9, uploading: 0 } }];
let n = 0;
const act = window.act = () => { n++; return st.none ? [] : [{ name: "g", provider: "google", email: "me@example.com", running: st.running, paused: st.paused, waiting: n % 7, moves: [], recent: [{ path: `x/${n}.txt`, direction: "up", size: 10, done: 10, ended: now }], transfers: ["a", "b", "c"].map((x) => ({ path: `Films/${x}.mp4`, direction: "down", size: 1e9, done: n * 1e6, cancelable: true, paused: x === "a" && st.resting, rested: x === "a" && st.resting })).sort((x, y) => x.paused - y.paused) }, { name: "o", provider: "onedrive", email: "you@example.com", running: true, waiting: 0, moves: st.moves, recent: [], transfers: [] }]; };
const files = [["Films", true, "partial"], ["Kept", true, "local"], ["a.txt", false, "online"], ["b.txt", false, "local"], ["c.mp4", false, "partial"]].map(([path, dir, status]) => ({ path, dir, status, size: 1000, modTime: now, kept: path === "Kept", wanted: false }));
const answer = window.answer = { status: acc, activity: act, ls: () => [...files, ...st.more], migrate: () => [], history: () => [{ name: "g", days: 3, files: [] }], trash: (a) => a[1] === "restore" ? { ok: true } : [{ name: a[1], restores: true, all: true, web: "https://drive.google.com/drive/trash", items: [{ id: "T1", name: "old.txt", folder: "Work", size: 5, deleted: now }] }], parallel: () => ({ parallel: 3 }), speed: () => ({ down: 0, up: 0 }), menu: () => ({ menu: true, setup: false }), free: () => ({ freed: 5e6, files: 1, skipped: [] }), link: () => ({ url: "https://example.com/x" }), copy: () => ({ files: 1, bytes: 1, target: "x" }), logout: () => ({ ok: true }) };
window.__TAURI__ = { dialog: { open: async () => "/tmp/x" }, event: { listen: (k, f) => ((listeners[k] ??= []).push(f), Promise.resolve(() => {})) },
  core: { invoke: async (cmd, x = {}) => {
    const a = x.args ?? []; const line = [cmd, ...a, ...(cmd === "cdx" ? [] : [JSON.stringify(x)])].join(" "); calls.push(line);
    if (cmd !== "cdx" && window.native?.[cmd]) return window.native[cmd](x);
    if (cmd !== "cdx") return { newer: false, at_login: "on", look_for_update: { available: true, how: "flatpak", latest: "9.9.9", current: "0.1.6", news: "https://github.com/heshamh96/x" } }[cmd] ?? null;
    if ([...window.stuck].some((s) => line.includes(s))) await new Promise(() => {});
    await new Promise((r) => setTimeout(r, window.delay));
    if (a[0] === "pause") a[1]?.includes(":") ? (st.resting = true) : (st.paused = true);
    if (a[0] === "resume") a[1]?.includes(":") ? (st.resting = false) : (st.paused = false);
    if (a[0] === "down") st.running = false; if (a[0] === "up") st.running = true;
    return (answer[a[0]] ?? (() => ({ ok: true })))(a);
  } } };
setInterval(() => { if (window.stopReports) return; const p = (window.answer.activity ?? act)(); (listeners.activity ?? []).forEach((f) => f({ payload: p })); }, 200);
