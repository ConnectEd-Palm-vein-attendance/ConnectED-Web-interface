import { rank } from '../analytics/rank.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyseSchool, analyseNetwork } from '../analytics/engine.mjs'
import { attribute, sum } from '../analytics/stats.mjs'
import { makeCalendar } from '../analytics/calendar.mjs'
import { makeSchool } from './fixtures.mjs'

const run = (plants, opts) => analyseSchool(makeSchool({ plants, ...opts }))
const ofType = (r, type) => r.insights.filter((i) => i.type === type)

test('clean data raises no alarms', () => {
  const r = run([])
  const types = new Set(r.insights.map((i) => i.type))
  for (const t of ['silent_dropout', 'weekday_pattern', 'perfect_register', 'missing_registers', 'trend', 'class_outlier', 'day_anomaly'])
    assert.ok(!types.has(t), `unexpected ${t}: ${r.insights.find((i) => i.type === t)?.title}`)
  assert.ok(!r.insights.some((i) => i.severity === 'HIGH'), `unexpected HIGH: ${r.insights.filter((i) => i.severity === 'HIGH').map((i) => i.title)}`)
})

test('a learner absent for 12 days is a silent dropout', () => {
  const [card, ...more] = ofType(run(['dropout']), 'silent_dropout')
  assert.equal(more.length, 0)
  assert.equal(card.severity, 'HIGH')
  assert.equal(card.classId, 'T-F1')
  assert.equal(card.evidence.learners[0].studentId, 'T-F1-00')
  assert.ok(card.evidence.learners[0].streak >= 12)
  assert.match(card.title, /Learner 1-0 \(Form 1\) has not attended for 10\+ school days/)
  assert.match(card.body, /Absent for the last 12 school days; last attended/)
  assert.equal(card.link, '/learners/T-F1-00')
})

test('a learner who misses every Monday is found, and only on Mondays', () => {
  const cards = ofType(run(['monday']), 'weekday_pattern')
  assert.equal(cards.length, 1)
  assert.equal(cards[0].evidence.weekday, 'Monday')
  assert.deepEqual(cards[0].evidence.learners.map((l) => l.studentId), ['T-F1-01'])
  assert.match(cards[0].title, /1 learner regularly misses Mondays/)
})

test('a class crash shows as a school drop attributed to that class, and as a class card', () => {
  const r = run(['classCrash'])
  const school = r.insights.find((i) => i.type === 'week_change' && !i.classId)
  assert.ok(school, 'school-level week_change expected')
  assert.ok(school.evidence.delta < -3)
  assert.equal(school.evidence.byClass[0].key, 'T-F3', 'Form 3 should be the main driver')
  assert.match(school.body, /Most of the drop came from Form 3/)
  const cls = r.insights.find((i) => i.type === 'week_change' && i.classId === 'T-F3')
  assert.ok(cls && cls.evidence.delta <= -15, 'class card with a big drop')
  assert.equal(cls.severity, 'HIGH')
  // the crash hits boys and girls alike, so neither is named as the cause
  assert.doesNotMatch(cls.body + school.body, /girls|boys/)
})

test('attribution: rate effects plus mix add up exactly to the overall change', () => {
  const f = makeSchool({ plants: ['classCrash', 'missing'] })
  const days = f.schoolDays
  const R = f.daily.filter((x) => days.slice(-5).includes(x.date))
  const B = f.daily.filter((x) => days.slice(-25, -5).includes(x.date))
  const parts = attribute(B, R, (x) => x.classId)
  const total = parts.reduce((a, x) => a + x.contribution, 0) + parts.mix
  assert.ok(Math.abs(total - (sum(R).rate - sum(B).rate)) < 1e-9)
})

test('a class with missing registers is not blamed for a drop it did not have', () => {
  const r = run(['classCrash', 'missing'])
  const school = r.insights.find((i) => i.type === 'week_change' && !i.classId)
  assert.equal(school.evidence.byClass[0].key, 'T-F3')
  const f5 = school.evidence.byClass.find((x) => x.key === 'T-F5')
  assert.ok(!f5 || Math.abs(f5.contribution) < 1, `Form 5 blamed for ${f5?.contribution}`)
  assert.doesNotMatch(school.body, /Form 5/)
})

test('a class marked 100% for 12 days is flagged as a possibly faked register', () => {
  const cards = ofType(run(['perfect']), 'perfect_register')
  assert.equal(cards.length, 1)
  assert.equal(cards[0].classId, 'T-F4')
  assert.ok(cards[0].evidence.days >= 10)
})

test('missing registers are reported per class, excluding today', () => {
  const [card] = ofType(run(['missing']), 'missing_registers')
  assert.ok(card)
  assert.deepEqual(card.classIds, ['T-F5'])
  assert.equal(card.evidence.byClass[0].missing.length, 3)
  assert.equal(card.evidence.missing, 3)
  assert.match(card.title, /3 class registers missing in the last 5 school days/)
})

test('a school that has gone silent says so plainly', () => {
  const f = makeSchool({})
  const cutoff = f.schoolDays.at(-8)
  f.daily = f.daily.filter((r) => r.date <= cutoff)
  for (const [k, h] of f.marks) f.marks.set(k, h.filter((m) => m.date <= cutoff))
  const [card] = ofType(analyseSchool(f), 'missing_registers')
  assert.equal(card.severity, 'HIGH')
  assert.equal(card.evidence.silent, true)
  assert.match(card.title, /No registers received from Test Secondary/)
  // and it outranks everything else
  assert.equal(analyseSchool(f).insights[0].type, 'missing_registers')
})

test('a week-by-week decline is caught as a trend for that class', () => {
  const r = run(['decline'])
  const card = r.insights.find((i) => (i.type === 'trend' || i.type === 'week_change') && i.classId === 'T-F6')
  assert.ok(card, 'expected a movement card for Form 6')
  const trendSeen = card.type === 'trend' || card.related?.some((x) => x.type === 'trend')
  assert.ok(trendSeen, 'the sustained decline should be recognised')
  // the sudden-drop and sustained-decline cards for one class collapse into one
  assert.equal(r.insights.filter((i) => i.classId === 'T-F6' && ['trend', 'week_change'].includes(i.type)).length, 1)
})

test('chronic absence: school summary names the class; class card lists the learners', () => {
  const r = run(['chronic'])
  const school = r.insights.find((i) => i.type === 'chronic' && !i.classId)
  assert.ok(school)
  assert.equal(school.evidence.byClass[0].classId, 'T-F2')
  const cls = r.insights.find((i) => i.type === 'chronic' && i.classId === 'T-F2')
  assert.ok(cls, 'Form 2 card expected')
  assert.ok(cls.evidence.learners.filter((l) => Number(l.studentId.slice(-2)) < 6).length >= 4)
})

test('projection warns when the term will end below target, with what it would take', () => {
  const [card] = ofType(run([], { base: 0.86 }), 'projection')
  assert.ok(card)
  assert.ok(card.evidence.projected < 90)
  assert.ok(card.evidence.required > card.evidence.recentRate)
  assert.match(card.title, /On course to finish Term 3 2026 at 8\d\.\d%, below the 90% target/)
})

test('learner states agree with the dashboard rules', () => {
  const r = run(['dropout'])
  const s = r.states.find((x) => x.studentId === 'T-F1-00')
  assert.equal(s.severity, 'HIGH')
  assert.ok(s.reasons.some((x) => /in a row/.test(x)))
  assert.ok(s.streak >= 12)
})

test('every insight has wording, a key, and ranks highest-first', () => {
  const r = run(['dropout', 'monday', 'classCrash', 'perfect', 'missing', 'chronic'])
  assert.ok(r.insights.length >= 6)
  for (const i of r.insights) {
    assert.ok(i.title && i.body && i.key, `incomplete insight ${i.key}`)
    assert.doesNotMatch(i.title + i.body, /NaN|undefined|null/)
  }
  for (let k = 1; k < r.insights.length; k++) assert.ok(r.insights[k - 1].score >= r.insights[k].score)
  assert.equal(new Set(r.insights.map((i) => i.key)).size, r.insights.length)
})

test('network view attributes a drop to the school that caused it', () => {
  const days = makeSchool({}).schoolDays
  const rows = []
  const names = ['A', 'B', 'C', 'D', 'E']
  for (const [i, n] of names.entries())
    for (const d of days) {
      const crash = n === 'C' && days.indexOf(d) >= days.length - 5
      const marked = 200
      const att = crash ? 120 : 186
      rows.push({ schoolId: `S${i}`, name: `School ${n}`, county: i < 2 ? 'Kitui' : 'Narok', date: d, marked, present: att, late: 0, absent: marked - att })
    }
  const out = analyseNetwork({ today: days.at(-1), asOf: days.at(-1), period: { from: days[0] }, days, rows, schools: 5 })
  const card = out.find((i) => i.type === 'network_change')
  assert.ok(card)
  assert.equal(card.evidence.bySchool[0].name, 'School C')
  assert.match(card.body, /School C/)
  assert.equal(card.schoolId, null)
})

test('calendar: holidays and closures are not school days; terms are', () => {
  const cal = makeCalendar([
    { kind: 'TERM', name: 'T3', start: '2026-08-31', end: '2026-11-27' },
    { kind: 'HOLIDAY', name: 'Mashujaa Day', start: '2026-10-20', end: '2026-10-20' },
    { kind: 'CLOSURE', name: 'Floods', start: '2026-11-02', end: '2026-11-03' },
  ])
  assert.equal(cal.isSchoolDay('2026-10-20'), false)
  assert.equal(cal.isSchoolDay('2026-11-02'), false)
  assert.equal(cal.isSchoolDay('2026-11-04'), true)
  assert.equal(cal.isSchoolDay('2026-11-07'), false) // Saturday
  assert.equal(cal.isSchoolDay('2026-12-01'), false) // after term
  assert.equal(cal.termFor('2026-12-10').name, 'T3')
})

test('a movement card keeps one key whichever detector words it', () => {
  const base = { schoolId: 'S', classId: 'C', severity: 'MEDIUM', affected: 30, confidence: 1 }
  const a = rank([{ ...base, type: 'week_change', key: 'week_change:S:C', magnitude: 3 }, { ...base, type: 'trend', key: 'trend:S:C', magnitude: 1 }])
  const b = rank([{ ...base, type: 'week_change', key: 'week_change:S:C', magnitude: 1 }, { ...base, type: 'trend', key: 'trend:S:C', magnitude: 3 }])
  assert.equal(a.length, 1)
  assert.notEqual(a[0].type, b[0].type)
  assert.equal(a[0].key, b[0].key)
})
