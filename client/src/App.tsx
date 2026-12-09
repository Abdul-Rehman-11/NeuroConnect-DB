import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'
import Login from './pages/Login'
import Register from './pages/Register'
import VerifyOtp from './pages/VerifyOtp'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Search from './pages/Search'
import Connections from './pages/Connections'
import MentorApply from './pages/MentorApply'
import MentorStatus from './pages/MentorStatus'
import MentorInbox from './pages/MentorInbox'
import AdminMentors from './pages/AdminMentors'
import AuditLog from './pages/AuditLog'
import ModReports from './pages/ModReports'
import ModReportDetail from './pages/ModReportDetail'
import CommPrefs from './pages/CommPrefs'
import NotAllowed from './pages/NotAllowed'
import NotFound from './pages/NotFound'
import Profile from './pages/Profile'
import Chat from './pages/Chat'
import Landing from './pages/Landing'
import Safety from './pages/Safety'
import Resources from './pages/Resources'
import MyResources from './pages/MyResources'
import ResourceReview from './pages/ResourceReview'
import Dashboard from './pages/Dashboard'


export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/safety" element={<Safety />} />

            {/* Public */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/verify-otp" element={<VerifyOtp />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Profile (all authenticated roles) */}
            <Route element={<ProtectedRoute />}>
              <Route path="/profile" element={<Profile />} />
              <Route path="/settings/communication" element={<CommPrefs />} />
              <Route path="/resources" element={<Resources />} />
            </Route>

            {/* Resource authors */}
            <Route element={<ProtectedRoute roles={['mentor', 'moderator', 'admin']} />}>
              <Route path="/resources/mine" element={<MyResources />} />
            </Route>

            {/* Mentee */}
            <Route element={<ProtectedRoute roles={['mentee']} />}>
              <Route path="/search" element={<Search />} />
              <Route path="/connections" element={<Connections />} />
            </Route>

            {/* Chat (mentee and mentor) */}
            <Route element={<ProtectedRoute roles={['mentee', 'mentor']} />}>
              <Route path="/chat/:matchId" element={<Chat />} />
            </Route>

            {/* Mentor */}
            <Route element={<ProtectedRoute roles={['mentor']} />}>
              <Route path="/mentor/apply" element={<MentorApply />} />
              <Route path="/mentor/status" element={<MentorStatus />} />
              <Route path="/inbox" element={<MentorInbox />} />
            </Route>

            {/* Admin (moderators may review applications too) */}
            <Route element={<ProtectedRoute roles={['admin', 'moderator']} />}>
              <Route path="/admin/mentors" element={<AdminMentors />} />
            </Route>

            {/* Moderator and Admin */}
            <Route element={<ProtectedRoute roles={['moderator', 'admin']} />}>
              <Route path="/moderation/reports" element={<ModReports />} />
              <Route path="/moderation/reports/:id" element={<ModReportDetail />} />
              <Route path="/moderation/resources" element={<ResourceReview />} />
              <Route path="/dashboard" element={<Dashboard />} />
            </Route>

            {/* Admin only */}
            <Route element={<ProtectedRoute roles={['admin']} />}>
              <Route path="/admin/audit-log" element={<AuditLog />} />
            </Route>

            <Route path="/not-allowed" element={<NotAllowed />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
