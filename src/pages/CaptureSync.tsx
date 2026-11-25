import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getCaptureQuality, getMeta } from '../data/api'
import { can } from '../data/roles'
import { useSession } from '../state/session'
import { DataTable } from '../components/DataTable'
import { axisProps, Card, ChartCard, Denied, Loaded, PageHead, Swatch, Tile, Tip, useApi } from '../components/ui'
import { fmtLong, fmtMinutes, fmtShort, fmtStamp, pct } from '../lib/format'
import { DemoNote } from '../components/LiveBits'
import { useLive } from '../data/live'
import LiveCaptureSync from './live/LiveCaptureSync'

const CAPTURE_SUB =
  'How quickly classroom check-ins reach the dashboard, and how well each scanner is working. This is the research latency metric, kept separate from attendance rate.'

export default function CaptureSync() {
  const { session } = useSession()
  const live = useLive(session)
  if (!can(session.role, 'capture')) return <Denied message="Capture and sync diagnostics are for school and system administrators." />
  if (live === 'loading') return <div className="card empty">Loading…</div>
  if (!live) return <DemoCaptureSync />
  return (
    <>
      <PageHead title="Capture & sync" sub={CAPTURE_SUB} />
      <LiveCaptureSync />
    </>
  )
}

function DemoCaptureSync() {
  const { session } = useSession()
  const meta = getMeta(session.schoolId)
  const q = useApi(['capture', session], () => getCaptureQuality(session))
  if (!can(session.role, 'capture')) return <Denied message="Capture and sync diagnostics are for school and system administrators." />

  return (
    <>
      <PageHead title="Capture & sync" sub={CAPTURE_SUB} />
      <DemoNote />
      <Loaded q={q}>
        {(c) => {
          const weekly = c.weekly
          const nfrOk = c.nfr01.share >= 95
          return (
            <>
              <div className="grid tiles">
                <Tile label="Median check-in → dashboard" value={fmtMinutes(c.latency.median)} sub={`${c.records.toLocaleString()} records, ${c.term.name}`} />
                <Tile label="95th percentile" value={fmtMinutes(c.latency.p95)} sub={`Slowest: ${fmtMinutes(c.latency.max)}`} />
                <Tile
                  label="NFR-01 · synced ≤ 60 s after signal returns"
                  value={pct(c.nfr01.share)}
                  sub={
                    <>
                      Target ≥ 95% · <span className={`badge ${nfrOk ? 'ok' : 'high'}`}>{nfrOk ? 'Met' : 'Not met'}</span>
                    </>
                  }
                />
                <Tile label="Records lost (NFR-02)" value={c.sync.lost} sub={`${c.sync.duplicates} duplicate retransmissions safely ignored`} />
              </div>

              <div className="grid two">
                <ChartCard
                  title="Check-in to dashboard delay"
                  sub="Share of all records, by time from capture to central commit"
                  chart={
                    <div className="chart">
                      <ResponsiveContainer>
                        <BarChart data={c.latency.bins} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} barCategoryGap="18%">
                          <CartesianGrid vertical={false} stroke="var(--grid)" />
                          <XAxis dataKey="label" {...axisProps} interval={0} fontSize={11} />
                          <YAxis {...axisProps} axisLine={false} tickFormatter={(v) => `${v}%`} />
                          <Tooltip
                            cursor={{ fill: 'var(--surface-2)' }}
                            content={({ active, payload }) =>
                              active && payload?.length ? (
                                <Tip
                                  title={String(payload[0].payload.label)}
                                  rows={[
                                    { label: 'Share', value: pct(Number(payload[0].value)), color: 'var(--s-main)' },
                                    { label: 'Records', value: Number(payload[0].payload.count).toLocaleString() },
                                  ]}
                                />
                              ) : null
                            }
                          />
                          <Bar dataKey="share" fill="var(--s-main)" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  }
                  table={{
                    head: ['Delay', 'Records', 'Share'],
                    alignRight: [1, 2],
                    rows: c.latency.bins.map((b) => [b.label, b.count.toLocaleString(), pct(b.share)]),
                  }}
                  extra={
                    <p className="muted small" style={{ marginTop: 10 }}>
                      Two groups: phones with signal at register time sync within seconds; the rest wait until the teacher reaches coverage.
                    </p>
                  }
                />

                <ChartCard
                  title="Check-in method by week"
                  sub="Share of attended learner-days. Rising QR or manual use means palm checks are failing."
                  legend={
                    <>
                      <span>
                        <Swatch color="var(--s-palm)" /> Palm vein
                      </span>
                      <span>
                        <Swatch color="var(--s-manual)" /> Manual
                      </span>
                      <span>
                        <Swatch color="var(--s-qr)" /> QR card
                      </span>
                    </>
                  }
                  chart={
                    <div className="chart">
                      <ResponsiveContainer>
                        <BarChart data={weekly} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} barCategoryGap="22%">
                          <CartesianGrid vertical={false} stroke="var(--grid)" />
                          <XAxis dataKey="week" {...axisProps} tickFormatter={fmtShort} />
                          <YAxis {...axisProps} axisLine={false} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                          <Tooltip
                            cursor={{ fill: 'var(--surface-2)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const w = payload[0].payload as (typeof weekly)[number]
                              return (
                                <Tip
                                  title={`Week of ${fmtShort(w.week)}`}
                                  rows={[
                                    { label: 'Palm vein', value: pct(w.palm), color: 'var(--s-palm)' },
                                    { label: 'Manual', value: pct(w.manual), color: 'var(--s-manual)' },
                                    { label: 'QR card', value: pct(w.qr), color: 'var(--s-qr)' },
                                  ]}
                                />
                              )
                            }}
                          />
                          <Bar dataKey="palm" stackId="m" fill="var(--s-palm)" stroke="var(--surface)" strokeWidth={1} />
                          <Bar dataKey="manual" stackId="m" fill="var(--s-manual)" stroke="var(--surface)" strokeWidth={1} />
                          <Bar dataKey="qr" stackId="m" fill="var(--s-qr)" stroke="var(--surface)" strokeWidth={1} radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  }
                  table={{
                    head: ['Week of', 'Palm vein', 'Manual', 'QR card'],
                    alignRight: [1, 2, 3],
                    rows: weekly.map((w) => [fmtShort(w.week), pct(w.palm), pct(w.manual), pct(w.qr)]),
                  }}
                />
              </div>

              <div className="stack">
                <ChartCard
                  title="Reaching the dashboard within 15 minutes"
                  sub="Share of each week's records committed centrally within 15 minutes of check-in. Depends mostly on whether phones have signal at register time."
                  chart={
                    <div className="chart">
                      <ResponsiveContainer>
                        <LineChart data={weekly} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                          <CartesianGrid vertical={false} stroke="var(--grid)" />
                          <XAxis dataKey="week" {...axisProps} tickFormatter={fmtShort} />
                          <YAxis {...axisProps} axisLine={false} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} />
                          <Tooltip
                            cursor={{ stroke: 'var(--axis)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const w = payload[0].payload as (typeof weekly)[number]
                              return (
                                <Tip
                                  title={`Week of ${fmtShort(w.week)}`}
                                  rows={[
                                    { label: 'Within 15 min', value: pct(w.within15), color: 'var(--s-main)' },
                                    { label: 'Median delay', value: fmtMinutes(w.medianMin) },
                                    { label: '95th percentile', value: fmtMinutes(w.p95Min) },
                                  ]}
                                />
                              )
                            }}
                          />
                          <Line type="linear" dataKey="within15" stroke="var(--s-main)" strokeWidth={2} dot={{ r: 3, fill: 'var(--s-main)', stroke: 'var(--surface)', strokeWidth: 2 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  }
                  table={{
                    head: ['Week of', 'Within 15 min', 'Median delay', '95th percentile'],
                    alignRight: [1, 2, 3],
                    rows: weekly.map((w) => [fmtShort(w.week), pct(w.within15), fmtMinutes(w.medianMin), fmtMinutes(w.p95Min)]),
                  }}
                />

                <Card title="Scanner phones" sub="Fallback = learners enrolled for palm who were checked in by QR or manually instead.">
                  <DataTable
                    label="Scanner phones"
                    rows={c.devices}
                    rowKey={(d) => d.device_id}
                    searchPlaceholder="Search phones or classes"
                    columns={[
                      {
                        id: 'device',
                        header: 'Device',
                        value: (d) => d.device_id,
                        cell: (d) => (
                          <>
                            <b>{d.device_id}</b>
                            <div className="muted small">{d.platform}</div>
                          </>
                        ),
                      },
                      { id: 'class', header: 'Class', value: (d) => d.className, filter: 'select' },
                      { id: 'fb', header: 'Fallback (term)', align: 'right', value: (d) => d.fallbackRate, cell: (d) => pct(d.fallbackRate), filter: 'range' },
                      {
                        id: 'fb2',
                        header: 'Fallback (last 2 wks)',
                        align: 'right',
                        value: (d) => d.fallbackRecent,
                        filter: 'range',
                        cell: (d) => (d.fallbackRecent > 10 ? <span className="badge fallback">{pct(d.fallbackRecent)} · check scanner</span> : pct(d.fallbackRecent)),
                      },
                      { id: 'online', header: 'Signal at register', align: 'right', value: (d) => d.onlineShare, cell: (d) => `${pct(d.onlineShare, 0)} of days` },
                      { id: 'dup', header: 'Duplicates ignored', align: 'right', value: (d) => d.duplicates },
                      { id: 'retry', header: 'Retries', align: 'right', value: (d) => d.failedAttempts },
                      { id: 'sync', header: 'Last sync', value: (d) => d.lastSync ?? '', cell: (d) => <span className="small">{d.lastSync ? fmtStamp(d.lastSync) : '–'}</span> },
                    ]}
                  />
                </Card>

                <div className="note">
                  <b>Paper-register baseline:</b> not yet measured. The research compares these delays with how long a paper register takes to reach the
                  head teacher; add that figure here once the baseline study is done. Data as of {fmtLong(meta.asOf(session.termId))}.
                </div>
              </div>
            </>
          )
        }}
      </Loaded>
    </>
  )
}
