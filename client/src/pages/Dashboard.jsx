import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { ArrowRight, Calendar, Clock, Play, Plus, Video } from 'lucide-react';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from '../components/ui';

function statusBadgeVariant(status) {
  switch (status) {
    case 'in-progress':
      return 'emerald';
    case 'scheduled':
      return 'blue';
    case 'completed':
      return 'neutral';
    case 'cancelled':
      return 'rose';
    default:
      return 'neutral';
  }
}

export default function Dashboard() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);

  const [overview, setOverview] = useState(null);
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roomCodeInput, setRoomCodeInput] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const requests = [api.get('/interviews')];
        if (isStaff) requests.push(api.get('/analytics/overview'));
        const [intRes, ovRes] = await Promise.allSettled(requests);

        if (!active) return;
        if (intRes.status === 'fulfilled') {
          setInterviews(intRes.value.data?.data || []);
        }
        if (ovRes?.status === 'fulfilled') {
          setOverview(ovRes.value.data?.data || null);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [isStaff]);

  function handleQuickJoin(e) {
    e.preventDefault();
    const clean = roomCodeInput.trim().toLowerCase();
    if (clean) navigate(`/room/${encodeURIComponent(clean)}`);
  }

  const upcoming = interviews
    .filter((i) => i.status === 'scheduled' || i.status === 'in-progress')
    .slice(0, 6);

  const kpis = isStaff
    ? [
        { label: 'Total Interviews', value: overview?.totalInterviews ?? interviews.length },
        { label: 'Active Now', value: overview?.inProgress ?? interviews.filter((i) => i.status === 'in-progress').length },
        { label: 'Completion Rate', value: `${overview?.completionRate ?? 0}%` },
        { label: 'Code Runs', value: overview?.codeExecutionsCount ?? 0 }
      ]
    : [
        { label: 'My Interviews', value: interviews.length },
        { label: 'Upcoming', value: interviews.filter((i) => i.status === 'scheduled').length },
        { label: 'Live Now', value: interviews.filter((i) => i.status === 'in-progress').length },
        { label: 'Completed', value: interviews.filter((i) => i.status === 'completed').length }
      ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${user?.name?.split(' ')[0] || 'there'}`}
        description="Real-time overview of your interviews, coding sessions, and hiring pipeline."
        actions={
          <div className="flex items-center gap-2">
            <form onSubmit={handleQuickJoin} className="flex items-center gap-1.5">
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value)}
                placeholder="Room code (abc-defg-hij)"
                className="h-9 w-44 rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
              <Button type="submit" variant="secondary" size="md">
                Join
              </Button>
            </form>
            {isStaff && (
              <Link to="/interviews?create=true">
                <Button size="md">
                  <Plus className="h-4 w-4" />
                  Schedule
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)
          : kpis.map((kpi) => (
              <Card key={kpi.label} padding="p-4">
                <p className="text-xs text-zinc-500">{kpi.label}</p>
                <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">
                  {kpi.value}
                </p>
              </Card>
            ))}
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Upcoming Interviews */}
        <Card className="lg:col-span-2" padding="p-0">
          <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Upcoming &amp; Active Sessions</h2>
              <p className="text-xs text-zinc-500">Jump straight into a live room.</p>
            </div>
            <Link to="/interviews" className="text-xs text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : upcoming.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Video}
                title="No upcoming interviews"
                description="Scheduled and in-progress interviews will appear here."
                action={
                  isStaff ? (
                    <Link to="/interviews?create=true">
                      <Button size="sm">Schedule Interview</Button>
                    </Link>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/70">
              {upcoming.map((item) => (
                <div
                  key={item._id}
                  className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-900/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-zinc-100">{item.title}</p>
                      <Badge variant={statusBadgeVariant(item.status)}>
                        {item.status === 'in-progress' ? 'Live' : item.status}
                      </Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {new Date(item.scheduledStart).toLocaleDateString()}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(item.scheduledStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400">{item.meetingCode}</span>
                    </div>
                  </div>
                  <Link to={`/room/${item.meetingCode}`} className="shrink-0">
                    <Button variant={item.status === 'in-progress' ? 'primary' : 'secondary'} size="sm">
                      <Play className="h-3 w-3" />
                      Enter Room
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Right Panel: Activity Trend or Quick Links */}
        <Card padding="p-5" className="flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              {isStaff ? '14-Day Interview Activity' : 'Quick Actions'}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {isStaff ? 'Scheduled vs. completed sessions.' : 'Prepare for your next session.'}
            </p>

            {isStaff ? (
              overview?.dailyTrends?.length > 0 ? (
                <div className="mt-4 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overview.dailyTrends}>
                      <CartesianGrid stroke="#27272a" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: '#71717a', fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                      <YAxis allowDecimals={false} tick={{ fill: '#71717a', fontSize: 10 }} width={24} />
                      <Tooltip />
                      <Area type="monotone" dataKey="total" stroke="#fafafa" fill="#fafafa" fillOpacity={0.08} strokeWidth={1.5} />
                      <Area type="monotone" dataKey="completed" stroke="#34d399" fill="#34d399" fillOpacity={0.1} strokeWidth={1.5} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-8 text-center text-xs text-zinc-500">
                  No interview activity in the last 14 days yet.
                </p>
              )
            ) : (
              <div className="mt-4 space-y-2">
                <Link to="/challenges" className="block rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:border-zinc-700 transition-colors">
                  <p className="text-xs font-medium text-zinc-100">Practice Challenges</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">Browse available coding problems</p>
                </Link>
                <Link to="/evaluations" className="block rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:border-zinc-700 transition-colors">
                  <p className="text-xs font-medium text-zinc-100">View Feedback</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">Read published interviewer scorecards</p>
                </Link>
              </div>
            )}
          </div>

          {isStaff && overview && (
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-4 text-xs">
              <div>
                <p className="text-zinc-500">Avg. Score</p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                  {overview.averageScore ? `${overview.averageScore} / 10` : '—'}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Avg. Duration</p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                  {overview.averageDurationMinutes ? `${overview.averageDurationMinutes} min` : '—'}
                </p>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
