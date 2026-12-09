// layout-report.js
// Cmd+K → "Copy layout report". Copies a description of how Gmail's page is
// built in YOUR browser, so natemail's layout changes can be written against
// the real thing instead of guesses.
//
// What it contains: the page's boxes (tag, role, class names, size and
// position), and the labels of Gmail's own buttons ("Archive", "Snooze").
// What it never contains: any text of your mail. No senders, subjects,
// message bodies, addresses or search terms. Inside the message list and an
// open message it records structure only, and one sample row.

(function () {
  const natemail = window.natemail;
  const dom = natemail.dom;

  const MAX_LINES = 500;
  const MAX_DEPTH = 14;

  function describe(el, privateZone) {
    const r = el.getBoundingClientRect();
    const parts = [el.tagName.toLowerCase()];
    const role = el.getAttribute("role");
    if (role) parts.push(`role=${role}`);
    const cls = [...el.classList].filter((c) => !c.startsWith("natemail")).slice(0, 4);
    if (cls.length) parts.push("." + cls.join("."));
    for (const a of ["gh", "act", "data-natemail-sidebar", "data-natemail-rail", "data-natemail-panel"]) {
      if (el.hasAttribute(a)) parts.push(`${a}=${el.getAttribute(a)}`);
    }
    if ([...el.classList].some((c) => c.startsWith("natemail"))) parts.push("(natemail)");
    // Labels only on Gmail's own controls, never in the list or a message.
    if (!privateZone && /^(button|tab|navigation|complementary|banner|search|toolbar|main|tablist|menu)$/.test(role || "")) {
      const label = (el.getAttribute("aria-label") || el.getAttribute("data-tooltip") || "").replace(/[\w.+-]+@[\w.-]+/g, "(address)").slice(0, 24);
      if (label) parts.push(`"${label}"`);
    }
    const cs = getComputedStyle(el);
    if (cs.position === "fixed" || cs.position === "absolute") parts.push(cs.position);
    if (/(auto|scroll)/.test(cs.overflowY)) parts.push("scrolls");
    parts.push(`${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    return parts.join(" ");
  }

  function build() {
    const lines = [];
    const thread = dom.openThread();
    let sampleRowDone = false;
    lines.push(`natemail layout report v${chrome.runtime.getManifest().version}`);
    lines.push(`window ${window.innerWidth}x${window.innerHeight}, page ${location.hash.split(/[/?]/)[0] || "(none)"}`);
    lines.push(`rows listed: ${document.querySelectorAll("tr.zA").length}, visible: ${dom.listRows().length}, thread open: ${Boolean(thread)}`);
    lines.push("");

    function walk(el, depth, privateZone) {
      if (lines.length >= MAX_LINES || depth > MAX_DEPTH) return;
      const r = el.getBoundingClientRect();
      const marked = el.hasAttribute("data-natemail-sidebar") || el.hasAttribute("data-natemail-rail") || el.hasAttribute("data-natemail-panel");
      if (r.width === 0 || r.height === 0) return;
      // Small things only matter as controls.
      if (!privateZone && (r.width < 24 || r.height < 12) && !el.getAttribute("role")) return;
      const isRow = el.matches("tr.zA");
      if (isRow && sampleRowDone) return;
      const inPrivate = privateZone || isRow || el === thread;
      lines.push("  ".repeat(depth) + describe(el, inPrivate) + (marked ? " (natemail hides this)" : ""));
      if (isRow) sampleRowDone = true;
      // An open message: its frame, not its contents.
      if (el.matches(".a3s, [contenteditable='true'], iframe")) return;
      const kids = [...el.children].filter((c) => !/^(script|style|link|svg|path|img)$/i.test(c.tagName));
      let shown = 0;
      for (const kid of kids) {
        if (inPrivate && !isRow && !el.closest("tr.zA") && shown >= 6) {
          lines.push("  ".repeat(depth + 1) + `… ${kids.length - shown} more`);
          break;
        }
        const before = lines.length;
        walk(kid, depth + 1, inPrivate);
        if (lines.length > before) shown++;
      }
    }
    // Measure with natemail's hiding switched off for a moment (too short to
    // see), so the hidden columns report their real size and place.
    const hiding = document.getElementById("natemail-sidebar");
    if (hiding) hiding.disabled = true;
    try {
      walk(document.body, 0, false);
    } finally {
      if (hiding) hiding.disabled = false;
    }
    if (lines.length >= MAX_LINES) lines.push("… (cut off)");
    return lines.join("\n");
  }

  async function copy() {
    const text = build();
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      const box = document.createElement("textarea");
      box.value = text;
      box.style.cssText = "position:fixed;left:-9999px";
      document.body.append(box);
      box.select();
      document.execCommand("copy");
      box.remove();
    }
    natemail.toast(`Layout report copied (${text.split("\n").length} lines, no mail content). Paste it to Claude.`, { ms: 6000 });
  }

  natemail.layoutReport = { build, copy };
})();
