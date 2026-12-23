import { useState } from 'react';
import { Copy, Check, Eye, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import {
  NoticeBanner,
  PrimaryButton,
  SecondaryButton,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { IS_PREVIEW_MODE_ALLOWED, useAuth } from '@/src/context/AuthContext';
import { APP_IDENTITY } from '@/src/config/constants';

export function LoginView() {
  const {
    status,
    firebaseUser,
    statusMessage,
    signInWithGoogle,
    signOut,
    retryVerification,
    enterPreviewMode,
  } = useAuth();
  const [copiedUid, setCopiedUid] = useState(false);

  const handleCopyUid = async () => {
    if (!firebaseUser?.uid) return;
    try {
      await navigator.clipboard.writeText(firebaseUser.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes.
    }
  };

  const isBusy = status === 'loading' || status === 'verifying';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0C0E17] px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <BrandLogo size={48} />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[#F1F3F9]">
            {APP_IDENTITY.consoleName}
          </h1>
          <p className="mt-1.5 text-sm text-[#A5AAB9]">
            {APP_IDENTITY.tagline}
          </p>
        </div>

        <div className="rounded-2xl border border-[#272C40] bg-[#171A27] p-6 sm:p-7">
          {status === 'unauthorized' && firebaseUser ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#FFAF50]" />
                <div>
                  <h2 className="text-base font-semibold text-[#F1F3F9]">
                    Administrator verification required
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#A5AAB9]">
                    {statusMessage ??
                      'Your Google account signed in successfully, but no verified administrator record was returned.'}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-[#272C40] bg-[#1F2333] p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#80879E]">Signed in</span>
                  <span className="truncate font-medium text-[#F1F3F9]">
                    {firebaseUser.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#80879E]">Firebase UID</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUid()}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#3CCDDC] hover:text-[#7CEAF3] cursor-pointer"
                  >
                    <span className="truncate max-w-[165px]">{firebaseUser.uid}</span>
                    {copiedUid ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#80879E]">Database</span>
                  <span className="font-mono text-[11px] text-[#A5AAB9] truncate max-w-[180px]">
                    {APP_IDENTITY.firestoreDatabaseId}
                  </span>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#A5AAB9]">
                Owner access cannot be claimed from the browser. Provision your singleton{' '}
                <span className="font-mono text-[#F1F3F9]">/admins/{'{uid}'}</span> document via
                Firebase Console or the server-side bootstrap script documented in{' '}
                <span className="font-mono text-[#F1F3F9]">docs/ADMINISTRATOR_SECURITY.md</span>.
              </p>

              <div className="flex flex-col gap-2.5">
                <PrimaryButton
                  type="button"
                  onClick={() => void retryVerification()}
                  className="w-full"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Retry verification</span>
                </PrimaryButton>
                {IS_PREVIEW_MODE_ALLOWED && (
                  <SecondaryButton
                    type="button"
                    onClick={enterPreviewMode}
                    className="w-full"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Inspect console layout (no live data)</span>
                  </SecondaryButton>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#A5AAB9] hover:text-[#F1F3F9] py-2 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          ) : status === 'inactive' ? (
            <div className="space-y-4">
              <StatusLabel tone="error" label="Account deactivated" />
              <h2 className="text-base font-semibold text-[#F1F3F9]">
                Administrator access suspended
              </h2>
              <p className="text-xs leading-relaxed text-[#A5AAB9]">
                {statusMessage}
              </p>
              <SecondaryButton type="button" onClick={() => void signOut()} className="w-full">
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </SecondaryButton>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[#F1F3F9]">
                  Administrator sign in
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#A5AAB9]">
                  Restricted to verified Owner and Support Administrators of Digital Control. Public
                  registration is disabled.
                </p>
              </div>

              {status === 'error' && statusMessage && (
                <NoticeBanner
                  tone="error"
                  title="Authentication error"
                  message={statusMessage}
                />
              )}

              {status === 'unauthorized' && !firebaseUser && statusMessage && (
                <NoticeBanner
                  tone="warning"
                  title="Verification failed"
                  message={statusMessage}
                />
              )}

              {status === 'signed_out' && statusMessage && (
                <NoticeBanner tone="info" title="Notice" message={statusMessage} />
              )}

              <PrimaryButton
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={isBusy}
                className="w-full min-h-[44px]"
              >
                {isBusy ? (
                  <span>{status === 'verifying' ? 'Verifying administrator…' : 'Signing in…'}</span>
                ) : (
                  <span>Continue with Google</span>
                )}
              </PrimaryButton>

              {IS_PREVIEW_MODE_ALLOWED && (
                <div className="border-t border-[#272C40] pt-4">
                  <SecondaryButton
                    type="button"
                    onClick={enterPreviewMode}
                    disabled={isBusy}
                    className="w-full"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Inspect console layout (no live data)</span>
                  </SecondaryButton>
                  <p className="mt-2 text-center text-[11px] leading-relaxed text-[#80879E]">
                    Development-only read-only shell showing schema readiness, diagnostics, and
                    feature inventory without inventing user records or metrics.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1 text-center text-[11px] text-[#6F768C]">
          <p>
            {APP_IDENTITY.developer} · {APP_IDENTITY.developerIdentity}
          </p>
          <p className="font-mono">
            Project {APP_IDENTITY.firebaseProjectId} · Region {APP_IDENTITY.functionsRegion}
          </p>
        </div>
      </div>
    </div>
  );
}
