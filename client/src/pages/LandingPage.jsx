import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, Code2, ClipboardCheck, Video } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

const FEATURES = [
  {
    icon: Calendar,
    title: 'Timezone-Exact Scheduling',
    description: 'Cal.com-style booking links with IANA timezone conversion, buffer windows, daily caps, and double-booking protection.'
  },
  {
    icon: Code2,
    title: 'Live Collaborative IDE',
    description: 'Monaco editor synced over Socket.IO with isolated worker execution, hidden test-case redaction, and instant pass-rate output.'
  },
  {
    icon: Video,
    title: 'Peer-to-Peer Video & Chat',
    description: 'Single clean WebRTC stream per room with mic/camera toggles, screen sharing, and persistent room chat.'
  },
  {
    icon: ClipboardCheck,
    title: 'Structured Scorecards',
    description: 'Multi-axis engineering rubrics with hiring recommendations and private interviewer notes redacted from candidates.'
  }
];

export default function LandingPage() {
  const { isAuthenticated } = useAuthStore();

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      {/* Minimal Header */}
      <header className="border-b border-zinc-800/80">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-sm font-semibold text-zinc-50">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-50 text-xs font-bold text-zinc-950">
              IH
            </span>
            <span>InterviewHub</span>
          </Link>

          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200 transition-colors"
              >
                Open Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200 transition-colors"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="mx-auto max-w-5xl px-4 pt-20 pb-16 sm:px-6 sm:pt-28">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-3 py-1 text-xs text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Technical scheduling, live coding &amp; structured evaluations
            </p>
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl leading-[1.1]">
              Run sharper technical interviews in one minimal workspace.
            </h1>
            <p className="mt-5 text-base text-zinc-400 leading-relaxed">
              Replace fragmented calendar links, video calls, and scratchpads. Schedule candidates without double-bookings, code together in real time, and submit clean rubrics.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to={isAuthenticated ? '/dashboard' : '/register'}
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-50 px-4 py-2.5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 transition-colors"
              >
                {isAuthenticated ? 'Go to Dashboard' : 'Create free account'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-900 transition-colors"
              >
                Sign in
              </Link>
            </div>
          </div>

          {/* Crisp Workspace Preview */}
          <div className="mt-14 rounded-2xl border border-zinc-800 bg-[#111113] overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs text-zinc-500">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              </div>
              <span className="font-mono text-[11px] text-zinc-400">interviewhub.app/room/alg-4829-kxp</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
              <div className="p-5 font-mono text-xs text-zinc-300 md:col-span-2 bg-[#0b0b0d]">
                <div className="text-zinc-500 mb-2">{'// Two Sum — JavaScript (Isolated Worker Sandbox)'}</div>
                <pre className="leading-6 overflow-x-auto text-zinc-200">{`function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
}`}</pre>
                <div className="mt-4 flex items-center justify-between rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-[11px]">
                  <span className="text-emerald-400">✓ 4 / 4 test cases passed</span>
                  <span className="text-zinc-500">12 ms · worker sandbox</span>
                </div>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">Rubric</p>
                  <div className="mt-2.5 space-y-2 text-xs">
                    {[
                      ['Problem Solving', '5 / 5'],
                      ['Code Quality', '4 / 5'],
                      ['Communication', '5 / 5']
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between">
                        <span className="text-zinc-400">{k}</span>
                        <span className="font-mono text-zinc-200">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-zinc-800 pt-3 flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Decision</span>
                  <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                    Strong Hire
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h2 className="mt-4 text-sm font-semibold text-zinc-100">{f.title}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{f.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-800/80">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 text-xs text-zinc-500 sm:px-6">
          <span>InterviewHub</span>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-zinc-300">Privacy</Link>
            <Link to="/terms" className="hover:text-zinc-300">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
