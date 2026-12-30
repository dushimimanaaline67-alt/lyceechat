import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabaseAdmin.ts';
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

function handleSupabaseError(res: Response, err: unknown, fallback: string): void {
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
    const safeAvatar = rawAvatar.startsWith('data:') ? '' : cleanMedia(rawAvatar, 2000);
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

function mapUserRow(r: Record<string, unknown>): UserProfile {
  return {
    id: String(r.uid),
    name: String(r.name || 'Student'),
    username: String(r.username || 'student'),
    verified: Boolean(r.verified),
    monetized: Boolean(r.monetized),
    avatar: String(r.avatar_url || ''),
    coverPhoto: r.cover_photo_url ? String(r.cover_photo_url) : null,
    bio: String(r.bio || ''),
    age: r.age === null || r.age === undefined ? null : Number(r.age),
    combination: String(r.combination || ''),
    followers: [],
    following: [],
    lastActive: Number(r.last_active_ms || 0),
    provider: (r.provider === 'google' || r.provider === 'google_local'
      ? r.provider
      : 'password') as UserProfile['provider'],
    email: r.email ? String(r.email) : undefined,
  };
}

function mapPostRow(r: Record<string, unknown>): PostItem {
  const urls = Array.isArray(r.media_urls) ? r.media_urls : [];
  const types = Array.isArray(r.media_types) ? r.media_types : [];
  const paths = Array.isArray(r.storage_paths) ? r.storage_paths : [];
  const media = urls
    .map((src, i) => ({
      type: (types[i] === 'video' ? 'video' : 'image') as 'image' | 'video',
      src: String(src || ''),
      storagePath: paths[i] ? String(paths[i]) : null,
    }))
    .filter((m) => Boolean(m.src));

  const audioUrl = String(r.audio_url || '');
  const audio: PostAudio | null = audioUrl
    ? {
        src: audioUrl,
        label: String(r.audio_label || 'Audio clip'),
        startSec: Number(r.audio_start_sec || 0),
        durationSec: Number(r.audio_duration_sec || 20),
        storagePath: r.audio_storage_path ? String(r.audio_storage_path) : null,
      }
    : null;

  return {
    id: String(r.id),
    userId: String(r.user_id),
    location: String(r.location || 'Ruhango, Rwanda'),
    media,
    audio,
    poll: (r.poll as PostPoll | null) || null,
    reactions: (r.reactions as Record<string, string[]>) || {},
    reposts: Number(r.reposts || 0),
    repostedBy: Array.isArray(r.reposted_by) ? (r.reposted_by as string[]) : [],
    repostedFrom: (r.reposted_from as { userId: string; username: string } | null) || null,
    pinned: Boolean(r.pinned),
    caption: String(r.caption || ''),
    likedBy: Array.isArray(r.liked_by) ? (r.liked_by as string[]) : [],
    viewedBy: Array.isArray(r.viewed_by) ? (r.viewed_by as string[]) : [],
    bookmarkedBy: Array.isArray(r.bookmarked_by) ? (r.bookmarked_by as string[]) : [],
    createdAt: Number(r.created_at_ms || Date.now()),
    comments: Array.isArray(r.comments) ? (r.comments as PostComment[]) : [],
  };
}

function mapStoryRow(r: Record<string, unknown>): StoryItem {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    mediaType: r.media_type === 'video' ? 'video' : 'image',
    src: String(r.media_url || ''),
    storagePath: r.storage_path ? String(r.storage_path) : null,
    caption: String(r.caption || ''),
    createdAt: Number(r.created_at_ms || Date.now()),
    seenBy: Array.isArray(r.seen_by) ? (r.seen_by as string[]) : [],
    likedBy: Array.isArray(r.liked_by) ? (r.liked_by as string[]) : [],
    durationSec: Number(r.duration_sec || 6),
    privacy: (r.privacy === 'except' || r.privacy === 'only'
      ? r.privacy
      : 'contacts') as StoryPrivacy,
    allowedUserIds: Array.isArray(r.allowed_user_ids) ? (r.allowed_user_ids as string[]) : [],
    excludedUserIds: Array.isArray(r.excluded_user_ids) ? (r.excluded_user_ids as string[]) : [],
    bgStyle: String(r.bg_style || ''),
    musicLabel: String(r.music_label || ''),
    musicUrl: String(r.music_url || ''),
    musicStoragePath: r.music_storage_path ? String(r.music_storage_path) : null,
    musicStartSec: Number(r.music_start_sec || 0),
    musicDurationSec: Number(r.music_duration_sec || 15),
    hasMixedAudio: Boolean(r.has_mixed_audio),
  };
}

function mapMessageRow(r: Record<string, unknown>): ChatMessage {
  const createdAt = Number(r.created_at_ms || Date.now());
  return {
    id: String(r.id),
    sender: String(r.sender_id),
    receiver: String(r.receiver_id),
    text: String(r.text || ''),
    image: r.media_url ? String(r.media_url) : null,
    imageExpired: Boolean(r.image_expired),
    storagePath: r.storage_path ? String(r.storage_path) : null,
    sticker: r.sticker ? String(r.sticker) : null,
    replyTo: r.reply_to ? String(r.reply_to) : null,
    time: new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt,
    delivered: Boolean(r.delivered),
    deliveredAtMs: r.delivered_at_ms ? Number(r.delivered_at_ms) : undefined,
    seen: Boolean(r.seen),
    seenAtMs: r.seen_at_ms ? Number(r.seen_at_ms) : undefined,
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
  const sb = getSupabaseAdmin();
  const fallbackName = cleanStr(name, 80) || (email ? email.split('@')[0] : 'Student');
  const baseUser =
    cleanStr(username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '') ||
    fallbackName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) ||
    'student';

  await sb.from('users').upsert(
    {
      uid,
      email: cleanStr(email, 160).toLowerCase(),
      name: fallbackName,
      username: baseUser,
      combination: cleanStr(combination, 60),
      provider: provider === 'google' || provider === 'google_local' ? provider : 'password',
      last_active_ms: Date.now(),
    },
    { onConflict: 'uid', ignoreDuplicates: true }
  );
}

export function createSupabaseRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // ---------- USERS & PROFILES ----------

  router.get('/profiles', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb.from('users').select('*').limit(500);
      if (error) throw error;
      res.json({ profiles: (data || []).map((r) => mapUserRow(r as Record<string, unknown>)) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load profiles from Supabase.');
    }
  });

  router.post('/profiles/ensure', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const body = (req.body || {}) as Partial<UserProfile>;
      const name =
        cleanStr(body.name, 80) || req.user!.name || (req.user!.email?.split('@')[0] ?? 'Student');
      const username =
        cleanStr(body.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '') ||
        name.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) ||
        'student';
      const email = cleanStr(req.user!.email || body.email, 160).toLowerCase();
      const avatar = cleanMedia(body.avatar, 3_000_000);
      const coverPhoto = body.coverPhoto ? cleanMedia(body.coverPhoto, 3_000_000) : null;
      const bio = cleanStr(body.bio, 300);
      const combination = cleanStr(body.combination, 60);
      const age =
        body.age !== undefined && body.age !== null && Number.isFinite(Number(body.age))
          ? Math.max(10, Math.min(99, Math.round(Number(body.age))))
          : null;
      const provider =
        body.provider === 'google' || body.provider === 'google_local'
          ? body.provider
          : req.user!.firebase?.sign_in_provider === 'google.com'
            ? 'google'
            : 'password';

      const { data: existing, error: selErr } = await sb
        .from('users')
        .select('*')
        .eq('uid', uid)
        .maybeSingle();
      if (selErr) throw selErr;

      if (!existing) {
        const { data: inserted, error: insErr } = await sb
          .from('users')
          .insert({
            uid,
            email,
            name,
            username,
            bio,
            age,
            combination,
            avatar_url: avatar,
            cover_photo_url: coverPhoto,
            verified: false,
            monetized: false,
            provider,
            last_active_ms: Date.now(),
          })
          .select('*')
          .single();
        if (insErr) throw insErr;
        res.json({ profile: mapUserRow(inserted as Record<string, unknown>) });
        return;
      }

      const patch: Record<string, unknown> = {};
      if (!existing.email && email) patch.email = email;
      if (!existing.avatar_url && avatar) patch.avatar_url = avatar;
      if (!existing.combination && combination) patch.combination = combination;
      if (Object.keys(patch).length > 0) {
        patch.updated_at = new Date().toISOString();
        const { data: updated, error: updErr } = await sb
          .from('users')
          .update(patch)
          .eq('uid', uid)
          .select('*')
          .single();
        if (updErr) throw updErr;
        res.json({ profile: mapUserRow(updated as Record<string, unknown>) });
        return;
      }
      res.json({ profile: mapUserRow(existing as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not initialize profile in Supabase.');
    }
  });

  router.put('/profiles/me', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const body = (req.body || {}) as Partial<UserProfile>;
      await ensureUserRow(
        uid,
        req.user!.email || '',
        body.name || req.user!.name || '',
        body.username || '',
        body.combination || ''
      );

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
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
        patch.avatar_url = body.avatar ? cleanMedia(body.avatar, 3_000_000) : '';
      }
      if (body.coverPhoto !== undefined) {
        patch.cover_photo_url = body.coverPhoto ? cleanMedia(body.coverPhoto, 3_000_000) : null;
      }
      if (body.lastActive !== undefined && Number.isFinite(Number(body.lastActive))) {
        patch.last_active_ms = Math.round(Number(body.lastActive));
      }

      const { data: updated, error } = await sb
        .from('users')
        .update(patch)
        .eq('uid', uid)
        .select('*')
        .single();
      if (error) throw error;
      res.json({ profile: mapUserRow(updated as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update profile in Supabase.');
    }
  });

  router.post('/profiles/me/active', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');
      const { error } = await sb
        .from('users')
        .update({ last_active_ms: Date.now() })
        .eq('uid', uid);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update active status.');
    }
  });

  // ---------- FOLLOWS ----------

  router.get('/follows', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb.from('follows').select('id,follower_id,target_id').limit(2000);
      if (error) throw error;
      res.json({
        follows: (data || []).map((r) => ({
          id: String(r.id),
          followerId: String(r.follower_id),
          targetId: String(r.target_id),
        })),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load follow edges.');
    }
  });

  router.post('/follows', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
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
        const { data: target } = await sb
          .from('users')
          .select('uid')
          .eq('uid', targetId)
          .maybeSingle();
        if (!target) {
          res.status(404).json({ error: 'Account not found.' });
          return;
        }
        const { error } = await sb
          .from('follows')
          .upsert({ id, follower_id: followerId, target_id: targetId }, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      } else {
        const { error } = await sb
          .from('follows')
          .delete()
          .eq('follower_id', followerId)
          .eq('target_id', targetId);
        if (error) throw error;
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update follow status.');
    }
  });

  // ---------- POSTS ----------

  router.get('/posts', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const now = Date.now();
      const { data, error } = await sb
        .from('posts')
        .select('*')
        .order('created_at_ms', { ascending: false })
        .limit(150);
      if (error) throw error;
      const mapped = (data || [])
        .map((r) => mapPostRow(r as Record<string, unknown>))
        .filter((p) => p.pinned || now - p.createdAt < MEDIA_POST_TTL_MS);
      res.json({ posts: mapped });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load posts.');
    }
  });

  router.post('/posts', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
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

      const { data: saved, error } = await sb
        .from('posts')
        .upsert(
          {
            id: cleanStr(body.id, 128),
            user_id: uid,
            location: cleanStr(body.location, 100) || 'Ruhango, Rwanda',
            caption: cleanStr(body.caption, 2000),
            media_urls: mediaUrls,
            media_types: mediaTypes,
            storage_paths: storagePaths,
            audio_url: audioUrl,
            audio_label: audioUrl ? cleanStr(body.audio?.label, 120) : '',
            audio_start_sec: audioUrl ? Math.max(0, Math.round(Number(body.audio?.startSec || 0))) : 0,
            audio_duration_sec: audioUrl
              ? Math.min(60, Math.max(1, Math.round(Number(body.audio?.durationSec || 20))))
              : 20,
            audio_storage_path: audioUrl ? cleanStr(body.audio?.storagePath, 400) : '',
            poll: cleanPoll(body.poll),
            reactions: cleanReactions(body.reactions),
            reposts: Math.max(0, Math.round(Number(body.reposts || 0))),
            reposted_by: cleanStringList(body.repostedBy, 500),
            reposted_from: body.repostedFrom
              ? {
                  userId: cleanStr(body.repostedFrom.userId, 128),
                  username: cleanStr(body.repostedFrom.username, 64),
                }
              : null,
            liked_by: cleanStringList(body.likedBy, 500),
            viewed_by: cleanStringList(body.viewedBy, 1000),
            bookmarked_by: cleanStringList(body.bookmarkedBy, 500),
            comments: cleanComments(body.comments),
            pinned: Boolean(body.pinned),
            created_at_ms: createdAtMs,
            expires_at_ms: expiresAtMs,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        )
        .select('*')
        .maybeSingle();

      if (error) throw error;
      if (!saved) {
        const { data: existing } = await sb.from('posts').select('*').eq('id', body.id).maybeSingle();
        res.status(200).json({ post: existing ? mapPostRow(existing as Record<string, unknown>) : null });
        return;
      }
      res.status(201).json({ post: mapPostRow(saved as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not publish post.');
    }
  });

  router.patch('/posts/:postId/owner', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const postId = cleanStr(req.params.postId, 128);
      const { data: existing, error: selErr } = await sb
        .from('posts')
        .select('*')
        .eq('id', postId)
        .maybeSingle();
      if (selErr) throw selErr;
      if (!existing) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      if (String(existing.user_id) !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only edit your own posts.' });
        return;
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (req.body?.caption !== undefined) patch.caption = cleanStr(req.body.caption, 2000);
      if (req.body?.location !== undefined) patch.location = cleanStr(req.body.location, 100);
      if (req.body?.pinned !== undefined) {
        patch.pinned = Boolean(req.body.pinned);
        patch.expires_at_ms = patch.pinned ? null : Number(existing.created_at_ms) + MEDIA_POST_TTL_MS;
      }
      if (req.body?.audio !== undefined) {
        const audioUrl = req.body.audio?.src ? cleanMedia(req.body.audio.src, 10_000_000) : '';
        patch.audio_url = audioUrl;
        patch.audio_label = audioUrl ? cleanStr(req.body.audio?.label, 120) : '';
        patch.audio_start_sec = audioUrl ? Math.max(0, Math.round(Number(req.body.audio?.startSec || 0))) : 0;
        patch.audio_duration_sec = audioUrl
          ? Math.min(60, Math.max(1, Math.round(Number(req.body.audio?.durationSec || 20))))
          : 20;
      }
      const { data: updated, error } = await sb
        .from('posts')
        .update(patch)
        .eq('id', postId)
        .select('*')
        .single();
      if (error) throw error;
      res.json({ post: mapPostRow(updated as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update post.');
    }
  });

  router.patch('/posts/:postId/engagement', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const postId = cleanStr(req.params.postId, 128);
      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.likedBy !== undefined) patch.liked_by = cleanStringList(body.likedBy, 500);
      if (body.viewedBy !== undefined) patch.viewed_by = cleanStringList(body.viewedBy, 1000);
      if (body.repostedBy !== undefined) patch.reposted_by = cleanStringList(body.repostedBy, 500);
      if (body.bookmarkedBy !== undefined) patch.bookmarked_by = cleanStringList(body.bookmarkedBy, 500);
      if (body.reactions !== undefined) patch.reactions = cleanReactions(body.reactions);
      if (body.comments !== undefined) patch.comments = cleanComments(body.comments);
      if (body.poll !== undefined) patch.poll = cleanPoll(body.poll);
      if (body.reposts !== undefined) patch.reposts = Math.max(0, Math.round(Number(body.reposts || 0)));

      const { data: updated, error } = await sb
        .from('posts')
        .update(patch)
        .eq('id', postId)
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!updated) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      res.json({ post: mapPostRow(updated as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not save post engagement.');
    }
  });

  router.post('/posts/:postId/like', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      const willLike = Boolean(req.body?.willLike);
      const { data: existing, error: selErr } = await sb
        .from('posts')
        .select('liked_by')
        .eq('id', postId)
        .maybeSingle();
      if (selErr) throw selErr;
      if (!existing) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      const list = new Set(Array.isArray(existing.liked_by) ? (existing.liked_by as string[]) : []);
      if (willLike) list.add(uid);
      else list.delete(uid);
      const { data: updated, error } = await sb
        .from('posts')
        .update({ liked_by: Array.from(list), updated_at: new Date().toISOString() })
        .eq('id', postId)
        .select('*')
        .single();
      if (error) throw error;
      res.json({ post: mapPostRow(updated as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update like.');
    }
  });

  router.post('/posts/:postId/bookmark', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      const willBookmark = Boolean(req.body?.willBookmark);
      const { data: existing, error: selErr } = await sb
        .from('posts')
        .select('bookmarked_by')
        .eq('id', postId)
        .maybeSingle();
      if (selErr) throw selErr;
      if (!existing) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      const list = new Set(
        Array.isArray(existing.bookmarked_by) ? (existing.bookmarked_by as string[]) : []
      );
      if (willBookmark) list.add(uid);
      else list.delete(uid);
      const { data: updated, error } = await sb
        .from('posts')
        .update({ bookmarked_by: Array.from(list), updated_at: new Date().toISOString() })
        .eq('id', postId)
        .select('*')
        .single();
      if (error) throw error;
      res.json({ post: mapPostRow(updated as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update bookmark.');
    }
  });

  router.post('/posts/:postId/view', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const postId = cleanStr(req.params.postId, 128);
      const { data: existing } = await sb
        .from('posts')
        .select('viewed_by')
        .eq('id', postId)
        .maybeSingle();
      if (existing) {
        const list = new Set(
          Array.isArray(existing.viewed_by) ? (existing.viewed_by as string[]) : []
        );
        if (!list.has(uid)) {
          list.add(uid);
          await sb.from('posts').update({ viewed_by: Array.from(list) }).eq('id', postId);
        }
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not record view.');
    }
  });

  router.delete('/posts/:postId', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const postId = cleanStr(req.params.postId, 128);
      const { data: existing } = await sb
        .from('posts')
        .select('user_id')
        .eq('id', postId)
        .maybeSingle();
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (String(existing.user_id) !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only delete your own posts.' });
        return;
      }
      const { error } = await sb.from('posts').delete().eq('id', postId);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete post.');
    }
  });

  // ---------- STORIES ----------

  router.get('/stories', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const now = Date.now();
      const { data, error } = await sb
        .from('stories')
        .select('*')
        .order('created_at_ms', { ascending: false })
        .limit(120);
      if (error) throw error;
      const active = (data || [])
        .map((r) => mapStoryRow(r as Record<string, unknown>))
        .filter((s) => {
          if (!s.src) return false;
          const ttl = s.mediaType === 'video' ? STORY_VIDEO_TTL_MS : STORY_TTL_MS;
          return now - s.createdAt < ttl;
        });
      res.json({ stories: active });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load stories.');
    }
  });

  router.post('/stories', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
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

      const { data: saved, error } = await sb
        .from('stories')
        .upsert(
          {
            id: cleanStr(body.id, 128),
            user_id: uid,
            media_type: mediaType,
            media_url: src,
            storage_path: cleanStr(body.storagePath, 400),
            caption: cleanStr(body.caption, 400),
            seen_by: cleanStringList(body.seenBy, 500),
            liked_by: cleanStringList(body.likedBy, 500),
            duration_sec: Math.min(60, Math.max(3, Math.round(Number(body.durationSec || 6)))),
            privacy: body.privacy === 'except' || body.privacy === 'only' ? body.privacy : 'contacts',
            allowed_user_ids: cleanStringList(body.allowedUserIds, 500),
            excluded_user_ids: cleanStringList(body.excludedUserIds, 500),
            bg_style: cleanStr(body.bgStyle, 160),
            music_label: cleanStr(body.musicLabel, 120),
            music_url: cleanMedia(body.musicUrl, 8_000_000),
            music_storage_path: cleanStr(body.musicStoragePath, 400),
            music_start_sec: Math.max(0, Math.round(Number(body.musicStartSec || 0))),
            music_duration_sec: Math.min(
              60,
              Math.max(5, Math.round(Number(body.musicDurationSec || 15)))
            ),
            has_mixed_audio: Boolean(body.hasMixedAudio),
            created_at_ms: createdAtMs,
            expires_at_ms: createdAtMs + ttl,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        )
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!saved) {
        const { data: existing } = await sb
          .from('stories')
          .select('*')
          .eq('id', body.id)
          .maybeSingle();
        res.status(200).json({ story: existing ? mapStoryRow(existing as Record<string, unknown>) : null });
        return;
      }
      res.status(201).json({ story: mapStoryRow(saved as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not upload story.');
    }
  });

  router.patch('/stories/:storyId/engagement', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const storyId = cleanStr(req.params.storyId, 128);
      const patch: Record<string, unknown> = {};
      if (req.body?.seenBy !== undefined) patch.seen_by = cleanStringList(req.body.seenBy, 500);
      if (req.body?.likedBy !== undefined) patch.liked_by = cleanStringList(req.body.likedBy, 500);
      if (Object.keys(patch).length > 0) {
        const { error } = await sb.from('stories').update(patch).eq('id', storyId);
        if (error) throw error;
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update story engagement.');
    }
  });

  router.post('/stories/:storyId/like', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const storyId = cleanStr(req.params.storyId, 128);
      const willLike = Boolean(req.body?.willLike);
      const { data: existing } = await sb
        .from('stories')
        .select('liked_by')
        .eq('id', storyId)
        .maybeSingle();
      if (existing) {
        const set = new Set(Array.isArray(existing.liked_by) ? (existing.liked_by as string[]) : []);
        if (willLike) set.add(uid);
        else set.delete(uid);
        await sb.from('stories').update({ liked_by: Array.from(set) }).eq('id', storyId);
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update story like.');
    }
  });

  router.post('/stories/:storyId/seen', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const storyId = cleanStr(req.params.storyId, 128);
      const { data: existing } = await sb
        .from('stories')
        .select('seen_by')
        .eq('id', storyId)
        .maybeSingle();
      if (existing) {
        const set = new Set(Array.isArray(existing.seen_by) ? (existing.seen_by as string[]) : []);
        if (!set.has(uid)) {
          set.add(uid);
          await sb.from('stories').update({ seen_by: Array.from(set) }).eq('id', storyId);
        }
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not mark story seen.');
    }
  });

  router.patch('/stories/:storyId/caption', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const storyId = cleanStr(req.params.storyId, 128);
      const { data: existing } = await sb
        .from('stories')
        .select('user_id')
        .eq('id', storyId)
        .maybeSingle();
      if (!existing) {
        res.status(404).json({ error: 'Story not found.' });
        return;
      }
      if (String(existing.user_id) !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only edit your own stories.' });
        return;
      }
      const { error } = await sb
        .from('stories')
        .update({ caption: cleanStr(req.body?.caption, 400) })
        .eq('id', storyId);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update story caption.');
    }
  });

  router.delete('/stories/:storyId', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const storyId = cleanStr(req.params.storyId, 128);
      const { data: existing } = await sb
        .from('stories')
        .select('user_id')
        .eq('id', storyId)
        .maybeSingle();
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (String(existing.user_id) !== uid && !isAdmin) {
        res.status(403).json({ error: 'You can only delete your own stories.' });
        return;
      }
      const { error } = await sb.from('stories').delete().eq('id', storyId);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete story.');
    }
  });

  // ---------- MESSAGES ----------

  router.get('/messages', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const peerId = cleanStr(req.query.peerId, 128);
      const now = Date.now();
      const query = sb
        .from('messages')
        .select('*')
        .order('created_at_ms', { ascending: false });
      const { data, error } = peerId
        ? await query
            .or(
              `and(sender_id.eq.${uid},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${uid})`
            )
            .limit(240)
        : await query.or(`sender_id.eq.${uid},receiver_id.eq.${uid}`).limit(400);
      if (error) throw error;
      const list = (data || [])
        .map((r) => mapMessageRow(r as Record<string, unknown>))
        .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
        .sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: list });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load messages.');
    }
  });

  router.get('/messages/older', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const peerId = cleanStr(req.query.peerId, 128);
      const before = Number(req.query.before || 0);
      const pageSize = Math.max(10, Math.min(100, Math.round(Number(req.query.limit || 40))));
      if (!peerId || !Number.isFinite(before) || before <= 0) {
        res.json({ messages: [], hasMore: false });
        return;
      }
      const { data, error } = await sb
        .from('messages')
        .select('*')
        .lt('created_at_ms', Math.round(before))
        .or(
          `and(sender_id.eq.${uid},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${uid})`
        )
        .order('created_at_ms', { ascending: false })
        .limit(pageSize + 1);
      if (error) throw error;
      const rows = data || [];
      const hasMore = rows.length > pageSize;
      const slice = rows
        .slice(0, pageSize)
        .map((r) => mapMessageRow(r as Record<string, unknown>))
        .sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: slice, hasMore });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load older messages.');
    }
  });

  router.get('/messages/all', requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const now = Date.now();
      const { data, error } = await sb
        .from('messages')
        .select('*')
        .order('created_at_ms', { ascending: false })
        .limit(400);
      if (error) throw error;
      const list = (data || [])
        .map((r) => mapMessageRow(r as Record<string, unknown>))
        .filter((m) => now - m.createdAt < CHAT_TEXT_TTL_MS)
        .sort((a, b) => a.createdAt - b.createdAt);
      res.json({ messages: list });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load admin messages.');
    }
  });

  router.post('/messages', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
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
      const { data: inserted, error } = await sb
        .from('messages')
        .upsert(
          {
            id: cleanStr(body.id, 128),
            sender_id: senderId,
            receiver_id: receiverId,
            participants: [senderId, receiverId].sort(),
            text,
            media_url: mediaUrl,
            image_expired: Boolean(body.imageExpired),
            storage_path: body.storagePath ? cleanStr(body.storagePath, 400) : null,
            sticker,
            reply_to: body.replyTo ? cleanStr(body.replyTo, 240) : null,
            delivered: Boolean(body.delivered),
            delivered_at_ms: body.deliveredAtMs ? Math.round(body.deliveredAtMs) : null,
            seen: Boolean(body.seen),
            seen_at_ms: body.seenAtMs ? Math.round(body.seenAtMs) : null,
            created_at_ms: createdAtMs,
            expires_at_ms: createdAtMs + CHAT_TEXT_TTL_MS,
            media_expires_at_ms: mediaUrl ? createdAtMs + MEDIA_POST_TTL_MS : null,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        )
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!inserted) {
        const { data: existing } = await sb
          .from('messages')
          .select('*')
          .eq('id', body.id)
          .maybeSingle();
        res.status(200).json({ message: existing ? mapMessageRow(existing as Record<string, unknown>) : null });
        return;
      }
      res.status(201).json({ message: mapMessageRow(inserted as Record<string, unknown>) });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not send message.');
    }
  });

  router.post('/messages/mark-delivered', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const ids = cleanStringList(req.body?.messageIds, 100);
      if (!ids.length) {
        res.json({ updated: [] });
        return;
      }
      const { error } = await sb
        .from('messages')
        .update({ delivered: true, delivered_at_ms: Date.now() })
        .in('id', ids)
        .eq('receiver_id', uid);
      if (error) throw error;
      res.json({ updated: ids });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update delivery receipts.');
    }
  });

  router.post('/messages/mark-seen', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const ids = cleanStringList(req.body?.messageIds, 100);
      if (!ids.length) {
        res.json({ updated: [] });
        return;
      }
      const { error } = await sb
        .from('messages')
        .update({ delivered: true, seen: true, seen_at_ms: Date.now() })
        .in('id', ids)
        .eq('receiver_id', uid);
      if (error) throw error;
      res.json({ updated: ids });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update read receipts.');
    }
  });

  router.delete('/messages/:messageId', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const isAdmin = isAdminDecodedToken(req.user);
      const messageId = cleanStr(req.params.messageId, 128);
      const { data: existing } = await sb
        .from('messages')
        .select('sender_id,receiver_id')
        .eq('id', messageId)
        .maybeSingle();
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (
        String(existing.sender_id) !== uid &&
        String(existing.receiver_id) !== uid &&
        !isAdmin
      ) {
        res.status(403).json({ error: 'Cannot delete this message.' });
        return;
      }
      const { error } = await sb.from('messages').delete().eq('id', messageId);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete message.');
    }
  });

  // ---------- CONVERSATION CURSORS ----------

  router.get('/cursors', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const { data, error } = await sb.from('conversation_cursors').select('*').limit(500);
      if (error) throw error;
      const cursors: Record<
        string,
        {
          id: string;
          participants: string[];
          deliveredAtMs: Record<string, number>;
          seenAtMs: Record<string, number>;
        }
      > = {};
      for (const r of data || []) {
        const participants = Array.isArray(r.participants) ? (r.participants as string[]) : [];
        if (!participants.includes(uid)) continue;
        cursors[String(r.id)] = {
          id: String(r.id),
          participants,
          deliveredAtMs: (r.delivered_at_ms as Record<string, number>) || {},
          seenAtMs: (r.seen_at_ms as Record<string, number>) || {},
        };
      }
      res.json({ cursors });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load conversation cursors.');
    }
  });

  router.post('/cursors', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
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

      const { data: existing } = await sb
        .from('conversation_cursors')
        .select('*')
        .eq('id', pairId)
        .maybeSingle();

      const delMap: Record<string, number> = {
        ...((existing?.delivered_at_ms as Record<string, number>) || {}),
      };
      const seenMap: Record<string, number> = {
        ...((existing?.seen_at_ms as Record<string, number>) || {}),
      };
      const prevDel = Number(delMap[myUid] || 0);
      const prevSeen = Number(seenMap[myUid] || 0);
      const nextSeen = Math.max(prevSeen, inSeen);
      const nextDel = Math.max(prevDel, inDelivered, nextSeen);
      if (existing && nextSeen <= prevSeen && nextDel <= prevDel) {
        res.json({ updated: false });
        return;
      }
      delMap[myUid] = nextDel;
      seenMap[myUid] = nextSeen;

      const { error } = await sb.from('conversation_cursors').upsert({
        id: pairId,
        participants,
        delivered_at_ms: delMap,
        seen_at_ms: seenMap,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ updated: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update conversation cursor.');
    }
  });

  // ---------- NOTES ----------

  router.get('/notes', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb.from('notes').select('user_id,text').limit(300);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const r of data || []) {
        const text = String(r.text || '').trim();
        if (text) map[String(r.user_id)] = text;
      }
      res.json({ notes: map });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load notes.');
    }
  });

  router.put('/notes/me', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const text = cleanStr(req.body?.text, 120);
      if (!text) {
        await sb.from('notes').delete().eq('user_id', uid);
      } else {
        await ensureUserRow(uid, req.user!.email || '', req.user!.name || '');
        const { error } = await sb.from('notes').upsert({
          user_id: uid,
          text,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
      }
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not save note.');
    }
  });

  // ---------- ANNOUNCEMENTS ----------

  router.get('/announcements', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb
        .from('announcements')
        .select('*')
        .order('created_at_ms', { ascending: false })
        .limit(30);
      if (error) throw error;
      res.json({
        announcements: (data || []).map(
          (r): AnnouncementItem => ({
            id: String(r.id),
            title: String(r.title),
            body: String(r.body),
            priority: r.priority === 'urgent' ? 'urgent' : 'info',
            authorId: String(r.author_id),
            authorName: String(r.author_name),
            createdAt: Number(r.created_at_ms || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load announcements.');
    }
  });

  router.post('/announcements', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const body = (req.body || {}) as AnnouncementItem;
      const title = cleanStr(body.title, 160);
      const text = cleanStr(body.body, 2000);
      if (!body.id || !title || !text) {
        res.status(400).json({ error: 'Announcement title and body are required.' });
        return;
      }
      const { error } = await sb.from('announcements').upsert(
        {
          id: cleanStr(body.id, 128),
          title,
          body: text,
          priority: body.priority === 'urgent' ? 'urgent' : 'info',
          author_id: req.user!.uid,
          author_name: cleanStr(body.authorName, 80) || 'Admin',
          created_at_ms: Number(body.createdAt) || Date.now(),
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (error) throw error;
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not publish announcement.');
    }
  });

  router.delete('/announcements/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { error } = await sb
        .from('announcements')
        .delete()
        .eq('id', cleanStr(req.params.id, 128));
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete announcement.');
    }
  });

  // ---------- VERIFICATION ----------

  router.get('/verifications', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const isAdmin = isAdminDecodedToken(req.user);
      const uid = req.user!.uid;
      const { data, error } = isAdmin
        ? await sb
            .from('verification_requests')
            .select('*')
            .order('created_at_ms', { ascending: false })
            .limit(200)
        : await sb.from('verification_requests').select('*').eq('user_id', uid).limit(5);
      if (error) throw error;
      res.json({
        requests: (data || []).map(
          (r): VerificationRequestItem => ({
            userId: String(r.user_id),
            userName: String(r.user_name),
            username: String(r.username),
            combination: String(r.combination || ''),
            reason: String(r.reason || ''),
            status:
              r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending',
            createdAt: Number(r.created_at_ms || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load verification requests.');
    }
  });

  router.post('/verifications', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const uid = req.user!.uid;
      const body = (req.body || {}) as VerificationRequestItem;
      await ensureUserRow(
        uid,
        req.user!.email || '',
        body.userName || '',
        body.username || '',
        body.combination || ''
      );
      const { error } = await sb.from('verification_requests').upsert({
        user_id: uid,
        user_name: cleanStr(body.userName, 80) || 'Student',
        username: cleanStr(body.username, 40) || 'student',
        combination: cleanStr(body.combination, 60),
        reason: cleanStr(body.reason, 600),
        status: 'pending',
        created_at_ms: Number(body.createdAt) || Date.now(),
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not submit verification request.');
    }
  });

  router.post('/admin/users/:userId/verified', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const targetUid = cleanStr(req.params.userId, 128);
      const verified = Boolean(req.body?.verified);
      const { data: existing } = await sb
        .from('users')
        .select('uid')
        .eq('uid', targetUid)
        .maybeSingle();
      if (!existing) {
        res.status(404).json({ error: 'This user account is not in Supabase yet.' });
        return;
      }
      const { error } = await sb
        .from('users')
        .update({ verified, updated_at: new Date().toISOString() })
        .eq('uid', targetUid);
      if (error) throw error;
      await sb
        .from('verification_requests')
        .update({
          status: verified ? 'approved' : 'rejected',
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', targetUid);
      res.json({ verified });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update verification status.');
    }
  });

  router.post('/admin/users/:userId/monetized', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const targetUid = cleanStr(req.params.userId, 128);
      const monetized = Boolean(req.body?.monetized);
      const { data: existing } = await sb
        .from('users')
        .select('uid')
        .eq('uid', targetUid)
        .maybeSingle();
      if (!existing) {
        res.status(404).json({ error: 'This user account is not in Supabase yet.' });
        return;
      }
      const { error } = await sb
        .from('users')
        .update({ monetized, updated_at: new Date().toISOString() })
        .eq('uid', targetUid);
      if (error) throw error;
      res.json({ monetized });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not update monetization status.');
    }
  });

  // ---------- APP RULES & GUIDES ----------

  router.get('/config/rules', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb
        .from('app_config')
        .select('value,updated_at_ms')
        .eq('key', 'rules')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        res.json({ rulesText: DEFAULT_APP_RULES, updatedAtMs: 0 });
        return;
      }
      const val = (data.value as Record<string, unknown>) || {};
      res.json({
        rulesText: String(val.rulesText || DEFAULT_APP_RULES),
        updatedAtMs: Number(data.updated_at_ms || 0),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load app rules.');
    }
  });

  router.put('/config/rules', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const rulesText = cleanStr(req.body?.rulesText, 8000);
      const { error } = await sb.from('app_config').upsert({
        key: 'rules',
        value: { rulesText },
        updated_by: req.user!.uid,
        updated_at_ms: Date.now(),
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not save app rules.');
    }
  });

  router.get('/guides', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb
        .from('app_guides')
        .select('*')
        .order('created_at_ms', { ascending: false })
        .limit(50);
      if (error) throw error;
      res.json({
        guides: (data || []).map(
          (r): AppGuideItem => ({
            id: String(r.id),
            title: String(r.title),
            description: String(r.description || ''),
            mediaType: r.media_type === 'video' ? 'video' : 'image',
            mediaUrl: String(r.media_url),
            storagePath: r.storage_path ? String(r.storage_path) : null,
            createdAt: Number(r.created_at_ms || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load guides.');
    }
  });

  router.post('/guides', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const body = (req.body || {}) as AppGuideItem;
      const mediaUrl = cleanMedia(body.mediaUrl, 15_000_000);
      if (!body.id || !mediaUrl) {
        res.status(400).json({ error: 'Valid guide media is required.' });
        return;
      }
      const { error } = await sb.from('app_guides').upsert(
        {
          id: cleanStr(body.id, 128),
          title: cleanStr(body.title, 120) || 'Guide',
          description: cleanStr(body.description, 800),
          media_type: body.mediaType === 'video' ? 'video' : 'image',
          media_url: mediaUrl,
          storage_path: body.storagePath ? cleanStr(body.storagePath, 400) : null,
          created_by: req.user!.uid,
          created_at_ms: Number(body.createdAt) || Date.now(),
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (error) throw error;
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not create guide.');
    }
  });

  router.delete('/guides/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { error } = await sb
        .from('app_guides')
        .delete()
        .eq('id', cleanStr(req.params.id, 128));
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete guide.');
    }
  });

  // ---------- MONETIZATION & PAYOUTS ----------

  router.get('/config/monetization', async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { data, error } = await sb
        .from('app_config')
        .select('value,updated_at_ms')
        .eq('key', 'monetization')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        res.json(DEFAULT_MONETIZATION_CONFIG);
        return;
      }
      const v = (data.value as Record<string, unknown>) || {};
      res.json({
        ratePerView: Math.max(0, Number(v.ratePerView ?? DEFAULT_MONETIZATION_CONFIG.ratePerView)),
        ratePerLike: Math.max(0, Number(v.ratePerLike ?? DEFAULT_MONETIZATION_CONFIG.ratePerLike)),
        topPostBonus: Math.max(0, Number(v.topPostBonus ?? DEFAULT_MONETIZATION_CONFIG.topPostBonus)),
        currency: String(v.currency || 'RWF').slice(0, 12),
        payoutNote: String(v.payoutNote || DEFAULT_MONETIZATION_CONFIG.payoutNote).slice(0, 300),
        updatedAtMs: Number(data.updated_at_ms || 0),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load monetization config.');
    }
  });

  router.put('/config/monetization', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const body = req.body || {};
      const value = {
        ratePerView: Math.max(0, Math.round(Number(body.ratePerView || 0) * 100) / 100),
        ratePerLike: Math.max(0, Math.round(Number(body.ratePerLike || 0) * 100) / 100),
        topPostBonus: Math.max(0, Math.round(Number(body.topPostBonus || 0))),
        currency: cleanStr(body.currency, 12) || 'RWF',
        payoutNote: cleanStr(body.payoutNote, 300),
      };
      const { error } = await sb.from('app_config').upsert({
        key: 'monetization',
        value,
        updated_by: req.user!.uid,
        updated_at_ms: Date.now(),
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not save monetization config.');
    }
  });

  router.get('/payouts', async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const isAdmin = isAdminDecodedToken(req.user);
      const uid = req.user!.uid;
      const { data, error } = isAdmin
        ? await sb
            .from('payout_records')
            .select('*')
            .order('created_at_ms', { ascending: false })
            .limit(250)
        : await sb
            .from('payout_records')
            .select('*')
            .eq('user_id', uid)
            .order('created_at_ms', { ascending: false })
            .limit(100);
      if (error) throw error;
      res.json({
        payouts: (data || []).map(
          (r): PayoutRecord => ({
            id: String(r.id),
            userId: String(r.user_id),
            amount: Number(r.amount || 0),
            currency: String(r.currency || 'RWF'),
            postId: String(r.post_id || ''),
            note: String(r.note || ''),
            createdAt: Number(r.created_at_ms || Date.now()),
          })
        ),
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not load payout records.');
    }
  });

  router.post('/payouts', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const body = (req.body || {}) as PayoutRecord;
      if (!body.id || !body.userId) {
        res.status(400).json({ error: 'Payout id and user are required.' });
        return;
      }
      const { error } = await sb.from('payout_records').upsert(
        {
          id: cleanStr(body.id, 128),
          user_id: cleanStr(body.userId, 128),
          amount: Math.max(1, Math.round(Number(body.amount || 0))),
          currency: cleanStr(body.currency, 12) || 'RWF',
          post_id: cleanStr(body.postId, 128),
          note: cleanStr(body.note, 240),
          created_by: req.user!.uid,
          created_at_ms: Number(body.createdAt) || Date.now(),
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (error) throw error;
      res.status(201).json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not create payout record.');
    }
  });

  router.delete('/payouts/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const { error } = await sb
        .from('payout_records')
        .delete()
        .eq('id', cleanStr(req.params.id, 128));
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete payout record.');
    }
  });

  // ---------- ADMIN MAINTENANCE & RETENTION ----------

  router.delete('/admin/users/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const targetUid = cleanStr(req.params.userId, 128);
      if (!targetUid || targetUid === req.user!.uid) {
        res.status(400).json({ error: 'Cannot delete the active admin account.' });
        return;
      }
      const { data: dPosts } = await sb.from('posts').delete().eq('user_id', targetUid).select('id');
      const { data: dStories } = await sb.from('stories').delete().eq('user_id', targetUid).select('id');
      const { data: dMsgs } = await sb
        .from('messages')
        .delete()
        .or(`sender_id.eq.${targetUid},receiver_id.eq.${targetUid}`)
        .select('id');
      const { data: dUser } = await sb.from('users').delete().eq('uid', targetUid).select('uid');
      res.json({
        deletedPosts: (dPosts || []).length,
        deletedStories: (dStories || []).length,
        deletedMessages: (dMsgs || []).length,
        deletedProfile: (dUser || []).length > 0,
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not delete account.');
    }
  });

  router.post('/admin/cleanup-duplicates', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const adminUid = req.user!.uid;
      const { data } = await sb.from('users').select('uid,name,username').neq('uid', adminUid);
      let removed = 0;
      for (const u of data || []) {
        const uname = String(u.username || '').toLowerCase();
        const name = String(u.name || '').toLowerCase();
        if (
          uname === 'lycee_de_ruhango' ||
          name === 'lycée de ruhango' ||
          name === 'lycee de ruhango'
        ) {
          await sb.from('users').delete().eq('uid', String(u.uid));
          removed += 1;
        }
      }
      res.json({ removed });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not clean up duplicates.');
    }
  });

  router.post('/admin/reset-non-admin', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const adminUid = req.user!.uid;
      const { data: dMsgs } = await sb
        .from('messages')
        .delete()
        .neq('sender_id', adminUid)
        .neq('receiver_id', adminUid)
        .select('id');
      const { data: dPosts } = await sb.from('posts').delete().neq('user_id', adminUid).select('id');
      const { data: dStories } = await sb
        .from('stories')
        .delete()
        .neq('user_id', adminUid)
        .select('id');
      const { data: dUsers } = await sb.from('users').delete().neq('uid', adminUid).select('uid');
      res.json({
        deletedAccounts: (dUsers || []).length,
        deletedPosts: (dPosts || []).length,
        deletedStories: (dStories || []).length,
        deletedMessages: (dMsgs || []).length,
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not reset non-admin accounts.');
    }
  });

  router.post('/admin/retention-cleanup', requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseAdmin();
      const now = Date.now();
      const { data: dPosts } = await sb
        .from('posts')
        .delete()
        .eq('pinned', false)
        .lt('created_at_ms', now - MEDIA_POST_TTL_MS)
        .select('id');
      const { data: dStories } = await sb
        .from('stories')
        .delete()
        .lt('expires_at_ms', now)
        .select('id');
      const { data: dMsgs } = await sb
        .from('messages')
        .delete()
        .lt('created_at_ms', now - CHAT_TEXT_TTL_MS)
        .select('id');
      const { data: stripped } = await sb
        .from('messages')
        .update({ media_url: null, image_expired: true })
        .eq('image_expired', false)
        .lt('media_expires_at_ms', now)
        .select('id');
      res.json({
        deletedPosts: (dPosts || []).length,
        deletedStories: (dStories || []).length,
        deletedMessages: (dMsgs || []).length,
        strippedMessageMedia: (stripped || []).length,
      });
    } catch (err) {
      handleSupabaseError(res, err, 'Could not run retention cleanup.');
    }
  });

  return router;
}
