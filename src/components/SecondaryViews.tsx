import { ChangeEvent, FormEvent, useState } from 'react';
import {
  BadgeCheck,
  BadgeDollarSign,
  Bookmark,
  Camera,
  Heart,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  Pencil,
  Pin,
  Repeat2,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { formatLastSeen, timeAgo } from '../utils/media';
import type {
  AppNotification,
  PostItem,
  UserProfile,
  VerificationRequestItem,
} from '../types';

export function NotificationsView({
  notifications,
  users,
  onMarkAllRead,
  onOpenNotification,
}: {
  notifications: AppNotification[];
  users: Record<string, UserProfile>;
  onMarkAllRead: () => void;
  onOpenNotification: (notif: AppNotification) => void;
}) {
  function renderIcon(type: AppNotification['type']) {
    switch (type) {
      case 'message':
      case 'story_reply':
        return <MessageSquareText className="w-3.5 h-3.5 text-[#0066FF]" />;
      case 'like':
        return <Heart className="w-3.5 h-3.5 text-red-500" />;
      case 'comment':
        return <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />;
      case 'follow':
        return <UserPlus className="w-3.5 h-3.5 text-indigo-500" />;
      case 'repost':
        return <Repeat2 className="w-3.5 h-3.5 text-sky-500" />;
      case 'announcement':
        return <Megaphone className="w-3.5 h-3.5 text-amber-500" />;
      case 'verification':
        return <BadgeCheck className="w-3.5 h-3.5 text-[#0066FF]" />;
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
      <div className="flex items-baseline justify-between mb-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Notifications
        </h1>
        {notifications.some((n) => !n.read) && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-xs font-semibold text-[#0066FF] dark:text-[#60A5FA] hover:underline"
          >
            Mark all read
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800/80 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden feed-card-in">
        {notifications.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No notifications yet for this account.
          </div>
        ) : (
          notifications.map((n) => {
            const actor = users[n.actorId];
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onOpenNotification(n)}
                className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                  !n.read ? 'bg-blue-50/60 dark:bg-blue-950/25' : ''
                }`}
              >
                <div className="relative shrink-0">
                  <UserAvatar
                    src={actor?.avatar}
                    name={actor?.name || 'Member'}
                    size="md"
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white dark:bg-[#111622] shadow-sm flex items-center justify-center">
                    {renderIcon(n.type)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-800 dark:text-slate-200">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {actor?.name || 'Member'}
                    </span>{' '}
                    {n.text}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {timeAgo(n.createdAt)}
                  </p>
                </div>
                {!n.read && (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0066FF] shrink-0" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function ExploreView({
  currentUserId,
  users,
  posts,
  search,
  onSearchChange,
  onToggleFollow,
  onOpenChat,
  onOpenProfile,
  onOpenPostViewer,
}: {
  currentUserId: string;
  users: Record<string, UserProfile>;
  posts: PostItem[];
  search: string;
  onSearchChange: (val: string) => void;
  onToggleFollow: (userId: string) => void;
  onOpenChat: (userId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenPostViewer: (postId: string) => void;
}) {
  const me = users[currentUserId];
  const myCombo = me?.combination || '';
  const q = search.trim().toLowerCase();

  const classmates = myCombo
    ? Object.values(users).filter(
        (u) =>
          u.id !== currentUserId &&
          u.combination === myCombo &&
          (!q ||
            u.name.toLowerCase().includes(q) ||
            u.username.toLowerCase().includes(q))
      )
    : [];

  const matchedUsers = Object.values(users)
    .filter(
      (u) =>
        u.id !== currentUserId &&
        !(myCombo && u.combination === myCombo) &&
        (!q ||
          u.name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          (u.combination || '').toLowerCase().includes(q))
    );

  const matchedPosts = posts.filter((p) => {
    if (!q) return true;
    const author = users[p.userId];
    return (
      p.caption.toLowerCase().includes(q) ||
      p.location.toLowerCase().includes(q) ||
      (author?.combination || '').toLowerCase().includes(q) ||
      author?.name.toLowerCase().includes(q) ||
      author?.username.toLowerCase().includes(q)
    );
  });

  function renderUserCard(u: UserProfile, isClassmate: boolean) {
    const isFollowing = u.followers.includes(currentUserId);
    return (
      <div
        key={u.id}
        className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3 feed-card-in"
      >
        <button
          type="button"
          onClick={() => onOpenProfile(u.id)}
          className="flex items-center gap-3 min-w-0 text-left"
        >
          <UserAvatar src={u.avatar} name={u.name} size="md" />
          <div className="min-w-0">
            <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
              {u.name}
              {u.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              @{u.username}
              {u.combination ? ` · ${u.combination}` : ''}
              {isClassmate ? ' · Classmate' : ''}
            </div>
          </div>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenChat(u.id)}
            className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-100 dark:hover:bg-blue-950 flex items-center justify-center tap-bounce"
            aria-label={`Message ${u.name}`}
            title={`Message ${u.name}`}
          >
            <MessageSquareText className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onToggleFollow(u.id)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold tap-bounce ${
              isFollowing
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                : 'bg-[#0066FF] hover:bg-[#1D4ED8] text-white'
            }`}
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight mb-3">
          Explore
        </h1>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search people, combinations, hashtags, or posts..."
            className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
          />
        </div>
      </div>

      {classmates.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold text-[#0066FF] dark:text-[#60A5FA]">
            Classmates in {myCombo} ({classmates.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {classmates.map((u) => renderUserCard(u, true))}
          </div>
        </div>
      )}

      {matchedUsers.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            People on Ikirezi ({matchedUsers.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {matchedUsers.map((u) => renderUserCard(u, false))}
          </div>
        </div>
      )}

      {classmates.length === 0 && matchedUsers.length === 0 && (
        <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No other accounts found yet. Share Ikirezi App so classmates appear here.
        </div>
      )}

      {matchedPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No matching posts found.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
          {matchedPosts.map((p) => {
            const first = p.media[0];
            if (!first) return null;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenPostViewer(p.id)}
                className="relative aspect-square rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-900 group tap-bounce"
              >
                {first.type === 'video' ? (
                  <video src={first.src} className="w-full h-full object-cover" />
                ) : (
                  <img
                    src={first.src}
                    alt={p.caption.slice(0, 60)}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ProfileView({
  profileId,
  officialProfileId,
  currentUserId,
  users,
  posts,
  onlineUserIds,
  onSelectProfile,
  onToggleFollow,
  onOpenChat,
  onOpenEditProfile,
  onUploadCoverPhoto,
  onDeleteCoverPhoto,
  onOpenPostViewer,
  onOpenEditPost,
  onDeletePost,
  onTogglePinPost,
  verificationRequest,
  onRequestVerification,
  onOpenMonetize,
}: {
  profileId: string;
  officialProfileId?: string | null;
  currentUserId: string;
  users: Record<string, UserProfile>;
  posts: PostItem[];
  onlineUserIds: string[];
  onSelectProfile: (userId: string) => void;
  onToggleFollow: (userId: string) => void;
  onOpenChat: (userId: string) => void;
  onOpenEditProfile: () => void;
  onUploadCoverPhoto: (file: File) => void;
  onDeleteCoverPhoto: () => void;
  onOpenPostViewer: (postId: string) => void;
  onOpenEditPost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  onTogglePinPost: (postId: string) => void;
  verificationRequest?: VerificationRequestItem | null;
  onRequestVerification?: (reason: string) => Promise<void>;
  onOpenMonetize?: () => void;
}) {
  const [verifyFormOpen, setVerifyFormOpen] = useState(false);
  const [verifyReason, setVerifyReason] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [followSearch, setFollowSearch] = useState('');

  const user =
    users[profileId] ||
    (officialProfileId ? users[officialProfileId] : null) ||
    users[currentUserId];
  if (!user) return null;

  const isMe = user.id === currentUserId;
  const isFollowing = user.followers.includes(currentUserId);
  const online = onlineUserIds.includes(user.id);
  const followerIds = user.followers || [];
  const followingIds = user.following || [];
  const activeFollowIds =
    followModalTab === 'followers'
      ? followerIds
      : followModalTab === 'following'
        ? followingIds
        : [];
  const qFollow = followSearch.trim().toLowerCase();
  const visibleFollowList = activeFollowIds
    .map((id) => ({
      id,
      profile:
        users[id] || {
          id,
          name: 'Ikirezi Member',
          username: id.slice(0, 8),
          verified: false,
          avatar: '',
          coverPhoto: null,
          bio: '',
          age: null,
          combination: '',
          followers: [],
          following: [],
          lastActive: 0,
        },
      isLoaded: Boolean(users[id]),
    }))
    .filter(({ profile }) => {
      if (!qFollow) return true;
      return (
        profile.name.toLowerCase().includes(qFollow) ||
        profile.username.toLowerCase().includes(qFollow) ||
        (profile.combination || '').toLowerCase().includes(qFollow)
      );
    });

  async function handleVerifySubmit(e: FormEvent) {
    e.preventDefault();
    if (!onRequestVerification) return;
    setVerifyBusy(true);
    try {
      await onRequestVerification(verifyReason.trim());
      setVerifyFormOpen(false);
      setVerifyReason('');
    } finally {
      setVerifyBusy(false);
    }
  }
  const userPosts = posts
    .filter((p) => p.userId === user.id)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
  const savedPosts = isMe
    ? posts.filter((p) => p.bookmarkedBy.includes(currentUserId))
    : [];

  function handleCoverFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) onUploadCoverPhoto(file);
    e.target.value = '';
  }

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      <div className="flex gap-1.5 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-xl w-fit">
        {officialProfileId && users[officialProfileId] && officialProfileId !== currentUserId && (
          <button
            type="button"
            onClick={() => onSelectProfile(officialProfileId)}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap tap-bounce ${
              user.id === officialProfileId
                ? 'bg-white dark:bg-[#111622] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>Lycée de Ruhango</span>
            <VerifiedBadge className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onSelectProfile(currentUserId)}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap tap-bounce ${
            user.id === currentUserId
              ? 'bg-white dark:bg-[#111622] text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>{officialProfileId === currentUserId ? 'Lycée de Ruhango' : 'My Profile'}</span>
          {officialProfileId === currentUserId && <VerifiedBadge className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden feed-card-in">
        {/* Profile cover photo with Edit & Delete controls for owner */}
        <div className="h-40 sm:h-52 relative bg-gradient-to-r from-[#0066FF] to-[#1D4ED8] overflow-hidden group">
          {user.coverPhoto && (
            <img
              src={user.coverPhoto}
              alt={`${user.name} cover`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent pointer-events-none" />

          {isMe && (
            <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
              <label className="px-3 py-1.5 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-sm text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer tap-bounce">
                <Camera className="w-3.5 h-3.5" />
                <span>{user.coverPhoto ? 'Edit Cover' : 'Add Cover'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverFile}
                  className="hidden"
                />
              </label>
              {user.coverPhoto && (
                <button
                  type="button"
                  onClick={onDeleteCoverPhoto}
                  className="px-3 py-1.5 rounded-xl bg-red-600/85 hover:bg-red-700 backdrop-blur-sm text-white text-xs font-semibold flex items-center gap-1.5 tap-bounce"
                  aria-label="Delete cover photo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 pb-6">
          <div className="flex flex-wrap items-end justify-between -mt-12 mb-4 gap-3 relative z-10">
            <div className="rounded-full p-1 bg-white dark:bg-[#111622]">
              <UserAvatar src={user.avatar} name={user.name} size="xl" online={online} />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {isMe ? (
                <>
                  {!user.verified && onRequestVerification && (
                    verificationRequest?.status === 'pending' ? (
                      <span className="px-3.5 py-2 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400">
                        Verification Pending
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setVerifyFormOpen((v) => !v)}
                        className="px-3.5 py-2 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-100 flex items-center gap-1.5 tap-bounce"
                      >
                        <BadgeCheck className="w-3.5 h-3.5" />
                        <span>Request Verified</span>
                      </button>
                    )
                  )}
                  {user.monetized && onOpenMonetize && (
                    <button
                      type="button"
                      onClick={onOpenMonetize}
                      className="px-3.5 py-2 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 tap-bounce"
                    >
                      <BadgeDollarSign className="w-3.5 h-3.5" />
                      <span>Monetize</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenEditProfile}
                    className="px-4 py-2 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 tap-bounce"
                  >
                    Edit Profile & Security
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleFollow(user.id)}
                    className={`px-4 py-2 rounded-full text-xs font-semibold tap-bounce ${
                      isFollowing
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                        : 'bg-[#0066FF] hover:bg-[#1D4ED8] text-white'
                    }`}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenChat(user.id)}
                    className="px-4 py-2 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-100 dark:hover:bg-blue-950 tap-bounce"
                  >
                    Message
                  </button>
                </>
              )}
            </div>
          </div>

          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            {user.name}
            {user.verified && <VerifiedBadge className="w-5 h-5" />}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            @{user.username}
            {user.combination ? ` · ${user.combination}` : ''}
            {user.age ? ` · ${user.age} yrs` : ''}
            {` · ${formatLastSeen(online, user.lastActive)}`}
          </p>
          {user.bio && (
            <p className="text-sm text-slate-700 dark:text-slate-300 mt-3 max-w-xl leading-relaxed">
              {user.bio}
            </p>
          )}

          {isMe && verifyFormOpen && !user.verified && (
            <form
              onSubmit={handleVerifySubmit}
              className="mt-4 p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200 dark:border-blue-800/60 space-y-2.5"
            >
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <BadgeCheck className="w-4 h-4 text-[#0066FF]" />
                <span>Request Official Verified Badge</span>
              </p>
              <input
                type="text"
                value={verifyReason}
                onChange={(e) => setVerifyReason(e.target.value)}
                maxLength={400}
                placeholder="Tell the admin your role or reason (e.g. Class Prefect, Club Leader)..."
                className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                required
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={verifyBusy}
                  className="px-4 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold tap-bounce"
                >
                  {verifyBusy ? 'Sending...' : 'Submit Request'}
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyFormOpen(false)}
                  className="px-3 py-1.5 rounded-xl text-xs text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="flex items-center gap-6 py-4 my-4 border-y border-slate-100 dark:border-slate-800 text-sm tabular-nums">
            <div>
              <span className="font-bold text-slate-900 dark:text-white">
                {userPosts.length}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400">Posts</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setFollowSearch('');
                setFollowModalTab('followers');
              }}
              className="hover:opacity-75 transition-opacity text-left tap-bounce cursor-pointer"
              aria-label={`View ${followerIds.length} followers`}
            >
              <span className="font-bold text-slate-900 dark:text-white">
                {followerIds.length}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400 underline decoration-slate-300 dark:decoration-slate-700 underline-offset-4">
                Followers
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFollowSearch('');
                setFollowModalTab('following');
              }}
              className="hover:opacity-75 transition-opacity text-left tap-bounce cursor-pointer"
              aria-label={`View ${followingIds.length} following`}
            >
              <span className="font-bold text-slate-900 dark:text-white">
                {followingIds.length}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400 underline decoration-slate-300 dark:decoration-slate-700 underline-offset-4">
                Following
              </span>
            </button>
          </div>

          {/* Posts grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {userPosts.length === 0 ? (
              <div className="col-span-full py-8 text-center text-xs text-slate-400">
                No posts yet.
              </div>
            ) : (
              userPosts.map((p) => {
                const first = p.media[0];
                if (!first) return null;
                return (
                  <div
                    key={p.id}
                    className="relative aspect-square rounded-xl overflow-hidden bg-slate-900 group border border-slate-200 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPostViewer(p.id)}
                      className="w-full h-full block"
                    >
                      {first.type === 'video' ? (
                        <video src={first.src} className="w-full h-full object-cover" />
                      ) : (
                        <img
                          src={first.src}
                          alt={p.caption.slice(0, 60)}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                    </button>
                    {p.pinned && (
                      <span className="absolute top-2 left-2 bg-[#0066FF] text-white text-[10px] font-semibold px-2 py-0.5 rounded-md">
                        Pinned
                      </span>
                    )}
                    {isMe && (
                      <div className="absolute top-2 right-2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinPost(p.id);
                          }}
                          className="w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center tap-bounce"
                          aria-label="Pin post"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenEditPost(p.id);
                          }}
                          className="w-7 h-7 rounded-full bg-[#0066FF] hover:bg-[#1D4ED8] text-white flex items-center justify-center tap-bounce"
                          aria-label="Edit post"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeletePost(p.id);
                          }}
                          className="w-7 h-7 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center tap-bounce"
                          aria-label="Delete post"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Saved posts section (owner only) */}
        {isMe && (
          <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mb-3">
              <Bookmark className="w-3.5 h-3.5 text-[#0066FF]" />
              <span>Saved Posts ({savedPosts.length})</span>
            </h2>
            {savedPosts.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Bookmarked posts appear here.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {savedPosts.map((p) => {
                  const first = p.media[0];
                  if (!first) return null;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenPostViewer(p.id)}
                      className="aspect-square rounded-xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 tap-bounce"
                    >
                      {first.type === 'video' ? (
                        <video src={first.src} className="w-full h-full object-cover" />
                      ) : (
                        <img
                          src={first.src}
                          alt={p.caption.slice(0, 60)}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Followers / Following List Modal */}
      {followModalTab && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setFollowModalTab(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[82vh] flex flex-col modal-pop"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                  {user.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  @{user.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFollowModalTab(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
                aria-label="Close list"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <button
                type="button"
                onClick={() => setFollowModalTab('followers')}
                className={`py-3 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
                  followModalTab === 'followers'
                    ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA]'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Followers ({followerIds.length})
              </button>
              <button
                type="button"
                onClick={() => setFollowModalTab('following')}
                className={`py-3 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
                  followModalTab === 'following'
                    ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA]'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Following ({followingIds.length})
              </button>
            </div>

            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800/80">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={followSearch}
                  onChange={(e) => setFollowSearch(e.target.value)}
                  placeholder={`Search ${followModalTab}...`}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
              {visibleFollowList.length === 0 ? (
                <div className="py-12 px-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                    <Users className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {followSearch.trim()
                      ? 'No matching people found'
                      : followModalTab === 'followers'
                        ? 'No followers yet'
                        : 'Not following anyone yet'}
                  </p>
                </div>
              ) : (
                visibleFollowList.map(({ id, profile, isLoaded }) => {
                  const isSelf = id === currentUserId;
                  const iFollowThis = (users[id]?.followers || []).includes(currentUserId);
                  return (
                    <div
                      key={id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFollowModalTab(null);
                          onSelectProfile(id);
                        }}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <UserAvatar
                          src={profile.avatar}
                          name={profile.name}
                          size="md"
                          online={onlineUserIds.includes(id)}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
                            <span className="truncate">{profile.name}</span>
                            {profile.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{profile.username}
                            {profile.combination ? ` · ${profile.combination}` : ''}
                            {!isLoaded ? ' · Loading...' : ''}
                          </div>
                        </div>
                      </button>

                      {!isSelf && isLoaded && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setFollowModalTab(null);
                              onOpenChat(id);
                            }}
                            className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-100 flex items-center justify-center tap-bounce"
                            aria-label={`Message ${profile.name}`}
                          >
                            <MessageSquareText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFollow(id)}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold tap-bounce ${
                              iFollowThis
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                                : 'bg-[#0066FF] hover:bg-[#1D4ED8] text-white'
                            }`}
                          >
                            {iFollowThis ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
