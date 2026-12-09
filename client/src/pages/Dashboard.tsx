import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../api'
import { useAuth } from '../auth'
import { ErrorMessage, Page, Spinner, Stat } from '../components/ui'

type Stats = {
  mentees: number
  approved_mentors: number
  pending_applications: number
  active_matches: number
  pending_requests: number
  messages: number
  open_reports: number
  published_resources: number
  resources_in_review: number
  saves: number
}

// Admin / moderator start page: one row from the v_platform_stats view.
export default function Dashboard() {
  const { user } = useAuth()
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => { get<{ stats: Stats }>('/admin/stats').then((d) => setStats(d.stats)).catch(setError) }, [])

  const todo = stats ? [
    { n: stats.pending_applications, text: 'mentor applications to review', to: '/admin/mentors' },
    { n: stats.open_reports, text: 'open reports', to: '/moderation/reports' },
    { n: stats.resources_in_review, text: 'resources waiting for review', to: '/moderation/resources' },
  ] : []

  return (
    <Page wide title={`Hello, ${user?.display_name ?? ''}`} subtitle="What is happening on NeuroConnect right now.">
      <ErrorMessage error={error} />
      {!stats && !error && <Spinner />}
      {stats && (
        <>
          <section aria-label="Needs your attention" className="mb-8 grid gap-3 md:grid-cols-3">
            {todo.map((t) => (
              <Link key={t.to} to={t.to} className={`flex items-center gap-4 rounded-2xl border p-5 transition-colors ${t.n > 0
                ? 'border-warn/30 bg-warn-soft hover:border-warn/60'
                : 'border-white/70 bg-white/50 hover:border-accent/40'}`}>
                <span className={`text-3xl font-semibold tabular-nums ${t.n > 0 ? 'text-warn' : 'text-muted'}`}>{t.n}</span>
                <span className="text-sm">{t.text}</span>
              </Link>
            ))}
          </section>

          <h2 className="mb-3 text-lg font-semibold">Platform at a glance</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Mentees" value={stats.mentees} />
            <Stat label="Approved mentors" value={stats.approved_mentors} />
            <Stat label="Active connections" value={stats.active_matches} hint={`${stats.pending_requests} requests waiting`} />
            <Stat label="Messages sent" value={stats.messages} />
            <Stat label="Published resources" value={stats.published_resources} />
            <Stat label="Resources saved" value={stats.saves} hint="Across all toolkits" />
            <Stat label="Open reports" value={stats.open_reports} />
            <Stat label="Applications pending" value={stats.pending_applications} />
          </div>
        </>
      )}
    </Page>
  )
}
