// typing-guard.js
// When you press r / a / f / c (or click Reply, Forward, Compose), Gmail takes
// a moment to open the text box and put the cursor in it. On a slow day that
// moment is seconds. Letters typed in that gap used to land on the page as
// shortcuts ("l" opened labels, "e" archived, and so on).
//
// While a text box is opening, natemail holds every key you type and types
// it into the box the moment it's ready. Nothing reaches Gmail's or
// natemail's shortcuts in between. It waits as long as Gmail takes (up to
// WAIT_MS), finds the new box itself if Gmail opens it without putting the
// cursor in, and keeps catching stray keys for a moment after, in case Gmail
// moves the cursor out and back.
//
// Loaded before keys.js, so this listener runs first.

(function () {
  const natemail = (window.natemail = window.natemail || {});
  const dom = natemail.dom;

  const WAIT_MS = 8000; // give up if no text box appears by then
  const GRACE_MS = 1500; // after the box is ready: keep sending stray keys to it
  let armedUntil = 0;
  let held = "";
  let poll = null;
  let before = new Set(); // text boxes that already existed when the guard armed
  let box = null; // the box the guard last typed into
  let graceUntil = 0;

  function armed() {
    return Date.now() < armedUntil;
  }

  const TEXT_BOXES = '[contenteditable="true"], [contenteditable=""], textarea';
  function textBoxes() {
    return [...document.querySelectorAll(TEXT_BOXES)].filter((el) => el.getClientRects().length > 0 && !el.closest(".natemail-modal"));
  }

  // The box to type into: wherever the cursor is, or a text box that has
  // appeared since the guard armed (Gmail opened it but hasn't focused it).
  function readyBox() {
    const el = document.activeElement;
    if (el && el !== document.body && dom.isEditable(el)) return el;
    return textBoxes().find((b) => !before.has(b)) || null;
  }

  function arm() {
    const already = armed();
    armedUntil = Date.now() + WAIT_MS;
    if (already) return; // keep what's held and the snapshot
    held = "";
    before = new Set(textBoxes());
    graceUntil = 0;
    clearInterval(poll);
    poll = setInterval(() => {
      const el = readyBox();
      if (el) release(el);
      else if (!armed()) stop();
    }, 30);
  }

  function stop() {
    clearInterval(poll);
    poll = null;
    armedUntil = 0;
    if (held) {
      natemail.toast("No text box opened, so natemail dropped what you typed: " + held.slice(0, 40), { ms: 4000 });
    }
    held = "";
  }

  function typeInto(el, text) {
    if (document.activeElement !== el) el.focus();
    if (el.isContentEditable) {
      const sel = window.getSelection();
      if (!sel.rangeCount || !el.contains(sel.getRangeAt(0).startContainer)) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    // insertText works in plain inputs and in Gmail's rich editor, and keeps
    // Gmail's own undo history intact.
    if (document.execCommand("insertText", false, text)) return;
    if ("value" in el) el.value += text;
    else el.append(document.createTextNode(text));
  }

  // The box is ready: type what we held into it.
  function release(el) {
    clearInterval(poll);
    poll = null;
    armedUntil = 0;
    box = el;
    graceUntil = Date.now() + GRACE_MS;
    const text = held;
    held = "";
    if (!text) {
      if (document.activeElement !== el) el.focus();
      return;
    }
    // Right as the box gets focus, the cursor may not be inside it yet.
    // Wait a moment, put the cursor at the end, then type.
    setTimeout(() => typeInto(el, text), 0);
  }

  // What a key press would type, or null for keys that type nothing.
  function typedText(e) {
    if (e.key.length === 1) return e.key;
    if (e.key === "Enter") return "\n";
    return null;
  }

  function swallow(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onKeyDown(e) {
    // Only your own key presses.
    if (!e.isTrusted) return;
    if (!armed()) {
      // Just after the box opened: Gmail sometimes moves the cursor out of
      // it for an instant. A key typed then belongs in the box, not to a
      // shortcut.
      if (Date.now() < graceUntil && box && box.isConnected && !dom.isEditable(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const text = typedText(e);
        if (text !== null) {
          swallow(e);
          typeInto(box, text);
          graceUntil = Date.now() + GRACE_MS;
          return;
        }
      }
      maybeArm(e);
      return;
    }
    const el = readyBox();
    if (el) {
      release(el);
      if (dom.isEditable(e.target)) return; // the key goes into the box by itself
      // The cursor isn't in the box yet: type this key there ourselves.
      const text = typedText(e);
      if (text !== null && !e.metaKey && !e.ctrlKey && !e.altKey) {
        swallow(e);
        setTimeout(() => typeInto(el, text), 0);
      }
      return;
    }
    if (e.key === "Escape") {
      stop();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (["Shift", "CapsLock", "Control", "Alt", "Meta"].includes(e.key)) return;
    const text = typedText(e);
    if (text !== null) held += text;
    else if (e.key === "Backspace") held = held.slice(0, -1);
    // Everything else (arrows, Tab, Delete, ...) is dropped too: while a box
    // is opening, no key may act as a shortcut or move the cursor away.
    swallow(e);
  }

  // Gmail keys that open a text box. r / a / f only do that with a thread
  // open; elsewhere they're left alone so j/k right after aren't held.
  function maybeArm(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || dom.isTyping(e.target)) return;
    if (natemail.keys && natemail.keys.modalOpen) return;
    if (e.key === "c" || (["r", "a", "f"].includes(e.key) && dom.openThread())) {
      // Arm now, not a moment later: the next letter can arrive before a
      // timer would fire. This key itself still goes on to Gmail.
      arm();
    }
  }

  // Mouse: Reply / Reply all / Forward / Compose, as buttons, links or menu
  // items. Armed on mouse-down, so it's in place before Gmail reacts.
  const OPENERS = /^(reply|reply all|reply to all|forward|compose|new message)\b/i;
  function opensBox(target) {
    if (!target || !target.closest) return false;
    const b = target.closest('[role="button"], [role="link"], [role="menuitem"], button');
    if (!b || b.closest(".natemail-modal")) return false;
    const label = (b.getAttribute("aria-label") || b.getAttribute("data-tooltip") || b.textContent || "").trim();
    return OPENERS.test(label);
  }
  function onMouseDown(e) {
    if (!e.isTrusted) return;
    if (opensBox(e.target)) arm();
    else if (armed() && !held) stop(); // you clicked somewhere else: stop waiting
  }
  function onClick(e) {
    if (e.isTrusted && opensBox(e.target)) arm();
  }

  window.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener(
    "focusin",
    (e) => {
      if (armed() && dom.isEditable(e.target)) release(e.target);
    },
    true
  );

  natemail.typingGuard = { arm, armed };
})();
