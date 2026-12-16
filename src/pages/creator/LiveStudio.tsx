import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  Copy,
  Eye,
  Lock,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Square,
  SwitchCamera,
  Video,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  createLocalTracks,
  LocalAudioTrack,
  LocalTrack,
  LocalVideoTrack,
  Room,
  RoomEvent,
} from 'livekit-client';
import CreatorLayout from '../../components/CreatorLayout';
import LiveChatPanel from '../../components/LiveChatPanel';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import {
  createLiveStream,
  endLiveStream,
  getActiveStreamForCreator,
  requestLiveToken,
  updateLiveViewerCount,
  type LiveStream,
} from '../../lib/liveStream';
import { getStoredCreatorProfile } from '../../lib/db';

export default function LiveStudio() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [streamTitle, setStreamTitle] = useState('VIP Live Broadcast & Q&A');
  const [category, setCategory] = useState('VIP Lounge');
  const [accessType, setAccessType] = useState<'public' | 'subscribers_only'>('public');

  const [activeStream, setActiveStream] = useState<LiveStream | null>(null);
  const [resumableStream, setResumableStream] = useState<LiveStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [viewerCount, setViewerCount] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);

  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<Room | null>(null);
  const videoTrackRef = useRef<LocalVideoTrack | null>(null);
  const audioTrackRef = useRef<LocalAudioTrack | null>(null);

  const creatorProfile = user ? getStoredCreatorProfile(user.id) : null;
  const creatorName =
    creatorProfile?.name ||
    creatorProfile?.display_name ||
    user?.user_metadata?.name ||
    user?.user_metadata?.full_name ||
    'Creator';
  const creatorAvatar =
    creatorProfile?.avatar ||
    creatorProfile?.avatar_url ||
    user?.user_metadata?.avatar_url ||
    undefined;

  const stopLocalMedia = useCallback(() => {
    try {
      videoTrackRef.current?.detach();
      videoTrackRef.current?.stop();
    } catch {}
    try {
      audioTrackRef.current?.stop();
    } catch {}
    videoTrackRef.current = null;
    audioTrackRef.current = null;
    setMediaReady(false);
  }, []);

  const attachPreviewTrack = useCallback((track: LocalVideoTrack | null) => {
    if (!track || !videoRef.current) return;
    track.detach();
    track.attach(videoRef.current);
  }, []);

  const initCameraAndMic = useCallback(async (mode: 'user' | 'environment' = 'user'): Promise<LocalTrack[]> => {
    setMediaError(null);
    stopLocalMedia();

    const tracks = await createLocalTracks({
      audio: true,
      video: { facingMode: mode },
    });

    const vTrack = tracks.find((t): t is LocalVideoTrack => t.kind === 'video') || null;
    const aTrack = tracks.find((t): t is LocalAudioTrack => t.kind === 'audio') || null;

    videoTrackRef.current = vTrack;
    audioTrackRef.current = aTrack;
    setIsMicMuted(false);
    setIsCamOff(false);
    setMediaReady(Boolean(vTrack || aTrack));
    attachPreviewTrack(vTrack);

    return tracks;
  }, [attachPreviewTrack, stopLocalMedia]);

  // Attach local preview automatically & check for any unfinished broadcast
  useEffect(() => {
    let mounted = true;

    initCameraAndMic('user').catch((err: any) => {
      if (!mounted) return;
      setMediaError(err?.message || 'Camera and microphone permission is required to go live.');
    });

    if (user?.id) {
      getActiveStreamForCreator(user.id).then((existing) => {
        if (mounted && existing) setResumableStream(existing);
      });
    }

    return () => {
      mounted = false;
      try {
        roomRef.current?.disconnect();
      } catch {}
      roomRef.current = null;
      stopLocalMedia();
    };
  }, [initCameraAndMic, stopLocalMedia, user?.id]);

  // Keep local <video> attached whenever stage switches
  useEffect(() => {
    attachPreviewTrack(videoTrackRef.current);
  }, [activeStream?.id, attachPreviewTrack]);

  const connectHostToRoom = async (stream: LiveStream) => {
    let tracks: LocalTrack[] = [];
    if (videoTrackRef.current) tracks.push(videoTrackRef.current);
    if (audioTrackRef.current) tracks.push(audioTrackRef.current);
    if (tracks.length === 0) {
      tracks = await initCameraAndMic(facingMode);
    }

    const { token, serverUrl } = await requestLiveToken(stream.id, 'host', creatorName);
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;

    const syncParticipants = () => {
      const count = Math.max(1, room.remoteParticipants.size + 1);
      setViewerCount(count);
      updateLiveViewerCount(stream.id, count);
    };

    room.on(RoomEvent.ParticipantConnected, syncParticipants);
    room.on(RoomEvent.ParticipantDisconnected, syncParticipants);
    room.on(RoomEvent.Disconnected, () => {
      setViewerCount(1);
    });

    await room.connect(serverUrl, token);
    for (const track of tracks) {
      await room.localParticipant.publishTrack(track);
    }
    syncParticipants();
    setActiveStream(stream);
    setResumableStream(null);
  };

  const handleStartBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error('Please sign in as a creator to broadcast.');
      return;
    }

    try {
      setStarting(true);
      const stream = await createLiveStream({
        creatorId: user.id,
        creatorName,
        creatorAvatar,
        title: streamTitle.trim() || 'Live Broadcast',
        category,
        accessType,
      });

      await connectHostToRoom(stream);
      toast.success('You are LIVE! Subscribers have been notified.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to start broadcast');
    } finally {
      setStarting(false);
    }
  };

  const handleResumeBroadcast = async (stream: LiveStream) => {
    try {
      setStarting(true);
      await connectHostToRoom(stream);
      toast.success('Reconnected to your live broadcast!');
    } catch (err: any) {
      toast.error(err?.message || 'Could not resume previous stream');
    } finally {
      setStarting(false);
    }
  };

  const handleEndBroadcast = async () => {
    if (!activeStream) return;
    try {
      setEnding(true);
      try {
        roomRef.current?.disconnect();
      } catch {}
      roomRef.current = null;
      await endLiveStream(activeStream.id);
      setActiveStream(null);
      setViewerCount(1);
      toast.success('Broadcast ended.');
    } catch (err: any) {
      toast.error(err?.message || 'Error ending broadcast');
    } finally {
      setEnding(false);
    }
  };

  const toggleMic = async () => {
    const audio = audioTrackRef.current;
    if (!audio) return;
    if (isMicMuted) {
      await audio.unmute();
      setIsMicMuted(false);
    } else {
      await audio.mute();
      setIsMicMuted(true);
    }
  };

  const toggleCamera = async () => {
    const video = videoTrackRef.current;
    if (!video) return;
    if (isCamOff) {
      await video.unmute();
      setIsCamOff(false);
    } else {
      await video.mute();
      setIsCamOff(true);
    }
  };

  const flipCamera = async () => {
    const video = videoTrackRef.current;
    if (!video) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      await video.restartTrack({ facingMode: nextMode });
      setFacingMode(nextMode);
    } catch {
      toast.error('Camera flip is not supported on this device');
    }
  };

  const copyShareUrl = () => {
    if (!activeStream) return;
    const shareUrl = `${window.location.origin}/live/${activeStream.id}`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    toast.success('Live room link copied!');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <CreatorLayout>
      <div className="max-w-6xl mx-auto pb-16">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4 sm:mb-6">
          <button
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-2 min-h-[44px] pr-2 text-muted-foreground hover:text-foreground transition-colors text-sm font-medium cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Dashboard</span>
          </button>

          {activeStream ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-600/20 border border-red-500/40 text-red-600 dark:text-red-400 text-[11px] sm:text-xs font-black uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                Live Now
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card border border-border text-xs font-bold text-foreground">
                <Eye className="w-3.5 h-3.5 text-muted-foreground" /> {viewerCount}
              </span>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 text-[11px] sm:text-xs font-black uppercase tracking-wider">
              <Radio className="w-3.5 h-3.5 shrink-0" /> LiveKit Studio Ready
            </span>
          )}
        </div>

        {/* Resume banner if creator left an active stream open */}
        {!activeStream && resumableStream && (
          <div className="mb-6 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">
                Active stream detected: {resumableStream.title}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-200/80">
                Reconnect your camera to this live room or end it cleanly.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await endLiveStream(resumableStream.id);
                  setResumableStream(null);
                  toast.success('Previous stream marked ended.');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-bold text-foreground cursor-pointer"
              >
                End Previous
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={() => handleResumeBroadcast(resumableStream)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                Resume Stream
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          {/* Video Stage */}
          <div className="lg:col-span-2 space-y-3 sm:space-y-4">
            <div className="relative">
              <div className="relative aspect-[4/3] sm:aspect-video rounded-2xl sm:rounded-3xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
                    isCamOff ? 'opacity-0' : 'opacity-100'
                  }`}
                />

                {(!mediaReady || isCamOff) && (
                  <div
                    className={`absolute inset-0 flex flex-col items-center justify-center p-5 sm:p-6 text-center bg-zinc-950/90 ${
                      mediaReady ? 'sm:pb-20' : ''
                    }`}
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-3 text-zinc-400">
                      {mediaError ? <CameraOff className="w-6 h-6 sm:w-7 sm:h-7 text-red-400" /> : <Video className="w-6 h-6 sm:w-7 sm:h-7" />}
                    </div>
                    <p className="text-sm sm:text-base font-bold text-white mb-1">
                      {isCamOff ? 'Camera Paused' : mediaError ? 'Camera Access Needed' : 'Initializing Camera...'}
                    </p>
                    {mediaError && (
                      <>
                        <p className="text-xs text-zinc-400 max-w-xs sm:max-w-sm mb-4 leading-relaxed">
                          {mediaError}. Allow camera &amp; mic access in your browser settings, then tap retry.
                        </p>
                        <button
                          type="button"
                          onClick={() => initCameraAndMic(facingMode).catch((e) => setMediaError(e?.message))}
                          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-xs font-black cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Retry Camera & Mic
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Studio Controls Bar: high-contrast themed bar below preview on mobile, floating dark glass on desktop */}
              {(mediaReady || activeStream) && (
                <div className="mt-3 sm:mt-0 sm:absolute sm:bottom-4 sm:left-4 sm:right-4 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5 bg-card dark:bg-neutral-900 sm:bg-neutral-950/80 sm:backdrop-blur-md border border-border sm:border-white/15 rounded-2xl p-1.5 shadow-sm">
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={!mediaReady}
                      title={isMicMuted ? 'Unmute Mic' : 'Mute Mic'}
                      className={`w-11 h-11 flex items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-40 ${
                        isMicMuted
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-900 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white sm:bg-white/10 sm:hover:bg-white/20 sm:text-white'
                      }`}
                    >
                      {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={toggleCamera}
                      disabled={!mediaReady}
                      title={isCamOff ? 'Turn Camera On' : 'Turn Camera Off'}
                      className={`w-11 h-11 flex items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-40 ${
                        isCamOff
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-900 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white sm:bg-white/10 sm:hover:bg-white/20 sm:text-white'
                      }`}
                    >
                      {isCamOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={flipCamera}
                      disabled={!mediaReady}
                      title="Flip Camera"
                      className="w-11 h-11 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white sm:bg-white/10 sm:hover:bg-white/20 sm:text-white transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <SwitchCamera className="w-4 h-4" />
                    </button>
                  </div>

                  {activeStream && (
                    <div className="flex flex-1 sm:flex-initial items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={copyShareUrl}
                        className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-card hover:bg-muted text-foreground dark:bg-neutral-900 dark:text-white sm:bg-neutral-950/80 sm:hover:bg-neutral-900 sm:text-white border border-border sm:border-white/15 text-xs font-bold flex items-center justify-center gap-1.5 sm:backdrop-blur-md cursor-pointer shadow-sm"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500 sm:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink ? 'Copied' : 'Share Link'}
                      </button>

                      <button
                        type="button"
                        disabled={ending}
                        onClick={handleEndBroadcast}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-red-600/30 cursor-pointer disabled:opacity-50"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        {ending ? 'Ending...' : 'End Broadcast'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeStream && (
              <div className="p-4 rounded-2xl bg-card border border-border flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-foreground">{activeStream.title}</h2>
                  <p className="text-xs text-muted-foreground">
                    {activeStream.category} ·{' '}
                    {activeStream.accessType === 'subscribers_only' ? 'Subscribers Only' : 'Public Stream'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/live/${activeStream.id}`)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 border border-border text-xs font-bold text-foreground cursor-pointer"
                >
                  Open Viewer Page
                </button>
              </div>
            )}
          </div>

          {/* Right Panel: Broadcast Form OR Live Chat */}
          <div>
            {activeStream ? (
              <LiveChatPanel
                streamId={activeStream.id}
                isHost
                currentUser={
                  user
                    ? {
                        id: user.id,
                        name: creatorName,
                        avatar: creatorAvatar,
                      }
                    : null
                }
              />
            ) : (
              <form
                onSubmit={handleStartBroadcast}
                className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl bg-[#111216] border border-white/10 space-y-4"
              >
                <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                  <div className="w-10 h-10 rounded-xl bg-red-600/20 text-red-500 border border-red-500/30 flex items-center justify-center">
                    <Radio className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="text-lg font-black text-white">Broadcast Setup</h1>
                    <p className="text-xs text-zinc-400">Preview video, configure audience & go live.</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                    Broadcast Title
                  </label>
                  <input
                    type="text"
                    required
                    value={streamTitle}
                    onChange={(e) => setStreamTitle(e.target.value)}
                    placeholder="e.g. Late Night VIP Lounge & Q&A"
                    className="w-full px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white text-sm focus:outline-none focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white text-sm focus:outline-none focus:border-red-500"
                  >
                    <option value="VIP Lounge">VIP Lounge</option>
                    <option value="Exclusive Q&A">Exclusive Q&A</option>
                    <option value="Casual Hangout">Casual Hangout</option>
                    <option value="Music & Dance">Music & Dance</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                    Audience Access
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAccessType('public')}
                      className={`min-h-[44px] py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                        accessType === 'public'
                          ? 'bg-red-600/20 border-red-500 text-red-600 dark:text-white'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      Public Fans
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccessType('subscribers_only')}
                      className={`min-h-[44px] py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        accessType === 'subscribers_only'
                          ? 'bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" /> Subscribers
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={starting || Boolean(mediaError)}
                  className="w-full min-h-[48px] py-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-red-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  <Radio className="w-4 h-4" />
                  {starting ? 'Connecting LiveKit...' : 'Go Live Now'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </CreatorLayout>
  );
}
