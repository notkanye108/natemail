// gmail-dom.js
// Every piece of code that depends on how Gmail's page is built lives in this
// file. When Gmail changes its layout and something breaks, fix it here.

(function () {
  const natemail = (window.natemail = window.natemail || {});

  natemail.dom = {
    // Gmail's main content area. Present once Gmail has finished loading.
    mainArea() {
      return document.querySelector('div[role="main"]');
    },

    // Gmail keeps several main areas in the page and hides the inactive ones.
    // This returns the one you can see.
    visibleMainArea() {
      const all = document.querySelectorAll('div[role="main"]');
      for (const el of all) {
        if (el.offsetParent !== null || el.getClientRects().length > 0) return el;
      }
      return null;
    },

    // True when a key press should be left alone because you're typing:
    // compose window, reply box, search bar, or any other text field.
    isTyping(target) {
      if (natemail.dom.isEditable(target)) return true;
      // Focus on a button inside a compose window or other Gmail dialog
      // (Send, formatting, attach): still "typing" as far as shortcuts go.
      return Boolean(target && target.closest && target.closest('[role="dialog"]:not(.natemail-modal)'));
    },

    // A place text actually goes: a text box, Gmail's rich editor, search.
    isEditable(target) {
      if (!target || !target.closest) return false;
      if (target.isContentEditable) return true;
      return Boolean(target.closest('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, [contenteditable="true"], [role="textbox"], [role="combobox"]'));
    },

    // ---- Left sidebar ------------------------------------------------------
    // Gmail's left column: Compose button, Inbox, labels. (Gmail's own class
    // name; the part most likely to change.)
    SIDEBAR_SELECTOR: ".aeN",

    // The same column found by what's in it, for Gmail versions where that
    // class name doesn't match: the Compose button and the Sent link (the app
    // icon strip has neither). Takes the widest box around both that's still
    // a narrow column, not the whole page.
    leftNav() {
      const visible = natemail.dom.visible;
      const sent = [...document.querySelectorAll('a[href$="#sent"]')].find(visible);
      if (!sent) return null;
      const partner =
        [natemail.dom.composeButton()].find((b) => b && visible(b)) ||
        [...document.querySelectorAll('a[href$="#drafts"], a[href$="#starred"]')].find(visible);
      if (!partner) return null;
      let nav = sent;
      while (nav && !nav.contains(partner)) nav = nav.parentElement;
      if (!nav || nav === document.body || nav.querySelector('[role="main"]')) return null;
      const narrow = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.width < 420 && r.left < 200;
      };
      if (!narrow(nav)) return null;
      const hasApps = (el) => Boolean(el.querySelector('[aria-label^="Chat"], [aria-label^="Meet"], [data-tooltip^="Chat"]'));
      while (
        nav.parentElement &&
        nav.parentElement !== document.body &&
        !nav.parentElement.querySelector('[role="main"]') &&
        !(hasApps(nav.parentElement) && !hasApps(nav)) && // leave the app strip to appRail()
        narrow(nav.parentElement)
      ) {
        nav = nav.parentElement;
      }
      return nav;
    },

    // The narrow strip of app icons on the far left (Mail, Chat, Meet).
    // Gmail gives it no stable name, so find it by what's in it: two or more
    // of those icons near the left edge. Then take the tallest narrow box
    // that holds them. Returns null if there's no such strip.
    appRail() {
      const icons = [...document.querySelectorAll("[aria-label], [data-tooltip]")].filter((el) => {
        const label = el.getAttribute("aria-label") || el.getAttribute("data-tooltip") || "";
        if (!/^(mail|chat|meet|spaces)\b/i.test(label.trim())) return false;
        if (el.closest(natemail.dom.SIDEBAR_SELECTOR) || el.closest("[data-natemail-sidebar]") || el.closest('[role="main"]')) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left < 120;
      });
      if (icons.length < 2) return null;
      let rail = icons[0];
      while (rail && !rail.contains(icons[1])) rail = rail.parentElement;
      if (!rail || rail === document.body) return null;
      const holdsNav = (el) => Boolean(el.querySelector(`${natemail.dom.SIDEBAR_SELECTOR}, [data-natemail-sidebar]`));
      while (
        rail.parentElement &&
        rail.parentElement !== document.body &&
        !holdsNav(rail.parentElement) && // a hidden labels column has no width, so check by contents
        rail.parentElement.getBoundingClientRect().width < 120
      ) {
        rail = rail.parentElement;
      }
      return rail.getBoundingClientRect().width < 120 ? rail : null;
    },

    // The strip of add-on icons down the right edge (Calendar, Keep, Tasks,
    // Contacts), found the same way as the app strip on the left.
    sidePanel() {
      const icons = [...document.querySelectorAll("[aria-label], [data-tooltip]")].filter((el) => {
        const label = el.getAttribute("aria-label") || el.getAttribute("data-tooltip") || "";
        if (!/^(calendar|keep|tasks|contacts)\b/i.test(label.trim())) return false;
        if (el.closest('[role="main"]') || el.closest("[data-natemail-sidebar]")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left > window.innerWidth - 120;
      });
      if (icons.length < 2) return null;
      let strip = icons[0];
      while (strip && !strip.contains(icons[1])) strip = strip.parentElement;
      if (!strip || strip === document.body || strip.querySelector('[role="main"]')) return null;
      const thin = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.width < 120 && r.left > window.innerWidth - 130;
      };
      while (strip.parentElement && strip.parentElement !== document.body && thin(strip.parentElement)) strip = strip.parentElement;
      return thin(strip) ? strip : null;
    },

    // The Forward control of the open thread: the "Forward" link under the
    // last message, or any button labelled Forward.
    forwardButton(thread) {
      const all = [...thread.querySelectorAll('[role="link"], [role="button"], button')].filter(natemail.dom.visible);
      const named = (b) =>
        /^forward$/i.test((b.textContent || "").trim()) ||
        /^forward\b/i.test(b.getAttribute("aria-label") || b.getAttribute("data-tooltip") || "");
      return all.reverse().find(named) || null;
    },

    // Gmail's own Compose button (still there while the sidebar is hidden).
    composeButton() {
      return (
        document.querySelector('[gh="cm"]') ||
        [...document.querySelectorAll('[role="button"]')].find((b) => /^\s*compose\s*$/i.test(b.textContent)) ||
        null
      );
    },

    // A list row's subject line.
    rowSubject(row) {
      const el = row.querySelector(".bog, .bqe, .xT .y6, .xT");
      return el ? el.textContent.trim() : "";
    },

    // A link that opens this row's thread.
    // Gmail's links use the hex "legacy" id; rows carry it directly, or as a
    // decimal "#thread-f:123..." id that converts to it.
    rowLink(row) {
      const base = location.href.split("#")[0];
      const legacy = row.querySelector("[data-legacy-thread-id]");
      if (legacy) return base + "#all/" + legacy.getAttribute("data-legacy-thread-id");
      const tid = row.querySelector("[data-thread-id]");
      const m = tid && /thread-f:(\d+)/.exec(tid.getAttribute("data-thread-id"));
      return m ? base + "#all/" + BigInt(m[1]).toString(16) : location.href;
    },

    // True on the main inbox list (also while a thread is open beside it in the
    // reading pane, which adds "/<thread id>" to the URL).
    isInboxHash(hash) {
      return /^#inbox(\/|$|\?)/.test(hash || "");
    },

    // ---- Message list -------------------------------------------------------
    // Gmail's list rows are <tr class="zA"> inside the visible main area.
    // (Class names like "zA" are Gmail's internal ones and are the most likely
    // thing to change.)

    listRows() {
      const main = natemail.dom.visibleMainArea();
      if (!main) return [];
      return [...main.querySelectorAll("tr.zA")].filter((r) => r.getClientRects().length > 0);
    },

    // A stable id for a row, so a selection survives Gmail redrawing the list.
    rowKey(row) {
      const el = row.querySelector("[data-thread-id], [data-legacy-thread-id]");
      return el ? el.getAttribute("data-thread-id") || el.getAttribute("data-legacy-thread-id") : row;
    },

    isRowChecked(row) {
      const box = row.querySelector('[role="checkbox"]');
      return Boolean(box && box.getAttribute("aria-checked") === "true");
    },

    setRowChecked(row, checked) {
      const box = row.querySelector('[role="checkbox"]');
      if (!box || natemail.dom.isRowChecked(row) === checked) return;
      natemail.dom.realClick(box);
    },

    // Opens the thread in a row (in the reading pane, if that's on).
    openRow(row) {
      const target = row.querySelector('[role="link"], .xT, .y6') || row;
      natemail.dom.realClick(target);
    },

    // Gmail listens for the whole mouse sequence, not just "click".
    realClick(el) {
      const opts = { bubbles: true, cancelable: true, view: window };
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new MouseEvent("mouseup", opts));
      el.dispatchEvent(new MouseEvent("click", opts));
    },

    // ---- People on a thread -------------------------------------------------
    // Gmail tags names with <span email="..." name="...">, both in list rows
    // and in an open thread.

    addressesIn(root) {
      const seen = new Map();
      for (const el of root.querySelectorAll("span[email]")) {
        const email = (el.getAttribute("email") || "").trim().toLowerCase();
        if (email && !seen.has(email)) seen.set(email, el.getAttribute("name") || el.textContent.trim() || email);
      }
      return [...seen].map(([email, name]) => ({ email, name }));
    },

    // The open thread (full screen or in the reading pane), or null.
    // Returns the thread's own box: the biggest container around its subject
    // that doesn't also hold the message list (with the reading pane on, the
    // list and the thread share one main area, and the list is full of other
    // people's addresses).
    openThread() {
      for (const subject of document.querySelectorAll("h2.hP")) {
        if (subject.getClientRects().length === 0) continue;
        let box = subject;
        while (
          box.parentElement &&
          box.parentElement !== document.body &&
          !box.parentElement.querySelector("tr.zA")
        ) {
          box = box.parentElement;
        }
        return box;
      }
      return null;
    },

    // ---- Snooze --------------------------------------------------------------
    // natemail drives Gmail's own Snooze menu, so reminders sync to your phone
    // and come back even when your laptop is closed. Steps:
    //   1. click Gmail's Snooze button (toolbar, acts on the selected threads)
    //   2. in the menu, click a preset ("Tomorrow") or "Pick date & time"
    //   3. for a custom time: fill in the date and time boxes, click Save
    // Each step throws an error naming itself, so a break is easy to locate.

    visible(el) {
      return Boolean(el && el.getClientRects().length > 0);
    },

    // Resolves with the first visible match of `find()`, or rejects.
    async waitFor(find, step, timeoutMs = 2500) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const found = find();
        if (found) return found;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Couldn't snooze (step: ${step}).`);
    },

    snoozeButton() {
      const candidates = document.querySelectorAll(
        '[role="button"][aria-label^="Snooze"], [role="button"][data-tooltip^="Snooze"]'
      );
      return [...candidates].find(natemail.dom.visible) || null;
    },

    // Visible menu items in Gmail's open Snooze menu.
    snoozeMenuItems() {
      const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menuitem"]')].filter(
        natemail.dom.visible
      );
      return items.some((i) => /pick date/i.test(i.textContent)) ? items : null;
    },

    // Gmail's "Pick date & time" dialog, once open: its date box, time box, Save.
    snoozeDialog() {
      for (const d of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
        if (!natemail.dom.visible(d)) continue;
        const inputs = [...d.querySelectorAll("input")].filter(natemail.dom.visible);
        const byLabel = (re) =>
          inputs.find((i) => re.test((i.getAttribute("aria-label") || "") + " " + (i.getAttribute("placeholder") || "")));
        const date = byLabel(/date/i) || inputs[0];
        const time = byLabel(/time/i) || inputs[1];
        const save = [...d.querySelectorAll('[role="button"], button')].find(
          (b) => natemail.dom.visible(b) && /^\s*save\s*$/i.test(b.textContent)
        );
        if (date && time && save) return { dialog: d, date, time, save };
      }
      return null;
    },

    // Types into one of Gmail's text boxes the way a person would.
    fillInput(input, value) {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      input.blur();
    },

    // Snoozes whatever Gmail has selected (or the open thread).
    // `when` is a Date, or a preset name Gmail shows ("Tomorrow").
    async snooze(when) {
      const dom = natemail.dom;
      const button = await dom.waitFor(dom.snoozeButton, "finding Gmail's Snooze button", 1500);
      dom.realClick(button);
      const items = await dom.waitFor(dom.snoozeMenuItems, "opening Gmail's Snooze menu");

      if (typeof when === "string") {
        const item = items.find((i) => i.textContent.trim().toLowerCase().startsWith(when.toLowerCase()));
        if (!item) throw new Error(`Couldn't snooze (step: finding "${when}" in Gmail's menu).`);
        dom.realClick(item);
        return;
      }

      dom.realClick(items.find((i) => /pick date/i.test(i.textContent)));
      const box = await dom.waitFor(dom.snoozeDialog, "opening Gmail's date & time box");
      // Gmail shows these as "Nov 20, 2026" and "9:00 AM".
      // Chrome puts an invisible special space before "AM"; Gmail wants a normal one.
      const plain = (t) => t.replace(/[\u202f\u00a0]/g, " ");
      dom.fillInput(box.date, plain(when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })));
      dom.fillInput(box.time, plain(when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })));
      dom.realClick(box.save);
      await dom.waitFor(() => !dom.visible(box.dialog), "saving the date & time (Gmail may not have accepted it)");
    },

    // ---- Reading pane --------------------------------------------------------
    // With Gmail's reading pane on, the list toolbar has a "Toggle split pane
    // mode" button. Clicking it either toggles directly or opens a small menu
    // (No split / Vertical split / Horizontal split).

    splitPaneButton() {
      const candidates = document.querySelectorAll(
        '[role="button"][aria-label*="split pane" i], [role="button"][data-tooltip*="split pane" i]'
      );
      return [...candidates].find(natemail.dom.visible) || null;
    },

    splitPaneMenuItems() {
      const items = [
        ...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'),
      ].filter((i) => natemail.dom.visible(i) && /split/i.test(i.textContent));
      return items.length >= 2 ? items : null;
    },

    // Switches between the list beside the thread and full-screen reading.
    // `remembered` is "split" or "none": what we think it is now, used only if
    // Gmail's menu doesn't say which option is current.
    async toggleReadingPane(remembered) {
      const dom = natemail.dom;
      const button = dom.splitPaneButton();
      if (!button) {
        throw new Error(
          "Couldn't find Gmail's split-pane button. Check Gmail settings → Inbox → Reading pane is on."
        );
      }
      const hadSplit = Boolean(dom.openThread()) && dom.listRows().length > 0;
      dom.realClick(button);

      // Some Gmail versions open a menu; others toggle right away.
      let items = null;
      try {
        items = await dom.waitFor(dom.splitPaneMenuItems, "", 400);
      } catch (e) {
        return; // toggled directly
      }
      const isOn = (i) => i.getAttribute("aria-checked") === "true" || i.getAttribute("aria-selected") === "true";
      const current = items.find(isOn);
      const nowSplit = current ? !/^\s*no split/i.test(current.textContent) : remembered === "split" || hadSplit;
      const want = nowSplit
        ? items.find((i) => /no split/i.test(i.textContent))
        : items.find((i) => /vertical/i.test(i.textContent));
      if (!want) throw new Error("Couldn't switch the reading pane (step: finding the menu option).");
      dom.realClick(want);
      return nowSplit ? "none" : "split";
    },

    // ---- Toolbar actions for the Cmd+K palette ------------------------------

    toolbarButton(label) {
      const re = new RegExp("^" + label, "i");
      return (
        [...document.querySelectorAll('[role="button"][aria-label], [role="button"][data-tooltip]')].find(
          (b) => natemail.dom.visible(b) && (re.test(b.getAttribute("aria-label") || "") || re.test(b.getAttribute("data-tooltip") || ""))
        ) || null
      );
    },

    // Your own address. Gmail puts it in the tab title: "Inbox (3) - you@x.com - Gmail".
    myEmail() {
      const m = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(document.title);
      return m ? m[0].toLowerCase() : "";
    },

    // Resolves once Gmail's main area exists, or rejects after `timeoutMs`.
    waitForGmail(timeoutMs = 30000) {
      return new Promise((resolve, reject) => {
        const found = natemail.dom.mainArea();
        if (found) return resolve(found);

        const observer = new MutationObserver(() => {
          const el = natemail.dom.mainArea();
          if (el) {
            observer.disconnect();
            clearTimeout(timer);
            resolve(el);
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error("Gmail's main area never appeared"));
        }, timeoutMs);
      });
    },
  };
})();
