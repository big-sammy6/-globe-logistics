'use strict';
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const config = require('../config');
const { countryName } = require('./constants');

// The built-in PDF fonts cover Latin-1 only: drop accents they lack, replace anything else.
const safe = (s) => String(s ?? '').replace(/[^\x20-\x7e\xa0-\xff]/g,
  (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?'));
const amount = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function invoicePdf(shipment, invoice) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.04, 0.12, 0.27);
  const orange = rgb(0.95, 0.45, 0.08);
  const text = (s, x, y, size = 10, f = font, color = navy) => page.drawText(safe(s).slice(0, 95), { x, y, size, font: f, color });
  const right = (s, y, f = font) => text(s, 545 - f.widthOfTextAtSize(safe(s), 10), y, 10, f);

  page.drawRectangle({ x: 0, y: 772, width: 595, height: 70, color: navy });
  text('GLOBE LOGISTICS', 50, 800, 20, bold, rgb(1, 1, 1));
  page.drawRectangle({ x: 0, y: 768, width: 595, height: 4, color: orange });

  const title = shipment.fee_confirmed ? 'INVOICE' : 'ESTIMATE (fee not yet confirmed)';
  text(title, 50, 735, 16, bold);
  text(`Number: ${invoice.number}`, 50, 712);
  text(`Issued: ${new Date(invoice.issued_at).toISOString().slice(0, 10)}`, 50, 697);
  text(`Tracking number: ${shipment.tracking_number}`, 50, 682);
  text(`Payment status: ${invoice.status.toUpperCase()}`, 50, 667, 10, bold);

  const block = (label, p, x) => {
    text(label, x, 630, 11, bold);
    [shipment[`${p}_name`], shipment[`${p}_address`], `${shipment[`${p}_city`]}, ${shipment[`${p}_state`]}`,
      countryName(shipment[`${p}_country`]), shipment[`${p}_phone`]]
      .forEach((line, i) => page.drawText(safe(line).slice(0, 45), { x, y: 613 - i * 14, size: 9, font, color: navy }));
  };
  block('From', 'sender', 50);
  block('To', 'recipient', 320);

  let y = 500;
  text('Description', 50, y, 11, bold);
  right(`Amount (${invoice.currency})`, y, bold);
  y -= 8;
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, color: orange, thickness: 1.5 });
  for (const line of shipment.fee_breakdown) {
    y -= 20;
    text(line.label, 50, y);
    right(amount(line.amount), y);
  }
  y -= 14;
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, color: navy, thickness: 0.5 });
  y -= 20;
  text('Total', 50, y, 12, bold);
  right(`${invoice.currency} ${amount(invoice.amount)}`, y, bold);

  if (config.company.email) text(`Questions: ${config.company.email}`, 50, 60, 9);
  return Buffer.from(await doc.save());
}

module.exports = invoicePdf;
