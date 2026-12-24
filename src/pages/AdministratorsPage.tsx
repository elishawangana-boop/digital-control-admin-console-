import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, RefreshCw, Search, ShieldCheck, SlidersHorizontal, UserPlus, X } from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import {
  DEFAULT_SUPPORT_PERMISSIONS,
  PERMISSION_METADATA,
  ROLE_LABELS,
} from '@/src/config/constants';
import {
  fetchAdminInvites,
  fetchAdministrators,
  invokeCreateSupportAdmin,
  invokeDeactivateAdmin,
  invokeRevokeAdmin,
  invokeRevokeAdminInvite,
  invokeUpdateAdminPermissions,
  type QueryOutcome,
} from '@/src/lib/adminApi';
import {
  sanitizeSupportPermissions,
  SUPPORT_ASSIGNABLE_PERMISSIONS,
  validateSupportAdminInput,
} from '@/src/lib/validation';
import { formatDateTime, shortenId } from '@/src/lib/utils';
import type { AdminInvite, AdminProfile, PermissionKey } from '@/src/types/admin';

export function AdministratorsPage() {
  const { isPreviewMode } = useAuth();
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<AdminProfile[]> | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<PermissionKey[]>(DEFAULT_SUPPORT_PERMISSIONS);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; title: string; text: string } | null>(null);
  const [editingAdmin, setEditingAdmin] = useState<AdminProfile | null>(null);
  const [editingPerms, setEditingPerms] = useState<PermissionKey[]>([]);
  const [confirmSavePerms, setConfirmSavePerms] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    { type: 'toggle'; target: AdminProfile } | { type: 'revoke'; target: AdminProfile } | null
  >(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [pendingCancelInvite, setPendingCancelInvite] = useState<AdminInvite | null>(null);

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (outcome?.data ?? []).filter((admin) => {
      if (statusFilter === 'active' && !admin.active) return false;
      if (statusFilter === 'inactive' && admin.active) return false;
      if (!q) return true;
      return (
        admin.displayName.toLowerCase().includes(q) ||
        admin.email.toLowerCase().includes(q) ||
        admin.uid.toLowerCase().includes(q)
      );
    });
  }, [outcome, search, statusFilter]);

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(uid);
      setTimeout(() => setCopiedUid((prev) => (prev === uid ? null : prev)), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const loadAdmins = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode does not display fabricated administrator accounts.',
        source: 'Firestore /admins',
      });
      setInvites([]);
      return;
    }
    setLoading(true);
    try {
      const [result, inviteRes] = await Promise.all([
        fetchAdministrators(),
        fetchAdminInvites(),
      ]);
      setOutcome(result);
      setInvites(inviteRes.data);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const togglePerm = (perm: PermissionKey) => {
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const toggleEditingPerm = (perm: PermissionKey) => {
    setEditingPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const openPermissionEditor = (admin: AdminProfile) => {
    setEditingAdmin(admin);
    setEditingPerms(sanitizeSupportPermissions(admin.permissions));
    setFeedback(null);
  };

  const handleSavePermissions = async () => {
    if (!editingAdmin) return;
    setConfirmSavePerms(false);
    const cleaned = sanitizeSupportPermissions(editingPerms);
    if (cleaned.length === 0) {
      setFeedback({
        tone: 'error',
        title: 'Validation error',
        text: 'Select at least one permitted Support permission.',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await invokeUpdateAdminPermissions({
        targetUid: editingAdmin.uid,
        permissions: cleaned,
      });
      setFeedback({
        tone: 'success',
        title: 'Permissions updated',
        text: `Updated least-privilege permissions for ${editingAdmin.displayName}.`,
      });
      setEditingAdmin(null);
      await loadAdmins();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Update failed',
        text: error instanceof Error ? error.message : 'Unable to update administrator permissions.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) return;
    const validationError = validateSupportAdminInput({
      email,
      displayName,
      permissions: selectedPerms,
    });
    if (validationError) {
      setFeedback({ tone: 'error', title: 'Validation error', text: validationError });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await invokeCreateSupportAdmin({
        email: email.trim().toLowerCase(),
        displayName: displayName.trim(),
        permissions: sanitizeSupportPermissions(selectedPerms),
      });
      setEmail('');
      setDisplayName('');
      setSelectedPerms(DEFAULT_SUPPORT_PERMISSIONS);
      if (res.status === 'invited') {
        setFeedback({
          tone: 'success',
          title: 'Support invite saved',
          text: 'They have not signed in yet, so a pending invite was created. The moment they sign in once with Google, their Support access activates automatically.',
        });
      } else {
        setFeedback({
          tone: 'success',
          title: 'Support Administrator created',
          text: 'Provisioned immediately without assigning the Android custom admin: true claim.',
        });
      }
      await loadAdmins();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Provisioning failed',
        text:
          error instanceof Error
            ? error.message
            : 'Unable to create Support Administrator.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    setBusy(true);
    setFeedback(null);
    try {
      if (action.type === 'toggle') {
        await invokeDeactivateAdmin({
          targetUid: action.target.uid,
          active: !action.target.active,
        });
        setFeedback({
          tone: 'success',
          title: action.target.active ? 'Administrator deactivated' : 'Administrator reactivated',
          text: `${action.target.displayName} status updated server-side.`,
        });
      } else {
        await invokeRevokeAdmin({ targetUid: action.target.uid });
        setFeedback({
          tone: 'success',
          title: 'Access revoked',
          text: `${action.target.displayName} removed from the active administrator registry.`,
        });
      }
      await loadAdmins();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Action failed',
        text: error instanceof Error ? error.message : 'Unable to modify administrator account.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelInvite = async () => {
    if (!pendingCancelInvite) return;
    const target = pendingCancelInvite;
    setPendingCancelInvite(null);
    setBusy(true);
    setFeedback(null);
    try {
      await invokeRevokeAdminInvite({ inviteId: target.inviteId });
      setFeedback({
        tone: 'success',
        title: 'Invite cancelled',
        text: `Pending invite for ${target.email} was cancelled.`,
      });
      await loadAdmins();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Cancel failed',
        text: error instanceof Error ? error.message : 'Unable to cancel invite.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administrators"
        description="Owner-only registry managing least-privilege Support Administrators. Support accounts never receive the powerful Android admin: true custom claim."
        actions={
          <SecondaryButton type="button" onClick={() => void loadAdmins()} disabled={loading}>
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            <span>Refresh</span>
          </SecondaryButton>
        }
      />

      {feedback && (
        <NoticeBanner tone={feedback.tone} title={feedback.title} message={feedback.text} />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          title="Add Support Administrator"
          subtitle="Works even if they haven't signed in yet — access activates on their first Google sign-in"
        >
          <form onSubmit={(e) => void handleCreateSupport(e)} className="space-y-4 text-xs">
            <label className="block space-y-1.5">
              <span className="font-medium text-[#A5AAB9]">Full name</span>
              <input
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Support team member"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-[#A5AAB9]">Verified Google email</span>
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="support@example.com"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
              />
            </label>

            <div className="space-y-2 border-t border-[#272C40] pt-3">
              <p className="font-medium text-[#A5AAB9]">Permitted Support permissions</p>
              {SUPPORT_ASSIGNABLE_PERMISSIONS.map((perm) => (
                <label
                  key={perm}
                  className="flex items-start gap-2.5 rounded-lg border border-[#272C40] bg-[#1F2333]/60 p-2.5 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPerms.includes(perm)}
                    onChange={() => togglePerm(perm)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[#9164FF]"
                  />
                  <span>
                    <span className="block font-medium text-[#F1F3F9]">
                      {PERMISSION_METADATA[perm].label}
                    </span>
                    <span className="block text-[11px] text-[#80879E]">
                      {PERMISSION_METADATA[perm].description}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <PrimaryButton
              type="submit"
              disabled={busy || isPreviewMode || selectedPerms.length === 0}
              className="w-full"
            >
              <UserPlus className="h-4 w-4" />
              <span>{busy ? 'Creating…' : 'Create Support Admin'}</span>
            </PrimaryButton>
          </form>
        </SectionCard>

        <SectionCard
          title="Administrator registry"
          subtitle="Singleton Owner + scoped Support Administrators · /admins"
          className="lg:col-span-2"
        >
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F768C]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, or UID…"
                className="h-9 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-[#272C40] bg-[#0F121D] p-1 w-fit">
              {(['all', 'active', 'inactive'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                    statusFilter === status
                      ? 'bg-[#1F2333] text-[#F1F3F9]'
                      : 'text-[#80879E] hover:text-[#F1F3F9]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : !outcome || filteredAdmins.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="h-6 w-6" />}
              title="No administrator records returned"
              description={
                outcome?.data.length
                  ? 'No administrators match the current search or status filter.'
                  : outcome?.message ??
                    'Bootstrap the singleton Owner document server-side and deploy the admin management Cloud Functions to list and manage administrators here.'
              }
            />
          ) : (
            <div className="divide-y divide-[#222738] text-xs">
              {filteredAdmins.map((admin) => (
                <div
                  key={admin.uid}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F1F3F9]">
                        {admin.displayName}
                      </span>
                      <span className="text-[#6F768C]">·</span>
                      <span className="text-[#B599FF] font-medium">
                        {ROLE_LABELS[admin.role]}
                      </span>
                    </div>
                    <p className="text-[#A5AAB9]">{admin.email}</p>
                    <p className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#6F768C]">
                      <button
                        type="button"
                        onClick={() => void handleCopyUid(admin.uid)}
                        className="inline-flex items-center gap-1 text-[#3CCDDC] hover:text-[#7CEAF3] cursor-pointer"
                      >
                        <span>{shortenId(admin.uid)}</span>
                        {copiedUid === admin.uid ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                      <span>·</span>
                      <span>{admin.permissions.length} permission(s)</span>
                      <span>·</span>
                      <span>Last login {formatDateTime(admin.lastLoginAt)}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <StatusLabel
                      tone={admin.active ? 'operational' : 'error'}
                      label={admin.active ? 'Active' : 'Inactive'}
                    />
                    {admin.role === 'support' && !isPreviewMode && (
                      <>
                        <button
                          type="button"
                          onClick={() => openPermissionEditor(admin)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#4B91FF] hover:underline cursor-pointer"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span>Permissions</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingAction({ type: 'toggle', target: admin })}
                          className="text-xs font-medium text-[#FFAF50] hover:underline cursor-pointer"
                        >
                          {admin.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingAction({ type: 'revoke', target: admin })}
                          className="text-xs font-medium text-[#F56473] hover:underline cursor-pointer"
                        >
                          Revoke
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      {invites.length > 0 && (
        <SectionCard
          title="Pending invites"
          subtitle="Waiting for first Google sign-in — activates automatically with least-privilege Support permissions"
        >
          <div className="divide-y divide-[#222738] text-xs">
            {invites.map((invite) => (
              <div
                key={invite.inviteId}
                className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F1F3F9]">
                      {invite.displayName}
                    </span>
                    <span className="text-[#6F768C]">·</span>
                    <span className="font-medium text-[#FFAF50]">Pending first sign-in</span>
                  </div>
                  <p className="text-[#A5AAB9]">{invite.email}</p>
                  <p className="text-[11px] text-[#6F768C]">
                    {invite.permissions.length} Support permission(s)
                    {invite.createdAt ? ` · Invited ${formatDateTime(invite.createdAt)}` : ''}
                  </p>
                </div>
                {!isPreviewMode && (
                  <button
                    type="button"
                    onClick={() => setPendingCancelInvite(invite)}
                    className="self-start sm:self-center text-xs font-medium text-[#F56473] hover:underline cursor-pointer"
                  >
                    Cancel invite
                  </button>
                )}
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Edit Support Permissions Drawer */}
      {editingAdmin && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#F1F3F9]">
                  Edit Support permissions
                </h2>
                <p className="mt-0.5 text-xs text-[#A5AAB9] truncate">
                  {editingAdmin.displayName} · {editingAdmin.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close permission editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-xs">
              <p className="leading-relaxed text-[#A5AAB9]">
                Support Administrators are strictly limited to least-privilege support capabilities.
                Owner permissions and the Android <span className="font-mono text-[#F1F3F9]">admin: true</span> claim are never assigned.
              </p>

              {SUPPORT_ASSIGNABLE_PERMISSIONS.map((perm) => (
                <label
                  key={perm}
                  className="flex items-start gap-2.5 rounded-lg border border-[#272C40] bg-[#1F2333]/60 p-3 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={editingPerms.includes(perm)}
                    onChange={() => toggleEditingPerm(perm)}
                    className="mt-0.5 h-4 w-4 accent-[#9164FF]"
                  />
                  <span>
                    <span className="block font-medium text-[#F1F3F9]">
                      {PERMISSION_METADATA[perm].label}
                    </span>
                    <span className="block text-[11px] text-[#80879E]">
                      {PERMISSION_METADATA[perm].description}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="mt-auto flex justify-end gap-3 border-t border-[#272C40] pt-4">
              <SecondaryButton type="button" onClick={() => setEditingAdmin(null)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton
                type="button"
                disabled={busy || editingPerms.length === 0}
                onClick={() => setConfirmSavePerms(true)}
              >
                Review &amp; save
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSavePerms}
        title="Confirm permission update?"
        description={`Apply updated Support permissions (${editingPerms.join(', ')}) to ${editingAdmin?.displayName ?? 'this administrator'}? This change is logged in adminAuditLogs.`}
        confirmLabel="Save permissions"
        busy={busy}
        onCancel={() => setConfirmSavePerms(false)}
        onConfirm={() => void handleSavePermissions()}
      />

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.type === 'revoke'
            ? 'Revoke administrator access?'
            : pendingAction?.target.active
              ? 'Deactivate administrator account?'
              : 'Reactivate administrator account?'
        }
        description={
          pendingAction?.type === 'revoke'
            ? `Permanently revoke console access for ${pendingAction.target.displayName} (${pendingAction.target.email})? This action is recorded in adminAuditLogs.`
            : `Change active status for ${pendingAction?.target.displayName}? Deactivated accounts lose console access immediately.`
        }
        confirmLabel={
          pendingAction?.type === 'revoke'
            ? 'Revoke access'
            : pendingAction?.target.active
              ? 'Deactivate'
              : 'Reactivate'
        }
        destructive={pendingAction?.type === 'revoke' || Boolean(pendingAction?.target.active)}
        busy={busy}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirmAction()}
      />
      <ConfirmDialog
        open={Boolean(pendingCancelInvite)}
        title="Cancel pending invite?"
        description={`Cancel the pending Support Administrator invite for ${pendingCancelInvite?.displayName ?? ''} (${pendingCancelInvite?.email ?? ''})? They will not gain access when they sign in.`}
        confirmLabel="Cancel invite"
        destructive
        busy={busy}
        onCancel={() => setPendingCancelInvite(null)}
        onConfirm={() => void handleCancelInvite()}
      />
    </div>
  );
}
