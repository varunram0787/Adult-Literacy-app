import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { Layout } from './components/Layout'
import { LoginScreen } from './pages/LoginScreen'
import { BatchesPage } from './pages/BatchesPage'
import { LearnersPage } from './pages/LearnersPage'
import { AttendancePage } from './pages/AttendancePage'
import { AssessmentsPage } from './pages/AssessmentsPage'
import { OutreachPage } from './pages/OutreachPage'
import { LearnerAudioPage } from './pages/LearnerAudioPage'
import { AdminDashboardPage } from './pages/AdminDashboardPage'

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-teal-400">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold">Initializing offline database...</span>
        </div>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  return <>{children}</>
}

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/batches" replace />} />
            <Route path="batches" element={<BatchesPage />} />
            <Route path="learners" element={<LearnersPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="assessments" element={<AssessmentsPage />} />
            <Route path="outreach" element={<OutreachPage />} />
            <Route path="learner-mode" element={<LearnerAudioPage />} />
            <Route path="admin" element={<AdminDashboardPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/batches" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
