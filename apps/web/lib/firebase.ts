'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  GithubAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  type Auth,
} from 'firebase/auth';

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
};

let analyticsInitialized = false;

export function getFirebaseClient(config: FirebaseWebConfig): { app: FirebaseApp; auth: Auth } {
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = getAuth(app);

  if (typeof window !== 'undefined' && !analyticsInitialized && config.measurementId) {
    analyticsInitialized = true;
    import('firebase/analytics')
      .then(async ({ isSupported, getAnalytics }) => {
        if (await isSupported()) {
          getAnalytics(app);
        }
      })
      .catch(() => {
        // Analytics is optional; ignore in restricted/ad-blocked browsers.
      });
  }

  return { app, auth };
}

export {
  GoogleAuthProvider,
  GithubAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
};
