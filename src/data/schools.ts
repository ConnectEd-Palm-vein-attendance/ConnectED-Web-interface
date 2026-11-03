// Implements: FR-08, NFR-06
/*
 * The schools in the Angaza Center network that the dashboard knows about.
 *
 * - Shikaadabu Secondary (Likoni, Mombasa) is the pilot school: the prototype's staff
 *   accounts belong to it, and its numbers are the ones the rest of the README describes.
 * - The other member schools are the ones listed at angazacenter.org/member-schools.
 * Names are real; map positions are approximate (town level, with a confidence mark); and
 * every learner, teacher and attendance figure the generator gives any school is invented.
 */
import type { SchoolSpec } from './types'

/**
 * Biometric consent gate (vault/CSG-Alignment/Consent-Gate-and-Governance.md): no learner
 * palm data may exist before Angaza/CSG sign-off at 17:00 EAT on 11 Sep 2026. The pilot
 * assumes the gate was approved, guardian consent forms went out once the wording was
 * approved, and palm capture went live with Sprint 2 on 14 Sep. Everything before that
 * (all of Term 2, the first three weeks of Term 3) is QR or authorised manual only.
 * Set PALM_GO_LIVE to null to generate the QR-only scenario (gate missed) instead.
 */
export const PALM_GO_LIVE: string | null = '2026-09-14'

export const PILOT_SCHOOL_ID = 'SCH-0001'

// A large mixed day school, so the two newest year groups run two streams each. Six
// classes keep one class-teacher account per class.
const PILOT: SchoolSpec = {
  school_id: PILOT_SCHOOL_ID,
  name: 'Shikaadabu Secondary School',
  county: 'Mombasa County',
  country: 'Kenya',
  town: 'Likoni',
  lat: -4.1,
  lng: 39.64,
  level: 'SECONDARY',
  gender: 'MIXED',
  location_confidence: 'high',
  pilot: true,
  seed: 20261030,
  classNames: ['Grade 10 East', 'Grade 10 West', 'Form 2 East', 'Form 2 West', 'Form 3', 'Form 4'],
  classSize: [44, 54],
  absenceFactor: 1,
  consent: [0.86, 0.94],
  devices: [
    { online: 0.62, fallback: 0.05 },
    { online: 0.48, fallback: 0.04 },
    { online: 0.55, fallback: 0.035 },
    { online: 0.35, fallback: 0.045 },
    { online: 0.7, fallback: 0.03 },
    { online: 0.42, fallback: 0.04 },
  ],
  scannerFault: { classIndex: 2, from: '2026-10-05' },
  palmGoLive: PALM_GO_LIVE,
  teachers: ['R. Mutua', 'Ms A. Wekesa', 'Mr P. Kiprop', 'Ms N. Chege', 'Mr D. Onyango', 'Ms F. Langat', 'Mr S. Gitau'],
  admissionFrom: 2140,
}

// ---------------------------------------------------------------- member schools
type Signal = 'good' | 'fair' | 'poor'
type Country = 'Kenya' | 'Rwanda' | 'Uganda' | 'DR Congo' | 'Ghana' | 'Sierra Leone'
interface Member {
  name: string
  country: Country
  county: string
  town: string
  lat: number
  lng: number
  gender: SchoolSpec['gender']
  boarding: boolean | null
  conf: SchoolSpec['location_confidence']
  /** mobile signal around the school, which drives how often class phones sync live */
  signal: Signal
  /** class names; defaults to the country's secondary system */
  classes?: string[]
  level?: SchoolSpec['level']
  /** first palm-capture day; null = still QR only. Defaults to the pilot's go-live day. */
  palm?: string | null
  /** class index whose scanner degrades from 5 Oct */
  fault?: number
}

// Kenya's first CBC cohort moved into Grade 10 (senior school) in January 2026, alongside Forms 2–4.
const KE = ['Grade 10', 'Form 2', 'Form 3', 'Form 4']
const S6 = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']
const SECONDARY: Record<Country, string[]> = {
  Kenya: KE,
  Rwanda: S6,
  Uganda: S6,
  'DR Congo': ['Secondary 1', 'Secondary 2', 'Secondary 3', 'Secondary 4', 'Secondary 5', 'Secondary 6'],
  Ghana: ['SHS 1', 'SHS 2', 'SHS 3'],
  'Sierra Leone': ['JSS 1', 'JSS 2', 'JSS 3', 'SSS 1', 'SSS 2', 'SSS 3'],
}
const LATER = '2026-09-28' // second enrolment wave

/** From angazacenter.org/member-schools and each school's Angaza page; positions are town level. */
const MEMBERS: Member[] = [
  { name: 'Groupe Scolaire Marie Reine Rwaza', country: 'Rwanda', county: 'Musanze District', town: 'Rwaza', lat: -1.46, lng: 29.69, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'fair' },
  { name: 'JRS Kakuma Schools', country: 'Kenya', county: 'Turkana County', town: 'Kakuma Refugee Camp', lat: 3.72, lng: 34.86, gender: 'MIXED', boarding: null, conf: 'high', signal: 'poor', palm: null },
  { name: 'ABC Iuani Secondary School', country: 'Kenya', county: 'Makueni County', town: 'Kilala', lat: -1.73, lng: 37.48, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'fair' },
  { name: 'A.I.C Katwanyaa High School', country: 'Kenya', county: 'Machakos County', town: 'Katwanyaa, near Tala', lat: -1.28, lng: 37.31, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'good' },
  { name: 'Complexe Scolaire St. Jean Baptiste Rue', country: 'DR Congo', county: 'Haut-Katanga Province', town: 'Lubumbashi (Katuba)', lat: -11.7, lng: 27.45, gender: 'MIXED', boarding: null, conf: 'high', signal: 'good', palm: null },
  { name: 'PCEA Gatundu High School', country: 'Kenya', county: 'Kiambu County', town: 'Ngenda, near Gatundu', lat: -1.04, lng: 36.87, gender: 'MIXED', boarding: null, conf: 'medium', signal: 'good' },
  { name: 'Eman Girls Educational Centre', country: 'Kenya', county: 'Mombasa County', town: 'Nyali', lat: -4.03, lng: 39.71, gender: 'GIRLS', boarding: null, conf: 'medium', signal: 'good' },
  { name: 'Mapimo Girls Secondary School', country: 'Kenya', county: 'Kilifi County', town: 'Gongoni, Magarini', lat: -3.0, lng: 40.13, gender: 'GIRLS', boarding: true, conf: 'high', signal: 'fair' },
  { name: "Riondong'a Mixed High School", country: 'Kenya', county: 'Kisii County', town: 'Keumbu', lat: -0.72, lng: 34.83, gender: 'MIXED', boarding: true, conf: 'high', signal: 'good' },
  { name: 'Enkii Boys Secondary School', country: 'Kenya', county: 'Kajiado County', town: 'Kimana, Loitokitok', lat: -2.8, lng: 37.53, gender: 'BOYS', boarding: true, conf: 'high', signal: 'fair', palm: LATER },
  { name: 'Mazeras Girls Memorial Secondary School', country: 'Kenya', county: 'Kwale County', town: 'Mazeras', lat: -3.97, lng: 39.55, gender: 'GIRLS', boarding: true, conf: 'high', signal: 'good' },
  { name: 'Laisamis Secondary School', country: 'Kenya', county: 'Marsabit County', town: 'Laisamis', lat: 1.6, lng: 37.81, gender: 'MIXED', boarding: true, conf: 'high', signal: 'poor' },
  { name: 'Word International School', country: 'Ghana', county: 'Upper East Region', town: 'Zuarungu, Bolgatanga East', lat: 10.78, lng: -0.8, gender: 'MIXED', boarding: false, conf: 'high', signal: 'fair', level: 'PRIMARY', classes: ['Basic 4', 'Basic 5', 'Basic 6', 'JHS 1', 'JHS 2', 'JHS 3'], palm: null },
  { name: 'North Horr Girls', country: 'Kenya', county: 'Marsabit County', town: 'North Horr', lat: 3.32, lng: 37.07, gender: 'GIRLS', boarding: true, conf: 'high', signal: 'poor', palm: LATER },
  { name: 'Kitambo Secondary School', country: 'Kenya', county: 'Siaya County', town: 'Kitambo, Rarieda', lat: -0.12, lng: 34.33, gender: 'MIXED', boarding: null, conf: 'medium', signal: 'fair' },
  { name: "Loglogo Girls' Secondary School", country: 'Kenya', county: 'Marsabit County', town: 'Loglogo', lat: 2.0, lng: 37.92, gender: 'GIRLS', boarding: true, conf: 'high', signal: 'poor' },
  { name: "Miruriiri Girls' Secondary School", country: 'Kenya', county: 'Meru County', town: 'Kianjogu, Igoji', lat: -0.17, lng: 37.67, gender: 'GIRLS', boarding: true, conf: 'medium', signal: 'good' },
  { name: 'Garashi Secondary School', country: 'Kenya', county: 'Kilifi County', town: 'Garashi, Magarini', lat: -2.88, lng: 39.93, gender: 'MIXED', boarding: false, conf: 'medium', signal: 'fair', fault: 2 },
  { name: 'Bute Girls Secondary School', country: 'Kenya', county: 'Wajir County', town: 'Bute', lat: 3.36, lng: 39.42, gender: 'GIRLS', boarding: true, conf: 'medium', signal: 'poor', palm: LATER },
  { name: 'Patte Girls Secondary School', country: 'Kenya', county: 'Lamu County', town: 'Pate Island', lat: -2.1, lng: 40.99, gender: 'GIRLS', boarding: false, conf: 'high', signal: 'poor' },
  { name: "Milimatatu Girls' Secondary School", country: 'Kenya', county: 'Turkana County', town: 'Milima Tatu, near Lokitaung', lat: 4.15, lng: 35.75, gender: 'GIRLS', boarding: true, conf: 'medium', signal: 'poor', palm: null },
  { name: 'St. Conforti Senior Secondary School', country: 'Sierra Leone', county: 'Bombali District', town: 'Makeni (New London)', lat: 8.88, lng: -12.04, gender: 'MIXED', boarding: null, conf: 'high', signal: 'fair', palm: null },
  { name: 'Petit Séminaire Saint Jean Nkumba', country: 'Rwanda', county: 'Burera District', town: 'Nkumba', lat: -1.45, lng: 29.76, gender: 'BOYS', boarding: true, conf: 'medium', signal: 'fair' },
  { name: 'Senior Chief Adano Secondary School', country: 'Kenya', county: 'Wajir County', town: 'Wajir', lat: 1.75, lng: 40.06, gender: 'GIRLS', boarding: false, conf: 'medium', signal: 'fair' },
  { name: 'St. Thomas More Butare Secondary School', country: 'Uganda', county: 'Buhweju District', town: 'Butare', lat: -0.35, lng: 30.33, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'poor', palm: null },
  { name: 'Mwakijembe Secondary School', country: 'Kenya', county: 'Kwale County', town: 'Vigurungani, Kinango', lat: -4.27, lng: 39.13, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'fair' },
  { name: 'Oloirien Secondary School', country: 'Kenya', county: 'Kajiado County', town: 'Rombo, Loitokitok', lat: -2.9, lng: 37.8, gender: 'BOYS', boarding: null, conf: 'medium', signal: 'fair' },
  { name: 'Rotik Secondary School', country: 'Kenya', county: 'Bomet County', town: 'Cheplewa, near Ndanai', lat: -0.83, lng: 35.1, gender: 'MIXED', boarding: false, conf: 'medium', signal: 'fair' },
  { name: 'St. Joseph Matiku Secondary School', country: 'Kenya', county: 'Makueni County', town: 'Matiku, near Emali', lat: -2.05, lng: 37.45, gender: 'MIXED', boarding: true, conf: 'medium', signal: 'fair' },
  { name: 'God Agulu Mixed Secondary School', country: 'Kenya', county: 'Homa Bay County', town: 'Near Oyugis', lat: -0.51, lng: 34.73, gender: 'MIXED', boarding: false, conf: 'medium', signal: 'good' },
  { name: "St. Francis Girls' Secondary School", country: 'Kenya', county: 'Laikipia County', town: 'Dol Dol', lat: 0.4, lng: 37.17, gender: 'GIRLS', boarding: true, conf: 'high', signal: 'fair' },
  { name: 'Jim Bourton Memorial Agricultural Senior High School', country: 'Ghana', county: 'Volta Region', town: 'Logba Adzekoe', lat: 6.9, lng: 0.43, gender: 'MIXED', boarding: true, conf: 'high', signal: 'fair', palm: null },
]

// Teacher names for the synthetic staff of each country.
const STAFF_SURNAMES: Record<Country, string[]> = {
  Kenya: ['Otieno', 'Kamau', 'Wanjiku', 'Mwangi', 'Odhiambo', 'Kiprop', 'Chepkemoi', 'Mutiso', 'Wekesa', 'Njoroge', 'Onyango', 'Kariuki', 'Maina', 'Abdi', 'Hussein', 'Lekalkuli', 'Ekiru', 'Baya', 'Kazungu', 'Mwinyi'],
  Rwanda: ['Uwimana', 'Habimana', 'Niyonsenga', 'Mukeshimana', 'Nsengiyumva', 'Hakizimana', 'Twagirimana', 'Nzeyimana', 'Uwizeye', 'Mugabo'],
  Uganda: ['Tumwine', 'Byamukama', 'Twinomujuni', 'Kamugisha', 'Turyahabwe', 'Bainomugisha', 'Natukunda', 'Mugume', 'Asiimwe', 'Ahimbisibwe'],
  'DR Congo': ['Ilunga', 'Mukendi', 'Kalala', 'Kasongo', 'Mwamba', 'Banza', 'Ngoy', 'Kabongo', 'Tshibanda', 'Mbuyi'],
  Ghana: ['Mensah', 'Agbeko', 'Asante', 'Owusu', 'Boateng', 'Atanga', 'Ayamga', 'Akolgo', 'Kpodo', 'Tetteh'],
  'Sierra Leone': ['Kamara', 'Sesay', 'Conteh', 'Bangura', 'Koroma', 'Turay', 'Kanu', 'Mansaray', 'Fofanah', 'Kargbo'],
}
const INITIALS = 'ABCDEFGHJKLMNPRSW'

function hashSeed(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}
function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ONLINE: Record<Signal, [number, number]> = { good: [0.6, 0.82], fair: [0.35, 0.58], poor: [0.12, 0.32] }

function memberSpec(m: Member, i: number): SchoolSpec {
  const seed = hashSeed(m.name)
  const r = rng(seed)
  const between = (lo: number, hi: number) => lo + r() * (hi - lo)
  const classNames = m.classes ?? SECONDARY[m.country]
  // Day schools lose more days to distance, rain and work at home than boarding schools.
  const absenceFactor = m.boarding === true ? between(0.5, 1.05) : m.boarding === false ? between(1.5, 2.9) : between(0.9, 2.1)
  const [lo, hi] = ONLINE[m.signal]
  const surnames = STAFF_SURNAMES[m.country]
  const person = (title: boolean) => {
    const name = `${INITIALS[Math.floor(r() * INITIALS.length)]}. ${surnames[Math.floor(r() * surnames.length)]}`
    if (!title) return name
    const female = m.gender === 'GIRLS' ? r() < 0.75 : m.gender === 'BOYS' ? r() < 0.3 : r() < 0.5
    return `${female ? 'Ms' : 'Mr'} ${name}`
  }
  const size = Math.round(between(36, 58))
  const granted = between(0.74, 0.92)
  return {
    school_id: `SCH-${String(i + 2).padStart(4, '0')}`,
    name: m.name,
    county: m.county,
    country: m.country,
    town: m.town,
    lat: m.lat,
    lng: m.lng,
    level: m.level ?? 'SECONDARY',
    gender: m.gender,
    location_confidence: m.conf,
    pilot: false,
    seed,
    classNames,
    classSize: [size - 5, size + 6],
    absenceFactor,
    consent: [granted, granted + between(0.03, 0.09)],
    devices: classNames.map(() => ({ online: between(lo, hi), fallback: between(0.025, 0.06) })),
    scannerFault: m.fault !== undefined ? { classIndex: m.fault, from: '2026-10-05' } : null,
    palmGoLive: m.palm === undefined ? PALM_GO_LIVE : m.palm,
    teachers: [person(false), ...classNames.map(() => person(true))],
    admissionFrom: 1000 + Math.floor(r() * 8000),
  }
}

export const SCHOOLS: SchoolSpec[] = [PILOT, ...MEMBERS.map(memberSpec)]

const byId = new Map(SCHOOLS.map((s) => [s.school_id, s]))
export function schoolSpec(id: string): SchoolSpec | undefined {
  return byId.get(id)
}
