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
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { BrandEmblem, UserAvatar, VerifiedBadge } from './components/BrandMark';
import { MessagesView } from './components/MessagesView';
import { FeedView } from './components/FeedView';
import { StoryViewerModal } from './components/StoriesBar';
import { AdminDashboard } from './components/AdminDashboard';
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
  isAdminEmail,
  reloadCurrentUser,
  resendVerificationEmail,
  subscribeToAuthState,
  syncUserMetaToFirestore,
} from './lib/firebase';
import {
  createAnnouncementInFirestore,
  decideVerificationInFirestore,
  deleteAnnouncementInFirestore,
  deleteMessageFromFirestore,
  deletePostFromFirestore,
  deleteStoryFromFirestore,
  fetchAnnouncementsFromFirestore,
  fetchPublicProfilesFromFirestore,
  fetchVerificationRequestsFromFirestore,
  runFirestoreRetentionCleanup,
  setVerifiedInFirestore,
  submitVerificationRequestToFirestore,
  syncMessageToFirestore,
  syncPostToFirestore,
  syncPublicProfileToFirestore,
  syncStoryToFirestore,
  uploadDataUrlToStorage,
} from './lib/firebaseSync';
import {
  applyRetentionPolicy,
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
  AnnouncementItem,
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
  VerificationRequestItem,
} from './types';

interface ToastItem {
  id: number;
  text: string;
}

const THEME_KEY = 'lruh_chat_theme';
const DISMISSED_ANN_KEY = 'ikirezi_dismissed_announcements';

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
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [booting, setBooting] = useState<boolean>(true);

  const [users, setUsers] = useState<Record<string, UserProfile>>({});
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequestItem[]>([]);
  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_ANN_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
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
    }, 3200);
  }, []);

  const refreshCloudData = useCallback(async (user: UserProfile) => {
    try {
      const [cloudProfiles, cloudAnnouncements, cloudRequests] = await Promise.all([
        fetchPublicProfilesFromFirestore(),
        fetchAnnouncementsFromFirestore(),
        fetchVerificationRequestsFromFirestore(),
      ]);

      if (cloudProfiles.length > 0) {
        setUsers((prev) => {
          const next = { ...prev };
          cloudProfiles.forEach((cp) => {
            if (!cp.id) return;
            const existing = next[cp.id];
            next[cp.id] = {
              id: cp.id,
              name: cp.name || existing?.name || 'Student',
              username: cp.username || existing?.username || 'student',
              verified: Boolean(cp.verified ?? existing?.verified),
              avatar: cp.avatar || existing?.avatar || '',
              coverPhoto: cp.coverPhoto ?? existing?.coverPhoto ?? null,
              bio: cp.bio ?? existing?.bio ?? '',
              age: cp.age ?? existing?.age ?? null,
              combination: cp.combination ?? existing?.combination ?? '',
              followers: existing?.followers || [],
              following: existing?.following || [],
              lastActive: cp.lastActive || existing?.lastActive || Date.now(),
              provider: existing?.provider,
              isAdmin: existing?.isAdmin || (cp.id === user.id ? user.isAdmin : false),
              email: existing?.email,
            };
          });
          return next;
        });
      }

      if (cloudAnnouncements.length > 0) {
        setAnnouncements((prev) => {
          const byId = new Map<string, AnnouncementItem>();
          prev.forEach((a) => byId.set(a.id, a));
          cloudAnnouncements.forEach((a) => byId.set(a.id, a));
          return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
        });
      }

      if (cloudRequests.length > 0) {
        setVerificationRequests((prev) => {
          const byId = new Map<string, VerificationRequestItem>();
          prev.forEach((r) => byId.set(r.userId, r));
          cloudRequests.forEach((r) => byId.set(r.userId, r));
          return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
        });
      }
    } catch {
      // Cloud sync optional when offline
    }
  }, []);

  const hydrateUserSession = useCallback(
    (user: UserProfile, verified: boolean) => {
      hydratingRef.current = true;
      const store = loadLocalStore();
      const adminFlag = Boolean(user.isAdmin || isAdminEmail(user.email));
      const existing = store.users[user.id];
      const mergedUser: UserProfile = {
        ...user,
        ...(existing || {}),
        id: user.id,
        email: user.email || existing?.email || '',
        isAdmin: adminFlag,
        verified: adminFlag ? true : existing?.verified ?? user.verified,
        provider: user.provider || existing?.provider || 'password',
        lastActive: Date.now(),
      };
      store.users[mergedUser.id] = mergedUser;
      if (!store.mailboxes[mergedUser.id]) {
        store.mailboxes[mergedUser.id] = { chats: {}, notifications: [] };
      }
      allMailboxesRef.current = store.mailboxes;
      saveLocalStore(store);

      setCurrentUser(mergedUser);
      setEmailVerified(verified);
      setUsers(store.users);
      setStories(store.stories);
      setPosts(store.posts);
      setNotes(store.notes);
      setAnnouncements(store.announcements || []);
      setVerificationRequests(store.verificationRequests || []);
      setMailbox(store.mailboxes[mergedUser.id] || EMPTY_MAILBOX);
      setOnlineUserIds([mergedUser.id]);
      setProfileId((prev) => (store.users[prev] ? prev : mergedUser.id));

      if (verified) {
        syncPublicProfileToFirestore(mergedUser).catch(() => {});
      }
      refreshCloudData(mergedUser).catch(() => {});

      window.setTimeout(() => {
        hydratingRef.current = false;
      }, 0);
    },
    [refreshCloudData]
  );

  useEffect(() => {
    const unsub = subscribeToAuthState((fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setEmailVerified(false);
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
      hydrateUserSession(profile, fbUser.emailVerified);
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
      announcements,
      verificationRequests,
      onlineUserIds: [],
    });
  }, [currentUser, users, stories, posts, notes, mailbox, announcements, verificationRequests]);

  const unreadMsgCount = useMemo(
    () =>
      Object.values(mailbox.chats).reduce((sum, ch) => sum + (ch.unread || 0), 0),
    [mailbox.chats]
  );

  const unreadNotifCount = useMemo(
    () => mailbox.notifications.filter((n) => !n.read).length,
    [mailbox.notifications]
  );

  const pendingVerifyCount = useMemo(
    () => verificationRequests.filter((r) => r.status === 'pending').length,
    [verificationRequests]
  );

  useEffect(() => {
    const total = unreadMsgCount + unreadNotifCount;
    document.title = total > 0 ? `(${total}) Ikirezi App` : 'Ikirezi App';
  }, [unreadMsgCount, unreadNotifCount]);

  function handleAuthenticated(user: UserProfile, message?: string) {
    const verified = Boolean(auth.currentUser?.emailVerified);
    hydrateUserSession(user, verified);
    setActiveTab(user.isAdmin ? 'admin' : 'feed');
    setActivePeerId(null);
    if (message) showToast(message);
  }

  async function handleLogout() {
    try {
      await firebaseSignOut();
    } catch {
      // Clear local session state even if offline
    }
    setCurrentUser(null);
    setEmailVerified(false);
    setActivePeerId(null);
    setActiveTab('feed');
    setMailbox(EMPTY_MAILBOX);
    setOnlineUserIds([]);
    document.title = 'Ikirezi App';
  }

  function handleDismissAnnouncement(id: string) {
    setDismissedAnnIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      try {
        localStorage.setItem(DISMISSED_ANN_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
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
    const msgId = makeId('m');
    let imageUrl = payload.image || null;
    let storagePath: string | null = null;

    if (imageUrl && imageUrl.startsWith('data:') && auth.currentUser?.emailVerified) {
      const uploaded = await uploadDataUrlToStorage(
        `messages/${currentUser.id}/${msgId}`,
        imageUrl
      );
      if (uploaded) {
        imageUrl = uploaded.url;
        storagePath = uploaded.storagePath;
      }
    }

    const msg: ChatMessage = {
      id: msgId,
      sender: currentUser.id,
      receiver: payload.receiverId,
      text: (payload.text || '').trim().slice(0, 1500),
      image: imageUrl,
      storagePath,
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

    syncMessageToFirestore(msg).catch(() => {});
  }

  async function handleDeleteMessage(peerId: string, messageId: string) {
    if (!currentUser) return;
    const found = mailbox.chats[peerId]?.messages.find((m) => m.id === messageId);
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
    deleteMessageFromFirestore(messageId, found?.storagePath).catch(() => {});
  }

  function handleAdminDeleteChatMessage(ownerId: string, peerId: string, messageId: string) {
    let storagePath: string | null | undefined = null;
    const boxA = allMailboxesRef.current[ownerId];
    if (boxA?.chats[peerId]) {
      storagePath = boxA.chats[peerId].messages.find((m) => m.id === messageId)?.storagePath;
      allMailboxesRef.current[ownerId] = {
        ...boxA,
        chats: {
          ...boxA.chats,
          [peerId]: {
            ...boxA.chats[peerId],
            messages: boxA.chats[peerId].messages.filter((m) => m.id !== messageId),
          },
        },
      };
    }
    const boxB = allMailboxesRef.current[peerId];
    if (boxB?.chats[ownerId]) {
      allMailboxesRef.current[peerId] = {
        ...boxB,
        chats: {
          ...boxB.chats,
          [ownerId]: {
            ...boxB.chats[ownerId],
            messages: boxB.chats[ownerId].messages.filter((m) => m.id !== messageId),
          },
        },
      };
    }
    if (currentUser && (ownerId === currentUser.id || peerId === currentUser.id)) {
      const targetPeer = ownerId === currentUser.id ? peerId : ownerId;
      setMailbox((prev) => {
        const thread = prev.chats[targetPeer];
        if (!thread) return prev;
        return {
          ...prev,
          chats: {
            ...prev.chats,
            [targetPeer]: {
              ...thread,
              messages: thread.messages.filter((m) => m.id !== messageId),
            },
          },
        };
      });
    } else {
      saveLocalStore({
        users,
        stories,
        posts,
        notes,
        mailboxes: allMailboxesRef.current,
        announcements,
        verificationRequests,
        onlineUserIds: [],
      });
    }
    deleteMessageFromFirestore(messageId, storagePath).catch(() => {});
    showToast('Chat message removed.');
  }

  function handleTyping(_peerId: string, _isTyping: boolean) {
    // No socket typing in static hosting mode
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
    const storyId = makeId('s');
    let src = payload.src;
    let storagePath: string | null = null;
    if (src.startsWith('data:') && auth.currentUser?.emailVerified) {
      const uploaded = await uploadDataUrlToStorage(
        `stories/${currentUser.id}/${storyId}`,
        src
      );
      if (uploaded) {
        src = uploaded.url;
        storagePath = uploaded.storagePath;
      }
    }
    const story: StoryItem = {
      id: storyId,
      userId: currentUser.id,
      mediaType: payload.mediaType,
      src,
      storagePath,
      caption: (payload.caption || '').trim().slice(0, 240),
      createdAt: Date.now(),
      seenBy: [currentUser.id],
      likedBy: [],
    };
    setStories((prev) => [story, ...prev]);
    syncStoryToFirestore(story).catch(() => {});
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
        s.id === storyId && (s.userId === currentUser.id || currentUser.isAdmin)
          ? { ...s, caption }
          : s
      )
    );
    showToast('Story caption updated.');
  }

  async function handleDeleteStory(storyId: string) {
    if (!currentUser) return;
    const target = stories.find((s) => s.id === storyId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    setStories((prev) => prev.filter((s) => s.id !== storyId));
    deleteStoryFromFirestore(storyId, target.storagePath).catch(() => {});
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
    const postId = makeId('p');
    const uploadedMedia: PostMediaItem[] = [];
    for (let i = 0; i < payload.media.length; i += 1) {
      const m = payload.media[i];
      if (m.src.startsWith('data:') && auth.currentUser?.emailVerified) {
        const up = await uploadDataUrlToStorage(
          `posts/${currentUser.id}/${postId}_${i}`,
          m.src
        );
        if (up) {
          uploadedMedia.push({ ...m, src: up.url, storagePath: up.storagePath });
          continue;
        }
      }
      uploadedMedia.push(m);
    }

    const post: PostItem = {
      id: postId,
      userId: currentUser.id,
      location: (payload.location || 'Ruhango, Rwanda').trim().slice(0, 80),
      media: uploadedMedia,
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
    syncPostToFirestore(post).catch(() => {});
    setActiveTab('feed');
    showToast('Post published! Media auto-removes after 10 days.');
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
    syncPostToFirestore(clone).catch(() => {});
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
        p.id === postId && (p.userId === currentUser.id || currentUser.isAdmin)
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
    const target = posts.find((p) => p.id === postId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    const paths = target.media
      .map((m) => m.storagePath || '')
      .filter(Boolean);
    deletePostFromFirestore(postId, paths).catch(() => {});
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
    } else if (notif.type === 'follow' || notif.type === 'verification') {
      handleOpenProfile(notif.actorId);
    } else {
      setActiveTab('feed');
      if (notif.refId && notif.type !== 'announcement') setViewerPostId(notif.refId);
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
    let avatar = payload.avatar;
    let coverPhoto = payload.coverPhoto;
    if (avatar.startsWith('data:') && auth.currentUser?.emailVerified) {
      const up = await uploadDataUrlToStorage(`users/${currentUser.id}/avatar`, avatar);
      if (up) avatar = up.url;
    }
    if (coverPhoto && coverPhoto.startsWith('data:') && auth.currentUser?.emailVerified) {
      const up = await uploadDataUrlToStorage(`users/${currentUser.id}/cover`, coverPhoto);
      if (up) coverPhoto = up.url;
    }
    const updated: UserProfile = {
      ...currentUser,
      name: payload.name.trim().slice(0, 80) || currentUser.name,
      username: sanitizeUsername(payload.username, currentUser.username),
      bio: payload.bio.trim().slice(0, 240),
      avatar,
      coverPhoto,
      age: sanitizeAge(payload.age),
      combination: sanitizeCombination(payload.combination),
      lastActive: Date.now(),
    };
    setCurrentUser(updated);
    setUsers((prev) => ({ ...prev, [updated.id]: updated }));
    if (auth.currentUser) {
      syncUserMetaToFirestore(auth.currentUser, updated.combination || '').catch(() => {});
    }
    syncPublicProfileToFirestore(updated).catch(() => {});
    showToast('Profile saved.');
  }

  async function handleUploadCoverPhoto(file: File) {
    if (!currentUser) return;
    try {
      let compressed = await compressImage(file, 1280, 0.78);
      if (auth.currentUser?.emailVerified) {
        const up = await uploadDataUrlToStorage(`users/${currentUser.id}/cover`, compressed);
        if (up) compressed = up.url;
      }
      const updated: UserProfile = { ...currentUser, coverPhoto: compressed };
      setCurrentUser(updated);
      setUsers((prev) => ({ ...prev, [updated.id]: updated }));
      syncPublicProfileToFirestore(updated).catch(() => {});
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
    syncPublicProfileToFirestore(updated).catch(() => {});
    showToast('Cover photo deleted.');
  }

  async function handleChangePassword(currentPassword: string, newPassword: string) {
    await changeUserPassword(currentPassword, newPassword);
  }

  // Verification Requests
  async function handleRequestVerification(reason: string) {
    if (!currentUser) return;
    const req: VerificationRequestItem = {
      userId: currentUser.id,
      userName: currentUser.name,
      username: currentUser.username,
      combination: currentUser.combination || '',
      reason,
      status: 'pending',
      createdAt: Date.now(),
    };
    setVerificationRequests((prev) => [
      req,
      ...prev.filter((r) => r.userId !== currentUser.id),
    ]);
    await submitVerificationRequestToFirestore(req);
    showToast('Verification request sent to admin.');
  }

  function handleDecideVerification(userId: string, status: 'approved' | 'rejected') {
    if (!currentUser?.isAdmin) return;
    setVerificationRequests((prev) =>
      prev.map((r) => (r.userId === userId ? { ...r, status } : r))
    );
    setUsers((prev) => {
      const target = prev[userId];
      if (!target) return prev;
      return { ...prev, [userId]: { ...target, verified: status === 'approved' } };
    });
    decideVerificationInFirestore(userId, status).catch(() => {});

    // Notify the user
    const targetBox = allMailboxesRef.current[userId] || { chats: {}, notifications: [] };
    allMailboxesRef.current[userId] = {
      ...targetBox,
      notifications: [
        {
          id: makeId('n'),
          type: 'verification' as AppNotification['type'],
          actorId: currentUser.id,
          text:
            status === 'approved'
              ? 'verified your account badge!'
              : 'declined your verification request.',
          refId: userId,
          createdAt: Date.now(),
          read: false,
        },
        ...targetBox.notifications,
      ].slice(0, 60),
    };
    showToast(status === 'approved' ? 'User verified!' : 'Verification request declined.');
  }

  function handleToggleUserVerified(userId: string) {
    if (!currentUser?.isAdmin) return;
    const target = users[userId];
    if (!target) return;
    const nextVerified = !target.verified;
    setUsers((prev) => ({
      ...prev,
      [userId]: { ...prev[userId], verified: nextVerified },
    }));
    if (currentUser.id === userId) {
      setCurrentUser((prev) => (prev ? { ...prev, verified: nextVerified } : prev));
    }
    setVerifiedInFirestore(userId, nextVerified).catch(() => {});
    showToast(nextVerified ? 'Verified badge granted.' : 'Verified badge removed.');
  }

  // Broadcast Announcements
  async function handlePublishAnnouncement(payload: {
    title: string;
    body: string;
    priority: 'info' | 'urgent';
  }) {
    if (!currentUser?.isAdmin) return;
    const item: AnnouncementItem = {
      id: makeId('ann'),
      title: payload.title,
      body: payload.body,
      priority: payload.priority,
      authorId: currentUser.id,
      authorName: currentUser.name,
      createdAt: Date.now(),
    };
    setAnnouncements((prev) => [item, ...prev]);

    // Deliver notification to every user on campus
    const notif: AppNotification = {
      id: makeId('n'),
      type: 'announcement',
      actorId: currentUser.id,
      text: `posted an announcement: "${item.title}"`,
      refId: item.id,
      createdAt: item.createdAt,
      read: false,
    };
    Object.keys(users).forEach((uid) => {
      const box = allMailboxesRef.current[uid] || { chats: {}, notifications: [] };
      allMailboxesRef.current[uid] = {
        ...box,
        notifications: [notif, ...box.notifications].slice(0, 60),
      };
    });
    setMailbox((prev) => ({
      ...prev,
      notifications: [notif, ...prev.notifications].slice(0, 60),
    }));

    await createAnnouncementInFirestore(item);
    showToast('Announcement sent to all users.');
  }

  function handleDeleteAnnouncement(id: string) {
    if (!currentUser?.isAdmin) return;
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
    deleteAnnouncementInFirestore(id).catch(() => {});
    showToast('Announcement deleted.');
  }

  async function handleRunCleanup() {
    const { store: cleaned, stats } = applyRetentionPolicy({
      users,
      stories,
      posts,
      notes,
      mailboxes: allMailboxesRef.current,
      announcements,
      verificationRequests,
      onlineUserIds: [],
    });
    allMailboxesRef.current = cleaned.mailboxes;
    setStories(cleaned.stories);
    setPosts(cleaned.posts);
    if (currentUser) {
      setMailbox(cleaned.mailboxes[currentUser.id] || EMPTY_MAILBOX);
    }
    saveLocalStore(cleaned);

    const cloudStats = await runFirestoreRetentionCleanup();
    const total =
      stats.removedPosts +
      stats.removedStories +
      stats.removedMessages +
      stats.expiredChatImages +
      cloudStats.deletedPosts +
      cloudStats.deletedStories +
      cloudStats.deletedMessages +
      cloudStats.strippedMessageMedia;
    showToast(
      total > 0
        ? `Cleanup done: removed ${total} expired item(s). User profiles kept safe.`
        : 'All storage is clean. No expired items found.'
    );
    return stats;
  }

  async function handleResendVerification() {
    try {
      await resendVerificationEmail();
      showToast('Verification email sent. Check your inbox.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send email.');
    }
  }

  async function handleRefreshVerification() {
    try {
      const updated = await reloadCurrentUser();
      const verified = Boolean(updated?.emailVerified);
      setEmailVerified(verified);
      if (verified && currentUser) {
        syncPublicProfileToFirestore(currentUser).catch(() => {});
        refreshCloudData(currentUser).catch(() => {});
        showToast('Email verified! Full Firebase admin sync active.');
      } else {
        showToast('Not verified yet. Open the link in your email inbox first.');
      }
    } catch {
      showToast('Could not refresh verification status.');
    }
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
  const myVerifyReq = verificationRequests.find((r) => r.userId === currentUser.id) || null;

  // HOME first, then Messages! Admin item appears only for admin.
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
    ...(currentUser.isAdmin
      ? [
          {
            id: 'admin' as AppTab,
            label: 'Admin Console',
            icon: ShieldCheck,
            badge: pendingVerifyCount,
            onClick: () => setActiveTab('admin'),
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070A10] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 xl:w-[272px] lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-[#111622] border-r border-slate-200 dark:border-slate-800/80 z-30 px-4 py-6 justify-between">
        <div>
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className="flex items-center gap-2.5 px-2 mb-8 tap-bounce"
            aria-label="Ikirezi App HOME"
          >
            <BrandEmblem className="w-10 h-10" />
            <span className="font-display font-bold text-lg text-slate-900 dark:text-white tracking-tight">
              Ikirezi App
            </span>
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

      {/* Mobile sticky top header */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-3.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className="flex items-center gap-2 shrink-0 tap-bounce"
          aria-label="Ikirezi App HOME"
        >
          <BrandEmblem className="w-8 h-8" />
          <span className="font-display font-bold text-base text-slate-900 dark:text-white tracking-tight">
            Ikirezi App
          </span>
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          {currentUser.isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`w-9 h-9 rounded-full flex items-center justify-center tap-bounce ${
                activeTab === 'admin'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF]'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-[#0066FF]'
              }`}
              aria-label="Admin Console"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>
          )}
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => setCreatePostOpen(true)}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 tap-bounce"
            aria-label="Create post"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center tap-bounce"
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
            className="w-9 h-9 rounded-full hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-500 tap-bounce"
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
            isAdmin={Boolean(currentUser.isAdmin)}
            users={users}
            posts={posts}
            stories={stories}
            notes={notes}
            announcements={announcements}
            dismissedAnnouncementIds={dismissedAnnIds}
            onDismissAnnouncement={handleDismissAnnouncement}
            paused={Boolean(
              viewerPostId ||
                storyViewerIdx >= 0 ||
                createPostOpen ||
                createStoryOpen ||
                commentPostId ||
                editPostId
            )}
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
            verificationRequest={myVerifyReq}
            onRequestVerification={handleRequestVerification}
          />
        )}

        {activeTab === 'admin' && currentUser.isAdmin && (
          <AdminDashboard
            currentUser={currentUser}
            emailVerified={emailVerified}
            users={users}
            posts={posts}
            stories={stories}
            mailboxes={allMailboxesRef.current}
            onlineUserIds={onlineUserIds}
            announcements={announcements}
            verificationRequests={verificationRequests}
            onResendVerification={handleResendVerification}
            onRefreshVerification={handleRefreshVerification}
            onToggleUserVerified={handleToggleUserVerified}
            onDecideVerification={handleDecideVerification}
            onDeletePost={handleDeletePost}
            onDeleteStory={handleDeleteStory}
            onDeleteChatMessage={handleAdminDeleteChatMessage}
            onPublishAnnouncement={handlePublishAnnouncement}
            onDeleteAnnouncement={handleDeleteAnnouncement}
            onRunCleanup={handleRunCleanup}
          />
        )}
      </main>

      {/* Mobile bottom tab bar */}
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
