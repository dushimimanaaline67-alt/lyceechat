import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  Heart,
  MessageCircle,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Pin,
  Repeat2,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { CaptionText } from './CaptionText';
import { NotesAndStoriesBar } from './StoriesBar';
import { AnnouncementBanner } from './AnnouncementBanner';
import {
  copyToClipboard,
  daysLeftLabel,
  REACTION_EMOJIS,
  timeAgo,
} from '../utils/media';
import type { AnnouncementItem, PostItem, StoryItem, UserProfile } from '../types';

export function FeedView({
  currentUserId,
  isAdmin = false,
  users,
  posts,
  stories,
  notes,
  announcements = [],
  dismissedAnnouncementIds = [],
  paused = false,
  onDismissAnnouncement,
  onSaveNote,
  onOpenCreateStory,
  onOpenCreatePost,
  onOpenStory,
  onToggleLike,
  onToggleBookmark,
  onReact,
  onRepost,
  onVotePoll,
  onOpenComments,
  onOpenPostViewer,
  onOpenEditPost,
  onDeletePost,
  onTogglePinPost,
  onRecordView,
  onOpenProfile,
  onOpenChat,
  onSearchTag,
  onToast,
}: {
  currentUserId: string;
  isAdmin?: boolean;
  users: Record<string, UserProfile>;
  posts: PostItem[];
  stories: StoryItem[];
  notes: Record<string, string>;
  announcements?: AnnouncementItem[];
  dismissedAnnouncementIds?: string[];
  paused?: boolean;
  onDismissAnnouncement?: (id: string) => void;
  onSaveNote: (text: string) => Promise<void>;
  onOpenCreateStory: () => void;
  onOpenCreatePost: () => void;
  onOpenStory: (index: number) => void;
  onToggleLike: (postId: string) => void;
  onToggleBookmark: (postId: string) => void;
  onReact: (postId: string, emoji: string) => void;
  onRepost: (postId: string) => void;
  onVotePoll: (postId: string, optionIndex: number) => void;
  onOpenComments: (postId: string) => void;
  onOpenPostViewer: (postId: string) => void;
  onOpenEditPost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  onTogglePinPost: (postId: string) => void;
  onRecordView?: (postId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenChat: (userId: string) => void;
  onSearchTag: (tag: string) => void;
  onToast: (msg: string) => void;
}) {
  const [carouselIdx, setCarouselIdx] = useState<Record<string, number>>({});
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [likePopId, setLikePopId] = useState<string | null>(null);
  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [showSeenPosts, setShowSeenPosts] = useState(false);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const ratiosRef = useRef<Record<string, number>>({});
  const tabHiddenRef = useRef(false);
  const viewedOnceRef = useRef<Set<string>>(new Set());
  const initialViewedRef = useRef<{ userId: string; ids: Set<string> } | null>(null);

  const me = users[currentUserId];

  // Live tick so relative timestamps (Just now -> 23m ago -> 2h ago) stay accurate
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Snapshot already-viewed post IDs once per user session so posts never disappear mid-scroll
  if (
    posts.length > 0 &&
    (!initialViewedRef.current || initialViewedRef.current.userId !== currentUserId)
  ) {
    const ids = new Set<string>();
    for (const p of posts) {
      if ((p.viewedBy || []).includes(currentUserId)) {
        ids.add(p.id);
      }
    }
    initialViewedRef.current = { userId: currentUserId, ids };
  }

  // Smart feed ranking: Following authors, reposts by followed, liked-author affinity, likes, classmate, pinned, and newest->oldest recency
  const rankedPosts = useMemo(() => {
    const myCombo = me?.combination || '';
    const myFollowing = new Set(me?.following || []);
    const likedAuthors = new Set<string>();
    for (const p of posts) {
      if (p.userId !== currentUserId && (p.likedBy || []).includes(currentUserId)) {
        likedAuthors.add(p.userId);
      }
    }

    const scoreOf = (p: PostItem) => {
      const author = users[p.userId];
      const isFollowingAuthor = myFollowing.has(p.userId) ? 1 : 0;
      const isLikedAuthor = likedAuthors.has(p.userId) ? 1 : 0;
      const isClassmate = myCombo && author?.combination === myCombo && p.userId !== currentUserId ? 1 : 0;
      const repostBoost = (p.repostedBy || []).some((uid) => myFollowing.has(uid) || uid === currentUserId) ? 1 : 0;
      const likeEngagementMs = Math.min((p.likedBy || []).length, 40) * 20 * 60_000;
      return (
        p.createdAt +
        isFollowingAuthor * 18 * 3600_000 +
        repostBoost * 12 * 3600_000 +
        isLikedAuthor * 8 * 3600_000 +
        likeEngagementMs +
        isClassmate * 4 * 3600_000 +
        (p.pinned ? 6 * 3600_000 : 0)
      );
    };

    return [...posts].sort((a, b) => {
      const diff = scoreOf(b) - scoreOf(a);
      return diff !== 0 ? diff : b.createdAt - a.createdAt;
    });
  }, [posts, users, me?.combination, me?.following, currentUserId]);

  // When there are many posts (10+), avoid re-showing already viewed posts unless the user asks
  const { visiblePosts, hiddenSeenCount } = useMemo(() => {
    const MANY_POSTS_THRESHOLD = 10;
    const seenSnap =
      initialViewedRef.current?.userId === currentUserId
        ? initialViewedRef.current.ids
        : new Set<string>();
    if (rankedPosts.length < MANY_POSTS_THRESHOLD || showSeenPosts || seenSnap.size === 0) {
      return { visiblePosts: rankedPosts, hiddenSeenCount: 0 };
    }
    const unseen: PostItem[] = [];
    let hidden = 0;
    for (const p of rankedPosts) {
      if (p.userId === currentUserId || p.pinned || !seenSnap.has(p.id)) {
        unseen.push(p);
      } else {
        hidden += 1;
      }
    }
    if (unseen.length === 0) {
      return { visiblePosts: rankedPosts, hiddenSeenCount: 0 };
    }
    return { visiblePosts: unseen, hiddenSeenCount: hidden };
  }, [rankedPosts, currentUserId, showSeenPosts]);

  useEffect(() => {
    function closeOnOutside() {
      setOpenMenuPostId(null);
    }
    if (openMenuPostId) {
      window.addEventListener('click', closeOnOutside);
      return () => window.removeEventListener('click', closeOnOutside);
    }
  }, [openMenuPostId]);

  function stopAllVideos(exceptPostId?: string | null) {
    Object.entries(videoRefs.current).forEach(([id, vid]) => {
      if (vid && id !== exceptPostId) {
        vid.pause();
      }
    });
  }

  // Track which single post card is most visible in viewport
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = (entry.target as HTMLElement).dataset.postId;
          if (!id) return;
          const ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
          ratiosRef.current[id] = ratio;
          if (ratio >= 0.45 && onRecordView && !viewedOnceRef.current.has(id)) {
            viewedOnceRef.current.add(id);
            onRecordView(id);
          }
        });
        let bestId: string | null = null;
        let bestRatio = 0;
        Object.entries(ratiosRef.current).forEach(([id, ratio]) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        });
        setActivePostId(bestRatio >= 0.45 ? bestId : null);
      },
      { threshold: [0, 0.25, 0.45, 0.6, 0.75, 0.9, 1] }
    );

    visiblePosts.forEach((p) => {
      const el = cardRefs.current[p.id];
      if (el) observer.observe(el);
    });

    return () => {
      observer.disconnect();
    };
  }, [visiblePosts]);

  // Pause everything when browser tab becomes hidden
  useEffect(() => {
    function onVisChange() {
      tabHiddenRef.current = document.hidden;
      if (document.hidden) {
        stopAllVideos(null);
      }
    }
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      stopAllVideos(null);
    };
  }, []);

  // Auto-play active post's video muted and pause previous posts
  useEffect(() => {
    if (paused || tabHiddenRef.current || !activePostId) {
      stopAllVideos(null);
      return;
    }

    const activePost = rankedPosts.find((p) => p.id === activePostId);
    if (!activePost) {
      stopAllVideos(null);
      return;
    }

    stopAllVideos(activePost.id);

    const media = activePost.media || [];
    const idx = Math.max(0, Math.min(carouselIdx[activePost.id] || 0, media.length - 1));
    const currentMedia = media[idx];

    if (currentMedia?.type === 'video') {
      const vid = videoRefs.current[activePost.id];
      if (vid) {
        vid.muted = true;
        vid.loop = true;
        vid.play().catch(() => {});
      }
    }
  }, [activePostId, paused, rankedPosts, carouselIdx]);

  function handleLikeClick(postId: string) {
    onToggleLike(postId);
    setLikePopId(postId);
    window.setTimeout(() => {
      setLikePopId((prev) => (prev === postId ? null : prev));
    }, 360);
  }

  function handleDoubleLike(post: PostItem) {
    if (!post.likedBy.includes(currentUserId)) {
      onToggleLike(post.id);
    }
    setHeartBurstId(post.id);
    setLikePopId(post.id);
    window.setTimeout(() => {
      setHeartBurstId((prev) => (prev === post.id ? null : prev));
      setLikePopId((prev) => (prev === post.id ? null : prev));
    }, 820);
  }

  async function handleShare(postId: string) {
    const url = `${window.location.origin}${window.location.pathname}#post-${postId}`;
    const ok = await copyToClipboard(url);
    onToast(ok ? 'Post link copied.' : 'Could not copy link.');
  }

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
      {announcements.length > 0 && onDismissAnnouncement && (
        <AnnouncementBanner
          announcements={announcements}
          dismissedIds={dismissedAnnouncementIds}
          onDismiss={onDismissAnnouncement}
        />
      )}

      <NotesAndStoriesBar
        currentUserId={currentUserId}
        users={users}
        notes={notes}
        stories={stories}
        onSaveNote={onSaveNote}
        onOpenCreateStory={onOpenCreateStory}
        onOpenStory={onOpenStory}
        onOpenChat={onOpenChat}
      />

      {visiblePosts.length === 0 ? (
        <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center feed-card-in">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] flex items-center justify-center mx-auto mb-3">
            <Camera className="w-6 h-6" />
          </div>
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            No posts yet
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-5">
            Share a photo or short video (up to 14 MB and 1 minute). Posts stay live for 10 days.
          </p>
          <button
            type="button"
            onClick={onOpenCreatePost}
            className="px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold tap-bounce"
          >
            Create First Post
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {visiblePosts.map((post, postIdx) => {
            const author: UserProfile = users[post.userId] || {
              id: post.userId,
              name: 'Ikirezi Member',
              username: 'member',
              verified: false,
              avatar: '',
              coverPhoto: null,
              bio: '',
              age: null,
              combination: '',
              followers: [],
              following: [],
              lastActive: post.createdAt,
            };
            const media = post.media || [];
            const idx = Math.max(0, Math.min(carouselIdx[post.id] || 0, media.length - 1));
            const currentMedia = media[idx];
            const isOwner = post.userId === currentUserId;
            const isClassmate =
              Boolean(me?.combination) &&
              author.combination === me?.combination &&
              !isOwner;
            const liked = post.likedBy.includes(currentUserId);
            const saved = post.bookmarkedBy.includes(currentUserId);
            const repostedByList = post.repostedBy || [];
            const iReposted = repostedByList.includes(currentUserId);
            const repostCount = Math.max(post.reposts || 0, repostedByList.length);
            const viewCount = (post.viewedBy || []).length;
            const reposterId = repostedByList.find((uid) => uid === currentUserId || (me?.following || []).includes(uid)) || repostedByList[0];
            const reposterUser = reposterId ? users[reposterId] : undefined;
            const menuOpen = openMenuPostId === post.id;

            return (
              <article
                key={post.id}
                id={`post-${post.id}`}
                data-post-id={post.id}
                ref={(el) => {
                  cardRefs.current[post.id] = el;
                }}
                style={{ animationDelay: `${Math.min(postIdx * 40, 240)}ms` }}
                className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800/80 rounded-2xl overflow-hidden feed-card-in"
              >
                {/* Repost indicator banner (original post stays under original author) */}
                {reposterUser && (
                  <div className="px-4 pt-2.5 pb-0 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <Repeat2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {reposterUser.id === currentUserId
                        ? 'You reposted'
                        : `${reposterUser.name} reposted`}
                      {repostedByList.length > 1 ? ` · +${repostedByList.length - 1} more` : ''}
                    </span>
                  </div>
                )}

                {/* Header */}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(author.id)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <UserAvatar src={author.avatar} name={author.name} size="sm" />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
                        {author.name}
                        {author.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {post.location ? `${post.location} · ` : ''}
                        {timeAgo(post.createdAt, nowTick)} · {daysLeftLabel(post.createdAt, nowTick)}
                        {isClassmate && ` · ${author.combination}`}
                        {post.repostedFrom && ` · Reposted @${post.repostedFrom.username}`}
                      </div>
                    </div>
                  </button>

                  {/* Three-dot menu (bottom sheet on phone, popover on tablet/desktop) */}
                  <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setOpenMenuPostId(menuOpen ? null : post.id)}
                      className="w-11 h-11 -mr-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center tap-bounce"
                      aria-label="Post options"
                    >
                      <MoreHorizontal className="w-5 h-5" />
                    </button>

                    {menuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-40 bg-black/45 sm:hidden"
                          onClick={() => setOpenMenuPostId(null)}
                        />
                        <div className="fixed inset-x-0 bottom-0 z-50 sm:absolute sm:inset-auto sm:right-0 sm:top-11 sm:z-30 sm:w-52 bg-white dark:bg-[#171E2E] border-t sm:border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-2xl shadow-2xl py-2 sm:py-1.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-1.5 menu-pop">
                          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-2 sm:hidden" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuPostId(null);
                              onOpenPostViewer(post.id);
                            }}
                            className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                          >
                            <ExternalLink className="w-4 h-4 text-slate-400" />
                            <span>Open Post</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuPostId(null);
                              onToggleBookmark(post.id);
                            }}
                            className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                          >
                            <Bookmark className="w-4 h-4 text-slate-400" />
                            <span>{saved ? 'Remove Saved' : 'Save Post'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuPostId(null);
                              handleShare(post.id);
                            }}
                            className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                          >
                            <Copy className="w-4 h-4 text-slate-400" />
                            <span>Copy Link</span>
                          </button>
                          {!isOwner ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  onOpenChat(author.id);
                                }}
                                className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                              >
                                <MessageSquareText className="w-4 h-4 text-slate-400" />
                                <span>Message Author</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  onOpenProfile(author.id);
                                }}
                                className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                              >
                                <User className="w-4 h-4 text-slate-400" />
                                <span>View Profile</span>
                              </button>
                              {isAdmin && (
                                <>
                                  <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPostId(null);
                                      setConfirmDeleteId(post.id);
                                    }}
                                    className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-3 sm:gap-2.5"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span>Admin Delete Post</span>
                                  </button>
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  onTogglePinPost(post.id);
                                }}
                                className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 sm:gap-2.5"
                              >
                                <Pin className="w-4 h-4 text-[#0066FF]" />
                                <span>{post.pinned ? 'Unpin Post' : 'Pin to Profile'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  onOpenEditPost(post.id);
                                }}
                                className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-50 dark:hover:bg-blue-950/30 flex items-center gap-3 sm:gap-2.5"
                              >
                                <Pencil className="w-4 h-4" />
                                <span>Edit Post</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  setConfirmDeleteId(post.id);
                                }}
                                className="w-full min-h-[46px] sm:min-h-[40px] px-5 sm:px-3.5 py-2.5 text-left text-sm sm:text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-3 sm:gap-2.5"
                              >
                                <Trash2 className="w-4 h-4" />
                                <span>Delete Post</span>
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Media */}
                {currentMedia && (
                  <div
                    className="relative bg-slate-100 dark:bg-slate-950 select-none cursor-pointer"
                    onDoubleClick={() => handleDoubleLike(post)}
                  >
                    {currentMedia.type === 'video' ? (
                      <div className="relative">
                        <video
                          ref={(el) => {
                            videoRefs.current[post.id] = el;
                          }}
                          src={currentMedia.src}
                          controls
                          playsInline
                          muted
                          loop
                          className="w-full max-h-[540px] bg-black"
                        />
                      </div>
                    ) : (
                      <img
                        src={currentMedia.src}
                        alt={post.caption.slice(0, 80)}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[540px] object-cover"
                      />
                    )}

                    {/* Carousel controls */}
                    {media.length > 1 && (
                      <>
                        <span className="absolute top-3 right-3 bg-black/65 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums">
                          {idx + 1}/{media.length}
                        </span>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCarouselIdx((prev) => ({ ...prev, [post.id]: idx - 1 }));
                            }}
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center tap-bounce"
                            aria-label="Previous image"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                        )}
                        {idx < media.length - 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCarouselIdx((prev) => ({ ...prev, [post.id]: idx + 1 }));
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center tap-bounce"
                            aria-label="Next image"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}

                    {/* Double-tap heart burst */}
                    {heartBurstId === post.id && (
                      <div className="absolute top-1/2 left-1/2 pointer-events-none z-20 heart-burst-anim">
                        <Heart className="w-24 h-24 fill-white text-white drop-shadow-2xl" />
                      </div>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="px-4 pt-3 pb-2 flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleLikeClick(post.id)}
                      className={`p-1 -ml-1 tap-bounce ${
                        likePopId === post.id ? 'like-pop' : ''
                      } ${
                        liked
                          ? 'text-red-500'
                          : 'text-slate-700 dark:text-slate-200 hover:text-red-500'
                      }`}
                      aria-label={liked ? 'Unlike post' : 'Like post'}
                    >
                      <Heart className={`w-6 h-6 ${liked ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenComments(post.id)}
                      className="p-1 inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-[#0066FF] tap-bounce"
                      aria-label={`View ${post.comments.length} comments`}
                    >
                      <MessageCircle className="w-6 h-6" />
                      {post.comments.length > 0 && (
                        <span className="text-xs font-semibold tabular-nums">
                          {post.comments.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRepost(post.id)}
                      className={`p-1 inline-flex items-center gap-1 tap-bounce ${
                        iReposted
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:text-emerald-600'
                      }`}
                      aria-label={iReposted ? 'Undo repost' : 'Repost'}
                      title={iReposted ? 'Remove repost' : 'Repost to your followers'}
                    >
                      <Repeat2 className="w-6 h-6" />
                      {repostCount > 0 && (
                        <span className="text-xs font-semibold tabular-nums">{repostCount}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShare(post.id)}
                      className="p-1 text-slate-700 dark:text-slate-200 hover:text-[#0066FF] tap-bounce"
                      aria-label="Share post link"
                    >
                      <Send className="w-5 h-5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(post.id)}
                    className={`p-1 -mr-1 tap-bounce ${
                      saved
                        ? 'text-[#0066FF] dark:text-[#60A5FA]'
                        : 'text-slate-700 dark:text-slate-200 hover:text-[#0066FF]'
                    }`}
                    aria-label={saved ? 'Remove bookmark' : 'Save post'}
                  >
                    <Bookmark className={`w-6 h-6 ${saved ? 'fill-current' : ''}`} />
                  </button>
                </div>

                {/* Body */}
                <div className="px-4 pb-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                      {post.likedBy.length} {post.likedBy.length === 1 ? 'like' : 'likes'}
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      <Eye className="w-3.5 h-3.5" />
                      <span>{viewCount} {viewCount === 1 ? 'view' : 'views'}</span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(author.id)}
                      className="font-semibold text-slate-900 dark:text-white mr-1.5 hover:underline"
                    >
                      {author.username}
                    </button>
                    <CaptionText
                      text={post.caption}
                      onHashtagClick={onSearchTag}
                      onMentionClick={(uname) => {
                        const match = Object.values(users).find(
                          (u) => u.username.toLowerCase() === uname.toLowerCase()
                        );
                        if (match) onOpenProfile(match.id);
                      }}
                    />
                  </p>

                  {/* Poll */}
                  {post.poll && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 space-y-2">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {post.poll.question}
                      </p>
                      <div className="space-y-1.5">
                        {post.poll.options.map((opt, oi) => {
                          const total = post.poll!.options.reduce(
                            (sum, o) => sum + (o.votes || 0),
                            0
                          );
                          const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0;
                          const myVote = post.poll!.votedBy[currentUserId];
                          const isMine = myVote === oi;
                          return (
                            <button
                              key={oi}
                              type="button"
                              onClick={() => onVotePoll(post.id, oi)}
                              className={`relative w-full text-left px-3 py-2 rounded-lg text-xs border overflow-hidden transition-colors flex items-center justify-between tap-bounce ${
                                isMine
                                  ? 'border-[#0066FF] bg-blue-50/70 dark:bg-blue-950/40 font-semibold'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              {myVote !== undefined && (
                                <span
                                  className="absolute inset-y-0 left-0 bg-[#0066FF]/10 dark:bg-[#3B82F6]/20 transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              )}
                              <span className="relative z-10 text-slate-800 dark:text-slate-100">
                                {opt.text}
                              </span>
                              <span className="relative z-10 font-semibold text-[#0066FF] dark:text-[#60A5FA] tabular-nums">
                                {myVote !== undefined ? `${pct}%` : 'Vote'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Quick reactions */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {REACTION_EMOJIS.map((em) => {
                      const list = post.reactions[em] || [];
                      const active = list.includes(currentUserId);
                      return (
                        <button
                          key={em}
                          type="button"
                          onClick={() => onReact(post.id, em)}
                          className={`px-2 py-1 rounded-full text-xs tap-bounce tabular-nums ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA] font-semibold'
                              : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                          }`}
                        >
                          {em} {list.length > 0 ? list.length : ''}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() => onOpenComments(post.id)}
                      className="hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      {post.comments.length === 0
                        ? 'Add a comment'
                        : `View all ${post.comments.length} ${
                            post.comments.length === 1 ? 'comment' : 'comments'
                          }`}
                    </button>
                    <span className="tabular-nums">{timeAgo(post.createdAt, nowTick)}</span>
                  </div>
                </div>
              </article>
            );
          })}

          {hiddenSeenCount > 0 && !showSeenPosts && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setShowSeenPosts(true)}
                className="px-4 py-2.5 rounded-full bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-[#0066FF] hover:text-[#0066FF] transition-colors tap-bounce"
              >
                Show {hiddenSeenCount} already viewed {hiddenSeenCount === 1 ? 'post' : 'posts'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Delete confirmation modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xl text-center modal-pop">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Delete this post?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-5">
              This will permanently remove it for everyone.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 tap-bounce"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmDeleteId;
                  setConfirmDeleteId(null);
                  onDeletePost(id);
                }}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold tap-bounce"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
