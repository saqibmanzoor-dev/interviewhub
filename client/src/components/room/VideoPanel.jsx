import React from 'react';
import { Mic, MicOff, Monitor, MonitorOff, Video, VideoOff } from 'lucide-react';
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
  onToggleMic,
  onToggleVideo,
  onToggleScreenShare
}) {
  const remoteStatusText =
    peerCount === 0
      ? 'Waiting for peer to join…'
      : connectionState === 'failed'
        ? 'Video connection failed — retrying…'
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
            <div className="absolute inset-0 flex items-center justify-center px-2 text-center text-[11px] text-zinc-500">
              {remoteStatusText}
            </div>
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
