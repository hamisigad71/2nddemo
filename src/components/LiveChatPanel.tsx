import { useEffect, useRef, useState } from 'react';
import { Send, Coins, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  getStreamMessages,
  sendStreamMessage,
  subscribeToLiveMessages,
  type LiveMessage,
} from '../lib/liveStream';
import { resolveUserAvatar } from '../lib/avatar';
import { toast } from '../context/ToastContext';

interface LiveChatPanelProps {
  streamId: string;
  currentUser: {
    id: string;
    name: string;
    avatar?: string;
  } | null;
  isHost?: boolean;
  onOpenTip?: () => void;
  disabled?: boolean;
}

export default function LiveChatPanel({
  streamId,
  currentUser,
  isHost = false,
  onOpenTip,
  disabled = false,
}: LiveChatPanelProps) {
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setMessages([]);

    getStreamMessages(streamId).then((initial) => {
      if (active) setMessages(initial);
    });

    const unsubscribe = subscribeToLiveMessages(streamId, (incoming) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev.slice(-99), incoming];
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [streamId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !inputText.trim() || sending || disabled) return;

    try {
      setSending(true);
      const saved = await sendStreamMessage({
        streamId,
        userId: currentUser.id,
        userName: currentUser.name,
        userAvatar: currentUser.avatar,
        text: inputText,
      });
      setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      setInputText('');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to send chat message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#111216] border border-white/10 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-black/30">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-red-500" />
          <span className="text-xs font-black uppercase tracking-wider text-white">Live Chat</span>
        </div>
        <span className="text-[11px] font-semibold text-zinc-400">
          {messages.length} {messages.length === 1 ? 'message' : 'messages'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 min-h-[260px] max-h-[460px]">
        {messages.length === 0 ? (
          <div className="text-center py-10 px-4">
            <p className="text-xs text-zinc-400">
              {isHost
                ? 'Your live room chat will appear here as viewers join.'
                : 'Say hello to the creator! Keep chat respectful.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.isTip
                  ? 'p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-start gap-2.5'
                  : 'flex items-start gap-2.5 px-1.5 py-1'
              }
            >
              <img
                src={resolveUserAvatar(msg.userAvatar, msg.userName)}
                alt={msg.userName}
                className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/10 mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-white truncate">{msg.userName}</span>
                  {msg.isTip && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[10px] font-black uppercase">
                      <Coins className="w-2.5 h-2.5" /> KES {Number(msg.tipAmount || 0).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className={`text-xs break-words leading-relaxed ${msg.isTip ? 'text-amber-100 font-medium' : 'text-zinc-300'}`}>
                  {msg.text}
                </p>
              </div>
            </div>
          ))
        )}
        <div ref={scrollEndRef} />
      </div>

      <div className="p-3 border-t border-white/10 bg-black/40">
        {currentUser ? (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              disabled={disabled || sending}
              maxLength={280}
              placeholder={disabled ? 'Stream ended' : 'Write a message...'}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
            {!isHost && onOpenTip && (
              <button
                type="button"
                onClick={onOpenTip}
                disabled={disabled}
                title="Send M-Pesa Tip"
                className="px-3 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs flex items-center gap-1 shrink-0 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Coins className="w-3.5 h-3.5" /> Tip
              </button>
            )}
            <button
              type="submit"
              disabled={disabled || sending || !inputText.trim()}
              aria-label="Send message"
              className="p-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white shrink-0 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
            <span>Sign in to join the live chat</span>
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-lg bg-white text-black font-bold text-xs hover:bg-zinc-200 transition-colors"
            >
              Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
