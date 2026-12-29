import { useEffect, useState } from 'react';
import { BookOpen, Save, Sparkles, X } from 'lucide-react';
import { NoticeBanner, PrimaryButton, SecondaryButton } from '@/src/components/ui/Primitives';
import { invokeUpdateSupportAssistantConfig } from '@/src/lib/adminApi';
import type { AssistantTone, SupportAssistantConfig } from '@/src/types/admin';

interface AssistantGuideDrawerProps {
  open: boolean;
  config: SupportAssistantConfig | null;
  aiConfigured: boolean | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (nextConfig: SupportAssistantConfig) => void;
}

export function AssistantGuideDrawer({
  open,
  config,
  aiConfigured,
  canEdit,
  onClose,
  onSaved,
}: AssistantGuideDrawerProps) {
  const [enabled, setEnabled] = useState(true);
  const [tone, setTone] = useState<AssistantTone>('friendly');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [escalationRules, setEscalationRules] = useState('');
  const [signature, setSignature] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!open || !config) return;
    setEnabled(config.enabled);
    setTone(config.tone);
    setKnowledgeBase(config.knowledgeBase);
    setEscalationRules(config.escalationRules);
    setSignature(config.signature);
    setFeedback(null);
  }, [open, config]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await invokeUpdateSupportAssistantConfig({
        enabled,
        tone,
        knowledgeBase: knowledgeBase.trim(),
        escalationRules: escalationRules.trim(),
        signature: signature.trim(),
      });
      onSaved(res.config);
      setFeedback({
        tone: 'success',
        text: 'Assistant guide saved. Future AI drafts will use these updated instructions immediately.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to save assistant guide.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#06070D]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="flex h-full w-full max-w-xl flex-col border-l border-[#2F354D] bg-[#171A27] p-6 overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#B599FF]" />
              <h2 className="text-base font-semibold text-[#F1F3F9]">AI Assistant Guide</h2>
            </div>
            <p className="mt-1 text-xs text-[#A5AAB9]">
              Control what the Support Draft Assistant knows and how it writes replies. Drafts are
              never sent automatically without admin review.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
            aria-label="Close assistant guide drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          {aiConfigured === false && (
            <NoticeBanner
              tone="warning"
              title="Server-side AI setup pending"
              message="Your guide can be edited and saved now. Once the server-side Gemini secret is attached to Cloudflare Pages, admins can generate live reply drafts."
            />
          )}

          {!canEdit && (
            <NoticeBanner
              tone="info"
              title="Read-only guide"
              message="Only the Owner Administrator can edit the official Digital Control knowledge base and escalation rules."
            />
          )}

          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#272C40] bg-[#131624] p-4">
            <div>
              <p className="font-semibold text-[#F1F3F9]">Enable Draft with AI</p>
              <p className="mt-0.5 text-[11px] text-[#80879E]">
                Allows authorized Support Admins and the Owner to generate reviewable reply drafts.
              </p>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!canEdit}
              onChange={(e) => setEnabled(e.target.checked)}
              aria-label="Enable AI Draft Assistant"
              className="h-4 w-4 accent-[#9164FF] cursor-pointer disabled:cursor-not-allowed"
            />
          </div>

          <label className="block space-y-1.5">
            <span className="font-medium text-[#A5AAB9]">Default reply tone</span>
            <select
              value={tone}
              disabled={!canEdit}
              onChange={(e) => setTone(e.target.value as AssistantTone)}
              className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 text-xs text-[#F1F3F9] disabled:opacity-60"
            >
              <option value="friendly">Friendly &amp; reassuring</option>
              <option value="professional">Professional &amp; structured</option>
              <option value="concise">Concise &amp; direct</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#A5AAB9]">
              <BookOpen className="h-3.5 w-3.5 text-[#3CCDDC]" />
              Knowledge base (FAQs, troubleshooting steps &amp; app facts)
            </span>
            <textarea
              rows={9}
              required
              minLength={10}
              maxLength={8000}
              disabled={!canEdit}
              value={knowledgeBase}
              onChange={(e) => setKnowledgeBase(e.target.value)}
              placeholder="Write verified facts, common fixes, permissions guidance, and FAQs the assistant may use…"
              className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs leading-relaxed text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none disabled:opacity-60"
            />
            <span className="block text-right font-mono text-[10px] text-[#6F768C]">
              {knowledgeBase.length} / 8000
            </span>
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-[#A5AAB9]">
              Escalation rules (when to flag for careful human review)
            </span>
            <textarea
              rows={5}
              required
              minLength={10}
              maxLength={3000}
              disabled={!canEdit}
              value={escalationRules}
              onChange={(e) => setEscalationRules(e.target.value)}
              placeholder="List topics that must always be verified by a human (bugs, billing, account deletion, etc.)…"
              className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs leading-relaxed text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none disabled:opacity-60"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-[#A5AAB9]">Sign-off signature</span>
            <textarea
              rows={3}
              maxLength={300}
              disabled={!canEdit}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              placeholder={'Best regards,\nDigital Control Support Team\nEW Digital Labs'}
              className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none disabled:opacity-60"
            />
          </label>

          {feedback && (
            <NoticeBanner
              tone={feedback.tone}
              title={feedback.tone === 'success' ? 'Saved' : 'Save failed'}
              message={feedback.text}
            />
          )}
        </div>

        <div className="mt-6 flex justify-end gap-3 border-t border-[#272C40] pt-4">
          <SecondaryButton type="button" onClick={onClose}>
            Close
          </SecondaryButton>
          {canEdit && (
            <PrimaryButton type="submit" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving…' : 'Save guide'}</span>
            </PrimaryButton>
          )}
        </div>
      </form>
    </div>
  );
}
