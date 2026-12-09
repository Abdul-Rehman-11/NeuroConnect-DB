import { useEffect, useState, type FormEvent } from 'react'
import { del, get, patch, post } from '../api'
import { Badge, Button, Card, Empty, ErrorMessage, Input, Page, Select, Spinner } from '../components/ui'
import { CATEGORIES, LEVELS, TIME_BANDS, categoryLabel, timeLabel, type Resource } from '../resources'

type Form = { title: string; body: string; time_band: string; energy_level: string; sensory_intensity: string; category: string }
const EMPTY: Form = { title: '', body: '', time_band: 'under_5', energy_level: 'low', sensory_intensity: 'low', category: 'breathing' }

const STATUS_TONE: Record<string, 'neutral' | 'warn' | 'ok' | 'danger'> = {
  draft: 'neutral', in_review: 'warn', published: 'ok', archived: 'danger',
}
const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', in_review: 'Waiting for review', published: 'Published', archived: 'Archived',
}

// Authors (mentors, moderators, admins) write resources and send them for review (UC14).
export default function MyResources() {
  const [items, setItems] = useState<Resource[] | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  const load = () => get<{ resources: Resource[] }>('/resources/mine').then((d) => setItems(d.resources)).catch(setError)
  useEffect(() => { load() }, [])

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function save(submit: boolean, e?: FormEvent) {
    e?.preventDefault()
    setSaving(true)
    setError(null)
    setNotice('')
    try {
      const body = { ...form, submit }
      const res = editing ? await patch(`/resources/${editing}`, body) : await post('/resources', body)
      setNotice(res.message)
      setForm(EMPTY)
      setEditing(null)
      await load()
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  function edit(r: Resource) {
    setEditing(r.resource_id)
    setForm({ title: r.title, body: r.body, time_band: r.time_band, energy_level: r.energy_level, sensory_intensity: r.sensory_intensity, category: r.category })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  async function remove(r: Resource) {
    if (!window.confirm(`Delete the draft "${r.title}"?`)) return
    try {
      await del(`/resources/${r.resource_id}`)
      await load()
    } catch (err) {
      setError(err)
    }
  }

  return (
    <Page wide title="My resources" subtitle="Write a resource, then send it for review. A different moderator must approve it before anyone sees it.">
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{editing ? 'Edit draft' : 'New resource'}</h2>
          <form onSubmit={(e) => save(true, e)}>
            <Input label="Title" required value={form.title} onChange={set('title')} maxLength={120} />
            <div className="mb-4">
              <label htmlFor="res-body" className="mb-1.5 block text-sm font-medium">Instructions<span aria-hidden="true" className="ml-0.5 text-danger">*</span></label>
              <textarea id="res-body" required rows={6} maxLength={4000} value={form.body} onChange={set('body')} className="field w-full rounded-xl px-3.5 py-2.5" placeholder="Short, clear steps. At least 20 characters." />
            </div>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <Select label="Type" value={form.category} onChange={set('category')}>
                {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Select label="Time it takes" value={form.time_band} onChange={set('time_band')}>
                {TIME_BANDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Select label="Energy needed" value={form.energy_level} onChange={set('energy_level')}>
                {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Select label="Sensory intensity" value={form.sensory_intensity} onChange={set('sensory_intensity')}>
                {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </div>
            <ErrorMessage error={error} />
            {notice && <p role="status" className="mb-4 rounded-xl bg-ok-soft px-3.5 py-2.5 text-sm text-ok">{notice}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saving}>Send for review</Button>
              <Button type="button" variant="secondary" disabled={saving} onClick={() => save(false)}>Save as draft</Button>
              {editing && <Button type="button" variant="secondary" onClick={() => { setEditing(null); setForm(EMPTY) }}>Cancel</Button>}
            </div>
          </form>
        </Card>

        <section aria-label="Your resources">
          {!items && <Spinner />}
          {items && items.length === 0 && <Empty title="You have not written any resources yet" />}
          <ul className="space-y-3">
            {items?.map((r) => (
              <li key={r.resource_id} className="glass rounded-2xl p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{r.title}</p>
                    <p className="text-sm text-muted">{categoryLabel(r.category)} · {timeLabel(r.time_band)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[r.status ?? 'draft']}>{STATUS_LABEL[r.status ?? 'draft']}</Badge>
                </div>
                {r.status === 'published' && r.reviewer_name && (
                  <p className="mt-2 text-xs text-muted">Approved by {r.reviewer_name}{r.published_at ? ` on ${new Date(r.published_at).toLocaleDateString()}` : ''}</p>
                )}
                {r.status === 'draft' && (
                  <div className="mt-3 flex gap-2">
                    <Button variant="secondary" className="px-3 py-1.5 text-sm" onClick={() => edit(r)}>Edit</Button>
                    <Button variant="secondary" className="px-3 py-1.5 text-sm text-danger" onClick={() => remove(r)}>Delete</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Page>
  )
}
