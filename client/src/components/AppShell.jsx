import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Video,
  CalendarClock,
  Code2,
  ClipboardCheck,
  ShieldCheck,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  CheckCheck
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import api from '../services/api';
import { cn } from './ui';

export default function AppShell() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notifRef = useRef(null);

  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);
  const isAdmin = user?.role === 'admin';

  const navItems = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, show: true },
    { to: '/interviews', label: 'Interviews', icon: Video, show: true },
    { to: '/scheduling', label: 'Scheduling', icon: CalendarClock, show: isStaff },
    { to: '/challenges', label: 'Challenges', icon: Code2, show: true },
    { to: '/evaluations', label: 'Evaluations', icon: ClipboardCheck, show: true },
    { to: '/admin', label: 'Admin', icon: ShieldCheck, show: isAdmin },
    { to: '/settings', label: 'Settings', icon: Settings, show: true }
  ].filter((item) => item.show);

  useEffect(() => {
    let active = true;
    async function loadNotifications() {
      try {
        const res = await api.get('/notifications');
        if (!active) return;
        setNotifications(res.data?.data || []);
        setUnreadCount(res.data?.unreadCount || 0);
      } catch {
        // Ignore silent polling errors
      }
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    function handleOutside(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  async function markAllRead() {
    try {
      await api.patch('/notifications/all/read');
      setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  }

  async function markOneRead(id) {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, readAt: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignore
    }
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-800/80 px-4">
        <Link to="/dashboard" className="flex items-center gap-2.5 text-sm font-semibold text-zinc-50">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-50 text-xs font-bold text-zinc-950">
            IH
          </span>
          <span className="tracking-tight">InterviewHub</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1 text-zinc-400 hover:text-zinc-100 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 px-2.5 py-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-zinc-900 text-zinc-50 border border-zinc-800/80'
                    : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-100 border border-transparent'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-zinc-800/80 p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-200 uppercase">
            {(user?.name || user?.email || 'U').slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-zinc-200">{user?.name || 'User'}</p>
            <p className="truncate text-[11px] text-zinc-500 capitalize">{user?.role}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-56 lg:flex-col border-r border-zinc-800/80 bg-[#0b0b0d]">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 bg-[#0b0b0d] border-r border-zinc-800">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-56">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-800/80 bg-[#09090b]/85 backdrop-blur px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-xs font-mono text-zinc-500 hidden sm:inline">
              {user?.email}
            </span>
          </div>

          <div className="flex items-center gap-2" ref={notifRef}>
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-lg border border-zinc-800 bg-zinc-900/60 p-2 text-zinc-400 hover:text-zinc-100 transition-colors"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-50 px-1 text-[10px] font-semibold text-zinc-950 tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-zinc-800 bg-[#111113] shadow-2xl overflow-hidden z-50">
                  <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-zinc-200">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100"
                      >
                        <CheckCheck className="h-3 w-3" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800/70">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-zinc-500">
                        You&apos;re all caught up.
                      </p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n._id}
                          type="button"
                          onClick={() => !n.readAt && markOneRead(n._id)}
                          className={cn(
                            'w-full text-left px-3.5 py-2.5 transition-colors hover:bg-zinc-900/70',
                            !n.readAt && 'bg-zinc-900/40'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-zinc-200 truncate">
                              {n.title}
                            </span>
                            {!n.readAt && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" />}
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-7 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
