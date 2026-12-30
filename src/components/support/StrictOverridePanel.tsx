import { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Copy,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { ConfirmDialog, NoticeBanner, PrimaryButton, SecondaryButton } from '@/src/components/ui/Primitives';
import { invokeIssueStrictOverride, invokeRevokeStrictOverride } from '@/src/lib/adminApi';
import { formatDateTime } from '@/src/lib/utils';
import type { ActiveOverrideSummary, OverrideStatus, SupportCase, SupportReply, SupportStatus } from '@/src/types/admin';

function formatCountdown(expiresAtMillis: number, nowMs: number): string {
  const diff = expiresAtMillis - nowMs;
  if (diff <= 0) return 'Expired';
  const totalMin = Math.floor(diff / 60000);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs >= 1) return `${hrs}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

function formatRedemptionMethod(via: string | null | undefined): string {
  if (!via) return 'Android app';
  if (via === 'MODES_SUPPORT_KEY') return 'Hidden 5-tap menu in Modes';
  if (via === 'TICKET_ONE_TAP') return 'One-tap banner inside ticket';
  return via;
}

interface StrictOverridePanelProps {
  ticket: SupportCase;
  disabled?: boolean;
  canModifyClosed?: boolean;
  onIssued: (update: {
    activeOverrideSummary: ActiveOverrideSummary;
    status: SupportStatus;
    reply: SupportReply;
  }) => void;
  onRevoked: (update: {
    activeOverrideSummary: ActiveOverrideSummary;
    reply?: SupportReply;
  }) => void;
}

export function StrictOverridePanel({
  ticket,
  disabled = false,
  canModifyClosed = false,
  onIssued,
  onRevoked,
}: StrictOverridePanelProps) {
  const [reason, setReason] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [issuedKey, setIssuedKey] = useState<{ caseId: string; plainKey: string; keyHint: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const summary = ticket.activeOverrideSummary ?? null;
  const isAndroidReport = ticket.source === 'supportReports' || ticket.source === 'android_app';
  const isClosedLocked = ticket.status === 'closed' && !canModifyClosed;

  useEffect(() => {
    setFormOpen(false);
    setReason('');
    setFeedback(null);
    setCopiedKey(false);
    setCopiedMessage(false);
    setIssuedKey((prev) => (prev && prev.caseId !== ticket.caseId ? null : prev));
  }, [ticket.caseId]);

  useEffect(() => {
    if (!summary || summary.status !== 'ACTIVE') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [summary]);

  if (!isAndroidReport) return null;

  const effectiveStatus: OverrideStatus | null = summary
    ? summary.status === 'ACTIVE' && summary.expiresAtMillis > 0 && nowMs >= summary.expiresAtMillis
      ? 'EXPIRED'
      : summary.status
    : null;

  const statusBadge = (() => {
    switch (effectiveStatus) {
      case 'ACTIVE':
        return {
          label: 'Active',
          className: 'border-[#46D291]/40 bg-[#46D291]/12 text-[#46D291]',
          Icon: ShieldCheck,
        };
      case 'CONSUMED':
        return {
          label: 'Consumed',
          className: 'border-[#3CCDDC]/40 bg-[#3CCDDC]/12 text-[#3CCDDC]',
          Icon: Check,
        };
      case 'REVOKED':
        return {
          label: 'Revoked',
          className: 'border-[#FF7878]/40 bg-[#FF7878]/12 text-[#FF8C8C]',
          Icon: Ban,
        };
      case 'EXPIRED':
        return {
          label: 'Expired',
          className: 'border-[#FFAF50]/40 bg-[#FFAF50]/12 text-[#FFAF50]',
          Icon: Clock,
        };
      default:
        return null;
    }
  })();

  const handleIssue = async () => {
    setIssuing(true);
    setFeedback(null);
    try {
      const res = await invokeIssueStrictOverride({
        caseId: ticket.caseId,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setIssuedKey({
        caseId: ticket.caseId,
        plainKey: res.plainKey,
        keyHint: res.keyHint,
      });
      setFormOpen(false);
      setReason('');
      setNowMs(Date.now());
      onIssued({
        activeOverrideSummary: res.activeOverrideSummary,
        status: res.status,
        reply: res.reply,
      });
      setFeedback({
        tone: 'success',
        text: '24-hour single-use Strict Mode override issued and shared inside the ticket.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to issue override.',
      });
    } finally {
      setIssuing(false);
    }
  };

  const handleRevoke = async () => {
    setConfirmRevoke(false);
    setRevoking(true);
    setFeedback(null);
    try {
      const res = await invokeRevokeStrictOverride({
        caseId: ticket.caseId,
        overrideId: summary?.overrideId,
        appendReply: true,
      });
      onRevoked({
        activeOverrideSummary: res.activeOverrideSummary,
        reply: res.reply,
      });
      setFeedback({
        tone: 'warning',
        text: `Override ${res.activeOverrideSummary.keyHint} has been revoked and can no longer be used.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke override.',
      });
    } finally {
      setRevoking(false);
    }
  };

  const handleCopyPlainKey = async () => {
    if (!issuedKey?.plainKey) return;
    try {
      await navigator.clipboard.writeText(issuedKey.plainKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts.
    }
  };

  const buildCustomerMessage = (plainKey: string) =>
    `Your single-use 24-hour Support Override Key is: ${plainKey}. Open the Modes tab, tap "Active Strict Mode Lock" 5 times, and enter this key to deactivate Strict Mode. Please note: Support Override Keys are offered only once every 30 days (a full 30 days from your last key, not the start of a new calendar month).`;

  const handleCopyMessage = async () => {
    if (!issuedKey?.plainKey) return;
    try {
      await navigator.clipboard.writeText(buildCustomerMessage(issuedKey.plainKey));
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts.
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-[#2F354D] bg-[#131624] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#FFAF50]" />
          <p className="font-semibold text-[#F1F3F9]">24h Strict Mode Override</p>
        </div>
        {statusBadge && (
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusBadge.className}`}
          >
            <statusBadge.Icon className="h-3 w-3" />
            {statusBadge.label}
          </span>
        )}
      </div>

      {summary && (
        <div className="space-y-2 rounded-lg border border-[#272C40] bg-[#171A27] p-3 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#80879E]">Masked key</span>
            <span className="font-mono font-medium text-[#F1F3F9]">{summary.keyHint}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#80879E]">Issued</span>
            <span className="font-mono text-[#A5AAB9]">
              {summary.issuedAtMillis ? formatDateTime(new Date(summary.issuedAtMillis).toISOString()) : '—'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#80879E]">Expires</span>
            <span className="font-mono text-[#A5AAB9]">
              {summary.expiresAtMillis
                ? formatDateTime(new Date(summary.expiresAtMillis).toISOString())
                : '—'}
              {effectiveStatus === 'ACTIVE' && summary.expiresAtMillis > 0 && (
                <span className="ml-2 text-[#46D291]">
                  ({formatCountdown(summary.expiresAtMillis, nowMs)})
                </span>
              )}
            </span>
          </div>

          {summary.status === 'CONSUMED' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#272C40] pt-2">
                <span className="text-[#80879E]">Redeemed at</span>
                <span className="font-mono text-[#3CCDDC]">
                  {summary.consumedAtMillis
                    ? formatDateTime(new Date(summary.consumedAtMillis).toISOString())
                    : '—'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#80879E]">Method</span>
                <span className="text-[#F1F3F9]">{formatRedemptionMethod(summary.consumedVia)}</span>
              </div>
            </>
          )}
        </div>
      )}

      {issuedKey && issuedKey.caseId === ticket.caseId && effectiveStatus === 'ACTIVE' && (
        <div className="rounded-lg border border-[#46D291]/40 bg-[#46D291]/[0.08] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium text-[#46D291]">
                Generated Support Key (single-use, valid 24h)
              </p>
              <p className="mt-1 font-mono text-base font-semibold tracking-wider text-[#FFFFFF]">
                {issuedKey.plainKey}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyPlainKey()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#46D291]/40 bg-[#171A27] px-3 py-1.5 text-xs font-medium text-[#46D291] hover:bg-[#1F2333] cursor-pointer"
              >
                {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey ? 'Copied' : 'Copy key'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2F354D] bg-[#171A27] px-3 py-1.5 text-xs font-medium text-[#E5E8F2] hover:bg-[#1F2333] cursor-pointer"
              >
                {copiedMessage ? <Check className="h-3.5 w-3.5 text-[#46D291]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedMessage ? 'Message copied' : 'Copy message'}</span>
              </button>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#A5AAB9]">
            Only a salted hash is stored in <span className="font-mono text-[#E5E8F2]">strictOverrides</span>.
            The key and step-by-step recovery message (including the rolling 30-day policy) were posted directly into this ticket.
          </p>
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-[#80879E]">
        Policy: Support Override Keys are single-use, valid for 24 hours, and offered only once every 30 days (a full 30 days from the last key, not the start of a new calendar month).
      </p>

      {feedback && (
        <NoticeBanner
          tone={feedback.tone}
          title={
            feedback.tone === 'error'
              ? 'Override action failed'
              : feedback.tone === 'warning'
                ? 'Override revoked'
                : 'Override ready'
          }
          message={feedback.text}
        />
      )}

      {formOpen ? (
        <div className="space-y-2.5 rounded-lg border border-[#2F354D] bg-[#171A27] p-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#A5AAB9]">
              Reason (optional, max 240 chars)
            </span>
            <input
              type="text"
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. User locked out during exam after phone restart"
              className="h-9 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <SecondaryButton
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3 py-1.5 text-xs min-h-[34px]"
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              onClick={() => void handleIssue()}
              disabled={issuing || disabled || isClosedLocked}
              className="px-3 py-1.5 text-xs min-h-[34px]"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>{issuing ? 'Issuing…' : 'Confirm & issue 24h key'}</span>
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {summary?.status === 'ACTIVE' && effectiveStatus === 'ACTIVE' && (
            <SecondaryButton
              type="button"
              onClick={() => setConfirmRevoke(true)}
              disabled={revoking || disabled || isClosedLocked}
              className="border-[#FF7878]/40 bg-[#FF7878]/10 text-[#FF9E9E] hover:bg-[#FF7878]/20 px-3 py-1.5 text-xs min-h-[36px]"
            >
              <ShieldOff className="h-3.5 w-3.5" />
              <span>{revoking ? 'Revoking…' : 'Revoke override'}</span>
            </SecondaryButton>
          )}
          <SecondaryButton
            type="button"
            onClick={() => {
              setFeedback(null);
              setFormOpen(true);
            }}
            disabled={disabled || isClosedLocked || !ticket.userId}
            className="px-3 py-1.5 text-xs min-h-[36px]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#FFAF50]" />
            <span>{summary ? 'Issue replacement 24h key' : 'Issue 24h override'}</span>
          </SecondaryButton>
        </div>
      )}

      {!ticket.userId && (
        <p className="text-[11px] text-[#FFAF50]">
          This ticket has no reporter UID attached, so an override cannot be issued.
        </p>
      )}

      <ConfirmDialog
        open={confirmRevoke}
        title="Revoke Strict Mode override?"
        description={`Immediately disable unused key ${summary?.keyHint ?? ''} and post a revocation notice in this ticket?`}
        confirmLabel="Revoke override"
        busy={revoking}
        onCancel={() => setConfirmRevoke(false)}
        onConfirm={() => void handleRevoke()}
      />
    </div>
  );
}
