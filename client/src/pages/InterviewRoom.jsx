import React, { useCallback, useEffect, useRef, useState } from 'react';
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

function createSessionId() {
  return `s_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export default function InterviewRoom() {
  const { meetingCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isStaff = ['interviewer', 'recruiter', 'admin'].includes(user?.role);

  const sessionIdRef = useRef(createSessionId());
  const socketRef = useRef(null);
  const syncModeRef = useRef('connecting'); // 'connecting' | 'socket' | 'http'
  const activeTabRef = useRef('problem');
  const codeDebounceRef = useRef(null);
  const lastLocalCodeEditAtRef = useRef(0);
  const pendingCodeRef = useRef(null);
  const pendingLangRef = useRef(null);
  const pendingMessagesRef = useRef([]);
  const outgoingSignalsRef = useRef([]);
  const mediaStateRef = useRef({ mic: true, video: true });
  const activeRemotePeerRef = useRef(null);
  const triggerFastSyncRef = useRef(null);
  const seenMessageIdsRef = useRef(new Set());
  const endedNotifiedRef = useRef(false);

  const [interview, setInterview] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [syncMode, setSyncMode] = useState('connecting');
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

  const handleSendSignal = useCallback((type, targetPeerId, payload) => {
    if (!targetPeerId || !payload) return;
    if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
      if (type === 'offer') {
        socketRef.current.emit('webrtc:offer', { targetSocketId: targetPeerId, sdp: payload });
      } else if (type === 'answer') {
        socketRef.current.emit('webrtc:answer', { targetSocketId: targetPeerId, sdp: payload });
      } else if (type === 'ice-candidate') {
        socketRef.current.emit('webrtc:ice-candidate', { targetSocketId: targetPeerId, candidate: payload });
      }
      return;
    }

    outgoingSignalsRef.current.push({
      toSessionId: targetPeerId,
      type,
      payload
    });
    triggerFastSyncRef.current?.();
  }, []);

  const handleMediaToggle = useCallback(({ mic, video }) => {
    mediaStateRef.current = { mic, video };
    if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
      socketRef.current.emit('media:toggle', { mic, video });
    } else {
      triggerFastSyncRef.current?.();
    }
  }, []);

  const media = useRoomMedia({
    onSendSignal: handleSendSignal,
    onMediaToggle: handleMediaToggle
  });

  const mediaHandlersRef = useRef(media);
  useEffect(() => {
    mediaHandlersRef.current = media;
  }, [media]);

  function handleTabChange(nextTab) {
    activeTabRef.current = nextTab;
    setActiveTab(nextTab);
    if (nextTab === 'chat') setUnreadCount(0);
  }

  // Load interview metadata + join session + challenge list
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

        api
          .post(`/interviews/${encodeURIComponent(meetingCode)}/join`)
          .then((joinRes) => {
            const joinedInterview = joinRes.data?.data?.interview;
            if (active && joinedInterview) {
              setInterview((prev) => ({ ...(prev || {}), ...joinedInterview }));
            }
          })
          .catch(() => {});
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

  // Connect via Socket.IO when available, automatically falling back to serverless HTTP /sync (Vercel)
  useEffect(() => {
    if (!meetingCode) return undefined;

    let unmounted = false;
    let pollTimer = null;
    let fastFlushTimer = null;
    let fallbackTimer = null;
    let syncInFlight = false;
    let syncQueuedAfterFlight = false;

    const mySessionId = sessionIdRef.current;
    const displayName = user?.name || 'Guest Candidate';
    const displayRole = user?.role || 'candidate';

    const mergeMessages = (incoming) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      let addedCount = 0;
      setMessages((prev) => {
        const existingKeys = new Set(prev.map((m) => m._id || m.id).filter(Boolean));
        const next = [...prev];
        for (const msg of incoming) {
          const key = msg._id || msg.id;
          if (key && existingKeys.has(key)) continue;
          if (key) {
            existingKeys.add(key);
            if (!seenMessageIdsRef.current.has(key)) {
              seenMessageIdsRef.current.add(key);
              addedCount += 1;
            }
          }
          next.push(msg);
        }
        return next;
      });
      if (addedCount > 0 && activeTabRef.current !== 'chat') {
        setUnreadCount((c) => c + addedCount);
      }
    };

    const runHttpSync = async () => {
      if (unmounted || syncModeRef.current !== 'http') return;
      if (syncInFlight) {
        syncQueuedAfterFlight = true;
        return;
      }
      syncInFlight = true;

      const signalsBatch = outgoingSignalsRef.current.splice(0, 25);
      const codeToSend = pendingCodeRef.current;
      pendingCodeRef.current = null;
      const langToSend = pendingLangRef.current;
      pendingLangRef.current = null;
      const msgToSend = pendingMessagesRef.current.shift() || null;

      try {
        const payload = {
          sessionId: mySessionId,
          name: displayName,
          role: displayRole,
          mic: mediaStateRef.current.mic,
          video: mediaStateRef.current.video,
          outgoingSignals: signalsBatch
        };
        if (typeof codeToSend === 'string') payload.codeUpdate = codeToSend;
        if (typeof langToSend === 'string') payload.languageUpdate = langToSend;
        if (msgToSend) payload.newMessage = msgToSend;

        const res = await api.post(`/interviews/${encodeURIComponent(meetingCode)}/sync`, payload);
        if (unmounted) return;

        const state = res.data?.data;
        if (state) {
          if (Array.isArray(state.participants)) {
            setParticipants(state.participants);

            // Deterministic single-caller election across HTTP-synced peers
            const otherPeers = state.participants
              .filter((p) => p?.sessionId && p.sessionId !== mySessionId)
              .sort((a, b) => a.sessionId.localeCompare(b.sessionId));

            if (otherPeers.length === 0) {
              if (activeRemotePeerRef.current) {
                activeRemotePeerRef.current = null;
                mediaHandlersRef.current.closePeerConnection();
              }
            } else {
              const targetPeer = otherPeers[0];
              if (activeRemotePeerRef.current && activeRemotePeerRef.current !== targetPeer.sessionId) {
                mediaHandlersRef.current.closePeerConnection();
                activeRemotePeerRef.current = null;
              }
              if (mySessionId < targetPeer.sessionId && activeRemotePeerRef.current !== targetPeer.sessionId) {
                activeRemotePeerRef.current = targetPeer.sessionId;
                mediaHandlersRef.current.createOfferForPeer(targetPeer.sessionId);
              } else if (!activeRemotePeerRef.current) {
                activeRemotePeerRef.current = targetPeer.sessionId;
              }
            }
          }

          // Process incoming WebRTC signals (offers/answers first, then ICE candidates)
          if (Array.isArray(state.signals) && state.signals.length > 0) {
            const ordered = [
              ...state.signals.filter((s) => s.type === 'offer' || s.type === 'answer'),
              ...state.signals.filter((s) => s.type === 'ice-candidate')
            ];
            for (const sig of ordered) {
              if (sig.type === 'offer') {
                activeRemotePeerRef.current = sig.fromSessionId;
                await mediaHandlersRef.current.handleOffer({
                  senderId: sig.fromSessionId,
                  sdp: sig.payload
                });
              } else if (sig.type === 'answer') {
                await mediaHandlersRef.current.handleAnswer({
                  senderId: sig.fromSessionId,
                  sdp: sig.payload
                });
              } else if (sig.type === 'ice-candidate') {
                await mediaHandlersRef.current.handleIceCandidate({
                  senderId: sig.fromSessionId,
                  candidate: sig.payload
                });
              }
            }
          }

          if (
            typeof state.activeCode === 'string' &&
            pendingCodeRef.current === null &&
            Date.now() - lastLocalCodeEditAtRef.current > 1500
          ) {
            setCode((prev) => (prev === state.activeCode ? prev : state.activeCode));
          }
          if (state.activeLanguage && pendingLangRef.current === null) {
            setLanguage((prev) => (prev === state.activeLanguage ? prev : state.activeLanguage));
          }
          if (state.challenge !== undefined) {
            setActiveChallenge((prev) => {
              const prevId = prev?._id || null;
              const nextId = state.challenge?._id || null;
              return prevId === nextId ? prev : state.challenge;
            });
          }
          if (Array.isArray(state.messages)) {
            mergeMessages(state.messages);
          }
          if (state.interviewStatus === 'completed' && !endedNotifiedRef.current) {
            endedNotifiedRef.current = true;
            toast.info('Interview session ended');
            setInterview((prev) => (prev ? { ...prev, status: 'completed' } : prev));
          }
        }
      } catch {
        // Re-queue unsent signals/messages on transient failure
        if (signalsBatch.length > 0) {
          outgoingSignalsRef.current.unshift(...signalsBatch);
        }
        if (msgToSend) {
          pendingMessagesRef.current.unshift(msgToSend);
        }
      } finally {
        syncInFlight = false;
        if (!unmounted && syncModeRef.current === 'http') {
          if (syncQueuedAfterFlight || outgoingSignalsRef.current.length > 0 || pendingMessagesRef.current.length > 0) {
            syncQueuedAfterFlight = false;
            clearTimeout(fastFlushTimer);
            fastFlushTimer = setTimeout(runHttpSync, 150);
          } else {
            clearTimeout(pollTimer);
            pollTimer = setTimeout(runHttpSync, 1200);
          }
        }
      }
    };

    const scheduleFastSync = () => {
      if (unmounted || syncModeRef.current !== 'http') return;
      if (syncInFlight) {
        syncQueuedAfterFlight = true;
        return;
      }
      clearTimeout(fastFlushTimer);
      fastFlushTimer = setTimeout(runHttpSync, 120);
    };

    triggerFastSyncRef.current = scheduleFastSync;

    const activateHttpFallback = () => {
      if (unmounted || syncModeRef.current === 'http') return;
      clearTimeout(fallbackTimer);
      disconnectSocket();
      socketRef.current = null;
      syncModeRef.current = 'http';
      setSyncMode('http');
      runHttpSync();
    };

    // Start Socket.IO attempt; fall back automatically if WebSockets are unavailable (e.g., Vercel serverless)
    const socket = getSocket();
    socketRef.current = socket;

    const joinSocketRoom = () => {
      if (unmounted) return;
      clearTimeout(fallbackTimer);
      syncModeRef.current = 'socket';
      setSyncMode('socket');
      socket.emit('room:join', {
        interviewId: meetingCode,
        user: { name: displayName }
      });
    };

    if (socket.connected) {
      joinSocketRoom();
    } else {
      fallbackTimer = setTimeout(() => {
        if (!socket.connected && syncModeRef.current !== 'socket') {
          activateHttpFallback();
        }
      }, 2000);
    }

    socket.on('connect', joinSocketRoom);
    socket.on('connect_error', () => {
      if (syncModeRef.current !== 'socket') {
        activateHttpFallback();
      }
    });

    socket.on('room:state', (state) => {
      if (Array.isArray(state.participants)) setParticipants(state.participants);
      if (typeof state.activeCode === 'string') setCode(state.activeCode);
      if (state.activeLanguage) setLanguage(state.activeLanguage);
      if (state.challenge !== undefined) setActiveChallenge(state.challenge);
      if (Array.isArray(state.messages)) {
        state.messages.forEach((m) => {
          const key = m._id || m.id;
          if (key) seenMessageIdsRef.current.add(key);
        });
        setMessages(state.messages);
      }
    });

    socket.on('room:participant-joined', ({ participant, participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
      if (participant?.socketId && participant.socketId !== socket.id) {
        mediaHandlersRef.current.createOfferForPeer(participant.socketId);
      }
    });

    socket.on('room:participant-left', ({ participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
      mediaHandlersRef.current.closePeerConnection();
    });

    socket.on('media:state-updated', ({ participants: list }) => {
      if (Array.isArray(list)) setParticipants(list);
    });

    socket.on('webrtc:offer', (data) => mediaHandlersRef.current.handleOffer(data));
    socket.on('webrtc:answer', (data) => mediaHandlersRef.current.handleAnswer(data));
    socket.on('webrtc:ice-candidate', (data) => mediaHandlersRef.current.handleIceCandidate(data));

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
      mergeMessages([msg]);
    });

    socket.on('interview:ended', () => {
      endedNotifiedRef.current = true;
      toast.info('Interview session ended');
      setInterview((prev) => (prev ? { ...prev, status: 'completed' } : prev));
    });

    const handleBeforeUnload = () => {
      if (syncModeRef.current === 'http') {
        api.post(`/interviews/${encodeURIComponent(meetingCode)}/sync`, {
          sessionId: mySessionId,
          leave: true
        }).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      unmounted = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      clearTimeout(fallbackTimer);
      clearTimeout(pollTimer);
      clearTimeout(fastFlushTimer);
      if (codeDebounceRef.current) clearTimeout(codeDebounceRef.current);
      triggerFastSyncRef.current = null;

      if (syncModeRef.current === 'http') {
        api.post(`/interviews/${encodeURIComponent(meetingCode)}/sync`, {
          sessionId: mySessionId,
          leave: true
        }).catch(() => {});
      } else if (socketRef.current) {
        socketRef.current.emit('room:leave');
      }
      disconnectSocket();
      socketRef.current = null;
      activeRemotePeerRef.current = null;
      syncModeRef.current = 'connecting';
    };
  }, [meetingCode, user?.name, user?.role]);

  function handleCodeChange(nextCode) {
    setCode(nextCode);
    lastLocalCodeEditAtRef.current = Date.now();
    if (codeDebounceRef.current) clearTimeout(codeDebounceRef.current);
    codeDebounceRef.current = setTimeout(() => {
      if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
        socketRef.current.emit('editor:change', { code: nextCode, language });
      } else {
        pendingCodeRef.current = nextCode;
        pendingLangRef.current = language;
        triggerFastSyncRef.current?.();
      }
    }, 150);
  }

  function handleLanguageChange(nextLang) {
    setLanguage(nextLang);
    lastLocalCodeEditAtRef.current = Date.now();
    if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
      socketRef.current.emit('editor:change', { code, language: nextLang });
    } else {
      pendingCodeRef.current = code;
      pendingLangRef.current = nextLang;
      triggerFastSyncRef.current?.();
    }
  }

  function handleSelectChallenge(challengeId) {
    const found = challenges.find((c) => c._id === challengeId) || null;
    if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
      socketRef.current.emit('editor:set-challenge', { challengeId: challengeId || null });
    } else if (interview?._id) {
      setActiveChallenge(found);
      api.patch(`/interviews/${interview._id}`, { challengeId: challengeId || null }).catch(() => {});
      triggerFastSyncRef.current?.();
    }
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
      if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
        socketRef.current.emit('editor:run-result', result);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Code execution failed.';
      setExecutionResult({ status: 'Execution Error', stdout: '', stderr: msg, testCases: [] });
      toast.error(msg);
    } finally {
      setRunning(false);
    }
  }

  function handleSendMessage(message) {
    if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
      socketRef.current.emit('chat:message', { message });
      return;
    }
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const localMsg = {
      _id: id,
      id,
      senderName: user?.name || 'Guest Candidate',
      senderRole: user?.role || 'candidate',
      message,
      createdAt: new Date().toISOString()
    };
    seenMessageIdsRef.current.add(id);
    setMessages((prev) => [...prev, localMsg]);
    pendingMessagesRef.current.push({ id, message });
    triggerFastSyncRef.current?.();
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
      if (syncModeRef.current === 'socket' && socketRef.current?.connected) {
        socketRef.current.emit('interview:end');
      }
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
          <span className="hidden md:inline font-mono text-[11px] text-zinc-500">
            {meetingCode}
          </span>
          {syncMode !== 'connecting' && (
            <span className="hidden lg:inline text-[10px] text-zinc-500">
              {syncMode === 'socket' ? '· WS' : '· Live Sync'}
            </span>
          )}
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
