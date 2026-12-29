# LRUH Chat / Ikirezi App — Low-Write Firebase Migration Guide

This guide explains how to activate the hybrid **Firestore + Realtime Database + Local Cache** architecture safely with **zero data deletion** and full backward compatibility with existing collections.

---

## 1. Zero-Data-Loss Architecture Summary

| Layer | Responsibility | Write Behavior |
| :--- | :--- | :--- |
| **Firestore** | Permanent `messages`, `publicProfiles`, `posts`, `stories`, `follows`, `notes`, `announcements`, `conversationCursors`, monetization records | Messages are **write-once** on send; delivery/read status uses 1 monotonic `conversationCursors/{pairId}` doc per conversation pair instead of updating every message doc. |
| **Firebase Realtime Database** | Ephemeral online/offline `presence/{uid}`, `connections/{uid}/{connId}`, `typing/{pairId}/{uid}` | Server-enforced `onDisconnect()` cleanup. Generates **0 Firestore writes**. |
| **Local Cache (`localStorage`)** | Read-through conversation cache (`ikirezi_msg_cache_v3_{uid}`), drafts (`ikirezi_msg_drafts_v1`), offline outbox (`ikirezi_msg_outbox_v1_{uid}`), local-only viewed sets (`ikirezi_viewed_posts_v1_{uid}`, `ikirezi_viewed_stories_v1_{uid}`) | Fast reloads, offline composition, automatic reconnect retry queue (stops on quota/permanent errors). Never treated as permanent storage. |

---

## 2. Backward Compatibility (No Destructive Migration Needed)

- **Existing `messages` collection**: Untouched. Legacy messages that already have `delivered: true` or `seen: true` continue showing double white/green checkmarks. New messages remain write-once (`delivered: false`, `seen: false` on the message doc) and their live tick state is derived from `conversationCursors/{pairId}`.
- **Existing `publicProfiles`, `posts`, `stories`, `follows`**: Untouched. No fields removed or renamed.
- **Local message cache**: Automatically migrates read-through from `ikirezi_msg_cache_v2_{uid}` to `ikirezi_msg_cache_v3_{uid}` on first load without deleting existing data.
- **Monetization accuracy**: Post views are tracked locally for all posts (0 Firestore writes). Firestore `viewedBy` writes still occur **only** for `monetized === true` creators (excluding self-views), keeping `MonetizationModal` payouts exact.
- **Story views trade-off**: Story `seenBy` updates are now tracked strictly locally (0 Firestore writes). The story author's cross-device viewers list will not receive new viewers unless server tracking is re-enabled later.

---

## 3. Enabling Firebase Realtime Database (Project `summer-spirit-6c43l`)

Until Realtime Database is enabled and configured, `src/lib/realtimePresence.ts` safely no-ops (zero console errors, zero Firestore presence writes). To activate live RTDB presence, connection status, and typing indicators:

1. Open **Firebase Console** → Project `summer-spirit-6c43l` → **Build** → **Realtime Database** → **Create Database**.
2. Choose a region (e.g., `europe-west1` near `europe-west3`).
3. Deploy the provided security rules from `/database.rules.json`:
   - In the Firebase Console **Rules** tab, paste the contents of `database.rules.json` and click **Publish** (or run `firebase deploy --only database`).
4. Copy the database URL (e.g., `https://summer-spirit-6c43l-default-rtdb.europe-west1.firebasedatabase.app`).
5. Set the environment variable for your Vite build/hosting environment:
   ```env
   VITE_FIREBASE_DATABASE_URL=https://summer-spirit-6c43l-default-rtdb.europe-west1.firebasedatabase.app
   ```
6. Rebuild and redeploy the web app.

Once set, `startRealtimePresence`, `subscribeRealtimePresence`, `subscribeConnectionStatus`, and `setRealtimeTyping` activate automatically with `onDisconnect()` protection.

---

## 4. Recommended Firestore Composite Index (Optional, Faster Pagination)

`loadOlderConversationMessages` already includes a safe fallback query when the composite index is absent, so it works immediately. For fastest and lowest-read cursor pagination on long conversations, create this composite index in **Firebase Console → Firestore → Indexes**:

- Collection ID: `messages`
- Fields:
  1. `senderId` — Ascending
  2. `receiverId` — Ascending
  3. `createdAtMs` — Descending
- Query scope: Collection

---

## 5. Firestore Rules Verification

Rules for `/conversationCursors/{pairId}` enforce:
- Deterministic sorted `pairId` (`uidA__uidB` where `uidA < uidB`, length 3–258 chars).
- Participant-only `get` / `list` (plus admin `get`).
- Self-only monotonic updates to `deliveredAtMs[uid]` and `seenAtMs[uid]` (cannot decrease or overwrite the peer's cursor).
- Exact server timestamp `updatedAt == request.time`.
- Admin-only delete.

Always review both `firestore.rules` and `database.rules.json` before broad production rollout.
