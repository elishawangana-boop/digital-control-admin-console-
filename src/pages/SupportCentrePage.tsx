import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, Download, LifeBuoy, Plus, RefreshCw, Search, Send, X } from 'lucide-react';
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
  fetchSupportCases,
  invokeCreateSupportCase,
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
import type { SupportCase, SupportPriority, SupportStatus } from '@/src/types/admin';

export function SupportCentrePage() {
  const { adminProfile, isPreviewMode } = useAuth();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('userId') ?? '';

  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<SupportCase[]> | null>(null);
  const [search, setSearch] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | SupportPriority>('all');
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
  }, [searchParams]);

  const loadCases = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode displays no invented support tickets. Deploy /supportCases and Android submission to triage real cases.',
        source: 'Firestore /supportCases',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchSupportCases(100);
      setOutcome(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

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
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              status: nextStatus,
              assignedToName: adminProfile?.displayName,
              replies: res.reply ? [...(prev.replies ?? []), res.reply] : prev.replies,
            }
          : null
      );
      setReplyFeedback({
        tone: res.pushStatus === 'sent' ? 'success' : 'warning',
        text: res.pushNote ?? 'Reply saved to the ticket.',
      });
      await loadCases();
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
        text: `Case ${res.caseId ?? ''} created via createSupportCase and added to the queue.`,
      });
      await loadCases();
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : 'Unable to create support case.'
      );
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
      await loadCases();
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              status: draftStatus,
              priority: draftPriority,
              internalNotes: draftNotes,
              assignedToName: adminProfile?.displayName,
            }
          : null
      );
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (outcome?.data ?? []).filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && c.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        c.caseId.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        (c.userEmail ?? '').toLowerCase().includes(q) ||
        c.userId.toLowerCase().includes(q)
      );
    });
  }, [outcome, search, statusFilter, priorityFilter]);

  const handleExportCsv = () => {
    downloadCsv(
      'digital-control-support-cases.csv',
      ['Case ID', 'User ID', 'User Email', 'Subject', 'Status', 'Priority', 'Assigned', 'Updated At'],
      filtered.map((c) => [
        c.caseId,
        c.userId,
        c.userEmail ?? '',
        c.subject,
        c.status,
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Support Centre"
        description="Manage customer support requests submitted to Digital Control. Authorized Support Administrators and the Owner share triage access."
        actions={
          <>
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

      <SectionCard
        title="Support queue"
        subtitle={`${filtered.length.toLocaleString()} case(s) shown · Source: Firestore /supportCases`}
      >
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F768C]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search case ID, subject, or user…"
              className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] pl-9 pr-3 text-sm text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportStatus)}
              aria-label="Filter by status"
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] focus:border-[#9164FF] focus:outline-none"
            >
              <option value="all">All statuses</option>
              {SUPPORT_STATUS_VALUES.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | SupportPriority)}
              aria-label="Filter by priority"
              className="h-10 rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] focus:border-[#9164FF] focus:outline-none"
            >
              <option value="all">All priorities</option>
              {SUPPORT_PRIORITY_VALUES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<LifeBuoy className="h-6 w-6" />}
            title="No support cases in queue"
            description="No real support requests are stored yet. Connect the Android support submission form or log a case manually above."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#272C40] text-[#80879E]">
                  <th className="pb-3 pr-4 font-medium">Case</th>
                  <th className="pb-3 pr-4 font-medium">User</th>
                  <th className="pb-3 pr-4 font-medium">Status</th>
                  <th className="pb-3 pr-4 font-medium">Priority</th>
                  <th className="pb-3 pr-4 font-medium">Assigned</th>
                  <th className="pb-3 pr-4 font-medium">Updated</th>
                  <th className="pb-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222738]">
                {filtered.map((item) => (
                  <tr key={item.caseId} className="hover:bg-[#1F2333]/50">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-[#F1F3F9]">{item.subject}</p>
                      <p className="font-mono text-[11px] text-[#80879E]">{shortenId(item.caseId)}</p>
                    </td>
                    <td className="py-3 pr-4 text-[#A5AAB9]">{item.userEmail ?? shortenId(item.userId)}</td>
                    <td className="py-3 pr-4">
                      <StatusLabel tone={statusTone(item.status)} label={item.status.replace('_', ' ')} />
                    </td>
                    <td className="py-3 pr-4">
                      <StatusLabel tone={priorityTone(item.priority)} label={item.priority} />
                    </td>
                    <td className="py-3 pr-4 text-[#A5AAB9]">{item.assignedToName ?? 'Unassigned'}</td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9] tabular-nums">
                      {formatDateTime(item.updatedAt)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openCase(item)}
                        className="text-xs font-medium text-[#4B91FF] hover:text-[#7AB0FF] cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
                  Submitted through the createSupportCase backend callable function.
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
          <div className="flex h-full w-full max-w-lg flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#F1F3F9]">{selected.subject}</h2>
                <button
                  type="button"
                  onClick={() => void handleCopyCaseId()}
                  className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-[#3CCDDC] hover:text-[#7CEAF3] cursor-pointer"
                >
                  <span>{selected.caseId}</span>
                  {copiedCaseId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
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

            <div className="mt-5 space-y-5 text-xs">
              <div>
                <p className="font-medium text-[#80879E]">
                  Submitted description
                  {selected.source === 'android_app' ? ' · Sent from Android app' : ''}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-[#1F2333] p-3.5 leading-relaxed text-[#F1F3F9]">
                  {selected.description}
                </p>
              </div>

              <div className="space-y-3 rounded-lg border border-[#272C40] bg-[#131624] p-4">
                <p className="font-semibold text-[#F1F3F9]">Reply to user</p>

                {(selected.replies ?? []).length > 0 && (
                  <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                    {(selected.replies ?? []).map((reply) => (
                      <div
                        key={reply.id || `${reply.createdAt}-${reply.body.slice(0, 8)}`}
                        className="rounded-lg border border-[#272C40] bg-[#1F2333] p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#80879E]">
                          <span className="font-medium text-[#B599FF]">{reply.senderName}</span>
                          <span className="font-mono">{formatDateTime(reply.createdAt)}</span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#F1F3F9]">
                          {reply.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <textarea
                  rows={3}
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
                <span className="font-medium text-[#A5AAB9]">Internal notes</span>
                <textarea
                  rows={5}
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

              <div className="flex justify-end gap-3 border-t border-[#272C40] pt-4">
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
      )}

      <ConfirmDialog
        open={confirmCloseOpen}
        title="Close support case?"
        description={`Mark "${selected?.subject ?? 'this case'}" as closed? Under the draft security rules, Support Administrators cannot reopen or edit a closed case without Owner override.`}
        confirmLabel="Confirm & close case"
        busy={saving}
        onCancel={() => setConfirmCloseOpen(false)}
        onConfirm={() => void executeSave()}
      />
    </div>
  );
}
