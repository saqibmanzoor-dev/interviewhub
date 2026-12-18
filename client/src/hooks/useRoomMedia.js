import { useCallback, useEffect, useRef, useState } from 'react';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

/**
 * Single clean WebRTC + local media hook signaled exclusively through Socket.IO.
 * Guarantees proper track cleanup on unmount and prevents camera/screen-share leaks.
 */
export function useRoomMedia({ socketRef }) {
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [remoteConnected, setRemoteConnected] = useState(false);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pcRef = useRef(null);
  const remoteSocketIdRef = useRef(null);
  const pendingIceRef = useRef([]);

  const attachLocalPreview = useCallback((stream) => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream || null;
    }
  }, []);

  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    remoteSocketIdRef.current = null;
    pendingIceRef.current = [];
    remoteStreamRef.current = null;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    setRemoteConnected(false);
  }, []);

  const ensurePeerConnection = useCallback(
    (targetSocketId) => {
      if (pcRef.current && remoteSocketIdRef.current === targetSocketId) {
        return pcRef.current;
      }
      closePeerConnection();
      remoteSocketIdRef.current = targetSocketId;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      const activeStream = screenStreamRef.current || localStreamRef.current;
      if (activeStream) {
        activeStream.getTracks().forEach((track) => {
          pc.addTrack(track, activeStream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current && remoteSocketIdRef.current) {
          socketRef.current.emit('webrtc:ice-candidate', {
            targetSocketId: remoteSocketIdRef.current,
            candidate: event.candidate
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams?.[0] || new MediaStream([event.track]);
        remoteStreamRef.current = stream;
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
        }
        setRemoteConnected(true);
      };

      pc.oniceconnectionstatechange = () => {
        if (['disconnected', 'failed', 'closed'].includes(pc.iceConnectionState)) {
          setRemoteConnected(false);
        }
      };

      return pc;
    },
    [closePeerConnection, socketRef]
  );

  const createOfferForPeer = useCallback(
    async (targetSocketId) => {
      if (!targetSocketId || !socketRef.current) return;
      try {
        const pc = ensurePeerConnection(targetSocketId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketRef.current.emit('webrtc:offer', {
          targetSocketId,
          sdp: pc.localDescription
        });
      } catch (err) {
        console.warn('[WebRTC offer]', err?.message);
      }
    },
    [ensurePeerConnection, socketRef]
  );

  const handleOffer = useCallback(
    async ({ senderSocketId, sdp }) => {
      if (!senderSocketId || !sdp || !socketRef.current) return;
      try {
        const pc = ensurePeerConnection(senderSocketId);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const candidate of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socketRef.current.emit('webrtc:answer', {
          targetSocketId: senderSocketId,
          sdp: pc.localDescription
        });
      } catch (err) {
        console.warn('[WebRTC answer]', err?.message);
      }
    },
    [ensurePeerConnection, socketRef]
  );

  const handleAnswer = useCallback(async ({ sdp }) => {
    if (!pcRef.current || !sdp) return;
    try {
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const candidate of pendingIceRef.current) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      pendingIceRef.current = [];
    } catch (err) {
      console.warn('[WebRTC setRemoteDescription]', err?.message);
    }
  }, []);

  const handleIceCandidate = useCallback(async ({ candidate }) => {
    if (!candidate) return;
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
  }, [attachLocalPreview, closePeerConnection]);

  const toggleMic = useCallback(() => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = next; });
    setMicOn(next);
    socketRef.current?.emit('media:toggle', { mic: next, video: videoOn });
  }, [micOn, videoOn, socketRef]);

  const toggleVideo = useCallback(() => {
    const next = !videoOn;
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = next; });
    setVideoOn(next);
    socketRef.current?.emit('media:toggle', { mic: micOn, video: next });
  }, [micOn, videoOn, socketRef]);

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
