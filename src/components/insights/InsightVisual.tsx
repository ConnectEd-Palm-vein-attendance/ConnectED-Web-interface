import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { InsightVisual } from '../../data/insights'
import { axisProps, Strip, Tip } from '../ui'
import { fmtDay, fmtShort, pct } from '../../lib/format'

/*
 * One chart per kind of insight, drawn from the numbers the server attached to it. Colour
 * carries one job: the thing the insight is about is --s-main, its comparison is --s-context.
 * Values always appear as text too (labels, tooltips, rows), never as colour alone.
 */

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)} pts`
const lo = (xs: (number | null)[], pad = 2) => {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x))
  return v.length ? Math.max(0, Math.floor((Math.min(...v) - pad) / 5) * 5) : 0
}

// ---------------------------------------------------------------- full size

export function InsightChart({ v }: { v: InsightVisual }) {
  switch (v.kind) {
    case 'change':
      return <ChangeChart v={v} />
    case 'weekly':
      return (
        <div className="chart small">
          <ResponsiveContainer>
            <LineChart data={v.weeks} margin={{ top: 10, right: 16, bottom: 0, left: -14 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="week" {...axisProps} tickFormatter={fmtShort} />
              <YAxis {...axisProps} axisLine={false} domain={[lo(v.weeks.map((w) => w.rate)), 100]} tickFormatter={(x) => `${x}%`} />
              <Tooltip
                cursor={{ stroke: 'var(--axis)' }}
                content={({ active, payload }) =>
                  active && payload?.length ? <Tip title={`Week of ${fmtShort(String(payload[0].payload.week))}`} rows={[{ label: 'Attendance', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} /> : null
                }
              />
              <Line dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={{ r: 4, fill: 'var(--s-main)', stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )
    case 'days':
      return (
        <div className="chart small">
          <ResponsiveContainer>
            <BarChart data={v.days} margin={{ top: 10, right: 16, bottom: 0, left: -14 }} barCategoryGap="25%">
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="date" {...axisProps} tickFormatter={fmtShort} />
              <YAxis {...axisProps} axisLine={false} domain={[lo(v.days.map((d) => d.rate).concat(v.usual)), 100]} tickFormatter={(x) => `${x}%`} />
              <Tooltip
                cursor={{ fill: 'var(--surface-2)' }}
                content={({ active, payload }) =>
                  active && payload?.length ? <Tip title={fmtDay(String(payload[0].payload.date))} rows={[{ label: 'Attendance', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} /> : null
                }
              />
              {v.usual !== null && <ReferenceLine y={v.usual} stroke="var(--axis)" strokeDasharray="4 4" label={{ value: `usual ${pct(v.usual)}`, position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 11 }} />}
              <Bar dataKey="rate" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>
                {v.days.map((d) => (
                  <Cell key={d.date} fill={d.focus ? 'var(--s-main)' : 'var(--s-context)'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )
    case 'weekdays':
      return (
        <div className="chart small">
          <ResponsiveContainer>
            <BarChart data={v.rows} margin={{ top: 10, right: 16, bottom: 0, left: -14 }} barCategoryGap="30%">
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="day" {...axisProps} />
              <YAxis {...axisProps} axisLine={false} tickFormatter={(x) => `${x}%`} />
              <Tooltip
                cursor={{ fill: 'var(--surface-2)' }}
                content={({ active, payload }) => (active && payload?.length ? <Tip title={String(payload[0].payload.day)} rows={[{ label: 'Absent', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} /> : null)}
              />
              <Bar dataKey="absence" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                {v.rows.map((r) => (
                  <Cell key={r.day} fill={r.day === v.focus ? 'var(--s-main)' : 'var(--s-context)'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )
    case 'classes':
      return <DotStrip v={v} />
    case 'projection':
      return <Projection v={v} />
    case 'learners':
      return (
        <ul className="iv-learners">
          {v.learners.map((l) => (
            <li key={l.id}>
              <Link className="learner-name" to={`/learners/${encodeURIComponent(l.id)}`}>
                {l.name}
              </Link>
              {l.rate !== undefined && l.rate !== null && <span className="muted small num">{pct(l.rate, 0)}</span>}
              <Strip items={l.marks} />
            </li>
          ))}
          <li className="muted small iv-caption">Last {v.learners[0]?.marks.length ?? 20} register days, oldest first.</li>
        </ul>
      )
    case 'bars': {
      const max = Math.max(1, ...v.rows.map((r) => r.value))
      return (
        <div className="bars">
          {v.rows.map((r) => (
            <div className="bar-row" key={r.name}>
              <span>{r.name}</span>
              <span className="bar-track" title={`${r.name}: ${r.value}${r.of ? ` of ${r.of}` : ''} ${v.unit}`}>
                <span className="bar-fill" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--s-main)' }} />
              </span>
              <span className="v">
                {r.value}
                {r.of ? <span className="muted"> / {r.of}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )
    }
    case 'grid':
      return (
        <div className="iv-grid-wrap">
          <table className="iv-grid">
            <thead>
              <tr>
                <th />
                {v.days.map((d) => (
                  <th key={d}>{fmtDay(d)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.name}>
                  <th>{r.name}</th>
                  {r.cells.map((ok, k) => (
                    <td key={k}>
                      <span className={`iv-cell ${ok ? 'ok' : 'missing'}`} title={`${r.name}, ${fmtDay(v.days[k])}: ${ok ? 'register received' : 'no register'}`}>
                        {ok ? '✓' : ''}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">✓ register received · hatched: none received</p>
        </div>
      )
    case 'stat':
      return (
        <div className="iv-stats">
          {v.items.map((s) => (
            <div key={s.label}>
              <b className="num">{s.value}</b>
              <span className="muted small">{s.label}</span>
            </div>
          ))}
        </div>
      )
    case 'split': {
      const total = v.parts.reduce((a, p) => a + p.value, 0) || 1
      return (
        <div>
          <div className="iv-split" role="img" aria-label={v.parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
            {v.parts.map((p) => (
              <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.bad ? 'var(--absent-bd)' : 'var(--s-context)' }} />
            ))}
          </div>
          <div className="legend" style={{ marginTop: 8 }}>
            {v.parts.map((p) => (
              <span key={p.label}>
                <b className="num">{p.value}</b> {p.label.toLowerCase()} ({pct((p.value / total) * 100, 0)})
              </span>
            ))}
          </div>
        </div>
      )
    }
  }
}

function ChangeChart({ v }: { v: Extract<InsightVisual, { kind: 'change' }> }) {
  const last = v.series[v.series.length - 1]?.date
  const maxAbs = Math.max(0.1, ...v.drivers.map((d) => Math.abs(d.value)))
  return (
    <>
      <div className="chart small">
        <ResponsiveContainer>
          <LineChart data={v.series} margin={{ top: 10, right: 16, bottom: 0, left: -14 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="date" {...axisProps} tickFormatter={fmtShort} minTickGap={24} />
            <YAxis {...axisProps} axisLine={false} domain={[lo(v.series.map((s) => s.rate).concat(v.baseline)), 100]} tickFormatter={(x) => `${x}%`} />
            {last && <ReferenceArea x1={v.recentFrom} x2={last} fill="var(--s-main)" fillOpacity={0.08} label={{ value: 'This week', position: 'insideTop', fill: 'var(--muted)', fontSize: 11 }} />}
            <ReferenceLine y={v.baseline} stroke="var(--axis)" strokeDasharray="4 4" label={{ value: `4 weeks before: ${pct(v.baseline)}`, position: 'insideBottomLeft', fill: 'var(--muted)', fontSize: 11 }} />
            <Tooltip
              cursor={{ stroke: 'var(--axis)' }}
              content={({ active, payload }) =>
                active && payload?.length ? <Tip title={fmtDay(String(payload[0].payload.date))} rows={[{ label: 'Attendance', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} /> : null
              }
            />
            <Line dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {v.drivers.length > 0 && (
        <div className="iv-drivers">
          <p className="muted small">
            {v.driverLabel}: share of the {signed(v.rate - v.baseline)} change
          </p>
          {v.drivers.map((d) => (
            <div className="iv-driver" key={d.name}>
              <span>{d.name}</span>
              <span className="iv-diverge" title={`${d.name}: ${signed(d.value)}`}>
                <span
                  className={d.value < 0 ? 'neg' : 'pos'}
                  style={{ width: `${(Math.abs(d.value) / maxAbs) * 50}%`, [d.value < 0 ? 'right' : 'left']: '50%' }}
                />
              </span>
              <span className="v num">{signed(d.value)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function DotStrip({ v }: { v: Extract<InsightVisual, { kind: 'classes' }> }) {
  const rates = v.classes.map((c) => c.rate).concat(v.median)
  const min = Math.floor(Math.min(...rates) - 1)
  const max = Math.min(100, Math.ceil(Math.max(...rates) + 1))
  const x = (r: number) => ((r - min) / Math.max(1, max - min)) * 100
  const focus = v.classes.filter((c) => c.focus)
  return (
    <div className="iv-dots">
      <div className="iv-dots-track">
        <span className="iv-median" style={{ left: `${x(v.median)}%` }} title={`Median ${pct(v.median)}`}>
          <span>median {pct(v.median)}</span>
        </span>
        {v.classes.map((c) => (
          <span key={c.name} className={`iv-dot ${c.focus ? 'focus' : ''}`} style={{ left: `${x(c.rate)}%` }} title={`${c.name}: ${pct(c.rate)}`} />
        ))}
        {focus.map((c) => (
          <span key={c.name} className="iv-dot-label" style={{ left: `${x(c.rate)}%` }}>
            {c.name} {pct(c.rate)}
          </span>
        ))}
      </div>
      <div className="iv-dots-axis muted small">
        <span>{min}%</span>
        <span>{max}%</span>
      </div>
    </div>
  )
}

function Projection({ v }: { v: Extract<InsightVisual, { kind: 'projection' }> }) {
  const min = Math.floor(Math.min(v.soFar, v.projected, v.recent, v.target) - 3)
  const x = (r: number) => `${((Math.min(100, r) - min) / (100 - min)) * 100}%`
  return (
    <div className="iv-proj">
      <div className="iv-proj-track" role="img" aria-label={`So far ${pct(v.soFar)}, projected ${pct(v.projected)}, target ${v.target}%`}>
        <span className="iv-proj-bar" style={{ width: x(v.soFar) }} />
        <span className="iv-proj-mark projected" style={{ left: x(v.projected) }} />
        <span className="iv-proj-mark target" style={{ left: x(v.target) }} />
      </div>
      <div className="iv-proj-legend">
        <span>
          <i className="sw bar" /> So far <b className="num">{pct(v.soFar)}</b>
        </span>
        <span>
          <i className="sw projected" /> Projected end of term <b className="num">{pct(v.projected)}</b>
        </span>
        <span>
          <i className="sw target" /> Target <b className="num">{v.target}%</b>
        </span>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Recent attendance is <b>{pct(v.recent)}</b>;{' '}
        {v.required <= 0 ? (
          'the target is already secured.'
        ) : v.required > 100 ? (
          'the target can no longer be reached this term.'
        ) : (
          <>
            the rest of the term needs <b>{pct(v.required)}</b> to reach the target.
          </>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- thumbnails (lists)

const W = 104
const H = 34

function path(vals: (number | null)[], lo0: number, hi0: number) {
  const n = vals.length
  let d = ''
  let pen = false
  vals.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      pen = false
      return
    }
    const x = n === 1 ? W / 2 : (i / (n - 1)) * (W - 4) + 2
    const y = H - 3 - ((v - lo0) / Math.max(0.1, hi0 - lo0)) * (H - 6)
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
    pen = true
  })
  return d
}

function MiniBars({ vals, focus }: { vals: (number | null)[]; focus: (i: number) => boolean }) {
  const max = Math.max(1, ...vals.map((v) => v ?? 0))
  const min = Math.min(...vals.map((v) => v ?? max))
  const base = Math.max(0, min - (max - min) * 0.6 - 0.5)
  const bw = (W - 4) / vals.length
  return (
    <>
      {vals.map((v, i) => {
        const h = v === null ? 0 : Math.max(2, ((v - base) / Math.max(0.1, max - base)) * (H - 4))
        return <rect key={i} x={2 + i * bw + 1} y={H - 2 - h} width={Math.max(2, bw - 2)} height={h} rx={1.5} fill={focus(i) ? 'var(--s-main)' : 'var(--s-context)'} />
      })}
    </>
  )
}

/** A small picture of the insight for lists; null when a picture would say nothing. */
export function InsightThumb({ v }: { v: InsightVisual | null | undefined }) {
  if (!v) return null
  let body: React.ReactNode = null
  switch (v.kind) {
    case 'change': {
      const vals = v.series.map((s) => s.rate)
      const all = vals.filter((x): x is number => x !== null).concat(v.baseline)
      const a = Math.min(...all)
      const b = Math.max(...all)
      const k = v.series.findIndex((s) => s.date === v.recentFrom)
      const x0 = k <= 0 ? 0 : (k / Math.max(1, v.series.length - 1)) * (W - 4) + 2
      const yb = H - 3 - ((v.baseline - a) / Math.max(0.1, b - a)) * (H - 6)
      body = (
        <>
          <rect x={x0} y={0} width={W - x0} height={H} fill="var(--s-main)" opacity={0.1} />
          <line x1={2} x2={W - 2} y1={yb} y2={yb} stroke="var(--axis)" strokeDasharray="3 3" />
          <path d={path(vals, a, b)} fill="none" stroke="var(--s-main)" strokeWidth={1.75} strokeLinejoin="round" />
        </>
      )
      break
    }
    case 'weekly': {
      const vals = v.weeks.map((w) => w.rate)
      body = <path d={path(vals, Math.min(...vals), Math.max(...vals))} fill="none" stroke="var(--s-main)" strokeWidth={1.75} strokeLinejoin="round" />
      break
    }
    case 'days':
      body = <MiniBars vals={v.days.map((d) => d.rate)} focus={(i) => v.days[i].focus} />
      break
    case 'weekdays':
      body = <MiniBars vals={v.rows.map((r) => r.absence)} focus={(i) => v.rows[i].day === v.focus} />
      break
    case 'bars':
      body = <MiniBars vals={v.rows.slice(0, 8).map((r) => r.value)} focus={(i) => i === 0} />
      break
    case 'classes': {
      const rs = v.classes.map((c) => c.rate)
      const a = Math.min(...rs)
      const b = Math.max(...rs)
      body = (
        <>
          <line x1={2} x2={W - 2} y1={H / 2} y2={H / 2} stroke="var(--hairline)" />
          {v.classes.map((c) => (
            <circle key={c.name} cx={2 + ((c.rate - a) / Math.max(0.1, b - a)) * (W - 4)} cy={H / 2} r={c.focus ? 4.5 : 3} fill={c.focus ? 'var(--s-main)' : 'var(--s-context)'} />
          ))}
        </>
      )
      break
    }
    case 'projection': {
      const min = Math.min(v.soFar, v.projected, v.target) - 3
      const x = (r: number) => 2 + ((Math.min(100, r) - min) / (100 - min)) * (W - 4)
      body = (
        <>
          <rect x={2} y={H / 2 - 5} width={W - 4} height={10} rx={3} fill="var(--surface-3)" />
          <rect x={2} y={H / 2 - 5} width={x(v.soFar) - 2} height={10} rx={3} fill="var(--s-context)" />
          <line x1={x(v.target)} x2={x(v.target)} y1={4} y2={H - 4} stroke="var(--ink)" strokeWidth={2} />
          <circle cx={x(v.projected)} cy={H / 2} r={4} fill="var(--s-main)" stroke="var(--surface)" strokeWidth={1.5} />
        </>
      )
      break
    }
    case 'learners': {
      const marks = v.learners[0]?.marks.slice(-14) ?? []
      const cw = (W - 4) / Math.max(1, marks.length)
      body = (
        <>
          {marks.map((m, i) => (
            <rect
              key={m.date}
              x={2 + i * cw + 0.75}
              y={8}
              width={Math.max(2, cw - 1.5)}
              height={H - 16}
              rx={1.5}
              fill={m.status === 'ABSENT' ? 'var(--absent-bd)' : m.status === 'LATE' ? 'var(--late-bd)' : 'var(--present-bd)'}
              opacity={m.status === 'PRESENT' ? 0.35 : 1}
            />
          ))}
        </>
      )
      break
    }
    case 'grid': {
      const rows = v.rows.slice(0, 4)
      const cw = (W - 4) / Math.max(1, v.days.length)
      const rh = (H - 4) / Math.max(1, rows.length)
      body = (
        <>
          {rows.flatMap((r, ri) =>
            r.cells.map((ok, ci) => (
              <rect key={`${ri}-${ci}`} x={2 + ci * cw + 1} y={2 + ri * rh + 1} width={cw - 2} height={rh - 2} rx={1.5} fill={ok ? 'var(--s-context)' : 'var(--absent-bd)'} opacity={ok ? 0.45 : 1} />
            )),
          )}
        </>
      )
      break
    }
    case 'split': {
      const total = v.parts.reduce((a, p) => a + p.value, 0) || 1
      let x = 2
      body = (
        <>
          {v.parts.map((p) => {
            const w = (p.value / total) * (W - 4)
            const el = <rect key={p.label} x={x} y={H / 2 - 6} width={Math.max(1, w - 1)} height={12} rx={2} fill={p.bad ? 'var(--absent-bd)' : 'var(--s-context)'} />
            x += w
            return el
          })}
        </>
      )
      break
    }
    default:
      return null
  }
  return (
    <svg className="iv-thumb" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {body}
    </svg>
  )
}
