// No click may get lost, however often the page changes and whatever hangs.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };

for (const page of ["index", "panel"]) test(`clicks in ${page}.html`, { skip: !chrome && "needs Chrome", timeout: 60000 }, async () => {
  let done;
  const result = new Promise((r) => (done = r));
  const server = createServer((q, a) => {
    if (q.method === "POST") { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { a.end(); done(b); }); return; }
    const name = q.url.slice(1).split("?")[0], file = ["engine.js", "press.js", "run.js"].includes(name) ? `test/clicks/${name}` : `ui/${name}`;
    if (name.includes("..") || !existsSync(file)) { a.statusCode = 404; return a.end(); }
    let body = readFileSync(file);
    if (name.endsWith(".html")) body = body.toString().replace('<script type="module"', '<script src="engine.js"></script><script src="press.js"></script><script src="run.js"></script><script type="module"');
    a.setHeader("Content-Type", TYPES[name.split(".").pop()] ?? "text/plain"); a.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = mkdtempSync(join(tmpdir(), "clicks-"));
  const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--window-size=1100,1000", `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/${page}.html`], { stdio: "ignore" });
  try {
    assert.match(await result, /^GOOD/);
  } finally {
    const gone = new Promise((r) => browser.once("exit", r));
    browser.kill(); await gone; server.close(); server.closeAllConnections();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still write there; it is a temporary folder */ }
  }
});
