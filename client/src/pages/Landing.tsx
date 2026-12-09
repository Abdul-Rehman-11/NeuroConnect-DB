import { Link, Navigate } from 'react-router-dom'
import { homeFor, useAuth } from '../auth'
import { Spinner } from '../components/ui'

// Three points, one short line each, so the page can be read at a glance.
const POINTS = [
  { title: 'Resources for today', text: 'Filter by time, energy and noise.', icon: 'M4 6h16M7 12h10M10 18h4' },
  { title: 'Checked mentors', text: 'Every mentor is verified first.', icon: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3zM9 12l2 2 4-4' },
  { title: 'You are in control', text: 'Report anything that feels wrong.', icon: 'M12 21s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.6-7 10-7 10z' },
]

// Calm decorative mark: soft rings, like a breathing exercise. Static on purpose.
function Rings() {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 200" className="mx-auto h-28 w-28 sm:h-32 sm:w-32">
      <defs>
        <radialGradient id="ring-fill" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity=".35" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill="url(#ring-fill)" />
      <circle cx="100" cy="100" r="72" fill="none" stroke="var(--color-accent)" strokeOpacity=".25" strokeWidth="2" />
      <circle cx="100" cy="100" r="50" fill="none" stroke="var(--color-accent)" strokeOpacity=".45" strokeWidth="2" />
      <circle cx="100" cy="100" r="28" fill="var(--color-accent)" fillOpacity=".9" />
      <circle cx="91" cy="100" r="8" fill="none" stroke="var(--color-white)" strokeWidth="3" />
      <circle cx="109" cy="100" r="8" fill="none" stroke="var(--color-white)" strokeWidth="3" strokeOpacity=".75" />
    </svg>
  )
}

// Public home page for visitors (UC1). Signed-in users go straight to their own start page.
// Kept short on purpose: one message, one main button, three points.
export default function Landing() {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (user) return <Navigate to={homeFor(user.role)} replace />

  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 pt-14 text-center sm:pt-20">
      <Rings />

      <h1 className="mt-8 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
        Support that works<br /><span className="text-accent">for your brain.</span>
      </h1>
      <p className="mx-auto mt-4 max-w-md text-lg text-muted">
        Calm resources and verified mentors for neurodivergent adults.
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/register" className="rounded-xl bg-accent px-7 py-3 font-medium text-white shadow-sm shadow-accent/30 hover:bg-accent/90">
          Get started
        </Link>
        <Link to="/login" className="rounded-xl border border-white/80 bg-white/60 px-7 py-3 font-medium hover:bg-white">
          Log in
        </Link>
      </div>

      <ul className="mt-16 grid gap-3 text-left sm:grid-cols-3">
        {POINTS.map((p) => (
          <li key={p.title} className="glass flex items-start gap-3 rounded-2xl p-4">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-9 w-9 shrink-0 rounded-xl bg-accent-soft p-2 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={p.icon} />
            </svg>
            <div>
              <p className="font-medium leading-snug">{p.title}</p>
              <p className="text-sm text-muted">{p.text}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-10 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
        <Link to="/safety" className="font-medium text-danger underline-offset-4 hover:underline">In crisis? Get help now →</Link>
        <Link to="/register" className="text-muted underline-offset-4 hover:text-ink hover:underline">Want to mentor? Apply →</Link>
      </div>
    </main>
  )
}
