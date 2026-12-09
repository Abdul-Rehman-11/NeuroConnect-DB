import { useEffect, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { ApiError, get, post } from '../api'
import { readPrefs } from '../commPrefs'
import { Button, Card, ErrorMessage, Input, Page, Spinner } from '../components/ui'

// A mentor as returned by GET /mentors. communication_prefs is null when they have not set any.
type Mentor = {
  mentor_profile_id: number
  user_id: number
  bio: string
  expertise_summary: string
  user: { display_name: string; communication_prefs?: unknown }
}
// A suggested mentor also carries their current mentee count and why they were suggested.
type Suggested = Mentor & { active_mentee_count: number; reason: string }
// Shape of the paged search response.
type SearchResponse = { mentors: Mentor[]; page: number; limit: number; total: number }
// A request this mentee has already sent (used to disable the Connect button).
type Sent = { mentor_id: number; status: 'pending' | 'accepted' | 'declined' }

// Mentors shown per page.
const LIMIT = 10

// Sort choices the server accepts ('' keeps the default order).
const SORTS = ['', 'availability', 'name', 'newest'] as const
type Sort = (typeof SORTS)[number]

type Filters = { q: string; expertise: string; available: boolean; sort: Sort; page: number }

// Build query parameters, leaving out defaults. The page URL and the API use the same names.
function toParams({ q, expertise, available, sort, page }: Filters) {
  const p = new URLSearchParams()
  if (q) p.set('q', q)
  if (expertise) p.set('expertise', expertise)
  if (available) p.set('available', 'true')
  if (sort) p.set('sort', sort)
  if (page > 1) p.set('page', String(page))
  return p
}

// Read the filters from the page URL, ignoring anything the server would reject.
function fromParams(p: URLSearchParams): Filters {
  const text = (name: string) => (p.get(name) ?? '').slice(0, 100).trim()
  const page = Number(p.get('page'))
  return {
    q: text('q'),
    expertise: text('expertise'),
    available: p.get('available') === 'true',
    sort: SORTS.find((s) => s === p.get('sort')) ?? '',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  }
}

// One mentor in a list, with a Connect button that is disabled once a request is sent.
function MentorCard({
  mentor, label, requested, connecting, note, onConnect,
}: {
  mentor: Mentor
  label?: string
  requested: boolean
  connecting: boolean
  note?: string
  onConnect: () => void
}) {
  const prefs = readPrefs(mentor.user.communication_prefs)
  const pill = 'rounded-full border border-white/70 bg-white/60 px-2.5 py-0.5 text-xs text-muted'
  return (
    <Card className="mb-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{mentor.user.display_name}</h3>
          {label && <p className="text-xs text-muted">{label}</p>}
          {(prefs.contact || prefs.reply) && (
            <div className="mt-1.5 flex flex-wrap gap-2">
              {prefs.contact && <span className={pill}>Contact: {prefs.contact}</span>}
              {prefs.reply && <span className={pill}>Replies: {prefs.reply}</span>}
            </div>
          )}
        </div>
        <Button onClick={onConnect} disabled={requested || connecting}>
          {requested ? 'Requested' : connecting ? 'Sending...' : 'Connect'}
        </Button>
      </div>
      <p className="mt-3 text-sm"><span className="font-medium">Expertise:</span> {mentor.expertise_summary}</p>
      <p className="mt-1 text-sm text-muted">{mentor.bio}</p>
      {prefs.note && <p className="mt-1 text-xs text-muted">Their note: {prefs.note}</p>}
      {note && <p role="alert" className="mt-3 text-sm text-danger">{note}</p>}
    </Card>
  )
}

// Mentee page: search approved mentors, see suggestions and send connection requests.
export default function Search() {
  // The URL holds the filters, so refresh and Back keep them.
  const [params, setParams] = useSearchParams()
  const { q, expertise, available, sort, page } = fromParams(params)
  const location = useLocation()
  const navigationType = useNavigationType()

  // What is typed in the two text boxes (it reaches the URL after a short pause).
  const [qText, setQText] = useState(q)
  const [expertiseText, setExpertiseText] = useState(expertise)

  // After Back, Forward or a navigation link, show the URL's values in the boxes.
  const [seenKey, setSeenKey] = useState(location.key)
  if (location.key !== seenKey) {
    setSeenKey(location.key)
    if (navigationType === 'POP' || !location.state?.fromFilters) {
      setQText(q)
      setExpertiseText(expertise)
    }
  }

  // The last answer from the server, and the query it belongs to.
  const [result, setResult] = useState<{ query: string; data?: SearchResponse; error?: unknown } | null>(null)

  const [suggested, setSuggested] = useState<Suggested[]>([])
  const [requested, setRequested] = useState<Set<number>>(new Set())
  const [connecting, setConnecting] = useState<number | null>(null)
  const [notes, setNotes] = useState<Record<number, string>>({})

  // Debounce the text boxes. New text starts again at page 1.
  useEffect(() => {
    const next = { q: qText.trim(), expertise: expertiseText.trim() }
    if (next.q === q && next.expertise === expertise) return
    const t = setTimeout(() => {
      setParams(toParams({ ...next, available, sort, page: 1 }), { replace: true, state: { fromFilters: true } })
    }, 400)
    return () => clearTimeout(t)
  }, [qText, expertiseText, q, expertise, available, sort, setParams])

  // Search results.
  const apiParams = toParams({ q, expertise, available, sort, page })
  apiParams.set('limit', String(LIMIT))
  const apiQuery = apiParams.toString()

  useEffect(() => {
    let cancelled = false
    get<SearchResponse>(`/mentors?${apiQuery}`)
      .then((data) => { if (!cancelled) setResult({ query: apiQuery, data }) })
      .catch((error) => { if (!cancelled) setResult({ query: apiQuery, error }) })
    return () => { cancelled = true }
  }, [apiQuery])

  // Still loading while the last answer belongs to an older query.
  const loading = result?.query !== apiQuery
  const data = result?.data
  const error = loading ? null : result?.error

  // Apply a checkbox, sort or page change at once, keeping whatever is typed in the boxes.
  function applyFilters(changes: Partial<Filters>) {
    const next = { q: qText.trim(), expertise: expertiseText.trim(), available, sort, page: 1, ...changes }
    setParams(toParams(next), { state: { fromFilters: true } })
  }

  // Empty the search box and filters (the sort order stays).
  function clearFilters() {
    setQText('')
    setExpertiseText('')
    applyFilters({ q: '', expertise: '', available: false })
  }

  // Suggested mentors + mentors already requested (so their button starts disabled).
  useEffect(() => {
    get<{ suggested: Suggested[] }>('/mentors/suggested')
      .then((d) => setSuggested(d.suggested))
      .catch(() => {})
    get<{ sent: Sent[] }>('/mentors/connections')
      .then((d) => setRequested(new Set(d.sent.filter((s) => s.status !== 'declined').map((s) => s.mentor_id))))
      .catch(() => {})
  }, [])

  // Send a connection request; if it fails (for example the mentor is full) show the message under the card.
  async function connect(mentorId: number) {
    setConnecting(mentorId)
    setNotes((n) => ({ ...n, [mentorId]: '' }))
    try {
      await post('/mentors/connect', { mentor_user_id: mentorId })
      setRequested((s) => new Set(s).add(mentorId))
      setSuggested((list) => list.filter((m) => m.user_id !== mentorId))
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && /already have/i.test(err.message)) {
        setRequested((s) => new Set(s).add(mentorId))
      }
      setNotes((n) => ({ ...n, [mentorId]: err instanceof Error ? err.message : 'Something went wrong.' }))
    } finally {
      setConnecting(null)
    }
  }

  // Number of pages for the pager.
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1
  const reasonLabel = (r: string) => (r === 'available' ? 'Available now' : 'Low current mentee load')

  return (
    <Page title="Find a mentor">
      {suggested.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold">Recommended for you</h2>
          <p className="mb-4 text-sm text-muted">Mentors with the fewest current mentees are shown first, so requests are spread out evenly.</p>
          {suggested.slice(0, 3).map((m) => (
            <MentorCard
              key={m.user_id}
              mentor={m}
              label={reasonLabel(m.reason)}
              requested={requested.has(m.user_id)}
              connecting={connecting === m.user_id}
              note={notes[m.user_id]}
              onConnect={() => connect(m.user_id)}
            />
          ))}
        </section>
      )}

      <h2 className="mb-3 text-lg font-semibold">All mentors</h2>
      <Input
        label="Search by name, bio or expertise"
        value={qText}
        maxLength={100}
        onChange={(e) => setQText(e.target.value)}
        placeholder="e.g. anxiety, study skills"
      />

      {/* One column on phones, two on wider screens. */}
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Input
          label="Expertise"
          value={expertiseText}
          maxLength={100}
          onChange={(e) => setExpertiseText(e.target.value)}
          placeholder="e.g. ADHD"
        />
        <div className="mb-4">
          <label htmlFor="sort" className="mb-1.5 block text-sm font-medium">Sort by</label>
          <select
            id="sort"
            value={sort}
            onChange={(e) => applyFilters({ sort: e.target.value as Sort })}
            className="field w-full rounded-xl px-3.5 py-2.5"
          >
            <option value="">Default order</option>
            <option value="availability">Most available first</option>
            <option value="name">Name (A to Z)</option>
            <option value="newest">Newest first</option>
          </select>
        </div>
      </div>
      <label className="mb-4 flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={available}
          onChange={(e) => applyFilters({ available: e.target.checked })}
          className="h-4 w-4 accent-accent"
        />
        Only mentors with a free slot
      </label>

      <ErrorMessage error={error} />
      {loading && <Spinner />}

      {!loading && !error && data && data.mentors.length === 0 && (
        <Card className="text-center">
          {expertise || available ? (
            <>
              <p className="mb-3 text-muted">No mentors match these filters.</p>
              <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
            </>
          ) : (
            <p className="text-muted">No mentors found.</p>
          )}
        </Card>
      )}

      {!loading && !error && data?.mentors.map((m) => (
        <MentorCard
          key={m.user_id}
          mentor={m}
          requested={requested.has(m.user_id)}
          connecting={connecting === m.user_id}
          note={notes[m.user_id]}
          onConnect={() => connect(m.user_id)}
        />
      ))}

      {/* Also shown past page 1, so a link to a page that no longer exists has a way back. */}
      {data && (data.total > data.limit || page > 1) && (
        <div className="mt-4 flex items-center justify-between">
          <Button variant="secondary" disabled={page <= 1 || loading} onClick={() => applyFilters({ page: Math.min(page - 1, totalPages) })}>Previous</Button>
          <span className="text-sm text-muted">Page {page} of {totalPages}</span>
          <Button variant="secondary" disabled={page >= totalPages || loading} onClick={() => applyFilters({ page: page + 1 })}>Next</Button>
        </div>
      )}
    </Page>
  )
}
