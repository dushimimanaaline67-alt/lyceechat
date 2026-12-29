import type { ChatMessage } from '../types';

/**
 * Local caching & offline outbox layer.
 * IMPORTANT: Local storage is strictly a fast read-through cache and offline
 * retry queue — Firestore remains the single permanent source of truth.
 */

const CACHE_V3_PREFIX = 'ikirezi_msg_cache_v3_';
const CACHE_V2_PREFIX = 'ikirezi_msg_cache_v2_';
const OUTBOX_PREFIX = 'ikirezi_msg_outbox_v1_';
const DRAFTS_KEY = 'ikirezi_msg_drafts_v1';
const VIEWED_POSTS_PREFIX = 'ikirezi_viewed_posts_v1_';
const VIEWED_STORIES_PREFIX = 'ikirezi_viewed_stories_v1_';

const MAX_CACHED_MESSAGES = 240;
const MAX_CACHED_PEERS = 40;
const MAX_OUTBOX_ITEMS = 60;
const MAX_LOCAL_MEDIA_DATA_CHARS = 75_000;
const MAX_LOCAL_VIEW_IDS = 500;

export interface CachedConversationEnvelope {
  version: 3;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface QueuedOutgoingMessage {
  message: ChatMessage;
  queuedAt: number;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
}

// ---------- Conversation Read-Through Cache ----------

function compactForCache(messages: ChatMessage[]): ChatMessage[] {
  // Keep recent messages across at most MAX_CACHED_PEERS conversations
  const sorted = [...messages]
    .filter((m) => !m.deliveryPending)
    .sort((a, b) => a.createdAt - b.createdAt);

  const byPeerCount = new Map<string, number>();
  const kept: ChatMessage[] = [];

  for (let i = sorted.length - 1; i >= 0 && kept.length < MAX_CACHED_MESSAGES; i -= 1) {
    const m = sorted[i];
    const pairKey = `${m.sender}__${m.receiver}`;
    if (!byPeerCount.has(pairKey) && byPeerCount.size >= MAX_CACHED_PEERS) {
      continue;
    }
    byPeerCount.set(pairKey, (byPeerCount.get(pairKey) || 0) + 1);
    kept.push({
      ...m,
      deliveryPending: false,
      image:
        m.image && m.image.startsWith('data:') && m.image.length > MAX_LOCAL_MEDIA_DATA_CHARS
          ? null
          : m.image,
    });
  }

  return kept.reverse();
}

export function loadCachedMessages(authUid: string): ChatMessage[] {
  if (!authUid) return [];
  try {
    const rawV3 = localStorage.getItem(`${CACHE_V3_PREFIX}${authUid}`);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<CachedConversationEnvelope>;
      if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
        return parsed.messages
          .map((m) => ({ ...m, deliveryPending: false }))
          .sort((a, b) => a.createdAt - b.createdAt);
      }
    }
    // One-time read-through migration from v2 cache (never deletes user data)
    const rawV2 = localStorage.getItem(`${CACHE_V2_PREFIX}${authUid}`);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as ChatMessage[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .map((m) => ({ ...m, deliveryPending: false }))
          .sort((a, b) => a.createdAt - b.createdAt);
      }
    }
  } catch {
    // Ignore corrupt local cache
  }
  return [];
}

export function saveCachedMessages(authUid: string, messages: ChatMessage[]): void {
  if (!authUid || messages.length === 0) return;
  const compact = compactForCache(messages);
  const envelope: CachedConversationEnvelope = {
    version: 3,
    updatedAt: Date.now(),
    messages: compact,
  };
  try {
    localStorage.setItem(`${CACHE_V3_PREFIX}${authUid}`, JSON.stringify(envelope));
  } catch {
    // Retry once with half capacity if localStorage quota is tight
    try {
      const smaller: CachedConversationEnvelope = {
        version: 3,
        updatedAt: Date.now(),
        messages: compact.slice(-80).map((m) => ({
          ...m,
          image: m.image && m.image.startsWith('data:') ? null : m.image,
        })),
      };
      localStorage.setItem(`${CACHE_V3_PREFIX}${authUid}`, JSON.stringify(smaller));
    } catch {
      // Ignore storage quota errors
    }
  }
}

// ---------- Persistent Drafts ----------

export function loadDraft(currentUserId: string, peerId: string): string {
  if (!currentUserId || !peerId) return '';
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return typeof map[`${currentUserId}__${peerId}`] === 'string'
      ? map[`${currentUserId}__${peerId}`]
      : '';
  } catch {
    return '';
  }
}

export function saveDraft(currentUserId: string, peerId: string, value: string): void {
  if (!currentUserId || !peerId) return;
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const key = `${currentUserId}__${peerId}`;
    if (value) map[key] = value.slice(0, 1500);
    else delete map[key];
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

// ---------- Offline Outbox Queue ----------

export function loadOutboxQueue(authUid: string): QueuedOutgoingMessage[] {
  if (!authUid) return [];
  try {
    const raw = localStorage.getItem(`${OUTBOX_PREFIX}${authUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedOutgoingMessage[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => Boolean(item && item.message && item.message.id))
      .slice(-MAX_OUTBOX_ITEMS);
  } catch {
    return [];
  }
}

function saveOutboxQueue(authUid: string, items: QueuedOutgoingMessage[]): void {
  if (!authUid) return;
  try {
    const trimmed = items.slice(-MAX_OUTBOX_ITEMS);
    if (trimmed.length === 0) {
      localStorage.removeItem(`${OUTBOX_PREFIX}${authUid}`);
    } else {
      localStorage.setItem(`${OUTBOX_PREFIX}${authUid}`, JSON.stringify(trimmed));
    }
  } catch {
    // Ignore quota errors (message remains visible in memory with Retry button)
  }
}

export function enqueueOutboxMessage(
  authUid: string,
  message: ChatMessage,
  lastError?: string
): void {
  if (!authUid || !message.id) return;
  // Never store giant raw base64 blobs inside the localStorage outbox
  const safeMsg: ChatMessage = {
    ...message,
    image:
      message.image && message.image.startsWith('data:') && message.image.length > MAX_LOCAL_MEDIA_DATA_CHARS
        ? null
        : message.image,
    deliveryPending: false,
    deliveryFailed: true,
  };
  const items = loadOutboxQueue(authUid);
  const existingIdx = items.findIndex((i) => i.message.id === message.id);
  const entry: QueuedOutgoingMessage = {
    message: safeMsg,
    queuedAt: existingIdx >= 0 ? items[existingIdx].queuedAt : Date.now(),
    attempts: existingIdx >= 0 ? items[existingIdx].attempts : 0,
    nextRetryAt: Date.now() + 2_000,
    lastError,
  };
  if (existingIdx >= 0) items[existingIdx] = entry;
  else items.push(entry);
  saveOutboxQueue(authUid, items);
}

export function markOutboxAttemptFailed(
  authUid: string,
  messageId: string,
  errorMsg: string,
  permanent: boolean
): void {
  if (!authUid || !messageId) return;
  const items = loadOutboxQueue(authUid);
  const idx = items.findIndex((i) => i.message.id === messageId);
  if (idx < 0) return;
  const nextAttempts = items[idx].attempts + 1;
  if (permanent || nextAttempts >= 5) {
    // Remove from automatic retry queue so quota/auth/invalid messages never loop forever;
    // the message stays in UI memory with a manual Retry button.
    items.splice(idx, 1);
  } else {
    const backoffMs = Math.min(60_000, 2_000 * Math.pow(2, nextAttempts));
    items[idx] = {
      ...items[idx],
      attempts: nextAttempts,
      nextRetryAt: Date.now() + backoffMs,
      lastError: errorMsg,
    };
  }
  saveOutboxQueue(authUid, items);
}

export function removeOutboxMessage(authUid: string, messageId: string): void {
  if (!authUid || !messageId) return;
  const items = loadOutboxQueue(authUid);
  const next = items.filter((i) => i.message.id !== messageId);
  if (next.length !== items.length) {
    saveOutboxQueue(authUid, next);
  }
}

// ---------- Local-First Viewed Tracking (eliminates Firestore view writes) ----------

function loadIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(key: string, set: Set<string>): void {
  try {
    const arr = Array.from(set).slice(-MAX_LOCAL_VIEW_IDS);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalViewedPosts(authUid: string): Set<string> {
  if (!authUid) return new Set();
  return loadIdSet(`${VIEWED_POSTS_PREFIX}${authUid}`);
}

export function recordLocalViewedPost(authUid: string, postId: string): boolean {
  if (!authUid || !postId) return false;
  const key = `${VIEWED_POSTS_PREFIX}${authUid}`;
  const set = loadIdSet(key);
  if (set.has(postId)) return false;
  set.add(postId);
  saveIdSet(key, set);
  return true;
}

export function loadLocalViewedStories(authUid: string): Set<string> {
  if (!authUid) return new Set();
  return loadIdSet(`${VIEWED_STORIES_PREFIX}${authUid}`);
}

export function recordLocalViewedStory(authUid: string, storyId: string): boolean {
  if (!authUid || !storyId) return false;
  const key = `${VIEWED_STORIES_PREFIX}${authUid}`;
  const set = loadIdSet(key);
  if (set.has(storyId)) return false;
  set.add(storyId);
  saveIdSet(key, set);
  return true;
}
