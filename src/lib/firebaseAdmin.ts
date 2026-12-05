import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

const DATABASE_ID = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || "insider-db";

let cachedAdminApp: App | null = null;
let cachedAdminDb: Firestore | null = null;

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) {
    throw new Error(
      "Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable. Generate a Service Account JSON in Firebase Console -> Project Settings -> Service accounts."
    );
  }
  const parsed = JSON.parse(raw);
  if (typeof parsed.private_key === "string") {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }
  return parsed;
}

export function getAdminDb(): Firestore {
  if (cachedAdminDb) return cachedAdminDb;

  if (!cachedAdminApp) {
    const existing = getApps();
    if (existing.length > 0) {
      cachedAdminApp = existing[0];
    } else {
      cachedAdminApp = initializeApp({
        credential: cert(getServiceAccount()),
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "insider-game-dc15",
      });
    }
  }

  cachedAdminDb = getFirestore(cachedAdminApp, DATABASE_ID);
  return cachedAdminDb;
}
