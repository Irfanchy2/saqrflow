// Invoice report (all customers or several, any period, paid / unpaid; screen, print, PDF, Excel) and the optional
// revision when a sent quotation is edited. Real Next build + PostgREST.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import pg from 'pg'
import { execFileSync } from 'node:child_process'

const BASE = process.env.E2E_BASE
const OUT = 'tests/e2e/shots/invoice-report'; fs.mkdirSync(OUT, { recursive: true })
const results = []
const ok = (cond, msg) => { results.push([!!cond, msg]); console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`) }
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
const exe = fs.readdirSync('/opt/pw-browsers').filter(d => d.startsWith('chromium-')).map(d => `/opt/pw-browsers/${d}/chrome-linux/chrome`).find(p => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: exe })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage()
const jsErrors = []; const watch = pg_ => { pg_.on('pageerror', e => jsErrors.push(`${pg_.url()}: ${e.message}`)); return pg_ }; watch(p)
const settle = async (pg_ = p, ms = 400) => { await pg_.waitForLoadState('networkidle').catch(() => {}); await pg_.waitForTimeout(ms) }
const waitFor = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn().catch(() => null); if (v) return v; await new Promise(r => setTimeout(r, 300)) } return null }
const today = (() => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10))()
const ym = today.slice(0, 7), monthDay = d => `${ym}-${String(d).padStart(2, '0')}`
const prev = (() => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` })()
const EMAIL = `rep-${Date.now()}@alsaqr.test`
const body = () => p.locator('main').innerText()

try {
  console.log('\n[0] Setup: three customers, invoices this month and last month, paid / part paid / unpaid')
  await p.goto(`${BASE}/signup`); await p.getByLabel('Work email').fill(EMAIL); await p.getByLabel('Password').fill('correct-horse-battery'); await p.getByRole('button', { name: 'Create account' }).click()
  await p.waitForURL('**/onboarding'); await p.getByLabel('Company name').fill('Al Saqr Report Test'); await p.getByLabel('Your full name').fill('Rep Owner'); await p.getByRole('button', { name: 'Create company' }).click(); await p.waitForURL(`${BASE}/`)
  const co = (await one(`select p.company_id from profiles p join auth.users u on u.id=p.id where u.email=$1`, [EMAIL])).company_id
  const cust = async n => (await one(`insert into customers(company_id,name) values ($1,$2) returning id`, [co, n])).id
  const gtsc = await cust('Gulf Technical Safety Training Centre-GTSC'), falcon = await cust('Falcon Towers LLC'), marina = await cust('Marina Steel Works')
  const inv = async (number, cid, name, total, issue, due) => {
    const id = (await one(`insert into invoices(company_id,doc_type,number,customer_id,customer_name,total,vat_amount,subtotal,status,issue_date,due_date) values ($1,'invoice',$2,$3,$4,$5,$6,$7,'sent',$8,$9) returning id`, [co, number, cid, name, total, Math.round(total / 21 * 100) / 100, Math.round(total / 1.05 * 100) / 100, issue, due])).id
    await db.query(`insert into invoice_items(company_id,invoice_id,position,description,quantity,unit_price) values ($1,$2,1,'Steel works',1,$3)`, [co, id, Math.round(total / 1.05 * 100) / 100])
    return id
  }
  const a = await inv('INV-R1', gtsc, 'Gulf Technical Safety Training Centre-GTSC', 10500, monthDay(1), monthDay(1))
  const b = await inv('INV-R2', falcon, 'Falcon Towers LLC', 2100, monthDay(2), `${Number(ym.slice(0, 4)) + 1}-01-31`)
  await inv('INV-R3', marina, 'Marina Steel Works', 4200, monthDay(3), `${Number(ym.slice(0, 4)) + 1}-01-31`)
  await inv('INV-R0', gtsc, 'Gulf Technical Safety Training Centre-GTSC', 1050, `${prev}-15`, `${prev}-20`)
  await db.query(`insert into invoices(company_id,doc_type,number,customer_id,customer_name,total,status,issue_date) values ($1,'invoice','INV-DRAFT',$2,'Falcon Towers LLC',999,'draft',$3)`, [co, falcon, monthDay(1)])
  await db.query(`insert into payments(company_id,invoice_id,amount,paid_on,method) values ($1,$2,10500,$3,'bank_transfer'),($1,$4,1000,$3,'cash')`, [co, a, monthDay(1), b])
  ok((await one(`select status from invoices where id=$1`, [a])).status === 'paid', 'seeded: R1 paid, R2 part paid, R3 unpaid (this month), R0 overdue (last month), plus a draft')

  console.log('\n[1] Report from Sales & invoices: this month, all customers')
  await p.goto(`${BASE}/invoices`); await settle()
  await p.getByRole('link', { name: 'Invoice report' }).click(); await p.waitForURL('**/invoices/report'); await settle()
  let txt = await body()
  ok(['INV-R1', 'INV-R2', 'INV-R3'].every(n => txt.includes(n)) && !txt.includes('INV-R0') && !txt.includes('INV-DRAFT'), 'this month, all customers, issued invoices only (no draft, no last month)')
  const tot = await p.locator('[data-report-total]').innerText()
  ok(tot.includes('16,800.00') && tot.includes('800.00') && tot.includes('11,500.00') && tot.includes('5,300.00'), 'totals: 16,800 incl. VAT, VAT 800, received 11,500, balance 5,300')
  const rows = await p.locator('[data-report-rows] tr').allInnerTexts()
  ok(rows.some(r => r.includes('INV-R1') && r.includes('Paid')) && rows.some(r => r.includes('INV-R2') && r.includes('Partly paid')) && rows.some(r => r.includes('INV-R3') && r.includes('Unpaid')), 'remark per invoice: Paid / Partly paid / Unpaid')
  await p.screenshot({ path: `${OUT}/report.png`, fullPage: true })

  console.log('\n[2] Several customers, other periods, status')
  await p.getByRole('button', { name: 'Choose customers' }).click()
  for (const n of ['Gulf', 'Falcon']) { await p.getByRole('searchbox', { name: 'Search customers' }).fill(n); await p.getByRole('listbox', { name: 'Customers' }).getByRole('checkbox').first().check() }
  await p.locator('[data-period]').selectOption('this_year'); await p.getByRole('button', { name: 'Show report' }).click(); await settle(p, 700)
  txt = await body()
  ok(['INV-R0', 'INV-R1', 'INV-R2'].every(n => txt.includes(n)) && !txt.includes('INV-R3'), 'two customers chosen (GTSC + Falcon), this year: their invoices only')
  ok(new URL(p.url()).searchParams.get('customers')?.split(',').length === 2, 'the choice is in the link (can be bookmarked / shared)')
  await p.locator('[data-status]').selectOption('open'); await p.getByRole('button', { name: 'Show report' }).click(); await settle(p, 700)
  txt = await body(); ok(txt.includes('INV-R0') && txt.includes('INV-R2') && !txt.includes('INV-R1'), '“Not fully paid”: hides the paid invoice')
  ok((await p.locator('[data-report-rows]').innerText()).includes('overdue'), 'overdue invoice says how many days overdue')
  await p.locator('[data-period]').selectOption('month'); await p.locator('input[name="month"]').fill(prev); await p.locator('[data-status]').selectOption('all'); await p.getByRole('button', { name: 'Show report' }).click(); await settle(p, 700)
  txt = await body(); ok(txt.includes('INV-R0') && !txt.includes('INV-R1'), 'a chosen month: only that month')
  await p.getByRole('button', { name: 'All customers' }).click(); await p.locator('[data-period]').selectOption('all'); await p.locator('input[name="group"]').check(); await p.getByRole('button', { name: 'Show report' }).click(); await settle(p, 700)
  txt = await body(); ok(txt.includes('Subtotal: Falcon Towers LLC') && txt.includes('Subtotal: Gulf Technical Safety Training Centre-GTSC') && txt.includes('Subtotal: Marina Steel Works'), 'all time, grouped: a subtotal per customer (all customers’ statement in one)')

  console.log('\n[3] PDF, Excel, print')
  const qs = new URL(p.url()).search.slice(1)
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: 'PDF', exact: true }).click()])
  const pf = `${OUT}/report.pdf`; await dl.saveAs(pf)
  const pt = execFileSync('pdftotext', ['-layout', pf, '-']).toString()
  ok(/^Invoice_report_All_time\.pdf$/.test(dl.suggestedFilename()) && pt.includes('INVOICE REPORT') && ['INV-R0', 'INV-R1', 'INV-R2', 'INV-R3', '17,850.00', 'GRAND TOTAL'].every(s => pt.includes(s)), `PDF: every invoice, grand total 17,850.00 (${dl.suggestedFilename()})`)
  ok(!/Steel works/.test(pt), 'no item descriptions on the report (date, invoice, amount, VAT, total, remark)')
  const xr = await ctx.request.get(`${BASE}/api/invoice-report?${qs}&format=xlsx`)
  ok(xr.ok() && /spreadsheetml/.test(xr.headers()['content-type']) && (await xr.body()).length > 1000, 'Excel export downloads (.xlsx)')
  const pr = await ctx.newPage(); watch(pr); await pr.goto(`${BASE}/print/invoice-report?${qs}`); await settle(pr)
  const pt2 = await pr.locator('[data-invoice-report]').innerText()
  ok(pt2.includes('INVOICE REPORT') && pt2.includes('INV-R3') && pt2.includes('17,850.00'), 'print view (A4 landscape) with the same rows and totals')
  await pr.screenshot({ path: `${OUT}/print.png`, fullPage: true }); await pr.close()

  console.log('\n[4] Phone')
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: await ctx.storageState() }); const mp = watch(await m.newPage())
  await mp.goto(`${BASE}/invoices/report`); await settle(mp)
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && await mp.getByRole('button', { name: 'Show report' }).isVisible(), 'phone: report filters fit (the table scrolls inside its card)')
  await mp.screenshot({ path: `${OUT}/phone.png` }); await m.close()

  console.log('\n[5] Optional revision when a sent quotation is edited')
  const q = (await one(`insert into invoices(company_id,doc_type,number,customer_id,customer_name,total,subtotal,status,issue_date,valid_until) values ($1,'quotation','AS-Q77/2026',$2,'Falcon Towers LLC',5000,5000,'sent',$3,$3) returning id`, [co, falcon, today])).id
  await db.query(`insert into invoice_items(company_id,invoice_id,position,description,quantity,unit_price) values ($1,$2,0,'Steel gate',1,5000)`, [co, q])
  await p.goto(`${BASE}/invoices/${q}`); await settle(p, 800)
  const box = p.locator('[data-new-revision] input')
  ok(await box.isVisible() && await box.isChecked(), 'sent quotation: “New revision” choice next to Save (on by default)')
  await box.uncheck()
  await p.getByLabel('Line 1 description').fill('Steel gate — corrected size'); await p.getByRole('button', { name: 'Save', exact: true }).click()
  ok(await waitFor(async () => (await one(`select revision, (select description from invoice_items where invoice_id=$1 and position=0) d from invoices where id=$1`, [q])).d === 'Steel gate — corrected size'), 'saved')
  let rv = await one(`select revision, (select count(*)::int from sales_doc_revisions where invoice_id=$1) n from invoices where id=$1`, [q])
  ok(rv.revision === 0 && rv.n === 0, 'with “New revision” off: updated in place, no Rev. number')
  ok(!!(await one(`select 1 x from sales_doc_events where invoice_id=$1 and detail like 'Updated without a new revision%'`, [q])), 'the change is still recorded in the history')
  await p.reload(); await settle(p, 800)
  ok(!(await p.locator('[data-new-revision] input').isChecked()), 'the choice is remembered on this device')
  await p.locator('[data-new-revision] input').check()
  await p.getByLabel('Line 1 description').fill('Steel gate — final'); await p.getByRole('button', { name: 'Save', exact: true }).click()
  ok(await waitFor(async () => (await one(`select revision from invoices where id=$1`, [q])).revision === 1), 'with it on: saved as Rev.1 (the earlier version kept)')
  await p.goto(`${BASE}/invoices/${a}`); await settle(p, 800)
  ok(await p.locator('[data-new-revision]').count() === 0, 'tax invoices: no such switch (an issued tax invoice always keeps its revisions)')
} catch (e) {
  ok(false, `aborted: ${e.message.split('\n').slice(0, 8).join(' | ')}`); await p.screenshot({ path: `${OUT}/abort.png`, fullPage: true }).catch(() => {})
}
for (const e of jsErrors) ok(false, `JS error ${e}`)
const failed = results.filter(r => !r[0]).length
console.log(`\ninvoice report: ${results.length - failed}/${results.length} passed`)
await browser.close(); await db.end()
process.exit(failed ? 1 : 0)
