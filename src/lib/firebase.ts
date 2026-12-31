import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseAuthSignOut,
  updatePassword,
  updateProfile,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const ADMIN_EMAIL = 'kwitondaapacifique@gmail.com';
export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      localCache: memoryLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const safeName = displayName.trim().slice(0, 80);
  if (safeName) {
    await updateProfile(credential.user, { displayName: safeName });
  }
  sendEmailVerification(credential.user).catch(() => {});
  return credential.user;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Please sign in first.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<User | null> {
  const user = auth.currentUser;
  if (!user) return null;
  await user.reload();
  await user.getIdToken(true);
  return auth.currentUser;
}

export async function signInWithGooglePopup(): Promise<{ user: User; idToken: string }> {
  const credential = await signInWithPopup(auth, googleProvider);
  const idToken = await credential.user.getIdToken();
  return { user: credential.user, idToken };
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in again before changing your password.');
  }
  if (!currentPassword) {
    throw new Error('Please enter your current password.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
  } catch (error) {
    const message = formatFirebaseAuthError(error);
    throw new Error(message || 'Could not update password.');
  }
}

export function subscribeToAuthState(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function firebaseSignOut(): Promise<void> {
  await firebaseAuthSignOut(auth);
}

export function formatFirebaseAuthError(error: unknown): string | null {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null;
    case 'auth/popup-blocked':
      return 'Pop-up blocked by browser. Please allow pop-ups and try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase sign-in. Add your Netlify domain in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is disabled in Firebase Console → Authentication → Sign-in method. Enable it there, or click Continue with Google below to sign in right away.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign in again before changing your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your administrator.';
    default:
      if (error instanceof Error && error.message) {
        return error.message.replace(/^Firebase:\s*/i, '');
      }
      return 'Authentication failed. Please try again.';
  }
}

const inflightSyncUserMeta = new Map<string, Promise<void>>();
const lastSyncedUserMeta = new Map<string, { displayName: string; combination: string }>();

export function clearUserMetaSyncCache(): void {
  inflightSyncUserMeta.clear();
  lastSyncedUserMeta.clear();
}

export async function syncUserMetaToFirestore(
  user: User,
  combination = ''
): Promise<void> {
  if (!user.uid || !user.email) return;
  const displayName = (user.displayName || user.email.split('@')[0] || 'Student').slice(0, 80);
  const safeCombo = combination.slice(0, 60);

  const cached = lastSyncedUserMeta.get(user.uid);
  if (cached && cached.displayName === displayName && cached.combination === safeCombo) {
    return;
  }

  const inflight = inflightSyncUserMeta.get(user.uid);
  if (inflight) {
    return inflight;
  }

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const run = (async () => {
    try {
      const existing = await getDocFromServer(ref).catch(() => getDoc(ref));
      if (!existing.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          displayName,
          email: user.email,
          combination: safeCombo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const data = existing.data();
        const prevName = String(data.displayName || '');
        const prevCombo = String(data.combination || '');
        if (prevName === displayName && prevCombo === safeCombo) {
          lastSyncedUserMeta.set(user.uid, { displayName, combination: safeCombo });
          return;
        }
        const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (prevName !== displayName) patch.displayName = displayName;
        if (prevCombo !== safeCombo) patch.combination = safeCombo;
        await updateDoc(ref, patch);
      }
      lastSyncedUserMeta.set(user.uid, { displayName, combination: safeCombo });
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'resource-exhausted') {
        console.warn('Firestore quota exceeded while syncing user metadata.');
        return;
      }
      if (code === 'permission-denied' || code === 'unauthenticated') {
        console.warn('Could not sync user metadata:', code);
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      inflightSyncUserMeta.delete(user.uid);
    }
  })();

  inflightSyncUserMeta.set(user.uid, run);
  return run;
}
