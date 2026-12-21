import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import { APP_IDENTITY } from '@/src/config/constants';

interface ProvisionedAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

// Optional fallback: bundled when firebase-applet-config.json is present locally
// (e.g. AI Studio), safely omitted without breaking builds when only VITE_FIREBASE_*
// environment variables are configured (e.g. Cloudflare Pages).
const appletConfigModules = import.meta.glob<{ default?: ProvisionedAppletConfig } & ProvisionedAppletConfig>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const rawAppletModule = Object.values(appletConfigModules)[0];
const appletConfig: ProvisionedAppletConfig = rawAppletModule?.default ?? rawAppletModule ?? {};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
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

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || appletConfig.apiKey || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId || APP_IDENTITY.firebaseProjectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId || '',
  appId: env.VITE_FIREBASE_APP_ID || appletConfig.appId || '',
};

export const FIRESTORE_DATABASE_ID: string =
  env.VITE_FIRESTORE_DATABASE_ID ||
  appletConfig.firestoreDatabaseId ||
  APP_IDENTITY.firestoreDatabaseId;

export const FUNCTIONS_REGION: string =
  env.VITE_FIREBASE_FUNCTIONS_REGION || APP_IDENTITY.functionsRegion;

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId &&
    FIRESTORE_DATABASE_ID
);

export const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth: Auth = getAuth(app);
// Explicitly target the existing named Firestore database (never default).
export const db: Firestore = getFirestore(app, FIRESTORE_DATABASE_ID);
export const functions: Functions = getFunctions(app, FUNCTIONS_REGION);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ConnectionProbeResult {
  status: 'operational' | 'warning' | 'error';
  message: string;
  checkedAt: string;
  latencyMs: number;
  code?: string;
}

export async function testFirestoreConnection(): Promise<ConnectionProbeResult> {
  const started = performance.now();
  const checkedAt = new Date().toISOString();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      status: 'operational',
      message: 'Named Firestore database responded successfully.',
      checkedAt,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : undefined;
    const msg = error instanceof Error ? error.message : String(error);

    if (msg.toLowerCase().includes('the client is offline')) {
      return {
        status: 'error',
        message: 'Client appears offline or Firebase configuration cannot reach Firestore.',
        checkedAt,
        latencyMs,
        code,
      };
    }

    if (code === 'permission-denied') {
      return {
        status: 'operational',
        message: 'Firestore database reachable (probe document restricted by security rules as expected).',
        checkedAt,
        latencyMs,
        code,
      };
    }

    return {
      status: 'warning',
      message: msg,
      checkedAt,
      latencyMs,
      code,
    };
  }
}
