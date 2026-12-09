import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get, patch } from '../api'
import { useAuth } from '../auth'
import ResourceCard from '../components/ResourceCard'
import { Button, Empty, ErrorMessage, Page, Spinner } from '../components/ui'
import { categoryLabel, type Resource } from '../resources'

type QueueItem = Resource & { created_by: number; author_role: string }
type PublishedItem = { resource_id: number; title: string; category: string; published_at: string; author_name: string; save_count: number }

// Moderators approve or archive resources (UC16). Uses the v_resource_review_queue view
// and the sp_review_resource stored procedure.
export default function ResourceReview() {
  const { user } = useAuth()
  const [queue, setQueue] = useState<QueueItem[] | null>(null)
  const [published, setPublished] = useState<PublishedItem[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState<number | null>(null)

  const load = () => Promise.all([
    get<{ resources: QueueItem[] }>('/resources/review-queue').then((d) => setQueue(d.resources)),
    get<{ resources: PublishedItem[] }>('/resources/published-all').then((d) => setPublished(d.resources)),
  ]).catch(setError)
  useEffect(() => { load() }, [])

  async function decide(id: number, decision: 'published' | 'archived') {
    setBusy(id)
    setError(null)
    try {
      await patch(`/resources/${id}/review`, { decision })
      await load()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page wide title="Resource review" subtitle="Publish resources that are safe and clear. You cannot review your own."
      actions={<Link to="/resources/mine" className="rounded-xl border border-white/80 bg-white/70 px-4 py-2.5 font-medium hover:bg-white">Write a resource</Link>}>
      <ErrorMessage error={error} />
      <h2 className="mb-3 text-lg font-semibold">Waiting for review {queue && <span className="text-muted">({queue.length})</span>}</h2>
      {!queue && <Spinner />}
      {queue && queue.length === 0 && <Empty title="The review queue is empty" />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {queue?.map((r) => {
          const own = r.created_by === user?.user_id
          return (
            <ResourceCard
              key={r.resource_id}
              r={r}
              footer={own ? <span className="text-xs text-muted">Your own resource</span> : (
                <div className="flex gap-2">
                  <Button variant="secondary" className="px-3 py-1.5 text-sm" disabled={busy === r.resource_id} onClick={() => decide(r.resource_id, 'archived')}>Reject</Button>
                  <Button className="px-3 py-1.5 text-sm" disabled={busy === r.resource_id} onClick={() => decide(r.resource_id, 'published')}>Publish</Button>
                </div>
              )}
            />
          )
        })}
      </div>

      <h2 className="mb-3 mt-10 text-lg font-semibold">Published</h2>
      {published && published.length === 0 && <Empty title="Nothing published yet" />}
      {published && published.length > 0 && (
        <div className="glass overflow-x-auto rounded-2xl">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/70 text-muted">
              <tr><th className="px-4 py-3 font-medium">Title</th><th className="px-4 py-3 font-medium">Type</th><th className="px-4 py-3 font-medium">Author</th><th className="px-4 py-3 font-medium">Saves</th><th className="px-4 py-3" /></tr>
            </thead>
            <tbody>
              {published.map((r) => (
                <tr key={r.resource_id} className="border-b border-white/50 last:border-0">
                  <td className="px-4 py-3 font-medium">{r.title}</td>
                  <td className="px-4 py-3">{categoryLabel(r.category)}</td>
                  <td className="px-4 py-3">{r.author_name}</td>
                  <td className="px-4 py-3 tabular-nums">{r.save_count}</td>
                  <td className="px-4 py-3 text-right">
                    <button className="text-sm text-danger underline-offset-4 hover:underline disabled:opacity-50" disabled={busy === r.resource_id}
                      onClick={() => window.confirm(`Archive "${r.title}"? It will disappear from the library.`) && decide(r.resource_id, 'archived')}>
                      Archive
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}
