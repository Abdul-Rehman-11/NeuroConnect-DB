import { useEffect, useState } from 'react'
import { api, get } from '../api'
import { CONTACT_LABELS, REPLY_LABELS, type CommPrefs as Saved, type Contact, type ReplyTime } from '../commPrefs'
import { Button, Card, ErrorMessage, Page, Spinner } from '../components/ui'

const NOTE_MAX = 200

// How the logged-in user likes to communicate. Mentors' choices show on their cards in search.
export default function CommPrefs() {
  const [contact, setContact] = useState<Contact | ''>('')
  const [replyTime, setReplyTime] = useState<ReplyTime | ''>('')
  const [note, setNote] = useState('')

  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [missing, setMissing] = useState('')
  const [saved, setSaved] = useState(false)

  // Start from what is already saved (nothing saved yet comes back as null).
  useEffect(() => {
    let cancelled = false
    get<{ communication: Saved | null }>('/me/communication')
      .then((d) => {
        if (cancelled) return
        if (d.communication) {
          setContact(d.communication.contact)
          setReplyTime(d.communication.reply_time)
          setNote(d.communication.note ?? '')
        }
        setLoaded(true)
      })
      .catch((err) => { if (!cancelled) setLoadError(err) })
    return () => { cancelled = true }
  }, [])

  // Any edit hides the old "saved" message.
  function edited() {
    setSaved(false)
    setMissing('')
  }

  async function save() {
    if (saving) return
    if (!contact || !replyTime) {
      setMissing('Please choose both how you like to be contacted and how quickly you usually reply.')
      return
    }
    setSaving(true)
    setSaveError(null)
    setSaved(false)
    try {
      await api('/me/communication', {
        method: 'PUT',
        body: { contact, reply_time: replyTime, ...(note.trim() ? { note: note.trim() } : {}) },
      })
      setSaved(true)
    } catch (err) {
      setSaveError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Page title="Communication preferences">
      <ErrorMessage error={loadError} />
      {!loaded && !loadError && <Spinner />}

      {loaded && (
        <Card>
          <p className="mb-5 text-sm text-muted">
            Tell others how you like to communicate. Mentors' choices appear on their cards when mentees search,
            so everyone knows what to expect.
          </p>

          <form onSubmit={(e) => { e.preventDefault(); void save() }}>
            <div className="mb-4">
              <label htmlFor="pref-contact" className="mb-1.5 block text-sm font-medium">How I like to be contacted</label>
              <select
                id="pref-contact"
                value={contact}
                onChange={(e) => { setContact(e.target.value as Contact | ''); edited() }}
                className="field w-full rounded-xl px-3.5 py-2.5"
              >
                <option value="">Choose...</option>
                {(Object.keys(CONTACT_LABELS) as Contact[]).map((key) => (
                  <option key={key} value={key}>{CONTACT_LABELS[key]}</option>
                ))}
              </select>
            </div>

            <div className="mb-4">
              <label htmlFor="pref-reply" className="mb-1.5 block text-sm font-medium">How quickly I usually reply</label>
              <select
                id="pref-reply"
                value={replyTime}
                onChange={(e) => { setReplyTime(e.target.value as ReplyTime | ''); edited() }}
                className="field w-full rounded-xl px-3.5 py-2.5"
              >
                <option value="">Choose...</option>
                {(Object.keys(REPLY_LABELS) as ReplyTime[]).map((key) => (
                  <option key={key} value={key}>{REPLY_LABELS[key]}</option>
                ))}
              </select>
            </div>

            <div className="mb-4">
              <label htmlFor="pref-note" className="mb-1.5 block text-sm font-medium">A note for others (optional)</label>
              <textarea
                id="pref-note"
                rows={3}
                maxLength={NOTE_MAX}
                value={note}
                onChange={(e) => { setNote(e.target.value); edited() }}
                placeholder="For example: I need a little time to think before replying."
                className="field w-full rounded-xl px-3.5 py-2.5"
              />
              <p className="mt-1 text-right text-xs text-muted">{note.length}/{NOTE_MAX}</p>
            </div>

            {missing && <p role="alert" className="mb-4 rounded-xl bg-danger-soft/80 px-3.5 py-2.5 text-sm text-danger">{missing}</p>}
            <ErrorMessage error={saveError} />
            {saved && <p role="status" className="mb-4 text-sm font-medium text-accent">Preferences saved.</p>}

            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save preferences'}</Button>
          </form>
        </Card>
      )}
    </Page>
  )
}
