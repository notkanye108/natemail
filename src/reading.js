// reading.js
// The right-hand side: the message you're on.
//
// - Preview as you move: when you move the cursor (j/k, arrows) or an archive
//   or snooze moves you to the next thread, that thread opens in the reading
//   pane, like Outlook: at once for a single step, after you land for a
//   burst. Opening a list doesn't open
//   anything by itself. Needs Gmail's reading pane (Shift+P). Opening a thread
//   marks it read, the same as pressing Enter on it. Cmd+K has the on/off
//   switch; the choice is saved.
// - `f`: forward the thread you're on. Opens it first if it isn't open, then
//   clicks Gmail's own Forward.

(function () {
  const natemail = window.natemail;
  const dom = natemail.dom;

  const KEY = "previewOnMove";
  const PAUSE_MS = 120; // in a burst of moves: how long the cursor must rest
  const BURST_MS = 350; // moves closer together than this are a burst
  let lastMove = 0;
  let preview = true;
  let paneMissing = false; // found out this session that the reading pane is off
  let timer = null;
  let openedKey = null; // the thread natemail last opened

  function typing() {
    const el = document.activeElement;
    return Boolean(el && el !== document.body && dom.isTyping(el));
  }

  function showCursorThread() {
    timer = null;
    if (!preview || paneMissing || natemail.keys.modalOpen || typing()) return;
    const row = natemail.selection.cursorRow();
    if (!row) return;
    const key = dom.rowKey(row);
    if (key === openedKey && dom.openThread()) return; // already showing
    openedKey = key;
    dom.openRow(row);
    // No reading pane: the thread took over the whole page. Go back to the
    // list and stop previewing, instead of pulling you out on every move.
    setTimeout(() => {
      if (dom.openThread() && dom.listRows().length === 0) {
        paneMissing = true;
        history.back();
        natemail.toast("Preview needs Gmail's reading pane. Press Shift+P to turn it on, then reload.", { ms: 6000 });
      }
    }, 700);
  }

  function onMove() {
    if (!preview || paneMissing) return;
    clearTimeout(timer);
    // One step: open right away (after the cursor has been drawn). Holding
    // j or tapping fast: wait for you to land, so threads you pass aren't
    // opened.
    const now = Date.now();
    const single = now - lastMove > BURST_MS;
    lastMove = now;
    timer = setTimeout(showCursorThread, single ? 16 : PAUSE_MS);
  }

  async function togglePreview() {
    preview = !preview;
    paneMissing = false;
    await chrome.storage.sync.set({ [KEY]: preview });
    natemail.toast(preview ? "Preview on: threads open as you move." : "Preview off: Enter opens a thread.");
  }

  // ---- f: forward ------------------------------------------------------------

  async function forward() {
    const row = natemail.selection.cursorRow();
    let thread = dom.openThread();
    if (!thread && !row) {
      natemail.toast("Point the cursor at a thread (or open one) first.");
      return;
    }
    // Hold what you type from now until the forward box is ready.
    natemail.typingGuard.arm();
    try {
      if (!thread) {
        openedKey = dom.rowKey(row);
        dom.openRow(row);
        thread = await dom.waitFor(() => dom.openThread(), "opening the thread", 4000);
      }
      const button = await dom.waitFor(() => dom.forwardButton(dom.openThread() || thread), "finding Gmail's Forward button", 3000);
      natemail.typingGuard.arm();
      dom.realClick(button);
    } catch (err) {
      console.error("[natemail]", err);
      natemail.toast("Couldn't forward: Gmail's Forward button wasn't found. Its layout may have changed.", { error: true, ms: 6000 });
    }
  }

  natemail.reading = {
    previewOn: () => preview,
    togglePreview,
    start() {
      natemail.selection.onMove(onMove);
    },
  };

  chrome.storage.sync.get(KEY).then((data) => {
    if (typeof data[KEY] === "boolean") preview = data[KEY];
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes[KEY]) preview = changes[KEY].newValue !== false;
  });

  natemail.keys.register({
    key: "f",
    help: "Forward",
    when: () => Boolean(natemail.selection.cursorRow() || dom.openThread()),
    run: forward,
  });
})();
