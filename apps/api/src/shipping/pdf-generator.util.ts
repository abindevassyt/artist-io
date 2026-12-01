/**
 * Deterministic, zero-dependency PDF 1.4 generator for fine-art Certificates of Authenticity,
 * Tax Invoices, and Insured Shipping Labels.
 */

function escapePdfText(input: string): string {
  // Keep printable ASCII for Helvetica Type1 encoding, escaping (), \
  const ascii = input.replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  spacingAfter?: number;
}

function renderSinglePagePdf(lines: PdfLine[]): Buffer {
  const ops: string[] = ['BT'];
  let y = 760;

  for (const line of lines) {
    const fontSize = line.size ?? 11;
    const fontRef = line.bold ? '/F2' : '/F1';
    const spacing = line.spacingAfter ?? Math.round(fontSize * 1.55);

    if (y < 55) break;

    ops.push(`${fontRef} ${fontSize} Tf`);
    ops.push(`1 0 0 1 54 ${y} Tm`);
    ops.push(`(${escapePdfText(line.text)}) Tj`);
    y -= spacing;
  }

  ops.push('ET');
  const streamContent = ops.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let currentOffset = Buffer.byteLength(header, 'utf8');

  const bodyParts: string[] = [header];
  for (const obj of objects) {
    offsets.push(currentOffset);
    bodyParts.push(obj);
    currentOffset += Buffer.byteLength(obj, 'utf8');
  }

  const xrefStart = currentOffset;
  const xrefLines: string[] = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i <= objects.length; i++) {
    const off = String(offsets[i] ?? 0).padStart(10, '0');
    xrefLines.push(`${off} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  bodyParts.push(...xrefLines, trailer);

  return Buffer.from(bodyParts.join(''), 'utf8');
}

export interface CertificateOfAuthenticityInput {
  certificateSerial: string;
  orderNumber: string;
  issuedAt: string;
  buyerName: string;
  items: Array<{
    title: string;
    artistName: string;
    medium: string;
    dimensionsCm: string;
    yearCreated: number | null;
    editionInfo: string | null;
    provenanceNote: string | null;
  }>;
}

export function buildCertificateOfAuthenticityPdf(input: CertificateOfAuthenticityInput): Buffer {
  const lines: PdfLine[] = [
    { text: 'ATELIER LEDGER - FINE ART GALLERY', size: 10, bold: true, spacingAfter: 18 },
    { text: 'CERTIFICATE OF AUTHENTICITY', size: 20, bold: true, spacingAfter: 24 },
    { text: `Certificate Serial: ${input.certificateSerial}`, size: 11, bold: true },
    { text: `Order Reference: ${input.orderNumber}`, size: 11 },
    { text: `Issued Date: ${input.issuedAt}`, size: 11 },
    { text: `Registered Collector: ${input.buyerName}`, size: 11, spacingAfter: 24 },
    { text: 'VERIFIED ORIGINAL ARTWORK(S)', size: 13, bold: true, spacingAfter: 16 },
  ];

  for (const item of input.items) {
    lines.push({ text: `Title: ${item.title}`, size: 12, bold: true });
    lines.push({ text: `Artist: ${item.artistName}`, size: 11 });
    lines.push({ text: `Medium: ${item.medium} | Dimensions: ${item.dimensionsCm}`, size: 11 });
    if (item.yearCreated) {
      lines.push({ text: `Year Created: ${item.yearCreated}`, size: 11 });
    }
    if (item.editionInfo) {
      lines.push({ text: `Edition: ${item.editionInfo}`, size: 11 });
    }
    if (item.provenanceNote) {
      lines.push({ text: `Provenance: ${item.provenanceNote}`, size: 10 });
    }
    lines.push({
      text: '------------------------------------------------------------',
      spacingAfter: 14,
    });
  }

  lines.push({
    text: 'This document certifies that the artwork listed above is an authentic work',
    size: 10,
  });
  lines.push({
    text: 'registered by the verified artist and authenticated via Atelier Ledger.',
    size: 10,
    spacingAfter: 20,
  });
  lines.push({
    text: 'Authorized Platform Seal: ATELIER-LEDGER-COA-VERIFIED',
    size: 10,
    bold: true,
  });

  return renderSinglePagePdf(lines);
}

export interface FineArtInvoiceInput {
  invoiceNumber: string;
  orderNumber: string;
  issuedAt: string;
  buyerName: string;
  buyerEmail: string;
  currency: string;
  subtotalAmount: number;
  shippingAmount: number;
  totalAmount: number;
  paymentStatus: string;
  items: Array<{
    title: string;
    artistName: string;
    unitPrice: number;
    framingCratingFee: number;
  }>;
}

export function buildFineArtInvoicePdf(input: FineArtInvoiceInput): Buffer {
  const lines: PdfLine[] = [
    { text: 'ATELIER LEDGER - TAX INVOICE', size: 18, bold: true, spacingAfter: 22 },
    { text: `Invoice Number: ${input.invoiceNumber}`, size: 11, bold: true },
    { text: `Order Number: ${input.orderNumber}`, size: 11 },
    { text: `Issued Date: ${input.issuedAt}`, size: 11 },
    { text: `Billed To: ${input.buyerName} (${input.buyerEmail})`, size: 11 },
    { text: `Payment Status: ${input.paymentStatus}`, size: 11, spacingAfter: 20 },
    { text: 'LINE ITEMS', size: 13, bold: true, spacingAfter: 14 },
  ];

  for (const item of input.items) {
    lines.push({
      text: `${item.title} (Artist: ${item.artistName})`,
      size: 11,
      bold: true,
    });
    lines.push({
      text: `  Artwork Price: ${input.currency} ${item.unitPrice.toFixed(2)} | Framing/Crating: ${input.currency} ${item.framingCratingFee.toFixed(2)}`,
      size: 10,
      spacingAfter: 14,
    });
  }

  lines.push({
    text: '------------------------------------------------------------',
    spacingAfter: 12,
  });
  lines.push({ text: `Subtotal: ${input.currency} ${input.subtotalAmount.toFixed(2)}`, size: 11 });
  lines.push({
    text: `Insured Fine-Art Shipping: ${input.currency} ${input.shippingAmount.toFixed(2)}`,
    size: 11,
  });
  lines.push({
    text: `TOTAL PAID: ${input.currency} ${input.totalAmount.toFixed(2)}`,
    size: 13,
    bold: true,
    spacingAfter: 20,
  });
  lines.push({ text: 'Thank you for collecting with Atelier Ledger.', size: 10 });

  return renderSinglePagePdf(lines);
}

export interface ShippingLabelInput {
  shipmentId: string;
  orderNumber: string;
  carrier: string;
  serviceLevel: string;
  trackingNumber: string;
  insuredValue: number;
  currency: string;
  recipientName: string;
  recipientAddress: string;
  artworkTitles: string[];
}

export function buildInsuredShippingLabelPdf(input: ShippingLabelInput): Buffer {
  const lines: PdfLine[] = [
    { text: 'INSURED FINE-ART SHIPPING LABEL', size: 18, bold: true, spacingAfter: 18 },
    { text: `CARRIER: ${input.carrier} (${input.serviceLevel})`, size: 13, bold: true },
    { text: `TRACKING #: ${input.trackingNumber}`, size: 14, bold: true, spacingAfter: 18 },
    { text: `Order Reference: ${input.orderNumber}`, size: 11 },
    { text: `Shipment ID: ${input.shipmentId}`, size: 10 },
    {
      text: `DECLARED INSURED VALUE: ${input.currency} ${input.insuredValue.toFixed(2)}`,
      size: 12,
      bold: true,
      spacingAfter: 18,
    },
    { text: 'SHIP TO:', size: 12, bold: true },
    { text: input.recipientName, size: 11, bold: true },
    { text: input.recipientAddress, size: 11, spacingAfter: 18 },
    { text: 'CONTENTS (FRAGILE - FINE ART - DO NOT BEND):', size: 11, bold: true },
    ...input.artworkTitles.map((t) => ({ text: `- ${t}`, size: 10 })),
  ];

  return renderSinglePagePdf(lines);
}
