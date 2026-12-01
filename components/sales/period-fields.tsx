'use client'
import { useState } from 'react'
import { PERIODS, type Period } from '@/lib/sales/register'

const cls = 'h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm'
/** Period choice; a month picker or a date range appears only when that option is chosen. */
export function PeriodFields({ period, month, from, to, today }: { period: Period; month?: string; from?: string; to?: string; today: string }) {
  const [p, setP] = useState<Period>(period)
  return <>
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">Period
      <select name="period" value={p} onChange={e => setP(e.target.value as Period)} className={cls} data-period>{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    {p === 'month' && <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">Month
      <input type="month" name="month" defaultValue={month ?? today.slice(0, 7)} max={today.slice(0, 7)} className={cls} /></label>}
    {p === 'custom' && <>
      <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">From<input type="date" name="from" defaultValue={from} className={cls} /></label>
      <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">To<input type="date" name="to" defaultValue={to} className={cls} /></label></>}
  </>
}
