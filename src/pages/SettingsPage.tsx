import { useState } from 'react';
import { Check, Copy, LogOut, RefreshCw } from 'lucide-react';
import {
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import {
  APP_IDENTITY,
  PERMISSION_METADATA,
  ROLE_LABELS,
} from '@/src/config/constants';

export function SettingsPage() {
  const { adminProfile, isPreviewMode, signOut, retryVerification } = useAuth();
  const [copiedUid, setCopiedUid] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const handleCopyUid = async () => {
    if (!adminProfile?.uid) return;
    try {
      await navigator.clipboard.writeText(adminProfile.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const handleReverify = async () => {
    if (isPreviewMode) return;
    setVerifying(true);
    try {
      await retryVerification();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Profile"
        description="View your verified administrator identity, assigned least-privilege permissions, and session details. Private authentication credentials are never exposed."
        actions={
          <>
            {!isPreviewMode && (
              <SecondaryButton
                type="button"
                onClick={() => void handleReverify()}
                disabled={verifying}
              >
                <RefreshCw className={verifying ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
                <span>Re-verify session</span>
              </SecondaryButton>
            )}
            <SecondaryButton type="button" onClick={() => void signOut()}>
              <LogOut className="h-4 w-4" />
              <span>{isPreviewMode ? 'Exit preview' : 'Sign out'}</span>
            </SecondaryButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard title="Administrator profile" subtitle="Verified from backend registry">
          <div className="divide-y divide-[#222738] text-xs">
            <div className="flex justify-between gap-4 py-3 first:pt-0">
              <span className="text-[#80879E]">Display name</span>
              <span className="font-medium text-[#F1F3F9]">{adminProfile?.displayName ?? '—'}</span>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Email</span>
              <span className="text-[#F1F3F9] truncate">{adminProfile?.email ?? '—'}</span>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Role</span>
              <span className="font-medium text-[#B599FF]">
                {isPreviewMode
                  ? 'Preview Shell (unverified)'
                  : adminProfile
                    ? ROLE_LABELS[adminProfile.role]
                    : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Account status</span>
              <StatusLabel
                tone={isPreviewMode ? 'warning' : adminProfile?.active ? 'operational' : 'error'}
                label={isPreviewMode ? 'Preview' : adminProfile?.active ? 'Active' : 'Inactive'}
              />
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Verification source</span>
              <span className="font-mono text-[11px] text-[#A5AAB9]">
                {adminProfile?.verificationSource ?? 'none'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 py-3 last:pb-0">
              <span className="text-[#80879E]">Firebase UID</span>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#3CCDDC] hover:text-[#7CEAF3] cursor-pointer"
              >
                <span className="truncate max-w-[180px]">{adminProfile?.uid ?? '—'}</span>
                {copiedUid ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Environment metadata"
          subtitle="Non-sensitive project identifiers"
        >
          <div className="divide-y divide-[#222738] text-xs">
            <div className="flex justify-between gap-4 py-3 first:pt-0">
              <span className="text-[#80879E]">Project ID</span>
              <span className="font-mono text-[11px] text-[#F1F3F9]">{APP_IDENTITY.firebaseProjectId}</span>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Firestore DB</span>
              <span className="font-mono text-[11px] text-[#A5AAB9] truncate max-w-[230px]">
                {APP_IDENTITY.firestoreDatabaseId}
              </span>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <span className="text-[#80879E]">Functions region</span>
              <span className="font-mono text-[11px] text-[#F1F3F9]">{APP_IDENTITY.functionsRegion}</span>
            </div>
            <div className="flex justify-between gap-4 py-3 last:pb-0">
              <span className="text-[#80879E]">Android App ID</span>
              <span className="font-mono text-[11px] text-[#A5AAB9] truncate max-w-[230px]">
                {APP_IDENTITY.androidApplicationId}
              </span>
            </div>
          </div>
        </SectionCard>
      </div>

      {adminProfile?.role === 'owner' && (
        <SectionCard
          title="Owner governance policy"
          subtitle="Active security boundaries enforced for Digital Control Admin"
        >
          <div className="divide-y divide-[#222738] text-xs">
            {[
              { label: 'Singleton Owner provisioning', value: 'Server-side CLI only (bootstrapOwner.ts)' },
              { label: 'Legacy admin: true claim isolation', value: 'Never granted to Support Administrators' },
              { label: 'Audit log immutability', value: 'Append-only backend writes; client deletes denied' },
              { label: 'Production deployment gate', value: 'Manual review required before rules/functions deploy' },
            ].map((row) => (
              <div key={row.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-medium text-[#F1F3F9]">{row.label}</span>
                <span className="text-[#A5AAB9]">{row.value}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Assigned permissions"
        subtitle="Backend-enforced capability list for this account"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(adminProfile?.permissions ?? []).map((perm) => (
            <div
              key={perm}
              className="rounded-lg border border-[#272C40] bg-[#1F2333]/60 px-4 py-3"
            >
              <p className="text-xs font-semibold text-[#F1F3F9]">
                {PERMISSION_METADATA[perm]?.label ?? perm}
              </p>
              <p className="mt-1 font-mono text-[11px] text-[#3CCDDC]">{perm}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
