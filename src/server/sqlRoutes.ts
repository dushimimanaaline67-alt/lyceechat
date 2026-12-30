import { Router, type Response } from 'express';
import { and, desc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import { sqlDb } from '../db/index.ts';
import {
  announcements,
  appConfig,
  appGuides,
  conversationCursors,
  follows,
  messages,
  notes,
  payoutRecords,
  posts,
  stories,
  users,
  verificationRequests,
} from '../db/schema.ts';
import {
  isAdminDecodedToken,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import type {
  AnnouncementItem,
  AppGuideItem,
  ChatMessage,
  PayoutRecord,
  PostAudio,
  PostComment,
  PostItem,
  PostPoll,
  StoryItem,
  StoryPrivacy,
  UserProfile,
  VerificationRequestItem,
} from '../types.ts';

const MEDIA_POST_TTL_MS = 10 * 24 * 60 * 60 * 1000;
const CHAT_TEXT_TTL_MS = 20 * 24 * 60 * 60 * 1000;
const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const STORY_VIDEO_TTL_MS = 12 * 60 * 60 * 1000;

const DEFAULT_APP_RULES = `Ikirezi App Rules & Terms of Use (Lycée de Ruhango)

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

const DEFAULT_MONETIZATION_CONFIG = {
  ratePerView: 2,
  ratePerLike: 10,
  topPostBonus: 1000,
  currency: 'RWF',
  payoutNote: 'Payments are reviewed and sent by Lycée de Ruhango Admin via Mobile Money.',
  updatedAtMs: 0,
};

function handleSqlError(res: Response, err: unknown, fallback: string): void {
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanMedia(val: unknown, maxChars = 15_000_000): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.slice(0, 2000);
  }
  if (
    (trimmed.startsWith('data:image/') ||
      trimmed.startsWith('data:video/') ||
      trimmed.startsWith('data:audio/')) &&
    trimmed.length <= maxChars
  ) {
    return trimmed;
  }
  return '';
}

function cleanStringList(val: unknown, maxItems = 500): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    const s = cleanStr(String(item ?? ''), 128);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanReactions(val: unknown): Record<string, string[]> {
  if (!val || typeof val !== 'object') return {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    const key = cleanStr(k, 16);
    if (!key) continue;
    const list = cleanStringList(v, 500);
    if (list.length) out[key] = list;
  }
  return out;
}

function cleanComments(val: unknown): PostComment[] {
  if (!Array.isArray(val)) return [];
  return val.slice(-300).map((raw, idx) => {
    const c = (raw || {}) as Record<string, unknown>;
    const rawAvatar = typeof c.userAvatar === 'string' ? c.userAvatar : '';
    const safeAvatar =
      rawAvatar.startsWith('data:') ? '' : cleanMedia(rawAvatar, 2000);
    return {
      id: cleanStr(c.id, 128) || `c_${Date.now()}_${idx}`,
      userId: cleanStr(c.userId, 128),
      userName: cleanStr(c.userName, 80) || 'Student',
      userAvatar: safeAvatar,
      text: cleanStr(c.text, 800),
      sticker: c.sticker ? cleanStr(c.sticker, 64) : null,
      createdAt: Number(c.createdAt) || Date.now(),
    };
  });
}

function cleanPoll(val: unknown): PostPoll | null {
  if (!val || typeof val !== 'object') return null;
  const p = val as Record<string, unknown>;
  const question = cleanStr(p.question, 160);
  if (!question || !Array.isArray(p.options)) return null;
  const options = p.options
    .slice(0, 4)
    .map((o) => {
      const rec = (o || {}) as Record<string, unknown>;
      return {
        text: cleanStr(rec.text, 80),
        votes: Math.max(0, Math.round(Number(rec.votes) || 0)),
      };
    })
    .filter((o) => o.text.length > 0);
  if (options.length < 2) return null;
  const votedBy: Record<string, number> = {};
  if (p.votedBy && typeof p.votedBy === 'object') {
    for (const [k, v] of Object.entries(p.votedBy as Record<string, unknown>)) {
      const idx = Math.round(Number(v));
      if (Number.isFinite(idx) && idx >= 0 && idx < options.length) {
        votedBy[cleanStr(k, 128)] = idx;
      }
    }
  }
  return { question, options, votedBy };
}

function getPairId(a: string, b: string): string {
  return [a, b].sort().join('__');
}

function mapUserRow(r: typeof users.$inferSelect): UserProfile {
  return {
    id: r.uid,
    name: r.name,
    username: r.username,
    verified: Boolean(r.verified),
    monetized: Boolean(r.monetized),
    avatar: r.avatarUrl || '',
    coverPhoto: r.coverPhotoUrl || null,
    bio: r.bio || '',
    age: r.age ?? null,
    combination: r.combination || '',
    followers: [],
    following: [],
    lastActive: Number(r.lastActiveMs || 0),
    provider: (r.provider === 'google' || r.provider === 'google_local'
      ? r.provider
      : 'password') as UserProfile['provider'],
    email: r.email || undefined,
  };
}

function mapPostRow(r: typeof posts.$inferSelect): PostItem {
  const urls = Array.isArray(r.mediaUrls) ? r.mediaUrls : [];
  const types = Array.isArray(r.mediaTypes) ? r.mediaTypes : [];
  const paths = Array.isArray(r.storagePaths) ? r.storagePaths : [];
  const media = urls
    .map((src, i) => ({
      type: (types[i] === 'video' ? 'video' : 'image') as 'image' | 'video',
      src: String(src || ''),
      storagePath: paths[i] ? String(paths[i]) : null,
    }))
    .filter((m) => Boolean(m.src));

  const audio: PostAudio | null = r.audioUrl
    ? {
        src: r.audioUrl,
        label: r.audioLabel || 'Audio clip',
        startSec: Number(r.audioStartSec || 0),
        durationSec: Number(r.audioDurationSec || 20),
        storagePath: r.audioStoragePath || null,
      }
    : null;

  return {
    id: r.id,
    userId: r.userId,
    location: r.location || 'Ruhango, Rwanda',
    media,
    audio,
    poll: r.poll || null,
    reactions: r.reactions || {},
    reposts: Number(r.reposts || 0),
    repostedBy: Array.isArray(r.repostedBy) ? r.repostedBy : [],
    repostedFrom: r.repostedFrom || null,
    pinned: Boolean(r.pinned),
    caption: r.caption || '',
    likedBy: Array.isArray(r.likedBy) ? r.likedBy : [],
    viewedBy: Array.isArray(r.viewedBy) ? r.viewedBy : [],
    bookmarkedBy: Array.isArray(r.bookmarkedBy) ? r.bookmarkedBy : [],
    createdAt: Number(r.createdAtMs || Date.now()),
    comments: Array.isArray(r.comments) ? r.comments : [],
  };
}

function mapStoryRow(r: typeof stories.$inferSelect): StoryItem {
  const createdAt = Number(r.createdAtMs || Date.now());
  return {
    id: r.id,
    userId: r.userId,
    mediaType: r.mediaType === 'video' ? 'video' : 'image',
    src: r.mediaUrl,
    storagePath: r.storagePath || null,
    caption: r.caption || '',
    createdAt,
    seenBy: Array.isArray(r.seenBy) ? r.seenBy : [],
    likedBy: Array.isArray(r.likedBy) ? r.likedBy : [],
    durationSec: Number(r.durationSec || 6),
    privacy: (r.privacy === 'except' || r.privacy === 'only'
      ? r.privacy
      : 'contacts') as StoryPrivacy,
    allowedUserIds: Array.isArray(r.allowedUserIds) ? r.allowedUserIds : [],
    excludedUserIds: Array.isArray(r.excludedUserIds) ? r.excludedUserIds : [],
    bgStyle: r.bgStyle || '',
    musicLabel: r.musicLabel || '',
    musicUrl: r.musicUrl || '',
    musicStoragePath: r.musicStoragePath || null,
    musicStartSec: Number(r.musicStartSec || 0),
    musicDurationSec: Number(r.musicDurationSec || 15),
    hasMixedAudio: Boolean(r.hasMixedAudio),
  };
}

function mapMessageRow(r: typeof messages.$inferSelect): ChatMessage {
  const createdAt = Number(r.createdAtMs || Date.now());
  return {
    id: r.id,
    sender: r.senderId,
    receiver: r.receiverId,
    text: r.text || '',
    image: r.mediaUrl || null,
    imageExpired: Boolean(r.imageExpired),
    storagePath: r.storagePath || null,
    sticker: r.sticker || null,
    replyTo: r.replyTo || null,
    time: new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt,
    delivered: Boolean(r.delivered),
    deliveredAtMs: r.deliveredAtMs ? Number(r.deliveredAtMs) : undefined,
    seen: Boolean(r.seen),
    seenAtMs: r.seenAtMs ? Number(r.seenAtMs) : undefined,
    deliveryPending: false,
    deliveryFailed: false,
  };
}

async function ensureUserRow(
  uid: string,
  email = '',
  name = '',
  username = '',
  combination = '',
  provider = 'password'
): Promise<void> {
  const fallbackName = cleanStr(name, 80) || (email ? email.split('@')[0] : 'Student');
  const baseUser = cleanStr(username, 32)
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '') || fallbackName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) || 'student';

  await sqlDb
    .insert(users)
    .values({
      uid,
      email: cleanStr(email, 160).toLowerCase(),
      name: fallbackName,
      username: baseUser,
      combination: cleanStr(combination, 60),
      provider: provider === 'google' || provider === 'google_local' ? provider : 'password',
      lastActiveMs: Date.now(),
    })
    .onConflictDoNothing({ target: users.uid });
}

export function createSqlRouter(): Router {
  const router = Router();

  // Require valid Firebase ID token for every /api/sql endpoint
  router.use(requireAuth);

  // ---------- USERS & PROFILES ----------

  router.get('/profiles', async (_req: AuthenticatedRequest, res) => {
    try {
      const rows = await sqlDb.select().from(users).limit(500);
      res.json({ profiles: rows.map(mapUserRow) });
    } catch (err) {
      handleSqlError(res, err, 'Could not load profiles.');
    }
  });

  router.post('/profiles/ensure', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = (req.body || {}) as Partial<UserProfile>;
      const name = cleanStr(body.name, 80) || req.user!.name || (req.user!.email?.split('@')[0] ?? 'Student');
      const username =
        cleanStr(body.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '') ||
        name.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) ||
        'student';
      const email = cleanStr(req.user!.email || body.email, 160).toLowerCase();
      const avatar = cleanMedia(body.avatar, 3_000_000);
      const coverPhoto = body.coverPhoto ? cleanMedia(body.coverPhoto, 3_000_000) : null;
      const bio = cleanStr(body.bio, 300);
      const combination = cleanStr(body.combination, 60);
      const age = body.age !== undefined && body.age !== null && Number.isFinite(Number(body.age))
        ? Math.max(10, Math.min(99, Math.round(Number(body.age))))
        : null;
      const provider =
        body.provider === 'google' || body.provider === 'google_local'
          ? body.provider
          : req.user!.firebase?.sign_in_provider === 'google.com'
            ? 'google'
            : 'password';

      const existing = await sqlDb.select().from(users).where(eq(users.uid, uid)).limit(1);
      if (existing.length === 0) {
        const [inserted] = await sqlDb
          .insert(users)
          .values({
            uid,
            email,
            name,
            username,
            bio,
            age,
            combination,
            avatarUrl: avatar,
            coverPhotoUrl: coverPhoto,
            verified: false,
            monetized: false,
            provider,
            lastActiveMs: Date.now(),
          })
          .returning();
        res.json({ profile: mapUserRow(inserted) });
        return;
      }

      const current = existing[0];
      const patch: Partial<typeof users.$inferInsert> = {};
      if (!current.email && email) patch.email = email;
      if (!current.avatarUrl && avatar) patch.avatarUrl = avatar;
      if (!current.combination && combination) patch.combination = combination;
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = new Date();
        const [updated] = await sqlDb
          .update(users)
          .set(patch)
          .where(eq(users.uid, uid))
          .returning();
        res.json({ profile: mapUserRow(updated) });
        return;
      }
      res.json({ profile: mapUserRow(current) });
    } catch (err) {
      handleSqlError(res, err, 'Could not initialize user profile.');
    }
  });

  router.put('/profiles/me', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = (req.body || {}) as Partial<UserProfile>;
      await ensureUserRow(uid, req.user!.email || '', body.name || req.user!.name || '', body.username || '', body.combination || '');

      const patch: Partial<typeof users.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.name !== undefined) {
        const n = cleanStr(body.name, 80);
        if (n) patch.name = n;
      }
      if (body.username !== undefined) {
        const u = cleanStr(body.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (u) patch.username = u;
      }
      if (body.bio !== undefined) patch.bio = cleanStr(body.bio, 300);
      if (body.combination !== undefined) patch.combination = cleanStr(body.combination, 60);
      if (body.age !== undefined) {
        patch.age =
          body.age === null || !Number.isFinite(Number(body.age))
            ? null
            : Math.max(10, Math.min(99, Math.round(Number(body.age))));
      }
      if (body.avatar !== undefined) {
        patch.avatarUrl = body.avatar ? cleanMedia(body.avatar, 3_000_000) : '';
      }
      if (body.coverPhoto !== undefined) {
        patch.coverPhotoUrl = body.coverPhoto ? cleanMedia(body.coverPhoto, 3_000_000) : null;
      }
      if (body.lastActive !== undefined && Number.isFinite(Number(body.lastActive))) {
        patch.lastActiveMs = Math.round(Number(body.lastActive));
      }

      const [updated] = await sqlDb
        .update(users)
        .set(patch)
        .where(eq(users.uid, uid))
        .returning();
      res.json({ profile: mapUserRow(updated) });
    } catch (err) {
      handleSqlError(res, err, 'Could not update profile.');
    }
  });

  router.post('/profiles/me/active', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');
      await sqlDb
        .update(users)
        .set({ lastActiveMs: Date.now() })
        .where(eq(users.uid, uid));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not update active status.');
    }
  });

  // ---------- FOLLOWS ----------

  router.get('/follows', async (_req: AuthenticatedRequest, res) => {
    try {
      const rows = await sqlDb.select().from(follows).limit(2000);
      res.json({
        follows: rows.map((r) => ({
          id: r.id,
          followerId: r.followerId,
          targetId: r.targetId,
        })),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load follow edges.');
    }
  });

  router.post('/follows', async (req: AuthenticatedRequest, res) => {
    try {
      const followerId = req.user!.uid;
      const targetId = cleanStr(req.body?.targetId, 128);
      const willFollow = Boolean(req.body?.willFollow);
      if (!targetId || targetId === followerId) {
        res.status(400).json({ error: 'Invalid follow target.' });
        return;
      }
      const id = `${followerId}__${targetId}`;
      if (willFollow) {
        await ensureUserRow(followerId, req.user!.email || '', req.user!.name || '');
        const [target] = await sqlDb.select().from(users).where(eq(users.uid, targetId)).limit(1);
        if (!target) {
          res.status(404).json({ error: 'Account not found.' });
          return;
        }
        await sqlDb
          .insert(follows)
          .values({ id, followerId, targetId })
          .onConflictDoNothing({ target: follows.id });
      } else {
        await sqlDb
          .delete(follows)
          .where(and(eq(follows.followerId, followerId), eq(follows.targetId, targetId)));
      }
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not update follow status.');
    }
  });

  // ---------- POSTS ----------

  router.get('/posts', async (_req: AuthenticatedRequest, res) => {
    try {
      const now = Date.now();
      const rows = await sqlDb
        .select()
        .from(posts)
        .orderBy(desc(posts.createdAtMs))
        .limit(150);
      const mapped = rows
        .map(mapPostRow)
        .filter((p) => p.pinned || now - p.createdAt < MEDIA_POST_TTL_MS);
      res.json({ posts: mapped });
    } catch (err) {
      handleSqlError(res, err, 'Could not load posts.');
    }
  });

  router.post('/posts', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = (req.body || {}) as PostItem;
      if (!body.id) {
        res.status(400).json({ error: 'Post id is required.' });
        return;
      }
      await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');

      const mediaItems = Array.isArray(body.media) ? body.media.slice(0, 6) : [];
      const mediaUrls: string[] = [];
      const mediaTypes: string[] = [];
      const storagePaths: string[] = [];
      for (const m of mediaItems) {
        const clean = cleanMedia(m?.src, 15_000_000);
        if (!clean) continue;
        mediaUrls.push(clean);
        mediaTypes.push(m?.type === 'video' ? 'video' : 'image');
        storagePaths.push(cleanStr(m?.storagePath, 400));
      }
      if (mediaUrls.length === 0) {
        res.status(400).json({ error: 'Please include at least one valid photo or video.' });
        return;
      }

      const audioUrl = body.audio?.src ? cleanMedia(body.audio.src, 10_000_000) : '';
      const createdAtMs = Number(body.createdAt) || Date.now();
      const expiresAtMs = body.pinned ? null : createdAtMs + MEDIA_POST_TTL_MS;

      const [saved] = await sqlDb
        .insert(posts)
        .values({
          id: cleanStr(body.id, 128),
          userId: uid,
          location: cleanStr(body.location, 100) || 'Ruhango, Rwanda',
          caption: cleanStr(body.caption, 2000),
          mediaUrls,
          mediaTypes,
          storagePaths,
          audioUrl,
          audioLabel: audioUrl ? cleanStr(body.audio?.label, 120) : '',
          audioStartSec: audioUrl ? Math.max(0, Math.round(Number(body.audio?.startSec || 0))) : 0,
          audioDurationSec: audioUrl ? Math.min(60, Math.max(1, Math.round(Number(body.audio?.durationSec || 20)))) : 20,
          audioStoragePath: audioUrl ? cleanStr(body.audio?.storagePath, 400) : '',
          poll: cleanPoll(body.poll),
          reactions: cleanReactions(body.reactions),
          reposts: Math.max(0, Math.round(Number(body.reposts || 0))),
          repostedBy: cleanStringList(body.repostedBy, 500),
          repostedFrom: body.repostedFrom
            ? {
                userId: cleanStr(body.repostedFrom.userId, 128),
                username: cleanStr(body.repostedFrom.username, 64),
              }
            : null,
          likedBy: cleanStringList(body.likedBy, 500),
          viewedBy: cleanStringList(body.viewedBy, 1000),
          bookmarkedBy: cleanStringList(body.bookmarkedBy, 500),
          comments: cleanComments(body.comments),
          pinned: Boolean(body.pinned),
          createdAtMs,
          expiresAtMs,
        })
        .onConflictDoNothing({ target: posts.id })
        .returning();

      if (!saved) {
        const [existing] = await sqlDb.select().from(posts).where(eq(posts.id, body.id)).limit(1);
        res.status(200).json({ post: existing ? mapPostRow(existing) : null });
        return;
      }
      res.status(201).json({ post: mapPostRow(saved) });
    } catch (err) {
      handleSqlError(res, err, 'Could not publish post.');
    }
  });

  router.patch('/posts/:postId/owner', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const postId = cleanStr(req.params.postId, 128);
      const [existing] = await sqlDb.select().from(posts).where(eq(posts.id, postId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      if (existing.userId !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only edit your own posts.' });
        return;
      }
      const patch: Partial<typeof posts.$inferInsert> = { updatedAt: new Date() };
      if (req.body?.caption !== undefined) patch.caption = cleanStr(req.body.caption, 2000);
      if (req.body?.location !== undefined) patch.location = cleanStr(req.body.location, 100);
      if (req.body?.pinned !== undefined) {
        patch.pinned = Boolean(req.body.pinned);
        patch.expiresAtMs = patch.pinned ? null : Number(existing.createdAtMs) + MEDIA_POST_TTL_MS;
      }
      if (req.body?.audio !== undefined) {
        const audioUrl = req.body.audio?.src ? cleanMedia(req.body.audio.src, 10_000_000) : '';
        patch.audioUrl = audioUrl;
        patch.audioLabel = audioUrl ? cleanStr(req.body.audio?.label, 120) : '';
        patch.audioStartSec = audioUrl ? Math.max(0, Math.round(Number(req.body.audio?.startSec || 0))) : 0;
        patch.audioDurationSec = audioUrl ? Math.min(60, Math.max(1, Math.round(Number(req.body.audio?.durationSec || 20)))) : 20;
      }
      const [updated] = await sqlDb.update(posts).set(patch).where(eq(posts.id, postId)).returning();
      res.json({ post: mapPostRow(updated) });
    } catch (err) {
      handleSqlError(res, err, 'Could not update post.');
    }
  });

  router.patch('/posts/:postId/engagement', async (req: AuthenticatedRequest, res) => {
    try {
      const postId = cleanStr(req.params.postId, 128);
      const body = (req.body || {}) as Record<string, unknown>;
      const updated = await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(posts).where(eq(posts.id, postId)).limit(1);
        if (!existing) return null;
        const patch: Partial<typeof posts.$inferInsert> = { updatedAt: new Date() };
        if (body.likedBy !== undefined) patch.likedBy = cleanStringList(body.likedBy, 500);
        if (body.viewedBy !== undefined) patch.viewedBy = cleanStringList(body.viewedBy, 1000);
        if (body.repostedBy !== undefined) patch.repostedBy = cleanStringList(body.repostedBy, 500);
        if (body.bookmarkedBy !== undefined) patch.bookmarkedBy = cleanStringList(body.bookmarkedBy, 500);
        if (body.reactions !== undefined) patch.reactions = cleanReactions(body.reactions);
        if (body.comments !== undefined) patch.comments = cleanComments(body.comments);
        if (body.poll !== undefined) patch.poll = cleanPoll(body.poll);
        if (body.reposts !== undefined) patch.reposts = Math.max(0, Math.round(Number(body.reposts || 0)));
        const [row] = await tx.update(posts).set(patch).where(eq(posts.id, postId)).returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      res.json({ post: mapPostRow(updated) });
    } catch (err) {
      handleSqlError(res, err, 'Could not save post engagement.');
    }
  });

  router.post('/posts/:postId/like', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      const willLike = Boolean(req.body?.willLike);
      const updated = await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(posts).where(eq(posts.id, postId)).limit(1);
        if (!existing) return null;
        const list = new Set(Array.isArray(existing.likedBy) ? existing.likedBy : []);
        if (willLike) list.add(uid);
        else list.delete(uid);
        const [row] = await tx
          .update(posts)
          .set({ likedBy: Array.from(list), updatedAt: new Date() })
          .where(eq(posts.id, postId))
          .returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      res.json({ post: mapPostRow(updated) });
    } catch (err) {
      handleSqlError(res, err, 'Could not update like.');
    }
  });

  router.post('/posts/:postId/bookmark', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      const willBookmark = Boolean(req.body?.willBookmark);
      const updated = await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(posts).where(eq(posts.id, postId)).limit(1);
        if (!existing) return null;
        const list = new Set(Array.isArray(existing.bookmarkedBy) ? existing.bookmarkedBy : []);
        if (willBookmark) list.add(uid);
        else list.delete(uid);
        const [row] = await tx
          .update(posts)
          .set({ bookmarkedBy: Array.from(list), updatedAt: new Date() })
          .where(eq(posts.id, postId))
          .returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      res.json({ post: mapPostRow(updated) });
    } catch (err) {
      handleSqlError(res, err, 'Could not update bookmark.');
    }
  });

  router.post('/posts/:postId/view', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(posts).where(eq(posts.id, postId)).limit(1);
        if (!existing) return;
        const list = new Set(Array.isArray(existing.viewedBy) ? existing.viewedBy : []);
        if (list.has(uid)) return;
        list.add(uid);
        await tx
          .update(posts)
          .set({ viewedBy: Array.from(list) })
          .where(eq(posts.id, postId));
      });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not record view.');
    }
  });

  router.delete('/posts/:postId', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const postId = cleanStr(req.params.postId, 128);
      const [existing] = await sqlDb.select().from(posts).where(eq(posts.id, postId)).limit(1);
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (existing.userId !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only delete your own posts.' });
        return;
      }
      await sqlDb.delete(posts).where(eq(posts.id, postId));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete post.');
    }
  });

  // ---------- STORIES ----------

  router.get('/stories', async (_req: AuthenticatedRequest, res) => {
    try {
      const now = Date.now();
      const rows = await sqlDb
        .select()
        .from(stories)
        .orderBy(desc(stories.createdAtMs))
        .limit(120);
      const active = rows.map(mapStoryRow).filter((s) => {
        if (!s.src) return false;
        const ttl = s.mediaType === 'video' ? STORY_VIDEO_TTL_MS : STORY_TTL_MS;
        return now - s.createdAt < ttl;
      });
      res.json({ stories: active });
    } catch (err) {
      handleSqlError(res, err, 'Could not load stories.');
    }
  });

  router.post('/stories', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = (req.body || {}) as StoryItem;
      const src = cleanMedia(body.src, 16_000_000);
      if (!body.id || !src) {
        res.status(400).json({ error: 'Valid story media is required.' });
        return;
      }
      await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');

      const mediaType = body.mediaType === 'video' ? 'video' : 'image';
      const createdAtMs = Number(body.createdAt) || Date.now();
      const ttl = mediaType === 'video' ? STORY_VIDEO_TTL_MS : STORY_TTL_MS;

      const [saved] = await sqlDb
        .insert(stories)
        .values({
          id: cleanStr(body.id, 128),
          userId: uid,
          mediaType,
          mediaUrl: src,
          storagePath: cleanStr(body.storagePath, 400),
          caption: cleanStr(body.caption, 400),
          seenBy: cleanStringList(body.seenBy, 500),
          likedBy: cleanStringList(body.likedBy, 500),
          durationSec: Math.min(60, Math.max(3, Math.round(Number(body.durationSec || 6)))),
          privacy:
            body.privacy === 'except' || body.privacy === 'only' ? body.privacy : 'contacts',
          allowedUserIds: cleanStringList(body.allowedUserIds, 500),
          excludedUserIds: cleanStringList(body.excludedUserIds, 500),
          bgStyle: cleanStr(body.bgStyle, 160),
          musicLabel: cleanStr(body.musicLabel, 120),
          musicUrl: cleanMedia(body.musicUrl, 8_000_000),
          musicStoragePath: cleanStr(body.musicStoragePath, 400),
          musicStartSec: Math.max(0, Math.round(Number(body.musicStartSec || 0))),
          musicDurationSec: Math.min(60, Math.max(5, Math.round(Number(body.musicDurationSec || 15)))),
          hasMixedAudio: Boolean(body.hasMixedAudio),
          createdAtMs,
          expiresAtMs: createdAtMs + ttl,
        })
        .onConflictDoNothing({ target: stories.id })
        .returning();

      if (!saved) {
        const [existing] = await sqlDb.select().from(stories).where(eq(stories.id, body.id)).limit(1);
        res.status(200).json({ story: existing ? mapStoryRow(existing) : null });
        return;
      }
      res.status(201).json({ story: mapStoryRow(saved) });
    } catch (err) {
      handleSqlError(res, err, 'Could not upload story.');
    }
  });

  router.patch('/stories/:storyId/engagement', async (req: AuthenticatedRequest, res) => {
    try {
      const storyId = cleanStr(req.params.storyId, 128);
      const patch: Partial<typeof stories.$inferInsert> = {};
      if (req.body?.seenBy !== undefined) patch.seenBy = cleanStringList(req.body.seenBy, 500);
      if (req.body?.likedBy !== undefined) patch.likedBy = cleanStringList(req.body.likedBy, 500);
      if (Object.keys(patch).length === 0) {
        res.json({ ok: true });
        return;
      }
      await sqlDb.update(stories).set(patch).where(eq(stories.id, storyId));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not update story engagement.');
    }
  });

  router.post('/stories/:storyId/like', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const storyId = cleanStr(req.params.storyId, 128);
      const willLike = Boolean(req.body?.willLike);
      await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(stories).where(eq(stories.id, storyId)).limit(1);
        if (!existing) return;
        const set = new Set(Array.isArray(existing.likedBy) ? existing.likedBy : []);
        if (willLike) set.add(uid);
        else set.delete(uid);
        await tx
          .update(stories)
          .set({ likedBy: Array.from(set) })
          .where(eq(stories.id, storyId));
      });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not update story like.');
    }
  });

  router.post('/stories/:storyId/seen', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const storyId = cleanStr(req.params.storyId, 128);
      await sqlDb.transaction(async (tx) => {
        const [existing] = await tx.select().from(stories).where(eq(stories.id, storyId)).limit(1);
        if (!existing) return;
        const set = new Set(Array.isArray(existing.seenBy) ? existing.seenBy : []);
        if (set.has(uid)) return;
        set.add(uid);
        await tx
          .update(stories)
          .set({ seenBy: Array.from(set) })
          .where(eq(stories.id, storyId));
      });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not mark story seen.');
    }
  });

  router.patch('/stories/:storyId/caption', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const storyId = cleanStr(req.params.storyId, 128);
      const [existing] = await sqlDb.select().from(stories).where(eq(stories.id, storyId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Story not found.' });
        return;
      }
      if (existing.userId !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only edit your own stories.' });
        return;
      }
      await sqlDb
        .update(stories)
        .set({ caption: cleanStr(req.body?.caption, 400) })
        .where(eq(stories.id, storyId));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not update story caption.');
    }
  });

  router.delete('/stories/:storyId', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const storyId = cleanStr(req.params.storyId, 128);
      const [existing] = await sqlDb.select().from(stories).where(eq(stories.id, storyId)).limit(1);
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (existing.userId !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only delete your own stories.' });
        return;
      }
      await sqlDb.delete(stories).where(eq(stories.id, storyId));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete story.');
    }
  });

  // ---------- MESSAGES ----------

  router.get('/messages', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const peerId = cleanStr(req.query.peerId, 128);
      const now = Date.now();
      const rows = peerId
        ? await sqlDb
            .select()
            .from(messages)
            .where(
              or(
                and(eq(messages.senderId, uid), eq(messages.receiverId, peerId)),
                and(eq(messages.senderId, peerId), eq(messages.receiverId, uid))
              )
            )
            .orderBy(desc(messages.createdAtMs))
            .limit(240)
        : await sqlDb
            .select()
            .from(messages)
            .where(or(eq(messages.senderId, uid), eq(messages.receiverId, uid)))
            .orderBy(desc(messages.createdAtMs))
            .limit(400);

      const list = rows
        .map(mapMessageRow)
        .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
        .sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: list });
    } catch (err) {
      handleSqlError(res, err, 'Could not load messages.');
    }
  });

  router.get('/messages/older', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const peerId = cleanStr(req.query.peerId, 128);
      const before = Number(req.query.before || 0);
      const pageSize = Math.max(10, Math.min(100, Math.round(Number(req.query.limit || 40))));
      if (!peerId || !Number.isFinite(before) || before <= 0) {
        res.json({ messages: [], hasMore: false });
        return;
      }
      const rows = await sqlDb
        .select()
        .from(messages)
        .where(
          and(
            lt(messages.createdAtMs, Math.round(before)),
            or(
              and(eq(messages.senderId, uid), eq(messages.receiverId, peerId)),
              and(eq(messages.senderId, peerId), eq(messages.receiverId, uid))
            )
          )
        )
        .orderBy(desc(messages.createdAtMs))
        .limit(pageSize + 1);

      const hasMore = rows.length > pageSize;
      const slice = rows.slice(0, pageSize).map(mapMessageRow).sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: slice, hasMore });
    } catch (err) {
      handleSqlError(res, err, 'Could not load older messages.');
    }
  });

  router.get('/messages/all', requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const now = Date.now();
      const rows = await sqlDb
        .select()
        .from(messages)
        .orderBy(desc(messages.createdAtMs))
        .limit(400);
      const list = rows
        .map(mapMessageRow)
        .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
        .sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: list });
    } catch (err) {
      handleSqlError(res, err, 'Could not load admin messages.');
    }
  });

  router.post('/messages', async (req: AuthenticatedRequest, res) => {
    try {
      const senderId = req.user!.uid;
      const body = (req.body || {}) as ChatMessage;
      const receiverId = cleanStr(body.receiver, 128);
      if (!body.id || !receiverId) {
        res.status(400).json({ error: 'Message id and receiver are required.' });
        return;
      }
      const text = cleanStr(body.text, 4000);
      const mediaUrl = body.image ? cleanMedia(body.image, 6_000_000) : null;
      const sticker = body.sticker ? cleanStr(body.sticker, 64) : null;
      if (!text && !mediaUrl && !sticker) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      const createdAtMs = Number(body.createdAt) || Date.now();
      const participants = [senderId, receiverId].sort();
      const [inserted] = await sqlDb
        .insert(messages)
        .values({
          id: cleanStr(body.id, 128),
          senderId,
          receiverId,
          participants,
          text,
          mediaUrl,
          imageExpired: Boolean(body.imageExpired),
          storagePath: body.storagePath ? cleanStr(body.storagePath, 400) : null,
          sticker,
          replyTo: body.replyTo ? cleanStr(body.replyTo, 240) : null,
          delivered: Boolean(body.delivered),
          deliveredAtMs: body.deliveredAtMs ? Math.round(body.deliveredAtMs) : null,
          seen: Boolean(body.seen),
          seenAtMs: body.seenAtMs ? Math.round(body.seenAtMs) : null,
          createdAtMs,
          expiresAtMs: createdAtMs + CHAT_TEXT_TTL_MS,
          mediaExpiresAtMs: mediaUrl ? createdAtMs + MEDIA_POST_TTL_MS : null,
        })
        .onConflictDoNothing({ target: messages.id })
        .returning();

      if (!inserted) {
        const [existing] = await sqlDb.select().from(messages).where(eq(messages.id, body.id)).limit(1);
        res.status(200).json({ message: existing ? mapMessageRow(existing) : null });
        return;
      }
      res.status(201).json({ message: mapMessageRow(inserted) });
    } catch (err) {
      handleSqlError(res, err, 'Could not send message.');
    }
  });

  router.post('/messages/mark-delivered', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const ids = cleanStringList(req.body?.messageIds, 100);
      if (!ids.length) {
        res.json({ updated: [] });
        return;
      }
      const now = Date.now();
      await sqlDb
        .update(messages)
        .set({ delivered: true, deliveredAtMs: now })
        .where(and(inArray(messages.id, ids), eq(messages.receiverId, uid)));
      res.json({ updated: ids });
    } catch (err) {
      handleSqlError(res, err, 'Could not update delivery receipts.');
    }
  });

  router.post('/messages/mark-seen', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const ids = cleanStringList(req.body?.messageIds, 100);
      if (!ids.length) {
        res.json({ updated: [] });
        return;
      }
      const now = Date.now();
      await sqlDb
        .update(messages)
        .set({ delivered: true, seen: true, seenAtMs: now })
        .where(and(inArray(messages.id, ids), eq(messages.receiverId, uid)));
      res.json({ updated: ids });
    } catch (err) {
      handleSqlError(res, err, 'Could not update read receipts.');
    }
  });

  router.delete('/messages/:messageId', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const messageId = cleanStr(req.params.messageId, 128);
      const [existing] = await sqlDb.select().from(messages).where(eq(messages.id, messageId)).limit(1);
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (existing.senderId !== uid && existing.receiverId !== uid && !isAdmin) {
        res.status(403).json({ error: 'Cannot delete this message.' });
        return;
      }
      await sqlDb.delete(messages).where(eq(messages.id, messageId));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete message.');
    }
  });

  // ---------- CONVERSATION CURSORS ----------

  router.get('/cursors', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const rows = await sqlDb.select().from(conversationCursors).limit(500);
      const cursors: Record<
        string,
        {
          id: string;
          participants: string[];
          deliveredAtMs: Record<string, number>;
          seenAtMs: Record<string, number>;
        }
      > = {};
      for (const r of rows) {
        const participants = Array.isArray(r.participants) ? r.participants : [];
        if (!participants.includes(uid)) continue;
        cursors[r.id] = {
          id: r.id,
          participants,
          deliveredAtMs: (r.deliveredAtMs as Record<string, number>) || {},
          seenAtMs: (r.seenAtMs as Record<string, number>) || {},
        };
      }
      res.json({ cursors });
    } catch (err) {
      handleSqlError(res, err, 'Could not load conversation cursors.');
    }
  });

  router.post('/cursors', async (req: AuthenticatedRequest, res) => {
    try {
      const myUid = req.user!.uid;
      const peerUid = cleanStr(req.body?.peerUid, 128);
      if (!peerUid || peerUid === myUid) {
        res.json({ updated: false });
        return;
      }
      const pairId = getPairId(myUid, peerUid);
      const participants = [myUid, peerUid].sort();
      const inSeen = Math.max(0, Math.round(Number(req.body?.seenAtMs || 0)));
      const inDelivered = Math.max(inSeen, Math.round(Number(req.body?.deliveredAtMs || 0)));

      const updated = await sqlDb.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(conversationCursors)
          .where(eq(conversationCursors.id, pairId))
          .limit(1);
        const delMap: Record<string, number> = {
          ...((existing?.deliveredAtMs as Record<string, number>) || {}),
        };
        const seenMap: Record<string, number> = {
          ...((existing?.seenAtMs as Record<string, number>) || {}),
        };
        const prevDel = Number(delMap[myUid] || 0);
        const prevSeen = Number(seenMap[myUid] || 0);
        const nextSeen = Math.max(prevSeen, inSeen);
        const nextDel = Math.max(prevDel, inDelivered, nextSeen);
        if (existing && nextSeen <= prevSeen && nextDel <= prevDel) {
          return false;
        }
        delMap[myUid] = nextDel;
        seenMap[myUid] = nextSeen;
        if (!existing) {
          await tx
            .insert(conversationCursors)
            .values({
              id: pairId,
              participants,
              deliveredAtMs: delMap,
              seenAtMs: seenMap,
              updatedAt: new Date(),
            })
            .onConflictDoNothing({ target: conversationCursors.id });
        } else {
          await tx
            .update(conversationCursors)
            .set({ deliveredAtMs: delMap, seenAtMs: seenMap, updatedAt: new Date() })
            .where(eq(conversationCursors.id, pairId));
        }
        return true;
      });

      res.json({ updated });
    } catch (err) {
      handleSqlError(res, err, 'Could not update conversation cursor.');
    }
  });

  // ---------- NOTES ----------

  router.get('/notes', async (_req: AuthenticatedRequest, res) => {
    try {
      const rows = await sqlDb.select().from(notes).limit(300);
      const map: Record<string, string> = {};
      for (const r of rows) {
        if (r.text?.trim()) map[r.userId] = r.text.trim();
      }
      res.json({ notes: map });
    } catch (err) {
      handleSqlError(res, err, 'Could not load notes.');
    }
  });

  router.put('/notes/me', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const text = cleanStr(req.body?.text, 120);
      if (!text) {
        await sqlDb.delete(notes).where(eq(notes.userId, uid));
      } else {
        await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');
        await sqlDb
          .insert(notes)
          .values({ userId: uid, text, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: notes.userId,
            set: { text, updatedAt: new Date() },
          });
      }
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not save note.');
    }
  });

  // ---------- ANNOUNCEMENTS ----------

  router.get('/announcements', async (_req: AuthenticatedRequest, res) => {
    try {
      const rows = await sqlDb
        .select()
        .from(announcements)
        .orderBy(desc(announcements.createdAtMs))
        .limit(30);
      res.json({
        announcements: rows.map(
          (r): AnnouncementItem => ({
            id: r.id,
            title: r.title,
            body: r.body,
            priority: r.priority === 'urgent' ? 'urgent' : 'info',
            authorId: r.authorId,
            authorName: r.authorName,
            createdAt: Number(r.createdAtMs || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load announcements.');
    }
  });

  router.post('/announcements', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as AnnouncementItem;
      const title = cleanStr(body.title, 160);
      const text = cleanStr(body.body, 2000);
      if (!body.id || !title || !text) {
        res.status(400).json({ error: 'Announcement title and body are required.' });
        return;
      }
      await sqlDb
        .insert(announcements)
        .values({
          id: cleanStr(body.id, 128),
          title,
          body: text,
          priority: body.priority === 'urgent' ? 'urgent' : 'info',
          authorId: req.user!.uid,
          authorName: cleanStr(body.authorName, 80) || 'Admin',
          createdAtMs: Number(body.createdAt) || Date.now(),
        })
        .onConflictDoNothing({ target: announcements.id });
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not publish announcement.');
    }
  });

  router.delete('/announcements/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await sqlDb
        .delete(announcements)
        .where(eq(announcements.id, cleanStr(req.params.id, 128)));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete announcement.');
    }
  });

  // ---------- VERIFICATION ----------

  router.get('/verifications', async (req: AuthenticatedRequest, res) => {
    try {
      const isAdmin = isAdminDecodedToken(req.user);
      const uid = req.user!.uid;
      const rows = isAdmin
        ? await sqlDb
            .select()
            .from(verificationRequests)
            .orderBy(desc(verificationRequests.createdAtMs))
            .limit(200)
        : await sqlDb
            .select()
            .from(verificationRequests)
            .where(eq(verificationRequests.userId, uid))
            .limit(5);

      res.json({
        requests: rows.map(
          (r): VerificationRequestItem => ({
            userId: r.userId,
            userName: r.userName,
            username: r.username,
            combination: r.combination || '',
            reason: r.reason || '',
            status:
              r.status === 'approved' || r.status === 'rejected'
                ? r.status
                : 'pending',
            createdAt: Number(r.createdAtMs || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load verification requests.');
    }
  });

  router.post('/verifications', async (req: AuthenticatedRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = (req.body || {}) as VerificationRequestItem;
      await ensureUserRow(uid, req.user!.email || '', body.userName || '', body.username || '', body.combination || '');
      await sqlDb
        .insert(verificationRequests)
        .values({
          userId: uid,
          userName: cleanStr(body.userName, 80) || 'Student',
          username: cleanStr(body.username, 40) || 'student',
          combination: cleanStr(body.combination, 60),
          reason: cleanStr(body.reason, 600),
          status: 'pending',
          createdAtMs: Number(body.createdAt) || Date.now(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: verificationRequests.userId,
          set: {
            userName: cleanStr(body.userName, 80) || 'Student',
            username: cleanStr(body.username, 40) || 'student',
            combination: cleanStr(body.combination, 60),
            reason: cleanStr(body.reason, 600),
            status: 'pending',
            updatedAt: new Date(),
          },
        });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not submit verification request.');
    }
  });

  router.post('/admin/users/:userId/verified', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const targetUid = cleanStr(req.params.userId, 128);
      const verified = Boolean(req.body?.verified);
      const [existing] = await sqlDb.select().from(users).where(eq(users.uid, targetUid)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'This user account is not in the database yet.' });
        return;
      }
      await sqlDb
        .update(users)
        .set({ verified, updatedAt: new Date() })
        .where(eq(users.uid, targetUid));

      const status = verified ? 'approved' : 'rejected';
      await sqlDb
        .update(verificationRequests)
        .set({ status, updatedAt: new Date() })
        .where(eq(verificationRequests.userId, targetUid));

      res.json({ verified });
    } catch (err) {
      handleSqlError(res, err, 'Could not update verification status.');
    }
  });

  router.post('/admin/users/:userId/monetized', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const targetUid = cleanStr(req.params.userId, 128);
      const monetized = Boolean(req.body?.monetized);
      const [existing] = await sqlDb.select().from(users).where(eq(users.uid, targetUid)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'This user account is not in the database yet.' });
        return;
      }
      await sqlDb
        .update(users)
        .set({ monetized, updatedAt: new Date() })
        .where(eq(users.uid, targetUid));
      res.json({ monetized });
    } catch (err) {
      handleSqlError(res, err, 'Could not update monetization status.');
    }
  });

  // ---------- APP RULES & GUIDES ----------

  router.get('/config/rules', async (_req: AuthenticatedRequest, res) => {
    try {
      const [row] = await sqlDb
        .select()
        .from(appConfig)
        .where(eq(appConfig.key, 'rules'))
        .limit(1);
      if (!row) {
        res.json({ rulesText: DEFAULT_APP_RULES, updatedAtMs: 0 });
        return;
      }
      res.json({
        rulesText: String(row.value?.rulesText || DEFAULT_APP_RULES),
        updatedAtMs: Number(row.updatedAtMs || 0),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load app rules.');
    }
  });

  router.put('/config/rules', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const rulesText = cleanStr(req.body?.rulesText, 8000);
      const updatedAtMs = Date.now();
      await sqlDb
        .insert(appConfig)
        .values({
          key: 'rules',
          value: { rulesText },
          updatedBy: req.user!.uid,
          updatedAtMs,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: appConfig.key,
          set: {
            value: { rulesText },
            updatedBy: req.user!.uid,
            updatedAtMs,
            updatedAt: new Date(),
          },
        });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not save app rules.');
    }
  });

  router.get('/guides', async (_req: AuthenticatedRequest, res) => {
    try {
      const rows = await sqlDb
        .select()
        .from(appGuides)
        .orderBy(desc(appGuides.createdAtMs))
        .limit(50);
      res.json({
        guides: rows.map(
          (r): AppGuideItem => ({
            id: r.id,
            title: r.title,
            description: r.description,
            mediaType: r.mediaType === 'video' ? 'video' : 'image',
            mediaUrl: r.mediaUrl,
            storagePath: r.storagePath || null,
            createdAt: Number(r.createdAtMs || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load guides.');
    }
  });

  router.post('/guides', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as AppGuideItem;
      const mediaUrl = cleanMedia(body.mediaUrl, 15_000_000);
      if (!body.id || !mediaUrl) {
        res.status(400).json({ error: 'Valid guide media is required.' });
        return;
      }
      await sqlDb
        .insert(appGuides)
        .values({
          id: cleanStr(body.id, 128),
          title: cleanStr(body.title, 120) || 'Guide',
          description: cleanStr(body.description, 800),
          mediaType: body.mediaType === 'video' ? 'video' : 'image',
          mediaUrl,
          storagePath: body.storagePath ? cleanStr(body.storagePath, 400) : null,
          createdBy: req.user!.uid,
          createdAtMs: Number(body.createdAt) || Date.now(),
        })
        .onConflictDoNothing({ target: appGuides.id });
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not create guide.');
    }
  });

  router.delete('/guides/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await sqlDb.delete(appGuides).where(eq(appGuides.id, cleanStr(req.params.id, 128)));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete guide.');
    }
  });

  // ---------- MONETIZATION & PAYOUTS ----------

  router.get('/config/monetization', async (_req: AuthenticatedRequest, res) => {
    try {
      const [row] = await sqlDb
        .select()
        .from(appConfig)
        .where(eq(appConfig.key, 'monetization'))
        .limit(1);
      if (!row) {
        res.json(DEFAULT_MONETIZATION_CONFIG);
        return;
      }
      const v = row.value || {};
      res.json({
        ratePerView: Math.max(0, Number(v.ratePerView ?? DEFAULT_MONETIZATION_CONFIG.ratePerView)),
        ratePerLike: Math.max(0, Number(v.ratePerLike ?? DEFAULT_MONETIZATION_CONFIG.ratePerLike)),
        topPostBonus: Math.max(0, Number(v.topPostBonus ?? DEFAULT_MONETIZATION_CONFIG.topPostBonus)),
        currency: String(v.currency || 'RWF').slice(0, 12),
        payoutNote: String(v.payoutNote || DEFAULT_MONETIZATION_CONFIG.payoutNote).slice(0, 300),
        updatedAtMs: Number(row.updatedAtMs || 0),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load monetization config.');
    }
  });

  router.put('/config/monetization', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const value = {
        ratePerView: Math.max(0, Math.round(Number(body.ratePerView || 0) * 100) / 100),
        ratePerLike: Math.max(0, Math.round(Number(body.ratePerLike || 0) * 100) / 100),
        topPostBonus: Math.max(0, Math.round(Number(body.topPostBonus || 0))),
        currency: cleanStr(body.currency, 12) || 'RWF',
        payoutNote: cleanStr(body.payoutNote, 300),
      };
      const updatedAtMs = Date.now();
      await sqlDb
        .insert(appConfig)
        .values({
          key: 'monetization',
          value,
          updatedBy: req.user!.uid,
          updatedAtMs,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: appConfig.key,
          set: {
            value,
            updatedBy: req.user!.uid,
            updatedAtMs,
            updatedAt: new Date(),
          },
        });
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not save monetization config.');
    }
  });

  router.get('/payouts', async (req: AuthenticatedRequest, res) => {
    try {
      const isAdmin = isAdminDecodedToken(req.user);
      const uid = req.user!.uid;
      const rows = isAdmin
        ? await sqlDb
            .select()
            .from(payoutRecords)
            .orderBy(desc(payoutRecords.createdAtMs))
            .limit(250)
        : await sqlDb
            .select()
            .from(payoutRecords)
            .where(eq(payoutRecords.userId, uid))
            .orderBy(desc(payoutRecords.createdAtMs))
            .limit(100);
      res.json({
        payouts: rows.map(
          (r): PayoutRecord => ({
            id: r.id,
            userId: r.userId,
            amount: Number(r.amount || 0),
            currency: r.currency || 'RWF',
            postId: r.postId || '',
            note: r.note || '',
            createdAt: Number(r.createdAtMs || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not load payout records.');
    }
  });

  router.post('/payouts', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as PayoutRecord;
      if (!body.id || !body.userId) {
        res.status(400).json({ error: 'Payout id and user are required.' });
        return;
      }
      await sqlDb
        .insert(payoutRecords)
        .values({
          id: cleanStr(body.id, 128),
          userId: cleanStr(body.userId, 128),
          amount: String(Math.max(1, Math.round(Number(body.amount || 0)))),
          currency: cleanStr(body.currency, 12) || 'RWF',
          postId: cleanStr(body.postId, 128),
          note: cleanStr(body.note, 240),
          createdBy: req.user!.uid,
          createdAtMs: Number(body.createdAt) || Date.now(),
        })
        .onConflictDoNothing({ target: payoutRecords.id });
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not create payout record.');
    }
  });

  router.delete('/payouts/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await sqlDb
        .delete(payoutRecords)
        .where(eq(payoutRecords.id, cleanStr(req.params.id, 128)));
      res.json({ ok: true });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete payout record.');
    }
  });

  // ---------- ADMIN MAINTENANCE & RETENTION ----------

  router.delete('/admin/users/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const targetUid = cleanStr(req.params.userId, 128);
      if (!targetUid || targetUid === req.user!.uid) {
        res.status(400).json({ error: 'Cannot delete the active admin account.' });
        return;
      }
      const deletedPosts = await sqlDb
        .delete(posts)
        .where(eq(posts.userId, targetUid))
        .returning({ id: posts.id });
      const deletedStories = await sqlDb
        .delete(stories)
        .where(eq(stories.userId, targetUid))
        .returning({ id: stories.id });
      const deletedMessages = await sqlDb
        .delete(messages)
        .where(or(eq(messages.senderId, targetUid), eq(messages.receiverId, targetUid)))
        .returning({ id: messages.id });
      const deletedUser = await sqlDb
        .delete(users)
        .where(eq(users.uid, targetUid))
        .returning({ uid: users.uid });
      res.json({
        deletedPosts: deletedPosts.length,
        deletedStories: deletedStories.length,
        deletedMessages: deletedMessages.length,
        deletedProfile: deletedUser.length > 0,
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not delete account.');
    }
  });

  router.post('/admin/cleanup-duplicates', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const adminUid = req.user!.uid;
      const rows = await sqlDb
        .select()
        .from(users)
        .where(ne(users.uid, adminUid));
      let removed = 0;
      for (const u of rows) {
        const isDup =
          u.username.toLowerCase() === 'lycee_de_ruhango' ||
          u.name.toLowerCase() === 'lycée de ruhango' ||
          u.name.toLowerCase() === 'lycee de ruhango';
        if (isDup) {
          await sqlDb.delete(users).where(eq(users.uid, u.uid));
          removed += 1;
        }
      }
      res.json({ removed });
    } catch (err) {
      handleSqlError(res, err, 'Could not clean up duplicates.');
    }
  });

  router.post('/admin/reset-non-admin', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const adminUid = req.user!.uid;
      const delMsgs = await sqlDb
        .delete(messages)
        .where(and(ne(messages.senderId, adminUid), ne(messages.receiverId, adminUid)))
        .returning({ id: messages.id });
      const delPosts = await sqlDb
        .delete(posts)
        .where(ne(posts.userId, adminUid))
        .returning({ id: posts.id });
      const delStories = await sqlDb
        .delete(stories)
        .where(ne(stories.userId, adminUid))
        .returning({ id: stories.id });
      const delAccounts = await sqlDb
        .delete(users)
        .where(ne(users.uid, adminUid))
        .returning({ uid: users.uid });
      res.json({
        deletedAccounts: delAccounts.length,
        deletedPosts: delPosts.length,
        deletedStories: delStories.length,
        deletedMessages: delMsgs.length,
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not reset non-admin accounts.');
    }
  });

  router.post('/admin/retention-cleanup', requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const now = Date.now();
      const delPosts = await sqlDb
        .delete(posts)
        .where(and(eq(posts.pinned, false), lt(posts.createdAtMs, now - MEDIA_POST_TTL_MS)))
        .returning({ id: posts.id });
      const delStories = await sqlDb
        .delete(stories)
        .where(lt(stories.expiresAtMs, now))
        .returning({ id: stories.id });
      const delMessages = await sqlDb
        .delete(messages)
        .where(lt(messages.createdAtMs, now - CHAT_TEXT_TTL_MS))
        .returning({ id: messages.id });
      const stripped = await sqlDb
        .update(messages)
        .set({ mediaUrl: null, imageExpired: true })
        .where(
          and(
            eq(messages.imageExpired, false),
            lt(messages.mediaExpiresAtMs, now)
          )
        )
        .returning({ id: messages.id });
      res.json({
        deletedPosts: delPosts.length,
        deletedStories: delStories.length,
        deletedMessages: delMessages.length,
        strippedMessageMedia: stripped.length,
      });
    } catch (err) {
      handleSqlError(res, err, 'Could not run retention cleanup.');
    }
  });

  return router;
}
