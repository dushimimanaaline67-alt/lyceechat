import { AlertTriangle, Megaphone, X } from 'lucide-react';
import { timeAgo } from '../utils/media';
import type { AnnouncementItem } from '../types';

export function AnnouncementBanner({
  announcements,
  dismissedIds,
  onDismiss,
}: {
  announcements: AnnouncementItem[];
  dismissedIds: string[];
  onDismiss: (id: string) => void;
}) {
  const visible = announcements.filter((a) => !dismissedIds.includes(a.id));
  if (visible.length === 0) return null;

  return (
    <div className="space-y-2.5 mb-4">
      {visible.map((item) => {
        const urgent = item.priority === 'urgent';
        return (
          <div
            key={item.id}
            className={`rounded-2xl border p-3.5 sm:p-4 flex items-start gap-3 feed-card-in ${
              urgent
                ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70'
                : 'bg-blue-50/90 dark:bg-blue-950/35 border-blue-200 dark:border-blue-800/70'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                urgent
                  ? 'bg-amber-500 text-white'
                  : 'bg-[#0066FF] text-white'
              }`}
            >
              {urgent ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <Megaphone className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide ${
                    urgent
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-[#0066FF] dark:text-[#60A5FA]'
                  }`}
                >
                  {urgent ? 'Urgent Announcement' : 'Announcement'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  · {timeAgo(item.createdAt)}
                </span>
              </div>
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white mt-0.5">
                {item.title}
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-wrap">
                {item.body}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              className="w-8 h-8 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-slate-500 shrink-0 tap-bounce"
              aria-label="Dismiss announcement"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
