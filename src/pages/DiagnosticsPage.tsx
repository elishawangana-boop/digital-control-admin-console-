import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import {
  LoadingSkeleton,
  PageHeader,
  SecondaryButton,
  SectionCard,
  StatusLabel,
} from '@/src/components/ui/Primitives';
import {
  APP_IDENTITY,
  FEATURE_INVENTORY,
  PRESERVED_CLOUD_FUNCTIONS,
} from '@/src/config/constants';
import {
  firebaseConfig,
  FIRESTORE_DATABASE_ID,
  FUNCTIONS_REGION,
  testFirestoreConnection,
} from '@/src/lib/firebase';
import { formatDateTime } from '@/src/lib/utils';
import type { DiagnosticCheck, FeatureInventoryItem } from '@/src/types/admin';

type LayerFilter = 'all' | FeatureInventoryItem['executionLayer'];

export function DiagnosticsPage() {
  const [loading, setLoading] = useState(false);
  const [checks, setChecks] = useState<DiagnosticCheck[]>([]);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [copiedReport, setCopiedReport] = useState(false);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const probe = await testFirestoreConnection();
      const now = probe.checkedAt;
      setChecks([
        {
          id: 'firebase-config',
          name: 'Firebase Web SDK configuration',
          category: 'firebase',
          status: firebaseConfig.projectId === APP_IDENTITY.firebaseProjectId ? 'operational' : 'warning',
          summary: `Project ${firebaseConfig.projectId}`,
          detail: 'Uses public VITE_FIREBASE_* env variables or provisioned firebase-applet-config.json. Zero private credentials exposed.',
          checkedAt: now,
        },
        {
          id: 'firestore-db',
          name: 'Named Firestore database connectivity',
          category: 'firebase',
          status: probe.status,
          summary: `${probe.latencyMs} ms server round-trip`,
          detail: probe.message,
          checkedAt: now,
        },
        {
          id: 'named-db-binding',
          name: 'Database ID targeting',
          category: 'firebase',
          status: FIRESTORE_DATABASE_ID === APP_IDENTITY.firestoreDatabaseId ? 'operational' : 'warning',
          summary: FIRESTORE_DATABASE_ID,
          detail: 'Explicitly binds to the Digital Control named database rather than the default Firestore instance.',
          checkedAt: now,
        },
        {
          id: 'functions-region',
          name: 'Cloud Functions v2 region',
          category: 'backend',
          status: FUNCTIONS_REGION === APP_IDENTITY.functionsRegion ? 'operational' : 'warning',
          summary: `${FUNCTIONS_REGION} (${APP_IDENTITY.functionsRuntime})`,
          detail: 'Matches existing Digital Control backend region for callable operations and community triggers.',
          checkedAt: now,
        },
        {
          id: 'community-triggers',
          name: 'Preserved community notification triggers',
          category: 'community',
          status: 'unknown',
          summary: `${PRESERVED_CLOUD_FUNCTIONS.length} triggers documented for preservation`,
          detail: 'Existing functions/index.js is not present in this web repo; trigger health requires Cloud Logging inspection or backend deployment access.',
          checkedAt: now,
        },
        {
          id: 'admin-callables',
          name: 'Admin console callable backend',
          category: 'backend',
          status: 'not_configured',
          summary: 'Awaiting reviewed deployment',
          detail: 'Reference handlers are implemented under /functions-admin/src/index.ts. Deploy only after review alongside existing functions/index.js.',
          checkedAt: now,
        },
        {
          id: 'android-device-layer',
          name: 'Android device blocking & local processes',
          category: 'android',
          status: 'unknown',
          summary: 'Local-only by privacy design',
          detail: 'This console does not monitor local Android processes, installed apps, or on-device blocking states unless explicitly reported to a backend.',
          checkedAt: now,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runDiagnostics();
  }, [runDiagnostics]);

  const filteredInventory = useMemo(() => {
    if (layerFilter === 'all') return FEATURE_INVENTORY;
    return FEATURE_INVENTORY.filter((item) => item.executionLayer === layerFilter);
  }, [layerFilter]);

  const handleCopyReport = async () => {
    const safeReport = {
      generatedAt: new Date().toISOString(),
      projectId: APP_IDENTITY.firebaseProjectId,
      databaseId: FIRESTORE_DATABASE_ID,
      functionsRegion: FUNCTIONS_REGION,
      preservedTriggers: PRESERVED_CLOUD_FUNCTIONS.map((f) => f.name),
      checks: checks.map(({ id, name, status, summary, checkedAt }) => ({
        id,
        name,
        status,
        summary,
        checkedAt,
      })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(safeReport, null, 2));
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const mapTone = (status: DiagnosticCheck['status']) => {
    switch (status) {
      case 'operational':
        return { tone: 'operational' as const, label: 'Operational' };
      case 'warning':
        return { tone: 'warning' as const, label: 'Warning' };
      case 'error':
        return { tone: 'error' as const, label: 'Error' };
      case 'not_configured':
        return { tone: 'pending' as const, label: 'Not configured' };
      default:
        return { tone: 'neutral' as const, label: 'Unknown' };
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Diagnostics & System Health"
        description="Live Firebase connectivity probes, preserved trigger inventory, and honest feature-to-backend visibility. Secrets, tokens, and private credentials are never displayed."
        actions={
          <>
            <SecondaryButton
              type="button"
              onClick={() => void handleCopyReport()}
              disabled={checks.length === 0}
            >
              {copiedReport ? <Check className="h-4 w-4 text-[#46D291]" /> : <Copy className="h-4 w-4" />}
              <span>{copiedReport ? 'Copied JSON' : 'Copy report'}</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => void runDiagnostics()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              <span>Re-run checks</span>
            </SecondaryButton>
          </>
        }
      />

      <SectionCard
        title="Backend & Firebase health checks"
        subtitle="Explicit categories: Operational, Warning, Error, Not configured, Unknown"
      >
        {loading && checks.length === 0 ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <div className="divide-y divide-[#222738]">
            {checks.map((check) => {
              const badge = mapTone(check.status);
              return (
                <div
                  key={check.id}
                  className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-[#F1F3F9]">{check.name}</p>
                    <p className="font-mono text-[11px] text-[#3CCDDC] break-all">{check.summary}</p>
                    <p className="text-xs leading-relaxed text-[#A5AAB9]">{check.detail}</p>
                  </div>
                  <div className="flex flex-col sm:items-end gap-1 shrink-0">
                    <StatusLabel tone={badge.tone} label={badge.label} />
                    {check.checkedAt && (
                      <span className="font-mono text-[11px] text-[#6F768C] tabular-nums">
                        {formatDateTime(check.checkedAt)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Preserved Cloud Functions v2"
        subtitle="Existing notification triggers that must never be renamed, removed, or overwritten"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#272C40] text-[#80879E]">
                <th className="pb-2.5 pr-4 font-medium">Function name</th>
                <th className="pb-2.5 pr-4 font-medium">Type</th>
                <th className="pb-2.5 font-medium">Preserved behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222738]">
              {PRESERVED_CLOUD_FUNCTIONS.map((fn) => (
                <tr key={fn.name}>
                  <td className="py-3 pr-4 font-mono text-[#F1F3F9]">{fn.name}</td>
                  <td className="py-3 pr-4 text-[#A5AAB9]">{fn.trigger}</td>
                  <td className="py-3 text-[#A5AAB9]">{fn.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title="Complete feature-to-backend mapping"
        subtitle="Truthful inventory separating cloud capabilities from local-only Android features"
        action={
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#272C40] bg-[#0F121D] p-1">
            {(
              [
                ['all', 'All'],
                ['cloud_backend', 'Cloud'],
                ['awaiting_backend', 'Awaiting'],
                ['local_device', 'Local'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLayerFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  layerFilter === key
                    ? 'bg-[#1F2333] text-[#F1F3F9]'
                    : 'text-[#80879E] hover:text-[#F1F3F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#272C40] text-[#80879E]">
                <th className="pb-2.5 pr-4 font-medium">Feature</th>
                <th className="pb-2.5 pr-4 font-medium">Layer</th>
                <th className="pb-2.5 pr-4 font-medium">Data source</th>
                <th className="pb-2.5 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222738]">
              {filteredInventory.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-[#F1F3F9]">{item.feature}</p>
                    <p className="text-[11px] text-[#80879E]">{item.domain}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <StatusLabel
                      tone={
                        item.executionLayer === 'cloud_backend'
                          ? 'operational'
                          : item.executionLayer === 'local_device'
                            ? 'neutral'
                            : 'pending'
                      }
                      label={
                        item.executionLayer === 'cloud_backend'
                          ? 'Cloud backend'
                          : item.executionLayer === 'local_device'
                            ? 'Local Android'
                            : 'Awaiting backend'
                      }
                    />
                  </td>
                  <td className="py-3 pr-4 font-mono text-[11px] text-[#A5AAB9]">{item.dataSource}</td>
                  <td className="py-3 text-[#A5AAB9] max-w-xs">{item.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
