import { Link, Navigate } from 'react-router-dom'
import { homeFor, useAuth } from '../auth'
import { Spinner } from '../components/ui'

const FEATURES = [
  {
    title: 'Resources that fit today',
    text: 'Filter breathing, routine and calming exercises by how much time, energy and sensory tolerance you have right now.',
    icon: 'M4 6h16M7 12h10M10 18h4',
  },
  {
    title: 'Mentors who are checked',
    text: 'Every mentor is verified by a moderator before you can see them. Mentors share lived experience, not diagnoses.',
    icon: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z M9 12l2 2 4-4',
  },
  {
    title: 'You stay in control',
    text: 'Report any message that feels wrong. Moderators can hide it, and nothing is ever silently deleted.',
    icon: 'M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  },
]

const STEPS = [
  ['Create an account', 'Only an email and a display name. No diagnosis, no medical history.'],
  ['Find what helps', 'Browse low-effort resources and save the ones that work into your toolkit.'],
  ['Connect with a mentor', 'Send a request to a verified mentor and chat once they accept.'],
]

// Public home page for visitors (UC1). Signed-in users go straight to their own start page.
export default function Landing() {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (user) return <Navigate to={homeFor(user.role)} replace />

  return (
    <main>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-12 pt-12 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-sm text-accent">
            For neurodivergent adults in Pakistan
          </p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            A calm place to find support <span className="text-accent">that works for your brain.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted">
            NeuroConnect brings low-effort coping resources and verified mentors together, with moderation
            built in. Support, not treatment.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register" className="rounded-xl bg-accent px-6 py-3 font-medium text-white shadow-sm shadow-accent/30 hover:bg-accent/90">Create a free account</Link>
            <Link to="/login" className="rounded-xl border border-white/80 bg-white/70 px-6 py-3 font-medium hover:bg-white">I already have one</Link>
          </div>
          <p className="mt-6 text-sm text-muted">
            In crisis right now? <Link to="/safety" className="font-medium text-danger underline underline-offset-4">See helplines</Link>
          </p>
        </div>

        {/* A static illustration of the app: a resource card and a chat bubble. */}
        <div aria-hidden="true" className="relative">
          <div className="glass rounded-3xl p-6">
            <div className="mb-4 flex gap-2">
              {['Under 5 min', 'Low energy', 'Low sensory'].map((t) => (
                <span key={t} className="rounded-full bg-accent text-white px-3 py-1 text-xs">{t}</span>
              ))}
            </div>
            <div className="rounded-2xl border border-white/80 bg-white/80 p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-accent">Breathing</p>
              <p className="mt-1 text-lg font-semibold">Box breathing (4-4-4-4)</p>
              <p className="mt-2 text-sm text-muted">Breathe in for 4, hold for 4, out for 4, hold for 4. Trace a square with your finger.</p>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-muted">Saved by 12 people</span>
                <span className="rounded-lg bg-accent-soft px-3 py-1 text-xs font-medium text-accent">Saved</span>
              </div>
            </div>
            <div className="mt-4 ml-auto max-w-[80%] rounded-2xl rounded-br-sm bg-accent px-4 py-3 text-sm text-white">
              A visual timer on the desk helps me see time passing.
            </div>
            <p className="mt-1 text-right text-xs text-muted">Ayesha, verified mentor</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8">
        <div className="grid gap-4 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="glass rounded-2xl p-6">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-9 w-9 rounded-xl bg-accent-soft p-1.5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={f.icon} />
              </svg>
              <h2 className="mt-4 text-lg font-semibold">{f.title}</h2>
              <p className="mt-1 text-sm text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-4 rounded-2xl border border-white/70 bg-white/50 p-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-white">{i + 1}</span>
              <div>
                <p className="font-medium">{title}</p>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-6">
        <div className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-8">
          <div>
            <h2 className="text-xl font-semibold">Have lived experience to share?</h2>
            <p className="mt-1 text-muted">Register as a mentor. A moderator checks every application before it goes live.</p>
          </div>
          <Link to="/register" className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white hover:bg-accent/90">Become a mentor</Link>
        </div>
      </section>
    </main>
  )
}
