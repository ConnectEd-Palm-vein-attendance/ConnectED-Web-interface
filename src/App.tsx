import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import { SessionProvider } from './state/session'
import SignIn from './pages/SignIn'
import Account from './pages/Account'
import Users from './pages/Users'
import EarlyWarning from './pages/EarlyWarning'
import Overview from './pages/Overview'
import Classes from './pages/Classes'
import ClassRegister from './pages/ClassRegister'
import Learner from './pages/Learner'
import Rules from './pages/Rules'
import Reports from './pages/Reports'
import CaptureSync from './pages/CaptureSync'
import Identification from './pages/Identification'
import Enrolment from './pages/Enrolment'
import Audit from './pages/Audit'
import Network from './pages/Network'

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false } } })

/** Everything except the sign-in page needs a signed-in user; role and class come from that account (FR-09). */
function Protected() {
  const { user } = useAuth()
  const loc = useLocation()
  if (!user) return <Navigate to="/sign-in" replace state={{ from: loc.pathname + loc.search }} />
  return (
    <SessionProvider user={user}>
      <Layout />
    </SessionProvider>
  )
}

/** Angaza administrators start on the network map; school staff on their early-warning list. */
function Home() {
  const { user } = useAuth()
  return <Navigate to={user?.role === 'ADMIN' ? '/network' : '/early-warning'} replace />
}

export default function App() {
  return (
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <HashRouter>
          <Routes>
            <Route path="sign-in" element={<SignIn />} />
            <Route element={<Protected />}>
              <Route index element={<Home />} />
              <Route path="network" element={<Network />} />
              <Route path="early-warning" element={<EarlyWarning />} />
              <Route path="overview" element={<Overview />} />
              <Route path="classes" element={<Classes />} />
              <Route path="classes/:classId" element={<ClassRegister />} />
              <Route path="learners/:studentId" element={<Learner />} />
              <Route path="rules" element={<Rules />} />
              <Route path="reports" element={<Reports />} />
              <Route path="capture" element={<CaptureSync />} />
              <Route path="identification" element={<Identification />} />
              <Route path="enrolment" element={<Enrolment />} />
              <Route path="audit" element={<Audit />} />
              <Route path="users" element={<Users />} />
              <Route path="account" element={<Account />} />
              <Route path="*" element={<Home />} />
            </Route>
          </Routes>
        </HashRouter>
      </AuthProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  )
}
