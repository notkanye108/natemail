// sidebar.js
// Hides Gmail's left sidebar (Inbox, labels), the strip of app icons on the
// far left (Mail, Chat, Meet) and the add-on strip on the far right (Calendar,
// Keep, Tasks) to give the list and the message the room. Compose moves
// to the end of the split tab bar. Shift+L, or "sidebar" in Cmd+K, brings it back.
// The choice is saved and follows you to any Chrome where you're signed in.

(function () {
  const natemail = window.natemail;
  const KEY = "hideSidebar";
  let hidden = true; // hidden unless you've turned it back on

  // early.js may have made this already, before Gmail drew anything.
  const style = document.getElementById("natemail-sidebar") || document.createElement("style");
  style.id = "natemail-sidebar";

  // Remembered between loads so early.js can hide the columns from the first
  // frame: whether they're hidden, and a selector for each column found.
  const remembered = {};
  function remember() {
    try {
      localStorage.setItem("natemail:hideSidebar", hidden ? "1" : "0");
      const list = Object.values(remembered).filter(Boolean);
      if (list.length) localStorage.setItem("natemail:sideSelectors", JSON.stringify(list));
    } catch (err) {}
  }
  try {
    const saved = JSON.parse(localStorage.getItem("natemail:sideSelectors") || "[]");
    saved.forEach((sel, i) => (remembered["saved" + i] = sel));
  } catch (err) {}
  // A selector that picks out exactly this box by its class names, or null.
  function selectorFor(el) {
    if (!el.classList.length) return null;
    const sel = el.tagName.toLowerCase() + [...el.classList].map((c) => "." + CSS.escape(c)).join("");
    try {
      return document.querySelectorAll(sel).length === 1 ? sel : null;
    } catch (err) {
      return null;
    }
  }

  function paint() {
    style.textContent = hidden
      ? `${[natemail.dom.SIDEBAR_SELECTOR, "[data-natemail-sidebar]", "[data-natemail-rail]", "[data-natemail-panel]", ...Object.values(remembered).filter(Boolean)].join(", ")} { display: none !important; }`
      : "";
    remember();
    if (!style.isConnected) (document.head || document.documentElement).append(style);
  }

  // The labels column and the far-left strip of app icons (Mail, Chat, Meet)
  // have no stable names in every Gmail version, so they're found by what's
  // in them and marked. Look again only until both are found, or if Gmail
  // redraws one. Searching happens while they're still showing: a hidden box
  // has no size to find it by, and once marked it stays hidden.
  const parts = [
    { attr: "data-natemail-sidebar", find: () => natemail.dom.leftNav(), el: null },
    { attr: "data-natemail-rail", find: () => natemail.dom.appRail(), el: null },
    { attr: "data-natemail-panel", find: () => natemail.dom.sidePanel(), el: null },
  ];
  let looking = null;
  let misses = 0;
  const observer = new MutationObserver(findParts);
  function findParts() {
    if (parts.every((p) => p.el && p.el.isConnected) || looking) return;
    looking = setTimeout(() => {
      looking = null;
      let foundAny = false;
      for (const p of parts) {
        if (p.el && p.el.isConnected) continue;
        const el = p.find();
        if (el) {
          p.el = el;
          el.setAttribute(p.attr, "");
          foundAny = true;
          // What was remembered before this load is replaced by what's
          // found now, so a stale selector can't linger.
          for (const k of Object.keys(remembered)) if (k.startsWith("saved")) delete remembered[k];
          remembered[p.attr] = selectorFor(el);
          remember();
        }
      }
      if (foundAny) misses = 0;
      else if (++misses > 40) observer.disconnect(); // stop looking for what this Gmail doesn't have
    }, 300);
  }
  observer.observe(document.documentElement, { childList: true, subtree: true });
  findParts();

  async function toggle() {
    hidden = !hidden;
    paint();
    await chrome.storage.sync.set({ [KEY]: hidden });
    natemail.toast(hidden ? "Sidebar hidden. Shift+L brings it back." : "Sidebar shown. Shift+L hides it.");
    if (!hidden) findParts(); // in case Gmail redrew it while hidden
  }

  // Paint right away with the default so the sidebar doesn't flash in, then
  // correct it once the saved choice loads.
  paint();
  chrome.storage.sync.get(KEY).then((data) => {
    if (typeof data[KEY] === "boolean") hidden = data[KEY];
    paint();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes[KEY]) {
      hidden = changes[KEY].newValue !== false;
      paint();
    }
  });

  natemail.keys.register({ key: "L", label: "Shift+L", help: "Show / hide Gmail's side columns (labels, app icons, add-ons)", run: toggle });
})();
