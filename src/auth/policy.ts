// Shared by the browser (instant feedback) and the API server (the real check).
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters.'
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Include at least one letter and one number.'
  const local = email.split('@')[0].toLowerCase()
  if (local.length >= 4 && password.toLowerCase().includes(local)) return "Don't include your email name in the password."
  return null
}
