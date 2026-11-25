import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classView, flagsView, learnerView, overviewView, schoolModel } from '../analytics/views.mjs'
import { analyseSchool } from '../analytics/engine.mjs'
import { makeSchool } from './fixtures.mjs'

const model = (plants) => schoolModel(makeSchool({ plants }))

test('overview totals equal the raw marks, per day and for the term', () => {
  const f = makeSchool({ plants: ['classCrash', 'missing'] })
  const o = overviewView(schoolModel(f))
  let marked = 0
  let attended = 0
  for (const hist of f.marks.values())
    for (const x of hist) {
      if (x.date < f.period.from || x.date > f.asOf) continue
      marked++
      if (x.status !== 'ABSENT') attended++
    }
  assert.equal(o.daily.reduce((a, d) => a + d.marked, 0), marked)
  assert.ok(Math.abs(o.termRate - (attended / marked) * 100) < 1e-9)
  assert.equal(o.byClass.length, 6)
  // Form 5's three missing registers show in its completeness and on the days they were missing
  const f5 = o.byClass.find((c) => c.classId === 'T-F5')
  assert.ok(f5.recentCompleteness < 1)
  assert.equal(o.daily.filter((d) => d.registers < d.expected).length, 3)
})

test('a class teacher overview covers their class only', () => {
  const o = overviewView(model(['classCrash']), { classId: 'T-F3' })
  assert.deepEqual(o.byClass.map((c) => c.classId), ['T-F3'])
  assert.equal(o.learners, 30)
  assert.ok(o.recentRate < o.priorRate - 15, 'the crash shows in the class figures')
})

test('flags list agrees with the insight cards and the stored learner states', () => {
  const m = model(['dropout', 'chronic'])
  const v = flagsView(m)
  const dropout = v.flags.find((x) => x.studentId === 'T-F1-00')
  assert.equal(dropout.severity, 'HIGH')
  assert.equal(v.flags[0].studentId, 'T-F1-00', 'the longest current absence comes first')
  assert.equal(dropout.recent.length, 20)
  const { states } = analyseSchool(m.facts)
  assert.equal(v.flags.length, states.filter((s) => s.severity).length)
  assert.ok(flagsView(m, { classId: 'T-F2' }).flags.every((x) => x.classId === 'T-F2'))
})

test('class register: cells, missing days and weekly class vs school', () => {
  const m = model(['missing'])
  const v = classView(m, 'T-F5', { weeks: 2 })
  assert.equal(v.days.length, 10)
  assert.equal(v.rows.length, 30)
  assert.equal(v.missingDays.length, 3)
  for (const d of v.missingDays) assert.ok(v.rows.every((r) => !(d in r.cells)))
  assert.ok(v.weekly.length >= 10)
  assert.equal(classView(m, 'NOPE'), null)
})

test('learner view: history, rates, and counsellor minimisation', () => {
  const m = model(['dropout'])
  const recs = m.facts.marks.get('T-F1-00').map((x) => ({ ...x, reason: x.status === 'ABSENT' ? 'ILLNESS' : null, time: '07:41', method: 'PALM_VEIN' }))
  const v = learnerView(m, 'T-F1-00', recs)
  assert.equal(v.state.severity, 'HIGH')
  assert.ok(v.state.streak >= 12)
  assert.equal(v.history.length, recs.length)
  assert.ok(v.methods.PALM_VEIN > 0)
  const c = learnerView(m, 'T-F1-00', recs, { minimised: true })
  assert.equal(c.methods, null)
  assert.ok(c.history.every((h) => h.method === null))
  assert.equal(learnerView(m, 'missing', []), null)
})
