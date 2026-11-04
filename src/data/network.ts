/*
 * SYNTHETIC national school network for the map. Nothing here is real: every ward gets one
 * to three invented schools whose summary figures are derived deterministically from the
 * ward's id, so the map is stable between reloads and every click has something to show.
 * The platform's five onboarded schools (src/data/schools.ts) sit in real wards and carry
 * their true dashboard figures instead.
 *
 * Only summary figures exist for the invented schools (no learners, no registers). The map
 * can drill from the country down to a ward and its schools; only onboarded schools have a
 * full dashboard to open.
 */

export type Level = 'country' | 'county' | 'constituency' | 'ward'

/** [longitude, latitude] of a point inside the shape */
export type LonLat = [number, number]

export interface HierarchyWard {
  id: string
  name: string
  ll: LonLat
}
export interface HierarchyConstituency {
  id: string
  name: string
  ll: LonLat
  wards: HierarchyWard[]
}
export interface HierarchyCounty {
  id: string
  name: string
  slug: string
  ll: LonLat
  constituencies: HierarchyConstituency[]
}
export interface Hierarchy {
  counties: HierarchyCounty[]
}

/** Raw per-school figures for one term. */
export interface Figures {
  learners: number
  /** term attendance rate, % */
  attendance: number
  /** previous term's rate, or null when there is none */
  prevAttendance: number | null
  flagged: number
  highFlags: number
  chronic: number
  palmEnrolled: number
}

export interface NetSchool extends Figures {
  id: string
  name: string
  wardId: string
  /** an onboarded school with a full dashboard */
  detailed: boolean
  school_id?: string
}

export interface AreaStats {
  schools: number
  learners: number
  attendance: number
  prevAttendance: number | null
  flagged: number
  highFlags: number
  chronic: number
  palmShare: number
}

export interface AreaNode {
  level: Level
  id: string
  name: string
}

export interface Located {
  school_id: string
  name: string
  county: string
  constituency?: string
  ward?: string
}

// ---------------------------------------------------------------- seeded randomness
function hash(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function normal(r: () => number, mean: number, sd: number) {
  const u = Math.max(r(), 1e-9)
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
}

// ---------------------------------------------------------------- regional pattern (invented, but plausible)
// Arid and semi-arid counties sit lower; the central highlands sit higher.
const COUNTY_ADJUST: Record<string, number> = {
  Turkana: -3.6, Marsabit: -3.2, Mandera: -3.4, Wajir: -3.3, Garissa: -2.8, Samburu: -3, 'West Pokot': -2.6, 'Tana River': -2.4, Isiolo: -2,
  Baringo: -1.4, Kajiado: -0.9, Kilifi: -0.9, Kwale: -1, Kitui: -0.7, Lamu: -0.6, 'Taita Taveta': -0.4, Narok: -0.8, Makueni: -0.2,
  Nairobi: 0.6, Kiambu: 1.2, Nyeri: 1.5, "Murang'a": 1.2, Kirinyaga: 1.3, Nyandarua: 0.9, Embu: 0.6, Meru: 0.4, Kisii: 0.6, Nyamira: 0.6, Vihiga: 0.7, Kakamega: 0.2,
}
const TERM_ADJUST: Record<string, number> = { 'T2-2026': -0.6, 'T3-2026': 0 }

const PREFIX = ['Baraka', 'Tumaini', 'Uwezo', 'Jitegemee', 'Mwangaza', 'Upendo', 'Amani', 'Harambee', 'Umoja', 'Imani', 'Bidii', 'Pendo', 'Matumaini', 'Nuru', 'Furaha', 'Hekima', 'Msingi', 'Ujamaa']
const SUFFIX = ['', '', '', 'Central', 'North', 'South', 'East', 'West', 'Hills', 'Valley']

// ---------------------------------------------------------------- generation
function termOffset(termId: string, key: string) {
  return (TERM_ADJUST[termId] ?? 0) + (rng(hash(key + termId))() - 0.5) * 0.5
}

function syntheticSchools(county: HierarchyCounty, cons: HierarchyConstituency, ward: HierarchyWard, termId: string): NetSchool[] {
  const r = rng(hash(ward.id))
  const consOffset = normal(rng(hash(cons.id)), 0, 0.7)
  const adj = COUNTY_ADJUST[county.name] ?? 0
  const count = 1 + (r() < 0.55 ? 1 : 0) + (r() < 0.15 ? 1 : 0)
  const out: NetSchool[] = []
  for (let i = 0; i < count; i++) {
    const id = `${ward.id}-S${i + 1}`
    const learners = Math.round(70 + Math.pow(r(), 1.6) * 460)
    const base = 95 + adj + consOffset + normal(r, 0, 1.05)
    const att = (term: string) => Math.min(99.2, Math.max(80, base + termOffset(term, id)))
    const attendance = att(termId)
    const prevAttendance = termId === 'T3-2026' ? att('T2-2026') : null
    const absence = 100 - attendance
    const flagged = Math.round(learners * absence * 0.036 * (0.85 + r() * 0.3))
    const named = r() < 0.4 ? ward.name.split('/')[0].trim() : `${PREFIX[Math.floor(r() * PREFIX.length)]} ${SUFFIX[Math.floor(r() * SUFFIX.length)]}`.trim()
    out.push({
      id,
      name: `${named} Primary School`,
      wardId: ward.id,
      detailed: false,
      learners,
      attendance,
      prevAttendance,
      flagged,
      highFlags: Math.round(flagged * (0.4 + r() * 0.2)),
      chronic: Math.round(flagged * (0.85 + r() * 0.2)),
      palmEnrolled: Math.round(learners * (0.72 + r() * 0.2)),
    })
  }
  // two schools in one ward can draw the same name; make them distinguishable
  const seen = new Map<string, number>()
  for (const s of out) {
    const n = (seen.get(s.name) ?? 0) + 1
    seen.set(s.name, n)
    if (n > 1) s.name = s.name.replace(' Primary School', ` ${'B C D'.split(' ')[n - 2]} Primary School`)
  }
  return out
}

// ---------------------------------------------------------------- roll-ups
interface Sum {
  schools: number
  learners: number
  attWeighted: number
  prevWeighted: number
  prevLearners: number
  flagged: number
  highFlags: number
  chronic: number
  palm: number
}
const zero = (): Sum => ({ schools: 0, learners: 0, attWeighted: 0, prevWeighted: 0, prevLearners: 0, flagged: 0, highFlags: 0, chronic: 0, palm: 0 })
function add(into: Sum, s: NetSchool) {
  into.schools++
  into.learners += s.learners
  into.attWeighted += s.attendance * s.learners
  if (s.prevAttendance != null) {
    into.prevWeighted += s.prevAttendance * s.learners
    into.prevLearners += s.learners
  }
  into.flagged += s.flagged
  into.highFlags += s.highFlags
  into.chronic += s.chronic
  into.palm += s.palmEnrolled
}
function merge(into: Sum, from: Sum) {
  into.schools += from.schools
  into.learners += from.learners
  into.attWeighted += from.attWeighted
  into.prevWeighted += from.prevWeighted
  into.prevLearners += from.prevLearners
  into.flagged += from.flagged
  into.highFlags += from.highFlags
  into.chronic += from.chronic
  into.palm += from.palm
}
function toStats(s: Sum): AreaStats {
  return {
    schools: s.schools,
    learners: s.learners,
    attendance: s.learners ? s.attWeighted / s.learners : NaN,
    prevAttendance: s.prevLearners ? s.prevWeighted / s.prevLearners : null,
    flagged: s.flagged,
    highFlags: s.highFlags,
    chronic: s.chronic,
    palmShare: s.learners ? (s.palm / s.learners) * 100 : NaN,
  }
}

export interface Network {
  hierarchy: Hierarchy
  nodes: Map<string, AreaNode & { parent: string | null; ll: LonLat | null }>
  children: Map<string, string[]>
  stats: Map<string, AreaStats>
  wardSchools: Map<string, NetSchool[]>
  /** every school by id */
  schools: Map<string, NetSchool>
}

export const COUNTRY_ID = 'KENYA'

export function buildNetwork(hierarchy: Hierarchy, termId: string, onboarded: Located[], real: (school_id: string) => Figures): Network {
  const nodes: Network['nodes'] = new Map([[COUNTRY_ID, { level: 'country', id: COUNTRY_ID, name: 'Kenya', parent: null, ll: null }]])
  const children: Network['children'] = new Map([[COUNTRY_ID, []]])
  const wardSchools: Network['wardSchools'] = new Map()
  const schoolIndex: Network['schools'] = new Map()
  const sums = new Map<string, Sum>()
  const country = zero()

  for (const county of hierarchy.counties) {
    nodes.set(county.id, { level: 'county', id: county.id, name: county.name, parent: COUNTRY_ID, ll: county.ll })
    children.get(COUNTRY_ID)!.push(county.id)
    children.set(county.id, [])
    const cSum = zero()
    for (const cons of county.constituencies) {
      nodes.set(cons.id, { level: 'constituency', id: cons.id, name: cons.name, parent: county.id, ll: cons.ll })
      children.get(county.id)!.push(cons.id)
      children.set(cons.id, [])
      const kSum = zero()
      for (const ward of cons.wards) {
        nodes.set(ward.id, { level: 'ward', id: ward.id, name: ward.name, parent: cons.id, ll: ward.ll })
        children.get(cons.id)!.push(ward.id)
        let schools = syntheticSchools(county, cons, ward, termId)
        // an onboarded school takes the place of the first invented one in its ward
        const mine = onboarded.find((o) => o.county === county.name && o.constituency === cons.name && o.ward === ward.name)
        if (mine) {
          schools = [
            { ...real(mine.school_id), id: `${ward.id}-${mine.school_id}`, name: mine.name, wardId: ward.id, detailed: true, school_id: mine.school_id },
            ...schools.slice(1),
          ]
        }
        wardSchools.set(ward.id, schools)
        for (const sc of schools) schoolIndex.set(sc.id, sc)
        const wSum = zero()
        for (const s of schools) add(wSum, s)
        sums.set(ward.id, wSum)
        merge(kSum, wSum)
      }
      sums.set(cons.id, kSum)
      merge(cSum, kSum)
    }
    sums.set(county.id, cSum)
    merge(country, cSum)
  }
  sums.set(COUNTRY_ID, country)

  const stats = new Map<string, AreaStats>()
  for (const [id, s] of sums) stats.set(id, toStats(s))
  return { hierarchy, nodes, children, stats, wardSchools, schools: schoolIndex }
}

export interface AreaView {
  node: AreaNode
  /** [lon, lat] of a point inside the area; null for the whole country */
  ll: LonLat | null
  path: AreaNode[]
  stats: AreaStats
  children: { node: AreaNode; stats: AreaStats; ll: LonLat | null }[]
  /** onboarded schools with a full dashboard, located by their ward (country view only) */
  onboarded: { wardId: string; school_id: string; name: string; ll: LonLat }[]
  /** only at ward level */
  schools: NetSchool[] | null
  /** county and constituency levels: every school inside, placed on the map */
  mapSchools: MapSchool[]
}

export interface MapSchool {
  school: NetSchool
  ll: LonLat
  ward: string
  constituency: string
}

/** The county, constituency and ward a school sits in. */
export function placeOf(net: Network, school: NetSchool): AreaNode[] {
  const out: AreaNode[] = []
  for (let n = net.nodes.get(school.wardId); n && n.level !== 'country'; n = n.parent ? net.nodes.get(n.parent) : undefined) out.unshift({ level: n.level, id: n.id, name: n.name })
  return out
}

export function describe(net: Network, id: string | null): AreaView {
  const key = id && net.nodes.has(id) ? id : COUNTRY_ID
  const node = net.nodes.get(key)!
  const path: AreaNode[] = []
  for (let n = net.nodes.get(key); n; n = n.parent ? net.nodes.get(n.parent) : undefined) path.unshift({ level: n.level, id: n.id, name: n.name })
  const kids = (net.children.get(key) ?? []).map((cid) => ({ node: { level: net.nodes.get(cid)!.level, id: cid, name: net.nodes.get(cid)!.name }, stats: net.stats.get(cid)!, ll: net.nodes.get(cid)!.ll }))
  // inside a county or constituency every school gets a pin; schools sharing a ward fan out around its centre
  const mapSchools: MapSchool[] = []
  if (node.level === 'county' || node.level === 'constituency') {
    for (const cid of node.level === 'county' ? (net.children.get(key) ?? []) : [key]) {
      for (const wid of net.children.get(cid) ?? []) {
        const w = net.nodes.get(wid)!
        const list = net.wardSchools.get(wid) ?? []
        if (!w.ll) continue
        list.forEach((school, i) => {
          const a = (i / list.length) * 2 * Math.PI + 0.6
          const r = list.length > 1 ? 0.011 : 0
          mapSchools.push({ school, ll: [w.ll![0] + Math.cos(a) * r, w.ll![1] + Math.sin(a) * r], ward: w.name, constituency: net.nodes.get(cid)!.name })
        })
      }
    }
  }
  return {
    node: { level: node.level, id: node.id, name: node.name },
    ll: node.ll,
    path,
    stats: net.stats.get(key)!,
    children: kids,
    onboarded:
      key === COUNTRY_ID
        ? [...net.wardSchools.values()].flat().filter((x) => x.detailed && x.school_id && net.nodes.get(x.wardId)?.ll).map((x) => ({ wardId: x.wardId, school_id: x.school_id!, name: x.name, ll: net.nodes.get(x.wardId)!.ll! }))
        : [],
    schools: node.level === 'ward' ? (net.wardSchools.get(key) ?? []) : null,
    mapSchools,
  }
}
