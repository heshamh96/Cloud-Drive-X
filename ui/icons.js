// All pictures in the window. These are fixed strings: nothing from a file or an account goes in here.
const LOGOS = {
  google: `<svg viewBox="0 0 87.3 78"><path fill="#0066da" d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z"/><path fill="#00ac47" d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5A9.06 9.06 0 0 0 0 53h27.5z"/><path fill="#ea4335" d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75L86.1 57.5c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z"/><path fill="#00832d" d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z"/><path fill="#2684fc" d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"/><path fill="#ffba00" d="M73.4 26.5 60.7 4.5c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z"/></svg>`,
  onedrive: `<svg viewBox="0 0 1030 660"><path fill="#0364b8" d="M622.3 445.3 834.9 242C790.7 69.8 615.3-34 443.1 10.2A322 322 0 0 0 254.2 145c3.3-.1 368.1 300.3 368.1 300.3z"/><path fill="#0078d4" d="M392.8 183.3a256 256 0 0 0-138.6-38.3C112.1 146.8-1.7 263.4 0 405.6a257 257 0 0 0 46.3 144l318.5-39.9L609 312.8z"/><path fill="#1490df" d="M834.9 242a210 210 0 0 0-97 16.6L609 312.8l142 175.4 254 61.8A209.7 209.7 0 0 0 834.9 242z"/><path fill="#28a8ea" d="M46.3 549.6a256.5 256.5 0 0 0 211.2 110.3h563.3A209.7 209.7 0 0 0 1005 550L609 312.8z"/></svg>`,
  local: `<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="3" fill="#7b8794"/><circle cx="18" cy="12" r="1.5" fill="#fff"/></svg>`,
};

const line = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const SIGNS = {
  folder: line(`<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`),
  activity: line(`<path d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4"/>`),
  sync: line(`<path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 20v-5.5h-5.5"/>`),
  settings: line(`<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.7"/><circle cx="8" cy="17" r="2.7"/>`),
  plus: line(`<path d="M12 5v14M5 12h14"/>`),
  stop: line(`<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>`),
  play: line(`<path d="M8 5.5v13l10.5-6.5z"/>`),
  pin: line(`<path d="M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V20"/>`),
  unpin: line(`<path d="M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V20M4 4l16 16"/>`),
  shared: line(`<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14c2.1.7 3.5 2.6 3.5 5"/>`),
  free: line(`<path d="M7 16.5a4 4 0 0 1-.3-8 5.5 5.5 0 0 1 10.6-.5 4.3 4.3 0 0 1 .2 8.5M12 20v-8M9 14.5l3-3 3 3"/>`),
  copy: line(`<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>`),
  link: line(`<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`),
  up: line(`<path d="M12 19V5M6 11l6-6 6 6"/>`),
  down: line(`<path d="M12 5v14M6 13l6 6 6-6"/>`),
  done: line(`<path d="m5 12.5 4.5 4.5L19 7.5"/>`),
  problem: line(`<path d="M12 6v7.5M12 17.5v.1"/>`),
  disk: line(`<rect x="3" y="7" width="18" height="10" rx="2.5"/><path d="M7 12h6M17 12h.1"/>`),
  power: line(`<path d="M12 4v8M7 7a7.5 7.5 0 1 0 10 0"/>`),
  bar: line(`<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9.5h18M17 7.3h.1"/>`),
  menu: line(`<path d="m5 4 6 15 2.3-6.2L19.5 10.5z"/>`),
  migrate: line(`<path d="M3 8h13M12.5 4.5 16 8l-3.5 3.5M21 16H8M11.5 12.5 8 16l3.5 3.5"/>`),
  offline: line(`<path d="M7 18a4 4 0 0 1-.6-7.95M9.5 6.6A5.5 5.5 0 0 1 17 10.6a3.7 3.7 0 0 1 2.7 6M15.5 18H10M4 4l16 16"/>`),
  pause: line(`<path d="M9 6v12M15 6v12"/>`),
  open: line(`<path d="M13.5 4.5h6v6M19.5 4.5 11 13M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4"/>`),
  download: line(`<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>`),
  close: line(`<path d="M7 7l10 10M17 7 7 17"/>`),
  more: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>`,
  trash: line(`<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.3 10.5v5.5M13.7 10.5v5.5"/>`),
  restore: line(`<path d="M4 10h10.5a5 5 0 0 1 0 10H9M8 5.5 3.5 10 8 14.5"/>`),
  clock: line(`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`),
  leave: line(`<path d="M14 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7M11 12h9M16.5 8l4 4-4 4"/>`),
};

// The same markers as in the file manager.
const MARKS = {
  online: line(`<path class="cloud" d="M7 18a4.3 4.3 0 0 1-.3-8.6 5.8 5.8 0 0 1 11.2-.4A4.6 4.6 0 0 1 17.5 18z"/>`),
  downloading: line(`<path class="coming" d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>`),
  partial: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.6" fill="none" stroke="#22a559" stroke-width="1.9"/><path d="m8 12.2 2.800 2.800 5.300-5.600" fill="none" stroke="#22a559" stroke-width="2.100" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  local: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#22a559"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

const FOLDER = `<svg viewBox="0 0 32 32"><path fill="#2563eb" d="M3 8.5A2.5 2.5 0 0 1 5.5 6h6.3a2.5 2.5 0 0 1 1.9.9L15.5 9h11A2.5 2.5 0 0 1 29 11.5V14H3z"/><path fill="#60a5fa" d="M3 13.5A1.5 1.5 0 0 1 4.5 12h23a1.5 1.5 0 0 1 1.5 1.5v10a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 3 23.5z"/></svg>`;
const page = (color, d) => `<svg viewBox="0 0 32 32"><path fill="${color}" d="M7 5.5A2.5 2.5 0 0 1 9.5 3H19l7 7v16.5a2.5 2.5 0 0 1-2.5 2.5h-14A2.5 2.5 0 0 1 7 26.5z"/><path fill="#fff" fill-opacity=".45" d="M19 3l7 7h-5a2 2 0 0 1-2-2z"/><g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
const KINDS = {
  image: [page("#0d9488", `<circle cx="13" cy="15" r="1.4"/><path d="m10.5 24 4-4 2.5 2.5 2-2 3 3.5"/>`), "jpg jpeg png gif webp heic heif svg bmp tif tiff raw cr2 nef dng psd ico avif"],
  video: [page("#9333ea", `<path fill="#fff" d="M13.5 15.5v8l6.5-4z"/>`), "mp4 mov mkv avi webm m4v wmv flv mpg mpeg"],
  audio: [page("#db2777", `<path d="M14 23v-7.5l6-1.5v7.5"/><circle cx="12.6" cy="23" r="1.4"/><circle cx="18.6" cy="21.5" r="1.4"/>`), "mp3 wav flac aac m4a ogg opus wma aiff"],
  pdf: [page("#dc2626", `<path d="M11 24c4-3 5.5-7 5-9.5-.3-1.3-1.8-.8-1.5.8.5 3 3.5 5.7 6.5 5.7 1.5 0 1.3-1.5-.5-1.5-3 0-6.5 1.3-9.5 4.5z"/>`), "pdf"],
  doc: [page("#2563eb", `<path d="M11.5 15h9.5M11.5 19h9.5M11.5 23h6"/>`), "doc docx odt rtf pages gdoc"],
  sheet: [page("#16a34a", `<path d="M11.5 14.5h10v10h-10zM11.5 19.5h10M16.5 14.5v10"/>`), "xls xlsx xlsm ods csv tsv numbers gsheet"],
  slides: [page("#ea580c", `<path d="M11 15h11v7.5H11zM16.5 22.5V25"/>`), "ppt pptx odp key gslides"],
  archive: [page("#a16207", `<path d="M16.5 12v2M16.5 16v2M15 20.5h3V24h-3z"/>`), "zip rar 7z tar gz bz2 xz zst dmg iso pkg deb rpm"],
  code: [page("#4f46e5", `<path d="m14 16-3 3.5 3 3.5M19 16l3 3.5-3 3.5"/>`), "js ts jsx tsx py go rs c h cpp java rb php sh html css json yml yaml xml sql ipynb toml swift kt"],
  text: [page("#64748b", `<path d="M11.5 15h9.5M11.5 19h9.5M11.5 23h6"/>`), "txt md log"],
  file: [page("#7b8794", ""), ""],
};
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, [, ends]]) => ends.split(" ").map((e) => [e, k])));

const made = new Map();
function draw(source, cls) {
  if (!made.has(source)) {
    const t = document.createElement("template");
    t.innerHTML = source;
    made.set(source, t.content.firstElementChild);
  }
  const e = made.get(source).cloneNode(true);
  e.setAttribute("class", cls);
  e.setAttribute("aria-hidden", "true"); // the words beside it say the same
  return e;
}
export const logo = (provider, cls = "") => draw(LOGOS[provider] ?? LOGOS.local, `logo ${cls}`);
export const sign = (name) => draw(SIGNS[name], "sign");
export const mark = (status) => draw(MARKS[status === "uploading" ? "local" : status] ?? MARKS.online, "mark");
export const picture = (name, dir) => draw(dir ? FOLDER : KINDS[KIND_OF.get(name.split(".").pop().toLowerCase()) ?? "file"][0], "picture");
