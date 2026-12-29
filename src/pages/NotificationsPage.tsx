import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, RefreshCw, Send, X } from 'lucide-react';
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
import { PRESERVED_CLOUD_FUNCTIONS } from '@/src/config/constants';
import {
  fetchNotificationHistory,
  invokeSendAdminNotification,
  type QueryOutcome,
} from '@/src/lib/adminApi';
import { validateNotificationInput } from '@/src/lib/validation';
import { formatDateTime } from '@/src/lib/utils';
import type { NotificationRecord } from '@/src/types/admin';

export function NotificationsPage() {
  const { isPreviewMode } = useAuth();
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<QueryOutcome<NotificationRecord[]> | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | NotificationRecord['status']>('all');
  const [selected, setSelected] = useState<NotificationRecord | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<'all_users' | 'active_users' | 'specific_user'>('all_users');
  const [targetUserId, setTargetUserId] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; title: string; text: string } | null>(null);

  const loadHistory = useCallback(async () => {
    if (isPreviewMode) {
      setOutcome({
        data: [],
        availability: 'not_configured',
        message: 'Preview mode shows zero fabricated notifications.',
        source: 'Firestore /notificationHistory',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchNotificationHistory(50);
      setOutcome(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const filtered = useMemo(() => {
    const rows = outcome?.data ?? [];
    if (statusFilter === 'all') return rows;
    return rows.filter((row) => row.status === statusFilter);
  }, [outcome, statusFilter]);

  const canSend =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    (audience !== 'specific_user' || targetUserId.trim().length > 0) &&
    !isPreviewMode;

  const handleDispatch = async () => {
    setConfirmOpen(false);
    const validationErr = validateNotificationInput({
      title,
      body,
      audience,
      targetUserId,
    });
    if (validationErr) {
      setFeedback({ tone: 'error', title: 'Validation error', text: validationErr });
      return;
    }
    setSending(true);
    setFeedback(null);
    try {
      const result = await invokeSendAdminNotification({
        title: title.trim(),
        body: body.trim(),
        audience,
        ...(audience === 'specific_user' ? { targetUserId: targetUserId.trim() } : {}),
      });
      setTitle('');
      setBody('');
      setTargetUserId('');
      const dispatchStatus = result.status ?? 'queued';
      const tone =
        dispatchStatus === 'sent'
          ? 'success'
          : dispatchStatus === 'failed'
            ? 'error'
            : 'warning';
      const heading =
        dispatchStatus === 'sent'
          ? 'Announcement sent'
          : dispatchStatus === 'partial'
            ? 'Announcement partially delivered'
            : dispatchStatus === 'failed'
              ? 'Announcement failed to deliver'
              : 'Announcement saved as queued';
      setFeedback({
        tone,
        title: heading,
        text:
          result.deliveryNote ??
          'Recorded in /notificationHistory. Existing community triggers remain untouched.',
      });
      await loadHistory();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Dispatch failed',
        text:
          error instanceof Error
            ? error.message
            : 'Unable to dispatch notification.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Dispatch authorized announcements and review delivery history. Existing community notification triggers and policy remain untouched."
        actions={
          <SecondaryButton type="button" onClick={() => void loadHistory()} disabled={loading}>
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
          title="Compose announcement"
          subtitle="Owner-only · Broadcasts appear in Official Announcements inside the Community tab & push to phones"
        >
          <div className="space-y-4 text-xs">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#A5AAB9]">Title</span>
                <span className="font-mono text-[10px] text-[#6F768C] tabular-nums">
                  {title.length} / {audience === 'specific_user' ? 120 : 80}
                </span>
              </div>
              <input
                type="text"
                maxLength={audience === 'specific_user' ? 120 : 80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Announcement headline"
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#A5AAB9]">Message</span>
                <span className="font-mono text-[10px] text-[#6F768C] tabular-nums">
                  {body.length} / {audience === 'specific_user' ? 1000 : 400}
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={audience === 'specific_user' ? 1000 : 400}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a concise, helpful message for Digital Control users…"
                className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-[#A5AAB9]">Audience</span>
              <select
                value={audience}
                onChange={(e) =>
                  setAudience(e.target.value as 'all_users' | 'active_users' | 'specific_user')
                }
                className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9]"
              >
                <option value="all_users">All opted-in users</option>
                <option value="active_users">Recently active users</option>
                <option value="specific_user">Specific user UID</option>
              </select>
            </label>

            {audience === 'specific_user' && (
              <label className="block space-y-1.5">
                <span className="font-medium text-[#A5AAB9]">Target user UID</span>
                <input
                  type="text"
                  maxLength={128}
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  placeholder="Firebase Auth UID"
                  className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 font-mono text-xs text-[#F1F3F9]"
                />
              </label>
            )}

            <PrimaryButton
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!canSend || sending}
              className="w-full"
            >
              <Send className="h-4 w-4" />
              <span>{sending ? 'Dispatching…' : 'Review & send'}</span>
            </PrimaryButton>
          </div>
        </SectionCard>

        <SectionCard
          title="Dispatch history"
          subtitle="Source: Firestore /notificationHistory"
          action={
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#272C40] bg-[#0F121D] p-1">
              {(['all', 'queued', 'sent', 'partial', 'failed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                    statusFilter === s
                      ? 'bg-[#1F2333] text-[#F1F3F9]'
                      : 'text-[#80879E] hover:text-[#F1F3F9]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          }
          className="lg:col-span-2"
        >
          {loading ? (
            <LoadingSkeleton rows={5} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-6 w-6" />}
              title="No notification records found"
              description={
                outcome?.message ??
                'Delivery results appear here once /notificationHistory receives dispatches from sendAdminNotification or mirrored community triggers.'
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#272C40] text-[#80879E]">
                    <th className="pb-2.5 pr-4 font-medium">Title</th>
                    <th className="pb-2.5 pr-4 font-medium">Source</th>
                    <th className="pb-2.5 pr-4 font-medium">Status</th>
                    <th className="pb-2.5 pr-4 text-right font-medium">Delivered</th>
                    <th className="pb-2.5 pr-4 text-right font-medium">Sent</th>
                    <th className="pb-2.5 text-right font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222738]">
                  {filtered.map((row) => (
                    <tr key={row.notificationId} className="hover:bg-[#1F2333]/50">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-[#F1F3F9]">{row.title}</p>
                        <p className="truncate max-w-xs text-[11px] text-[#80879E]">{row.body}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9]">{row.source}</td>
                      <td className="py-3 pr-4">
                        <StatusLabel
                          tone={
                            row.status === 'sent'
                              ? 'operational'
                              : row.status === 'failed'
                                ? 'error'
                                : row.status === 'partial'
                                  ? 'warning'
                                  : 'pending'
                          }
                          label={row.status}
                        />
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-[#A5AAB9]">
                        {row.successCount !== undefined && row.targetCount !== undefined
                          ? `${row.successCount}/${row.targetCount}`
                          : '—'}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-[11px] tabular-nums text-[#A5AAB9]">
                        {formatDateTime(row.createdAt)}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(row)}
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
      </div>

      <SectionCard
        title="Existing community notification triggers (preserved)"
        subtitle="Do not overwrite, rename, or simplify these functions/index.js handlers"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PRESERVED_CLOUD_FUNCTIONS.map((fn) => (
            <div
              key={fn.name}
              className="rounded-lg border border-[#272C40] bg-[#1F2333]/60 px-4 py-3"
            >
              <p className="font-mono text-xs font-medium text-[#F1F3F9]">{fn.name}</p>
              <p className="mt-1 text-[11px] text-[#A5AAB9]">{fn.purpose}</p>
            </div>
          ))}
        </div>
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
                <h2 className="text-base font-semibold text-[#F1F3F9]">{selected.title}</h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#80879E] break-all">
                  {selected.notificationId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close notification details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-xs">
              <div>
                <p className="font-medium text-[#80879E]">Body</p>
                <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-[#1F2333] p-3.5 leading-relaxed text-[#F1F3F9]">
                  {selected.body}
                </p>
              </div>
              <div className="divide-y divide-[#222738]">
                <div className="flex justify-between py-2.5">
                  <span className="text-[#80879E]">Source</span>
                  <span className="font-mono text-[#F1F3F9]">{selected.source}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-[#80879E]">Audience</span>
                  <span className="text-[#A5AAB9]">{selected.audience ?? '—'}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-[#80879E]">Targets / Success / Failures</span>
                  <span className="font-mono tabular-nums text-[#F1F3F9]">
                    {selected.targetCount ?? '—'} / {selected.successCount ?? '—'} / {selected.failureCount ?? '—'}
                  </span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-[#80879E]">Created</span>
                  <span className="font-mono text-[#A5AAB9]">{formatDateTime(selected.createdAt)}</span>
                </div>
                {selected.deliveryNote && (
                  <div className="pt-3">
                    <p className="font-medium text-[#80879E]">Delivery note</p>
                    <p className="mt-1.5 rounded-lg bg-[#1F2333] p-3 leading-relaxed text-[#A5AAB9]">
                      {selected.deliveryNote}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm announcement dispatch"
        description={`Send "${title.trim()}" to ${audience.replace('_', ' ')} via FCM and log it in /notificationHistory? If FCM IAM permission or device tokens are missing yet, it will be safely saved as queued. Duplicate safeguards are enforced by the hourly digest.`}
        confirmLabel="Send announcement"
        busy={sending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleDispatch()}
      />
    </div>
  );
}
