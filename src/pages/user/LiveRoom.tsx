import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Coins,
  Compass,
  Eye,
  Heart,
  Loader2,
  Lock,
  Radio,
  Share2,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RemoteTrack, Room, RoomEvent, Track } from 'livekit-client';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import LiveChatPanel from '../../components/LiveChatPanel';
import TipModal from '../../components/TipModal';
import SubscribeModal from '../../components/SubscribeModal';
import {
  getLiveStream,
  LiveTokenError,
  requestLiveToken,
  sendStreamMessage,
  type LiveStream,
} from '../../lib/liveStream';
import { checkUserSubscription, getCreatorProfile } from '../../lib/db';
import { resolveUserAvatar } from '../../lib/avatar';
import { supabase } from '../../lib/supabase';

type RoomPhase = 'loading' | 'live' | 'paywall' | 'ended' | 'not_found' | 'error';

export default function LiveRoom() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [phase, setPhase] = useState<RoomPhase>('loading');
  const [stream, setStream] = useState<LiveStream | null>(null);
  const [creatorPrice, setCreatorPrice] = useState<number>(500);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [viewerCount, setViewerCount] = useState<number>(1);
  const [hasVideoTrack, setHasVideoTrack] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [hearts, setHearts] = useState<number[]>([]);

  const [showTipModal, setShowTipModal] = useState(false);
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const roomRef = useRef<Room | null>(null);
  const remoteVideoTrackRef = useRef<RemoteTrack | null>(null);
  const remoteAudioTrackRef = useRef<RemoteTrack | null>(null);

  const viewerName =
    user?.user_metadata?.name ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Guest';

  const cleanupRoom = useCallback(() => {
    try {
      remoteVideoTrackRef.current?.detach();
      remoteAudioTrackRef.current?.detach();
      roomRef.current?.disconnect();
    } catch {}
    remoteVideoTrackRef.current = null;
    remoteAudioTrackRef.current = null;
    roomRef.current = null;
  }, []);

  const connectViewer = useCallback(async (targetStream: LiveStream) => {
    cleanupRoom();

    if (targetStream.status === 'ended') {
      setPhase('ended');
      return;
    }

    if (targetStream.accessType === 'subscribers_only' && user?.id !== targetStream.creatorId) {
      const sub = user ? await checkUserSubscription(user.id, targetStream.creatorId) : null;
      if (!sub) {
        const profile = (await getCreatorProfile(targetStream.creatorId).catch(() => null)) as any;
        const resolvedPrice = Number(profile?.price || profile?.subscription_price || profile?.price_hr || 0);
        if (resolvedPrice > 0) setCreatorPrice(resolvedPrice);
        setPhase('paywall');
        return;
      }
    }

    try {
      const { token, serverUrl } = await requestLiveToken(targetStream.id, 'viewer', viewerName);
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const syncCount = () => {
        setViewerCount(Math.max(1, room.numParticipants));
      };

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Video) {
          remoteVideoTrackRef.current?.detach();
          remoteVideoTrackRef.current = track;
          if (videoRef.current) {
            track.attach(videoRef.current);
          }
          setHasVideoTrack(true);
        } else if (track.kind === Track.Kind.Audio) {
          remoteAudioTrackRef.current?.detach();
          remoteAudioTrackRef.current = track;
          if (audioRef.current) {
            track.attach(audioRef.current);
          }
          setAudioBlocked(!room.canPlaybackAudio);
        }
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach();
        if (track.kind === Track.Kind.Video) {
          remoteVideoTrackRef.current = null;
          setHasVideoTrack(false);
        }
      });

      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        setAudioBlocked(!room.canPlaybackAudio);
      });

      room.on(RoomEvent.ParticipantConnected, syncCount);
      room.on(RoomEvent.ParticipantDisconnected, syncCount);
      room.on(RoomEvent.Disconnected, () => {
        setHasVideoTrack(false);
      });

      setPhase('live');
      await room.connect(serverUrl, token);
      syncCount();
      setAudioBlocked(!room.canPlaybackAudio);
    } catch (err: any) {
      if (err instanceof LiveTokenError) {
        if (err.status === 410) {
          setPhase('ended');
          return;
        }
        if (err.status === 401 || err.status === 403) {
          setPhase('paywall');
          return;
        }
      }
      setErrorMessage(err?.message || 'Unable to join live stream');
      setPhase('error');
    }
  }, [cleanupRoom, user, viewerName]);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!id) {
        setPhase('not_found');
        return;
      }

      setPhase('loading');
      const found = await getLiveStream(id);
      if (!active) return;

      if (!found) {
        setPhase('not_found');
        return;
      }

      setStream(found);
      setViewerCount(found.viewerCount);
      await connectViewer(found);
    }

    load();

    // Watch for host ending stream in Supabase Realtime
    const channel = id
      ? supabase
          .channel(`live_stream_status:${id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'live_streams',
              filter: `id=eq.${id}`,
            },
            (payload) => {
              const updated: any = payload.new;
              if (updated?.status === 'ended') {
                cleanupRoom();
                setPhase('ended');
              } else if (typeof updated?.viewer_count === 'number') {
                setViewerCount((prev) => Math.max(prev, updated.viewer_count));
              }
            }
          )
          .subscribe()
      : null;

    return () => {
      active = false;
      cleanupRoom();
      if (channel) supabase.removeChannel(channel);
    };
  }, [cleanupRoom, connectViewer, id]);

  // Ensure video element receives attached track after phase transitions to 'live'
  useEffect(() => {
    if (phase === 'live' && videoRef.current && remoteVideoTrackRef.current) {
      remoteVideoTrackRef.current.attach(videoRef.current);
    }
    if (phase === 'live' && audioRef.current && remoteAudioTrackRef.current) {
      remoteAudioTrackRef.current.attach(audioRef.current);
    }
  }, [phase]);

  const handleToggleAudio = async () => {
    const room = roomRef.current;
    if (audioBlocked && room) {
      try {
        await room.startAudio();
        setAudioBlocked(!room.canPlaybackAudio);
        setIsMuted(false);
        return;
      } catch {}
    }

    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
  };

  const sendHeart = () => {
    const token = Date.now() + Math.random();
    setHearts((prev) => [...prev.slice(-10), token]);
    setTimeout(() => {
      setHearts((prev) => prev.filter((item) => item !== token));
    }, 1200);
  };

  const copyRoomLink = () => {
    navigator.clipboard.writeText(window.location.href);
    toast.success('Stream link copied!');
  };

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-white flex flex-col">
      <header className="border-b border-white/10 bg-black/60 backdrop-blur-xl sticky top-0 z-30 px-4 sm:px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white transition-colors cursor-pointer"
              title="Go Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <Link to="/" className="text-lg sm:text-xl font-black tracking-tight text-white">
              The Gents Dollhouse<span className="text-red-500">.</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            {stream && user?.id === stream.creatorId && (
              <Link
                to="/creator/live"
                className="px-3.5 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-xs font-bold text-red-300 transition-colors"
              >
                Open Broadcast Studio
              </Link>
            )}
            <Link
              to="/discover"
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-300 hover:text-white transition-colors flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-red-500" />
              <span>Discover</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
        {phase === 'loading' && (
          <div className="py-24 flex flex-col items-center justify-center text-zinc-400">
            <Loader2 className="w-8 h-8 animate-spin text-red-500 mb-3" />
            <p className="text-sm font-medium">Connecting to live broadcast...</p>
          </div>
        )}

        {(phase === 'not_found' || phase === 'ended' || phase === 'error') && (
          <div className="max-w-lg mx-auto my-16 p-8 rounded-3xl bg-[#111216] border border-white/10 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-4 text-red-400">
              <VideoOff className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-black mb-2">
              {phase === 'not_found'
                ? 'Stream Not Found'
                : phase === 'ended'
                ? 'Broadcast Ended'
                : 'Unable to Join Stream'}
            </h1>
            <p className="text-sm text-zinc-400 mb-6">
              {phase === 'not_found'
                ? 'This live room link does not match an active or recorded stream.'
                : phase === 'ended'
                ? `${stream?.creatorName || 'This creator'} has wrapped up this live session.`
                : errorMessage}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {stream && (
                <Link
                  to={`/creator/${stream.creatorId}`}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-black uppercase tracking-wider text-white"
                >
                  View Creator Profile
                </Link>
              )}
              <Link
                to="/discover"
                className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-200"
              >
                Explore Creators
              </Link>
            </div>
          </div>
        )}

        {phase === 'paywall' && stream && (
          <div className="max-w-lg mx-auto my-12 p-8 rounded-3xl bg-[#111216] border border-amber-500/30 text-center shadow-2xl">
            <img
              src={resolveUserAvatar(stream.creatorAvatar, stream.creatorName)}
              alt={stream.creatorName}
              className="w-20 h-20 rounded-full object-cover mx-auto mb-4 border-2 border-amber-400"
            />
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-black uppercase tracking-wider mb-3">
              <Lock className="w-3.5 h-3.5" /> Subscribers-Only Live
            </span>
            <h1 className="text-2xl font-black text-white mb-2">{stream.title}</h1>
            <p className="text-sm text-zinc-400 mb-6">
              Subscribe to {stream.creatorName} to watch this live broadcast and join the VIP room chat.
            </p>

            {user ? (
              <button
                onClick={() => setShowSubscribeModal(true)}
                className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider cursor-pointer"
              >
                Subscribe for KES {creatorPrice.toLocaleString()}
              </button>
            ) : (
              <Link
                to="/login"
                className="block w-full py-3.5 rounded-xl bg-white hover:bg-zinc-200 text-black font-black text-xs uppercase tracking-wider"
              >
                Sign In to Subscribe & Watch
              </Link>
            )}
          </div>
        )}

        {phase === 'live' && stream && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Video Stage + Info */}
            <div className="lg:col-span-2 space-y-4">
              <div className="relative aspect-video rounded-3xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />
                <audio ref={audioRef} autoPlay />

                {!hasVideoTrack && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/85 text-center p-6">
                    <Radio className="w-10 h-10 text-red-500 animate-pulse mb-3" />
                    <p className="text-sm font-bold text-white">Waiting for {stream.creatorName}&apos;s video feed...</p>
                    <p className="text-xs text-zinc-400 mt-1">Video will appear automatically when broadcast frames arrive.</p>
                  </div>
                )}

                {/* Top Stream Overlay */}
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="flex items-center gap-2 pointer-events-auto">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-600 text-white text-[11px] font-black uppercase tracking-wider shadow-lg">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" /> LIVE
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-xs font-bold text-white">
                      <Eye className="w-3.5 h-3.5 text-zinc-300" /> {viewerCount}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleAudio}
                    className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold backdrop-blur-md border transition-colors cursor-pointer ${
                      audioBlocked || isMuted
                        ? 'bg-amber-500 text-black border-amber-400'
                        : 'bg-black/70 text-white border-white/15 hover:bg-black'
                    }`}
                  >
                    {audioBlocked ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" /> Tap to Unmute
                      </>
                    ) : isMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" /> Muted
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" /> Audio On
                      </>
                    )}
                  </button>
                </div>

                {/* Floating Hearts */}
                <div className="absolute bottom-20 right-6 flex flex-col gap-1 pointer-events-none">
                  {hearts.map((h) => (
                    <Heart key={h} className="w-6 h-6 text-rose-500 fill-rose-500 animate-bounce" />
                  ))}
                </div>
              </div>

              {/* Creator Bar & Actions */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#111216] border border-white/10 flex flex-wrap items-center justify-between gap-4">
                <Link to={`/creator/${stream.creatorId}`} className="flex items-center gap-3 min-w-0">
                  <img
                    src={resolveUserAvatar(stream.creatorAvatar, stream.creatorName)}
                    alt={stream.creatorName}
                    className="w-12 h-12 rounded-full object-cover border-2 border-red-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <h1 className="text-base sm:text-lg font-black text-white truncate">{stream.title}</h1>
                    <p className="text-xs text-zinc-400 truncate">
                      {stream.creatorName} · {stream.category || 'Live'}
                    </p>
                  </div>
                </Link>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={sendHeart}
                    className="p-2.5 rounded-xl bg-white/5 hover:bg-rose-500/20 border border-white/10 text-rose-400 cursor-pointer transition-colors"
                    title="Send Heart"
                  >
                    <Heart className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={copyRoomLink}
                    className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 cursor-pointer transition-colors"
                    title="Share Stream"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  {user?.id !== stream.creatorId && (
                    <button
                      type="button"
                      onClick={() => setShowTipModal(true)}
                      className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Coins className="w-4 h-4" /> Send Tip
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Live Chat Column */}
            <div className="min-h-[380px]">
              <LiveChatPanel
                streamId={stream.id}
                isHost={user?.id === stream.creatorId}
                onOpenTip={() => setShowTipModal(true)}
                currentUser={
                  user
                    ? {
                        id: user.id,
                        name: viewerName,
                        avatar: user.user_metadata?.avatar_url || user.user_metadata?.picture,
                      }
                    : null
                }
              />
            </div>
          </div>
        )}
      </main>

      {stream && (
        <>
          <TipModal
            isOpen={showTipModal}
            onClose={() => setShowTipModal(false)}
            creatorId={stream.creatorId}
            creatorName={stream.creatorName}
            onSuccess={(amount) => {
              if (!user) return;
              sendStreamMessage({
                streamId: stream.id,
                userId: user.id,
                userName: viewerName,
                userAvatar: user.user_metadata?.avatar_url,
                text: `Tipped KES ${amount.toLocaleString()} via M-Pesa!`,
                isTip: true,
                tipAmount: amount,
              }).catch(() => {});
            }}
          />

          <SubscribeModal
            isOpen={showSubscribeModal}
            onClose={() => setShowSubscribeModal(false)}
            creatorName={stream.creatorName}
            creatorId={stream.creatorId}
            creatorAvatar={stream.creatorAvatar}
            price={creatorPrice}
            onSuccess={() => {
              setShowSubscribeModal(false);
              connectViewer(stream);
            }}
          />
        </>
      )}
    </div>
  );
}
