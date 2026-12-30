import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
  uploadString,
} from 'firebase/storage';
import { auth, clearUserMetaSyncCache, db, isAdminEmail, storage } from './firebase';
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
  PostMediaItem,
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

export const MEDIA_POST_TTL_MS = 10 * 24 * 60 * 60 * 1000; // 10 days for user media & posts
export const CHAT_TEXT_TTL_MS = 20 * 24 * 60 * 60 * 1000; // 20 days for text chat messages
export const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for photo stories
export const STORY_VIDEO_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours for video stories (max 10 MB)
export const MAX_STORY_VIDEO_BYTES = 10 * 1024 * 1024;
export const FIRESTORE_MEDIA_CHAR_LIMIT = 330_000; // Safely below 350,000 rule limit

export const DEFAULT_APP_RULES = `Ikirezi App Rules & Terms of Use (Lycée de Ruhango)

1. Conduct & Respect
- Ikirezi App is the official campus platform for Lycée de Ruhango students, teachers, and staff.
- Harassment, hate speech, defamation, violence, and misinformation are strictly prohibited.
- Everyone must respect fellow members and their privacy at all times.

2. Stories (24h & 12h Updates)
- Photo stories expire automatically after 24 hours (1 day) and are deleted from Firebase.
- Video stories must not exceed 10 MB and expire automatically after 12 hours, then are deleted from Firebase.
- Each user appears in a single Story circle; multiple stories from the same user are grouped inside that circle.

3. Posts, Media & Messages
- Regular posts, photos, and videos (unless pinned) are kept on Firebase for 10 days before automatic cleanup.
- Text chat messages are kept for 20 days; chat photos are kept for 10 days.
- Profile information (name, username, bio, profile picture, and cover photo) is stored permanently.

4. Rights & Moderation
- Users are responsible for having permission to share any photos or videos they upload.
- Administration (Admin: kwitondaapacifique@gmail.com) reserves the right to remove any post, story, or account that violates these rules.`;

function canWriteFirestore(): boolean {
  return Boolean(auth.currentUser);
}

function canWriteAsAdmin(): boolean {
  return Boolean(
    auth.currentUser &&
      auth.currentUser.emailVerified &&
      isAdminEmail(auth.currentUser.email)
  );
}

function safeRemoteOrLocalPath(val?: string | null): string {
  if (!val) return '';
  if (val.startsWith('https://') || val.startsWith('http://') || val.startsWith('/')) {
    return val.slice(0, 1200);
  }
  return '';
}

function safeMediaField(val?: string | null): string {
  if (!val) return '';
  if (val.startsWith('https://') || val.startsWith('http://') || val.startsWith('/')) {
    return val.slice(0, 1200);
  }
  if (val.startsWith('data:') && val.length <= 345_000) {
    return val;
  }
  return '';
}

function safeStoragePath(val?: string | null): string {
  if (!val) return '';
  return val.slice(0, 400);
}

function safeIdToken(raw: string, fallback = 'student'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40);
  return cleaned || fallback;
}

function toIntMs(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : Date.now();
}

function resolveTimestampMs(serverTs: unknown, fallbackMs: unknown): number {
  if (
    serverTs &&
    typeof serverTs === 'object' &&
    'toMillis' in serverTs &&
    typeof (serverTs as { toMillis?: unknown }).toMillis === 'function'
  ) {
    try {
      const ms = Number((serverTs as { toMillis: () => number }).toMillis());
      if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
    } catch {
      // Fallback below
    }
  }
  return toIntMs(fallbackMs);
}

function cleanStringList(arr: unknown, maxLen = 500): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxLen) break;
  }
  return out;
}

export function formatFirestoreWriteError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  const message = error instanceof Error ? error.message : String(error || '');
  if (code === 'permission-denied' || message.includes('permission-denied')) {
    return 'Permission denied by Firebase rules. Please sign in again and retry.';
  }
  if (code === 'resource-exhausted' || message.toLowerCase().includes('quota')) {
    return 'Firebase daily quota reached. Quota resets at midnight Pacific.';
  }
  if (code === 'unavailable' || message.toLowerCase().includes('offline')) {
    return 'No connection to Firebase right now. Check your internet and try again.';
  }
  if (code === 'deadline-exceeded' || message.toLowerCase().includes('timeout')) {
    return 'Sending took too long. Check your internet and tap Retry.';
  }
  if (code === 'invalid-argument' || message.includes('exceeds the maximum allowed size')) {
    return 'This photo or post is too large for direct database sync. Try a smaller image.';
  }
  return message ? message.slice(0, 140) : 'Could not sync with Firebase.';
}

async function shrinkImageDataUrl(dataUrl: string, maxChars: number): Promise<string | null> {
  if (!dataUrl.startsWith('data:image/')) return null;
  if (dataUrl.length <= maxChars) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (!img.width || !img.height) {
        resolve(null);
        return;
      }
      const steps: [number, number][] = [
        [720, 0.7],
        [560, 0.62],
        [440, 0.55],
        [340, 0.48],
        [240, 0.42],
        [200, 0.36],
        [160, 0.32],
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
          // Continue trying smaller resolution
        }
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Storage upload timeout')), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

let storageUnavailableUntilMs = 0;

export function isStorageUnavailable(): boolean {
  return Date.now() < storageUnavailableUntilMs;
}

function isStorageFatalError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    code === 'storage/quota-exceeded' ||
    code === 'storage/retry-limit-exceeded' ||
    code === 'storage/unknown' ||
    code === 'storage/canceled' ||
    msg.includes('storage upload timeout')
  );
}

export async function uploadDataUrlToStorage(
  path: string,
  dataUrl: string
): Promise<{ url: string; storagePath: string } | null> {
  if (!canWriteFirestore() || !dataUrl.startsWith('data:')) return null;
  if (Date.now() < storageUnavailableUntilMs) return null;
  try {
    const fileRef = storageRef(storage, path);
    await withTimeout(uploadString(fileRef, dataUrl, 'data_url'), 6000);
    const url = await withTimeout(getDownloadURL(fileRef), 5000);
    return { url, storagePath: path };
  } catch (err) {
    if (isStorageFatalError(err)) {
      storageUnavailableUntilMs = Date.now() + 5 * 60 * 1000;
    }
    return null;
  }
}

export async function uploadBlobToStorage(
  path: string,
  blob: Blob
): Promise<{ url: string; storagePath: string } | null> {
  if (!canWriteFirestore() || !blob.size) return null;
  if (Date.now() < storageUnavailableUntilMs) return null;
  try {
    const fileRef = storageRef(storage, path);
    await withTimeout(
      uploadBytes(fileRef, blob, { contentType: blob.type || 'application/octet-stream' }),
      16000
    );
    const url = await withTimeout(getDownloadURL(fileRef), 6000);
    return { url, storagePath: path };
  } catch (err) {
    if (isStorageFatalError(err)) {
      storageUnavailableUntilMs = Date.now() + 5 * 60 * 1000;
    }
    return null;
  }
}

/**
 * Tries Firebase Storage first; if Storage is unavailable or not yet configured,
 * automatically shrinks images so they sync reliably in real time via Firestore.
 */
export async function prepareMediaForCloud(
  path: string,
  rawSrc: string,
  kind: 'image' | 'video' | 'audio',
  maxInlineChars = FIRESTORE_MEDIA_CHAR_LIMIT
): Promise<{ url: string; storagePath: string; fallbackInline?: boolean } | null> {
  if (!rawSrc) return null;
  if (!rawSrc.startsWith('data:')) {
    const clean = safeRemoteOrLocalPath(rawSrc);
    return clean ? { url: clean, storagePath: '' } : null;
  }

  const uploaded = await uploadDataUrlToStorage(path, rawSrc);
  if (uploaded) {
    return { url: uploaded.url, storagePath: uploaded.storagePath };
  }

  if (kind === 'image') {
    const shrunk = await shrinkImageDataUrl(rawSrc, Math.min(maxInlineChars, 340_000));
    if (shrunk) {
      return { url: shrunk, storagePath: '', fallbackInline: true };
    }
    return null;
  }

  if (
    (kind === 'audio' || kind === 'video') &&
    rawSrc.length <= Math.min(maxInlineChars, FIRESTORE_MEDIA_CHAR_LIMIT)
  ) {
    return { url: rawSrc, storagePath: '', fallbackInline: true };
  }

  return null;
}

export async function deleteStoragePath(path?: string | null): Promise<void> {
  if (!path || !canWriteFirestore()) return;
  try {
    await withTimeout(deleteObject(storageRef(storage, path)), 5_000);
  } catch {
    // Ignore missing object, timeout, or Storage permission errors
  }
}

// ---------- Mappers ----------

function mapPublicProfile(id: string, data: Record<string, unknown>): UserProfile {
  return {
    id,
    name: String(data.name || 'Student'),
    username: String(data.username || 'student'),
    bio: String(data.bio || ''),
    age: typeof data.age === 'number' ? data.age : null,
    combination: String(data.combination || ''),
    avatar: String(data.avatarUrl || ''),
    coverPhoto: data.coverPhotoUrl ? String(data.coverPhotoUrl) : null,
    followers: cleanStringList(data.followers, 500),
    following: cleanStringList(data.following, 500),
    verified: Boolean(data.verified),
    monetized: Boolean(data.monetized),
    lastActive: toIntMs(data.lastActiveMs),
    isAdmin: ['lycee_de_ruhango', 'ikirezi_admin'].includes(
      String(data.username || '').toLowerCase()
    ),
  };
}

function mapPostDoc(id: string, data: Record<string, unknown>): PostItem {
  const mediaUrls = Array.isArray(data.mediaUrls) ? (data.mediaUrls as unknown[]).map(String) : [];
  const mediaTypes = Array.isArray(data.mediaTypes) ? (data.mediaTypes as unknown[]).map(String) : [];
  const storagePaths = Array.isArray(data.storagePaths)
    ? (data.storagePaths as unknown[]).map(String)
    : [];
  const fallbackType: 'image' | 'video' = data.mediaType === 'video' ? 'video' : 'image';

  const media: PostMediaItem[] = mediaUrls.map((src, idx) => ({
    type: mediaTypes[idx] === 'video' ? 'video' : mediaTypes[idx] === 'image' ? 'image' : fallbackType,
    src,
    storagePath: storagePaths[idx] || null,
  }));

  const audioUrl = typeof data.audioUrl === 'string' ? data.audioUrl : '';
  const audio: PostAudio | null = audioUrl
    ? {
        src: audioUrl,
        label: String(data.audioLabel || 'Audio clip'),
        startSec: Number(data.audioStartSec || 0),
        durationSec: Number(data.audioDurationSec || 20),
      }
    : null;

  const pollRaw = data.poll as PostPoll | null | undefined;
  const poll: PostPoll | null =
    pollRaw && typeof pollRaw === 'object' && Array.isArray(pollRaw.options)
      ? {
          question: String(pollRaw.question || ''),
          options: pollRaw.options.map((o) => ({
            text: String(o?.text || ''),
            votes: Number(o?.votes || 0),
          })),
          votedBy:
            pollRaw.votedBy && typeof pollRaw.votedBy === 'object'
              ? (pollRaw.votedBy as Record<string, number>)
              : {},
        }
      : null;

  const reactionsRaw =
    data.reactions && typeof data.reactions === 'object'
      ? (data.reactions as Record<string, unknown>)
      : {};
  const reactions: Record<string, string[]> = {};
  Object.entries(reactionsRaw).forEach(([emoji, list]) => {
    if (Array.isArray(list)) {
      reactions[emoji] = list.map(String);
    }
  });

  const commentsRaw = Array.isArray(data.comments) ? data.comments : [];
  const comments: PostComment[] = commentsRaw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      id: String(c.id || `c_${Date.now()}`),
      userId: String(c.userId || ''),
      userName: String(c.userName || 'Member'),
      userAvatar: String(c.userAvatar || ''),
      text: String(c.text || ''),
      sticker: c.sticker ? String(c.sticker) : null,
      createdAt: toIntMs(c.createdAt),
    }));

  const repostedRaw = data.repostedFrom as { userId?: string; username?: string } | null | undefined;
  const repostedFrom =
    repostedRaw && repostedRaw.userId
      ? { userId: String(repostedRaw.userId), username: String(repostedRaw.username || 'member') }
      : null;

  return {
    id: String(data.id || id),
    userId: String(data.userId || ''),
    location: String(data.location || ''),
    caption: String(data.caption || ''),
    media,
    audio,
    poll,
    reactions,
    reposts: Math.max(0, Math.round(Number(data.reposts || 0))),
    repostedBy: Array.isArray(data.repostedBy) ? (data.repostedBy as unknown[]).map(String) : [],
    repostedFrom,
    pinned: Boolean(data.pinned),
    likedBy: Array.isArray(data.likedBy) ? (data.likedBy as unknown[]).map(String) : [],
    viewedBy: Array.isArray(data.viewedBy) ? (data.viewedBy as unknown[]).map(String) : [],
    bookmarkedBy: Array.isArray(data.bookmarkedBy)
      ? (data.bookmarkedBy as unknown[]).map(String)
      : [],
    createdAt: resolveTimestampMs(data.createdAt, data.createdAtMs),
    comments,
  };
}

function mapStoryDoc(id: string, data: Record<string, unknown>): StoryItem {
  const privacyRaw = String(data.privacy || 'contacts');
  const privacy =
    privacyRaw === 'only' ? 'only' : privacyRaw === 'except' ? 'except' : 'contacts';
  return {
    id: String(data.id || id),
    userId: String(data.userId || ''),
    mediaType: data.mediaType === 'video' ? 'video' : 'image',
    src: String(data.mediaUrl || ''),
    storagePath: data.storagePath ? String(data.storagePath) : null,
    caption: String(data.caption || ''),
    createdAt: resolveTimestampMs(data.createdAt, data.createdAtMs),
    seenBy: cleanStringList(data.seenBy, 500),
    likedBy: Array.isArray(data.likedBy) ? (data.likedBy as unknown[]).map(String) : [],
    durationSec: typeof data.durationSec === 'number' ? data.durationSec : undefined,
    privacy,
    allowedUserIds: Array.isArray(data.allowedUserIds)
      ? (data.allowedUserIds as unknown[]).map(String).slice(0, 500)
      : [],
    excludedUserIds: Array.isArray(data.excludedUserIds)
      ? (data.excludedUserIds as unknown[]).map(String).slice(0, 500)
      : [],
    bgStyle: data.bgStyle ? String(data.bgStyle) : undefined,
    musicLabel: data.musicLabel ? String(data.musicLabel) : undefined,
    musicUrl: data.musicUrl ? String(data.musicUrl) : undefined,
    musicStoragePath: data.musicStoragePath ? String(data.musicStoragePath) : null,
    musicStartSec: typeof data.musicStartSec === 'number' ? data.musicStartSec : undefined,
    musicDurationSec: typeof data.musicDurationSec === 'number' ? data.musicDurationSec : undefined,
    hasMixedAudio: Boolean(data.hasMixedAudio),
  };
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function mapMessageDoc(
  id: string,
  data: Record<string, unknown>,
  deliveryPending = false
): ChatMessage {
  const createdAt = resolveTimestampMs(data.createdAt, data.createdAtMs);
  const rawImg = typeof data.mediaUrl === 'string' && data.mediaUrl ? data.mediaUrl : null;
  const expiredByAge = Boolean(rawImg && Date.now() - createdAt >= MEDIA_POST_TTL_MS);
  const seen = Boolean(data.seen);
  const delivered = seen || Boolean(data.delivered);
  return {
    id: String(data.id || id),
    sender: String(data.senderId || ''),
    receiver: String(data.receiverId || ''),
    text: String(data.text || ''),
    image: expiredByAge ? null : rawImg,
    imageExpired: Boolean(data.imageExpired || expiredByAge),
    storagePath: data.storagePath ? String(data.storagePath) : null,
    sticker: data.sticker ? String(data.sticker) : null,
    replyTo: data.replyTo ? String(data.replyTo) : null,
    delivered,
    deliveredAtMs: typeof data.deliveredAtMs === 'number' && data.deliveredAtMs > 0 ? data.deliveredAtMs : undefined,
    seen,
    seenAtMs: typeof data.seenAtMs === 'number' && data.seenAtMs > 0 ? data.seenAtMs : undefined,
    deliveryPending,
    time: formatClock(createdAt),
    createdAt,
  };
}

function mapAnnouncementDoc(id: string, data: Record<string, unknown>): AnnouncementItem {
  return {
    id: String(data.id || id),
    title: String(data.title || ''),
    body: String(data.body || ''),
    priority: data.priority === 'urgent' ? 'urgent' : 'info',
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || 'Lycée de Ruhango'),
    createdAt: resolveTimestampMs(data.createdAt, data.createdAtMs),
  };
}

function mapVerificationDoc(id: string, data: Record<string, unknown>): VerificationRequestItem {
  return {
    userId: String(data.userId || id),
    userName: String(data.userName || 'Student'),
    username: String(data.username || 'student'),
    combination: String(data.combination || ''),
    reason: String(data.reason || ''),
    status:
      data.status === 'approved'
        ? 'approved'
        : data.status === 'rejected'
          ? 'rejected'
          : 'pending',
    createdAt: resolveTimestampMs(data.createdAt, data.createdAtMs),
  };
}

// ---------- Real-time onSnapshot listeners ----------

export interface FollowEdge {
  id: string;
  followerId: string;
  targetId: string;
}

export function subscribeFollows(
  onChange: (edges: FollowEdge[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'follows'), limit(1000));
  const mapSnap = (docs: { id: string; data: () => Record<string, unknown> }[]) => {
    const edges: FollowEdge[] = docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          followerId: String(data.followerId || ''),
          targetId: String(data.targetId || ''),
        };
      })
      .filter((e) => Boolean(e.followerId && e.targetId && e.followerId !== e.targetId));
    onChange(edges);
  };
  const syncFromServer = () => {
    getDocsFromServer(q)
      .then((snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
  };
  syncFromServer();
  const onOnline = () => syncFromServer();
  const onVisibility = () => {
    if (!document.hidden) syncFromServer();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  const unsub = onSnapshot(
    q,
    (snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]),
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
  return () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unsub();
  };
}

export function subscribePublicProfiles(
  onChange: (profiles: UserProfile[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'publicProfiles'), limit(350));
  const mapSnap = (docs: { id: string; data: () => Record<string, unknown> }[]) => {
    onChange(docs.map((d) => mapPublicProfile(d.id, d.data())));
  };
  const syncFromServer = () => {
    getDocsFromServer(q)
      .then((snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
  };
  syncFromServer();
  const onOnline = () => syncFromServer();
  const onVisibility = () => {
    if (!document.hidden) syncFromServer();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  const unsub = onSnapshot(
    q,
    (snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]),
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
  return () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unsub();
  };
}

export function subscribePosts(
  onChange: (posts: PostItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'posts'), orderBy('createdAtMs', 'desc'), limit(100));
  const mapSnap = (docs: { id: string; data: () => Record<string, unknown> }[]) => {
    const now = Date.now();
    const items = docs
      .map((d) => mapPostDoc(d.id, d.data()))
      .filter((p) => p.pinned || now - p.createdAt < MEDIA_POST_TTL_MS);
    onChange(items);
  };
  const syncFromServer = () => {
    getDocsFromServer(q)
      .then((snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
  };
  syncFromServer();
  const onOnline = () => syncFromServer();
  const onVisibility = () => {
    if (!document.hidden) syncFromServer();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  const unsub = onSnapshot(
    q,
    (snap) => mapSnap(snap.docs as { id: string; data: () => Record<string, unknown> }[]),
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
  return () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unsub();
  };
}

export function subscribeStories(
  onChange: (stories: StoryItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'stories'), orderBy('createdAtMs', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const items = snap.docs
        .map((d) => mapStoryDoc(d.id, d.data() as Record<string, unknown>))
        .filter((s) => {
          if (!s.src) return false;
          const ttl = s.mediaType === 'video' ? STORY_VIDEO_TTL_MS : STORY_TTL_MS;
          return now - s.createdAt < ttl;
        });
      onChange(items);
    },
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
}

export function subscribeNotes(
  onChange: (notes: Record<string, string>) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'notes'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const next: Record<string, string> = {};
      snap.docs.forEach((d) => {
        const text = String(d.data().text || '').trim();
        if (text) next[d.id] = text;
      });
      onChange(next);
    },
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
}

export function subscribeAnnouncements(
  onChange: (items: AnnouncementItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'announcements'),
    where('priority', 'in', ['info', 'urgent']),
    orderBy('createdAtMs', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.docs.map((d) => mapAnnouncementDoc(d.id, d.data() as Record<string, unknown>)));
    },
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
}

export function subscribeVerificationRequests(
  isAdmin: boolean,
  uid: string,
  onChange: (items: VerificationRequestItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = isAdmin
    ? query(collection(db, 'verificationRequests'), limit(100))
    : query(collection(db, 'verificationRequests'), where('userId', '==', uid), limit(5));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapVerificationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt - a.createdAt);
      onChange(items);
    },
    (err) => {
      onError?.(formatFirestoreWriteError(err));
    }
  );
}

/**
 * Listens to BOTH messages sent by `uid` and messages received by `uid`
 * so Firestore list rules are strictly satisfied for non-admin accounts.
 */
function isHardFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  return (
    code === 'permission-denied' ||
    code === 'failed-precondition' ||
    code === 'resource-exhausted' ||
    code === 'unauthenticated'
  );
}

type MsgDocLike = {
  id: string;
  data: () => Record<string, unknown>;
  metadata?: { hasPendingWrites?: boolean };
};

export function subscribeUserMessages(
  uid: string,
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const sentMap = new Map<string, ChatMessage>();
  const recvMap = new Map<string, ChatMessage>();

  const emit = () => {
    const merged = new Map<string, ChatMessage>();
    sentMap.forEach((m, k) => merged.set(k, m));
    recvMap.forEach((m, k) => merged.set(k, m));
    const now = Date.now();
    const list = Array.from(merged.values())
      .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
      .sort((a, b) => a.createdAt - b.createdAt);
    onChange(list);
  };

  const sentQ = query(collection(db, 'messages'), where('senderId', '==', uid), limit(200));
  const recvQ = query(collection(db, 'messages'), where('receiverId', '==', uid), limit(200));

  const applyDocs = (
    target: Map<string, ChatMessage>,
    docs: MsgDocLike[],
    fromCache: boolean,
    isServerRead = false
  ) => {
    // Never wipe already-loaded messages with an empty offline cache snapshot during reconnect/update
    if (fromCache && docs.length === 0 && target.size > 0) return;
    target.clear();
    docs.forEach((d) => {
      const pending = isServerRead ? false : Boolean(d.metadata?.hasPendingWrites);
      target.set(d.id, mapMessageDoc(d.id, d.data(), pending));
    });
    emit();
  };

  const syncFromServer = () => {
    getDocsFromServer(sentQ)
      .then((snap) => applyDocs(sentMap, snap.docs as MsgDocLike[], false, true))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
    getDocsFromServer(recvQ)
      .then((snap) => applyDocs(recvMap, snap.docs as MsgDocLike[], false, true))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
  };

  syncFromServer();

  const onOnline = () => syncFromServer();
  const onVisibility = () => {
    if (!document.hidden) syncFromServer();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);

  const unsubSent = onSnapshot(
    sentQ,
    (snap) => {
      applyDocs(sentMap, snap.docs as MsgDocLike[], snap.metadata.fromCache, false);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );

  const unsubRecv = onSnapshot(
    recvQ,
    (snap) => {
      applyDocs(recvMap, snap.docs as MsgDocLike[], snap.metadata.fromCache, false);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );

  return () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unsubSent();
    unsubRecv();
  };
}

/**
 * Direct two-way listener for the currently open chat pair.
 * Uses equality-only filters (no composite index needed) + periodic server refresh
 * while visible so both users see messages & receipts reliably.
 */
export function subscribeDirectConversation(
  myUid: string,
  peerUid: string,
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const outMap = new Map<string, ChatMessage>();
  const inMap = new Map<string, ChatMessage>();

  const emit = () => {
    const merged = new Map<string, ChatMessage>();
    outMap.forEach((m, k) => merged.set(k, m));
    inMap.forEach((m, k) => merged.set(k, m));
    const now = Date.now();
    const list = Array.from(merged.values())
      .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
      .sort((a, b) => a.createdAt - b.createdAt);
    onChange(list);
  };

  const outQ = query(
    collection(db, 'messages'),
    where('senderId', '==', myUid),
    where('receiverId', '==', peerUid),
    limit(120)
  );
  const inQ = query(
    collection(db, 'messages'),
    where('senderId', '==', peerUid),
    where('receiverId', '==', myUid),
    limit(120)
  );

  const applyDocs = (
    target: Map<string, ChatMessage>,
    docs: MsgDocLike[],
    fromCache: boolean,
    isServerRead = false
  ) => {
    if (fromCache && docs.length === 0 && target.size > 0) return;
    target.clear();
    docs.forEach((d) => {
      const pending = isServerRead ? false : Boolean(d.metadata?.hasPendingWrites);
      target.set(d.id, mapMessageDoc(d.id, d.data(), pending));
    });
    emit();
  };

  const syncFromServer = () => {
    getDocsFromServer(outQ)
      .then((snap) => applyDocs(outMap, snap.docs as MsgDocLike[], false, true))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
    getDocsFromServer(inQ)
      .then((snap) => applyDocs(inMap, snap.docs as MsgDocLike[], false, true))
      .catch((err) => {
        if (isHardFirestoreError(err)) onError?.(formatFirestoreWriteError(err));
      });
  };

  syncFromServer();

  const onOnline = () => syncFromServer();
  const onVisibility = () => {
    if (!document.hidden) syncFromServer();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);

  const unsubOut = onSnapshot(
    outQ,
    (snap) => applyDocs(outMap, snap.docs as MsgDocLike[], snap.metadata.fromCache, false),
    (err) => onError?.(formatFirestoreWriteError(err))
  );
  const unsubIn = onSnapshot(
    inQ,
    (snap) => applyDocs(inMap, snap.docs as MsgDocLike[], snap.metadata.fromCache, false),
    (err) => onError?.(formatFirestoreWriteError(err))
  );

  return () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    unsubOut();
    unsubIn();
  };
}

/**
 * Cursor-based pagination for loading older messages in a direct conversation.
 * Falls back gracefully if a composite index is not yet deployed.
 */
export async function loadOlderConversationMessages(
  myUid: string,
  peerUid: string,
  beforeCreatedAtMs: number,
  pageSize = 40
): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  if (!myUid || !peerUid || !Number.isFinite(beforeCreatedAtMs) || beforeCreatedAtMs <= 0) {
    return { messages: [], hasMore: false };
  }
  const safeLimit = Math.max(10, Math.min(100, Math.round(pageSize)));
  try {
    const outQ = query(
      collection(db, 'messages'),
      where('senderId', '==', myUid),
      where('receiverId', '==', peerUid),
      orderBy('createdAtMs', 'desc'),
      where('createdAtMs', '<', Math.round(beforeCreatedAtMs)),
      limit(safeLimit)
    );
    const inQ = query(
      collection(db, 'messages'),
      where('senderId', '==', peerUid),
      where('receiverId', '==', myUid),
      orderBy('createdAtMs', 'desc'),
      where('createdAtMs', '<', Math.round(beforeCreatedAtMs)),
      limit(safeLimit)
    );
    const [outSnap, inSnap] = await Promise.all([getDocs(outQ), getDocs(inQ)]);
    const merged = new Map<string, ChatMessage>();
    outSnap.docs.forEach((d) => merged.set(d.id, mapMessageDoc(d.id, d.data(), false)));
    inSnap.docs.forEach((d) => merged.set(d.id, mapMessageDoc(d.id, d.data(), false)));
    const messages = Array.from(merged.values()).sort((a, b) => a.createdAt - b.createdAt);
    return {
      messages,
      hasMore: outSnap.size >= safeLimit || inSnap.size >= safeLimit,
    };
  } catch (err) {
    // Graceful fallback when composite index on (senderId, receiverId, createdAtMs) isn't built yet
    const code = String((err as { code?: string })?.code || '');
    if (code === 'failed-precondition') {
      const [outSnap, inSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'messages'),
            where('senderId', '==', myUid),
            where('receiverId', '==', peerUid),
            limit(300)
          )
        ),
        getDocs(
          query(
            collection(db, 'messages'),
            where('senderId', '==', peerUid),
            where('receiverId', '==', myUid),
            limit(300)
          )
        ),
      ]);
      const older: ChatMessage[] = [];
      [...outSnap.docs, ...inSnap.docs].forEach((d) => {
        const mapped = mapMessageDoc(d.id, d.data(), false);
        if (mapped.createdAt < beforeCreatedAtMs) older.push(mapped);
      });
      older.sort((a, b) => b.createdAt - a.createdAt);
      const page = older.slice(0, safeLimit).sort((a, b) => a.createdAt - b.createdAt);
      return {
        messages: page,
        hasMore: older.length > safeLimit,
      };
    }
    throw err;
  }
}

// ---------- Conversation-Level Delivery & Read Cursors ----------

export interface ConversationCursorDoc {
  id: string;
  participants: string[];
  deliveredAtMs: Record<string, number>;
  seenAtMs: Record<string, number>;
}

const lastCommittedCursor = new Map<string, { deliveredAtMs: number; seenAtMs: number }>();
const knownCursorDocIds = new Set<string>();
const inflightCursorWrites = new Map<string, Promise<void>>();

export function getPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function subscribeConversationCursors(
  uid: string,
  onChange: (cursors: Record<string, ConversationCursorDoc>) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversationCursors'),
    where('participants', 'array-contains', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next: Record<string, ConversationCursorDoc> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const id = String(data.id || d.id);
        knownCursorDocIds.add(id);
        const rawDel =
          data.deliveredAtMs && typeof data.deliveredAtMs === 'object'
            ? (data.deliveredAtMs as Record<string, unknown>)
            : {};
        const rawSeen =
          data.seenAtMs && typeof data.seenAtMs === 'object'
            ? (data.seenAtMs as Record<string, unknown>)
            : {};
        const deliveredAtMs: Record<string, number> = {};
        const seenAtMs: Record<string, number> = {};
        Object.entries(rawDel).forEach(([k, v]) => {
          deliveredAtMs[k] = toIntMs(v);
        });
        Object.entries(rawSeen).forEach(([k, v]) => {
          seenAtMs[k] = toIntMs(v);
        });
        next[id] = {
          id,
          participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
          deliveredAtMs,
          seenAtMs,
        };
        const myDel = deliveredAtMs[uid] || 0;
        const mySeen = seenAtMs[uid] || 0;
        const prev = lastCommittedCursor.get(id) || { deliveredAtMs: 0, seenAtMs: 0 };
        if (myDel > prev.deliveredAtMs || mySeen > prev.seenAtMs) {
          lastCommittedCursor.set(id, {
            deliveredAtMs: Math.max(prev.deliveredAtMs, myDel),
            seenAtMs: Math.max(prev.seenAtMs, mySeen),
          });
        }
      });
      onChange(next);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

/**
 * Advances the caller's monotonic delivery/read cursor for a conversation in a
 * SINGLE Firestore document write — messages themselves remain write-once immutable.
 */
export async function updateConversationCursor(
  myUid: string,
  peerUid: string,
  patch: { deliveredAtMs?: number; seenAtMs?: number }
): Promise<boolean> {
  if (!canWriteFirestore() || auth.currentUser?.uid !== myUid) return false;
  if (!peerUid || peerUid === myUid) return false;
  const pairId = getPairId(myUid, peerUid);
  const participants = [myUid, peerUid].sort();

  const prev = lastCommittedCursor.get(pairId) || { deliveredAtMs: 0, seenAtMs: 0 };
  const nextSeen = Math.max(prev.seenAtMs, Math.round(patch.seenAtMs || 0));
  const nextDelivered = Math.max(prev.deliveredAtMs, nextSeen, Math.round(patch.deliveredAtMs || 0));

  if (nextSeen <= prev.seenAtMs && nextDelivered <= prev.deliveredAtMs) {
    return false;
  }

  // Wait for any overlapping cursor write for this exact conversation, then re-check
  const pending = inflightCursorWrites.get(pairId);
  if (pending) {
    await pending.catch(() => {});
  }

  const latest = lastCommittedCursor.get(pairId) || { deliveredAtMs: 0, seenAtMs: 0 };
  const finalSeen = Math.max(latest.seenAtMs, nextSeen);
  const finalDelivered = Math.max(latest.deliveredAtMs, nextDelivered, finalSeen);
  if (finalSeen <= latest.seenAtMs && finalDelivered <= latest.deliveredAtMs) {
    return false;
  }

  const cursorRef = doc(db, 'conversationCursors', pairId);
  let wrote = false;
  const run = (async () => {
    try {
      if (knownCursorDocIds.has(pairId)) {
        const updatePayload: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (finalDelivered > latest.deliveredAtMs) {
          updatePayload[`deliveredAtMs.${myUid}`] = finalDelivered;
        }
        if (finalSeen > latest.seenAtMs) {
          updatePayload[`seenAtMs.${myUid}`] = finalSeen;
        }
        await updateDoc(cursorRef, updatePayload);
      } else {
        await setDoc(
          cursorRef,
          {
            id: pairId,
            participants,
            deliveredAtMs: { [myUid]: finalDelivered },
            seenAtMs: { [myUid]: finalSeen },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        knownCursorDocIds.add(pairId);
      }
      lastCommittedCursor.set(pairId, { deliveredAtMs: finalDelivered, seenAtMs: finalSeen });
      wrote = true;
    } catch (err) {
      const code = String((err as { code?: string })?.code || '');
      if (code === 'not-found') {
        knownCursorDocIds.delete(pairId);
        await setDoc(
          cursorRef,
          {
            id: pairId,
            participants,
            deliveredAtMs: { [myUid]: finalDelivered },
            seenAtMs: { [myUid]: finalSeen },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        knownCursorDocIds.add(pairId);
        lastCommittedCursor.set(pairId, { deliveredAtMs: finalDelivered, seenAtMs: finalSeen });
        wrote = true;
      } else if (isNonRetryableWriteError(err)) {
        // Never retry quota-exceeded or invalid-argument errors indefinitely
        lastCommittedCursor.set(pairId, { deliveredAtMs: finalDelivered, seenAtMs: finalSeen });
      }
    }
  })().finally(() => {
    inflightCursorWrites.delete(pairId);
  });

  inflightCursorWrites.set(pairId, run);
  await run;
  return wrote;
}

export function subscribeAllMessagesForAdmin(
  onChange: (messages: ChatMessage[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'messages'), orderBy('createdAtMs', 'desc'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const list = snap.docs
        .map((d) => mapMessageDoc(d.id, d.data() as Record<string, unknown>))
        .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
        .sort((a, b) => a.createdAt - b.createdAt);
      onChange(list);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

// ---------- Write Optimization Helpers ----------

export const PRESENCE_MIN_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes (inside 5-min online window)

const inflightEnsureProfile = new Map<string, Promise<void>>();
const lastPresenceWriteMs = new Map<string, number>();
const inflightPostWrites = new Map<string, Promise<void>>();
const inflightStoryWrites = new Map<string, Promise<void>>();
const inflightMessageWrites = new Map<string, Promise<void>>();
const recordedPostViews = new Set<string>();
const recordedStoryViews = new Set<string>();
const lastReceiptBatchCheck = new Set<string>();

export function clearWriteOptimizationCaches(): void {
  inflightEnsureProfile.clear();
  lastPresenceWriteMs.clear();
  inflightPostWrites.clear();
  inflightStoryWrites.clear();
  inflightMessageWrites.clear();
  recordedPostViews.clear();
  recordedStoryViews.clear();
  lastReceiptBatchCheck.clear();
  lastCommittedCursor.clear();
  knownCursorDocIds.clear();
  inflightCursorWrites.clear();
  clearUserMetaSyncCache();
}

export function isNonRetryableWriteError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const message = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (
    code === 'resource-exhausted' ||
    code === 'invalid-argument' ||
    code === 'failed-precondition' ||
    code === 'not-found' ||
    code === 'already-exists' ||
    code === 'out-of-range' ||
    code === 'data-loss'
  ) {
    return true;
  }
  return message.includes('quota') || message.includes('resource-exhausted');
}

function isAuthWriteError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  return code === 'permission-denied' || code === 'unauthenticated';
}

function isTransientWriteError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const message = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'internal' ||
    message.includes('timeout') ||
    message.includes('network')
  );
}

async function writeWithBackoff<T>(
  op: () => Promise<T>,
  options?: { maxRetries?: number; baseDelayMs?: number; timeoutMs?: number }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 450;
  const timeoutMs = options?.timeoutMs ?? 12_000;
  let refreshedAuth = false;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await withTimeout(op(), timeoutMs);
    } catch (err) {
      if (isNonRetryableWriteError(err)) {
        throw err;
      }
      if (isAuthWriteError(err) && !refreshedAuth && auth.currentUser) {
        refreshedAuth = true;
        await auth.currentUser.getIdToken(true).catch(() => {});
        continue;
      }
      if (attempt < maxRetries && isTransientWriteError(err)) {
        const jitter = Math.floor(Math.random() * 180);
        const delay = baseDelayMs * Math.pow(2, attempt) + jitter;
        await new Promise((resolve) => window.setTimeout(resolve, delay));
        continue;
      }
      throw err;
    }
  }
}

// ---------- Profile & Follow Writes ----------

/**
 * Safe boot/login sync: creates the user's Firestore profile ONLY if missing.
 * If the profile already exists, it NEVER overwrites saved name, bio, age,
 * combination, avatar, or cover photo! It only touches lastActiveMs when the
 * presence throttle window elapsed (or auto-promotes kwitondaapacifique@gmail.com).
 */
export async function ensurePublicProfileExists(user: UserProfile): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== user.id) return;

  const existingPromise = inflightEnsureProfile.get(user.id);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const admin = isAdminEmail(fbUser.email) && fbUser.emailVerified;
    const docRef = doc(db, 'publicProfiles', user.id);
    const snap = await withTimeout(
      getDocFromServer(docRef).catch(() => getDoc(docRef)),
      10_000
    );

    if (!snap.exists()) {
      await syncPublicProfileToFirestore(user);
      return;
    }

    const data = snap.data();
    const patch: Record<string, unknown> = {};
    let hasChanges = false;

    // Presence is now handled exclusively via Firebase RTDB (zero Firestore presence writes)
    if (admin) {
      if (data.verified !== true) {
        patch.verified = true;
        hasChanges = true;
      }
      if (String(data.name || '') !== 'Lycée de Ruhango') {
        patch.name = 'Lycée de Ruhango';
        hasChanges = true;
      }
      if (String(data.username || '').toLowerCase() !== 'lycee_de_ruhango') {
        patch.username = 'lycee_de_ruhango';
        hasChanges = true;
      }
    }

    if (!hasChanges) {
      return;
    }

    patch.updatedAt = serverTimestamp();
    await writeWithBackoff(() => updateDoc(docRef, patch), {
      maxRetries: 2,
      baseDelayMs: 450,
      timeoutMs: 12_000,
    }).catch((err) => {
      if (isNonRetryableWriteError(err)) return;
      throw err;
    });
  })().finally(() => {
    inflightEnsureProfile.delete(user.id);
  });

  inflightEnsureProfile.set(user.id, run);
  return run;
}

export async function syncPublicProfileToFirestore(user: UserProfile): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== user.id) {
    throw new Error('Please sign in again to save your profile.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try saving your profile again.');
  }
  const admin = isAdminEmail(fbUser.email) && fbUser.emailVerified;
  const docRef = doc(db, 'publicProfiles', user.id);
  const avatarUrl = safeMediaField(
    user.avatar || (admin ? '/src/assets/images/lycee_avatar_1798283253012.jpg' : '')
  );
  const coverPhotoUrl =
    user.coverPhoto === null
      ? ''
      : safeMediaField(
          user.coverPhoto || (admin ? '/src/assets/images/campus_banner_1798283255009.jpg' : '')
        );
  const safeName = admin
    ? 'Lycée de Ruhango'
    : (user.name || 'Student').trim().slice(0, 80) || 'Student';
  const safeUsername = admin
    ? 'lycee_de_ruhango'
    : safeIdToken(user.username || 'student', 'student');
  const safeBio = (
    user.bio ||
    (admin ? 'Official verified account of Lycée de Ruhango — Ikirezi App.' : '')
  ).slice(0, 240);
  const safeCombo = (user.combination || '').slice(0, 60);
  const safeAge =
    typeof user.age === 'number' && Number.isInteger(user.age) && user.age >= 10 && user.age <= 99
      ? user.age
      : null;

  const now = Math.round(Date.now());
  const snap = await withTimeout(
    getDocFromServer(docRef).catch(() => getDoc(docRef)),
    10_000
  );
  if (!snap.exists()) {
    await writeWithBackoff(
      () =>
        setDoc(docRef, {
          uid: user.id,
          name: safeName,
          username: safeUsername,
          bio: safeBio,
          age: safeAge,
          combination: safeCombo,
          avatarUrl,
          coverPhotoUrl,
          followers: cleanStringList(user.followers, 500),
          following: cleanStringList(user.following, 500),
          verified: admin,
          monetized: false,
          lastActiveMs: now,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      { maxRetries: 2, baseDelayMs: 450, timeoutMs: 12_000 }
    );
    lastPresenceWriteMs.set(user.id, now);
    const verify = await getDocFromServer(docRef).catch(() => null);
    if (verify && !verify.exists()) {
      throw new Error('Profile could not be confirmed on the server. Please retry.');
    }
  } else {
    const existing = snap.data();
    const patch: Record<string, unknown> = {};
    let changed = false;
    let mediaChanged = false;

    if (String(existing.name || '') !== safeName) {
      patch.name = safeName;
      changed = true;
    }
    if (String(existing.username || '') !== safeUsername) {
      patch.username = safeUsername;
      changed = true;
    }
    if (String(existing.bio || '') !== safeBio) {
      patch.bio = safeBio;
      changed = true;
    }
    const existingAge = typeof existing.age === 'number' ? existing.age : null;
    if (existingAge !== safeAge) {
      patch.age = safeAge;
      changed = true;
    }
    if (String(existing.combination || '') !== safeCombo) {
      patch.combination = safeCombo;
      changed = true;
    }
    // NEVER wipe existing avatarUrl with '' when encoding failed or field wasn't replaced
    if (avatarUrl && String(existing.avatarUrl || '') !== avatarUrl) {
      patch.avatarUrl = avatarUrl;
      changed = true;
      mediaChanged = true;
    } else if (!existing.avatarUrl && user.avatar === '' && existing.avatarUrl !== '') {
      patch.avatarUrl = '';
      changed = true;
    }
    // Only clear coverPhotoUrl when user explicitly removed it (null)
    if (coverPhotoUrl && String(existing.coverPhotoUrl || '') !== coverPhotoUrl) {
      patch.coverPhotoUrl = coverPhotoUrl;
      changed = true;
      mediaChanged = true;
    } else if (user.coverPhoto === null && String(existing.coverPhotoUrl || '') !== '') {
      patch.coverPhotoUrl = '';
      changed = true;
      mediaChanged = true;
    }
    if (admin && existing.verified !== true) {
      patch.verified = true;
      changed = true;
    }

    if (!changed) {
      return;
    }

    patch.lastActiveMs = now;
    patch.updatedAt = serverTimestamp();
    await writeWithBackoff(() => updateDoc(docRef, patch), {
      maxRetries: 2,
      baseDelayMs: 450,
      timeoutMs: 15_000,
    });
    lastPresenceWriteMs.set(user.id, now);
    if (mediaChanged) {
      const verify = await getDocFromServer(docRef).catch(() => null);
      if (verify?.exists()) {
        const saved = verify.data();
        if (patch.avatarUrl !== undefined && String(saved.avatarUrl || '') !== String(patch.avatarUrl)) {
          throw new Error('Profile photo could not be confirmed on Firebase. Please try again.');
        }
        if (
          patch.coverPhotoUrl !== undefined &&
          String(saved.coverPhotoUrl || '') !== String(patch.coverPhotoUrl)
        ) {
          throw new Error('Cover photo could not be confirmed on Firebase. Please try again.');
        }
      }
    }
  }
}

export async function touchUserLastActive(uid: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  const now = Math.round(Date.now());
  const lastWrite = lastPresenceWriteMs.get(uid) || 0;
  if (now - lastWrite < PRESENCE_MIN_INTERVAL_MS) {
    return;
  }

  // Optimistically advance timestamp to avoid concurrent/duplicate heartbeats
  lastPresenceWriteMs.set(uid, now);
  try {
    await updateDoc(doc(db, 'publicProfiles', uid), {
      lastActiveMs: now,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Allow retry on next cycle only for transient errors, never loop on quota exhaustion
    if (!isNonRetryableWriteError(err)) {
      lastPresenceWriteMs.set(uid, lastWrite);
    }
  }
}

export async function setFollowRelationInFirestore(
  meId: string,
  targetId: string,
  willFollow: boolean
): Promise<void> {
  if (!canWriteFirestore() || auth.currentUser?.uid !== meId) {
    throw new Error('Please sign in to follow classmates.');
  }
  if (!targetId || targetId === meId) {
    throw new Error('Cannot follow this account.');
  }
  const followId = `${meId}__${targetId}`;
  const ref = doc(db, 'follows', followId);
  if (willFollow) {
    await setDoc(ref, {
      id: followId,
      followerId: meId,
      targetId,
      createdAt: serverTimestamp(),
    });
  } else {
    await deleteDoc(ref);
  }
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
  if (!canWriteFirestore() || !auth.currentUser || post.userId !== auth.currentUser.uid) {
    throw new Error('Please sign in again to publish posts online.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try posting again.');
  }
  const mediaUrls: string[] = [];
  const mediaTypes: string[] = [];
  const storagePaths: string[] = [];

  for (const m of post.media.slice(0, 6)) {
    const clean = safeMediaField(m.src);
    if (!clean) continue;
    mediaUrls.push(clean);
    mediaTypes.push(m.type === 'video' ? 'video' : 'image');
    storagePaths.push(safeStoragePath(m.storagePath));
  }

  if (post.media.length > 0 && mediaUrls.length === 0) {
    throw new Error('Could not prepare post photo for cloud sync. Try a smaller image.');
  }

  const hasImg = mediaTypes.includes('image');
  const hasVid = mediaTypes.includes('video');
  const mediaType: 'image' | 'video' | 'mixed' | 'none' =
    hasImg && hasVid ? 'mixed' : hasVid ? 'video' : hasImg ? 'image' : 'none';

  const audioUrl = safeMediaField(post.audio?.src);
  const createdAtMs = toIntMs(post.createdAt);

  const postRef = doc(db, 'posts', post.id);
  const payload = {
    id: post.id,
    userId: post.userId,
    location: (post.location || '').slice(0, 80),
    caption: (post.caption || '').slice(0, 1200),
    mediaUrls,
    mediaTypes,
    storagePaths,
    mediaType,
    audioLabel: audioUrl ? (post.audio?.label || 'Audio clip').slice(0, 120) : '',
    audioUrl,
    audioStartSec: audioUrl ? Number(post.audio?.startSec || 0) : 0,
    audioDurationSec: audioUrl ? Number(post.audio?.durationSec || 20) : 0,
    poll: post.poll || null,
    reactions: post.reactions || {},
    reposts: Math.max(0, Math.round(post.reposts || 0)),
    repostedBy: (post.repostedBy || []).slice(0, 500),
    repostedFrom: post.repostedFrom || null,
    likedBy: (post.likedBy || []).slice(0, 500),
    viewedBy: (post.viewedBy || []).slice(0, 500),
    bookmarkedBy: (post.bookmarkedBy || []).slice(0, 500),
    comments: (post.comments || []).slice(-200),
    pinned: Boolean(post.pinned),
    expiresAtMs: Math.round(createdAtMs + MEDIA_POST_TTL_MS),
    createdAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const existingWrite = inflightPostWrites.get(post.id);
  if (existingWrite) {
    return existingWrite;
  }

  const run = (async () => {
    await writeWithBackoff(() => setDoc(postRef, payload), {
      maxRetries: 2,
      baseDelayMs: 450,
      timeoutMs: 15_000,
    });
    const confirmSnap = await getDocFromServer(postRef).catch(() => null);
    if (confirmSnap && !confirmSnap.exists()) {
      throw new Error('Post could not be confirmed on the server. Please retry.');
    }
  })()
    .catch((err) => {
      const code = (err as { code?: string })?.code || '';
      console.error('Post write failed:', code, err);
      throw err;
    })
    .finally(() => {
      inflightPostWrites.delete(post.id);
    });

  inflightPostWrites.set(post.id, run);
  return run;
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
  if (!canWriteFirestore()) {
    throw new Error('Please verify your email to edit posts.');
  }
  const data: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.caption !== undefined) data.caption = patch.caption.slice(0, 1200);
  if (patch.location !== undefined) data.location = patch.location.slice(0, 80);
  if (patch.pinned !== undefined) data.pinned = Boolean(patch.pinned);
  if (patch.audio !== undefined) {
    const audioUrl = safeMediaField(patch.audio?.src);
    data.audioUrl = audioUrl;
    data.audioLabel = audioUrl ? (patch.audio?.label || 'Audio clip').slice(0, 120) : '';
    data.audioStartSec = audioUrl ? Number(patch.audio?.startSec || 0) : 0;
    data.audioDurationSec = audioUrl ? Number(patch.audio?.durationSec || 20) : 0;
  }
  await updateDoc(doc(db, 'posts', postId), data);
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
  if (!canWriteFirestore()) {
    throw new Error('Please sign in again to react or comment.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try again.');
  }
  const data: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.likedBy !== undefined) data.likedBy = cleanStringList(patch.likedBy, 500);
  if (patch.viewedBy !== undefined) data.viewedBy = cleanStringList(patch.viewedBy, 500);
  if (patch.repostedBy !== undefined) data.repostedBy = cleanStringList(patch.repostedBy, 500);
  if (patch.bookmarkedBy !== undefined) data.bookmarkedBy = cleanStringList(patch.bookmarkedBy, 500);
  if (patch.reactions !== undefined) data.reactions = patch.reactions;
  if (patch.comments !== undefined) {
    // Strip inline base64 avatars from comments so post documents never exceed Firestore's 1 MiB limit
    data.comments = patch.comments.slice(-200).map((c) => ({
      ...c,
      userAvatar:
        typeof c.userAvatar === 'string' && c.userAvatar.startsWith('data:')
          ? ''
          : (c.userAvatar || '').slice(0, 600),
    }));
  }
  if (patch.poll !== undefined) data.poll = patch.poll;
  if (patch.reposts !== undefined) data.reposts = Math.max(0, Math.round(patch.reposts));
  await writeWithBackoff(() => updateDoc(doc(db, 'posts', postId), data), {
    maxRetries: 2,
    baseDelayMs: 400,
    timeoutMs: 12_000,
  });
}

export async function togglePostLikeInFirestore(
  postId: string,
  userId: string,
  willLike: boolean
): Promise<void> {
  if (!canWriteFirestore() || !userId) {
    throw new Error('Please sign in again to like posts.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try again.');
  }
  await writeWithBackoff(
    () =>
      updateDoc(doc(db, 'posts', postId), {
        likedBy: willLike ? arrayUnion(userId) : arrayRemove(userId),
        updatedAt: serverTimestamp(),
      }),
    { maxRetries: 2, baseDelayMs: 400, timeoutMs: 12_000 }
  );
}

export async function togglePostBookmarkInFirestore(
  postId: string,
  userId: string,
  willBookmark: boolean
): Promise<void> {
  if (!canWriteFirestore() || !userId) {
    throw new Error('Please verify your email to save posts.');
  }
  await updateDoc(doc(db, 'posts', postId), {
    bookmarkedBy: willBookmark ? arrayUnion(userId) : arrayRemove(userId),
    updatedAt: serverTimestamp(),
  });
}

export async function recordPostViewInFirestore(postId: string, userId: string): Promise<void> {
  if (!canWriteFirestore() || !userId || !postId) return;
  const key = `${userId}__${postId}`;
  if (recordedPostViews.has(key)) return;
  recordedPostViews.add(key);
  try {
    await updateDoc(doc(db, 'posts', postId), {
      viewedBy: arrayUnion(userId),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Allow retry later only for transient errors, never loop on quota exhaustion
    if (!isNonRetryableWriteError(err)) {
      recordedPostViews.delete(key);
    }
  }
}

export async function deletePostFromFirestore(
  postId: string,
  storagePaths?: string[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to delete posts.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Connect and try deleting again.');
  }
  if (isAdminEmail(user.email)) {
    await ensureAdminTokenReady();
  }
  const postRef = doc(db, 'posts', postId);
  await writeWithBackoff(() => deleteDoc(postRef), {
    maxRetries: 2,
    baseDelayMs: 450,
    timeoutMs: 12_000,
  });
  // Confirm deletion on the server so UI never claims success when the post still exists
  const checkSnap = await getDocFromServer(postRef).catch(() => null);
  if (checkSnap && checkSnap.exists()) {
    throw new Error('Post could not be deleted from Firebase. Please retry.');
  }
  // Best-effort Storage cleanup AFTER Firestore deletion so disabled/slow Storage never blocks deleteDoc
  if (storagePaths?.length) {
    Promise.all(storagePaths.filter(Boolean).map((p) => deleteStoragePath(p))).catch(() => {});
  }
}

// ---------- Story Writes ----------

export async function syncStoryToFirestore(story: StoryItem): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || story.userId !== auth.currentUser.uid) {
    throw new Error('Please sign in again to publish stories online.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try publishing your story again.');
  }
  const mediaUrl = safeMediaField(story.src);
  if (!mediaUrl) {
    throw new Error('Story media is too large. Enable Firebase Storage or use a smaller photo.');
  }
  const createdAtMs = toIntMs(story.createdAt);
  const musicUrl = safeMediaField(story.musicUrl);
  const rawDur = Number(story.durationSec);
  const durationSec = Math.max(1, Math.min(60, Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 6));
  const rawMusicStart = Number(story.musicStartSec);
  const musicStartSec = Math.max(0, Math.min(3600, Number.isFinite(rawMusicStart) ? rawMusicStart : 0));
  const rawMusicDur = Number(story.musicDurationSec);
  const musicDurationSec = Math.max(
    1,
    Math.min(60, Number.isFinite(rawMusicDur) && rawMusicDur > 0 ? rawMusicDur : durationSec)
  );
  const ttlMs = story.mediaType === 'video' ? STORY_VIDEO_TTL_MS : STORY_TTL_MS;
  const storyRef = doc(db, 'stories', story.id);
  const payload: Record<string, unknown> = {
    id: story.id,
    userId: story.userId,
    mediaType: story.mediaType,
    mediaUrl,
    storagePath: safeStoragePath(story.storagePath),
    caption: (story.caption || '').slice(0, 240),
    seenBy: cleanStringList(story.seenBy, 500),
    likedBy: cleanStringList(story.likedBy, 500),
    durationSec,
    privacy: story.privacy || 'contacts',
    allowedUserIds: cleanStringList(story.allowedUserIds, 500),
    excludedUserIds: cleanStringList(story.excludedUserIds, 500),
    bgStyle: (story.bgStyle || '').slice(0, 120),
    musicLabel: (story.musicLabel || '').slice(0, 120),
    musicUrl,
    musicStoragePath: safeStoragePath(story.musicStoragePath),
    musicStartSec,
    musicDurationSec,
    hasMixedAudio: Boolean(story.hasMixedAudio),
    expiresAtMs: Math.round(createdAtMs + ttlMs),
    createdAtMs,
    createdAt: serverTimestamp(),
  };

  const existingWrite = inflightStoryWrites.get(story.id);
  if (existingWrite) {
    return existingWrite;
  }

  const run = (async () => {
    await writeWithBackoff(() => setDoc(storyRef, payload), {
      maxRetries: 2,
      baseDelayMs: 450,
      timeoutMs: 15_000,
    });
    const confirmSnap = await getDocFromServer(storyRef).catch(() => null);
    if (confirmSnap && !confirmSnap.exists()) {
      throw new Error('Story could not be confirmed on the server. Please retry.');
    }
  })()
    .catch((err) => {
      const code = (err as { code?: string })?.code || '';
      console.error('Story write failed:', code, err);
      throw err;
    })
    .finally(() => {
      inflightStoryWrites.delete(story.id);
    });

  inflightStoryWrites.set(story.id, run);
  return run;
}

export async function updateStoryEngagementInFirestore(
  storyId: string,
  patch: { seenBy?: string[]; likedBy?: string[] }
): Promise<void> {
  if (!canWriteFirestore()) return;
  const data: Record<string, unknown> = {};
  if (patch.seenBy !== undefined) data.seenBy = patch.seenBy.slice(0, 500);
  if (patch.likedBy !== undefined) data.likedBy = patch.likedBy.slice(0, 500);
  if (Object.keys(data).length === 0) return;
  await updateDoc(doc(db, 'stories', storyId), data);
}

export async function markStorySeenInFirestore(storyId: string, userId: string): Promise<void> {
  if (!canWriteFirestore() || !storyId || !userId) return;
  const key = `${userId}__${storyId}`;
  if (recordedStoryViews.has(key)) return;
  recordedStoryViews.add(key);
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      seenBy: arrayUnion(userId),
    });
  } catch (err) {
    if (!isNonRetryableWriteError(err)) {
      recordedStoryViews.delete(key);
    }
  }
}

export async function toggleStoryLikeInFirestore(
  storyId: string,
  userId: string,
  willLike: boolean
): Promise<void> {
  if (!canWriteFirestore() || !storyId || !userId) return;
  await updateDoc(doc(db, 'stories', storyId), {
    likedBy: willLike ? arrayUnion(userId) : arrayRemove(userId),
  });
}

export async function updateStoryCaptionInFirestore(
  storyId: string,
  caption: string
): Promise<void> {
  if (!canWriteFirestore()) {
    throw new Error('Please sign in to edit stories.');
  }
  await updateDoc(doc(db, 'stories', storyId), {
    caption: caption.slice(0, 240),
  });
}

export async function deleteStoryFromFirestore(
  storyId: string,
  storagePath?: string | null,
  musicStoragePath?: string | null
): Promise<void> {
  if (!canWriteFirestore()) {
    throw new Error('Please sign in to delete stories.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Please connect and try deleting again.');
  }
  const storyRef = doc(db, 'stories', storyId);
  await writeWithBackoff(() => deleteDoc(storyRef), {
    maxRetries: 2,
    baseDelayMs: 450,
    timeoutMs: 12_000,
  });
  const check = await getDocFromServer(storyRef).catch(() => null);
  if (check && check.exists()) {
    throw new Error('Story deletion could not be confirmed by the server.');
  }
  if (storagePath) void deleteStoragePath(storagePath);
  if (musicStoragePath) void deleteStoragePath(musicStoragePath);
}

// ---------- Message Writes ----------

export async function syncMessageToFirestore(msg: ChatMessage): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || msg.sender !== auth.currentUser.uid) {
    throw new Error('Please sign in again to send messages online.');
  }
  if (!msg.receiver || !/^[a-zA-Z0-9_-]{1,128}$/.test(msg.receiver)) {
    throw new Error('Invalid recipient account.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Check your network and tap Retry.');
  }
  const mediaUrl = safeMediaField(msg.image);
  const createdAtMs = toIntMs(msg.createdAt);
  const payload = {
    id: msg.id,
    senderId: msg.sender,
    receiverId: msg.receiver,
    text: (msg.text || '').slice(0, 1400),
    mediaUrl,
    imageExpired: Boolean(msg.imageExpired),
    storagePath: safeStoragePath(msg.storagePath),
    sticker: (msg.sticker || '').slice(0, 40),
    replyTo: (msg.replyTo || '').slice(0, 180),
    delivered: false,
    deliveredAtMs: 0,
    seen: false,
    seenAtMs: 0,
    createdAtMs,
    mediaExpiresAtMs: mediaUrl ? Math.round(createdAtMs + MEDIA_POST_TTL_MS) : 0,
    expiresAtMs: Math.round(createdAtMs + CHAT_TEXT_TTL_MS),
    createdAt: serverTimestamp(),
  };

  const existingWrite = inflightMessageWrites.get(msg.id);
  if (existingWrite) {
    return existingWrite;
  }

  const msgRef = doc(db, 'messages', msg.id);
  const run = writeWithBackoff(() => setDoc(msgRef, payload), {
    maxRetries: 2,
    baseDelayMs: 450,
    timeoutMs: 12_000,
  })
    .catch((err) => {
      const code = (err as { code?: string })?.code || '';
      console.error('Message write failed:', code, err);
      throw err;
    })
    .finally(() => {
      inflightMessageWrites.delete(msg.id);
    });

  inflightMessageWrites.set(msg.id, run);
  return run;
}

const RECEIPT_BATCH_LIMIT = 400;

/**
 * Commits delivery receipts in Firestore writeBatch chunks (<= 400 docs/batch).
 * Note: Batching improves atomicity and reduces roundtrips, though Firestore
 * still bills one document write per updated message.
 */
export async function markMessagesDeliveredBatch(messageIds: string[]): Promise<string[]> {
  if (!canWriteFirestore() || messageIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(messageIds)).filter(
    (id) => id && !lastReceiptBatchCheck.has(`d:${id}`)
  );
  if (uniqueIds.length === 0) return [];
  const now = Math.round(Date.now());
  const committed: string[] = [];

  for (let i = 0; i < uniqueIds.length; i += RECEIPT_BATCH_LIMIT) {
    const chunk = uniqueIds.slice(i, i + RECEIPT_BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      lastReceiptBatchCheck.add(`d:${id}`);
      batch.update(doc(db, 'messages', id), {
        delivered: true,
        deliveredAtMs: now,
      });
    });
    try {
      await batch.commit();
      committed.push(...chunk);
    } catch (err) {
      if (!isNonRetryableWriteError(err)) {
        chunk.forEach((id) => lastReceiptBatchCheck.delete(`d:${id}`));
      }
      throw err;
    }
  }
  return committed;
}

/**
 * Commits read receipts in Firestore writeBatch chunks (<= 400 docs/batch).
 * Marks both delivered and seen in a single write per message when unread.
 */
export async function markMessagesSeenBatch(messageIds: string[]): Promise<string[]> {
  if (!canWriteFirestore() || messageIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(messageIds)).filter(
    (id) => id && !lastReceiptBatchCheck.has(`s:${id}`)
  );
  if (uniqueIds.length === 0) return [];
  const now = Math.round(Date.now());
  const committed: string[] = [];

  for (let i = 0; i < uniqueIds.length; i += RECEIPT_BATCH_LIMIT) {
    const chunk = uniqueIds.slice(i, i + RECEIPT_BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      lastReceiptBatchCheck.add(`d:${id}`);
      lastReceiptBatchCheck.add(`s:${id}`);
      batch.update(doc(db, 'messages', id), {
        delivered: true,
        deliveredAtMs: now,
        seen: true,
        seenAtMs: now,
      });
    });
    try {
      await batch.commit();
      committed.push(...chunk);
    } catch (err) {
      if (!isNonRetryableWriteError(err)) {
        chunk.forEach((id) => {
          lastReceiptBatchCheck.delete(`d:${id}`);
          lastReceiptBatchCheck.delete(`s:${id}`);
        });
      }
      throw err;
    }
  }
  return committed;
}

export async function markMessageDeliveredInFirestore(messageId: string): Promise<void> {
  await markMessagesDeliveredBatch([messageId]).catch(() => {});
}

export async function markMessageSeenInFirestore(messageId: string): Promise<void> {
  await markMessagesSeenBatch([messageId]).catch(() => {});
}

export async function deleteMessageFromFirestore(
  messageId: string,
  storagePath?: string | null
): Promise<void> {
  if (!canWriteFirestore()) {
    throw new Error('Please verify your email to delete messages.');
  }
  if (storagePath) await deleteStoragePath(storagePath);
  await deleteDoc(doc(db, 'messages', messageId));
}

// ---------- Campus Notes ----------

export async function saveNoteInFirestore(userId: string, text: string): Promise<void> {
  if (!canWriteFirestore() || auth.currentUser?.uid !== userId) {
    throw new Error('Please verify your email to update your note.');
  }
  const trimmed = text.trim().slice(0, 100);
  const ref = doc(db, 'notes', userId);
  if (!trimmed) {
    await deleteDoc(ref).catch(() => {});
    return;
  }
  await setDoc(ref, {
    userId,
    text: trimmed,
    updatedAt: serverTimestamp(),
  });
}

// ---------- Announcements ----------

export async function createAnnouncementInFirestore(
  item: AnnouncementItem
): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await setDoc(doc(db, 'announcements', item.id), {
    id: item.id,
    title: item.title.slice(0, 120),
    body: item.body.slice(0, 1500),
    priority: item.priority,
    authorId: item.authorId,
    authorName: item.authorName.slice(0, 80),
    createdAtMs: toIntMs(item.createdAt),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteAnnouncementInFirestore(id: string): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await deleteDoc(doc(db, 'announcements', id));
}

// ---------- Verification Requests ----------

export async function submitVerificationRequestToFirestore(
  req: VerificationRequestItem
): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || req.userId !== auth.currentUser.uid) {
    throw new Error('Please sign in before requesting a badge.');
  }
  const docRef = doc(db, 'verificationRequests', req.userId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    await setDoc(docRef, {
      userId: req.userId,
      userName: req.userName.slice(0, 80),
      username: safeIdToken(req.username, 'student'),
      combination: (req.combination || '').slice(0, 60),
      reason: req.reason.slice(0, 400),
      status: 'pending',
      createdAtMs: toIntMs(req.createdAt),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (snap.data().status !== 'approved') {
    await updateDoc(docRef, {
      userName: req.userName.slice(0, 80),
      username: safeIdToken(req.username, 'student'),
      combination: (req.combination || '').slice(0, 60),
      reason: req.reason.slice(0, 400),
      status: 'pending',
      updatedAt: serverTimestamp(),
    });
  }
}

async function ensureAdminTokenReady(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isAdminEmail(user.email)) {
    throw new Error('Admin sign-in is required.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No internet connection. Connect and try again.');
  }
  if (!user.emailVerified) {
    await withTimeout(user.reload(), 8_000).catch(() => {});
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Please verify your admin email first, then tap "I Verified".');
    }
  }
  await withTimeout(user.getIdToken(true), 8_000);
}

export async function decideVerificationInFirestore(
  userId: string,
  status: 'approved' | 'rejected'
): Promise<boolean> {
  await ensureAdminTokenReady();
  const targetVerified = status === 'approved';
  const profRef = doc(db, 'publicProfiles', userId);
  const profSnap = await withTimeout(getDocFromServer(profRef), 10_000);

  if (!profSnap.exists()) {
    if (targetVerified) {
      throw new Error('This user profile is not synced in Firestore yet. Ask them to sign in once and retry.');
    }
    const reqRef = doc(db, 'verificationRequests', userId);
    const reqSnap = await getDocFromServer(reqRef).catch(() => null);
    if (reqSnap && reqSnap.exists() && reqSnap.data().status !== status) {
      await writeWithBackoff(() => updateDoc(reqRef, { status, updatedAt: serverTimestamp() }), {
        maxRetries: 2,
        timeoutMs: 10_000,
      });
    }
    return false;
  }

  // Update publicProfiles independently so a stale/malformed verificationRequests doc can never roll it back
  if (profSnap.data().verified !== targetVerified) {
    await writeWithBackoff(
      () =>
        updateDoc(profRef, {
          verified: targetVerified,
          updatedAt: serverTimestamp(),
        }),
      { maxRetries: 2, baseDelayMs: 450, timeoutMs: 12_000 }
    );
  }

  // Confirm persisted state directly from Firestore server
  const verifySnap = await withTimeout(getDocFromServer(profRef), 10_000);
  const persisted = Boolean(verifySnap.exists() && verifySnap.data().verified);
  if (persisted !== targetVerified) {
    throw new Error('Verification update was not saved on the server. Please retry.');
  }

  // Best-effort sync of the matching request document
  try {
    const reqRef = doc(db, 'verificationRequests', userId);
    const reqSnap = await getDocFromServer(reqRef);
    if (reqSnap.exists() && reqSnap.data().status !== status) {
      await updateDoc(reqRef, { status, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    console.warn('Could not sync verificationRequests status:', err);
  }

  return persisted;
}

export async function setVerifiedInFirestore(
  userId: string,
  verified: boolean
): Promise<boolean> {
  await ensureAdminTokenReady();
  const profRef = doc(db, 'publicProfiles', userId);
  const profSnap = await withTimeout(getDocFromServer(profRef), 10_000);
  if (!profSnap.exists()) {
    throw new Error('This user profile is not synced in Firestore yet. Ask them to sign in once and retry.');
  }
  const targetVerified = Boolean(verified);
  const targetReqStatus = targetVerified ? 'approved' : 'rejected';

  // Update publicProfiles independently so a stale/malformed verificationRequests doc can never roll it back
  if (profSnap.data().verified !== targetVerified) {
    await writeWithBackoff(
      () =>
        updateDoc(profRef, {
          verified: targetVerified,
          updatedAt: serverTimestamp(),
        }),
      { maxRetries: 2, baseDelayMs: 450, timeoutMs: 12_000 }
    );
  }

  // Confirm persisted state directly from Firestore server
  const verifySnap = await withTimeout(getDocFromServer(profRef), 10_000);
  const persisted = Boolean(verifySnap.exists() && verifySnap.data().verified);
  if (persisted !== targetVerified) {
    throw new Error('Verification update was not saved on the server. Please retry.');
  }

  // Best-effort sync of any existing verification request doc
  try {
    const reqRef = doc(db, 'verificationRequests', userId);
    const reqSnap = await getDocFromServer(reqRef);
    if (reqSnap.exists() && reqSnap.data().status !== targetReqStatus) {
      await updateDoc(reqRef, {
        status: targetReqStatus,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Could not sync verificationRequests status:', err);
  }

  return persisted;
}

// ---------- Admin Cascading Account Deletion ----------

export interface DeleteAccountResult {
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
  deletedProfile: boolean;
}

export async function deleteUserAccountFromFirestore(
  targetUserId: string
): Promise<DeleteAccountResult> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required to delete accounts.');
  }
  const result: DeleteAccountResult = {
    deletedPosts: 0,
    deletedStories: 0,
    deletedMessages: 0,
    deletedProfile: false,
  };

  // Delete all posts by user
  const postsSnap = await getDocs(
    query(collection(db, 'posts'), where('userId', '==', targetUserId), limit(200))
  );
  for (const d of postsSnap.docs) {
    const paths = Array.isArray(d.data().storagePaths) ? (d.data().storagePaths as string[]) : [];
    await Promise.all(paths.filter(Boolean).map((p) => deleteStoragePath(p)));
    await deleteDoc(d.ref);
    result.deletedPosts += 1;
  }

  // Delete all stories by user
  const storiesSnap = await getDocs(
    query(collection(db, 'stories'), where('userId', '==', targetUserId), limit(200))
  );
  for (const d of storiesSnap.docs) {
    const sp = d.data().storagePath ? String(d.data().storagePath) : '';
    const msp = d.data().musicStoragePath ? String(d.data().musicStoragePath) : '';
    if (sp) await deleteStoragePath(sp);
    if (msp) await deleteStoragePath(msp);
    await deleteDoc(d.ref);
    result.deletedStories += 1;
  }

  // Delete all messages sent or received by user
  const [sentSnap, recvSnap] = await Promise.all([
    getDocs(query(collection(db, 'messages'), where('senderId', '==', targetUserId), limit(300))),
    getDocs(query(collection(db, 'messages'), where('receiverId', '==', targetUserId), limit(300))),
  ]);
  const msgDocs = new Map<string, (typeof sentSnap.docs)[number]>();
  sentSnap.docs.forEach((d) => msgDocs.set(d.id, d));
  recvSnap.docs.forEach((d) => msgDocs.set(d.id, d));
  for (const d of msgDocs.values()) {
    const sp = d.data().storagePath ? String(d.data().storagePath) : '';
    if (sp) await deleteStoragePath(sp);
    await deleteDoc(d.ref);
    result.deletedMessages += 1;
  }

  // Delete follow edges involving this user
  const [fSentSnap, fRecvSnap] = await Promise.all([
    getDocs(query(collection(db, 'follows'), where('followerId', '==', targetUserId), limit(300))),
    getDocs(query(collection(db, 'follows'), where('targetId', '==', targetUserId), limit(300))),
  ]);
  for (const d of [...fSentSnap.docs, ...fRecvSnap.docs]) {
    await deleteDoc(d.ref).catch(() => {});
  }

  // Delete note, verification request, public profile, and private user metadata
  await Promise.all([
    deleteDoc(doc(db, 'notes', targetUserId)).catch(() => {}),
    deleteDoc(doc(db, 'verificationRequests', targetUserId)).catch(() => {}),
    deleteDoc(doc(db, 'users', targetUserId)).catch(() => {}),
  ]);

  try {
    await deleteDoc(doc(db, 'publicProfiles', targetUserId));
    result.deletedProfile = true;
  } catch {
    // Profile doc may already be absent
  }

  return result;
}

/**
 * Deletes any old/duplicate Lycée de Ruhango or legacy admin accounts so ONLY
 * the current admin account (kwitondaapacifique@gmail.com) represents Lycée de Ruhango.
 */
export async function cleanupDuplicateLyceeAccounts(adminUid: string): Promise<number> {
  if (!canWriteAsAdmin()) {
    return 0;
  }
  let removed = 0;
  try {
    const snap = await getDocs(query(collection(db, 'publicProfiles'), limit(200)));
    const duplicates: string[] = [];
    snap.docs.forEach((d) => {
      if (d.id === adminUid) return;
      const data = d.data();
      const uname = String(data.username || '').trim().toLowerCase();
      const name = String(data.name || '').trim().toLowerCase();
      const isOldLycee =
        d.id === 'lycee_de_ruhango' ||
        uname === 'lycee_de_ruhango' ||
        uname === 'ikirezi_admin' ||
        name === 'lycée de ruhango' ||
        name === 'lycee de ruhango' ||
        name === 'ikirezi admin';
      if (isOldLycee) {
        duplicates.push(d.id);
      }
    });

    for (const dupId of duplicates) {
      await deleteUserAccountFromFirestore(dupId);
      removed += 1;
    }

    // Also clean any orphaned legacy posts/stories under hardcoded id 'lycee_de_ruhango'
    if (adminUid !== 'lycee_de_ruhango') {
      const legacyPosts = await getDocs(
        query(collection(db, 'posts'), where('userId', '==', 'lycee_de_ruhango'), limit(50))
      );
      for (const d of legacyPosts.docs) {
        await deleteDoc(d.ref).catch(() => {});
      }
      const legacyStories = await getDocs(
        query(collection(db, 'stories'), where('userId', '==', 'lycee_de_ruhango'), limit(50))
      );
      for (const d of legacyStories.docs) {
        await deleteDoc(d.ref).catch(() => {});
      }
    }
  } catch {
    // Ignore transient errors
  }
  return removed;
}

export interface ResetAccountsResult {
  deletedAccounts: number;
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
}

/**
 * Admin-only clean reset: deletes every non-admin account profile, post, story,
 * note, verification request, and message in Firestore, keeping ONLY adminUid
 * (kwitondaapacifique@gmail.com) so everyone else can create fresh accounts.
 */
export async function deleteAllNonAdminAccounts(
  adminUid: string
): Promise<ResetAccountsResult> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  const res: ResetAccountsResult = {
    deletedAccounts: 0,
    deletedPosts: 0,
    deletedStories: 0,
    deletedMessages: 0,
  };

  // 1. Delete all non-admin publicProfiles + private user records
  const profilesSnap = await getDocs(query(collection(db, 'publicProfiles'), limit(300)));
  const nonAdminIds = new Set<string>();
  profilesSnap.docs.forEach((d) => {
    if (d.id !== adminUid) nonAdminIds.add(d.id);
  });

  const usersSnap = await getDocs(query(collection(db, 'users'), limit(300)));
  usersSnap.docs.forEach((d) => {
    if (d.id !== adminUid) nonAdminIds.add(d.id);
  });

  for (const uid of nonAdminIds) {
    const sub = await deleteUserAccountFromFirestore(uid);
    res.deletedAccounts += 1;
    res.deletedPosts += sub.deletedPosts;
    res.deletedStories += sub.deletedStories;
    res.deletedMessages += sub.deletedMessages;
  }

  // 2. Delete any orphaned posts/stories/notes/verifications not owned by adminUid
  const postsSnap = await getDocs(query(collection(db, 'posts'), limit(300)));
  for (const d of postsSnap.docs) {
    if (String(d.data().userId || '') !== adminUid) {
      await deleteDoc(d.ref).catch(() => {});
      res.deletedPosts += 1;
    }
  }
  const storiesSnap = await getDocs(query(collection(db, 'stories'), limit(300)));
  for (const d of storiesSnap.docs) {
    if (String(d.data().userId || '') !== adminUid) {
      await deleteDoc(d.ref).catch(() => {});
      res.deletedStories += 1;
    }
  }
  const notesSnap = await getDocs(query(collection(db, 'notes'), limit(300)));
  for (const d of notesSnap.docs) {
    if (d.id !== adminUid) await deleteDoc(d.ref).catch(() => {});
  }
  const verSnap = await getDocs(query(collection(db, 'verificationRequests'), limit(300)));
  for (const d of verSnap.docs) {
    if (d.id !== adminUid) await deleteDoc(d.ref).catch(() => {});
  }

  return res;
}

// ---------- Retention Policy Cleanup ----------

export interface RetentionCleanupResult {
  deletedPosts: number;
  deletedStories: number;
  deletedMessages: number;
  strippedMessageMedia: number;
}

export async function runFirestoreRetentionCleanup(): Promise<RetentionCleanupResult> {
  const result: RetentionCleanupResult = {
    deletedPosts: 0,
    deletedStories: 0,
    deletedMessages: 0,
    strippedMessageMedia: 0,
  };
  if (!canWriteAsAdmin()) {
    return result;
  }
  const now = Date.now();

  try {
    const expiredPostsQ = query(
      collection(db, 'posts'),
      where('expiresAtMs', '<=', now),
      limit(100)
    );
    const snap = await getDocs(expiredPostsQ);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.pinned) continue;
      const paths = Array.isArray(data.storagePaths) ? (data.storagePaths as string[]) : [];
      await Promise.all(paths.filter(Boolean).map((p) => deleteStoragePath(p)));
      await deleteDoc(d.ref);
      result.deletedPosts += 1;
    }
  } catch {
    // Ignore cleanup errors
  }

  try {
    const expiredStoriesQ = query(
      collection(db, 'stories'),
      where('expiresAtMs', '<=', now),
      limit(100)
    );
    const snap = await getDocs(expiredStoriesQ);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.storagePath) await deleteStoragePath(String(data.storagePath));
      if (data.musicStoragePath) await deleteStoragePath(String(data.musicStoragePath));
      await deleteDoc(d.ref);
      result.deletedStories += 1;
    }
  } catch {
    // Ignore cleanup errors
  }

  try {
    const expiredMsgsQ = query(
      collection(db, 'messages'),
      where('expiresAtMs', '<=', now),
      limit(100)
    );
    const snap = await getDocs(expiredMsgsQ);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.storagePath) await deleteStoragePath(String(data.storagePath));
      await deleteDoc(d.ref);
      result.deletedMessages += 1;
    }
  } catch {
    // Ignore cleanup errors
  }

  try {
    const expiredMediaQ = query(
      collection(db, 'messages'),
      where('mediaExpiresAtMs', '>', 0),
      where('mediaExpiresAtMs', '<=', now),
      limit(100)
    );
    const snap = await getDocs(expiredMediaQ);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.mediaUrl) {
        if (data.storagePath) await deleteStoragePath(String(data.storagePath));
        await updateDoc(d.ref, { mediaUrl: '', storagePath: '', imageExpired: true });
        result.strippedMessageMedia += 1;
      }
    }
  } catch {
    // Ignore cleanup errors
  }

  return result;
}

// ---------- App Rules & Usage Guide Media (Admin Editable) ----------

export function subscribeAppRules(
  onChange: (cfg: AppRulesConfig) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'appSettings', 'rules'),
    (snap) => {
      if (!snap.exists()) {
        onChange({ rulesText: DEFAULT_APP_RULES, updatedAtMs: 0 });
        return;
      }
      const data = snap.data();
      onChange({
        rulesText: String(data.rulesText || DEFAULT_APP_RULES),
        updatedAtMs: toIntMs(data.updatedAtMs || 0),
      });
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

export async function saveAppRulesInFirestore(rulesText: string): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await setDoc(doc(db, 'appSettings', 'rules'), {
    rulesText: rulesText.trim().slice(0, 6000),
    updatedAtMs: Math.round(Date.now()),
    updatedBy: auth.currentUser?.uid || '',
    updatedAt: serverTimestamp(),
  });
}

export function subscribeAppGuides(
  onChange: (guides: AppGuideItem[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = query(collection(db, 'appGuides'), orderBy('createdAtMs', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: AppGuideItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          title: String(data.title || 'Guide'),
          description: String(data.description || ''),
          mediaType: data.mediaType === 'video' ? 'video' : 'image',
          mediaUrl: String(data.mediaUrl || ''),
          storagePath: data.storagePath ? String(data.storagePath) : null,
          createdAt: toIntMs(data.createdAtMs),
        };
      });
      onChange(items);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

export async function createAppGuideInFirestore(item: AppGuideItem): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  const mediaUrl = safeMediaField(item.mediaUrl);
  if (!mediaUrl) {
    throw new Error('Guide media is too large. Enable Firebase Storage or pick a smaller file.');
  }
  await setDoc(doc(db, 'appGuides', item.id), {
    id: item.id,
    title: item.title.trim().slice(0, 120),
    description: item.description.trim().slice(0, 600),
    mediaType: item.mediaType,
    mediaUrl,
    storagePath: safeStoragePath(item.storagePath),
    createdAtMs: toIntMs(item.createdAt),
    createdBy: auth.currentUser?.uid || '',
    createdAt: serverTimestamp(),
  });
}

export async function deleteAppGuideFromFirestore(
  id: string,
  storagePath?: string | null
): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  if (storagePath) await deleteStoragePath(storagePath);
  await deleteDoc(doc(db, 'appGuides', id));
}

// ---------- Monetization & Payouts ----------

export async function setMonetizedInFirestore(
  userId: string,
  monetized: boolean
): Promise<boolean> {
  await ensureAdminTokenReady();
  const profRef = doc(db, 'publicProfiles', userId);
  const profSnap = await withTimeout(getDocFromServer(profRef), 10_000);
  if (!profSnap.exists()) {
    throw new Error('This user profile is not synced in Firestore yet. Ask them to sign in once and retry.');
  }
  const targetMonetized = Boolean(monetized);
  if (Boolean(profSnap.data().monetized) !== targetMonetized) {
    await writeWithBackoff(
      () =>
        updateDoc(profRef, {
          monetized: targetMonetized,
          updatedAt: serverTimestamp(),
        }),
      { maxRetries: 2, baseDelayMs: 450, timeoutMs: 12_000 }
    );
  }
  const confirmSnap = await withTimeout(getDocFromServer(profRef), 10_000);
  const persisted = Boolean(confirmSnap.exists() && confirmSnap.data().monetized);
  if (persisted !== targetMonetized) {
    throw new Error('Monetization update was not saved on the server. Please retry.');
  }
  return persisted;
}

/**
 * Admin recovery helper: creates missing publicProfiles/{uid} documents for any
 * accounts (Google or email/password) that exist in /users but failed to sync their
 * public profile earlier. Never overwrites existing profiles.
 */
export async function syncMissingPublicProfilesForAdmin(): Promise<number> {
  await ensureAdminTokenReady();
  const [usersSnap, profilesSnap] = await Promise.all([
    getDocsFromServer(query(collection(db, 'users'), limit(350))),
    getDocsFromServer(query(collection(db, 'publicProfiles'), limit(350))),
  ]);
  const existingIds = new Set(profilesSnap.docs.map((d) => d.id));
  let restored = 0;

  for (const d of usersSnap.docs) {
    if (existingIds.has(d.id)) continue;
    const data = d.data() as Record<string, unknown>;
    const rawEmail = String(data.email || '');
    const emailPrefix = rawEmail.includes('@') ? rawEmail.split('@')[0] : 'student';
    const safeName = String(data.displayName || emailPrefix || 'Student').trim().slice(0, 80) || 'Student';
    const safeUsername = safeIdToken(emailPrefix || 'student', 'student');
    const safeCombo = String(data.combination || '').slice(0, 60);
    try {
      await setDoc(doc(db, 'publicProfiles', d.id), {
        uid: d.id,
        name: safeName,
        username: safeUsername,
        bio: '',
        age: null,
        combination: safeCombo,
        avatarUrl: '',
        coverPhotoUrl: '',
        followers: [],
        following: [],
        verified: false,
        monetized: false,
        lastActiveMs: Math.round(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      restored += 1;
    } catch (err) {
      console.warn('Could not backfill publicProfile for', d.id, err);
    }
  }

  return restored;
}

export function subscribeMonetizationConfig(
  onChange: (cfg: MonetizationConfig) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'appSettings', 'monetization'),
    (snap) => {
      if (!snap.exists()) {
        onChange(DEFAULT_MONETIZATION_CONFIG);
        return;
      }
      const d = snap.data();
      onChange({
        ratePerView: Math.max(0, Number(d.ratePerView ?? DEFAULT_MONETIZATION_CONFIG.ratePerView)),
        ratePerLike: Math.max(0, Number(d.ratePerLike ?? DEFAULT_MONETIZATION_CONFIG.ratePerLike)),
        topPostBonus: Math.max(0, Number(d.topPostBonus ?? DEFAULT_MONETIZATION_CONFIG.topPostBonus)),
        currency: String(d.currency || 'RWF').slice(0, 12),
        payoutNote: String(d.payoutNote || DEFAULT_MONETIZATION_CONFIG.payoutNote).slice(0, 300),
        updatedAtMs: toIntMs(d.updatedAtMs || 0),
      });
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

export async function saveMonetizationConfigInFirestore(
  cfg: Omit<MonetizationConfig, 'updatedAtMs'>
): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await setDoc(doc(db, 'appSettings', 'monetization'), {
    ratePerView: Math.max(0, Math.round(Number(cfg.ratePerView || 0) * 100) / 100),
    ratePerLike: Math.max(0, Math.round(Number(cfg.ratePerLike || 0) * 100) / 100),
    topPostBonus: Math.max(0, Math.round(Number(cfg.topPostBonus || 0))),
    currency: (cfg.currency || 'RWF').trim().slice(0, 12) || 'RWF',
    payoutNote: (cfg.payoutNote || '').trim().slice(0, 300),
    updatedBy: auth.currentUser?.uid || '',
    updatedAtMs: Math.round(Date.now()),
    updatedAt: serverTimestamp(),
  });
}

export function subscribePayoutRecords(
  userId: string,
  isAdmin: boolean,
  onChange: (records: PayoutRecord[]) => void,
  onError?: (msg: string) => void
): Unsubscribe {
  const q = isAdmin
    ? query(collection(db, 'payoutRecords'), orderBy('createdAtMs', 'desc'), limit(200))
    : query(
        collection(db, 'payoutRecords'),
        where('userId', '==', userId),
        limit(100)
      );
  return onSnapshot(
    q,
    (snap) => {
      const items: PayoutRecord[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            userId: String(d.userId || ''),
            amount: Math.max(0, Number(d.amount || 0)),
            currency: String(d.currency || 'RWF'),
            postId: d.postId ? String(d.postId) : '',
            note: String(d.note || ''),
            createdAt: toIntMs(d.createdAtMs),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onChange(items);
    },
    (err) => onError?.(formatFirestoreWriteError(err))
  );
}

export async function createPayoutRecordInFirestore(record: PayoutRecord): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await setDoc(doc(db, 'payoutRecords', record.id), {
    id: record.id,
    userId: record.userId,
    amount: Math.max(1, Math.round(record.amount)),
    currency: (record.currency || 'RWF').trim().slice(0, 12) || 'RWF',
    postId: (record.postId || '').slice(0, 128),
    note: (record.note || '').trim().slice(0, 240),
    createdAtMs: toIntMs(record.createdAt),
    createdBy: auth.currentUser?.uid || '',
    createdAt: serverTimestamp(),
  });
}

export async function deletePayoutRecordInFirestore(payoutId: string): Promise<void> {
  if (!canWriteAsAdmin()) {
    throw new Error('Admin sign-in with verified email is required.');
  }
  await deleteDoc(doc(db, 'payoutRecords', payoutId));
}

