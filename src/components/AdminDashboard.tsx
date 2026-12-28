import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeDollarSign,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  Heart,
  Image as ImageIcon,
  Megaphone,
  MessageSquareText,
  RefreshCw,
  Repeat2,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { timeAgo } from '../utils/media';
import {
  CHAT_TEXT_TTL_MS,
  MEDIA_POST_TTL_MS,
  STORY_TTL_MS,
} from '../utils/localState';
import {
  LYCEE_COMBINATIONS,
  type AnnouncementItem,
  type AppGuideItem,
  type ChatMessage,
  type Mailbox,
  type MonetizationConfig,
  type PayoutRecord,
  type PostItem,
  type StoryItem,
  type UserProfile,
  type VerificationRequestItem,
} from '../types';

type AdminSection =
  | 'overview'
  | 'users'
  | 'content'
  | 'monetization'
  | 'chats'
  | 'announcements'
  | 'rules';

export function AdminDashboard({
  currentUser,
  emailVerified,
  users,
  posts,
  stories,
  mailboxes,
  onlineUserIds,
  announcements,
  verificationRequests,
  appRulesText,
  appGuides,
  monetizationConfig,
  payoutRecords,
  onToggleUserMonetized,
  onSaveMonetizationConfig,
  onCreatePayout,
  onDeletePayout,
  onSaveAppRules,
  onUploadAppGuide,
  onDeleteAppGuide,
  onResendVerification,
  onRefreshVerification,
  onToggleUserVerified,
  onDecideVerification,
  onDeletePost,
  onDeleteStory,
  onDeleteChatMessage,
  onPublishAnnouncement,
  onDeleteAnnouncement,
  onDeleteUserAccount,
  onDeleteAllNonAdminAccounts,
  onRunCleanup,
}: {
  currentUser: UserProfile;
  emailVerified: boolean;
  users: Record<string, UserProfile>;
  posts: PostItem[];
  stories: StoryItem[];
  mailboxes: Record<string, Mailbox>;
  onlineUserIds: string[];
  announcements: AnnouncementItem[];
  verificationRequests: VerificationRequestItem[];
  appRulesText: string;
  appGuides: AppGuideItem[];
  monetizationConfig: MonetizationConfig;
  payoutRecords: PayoutRecord[];
  onToggleUserMonetized: (userId: string) => Promise<void>;
  onSaveMonetizationConfig: (cfg: Omit<MonetizationConfig, 'updatedAtMs'>) => Promise<void>;
  onCreatePayout: (payload: {
    userId: string;
    amount: number;
    postId?: string;
    note: string;
  }) => Promise<void>;
  onDeletePayout: (payoutId: string) => Promise<void>;
  onSaveAppRules: (text: string) => Promise<void>;
  onUploadAppGuide: (payload: {
    title: string;
    description: string;
    file: File;
  }) => Promise<void>;
  onDeleteAppGuide: (item: AppGuideItem) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  onToggleUserVerified: (userId: string) => void;
  onDecideVerification: (userId: string, status: 'approved' | 'rejected') => void;
  onDeletePost: (postId: string) => void;
  onDeleteStory: (storyId: string) => void;
  onDeleteChatMessage: (ownerId: string, peerId: string, messageId: string) => void;
  onPublishAnnouncement: (payload: {
    title: string;
    body: string;
    priority: 'info' | 'urgent';
  }) => Promise<void>;
  onDeleteAnnouncement: (id: string) => void;
  onDeleteUserAccount: (userId: string) => Promise<void>;
  onDeleteAllNonAdminAccounts: () => Promise<void>;
  onRunCleanup: () => Promise<{
    removedPosts: number;
    removedStories: number;
    removedMessages: number;
    expiredChatImages: number;
  }>;
}) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'info' | 'urgent'>('info');
  const [annBusy, setAnnBusy] = useState(false);
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [contentFilter, setContentFilter] = useState<'top' | 'posts' | 'stories' | 'media'>('top');
  const [topSort, setTopSort] = useState<'views' | 'likes'>('views');
  const [topMediaType, setTopMediaType] = useState<'all' | 'image' | 'video' | 'text'>('all');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resetAllBusy, setResetAllBusy] = useState(false);
  const [rulesDraft, setRulesDraft] = useState(appRulesText);
  const [rulesBusy, setRulesBusy] = useState(false);
  const [guideTitle, setGuideTitle] = useState('');
  const [guideDesc, setGuideDesc] = useState('');
  const [guideFile, setGuideFile] = useState<File | null>(null);
  const [guideBusy, setGuideBusy] = useState(false);

  // Monetization editor state
  const [ratePerView, setRatePerView] = useState(String(monetizationConfig.ratePerView));
  const [ratePerLike, setRatePerLike] = useState(String(monetizationConfig.ratePerLike));
  const [topPostBonus, setTopPostBonus] = useState(String(monetizationConfig.topPostBonus));
  const [currency, setCurrency] = useState(monetizationConfig.currency);
  const [payoutNote, setPayoutNote] = useState(monetizationConfig.payoutNote);
  const [cfgBusy, setCfgBusy] = useState(false);
  const [payoutUserId, setPayoutUserId] = useState<string | null>(null);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutPostId, setPayoutPostId] = useState('');
  const [payoutMemo, setPayoutMemo] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  useEffect(() => {
    setRulesDraft(appRulesText);
  }, [appRulesText]);

  useEffect(() => {
    setRatePerView(String(monetizationConfig.ratePerView));
    setRatePerLike(String(monetizationConfig.ratePerLike));
    setTopPostBonus(String(monetizationConfig.topPostBonus));
    setCurrency(monetizationConfig.currency);
    setPayoutNote(monetizationConfig.payoutNote);
  }, [monetizationConfig]);

  async function handleSaveRules(e: FormEvent) {
    e.preventDefault();
    if (!rulesDraft.trim()) return;
    setRulesBusy(true);
    try {
      await onSaveAppRules(rulesDraft.trim());
    } finally {
      setRulesBusy(false);
    }
  }

  function handleGuideFilePick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] || null;
    setGuideFile(f);
  }

  async function handleSubmitGuide(e: FormEvent) {
    e.preventDefault();
    if (!guideTitle.trim() || !guideFile) return;
    setGuideBusy(true);
    try {
      await onUploadAppGuide({
        title: guideTitle.trim(),
        description: guideDesc.trim(),
        file: guideFile,
      });
      setGuideTitle('');
      setGuideDesc('');
      setGuideFile(null);
    } finally {
      setGuideBusy(false);
    }
  }

  async function handleConfirmDeleteUser(userId: string) {
    setDeletingUserId(userId);
    try {
      await onDeleteUserAccount(userId);
      setConfirmDeleteUserId(null);
    } finally {
      setDeletingUserId(null);
    }
  }

  async function handleConfirmResetAll() {
    setResetAllBusy(true);
    try {
      await onDeleteAllNonAdminAccounts();
      setConfirmResetAll(false);
    } finally {
      setResetAllBusy(false);
    }
  }

  const userList = useMemo(() => Object.values(users), [users]);
  const pendingRequests = useMemo(
    () => verificationRequests.filter((r) => r.status === 'pending'),
    [verificationRequests]
  );

  // Deduplicate chat conversations across mailboxes so admin sees all messages cleanly
  const allThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        ownerId: string;
        peerId: string;
        messages: ChatMessage[];
      }
    >();
    Object.entries(mailboxes).forEach(([ownerId, box]) => {
      Object.entries(box.chats || {}).forEach(([peerId, thread]) => {
        const sortedKey = [ownerId, peerId].sort().join('__');
        const existing = map.get(sortedKey);
        if (!existing || thread.messages.length > existing.messages.length) {
          map.set(sortedKey, {
            key: sortedKey,
            ownerId,
            peerId,
            messages: [...thread.messages].sort((a, b) => a.createdAt - b.createdAt),
          });
        }
      });
    });
    return Array.from(map.values()).filter((t) => t.messages.length > 0);
  }, [mailboxes]);

  const totalMessages = useMemo(
    () => allThreads.reduce((sum, t) => sum + t.messages.length, 0),
    [allThreads]
  );

  const allMediaItems = useMemo(() => {
    const items: {
      id: string;
      sourceType: 'post' | 'story';
      sourceId: string;
      userId: string;
      mediaType: 'image' | 'video';
      src: string;
      createdAt: number;
    }[] = [];
    posts.forEach((p) => {
      p.media.forEach((m, idx) => {
        items.push({
          id: `${p.id}_${idx}`,
          sourceType: 'post',
          sourceId: p.id,
          userId: p.userId,
          mediaType: m.type,
          src: m.src,
          createdAt: p.createdAt,
        });
      });
    });
    stories.forEach((s) => {
      items.push({
        id: s.id,
        sourceType: 'story',
        sourceId: s.id,
        userId: s.userId,
        mediaType: s.mediaType,
        src: s.src,
        createdAt: s.createdAt,
      });
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  }, [posts, stories]);

  const retentionStats = useMemo(() => {
    const now = Date.now();
    const expiredPosts = posts.filter(
      (p) => !p.pinned && p.id !== 'p_welcome_lycee' && now - p.createdAt >= MEDIA_POST_TTL_MS
    ).length;
    const expiredStories = stories.filter(
      (s) => s.id !== 's_welcome_lycee' && now - s.createdAt >= STORY_TTL_MS
    ).length;
    let expiredMessages = 0;
    let expiredImages = 0;
    allThreads.forEach((t) => {
      t.messages.forEach((m) => {
        if (now - m.createdAt >= CHAT_TEXT_TTL_MS) expiredMessages += 1;
        else if (m.image && now - m.createdAt >= MEDIA_POST_TTL_MS) expiredImages += 1;
      });
    });
    return { expiredPosts, expiredStories, expiredMessages, expiredImages };
  }, [posts, stories, allThreads]);

  const comboBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    LYCEE_COMBINATIONS.forEach((c) => {
      counts[c] = 0;
    });
    let unassigned = 0;
    userList.forEach((u) => {
      if (u.combination && counts[u.combination] !== undefined) {
        counts[u.combination] += 1;
      } else {
        unassigned += 1;
      }
    });
    const rows: { name: string; count: number }[] = LYCEE_COMBINATIONS.map((name) => ({
      name,
      count: counts[name],
    }));
    if (unassigned > 0) rows.push({ name: 'Not set', count: unassigned });
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [userList]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return userList
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          (u.combination || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q)
      )
      .sort((a, b) => Number(Boolean(b.verified)) - Number(Boolean(a.verified)) || b.lastActive - a.lastActive);
  }, [userList, userSearch]);

  const activeThread = allThreads.find((t) => t.key === selectedThreadKey) || allThreads[0] || null;

  async function handleCleanup() {
    setCleanupBusy(true);
    try {
      await onRunCleanup();
    } finally {
      setCleanupBusy(false);
    }
  }

  async function handleSubmitAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setAnnBusy(true);
    try {
      await onPublishAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        priority: annPriority,
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPriority('info');
    } finally {
      setAnnBusy(false);
    }
  }

  const topPosts = useMemo(() => {
    const filtered = posts.filter((p) => {
      if (topMediaType === 'all') return true;
      if (topMediaType === 'text') return p.media.length === 0;
      if (topMediaType === 'video') return p.media.some((m) => m.type === 'video');
      return p.media.length > 0 && p.media.some((m) => m.type === 'image');
    });
    return filtered.sort((a, b) => {
      if (topSort === 'likes') {
        const diff = b.likedBy.length - a.likedBy.length;
        return diff !== 0 ? diff : (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0);
      }
      const diff = (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0);
      return diff !== 0 ? diff : b.likedBy.length - a.likedBy.length;
    });
  }, [posts, topMediaType, topSort]);

  const monetizedCreators = useMemo(() => {
    const globalTop = [...posts].sort(
      (a, b) => (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0)
    )[0];
    return userList
      .filter((u) => u.monetized)
      .map((u) => {
        const uPosts = posts.filter((p) => p.userId === u.id);
        const totalViews = uPosts.reduce((s, p) => s + (p.viewedBy?.length || 0), 0);
        const totalLikes = uPosts.reduce((s, p) => s + p.likedBy.length, 0);
        const topPost =
          [...uPosts].sort((a, b) => (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0))[0] ||
          null;
        const hasGlobalTop = Boolean(
          topPost && (topPost.viewedBy?.length || 0) > 0 && globalTop?.userId === u.id
        );
        const earned =
          Math.round(totalViews * monetizationConfig.ratePerView) +
          Math.round(totalLikes * monetizationConfig.ratePerLike) +
          (hasGlobalTop ? Math.round(monetizationConfig.topPostBonus) : 0);
        const paid = payoutRecords
          .filter((r) => r.userId === u.id)
          .reduce((s, r) => s + r.amount, 0);
        const balance = Math.max(0, earned - paid);
        return { user: u, totalViews, totalLikes, topPost, hasGlobalTop, earned, paid, balance };
      })
      .sort((a, b) => b.earned - a.earned);
  }, [userList, posts, payoutRecords, monetizationConfig]);

  async function handleSaveMonetization(e: FormEvent) {
    e.preventDefault();
    setCfgBusy(true);
    try {
      await onSaveMonetizationConfig({
        ratePerView: Math.max(0, Number(ratePerView || 0)),
        ratePerLike: Math.max(0, Number(ratePerLike || 0)),
        topPostBonus: Math.max(0, Number(topPostBonus || 0)),
        currency: currency.trim() || 'RWF',
        payoutNote: payoutNote.trim(),
      });
    } finally {
      setCfgBusy(false);
    }
  }

  async function handleSubmitPayout(e: FormEvent, userId: string) {
    e.preventDefault();
    const amt = Math.round(Number(payoutAmount || 0));
    if (amt <= 0) return;
    setPayoutBusy(true);
    try {
      await onCreatePayout({
        userId,
        amount: amt,
        postId: payoutPostId || '',
        note: payoutMemo.trim() || 'Top content reward payout',
      });
      setPayoutUserId(null);
      setPayoutAmount('');
      setPayoutPostId('');
      setPayoutMemo('');
    } finally {
      setPayoutBusy(false);
    }
  }

  const tabs: { id: AdminSection; label: string; icon: typeof BarChart3; badge?: number }[] = [
    { id: 'overview', label: 'Analytics', icon: BarChart3 },
    { id: 'users', label: 'Users & Verify', icon: Users, badge: pendingRequests.length },
    { id: 'content', label: 'Top & Media', icon: Trophy },
    { id: 'monetization', label: 'Monetize', icon: BadgeDollarSign, badge: monetizedCreators.length },
    { id: 'chats', label: 'Chats', icon: MessageSquareText, badge: totalMessages },
    { id: 'announcements', label: 'Announcements', icon: Megaphone, badge: announcements.length },
    { id: 'rules', label: 'Rules & Guide', icon: BookOpen, badge: appGuides.length },
  ];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#0066FF]" />
            <span>Ikirezi Admin Console</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Signed in as {currentUser.email || currentUser.name} · Full campus moderation & retention controls
          </p>
        </div>
        <button
          type="button"
          onClick={handleCleanup}
          disabled={cleanupBusy}
          className="px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 tap-bounce"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${cleanupBusy ? 'animate-spin' : ''}`} />
          <span>{cleanupBusy ? 'Cleaning...' : 'Clean Expired Data'}</span>
        </button>
      </div>

      {/* Verification notice for admin cloud sync */}
      {!emailVerified && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <p className="font-bold">Verify your admin email for full Firebase cloud sync</p>
              <p className="mt-0.5 opacity-90">
                Click the verification link sent to <strong>{currentUser.email}</strong> to unlock live Firestore admin rules for deleting content, verifying users, and broadcasting announcements.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResendVerification}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold tap-bounce"
            >
              Resend Email
            </button>
            <button
              type="button"
              onClick={onRefreshVerification}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-semibold tap-bounce"
            >
              I Verified
            </button>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-2 transition-colors tap-bounce ${
                active
                  ? 'bg-[#0066FF] text-white shadow-sm'
                  : 'bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW / ANALYTICS */}
      {section === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Total Users" value={userList.length} sub="Profiles kept permanently" />
            <StatCard label="Online Now" value={onlineUserIds.length} sub="Active sessions" accent="emerald" />
            <StatCard label="Posts & Stories" value={posts.length + stories.length} sub={`${posts.length} posts · ${stories.length} stories`} />
            <StatCard label="Chat Messages" value={totalMessages} sub={`${pendingRequests.length} pending verifications`} accent="amber" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Retention Policy card */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0066FF]" />
                <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Auto-Retention Policy
                </h2>
              </div>
              <div className="space-y-2.5 text-xs">
                <PolicyRow
                  label="User Profile Records"
                  rule="Permanent"
                  note="Never deleted"
                  badgeColor="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400"
                />
                <PolicyRow
                  label="Posts, Photos & Videos"
                  rule="10 Days"
                  note={`${retentionStats.expiredPosts} expired`}
                  badgeColor="bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA]"
                />
                <PolicyRow
                  label="Chat Attached Media"
                  rule="10 Days"
                  note={`${retentionStats.expiredImages} expired`}
                  badgeColor="bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA]"
                />
                <PolicyRow
                  label="Text Chat Messages"
                  rule="20 Days"
                  note={`${retentionStats.expiredMessages} expired`}
                  badgeColor="bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400"
                />
                <PolicyRow
                  label="Photo Stories"
                  rule="24 Hours"
                  note="Deleted automatically after 24h"
                  badgeColor="bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400"
                />
                <PolicyRow
                  label="Video Stories (max 10 MB)"
                  rule="12 Hours"
                  note={`${retentionStats.expiredStories} expired`}
                  badgeColor="bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400"
                />
              </div>
            </div>

            {/* Combination analytics */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0066FF]" />
                <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Users by Combination
                </h2>
              </div>
              <div className="space-y-2.5">
                {comboBreakdown.rows.map((r) => (
                  <div key={r.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300 font-medium">{r.name}</span>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums font-semibold">
                        {r.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0066FF] transition-all duration-300"
                        style={{ width: `${(r.count / comboBreakdown.max) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* USERS & VERIFICATION */}
      {section === 'users' && (
        <div className="space-y-5">
          {/* Pending requests */}
          <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#0066FF]" />
              <span>Verification Requests ({pendingRequests.length} pending)</span>
            </h2>
            {pendingRequests.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">
                No pending verification requests right now.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {pendingRequests.map((req) => (
                  <div key={req.userId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {req.userName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          @{req.username}
                          {req.combination ? ` · ${req.combination}` : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {req.reason || 'Requested official verification badge.'}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{timeAgo(req.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDecideVerification(req.userId, 'approved')}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 tap-bounce"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verify</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideVerification(req.userId, 'rejected')}
                        className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30 text-slate-700 dark:text-slate-200 hover:text-red-600 text-xs font-semibold flex items-center gap-1.5 tap-bounce"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All users list */}
          <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                All Registered Accounts ({filteredUsers.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                  />
                </div>
                {userList.some((u) => !u.isAdmin && u.id !== currentUser.id) && (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/70 text-xs font-semibold flex items-center gap-1.5 shrink-0 tap-bounce"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Keep Only Admin</span>
                  </button>
                )}
              </div>
            </div>

            {confirmResetAll && (
              <div className="mx-4 mt-3 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-red-800 dark:text-red-200 min-w-0">
                  <p className="font-bold">
                    Delete all {userList.filter((u) => !u.isAdmin && u.id !== currentUser.id).length} other account(s) from Firebase?
                  </p>
                  <p className="opacity-85 mt-0.5">
                    Removes all non-admin profiles, posts, stories, notes, and messages so everyone starts fresh. Your admin account (Lycée de Ruhango) is kept safe.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    disabled={resetAllBusy}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmResetAll}
                    disabled={resetAllBusy}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-semibold"
                  >
                    {resetAllBusy ? 'Deleting...' : 'Delete All Others'}
                  </button>
                </div>
              </div>
            )}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
              {filteredUsers.map((u) => {
                const online = onlineUserIds.includes(u.id);
                const isOfficial = Boolean(u.isAdmin || u.id === currentUser.id);
                const canDelete = !isOfficial;
                const confirming = confirmDeleteUserId === u.id;
                const deleting = deletingUserId === u.id;
                return (
                  <div key={u.id} className="px-4 py-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={u.avatar} name={u.name} size="sm" online={online} />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                            <span className="truncate">{u.name}</span>
                            {u.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                            {isOfficial && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA] text-[10px] font-bold">
                                Official Admin
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            @{u.username}
                            {u.combination ? ` · ${u.combination}` : ''}
                            {u.email ? ` · ${u.email}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isOfficial ? (
                          <span className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                            Verified Official
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onToggleUserVerified(u.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold tap-bounce ${
                                u.verified
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-red-50 hover:text-red-600'
                                  : 'bg-[#0066FF] hover:bg-[#1D4ED8] text-white'
                              }`}
                            >
                              {u.verified ? 'Revoke Badge' : 'Give Verified'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleUserMonetized(u.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 tap-bounce ${
                                u.monetized
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100'
                              }`}
                            >
                              <BadgeDollarSign className="w-3.5 h-3.5" />
                              <span>{u.monetized ? 'Monetized' : 'Monetize'}</span>
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(confirming ? null : u.id)}
                            disabled={deleting}
                            className="p-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-60 tap-bounce"
                            aria-label={`Delete account ${u.name}`}
                            title="Delete Account"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {confirming && canDelete && (
                      <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/35 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                        <div className="text-red-800 dark:text-red-200 min-w-0">
                          <p className="font-semibold">
                            Delete {u.name} (@{u.username}) permanently from Firebase?
                          </p>
                          <p className="opacity-85 mt-0.5">
                            Removes their profile, posts, stories, notes, and messages immediately. Their Auth login can also be removed in Firebase Console → Authentication → Users.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(null)}
                            disabled={deleting}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmDeleteUser(u.id)}
                            disabled={deleting}
                            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-semibold"
                          >
                            {deleting ? 'Deleting...' : 'Delete Account'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* POSTS, STORIES, TOP PERFORMING & MEDIA */}
      {section === 'content' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-xl w-fit">
            {(['top', 'posts', 'stories', 'media'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setContentFilter(tab)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors tap-bounce ${
                  contentFilter === tab
                    ? 'bg-white dark:bg-[#111622] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab === 'top'
                  ? 'Top Liked & Viewed'
                  : tab === 'posts'
                    ? `Posts (${posts.length})`
                    : tab === 'stories'
                      ? `Stories (${stories.length})`
                      : `All Media (${allMediaItems.length})`}
              </button>
            ))}
          </div>

          {contentFilter === 'top' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(['all', 'image', 'video', 'text'] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      onClick={() => setTopMediaType(mt)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize border transition-colors ${
                        topMediaType === mt
                          ? 'bg-[#0066FF] border-[#0066FF] text-white'
                          : 'bg-white dark:bg-[#111622] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {mt === 'all' ? 'All' : mt === 'image' ? 'Photos' : mt === 'video' ? 'Videos' : 'Text'}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTopSort('views')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
                      topSort === 'views'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white dark:bg-[#111622] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Most Viewed</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopSort('likes')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
                      topSort === 'likes'
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-white dark:bg-[#111622] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    <span>Most Liked</span>
                  </button>
                </div>
              </div>

              {topPosts.length === 0 ? (
                <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
                  No posts match this filter yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {topPosts.map((p, idx) => {
                    const author = users[p.userId];
                    const first = p.media[0];
                    const views = p.viewedBy?.length || 0;
                    const likes = p.likedBy.length;
                    const reposts = Math.max(p.reposts || 0, p.repostedBy?.length || 0);
                    return (
                      <div
                        key={p.id}
                        className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex items-center gap-3"
                      >
                        <div
                          className={`w-8 h-8 rounded-xl font-display font-bold text-xs flex items-center justify-center shrink-0 tabular-nums ${
                            idx === 0
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              : idx === 1
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                : 'bg-slate-100 dark:bg-slate-900 text-slate-500'
                          }`}
                        >
                          #{idx + 1}
                        </div>
                        {first && (
                          <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-900 shrink-0">
                            {first.type === 'video' ? (
                              <video src={first.src} className="w-full h-full object-cover" />
                            ) : (
                              <img src={first.src} alt="" className="w-full h-full object-cover" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white truncate">
                            <span className="truncate">{author?.name || 'Member'}</span>
                            {author?.verified && <VerifiedBadge className="w-3 h-3" />}
                            {author?.monetized && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                Monetized
                              </span>
                            )}
                            <span className="text-[10px] font-normal text-slate-400 uppercase">
                              · {first ? first.type : 'text'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {p.caption || 'No caption'}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold tabular-nums pt-0.5">
                            <span className="inline-flex items-center gap-1 text-[#0066FF] dark:text-[#60A5FA]">
                              <Eye className="w-3.5 h-3.5" /> {views} views
                            </span>
                            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                              <Heart className="w-3.5 h-3.5" /> {likes} likes
                            </span>
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <Repeat2 className="w-3.5 h-3.5" /> {reposts} reposts
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeletePost(p.id)}
                          className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 flex items-center justify-center shrink-0"
                          aria-label="Delete post"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {contentFilter === 'posts' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {posts.map((p) => {
                const author = users[p.userId];
                const first = p.media[0];
                return (
                  <div
                    key={p.id}
                    className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex gap-3 items-start"
                  >
                    {first && (
                      <div className="w-20 h-20 rounded-xl overflow-hidden bg-slate-900 shrink-0">
                        {first.type === 'video' ? (
                          <video src={first.src} className="w-full h-full object-cover" />
                        ) : (
                          <img src={first.src} alt="" className="w-full h-full object-cover" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                        <span>{author?.name || 'Member'}</span>
                        {author?.verified && <VerifiedBadge className="w-3 h-3" />}
                        <span className="text-slate-400 font-normal">· {timeAgo(p.createdAt)}</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {p.caption || 'No caption'}
                      </p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {p.viewedBy?.length || 0} views · {p.likedBy.length} likes · {p.comments.length} comments
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeletePost(p.id)}
                          className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 text-[11px] font-semibold flex items-center gap-1 tap-bounce"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {contentFilter === 'stories' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {stories.map((s) => {
                const author = users[s.userId];
                return (
                  <div
                    key={s.id}
                    className="relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 aspect-[3/4]"
                  >
                    {s.mediaType === 'video' ? (
                      <video src={s.src} className="w-full h-full object-cover" />
                    ) : (
                      <img src={s.src} alt="" className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 p-3 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-white truncate">
                          {author?.name || 'Member'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteStory(s.id)}
                          className="w-7 h-7 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center tap-bounce"
                          aria-label="Delete story"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-white/90 line-clamp-2">{s.caption || timeAgo(s.createdAt)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {contentFilter === 'media' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {allMediaItems.map((m) => (
                <div
                  key={m.id}
                  className="relative aspect-square rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  {m.mediaType === 'video' ? (
                    <video src={m.src} className="w-full h-full object-cover" />
                  ) : (
                    <img src={m.src} alt="" className="w-full h-full object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      m.sourceType === 'post'
                        ? onDeletePost(m.sourceId)
                        : onDeleteStory(m.sourceId)
                    }
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-red-600/90 hover:bg-red-700 text-white flex items-center justify-center tap-bounce"
                    aria-label="Delete media"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold capitalize">
                    {m.sourceType} · {timeAgo(m.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MONETIZATION & PAYOUT CALCULATOR */}
      {section === 'monetization' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <form
              onSubmit={handleSaveMonetization}
              className="lg:col-span-5 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
            >
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <BadgeDollarSign className="w-4 h-4 text-emerald-600" />
                <span>Earnings Calculation Rates</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Formula: (Views × Rate/View) + (Likes × Rate/Like) + #1 Most Viewed Bonus.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Rate per View</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={ratePerView}
                    onChange={(e) => setRatePerView(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Rate per Like</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={ratePerLike}
                    onChange={(e) => setRatePerLike(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Top Post Bonus</span>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={topPostBonus}
                    onChange={(e) => setTopPostBonus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Currency</span>
                  <input
                    type="text"
                    maxLength={12}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Payout Note for Creators</span>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                />
              </label>
              <button
                type="submit"
                disabled={cfgBusy}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>{cfgBusy ? 'Saving...' : 'Save Rates'}</span>
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Monetized Creators ({monetizedCreators.length})
                </h2>
                {monetizedCreators.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No monetized users yet. Enable Monetize for any account inside the Users & Verify tab.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {monetizedCreators.map((c) => {
                      const openForm = payoutUserId === c.user.id;
                      return (
                        <div
                          key={c.user.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar src={c.user.avatar} name={c.user.name} size="sm" />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                                  <span>{c.user.name}</span>
                                  {c.hasGlobalTop && <Trophy className="w-3.5 h-3.5 text-amber-500" />}
                                </div>
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  {c.totalViews} views · {c.totalLikes} likes
                                </div>
                              </div>
                            </div>
                            <div className="text-right tabular-nums">
                              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                Balance: {Math.round(c.balance).toLocaleString()} {monetizationConfig.currency}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Earned {Math.round(c.earned).toLocaleString()} · Paid {Math.round(c.paid).toLocaleString()}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (openForm) {
                                  setPayoutUserId(null);
                                } else {
                                  setPayoutUserId(c.user.id);
                                  setPayoutAmount(String(c.balance > 0 ? c.balance : Math.max(100, c.earned)));
                                  setPayoutPostId(c.topPost?.id || '');
                                  setPayoutMemo(c.hasGlobalTop ? 'Top-viewed post reward' : 'Creator payout');
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                            >
                              {openForm ? 'Close' : 'Record Payment'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleUserMonetized(c.user.id)}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-red-600 text-xs font-semibold"
                            >
                              Disable
                            </button>
                          </div>

                          {openForm && (
                            <form
                              onSubmit={(e) => handleSubmitPayout(e, c.user.id)}
                              className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2"
                            >
                              <input
                                type="number"
                                min="1"
                                required
                                value={payoutAmount}
                                onChange={(e) => setPayoutAmount(e.target.value)}
                                placeholder={`Amount (${monetizationConfig.currency})`}
                                className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                              <input
                                type="text"
                                maxLength={240}
                                value={payoutMemo}
                                onChange={(e) => setPayoutMemo(e.target.value)}
                                placeholder="Note (e.g. MoMo ref #...)"
                                className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                              <button
                                type="submit"
                                disabled={payoutBusy}
                                className="sm:col-span-2 py-2 rounded-lg bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold"
                              >
                                {payoutBusy ? 'Recording...' : `Confirm & Send Record (${monetizationConfig.currency})`}
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Recent Payout Records ({payoutRecords.length})
                </h3>
                {payoutRecords.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">No payouts recorded yet.</p>
                ) : (
                  <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                    {payoutRecords.map((rec) => {
                      const creator = users[rec.userId];
                      return (
                        <div
                          key={rec.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {creator?.name || 'Creator'} ·{' '}
                              <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {Math.round(rec.amount).toLocaleString()} {rec.currency}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {rec.note || 'Payout'} · {timeAgo(rec.createdAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeletePayout(rec.id)}
                            className="w-8 h-8 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500 flex items-center justify-center shrink-0"
                            aria-label="Delete payout record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CHATS MONITOR */}
      {section === 'chats' && (
        <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[420px]">
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
            {allThreads.length === 0 ? (
              <p className="p-6 text-xs text-slate-400 text-center">No chats recorded yet.</p>
            ) : (
              allThreads.map((t) => {
                const u1 = users[t.ownerId];
                const u2 = users[t.peerId];
                const active = activeThread?.key === t.key;
                const last = t.messages[t.messages.length - 1];
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSelectedThreadKey(t.key)}
                    className={`w-full p-3.5 text-left transition-colors ${
                      active ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {u1?.name || 'User'} ↔ {u2?.name || 'User'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {last?.text || (last?.image ? '[Photo]' : '[Sticker]')} · {t.messages.length} msgs
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <div className="md:col-span-8 p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
            {!activeThread ? (
              <p className="text-xs text-slate-400 text-center py-12">Select a conversation to inspect.</p>
            ) : (
              activeThread.messages.map((m) => {
                const sender = users[m.sender];
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-900 dark:text-white">
                        {sender?.name || 'User'}{' '}
                        <span className="text-slate-400 font-normal">· {timeAgo(m.createdAt)}</span>
                      </div>
                      {m.image && (
                        <img
                          src={m.image}
                          alt="Chat media"
                          className="max-w-[180px] max-h-[140px] rounded-lg object-cover mt-1"
                        />
                      )}
                      {m.imageExpired && (
                        <p className="text-[11px] italic text-slate-400">[Media removed after 10 days]</p>
                      )}
                      {m.text && <p className="text-xs text-slate-700 dark:text-slate-300">{m.text}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteChatMessage(activeThread.ownerId, activeThread.peerId, m.id)}
                      className="w-7 h-7 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500 flex items-center justify-center shrink-0"
                      aria-label="Delete message"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ANNOUNCEMENTS */}
      {section === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSubmitAnnouncement}
            className="lg:col-span-5 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#0066FF]" />
              <span>Broadcast Announcement</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every student and member on Ikirezi App will see this notice immediately on HOME and in Notifications.
            </p>
            <input
              type="text"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              maxLength={120}
              placeholder="Announcement title..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
              required
            />
            <textarea
              rows={4}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              maxLength={1500}
              placeholder="Write the message for all users..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAnnPriority('info')}
                className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  annPriority === 'info'
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-[#0066FF] text-[#0066FF]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Normal Notice
              </button>
              <button
                type="button"
                onClick={() => setAnnPriority('urgent')}
                className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  annPriority === 'urgent'
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-amber-700 dark:text-amber-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Urgent Notice
              </button>
            </div>
            <button
              type="submit"
              disabled={annBusy}
              className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 tap-bounce"
            >
              <Send className="w-4 h-4" />
              <span>{annBusy ? 'Publishing...' : 'Send to All Users'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
              Active Announcements ({announcements.length})
            </h2>
            {announcements.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No announcements published yet.</p>
            ) : (
              <div className="space-y-3">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-4 flex items-start justify-between gap-3 ${
                      a.priority === 'urgent'
                        ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#0066FF] dark:text-[#60A5FA]">
                          {a.priority}
                        </span>
                        <span className="text-[11px] text-slate-400">{timeAgo(a.createdAt)}</span>
                      </div>
                      <h3 className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">
                        {a.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap">
                        {a.body}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteAnnouncement(a.id)}
                      className="w-8 h-8 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500 flex items-center justify-center shrink-0"
                      aria-label="Delete announcement"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RULES & GUIDE MEDIA */}
      {section === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSaveRules}
            className="lg:col-span-6 bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#0066FF]" />
              <span>Ikirezi App Rules & Terms</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              These rules are visible to all users under Settings → Rules & Terms.
            </p>
            <textarea
              rows={12}
              value={rulesDraft}
              onChange={(e) => setRulesDraft(e.target.value)}
              maxLength={6000}
              className="w-full px-3.5 py-3 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
              required
            />
            <button
              type="submit"
              disabled={rulesBusy}
              className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{rulesBusy ? 'Saving...' : 'Save App Rules'}</span>
            </button>
          </form>

          <div className="lg:col-span-6 space-y-4">
            <form
              onSubmit={handleSubmitGuide}
              className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
            >
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#0066FF]" />
                <span>Add Guide Photo or Video</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Shyiraho amafoto cyangwa amavideo (max 10 MB) asobanura imikoreshereze ya app.
              </p>
              <input
                type="text"
                value={guideTitle}
                onChange={(e) => setGuideTitle(e.target.value)}
                maxLength={120}
                placeholder="Guide title (e.g. Uko bashyiraho Story)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                required
              />
              <textarea
                rows={2}
                value={guideDesc}
                onChange={(e) => setGuideDesc(e.target.value)}
                maxLength={600}
                placeholder="Short explanation (optional)"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
              />
              <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3 text-center text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#0066FF]">
                {guideFile ? `Selected: ${guideFile.name}` : 'Choose photo or video (max 10 MB)'}
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleGuideFilePick}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                disabled={guideBusy || !guideFile || !guideTitle.trim()}
                className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>{guideBusy ? 'Uploading...' : 'Upload Guide Media'}</span>
              </button>
            </form>

            <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Published Guides ({appGuides.length})
              </h3>
              {appGuides.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No guide photos/videos uploaded yet.</p>
              ) : (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {appGuides.map((g) => (
                    <div
                      key={g.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex items-start gap-3 p-2.5"
                    >
                      <div className="w-20 h-20 rounded-lg overflow-hidden bg-slate-950 shrink-0">
                        {g.mediaType === 'video' ? (
                          <video src={g.mediaUrl} className="w-full h-full object-cover" />
                        ) : (
                          <img src={g.mediaUrl} alt={g.title} className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {g.title}
                        </div>
                        {g.description && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                            {g.description}
                          </p>
                        )}
                        <div className="text-[10px] text-slate-400 mt-1 uppercase">{g.mediaType}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteAppGuide(g)}
                        className="w-8 h-8 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500 flex items-center justify-center shrink-0"
                        aria-label="Delete guide"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  accent = 'blue',
}: {
  label: string;
  value: number;
  sub: string;
  accent?: 'blue' | 'emerald' | 'amber';
}) {
  const color =
    accent === 'emerald'
      ? 'text-emerald-600 dark:text-emerald-400'
      : accent === 'amber'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-[#0066FF] dark:text-[#60A5FA]';
  return (
    <div className="bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`font-display text-2xl sm:text-3xl font-bold mt-1 tabular-nums ${color}`}>
        {value}
      </div>
      <div className="text-[11px] text-slate-400 mt-1">{sub}</div>
    </div>
  );
}

function PolicyRow({
  label,
  rule,
  note,
  badgeColor,
}: {
  label: string;
  rule: string;
  note: string;
  badgeColor: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-0">
      <div className="min-w-0">
        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{label}</div>
        <div className="text-[11px] text-slate-400">{note}</div>
      </div>
      <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${badgeColor}`}>
        {rule}
      </span>
    </div>
  );
}
