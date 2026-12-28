// The app must offer every cdx command, and nothing cdx does not have.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

test("GUI and CLI offer the same actions", () => {
  const bin = readdirSync("src-tauri/binaries").find((f) => f.startsWith("cdx-"));
  const help = execFileSync(`src-tauri/binaries/${bin}`, ["--help"], { encoding: "utf8" });
  const cli = help.split("Available Commands:")[1].split("Flags:")[0].match(/^ {2}[a-z]+/gm).map((s) => s.trim())
    .filter((c) => !["completion", "help", "serve"].includes(c));
  const rust = readFileSync("src-tauri/src/main.rs", "utf8").match(/ALLOWED[^=]*= &\[([^\]]*)\]/)[1].match(/[a-z]+/g);
  assert.deepEqual(rust.sort(), cli.sort());
  const ui = readFileSync("ui/app.js", "utf8") + readFileSync("ui/common.js", "utf8");
  for (const c of cli) assert.ok(ui.includes(`"${c}"`), `the window never uses "cdx ${c}"`);
});
