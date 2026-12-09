
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, get, patch, ApiError } from '../api'
import { Button, Card, ErrorMessage, Page, Spinner } from '../components/ui'

type Status = 'pending' | 'accepted' | 'declined' | 'ended'

type Sent = {
  match_id: number
  status: Status
  requested_at: string
  mentor: { user_id: number; display_name: string }
}

const badge: Record<Status, string> = {
  pending: 'bg-white/60 text-muted border border-white/70',
  accepted: 'bg-accent text-white',
  declined: 'bg-danger-soft/80 text-danger',
  ended: 'bg-white/60 text-muted border border-white/70',
}

export default function Connections() {
  const [sent, setSent] = useState<Sent[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)

  function load() {
    get<{ sent: Sent[] }>('/mentors/connections')
      .then((d) => setSent(d.sent))
      .catch(setError)
  }

  useEffect(() => {
    load()
  }, [])

  async function endConnection(matchId: number) {
    if (busyId !== null) return

    setBusyId(matchId)
    setError(null)

    try {
      await patch(`/mentors/connections/${matchId}/end`)
      setConfirmId(null)
      load()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConfirmId(null)
        load()
      } else {
        setError(err)
      }
    } finally {
      setBusyId(null)
    }
  }

  // Take back a pending request. The row disappears; if the mentor answered meanwhile (409), show why.
  async function cancelRequest(matchId: number) {
    if (busyId !== null) return

    setBusyId(matchId)
    setError(null)

    try {
      await api(`/mentors/connections/${matchId}`, { method: 'DELETE' })
      setConfirmId(null)
      setSent((rows) => rows && rows.filter((r) => r.match_id !== matchId))
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConfirmId(null)
        load()
      }
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Page title="My connections">
      <ErrorMessage error={error} />
      {!sent && !error && <Spinner />}

      {sent && sent.length === 0 && (
        <Card className="text-center">
          <p className="text-muted">You haven't requested any mentors yet.</p>
          <Link to="/search" className="mt-2 inline-block font-medium text-accent underline">
            Find a mentor
          </Link>
        </Card>
      )}

      {sent?.map((c) => (
        <Card key={c.match_id} className="mb-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-semibold">{c.mentor.display_name}</h3>
              <p className="text-xs text-muted">
                Requested {new Date(c.requested_at).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`rounded-full px-3 py-1 text-sm font-medium capitalize ${badge[c.status]}`}>
                {c.status}
              </span>

              {c.status === 'accepted' && (
                <Link
                  to={`/chat/${c.match_id}`}
                  className="font-medium text-accent underline underline-offset-4"
                >
                  Message
                </Link>
              )}
            </div>
          </div>

          {c.status === 'accepted' && (
            <div className="mt-4">
              {confirmId === c.match_id ? (
                <div className="rounded-xl border border-danger/30 p-3">
                  <p className="mb-3 text-sm">
                    Are you sure you want to end this connection?
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="danger"
                      disabled={busyId !== null}
                      onClick={() => endConnection(c.match_id)}
                    >
                      {busyId === c.match_id ? 'Ending...' : 'Confirm'}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busyId !== null}
                      onClick={() => setConfirmId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="danger"
                  disabled={busyId !== null}
                  onClick={() => setConfirmId(c.match_id)}
                >
                  End connection
                </Button>
              )}
            </div>
          )}

          {c.status === 'pending' && (
            <div className="mt-4">
              {confirmId === c.match_id ? (
                <div className="rounded-xl border border-danger/30 p-3">
                  <p className="mb-3 text-sm">Are you sure you want to cancel this request?</p>
                  <div className="flex gap-2">
                    <Button variant="danger" disabled={busyId !== null} onClick={() => cancelRequest(c.match_id)}>
                      {busyId === c.match_id ? 'Cancelling...' : 'Yes, cancel request'}
                    </Button>
                    <Button variant="secondary" disabled={busyId !== null} onClick={() => setConfirmId(null)}>
                      Keep request
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="secondary" disabled={busyId !== null} onClick={() => setConfirmId(c.match_id)}>
                  Cancel request
                </Button>
              )}
            </div>
          )}
        </Card>
      ))}
    </Page>
  )
}
