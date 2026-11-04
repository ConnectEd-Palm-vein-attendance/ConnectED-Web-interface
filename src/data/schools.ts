import type { School } from './types'

/*
 * The schools on the platform. One list, shared by the synthetic dataset, the sign-in
 * accounts UI and (via server/seed.mjs) the database `schools` table, so ids and names
 * can't drift apart. In the CSG platform this is the tenant list.
 */
export const SCHOOLS: School[] = [
  { school_id: 'SCH-0001', name: 'Mwangaza Primary School', county: 'Machakos', constituency: 'Machakos Town', ward: 'Muvuti/Kiima-Kimwe' },
  { school_id: 'SCH-0002', name: 'Baraka Primary School', county: 'Kitui', constituency: 'Kitui Central', ward: 'Mulango' },
  { school_id: 'SCH-0003', name: 'Uwezo Primary School', county: 'Narok', constituency: 'Narok East', ward: 'Suswa' },
  { school_id: 'SCH-0004', name: 'Tumaini Primary School', county: 'Kilifi', constituency: 'Kaloleni', ward: 'Mariakani' },
  { school_id: 'SCH-0005', name: 'Jitegemee Primary School', county: 'Busia', constituency: 'Funyula', ward: 'Nangina' },
]

/** Schools that exist only on the national map, registered when someone opens them. */
const onTheMap = new Map<string, School>()
export const registerSchool = (school: School) => void onTheMap.set(school.school_id, school)
export const schoolById = (id: string) => SCHOOLS.find((s) => s.school_id === id) ?? onTheMap.get(id)
