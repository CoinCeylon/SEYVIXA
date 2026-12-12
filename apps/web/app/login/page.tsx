import React from 'react';
import LoginClient from './LoginClient';
import type { FirebaseWebConfig } from '../../lib/firebase';

export const dynamic = 'force-dynamic';

function loadFirebaseWebConfig(): FirebaseWebConfig | null {
  const apiKey = process.env.FIREBASE_API_KEY?.trim();
  const authDomain = process.env.FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const storageBucket = process.env.FIREBASE_STORAGE_BUCKET?.trim();
  const messagingSenderId = process.env.FIREBASE_MESSAGING_SENDER_ID?.trim();
  const appId = process.env.FIREBASE_APP_ID?.trim();
  const measurementId = process.env.FIREBASE_MEASUREMENT_ID?.trim();

  if (!apiKey || !authDomain || !projectId || !storageBucket || !messagingSenderId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    ...(measurementId ? { measurementId } : {}),
  };
}

export default function LoginPage() {
  const firebaseConfig = loadFirebaseWebConfig();
  return <LoginClient firebaseConfig={firebaseConfig} />;
}
