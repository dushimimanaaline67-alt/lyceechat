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
  avatar: string;
  coverPhoto?: string | null;
  bio: string;
  age?: number | null;
  combination?: string;
  followers: string[];
  following: string[];
  lastActive: number;
  provider?: 'password' | 'google' | 'google_local';
}

export interface ChatMessage {
  id: string;
  sender: string;
  receiver: string;
  text: string;
  image?: string | null;
  sticker?: string | null;
  replyTo?: string | null;
  time: string;
  createdAt: number;
  seen?: boolean;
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
  | 'repost';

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

export interface StoryItem {
  id: string;
  userId: string;
  mediaType: 'image' | 'video';
  src: string;
  caption: string;
  createdAt: number;
  seenBy: string[];
  likedBy: string[];
}

export interface PostMediaItem {
  type: 'image' | 'video';
  src: string;
}

export interface PostAudio {
  src: string;
  label: string;
  startSec: number;
  durationSec: number;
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
  repostedFrom?: { userId: string; username: string } | null;
  pinned: boolean;
  caption: string;
  likedBy: string[];
  bookmarkedBy: string[];
  createdAt: number;
  comments: PostComment[];
}

export interface AppStatePayload {
  users: Record<string, UserProfile>;
  stories: StoryItem[];
  posts: PostItem[];
  notes: Record<string, string>;
  mailbox: Mailbox;
  onlineUserIds: string[];
}

export type AppTab = 'messages' | 'feed' | 'notifications' | 'explore' | 'profile';
