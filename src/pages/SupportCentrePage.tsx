import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  LifeBuoy,
  Lock,
  Mail,
  MailOpen,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { AssistantGuideDrawer } from '@/src/components/support/AssistantGuideDrawer';
import { StrictOverridePanel } from '@/src/components/support/StrictOverridePanel';
import { SupportAttachments } from '@/src/components/support/SupportAttachments';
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
  fetchSupportAssistantConfig,
  fetchSupportCase,
  fetchSupportCases,
  invokeCreateSupportCase,
  invokeDraftSupportReply,
  invokeMarkSupportCaseRead,
  invokeReplySupportCase,
  updateSupportCaseRecord,
  type QueryOutcome,
} from '@/src/lib/adminApi';
import {
  SUPPORT_PRIORITY_VALUES,
  SUPPORT_STATUS_VALUES,
  validateSupportCaseInput,
} from '@/src/lib/validation';
import { downloadCsv, formatDateTime, shortenId } from '@/src/lib/utils';
import type {
  AssistantTone,
  SupportAssistantConfig,
  SupportCase,
  SupportPriority,
  SupportStatus,
} from '@/src/types/admin';

type QueueTab =
  | 'all'
  | 'unread'
  | 'needs_reply'
  | 'in_progress'
  | 'replied'
  | 'resolved'
  | 'closed'
  | 'mine';

type SortOption = 'smart' | 'newest' | 'oldest' | 'urgent';

const PRIORITY_WEIGHT: Record<SupportPriority, number> = {
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
};

function hasAdminReply(item: SupportCase): boolean {
  if ((item.replies ?? []).some((r) => r.senderRole === 'admin')) return true;
  return Boolean(item.lastReplyAt || item.lastReplyText);
}

function getReplyCount(item: SupportCase): number {
  const count = (item.replies ?? []).length;
  if (count > 0) return count;
  return item.lastReplyAt || item.lastReplyText ? 1 : 0;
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

function isAndroidSource(item: SupportCase): boolean {
  return item.source === 'supportReports' || item.source === 'android_app';
}

function truncateText(text: string | undefined, maxLen = 78): string {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trimEnd()}…`;
}

function toMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCompactTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = toMs(iso);
  if (!ms) return '—';
  const diffMs = Date.now() - ms;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin >= 0 && diffMin < 1) return 'Just now';
  if (diffMin >= 1 && diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs >= 1 && diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays >= 1 && diffDays < 7) return `${diffDays}d ago`;
  return formatDateTime(iso);
}

export function SupportCentrePage() {
  const { adminProfile, isPreviewMode } = useAuth();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('userId') ?? '';

  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<SupportCase[]> | null>(null);
  const [search, setSearch] = useState(initialQuery);
  const [activeTab, setActiveTab] = useState<QueueTab>(() => {
    const param = searchParams.get('tab');
    const validTabs: QueueTab[] = [
      'all',
      'unread',
      'needs_reply',
      'in_progress',
      'replied',
      'resolved',
      'closed',
      'mine',
    ];
    return param && validTabs.includes(param as QueueTab) ? (param as QueueTab) : 'all';
  });
  const [priorityFilter, setPriorityFilter] = useState<'all' | SupportPriority>('all');
  const [sortBy, setSortBy] = useState<SortOption>('smart');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [readBusyId, setReadBusyId] = useState<string | null>(null);

  const [selected, setSelected] = useState<SupportCase | null>(null);
  const [draftStatus, setDraftStatus] = useState<SupportStatus>('open');
  const [draftPriority, setDraftPriority] = useState<SupportPriority>('normal');
  const [draftNotes, setDraftNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [copiedCaseId, setCopiedCaseId] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState<SupportStatus>('waiting_user');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantConfig, setAssistantConfig] = useState<SupportAssistantConfig | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [draftHint, setDraftHint] = useState('');
  const [draftTone, setDraftTone] = useState<AssistantTone>('friendly');
  const [draftingAi, setDraftingAi] = useState(false);
  const [draftNotice, setDraftNotice] = useState<{
    tone: 'info' | 'warning' | 'error';
    title: string;
    text: string;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUserId, setNewUserId] = useState(initialQuery);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState<SupportPriority>('normal');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pageBanner, setPageBanner] = useState<{ tone: 'success' | 'error'; title: string; text: string } | null>(null);

  useEffect(() => {
    const uidParam = searchParams.get('userId');
    if (uidParam !== null) {
      setSearch(uidParam);
      setNewUserId(uidParam);
    }
    const tabParam = searchParams.get('tab');
    const validTabs: QueueTab[] = [
      'all',
      'unread',
      'needs_reply',
      'in_progress',
      'replied',
      'resolved',
      'closed',
      'mine',
    ];
    if (tabParam && validTabs.includes(tabParam as QueueTab)) {
      setActiveTab(tabParam as QueueTab);
    }
  }, [searchParams]);

  // Reset pagination whenever filters/search/sort change.
  useEffect(() => {
    setPage(1);
  }, [search, activeTab, priorityFilter, sortBy, pageSize]);

  const loadCases = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode displays no invented support tickets. Connect Firebase and Android submission to triage real cases.',
        source: '/supportCases + /supportReports',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchSupportCases(250);
      setOutcome(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  const loadAssistantConfig = useCallback(async () => {
    if (isPreviewMode) return;
    try {
      const res = await fetchSupportAssistantConfig();
      setAssistantConfig(res.config);
      setDraftTone(res.config.tone);
      setAiConfigured(res.aiConfigured);
    } catch {
      setAiConfigured(null);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadAssistantConfig();
  }, [loadAssistantConfig]);

  const patchLocalCase = useCallback((caseId: string, patch: Partial<SupportCase>) => {
    setOutcome((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        data: prev.data.map((row) => (row.caseId === caseId ? { ...row, ...patch } : row)),
      };
    });
    setSelected((prev) => (prev && prev.caseId === caseId ? { ...prev, ...patch } : prev));
  }, []);

  // Keep the open ticket synced automatically when Android redeems an override or sends a screenshot/reply.
  const selectedCaseId = selected?.caseId ?? null;
  useEffect(() => {
    if (!selectedCaseId || isPreviewMode) return;
    let cancelled = false;
    const syncTicket = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const latest = await fetchSupportCase(selectedCaseId);
        if (cancelled || !latest) return;
        patchLocalCase(selectedCaseId, {
          status: latest.status,
          priority: latest.priority,
          internalNotes: latest.internalNotes,
          attachments: latest.attachments,
          activeOverrideSummary: latest.activeOverrideSummary,
          replies: latest.replies,
          lastReplyText: latest.lastReplyText,
          lastReplyAt: latest.lastReplyAt,
          lastReplyRole: latest.lastReplyRole,
          updatedAt: latest.updatedAt,
        });
      } catch {
        // Silent background sync retry on next interval.
      }
    };

    const timer = window.setInterval(() => {
      void syncTicket();
    }, 12000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedCaseId, isPreviewMode, patchLocalCase]);

  const toggleReadState = useCallback(
    async (item: SupportCase, read: boolean, options?: { silent?: boolean }) => {
      if (isPreviewMode) return;
      if (!options?.silent) setReadBusyId(item.caseId);
      const optimisticPatch: Partial<SupportCase> = read
        ? {
            readAt: new Date().toISOString(),
            readByUid: adminProfile?.uid,
            readByName: adminProfile?.displayName || adminProfile?.email || 'Administrator',
          }
        : {
            readAt: null,
            readByUid: undefined,
            readByName: undefined,
          };
      patchLocalCase(item.caseId, optimisticPatch);
      try {
        const res = await invokeMarkSupportCaseRead({ caseId: item.caseId, read });
        patchLocalCase(item.caseId, {
          readAt: res.readAt ?? (read ? optimisticPatch.readAt : null),
          readByUid: res.readByUid ?? undefined,
          readByName: res.readByName ?? undefined,
        });
      } catch {
        // Revert quietly on failure when auto-marking read; show banner on explicit toggle.
        patchLocalCase(item.caseId, {
          readAt: item.readAt ?? null,
          readByUid: item.readByUid,
          readByName: item.readByName,
        });
        if (!options?.silent) {
          setPageBanner({
            tone: 'error',
            title: 'Could not update read state',
            text: 'Ensure the latest Cloudflare backend update is deployed and try again.',
          });
        }
      } finally {
        if (!options?.silent) setReadBusyId(null);
      }
    },
    [adminProfile, isPreviewMode, patchLocalCase]
  );

  const openCase = (item: SupportCase) => {
    setSelected(item);
    setDraftStatus(item.status);
    setDraftPriority(item.priority);
    setDraftNotes(item.internalNotes ?? '');
    setSaveMessage(null);
    setCopiedCaseId(false);
    setReplyText('');
    setReplyStatus(
      item.status === 'open' || item.status === 'in_progress' ? 'waiting_user' : item.status
    );
    setReplyFeedback(null);
    setDraftHint('');
    setDraftNotice(null);

    if (!item.readAt && !isPreviewMode) {
      void toggleReadState(item, true, { silent: true });
    }
  };

  const handleDraftWithAi = async () => {
    if (!selected || isPreviewMode) return;
    setDraftingAi(true);
    setDraftNotice(null);
    setReplyFeedback(null);
    try {
      const res = await invokeDraftSupportReply({
        caseId: selected.caseId,
        tone: draftTone,
        ...(draftHint.trim() ? { adminHint: draftHint.trim() } : {}),
      });
      setReplyText(res.draftReply);
      setReplyStatus(res.suggestedStatus);
      setDraftNotice({
        tone: res.needsHumanFollowUp ? 'warning' : 'info',
        title: res.needsHumanFollowUp ? 'Draft ready — review carefully' : 'AI draft ready to review',
        text: `${res.reason} Edit anything you like before clicking Send reply.`,
      });
    } catch (error) {
      setDraftNotice({
        tone: 'error',
        title: 'Unable to draft reply',
        text: error instanceof Error ? error.message : 'Unable to generate an AI reply draft.',
      });
    } finally {
      setDraftingAi(false);
    }
  };

  const handleSendReply = async () => {
    if (!selected || isPreviewMode) return;
    const trimmed = replyText.trim();
    if (!trimmed) {
      setReplyFeedback({ tone: 'error', text: 'Write a reply message first.' });
      return;
    }
    setSendingReply(true);
    setReplyFeedback(null);
    try {
      const res = await invokeReplySupportCase({
        caseId: selected.caseId,
        message: trimmed,
        nextStatus: replyStatus,
      });
      setReplyText('');
      const nextStatus = res.status ?? replyStatus;
      setDraftStatus(nextStatus);
      patchLocalCase(selected.caseId, {
        status: nextStatus,
        assignedToUid: adminProfile?.uid,
        assignedToName: adminProfile?.displayName,
        lastReplyText: trimmed.slice(0, 240),
        lastReplyAt: res.reply?.createdAt ?? new Date().toISOString(),
        lastReplyRole: 'admin',
        readAt: new Date().toISOString(),
        readByUid: adminProfile?.uid,
        readByName: adminProfile?.displayName,
        replies: res.reply ? [...(selected.replies ?? []), res.reply] : selected.replies,
      });
      setReplyFeedback({
        tone: res.pushStatus === 'sent' ? 'success' : 'warning',
        text: res.pushNote ?? 'Reply saved to the ticket.',
      });
    } catch (error) {
      setReplyFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to send reply.',
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleCopyCaseId = async () => {
    if (!selected?.caseId) return;
    try {
      await navigator.clipboard.writeText(selected.caseId);
      setCopiedCaseId(true);
      setTimeout(() => setCopiedCaseId(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) return;
    setCreateError(null);
    const err = validateSupportCaseInput({
      userId: newUserId,
      userEmail: newUserEmail,
      subject: newSubject,
      description: newDescription,
      priority: newPriority,
    });
    if (err) {
      setCreateError(err);
      return;
    }
    setCreating(true);
    try {
      const res = await invokeCreateSupportCase({
        userId: newUserId.trim(),
        ...(newUserEmail.trim() ? { userEmail: newUserEmail.trim() } : {}),
        subject: newSubject.trim(),
        description: newDescription.trim(),
        priority: newPriority,
      });
      setCreateOpen(false);
      setNewUserId('');
      setNewUserEmail('');
      setNewSubject('');
      setNewDescription('');
      setNewPriority('normal');
      setPageBanner({
        tone: 'success',
        title: 'Support case logged',
        text: `Case ${res.caseId ?? ''} created and added to the queue.`,
      });
      await loadCases();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Unable to create support case.');
    } finally {
      setCreating(false);
    }
  };

  const executeSave = async () => {
    if (!selected || isPreviewMode) return;
    setConfirmCloseOpen(false);
    setSaving(true);
    setSaveMessage(null);
    try {
      await updateSupportCaseRecord(selected.caseId, {
        status: draftStatus,
        priority: draftPriority,
        internalNotes: draftNotes,
        assignedToUid: adminProfile?.uid,
        assignedToName: adminProfile?.displayName,
      });
      setSaveMessage({ tone: 'success', text: 'Support case updated.' });
      patchLocalCase(selected.caseId, {
        status: draftStatus,
        priority: draftPriority,
        internalNotes: draftNotes,
        assignedToUid: adminProfile?.uid,
        assignedToName: adminProfile?.displayName,
        updatedAt: new Date().toISOString(),
        readAt: new Date().toISOString(),
        readByUid: adminProfile?.uid,
        readByName: adminProfile?.displayName,
      });
    } catch (error) {
      setSaveMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to save case changes.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (selected && selected.status !== 'closed' && draftStatus === 'closed') {
      setConfirmCloseOpen(true);
      return;
    }
    void executeSave();
  };

  const allCases = useMemo(() => outcome?.data ?? [], [outcome]);

  const counts = useMemo(() => {
    let unread = 0;
    let needsReply = 0;
    let inProgress = 0;
    let replied = 0;
    let resolved = 0;
    let closed = 0;
    let mine = 0;
    const myUid = adminProfile?.uid ?? '';
    const myName = (adminProfile?.displayName ?? '').trim().toLowerCase();

    for (const c of allCases) {
      if (isCaseUnread(c)) unread += 1;
      if (isNeedsReply(c)) needsReply += 1;
      if (c.status === 'in_progress') inProgress += 1;
      if (hasAdminReply(c)) replied += 1;
      if (c.status === 'resolved') resolved += 1;
      if (c.status === 'closed') closed += 1;
      if (
        (myUid && c.assignedToUid === myUid) ||
        (myName && (c.assignedToName ?? '').trim().toLowerCase() === myName)
      ) {
        mine += 1;
      }
    }

    return {
      all: allCases.length,
      unread,
      needs_reply: needsReply,
      in_progress: inProgress,
      replied,
      resolved,
      closed,
      mine,
    };
  }, [allCases, adminProfile]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const myUid = adminProfile?.uid ?? '';
    const myName = (adminProfile?.displayName ?? '').trim().toLowerCase();

    const matched = allCases.filter((c) => {
      if (activeTab === 'unread' && !isCaseUnread(c)) return false;
      if (activeTab === 'needs_reply' && !isNeedsReply(c)) return false;
      if (activeTab === 'in_progress' && c.status !== 'in_progress') return false;
      if (activeTab === 'replied' && !hasAdminReply(c)) return false;
      if (activeTab === 'resolved' && c.status !== 'resolved') return false;
      if (activeTab === 'closed' && c.status !== 'closed') return false;
      if (
        activeTab === 'mine' &&
        !(
          (myUid && c.assignedToUid === myUid) ||
          (myName && (c.assignedToName ?? '').trim().toLowerCase() === myName)
        )
      ) {
        return false;
      }
      if (priorityFilter !== 'all' && c.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        c.caseId.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        (c.userEmail ?? '').toLowerCase().includes(q) ||
        c.userId.toLowerCase().includes(q) ||
        (c.assignedToName ?? '').toLowerCase().includes(q)
      );
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'oldest') {
        return toMs(a.updatedAt ?? a.createdAt) - toMs(b.updatedAt ?? b.createdAt);
      }
      if (sortBy === 'urgent') {
        const diff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
        if (diff !== 0) return diff;
        return toMs(b.updatedAt ?? b.createdAt) - toMs(a.updatedAt ?? a.createdAt);
      }
      if (sortBy === 'smart') {
        const rank = (c: SupportCase) => {
          if (isCaseUnread(c)) return 0;
          if (isNeedsReply(c)) return 1;
          if (c.status !== 'resolved' && c.status !== 'closed') return 2;
          if (c.status === 'resolved') return 3;
          return 4;
        };
        const rDiff = rank(a) - rank(b);
        if (rDiff !== 0) return rDiff;
      }
      return toMs(b.updatedAt ?? b.createdAt) - toMs(a.updatedAt ?? a.createdAt);
    });
  }, [allCases, search, activeTab, priorityFilter, sortBy, adminProfile]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const paginated = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageStart, pageSize]
  );

  const selectedIndex = useMemo(
    () => (selected ? filtered.findIndex((c) => c.caseId === selected.caseId) : -1),
    [filtered, selected]
  );

  const handleExportCsv = () => {
    downloadCsv(
      'digital-control-support-cases.csv',
      [
        'Case ID',
        'Source',
        'User ID',
        'User Email',
        'Subject',
        'Status',
        'Read State',
        'Reply State',
        'Replies',
        'Priority',
        'Assigned',
        'Updated At',
      ],
      filtered.map((c) => [
        c.caseId,
        isAndroidSource(c) ? 'supportReports' : 'supportCases',
        c.userId,
        c.userEmail ?? '',
        c.subject,
        c.status,
        isCaseUnread(c) ? 'unread' : 'read',
        hasAdminReply(c) ? 'replied' : 'awaiting_reply',
        String(getReplyCount(c)),
        c.priority,
        c.assignedToName ?? '',
        c.updatedAt ?? '',
      ])
    );
  };

  const statusTone = (status: SupportStatus) => {
    if (status === 'resolved' || status === 'closed') return 'operational';
    if (status === 'in_progress') return 'info';
    if (status === 'waiting_user') return 'warning';
    return 'pending';
  };

  const priorityTone = (priority: SupportPriority) => {
    if (priority === 'urgent') return 'error';
    if (priority === 'high') return 'warning';
    if (priority === 'normal') return 'info';
    return 'neutral';
  };

  const queueTabs: Array<{ id: QueueTab; label: string; count: number; accent?: string }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'unread', label: 'Unread', count: counts.unread, accent: 'text-[#B599FF]' },
    { id: 'needs_reply', label: 'Needs reply', count: counts.needs_reply, accent: 'text-[#FFAF50]' },
    { id: 'in_progress', label: 'In progress', count: counts.in_progress, accent: 'text-[#4B91FF]' },
    { id: 'replied', label: 'Replied', count: counts.replied, accent: 'text-[#46D291]' },
    { id: 'resolved', label: 'Resolved', count: counts.resolved },
    { id: 'closed', label: 'Closed', count: counts.closed },
    { id: 'mine', label: 'Assigned to me', count: counts.mine },
  ];

  const summaryCards: Array<{
    tab: QueueTab;
    label: string;
    value: number;
    hint: string;
    dotColor: string;
    borderActive: string;
  }> = [
    {
      tab: 'unread',
      label: 'Unread',
      value: counts.unread,
      hint: 'Untouched open requests',
      dotColor: 'bg-[#9164FF]',
      borderActive: 'border-[#9164FF]/70 bg-[#9164FF]/[0.08]',
    },
    {
      tab: 'needs_reply',
      label: 'Needs reply',
      value: counts.needs_reply,
      hint: 'Waiting for your response',
      dotColor: 'bg-[#FFAF50]',
      borderActive: 'border-[#FFAF50]/70 bg-[#FFAF50]/[0.08]',
    },
    {
      tab: 'replied',
      label: 'Replied',
      value: counts.replied,
      hint: 'At least one reply sent',
      dotColor: 'bg-[#3CCDDC]',
      borderActive: 'border-[#3CCDDC]/70 bg-[#3CCDDC]/[0.08]',
    },
    {
      tab: 'resolved',
      label: 'Resolved',
      value: counts.resolved,
      hint: 'Marked solved',
      dotColor: 'bg-[#46D291]',
      borderActive: 'border-[#46D291]/70 bg-[#46D291]/[0.08]',
    },
    {
      tab: 'closed',
      label: 'Closed',
      value: counts.closed,
      hint: 'Completed & locked',
      dotColor: 'bg-[#6F768C]',
      borderActive: 'border-[#6F768C]/70 bg-[#1F2333]',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Support Centre"
        description="Triage unread reports, track which requests have been replied to, and keep resolved or closed cases neatly separated."
        actions={
          <>
            <SecondaryButton
              type="button"
              onClick={() => {
                if (!assistantConfig) void loadAssistantConfig();
                setAssistantOpen(true);
              }}
              disabled={isPreviewMode}
            >
              <Sparkles className="h-4 w-4 text-[#B599FF]" />
              <span>Assistant guide</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={handleExportCsv} disabled={filtered.length === 0}>
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void loadCases()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Refresh</span>
            </SecondaryButton>
            <PrimaryButton
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
              disabled={isPreviewMode}
            >
              <Plus className="h-4 w-4" />
              <span>New case</span>
            </PrimaryButton>
          </>
        }
      />

      {pageBanner && (
        <NoticeBanner tone={pageBanner.tone} title={pageBanner.title} message={pageBanner.text} />
      )}

      {outcome && (outcome.availability === 'permission_denied' || outcome.availability === 'error') && (
        <NoticeBanner tone="warning" title="Support collection status" message={outcome.message} />
      )}

      {/* Triage Snapshot Cards (click to filter queue) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {summaryCards.map((card) => {
          const isActive = activeTab === card.tab;
          return (
            <button
              key={card.tab}
              type="button"
              onClick={() => setActiveTab((prev) => (prev === card.tab ? 'all' : card.tab))}
              className={`group rounded-xl border p-4 text-left transition cursor-pointer ${
                isActive
                  ? card.borderActive
                  : 'border-[#272C40] bg-[#171A27] hover:border-[#39415D] hover:bg-[#1B1F30]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A5AAB9]">{card.label}</span>
                <span className={`h-2 w-2 rounded-full ${card.dotColor}`} />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-[#FFFFFF] tabular-nums">
                {card.value.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6F768C]">{card.hint}</p>
            </button>
          );
        })}
      </div>

      <SectionCard
        title="Support inbox"
        subtitle={`${counts.all.toLocaleString()} total ticket(s) · Sources: /supportCases & /supportReports`}
      >
        {/* Queue Tabs */}
        <div className="mb-4 flex items-center gap-1.5 overflow-x-auto border-b border-[#272C40] pb-3">
          {queueTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[#262C42] text-[#FFFFFF] ring-1 ring-[#3D4666]'
                    : 'text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    active ? 'bg-[#171A27] text-[#F1F3F9]' : `bg-[#1F2333] ${tab.accent ?? 'text-[#80879E]'}`
                  }`}
                >
                  {tab.count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Priority & Sort */}
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subject, message, case ID, email, or assignee…"
              className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-sm text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | SupportPriority)}
              aria-label="Filter by priority"
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] focus:border-[#9164FF] focus:outline-none"
            >
              <option value="all">All priorities</option>
              {SUPPORT_PRIORITY_VALUES.map((p) => (
                <option key={p} value={p}>
                  Priority: {p}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort queue"
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] focus:border-[#9164FF] focus:outline-none"
            >
              <option value="smart">Sort: Action needed first</option>
              <option value="newest">Sort: Newest updated</option>
              <option value="oldest">Sort: Oldest first</option>
              <option value="urgent">Sort: Highest priority</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton rows={6} />
        ) : paginated.length === 0 ? (
          <EmptyState
            icon={<LifeBuoy className="h-6 w-6" />}
            title={activeTab === 'all' ? 'No support cases found' : 'Nothing in this view'}
            description={
              activeTab === 'all'
                ? 'Try clearing your search or log a new case above.'
                : 'No tickets match this filter right now. Switch back to All to see the full queue.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#272C40] text-[#80879E]">
                    <th className="pb-3 pl-3 pr-4 font-medium">Request</th>
                    <th className="pb-3 pr-4 font-medium">Reply state</th>
                    <th className="pb-3 pr-4 font-medium">Status</th>
                    <th className="pb-3 pr-4 font-medium">Priority</th>
                    <th className="pb-3 pr-4 font-medium">Assigned</th>
                    <th className="pb-3 pr-4 font-medium">Updated</th>
                    <th className="pb-3 pr-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222738]">
                  {paginated.map((item) => {
                    const unread = isCaseUnread(item);
                    const replied = hasAdminReply(item);
                    const replyCount = getReplyCount(item);
                    const isClosed = item.status === 'closed';
                    const isResolved = item.status === 'resolved';
                    const previewLine =
                      replied && item.lastReplyText
                        ? `${item.lastReplyRole === 'user' ? 'User' : 'Replied'}: ${truncateText(item.lastReplyText, 68)}`
                        : truncateText(item.description, 68);

                    return (
                      <tr
                        key={item.caseId}
                        onClick={() => openCase(item)}
                        className={`cursor-pointer transition ${
                          unread
                            ? 'bg-[#9164FF]/[0.05] hover:bg-[#9164FF]/[0.09]'
                            : isClosed || isResolved
                              ? 'opacity-75 hover:bg-[#1F2333]/50 hover:opacity-100'
                              : 'hover:bg-[#1F2333]/55'
                        }`}
                      >
                        <td
                          className={`py-3.5 pl-3 pr-4 max-w-[320px] border-l-2 ${
                            unread
                              ? 'border-[#9164FF]'
                              : isNeedsReply(item)
                                ? 'border-[#FFAF50]/70'
                                : isResolved
                                  ? 'border-[#46D291]/50'
                                  : isClosed
                                    ? 'border-[#4A5068]/50'
                                    : 'border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            {unread ? (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-[#9164FF] shadow-[0_0_8px_#9164FF]"
                                title="Unread request"
                              />
                            ) : isClosed ? (
                              <Lock className="h-3 w-3 shrink-0 text-[#6F768C]" />
                            ) : isResolved ? (
                              <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#46D291]" />
                            ) : null}
                            <p
                              className={`truncate ${
                                unread ? 'font-semibold text-[#FFFFFF]' : 'font-medium text-[#E5E8F2]'
                              }`}
                            >
                              {item.subject}
                            </p>
                          </div>

                          {previewLine && (
                            <p className="mt-1 truncate text-[11px] text-[#80879E]">{previewLine}</p>
                          )}

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6F768C]">
                            <span className="truncate text-[#A5AAB9]">
                              {item.userEmail ?? shortenId(item.userId)}
                            </span>
                            <span className="text-[#3A4058]">·</span>
                            <span className="font-mono">{shortenId(item.caseId)}</span>
                            {isAndroidSource(item) && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#1F2333] px-1.5 py-0.5 text-[10px] text-[#3CCDDC]">
                                <Smartphone className="h-2.5 w-2.5" />
                                Android
                              </span>
                            )}
                            {((item.attachments?.length ?? 0) +
                              (item.replies ?? []).reduce(
                                (sum, r) => sum + (r.attachments?.length ?? 0),
                                0
                              )) > 0 && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#1F2333] px-1.5 py-0.5 text-[10px] text-[#A5AAB9]">
                                <ImageIcon className="h-2.5 w-2.5" />
                                {(item.attachments?.length ?? 0) +
                                  (item.replies ?? []).reduce(
                                    (sum, r) => sum + (r.attachments?.length ?? 0),
                                    0
                                  )}
                              </span>
                            )}
                            {item.activeOverrideSummary && (
                              <span
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  item.activeOverrideSummary.status === 'ACTIVE'
                                    ? 'bg-[#46D291]/12 text-[#46D291]'
                                    : item.activeOverrideSummary.status === 'CONSUMED'
                                      ? 'bg-[#3CCDDC]/12 text-[#3CCDDC]'
                                      : 'bg-[#1F2333] text-[#80879E]'
                                }`}
                              >
                                <KeyRound className="h-2.5 w-2.5" />
                                Override {item.activeOverrideSummary.status.toLowerCase()}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap">
                          {replied ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#46D291]">
                                <MessageSquare className="h-3.5 w-3.5" />
                                Replied{replyCount > 1 ? ` · ${replyCount}` : ''}
                              </span>
                              {item.lastReplyAt && (
                                <p className="font-mono text-[10px] text-[#6F768C]">
                                  {formatCompactTime(item.lastReplyAt)}
                                </p>
                              )}
                            </div>
                          ) : isClosed ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#80879E]">
                              <Lock className="h-3 w-3" />
                              Closed
                            </span>
                          ) : isResolved ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#46D291]">
                              <Check className="h-3.5 w-3.5" />
                              Resolved
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FFAF50]">
                              <Clock className="h-3.5 w-3.5" />
                              Awaiting reply
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap">
                          <StatusLabel
                            tone={statusTone(item.status)}
                            label={item.status.replace('_', ' ')}
                          />
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap">
                          <StatusLabel tone={priorityTone(item.priority)} label={item.priority} />
                        </td>

                        <td className="py-3.5 pr-4 text-[#A5AAB9] whitespace-nowrap">
                          {item.assignedToName ? (
                            <span>{item.assignedToName}</span>
                          ) : (
                            <span className="text-[#6F768C]">Unassigned</span>
                          )}
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap">
                          <p className="text-[11px] text-[#E5E8F2]">
                            {formatCompactTime(item.updatedAt ?? item.createdAt)}
                          </p>
                          <p className="font-mono text-[10px] text-[#6F768C] tabular-nums">
                            {formatDateTime(item.updatedAt ?? item.createdAt)}
                          </p>
                        </td>

                        <td
                          className="py-3.5 pr-2 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {!isClosed && !isResolved && (
                              <button
                                type="button"
                                disabled={readBusyId === item.caseId || isPreviewMode}
                                onClick={() => void toggleReadState(item, !Boolean(item.readAt))}
                                title={item.readAt ? 'Mark as unread' : 'Mark as read'}
                                aria-label={item.readAt ? 'Mark as unread' : 'Mark as read'}
                                className="rounded-lg p-1.5 text-[#80879E] hover:bg-[#262C42] hover:text-[#F1F3F9] disabled:opacity-40 cursor-pointer"
                              >
                                {item.readAt ? (
                                  <Mail className="h-3.5 w-3.5" />
                                ) : (
                                  <MailOpen className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openCase(item)}
                              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#4B91FF] hover:bg-[#4B91FF]/10 hover:text-[#7AB0FF] cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="mt-4 flex flex-col gap-3 border-t border-[#272C40] pt-4 text-xs text-[#A5AAB9] sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="tabular-nums">
                  Showing{' '}
                  <strong className="text-[#F1F3F9]">
                    {pageStart + 1}–{Math.min(pageStart + pageSize, filtered.length)}
                  </strong>{' '}
                  of <strong className="text-[#F1F3F9]">{filtered.length.toLocaleString()}</strong>
                </span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="h-8 rounded-lg border border-[#272C40] bg-[#1F2333] px-2 text-xs text-[#F1F3F9]"
                >
                  {[15, 25, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size} / page
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 text-xs text-[#F1F3F9] hover:bg-[#272C42] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="px-2 font-mono text-[11px] tabular-nums">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 text-xs text-[#F1F3F9] hover:bg-[#272C42] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </SectionCard>

      {/* New Case Drawer */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleCreateCase(e)}
            className="flex h-full w-full max-w-lg flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[#F1F3F9]">Log support case</h2>
                <p className="mt-0.5 text-xs text-[#A5AAB9]">
                  Creates a new ticket inside /supportCases through the trusted API.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close new case drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-xs">
              {createError && (
                <NoticeBanner tone="error" title="Unable to create case" message={createError} />
              )}

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">User Firebase UID</span>
                <input
                  type="text"
                  required
                  maxLength={128}
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  placeholder="Letters, numbers, underscores, or hyphens"
                  className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 font-mono text-xs text-[#F1F3F9]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">Contact email (optional)</span>
                <input
                  type="email"
                  maxLength={254}
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="user@example.com"
                  className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">Subject</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="Brief summary of the user issue"
                  className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">Priority</span>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as SupportPriority)}
                  className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
                >
                  {SUPPORT_PRIORITY_VALUES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">Description</span>
                <textarea
                  rows={5}
                  required
                  maxLength={4000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Record the user-reported symptoms (never store PINs, passwords, or private device content)…"
                  className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9]"
                />
              </label>
            </div>

            <div className="mt-auto flex justify-end gap-3 border-t border-[#272C40] pt-4">
              <SecondaryButton type="button" onClick={() => setCreateOpen(false)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton type="submit" disabled={creating}>
                {creating ? 'Creating…' : 'Create case'}
              </PrimaryButton>
            </div>
          </form>
        </div>
      )}

      {/* Existing Case Triage Drawer */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-xl flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#F1F3F9]">{selected.subject}</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void handleCopyCaseId()}
                    className="inline-flex items-center gap-1 font-mono text-[#3CCDDC] hover:text-[#7CEAF3] cursor-pointer"
                  >
                    <span>{selected.caseId}</span>
                    {copiedCaseId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  </button>
                  {isAndroidSource(selected) && (
                    <span className="inline-flex items-center gap-1 rounded bg-[#1F2333] px-1.5 py-0.5 text-[10px] text-[#3CCDDC]">
                      <Smartphone className="h-2.5 w-2.5" />
                      Android app
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <StatusLabel
                    tone={statusTone(selected.status)}
                    label={selected.status.replace('_', ' ')}
                  />
                  <StatusLabel tone={priorityTone(selected.priority)} label={selected.priority} />
                  {hasAdminReply(selected) ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[#46D291]/10 px-2 py-0.5 text-[11px] font-medium text-[#46D291]">
                      <MessageSquare className="h-3 w-3" />
                      Replied · {getReplyCount(selected)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-[#FFAF50]/10 px-2 py-0.5 text-[11px] font-medium text-[#FFAF50]">
                      <Clock className="h-3 w-3" />
                      Awaiting reply
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close case panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#131624] px-3.5 py-2.5 text-[11px] text-[#A5AAB9]">
              <div className="space-y-0.5">
                <p>
                  From:{' '}
                  <strong className="text-[#F1F3F9]">
                    {selected.userEmail ?? shortenId(selected.userId)}
                  </strong>
                </p>
                <p className="text-[#6F768C]">
                  {selected.readAt
                    ? `Read by ${selected.readByName ?? 'Admin'} · ${formatCompactTime(selected.readAt)}`
                    : 'Not yet marked read'}
                </p>
              </div>
              {selected.status !== 'closed' && selected.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={readBusyId === selected.caseId || isPreviewMode}
                  onClick={() => void toggleReadState(selected, !Boolean(selected.readAt))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 py-1.5 text-[11px] font-medium text-[#F1F3F9] hover:bg-[#2A3047] cursor-pointer disabled:opacity-40"
                >
                  {selected.readAt ? (
                    <>
                      <Mail className="h-3.5 w-3.5 text-[#B599FF]" />
                      Mark unread
                    </>
                  ) : (
                    <>
                      <MailOpen className="h-3.5 w-3.5 text-[#46D291]" />
                      Mark read
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="mt-5 space-y-5 text-xs">
              <div>
                <p className="font-medium text-[#80879E]">Submitted description</p>
                <div className="mt-1.5 rounded-lg bg-[#1F2333] p-3.5">
                  <p className="whitespace-pre-wrap leading-relaxed text-[#F1F3F9]">
                    {selected.description || 'No description provided.'}
                  </p>
                  <SupportAttachments caseId={selected.caseId} attachments={selected.attachments} />
                </div>
              </div>

              <StrictOverridePanel
                ticket={selected}
                disabled={isPreviewMode}
                canModifyClosed={adminProfile?.role === 'owner'}
                onIssued={(update) => {
                  setDraftStatus(update.status);
                  patchLocalCase(selected.caseId, {
                    status: update.status,
                    activeOverrideSummary: update.activeOverrideSummary,
                    lastReplyText: update.reply.body.slice(0, 240),
                    lastReplyAt: update.reply.createdAt,
                    lastReplyRole: 'admin',
                    updatedAt: new Date().toISOString(),
                    replies: [...(selected.replies ?? []), update.reply],
                  });
                }}
                onRevoked={(update) => {
                  patchLocalCase(selected.caseId, {
                    activeOverrideSummary: update.activeOverrideSummary,
                    updatedAt: new Date().toISOString(),
                    ...(update.reply
                      ? {
                          lastReplyText: update.reply.body.slice(0, 240),
                          lastReplyAt: update.reply.createdAt,
                          lastReplyRole: 'admin' as const,
                          replies: [...(selected.replies ?? []), update.reply],
                        }
                      : {}),
                  });
                }}
              />

              <div className="space-y-3 rounded-lg border border-[#272C40] bg-[#131624] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[#F1F3F9]">Conversation & reply</p>
                  <span className="text-[11px] text-[#80879E]">
                    {getReplyCount(selected)} message{getReplyCount(selected) === 1 ? '' : 's'}
                  </span>
                </div>

                {(selected.replies ?? []).length > 0 && (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {(selected.replies ?? []).map((reply) => {
                      const isAdmin = reply.senderRole !== 'user';
                      const isOverrideIssued = reply.kind === 'STRICT_OVERRIDE_ISSUED';
                      const isOverrideRedeemed = reply.kind === 'STRICT_OVERRIDE_REDEEMED';

                      if (isOverrideIssued || isOverrideRedeemed) {
                        return (
                          <div
                            key={reply.id || `${reply.createdAt}-${reply.kind}`}
                            className={`rounded-lg border p-3 ${
                              isOverrideRedeemed
                                ? 'border-[#3CCDDC]/40 bg-[#3CCDDC]/[0.08]'
                                : 'border-[#FFAF50]/40 bg-[#FFAF50]/[0.08]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1.5 font-semibold ${
                                  isOverrideRedeemed ? 'text-[#3CCDDC]' : 'text-[#FFAF50]'
                                }`}
                              >
                                {isOverrideRedeemed ? (
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                ) : (
                                  <KeyRound className="h-3.5 w-3.5" />
                                )}
                                {isOverrideRedeemed
                                  ? 'Strict Mode Override Redeemed'
                                  : 'Strict Mode Override Issued'}
                                {reply.keyHint && (
                                  <span className="rounded bg-[#131624]/80 px-1.5 py-0.5 font-mono text-[10px] text-[#E5E8F2]">
                                    {reply.keyHint}
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-[#80879E]">
                                {formatDateTime(reply.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#F1F3F9]">
                              {reply.body}
                            </p>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={reply.id || `${reply.createdAt}-${reply.body.slice(0, 8)}`}
                          className={`rounded-lg border p-3 ${
                            isAdmin
                              ? 'border-[#9164FF]/30 bg-[#9164FF]/[0.08]'
                              : 'border-[#272C40] bg-[#1F2333]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#80879E]">
                            <span
                              className={`font-medium ${isAdmin ? 'text-[#B599FF]' : 'text-[#3CCDDC]'}`}
                            >
                              {reply.senderName}
                              {isAdmin ? ' · Admin' : ' · User'}
                            </span>
                            <span className="font-mono">{formatDateTime(reply.createdAt)}</span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#F1F3F9]">
                            {reply.body}
                          </p>
                          <SupportAttachments
                            caseId={selected.caseId}
                            attachments={reply.attachments}
                            compact
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* AI Draft Assistant Toolbar */}
                <div className="space-y-2 rounded-lg border border-[#9164FF]/25 bg-[#9164FF]/[0.06] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D4C3FF]">
                      <Sparkles className="h-3.5 w-3.5 text-[#B599FF]" />
                      Draft Assistant (review before sending)
                    </span>
                    <select
                      aria-label="AI draft tone"
                      value={draftTone}
                      onChange={(e) => setDraftTone(e.target.value as AssistantTone)}
                      className="h-7 rounded-md border border-[#343A55] bg-[#1F2333] px-2 text-[11px] text-[#F1F3F9]"
                    >
                      <option value="friendly">Friendly</option>
                      <option value="professional">Professional</option>
                      <option value="concise">Concise</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      maxLength={400}
                      value={draftHint}
                      onChange={(e) => setDraftHint(e.target.value)}
                      placeholder="Optional hint (e.g. ask for Android version, mention fix in next update)…"
                      className="h-9 flex-1 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-[11px] text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                    />
                    <SecondaryButton
                      type="button"
                      onClick={() => void handleDraftWithAi()}
                      disabled={draftingAi || isPreviewMode || assistantConfig?.enabled === false}
                      className="h-9 shrink-0 px-3 py-1.5 text-xs border-[#9164FF]/40 bg-[#9164FF]/15 text-[#E5DCFF] hover:bg-[#9164FF]/25"
                    >
                      <Sparkles className={draftingAi ? 'h-3.5 w-3.5 animate-pulse' : 'h-3.5 w-3.5'} />
                      <span>{draftingAi ? 'Drafting…' : 'Draft reply'}</span>
                    </SecondaryButton>
                  </div>
                  {draftNotice && (
                    <NoticeBanner
                      tone={draftNotice.tone}
                      title={draftNotice.title}
                      message={draftNotice.text}
                    />
                  )}
                </div>

                <textarea
                  rows={4}
                  maxLength={2000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a helpful reply visible to the user inside the Android app…"
                  className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                />

                {replyFeedback && (
                  <NoticeBanner
                    tone={replyFeedback.tone}
                    title={replyFeedback.tone === 'error' ? 'Reply failed' : 'Reply sent'}
                    message={replyFeedback.text}
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="Status after reply"
                    value={replyStatus}
                    onChange={(e) => setReplyStatus(e.target.value as SupportStatus)}
                    className="h-9 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 text-xs text-[#F1F3F9]"
                  >
                    <option value="waiting_user">Set: Waiting on user</option>
                    <option value="in_progress">Set: In progress</option>
                    <option value="resolved">Set: Resolved</option>
                  </select>

                  <PrimaryButton
                    type="button"
                    onClick={() => void handleSendReply()}
                    disabled={sendingReply || isPreviewMode || !replyText.trim()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{sendingReply ? 'Sending…' : 'Send reply'}</span>
                  </PrimaryButton>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="font-medium text-[#A5AAB9]">Status</span>
                  <select
                    value={draftStatus}
                    onChange={(e) => setDraftStatus(e.target.value as SupportStatus)}
                    className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
                  >
                    {SUPPORT_STATUS_VALUES.map((s) => (
                      <option key={s} value={s}>
                        {s.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="font-medium text-[#A5AAB9]">Priority</span>
                  <select
                    value={draftPriority}
                    onChange={(e) => setDraftPriority(e.target.value as SupportPriority)}
                    className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
                  >
                    {SUPPORT_PRIORITY_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">
                  Internal notes {isAndroidSource(selected) ? '(synced to adminNote)' : ''}
                </span>
                <textarea
                  rows={4}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  maxLength={4000}
                  placeholder="Document troubleshooting steps and resolution context (never record passwords or PINs)…"
                  className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                />
              </label>

              {saveMessage && (
                <NoticeBanner
                  tone={saveMessage.tone === 'success' ? 'success' : 'error'}
                  title={saveMessage.tone === 'success' ? 'Saved' : 'Update failed'}
                  message={saveMessage.text}
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#272C40] pt-4">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={selectedIndex <= 0}
                    onClick={() => {
                      const prevItem = filtered[selectedIndex - 1];
                      if (prevItem) openCase(prevItem);
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 text-xs text-[#F1F3F9] hover:bg-[#272C42] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={selectedIndex < 0 || selectedIndex >= filtered.length - 1}
                    onClick={() => {
                      const nextItem = filtered[selectedIndex + 1];
                      if (nextItem) openCase(nextItem);
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#272C40] bg-[#1F2333] px-2.5 text-xs text-[#F1F3F9] hover:bg-[#272C42] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <SecondaryButton type="button" onClick={() => setSelected(null)}>
                    Close
                  </SecondaryButton>
                  <PrimaryButton
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || isPreviewMode}
                  >
                    {saving ? 'Saving…' : 'Save updates'}
                  </PrimaryButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <AssistantGuideDrawer
        open={assistantOpen}
        config={assistantConfig}
        aiConfigured={aiConfigured}
        canEdit={adminProfile?.role === 'owner'}
        onClose={() => setAssistantOpen(false)}
        onSaved={(next) => {
          setAssistantConfig(next);
          setDraftTone(next.tone);
        }}
      />

      <ConfirmDialog
        open={confirmCloseOpen}
        title="Close support case?"
        description={`Mark "${selected?.subject ?? 'this case'}" as closed? Support Administrators cannot reopen or edit a closed case without Owner override.`}
        confirmLabel="Confirm & close case"
        busy={saving}
        onCancel={() => setConfirmCloseOpen(false)}
        onConfirm={() => void executeSave()}
      />
    </div>
  );
}
