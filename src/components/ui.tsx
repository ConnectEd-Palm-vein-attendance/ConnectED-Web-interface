import { useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { AccessDenied } from '../data/api'
import type { AttendanceStatus } from '../data/types'
import { fmtDay, STATUS_LABEL, STATUS_LETTER } from '../lib/format'

// ---------------------------------------------------------------- data loading
// eslint-disable-next-line react-refresh/only-export-components
export function useApi<T>(key: unknown[], fn: () => Promise<T>) {
  return useQuery({ queryKey: key, queryFn: fn, placeholderData: keepPreviousData, retry: false })
}

/** Renders loading / denied / error states around a query result. */
export function Loaded<T>({
  q,
  children,
}: {
  q: { data: T | undefined; error: unknown; isPlaceholderData?: boolean; isFetching?: boolean }
  children: (data: T) => ReactNode
}) {
  if (q.error instanceof AccessDenied) return <Denied message={q.error.message} />
  if (q.error) return <div className="card empty">Something went wrong: {String((q.error as Error).message)}</div>
  if (!q.data) return <div className="card empty">Loading…</div>
  return <div className={q.isPlaceholderData ? 'loading' : undefined}>{children(q.data)}</div>
}

export function Denied({ message }: { message: string }) {
  return (
    <div className="card denied">
      <Lock size={28} aria-hidden />
      <h2>Not available for this role</h2>
      <p className="ink-2">{message}</p>
      <p className="muted small" style={{ marginTop: 8 }}>
        Access follows the CSG rules: role, assigned class and field minimisation are checked on every request.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- layout pieces
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="filters" style={{ margin: 0 }}>{children}</div>}
    </div>
  )
}

export function Card({
  title,
  sub,
  actions,
  children,
  className,
}: {
  title?: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <p>{sub}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function Tile({
  label,
  value,
  unit,
  sub,
  alert,
}: {
  label: string
  value: ReactNode
  unit?: string
  sub?: ReactNode
  alert?: boolean
}) {
  return (
    <div className={`card tile ${alert ? 'alert' : ''}`}>
      <div className="label">{label}</div>
      <div className="value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  )
}

/** Chart card with a Chart / Table switch, so every chart has a readable table twin. */
export function ChartCard({
  title,
  sub,
  legend,
  chart,
  table,
  extra,
}: {
  title: string
  sub?: ReactNode
  legend?: ReactNode
  chart: ReactNode
  table: { head: string[]; rows: ReactNode[][]; alignRight?: number[] }
  extra?: ReactNode
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  return (
    <Card
      title={title}
      sub={sub}
      actions={
        <div className="seg no-print" role="group" aria-label={`${title} view`}>
          <button aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
            Chart
          </button>
          <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
            Table
          </button>
        </div>
      }
    >
      {view === 'chart' ? (
        <>
          {legend && <div className="legend" style={{ marginBottom: 10 }}>{legend}</div>}
          {chart}
        </>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
          <table>
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} className={table.alignRight?.includes(i) ? 'r' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={table.alignRight?.includes(j) ? 'r' : undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {extra}
    </Card>
  )
}

// ---------------------------------------------------------------- attendance status marks
export function StatusCell({ status, date }: { status: AttendanceStatus | null; date?: string }) {
  const label = status ? STATUS_LABEL[status] : 'No record'
  return (
    <span className={`cell ${status ?? 'NONE'}`} title={date ? `${fmtDay(date)}: ${label}` : label} aria-label={label}>
      {status ? STATUS_LETTER[status] : ''}
    </span>
  )
}

export function Strip({ items }: { items: { date: string; status: AttendanceStatus }[] }) {
  const absent = items.filter((i) => i.status === 'ABSENT').length
  return (
    <span className="strip" role="img" aria-label={`Last ${items.length} school days: ${absent} absent`}>
      {items.map((i) => (
        <span key={i.date} className={`cell ${i.status}`} title={`${fmtDay(i.date)}: ${STATUS_LABEL[i.status]}`} />
      ))}
    </span>
  )
}

export function StatusLegend() {
  return (
    <div className="legend">
      {(['PRESENT', 'LATE', 'ABSENT'] as const).map((s) => (
        <span key={s}>
          <StatusCell status={s} /> {STATUS_LABEL[s]}
        </span>
      ))}
    </div>
  )
}

export function Swatch({ color }: { color: string }) {
  return <span className="swatch" style={{ background: color }} aria-hidden />
}

// ---------------------------------------------------------------- recharts helpers
// eslint-disable-next-line react-refresh/only-export-components
export const axisProps = {
  stroke: 'var(--axis)',
  tick: { fill: 'var(--chart-ink)', fontSize: 12 },
  tickLine: false,
} as const

interface TipRow {
  label: string
  value: string
  color?: string
}
export function Tip({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="tooltip">
      <div className="t">{title}</div>
      {rows.map((r) => (
        <div className="row" key={r.label}>
          <span>
            {r.color && <Swatch color={r.color} />}
            {r.label}
          </span>
          <b>{r.value}</b>
        </div>
      ))}
    </div>
  )
}
