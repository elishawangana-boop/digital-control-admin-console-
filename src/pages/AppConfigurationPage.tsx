import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Save } from 'lucide-react';
import {
  ConfirmDialog,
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
  fetchAppConfiguration,
  invokeUpdateRemoteConfiguration,
} from '@/src/lib/adminApi';
import { validateRemoteConfigInput } from '@/src/lib/validation';
import { formatDateTime } from '@/src/lib/utils';

interface ConfigDraft {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  minimumAndroidVersion: string;
  latestAndroidVersion: string;
  communityEnabled: boolean;
  supportSubmissionEnabled: boolean;
  announcementsEnabled: boolean;
}

const DEFAULT_CONFIG: ConfigDraft = {
  maintenanceMode: false,
  maintenanceMessage: '',
  minimumAndroidVersion: '',
  latestAndroidVersion: '',
  communityEnabled: true,
  supportSubmissionEnabled: false,
  announcementsEnabled: true,
};

export function AppConfigurationPage() {
  const { isPreviewMode } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<ConfigDraft>(DEFAULT_CONFIG);
  const [draft, setDraft] = useState<ConfigDraft>(DEFAULT_CONFIG);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; title: string; text: string } | null>(null);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const loadConfig = useCallback(async () => {
    if (isPreviewMode) {
      setFeedback({
        tone: 'info',
        title: 'Preview mode active',
        text: 'Configuration changes are disabled in preview mode. Connect an active Owner account and backend function to persist /appConfiguration/global.',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await fetchAppConfiguration();
      if (result.data) {
        const next: ConfigDraft = {
          maintenanceMode: result.data.maintenanceMode,
          maintenanceMessage: result.data.maintenanceMessage,
          minimumAndroidVersion: result.data.minimumAndroidVersion,
          latestAndroidVersion: result.data.latestAndroidVersion,
          communityEnabled: result.data.communityEnabled,
          supportSubmissionEnabled: result.data.supportSubmissionEnabled,
          announcementsEnabled: result.data.announcementsEnabled,
        };
        setBaseline(next);
        setDraft(next);
        setUpdatedAt(result.data.updatedAt);
      } else if (result.availability === 'permission_denied') {
        setFeedback({ tone: 'warning', title: 'Read restricted', text: result.message });
      } else if (result.availability === 'error') {
        setFeedback({ tone: 'error', title: 'Unable to load configuration', text: result.message });
      }
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleConfirmSave = async () => {
    setConfirmOpen(false);
    if (isPreviewMode) return;
    const validationErr = validateRemoteConfigInput({
      maintenanceMessage: draft.maintenanceMessage,
      minimumAndroidVersion: draft.minimumAndroidVersion,
      latestAndroidVersion: draft.latestAndroidVersion,
    });
    if (validationErr) {
      setFeedback({ tone: 'error', title: 'Validation error', text: validationErr });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await invokeUpdateRemoteConfiguration({
        ...draft,
        maintenanceMessage: draft.maintenanceMessage.trim(),
        minimumAndroidVersion: draft.minimumAndroidVersion.trim(),
        latestAndroidVersion: draft.latestAndroidVersion.trim(),
      });
      setFeedback({
        tone: 'success',
        title: 'Configuration saved',
        text: 'Server-controlled settings updated via Cloud Functions v2 and logged to adminAuditLogs.',
      });
      await loadConfig();
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Save failed',
        text:
          error instanceof Error
            ? `${error.message} (Ensure updateRemoteConfiguration is deployed on europe-west2.)`
            : 'Unable to update remote configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="App Configuration"
        description="Owner-only console for server-controlled Digital Control settings. Local Android blocking logic is never falsely represented as remotely editable."
        actions={
          <>
            {isDirty && (
              <SecondaryButton type="button" onClick={() => setDraft(baseline)} disabled={saving}>
                <RotateCcw className="h-4 w-4" />
                <span>Discard changes</span>
              </SecondaryButton>
            )}
            <SecondaryButton type="button" onClick={() => void loadConfig()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Reload</span>
            </SecondaryButton>
            <PrimaryButton
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={saving || isPreviewMode || !isDirty}
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving…' : 'Save changes'}</span>
            </PrimaryButton>
          </>
        }
      />

      {feedback && (
        <NoticeBanner tone={feedback.tone} title={feedback.title} message={feedback.text} />
      )}

      {loading ? (
        <SectionCard>
          <LoadingSkeleton rows={6} />
        </SectionCard>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SectionCard
            title="Server-controlled settings"
            subtitle={
              updatedAt
                ? `Document: /appConfiguration/global · Updated ${formatDateTime(updatedAt)}`
                : 'Document: /appConfiguration/global (not yet created)'
            }
            className="lg:col-span-2"
          >
            <div className="space-y-5 text-sm">
              <div className="flex items-start justify-between gap-4 border-b border-[#222738] pb-4">
                <div>
                  <p className="font-medium text-[#F1F3F9]">Maintenance mode</p>
                  <p className="mt-0.5 text-xs text-[#A5AAB9]">
                    Flag read by clients that subscribe to /appConfiguration/global.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draft.maintenanceMode}
                  onChange={(e) => setDraft((d) => ({ ...d, maintenanceMode: e.target.checked }))}
                  className="mt-1 h-4 w-4 accent-[#9164FF] cursor-pointer"
                  aria-label="Toggle maintenance mode"
                />
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A5AAB9]">Maintenance notice message</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draft.maintenanceMessage}
                  onChange={(e) => setDraft((d) => ({ ...d, maintenanceMessage: e.target.value }))}
                  placeholder="Optional message displayed during scheduled maintenance…"
                  className="w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#A5AAB9]">Minimum Android version</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={draft.minimumAndroidVersion}
                    onChange={(e) => setDraft((d) => ({ ...d, minimumAndroidVersion: e.target.value }))}
                    placeholder="e.g. 1.0.0"
                    className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 font-mono text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#A5AAB9]">Latest Android version</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={draft.latestAndroidVersion}
                    onChange={(e) => setDraft((d) => ({ ...d, latestAndroidVersion: e.target.value }))}
                    placeholder="e.g. 1.0.0"
                    className="h-10 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3 font-mono text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
                  />
                </label>
              </div>

              <div className="divide-y divide-[#222738] border-t border-[#222738] pt-2">
                {[
                  {
                    label: 'Community features enabled',
                    desc: 'Controls availability flag for community posting and feeds.',
                    checked: draft.communityEnabled,
                    onChange: (checked: boolean) => setDraft((d) => ({ ...d, communityEnabled: checked })),
                  },
                  {
                    label: 'In-app support submissions enabled',
                    desc: 'Requires Android support ticket submission integration.',
                    checked: draft.supportSubmissionEnabled,
                    onChange: (checked: boolean) => setDraft((d) => ({ ...d, supportSubmissionEnabled: checked })),
                  },
                  {
                    label: 'Announcements enabled',
                    desc: 'Controls whether official announcements should be surfaced.',
                    checked: draft.announcementsEnabled,
                    onChange: (checked: boolean) => setDraft((d) => ({ ...d, announcementsEnabled: checked })),
                  },
                ].map((toggle) => (
                  <div key={toggle.label} className="flex items-start justify-between gap-4 py-3.5">
                    <div>
                      <p className="font-medium text-[#F1F3F9] text-sm">{toggle.label}</p>
                      <p className="text-xs text-[#A5AAB9]">{toggle.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={toggle.checked}
                      onChange={(e) => toggle.onChange(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-[#9164FF] cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Control boundary"
            subtitle="Server-controlled vs client-controlled capabilities"
          >
            <div className="divide-y divide-[#222738] text-xs">
              {[
                { name: 'Maintenance mode flag', tone: 'pending', label: 'Server-controlled (sync pending)' },
                { name: 'Community feature toggle', tone: 'pending', label: 'Server-controlled (sync pending)' },
                { name: 'Version policy metadata', tone: 'pending', label: 'Server-controlled (sync pending)' },
                { name: 'App blocking rules', tone: 'neutral', label: 'Client-controlled (Android)' },
                { name: 'Website restriction lists', tone: 'neutral', label: 'Client-controlled (Android)' },
                { name: 'Focus session schedules', tone: 'neutral', label: 'Client-controlled (Android)' },
                { name: 'Subscription pricing', tone: 'neutral', label: 'Not yet implemented' },
              ].map((item) => (
                <div key={item.name} className="py-3 space-y-1">
                  <p className="font-medium text-[#F1F3F9]">{item.name}</p>
                  <StatusLabel tone={item.tone as 'pending' | 'neutral'} label={item.label} />
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Apply server-controlled configuration?"
        description="Saving updates /appConfiguration/global through the updateRemoteConfiguration Cloud Function and records an immutable audit log entry. Proceed only if you intend to update live flags."
        confirmLabel="Confirm & save"
        busy={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSave()}
      />
    </div>
  );
}
