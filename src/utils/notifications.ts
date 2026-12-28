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

function safeNotificationIcon(icon?: string): string {
  if (!icon) return '/pwa-192x192.png';
  if (icon.startsWith('https://') || icon.startsWith('http://') || icon.startsWith('/')) {
    return icon;
  }
  // Avoid passing large inline data: URIs to Service Worker notifications (causes silent drop on phones)
  return '/pwa-192x192.png';
}

let cachedFaviconBase: HTMLImageElement | null = null;
let faviconBaseLoading = false;
let lastFaviconBadgeCount = -1;

function drawFaviconBadge(count: number) {
  if (typeof document === 'undefined') return;
  if (count === lastFaviconBadgeCount) return;
  lastFaviconBadgeCount = count;

  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
  if (links.length === 0) {
    const created = document.createElement('link');
    created.rel = 'icon';
    created.type = 'image/png';
    created.href = '/pwa-192x192.png';
    document.head.appendChild(created);
    links.push(created);
  }

  links.forEach((link) => {
    if (!link.dataset.originalHref) {
      link.dataset.originalHref = link.getAttribute('href') || '/pwa-192x192.png';
    }
  });

  if (count <= 0) {
    links.forEach((link) => {
      link.href = link.dataset.originalHref || '/pwa-192x192.png';
    });
    return;
  }

  const paint = (img: HTMLImageElement | null) => {
    try {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (img) {
        ctx.drawImage(img, 0, 0, size, size);
      } else {
        ctx.fillStyle = '#0066FF';
        ctx.beginPath();
        ctx.roundRect(0, 0, size, size, 14);
        ctx.fill();
      }

      const label = count > 99 ? '99+' : String(count);
      const badgeRadius = label.length > 2 ? 20 : label.length === 2 ? 18 : 16;
      const cx = size - badgeRadius;
      const cy = badgeRadius;

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, cy, badgeRadius + 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${label.length > 2 ? 18 : 22}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 1);

      const dataUrl = canvas.toDataURL('image/png');
      links.forEach((link) => {
        link.href = dataUrl;
      });
    } catch {
      // Ignore canvas errors
    }
  };

  if (cachedFaviconBase) {
    paint(cachedFaviconBase);
    return;
  }
  if (!faviconBaseLoading) {
    faviconBaseLoading = true;
    const img = new Image();
    img.onload = () => {
      cachedFaviconBase = img;
      paint(img);
    };
    img.onerror = () => {
      faviconBaseLoading = false;
      paint(null);
    };
    img.src = '/pwa-192x192.png';
  } else {
    paint(null);
  }
}

export async function updateAppIconBadge(count: number): Promise<void> {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.min(999, Math.floor(count)) : 0;

  // 1. Native PWA home-screen / dock / taskbar badge (Android, iOS 16.4+, Windows, macOS)
  if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & {
      setAppBadge?: (contents?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (safeCount > 0 && typeof nav.setAppBadge === 'function') {
        await nav.setAppBadge(safeCount);
      } else if (safeCount === 0 && typeof nav.clearAppBadge === 'function') {
        await nav.clearAppBadge();
      }
    } catch {
      // Unsupported or blocked by OS
    }
  }

  // 2. Desktop/mobile browser tab favicon badge
  drawFaviconBadge(safeCount);
}

export async function showSystemNotification(params: {
  id: string;
  title: string;
  body: string;
  icon?: string;
  tag?: string;
  actorId?: string;
  postId?: string;
  badgeCount?: number;
  type?: 'message' | 'like' | 'comment' | 'announcement';
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const icon = safeNotificationIcon(params.icon);
  const badge = '/pwa-192x192.png';
  const data = {
    notifId: params.id,
    type: params.type || 'message',
    actorId: params.actorId || '',
    postId: params.postId || '',
  };

  if (typeof params.badgeCount === 'number') {
    updateAppIconBadge(params.badgeCount).catch(() => {});
  }

  // Prefer Service Worker registration so Android/iOS/Desktop PWAs show home-screen & lock-screen alerts
  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
      ]);
      if (reg) {
        const baseOptions: NotificationOptions & {
          vibrate?: number[];
          renotify?: boolean;
          actions?: { action: string; title: string }[];
        } = {
          body: params.body,
          icon,
          badge,
          tag: params.tag || params.id,
          renotify: true,
          silent: false,
          vibrate: [140, 70, 140],
          data,
        };

        try {
          if (params.type === 'message') {
            baseOptions.actions = [
              { action: 'reply', title: 'Reply' },
              { action: 'like', title: 'Like' },
            ];
          } else if (params.type === 'like' || params.type === 'comment') {
            baseOptions.actions = [{ action: 'open', title: 'View Post' }];
          }
          await reg.showNotification(params.title, baseOptions);
          return true;
        } catch {
          // Retry without actions/vibrate (unsupported on some desktop/iOS browsers)
          await reg.showNotification(params.title, {
            body: params.body,
            icon,
            badge,
            tag: params.tag || params.id,
            data,
          });
          return true;
        }
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon,
      tag: params.tag || params.id,
      data,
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
