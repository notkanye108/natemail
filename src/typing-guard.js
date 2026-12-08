// typing-guard.js
// When you press r / a / f / c (or click Reply, Forward, Compose), Gmail takes
// a moment to open the text box and put the cursor in it. Letters typed in
// that gap used to land on the page as shortcuts ("l" opened labels, and so
// on). While a text box is opening, natemail holds every key you type and
// types it into the box the moment it's ready. Nothing reaches Gmail's
// shortcuts in between.
//
// Loaded before keys.js, so this listener runs first.

(function () {
  const natemail = (window.natemail = window.natemail || {});
  const dom = natemail.dom;

  const WAIT_MS = 1500; // give up if no text box appears by then
  let armedUntil = 0;
  let held = "";
  let poll = null;

  function armed() {
    return Date.now() < armedUntil;
  }

  function editableFocused() {
    const el = document.activeElement;
    return el && el !== document.body && dom.isEditable(el) ? el : null;
  }

  function arm() {
    armedUntil = Date.now() + WAIT_MS;
    held = "";
    clearInterval(poll);
    // Gmail sometimes focuses the box without a focus event we can see.
    poll = setInterval(() => {
      const el = editableFocused();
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

  // The box is ready: type what we held into it.
  function release(el) {
    clearInterval(poll);
    poll = null;
    armedUntil = 0;
    const text = held;
    held = "";
    if (!text) return;
    // Right as the box gets focus, the cursor may not be inside it yet.
    // Wait a moment, put the cursor at the end, then type.
    setTimeout(() => {
      el.focus();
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
      // insertText works in plain inputs and in Gmail's rich editor, and
      // keeps Gmail's own undo history intact.
      if (document.execCommand("insertText", false, text)) return;
      if ("value" in el) el.value += text;
      else el.append(document.createTextNode(text));
    }, 0);
  }

  function onKeyDown(e) {
    // Only your own key presses. natemail hands Gmail a synthetic `e` to
    // archive; held here, it was lost (and typed into your draft).
    if (!e.isTrusted) return;
    if (!armed()) {
      maybeArm(e);
      return;
    }
    const el = editableFocused();
    if (el || dom.isEditable(e.target)) {
      release(el || e.target); // typed text goes in first, then this key
      return;
    }
    if (e.key === "Escape") {
      stop();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.length === 1) held += e.key;
    else if (e.key === "Enter") held += "\n";
    else if (e.key === "Backspace") held = held.slice(0, -1);
    else return; // arrows, Shift, Tab, ... pass as normal
    e.preventDefault();
    e.stopImmediatePropagation();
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

  // Mouse: Reply / Reply all / Forward / Compose buttons.
  function onClick(e) {
    if (!e.isTrusted || !e.target.closest) return;
    const b = e.target.closest('[role="button"], [role="link"], button');
    if (!b) return;
    const label = (b.getAttribute("aria-label") || b.getAttribute("data-tooltip") || b.textContent || "").trim();
    if (/^(reply|reply all|forward|compose)\b/i.test(label)) arm();
  }

  window.addEventListener("keydown", onKeyDown, true);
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
