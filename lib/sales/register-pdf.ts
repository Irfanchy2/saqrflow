import 'server-only'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { fmtMoney } from './money'
import { STATUS_LABEL, dmy, type Register, type RegisterRow, type Totals } from './register'
import { writeXlsx } from '../xlsx'

export interface RegisterMeta { companyName: string; companyTrn?: string | null; periodLabel: string; customersLabel: string; statusLabel: string; today: string }

/** Invoice report as an A4 landscape PDF: one row per invoice, totals, per-customer subtotals when grouped, summary. */
export async function renderRegisterPdf(r: Register, m: RegisterMeta, grouped: boolean): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Invoice report: ${m.periodLabel}`); pdf.setCreator('Averiqo'); pdf.setProducer('Averiqo')
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const W = 841.89, H = 595.28, M = 26, CW = W - 2 * M, black = rgb(0, 0, 0), grey = rgb(0.4, 0.4, 0.4), head = rgb(0.93, 0.92, 0.89), sub = rgb(0.97, 0.96, 0.94)
  const safe = (f: PDFFont, s: string) => [...(s ?? '')].map(ch => { try { f.encodeText(ch); return ch } catch { return '?' } }).join('')
  const fit = (f: PDFFont, s: string, size: number, w: number) => { let t = safe(f, s); while (t && f.widthOfTextAtSize(t, size) > w) t = t.slice(0, -2) + '…'; return t }
  let page: PDFPage = pdf.addPage([W, H]), y = H - M
  const text = (s: string, x: number, yy: number, size = 8, f: PDFFont = font, color = black) => page.drawText(safe(f, s), { x, y: yy, size, font: f, color })
  const right = (s: string, xr: number, yy: number, size = 8, f: PDFFont = font) => text(s, xr - f.widthOfTextAtSize(safe(f, s), size), yy, size, f)
  const cols = [{ h: 'SR', w: 24 }, { h: 'Date', w: 52 }, { h: 'Invoice No.', w: 78 }, { h: 'Customer', w: 138 }, { h: 'LPO / Ref.', w: 56 }, { h: 'Amount', w: 66, n: true }, { h: 'VAT', w: 54, n: true }, { h: 'Total incl. VAT', w: 72, n: true }, { h: 'Received', w: 66, n: true }, { h: 'Balance', w: 66, n: true }, { h: 'Remark', w: 0 }]
  cols[cols.length - 1].w = CW - cols.reduce((s, c) => s + c.w, 0)
  const header = (first: boolean) => {
    if (first) {
      text(m.companyName, M, y - 12, 13, bold); if (m.companyTrn) right(`TRN: ${m.companyTrn}`, W - M, y - 12, 9, bold)
      y -= 30; text('INVOICE REPORT', M, y, 12, bold)
      right(`Printed ${dmy(m.today)}`, W - M, y, 8.5)
      y -= 14; text(`Period: ${m.periodLabel}   ·   Customers: ${m.customersLabel}   ·   Invoices: ${m.statusLabel}`, M, y, 8.5, font, grey); y -= 12
    }
    let x = M
    page.drawRectangle({ x: M, y: y - 16, width: CW, height: 16, color: head })
    for (const c of cols) { const t = fit(bold, c.h, 7.5, c.w - 6); c.n ? right(t, x + c.w - 3, y - 11, 7.5, bold) : text(t, x + 3, y - 11, 7.5, bold); x += c.w }
    y -= 16
  }
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M; header(false) }
  const wrap = (f: PDFFont, str: string, size: number, w: number, max = 3) => {
    const out: string[] = []; let cur = ''
    for (const word of safe(f, str).split(/\s+/)) { const t = cur ? `${cur} ${word}` : word; if (f.widthOfTextAtSize(t, size) <= w) cur = t; else { if (cur) out.push(cur); cur = word } }
    if (cur) out.push(cur)
    return out.length > max ? [...out.slice(0, max - 1), fit(f, out.slice(max - 1).join(' '), size, w)] : out.map(l => fit(f, l, size, w))
  }
  const WRAP = new Set([3, cols.length - 1])   // customer and remark wrap onto more lines; the rest stay on one
  const line = (vals: (string | number)[], o: { bold?: boolean; fill?: ReturnType<typeof rgb> } = {}) => {
    const f = o.bold ? bold : font
    const cells = vals.map((v, i) => (typeof v === 'number' ? [fmtMoney(v)] : v === '' || v === undefined ? [] : WRAP.has(i) ? wrap(f, String(v), 7.5, cols[i].w - 6) : [fit(f, String(v), 7.5, cols[i].w - 6)]))
    const h = Math.max(14, Math.max(...cells.map(c => c.length)) * 9 + 5)
    if (y - h < M + 14) newPage()
    if (o.fill) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: o.fill })
    let x = M
    cols.forEach((c, i) => { cells[i].forEach((t, j) => (c.n ? right(t, x + c.w - 3, y - 10 - j * 9, 7.5, f) : text(t, x + 3, y - 10 - j * 9, 7.5, f))); x += c.w })
    page.drawLine({ start: { x: M, y: y - h }, end: { x: M + CW, y: y - h }, thickness: 0.3, color: rgb(0.8, 0.8, 0.8) })
    y -= h
  }
  const rowVals = (r: RegisterRow, k: number) => [String(k + 1), dmy(r.date), r.number, r.customer, r.lpo ?? '', r.net, r.vat, r.total, r.received || '', r.balance || '', `${STATUS_LABEL[r.status].toUpperCase()}: ${r.remark}`]
  const totalVals = (label: string, t: Totals) => ['', '', label, `${t.count} invoice${t.count === 1 ? '' : 's'}`, '', t.net, t.vat, t.total, t.received, t.balance, '']
  header(true)
  if (!r.rows.length) { y -= 20; text('No invoices for this selection.', M, y, 10, bold) }
  else if (grouped) {
    let k = 0
    for (const g of r.groups) { for (const row of g.rows) line(rowVals(row, k++)); line(totalVals(`Subtotal`, g.totals), { bold: true, fill: sub }) }
    line(totalVals('GRAND TOTAL', r.totals), { bold: true, fill: head })
  } else { r.rows.forEach((row, k) => line(rowVals(row, k))); line(totalVals('TOTAL', r.totals), { bold: true, fill: head }) }
  // summary
  if (r.rows.length) {
    if (y - 70 < M) { page = pdf.addPage([W, H]); y = H - M }
    y -= 16
    const boxes: [string, string][] = [['Invoiced (incl. VAT)', `AED ${fmtMoney(r.totals.total)}`], ['Amount excl. VAT', `AED ${fmtMoney(r.totals.net)}`], ['VAT', `AED ${fmtMoney(r.totals.vat)}`], ['Received', `AED ${fmtMoney(r.totals.received)}`], ['Not yet received', `AED ${fmtMoney(r.totals.balance)}`]]
    const bw = CW / boxes.length
    boxes.forEach(([k, v], i) => { const x = M + i * bw; page.drawRectangle({ x: x + 2, y: y - 36, width: bw - 4, height: 36, color: head }); text(k, x + 10, y - 13, 8, font, grey); text(v, x + 10, y - 28, 10.5, bold) })
    y -= 50
    const s = r.byStatus
    text(`Paid: ${s.paid.count}   ·   Partly paid: ${s.partial.count} (AED ${fmtMoney(s.partial.balance)} open)   ·   Unpaid: ${s.unpaid.count} (AED ${fmtMoney(s.unpaid.balance)})   ·   Overdue: ${s.overdue.count} (AED ${fmtMoney(s.overdue.balance)})`, M, y, 8.5)
  }
  const pages = pdf.getPages()
  pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}  ·  This is a computer-generated report.`, { x: M, y: 12, size: 7, font, color: grey }))
  return pdf.save()
}

/** The same report as an Excel sheet (numbers stay numbers; one row per invoice, subtotals when grouped, totals). */
export function registerXlsx(r: Register, m: RegisterMeta, grouped: boolean): Uint8Array {
  const headers = ['SR', 'Date', 'Invoice No.', 'Customer', 'LPO / Ref.', 'Amount excl. VAT', 'VAT', 'Total incl. VAT', 'Received', 'Balance', 'Status', 'Remark']
  const row = (x: RegisterRow, k: number) => [k + 1, dmy(x.date), x.number, x.customer, x.lpo ?? '', x.net, x.vat, x.total, x.received, x.balance, STATUS_LABEL[x.status], x.remark]
  const tot = (label: string, t: Totals) => ['', '', label, `${t.count} invoices`, '', t.net, t.vat, t.total, t.received, t.balance, '', '']
  const rows: unknown[][] = []
  if (grouped) { let k = 0; for (const g of r.groups) { for (const x of g.rows) rows.push(row(x, k++)); rows.push(tot(`Subtotal: ${g.customer}`, g.totals)) } }
  else r.rows.forEach((x, k) => rows.push(row(x, k)))
  rows.push(tot('TOTAL', r.totals), [], [`${m.companyName} · Invoice report · ${m.periodLabel} · Customers: ${m.customersLabel} · ${m.statusLabel} · exported ${dmy(m.today)}`])
  return writeXlsx('Invoice report', headers, rows)
}
