import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, ScrollText, Search, X } from 'lucide-react';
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
import { fetchAuditLogs, type QueryOutcome } from '@/src/lib/adminApi';
import { downloadCsv, formatDateTime, shortenId } from '@/src/lib/utils';
import type { AuditLogEntry } from '@/src/types/admin';

export function AuditLogsPage() {
  const { isPreviewMode } = useAuth();
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<AuditLogEntry[]> | null>(null);
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | 'success' | 'denied' | 'failure'>('all');
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode displays zero fabricated audit log entries.',
        source: 'Firestore /adminAuditLogs',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchAuditLogs(100);
      setOutcome(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (outcome?.data ?? []).filter((entry) => {
      if (resultFilter !== 'all' && entry.result !== resultFilter) return false;
      if (!q) return true;
      return (
        entry.eventId.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.targetResource.toLowerCase().includes(q) ||
        entry.actorUid.toLowerCase().includes(q) ||
        (entry.actorEmail ?? '').toLowerCase().includes(q)
      );
    });
  }, [outcome, search, resultFilter]);

  const handleExport = () => {
    downloadCsv(
      'digital-control-audit-logs.csv',
      ['Event ID', 'Timestamp', 'Actor UID', 'Actor Role', 'Action', 'Target Resource', 'Result'],
      filtered.map((e) => [
        e.eventId,
        e.timestamp ?? '',
        e.actorUid,
        e.actorRole,
        e.action,
        e.targetResource,
        e.result,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Immutable, append-only Owner log written exclusively by trusted backend functions. Client modification and deletion are strictly forbidden."
        actions={
          <>
            <SecondaryButton type="button" onClick={handleExport} disabled={filtered.length === 0}>
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void loadLogs()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Refresh</span>
            </SecondaryButton>
          </>
        }
      />

      {outcome && (outcome.availability === 'permission_denied' || outcome.availability === 'error') && (
        <NoticeBanner tone="warning" title="Audit log access" message={outcome.message} />
      )}

      <SectionCard
        title="Security & administrative trail"
        subtitle={`${filtered.length.toLocaleString()} event(s) · Source: Firestore /adminAuditLogs`}
      >
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search event ID, action, actor, or target…"
              className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-sm text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0F121D] p-1 border border-[#272C40]">
            {(['all', 'success', 'denied', 'failure'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setResultFilter(r)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                  resultFilter === r
                    ? 'bg-[#1F2333] text-[#F1F3F9]'
                    : 'text-[#80879E] hover:text-[#F1F3F9]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-6 w-6" />}
            title="No audit events recorded yet"
            description="Sensitive actions (admin creation, permission changes, deactivation, configuration updates, notification dispatch) will appear here once written by the europe-west2 Cloud Functions."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#272C40] text-[#80879E]">
                  <th className="pb-3 pr-4 font-medium">Timestamp</th>
                  <th className="pb-3 pr-4 font-medium">Action</th>
                  <th className="pb-3 pr-4 font-medium">Actor</th>
                  <th className="pb-3 pr-4 font-medium">Target</th>
                  <th className="pb-3 pr-4 font-medium">Result</th>
                  <th className="pb-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222738]">
                {filtered.map((entry) => (
                  <tr key={entry.eventId} className="hover:bg-[#1F2333]/50">
                    <td className="py-3 pr-4 font-mono text-[11px] tabular-nums text-[#A5AAB9] whitespace-nowrap">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[#F1F3F9]">{entry.action}</td>
                    <td className="py-3 pr-4">
                      <p className="text-[#F1F3F9]">{entry.actorEmail ?? shortenId(entry.actorUid)}</p>
                      <p className="text-[11px] text-[#80879E] capitalize">{entry.actorRole}</p>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9]">{entry.targetResource}</td>
                    <td className="py-3 pr-4">
                      <StatusLabel
                        tone={
                          entry.result === 'success'
                            ? 'operational'
                            : entry.result === 'denied'
                              ? 'warning'
                              : 'error'
                        }
                        label={entry.result}
                      />
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(entry)}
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
        )}
      </SectionCard>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <h2 className="font-mono text-sm font-semibold text-[#F1F3F9] break-all">
                  {selected.action}
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#80879E] break-all">
                  {selected.eventId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close audit detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-xs">
              <div className="divide-y divide-[#222738]">
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-[#80879E]">Timestamp</span>
                  <span className="font-mono text-[#F1F3F9]">{formatDateTime(selected.timestamp)}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-[#80879E]">Actor UID</span>
                  <span className="font-mono text-[#A5AAB9] break-all text-right">{selected.actorUid}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-[#80879E]">Actor Role</span>
                  <span className="capitalize text-[#B599FF]">{selected.actorRole}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-[#80879E]">Target</span>
                  <span className="font-mono text-[#F1F3F9] break-all text-right">{selected.targetResource}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-[#80879E]">Result</span>
                  <StatusLabel
                    tone={selected.result === 'success' ? 'operational' : selected.result === 'denied' ? 'warning' : 'error'}
                    label={selected.result}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="font-medium text-[#80879E]">Safe event metadata</p>
                <pre className="max-h-60 overflow-auto rounded-lg border border-[#272C40] bg-[#0F121D] p-3 font-mono text-[11px] text-[#A5AAB9]">
                  {JSON.stringify(selected.metadata ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
