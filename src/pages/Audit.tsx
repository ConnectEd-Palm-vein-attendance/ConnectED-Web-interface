import { listAudit, ROLE_LABEL } from '../data/api'
import type { AuditEvent } from '../data/types'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { fmtStamp } from '../lib/format'

const ACTION_LABEL: Record<AuditEvent['action'], { label: string; tone: string }> = {
  ATTENDANCE_CORRECTED: { label: 'Attendance corrected', tone: 'watch' },
  PALM_ENROLLED: { label: 'Palm enrolled', tone: 'ok' },
  CONSENT_RECORDED: { label: 'Consent recorded', tone: 'ok' },
  THRESHOLD_CHANGED: { label: 'Rule changed', tone: 'watch' },
  DUPLICATE_REJECTED: { label: 'Duplicate ignored', tone: 'neutral' },
  ACCESS_DENIED: { label: 'Access denied', tone: 'high' },
  FLAG_STATUS_CHANGED: { label: 'Follow-up updated', tone: 'neutral' },
}

export default function Audit() {
  const { session } = useSession()
  const q = useApi(['audit', session], () => listAudit(session))

  return (
    <>
      <PageHead title="Audit log" sub="Every correction, rule change, enrolment and refused request, newest first. Entries are append-only." />
      <Loaded q={q}>
        {(all) => (
          <Card>
            <DataTable
              label="Audit log"
              rows={all}
              rowKey={(e) => e.id}
              searchPlaceholder="Search people, learners or detail"
              pageSize={25}
              defaultSort={{ id: 'when', dir: 'desc' }}
              columns={[
                { id: 'when', header: 'When', value: (e) => e.at, cell: (e) => <span className="small num">{fmtStamp(e.at)}</span>, nowrap: true },
                {
                  id: 'event',
                  header: 'Event',
                  filter: 'select',
                  value: (e) => ACTION_LABEL[e.action].label,
                  cell: (e) => <span className={`badge ${ACTION_LABEL[e.action].tone}`}>{ACTION_LABEL[e.action].label}</span>,
                },
                {
                  id: 'who',
                  header: 'Who',
                  filter: 'select',
                  value: (e) => e.actor,
                  nowrap: true,
                  cell: (e) => (
                    <>
                      {e.actor}
                      <div className="muted small">{e.role === 'SYSTEM' ? 'System' : ROLE_LABEL[e.role]}</div>
                    </>
                  ),
                },
                { id: 'role', header: 'Role', hidden: true, filter: 'select', value: (e) => (e.role === 'SYSTEM' ? 'System' : ROLE_LABEL[e.role]) },
                { id: 'subject', header: 'Subject', value: (e) => e.target },
                { id: 'detail', header: 'Detail', value: (e) => e.detail, cell: (e) => <span className="ink-2 small">{e.detail}</span>, className: 'detail-cell' },
              ]}
            />
          </Card>
        )}
      </Loaded>
    </>
  )
}
