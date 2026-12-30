/**
 * Safe one-time migration script: Cloud SQL PostgreSQL -> Supabase.
 * Does NOT delete any data from Cloud SQL or Firestore.
 *
 * Usage (once SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set):
 *   npx tsx scripts/migrate-to-supabase.ts
 */
import 'dotenv/config';
import { getSupabaseAdmin, isSupabaseConfigured } from '../src/lib/supabaseAdmin.ts';
import { sqlDb } from '../src/db/index.ts';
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
} from '../src/db/schema.ts';

async function main() {
  if (!isSupabaseConfigured()) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }
  const sb = getSupabaseAdmin();

  const uRows = await sqlDb.select().from(users);
  if (uRows.length) {
    const { error } = await sb.from('users').upsert(
      uRows.map((r) => ({
        uid: r.uid,
        email: r.email,
        name: r.name,
        username: r.username,
        bio: r.bio,
        age: r.age,
        combination: r.combination,
        avatar_url: r.avatarUrl,
        cover_photo_url: r.coverPhotoUrl,
        verified: r.verified,
        monetized: r.monetized,
        provider: r.provider,
        last_active_ms: r.lastActiveMs,
      })),
      { onConflict: 'uid' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${uRows.length} users`);

  const fRows = await sqlDb.select().from(follows);
  if (fRows.length) {
    const { error } = await sb.from('follows').upsert(
      fRows.map((r) => ({ id: r.id, follower_id: r.followerId, target_id: r.targetId })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${fRows.length} follows`);

  const pRows = await sqlDb.select().from(posts);
  if (pRows.length) {
    const { error } = await sb.from('posts').upsert(
      pRows.map((r) => ({
        id: r.id,
        user_id: r.userId,
        location: r.location,
        caption: r.caption,
        media_urls: r.mediaUrls,
        media_types: r.mediaTypes,
        storage_paths: r.storagePaths,
        audio_url: r.audioUrl,
        audio_label: r.audioLabel,
        audio_start_sec: r.audioStartSec,
        audio_duration_sec: r.audioDurationSec,
        audio_storage_path: r.audioStoragePath,
        poll: r.poll,
        reactions: r.reactions,
        reposts: r.reposts,
        reposted_by: r.repostedBy,
        reposted_from: r.repostedFrom,
        liked_by: r.likedBy,
        viewed_by: r.viewedBy,
        bookmarked_by: r.bookmarkedBy,
        comments: r.comments,
        pinned: r.pinned,
        created_at_ms: r.createdAtMs,
        expires_at_ms: r.expiresAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${pRows.length} posts`);

  const sRows = await sqlDb.select().from(stories);
  if (sRows.length) {
    const { error } = await sb.from('stories').upsert(
      sRows.map((r) => ({
        id: r.id,
        user_id: r.userId,
        media_type: r.mediaType,
        media_url: r.mediaUrl,
        storage_path: r.storagePath,
        caption: r.caption,
        seen_by: r.seenBy,
        liked_by: r.likedBy,
        duration_sec: r.durationSec,
        privacy: r.privacy,
        allowed_user_ids: r.allowedUserIds,
        excluded_user_ids: r.excludedUserIds,
        bg_style: r.bgStyle,
        music_label: r.musicLabel,
        music_url: r.musicUrl,
        music_storage_path: r.musicStoragePath,
        music_start_sec: r.musicStartSec,
        music_duration_sec: r.musicDurationSec,
        has_mixed_audio: r.hasMixedAudio,
        created_at_ms: r.createdAtMs,
        expires_at_ms: r.expiresAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${sRows.length} stories`);

  const mRows = await sqlDb.select().from(messages);
  if (mRows.length) {
    const { error } = await sb.from('messages').upsert(
      mRows.map((r) => ({
        id: r.id,
        sender_id: r.senderId,
        receiver_id: r.receiverId,
        participants: r.participants,
        text: r.text,
        media_url: r.mediaUrl,
        image_expired: r.imageExpired,
        storage_path: r.storagePath,
        sticker: r.sticker,
        reply_to: r.replyTo,
        delivered: r.delivered,
        delivered_at_ms: r.deliveredAtMs,
        seen: r.seen,
        seen_at_ms: r.seenAtMs,
        created_at_ms: r.createdAtMs,
        expires_at_ms: r.expiresAtMs,
        media_expires_at_ms: r.mediaExpiresAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${mRows.length} messages`);

  const cRows = await sqlDb.select().from(conversationCursors);
  if (cRows.length) {
    const { error } = await sb.from('conversation_cursors').upsert(
      cRows.map((r) => ({
        id: r.id,
        participants: r.participants,
        delivered_at_ms: r.deliveredAtMs,
        seen_at_ms: r.seenAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
  console.log(`Copied ${cRows.length} cursors`);

  const nRows = await sqlDb.select().from(notes);
  if (nRows.length) {
    const { error } = await sb.from('notes').upsert(
      nRows.map((r) => ({ user_id: r.userId, text: r.text })),
      { onConflict: 'user_id' }
    );
    if (error) throw error;
  }

  const vRows = await sqlDb.select().from(verificationRequests);
  if (vRows.length) {
    const { error } = await sb.from('verification_requests').upsert(
      vRows.map((r) => ({
        user_id: r.userId,
        user_name: r.userName,
        username: r.username,
        combination: r.combination,
        reason: r.reason,
        status: r.status,
        created_at_ms: r.createdAtMs,
      })),
      { onConflict: 'user_id' }
    );
    if (error) throw error;
  }

  const aRows = await sqlDb.select().from(announcements);
  if (aRows.length) {
    const { error } = await sb.from('announcements').upsert(
      aRows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        priority: r.priority,
        author_id: r.authorId,
        author_name: r.authorName,
        created_at_ms: r.createdAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }

  const cfgRows = await sqlDb.select().from(appConfig);
  if (cfgRows.length) {
    const { error } = await sb.from('app_config').upsert(
      cfgRows.map((r) => ({
        key: r.key,
        value: r.value,
        updated_by: r.updatedBy,
        updated_at_ms: r.updatedAtMs,
      })),
      { onConflict: 'key' }
    );
    if (error) throw error;
  }

  const gRows = await sqlDb.select().from(appGuides);
  if (gRows.length) {
    const { error } = await sb.from('app_guides').upsert(
      gRows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        media_type: r.mediaType,
        media_url: r.mediaUrl,
        storage_path: r.storagePath,
        created_by: r.createdBy,
        created_at_ms: r.createdAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }

  const payRows = await sqlDb.select().from(payoutRecords);
  if (payRows.length) {
    const { error } = await sb.from('payout_records').upsert(
      payRows.map((r) => ({
        id: r.id,
        user_id: r.userId,
        amount: Number(r.amount || 0),
        currency: r.currency,
        post_id: r.postId,
        note: r.note,
        created_by: r.createdBy,
        created_at_ms: r.createdAtMs,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }

  console.log('Migration to Supabase complete!');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
