const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nameOf = (b) => b.getAttribute("aria-label") || b.textContent.trim();
const find = (n, root = document) => [...root.querySelectorAll("button")].find((b) => nameOf(b) === n && b.offsetParent !== null);
// Pressed as a person does: the mouse goes up a quarter of a second later, and
// the browser counts it only if the same button is still there.
window.press = async (n, ms = 250, root = document) => {
  let b; for (let i = 0; i < 20 && !(b = find(n, root)); i++) await sleep(50);
  if (!b) return "missing"; if (b.disabled) return "greyed out";
  b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await sleep(ms);
  const same = b.isConnected; (same ? b : document).dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  if (!same) return "LOST"; if (b.disabled) return "greyed out"; const before = calls.length; b.click(); await sleep(20);
  return calls.slice(before).find((c) => !/status|activity|migrate status/.test(c)) ?? (document.querySelector("dialog")?.open ? "dialog: " + document.querySelector("dialog h2")?.textContent : "no call");
};

