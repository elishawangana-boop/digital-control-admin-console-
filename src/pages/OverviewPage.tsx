import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Bell,
  LifeBuoy,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import {
  APP_IDENTITY,
  FEATURE_INVENTORY,
  PRESERVED_CLOUD_FUNCTIONS,
} from '@/src/config/constants';
import {
  fetchAuditLogs,
  fetchSupportCases,
  safeCountCollection,
  type QueryOutcome,
} from '@/src/lib/adminApi';
import {
  testFirestoreConnection,
  type ConnectionProbeResult,
} from '@/src/lib/firebase';
import { formatDateTime, getGreeting } from '@/src/lib/utils';
import type { AuditLogEntry, SupportCase } from '@/src/types/admin';

export function OverviewPage() {
  const { adminProfile, hasPermission, isPreviewMode } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [probe, setProbe] = useState<ConnectionProbeResult | null>(null);
  const [userCount, setUserCount] = useState<QueryOutcome<number | null> | null>(null);
  const [supportCount, setSupportCount] = useState<QueryOutcome<number | null> | null>(null);
  const [reportCount, setReportCount] = useState<QueryOutcome<number | null> | null>(null);
  const [notifCount, setNotifCount] = useState<QueryOutcome<number | null> | null>(null);
  const [recentAudit, setRecentAudit] = useState<AuditLogEntry[]>([]);
  const [recentCases, setRecentCases] = useState<SupportCase[]>([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const conn = await testFirestoreConnection();
      setProbe(conn);

      if (isPreviewMode) {
        setUserCount(null);
        setSupportCount(null);
        setReportCount(null);
        setNotifCount(null);
        setRecentAudit([]);
        setRecentCases([]);
        return;
      }

      const [u, s, r, n, auditRes, caseRes] = await Promise.all([
        hasPermission('users.view') ? safeCountCollection('users') : Promise.resolve(null),
        hasPermission('support.manage') ? safeCountCollection('supportCases') : Promise.resolve(null),
        hasPermission('analytics.view') ? safeCountCollection('communityReports') : Promise.resolve(null),
        hasPermission('notifications.manage') ? safeCountCollection('notificationHistory') : Promise.resolve(null),
        hasPermission('audit.view') ? fetchAuditLogs(5) : Promise.resolve(null),
        hasPermission('support.manage') ? fetchSupportCases(5) : Promise.resolve(null),
      ]);
      setUserCount(u);
      setSupportCount(s);
      setReportCount(r);
      setNotifCount(n);
      setRecentAudit(auditRes?.data ?? []);
      setRecentCases(caseRes?.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isPreviewMode]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const metricDisplay = (outcome: QueryOutcome<number | null> | null) => {
    if (isPreviewMode) return { value: '—', meta: 'Preview mode · sign in to query Firestore' };
    if (!outcome) return { value: '—', meta: 'Not permitted for this role' };
    if (outcome.data === null) {
      return {
        value: 'Unavailable',
        meta:
          outcome.availability === 'permission_denied'
            ? 'Restricted by Firestore security rules'
            : 'Backend collection unavailable',
      };
    }
    return {
      value: outcome.data.toLocaleString(),
      meta: outcome.availability === 'empty' ? '0 documents currently stored' : outcome.source,
    };
  };

  const uMetric = metricDisplay(userCount);
  const sMetric = metricDisplay(supportCount);
  const rMetric = metricDisplay(reportCount);
  const nMetric = metricDisplay(notifCount);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${getGreeting()}, ${adminProfile?.displayName ?? 'Administrator'}.`}
        description="Here is the verified operational state across Digital Control. Metrics reflect live Firebase queries only — unavailable or unconfigured data sources are marked explicitly."
        actions={
          <SecondaryButton type="button" onClick={() => void loadOverview()} disabled={loading}>
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            <span>Refresh checks</span>
          </SecondaryButton>
        }
      />

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Registered users"
          value={uMetric.value}
          meta={uMetric.meta}
          tone={userCount?.data !== null && userCount?.data !== undefined ? 'violet' : 'default'}
        />
        <StatCard
          label="Support cases"
          value={sMetric.value}
          meta={sMetric.meta}
          tone={supportCount?.data !== null && supportCount?.data !== undefined ? 'cyan' : 'default'}
        />
        <StatCard
          label="Community reports"
          value={rMetric.value}
          meta={rMetric.meta}
          tone={reportCount?.data !== null && reportCount?.data !== undefined ? 'orange' : 'default'}
        />
        <StatCard
          label="Notification records"
          value={nMetric.value}
          meta={nMetric.meta}
          tone={notifCount?.data !== null && notifCount?.data !== undefined ? 'blue' : 'default'}
        />
      </div>

      {/* Main Split: Recent Activity + Service Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          title="Recent activity"
          subtitle={
            hasPermission('audit.view')
              ? 'Latest entries from /adminAuditLogs'
              : 'Latest updates from /supportCases'
          }
          action={
            hasPermission('audit.view') ? (
              <SecondaryButton type="button" onClick={() => navigate('/audit-logs')} className="px-3 py-1.5 text-xs min-h-[34px]">
                <span>View Audit Logs</span>
              </SecondaryButton>
            ) : hasPermission('support.manage') ? (
              <SecondaryButton type="button" onClick={() => navigate('/support')} className="px-3 py-1.5 text-xs min-h-[34px]">
                <span>Open Support</span>
              </SecondaryButton>
            ) : undefined
          }
          className="lg:col-span-2"
        >
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : hasPermission('audit.view') && recentAudit.length > 0 ? (
            <div className="divide-y divide-[#222738] text-xs">
              {recentAudit.map((entry) => (
                <div key={entry.eventId} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-[#F1F3F9]">{entry.action}</p>
                    <p className="truncate text-[11px] text-[#80879E]">
                      {entry.actorEmail ?? entry.actorUid} · {entry.targetResource}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusLabel
                      tone={entry.result === 'success' ? 'operational' : entry.result === 'denied' ? 'warning' : 'error'}
                      label={entry.result}
                    />
                    <span className="font-mono text-[11px] text-[#6F768C] tabular-nums">
                      {formatDateTime(entry.timestamp)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : recentCases.length > 0 ? (
            <div className="divide-y divide-[#222738] text-xs">
              {recentCases.map((item) => (
                <div key={item.caseId} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-medium text-[#F1F3F9] truncate">{item.subject}</p>
                    <p className="truncate text-[11px] text-[#80879E]">
                      {item.userEmail ?? item.userId} · {item.priority}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusLabel tone="info" label={item.status.replace('_', ' ')} />
                    <span className="font-mono text-[11px] text-[#6F768C] tabular-nums">
                      {formatDateTime(item.updatedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<ScrollText className="h-6 w-6" />}
              title="No recent backend events recorded"
              description="Live administrative audit events and support updates appear here once the additive Cloud Functions v2 backend is deployed on europe-west2."
              action={
                hasPermission('analytics.view') ? (
                  <SecondaryButton type="button" onClick={() => navigate('/analytics')}>
                    <span>Open Analytics</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </SecondaryButton>
                ) : undefined
              }
            />
          )}
        </SectionCard>

        <SectionCard
          title="Service health"
          subtitle="Live probes and preserved infrastructure"
        >
          <div className="divide-y divide-[#272C40]">
            <div className="flex items-center justify-between gap-3 py-3 first:pt-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Firestore database</p>
                <p className="truncate font-mono text-[11px] text-[#80879E]">
                  {probe ? `${probe.latencyMs} ms probe` : 'Checking…'}
                </p>
              </div>
              <StatusLabel
                tone={
                  !probe
                    ? 'pending'
                    : probe.status === 'operational'
                      ? 'operational'
                      : probe.status === 'warning'
                        ? 'warning'
                        : 'error'
                }
                label={!probe ? 'Checking' : probe.status === 'operational' ? 'Reachable' : probe.status === 'warning' ? 'Warning' : 'Offline'}
              />
            </div>

            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Firebase Auth</p>
                <p className="text-[11px] text-[#80879E]">Google sign-in provider</p>
              </div>
              <StatusLabel tone="operational" label="Configured" />
            </div>

            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Community triggers</p>
                <p className="text-[11px] text-[#80879E]">
                  {PRESERVED_CLOUD_FUNCTIONS.length} functions preserved
                </p>
              </div>
              <StatusLabel tone="info" label="Preserved" />
            </div>

            <div className="flex items-center justify-between gap-3 py-3 last:pb-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Admin backend v2</p>
                <p className="text-[11px] text-[#80879E]">Region {APP_IDENTITY.functionsRegion}</p>
              </div>
              <StatusLabel tone="pending" label="Awaiting deploy" />
            </div>
          </div>

          {probe?.checkedAt && (
            <p className="mt-4 border-t border-[#272C40] pt-3 font-mono text-[11px] text-[#6F768C]">
              Last checked {formatDateTime(probe.checkedAt)}
            </p>
          )}
        </SectionCard>
      </div>

      {/* Quick Actions & Feature Inventory Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard title="Quick actions" subtitle="Filtered by your verified permissions">
          <div className="space-y-2">
            {hasPermission('users.view') && (
              <button
                type="button"
                onClick={() => navigate('/users')}
                className="flex w-full items-center justify-between rounded-lg border border-[#272C40] bg-[#1F2333] px-4 py-3 text-left text-sm font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Users className="h-4 w-4 text-[#9164FF]" />
                  <span>Inspect Users Directory</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[#80879E]" />
              </button>
            )}
            {hasPermission('support.manage') && (
              <button
                type="button"
                onClick={() => navigate('/support')}
                className="flex w-full items-center justify-between rounded-lg border border-[#272C40] bg-[#1F2333] px-4 py-3 text-left text-sm font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <LifeBuoy className="h-4 w-4 text-[#3CCDDC]" />
                  <span>Open Support Centre</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[#80879E]" />
              </button>
            )}
            {hasPermission('diagnostics.view') && (
              <button
                type="button"
                onClick={() => navigate('/diagnostics')}
                className="flex w-full items-center justify-between rounded-lg border border-[#272C40] bg-[#1F2333] px-4 py-3 text-left text-sm font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Activity className="h-4 w-4 text-[#46D291]" />
                  <span>Run Diagnostics</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[#80879E]" />
              </button>
            )}
            {hasPermission('notifications.manage') && (
              <button
                type="button"
                onClick={() => navigate('/notifications')}
                className="flex w-full items-center justify-between rounded-lg border border-[#272C40] bg-[#1F2333] px-4 py-3 text-left text-sm font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Bell className="h-4 w-4 text-[#4B91FF]" />
                  <span>Manage Notifications</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[#80879E]" />
              </button>
            )}
            {hasPermission('administrators.manage') && (
              <button
                type="button"
                onClick={() => navigate('/administrators')}
                className="flex w-full items-center justify-between rounded-lg border border-[#272C40] bg-[#1F2333] px-4 py-3 text-left text-sm font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#FFAF50]" />
                  <span>Manage Administrators</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[#80879E]" />
              </button>
            )}
          </div>
        </SectionCard>

        <SectionCard
          title="Implementation inventory snapshot"
          subtitle="Honest separation between cloud backend, proposed collections, and local Android features"
          className="lg:col-span-2"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#272C40] text-[#80879E]">
                  <th className="pb-2.5 pr-4 font-medium">Capability</th>
                  <th className="pb-2.5 pr-4 font-medium">Execution layer</th>
                  <th className="pb-2.5 font-medium">Data source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222738]">
                {FEATURE_INVENTORY.slice(0, 6).map((item) => (
                  <tr key={item.id} className="hover:bg-[#1F2333]/50">
                    <td className="py-3 pr-4 font-medium text-[#F1F3F9]">{item.feature}</td>
                    <td className="py-3 pr-4">
                      <StatusLabel
                        tone={
                          item.executionLayer === 'cloud_backend'
                            ? 'operational'
                            : item.executionLayer === 'local_device'
                              ? 'neutral'
                              : 'pending'
                        }
                        label={
                          item.executionLayer === 'cloud_backend'
                            ? 'Cloud backend'
                            : item.executionLayer === 'local_device'
                              ? 'Local Android'
                              : 'Awaiting backend'
                        }
                      />
                    </td>
                    <td className="py-3 font-mono text-[11px] text-[#A5AAB9]">{item.dataSource}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
