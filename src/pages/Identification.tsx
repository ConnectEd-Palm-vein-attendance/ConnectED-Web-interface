// Implements: NFR-05, MR-Model-Validation
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getCaptureQuality } from '../data/api'
import { useSession } from '../state/session'
import { axisProps, ChartCard, Denied, Loaded, PageHead, Swatch, Tile, Tip, useApi } from '../components/ui'
import { pct } from '../lib/format'

export default function Identification() {
  const { session, schoolMeta } = useSession()
  const q = useApi(['capture', session], () => getCaptureQuality(session))
  if (session.role !== 'ADMIN') return <Denied message="Identification test results are for administrators and the research team." />

  return (
    <>
      <PageHead
        title="Identification tests"
        sub="Model validation for the palm-vein matcher (MR-Model-Validation, NFR-05): how often it wrongly accepts or wrongly rejects a palm at a given match threshold."
      />
      <Loaded q={q}>
        {(c) => {
          const id = c.identification
          if (!id)
            return (
              <div className="note">
                <b>{schoolMeta.school.name} is QR only.</b> The biometric consent gate has not been passed here, so no palm scanner is
                issued, no palm data is captured and there is nothing to test. Learners check in with QR cards or authorised manual
                marking. Pick a school with palm capture to see identification results.
              </div>
            )
          return (
            <>
              <div className="grid tiles">
                <Tile label="Accuracy" value={pct(id.accuracy, 2)} sub={`At threshold ${id.threshold}`} />
                <Tile label="False accept rate (FAR)" value={pct(id.far, 2)} sub="Wrong learner matched" />
                <Tile label="False reject rate (FRR)" value={pct(id.frr, 2)} sub="Enrolled learner not recognised: falls back to QR" />
                <Tile label="Test attempts" value={(id.genuine + id.impostor).toLocaleString()} sub={`${id.genuine.toLocaleString()} genuine · ${id.impostor.toLocaleString()} impostor`} />
              </div>
              <ChartCard
                title="Error rates by match threshold"
                sub="Raising the threshold cuts false accepts but rejects more enrolled learners."
                legend={
                  <>
                    <span>
                      <Swatch color="var(--s-qr)" /> False accept (FAR)
                    </span>
                    <span>
                      <Swatch color="var(--s-manual)" /> False reject (FRR)
                    </span>
                    <span className="muted">Dashed line: current threshold {id.threshold} (Android SDK scale)</span>
                  </>
                }
                chart={
                  <div className="chart tall">
                    <ResponsiveContainer>
                      <LineChart data={id.curve} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="threshold" type="number" domain={[400, 950]} {...axisProps} ticks={[400, 500, 600, 650, 700, 800, 900]} />
                        <YAxis {...axisProps} axisLine={false} tickFormatter={(v) => `${v}%`} />
                        <ReferenceLine x={id.threshold} stroke="var(--ink-2)" strokeDasharray="4 4" />
                        <Tooltip
                          cursor={{ stroke: 'var(--axis)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null
                            const p = payload[0].payload as (typeof id.curve)[number]
                            return (
                              <Tip
                                title={`Threshold ${p.threshold}`}
                                rows={[
                                  { label: 'FAR', value: pct(p.far, 2), color: 'var(--s-qr)' },
                                  { label: 'FRR', value: pct(p.frr, 2), color: 'var(--s-manual)' },
                                ]}
                              />
                            )
                          }}
                        />
                        <Line dataKey="far" stroke="var(--s-qr)" strokeWidth={2} dot={false} />
                        <Line dataKey="frr" stroke="var(--s-manual)" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{
                  head: ['Threshold', 'FAR', 'FRR'],
                  alignRight: [0, 1, 2],
                  rows: id.curve.filter((p) => p.threshold % 50 === 0).map((p) => [p.threshold, pct(p.far, 2), pct(p.frr, 2)]),
                }}
              />
              <div className="note" style={{ marginTop: 16 }}>
                These figures come from a <b>synthetic</b> trial set. Replace them with the offline test protocol results from real
                scanners. NFR-05 does not yet set a numeric accuracy target; agree one with the supervisor so this page can show pass or fail.
              </div>
            </>
          )
        }}
      </Loaded>
    </>
  )
}
