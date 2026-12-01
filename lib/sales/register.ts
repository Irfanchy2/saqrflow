// Invoice report (sales register): issued tax invoices for all customers or a chosen few, for a month, a year, a date
// range or all time, with amount, VAT, total, what was received, the balance and a payment remark. Used by the
// on-screen report, the print view, the PDF and the Excel export, so all four always show the same rows.
import { daysBetween } from '../time'

export type Period = 'this_month' | 'last_month' | 'month' | 'this_year' | 'last_year' | 'custom' | 'all'
export type PayStatus = 'all' | 'open' | 'unpaid' | 'partial' | 'overdue' | 'paid'
export interface RegisterFilter { period: Period; month?: string; from?: string; to?: string; customers: string[]; status: PayStatus; group: boolean }

const ISO = /^\d{4}-\d{2}-\d{2}$/, UUID = /^[0-9a-f-]{36}$/i
export const PERIODS: [Period, string][] = [['this_month', 'This month'], ['last_month', 'Last month'], ['month', 'A chosen month'], ['this_year', 'This year'], ['last_year', 'Last year'], ['custom', 'Date range'], ['all', 'All time']]
export const STATUSES: [PayStatus, string][] = [['all', 'All invoices'], ['open', 'Not fully paid'], ['unpaid', 'Unpaid (nothing received)'], ['partial', 'Partly paid'], ['overdue', 'Overdue'], ['paid', 'Paid']]

/** Filters from the URL (anything unknown falls back to this month, all customers, all invoices). */
export function registerParams(sp: Record<string, string | undefined>): RegisterFilter {
  const period = (PERIODS.some(([k]) => k === sp.period) ? sp.period : 'this_month') as Period
  const customers = [...new Set((sp.customers ?? '').split(',').map(s => s.trim()).filter(s => UUID.test(s)))].slice(0, 300)
  return {
    period, month: sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : undefined,
    from: sp.from && ISO.test(sp.from) ? sp.from : undefined, to: sp.to && ISO.test(sp.to) ? sp.to : undefined,
    customers, status: (STATUSES.some(([k]) => k === sp.status) ? sp.status : 'all') as PayStatus, group: sp.group === '1',
  }
}
export function registerQuery(f: RegisterFilter) {
  const q = new URLSearchParams({ period: f.period })
  if (f.period === 'month' && f.month) q.set('month', f.month)
  if (f.period === 'custom') { if (f.from) q.set('from', f.from); if (f.to) q.set('to', f.to) }
  if (f.customers.length) q.set('customers', f.customers.join(','))
  if (f.status !== 'all') q.set('status', f.status)
  if (f.group) q.set('group', '1')
  return q.toString()
}

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const dmy = (iso?: string | null) => (iso && ISO.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—')

/** The dates a period covers (business dates, as strings) and how to name it on the report. */
export function resolvePeriod(f: RegisterFilter, today: string): { from?: string; to?: string; label: string } {
  const y = +today.slice(0, 4), m = +today.slice(5, 7)
  const month = (yy: number, mm: number) => ({ from: `${yy}-${String(mm).padStart(2, '0')}-01`, to: `${yy}-${String(mm).padStart(2, '0')}-${lastDay(yy, mm)}`, label: `${MONTHS[mm - 1]} ${yy}` })
  switch (f.period) {
    case 'this_month': return month(y, m)
    case 'last_month': return m === 1 ? month(y - 1, 12) : month(y, m - 1)
    case 'month': { const [yy, mm] = (f.month ?? today.slice(0, 7)).split('-').map(Number); return month(yy, mm) }
    case 'this_year': return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Year ${y}` }
    case 'last_year': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Year ${y - 1}` }
    case 'custom': {
      const [a, b] = f.from && f.to && f.from > f.to ? [f.to, f.from] : [f.from, f.to]
      return { from: a, to: b, label: a || b ? `${a ? dmy(a) : 'Start'} – ${b ? dmy(b) : dmy(today)}` : 'All time' }
    }
    default: return { label: 'All time' }
  }
}

export interface RegisterInvoice { id: string; number: string; issue_date: string; due_date: string | null; customer_id: string | null; customer_name: string | null; lpo_ref: string | null; total: number; vat_amount: number; paid: number; credited: number; balance: number; last_paid: string | null }
export interface RegisterRow { id: string; date: string; number: string; customer: string; customerId: string | null; lpo: string | null; net: number; vat: number; total: number; received: number; balance: number; status: Exclude<PayStatus, 'all' | 'open'>; remark: string; daysOverdue: number }
export interface Totals { count: number; net: number; vat: number; total: number; received: number; balance: number }
export interface Register { rows: RegisterRow[]; totals: Totals; groups: { customer: string; customerId: string | null; rows: RegisterRow[]; totals: Totals }[]; byStatus: Record<'paid' | 'partial' | 'unpaid' | 'overdue', { count: number; balance: number; total: number }> }

const r2 = (n: number) => Math.round(n * 100) / 100
const sum = (rows: RegisterRow[]): Totals => ({ count: rows.length, net: r2(rows.reduce((s, r) => s + r.net, 0)), vat: r2(rows.reduce((s, r) => s + r.vat, 0)), total: r2(rows.reduce((s, r) => s + r.total, 0)), received: r2(rows.reduce((s, r) => s + r.received, 0)), balance: r2(rows.reduce((s, r) => s + r.balance, 0)) })

/** One invoice → a report row with its payment status and remark (pure; unit-tested). */
export function registerRow(i: RegisterInvoice, today: string): RegisterRow {
  const balance = r2(Math.max(0, i.balance)), received = r2(i.total - balance), late = i.due_date && balance > 0.004 && i.due_date < today ? daysBetween(i.due_date, today) : 0
  const status: RegisterRow['status'] = balance <= 0.004 ? 'paid' : late > 0 ? 'overdue' : received > 0.004 ? 'partial' : 'unpaid'
  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const remark = status === 'paid' ? (i.paid <= 0.004 && i.credited > 0 ? 'Credited (credit note)' : `Payment received${i.last_paid ? ` ${dmy(i.last_paid)}` : ''}`)
    : status === 'overdue' ? `Not received · ${late} day${late === 1 ? '' : 's'} overdue${received > 0.004 ? ` (AED ${fmt(received)} received)` : ''}`
    : status === 'partial' ? `Partly received (AED ${fmt(received)})${i.due_date ? ` · due ${dmy(i.due_date)}` : ''}`
    : `Not received${i.due_date ? ` · due ${dmy(i.due_date)}` : ''}`
  return { id: i.id, date: i.issue_date, number: i.number, customer: i.customer_name || 'No customer', customerId: i.customer_id, lpo: i.lpo_ref, net: r2(i.total - i.vat_amount), vat: r2(i.vat_amount), total: r2(i.total), received, balance, status, remark, daysOverdue: late }
}

/** Rows (filtered by payment status), grand totals, per-customer groups and a count per payment status. */
export function buildRegister(invoices: RegisterInvoice[], f: Pick<RegisterFilter, 'status' | 'group'>, today: string): Register {
  const all = invoices.map(i => registerRow(i, today))
  const keep = (r: RegisterRow) => f.status === 'all' || (f.status === 'open' ? r.status !== 'paid' : r.status === f.status)
  const rows = all.filter(keep).sort((a, b) => (f.group ? a.customer.localeCompare(b.customer) : 0) || a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }))
  const map = new Map<string, RegisterRow[]>()
  for (const r of rows) { const k = r.customerId ?? `name:${r.customer.toLowerCase()}`; map.set(k, [...(map.get(k) ?? []), r]) }
  const groups = [...map.values()].map(rs => ({ customer: rs[0].customer, customerId: rs[0].customerId, rows: rs, totals: sum(rs) })).sort((a, b) => a.customer.localeCompare(b.customer))
  const byStatus = { paid: { count: 0, balance: 0, total: 0 }, partial: { count: 0, balance: 0, total: 0 }, unpaid: { count: 0, balance: 0, total: 0 }, overdue: { count: 0, balance: 0, total: 0 } }
  for (const r of rows) { const s = byStatus[r.status]; s.count++; s.balance = r2(s.balance + r.balance); s.total = r2(s.total + r.total) }
  return { rows, totals: sum(rows), groups, byStatus }
}

export const STATUS_LABEL: Record<RegisterRow['status'], string> = { paid: 'Paid', partial: 'Partly paid', unpaid: 'Unpaid', overdue: 'Overdue' }
