// sidebar.js
// Hides Gmail's left sidebar (Inbox, labels) and the strip of app icons on the
// far left (Mail, Chat, Meet) to give the message list the room. Compose moves
// to the end of the split tab bar. Shift+L, or "sidebar" in Cmd+K, brings it back.
// The choice is saved and follows you to any Chrome where you're signed in.

(function () {
  const natemail = window.natemail;
  const KEY = "hideSidebar";
  let hidden = true; // hidden unless you've turned it back on

  const style = document.createElement("style");
  style.id = "natemail-sidebar";

  function paint() {
    style.textContent = hidden
      ? `${natemail.dom.SIDEBAR_SELECTOR}, [data-natemail-rail] { display: none !important; }`
      : "";
    if (!style.isConnected) (document.head || document.documentElement).append(style);
  }

  // The far-left strip of app icons (Mail, Chat, Meet) has no stable name, so
  // it's found by its contents and marked. Look again only until it's found,
  // or if Gmail redraws it.
  let rail = null;
  let looking = null;
  let misses = 0;
  const observer = new MutationObserver(findRail);
  function findRail() {
    if ((rail && rail.isConnected) || looking) return;
    looking = setTimeout(() => {
      looking = null;
      const found = natemail.dom.appRail();
      if (found) {
        rail = found;
        misses = 0;
        rail.setAttribute("data-natemail-rail", "");
      } else if (++misses > 40) {
        observer.disconnect(); // this Gmail has no app strip; stop looking
      }
    }, 300);
  }
  observer.observe(document.documentElement, { childList: true, subtree: true });
  findRail();

  async function toggle() {
    hidden = !hidden;
    paint();
    await chrome.storage.sync.set({ [KEY]: hidden });
    natemail.toast(hidden ? "Sidebar hidden. Shift+L brings it back." : "Sidebar shown. Shift+L hides it.");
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

  natemail.keys.register({ key: "L", label: "Shift+L", help: "Show / hide the left sidebar and app icons", run: toggle });
})();
