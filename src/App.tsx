import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CircleUser,
  Compass,
  Home,
  LogOut,
  MessageSquareText,
  Moon,
  Plus,
  PlusCircle,
  Sun,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { BrandEmblem, UserAvatar, VerifiedBadge } from './components/BrandMark';
import { MessagesView } from './components/MessagesView';
import { FeedView } from './components/FeedView';
import { StoryViewerModal } from './components/StoriesBar';
import {
  ExploreView,
  NotificationsView,
  ProfileView,
} from './components/SecondaryViews';
import {
  CommentsModal,
  CreatePostModal,
  CreateStoryModal,
  EditPostModal,
  EditProfileModal,
  LightboxModal,
  PostViewerModal,
} from './components/Modals';
import { compressImage } from './utils/media';
import {
  auth,
  changeUserPassword,
  firebaseSignOut,
  subscribeToAuthState,
  syncUserMetaToFirestore,
} from './lib/firebase';
import {
  buildUserProfileFromFirebase,
  EMPTY_MAILBOX,
  loadLocalStore,
  sanitizeAge,
  sanitizeCombination,
  sanitizeUsername,
  saveLocalStore,
} from './utils/localState';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import type {
  AppNotification,
  AppTab,
  ChatMessage,
  Mailbox,
  PostAudio,
  PostComment,
  PostItem,
  PostMediaItem,
  StoryItem,
  UserProfile,
} from './types';

interface ToastItem {
  id: number;
  text: string;
}

const THEME_KEY = 'lruh_chat_theme';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState<boolean>(true);

  const [users, setUsers] = useState<Record<string, UserProfile>>({});
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [mailbox, setMailbox] = useState<Mailbox>(EMPTY_MAILBOX);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [typingUserIds] = useState<string[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>('feed');
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string>('lycee_de_ruhango');
  const [exploreSearch, setExploreSearch] = useState('');

  const [storyViewerIdx, setStoryViewerIdx] = useState<number>(-1);
  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [commentPostId, setCommentPostId] = useState<string | null>(null);
  const [editPostId, setEditPostId] = useState<string | null>(null);
  const [viewerPostId, setViewerPostId] = useState<string | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const allMailboxesRef = useRef<Record<string, Mailbox>>({});
  const hydratingRef = useRef<boolean>(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const hydrateUserSession = useCallback((user: UserProfile) => {
    hydratingRef.current = true;
    const store = loadLocalStore();
    const mergedUser: UserProfile = {
      ...user,
      ...(store.users[user.id] || {}),
      id: user.id,
      provider: user.provider || store.users[user.id]?.provider || 'password',
      lastActive: Date.now(),
    };
    store.users[mergedUser.id] = mergedUser;
    if (!store.mailboxes[mergedUser.id]) {
      store.mailboxes[mergedUser.id] = { chats: {}, notifications: [] };
    }
    allMailboxesRef.current = store.mailboxes;
    saveLocalStore(store);

    setCurrentUser(mergedUser);
    setUsers(store.users);
    setStories(store.stories);
    setPosts(store.posts);
    setNotes(store.notes);
    setMailbox(store.mailboxes[mergedUser.id] || EMPTY_MAILBOX);
    setOnlineUserIds([mergedUser.id]);
    setProfileId((prev) => (store.users[prev] ? prev : mergedUser.id));

    window.setTimeout(() => {
      hydratingRef.current = false;
    }, 0);
  }, []);

  useEffect(() => {
    const unsub = subscribeToAuthState((fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setActivePeerId(null);
        setMailbox(EMPTY_MAILBOX);
        setOnlineUserIds([]);
        setBooting(false);
        return;
      }
      const store = loadLocalStore();
      const profile = buildUserProfileFromFirebase(
        fbUser,
        undefined,
        store.users[fbUser.uid]
      );
      hydrateUserSession(profile);
      setBooting(false);
    });
    return unsub;
  }, [hydrateUserSession]);

  useEffect(() => {
    if (!currentUser || hydratingRef.current) return;
    allMailboxesRef.current[currentUser.id] = mailbox;
    saveLocalStore({
      users,
      stories,
      posts,
      notes,
      mailboxes: allMailboxesRef.current,
      onlineUserIds: [],
    });
  }, [currentUser, users, stories, posts, notes, mailbox]);

  const unreadMsgCount = useMemo(
    () =>
      Object.values(mailbox.chats).reduce((sum, ch) => sum + (ch.unread || 0), 0),
    [mailbox.chats]
  );

  const unreadNotifCount = useMemo(
    () => mailbox.notifications.filter((n) => !n.read).length,
    [mailbox.notifications]
  );

  useEffect(() => {
    const total = unreadMsgCount + unreadNotifCount;
    document.title = total > 0 ? `(${total}) Lycée de Ruhango` : 'Lycée de Ruhango';
  }, [unreadMsgCount, unreadNotifCount]);

  function handleAuthenticated(user: UserProfile, message?: string) {
    hydrateUserSession(user);
    setActiveTab('feed');
    setActivePeerId(null);
    if (message) showToast(message);
  }

  async function handleLogout() {
    try {
      await firebaseSignOut();
    } catch {
      // Clear local session state even if network is offline
    }
    setCurrentUser(null);
    setActivePeerId(null);
    setMailbox(EMPTY_MAILBOX);
    setOnlineUserIds([]);
    document.title = 'Lycée de Ruhango';
  }

  function handleSelectPeer(peerId: string | null) {
    setActivePeerId(peerId);
    if (!peerId) return;
    setMailbox((prev) => {
      const existing = prev.chats[peerId];
      if (!existing || existing.unread === 0) return prev;
      return {
        ...prev,
        chats: {
          ...prev.chats,
          [peerId]: {
            ...existing,
            unread: 0,
            messages: existing.messages.map((m) => ({ ...m, seen: true })),
          },
        },
      };
    });
  }

  function handleOpenChat(peerId: string) {
    if (!currentUser || peerId === currentUser.id) return;
    setActiveTab('messages');
    handleSelectPeer(peerId);
  }

  function handleOpenProfile(uid: string) {
    setProfileId(uid);
    setActiveTab('profile');
  }

  async function handleSendMessage(payload: {
    receiverId: string;
    text: string;
    image?: string | null;
    sticker?: string | null;
    replyTo?: string | null;
    isStoryReply?: boolean;
  }) {
    if (!currentUser) return;
    const now = Date.now();
    const msg: ChatMessage = {
      id: makeId('m'),
      sender: currentUser.id,
      receiver: payload.receiverId,
      text: (payload.text || '').trim().slice(0, 1500),
      image: payload.image || null,
      sticker: payload.sticker || null,
      replyTo: payload.replyTo || null,
      time: formatClock(now),
      createdAt: now,
      seen: false,
    };

    const receiverBox = allMailboxesRef.current[payload.receiverId] || {
      chats: {},
      notifications: [],
    };
    const receiverThread = receiverBox.chats[currentUser.id] || { unread: 0, messages: [] };
    allMailboxesRef.current[payload.receiverId] = {
      chats: {
        ...receiverBox.chats,
        [currentUser.id]: {
          unread: (receiverThread.unread || 0) + 1,
          messages: [...receiverThread.messages, msg],
        },
      },
      notifications: [
        {
          id: makeId('n'),
          type: (payload.isStoryReply ? 'story_reply' : 'message') as AppNotification['type'],
          actorId: currentUser.id,
          text: payload.isStoryReply ? 'replied to your story.' : 'sent you a message.',
          refId: msg.id,
          createdAt: now,
          read: false,
        },
        ...receiverBox.notifications,
      ].slice(0, 60),
    };

    setMailbox((prev) => {
      const thread = prev.chats[payload.receiverId] || { unread: 0, messages: [] };
      return {
        ...prev,
        chats: {
          ...prev.chats,
          [payload.receiverId]: {
            unread: 0,
            messages: [...thread.messages, msg],
          },
        },
      };
    });
  }

  async function handleDeleteMessage(peerId: string, messageId: string) {
    if (!currentUser) return;
    setMailbox((prev) => {
      const thread = prev.chats[peerId];
      if (!thread) return prev;
      return {
        ...prev,
        chats: {
          ...prev.chats,
          [peerId]: {
            ...thread,
            messages: thread.messages.filter((m) => m.id !== messageId),
          },
        },
      };
    });
    const receiverBox = allMailboxesRef.current[peerId];
    if (receiverBox?.chats[currentUser.id]) {
      allMailboxesRef.current[peerId] = {
        ...receiverBox,
        chats: {
          ...receiverBox.chats,
          [currentUser.id]: {
            ...receiverBox.chats[currentUser.id],
            messages: receiverBox.chats[currentUser.id].messages.filter(
              (m) => m.id !== messageId
            ),
          },
        },
      };
    }
  }

  function handleTyping(_peerId: string, _isTyping: boolean) {
    // Local-only mode on static hosting
  }

  async function handleToggleFollow(targetId: string) {
    if (!currentUser || targetId === currentUser.id) return;
    setUsers((prev) => {
      const me = prev[currentUser.id];
      const target = prev[targetId];
      if (!me || !target) return prev;
      const isFollowing = target.followers.includes(currentUser.id);
      const nextMe: UserProfile = {
        ...me,
        following: isFollowing
          ? me.following.filter((id) => id !== targetId)
          : [...me.following, targetId],
      };
      const nextTarget: UserProfile = {
        ...target,
        followers: isFollowing
          ? target.followers.filter((id) => id !== currentUser.id)
          : [...target.followers, currentUser.id],
      };
      setCurrentUser(nextMe);
      return {
        ...prev,
        [currentUser.id]: nextMe,
        [targetId]: nextTarget,
      };
    });
  }

  async function handleSaveNote(text: string) {
    if (!currentUser) return;
    setNotes((prev) => {
      const next = { ...prev };
      if (text) next[currentUser.id] = text;
      else delete next[currentUser.id];
      return next;
    });
    showToast(text ? 'Note updated.' : 'Note cleared.');
  }

  async function handlePublishStory(payload: {
    mediaType: 'image' | 'video';
    src: string;
    caption: string;
  }) {
    if (!currentUser) return;
    const story: StoryItem = {
      id: makeId('s'),
      userId: currentUser.id,
      mediaType: payload.mediaType,
      src: payload.src,
      caption: (payload.caption || '').trim().slice(0, 240),
      createdAt: Date.now(),
      seenBy: [currentUser.id],
      likedBy: [],
    };
    setStories((prev) => [story, ...prev]);
    showToast('Story published! Expires in 24 hours.');
  }

  async function handleMarkStorySeen(storyId: string) {
    if (!currentUser) return;
    setStories((prev) =>
      prev.map((s) =>
        s.id === storyId && !s.seenBy.includes(currentUser.id)
          ? { ...s, seenBy: [...s.seenBy, currentUser.id] }
          : s
      )
    );
  }

  async function handleToggleStoryLike(storyId: string) {
    if (!currentUser) return;
    setStories((prev) =>
      prev.map((s) => {
        if (s.id !== storyId) return s;
        const liked = s.likedBy.includes(currentUser.id);
        return {
          ...s,
          likedBy: liked
            ? s.likedBy.filter((id) => id !== currentUser.id)
            : [...s.likedBy, currentUser.id],
        };
      })
    );
  }

  async function handleEditStoryCaption(storyId: string, caption: string) {
    if (!currentUser) return;
    setStories((prev) =>
      prev.map((s) =>
        s.id === storyId && s.userId === currentUser.id ? { ...s, caption } : s
      )
    );
    showToast('Story caption updated.');
  }

  async function handleDeleteStory(storyId: string) {
    if (!currentUser) return;
    setStories((prev) =>
      prev.filter((s) => !(s.id === storyId && s.userId === currentUser.id))
    );
    showToast('Story deleted.');
  }

  async function handlePublishPost(payload: {
    media: PostMediaItem[];
    caption: string;
    location: string;
    audio: PostAudio | null;
    poll: { question: string; options: { text: string }[] } | null;
  }) {
    if (!currentUser) return;
    const post: PostItem = {
      id: makeId('p'),
      userId: currentUser.id,
      location: (payload.location || 'Ruhango, Rwanda').trim().slice(0, 80),
      media: payload.media,
      audio: payload.audio,
      poll: payload.poll
        ? {
            question: payload.poll.question,
            options: payload.poll.options.map((o) => ({ text: o.text, votes: 0 })),
            votedBy: {},
          }
        : null,
      reactions: {},
      reposts: 0,
      repostedFrom: null,
      pinned: false,
      caption: (payload.caption || '').trim().slice(0, 1200),
      likedBy: [],
      bookmarkedBy: [],
      createdAt: Date.now(),
      comments: [],
    };
    setPosts((prev) => [post, ...prev]);
    setActiveTab('feed');
    showToast('Post published! Live for 10 days.');
  }

  function handleToggleLike(postId: string) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const liked = p.likedBy.includes(currentUser.id);
        return {
          ...p,
          likedBy: liked
            ? p.likedBy.filter((id) => id !== currentUser.id)
            : [...p.likedBy, currentUser.id],
        };
      })
    );
  }

  function handleToggleBookmark(postId: string) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const saved = p.bookmarkedBy.includes(currentUser.id);
        return {
          ...p,
          bookmarkedBy: saved
            ? p.bookmarkedBy.filter((id) => id !== currentUser.id)
            : [...p.bookmarkedBy, currentUser.id],
        };
      })
    );
  }

  function handleReact(postId: string, emoji: string) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const list = p.reactions[emoji] || [];
        const has = list.includes(currentUser.id);
        return {
          ...p,
          reactions: {
            ...p.reactions,
            [emoji]: has
              ? list.filter((id) => id !== currentUser.id)
              : [...list, currentUser.id],
          },
        };
      })
    );
  }

  async function handleRepost(postId: string) {
    if (!currentUser) return;
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const origAuthor = users[target.userId];
    const clone: PostItem = {
      ...target,
      id: makeId('p'),
      userId: currentUser.id,
      pinned: false,
      reposts: 0,
      repostedFrom: {
        userId: target.userId,
        username: origAuthor?.username || 'member',
      },
      likedBy: [],
      bookmarkedBy: [],
      reactions: {},
      comments: [],
      createdAt: Date.now(),
    };
    setPosts((prev) => [
      clone,
      ...prev.map((p) => (p.id === postId ? { ...p, reposts: p.reposts + 1 } : p)),
    ]);
    showToast('Reposted to HOME.');
  }

  async function handleVotePoll(postId: string, optionIndex: number) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId || !p.poll || p.poll.votedBy[currentUser.id] !== undefined) {
          return p;
        }
        const options = p.poll.options.map((o, i) =>
          i === optionIndex ? { ...o, votes: o.votes + 1 } : o
        );
        return {
          ...p,
          poll: {
            ...p.poll,
            options,
            votedBy: { ...p.poll.votedBy, [currentUser.id]: optionIndex },
          },
        };
      })
    );
  }

  async function handleAddComment(postId: string, text: string, sticker?: string | null) {
    if (!currentUser) return;
    const comment: PostComment = {
      id: makeId('c'),
      userId: currentUser.id,
      userName: currentUser.name,
      userAvatar: currentUser.avatar,
      text: (text || '').trim().slice(0, 500),
      sticker: sticker || null,
      createdAt: Date.now(),
    };
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, comments: [...p.comments, comment] } : p
      )
    );
  }

  async function handleEditPost(
    postId: string,
    payload: { caption: string; location: string; audio?: PostAudio | null }
  ) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId && p.userId === currentUser.id
          ? {
              ...p,
              caption: payload.caption,
              location: payload.location,
              audio: payload.audio !== undefined ? payload.audio : p.audio,
            }
          : p
      )
    );
    showToast('Post updated.');
  }

  async function handleDeletePost(postId: string) {
    if (!currentUser) return;
    setPosts((prev) =>
      prev.filter((p) => !(p.id === postId && p.userId === currentUser.id))
    );
    showToast('Post deleted.');
  }

  async function handleTogglePinPost(postId: string) {
    if (!currentUser) return;
    const target = posts.find((p) => p.id === postId && p.userId === currentUser.id);
    if (!target) return;
    const nextPin = !target.pinned;
    setPosts((prev) =>
      prev.map((p) =>
        p.userId === currentUser.id ? { ...p, pinned: p.id === postId ? nextPin : false } : p
      )
    );
    showToast(nextPin ? 'Post pinned.' : 'Post unpinned.');
  }

  async function handleMarkAllRead() {
    setMailbox((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  }

  async function handleOpenNotification(notif: AppNotification) {
    setMailbox((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notif.id ? { ...n, read: true } : n
      ),
    }));
    if (notif.type === 'message' || notif.type === 'story_reply') {
      handleOpenChat(notif.actorId);
    } else if (notif.type === 'follow') {
      handleOpenProfile(notif.actorId);
    } else {
      setActiveTab('feed');
      if (notif.refId) setViewerPostId(notif.refId);
    }
  }

  async function handleSaveProfile(payload: {
    name: string;
    username: string;
    bio: string;
    avatar: string;
    coverPhoto: string | null;
    age: number | null;
    combination: string;
  }) {
    if (!currentUser) return;
    const updated: UserProfile = {
      ...currentUser,
      name: payload.name.trim().slice(0, 80) || currentUser.name,
      username: sanitizeUsername(payload.username, currentUser.username),
      bio: payload.bio.trim().slice(0, 240),
      avatar: payload.avatar,
      coverPhoto: payload.coverPhoto,
      age: sanitizeAge(payload.age),
      combination: sanitizeCombination(payload.combination),
      lastActive: Date.now(),
    };
    setCurrentUser(updated);
    setUsers((prev) => ({ ...prev, [updated.id]: updated }));
    if (auth.currentUser) {
      syncUserMetaToFirestore(auth.currentUser, updated.combination || '').catch(() => {});
    }
    showToast('Profile saved.');
  }

  async function handleUploadCoverPhoto(file: File) {
    if (!currentUser) return;
    try {
      const compressed = await compressImage(file, 1280, 0.78);
      const updated: UserProfile = { ...currentUser, coverPhoto: compressed };
      setCurrentUser(updated);
      setUsers((prev) => ({ ...prev, [updated.id]: updated }));
      showToast('Cover photo updated.');
    } catch {
      showToast('Could not update cover photo.');
    }
  }

  async function handleDeleteCoverPhoto() {
    if (!currentUser) return;
    const updated: UserProfile = { ...currentUser, coverPhoto: null };
    setCurrentUser(updated);
    setUsers((prev) => ({ ...prev, [updated.id]: updated }));
    showToast('Cover photo deleted.');
  }

  async function handleChangePassword(currentPassword: string, newPassword: string) {
    await changeUserPassword(currentPassword, newPassword);
  }

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#070A10] flex items-center justify-center">
        <BrandEmblem className="w-12 h-12" />
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthView
          theme={theme}
          onToggleTheme={toggleTheme}
          onAuthenticated={handleAuthenticated}
          onToast={showToast}
        />
        <OfflineIndicator />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const commentPost = posts.find((p) => p.id === commentPostId) || null;
  const editPost = posts.find((p) => p.id === editPostId) || null;
  const viewerPost = posts.find((p) => p.id === viewerPostId) || null;

  // HOME comes first, then Messages!
  const navItems: {
    id: AppTab;
    label: string;
    icon: typeof Home;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      id: 'feed',
      label: 'HOME',
      icon: Home,
      onClick: () => setActiveTab('feed'),
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: MessageSquareText,
      badge: unreadMsgCount,
      onClick: () => setActiveTab('messages'),
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadNotifCount,
      onClick: () => setActiveTab('notifications'),
    },
    {
      id: 'explore',
      label: 'Explore',
      icon: Compass,
      onClick: () => setActiveTab('explore'),
    },
    {
      id: 'profile',
      label: 'Lycée de Ruhango',
      icon: CircleUser,
      onClick: () => handleOpenProfile('lycee_de_ruhango'),
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070A10] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop sidebar — icon emblem ONLY */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 xl:w-[272px] lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-[#111622] border-r border-slate-200 dark:border-slate-800/80 z-30 px-4 py-6 justify-between">
        <div>
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className="flex items-center px-2 mb-8 tap-bounce"
            aria-label="HOME"
          >
            <BrandEmblem className="w-11 h-11" />
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                activeTab === item.id &&
                (item.id !== 'profile' || profileId === 'lycee_de_ruhango');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-medium whitespace-nowrap tap-bounce ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA] font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                    {item.id === 'profile' && <VerifiedBadge className="w-3.5 h-3.5" />}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0066FF] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-5 space-y-2">
            <button
              type="button"
              onClick={() => setCreatePostOpen(true)}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white font-semibold text-sm tap-bounce"
            >
              <Plus className="w-4 h-4" />
              <span>Create Post</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateStoryOpen(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-100 dark:hover:bg-blue-950/70 font-semibold text-xs tap-bounce"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Add Story</span>
            </button>
          </div>
        </div>

        <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800/80">
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 tap-bounce"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-[#0066FF]" />
            )}
            <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenProfile(currentUser.id)}
            className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 text-left tap-bounce"
          >
            <UserAvatar
              src={currentUser.avatar}
              name={currentUser.name}
              size="sm"
              online={true}
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {currentUser.name}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                @{currentUser.username}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 tap-bounce"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile sticky top header (56px) — icon emblem ONLY */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className="flex items-center shrink-0 tap-bounce"
          aria-label="HOME"
        >
          <BrandEmblem className="w-9 h-9" />
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => setCreatePostOpen(true)}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 tap-bounce"
            aria-label="Create post"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center tap-bounce"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-[#0066FF]" />
            )}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-10 h-10 rounded-full hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-500 tap-bounce"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main view area */}
      <main
        className={`flex-1 lg:ml-64 xl:ml-[272px] ${
          activeTab === 'messages' ? 'pb-16 lg:pb-0' : 'pb-20 lg:pb-8'
        }`}
      >
        {activeTab === 'feed' && (
          <FeedView
            currentUserId={currentUser.id}
            users={users}
            posts={posts}
            stories={stories}
            notes={notes}
            paused={Boolean(viewerPostId || storyViewerIdx >= 0 || createPostOpen || createStoryOpen || commentPostId || editPostId)}
            onSaveNote={handleSaveNote}
            onOpenCreateStory={() => setCreateStoryOpen(true)}
            onOpenCreatePost={() => setCreatePostOpen(true)}
            onOpenStory={(idx) => setStoryViewerIdx(idx)}
            onToggleLike={handleToggleLike}
            onToggleBookmark={handleToggleBookmark}
            onReact={handleReact}
            onRepost={handleRepost}
            onVotePoll={handleVotePoll}
            onOpenComments={setCommentPostId}
            onOpenPostViewer={setViewerPostId}
            onOpenEditPost={setEditPostId}
            onDeletePost={handleDeletePost}
            onTogglePinPost={handleTogglePinPost}
            onOpenProfile={handleOpenProfile}
            onOpenChat={handleOpenChat}
            onSearchTag={(tag) => {
              setExploreSearch(tag);
              setActiveTab('explore');
            }}
            onToast={showToast}
          />
        )}

        {activeTab === 'messages' && (
          <MessagesView
            currentUserId={currentUser.id}
            users={users}
            mailbox={mailbox}
            onlineUserIds={onlineUserIds}
            typingUserIds={typingUserIds}
            activePeerId={activePeerId}
            onSelectPeer={handleSelectPeer}
            onSendMessage={handleSendMessage}
            onDeleteMessage={handleDeleteMessage}
            onTyping={handleTyping}
            onToggleFollow={handleToggleFollow}
            onOpenProfile={handleOpenProfile}
            onOpenLightbox={setLightboxSrc}
            onToast={showToast}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationsView
            notifications={mailbox.notifications}
            users={users}
            onMarkAllRead={handleMarkAllRead}
            onOpenNotification={handleOpenNotification}
          />
        )}

        {activeTab === 'explore' && (
          <ExploreView
            currentUserId={currentUser.id}
            users={users}
            posts={posts}
            search={exploreSearch}
            onSearchChange={setExploreSearch}
            onToggleFollow={handleToggleFollow}
            onOpenProfile={handleOpenProfile}
            onOpenPostViewer={setViewerPostId}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profileId={profileId}
            currentUserId={currentUser.id}
            users={users}
            posts={posts}
            onlineUserIds={onlineUserIds}
            onSelectProfile={setProfileId}
            onToggleFollow={handleToggleFollow}
            onOpenChat={handleOpenChat}
            onOpenEditProfile={() => setEditProfileOpen(true)}
            onUploadCoverPhoto={handleUploadCoverPhoto}
            onDeleteCoverPhoto={handleDeleteCoverPhoto}
            onOpenPostViewer={setViewerPostId}
            onOpenEditPost={setEditPostId}
            onDeletePost={handleDeletePost}
            onTogglePinPost={handleTogglePinPost}
          />
        )}
      </main>

      {/* Mobile bottom tab bar (64px) — HOME first, then Messages! */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-5 items-center px-1">
        <MobileNavBtn
          active={activeTab === 'feed'}
          label="HOME"
          onClick={() => setActiveTab('feed')}
        >
          <Home className="w-5 h-5" />
        </MobileNavBtn>
        <MobileNavBtn
          active={activeTab === 'messages'}
          label="Messages"
          badge={unreadMsgCount}
          onClick={() => setActiveTab('messages')}
        >
          <MessageSquareText className="w-5 h-5" />
        </MobileNavBtn>
        <MobileNavBtn
          active={activeTab === 'explore'}
          label="Explore"
          onClick={() => setActiveTab('explore')}
        >
          <Compass className="w-5 h-5" />
        </MobileNavBtn>
        <MobileNavBtn
          active={activeTab === 'notifications'}
          label="Alerts"
          badge={unreadNotifCount}
          onClick={() => setActiveTab('notifications')}
        >
          <Bell className="w-5 h-5" />
        </MobileNavBtn>
        <MobileNavBtn
          active={activeTab === 'profile'}
          label="Profile"
          onClick={() => handleOpenProfile(currentUser.id)}
        >
          <CircleUser className="w-5 h-5" />
        </MobileNavBtn>
      </nav>

      {/* Modals & viewers */}
      <StoryViewerModal
        stories={stories}
        activeIndex={storyViewerIdx}
        users={users}
        currentUserId={currentUser.id}
        onNavigate={setStoryViewerIdx}
        onClose={() => setStoryViewerIdx(-1)}
        onMarkSeen={handleMarkStorySeen}
        onToggleLike={handleToggleStoryLike}
        onEditCaption={handleEditStoryCaption}
        onDeleteStory={handleDeleteStory}
        onOpenProfile={handleOpenProfile}
        onOpenChat={handleOpenChat}
        onReply={async (story, text) => {
          await handleSendMessage({
            receiverId: story.userId,
            text,
            isStoryReply: true,
          });
          showToast('Story reply sent.');
        }}
      />

      <CreatePostModal
        open={createPostOpen}
        onClose={() => setCreatePostOpen(false)}
        onPublish={handlePublishPost}
        onToast={showToast}
      />

      <CreateStoryModal
        open={createStoryOpen}
        onClose={() => setCreateStoryOpen(false)}
        onPublish={handlePublishStory}
        onToast={showToast}
      />

      <CommentsModal
        post={commentPost}
        onClose={() => setCommentPostId(null)}
        onSubmit={handleAddComment}
      />

      <EditPostModal
        key={editPost?.id || 'edit-none'}
        post={editPost}
        onClose={() => setEditPostId(null)}
        onSave={handleEditPost}
        onToast={showToast}
      />

      <PostViewerModal
        post={viewerPost}
        currentUserId={currentUser.id}
        users={users}
        onClose={() => setViewerPostId(null)}
        onReact={handleReact}
        onToggleBookmark={handleToggleBookmark}
        onTogglePin={handleTogglePinPost}
        onOpenEdit={setEditPostId}
        onDelete={handleDeletePost}
        onSearchTag={(tag) => {
          setExploreSearch(tag);
          setActiveTab('explore');
        }}
        onToast={showToast}
      />

      <EditProfileModal
        key={editProfileOpen ? `open-${currentUser.coverPhoto || 'none'}` : 'closed'}
        open={editProfileOpen}
        user={currentUser}
        onClose={() => setEditProfileOpen(false)}
        onSaveProfile={handleSaveProfile}
        onChangePassword={handleChangePassword}
        onToast={showToast}
      />

      <LightboxModal src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      <OfflineIndicator />
      <ToastStack toasts={toasts} />
    </div>
  );
}

function MobileNavBtn({
  active,
  label,
  badge,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  badge?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center min-h-[48px] tap-bounce ${
        active
          ? 'text-[#0066FF] dark:text-[#60A5FA]'
          : 'text-slate-500 dark:text-slate-400'
      }`}
    >
      <div className="relative">
        {children}
        {badge !== undefined && badge > 0 && (
          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0066FF] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </div>
      <span className="text-[10px] font-medium mt-0.5 leading-none">{label}</span>
    </button>
  );
}

function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-4 right-4 z-[120] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="bg-slate-900 dark:bg-[#0066FF] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg pointer-events-auto msg-enter"
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
