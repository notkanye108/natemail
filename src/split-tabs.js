// split-tabs.js
// The tab bar above Gmail's message list. Each tab is a Gmail search
// (built in splits.js). Clicking a tab, or pressing Tab / Shift+Tab, changes
// Gmail's URL to that search, and Gmail does the rest.

(function () {
  const natemail = window.natemail;
  const S = natemail.splits;
  const dom = natemail.dom;

  let splits = [];
  let bar = null;
  let painted = ""; // what the bar currently shows, so we only redraw on changes

  function currentTabs() {
    return S.tabs(splits);
  }

  // The bar shows on every list (splits, Inbox, a search, Sent, a label), so
  // there's always a way back to your splits. Not on Gmail's settings pages.
  function shouldShow() {
    return !/^#(settings|chat|contacts)\b/.test(location.hash);
  }

  // Somewhere that isn't a split or the Inbox: a search you typed, Sent, a
  // label. Returns a short name for it, or null when you're on a split.
  function elsewhere() {
    const hash = location.hash;
    if (dom.isInboxHash(hash) || /^#?$/.test(hash) || S.activeTabId(splits, hash) !== null) return null;
    const q = S.hashToQuery(hash);
    if (q !== null) return "Search: " + (q.length > 40 ? q.slice(0, 40) + "…" : q);
    let part = hash.replace(/^#/, "").split(/[/?]/);
    let name = part[0];
    try {
      if ((name === "label" || name === "category") && part[1]) name = decodeURIComponent(part[1].replace(/\+/g, " "));
    } catch (err) {}
    return name.charAt(0).toUpperCase() + name.slice(1);
  }

  // The split (or Inbox) you were last on, to go back to.
  let lastHome = null;
  function noteHome() {
    if (elsewhere() === null && location.hash) lastHome = location.hash.replace(/\/[A-Za-z0-9_-]{12,}$/, "");
  }
  function homeTab() {
    const id = lastHome && S.activeTabId(splits, lastHome);
    return (id && currentTabs().find((t) => t.id === id)) || currentTabs().find((t) => t.query && t.id !== S.OTHER_ID) || null;
  }
  // Leave the search (or Sent, a label ...) and go back to your splits.
  function goHome() {
    if (lastHome && (dom.isInboxHash(lastHome) || S.activeTabId(splits, lastHome))) return go(lastHome);
    const tab = homeTab();
    go(tab ? S.searchHash(tab.query) : "#inbox");
  }

  function goToTab(tab) {
    if (!tab.query) {
      natemail.toast(`${tab.name} has no senders yet. Press Shift+S on one of their emails.`, { ms: 4000 });
      return;
    }
    go(S.searchHash(tab.query));
  }

  function go(hash) {
    location.hash = hash;
  }

  function build() {
    const el = document.createElement("div");
    el.className = "natemail-tabs";
    el.setAttribute("role", "tablist");
    el.addEventListener("click", (e) => {
      if (e.target.closest(".natemail-compose")) {
        natemail.splitTabs.compose();
        return;
      }
      if (e.target.closest(".natemail-away")) {
        goHome();
        return;
      }
      const btn = e.target.closest("[data-natemail-tab]");
      if (!btn) return;
      const tab = currentTabs().find((t) => t.id === btn.dataset.natemailTab);
      if (tab) goToTab(tab);
    });
    return el;
  }

  function paint() {
    if (!bar) return;
    const active = S.activeTabId(splits, location.hash);
    // Redrawing changes the page, which would trigger another sync. Skip it
    // when nothing changed, or this would loop forever.
    const away = elsewhere();
    const signature = JSON.stringify([active, away, currentTabs()]);
    if (signature === painted) return;
    painted = signature;
    bar.replaceChildren(
      ...(away ? [awayChip(away)] : []),
      ...currentTabs().map((t) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "natemail-tab";
        b.dataset.natemailTab = t.id;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(t.id === active));
        if (!t.query) {
          b.classList.add("natemail-tab--empty");
          b.title = "No senders yet";
        }
        b.textContent = t.name;
        return b;
      }),
      composeButton()
    );
  }

  // Shown first in the bar while you're on a search (or Sent, a label ...):
  // says where you are, and one click (or Esc) takes you back to your splits.
  function awayChip(name) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "natemail-away";
    const home = homeTab();
    b.title = `Back to ${home ? home.name : "Inbox"} (Esc)`;
    const x = document.createElement("span");
    x.className = "natemail-away-x";
    x.textContent = "✕";
    const label = document.createElement("span");
    label.textContent = name;
    b.append(x, label);
    return b;
  }

  // Compose lives at the end of the tab bar, so the hidden sidebar can stay
  // hidden. (`c` does the same.)
  function composeButton() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "natemail-compose";
    b.title = "Compose (c)";
    b.textContent = "✎ Compose";
    return b;
  }

  // Put the bar at the top of the visible main area, or remove it when it
  // doesn't belong. Safe to call as often as we like.
  function sync() {
    if (!shouldShow()) {
      if (bar) bar.remove();
      return;
    }
    noteHome();
    const main = dom.visibleMainArea();
    if (!main) return;
    if (!bar) bar = build();
    if (bar.parentElement !== main || main.firstElementChild !== bar) {
      main.prepend(bar);
    }
    paint();
  }

  // Gmail redraws its page constantly, so check again shortly after changes.
  let pending = null;
  function scheduleSync() {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      sync();
    }, 100);
  }

  function onKeyDown(e) {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (natemail.keys.modalOpen || dom.isTyping(e.target) || !shouldShow()) return;

    const list = currentTabs().filter((t) => t.query);
    if (list.length === 0) return;
    e.preventDefault();
    e.stopPropagation();

    const active = S.activeTabId(splits, location.hash);
    let i = list.findIndex((t) => t.id === active);
    if (i === -1) i = e.shiftKey ? 0 : -1; // from plain Inbox: Tab → first, Shift+Tab → last
    const next = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
    goToTab(next);
  }

  natemail.splitTabs = {
    tabs: currentTabs,
    goToTab,
    go,
    goHome,
    compose() {
      const b = dom.composeButton();
      if (b) dom.realClick(b);
      else go("#inbox?compose=new");
      if (natemail.typingGuard) natemail.typingGuard.arm();
    },
    async start() {
      splits = await natemail.store.loadSplits();
      natemail.store.onSplitsChanged((next) => {
        // If you're on a split whose rules just changed, its search changed
        // too. Follow it, so you stay on the same tab.
        const wasOn = S.activeTabId(splits, location.hash) || null;
        splits = next;
        if (wasOn) {
          const tab = currentTabs().find((t) => t.id === wasOn);
          if (tab && tab.query && S.activeTabId(splits, location.hash) !== wasOn) {
            location.hash = S.searchHash(tab.query);
          }
        }
        sync();
      });
      window.addEventListener("hashchange", sync);
      // Esc leaves a search (or Sent, a label ...) and goes back to your
      // splits. Registered here, after every other feature, so Esc keeps its
      // other jobs first (unpick threads, close a natemail window).
      natemail.keys.register({
        key: "Escape",
        help: "Leave a search: back to your splits",
        when: () => elsewhere() !== null,
        run: goHome,
      });
      window.addEventListener("keydown", onKeyDown, true);
      new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
      // Remember the first split's address, so early.js can open on it
      // before Gmail loads anything next time.
      const rememberStart = () => {
        const first = currentTabs().find((t) => t.query && t.id !== S.OTHER_ID);
        try {
          if (first) localStorage.setItem("natemail:startHash", S.searchHash(first.query));
          else localStorage.removeItem("natemail:startHash");
        } catch (err) {}
      };
      rememberStart();
      natemail.store.onSplitsChanged(rememberStart);
      // Open on your first split (Important) instead of the whole inbox. Only
      // when Gmail first loads: going to Inbox later on purpose stays there.
      // (early.js normally did this already.)
      if (/^#?(inbox)?$/.test(location.hash)) {
        const first = currentTabs().find((t) => t.query && t.id !== S.OTHER_ID);
        if (first) location.replace(location.href.split("#")[0] + S.searchHash(first.query));
      }
      sync();
    },
  };
})();
