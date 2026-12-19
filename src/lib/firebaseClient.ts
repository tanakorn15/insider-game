import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { initializeFirestore, getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const DATABASE_ID = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || "insider-db";

let cachedDb: Firestore | null = null;

export function getClientApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

/**
 * Returns the Firestore Enterprise Native instance ("insider-db").
 * Real-time `onSnapshot` listeners on `rooms/{roomCode}` are used strictly
 * because live multiplayer timer/signal sync across players requires sub-second updates.
 */
export function getClientDb(): Firestore {
  if (!cachedDb) {
    const app = getClientApp();
    try {
      cachedDb = initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
        },
        DATABASE_ID
      );
    } catch {
      // Fallback when Firestore was already initialized (e.g., Next.js HMR)
      cachedDb = getFirestore(app, DATABASE_ID);
    }
  }
  return cachedDb;
}
