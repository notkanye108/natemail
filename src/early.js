// early.js
// Runs before Gmail draws anything (document_start), so the page opens the
// way natemail wants it instead of loading plain Gmail first and changing it
// a few seconds later:
// - Opens straight on your first split. Gmail used to load the whole inbox,
//   then natemail switched to Important and Gmail loaded a second time.
// - Hides the side columns from the first frame, so they don't flash in and
//   then disappear, shifting the page.
// Both use what natemail remembered from last time, kept in this browser
// (localStorage): the first split's address, and which boxes the side
// columns were.

(function () {
  try {
    const start = localStorage.getItem("natemail:startHash");
    if (start && /^#?(inbox)?$/.test(location.hash)) {
      location.replace(location.href.split("#")[0] + start);
    }
    if (localStorage.getItem("natemail:hideSidebar") !== "0") {
      const selectors = JSON.parse(localStorage.getItem("natemail:sideSelectors") || "[]").filter((s) => typeof s === "string" && s);
      if (selectors.length) {
        const style = document.createElement("style");
        style.id = "natemail-sidebar";
        style.textContent = selectors.join(", ") + " { display: none !important; }";
        document.documentElement.append(style);
      }
    }
  } catch (err) {
    // No storage: natemail still works, just with the slower start.
  }
})();
