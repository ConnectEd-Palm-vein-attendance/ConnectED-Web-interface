import { Database, FlaskConical } from 'lucide-react'
import { completenessNote, type LiveHeader } from '../data/live'
import { fmtLong } from '../lib/format'

/** Shown on pages still running on the synthetic dataset because this school hasn't synced yet. */
export function DemoNote() {
  return (
    <div className="note source-note" style={{ marginBottom: 16 }}>
      <FlaskConical size={16} aria-hidden />
      <span>
        <b>Demo data.</b> No registers have synced for this school yet, so this page shows the built-in sample. It switches to real
        attendance by itself once the hub syncs.
      </span>
    </div>
  )
}

/** Where live figures come from and how complete they are. */
export function LiveSource({ h, completeness }: { h: LiveHeader; completeness?: number | null }) {
  const gap = completenessNote(completeness)
  return (
    <p className="muted small source-line">
      <Database size={14} aria-hidden /> Synced registers, {h.period.term ? h.period.term.name : 'last 14 weeks'}, up to {fmtLong(h.asOf)}.
      {gap && <> {gap}, so rates cover the registers that arrived.</>}
      {!h.calendarConfigured && <> No term dates are set, so school days are the days registers arrived.</>}
    </p>
  )
}

/** A small badge on a figure resting on partial registers. */
export function Partial({ share }: { share: number | null | undefined }) {
  const note = completenessNote(share)
  if (!note) return null
  return (
    <span className="badge neutral" title={note}>
      Last 5 school days: {Math.round((share ?? 0) * 100)}% of registers in
    </span>
  )
}
