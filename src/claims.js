// claims.js
// Keeps each thread in one split.
//
// Gmail's search matches single messages, then shows the whole thread. A
// split's search says "not from the people in the splits ahead of me", but a
// reply from anyone else on the thread still matches, so a thread you sorted
// into one split also stayed in the old one. This hides those rows: on a
// split's list, a thread whose listed people belong to a split that claims
// first is left out. (It can only judge by the names Gmail lists on the row.)

(function () {
  const natemail = window.natemail;
  const S = natemail.splits;
  const dom = natemail.dom;

  let splits = [];
  let timer = null;

  // Returns true if any row was hidden or shown. `quiet`: the caller (the
  // selection code, about to read the list) deals with that itself.
  function sweep(quiet) {
    clearTimeout(timer);
    timer = null;
    const main = dom.visibleMainArea();
    if (!main) return false;
    const tab = S.activeTabId(splits, location.hash);
    let changed = false;
    for (const row of main.querySelectorAll("tr.zA")) {
      const owner = tab ? S.claimant(splits, tab, dom.addressesIn(row).map((a) => a.email)) : null;
      const hide = Boolean(owner);
      if (row.classList.contains("natemail-claimed") !== hide) {
        row.classList.toggle("natemail-claimed", hide);
        // A hidden row is no longer the cursor or a pick.
        if (hide) row.classList.remove("natemail-cursor", "natemail-picked");
        changed = true;
      }
    }
    if (changed && quiet !== true) natemail.selection.rowsChanged();
    return changed;
  }

  function schedule() {
    if (!timer) timer = setTimeout(() => sweep(), 30);
  }

  natemail.claims = {
    sweep,
    async start() {
      splits = await natemail.store.loadSplits();
      natemail.store.onSplitsChanged((next) => {
        splits = next;
        schedule();
      });
      window.addEventListener("hashchange", schedule);
      new MutationObserver((records) => {
        for (const rec of records) {
          for (const n of rec.addedNodes) {
            if (n.nodeType === 1 && (n.matches("tr.zA") || (n.querySelector && n.querySelector("tr.zA")))) return schedule();
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
      sweep();
    },
  };
})();
