import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart2,
  CornerDownRight,
  Eye,
  EyeOff,
  Flag,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { CommunityPostImage } from '@/src/components/community/CommunityPostImage';
import {
  ConfirmDialog,
  EmptyState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import {
  fetchCommunityPostComments,
  fetchCommunityPosts,
  fetchCommunityReports,
  invokeDeleteCommunityComment,
  invokeModerateCommunityPost,
  invokeModerateCommunityReport,
} from '@/src/lib/adminApi';
import { formatDateTime, shortenId } from '@/src/lib/utils';
import type {
  CommunityComment,
  CommunityPost,
  CommunityReportStatus,
  CommunityReportSummary,
} from '@/src/types/admin';

const REASON_LABELS: Record<string, string> = {
  INAPPROPRIATE_POST: 'Inappropriate post',
  INAPPROPRIATE: 'Inappropriate post',
  MISLEADING_INFO: 'Misleading information',
  MISINFORMATION: 'Misleading information',
  HARASSMENT: 'Harassment or bullying',
  SPAM: 'Spam or promotional ads',
  OFFENSIVE_LANGUAGE: 'Offensive language',
  IMPERSONATION: 'Fake account or impersonation',
  INAPPROPRIATE_IMAGE: 'Inappropriate image',
  ABUSIVE_COMMENT: 'Abusive comment',
  OTHER: 'Other guideline issue',
};

const SUPPORTED_TAGS = [
  'About to relapse',
  'Article',
  'Christian',
  'Dealing with urges',
  'Hindu',
  'I relapsed',
  "I'm new here",
  'Meme',
  'Motivation',
  'Muslim',
  'Need an accountability partner',
  'Question',
  'Random',
];

function getReasonLabel(report: CommunityReportSummary): string {
  if (report.reasonLabel) return report.reasonLabel;
  const key = (report.reason ?? 'OTHER').trim().toUpperCase();
  return REASON_LABELS[key] ?? 'Other guideline issue';
}

function getNormalizedReportStatus(raw: string | undefined): CommunityReportStatus {
  const upper = (raw ?? 'PENDING').trim().toUpperCase();
  if (upper === 'PENDING' || upper === 'OPEN') return 'PENDING';
  if (upper === 'UNDER_REVIEW') return 'UNDER_REVIEW';
  if (upper === 'RESOLVED' || upper === 'REVIEWED' || upper === 'REMOVED') return 'RESOLVED';
  if (upper === 'DISMISSED') return 'DISMISSED';
  return 'PENDING';
}

function getReportTargetType(report: CommunityReportSummary): 'POST' | 'COMMENT' {
  const upper = (report.targetType ?? '').trim().toUpperCase();
  if (upper === 'COMMENT' || upper === 'COMMUNITY_COMMENT') return 'COMMENT';
  if (report.commentId) return 'COMMENT';
  return 'POST';
}

function reportStatusTone(status: CommunityReportStatus) {
  if (status === 'RESOLVED') return 'operational' as const;
  if (status === 'DISMISSED') return 'neutral' as const;
  if (status === 'UNDER_REVIEW') return 'info' as const;
  return 'warning' as const;
}

function renderPollCard(poll: NonNullable<CommunityPost['poll']>) {
  const total = Math.max(poll.totalVotes, poll.voteCounts.reduce((a, b) => a + b, 0));
  return (
    <div className="space-y-2.5 rounded-lg border border-[#2F354D] bg-[#131624] p-3.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#F1F3F9]">
          <BarChart2 className="h-3.5 w-3.5 text-[#3CCDDC]" />
          {poll.question}
        </span>
        <span className="font-mono text-[11px] text-[#80879E] shrink-0">
          {total.toLocaleString()} vote{total === 1 ? '' : 's'}
        </span>
      </div>
      <div className="space-y-2">
        {poll.options.map((opt, idx) => {
          const count = poll.voteCounts[idx] ?? 0;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={`${opt}_${idx}`} className="space-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#E5E8F2]">{opt}</span>
                <span className="font-mono text-[#A5AAB9] tabular-nums">
                  {count} ({pct}%)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1F2333]">
                <div
                  className="h-full rounded-full bg-[#9164FF] transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CommunityPage() {
  const { isPreviewMode, adminProfile } = useAuth();
  const isOwner = adminProfile?.role === 'owner' && !isPreviewMode;

  const [sectionTab, setSectionTab] = useState<'posts' | 'reports'>('reports');
  const [loading, setLoading] = useState(false);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [reports, setReports] = useState<CommunityReportSummary[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    text: string;
  } | null>(null);

  // Post filters
  const [postSearch, setPostSearch] = useState('');
  const [postStatusFilter, setPostStatusFilter] = useState<'ALL' | 'ACTIVE' | 'HIDDEN'>('ALL');
  const [tagFilter, setTagFilter] = useState<string>('ALL');

  // Report filters
  const [reportStatusTab, setReportStatusTab] = useState<CommunityReportStatus | 'ALL'>('PENDING');
  const [reportTypeFilter, setReportTypeFilter] = useState<'ALL' | 'POST' | 'COMMENT'>('ALL');
  const [reportSearch, setReportSearch] = useState('');

  // Selected post drawer + lazy comments
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [postActionBusy, setPostActionBusy] = useState(false);
  const [postNote, setPostNote] = useState('');
  const [notifyAuthor, setNotifyAuthor] = useState(true);
  const [confirmDeletePost, setConfirmDeletePost] = useState<CommunityPost | null>(null);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<{
    postId: string;
    commentId: string;
    authorNickname: string;
  } | null>(null);

  // Selected report drawer
  const [selectedReport, setSelectedReport] = useState<CommunityReportSummary | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [notifyReportUser, setNotifyReportUser] = useState(true);
  const [reportActionBusy, setReportActionBusy] = useState(false);
  const [confirmReportAction, setConfirmReportAction] = useState<{
    report: CommunityReportSummary;
    action: 'under_review' | 'resolve_report' | 'dismiss_report' | 'delete_post' | 'delete_comment';
  } | null>(null);

  const loadData = useCallback(async () => {
    if (isPreviewMode) {
      setPosts([]);
      setReports([]);
      setErrorMsg(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [postRes, reportRes] = await Promise.all([
        fetchCommunityPosts(150),
        fetchCommunityReports(150),
      ]);
      if (postRes.availability === 'live' || postRes.availability === 'empty') {
        setPosts(postRes.data);
      } else {
        setPosts([]);
        setErrorMsg(postRes.message);
      }
      if (reportRes.availability === 'live' || reportRes.availability === 'empty') {
        setReports(reportRes.data);
      } else {
        setReports([]);
        if (!postRes.message) setErrorMsg(reportRes.message);
      }
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openPostDetail = useCallback(
    async (post: CommunityPost) => {
      setSelectedPost(post);
      setPostNote('');
      setNotifyAuthor(true);
      setComments([]);
      if (isPreviewMode) return;
      setCommentsLoading(true);
      try {
        const list = await fetchCommunityPostComments(post.postId);
        setComments(list);
      } catch {
        setComments([]);
      } finally {
        setCommentsLoading(false);
      }
    },
    [isPreviewMode]
  );

  const jumpToPostById = (postId: string | undefined) => {
    if (!postId) return;
    const found = posts.find((p) => p.postId === postId);
    setSelectedReport(null);
    setSectionTab('posts');
    if (found) {
      void openPostDetail(found);
    } else {
      setPostSearch(postId);
      setBanner({
        tone: 'warning',
        title: 'Post not in current batch',
        text: `Filtered Posts by ID "${postId}". It may have already been removed.`,
      });
    }
  };

  const handlePostModeration = async (
    post: CommunityPost,
    action: 'hide' | 'restore' | 'delete'
  ) => {
    setConfirmDeletePost(null);
    setPostActionBusy(true);
    setBanner(null);
    try {
      const res = await invokeModerateCommunityPost({
        postId: post.postId,
        action,
        note: postNote.trim() || undefined,
        notifyAuthor,
      });
      if (action === 'delete') {
        setPosts((prev) => prev.filter((p) => p.postId !== post.postId));
        setSelectedPost(null);
        setBanner({
          tone: 'success',
          title: 'Post deleted',
          text: `Removed post ${post.postId}${res.imageDeleted ? ' and its Spark-plan image doc' : ''}.${res.notificationSent ? ' Author notified.' : ''}`,
        });
      } else {
        const nextStatus = res.status === 'HIDDEN' ? 'HIDDEN' : 'ACTIVE';
        setPosts((prev) =>
          prev.map((p) =>
            p.postId === post.postId
              ? { ...p, status: nextStatus, updatedAt: new Date().toISOString() }
              : p
          )
        );
        setSelectedPost((prev) =>
          prev && prev.postId === post.postId
            ? { ...prev, status: nextStatus, updatedAt: new Date().toISOString() }
            : prev
        );
        setPostNote('');
        setBanner({
          tone: 'success',
          title: action === 'hide' ? 'Post hidden' : 'Post restored',
          text: `Status updated to ${nextStatus}.${res.notificationSent ? ' Moderation notification sent.' : ''}`,
        });
      }
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Post action failed',
        text: err instanceof Error ? err.message : 'Unable to update post.',
      });
    } finally {
      setPostActionBusy(false);
    }
  };

  const handleDeleteComment = async () => {
    if (!confirmDeleteComment) return;
    const target = confirmDeleteComment;
    setConfirmDeleteComment(null);
    setPostActionBusy(true);
    setBanner(null);
    try {
      const res = await invokeDeleteCommunityComment({
        postId: target.postId,
        commentId: target.commentId,
        notifyAuthor,
      });
      setComments((prev) => prev.filter((c) => c.commentId !== target.commentId));
      setPosts((prev) =>
        prev.map((p) =>
          p.postId === target.postId
            ? { ...p, commentCount: Math.max(0, p.commentCount - 1) }
            : p
        )
      );
      setBanner({
        tone: 'success',
        title: 'Comment deleted',
        text: `Removed comment ${target.commentId}.${res.notificationSent ? ' Author notified.' : ''}`,
      });
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Failed to delete comment',
        text: err instanceof Error ? err.message : 'Unable to remove comment.',
      });
    } finally {
      setPostActionBusy(false);
    }
  };

  const handleReportModeration = async (
    report: CommunityReportSummary,
    action: 'under_review' | 'resolve_report' | 'dismiss_report' | 'delete_post' | 'delete_comment'
  ) => {
    setConfirmReportAction(null);
    setReportActionBusy(true);
    setBanner(null);
    try {
      const res = await invokeModerateCommunityReport({
        reportId: report.id,
        action,
        postId: report.postId,
        commentId: report.commentId,
        decisionNote: decisionNote.trim().slice(0, 300) || undefined,
        notifyUser: notifyReportUser,
      });

      const updatedStatus = (res.status ?? 'RESOLVED') as CommunityReportStatus;
      setReports((prev) =>
        prev.map((r) =>
          r.id === report.id
            ? {
                ...r,
                status: updatedStatus,
                decisionNote: res.decisionNote ?? decisionNote.trim(),
                resolutionNote: res.decisionNote ?? decisionNote.trim(),
                moderationHistory: res.moderationHistory ?? r.moderationHistory,
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setSelectedReport((prev) =>
        prev && prev.id === report.id
          ? {
              ...prev,
              status: updatedStatus,
              decisionNote: res.decisionNote ?? decisionNote.trim(),
              resolutionNote: res.decisionNote ?? decisionNote.trim(),
              moderationHistory: res.moderationHistory ?? prev.moderationHistory,
              updatedAt: new Date().toISOString(),
            }
          : prev
      );
      if (action === 'delete_post' && report.postId) {
        setPosts((prev) => prev.filter((p) => p.postId !== report.postId));
      }
      setDecisionNote('');
      setBanner({
        tone: 'success',
        title: 'Report updated',
        text: `Report ${report.id} set to ${updatedStatus}${res.imageDeleted ? ' (post image also deleted)' : ''}${res.notificationSent ? ' · Notification sent.' : '.'}`,
      });
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Moderation failed',
        text: err instanceof Error ? err.message : 'Unable to moderate report.',
      });
    } finally {
      setReportActionBusy(false);
    }
  };

  const reportCounts = useMemo(() => {
    const counts = { ALL: reports.length, PENDING: 0, UNDER_REVIEW: 0, RESOLVED: 0, DISMISSED: 0 };
    for (const r of reports) {
      const s = getNormalizedReportStatus(r.status);
      counts[s] += 1;
    }
    return counts;
  }, [reports]);

  const availableTags = useMemo(() => {
    const set = new Set<string>(SUPPORTED_TAGS);
    for (const p of posts) {
      for (const t of p.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = postSearch.trim().toLowerCase();
    return posts.filter((p) => {
      if (postStatusFilter !== 'ALL' && p.status !== postStatusFilter) return false;
      if (tagFilter !== 'ALL' && !p.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return (
        p.postId.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.authorNickname.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [posts, postSearch, postStatusFilter, tagFilter]);

  const filteredReports = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return reports.filter((r) => {
      const s = getNormalizedReportStatus(r.status);
      const t = getReportTargetType(r);
      if (reportStatusTab !== 'ALL' && s !== reportStatusTab) return false;
      if (reportTypeFilter !== 'ALL' && t !== reportTypeFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        (r.postId ?? '').toLowerCase().includes(q) ||
        (r.commentId ?? '').toLowerCase().includes(q) ||
        (r.commentExcerpt ?? '').toLowerCase().includes(q) ||
        (r.targetAuthorNickname ?? '').toLowerCase().includes(q) ||
        getReasonLabel(r).toLowerCase().includes(q)
      );
    });
  }, [reports, reportStatusTab, reportTypeFilter, reportSearch]);

  const matchedPostForReport = useMemo(() => {
    if (!selectedReport?.postId) return null;
    return posts.find((p) => p.postId === selectedReport.postId) ?? null;
  }, [selectedReport, posts]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Community & Moderation"
        description="Review posts, polls, Spark-plan Firestore images, threaded comments, and reported content. User emails and private account details are never shown."
        actions={
          <SecondaryButton type="button" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            <span>Refresh</span>
          </SecondaryButton>
        }
      />

      {banner && <NoticeBanner tone={banner.tone} title={banner.title} message={banner.text} />}
      {errorMsg && <NoticeBanner tone="warning" title="Community access note" message={errorMsg} />}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Pending reports', value: reportCounts.PENDING, color: 'text-[#FFAF50]', onClick: () => { setSectionTab('reports'); setReportStatusTab('PENDING'); } },
          { label: 'Under review', value: reportCounts.UNDER_REVIEW, color: 'text-[#4B91FF]', onClick: () => { setSectionTab('reports'); setReportStatusTab('UNDER_REVIEW'); } },
          { label: 'Total posts', value: posts.length, color: 'text-[#B599FF]', onClick: () => setSectionTab('posts') },
          { label: 'Hidden posts', value: posts.filter((p) => p.status === 'HIDDEN').length, color: 'text-[#F56473]', onClick: () => { setSectionTab('posts'); setPostStatusFilter('HIDDEN'); } },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="rounded-xl border border-[#272C40] bg-[#171A27] p-4 text-left transition hover:border-[#3A415E] hover:bg-[#1B1F30] cursor-pointer"
          >
            <p className="text-xs text-[#A5AAB9]">{card.label}</p>
            <p className={`mt-1.5 text-2xl font-semibold tabular-nums ${card.color}`}>
              {card.value.toLocaleString()}
            </p>
          </button>
        ))}
      </div>

      {/* Main section switcher */}
      <div className="flex items-center gap-2 border-b border-[#272C40]">
        <button
          type="button"
          onClick={() => setSectionTab('reports')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium cursor-pointer transition ${
            sectionTab === 'reports'
              ? 'border-[#9164FF] text-[#FFFFFF]'
              : 'border-transparent text-[#80879E] hover:text-[#F1F3F9]'
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          <span>Moderation Queue ({reportCounts.ALL})</span>
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('posts')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium cursor-pointer transition ${
            sectionTab === 'posts'
              ? 'border-[#9164FF] text-[#FFFFFF]'
              : 'border-transparent text-[#80879E] hover:text-[#F1F3F9]'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          <span>Community Posts ({posts.length})</span>
        </button>
      </div>

      {sectionTab === 'reports' ? (
        <SectionCard
          title="Moderation Queue"
          subtitle="Supports POST & COMMENT targets, all 9 report reasons, and full moderation history"
        >
          {/* Status filter tabs */}
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            {(['PENDING', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED', 'ALL'] as const).map((st) => {
              const active = reportStatusTab === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReportStatusTab(st)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                    active
                      ? 'bg-[#262C42] text-[#FFFFFF] ring-1 ring-[#3D4666]'
                      : 'text-[#A5AAB9] hover:bg-[#1F2333]'
                  }`}
                >
                  <span>{st.replace('_', ' ')}</span>
                  <span className="rounded bg-[#171A27] px-1.5 py-0.5 font-mono text-[10px] text-[#A5AAB9]">
                    {reportCounts[st]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
              <input
                type="search"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Search report ID, post ID, comment excerpt, nickname, or reason…"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-xs text-[#F1F3F9] placeholder-[#6F768C]"
              />
            </div>
            <select
              value={reportTypeFilter}
              onChange={(e) => setReportTypeFilter(e.target.value as 'ALL' | 'POST' | 'COMMENT')}
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
            >
              <option value="ALL">All targets</option>
              <option value="POST">Posts only</option>
              <option value="COMMENT">Comments only</option>
            </select>
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : filteredReports.length === 0 ? (
            <EmptyState
              icon={<Flag className="h-6 w-6" />}
              title="No reports in this queue"
              description="Reports submitted from the Android Community feed appear here automatically."
            />
          ) : (
            <div className="space-y-3">
              {filteredReports.map((report) => {
                const status = getNormalizedReportStatus(report.status);
                const targetType = getReportTargetType(report);
                return (
                  <div
                    key={report.id}
                    onClick={() => {
                      setSelectedReport(report);
                      setDecisionNote(report.decisionNote ?? '');
                      setNotifyReportUser(true);
                    }}
                    className="rounded-lg border border-[#272C40] bg-[#1F2333]/60 p-4 text-xs transition hover:border-[#3A415E] hover:bg-[#1F2333] cursor-pointer"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#F1F3F9]">
                            {getReasonLabel(report)}
                          </span>
                          <StatusLabel
                            tone={reportStatusTone(status)}
                            label={status.replace('_', ' ')}
                          />
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                              targetType === 'COMMENT'
                                ? 'bg-[#3CCDDC]/15 text-[#3CCDDC]'
                                : 'bg-[#9164FF]/15 text-[#B599FF]'
                            }`}
                          >
                            {targetType}
                          </span>
                        </div>

                        {targetType === 'COMMENT' && report.commentExcerpt && (
                          <p className="rounded bg-[#131624] px-2.5 py-1.5 text-[11px] italic text-[#E5E8F2]">
                            &ldquo;{report.commentExcerpt}&rdquo;
                          </p>
                        )}

                        {report.details && (
                          <p className="text-[#A5AAB9]">{report.details}</p>
                        )}

                        <p className="font-mono text-[10px] text-[#6F768C]">
                          Report {shortenId(report.id)}
                          {report.targetAuthorNickname ? ` · Author: @${report.targetAuthorNickname}` : ''}
                          {report.postId ? ` · Post: ${shortenId(report.postId)}` : ''}
                          {report.commentId ? ` · Comment: ${shortenId(report.commentId)}` : ''}
                          {report.createdAt ? ` · ${formatDateTime(report.createdAt)}` : ''}
                        </p>
                      </div>

                      <span className="shrink-0 text-[11px] font-medium text-[#4B91FF]">
                        Review →
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      ) : (
        <SectionCard
          title="Community Posts"
          subtitle="Title, tags, polls, (Edited) badge, and lazy-loaded Spark-plan images"
        >
          <div className="mb-4 flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
              <input
                type="search"
                value={postSearch}
                onChange={(e) => setPostSearch(e.target.value)}
                placeholder="Search title, text, author nickname, tag, or post ID…"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-xs text-[#F1F3F9] placeholder-[#6F768C]"
              />
            </div>
            <select
              value={postStatusFilter}
              onChange={(e) => setPostStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'HIDDEN')}
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="HIDDEN">Hidden</option>
            </select>
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
            >
              <option value="ALL">All tags</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : filteredPosts.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="h-6 w-6" />}
              title="No community posts match"
              description="Adjust your search or tag filter to view more posts."
            />
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => (
                <div
                  key={post.postId}
                  onClick={() => void openPostDetail(post)}
                  className="rounded-lg border border-[#272C40] bg-[#1F2333]/60 p-4 text-xs transition hover:border-[#3A415E] hover:bg-[#1F2333] cursor-pointer"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-[#F1F3F9]">{post.title}</p>
                        {post.editedAt && (
                          <span className="rounded bg-[#272C40] px-1.5 py-0.5 text-[10px] text-[#A5AAB9]">
                            (Edited)
                          </span>
                        )}
                        <StatusLabel
                          tone={post.status === 'HIDDEN' ? 'error' : 'operational'}
                          label={post.status}
                        />
                        {post.imageId && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#131624] px-1.5 py-0.5 text-[10px] text-[#3CCDDC]">
                            <ImageIcon className="h-2.5 w-2.5" />
                            Image
                          </span>
                        )}
                        {post.poll && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#131624] px-1.5 py-0.5 text-[10px] text-[#B599FF]">
                            <BarChart2 className="h-2.5 w-2.5" />
                            Poll ({post.poll.totalVotes})
                          </span>
                        )}
                        {post.reportCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#FFAF50]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#FFAF50]">
                            <Flag className="h-2.5 w-2.5" />
                            {post.reportCount} report{post.reportCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {post.body && (
                        <p className="line-clamp-2 text-[#A5AAB9]">{post.body}</p>
                      )}

                      {post.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {post.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-[#2F354D] bg-[#131624] px-2 py-0.5 text-[10px] text-[#C8CEE0]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-[#6F768C]">
                        <span className="text-[#A5AAB9]">@{post.authorNickname}</span>
                        <span className="inline-flex items-center gap-1">
                          <ThumbsUp className="h-3 w-3" /> {post.likeCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="h-3 w-3" /> {post.commentCount}
                        </span>
                        <span className="font-mono">{formatDateTime(post.createdAt)}</span>
                      </div>
                    </div>

                    <span className="shrink-0 text-[11px] font-medium text-[#4B91FF]">
                      Inspect →
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* Post Detail Drawer */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-[#2F354D] bg-[#171A27] p-6">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[#F1F3F9]">{selectedPost.title}</h2>
                  {selectedPost.editedAt && (
                    <span className="rounded bg-[#272C40] px-1.5 py-0.5 text-[10px] text-[#A5AAB9]">
                      (Edited)
                    </span>
                  )}
                  <StatusLabel
                    tone={selectedPost.status === 'HIDDEN' ? 'error' : 'operational'}
                    label={selectedPost.status}
                  />
                </div>
                <p className="mt-1 text-xs text-[#80879E]">
                  @{selectedPost.authorNickname} · <span className="font-mono">{selectedPost.postId}</span> · {formatDateTime(selectedPost.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPost(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close post drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-xs">
              {selectedPost.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedPost.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-[#2F354D] bg-[#131624] px-2.5 py-0.5 text-[11px] text-[#D7DCF0]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="rounded-lg bg-[#1F2333] p-4 leading-relaxed text-[#F1F3F9] whitespace-pre-wrap">
                {selectedPost.body || 'No text content.'}
              </div>

              {selectedPost.imageId && (
                <CommunityPostImage
                  postId={selectedPost.postId}
                  imageId={selectedPost.imageId}
                  alt={selectedPost.title}
                />
              )}

              {selectedPost.poll && renderPollCard(selectedPost.poll)}

              {/* Post moderation actions */}
              {isOwner && (
                <div className="space-y-3 rounded-lg border border-[#272C40] bg-[#131624] p-4">
                  <p className="font-semibold text-[#F1F3F9]">Moderation actions</p>
                  <input
                    type="text"
                    maxLength={160}
                    value={postNote}
                    onChange={(e) => setPostNote(e.target.value)}
                    placeholder="Optional note included in the author's MODERATION notification…"
                    className="h-9 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] placeholder-[#6F768C]"
                  />
                  <label className="inline-flex items-center gap-2 text-[11px] text-[#A5AAB9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyAuthor}
                      onChange={(e) => setNotifyAuthor(e.target.checked)}
                      className="accent-[#9164FF]"
                    />
                    <span>Send a MODERATION notification to @{selectedPost.authorNickname}</span>
                  </label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {selectedPost.status === 'ACTIVE' ? (
                      <SecondaryButton
                        type="button"
                        disabled={postActionBusy}
                        onClick={() => void handlePostModeration(selectedPost, 'hide')}
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Hide post</span>
                      </SecondaryButton>
                    ) : (
                      <SecondaryButton
                        type="button"
                        disabled={postActionBusy}
                        onClick={() => void handlePostModeration(selectedPost, 'restore')}
                      >
                        <Eye className="h-3.5 w-3.5 text-[#46D291]" />
                        <span>Restore post</span>
                      </SecondaryButton>
                    )}
                    <button
                      type="button"
                      disabled={postActionBusy}
                      onClick={() => setConfirmDeletePost(selectedPost)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/15 px-3 text-xs font-medium text-[#FF9B96] hover:bg-[#F85149]/25 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete post{selectedPost.imageId ? ' & image' : ''}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Threaded Comments */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-[#F1F3F9]">
                    Comments ({commentsLoading ? '…' : comments.length})
                  </p>
                </div>

                {commentsLoading ? (
                  <div className="flex items-center gap-2 py-4 text-[#80879E]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#9164FF]" />
                    <span>Loading thread…</span>
                  </div>
                ) : comments.length === 0 ? (
                  <p className="rounded-lg border border-[#272C40] bg-[#131624] p-3 text-[#80879E]">
                    No comments on this post yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {comments.map((c) => {
                      const isReply = Boolean(c.parentCommentId || c.replyToNickname);
                      return (
                        <div
                          key={c.commentId}
                          className={`rounded-lg border border-[#272C40] bg-[#1F2333] p-3 ${
                            isReply ? 'ml-6 border-l-2 border-l-[#3CCDDC]/60' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-[#F1F3F9]">@{c.authorNickname}</span>
                                {isReply && c.replyToNickname && (
                                  <span className="inline-flex items-center gap-1 text-[10px] text-[#3CCDDC]">
                                    <CornerDownRight className="h-3 w-3" />
                                    Replying to @{c.replyToNickname}
                                  </span>
                                )}
                                {c.reportCount > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded bg-[#FFAF50]/15 px-1.5 py-0.5 text-[10px] text-[#FFAF50]">
                                    <Flag className="h-2.5 w-2.5" />
                                    {c.reportCount} report{c.reportCount === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-[#E5E8F2]">{c.body}</p>
                              <p className="mt-1 font-mono text-[10px] text-[#6F768C]">
                                {shortenId(c.commentId)}
                                {c.parentCommentId ? ` · parent ${shortenId(c.parentCommentId)}` : ''}
                                {c.createdAt ? ` · ${formatDateTime(c.createdAt)}` : ''}
                              </p>
                            </div>
                            {isOwner && (
                              <button
                                type="button"
                                disabled={postActionBusy}
                                onClick={() =>
                                  setConfirmDeleteComment({
                                    postId: selectedPost.postId,
                                    commentId: c.commentId,
                                    authorNickname: c.authorNickname,
                                  })
                                }
                                title="Delete comment"
                                className="rounded p-1.5 text-[#80879E] hover:bg-[#F85149]/15 hover:text-[#FF9B96] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report Detail Drawer */}
      {selectedReport && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-[#2F354D] bg-[#171A27] p-6">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[#F1F3F9]">
                    {getReasonLabel(selectedReport)}
                  </h2>
                  <StatusLabel
                    tone={reportStatusTone(getNormalizedReportStatus(selectedReport.status))}
                    label={getNormalizedReportStatus(selectedReport.status).replace('_', ' ')}
                  />
                  <span className="rounded bg-[#1F2333] px-1.5 py-0.5 font-mono text-[10px] text-[#3CCDDC]">
                    {getReportTargetType(selectedReport)}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-[#80879E]">{selectedReport.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close report drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-xs">
              <div className="space-y-2 rounded-lg border border-[#272C40] bg-[#131624] p-4">
                {selectedReport.targetAuthorNickname && (
                  <p className="text-[#A5AAB9]">
                    Target author:{' '}
                    <strong className="text-[#F1F3F9]">@{selectedReport.targetAuthorNickname}</strong>
                  </p>
                )}
                {selectedReport.postId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#A5AAB9]">
                      Post: {selectedReport.postId}
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpToPostById(selectedReport.postId)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4B91FF] hover:text-[#7AB0FF] cursor-pointer"
                    >
                      <span>Open post</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
                {selectedReport.commentId && (
                  <p className="font-mono text-[#A5AAB9]">
                    Comment: {selectedReport.commentId}
                  </p>
                )}
                {selectedReport.commentExcerpt && (
                  <div className="rounded bg-[#1F2333] p-3 italic text-[#F1F3F9]">
                    &ldquo;{selectedReport.commentExcerpt}&rdquo;
                  </div>
                )}
                {selectedReport.details && (
                  <p className="text-[#A5AAB9] leading-relaxed">{selectedReport.details}</p>
                )}
              </div>

              {matchedPostForReport?.imageId && (
                <div>
                  <p className="mb-1.5 font-medium text-[#80879E]">Reported post image preview</p>
                  <CommunityPostImage
                    postId={matchedPostForReport.postId}
                    imageId={matchedPostForReport.imageId}
                    alt={matchedPostForReport.title}
                  />
                </div>
              )}

              {isOwner && (
                <div className="space-y-3 rounded-lg border border-[#272C40] bg-[#131624] p-4">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[#A5AAB9]">Decision note</span>
                      <span className="font-mono text-[#6F768C]">{decisionNote.length}/300</span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={300}
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="Explain why this report is under review, resolved, or dismissed…"
                      className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-2.5 text-xs text-[#F1F3F9] placeholder-[#6F768C]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-2 text-[11px] text-[#A5AAB9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyReportUser}
                      onChange={(e) => setNotifyReportUser(e.target.checked)}
                      className="accent-[#9164FF]"
                    />
                    <span>Send a MODERATION notification (author on removal, reporter on update)</span>
                  </label>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <SecondaryButton
                      type="button"
                      disabled={reportActionBusy}
                      onClick={() =>
                        void handleReportModeration(selectedReport, 'under_review')
                      }
                    >
                      Mark under review
                    </SecondaryButton>
                    <SecondaryButton
                      type="button"
                      disabled={reportActionBusy}
                      onClick={() =>
                        void handleReportModeration(selectedReport, 'resolve_report')
                      }
                    >
                      Resolve
                    </SecondaryButton>
                    <SecondaryButton
                      type="button"
                      disabled={reportActionBusy}
                      onClick={() =>
                        void handleReportModeration(selectedReport, 'dismiss_report')
                      }
                    >
                      Dismiss
                    </SecondaryButton>
                    {getReportTargetType(selectedReport) === 'COMMENT' &&
                      selectedReport.postId &&
                      selectedReport.commentId && (
                        <button
                          type="button"
                          disabled={reportActionBusy}
                          onClick={() =>
                            setConfirmReportAction({
                              report: selectedReport,
                              action: 'delete_comment',
                            })
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/15 px-3 text-xs font-medium text-[#FF9B96] hover:bg-[#F85149]/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete comment
                        </button>
                      )}
                    {getReportTargetType(selectedReport) === 'POST' && selectedReport.postId && (
                      <button
                        type="button"
                        disabled={reportActionBusy}
                        onClick={() =>
                          setConfirmReportAction({
                            report: selectedReport,
                            action: 'delete_post',
                          })
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/15 px-3 text-xs font-medium text-[#FF9B96] hover:bg-[#F85149]/25 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete post
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Moderation History Timeline */}
              <div className="space-y-2.5">
                <p className="font-semibold text-[#F1F3F9]">Moderation history</p>
                {(selectedReport.moderationHistory ?? []).length === 0 ? (
                  <p className="rounded-lg border border-[#272C40] bg-[#131624] p-3 text-[#80879E]">
                    No moderation actions recorded on this report yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {[...(selectedReport.moderationHistory ?? [])]
                      .reverse()
                      .map((entry, idx) => (
                        <div
                          key={`${entry.atMillis}_${idx}`}
                          className="rounded-lg border border-[#272C40] bg-[#1F2333]/80 p-3 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <StatusLabel
                                tone={reportStatusTone(entry.status)}
                                label={entry.status.replace('_', ' ')}
                              />
                              <span className="font-mono text-[11px] text-[#E5E8F2]">
                                {entry.action}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-[#80879E]">
                              {entry.atMillis
                                ? formatDateTime(new Date(entry.atMillis).toISOString())
                                : '—'}
                            </span>
                          </div>
                          {entry.note && <p className="text-[#A5AAB9]">{entry.note}</p>}
                          <p className="font-mono text-[10px] text-[#6F768C]">
                            Moderator: {shortenId(entry.moderatorId)}
                          </p>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeletePost)}
        title="Delete community post?"
        description={`Permanently delete "${confirmDeletePost?.title ?? ''}"${confirmDeletePost?.imageId ? ' and its stored Firestore image' : ''}?`}
        confirmLabel="Delete post"
        busy={postActionBusy}
        onCancel={() => setConfirmDeletePost(null)}
        onConfirm={() => {
          if (confirmDeletePost) void handlePostModeration(confirmDeletePost, 'delete');
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteComment)}
        title="Delete comment?"
        description={`Permanently remove comment by @${confirmDeleteComment?.authorNickname ?? 'user'}?`}
        confirmLabel="Delete comment"
        busy={postActionBusy}
        onCancel={() => setConfirmDeleteComment(null)}
        onConfirm={() => void handleDeleteComment()}
      />

      <ConfirmDialog
        open={Boolean(confirmReportAction)}
        title={
          confirmReportAction?.action === 'delete_comment'
            ? 'Delete reported comment?'
            : 'Delete reported post?'
        }
        description={
          confirmReportAction?.action === 'delete_comment'
            ? 'Deletes the reported comment and records RESOLVED in moderationHistory.'
            : 'Deletes the reported post (and any Spark-plan image doc) and records RESOLVED in moderationHistory.'
        }
        confirmLabel="Confirm delete"
        busy={reportActionBusy}
        onCancel={() => setConfirmReportAction(null)}
        onConfirm={() => {
          if (confirmReportAction) {
            void handleReportModeration(confirmReportAction.report, confirmReportAction.action);
          }
        }}
      />
    </div>
  );
}
