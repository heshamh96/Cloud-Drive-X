// No click may get lost, however often the page changes and whatever hangs.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };

// Opens a page in Chrome, and gives what the script that uses it found.
async function look(page, run, part = "", webkit = "") {
  let done;
  const result = new Promise((r) => (done = r));
  const server = createServer((q, a) => {
    if (q.method === "POST") { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { a.end(); done(b); }); return; }
    const name = q.url.slice(1).split("?")[0], file = ["engine.js", "press.js", run].includes(name) ? `test/clicks/${name}` : `ui/${name}`;
    if (name.includes("..") || !existsSync(file)) { a.statusCode = 404; return a.end(); }
    let body = readFileSync(file);
    if (name.endsWith(".html")) body = body.toString().replace('<script type="module"', `<script src="engine.js"></script><script src="press.js"></script><script src="${run}"></script><script type="module"`);
    a.setHeader("Content-Type", TYPES[name.split(".").pop()] ?? "text/plain"); a.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = mkdtempSync(join(tmpdir(), "clicks-"));
  const at = `http://127.0.0.1:${server.address().port}/${page}.html?${part}`;
  const browser = webkit ? spawn(webkit, [at], { stdio: "ignore" }) : spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--window-size=1100,1000", `--user-data-dir=${profile}`, at], { stdio: "ignore" });
  try {
    return await result;
  } finally {
    const gone = new Promise((r) => browser.once("exit", r));
    browser.kill(); await gone; server.close(); server.closeAllConnections();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still write there; it is a temporary folder */ }
  }
}
const opts = { skip: !chrome && "needs Chrome", timeout: 90000 };
for (const page of ["index", "panel"]) test(`clicks in ${page}.html`, opts, async () => assert.match(await look(page, "run.js"), /^GOOD/));
const everyControl = async (webkit) => {
  const parts = ["files", "moves", "settings", "app", "signin", "panel"];
  const all = (await Promise.all(parts.map((p) => look(p === "panel" ? "panel" : "index", "every.js", p, webkit)))).map((r) => JSON.parse(r));
  const used = new Set(all.flatMap((r) => r.used));
  assert.deepEqual(all.flatMap((r, i) => r.bad.map((b) => `${parts[i]}: ${b}`)), []);
  assert.deepEqual([...new Set(all.flatMap((r) => r.seen))].filter((n) => !used.has(n)), [], "controls that nothing here uses");
};
test("every control sends the right command", opts, () => everyControl());
// The app's window on a Mac is drawn by another engine than Chrome's.
test("every control, as the Mac draws it", { ...opts, skip: process.platform !== "darwin" && "needs a Mac" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "webkit-")), bin = join(dir, "webkit");
  try { execFileSync("sh", ["-c", 'if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then exec arch -arm64 swiftc "$@"; else exec swiftc "$@"; fi', "sh", "-o", bin, "test/clicks/webkit.swift"]); await everyControl(bin); } finally { rmSync(dir, { recursive: true, force: true }); }
});
