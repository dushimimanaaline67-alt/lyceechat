import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Image as ImageIcon,
  Info,
  MessageSquareText,
  Reply,
  RotateCcw,
  Search,
  Send,
  Smile,
  Sticker,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { getStickerById, StickerGraphic, StickerPicker, type StickerDef } from './StickerPicker';
import { compressImage, formatLastSeen, QUICK_EMOJIS } from '../utils/media';
import { loadDraft, saveDraft } from '../lib/offlineChatCache';
import type { ChatMessage, Mailbox, UserProfile } from '../types';

function MessageStatusTick({
  message,
  surface = 'blue',
}: {
  message: ChatMessage;
  surface?: 'blue' | 'sticker' | 'list';
}) {
  if (message.deliveryFailed) {
    return (
      <AlertCircle
        className={`w-3.5 h-3.5 shrink-0 ${
          surface === 'list' ? 'text-red-500' : 'text-red-200'
        }`}
        aria-label="Failed to send"
      />
    );
  }
  if (message.deliveryPending) {
    return (
      <Clock
        className={`w-3 h-3 shrink-0 ${
          surface === 'list' ? 'text-slate-400' : 'text-white/75'
        }`}
        aria-label="Sending"
      />
    );
  }
  if (message.seen) {
    return (
      <CheckCheck
        className={`w-3.5 h-3.5 shrink-0 ${
          surface === 'blue'
            ? 'text-[#4ADE80] drop-shadow-[0_0_2px_rgba(0,0,0,0.45)]'
            : surface === 'sticker'
              ? 'text-[#4ADE80]'
              : 'text-[#22C55E]'
        }`}
        strokeWidth={2.75}
        aria-label="Read"
      />
    );
  }
  if (message.delivered) {
    return (
      <CheckCheck
        className={`w-3.5 h-3.5 shrink-0 ${
          surface === 'list' ? 'text-slate-400 dark:text-slate-300' : 'text-white'
        }`}
        strokeWidth={2.5}
        aria-label="Delivered"
      />
    );
  }
  return (
    <Check
      className={`w-3.5 h-3.5 shrink-0 ${
        surface === 'list' ? 'text-slate-400 dark:text-slate-300' : 'text-white'
      }`}
      strokeWidth={2.5}
      aria-label="Sent"
    />
  );
}

export function MessagesView({
  currentUserId,
  users,
  mailbox,
  onlineUserIds,
  typingUserIds,
  activePeerId,
  onSelectPeer,
  onSendMessage,
  onRetryMessage,
  onDeleteMessage,
  onTyping,
  onToggleFollow,
  onOpenProfile,
  onOpenLightbox,
  onToast,
  hasMoreOlder = false,
  loadingOlder = false,
  onLoadOlder,
}: {
  currentUserId: string;
  users: Record<string, UserProfile>;
  mailbox: Mailbox;
  onlineUserIds: string[];
  typingUserIds: string[];
  activePeerId: string | null;
  onSelectPeer: (peerId: string | null) => void;
  onSendMessage: (payload: {
    receiverId: string;
    text: string;
    image?: string | null;
    sticker?: string | null;
    replyTo?: string | null;
  }) => Promise<void>;
  onRetryMessage?: (messageId: string) => Promise<void>;
  onDeleteMessage: (peerId: string, messageId: string) => Promise<void>;
  onTyping: (peerId: string, isTyping: boolean) => void;
  onToggleFollow: (targetId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenLightbox: (src: string) => void;
  onToast: (msg: string) => void;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [trayMode, setTrayMode] = useState<'none' | 'emoji' | 'sticker'>('none');
  const [showInfo, setShowInfo] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [sending, setSending] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState<{ id: string; x: number } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const swipeRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    active: boolean;
    triggered: boolean;
  } | null>(null);

  function focusComposer() {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }

  function triggerReply(msg: ChatMessage) {
    setReplyTarget(msg);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(15);
      } catch {
        // Ignore unsupported vibration
      }
    }
    focusComposer();
    window.setTimeout(focusComposer, 40);
  }

  function handleMsgTouchStart(e: React.TouchEvent, msg: ChatMessage) {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeRef.current = {
      id: msg.id,
      startX: t.clientX,
      startY: t.clientY,
      active: false,
      triggered: false,
    };
  }

  function handleMsgTouchMove(e: React.TouchEvent, msg: ChatMessage) {
    const s = swipeRef.current;
    if (!s || s.id !== msg.id || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;
    if (!s.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        swipeRef.current = null;
        setSwipeOffset(null);
        return;
      }
      if (dx > 10 && dx > Math.abs(dy) * 1.2) {
        s.active = true;
      } else {
        return;
      }
    }
    const offset = Math.max(0, Math.min(72, dx * 0.85));
    if (offset >= 48 && !s.triggered) {
      s.triggered = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore
        }
      }
    }
    setSwipeOffset({ id: msg.id, x: offset });
  }

  function handleMsgTouchEnd(msg: ChatMessage) {
    const s = swipeRef.current;
    const shouldReply = Boolean(s && s.id === msg.id && s.triggered);
    swipeRef.current = null;
    setSwipeOffset(null);
    if (shouldReply) {
      triggerReply(msg);
    }
  }

  function handleMsgTouchCancel() {
    swipeRef.current = null;
    setSwipeOffset(null);
  }

  // Restore saved draft whenever user switches or reopens a conversation
  useEffect(() => {
    if (!activePeerId) {
      setDraft('');
      return;
    }
    setDraft(loadDraft(currentUserId, activePeerId));
  }, [activePeerId, currentUserId]);

  const otherUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.values(users)
      .filter((u) => u.id !== currentUserId)
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aMsgs = mailbox.chats[a.id]?.messages || [];
        const bMsgs = mailbox.chats[b.id]?.messages || [];
        const aLast = aMsgs[aMsgs.length - 1]?.createdAt || 0;
        const bLast = bMsgs[bMsgs.length - 1]?.createdAt || 0;
        if (bLast !== aLast) return bLast - aLast;
        const aOnline = onlineUserIds.includes(a.id) ? 1 : 0;
        const bOnline = onlineUserIds.includes(b.id) ? 1 : 0;
        return bOnline - aOnline;
      });
  }, [users, currentUserId, search, mailbox.chats, onlineUserIds]);

  const activePeer = activePeerId ? users[activePeerId] : null;
  const activeMessages = activePeerId
    ? mailbox.chats[activePeerId]?.messages || []
    : [];
  const isPeerTyping = activePeerId ? typingUserIds.includes(activePeerId) : false;
  const isPeerOnline = activePeerId ? onlineUserIds.includes(activePeerId) : false;

  const sharedPhotos = useMemo(
    () =>
      activeMessages
        .filter((m) => Boolean(m.image))
        .map((m) => ({ id: m.id, src: m.image as string })),
    [activeMessages]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, isPeerTyping, activePeerId]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, []);

  function persistDraft(peerId: string, val: string) {
    saveDraft(currentUserId, peerId, val);
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    if (!activePeerId) return;
    persistDraft(activePeerId, val);
    onTyping(activePeerId, Boolean(val.trim()));
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    if (val.trim()) {
      typingTimerRef.current = window.setTimeout(() => {
        onTyping(activePeerId, false);
      }, 1800);
    }
  }

  async function handlePhotoSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 960, 0.74);
      setPhotoPreview(compressed);
    } catch {
      onToast('Could not read selected photo.');
    }
    e.target.value = '';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activePeerId || (!draft.trim() && !photoPreview)) return;
    const peerId = activePeerId;
    const textToSend = draft.trim();
    const photoToSend = photoPreview;
    const replyToSend = replyTarget
      ? (replyTarget.sticker ? 'Sticker' : replyTarget.image ? 'Photo' : replyTarget.text)
      : null;

    // Clear composer immediately so rapid back-to-back typing is never blocked or wiped
    setDraft('');
    persistDraft(peerId, '');
    setPhotoPreview(null);
    setReplyTarget(null);
    setTrayMode('none');
    onTyping(peerId, false);
    focusComposer();

    // Only guard Send button during photo uploads; text messages send concurrently
    if (photoToSend) setSending(true);
    try {
      await onSendMessage({
        receiverId: peerId,
        text: textToSend,
        image: photoToSend,
        replyTo: replyToSend,
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send message.');
      // Only restore failed text if user hasn't started typing a new message
      setDraft((curr) => (curr ? curr : textToSend));
      if (photoToSend) setPhotoPreview((curr) => curr || photoToSend);
    } finally {
      if (photoToSend) setSending(false);
      // Re-focus so phone keyboard stays open for continuous typing
      window.requestAnimationFrame(() => focusComposer());
    }
  }

  async function handleSendSticker(stk: StickerDef) {
    if (!activePeerId) return;
    setTrayMode('none');
    try {
      await onSendMessage({
        receiverId: activePeerId,
        text: stk.label,
        sticker: stk.id,
        replyTo: replyTarget
          ? (replyTarget.sticker ? 'Sticker' : replyTarget.image ? 'Photo' : replyTarget.text)
          : null,
      });
      setReplyTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send sticker.');
    }
  }

  const onlineCount = otherUsers.filter((u) => onlineUserIds.includes(u.id)).length;

  return (
    <div
      className={`${
        activePeer
          ? 'h-[calc(100dvh-56px)] lg:h-dvh'
          : 'h-[calc(100dvh-120px)] lg:h-dvh'
      } flex bg-white dark:bg-[#0D111A] lg:border-l border-slate-200 dark:border-slate-800/80 overflow-hidden relative`}
    >
      {/* Column 1: Conversations list */}
      <div
        className={`${
          activePeer ? 'hidden md:flex' : 'flex'
        } w-full md:w-72 lg:w-80 xl:w-[320px] shrink-0 flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#111622]`}
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/80 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Messages
            </h1>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {onlineCount} online
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people..."
              className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
          {otherUsers.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No contacts yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                When classmates create accounts, they will appear here for live messaging.
              </p>
            </div>
          ) : (
            otherUsers.map((u) => {
              const thread = mailbox.chats[u.id];
              const msgs = thread?.messages || [];
              const last = msgs[msgs.length - 1];
              const unread = thread?.unread || 0;
              const online = onlineUserIds.includes(u.id);
              const typing = typingUserIds.includes(u.id);
              const isSelected = activePeerId === u.id;

              const preview = typing
                ? 'Typing...'
                : last
                  ? `${last.sender === currentUserId ? 'You: ' : ''}${
                      last.sticker
                        ? `Sticker · ${getStickerById(last.sticker)?.label || last.text}`
                        : last.image
                          ? 'Photo'
                          : last.text
                    }`
                  : 'Start a conversation';

              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => onSelectPeer(u.id)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors min-h-[68px] ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/35'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <UserAvatar src={u.avatar} name={u.name} size="md" online={online} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate flex items-center gap-1">
                        {u.name}
                        {u.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                      </span>
                      {last && (
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {last.time}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate flex items-center gap-1 ${
                          typing
                            ? 'text-[#0066FF] dark:text-[#60A5FA] font-medium'
                            : unread > 0
                              ? 'text-slate-900 dark:text-white font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {!typing && last && last.sender === currentUserId && (
                          <MessageStatusTick message={last} surface="list" />
                        )}
                        <span className="truncate">{preview}</span>
                      </p>
                      {unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0066FF] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Column 2: Active chat thread */}
      <div
        className={`${
          activePeer ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 bg-slate-50 dark:bg-[#090D16]`}
      >
        {!activePeer ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] flex items-center justify-center mb-4">
              <MessageSquareText className="w-8 h-8" />
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Your real-time inbox
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
              Select a conversation on the left to exchange live messages, photos, and replies.
            </p>
          </div>
        ) : (
          <>
            {/* Chat header */}
            <div className="px-4 py-3 bg-white dark:bg-[#111622] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectPeer(null)}
                  className="md:hidden w-11 h-11 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 -ml-1 tap-bounce"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile(activePeer.id)}
                  className="flex items-center gap-3 min-w-0 text-left"
                >
                  <UserAvatar
                    src={activePeer.avatar}
                    name={activePeer.name}
                    size="sm"
                    online={isPeerOnline}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
                      {activePeer.name}
                      {activePeer.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                    </div>
                    <div
                      className={`text-xs truncate ${
                        isPeerTyping || isPeerOnline
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isPeerTyping
                        ? 'Typing...'
                        : formatLastSeen(isPeerOnline, activePeer.lastActive)}
                    </div>
                  </div>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo((v) => !v)}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors shrink-0 tap-bounce ${
                  showInfo
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
                aria-label="Toggle contact info"
              >
                <Info className="w-5 h-5" />
              </button>
            </div>

            {/* Messages area */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-3">
              {hasMoreOlder && onLoadOlder && activeMessages.length > 0 && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    onClick={onLoadOlder}
                    disabled={loadingOlder}
                    className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors disabled:opacity-60"
                  >
                    {loadingOlder ? 'Loading...' : 'Load earlier messages'}
                  </button>
                </div>
              )}
              {activeMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <UserAvatar src={activePeer.avatar} name={activePeer.name} size="lg" />
                  <p className="font-display font-semibold text-base text-slate-900 dark:text-white mt-3">
                    {activePeer.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Say hello to start a real-time chat.
                  </p>
                </div>
              ) : (
                activeMessages.map((m) => {
                  const isMe = m.sender === currentUserId;
                  const isSticker = Boolean(m.sticker && getStickerById(m.sticker));
                  const dragX = swipeOffset?.id === m.id ? swipeOffset.x : 0;
                  const swipeReady = dragX >= 48;
                  return (
                    <div
                      key={m.id}
                      onTouchStart={(e) => handleMsgTouchStart(e, m)}
                      onTouchMove={(e) => handleMsgTouchMove(e, m)}
                      onTouchEnd={() => handleMsgTouchEnd(m)}
                      onTouchCancel={handleMsgTouchCancel}
                      className={`relative flex ${isMe ? 'justify-end' : 'justify-start'} group msg-enter touch-pan-y select-none sm:select-text`}
                    >
                      {/* WhatsApp-style swipe-to-reply indicator */}
                      <div
                        style={{
                          opacity: dragX > 6 ? Math.min(1, dragX / 42) : 0,
                          transform: `translateY(-50%) scale(${swipeReady ? 1.12 : 0.75 + Math.min(0.25, dragX / 160)})`,
                        }}
                        className={`pointer-events-none absolute left-1 top-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                          swipeReady
                            ? 'bg-[#0066FF] text-white shadow-md'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200'
                        }`}
                        aria-hidden="true"
                      >
                        <Reply className="w-4 h-4" />
                      </div>
                      <div
                        style={{ transform: dragX > 0 ? `translateX(${dragX}px)` : undefined }}
                        className={`max-w-[82%] sm:max-w-[68%] flex flex-col ${
                          dragX > 0 ? '' : 'transition-transform duration-150 ease-out'
                        }`}
                      >
                        {isSticker ? (
                          <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                            {m.replyTo && (
                              <div className="text-[11px] mb-1 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                                Replying to: {m.replyTo}
                              </div>
                            )}
                            <StickerGraphic stickerId={m.sticker!} size="lg" />
                            <div
                              className={`flex items-center gap-1 mt-1 text-[10px] tabular-nums ${
                                isMe
                                  ? 'px-1.5 py-0.5 rounded-md bg-slate-800/75 text-white'
                                  : 'px-1 text-slate-400'
                              }`}
                            >
                              <span>{m.time}</span>
                              {isMe && <MessageStatusTick message={m} surface="sticker" />}
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed ${
                              isMe
                                ? 'bg-[#0066FF] text-white rounded-br-md'
                                : 'bg-white dark:bg-[#151C2C] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-bl-md'
                            }`}
                          >
                            {m.replyTo && (
                              <div
                                className={`text-xs mb-1.5 px-2.5 py-1.5 rounded-lg truncate ${
                                  isMe
                                    ? 'bg-white/15 text-blue-50'
                                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                Replying to: {m.replyTo}
                              </div>
                            )}
                            {m.image && (
                              <img
                                src={m.image}
                                alt="Shared attachment"
                                onClick={() => onOpenLightbox(m.image!)}
                                className="w-full max-w-[280px] max-h-[280px] object-cover rounded-xl mb-1.5 cursor-pointer"
                              />
                            )}
                            {m.text && <p className="break-words whitespace-pre-wrap">{m.text}</p>}
                            <div
                              className={`flex items-center justify-end gap-1 mt-1 text-[10px] tabular-nums ${
                                isMe ? 'text-white/90' : 'text-slate-400'
                              }`}
                            >
                              <span>{m.time}</span>
                              {isMe && <MessageStatusTick message={m} surface="blue" />}
                            </div>
                          </div>
                        )}

                        <div
                          className={`flex items-center gap-1.5 mt-1 px-0.5 ${
                            m.deliveryFailed
                              ? 'opacity-100'
                              : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100'
                          } transition-opacity ${isMe ? 'justify-end' : 'justify-start'}`}
                        >
                          {isMe && m.deliveryFailed && onRetryMessage && (
                            <button
                              type="button"
                              onClick={() => onRetryMessage(m.id)}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 tap-bounce"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Retry</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => triggerReply(m)}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium text-slate-500 hover:text-[#0066FF] hover:bg-slate-200/70 dark:hover:bg-slate-800 tap-bounce"
                          >
                            <Reply className="w-3.5 h-3.5" />
                            <span>Reply</span>
                          </button>
                          {isMe && (
                            <button
                              type="button"
                              onClick={() => onDeleteMessage(activePeer.id, m.id)}
                              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 tap-bounce"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {isPeerTyping && (
                <div className="flex justify-start">
                  <div className="px-4 py-2.5 rounded-2xl rounded-bl-md bg-white dark:bg-[#151C2C] border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    {activePeer.name.split(' ')[0]} is typing...
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Photo / Emoji trays */}
            {replyTarget && (
              <div className="px-4 py-2 bg-white dark:bg-[#111622] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                    Replying to message
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {replyTarget.sticker ? 'Sticker' : replyTarget.image ? 'Photo' : replyTarget.text}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                  aria-label="Cancel reply"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {photoPreview && (
              <div className="px-4 py-2.5 bg-white dark:bg-[#111622] border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
                <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                  <img
                    src={photoPreview}
                    alt="Attachment preview"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoPreview(null)}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center"
                    aria-label="Remove photo"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Photo ready to send
                </span>
              </div>
            )}

            {trayMode === 'emoji' && (
              <div className="px-4 py-2 bg-white dark:bg-[#111622] border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto no-scrollbar">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      handleDraftChange(draft + em);
                      focusComposer();
                    }}
                    className="w-9 h-9 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-lg shrink-0 flex items-center justify-center"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {trayMode === 'sticker' && <StickerPicker onSelect={handleSendSticker} />}

            {/* Composer */}
            <form
              onSubmit={handleSubmit}
              className="px-2.5 sm:px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-[#111622] border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5 sm:gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={() => setTrayMode((m) => (m === 'emoji' ? 'none' : 'emoji'))}
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 transition-colors tap-bounce ${
                  trayMode === 'emoji'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
                aria-label="Insert emoji"
              >
                <Smile className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setTrayMode((m) => (m === 'sticker' ? 'none' : 'sticker'))}
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 transition-colors tap-bounce ${
                  trayMode === 'sticker'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
                aria-label="Send sticker"
              >
                <Sticker className="w-5 h-5" />
              </button>
              <label
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center cursor-pointer shrink-0 tap-bounce"
                aria-label="Attach photo"
              >
                <ImageIcon className="w-5 h-5" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoSelected}
                  className="hidden"
                />
              </label>
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                enterKeyHint="send"
                autoComplete="off"
                placeholder="Write a message..."
                className="flex-1 min-w-0 min-h-[44px] px-4 py-2.5 rounded-full bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
              />
              <button
                type="submit"
                onMouseDown={(e) => e.preventDefault()}
                onTouchStart={(e) => {
                  // Prevent mobile input blur when tapping Send so keyboard stays open
                  if (draft.trim() || photoPreview) {
                    e.stopPropagation();
                  }
                }}
                disabled={sending || (!draft.trim() && !photoPreview)}
                className="w-11 h-11 rounded-full bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0 tap-bounce"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </div>

      {/* Column 3: Contact details & shared media panel (drawer on phone/tablet, sidebar on desktop) */}
      {activePeer && showInfo && (
        <>
          <div
            className="xl:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setShowInfo(false)}
          />
          <aside className="fixed xl:static right-0 top-0 bottom-0 z-50 xl:z-auto w-[min(320px,90vw)] xl:w-72 shrink-0 flex flex-col border-l border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#111622] overflow-y-auto shadow-2xl xl:shadow-none">
            <div className="xl:hidden px-4 pt-3 pb-1 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Contact Info
              </span>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                aria-label="Close contact info"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center text-center border-b border-slate-100 dark:border-slate-800">
            <UserAvatar
              src={activePeer.avatar}
              name={activePeer.name}
              size="xl"
              online={isPeerOnline}
            />
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white mt-3 flex items-center gap-1.5">
              {activePeer.name}
              {activePeer.verified && <VerifiedBadge className="w-4 h-4" />}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              @{activePeer.username} · {formatLastSeen(isPeerOnline, activePeer.lastActive)}
            </p>
            {activePeer.bio && (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">
                {activePeer.bio}
              </p>
            )}
            <div className="flex items-center gap-2 mt-4 w-full">
              <button
                type="button"
                onClick={() => onToggleFollow(activePeer.id)}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  activePeer.followers.includes(currentUserId)
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    : 'bg-[#0066FF] hover:bg-[#1D4ED8] text-white'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>
                  {activePeer.followers.includes(currentUserId) ? 'Following' : 'Follow'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenProfile(activePeer.id)}
                className="flex-1 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
              >
                Profile
              </button>
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                Shared media
              </h4>
              <span className="text-xs text-slate-400 tabular-nums">
                {sharedPhotos.length}
              </span>
            </div>
            {sharedPhotos.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Photos sent in this chat appear here.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {sharedPhotos.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenLightbox(item.src)}
                    className="aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-900 hover:opacity-90 transition-opacity"
                  >
                    <img
                      src={item.src}
                      alt="Shared photo"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
        </>
      )}
    </div>
  );
}
