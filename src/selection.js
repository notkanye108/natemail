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
  const ARCHIVE_FORGET_MS = 30000; // keep hiding this long after Gmail drops it
  let archiveStyle = null;

  // Natemail's own Undo: pressing `e` no longer lets Gmail archive at once.
  // The threads are hidden right away and held in pendingBatch for a 5s Undo
  // window; when the window closes they're sent to Gmail as ONE archive.
  // Undo (the toast's button, or `z` while the toast is up) cancels the batch
  // before anything reaches Gmail, so the threads simply come back.
  const UNDO_WINDOW_MS = 5000;
  const pendingBatch = new Map(); // row key (or the row itself) -> row
  let flushTimer = null;
  let flushing = false; // true while the batched `e` is being handed to Gmail
  let undoToastEl = null;

  // Making sure an archive happens, not just that the row is hidden:
  // - Gmail removes an archived row from the list at once. If a row we sent
  //   is still listed RETRY_MS later and Gmail never said "archived", the
  //   archive didn't take: send it again, up to MAX_TRIES in all. After
  //   that, show the thread again and say so, instead of hiding it until a
  //   reload brings it back.
  // - Every archive not yet confirmed is also saved in this browser (the
  //   outbox), so a reload, a closed tab, or leaving the list can't lose
  //   it. It's finished the next time the thread shows up in an inbox list.
  const RETRY_MS = 10000;
  const MAX_TRIES = 3;
  const OUTBOX_KEY = "natemail:outbox";
  const OUTBOX_MAX_AGE_MS = 10 * 60 * 1000;
  function readOutbox() {
    try {
      const box = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "{}");
      return box && typeof box === "object" ? box : {};
    } catch (err) {
      return {};
    }
  }
  function writeOutbox(box) {
    try {
      if (Object.keys(box).length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(box));
      else localStorage.removeItem(OUTBOX_KEY);
    } catch (err) {
      // Storage blocked: archives still work, they just won't survive a reload.
    }
  }
  function outboxAdd(rowsToAdd) {
    const box = readOutbox();
    for (const r of rowsToAdd) {
      const k = dom.rowKey(r);
      if (typeof k === "string") box[k] = { at: Date.now(), unread: r.classList.contains("zE") };
    }
    writeOutbox(box);
  }
  function outboxRemove(keys) {
    const box = readOutbox();
    let changed = false;
    for (const k of keys) {
      if (k in box) {
        delete box[k];
        changed = true;
      }
      resume.delete(k);
    }
    if (changed) writeOutbox(box);
  }
  // Archives to finish once their threads show up again: key -> { at, unread }.
  const resume = new Map();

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
    if (gone.length) outboxRemove(gone); // Gmail took it: done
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
            outboxRemove(done);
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
    outboxRemove(stuck);
    for (const k of stuck) {
      archiving.delete(k);
      pendingBatch.delete(k);
      for (const r of document.querySelectorAll(rowSelector(k))) r.classList.remove("natemail-archiving");
    }
    if (pendingBatch.size === 0) {
      clearTimeout(flushTimer);
      flushTimer = null;
      hideUndoToast();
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
    if (archiving.size > 0) watchdog = setTimeout(watchdogTick, 4000);
  }
  function checkSent() {
    if (!listShowing() || typingNow()) return;
    const now = Date.now();
    const late = [...archiving].filter(([, a]) => a.sentAt && !a.goneAt && !a.confirmed && now - a.sentAt > RETRY_MS);
    const retry = late.filter(([, a]) => a.tries < MAX_TRIES).map(([k]) => k);
    const giveUp = late.filter(([, a]) => a.tries >= MAX_TRIES).map(([k]) => k);
    if (retry.length) {
      perfLog(`archive retry for ${retry.length} thread(s)`);
      send(retry);
    }
    if (giveUp.length) restoreStuck(giveUp, "didn't");
  }
  function ensureWatchdog() {
    if (!watchdog) watchdog = setTimeout(watchdogTick, 4000);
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
    const base = listBase();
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
      // A pending archive belongs to the old list. natemail's own ways of
      // leaving (split tabs, Cmd+K) and Gmail's `g` keys send it first, so
      // this only happens when something else changed lists. By then the old
      // rows are gone, and an `e` here would archive the wrong threads.
      // They stay in the outbox and are finished when the threads show up
      // in an inbox list again (tryResume).
      const unfinished = [...pendingBatch.keys()];
      for (const [k, a] of archiving) if (!a.goneAt && !a.confirmed) unfinished.push(k);
      const box = readOutbox();
      for (const k of unfinished) if (typeof k === "string" && box[k]) resume.set(k, box[k]);
      if (pendingBatch.size > 0) {
        pendingBatch.clear();
        clearTimeout(flushTimer);
        flushTimer = null;
        hideUndoToast();
      }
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
      const ci = cachedIndex(cursorRow);
      cursorIndex = ci >= 0 ? ci : all.indexOf(cursorRow);
    }
    // Forget picks for threads that are gone.
    const present = new Set(all.map(dom.rowKey));
    for (const k of picked) if (!present.has(k)) picked.delete(k);
    apply(tickNow);
    tryResume();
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
    beforeLeave: () => beforeLeave(),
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
      window.addEventListener("keydown", flushTicks, true);
      window.addEventListener("mousedown", flushTicks, true);
      // Gmail's "go to" keys (g then i, s, t, ...) leave the list: send what's
      // waiting the moment you press g.
      window.addEventListener(
        "keydown",
        (e) => {
          if (!e.isTrusted || e.key !== "g" || e.metaKey || e.ctrlKey || e.altKey) return;
          if (keys.modalOpen || dom.isTyping(e.target) || pendingBatch.size === 0) return;
          clearTimeout(flushTimer);
          flushBatch();
        },
        true
      );
      // Archives saved before a reload or closed tab.
      const now = Date.now();
      const box = readOutbox();
      for (const [k, r] of Object.entries(box)) {
        if (r && now - r.at < OUTBOX_MAX_AGE_MS) resume.set(k, r);
        else delete box[k];
      }
      writeOutbox(box);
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
  // sent: Gmail is archiving these already (its toolbar button), so they
  // skip natemail's Undo window and go straight to being checked on.
  function hideArchived(targets, sent = false) {
    if (targets.length === 0) return;
    if (sent) outboxAdd(targets);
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
      archiving.set(key, { goneAt: null, confirmed: false, sentAt: sent ? Date.now() : null, tries: sent ? 1 : 0 });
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
    // visits visible rows, and a hidden row isn't Gmail-removed anymore —
    // it sits in the DOM until the batch flushes.
    for (const r of targets) if (r !== cursorRow) r.classList.remove("natemail-cursor");
    if (cursorRow) cursorRow.classList.add("natemail-cursor");
    apply();
    ensureWatchdog();
    perfLog(`archive hide: ${(performance.now() - t0).toFixed(1)}ms for ${targets.length} thread(s)`);
  }

  // ---- Natemail's Undo: the pending batch --------------------------------

  function showUndoToast() {
    if (!undoToastEl) {
      undoToastEl = document.createElement("div");
      undoToastEl.className = "natemail-toast natemail-undo-toast";
      const label = document.createElement("span");
      label.className = "natemail-undo-label";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "natemail-undo-btn";
      btn.textContent = "Undo";
      undoToastEl.append(label, btn);
    }
    if (!undoToastEl.isConnected) document.body.append(undoToastEl);
    undoToastEl.querySelector(".natemail-undo-label").textContent =
      pendingBatch.size === 1 ? "Archived 1 thread." : `Archived ${pendingBatch.size} threads.`;
  }
  function hideUndoToast() {
    if (undoToastEl) undoToastEl.remove();
  }

  // Hold these threads for the Undo window. Each new archive restarts the
  // window, so a burst of `e` presses is one batch with one send at the end.
  function addToBatch(targets) {
    for (const r of targets) pendingBatch.set(dom.rowKey(r), r);
    if (pendingBatch.size === 0) return;
    outboxAdd(targets);
    showUndoToast();
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flushBatch, UNDO_WINDOW_MS);
  }

  // Undo while the window is open: nothing was sent to Gmail yet, so this
  // just unhides the threads where they were and cancels the batch.
  function undoBatch() {
    if (pendingBatch.size === 0) return;
    outboxRemove([...pendingBatch.keys()].filter((k) => typeof k === "string"));
    for (const [key, row] of pendingBatch) {
      if (typeof key === "string") archiving.delete(key);
      else if (row) row.classList.remove("natemail-archiving");
    }
    pendingBatch.clear();
    clearTimeout(flushTimer);
    flushTimer = null;
    hideUndoToast();
    if (archiving.size === 0) stopConfirmationWatch();
    paintArchiving();
    resync();
  }

  // You're typing (compose, a reply, search): Gmail may not act on an `e`
  // then, so archives wait until you're done.
  function typingNow() {
    if (natemail.typingGuard && natemail.typingGuard.armed()) return true;
    const el = document.activeElement;
    return Boolean(el && el !== document.body && dom.isTyping(el));
  }

  // The window closed: send the whole batch to Gmail as one archive. If you're
  // typing, or the list isn't on screen (a thread open full screen), wait and
  // try again in a second: sending then could miss, and the threads stay
  // hidden meanwhile.
  function flushBatch() {
    flushTimer = null;
    if (pendingBatch.size === 0) return;
    if (typingNow() || !listShowing()) {
      flushTimer = setTimeout(flushBatch, 1000);
      return;
    }
    hideUndoToast();
    const keys = [...pendingBatch.keys()];
    const saved = new Map(pendingBatch);
    pendingBatch.clear();
    send(keys, saved);
  }

  // Archive these threads in Gmail now: tick exactly them, then hand Gmail
  // one `e`. The `e` binding lets it pass while `flushing` is set, so
  // natemail doesn't hold its own key press.
  function send(keys, savedRows = new Map()) {
    const main = dom.visibleMainArea();
    if (!main) return;
    const targets = [];
    const gone = [];
    for (const key of keys) {
      // Gmail redraws rows as brand-new elements (new mail, a refresh), so
      // look each thread up again by id. (Its row is hidden, so search the
      // list directly: dom.listRows() only returns rows you can see.)
      let r = typeof key === "string" ? main.querySelector(rowSelector(key)) : null;
      if (!r) {
        const saved = savedRows.get(key) || (typeof key !== "string" ? key : null);
        if (saved && saved.isConnected) r = saved;
      }
      if (r) targets.push(r);
      else if (typeof key === "string") gone.push(key);
    }
    // Not in the list anymore while the list is showing: already archived.
    if (gone.length && listShowing(main)) {
      for (const k of gone) {
        const a = archiving.get(k);
        if (a && !a.goneAt) a.goneAt = Date.now();
      }
      outboxRemove(gone);
    }
    if (targets.length === 0) return;
    // Untick everything else first, so the `e` takes only these.
    const set = new Set(targets);
    for (const r of main.querySelectorAll("tr.zA")) {
      if (!set.has(r) && dom.isRowChecked(r)) dom.setRowChecked(r, false);
    }
    for (const r of targets) {
      managed.add(dom.rowKey(r));
      dom.setRowChecked(r, true);
      const a = archiving.get(dom.rowKey(r));
      if (a) {
        a.sentAt = Date.now();
        a.tries += 1;
      }
    }
    watchForConfirmation();
    ensureWatchdog();
    // The keydown below makes flushTicks run first; it must not untick these.
    clearTimeout(tickTimer);
    tickTimer = null;
    flushing = true;
    try {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }));
    } finally {
      flushing = false;
    }
  }

  // Finish archives saved before a reload, a closed tab or leaving the list,
  // once their threads show up in an inbox list (Inbox or any split). Skips
  // a thread that's unread now but wasn't when you archived it: a new reply
  // came in, and you should see it.
  function inboxList() {
    const h = location.hash;
    let decoded = h;
    try {
      decoded = decodeURIComponent(h);
    } catch (err) {}
    return dom.isInboxHash(h) || /in:inbox/i.test(decoded);
  }
  function tryResume() {
    if (resume.size === 0 || !inboxList() || !listShowing() || typingNow()) return;
    const main = dom.visibleMainArea();
    const now = Date.now();
    const found = [];
    const drop = [];
    for (const [key, r] of resume) {
      if (now - r.at > OUTBOX_MAX_AGE_MS) {
        drop.push(key);
        continue;
      }
      const row = main.querySelector(rowSelector(key));
      if (!row) continue;
      if (row.classList.contains("zE") && !r.unread) drop.push(key);
      else found.push(row);
    }
    if (drop.length) outboxRemove(drop);
    if (found.length === 0) return;
    for (const row of found) resume.delete(dom.rowKey(row));
    hideArchived(found);
    send(found.map(dom.rowKey));
    const n = found.length;
    natemail.toast(`Finishing ${n === 1 ? "an archive" : n + " archives"} that hadn't gone through yet.`);
  }

  // Send the pending archive now instead of when the Undo window closes,
  // then wait (up to 2s) for Gmail to take the rows away. Call before
  // natemail itself leaves the list, so nothing is lost on the way out.
  function beforeLeave() {
    if (pendingBatch.size === 0) return Promise.resolve();
    clearTimeout(flushTimer);
    const keys = [...pendingBatch.keys()].filter((k) => typeof k === "string");
    flushBatch();
    const main = dom.visibleMainArea();
    const stillListed = () => main && keys.some((k) => main.querySelector(listedSelector(k)));
    return new Promise((resolve) => {
      const t0 = Date.now();
      (function wait() {
        if (!stillListed() || Date.now() - t0 > 2000) resolve();
        else setTimeout(wait, 50);
      })();
    });
  }

  // Leaving the tab (switching to another tab, closing it, reloading):
  // send the archive now. If the window waited, it might never be sent.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && pendingBatch.size > 0) {
      clearTimeout(flushTimer);
      flushBatch();
    }
  });
  window.addEventListener("pagehide", () => {
    if (pendingBatch.size > 0) {
      clearTimeout(flushTimer);
      flushBatch();
    }
  });

  // Gmail's Undo (its toast button, or `z`) puts rows back. Show any we hid
  // for Gmail — but not threads in natemail's pending batch: those were
  // never sent to Gmail, so they aren't Gmail's to undo.
  function unhideAll() {
    for (const r of document.querySelectorAll("tr.zA.natemail-archiving")) {
      if (!pendingBatch.has(r)) r.classList.remove("natemail-archiving");
    }
    const undone = [...archiving.keys()].filter((k) => !pendingBatch.has(k));
    for (const k of undone) archiving.delete(k);
    outboxRemove(undone.filter((k) => typeof k === "string"));
    if (archiving.size === 0) stopConfirmationWatch();
    paintArchiving();
    scheduleResync();
  }
  const anyHidden = () => archiving.size > 0 || Boolean(document.querySelector("tr.zA.natemail-archiving"));
  // While natemail's Undo toast is up, `z` is natemail's Undo: the archive
  // hasn't been sent, so z cancels it instead of reaching Gmail. Once the
  // batch has been sent, `z` is Gmail's Undo again, as before.
  keys.register({ key: "z", when: () => pendingBatch.size > 0, run: undoBatch });
  keys.register({ key: "z", passThrough: true, when: () => pendingBatch.size === 0 && anyHidden(), run: unhideAll });
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted || !e.target.closest) return;
      // Natemail's own Undo button: cancel the pending batch.
      if (e.target.closest(".natemail-undo-toast")) {
        e.stopPropagation();
        undoBatch();
        return;
      }
      const el = e.target.closest('[role="button"], [role="link"], button, a, span');
      if (el && anyHidden() && /^\s*undo\s*$/i.test(el.textContent)) {
        unhideAll();
        return;
      }
      // Gmail's toolbar Archive button: it archives the ticked rows.
      const archiveBtn = e.target.closest('[role="button"][aria-label^="Archive"], [role="button"][data-tooltip^="Archive"]');
      if (archiveBtn && listActive()) hideArchived(rows().filter(dom.isRowChecked), true);
    },
    true
  );

  // `e` is held by natemail now: hide the rows at once and hold the archive
  // for the Undo window (see addToBatch). Gmail only sees an `e` when the
  // batch flushes — that synthetic press is let through (passThrough while
  // `flushing`), and run() ignores it.
  keys.register({
    key: "e",
    passThrough: () => flushing,
    when: listActive,
    run: () => {
      if (flushing) return;
      resync();
      const targets = rows().filter(wanted);
      hideArchived(targets);
      addToBatch(targets);
    },
  });
})();
