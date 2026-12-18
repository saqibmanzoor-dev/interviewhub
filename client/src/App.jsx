import React, { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import ProtectedRoute from './components/ProtectedRoute';
import AppShell from './components/AppShell';
import { useAuthStore } from './store/authStore';

// Public Pages
import LandingPage from './pages/LandingPage';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyOtp from './pages/VerifyOtp';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import AuthCallback from './pages/AuthCallback';
import PublicBooking from './pages/PublicBooking';
import BookingConfirmation from './pages/BookingConfirmation';
import BookingReschedule from './pages/BookingReschedule';
import BookingCancel from './pages/BookingCancel';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';

// Authenticated App Pages
import Dashboard from './pages/Dashboard';
import Interviews from './pages/Interviews';
import Scheduling from './pages/Scheduling';
import Challenges from './pages/Challenges';
import Evaluations from './pages/Evaluations';
import AdminConsole from './pages/AdminConsole';
import Settings from './pages/Settings';
import InterviewRoom from './pages/InterviewRoom';

export default function App() {
  const { initAuth, isInitializing, isAuthenticated } = useAuthStore();

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-6 w-6 rounded-full border-2 border-zinc-800 border-t-zinc-200 animate-spin" />
          <span className="text-xs text-zinc-500">Loading InterviewHub…</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <Toaster
        position="bottom-right"
        theme="dark"
        toastOptions={{
          style: {
            background: '#111113',
            border: '1px solid #27272a',
            color: '#fafafa',
            fontSize: '13px'
          }
        }}
      />
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/login"
          element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <Login />}
        />
        <Route
          path="/register"
          element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <Register />}
        />
        <Route path="/verify-otp" element={<VerifyOtp />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/auth/callback" element={<AuthCallback />} />

        {/* Public Booking Routes */}
        <Route path="/book/:slug" element={<PublicBooking />} />
        <Route path="/schedule/:username/:slug" element={<PublicBooking />} />
        <Route path="/booking/:code/confirmation" element={<BookingConfirmation />} />
        <Route path="/booking/:code/reschedule" element={<BookingReschedule />} />
        <Route path="/booking/:code/cancel" element={<BookingCancel />} />

        {/* Legal */}
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<TermsOfService />} />

        {/* Full-Bleed Live Interview Room */}
        <Route path="/room/:meetingCode" element={<InterviewRoom />} />

        {/* Authenticated Workspace */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/interviews" element={<Interviews />} />
            <Route path="/challenges" element={<Challenges />} />
            <Route path="/evaluations" element={<Evaluations />} />
            <Route path="/settings" element={<Settings />} />

            {/* Staff-only Scheduling */}
            <Route element={<ProtectedRoute allowedRoles={['interviewer', 'recruiter', 'admin']} />}>
              <Route path="/scheduling" element={<Scheduling />} />
              <Route path="/event-types" element={<Navigate to="/scheduling?tab=event-types" replace />} />
              <Route path="/availability" element={<Navigate to="/scheduling?tab=availability" replace />} />
            </Route>

            {/* Admin-only Console */}
            <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
              <Route path="/admin" element={<AdminConsole />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
