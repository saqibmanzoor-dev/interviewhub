import React, { useState } from 'react';
import { Mic, MicOff, Send, Video, VideoOff } from 'lucide-react';
import { Badge, Button, Select, Textarea } from '../ui';

export default function SidePanel({
  activeTab,
  onTabChange,
  unreadCount,
  challenge,
  messages,
  onSendMessage,
  participants,
  canEvaluate,
  onSubmitEvaluation,
  submittingEval
}) {
  const [chatInput, setChatInput] = useState('');
  const [ratings, setRatings] = useState({
    problemSolving: 4,
    dataStructures: 4,
    codeQuality: 4,
    communication: 4,
    systemDesign: 3,
    overallScore: 8
  });
  const [recommendation, setRecommendation] = useState('Hire');
  const [candidateFeedback, setCandidateFeedback] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const tabs = [
    { id: 'problem', label: 'Problem' },
    { id: 'chat', label: unreadCount > 0 ? `Chat (${unreadCount})` : 'Chat' },
    { id: 'people', label: `People (${participants.length})` },
    ...(canEvaluate ? [{ id: 'rubric', label: 'Rubric' }] : [])
  ];

  function handleChatSubmit(e) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendMessage(chatInput.trim());
    setChatInput('');
  }

  function handleEvalSubmit(e) {
    e.preventDefault();
    onSubmitEvaluation({
      ratings,
      recommendation,
      candidateFeedback: candidateFeedback.trim(),
      privateNotes: privateNotes.trim()
    });
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-[#0b0b0d]">
      <div className="flex items-center gap-1 border-b border-zinc-800 px-2.5 py-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activeTab === t.id
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
        {activeTab === 'problem' && (
          challenge ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-100">{challenge.title}</h2>
                <Badge variant="amber">{challenge.difficulty}</Badge>
              </div>
              <p className="text-zinc-300 leading-relaxed whitespace-pre-wrap">{challenge.description}</p>
              {(challenge.testCases || []).length > 0 && (
                <div className="space-y-2 border-t border-zinc-800 pt-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Examples</p>
                  {challenge.testCases.map((tc, idx) => (
                    <div key={idx} className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px]">
                      <div className="text-zinc-400">Input: <span className="text-zinc-200">{tc.input}</span></div>
                      <div className="text-zinc-400 mt-0.5">Output: <span className="text-emerald-400">{tc.expectedOutput}</span></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-zinc-500 py-8 text-center">
              Freeform coding session. No challenge attached yet.
            </p>
          )
        )}

        {activeTab === 'chat' && (
          <div className="flex h-full flex-col justify-between gap-3">
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {messages.length === 0 ? (
                <p className="text-zinc-500 py-8 text-center">No messages yet.</p>
              ) : (
                messages.map((m, idx) => (
                  <div key={m._id || m.id || idx} className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-zinc-200">{m.senderName}</span>
                      <span className="text-zinc-500 capitalize">{m.senderRole}</span>
                    </div>
                    <p className="mt-1 text-zinc-300 break-words">{m.message}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleChatSubmit} className="flex items-center gap-1.5 border-t border-zinc-800 pt-2.5">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message…"
                className="h-8 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
              <Button type="submit" size="xs">
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>
        )}

        {activeTab === 'people' && (
          <div className="space-y-2">
            {participants.length === 0 ? (
              <p className="text-zinc-500 py-6 text-center">Connecting to room…</p>
            ) : (
              participants.map((p) => (
                <div
                  key={p.socketId || p.sessionId || p.userId}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-zinc-200">{p.name}</p>
                    <p className="text-[11px] text-zinc-500 capitalize">{p.role}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.mic !== false ? (
                      <Mic className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    {p.video !== false ? (
                      <Video className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <VideoOff className="h-3.5 w-3.5 text-rose-400" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'rubric' && canEvaluate && (
          <form onSubmit={handleEvalSubmit} className="space-y-3.5">
            {[
              ['problemSolving', 'Problem Solving'],
              ['dataStructures', 'Data Structures'],
              ['codeQuality', 'Code Quality'],
              ['communication', 'Communication'],
              ['systemDesign', 'System Design']
            ].map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <label className="text-zinc-300">{label}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={ratings[key]}
                    onChange={(e) => setRatings({ ...ratings, [key]: Number(e.target.value) })}
                    className="w-24 accent-zinc-100"
                  />
                  <span className="font-mono text-zinc-200 w-7 text-right">{ratings[key]}/5</span>
                </div>
              </div>
            ))}

            <div className="flex items-center justify-between gap-2 border-t border-zinc-800 pt-2">
              <label className="text-zinc-300">Overall Score</label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={ratings.overallScore}
                  onChange={(e) => setRatings({ ...ratings, overallScore: Number(e.target.value) })}
                  className="w-24 accent-zinc-100"
                />
                <span className="font-mono text-zinc-200 w-9 text-right">{ratings.overallScore}/10</span>
              </div>
            </div>

            <Select
              label="Recommendation"
              value={recommendation}
              onChange={(e) => setRecommendation(e.target.value)}
            >
              <option value="Strong Hire">Strong Hire</option>
              <option value="Hire">Hire</option>
              <option value="Leaning Hire">Leaning Hire</option>
              <option value="Leaning No Hire">Leaning No Hire</option>
              <option value="No Hire">No Hire</option>
            </Select>

            <Textarea
              label="Candidate feedback (visible to candidate)"
              rows={2}
              placeholder="Constructive strengths and areas to improve…"
              value={candidateFeedback}
              onChange={(e) => setCandidateFeedback(e.target.value)}
            />

            <Textarea
              label="Private notes (interviewer/recruiter only)"
              rows={2}
              placeholder="Internal hiring committee notes…"
              value={privateNotes}
              onChange={(e) => setPrivateNotes(e.target.value)}
            />

            <Button type="submit" loading={submittingEval} className="w-full">
              Submit Evaluation
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
