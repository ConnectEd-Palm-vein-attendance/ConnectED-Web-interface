import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { listSchools } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, Tile, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { pct, pp } from '../lib/format'

/** System administrators only: every school on the platform side by side. */
export default function Schools() {
  const { session, rules, setSchool } = useSession()
  const navigate = useNavigate()
  const q = useApi(['schools', session.role, session.termId, rules], () => listSchools(session, rules))
  const open = (id: string) => {
    setSchool(id)
    navigate('/overview')
  }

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
                <DataTable
                  label="Schools"
                  rows={r.rows}
                  rowKey={(x) => x.school.school_id}
                  searchPlaceholder="Search schools or counties"
                  defaultSort={{ id: 'school', dir: 'asc' }}
                  columns={[
                    {
                      id: 'school',
                      header: 'School',
                      value: (x) => x.school.name,
                      cell: (x) => (
                        <>
                          <button className="link-btn" onClick={() => open(x.school.school_id)}>
                            {x.school.name}
                          </button>
                          <div className="muted small">
                            {x.school.county} · {x.school.school_id}
                          </div>
                        </>
                      ),
                    },
                    { id: 'county', header: 'County', value: (x) => x.school.county, filter: 'select', hidden: true },
                    { id: 'learners', header: 'Learners', align: 'right', value: (x) => x.learners, filter: 'range' },
                    { id: 'rate', header: 'Attendance', align: 'right', value: (x) => x.termRate, cell: (x) => pct(x.termRate), filter: 'range' },
                    { id: 'change', header: 'Change', align: 'right', value: (x) => (x.prevRate == null ? null : x.termRate - x.prevRate), cell: (x) => <span className="muted">{x.prevRate == null ? '–' : pp(x.termRate - x.prevRate)}</span> },
                    {
                      id: 'flagged',
                      header: 'Flagged',
                      align: 'right',
                      value: (x) => x.flagged,
                      filter: 'range',
                      cell: (x) => (x.flagged > 0 ? <span className={`badge ${x.highFlags > 0 ? 'high' : 'watch'}`}>{x.flagged}</span> : '0'),
                    },
                    { id: 'chronic', header: 'Chronically absent', align: 'right', value: (x) => x.chronic, filter: 'range' },
                    { id: 'palm', header: 'Palm enrolled', align: 'right', value: (x) => x.palmShare, cell: (x) => pct(x.palmShare, 0) },
                    {
                      id: 'open',
                      header: <span className="visually-hidden">Open</span>,
                      always: true,
                      noCsv: true,
                      align: 'right',
                      cell: (x) => (
                        <button className="btn icon" onClick={() => open(x.school.school_id)} aria-label={`Open ${x.school.name}`}>
                          <ChevronRight size={18} />
                        </button>
                      ),
                    },
                  ]}
                />
              </Card>
            </div>
          )
        }}
      </Loaded>
    </>
  )
}
