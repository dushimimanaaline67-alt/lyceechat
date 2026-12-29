import {
  getDatabase,
  onDisconnect,
  onValue,
  ref,
  remove,
  serverTimestamp as rtdbServerTimestamp,
  set,
  type Database,
} from 'firebase/database';
import { app } from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';

export interface RealtimePresenceEntry {
  online: boolean;
  lastChanged: number;
}

const TYPING_STALE_MS = 6_000;
const TYPING_DEBOUNCE_MS = 350;

let cachedDb: Database | null | undefined;

export function getRealtimeDatabaseUrl(): string {
  const fromEnv =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_FIREBASE_DATABASE_URL || '').trim()
      : '';
  if (fromEnv && /^https:\/\/.+\.(firebaseio\.com|firebasedatabase\.app)\/?$/i.test(fromEnv)) {
    return fromEnv;
  }
  const fromCfg = String(
    (firebaseConfig as { databaseURL?: string }).databaseURL || ''
  ).trim();
  if (fromCfg && /^https:\/\/.+\.(firebaseio\.com|firebasedatabase\.app)\/?$/i.test(fromCfg)) {
    return fromCfg;
  }
  return '';
}

export function isRealtimeDatabaseConfigured(): boolean {
  return Boolean(getRealtimeDatabaseUrl());
}

function getRtdb(): Database | null {
  if (cachedDb !== undefined) return cachedDb;
  const url = getRealtimeDatabaseUrl();
  if (!url) {
    cachedDb = null;
    return null;
  }
  try {
    cachedDb = getDatabase(app, url);
  } catch (err) {
    console.warn('Realtime Database initialization skipped:', err);
    cachedDb = null;
  }
  return cachedDb;
}

/**
 * Deterministic conversation key shared across Firestore cursors and RTDB typing nodes.
 */
export function buildPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

/**
 * Publishes ephemeral online/offline presence + connection state into Firebase RTDB
 * using `.info/connected` and server-enforced `onDisconnect()`.
 * Generates ZERO Firestore writes.
 */
export function startRealtimePresence(uid: string): () => void {
  const rtdb = getRtdb();
  if (!rtdb || !uid) return () => {};

  const connectedRef = ref(rtdb, '.info/connected');
  const statusRef = ref(rtdb, `presence/${uid}`);
  const connId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const connRef = ref(rtdb, `connections/${uid}/${connId}`);

  let disposed = false;

  const unsubscribe = onValue(
    connectedRef,
    (snap) => {
      if (disposed || snap.val() !== true) return;
      onDisconnect(connRef)
        .remove()
        .catch(() => {});
      onDisconnect(statusRef)
        .set({ online: false, lastChanged: rtdbServerTimestamp() })
        .catch(() => {});

      set(connRef, true).catch(() => {});
      set(statusRef, { online: true, lastChanged: rtdbServerTimestamp() }).catch(() => {});
    },
    () => {
      // Silently ignore when RTDB rules/URL are temporarily unreachable
    }
  );

  return () => {
    disposed = true;
    unsubscribe();
    remove(connRef).catch(() => {});
    set(statusRef, { online: false, lastChanged: rtdbServerTimestamp() }).catch(() => {});
  };
}

/**
 * Subscribes to live online/offline presence across users from Firebase RTDB.
 */
export function subscribeRealtimePresence(
  onChange: (presenceMap: Record<string, RealtimePresenceEntry>) => void
): () => void {
  const rtdb = getRtdb();
  if (!rtdb) {
    onChange({});
    return () => {};
  }
  const presenceRoot = ref(rtdb, 'presence');
  return onValue(
    presenceRoot,
    (snap) => {
      const val = snap.val() as Record<string, { online?: unknown; lastChanged?: unknown }> | null;
      if (!val || typeof val !== 'object') {
        onChange({});
        return;
      }
      const next: Record<string, RealtimePresenceEntry> = {};
      Object.entries(val).forEach(([uid, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        next[uid] = {
          online: Boolean(entry.online),
          lastChanged: typeof entry.lastChanged === 'number' ? entry.lastChanged : 0,
        };
      });
      onChange(next);
    },
    () => {
      // Non-fatal fallback if RTDB is disabled or permission denied
    }
  );
}

/**
 * Tracks temporary connection status from Firebase RTDB (falls back to navigator.onLine).
 */
export function subscribeConnectionStatus(onChange: (connected: boolean) => void): () => void {
  const rtdb = getRtdb();
  if (!rtdb) {
    const emitBrowserOnline = () =>
      onChange(typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
    emitBrowserOnline();
    window.addEventListener('online', emitBrowserOnline);
    window.addEventListener('offline', emitBrowserOnline);
    return () => {
      window.removeEventListener('online', emitBrowserOnline);
      window.removeEventListener('offline', emitBrowserOnline);
    };
  }
  const connectedRef = ref(rtdb, '.info/connected');
  return onValue(
    connectedRef,
    (snap) => onChange(Boolean(snap.val())),
    () => onChange(typeof navigator !== 'undefined' ? navigator.onLine !== false : true)
  );
}

const typingTimers = new Map<string, number>();
const lastTypingSent = new Map<string, { typing: boolean; at: number }>();

/**
 * Debounced ephemeral typing indicator written strictly to Firebase RTDB (zero Firestore writes).
 */
export function setRealtimeTyping(myUid: string, peerId: string, isTyping: boolean): void {
  const rtdb = getRtdb();
  if (!rtdb || !myUid || !peerId || myUid === peerId) return;

  const pairId = buildPairId(myUid, peerId);
  const key = `${pairId}:${myUid}`;
  const typingRef = ref(rtdb, `typing/${pairId}/${myUid}`);

  const prevTimer = typingTimers.get(key);
  if (prevTimer) {
    window.clearTimeout(prevTimer);
    typingTimers.delete(key);
  }

  const prev = lastTypingSent.get(key);
  const now = Date.now();

  if (!isTyping) {
    if (prev && !prev.typing) return;
    lastTypingSent.set(key, { typing: false, at: now });
    remove(typingRef).catch(() => {});
    return;
  }

  // Throttle repeated `typing: true` updates to avoid chattiness while typing rapidly
  if (prev && prev.typing && now - prev.at < TYPING_STALE_MS - 2000) {
    return;
  }

  const timer = window.setTimeout(() => {
    typingTimers.delete(key);
    lastTypingSent.set(key, { typing: true, at: Date.now() });
    onDisconnect(typingRef)
      .remove()
      .catch(() => {});
    set(typingRef, { typing: true, updatedAt: rtdbServerTimestamp() }).catch(() => {});
  }, TYPING_DEBOUNCE_MS);
  typingTimers.set(key, timer);
}

export function clearRealtimeTypingTimers(): void {
  typingTimers.forEach((t) => window.clearTimeout(t));
  typingTimers.clear();
  lastTypingSent.clear();
}

/**
 * Subscribes to the peer's live typing state inside the currently open conversation.
 */
export function subscribePeerTyping(
  myUid: string,
  peerId: string,
  onChange: (isTyping: boolean) => void
): () => void {
  const rtdb = getRtdb();
  if (!rtdb || !myUid || !peerId || myUid === peerId) {
    onChange(false);
    return () => {};
  }
  const pairId = buildPairId(myUid, peerId);
  const peerTypingRef = ref(rtdb, `typing/${pairId}/${peerId}`);
  return onValue(
    peerTypingRef,
    (snap) => {
      const val = snap.val() as { typing?: unknown; updatedAt?: unknown } | null;
      if (!val || !val.typing) {
        onChange(false);
        return;
      }
      const updatedAt = typeof val.updatedAt === 'number' ? val.updatedAt : Date.now();
      onChange(Date.now() - updatedAt < TYPING_STALE_MS + 4000);
    },
    () => onChange(false)
  );
}
