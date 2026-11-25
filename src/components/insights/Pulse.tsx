import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Eye } from 'lucide-react'
import { getPulse, type Pulse as PulseData } from '../../data/insights'
import { fmtLong, pp } from '../../lib/format'

const MOOD = {
  concern: { label: 'Needs action', icon: <AlertTriangle size={16} aria-hidden /> },
  watch: { label: 'Keep an eye on it', icon: <Eye size={16} aria-hidden /> },
  good: { label: 'On track', icon: <CheckCircle2 size={16} aria-hidden /> },
} as const

function Spark({ vals }: { vals: (number | null)[] }) {
  const v = vals.filter((x): x is number => x !== null)
  if (v.length < 2) return null
  const W = 96
  const H = 28
  const a = Math.min(...v)
  const b = Math.max(...v)
  let d = ''
  let pen = false
  vals.forEach((x, i) => {
    if (x === null) return void (pen = false)
    const px = (i / (vals.length - 1)) * (W - 6) + 3
    const py = H - 4 - ((x - a) / Math.max(0.5, b - a)) * (H - 8)
    d += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`
    pen = true
  })
  const lastI = vals.length - 1
  const last = vals[lastI]
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pulse-spark" aria-hidden>
      <path d={d} fill="none" stroke="var(--s-main)" strokeWidth={1.75} strokeLinejoin="round" />
      {last !== null && <circle cx={W - 3} cy={H - 4 - ((last - a) / Math.max(0.5, b - a)) * (H - 8)} r={3} fill="var(--s-main)" />}
    </svg>
  )
}

export function PulseView({ p, compact = false }: { p: PulseData; compact?: boolean }) {
  const mood = MOOD[p.mood]
  return (
    <section className={`card pulse mood-${p.mood} ${compact ? 'compact' : ''}`} aria-label="How attendance is going">
      <div className="pulse-top">
        <span className="pulse-mood">
          {mood.icon} {mood.label}
        </span>
        <span className="muted small">Registers up to {fmtLong(p.asOf)} · weekly lines show the last {p.weeks.length} weeks</span>
      </div>
      <p className="pulse-headline">{p.headline}</p>
      <div className="pulse-kpis">
        {p.kpis.map((k) => (
          <div className="pulse-kpi" key={k.id}>
            <span className="label">{k.label}</span>
            <span className="value num">
              {k.value === null ? '–' : k.unit === '%' ? k.value.toFixed(1) : k.value}
              {k.value !== null && k.unit && <small>{k.unit}</small>}
            </span>
            <span className="sub">
              {k.delta !== null && Math.abs(k.delta) >= 0.05 ? (
                <span className={(k.delta > 0) === (k.good === 'up') ? 'delta-up' : 'delta-down'}>{pp(k.delta)} on the 4 weeks before</span>
              ) : (
                k.sub
              )}
            </span>
            {k.spark && <Spark vals={k.spark} />}
          </div>
        ))}
      </div>
    </section>
  )
}

/** Loads the pulse for the school in view; renders nothing without live data. */
export function Pulse({ schoolId, compact }: { schoolId?: string; compact?: boolean }) {
  const q = useQuery({ queryKey: ['pulse', schoolId ?? null], queryFn: () => getPulse(schoolId), retry: false, staleTime: 60_000, refetchInterval: 5 * 60_000 })
  if (!q.data) return null
  return <PulseView p={q.data} compact={compact} />
}
