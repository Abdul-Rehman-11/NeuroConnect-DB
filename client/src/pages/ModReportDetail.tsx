import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Button, Card, ErrorMessage, Page, Spinner } from '../components/ui'

type Report = {
  report_id: number
  reason: string
  status: string
  created_at: string
  reporter: {
    user_id: number
    display_name: string
    email: string
  }
  message: {
    message_id: number
    match_id: number
    content: string
    sent_at: string
    is_hidden: boolean
    sender: {
      user_id: number
      display_name: string
      email: string
      account_status: string
    }
  }
  other_reports_count: number
}

type ReportResponse = { report: Report }
type Confirmation = 'hide' | 'suspend' | null

export default function ModReportDetail() {
  const { id } = useParams<{ id: string }>()
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation>(null)
  const [success, setSuccess] = useState('')

  const loadReport = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const result = await api<ReportResponse>(`/moderation/reports/${id}`)
      setReport(result.report)
    } catch (err) {
      setError(err)
      setReport(null)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  async function performAction(action: 'hide' | 'suspend' | 'resolve' | 'dismiss') {
    if (!report || busy) return

    setBusy(true)
    setActionError(null)
    setSuccess('')
    try {
      if (action === 'hide') {
        await api(`/moderation/messages/${report.message.message_id}/hide`, {
          method: 'POST',
        })
        setSuccess('Message hidden successfully.')
      } else if (action === 'suspend') {
        await api(`/moderation/users/${report.message.sender.user_id}/suspend`, {
          method: 'POST',
        })
        setSuccess('Sender suspended successfully.')
      } else {
        await api(`/moderation/reports/${report.report_id}`, {
          method: 'PATCH',
          body: { action },
        })
        setSuccess(action === 'resolve' ? 'Report resolved successfully.' : 'Report dismissed successfully.')
      }

      setConfirmation(null)
      await loadReport()
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  const reviewed = report?.status === 'resolved' || report?.status === 'dismissed'

  return (
    <Page title="Report details" back={false}>
      <div className="mb-4">
        <Link
          to="/moderation/reports"
          className="text-sm font-medium text-accent underline underline-offset-2"
        >
          ← Back to reports
        </Link>
      </div>

      {loading && <Spinner label="Loading report..." />}
      <ErrorMessage error={error} />

      {!loading && report && (
        <div className="space-y-4">
          {success && (
            <p role="status" className="rounded-lg border border-line bg-accent-soft p-3 text-sm">
              {success}
            </p>
          )}

          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Report #{report.report_id}</h2>
              <span className="rounded-full bg-accent-soft px-3 py-1 text-sm capitalize">
                {report.status.replace('_', ' ')}
              </span>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-muted">Reporter</dt>
                <dd className="font-medium">{report.reporter.display_name}</dd>
                <dd className="text-sm text-muted">{report.reporter.email}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Date reported</dt>
                <dd>{new Date(report.created_at).toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Reason</dt>
                <dd className="font-medium">{report.reason}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Other reports for this message</dt>
                <dd>{report.other_reports_count}</dd>
              </div>
            </dl>
          </Card>

          <Card>
            <h2 className="mb-3 text-lg font-semibold">Reported message</h2>
            <p className="whitespace-pre-wrap break-words rounded-lg border border-line p-4">
              {report.message.content}
            </p>
            <p className="mt-3 text-sm text-muted">
              Sent: {new Date(report.message.sent_at).toLocaleString()}
            </p>
            {report.message.is_hidden && (
              <p className="mt-2 text-sm font-medium text-danger">This message is already hidden.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-lg font-semibold">Sender</h2>
            <p className="font-medium">{report.message.sender.display_name}</p>
            <p className="text-sm text-muted">{report.message.sender.email}</p>
            <p className="mt-1 text-sm">
              Account status: <span className="capitalize">{report.message.sender.account_status}</span>
            </p>
          </Card>

          <Card>
            <h2 className="mb-3 text-lg font-semibold">Moderation actions</h2>
            <ErrorMessage error={actionError} />

            {confirmation && (
              <div className="mb-4 rounded-lg border border-line bg-accent-soft p-4">
                <p className="font-medium">
                  {confirmation === 'hide'
                    ? 'Are you sure you want to hide this message?'
                    : 'Are you sure you want to suspend this sender?'}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {confirmation === 'hide'
                    ? 'The reported message will be hidden from the conversation.'
                    : 'The sender account will be suspended.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="danger"
                    disabled={busy}
                    onClick={() => void performAction(confirmation)}
                  >
                    {busy ? 'Working...' : 'Confirm'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setConfirmation(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="danger"
                disabled={busy || reviewed || report.message.is_hidden || confirmation !== null}
                onClick={() => setConfirmation('hide')}
              >
                Hide message
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={busy || reviewed || report.message.sender.account_status === 'suspended' || confirmation !== null}
                onClick={() => setConfirmation('suspend')}
              >
                Suspend sender
              </Button>
              <Button
                type="button"
                disabled={busy || reviewed || confirmation !== null}
                onClick={() => void performAction('resolve')}
              >
                Resolve
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy || reviewed || confirmation !== null}
                onClick={() => void performAction('dismiss')}
              >
                Dismiss
              </Button>
            </div>
            {reviewed && (
              <p className="mt-3 text-sm text-muted">
                This report has already been reviewed. No further actions are available.
              </p>
            )}
          </Card>
        </div>
      )}
    </Page>
  )
}