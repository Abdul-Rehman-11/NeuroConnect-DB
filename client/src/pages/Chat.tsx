import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, get, post } from '../api'
import { useAuth } from '../auth'
import { Button, ErrorMessage, Page, Spinner } from '../components/ui'

// A message as returned by GET /matches/:matchId/messages (a freshly sent one has no sender object).
type Message = {
  message_id: number
  sender_id: number
  content: string
  sent_at: string
  sender?: { user_id: number; display_name: string }
}
type MessagesResponse = { messages: Message[]; next_before: number | null }
// Just the parts of a connection we need: its status and the other person's name.
type Connection = {
  match_id: number
  status: 'pending' | 'accepted' | 'declined' | 'ended'
  mentor?: { display_name: string }
  mentee?: { display_name: string }
}

const PAGE_SIZE = 30 // messages per request
const MAX_LENGTH = 2000 // longest message the server accepts
const POLL_MS = 10_000 // how often to look for new messages
const REASON_MIN = 5 // report reason limits, same as the server
const REASON_MAX = 500

// The newest messages from the server replace the matching end of the list. Messages the server no
// longer returns (hidden by a moderator) disappear; older ones and ones sent meanwhile are kept.
function mergeLatest(current: Message[], latest: Message[]): Message[] {
  if (latest.length === 0) return current
  const first = latest[0].message_id
  const last = latest[latest.length - 1].message_id
  return [...current.filter((m) => m.message_id < first || m.message_id > last), ...latest]
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Chat between a mentee and a mentor. Keyed by match so opening another chat starts clean.
export default function Chat() {
  const { matchId } = useParams()
  return <ChatRoom key={matchId} matchId={Number(matchId)} />
}

function ChatRoom({ matchId }: { matchId: number }) {
  const { user } = useAuth()

  const [messages, setMessages] = useState<Message[]>([])
  const [nextBefore, setNextBefore] = useState<number | null>(null) // null = no older messages
  const [partner, setPartner] = useState<string | null>(null)
  const [ended, setEnded] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState<unknown>(null)

  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<unknown>(null)

  const [reportingId, setReportingId] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [reportError, setReportError] = useState('')
  const [reportNotes, setReportNotes] = useState<Record<number, string>>({})

  const listRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true) // true while the reader is at the newest message

  // First load: the latest messages, plus the connection (for the other person's name and status).
  useEffect(() => {
    let cancelled = false
    Promise.all([
      get<MessagesResponse>(`/matches/${matchId}/messages?limit=${PAGE_SIZE}`),
      get<{ sent: Connection[]; received: Connection[] }>('/mentors/connections').catch(() => null),
    ])
      .then(([page, connections]) => {
        if (cancelled) return
        const match = connections && [...connections.sent, ...connections.received].find((c) => c.match_id === matchId)
        setMessages(page.messages)
        setNextBefore(page.next_before)
        setPartner(match?.mentor?.display_name ?? match?.mentee?.display_name ?? null)
        setEnded(match?.status === 'ended')
        setLoaded(true)
      })
      .catch((err) => { if (!cancelled) setLoadError(err) })
    return () => { cancelled = true }
  }, [matchId])

  // Look for new messages every 10 seconds while this page is open.
  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    const timer = setInterval(() => {
      if (document.hidden) return
      get<MessagesResponse>(`/matches/${matchId}/messages?limit=${PAGE_SIZE}`)
        .then((page) => {
          if (cancelled) return
          setMessages((current) => mergeLatest(current, page.messages))
          setRefreshFailed(false)
        })
        .catch(() => { if (!cancelled) setRefreshFailed(true) })
    }, POLL_MS)
    return () => { cancelled = true; clearInterval(timer) }
  }, [loaded, matchId])

  // Keep the newest message in view, unless the reader scrolled up to older ones.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight
  }, [messages, loaded, ended])

  async function loadOlder() {
    if (nextBefore === null || loadingOlder) return
    stickToBottom.current = false
    setLoadingOlder(true)
    setOlderError(null)
    try {
      const page = await get<MessagesResponse>(`/matches/${matchId}/messages?limit=${PAGE_SIZE}&before=${nextBefore}`)
      setMessages((current) => {
        const have = new Set(current.map((m) => m.message_id))
        return [...page.messages.filter((m) => !have.has(m.message_id)), ...current]
      })
      setNextBefore(page.next_before)
    } catch (err) {
      setOlderError(err)
    } finally {
      setLoadingOlder(false)
    }
  }

  // Send the message. If it fails the text stays in the box; a 403 means the connection has ended.
  async function send() {
    const content = text.trim()
    if (!content || sending || ended) return
    setSending(true)
    setSendError(null)
    try {
      const { message } = await post<{ message: Message }>(`/matches/${matchId}/messages`, { content })
      setMessages((current) => (current.some((m) => m.message_id === message.message_id) ? current : [...current, message]))
      setText('')
      stickToBottom.current = true
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setEnded(true)
      else setSendError(err)
    } finally {
      setSending(false)
    }
  }

  function openReport(messageId: number) {
    setReportingId(messageId)
    setReason('')
    setReportError('')
    setReportNotes((notes) => { const { [messageId]: _removed, ...rest } = notes; return rest })
  }

  // Report a message. A repeat report (409) shows the server's message under the message.
  async function submitReport(messageId: number) {
    const trimmed = reason.trim()
    if (trimmed.length < REASON_MIN) {
      setReportError(`Please write at least ${REASON_MIN} characters.`)
      return
    }
    if (reportBusy) return
    setReportBusy(true)
    setReportError('')
    try {
      await post(`/messages/${messageId}/report`, { reason: trimmed })
      setReportNotes((notes) => ({ ...notes, [messageId]: 'Reported. A moderator will review it.' }))
      setReportingId(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setReportNotes((notes) => ({ ...notes, [messageId]: err.message }))
        setReportingId(null)
      } else {
        setReportError(err instanceof Error ? err.message : 'Something went wrong.')
      }
    } finally {
      setReportBusy(false)
    }
  }

  const isMentor = user?.role === 'mentor'

  return (
    <Page title={partner ? `Chat with ${partner}` : 'Chat'} back={false}>
      <Link
        to={isMentor ? '/inbox' : '/connections'}
        className="mb-4 inline-block text-sm font-medium text-accent underline underline-offset-4"
      >
        {isMentor ? 'Back to requests' : 'Back to my connections'}
      </Link>

      <ErrorMessage error={loadError} />
      {!loaded && !loadError && <Spinner />}

      {loaded && (
        <>
          {/* Scrollable and focusable, so keyboard users can read older messages. */}
          <div
            ref={listRef}
            onScroll={(e) => {
              const el = e.currentTarget
              stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
            role="log"
            aria-label="Messages"
            tabIndex={0}
            className="glass h-[55vh] overflow-y-auto rounded-2xl p-3 sm:p-4"
          >
            {nextBefore !== null && (
              <div className="mb-3 text-center">
                <Button variant="secondary" onClick={loadOlder} disabled={loadingOlder}>
                  {loadingOlder ? 'Loading...' : 'Load older messages'}
                </Button>
              </div>
            )}
            <ErrorMessage error={olderError} />

            {messages.length === 0 && (
              <p className="py-8 text-center text-muted">No messages yet. Say hello!</p>
            )}

            {messages.map((m) => {
              const mine = m.sender_id === user?.user_id
              const name = m.sender?.display_name ?? partner ?? 'The other person'
              return (
                <div key={m.message_id} className={`mb-3 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${mine ? 'bg-accent text-white' : 'bg-white/80 text-ink'}`}>
                    {!mine && <p className="text-xs font-medium text-muted">{name}</p>}
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-xs text-muted">
                    <time dateTime={m.sent_at}>{formatTime(m.sent_at)}</time>
                    {!mine && (
                      <button
                        type="button"
                        onClick={() => openReport(m.message_id)}
                        aria-label={`Report message from ${name}`}
                        className="font-medium text-accent underline underline-offset-4"
                      >
                        Report
                      </button>
                    )}
                  </div>

                  {reportNotes[m.message_id] && (
                    <p role="status" className="mt-1 text-xs text-muted">{reportNotes[m.message_id]}</p>
                  )}

                  {reportingId === m.message_id && (
                    <form
                      className="mt-2 w-full max-w-[85%] rounded-xl border border-white/70 bg-white/60 p-3"
                      onSubmit={(e) => { e.preventDefault(); void submitReport(m.message_id) }}
                    >
                      <label htmlFor={`reason-${m.message_id}`} className="mb-1.5 block text-sm font-medium">
                        Why are you reporting this message?
                      </label>
                      <textarea
                        id={`reason-${m.message_id}`}
                        rows={3}
                        maxLength={REASON_MAX}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        aria-invalid={reportError ? true : undefined}
                        className="field w-full rounded-xl px-3.5 py-2.5"
                      />
                      {reportError && <p role="alert" className="mt-1 text-sm text-danger">{reportError}</p>}
                      <div className="mt-2 flex gap-2">
                        <Button type="submit" disabled={reportBusy}>{reportBusy ? 'Sending...' : 'Send report'}</Button>
                        <Button type="button" variant="secondary" disabled={reportBusy} onClick={() => setReportingId(null)}>
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )
            })}
          </div>

          {refreshFailed && (
            <p role="status" className="mt-2 text-xs text-muted">Could not check for new messages. Trying again...</p>
          )}

          {ended ? (
            <div className="glass mt-4 rounded-2xl p-4 text-center">
              <p className="text-muted">This connection has ended. You can read the messages but not send new ones.</p>
            </div>
          ) : (
            <form className="mt-4" onSubmit={(e) => { e.preventDefault(); void send() }}>
              <label htmlFor="chat-text" className="mb-1.5 block text-sm font-medium">Your message</label>
              <textarea
                id="chat-text"
                rows={3}
                maxLength={MAX_LENGTH}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends; Shift+Enter adds a new line.
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                placeholder="Enter sends, Shift+Enter adds a new line"
                className="field w-full rounded-xl px-3.5 py-2.5"
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-xs text-muted">{text.length}/{MAX_LENGTH}</span>
                <Button type="submit" disabled={sending || !text.trim()}>{sending ? 'Sending...' : 'Send'}</Button>
              </div>
              <div className="mt-3"><ErrorMessage error={sendError} /></div>
            </form>
          )}
        </>
      )}
    </Page>
  )
}
