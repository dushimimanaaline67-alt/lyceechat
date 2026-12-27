import { FormEvent, TouchEvent, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  MessageSquareText,
  MoreHorizontal,
  Music,
  Pencil,
  Play,
  Plus,
  Send,
  ShieldBan,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { timeAgo } from '../utils/media';
import type { StoryItem, UserProfile } from '../types';

export function NotesAndStoriesBar({
  currentUserId,
  users,
  notes,
  stories,
  onSaveNote,
  onOpenCreateStory,
  onOpenStory,
  onOpenChat,
}: {
  currentUserId: string;
  users: Record<string, UserProfile>;
  notes: Record<string, string>;
  stories: StoryItem[];
  onSaveNote: (text: string) => Promise<void>;
  onOpenCreateStory: () => void;
  onOpenStory: (index: number) => void;
  onOpenChat: (peerId: string) => void;
}) {
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const myNote = notes[currentUserId] || '';

  const otherNotes = Object.entries(notes)
    .filter(([uid, text]) => uid !== currentUserId && Boolean(text?.trim()) && users[uid])
    .slice(0, 8);

  // Group stories so EVERY user has EXACTLY ONE circle (even if they posted multiple stories)
  const groupedStoryUsers = (() => {
    const byUser = new Map<string, { userId: string; firstIndex: number; firstUnseenIndex: number; count: number; hasUnseen: boolean; hasVideo: boolean; latestCreatedAt: number }>();
    stories.forEach((st, idx) => {
      if (!users[st.userId]) return;
      const unseen = !st.seenBy.includes(currentUserId);
      const existing = byUser.get(st.userId);
      if (!existing) {
        byUser.set(st.userId, {
          userId: st.userId,
          firstIndex: idx,
          firstUnseenIndex: unseen ? idx : idx,
          count: 1,
          hasUnseen: unseen,
          hasVideo: st.mediaType === 'video',
          latestCreatedAt: st.createdAt,
        });
      } else {
        existing.count += 1;
        if (unseen && !existing.hasUnseen) {
          existing.firstUnseenIndex = idx;
          existing.hasUnseen = true;
        }
        if (st.mediaType === 'video') existing.hasVideo = true;
        if (st.createdAt > existing.latestCreatedAt) {
          existing.latestCreatedAt = st.createdAt;
        }
      }
    });
    return Array.from(byUser.values()).sort((a, b) => {
      if (a.userId === currentUserId && b.userId !== currentUserId) return -1;
      if (b.userId === currentUserId && a.userId !== currentUserId) return 1;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      return b.latestCreatedAt - a.latestCreatedAt;
    });
  })();

  async function handleNoteSubmit(e: FormEvent) {
    e.preventDefault();
    await onSaveNote(noteDraft.trim().slice(0, 60));
    setNoteModalOpen(false);
  }

  return (
    <div className="space-y-3 mb-5">
      {/* Notes strip */}
      <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800/80 rounded-2xl px-4 py-3 flex items-center gap-3 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => {
            setNoteDraft(myNote);
            setNoteModalOpen(true);
          }}
          className="flex flex-col items-center gap-1 shrink-0 w-24 group"
        >
          <div className="w-full px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] text-slate-700 dark:text-slate-200 truncate text-center group-hover:bg-blue-50 dark:group-hover:bg-blue-950/50 transition-colors">
            {myNote || 'Share a note...'}
          </div>
          <span className="text-[11px] font-medium text-[#0066FF] dark:text-[#60A5FA]">
            Your note
          </span>
        </button>

        {otherNotes.map(([uid, text]) => {
          const u = users[uid];
          return (
            <button
              key={uid}
              type="button"
              onClick={() => onOpenChat(uid)}
              className="flex flex-col items-center gap-1 shrink-0 w-24"
            >
              <div className="w-full px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] text-slate-700 dark:text-slate-200 truncate text-center">
                {text}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
                {u.name.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Stories strip */}
      <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800/80 rounded-2xl p-4">
        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={onOpenCreateStory}
            className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
          >
            <div className="w-14 h-14 rounded-full border-2 border-dashed border-[#0066FF] bg-blue-50/70 dark:bg-blue-950/35 text-[#0066FF] dark:text-[#60A5FA] flex items-center justify-center group-hover:scale-105 transition-transform">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-medium text-[#0066FF] dark:text-[#60A5FA] whitespace-nowrap">
              Add Story
            </span>
          </button>

          {groupedStoryUsers.map((grp) => {
            const u = users[grp.userId];
            if (!u) return null;
            const seen = !grp.hasUnseen;
            return (
              <button
                key={grp.userId}
                type="button"
                onClick={() => onOpenStory(grp.hasUnseen ? grp.firstUnseenIndex : grp.firstIndex)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
              >
                <div
                  className={`relative p-[2.5px] rounded-full transition-transform group-hover:scale-105 ${
                    seen
                      ? 'story-ring-seen'
                      : u.verified
                        ? 'story-ring-verified'
                        : 'story-ring'
                  }`}
                >
                  <div className="p-[2px] rounded-full bg-white dark:bg-[#111622]">
                    <UserAvatar src={u.avatar} name={u.name} size="md" />
                  </div>
                  {grp.count > 1 ? (
                    <span className="absolute -bottom-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0066FF] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#111622] tabular-nums">
                      {grp.count}
                    </span>
                  ) : grp.hasVideo ? (
                    <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-[#0066FF] text-white flex items-center justify-center">
                      <Play className="w-2.5 h-2.5 fill-current" />
                    </span>
                  ) : null}
                </div>
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate max-w-full">
                  {grp.userId === currentUserId ? 'Your story' : u.name.split(' ')[0]}
                </span>
              </button>
            );
          })}

          {groupedStoryUsers.length === 0 && (
            <div className="flex items-center text-xs text-slate-400 pl-1">
              No active stories. Photo + audio: 24h · Video: 12h.
            </div>
          )}
        </div>
      </div>

      {/* Inline note modal (no window.prompt) */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Update Your Note
              </h3>
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleNoteSubmit} className="space-y-3">
              <input
                type="text"
                maxLength={60}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Write a quick status (max 60 chars)..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                autoFocus
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400 tabular-nums">
                  {noteDraft.length}/60
                </span>
                <div className="flex items-center gap-2">
                  {myNote && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSaveNote('');
                        setNoteModalOpen(false);
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function StoryViewerModal({
  stories,
  activeIndex,
  users,
  currentUserId,
  onNavigate,
  onClose,
  onMarkSeen,
  onToggleLike,
  onReply,
  onEditCaption,
  onDeleteStory,
  onBlockAuthor,
  onOpenProfile,
  onOpenChat,
}: {
  stories: StoryItem[];
  activeIndex: number;
  users: Record<string, UserProfile>;
  currentUserId: string;
  onNavigate: (nextIndex: number) => void;
  onClose: () => void;
  onMarkSeen: (storyId: string) => void;
  onToggleLike: (storyId: string) => void;
  onReply: (story: StoryItem, text: string) => Promise<void>;
  onEditCaption: (storyId: string, caption: string) => Promise<void>;
  onDeleteStory: (storyId: string) => Promise<void>;
  onBlockAuthor?: (userId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenChat: (userId: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const [typingPaused, setTypingPaused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reply, setReply] = useState('');
  const touchStartX = useRef(0);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const story = stories[activeIndex];

  useEffect(() => {
    if (!story) return;
    onMarkSeen(story.id);
    setPaused(false);
    setMenuOpen(false);
    setViewersOpen(false);
    setEditing(false);
    setConfirmDelete(false);
    setAudioBlocked(false);
  }, [story?.id]);

  const modalPaused =
    paused || typingPaused || menuOpen || viewersOpen || editing || confirmDelete;
  const storyDurationSec = Math.max(3, Math.min(30, story?.durationSec || 6));

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !story?.musicUrl || story.hasMixedAudio) return;
    if (modalPaused) {
      el.pause();
      return;
    }
    el.muted = muted;
    el.volume = 1;
    el.play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  }, [story?.id, story?.musicUrl, story?.hasMixedAudio, modalPaused, muted]);

  useEffect(() => {
    if (!story || story.mediaType === 'video' || modalPaused) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      if (activeIndex + 1 < stories.length) onNavigate(activeIndex + 1);
      else onClose();
    }, storyDurationSec * 1000);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [story?.id, story?.mediaType, storyDurationSec, activeIndex, stories.length, modalPaused]);

  if (!story) return null;
  const author = users[story.userId];
  const isOwner = story.userId === currentUserId;
  const liked = story.likedBy.includes(currentUserId);
  const viewersList = story.seenBy
    .filter((id) => id !== story.userId && users[id])
    .map((id) => users[id]);
  const audienceLabel =
    story.privacy === 'only'
      ? `Close friends (${story.allowedUserIds?.length || 0})`
      : story.privacy === 'except'
        ? `Except ${story.excludedUserIds?.length || 0}`
        : 'My contacts';

  function handleTouchStart(e: TouchEvent) {
    touchStartX.current = e.changedTouches[0].screenX;
    setPaused(true);
  }

  function handleTouchEnd(e: TouchEvent) {
    const delta = e.changedTouches[0].screenX - touchStartX.current;
    if (delta < -50) {
      if (activeIndex + 1 < stories.length) onNavigate(activeIndex + 1);
      else onClose();
    } else if (delta > 50) {
      if (activeIndex - 1 >= 0) onNavigate(activeIndex - 1);
      else onClose();
    } else if (!typingPaused && !menuOpen && !editing && !confirmDelete) {
      setPaused(false);
    }
  }

  async function handleReplySubmit(e: FormEvent) {
    e.preventDefault();
    if (!reply.trim()) return;
    await onReply(story, reply.trim());
    setReply('');
    onClose();
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    await onEditCaption(story.id, editDraft.trim());
    setEditing(false);
  }

  async function handleConfirmDelete() {
    setConfirmDelete(false);
    await onDeleteStory(story.id);
    if (stories.length <= 1) onClose();
    else onNavigate(Math.max(0, activeIndex - 1));
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-4">
      <div
        className="relative w-full h-full sm:max-w-md sm:h-[86vh] sm:rounded-3xl overflow-hidden bg-slate-950 shadow-2xl flex flex-col modal-pop"
        onMouseDown={() => {
          setMenuOpen(false);
          setPaused(true);
        }}
        onMouseUp={() => {
          if (!typingPaused && !editing && !confirmDelete) setPaused(false);
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Synchronized external audio track */}
        {story.musicUrl && !story.hasMixedAudio && (
          <audio
            ref={audioRef}
            src={story.musicUrl}
            autoPlay
            loop
            muted={muted}
            className="hidden"
          />
        )}

        {/* Top bar & segments */}
        <div className="absolute top-0 inset-x-0 z-20 p-3 bg-gradient-to-b from-black/75 to-transparent">
          <div className="flex gap-1 mb-3">
            {stories.map((s, idx) => (
              <div key={s.id} className="flex-1 h-1 bg-white/30 rounded-full overflow-hidden">
                <div
                  className={`h-full bg-white ${
                    idx < activeIndex
                      ? 'w-full'
                      : idx === activeIndex
                        ? `w-full ${
                            story.mediaType === 'image' ? 'story-progress-active' : ''
                          } ${modalPaused ? 'story-progress-paused' : ''}`
                        : 'w-0'
                  }`}
                  style={
                    idx === activeIndex && story.mediaType === 'image'
                      ? { animationDuration: `${storyDurationSec}s` }
                      : undefined
                  }
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                if (author) onOpenProfile(author.id);
              }}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <UserAvatar src={author?.avatar} name={author?.name || 'Member'} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-white text-sm font-semibold truncate">
                  {author?.name || 'Member'}
                  {author?.verified && <VerifiedBadge className="w-3.5 h-3.5 text-sky-400" />}
                </div>
                <div className="text-[11px] text-white/75 flex items-center gap-1.5 flex-wrap">
                  <span>{timeAgo(story.createdAt)}</span>
                  <span>· {story.mediaType === 'video' ? '12h' : '24h'}</span>
                  {isOwner && <span>· {audienceLabel}</span>}
                  {story.musicLabel && (
                    <span className="inline-flex items-center gap-1 text-sky-300 truncate max-w-[140px]">
                      <Music className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{story.musicLabel}</span>
                    </span>
                  )}
                  {modalPaused && <span>· Paused</span>}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0" onMouseDown={(e) => e.stopPropagation()}>
              {(story.musicUrl || story.hasMixedAudio) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted((m) => !m);
                  }}
                  className="w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70 tap-bounce"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              {/* Three-dot menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen((v) => !v);
                  }}
                  className="w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70 tap-bounce"
                  aria-label="Story options"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-10 z-30 w-44 bg-white dark:bg-[#171E2E] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl py-1.5 menu-pop">
                    {isOwner ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                            setEditDraft(story.caption || '');
                            setEditing(true);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-50 dark:hover:bg-blue-950/30 flex items-center gap-2"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit Caption</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                            setConfirmDelete(true);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Story</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                            onClose();
                            onOpenProfile(story.userId);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                        >
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span>View Profile</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                            onClose();
                            onOpenChat(story.userId);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                        >
                          <MessageSquareText className="w-3.5 h-3.5 text-slate-400" />
                          <span>Message Author</span>
                        </button>
                        {onBlockAuthor && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpen(false);
                              onBlockAuthor(story.userId);
                              onClose();
                            }}
                            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                          >
                            <ShieldBan className="w-3.5 h-3.5" />
                            <span>Block Author</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70 tap-bounce"
                aria-label="Close story"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Tap-to-play audio pill if browser blocked autoplay */}
        {story.musicUrl && !story.hasMixedAudio && audioBlocked && !muted && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const el = audioRef.current;
              if (el) {
                el.muted = false;
                el.play()
                  .then(() => setAudioBlocked(false))
                  .catch(() => {});
              }
            }}
            className="absolute top-20 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-black/75 border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg tap-bounce"
          >
            <Volume2 className="w-3.5 h-3.5 text-sky-300" />
            <span>Tap to play audio</span>
          </button>
        )}

        {/* Navigation arrows */}
        {activeIndex > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(activeIndex - 1);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center tap-bounce"
            aria-label="Previous story"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {activeIndex + 1 < stories.length && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(activeIndex + 1);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center tap-bounce"
            aria-label="Next story"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {/* Video / Image */}
        {story.mediaType === 'video' ? (
          <video
            src={story.src}
            className="w-full h-full object-cover"
            playsInline
            autoPlay
            muted={muted}
            controls
            onEnded={() => {
              if (activeIndex + 1 < stories.length) onNavigate(activeIndex + 1);
              else onClose();
            }}
          />
        ) : (
          <img
            src={story.src}
            alt={story.caption || 'Story'}
            className="w-full h-full object-cover"
          />
        )}

        {/* Caption scrim */}
        {story.caption && (
          <div className="absolute bottom-16 inset-x-0 px-4 py-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent z-10 pointer-events-none">
            <p className="text-white text-sm font-medium leading-snug">{story.caption}</p>
          </div>
        )}

        {/* Owner Viewer Bar OR Reply Form */}
        {isOwner ? (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-0 inset-x-0 p-3 bg-black/75 backdrop-blur-sm flex items-center justify-between gap-2 z-20"
          >
            <button
              type="button"
              onClick={() => setViewersOpen(true)}
              className="min-h-[42px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-white flex items-center gap-2 text-xs font-semibold tabular-nums tap-bounce"
            >
              <Eye className="w-4 h-4" />
              <span>{viewersList.length} viewer{viewersList.length === 1 ? '' : 's'}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleLike(story.id)}
              className="min-h-[42px] px-3.5 rounded-full bg-white/15 border border-white/20 text-white flex items-center gap-1.5 text-xs font-semibold tabular-nums tap-bounce"
            >
              <Heart
                className={`w-4 h-4 ${liked ? 'fill-red-500 text-red-500 like-pop' : 'text-white'}`}
              />
              <span>{story.likedBy.length}</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleReplySubmit}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-0 inset-x-0 p-3 bg-black/70 backdrop-blur-sm flex items-center gap-2 z-20"
          >
            <button
              type="button"
              onClick={() => onToggleLike(story.id)}
              className="h-10 px-3 rounded-full bg-white/15 border border-white/20 text-white flex items-center gap-1.5 text-xs font-semibold tabular-nums tap-bounce"
            >
              <Heart
                className={`w-4 h-4 ${liked ? 'fill-red-500 text-red-500 like-pop' : 'text-white'}`}
              />
              <span>{story.likedBy.length}</span>
            </button>
            <input
              type="text"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onFocus={() => setTypingPaused(true)}
              onBlur={() => setTypingPaused(false)}
              placeholder="Reply to story..."
              className="flex-1 min-w-0 px-4 py-2 rounded-full bg-white/15 border border-white/20 text-white placeholder:text-white/70 text-sm focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!reply.trim()}
              className="w-10 h-10 rounded-full bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-40 text-white flex items-center justify-center shrink-0 tap-bounce"
              aria-label="Send story reply"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Story Viewers Sheet (Owner Only) */}
        {viewersOpen && isOwner && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-end"
          >
            <div className="w-full max-h-[68%] bg-[#111622] border-t border-slate-700 rounded-t-3xl flex flex-col modal-pop">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <h4 className="font-display font-bold text-sm text-white">
                    Viewers ({viewersList.length})
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Audience: {audienceLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewersOpen(false)}
                  className="w-9 h-9 rounded-full hover:bg-slate-800 flex items-center justify-center text-slate-300"
                  aria-label="Close viewers"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {viewersList.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8">
                    No viewers yet.
                  </p>
                ) : (
                  viewersList.map((viewer) => {
                    const viewerLiked = story.likedBy.includes(viewer.id);
                    return (
                      <div
                        key={viewer.id}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-800/70"
                      >
                        <UserAvatar src={viewer.avatar} name={viewer.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {viewer.name}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            @{viewer.username}
                          </div>
                        </div>
                        {viewerLiked && (
                          <Heart className="w-4 h-4 fill-red-500 text-red-500 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setViewersOpen(false);
                            onClose();
                            onOpenChat(viewer.id);
                          }}
                          className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-400 flex items-center justify-center shrink-0"
                          aria-label={`Message ${viewer.name}`}
                        >
                          <MessageSquareText className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Inline Edit Caption dialog */}
        {editing && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-5"
          >
            <form
              onSubmit={handleSaveEdit}
              className="w-full max-w-xs bg-white dark:bg-[#111622] rounded-2xl p-4 space-y-3 modal-pop"
            >
              <h4 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Edit Story Caption
              </h4>
              <input
                type="text"
                maxLength={180}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                placeholder="Write a caption..."
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-[#0066FF] text-white text-xs font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Inline Delete Story confirmation */}
        {confirmDelete && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-5"
          >
            <div className="w-full max-w-xs bg-white dark:bg-[#111622] rounded-2xl p-5 text-center space-y-3 modal-pop">
              <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Delete this story?
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                It will be removed immediately.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
