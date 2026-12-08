import { esc, ordinal } from "./util.js";
import { ceremonyTime, pointsFor, scheduleFor } from "./ballot.js";

// ---------- Printable ballot ----------
//
// One page (US Letter or A4): every category in three columns, shrunk to fit. Printed with the
// browser's print dialog, where "Save as PDF" gives a single-page PDF.

// The printable area of the smaller of Letter and A4 with 0.35in margins, in CSS pixels.
const PAGE_W = 7.55 * 96;
const PAGE_H = 10.25 * 96;

export function buildSheet({ pool, ballot, picks, name }) {
  const ed = scheduleFor(pool.edition);
  const when = ed ? ceremonyTime(ed).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const sheet = document.createElement("div");
  sheet.id = "print-sheet";
  sheet.className = "print-sheet";
  sheet.innerHTML = `
    <header class="ps-head">
      <div>
        <div class="ps-title">${esc(pool.name)}</div>
        <div class="ps-sub">${ordinal(pool.edition)} Academy Awards${when ? ` · ${esc(when)}` : ""} · Mark one nominee per category</div>
      </div>
      <div class="ps-name">Name: <span>${esc(name || "")}</span></div>
    </header>
    <div class="ps-cats">
      ${ballot.map((cat) => `
        <section class="ps-cat">
          <h3><span>${esc(cat.label)}</span><span class="ps-pts">${pointsFor(pool, cat.name)} pts</span></h3>
          <ul>${cat.nominees.map((n) => `
            <li class="${picks?.[cat.name] === n.key ? "picked" : ""}"><span class="ps-box" aria-hidden="true">${picks?.[cat.name] === n.key ? "✕" : ""}</span>
              <span>${esc(n.main)}${n.sub ? ` <em>${esc(n.sub)}</em>` : ""}</span></li>`).join("")}
          </ul>
        </section>`).join("")}
    </div>
    <footer class="ps-foot">
      <span>Total points: ${ballot.reduce((sum, c) => sum + pointsFor(pool, c.name), 0)}</span>
      <span>Score: ______</span>
      <span>Nominated · patmendus.com/Nominated</span>
    </footer>`;
  return sheet;
}

// Shrinks the text until the sheet fits one page.
export function fitSheet(sheet) {
  sheet.classList.add("measuring");
  sheet.style.width = `${PAGE_W}px`;
  let size = 11;
  sheet.style.fontSize = `${size}px`;
  while (sheet.scrollHeight > PAGE_H && size > 5) {
    size -= 0.25;
    sheet.style.fontSize = `${size}px`;
  }
  sheet.classList.remove("measuring");
  return size;
}

export function printBallot(opts) {
  document.getElementById("print-sheet")?.remove();
  const sheet = buildSheet(opts);
  document.body.append(sheet);
  fitSheet(sheet);
  const done = () => {
    sheet.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}
