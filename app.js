(function () {
  "use strict";

  const form = document.getElementById("billForm");
  const rowsEl = document.getElementById("itemRows");
  const rowTpl = document.getElementById("itemRowTpl");
  const errorEl = document.getElementById("formError");
  const rememberBiz = document.getElementById("rememberBiz");

  const BIZ_FIELDS = ["bizName", "bizPhone", "bizAddress", "bizEmail", "currency"];
  const STORE_BIZ = "billj.business";
  const STORE_NEXT_NO = "billj.nextBillNo";

  // ---------- helpers ----------
  const field = (name) => form.elements[name];
  const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  const money = (n) =>
    n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const today = () => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  };

  function store(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* storage unavailable */ }
  }
  function load(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function nextBillNo() {
    const n = parseInt(load(STORE_NEXT_NO) || "1", 10);
    return "INV-" + String(n).padStart(4, "0");
  }
  function bumpBillNo() {
    const n = parseInt(load(STORE_NEXT_NO) || "1", 10);
    store(STORE_NEXT_NO, String(n + 1));
  }

  // ---------- items ----------
  function addRow(data) {
    const frag = rowTpl.content.cloneNode(true);
    const tr = frag.querySelector("tr");
    if (data) {
      tr.querySelector(".i-desc").value = data.desc || "";
      tr.querySelector(".i-qty").value = data.qty ?? 1;
      tr.querySelector(".i-price").value = data.price ?? "";
    }
    rowsEl.appendChild(frag);
    renumber();
    recalc();
    return tr;
  }

  function renumber() {
    [...rowsEl.rows].forEach((tr, i) => (tr.querySelector(".idx").textContent = i + 1));
  }

  function readItems() {
    return [...rowsEl.rows].map((tr) => {
      const desc = tr.querySelector(".i-desc").value.trim();
      const qty = num(tr.querySelector(".i-qty").value);
      const price = num(tr.querySelector(".i-price").value);
      return { tr, desc, qty, price, amount: qty * price };
    });
  }

  function totals() {
    const items = readItems();
    const subtotal = items.reduce((s, it) => s + it.amount, 0);
    const discount = subtotal * (num(field("discountPct").value) / 100);
    const tax = (subtotal - discount) * (num(field("taxPct").value) / 100);
    return { items, subtotal, discount, tax, total: subtotal - discount + tax };
  }

  function recalc() {
    const t = totals();
    t.items.forEach((it) => (it.tr.querySelector(".i-amount").textContent = money(it.amount)));
    document.getElementById("sumSubtotal").textContent = money(t.subtotal);
    document.getElementById("sumDiscount").textContent = "- " + money(t.discount);
    document.getElementById("sumTax").textContent = money(t.tax);
    document.getElementById("sumTotal").textContent =
      (field("currency").value.trim() || "") + " " + money(t.total);
  }

  rowsEl.addEventListener("click", (e) => {
    if (!e.target.classList.contains("remove")) return;
    if (rowsEl.rows.length === 1) {
      // keep at least one row; just clear it
      const tr = rowsEl.rows[0];
      tr.querySelector(".i-desc").value = "";
      tr.querySelector(".i-qty").value = 1;
      tr.querySelector(".i-price").value = "";
    } else {
      e.target.closest("tr").remove();
      renumber();
    }
    recalc();
  });

  form.addEventListener("input", (e) => {
    e.target.classList.remove("invalid");
    recalc();
  });

  document.getElementById("addItem").addEventListener("click", () => {
    addRow().querySelector(".i-desc").focus();
  });

  // ---------- validation ----------
  function validate() {
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    const bad = [];

    ["bizName", "billNo", "billDate", "custName"].forEach((n) => {
      if (!field(n).value.trim()) bad.push(field(n));
    });

    const items = readItems();
    let hasItem = false;
    items.forEach((it) => {
      const blank = !it.desc && !it.tr.querySelector(".i-price").value;
      if (blank && items.length > 1) return; // ignore fully empty extra rows
      hasItem = true;
      if (!it.desc) bad.push(it.tr.querySelector(".i-desc"));
      if (it.qty <= 0) bad.push(it.tr.querySelector(".i-qty"));
      if (it.tr.querySelector(".i-price").value === "" || it.price < 0)
        bad.push(it.tr.querySelector(".i-price"));
    });

    bad.forEach((el) => el.classList.add("invalid"));

    if (bad.length || !hasItem) {
      errorEl.textContent = "Please fill in all required fields (marked *) before generating the bill.";
      errorEl.hidden = false;
      if (bad[0]) bad[0].focus();
      return false;
    }
    errorEl.hidden = true;
    return true;
  }

  // ---------- PDF ----------
  function buildPdf() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const M = 15;
    const cur = field("currency").value.trim();
    const v = (n) => field(n).value.trim();
    const t = totals();
    const items = t.items.filter((it) => it.desc);
    const blue = [31, 78, 156];

    // Header band
    doc.setFillColor(...blue);
    doc.rect(0, 0, W, 32, "F");
    doc.setTextColor(255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(v("bizName"), M, 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const bizLine = [v("bizAddress"), v("bizPhone"), v("bizEmail")].filter(Boolean).join("  |  ");
    if (bizLine) doc.text(doc.splitTextToSize(bizLine, W - 2 * M - 40), M, 21);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text("INVOICE", W - M, 17, { align: "right" });

    // Bill meta + customer
    doc.setTextColor(30);
    let y = 44;
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text("BILL TO", M, y);
    doc.text("BILL NO", W - M - 50, y);
    doc.text("DATE", W - M - 50, y + 10);
    doc.setTextColor(30);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(v("custName"), M, y + 6);
    doc.text(v("billNo"), W - M, y, { align: "right" });
    doc.text(formatDate(v("billDate")), W - M, y + 10, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    let cy = y + 11;
    [v("custAddress"), v("custPhone")].filter(Boolean).forEach((line) => {
      const wrapped = doc.splitTextToSize(line, W / 2 - M);
      doc.text(wrapped, M, cy);
      cy += wrapped.length * 4.5;
    });

    // Items table
    doc.autoTable({
      startY: Math.max(cy, y + 18) + 6,
      margin: { left: M, right: M },
      head: [["#", "Description", "Qty", `Unit price${cur ? " (" + cur + ")" : ""}`, `Amount${cur ? " (" + cur + ")" : ""}`]],
      body: items.map((it, i) => [i + 1, it.desc, fmtQty(it.qty), money(it.price), money(it.amount)]),
      theme: "striped",
      headStyles: { fillColor: blue, textColor: 255, fontStyle: "bold" },
      styles: { fontSize: 9.5, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 10, halign: "center" },
        2: { cellWidth: 18, halign: "right" },
        3: { cellWidth: 34, halign: "right" },
        4: { cellWidth: 36, halign: "right" },
      },
    });

    // Totals
    y = doc.lastAutoTable.finalY + 8;
    if (y > 250) { doc.addPage(); y = 20; }
    const labelX = W - M - 60;
    const rows = [["Subtotal", money(t.subtotal)]];
    if (t.discount > 0) rows.push([`Discount (${num(v("discountPct"))}%)`, "- " + money(t.discount)]);
    if (t.tax > 0) rows.push([`Tax (${num(v("taxPct"))}%)`, money(t.tax)]);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    rows.forEach(([l, val]) => {
      doc.text(l, labelX, y);
      doc.text(val, W - M, y, { align: "right" });
      y += 6;
    });
    doc.setDrawColor(200);
    doc.line(labelX, y - 2, W - M, y - 2);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("TOTAL", labelX, y + 4);
    doc.text(`${cur} ${money(t.total)}`.trim(), W - M, y + 4, { align: "right" });

    // Notes
    const notes = v("notes");
    if (notes) {
      let ny = y + 18;
      doc.setFontSize(9);
      doc.setTextColor(110);
      doc.setFont("helvetica", "bold");
      doc.text("NOTES", M, ny);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30);
      doc.text(doc.splitTextToSize(notes, W - 2 * M), M, ny + 5);
    }

    // Footer
    const H = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text("This is a computer-generated bill.", W / 2, H - 10, { align: "center" });

    return doc;
  }

  function fmtQty(q) {
    return Number.isInteger(q) ? String(q) : q.toFixed(2);
  }
  function formatDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (!window.jspdf || !window.jspdf.jsPDF) {
      errorEl.textContent = "PDF library could not load. Check your internet connection and reload the page.";
      errorEl.hidden = false;
      return;
    }

    if (rememberBiz.checked) {
      const biz = {};
      BIZ_FIELDS.forEach((n) => (biz[n] = field(n).value));
      store(STORE_BIZ, JSON.stringify(biz));
    }

    const doc = buildPdf();
    const safeNo = field("billNo").value.trim().replace(/[^\w-]+/g, "_");
    doc.save(`${safeNo || "bill"}.pdf`);

    if (field("billNo").value.trim() === nextBillNo()) bumpBillNo();
  });

  // ---------- reset / init ----------
  function resetBill() {
    ["custName", "custPhone", "custAddress", "notes"].forEach((n) => (field(n).value = ""));
    field("discountPct").value = 0;
    field("taxPct").value = 0;
    field("billNo").value = nextBillNo();
    field("billDate").value = today();
    rowsEl.innerHTML = "";
    addRow();
    errorEl.hidden = true;
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
  }

  document.getElementById("resetBtn").addEventListener("click", resetBill);

  try {
    const saved = JSON.parse(load(STORE_BIZ) || "null");
    if (saved) BIZ_FIELDS.forEach((n) => saved[n] != null && (field(n).value = saved[n]));
  } catch (_) { /* ignore bad data */ }

  resetBill();
})();
