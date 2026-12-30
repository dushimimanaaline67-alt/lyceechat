-- Ikirezi App (Lycée de Ruhango) — Supabase PostgreSQL Schema
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> Run.
-- Safe to run multiple times (IF NOT EXISTS).

create table if not exists public.users (
  uid text primary key,
  email text not null default '',
  name text not null,
  username text not null,
  bio text not null default '',
  age integer,
  combination text not null default '',
  avatar_url text not null default '',
  cover_photo_url text,
  verified boolean not null default false,
  monetized boolean not null default false,
  provider text not null default 'password',
  last_active_ms bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_users_username on public.users (username);
create index if not exists idx_users_email on public.users (email);

create table if not exists public.follows (
  id text primary key,
  follower_id text not null references public.users(uid) on delete cascade,
  target_id text not null references public.users(uid) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_follows_pair on public.follows (follower_id, target_id);
create index if not exists idx_follows_target on public.follows (target_id);

create table if not exists public.posts (
  id text primary key,
  user_id text not null references public.users(uid) on delete cascade,
  location text not null default 'Ruhango, Rwanda',
  caption text not null default '',
  media_urls jsonb not null default '[]'::jsonb,
  media_types jsonb not null default '[]'::jsonb,
  storage_paths jsonb not null default '[]'::jsonb,
  audio_url text not null default '',
  audio_label text not null default '',
  audio_start_sec integer not null default 0,
  audio_duration_sec integer not null default 20,
  audio_storage_path text not null default '',
  poll jsonb,
  reactions jsonb not null default '{}'::jsonb,
  reposts integer not null default 0,
  reposted_by jsonb not null default '[]'::jsonb,
  reposted_from jsonb,
  liked_by jsonb not null default '[]'::jsonb,
  viewed_by jsonb not null default '[]'::jsonb,
  bookmarked_by jsonb not null default '[]'::jsonb,
  comments jsonb not null default '[]'::jsonb,
  pinned boolean not null default false,
  created_at_ms bigint not null,
  expires_at_ms bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_posts_created_at_ms on public.posts (created_at_ms desc);
create index if not exists idx_posts_user_id on public.posts (user_id);

create table if not exists public.stories (
  id text primary key,
  user_id text not null references public.users(uid) on delete cascade,
  media_type text not null default 'image',
  media_url text not null,
  storage_path text not null default '',
  caption text not null default '',
  seen_by jsonb not null default '[]'::jsonb,
  liked_by jsonb not null default '[]'::jsonb,
  duration_sec integer not null default 6,
  privacy text not null default 'contacts',
  allowed_user_ids jsonb not null default '[]'::jsonb,
  excluded_user_ids jsonb not null default '[]'::jsonb,
  bg_style text not null default '',
  music_label text not null default '',
  music_url text not null default '',
  music_storage_path text not null default '',
  music_start_sec integer not null default 0,
  music_duration_sec integer not null default 15,
  has_mixed_audio boolean not null default false,
  created_at_ms bigint not null,
  expires_at_ms bigint,
  created_at timestamptz not null default now()
);
create index if not exists idx_stories_created_at_ms on public.stories (created_at_ms desc);
create index if not exists idx_stories_user_id on public.stories (user_id);

create table if not exists public.messages (
  id text primary key,
  sender_id text not null,
  receiver_id text not null,
  participants jsonb not null default '[]'::jsonb,
  text text not null default '',
  media_url text,
  image_expired boolean not null default false,
  storage_path text,
  sticker text,
  reply_to text,
  delivered boolean not null default false,
  delivered_at_ms bigint,
  seen boolean not null default false,
  seen_at_ms bigint,
  created_at_ms bigint not null,
  expires_at_ms bigint,
  media_expires_at_ms bigint,
  created_at timestamptz not null default now()
);
create index if not exists idx_messages_pair_time on public.messages (sender_id, receiver_id, created_at_ms desc);
create index if not exists idx_messages_receiver_time on public.messages (receiver_id, created_at_ms desc);
create index if not exists idx_messages_created_at_ms on public.messages (created_at_ms desc);

create table if not exists public.conversation_cursors (
  id text primary key,
  participants jsonb not null default '[]'::jsonb,
  delivered_at_ms jsonb not null default '{}'::jsonb,
  seen_at_ms jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.notes (
  user_id text primary key references public.users(uid) on delete cascade,
  text text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.verification_requests (
  user_id text primary key references public.users(uid) on delete cascade,
  user_name text not null,
  username text not null,
  combination text not null default '',
  reason text not null default '',
  status text not null default 'pending',
  created_at_ms bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id text primary key,
  title text not null,
  body text not null,
  priority text not null default 'info',
  author_id text not null,
  author_name text not null,
  created_at_ms bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_announcements_created_at_ms on public.announcements (created_at_ms desc);

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by text not null default '',
  updated_at_ms bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_guides (
  id text primary key,
  title text not null,
  description text not null default '',
  media_type text not null default 'image',
  media_url text not null,
  storage_path text,
  created_by text not null default '',
  created_at_ms bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_app_guides_created_at_ms on public.app_guides (created_at_ms desc);

create table if not exists public.payout_records (
  id text primary key,
  user_id text not null,
  amount numeric(14,2) not null default 0,
  currency text not null default 'RWF',
  post_id text not null default '',
  note text not null default '',
  created_by text not null default '',
  created_at_ms bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_payouts_user_id on public.payout_records (user_id);
create index if not exists idx_payouts_created_at_ms on public.payout_records (created_at_ms desc);

-- Lock down direct public/anon browser access via RLS.
-- Our backend server authenticates Firebase ID tokens and writes using the server-only service_role key.
alter table public.users enable row level security;
alter table public.follows enable row level security;
alter table public.posts enable row level security;
alter table public.stories enable row level security;
alter table public.messages enable row level security;
alter table public.conversation_cursors enable row level security;
alter table public.notes enable row level security;
alter table public.verification_requests enable row level security;
alter table public.announcements enable row level security;
alter table public.app_config enable row level security;
alter table public.app_guides enable row level security;
alter table public.payout_records enable row level security;
