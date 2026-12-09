import { Card, Page } from '../components/ui'

const EMERGENCY = [
  ['Rescue (ambulance)', '1122'],
  ['Edhi ambulance', '115'],
  ['Police', '15'],
]

const HELPLINES = [
  ['Umang Pakistan', '0311-7786264', 'Free mental health helpline, 24/7'],
  ['National Mental Health Helpline', '1166', 'Government helpline that links callers to local services'],
]

const SIGNS = [
  ['Anxiety', 'Constant worry, a racing heart, tight chest, trouble sleeping, or avoiding places and people.'],
  ['Depression', 'Feeling low or empty most days, losing interest in things, very low energy, or feeling hopeless.'],
  ['Burnout or overload', 'Shutting down, meltdowns, being unable to start simple tasks, or needing to hide from noise and light.'],
]

// Safety page (BR18): reachable from every screen, also for visitors who are not signed in.
export default function Safety() {
  return (
    <Page title="Safety and crisis help" subtitle="NeuroConnect is peer support. It cannot help in an emergency.">
      <div role="alert" className="mb-6 rounded-2xl border border-danger/25 bg-danger-soft p-6">
        <h2 className="text-lg font-semibold text-danger">If you or someone else is in danger right now</h2>
        <p className="mt-1">Call emergency services or go to the nearest hospital emergency department.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {EMERGENCY.map(([name, num]) => (
            <a key={num} href={`tel:${num}`} className="rounded-xl bg-white px-4 py-2 font-medium text-danger shadow-sm hover:bg-white/80">
              {name}: <span className="tabular-nums">{num}</span>
            </a>
          ))}
        </div>
      </div>

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">Talk to someone</h2>
        <ul className="mt-3 divide-y divide-line/70">
          {HELPLINES.map(([name, num, note]) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="font-medium">{name}</p>
                <p className="text-sm text-muted">{note}</p>
              </div>
              <a href={`tel:${num.replace(/-/g, '')}`} className="rounded-xl bg-accent px-4 py-2 font-medium tabular-nums text-white hover:bg-accent/90">{num}</a>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Numbers and hours can change. Please check them with the provider before you rely on them.</p>
      </Card>

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">Signs to look out for</h2>
        <p className="mt-1 text-sm text-muted">If these last for weeks or get in the way of daily life, please talk to a doctor, psychologist or psychiatrist.</p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {SIGNS.map(([t, d]) => (
            <div key={t} className="rounded-xl border border-white/80 bg-white/60 p-4">
              <dt className="font-medium">{t}</dt>
              <dd className="mt-1 text-sm text-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">What mentors can and cannot do</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          <li>Mentors share their own experience and practical tips.</li>
          <li>Mentors do not diagnose, prescribe medicine or give clinical advice.</li>
          <li>Nobody should ask for your phone number, address or money. If they do, report the message.</li>
          <li>Moderators review every report and can hide messages or suspend accounts.</li>
        </ul>
      </Card>
    </Page>
  )
}
