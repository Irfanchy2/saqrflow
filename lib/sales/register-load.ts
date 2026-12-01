import 'server-only'
import type { Ctx } from '../auth'
import { buildRegister, resolvePeriod, type Register, type RegisterFilter, type RegisterInvoice } from './register'

/** Loads the invoices for the report (RLS: this company, finance.view) with balances and the last payment date. */
export async function loadRegister(c: Ctx, f: RegisterFilter): Promise<Register & { period: ReturnType<typeof resolvePeriod>; customerNames: string[] }> {
  const period = resolvePeriod(f, c.today)
  const docs: any[] = []
  for (let from = 0; from < 20000; from += 1000) {
    let q = c.supabase.from('invoices').select('id,number,issue_date,due_date,customer_id,customer_name,lpo_ref,total,vat_amount')
      .eq('company_id', c.company.id).eq('doc_type', 'invoice').is('deleted_at', null).not('status', 'in', '(draft,cancelled)')
    if (period.from) q = q.gte('issue_date', period.from)
    if (period.to) q = q.lte('issue_date', period.to)
    if (f.customers.length) q = q.in('customer_id', f.customers)
    const { data, error } = await q.order('issue_date').order('number').range(from, from + 999)
    if (error) throw error
    docs.push(...(data ?? [])); if (!data || data.length < 1000) break
  }
  const bal = new Map<string, { paid: number; credited: number; balance: number }>(), last = new Map<string, string>()
  for (let i = 0; i < docs.length; i += 200) {
    const ids = docs.slice(i, i + 200).map(d => d.id)
    const [{ data: b }, { data: p }] = await Promise.all([
      c.supabase.from('invoice_balances').select('id,paid,credited,balance').in('id', ids),
      c.supabase.from('payments').select('invoice_id,paid_on').in('invoice_id', ids),
    ])
    for (const x of b ?? []) bal.set(x.id, { paid: Number(x.paid), credited: Number(x.credited), balance: Number(x.balance) })
    for (const x of p ?? []) if (x.invoice_id && (!last.has(x.invoice_id) || x.paid_on > last.get(x.invoice_id)!)) last.set(x.invoice_id, x.paid_on)
  }
  const invoices: RegisterInvoice[] = docs.map(d => {
    const b = bal.get(d.id) ?? { paid: 0, credited: 0, balance: Number(d.total) }
    return { id: d.id, number: d.number, issue_date: d.issue_date, due_date: d.due_date, customer_id: d.customer_id, customer_name: d.customer_name, lpo_ref: d.lpo_ref, total: Number(d.total), vat_amount: Number(d.vat_amount), ...b, last_paid: last.get(d.id) ?? null }
  })
  const { data: names } = f.customers.length ? await c.supabase.from('customers').select('name').in('id', f.customers).order('name') : { data: [] as { name: string }[] }
  return { ...buildRegister(invoices, f, c.today), period, customerNames: (names ?? []).map(n => n.name) }
}
