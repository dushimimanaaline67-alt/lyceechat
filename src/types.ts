export const LYCEE_COMBINATIONS = [
  'Multimedia',
  'Computer System',
  'Fashion and Design',
  'Automobile Technology',
  'Tourism',
  'Food and Beverage',
  'Secondary 1',
  'Secondary 2',
  'Secondary 3',
] as const;

export type LyceeCombination = (typeof LYCEE_COMBINATIONS)[number];

export interface UserProfile {
  id: string;
  name: string;
  username: string;
  verified: boolean;
  monetized?: boolean;
  avatar: string;
  coverPhoto?: string | null;
  bio: string;
  age?: number | null;
  combination?: string;
  followers: string[];
  following: string[];
  lastActive: number;
  provider?: 'password' | 'google' | 'google_local';
  isAdmin?: boolean;
  email?: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  receiver: string;
  text: string;
  image?: string | null;
  imageExpired?: boolean;
  storagePath?: string | null;
  sticker?: string | null;
  replyTo?: string | null;
  time: string;
  createdAt: number;
  delivered?: boolean;
  deliveredAtMs?: number;
  seen?: boolean;
  seenAtMs?: number;
  deliveryPending?: boolean;
  deliveryFailed?: boolean;
}

export interface ChatThread {
  unread: number;
  messages: ChatMessage[];
}

export type NotificationType =
  | 'message'
  | 'story_reply'
  | 'like'
  | 'comment'
  | 'follow'
  | 'repost'
  | 'announcement'
  | 'verification';

export interface AppNotification {
  id: string;
  type: NotificationType;
  actorId: string;
  text: string;
  refId?: string | null;
  createdAt: number;
  read: boolean;
}

export interface Mailbox {
  chats: Record<string, ChatThread>;
  notifications: AppNotification[];
}

export type StoryPrivacy = 'contacts' | 'except' | 'only';

export type StoryFontId = 'modern' | 'serif' | 'bold' | 'script' | 'mono' | 'editorial';
export type StoryTextBgMode = 'none' | 'solid' | 'translucent' | 'pill';
export type StoryTextAlign = 'left' | 'center' | 'right';

export interface StoryTextLayer {
  id: string;
  kind: 'text';
  text: string;
  x: number; // normalized 0..1 relative to 9:16 canvas
  y: number; // normalized 0..1 relative to 9:16 canvas
  fontId: StoryFontId;
  bold: boolean;
  italic: boolean;
  fontSize: number; // px on 360px logical width baseline
  color: string;
  bgMode: StoryTextBgMode;
  bgColor: string;
  align: StoryTextAlign;
  rotation: number; // degrees
  shadow: boolean;
  scale: number;
  visible: boolean;
}

export type StoryStickerCategory =
  | 'emoji'
  | 'animated'
  | 'love'
  | 'funny'
  | 'celebration'
  | 'music'
  | 'location'
  | 'datetime';

export interface StoryStickerLayer {
  id: string;
  kind: 'sticker';
  category: StoryStickerCategory;
  stickerId: string;
  label: string;
  sublabel?: string;
  glyph?: string;
  accent?: string;
  animation?: 'pulse' | 'spin' | 'bounce' | 'float' | 'wave' | 'none';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  scale: number;
  rotation: number; // degrees
  visible: boolean;
}

export type StoryLayer = StoryTextLayer | StoryStickerLayer;

export interface StoryItem {
  id: string;
  userId: string;
  mediaType: 'image' | 'video';
  src: string;
  storagePath?: string | null;
  caption: string;
  createdAt: number;
  seenBy: string[];
  likedBy: string[];
  durationSec?: number;
  privacy?: StoryPrivacy;
  allowedUserIds?: string[];
  excludedUserIds?: string[];
  bgStyle?: string;
  musicLabel?: string;
  musicUrl?: string;
  musicStoragePath?: string | null;
  musicStartSec?: number;
  musicDurationSec?: number;
  hasMixedAudio?: boolean;
}

export interface PostMediaItem {
  type: 'image' | 'video';
  src: string;
  storagePath?: string | null;
}

export interface PostAudio {
  src: string;
  label: string;
  startSec: number;
  durationSec: number;
  storagePath?: string | null;
}

export interface PostPollOption {
  text: string;
  votes: number;
}

export interface PostPoll {
  question: string;
  options: PostPollOption[];
  votedBy: Record<string, number>;
}

export interface PostComment {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  sticker?: string | null;
  createdAt: number;
}

export interface PostItem {
  id: string;
  userId: string;
  location: string;
  media: PostMediaItem[];
  audio?: PostAudio | null;
  poll?: PostPoll | null;
  reactions: Record<string, string[]>;
  reposts: number;
  repostedBy?: string[];
  repostedFrom?: { userId: string; username: string } | null;
  pinned: boolean;
  caption: string;
  likedBy: string[];
  viewedBy?: string[];
  bookmarkedBy: string[];
  createdAt: number;
  comments: PostComment[];
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  priority: 'info' | 'urgent';
  authorId: string;
  authorName: string;
  createdAt: number;
}

export interface VerificationRequestItem {
  userId: string;
  userName: string;
  username: string;
  combination?: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export interface AppGuideItem {
  id: string;
  mediaType: 'image' | 'video';
  title: string;
  description: string;
  mediaUrl: string;
  storagePath?: string | null;
  createdAt: number;
}

export interface AppRulesConfig {
  rulesText: string;
  updatedAtMs: number;
}

export interface MonetizationConfig {
  ratePerView: number;
  ratePerLike: number;
  topPostBonus: number;
  currency: string;
  payoutNote: string;
  updatedAtMs: number;
}

export interface PayoutRecord {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  postId?: string;
  note: string;
  createdAt: number;
}

export interface AppStatePayload {
  users: Record<string, UserProfile>;
  stories: StoryItem[];
  posts: PostItem[];
  notes: Record<string, string>;
  mailbox: Mailbox;
  onlineUserIds: string[];
  announcements?: AnnouncementItem[];
  verificationRequests?: VerificationRequestItem[];
}

export type AppTab = 'messages' | 'feed' | 'notifications' | 'explore' | 'profile' | 'admin';
