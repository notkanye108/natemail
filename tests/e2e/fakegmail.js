// A stand-in for Gmail's page: just the parts natemail touches.
// opts.archiveDelay: ms Gmail takes to remove archived rows (0 = instantly).
// opts.archiveFails: Gmail never removes them and says nothing.
// opts.archiveError: Gmail tries, fails, and shows an error notice; the rows
//   stay. (A confirmed failure — different from archiveFails' silence.)
// opts.redraw: like real Gmail, 300ms after archiving it rebuilds every row
//   as a brand-new <tr> (natemail's marks on the old rows are gone).
// opts.keepsRow: Gmail says "Conversation archived" but leaves the row.
// opts.unread: row numbers shown as unread (Gmail's "zE" class).
// opts.noPane: Gmail's reading pane is off (opening a thread hides the list).
// opts.buttonWorks: with archiveFails, the toolbar Archive button still works.
// window.archiveCalls records every archive Gmail is asked to do, as one
// entry (an array of subjects) per call, whichever way it was triggered.
module.exports = function fakeGmail(n = 6, opts = {}) {
  const archiveDelay = opts.archiveDelay || 0;
  const archiveFails = Boolean(opts.archiveFails || opts.keepsRow);
  const archiveError = Boolean(opts.archiveError);
  const redraw = Boolean(opts.redraw);
  const keepsRow = Boolean(opts.keepsRow);
  const people = [
    ['alerts@datadoghq.com', 'Datadog'], ['noreply@news.bloomberg.com', 'Matt Levine'],
    ['help@pylon.example', 'Support'], ['ceo@customer.com', 'Customer CEO'],
    ['team@quo.com', 'Quo'], ['friend@gmail.com', 'Friend'],
  ];
  const rows = Array.from({ length: n }, (_, i) => people[i % people.length]).map(([email, name], i) => `
    <tr class="zA${(opts.unread || []).includes(i) ? ' zE' : ''}" style="height:32px"><td><div role="checkbox" aria-checked="false" class="cb">☐</div></td>
    <td><span email="${email}" name="${name}">${name}</span>${i === 2 ? '<span email="ceo@customer.com" name="CEO">, CEO</span>' : ''}</td>
    <td class="xT"><span data-thread-id="#thread-f:${1000 + i}">Subject ${i}</span></td></tr>`).join('');
  return `<html><head><title>Inbox (3) - nate.c.chandler@gmail.com - Gmail</title></head>
  <body style="margin:0;font-family:sans-serif">
  <div style="display:flex"><div id="leftcol" style="display:flex"><div id="rail" class="railcol" style="width:68px"><div><a aria-label="Mail, 3 unread messages" href="#inbox">✉</a></div><div><a aria-label="Chat" href="#chat">💬</a></div><div><a aria-label="Meet" href="#meet">📹</a></div></div><div role="navigation" id="sidebar" class="navcol xY" style="width:200px"><div><div role="button" gh="cm" id="gmail-compose">Compose</div></div><div><a href="#inbox">Inbox</a><a href="#starred">Starred</a><a href="#sent">Sent</a><a href="#drafts">Drafts</a>[labels]</div></div></div><div style="flex:1">
  <div role="main"><div>[toolbar] <span role="button" aria-label="Snooze" id="snooze">⏰</span> <span role="button" aria-label="Archive" id="archive">🗄</span> <span role="button" aria-label="Toggle split pane mode" id="splitbtn">◫</span></div><table id="list" style="width:100%">${rows}</table><div id="pane"></div></div>
  </div><div id="addons" class="addcol" style="width:56px"><div aria-label="Calendar">📅</div><div aria-label="Keep">💡</div><div aria-label="Tasks">✔</div></div></div>
  <script>
    // What the page looked like the moment Gmail's own script first ran.
    window.hashAtBoot = location.hash;
    window.sidesShownAtBoot = ['rail', 'sidebar', 'addons'].filter((id) => getComputedStyle(document.getElementById(id)).display !== 'none');
    window.cbClicks = 0;
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.cb')) window.cbClicks++; }, true);
    window.gmailKeys = [];
    window.snoozed = [];
    window.archiveCalls = [];
    // Fake Snooze: menu, then an optional "Pick date & time" dialog.
    const snoozeChecked = (label) => {
      const done = [];
      document.querySelectorAll('tr.zA').forEach((r) => {
        if (r.querySelector('.cb').getAttribute('aria-checked') === 'true') { snoozed.push(r.querySelector('.xT').textContent + ' @ ' + label); if (label === 'archived') done.push(r.querySelector('.xT').textContent); r.remove(); }
      });
      if (label === 'archived') window.archiveCalls.push(done);
      document.querySelectorAll('.fake-pop').forEach((x) => x.remove());
    };
    // Fake reading-pane switch: a menu of No split / Vertical / Horizontal.
    window.pane = 'vertical';
    document.addEventListener('click', (e) => {
      if (e.target.id === 'archive') {
        if (${Boolean(opts.archiveFails) && !opts.buttonWorks}) window.archiveCalls.push(['(button, ignored)']);
        else snoozeChecked('archived');
      }
      // Reply link: the box opens after window.boxDelay, like the r key.
      // window.noFocus: Gmail opens the box but doesn't put the cursor in it.
      if (e.target.id === 'rep') setTimeout(() => {
        const box = document.createElement('div');
        box.id = 'reply'; box.contentEditable = 'true'; box.setAttribute('role', 'textbox');
        box.style.cssText = 'min-height:40px;border:1px solid #ccc';
        document.body.append(box); if (!window.noFocus) box.focus();
      }, window.boxDelay === undefined ? 400 : window.boxDelay);
      if (e.target.id === 'fwd') setTimeout(() => {
        const box = document.createElement('div');
        box.id = 'forward'; box.contentEditable = 'true'; box.setAttribute('role', 'textbox');
        box.style.cssText = 'min-height:40px;border:1px solid #ccc';
        document.body.append(box); box.focus();
      }, 300);
      if (e.target.id === 'splitbtn') {
        const m = document.createElement('div'); m.className = 'fake-pop'; m.setAttribute('role', 'menu');
        m.innerHTML = [['none', 'No split'], ['vertical', 'Vertical split'], ['horizontal', 'Horizontal split']]
          .map(([v, t]) => '<div role="menuitemradio" data-v="' + v + '" aria-checked="' + (pane === v) + '">' + t + '</div>').join('');
        document.body.append(m);
      }
      const radio = e.target.closest('[role="menuitemradio"]');
      if (radio) { pane = radio.dataset.v; document.querySelectorAll('.fake-pop').forEach((x) => x.remove()); }
      if (e.target.id === 'snooze') {
        const m = document.createElement('div'); m.className = 'fake-pop'; m.setAttribute('role', 'menu');
        m.innerHTML = ['Later today 6:00 PM', 'Tomorrow Tue, 8:00 AM', 'This weekend Sat, 8:00 AM', 'Next week Mon, 8:00 AM', 'Pick date & time']
          .map((t) => '<div role="menuitem">' + t + '</div>').join('');
        document.body.append(m);
      }
      const item = e.target.closest('[role="menuitem"]');
      if (item && /pick date/i.test(item.textContent)) {
        document.querySelectorAll('.fake-pop').forEach((x) => x.remove());
        const d = document.createElement('div'); d.className = 'fake-pop'; d.setAttribute('role', 'dialog');
        d.innerHTML = '<input aria-label="Date"><input aria-label="Time"><div role="button" id="save">Save</div>';
        document.body.append(d);
      } else if (item) {
        snoozeChecked(item.textContent);
      }
      if (e.target.id === 'save') {
        const [date, time] = [...document.querySelectorAll('[role="dialog"] input')].map((i) => i.value);
        // Like Gmail: only accept the formats it shows.
        if (/^[A-Z][a-z]{2} \\d{1,2}, \\d{4}$/.test(date) && /^\\d{1,2}:\\d{2} [AP]M$/.test(time)) snoozeChecked(date + ' ' + time);
      }
    }, true);
    document.addEventListener('click', (e) => {
      const cb = e.target.closest('.cb');
      if (cb) { const on = cb.getAttribute('aria-checked') !== 'true'; cb.setAttribute('aria-checked', String(on)); cb.textContent = on ? '☑' : '☐'; return; }
      const row = e.target.closest('tr.zA');
      if (row) {
        const id = row.querySelector('[data-thread-id]').getAttribute('data-thread-id').replace(/\\D/g, '');
        location.hash = location.hash.split('/FM')[0] + '/FMfcgzQ' + id + 'abcdefgh';
        document.getElementById('pane').innerHTML = '<h2 class="hP">' + row.querySelector('.xT').textContent + '</h2>' + row.children[1].innerHTML + '<span email="nate.c.chandler@gmail.com">me</span><div><span role="link" id="rep">Reply</span> <span role="link" id="fwd">Forward</span></div>';
        window.opened = (window.opened || []).concat(row.querySelector('.xT').textContent);
        // opts.noPane: no reading pane, the thread takes over the page.
        if (${Boolean(opts.noPane)}) document.getElementById('list').style.display = 'none';
      }
    });
    window.addEventListener('hashchange', () => {
      if (${Boolean(opts.noPane)} && !/FMfcgzQ/.test(location.hash)) { document.getElementById('list').style.display = ''; document.getElementById('pane').innerHTML = ''; }
    });
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, [contenteditable="true"]')) return;
      // Like real Gmail: key presses made by a script are ignored. Only a
      // person's own key press counts.
      if (!e.isTrusted) { window.fakeKeysIgnored = (window.fakeKeysIgnored || 0) + 1; return; }
      window.gmailKeys.push(e.key);
      // Like Gmail: "l" opens the label menu, "[" toggles the sidebar.
      if (e.key === 'l') window.labelMenuOpened = (window.labelMenuOpened || 0) + 1;
      // Like Gmail: c / r open a text box, but only after a short delay.
      const openBox = (id) => setTimeout(() => {
        const box = document.createElement('div');
        box.id = id; box.contentEditable = 'true'; box.setAttribute('role', 'textbox');
        box.style.cssText = 'min-height:40px;border:1px solid #ccc';
        document.body.append(box); box.focus();
      }, window.boxDelay === undefined ? 400 : window.boxDelay);
      if (e.key === 'c') openBox('compose');
      if (e.key === 'r' && document.querySelector('h2.hP')) openBox('reply');
      if (e.key === 'e' && ${archiveDelay > 0 || archiveFails || archiveError}) {
        // Slow Gmail: remember what was ticked, remove it later, offer Undo.
        const tid = (r) => r.querySelector('[data-thread-id]').getAttribute('data-thread-id');
        const checkedRows = [...document.querySelectorAll('tr.zA')].filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true');
        const goneIds = new Set(checkedRows.map(tid));
        const subjects = checkedRows.map((r) => r.querySelector('.xT').textContent);
        window.archiveCalls.push(subjects);
        if (!${archiveError}) window.archived = (window.archived || []).concat(subjects);
        if (${redraw}) setTimeout(() => {
          document.querySelectorAll('tr.zA').forEach((r) => { const c = r.cloneNode(true); c.className = 'zA'; c.removeAttribute('style'); c.style.height = '32px'; r.replaceWith(c); });
        }, 300);
        if (${keepsRow}) setTimeout(() => {
          const t = document.createElement('div'); t.className = 'fake-toast'; t.setAttribute('role', 'alert');
          t.textContent = 'Conversation archived.'; document.body.append(t);
        }, 500);
        if (${archiveError}) setTimeout(() => {
          const t = document.createElement('div'); t.className = 'fake-toast'; t.setAttribute('role', 'alert');
          t.textContent = 'Oops, something went wrong. This conversation was not archived.'; document.body.append(t);
        }, 600);
        if (!${archiveFails} && !${archiveError}) setTimeout(() => {
          const list = document.getElementById('list');
          const gone = [...document.querySelectorAll('tr.zA')].filter((r) => goneIds.has(tid(r)));
          const places = gone.map((r) => [r, r.nextSibling]);
          gone.forEach((r) => r.remove());
          const t = document.createElement('div'); t.className = 'fake-toast'; t.setAttribute('role', 'alert');
          t.innerHTML = 'Conversation archived. <span role="button" id="undo">Undo</span>';
          document.body.append(t);
          t.querySelector('#undo').addEventListener('click', () => {
            for (const [r, next] of places.reverse()) list.querySelector('tbody').insertBefore(r, next && next.isConnected ? next : null);
            t.remove();
          });
        }, ${archiveDelay});
        setTimeout(() => document.querySelectorAll('.cb').forEach((c) => { c.setAttribute('aria-checked', 'false'); c.textContent = '☐'; }), 150);
      } else if (e.key === 'e') {
        const done = [];
        document.querySelectorAll('tr.zA').forEach((r) => { if (r.querySelector('.cb').getAttribute('aria-checked') === 'true') { done.push(r.querySelector('.xT').textContent); r.remove(); } });
        window.archiveCalls.push(done);
        window.archived = (window.archived || []).concat(done);
        // Like real Gmail: a moment after an action, it clears every checkbox.
        setTimeout(() => document.querySelectorAll('.cb').forEach((c) => { c.setAttribute('aria-checked', 'false'); c.textContent = '☐'; }), 150);
      }
    });
  </script></body></html>`;
};
