import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { liveCapture } from '../../data/live'
import { useSession } from '../../state/session'
import { DataTable } from '../../components/DataTable'
import { axisProps, Card, ChartCard, Loaded, Swatch, Tile, Tip, useApi } from '../../components/ui'
import { fmtDay, fmtLong, fmtMinutes, fmtShort, fmtStamp, pct } from '../../lib/format'

const n = (v: number | null) => v ?? NaN
const mins = (v: number | null) => (v === null ? '–' : fmtMinutes(v))

/** Capture & sync from mirrored records: delay to the server, capture method, devices, upload batches. */
export default function LiveCaptureSync() {
  const { session } = useSession()
  const q = useApi(['live-capture', session.schoolId], () => liveCapture(session))
  return (
    <Loaded q={q}>
      {(c) => {
        const termName = c.period.term?.name ?? 'the last 14 weeks'
        // today is left out while registers are still arriving
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
        const quiet = c.asOf < today ? c.devices.filter((d) => d.lastCapture < c.asOf) : []
        return (
          <>
            <div className="grid tiles">
              <Tile label="Median check-in → server" value={mins(c.latency.median)} sub={`${c.checkins.toLocaleString()} check-ins, ${termName}`} />
              <Tile label="95th percentile" value={mins(c.latency.p95)} sub={`Slowest: ${mins(c.latency.max)}`} />
              <Tile label="Reached the server within 15 min" value={c.latency.within15 === null ? '–' : c.latency.within15.toFixed(1)} unit={c.latency.within15 === null ? undefined : '%'} sub="Of check-ins this term" />
              <Tile
                label="Upload batches"
                value={c.sync.batches.toLocaleString()}
                alert={c.sync.rejected > 0}
                sub={c.sync.batches ? `${c.sync.rejected} rejected · ${c.sync.duplicates} duplicates safely ignored` : 'No batch records from the hub yet'}
              />
            </div>

            {quiet.length > 0 && (
              <div className="note" style={{ marginBottom: 16 }}>
                <b>{quiet.length} device{quiet.length === 1 ? '' : 's'}</b> sent nothing for the latest school day ({fmtDay(c.asOf)}): {quiet.map((d) => `${d.deviceId} (last ${fmtDay(d.lastCapture)})`).join(', ')}.
              </div>
            )}

            <div className="grid two">
              <ChartCard
                title="Check-in to server delay"
                sub="Share of check-ins by time from capture to arrival on the server"
                chart={
                  <div className="chart">
                    <ResponsiveContainer>
                      <BarChart data={c.bins} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} barCategoryGap="20%">
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="label" {...axisProps} interval={0} tick={{ fontSize: 11 }} />
                        <YAxis {...axisProps} axisLine={false} tickFormatter={(v) => `${v}%`} />
                        <Tooltip
                          cursor={{ fill: 'var(--surface-2)' }}
                          content={({ active, payload }) =>
                            active && payload?.length ? (
                              <Tip
                                title={String(payload[0].payload.label)}
                                rows={[
                                  { label: 'Share', value: pct(Number(payload[0].value)), color: 'var(--s-main)' },
                                  { label: 'Check-ins', value: String(payload[0].payload.count) },
                                ]}
                              />
                            ) : null
                          }
                        />
                        <Bar dataKey="share" fill="var(--s-main)" radius={[4, 4, 0, 0]} maxBarSize={56} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{ head: ['Delay', 'Check-ins', 'Share'], alignRight: [1, 2], rows: c.bins.map((b) => [b.label, b.count, pct(b.share)]) }}
              />

              <ChartCard
                title="Check-in method by week"
                sub="Share of check-ins by how the learner was identified"
                legend={
                  <>
                    <span>
                      <Swatch color="var(--s-palm)" /> Palm vein
                    </span>
                    <span>
                      <Swatch color="var(--s-qr)" /> QR card
                    </span>
                    <span>
                      <Swatch color="var(--s-manual)" /> Manual
                    </span>
                  </>
                }
                chart={
                  <div className="chart">
                    <ResponsiveContainer>
                      <LineChart data={c.weekly} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="week" {...axisProps} tickFormatter={fmtShort} />
                        <YAxis {...axisProps} axisLine={false} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                        <Tooltip
                          cursor={{ stroke: 'var(--axis)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null
                            const w = payload[0].payload as (typeof c.weekly)[number]
                            return (
                              <Tip
                                title={`Week of ${fmtShort(w.week)}`}
                                rows={[
                                  { label: 'Palm vein', value: pct(n(w.palm)), color: 'var(--s-palm)' },
                                  { label: 'QR card', value: pct(n(w.qr)), color: 'var(--s-qr)' },
                                  { label: 'Manual', value: pct(n(w.manual)), color: 'var(--s-manual)' },
                                  { label: 'Median delay', value: mins(w.medianMin) },
                                ]}
                              />
                            )
                          }}
                        />
                        <Line dataKey="palm" stroke="var(--s-palm)" strokeWidth={2} dot={false} />
                        <Line dataKey="qr" stroke="var(--s-qr)" strokeWidth={2} dot={false} />
                        <Line dataKey="manual" stroke="var(--s-manual)" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{
                  head: ['Week of', 'Palm', 'QR', 'Manual', 'Median delay'],
                  alignRight: [1, 2, 3, 4],
                  rows: c.weekly.map((w) => [fmtShort(w.week), pct(n(w.palm)), pct(n(w.qr)), pct(n(w.manual)), mins(w.medianMin)]),
                }}
              />
            </div>

            <Card title="Capture devices" className="stack" sub="Fallback = check-ins made by QR card or manually rather than palm.">
              <DataTable
                label="Capture devices"
                rows={c.devices}
                rowKey={(d) => d.deviceId}
                searchPlaceholder="Search devices or classes"
                searchText={(d) => d.classes.join(' ')}
                columns={[
                  { id: 'device', header: 'Device', value: (d) => d.deviceId },
                  { id: 'classes', header: 'Classes', value: (d) => d.classes.join(', ') },
                  { id: 'records', header: 'Records', align: 'right', value: (d) => d.records, cell: (d) => d.records.toLocaleString() },
                  { id: 'median', header: 'Median delay', align: 'right', value: (d) => n(d.medianMin), cell: (d) => mins(d.medianMin) },
                  { id: 'fallback', header: 'Fallback', align: 'right', value: (d) => n(d.fallbackShare), cell: (d) => pct(n(d.fallbackShare), 0), filter: 'range' },
                  { id: 'rejected', header: 'Rejected', align: 'right', value: (d) => d.rejected, cell: (d) => (d.rejected ? <span className="badge watch">{d.rejected}</span> : '0') },
                  {
                    id: 'last',
                    header: 'Last capture',
                    value: (d) => d.lastCapture,
                    cell: (d) => <span className={d.lastCapture < c.asOf ? 'delta-down small' : 'small'}>{fmtDay(d.lastCapture)}</span>,
                  },
                  { id: 'sync', header: 'Last sync', hidden: true, value: (d) => d.lastSync ?? '', cell: (d) => (d.lastSync ? fmtStamp(d.lastSync) : '–') },
                ]}
              />
            </Card>
            <p className="muted small" style={{ marginTop: 12 }}>
              Delay = time from the check-in on the device to the record reaching this server, attended records only. {c.retried.toLocaleString()} record(s) needed more than one upload
              attempt. Registers up to {fmtLong(c.asOf)}.
            </p>
          </>
        )
      }}
    </Loaded>
  )
}
