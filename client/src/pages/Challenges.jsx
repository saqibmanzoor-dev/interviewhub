import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Code2, Plus, Search, Trash2 } from 'lucide-react';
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

function diffVariant(diff) {
  const d = String(diff || '').toLowerCase();
  if (d === 'easy') return 'emerald';
  if (d === 'hard') return 'rose';
  return 'amber';
}

export default function Challenges() {
  const { user } = useAuthStore();
  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);

  const [challenges, setChallenges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: '',
    difficulty: 'Medium',
    category: 'Algorithms',
    description: '',
    starterJs: 'function solution(input) {\n  return input;\n}\n',
    sampleInput: '[2, 7, 11, 15], 9',
    sampleOutput: '[0, 1]'
  });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get('/challenges');
        if (active) setChallenges(res.data?.data || []);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post('/challenges', {
        title: form.title.trim(),
        difficulty: form.difficulty,
        category: form.category.trim() || 'Algorithms',
        description: form.description.trim(),
        starterCode: { javascript: form.starterJs },
        testCases: form.sampleInput.trim()
          ? [{ input: form.sampleInput.trim(), expectedOutput: form.sampleOutput.trim(), isHidden: false }]
          : []
      });
      setChallenges((prev) => [res.data.data, ...prev]);
      toast.success('Challenge created');
      setCreateOpen(false);
      setForm({
        title: '',
        difficulty: 'Medium',
        category: 'Algorithms',
        description: '',
        starterJs: 'function solution(input) {\n  return input;\n}\n',
        sampleInput: '',
        sampleOutput: ''
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create challenge.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    try {
      await api.delete(`/challenges/${id}`);
      setChallenges((prev) => prev.filter((c) => c._id !== id));
      if (selected?._id === id) setSelected(null);
      toast.success('Challenge deleted');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete challenge.');
    }
  }

  const filtered = challenges.filter((c) => {
    const matchesDiff =
      difficultyFilter === 'all' ||
      String(c.difficulty || '').toLowerCase() === difficultyFilter.toLowerCase();
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.title?.toLowerCase().includes(q) ||
      c.category?.toLowerCase().includes(q);
    return matchesDiff && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Challenges"
        description="Coding problem bank with starter templates and automated test suites."
        actions={
          isStaff && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Challenge
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          active={difficultyFilter}
          onChange={setDifficultyFilter}
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'Easy', label: 'Easy' },
            { id: 'Medium', label: 'Medium' },
            { id: 'Hard', label: 'Hard' }
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search challenges…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Code2}
          title="No matching challenges"
          description="Try clearing your search or difficulty filter."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((ch) => (
            <Card key={ch._id} className="flex flex-col justify-between gap-4 hover:border-zinc-700 transition-colors">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(ch)}
                    className="text-left text-sm font-semibold text-zinc-100 hover:underline"
                  >
                    {ch.title}
                  </button>
                  <Badge variant={diffVariant(ch.difficulty)}>{ch.difficulty}</Badge>
                </div>
                <p className="mt-1.5 text-xs text-zinc-400 line-clamp-2">{ch.description}</p>
              </div>

              <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3 text-xs">
                <span className="text-zinc-500">
                  {ch.category} · {(ch.testCases || []).length} test cases
                </span>
                <div className="flex items-center gap-1.5">
                  <Button variant="secondary" size="xs" onClick={() => setSelected(ch)}>
                    Inspect
                  </Button>
                  {isStaff && (
                    <Link to={`/interviews?create=true&challengeId=${ch._id}`}>
                      <Button variant="ghost" size="xs">Use</Button>
                    </Link>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Inspect Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title}
        description={`${selected?.difficulty || ''} · ${selected?.category || ''}`}
        maxWidth="max-w-xl"
      >
        {selected && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300 whitespace-pre-wrap">{selected.description}</p>
            {selected.starterCode?.javascript && (
              <div>
                <p className="text-xs font-medium text-zinc-400 mb-1.5">JavaScript Starter</p>
                <pre className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs font-mono text-zinc-200 overflow-x-auto">
                  {selected.starterCode.javascript}
                </pre>
              </div>
            )}
            {(selected.testCases || []).length > 0 && (
              <div>
                <p className="text-xs font-medium text-zinc-400 mb-1.5">Visible Test Cases</p>
                <div className="space-y-2">
                  {selected.testCases.map((tc, idx) => (
                    <div key={idx} className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs font-mono">
                      <div className="text-zinc-400">Input: <span className="text-zinc-200">{tc.input}</span></div>
                      <div className="text-zinc-400 mt-0.5">Expected: <span className="text-emerald-400">{tc.expectedOutput}</span></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
              {isStaff ? (
                <Button variant="danger" size="sm" onClick={() => handleDelete(selected._id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              ) : <span />}
              {isStaff && (
                <Link to={`/interviews?create=true&challengeId=${selected._id}`}>
                  <Button size="sm">Attach to New Interview</Button>
                </Link>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Coding Challenge"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <Input
            label="Title"
            placeholder="Valid Parentheses"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Difficulty"
              value={form.difficulty}
              onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </Select>
            <Input
              label="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </div>
          <Textarea
            label="Problem statement"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            required
          />
          <Textarea
            label="JavaScript starter code"
            rows={4}
            className="font-mono text-xs"
            value={form.starterJs}
            onChange={(e) => setForm({ ...form, starterJs: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Sample test input (JSON)"
              className="font-mono text-xs"
              value={form.sampleInput}
              onChange={(e) => setForm({ ...form, sampleInput: e.target.value })}
            />
            <Input
              label="Expected output (JSON)"
              className="font-mono text-xs"
              value={form.sampleOutput}
              onChange={(e) => setForm({ ...form, sampleOutput: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
