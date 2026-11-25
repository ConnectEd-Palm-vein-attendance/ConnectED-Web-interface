import type { Role } from './types'

/*
 * Who can do what. This is the one place role permissions are defined: the nav, the
 * pages and the data layer (api.ts) all read from it, so a role can't see a menu item
 * the API would refuse, or the reverse.
 *
 * In the CSG platform these map to Cognito groups, with resolver/Lambda checks still
 * mandatory on every request (vault/CSG-Alignment/Architecture.md).
 */

export const ROLE_LABEL: Record<Role, string> = {
  SYSTEM_ADMIN: 'System administrator',
  SCHOOL_ADMIN: 'School administrator',
  HEAD_TEACHER: 'Head teacher',
  CLASS_TEACHER: 'Class teacher',
  COUNSELLOR: 'Counsellor',
}

export const ROLE_BLURB: Record<Role, string> = {
  SYSTEM_ADMIN: 'Runs the platform across every school: all accounts, school dashboards, device and sync diagnostics, identification tests, audit.',
  SCHOOL_ADMIN: "Runs one school's records: enrolment and consent, accounts for staff, rules, audit.",
  HEAD_TEACHER: "Reads the whole school's attendance and early-warning list; sets absence rules.",
  CLASS_TEACHER: 'Sees only their assigned class.',
  COUNSELLOR: 'Sees the flagged-learner list with the minimum fields; no consent or capture data.',
}

export type Area =
  | 'early-warning'
  | 'overview'
  | 'classes'
  | 'reports'
  | 'rules'
  | 'enrolment'
  | 'capture'
  | 'identification'
  | 'audit'
  | 'accounts'
  | 'schools'
  | 'map'
  | 'calendar'

export const ROLE_AREAS: Record<Role, Area[]> = {
  SYSTEM_ADMIN: ['schools', 'map', 'early-warning', 'overview', 'classes', 'reports', 'rules', 'calendar', 'enrolment', 'capture', 'identification', 'audit', 'accounts'],
  SCHOOL_ADMIN: ['early-warning', 'overview', 'classes', 'reports', 'rules', 'calendar', 'enrolment', 'capture', 'audit', 'accounts'],
  HEAD_TEACHER: ['early-warning', 'overview', 'classes', 'reports', 'rules', 'calendar', 'audit'],
  CLASS_TEACHER: ['early-warning', 'overview', 'classes', 'reports'],
  COUNSELLOR: ['early-warning'],
}

export const can = (role: Role, area: Area) => ROLE_AREAS[role].includes(area)
export const rolesFor = (area: Area): Role[] => (Object.keys(ROLE_AREAS) as Role[]).filter((r) => can(r, area))

/** Which roles an actor may create accounts for. */
export const CREATABLE_ROLES: Record<Role, Role[]> = {
  SYSTEM_ADMIN: ['SYSTEM_ADMIN', 'SCHOOL_ADMIN', 'HEAD_TEACHER', 'CLASS_TEACHER', 'COUNSELLOR'],
  SCHOOL_ADMIN: ['CLASS_TEACHER', 'COUNSELLOR'],
  HEAD_TEACHER: [],
  CLASS_TEACHER: [],
  COUNSELLOR: [],
}

export const homeFor = (role: Role) => (role === 'SYSTEM_ADMIN' ? '/schools' : '/early-warning')
