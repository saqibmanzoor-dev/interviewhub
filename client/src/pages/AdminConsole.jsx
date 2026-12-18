import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import api from '../services/api';
import { Badge, Card, PageHeader, Skeleton } from '../components/ui';

export default function AdminConsole() {
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [ovRes, usersRes] = await Promise.all([
        api.get('/admin/overview'),
        api.get('/admin/users')
      ]);
      setOverview(ovRes.data?.data || null);
      setUsers(usersRes.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Admin access required.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRoleChange(userId, nextRole) {
    try {
      const res = await api.patch(`/admin/users/${userId}/role`, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u._id === userId ? res.data.data : u)));
      toast.success(`Role updated to ${nextRole}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update role.');
    }
  }

  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    return !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
  });

  if (error) {
    return (
      <Card>
        <p className="text-sm text-rose-400">{error}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Console"
        description="System health, user role controls, and security audit trail."
        actions={
          overview?.systemHealth && (
            <Badge variant={overview.systemHealth.database === 'healthy' ? 'emerald' : 'rose'}>
              DB: {overview.systemHealth.database} · {overview.systemHealth.memoryUsageMb} MB
            </Badge>
          )
        }
      />

      {/* Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)
          : [
              { label: 'Total Users', value: overview?.metrics?.totalUsers ?? 0 },
              { label: 'Total Interviews', value: overview?.metrics?.totalInterviews ?? 0 },
              { label: 'Unread Notifications', value: overview?.metrics?.pendingNotifications ?? 0 },
              { label: 'Audit Events', value: overview?.metrics?.totalAuditLogs ?? 0 }
            ].map((m) => (
              <Card key={m.label} padding="p-4">
                <p className="text-xs text-zinc-500">{m.label}</p>
                <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">{m.value}</p>
              </Card>
            ))}
      </div>

      {/* Users Table */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-800/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-zinc-100">Users ({filteredUsers.length})</h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Filter users…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-950/60 text-zinc-500">
              <tr>
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filteredUsers.map((u) => (
                <tr key={u._id} className="hover:bg-zinc-900/30">
                  <td className="px-5 py-3 font-medium text-zinc-200">{u.name}</td>
                  <td className="px-4 py-3 font-mono text-zinc-400">{u.email}</td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u._id, e.target.value)}
                      className="h-7 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
                    >
                      <option value="candidate">candidate</option>
                      <option value="interviewer">interviewer</option>
                      <option value="recruiter">recruiter</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Recent Audit Logs */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="border-b border-zinc-800/80 px-5 py-4">
          <h2 className="text-sm font-semibold text-zinc-100">Recent Audit Logs</h2>
        </div>
        <div className="divide-y divide-zinc-800/70 text-xs">
          {(overview?.recentAudits || []).length === 0 ? (
            <p className="p-5 text-zinc-500">No audit events recorded yet.</p>
          ) : (
            overview.recentAudits.map((log) => (
              <div key={log._id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <span className="font-mono text-zinc-200">{log.action}</span>
                  <span className="ml-2 text-zinc-500">
                    by {log.actorId?.email || 'system'}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
