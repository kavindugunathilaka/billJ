# BillJ – Valuation Bill Generator

A web page for making USK Construction valuation bills. Fill in the screen and click **Generate PDF**. You get one PDF in the same layout as the Excel bill:

1. **Invoice**: company header, valuation details, the A–R summary (Previous / Current / Cumulative), amount in words, signature
2. **Main Summary Sheet**: one line per bill, with the total amount
3. **Bill Sheets** (landscape): one per bill, in BOQ layout (Item No, Description, Unit, BOQ Qty, Rate, Previous / This / Cumulative, Total Amount, Remark). The header repeats on every page.

It also makes a **Payment Receipt** PDF (one page) for when the client pays. The receipt shows the receipt no, date, who paid, the project, the amount in figures and words, what the payment is for, and the payment method (cash, cheque, bank transfer, online, with cheque/ref no and bank). It can also show the invoice amount, the amount received and the balance due.

## How it works

| Section | What you enter |
|---|---|
| Company | Name, address, phone, email, Format No, currency, logo (USK logo by default) |
| Valuation details | Valuation No, date, work done up to, project, client, contract values, dates, VAT % |
| Bills (BOQ) | One or more bills. Each has headings (e.g. "Quote 1") and items. **Work done** bills go to line A of the invoice, **Extra work / variation** bills to line B. |
| Invoice summary | Materials at site, price variation, advance recovery, previous payments, other deductions, discount %, retention % |
| Signature | Optional signature image (kept only in this browser), used on the invoice and the receipt |
| Payment receipt | Receipt No, date, received from (blank = client), amount, payment method, cheque/ref no, bank, "being payment for" (blank = valuation no and project). **Use invoice net payable amount** copies line R of the invoice. |

- **Previous / This** take a quantity (`165`) or a percent of the BOQ qty (`100%`).
- Amount = (Previous + This) × Rate. Cumulative = Previous + This.
- Invoice: C = A + B, E = C − discount, G = E + materials, J = G + price variation, P = J − deductions, R = P + VAT.

## Buttons

- **Import bill from Excel**: reads a bill sheet from an existing `.xlsx` (columns A Item No, B Description, C Unit, D BOQ Qty, E Rate, F Previous, G This, J Remark). Run it once per sheet, e.g. "Bill-01 Civil Work" and "EX Wo Summery". Where the sheet's Total Amount doesn't equal (Previous + This) × Rate, the import changes "This" so the total matches the sheet and lists those rows.
- **Save as file / Open file**: saves the whole project as a `.json` file you can open again later or on another computer.
- **Generate Invoice PDF**: invoice, main summary and bill sheets.
- **Generate Receipt PDF**: the payment receipt.
- **Start next valuation**: moves every "This" quantity into "Previous", moves current summary amounts into "Previous", adds 1 to the valuation number and the receipt number (`R-007` → `R-008`), and clears the receipt amount.
- **New project**: clears everything except the company details.

Your work is also saved automatically in the browser.

## Running it

Open `index.html` in Chrome, Edge or Firefox. You need internet, because the PDF and Excel libraries ([jsPDF](https://github.com/parallax/jsPDF), jsPDF-AutoTable, [SheetJS](https://sheetjs.com)) load from a CDN.

Or serve the folder:

```powershell
python -m http.server 5173
```

and open http://localhost:5173.

## Files

- `index.html`: the form
- `style.css`: styling
- `app.js`: data, calculations, autosave, Excel import, next valuation
- `pdf.js`: PDF layout (invoice, main summary, bill sheets, payment receipt)
- `assets/logo.jpg`, `assets/logo.js`: default company logo

PDF text uses the built-in Times font, so it supports English text only (no Sinhala or Tamil).
