import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '@/src/lib/firebase';
import { fetchVerifiedAdminProfile } from '@/src/lib/adminApi';
import { OWNER_PERMISSIONS } from '@/src/config/constants';
import type { AdminProfile, AuthGateStatus, PermissionKey } from '@/src/types/admin';

interface AuthContextValue {
  status: AuthGateStatus;
  firebaseUser: User | null;
  adminProfile: AdminProfile | null;
  statusMessage: string | null;
  isPreviewMode: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  enterPreviewMode: () => void;
  retryVerification: () => Promise<void>;
  hasPermission: (permission: PermissionKey | 'always') => boolean;
}

export const IS_PREVIEW_MODE_ALLOWED = import.meta.env.DEV === true;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthGateStatus>('loading');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const verifyingUidRef = useRef<string | null>(null);

  const verifyUser = useCallback(async (user: User) => {
    if (verifyingUidRef.current === user.uid) return;
    verifyingUidRef.current = user.uid;
    setIsPreviewMode(false);
    setStatus('verifying');
    setStatusMessage('Verifying administrator identity with backend registry…');

    if (!user.emailVerified) {
      verifyingUidRef.current = null;
      setAdminProfile(null);
      setStatus('unauthorized');
      setStatusMessage('Your Google account email must be verified before accessing Digital Control Admin.');
      return;
    }

    try {
      const result = await fetchVerifiedAdminProfile(user.uid);
      if (result.profile) {
        if (!result.profile.active) {
          setAdminProfile(result.profile);
          setStatus('inactive');
          setStatusMessage('This administrator account is currently deactivated. Contact the Owner Administrator.');
          return;
        }
        setAdminProfile(result.profile);
        setStatus('authorized');
        setStatusMessage(result.message);
      } else {
        setAdminProfile(null);
        setStatus('unauthorized');
        setStatusMessage(result.message);
      }
    } catch (error) {
      setAdminProfile(null);
      setStatus('error');
      setStatusMessage(error instanceof Error ? error.message : 'Verification request failed.');
    } finally {
      verifyingUidRef.current = null;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        setFirebaseUser(user);
        if (!user) {
          setAdminProfile(null);
          setIsPreviewMode((prev) => {
            if (!prev) {
              setStatus('signed_out');
              setStatusMessage(null);
            }
            return prev;
          });
          return;
        }
        void verifyUser(user);
      },
      (error) => {
        setStatus('error');
        setStatusMessage(error.message);
      }
    );
    return unsubscribe;
  }, [verifyUser]);

  const signInWithGoogle = useCallback(async () => {
    setStatus('loading');
    setStatusMessage(null);
    setIsPreviewMode(false);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred?.user) {
        setFirebaseUser(cred.user);
        await verifyUser(cred.user);
      }
    } catch (error) {
      const message =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : error instanceof Error
            ? error.message
            : 'Sign-in failed.';
      if (message === 'auth/popup-closed-by-user') {
        setStatus('signed_out');
        setStatusMessage('Sign-in popup was closed before completion.');
        return;
      }
      if (message === 'auth/cancelled-popup-request') {
        setStatus('signed_out');
        setStatusMessage('Another sign-in popup was already open. Please tap Continue with Google once.');
        return;
      }
      if (message === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setStatus('error');
        setStatusMessage(
          `Domain "${host}" is not authorized for Google sign-in (auth/unauthorized-domain). Add it in Firebase Console → Authentication → Settings → Authorized domains.`
        );
        return;
      }
      if (message === 'auth/popup-blocked') {
        setStatus('error');
        setStatusMessage('Sign-in popup was blocked by the browser. Allow popups for this site and try again.');
        return;
      }
      setStatus('error');
      setStatusMessage(`Google sign-in error: ${message}`);
    }
  }, [verifyUser]);

  const signOut = useCallback(async () => {
    setIsPreviewMode(false);
    setAdminProfile(null);
    setStatusMessage(null);
    try {
      if (auth.currentUser) {
        await firebaseSignOut(auth);
      }
      setStatus('signed_out');
    } catch (error) {
      setStatus('error');
      setStatusMessage(error instanceof Error ? error.message : 'Failed to sign out.');
    }
  }, []);

  const enterPreviewMode = useCallback(() => {
    if (!IS_PREVIEW_MODE_ALLOWED) return;
    setIsPreviewMode(true);
    setAdminProfile({
      uid: 'preview-inspector',
      email: firebaseUser?.email ?? 'preview@local.invalid',
      displayName: firebaseUser?.displayName ?? 'Interface Preview',
      role: 'owner',
      active: true,
      permissions: OWNER_PERMISSIONS,
      verificationSource: 'preview_shell',
    });
    setStatus('preview');
    setStatusMessage('Viewing interface layout without live backend mutations or fabricated statistics.');
  }, [firebaseUser]);

  const retryVerification = useCallback(async () => {
    if (firebaseUser) {
      await verifyUser(firebaseUser);
    }
  }, [firebaseUser, verifyUser]);

  const hasPermission = useCallback(
    (permission: PermissionKey | 'always') => {
      if (permission === 'always') return true;
      if (!adminProfile || !adminProfile.active) return false;
      if (adminProfile.role === 'owner') return true;
      return adminProfile.permissions.includes(permission);
    },
    [adminProfile]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      firebaseUser,
      adminProfile,
      statusMessage,
      isPreviewMode,
      signInWithGoogle,
      signOut,
      enterPreviewMode,
      retryVerification,
      hasPermission,
    }),
    [
      status,
      firebaseUser,
      adminProfile,
      statusMessage,
      isPreviewMode,
      signInWithGoogle,
      signOut,
      enterPreviewMode,
      retryVerification,
      hasPermission,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
