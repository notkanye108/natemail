// calendar.js
// `b`: schedule a meeting with everyone on the thread. Opens Google Calendar's
// new-event page in a new tab, filled in: title = the subject, guests =
// everyone on the thread except you, description = a link back to the email,
// time = the next half hour for 30 minutes. Pick the real time, click Save,
// and Calendar offers to email the invites.
//
// The link format isn't officially documented by Google; it follows a
// community reference that tested each part against the live Calendar editor
// (github.com/InteractionDesignFoundation/add-event-to-calendar-docs).

(function (root) {
  // "Re: Fwd: Lunch" → "Lunch"
  function cleanSubject(subject) {
    return String(subject || "")
      .replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, "")
      .trim();
  }

  function stamp(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  }

  // The next :00 or :30 after `now`, as Calendar's local start/end pair.
  function nextHalfHour(now) {
    const start = new Date(now);
    start.setSeconds(0, 0);
    start.setMinutes(start.getMinutes() < 30 ? 30 : 60);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    return `${stamp(start)}/${stamp(end)}`;
  }

  function meetingUrl({ subject, emails, link, now = new Date() }) {
    const params = new URLSearchParams();
    params.set("action", "TEMPLATE");
    params.set("text", cleanSubject(subject) || "Meeting");
    params.set("dates", nextHalfHour(now));
    if (emails && emails.length) params.set("add", emails.join(","));
    if (link) params.set("details", "Email thread: " + link);
    return "https://calendar.google.com/calendar/render?" + params.toString();
  }

  const api = { cleanSubject, nextHalfHour, meetingUrl };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  // ---- In Gmail ----------------------------------------------------------------
  const natemail = (root.natemail = root.natemail || {});
  natemail.calendar = api;
  const dom = natemail.dom;

  function scheduleMeeting() {
    const me = dom.myEmail();
    const row = natemail.selection && natemail.selection.cursorRow();
    const thread = dom.openThread();
    const threadSubject = thread ? ((thread.querySelector("h2.hP") || {}).textContent || "").trim() : "";

    // Same thread open beside the list? Use it: it lists everyone, including
    // Cc, while a list row shows only a few names.
    const useThread = thread && (!row || (threadSubject && row.textContent.includes(threadSubject)));
    if (!row && !thread) {
      natemail.toast("Point the cursor at a thread (or open one) first.");
      return;
    }
    let people = [];
    if (row) people = dom.addressesIn(row);
    if (useThread) people = people.concat(dom.addressesIn(thread));
    const emails = [...new Set(people.map((p) => p.email))].filter((e) => e && e !== me);

    const url = meetingUrl({
      subject: useThread ? threadSubject : dom.rowSubject(row),
      emails,
      link: useThread ? location.href : dom.rowLink(row),
    });
    window.open(url, "_blank", "noopener");
    natemail.toast(
      emails.length
        ? `Opening Calendar with ${emails.length} guest${emails.length === 1 ? "" : "s"}.`
        : "Opening Calendar. Nobody else is on this thread."
    );
  }

  natemail.keys.register({ key: "b", help: "Schedule a meeting with everyone on the thread", run: scheduleMeeting });
})(typeof window !== "undefined" ? window : globalThis);
