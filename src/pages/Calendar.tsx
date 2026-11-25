import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, RefreshCw } from 'lucide-react'
import { AccessDenied } from '../data/api'
import { addCalendarEntry, analyticsStatus, listCalendar, removeCalendarEntry, runAnalytics, weekdaysBetween, type CalendarEntry, type CalendarKind } from '../data/calendar'
import { schoolById } from '../data/schools'
import { useSession } from '../state/session'
import { Card, Denied, PageHead } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { fmtDay, fmtStamp } from '../lib/format'

const KIND_LABEL: Record<CalendarKind, string> = { TERM: 'Term', HOLIDAY: 'Holiday', CLOSURE: 'Closure' }
const KIND_BADGE: Record<CalendarKind, string> = { TERM: 'ok', HOLIDAY: 'neutral', CLOSURE: 'watch' }
const KIND_HELP: Record<CalendarKind, string> = {
  TERM: 'Weekdays inside a term are school days: a register is expected from every class.',
  HOLIDAY: 'A public holiday or half-term inside a term: no register expected.',
  CLOSURE: 'The school was shut (floods, strike, exams…): no register expected.',
}

/** Everything that depends on which days are school days. */
const AFFECTED = ['calendar', 'analytics-status', 'live', 'insights', 'live-overview', 'live-flags', 'live-register', 'live-learner', 'live-report', 'live-capture', 'nav-flags', 'rules-current', 'rules-preview', 'pulse', 'insight', 'explore', 'explore-answer']

export default function Calendar() {
  const { session } = useSession()
  const qc = useQueryClient()
  const canEdit = session.role === 'SYSTEM_ADMIN' || session.role === 'SCHOOL_ADMIN'
  const schoolName = schoolById(session.schoolId)?.name ?? session.schoolId

  const entries = useQuery({ queryKey: ['calendar', session.schoolId], queryFn: () => listCalendar(session), retry: false })
  const status = useQuery({ queryKey: ['analytics-status', session.schoolId], queryFn: () => analyticsStatus(session), retry: false, refetchInterval: 30_000 })
  const refresh = () => qc.invalidateQueries({ predicate: (q) => AFFECTED.includes(String(q.queryKey[0])) })

  const [kind, setKind] = useState<CalendarKind>('TERM')
  const [name, setName] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [national, setNational] = useState(session.role === 'SYSTEM_ADMIN')
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const add = useMutation({
    mutationFn: () => addCalendarEntry({ kind, name: name.trim(), startsOn, endsOn: endsOn || startsOn, schoolId: national ? null : session.schoolId }),
    onSuccess: () => {
      setName('')
      setStartsOn('')
      setEndsOn('')
      setError(null)
      refresh()
    },
    onError: (e) => setError((e as Error).message),
  })
  const remove = useMutation({
    mutationFn: (id: string) => removeCalendarEntry(id),
    onSuccess: () => {
      setConfirming(null)
      refresh()
    },
    onError: (e) => setError((e as Error).message),
  })
  const rerun = useMutation({ mutationFn: runAnalytics, onSuccess: refresh, onError: (e) => setError((e as Error).message) })

  if (entries.error instanceof AccessDenied) return <Denied message={entries.error.message} />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (endsOn && endsOn < startsOn) return setError('The end date is before the start date.')
    add.mutate()
  }
  const list = entries.data ?? []
  const hasTerm = list.some((x) => x.kind === 'TERM')
  const run = status.data?.runs.find((r) => r.scope === session.schoolId)
  const scopeOf = (x: CalendarEntry) => (x.schoolId ? (schoolById(x.schoolId)?.name ?? x.schoolId) : 'All schools')

  return (
    <>
      <PageHead
        title="School calendar"
        sub={`Term dates, holidays and closures for ${schoolName}. The analytics use them to know which days a register is expected.`}
      />

      {entries.error ? (
        <div className="card empty">The calendar needs the ConnectEd server: {(entries.error as Error).message}</div>
      ) : (
        <>
          {!hasTerm && entries.data && (
            <div className="note" style={{ marginBottom: 16 }}>
              <b>No term dates yet.</b> Until a term is entered, school days are taken to be the days registers arrived, so a school or class that stops
              sending registers altogether can't be noticed. Add the current term first.
            </div>
          )}

          <div className="grid two-one">
            <Card title="Dates in force" sub="National dates apply to every school; a school's own dates add to them.">
              {list.length === 0 ? (
                <p className="muted">{entries.isLoading ? 'Loading…' : 'Nothing entered yet.'}</p>
              ) : (
                <DataTable
                  label="Calendar"
                  rows={list}
                  rowKey={(x) => x.id}
                  searchPlaceholder="Search names"
                  defaultSort={{ id: 'start', dir: 'asc' }}
                  columns={[
                    { id: 'kind', header: 'Type', filter: 'select', value: (x) => KIND_LABEL[x.kind], cell: (x) => <span className={`badge ${KIND_BADGE[x.kind]}`}>{KIND_LABEL[x.kind]}</span> },
                    { id: 'name', header: 'Name', value: (x) => x.name },
                    { id: 'start', header: 'From', value: (x) => x.startsOn, cell: (x) => fmtDay(x.startsOn) },
                    { id: 'end', header: 'To', value: (x) => x.endsOn, cell: (x) => fmtDay(x.endsOn) },
                    { id: 'days', header: 'Weekdays', align: 'right', value: (x) => weekdaysBetween(x.startsOn, x.endsOn) },
                    { id: 'scope', header: 'Applies to', filter: 'select', value: scopeOf },
                    ...(canEdit
                      ? [
                          {
                            id: 'remove',
                            header: <span className="visually-hidden">Remove</span>,
                            always: true,
                            noCsv: true,
                            align: 'right' as const,
                            cell: (x: CalendarEntry) => {
                              const mine = session.role === 'SYSTEM_ADMIN' || x.schoolId === session.schoolId
                              if (!mine) return null
                              return confirming === x.id ? (
                                <span style={{ display: 'inline-flex', gap: 6 }}>
                                  <button className="btn" disabled={remove.isPending} onClick={() => remove.mutate(x.id)}>
                                    Confirm remove
                                  </button>
                                  <button className="btn" onClick={() => setConfirming(null)}>
                                    Keep
                                  </button>
                                </span>
                              ) : (
                                <button className="btn" onClick={() => setConfirming(x.id)}>
                                  Remove
                                </button>
                              )
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </Card>

            <div className="grid" style={{ alignContent: 'start' }}>
              {canEdit ? (
                <Card title="Add dates">
                  <form className="auth-form" onSubmit={submit}>
                    <label className="field">
                      Type
                      <select className="select" value={kind} onChange={(e) => setKind(e.target.value as CalendarKind)}>
                        {(Object.keys(KIND_LABEL) as CalendarKind[]).map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="muted small">{KIND_HELP[kind]}</p>
                    <label className="field">
                      Name
                      <input
                        className="input"
                        value={name}
                        maxLength={80}
                        placeholder={kind === 'TERM' ? 'Term 3 2026' : kind === 'HOLIDAY' ? 'Mashujaa Day' : 'Closed: flooding'}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
                      <label className="field">
                        From
                        <input className="input" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
                      </label>
                      <label className="field">
                        To {kind !== 'TERM' && <span className="muted small">(blank: one day)</span>}
                        <input className="input" type="date" value={endsOn} min={startsOn || undefined} onChange={(e) => setEndsOn(e.target.value)} required={kind === 'TERM'} />
                      </label>
                    </div>
                    {session.role === 'SYSTEM_ADMIN' && (
                      <label className="field">
                        Applies to
                        <select className="select" value={national ? 'all' : 'school'} onChange={(e) => setNational(e.target.value === 'all')}>
                          <option value="all">All schools (national)</option>
                          <option value="school">{schoolName} only</option>
                        </select>
                      </label>
                    )}
                    {error && (
                      <div className="form-error" role="alert">
                        {error}
                      </div>
                    )}
                    <button className="btn primary" type="submit" disabled={add.isPending}>
                      <CalendarCheck size={16} aria-hidden /> {add.isPending ? 'Saving…' : 'Add'}
                    </button>
                  </form>
                </Card>
              ) : (
                <div className="note">Only administrators can change the calendar.</div>
              )}

              <Card title="Analysis" sub="Insights and the live pages are refreshed after every sync, and at least every 30 minutes.">
                {status.data ? (
                  <>
                    <p className="small">
                      {run ? (
                        <>
                          Last run {fmtStamp(new Date(run.lastRunAt).toISOString())}
                          {run.asOf ? <>, on registers up to {fmtDay(run.asOf)} ({run.insights} insights).</> : ', with no registers to analyse yet.'}
                        </>
                      ) : (
                        'Not run since the last calendar change; it will run within a minute.'
                      )}
                    </p>
                    {run?.lastError && <p className="form-error small">Last run failed: {run.lastError}</p>}
                    {status.data.pendingDays > 0 && <p className="muted small">{status.data.pendingDays} day(s) of new registers waiting to be summarised.</p>}
                  </>
                ) : (
                  <p className="muted small">{status.error ? (status.error as Error).message : 'Loading…'}</p>
                )}
                {canEdit && (
                  <button className="btn" style={{ marginTop: 10 }} disabled={rerun.isPending} onClick={() => rerun.mutate()}>
                    <RefreshCw size={16} aria-hidden /> {rerun.isPending ? 'Running…' : 'Run now'}
                  </button>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </>
  )
}
