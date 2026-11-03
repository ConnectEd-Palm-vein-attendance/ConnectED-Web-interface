// Implements: NFR-01, NFR-02, FR-06
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getCaptureQuality, getMeta } from '../data/api'
import { useSession } from '../state/session'
import { axisProps, Card, ChartCard, Denied, Loaded, PageHead, Swatch, Tile, Tip, useApi } from '../components/ui'
import { fmtLong, fmtMinutes, fmtShort, fmtStamp, pct } from '../lib/format'

const meta = getMeta()

export default function CaptureSync() {
  const { session } = useSession()
  const q = useApi(['capture', session], () => getCaptureQuality(session))
  if (session.role !== 'ADMIN') return <Denied message="Capture and sync diagnostics are for administrators and the research team." />

  return (
    <>
      <PageHead
        title="Capture & sync"
        sub="How quickly classroom check-ins reach the dashboard, and how well each scanner is working. This is the research latency metric, kept separate from attendance rate."
      />
      <Loaded q={q}>
        {(c) => {
          const weekly = c.weekly
          const nfrOk = c.nfr01.share >= 95
          const methodSub = c.palmGoLive
            ? `Share of attended learner-days. Palm went live on ${fmtShort(c.palmGoLive)}, after the consent gate; from then on, rising QR or manual use means palm checks are failing.`
            : 'Share of attended learner-days. This school is QR only: the biometric consent gate has not been passed, so learners check in by QR card or authorised manual marking.'
          const phonesSub = c.palmGoLive
            ? 'Fallback = learners enrolled for palm who were checked in by QR or manually instead.'
            : 'QR only: phones scan QR cards with the camera, so there is no palm fallback to measure.'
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
                  sub={methodSub}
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

                <Card title="Scanner phones" sub={phonesSub}>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Device</th>
                          <th>Class</th>
                          <th className="r">Fallback (term)</th>
                          <th className="r">Fallback (last 2 wks)</th>
                          <th className="r">Signal at register</th>
                          <th className="r">Duplicates ignored</th>
                          <th className="r">Retries</th>
                          <th>Last sync</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.devices.map((d) => (
                          <tr key={d.device_id}>
                            <td>
                              <b>{d.device_id}</b>
                              <div className="muted small">{d.platform}</div>
                            </td>
                            <td>{d.className}</td>
                            <td className="r">{pct(d.fallbackRate)}</td>
                            <td className="r">
                              {d.fallbackRecent > 10 ? <span className="badge fallback">{pct(d.fallbackRecent)} · check scanner</span> : pct(d.fallbackRecent)}
                            </td>
                            <td className="r">{pct(d.onlineShare, 0)} of days</td>
                            <td className="r">{d.duplicates}</td>
                            <td className="r">{d.failedAttempts}</td>
                            <td className="small">{d.lastSync ? fmtStamp(d.lastSync) : '–'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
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
