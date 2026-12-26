import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadString,
} from 'firebase/storage';
import { auth, db, isAdminEmail, storage } from './firebase';
import type {
  AnnouncementItem,
  ChatMessage,
  PostItem,
  StoryItem,
  UserProfile,
  VerificationRequestItem,
} from '../types';

export const MEDIA_POST_TTL_MS = 10 * 24 * 60 * 60 * 1000; // 10 days for user media & posts
export const CHAT_TEXT_TTL_MS = 20 * 24 * 60 * 60 * 1000; // 20 days for text chat messages
export const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for stories

function canWriteFirestore(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

function safeUrl(val?: string | null): string {
  if (!val) return '';
  if (val.startsWith('https://') || val.startsWith('http://') || val.startsWith('/')) {
    return val.slice(0, 1200);
  }
  return '';
}

function safeStoragePath(val?: string | null): string {
  if (!val) return '';
  return val.slice(0, 400);
}

export async function uploadDataUrlToStorage(
  path: string,
  dataUrl: string
): Promise<{ url: string; storagePath: string } | null> {
  if (!canWriteFirestore() || !dataUrl.startsWith('data:')) return null;
  try {
    const fileRef = storageRef(storage, path);
    await uploadString(fileRef, dataUrl, 'data_url');
    const url = await getDownloadURL(fileRef);
    return { url, storagePath: path };
  } catch {
    return null;
  }
}

export async function deleteStoragePath(path?: string | null): Promise<void> {
  if (!path || !canWriteFirestore()) return;
  try {
    await deleteObject(storageRef(storage, path));
  } catch {
    // Ignore missing object or Storage permission errors
  }
}

export async function syncPublicProfileToFirestore(user: UserProfile): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || fbUser.uid !== user.id) return;
  const docRef = doc(db, 'publicProfiles', user.id);
  const avatarUrl = safeUrl(user.avatar);
  const coverPhotoUrl = safeUrl(user.coverPhoto);
  const safeName = (user.name || 'Student').slice(0, 80);
  const safeUsername = (user.username || 'student')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 40);
  const safeBio = (user.bio || '').slice(0, 240);
  const safeCombo = (user.combination || '').slice(0, 60);
  const safeAge =
    typeof user.age === 'number' && Number.isInteger(user.age) && user.age >= 10 && user.age <= 99
      ? user.age
      : null;

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        uid: user.id,
        name: safeName,
        username: safeUsername,
        bio: safeBio,
        age: safeAge,
        combination: safeCombo,
        avatarUrl,
        coverPhotoUrl,
        verified: isAdminEmail(fbUser.email),
        lastActiveMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        name: safeName,
        username: safeUsername,
        bio: safeBio,
        age: safeAge,
        combination: safeCombo,
        avatarUrl,
        coverPhotoUrl,
        lastActiveMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Best-effort sync; UI continues smoothly from local cache
  }
}

export async function syncPostToFirestore(post: PostItem): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || post.userId !== auth.currentUser.uid) return;
  const mediaUrls = post.media
    .map((m) => safeUrl(m.src))
    .filter(Boolean)
    .slice(0, 6);
  const storagePaths = post.media
    .map((m) => safeStoragePath(m.storagePath))
    .filter(Boolean)
    .slice(0, 6);
  const hasImg = post.media.some((m) => m.type === 'image');
  const hasVid = post.media.some((m) => m.type === 'video');
  const mediaType: 'image' | 'video' | 'mixed' | 'none' =
    hasImg && hasVid ? 'mixed' : hasVid ? 'video' : hasImg ? 'image' : 'none';

  try {
    await setDoc(doc(db, 'posts', post.id), {
      id: post.id,
      userId: post.userId,
      location: (post.location || '').slice(0, 80),
      caption: (post.caption || '').slice(0, 1200),
      mediaUrls,
      storagePaths,
      mediaType,
      pinned: Boolean(post.pinned),
      expiresAtMs: post.createdAt + MEDIA_POST_TTL_MS,
      createdAtMs: post.createdAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort mirror
  }
}

export async function deletePostFromFirestore(
  postId: string,
  storagePaths?: string[]
): Promise<void> {
  if (!canWriteFirestore()) return;
  if (storagePaths?.length) {
    await Promise.all(storagePaths.map((p) => deleteStoragePath(p)));
  }
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch {
    // Ignore if post only existed locally
  }
}

export async function syncStoryToFirestore(story: StoryItem): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || story.userId !== auth.currentUser.uid) return;
  try {
    await setDoc(doc(db, 'stories', story.id), {
      id: story.id,
      userId: story.userId,
      mediaType: story.mediaType,
      mediaUrl: safeUrl(story.src),
      storagePath: safeStoragePath(story.storagePath),
      caption: (story.caption || '').slice(0, 240),
      expiresAtMs: story.createdAt + STORY_TTL_MS,
      createdAtMs: story.createdAt,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Best-effort mirror
  }
}

export async function deleteStoryFromFirestore(
  storyId: string,
  storagePath?: string | null
): Promise<void> {
  if (!canWriteFirestore()) return;
  if (storagePath) {
    await deleteStoragePath(storagePath);
  }
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch {
    // Ignore if story only existed locally
  }
}

export async function syncMessageToFirestore(msg: ChatMessage): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || msg.sender !== auth.currentUser.uid) return;
  try {
    await setDoc(doc(db, 'messages', msg.id), {
      id: msg.id,
      senderId: msg.sender,
      receiverId: msg.receiver,
      text: (msg.text || '').slice(0, 1500),
      mediaUrl: safeUrl(msg.image),
      storagePath: safeStoragePath(msg.storagePath),
      sticker: (msg.sticker || '').slice(0, 40),
      createdAtMs: msg.createdAt,
      mediaExpiresAtMs: msg.image ? msg.createdAt + MEDIA_POST_TTL_MS : 0,
      expiresAtMs: msg.createdAt + CHAT_TEXT_TTL_MS,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Best-effort mirror
  }
}

export async function deleteMessageFromFirestore(
  messageId: string,
  storagePath?: string | null
): Promise<void> {
  if (!canWriteFirestore()) return;
  if (storagePath) {
    await deleteStoragePath(storagePath);
  }
  try {
    await deleteDoc(doc(db, 'messages', messageId));
  } catch {
    // Ignore if local only
  }
}

export async function fetchAnnouncementsFromFirestore(): Promise<AnnouncementItem[]> {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'announcements'),
      where('priority', 'in', ['info', 'urgent']),
      orderBy('createdAtMs', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || ''),
        body: String(data.body || ''),
        priority: data.priority === 'urgent' ? 'urgent' : 'info',
        authorId: String(data.authorId || ''),
        authorName: String(data.authorName || 'Lycée de Ruhango'),
        createdAt: Number(data.createdAtMs || Date.now()),
      };
    });
  } catch {
    return [];
  }
}

export async function createAnnouncementInFirestore(
  item: AnnouncementItem
): Promise<void> {
  if (!canWriteFirestore() || !isAdminEmail(auth.currentUser?.email)) return;
  try {
    await setDoc(doc(db, 'announcements', item.id), {
      id: item.id,
      title: item.title.slice(0, 120),
      body: item.body.slice(0, 1500),
      priority: item.priority,
      authorId: item.authorId,
      authorName: item.authorName.slice(0, 80),
      createdAtMs: item.createdAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort sync
  }
}

export async function deleteAnnouncementInFirestore(id: string): Promise<void> {
  if (!canWriteFirestore() || !isAdminEmail(auth.currentUser?.email)) return;
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch {
    // Best-effort
  }
}

export async function submitVerificationRequestToFirestore(
  req: VerificationRequestItem
): Promise<void> {
  if (!canWriteFirestore() || !auth.currentUser || req.userId !== auth.currentUser.uid) return;
  const docRef = doc(db, 'verificationRequests', req.userId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        userId: req.userId,
        userName: req.userName.slice(0, 80),
        username: req.username.slice(0, 40),
        combination: (req.combination || '').slice(0, 60),
        reason: req.reason.slice(0, 400),
        status: 'pending',
        createdAtMs: req.createdAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().status !== 'approved') {
      await updateDoc(docRef, {
        userName: req.userName.slice(0, 80),
        username: req.username.slice(0, 40),
        combination: (req.combination || '').slice(0, 60),
        reason: req.reason.slice(0, 400),
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Best-effort
  }
}

export async function decideVerificationInFirestore(
  userId: string,
  status: 'approved' | 'rejected'
): Promise<void> {
  if (!canWriteFirestore() || !isAdminEmail(auth.currentUser?.email)) return;
  try {
    const reqRef = doc(db, 'verificationRequests', userId);
    const reqSnap = await getDoc(reqRef);
    if (reqSnap.exists()) {
      await updateDoc(reqRef, { status, updatedAt: serverTimestamp() });
    }
  } catch {
    // Ignore if request doc only exists locally
  }
  try {
    const profRef = doc(db, 'publicProfiles', userId);
    const profSnap = await getDoc(profRef);
    if (profSnap.exists()) {
      await updateDoc(profRef, {
        verified: status === 'approved',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Ignore if profile doc only exists locally
  }
}

export async function setVerifiedInFirestore(
  userId: string,
  verified: boolean
): Promise<void> {
  if (!canWriteFirestore() || !isAdminEmail(auth.currentUser?.email)) return;
  try {
    const profRef = doc(db, 'publicProfiles', userId);
    const profSnap = await getDoc(profRef);
    if (profSnap.exists()) {
      await updateDoc(profRef, {
        verified,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Best-effort
  }
}

export async function fetchVerificationRequestsFromFirestore(): Promise<VerificationRequestItem[]> {
  if (!auth.currentUser) return [];
  try {
    const isAdmin = isAdminEmail(auth.currentUser.email) && auth.currentUser.emailVerified;
    const q = isAdmin
      ? query(collection(db, 'verificationRequests'), limit(100))
      : query(
          collection(db, 'verificationRequests'),
          where('userId', '==', auth.currentUser.uid),
          limit(5)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        userId: String(data.userId || d.id),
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
        createdAt: Number(data.createdAtMs || Date.now()),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchPublicProfilesFromFirestore(): Promise<Partial<UserProfile>[]> {
  if (!auth.currentUser) return [];
  try {
    const q = query(collection(db, 'publicProfiles'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.uid || d.id),
        name: String(data.name || 'Student'),
        username: String(data.username || 'student'),
        bio: String(data.bio || ''),
        age: typeof data.age === 'number' ? data.age : null,
        combination: String(data.combination || ''),
        avatar: String(data.avatarUrl || ''),
        coverPhoto: data.coverPhotoUrl ? String(data.coverPhotoUrl) : null,
        verified: Boolean(data.verified),
        lastActive: Number(data.lastActiveMs || Date.now()),
      };
    });
  } catch {
    return [];
  }
}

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
  if (!canWriteFirestore() || !isAdminEmail(auth.currentUser?.email)) {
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
      await Promise.all(paths.map((p) => deleteStoragePath(p)));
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
        await updateDoc(d.ref, { mediaUrl: '', storagePath: '' });
        result.strippedMessageMedia += 1;
      }
    }
  } catch {
    // Ignore cleanup errors
  }

  return result;
}
