import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpDown, Download, LifeBuoy, RefreshCw, Search, Users, X } from 'lucide-react';
import {
  EmptyState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import { fetchUsersDirectory, type QueryOutcome } from '@/src/lib/adminApi';
import { downloadCsv, formatDateShort, formatDateTime, shortenId } from '@/src/lib/utils';
import type { ManagedUser } from '@/src/types/admin';

type SortField = 'name' | 'createdAt' | 'status';

export function UsersPage() {
  const { isPreviewMode } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<ManagedUser[]> | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'unknown'>('all');
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedUser, setSelectedUser] = useState<ManagedUser | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const loadUsers = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode does not query live user accounts or invent placeholder users.',
        source: 'Firestore /users',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchUsersDirectory(100);
      setOutcome(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'createdAt' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const filtered = useMemo(() => {
    const rows = outcome?.data ?? [];
    const q = search.trim().toLowerCase();
    const matches = rows.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.uid.toLowerCase().includes(q) ||
        (u.displayName ?? '').toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q)
      );
    });
    return [...matches].sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'name') {
        return ((a.displayName ?? a.email ?? a.uid).localeCompare(b.displayName ?? b.email ?? b.uid)) * dir;
      }
      if (sortField === 'status') {
        return a.status.localeCompare(b.status) * dir;
      }
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return (ta - tb) * dir;
    });
  }, [outcome, search, statusFilter, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleExport = () => {
    downloadCsv(
      'digital-control-users.csv',
      ['UID', 'Display Name', 'Email', 'Provider', 'Status', 'Subscription', 'Created At', 'Last Active'],
      filtered.map((u) => [
        u.uid,
        u.displayName ?? '',
        u.email ?? '',
        u.provider,
        u.status,
        u.subscriptionTier ?? '',
        u.createdAt ?? '',
        u.lastActiveAt ?? '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Read-only account directory exposing safe administrative metadata only. Private device app lists, PINs, PIN hashes, and personal habit logs are strictly excluded."
        actions={
          <>
            <SecondaryButton
              type="button"
              onClick={handleExport}
              disabled={filtered.length === 0}
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void loadUsers()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Refresh</span>
            </SecondaryButton>
          </>
        }
      />

      {outcome && outcome.availability === 'permission_denied' && (
        <NoticeBanner
          tone="warning"
          title="Firestore access restricted"
          message={outcome.message}
        />
      )}

      {outcome && outcome.availability === 'error' && (
        <NoticeBanner
          tone="error"
          title="Unable to query /users"
          message={outcome.message}
        />
      )}

      <SectionCard
        title="Registered accounts"
        subtitle={
          outcome
            ? `${outcome.source} · ${filtered.length.toLocaleString()} matching record(s)`
            : 'Loading source status…'
        }
      >
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by UID, name, or email…"
              className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-sm text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0F121D] p-1 border border-[#272C40]">
            {(['all', 'active', 'suspended', 'unknown'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer transition-colors ${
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
          <LoadingSkeleton rows={5} />
        ) : paginated.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title={
              outcome?.availability === 'permission_denied'
                ? 'Authorized backend query required'
                : 'No user records to display'
            }
            description={
              outcome?.message ??
              'When your account has Owner read access to /users or the getUserDetails Cloud Function is deployed, real accounts appear here.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#272C40] text-[#80879E]">
                    <th className="pb-3 pr-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-[#F1F3F9] cursor-pointer"
                      >
                        <span>User</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="pb-3 pr-4 font-medium">UID</th>
                    <th className="pb-3 pr-4 font-medium">Provider</th>
                    <th className="pb-3 pr-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-[#F1F3F9] cursor-pointer"
                      >
                        <span>Status</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="pb-3 pr-4 font-medium">Subscription</th>
                    <th className="pb-3 pr-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('createdAt')}
                        className="inline-flex items-center gap-1 hover:text-[#F1F3F9] cursor-pointer"
                      >
                        <span>Created</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="pb-3 text-right font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222738]">
                  {paginated.map((user) => (
                    <tr key={user.uid} className="hover:bg-[#1F2333]/50">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-[#F1F3F9]">
                          {user.displayName ?? 'Unnamed user'}
                        </p>
                        <p className="text-[11px] text-[#80879E]">
                          {user.email ?? 'No email stored'}
                        </p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9] tabular-nums">
                        {shortenId(user.uid)}
                      </td>
                      <td className="py-3 pr-4 text-[#A5AAB9]">{user.provider}</td>
                      <td className="py-3 pr-4">
                        <StatusLabel
                          tone={
                            user.status === 'active'
                              ? 'operational'
                              : user.status === 'suspended'
                                ? 'error'
                                : 'neutral'
                          }
                          label={user.status === 'active' ? 'Active' : user.status === 'suspended' ? 'Suspended' : 'Unknown'}
                        />
                      </td>
                      <td className="py-3 pr-4 text-[#A5AAB9]">
                        {user.subscriptionTier ?? 'Not recorded'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9] tabular-nums">
                        {formatDateShort(user.createdAt)}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedUser(user)}
                          className="text-xs font-medium text-[#4B91FF] hover:text-[#7AB0FF] cursor-pointer"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#272C40] pt-4 text-xs text-[#A5AAB9]">
              <span className="tabular-nums">
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <SecondaryButton
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 text-xs min-h-[34px]"
                >
                  Previous
                </SecondaryButton>
                <SecondaryButton
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 text-xs min-h-[34px]"
                >
                  Next
                </SecondaryButton>
              </div>
            </div>
          </>
        )}
      </SectionCard>

      {/* Safe User Profile Drawer */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold text-[#F1F3F9]">
                  {selectedUser.displayName ?? 'Unnamed user'}
                </h2>
                <p className="truncate font-mono text-xs text-[#A5AAB9]">{selectedUser.uid}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close profile panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-xs">
              <div className="space-y-2.5 border-b border-[#272C40] pb-4">
                <p className="font-semibold text-[#F1F3F9]">1. Account overview</p>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Email</span>
                  <span className="text-[#F1F3F9] truncate">{selectedUser.email ?? 'Not stored'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Status</span>
                  <span className="capitalize text-[#F1F3F9]">{selectedUser.status}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Created</span>
                  <span className="font-mono text-[#A5AAB9]">{formatDateTime(selectedUser.createdAt)}</span>
                </div>
              </div>

              <div className="space-y-2.5 border-b border-[#272C40] pb-4">
                <p className="font-semibold text-[#F1F3F9]">2. Authentication</p>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Provider</span>
                  <span className="text-[#F1F3F9]">{selectedUser.provider}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Last recorded activity</span>
                  <span className="font-mono text-[#A5AAB9]">{formatDateTime(selectedUser.lastActiveAt)}</span>
                </div>
              </div>

              <div className="space-y-2.5 border-b border-[#272C40] pb-4">
                <p className="font-semibold text-[#F1F3F9]">3. Subscription &amp; support</p>
                <div className="flex justify-between gap-3">
                  <span className="text-[#80879E]">Recorded plan</span>
                  <span className="text-[#F1F3F9]">{selectedUser.subscriptionTier ?? 'Not implemented'}</span>
                </div>
                <SecondaryButton
                  type="button"
                  onClick={() => navigate(`/support?userId=${encodeURIComponent(selectedUser.uid)}`)}
                  className="mt-2 w-full"
                >
                  <LifeBuoy className="h-4 w-4" />
                  <span>View support cases for user</span>
                </SecondaryButton>
              </div>

              <div className="rounded-lg border border-[#272C40] bg-[#1F2333] p-3.5">
                <p className="font-medium text-[#F1F3F9]">Privacy boundary enforced</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#A5AAB9]">
                  This console intentionally does not query or display installed Android apps,
                  website block lists, PINs, PIN hashes, or private wellbeing habit records.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
