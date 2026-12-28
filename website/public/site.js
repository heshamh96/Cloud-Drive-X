for (const b of document.querySelectorAll(".cmd")) {
  const c = document.createElement("button");
  c.textContent = "Copy";
  c.onclick = async () => {
    await navigator.clipboard.writeText(b.querySelector("pre").textContent.trim());
    c.textContent = "Copied";
    setTimeout(() => (c.textContent = "Copy"), 1500);
  };
  b.append(c);
}
const tabs = [...document.querySelectorAll("[role=tab]")];
const show = (os) => {
  for (const t of tabs) {
    const on = t.dataset.os === os;
    t.setAttribute("aria-selected", on);
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  }
};
for (const t of tabs) t.onclick = () => show(t.dataset.os);
show(/Mac/.test(navigator.userAgent) ? "mac" : "linux");
