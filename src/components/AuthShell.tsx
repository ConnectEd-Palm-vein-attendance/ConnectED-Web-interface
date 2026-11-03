import type { ReactNode } from 'react'
import { Fingerprint } from 'lucide-react'
// Photo: "Young African Students in Classroom Setting", Pexels (free to use under the Pexels
// License): https://www.pexels.com/photo/young-african-students-in-classroom-setting-28593054/
import classroom from '../assets/login-school.jpg'

/** Split layout for sign-in screens: the school scene on one side, the form on the other. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-split">
      <aside className="auth-art">
        <img className="auth-photo" src={classroom} alt="" width={1600} height={1067} fetchPriority="high" />
        <div className="auth-scrim" aria-hidden />
        <div className="auth-art-copy">
          <div className="auth-art-brand">
            <span className="brand-mark">
              <Fingerprint size={20} />
            </span>
            <div>
              <strong>ConnectEd</strong>
              <span>Attendance analytics</span>
            </div>
          </div>
          <h2>Every learner counted, every morning.</h2>
          <p>Captured at the classroom door, delivered when the network returns.</p>
        </div>
      </aside>
      <main className="auth-pane">
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  )
}
