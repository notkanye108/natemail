// selection.js
// "Always in select mode" for Gmail's message list.
//
// The cursor (blue bar) is the thread you're on. It moves with j/k, and also
// when you click a thread or open one.
//
// - Nothing picked with `s`: the cursor thread is selected, so `e` (and `h`,
//   Shift+S) act on it.
// - Threads picked with `s` (or ticked with the mouse): only those are
//   selected, and actions apply to all of them. `s` again unpicks one. Esc
//   unpicks all, and you're back to "cursor thread is selected".

(function () {
  const natemail = window.natemail;
  const dom = natemail.dom;

  let cursorRow = null; // the <tr> the cursor is on
  let cursorIndex = 0; // its position, used when Gmail removes the row (archive)
  const picked = new Set(); // row keys picked with `s` or the mouse
  const managed = new Set(); // row keys natemail ticked (so we only untick our own)
  let lastBase = null;
  let cursorUnticked = false; // you unticked the cursor row with the mouse
  let autoPick = null; // cursor thread picked for you when you ticked another by hand

  // Instant archive: threads you archived are hidden right away while Gmail
  // does the real archive in the background. They're hidden by thread id with
  // a style rule, not by a mark on the row: Gmail redraws its rows from
  // scratch (a new <tr>, classes reset), and a mark on the old row is lost,
  // which made archived threads pop back up for a second or two.
  // thread id -> { goneAt: when Gmail dropped it, confirmed: Gmail said "archived" }
  const archiving = new Map();
  const ARCHIVE_GIVE_UP_MS = 8000;
  const ARCHIVE_FORGET_MS = 30000; // keep hiding this long after Gmail drops it
  let archiveStyle = null;

  const ids = (key) => {
    const v = CSS.escape(key);
    return [`[data-thread-id="${v}"]`, `[data-legacy-thread-id="${v}"]`];
  };
  // The thread's id inside a list row (is Gmail still listing it?).
  const listedSelector = (key) => ids(key).map((s) => `tr.zA ${s}`).join(", ");
  // The list row holding the thread (what the style rule hides).
  const rowSelector = (key) => ids(key).map((s) => `tr.zA:has(${s})`).join(", ");

  function paintArchiving() {
    if (!archiveStyle) {
      archiveStyle = document.createElement("style");
      archiveStyle.id = "natemail-archiving";
    }
    if (!archiveStyle.isConnected) (document.head || document.documentElement).append(archiveStyle);
    const keys = [...archiving.keys()];
    archiveStyle.textContent = keys.length ? keys.map(rowSelector).join(",\n") + " { display: none !important; }" : "";
    forgetRows();
  }

  // True while Gmail still lists threads we hid. Until they're gone, natemail
  // doesn't tick the new cursor row, so Gmail can't archive it by mistake.
  function archivePending() {
    if (archiving.size === 0) return false;
    const main = dom.visibleMainArea();
    const now = Date.now();
    let waiting = false;
    let changed = false;
    for (const [key, a] of archiving) {
      const listed = main && main.querySelector(listedSelector(key));
      if (!listed && !a.goneAt) a.goneAt = now;
      if (listed && !a.goneAt) waiting = true;
      if (a.goneAt && now - a.goneAt > ARCHIVE_FORGET_MS) {
        archiving.delete(key);
        changed = true;
      }
    }
    if (changed) paintArchiving();
    return waiting;
  }

  // Gmail says "Conversation archived" when the archive went through. Watch
  // for it, so a row Gmail is slow to remove isn't mistaken for a failure.
  let confirmWatch = null;
  function watchForConfirmation() {
    if (confirmWatch) return;
    confirmWatch = new MutationObserver((records) => {
      for (const rec of records) {
        const nodes = rec.type === "characterData" ? [rec.target] : rec.addedNodes;
        for (const n of nodes) {
          const el = n.nodeType === 1 ? n : n.parentElement;
          if (!el || el.closest("tr, table") || (el.querySelector && el.querySelector("tr"))) continue;
          const text = n.textContent || "";
          if (text.length < 300 && /\barchived\b/i.test(text)) {
            for (const a of archiving.values()) a.confirmed = true;
            stopConfirmationWatch();
            return;
          }
        }
      }
    });
    confirmWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  function stopConfirmationWatch() {
    if (confirmWatch) confirmWatch.disconnect();
    confirmWatch = null;
  }

  // Safety valve: if Gmail keeps refusing a tick, stop retrying instead of
  // clicking forever.
  const attempts = new Map();
  function tick(row, checked) {
    if (dom.isRowChecked(row) === checked) return;
    const key = dom.rowKey(row) + ":" + checked;
    const now = Date.now();
    const a = attempts.get(key) || { n: 0, since: now };
    if (now - a.since > 2000) Object.assign(a, { n: 0, since: now });
    if (++a.n > 4) return;
    attempts.set(key, a);
    dom.setRowChecked(row, checked);
  }

  // Scanning Gmail's list measures every row, which is slow on a big inbox.
  // Share one scan across everything that runs for a single key press; it's
  // dropped as soon as that code finishes. Anything that hides rows calls
  // forgetRows() so the next scan sees it.
  let rowCache = null;
  function rows() {
    if (rowCache) return rowCache;
    rowCache = dom.listRows();
    queueMicrotask(forgetRows);
    return rowCache;
  }
  function forgetRows() {
    rowCache = null;
  }

  function listActive() {
    return rows().length > 0;
  }

  function isPicked(row) {
    return picked.size > 0 && picked.has(dom.rowKey(row));
  }

  function wanted(row) {
    if (picked.size > 0) return isPicked(row);
    return row === cursorRow && !cursorUnticked;
  }

  // Makes Gmail's checkboxes match what natemail wants, and draws the cursor.
  // Each checkbox click makes Gmail redraw its toolbar, so while you're moving
  // with j/k (tickNow false) only the cursor is drawn. Gmail catches up when
  // you pause, or right away before any key or click that Gmail acts on.
  function apply(tickNow = true) {
    const holding = archivePending();
    const all = rows();
    clearTimeout(tickTimer);
    tickTimer = tickNow ? null : setTimeout(flushTicks, TICK_DELAY_MS);
    for (const r of all) {
      r.classList.toggle("natemail-cursor", r === cursorRow);
      r.classList.toggle("natemail-picked", isPicked(r));
      if (!tickNow) continue;
      const key = dom.rowKey(r);
      if (wanted(r)) {
        if (holding) continue; // ticked by `e` itself if you archive again
        managed.add(key);
        tick(r, true);
      } else if (managed.has(key)) {
        managed.delete(key);
        tick(r, false);
      }
    }
  }

  const TICK_DELAY_MS = 150;
  let tickTimer = null;
  // Brings Gmail's checkboxes up to date now, if a j/k burst left them behind.
  function flushTicks() {
    if (tickTimer === null) return;
    tickTimer = null;
    apply(true);
  }

  function setCursor(row, index) {
    if (row !== cursorRow) cursorUnticked = false;
    cursorRow = row;
    cursorIndex = index;
    apply();
  }

  // j/k: move the blue bar only. One list scan, two class changes.
  function moveTo(index) {
    let all = rows();
    if (listMoved() || !cursorRow || !all.includes(cursorRow)) {
      resync(false);
      all = rows();
    }
    if (all.length === 0) return;
    index = Math.max(0, Math.min(all.length - 1, index));
    const row = all[index];
    if (row !== cursorRow) {
      cursorUnticked = false;
      if (cursorRow) cursorRow.classList.remove("natemail-cursor");
      row.classList.add("natemail-cursor");
    }
    cursorRow = row;
    cursorIndex = index;
    clearTimeout(tickTimer);
    tickTimer = setTimeout(flushTicks, TICK_DELAY_MS);
    cursorRow.scrollIntoView({ block: "nearest" });
  }

  function listBase() {
    return location.hash.replace(/\/[A-Za-z0-9_-]{12,}$/, "");
  }
  function listMoved() {
    return listBase() !== lastBase;
  }

  // Keeps the cursor valid after Gmail changes the list or its checkboxes:
  // new mail arriving, a thread archived, selection cleared, a split opened.
  function resync(tickNow = true) {
    const base = listBase();
    if (base !== lastBase) {
      // A different list (another split, Inbox, a search): start at the top.
      lastBase = base;
      cursorRow = null;
      cursorIndex = 0;
      picked.clear();
      managed.clear();
      // Another list may rightly show a thread you archived (All Mail, a search).
      if (archiving.size > 0) {
        archiving.clear();
        stopConfirmationWatch();
        paintArchiving();
      }
    }
    const all = rows();
    if (all.length === 0) {
      cursorRow = null;
      return;
    }
    if (!cursorRow || !all.includes(cursorRow)) {
      // Row gone (archived, snoozed) or redrawn: take the one now in its place.
      cursorIndex = Math.min(cursorIndex, all.length - 1);
      cursorRow = all[cursorIndex];
      cursorUnticked = false;
    } else {
      cursorIndex = all.indexOf(cursorRow);
    }
    // Forget picks for threads that are gone.
    const present = new Set(all.map(dom.rowKey));
    for (const k of picked) if (!present.has(k)) picked.delete(k);
    apply(tickNow);
  }

  let pending = null;
  function scheduleResync() {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      resync(tickTimer === null); // mid j/k burst: keep Gmail's checkboxes waiting
    }, 60);
  }

  function togglePick() {
    resync();
    if (!cursorRow) return;
    const key = dom.rowKey(cursorRow);
    autoPick = null; // any pick you make with s is your own
    if (picked.has(key)) picked.delete(key);
    else picked.add(key);
    apply();
  }

  function clearPicks() {
    picked.clear();
    autoPick = null;
    apply();
  }

  // Mouse, one selection model with the keyboard:
  // - click a thread: cursor moves there and only it is selected (Gmail opens it)
  // - Shift+click: pick every thread from the cursor to the clicked one
  // - Ctrl/Cmd+click: pick or unpick one thread, keeping the others
  // - tick a checkbox by hand: pick or unpick that thread
  // Hovering changes nothing.
  const withModifier = (e) => e.shiftKey || e.ctrlKey || e.metaKey;

  function rowUnder(e) {
    if (!e.isTrusted || !e.target.closest) return null; // ignore natemail's own clicks
    const row = e.target.closest("tr.zA");
    if (!row || e.target.closest('[role="checkbox"]')) return null;
    return row;
  }

  // Shift/Ctrl/Cmd+click on a thread is natemail's: keep Gmail from opening
  // it or selecting text.
  function blockModifierClick(e) {
    if (withModifier(e) && rowUnder(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function modifierClick(e, row, index, all) {
    e.preventDefault();
    e.stopImmediatePropagation();
    autoPick = null;
    if (e.shiftKey) {
      const from = cursorRow && all.includes(cursorRow) ? all.indexOf(cursorRow) : index;
      const [a, b] = from < index ? [from, index] : [index, from];
      for (let i = a; i <= b; i++) picked.add(dom.rowKey(all[i]));
    } else {
      // The first Ctrl+click keeps the thread you were on, too.
      if (picked.size === 0 && cursorRow && cursorRow !== row && !cursorUnticked) picked.add(dom.rowKey(cursorRow));
      const key = dom.rowKey(row);
      if (picked.has(key)) picked.delete(key);
      else picked.add(key);
    }
    setCursor(row, index);
    row.scrollIntoView({ block: "nearest" });
  }

  function onMouseClick(e) {
    if (!e.isTrusted) return; // ignore natemail's own clicks
    const row = e.target.closest && e.target.closest("tr.zA");
    if (!row) return;
    const all = rows();
    const index = all.indexOf(row);
    if (index === -1) return;
    const onCheckbox = Boolean(e.target.closest('[role="checkbox"]'));
    if (!onCheckbox && withModifier(e)) return modifierClick(e, row, index, all);
    if (!onCheckbox) {
      // A plain click means "this one": drop earlier picks right away, so
      // a quick `e` can't archive threads you picked before.
      // Only draw now; Gmail's checkboxes follow once Gmail has handled the
      // click (or right away if you press a key).
      picked.clear();
      autoPick = null;
      if (row !== cursorRow) cursorUnticked = false;
      cursorRow = row;
      cursorIndex = index;
      apply(false);
      row.scrollIntoView({ block: "nearest" });
    }

    // Let Gmail toggle the box first, then read what it did.
    setTimeout(() => {
      if (onCheckbox) {
        const key = dom.rowKey(row);
        const nowChecked = dom.isRowChecked(row);
        if (picked.size === 0 && row === cursorRow) {
          // Unticking the cursor row by hand: respect it until the cursor moves.
          cursorUnticked = !nowChecked;
          if (nowChecked) managed.add(key);
        } else if (nowChecked) {
          picked.add(key);
          managed.add(key);
          // Picking a first thread by hand keeps the cursor thread too, so
          // nothing you could see as selected silently drops out.
          if (picked.size === 1 && cursorRow && cursorRow !== row && !cursorUnticked) {
            autoPick = dom.rowKey(cursorRow);
            picked.add(autoPick);
          }
        } else {
          picked.delete(key);
          managed.delete(key);
          // Only the automatic pick left: go back to plain cursor mode.
          if (picked.size === 1 && picked.has(autoPick)) picked.clear();
        }
        apply();
      } else if (!row.isConnected) {
        resync(); // Gmail redrew the list as it opened the thread
      }
    }, 0);
  }

  natemail.selection = {
    // Threads the next action applies to.
    selectedRows() {
      resync();
      return rows().filter(wanted);
    },
    cursorRow() {
      if (cursorRow && !cursorRow.isConnected) resync(); // Gmail just removed it
      return cursorRow && cursorRow.isConnected ? cursorRow : null;
    },
    // Re-checks everything right now. Call before an action reads selection.
    sync() {
      resync();
    },
    start() {
      new MutationObserver(scheduleResync).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-checked"],
      });
      window.addEventListener("hashchange", scheduleResync);
      document.addEventListener("click", onMouseClick, true);
      document.addEventListener("mousedown", blockModifierClick, true);
      document.addEventListener("mouseup", blockModifierClick, true);
      // Before Gmail acts on a key (#, l, v, Shift+I...) or a click, give it
      // the up-to-date checkboxes. natemail's own keys (j, k) never get here.
      window.addEventListener("keydown", flushTicks, true);
      window.addEventListener("mousedown", flushTicks, true);
      resync();
    },
  };

  const keys = natemail.keys;
  const next = () => moveTo(cursorIndex + 1);
  const prev = () => moveTo(cursorIndex - 1);
  keys.register({ key: "j", label: "j / ↓", help: "Next thread", when: listActive, run: next });
  keys.register({ key: "k", label: "k / ↑", help: "Previous thread", when: listActive, run: prev });
  keys.register({ key: "ArrowDown", when: listActive, run: next });
  keys.register({ key: "ArrowUp", when: listActive, run: prev });
  keys.register({ key: "s", help: "Pick / unpick thread (act on several at once)", when: listActive, run: togglePick });
  keys.register({
    key: "Escape",
    label: "Esc",
    help: "Unpick all",
    when: () => listActive() && picked.size > 0,
    run: clearPicks,
  });
  const open = () => {
    resync();
    if (cursorRow) dom.openRow(cursorRow);
  };
  keys.register({ key: "Enter", label: "Enter / o", help: "Open thread", when: () => listActive(), run: open });
  keys.register({ key: "o", when: () => listActive(), run: open });
  // Hides archived rows and moves the cursor to the next thread, without
  // waiting for Gmail. Runs right away, inside the key press, so a second `e`
  // straight after already sees the new cursor. Safe before Gmail handles the
  // key: Gmail archives by its checkboxes, and natemail doesn't tick the new
  // cursor row until Gmail has removed the archived ones.
  function hideArchived(targets) {
    if (targets.length === 0) return;
    const before = rows();
    const first = Math.min(...targets.map((r) => before.indexOf(r)).filter((i) => i >= 0));
    const keys = [];
    for (const r of targets) {
      const key = dom.rowKey(r);
      if (typeof key !== "string") {
        r.classList.add("natemail-archiving"); // a row with no thread id: mark the row itself
        continue;
      }
      keys.push(key);
      archiving.set(key, { goneAt: null, confirmed: false });
    }
    paintArchiving();
    if (keys.length) watchForConfirmation();
    picked.clear();
    autoPick = null;
    const after = rows();
    if (after.length > 0) {
      const index = Math.min(Number.isFinite(first) ? first : cursorIndex, after.length - 1);
      if (after[index] !== cursorRow) cursorUnticked = false;
      cursorRow = after[index];
      cursorIndex = index;
      cursorRow.scrollIntoView({ block: "nearest" });
    } else {
      cursorRow = null;
    }
    apply();
    setTimeout(() => giveUp(keys), ARCHIVE_GIVE_UP_MS);
  }

  // If Gmail still lists a thread we hid and never said "archived", show it
  // again and say so.
  function giveUp(keys) {
    archivePending();
    const stuck = keys.filter((k) => {
      const a = archiving.get(k);
      return a && !a.goneAt && !a.confirmed;
    });
    if (stuck.length === 0) return;
    for (const k of stuck) {
      archiving.delete(k);
      for (const r of document.querySelectorAll(rowSelector(k))) r.classList.remove("natemail-archiving");
    }
    if (![...archiving.values()].some((a) => !a.confirmed)) stopConfirmationWatch();
    paintArchiving();
    resync();
    const n = stuck.length;
    natemail.toast(`Gmail hasn't archived ${n === 1 ? "this thread" : n + " threads"} yet, so ${n === 1 ? "it's" : "they're"} back in the list.`, {
      error: true,
      ms: 5000,
    });
  }

  // Gmail's Undo (its toast button, or `z`) puts rows back. Show any we hid.
  function unhideAll() {
    for (const r of document.querySelectorAll("tr.zA.natemail-archiving")) r.classList.remove("natemail-archiving");
    archiving.clear();
    stopConfirmationWatch();
    paintArchiving();
    scheduleResync();
  }
  const anyHidden = () => archiving.size > 0 || Boolean(document.querySelector("tr.zA.natemail-archiving"));
  keys.register({ key: "z", passThrough: true, when: anyHidden, run: unhideAll });
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted || !e.target.closest) return;
      const el = e.target.closest('[role="button"], [role="link"], button, a, span');
      if (el && anyHidden() && /^\s*undo\s*$/i.test(el.textContent)) {
        unhideAll();
        return;
      }
      // Gmail's toolbar Archive button: it archives the ticked rows.
      const archiveBtn = e.target.closest('[role="button"][aria-label^="Archive"], [role="button"][data-tooltip^="Archive"]');
      if (archiveBtn && listActive()) hideArchived(rows().filter(dom.isRowChecked));
    },
    true
  );

  // `e` is Gmail's own archive. Right before Gmail sees the key, make sure the
  // checkboxes are exactly what natemail shows, then hide those rows at once.
  keys.register({
    key: "e",
    passThrough: true,
    when: listActive,
    run: () => {
      resync();
      const targets = rows().filter(wanted);
      for (const r of targets) {
        managed.add(dom.rowKey(r));
        dom.setRowChecked(r, true);
      }
      hideArchived(targets);
    },
  });
})();
