// Implements: FR-08, NFR-01, NFR-04
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import {
  Activity,
  ArrowRight,
  BellRing,
  FileText,
  Fingerprint,
  LayoutDashboard,
  MapPin,
  ScrollText,
  Users,
} from 'lucide-react'
import { AccessDenied, getMeta, watchNetwork, type NetworkState } from '../data/api'
import { NETWORK_THRESHOLDS, type SchoolStatus, type SchoolSummary, type TermSummary } from '../data/network'
import type { School } from '../data/types'
import { useSession } from '../state/session'
import { Card, Denied, PageHead, Tile, Tip } from '../components/ui'
import { SchoolMap, type Pin } from '../components/SchoolMap'
import { fmtLong, fmtMinutes, fmtShort, pct, pp } from '../lib/format'

const meta = getMeta()

const STATUS: Record<SchoolStatus, { label: string; tone: string }> = {
  attention: { label: 'Needs attention', tone: 'high' },
  watch: { label: 'Watch', tone: 'watch' },
  ok: { label: 'On track', tone: 'ok' },
}
const ORDER: Record<SchoolStatus, number> = { attention: 0, watch: 1, ok: 2 }
const GENDER = { MIXED: 'Mixed', GIRLS: 'Girls', BOYS: 'Boys' } as const
const LEVEL = { PRIMARY: 'Primary', SECONDARY: 'Secondary' } as const
const WHERE = {
  high: 'Pin is at the school’s town, as its Angaza page or a directory states.',
  medium: 'Pin is approximate: placed at the nearest named town or village.',
  low: 'Pin position is illustrative.',
} as const

const countries = [...new Set(meta.schools.map((s) => s.country))]

export default function Network() {
  const { session, rulesBySchool, setSchool } = useSession()
  const navigate = useNavigate()
  const [state, setState] = useState<NetworkState | null>(null)
  const [denied, setDenied] = useState<string | null>(null)
  const [country, setCountry] = useState<string>('all')

  useEffect(() => {
    try {
      setDenied(null)
      return watchNetwork(session, rulesBySchool, setState)
    } catch (e) {
      if (e instanceof AccessDenied) setDenied(e.message)
      else throw e
    }
  }, [session, rulesBySchool])

  const term = meta.terms.find((t) => t.term_id === session.termId)!
  const rows = state?.rows
  const at = (id: string): [SchoolSummary, TermSummary] | null => {
    const s = rows?.get(id)
    return s ? [s, s.byTerm[session.termId]] : null
  }

  const shown = useMemo(() => meta.schools.filter((s) => country === 'all' || s.country === country), [country])
  const pins: Pin[] = useMemo(
    () =>
      shown.map((school) => {
        const s = rows?.get(school.school_id)?.byTerm[session.termId]
        return { school, status: s?.status ?? null, label: s ? `${pct(s.termRate)} attendance` : 'figures loading' }
      }),
    [shown, rows, session.termId],
  )

  if (denied) return <Denied message={denied} />

  // Network totals over the schools in view.
  const ready = shown.map((s) => at(s.school_id)).filter((x): x is [SchoolSummary, TermSummary] => x !== null)
  const learners = ready.reduce((a, [s]) => a + s.learners, 0)
  const marked = ready.reduce((a, [, t]) => a + t.marked, 0)
  const attended = ready.reduce((a, [, t]) => a + (t.termRate / 100) * t.marked, 0)
  const flagged = ready.reduce((a, [, t]) => a + t.flagged, 0)
  const high = ready.reduce((a, [, t]) => a + t.highFlags, 0)
  const attention = ready.filter(([, t]) => t.status === 'attention').length
  const watch = ready.filter(([, t]) => t.status === 'watch').length
  const palmLive = ready.filter(([s]) => s.palmGoLive !== null).length
  const loading = !state?.done
  const progress = `${rows?.size ?? 0} of ${meta.schools.length}`

  const selected = meta.schools.find((s) => s.school_id === session.schoolId) ?? meta.schools[0]
  const table = [...shown].sort((a, b) => {
    const x = at(a.school_id)?.[1]
    const y = at(b.school_id)?.[1]
    if (!x || !y) return x ? -1 : y ? 1 : a.name.localeCompare(b.name)
    return ORDER[x.status] - ORDER[y.status] || x.termRate - y.termRate
  })

  const open = (path: string) => navigate(path)

  return (
    <>
      <PageHead
        title="Network map"
        sub={
          <>
            {meta.network}’s {meta.schools.length} schools across {countries.length} countries. Pick a school on the map or in the table to see its figures, then
            open any of its pages.
          </>
        }
      />

      <div className="filters" role="group" aria-label="Show schools in">
        <div className="seg chips">
          <button aria-pressed={country === 'all'} onClick={() => setCountry('all')}>
            All · {meta.schools.length}
          </button>
          {countries.map((c) => (
            <button key={c} aria-pressed={country === c} onClick={() => setCountry(c)}>
              {c} · {meta.schools.filter((s) => s.country === c).length}
            </button>
          ))}
        </div>
        {loading && (
          <span className="muted small" role="status">
            Building figures for {progress} schools…
          </span>
        )}
      </div>

      <div className="grid tiles">
        <Tile label={`Schools${country === 'all' ? '' : ` · ${country}`}`} value={shown.length} sub={`${palmLive} with palm capture live, ${ready.length - palmLive} QR only`} />
        <Tile label="Learners on roll" value={ready.length ? learners.toLocaleString('en-KE') : '…'} sub={loading ? `${progress} schools counted` : 'Current roll, leavers excluded'} />
        <Tile label={`Attendance · ${term.name}`} value={marked ? (attended / marked * 100).toFixed(1) : '…'} unit={marked ? '%' : undefined} sub="All learner-days in view, weighted" />
        <Tile label="Flagged learners" value={ready.length ? flagged.toLocaleString('en-KE') : '…'} sub={`${high.toLocaleString('en-KE')} high priority`} />
        <Tile label="Schools needing attention" value={ready.length ? attention : '…'} alert={attention > 0} sub={`${watch} more to watch`} />
      </div>

      <div className="grid two-one network">
        <Card className="map-card">
          <SchoolMap pins={pins} selectedId={selected.school_id} onSelect={setSchool} fitIds={shown.map((s) => s.school_id)} />
          <div className="legend map-legend">
            <span>
              <span className="map-pin ok" aria-hidden /> On track
            </span>
            <span>
              <span className="map-pin watch" aria-hidden /> Watch
            </span>
            <span>
              <span className="map-pin attention" aria-hidden /> Needs attention
            </span>
            <span>
              <span className="map-pin pending" aria-hidden /> Loading
            </span>
            <span className="muted">Click the map to zoom with the scroll wheel.</span>
          </div>
        </Card>
        <SchoolPanel school={selected} data={at(selected.school_id)} termName={term.name} open={open} />
      </div>

      <Card
        title="All schools"
        sub={`${term.name}, sorted with the schools needing attention first. Select a row to show the school on the map.`}
        className="network-table"
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>School</th>
                <th>Where</th>
                <th className="r">Learners</th>
                <th className="r">Attendance</th>
                <th className="r">vs last term</th>
                <th className="r">Flagged</th>
                <th className="r">Palm enrolled</th>
                <th className="r">Median sync</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {table.map((school) => {
                const d = at(school.school_id)
                const t = d?.[1]
                const isSel = school.school_id === selected.school_id
                return (
                  <tr key={school.school_id} className={isSel ? 'selected' : undefined} aria-selected={isSel}>
                    <td>
                      <button className="row-link" onClick={() => setSchool(school.school_id)}>
                        {school.name}
                      </button>
                      {school.pilot && <span className="badge neutral" style={{ marginLeft: 6 }}>Pilot</span>}
                    </td>
                    <td className="muted">
                      {school.county}, {school.country}
                    </td>
                    <td className="r">{d ? d[0].learners : '…'}</td>
                    <td className="r">{t ? pct(t.termRate) : '…'}</td>
                    <td className="r">{t && t.prevRate !== null ? pp(t.termRate - t.prevRate) : '–'}</td>
                    <td className="r">{t ? `${t.flagged} (${t.highFlags} high)` : '…'}</td>
                    <td className="r">{d ? (d[0].palmGoLive ? pct((d[0].palmEnrolled / d[0].learners) * 100, 0) : 'QR only') : '…'}</td>
                    <td className="r">{t ? fmtMinutes(t.medianSyncMin) : '…'}</td>
                    <td>{t ? <span className={`badge ${STATUS[t.status].tone}`}>{STATUS[t.status].label}</span> : <span className="muted">…</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="muted small" style={{ marginTop: 16 }}>
        School names come from Angaza’s member-school list; map positions are town level. Every learner, teacher and figure is synthetic, and all schools use the
        Kenyan term calendar in this prototype. Status uses proposed thresholds (attention below {NETWORK_THRESHOLDS.attentionRateBelow}% attendance, a scanner above{' '}
        {NETWORK_THRESHOLDS.attentionFallback}% fallback, or {NETWORK_THRESHOLDS.attentionHighFlagShare}%+ of learners flagged high priority; watch below{' '}
        {NETWORK_THRESHOLDS.watchRateBelow}%, slow sync or missing consent), pending product-owner approval. Data as of {fmtLong(meta.asOf(session.termId))}.
      </p>
    </>
  )
}

function SchoolPanel({
  school,
  data,
  termName,
  open,
}: {
  school: School
  data: [SchoolSummary, TermSummary] | null
  termName: string
  open: (path: string) => void
}) {
  const links: { to: string; label: string; icon: ReactNode }[] = [
    { to: '/early-warning', label: 'Early warning', icon: <BellRing size={16} /> },
    { to: '/classes', label: 'Classes', icon: <Users size={16} /> },
    { to: '/capture', label: 'Capture & sync', icon: <Activity size={16} /> },
    { to: '/enrolment', label: 'Enrolment & consent', icon: <Fingerprint size={16} /> },
    { to: '/reports', label: 'Term report', icon: <FileText size={16} /> },
    { to: '/audit', label: 'Audit log', icon: <ScrollText size={16} /> },
  ]
  const s = data?.[0]
  const t = data?.[1]
  return (
    <Card className="school-panel">
      <div className="panel-head">
        <h2>{school.name}</h2>
        <p className="muted small">
          <MapPin size={13} aria-hidden /> {school.town} · {school.county} · {school.country}
        </p>
        <div className="badges">
          {t && <span className={`badge ${STATUS[t.status].tone}`}>{STATUS[t.status].label}</span>}
          {school.pilot && <span className="badge neutral">Pilot school</span>}
          <span className="badge neutral">{LEVEL[school.level]}</span>
          <span className="badge neutral">{GENDER[school.gender]}</span>
          {s && !s.palmGoLive && <span className="badge fallback">QR only: palm not live</span>}
        </div>
      </div>

      {!s || !t ? (
        <p className="muted" style={{ padding: '24px 0' }}>
          Building this school’s figures…
        </p>
      ) : (
        <>
          {t.issues.length > 0 && (
            <ul className="issues">
              {t.issues.map((i) => (
                <li key={i.text} className={i.level}>
                  {i.text}
                </li>
              ))}
            </ul>
          )}
          <dl className="panel-facts">
            <div>
              <dt>Attendance · {termName}</dt>
              <dd>
                {pct(t.termRate)}
                {t.prevRate !== null && <small className={t.termRate >= t.prevRate ? 'delta-up' : 'delta-down'}>{pp(t.termRate - t.prevRate)}</small>}
              </dd>
            </div>
            <div>
              <dt>Last school day · {fmtShort(t.lastDay)}</dt>
              <dd>{pct(t.lastDayRate)}</dd>
            </div>
            <div>
              <dt>Flagged learners</dt>
              <dd>
                {t.flagged} <small>{t.highFlags} high</small>
              </dd>
            </div>
            <div>
              <dt>Chronically absent</dt>
              <dd>
                {t.chronic} <small>of {s.learners}</small>
              </dd>
            </div>
            <div>
              <dt>Palm enrolled</dt>
              <dd>{s.palmGoLive ? <>{pct((s.palmEnrolled / s.learners) * 100, 0)} <small>{s.palmEnrolled} learners</small></> : <small>Not live</small>}</dd>
            </div>
            <div>
              <dt>Consent not recorded</dt>
              <dd>{s.consentPending}</dd>
            </div>
            <div>
              <dt>Palm captures, last 10 days</dt>
              <dd>{s.palmGoLive ? pct(t.palmShare, 0) : '–'}</dd>
            </div>
            <div>
              <dt>Median sync delay</dt>
              <dd>{fmtMinutes(t.medianSyncMin)}</dd>
            </div>
          </dl>
          <div className="spark" aria-label={`Weekly attendance, ${termName}`}>
            <span className="muted small">Weekly attendance · {s.classes} classes, {s.devices} phones</span>
            <div style={{ height: 56 }}>
              <ResponsiveContainer>
                <LineChart data={t.weekly} margin={{ top: 6, right: 4, bottom: 2, left: 4 }}>
                  <YAxis hide domain={['dataMin - 1', 100]} />
                  <Tooltip
                    cursor={{ stroke: 'var(--axis)' }}
                    content={({ active, payload }) =>
                      active && payload?.length ? (
                        <Tip title={`Week of ${fmtShort(String(payload[0].payload.week))}`} rows={[{ label: 'Attendance', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} />
                      ) : null
                    }
                  />
                  <Line type="linear" dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      <button className="btn primary panel-open" onClick={() => open('/overview')}>
        <LayoutDashboard size={16} aria-hidden /> Open school overview <ArrowRight size={16} aria-hidden />
      </button>
      <div className="panel-links">
        {links.map((l) => (
          <button key={l.to} className="btn" onClick={() => open(l.to)}>
            {l.icon} {l.label}
          </button>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        {WHERE[school.location_confidence]}
      </p>
    </Card>
  )
}
