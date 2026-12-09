import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, homeFor } from '../auth'
import { useTheme } from '../theme'

// Navbar links for each role.
const linksFor = (role?: string): [string, string][] => {
  if (role === 'mentee') return [
    ['/search', 'Find a mentor'],
    ['/connections', 'My connections'],
    ['/resources', 'Resources'],
  ]
  if (role === 'mentor') return [
    ['/inbox', 'Requests'],
    ['/resources', 'Resources'],
    ['/resources/mine', 'My resources'],
    ['/mentor/status', 'My application'],
  ]
  if (role === 'admin') return [
    ['/dashboard', 'Dashboard'],
    ['/admin/mentors', 'Mentors'],
    ['/moderation/reports', 'Reports'],
    ['/moderation/resources', 'Resource review'],
    ['/admin/audit-log', 'Audit log'],
  ]
  if (role === 'moderator') return [
    ['/dashboard', 'Dashboard'],
    ['/admin/mentors', 'Mentors'],
    ['/moderation/reports', 'Reports'],
    ['/moderation/resources', 'Resource review'],
  ]
  return []
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 text-sm transition-colors ${isActive ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-white/70 hover:text-ink'}`

function Logo() {
  return (
    <span className="flex items-center gap-2">
      <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8">
        <rect width="32" height="32" rx="9" fill="var(--color-accent)" />
        <circle cx="11" cy="16" r="4.2" fill="none" stroke="var(--color-white)" strokeWidth="2.2" />
        <circle cx="21" cy="16" r="4.2" fill="none" stroke="var(--color-white)" strokeWidth="2.2" opacity=".75" />
      </svg>
      <span className="text-lg font-semibold tracking-tight text-ink">Neuro<span className="text-accent">Connect</span></span>
    </span>
  )
}

// Sun / moon button that switches between light and dark mode.
function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
      className="grid h-9 w-9 place-items-center rounded-full border border-white/80 bg-white/60 text-muted hover:bg-white hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {dark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />}
      </svg>
    </button>
  )
}

// Page frame: navbar on top, the current page (<Outlet />), and a footer with the safety link (BR18).
export default function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const links = linksFor(user?.role)

  // Close the mobile menu after moving to another page.
  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) { setLastPath(location.pathname); setOpen(false) }

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <header className="glass-bar sticky top-0 z-20">
        <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:gap-3">
          <Link to={user ? homeFor(user.role) : '/'} aria-label="NeuroConnect home"><Logo /></Link>

          <div className="ml-4 hidden flex-wrap items-center gap-1 lg:flex">
            {links.map(([to, label]) => <NavLink key={to} to={to} end className={navClass}>{label}</NavLink>)}
          </div>

          <div className="ml-auto flex items-center gap-2 text-sm">
            <ThemeToggle />
            <NavLink to="/safety" className="hidden rounded-lg px-3 py-1.5 font-medium text-danger hover:bg-danger-soft sm:block">Get help now</NavLink>
            {user ? (
              <>
                <NavLink to="/profile" className="hidden items-center gap-2 rounded-full border border-white/80 bg-white/60 py-1 pl-1 pr-3 hover:bg-white sm:flex">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-xs font-semibold text-white">
                    {user.display_name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="max-w-[9rem] truncate">{user.display_name}</span>
                </NavLink>
                <button className="hidden rounded-lg px-3 py-1.5 text-muted hover:bg-white/70 hover:text-ink sm:block" onClick={async () => { await logout(); navigate('/') }}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="whitespace-nowrap rounded-lg px-2 py-1.5 text-muted hover:text-ink sm:px-3">Log in</Link>
                <Link to="/register" className="whitespace-nowrap rounded-xl bg-accent px-3 py-2 font-medium text-white hover:bg-accent/90 sm:px-4">Join free</Link>
              </>
            )}
            {user && (
              <button
                className="rounded-lg border border-white/80 bg-white/60 px-3 py-1.5 lg:hidden"
                aria-expanded={open}
                aria-controls="mobile-menu"
                onClick={() => setOpen(!open)}
              >
                Menu
              </button>
            )}
          </div>
        </nav>
        {user && open && (
          <div id="mobile-menu" className="mx-auto flex max-w-6xl flex-col gap-1 px-4 pb-3 lg:hidden">
            {links.map(([to, label]) => <NavLink key={to} to={to} end className={navClass}>{label}</NavLink>)}
            <NavLink to="/profile" className={navClass}>Profile</NavLink>
            <NavLink to="/settings/communication" className={navClass}>Communication</NavLink>
            <NavLink to="/safety" className={navClass}>Safety and help</NavLink>
            <button className="rounded-lg px-3 py-1.5 text-left text-sm text-muted" onClick={async () => { await logout(); navigate('/') }}>Log out</button>
          </div>
        )}
      </header>

      <div id="main" className="flex-1"><Outlet /></div>

      <footer className="mt-12 border-t border-white/70 bg-white/40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted">
          <p>NeuroConnect is peer support, not a clinical service. Mentors do not diagnose or prescribe.</p>
          <div className="flex gap-4">
            <Link to="/safety" className="font-medium text-danger underline-offset-4 hover:underline">Safety and crisis help</Link>
            {user && <Link to="/settings/communication" className="hover:text-ink">Communication settings</Link>}
          </div>
        </div>
      </footer>
    </div>
  )
}
