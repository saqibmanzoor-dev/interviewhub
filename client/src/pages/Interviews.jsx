import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Clock, Copy, Play, Plus, Search, Video } from 'lucide-react';
import { toast } from 'sonner';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  Textarea
} from '../components/ui';

function getLocalDateTimeDefault(offsetHours = 1) {
  const d = new Date(Date.now() + offsetHours * 3600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusVariant(status) {
  if (status === 'in-progress') return 'emerald';
  if (status === 'scheduled') return 'blue';
  if (status === 'cancelled') return 'rose';
  return 'neutral';
}

export default function Interviews() {
  const { user } = useAuthStore();
  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);
  const [searchParams, setSearchParams] = useSearchParams();

  const [interviews, setInterviews] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    candidateName: '',
    candidateEmail: '',
    scheduledStart: getLocalDateTimeDefault(2),
    durationMinutes: 60,
    challengeId: ''
  });

  async function loadData() {
    setLoading(true);
    try {
      const [intRes, chRes] = await Promise.allSettled([
        api.get('/interviews'),
        api.get('/challenges')
      ]);
      if (intRes.status === 'fulfilled') setInterviews(intRes.value.data?.data || []);
      if (chRes.status === 'fulfilled') setChallenges(chRes.value.data?.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (searchParams.get('create') === 'true' && isStaff) {
      const preselectedChallenge = searchParams.get('challengeId') || '';
      if (preselectedChallenge) {
        setForm((prev) => ({ ...prev, challengeId: preselectedChallenge }));
      }
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, isStaff, setSearchParams]);

  async function handleCreate(e) {
    e.preventDefault();
    if (!form.title.trim() || !form.candidateEmail.trim() || !form.scheduledStart) {
      toast.error('Please fill in title, candidate email, and start time.');
      return;
    }

    setSubmitting(true);
    try {
      const start = new Date(form.scheduledStart);
      const end = new Date(start.getTime() + Number(form.durationMinutes || 60) * 60_000);
      const res = await api.post('/interviews', {
        title: form.title.trim(),
        description: form.description.trim(),
        candidateName: form.candidateName.trim(),
        candidateEmail: form.candidateEmail.trim(),
        scheduledStart: start.toISOString(),
        scheduledEnd: end.toISOString(),
        challengeId: form.challengeId || undefined
      });
      const created = res.data?.data;
      if (created) {
        setInterviews((prev) => [created, ...prev]);
      }
      const delivery = res.data?.emailDelivery;
      if (delivery && delivery.failed > 0 && delivery.sent === 0) {
        toast.warning('Interview scheduled, but email delivery failed — check SMTP configuration.');
      } else if (delivery && delivery.sent === 0 && delivery.simulated > 0) {
        toast.success('Interview scheduled (demo/mock email addresses were simulated)');
      } else {
        toast.success('Interview scheduled and invitation dispatched');
      }
      setCreateOpen(false);
      setForm({
        title: '',
        description: '',
        candidateName: '',
        candidateEmail: '',
        scheduledStart: getLocalDateTimeDefault(2),
        durationMinutes: 60,
        challengeId: ''
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to schedule interview.');
    } finally {
      setSubmitting(false);
    }
  }

  function copyLink(code) {
    const url = `${window.location.origin}/room/${code}`;
    navigator.clipboard.writeText(url);
    toast.success('Room link copied');
  }

  const filtered = interviews.filter((item) => {
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.title?.toLowerCase().includes(q) ||
      item.meetingCode?.toLowerCase().includes(q) ||
      item.candidateId?.name?.toLowerCase().includes(q) ||
      item.candidateId?.email?.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interviews"
        description="Manage scheduled, live, and completed technical interviews."
        actions={
          isStaff && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Interview
            </Button>
          )
        }
      />

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          active={statusFilter}
          onChange={setStatusFilter}
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'scheduled', label: 'Scheduled' },
            { id: 'in-progress', label: 'In Progress' },
            { id: 'completed', label: 'Completed' },
            { id: 'cancelled', label: 'Cancelled' }
          ]}
        />

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search title, candidate, code…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Interview List */}
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Video}
          title="No matching interviews"
          description={
            interviews.length === 0
              ? 'No interviews have been scheduled yet.'
              : 'Try adjusting your status filter or search query.'
          }
          action={
            isStaff && interviews.length === 0 ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                Schedule your first interview
              </Button>
            ) : null
          }
        />
      ) : (
        <Card padding="p-0" className="divide-y divide-zinc-800/70">
          {filtered.map((item) => (
            <div
              key={item._id}
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-900/30 transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium text-zinc-100 truncate">{item.title}</h3>
                  <Badge variant={statusVariant(item.status)}>
                    {item.status === 'in-progress' ? 'In Progress' : item.status}
                  </Badge>
                  {item.challengeId?.title && (
                    <Badge variant="neutral">{item.challengeId.title}</Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {new Date(item.scheduledStart).toLocaleDateString()}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {new Date(item.scheduledStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {item.candidateId?.name && (
                    <span>Candidate: <strong className="font-medium text-zinc-300">{item.candidateId.name}</strong></span>
                  )}
                  <span className="font-mono text-[11px] text-zinc-400">{item.meetingCode}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button variant="ghost" size="sm" onClick={() => copyLink(item.meetingCode)}>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </Button>
                {item.status !== 'cancelled' && (
                  <Link to={`/room/${item.meetingCode}`}>
                    <Button variant={item.status === 'in-progress' ? 'primary' : 'secondary'} size="sm">
                      <Play className="h-3 w-3" />
                      {item.status === 'completed' ? 'Review' : 'Join'}
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Schedule Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Schedule Interview"
        description="Create a live coding session and email the room link to the candidate."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            id="int-title"
            label="Session title"
            placeholder="Senior Frontend Technical Screen"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              id="int-cand-name"
              label="Candidate name"
              placeholder="Jamie Patel"
              value={form.candidateName}
              onChange={(e) => setForm({ ...form, candidateName: e.target.value })}
            />
            <Input
              id="int-cand-email"
              label="Candidate email"
              type="email"
              placeholder="jamie@example.com"
              value={form.candidateEmail}
              onChange={(e) => setForm({ ...form, candidateEmail: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              id="int-start"
              label="Start date & time (local)"
              type="datetime-local"
              value={form.scheduledStart}
              onChange={(e) => setForm({ ...form, scheduledStart: e.target.value })}
              required
            />
            <Select
              id="int-dur"
              label="Duration"
              value={form.durationMinutes}
              onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
            >
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={90}>90 minutes</option>
            </Select>
          </div>
          <Select
            id="int-challenge"
            label="Coding challenge (optional)"
            value={form.challengeId}
            onChange={(e) => setForm({ ...form, challengeId: e.target.value })}
          >
            <option value="">None (Freeform IDE)</option>
            {challenges.map((c) => (
              <option key={c._id} value={c._id}>
                {c.title} ({c.difficulty})
              </option>
            ))}
          </Select>
          <Textarea
            id="int-desc"
            label="Notes / Agenda (optional)"
            rows={2}
            placeholder="Focus on state modeling, async edge cases, and testing."
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={submitting}>Schedule &amp; Send Invite</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
