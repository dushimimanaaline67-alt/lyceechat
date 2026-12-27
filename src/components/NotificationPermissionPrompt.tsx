import { useState } from 'react';
import { Bell, X } from 'lucide-react';
import { requestNotificationPermission } from '../utils/notifications';

export function NotificationPermissionPrompt({
  open,
  onAllowed,
  onDismiss,
}: {
  open: boolean;
  onAllowed: () => void;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleAllow() {
    setBusy(true);
    try {
      const result = await requestNotificationPermission();
      if (result === 'granted') {
        onAllowed();
      } else {
        onDismiss();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 text-center space-y-4 modal-pop relative"
      >
        <button
          type="button"
          onClick={onDismiss}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0066FF]/10 text-[#0066FF] dark:text-[#60A5FA] flex items-center justify-center">
          <Bell className="w-7 h-7" />
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
            Allow Notifications
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Turn on notifications so you get instant alerts for new messages, post likes, comments, and Lycée de Ruhango announcements.
          </p>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={handleAllow}
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold tap-bounce"
          >
            {busy ? 'Enabling...' : 'Allow Notifications'}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="w-full py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
