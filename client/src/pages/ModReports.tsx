import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Button, Card, ErrorMessage, Page, Spinner } from '../components/ui'

type Status = 'open' | 'resolved' | 'dismissed'

type Report = {
  report_id: number
  reason: string
  status: string
  created_at: string
  reporter: {
    display_name: string
    email: string
  }
  message: {
    message_id: number
    content: string
    sent_at: string
    is_hidden: boolean
    sender: {
      display_name: string
    }
  }
}

type ReportResponse = {
  reports: Report[]
  page: number
  limit: number
  total: number
  totalPages: number
}

const statuses: { value: Status; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
]

export default function ModReports() {
  const [status, setStatus] = useState<Status>('open')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ReportResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const loadReports = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const result = await api<ReportResponse>(
        `/moderation/reports?status=${status}&page=${page}&limit=20`
      )
      setData(result)
    } catch (err) {
      setError(err)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [status, page])

  useEffect(() => {
    void loadReports()
  }, [loadReports])

  function changeStatus(nextStatus: Status) {
    setStatus(nextStatus)
    setPage(1)
  }

  return (
    <Page title="Moderation reports">
      <Card>
        <div className="mb-5 flex flex-wrap gap-2" aria-label="Report status">
          {statuses.map((item) => (
            <Button
              key={item.value}
              type="button"
              variant={status === item.value ? 'primary' : 'secondary'}
              aria-pressed={status === item.value}
              onClick={() => changeStatus(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <ErrorMessage error={error} />

        {loading && <Spinner label="Loading reports..." />}

        {!loading && !error && data && data.reports.length === 0 && (
          <p className="py-6 text-center text-muted">
            No {status} reports found.
          </p>
        )}

        {!loading && !error && data && data.reports.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="border-b border-line bg-accent-soft">
                  <tr>
                    <th scope="col" className="p-3">Report</th>
                    <th scope="col" className="p-3">Reported message</th>
                    <th scope="col" className="p-3">Sender</th>
                    <th scope="col" className="p-3">Reporter</th>
                    <th scope="col" className="p-3">Date</th>
                    <th scope="col" className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reports.map((report) => (
                    <tr key={report.report_id} className="border-b border-line last:border-0">
                      <td className="p-3">#{report.report_id}</td>
                      <td className="max-w-xs p-3">
                        <p className="break-words">{report.message.content}</p>
                        {report.message.is_hidden && (
                          <span className="mt-1 inline-block text-xs text-danger">
                            Hidden
                          </span>
                        )}
                      </td>
                      <td className="p-3">{report.message.sender.display_name}</td>
                      <td className="p-3">
                        <span className="block">{report.reporter.display_name}</span>
                        <span className="text-xs text-muted">{report.reporter.email}</span>
                      </td>
                      <td className="whitespace-nowrap p-3">
                        {new Date(report.created_at).toLocaleDateString()}
                      </td>
                      <td className="p-3">
                        <Link
                          to={`/moderation/reports/${report.report_id}`}
                          className="font-medium text-accent underline underline-offset-2"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted" aria-live="polite">
                Page {data.page} of {Math.max(data.totalPages, 1)} · {data.total} reports
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page >= data.totalPages || loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </Page>
  )
}