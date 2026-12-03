// sidebar.js
// Hides Gmail's left sidebar (Compose button, Inbox, labels) to give the
// message list the room. Shift+L, or "sidebar" in Cmd+K, brings it back.
// The choice is saved and follows you to any Chrome where you're signed in.

(function () {
  const natemail = window.natemail;
  const KEY = "hideSidebar";
  let hidden = true; // hidden unless you've turned it back on

  const style = document.createElement("style");
  style.id = "natemail-sidebar";

  function paint() {
    style.textContent = hidden ? `${natemail.dom.SIDEBAR_SELECTOR} { display: none !important; }` : "";
    if (!style.isConnected) (document.head || document.documentElement).append(style);
  }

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

  natemail.keys.register({ key: "L", label: "Shift+L", help: "Show / hide the left sidebar (labels)", run: toggle });
})();
