import React from 'react';
import { Mic, MicOff, Monitor, MonitorOff, RefreshCw, Video, VideoOff, Volume2 } from 'lucide-react';
import { Button } from '../ui';

export default function VideoPanel({
  localVideoRef,
  remoteVideoRef,
  micOn,
  videoOn,
  screenSharing,
  mediaError,
  remoteConnected,
  connectionState = 'idle',
  peerCount = 0,
  turnConfigured = false,
  autoplayBlocked = false,
  onResumePlayback,
  onRetryVideo,
  onToggleMic,
  onToggleVideo,
  onToggleScreenShare
}) {
  const remoteStatusText =
    peerCount === 0
      ? 'Waiting for peer to join…'
      : connectionState === 'failed'
        ? turnConfigured
          ? 'Video connection failed'
          : 'Network blocked — TURN relay needed'
        : connectionState === 'signaling'
          ? 'Peer joined — exchanging handshake…'
          : 'Peer joined — connecting video…';

  return (
    <div className="border-b border-zinc-800 bg-[#0b0b0d] p-3 space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        {/* Remote Video */}
        <div className="relative aspect-video overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="h-full w-full object-cover"
          />
          {!remoteConnected && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-2 text-center text-[11px] text-zinc-400">
              <span>{remoteStatusText}</span>
              {peerCount > 0 && onRetryVideo && (
                <button
                  type="button"
                  onClick={onRetryVideo}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900/90 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800"
                >
                  <RefreshCw className="h-2.5 w-2.5" />
                  Retry
                </button>
              )}
            </div>
          )}
          {remoteConnected && autoplayBlocked && onResumePlayback && (
            <button
              type="button"
              onClick={onResumePlayback}
              className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/60 text-[11px] font-medium text-zinc-100"
            >
              <Volume2 className="h-3.5 w-3.5" />
              Tap for audio/video
            </button>
          )}
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-300">
            Peer
          </span>
        </div>

        {/* Local Video */}
        <div className="relative aspect-video overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />
          {!videoOn && !screenSharing && (
            <div className="absolute inset-0 flex items-center justify-center text-[11px] text-zinc-500">
              Camera off
            </div>
          )}
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-300">
            {screenSharing ? 'Screen' : 'You'}
          </span>
        </div>
      </div>

      {mediaError && <p className="text-[11px] text-amber-400">{mediaError}</p>}

      <div className="flex items-center justify-center gap-1.5">
        <Button
          variant={micOn ? 'secondary' : 'danger'}
          size="xs"
          onClick={onToggleMic}
          title={micOn ? 'Mute microphone' : 'Unmute microphone'}
        >
          {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
          {micOn ? 'Mic' : 'Muted'}
        </Button>
        <Button
          variant={videoOn ? 'secondary' : 'danger'}
          size="xs"
          onClick={onToggleVideo}
          title={videoOn ? 'Turn camera off' : 'Turn camera on'}
        >
          {videoOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
          {videoOn ? 'Cam' : 'Off'}
        </Button>
        <Button
          variant={screenSharing ? 'primary' : 'secondary'}
          size="xs"
          onClick={onToggleScreenShare}
          title={screenSharing ? 'Stop sharing' : 'Share screen'}
        >
          {screenSharing ? <MonitorOff className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
          {screenSharing ? 'Stop' : 'Share'}
        </Button>
      </div>
    </div>
  );
}
