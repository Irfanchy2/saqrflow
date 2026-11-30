import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, Download, FileSpreadsheet, Printer } from '@/components/icons'
import { getCtx } from '@/lib/auth'
import { flat } from '@/lib/queries'
import { Badge, Card, EmptyState, LinkButton, Metrics, PageHeader, StatCard, Td, Th, TableWrap } from '@/components/ui/primitives'
import { CustomerMulti } from '@/components/sales/customer-multi'
import { PeriodFields } from '@/components/sales/period-fields'
import { loadRegister } from '@/lib/sales/register-load'
import { STATUSES, STATUS_LABEL, dmy, registerParams, registerQuery, type RegisterRow, type Totals } from '@/lib/sales/register'
import { fmtMoney } from '@/lib/sales/money'
import { formatAed } from '@/lib/time'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Invoice report' }
const TONE = { paid: 'green', partial: 'amber', unpaid: 'blue', overdue: 'red' } as const

/** Invoice report: all customers or several, any period, paid / unpaid; on screen, print, PDF and Excel. */
export default async function InvoiceReport({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = await getCtx(); if (!c.can('finance.view')) redirect('/')
  const sp = await flat(searchParams), f = registerParams(sp), qs = registerQuery(f)
  const [r, { data: customers }] = await Promise.all([loadRegister(c, f), c.supabase.from('customers').select('id,name').order('name').limit(3000)])
  const t = r.totals
  const row = (x: RegisterRow, k: number) => <tr key={x.id} className="hover:bg-surface-2/50">
    <Td className="tabular-nums text-muted">{k + 1}</Td><Td className="whitespace-nowrap tabular-nums">{dmy(x.date)}</Td>
    <Td className="whitespace-nowrap"><Link href={`/invoices/${x.id}`} className="font-mono text-[13px] text-primary hover:underline">{x.number}</Link></Td>
    <Td className="min-w-[160px]">{x.customer}</Td><Td className="text-right tabular-nums">{fmtMoney(x.net)}</Td><Td className="text-right tabular-nums">{fmtMoney(x.vat)}</Td>
    <Td className="text-right font-medium tabular-nums">{fmtMoney(x.total)}</Td><Td className="text-right tabular-nums text-success">{x.received ? fmtMoney(x.received) : '—'}</Td>
    <Td className={cn('text-right font-medium tabular-nums', x.balance > 0 && (x.status === 'overdue' ? 'text-danger' : 'text-warning'))}>{x.balance ? fmtMoney(x.balance) : '—'}</Td>
    <Td className="min-w-[200px]"><Badge tone={TONE[x.status]}>{STATUS_LABEL[x.status]}</Badge><span className="ms-1.5 text-xs text-muted">{x.remark}</span></Td></tr>
  const total = (label: string, s: Totals, strong = false) => <tr className={cn('font-semibold', strong ? 'bg-surface-2/70' : 'bg-surface-2/30')}><Td colSpan={4}>{label} <span className="font-normal text-muted">· {s.count} invoice{s.count === 1 ? '' : 's'}</span></Td>
    <Td className="text-right tabular-nums">{fmtMoney(s.net)}</Td><Td className="text-right tabular-nums">{fmtMoney(s.vat)}</Td><Td className="text-right tabular-nums">{fmtMoney(s.total)}</Td><Td className="text-right tabular-nums">{fmtMoney(s.received)}</Td><Td className="text-right tabular-nums">{fmtMoney(s.balance)}</Td><Td /></tr>
  return <>
    <Link href="/invoices?tab=invoice" className="-ms-1 mb-1 inline-flex min-h-10 items-center gap-1.5 px-1 text-sm text-muted hover:text-fg sm:mb-3 sm:min-h-0"><ArrowLeft size={14} className="rtl:rotate-180" />Sales & invoices</Link>
    <PageHeader title="Invoice report" sub={`${r.period.label} · ${r.customerNames.length ? r.customerNames.join(', ') : 'All customers'} · ${STATUSES.find(([k]) => k === f.status)![1]}`}
      actions={<>
        <LinkButton href={`/print/invoice-report?${qs}&auto=1`} variant="secondary" target="_blank"><Printer size={14} />Print</LinkButton>
        <LinkButton href={`/api/invoice-report?${qs}&format=pdf`} variant="secondary"><Download size={14} />PDF</LinkButton>
        <LinkButton href={`/api/invoice-report?${qs}&format=xlsx`} variant="secondary"><FileSpreadsheet size={14} />Excel</LinkButton>
      </>} />

    <Card className="mb-5"><form className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,180px))_minmax(0,1fr)] lg:items-end" data-report-filters>
      <PeriodFields period={f.period} month={f.month} from={f.from} to={f.to} today={c.today} />
      <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">Invoices<select name="status" defaultValue={f.status} className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm" data-status>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <div className="flex min-w-0 flex-col gap-1 text-xs text-muted sm:col-span-2 lg:col-span-4">Customers<CustomerMulti options={customers ?? []} value={f.customers} /></div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="group" value="1" defaultChecked={f.group} />Group by customer (subtotal per customer)</label>
        <button className="ms-auto h-10 cursor-pointer rounded-full bg-primary px-5 text-sm font-medium text-primary-fg hover:opacity-90">Show report</button>
      </div>
    </form></Card>

    <Metrics className="mb-5" cols={4}>
      <StatCard label="Invoiced (incl. VAT)" value={formatAed(t.total)} hint={`${t.count} invoice${t.count === 1 ? '' : 's'} · VAT ${formatAed(t.vat)}`} tone="blue" />
      <StatCard label="Amount excl. VAT" value={formatAed(t.net)} tone="neutral" />
      <StatCard label="Received" value={formatAed(t.received)} hint={`${r.byStatus.paid.count} paid in full`} tone="green" />
      <StatCard label="Not yet received" value={formatAed(t.balance)} hint={`${r.byStatus.unpaid.count + r.byStatus.partial.count + r.byStatus.overdue.count} open · ${r.byStatus.overdue.count} overdue`} tone={t.balance > 0 ? 'amber' : 'neutral'} />
    </Metrics>

    <Card>{!r.rows.length ? <EmptyState icon={FileSpreadsheet} title="No invoices for this selection" body="Choose another period, more customers or “All invoices”." />
      : <TableWrap><thead className="bg-surface-2/50"><tr><Th>SR</Th><Th>Date</Th><Th>Invoice</Th><Th>Customer</Th><Th className="text-right">Amount</Th><Th className="text-right">VAT</Th><Th className="text-right">Total incl. VAT</Th><Th className="text-right">Received</Th><Th className="text-right">Balance</Th><Th>Remark</Th></tr></thead>
        <tbody className="divide-y divide-border" data-report-rows>{f.group
          ? (() => { let k = 0; return r.groups.map(g => [...g.rows.map(x => row(x, k++)), <TotalRow key={`t-${g.customer}`}>{total(`Subtotal: ${g.customer}`, g.totals)}</TotalRow>]) })()
          : r.rows.map(row)}</tbody>
        <tfoot className="border-t-2 border-border" data-report-total>{total('Total', t, true)}</tfoot></TableWrap>}</Card>
  </>
}
const TotalRow = ({ children }: { children: React.ReactNode }) => <>{children}</>
