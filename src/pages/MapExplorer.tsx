import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, CornerLeftUp } from 'lucide-react'
import { getMapArea } from '../data/api'
import { loadCounties, loadCounty, type AreaFeature } from '../data/geo'
import type { AreaStats, Level } from '../data/network'
import { useSession } from '../state/session'
import { DotMap, type MapPin } from '../components/DotMap'
import { MiniGlobe } from '../components/MiniGlobe'
import { webglSupported } from '../lib/globeSupport'
import { Card, Denied, Loaded, PageHead, useApi } from '../components/ui'
import { can } from '../data/roles'
import { pct, pp } from '../lib/format'

type Metric = 'absence' | 'flagged'

const LEVEL_LABEL: Record<Level, string> = { country: 'Country', county: 'County', constituency: 'Constituency', ward: 'Ward' }
const CHILDREN_LABEL: Record<Level, string> = { country: 'Counties', county: 'Constituencies', constituency: 'Wards', ward: 'Schools' }
const METRIC_LABEL: Record<Metric, string> = { absence: 'Absence rate', flagged: 'Learners flagged' }

const value = (m: Metric, s: AreaStats) => (m === 'absence' ? 100 - s.attendance : (s.flagged / s.learners) * 100)
const RAMP = ['var(--map-1)', 'var(--map-2)', 'var(--map-3)', 'var(--map-4)', 'var(--map-5)']
const KENYA_FOCUS = { lat: 0.2, lon: 37.9 }

/** five quantile bins over the areas on screen, so the map always shows contrast */
function bins(values: number[]) {
  const v = [...values].sort((a, b) => a - b)
  if (!v.length) return { cuts: [] as number[], color: () => RAMP[0] }
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.min(v.length - 1, Math.floor(q * v.length))])
  return { cuts, color: (x: number) => RAMP[cuts.filter((c) => x >= c).length] }
}

export default function MapExplorer() {
  const { session, rules, setSchool, prefs } = useSession()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const area = params.get('area')
  const [metric, setMetric] = useState<Metric>('absence')
  const [dot, setDot] = useState<string | null>(null)
  const globeOk = useMemo(webglSupported, [])
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  const allowed = can(session.role, 'map')
  const q = useApi(['map', session.role, session.termId, rules, area], () => getMapArea(session, rules, area))
  const counties = useQuery({ queryKey: ['geo', 'counties'], queryFn: loadCounties, enabled: allowed })

  const view = q.data
  const countyId = view?.path.find((p) => p.level === 'county')?.id
  const slug = counties.data?.features.find((f) => f.properties.id === countyId)?.properties.slug
  const countyGeo = useQuery({ queryKey: ['geo', 'county', slug], queryFn: () => loadCounty(slug!), enabled: allowed && !!slug })

  const go = (id: string | null) => {
    setDot(null)
    setParams(id ? { area: id } : {})
  }

  const map = useMemo(() => {
    if (!view) return null
    const level = view.node.level
    let shapes: AreaFeature[] = []
    if (level === 'country') shapes = (counties.data?.features ?? []) as AreaFeature[]
    else if (countyGeo.data) {
      if (level === 'county') shapes = countyGeo.data.constituencies.features as AreaFeature[]
      else {
        const consId = level === 'constituency' ? view.node.id : view.path[2].id
        shapes = countyGeo.data.wards.features.filter((w) => w.properties.constituency === consId) as AreaFeature[]
      }
    }
    const stats = new Map(view.children.map((c) => [c.node.id, c.stats]))
    const b = bins(view.children.map((c) => value(metric, c.stats)))
    return { level, shapes, stats, b }
  }, [view, counties.data, countyGeo.data, metric])

  // pins: onboarded schools across Kenya, and every school once you are inside a ward
  const pins = useMemo<MapPin[]>(() => {
    if (!view) return []
    if (view.node.level === 'country') {
      return view.onboarded.map((o) => ({ id: `S-${o.school_id}`, name: o.name.replace(' Primary School', ''), sub: 'Onboarded school', ll: o.ll, onboarded: true }))
    }
    if (view.node.level === 'ward') {
      return (view.schools ?? []).map((sc) => ({ id: sc.id, name: sc.name, sub: `${pct(sc.attendance)} attendance`, inside: view.node.id, onboarded: sc.detailed }))
    }
    return []
  }, [view])

  const pickPin = (id: string) => {
    if (view?.node.level === 'country') {
      const school = view.onboarded.find((o) => `S-${o.school_id}` === id)
      if (school) go(school.wardId)
    } else setDot(id)
  }

  if (!allowed) return <Denied message="The national map is for system administrators." />

  const level = view?.node.level
  const sorted = view && level !== 'ward' ? [...view.children].sort((a, b) => value(metric, b.stats) - value(metric, a.stats)) : []
  const maxVal = sorted.length ? Math.max(...sorted.map((c) => value(metric, c.stats))) : 1
  const up = view && view.path.length > 1 ? view.path[view.path.length - 2].id : null

  return (
    <>
      <PageHead
        title="Map"
        sub="Click an area to open it. Figures roll up from the schools inside, and sharpen as you go from county to constituency to ward to school."
      />
      <div className="map-layout">
        <Card
          title={level === 'ward' ? view!.node.name : (level && CHILDREN_LABEL[level]) || 'Kenya'}
          sub={level === 'country' ? 'Counties, shaded by the measure chosen on the right' : level && `${CHILDREN_LABEL[level]} in ${view!.node.name}`}
          actions={
            <div className="seg" role="group" aria-label="Shade by">
              {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => (
                <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>
                  {METRIC_LABEL[m]}
                </button>
              ))}
            </div>
          }
        >
          {map && map.shapes.length > 0 ? (
            <div className="map-stage">
              <DotMap
                dark={dark}
                shapes={map.shapes}
                focusIds={map.level === 'ward' ? [view!.node.id] : undefined}
                activeId={map.level === 'ward' ? view!.node.id : null}
                quiet={map.level === 'ward' ? (id) => id !== view!.node.id : undefined}
                fill={(id) => {
                  if (map.level === 'ward') return id === view!.node.id ? 'var(--map-5)' : 'var(--map-2)'
                  const s = map.stats.get(id)
                  return s ? map.b.color(value(metric, s)) : 'var(--map-quiet)'
                }}
                label={(id) => {
                  const name = map.shapes.find((s) => s.properties.id === id)?.properties.name ?? ''
                  const s = map.stats.get(id)
                  return s ? `${name}: ${pct(value(metric, s))} ${METRIC_LABEL[metric].toLowerCase()}, ${s.schools} schools. Open.` : `${name}. Open.`
                }}
                tip={(id) => {
                  const name = map.shapes.find((s) => s.properties.id === id)?.properties.name ?? ''
                  const s = map.stats.get(id)
                  return (
                    <>
                      <b>{name}</b>
                      {s && (
                        <div>
                          {METRIC_LABEL[metric]} {pct(value(metric, s))} · {s.schools} school{s.schools === 1 ? '' : 's'}
                        </div>
                      )}
                    </>
                  )
                }}
                onPick={go}
                pins={pins}
                activePin={dot}
                onPin={pickPin}
              />
              {globeOk && (
                <div className="mini-globe" title="Where this area sits on Earth">
                  <MiniGlobe lon={view!.ll?.[0] ?? KENYA_FOCUS.lon} lat={view!.ll?.[1] ?? KENYA_FOCUS.lat} dark={dark} />
                </div>
              )}
            </div>
          ) : (
            <div className="empty">{q.error ? String((q.error as Error).message) : 'Loading map…'}</div>
          )}
          {map && map.level !== 'ward' && (
            <div className="legend map-legend" aria-label="Legend">
              {RAMP.map((c, i) => {
                const lo = i === 0 ? null : map.b.cuts[i - 1]
                const hi = i === RAMP.length - 1 ? null : map.b.cuts[i]
                return (
                  <span key={c}>
                    <i className="swatch" style={{ background: c }} />
                    {lo == null ? `under ${pct(hi!)}` : hi == null ? `${pct(lo)} and over` : `${pct(lo)} to ${pct(hi)}`}
                  </span>
                )
              })}
            </div>
          )}
          {map?.level === 'ward' && (
            <div className="legend map-legend">
              <span>
                <i className="swatch dot-onboarded" /> Onboarded school (full dashboard)
              </span>
              <span>
                <i className="swatch dot-plain" /> School (summary only)
              </span>
            </div>
          )}
        </Card>

        <Loaded q={q}>
          {(v) => (
            <div className="stack">
              <Card>
                <nav className="crumbs" aria-label="Where you are">
                  {v.path.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && <ChevronRight size={14} aria-hidden />}
                      {i === v.path.length - 1 ? (
                        <b aria-current="page">{p.name}</b>
                      ) : (
                        <button className="link-btn" onClick={() => go(p.level === 'country' ? null : p.id)}>
                          {p.name}
                        </button>
                      )}
                    </span>
                  ))}
                </nav>
                <div className="area-head">
                  <div>
                    <div className="muted small">{LEVEL_LABEL[v.node.level]}</div>
                    <h2>{v.node.name}</h2>
                  </div>
                  {up !== null || v.path.length > 1 ? (
                    <button className="btn" onClick={() => go(up === v.path[0].id ? null : up)}>
                      <CornerLeftUp size={15} /> Up one level
                    </button>
                  ) : null}
                </div>
                <dl className="map-stats">
                  <div>
                    <dt>Attendance</dt>
                    <dd>{pct(v.stats.attendance)}</dd>
                    <small className="muted">{v.stats.prevAttendance == null ? 'No earlier term' : `${pp(v.stats.attendance - v.stats.prevAttendance)} on last term`}</small>
                  </div>
                  <div>
                    <dt>Schools</dt>
                    <dd>{v.stats.schools.toLocaleString()}</dd>
                    <small className="muted">{v.stats.learners.toLocaleString()} learners</small>
                  </div>
                  <div className={v.stats.highFlags > 0 ? 'alert' : ''}>
                    <dt>Flagged</dt>
                    <dd>{v.stats.flagged.toLocaleString()}</dd>
                    <small className="muted">{v.stats.highFlags.toLocaleString()} high priority</small>
                  </div>
                  <div>
                    <dt>Chronically absent</dt>
                    <dd>{v.stats.chronic.toLocaleString()}</dd>
                    <small className="muted">{pct((v.stats.chronic / v.stats.learners) * 100)} of learners</small>
                  </div>
                  <div>
                    <dt>Palm enrolled</dt>
                    <dd>{pct(v.stats.palmShare, 0)}</dd>
                    <small className="muted">of learners</small>
                  </div>
                </dl>
              </Card>

              {v.node.level !== 'ward' ? (
                <Card title={CHILDREN_LABEL[v.node.level]} sub={`Highest ${METRIC_LABEL[metric].toLowerCase()} first. Select one to open it.`}>
                  <ul className="area-list">
                    {sorted.map((c) => {
                      const val = value(metric, c.stats)
                      return (
                        <li key={c.node.id}>
                          <button onClick={() => go(c.node.id)}>
                            <span className="area-name">{c.node.name}</span>
                            <span className="area-bar" aria-hidden>
                              <i style={{ width: `${Math.max(3, (val / maxVal) * 100)}%`, background: map?.b.color(val) }} />
                            </span>
                            <span className="area-val">{pct(val)}</span>
                            <span className="muted small area-n">{c.stats.schools} sch.</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </Card>
              ) : (
                <Card title="Schools in this ward" sub="Summary figures. Onboarded schools open their full dashboard.">
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>School</th>
                          <th className="r">Learners</th>
                          <th className="r">Attendance</th>
                          <th className="r">Flagged</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {v.schools?.map((s) => (
                          <tr key={s.id} className={dot === s.id ? 'row-active' : ''} onClick={() => setDot(s.id)}>
                            <td>
                              <strong>{s.name}</strong>
                              <div className="small">{s.detailed ? <span className="badge ok">Onboarded</span> : <span className="badge neutral">Summary only</span>}</div>
                            </td>
                            <td className="r">{s.learners}</td>
                            <td className="r">{pct(s.attendance)}</td>
                            <td className="r">{s.flagged}</td>
                            <td className="r">
                              {s.detailed && s.school_id && (
                                <button
                                  className="btn"
                                  onClick={() => {
                                    setSchool(s.school_id!)
                                    navigate('/overview')
                                  }}
                                >
                                  Open dashboard
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </div>
          )}
        </Loaded>
      </div>
      <p className="muted small map-credit">
        All figures are <b>synthetic</b>. Boundaries: geoBoundaries (wmgeolab), 2020. Counties from RCMRD GeoPortal (public domain); constituencies from IEBC and OCHA ROSEA (CC BY 3.0 IGO); wards from
        Omare and Omare (CC BY 4.0).
      </p>
    </>
  )
}
