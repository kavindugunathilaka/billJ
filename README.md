# BillJ – Bill Generator

A simple web page for making bills. Fill in the fields, click **Generate PDF**, and the bill downloads as a PDF file.

## Features

- Business details (name, phone, address, email, currency), saved on the computer so you don't retype them
- Auto bill number (`INV-0001`, `INV-0002`, …) and today's date filled in
- Customer details
- Any number of items (description, quantity, unit price), with amounts worked out as you type
- Discount % and tax/VAT %
- Notes
- Checks required fields (marked `*`) before making the PDF
- A4 PDF saved as `<bill number>.pdf`

## How to use

Open `index.html` in a browser (Chrome, Edge or Firefox). An internet connection is needed the first time, because the PDF libraries ([jsPDF](https://github.com/parallax/jsPDF) and jsPDF-AutoTable) load from a CDN.

Or run a local server from this folder:

```powershell
python -m http.server 5173
```

and open http://localhost:5173.

It can also be hosted for free with GitHub Pages (Settings → Pages → deploy from the `main` branch).

## Files

- `index.html` – the form
- `style.css` – styling
- `app.js` – calculations, validation and PDF generation
