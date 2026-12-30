import type { Unsubscribe } from 'firebase/auth';
import { auth, authFetch, clearUserMetaSyncCache } from './firebase';
import type {
  AnnouncementItem,
  AppGuideItem,
  AppRulesConfig,
  ChatMessage,
  MonetizationConfig,
  PayoutRecord,
  PostAudio,
  PostComment,
  PostItem,
  PostPoll,
  StoryItem,
  UserProfile,
  VerificationRequestItem,
} from '../types';

export const DEFAULT_MONETIZATION_CONFIG: MonetizationConfig = {
  ratePerView: 2,
  ratePerLike: 10,
  topPostBonus: 1000,
  currency: 'RWF',
  payoutNote: 'Payments are reviewed and sent by Lycée de Ruhango Admin via Mobile Money.',
  updatedAtMs: 0,
};

export const MEDIA_POST_TTL_MS = 10 * 24 * 60 * 60 * 1000;
export const CHAT_TEXT_TTL_MS = 20 * 24 * 60 * 60 * 1000;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const STORY_VIDEO_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_STORY_VIDEO_BYTES = 10 * 1024 * 1024;
export const FIRESTORE_MEDIA_CHAR_LIMIT = 1_500_000;
export const PRESENCE_MIN_INTERVAL_MS = 3 * 60 * 1000;

export const DEFAULT_APP_RULES = `Ikirezi App Rules & Terms of Use (Lycée de Ruhango)

1. Conduct & Respect
- Ikirezi App is the official campus platform for Lycée de Ruhango students, teachers, and staff.
- Harassment, hate speech, defamation, violence, and misinformation are strictly prohibited.
- Everyone must respect fellow members and their privacy at all times.

2. Stories (24h & 12h Updates)
- Photo stories expire automatically after 24 hours (1 day).
- Video stories must not exceed 10 MB and expire automatically after 12 hours.
- Each user appears in a single Story circle; multiple stories from the same user are grouped inside that circle.

3. Posts, Media & Messages
- Regular posts, photos, and videos (unless pinned) are kept for 10 days before automatic cleanup.
- Text chat messages are kept for 20 days; chat photos are kept for 10 days.
- Profile information (name, username, bio, profile picture, and cover photo) is stored permanently.

4. Rights & Moderation
- Users are responsible for having permission to share any photos or videos they upload.
- Administration (Admin: kwitondaapacifique@gmail.com) reserves the right to remove any post, story, or account that violates these rules.`;

export interface FollowEdge {
  id: string;
  followerId: string;
  targetId: string;
}

export interface ConversationCursorDoc {
  id: string;
  participants: string[];
  deliveredAtMs: Record<string, number>;
  seenAtMs: Record<string, number>;
}

export interface DeleteAccountResult {
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
  deletedProfile: boolean;
}

export interface ResetAccountsResult {
  deletedAccounts: number;
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
}

export interface RetentionCleanupResult {
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
  strippedMessageMedia: number;
}

export function getPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function isNonRetryableWriteError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('too large')
  );
}

export function formatFirestoreWriteError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (!message) return 'Could not save changes. Please try again.';
  if (message.toLowerCase().includes('failed to fetch')) {
    return 'No internet connection. Please check your connection and try again.';
  }
  return message.slice(0, 160);
}

export function isStorageUnavailable(): boolean {
  return true;
}

export function clearWriteOptimizationCaches(): void {
  clearUserMetaSyncCache();
  lastPresenceWriteMs.clear();
  lastCursorSent.clear();
}

const lastPresenceWriteMs = new Map<string, number>();
const lastCursorSent = new Map<string, { deliveredAtMs: number; seenAtMs: number }>();

type TopicListener = () => void;
const topicListeners = new Map<string, Set<TopicListener>>();

function registerTopic(topic: string, fn: TopicListener): () => void {
  let set = topicListeners.get(topic);
  if (!set) {
    set = new Set();
    topicListeners.set(topic, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) topicListeners.delete(topic);
  };
}

function notifyTopic(topic: string): void {
  const set = topicListeners.get(topic);
  if (!set) return;
  set.forEach((fn) => fn());
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(url, init);
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) errMsg = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(errMsg);
  }
  return (await res.json()) as T;
}

function startPolling(
  topic: string,
  fetcher: () => Promise<void>,
  intervalMs: number
): Unsubscribe {
  let active = true;
  let inFlight = false;

  const run = async () => {
    if (!active || inFlight || !auth.currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    inFlight = true;
    try {
      await fetcher();
    } catch {
      // Errors are surfaced by fetcher callback when appropriate
    } finally {
      inFlight = false;
    }
  };

  void run();

  const timer = window.setInterval(() => {
    if (!document.hidden) void run();
  }, intervalMs);

  const onVisibility = () => {
    if (!document.hidden) void run();
  };
  const onOnline = () => {
    void run();
  };

  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  const unreg = registerTopic(topic, () => {
    void run();
  });

  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unreg();
  };
}

// ---------- Media helpers (direct data URL persistence in PostgreSQL) ----------

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read media file.'));
    reader.readAsDataURL(blob);
  });
}

async function shrinkImageDataUrl(dataUrl: string, maxChars: number): Promise<string | null> {
  if (!dataUrl.startsWith('data:image/')) return null;
  if (dataUrl.length <= maxChars) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (!img.width || !img.height) {
        resolve(dataUrl);
        return;
      }
      const steps: [number, number][] = [
        [1080, 0.82],
        [900, 0.76],
        [720, 0.7],
        [560, 0.62],
        [440, 0.56],
      ];
      for (const [maxW, q] of steps) {
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, maxW / img.width);
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const next = canvas.toDataURL('image/jpeg', q);
          if (next.length <= maxChars) {
            resolve(next);
            return;
          }
        } catch {
          // continue compressing
        }
      }
      resolve(dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function uploadDataUrlToStorage(
  _path: string,
  dataUrl: string
): Promise<{ url: string; storagePath: string } | null> {
  if (!dataUrl) return null;
  const finalUrl = dataUrl.startsWith('data:image/')
    ? (await shrinkImageDataUrl(dataUrl, 1_500_000)) || dataUrl
    : dataUrl;
  return { url: finalUrl, storagePath: '' };
}

export async function uploadBlobToStorage(
  _path: string,
  blob: Blob
): Promise<{ url: string; storagePath: string } | null> {
  if (!blob) return null;
  const dataUrl = await blobToDataUrl(blob);
  return { url: dataUrl, storagePath: '' };
}

export async function prepareMediaForCloud(
  _path: string,
  rawSrc: string,
  kind: 'image' | 'video' | 'audio',
  maxInlineChars = FIRESTORE_MEDIA_CHAR_LIMIT
): Promise<{ url: string; storagePath: string; fallbackInline?: boolean } | null> {
  if (!rawSrc) return null;
  if (rawSrc.startsWith('https://') || rawSrc.startsWith('http://') || rawSrc.startsWith('/')) {
    return { url: rawSrc, storagePath: '' };
  }
  if (kind === 'image' && rawSrc.startsWith('data:image/')) {
    const resized = await shrinkImageDataUrl(rawSrc, Math.max(maxInlineChars, 900_000));
    return { url: resized || rawSrc, storagePath: '', fallbackInline: true };
  }
  return { url: rawSrc, storagePath: '', fallbackInline: true };
}

export async function deleteStoragePath(_path?: string | null): Promise<void> {
  // Media is persisted directly in PostgreSQL and deleted automatically with rows.
}

// ---------- Subscriptions (smart polling + instant local invalidation) ----------

export function subscribeFollows(
  onChange: (edges: FollowEdge[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'follows',
    async () => {
      try {
        const data = await apiJson<{ follows: FollowEdge[] }>('/api/sql/follows');
        onChange(data.follows || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    8000
  );
}

export function subscribePublicProfiles(
  onChange: (profiles: UserProfile[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'profiles',
    async () => {
      try {
        const data = await apiJson<{ profiles: UserProfile[] }>('/api/sql/profiles');
        onChange(data.profiles || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    8000
  );
}

export function subscribePosts(
  onChange: (posts: PostItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'posts',
    async () => {
      try {
        const data = await apiJson<{ posts: PostItem[] }>('/api/sql/posts');
        onChange(data.posts || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    8000
  );
}

export function subscribeStories(
  onChange: (stories: StoryItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'stories',
    async () => {
      try {
        const data = await apiJson<{ stories: StoryItem[] }>('/api/sql/stories');
        onChange(data.stories || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    10000
  );
}

export function subscribeNotes(
  onChange: (notes: Record<string, string>) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'notes',
    async () => {
      try {
        const data = await apiJson<{ notes: Record<string, string> }>('/api/sql/notes');
        onChange(data.notes || {});
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    10000
  );
}

export function subscribeAnnouncements(
  onChange: (items: AnnouncementItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'announcements',
    async () => {
      try {
        const data = await apiJson<{ announcements: AnnouncementItem[] }>('/api/sql/announcements');
        onChange(data.announcements || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    15000
  );
}

export function subscribeVerificationRequests(
  _isAdmin: boolean,
  _uid: string,
  onChange: (items: VerificationRequestItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'verifications',
    async () => {
      try {
        const data = await apiJson<{ requests: VerificationRequestItem[] }>('/api/sql/verifications');
        onChange(data.requests || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    12000
  );
}

export function subscribeUserMessages(
  _uid: string,
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'messages',
    async () => {
      try {
        const data = await apiJson<{ messages: ChatMessage[] }>('/api/sql/messages');
        onChange(data.messages || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    4000
  );
}

export function subscribeDirectConversation(
  _myUid: string,
  peerUid: string,
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    `chat:${peerUid}`,
    async () => {
      try {
        const data = await apiJson<{ messages: ChatMessage[] }>(
          `/api/sql/messages?peerId=${encodeURIComponent(peerUid)}`
        );
        onChange(data.messages || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    2500
  );
}

export async function loadOlderConversationMessages(
  _myUid: string,
  peerUid: string,
  beforeCreatedAtMs: number,
  pageSize = 40
): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  if (!peerUid || !Number.isFinite(beforeCreatedAtMs) || beforeCreatedAtMs <= 0) {
    return { messages: [], hasMore: false };
  }
  return apiJson<{ messages: ChatMessage[]; hasMore: boolean }>(
    `/api/sql/messages/older?peerId=${encodeURIComponent(peerUid)}&before=${Math.round(beforeCreatedAtMs)}&limit=${Math.round(pageSize)}`
  );
}

export function subscribeConversationCursors(
  _uid: string,
  onChange: (cursors: Record<string, ConversationCursorDoc>) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'cursors',
    async () => {
      try {
        const data = await apiJson<{ cursors: Record<string, ConversationCursorDoc> }>(
          '/api/sql/cursors'
        );
        onChange(data.cursors || {});
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    4000
  );
}

export function subscribeAllMessagesForAdmin(
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'admin-messages',
    async () => {
      try {
        const data = await apiJson<{ messages: ChatMessage[] }>('/api/sql/messages/all');
        onChange(data.messages || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    10000
  );
}

export function subscribeAppRules(
  onChange: (cfg: AppRulesConfig) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'rules',
    async () => {
      try {
        const data = await apiJson<AppRulesConfig>('/api/sql/config/rules');
        onChange(data);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    30000
  );
}

export function subscribeAppGuides(
  onChange: (guides: AppGuideItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'guides',
    async () => {
      try {
        const data = await apiJson<{ guides: AppGuideItem[] }>('/api/sql/guides');
        onChange(data.guides || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    25000
  );
}

export function subscribeMonetizationConfig(
  onChange: (cfg: MonetizationConfig) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'monetization',
    async () => {
      try {
        const data = await apiJson<MonetizationConfig>('/api/sql/config/monetization');
        onChange(data);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    25000
  );
}

export function subscribePayoutRecords(
  _userId: string,
  _isAdmin: boolean,
  onChange: (records: PayoutRecord[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return startPolling(
    'payouts',
    async () => {
      try {
        const data = await apiJson<{ payouts: PayoutRecord[] }>('/api/sql/payouts');
        onChange(data.payouts || []);
      } catch (err) {
        onError?.(formatFirestoreWriteError(err));
      }
    },
    15000
  );
}

// ---------- Profile & Follow Writes ----------

export async function ensurePublicProfileExists(user: UserProfile): Promise<void> {
  if (!auth.currentUser) return;
  await apiJson('/api/sql/profiles/ensure', {
    method: 'POST',
    body: JSON.stringify(user),
  });
  notifyTopic('profiles');
}

export async function syncPublicProfileToFirestore(user: UserProfile): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Please sign in again to update your profile.');
  }
  await apiJson('/api/sql/profiles/me', {
    method: 'PUT',
    body: JSON.stringify(user),
  });
  notifyTopic('profiles');
}

export async function touchUserLastActive(uid: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const now = Date.now();
  const prev = lastPresenceWriteMs.get(uid) || 0;
  if (now - prev < PRESENCE_MIN_INTERVAL_MS) return;
  lastPresenceWriteMs.set(uid, now);
  try {
    await apiJson('/api/sql/profiles/me/active', { method: 'POST' });
  } catch {
    lastPresenceWriteMs.set(uid, prev);
  }
}

export async function setFollowRelationInFirestore(
  meId: string,
  targetId: string,
  willFollow: boolean
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== meId) {
    throw new Error('Please sign in to follow classmates.');
  }
  await apiJson('/api/sql/follows', {
    method: 'POST',
    body: JSON.stringify({ targetId, willFollow }),
  });
  notifyTopic('follows');
}

export async function updateFollowRelationInFirestore(
  meId: string,
  targetId: string,
  willFollow: boolean,
  _meFallback?: UserProfile
): Promise<void> {
  await setFollowRelationInFirestore(meId, targetId, willFollow);
}

// ---------- Post Writes ----------

export async function syncPostToFirestore(post: PostItem): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Please sign in again to publish posts.');
  }
  await apiJson('/api/sql/posts', {
    method: 'POST',
    body: JSON.stringify(post),
  });
  notifyTopic('posts');
}

export async function updatePostOwnerFieldsInFirestore(
  postId: string,
  patch: {
    caption?: string;
    location?: string;
    pinned?: boolean;
    audio?: PostAudio | null;
  }
): Promise<void> {
  await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}/owner`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  notifyTopic('posts');
}

export async function updatePostEngagementInFirestore(
  postId: string,
  patch: {
    likedBy?: string[];
    viewedBy?: string[];
    repostedBy?: string[];
    bookmarkedBy?: string[];
    reactions?: Record<string, string[]>;
    comments?: PostComment[];
    poll?: PostPoll | null;
    reposts?: number;
  }
): Promise<void> {
  await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}/engagement`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  notifyTopic('posts');
}

export async function togglePostLikeInFirestore(
  postId: string,
  _userId: string,
  willLike: boolean
): Promise<void> {
  await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}/like`, {
    method: 'POST',
    body: JSON.stringify({ willLike }),
  });
  notifyTopic('posts');
}

export async function togglePostBookmarkInFirestore(
  postId: string,
  _userId: string,
  willBookmark: boolean
): Promise<void> {
  await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}/bookmark`, {
    method: 'POST',
    body: JSON.stringify({ willBookmark }),
  });
  notifyTopic('posts');
}

export async function recordPostViewInFirestore(postId: string, _userId: string): Promise<void> {
  try {
    await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}/view`, {
      method: 'POST',
    });
  } catch {
    // Non-critical telemetry view count
  }
}

export async function deletePostFromFirestore(
  postId: string,
  _storagePaths?: (string | null | undefined)[]
): Promise<void> {
  await apiJson(`/api/sql/posts/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
  });
  notifyTopic('posts');
}

// ---------- Story Writes ----------

export async function syncStoryToFirestore(story: StoryItem): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Please sign in again to upload stories.');
  }
  await apiJson('/api/sql/stories', {
    method: 'POST',
    body: JSON.stringify(story),
  });
  notifyTopic('stories');
}

export async function updateStoryEngagementInFirestore(
  storyId: string,
  patch: { seenBy?: string[]; likedBy?: string[] }
): Promise<void> {
  await apiJson(`/api/sql/stories/${encodeURIComponent(storyId)}/engagement`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  notifyTopic('stories');
}

export async function markStorySeenInFirestore(storyId: string, _userId: string): Promise<void> {
  try {
    await apiJson(`/api/sql/stories/${encodeURIComponent(storyId)}/seen`, {
      method: 'POST',
    });
  } catch {
    // Non-critical view marker
  }
}

export async function toggleStoryLikeInFirestore(
  storyId: string,
  _userId: string,
  willLike: boolean
): Promise<void> {
  await apiJson(`/api/sql/stories/${encodeURIComponent(storyId)}/like`, {
    method: 'POST',
    body: JSON.stringify({ willLike }),
  });
  notifyTopic('stories');
}

export async function updateStoryCaptionInFirestore(
  storyId: string,
  caption: string
): Promise<void> {
  await apiJson(`/api/sql/stories/${encodeURIComponent(storyId)}/caption`, {
    method: 'PATCH',
    body: JSON.stringify({ caption }),
  });
  notifyTopic('stories');
}

export async function deleteStoryFromFirestore(
  storyId: string,
  _storagePath?: string | null,
  _musicStoragePath?: string | null
): Promise<void> {
  await apiJson(`/api/sql/stories/${encodeURIComponent(storyId)}`, {
    method: 'DELETE',
  });
  notifyTopic('stories');
}

// ---------- Message Writes ----------

export async function syncMessageToFirestore(msg: ChatMessage): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Please sign in again to send messages.');
  }
  await apiJson('/api/sql/messages', {
    method: 'POST',
    body: JSON.stringify(msg),
  });
  notifyTopic('messages');
  notifyTopic(`chat:${msg.receiver}`);
}

export async function markMessagesDeliveredBatch(messageIds: string[]): Promise<string[]> {
  if (!messageIds.length || !auth.currentUser) return [];
  const data = await apiJson<{ updated: string[] }>('/api/sql/messages/mark-delivered', {
    method: 'POST',
    body: JSON.stringify({ messageIds }),
  });
  return data.updated || [];
}

export async function markMessagesSeenBatch(messageIds: string[]): Promise<string[]> {
  if (!messageIds.length || !auth.currentUser) return [];
  const data = await apiJson<{ updated: string[] }>('/api/sql/messages/mark-seen', {
    method: 'POST',
    body: JSON.stringify({ messageIds }),
  });
  return data.updated || [];
}

export async function markMessageDeliveredInFirestore(messageId: string): Promise<void> {
  await markMessagesDeliveredBatch([messageId]);
}

export async function markMessageSeenInFirestore(messageId: string): Promise<void> {
  await markMessagesSeenBatch([messageId]);
}

export async function deleteMessageFromFirestore(
  messageId: string,
  _storagePath?: string | null
): Promise<void> {
  await apiJson(`/api/sql/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
  });
  notifyTopic('messages');
}

export async function updateConversationCursor(
  myUid: string,
  peerUid: string,
  patch: { deliveredAtMs?: number; seenAtMs?: number }
): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== myUid || !peerUid || peerUid === myUid) {
    return false;
  }
  const pairId = getPairId(myUid, peerUid);
  const prev = lastCursorSent.get(pairId) || { deliveredAtMs: 0, seenAtMs: 0 };
  const nextSeen = Math.max(prev.seenAtMs, Math.round(patch.seenAtMs || 0));
  const nextDel = Math.max(prev.deliveredAtMs, nextSeen, Math.round(patch.deliveredAtMs || 0));
  if (nextSeen <= prev.seenAtMs && nextDel <= prev.deliveredAtMs) {
    return false;
  }
  try {
    const data = await apiJson<{ updated: boolean }>('/api/sql/cursors', {
      method: 'POST',
      body: JSON.stringify({ peerUid, deliveredAtMs: nextDel, seenAtMs: nextSeen }),
    });
    lastCursorSent.set(pairId, { deliveredAtMs: nextDel, seenAtMs: nextSeen });
    if (data.updated) notifyTopic('cursors');
    return Boolean(data.updated);
  } catch {
    return false;
  }
}

// ---------- Notes, Announcements, Verifications ----------

export async function saveNoteInFirestore(_userId: string, text: string): Promise<void> {
  await apiJson('/api/sql/notes/me', {
    method: 'PUT',
    body: JSON.stringify({ text }),
  });
  notifyTopic('notes');
}

export async function createAnnouncementInFirestore(item: AnnouncementItem): Promise<void> {
  await apiJson('/api/sql/announcements', {
    method: 'POST',
    body: JSON.stringify(item),
  });
  notifyTopic('announcements');
}

export async function deleteAnnouncementInFirestore(id: string): Promise<void> {
  await apiJson(`/api/sql/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifyTopic('announcements');
}

export async function submitVerificationRequestToFirestore(
  req: VerificationRequestItem
): Promise<void> {
  await apiJson('/api/sql/verifications', {
    method: 'POST',
    body: JSON.stringify(req),
  });
  notifyTopic('verifications');
}

export async function setVerifiedInFirestore(
  userId: string,
  verified: boolean
): Promise<boolean> {
  const data = await apiJson<{ verified: boolean }>(
    `/api/sql/admin/users/${encodeURIComponent(userId)}/verified`,
    {
      method: 'POST',
      body: JSON.stringify({ verified }),
    }
  );
  notifyTopic('profiles');
  notifyTopic('verifications');
  return Boolean(data.verified);
}

export async function decideVerificationInFirestore(
  userId: string,
  status: 'approved' | 'rejected'
): Promise<boolean> {
  return setVerifiedInFirestore(userId, status === 'approved');
}

// ---------- Admin Actions & Settings ----------

export async function setMonetizedInFirestore(
  userId: string,
  monetized: boolean
): Promise<boolean> {
  const data = await apiJson<{ monetized: boolean }>(
    `/api/sql/admin/users/${encodeURIComponent(userId)}/monetized`,
    {
      method: 'POST',
      body: JSON.stringify({ monetized }),
    }
  );
  notifyTopic('profiles');
  return Boolean(data.monetized);
}

export async function syncMissingPublicProfilesForAdmin(): Promise<number> {
  notifyTopic('profiles');
  return 0;
}

export async function deleteUserAccountFromFirestore(
  targetUserId: string
): Promise<DeleteAccountResult> {
  const res = await apiJson<DeleteAccountResult>(
    `/api/sql/admin/users/${encodeURIComponent(targetUserId)}`,
    { method: 'DELETE' }
  );
  notifyTopic('profiles');
  notifyTopic('posts');
  notifyTopic('stories');
  return res;
}

export async function cleanupDuplicateLyceeAccounts(_adminUid: string): Promise<number> {
  const res = await apiJson<{ removed: number }>('/api/sql/admin/cleanup-duplicates', {
    method: 'POST',
  });
  notifyTopic('profiles');
  return res.removed || 0;
}

export async function deleteAllNonAdminAccounts(_adminUid: string): Promise<ResetAccountsResult> {
  const res = await apiJson<ResetAccountsResult>('/api/sql/admin/reset-non-admin', {
    method: 'POST',
  });
  notifyTopic('profiles');
  notifyTopic('posts');
  notifyTopic('stories');
  notifyTopic('messages');
  return res;
}

export async function runFirestoreRetentionCleanup(): Promise<RetentionCleanupResult> {
  return apiJson<RetentionCleanupResult>('/api/sql/admin/retention-cleanup', {
    method: 'POST',
  });
}

export async function saveAppRulesInFirestore(rulesText: string): Promise<void> {
  await apiJson('/api/sql/config/rules', {
    method: 'PUT',
    body: JSON.stringify({ rulesText }),
  });
  notifyTopic('rules');
}

export async function createAppGuideInFirestore(item: AppGuideItem): Promise<void> {
  await apiJson('/api/sql/guides', {
    method: 'POST',
    body: JSON.stringify(item),
  });
  notifyTopic('guides');
}

export async function deleteAppGuideFromFirestore(
  id: string,
  _storagePath?: string | null
): Promise<void> {
  await apiJson(`/api/sql/guides/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifyTopic('guides');
}

export async function saveMonetizationConfigInFirestore(
  cfg: Omit<MonetizationConfig, 'updatedAtMs'>
): Promise<void> {
  await apiJson('/api/sql/config/monetization', {
    method: 'PUT',
    body: JSON.stringify(cfg),
  });
  notifyTopic('monetization');
}

export async function createPayoutRecordInFirestore(record: PayoutRecord): Promise<void> {
  await apiJson('/api/sql/payouts', {
    method: 'POST',
    body: JSON.stringify(record),
  });
  notifyTopic('payouts');
}

export async function deletePayoutRecordInFirestore(payoutId: string): Promise<void> {
  await apiJson(`/api/sql/payouts/${encodeURIComponent(payoutId)}`, {
    method: 'DELETE',
  });
  notifyTopic('payouts');
}
