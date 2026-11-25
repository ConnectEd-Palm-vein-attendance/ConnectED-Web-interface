import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { getAnswer, getExplore, type Answer } from '../../data/insights'
import { AccessDenied } from '../../data/api'
import { Card, Denied } from '../ui'
import { DataTable, type Column } from '../DataTable'
import { fmtLong } from '../../lib/format'
import { InsightChart } from './InsightVisual'

/** A slider that follows the drag at once and asks the server only when the value settles. */
function Slider({ label, min, max, value, onCommit }: { label: string; min: number; max: number; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft)
    setDraft(null)
  }
  return (
    <label className="explore-slider">
      <span>
        {label}: <b className="num">{draft ?? value}%</b>
      </span>
      <input type="range" min={min} max={max} value={draft ?? value} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </label>
  )
}

function AnswerTable({ answer }: { answer: Answer }) {
  const navigate = useNavigate()
  const table = answer.table
  if (!table) return null
  type Row = NonNullable<Answer['table']>['rows'][number]
  const columns: Column<Row>[] = table.columns.map((name, k) => ({
    id: `c${k}`,
    header: name,
    value: (r) => r.cells[k],
    cell: k === 0 ? (r) => (r.link ? <Link className="learner-name" to={r.link}>{r.cells[0]}</Link> : r.cells[0]) : undefined,
  }))
  return (
    <DataTable
      key={`${answer.id}:${table.columns.join()}`}
      rows={table.rows}
      columns={columns}
      rowKey={(r) => r.link ?? r.cells.join('|')}
      label={answer.question}
      searchPlaceholder="Search this answer"
      pageSize={10}
      onRowClick={(r) => r.link && navigate(r.link)}
    />
  )
}

/**
 * "Ask the registers": pick a question, narrow it to a class or period, move the what-if
 * sliders. Everything chosen lives in the URL, so an answer can be shared as a link.
 */
export function Explore({ schoolId }: { schoolId?: string }) {
  const [params, setParams] = useSearchParams()
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const meta = useQuery({ queryKey: ['explore', schoolId ?? null], queryFn: () => getExplore(schoolId), retry: false, staleTime: 60_000 })
  const wanted = params.get('q')
  const question = meta.data?.questions.find((q) => q.id === wanted) ?? meta.data?.questions[0]
  const wantedClass = params.get('class') ?? ''
  const classId = meta.data?.ownClassOnly ? '' : meta.data?.classes.some((c) => c.id === wantedClass) && !question?.wholeSchool ? wantedClass : ''
  const settings = { period: params.get('period') ?? undefined, line: params.get('line') ?? undefined, rate: params.get('rate') ?? undefined }

  const q = useQuery({
    queryKey: ['explore-answer', schoolId ?? null, question?.id, classId, settings],
    queryFn: () => getAnswer(question!.id, { schoolId, classId, ...settings }),
    enabled: Boolean(question),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  })

  if (meta.error instanceof AccessDenied) return <Denied message={meta.error.message} />
  if (meta.error) return <div className="card empty">Questions need the ConnectEd server: {(meta.error as Error).message}</div>
  if (!meta.data || !question) return <div className="card empty">Loading…</div>
  const a = q.data?.id === question.id ? q.data : undefined

  return (
    <div className="explore">
      <div className="explore-questions" role="group" aria-label="Questions">
        {meta.data.questions.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === question.id} onClick={() => set({ q: x.id, line: null, rate: null })}>
            {x.label}
          </button>
        ))}
      </div>
      <Card>
        <div className="explore-controls">
          {!meta.data.ownClassOnly && !question.wholeSchool && (
            <label>
              <span>About</span>
              <select className="input" value={classId} onChange={(e) => set({ class: e.target.value, rate: null })}>
                <option value="">Whole school</option>
                {meta.data.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {meta.data.ownClassOnly && <span className="muted small">About your class: {meta.data.classes[0]?.name}</span>}
          {question.params.includes('period') && (
            <label>
              <span>Period</span>
              <select className="input" value={settings.period ?? 'term'} onChange={(e) => set({ period: e.target.value })}>
                {meta.data.periods.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {question.params.includes('line') && (
            <Slider label="Below" min={50} max={99} value={Number(settings.line ?? meta.data.defaults.line)} onCommit={(v) => set({ line: String(v) })} />
          )}
          {question.params.includes('rate') && a?.settings.rate !== undefined && (
            <Slider label="Attendance for the rest of term" min={50} max={100} value={Number(settings.rate ?? a.settings.rate)} onCommit={(v) => set({ rate: String(v) })} />
          )}
        </div>

        {q.error ? (
          <p className="form-error" role="alert">
            {(q.error as Error).message}
          </p>
        ) : !a ? (
          <p className="muted">Loading…</p>
        ) : (
          <div className={q.isPlaceholderData ? 'loading' : undefined}>
            <p className="explore-answer" aria-live="polite">
              {a.headline}
            </p>
            {a.visual && (
              <div className="insight-detail-chart">
                <InsightChart v={a.visual} />
              </div>
            )}
            <AnswerTable answer={a} />
            <details className="insight-why">
              <summary>
                <Info size={15} aria-hidden /> How we know
              </summary>
              <p>{a.how}</p>
              <ul className="small muted">
                <li>Registers up to {fmtLong(a.asOf)}.</li>
                <li>{a.completeness >= 0.995 ? 'Based on every expected register.' : `Based on ${Math.round(a.completeness * 100)}% of expected registers.`}</li>
                <li>Calculated on this server from the registers; no outside service.</li>
              </ul>
            </details>
          </div>
        )}
      </Card>
    </div>
  )
}
