import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';

function buildFallbackIceServers() {
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];
  const turnUrl = import.meta.env.VITE_TURN_URL;
  if (turnUrl) {
    const turnConfig = { urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean) };
    if (import.meta.env.VITE_TURN_USERNAME) turnConfig.username = import.meta.env.VITE_TURN_USERNAME;
    if (import.meta.env.VITE_TURN_CREDENTIAL) turnConfig.credential = import.meta.env.VITE_TURN_CREDENTIAL;
    servers.push(turnConfig);
  } else if (import.meta.env.VITE_DISABLE_DEFAULT_TURN !== 'true') {
    servers.push({
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp'
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject'
    });
  }
  return servers;
}

const FALLBACK_ICE_SERVERS = buildFallbackIceServers();

/**
 * Clean WebRTC + local media hook supporting both Socket.IO and serverless HTTP /sync signaling.
 * Fetches server-provided ICE/TURN config, handles getUserMedia() arriving before OR after peer
 * setup, exposes accurate signaling/ICE state, and supports clean resets when a handshake stalls.
 */
export function useRoomMedia({ onSendSignal, onMediaToggle }) {
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [remoteConnected, setRemoteConnected] = useState(false);
  // 'idle' | 'signaling' | 'checking' | 'connected' | 'failed'
  const [connectionState, setConnectionState] = useState('idle');
  const [turnConfigured, setTurnConfigured] = useState(Boolean(import.meta.env.VITE_TURN_URL));
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pcRef = useRef(null);
  const remotePeerIdRef = useRef(null);
  const pendingIceRef = useRef([]);
  const iceServersRef = useRef(FALLBACK_ICE_SERVERS);
  const iceReadyPromiseRef = useRef(null);
  const sendSignalRef = useRef(onSendSignal);
  const mediaToggleRef = useRef(onMediaToggle);

  useEffect(() => {
    sendSignalRef.current = onSendSignal;
  }, [onSendSignal]);

  useEffect(() => {
    mediaToggleRef.current = onMediaToggle;
  }, [onMediaToggle]);

  // Fetch dynamic ICE/TURN servers from backend once on mount (keeps TURN secrets server-side)
  useEffect(() => {
    let cancelled = false;
    const promise = api
      .get('/interviews/ice-servers', { timeout: 4500 })
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
        }
        if (typeof data?.turnConfigured === 'boolean') {
          setTurnConfigured(data.turnConfigured || Boolean(import.meta.env.VITE_TURN_URL));
        }
      })
      .catch(() => {
        // Keep FALLBACK_ICE_SERVERS
      });
    iceReadyPromiseRef.current = promise;
    return () => {
      cancelled = true;
    };
  }, []);

  const attachLocalPreview = useCallback((stream) => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream || null;
    }
  }, []);

  const tryPlayRemoteVideo = useCallback(() => {
    const el = remoteVideoRef.current;
    if (!el || !el.srcObject) return;
    const playResult = el.play?.();
    if (playResult && typeof playResult.then === 'function') {
      playResult
        .then(() => setAutoplayBlocked(false))
        .catch(() => setAutoplayBlocked(true));
    }
  }, []);

  const resumeRemotePlayback = useCallback(() => {
    tryPlayRemoteVideo();
  }, [tryPlayRemoteVideo]);

  const syncStreamToPeerConnection = useCallback((stream) => {
    const pc = pcRef.current;
    if (!pc || !stream) return;

    const transceivers = pc.getTransceivers();
    for (const track of stream.getTracks()) {
      const matchingTransceiver = transceivers.find(
        (t) => !t.stopped && (t.sender?.track?.kind === track.kind || t.receiver?.track?.kind === track.kind)
      );
      if (matchingTransceiver?.sender) {
        if (matchingTransceiver.direction === 'recvonly' || matchingTransceiver.direction === 'inactive') {
          try {
            matchingTransceiver.direction = 'sendrecv';
          } catch {
            // Ignore if browser disallows changing direction in current state
          }
        }
        matchingTransceiver.sender.replaceTrack(track).catch(() => {});
      } else {
        try {
          pc.addTrack(track, stream);
        } catch {
          // Ignore if already attached
        }
      }
    }
  }, []);

  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    remotePeerIdRef.current = null;
    pendingIceRef.current = [];
    remoteStreamRef.current = null;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    setRemoteConnected(false);
    setAutoplayBlocked(false);
    setConnectionState('idle');
  }, []);

  const ensurePeerConnection = useCallback(
    (targetPeerId, { isOfferer = false, forceReset = false } = {}) => {
      if (
        !forceReset &&
        pcRef.current &&
        remotePeerIdRef.current === targetPeerId &&
        pcRef.current.connectionState !== 'failed' &&
        pcRef.current.connectionState !== 'closed'
      ) {
        return pcRef.current;
      }
      closePeerConnection();
      remotePeerIdRef.current = targetPeerId;
      setConnectionState('signaling');

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      pcRef.current = pc;

      // Only pre-create tracks/transceivers for the offerer. For the answerer,
      // wait until setRemoteDescription(offer) associates the remote m-lines.
      if (isOfferer) {
        const activeStream = screenStreamRef.current || localStreamRef.current;
        if (activeStream) {
          const audioTracks = activeStream.getAudioTracks();
          const videoTracks = activeStream.getVideoTracks();
          if (audioTracks.length > 0) {
            audioTracks.forEach((track) => pc.addTrack(track, activeStream));
          } else {
            pc.addTransceiver('audio', { direction: 'sendrecv' });
          }
          if (videoTracks.length > 0) {
            videoTracks.forEach((track) => pc.addTrack(track, activeStream));
          } else {
            pc.addTransceiver('video', { direction: 'sendrecv' });
          }
        } else {
          pc.addTransceiver('audio', { direction: 'sendrecv' });
          pc.addTransceiver('video', { direction: 'sendrecv' });
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && remotePeerIdRef.current && sendSignalRef.current) {
          sendSignalRef.current(
            'ice-candidate',
            remotePeerIdRef.current,
            event.candidate.toJSON ? event.candidate.toJSON() : event.candidate
          );
        }
      };

      pc.ontrack = (event) => {
        let stream = event.streams?.[0];
        if (!stream) {
          if (!remoteStreamRef.current) {
            remoteStreamRef.current = new MediaStream();
          }
          remoteStreamRef.current.addTrack(event.track);
          stream = remoteStreamRef.current;
        } else {
          remoteStreamRef.current = stream;
        }
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
          tryPlayRemoteVideo();
        }
        event.track.onunmute = () => {
          setRemoteConnected(true);
          setConnectionState('connected');
          tryPlayRemoteVideo();
        };
      };

      const handleStateChange = () => {
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        if (ice === 'connected' || ice === 'completed' || conn === 'connected') {
          setRemoteConnected(true);
          setConnectionState('connected');
          tryPlayRemoteVideo();
        } else if (ice === 'failed' || conn === 'failed') {
          setRemoteConnected(false);
          setConnectionState('failed');
        } else if (ice === 'closed' || conn === 'closed') {
          setRemoteConnected(false);
          setConnectionState('idle');
        } else if (ice === 'checking' || conn === 'connecting' || ice === 'disconnected') {
          setConnectionState('checking');
        }
      };

      pc.oniceconnectionstatechange = handleStateChange;
      pc.onconnectionstatechange = handleStateChange;

      return pc;
    },
    [closePeerConnection, tryPlayRemoteVideo]
  );

  const waitForIceConfig = useCallback(async () => {
    if (!iceReadyPromiseRef.current) return;
    await Promise.race([
      iceReadyPromiseRef.current,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
  }, []);

  const createOfferForPeer = useCallback(
    async (targetPeerId, { iceRestart = false, forceReset = false } = {}) => {
      if (!targetPeerId || !sendSignalRef.current) return;
      try {
        await waitForIceConfig();
        const pc = ensurePeerConnection(targetPeerId, { isOfferer: true, forceReset });
        if (!iceRestart && !forceReset && pc.signalingState === 'have-local-offer') {
          return;
        }
        setConnectionState('signaling');
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        await pc.setLocalDescription(offer);
        sendSignalRef.current('offer', targetPeerId, {
          type: pc.localDescription.type,
          sdp: pc.localDescription.sdp
        });
      } catch (err) {
        console.warn('[WebRTC offer]', err?.message);
      }
    },
    [ensurePeerConnection, waitForIceConfig]
  );

  const handleOffer = useCallback(
    async ({ senderSocketId, senderId, sdp }) => {
      const peerId = senderId || senderSocketId;
      if (!peerId || !sdp || !sendSignalRef.current) return;
      try {
        await waitForIceConfig();
        const pc = ensurePeerConnection(peerId, { isOfferer: false });
        setConnectionState('signaling');
        if (pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));

        // Bind local media tracks to the remote-negotiated transceivers without creating duplicates
        const activeStream = screenStreamRef.current || localStreamRef.current;
        const localByKind = {
          audio: activeStream?.getAudioTracks?.()[0] || null,
          video: activeStream?.getVideoTracks?.()[0] || null
        };
        for (const transceiver of pc.getTransceivers()) {
          if (transceiver.stopped) continue;
          const kind = transceiver.receiver?.track?.kind;
          if (kind === 'audio' || kind === 'video') {
            try {
              transceiver.direction = 'sendrecv';
            } catch {
              // Ignore if direction cannot be updated
            }
            if (localByKind[kind]) {
              await transceiver.sender.replaceTrack(localByKind[kind]).catch(() => {});
            }
          }
        }

        for (const candidate of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignalRef.current('answer', peerId, {
          type: pc.localDescription.type,
          sdp: pc.localDescription.sdp
        });
      } catch (err) {
        console.warn('[WebRTC answer]', err?.message);
      }
    },
    [ensurePeerConnection, waitForIceConfig]
  );

  const handleAnswer = useCallback(async ({ sdp }) => {
    if (!pcRef.current || !sdp) return;
    try {
      if (pcRef.current.signalingState !== 'have-local-offer') return;
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
      setConnectionState('checking');
      for (const candidate of pendingIceRef.current) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      pendingIceRef.current = [];
    } catch (err) {
      console.warn('[WebRTC setRemoteDescription]', err?.message);
    }
  }, []);

  const handleIceCandidate = useCallback(async ({ senderSocketId, senderId, candidate }) => {
    if (!candidate) return;
    const fromId = senderId || senderSocketId;
    if (fromId && remotePeerIdRef.current && fromId !== remotePeerIdRef.current) {
      return;
    }
    if (pcRef.current && pcRef.current.remoteDescription) {
      await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    } else {
      pendingIceRef.current.push(candidate);
    }
  }, []);

  // Acquire local media once on mount with strict unmount cancellation
  useEffect(() => {
    let cancelled = false;

    async function initMedia() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera/microphone API is unavailable in this browser.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        attachLocalPreview(stream);
        syncStreamToPeerConnection(stream);
        setMediaError('');
      } catch {
        if (!cancelled) {
          setVideoOn(false);
          setMicOn(false);
          setMediaError('Camera/mic permission denied. Joining in IDE-only mode.');
        }
      }
    }

    initMedia();

    return () => {
      cancelled = true;
      closePeerConnection();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    };
  }, [attachLocalPreview, closePeerConnection, syncStreamToPeerConnection]);

  const toggleMic = useCallback(() => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = next; });
    setMicOn(next);
    mediaToggleRef.current?.({ mic: next, video: videoOn });
  }, [micOn, videoOn]);

  const toggleVideo = useCallback(() => {
    const next = !videoOn;
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = next; });
    setVideoOn(next);
    mediaToggleRef.current?.({ mic: micOn, video: next });
  }, [micOn, videoOn]);

  const stopScreenShare = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setScreenSharing(false);
    const camTrack = localStreamRef.current?.getVideoTracks()[0];
    const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
    if (sender && camTrack) {
      sender.replaceTrack(camTrack).catch(() => {});
    }
    attachLocalPreview(localStreamRef.current);
  }, [attachLocalPreview]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharing) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) return;
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;
      setScreenSharing(true);

      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
      }
      attachLocalPreview(displayStream);
      screenTrack.onended = () => stopScreenShare();
    } catch {
      // User dismissed picker
    }
  }, [screenSharing, stopScreenShare, attachLocalPreview]);

  return {
    localVideoRef,
    remoteVideoRef,
    micOn,
    videoOn,
    screenSharing,
    mediaError,
    remoteConnected,
    connectionState,
    turnConfigured,
    autoplayBlocked,
    resumeRemotePlayback,
    toggleMic,
    toggleVideo,
    toggleScreenShare,
    createOfferForPeer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    closePeerConnection
  };
}
