// LiwaGo admin on a phone. Kept apart from app.js (the panel's logic): only layout helpers.
//  - the side menu becomes a drawer behind the ☰ button;
//  - table cells get their column name, so on a narrow screen a row reads as a card ("Status: published").
"use strict";

(() => {
  const side = document.getElementById("side");
  const menu = document.getElementById("menu");
  const scrim = document.getElementById("scrim");
  if (!side || !menu || !scrim) return;

  const setOpen = (open) => {
    document.body.classList.toggle("nav-open", open);
    menu.setAttribute("aria-expanded", String(open));
    scrim.hidden = !open;
  };
  menu.addEventListener("click", () => setOpen(!document.body.classList.contains("nav-open")));
  scrim.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (e) => e.key === "Escape" && setOpen(false));
  // Picking a section (or logging out) closes the drawer.
  side.addEventListener("click", (e) => { if (e.target.closest("button")) setOpen(false); });

  // Label every cell with its column header (the header row is hidden on a phone).
  const label = (root) => {
    for (const table of root.querySelectorAll("table")) {
      const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim());
      for (const row of table.querySelectorAll("tbody tr")) {
        [...row.children].forEach((cell, i) => {
          if (heads[i] && !cell.hasAttribute("data-label")) cell.setAttribute("data-label", heads[i]);
        });
      }
    }
  };
  const view = document.getElementById("view");
  const modal = document.getElementById("modal-body");
  for (const root of [view, modal]) {
    if (!root) continue;
    new MutationObserver(() => label(root)).observe(root, { childList: true, subtree: true });
  }
})();
