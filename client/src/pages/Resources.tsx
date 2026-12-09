import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { del, get, post } from '../api'
import ResourceCard from '../components/ResourceCard'
import { Chip, Empty, ErrorMessage, Page, Spinner } from '../components/ui'
import { CATEGORIES, LEVELS, TIME_BANDS, type Resource } from '../resources'

type Filters = { time: string; energy: string; sensory: string; category: string; q: string }
const KEYS = ['time', 'energy', 'sensory', 'category', 'q'] as const

// Resource library (UC4) and personal toolkit (UC5). Filters live in the URL.
export default function Resources() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'saved' ? 'saved' : 'library'
  const filters: Filters = Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? ''])) as Filters

  const [items, setItems] = useState<Resource[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [qText, setQText] = useState(filters.q)

  const query = params.toString()
  useEffect(() => {
    let live = true
    setItems(null)
    setError(null)
    const p = new URLSearchParams(query)
    p.delete('tab')
    const path = tab === 'saved' ? '/resources/saved' : `/resources?${p.toString()}`
    get<{ resources: Resource[] }>(path)
      .then((d) => live && setItems(d.resources))
      .catch((e) => live && setError(e))
    return () => { live = false }
  }, [query, tab])

  // Wait a moment after typing before searching.
  useEffect(() => {
    const t = setTimeout(() => { if (qText !== filters.q) setFilter('q', qText.trim()) }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qText])

  function setFilter(key: keyof Filters | 'tab', value: string) {
    const p = new URLSearchParams(params)
    if (value) p.set(key, value)
    else p.delete(key)
    setParams(p, { replace: true })
  }
  const toggle = (key: keyof Filters, value: string) => setFilter(key, filters[key] === value ? '' : value)
  const anyFilter = KEYS.some((k) => filters[k])

  async function toggleSave(r: Resource) {
    setBusy(r.resource_id)
    setError(null)
    try {
      if (r.is_saved) await del(`/resources/${r.resource_id}/save`)
      else await post(`/resources/${r.resource_id}/save`)
      setItems((list) => {
        if (!list) return list
        if (tab === 'saved') return list.filter((x) => x.resource_id !== r.resource_id)
        return list.map((x) => x.resource_id === r.resource_id
          ? { ...x, is_saved: !r.is_saved, save_count: (x.save_count ?? 0) + (r.is_saved ? -1 : 1) }
          : x)
      })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  const tabClass = (on: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-medium ${on ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'}`

  return (
    <Page wide title="Resources" subtitle="Small things that can help today. Pick what fits your time, energy and senses.">
      <div role="tablist" aria-label="Resource views" className="mb-6 inline-flex rounded-xl border border-white/80 bg-white/40 p-1">
        <button role="tab" aria-selected={tab === 'library'} className={tabClass(tab === 'library')} onClick={() => setParams(new URLSearchParams(), { replace: true })}>Library</button>
        <button role="tab" aria-selected={tab === 'saved'} className={tabClass(tab === 'saved')} onClick={() => setParams(new URLSearchParams({ tab: 'saved' }), { replace: true })}>My toolkit</button>
      </div>

      {tab === 'library' && (
        <div className="glass mb-6 grid gap-4 rounded-2xl p-5 md:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <FilterRow label="Time I have">
              {TIME_BANDS.map(([v, l]) => <Chip key={v} active={filters.time === v} onClick={() => toggle('time', v)}>{l}</Chip>)}
            </FilterRow>
            <FilterRow label="My energy">
              {LEVELS.map(([v, l]) => <Chip key={v} active={filters.energy === v} onClick={() => toggle('energy', v)}>{l}</Chip>)}
            </FilterRow>
            <FilterRow label="Sensory load">
              {LEVELS.map(([v, l]) => <Chip key={v} active={filters.sensory === v} onClick={() => toggle('sensory', v)}>{l}</Chip>)}
            </FilterRow>
            <FilterRow label="Type">
              {CATEGORIES.map(([v, l]) => <Chip key={v} active={filters.category === v} onClick={() => toggle('category', v)}>{l}</Chip>)}
            </FilterRow>
          </div>
          <div className="flex flex-col gap-2 md:w-64">
            <label htmlFor="res-q" className="text-sm font-medium">Search</label>
            <input id="res-q" className="field rounded-xl px-3.5 py-2.5" placeholder="e.g. breathing, noise" value={qText} onChange={(e) => setQText(e.target.value)} />
            {anyFilter && (
              <button className="self-start text-sm text-accent underline-offset-4 hover:underline" onClick={() => { setQText(''); setParams(new URLSearchParams(), { replace: true }) }}>
                Clear all filters
              </button>
            )}
          </div>
        </div>
      )}

      <ErrorMessage error={error} />
      {!items && !error && <Spinner label="Loading resources..." />}
      {items && items.length === 0 && (
        tab === 'saved'
          ? <Empty title="Your toolkit is empty">Save resources from the library and they will appear here.</Empty>
          : <Empty title="Nothing matches these filters">Try removing one of them.</Empty>
      )}
      {items && items.length > 0 && (
        <>
          <p className="mb-3 text-sm text-muted" role="status">{items.length} {items.length === 1 ? 'resource' : 'resources'}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((r) => (
              <ResourceCard key={r.resource_id} r={r} busy={busy === r.resource_id} onToggleSave={() => toggleSave(r)} />
            ))}
          </div>
        </>
      )}
    </Page>
  )
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-28 shrink-0 text-sm font-medium text-muted">{label}</span>
      {children}
    </div>
  )
}
