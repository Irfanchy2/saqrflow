'use client'
import { useMemo, useState } from 'react'
import { Search, X } from '@/components/icons'
import { cn } from '@/lib/utils'

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Pick no customer (= all customers) or any number of them. Sends a comma-separated list in `customers`. */
export function CustomerMulti({ options, value }: { options: { id: string; name: string }[]; value: string[] }) {
  const [sel, setSel] = useState<string[]>(value), [q, setQ] = useState(''), [open, setOpen] = useState(false)
  const byId = useMemo(() => new Map(options.map(o => [o.id, o.name])), [options])
  const list = useMemo(() => { const w = norm(q).split(' ').filter(Boolean); return (w.length ? options.filter(o => w.every(x => norm(o.name).includes(x))) : options).slice(0, 60) }, [options, q])
  const toggle = (id: string) => setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]))
  return <div className="min-w-0" data-customer-multi>
    <input type="hidden" name="customers" value={sel.join(',')} />
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5">
      {sel.length === 0 ? <span className="px-1 text-sm text-muted">All customers</span>
        : sel.map(id => <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium"><span className="truncate">{byId.get(id) ?? 'Customer'}</span>
          <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${byId.get(id) ?? 'customer'}`} className="rounded-full p-0.5 hover:bg-surface"><X size={12} /></button></span>)}
      <button type="button" onClick={() => setOpen(o => !o)} className="ms-auto rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-surface-2" aria-expanded={open}>{open ? 'Done' : sel.length ? 'Add / change' : 'Choose customers'}</button>
      {sel.length > 0 && <button type="button" onClick={() => setSel([])} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2">All customers</button>}
    </div>
    {open && <div className="mt-2 rounded-lg border border-border bg-surface p-2 shadow-sm">
      <div className="relative"><Search size={15} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search customers" placeholder="Search customer…" className="h-10 w-full rounded-md border border-border bg-surface ps-8 pe-2 text-sm" autoFocus /></div>
      <ul className="mt-2 max-h-60 overflow-y-auto" role="listbox" aria-multiselectable="true" aria-label="Customers">
        {list.length === 0 ? <li className="px-2 py-2 text-sm text-muted">No customer matches.</li> : list.map(o => <li key={o.id}>
          <label className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm hover:bg-surface-2', sel.includes(o.id) && 'font-medium')}>
            <input type="checkbox" checked={sel.includes(o.id)} onChange={() => toggle(o.id)} />{o.name}</label></li>)}
      </ul></div>}
  </div>
}
