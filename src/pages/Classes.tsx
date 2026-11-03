import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { getMeta, getTermReport } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, useApi } from '../components/ui'
import { pct } from '../lib/format'

export default function Classes() {
  const { session, rules } = useSession()
  const meta = getMeta(session.schoolId)
  const q = useApi(['report', session, rules], () => getTermReport(session, rules))
  return (
    <>
      <PageHead title="Classes" sub="Open a class to see its daily register and each learner's pattern." />
      <Loaded q={q}>
        {(r) => (
          <Card>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Class teacher</th>
                    <th className="r">Learners</th>
                    <th className="r">Attendance</th>
                    <th className="r">Chronically absent</th>
                    <th className="r">Flagged</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {r.classRows.map((c) => {
                    const cls = meta.classes.find((x) => x.class_id === c.class_id)!
                    return (
                      <tr key={c.class_id}>
                        <td>
                          <Link className="learner-name" to={`/classes/${c.class_id}`}>
                            {c.name}
                          </Link>
                        </td>
                        <td>{meta.teachers.find((t) => t.teacher_id === cls.teacher_id)?.name}</td>
                        <td className="r">{c.learners}</td>
                        <td className="r">{pct(c.rate)}</td>
                        <td className="r">{c.chronic}</td>
                        <td className="r">{c.flagged > 0 ? <span className="badge watch">{c.flagged}</span> : '0'}</td>
                        <td className="r">
                          <Link to={`/classes/${c.class_id}`} aria-label={`Open ${c.name}`}>
                            <ChevronRight size={18} />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </Loaded>
    </>
  )
}
