import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  BellRing,
  Building2,
  FileText,
  Fingerprint,
  KeyRound,
  Map as MapIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  ScrollText,
  SlidersHorizontal,
  Sun,
  UserCog,
  Users,
  FlaskConical,
} from 'lucide-react'
import { getMeta, listFlags } from '../data/api'
import { can, ROLE_LABEL, type Area } from '../data/roles'
import { SCHOOLS } from '../data/schools'
import { useAuth } from '../state/auth'
import { useSession, type Theme } from '../state/session'
import { fmtLong } from '../lib/format'
import { useApi } from './ui'

interface Item {
  to: string
  label: string
  icon: ReactNode
  area: Area
  /** only for this role, even if others hold the area */
  only?: 'CLASS_TEACHER'
  badge?: boolean
}

export function Layout() {
  const { session, prefs, setTerm, setSchool, setTheme, rules } = useSession()
  const meta = getMeta(session.schoolId)
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])

  const flags = useApi(['flags', session, rules], () => listFlags(session, rules))
  const myClass = session.role === 'CLASS_TEACHER'
  // Pages that show platform-wide data stay general: no school picker. Accounts and identification tests aren't per term, so they hide it.
  const general = ['/schools', '/map', '/accounts', '/identification'].some((p) => loc.pathname.startsWith(p))
  const showTerm = !['/accounts', '/identification'].some((p) => loc.pathname.startsWith(p))

  const main: Item[] = [
    { to: '/schools', label: 'All schools', icon: <Building2 size={18} />, area: 'schools' },
    { to: '/map', label: 'Map', icon: <MapIcon size={18} />, area: 'map' },
    { to: '/early-warning', label: 'Early warning', icon: <BellRing size={18} />, area: 'early-warning', badge: true },
    { to: '/overview', label: 'School overview', icon: <LayoutDashboard size={18} />, area: 'overview' },
    myClass
      ? { to: `/classes/${session.teacherClassId}`, label: 'My class register', icon: <Users size={18} />, area: 'classes' }
      : { to: '/classes', label: 'Classes', icon: <Users size={18} />, area: 'classes' },
    { to: '/reports', label: 'Term reports', icon: <FileText size={18} />, area: 'reports' },
    { to: '/rules', label: 'Absence rules', icon: <SlidersHorizontal size={18} />, area: 'rules' },
  ]
  const admin: Item[] = [
    { to: '/accounts', label: 'Accounts', icon: <UserCog size={18} />, area: 'accounts' },
    { to: '/capture', label: 'Capture & sync', icon: <Activity size={18} />, area: 'capture' },
    { to: '/identification', label: 'Identification tests', icon: <FlaskConical size={18} />, area: 'identification' },
    { to: '/enrolment', label: 'Enrolment & consent', icon: <Fingerprint size={18} />, area: 'enrolment' },
    { to: '/audit', label: 'Audit log', icon: <ScrollText size={18} />, area: 'audit' },
  ]
  const visible = (xs: Item[]) => xs.filter((i) => can(session.role, i.area))
  const link = (i: Item) => (
    <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
      {i.icon}
      {i.label}
      {i.badge && flags.data && flags.data.length > 0 && <span className="count">{flags.data.length}</span>}
    </NavLink>
  )
  const adminItems = visible(admin)
  const isAdmin = session.role === 'SYSTEM_ADMIN' || session.role === 'SCHOOL_ADMIN'

  const themes: { id: Theme; icon: ReactNode; label: string }[] = [
    { id: 'light', icon: <Sun size={16} />, label: 'Light' },
    { id: 'system', icon: <Monitor size={16} />, label: 'System' },
    { id: 'dark', icon: <Moon size={16} />, label: 'Dark' },
  ]

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <nav className="nav" aria-label="Main">
        <div className="brand">
          <div className="brand-mark">
            <Fingerprint size={20} />
          </div>
          <div>
            <strong>ConnectEd</strong>
            <span>Attendance analytics</span>
          </div>
        </div>
        {visible(main).map(link)}
        {adminItems.length > 0 && <div className="nav-section">{isAdmin ? 'Administration' : 'Records'}</div>}
        {adminItems.map(link)}
        <div className="nav-foot">
          Data as of {fmtLong(meta.asOf(session.termId))}.
          <br />
          English only. No biometric data is shown or stored here.
        </div>
        {user && (
          <div className="user-card">
            <div className="user-id">
              <span className="avatar" aria-hidden>
                {user.name
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()}
              </span>
              <div>
                <strong>{user.name}</strong>
                <span>{ROLE_LABEL[user.role]}</span>
              </div>
            </div>
            <div className="user-actions">
              <button className="nav-btn" onClick={() => navigate('/change-password')}>
                <KeyRound size={15} /> Password
              </button>
              <button
                className="nav-btn"
                onClick={() => {
                  signOut()
                  navigate('/login', { replace: true })
                }}
              >
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </div>
        )}
      </nav>
      {open && <div onClick={() => setOpen(false)} aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 40 }} />}

      <div className="main">
        <header className="topbar">
          <button className="btn icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <div>
            {session.role === 'SYSTEM_ADMIN' && !general ? (
              <label className="field school-pick">
                <span className="visually-hidden">School</span>
                <select className="select" value={session.schoolId} onChange={(e) => setSchool(e.target.value)} title="Switch the school you are viewing">
                  {SCHOOLS.map((sc) => (
                    <option key={sc.school_id} value={sc.school_id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="school">{general && session.role === 'SYSTEM_ADMIN' ? 'All schools' : meta.school.name}</div>
            )}
          </div>
          <span className="synthetic-pill" title={meta.note}>
            Synthetic data
          </span>
          <div className="spacer" />
          {showTerm && (
          <label className="field">
            <span className="visually-hidden">Term</span>
            <select className="select" value={prefs.termId} onChange={(e) => setTerm(e.target.value)}>
              {meta.terms.map((t) => (
                <option key={t.term_id} value={t.term_id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          )}
          <div className="seg hide-sm" role="group" aria-label="Theme">
            {themes.map((t) => (
              <button key={t.id} aria-pressed={prefs.theme === t.id} onClick={() => setTheme(t.id)} title={t.label} aria-label={t.label}>
                {t.icon}
              </button>
            ))}
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
