import { useMemo } from 'react';
import {
  BadgeDollarSign,
  Eye,
  Heart,
  Repeat2,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import { timeAgo } from '../utils/media';
import type {
  MonetizationConfig,
  PayoutRecord,
  PostItem,
  UserProfile,
} from '../types';

export function MonetizationModal({
  open,
  user,
  posts,
  config,
  payouts,
  onClose,
}: {
  open: boolean;
  user: UserProfile;
  posts: PostItem[];
  config: MonetizationConfig;
  payouts: PayoutRecord[];
  onClose: () => void;
}) {
  const stats = useMemo(() => {
    const myPosts = posts.filter((p) => p.userId === user.id);
    const totalViews = myPosts.reduce((sum, p) => sum + (p.viewedBy?.length || 0), 0);
    const totalLikes = myPosts.reduce((sum, p) => sum + (p.likedBy?.length || 0), 0);
    const totalReposts = myPosts.reduce(
      (sum, p) => sum + Math.max(p.reposts || 0, p.repostedBy?.length || 0),
      0
    );
    const topPost = [...myPosts].sort(
      (a, b) => (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0)
    )[0] || null;

    const viewsEarned = Math.round(totalViews * config.ratePerView);
    const likesEarned = Math.round(totalLikes * config.ratePerLike);
    const isTopPostBonusEligible = Boolean(topPost && (topPost.viewedBy?.length || 0) > 0);

    // Check if this creator holds the highest-viewed post across the app
    const globalTopPost = [...posts].sort(
      (a, b) => (b.viewedBy?.length || 0) - (a.viewedBy?.length || 0)
    )[0];
    const hasGlobalTopPost = Boolean(
      isTopPostBonusEligible && globalTopPost && globalTopPost.userId === user.id
    );
    const bonusEarned = hasGlobalTopPost ? Math.round(config.topPostBonus) : 0;

    const totalEarned = viewsEarned + likesEarned + bonusEarned;
    const myPayouts = payouts
      .filter((r) => r.userId === user.id)
      .sort((a, b) => b.createdAt - a.createdAt);
    const totalPaid = myPayouts.reduce((sum, r) => sum + r.amount, 0);
    const balance = Math.max(0, totalEarned - totalPaid);

    return {
      postCount: myPosts.length,
      totalViews,
      totalLikes,
      totalReposts,
      topPost,
      viewsEarned,
      likesEarned,
      hasGlobalTopPost,
      bonusEarned,
      totalEarned,
      totalPaid,
      balance,
      myPayouts,
    };
  }, [posts, payouts, user.id, config]);

  if (!open || !user.monetized) return null;

  const fmt = (n: number) => `${Math.round(n).toLocaleString()} ${config.currency}`;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90vh] bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden modal-pop"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BadgeDollarSign className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                Monetization
              </h2>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                Approved Creator · @{user.username}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
            aria-label="Close monetization"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Balance summary */}
          <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-100">Balance Remaining</span>
              <Wallet className="w-4 h-4 text-emerald-200" />
            </div>
            <div className="font-display text-3xl font-bold tabular-nums tracking-tight">
              {fmt(stats.balance)}
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/20 text-xs">
              <div>
                <div className="text-emerald-100/90">Total Earned</div>
                <div className="font-bold tabular-nums mt-0.5">{fmt(stats.totalEarned)}</div>
              </div>
              <div>
                <div className="text-emerald-100/90">Total Paid</div>
                <div className="font-bold tabular-nums mt-0.5">{fmt(stats.totalPaid)}</div>
              </div>
            </div>
          </div>

          {/* Performance stats */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-3">
              <Eye className="w-4 h-4 text-[#0066FF] mx-auto mb-1" />
              <div className="font-display text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {stats.totalViews}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Views</div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-3">
              <Heart className="w-4 h-4 text-rose-500 mx-auto mb-1" />
              <div className="font-display text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {stats.totalLikes}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Likes</div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-3">
              <Repeat2 className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
              <div className="font-display text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {stats.totalReposts}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Reposts</div>
            </div>
          </div>

          {/* Calculation formula */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
            <div className="font-bold text-slate-900 dark:text-white">
              Earnings Breakdown
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                {stats.totalViews} views × {config.ratePerView} {config.currency}
              </span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {fmt(stats.viewsEarned)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                {stats.totalLikes} likes × {config.ratePerLike} {config.currency}
              </span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {fmt(stats.likesEarned)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-amber-500" />
                Top-viewed post bonus
              </span>
              <span
                className={`font-semibold ${
                  stats.hasGlobalTopPost
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400'
                }`}
              >
                {stats.hasGlobalTopPost ? fmt(stats.bonusEarned) : 'Not #1 yet'}
              </span>
            </div>
            {config.payoutNote && (
              <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {config.payoutNote}
              </p>
            )}
          </div>

          {/* Top post */}
          {stats.topPost && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                Your Most Viewed Post
              </h3>
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                {stats.topPost.media[0] && (
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-900 shrink-0">
                    {stats.topPost.media[0].type === 'video' ? (
                      <video
                        src={stats.topPost.media[0].src}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={stats.topPost.media[0].src}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                    {stats.topPost.caption || 'Media post'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {stats.topPost.viewedBy?.length || 0} views ·{' '}
                    {stats.topPost.likedBy.length} likes
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Payout History */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Payout History ({stats.myPayouts.length})
            </h3>
            {stats.myPayouts.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                No payouts recorded yet. Keep creating engaging posts!
              </p>
            ) : (
              <div className="space-y-2">
                {stats.myPayouts.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/60 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        +{Math.round(rec.amount).toLocaleString()} {rec.currency}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        {rec.note || 'Creator payout'}
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                      {timeAgo(rec.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
