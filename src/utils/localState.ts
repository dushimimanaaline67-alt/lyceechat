import type { User } from 'firebase/auth';
import { isAdminEmail } from '../lib/firebase';
import {
  LYCEE_COMBINATIONS,
  type AnnouncementItem,
  type AppStatePayload,
  type Mailbox,
  type UserProfile,
  type VerificationRequestItem,
} from '../types';

const STATE_KEY = 'ikirezi_app_state_v1';
const LEGACY_STATE_KEY = 'lruh_chat_local_state_v1';
export const MEDIA_POST_TTL_MS = 10 * 24 * 60 * 60 * 1000; // 10 days for user media & posts
export const CHAT_TEXT_TTL_MS = 20 * 24 * 60 * 60 * 1000; // 20 days for text messages
export const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for stories

export const EMPTY_MAILBOX: Mailbox = { chats: {}, notifications: [] };

export interface LocalStoreData extends Omit<AppStatePayload, 'mailbox'> {
  mailboxes: Record<string, Mailbox>;
  announcements: AnnouncementItem[];
  verificationRequests: VerificationRequestItem[];
}

export function sanitizeCombination(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return (LYCEE_COMBINATIONS as readonly string[]).includes(trimmed) ? trimmed : '';
}

export function sanitizeAge(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 10 || num > 99) return null;
  return Math.round(num);
}

export function sanitizeUsername(raw: string, fallback = 'student'): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

export function createDefaultStore(): LocalStoreData {
  const now = Date.now();
  return {
    users: {
      lycee_de_ruhango: {
        id: 'lycee_de_ruhango',
        name: 'Lycée de Ruhango',
        username: 'lycee_de_ruhango',
        verified: true,
        avatar: '/src/assets/images/lycee_avatar_1798283253012.jpg',
        coverPhoto: '/src/assets/images/campus_banner_1798283255009.jpg',
        bio: 'Official verified account of Lycée de Ruhango — Ikirezi App. Excellence, Discipline & Innovation.',
        age: null,
        combination: '',
        followers: [],
        following: [],
        lastActive: now,
        provider: 'password',
        isAdmin: true,
      },
    },
    stories: [
      {
        id: 's_welcome_lycee',
        userId: 'lycee_de_ruhango',
        mediaType: 'image',
        src: '/src/assets/images/campus_banner_1798283255009.jpg',
        caption: 'Welcome to Ikirezi App — real-time messaging for our campus community.',
        createdAt: now,
        seenBy: [],
        likedBy: [],
      },
    ],
    posts: [
      {
        id: 'p_welcome_lycee',
        userId: 'lycee_de_ruhango',
        location: 'Ruhango, Rwanda',
        media: [
          {
            type: 'image',
            src: '/src/assets/images/campus_banner_1798283255009.jpg',
          },
        ],
        audio: null,
        poll: {
          question: 'Which Ikirezi App feature are you trying first?',
          options: [
            { text: 'Real-Time Chat', votes: 0 },
            { text: 'Audio Posts & Stories', votes: 0 },
          ],
          votedBy: {},
        },
        reactions: {},
        reposts: 0,
        repostedFrom: null,
        pinned: true,
        caption:
          'Welcome to Ikirezi App! Message classmates, share 24-hour stories, post photos with 20-second audio clips, and stay connected with @lycee_de_ruhango. #Ruhango #IkireziApp #Ikirezi',
        likedBy: [],
        bookmarkedBy: [],
        createdAt: now,
        comments: [],
      },
    ],
    notes: {
      lycee_de_ruhango: 'Welcome to Ikirezi App!',
    },
    mailboxes: {
      lycee_de_ruhango: {
        chats: {},
        notifications: [],
      },
    },
    announcements: [],
    verificationRequests: [],
    onlineUserIds: [],
  };
}

export interface LocalCleanupStats {
  removedPosts: number;
  removedStories: number;
  removedMessages: number;
  expiredChatImages: number;
}

export function applyRetentionPolicy(store: LocalStoreData): {
  store: LocalStoreData;
  stats: LocalCleanupStats;
} {
  const now = Date.now();
  const stats: LocalCleanupStats = {
    removedPosts: 0,
    removedStories: 0,
    removedMessages: 0,
    expiredChatImages: 0,
  };

  // Stories expire after 24 hours (except official welcome story)
  const stories = store.stories.filter((s) => {
    const keep = s.id === 's_welcome_lycee' || now - s.createdAt < STORY_TTL_MS;
    if (!keep) stats.removedStories += 1;
    return keep;
  });

  // Posts & user media expire after 10 days (user profiles stay permanent!)
  const posts = store.posts.filter((p) => {
    const keep = p.id === 'p_welcome_lycee' || p.pinned || now - p.createdAt < MEDIA_POST_TTL_MS;
    if (!keep) stats.removedPosts += 1;
    return keep;
  });

  // Chat messages: text expires after 20 days; image media expires after 10 days
  const nextMailboxes: Record<string, Mailbox> = {};
  for (const [uid, box] of Object.entries(store.mailboxes || {})) {
    const nextChats: Mailbox['chats'] = {};
    for (const [peerId, thread] of Object.entries(box.chats || {})) {
      const nextMessages = thread.messages
        .filter((m) => {
          const keep = now - m.createdAt < CHAT_TEXT_TTL_MS;
          if (!keep) stats.removedMessages += 1;
          return keep;
        })
        .map((m) => {
          if (m.image && now - m.createdAt >= MEDIA_POST_TTL_MS) {
            stats.expiredChatImages += 1;
            return { ...m, image: null, imageExpired: true, storagePath: null };
          }
          return m;
        });
      nextChats[peerId] = { ...thread, messages: nextMessages };
    }
    nextMailboxes[uid] = {
      chats: nextChats,
      notifications: (box.notifications || []).filter(
        (n) => now - n.createdAt < CHAT_TEXT_TTL_MS
      ),
    };
  }

  return {
    store: {
      ...store,
      // User profile records are permanently retained
      users: store.users,
      stories,
      posts,
      mailboxes: nextMailboxes,
    },
    stats,
  };
}

export function loadLocalStore(): LocalStoreData {
  const initial = createDefaultStore();
  try {
    const raw =
      localStorage.getItem(STATE_KEY) || localStorage.getItem(LEGACY_STATE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    const merged: LocalStoreData = {
      users: { ...initial.users, ...(parsed.users || {}) },
      stories: Array.isArray(parsed.stories) && parsed.stories.length ? parsed.stories : initial.stories,
      posts: Array.isArray(parsed.posts) && parsed.posts.length ? parsed.posts : initial.posts,
      notes: parsed.notes || initial.notes,
      mailboxes: parsed.mailboxes || initial.mailboxes,
      announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
      verificationRequests: Array.isArray(parsed.verificationRequests)
        ? parsed.verificationRequests
        : [],
      onlineUserIds: [],
    };
    const { store: cleaned } = applyRetentionPolicy(merged);
    if (!cleaned.stories.length) cleaned.stories = initial.stories;
    if (!cleaned.posts.length) cleaned.posts = initial.posts;
    return cleaned;
  } catch {
    return initial;
  }
}

export function saveLocalStore(store: LocalStoreData): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors (e.g. large media uploads)
  }
}

export function getStoreStateForUser(
  store: LocalStoreData,
  userId: string
): AppStatePayload {
  const mailbox = store.mailboxes[userId] || EMPTY_MAILBOX;
  return {
    users: store.users,
    stories: store.stories,
    posts: store.posts,
    notes: store.notes,
    mailbox,
    onlineUserIds: [userId],
    announcements: store.announcements,
    verificationRequests: store.verificationRequests,
  };
}

export function buildUserProfileFromFirebase(
  fbUser: User,
  extras?: {
    name?: string;
    username?: string;
    age?: number | null;
    combination?: string;
    bio?: string;
  },
  existing?: UserProfile
): UserProfile {
  const isGoogle = fbUser.providerData.some((p) => p.providerId === 'google.com');
  const admin = isAdminEmail(fbUser.email);
  const emailPrefix = fbUser.email ? fbUser.email.split('@')[0] : 'student';
  const fallbackName =
    extras?.name?.trim() ||
    existing?.name ||
    (admin ? 'Lycée de Ruhango' : fbUser.displayName || emailPrefix);
  const fallbackUsername = sanitizeUsername(
    extras?.username || existing?.username || (admin ? 'ikirezi_admin' : emailPrefix),
    'student'
  );

  return {
    id: fbUser.uid,
    name: fallbackName.slice(0, 80),
    username: fallbackUsername,
    verified: admin ? true : existing?.verified ?? false,
    avatar:
      existing?.avatar ||
      (admin
        ? '/src/assets/images/lycee_avatar_1798283253012.jpg'
        : fbUser.photoURL || ''),
    coverPhoto:
      existing?.coverPhoto ??
      (admin ? '/src/assets/images/campus_banner_1798283255009.jpg' : null),
    bio:
      extras?.bio !== undefined
        ? extras.bio.trim().slice(0, 240)
        : existing?.bio ||
          (admin
            ? 'Official Admin — Lycée de Ruhango · Ikirezi App.'
            : ''),
    age:
      extras?.age !== undefined
        ? sanitizeAge(extras.age)
        : existing?.age ?? null,
    combination:
      extras?.combination !== undefined
        ? sanitizeCombination(extras.combination)
        : existing?.combination || '',
    followers: existing?.followers || [],
    following: existing?.following || [],
    lastActive: Date.now(),
    provider: isGoogle ? 'google' : 'password',
    isAdmin: admin,
    email: fbUser.email || existing?.email || '',
  };
}
