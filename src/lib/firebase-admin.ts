import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const projectId =
  firebaseConfig.projectId || process.env.GOOGLE_CLOUD_PROJECT || '';

if (!projectId) {
  throw new Error('Firebase projectId is missing in firebase-applet-config.json.');
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId });

export const adminAuth = getAuth(adminApp);
