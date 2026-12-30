import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  EmptyState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import {
  fetchCommunityReports,
  fetchNotificationHistory,
  fetchUsersDirectory,
  invokeModerateCommunityReport,
} from '@/src/lib/adminApi';
import { downloadCsv, formatDateTime } from '@/src/lib/utils';
import type {
  CommunityReportSummary,
  DateRangeOption,
  NotificationRecord,
} from '@/src/types/admin';

const DATE_RANGES: DateRangeOption[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'custom', label: 'Custom' },
];

export function AnalyticsPage() {
  const { isPreviewMode, adminProfile } = useAuth();
  const navigate = useNavigate();
  const isOwner = adminProfile?.role === 'owner' && !isPreviewMode;
  const [range, setRange] = useState<DateRangeOption['id']>('30d');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date(Date.now() - 30 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userDates, setUserDates] = useState<string[]>([]);
  const [userState, setUserState] = useState<'idle' | 'live' | 'empty' | 'restricted' | 'error'>('idle');
  const [notifications, setNotifications] = useState<NotificationRecord[] | null>(null);
  const [reports, setReports] = useState<CommunityReportSummary[] | null>(null);
  const [moderationTarget, setModerationTarget] = useState<{
    report: CommunityReportSummary;
    action: 'resolve_report' | 'dismiss_report' | 'delete_post' | 'delete_comment';
  } | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [moderating, setModerating] = useState(false);
  const [moderationFeedback, setModerationFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    text: string;
  } | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (isPreviewMode) {
      setUserDates([]);
      setUserState('restricted');
      setNotifications(null);
      setReports(null);
      setErrorMsg(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [users, notifs, reportRes] = await Promise.all([
        fetchUsersDirectory(200),
        fetchNotificationHistory(100),
        fetchCommunityReports(100),
      ]);

      if (users.availability === 'live') {
        setUserDates(users.data.map((u) => u.createdAt).filter((v): v is string => Boolean(v)));
        setUserState(users.data.some((u) => u.createdAt) ? 'live' : 'empty');
      } else if (users.availability === 'empty') {
        setUserDates([]);
        setUserState('empty');
      } else if (users.availability === 'error') {
        setUserDates([]);
        setUserState('error');
        setErrorMsg(users.message);
      } else {
        setUserDates([]);
        setUserState('restricted');
      }

      setNotifications(
        notifs.availability === 'live' || notifs.availability === 'empty' ? notifs.data : null
      );
      setReports(
        reportRes.availability === 'live' || reportRes.availability === 'empty' ? reportRes.data : null
      );
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const windowBounds = useMemo(() => {
    const now = Date.now();
    if (range === 'custom') {
      const startMs = customStart ? Date.parse(`${customStart}T00:00:00.000Z`) : 0;
      const endMs = customEnd ? Date.parse(`${customEnd}T23:59:59.999Z`) : now;
      return { startMs: Number.isNaN(startMs) ? 0 : startMs, endMs: Number.isNaN(endMs) ? now : endMs };
    }
    const days = range === 'today' ? 1 : range === '7d' ? 7 : range === '30d' ? 30 : 90;
    return { startMs: now - days * 86_400_000, endMs: now };
  }, [range, customStart, customEnd]);

  const registrationSeries = useMemo(() => {
    if (userDates.length === 0) return [];
    const buckets = new Map<string, number>();

    for (const iso of userDates) {
      const time = Date.parse(iso);
      if (Number.isNaN(time) || time < windowBounds.startMs || time > windowBounds.endMs) continue;
      const dayKey = new Date(time).toISOString().slice(0, 10);
      buckets.set(dayKey, (buckets.get(dayKey) ?? 0) + 1);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, registrations]) => ({
        date,
        label: date.slice(5),
        registrations,
      }));
  }, [userDates, windowBounds]);

  const filteredNotifsCount = useMemo(() => {
    if (notifications === null) return null;
    return notifications.filter((n) => {
      if (!n.createdAt) return false;
      const t = Date.parse(n.createdAt);
      return !Number.isNaN(t) && t >= windowBounds.startMs && t <= windowBounds.endMs;
    }).length;
  }, [notifications, windowBounds]);

  const filteredReportsCount = useMemo(() => {
    if (reports === null) return null;
    return reports.filter((r) => {
      if (!r.createdAt) return false;
      const t = Date.parse(r.createdAt);
      return !Number.isNaN(t) && t >= windowBounds.startMs && t <= windowBounds.endMs;
    }).length;
  }, [reports, windowBounds]);

  const handleExportCsv = () => {
    downloadCsv(
      `digital-control-analytics-${range}.csv`,
      ['Date', 'New Registrations'],
      registrationSeries.map((r) => [r.date, r.registrations])
    );
  };

  const handleConfirmModeration = async () => {
    if (!moderationTarget) return;
    setModerating(true);
    setModerationFeedback(null);
    try {
      const result = await invokeModerateCommunityReport({
        reportId: moderationTarget.report.id,
        action: moderationTarget.action,
        postId: moderationTarget.report.postId,
        commentId: moderationTarget.report.commentId,
        decisionNote: resolutionNote.trim().slice(0, 300) || undefined,
      });
      const label =
        moderationTarget.action === 'delete_post'
          ? result.alreadyMissing
            ? 'Report resolved (post was already removed).'
            : 'Post removed and report resolved.'
          : moderationTarget.action === 'delete_comment'
            ? result.alreadyMissing
              ? 'Report resolved (comment was already removed).'
              : 'Comment removed and report resolved.'
            : moderationTarget.action === 'dismiss_report'
              ? 'Report dismissed.'
              : 'Report marked as resolved.';
      setModerationFeedback({
        tone: 'success',
        title: 'Moderation saved',
        text: `${label} An immutable entry was recorded in Audit Logs.`,
      });
      setModerationTarget(null);
      setResolutionNote('');
      await loadAnalytics();
    } catch (error) {
      setModerationFeedback({
        tone: 'error',
        title: 'Moderation failed',
        text: error instanceof Error ? error.message : 'Unable to moderate this report.',
      });
    } finally {
      setModerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Owner-only operational reporting derived strictly from real stored Firebase documents. Zero placeholder or simulated analytics are displayed."
        actions={
          <>
            <SecondaryButton
              type="button"
              onClick={handleExportCsv}
              disabled={registrationSeries.length === 0}
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void loadAnalytics()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Refresh</span>
            </SecondaryButton>
          </>
        }
      />

      {errorMsg && (
        <NoticeBanner tone="error" title="Analytics query error" message={errorMsg} />
      )}

      {/* Date Range Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#272C40] bg-[#171A27] p-1 w-fit">
          {DATE_RANGES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                range === opt.id
                  ? 'bg-[#1F2333] text-[#F1F3F9]'
                  : 'text-[#80879E] hover:text-[#F1F3F9]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-[#A5AAB9]">
              <span>From</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 rounded-lg border border-[#272C40] bg-[#171A27] px-2.5 font-mono text-xs text-[#F1F3F9]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[#A5AAB9]">
              <span>To</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 rounded-lg border border-[#272C40] bg-[#171A27] px-2.5 font-mono text-xs text-[#F1F3F9]"
              />
            </label>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Registrations in window"
          value={
            userState === 'live'
              ? registrationSeries.reduce((acc, row) => acc + row.registrations, 0).toLocaleString()
              : userState === 'empty'
                ? '0'
                : userState === 'error'
                  ? 'Error'
                  : 'Unavailable'
          }
          meta={
            userState === 'live'
              ? 'From /users createdAt timestamps'
              : userState === 'empty'
                ? 'No timestamped /users documents'
                : userState === 'error'
                  ? 'Firestore read failed'
                  : 'Awaiting authorized backend access'
          }
          tone={userState === 'live' ? 'violet' : userState === 'error' ? 'red' : 'default'}
        />
        <StatCard
          label="Notifications in window"
          value={filteredNotifsCount !== null ? filteredNotifsCount.toLocaleString() : 'Unavailable'}
          meta={filteredNotifsCount !== null ? 'Loaded from /notificationHistory' : 'Collection not yet active'}
          tone={filteredNotifsCount !== null ? 'blue' : 'default'}
        />
        <StatCard
          label="Reports in window"
          value={filteredReportsCount !== null ? filteredReportsCount.toLocaleString() : 'Unavailable'}
          meta={filteredReportsCount !== null ? 'Loaded from /communityReports' : 'Awaiting read permission'}
          tone={filteredReportsCount !== null ? 'orange' : 'default'}
        />
        <StatCard
          label="Focus session telemetry"
          value="Not synced"
          meta="Stored locally on Android device"
          tone="default"
        />
      </div>

      <SectionCard
        title="Registration trend"
        subtitle={
          range === 'custom'
            ? `Custom range: ${customStart} to ${customEnd}`
            : `Window: ${DATE_RANGES.find((d) => d.id === range)?.label}`
        }
      >
        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : registrationSeries.length > 0 ? (
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={registrationSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#272C40" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#80879E" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} stroke="#80879E" tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#171A27',
                    border: '1px solid #2F354D',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F3F9',
                  }}
                />
                <Bar dataKey="registrations" name="New users" fill="#9164FF" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" />}
            title={
              userState === 'empty'
                ? 'No data recorded for this period'
                : userState === 'error'
                  ? 'Error querying registration data'
                  : 'Analytics source unavailable'
            }
            description="No fabricated curves are generated. Once /users contains timestamped records readable by the Owner (or the getAdminAnalytics callable function is deployed), daily registrations render here automatically."
          />
        )}
      </SectionCard>

      <SectionCard
        title="Metric source status"
        subtitle="Explicit differentiation between live data, empty datasets, errors, and local-only Android features"
      >
        <div className="divide-y divide-[#222738] text-xs">
          {[
            {
              label: 'User growth & registrations',
              status:
                userState === 'live'
                  ? 'operational'
                  : userState === 'empty'
                    ? 'warning'
                    : userState === 'error'
                      ? 'error'
                      : 'pending',
              text:
                userState === 'live'
                  ? 'Live Firestore data'
                  : userState === 'empty'
                    ? 'No data'
                    : userState === 'error'
                      ? 'Service error'
                      : 'Data unavailable',
            },
            { label: 'Subscription distribution', status: 'neutral', text: 'Feature not implemented' },
            { label: 'Focus session usage', status: 'neutral', text: 'On-device Android only' },
            { label: 'App blocking engagement', status: 'neutral', text: 'On-device Android only' },
            {
              label: 'Notification performance',
              status: notifications !== null ? 'operational' : 'pending',
              text: notifications !== null ? 'Live collection' : 'Awaiting /notificationHistory',
            },
            {
              label: 'Community reports activity',
              status: reports !== null ? 'operational' : 'pending',
              text: reports !== null ? 'Live collection' : 'Data unavailable',
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-4 py-3">
              <span className="text-[#F1F3F9]">{row.label}</span>
              <StatusLabel
                tone={row.status as 'operational' | 'warning' | 'error' | 'pending' | 'neutral'}
                label={row.text}
              />
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Community moderation"
        subtitle="Owner-only · Quick preview — open the full Community page for posts, polls, images, threaded comments, and moderation history"
        action={
          <SecondaryButton type="button" onClick={() => navigate('/community')}>
            Open Community
          </SecondaryButton>
        }
      >
        {moderationFeedback && (
          <div className="mb-4">
            <NoticeBanner
              tone={moderationFeedback.tone}
              title={moderationFeedback.title}
              message={moderationFeedback.text}
            />
          </div>
        )}
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : !reports ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="Community reports unavailable"
            description="Sign in as the Owner Administrator to review and moderate /communityReports."
          />
        ) : reports.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="No community reports to review"
            description="When users report a post or comment in the Android app, it appears here for moderation."
          />
        ) : (
          <div className="space-y-3">
            {reports.map((report) => {
              const statusUpper = (report.status ?? 'PENDING').toUpperCase();
              const isResolved = statusUpper === 'RESOLVED' || statusUpper === 'DISMISSED';
              return (
                <div
                  key={report.id}
                  className="rounded-lg border border-[#272C40] bg-[#1F2333]/60 p-4 text-xs"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[#F1F3F9]">
                          {report.reasonLabel || report.reason || 'Reported content'}
                        </span>
                        <StatusLabel
                          tone={
                            statusUpper === 'RESOLVED'
                              ? 'operational'
                              : statusUpper === 'DISMISSED'
                                ? 'neutral'
                                : statusUpper === 'UNDER_REVIEW'
                                  ? 'info'
                                  : 'warning'
                          }
                          label={statusUpper.replace('_', ' ')}
                        />
                        {report.targetType && (
                          <span className="font-mono text-[11px] text-[#80879E]">
                            {report.targetType}
                          </span>
                        )}
                      </div>
                      {report.commentExcerpt && (
                        <p className="text-[#E5E8F2] italic">&ldquo;{report.commentExcerpt}&rdquo;</p>
                      )}
                      {report.details && (
                        <p className="text-[#A5AAB9] leading-relaxed">{report.details}</p>
                      )}
                      <p className="font-mono text-[11px] text-[#6F768C] break-all">
                        Report: {report.id}
                        {report.postId ? ` · Post: ${report.postId}` : ''}
                        {report.commentId ? ` · Comment: ${report.commentId}` : ''}
                        {report.createdAt ? ` · ${formatDateTime(report.createdAt)}` : ''}
                      </p>
                      {(report.decisionNote || report.resolutionNote) && (
                        <p className="text-[11px] text-[#A5AAB9]">
                          Note: {report.decisionNote || report.resolutionNote}
                        </p>
                      )}
                    </div>

                    {isOwner && !isResolved && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <SecondaryButton
                          type="button"
                          onClick={() => {
                            setResolutionNote('');
                            setModerationTarget({ report, action: 'resolve_report' });
                          }}
                        >
                          Resolve
                        </SecondaryButton>
                        <SecondaryButton
                          type="button"
                          onClick={() => {
                            setResolutionNote('');
                            setModerationTarget({ report, action: 'dismiss_report' });
                          }}
                        >
                          Dismiss
                        </SecondaryButton>
                        {report.postId && !report.commentId && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolutionNote('');
                              setModerationTarget({ report, action: 'delete_post' });
                            }}
                            className="h-9 rounded-lg border border-[#F85149]/40 bg-[#F85149]/15 px-3 text-xs font-medium text-[#FF9B96] hover:bg-[#F85149]/25 cursor-pointer"
                          >
                            Remove post
                          </button>
                        )}
                        {report.postId && report.commentId && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolutionNote('');
                              setModerationTarget({ report, action: 'delete_comment' });
                            }}
                            className="h-9 rounded-lg border border-[#F85149]/40 bg-[#F85149]/15 px-3 text-xs font-medium text-[#FF9B96] hover:bg-[#F85149]/25 cursor-pointer"
                          >
                            Remove comment
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {moderationTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06070D]/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[#2F354D] bg-[#171A27] p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#F1F3F9]">
              {moderationTarget.action === 'delete_post'
                ? 'Remove reported post?'
                : moderationTarget.action === 'delete_comment'
                  ? 'Remove reported comment?'
                  : moderationTarget.action === 'dismiss_report'
                    ? 'Dismiss report?'
                    : 'Resolve report?'}
            </h3>
            <p className="text-xs leading-relaxed text-[#A5AAB9]">
              {moderationTarget.action === 'delete_post'
                ? `This permanently deletes /communityPosts/${moderationTarget.report.postId} and marks report ${moderationTarget.report.id} as resolved.`
                : moderationTarget.action === 'delete_comment'
                  ? `This permanently deletes comment ${moderationTarget.report.commentId} and marks report ${moderationTarget.report.id} as resolved.`
                  : `This marks report ${moderationTarget.report.id} as ${moderationTarget.action === 'dismiss_report' ? 'dismissed' : 'resolved'} without deleting community content.`}
            </p>
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-[#A5AAB9]">Optional moderation note</span>
              <input
                type="text"
                maxLength={300}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Reason or follow-up note"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <SecondaryButton
                type="button"
                disabled={moderating}
                onClick={() => setModerationTarget(null)}
              >
                Cancel
              </SecondaryButton>
              <button
                type="button"
                disabled={moderating}
                onClick={() => void handleConfirmModeration()}
                className={`h-9 rounded-lg px-4 text-xs font-medium text-white cursor-pointer disabled:opacity-50 ${
                  moderationTarget.action === 'delete_post' ||
                  moderationTarget.action === 'delete_comment'
                    ? 'bg-[#D93831] hover:bg-[#E54B45]'
                    : 'bg-[#9164FF] hover:bg-[#7F4DF5]'
                }`}
              >
                {moderating
                  ? 'Working…'
                  : moderationTarget.action === 'delete_post'
                    ? 'Remove post'
                    : moderationTarget.action === 'delete_comment'
                      ? 'Remove comment'
                      : moderationTarget.action === 'dismiss_report'
                        ? 'Dismiss'
                        : 'Resolve'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
