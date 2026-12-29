// Presses every button of a page while files move and one action hangs. The
// result ends up in the page, where clicks.test.mjs reads it.
const PLAN = document.getElementById("files") ? ["Pause the download of a.mp4", "Resume the download of a.mp4", "Cancel the download of a.mp4", "Google Drive", "Open app", "Update"]
  : ["Free up space from b.txt", "Open Films", "Make Films available offline", "Always keep Films on this device", "Free up space from Films", "Copy Films to another place", "Delete Films", "Stop keeping Kept", "Share a.txt",
    "Open folder", "Check now", "Pause", "Until I resume", "Resume", "Stop", "Start", "Activity", "Pause the download of a.mp4", "Resume the download of a.mp4", "Cancel the download of a.mp4",
    "Trash", "Restore old.txt", "Open in Google Drive", "Files", "What's new"];
addEventListener("load", async () => {
  delay = 100; stuck.add("free g:b.txt"); await sleep(1000);
  const bad = [];
  for (const n of PLAN) {
    const r = await press(n, 230);
    if (["LOST", "missing", "greyed out", "no call"].includes(r) && !(r === "no call" && n === "Files")) bad.push(`${n}: ${r}`);
    if (n !== "Pause") document.querySelector("dialog")?.close();
    await sleep(n === "Free up space from b.txt" ? 20 : 450);
  }
  if (st.paused || !st.running) bad.push("it did not resume or start again");
  const out = document.createElement("pre"); out.id = "result"; out.textContent = bad.length ? `BAD ${bad.join("; ")}` : `GOOD ${PLAN.length}`; document.body.append(out);
  await fetch("/result", { method: "POST", body: out.textContent });
});
