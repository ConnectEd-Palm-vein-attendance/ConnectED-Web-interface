import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { SessionProvider } from './state/session'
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

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false } } })

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <HashRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Navigate to="/early-warning" replace />} />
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
              <Route path="*" element={<Navigate to="/early-warning" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </SessionProvider>
    </QueryClientProvider>
  )
}
