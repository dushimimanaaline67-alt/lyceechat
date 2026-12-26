import type { User } from 'firebase/auth';
import {
  LYCEE_COMBINATIONS,
  type AppStatePayload,
  type Mailbox,
  type UserProfile,
} from '../types';

const STATE_KEY = 'lruh_chat_local_state_v1';
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const EMPTY_MAILBOX: Mailbox = { chats: {}, notifications: [] };

export interface LocalStoreData extends Omit<AppStatePayload, 'mailbox'> {
  mailboxes: Record<string, Mailbox>;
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
        bio: 'Official verified account of Lycée de Ruhango. Excellence, Discipline & Innovation.',
        age: null,
        combination: '',
        followers: [],
        following: [],
        lastActive: now,
        provider: 'password',
      },
    },
    stories: [
      {
        id: 's_welcome_lycee',
        userId: 'lycee_de_ruhango',
        mediaType: 'image',
        src: '/src/assets/images/campus_banner_1798283255009.jpg',
        caption: 'Welcome to lruh chat — real-time messaging for our campus community.',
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
          question: 'Which lruh chat feature are you trying first?',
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
          'Welcome to lruh chat! Message classmates in real time, share 24-hour stories, post photos with 20-second audio clips, and stay connected with @lycee_de_ruhango. #Ruhango #lruhchat #Ikirezi',
        likedBy: [],
        bookmarkedBy: [],
        createdAt: now,
        comments: [],
      },
    ],
    notes: {
      lycee_de_ruhango: 'Welcome to lruh chat!',
    },
    mailboxes: {
      lycee_de_ruhango: {
        chats: {},
        notifications: [],
      },
    },
    onlineUserIds: [],
  };
}

export function loadLocalStore(): LocalStoreData {
  const initial = createDefaultStore();
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    const now = Date.now();
    const stories = Array.isArray(parsed.stories)
      ? parsed.stories.filter(
          (s) => s.id === 's_welcome_lycee' || now - s.createdAt < ONE_DAY_MS
        )
      : initial.stories;
    const posts = Array.isArray(parsed.posts)
      ? parsed.posts.filter(
          (p) =>
            p.id === 'p_welcome_lycee' ||
            p.pinned ||
            now - p.createdAt < TEN_DAYS_MS
        )
      : initial.posts;
    return {
      users: { ...initial.users, ...(parsed.users || {}) },
      stories: stories.length ? stories : initial.stories,
      posts: posts.length ? posts : initial.posts,
      notes: parsed.notes || initial.notes,
      mailboxes: parsed.mailboxes || initial.mailboxes,
      onlineUserIds: [],
    };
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
  const emailPrefix = fbUser.email ? fbUser.email.split('@')[0] : 'student';
  const fallbackName =
    extras?.name?.trim() || existing?.name || fbUser.displayName || emailPrefix;
  const fallbackUsername = sanitizeUsername(
    extras?.username || existing?.username || emailPrefix,
    'student'
  );

  return {
    id: fbUser.uid,
    name: fallbackName.slice(0, 80),
    username: fallbackUsername,
    verified: existing?.verified ?? false,
    avatar: existing?.avatar || fbUser.photoURL || '',
    coverPhoto: existing?.coverPhoto ?? null,
    bio:
      extras?.bio !== undefined
        ? extras.bio.trim().slice(0, 240)
        : existing?.bio || '',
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
  };
}
