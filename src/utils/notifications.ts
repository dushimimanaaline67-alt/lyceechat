export interface NotificationPrefs {
  osEnabled: boolean;
  messages: boolean;
  likes: boolean;
  announcements: boolean;
}

const PREFS_KEY = 'ikirezi_notif_prefs_v1';
const SENT_IDS_KEY = 'ikirezi_notified_ids_v1';

export const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  osEnabled: true,
  messages: true,
  likes: true,
  announcements: true,
};

export function loadNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_NOTIF_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      osEnabled: parsed.osEnabled !== false,
      messages: parsed.messages !== false,
      likes: parsed.likes !== false,
      announcements: parsed.announcements !== false,
    };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function loadNotifiedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SENT_IDS_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.map(String).slice(-200) : []);
  } catch {
    return new Set();
  }
}

export function recordNotifiedId(id: string) {
  const set = loadNotifiedIds();
  set.add(id);
  try {
    localStorage.setItem(SENT_IDS_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // Ignore
  }
}

export async function showSystemNotification(params: {
  id: string;
  title: string;
  body: string;
  icon?: string;
  tag?: string;
  type?: 'message' | 'like' | 'comment' | 'announcement';
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const icon = params.icon || '/pwa-192x192.png';
  const badge = '/pwa-192x192.png';

  // Prefer Service Worker registration so Android/installed PWAs show lock-screen & home-screen alerts
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const options: NotificationOptions & {
        vibrate?: number[];
        renotify?: boolean;
        actions?: { action: string; title: string; type?: 'button' | 'text'; placeholder?: string }[];
      } = {
        body: params.body,
        icon,
        badge,
        tag: params.tag || params.id,
        renotify: true,
        vibrate: [120, 60, 120],
        data: { notifId: params.id, type: params.type || 'message' },
      };

      if (params.type === 'message') {
        options.actions = [
          { action: 'reply', title: 'Reply' },
          { action: 'like', title: 'Like' },
        ];
      } else if (params.type === 'like' || params.type === 'comment') {
        options.actions = [{ action: 'open', title: 'View Post' }];
      }

      await reg.showNotification(params.title, options);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon,
      tag: params.tag || params.id,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
