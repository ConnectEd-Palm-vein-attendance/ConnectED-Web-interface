import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity,
  BellRing,
  FileText,
  Fingerprint,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  ScrollText,
  SlidersHorizontal,
  Sun,
  Users,
  FlaskConical,
} from 'lucide-react'
import { getMeta, listFlags, ROLE_LABEL } from '../data/api'
import type { Role } from '../data/types'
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
  const { session, prefs, setRole, setTerm, setTheme, rules } = useSession()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])

  const flags = useApi(['flags', session, rules], () => listFlags(session, rules))
  const myClass = session.role === 'CLASS_TEACHER'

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
            <span>Attendance analytics</span>
          </div>
        </div>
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
          <div>
            <div className="school">{meta.school.name}</div>
          </div>
          <span className="synthetic-pill" title={meta.note}>
            Synthetic data
          </span>
          <div className="spacer" />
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
          <label className="field">
            <span className="visually-hidden">Viewing as</span>
            <select className="select" value={prefs.role} onChange={(e) => setRole(e.target.value as Role)} title="Preview the dashboard as another role">
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                <option key={r} value={r}>
                  View as: {ROLE_LABEL[r]}
                  {r === 'CLASS_TEACHER' ? ' (Grade 5)' : ''}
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
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
