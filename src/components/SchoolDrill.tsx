import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronRight, CornerLeftUp, ExternalLink } from 'lucide-react'
import { getSchoolDrill } from '../data/api'
import { useSession } from '../state/session'
import { axisProps, Card, Loaded, StatusCell, StatusLegend, Tip, useApi } from './ui'
import { DataTable } from './DataTable'
import { fmtDay, fmtLong, fmtShort, pct, pctTicks, STATUS_LABEL, weekdayOf } from '../lib/format'

/*
 * One school, opened from the map: its numbers for any day or span of days, its classes and
 * teachers, and (with a class open) every learner in it. Everything follows the date controls.
 */
interface Props {
  schoolId: string
  classId: string | null
  /** back to the map, at the area the school sits in */
  onBack: () => void
  onArea: (id: string) => void
  onClass: (id: string | null) => void
}

type Span = 'day' | 'week' | 'month' | 'term' | 'custom'
const SPANS: { id: Span; label: string }[] = [
  { id: 'day', label: 'One day' },
  { id: 'week', label: 'Last 5 days' },
  { id: 'month', label: 'Last 4 weeks' },
  { id: 'term', label: 'Whole term' },
]

export function SchoolDrill({ schoolId, classId, onBack, onArea, onClass }: Props) {
  const { session, rules, setSchool } = useSession()
  const navigate = useNavigate()
  const [termId, setTermId] = useState(session.termId)
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [span, setSpan] = useState<Span>('day')
  const [open, setOpen] = useState<string | null>(null)
  // the tab bar sticks once you scroll past it; a one-line reminder of where you are appears with it
  const [sentinel, setSentinel] = useState<HTMLDivElement | null>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (!sentinel) return
    let root: Element | null = null
    for (let p = sentinel.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY
      if (o === 'auto' || o === 'scroll') {
        root = p
        break
      }
    }
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 64) + 1), { root, rootMargin: root ? '0px' : '-64px 0px 0px 0px' })
    io.observe(sentinel)
    return () => io.disconnect()
  }, [sentinel])
  const [tab, setTab] = useState<'summary' | 'classes' | 'teachers'>(classId ? 'classes' : 'summary')
  const chooseClass = (id: string | null) => {
    if (id) setTab('classes')
    onClass(id)
  }

  // a different school starts again from its latest day
  useEffect(() => {
    setFrom(null)
    setTo(null)
    setSpan('day')
    setOpen(null)
    setTab('summary')
  }, [schoolId])

  const q = useApi(['drill', schoolId, termId, from, to, classId, rules], () => getSchoolDrill(session, rules, schoolId, { termId, from, to, classId }))
  const d = q.data

  // quick spans are relative to the latest school day of the term
  const pickSpan = (next: Span) => {
    if (!d) return
    const last = d.days[d.days.length - 1]
    const at = (n: number) => d.days[Math.max(0, d.days.length - n)]
    setSpan(next)
    setTo(last)
    setFrom(next === 'day' ? last : next === 'week' ? at(5) : next === 'month' ? at(20) : d.days[0])
  }
  const setDay = (date: string) => {
    setSpan('custom')
    setFrom(date)
    setTo(date)
  }

  const chart = useMemo(() => {
    if (!d) return null
    const rates = d.daily.map((x) => x.rate).filter(Number.isFinite)
    return { points: d.daily, axis: pctTicks(Math.min(...rates) - 1) }
  }, [d])

  return (
    <div className="drill">
      <div className="drill-bar">
        <button className="btn" onClick={onBack}>
          <CornerLeftUp size={15} /> Back to schools list
        </button>
        {d?.school.detailed && d.school.dashboardId && (
          <button
            className="btn primary"
            onClick={() => {
              setSchool(d.school.dashboardId!)
              navigate('/overview')
            }}
          >
            <ExternalLink size={15} /> Open full dashboard
          </button>
        )}
      </div>

      <Loaded q={q}>
        {(r) => {
          const single = r.from === r.to
          const rangeLabel = single ? fmtLong(r.from) : `${fmtDay(r.from)} to ${fmtDay(r.to)}`
          const sel = r.detail
          return (
            <>
              <Card className="drill-head">
                <nav className="crumbs" aria-label="Where this school is">
                  {r.school.place.map((p) => (
                    <span key={p.id}>
                      <button className="link-btn" onClick={() => onArea(p.id)}>
                        {p.name}
                      </button>
                      <ChevronRight size={14} aria-hidden />
                    </span>
                  ))}
                  <b aria-current="page">{r.school.name}</b>
                </nav>
                <div className="area-head">
                  <div>
                    <div className="muted small">
                      School · {r.school.place.map((p) => p.name).join(', ')} {r.school.detailed ? <span className="badge ok">Onboarded</span> : <span className="badge neutral">Network school</span>}
                    </div>
                    <h2>{r.school.name}</h2>
                  </div>
                </div>

                <div className="drill-controls">
                  <label className="field">
                    Term
                    <select
                      className="select"
                      value={termId}
                      onChange={(e) => {
                        setTermId(e.target.value)
                        setFrom(null)
                        setTo(null)
                        setSpan('day')
                      }}
                    >
                      {r.terms.map((t) => (
                        <option key={t.term_id} value={t.term_id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    From
                    <input className="input" type="date" min={r.days[0]} max={r.days[r.days.length - 1]} value={r.from} onChange={(e) => e.target.value && (setSpan('custom'), setFrom(e.target.value), setTo((t) => (t && t >= e.target.value ? t : e.target.value)))} />
                  </label>
                  <label className="field">
                    To
                    <input className="input" type="date" min={r.days[0]} max={r.days[r.days.length - 1]} value={r.to} onChange={(e) => e.target.value && (setSpan('custom'), setTo(e.target.value), setFrom((f) => (f && f <= e.target.value ? f : e.target.value)))} />
                  </label>
                  <div className="field">
                    Quick pick
                    <div className="seg" role="group" aria-label="Quick pick">
                      {SPANS.map((x) => (
                        <button key={x.id} aria-pressed={span === x.id} onClick={() => pickSpan(x.id)}>
                          {x.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="muted small" style={{ marginTop: 10 }}>
                  Showing <b>{rangeLabel}</b>. Weekends and holidays have no register, so the dates snap to the nearest school day.
                </p>
              </Card>

              <div ref={setSentinel} className="drill-sentinel" aria-hidden />
              <div className={`drill-sticky ${stuck ? 'stuck' : ''}`}>
                {stuck && (
                  <div className="drill-context" aria-hidden>
                    <strong>{r.school.name.replace(' Primary School', '')}</strong>
                    {sel && <span>{sel.cls.name}</span>}
                    <span>{rangeLabel}</span>
                    <span>{pct(r.totals.rate)}</span>
                  </div>
                )}
              <div className="seg drill-tabs" role="tablist" aria-label="School sections">
                {(
                  [
                    ['summary', 'Summary'],
                    ['classes', `Classes${sel ? `: ${sel.cls.name}` : ''}`],
                    ['teachers', 'Teachers'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              </div>

              {tab === 'summary' && (
                <div className="drill-section">
              <div className="grid tiles">
                <div className="card tile">
                  <div className="label">Attendance</div>
                  <div className="value">{pct(r.totals.rate)}</div>
                  <div className="sub">{rangeLabel}</div>
                </div>
                <div className="card tile">
                  <div className="label">Present</div>
                  <div className="value">{r.totals.present.toLocaleString()}</div>
                  <div className="sub">learner-days on time</div>
                </div>
                <div className="card tile">
                  <div className="label">Late</div>
                  <div className="value">{r.totals.late.toLocaleString()}</div>
                  <div className="sub">learner-days</div>
                </div>
                <div className={`card tile ${r.totals.absent > 0 ? 'alert' : ''}`}>
                  <div className="label">Absent</div>
                  <div className="value">{r.totals.absent.toLocaleString()}</div>
                  <div className="sub">learner-days</div>
                </div>
                <div className="card tile">
                  <div className="label">Learners</div>
                  <div className="value">{r.totals.learners.toLocaleString()}</div>
                  <div className="sub">{r.totals.flagged} flagged this term</div>
                </div>
              </div>

              <Card
                title={sel ? `Daily attendance, ${sel.cls.name}` : 'Daily attendance, whole school'}
                sub="Select a day on the chart to look at just that day. The shaded band is the period shown."
              >
                <div className="chart" style={{ cursor: 'pointer' }}>
                  <ResponsiveContainer>
                    <LineChart
                      data={chart!.points}
                      margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
                      onClick={(e) => {
                        const label = (e as { activeLabel?: string | number } | undefined)?.activeLabel
                        if (typeof label === 'string') setDay(label)
                      }}
                    >
                      <CartesianGrid vertical={false} stroke="var(--grid)" />
                      <XAxis dataKey="date" {...axisProps} tickFormatter={fmtShort} minTickGap={36} />
                      <YAxis {...axisProps} axisLine={false} domain={chart!.axis.domain} ticks={chart!.axis.ticks} tickFormatter={(v) => `${v}%`} />
                      <ReferenceArea x1={r.from} x2={r.to} fill="var(--s-main)" fillOpacity={0.14} stroke="var(--s-main)" strokeOpacity={0.5} />
                      <Tooltip
                        cursor={{ stroke: 'var(--axis)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null
                          const p = payload[0].payload as { date: string; rate: number }
                          return <Tip title={fmtDay(p.date)} rows={[{ label: 'Attendance', value: pct(p.rate), color: 'var(--s-main)' }]} />
                        }}
                      />
                      <Line dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>

                </div>
              )}
              {tab === 'classes' && (
                <div className="drill-section">
              <Card title="Classes" sub="Select a class to see its teacher and every learner in it.">
                <DataTable
                  label={`${r.school.name} classes`}
                  rows={r.classes}
                  rowKey={(c) => c.cls.class_id}
                  searchPlaceholder="Search classes or teachers"
                  pageSize={10}
                  defaultSort={{ id: 'class', dir: 'asc' }}
                  rowClassName={(c) => (classId === c.cls.class_id ? 'row-active' : undefined)}
                  onRowClick={(c) => chooseClass(classId === c.cls.class_id ? null : c.cls.class_id)}
                  columns={[
                    {
                      id: 'class',
                      header: 'Class',
                      value: (c) => c.cls.name,
                      cell: (c) => (
                        <button className="link-btn learner-name" aria-pressed={classId === c.cls.class_id} onClick={(e) => (e.stopPropagation(), chooseClass(classId === c.cls.class_id ? null : c.cls.class_id))}>
                          {c.cls.name}
                        </button>
                      ),
                    },
                    { id: 'teacher', header: 'Class teacher', filter: 'select', value: (c) => c.teacher.name },
                    { id: 'learners', header: 'Learners', align: 'right', value: (c) => c.learners },
                    { id: 'present', header: 'Present', align: 'right', value: (c) => c.present, narrowHide: true },
                    { id: 'late', header: 'Late', align: 'right', value: (c) => c.late, narrowHide: true },
                    { id: 'absent', header: 'Absent', align: 'right', value: (c) => c.absent, filter: 'range' },
                    { id: 'rate', header: 'Attendance', align: 'right', value: (c) => c.rate, cell: (c) => pct(c.rate), filter: 'range' },
                    { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged, cell: (c) => (c.flagged > 0 ? <span className="badge watch">{c.flagged}</span> : '0') },
                    { id: 'go', header: <span className="visually-hidden">Open</span>, always: true, noCsv: true, align: 'right', cell: () => <ChevronRight size={16} aria-hidden /> },
                  ]}
                />
              </Card>

              {sel && (
                <Card
                  title={`${sel.cls.name}: learners`}
                  sub={
                    <>
                      Class teacher <b>{sel.teacher.name}</b> · {sel.rows.length} learners · {rangeLabel}
                    </>
                  }
                  actions={
                    <button className="btn" onClick={() => chooseClass(null)}>
                      Close class
                    </button>
                  }
                >
                  <DataTable
                    label={`${sel.cls.name} learners`}
                    rows={sel.rows.map((x) => ({ ...x, flaggedText: x.flagged ? 'Flagged' : 'Not flagged' }))}
                    rowKey={(x) => x.student.student_id}
                    searchPlaceholder="Search name or admission number"
                    pageSize={10}
                    defaultSort={{ id: 'learner', dir: 'asc' }}
                    rowClassName={(x) => (open === x.student.student_id ? 'row-active' : undefined)}
                    expanded={(x) =>
                      open === x.student.student_id ? <DayGrid row={x} days={r.days} from={r.from} to={r.to} onDay={setDay} /> : null
                    }
                    columns={[
                      {
                        id: 'learner',
                        header: 'Learner',
                        value: (x) => `${x.student.last_name}, ${x.student.first_name}`,
                        cell: (x) => (
                          <>
                            <button className="link-btn learner-name" aria-expanded={open === x.student.student_id} onClick={() => setOpen(open === x.student.student_id ? null : x.student.student_id)}>
                              {x.student.last_name}, {x.student.first_name}
                            </button>
                            {x.flagged && (
                              <span className="badge watch" style={{ marginLeft: 8 }}>
                                Flagged
                              </span>
                            )}
                          </>
                        ),
                      },
                      { id: 'adm', header: 'Adm. no.', value: (x) => x.student.admission_no },
                      { id: 'sex', header: 'Sex', filter: 'select', value: (x) => x.student.sex },
                      { id: 'flag', header: 'Flag', hidden: true, filter: 'select', value: (x) => x.flaggedText },
                      ...(sel.singleDay
                        ? [
                            {
                              id: 'day',
                              header: `On ${fmtShort(r.from)}`,
                              filter: 'select' as const,
                              value: (x: (typeof sel.rows)[number]) => (x.cells[r.from] ? STATUS_LABEL[x.cells[r.from]] : 'No record'),
                              cell: (x: (typeof sel.rows)[number]) => <StatusCell status={x.cells[r.from] ?? null} date={r.from} />,
                            },
                          ]
                        : [
                            { id: 'present', header: 'Present', align: 'right' as const, value: (x: (typeof sel.rows)[number]) => x.present, narrowHide: true },
                            { id: 'late', header: 'Late', align: 'right' as const, value: (x: (typeof sel.rows)[number]) => x.late, narrowHide: true },
                            { id: 'absent', header: 'Absent', align: 'right' as const, value: (x: (typeof sel.rows)[number]) => x.absent, filter: 'range' as const },
                            {
                              id: 'rate',
                              header: 'Attendance',
                              align: 'right' as const,
                              filter: 'range' as const,
                              value: (x: (typeof sel.rows)[number]) => Math.round(x.rate),
                              cell: (x: (typeof sel.rows)[number]) => <span style={{ color: x.rate < 90 ? 'var(--absent-bd)' : undefined, fontWeight: x.rate < 90 ? 700 : undefined }}>{pct(x.rate, 0)}</span>,
                            },
                          ]),
                      { id: 'term', header: 'Term', align: 'right', value: (x) => Math.round(x.termRate), cell: (x) => pct(x.termRate, 0), filter: 'range' },
                      {
                        id: 'days',
                        header: <span className="visually-hidden">Days</span>,
                        always: true,
                        noCsv: true,
                        align: 'right',
                        cell: (x) => (
                          <button className="link-btn" onClick={() => setOpen(open === x.student.student_id ? null : x.student.student_id)}>
                            {open === x.student.student_id ? 'Hide days' : 'Day by day'}
                          </button>
                        ),
                      },
                    ]}
                  />
                  <div style={{ marginTop: 12 }}>
                    <StatusLegend />
                  </div>
                </Card>
              )}

                </div>
              )}
              {tab === 'teachers' && (
                <div className="drill-section">
              <Card title="Teachers" sub="Who is responsible for each class.">
                <DataTable
                  label={`${r.school.name} teachers`}
                  rows={r.teachers.map((t) => ({ ...t, row: t.cls ? r.classes.find((c) => c.cls.class_id === t.cls!.class_id) : undefined }))}
                  rowKey={(t) => t.teacher.teacher_id}
                  searchPlaceholder="Search teachers or classes"
                  columns={[
                    { id: 'teacher', header: 'Teacher', value: (t) => t.teacher.name, cell: (t) => <strong>{t.teacher.name}</strong> },
                    {
                      id: 'class',
                      header: 'Responsible for',
                      filter: 'select',
                      value: (t) => (t.cls ? t.cls.name : 'Whole school'),
                      cell: (t) =>
                        t.cls ? (
                          <button className="link-btn" onClick={() => chooseClass(t.cls!.class_id)}>
                            {t.cls.name} · {t.row?.learners} learners
                          </button>
                        ) : (
                          <span className="muted">Whole school</span>
                        ),
                    },
                    { id: 'rate', header: 'Class attendance, whole term', align: 'right', value: (t) => (t.row ? t.row.termRate : null), cell: (t) => (t.row ? pct(t.row.termRate) : '–'), filter: 'range' },
                  ]}
                />
              </Card>
                </div>
              )}
            </>
          )
        }}
      </Loaded>
    </div>
  )
}

type Row = NonNullable<Awaited<ReturnType<typeof getSchoolDrill>>['detail']>['rows'][number]

function DayGrid({ row, days, from, to, onDay }: { row: Row; days: string[]; from: string; to: string; onDay: (date: string) => void }) {
  const st = row.student
  return (
    <>
      <div className="day-grid" role="group" aria-label={`${st.first_name} ${st.last_name}, every school day this term`}>
        {days.map((dt) => (
          <button key={dt} className={`day-chip ${dt >= from && dt <= to ? 'in-range' : ''} ${weekdayOf(dt) === 1 ? 'monday' : ''}`} onClick={() => onDay(dt)} title={`${fmtDay(dt)}: select to view this day`}>
            <StatusCell status={row.cells[dt] ?? null} date={dt} />
            <small>{dt.slice(8)}</small>
          </button>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 6 }}>
        Outlined days are the period shown. Select a day to look at it on its own.
      </p>
    </>
  )
}
