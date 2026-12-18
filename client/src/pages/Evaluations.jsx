import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Search } from 'lucide-react';
import api from '../services/api';
import { Badge, Card, EmptyState, PageHeader, Skeleton, Tabs } from '../components/ui';

function normalizeRec(rec) {
  return String(rec || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function recVariant(rec) {
  const n = normalizeRec(rec);
  if (n === 'strong_hire') return 'emerald';
  if (n === 'hire') return 'blue';
  if (n === 'leaning_hire' || n === 'leaning_no_hire') return 'amber';
  if (n === 'no_hire' || n === 'strong_no_hire') return 'rose';
  return 'neutral';
}

function formatRecLabel(rec) {
  const n = normalizeRec(rec);
  const labels = {
    strong_hire: 'Strong Hire',
    hire: 'Hire',
    leaning_hire: 'Leaning Hire',
    leaning_no_hire: 'Leaning No Hire',
    no_hire: 'No Hire',
    strong_no_hire: 'Strong No Hire'
  };
  return labels[n] || rec || 'Pending';
}

export default function Evaluations() {
  const [evaluations, setEvaluations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get('/evaluations');
        if (active) setEvaluations(res.data?.data || []);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  const filtered = evaluations.filter((ev) => {
    const rec = normalizeRec(ev.recommendation);
    const matchesRec = filter === 'all' || rec === filter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      ev.candidateId?.name?.toLowerCase().includes(q) ||
      ev.evaluatorId?.name?.toLowerCase().includes(q) ||
      ev.interviewId?.title?.toLowerCase().includes(q);
    return matchesRec && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluations"
        description="Structured technical scorecards and hiring decisions."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          active={filter}
          onChange={setFilter}
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'strong_hire', label: 'Strong Hire' },
            { id: 'hire', label: 'Hire' },
            { id: 'leaning_hire', label: 'Leaning' },
            { id: 'no_hire', label: 'No Hire' }
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search candidate or interview…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No evaluations found"
          description="Completed interview scorecards will appear here."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((ev) => (
            <Card key={ev._id} className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      {ev.interviewId?.title || 'Technical Interview'}
                    </h3>
                    <Badge variant={recVariant(ev.recommendation)}>
                      {formatRecLabel(ev.recommendation)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    Candidate: <span className="text-zinc-300">{ev.candidateId?.name || 'Unknown'}</span>
                    {' · '}
                    Evaluator: <span className="text-zinc-300">{ev.evaluatorId?.name || 'Interviewer'}</span>
                  </p>
                </div>

                {ev.ratings?.overallScore !== undefined && (
                  <div className="text-right">
                    <span className="font-mono text-lg font-semibold text-zinc-100 tabular-nums">
                      {ev.ratings.overallScore}
                    </span>
                    <span className="text-xs text-zinc-500"> / 10</span>
                  </div>
                )}
              </div>

              {ev.ratings && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 border-y border-zinc-800/70 py-3 text-xs">
                  {[
                    ['Problem Solving', ev.ratings.problemSolving],
                    ['Data Structures', ev.ratings.dataStructures],
                    ['Code Quality', ev.ratings.codeQuality],
                    ['Communication', ev.ratings.communication],
                    ['System Design', ev.ratings.systemDesign]
                  ].map(([label, val]) => (
                    <div key={label}>
                      <p className="text-[11px] text-zinc-500">{label}</p>
                      <p className="mt-0.5 font-mono text-zinc-200">{val ?? '—'} / 5</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 text-xs">
                {ev.candidateFeedback && (
                  <div>
                    <p className="font-medium text-zinc-400">Candidate Feedback</p>
                    <p className="mt-0.5 text-zinc-300 leading-relaxed">{ev.candidateFeedback}</p>
                  </div>
                )}
                {ev.privateNotes && (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                      Private Interviewer Notes
                    </p>
                    <p className="mt-1 text-zinc-300 leading-relaxed">{ev.privateNotes}</p>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
