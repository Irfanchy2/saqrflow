import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/auth'
import { flat } from '@/lib/queries'
import { brandingFor } from '@/lib/sales/data'
import { loadRegister } from '@/lib/sales/register-load'
import { STATUSES, STATUS_LABEL, dmy, registerParams, type RegisterRow, type Totals } from '@/lib/sales/register'
import { fmtMoney } from '@/lib/sales/money'
import { PrintButton } from '@/components/print-button'

export const dynamic = 'force-dynamic'
export const metadata = { title: { absolute: 'Invoice report' } }

/** Invoice report for printing: A4 landscape, every page repeats the column headings. */
export default async function PrintInvoiceReport({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = await getCtx(); if (!c.can('finance.view')) redirect('/')
  const sp = await flat(searchParams), f = registerParams(sp)
  const [r, b] = await Promise.all([loadRegister(c, f), brandingFor(c)])
  const td = 'border border-neutral-300 px-1.5 py-1', num = `${td} text-right tabular-nums whitespace-nowrap`
  const row = (x: RegisterRow, k: number) => <tr key={x.id}><td className={`${td} text-center`}>{k + 1}</td><td className={`${td} whitespace-nowrap`}>{dmy(x.date)}</td><td className={`${td} whitespace-nowrap`}>{x.number}</td><td className={td}>{x.customer}</td><td className={td}>{x.lpo ?? ''}</td>
    <td className={num}>{fmtMoney(x.net)}</td><td className={num}>{fmtMoney(x.vat)}</td><td className={`${num} font-semibold`}>{fmtMoney(x.total)}</td><td className={num}>{x.received ? fmtMoney(x.received) : '—'}</td><td className={`${num} font-semibold`}>{x.balance ? fmtMoney(x.balance) : '—'}</td>
    <td className={td}><b>{STATUS_LABEL[x.status]}</b> · {x.remark}</td></tr>
  const tot = (label: string, s: Totals, key: string, strong = false) => <tr key={key} className={strong ? 'bg-neutral-200 font-bold' : 'bg-neutral-100 font-semibold'}><td className={td} colSpan={5}>{label} · {s.count} invoice{s.count === 1 ? '' : 's'}</td>
    <td className={num}>{fmtMoney(s.net)}</td><td className={num}>{fmtMoney(s.vat)}</td><td className={num}>{fmtMoney(s.total)}</td><td className={num}>{fmtMoney(s.received)}</td><td className={num}>{fmtMoney(s.balance)}</td><td className={td} /></tr>
  let k = 0
  return <div className="print-sheet min-h-screen bg-neutral-200 py-8 print:bg-white print:py-0">
    <style>{'@page { size: A4 landscape; margin: 10mm; } @media print { .report-sheet { box-shadow: none !important; width: auto !important; padding: 0 !important; } }'}</style>
    <div className="no-print mx-auto mb-4 flex max-w-[1123px] items-center justify-between px-2 text-sm text-neutral-700"><span>Invoice report: A4 landscape.</span><PrintButton auto={sp.auto === '1'} /></div>
    <div className="report-sheet mx-auto w-[1123px] max-w-full bg-white p-[10mm] text-[11px] text-black shadow-pop" data-invoice-report>
      <div className="mb-3 flex items-end justify-between gap-4 border-b-2 border-black pb-2">
        <div><div className="text-[18px] font-bold">{c.company.name}</div>{b.companyTrn && <div className="font-semibold">TRN: {b.companyTrn}</div>}</div>
        <div className="text-right"><div className="text-[15px] font-bold">INVOICE REPORT</div><div>{r.period.label} · {r.customerNames.length ? r.customerNames.join(', ') : 'All customers'} · {STATUSES.find(([x]) => x === f.status)![1]}</div><div className="text-neutral-600">Printed {dmy(c.today)}</div></div>
      </div>
      {!r.rows.length ? <p className="py-10 text-center text-[14px] font-bold">No invoices for this selection.</p>
        : <table className="w-full border-collapse"><thead className="bg-neutral-100"><tr>{['SR', 'Date', 'Invoice No.', 'Customer', 'LPO / Ref.', 'Amount', 'VAT', 'Total incl. VAT', 'Received', 'Balance', 'Remark'].map(h => <th key={h} className={`${td} text-center font-bold`}>{h}</th>)}</tr></thead>
          <tbody>{f.group ? r.groups.flatMap(g => [...g.rows.map(x => row(x, k++)), tot(`Subtotal: ${g.customer}`, g.totals, `t-${g.customer}`)]) : r.rows.map(row)}{tot('TOTAL', r.totals, 'grand', true)}</tbody></table>}
      {r.rows.length > 0 && <div className="mt-4 grid grid-cols-5 gap-2 [break-inside:avoid]">{([['Invoiced (incl. VAT)', r.totals.total], ['Amount excl. VAT', r.totals.net], ['VAT', r.totals.vat], ['Received', r.totals.received], ['Not yet received', r.totals.balance]] as [string, number][]).map(([l, v]) =>
        <div key={l} className="rounded border border-neutral-300 bg-neutral-50 p-2"><div className="text-neutral-600">{l}</div><div className="text-[13px] font-bold">AED {fmtMoney(v)}</div></div>)}</div>}
      <p className="mt-3 text-center text-[10px] italic text-neutral-600">This is a computer-generated report.</p>
    </div>
  </div>
}
