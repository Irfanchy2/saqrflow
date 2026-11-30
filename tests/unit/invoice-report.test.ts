import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildRegister, registerParams, registerQuery, registerRow, resolvePeriod, type RegisterInvoice } from '@/lib/sales/register'
import { registerXlsx, renderRegisterPdf } from '@/lib/sales/register-pdf'
import { readXlsx } from '@/lib/xlsx'

const T = '2026-11-30'
const inv = (number: string, customer: string, date: string, total: number, paid: number, due: string | null = null, o: Partial<RegisterInvoice> = {}): RegisterInvoice =>
  ({ id: number, number, issue_date: date, due_date: due, customer_id: customer, customer_name: customer, lpo_ref: null, total, vat_amount: Math.round(total / 21 * 100) / 100, paid, credited: 0, balance: total - paid, last_paid: paid ? '2026-11-20' : null, ...o })

describe('invoice report: filters', () => {
  it('periods resolve to dates (and a label)', () => {
    const p = (o: object) => resolvePeriod({ ...registerParams({}), ...o }, T)
    expect(p({})).toEqual({ from: '2026-11-01', to: '2026-11-30', label: 'November 2026' })
    expect(p({ period: 'last_month' })).toMatchObject({ from: '2026-10-01', to: '2026-10-31' })
    expect(resolvePeriod({ ...registerParams({ period: 'last_month' }) }, '2026-01-15')).toMatchObject({ from: '2025-12-01', to: '2025-12-31', label: 'December 2025' })
    expect(p({ period: 'month', month: '2024-02' })).toMatchObject({ from: '2024-02-01', to: '2024-02-29' })
    expect(p({ period: 'this_year' })).toMatchObject({ from: '2026-01-01', to: '2026-12-31' })
    expect(p({ period: 'custom', from: '2026-05-31', to: '2026-05-01' })).toMatchObject({ from: '2026-05-01', to: '2026-05-31' })
    expect(p({ period: 'all' })).toEqual({ label: 'All time' })
  })
  it('the URL keeps customers, status and grouping (unknown values ignored)', () => {
    const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
    const f = registerParams({ period: 'month', month: '2026-10', customers: `${id},bad,${id}`, status: 'overdue', group: '1' })
    expect(f).toMatchObject({ period: 'month', month: '2026-10', customers: [id], status: 'overdue', group: true })
    expect(registerParams(Object.fromEntries(new URLSearchParams(registerQuery(f))))).toEqual(f)
    expect(registerParams({ period: 'x', status: 'y' })).toMatchObject({ period: 'this_month', status: 'all', customers: [] })
  })
})

describe('invoice report: rows', () => {
  it('payment status and remark', () => {
    expect(registerRow(inv('A', 'C', '2026-11-01', 1050, 1050), T)).toMatchObject({ status: 'paid', received: 1050, balance: 0, net: 1000, vat: 50, remark: 'Payment received 20.11.2026' })
    expect(registerRow(inv('B', 'C', '2026-11-01', 1050, 500, '2026-12-01'), T)).toMatchObject({ status: 'partial', received: 500, balance: 550 })
    expect(registerRow(inv('C', 'C', '2026-11-01', 1050, 0, '2026-12-01'), T)).toMatchObject({ status: 'unpaid', remark: 'Not received · due 01.12.2026' })
    expect(registerRow(inv('D', 'C', '2026-10-01', 1050, 0, '2026-10-31'), T)).toMatchObject({ status: 'overdue', daysOverdue: 30, remark: 'Not received · 30 days overdue' })
    expect(registerRow(inv('E', 'C', '2026-10-01', 1050, 0, null, { credited: 1050, balance: 0 }), T)).toMatchObject({ status: 'paid', remark: 'Credited (credit note)' })
  })
  it('totals, status filter and per-customer groups', () => {
    const list = [inv('2', 'Zeta', '2026-11-05', 2100, 0, '2026-12-05'), inv('1', 'Alpha', '2026-11-02', 1050, 1050), inv('3', 'Alpha', '2026-11-03', 3150, 1000, '2026-11-10')]
    const all = buildRegister(list, { status: 'all', group: false }, T)
    expect(all.rows.map(r => r.number)).toEqual(['1', '3', '2'])
    expect(all.totals).toMatchObject({ count: 3, total: 6300, received: 2050, balance: 4250 })
    expect(buildRegister(list, { status: 'open', group: false }, T).rows.map(r => r.number)).toEqual(['3', '2'])
    expect(buildRegister(list, { status: 'paid', group: false }, T).totals.total).toBe(1050)
    const g = buildRegister(list, { status: 'all', group: true }, T)
    expect(g.groups.map(x => [x.customer, x.totals.total])).toEqual([['Alpha', 4200], ['Zeta', 2100]])
    expect(g.byStatus).toMatchObject({ paid: { count: 1 }, overdue: { count: 1, balance: 2150 }, unpaid: { count: 1 } })
  })
  it('PDF and Excel carry the same rows and totals', async () => {
    const r = buildRegister([inv('INV-9', 'Gulf Technical Safety Training Centre-GTSC', '2026-11-02', 10500, 4000, '2026-11-10'), inv('INV-10', 'Falcon Towers LLC', '2026-11-04', 2100, 2100)], { status: 'all', group: true }, T)
    const meta = { companyName: 'Al Saqr', periodLabel: 'November 2026', customersLabel: 'All customers', statusLabel: 'All invoices', today: T }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-')), f = path.join(dir, 'r.pdf')
    fs.writeFileSync(f, await renderRegisterPdf(r, meta, true))
    const txt = execFileSync('pdftotext', ['-layout', f, '-']).toString()
    for (const s of ['INVOICE REPORT', 'November 2026', 'INV-9', 'INV-10', '12,600.00', '6,500.00', 'Overdue', 'GRAND TOTAL']) expect(txt).toContain(s)
    const grid = readXlsx(registerXlsx(r, meta, true))
    expect(grid[0].slice(0, 4)).toEqual(['SR', 'Date', 'Invoice No.', 'Customer'])
    expect(grid.some(x => x[2] === 'INV-9' && Number(x[7]) === 10500 && Number(x[9]) === 6500 && x[10] === 'Overdue')).toBe(true)
    expect(grid.some(x => x[2] === 'TOTAL' && Number(x[7]) === 12600)).toBe(true)
  })
})
