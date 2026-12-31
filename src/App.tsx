import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CircleUser,
  Compass,
  Home,
  LogOut,
  MessageSquareText,
  Moon,
  Plus,
  PlusCircle,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { BrandEmblem, UserAvatar, VerifiedBadge } from './components/BrandMark';
import { MessagesView } from './components/MessagesView';
import { FeedView } from './components/FeedView';
import { StoryViewerModal } from './components/StoriesBar';
import { StoryStudio, type StoryPublishPayload } from './components/StoryStudio';
import { AdminDashboard } from './components/AdminDashboard';
import {
  ExploreView,
  NotificationsView,
  ProfileView,
} from './components/SecondaryViews';
import {
  CommentsModal,
  CreatePostModal,
  EditPostModal,
  EditProfileModal,
  LightboxModal,
  PostViewerModal,
} from './components/Modals';
import { ImageCropModal } from './components/ImageCropModal';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { WhatsAppNotifBanner, type BannerAlert } from './components/WhatsAppNotifBanner';
import { NotificationPermissionPrompt } from './components/NotificationPermissionPrompt';
import { MonetizationModal } from './components/MonetizationModal';
import {
  applyPersonalization,
  loadPersonalization,
  savePersonalization,
  type PersonalizationPrefs,
} from './utils/personalization';
import {
  getNotificationPermission,
  loadNotificationPrefs,
  loadNotifiedIds,
  recordNotifiedId,
  saveNotificationPrefs,
  showSystemNotification,
  updateAppIconBadge,
  type NotificationPrefs,
} from './utils/notifications';
import { MAX_STORY_VIDEO_BYTES } from './utils/storyAudio';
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
  cleanupDuplicateLyceeAccounts,
  clearWriteOptimizationCaches,
  createAnnouncementInFirestore,
  createAppGuideInFirestore,
  createPayoutRecordInFirestore,
  decideVerificationInFirestore,
  DEFAULT_APP_RULES,
  DEFAULT_MONETIZATION_CONFIG,
  deleteAllNonAdminAccounts,
  deleteAnnouncementInFirestore,
  deleteAppGuideFromFirestore,
  deleteMessageFromFirestore,
  deletePayoutRecordInFirestore,
  deletePostFromFirestore,
  deleteStoryFromFirestore,
  deleteUserAccountFromFirestore,
  ensurePublicProfileExists,
  formatFirestoreWriteError,
  getPairId,
  isNonRetryableWriteError,
  loadOlderConversationMessages,
  prepareMediaForCloud,
  recordPostViewInFirestore,
  runFirestoreRetentionCleanup,
  saveAppRulesInFirestore,
  saveMonetizationConfigInFirestore,
  saveNoteInFirestore,
  setFollowRelationInFirestore,
  setMonetizedInFirestore,
  setVerifiedInFirestore,
  submitVerificationRequestToFirestore,
  subscribeAllMessagesForAdmin,
  subscribeAnnouncements,
  subscribeAppGuides,
  subscribeAppRules,
  subscribeConversationCursors,
  subscribeDirectConversation,
  subscribeFollows,
  subscribeMonetizationConfig,
  subscribeNotes,
  subscribePayoutRecords,
  subscribePosts,
  subscribePublicProfiles,
  subscribeStories,
  subscribeUserMessages,
  subscribeVerificationRequests,
  syncMessageToFirestore,
  syncMissingPublicProfilesForAdmin,
  syncPostToFirestore,
  syncPublicProfileToFirestore,
  syncStoryToFirestore,
  togglePostBookmarkInFirestore,
  togglePostLikeInFirestore,
  toggleStoryLikeInFirestore,
  type ConversationCursorDoc,
  type FollowEdge,
  updateConversationCursor,
  updatePostEngagementInFirestore,
  updatePostOwnerFieldsInFirestore,
  updateStoryCaptionInFirestore,
  uploadBlobToStorage,
} from './lib/firebaseSync';
import {
  clearRealtimeTypingTimers,
  isRealtimeDatabaseConfigured,
  setRealtimeTyping,
  startRealtimePresence,
  subscribeConnectionStatus,
  subscribePeerTyping,
  subscribeRealtimePresence,
  type RealtimePresenceEntry,
} from './lib/realtimePresence';
import {
  enqueueOutboxMessage,
  loadCachedMessages,
  loadLocalViewedPosts,
  loadLocalViewedStories,
  loadOutboxQueue,
  markOutboxAttemptFailed,
  recordLocalViewedPost,
  recordLocalViewedStory,
  removeOutboxMessage,
  saveCachedMessages,
} from './lib/offlineChatCache';
import {
  buildUserProfileFromFirebase,
  sanitizeAge,
  sanitizeCombination,
  sanitizeUsername,
} from './utils/localState';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import type {
  AnnouncementItem,
  AppGuideItem,
  AppNotification,
  AppTab,
  ChatMessage,
  Mailbox,
  MonetizationConfig,
  PayoutRecord,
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
const READ_NOTIFS_KEY = 'ikirezi_read_notifications';
const LAST_TAB_KEY = 'ikirezi_last_tab';
const LAST_PEER_KEY = 'ikirezi_last_peer';
const PENDING_PROFILE_KEY = 'ikirezi_pending_profile';
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const VALID_TABS: AppTab[] = ['messages', 'feed', 'notifications', 'explore', 'profile', 'admin'];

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
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Real-time online state synced strictly via Firebase Firestore onSnapshot
  const [cloudUsers, setCloudUsers] = useState<Record<string, UserProfile>>({});
  const [followEdges, setFollowEdges] = useState<FollowEdge[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequestItem[]>([]);
  const [userMessages, setUserMessages] = useState<ChatMessage[]>([]);
  const [adminAllMessages, setAdminAllMessages] = useState<ChatMessage[]>([]);
  const [conversationCursors, setConversationCursors] = useState<Record<string, ConversationCursorDoc>>({});
  const [rtdbPresence, setRtdbPresence] = useState<Record<string, RealtimePresenceEntry>>({});
  const [peerTyping, setPeerTyping] = useState<boolean>(false);
  const [rtdbConnected, setRtdbConnected] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [loadingOlderByPeer, setLoadingOlderByPeer] = useState<Record<string, boolean>>({});
  const [hasMoreOlderByPeer, setHasMoreOlderByPeer] = useState<Record<string, boolean>>({});
  const [localViewedStories, setLocalViewedStories] = useState<Set<string>>(() => new Set());
  const [localViewedPosts, setLocalViewedPosts] = useState<Set<string>>(() => new Set());

  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_ANN_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [readNotifIds, setReadNotifIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(READ_NOTIFS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const saved = localStorage.getItem(LAST_TAB_KEY) as AppTab | null;
      return saved && VALID_TABS.includes(saved) ? saved : 'feed';
    } catch {
      return 'feed';
    }
  });
  const [activePeerId, setActivePeerId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_PEER_KEY) || null;
    } catch {
      return null;
    }
  });
  const typingUserIds = useMemo(
    () => (peerTyping && activePeerId ? [activePeerId] : []),
    [peerTyping, activePeerId]
  );
  const [profileId, setProfileId] = useState<string>('');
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
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);

  // Personalization, Settings, Rules/Guides, Cover Cropper & WhatsApp Notifications
  const [personalization, setPersonalization] = useState<PersonalizationPrefs>(() =>
    loadPersonalization()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('personalization');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [appRulesText, setAppRulesText] = useState<string>(DEFAULT_APP_RULES);
  const [appGuides, setAppGuides] = useState<AppGuideItem[]>([]);
  const [coverCropSrc, setCoverCropSrc] = useState<string | null>(null);
  const [bannerAlert, setBannerAlert] = useState<BannerAlert | null>(null);
  const [notifPromptOpen, setNotifPromptOpen] = useState(false);
  const [monetizationConfig, setMonetizationConfig] = useState<MonetizationConfig>(
    DEFAULT_MONETIZATION_CONFIG
  );
  const [payoutRecords, setPayoutRecords] = useState<PayoutRecord[]>([]);
  const [monetizeOpen, setMonetizeOpen] = useState(false);

  const activePeerRef = useRef<string | null>(null);
  const lastErrorShownRef = useRef<Record<string, number>>({});
  const currentUserRef = useRef<UserProfile | null>(null);
  const cleanedDupLyceeRef = useRef<boolean>(false);
  const pendingMessagesRef = useRef<Map<string, ChatMessage>>(new Map());
  const confirmedSentIdsRef = useRef<Set<string>>(new Set());
  const pendingFollowRef = useRef<Set<string>>(new Set());
  const retryingMsgIdsRef = useRef<Set<string>>(new Set());
  const lastSendFingerprintRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const storyLikeInFlightRef = useRef<Set<string>>(new Set());
  const postEngageInFlightRef = useRef<Set<string>>(new Set());
  const deletingPostIdsRef = useRef<Set<string>>(new Set());
  const deletingStoryIdsRef = useRef<Set<string>>(new Set());
  const verifyingUserIdsRef = useRef<Set<string>>(new Set());
  const monetizingUserIdsRef = useRef<Set<string>>(new Set());
  const publishingPostRef = useRef<boolean>(false);
  const publishingStoryRef = useRef<boolean>(false);
  const savingProfileRef = useRef<boolean>(false);
  const syncedMissingProfilesRef = useRef<boolean>(false);
  const recordedPostViewsRef = useRef<Set<string>>(new Set());
  const postsRef = useRef<PostItem[]>([]);
  const usersRef = useRef<Record<string, UserProfile>>({});
  const flushingOutboxRef = useRef<boolean>(false);
  const cursorFlushTimerRef = useRef<number | null>(null);
  const notifBaselineReadyRef = useRef<boolean>(false);
  const bannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activePeerRef.current = activePeerId;
    try {
      if (activePeerId) localStorage.setItem(LAST_PEER_KEY, activePeerId);
      else localStorage.removeItem(LAST_PEER_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [activePeerId]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_TAB_KEY, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);

  // Remove old legacy local-only account caches once on startup
  useEffect(() => {
    try {
      localStorage.removeItem('ikirezi_app_state_v1');
      localStorage.removeItem('lruh_chat_local_state_v1');
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    applyPersonalization(personalization);
    savePersonalization(personalization);
  }, [personalization]);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const showListenerError = useCallback(
    (msg: string) => {
      const now = Date.now();
      const last = lastErrorShownRef.current[msg] || 0;
      if (now - last < 12_000) return;
      lastErrorShownRef.current[msg] = now;
      showToast(msg);
    },
    [showToast]
  );

  // Prompt user to allow notifications when opening the app if not yet allowed
  useEffect(() => {
    if (!currentUser) {
      setNotifPromptOpen(false);
      return;
    }
    if (getNotificationPermission() !== 'default') return;
    try {
      if (sessionStorage.getItem('ikirezi_notif_prompt_dismissed') === '1') return;
    } catch {
      // Ignore
    }
    const timer = window.setTimeout(() => {
      if (getNotificationPermission() === 'default') {
        setNotifPromptOpen(true);
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = subscribeToAuthState((fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setEmailVerified(false);
        setCloudUsers({});
        setFollowEdges([]);
        setStories([]);
        setPosts([]);
        setNotes({});
        setAnnouncements([]);
        setVerificationRequests([]);
        setUserMessages([]);
        setAdminAllMessages([]);
        setConversationCursors({});
        setRtdbPresence({});
        setPeerTyping(false);
        setLoadingOlderByPeer({});
        setHasMoreOlderByPeer({});
        setLocalViewedStories(new Set());
        setLocalViewedPosts(new Set());
        setPayoutRecords([]);
        setMonetizeOpen(false);
        setActivePeerId(null);
        pendingMessagesRef.current.clear();
        confirmedSentIdsRef.current.clear();
        pendingFollowRef.current.clear();
        retryingMsgIdsRef.current.clear();
        lastSendFingerprintRef.current = { key: '', at: 0 };
        storyLikeInFlightRef.current.clear();
        postEngageInFlightRef.current.clear();
        recordedPostViewsRef.current.clear();
        flushingOutboxRef.current = false;
        if (cursorFlushTimerRef.current) {
          window.clearTimeout(cursorFlushTimerRef.current);
          cursorFlushTimerRef.current = null;
        }
        clearRealtimeTypingTimers();
        clearWriteOptimizationCaches();
        setBooting(false);
        return;
      }

      let pendingSaved: UserProfile | undefined;
      try {
        const raw = localStorage.getItem(PENDING_PROFILE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as UserProfile;
          if (parsed && parsed.id === fbUser.uid) pendingSaved = parsed;
        }
      } catch {
        // Ignore
      }

      const profile = buildUserProfileFromFirebase(
        fbUser,
        undefined,
        currentUserRef.current?.id === fbUser.uid ? currentUserRef.current : pendingSaved
      );
      setCurrentUser(profile);
      setEmailVerified(fbUser.emailVerified);
      setProfileId((prev) => prev || profile.id);
      if (!profile.isAdmin) {
        setActiveTab((prev) => (prev === 'admin' ? 'feed' : prev));
      }
      setBooting(false);

      ensurePublicProfileExists(profile)
        .then(() => {
          if (pendingSaved) {
            try {
              localStorage.removeItem(PENDING_PROFILE_KEY);
            } catch {
              // Ignore
            }
          }
        })
        .catch((err) => {
          console.error('Public profile sync failed:', err);
          showToast(formatFirestoreWriteError(err));
        });
      syncUserMetaToFirestore(fbUser, profile.combination || '').catch(() => {});
      if (profile.isAdmin && fbUser.emailVerified && !syncedMissingProfilesRef.current) {
        syncedMissingProfilesRef.current = true;
        syncMissingPublicProfilesForAdmin()
          .then((restored) => {
            if (restored > 0) {
              showToast(`Restored ${restored} missing member account(s) into the directory.`);
            }
          })
          .catch(() => {});
      }
      if (profile.isAdmin && fbUser.emailVerified && !cleanedDupLyceeRef.current) {
        cleanedDupLyceeRef.current = true;
        cleanupDuplicateLyceeAccounts(profile.id)
          .then((count) => {
            if (count > 0) {
              showToast(`Cleaned ${count} old Lycée account(s). Yours is now the sole official Lycée de Ruhango account.`);
            }
          })
          .catch(() => {});
      }
    });
    return unsub;
  }, []);

  // Primitive deps for live real-time Firestore listeners
  const authUid = currentUser?.id || '';
  const authIsAdmin = Boolean(currentUser?.isAdmin);

  useEffect(() => {
    if (!authUid) return;

    // Hydrate local read-through cache (v3 with automatic v2 migration) + offline outbox queue
    const cachedMsgs = loadCachedMessages(authUid);
    const outboxItems = loadOutboxQueue(authUid);
    if (outboxItems.length > 0) {
      outboxItems.forEach((item) => {
        pendingMessagesRef.current.set(item.message.id, {
          ...item.message,
          deliveryPending: false,
          deliveryFailed: true,
        });
      });
    }
    if (cachedMsgs.length > 0 || outboxItems.length > 0) {
      const merged = new Map<string, ChatMessage>();
      cachedMsgs.forEach((m) => merged.set(m.id, m));
      outboxItems.forEach((item) => {
        merged.set(item.message.id, {
          ...item.message,
          deliveryPending: false,
          deliveryFailed: true,
        });
      });
      const initialList = Array.from(merged.values()).sort((a, b) => a.createdAt - b.createdAt);
      setUserMessages((prev) => (prev.length > 0 ? prev : initialList));
    }

    // Hydrate local-only viewed sets so feed/story state survives reloads with zero Firestore writes
    setLocalViewedStories(loadLocalViewedStories(authUid));
    setLocalViewedPosts(loadLocalViewedPosts(authUid));

    const unsubs: (() => void)[] = [];
    unsubs.push(
      subscribePublicProfiles((profiles) => {
        const next: Record<string, UserProfile> = {};
        profiles.forEach((p) => {
          next[p.id] = p;
        });
        setCloudUsers(next);
        const me = next[authUid];
        if (me) {
          setCurrentUser((prev) => {
            if (!prev || prev.id !== authUid) return prev;
            return {
              ...prev,
              ...me,
              email: prev.email,
              provider: prev.provider,
              isAdmin: prev.isAdmin || me.isAdmin,
              verified: prev.isAdmin ? true : me.verified,
            };
          });
        }
      }, showListenerError)
    );

    unsubs.push(subscribeFollows(setFollowEdges, showListenerError));
    unsubs.push(subscribePosts(setPosts, showListenerError));
    unsubs.push(subscribeStories(setStories, showListenerError));
    unsubs.push(subscribeNotes(setNotes, showListenerError));
    unsubs.push(subscribeAnnouncements(setAnnouncements, showListenerError));
    unsubs.push(
      subscribeAppRules((cfg) => {
        setAppRulesText(cfg.rulesText || DEFAULT_APP_RULES);
      }, showListenerError)
    );
    unsubs.push(subscribeAppGuides(setAppGuides, showListenerError));
    unsubs.push(subscribeMonetizationConfig(setMonetizationConfig, showListenerError));
    unsubs.push(
      subscribePayoutRecords(
        authUid,
        authIsAdmin && emailVerified,
        setPayoutRecords,
        showListenerError
      )
    );
    unsubs.push(
      subscribeVerificationRequests(
        authIsAdmin && emailVerified,
        authUid,
        setVerificationRequests,
        showListenerError
      )
    );
    unsubs.push(
      subscribeUserMessages(
        authUid,
        (msgs) => {
          const normalized = msgs.map((m) =>
            confirmedSentIdsRef.current.has(m.id) ? { ...m, deliveryPending: false, deliveryFailed: false } : m
          );
          const serverMap = new Map<string, ChatMessage>();
          normalized.forEach((m) => serverMap.set(m.id, m));
          const merged = [...normalized];
          pendingMessagesRef.current.forEach((pendingMsg, id) => {
            const serverMatch = serverMap.get(id);
            if (serverMatch && !serverMatch.deliveryPending) {
              pendingMessagesRef.current.delete(id);
              confirmedSentIdsRef.current.add(id);
            } else if (serverMatch && pendingMsg.deliveryFailed) {
              const idx = merged.findIndex((m) => m.id === id);
              if (idx >= 0) merged[idx] = { ...merged[idx], deliveryPending: false, deliveryFailed: true };
            } else if (!serverMatch) {
              merged.push(pendingMsg);
            }
          });
          merged.sort((a, b) => a.createdAt - b.createdAt);
          setUserMessages(merged);
        },
        showListenerError
      )
    );

    // Subscribe to conversation-level read/delivery cursors (keeps message docs write-once immutable)
    unsubs.push(subscribeConversationCursors(authUid, setConversationCursors, showListenerError));

    // Ephemeral online presence & connection status live in Firebase RTDB (ZERO Firestore writes)
    unsubs.push(startRealtimePresence(authUid));
    unsubs.push(subscribeRealtimePresence(setRtdbPresence));
    unsubs.push(subscribeConnectionStatus(setRtdbConnected));

    if (authIsAdmin && emailVerified) {
      unsubs.push(subscribeAllMessagesForAdmin(setAdminAllMessages, showListenerError));
    } else {
      setAdminAllMessages([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authUid, authIsAdmin, emailVerified, showListenerError]);

  // Persist a safe LRU read-through message cache so updates/reloads never lose visible history
  useEffect(() => {
    if (!authUid || userMessages.length === 0) return;
    saveCachedMessages(authUid, userMessages);
  }, [authUid, userMessages]);

  // Direct real-time two-way listener for the currently open conversation (no polling interval)
  useEffect(() => {
    if (!authUid || activeTab !== 'messages' || !activePeerId || activePeerId === authUid) {
      return;
    }
    return subscribeDirectConversation(
      authUid,
      activePeerId,
      (directMsgs) => {
        if (directMsgs.length >= 120) {
          setHasMoreOlderByPeer((prev) => (prev[activePeerId] === false ? prev : { ...prev, [activePeerId]: true }));
        }
        setUserMessages((prev) => {
          const map = new Map<string, ChatMessage>();
          prev.forEach((m) => map.set(m.id, m));
          directMsgs.forEach((raw) => {
            const m = confirmedSentIdsRef.current.has(raw.id)
              ? { ...raw, deliveryPending: false, deliveryFailed: false }
              : raw;
            map.set(m.id, m);
            if (!m.deliveryPending) {
              pendingMessagesRef.current.delete(m.id);
              confirmedSentIdsRef.current.add(m.id);
              removeOutboxMessage(authUid, m.id);
            }
          });
          return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
        });
      },
      showListenerError
    );
  }, [authUid, activeTab, activePeerId, showListenerError]);

  // Live typing indicator in Firebase RTDB for the currently open peer (ZERO Firestore writes)
  useEffect(() => {
    if (!authUid || activeTab !== 'messages' || !activePeerId || activePeerId === authUid) {
      setPeerTyping(false);
      return;
    }
    return subscribePeerTyping(authUid, activePeerId, setPeerTyping);
  }, [authUid, activeTab, activePeerId]);

  // Local-only minute clock for relative "last seen" labels (ZERO Firestore writes)
  useEffect(() => {
    if (!authUid) return;
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 60_000);
    const onVisibilityChange = () => {
      if (!document.hidden) setNowTick(Date.now());
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authUid]);

  // Automatically flush queued offline outgoing messages when connectivity returns
  useEffect(() => {
    if (!authUid || !rtdbConnected) return;
    const flushOutbox = async () => {
      if (flushingOutboxRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const queue = loadOutboxQueue(authUid);
      if (queue.length === 0) return;

      flushingOutboxRef.current = true;
      try {
        const now = Date.now();
        for (const item of queue) {
          if (item.nextRetryAt > now) continue;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
          const msgId = item.message.id;
          if (confirmedSentIdsRef.current.has(msgId)) {
            removeOutboxMessage(authUid, msgId);
            continue;
          }
          const attemptMsg: ChatMessage = {
            ...item.message,
            deliveryPending: true,
            deliveryFailed: false,
          };
          pendingMessagesRef.current.set(msgId, attemptMsg);
          setUserMessages((prev) =>
            prev.some((m) => m.id === msgId)
              ? prev.map((m) => (m.id === msgId ? attemptMsg : m))
              : [...prev, attemptMsg].sort((a, b) => a.createdAt - b.createdAt)
          );
          try {
            await syncMessageToFirestore(attemptMsg);
            confirmedSentIdsRef.current.add(msgId);
            removeOutboxMessage(authUid, msgId);
            const sentMsg: ChatMessage = {
              ...attemptMsg,
              deliveryPending: false,
              deliveryFailed: false,
            };
            pendingMessagesRef.current.set(msgId, sentMsg);
            setUserMessages((prev) => prev.map((m) => (m.id === msgId ? sentMsg : m)));
          } catch (err) {
            const permanent = isNonRetryableWriteError(err);
            markOutboxAttemptFailed(authUid, msgId, formatFirestoreWriteError(err), permanent);
            const failedMsg: ChatMessage = {
              ...attemptMsg,
              deliveryPending: false,
              deliveryFailed: true,
            };
            pendingMessagesRef.current.set(msgId, failedMsg);
            setUserMessages((prev) => prev.map((m) => (m.id === msgId ? failedMsg : m)));
            if (permanent) {
              // Never loop on quota-exceeded or invalid-argument errors
              break;
            }
          }
        }
      } finally {
        flushingOutboxRef.current = false;
      }
    };

    const runTimer = window.setTimeout(() => {
      flushOutbox().catch(() => {});
    }, 800);
    const onOnline = () => {
      flushOutbox().catch(() => {});
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.clearTimeout(runTimer);
      window.removeEventListener('online', onOnline);
    };
  }, [authUid, rtdbConnected]);

  // Combined user directory (strictly real online Firestore profiles + live /follows graph)
  const users = useMemo<Record<string, UserProfile>>(() => {
    const followersMap = new Map<string, string[]>();
    const followingMap = new Map<string, string[]>();
    for (const edge of followEdges) {
      if (!edge.followerId || !edge.targetId || edge.followerId === edge.targetId) continue;
      let fList = followersMap.get(edge.targetId);
      if (!fList) {
        fList = [];
        followersMap.set(edge.targetId, fList);
      }
      if (!fList.includes(edge.followerId)) fList.push(edge.followerId);

      let gList = followingMap.get(edge.followerId);
      if (!gList) {
        gList = [];
        followingMap.set(edge.followerId, gList);
      }
      if (!gList.includes(edge.targetId)) gList.push(edge.targetId);
    }

    const map: Record<string, UserProfile> = {};
    Object.entries(cloudUsers).forEach(([id, profile]) => {
      map[id] = {
        ...profile,
        followers: followersMap.get(id) || [],
        following: followingMap.get(id) || [],
      };
    });
    if (currentUser && !map[currentUser.id]) {
      map[currentUser.id] = {
        ...currentUser,
        followers: followersMap.get(currentUser.id) || [],
        following: followingMap.get(currentUser.id) || [],
      };
    } else if (currentUser && map[currentUser.id]) {
      const adminFlag = Boolean(currentUser.isAdmin || isAdminEmail(currentUser.email));
      map[currentUser.id] = {
        ...map[currentUser.id],
        email: currentUser.email,
        isAdmin: adminFlag,
        verified: adminFlag ? true : map[currentUser.id].verified,
      };
    }
    return map;
  }, [cloudUsers, currentUser, followEdges]);

  useEffect(() => {
    usersRef.current = users;
  }, [users]);

  // Single official Lycée de Ruhango account (Kwitonda's admin account)
  const officialProfileId = useMemo<string | null>(() => {
    if (currentUser && (currentUser.isAdmin || isAdminEmail(currentUser.email))) {
      return currentUser.id;
    }
    const found = Object.values(users).find((u) => {
      const uname = (u.username || '').toLowerCase();
      return u.isAdmin || uname === 'lycee_de_ruhango' || uname === 'ikirezi_admin';
    });
    return found?.id || null;
  }, [users, currentUser]);

  const onlineUserIds = useMemo(() => {
    const ids = new Set<string>();
    if (currentUser) ids.add(currentUser.id);
    if (isRealtimeDatabaseConfigured()) {
      Object.entries(rtdbPresence).forEach(([uid, entry]) => {
        if (entry?.online) ids.add(uid);
      });
    } else {
      Object.values(cloudUsers).forEach((u) => {
        if (nowTick - (u.lastActive || 0) < ONLINE_WINDOW_MS) {
          ids.add(u.id);
        }
      });
    }
    return Array.from(ids);
  }, [cloudUsers, currentUser, nowTick, rtdbPresence]);

  // Load persisted blocked users per account
  useEffect(() => {
    if (!currentUser?.id) {
      setBlockedUserIds([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`ikirezi_blocked_${currentUser.id}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setBlockedUserIds(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      setBlockedUserIds([]);
    }
  }, [currentUser?.id]);

  const handleToggleBlockUser = useCallback(
    (targetUid: string) => {
      if (!currentUser?.id || targetUid === currentUser.id) return;
      setBlockedUserIds((prev) => {
        const exists = prev.includes(targetUid);
        const next = exists ? prev.filter((id) => id !== targetUid) : [...prev, targetUid];
        try {
          localStorage.setItem(`ikirezi_blocked_${currentUser.id}`, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        const name = users[targetUid]?.name || 'User';
        showToast(exists ? `Unblocked ${name}.` : `Blocked ${name}. Their stories are now hidden.`);
        return next;
      });
    },
    [currentUser?.id, users, showToast]
  );

  // Enforce story privacy audiences & blocked users filter, and group same user's stories together
  const visibleStories = useMemo(() => {
    if (!currentUser) return [];
    const allowed = stories.filter((s) => {
      if (s.userId === currentUser.id || currentUser.isAdmin) return true;
      if (blockedUserIds.includes(s.userId)) return false;
      if (s.excludedUserIds?.includes(currentUser.id)) return false;
      if (s.privacy === 'only') {
        return Boolean(s.allowedUserIds?.includes(currentUser.id));
      }
      return true;
    });
    // Sort so stories from the same user are contiguous and oldest->newest within a user
    const userLatest = new Map<string, number>();
    allowed.forEach((s) => {
      const prev = userLatest.get(s.userId) || 0;
      if (s.createdAt > prev) userLatest.set(s.userId, s.createdAt);
    });
    return [...allowed]
      .map((s) =>
        localViewedStories.has(s.id) && !s.seenBy.includes(currentUser.id)
          ? { ...s, seenBy: [...s.seenBy, currentUser.id] }
          : s
      )
      .sort((a, b) => {
        if (a.userId === b.userId) return a.createdAt - b.createdAt;
        if (a.userId === currentUser.id) return -1;
        if (b.userId === currentUser.id) return 1;
        return (userLatest.get(b.userId) || 0) - (userLatest.get(a.userId) || 0);
      });
  }, [stories, currentUser, blockedUserIds, localViewedStories]);

  // Merge local-only viewed posts into FeedView (raw `posts` stays exact for monetization payouts)
  const postsForFeed = useMemo<PostItem[]>(() => {
    if (!currentUser || localViewedPosts.size === 0) return posts;
    const uid = currentUser.id;
    return posts.map((p) => {
      if (!localViewedPosts.has(p.id) || (p.viewedBy || []).includes(uid)) return p;
      return { ...p, viewedBy: [...(p.viewedBy || []), uid] };
    });
  }, [posts, currentUser, localViewedPosts]);

  // Derive monotonic delivery & read status from write-once messages + conversationCursors
  // (Backward compatible with legacy messages that already carry delivered: true / seen: true)
  const effectiveMessages = useMemo<ChatMessage[]>(() => {
    if (userMessages.length === 0) return userMessages;
    return userMessages.map((m) => {
      if (m.deliveryPending || m.deliveryFailed) return m;
      const pairId = getPairId(m.sender, m.receiver);
      const cursor = conversationCursors[pairId];
      if (!cursor) return m;
      const receiverSeenAt = cursor.seenAtMs[m.receiver] || 0;
      const receiverDeliveredAt = cursor.deliveredAtMs[m.receiver] || 0;
      const seen = Boolean(m.seen) || m.createdAt <= receiverSeenAt;
      const delivered = seen || Boolean(m.delivered) || m.createdAt <= receiverDeliveredAt;
      if (seen === Boolean(m.seen) && delivered === Boolean(m.delivered)) {
        return m;
      }
      return { ...m, delivered, seen };
    });
  }, [userMessages, conversationCursors]);

  // Build real-time Mailbox for currentUser from Firestore messages + announcements + verification
  const mailbox = useMemo<Mailbox>(() => {
    if (!currentUser) return { chats: {}, notifications: [] };
    const chats: Mailbox['chats'] = {};
    const readSet = new Set(readNotifIds);

    effectiveMessages.forEach((m) => {
      const peerId = m.sender === currentUser.id ? m.receiver : m.sender;
      if (!peerId) return;
      if (!chats[peerId]) {
        chats[peerId] = { unread: 0, messages: [] };
      }
      chats[peerId].messages.push(m);
      if (m.receiver === currentUser.id && !m.seen && peerId !== activePeerId) {
        chats[peerId].unread += 1;
      }
    });

    const notifications: AppNotification[] = [];

    // Incoming unread messages as notifications
    effectiveMessages
      .filter((m) => m.receiver === currentUser.id && !m.seen)
      .slice(-20)
      .reverse()
      .forEach((m) => {
        const nid = `msg_${m.id}`;
        notifications.push({
          id: nid,
          type: 'message',
          actorId: m.sender,
          text: m.text ? `sent: "${m.text.slice(0, 60)}"` : m.image ? 'sent you a photo.' : 'sent you a sticker.',
          refId: m.id,
          createdAt: m.createdAt,
          read: readSet.has(nid),
        });
      });

    // Official announcements
    announcements.forEach((a) => {
      const nid = `ann_${a.id}`;
      notifications.push({
        id: nid,
        type: 'announcement',
        actorId: a.authorId || officialProfileId || currentUser.id,
        text: `Announcement: ${a.title}`,
        refId: a.id,
        createdAt: a.createdAt,
        read: readSet.has(nid),
      });
    });

    // My verification status
    const myReq = verificationRequests.find((r) => r.userId === currentUser.id);
    if (myReq && myReq.status !== 'pending') {
      const nid = `ver_${myReq.userId}_${myReq.status}`;
      notifications.push({
        id: nid,
        type: 'verification',
        actorId: officialProfileId || currentUser.id,
        text:
          myReq.status === 'approved'
            ? 'Your Ikirezi verified badge was approved!'
            : 'Your verification request was declined.',
        refId: currentUser.id,
        createdAt: myReq.createdAt,
        read: readSet.has(nid),
      });
    }

    // Post likes & comments on MY posts
    posts
      .filter((p) => p.userId === currentUser.id)
      .forEach((p) => {
        p.likedBy
          .filter((uid) => uid !== currentUser.id)
          .forEach((uid) => {
            const nid = `like_${p.id}_${uid}`;
            notifications.push({
              id: nid,
              type: 'like',
              actorId: uid,
              text: `liked your post: "${(p.caption || 'photo').slice(0, 40)}"`,
              refId: p.id,
              createdAt: p.createdAt + 1,
              read: readSet.has(nid),
            });
          });
        p.comments
          .filter((c) => c.userId !== currentUser.id)
          .slice(-10)
          .forEach((c) => {
            const nid = `cmt_${p.id}_${c.id}`;
            notifications.push({
              id: nid,
              type: 'comment',
              actorId: c.userId,
              text: `commented: "${(c.text || 'sticker').slice(0, 50)}"`,
              refId: p.id,
              createdAt: c.createdAt,
              read: readSet.has(nid),
            });
          });
      });

    notifications.sort((a, b) => b.createdAt - a.createdAt);
    return { chats, notifications: notifications.slice(0, 60) };
  }, [currentUser, effectiveMessages, posts, announcements, verificationRequests, activePeerId, readNotifIds, officialProfileId]);

  // Build mailboxes map for Admin Dashboard from real-time adminAllMessages
  const adminMailboxes = useMemo<Record<string, Mailbox>>(() => {
    const map: Record<string, Mailbox> = {};
    adminAllMessages.forEach((m) => {
      const a = m.sender;
      const b = m.receiver;
      if (!a || !b) return;
      if (!map[a]) map[a] = { chats: {}, notifications: [] };
      if (!map[a].chats[b]) map[a].chats[b] = { unread: 0, messages: [] };
      map[a].chats[b].messages.push(m);
    });
    return map;
  }, [adminAllMessages]);

  const unreadMsgCount = useMemo(
    () => Object.values(mailbox.chats).reduce((sum, ch) => sum + (ch.unread || 0), 0),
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
    updateAppIconBadge(total).catch(() => {});
  }, [unreadMsgCount, unreadNotifCount]);

  // Handle taps on home-screen/desktop notifications (both SW postMessage and launch query params)
  useEffect(() => {
    if (!currentUser) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const chatParam = params.get('chat');
      const tabParam = params.get('tab');
      if (chatParam) {
        setActiveTab('messages');
        setActivePeerId(chatParam);
        window.history.replaceState({}, '', window.location.pathname);
      } else if (tabParam === 'notifications') {
        setActiveTab('notifications');
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // Ignore URL errors
    }

    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        action?: string;
        data?: { type?: string; actorId?: string; postId?: string };
      };
      if (!payload || payload.type !== 'IKIREZI_NOTIFICATION_CLICK') return;
      const d = payload.data || {};
      if (d.type === 'message' && d.actorId) {
        setActiveTab('messages');
        setActivePeerId(d.actorId);
      } else if (d.type === 'like' || d.type === 'comment') {
        setActiveTab('feed');
      } else if (d.type === 'announcement') {
        setActiveTab('notifications');
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [currentUser?.id]);

  // Debounced conversation-level delivery & read cursor updates (1 doc write per conversation batch,
  // ZERO updates to individual message documents!)
  useEffect(() => {
    if (!currentUser) return;
    const myId = currentUser.id;

    const scheduleFlush = () => {
      if (cursorFlushTimerRef.current) {
        window.clearTimeout(cursorFlushTimerRef.current);
      }
      cursorFlushTimerRef.current = window.setTimeout(() => {
        cursorFlushTimerRef.current = null;
        const canSeeActive = activeTab === 'messages' && Boolean(activePeerId) && !document.hidden;
        const maxByPeer = new Map<string, number>();

        for (const m of userMessages) {
          if (m.receiver !== myId || m.deliveryPending || m.deliveryFailed) continue;
          const prevMax = maxByPeer.get(m.sender) || 0;
          if (m.createdAt > prevMax) maxByPeer.set(m.sender, m.createdAt);
        }

        maxByPeer.forEach((maxTs, peerId) => {
          const pairId = getPairId(myId, peerId);
          const existing = conversationCursors[pairId];
          const prevSeen = existing?.seenAtMs[myId] || 0;
          const prevDelivered = existing?.deliveredAtMs[myId] || 0;
          const isOpen = canSeeActive && peerId === activePeerId;

          if (isOpen && maxTs > prevSeen) {
            updateConversationCursor(myId, peerId, { deliveredAtMs: maxTs, seenAtMs: maxTs }).catch(
              () => {}
            );
          } else if (!isOpen && maxTs > prevDelivered) {
            updateConversationCursor(myId, peerId, { deliveredAtMs: maxTs }).catch(() => {});
          }
        });
      }, 600);
    };

    scheduleFlush();
    const onVisibility = () => {
      if (!document.hidden) scheduleFlush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (cursorFlushTimerRef.current) {
        window.clearTimeout(cursorFlushTimerRef.current);
        cursorFlushTimerRef.current = null;
      }
    };
  }, [currentUser, activePeerId, activeTab, userMessages, conversationCursors]);

  // Trigger WhatsApp-style home/lock-screen + interactive heads-up banner for new alerts
  useEffect(() => {
    if (!currentUser) {
      notifBaselineReadyRef.current = false;
      return;
    }
    const items = mailbox.notifications;
    if (!notifBaselineReadyRef.current) {
      // Seed baseline after first load so old history never spams the user
      if (items.length > 0 || userMessages.length > 0 || posts.length > 0) {
        items.forEach((n) => recordNotifiedId(n.id));
        notifBaselineReadyRef.current = true;
      }
      return;
    }

    const seenSet = loadNotifiedIds();
    const fresh = items.find((n) => !n.read && !seenSet.has(n.id));
    if (!fresh) return;
    recordNotifiedId(fresh.id);

    const isMsg = fresh.type === 'message' || fresh.type === 'story_reply';
    const isLikeOrCmt = fresh.type === 'like' || fresh.type === 'comment';
    const isAnn = fresh.type === 'announcement';

    if (isMsg && !notifPrefs.messages) return;
    if (isLikeOrCmt && !notifPrefs.likes) return;
    if (isAnn && !notifPrefs.announcements) return;
    if (!notifPrefs.osEnabled) return;

    const actor = users[fresh.actorId];
    const actorName = actor?.name || (isAnn ? 'Lycée de Ruhango' : 'Ikirezi Member');

    // Don't pop banner for the exact chat currently open on screen
    if (isMsg && activeTab === 'messages' && activePeerRef.current === fresh.actorId && !document.hidden) {
      return;
    }

    const mappedType: BannerAlert['type'] = isMsg
      ? 'message'
      : fresh.type === 'like'
        ? 'like'
        : fresh.type === 'comment'
          ? 'comment'
          : 'announcement';

    setBannerAlert({
      id: fresh.id,
      type: mappedType,
      actorId: fresh.actorId,
      actorName,
      actorAvatar: actor?.avatar,
      text: fresh.text,
      postId: fresh.type === 'like' || fresh.type === 'comment' ? fresh.refId || undefined : undefined,
    });
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBannerAlert(null), 9000);

    // Show OS / Home Screen / Lock Screen PWA Notification with live icon badge count
    const badgeTotal = unreadMsgCount + unreadNotifCount;
    showSystemNotification({
      id: fresh.id,
      title: actorName,
      body: fresh.text,
      icon: actor?.avatar || '/pwa-192x192.png',
      tag: mappedType === 'message' ? `msg_${fresh.actorId}` : fresh.id,
      actorId: fresh.actorId,
      postId: fresh.type === 'like' || fresh.type === 'comment' ? fresh.refId || undefined : undefined,
      badgeCount: Math.max(1, badgeTotal),
      type: mappedType,
    }).catch(() => {});
  }, [mailbox.notifications, currentUser, notifPrefs, users, activeTab, userMessages.length, posts.length, unreadMsgCount, unreadNotifCount]);

  function persistReadNotifs(nextIds: string[]) {
    const trimmed = nextIds.slice(-150);
    setReadNotifIds(trimmed);
    try {
      localStorage.setItem(READ_NOTIFS_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore
    }
  }

  function handleAuthenticated(user: UserProfile, message?: string) {
    const verified = Boolean(auth.currentUser?.emailVerified);
    setCurrentUser(user);
    setEmailVerified(verified);
    setActiveTab(user.isAdmin || isAdminEmail(user.email) ? 'admin' : 'feed');
    setActivePeerId(null);
    // Keep signup profile locally as backup until Firestore confirms write
    try {
      localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(user));
    } catch {
      // Ignore
    }
    // AuthView and onAuthStateChanged already synchronize user meta and public profile (deduped)
    if (message) showToast(message);
  }

  async function handleLogout() {
    try {
      await firebaseSignOut();
    } catch {
      // Clear local session state even if offline
    }
    try {
      localStorage.removeItem(LAST_TAB_KEY);
      localStorage.removeItem(LAST_PEER_KEY);
      localStorage.removeItem(PENDING_PROFILE_KEY);
    } catch {
      // Ignore
    }
    setCurrentUser(null);
    setEmailVerified(false);
    setActivePeerId(null);
    setActiveTab('feed');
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
    // Read receipts are committed in one batched pass by the visibility-aware receipt effect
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

    const trimmedText = (payload.text || '').trim().slice(0, 1500);
    if (!payload.image) {
      const fingerprint = `${payload.receiverId}|${trimmedText}|${payload.sticker || ''}|${payload.replyTo || ''}`;
      const nowCheck = Date.now();
      if (
        lastSendFingerprintRef.current.key === fingerprint &&
        nowCheck - lastSendFingerprintRef.current.at < 1200
      ) {
        return;
      }
      lastSendFingerprintRef.current = { key: fingerprint, at: nowCheck };
    }

    const now = Date.now();
    const msgId = makeId('m');
    let imageUrl: string | null = null;
    let storagePath: string | null = null;

    if (payload.image) {
      const prepared = await prepareMediaForCloud(
        `messages/${currentUser.id}/${msgId}`,
        payload.image,
        'image',
        320_000
      );
      if (!prepared) {
        const msg = 'Image is too large to send. Please pick a smaller photo.';
        showToast(msg);
        throw new Error(msg);
      }
      imageUrl = prepared.url;
      storagePath = prepared.storagePath || null;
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
      delivered: false,
      seen: false,
      deliveryPending: true,
    };

    // If currently offline, queue safely in local outbox without blocking on network timeout
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineMsg: ChatMessage = { ...msg, deliveryPending: false, deliveryFailed: true };
      pendingMessagesRef.current.set(msgId, offlineMsg);
      enqueueOutboxMessage(currentUser.id, offlineMsg, 'Offline — queued to send when online.');
      setUserMessages((prev) =>
        prev.some((m) => m.id === msgId)
          ? prev
          : [...prev, offlineMsg].sort((a, b) => a.createdAt - b.createdAt)
      );
      showToast('Saved offline — will send automatically when connected.');
      return;
    }

    // Optimistic append + pending map so rapid back-to-back messages never flicker or get overwritten
    pendingMessagesRef.current.set(msgId, msg);
    setUserMessages((prev) =>
      prev.some((m) => m.id === msgId) ? prev : [...prev, msg].sort((a, b) => a.createdAt - b.createdAt)
    );
    try {
      await syncMessageToFirestore(msg);
      confirmedSentIdsRef.current.add(msgId);
      removeOutboxMessage(currentUser.id, msgId);
      const sentMsg: ChatMessage = { ...msg, deliveryPending: false, deliveryFailed: false };
      if (pendingMessagesRef.current.has(msgId)) {
        pendingMessagesRef.current.set(msgId, sentMsg);
      }
      setUserMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, deliveryPending: false, deliveryFailed: false } : m
        )
      );
    } catch (err) {
      const failedMsg: ChatMessage = { ...msg, deliveryPending: false, deliveryFailed: true };
      pendingMessagesRef.current.set(msgId, failedMsg);
      setUserMessages((prev) =>
        prev.map((m) => (m.id === msgId ? failedMsg : m))
      );
      const friendly = formatFirestoreWriteError(err);
      if (!isNonRetryableWriteError(err)) {
        enqueueOutboxMessage(currentUser.id, failedMsg, friendly);
      }
      showToast(friendly);
    }
  }

  async function handleRetryMessage(messageId: string) {
    if (!currentUser || retryingMsgIdsRef.current.has(messageId)) return;
    const target =
      pendingMessagesRef.current.get(messageId) ||
      userMessages.find((m) => m.id === messageId);
    if (!target || target.sender !== currentUser.id) return;
    retryingMsgIdsRef.current.add(messageId);
    const retrying: ChatMessage = { ...target, deliveryPending: true, deliveryFailed: false };
    pendingMessagesRef.current.set(messageId, retrying);
    setUserMessages((prev) => prev.map((m) => (m.id === messageId ? retrying : m)));
    try {
      await syncMessageToFirestore(retrying);
      confirmedSentIdsRef.current.add(messageId);
      removeOutboxMessage(currentUser.id, messageId);
      const sentMsg: ChatMessage = { ...retrying, deliveryPending: false, deliveryFailed: false };
      pendingMessagesRef.current.set(messageId, sentMsg);
      setUserMessages((prev) => prev.map((m) => (m.id === messageId ? sentMsg : m)));
      showToast('Message sent!');
    } catch (err) {
      const failedMsg: ChatMessage = { ...retrying, deliveryPending: false, deliveryFailed: true };
      pendingMessagesRef.current.set(messageId, failedMsg);
      setUserMessages((prev) => prev.map((m) => (m.id === messageId ? failedMsg : m)));
      const friendly = formatFirestoreWriteError(err);
      markOutboxAttemptFailed(currentUser.id, messageId, friendly, isNonRetryableWriteError(err));
      showToast(friendly);
    } finally {
      retryingMsgIdsRef.current.delete(messageId);
    }
  }

  async function handleDeleteMessage(peerId: string, messageId: string) {
    if (!currentUser) return;
    const found =
      pendingMessagesRef.current.get(messageId) ||
      userMessages.find((m) => m.id === messageId) ||
      mailbox.chats[peerId]?.messages.find((m) => m.id === messageId);
    pendingMessagesRef.current.delete(messageId);
    confirmedSentIdsRef.current.delete(messageId);
    removeOutboxMessage(currentUser.id, messageId);
    setUserMessages((prev) => prev.filter((m) => m.id !== messageId));
    if (found?.deliveryFailed) {
      return;
    }
    try {
      await deleteMessageFromFirestore(messageId, found?.storagePath);
      showToast('Message deleted for both users.');
    } catch (err) {
      if (found) setUserMessages((prev) => [...prev, found].sort((a, b) => a.createdAt - b.createdAt));
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleAdminDeleteChatMessage(_ownerId: string, _peerId: string, messageId: string) {
    const found =
      adminAllMessages.find((m) => m.id === messageId) ||
      userMessages.find((m) => m.id === messageId);
    setAdminAllMessages((prev) => prev.filter((m) => m.id !== messageId));
    setUserMessages((prev) => prev.filter((m) => m.id !== messageId));
    try {
      await deleteMessageFromFirestore(messageId, found?.storagePath);
      showToast('Chat message removed from Firebase.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  function handleTyping(peerId: string, isTyping: boolean) {
    if (!currentUser) return;
    setRealtimeTyping(currentUser.id, peerId, isTyping);
  }

  async function handleLoadOlderMessages(peerId: string) {
    if (!currentUser || !peerId || loadingOlderByPeer[peerId]) return;
    const existing = mailbox.chats[peerId]?.messages || [];
    const oldestTs = existing.length > 0 ? existing[0].createdAt : 0;
    if (!oldestTs) {
      setHasMoreOlderByPeer((prev) => ({ ...prev, [peerId]: false }));
      return;
    }
    setLoadingOlderByPeer((prev) => ({ ...prev, [peerId]: true }));
    try {
      const { messages: older, hasMore } = await loadOlderConversationMessages(
        currentUser.id,
        peerId,
        oldestTs,
        40
      );
      setHasMoreOlderByPeer((prev) => ({ ...prev, [peerId]: hasMore }));
      if (older.length > 0) {
        setUserMessages((prev) => {
          const map = new Map<string, ChatMessage>();
          prev.forEach((m) => map.set(m.id, m));
          older.forEach((m) => {
            if (!map.has(m.id)) map.set(m.id, m);
          });
          return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
        });
      }
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      setLoadingOlderByPeer((prev) => ({ ...prev, [peerId]: false }));
    }
  }

  async function handleToggleFollow(targetId: string) {
    if (!currentUser || !targetId || targetId === currentUser.id) return;
    if (pendingFollowRef.current.has(targetId)) return;
    const target = users[targetId];
    if (!target) {
      showToast('This account is still loading. Try again in a moment.');
      return;
    }
    pendingFollowRef.current.add(targetId);
    const followId = `${currentUser.id}__${targetId}`;
    const isFollowing = followEdges.some(
      (e) => e.id === followId || (e.followerId === currentUser.id && e.targetId === targetId)
    );
    const willFollow = !isFollowing;
    const prevEdges = followEdges;

    setFollowEdges((prev) => {
      if (willFollow) {
        if (prev.some((e) => e.id === followId)) return prev;
        return [...prev, { id: followId, followerId: currentUser.id, targetId }];
      }
      return prev.filter(
        (e) => !(e.id === followId || (e.followerId === currentUser.id && e.targetId === targetId))
      );
    });

    try {
      await setFollowRelationInFirestore(currentUser.id, targetId, willFollow);
      showToast(willFollow ? `Following ${target.name}.` : `Unfollowed ${target.name}.`);
    } catch (err) {
      setFollowEdges(prevEdges);
      showToast(formatFirestoreWriteError(err));
    } finally {
      pendingFollowRef.current.delete(targetId);
    }
  }

  async function handleSaveNote(text: string) {
    if (!currentUser) return;
    const prevText = notes[currentUser.id] || '';
    const trimmed = text.trim();
    if (trimmed === prevText.trim()) return;
    setNotes((prev) => {
      const next = { ...prev };
      if (trimmed) next[currentUser.id] = trimmed;
      else delete next[currentUser.id];
      return next;
    });
    try {
      await saveNoteInFirestore(currentUser.id, trimmed);
      showToast(trimmed ? 'Note updated online.' : 'Note cleared.');
    } catch (err) {
      setNotes((prev) => {
        const next = { ...prev };
        if (prevText) next[currentUser.id] = prevText;
        else delete next[currentUser.id];
        return next;
      });
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read story media file.'));
      reader.readAsDataURL(blob);
    });
  }

  async function handlePublishStory(payload: StoryPublishPayload) {
    if (!currentUser || publishingStoryRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('No internet connection. Connect and try publishing your story again.');
    }
    publishingStoryRef.current = true;
    try {
      const storyId = makeId('s');
      let finalMediaType: 'image' | 'video' = payload.mediaType;
      let finalUrl = '';
      let finalStoragePath = '';
      let triedBlobStorage = false;

      // 1. Try uploading video/media blob to Firebase Storage first
      if (payload.renderedBlob && payload.renderedBlob.size > 0) {
        triedBlobStorage = true;
        const mime = (payload.renderedBlob.type || '').toLowerCase();
        const ext = mime.includes('mp4') ? 'mp4' : mime.includes('quicktime') ? 'mov' : 'webm';
        const uploaded = await uploadBlobToStorage(
          `stories/${currentUser.id}/${storyId}.${ext}`,
          payload.renderedBlob
        );
        if (uploaded) {
          finalMediaType = 'video';
          finalUrl = uploaded.url;
          finalStoragePath = uploaded.storagePath;
        } else if (payload.src.startsWith('data:image/')) {
          finalMediaType = 'image';
        }
      }

      // 2. Fallback to compact inline Firestore sync (photos + small <=240KB videos)
      if (!finalUrl) {
        if (finalMediaType === 'video' && !payload.src.startsWith('data:image/')) {
          if (payload.renderedBlob && payload.renderedBlob.size > 0 && payload.renderedBlob.size <= 240_000) {
            const inlineVideo = await blobToDataUrl(payload.renderedBlob);
            if (inlineVideo.startsWith('data:video/') && inlineVideo.length <= 330_000) {
              finalUrl = inlineVideo;
            }
          } else if (payload.src.startsWith('data:video/') && payload.src.length <= 330_000) {
            finalUrl = payload.src;
          } else if (!triedBlobStorage && payload.src.startsWith('data:video/')) {
            const prepared = await prepareMediaForCloud(
              `stories/${currentUser.id}/${storyId}`,
              payload.src,
              'video',
              320_000
            );
            if (prepared) {
              finalUrl = prepared.url;
              finalStoragePath = prepared.storagePath || '';
            }
          }

          if (!finalUrl) {
            throw new Error(
              'Video story needs Firebase Storage enabled. Try a photo story or a very short clip (under 240 KB).'
            );
          }
        } else {
          const prepared = await prepareMediaForCloud(
            `stories/${currentUser.id}/${storyId}`,
            payload.src,
            'image',
            320_000
          );
          if (!prepared) {
            throw new Error('Image is too large for online sync. Try another photo.');
          }
          finalMediaType = 'image';
          finalUrl = prepared.url;
          finalStoragePath = prepared.storagePath || '';
        }
      }

      const story: StoryItem = {
        id: storyId,
        userId: currentUser.id,
        mediaType: finalMediaType,
        src: finalUrl,
        storagePath: finalStoragePath || null,
        caption: (payload.caption || '').trim().slice(0, 240),
        createdAt: Date.now(),
        seenBy: [currentUser.id],
        likedBy: [],
        durationSec: Math.max(3, Math.min(30, Math.round(payload.durationSec || 6))),
        privacy: payload.privacy || 'contacts',
        allowedUserIds: payload.allowedUserIds || [],
        excludedUserIds: payload.excludedUserIds || [],
        bgStyle: payload.bgStyle || '',
      };

      await syncStoryToFirestore(story);
      setStories((prev) => (prev.some((s) => s.id === storyId) ? prev : [story, ...prev]));
      const audienceCount =
        story.privacy === 'only'
          ? story.allowedUserIds?.length || 0
          : Math.max(
              0,
              Object.keys(users).length - 1 - (story.excludedUserIds?.length || 0)
            );
      showToast(
        story.mediaType === 'video'
          ? `Video story published to ${audienceCount} contact${audienceCount === 1 ? '' : 's'}! Expires in 12 hours.`
          : `Story published to ${audienceCount} contact${audienceCount === 1 ? '' : 's'}! Expires in 24 hours.`
      );
    } catch (err) {
      throw new Error(formatFirestoreWriteError(err));
    } finally {
      publishingStoryRef.current = false;
    }
  }

  async function handleMarkStorySeen(storyId: string) {
    if (!currentUser || !storyId) return;
    const newlyAdded = recordLocalViewedStory(currentUser.id, storyId);
    if (!newlyAdded) return;
    setLocalViewedStories((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      return next;
    });
  }

  async function handleToggleStoryLike(storyId: string) {
    if (!currentUser || storyLikeInFlightRef.current.has(storyId)) return;
    const target = stories.find((s) => s.id === storyId);
    if (!target) return;
    storyLikeInFlightRef.current.add(storyId);
    const liked = target.likedBy.includes(currentUser.id);
    const willLike = !liked;
    const likedBy = liked
      ? target.likedBy.filter((id) => id !== currentUser.id)
      : [...target.likedBy, currentUser.id];
    setStories((prev) => prev.map((s) => (s.id === storyId ? { ...s, likedBy } : s)));
    try {
      await toggleStoryLikeInFirestore(storyId, currentUser.id, willLike);
    } catch (err) {
      setStories((prev) =>
        prev.map((s) => (s.id === storyId ? { ...s, likedBy: target.likedBy } : s))
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      storyLikeInFlightRef.current.delete(storyId);
    }
  }

  async function handleEditStoryCaption(storyId: string, caption: string) {
    if (!currentUser) return;
    const target = stories.find((s) => s.id === storyId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    const trimmed = caption.trim();
    if (trimmed === (target.caption || '').trim()) return;
    setStories((prev) => prev.map((s) => (s.id === storyId ? { ...s, caption: trimmed } : s)));
    try {
      await updateStoryCaptionInFirestore(storyId, trimmed);
      showToast('Story caption updated.');
    } catch (err) {
      setStories((prev) =>
        prev.map((s) => (s.id === storyId ? { ...s, caption: target.caption } : s))
      );
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeleteStory(storyId: string) {
    if (!currentUser || deletingStoryIdsRef.current.has(storyId)) return;
    const target = stories.find((s) => s.id === storyId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    deletingStoryIdsRef.current.add(storyId);
    try {
      await deleteStoryFromFirestore(storyId, target.storagePath, target.musicStoragePath);
      setStories((prev) => prev.filter((s) => s.id !== storyId));
      showToast('Story deleted online.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      deletingStoryIdsRef.current.delete(storyId);
    }
  }

  async function handlePublishPost(payload: {
    media: PostMediaItem[];
    caption: string;
    location: string;
    poll: { question: string; options: { text: string }[] } | null;
  }) {
    if (!currentUser || publishingPostRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('No internet connection. Connect and try posting again.');
    }
    publishingPostRef.current = true;
    try {
      const postId = makeId('p');
      const uploadedMedia: PostMediaItem[] = [];
      const perImageBudget =
        payload.media.length > 1
          ? Math.max(95_000, Math.floor(600_000 / payload.media.length))
          : 320_000;

      for (let i = 0; i < payload.media.length; i += 1) {
        const m = payload.media[i];
        const prepared = await prepareMediaForCloud(
          `posts/${currentUser.id}/${postId}_${i}`,
          m.src,
          m.type,
          perImageBudget
        );
        if (!prepared) {
          throw new Error(
            m.type === 'video'
              ? 'Video upload needs Firebase Storage enabled. Try posting photos or enable Storage in Firebase Console.'
              : 'One photo is too large for online sync. Try fewer or smaller photos.'
          );
        }
        uploadedMedia.push({
          type: m.type,
          src: prepared.url,
          storagePath: prepared.storagePath || null,
        });
      }

      const post: PostItem = {
        id: postId,
        userId: currentUser.id,
        location: (payload.location || 'Ruhango, Rwanda').trim().slice(0, 80),
        media: uploadedMedia,
        audio: null,
        poll: payload.poll
          ? {
              question: payload.poll.question,
              options: payload.poll.options.map((o) => ({ text: o.text, votes: 0 })),
              votedBy: {},
            }
          : null,
        reactions: {},
        reposts: 0,
        repostedBy: [],
        repostedFrom: null,
        pinned: false,
        caption: (payload.caption || '').trim().slice(0, 1200),
        likedBy: [],
        viewedBy: [currentUser.id],
        bookmarkedBy: [],
        createdAt: Date.now(),
        comments: [],
      };

      await syncPostToFirestore(post);
      setPosts((prev) => (prev.some((p) => p.id === postId) ? prev : [post, ...prev]));
      setActiveTab('feed');
      showToast('Post published for everyone! Media auto-removes after 10 days.');
    } catch (err) {
      const friendly = formatFirestoreWriteError(err);
      throw new Error(friendly);
    } finally {
      publishingPostRef.current = false;
    }
  }

  async function handleToggleLike(postId: string) {
    if (!currentUser) return;
    const lockKey = `like:${postId}`;
    if (postEngageInFlightRef.current.has(lockKey)) return;
    const target = postsRef.current.find((p) => p.id === postId);
    if (!target) return;
    postEngageInFlightRef.current.add(lockKey);
    const liked = target.likedBy.includes(currentUser.id);
    const willLike = !liked;
    const myId = currentUser.id;
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const nextLikedBy = willLike
          ? Array.from(new Set([...p.likedBy, myId]))
          : p.likedBy.filter((id) => id !== myId);
        return { ...p, likedBy: nextLikedBy };
      })
    );
    try {
      await togglePostLikeInFirestore(postId, myId, willLike);
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          const revertedLikedBy = liked
            ? Array.from(new Set([...p.likedBy, myId]))
            : p.likedBy.filter((id) => id !== myId);
          return { ...p, likedBy: revertedLikedBy };
        })
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      postEngageInFlightRef.current.delete(lockKey);
    }
  }

  async function handleToggleBookmark(postId: string) {
    if (!currentUser) return;
    const lockKey = `bookmark:${postId}`;
    if (postEngageInFlightRef.current.has(lockKey)) return;
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    postEngageInFlightRef.current.add(lockKey);
    const saved = target.bookmarkedBy.includes(currentUser.id);
    const willBookmark = !saved;
    const bookmarkedBy = saved
      ? target.bookmarkedBy.filter((id) => id !== currentUser.id)
      : [...target.bookmarkedBy, currentUser.id];
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, bookmarkedBy } : p)));
    try {
      await togglePostBookmarkInFirestore(postId, currentUser.id, willBookmark);
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, bookmarkedBy: target.bookmarkedBy } : p))
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      postEngageInFlightRef.current.delete(lockKey);
    }
  }

  async function handleReact(postId: string, emoji: string) {
    if (!currentUser) return;
    const lockKey = `react:${postId}:${emoji}`;
    if (postEngageInFlightRef.current.has(lockKey)) return;
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    postEngageInFlightRef.current.add(lockKey);
    const list = target.reactions[emoji] || [];
    const has = list.includes(currentUser.id);
    const reactions = {
      ...target.reactions,
      [emoji]: has
        ? list.filter((id) => id !== currentUser.id)
        : [...list, currentUser.id],
    };
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, reactions } : p)));
    try {
      await updatePostEngagementInFirestore(postId, { reactions });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, reactions: target.reactions } : p))
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      postEngageInFlightRef.current.delete(lockKey);
    }
  }

  const handleRecordPostView = useCallback(
    (postId: string) => {
      const user = currentUserRef.current;
      if (!user || !postId) return;
      const uid = user.id;
      const viewKey = `${uid}__${postId}`;
      if (recordedPostViewsRef.current.has(viewKey)) return;
      const existing = postsRef.current.find((p) => p.id === postId);
      if (existing && (existing.viewedBy || []).includes(uid)) {
        recordedPostViewsRef.current.add(viewKey);
        return;
      }
      recordedPostViewsRef.current.add(viewKey);
      // Track ALL post views locally for feed ranking (0 Firestore writes!)
      if (recordLocalViewedPost(uid, postId)) {
        setLocalViewedPosts((prev) => {
          if (prev.has(postId)) return prev;
          const next = new Set(prev);
          next.add(postId);
          return next;
        });
      }
      // Persist to Firestore ONLY when the author is monetized so creator payouts stay exact
      if (
        existing &&
        existing.userId !== uid &&
        usersRef.current[existing.userId]?.monetized === true
      ) {
        setPosts((prev) =>
          prev.map((p) => {
            if (p.id !== postId) return p;
            const viewed = p.viewedBy || [];
            if (viewed.includes(uid)) return p;
            return { ...p, viewedBy: [...viewed, uid] };
          })
        );
        recordPostViewInFirestore(postId, uid).catch(() => {});
      }
    },
    []
  );

  async function handleRepost(postId: string) {
    if (!currentUser) return;
    const lockKey = `repost:${postId}`;
    if (postEngageInFlightRef.current.has(lockKey)) return;
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    postEngageInFlightRef.current.add(lockKey);
    const currentList = target.repostedBy || [];
    const already = currentList.includes(currentUser.id);
    const nextList = already
      ? currentList.filter((id) => id !== currentUser.id)
      : [...currentList, currentUser.id];
    const nextCount = already
      ? Math.max(0, nextList.length, (target.reposts || 0) - 1)
      : Math.max(nextList.length, (target.reposts || 0) + 1);

    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, repostedBy: nextList, reposts: nextCount } : p
      )
    );
    try {
      await updatePostEngagementInFirestore(postId, {
        repostedBy: nextList,
        reposts: nextCount,
      });
      showToast(
        already
          ? 'Repost removed.'
          : 'Reposted! Your followers can now see this post without copying it to your profile.'
      );
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, repostedBy: currentList, reposts: target.reposts }
            : p
        )
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      postEngageInFlightRef.current.delete(lockKey);
    }
  }

  async function handleVotePoll(postId: string, optionIndex: number) {
    if (!currentUser) return;
    const lockKey = `poll:${postId}`;
    if (postEngageInFlightRef.current.has(lockKey)) return;
    const target = posts.find((p) => p.id === postId);
    if (!target || !target.poll || target.poll.votedBy[currentUser.id] !== undefined) return;
    postEngageInFlightRef.current.add(lockKey);
    const poll = {
      ...target.poll,
      options: target.poll.options.map((o, i) =>
        i === optionIndex ? { ...o, votes: o.votes + 1 } : o
      ),
      votedBy: { ...target.poll.votedBy, [currentUser.id]: optionIndex },
    };
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, poll } : p)));
    try {
      await updatePostEngagementInFirestore(postId, { poll });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, poll: target.poll } : p))
      );
      showToast(formatFirestoreWriteError(err));
    } finally {
      postEngageInFlightRef.current.delete(lockKey);
    }
  }

  async function handleAddComment(postId: string, text: string, sticker?: string | null) {
    if (!currentUser) return;
    const target = postsRef.current.find((p) => p.id === postId);
    if (!target) return;
    const commentId = makeId('c');
    const comment: PostComment = {
      id: commentId,
      userId: currentUser.id,
      userName: currentUser.name,
      // Avoid embedding base64 avatars inside post documents (Firestore 1 MiB limit)
      userAvatar: currentUser.avatar.startsWith('data:') ? '' : currentUser.avatar,
      text: (text || '').trim().slice(0, 500),
      sticker: sticker || null,
      createdAt: Date.now(),
    };
    const nextComments = [...target.comments, comment].slice(-200);
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, comments: [...p.comments, comment].slice(-200) } : p
      )
    );
    try {
      await updatePostEngagementInFirestore(postId, { comments: nextComments });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
            : p
        )
      );
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleEditPost(
    postId: string,
    payload: { caption: string; location: string }
  ) {
    if (!currentUser) return;
    const target = posts.find((p) => p.id === postId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    const nextCaption = payload.caption.trim();
    const nextLocation = payload.location.trim();
    if (
      nextCaption === (target.caption || '').trim() &&
      nextLocation === (target.location || '').trim()
    ) {
      return;
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              caption: nextCaption,
              location: nextLocation,
            }
          : p
      )
    );
    try {
      await updatePostOwnerFieldsInFirestore(postId, {
        caption: nextCaption,
        location: nextLocation,
      });
      showToast('Post updated online.');
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, caption: target.caption, location: target.location }
            : p
        )
      );
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeletePost(postId: string) {
    if (!currentUser || deletingPostIdsRef.current.has(postId)) return;
    const target = postsRef.current.find((p) => p.id === postId);
    if (!target || (target.userId !== currentUser.id && !currentUser.isAdmin)) return;
    deletingPostIdsRef.current.add(postId);
    const paths = target.media.map((m) => m.storagePath || '').filter(Boolean);
    try {
      await deletePostFromFirestore(postId, paths);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setViewerPostId((prev) => (prev === postId ? null : prev));
      showToast('Post deleted for everyone.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      deletingPostIdsRef.current.delete(postId);
    }
  }

  async function handleTogglePinPost(postId: string) {
    if (!currentUser) return;
    const target = posts.find((p) => p.id === postId && p.userId === currentUser.id);
    if (!target) return;
    const nextPin = !target.pinned;
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, pinned: nextPin } : p)));
    try {
      await updatePostOwnerFieldsInFirestore(postId, { pinned: nextPin });
      showToast(nextPin ? 'Post pinned.' : 'Post unpinned.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleMarkAllRead() {
    persistReadNotifs(Array.from(new Set([...readNotifIds, ...mailbox.notifications.map((n) => n.id)])));
  }

  async function handleOpenNotification(notif: AppNotification) {
    persistReadNotifs(Array.from(new Set([...readNotifIds, notif.id])));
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
    if (!currentUser || savingProfileRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('No internet connection. Connect and try saving your profile again.');
    }
    savingProfileRef.current = true;
    try {
      let avatar = payload.avatar;
      let coverPhoto = payload.coverPhoto;
      if (avatar.startsWith('data:')) {
        const prepared = await prepareMediaForCloud(
          `users/${currentUser.id}/avatar`,
          avatar,
          'image',
          260_000
        );
        if (!prepared) {
          throw new Error('Ifoto ya profile ni nini cyane. Ongera uyikore crop cyangwa uhitemo indi.');
        }
        avatar = prepared.url;
      }
      if (coverPhoto && coverPhoto.startsWith('data:')) {
        const prepared = await prepareMediaForCloud(
          `users/${currentUser.id}/cover`,
          coverPhoto,
          'image',
          260_000
        );
        if (!prepared) {
          throw new Error('Cover photo ni nini cyane. Ongera uyikore crop cyangwa uhitemo indi.');
        }
        coverPhoto = prepared.url;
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

      // Confirm public profile update on Firestore FIRST so UI never shows unsaved state
      await syncPublicProfileToFirestore(updated);
      if (auth.currentUser) {
        // Keep private metadata sync best-effort so it never blocks avatar/cover saves
        await syncUserMetaToFirestore(auth.currentUser, updated.combination || '').catch(() => {});
      }
      setCurrentUser(updated);
      setCloudUsers((prev) => ({ ...prev, [updated.id]: updated }));
      showToast('Profile saved online.');
    } catch (err) {
      throw new Error(formatFirestoreWriteError(err));
    } finally {
      savingProfileRef.current = false;
    }
  }

  function handlePickCoverForCrop(file: File) {
    if (!currentUser || !file.type.startsWith('image/')) {
      showToast('Hitamo ifoto (JPG, PNG cyangwa WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      if (dataUrl) setCoverCropSrc(dataUrl);
    };
    reader.readAsDataURL(file);
  }

  async function handleConfirmCroppedCover(croppedDataUrl: string) {
    if (!currentUser || savingProfileRef.current) return;
    setCoverCropSrc(null);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('No internet connection. Connect and try again.');
      return;
    }
    savingProfileRef.current = true;
    try {
      const prepared = await prepareMediaForCloud(
        `users/${currentUser.id}/cover`,
        croppedDataUrl,
        'image',
        260_000
      );
      if (!prepared) {
        showToast('Cover photo is too large. Try another image.');
        return;
      }
      const updated: UserProfile = {
        ...currentUser,
        coverPhoto: prepared.url,
        lastActive: Date.now(),
      };
      await syncPublicProfileToFirestore(updated);
      setCurrentUser(updated);
      setCloudUsers((prev) => ({ ...prev, [updated.id]: updated }));
      showToast('Cover photo updated online!');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      savingProfileRef.current = false;
    }
  }

  async function handleDeleteCoverPhoto() {
    if (!currentUser || savingProfileRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('No internet connection. Connect and try again.');
      return;
    }
    savingProfileRef.current = true;
    const updated: UserProfile = { ...currentUser, coverPhoto: null, lastActive: Date.now() };
    try {
      await syncPublicProfileToFirestore(updated);
      setCurrentUser(updated);
      setCloudUsers((prev) => ({ ...prev, [updated.id]: updated }));
      showToast('Cover photo deleted.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      savingProfileRef.current = false;
    }
  }

  async function handleChangePassword(currentPassword: string, newPassword: string) {
    await changeUserPassword(currentPassword, newPassword);
  }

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
    try {
      await submitVerificationRequestToFirestore(req);
      showToast('Verification request sent to admin.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDecideVerification(userId: string, status: 'approved' | 'rejected') {
    if (!currentUser?.isAdmin || verifyingUserIdsRef.current.has(userId)) return;
    verifyingUserIdsRef.current.add(userId);
    try {
      const persisted = await decideVerificationInFirestore(userId, status);
      setCloudUsers((prev) => {
        const existing = prev[userId];
        if (!existing) return prev;
        return { ...prev, [userId]: { ...existing, verified: persisted } };
      });
      setVerificationRequests((prev) =>
        prev.map((r) => (r.userId === userId ? { ...r, status } : r))
      );
      showToast(status === 'approved' ? 'User verified for everyone!' : 'Verification request declined.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      verifyingUserIdsRef.current.delete(userId);
    }
  }

  async function handleToggleUserVerified(userId: string) {
    if (!currentUser?.isAdmin || verifyingUserIdsRef.current.has(userId)) return;
    const target = users[userId];
    if (!target) return;
    verifyingUserIdsRef.current.add(userId);
    const nextVerified = !target.verified;
    try {
      const persisted = await setVerifiedInFirestore(userId, nextVerified);
      setCloudUsers((prev) => {
        const existing = prev[userId];
        if (!existing) return prev;
        return { ...prev, [userId]: { ...existing, verified: persisted } };
      });
      showToast(persisted ? 'Verified badge granted for everyone!' : 'Verified badge removed.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      verifyingUserIdsRef.current.delete(userId);
    }
  }

  async function handleToggleUserMonetized(userId: string) {
    if (!currentUser?.isAdmin || monetizingUserIdsRef.current.has(userId)) return;
    const target = users[userId];
    if (!target) return;
    monetizingUserIdsRef.current.add(userId);
    const nextMonetized = !target.monetized;
    try {
      const persisted = await setMonetizedInFirestore(userId, nextMonetized);
      setCloudUsers((prev) => {
        const existing = prev[userId];
        if (!existing) return prev;
        return { ...prev, [userId]: { ...existing, monetized: persisted } };
      });
      showToast(
        persisted
          ? `Monetization enabled for ${target.name} (live for everyone).`
          : `Monetization disabled for ${target.name}.`
      );
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    } finally {
      monetizingUserIdsRef.current.delete(userId);
    }
  }

  async function handleSaveMonetizationConfig(
    cfg: Omit<MonetizationConfig, 'updatedAtMs'>
  ) {
    if (!currentUser?.isAdmin) return;
    try {
      await saveMonetizationConfigInFirestore(cfg);
      showToast('Monetization rates saved.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleCreatePayout(payload: {
    userId: string;
    amount: number;
    postId?: string;
    note: string;
  }) {
    if (!currentUser?.isAdmin) return;
    const record: PayoutRecord = {
      id: makeId('pay'),
      userId: payload.userId,
      amount: Math.max(1, Math.round(payload.amount)),
      currency: monetizationConfig.currency || 'RWF',
      postId: payload.postId || '',
      note: payload.note,
      createdAt: Date.now(),
    };
    try {
      await createPayoutRecordInFirestore(record);
      showToast(
        `Recorded ${record.amount.toLocaleString()} ${record.currency} payout.`
      );
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeletePayout(payoutId: string) {
    if (!currentUser?.isAdmin) return;
    try {
      await deletePayoutRecordInFirestore(payoutId);
      showToast('Payout record deleted.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeleteUserAccount(userId: string) {
    if (!currentUser?.isAdmin) return;
    try {
      const res = await deleteUserAccountFromFirestore(userId);
      setCloudUsers((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      setPosts((prev) => prev.filter((p) => p.userId !== userId));
      setStories((prev) => prev.filter((s) => s.userId !== userId));
      setAdminAllMessages((prev) => prev.filter((m) => m.sender !== userId && m.receiver !== userId));
      setUserMessages((prev) => prev.filter((m) => m.sender !== userId && m.receiver !== userId));
      showToast(
        `Account deleted (${res.deletedPosts} posts, ${res.deletedStories} stories, ${res.deletedMessages} messages removed).`
      );
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeleteAllOtherAccounts() {
    if (!currentUser?.isAdmin) return;
    try {
      const res = await deleteAllNonAdminAccounts(currentUser.id);
      setCloudUsers((prev) => {
        const me = prev[currentUser.id];
        return me ? { [currentUser.id]: me } : {};
      });
      setPosts((prev) => prev.filter((p) => p.userId === currentUser.id));
      setStories((prev) => prev.filter((s) => s.userId === currentUser.id));
      setAdminAllMessages([]);
      setUserMessages([]);
      showToast(
        `Reset complete: removed ${res.deletedAccounts} account(s), ${res.deletedPosts} posts, ${res.deletedStories} stories, ${res.deletedMessages} messages. Only your admin account remains.`
      );
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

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
    try {
      await createAnnouncementInFirestore(item);
      showToast('Announcement sent to all users online.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeleteAnnouncement(id: string) {
    if (!currentUser?.isAdmin) return;
    try {
      await deleteAnnouncementInFirestore(id);
      showToast('Announcement deleted.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleSaveAppRules(text: string) {
    if (!currentUser?.isAdmin) return;
    try {
      await saveAppRulesInFirestore(text);
      showToast('App rules saved to Firebase.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleUploadAppGuide(payload: {
    title: string;
    description: string;
    file: File;
  }) {
    if (!currentUser?.isAdmin) return;
    const isVideo = payload.file.type.startsWith('video/');
    if (isVideo && payload.file.size > MAX_STORY_VIDEO_BYTES) {
      showToast('Video ntigomba kurenza 10 MB.');
      return;
    }
    const id = makeId('guide');
    const path = `appGuides/${id}`;
    let mediaUrl = '';
    let storagePath: string | null = null;

    if (isVideo) {
      const up = await uploadBlobToStorage(path, payload.file);
      if (!up) {
        showToast('Video upload needs Firebase Storage enabled.');
        return;
      }
      mediaUrl = up.url;
      storagePath = up.storagePath;
    } else {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(payload.file);
      });
      const prepared = await prepareMediaForCloud(path, dataUrl, 'image', 320_000);
      if (!prepared) {
        showToast('Ifoto ni nini cyane. Hitamo indi.');
        return;
      }
      mediaUrl = prepared.url;
      storagePath = prepared.storagePath || null;
    }

    try {
      await createAppGuideInFirestore({
        id,
        title: payload.title,
        description: payload.description,
        mediaType: isVideo ? 'video' : 'image',
        mediaUrl,
        storagePath,
        createdAt: Date.now(),
      });
      showToast('Guide yabitswe kuri Firebase.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleDeleteAppGuide(item: AppGuideItem) {
    if (!currentUser?.isAdmin) return;
    try {
      await deleteAppGuideFromFirestore(item.id, item.storagePath);
      showToast('Guide yasibwe.');
    } catch (err) {
      showToast(formatFirestoreWriteError(err));
    }
  }

  async function handleTestNotification() {
    if (!currentUser) return;
    setBannerAlert({
      id: `test_${Date.now()}`,
      type: 'message',
      actorId: currentUser.id,
      actorName: 'Ikirezi App',
      actorAvatar: currentUser.avatar,
      text: 'Notifications zikora neza! Ubutumwa bwa WhatsApp-style na Likes bizaza hano.',
    });
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBannerAlert(null), 8000);
    const ok = await showSystemNotification({
      id: `test_${Date.now()}`,
      title: 'Ikirezi App',
      body: 'Notifications zikora neza kuri screen yawe!',
      type: 'message',
    });
    showToast(ok ? 'System notification sent!' : 'Banner shown. Enable browser notification permission for lock-screen alerts.');
  }

  async function handleRunCleanup() {
    const cloudStats = await runFirestoreRetentionCleanup();
    const total =
      cloudStats.deletedPosts +
      cloudStats.deletedStories +
      cloudStats.deletedMessages +
      cloudStats.strippedMessageMedia;
    showToast(
      total > 0
        ? `Cleanup done: removed ${total} expired item(s) from Firebase. User profiles kept safe.`
        : 'Firebase storage is clean. No expired items found.'
    );
    return {
      removedPosts: cloudStats.deletedPosts,
      removedStories: cloudStats.deletedStories,
      removedMessages: cloudStats.deletedMessages,
      expiredChatImages: cloudStats.strippedMessageMedia,
    };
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
      if (verified && currentUser && updated) {
        await syncUserMetaToFirestore(updated, currentUser.combination || '').catch(() => {});
        await syncPublicProfileToFirestore(currentUser).catch(() => {});
        showToast('Email verified! Live Firebase sync active.');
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
      onClick: () => handleOpenProfile(officialProfileId || currentUser.id),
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
                (item.id !== 'profile' || profileId === (officialProfileId || currentUser.id));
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
            onClick={() => {
              setSettingsTab('personalization');
              setSettingsOpen(true);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 tap-bounce"
          >
            <Settings className="w-4 h-4 text-[#0066FF]" />
            <span>Settings & Theme</span>
          </button>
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
            onClick={() => {
              setSettingsTab('personalization');
              setSettingsOpen(true);
            }}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 tap-bounce"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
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
          activeTab === 'messages'
            ? activePeerId
              ? 'pb-0 md:pb-16 lg:pb-0'
              : 'pb-16 lg:pb-0'
            : 'pb-20 lg:pb-8'
        }`}
      >
        {currentUser.isAdmin && !emailVerified && activeTab !== 'admin' && (
          <div className="mx-3 sm:mx-6 mt-3 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 dark:text-amber-200">
                <strong>Verify your admin email</strong> ({currentUser.email}) to unlock Admin Console controls and announcements.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResendVerification}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
              >
                Resend
              </button>
              <button
                type="button"
                onClick={handleRefreshVerification}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-semibold"
              >
                I Verified
              </button>
            </div>
          </div>
        )}

        {activeTab === 'feed' && (
          <FeedView
            currentUserId={currentUser.id}
            isAdmin={Boolean(currentUser.isAdmin)}
            users={users}
            posts={postsForFeed}
            stories={visibleStories}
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
            onRecordView={handleRecordPostView}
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
            onRetryMessage={handleRetryMessage}
            onDeleteMessage={handleDeleteMessage}
            onTyping={handleTyping}
            onToggleFollow={handleToggleFollow}
            onOpenProfile={handleOpenProfile}
            onOpenLightbox={setLightboxSrc}
            onToast={showToast}
            hasMoreOlder={Boolean(activePeerId && hasMoreOlderByPeer[activePeerId])}
            loadingOlder={Boolean(activePeerId && loadingOlderByPeer[activePeerId])}
            onLoadOlder={activePeerId ? () => handleLoadOlderMessages(activePeerId) : undefined}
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
            onOpenChat={handleOpenChat}
            onOpenPostViewer={setViewerPostId}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profileId={profileId || officialProfileId || currentUser.id}
            officialProfileId={officialProfileId}
            currentUserId={currentUser.id}
            users={users}
            posts={posts}
            onlineUserIds={onlineUserIds}
            onSelectProfile={setProfileId}
            onToggleFollow={handleToggleFollow}
            onOpenChat={handleOpenChat}
            onOpenEditProfile={() => setEditProfileOpen(true)}
            onUploadCoverPhoto={handlePickCoverForCrop}
            onDeleteCoverPhoto={handleDeleteCoverPhoto}
            onOpenPostViewer={setViewerPostId}
            onOpenEditPost={setEditPostId}
            onDeletePost={handleDeletePost}
            onTogglePinPost={handleTogglePinPost}
            verificationRequest={myVerifyReq}
            onRequestVerification={handleRequestVerification}
            onOpenMonetize={() => setMonetizeOpen(true)}
          />
        )}

        {activeTab === 'admin' && currentUser.isAdmin && (
          <AdminDashboard
            currentUser={currentUser}
            emailVerified={emailVerified}
            users={users}
            posts={posts}
            stories={stories}
            mailboxes={adminMailboxes}
            onlineUserIds={onlineUserIds}
            announcements={announcements}
            verificationRequests={verificationRequests}
            appRulesText={appRulesText}
            appGuides={appGuides}
            monetizationConfig={monetizationConfig}
            payoutRecords={payoutRecords}
            onToggleUserMonetized={handleToggleUserMonetized}
            onSaveMonetizationConfig={handleSaveMonetizationConfig}
            onCreatePayout={handleCreatePayout}
            onDeletePayout={handleDeletePayout}
            onSaveAppRules={handleSaveAppRules}
            onUploadAppGuide={handleUploadAppGuide}
            onDeleteAppGuide={handleDeleteAppGuide}
            onResendVerification={handleResendVerification}
            onRefreshVerification={handleRefreshVerification}
            onToggleUserVerified={handleToggleUserVerified}
            onDecideVerification={handleDecideVerification}
            onDeletePost={handleDeletePost}
            onDeleteStory={handleDeleteStory}
            onDeleteChatMessage={handleAdminDeleteChatMessage}
            onPublishAnnouncement={handlePublishAnnouncement}
            onDeleteAnnouncement={handleDeleteAnnouncement}
            onDeleteUserAccount={handleDeleteUserAccount}
            onDeleteAllNonAdminAccounts={handleDeleteAllOtherAccounts}
            onRunCleanup={handleRunCleanup}
          />
        )}
      </main>

      {/* Mobile bottom tab bar (hidden inside active chat thread on phones so composer has full room) */}
      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-5 items-center px-1 ${
          activeTab === 'messages' && activePeerId ? 'hidden md:grid' : 'grid'
        }`}
      >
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
        stories={visibleStories}
        activeIndex={storyViewerIdx}
        users={users}
        currentUserId={currentUser.id}
        onNavigate={setStoryViewerIdx}
        onClose={() => setStoryViewerIdx(-1)}
        onMarkSeen={handleMarkStorySeen}
        onToggleLike={handleToggleStoryLike}
        onEditCaption={handleEditStoryCaption}
        onDeleteStory={handleDeleteStory}
        onBlockAuthor={handleToggleBlockUser}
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

      <StoryStudio
        open={createStoryOpen}
        currentUserId={currentUser.id}
        users={users}
        blockedUserIds={blockedUserIds}
        onToggleBlockUser={handleToggleBlockUser}
        onClose={() => setCreateStoryOpen(false)}
        onPublish={handlePublishStory}
        onToast={showToast}
      />

      <CommentsModal
        post={commentPost}
        users={users}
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
        key={editProfileOpen ? `open-${currentUser.id}` : 'closed'}
        open={editProfileOpen}
        user={currentUser}
        onClose={() => setEditProfileOpen(false)}
        onSaveProfile={handleSaveProfile}
        onChangePassword={handleChangePassword}
        onToast={showToast}
      />

      <ImageCropModal
        open={Boolean(coverCropSrc)}
        src={coverCropSrc}
        mode="cover"
        title="Crop Cover Photo"
        onCancel={() => setCoverCropSrc(null)}
        onConfirm={handleConfirmCroppedCover}
      />

      <SettingsModal
        key={settingsOpen ? `settings-${settingsTab}` : 'settings-closed'}
        open={settingsOpen}
        initialTab={settingsTab}
        user={currentUser}
        darkMode={theme === 'dark'}
        onToggleDarkMode={toggleTheme}
        personalization={personalization}
        onChangePersonalization={setPersonalization}
        notifPrefs={notifPrefs}
        onChangeNotifPrefs={(next) => {
          setNotifPrefs(next);
          saveNotificationPrefs(next);
        }}
        onTestNotification={handleTestNotification}
        rulesText={appRulesText}
        guides={appGuides}
        onOpenEditProfile={() => setEditProfileOpen(true)}
        onLogout={handleLogout}
        onClose={() => setSettingsOpen(false)}
      />

      <WhatsAppNotifBanner
        alert={bannerAlert}
        onDismiss={() => setBannerAlert(null)}
        onQuickReply={async (peerId, text) => {
          await handleSendMessage({ receiverId: peerId, text });
          showToast('Reply sent!');
        }}
        onQuickLike={async (peerId) => {
          await handleSendMessage({ receiverId: peerId, text: '❤️' });
          showToast('Liked!');
        }}
        onOpen={(alert) => {
          if (alert.type === 'message') {
            handleOpenChat(alert.actorId);
          } else if (alert.postId) {
            setActiveTab('feed');
            setViewerPostId(alert.postId);
          } else {
            setActiveTab('feed');
          }
        }}
      />

      <NotificationPermissionPrompt
        open={notifPromptOpen}
        onAllowed={() => {
          setNotifPromptOpen(false);
          const next = { ...notifPrefs, osEnabled: true };
          setNotifPrefs(next);
          saveNotificationPrefs(next);
          showToast('Notifications enabled!');
        }}
        onDismiss={() => {
          setNotifPromptOpen(false);
          try {
            sessionStorage.setItem('ikirezi_notif_prompt_dismissed', '1');
          } catch {
            // Ignore
          }
        }}
      />

      <MonetizationModal
        open={monetizeOpen}
        user={currentUser}
        posts={posts}
        config={monetizationConfig}
        payouts={payoutRecords}
        onClose={() => setMonetizeOpen(false)}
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
