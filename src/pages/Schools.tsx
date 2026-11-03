import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { listSchools } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, Tile, useApi } from '../components/ui'
import { pct, pp } from '../lib/format'

/** System administrators only: every school on the platform side by side. */
export default function Schools() {
  const { session, rules, setSchool } = useSession()
  const navigate = useNavigate()
  const q = useApi(['schools', session.role, session.termId, rules], () => listSchools(session, rules))

  return (
    <>
      <PageHead title="All schools" sub="Every school on the platform for the selected term. Open one to see its own dashboard." />
      <Loaded q={q}>
        {(r) => {
          const learners = r.rows.reduce((n, x) => n + x.learners, 0)
          const flagged = r.rows.reduce((n, x) => n + x.flagged, 0)
          const high = r.rows.reduce((n, x) => n + x.highFlags, 0)
          const weighted = r.rows.reduce((n, x) => n + x.termRate * x.learners, 0) / learners
          return (
            <div className="grid">
              <div className="grid tiles">
                <Tile label="Schools" value={r.rows.length} sub={r.term.name} />
                <Tile label="Learners" value={learners.toLocaleString()} />
                <Tile label="Attendance, all schools" value={pct(weighted)} sub="Weighted by learners" />
                <Tile label="Flagged learners" value={flagged} sub={`${high} high priority`} alert={high > 0} />
              </div>
              <Card>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>School</th>
                        <th className="r">Learners</th>
                        <th className="r">Attendance</th>
                        <th className="r">Change</th>
                        <th className="r">Flagged</th>
                        <th className="r">Chronically absent</th>
                        <th className="r">Palm enrolled</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((x) => {
                        const open = () => {
                          setSchool(x.school.school_id)
                          navigate('/overview')
                        }
                        return (
                          <tr key={x.school.school_id}>
                            <td>
                              <button className="link-btn" onClick={open}>
                                {x.school.name}
                              </button>
                              <div className="muted small">
                                {x.school.county} · {x.school.school_id}
                              </div>
                            </td>
                            <td className="r">{x.learners}</td>
                            <td className="r">{pct(x.termRate)}</td>
                            <td className="r muted">{x.prevRate == null ? '–' : pp(x.termRate - x.prevRate)}</td>
                            <td className="r">
                              {x.flagged > 0 ? <span className={`badge ${x.highFlags > 0 ? 'high' : 'watch'}`}>{x.flagged}</span> : '0'}
                            </td>
                            <td className="r">{x.chronic}</td>
                            <td className="r">{pct(x.palmShare, 0)}</td>
                            <td className="r">
                              <button className="btn icon" onClick={open} aria-label={`Open ${x.school.name}`}>
                                <ChevronRight size={18} />
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )
        }}
      </Loaded>
    </>
  )
}
