/* BillJ – form state, calculations and storage. PDF drawing lives in pdf.js. */
(function () {
  "use strict";

  const STORE_KEY = "billj.v2";
  const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";

  // ---------------------------------------------------------------- state
  const DEFAULT_COMPANY = {
    name: "USK CONSTRUCTION PVT LTD",
    address1: "Kosgahahinna, Demada,",
    address2: "Deraniyagala",
    phone: "0764342717 / 0784342717",
    email: "construction.usk@gmail.com",
    formatNo: "2",
    currency: "LKR",
    logo: "",
  };

  let uid = 1;
  const newId = () => "r" + Date.now().toString(36) + (uid++);

  function blankItem() {
    return { id: newId(), kind: "item", no: "", desc: "", unit: "", qty: "", rate: "", prev: "", cur: "", remark: "" };
  }
  function blankHead(text) {
    return { id: newId(), kind: "head", desc: text || "" };
  }
  function blankBill(n) {
    return {
      id: newId(),
      no: n ? n.toFixed(1) : "1.0",
      name: "Civil Works",
      title: "BILL SHEET",
      type: "work",
      rows: [blankItem()],
    };
  }
  function pair() { return { prev: "", cur: "" }; }

  function freshState(company) {
    return {
      company: company || { ...DEFAULT_COMPANY },
      val: {
        no: "1", date: today(), workDoneUpTo: "", vatPct: "18",
        project: "", client: "", contractValue: "",
        originalValue: "", additions: "", omissions: "",
        commencement: "", originalCompletion: "", extension: "", revisedCompletion: "",
      },
      bills: [blankBill(1)],
      sum: {
        materials: pair(), priceVar: pair(), advance: pair(), prevPayments: pair(), others: pair(),
        discountPct: "", retentionPct: "", wordsFrom: "cur",
      },
      opt: { computerNote: true },
      receipt: blankReceipt(),
      signature: "",
    };
  }
  function blankReceipt() {
    return { no: "1", date: today(), from: "", amount: "", method: "Cash", ref: "", bank: "", forText: "", showBalance: true };
  }

  let state = load() || freshState();

  // ---------------------------------------------------------------- helpers
  function today() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }
  const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const money = (n) =>
    num(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const moneyOrDash = (n) => (Math.abs(n) < 0.005 ? "-" : money(n));
  const $ = (sel, root = document) => root.querySelector(sel);

  function getPath(obj, path) {
    return path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
  }
  function setPath(obj, path, value) {
    const keys = path.split(".");
    const last = keys.pop();
    const target = keys.reduce((o, k) => (o[k] = o[k] || {}), obj);
    target[last] = value;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    if (!y) return iso;
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
    return `${String(d).padStart(2, "0")}-${mon}-${y}`;
  }

  // ---------------------------------------------------------------- storage
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? upgrade(JSON.parse(raw)) : null;
    } catch (_) {
      return null;
    }
  }

  // Fill in anything missing so older / hand-edited files still work.
  function upgrade(s) {
    const base = freshState();
    if (!s || typeof s !== "object") return base;
    const out = {
      company: { ...base.company, ...(s.company || {}) },
      val: { ...base.val, ...(s.val || {}) },
      sum: { ...base.sum, ...(s.sum || {}) },
      opt: { ...base.opt, ...(s.opt || {}) },
      receipt: { ...base.receipt, ...(s.receipt || {}) },
      signature: s.signature || "",
      bills: Array.isArray(s.bills) && s.bills.length ? s.bills : base.bills,
    };
    ["materials", "priceVar", "advance", "prevPayments", "others"].forEach((k) => {
      out.sum[k] = { ...pair(), ...(out.sum[k] || {}) };
    });
    out.bills = out.bills.map((b) => ({
      ...blankBill(),
      ...b,
      id: b.id || newId(),
      rows: (Array.isArray(b.rows) ? b.rows : []).map((r) =>
        r.kind === "head" ? { ...blankHead(), ...r, id: r.id || newId() } : { ...blankItem(), ...r, id: r.id || newId() }
      ),
    }));
    return out;
  }

  let saveTimer = null;
  const saveStateEl = $("#saveState");
  function save() {
    saveStateEl.textContent = "Saving…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
        saveStateEl.textContent = "Saved in this browser";
      } catch (_) {
        saveStateEl.textContent = "Not saved (browser storage full or blocked) – use “Save as file”";
      }
    }, 300);
  }

  // ---------------------------------------------------------------- calculations
  // Previous / This may be a quantity ("165") or a percent of the BOQ qty ("100%").
  const isPct = (v) => /%\s*$/.test(String(v ?? ""));
  const filled = (v) => String(v ?? "").trim() !== "";
  const validQty = (v) => !filled(v) || /^\s*-?(\d+\.?\d*|\.\d+)\s*%?\s*$/.test(String(v).replace(/,/g, ""));
  function qtyOf(v, boq) {
    if (!filled(v)) return 0;
    const n = parseFloat(String(v).replace(/,/g, ""));
    if (!Number.isFinite(n)) return 0;
    return isPct(v) ? (n / 100) * num(boq) : n;
  }
  // Cumulative as text: "100%" when every part is a percent, otherwise null (use the quantity).
  function cumPctText(r) {
    const parts = [r.prev, r.cur].filter(filled);
    if (!parts.length || !parts.every(isPct)) return null;
    return +parts.reduce((t, x) => t + parseFloat(x), 0).toFixed(2) + "%";
  }

  function rowCalc(r) {
    const p = qtyOf(r.prev, r.qty);
    const t = qtyOf(r.cur, r.qty);
    const rate = num(r.rate);
    return {
      cum: p + t,
      cumText: cumPctText(r),
      prevAmt: round2(p * rate),
      curAmt: round2(t * rate),
      amt: round2((p + t) * rate),
    };
  }

  function billTotals(b) {
    const t = { prev: 0, cur: 0, cum: 0 };
    b.rows.forEach((r) => {
      if (r.kind !== "item") return;
      const c = rowCalc(r);
      t.prev += c.prevAmt;
      t.cur += c.curAmt;
      t.cum += c.amt;
    });
    return t;
  }

  function adjustedContract() {
    const v = state.val;
    const adjusted = num(v.originalValue) + num(v.additions) - num(v.omissions);
    const vat = adjusted * (num(v.vatPct) / 100);
    return { adjusted, vat, withVat: adjusted + vat };
  }

  // Invoice summary lines A..R, each { prev, cur, cum }.
  function summary() {
    const s = state.sum;
    const col = (p, c) => ({ prev: p, cur: c, cum: p + c });
    const fromPair = (pr) => col(num(pr.prev), num(pr.cur));
    const map = (a, f) => ({ prev: f(a.prev), cur: f(a.cur), cum: f(a.cum) });
    const add = (...xs) => ({
      prev: xs.reduce((t, x) => t + x.prev, 0),
      cur: xs.reduce((t, x) => t + x.cur, 0),
      cum: xs.reduce((t, x) => t + x.cum, 0),
    });
    const neg = (a) => map(a, (v) => -v);

    let A = col(0, 0), B = col(0, 0);
    state.bills.forEach((b) => {
      const t = billTotals(b);
      const x = col(t.prev, t.cur);
      if (b.type === "variation") B = add(B, x);
      else A = add(A, x);
    });

    const C = add(A, B);
    const discPct = num(s.discountPct);
    const D = map(C, (v) => round2(v * discPct / 100));
    const E = add(C, neg(D));
    const F = fromPair(s.materials);
    const G = add(E, F);
    const H = fromPair(s.priceVar);
    const J = add(G, H);
    const retPct = num(s.retentionPct);
    const K = map(J, (v) => round2(v * retPct / 100));
    const L = fromPair(s.advance);
    const M = fromPair(s.prevPayments);
    const N = fromPair(s.others);
    const O = add(K, L, M, N);
    const P = add(J, neg(O));
    const vatPct = num(state.val.vatPct);
    const Q = map(P, (v) => round2(v * vatPct / 100));
    const R = add(P, Q);

    return { A, B, C, D, E, F, G, H, J, K, L, M, N, O, P, Q, R, discPct, retPct, vatPct };
  }

  function summaryLines(S) {
    // [letter, label, values|null, style]
    const lines = [
      ["A", "Value of Work Done", S.A, ""],
      ["B", "Variations", S.B, ""],
      ["C", "Sub Total ...........1", S.C, "b"],
      ["D", `Less: Discount - ${S.discPct || "..."}%`, S.D, ""],
      ["E", "Sub Total ...........2", S.E, "b"],
      ["F", "Add: Materials at Site", S.F, ""],
      ["G", "Sub Total ...........3", S.G, "b"],
      ["H", "Add: Price Variation", S.H, ""],
      ["J", "Sub Total ...........4", S.J, "b"],
      ["", "Deductions", null, "sec"],
    ];
    if (S.retPct) lines.push(["K", `Retention ${S.retPct}%`, S.K, ""]);
    lines.push(
      ["L", "Recovery of Advance Payment", S.L, ""],
      ["M", "Previous payments", S.M, ""],
      ["N", "Others - Discount", S.N, ""],
      ["O", "Total Deductions", S.O, "b"],
      ["P", "TOTAL AMOUNT PAYABLE (J - O) (Without VAT)", S.P, "b"],
      ["Q", `Add: VAT - ${S.vatPct}%`, S.Q, ""],
      ["R", "NET PAYABLE AMOUNT (P + Q)", S.R, "grand"]
    );
    return lines;
  }

  // Net payable (line R) from the column chosen for "amount in words".
  function invoiceAmount(S) {
    S = S || summary();
    return round2(S.R[state.sum.wordsFrom === "cum" ? "cum" : "cur"]);
  }

  function receiptInfo() {
    const r = state.receipt;
    const v = state.val;
    const amount = round2(num(r.amount));
    const invoice = invoiceAmount();
    return {
      from: String(r.from || "").trim() || v.client,
      forText: String(r.forText || "").trim() ||
        `Valuation No ${v.no}${v.project ? " - " + v.project : ""}`,
      amount,
      invoice,
      balance: round2(invoice - amount),
    };
  }

  function timeElapsedPct() {
    const v = state.val;
    const start = Date.parse(v.commencement);
    const end = Date.parse(v.revisedCompletion || v.originalCompletion);
    const at = Date.parse(v.workDoneUpTo || v.date);
    if (!start || !end || !at || end <= start) return null;
    return Math.max(0, ((at - start) / (end - start)) * 100);
  }

  function financialPct(S) {
    const base = adjustedContract().adjusted;
    if (!base) return null;
    return (S.C.cum / base) * 100;
  }

  // ---------------------------------------------------------------- amount in words
  const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function under1000(n) {
    const out = [];
    if (n >= 100) { out.push(ONES[Math.floor(n / 100)], "Hundred"); n %= 100; }
    if (n >= 20) { out.push(TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "")); }
    else if (n > 0) out.push(ONES[n]);
    return out.join(" ");
  }
  function intWords(n) {
    if (n === 0) return "Zero";
    const parts = [];
    [[1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"]].forEach(([size, name]) => {
      if (n >= size) { parts.push(under1000(Math.floor(n / size)) + " " + name); n %= size; }
    });
    if (n > 0) parts.push(under1000(n));
    return parts.join(" ");
  }
  function amountInWords(amount) {
    const neg = amount < 0;
    const cents = Math.round(Math.abs(amount) * 100);
    const rupees = Math.floor(cents / 100);
    const c = cents % 100;
    let s = "Rupees " + intWords(rupees);
    if (c) s += " and Cents " + intWords(c);
    return (neg ? "Minus " : "") + s + " Only";
  }

  // ---------------------------------------------------------------- simple bound fields
  function bindFields() {
    document.querySelectorAll("[data-bind]").forEach((el) => {
      const path = el.dataset.bind;
      const v = getPath(state, path);
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = v ?? "";
    });
  }

  document.addEventListener("input", onBoundInput);
  document.addEventListener("change", onBoundInput);
  function onBoundInput(e) {
    const el = e.target;
    if (!el.dataset || !el.dataset.bind) return;
    setPath(state, el.dataset.bind, el.type === "checkbox" ? el.checked : el.value);
    el.classList.remove("invalid");
    refreshTotals();
    save();
  }

  // ---------------------------------------------------------------- bills UI
  const billsEl = $("#bills");
  const billTpl = $("#billTpl");

  function itemRowHtml(r) {
    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    if (r.kind === "head") {
      return `<tr class="head-row" data-id="${r.id}">
        <td></td>
        <td colspan="9"><textarea rows="1" data-f="desc" placeholder="Heading, e.g. Quote 1">${esc(r.desc)}</textarea></td>
        <td><button type="button" class="remove" title="Remove heading" aria-label="Remove heading">&times;</button></td>
      </tr>`;
    }
    return `<tr data-id="${r.id}">
      <td><input data-f="no" value="${esc(r.no)}" /></td>
      <td><textarea rows="2" data-f="desc">${esc(r.desc)}</textarea></td>
      <td><input data-f="unit" value="${esc(r.unit)}" /></td>
      <td><input data-f="qty" type="number" step="any" value="${esc(r.qty)}" /></td>
      <td><input data-f="rate" type="number" step="any" value="${esc(r.rate)}" /></td>
      <td><input data-f="prev" inputmode="decimal" placeholder="qty or %" value="${esc(r.prev)}" /></td>
      <td><input data-f="cur" inputmode="decimal" placeholder="qty or %" value="${esc(r.cur)}" /></td>
      <td class="c-num-out r-cum"></td>
      <td class="c-amt r-amt"></td>
      <td><input data-f="remark" value="${esc(r.remark)}" /></td>
      <td><button type="button" class="remove" title="Remove item" aria-label="Remove item">&times;</button></td>
    </tr>`;
  }

  function renderBills() {
    billsEl.innerHTML = "";
    state.bills.forEach((b) => billsEl.appendChild(renderBill(b)));
    refreshTotals();
  }

  function renderBill(b) {
    const node = billTpl.content.firstElementChild.cloneNode(true);
    node.dataset.id = b.id;
    $(".b-no", node).value = b.no;
    $(".b-name", node).value = b.name;
    $(".b-title", node).value = b.title;
    $(".b-type", node).value = b.type;
    $("tbody", node).innerHTML = b.rows.map(itemRowHtml).join("");
    return node;
  }

  function rerenderBill(b) {
    const old = billsEl.querySelector(`.bill[data-id="${b.id}"]`);
    const fresh = renderBill(b);
    old ? old.replaceWith(fresh) : billsEl.appendChild(fresh);
    refreshTotals();
    return fresh;
  }

  const findBill = (el) => state.bills.find((b) => b.id === el.closest(".bill").dataset.id);

  billsEl.addEventListener("input", (e) => {
    const el = e.target;
    const billEl = el.closest(".bill");
    if (!billEl) return;
    const b = findBill(el);
    el.classList.remove("invalid");
    if (el.classList.contains("b-no")) b.no = el.value;
    else if (el.classList.contains("b-name")) b.name = el.value;
    else if (el.classList.contains("b-title")) b.title = el.value;
    else if (el.classList.contains("b-type")) b.type = el.value;
    else if (el.dataset.f) {
      const r = b.rows.find((x) => x.id === el.closest("tr").dataset.id);
      if (r) r[el.dataset.f] = el.value;
    }
    refreshTotals();
    save();
  });
  billsEl.addEventListener("change", (e) => {
    if (e.target.classList.contains("b-type")) {
      findBill(e.target).type = e.target.value;
      refreshTotals();
      save();
    }
  });

  billsEl.addEventListener("click", (e) => {
    const el = e.target;
    if (!el.closest(".bill")) return;
    const b = findBill(el);

    if (el.classList.contains("remove")) {
      const id = el.closest("tr").dataset.id;
      b.rows = b.rows.filter((r) => r.id !== id);
      if (!b.rows.length) b.rows.push(blankItem());
      rerenderBill(b);
      save();
    } else if (el.classList.contains("b-add-item")) {
      b.rows.push(blankItem());
      const node = rerenderBill(b);
      [...node.querySelectorAll('[data-f="no"]')].pop().focus();
      save();
    } else if (el.classList.contains("b-add-head")) {
      b.rows.push(blankHead());
      const node = rerenderBill(b);
      [...node.querySelectorAll('tr.head-row textarea')].pop().focus();
      save();
    } else if (el.classList.contains("b-remove")) {
      if (!confirm(`Remove bill "${b.name || b.no}" and all its items?`)) return;
      state.bills = state.bills.filter((x) => x !== b);
      if (!state.bills.length) state.bills.push(blankBill(1));
      renderBills();
      save();
    }
  });

  $("#addBill").addEventListener("click", () => {
    const b = blankBill(state.bills.length + 1);
    b.name = "";
    state.bills.push(b);
    const node = rerenderBill(b);
    $(".b-name", node).focus();
    save();
  });

  // ---------------------------------------------------------------- live totals
  function refreshTotals() {
    // per-row + per-bill
    state.bills.forEach((b) => {
      const node = billsEl.querySelector(`.bill[data-id="${b.id}"]`);
      if (!node) return;
      b.rows.forEach((r) => {
        if (r.kind !== "item") return;
        const tr = node.querySelector(`tr[data-id="${r.id}"]`);
        if (!tr) return;
        const c = rowCalc(r);
        const hasQty = filled(r.prev) || filled(r.cur);
        tr.querySelector(".r-cum").textContent = hasQty ? (c.cumText || +c.cum.toFixed(4)) : "";
        tr.querySelector(".r-amt").textContent = hasQty ? money(c.amt) : "";
      });
      $(".b-total", node).textContent = money(billTotals(b).cum);
    });

    // contract figures
    const ac = adjustedContract();
    const S = summary();
    const tp = timeElapsedPct();
    const fp = financialPct(S);
    $("#valCalc").innerHTML = [
      ["Adjusted contract value", money(ac.adjusted)],
      [`VAT ${num(state.val.vatPct)}%`, money(ac.vat)],
      ["With VAT", money(ac.withVat)],
      ["% time elapsed", tp == null ? "–" : tp.toFixed(1) + "%"],
      ["% financial progress", fp == null ? "–" : fp.toFixed(1) + "%"],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");

    // invoice preview
    const rows = summaryLines(S).map(([l, label, v, cls]) => {
      if (!v) return `<tr class="${cls}"><td>${l}</td><td colspan="4">${label}</td></tr>`;
      return `<tr class="${cls}"><td>${l}</td><td>${label}</td>
        <td class="n">${moneyOrDash(v.prev)}</td><td class="n">${moneyOrDash(v.cur)}</td><td class="n">${moneyOrDash(v.cum)}</td></tr>`;
    });
    $("#summaryPreview").innerHTML =
      `<thead><tr><th></th><th></th><th>Previous</th><th>Current</th><th>Cumulative</th></tr></thead><tbody>${rows.join("")}</tbody>`;
    $("#wordsPreview").innerHTML = `<b>Amount in words:</b> ${amountInWords(S.R[state.sum.wordsFrom === "cum" ? "cum" : "cur"])}`;

    // receipt
    const ri = receiptInfo();
    $("#receiptCalc").innerHTML = [
      ["Invoice net payable", money(ri.invoice)],
      ["Received", money(ri.amount)],
      ["Balance due", money(ri.balance)],
      ["In words", ri.amount ? amountInWords(ri.amount) : "–"],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  }

  $("#useNetPayable").addEventListener("click", () => {
    state.receipt.amount = String(invoiceAmount());
    bindFields();
    refreshTotals();
    save();
  });

  // ---------------------------------------------------------------- images
  function readImage(file, maxSize) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.9));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  const logoSrc = () => state.company.logo || window.DEFAULT_LOGO || "";
  function showImages() {
    $("#logoPreview").src = logoSrc();
    const sig = $("#sigPreview");
    sig.src = state.signature || "";
    sig.hidden = !state.signature;
    $("#sigEmpty").hidden = !!state.signature;
  }

  $("#logoInput").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    state.company.logo = await readImage(f, 400);
    showImages();
    save();
  });
  $("#logoReset").addEventListener("click", () => {
    state.company.logo = "";
    showImages();
    save();
  });
  $("#sigInput").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    state.signature = await readImage(f, 500);
    showImages();
    save();
  });
  $("#sigClear").addEventListener("click", () => {
    state.signature = "";
    showImages();
    save();
  });

  // ---------------------------------------------------------------- file save / open
  function downloadBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const safeName = (s) => String(s || "").trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);

  $("#exportData").addEventListener("click", () => {
    const name = `BillJ-${safeName(state.val.project) || "project"}-Val-${safeName(state.val.no) || "x"}.json`;
    downloadBlob(new Blob([JSON.stringify(state, null, 1)], { type: "application/json" }), name);
  });

  $("#importData").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !data.val || !Array.isArray(data.bills)) throw new Error("not a BillJ file");
      state = upgrade(data);
      renderAll();
      save();
    } catch (err) {
      alert("This file could not be opened as a BillJ file.");
    }
  });

  $("#nextValuation").addEventListener("click", () => {
    if (!confirm(
      "Start the next valuation?\n\n• 'This' quantities move into 'Previous'\n• Current summary amounts move into 'Previous'\n• Valuation No goes up by one\n\nTip: click “Save as file” first to keep a copy of this valuation."
    )) return;
    state.bills.forEach((b) =>
      b.rows.forEach((r) => {
        if (r.kind !== "item") return;
        if (filled(r.prev) || filled(r.cur)) {
          const c = rowCalc(r);
          r.prev = c.cumText || String(+c.cum.toFixed(4));
        }
        r.cur = "";
      })
    );
    ["materials", "priceVar", "advance", "prevPayments", "others"].forEach((k) => {
      const p = state.sum[k];
      const t = num(p.prev) + num(p.cur);
      p.prev = t ? String(round2(t)) : "";
      p.cur = "";
    });
    const n = parseInt(state.val.no, 10);
    if (String(n) === String(state.val.no).trim()) state.val.no = String(n + 1);
    state.val.date = today();
    // next receipt: bump a trailing number (e.g. "R-007" -> "R-008"), clear the payment
    const rc = state.receipt;
    rc.no = String(rc.no || "").replace(/(\d+)(?!.*\d)/, (d) => String(+d + 1).padStart(d.length, "0")) || "1";
    Object.assign(rc, { date: today(), amount: "", ref: "", bank: "", forText: "" });
    renderAll();
    save();
  });

  $("#newProject").addEventListener("click", () => {
    if (!confirm("Clear everything and start a new project? Company details and logo are kept.\n\nTip: click “Save as file” first if you want to keep this one.")) return;
    state = freshState({ ...state.company });
    renderAll();
    save();
  });

  // ---------------------------------------------------------------- Excel import
  let xlWorkbook = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("load failed"));
      document.head.appendChild(s);
    });
  }

  $("#importExcel").addEventListener("click", () => $("#xlInput").click());

  $("#xlInput").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      if (!window.XLSX) await loadScript(XLSX_URL);
      xlWorkbook = window.XLSX.read(await f.arrayBuffer(), { type: "array" });
    } catch (err) {
      alert("Could not read the Excel file. Check the internet connection and that it is an .xlsx file.");
      return;
    }
    const sel = $("#xlSheet");
    sel.innerHTML = xlWorkbook.SheetNames.map((n, i) => `<option value="${i}">${n.replace(/</g, "&lt;")}</option>`).join("");
    // pre-select the first sheet that looks like a bill
    const guess = xlWorkbook.SheetNames.findIndex((n) => /bill|work|ex/i.test(n) && !/summary|ms$/i.test(n));
    sel.value = String(guess >= 0 ? guess : 0);
    updateXlInfo();
    $("#xlDialog").showModal();
  });

  $("#xlSheet").addEventListener("change", updateXlInfo);

  function updateXlInfo() {
    const name = xlWorkbook.SheetNames[+$("#xlSheet").value];
    $("#xlType").value = /ex|extra|variation/i.test(name) ? "variation" : "work";
    const parsed = parseSheet(xlWorkbook.Sheets[name]);
    const total = parsed.rows.reduce((t, r) => t + (r.kind === "item" ? rowCalc(r).amt : 0), 0);
    $("#xlInfo").textContent = parsed.rows.length
      ? `Found ${parsed.rows.filter((r) => r.kind === "item").length} items and ${parsed.rows.filter((r) => r.kind === "head").length} headings. Total ${money(total)}.` +
        (parsed.adjusted.length
          ? ` In ${parsed.adjusted.length} row${parsed.adjusted.length > 1 ? "s" : ""} (${parsed.adjusted.join(", ")}) the sheet's Total Amount did not equal (Previous + This) × Rate, so "This" was set to match the sheet's amount – please check these rows.`
          : "")
      : "No bill items found on this sheet.";
    $("#xlOk").disabled = !parsed.rows.length;
  }

  function cellText(v) {
    if (v == null) return "";
    if (typeof v === "number") return String(+v.toFixed(4));
    return String(v).trim();
  }
  function cellNum(v) {
    if (typeof v === "number") return String(+v.toFixed(4));
    const s = String(v ?? "").replace(/,/g, "").trim();
    if (/^-?\d+(\.\d+)?%$/.test(s)) return String(parseFloat(s) / 100);
    return /^-?\d+(\.\d+)?$/.test(s) ? s : "";
  }

  // Previous / This cell -> "165", "100%" or "".
  function cellQty(raw, text) {
    const n = cellNum(raw);
    if (n === "") return "";
    if (/%\s*$/.test(String(text || ""))) return String(+(parseFloat(n) * 100).toFixed(2)) + "%";
    return n;
  }

  function parseSheet(ws) {
    const XLSX = window.XLSX;
    const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const textGrid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
    let title = "";
    // header row: column B says "Description"
    let start = grid.findIndex((row) => /description/i.test(String(row[1] || "")));
    if (start < 0) return { rows: [], title };
    for (let i = 0; i < start; i++) {
      grid[i].forEach((v) => {
        const t = String(v || "").trim();
        if (!title && /bill sheet|extra work|bill/i.test(t) && t.length < 60 && !/no\b|valuation/i.test(t)) title = t;
      });
    }
    // skip header block rows until data (row containing "Previous" or just next 2 rows)
    let i = start + 1;
    for (let k = start; k < Math.min(start + 4, grid.length); k++) {
      if (grid[k].some((v) => /previous/i.test(String(v)))) i = k + 1;
    }

    const rows = [];
    const adjusted = [];
    for (; i < grid.length; i++) {
      const row = grid[i];
      const [no, desc, unit, qty, rate, prev, cur, cumX, amtX, remark] = row;
      const trow = textGrid[i] || [];
      const d = cellText(desc);
      const hasNums = [qty, rate, prev, cur].some((v) => cellNum(v) !== "");
      if (!d && !hasNums) continue; // empty or total-only line
      if (!d && !cellText(no)) continue;
      const lineAmt = typeof amtX === "number" ? amtX : null;
      if (/total/i.test(d) && cellNum(rate) === "") continue; // "Sub Total carried to summary" etc.
      if (cellNum(rate) === "" && lineAmt) {
        // a line with only an amount (e.g. "Overhead & Profit 15%"): keep it as a 1 x amount item
        rows.push({ ...blankItem(), no: cellText(no), desc: d, unit: cellText(unit), rate: String(+lineAmt.toFixed(2)), cur: "1", remark: cellText(remark) });
        adjusted.push(cellText(no) || d.slice(0, 20));
        continue;
      }
      if (d && !cellText(no) && !cellText(unit) && !hasNums) {
        rows.push(blankHead(d));
        continue;
      }
      const item = {
        ...blankItem(),
        no: cellText(no),
        desc: d,
        unit: cellText(unit),
        qty: cellNum(qty),
        rate: cellNum(rate),
        prev: cellQty(prev, trow[5]),
        cur: cellQty(cur, trow[6]),
        remark: cellText(remark),
      };
      // The sheet's own Total Amount wins: if the sheet's amount differs from (Prev + This) x Rate,
      // set "This" so the bill total matches the Excel file.
      const sheetAmt = typeof amtX === "number" ? amtX : null;
      const r = num(item.rate);
      if (sheetAmt != null && r && Math.abs(rowCalc(item).amt - sheetAmt) > 0.5) {
        const needCum = sheetAmt / r;
        const thisQty = needCum - qtyOf(item.prev, item.qty);
        const wasPct = isPct(item.cur) || /%\s*$/.test(String(trow[7] || ""));
        item.cur = wasPct && num(item.qty)
          ? String(+((thisQty / num(item.qty)) * 100).toFixed(4)) + "%"
          : String(+thisQty.toFixed(4));
        adjusted.push(item.no || d.slice(0, 20));
      }
      rows.push(item);
    }
    return { rows, title, adjusted };
  }

  $("#xlDialog").addEventListener("close", () => {
    if ($("#xlDialog").returnValue !== "ok" || !xlWorkbook) return;
    const name = xlWorkbook.SheetNames[+$("#xlSheet").value];
    const parsed = parseSheet(xlWorkbook.Sheets[name]);
    if (!parsed.rows.length) return;
    const bill = blankBill(state.bills.length + 1);
    bill.name = $("#xlType").value === "variation"
      ? "Extra Work"
      : name.replace(/^bill[\s-]*\d*\s*/i, "").trim() || name.trim();
    bill.title = parsed.title || (($("#xlType").value === "variation") ? "EXTRA WORK" : "BILL SHEET");
    bill.type = $("#xlType").value;
    bill.rows = parsed.rows;
    // replace the starting empty bill if it was never used
    const only = state.bills.length === 1 && state.bills[0];
    const untouched = only && only.rows.length === 1 && only.rows[0].kind === "item" && !only.rows[0].desc && !only.rows[0].rate;
    if (untouched) { bill.no = "1.0"; state.bills = [bill]; }
    else state.bills.push(bill);
    renderBills();
    save();
  });

  // ---------------------------------------------------------------- validation + generate
  const errorEl = $("#formError");

  function validate() {
    document.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    const bad = [];
    ["company.name", "val.no", "val.date", "val.project", "val.client"].forEach((p) => {
      if (!String(getPath(state, p) || "").trim()) bad.push(document.querySelector(`[data-bind="${p}"]`));
    });
    let itemCount = 0;
    state.bills.forEach((b) => {
      const node = billsEl.querySelector(`.bill[data-id="${b.id}"]`);
      if (!String(b.name).trim()) bad.push($(".b-name", node));
      b.rows.forEach((r) => {
        if (r.kind !== "item") return;
        const tr = node.querySelector(`tr[data-id="${r.id}"]`);
        const empty = !r.no && !r.desc && !r.rate && !r.prev && !r.cur && !r.qty;
        if (empty) return;
        itemCount++;
        if (!String(r.desc).trim()) bad.push(tr.querySelector('[data-f="desc"]'));
        if ((filled(r.prev) || filled(r.cur)) && !filled(r.rate)) bad.push(tr.querySelector('[data-f="rate"]'));
        if (!validQty(r.prev)) bad.push(tr.querySelector('[data-f="prev"]'));
        if (!validQty(r.cur)) bad.push(tr.querySelector('[data-f="cur"]'));
        if ((isPct(r.prev) || isPct(r.cur)) && !filled(r.qty)) bad.push(tr.querySelector('[data-f="qty"]'));
      });
    });
    bad.forEach((el) => el && el.classList.add("invalid"));
    if (bad.length || !itemCount) {
      errorEl.textContent = !itemCount && !bad.length
        ? "Add at least one bill item before generating the PDF."
        : "Please fix the highlighted fields. Required: company name, valuation no, date, project, client, bill description, item description, and a rate for items with quantities. Previous / This must be a number (e.g. 165) or a percent of BOQ qty (e.g. 100%).";
      errorEl.hidden = false;
      const first = bad.find(Boolean);
      if (first) first.focus();
      return false;
    }
    errorEl.hidden = true;
    return true;
  }

  $("#generate").addEventListener("click", () => {
    if (!validate()) return;
    if (!window.jspdf || !window.jspdf.jsPDF || !window.BillJPdf) {
      errorEl.textContent = "The PDF library could not load. Check the internet connection and reload the page.";
      errorEl.hidden = false;
      return;
    }
    const doc = window.BillJPdf.build(api);
    const name = `${safeName(state.val.project) || "Bill"}-Valuation-${safeName(state.val.no) || "x"}.pdf`;
    doc.save(name);
  });

  function validateReceipt() {
    document.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    const bad = [];
    const need = (p, ok) => { if (!ok) bad.push(document.querySelector(`[data-bind="${p}"]`)); };
    need("company.name", String(state.company.name).trim());
    need("receipt.no", String(state.receipt.no).trim());
    need("receipt.date", state.receipt.date);
    need("receipt.amount", num(state.receipt.amount) > 0);
    if (!String(state.receipt.from).trim() && !String(state.val.client).trim()) {
      bad.push(document.querySelector('[data-bind="receipt.from"]'), document.querySelector('[data-bind="val.client"]'));
    }
    bad.forEach((el) => el && el.classList.add("invalid"));
    if (bad.length) {
      errorEl.textContent = "Please fill in the highlighted receipt fields: receipt no, date, amount received (more than 0), and who paid (Received from or Client).";
      errorEl.hidden = false;
      bad.find(Boolean).focus();
      return false;
    }
    errorEl.hidden = true;
    return true;
  }

  $("#generateReceipt").addEventListener("click", () => {
    if (!validateReceipt()) return;
    if (!window.jspdf || !window.jspdf.jsPDF || !window.BillJPdf) {
      errorEl.textContent = "The PDF library could not load. Check the internet connection and reload the page.";
      errorEl.hidden = false;
      return;
    }
    const doc = window.BillJPdf.buildReceipt(api);
    doc.save(`Receipt-${safeName(state.receipt.no) || "x"}-${safeName(state.val.project) || "payment"}.pdf`);
  });

  // ---------------------------------------------------------------- init
  function renderAll() {
    bindFields();
    showImages();
    renderBills();
  }

  const api = {
    get state() { return state; },
    rowCalc, billTotals, adjustedContract, summary, summaryLines,
    timeElapsedPct, financialPct, amountInWords, money, moneyOrDash, num, fmtDate, logoSrc,
    invoiceAmount, receiptInfo,
  };
  window.BillJ = api;

  renderAll();
})();
