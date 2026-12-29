import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  Flag,
  LifeBuoy,
  MailWarning,
  MessageSquare,
  RefreshCw,
  ScrollText,
  Settings2,
  ShieldCheck,
  Smartphone,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import { PRESERVED_CLOUD_FUNCTIONS } from '@/src/config/constants';
import {
  fetchAdminInvites,
  fetchAppConfiguration,
  fetchAuditLogs,
  fetchCommunityReports,
  fetchSupportCases,
  safeCountCollection,
  type QueryOutcome,
} from '@/src/lib/adminApi';
import {
  testFirestoreConnection,
  type ConnectionProbeResult,
} from '@/src/lib/firebase';
import { formatDateTime, getGreeting } from '@/src/lib/utils';
import type {
  AdminInvite,
  AppConfiguration,
  AuditLogEntry,
  CommunityReportSummary,
  SupportCase,
} from '@/src/types/admin';

function hasAdminReply(item: SupportCase): boolean {
  if ((item.replies ?? []).some((r) => r.senderRole === 'admin')) return true;
  return Boolean(item.lastReplyAt || item.lastReplyText);
}

function isCaseUnread(item: SupportCase): boolean {
  if (item.status === 'resolved' || item.status === 'closed') return false;
  if (item.readAt) return false;
  if (hasAdminReply(item)) return false;
  return item.status === 'open';
}

function isNeedsReply(item: SupportCase): boolean {
  if (item.status === 'resolved' || item.status === 'closed') return false;
  if (!hasAdminReply(item)) return true;
  return item.lastReplyRole === 'user';
}

function formatCompactTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin >= 0 && diffMin < 1) return 'Just now';
  if (diffMin >= 1 && diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs >= 1 && diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays >= 1 && diffDays < 7) return `${diffDays}d ago`;
  return formatDateTime(iso);
}

export function OverviewPage() {
  const { adminProfile, hasPermission, isPreviewMode } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [probe, setProbe] = useState<ConnectionProbeResult | null>(null);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [userCount, setUserCount] = useState<QueryOutcome<number | null> | null>(null);
  const [reportCount, setReportCount] = useState<QueryOutcome<number | null> | null>(null);
  const [notifCount, setNotifCount] = useState<QueryOutcome<number | null> | null>(null);
  const [supportCases, setSupportCases] = useState<SupportCase[]>([]);
  const [supportLoaded, setSupportLoaded] = useState(false);
  const [communityReports, setCommunityReports] = useState<CommunityReportSummary[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditLogEntry[]>([]);
  const [pendingInvites, setPendingInvites] = useState<AdminInvite[]>([]);
  const [appConfig, setAppConfig] = useState<AppConfiguration | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);

  const isOwner = adminProfile?.role === 'owner';

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const conn = await testFirestoreConnection();
      setProbe(conn);

      if (isPreviewMode) {
        setApiHealthy(null);
        setUserCount(null);
        setReportCount(null);
        setNotifCount(null);
        setSupportCases([]);
        setSupportLoaded(false);
        setCommunityReports([]);
        setRecentAudit([]);
        setPendingInvites([]);
        setAppConfig(null);
        setLastRefreshed(new Date().toISOString());
        return;
      }

      const [u, r, n, caseRes, reportsRes, auditRes, invitesRes, configRes] = await Promise.all([
        hasPermission('users.view') ? safeCountCollection('users') : Promise.resolve(null),
        hasPermission('analytics.view') ? safeCountCollection('communityReports') : Promise.resolve(null),
        hasPermission('notifications.manage') ? safeCountCollection('notificationHistory') : Promise.resolve(null),
        hasPermission('support.manage') ? fetchSupportCases(250) : Promise.resolve(null),
        isOwner ? fetchCommunityReports(50) : Promise.resolve(null),
        hasPermission('audit.view') ? fetchAuditLogs(6) : Promise.resolve(null),
        isOwner ? fetchAdminInvites() : Promise.resolve(null),
        fetchAppConfiguration(),
      ]);

      setUserCount(u);
      setReportCount(r);
      setNotifCount(n);
      setSupportCases(caseRes?.data ?? []);
      setSupportLoaded(Boolean(caseRes && (caseRes.availability === 'live' || caseRes.availability === 'empty')));
      setCommunityReports(reportsRes?.data ?? []);
      setRecentAudit(auditRes?.data ?? []);
      setPendingInvites(invitesRes?.data ?? []);
      setAppConfig(configRes?.data ?? null);

      const outcomes = [u, r, n, caseRes, reportsRes, auditRes, invitesRes, configRes].filter(Boolean);
      const anyLive = outcomes.some(
        (o) => o && (o.availability === 'live' || o.availability === 'empty')
      );
      const anyError = outcomes.some(
        (o) => o && (o.availability === 'error' || o.availability === 'permission_denied')
      );
      setApiHealthy(anyLive ? true : anyError ? false : null);
      setLastRefreshed(new Date().toISOString());
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isOwner, isPreviewMode]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const supportStats = useMemo(() => {
    let unread = 0;
    let needsReply = 0;
    let inProgress = 0;
    let replied = 0;
    let resolved = 0;
    let closed = 0;

    for (const c of supportCases) {
      if (isCaseUnread(c)) unread += 1;
      if (isNeedsReply(c)) needsReply += 1;
      if (c.status === 'in_progress') inProgress += 1;
      if (hasAdminReply(c)) replied += 1;
      if (c.status === 'resolved') resolved += 1;
      if (c.status === 'closed') closed += 1;
    }

    return {
      total: supportCases.length,
      unread,
      needsReply,
      inProgress,
      replied,
      resolved,
      closed,
    };
  }, [supportCases]);

  const openReportsCount = useMemo(() => {
    if (!isOwner || communityReports.length === 0) return 0;
    return communityReports.filter((rep) => {
      const s = (rep.status ?? 'open').toLowerCase();
      return s !== 'resolved' && s !== 'dismissed' && s !== 'closed';
    }).length;
  }, [communityReports, isOwner]);

  const actionItems = useMemo(() => {
    const items: Array<{
      id: string;
      label: string;
      count: number;
      description: string;
      route: string;
      icon: typeof MailWarning;
      toneClass: string;
      badgeClass: string;
    }> = [];

    if (hasPermission('support.manage') && supportStats.unread > 0) {
      items.push({
        id: 'unread-support',
        label: 'Unread support requests',
        count: supportStats.unread,
        description: 'New open tickets not yet opened by an admin',
        route: '/support?tab=unread',
        icon: MailWarning,
        toneClass: 'border-[#9164FF]/40 bg-[#9164FF]/[0.07] hover:bg-[#9164FF]/[0.12]',
        badgeClass: 'bg-[#9164FF]/20 text-[#D4C3FF]',
      });
    }
    if (hasPermission('support.manage') && supportStats.needsReply > 0) {
      items.push({
        id: 'needs-reply',
        label: 'Awaiting reply',
        count: supportStats.needsReply,
        description: 'Active tickets without an admin response yet',
        route: '/support?tab=needs_reply',
        icon: Clock,
        toneClass: 'border-[#FFAF50]/40 bg-[#FFAF50]/[0.07] hover:bg-[#FFAF50]/[0.12]',
        badgeClass: 'bg-[#FFAF50]/20 text-[#FFD08F]',
      });
    }
    if (isOwner && openReportsCount > 0) {
      items.push({
        id: 'open-reports',
        label: 'Open community reports',
        count: openReportsCount,
        description: 'Flagged posts or comments ready for moderation',
        route: '/analytics',
        icon: Flag,
        toneClass: 'border-[#F56473]/40 bg-[#F56473]/[0.07] hover:bg-[#F56473]/[0.12]',
        badgeClass: 'bg-[#F56473]/20 text-[#FFA0AA]',
      });
    }
    if (isOwner && pendingInvites.length > 0) {
      items.push({
        id: 'pending-invites',
        label: 'Pending admin invites',
        count: pendingInvites.length,
        description: 'Waiting for first Google sign-in to activate',
        route: '/administrators',
        icon: UserPlus,
        toneClass: 'border-[#3CCDDC]/40 bg-[#3CCDDC]/[0.07] hover:bg-[#3CCDDC]/[0.12]',
        badgeClass: 'bg-[#3CCDDC]/20 text-[#96EDF5]',
      });
    }

    return items;
  }, [hasPermission, isOwner, openReportsCount, pendingInvites.length, supportStats]);

  const latestSupport = useMemo(
    () =>
      [...supportCases]
        .sort((a, b) => {
          const at = a.updatedAt ? Date.parse(a.updatedAt) : 0;
          const bt = b.updatedAt ? Date.parse(b.updatedAt) : 0;
          return bt - at;
        })
        .slice(0, 5),
    [supportCases]
  );

  const metricCardValue = (outcome: QueryOutcome<number | null> | null, permitted: boolean) => {
    if (isPreviewMode) return { value: '—', meta: 'Preview mode' };
    if (!permitted) return { value: '—', meta: 'Role restricted' };
    if (!outcome) return { value: '…', meta: 'Loading live count' };
    if (outcome.data === null) return { value: '—', meta: 'Unavailable right now' };
    return {
      value: outcome.data.toLocaleString(),
      meta: outcome.data === 0 ? 'None recorded yet' : 'Live Firebase count',
    };
  };

  const uMetric = metricCardValue(userCount, hasPermission('users.view'));
  const rMetric = metricCardValue(reportCount, hasPermission('analytics.view'));
  const nMetric = metricCardValue(notifCount, hasPermission('notifications.manage'));

  const supportCardMeta = !hasPermission('support.manage')
    ? 'Role restricted'
    : !supportLoaded
      ? isPreviewMode
        ? 'Preview mode'
        : 'Loading live inbox'
      : supportStats.needsReply > 0
        ? `${supportStats.needsReply} awaiting reply · ${supportStats.replied} replied`
        : supportStats.total > 0
          ? `All active tickets handled`
          : 'No tickets yet';

  const breakdownSegments = useMemo(() => {
    const total = Math.max(1, supportStats.total);
    return [
      { label: 'Unread', count: supportStats.unread, color: 'bg-[#9164FF]', pct: (supportStats.unread / total) * 100, tab: 'unread' },
      { label: 'Awaiting reply', count: Math.max(0, supportStats.needsReply - supportStats.unread), color: 'bg-[#FFAF50]', pct: (Math.max(0, supportStats.needsReply - supportStats.unread) / total) * 100, tab: 'needs_reply' },
      { label: 'Replied', count: supportStats.replied, color: 'bg-[#3CCDDC]', pct: (supportStats.replied / total) * 100, tab: 'replied' },
      { label: 'Resolved', count: supportStats.resolved, color: 'bg-[#46D291]', pct: (supportStats.resolved / total) * 100, tab: 'resolved' },
      { label: 'Closed', count: supportStats.closed, color: 'bg-[#5A627A]', pct: (supportStats.closed / total) * 100, tab: 'closed' },
    ];
  }, [supportStats]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${getGreeting()}, ${adminProfile?.displayName ?? 'Administrator'}.`}
        description="Live operational snapshot across Digital Control. Click any card or alert to jump straight to the matching view."
        actions={
          <SecondaryButton type="button" onClick={() => void loadOverview()} disabled={loading}>
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            <span>Refresh</span>
          </SecondaryButton>
        }
      />

      {/* Maintenance Mode Warning (if active) */}
      {appConfig?.maintenanceMode && (
        <button
          type="button"
          onClick={() => navigate('/configuration')}
          className="flex w-full items-center justify-between gap-4 rounded-xl border border-[#FFAF50]/50 bg-[#FFAF50]/[0.09] px-5 py-3.5 text-left transition hover:bg-[#FFAF50]/[0.14] cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#FFD08F]">Maintenance Mode is currently ON</p>
            <p className="mt-0.5 truncate text-xs text-[#E8C99A]">
              {appConfig.maintenanceMessage || 'Users in the Android app may see a maintenance notice.'}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#FFD08F]">
            Manage
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Primary Clickable KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate('/users')}
          disabled={!hasPermission('users.view')}
          className="group rounded-xl border border-[#272C40] bg-[#171A27] p-5 text-left transition hover:border-[#9164FF]/50 hover:bg-[#1B1F30] cursor-pointer disabled:cursor-default disabled:hover:border-[#272C40]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A5AAB9]">Registered users</span>
            <Users className="h-4 w-4 text-[#B599FF]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-[#FFFFFF] tabular-nums">
            {uMetric.value}
          </p>
          <p className="mt-2 flex items-center justify-between text-xs text-[#80879E]">
            <span>{uMetric.meta}</span>
            {hasPermission('users.view') && (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#6F768C] transition group-hover:text-[#B599FF]" />
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate(supportStats.needsReply > 0 ? '/support?tab=needs_reply' : '/support')}
          disabled={!hasPermission('support.manage')}
          className="group rounded-xl border border-[#272C40] bg-[#171A27] p-5 text-left transition hover:border-[#3CCDDC]/50 hover:bg-[#1B1F30] cursor-pointer disabled:cursor-default disabled:hover:border-[#272C40]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A5AAB9]">Support tickets</span>
            <LifeBuoy className="h-4 w-4 text-[#3CCDDC]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-[#FFFFFF] tabular-nums">
            {hasPermission('support.manage') && supportLoaded
              ? supportStats.total.toLocaleString()
              : '—'}
          </p>
          <p className="mt-2 flex items-center justify-between gap-2 text-xs text-[#80879E]">
            <span className="truncate">{supportCardMeta}</span>
            {hasPermission('support.manage') && (
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#6F768C] transition group-hover:text-[#3CCDDC]" />
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate('/analytics')}
          disabled={!hasPermission('analytics.view')}
          className="group rounded-xl border border-[#272C40] bg-[#171A27] p-5 text-left transition hover:border-[#FFAF50]/50 hover:bg-[#1B1F30] cursor-pointer disabled:cursor-default disabled:hover:border-[#272C40]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A5AAB9]">Community reports</span>
            <Flag className="h-4 w-4 text-[#FFAF50]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-[#FFFFFF] tabular-nums">
            {rMetric.value}
          </p>
          <p className="mt-2 flex items-center justify-between text-xs text-[#80879E]">
            <span>
              {isOwner && openReportsCount > 0 ? `${openReportsCount} open for review` : rMetric.meta}
            </span>
            {hasPermission('analytics.view') && (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#6F768C] transition group-hover:text-[#FFAF50]" />
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate('/notifications')}
          disabled={!hasPermission('notifications.manage')}
          className="group rounded-xl border border-[#272C40] bg-[#171A27] p-5 text-left transition hover:border-[#4B91FF]/50 hover:bg-[#1B1F30] cursor-pointer disabled:cursor-default disabled:hover:border-[#272C40]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A5AAB9]">Announcements</span>
            <Bell className="h-4 w-4 text-[#4B91FF]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-[#FFFFFF] tabular-nums">
            {nMetric.value}
          </p>
          <p className="mt-2 flex items-center justify-between text-xs text-[#80879E]">
            <span>{nMetric.meta}</span>
            {hasPermission('notifications.manage') && (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#6F768C] transition group-hover:text-[#4B91FF]" />
            )}
          </p>
        </button>
      </div>

      {/* Needs Your Attention Strip */}
      {!isPreviewMode && (
        <section className="rounded-xl border border-[#272C40] bg-[#171A27] p-5">
          <div className="mb-3.5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F3F9]">Needs your attention</h2>
              <p className="text-xs text-[#80879E]">
                Actionable items across support, moderation, and team invites
              </p>
            </div>
            {lastRefreshed && (
              <span className="font-mono text-[11px] text-[#6F768C] tabular-nums">
                Updated {formatCompactTime(lastRefreshed)}
              </span>
            )}
          </div>

          {loading ? (
            <LoadingSkeleton rows={2} />
          ) : actionItems.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {actionItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.route)}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${item.toneClass}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0 text-[#F1F3F9]" />
                        <p className="truncate text-xs font-semibold text-[#F1F3F9]">{item.label}</p>
                      </div>
                      <p className="mt-1 text-[11px] text-[#A5AAB9]">{item.description}</p>
                    </div>
                    <span className={`shrink-0 rounded-lg px-2 py-1 font-mono text-xs font-semibold tabular-nums ${item.badgeClass}`}>
                      {item.count.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-lg border border-[#46D291]/25 bg-[#46D291]/[0.06] px-4 py-3 text-xs text-[#9EECC7]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#46D291]" />
              <span>All clear — no unread tickets, open moderation reports, or pending invites right now.</span>
            </div>
          )}
        </section>
      )}

      {/* Dual Live Feeds: Latest Support Requests + Recent Admin Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          title="Latest support requests"
          subtitle="Live feed from /supportCases & /supportReports"
          action={
            hasPermission('support.manage') ? (
              <SecondaryButton
                type="button"
                onClick={() => navigate('/support')}
                className="px-3 py-1.5 text-xs min-h-[34px]"
              >
                <span>Open inbox</span>
              </SecondaryButton>
            ) : undefined
          }
          className="lg:col-span-2"
        >
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : !hasPermission('support.manage') ? (
            <EmptyState
              icon={<LifeBuoy className="h-6 w-6" />}
              title="Support access not enabled"
              description="Your administrator role does not include support.manage permission."
            />
          ) : latestSupport.length > 0 ? (
            <div className="divide-y divide-[#222738] text-xs">
              {latestSupport.map((item) => {
                const unread = isCaseUnread(item);
                const replied = hasAdminReply(item);
                return (
                  <button
                    key={item.caseId}
                    type="button"
                    onClick={() =>
                      navigate(
                        unread
                          ? '/support?tab=unread'
                          : isNeedsReply(item)
                            ? '/support?tab=needs_reply'
                            : '/support'
                      )
                    }
                    className="flex w-full items-start justify-between gap-3 py-3 text-left transition hover:bg-[#1F2333]/40 first:pt-0 last:pb-0 rounded-md px-1 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {unread && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#9164FF] shadow-[0_0_6px_#9164FF]" />
                        )}
                        <p className={`truncate ${unread ? 'font-semibold text-[#FFFFFF]' : 'font-medium text-[#F1F3F9]'}`}>
                          {item.subject}
                        </p>
                        {(item.source === 'supportReports' || item.source === 'android_app') && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#1F2333] px-1.5 py-0.5 text-[10px] text-[#3CCDDC]">
                            <Smartphone className="h-2.5 w-2.5" />
                            Android
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#80879E]">
                        {item.userEmail ?? item.userId} · {item.assignedToName ?? 'Unassigned'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {replied ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#46D291]">
                          <MessageSquare className="h-3 w-3" />
                          Replied
                        </span>
                      ) : item.status === 'resolved' || item.status === 'closed' ? (
                        <StatusLabel tone="operational" label={item.status} />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FFAF50]">
                          <Clock className="h-3 w-3" />
                          Awaiting reply
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-[#6F768C] tabular-nums">
                        {formatCompactTime(item.updatedAt ?? item.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<LifeBuoy className="h-6 w-6" />}
              title="No support requests yet"
              description="Incoming Android app reports and console tickets appear right here."
            />
          )}
        </SectionCard>

        <SectionCard
          title="Service health"
          subtitle="Live connectivity & backend status"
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
                label={
                  !probe
                    ? 'Checking'
                    : probe.status === 'operational'
                      ? 'Reachable'
                      : probe.status === 'warning'
                        ? 'Warning'
                        : 'Offline'
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Cloudflare Admin API</p>
                <p className="text-[11px] text-[#80879E]">Trusted /api/* bridge</p>
              </div>
              <StatusLabel
                tone={
                  apiHealthy === true
                    ? 'operational'
                    : apiHealthy === false
                      ? 'error'
                      : 'pending'
                }
                label={
                  apiHealthy === true
                    ? 'Operational'
                    : apiHealthy === false
                      ? 'Check API'
                      : isPreviewMode
                        ? 'Preview'
                        : 'Checking'
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">App maintenance</p>
                <p className="text-[11px] text-[#80879E]">Global Android toggle</p>
              </div>
              <StatusLabel
                tone={appConfig?.maintenanceMode ? 'warning' : 'operational'}
                label={appConfig?.maintenanceMode ? 'Active' : 'Off'}
              />
            </div>

            <div className="flex items-center justify-between gap-3 py-3 last:pb-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F9]">Community triggers</p>
                <p className="text-[11px] text-[#80879E]">
                  {PRESERVED_CLOUD_FUNCTIONS.length} functions preserved
                </p>
              </div>
              <StatusLabel tone="info" label="Preserved" />
            </div>
          </div>

          {probe?.checkedAt && (
            <p className="mt-4 border-t border-[#272C40] pt-3 font-mono text-[11px] text-[#6F768C]">
              Last checked {formatDateTime(probe.checkedAt)}
            </p>
          )}
        </SectionCard>
      </div>

      {/* Bottom Row: Support Breakdown + Quick Actions + Recent Admin Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          title="Support queue breakdown"
          subtitle="Click any segment to open that filtered tab"
        >
          {supportLoaded && supportStats.total > 0 ? (
            <div className="space-y-4">
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#1F2333]">
                {breakdownSegments
                  .filter((seg) => seg.count > 0)
                  .map((seg) => (
                    <div
                      key={seg.label}
                      className={`${seg.color} transition-all`}
                      style={{ width: `${Math.max(4, seg.pct)}%` }}
                      title={`${seg.label}: ${seg.count}`}
                    />
                  ))}
              </div>
              <div className="space-y-2">
                {breakdownSegments.map((seg) => (
                  <button
                    key={seg.label}
                    type="button"
                    onClick={() => navigate(`/support?tab=${seg.tab}`)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs transition hover:bg-[#1F2333] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 text-[#A5AAB9]">
                      <span className={`h-2 w-2 rounded-full ${seg.color}`} />
                      <span>{seg.label}</span>
                    </span>
                    <span className="font-mono font-medium text-[#F1F3F9] tabular-nums">
                      {seg.count.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#80879E]">
              {isPreviewMode
                ? 'Sign in to view live support queue breakdown.'
                : 'No tickets recorded yet to break down.'}
            </p>
          )}

          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-[#272C40] pt-4">
            {hasPermission('configuration.manage') && (
              <button
                type="button"
                onClick={() => navigate('/configuration')}
                className="flex items-center gap-2 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 py-2 text-xs font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5 text-[#3CCDDC]" />
                <span>App Config</span>
              </button>
            )}
            {hasPermission('diagnostics.view') && (
              <button
                type="button"
                onClick={() => navigate('/diagnostics')}
                className="flex items-center gap-2 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 py-2 text-xs font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <Activity className="h-3.5 w-3.5 text-[#46D291]" />
                <span>Diagnostics</span>
              </button>
            )}
            {hasPermission('notifications.manage') && (
              <button
                type="button"
                onClick={() => navigate('/notifications')}
                className="flex items-center gap-2 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 py-2 text-xs font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5 text-[#4B91FF]" />
                <span>Broadcast</span>
              </button>
            )}
            {hasPermission('administrators.manage') && (
              <button
                type="button"
                onClick={() => navigate('/administrators')}
                className="flex items-center gap-2 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 py-2 text-xs font-medium text-[#F1F3F9] hover:bg-[#272C40] cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#FFAF50]" />
                <span>Admins</span>
              </button>
            )}
          </div>
        </SectionCard>

        <SectionCard
          title="Recent admin activity"
          subtitle="Latest immutable events from /adminAuditLogs"
          action={
            hasPermission('audit.view') ? (
              <SecondaryButton
                type="button"
                onClick={() => navigate('/audit-logs')}
                className="px-3 py-1.5 text-xs min-h-[34px]"
              >
                <span>View all</span>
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
                <div
                  key={entry.eventId}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-[#F1F3F9]">{entry.action}</p>
                    <p className="truncate text-[11px] text-[#80879E]">
                      {entry.actorEmail ?? entry.actorUid} · {entry.targetResource}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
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
                    <span className="font-mono text-[10px] text-[#6F768C] tabular-nums">
                      {formatCompactTime(entry.timestamp)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<ScrollText className="h-6 w-6" />}
              title={
                hasPermission('audit.view')
                  ? 'No recent audit events recorded'
                  : 'Owner-only audit feed'
              }
              description={
                hasPermission('audit.view')
                  ? 'Admin actions across the console appear here automatically.'
                  : 'Audit history is restricted to the Owner Administrator.'
              }
            />
          )}
        </SectionCard>
      </div>
    </div>
  );
}
