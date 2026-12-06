import React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
  Users,
  FolderKanban,
  CheckSquare,
  Award,
  AlertTriangle,
  Volume2,
  BarChart3,
  Brain,
  LogOut,
  UserCheck,
  ClipboardList
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { SyncStatusBadge } from './SyncStatusBadge'
import { LanguageSelector } from './LanguageSelector'

export const Layout: React.FC = () => {
  const { t } = useTranslation()
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = async () => {
    try {
      await logout()
      navigate('/login')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'auth.logoutFailed'
      window.alert(t(message))
    }
  }

  const navItems = [
    { to: '/batches', label: t('nav.batches'), icon: FolderKanban },
    { to: '/learners', label: t('nav.learners'), icon: Users },
    { to: '/attendance', label: t('nav.attendance'), icon: CheckSquare },
    { to: '/assessments', label: t('nav.assessments'), icon: Award },
    { to: '/assignments', label: t('nav.assignments'), icon: ClipboardList },
    { to: '/lessons', label: t('nav.lessons'), icon: BookOpen },
    { to: '/ai-support', label: t('nav.aiSupport'), icon: Brain },
    { to: '/outreach', label: t('nav.outreach'), icon: AlertTriangle },
    { to: '/learner-mode', label: t('nav.learnerMode'), icon: Volume2, highlight: true }
  ]

  // Add Admin item if user has admin role
  if (user?.role === 'admin') {
    navItems.push({ to: '/admin', label: t('nav.admin'), icon: BarChart3 })
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 pb-20 md:pb-0">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-6 py-2.5 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Logo & Title */}
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                {t('app.shortTitle')}
              </h1>
              <p className="text-[11px] text-slate-500 font-medium">
                {user?.fullName} ({user?.role ? t(`auth.role${user.role.charAt(0).toUpperCase() + user.role.slice(1)}`) : ''})
              </p>
            </div>
          </div>

          {/* Sync Status & Controls */}
          <div className="flex items-center gap-2 sm:gap-3 ml-auto">
            <SyncStatusBadge />
            <LanguageSelector compact />
            <button
              type="button"
              onClick={handleLogout}
              className="touch-target p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
              title={t('nav.logout')}
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto w-full flex-1 flex flex-col md:flex-row">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden md:block w-64 p-4 border-r border-slate-200 bg-white min-h-[calc(100vh-65px)] shrink-0">
          <nav className="space-y-1.5 sticky top-20">
            {navItems.map(item => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `touch-target flex items-center gap-3 px-3.5 py-3 rounded-xl font-semibold text-sm transition-all ${
                      isActive
                        ? item.highlight
                          ? 'bg-amber-500 text-white shadow-sm'
                          : 'bg-teal-700 text-white shadow-sm'
                        : item.highlight
                        ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}

            <div className="pt-6 mt-6 border-t border-slate-200">
              <div className="p-3 bg-teal-50 rounded-xl border border-teal-100">
                <div className="flex items-center gap-2 text-teal-800 font-bold text-xs mb-1">
                  <UserCheck className="w-4 h-4 text-teal-600" />
                  <span>Field Offline Ready</span>
                </div>
                <p className="text-[11px] text-teal-700 leading-relaxed">
                  All learner records, attendance, and assessments save to on-device database first.
                </p>
              </div>
            </div>
          </nav>
        </aside>

        {/* Page Outlet */}
        <main className="flex-1 p-3 sm:p-6 max-w-full overflow-x-hidden">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Thumb-Accessible for 360px+ screens) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 px-2 py-1 shadow-lg flex justify-start gap-1 items-center overflow-x-auto">
        {navItems.map(item => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `touch-target flex shrink-0 flex-col items-center justify-center p-1 rounded-xl text-[10px] font-semibold transition-all min-w-[50px] ${
                  isActive
                    ? item.highlight
                      ? 'text-amber-600 bg-amber-50 font-bold'
                      : 'text-teal-700 bg-teal-50 font-bold'
                    : 'text-slate-500 hover:text-slate-800'
                }`
              }
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="truncate max-w-[58px]">{item.label}</span>
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
