import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { getInsights, THEME_LABEL, type InsightTheme } from '../data/insights'
import { useLive } from '../data/live'
import { useSession } from '../state/session'
import { Card, Denied, PageHead } from '../components/ui'
import { AccessDenied } from '../data/api'
import { Pulse } from '../components/insights/Pulse'
import { InsightRow } from '../components/insights/InsightList'
import { InsightDetail } from '../components/insights/InsightDetail'
import { Explore } from '../components/insights/Explore'
import { fmtStamp } from '../lib/format'

type ThemeFilter = 'all' | InsightTheme
type StatusFilter = 'active' | 'dismissed'

/**
 * The insights workspace: how attendance is going in one sentence, then either every finding
 * with its chart, what to do, how we know and a shared follow-up, or questions to ask of the
 * registers. The view and selection live in the URL (?view=ask, ?key=…) so both can be linked to.
 */
export default function Insights() {
  const { session } = useSession()
  const live = useLive(session)
  const [params, setParams] = useSearchParams()
  const [theme, setTheme] = useState<ThemeFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('active')
  const [text, setText] = useState('')
  const allSchools = session.role === 'SYSTEM_ADMIN' && params.get('scope') === 'all'
  const schoolId = session.role === 'SYSTEM_ADMIN' && !allSchools ? session.schoolId : undefined
  // questions are about one school, so the all-schools view has findings only
  const asking = params.get('view') === 'ask' && !allSchools
  const setView = (ask: boolean) => {
    const next = new URLSearchParams(params)
    if (ask) next.set('view', 'ask')
    else for (const k of ['view', 'q', 'class', 'period', 'line', 'rate']) next.delete(k)
    setParams(next, { replace: true })
  }

  const feed = useQuery({
    queryKey: ['insights', 'page', schoolId ?? null, allSchools, status],
    queryFn: () => getInsights({ schoolId, limit: 200, include: status }),
    retry: false,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return (feed.data?.insights ?? []).filter(
      (i) => (theme === 'all' || i.theme === theme) && (!t || `${i.short} ${i.title} ${i.body} ${i.schoolName ?? ''}`.toLowerCase().includes(t)),
    )
  }, [feed.data, theme, text])
  const selectedKey = params.get('key')
  const selected = shown.find((i) => i.key === selectedKey) ?? shown[0] ?? null
  const select = (key: string) => {
    const next = new URLSearchParams(params)
    next.set('key', key)
    setParams(next, { replace: true })
  }
  const setScope = (all: boolean) => {
    const next = new URLSearchParams(params)
    if (all) next.set('scope', 'all')
    else next.delete('scope')
    next.delete('key')
    setParams(next, { replace: true })
  }

  if (feed.error instanceof AccessDenied) return <Denied message={feed.error.message} />
  const counts = feed.data?.counts
  const themeCount = (t: ThemeFilter) => (t === 'all' ? (feed.data?.insights.length ?? 0) : (feed.data?.insights.filter((i) => i.theme === t).length ?? 0))

  return (
    <>
      <PageHead
        title="Insights"
        sub={
          session.role === 'CLASS_TEACHER'
            ? 'What the registers say about your class, and what to do about it.'
            : 'What the registers say, ranked by what matters most, with what to do about each.'
        }
      >
        {session.role === 'SYSTEM_ADMIN' && (
          <div className="seg" role="group" aria-label="Scope">
            <button aria-pressed={!allSchools} onClick={() => setScope(false)}>
              This school
            </button>
            <button aria-pressed={allSchools} onClick={() => setScope(true)}>
              All schools
            </button>
          </div>
        )}
      </PageHead>

      {live === false && !allSchools ? (
        <div className="card empty">
          No registers have synced for this school yet, so there is nothing to analyse. Insights appear here by themselves once the hub syncs.{' '}
          <Link to="/overview">See the demo overview</Link>.
        </div>
      ) : (
        <>
          {!allSchools && <Pulse schoolId={schoolId} />}

          {!allSchools && (
            <div className="insight-filters">
              <div className="seg" role="group" aria-label="View">
                <button aria-pressed={!asking} onClick={() => setView(false)}>
                  Findings
                </button>
                <button aria-pressed={asking} onClick={() => setView(true)}>
                  Ask the registers
                </button>
              </div>
            </div>
          )}

          {asking ? (
            <Explore schoolId={schoolId} />
          ) : (
            <>
          <div className="insight-filters">
            <div className="seg" role="group" aria-label="Theme">
              {(['all', 'attendance', 'learners', 'data'] as ThemeFilter[]).map((t) => (
                <button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>
                  {t === 'all' ? 'All' : THEME_LABEL[t]} <span className="count-pill">{themeCount(t)}</span>
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Status">
              <button aria-pressed={status === 'active'} onClick={() => setStatus('active')}>
                Active
              </button>
              <button aria-pressed={status === 'dismissed'} onClick={() => setStatus('dismissed')}>
                Set aside {counts ? <span className="count-pill">{counts.dismissed}</span> : null}
              </button>
            </div>
            <label className="search-field">
              <Search size={16} aria-hidden />
              <input className="input" placeholder="Search insights" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search insights" />
            </label>
          </div>

          {feed.isLoading ? (
            <div className="card empty">Loading…</div>
          ) : feed.error ? (
            <div className="card empty">Insights need the ConnectEd server: {(feed.error as Error).message}</div>
          ) : shown.length === 0 ? (
            <div className="card empty">
              {status === 'dismissed' ? 'Nothing has been set aside.' : text || theme !== 'all' ? 'No insights match.' : 'Nothing stands out right now: attendance and registers look normal.'}
            </div>
          ) : (
            <div className="insights-layout">
              <nav className="insight-rows" aria-label="Insights">
                {shown.map((i) => (
                  <InsightRow key={i.key} i={i} selected={selected?.key === i.key} onSelect={() => select(i.key)} showSchool={allSchools} />
                ))}
              </nav>
              <div className="insight-pane">
                {selected && (
                  <Card>
                    <InsightDetail key={selected.key} insight={selected} role={session.role} />
                  </Card>
                )}
              </div>
            </div>
          )}
            </>
          )}
          {feed.data?.run?.lastRunAt && (
            <p className="muted small" style={{ marginTop: 12 }}>
              Analysed {fmtStamp(new Date(feed.data.run.lastRunAt).toISOString())}. Updated after every sync and at least every 30 minutes.
              {!feed.data.calendarConfigured && ' No term dates are set, so missing registers can only be spotted on days some register arrived.'}
            </p>
          )}
        </>
      )}
    </>
  )
}
