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

  // Fast selection: the cursor thread is "selected" in natemail only. Its
  // Gmail checkbox is ticked at the last moment, right before something acts
  // on it (e, h, #, ...), not on every move. Each tick makes Gmail redraw its
  // toolbar, and two of those per move (untick the old row, tick the new) is
  // what made moving and clicking feel slow. Threads you pick with `s` work
  // the same way: amber in natemail, ticked in Gmail only when you act. (Gmail
  // swaps the reading pane for "3 conversations selected" as soon as a box is
  // ticked, which fought with the preview and dropped picks.) Cmd+K can turn
  // this off.
  const LAZY_KEY = "fastSelection";
  let lazyTicks = true;
  // Gmail's own keys that act on the selected threads.
  const GMAIL_SELECTION_KEYS = new Set(["#", "!", "l", "v", "m", "y", "[", "]", "{", "}", "I", "U", "+", "-", "=", "_", "T"]);

  // Instant archive: threads you archived are hidden right away while Gmail
  // does the real archive in the background. They're hidden by thread id with
  // a style rule, not by a mark on the row: Gmail redraws its rows from
  // scratch (a new <tr>, classes reset), and a mark on the old row is lost,
  // which made archived threads pop back up for a second or two.
  // thread id -> { goneAt: when Gmail dropped it, confirmed: Gmail said "archived" }
  const archiving = new Map();
  const ARCHIVE_FORGET_MS = 30000; // keep hiding this long after Gmail drops it
  let archiveStyle = null;

  // `e` is your own key press and goes straight to Gmail, with exactly the
  // right rows ticked. (natemail can't press `e` for you: Gmail ignores key
  // presses made by an extension, which is why a held-back archive never
  // went through.) Gmail takes an archived row off the list at once, so a
  // row still listed FIRST_CHECK_MS later wasn't archived: try once more with
  // Gmail's own Archive button, and GIVE_UP_MS after that show the thread
  // again and say so.
  const FIRST_CHECK_MS = 2500;
  const GIVE_UP_MS = 8000;
  const MAX_TRIES = 2;
  const WATCH_MS = 1000;

  // Timing log for profiling in real Gmail: off unless you run
  // localStorage.setItem('natemail:perf', '1') in the console first.
  function perfEnabled() {
    try {
      return localStorage.getItem("natemail:perf") === "1";
    } catch (err) {
      return false;
    }
  }
  function perfLog(msg) {
    if (perfEnabled()) console.log("[natemail] " + msg);
  }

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
  // Is the message list on screen? (Not when a thread is open full screen:
  // then "not listed" doesn't mean Gmail archived it.)
  function listShowing(main = dom.visibleMainArea()) {
    return Boolean(main && (main.querySelector("tr.zA") || !main.querySelector("h2.hP")));
  }

  function archivePending() {
    if (archiving.size === 0) return false;
    const main = dom.visibleMainArea();
    const showing = listShowing(main);
    const now = Date.now();
    let waiting = false;
    let changed = false;
    const gone = [];
    for (const [key, a] of archiving) {
      const listed = main && main.querySelector(listedSelector(key));
      if (!listed && !a.goneAt && showing) {
        a.goneAt = now;
        gone.push(key);
      }
      if (listed && !a.goneAt) waiting = true;
      if (a.goneAt && now - a.goneAt > ARCHIVE_FORGET_MS) {
        archiving.delete(key);
        changed = true;
      }
    }
    if (changed) paintArchiving();
    return waiting;
  }

  // Gmail says "Conversation archived" when the archive went through, and
  // shows an error notice when it fails. Watch for both: the confirmation
  // means "keep waiting, however long it takes", and the error is the ONLY
  // thing that brings a hidden row back. A row is never restored just
  // because time passed — on a slow connection Gmail may take far longer
  // than any fixed deadline, and the archive usually went through.
  const ARCHIVE_CONFIRM_RE = /\b(conversation|thread|message)s? archived\b/i;
  const ARCHIVE_ERROR_RE = /something went wrong|an error occurred|encountered a problem|was not archived|not archived|couldn'?t archive/i;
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
          if (text.length >= 300) continue;
          if (ARCHIVE_ERROR_RE.test(text)) {
            restoreStuck();
            return;
          }
          if (ARCHIVE_CONFIRM_RE.test(text)) {
            // Only threads already sent: a confirmation can't be about the
            // ones still waiting in the Undo window.
            const done = [];
            for (const [k, a] of archiving) {
              if (a.sentAt) {
                a.confirmed = true;
                done.push(k);
              }
            }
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

  // Gmail reported an error: put back every thread that's still listed and
  // was never confirmed archived, drop it from the pending batch, and say so
  // plainly. Threads Gmail already dropped stay dropped.
  function restoreStuck(only = null, why = "couldn't") {
    archivePending();
    const stuck = (only || [...archiving.keys()]).filter((k) => {
      const a = archiving.get(k);
      return a && !a.goneAt && !a.confirmed && (only || a.sentAt);
    });
    if (stuck.length === 0) return;
    for (const k of stuck) {
      archiving.delete(k);
      for (const r of document.querySelectorAll(rowSelector(k))) {
        r.classList.remove("natemail-archiving");
        // Leave no tick behind: a leftover tick would ride along with the
        // next archive or snooze.
        managed.delete(k);
        if (dom.isRowChecked(r)) dom.setRowChecked(r, false);
      }
    }
    if (![...archiving.values()].some((a) => !a.confirmed)) stopConfirmationWatch();
    paintArchiving();
    resync();
    const n = stuck.length;
    natemail.toast(`Gmail ${why} archive ${n === 1 ? "this thread" : n + " threads"}, so ${n === 1 ? "it's" : "they're"} back in the list. Press e to try again.`, {
      error: true,
      ms: 5000,
    });
  }

  // No give-up timer anymore. This watchdog only forgets threads Gmail
  // dropped a while ago, so the hide rule stays short; it never restores.
  let watchdog = null;
  function watchdogTick() {
    watchdog = null;
    archivePending();
    checkSent();
    if (archiving.size > 0) watchdog = setTimeout(watchdogTick, WATCH_MS);
  }
  function checkSent() {
    if (!listShowing()) return;
    const now = Date.now();
    const late = [...archiving].filter(
      ([, a]) => a.sentAt && !a.goneAt && !a.confirmed && now - a.sentAt > (a.tries < MAX_TRIES ? FIRST_CHECK_MS : GIVE_UP_MS)
    );
    const retry = late.filter(([, a]) => a.tries < MAX_TRIES).map(([k]) => k);
    const giveUp = late.filter(([, a]) => a.tries >= MAX_TRIES).map(([k]) => k);
    if (retry.length) {
      perfLog(`archive retry for ${retry.length} thread(s)`);
      retryArchive(retry);
    }
    if (giveUp.length) restoreStuck(giveUp, "didn't");
  }
  function ensureWatchdog() {
    if (!watchdog) watchdog = setTimeout(watchdogTick, WATCH_MS);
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
  // So the scan is cached between key presses, indexed by thread id, and
  // rebuilt only when Gmail's DOM actually gains or loses rows (the
  // MutationObserver in start()), when the list changes, or when natemail
  // itself hides or shows rows (paintArchiving calls forgetRows()).
  // A j/k press then touches only the old and new cursor rows.
  let rowCache = null; // { list: [...rows], indexByKey: Map<string, number> }
  let rowCacheDirty = true;
  function rows() {
    if (!rowCacheDirty && rowCache) return rowCache.list;
    const t0 = perfEnabled() ? performance.now() : 0;
    const list = dom.listRows();
    const indexByKey = new Map();
    list.forEach((r, i) => {
      const k = dom.rowKey(r);
      if (typeof k === "string") indexByKey.set(k, i);
    });
    rowCache = { list, indexByKey };
    rowCacheDirty = false;
    perfLog(`scan: ${list.length} rows in ${(performance.now() - t0).toFixed(1)}ms`);
    return list;
  }
  function forgetRows() {
    rowCacheDirty = true;
  }
  // A row's place in the cached list, by thread id: no scanning, no DOM work.
  // -1 when the cache is stale or the row isn't in it.
  function cachedIndex(row) {
    if (!rowCache || rowCacheDirty || !row) return -1;
    const k = dom.rowKey(row);
    if (typeof k !== "string") return -1;
    const i = rowCache.indexByKey.get(k);
    return i !== undefined && rowCache.list[i] === row ? i : -1;
  }

  // Tells other features (the preview) when YOU moved the cursor: j/k, or an
  // archive or snooze taking the thread you were on. Not on opening a list.
  const moveListeners = [];
  function notifyMove() {
    for (const cb of moveListeners) cb(cursorRow);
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
        if (lazyTicks && !dom.isRowChecked(r)) continue; // ticked when an action needs it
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

  // j/k: move the blue bar only. The cached list and its thread-id index
  // make this two class changes; a scan happens only after Gmail's rows
  // actually changed (or the cursor fell out of the list: resync).
  function moveTo(index) {
    const t0 = perfEnabled() ? performance.now() : 0;
    let all = rows();
    if (listMoved() || !cursorRow || cachedIndex(cursorRow) === -1) {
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
    notifyMove();
    perfLog(`key move: ${(performance.now() - t0).toFixed(1)}ms`);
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
    // Rows that belong to another split are hidden first (claims.js), so the
    // cursor never lands on one.
    if (natemail.claims && natemail.claims.sweep(true)) forgetRows();
    const base = listBase();
    const sameList = base === lastBase;
    if (base !== lastBase) {
      // A different list (another split, Inbox, a search): start at the top.
      lastBase = base;
      cursorRow = null;
      cursorIndex = 0;
      picked.clear();
      // Untick what natemail ticked before forgetting it. Gmail can keep the
      // same rows (and their ticks) across lists, and a leftover tick would
      // ride along with the next archive or snooze unseen.
      for (const r of dom.listRows()) {
        if (managed.has(dom.rowKey(r)) && dom.isRowChecked(r)) dom.setRowChecked(r, false);
      }
      managed.clear();
      forgetRows();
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
      const hadCursor = Boolean(cursorRow);
      cursorIndex = Math.min(cursorIndex, all.length - 1);
      cursorRow = all[cursorIndex];
      cursorUnticked = false;
      if (sameList && hadCursor) notifyMove();
    } else {
      const ci = cachedIndex(cursorRow);
      cursorIndex = ci >= 0 ? ci : all.indexOf(cursorRow);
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
    fastOn: () => lazyTicks,
    async toggleFast() {
      lazyTicks = !lazyTicks;
      await chrome.storage.sync.set({ [LAZY_KEY]: lazyTicks });
      apply();
      natemail.toast(lazyTicks ? "Fast selection on." : "Fast selection off: the cursor thread's checkbox is always ticked.");
    },
    onMove(cb) {
      moveListeners.push(cb);
    },
    // Another feature hid or showed list rows: look at the list again.
    rowsChanged() {
      forgetRows();
      scheduleResync();
    },
    cursorRow() {
      if (cursorRow && !cursorRow.isConnected) resync(); // Gmail just removed it
      return cursorRow && cursorRow.isConnected ? cursorRow : null;
    },
    // Re-checks everything right now. Call before an action reads selection.
    // Also makes Gmail's checkboxes exactly the selection, unticking
    // anything else, so the action can't take extra threads.
    sync() {
      resync();
      exactTicks(rows().filter(wanted));
    },
    start() {
      new MutationObserver(scheduleResync).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-checked"],
      });
      // The row cache is rebuilt only when rows actually come and go.
      // (Class changes, checkbox ticks and toolbar redraws don't count.)
      new MutationObserver((records) => {
        for (const rec of records) {
          for (const n of [...rec.addedNodes, ...rec.removedNodes]) {
            if (n.nodeType === 1 && (n.matches("tr.zA") || (n.querySelector && n.querySelector("tr.zA")))) {
              forgetRows();
              return;
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
      window.addEventListener("hashchange", scheduleResync);
      window.addEventListener("hashchange", forgetRows);
      document.addEventListener("click", onMouseClick, true);
      document.addEventListener("mousedown", blockModifierClick, true);
      document.addEventListener("mouseup", blockModifierClick, true);
      // Before Gmail acts on a key (#, l, v, Shift+I...) or a click, give it
      // the up-to-date checkboxes. natemail's own keys (j, k) never get here.
      window.addEventListener(
        "keydown",
        (e) => {
          flushTicks();
          // Fast selection: tick the selection now, for Gmail's own keys that
          // act on it. (natemail's keys, like e and h, do this themselves.)
          if (!lazyTicks || !e.isTrusted || keys.lastHandled === e) return;
          if (!GMAIL_SELECTION_KEYS.has(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
          if (keys.modalOpen || dom.isTyping(e.target) || !listActive()) return;
          exactTicks(rows().filter(wanted));
        },
        true
      );
      chrome.storage.sync.get(LAZY_KEY).then((data) => {
        if (typeof data[LAZY_KEY] === "boolean") lazyTicks = data[LAZY_KEY];
        apply();
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "sync" && changes[LAZY_KEY]) {
          lazyTicks = changes[LAZY_KEY].newValue !== false;
          apply();
        }
      });
      window.addEventListener(
        "mousedown",
        (e) => {
          flushTicks();
          // Fast selection: about to click one of Gmail's toolbar buttons
          // (Archive, Snooze, Delete ...)? Tick the selection first, so the
          // button acts on the thread you're on.
          if (!lazyTicks || !e.isTrusted || !e.target.closest || !listActive()) return;
          const b = e.target.closest('[role="button"]');
          if (!b || b.closest("tr.zA") || b.closest('[class*="natemail"]')) return;
          const thread = dom.openThread();
          if (thread && thread.contains(b)) return;
          exactTicks(rows().filter(wanted));
        },
        true
      );
      // Left over from a version that saved unfinished archives here.
      try {
        localStorage.removeItem("natemail:outbox");
      } catch (err) {}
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
  // straight after already sees the new cursor. While threads are hidden,
  // natemail doesn't tick the new cursor row, so nothing Gmail does with its
  // checkboxes can archive the wrong thread.
  function hideArchived(targets, quiet = false) {
    if (targets.length === 0) return;
    const t0 = perfEnabled() ? performance.now() : 0;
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
      archiving.set(key, { goneAt: null, confirmed: false, sentAt: Date.now(), tries: 1 });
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
    // The hidden rows keep the cursor class otherwise: apply() below only
    // visits visible rows, and a hidden row sits in the DOM until Gmail
    // removes it.
    for (const r of targets) if (r !== cursorRow) r.classList.remove("natemail-cursor");
    if (cursorRow) cursorRow.classList.add("natemail-cursor");
    apply();
    ensureWatchdog();
    if (cursorRow && !quiet) notifyMove();
    perfLog(`archive hide: ${(performance.now() - t0).toFixed(1)}ms for ${targets.length} thread(s)`);
  }

  // Makes Gmail's checkboxes exactly these rows: ticks them and unticks
  // every other row, hidden ones too. Called right before anything acts on
  // the checkboxes (archive, snooze), so a stray tick can't ride along.
  function exactTicks(targets) {
    const main = dom.visibleMainArea();
    if (!main) return;
    clearTimeout(tickTimer);
    tickTimer = null;
    const set = new Set(targets);
    for (const r of main.querySelectorAll("tr.zA")) {
      const k = dom.rowKey(r);
      if (set.has(r)) {
        managed.add(k);
        dom.setRowChecked(r, true);
      } else if (dom.isRowChecked(r)) {
        managed.delete(k);
        dom.setRowChecked(r, false);
      }
    }
  }

  // Gmail didn't archive these the first time: tick exactly them and click
  // Gmail's own Archive button. (A click works where a key press doesn't;
  // it's how Remind me drives Snooze.)
  function retryArchive(keys) {
    const main = dom.visibleMainArea();
    const targets = keys.map((k) => main && main.querySelector(rowSelector(k))).filter(Boolean);
    if (targets.length === 0) return;
    exactTicks(targets);
    const now = Date.now();
    for (const k of keys) {
      const a = archiving.get(k);
      if (a) {
        a.sentAt = now;
        a.tries += 1;
      }
    }
    clickArchive();
  }

  // Clicks Gmail's Archive button for the ticked rows. Waits a beat first:
  // Gmail needs a moment to take in the ticks and show the button. If the
  // button never shows, the rows stay hidden until the next check, which
  // brings them back with a message.
  const SETTLE_MS = 80;
  function clickArchive() {
    return new Promise((r) => setTimeout(r, SETTLE_MS))
      .then(() => dom.waitFor(() => dom.toolbarButton("Archive"), "finding Gmail's Archive button", 1500))
      .then((btn) => dom.realClick(btn))
      .catch(() => perfLog("no Archive button found"));
  }

  // Gmail's Undo (its toast button, or `z`) puts rows back: show what we hid.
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

  // `e` with nothing picked is Gmail's own archive, pressed by you. Right
  // before Gmail sees the key, make its checkboxes exactly the cursor thread,
  // then hide that row at once. Gmail archives it as the key arrives.
  //
  // `e` with threads picked doesn't go to Gmail as a key: with a thread open
  // in the reading pane, Gmail's `e` can take the open thread instead of the
  // ticked ones. So natemail ticks exactly the picked threads and clicks
  // Gmail's own Archive button, which always acts on the ticked rows. The
  // preview of the next thread waits until that click is done.
  keys.register({
    key: "e",
    passThrough: () => picked.size === 0,
    when: listActive,
    run: () => {
      resync();
      const targets = rows().filter(wanted);
      if (picked.size > 0) return bulkArchive(targets);
      exactTicks(targets);
      hideArchived(targets);
    },
  });

  // ---- Archiving several picked threads -------------------------------------
  // Done the way Remind me does it, which is the one bulk action known to
  // work in real Gmail: tick the rows while they're still on screen, wait
  // for Gmail's button, click it, and let Gmail take the rows away. The rows
  // are only dimmed meanwhile, never hidden: Gmail didn't archive rows that
  // natemail had already hidden.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let bulkBusy = false;
  let leavingStyle = null;
  function paintLeaving(keys) {
    if (!leavingStyle) {
      leavingStyle = document.createElement("style");
      leavingStyle.id = "natemail-leaving";
    }
    if (!leavingStyle.isConnected) (document.head || document.documentElement).append(leavingStyle);
    leavingStyle.textContent = keys.length ? keys.map(rowSelector).join(",\n") + " { opacity: 0.3 !important; }" : "";
  }
  // Gmail's Archive buttons on screen, the list toolbar's first (not the
  // one that belongs to a thread open in the reading pane).
  function archiveButtons() {
    const thread = dom.openThread();
    const all = [...document.querySelectorAll('[role="button"][aria-label], [role="button"][data-tooltip]')].filter(
      (b) =>
        dom.visible(b) &&
        !b.closest("tr.zA") &&
        (/^archive/i.test(b.getAttribute("aria-label") || "") || /^archive/i.test(b.getAttribute("data-tooltip") || ""))
    );
    return all.sort((a, b) => Number(Boolean(thread && thread.contains(a))) - Number(Boolean(thread && thread.contains(b))));
  }
  async function bulkArchive(targets) {
    if (bulkBusy || targets.length === 0) return;
    const keysOf = targets.map(dom.rowKey).filter((k) => typeof k === "string");
    if (keysOf.length !== targets.length) {
      natemail.toast("natemail can't read these threads' ids, so it can't archive them together.", { error: true, ms: 5000 });
      return;
    }
    bulkBusy = true;
    const main = () => dom.visibleMainArea();
    const rowsNow = () => keysOf.map((k) => main() && main().querySelector(rowSelector(k))).filter(Boolean);
    const listed = () => keysOf.filter((k) => main() && main().querySelector(listedSelector(k)));
    const diag = { want: keysOf.length, ticked: 0, buttons: 0, clicks: 0 };
    try {
      paintLeaving(keysOf);
      for (let attempt = 0; attempt < 2 && listed().length > 0; attempt++) {
        exactTicks(rowsNow());
        await sleep(120); // Gmail takes in the ticks and shows its buttons
        // A tick Gmail dropped (it redrew the row): tick it again.
        for (const r of rowsNow()) if (!dom.isRowChecked(r)) dom.setRowChecked(r, true);
        let buttons = [];
        const until = Date.now() + 2000;
        while (Date.now() < until && (buttons = archiveButtons()).length === 0) await sleep(50);
        diag.ticked = rowsNow().filter(dom.isRowChecked).length;
        diag.buttons = buttons.length;
        if (buttons.length === 0) break;
        dom.realClick(buttons[0]);
        diag.clicks += 1;
        const gone = Date.now() + 4000;
        while (Date.now() < gone && listed().length > 0) await sleep(100);
      }
      const left = listed();
      paintLeaving([]);
      if (left.length === 0) {
        picked.clear();
        autoPick = null;
        forgetRows();
        resync();
        if (cursorRow) notifyMove();
        return;
      }
      // Still there: leave them picked (amber), unticked, and say what was seen.
      for (const r of rowsNow()) if (dom.isRowChecked(r)) dom.setRowChecked(r, false);
      const n = left.length;
      natemail.toast(
        `Gmail didn't archive ${n === 1 ? "this thread" : n + " threads"}. They're still picked. ` +
          `[report this: ticked ${diag.ticked}/${diag.want}, archive buttons ${diag.buttons}, clicks ${diag.clicks}]`,
        { error: true, ms: 15000 }
      );
    } finally {
      bulkBusy = false;
      paintLeaving([]);
    }
  }
})();
