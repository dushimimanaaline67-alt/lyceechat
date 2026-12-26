import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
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
import { apiRequest, getStoredToken, setStoredToken } from './utils/api';
import { compressImage } from './utils/media';
import { firebaseSignOut } from './lib/firebase';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import type {
  AppNotification,
  AppStatePayload,
  AppTab,
  ChatMessage,
  Mailbox,
  PostAudio,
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
const EMPTY_MAILBOX: Mailbox = { chats: {}, notifications: [] };

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState<boolean>(() => Boolean(getStoredToken()));

  const [users, setUsers] = useState<Record<string, UserProfile>>({});
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [mailbox, setMailbox] = useState<Mailbox>(EMPTY_MAILBOX);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [typingUserIds, setTypingUserIds] = useState<string[]>([]);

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

  const socketRef = useRef<Socket | null>(null);
  const activePeerRef = useRef<string | null>(null);
  const activeTabRef = useRef<AppTab>('feed');
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    activePeerRef.current = activePeerId;
  }, [activePeerId]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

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

  const applyServerState = useCallback((user: UserProfile, state: AppStatePayload) => {
    setCurrentUser(user);
    setUsers(state.users || {});
    setStories(state.stories || []);
    setPosts(state.posts || []);
    setNotes(state.notes || {});
    setMailbox(state.mailbox || EMPTY_MAILBOX);
    setOnlineUserIds(state.onlineUserIds || []);
    setProfileId((prev) => (state.users?.[prev] ? prev : user.id));
  }, []);

  useEffect(() => {
    const existing = getStoredToken();
    if (!existing) {
      setBooting(false);
      return;
    }
    apiRequest<{ user: UserProfile; state: AppStatePayload }>('/api/state', {}, existing)
      .then((res) => {
        applyServerState(res.user, res.state);
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
        setCurrentUser(null);
      })
      .finally(() => setBooting(false));
  }, [applyServerState]);

  useEffect(() => {
    if (!token || !currentUser) return;
    const socket = io({
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    hasConnectedOnceRef.current = false;
    socket.on('connect', () => {
      if (!hasConnectedOnceRef.current) {
        hasConnectedOnceRef.current = true;
        return;
      }
      apiRequest<{ user: UserProfile; state: AppStatePayload }>('/api/state', {}, token)
        .then((res) => applyServerState(res.user, res.state))
        .catch(() => {});
    });

    socket.on(
      'presence:update',
      (payload: { onlineUserIds: string[]; userId: string; lastActive: number }) => {
        setOnlineUserIds(payload.onlineUserIds || []);
        setUsers((prev) => {
          const target = prev[payload.userId];
          if (!target) return prev;
          return {
            ...prev,
            [payload.userId]: { ...target, lastActive: payload.lastActive },
          };
        });
      }
    );

    socket.on('user:upsert', (user: UserProfile) => {
      setUsers((prev) => ({ ...prev, [user.id]: user }));
      setCurrentUser((prev) => (prev?.id === user.id ? user : prev));
    });

    socket.on(
      'typing:update',
      (payload: { fromUserId: string; isTyping: boolean }) => {
        setTypingUserIds((prev) => {
          if (payload.isTyping) {
            return prev.includes(payload.fromUserId)
              ? prev
              : [...prev, payload.fromUserId];
          }
          return prev.filter((id) => id !== payload.fromUserId);
        });
      }
    );

    socket.on(
      'message:new',
      (payload: { peerId: string; message: ChatMessage; unread: number }) => {
        setMailbox((prev) => {
          const thread = prev.chats[payload.peerId] || { unread: 0, messages: [] };
          if (thread.messages.some((m) => m.id === payload.message.id)) {
            return prev;
          }
          const viewingThread =
            activeTabRef.current === 'messages' &&
            activePeerRef.current === payload.peerId &&
            payload.message.sender === payload.peerId;

          if (viewingThread) {
            apiRequest(`/api/messages/${payload.peerId}/read`, { method: 'POST' }, token).catch(
              () => {}
            );
          }

          return {
            ...prev,
            chats: {
              ...prev.chats,
              [payload.peerId]: {
                unread: viewingThread ? 0 : payload.unread,
                messages: [
                  ...thread.messages,
                  viewingThread ? { ...payload.message, seen: true } : payload.message,
                ],
              },
            },
          };
        });
      }
    );

    socket.on('message:read', (payload: { byUserId: string }) => {
      setMailbox((prev) => {
        const thread = prev.chats[payload.byUserId];
        if (!thread) return prev;
        return {
          ...prev,
          chats: {
            ...prev.chats,
            [payload.byUserId]: {
              ...thread,
              messages: thread.messages.map((m) => ({ ...m, seen: true })),
            },
          },
        };
      });
    });

    socket.on(
      'message:deleted',
      (payload: { peerId: string; messageId: string }) => {
        setMailbox((prev) => {
          const thread = prev.chats[payload.peerId];
          if (!thread) return prev;
          return {
            ...prev,
            chats: {
              ...prev.chats,
              [payload.peerId]: {
                ...thread,
                messages: thread.messages.filter((m) => m.id !== payload.messageId),
              },
            },
          };
        });
      }
    );

    socket.on('notification:new', (notif: AppNotification) => {
      setMailbox((prev) => {
        if (prev.notifications.some((n) => n.id === notif.id)) return prev;
        return {
          ...prev,
          notifications: [notif, ...prev.notifications],
        };
      });
    });

    socket.on('note:update', (payload: { userId: string; text: string }) => {
      setNotes((prev) => {
        const next = { ...prev };
        if (payload.text) next[payload.userId] = payload.text;
        else delete next[payload.userId];
        return next;
      });
    });

    socket.on('story:new', (story: StoryItem) => {
      setStories((prev) =>
        prev.some((s) => s.id === story.id) ? prev : [story, ...prev]
      );
    });

    socket.on('story:update', (story: StoryItem) => {
      setStories((prev) => prev.map((s) => (s.id === story.id ? story : s)));
    });

    socket.on('story:deleted', (payload: { storyId: string }) => {
      setStories((prev) => prev.filter((s) => s.id !== payload.storyId));
    });

    socket.on('post:new', (post: PostItem) => {
      setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
    });

    socket.on('post:update', (post: PostItem) => {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
    });

    socket.on('post:deleted', (payload: { postId: string }) => {
      setPosts((prev) => prev.filter((p) => p.id !== payload.postId));
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, currentUser?.id, applyServerState]);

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

  function handleAuthenticated(
    res: { token: string; user: UserProfile; state: AppStatePayload },
    message?: string
  ) {
    setStoredToken(res.token);
    setToken(res.token);
    applyServerState(res.user, res.state);
    setActiveTab('feed');
    setActivePeerId(null);
    if (message) showToast(message);
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' }, token);
    } catch {
      // Proceed with local sign-out
    }
    await firebaseSignOut();
    socketRef.current?.disconnect();
    setStoredToken(null);
    setToken(null);
    setCurrentUser(null);
    setActivePeerId(null);
    setMailbox(EMPTY_MAILBOX);
    document.title = 'Lycée de Ruhango';
  }

  async function handleSelectPeer(peerId: string | null) {
    setActivePeerId(peerId);
    if (!peerId) return;
    setMailbox((prev) => {
      const existing = prev.chats[peerId];
      if (!existing || existing.unread === 0) return prev;
      return {
        ...prev,
        chats: {
          ...prev.chats,
          [peerId]: { ...existing, unread: 0 },
        },
      };
    });
    await apiRequest(`/api/messages/${peerId}/read`, { method: 'POST' }, token).catch(
      () => {}
    );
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
    await apiRequest('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  }

  async function handleDeleteMessage(peerId: string, messageId: string) {
    const prevMailbox = mailbox;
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
    try {
      await apiRequest(`/api/messages/${peerId}/${messageId}`, { method: 'DELETE' }, token);
    } catch (err) {
      setMailbox(prevMailbox);
      showToast(err instanceof Error ? err.message : 'Could not delete message.');
    }
  }

  function handleTyping(peerId: string, isTyping: boolean) {
    socketRef.current?.emit(isTyping ? 'typing:start' : 'typing:stop', { peerId });
  }

  async function handleToggleFollow(targetId: string) {
    if (!currentUser) return;
    const prevUsers = users;
    const me = users[currentUser.id];
    const target = users[targetId];
    if (me && target) {
      const isFollowing = target.followers.includes(currentUser.id);
      setUsers((prev) => ({
        ...prev,
        [currentUser.id]: {
          ...me,
          following: isFollowing
            ? me.following.filter((id) => id !== targetId)
            : [...me.following, targetId],
        },
        [targetId]: {
          ...target,
          followers: isFollowing
            ? target.followers.filter((id) => id !== currentUser.id)
            : [...target.followers, currentUser.id],
        },
      }));
    }
    try {
      await apiRequest(`/api/users/${targetId}/follow`, { method: 'POST' }, token);
    } catch (err) {
      setUsers(prevUsers);
      showToast(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function handleSaveNote(text: string) {
    if (!currentUser) return;
    const prevNotes = notes;
    setNotes((prev) => {
      const next = { ...prev };
      if (text) next[currentUser.id] = text;
      else delete next[currentUser.id];
      return next;
    });
    showToast(text ? 'Note updated.' : 'Note cleared.');
    try {
      await apiRequest('/api/notes', { method: 'PUT', body: JSON.stringify({ text }) }, token);
    } catch (err) {
      setNotes(prevNotes);
      showToast(err instanceof Error ? err.message : 'Could not save note.');
    }
  }

  async function handlePublishStory(payload: {
    mediaType: 'image' | 'video';
    src: string;
    caption: string;
  }) {
    const res = await apiRequest<{ story: StoryItem }>('/api/stories', { method: 'POST', body: JSON.stringify(payload) }, token);
    if (res?.story) {
      setStories((prev) => (prev.some((s) => s.id === res.story.id) ? prev : [res.story, ...prev]));
    }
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
    await apiRequest(`/api/stories/${storyId}/seen`, { method: 'POST' }, token).catch(() => {});
  }

  async function handleToggleStoryLike(storyId: string) {
    if (!currentUser) return;
    const prevStories = stories;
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
    apiRequest(`/api/stories/${storyId}/like`, { method: 'POST' }, token).catch(() => {
      setStories(prevStories);
    });
  }

  async function handleEditStoryCaption(storyId: string, caption: string) {
    const prevStories = stories;
    setStories((prev) => prev.map((s) => (s.id === storyId ? { ...s, caption } : s)));
    showToast('Story caption updated.');
    try {
      await apiRequest(`/api/stories/${storyId}`, {
        method: 'PATCH',
        body: JSON.stringify({ caption }),
      }, token);
    } catch (err) {
      setStories(prevStories);
      showToast(err instanceof Error ? err.message : 'Could not update story.');
    }
  }

  async function handleDeleteStory(storyId: string) {
    const prevStories = stories;
    setStories((prev) => prev.filter((s) => s.id !== storyId));
    showToast('Story deleted.');
    try {
      await apiRequest(`/api/stories/${storyId}`, { method: 'DELETE' }, token);
    } catch (err) {
      setStories(prevStories);
      showToast(err instanceof Error ? err.message : 'Could not delete story.');
    }
  }

  async function handlePublishPost(payload: {
    media: PostMediaItem[];
    caption: string;
    location: string;
    audio: PostAudio | null;
    poll: { question: string; options: { text: string }[] } | null;
  }) {
    const res = await apiRequest<{ post: PostItem }>('/api/posts', { method: 'POST', body: JSON.stringify(payload) }, token);
    if (res?.post) {
      setPosts((prev) => (prev.some((p) => p.id === res.post.id) ? prev : [res.post, ...prev]));
    }
    setActiveTab('feed');
    showToast('Post published! Live for 10 days.');
  }

  function handleToggleLike(postId: string) {
    if (!currentUser) return;
    const prevPosts = posts;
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
    apiRequest(`/api/posts/${postId}/like`, { method: 'POST' }, token).catch(() => {
      setPosts(prevPosts);
    });
  }

  function handleToggleBookmark(postId: string) {
    if (!currentUser) return;
    const prevPosts = posts;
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
    apiRequest(`/api/posts/${postId}/bookmark`, { method: 'POST' }, token).catch(() => {
      setPosts(prevPosts);
    });
  }

  function handleReact(postId: string, emoji: string) {
    if (!currentUser) return;
    const prevPosts = posts;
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
    apiRequest(`/api/posts/${postId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }, token).catch(() => {
      setPosts(prevPosts);
    });
  }

  async function handleRepost(postId: string) {
    const res = await apiRequest<{ post: PostItem }>(`/api/posts/${postId}/repost`, { method: 'POST' }, token);
    if (res?.post) {
      setPosts((prev) => (prev.some((p) => p.id === res.post.id) ? prev : [res.post, ...prev]));
    }
    showToast('Reposted to HOME.');
  }

  async function handleVotePoll(postId: string, optionIndex: number) {
    if (!currentUser) return;
    const prevPosts = posts;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId || !p.poll || p.poll.votedBy[currentUser.id] !== undefined) return p;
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
    try {
      await apiRequest(`/api/posts/${postId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionIndex }),
      }, token);
    } catch (err) {
      setPosts(prevPosts);
      showToast(err instanceof Error ? err.message : 'Vote failed.');
    }
  }

  async function handleAddComment(postId: string, text: string, sticker?: string | null) {
    if (!currentUser) return;
    const res = await apiRequest<{ post: PostItem }>(`/api/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text, sticker }),
    }, token);
    if (res?.post) {
      setPosts((prev) => prev.map((p) => (p.id === res.post.id ? res.post : p)));
    }
  }

  async function handleEditPost(
    postId: string,
    payload: { caption: string; location: string; audio?: PostAudio | null }
  ) {
    const prevPosts = posts;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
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
    try {
      await apiRequest(`/api/posts/${postId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }, token);
    } catch (err) {
      setPosts(prevPosts);
      showToast(err instanceof Error ? err.message : 'Could not update post.');
    }
  }

  async function handleDeletePost(postId: string) {
    const prevPosts = posts;
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    showToast('Post deleted.');
    try {
      await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' }, token);
    } catch (err) {
      setPosts(prevPosts);
      showToast(err instanceof Error ? err.message : 'Could not delete post.');
    }
  }

  async function handleTogglePinPost(postId: string) {
    if (!currentUser) return;
    const prevPosts = posts;
    const target = posts.find((p) => p.id === postId);
    const nextPin = target ? !target.pinned : true;
    setPosts((prev) =>
      prev.map((p) =>
        p.userId === currentUser.id ? { ...p, pinned: p.id === postId ? nextPin : false } : p
      )
    );
    showToast(nextPin ? 'Post pinned.' : 'Post unpinned.');
    try {
      await apiRequest<{ post: PostItem }>(`/api/posts/${postId}/pin`, {
        method: 'POST',
      }, token);
    } catch {
      setPosts(prevPosts);
    }
  }

  async function handleMarkAllRead() {
    setMailbox((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
    await apiRequest('/api/notifications/read-all', { method: 'POST' }, token).catch(() => {});
  }

  async function handleOpenNotification(notif: AppNotification) {
    setMailbox((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notif.id ? { ...n, read: true } : n
      ),
    }));
    apiRequest(`/api/notifications/${notif.id}/read`, { method: 'POST' }, token).catch(
      () => {}
    );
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
    await apiRequest('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
    showToast('Profile saved.');
  }

  async function handleUploadCoverPhoto(file: File) {
    try {
      const compressed = await compressImage(file, 1280, 0.78);
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverPhoto: compressed }),
      }, token);
      showToast('Cover photo updated.');
    } catch {
      showToast('Could not update cover photo.');
    }
  }

  async function handleDeleteCoverPhoto() {
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverPhoto: null }),
      }, token);
      showToast('Cover photo deleted.');
    } catch {
      showToast('Could not delete cover photo.');
    }
  }

  async function handleChangePassword(currentPassword: string, newPassword: string) {
    await apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }, token);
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
