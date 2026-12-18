import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, PhoneOff } from 'lucide-react';
import { toast } from 'sonner';
import api from '../services/api';
import { disconnectSocket, getSocket } from '../services/socket';
import { useAuthStore } from '../store/authStore';
import { useRoomMedia } from '../hooks/useRoomMedia';
import VideoPanel from '../components/room/VideoPanel';
import CodeWorkspace from '../components/room/CodeWorkspace';
import SidePanel from '../components/room/SidePanel';
import { Badge, Button } from '../components/ui';

export default function InterviewRoom() {
  const { meetingCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);

  const socketRef = useRef(null);
  const activeTabRef = useRef('problem');
  const codeDebounceRef = useRef(null);

  const [interview, setInterview] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [challenges, setChallenges] = useState([]);
  const [activeChallenge, setActiveChallenge] = useState(null);
  const [code, setCode] = useState('// Loading workspace…\n');
  const [language, setLanguage] = useState('javascript');
  const [participants, setParticipants] = useState([]);
  const [messages, setMessages] = useState([]);
  const [activeTab, setActiveTab] = useState('problem');
  const [unreadCount, setUnreadCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [executionResult, setExecutionResult] = useState(null);
  const [submittingEval, setSubmittingEval] = useState(false);

  const media = useRoomMedia({ socketRef });

  function handleTabChange(nextTab) {
    activeTabRef.current = nextTab;
    setActiveTab(nextTab);
    if (nextTab === 'chat') setUnreadCount(0);
  }

  // Load interview metadata + challenge list
  useEffect(() => {
    let active = true;
    async function loadRoom() {
      setRoomError('');
      try {
        const res = await api.get(`/interviews/${encodeURIComponent(meetingCode)}`);
        const data = res.data?.data;
        if (!active) return;
        setInterview(data);
        setActiveChallenge(data?.challengeId || null);
        setCode(data?.activeCode ?? '');
        setLanguage(data?.activeLanguage || 'javascript');
        api.post(`/interviews/${encodeURIComponent(meetingCode)}/join`).catch(() => {});
      } catch (err) {
        if (active) {
          setRoomError(err.response?.data?.message || 'Interview room not found.');
        }
      }

      if (isStaff) {
        try {
          const chRes = await api.get('/challenges');
          if (active) setChallenges(chRes.data?.data || []);
        } catch {
          // Non-fatal
        }
      }
    }
    loadRoom();
    return () => { active = false; };
  }, [meetingCode, isStaff]);

  // Connect Socket.IO room & signaling
  useEffect(() => {
    if (!meetingCode) return;
    const socket = getSocket();
    socketRef.current = socket;

    const joinRoom = () => {
      socket.emit('room:join', {
        interviewId: meetingCode,
        user: {
          name: user?.name || 'Guest Candidate'
        }
      });
    };

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);

    socket.on('room:state', (state) => {
      if (Array.isArray(state.participants)) setParticipants(state.participants);
      if (typeof state.activeCode === 'string') setCode(state.activeCode);
      if (state.activeLanguage) setLanguage(state.activeLanguage);
      if (state.challenge !== undefined) setActiveChallenge(state.challenge);
      if (Array.isArray(state.messages)) setMessages(state.messages);
    });

    socket.on('room:participant-joined', ({ participant, participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
      if (participant?.socketId && participant.socketId !== socket.id) {
        media.createOfferForPeer(participant.socketId);
      }
    });

    socket.on('room:participant-left', ({ participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
      media.closePeerConnection();
    });

    socket.on('media:state-updated', ({ participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
    });

    socket.on('webrtc:offer', media.handleOffer);
    socket.on('webrtc:answer', media.handleAnswer);
    socket.on('webrtc:ice-candidate', media.handleIceCandidate);

    socket.on('editor:update', ({ code: nextCode, language: nextLang }) => {
      if (typeof nextCode === 'string') setCode(nextCode);
      if (nextLang) setLanguage(nextLang);
    });

    socket.on('editor:challenge-updated', ({ challenge, activeCode }) => {
      setActiveChallenge(challenge || null);
      if (typeof activeCode === 'string') setCode(activeCode);
    });

    socket.on('editor:run-result', (result) => {
      setExecutionResult(result);
    });

    socket.on('chat:message', (msg) => {
      setMessages((prev) => {
        if (msg._id && prev.some((m) => m._id === msg._id)) return prev;
        return [...prev, msg];
      });
      if (activeTabRef.current !== 'chat') {
        setUnreadCount((c) => c + 1);
      }
    });

    socket.on('interview:ended', () => {
      toast.info('Interview session ended');
      setInterview((prev) => (prev ? { ...prev, status: 'completed' } : prev));
    });

    return () => {
      if (codeDebounceRef.current) clearTimeout(codeDebounceRef.current);
      socket.emit('room:leave');
      disconnectSocket();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingCode, user?.name]);

  function handleCodeChange(nextCode) {
    setCode(nextCode);
    if (codeDebounceRef.current) clearTimeout(codeDebounceRef.current);
    codeDebounceRef.current = setTimeout(() => {
      socketRef.current?.emit('editor:change', { code: nextCode, language });
    }, 120);
  }

  function handleLanguageChange(nextLang) {
    setLanguage(nextLang);
    socketRef.current?.emit('editor:change', { code, language: nextLang });
  }

  function handleSelectChallenge(challengeId) {
    socketRef.current?.emit('editor:set-challenge', { challengeId: challengeId || null });
    const found = challenges.find((c) => c._id === challengeId);
    if (found?.starterCode?.[language]) {
      handleCodeChange(found.starterCode[language]);
    }
  }

  async function handleRunCode(customInput) {
    setRunning(true);
    try {
      const res = await api.post('/code-executions', {
        code,
        language,
        customInput,
        challengeId: activeChallenge?._id
      });
      const result = res.data?.data;
      setExecutionResult(result);
      socketRef.current?.emit('editor:run-result', result);
    } catch (err) {
      const msg = err.response?.data?.message || 'Code execution failed.';
      setExecutionResult({ status: 'Execution Error', stdout: '', stderr: msg, testCases: [] });
      toast.error(msg);
    } finally {
      setRunning(false);
    }
  }

  function handleSendMessage(message) {
    socketRef.current?.emit('chat:message', { message });
  }

  async function handleSubmitEvaluation(payload) {
    if (!interview?._id) {
      toast.error('Cannot submit evaluation: interview record not loaded.');
      return;
    }
    setSubmittingEval(true);
    try {
      await api.post(`/evaluations/interviews/${interview._id}`, payload);
      toast.success('Evaluation submitted');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit evaluation.');
    } finally {
      setSubmittingEval(false);
    }
  }

  async function handleEndInterview() {
    if (!interview?._id) return;
    try {
      await api.post(`/interviews/${interview._id}/end`);
      socketRef.current?.emit('interview:end');
      toast.success('Interview marked completed');
      navigate('/interviews');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not end interview.');
    }
  }

  if (roomError) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4">
        <div className="max-w-sm w-full rounded-xl border border-zinc-800 bg-[#111113] p-6 text-center space-y-3">
          <p className="text-sm font-medium text-rose-400">{roomError}</p>
          <Link to="/dashboard" className="inline-block text-xs text-zinc-300 hover:underline">
            Return to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#09090b] text-zinc-100 flex flex-col overflow-hidden">
      {/* Minimal Room Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 bg-[#0b0b0d] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={user ? '/interviews' : '/'}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
            title="Exit room"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <span className="truncate text-sm font-medium text-zinc-100">
            {interview?.title || 'Interview Room'}
          </span>
          <Badge variant={interview?.status === 'completed' ? 'neutral' : 'emerald'}>
            {interview?.status || 'live'}
          </Badge>
          <span className="hidden sm:inline font-mono text-[11px] text-zinc-500">
            {meetingCode}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              toast.success('Invite link copied');
            }}
          >
            <Copy className="h-3 w-3" />
            Invite
          </Button>
          {isStaff && interview?.status !== 'completed' && (
            <Button variant="danger" size="xs" onClick={handleEndInterview}>
              <PhoneOff className="h-3 w-3" />
              End Session
            </Button>
          )}
        </div>
      </header>

      {/* Main Split Studio */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
        {/* Left Column: Video + Problem/Chat/People/Rubric */}
        <aside className="w-full lg:w-96 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 flex flex-col max-h-[45vh] lg:max-h-none">
          <VideoPanel
            localVideoRef={media.localVideoRef}
            remoteVideoRef={media.remoteVideoRef}
            micOn={media.micOn}
            videoOn={media.videoOn}
            screenSharing={media.screenSharing}
            mediaError={media.mediaError}
            remoteConnected={media.remoteConnected}
            onToggleMic={media.toggleMic}
            onToggleVideo={media.toggleVideo}
            onToggleScreenShare={media.toggleScreenShare}
          />
          <SidePanel
            activeTab={activeTab}
            onTabChange={handleTabChange}
            unreadCount={unreadCount}
            challenge={activeChallenge}
            messages={messages}
            onSendMessage={handleSendMessage}
            participants={participants}
            canEvaluate={isStaff}
            onSubmitEvaluation={handleSubmitEvaluation}
            submittingEval={submittingEval}
          />
        </aside>

        {/* Right Column: Collaborative Code Workspace */}
        <section className="flex-1 min-w-0 min-h-0">
          <CodeWorkspace
            code={code}
            language={language}
            onCodeChange={handleCodeChange}
            onLanguageChange={handleLanguageChange}
            challenges={challenges}
            activeChallenge={activeChallenge}
            canSwitchChallenge={isStaff}
            onSelectChallenge={handleSelectChallenge}
            onRunCode={handleRunCode}
            running={running}
            executionResult={executionResult}
          />
        </section>
      </div>
    </div>
  );
}
