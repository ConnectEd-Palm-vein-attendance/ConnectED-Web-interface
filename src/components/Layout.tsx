// Implements: FR-09, SC-English-Only-Reporting-Interface
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  BellRing,
  ChevronDown,
  KeyRound,
  LogOut,
  UserCog,
  FileText,
  Fingerprint,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Monitor,
  Moon,
  ScrollText,
  SlidersHorizontal,
  Sun,
  Users,
  FlaskConical,
} from 'lucide-react'
import { getMeta, listFlags } from '../data/api'
import type { Role } from '../data/types'
import { useAuth } from '../auth/AuthProvider'
import { useSession, type Theme } from '../state/session'
import { fmtLong } from '../lib/format'
import { useApi } from './ui'

const meta = getMeta()

interface Item {
  to: string
  label: string
  icon: ReactNode
  roles: Role[]
  badge?: boolean
}

export function Layout() {
  const { session, prefs, setTerm, setTheme, setSchool, schoolMeta, rules, termLocked } = useSession()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  useEffect(() => {
    setOpen(false)
    setMenu(false)
  }, [loc.pathname])
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu])
  const initials = (user?.name ?? '?')
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  const onSignOut = () => {
    navigate('/sign-in', { replace: true })
    signOut('USER')
  }

  const flags = useApi(['flags', session, rules], () => listFlags(session, rules))
  const myClass = session.role === 'CLASS_TEACHER'

  const isAdmin = session.role === 'ADMIN'
  const network: Item[] = [{ to: '/network', label: 'Network map', icon: <MapIcon size={18} />, roles: ['ADMIN'] }]
  const main: Item[] = [
    { to: '/early-warning', label: 'Early warning', icon: <BellRing size={18} />, roles: ['HEAD_TEACHER', 'CLASS_TEACHER', 'COUNSELLOR', 'ADMIN'], badge: true },
    { to: '/overview', label: 'School overview', icon: <LayoutDashboard size={18} />, roles: ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'] },
    myClass
      ? { to: `/classes/${session.teacherClassId}`, label: 'My class register', icon: <Users size={18} />, roles: ['CLASS_TEACHER'] }
      : { to: '/classes', label: 'Classes', icon: <Users size={18} />, roles: ['HEAD_TEACHER', 'ADMIN'] },
    { to: '/reports', label: 'Term reports', icon: <FileText size={18} />, roles: ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'] },
    { to: '/rules', label: 'Absence rules', icon: <SlidersHorizontal size={18} />, roles: ['HEAD_TEACHER', 'ADMIN'] },
  ]
  const admin: Item[] = [
    { to: '/capture', label: 'Capture & sync', icon: <Activity size={18} />, roles: ['ADMIN'] },
    { to: '/identification', label: 'Identification tests', icon: <FlaskConical size={18} />, roles: ['ADMIN'] },
    { to: '/enrolment', label: 'Enrolment & consent', icon: <Fingerprint size={18} />, roles: ['ADMIN'] },
    { to: '/audit', label: 'Audit log', icon: <ScrollText size={18} />, roles: ['HEAD_TEACHER', 'ADMIN'] },
    { to: '/users', label: 'User accounts', icon: <UserCog size={18} />, roles: ['ADMIN'] },
  ]
  const visible = (xs: Item[]) => xs.filter((i) => i.roles.includes(session.role))
  const link = (i: Item) => (
    <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
      {i.icon}
      {i.label}
      {i.badge && flags.data && flags.data.length > 0 && <span className="count">{flags.data.length}</span>}
    </NavLink>
  )
  const adminItems = visible(admin)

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
            <span>{isAdmin ? `${meta.network} network` : 'Attendance analytics'}</span>
          </div>
        </div>
        {visible(network).map(link)}
        {isAdmin && (
          <div className="nav-section" title={schoolMeta.school.name}>
            Selected school
          </div>
        )}
        {visible(main).map(link)}
        {adminItems.length > 0 && <div className="nav-section">{session.role === 'ADMIN' ? 'Administration' : 'Records'}</div>}
        {adminItems.map(link)}
        <div className="nav-foot">
          Data as of {fmtLong(meta.asOf(session.termId))}.
          <br />
          English only. No biometric data is shown or stored here.
        </div>
      </nav>
      {open && <div onClick={() => setOpen(false)} aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 40 }} />}

      <div className="main">
        <header className="topbar">
          <button className="btn icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          {isAdmin ? (
            <label className="field school-pick">
              <span className="visually-hidden">School</span>
              <select className="select" value={session.schoolId} onChange={(e) => setSchool(e.target.value)}>
                {[...new Set(meta.schools.map((x) => x.country))].map((country) => (
                  <optgroup key={country} label={country}>
                    {meta.schools
                      .filter((x) => x.country === country)
                      .map((x) => (
                        <option key={x.school_id} value={x.school_id}>
                          {x.name}
                          {x.pilot ? ' (pilot)' : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : (
            <div>
              <div className="school">{schoolMeta.school.name}</div>
            </div>
          )}
          <span className="synthetic-pill" title={schoolMeta.note}>
            Synthetic data
          </span>
          <div className="spacer" />
          <label className="field">
            <span className="visually-hidden">Term</span>
            <select
              className="select"
              value={prefs.termId}
              onChange={(e) => setTerm(e.target.value)}
              disabled={termLocked}
              title={termLocked ? 'Counsellors work from the current risk list only.' : undefined}
            >
              {meta.terms.map((t) => (
                <option key={t.term_id} value={t.term_id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="seg hide-sm" role="group" aria-label="Theme">
            {themes.map((t) => (
              <button key={t.id} aria-pressed={prefs.theme === t.id} onClick={() => setTheme(t.id)} title={t.label} aria-label={t.label}>
                {t.icon}
              </button>
            ))}
          </div>
          <div className="user-menu">
            <button className="user-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" aria-label={`Account: ${user?.name}`}>
              <span className="avatar" aria-hidden>
                {initials}
              </span>
              <span className="who hide-sm">
                <b>{user?.name}</b>
                <small>{user?.title}</small>
              </span>
              <ChevronDown size={14} aria-hidden />
            </button>
            {menu && (
              <>
                <div className="menu-scrim" onClick={() => setMenu(false)} aria-hidden />
                <div className="menu" role="menu">
                  <div className="menu-head">
                    <b>{user?.name}</b>
                    <span>{user?.title}</span>
                    <span className="muted">{user?.email}</span>
                  </div>
                  <NavLink to="/account" role="menuitem">
                    <KeyRound size={16} aria-hidden /> Account &amp; password
                  </NavLink>
                  <button role="menuitem" onClick={onSignOut}>
                    <LogOut size={16} aria-hidden /> Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
