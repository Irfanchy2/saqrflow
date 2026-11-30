import { NextResponse, type NextRequest } from 'next/server'
import { getCtx } from '@/lib/auth'
import { brandingFor } from '@/lib/sales/data'
import { loadRegister } from '@/lib/sales/register-load'
import { STATUSES, registerParams } from '@/lib/sales/register'
import { registerXlsx, renderRegisterPdf } from '@/lib/sales/register-pdf'

export const runtime = 'nodejs'
/** Invoice report as PDF (?format=pdf) or Excel (?format=xlsx). RLS: this company's invoices, finance.view. */
export async function GET(req: NextRequest) {
  const c = await getCtx()
  if (!c.can('finance.view')) return new NextResponse('Forbidden', { status: 403 })
  const sp = Object.fromEntries(req.nextUrl.searchParams), f = registerParams(sp)
  const [r, b] = await Promise.all([loadRegister(c, f), brandingFor(c)])
  const meta = { companyName: c.company.name, companyTrn: b.companyTrn, periodLabel: r.period.label, customersLabel: r.customerNames.length ? (r.customerNames.length > 3 ? `${r.customerNames.slice(0, 3).join(', ')} +${r.customerNames.length - 3} more` : r.customerNames.join(', ')) : 'All customers', statusLabel: STATUSES.find(([k]) => k === f.status)![1], today: c.today }
  const base = `Invoice_report_${r.period.label.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`
  const head = (type: string, name: string) => ({ 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="${name}"` })
  if (sp.format === 'xlsx') return new NextResponse(registerXlsx(r, meta, f.group) as BodyInit, { headers: head('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${base}.xlsx`) })
  return new NextResponse(await renderRegisterPdf(r, meta, f.group) as BodyInit, { headers: head('application/pdf', `${base}.pdf`) })
}
