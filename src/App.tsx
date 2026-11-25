import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { homeFor } from './data/roles'
import { AuthProvider, useAuth } from './state/auth'
import { SessionProvider } from './state/session'
import EarlyWarning from './pages/EarlyWarning'
import Overview from './pages/Overview'
import Classes from './pages/Classes'
import ClassRegister from './pages/ClassRegister'
import Learner from './pages/Learner'
import Rules from './pages/Rules'
import Calendar from './pages/Calendar'
import Insights from './pages/Insights'
import Reports from './pages/Reports'
import CaptureSync from './pages/CaptureSync'
import Identification from './pages/Identification'
import Enrolment from './pages/Enrolment'
import Audit from './pages/Audit'
import Accounts from './pages/Accounts'
import Schools from './pages/Schools'
import MapExplorer from './pages/MapExplorer'
import Login from './pages/Login'
import ChangePassword from './pages/ChangePassword'

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false } } })

/** Everything below requires a signed-in user; a forced password change comes before anything else. */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth()
  const loc = useLocation()
  if (!ready) return <div className="auth-page"><div className="loading">Loading…</div></div>
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (user.mustChangePassword && loc.pathname !== '/change-password') return <Navigate to="/change-password" replace />
  return <>{children}</>
}

function Home() {
  const { user } = useAuth()
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <HashRouter>
          <Routes>
            <Route path="login" element={<Login />} />
            <Route
              path="change-password"
              element={
                <RequireAuth>
                  <ChangePassword />
                </RequireAuth>
              }
            />
            <Route
              element={
                <RequireAuth>
                  <SessionProvider>
                    <Layout />
                  </SessionProvider>
                </RequireAuth>
              }
            >
              <Route index element={<Home />} />
              <Route path="schools" element={<Schools />} />
              <Route path="map" element={<MapExplorer />} />
              <Route path="early-warning" element={<EarlyWarning />} />
              <Route path="insights" element={<Insights />} />
              <Route path="overview" element={<Overview />} />
              <Route path="classes" element={<Classes />} />
              <Route path="classes/:classId" element={<ClassRegister />} />
              <Route path="learners/:studentId" element={<Learner />} />
              <Route path="rules" element={<Rules />} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="reports" element={<Reports />} />
              <Route path="capture" element={<CaptureSync />} />
              <Route path="identification" element={<Identification />} />
              <Route path="enrolment" element={<Enrolment />} />
              <Route path="audit" element={<Audit />} />
              <Route path="accounts" element={<Accounts />} />
              <Route path="*" element={<Home />} />
            </Route>
          </Routes>
        </HashRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
