import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CreditCard, RefreshCw } from 'lucide-react';
import {
  EmptyState,
  NoticeBanner,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import { useAuth } from '@/src/context/AuthContext';
import { safeCountCollection, type QueryOutcome } from '@/src/lib/adminApi';

export function SubscriptionsPage() {
  const { isPreviewMode } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [probe, setProbe] = useState<QueryOutcome<number | null> | null>(null);

  const checkCollection = useCallback(async () => {
    if (isPreviewMode) {
      setProbe({
        data: null,
        availability: 'not_configured',
        message: 'Preview mode does not query Firestore. Sign in as Owner to check /subscriptions.',
        source: 'Firestore /subscriptions',
      });
      return;
    }
    setLoading(true);
    try {
      const result = await safeCountCollection('subscriptions');
      setProbe(result);
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    void checkCollection();
  }, [checkCollection]);

  const countLabel =
    probe?.data !== null && probe?.data !== undefined
      ? probe.data.toLocaleString()
      : 'Not configured';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subscriptions"
        description="Readiness tracker for Digital Control subscription billing. No payment records or revenue statistics are fabricated."
        actions={
          <>
            <SecondaryButton type="button" onClick={() => navigate('/diagnostics')}>
              <span>Open Diagnostics</span>
              <ArrowUpRight className="h-4 w-4" />
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void checkCollection()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Verify collection</span>
            </SecondaryButton>
          </>
        }
      />

      <NoticeBanner
        tone="info"
        title="Billing backend not yet verified"
        message={
          probe?.message ??
          'The Digital Control Android application source code was not available in this workspace to confirm Google Play Billing or server-side receipt verification.'
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Records in /subscriptions"
          value={countLabel}
          meta={probe?.availability === 'live' ? 'Live Firestore count' : 'Awaiting billing backend'}
          tone={probe?.data ? 'violet' : 'default'}
        />
        <StatCard label="Expired subscriptions" value="Not configured" meta="Awaiting Play Developer API" />
        <StatCard label="Pending renewals" value="Not configured" meta="Awaiting RTDN Pub/Sub webhook" />
        <StatCard label="Payment cards stored" value="None" meta="Never stored by design" tone="green" />
      </div>

      <SectionCard
        title="Subscription ledger"
        subtitle="Ready for Google Play Billing Real-Time Developer Notifications (RTDN)"
      >
        <EmptyState
          icon={<CreditCard className="h-6 w-6" />}
          title="No billing integration connected"
          description="Once Google Play Billing is wired to Cloud Functions v2 (verifying purchase tokens server-side and storing non-card entitlement state in Firestore), active plans, renewals, and tier distribution will appear here."
        />
      </SectionCard>

      <SectionCard
        title="Integration checklist"
        subtitle="Recommended architecture when adding subscriptions"
      >
        <div className="divide-y divide-[#222738] text-xs">
          {[
            { step: 'Verify Play Billing dependency in Android project', status: 'neutral', label: 'Awaiting source check' },
            { step: 'Configure Google Play Real-Time Developer Notifications (Pub/Sub)', status: 'pending', label: 'Planned' },
            { step: 'Validate purchase tokens strictly in Cloud Functions v2', status: 'pending', label: 'Planned' },
            { step: 'Store non-sensitive entitlement status only (never card details)', status: 'operational', label: 'Policy enforced' },
          ].map((item) => (
            <div key={item.step} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[#F1F3F9]">{item.step}</span>
              <StatusLabel
                tone={item.status as 'operational' | 'pending' | 'neutral'}
                label={item.label}
              />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
