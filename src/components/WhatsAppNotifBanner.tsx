import { FormEvent, useState } from 'react';
import { Heart, MessageSquareText, Send, X } from 'lucide-react';
import { UserAvatar } from './BrandMark';

export interface BannerAlert {
  id: string;
  type: 'message' | 'like' | 'comment' | 'announcement';
  actorId: string;
  actorName: string;
  actorAvatar?: string;
  text: string;
  postId?: string;
}

export function WhatsAppNotifBanner({
  alert,
  onDismiss,
  onQuickReply,
  onQuickLike,
  onOpen,
}: {
  alert: BannerAlert | null;
  onDismiss: () => void;
  onQuickReply: (peerId: string, text: string) => Promise<void>;
  onQuickLike: (peerId: string) => Promise<void>;
  onOpen: (alert: BannerAlert) => void;
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  if (!alert) return null;

  async function handleSubmitReply(e: FormEvent) {
    e.preventDefault();
    if (!alert || !replyText.trim()) return;
    setSending(true);
    try {
      await onQuickReply(alert.actorId, replyText.trim());
      setReplyText('');
      setReplyOpen(false);
      onDismiss();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed top-3 inset-x-3 sm:left-auto sm:right-5 sm:w-96 z-[95] modal-pop">
      <div className="bg-white/95 dark:bg-[#151B2B]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-3.5 space-y-2.5">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => {
              onOpen(alert);
              onDismiss();
            }}
            className="flex items-start gap-3 min-w-0 flex-1 text-left"
          >
            <UserAvatar src={alert.actorAvatar} name={alert.actorName} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {alert.actorName}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
                {alert.text}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* WhatsApp-style quick actions */}
        <div className="flex items-center gap-2 pt-0.5">
          {alert.type === 'message' && (
            <>
              <button
                type="button"
                onClick={() => setReplyOpen((v) => !v)}
                className="flex-1 py-1.5 px-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                <span>Reply</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onQuickLike(alert.actorId);
                  onDismiss();
                }}
                className="py-1.5 px-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-[11px] font-semibold flex items-center justify-center gap-1"
              >
                <Heart className="w-3.5 h-3.5 fill-current" />
                <span>Like</span>
              </button>
            </>
          )}

          {(alert.type === 'like' || alert.type === 'comment' || alert.type === 'announcement') && (
            <button
              type="button"
              onClick={() => {
                onOpen(alert);
                onDismiss();
              }}
              className="flex-1 py-1.5 px-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold"
            >
              {alert.type === 'announcement' ? 'View Announcement' : 'View Post'}
            </button>
          )}
        </div>

        {/* Inline Quick Reply Box */}
        {replyOpen && alert.type === 'message' && (
          <form onSubmit={handleSubmitReply} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write quick reply..."
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
              autoFocus
            />
            <button
              type="submit"
              disabled={sending || !replyText.trim()}
              className="w-8 h-8 rounded-xl bg-[#0066FF] disabled:opacity-40 text-white flex items-center justify-center shrink-0"
              aria-label="Send reply"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
