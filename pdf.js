/* BillJ – builds the valuation PDF: Invoice, Main Summary Sheet, then one Bill Sheet per bill. */
(function () {
  "use strict";

  const FONT = "times";
  const GREY = [236, 236, 236];
  const LINE = 0.3;

  function imgFormat(dataUrl) {
    return /^data:image\/png/i.test(dataUrl) ? "PNG" : "JPEG";
  }

  // Draw an image inside a box, keeping its shape.
  function drawImage(doc, dataUrl, x, y, maxW, maxH, align) {
    if (!dataUrl) return;
    try {
      const p = doc.getImageProperties(dataUrl);
      const s = Math.min(maxW / p.width, maxH / p.height);
      const w = p.width * s;
      const h = p.height * s;
      const dx = align === "center" ? (maxW - w) / 2 : 0;
      doc.addImage(dataUrl, imgFormat(dataUrl), x + dx, y + (maxH - h) / 2, w, h);
    } catch (_) {
      /* bad image – skip it */
    }
  }

  function setText(doc, size, style, color) {
    doc.setFont(FONT, style || "normal");
    doc.setFontSize(size);
    doc.setTextColor(...(color || [0, 0, 0]));
  }

  const qtyText = (v, A) => {
    if (v === "" || v == null || String(v).trim() === "") return "";
    if (/%\s*$/.test(String(v))) return +parseFloat(v).toFixed(2) + "%";
    return A.num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  // Work-done quantities: zero prints as "-" like the Excel sheet.
  const workQty = (v, A) => {
    const t = qtyText(v, A);
    return t !== "" && Math.abs(parseFloat(String(v))) < 1e-9 ? "-" : t;
  };

  // ------------------------------------------------------------------ page 1: invoice
  function drawInvoice(doc, A) {
    const st = A.state;
    const c = st.company;
    const v = st.val;
    const L = 15, R = 195, W = R - L;

    doc.setLineWidth(LINE);
    doc.setDrawColor(0);

    // header box
    doc.setLineWidth(0.6);
    doc.rect(L, 15, W, 50);
    doc.setLineWidth(LINE);

    // format no
    if (c.formatNo) {
      doc.rect(140, 15, 55, 6.5);
      doc.line(170, 15, 170, 21.5);
      setText(doc, 10, "bold");
      doc.text("Format No :", 142, 19.6);
      doc.text(String(c.formatNo), 182.5, 19.6, { align: "center" });
    }

    drawImage(doc, A.logoSrc(), 22, 24, 30, 30);

    setText(doc, 13, "bold");
    doc.text(c.name || "", 105, 26, { align: "center" });
    setText(doc, 10.5, "bold");
    const addr = [c.address1, c.address2].filter(Boolean).join(" ").toUpperCase();
    if (addr) doc.text(addr, 105, 31.5, { align: "center" });
    setText(doc, 10, "normal");
    if (c.phone) doc.text("T.P : " + c.phone, 105, 36.5, { align: "center" });
    if (c.email) doc.text("Email: " + c.email, 105, 41.5, { align: "center" });

    setText(doc, 12, "bold");
    doc.text("INVOICE", 105, 50, { align: "center" });
    const iw = doc.getTextWidth("INVOICE");
    doc.setLineWidth(0.4);
    doc.line(105 - iw / 2, 51, 105 + iw / 2, 51);
    doc.setLineWidth(LINE);

    setText(doc, 9.5, "bold");
    doc.text("Note:", 140, 60.5);
    setText(doc, 9.5, "normal");
    doc.text("Currency in : " + (c.currency || "LKR"), 150, 60.5);

    // details
    let y = 71;
    const lx = 20, cx = 78, vx = 81;
    const rx = 128, rcx = 166, rvx = 169;
    const ac = A.adjustedContract();
    const S = A.summary();

    function pairLine(lLabel, lVal, rLabel, rVal, opts) {
      opts = opts || {};
      setText(doc, 9.5, opts.boldLabel ? "bold" : "normal");
      doc.text(lLabel, lx, y);
      setText(doc, 9.5, "normal");
      doc.text(":", cx, y);
      const maxW = rLabel ? rx - vx - 3 : R - vx - 3;
      const lines = doc.splitTextToSize(String(lVal || ""), maxW);
      setText(doc, 9.5, opts.boldValue ? "bold" : "normal");
      doc.text(lines, vx, y);
      if (rLabel) {
        setText(doc, 9.5, "normal");
        doc.text(rLabel, rx, y);
        doc.text(":", rcx, y);
        doc.text(String(rVal || ""), rvx, y);
      }
      y += Math.max(1, lines.length) * 4.6 + 0.8;
    }

    pairLine("Valuation No", v.no, "Work done up to", A.fmtDate(v.workDoneUpTo), { boldValue: true });
    pairLine("PROJECT", v.project, null, null, { boldLabel: true });
    const contractValue = v.contractValue !== "" ? A.num(v.contractValue) : ac.withVat;
    pairLine("CONTRACT VALUE", contractValue ? A.money(contractValue) : "", null, null, { boldLabel: true });
    pairLine("CLIENT", v.client, null, null, { boldLabel: true });

    const showContract = [v.originalValue, v.additions, v.omissions, v.commencement, v.originalCompletion, v.extension, v.revisedCompletion]
      .some((x) => String(x || "").trim() !== "");
    if (showContract) {
      const tp = A.timeElapsedPct();
      const fp = A.financialPct(S);
      const m = (x) => (String(x).trim() === "" ? "" : A.money(A.num(x)));
      y += 1;
      pairLine("Original Contract Value", m(v.originalValue), "Commencement Date", A.fmtDate(v.commencement));
      pairLine("Additions", m(v.additions), "Original Completion Date", A.fmtDate(v.originalCompletion));
      pairLine("Omissions", m(v.omissions), "Extension of Time", v.extension);
      pairLine("Adjusted Contract Value", A.money(ac.adjusted), "Revised Completion Date", A.fmtDate(v.revisedCompletion));
      pairLine(`Add: VAT ${S.vatPct}%`, A.money(ac.vat), "% of time elapsed", tp == null ? "" : tp.toFixed(1) + "%");
      pairLine("Adjusted Contract value (with VAT)", A.money(ac.withVat), "% of financial progress", fp == null ? "" : fp.toFixed(1) + "%");
    }

    // summary table
    y += 2;
    setText(doc, 10.5, "bold");
    doc.text("SUMMARY", 105, y, { align: "center" });
    const sw = doc.getTextWidth("SUMMARY");
    doc.line(105 - sw / 2, y + 1, 105 + sw / 2, y + 1);

    const body = A.summaryLines(S).map(([letter, label, vals, cls]) => {
      const bold = cls === "b" || cls === "grand";
      const st = { fontStyle: bold ? "bold" : "normal" };
      if (!vals) {
        return [
          { content: letter },
          { content: label, styles: { fontStyle: "bold" } },
          "", "", "",
        ];
      }
      return [
        { content: letter, styles: st },
        { content: label, styles: st },
        { content: A.moneyOrDash(vals.prev), styles: st },
        { content: A.moneyOrDash(vals.cur), styles: st },
        { content: A.moneyOrDash(vals.cum), styles: st },
      ];
    });
    const words = A.amountInWords(S.R[st.sum.wordsFrom === "cum" ? "cum" : "cur"]);
    body.push([
      "",
      { content: "Amount in Words :  " + words, colSpan: 4, styles: { fontStyle: "bold", minCellHeight: 10, valign: "middle" } },
    ]);

    doc.autoTable({
      startY: y + 3,
      margin: { left: L, right: 210 - R },
      head: [["", "", "Previous", "Current", "Cumulative"]],
      body,
      theme: "grid",
      styles: { font: FONT, fontSize: 9.3, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: { top: 1.05, bottom: 1.05, left: 1.5, right: 1.5 } },
      headStyles: { fillColor: GREY, textColor: 0, fontStyle: "bold", halign: "center" },
      columnStyles: {
        0: { cellWidth: 8, halign: "center" },
        1: { cellWidth: 82 },
        2: { cellWidth: 30, halign: "right" },
        3: { cellWidth: 30, halign: "right" },
        4: { cellWidth: 30, halign: "right" },
      },
      didParseCell: (d) => {
        if (d.section === "body" && d.row.index === body.length - 2) {
          d.cell.styles.fillColor = [255, 243, 235];
        }
      },
    });

    // signature + date
    let sy = doc.lastAutoTable.finalY + 20;
    if (sy > 272) { doc.addPage("a4", "portrait"); sy = 40; }
    if (st.signature) drawImage(doc, st.signature, 38, sy - 17, 40, 15, "center");
    setText(doc, 10, "normal");
    doc.setLineDashPattern([0.6, 0.8], 0);
    doc.line(30, sy, 88, sy);
    doc.line(130, sy, 180, sy);
    doc.setLineDashPattern([], 0);
    doc.text(A.fmtDate(v.date), 155, sy - 2, { align: "center" });
    setText(doc, 10, "bold");
    doc.text("Contractor Signature", 30, sy + 5);
    doc.text("Date", 130, sy + 5);

    if (st.opt.computerNote) {
      setText(doc, 9.5, "normal");
      doc.text("This is a computer generated document therefore signature is not required.", 20, Math.min(sy + 14, 286));
    }
  }

  // ------------------------------------------------------------------ shared sheet header
  // Logo + company block on the left, title box on the right, project row below.
  function drawSheetHeader(doc, A, o) {
    const c = A.state.company;
    const { L, R, top, title, sheetNo, boxW } = o;
    const H = 33;
    const bx = R - boxW;
    const labelW = boxW * 0.48;

    doc.setDrawColor(0);
    doc.setLineWidth(0.6);
    doc.rect(L, top, R - L, H);
    doc.setLineWidth(LINE);

    drawImage(doc, A.logoSrc(), L + 4, top + 2, 28, 26);

    let ty = top + 7;
    setText(doc, 9.5, "bold");
    doc.text(c.name || "", L + 36, ty);
    setText(doc, 8.5, "normal");
    [c.address1, c.address2, c.phone ? "T.P : " + c.phone : "", c.email ? "Email: " + c.email : ""]
      .filter(Boolean)
      .forEach((line) => { ty += 4; doc.text(line, L + 36, ty); });

    // title box
    doc.line(bx, top, bx, top + H);
    doc.setFillColor(...GREY);
    doc.rect(bx, top, boxW, 9, "FD");
    setText(doc, 10, "bold");
    doc.text(title || "", bx + boxW / 2, top + 6, { align: "center" });
    const rows = [
      ["Valuation no:", A.state.val.no],
      ["Sheet No :", String(sheetNo)],
      ["Date :", A.fmtDate(A.state.val.date)],
    ];
    let ry = top + 9;
    const rh = (H - 9) / rows.length;
    rows.forEach(([k, val]) => {
      doc.line(bx, ry, R, ry);
      doc.line(bx + labelW, ry, bx + labelW, ry + rh);
      setText(doc, 9.5, "bold");
      doc.text(k, bx + 1.5, ry + rh / 2 + 1.3);
      setText(doc, 9.5, "bold");
      doc.text(String(val || ""), bx + labelW + (boxW - labelW) / 2, ry + rh / 2 + 1.3, { align: "center" });
      ry += rh;
    });

    // project row
    doc.setLineWidth(0.6);
    doc.rect(L, top + H, R - L, 8);
    doc.setLineWidth(LINE);
    setText(doc, 9.5, "bolditalic");
    doc.text("Project -", L + 1.5, top + H + 5.4);
    setText(doc, 9.5, "bold");
    const proj = doc.splitTextToSize(A.state.val.project || "", R - L - 22)[0] || "";
    doc.text(proj, L + 18, top + H + 5.4);
    return top + H + 8;
  }

  // ------------------------------------------------------------------ page 2: main summary
  function drawMainSummary(doc, A) {
    const L = 15, R = 195;
    const y = drawSheetHeader(doc, A, { L, R, top: 15, title: "MAIN SUMMARY SHEET", sheetNo: 1, boxW: 65 });

    const rows = A.state.bills.map((b) => [b.no, b.name, A.moneyOrDash(A.billTotals(b).cum), ""]);
    while (rows.length < 10) rows.push(["", "", "", ""]);
    const total = A.state.bills.reduce((t, b) => t + A.billTotals(b).cum, 0);

    doc.autoTable({
      startY: y + 6,
      margin: { left: L, right: 210 - R },
      head: [["BILL.NO", "DESCRIPTION", "WORK COMPLETED", "REMARK"]],
      body: rows,
      foot: [["", "TOTAL AMOUNT", A.money(total), ""]],
      theme: "grid",
      styles: { font: FONT, fontSize: 10, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: 1.6, minCellHeight: 6.5 },
      headStyles: { fillColor: [255, 255, 255], textColor: 0, fontStyle: "bold", halign: "center", valign: "middle", minCellHeight: 13 },
      footStyles: { fillColor: [255, 255, 255], textColor: 0, fontStyle: "bold", fontSize: 11.5 },
      columnStyles: {
        0: { cellWidth: 25, halign: "center" },
        1: { cellWidth: 95 },
        2: { cellWidth: 35, halign: "right", fontStyle: "bold" },
        3: { cellWidth: 25 },
      },
      didParseCell: (d) => {
        if (d.section === "foot" && d.column.index === 2) d.cell.styles.halign = "right";
      },
    });

    setText(doc, 9, "normal");
    doc.text("Prepared by:", L, 280);
    doc.text("Contractor's", L, 284.5);
  }

  // ------------------------------------------------------------------ bill sheets
  function drawBill(doc, A, bill) {
    const L = 10, R = 287;
    const headerBottom = 10 + 33 + 8;

    const body = [];
    bill.rows.forEach((r) => {
      if (r.kind === "head") {
        body.push([
          "",
          { content: r.desc, styles: { fontStyle: "bold", halign: "center" } },
          "", "", "", "", "", "", "", "",
        ]);
        return;
      }
      const c = A.rowCalc(r);
      const hasQty = String(r.prev ?? "").trim() !== "" || String(r.cur ?? "").trim() !== "";
      body.push([
        { content: r.no, styles: { fontStyle: "bold", halign: "center" } },
        r.desc,
        { content: r.unit, styles: { halign: "center" } },
        qtyText(r.qty, A),
        r.rate === "" ? "" : A.money(A.num(r.rate)),
        workQty(r.prev, A),
        workQty(r.cur, A),
        hasQty ? (c.cumText || workQty(c.cum, A)) : "",
        hasQty ? A.moneyOrDash(c.amt) : "",
        r.remark,
      ]);
    });
    const total = A.billTotals(bill).cum;

    // autoTable adds pages with doc.addPage(); keep them landscape.
    const origAddPage = doc.addPage;
    doc.addPage = function (f, o) { return origAddPage.call(this, f || "a4", o || "landscape"); };
    doc.addPage("a4", "landscape");

    const C = (content, extra) => Object.assign({ content, styles: { halign: "center", valign: "middle" } }, extra || {});
    doc.autoTable({
      startY: headerBottom,
      margin: { left: L, right: 297 - R, top: headerBottom, bottom: 14 },
      head: [
        [
          C("BOQ\nItem No.", { rowSpan: 3 }),
          C("Description", { rowSpan: 3 }),
          C("Unit", { rowSpan: 3 }),
          C("BOQ Qty.", { rowSpan: 3 }),
          C("Rate", { rowSpan: 3 }),
          C("Work done", { colSpan: 4 }),
          C("Remark", { rowSpan: 3 }),
        ],
        [C("Executed", { colSpan: 3 }), C("Total Amount", { rowSpan: 2 })],
        [C("Previous"), C("This"), C("Cumulative")],
      ],
      body,
      foot: [["", "", "", "", "", "", "", "", A.money(total), ""]],
      showFoot: "lastPage",
      theme: "grid",
      styles: { font: FONT, fontSize: 9, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: 1.3, valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: [255, 255, 255], textColor: 0, fontStyle: "bold", fontSize: 9.5 },
      footStyles: { fillColor: [255, 255, 255], textColor: 0, fontStyle: "bold", halign: "right" },
      columnStyles: {
        0: { cellWidth: 18 },
        1: { cellWidth: 88 },
        2: { cellWidth: 16 },
        3: { cellWidth: 20, halign: "right" },
        4: { cellWidth: 26, halign: "right" },
        5: { cellWidth: 20, halign: "right" },
        6: { cellWidth: 20, halign: "right" },
        7: { cellWidth: 22, halign: "right" },
        8: { cellWidth: 27, halign: "right" },
        9: { cellWidth: 20 },
      },
      didDrawPage: (d) => {
        drawSheetHeader(doc, A, { L, R, top: 10, title: bill.title || "BILL SHEET", sheetNo: d.pageNumber, boxW: 82 });
      },
    });

    doc.addPage = origAddPage;
  }

  // ------------------------------------------------------------------ build
  function build(A) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    doc.setProperties({ title: `${A.state.val.project || "Bill"} - Valuation ${A.state.val.no}`, creator: "BillJ" });

    drawInvoice(doc, A);
    doc.addPage("a4", "portrait");
    drawMainSummary(doc, A);
    A.state.bills.forEach((b) => {
      if (b.rows.some((r) => r.kind === "item" && (r.desc || r.rate))) drawBill(doc, A, b);
    });

    // page x of y
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      const w = doc.internal.pageSize.getWidth();
      const h = doc.internal.pageSize.getHeight();
      setText(doc, 8, "normal", [110, 110, 110]);
      doc.text(`Page ${i} of ${n}`, w - 10, h - 6, { align: "right" });
    }
    return doc;
  }

  // ------------------------------------------------------------------ payment receipt
  function buildReceipt(A) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    const st = A.state;
    const c = st.company;
    const rc = st.receipt;
    const ri = A.receiptInfo();
    const cur = c.currency || "LKR";
    const L = 15, R = 195, W = R - L;
    doc.setProperties({ title: `Payment Receipt ${rc.no}`, creator: "BillJ" });
    doc.setDrawColor(0);
    doc.setLineWidth(LINE);

    // header (same style as the invoice)
    drawImage(doc, A.logoSrc(), 22, 22, 30, 30);
    setText(doc, 13, "bold");
    doc.text(c.name || "", 105, 26, { align: "center" });
    setText(doc, 10.5, "bold");
    const addr = [c.address1, c.address2].filter(Boolean).join(" ").toUpperCase();
    if (addr) doc.text(addr, 105, 31.5, { align: "center" });
    setText(doc, 10, "normal");
    if (c.phone) doc.text("T.P : " + c.phone, 105, 36.5, { align: "center" });
    if (c.email) doc.text("Email: " + c.email, 105, 41.5, { align: "center" });

    setText(doc, 13, "bold");
    doc.text("PAYMENT RECEIPT", 105, 51, { align: "center" });
    const tw = doc.getTextWidth("PAYMENT RECEIPT");
    doc.setLineWidth(0.4);
    doc.line(105 - tw / 2, 52.2, 105 + tw / 2, 52.2);
    doc.setLineWidth(LINE);

    // receipt no / date box
    const bx = 135, bw = 55, rh = 7, by = 57;
    doc.rect(bx, by, bw, rh * 2);
    doc.line(bx, by + rh, bx + bw, by + rh);
    doc.line(bx + 24, by, bx + 24, by + rh * 2);
    setText(doc, 10, "bold");
    doc.text("Receipt No :", bx + 1.5, by + 4.8);
    doc.text("Date :", bx + 1.5, by + rh + 4.8);
    doc.text(String(rc.no || ""), bx + 24 + (bw - 24) / 2, by + 4.8, { align: "center" });
    doc.text(A.fmtDate(rc.date), bx + 24 + (bw - 24) / 2, by + rh + 4.8, { align: "center" });

    // body lines with dotted underline
    let y = by + rh * 2 + 12;
    const lx = 22, vx = 72, vEnd = R - 7;
    function line(label, value, bold) {
      setText(doc, 10.5, "normal");
      doc.text(label, lx, y);
      setText(doc, 10.5, bold ? "bold" : "normal");
      const lines = doc.splitTextToSize(String(value || ""), vEnd - vx - 2);
      lines.forEach((t, i) => {
        doc.text(t, vx + 1, y + i * 7);
        doc.setLineDashPattern([0.5, 0.8], 0);
        doc.line(vx, y + i * 7 + 1.3, vEnd, y + i * 7 + 1.3);
        doc.setLineDashPattern([], 0);
      });
      y += Math.max(1, lines.length) * 7 + 3;
    }

    line("Received with thanks from", ri.from, true);
    if (st.val.project) line("Project", st.val.project);
    line("The sum of", A.amountInWords(ri.amount), true);
    line("Being payment for", ri.forText);
    const method = (rc.method || "") + (rc.ref ? (rc.method === "Cheque" ? " No: " : " - Ref No: ") + rc.ref : "");
    const pay = [method, rc.bank ? "Bank: " + rc.bank : ""].filter(Boolean).join("    ");
    line("Payment method", pay);

    // amount box
    y += 3;
    setText(doc, 9, "bold");
    doc.text("AMOUNT", lx, y);
    doc.setLineWidth(0.6);
    doc.rect(lx, y + 2, 72, 13);
    doc.setLineWidth(LINE);
    setText(doc, 14, "bold");
    doc.text(`${cur} ${A.money(ri.amount)}`, lx + 36, y + 10.6, { align: "center" });

    // invoice / balance
    if (rc.showBalance && ri.invoice > 0) {
      doc.autoTable({
        startY: y + 2,
        margin: { left: 112, right: 210 - (R - 5) },
        body: [
          ["Invoice amount (net payable)", A.money(ri.invoice)],
          ["Amount received", A.money(ri.amount)],
          [{ content: "Balance due", styles: { fontStyle: "bold" } }, { content: A.money(ri.balance), styles: { fontStyle: "bold" } }],
        ],
        theme: "grid",
        styles: { font: FONT, fontSize: 9.5, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: 1.4 },
        columnStyles: { 0: { cellWidth: 46 }, 1: { cellWidth: 32, halign: "right" } },
      });
    }

    // signature
    let sy = Math.max(y + 40, (doc.lastAutoTable && doc.lastAutoTable.finalY || 0) + 26);
    if (st.signature) drawImage(doc, st.signature, 130, sy - 17, 45, 15, "center");
    doc.setLineDashPattern([0.6, 0.8], 0);
    doc.line(125, sy, 185, sy);
    doc.setLineDashPattern([], 0);
    setText(doc, 10, "bold");
    doc.text("Authorized Signature", 155, sy + 5, { align: "center" });
    setText(doc, 9, "normal");
    doc.text("For " + (c.name || ""), 155, sy + 9.5, { align: "center" });

    let bottom = sy + 14;
    if (st.opt.computerNote) {
      setText(doc, 9, "normal");
      doc.text("This is a computer generated document therefore signature is not required.", lx, bottom + 2);
      bottom += 6;
    }

    // outer border around the whole receipt
    doc.setLineWidth(0.6);
    doc.rect(L, 15, W, bottom - 15);
    doc.setLineWidth(LINE);
    return doc;
  }

  window.BillJPdf = { build, buildReceipt };
})();
