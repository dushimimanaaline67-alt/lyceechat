import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  PostComment,
  PostPoll,
} from '../types.ts';

export const users = pgTable(
  'users',
  {
    uid: text('uid').primaryKey(),
    email: text('email').notNull().default(''),
    name: text('name').notNull(),
    username: text('username').notNull(),
    bio: text('bio').notNull().default(''),
    age: integer('age'),
    combination: text('combination').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    coverPhotoUrl: text('cover_photo_url'),
    verified: boolean('verified').notNull().default(false),
    monetized: boolean('monetized').notNull().default(false),
    provider: text('provider').notNull().default('password'),
    lastActiveMs: bigint('last_active_ms', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_username').on(table.username),
    index('idx_users_email').on(table.email),
  ]
);

export const follows = pgTable(
  'follows',
  {
    id: text('id').primaryKey(),
    followerId: text('follower_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_follows_pair').on(table.followerId, table.targetId),
    index('idx_follows_target').on(table.targetId),
  ]
);

export const posts = pgTable(
  'posts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    location: text('location').notNull().default('Ruhango, Rwanda'),
    caption: text('caption').notNull().default(''),
    mediaUrls: jsonb('media_urls').$type<string[]>().notNull().default([]),
    mediaTypes: jsonb('media_types').$type<string[]>().notNull().default([]),
    storagePaths: jsonb('storage_paths').$type<string[]>().notNull().default([]),
    audioUrl: text('audio_url').notNull().default(''),
    audioLabel: text('audio_label').notNull().default(''),
    audioStartSec: integer('audio_start_sec').notNull().default(0),
    audioDurationSec: integer('audio_duration_sec').notNull().default(20),
    audioStoragePath: text('audio_storage_path').notNull().default(''),
    poll: jsonb('poll').$type<PostPoll | null>(),
    reactions: jsonb('reactions').$type<Record<string, string[]>>().notNull().default({}),
    reposts: integer('reposts').notNull().default(0),
    repostedBy: jsonb('reposted_by').$type<string[]>().notNull().default([]),
    repostedFrom: jsonb('reposted_from').$type<{ userId: string; username: string } | null>(),
    likedBy: jsonb('liked_by').$type<string[]>().notNull().default([]),
    viewedBy: jsonb('viewed_by').$type<string[]>().notNull().default([]),
    bookmarkedBy: jsonb('bookmarked_by').$type<string[]>().notNull().default([]),
    comments: jsonb('comments').$type<PostComment[]>().notNull().default([]),
    pinned: boolean('pinned').notNull().default(false),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    expiresAtMs: bigint('expires_at_ms', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_posts_created_at_ms').on(table.createdAtMs),
    index('idx_posts_user_id').on(table.userId),
  ]
);

export const stories = pgTable(
  'stories',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    mediaType: text('media_type').notNull().default('image'),
    mediaUrl: text('media_url').notNull(),
    storagePath: text('storage_path').notNull().default(''),
    caption: text('caption').notNull().default(''),
    seenBy: jsonb('seen_by').$type<string[]>().notNull().default([]),
    likedBy: jsonb('liked_by').$type<string[]>().notNull().default([]),
    durationSec: integer('duration_sec').notNull().default(6),
    privacy: text('privacy').notNull().default('contacts'),
    allowedUserIds: jsonb('allowed_user_ids').$type<string[]>().notNull().default([]),
    excludedUserIds: jsonb('excluded_user_ids').$type<string[]>().notNull().default([]),
    bgStyle: text('bg_style').notNull().default(''),
    musicLabel: text('music_label').notNull().default(''),
    musicUrl: text('music_url').notNull().default(''),
    musicStoragePath: text('music_storage_path').notNull().default(''),
    musicStartSec: integer('music_start_sec').notNull().default(0),
    musicDurationSec: integer('music_duration_sec').notNull().default(15),
    hasMixedAudio: boolean('has_mixed_audio').notNull().default(false),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    expiresAtMs: bigint('expires_at_ms', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_stories_created_at_ms').on(table.createdAtMs),
    index('idx_stories_user_id').on(table.userId),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    senderId: text('sender_id').notNull(),
    receiverId: text('receiver_id').notNull(),
    participants: jsonb('participants').$type<string[]>().notNull().default([]),
    text: text('text').notNull().default(''),
    mediaUrl: text('media_url'),
    imageExpired: boolean('image_expired').notNull().default(false),
    storagePath: text('storage_path'),
    sticker: text('sticker'),
    replyTo: text('reply_to'),
    delivered: boolean('delivered').notNull().default(false),
    deliveredAtMs: bigint('delivered_at_ms', { mode: 'number' }),
    seen: boolean('seen').notNull().default(false),
    seenAtMs: bigint('seen_at_ms', { mode: 'number' }),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    expiresAtMs: bigint('expires_at_ms', { mode: 'number' }),
    mediaExpiresAtMs: bigint('media_expires_at_ms', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_messages_pair_time').on(table.senderId, table.receiverId, table.createdAtMs),
    index('idx_messages_receiver_time').on(table.receiverId, table.createdAtMs),
    index('idx_messages_created_at_ms').on(table.createdAtMs),
  ]
);

export const conversationCursors = pgTable(
  'conversation_cursors',
  {
    id: text('id').primaryKey(),
    participants: jsonb('participants').$type<string[]>().notNull().default([]),
    deliveredAtMs: jsonb('delivered_at_ms').$type<Record<string, number>>().notNull().default({}),
    seenAtMs: jsonb('seen_at_ms').$type<Record<string, number>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  }
);

export const notes = pgTable('notes', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const verificationRequests = pgTable('verification_requests', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  userName: text('user_name').notNull(),
  username: text('username').notNull(),
  combination: text('combination').notNull().default(''),
  reason: text('reason').notNull().default(''),
  status: text('status').notNull().default('pending'),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const announcements = pgTable(
  'announcements',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    priority: text('priority').notNull().default('info'),
    authorId: text('author_id').notNull(),
    authorName: text('author_name').notNull(),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_announcements_created_at_ms').on(table.createdAtMs)]
);

export const appConfig = pgTable('app_config', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull().default({}),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAtMs: bigint('updated_at_ms', { mode: 'number' }).notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const appGuides = pgTable(
  'app_guides',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    mediaType: text('media_type').notNull().default('image'),
    mediaUrl: text('media_url').notNull(),
    storagePath: text('storage_path'),
    createdBy: text('created_by').notNull().default(''),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_app_guides_created_at_ms').on(table.createdAtMs)]
);

export const payoutRecords = pgTable(
  'payout_records',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('RWF'),
    postId: text('post_id').notNull().default(''),
    note: text('note').notNull().default(''),
    createdBy: text('created_by').notNull().default(''),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_payouts_user_id').on(table.userId),
    index('idx_payouts_created_at_ms').on(table.createdAtMs),
  ]
);
